// Gas burner jet, combustion pressure and ignition transient.
import { exp2, LN2, pow, sin } from "../dsp/math";
import { DIRECTOR_KINDS, type FireBuses } from "./drive";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_GAS_TRIM } from "./trims";

const IGNITE = DIRECTOR_KINDS.indexOf("ignite");

export function createGas(init: FireComponentInit): FireComponent {
  const { rate, ring } = init;
  const gate = new Gate(rate),
    noise = init.rng(0, 0),
    ignition = init.rng(0, 1);
  const pole = (hz: number) => 1 - exp2((-2 * Math.PI * hz) / (rate * LN2));
  const hp = pole(100),
    lp = pole(400),
    split = pole(250);
  const jetHP = pole(2000),
    jetLP = pole(8000),
    hissHP = pole(3000);
  const duration = Math.max(1, Math.round(0.3 * rate)),
    thud = Math.max(1, Math.round(0.15 * rate));
  const fumpPhase = (2 * Math.PI * 58) / rate,
    sweepStart = pole(100),
    sweepEnd = pole(1200);
  const knotStep = Math.min(1, 1050 / rate);
  let knotPhase = 0,
    from = 0,
    to = 0,
    bodyLP = 0,
    bodyDC = 0,
    low = 0,
    airLP = 0,
    airDC = 0,
    hissDC = 0,
    previousAir = 0;
  let firstBlock = true,
    armed = false,
    crossing = false,
    nextCrossing = 0,
    age = duration,
    sweepLP = 0,
    sweepDC = 0;
  let level = 0,
    roar = 0,
    hiss = 0,
    width = 0,
    depth = 0,
    phase = init.rng(0, 2).uniform(),
    speed = 0;
  function whoosh(bus: FireBuses, at: number, end: number) {
    for (let i = at; i < end && age < duration; i++, age++) {
      const t = age / duration,
        k = sweepStart + (sweepEnd - sweepStart) * t;
      sweepLP =
        sweepLP + k * (2 * ignition.uniform() - 1 - sweepLP) + 1e-20 - 1e-20;
      sweepDC = sweepDC + 0.5 * k * (sweepLP - sweepDC) + 1e-20 - 1e-20;
      const gain = level * gate.gain[i];
      bus.bed.mid[i] += gain * 18 * t * (1 - t) * (sweepLP - sweepDC);
      if (age < thud) {
        const u = age / thud;
        bus.low.mid[i] +=
          gain * 2.8 * u * (1 - u) * (1 - u) * sin(fumpPhase * age);
      }
    }
  }
  return {
    gate,
    block(d) {
      const gas = d.p.fuel.gas,
        candle = d.p.fire.housing === "candle";
      gate.target = !candle && gas > 0.02 ? 1 : 0;
      crossing = false;
      if (candle) {
        armed = false;
        age = duration;
      } else if (gas <= 0.45 || (firstBlock && gas <= 0.5)) armed = true;
      else if (gas > 0.5 && armed) {
        crossing = d.frame >= nextCrossing;
        armed = false;
      }
      firstBlock = false;
      if (!gate.active) {
        age = duration;
        return;
      }
      const { burn, fire } = d.p;
      level = FIRE_GAS_TRIM * gas * pow(d.I, 0.7);
      roar = burn.roar * exp2(fire.size);
      hiss = burn.hiss;
      width = 0.28 * burn.width;
      depth = 0.05 + 0.15 * burn.flicker;
      speed = ((5 + 25 * d.I) * BLOCK) / rate;
    },
    render(d, bus) {
      let trigger = crossing ? 0 : -1;
      if (gate.target)
        for (let j = 0; j < d.events.count; j++) {
          if (d.events.kind[j] === IGNITE) {
            trigger = d.events.at[j];
            break;
          }
        }
      if (age < duration) whoosh(bus, 0, trigger < 0 ? BLOCK : trigger);
      if (trigger >= 0) {
        const onset = d.frame + trigger;
        nextCrossing = onset + 3 * rate;
        age = 0;
        sweepLP = sweepDC = 0;
        if (level > 0)
          ring.emit("ignite", onset, 0, Math.sqrt(d.I * d.p.fuel.gas));
        whoosh(bus, trigger, BLOCK);
      }
      let jet = 1 + depth * (4 * Math.abs(phase - 0.5) - 1);
      phase = (phase + speed) % 1;
      const jetStep =
        (1 + depth * (4 * Math.abs(phase - 0.5) - 1) - jet) / BLOCK;
      let fraction = knotPhase,
        a = from,
        b = to,
        bodyPole = bodyLP,
        dc = bodyDC,
        bass = low,
        jetPole = airLP,
        jetDC = airDC,
        hissPole = hissDC,
        side = previousAir;
      const lowMid = bus.low.mid,
        bedMid = bus.bed.mid,
        airMid = bus.air.mid,
        airSide = bus.air.side,
        gains = gate.gain,
        gust = d.gust;
      const bodyLevel = roar,
        hissLevel = hiss,
        spread = width,
        strength = level;
      for (let i = 0; i < BLOCK; i++) {
        const white = 2 * noise.uniform() - 1;
        fraction += knotStep;
        if (fraction >= 1) {
          fraction -= 1;
          a = b;
          b = white;
        }
        // Band-limited pressure excitation avoids sharp edges on the combustion body.
        bodyPole += lp * (a + (b - a) * fraction - bodyPole);
        dc += hp * (bodyPole - dc);
        const pressure = 2 * (bodyPole - dc);
        const body = (bodyLevel * pressure) / (0.08 + Math.abs(pressure));
        bass += split * (body - bass);
        jetPole += jetLP * (white - jetPole);
        jetDC += jetHP * (jetPole - jetDC);
        hissPole += hissHP * (jetPole - hissPole);
        const airPressure =
          1.3 * jet * (jetPole - jetDC) + 0.8 * (jetPole - hissPole);
        const air =
          (hissLevel * airPressure) / (1 + 0.9 * Math.abs(airPressure));
        const gain = strength * gains[i] * (0.9 + 0.1 * gust[i]);
        lowMid[i] += gain * bass;
        bedMid[i] += gain * (body - bass);
        airMid[i] += gain * air;
        airSide[i] += gain * spread * side;
        side = air;
        jet += jetStep;
      }
      knotPhase = fraction;
      from = a;
      to = b;
      bodyLP = bodyPole + 1e-20 - 1e-20;
      bodyDC = dc + 1e-20 - 1e-20;
      low = bass + 1e-20 - 1e-20;
      airLP = jetPole + 1e-20 - 1e-20;
      airDC = jetDC + 1e-20 - 1e-20;
      hissDC = hissPole + 1e-20 - 1e-20;
      previousAir = side;
    },
  };
}
