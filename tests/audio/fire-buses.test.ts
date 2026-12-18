// Probe the room and distance transfer with a single component and constant input power.
import { expect, test } from "bun:test";
import type { FireBuses } from "../../packages/engine/src/fire/drive";
import { Gate } from "../../packages/engine/src/fire/gate";
import type { FireComponentSpec } from "../../packages/engine/src/fire/registry";
import { FireVoice } from "../../packages/engine/src/fire/voice";

function probe(
  bus: keyof FireBuses,
  distance: number,
  housing: "camp" | "stove",
  rainLevel = 0,
) {
  const component: FireComponentSpec = {
    id: "transfer-probe",
    code: 0,
    create({ rate }) {
      const gate = new Gate(rate);
      return {
        gate,
        block() {
          gate.target = 1;
        },
        render(_, buses) {
          for (let i = 0; i < 128; i++) {
            // Alternating polarity probes the top of the spectrum.
            buses[bus].mid[i] += (i % 2 ? -0.01 : 0.01) * gate.gain[i];
          }
        },
      };
    },
  };
  const voice = new FireVoice({ rate: 48000, seed: 1, quality: 2 }, [
    component,
  ]);
  voice.setParams({ fire: { distance, housing }, stove: { door: 0 } }, 0);
  for (let frame = 0; frame < 5 * 48000; frame += 128) {
    voice.block({
      frame,
      timeSec: frame / 48000,
      quality: 2,
      rainPresent: rainLevel > 0,
      rainLevel,
      windGust: 0.5,
      layerGain: 1,
    });
  }
  const rms = (b: Float64Array) =>
    Math.sqrt(b.reduce((sum, x) => sum + x * x, 0) / b.length);
  return { direct: rms(voice.fireMid), send: rms(voice.fireSend) };
}

test("distance filters upper buses and limits reflected roar", () => {
  const near = probe("low", 1, "camp");
  const far = probe("low", 10, "camp");
  expect(20 * Math.log10(near.direct / far.direct)).toBeCloseTo(26.76, 1);
  expect(
    20 * Math.log10(far.send / far.direct / (near.send / near.direct)),
  ).toBeCloseTo(-1.38, 1);
  for (const bus of ["bed", "air", "events", "foley"] as const) {
    const nearBand = probe(bus, 1, "camp");
    const farBand = probe(bus, 10, "camp");
    expect(farBand.direct / nearBand.direct).toBeLessThan(
      far.direct / near.direct,
    );
    expect(
      20 *
        Math.log10(
          farBand.send / farBand.direct / (nearBand.send / nearBand.direct),
        ),
    ).toBeCloseTo(15, 1);
  }
});

test("enclosure filters event and air buses, and heavy rain ducks the air bus", () => {
  for (const bus of ["air", "events"] as const) {
    expect(probe(bus, 2.5, "stove").direct).toBeLessThan(
      probe(bus, 2.5, "camp").direct,
    );
  }
  const quiet = probe("air", 2.5, "camp").direct;
  const rain = probe("air", 2.5, "camp", 1).direct;
  expect(20 * Math.log10(rain / quiet)).toBeCloseTo(-3, 1);
});
