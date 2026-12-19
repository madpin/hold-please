// Chromium evidence for reduced motion, dim, flash luminance and context loss.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  flashSeries,
  type LinearRGB,
} from "../apps/web/src/visuals/fire/flashSeries";
import {
  duration,
  sampleRate,
  scenarios,
} from "../apps/web/src/visuals/fire/flashSeries.fixture";

export async function captureAccessibility(
  mode: string,
  tier: number,
  call: (
    method: string,
    params?: Record<string, unknown>,
  ) => Promise<{ data?: string }>,
  evaluate: (expression: string) => Promise<unknown>,
  out: string,
  errors: string[],
) {
  if (tier !== 1 && tier !== 2)
    throw Error("Accessibility capture needs tier 1 or 2");
  if (!["frames", "flash", "all"].includes(mode))
    throw Error("Use frames, flash or all");
  mkdirSync(out, { recursive: true });
  const decorative = await evaluate(`(() => {
    const canvas = document.querySelector(".hp-stage canvas");
    if (!canvas) return false;
    canvas.focus();
    const stage = canvas.parentElement;
    const rect = canvas.getBoundingClientRect();
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return stage.getAttribute("aria-hidden") === "true" &&
      !stage.hasAttribute("tabindex") && !canvas.hasAttribute("tabindex") &&
      document.activeElement !== canvas && !stage.contains(target);
  })()`);
  if (!decorative)
    throw Error("Fire stage must be decorative and click-through");
  const path = JSON.stringify(
    `/@fs${join(import.meta.dir, "fire-accessibility-page.ts")}`,
  );
  await evaluate(
    `(async()=>{window.fireEvidence = await import(${path}); return true})()`,
  );
  const run = (expression: string) =>
    evaluate(`window.fireEvidence.${expression}`);
  const renderer = await run("renderer");
  const mount = async (id: string, room?: string) => {
    await run(`mount(${JSON.stringify(id)}, ${JSON.stringify(room)}, ${tier})`);
    await run("warm()");
  };
  const capture = async (name: string) => {
    const { data } = await call("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    if (!data) throw Error("Missing screenshot");
    await Bun.write(join(out, `${name}.png`), Buffer.from(data, "base64"));
  };
  const media = (value: string) =>
    call("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  const result: Record<string, unknown> = {
    renderer,
    tier,
    decorative,
    errors,
  };
  if (mode !== "flash") {
    const dimMeans: Record<string, unknown> = {};
    const recovery: Record<string, boolean> = {};
    const toggle: Record<string, unknown> = {};
    for (const [name, id, room] of [
      ["hearth", "fire/wood-hearth", undefined],
      ["stove", "fire/wood-stove", undefined],
      ["camp", "fire/campfire", undefined],
      ["hall", "fire/yule-log", undefined],
      ["cabin", "fire/wood-hearth", "cabin"],
      ["candle", "fire/candle", undefined],
      ["mixed", "mix/hearth-rain", undefined],
      ["gas", "fire/gas-log", undefined],
      ["coal", "fire/coal-grate", undefined],
      ["electric", "fire/electric-flame", undefined],
      ["pit", "fire/fire-pit", undefined],
      ["chiminea", "fire/chiminea", undefined],
      ["torch", "fire/torch", undefined],
      ["forge", "fire/forge", undefined],
      ["sauna", "fire/sauna-stove", undefined],
    ] as const) {
      await media("no-preference");
      await mount(id, room);
      const before = await run("signature()");
      await capture(`${name}-before`);
      for (let cycle = 0; cycle < 2; cycle++) {
        if (!(await run("lose()"))) throw Error(`${name} fallback missing`);
        if (!cycle) await capture(`${name}-fallback`);
        if (!(await run("restore()"))) throw Error(`${name} failed to restore`);
        let after = await run("signature()");
        for (let attempt = 0; before !== after && attempt < 12; attempt++) {
          await Bun.sleep(125);
          after = await run("signature()");
        }
        if (!cycle) await capture(`${name}-after`);
        if (before !== after) {
          const a = Buffer.from(String(before), "base64");
          const b = Buffer.from(String(after), "base64");
          let max = 0;
          let total = 0;
          for (let i = 0; i < a.length; i++) {
            const delta = Math.abs(a[i] - b[i]);
            max = Math.max(max, delta);
            total += delta;
          }
          throw Error(
            `${name} changed after restoration: max=${max}, mean=${total / a.length}; errors=${errors.join(",")}`,
          );
        }
      }
      recovery[name] = true;
      console.log(`Restored ${name} twice with identical RGBA pixels`);
      if (name === "hearth") {
        for (const value of [0, 0.5, 1]) {
          dimMeans[value] = await run(`dim(${value})`);
          await capture(`hearth-dim-${value}`);
        }
        const ratio = Number(dimMeans[1]) / Number(dimMeans[0]);
        if (ratio < 0.12 || ratio > 0.15)
          throw Error(`Dim ratio ${ratio} outside target`);
        await run("dim(0)");
      }
      if (
        ["hearth", "stove", "camp", "hall", "candle", "mixed"].includes(name)
      ) {
        await media("reduce");
        const delta = Number(await run("liveMotionStep()"));
        if (delta >= 0.01)
          throw Error(`${name} motion toggle stepped by ${delta}`);
        toggle[name] = delta;
        await mount(id, room);
        await capture(`${name}-reduced`);
      }
    }
    await media("no-preference");
    Object.assign(result, { dimMeans, recovery, toggle });
  }
  if (mode !== "frames") {
    const flashes: Record<string, unknown> = {};
    for (const scenario of scenarios) {
      await mount("mix/hearth-rain");
      const series: LinearRGB[] = [];
      for (let i = 0; i < duration * sampleRate; i += 30) {
        const batch = await run(
          `series(${JSON.stringify(scenario)}, ${i}, 30)`,
        );
        series.push(...(batch as LinearRGB[]));
      }
      flashes[scenario] = flashSeries(series, sampleRate);
      console.log(`Measured ${scenario}: ${series.length} composited frames`);
      await Bun.write(
        join(out, `flash-${scenario}-series.json`),
        JSON.stringify(series),
      );
    }
    result.flashes = flashes;
  }
  await Bun.write(
    join(out, `accessibility-${mode}.json`),
    JSON.stringify(result, null, 2),
  );
  console.log(result);
  if (errors.length) throw Error(errors.join("\n"));
  if (
    result.flashes &&
    Object.values(result.flashes).some(
      (metrics: ReturnType<typeof flashSeries>) =>
        metrics.generalPerSecond > 3 || metrics.redPerSecond > 3,
    )
  )
    throw Error("Mixed scene exceeded the flash threshold");
}
