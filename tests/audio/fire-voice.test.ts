import { expect, test } from "bun:test";
import { DIRECTOR_KINDS } from "../../packages/engine/src/fire/drive";
import { Gate } from "../../packages/engine/src/fire/gate";
import type { FireComponentSpec } from "../../packages/engine/src/fire/registry";
import {
  type FireBlockContext,
  FireVoice,
} from "../../packages/engine/src/fire/voice";
import type { FireTimelineChunk } from "../../packages/scene/src";

const init = { rate: 16000, seed: 42, quality: 2 as const, debugFinite: true };
function context(): FireBlockContext {
  return {
    frame: 0,
    timeSec: 3,
    windGust: 0.5,
    rainPresent: true,
    rainLevel: 1,
    layerGain: 1,
    quality: 2,
  };
}
function advance(ctx: FireBlockContext) {
  ctx.frame += 128;
  ctx.timeSec = 3 + ctx.frame / init.rate;
}
const chunk: FireTimelineChunk = {
  v: 1,
  kind: "fire",
  fv: 1,
  seed: 42,
  sliceHash: "test",
  t0: 3,
  t1: 4,
  curves: {
    burn: [
      [3, 0.35],
      [4, 0.7],
    ],
    heat: [[3, 0.33]],
    gust: [[3, 0.8]],
    mass: [[3, 0.6]],
    draft: [[3, 0.22]],
  },
  events: [
    { t: 3 + 127 / 16000, kind: "logAdded", size: 9 },
    { t: 3 + 128 / 16000, kind: "flare", strength: 0.4, dur: 2 },
    { t: 3 + 129 / 16000, kind: "kettle", bout: [1, 2, 3, 4] },
  ],
};
test("ordered components receive clock curves, excitation and the complete director payload", () => {
  const producer: FireComponentSpec = {
    id: "producer",
    code: 100,
    create: ({ rate }) => {
      const gate = new Gate(rate);
      return {
        gate,
        block() {
          gate.target = 1;
        },
        render(d) {
          d.excite.at[0] = 99;
          d.excite.amp[0] = 0.6;
          d.excite.count++;
        },
      };
    },
  };
  const consumer: FireComponentSpec = {
    id: "consumer",
    code: 101,
    create: ({ rate }) => {
      const gate = new Gate(rate);
      return {
        gate,
        block(d) {
          expect(d.excite.count).toBe(1);
          expect(d.excite.at[0]).toBe(99);
          expect(d.excite.amp[0]).toBe(0.6);
        },
        render() {},
      };
    },
  };
  const voice = new FireVoice(init, [producer, consumer]),
    ctx = context();
  voice.timeline.push(chunk, 3);
  voice.block(ctx);
  const d = voice.drive,
    e = d.events;
  expect(d.curve).toEqual({
    burn: 0.35,
    heat: 0.33,
    mass: 0.6,
    gust: 0.8,
    draft: 0.22,
  });
  expect(d.I).toBeCloseTo(0.3, 10);
  expect(d.rain.present).toBe(true);
  expect(d.rain.level).toBeCloseTo(1 - Math.exp(-128 / 16000), 7);
  expect(e.count).toBe(1);
  expect(e.at[0]).toBe(127);
  expect(DIRECTOR_KINDS[e.kind[0]]).toBe("logAdded");
  expect(e.a[0]).toBe(9);
  advance(ctx);
  voice.block(ctx);
  expect(d.curve.burn).toBeCloseTo(0.3528, 8);
  expect(e.count).toBe(2);
  expect(e.at[0]).toBe(0);
  expect(e.at[1]).toBe(1);
  expect(e.a[0]).toBe(0.4);
  expect(e.b[0]).toBe(2);
  expect(DIRECTOR_KINDS[e.kind[1]]).toBe("kettle");
  expect([e.a[1], e.b[1], e.c[1], e.cool[1]]).toEqual([1, 2, 3, 4]);
  voice.timeline.dropAfter(ctx.timeSec);
  advance(ctx);
  voice.block(ctx);
  expect(d.curve.burn).toBe(0.7);
  expect(e.count).toBe(0);
});
test("wind gust reaches the bed, choices switch immediately, and numeric controls ramp", () => {
  function energy(windGust: number) {
    const voice = new FireVoice(init),
      ctx = context();
    ctx.windGust = windGust;
    let sum = 0;
    for (let block = 0; block < 40; block++) {
      voice.block(ctx);
      if (block >= 20) for (const x of voice.fireMid) sum += x * x;
      advance(ctx);
    }
    return sum;
  }
  expect(energy(1) / energy(0)).toBeCloseTo((1.125 / 0.875) ** 2, 7);
  const voice = new FireVoice(init),
    ctx = context();
  voice.setParams(
    { fire: { distance: 15, housing: "stove" }, stove: { door: 0 } },
    0.2,
  );
  expect(voice.drive.p.fire.housing).toBe("stove");
  voice.block(ctx);
  expect(voice.drive.d.distance).toBeGreaterThan(2.5);
  expect(voice.drive.d.distance).toBeLessThan(15);
});
test("finite guards name the offending component, including control and excitation outputs", () => {
  for (const channel of ["gust", "excitation", "air"]) {
    const spec: FireComponentSpec = {
      id: `bad-${channel}`,
      code: 0,
      create(init) {
        const gate = new Gate(init.rate);
        return {
          gate,
          block() {
            gate.target = 1;
          },
          render(d, b) {
            if (channel === "gust") d.gust[31] = NaN;
            if (channel === "excitation") {
              d.excite.count++;
              d.excite.amp[0] = Infinity;
            }
            if (channel === "air") b.air.side[11] = NaN;
          },
        };
      },
    };
    expect(() => new FireVoice(init, [spec]).block(context())).toThrow(spec.id);
  }
});
test("finite component samples that overflow the final fire mix identify the output bus", () => {
  const component: FireComponentSpec = {
    id: "hot",
    code: 0,
    create({ rate }) {
      const gate = new Gate(rate);
      return {
        gate,
        block() {
          gate.target = 1;
        },
        render(_, buses) {
          buses.low.mid[0] = Number.MAX_VALUE;
        },
      };
    },
  };
  expect(() => new FireVoice(init, [component]).block(context())).toThrow(
    "fire mid bus",
  );
});
