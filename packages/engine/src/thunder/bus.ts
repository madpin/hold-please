// Sample-clock thunder playback, pending flashes and lightning notifications.
import type { EngineEvent } from "../engine";
import {
  type LightningCandidate,
  resolveStrike,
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

type Pending = {
  flash: number;
  onset: number;
  event: LightningEvent;
  voice: ThunderVoice;
};
export class ThunderBus {
  private readonly pending = Array<Pending | null>(16).fill(null);
  private readonly active = Array<ThunderVoice | null>(3).fill(null);
  private readonly events = Array<LightningEvent | null>(32).fill(null);
  private readonly free: ThunderVoice[];
  private read = 0;
  private write = 0;
  private wake = Infinity;
  private activeCount = 0;
  private fadeLeft = 0;
  private fadeRight = 0;
  private fade = 0;
  left = 0;
  right = 0;
  constructor(
    private readonly rate: number,
    private readonly mono: boolean,
  ) {
    this.free = Array.from({ length: 19 }, () => new ThunderVoice(rate));
  }
  trigger(candidate: LightningCandidate, scene: ThunderScene, frame: number) {
    const index = this.pending.indexOf(null);
    if (index < 0) return false;
    const voice = this.free.pop();
    if (!voice) return false;
    const strike = resolveStrike(candidate, scene, 1, voice.plan);
    voice.prepare(strike, scene.thunder.roll, scene.thunder.power, this.mono);
    const { distM, energy, bearing, strokes, flashSeed, delaySec } = strike;
    const event: LightningEvent = {
      type: "lightning",
      frame,
      distM,
      energy,
      bearing,
      strokes,
      flashSeed,
      delaySec,
    };
    this.pending[index] = {
      flash: frame,
      onset: frame + Math.round(delaySec * this.rate),
      event,
      voice,
    };
    this.wake = Math.min(frame, this.wake);
    return true;
  }
  private dispatch(frame: number) {
    this.wake = Infinity;
    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      if (!p) continue;
      if (p.flash === frame) {
        this.events[this.write++ % 32] = p.event;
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
        this.pending[i] = null;
      } else this.wake = Math.min(this.wake, p.flash, p.onset);
    }
  }
  next(frame: number) {
    if (frame === this.wake) this.dispatch(frame);
    this.left = 0;
    this.right = 0;
    if (!this.activeCount && !this.fade) return;
    for (let j = 0; j < 3; j++) {
      const voice = this.active[j];
      if (!voice) continue;
      const x = voice.next();
      this.left += x * voice.left;
      this.right += x * voice.right;
      if (voice.age >= voice.life) {
        this.active[j] = null;
        this.activeCount--;
        this.free.push(voice);
      }
    }
    if (this.fade) {
      this.left += (this.fadeLeft * this.fade) / 128;
      this.right += (this.fadeRight * this.fade--) / 128;
    }
  }
  drain(out: EngineEvent[]) {
    let n = 0;
    while (this.read < this.write) {
      const i = this.read++ % 32;
      const e = this.events[i];
      if (e) {
        out.push(e);
        n++;
      }
      this.events[i] = null;
    }
    return n;
  }
}
