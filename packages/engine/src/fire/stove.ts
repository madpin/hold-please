// Cast-iron, stone and forge bodies radiate into events so housing transmission and distance filter the ring.
// The chiminea adds a hollow firebox; forge bellows pulse the vent feeding its iron body.
import { exp2, LN2, sin } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import { Gate } from "./gate";
import { FIRE_BASE, FIRE_CODES } from "./ids";
import { ModalBank } from "./modal";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_STOVE_TRIM } from "./trims";

// Independent one-second Poisson processes concatenate on the absolute sample clock.
class ThermalTicks {
  private rng = new Rng(0);
  private second = -1;
  private next = 0;
  constructor(
    private rate: number,
    private seed: number,
  ) {}
  add(frame: number, probability: number, impulses: Float64Array) {
    const end = frame + BLOCK;
    let struck = false;
    for (
      let sec = Math.floor(frame / this.rate);
      sec * this.rate < end;
      sec++
    ) {
      const limit = Math.min(end, (sec + 1) * this.rate);
      if (sec !== this.second) {
        this.second = sec;
        this.rng.reset(hash(this.seed, FIRE_BASE + FIRE_CODES.thermal, sec));
        this.next = this.rate * (sec + this.rng.exponential(1));
      }
      while (this.next < limit) {
        const at = Math.floor(this.next) - frame;
        const accept = this.rng.uniform(),
          u = this.rng.uniform();
        if (at >= 0 && accept < probability) {
          // Inverse amplitude CDF for energy exponent 1.5, bounded over 40 dB.
          impulses[at] += 0.9 / (100 - 99 * u);
          struck = true;
        }
        this.next += this.rate * this.rng.exponential(1);
      }
    }
    return struck;
  }
}

export function createStove(init: FireComponentInit): FireComponent {
  const { rate, seed, quality } = init;
  const gate = new Gate(rate),
    bank = new ModalBank(rate, quality, seed);
  const ticks = new ThermalTicks(rate, seed),
    vent = init.rng(0, -1);
  const impulses = new Float64Array(BLOCK),
    ring = new Float64Array(BLOCK);
  const seconds = BLOCK / rate;
  const alpha = (tau: number) => 1 - exp2(-seconds / (LN2 * tau));
  const doorAlpha = alpha(0.2),
    tempAlpha = alpha(35),
    draftAlpha = alpha(0.8);
  const airHigh = 1 - exp2((-2 * Math.PI * 600) / (rate * LN2));
  const airLow = 1 - exp2((-2 * Math.PI * 150) / (rate * LN2));
  let clearImpulses = false,
    clearRing = false;
  let temperature = Number.NaN,
    heatLast = 0,
    slope = 0,
    probability = 0;
  let closed = 0,
    previousClosed = 0,
    draft = 0.5,
    metal = 0,
    ventGain = 0;
  let high = 0,
    low = 0,
    cavityLow = 0,
    cavityBand = 0,
    cavityPole = 0;
  return {
    gate,
    block(d) {
      if (!quality || d.d.metal <= 0) {
        gate.target = 0;
        if (!gate.active) return;
        probability = ventGain = slope = 0;
        temperature = Number.NaN;
        return;
      }
      const housing = d.p.fire.housing;
      bank.configure(housing);
      const heat = d.curve.heat;
      if (!Number.isFinite(temperature)) {
        temperature = d.p.life.start === "embers" ? Math.max(0.85, heat) : 0;
        heatLast = heat;
      }
      slope += draftAlpha * (Math.abs(heat - heatLast) / seconds - slope);
      heatLast = heat;
      const difference = Math.abs(heat - temperature);
      temperature += tempAlpha * (heat - temperature);
      const motion = difference + 3 * slope;
      probability =
        motion > 0.002 ? d.p.stove.iron * Math.min(1, 0.05 + 1.6 * motion) : 0;
      previousClosed = closed;
      closed +=
        doorAlpha * ((housing === "stove" ? 1 - d.p.stove.door : 0) - closed);
      draft += draftAlpha * (d.curve.draft - draft);
      metal = d.d.metal;
      ventGain =
        d.p.flue.draft *
        d.p.stove.air *
        d.I *
        (0.25 + 0.75 * draft) *
        (0.06 + 0.24 * closed);
      if (housing === "forge") {
        ventGain *= 2.8 + 1.4 * sin(2 * Math.PI * (d.frame / rate) * 0.37);
      }
      cavityPole =
        housing === "chiminea"
          ? 2 *
            sin(
              (Math.PI *
                (d.d.hollowHzLo +
                  (d.d.hollowHzHi - d.d.hollowHzLo) *
                    (0.8 * (1 - d.p.fire.size) + 0.2 * draft))) /
                rate,
            )
          : 0;
      if (!cavityPole) cavityBand = cavityLow = 0;
      gate.target =
        (housing === "sauna" && d.I > 0) ||
        d.excite.count ||
        bank.active ||
        ventGain ||
        probability ||
        cavityBand ||
        closed > 1e-8
          ? 1
          : 0;
    },
    render(d, bus) {
      if (!gate.active && !gate.start) return;
      if (clearImpulses) impulses.fill(0);
      const strikes = gate.target ? Math.min(256, d.excite.count) : 0;
      for (let j = 0; j < strikes; j++)
        impulses[d.excite.at[j]] += d.excite.amp[j];
      const thermal =
        probability > 0 && ticks.add(d.frame, probability, impulses);
      const struck = strikes > 0 || thermal;
      clearImpulses = struck;
      if (clearRing) ring.fill(0);
      clearRing = bank.active || struck;
      if (clearRing) {
        bank.render(ring, 0, BLOCK, struck ? impulses : undefined);
      } else if (
        !ventGain &&
        !cavityBand &&
        !closed &&
        d.p.fire.housing !== "sauna"
      ) {
        if (!gate.active) high = low = 0;
        return;
      }
      const { low: body, bed, air, events } = bus;
      const sauna = d.p.fire.housing === "sauna";
      const ringGain = FIRE_STOVE_TRIM * metal;
      let shut = previousClosed;
      const step = (closed - shut) / BLOCK;
      for (let i = 0; i < BLOCK; i++) {
        shut += step;
        const g = gate.gain[i];
        // The shut door attenuates interior crackle and sends upper combustion bands
        // through Housing's existing 1.9 kHz pole. The exterior iron ring follows.
        if (sauna) {
          // A portion of the hearth's low body reaches the listener through the stone pile.
          const stone = 0.4 * g * body.mid[i];
          body.mid[i] -= stone;
          events.mid[i] += stone;
        }
        const seal = shut * g;
        if (seal > 1e-9) {
          const leak = 1 - 0.62 * seal;
          events.mid[i] = leak * (events.mid[i] + seal * bed.mid[i]);
          events.side[i] = leak * (events.side[i] + seal * bed.side[i]);
          bed.mid[i] *= 1 - seal;
          bed.side[i] *= 1 - seal;
          air.mid[i] *= leak;
          air.side[i] *= leak;
        }
        let noise = 0;
        if (ventGain > 0) {
          high += airHigh * (2 * vent.uniform() - 1 - high);
          low += airLow * (high - low);
          noise = (high - low) * ventGain * (0.8 + 0.2 * d.gust[i]);
        }
        if (cavityPole) {
          cavityLow += cavityPole * cavityBand;
          cavityBand +=
            impulses[i] * 0.35 +
            cavityPole * (noise - cavityLow - 0.18 * cavityBand);
          noise += cavityBand;
        }
        events.mid[i] +=
          ringGain * g * ((1 + 0.55 * shut) * ring[i] + 0.32 * noise);
      }
      if (Math.abs(cavityBand) + Math.abs(cavityLow) < 1e-9)
        cavityBand = cavityLow = 0;
      if (!gate.active) {
        bank.clear();
        high = low = cavityBand = cavityLow = closed = previousClosed = 0;
      }
    },
  };
}
