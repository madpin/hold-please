// Combustion roar, resonant flame lapping, and moisture hiss.
import { exp2, LN2, pow } from "../dsp/math";
import type { Rng } from "../dsp/rng";
import { Gate } from "./gate";
import { FIRE_CODES } from "./ids";
import type { FireComponent, FireComponentInit } from "./registry";
import {
  BLOCK,
  FIRE_BED_TRIM,
  FIRE_HISS_TRIM,
  FIRE_LAPPING_TRIM,
} from "./trims";

export { FIRE_BED_TRIM } from "./trims";

function fillNoise(noise: Float64Array, rng: Rng) {
  for (let i = 0; i < BLOCK; i++) noise[i] = 2 * rng.uniform() - 1;
}

function softClip(x: number) {
  if (x >= 3) return 1;
  if (x <= -3) return -1;
  const xx = x * x;
  return (x * (27 + xx)) / (27 + 9 * xx);
}

export function createBed(init: FireComponentInit): FireComponent {
  const { rate } = init;
  const rng = (code: number, index = 0) =>
    init.rng(code - FIRE_CODES.roar, index);
  const roar = rng(FIRE_CODES.roar),
    side = rng(FIRE_CODES.side),
    lapping = rng(FIRE_CODES.lapping),
    hiss = rng(FIRE_CODES.hiss),
    envelope = rng(FIRE_CODES.hiss, 1);
  const gate = new Gate(rate),
    roarGate = new Gate(rate),
    lapGate = new Gate(rate),
    hissGate = new Gate(rate);
  const pole = (hz: number) => 1 - exp2((-2 * Math.PI * hz) / (rate * LN2));
  const hp25 = pole(25),
    split = pole(250),
    hp3k = pole(3000),
    lp9k = pole(9000);
  const upperRoarGain = 0.19;
  const smooth = pole(BLOCK * 3),
    motionPole = pole(BLOCK * 0.8);
  const noise = new Float64Array(BLOCK);
  const midState = {
    deep: 0,
    body: 0,
    high: 0,
    dc: 0,
    crossover: 0,
    crossoverLow: 0,
  };
  const sideState = { sideBody: 0, sideLow: 0, sideHigh: 0 };
  const lapState = { lapExcite: 0, lapBand: 0, lapLow: 0, lapDc: 0 };
  const hissState = { hissLow: 0, steamBand: 0 };
  let a = pole(40),
    b = pole(250),
    c = pole(1600),
    corner = 1,
    lapPole = 0,
    damping = 0,
    lapDrive = 0,
    roarLevel = 0,
    lapLevel = 0,
    hissLevel = 0,
    wetLevel = 0,
    width = 0;
  const hissGains = { wet: 0, dry: 0 };
  let hissTarget = envelope.uniform(),
    hissMotion = hissTarget,
    burst = 0,
    burstStep = 0;

  return {
    gate,
    block(d) {
      const { fire, burn, fuel } = d.p;
      const wood = Math.max(0, d.d.woodFraction);
      roarGate.target = wood > 0 && burn.roar > 0 ? 1 : 0;
      lapGate.target =
        d.quality > 0 && roarGate.target && burn.flicker > 0 ? 1 : 0;
      hissGate.target =
        d.quality > 0 && wood > 0 && (burn.hiss > 0 || fuel.moisture > 0.1)
          ? 1
          : 0;
      // Each child ramps no higher than its parent, which opens for either path.
      gate.target = roarGate.target || hissGate.target;
      if (!gate.active) return;
      roarGate.step();
      lapGate.step();
      hissGate.step();
      const species =
        fuel.species === "oak" ? 0.82 : fuel.species === "pine" ? 1.12 : 1;
      corner +=
        smooth *
        (species * (1.3 - 0.75 * fire.size) * (0.55 + 0.75 * d.I) - corner);
      a = pole(40 * corner);
      b = pole(250 * corner);
      c = pole(1600 * corner * (1 - 0.4 * fuel.moisture));
      width = burn.width;
      const strength =
        wood * pow(d.I, 0.7) * exp2(fire.size - (4 / 6.0206) * fuel.moisture);
      if (roarGate.target) {
        // Normalise the noise bandwidth so moving the corner preserves the size gain.
        roarLevel =
          FIRE_BED_TRIM *
          strength *
          burn.roar *
          Math.sqrt(
            ((rate / (40 * corner)) * (1 + 25 / (40 * corner))) / 1.625,
          );
      }
      if (lapGate.target) {
        lapLevel =
          FIRE_LAPPING_TRIM *
          strength *
          burn.roar *
          (0.55 + 0.45 * burn.flicker);
        lapPole = (2 * Math.PI * (60 - 35 * fire.size)) / rate;
        damping = 1 / (3 + 5 * burn.flicker);
        lapDrive = 22 + 78 * burn.flicker;
      }
      if (hissGate.target) {
        hissLevel =
          FIRE_HISS_TRIM *
          wood *
          d.I *
          burn.hiss *
          (fuel.species === "birch" ? 1.25 : 1);
        wetLevel = FIRE_HISS_TRIM * wood * d.I * fuel.moisture;
      }
      if (hissGate.active) {
        if (envelope.uniform() < BLOCK / rate) hissTarget = envelope.uniform();
        hissMotion += motionPole * (hissTarget - hissMotion);
        if (
          burst <= 0 &&
          envelope.uniform() < (BLOCK / rate) * (0.6 + 4 * fuel.moisture)
        ) {
          burst = 1;
          burstStep = BLOCK / (rate * (0.02 + 0.28 * envelope.uniform()));
        }
      }
    },
    render(d, bus) {
      const { gust } = d;
      const { low, bed, air: airBus } = bus;
      if (roarGate.active || roarGate.start > 0) {
        let { deep, body, high, dc, crossover, crossoverLow } = midState;
        fillNoise(noise, roar);
        for (let i = 0; i < BLOCK; i++) {
          const white = noise[i];
          high = high + c * (white - high) + 1e-20 - 1e-20;
          deep = deep + a * (high - deep) + 1e-20 - 1e-20;
          body = body + b * (deep - body) + 1e-20 - 1e-20;
          const pressure = 0.7 * deep + 0.3 * body + 0.012 * high;
          dc = dc + hp25 * (pressure - dc) + 1e-20 - 1e-20;
          const mid = pressure - dc;
          crossover = crossover + split * (mid - crossover) + 1e-20 - 1e-20;
          // Polarity-invert the second-order high branch so both bands meet in phase.
          crossoverLow =
            crossoverLow + split * (crossover - crossoverLow) + 1e-20 - 1e-20;
          const gain = roarLevel * roarGate.gain[i] * gust[i];
          low.mid[i] += gain * crossoverLow;
          bed.mid[i] -=
            upperRoarGain * gain * (mid - 2 * crossover + crossoverLow);
        }
        midState.deep = deep;
        midState.body = body;
        midState.high = high;
        midState.dc = dc;
        midState.crossover = crossover;
        midState.crossoverLow = crossoverLow;
        if (d.quality === 2) {
          let { sideBody, sideLow, sideHigh } = sideState;
          fillNoise(noise, side);
          for (let i = 0; i < BLOCK; i++) {
            const gain = roarLevel * roarGate.gain[i] * gust[i];
            const stereo = noise[i];
            sideHigh = sideHigh + c * (stereo - sideHigh) + 1e-20 - 1e-20;
            sideBody = sideBody + a * (sideHigh - sideBody) + 1e-20 - 1e-20;
            sideLow = sideLow + split * (sideBody - sideLow) + 1e-20 - 1e-20;
            bed.side[i] += upperRoarGain * gain * width * (sideBody - sideLow);
          }
          sideState.sideBody = sideBody;
          sideState.sideLow = sideLow;
          sideState.sideHigh = sideHigh;
        }
      }
      if (lapGate.active || lapGate.start > 0) {
        let { lapExcite, lapBand, lapLow, lapDc } = lapState;
        fillNoise(noise, lapping);
        for (let i = 0; i < BLOCK; i++) {
          lapExcite =
            lapExcite + split * (noise[i] - lapExcite) + 1e-20 - 1e-20;
          lapLow = lapLow + lapPole * lapBand + 1e-20 - 1e-20;
          lapBand =
            lapBand +
            lapPole * (lapExcite - lapLow - damping * lapBand) +
            1e-20 -
            1e-20;
          const flame = softClip(lapDrive * lapBand);
          lapDc = lapDc + hp25 * (flame - lapDc) + 1e-20 - 1e-20;
          low.mid[i] += lapLevel * lapGate.gain[i] * gust[i] * (flame - lapDc);
        }
        lapState.lapExcite = lapExcite;
        lapState.lapBand = lapBand;
        lapState.lapLow = lapLow;
        lapState.lapDc = lapDc;
      }
      if (hissGate.active || hissGate.start > 0) {
        let { hissLow, steamBand } = hissState;
        fillNoise(noise, hiss);
        let { dry: dryGain, wet: wetGain } = hissGains;
        const dryTarget = hissLevel * hissMotion * hissMotion;
        const wetTarget = wetLevel * 4 * burst * (1 - burst);
        const dryStep = (dryTarget - dryGain) / BLOCK,
          wetStep = (wetTarget - wetGain) / BLOCK;
        for (let i = 0; i < BLOCK; i++) {
          const white = noise[i];
          hissLow = hissLow + hp3k * (white - hissLow) + 1e-20 - 1e-20;
          const air = white - hissLow;
          steamBand = steamBand + lp9k * (air - steamBand) + 1e-20 - 1e-20;
          dryGain += dryStep;
          wetGain += wetStep;
          airBus.mid[i] +=
            hissGate.gain[i] * gust[i] * (dryGain * air + wetGain * steamBand);
        }
        hissGains.dry = dryGain;
        hissGains.wet = wetGain;
        hissState.hissLow = hissLow;
        hissState.steamBand = steamBand;
        burst = Math.max(0, burst - burstStep);
      }
    },
  };
}
