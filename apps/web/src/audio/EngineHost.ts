// Gesture-owned audio graph, transport and visual synchronization.
import type { EngineEvent, FireEngineEvent } from "@hold-please/engine";
import type { AnyScene, FireTimelineChunk, Scene } from "@hold-please/scene";
import { debugEnabled } from "../debug";
import { currentMix, fireAvailable, player } from "../state/store";
import type { RainGlass } from "../visuals/renderer";
import { scheduleFlash } from "../visuals/schedule";
import { BackgroundOutput } from "./background";
import { publishFireEvents, restartFireEvents } from "./fireEvents";
import type { FirePlayback } from "./fireTimeline";
import { mediaSession } from "./mediaSession";
import { FIRE_PARAM_RAMP_SEC, fireParamsOf, mixUpdates } from "./mixLayers";
import { automate, hold } from "./outputGain";
import type { ProcessorMessage, Tier } from "./processor";
import { RemoteTimeline } from "./RemoteTimeline";
import { sleep } from "./sleep";
import {
  LocalTimeline,
  TimelinePlayback,
  type TimelineSource,
} from "./timeline";
import { bead } from "./timing";
import url from "./worklet?worker&url";

let ctx: AudioContext | undefined,
  node: AudioWorkletNode | undefined,
  gain: GainNode,
  analyser: AnalyserNode,
  buffer: Float32Array<ArrayBuffer>;
let origin = 0,
  sceneOffset = 0,
  start = 0,
  timer = 0,
  busy = false,
  tierTimer = 0;
export const visual: { current: RainGlass | null } = { current: null };
const localClock = () =>
  ctx
    ? ctx.currentTime - (ctx.baseLatency || 0) - (ctx.outputLatency || 0)
    : performance.now() / 1000;
const remoteTimeline = true;
export const clock = () =>
  background.active ? origin - sceneOffset + background.time : localClock();
const sceneTime = () => Math.max(0, sceneOffset + localClock() - origin);
let timeline: TimelinePlayback | undefined;
// The mix the worklet holds (its seed changes only on restart) and the fire director that feeds it.
let sent: AnyScene | undefined;
let heldSeed = 0;
let fire: FirePlayback | undefined;
let fireLib: typeof import("./fireTimeline") | undefined;
const post = (message: ProcessorMessage) => node?.port.postMessage(message);
const mixNow = () => currentMix(player.getState());
function remember(mix: AnyScene) {
  sent = { ...mix, seed: heldSeed };
  return sent;
}
const needsFire = (mix: AnyScene) =>
  fireAvailable(player.getState()) && fireParamsOf(mix) !== null;
// The fire director is loaded only once a fire layer exists.
async function loadFire(mix: AnyScene) {
  if (needsFire(mix)) fireLib ??= await import("./fireTimeline");
}
function sendFireChunk(chunk: FireTimelineChunk) {
  if (chunk.seed === heldSeed) post({ type: "fireTimeline", chunk });
}
// A fresh fire director at `position`; returns its first chunk for a construct or restart message.
function startFire(mix: AnyScene, position: number) {
  fire?.dispose();
  fire = undefined;
  const params = needsFire(mix) ? fireParamsOf(mix) : null;
  if (!params || !fireLib) return undefined;
  fire = new fireLib.FirePlayback(mix.seed, params, sendFireChunk, position);
  return fire.initialChunk();
}
// Keeps the fire director in step with the mix the worklet holds.
function syncFire() {
  if (!node || !sent) return;
  const params = needsFire(sent) ? fireParamsOf(sent) : null;
  if (!params) {
    fire?.dispose();
    fire = undefined;
    return;
  }
  if (!fireLib) {
    const mix = sent;
    void loadFire(mix).then(() => {
      if (fireLib) syncFire();
    });
    return;
  }
  if (fire?.seed === sent.seed) return fire.update(params);
  const chunk = startFire(sent, sceneTime());
  if (chunk) sendFireChunk(chunk);
}
const probe = {
  timelineLoads: 0,
  get handoff() {
    return background.lastHandoff;
  },
  lastLightning: null as Extract<EngineEvent, { type: "lightning" }> | null,
  get ctxState() {
    return ctx?.state ?? "closed";
  },
  benchTier: null as number | null,
  xRealTime: null as number | null,
  analyserRms() {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(buffer);
    return Math.sqrt(buffer.reduce((s, n) => s + n * n, 0) / buffer.length);
  },
};
if (debugEnabled) Object.assign(window, { __hp: probe });
const localRemaining = () =>
  sleep(
    start,
    ctx?.currentTime ?? 0,
    player.getState().prefs.sleepMin,
    player.getState().prefs.fadeSec,
  ).remaining;
function envelope(attack = 0.04) {
  if (!ctx || !gain || background.active) return;
  automate(gain.gain, ctx.currentTime, start, player.getState().prefs, attack);
  clearTimeout(timer);
  if (Number.isFinite(localRemaining()) && ctx.state === "running")
    timer = window.setTimeout(() => {
      if (localRemaining() > 0.02) envelope();
      else void pause();
    }, localRemaining() * 1000);
}
function preferredTier(): Tier {
  const pref = player.getState().prefs.quality;
  return pref === "Auto"
    ? ((probe.benchTier ?? 2) as Tier)
    : ({ High: 2, Medium: 1, Low: 0 } as const)[pref];
}
function quality() {
  const tier = preferredTier();
  if (!node || !ctx) return;
  clearTimeout(tierTimer);
  if (ctx.state !== "running") {
    node.port.postMessage({ type: "quality", tier });
    return;
  }
  hold(gain.gain, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.03);
  tierTimer = window.setTimeout(() => {
    node?.port.postMessage({ type: "quality", tier });
    envelope(0.08);
  }, 40);
}
let benchmarkStarted = false;
export async function measureQuality() {
  if (!ctx || benchmarkStarted) return;
  benchmarkStarted = true;
  const { benchmark, tierFor } = await import("./benchmark");
  probe.xRealTime = await benchmark(ctx.sampleRate);
  probe.benchTier = tierFor(probe.xRealTime);
  if (player.getState().prefs.quality === "Auto" && probe.benchTier !== 2)
    quality();
}
function metadata() {
  const s = player.getState();
  if (!background.active)
    mediaSession(s.scene.name, s.playing, play, pause, pause);
}
function createTimeline(
  scene: Scene,
  source: TimelineSource = new LocalTimeline(),
) {
  const playback = new TimelinePlayback(
    scene,
    source,
    (chunk, restart) => {
      if (timeline !== playback) return;
      probe.timelineLoads++;
      if (!restart) {
        node?.port.postMessage({ type: "timeline", chunk });
        return;
      }
      const send = () => {
        heldSeed = chunk.seed;
        const scene = remember(mixNow());
        post({
          type: "restart",
          scene,
          chunk,
          fireChunk: startFire(scene, 0),
        });
      };
      if (ctx?.state !== "running") return send();
      hold(gain.gain, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.03);
      setTimeout(() => {
        if (timeline !== playback) return;
        send();
        envelope(0.08);
      }, 40);
    },
    (time) => {
      if (timeline === playback)
        node?.port.postMessage({ type: "dropAfter", time });
    },
  );
  return playback;
}
export async function play() {
  if (background.active) return background.play();
  if (busy || player.getState().playing) return;
  busy = true;
  try {
    ctx ??= new AudioContext();
    await ctx.resume();
    if (!node) {
      await ctx.audioWorklet.addModule(url);
      const { scene, layers } = player.getState();
      const mix = currentMix({ scene, layers });
      await loadFire(mix);
      const playback = createTimeline(
        scene,
        remoteTimeline ? new RemoteTimeline() : new LocalTimeline(),
      );
      const chunk = await playback.initialChunk();
      probe.timelineLoads++;
      const tier = preferredTier();
      heldSeed = mix.seed;
      const held = remember(mix);
      node = new AudioWorkletNode(ctx, "HoldPleaseProcessor", {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: {
          scene: held,
          chunk,
          fireChunk: startFire(held, 0),
          tier,
        },
      });
      gain = ctx.createGain();
      gain.gain.value = 0;
      analyser = ctx.createAnalyser();
      buffer = new Float32Array(analyser.fftSize);
      node.connect(gain).connect(analyser).connect(ctx.destination);
      timeline = playback;
      const now = player.getState();
      if (scene !== now.scene || layers !== now.layers) loadScene();
      ctx.onstatechange = () => {
        if (busy || !ctx || background.active) return;
        if (ctx.state === "running") {
          if (player.getState().playing) envelope();
        } else if (player.getState().playing) {
          clearTimeout(timer);
          player.setState({ playing: false, notice: "Paused" });
          metadata();
        }
      };
      node.port.onmessage = ({ data }) => {
        if (data.type === "ready") {
          origin = data.origin;
          sceneOffset = data.sceneOffset;
          restartFireEvents();
        }
        if (data.type === "meters") {
          timeline?.advance(data.time, data.seed);
          if (data.seed === heldSeed) fire?.advance(data.time);
          document.documentElement.style.setProperty(
            "--peak",
            String(Math.min(1, 4 * Math.max(data.peakL, data.peakR))),
          );
        }
        if (data.type === "fireEvents" && !background.active)
          publishFireEvents(
            data.events as FireEngineEvent[],
            origin,
            ctx?.sampleRate ?? 48000,
          );
        if (data.type === "events" && !background.active)
          for (const e of data.events as EngineEvent[]) {
            if (e.type === "lightning") {
              probe.lastLightning = e;
              scheduleFlash(
                visual.current,
                e,
                origin,
                ctx?.sampleRate ?? 48000,
              );
            }
            if (e.type === "glassHit") {
              const hit = bead(
                e.frame,
                "pan" in e && typeof e.pan === "number" ? e.pan : undefined,
              );
              visual.current?.glassHit(hit.x, hit.size);
            }
          }
      };
    }
    if (
      initialSeek?.seed === player.getState().scene.seed &&
      needsFire(mixNow())
    )
      seekFire(initialSeek.position);
    initialSeek = undefined;
    start = ctx.currentTime;
    if (resumeSleep !== undefined) setSleepRemaining(resumeSleep);
    envelope(1.7);
    player.setState({ begun: true, playing: true, notice: "Playing" });
    metadata();
  } catch {
    player.setState({ notice: "Audio could not start. Tap to retry." });
  } finally {
    busy = false;
  }
}
export async function pause() {
  if (background.active) return background.pause();
  if (!ctx || busy || !player.getState().playing) return;
  if (player.getState().background === "connecting") background.cancel();
  busy = true;
  try {
    clearTimeout(timer);
    hold(gain.gain, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.04);
    await new Promise((r) => setTimeout(r, 50));
    await ctx.suspend();
    player.setState({ playing: false, notice: "Paused" });
    metadata();
  } finally {
    busy = false;
  }
}
export const toggle = () => (player.getState().playing ? pause() : play());
export async function previewStrike() {
  if (background.active) return;
  if (!player.getState().playing) await play();
  if (player.getState().playing)
    node?.port.postMessage({ type: "previewStrike" });
}
export function params(patch: unknown) {
  timeline?.update(player.getState().scene);
  post({
    type: "params",
    patch,
    scene: remember(mixNow()),
    rampSec: 0.1,
  });
}
export function loadScene() {
  timeline?.update(player.getState().scene);
  post({
    type: "scene",
    scene: remember(mixNow()),
    rampSec: 1.5,
  });
  syncFire();
  metadata();
}
/**
 * Restarts playback at scene second `sec`: rain and fire timelines start there exactly as a
 * player opened at `sec` would. Reads the current mix; changes no store state.
 */
export function seekFire(sec: number) {
  if (background.active || !Number.isFinite(sec)) return;
  const position = Math.max(0, sec);
  if (!ctx || !node) {
    initialSeek = { seed: player.getState().scene.seed, position };
    return;
  }
  const audio = ctx;
  timeline = undefined;
  fire?.dispose();
  fire = undefined;
  const send = () => {
    heldSeed = player.getState().scene.seed;
    const scene = remember(mixNow());
    const playback = createTimeline(player.getState().scene);
    timeline = playback;
    post({
      type: "restart",
      scene,
      position,
      fireChunk: startFire(scene, position),
    });
    if (audio.state !== "running") {
      // The worklet can acknowledge a paused seek only after rendering resumes.
      origin = localClock();
      sceneOffset = position;
    }
    playback.advance(position, heldSeed);
    if (!fire) syncFire();
  };
  const mine = ++seekToken;
  if (audio.state !== "running") return send();
  hold(gain.gain, audio.currentTime);
  gain.gain.linearRampToValueAtTime(0, audio.currentTime + 0.03);
  setTimeout(() => {
    if (mine !== seekToken) return;
    send();
    envelope(0.08);
  }, 40);
}
let seekToken = 0;
// Before first playback, keep a seek with the mix it belongs to.
let initialSeek: { seed: number; position: number } | undefined;

export const fireSeed = (sceneSeed: number) =>
  node && !background.active ? heldSeed : sceneSeed;

export function firePosition() {
  if (background.active) return background.time;
  if (node) return sceneTime();
  return initialSeek?.seed === player.getState().scene.seed
    ? initialSeek.position
    : 0;
}
let resumeSleep: number | undefined;
function setSleepRemaining(seconds: number) {
  if (!ctx) return;
  const { sleepMin } = player.getState().prefs;
  start =
    ctx.currentTime +
    (sleepMin && Number.isFinite(seconds) ? seconds - sleepMin * 60 : 0);
  resumeSleep = undefined;
}

const background = new BackgroundOutput({
  time: sceneTime,
  remaining: localRemaining,
  fadeOut(seconds) {
    if (!ctx) return;
    clearTimeout(timer);
    clearTimeout(tierTimer);
    hold(gain.gain, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + seconds);
  },
  restore: () => envelope(0.08),
  async suspend() {
    await ctx?.suspend();
  },
  async resume(position, seconds, playing) {
    if (!ctx || !node) return;
    busy = true;
    try {
      const scene = player.getState().scene;
      timeline = createTimeline(scene);
      hold(gain.gain, ctx.currentTime);
      gain.gain.setValueAtTime(0, ctx.currentTime);
      heldSeed = scene.seed;
      const mix = remember(mixNow());
      post({
        type: "restart",
        scene: mix,
        position,
        tier: preferredTier(),
        fireChunk: startFire(mix, position),
      });
      timeline.advance(position, scene.seed);
      if (!fire) syncFire();
      if (playing) {
        await ctx.resume();
        setSleepRemaining(seconds);
        envelope(0.08);
      } else {
        await ctx.suspend();
        resumeSleep = seconds > 0 ? seconds : undefined;
      }
      player.setState({ playing, notice: playing ? "Playing" : "Paused" });
      metadata();
    } catch {
      player.setState({
        playing: false,
        notice: "Audio could not start. Tap to retry.",
      });
      metadata();
    } finally {
      busy = false;
    }
  },
});
export const toggleBackground = () => background.toggle();
export const remaining = () =>
  background.active ? background.remaining() : localRemaining();

player.subscribe((s, old) => {
  if (s.scene !== old.scene || s.prefs.sleepMin !== old.prefs.sleepMin) {
    if (background.active) {
      const seconds =
        s.prefs.sleepMin !== old.prefs.sleepMin
          ? s.prefs.sleepMin * 60 || Infinity
          : background.remaining();
      void background.returnLocal(s.playing, "", seconds);
      return;
    }
    if (s.background === "connecting") background.cancel();
  }
  if (background.active) {
    if (s.prefs !== old.prefs) background.refreshLevel();
    return;
  }
  if (!ctx || !node || s.prefs === old.prefs) return;
  if (s.prefs.quality !== old.prefs.quality) quality();
  if (s.prefs.sleepMin !== old.prefs.sleepMin) {
    start = ctx.currentTime;
    resumeSleep = undefined;
  }
  if (
    s.prefs.sleepMin !== old.prefs.sleepMin ||
    s.prefs.fadeSec !== old.prefs.fadeSec ||
    s.prefs.volume !== old.prefs.volume ||
    s.prefs.muted !== old.prefs.muted
  )
    envelope();
});

// Layer actions only change `layers`: add/remove rebuilds the engine mix, the rest ramps in place.
player.subscribe((s, old) => {
  if (s.layers === old.layers || !node || !sent || background.active) return;
  const before = sent;
  const scene = remember(currentMix(s));
  for (const update of mixUpdates(before, scene)) {
    if (update.type === "mix") post({ type: "mix", scene });
    else if (update.type === "layer")
      post({ type: "layer", scene, layers: update.layers });
    else
      post({
        type: "fireParams",
        scene,
        patch: update.patch,
        rampSec: FIRE_PARAM_RAMP_SEC,
      });
  }
  syncFire();
});
