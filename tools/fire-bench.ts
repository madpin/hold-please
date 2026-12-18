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
  FIRE_COMPONENTS,
  type FireComponentSpec,
} from "../packages/engine/src/fire/registry";
import { BLOCK } from "../packages/engine/src/fire/trims";
import { FireVoice } from "../packages/engine/src/fire/voice";
import { Engine } from "../packages/engine/src/index";
import {
  FIRE_PRESETS,
  liftV1,
  PRESETS,
  type PresetId,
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
  // Isolate component CPU: clearing/summing buses belongs to the shell measurement.
  return () => {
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
    }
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
                (r.components[`${id}Closed`].nsPerSample -
                  r.components.closedFloor.nsPerSample) /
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
      { actual, limit, pass: actual <= limit },
    ]),
  );
  return {
    machine: rain.machine,
    medianRainUnit: rain.medianRainUnit,
    runs: results,
    checks,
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
