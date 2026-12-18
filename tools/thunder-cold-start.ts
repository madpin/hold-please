// Fresh-process thunder onset and sustained render timings in milliseconds of thread CPU.
import { Engine, type EngineEvent } from "../packages/engine/src";
import { createDefaultScene } from "../packages/scene/src";

const rate = 48000,
  frames = 128;
const scene = createDefaultScene(1);
Object.assign(scene.thunder, { distance: 0.5, spread: 0, roll: 1, power: 1 });
const strike = { u: 0, z: 0, beta: 1, bearing: 0.25, strokes: 1, seed: 1 };
const warmup = process.env.HP_NO_WARMUP !== "1";
const left = new Float32Array(frames),
  right = left.slice();

function elapsed(start: ReturnType<typeof process.threadCpuUsage>) {
  const { user, system } = process.threadCpuUsage(start);
  return (user + system) / 1000;
}

function percentile(values: number[], p: number) {
  return values.sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
}

function setup() {
  const wall = performance.now(),
    cpu = process.threadCpuUsage();
  const engine = new Engine({ sampleRate: rate, seed: 1, warmup });
  const constructorCpu = elapsed(cpu),
    constructorWall = performance.now() - wall;
  engine.setScene(scene, 0);
  return { engine, constructorCpu, constructorWall };
}

function fresh() {
  const { engine, constructorCpu, constructorWall } = setup();
  const render = () => engine.render(left, right, frames);
  for (let i = 0; i < 64; i++) render();
  const start = process.threadCpuUsage();
  engine.triggerStrike(strike);
  render();
  const flash = elapsed(start);
  const events: EngineEvent[] = [];
  engine.drainEvents(events);
  const event = events.find((e) => e.type === "lightning");
  if (!event) throw Error("missing flash");
  const onset = Math.floor(Math.round(rate * event.delaySec) / frames);
  for (let i = 1; i < onset; i++) render();
  const blocks = [];
  for (let i = 0; i < 128; i++) {
    const start = process.threadCpuUsage();
    render();
    blocks.push(elapsed(start));
  }
  return {
    constructorCpu,
    constructorWall,
    flash,
    first: blocks[0],
    firstEight: blocks.slice(0, 8),
    steady: percentile(blocks.slice(8), 0.5),
  };
}

function longRun() {
  const { engine } = setup();
  const blocks = [];
  for (let i = 0; i < 15000; i++) {
    if (i % 3750 === 0) engine.triggerStrike(strike);
    const start = process.threadCpuUsage();
    engine.render(left, right, frames);
    blocks.push(elapsed(start));
  }
  return percentile(blocks, 0.999);
}

if (Bun.argv[2] === "--sample") {
  console.log(JSON.stringify(fresh()));
} else {
  const count = Number(Bun.argv[2] ?? 30);
  if (!Number.isSafeInteger(count) || count < 1)
    throw Error("Expected a positive engine count");
  const runs: ReturnType<typeof fresh>[] = [];
  // A fresh Engine alone would reuse JIT code from the previous Engine.
  for (let i = 0; i < count; i++) {
    const child = Bun.spawnSync([
      process.execPath,
      import.meta.path,
      "--sample",
    ]);
    if (child.exitCode !== 0) throw Error(child.stderr.toString());
    runs.push(JSON.parse(child.stdout.toString()));
  }
  const median = (key: Exclude<keyof ReturnType<typeof fresh>, "firstEight">) =>
    percentile(
      runs.map((r) => r[key]),
      0.5,
    );
  console.log(
    JSON.stringify({
      warmup,
      count,
      constructorCpu: median("constructorCpu"),
      constructorWall: median("constructorWall"),
      flash: median("flash"),
      firstMedian: median("first"),
      firstWorst: Math.max(...runs.map((r) => r.first)),
      firstEightMedian: Array.from({ length: 8 }, (_, i) =>
        percentile(
          runs.map((r) => r.firstEight[i]),
          0.5,
        ),
      ),
      steady: median("steady"),
      p999: longRun(),
    }),
  );
}
