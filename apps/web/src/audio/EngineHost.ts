// Gesture-owned audio graph, transport and visual synchronization.
import type { EngineEvent } from "@hold-please/engine";
import { player } from "../state/store";
import type { RainGlass } from "../visuals/renderer";
import { mediaSession } from "./mediaSession";
import { automate, hold } from "./outputGain";
import { sleep } from "./sleep";
import { bead, frameTime } from "./timing";
import url from "./worklet?worker&url";

let ctx: AudioContext | undefined,
  node: AudioWorkletNode | undefined,
  gain: GainNode,
  analyser: AnalyserNode,
  buffer: Float32Array<ArrayBuffer>;
let origin = 0,
  start = 0,
  timer = 0,
  busy = false,
  tierTimer = 0,
  seedTimer = 0;
export const visual: { current: RainGlass | null } = { current: null };
export const clock = () =>
  ctx
    ? ctx.currentTime - (ctx.baseLatency || 0) - (ctx.outputLatency || 0)
    : performance.now() / 1000;
const probe = {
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
Object.assign(window, { __hp: probe });
export const remaining = () =>
  sleep(
    start,
    ctx?.currentTime ?? 0,
    player.getState().prefs.sleepMin,
    player.getState().prefs.fadeSec,
  ).remaining;
function envelope(attack = 0.04) {
  if (!ctx || !gain) return;
  automate(gain.gain, ctx.currentTime, start, player.getState().prefs, attack);
  clearTimeout(timer);
  if (Number.isFinite(remaining()) && ctx.state === "running")
    timer = window.setTimeout(() => {
      if (remaining() > 0.02) envelope();
      else void pause();
    }, remaining() * 1000);
}
function quality() {
  const pref = player.getState().prefs.quality;
  const tier =
    pref === "Auto"
      ? (probe.benchTier ?? 2)
      : { High: 2, Medium: 1, Low: 0 }[pref];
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
function metadata() {
  const s = player.getState();
  mediaSession(s.scene.name, s.playing, play, pause);
}
export async function play() {
  if (busy || player.getState().playing) return;
  busy = true;
  try {
    ctx ??= new AudioContext();
    await ctx.resume();
    if (!node) {
      await ctx.audioWorklet.addModule(url);
      const scene = player.getState().scene;
      node = new AudioWorkletNode(ctx, "HoldPleaseProcessor", {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { scene },
      });
      gain = ctx.createGain();
      gain.gain.value = 0;
      analyser = ctx.createAnalyser();
      buffer = new Float32Array(analyser.fftSize);
      node.connect(gain).connect(analyser).connect(ctx.destination);
      ctx.onstatechange = () => {
        if (busy || !ctx) return;
        if (ctx.state === "running") {
          if (player.getState().playing) envelope();
        } else if (player.getState().playing) {
          clearTimeout(timer);
          player.setState({ playing: false, notice: "Paused" });
          metadata();
        }
      };
      node.port.onmessage = ({ data }) => {
        if (data.type === "ready") origin = data.origin;
        if (data.type === "meters")
          document.documentElement.style.setProperty(
            "--peak",
            String(Math.min(1, 4 * Math.max(data.peakL, data.peakR))),
          );
        if (data.type === "events")
          for (const e of data.events as EngineEvent[]) {
            if (e.type === "lightning")
              visual.current?.flash(
                e.energy * Math.max(0, 1 - e.distM / 40000),
                frameTime(origin, e.frame, ctx?.sampleRate ?? 48000),
              );
            if (e.type === "glassHit") {
              const hit = bead(
                e.frame,
                "pan" in e && typeof e.pan === "number" ? e.pan : undefined,
              );
              visual.current?.glassHit(hit.x, hit.size);
            }
          }
      };
      const pref = player.getState().prefs.quality;
      node.port.postMessage({
        type: "quality",
        tier: pref === "Auto" ? 2 : { High: 2, Medium: 1, Low: 0 }[pref],
      });
      void import("./benchmark").then(async ({ benchmark, tierFor }) => {
        probe.xRealTime = await benchmark(ctx?.sampleRate ?? 48000);
        probe.benchTier = tierFor(probe.xRealTime);
        if (player.getState().prefs.quality === "Auto" && probe.benchTier !== 2)
          quality();
      });
    }
    start = ctx.currentTime;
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
  if (!ctx || busy || !player.getState().playing) return;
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
export function params(patch: unknown) {
  const send = () =>
    node?.port.postMessage({
      type: "params",
      patch,
      scene: player.getState().scene,
      rampSec: 0.1,
    });
  // A new seed rebuilds the engine, so dip the output around the swap.
  const reseed = typeof patch === "object" && patch !== null && "seed" in patch;
  const live = ctx?.state === "running" ? ctx : undefined;
  if (!live || !reseed) return send();
  clearTimeout(seedTimer);
  hold(gain.gain, live.currentTime);
  gain.gain.linearRampToValueAtTime(0, live.currentTime + 0.03);
  seedTimer = window.setTimeout(() => {
    send();
    envelope(0.08);
  }, 40);
}
export function loadScene() {
  node?.port.postMessage({
    type: "scene",
    scene: player.getState().scene,
    rampSec: 1.5,
  });
  metadata();
}
player.subscribe((s, old) => {
  if (!ctx || !node || s.prefs === old.prefs) return;
  if (s.prefs.quality !== old.prefs.quality) quality();
  if (s.prefs.sleepMin !== old.prefs.sleepMin) start = ctx.currentTime;
  if (
    s.prefs.sleepMin !== old.prefs.sleepMin ||
    s.prefs.fadeSec !== old.prefs.fadeSec ||
    s.prefs.volume !== old.prefs.volume ||
    s.prefs.muted !== old.prefs.muted
  )
    envelope();
});
