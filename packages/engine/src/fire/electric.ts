// Electric motor, fan air, speaker ticks and thermostat relay.
import { Biquad } from "../dsp/biquad";
import { cos, exp2, pow, sin } from "../dsp/math";
import { hash, type Rng } from "../dsp/rng";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_ELECTRIC_TRIM } from "./trims";

const TAU = 2 * Math.PI;
const CYCLE = 4096;

function motorCycle(first: number, last: number) {
  const wave = new Float32Array(CYCLE);
  // Cache a complete phase rotation of each mains-locked harmonic.
  for (let h = first; h <= last; h++) {
    const angle = (TAU * h) / CYCLE;
    const c = cos(angle),
      s = sin(angle),
      amplitude = 0.5 ** (h - 1);
    let x = 1,
      y = 0;
    for (let i = 0; i < CYCLE; i++) {
      wave[i] += amplitude * y;
      const next = c * x - s * y;
      y = s * x + c * y;
      x = next;
    }
  }
  return wave;
}

function impulse(rate: number, rng: Rng, relay: boolean) {
  const data = new Float32Array(Math.ceil(rate * (relay ? 0.0018 : 0.009)));
  const filter = new Biquad();
  filter.configure("bandpass", rate, relay ? 3400 : 2250, relay ? 1.4 : 1.8);
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / data.length;
    data[i] = filter.nextBandpass(2 * rng.uniform() - 1) * (1 - t) ** 3;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] /= peak;
  return data;
}

const bass = motorCycle(1, 2),
  harmonics = motorCycle(3, 6),
  blade = motorCycle(1, 1);

export function createElectric(init: FireComponentInit): FireComponent {
  const { rate, ring } = init,
    gate = new Gate(rate);
  const air = init.rng(0, 0),
    seed = init.rng(0, 1).uint32();
  const sounds = init.rng(0, 2);
  const tick = impulse(rate, sounds, false),
    relay = impulse(rate, sounds, true);
  const motorStep = (100 * CYCLE) / rate;
  const bassAir = new Biquad(),
    trebleAir = new Biquad();
  bassAir.configure("bandpass", rate, 866, 0.866);
  trebleAir.configure("bandpass", rate, 3873, 1.94);
  // Crossfade seeded cuts of filtered turbulence. The broadband vent can
  // then run without two audio-rate filters for each open electric layer.
  const length = 8192;
  const fanNoise = new Float32Array(length),
    ventNoise = new Float32Array(length);
  const fanSeam = new Float32Array(BLOCK),
    ventSeam = new Float32Array(BLOCK);
  for (let i = 0; i < length; i++) {
    const white = 2 * air.uniform() - 1;
    fanNoise[i] = 0.17 * bassAir.nextBandpass(white);
    ventNoise[i] = trebleAir.nextBandpass(white);
  }
  let noisePosition = 0,
    blocksLeft = 0;
  const motor = init.rng(0, 3);
  const phaseOffset = motor.uniform() * CYCLE;
  const stereoPhase = Math.round(CYCLE * (0.03 + 0.02 * motor.uniform()));
  const stereoLevel = 0.85 + 0.1 * motor.uniform();
  // Store the two pickups in mid/side form with equal total motor power.
  const motorMid = new Float32Array(CYCLE),
    motorSide = new Float32Array(CYCLE);
  // The calibrated low motor has mean-square power 0.6642, including the blade.
  const bladeLevel = 0.045;
  const pickupGain = Math.sqrt(
    (0.6642 - bladeLevel ** 2 / 2) / ((0.625 * (1 + stereoLevel ** 2)) / 2),
  );
  for (let i = 0; i < CYCLE; i++) {
    const left = bass[i],
      right = stereoLevel * bass[(i + stereoPhase) & (CYCLE - 1)];
    motorMid[i] = 0.5 * pickupGain * (left + right);
    motorSide[i] = 0.5 * pickupGain * (left - right);
  }
  let rotorPhase = motor.uniform() * CYCLE,
    motorLevel = 1;
  let tickAt = -Infinity,
    relayAt = -Infinity,
    tickAmp = 0;
  const relayFrame = (index: number) =>
    Math.round(
      rate * (22.5 + 55 * index + (35 * hash(seed, 1, index)) / 4294967296),
    );
  let relayIndex = 0,
    nextRelay = relayFrame(0);

  return {
    gate,
    block(d) {
      gate.target = d.p.fuel.electric > 0.02 ? 1 : 0;
    },
    render(d, bus) {
      const { burn, fuel, fire } = d.p;
      const gain = FIRE_ELECTRIC_TRIM * fuel.electric * pow(d.I, 0.7);
      const body = burn.roar * exp2(fire.size);
      const rotorStep =
        ((125 * CYCLE) / rate) * (1 + 0.022 * sin(TAU * 0.37 * d.timeSec));
      // Small changes in motor load broaden the envelope around the mains lines.
      const nextLevel = 0.68 + 0.64 * motor.uniform();
      const levelStep = (nextLevel - motorLevel) / BLOCK;
      let phase = (d.frame * motorStep + phaseOffset) % CYCLE,
        rotor = rotorPhase;
      const low = bus.low.mid,
        bed = bus.bed.mid,
        airMid = bus.air.mid,
        airSide = bus.air.side;
      const flicker = 0.025 * burn.flicker,
        hiss = 0.13 * burn.hiss,
        width = burn.width;
      const gains = gate.gain,
        gust = d.gust;
      let fanSource = fanNoise,
        ventSource = ventNoise,
        start = noisePosition;
      if (blocksLeft === 0) {
        const previous = noisePosition;
        blocksLeft = 4 + Math.floor(12 * air.uniform());
        noisePosition = Math.floor(
          air.uniform() * (length - (blocksLeft + 1) * BLOCK),
        );
        for (let i = 0; i < BLOCK; i++) {
          const fade = (i + 1) / BLOCK;
          fanSeam[i] =
            fanNoise[previous + i] +
            fade * (fanNoise[noisePosition + i] - fanNoise[previous + i]);
          ventSeam[i] =
            ventNoise[previous + i] +
            fade * (ventNoise[noisePosition + i] - ventNoise[previous + i]);
        }
        fanSource = fanSeam;
        ventSource = ventSeam;
        start = 0;
      }
      blocksLeft--;
      noisePosition += BLOCK;
      for (let i = 0; i < BLOCK; i++) {
        const index = phase & (CYCLE - 1);
        const hum = motorMid[index],
          upper = harmonics[index];
        const rotorSample = blade[rotor & (CYCLE - 1)];
        phase += motorStep;
        rotor += rotorStep;
        const g = gain * gains[i] * (1 + flicker * (gust[i] - 1));
        const motorGain = g * body * motorLevel;
        motorLevel += levelStep;
        low[i] += motorGain * (hum + bladeLevel * rotorSample);
        bus.bed.side[i] += motorGain * width * motorSide[index];
        const fan = fanSource[start + i];
        const vent = hiss * ventSource[start + i];
        bed[i] += g * fan + motorGain * upper;
        airMid[i] += g * vent;
        airSide[i] += g * width * (0.28 * fan - 0.5 * vent);
      }
      rotorPhase = rotor % CYCLE;
      // One speaker tick per cell, quantised to 10 ms inside its jitter window.
      const speed = burn.crackle * (0.7 + 0.3 * d.I);
      const ticksPerSecond =
        speed > 0.72 ? 4 : speed > 0.32 ? 3 : speed > 0.15 ? 2 : 1;
      const cell = Math.floor((d.frame * ticksPerSecond) / rate);
      const jitter = hash(seed, ticksPerSecond, cell) / 4294967296;
      const onset = Math.round(
        (Math.round((100 * (cell + 0.17 + 0.66 * jitter)) / ticksPerSecond) *
          rate) /
          100,
      );
      if (burn.crackle > 0 && onset >= d.frame && onset < d.frame + BLOCK) {
        tickAt = onset;
        tickAmp =
          (0.5 + (0.5 * hash(seed, 0, onset)) / 4294967296) * 4 * burn.crackle;
      }
      // Locate the next jittered relay cell directly after long periods with the gate closed.
      if (nextRelay < d.frame) {
        relayIndex = Math.max(0, Math.floor((d.frame / rate - 22.5) / 55));
        nextRelay = relayFrame(relayIndex);
        if (nextRelay < d.frame) nextRelay = relayFrame(++relayIndex);
      }
      if (nextRelay < d.frame + BLOCK) {
        relayAt = nextRelay;
        if (gain * gate.gain[relayAt - d.frame] > d.d.eventFloor)
          ring.emit("relay", relayAt, 0, Math.min(1, Math.sqrt(gain)));
        nextRelay = relayFrame(++relayIndex);
      }
      for (
        let i = Math.max(0, tickAt - d.frame);
        i < Math.min(BLOCK, tickAt + tick.length - d.frame);
        i++
      ) {
        bus.events.mid[i] +=
          gain * gate.gain[i] * tickAmp * tick[d.frame + i - tickAt];
      }
      for (
        let i = Math.max(0, relayAt - d.frame);
        i < Math.min(BLOCK, relayAt + relay.length - d.frame);
        i++
      ) {
        bus.events.mid[i] +=
          2.5 * gain * gate.gain[i] * relay[d.frame + i - relayAt];
      }
    },
  };
}
