// Sample-clock thunder playback, pending flashes and lightning notifications.
// Quiet windows and voice lifetimes are half-open scene-time intervals. Sound starts
// at the rounded first arrival and ends after the plan duration plus its 3 s tail.
// At most MAX_ACTIVE voices sound at once. When a ninth strike arrives the quietest
// voice (the oldest on a tie) is stolen: it keeps rendering under a raised-cosine
// fade-out of FADE_SEC and returns to the pool afterwards, so nothing is cut.
import { cos, exp2 } from "../dsp/math";
import { Rng } from "../dsp/rng";
import type { EngineEvent } from "../engine";
import {
  type LightningCandidate,
  resolveStrike,
  strikeResult,
  type ThunderScene,
} from "./strike";
import { ThunderVoice } from "./voice";

const LOG2E = Math.LOG2E;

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
export const MAX_ACTIVE = 8;
export const FADE_SEC = 0.1;
/** Voices that sum at unit gain; beyond this the bus eases down by sqrt(3 / active). */
export const TRIM_FROM = 3;
const TRIM_SEC = 0.3;
const PENDING = 64;
const EVENTS = 128;
type Pending = {
  flash: number;
  onset: number;
  event: LightningEvent;
  voice: ThunderVoice | null;
};
export class ThunderBus {
  private readonly pending = Array.from(
    { length: PENDING },
    (): Pending => ({
      flash: Infinity,
      onset: Infinity,
      event: lightningEvent(),
      voice: null,
    }),
  );
  private readonly active = Array<ThunderVoice | null>(MAX_ACTIVE).fill(null);
  private readonly fading = Array<ThunderVoice | null>(2 * MAX_ACTIVE).fill(
    null,
  );
  private readonly events = Array.from({ length: EVENTS }, lightningEvent);
  /** Raised-cosine fade-out gains, 1 down to 0 over FADE_SEC. */
  readonly ramp: Float64Array;
  readonly rampLength: number;
  private readonly free: ThunderVoice[];
  private readonly rng = new Rng(0);
  private readonly strike: ReturnType<typeof strikeResult>;
  private read = 0;
  private write = 0;
  private wake = Infinity;
  private activeCount = 0;
  private fadingCount = 0;
  private trimGain = 1;
  private started = 0;
  private stolen = 0;
  private readonly trimCoef: number;
  readonly left = new Float64Array(128);
  readonly right = new Float64Array(128);
  constructor(
    private readonly rate: number,
    private readonly mono: boolean,
    voices = PENDING + MAX_ACTIVE + 16,
    private readonly maxActive = MAX_ACTIVE,
  ) {
    this.trimCoef = 1 - exp2((-1 / (TRIM_SEC * rate)) * LOG2E);
    this.rampLength = Math.max(2, Math.round(FADE_SEC * rate));
    this.ramp = new Float64Array(this.rampLength + 1);
    for (let i = 0; i <= this.rampLength; i++)
      this.ramp[i] = 0.5 + 0.5 * cos((Math.PI * i) / this.rampLength);
    // The cos approximation is good to 1e-7; pin the ends exactly.
    this.ramp[0] = 1;
    this.ramp[this.rampLength] = 0;
    this.free = Array.from({ length: voices }, () => new ThunderVoice(rate));
    this.strike = strikeResult(this.free[0].plan);
  }
  static warmup(rate: number, mono: boolean) {
    // Five strikes on four slots: the polyphony trim and the stealing fade run too.
    const scratch = new ThunderBus(rate, mono, 5, 4);
    const candidate = {
      u: 0,
      z: 0,
      beta: 1,
      bearing: 0.25,
      strokes: 1,
      seed: 1,
    };
    const scene = {
      thunder: {
        rate: 1,
        distance: 0.5,
        spread: 0,
        power: 1,
        roll: 1,
        delayMode: "realistic" as const,
      },
      env: { temperature: 15 },
      rain: { intensity: 0.5 },
    };
    for (let i = 0; i < 5; i++) scratch.trigger(candidate, scene, 0, 1, [], 0);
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
        const slot = this.write++ % EVENTS;
        const spare = this.events[slot];
        this.events[slot] = p.event;
        p.event = spare;
        this.read = Math.max(this.read, this.write - EVENTS);
        p.flash = Infinity;
      }
      if (p.onset === frame) {
        let slot = -1;
        for (let j = 0; j < this.maxActive; j++)
          if (!this.active[j]) {
            slot = j;
            break;
          }
        if (slot < 0) {
          // Quietest voice now; the one that started earliest if equally quiet.
          slot = 0;
          for (let j = 1; j < this.maxActive; j++) {
            const a = this.active[j] as ThunderVoice;
            const b = this.active[slot] as ThunderVoice;
            if (
              a.loudness < b.loudness ||
              (a.loudness === b.loudness && a.age > b.age)
            )
              slot = j;
          }
          this.stolen++;
          this.fadeOut(this.active[slot] as ThunderVoice);
        } else this.activeCount++;
        this.started++;
        this.active[slot] = p.voice;
        p.voice = null;
      } else this.wake = Math.min(this.wake, p.flash, p.onset);
    }
  }
  private fadeOut(voice: ThunderVoice) {
    let slot = this.fading.indexOf(null);
    if (slot < 0) {
      // Every fade slot is busy: recycle the one nearest its end, already almost silent.
      slot = 0;
      for (let j = 1; j < this.fading.length; j++)
        if (
          (this.fading[j] as ThunderVoice).fadeAge >
          (this.fading[slot] as ThunderVoice).fadeAge
        )
          slot = j;
      this.free.push(this.fading[slot] as ThunderVoice);
    } else this.fadingCount++;
    voice.fadeAge = 0;
    this.fading[slot] = voice;
  }
  /** Frame of the next pending flash or onset (Infinity when none). */
  get nextWake() {
    return this.wake;
  }
  /** Voice accounting for tests and diagnostics; the totals never change. */
  get stats() {
    let pending = 0;
    for (const p of this.pending) if (p.voice) pending++;
    return {
      active: this.activeCount,
      fading: this.fadingCount,
      pending,
      free: this.free.length,
      started: this.started,
      stolen: this.stolen,
      pendingSlots: this.pending.length,
      eventSlots: this.events.length,
    };
  }
  /** The sounding and fading voices, for tests. */
  voices() {
    return {
      active: this.active.filter((v): v is ThunderVoice => v !== null),
      fading: this.fading.filter((v): v is ThunderVoice => v !== null),
    };
  }
  /** Polyphony trim now: 1 up to 3 active voices, then eased toward sqrt(3 / active). */
  get trim() {
    return this.trimGain;
  }
  private applyTrim(start: number, end: number) {
    const target =
      this.activeCount > TRIM_FROM
        ? Math.sqrt(TRIM_FROM / this.activeCount)
        : 1;
    let g = this.trimGain;
    if (g === 1 && target === 1) return;
    const k = this.trimCoef;
    for (let i = start; i < end; i++) {
      g += (target - g) * k;
      this.left[i] *= g;
      this.right[i] *= g;
    }
    this.trimGain = target === 1 && 1 - g < 1e-9 ? 1 : g;
  }
  render(frame: number, position: number, count: number, crackGain: number) {
    const end = position + count;
    const start = position;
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
      if (this.fadingCount) {
        for (let j = 0; j < this.fading.length; j++) {
          const voice = this.fading[j];
          if (!voice) continue;
          const stop = Math.min(
            n,
            this.rampLength - voice.fadeAge,
            voice.life - voice.age,
          );
          for (let i = 0; i < stop; i++) {
            const x = voice.next(crackGain) * this.ramp[voice.fadeAge++];
            this.left[position + i] += x * voice.left;
            this.right[position + i] += x * voice.right;
          }
          if (voice.fadeAge >= this.rampLength || voice.age >= voice.life) {
            this.fading[j] = null;
            this.fadingCount--;
            this.free.push(voice);
          }
        }
      }
      position += n;
      frame += n;
    }
    this.applyTrim(start, end);
  }
  drain(out: EngineEvent[]) {
    let n = 0;
    while (this.read < this.write) {
      const i = this.read++ % EVENTS;
      const e = this.events[i];
      out.push({ ...e });
      n++;
    }
    return n;
  }
}
