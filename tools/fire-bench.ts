// Q2 fire component, shell, and mixer thread CPU relative to this run's rainUnit.
import { hash, Rng } from "../packages/engine/src/dsp/rng";
import { HOUSINGS } from "../packages/engine/src/fire/derive";
import {
  createBuses,
  createDrive,
  DIRECTOR_KINDS,
} from "../packages/engine/src/fire/drive";
import { FireEventRing } from "../packages/engine/src/fire/events";
import { Gate } from "../packages/engine/src/fire/gate";
import { FIRE_BASE } from "../packages/engine/src/fire/ids";
import { ModalBank } from "../packages/engine/src/fire/modal";
import {
  ComponentSchedule,
  FIRE_COMPONENTS,
  type FireComponentSpec,
} from "../packages/engine/src/fire/registry";
import { BLOCK, BURN_REFERENCE } from "../packages/engine/src/fire/trims";
import { FireVoice } from "../packages/engine/src/fire/voice";
import { Engine } from "../packages/engine/src/index";
import {
  director,
  directorSlice,
  FIRE_PRESETS,
  type FireTimelineChunk,
  fireDirector,
  fireSlice,
  liftV1,
  MIX_PRESETS,
  type Mix,
  PRESETS,
  type PresetId,
  splitMix,
} from "../packages/scene/src/index";
import { inRainUnits, measureRainUnit } from "./rain-unit";

const rate = 48000,
  seed = 101,
  quality = 2;
const warmup = 2048;

function timed(renderBlock: () => void, blocks: number) {
  for (let i = 0; i < warmup; i++) renderBlock();
  const before = process.threadCpuUsage();
  for (let i = 0; i < blocks; i++) renderBlock();
  const cpu = process.threadCpuUsage(before);
  return ((cpu.user + cpu.system) * 1000) / (blocks * BLOCK);
}

function shell(specs: readonly FireComponentSpec[]) {
  const voice = new FireVoice({ rate, seed, quality }, specs);
  const ctx = {
    frame: 0,
    timeSec: 0,
    windGust: 0.5,
    rainPresent: false,
    rainLevel: 0,
    layerGain: 1,
    quality: 2 as const,
  };
  return () => {
    voice.block(ctx);
    ctx.frame += BLOCK;
    ctx.timeSec = ctx.frame / rate;
  };
}

function mixer(rain?: PresetId) {
  const preset = FIRE_PRESETS["fire/wood-hearth"];
  const mix = rain ? liftV1(PRESETS[rain]) : preset;
  if (rain) mix.layers.push(preset.layers[0]);
  const engine = new Engine({ sampleRate: rate, seed, quality });
  engine.setMix(mix, 0);
  const l = new Float32Array(BLOCK),
    r = l.slice();
  return () => engine.render(l, r, BLOCK);
}

function component(
  spec: FireComponentSpec,
  forceOpen: boolean,
  roar = 1,
  stressMoisture?: number,
  housing: "stove" | "chiminea" | "sauna" | "forge" = "stove",
  fraction = 1,
) {
  const item = spec.create({
    seed,
    rate,
    quality,
    ring: new FireEventRing(),
    rng: (offset, index) =>
      new Rng(hash(seed, FIRE_BASE + spec.code + offset, index)),
  });
  const drive = createDrive(rate, seed, quality, false);
  drive.I = drive.p.fire.intensity;
  drive.p.burn.roar = roar;
  // The closed-bed fixture needs every bed source off, not only the roar.
  if (roar === 0) {
    drive.p.burn.hiss = 0;
    drive.p.fuel.moisture = 0;
  }
  const busyStove = forceOpen && spec.id === "stove";
  if (busyStove || (forceOpen && spec.id === "flue")) {
    drive.p.fire.housing = housing;
    drive.p.stove.door = 0;
    drive.p.stove.iron = drive.p.stove.air = drive.I = 1;
    drive.p.flue.moan = drive.p.flue.draft = drive.curve.draft = 1;
    drive.windSpeed = drive.windGust = 1;
    drive.d.metal = housing === "stove" ? 1 : HOUSINGS[housing].metal;
    drive.d.hasFlue = true;
    drive.d.hollowHzLo = HOUSINGS[housing].hollowHz?.[0] ?? 0;
    drive.d.hollowHzHi = HOUSINGS[housing].hollowHz?.[1] ?? 0;
    if (busyStove) {
      // Two unsorted strikes per sample exercise the full producer queue.
      drive.excite.count = drive.excite.at.length;
      for (let i = 0; i < drive.excite.count; i++) {
        drive.excite.at[i] = (i * 73) % BLOCK;
        drive.excite.amp[i] = 0.02 + i / 1024;
      }
    }
  }
  if (forceOpen) {
    if (spec.id === "candle") {
      drive.p.fire.housing = "candle";
      drive.p.fuel.gas = fraction;
    } else if (
      spec.id === "coal" ||
      spec.id === "electric" ||
      spec.id === "gas"
    ) {
      drive.p.fuel[spec.id] = fraction;
    }
  }
  const busyFoley = forceOpen && spec.id === "foley";
  if (busyFoley) {
    Object.assign(drive.p.foley, {
      poker: 0.5,
      kettle: 0.5,
      clock: 0.5,
      purr: 0.5,
      night: 0.5,
    });
    const e = drive.events;
    e.kind.set(
      (["poker", "steam", "kettle", "purr"] as const).map((kind) =>
        DIRECTOR_KINDS.indexOf(kind),
      ),
    );
    e.at.set([0, 5, 11, 17]);
    e.a.set([0, 0, 0.01, 30]);
    e.b[2] = 0.01;
    e.c[2] = 3;
    e.cool[2] = 30;
  }
  if (stressMoisture !== undefined) {
    drive.I =
      drive.p.burn.crackle =
      drive.p.burn.pop =
      drive.p.fire.size =
      drive.p.fuel.resin =
        1;
    drive.p.fuel.species = "pine";
    drive.p.fuel.logSize = 4;
    drive.p.fuel.moisture = stressMoisture;
    if (!forceOpen) drive.d.woodFraction = 0;
  }
  const buses = createBuses();
  const schedule = new ComponentSchedule(1);
  // Isolate component CPU: clearing/summing buses belongs to the shell measurement.
  return () => {
    // With fixed controls and no scheduled event a sleeping entry is absent
    // from the voice's dispatch list. The shell owns frame/time advancement.
    if (!schedule.count) return;
    if (busyStove) drive.curve.heat = (drive.frame / rate) & 1;
    if (busyFoley) {
      // Keep impact and steam tails overlapping the whistle, cooling bubbles, and purr.
      drive.events.count =
        drive.frame % (BLOCK * 8192) === 0
          ? 4
          : drive.frame % (BLOCK * 64) === 0
            ? 2
            : 0;
    }
    item.block(drive);
    if (forceOpen) item.gate.target = 1;
    if (item.gate.active) {
      item.gate.step();
      item.render(drive, buses);
    } else if (spec.canSleep?.(drive)) schedule.sleep(0);
    drive.frame += BLOCK;
    drive.timeSec = drive.frame / rate;
  };
}

function modalCost(ringing: boolean, blocks: number) {
  const bank = new ModalBank(rate, quality, seed);
  const buffer = new Float64Array(BLOCK);
  bank.excite(1);
  let frame = 0;
  return timed(() => {
    if (ringing && (frame++ & 255) === 0) bank.excite(0.01);
    bank.render(buffer, 0, BLOCK);
  }, blocks);
}

function median(values: number[]) {
  const a = [...values].sort((a, b) => a - b);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
}

export function fireBench(runs = 3, rainSeconds = 20) {
  const rain = measureRainUnit({ runs, seconds: rainSeconds });
  const blocks = Math.ceil((20 * rate) / BLOCK);
  const bed = FIRE_COMPONENTS.find((x) => x.id === "bed");
  if (!bed) throw new Error("Missing registered bed");
  const results = rain.runs.map(({ rainUnit, perPreset }) => {
    const report = (nsPerSample: number) => ({
      nsPerSample,
      rainUnits: inRainUnits((nsPerSample * rate) / 1e6, rainUnit),
    });
    const components: Record<string, ReturnType<typeof report>> = {};
    for (const spec of FIRE_COMPONENTS)
      components[spec.id] = report(timed(component(spec, true), blocks * 4));
    const stove = FIRE_COMPONENTS.find((spec) => spec.id === "stove");
    const flue = FIRE_COMPONENTS.find((spec) => spec.id === "flue");
    if (!stove || !flue) throw new Error("Missing registered stove or flue");
    for (const housing of ["chiminea", "forge", "sauna"] as const) {
      components[housing] = report(
        timed(component(stove, true, 1, undefined, housing), blocks * 4),
      );
    }
    components.stoveClosed = report(
      timed(component(stove, false), blocks * 16),
    );
    components.flueClosed = report(timed(component(flue, false), blocks * 16));
    components.modalRinging = report(modalCost(true, blocks * 4));
    components.modalRetired = report(modalCost(false, blocks * 128));
    // A component whose block() only closes its gate: the harness call overhead.
    const idle: FireComponentSpec = {
      id: "idle",
      code: 0,
      create: () => {
        const gate = new Gate(rate);
        return {
          gate,
          block: () => {
            gate.target = 0;
          },
          render() {},
        };
      },
    };
    components.closedFloor = report(timed(component(idle, false), blocks * 16));
    const blended = [];
    for (const spec of FIRE_COMPONENTS.filter(({ id }) =>
      ["gas", "coal", "electric", "candle"].includes(id),
    )) {
      components[`${spec.id}Closed`] = report(
        timed(component(spec, false), blocks * 16),
      );
      if (spec.id !== "candle")
        blended.push(component(spec, true, 1, undefined, "stove", 1 / 3));
    }
    const [gas, coal, electric] = blended;
    components.fuelsBlended = report(
      timed(() => {
        gas();
        coal();
        electric();
      }, blocks * 4),
    );
    const crackle = FIRE_COMPONENTS.find((spec) => spec.id === "crackle");
    if (crackle) {
      for (const moisture of [0, 0.6, 1])
        components[`crackleStress${moisture}`] = report(
          timed(component(crackle, true, 1, moisture), blocks * 4),
        );
      components.crackleStress = [
        components.crackleStress0,
        components["crackleStress0.6"],
        components.crackleStress1,
      ].reduce((a, b) => (a.rainUnits > b.rainUnits ? a : b));
      components.crackleClosed = report(
        timed(component(crackle, false, 1, 1), blocks * 16),
      );
    }
    // Both gate timings use the identical dispatcher with an actual bed controlled by roar.
    const foley = FIRE_COMPONENTS.find((spec) => spec.id === "foley");
    if (!foley) throw new Error("Missing registered foley");
    const closedFoley = timed(component(foley, false), blocks * 16);
    const closed = timed(component(bed, false, 0), blocks * 16);
    const open = timed(component(bed, false, 1), blocks * 16);
    const medianPreset = Object.keys(perPreset).sort(
      (a, b) => perPreset[a] - perPreset[b],
    )[4] as PresetId;
    return {
      rainUnit,
      shell: report(timed(shell([]), blocks * 4)),
      shellAndBed: report(timed(shell(FIRE_COMPONENTS), blocks)),
      components,
      closedFoleyFraction: closedFoley / components.foley.nsPerSample,
      closedBed: report(closed),
      openBed: report(open),
      closedFraction: closed / open,
      fireOnly: report(timed(mixer(), blocks)),
      layered: report(timed(mixer(medianPreset), blocks)),
      pairedRainPreset: medianPreset,
    };
  });
  const costs = (ids: string[]) =>
    median(
      results.map((r) =>
        ids.reduce((sum, id) => sum + r.components[id].rainUnits, 0),
      ),
    );
  const limits = {
    shell: [median(results.map((r) => r.shell.rainUnits)), 0.05],
    bedAndGust: [costs(["bed", "gust"]), 0.3],
    crackle: [costs(["crackle"]), 0.2],
    crackleStress: [costs(["crackleStress"]), 0.2],
    fuels: [costs(["gas", "coal", "electric", "candle"]), 0.15],
    stoveAndFlue: [costs(["stove", "flue"]), 0.2],
    foley: [costs(["foley"]), 0.1],
    fireOnly: [median(results.map((r) => r.fireOnly.rainUnits)), 1],
    layered: [median(results.map((r) => r.layered.rainUnits)), 2],
    closedFoleyFraction: [
      median(results.map((r) => r.closedFoleyFraction)),
      0.01,
    ],
    closedFraction: [median(results.map((r) => r.closedFraction)), 0.01],
    closedFuelFraction: [
      Math.max(
        ...["gas", "coal", "electric", "candle"].map((id) =>
          median(
            results.map(
              (r) =>
                r.components[`${id}Closed`].nsPerSample /
                r.components[id].nsPerSample,
            ),
          ),
        ),
      ),
      0.01,
    ],
  };
  const checks = Object.fromEntries(
    Object.entries(limits).map(([key, [actual, limit]]) => [
      key,
      {
        actual,
        limit,
        pass: key.startsWith("closed") ? actual < limit : actual <= limit,
      },
    ]),
  );
  return {
    machine: rain.machine,
    medianRainUnit: rain.medianRainUnit,
    runs: results,
    checks,
  };
}

const presetBlocks = (20 * rate) / BLOCK;

function stressScene() {
  const mix = structuredClone(FIRE_PRESETS["fire/wood-stove"]);
  const p = mix.layers[0].params;
  Object.assign(p.fire, { intensity: 1, size: 1, distance: 0.3 });
  Object.assign(p.fuel, {
    coal: 0.25,
    electric: 0.25,
    gas: 0.25,
    species: "pine",
    moisture: 0.6,
    resin: 1,
    logSize: 4,
  });
  for (const key of Object.keys(p.burn) as (keyof typeof p.burn)[])
    p.burn[key] = 1;
  for (const key of Object.keys(p.foley) as (keyof typeof p.foley)[])
    p.foley[key] = 1;
  Object.assign(p.stove, { air: 1, iron: 1, door: 0 });
  Object.assign(p.flue, { moan: 1, draft: 1 });
  mix.shared.wind.speed = 1;
  return mix;
}

function workload(mix: Mix, stress = false) {
  const fire = mix.layers.find((layer) => layer.type === "fire");
  if (!fire) throw new Error("Expected a fire layer");
  const duration = Math.ceil(((warmup + presetBlocks) * BLOCK) / rate);
  const chunk = fireDirector(fireSlice(mix.seed, fire.params), 0, duration);
  if (stress) {
    Object.assign(chunk.curves, {
      burn: [[0, 1]],
      gust: [[0, 1]],
      draft: [[0, 1]],
    });
    chunk.events = [
      { t: 0, kind: "kettle", bout: [0.1, 0.1, duration, 1] },
      { t: 0, kind: "purr", dur: duration },
    ];
    for (let t = 0; t < duration; t += 0.5) {
      chunk.events.push(
        { t, kind: "collapse", strength: 1 },
        { t, kind: "poker" },
        { t, kind: "steam" },
      );
      // Simultaneous onsets fill the entire Q2 pool before their tails can retire.
      for (let i = 0; i < 24; i++)
        chunk.events.push({ t, kind: "flare", strength: 1, dur: 0.5 });
    }
  }
  return { fire, chunk };
}

function engineTotal(mix: Mix, chunk: FireTimelineChunk) {
  const engine = new Engine({ sampleRate: rate, seed: mix.seed, quality });
  engine.setMix(mix, 0);
  engine.pushTimeline(director(directorSlice(splitMix(mix).base), 0, chunk.t1));
  engine.pushFireTimeline(chunk);
  const left = new Float32Array(BLOCK),
    right = left.slice();
  return timed(() => engine.render(left, right, BLOCK), presetBlocks);
}

export function measurePresetTotal(mix: Mix, rainUnit: number) {
  return inRainUnits(
    (engineTotal(mix, workload(mix).chunk) * rate) / 1e6,
    rainUnit,
  );
}

function profileComponents(mix: Mix, stress: boolean) {
  const { fire, chunk } = workload(mix, stress);
  const rain = mix.layers.find((layer) => layer.type === "rain");
  const ctx = {
    frame: 0,
    timeSec: 0,
    windGust: stress ? 1 : 0.5,
    windSpeed: mix.shared.wind.speed,
    rainPresent: !!rain,
    rainLevel: rain?.params.rain.intensity ?? 0,
    layerGain: 10 ** (fire.gain / 20),
    quality,
  } as const;
  const init = { seed: mix.seed, rate, quality } as const;
  const activeShell: FireComponentSpec = {
    id: "active-shell",
    code: 0,
    create: () => ({
      gate: new Gate(rate),
      block() {
        this.gate.target = 1;
      },
      render() {},
    }),
  };
  const voice = new FireVoice(init, [activeShell]);
  voice.setParams(fire.params, 0);
  voice.timeline.push(chunk, 0);
  const clock = { ...ctx, frame: 0, timeSec: 0 };
  const shellNs = timed(() => {
    voice.block(clock);
    clock.frame += BLOCK;
    clock.timeSec = clock.frame / rate;
  }, presetBlocks);

  // Replay consecutive blocks in batches, preserving gust and stove excitation
  // between components. One thread-CPU timer pair covers an entire batch.
  const drives = Array.from({ length: 64 }, () => structuredClone(voice.drive));
  const buses = drives.map(() => createBuses());
  const ring = new FireEventRing();
  const items = FIRE_COMPONENTS.map((spec) => ({
    id: spec.id,
    us: 0,
    item: spec.create({
      ...init,
      ring,
      rng: (offset, index) =>
        new Rng(hash(mix.seed, FIRE_BASE + spec.code + offset, index)),
    }),
  }));
  const timeline = new FireVoice(init, []).timeline;
  timeline.push(chunk, 0);
  let frame = 0;
  function batch(count: number, measured: boolean) {
    for (let i = 0; i < count; i++) {
      const d = drives[i];
      d.frame = frame;
      d.timeSec = frame / rate;
      timeline.apply(d);
      d.I = Math.min(
        1,
        (fire.params.fire.intensity * d.curve.burn) / BURN_REFERENCE,
      );
      d.excite.count = 0;
      for (const b of Object.values(buses[i])) {
        b.mid.fill(0);
        b.side.fill(0);
      }
      frame += BLOCK;
    }
    for (const entry of items) {
      const before = process.threadCpuUsage();
      const c = entry.item;
      for (let i = 0; i < count; i++) {
        const d = drives[i];
        c.block(d);
        if (c.gate.active) {
          c.gate.step();
          c.render(d, buses[i]);
        }
      }
      const elapsed = process.threadCpuUsage(before);
      if (measured) entry.us += elapsed.user + elapsed.system;
    }
  }
  for (const blocks of [warmup, presetBlocks]) {
    for (let i = 0; i < blocks; i += drives.length)
      batch(Math.min(drives.length, blocks - i), blocks === presetBlocks);
  }
  const ns: Record<string, number> = {
    shell: shellNs,
    total: engineTotal(mix, chunk),
  };
  for (const { id, us } of items) ns[id] = (us * 1000) / (presetBlocks * BLOCK);
  return ns;
}

type Cost = { nsPerSample: number; rainUnits: number };

export function presetCpuBench(runs = 3) {
  const baseline = fireBench(runs);
  const scenes = {
    ...FIRE_PRESETS,
    ...MIX_PRESETS,
    "everything-on": stressScene(),
  };
  const checks = { ...baseline.checks };
  const measured = baseline.runs.map((run) => {
    const rows: Record<string, Record<string, Cost>> = {};
    for (const [id, mix] of Object.entries(scenes)) {
      rows[id] = Object.fromEntries(
        Object.entries(profileComponents(mix, id === "everything-on")).map(
          ([k, nsPerSample]) => [
            k,
            {
              nsPerSample,
              rainUnits: inRainUnits((nsPerSample * rate) / 1e6, run.rainUnit),
            },
          ],
        ),
      );
    }
    rows["component-stress"] = {
      ...run.components,
      closedBed: run.closedBed,
      openBed: run.openBed,
      shell: run.shell,
    };
    return { rainUnit: run.rainUnit, rows };
  });
  const groups = [
    ["shell", ["shell"], 0.05],
    ["bedAndGust", ["gust", "bed"], 0.3],
    ["crackle", ["crackle"], 0.2],
    ["fuels", ["gas", "coal", "electric", "candle"], 0.15],
    ["stoveAndFlue", ["stove", "flue"], 0.2],
    ["foley", ["foley"], 0.1],
  ] as const;
  for (const id of Object.keys(scenes)) {
    const cap = id.startsWith("mix/") ? 2 : 1;
    for (const [group, keys, limit] of [
      ...groups,
      ["total", ["total"], cap] as const,
    ]) {
      const actual = median(
        measured.map(({ rows }) =>
          keys.reduce((sum, key) => sum + rows[id][key].rainUnits, 0),
        ),
      );
      checks[`${id}/${group}`] = { actual, limit, pass: actual <= limit };
    }
  }
  // Gust is always open. Retain the raw dispatcher cost for every closable gate.
  for (const id of FIRE_COMPONENTS.map((spec) => spec.id).filter(
    (id) => id !== "gust",
  )) {
    const actual = median(
      baseline.runs.map((run) => {
        if (id === "foley") return run.closedFoleyFraction;
        if (id === "bed") return run.closedFraction;
        return (
          run.components[`${id}Closed`].nsPerSample /
          run.components[id === "crackle" ? "crackleStress" : id].nsPerSample
        );
      }),
    );
    checks[`closed/${id}`] = { actual, limit: 0.01, pass: actual < 0.01 };
  }
  return {
    machine: baseline.machine,
    runs: measured,
    checks,
    method:
      "20 s per preset after 2048 warm-up blocks; uninstrumented full Engine totals with both director timelines, Q2/48 kHz/128. Isolated fire component timings batch 64 consecutive preset blocks in registry order with the director timeline, shared wind speed, fixed gust and preset rain intensity. Active shell includes distance and housing. Component values are diagnostic and need not sum to engine totals. Caps use three-run medians; gate fractions include the raw scheduled-list dispatch cost with fixed controls and no incoming timeline events. Everything-on uses a four-way fuel blend, stove, maximum foley, recurring 24 simultaneous crackle onsets, collapse, steam and poker, and a continuous kettle and purr.",
  };
}

if (import.meta.main) {
  const idx = process.argv.indexOf("--runs");
  const result = fireBench(idx < 0 ? 3 : Number(process.argv[idx + 1]));
  if (process.argv.includes("--json"))
    console.log(JSON.stringify(result, null, 2));
  else {
    console.log(
      "Median rainUnit (ms thread CPU / rendered second)",
      result.medianRainUnit,
    );
    for (const [index, run] of result.runs.entries()) {
      console.log("Run", index + 1, "rainUnit", run.rainUnit, "ms/s");
      console.table({
        ...run.components,
        shell: run.shell,
        shellAndBed: run.shellAndBed,
        fireOnly: run.fireOnly,
        layered: run.layered,
        closedBed: run.closedBed,
      });
    }
    console.table(result.checks);
  }
  if (Object.values(result.checks).some((check) => !check.pass))
    process.exitCode = 1;
}
