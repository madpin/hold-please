import { expect, spyOn, test } from "bun:test";
import { Engine } from "../../packages/engine/src";
import { Rng } from "../../packages/engine/src/dsp/rng";
import { createBuses, createDrive } from "../../packages/engine/src/fire/drive";
import { FireEventRing } from "../../packages/engine/src/fire/events";
import { Gate } from "../../packages/engine/src/fire/gate";
import { ModalBank } from "../../packages/engine/src/fire/modal";
import {
  FIRE_COMPONENTS,
  type FireComponentSpec,
} from "../../packages/engine/src/fire/registry";
import { createStove } from "../../packages/engine/src/fire/stove";
import { FireVoice } from "../../packages/engine/src/fire/voice";
import { FIRE_PRESETS } from "../../packages/scene/src";
import { spectrum } from "../../tools/audio-analysis";

const rate = 48000,
  seed = 102,
  quality = 2 as const;
const wood = FIRE_PRESETS["fire/wood-stove"];
function record(data: unknown) {
  if (process.env.HP_FIRE_MEASURE) console.log(data);
}
function voiceAudio(
  specs: readonly FireComponentSpec[],
  door: number,
  modalOnly = false,
) {
  const voice = new FireVoice(
    { rate, seed, quality, debugFinite: true },
    specs,
  );
  voice.setParams(wood.layers[0].params, 0);
  voice.setParams(
    {
      fire: { distance: 1.5 },
      stove: { door, ...(modalOnly ? { air: 0 } : {}) },
    },
    0,
  );
  const buffer = new Float32Array(16 * rate);
  for (let frame = 0; frame < buffer.length; frame += 128) {
    voice.block({
      frame,
      timeSec: frame / rate,
      quality,
      windGust: 0.6,
      layerGain: 1,
      rainLevel: 0,
      rainPresent: false,
    });
    buffer.set(voice.fireMid, frame);
  }
  return buffer;
}

test("closed glass attenuates upper combustion bands and the seeded iron body sits below the bed", () => {
  const hf = (pcm: Float32Array) =>
    spectrum(pcm.subarray(rate), 2048)
      .slice(Math.ceil((2000 * 2048) / rate))
      .reduce((a, b) => a + b, 0);
  const doorDb =
    10 *
    Math.log10(
      hf(voiceAudio(FIRE_COMPONENTS, 0)) / hf(voiceAudio(FIRE_COMPONENTS, 1)),
    );
  const erase: FireComponentSpec = {
    id: "isolate body",
    code: 0,
    create() {
      const gate = new Gate(rate);
      return {
        gate,
        block() {
          gate.target = 1;
        },
        render(_, b) {
          b.events.mid.fill(0);
          b.events.side.fill(0);
        },
      };
    },
  };
  const picked = (id: string) => FIRE_COMPONENTS.filter((x) => x.id === id);
  const body = voiceAudio(
    [...picked("crackle"), erase, ...picked("stove")],
    0,
    true,
  );
  const bed = voiceAudio([...picked("gust"), ...picked("bed")], 0);
  const energy = (x: Float32Array) => x.reduce((e, s) => e + s * s, 0);
  const bodyDb = 10 * Math.log10(energy(body) / energy(bed));
  record({ doorDb, bodyDb });
  expect(doorDb).toBeLessThanOrEqual(-6);
  expect(bodyDb).toBeGreaterThanOrEqual(-18);
  expect(bodyDb).toBeLessThanOrEqual(-12);
});

function stove() {
  const d = createDrive(rate, seed, quality, true),
    bus = createBuses();
  const c = createStove({
    rate,
    seed,
    quality,
    ring: new FireEventRing(),
    rng: () => new Rng(seed),
  });
  return { d, bus, c };
}

test("cooled embers still strike the iron for a minute, while cold iron stays silent", () => {
  const sample = (cooling: boolean) => {
    const { d, bus, c } = stove();
    d.p.fire.housing = "stove";
    d.d.metal = 0.7;
    d.p.stove.iron = 1;
    d.p.stove.air = 0;
    d.curve.burn = 0;
    let attacks = 0,
      lastAttack = 0;
    const render = ModalBank.prototype.render;
    const observer = spyOn(ModalBank.prototype, "render").mockImplementation(
      function (this: ModalBank, output, from, to, impulses) {
        if (impulses && d.frame >= 44 * rate) {
          for (let i = 0; i < impulses.length; i++)
            if (impulses[i]) {
              attacks++;
              lastAttack = (d.frame + i) / rate - 44;
            }
        }
        render.call(this, output, from, to, impulses);
      },
    );
    try {
      for (; d.frame < rate * 120; d.frame += 128) {
        d.curve.heat = cooling
          ? Math.max(0, Math.min(1, (44 - d.frame / rate) / 4))
          : 0;
        c.block(d);
        if (!c.gate.active) continue;
        c.gate.step();
        bus.events.mid.fill(0);
        c.render(d, bus);
        observer.mockClear();
      }
    } finally {
      observer.mockRestore();
    }
    return { attacks, lastAttack };
  };
  const cooled = sample(true),
    cold = sample(false);
  record({ cooled, cold });
  expect(cooled.attacks).toBeGreaterThan(4);
  expect(cooled.lastAttack).toBeGreaterThan(35);
  expect(cold.attacks).toBe(0);
});

test("nonmetal housings keep the stove gate closed even on a strike", () => {
  const { c, d } = stove();
  d.excite.count = 1;
  d.excite.amp[0] = 1;
  for (const id of ["hearth", "wall", "camp", "candle", "torch"] as const) {
    d.p.fire.housing = id;
    c.block(d);
    expect(c.gate.active).toBe(false);
  }
});

test("stove crackle is sample-identical across partial renders", () => {
  const run = (block: number) => {
    const engine = new Engine({
      sampleRate: rate,
      seed,
      quality,
      debugFinite: true,
    });
    engine.setMix(wood, 0);
    engine.pushFireTimeline({
      v: 1,
      fv: 1,
      kind: "fire",
      seed,
      sliceHash: "stove",
      t0: 0,
      t1: 2,
      curves: {},
      events: [{ t: 0.1, kind: "collapse", strength: 0.65 }],
    });
    const l = new Float32Array(30017),
      r = l.slice();
    for (let i = 0; i < l.length; i += block) {
      const end = Math.min(i + block, l.length);
      engine.render(l.subarray(i, end), r.subarray(i, end), end - i);
    }
    return new Bun.CryptoHasher("sha256").update(l).update(r).digest("hex");
  };
  const reference = run(128);
  for (const size of [1, 100, 128, 1000, 4096])
    expect(run(size)).toBe(reference);
  record({ hash: reference });
});

test("metal housing presets stay finite below minus one dBFS near and far", () => {
  for (const preset of [
    "fire/wood-stove",
    "fire/sauna-stove",
    "fire/forge",
    "fire/chiminea",
  ] as const) {
    for (const distance of [0.3, 30]) {
      const scene = structuredClone(FIRE_PRESETS[preset]);
      scene.layers[0].params.fire.distance = distance;
      const engine = new Engine({
        sampleRate: rate,
        seed: scene.seed,
        quality,
        debugFinite: true,
      });
      engine.setMix(scene, 0);
      const l = new Float32Array(rate * 12),
        r = l.slice();
      engine.render(l, r, l.length);
      let peak = 0;
      for (let i = 0; i < l.length; i++)
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
      const peakDb = 20 * Math.log10(peak);
      record({ preset, distance, peakDb });
      expect(peakDb).toBeLessThan(-1);
    }
  }
}, 30_000);

test("unsorted same-block strikes reach the full output at their sample offsets with all eight iron peaks", () => {
  const impulses = (reverse: boolean) => {
    const source: FireComponentSpec = {
      id: "two impacts",
      code: 0,
      create() {
        const gate = new Gate(rate);
        return {
          gate,
          block() {
            gate.target = 1;
          },
          render(d) {
            if (d.frame !== 48000) return;
            d.excite.at.set(reverse ? [98, 21] : [21, 98]);
            d.excite.amp.set(reverse ? [0.2, 0.9] : [0.9, 0.2]);
            d.excite.count = 2;
          },
        };
      },
    };
    const voice = new FireVoice({ rate, seed, quality }, [
      source,
      ...FIRE_COMPONENTS.filter((x) => x.id === "stove"),
    ]);
    voice.setParams(
      { fire: { housing: "stove" }, stove: { iron: 0, air: 0, door: 0 } },
      0,
    );
    const out = new Float32Array(2 * rate);
    for (let frame = 0; frame < out.length; frame += 128) {
      voice.block({
        frame,
        timeSec: frame / rate,
        quality,
        windGust: 0,
        layerGain: 1,
        rainLevel: 0,
        rainPresent: false,
      });
      out.set(voice.fireMid, frame);
    }
    return out;
  };
  const pcm = impulses(true);
  expect(pcm).toEqual(impulses(false));
  expect(pcm.findIndex((s) => s !== 0)).toBe(rate + 21);
  const n = 16384;
  const power = spectrum(pcm.subarray(rate - 2048), n);
  const bank = new ModalBank(rate, quality, seed);
  const peaks: number[] = [];
  for (const hz of bank.frequencies) {
    const mid = Math.round((hz * n) / rate);
    let best = mid;
    for (let k = mid - 3; k <= mid + 3; k++)
      if (power[k] > power[best]) best = k;
    expect(power[best]).toBeGreaterThan(
      2 * Math.max(power[mid - 4], power[mid + 4]),
    );
    peaks.push((best * rate) / n);
    expect(Math.abs((best * rate) / n - hz)).toBeLessThan(3);
  }
  record({ bodyPeaksHz: peaks });
});

test("active stove and flue reuse the engine's render storage", () => {
  const scene = structuredClone(wood);
  scene.shared.wind.speed = 0.6;
  scene.layers[0].params.stove.door = 0;
  const engine = new Engine({ sampleRate: rate, seed, quality });
  engine.setMix(scene, 0);
  const l = new Float32Array(128),
    r = l.slice();
  const exercise = (blocks: number) => {
    for (let i = 0; i < blocks; i++) engine.render(l, r, 128);
  };
  exercise(2048);
  Bun.gc(true);
  const before = process.memoryUsage();
  exercise(8192);
  Bun.gc(true);
  const after = process.memoryUsage();
  const heap = after.heapUsed - before.heapUsed,
    buffers = after.arrayBuffers - before.arrayBuffers;
  record({ heap, buffers });
  expect(heap).toBeLessThan(512 * 1024);
  expect(buffers).toBeLessThan(64 * 1024);
});

test("sauna stone transmission holds steady after an isolated strike fades", () => {
  const { c, d, bus } = stove();
  d.p.fire.housing = "sauna";
  d.d.metal = 0.8;
  d.p.stove.air = d.p.stove.iron = 0;
  d.I = 0.5;
  d.excite.count = 1;
  d.excite.amp[0] = 0.2;
  for (; d.frame < rate * 3; d.frame += 128) {
    c.block(d);
    bus.low.mid.fill(1);
    bus.events.mid.fill(0);
    if (c.gate.active) {
      c.gate.step();
      c.render(d, bus);
    }
    d.excite.count = 0;
    if (d.frame >= rate / 10) expect(bus.low.mid[0]).toBeCloseTo(0.6, 8);
  }
});
