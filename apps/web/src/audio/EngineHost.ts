// Gesture-owned audio graph, transport and visual synchronization.
import type { EngineEvent } from "@hold-please/engine";
import type { Scene } from "@hold-please/scene";
import { debugEnabled } from "../debug";
import { player } from "../state/store";
import type { RainGlass } from "../visuals/renderer";
import { scheduleFlash } from "../visuals/schedule";
import { BackgroundOutput } from "./background";
import { mediaSession } from "./mediaSession";
import { automate, hold } from "./outputGain";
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
function preferredTier() {
  const pref = player.getState().prefs.quality;
  return pref === "Auto"
    ? (probe.benchTier ?? 2)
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
      const send = () =>
        node?.port.postMessage({
          type: "restart",
          scene: { ...player.getState().scene, seed: chunk.seed },
          chunk,
        });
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
      const scene = player.getState().scene;
      const playback = createTimeline(
        scene,
        remoteTimeline ? new RemoteTimeline() : new LocalTimeline(),
      );
      const chunk = await playback.initialChunk();
      probe.timelineLoads++;
      const tier = preferredTier();
      node = new AudioWorkletNode(ctx, "HoldPleaseProcessor", {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { scene, chunk, tier },
      });
      gain = ctx.createGain();
      gain.gain.value = 0;
      analyser = ctx.createAnalyser();
      buffer = new Float32Array(analyser.fftSize);
      node.connect(gain).connect(analyser).connect(ctx.destination);
      timeline = playback;
      if (scene !== player.getState().scene) loadScene();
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
        }
        if (data.type === "meters") {
          timeline?.advance(data.time, data.seed);
          document.documentElement.style.setProperty(
            "--peak",
            String(Math.min(1, 4 * Math.max(data.peakL, data.peakR))),
          );
        }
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
  node?.port.postMessage({
    type: "params",
    patch,
    scene: player.getState().scene,
    rampSec: 0.1,
  });
}
export function loadScene() {
  timeline?.update(player.getState().scene);
  node?.port.postMessage({
    type: "scene",
    scene: player.getState().scene,
    rampSec: 1.5,
  });
  metadata();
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
      node.port.postMessage({
        type: "restart",
        scene,
        position,
        tier: preferredTier(),
      });
      timeline.advance(position, scene.seed);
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
