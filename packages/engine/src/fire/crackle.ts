// Wood crackle scheduler. Stove excitation entries are in production order: at is
// the block offset (0..127), amp is pre-distance/pre-trim (ticks ×0.25, pops/thumps full).
import { hash, Rng } from "../dsp/rng";
import { Candidates, MAX_RATE } from "./candidates";
import { DIRECTOR_KINDS, type FireDrive } from "./drive";
import { Gate } from "./gate";
import { FIRE_BASE, FIRE_CODES } from "./ids";
import type { FireComponent, FireComponentInit } from "./registry";
import { eventAmplitude, onsetRates, SPECIES } from "./species";
import { BLOCK, EVENT_FLOOR } from "./trims";
import { KINDS, VoicePool } from "./voices";

class Onset {
  frame = 0;
  type = 0;
  amp = 0;
  pan = 0;
  voice = 0;
  id = 0;
  depth = 0;
}
// Sorted descending so the next onset pops from the end without moving entries.
class Pending {
  slots = Array.from({ length: 1024 }, () => new Onset());
  count = 0;
  add(
    frame: number,
    type: number,
    amp: number,
    pan: number,
    voice: number,
    id: number,
    depth: number,
  ) {
    if (this.count === this.slots.length) return;
    let i = this.count++;
    const e = this.slots[i];
    while (i && this.slots[i - 1].frame <= frame) {
      this.slots[i] = this.slots[i - 1];
      i--;
    }
    this.slots[i] = e;
    e.frame = frame;
    e.type = type;
    e.amp = amp;
    e.pan = pan;
    e.voice = voice;
    e.id = id;
    e.depth = depth;
  }
}
export function createCrackle(init: FireComponentInit): FireComponent {
  const { rate, seed, ring } = init,
    gate = new Gate(rate),
    candidates = new Candidates(seed, rate),
    pending = new Pending(),
    pool = new VoicePool(rate, init.quality),
    rng = new Rng(0),
    rates = new Float64Array(3);
  let nextTick = -Infinity,
    previous = -BLOCK;
  function director(d: FireDrive) {
    for (let i = 0; i < d.events.count; i++) {
      const kind = DIRECTOR_KINDS[d.events.kind[i]],
        frame = d.frame + d.events.at[i];
      if (
        kind !== "logAdded" &&
        kind !== "collapse" &&
        kind !== "ignite" &&
        kind !== "flare"
      )
        continue;
      const id = hash(seed, frame, i),
        strength =
          kind === "ignite"
            ? 0.18
            : Math.min(
                1,
                Math.max(
                  0,
                  kind === "logAdded" ? d.events.a[i] / 40 : d.events.a[i],
                ),
              );
      rng.reset(hash(id, FIRE_BASE + FIRE_CODES.cluster, 0));
      pending.add(
        frame,
        kind === "flare" || kind === "ignite" ? 1 : 3,
        strength,
        0.5,
        kind === "flare" ? 0.99 : rng.uniform(),
        id,
        3,
      );
      if (kind === "flare") continue;
      const count = kind === "ignite" ? 4 : 20 + Math.floor(40 * strength),
        span = kind === "ignite" ? 0.06 : 0.2 + 0.3 * rng.uniform();
      for (let j = 0; j < count; j++)
        pending.add(
          frame + 1 + Math.floor(rate * span * rng.uniform()),
          0,
          strength * (0.03 + 0.16 * rng.uniform()),
          rng.uniform(),
          rng.uniform(),
          hash(id, j, 1),
          3,
        );
    }
  }
  return {
    gate,
    block(d) {
      gate.target = d.d.woodFraction > 0.02 ? 1 : 0;
    },
    render(d, bus) {
      if (previous + BLOCK !== d.frame) {
        pool.reset();
        pending.count = 0;
      }
      previous = d.frame;
      const end = d.frame + BLOCK,
        { burn, fuel, fire } = d.p,
        s = SPECIES[fuel.species];
      if (gate.target) {
        director(d);
        onsetRates(d, rates);
        const scale =
          Math.sqrt(fuel.logSize / 14) * (0.65 + 0.85 * fire.size) * s.body;
        const tau = Math.max(
          1.3,
          Math.min(
            2.1,
            2 - 0.7 * burn.pop + s.shift - 0.1 * (fuel.resin - 0.3),
          ),
        );
        for (let sec = Math.floor(d.frame / rate); sec * rate < end; sec++)
          for (let t = 0; t < 3; t++) {
            const b = candidates.bin(t, sec);
            while (b.cursor < b.count && b.frames[b.cursor] < end) {
              const i = b.cursor++,
                k = 4 * i;
              if (
                b.frames[i] < d.frame ||
                b.uniforms[k] >= rates[t] / MAX_RATE[t]
              )
                continue;
              const amp = Math.min(
                1,
                scale * eventAmplitude(b.uniforms[k + 1], tau),
              );
              pending.add(
                b.frames[i],
                t,
                amp,
                b.uniforms[k + 2],
                b.uniforms[k + 3],
                hash(seed, sec, 256 * t + i),
                0,
              );
            }
          }
      } else pending.count = 0;
      let at = 0;
      while (pending.count) {
        const e = pending.slots[pending.count - 1];
        if (e.frame >= end) break;
        pending.count--;
        if (e.amp < d.d.eventFloor) continue;
        const offset = e.frame - d.frame;
        pool.render(at, offset, gate.gain, bus);
        at = offset;
        const pan =
          (2 * e.pan - 1) *
          burn.width *
          (0.3 + 0.7 * fire.size) *
          (e.amp > 0.03162 ? 1 : 0.12);
        pool.start(e.type, e.amp, pan, e.voice, d, e.frame);
        const perceptual = Math.min(
          1,
          Math.sqrt(
            e.amp * (d.d.eventFloor ? EVENT_FLOOR / d.d.eventFloor : 1),
          ),
        );
        if (e.type !== 0 || (perceptual > 0.08 && e.frame >= nextTick)) {
          ring.emit(KINDS[e.type], e.frame, pan, perceptual);
          if (!e.type) nextTick = e.frame + Math.ceil(rate / 20);
        }
        if (e.type !== 2 && d.excite.count < d.excite.at.length) {
          const k = d.excite.count++;
          d.excite.at[k] = offset;
          d.excite.amp[k] = e.amp * (e.type === 0 ? 0.25 : 1);
        }
        if (e.depth < 3) {
          const id = hash(e.id, FIRE_BASE + FIRE_CODES.cluster, e.depth);
          rng.reset(id);
          if (rng.uniform() < s.cluster * (0.4 + 0.6 * fuel.resin))
            pending.add(
              e.frame +
                Math.ceil(
                  rate * Math.min(0.08, 0.003 + rng.exponential(0.019)),
                ),
              e.type,
              e.amp * (0.3 + 0.5 * rng.uniform()),
              rng.uniform(),
              rng.uniform(),
              id,
              e.depth + 1,
            );
        }
      }
      pool.render(at, BLOCK, gate.gain, bus);
    },
  };
}
