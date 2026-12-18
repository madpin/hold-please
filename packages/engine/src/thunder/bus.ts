// Sample-clock thunder playback, pending flashes and lightning notifications.
// Quiet windows and voice lifetimes are half-open scene-time intervals. Sound starts
// at the rounded first arrival and ends after the plan duration plus its 3 s tail.
import { Rng } from "../dsp/rng";
import type { EngineEvent } from "../engine";
import {
  type LightningCandidate,
  resolveStrike,
  strikeResult,
  type ThunderScene,
} from "./strike";
import { ThunderVoice } from "./voice";

type LightningEvent = {
  type: "lightning";
  frame: number;
  distM: number;
  energy: number;
  bearing: number;
  strokes: number;
  flashSeed: number;
  delaySec: number;
};

export type { LightningEvent };

function lightningEvent(): LightningEvent {
  return {
    type: "lightning",
    frame: 0,
    distM: 0,
    energy: 0,
    bearing: 0,
    strokes: 0,
    flashSeed: 0,
    delaySec: 0,
  };
}
type Pending = {
  flash: number;
  onset: number;
  event: LightningEvent;
  voice: ThunderVoice | null;
};
export class ThunderBus {
  private readonly pending = Array.from(
    { length: 16 },
    (): Pending => ({
      flash: Infinity,
      onset: Infinity,
      event: lightningEvent(),
      voice: null,
    }),
  );
  private readonly active = Array<ThunderVoice | null>(3).fill(null);
  private readonly events = Array.from({ length: 32 }, lightningEvent);
  private readonly free: ThunderVoice[];
  private readonly rng = new Rng(0);
  private readonly strike: ReturnType<typeof strikeResult>;
  private read = 0;
  private write = 0;
  private wake = Infinity;
  private activeCount = 0;
  private fadeLeft = 0;
  private fadeRight = 0;
  private fade = 0;
  readonly left = new Float64Array(128);
  readonly right = new Float64Array(128);
  constructor(
    private readonly rate: number,
    private readonly mono: boolean,
    voices = 19,
  ) {
    this.free = Array.from({ length: voices }, () => new ThunderVoice(rate));
    this.strike = strikeResult(this.free[0].plan);
  }
  static warmup(rate: number, mono: boolean) {
    const scratch = new ThunderBus(rate, mono, 1);
    scratch.trigger(
      { u: 0, z: 0, beta: 1, bearing: 0.25, strokes: 1, seed: 1 },
      {
        thunder: {
          rate: 1,
          distance: 0.5,
          spread: 0,
          power: 1,
          roll: 1,
          delayMode: "realistic",
        },
        env: { temperature: 15 },
        rain: { intensity: 0.5 },
      },
      0,
      1,
      [],
      0,
    );
    // Skip the propagation delay and exercise the crack and roll on scratch buffers.
    const onset = scratch.pending[0].onset;
    scratch.render(0, 0, 1, 1);
    for (let i = 0; i < 8; i++) scratch.render(onset + 128 * i, 0, 128, 1);
  }
  trigger(
    candidate: LightningCandidate,
    scene: ThunderScene,
    frame: number,
    tdist: number,
    windows: [number, number][],
    startSec: number,
  ) {
    let index = 0;
    while (index < this.pending.length && this.pending[index].voice) index++;
    if (index === this.pending.length) return false;
    const voice = this.free.pop();
    if (!voice) return false;
    const strike = resolveStrike(
      candidate,
      scene,
      tdist,
      voice.plan,
      this.strike,
      this.rng,
    );
    const onset = frame + Math.round(strike.delaySec * this.rate);
    const arrival = startSec + onset / this.rate;
    const end =
      startSec +
      (onset + Math.ceil((voice.plan.duration + 3) * this.rate)) / this.rate;
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (w[0] < w[1] && arrival < w[1] && w[0] < end) {
        this.free.push(voice);
        return false;
      }
    }
    voice.prepare(strike, scene.thunder.roll, scene.thunder.power, this.mono);
    const pending = this.pending[index];
    pending.voice = voice;
    pending.flash = frame;
    pending.onset = onset;
    const event = pending.event;
    event.frame = frame;
    event.distM = strike.distM;
    event.energy = strike.energy;
    event.bearing = strike.bearing;
    event.strokes = strike.strokes;
    event.flashSeed = strike.flashSeed;
    event.delaySec = strike.delaySec;
    this.wake = Math.min(frame, this.wake);
    return true;
  }
  private dispatch(frame: number) {
    this.wake = Infinity;
    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      if (!p.voice) continue;
      if (p.flash === frame) {
        const slot = this.write++ % this.events.length;
        const spare = this.events[slot];
        this.events[slot] = p.event;
        p.event = spare;
        this.read = Math.max(this.read, this.write - 32);
        p.flash = Infinity;
      }
      if (p.onset === frame) {
        let slot = this.active.indexOf(null);
        if (slot < 0) {
          slot = 0;
          for (let j = 1; j < 3; j++)
            if ((this.active[j]?.age ?? 0) > (this.active[slot]?.age ?? 0))
              slot = j;
          const old = this.active[slot];
          if (old) {
            this.fadeLeft =
              (this.fadeLeft * this.fade) / 128 + old.last * old.left;
            this.fadeRight =
              (this.fadeRight * this.fade) / 128 + old.last * old.right;
            this.fade = 128;
            this.free.push(old);
          }
        } else this.activeCount++;
        this.active[slot] = p.voice;
        p.voice = null;
      } else this.wake = Math.min(this.wake, p.flash, p.onset);
    }
  }
  render(frame: number, position: number, count: number, crackGain: number) {
    const end = position + count;
    this.left.fill(0, position, end);
    this.right.fill(0, position, end);
    while (position < end) {
      if (frame === this.wake) this.dispatch(frame);
      const n = Math.min(end - position, this.wake - frame);
      if (this.activeCount) {
        for (let j = 0; j < this.active.length; j++) {
          const voice = this.active[j];
          if (!voice) continue;
          const stop = position + Math.min(n, voice.life - voice.age);
          for (let i = position; i < stop; i++) {
            const x = voice.next(crackGain);
            this.left[i] += x * voice.left;
            this.right[i] += x * voice.right;
          }
          if (voice.age === voice.life) {
            this.active[j] = null;
            this.activeCount--;
            this.free.push(voice);
          }
        }
      }
      const fadeEnd = position + Math.min(n, this.fade);
      for (let i = position; i < fadeEnd; i++) {
        this.left[i] += (this.fadeLeft * this.fade) / 128;
        this.right[i] += (this.fadeRight * this.fade--) / 128;
      }
      position += n;
      frame += n;
    }
  }
  drain(out: EngineEvent[]) {
    let n = 0;
    while (this.read < this.write) {
      const i = this.read++ % 32;
      const e = this.events[i];
      out.push({ ...e });
      n++;
    }
    return n;
  }
}
