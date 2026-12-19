// Fixed-clock Chromium screenshots for the fire scaffold and rain regression.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkFireVisibility } from "../tests/e2e/fire-visibility";
import { captureAccessibility } from "./fire-accessibility";
import { profileFire } from "./fire-perf";

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    out: { type: "string" },
    url: { type: "string" },
    chrome: { type: "string" },
    preset: { type: "string", default: "fire/wood-hearth" },
    seed: { type: "string", default: "101" },
    t: { type: "string", default: "3" },
    w: { type: "string", default: "640" },
    h: { type: "string", default: "360" },
    tier: { type: "string", default: "2" },
    stage: { type: "string" },
    pop: { type: "string" },
    distance: { type: "string" },
    gpu: { type: "boolean" },
    bench: { type: "boolean" },
    perf: { type: "string" },
    "resume-perf": { type: "boolean" },
    observe: { type: "string", default: "8" },
    cpu: { type: "string", default: "1" },
    dpr: { type: "string", default: "1" },
    burn: { type: "string" },
    size: { type: "string" },
    smoke: { type: "string" },
    sparks: { type: "string" },
    fuel: { type: "string" },
    sheet: { type: "boolean" },
    rain: { type: "boolean" },
    idle: { type: "boolean" },
    accessibility: { type: "string" },
    timeout: { type: "string", default: "150" },
  },
});
const width = Number(values.w),
  height = Number(values.h),
  time = Number(values.t),
  tier = Number(values.tier),
  timeout = Number(values.timeout);
if (
  ![width, height].every((x) => Number.isSafeInteger(x) && x > 0) ||
  ![0, 1, 2].includes(tier) ||
  !Number.isFinite(time) ||
  !Number.isFinite(timeout) ||
  timeout <= 0 ||
  !Number.isSafeInteger(Number(values.seed))
)
  throw Error("Invalid dimensions, time, seed or tier");
if (
  values.perf !== undefined &&
  !["fixed", "governor", "gate"].includes(values.perf)
)
  throw Error("--perf must be fixed, governor or gate");
if (values.rain && values.perf !== undefined)
  throw Error("--perf needs the fire route and cannot combine with --rain");
if (
  [values.idle, values.perf !== undefined, values.accessibility].filter(Boolean)
    .length > 1
)
  throw Error("Use only one of --idle, --perf and --accessibility");
if (values.rain && values.bench)
  throw Error("--bench needs the fire route and cannot combine with --rain");
const out = resolve(
  values.out ??
    process.env.HP_OUT_DIR ??
    (values.accessibility && process.env.NAMELESS_PROJECT_OUT
      ? join(process.env.NAMELESS_PROJECT_OUT, "hold-please-shots/F24a")
      : ".out"),
);
const url = new URL(values.url ?? "http://127.0.0.1:5186");
const chrome =
  values.chrome ??
  process.env.CHROME_BIN ??
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    Bun.which("google-chrome"),
    Bun.which("chromium"),
  ].find((p) => p && existsSync(p));
if (!chrome) throw Error("Set CHROME_BIN to a Chromium executable");
const profile = mkdtempSync(join(tmpdir(), "fire-shots-"));
let server: Bun.Subprocess | undefined,
  browser: Bun.Subprocess | undefined,
  socket: WebSocket | undefined;
const watchdog = setTimeout(() => {
  console.error(`Capture exceeded ${timeout}s`);
  process.exitCode = 1;
  socket?.close();
  browser?.kill();
  server?.kill();
}, timeout * 1000);

async function until<T>(probe: () => Promise<T | undefined>) {
  const deadline = performance.now() + 30000;
  while (performance.now() < deadline) {
    const value = await probe();
    if (value !== undefined) return value;
    await Bun.sleep(100);
  }
  throw Error("Timed out waiting for browser or server");
}
const webRoot = resolve(import.meta.dir, "../apps/web");
const available = async () =>
  (await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => null))
    ?.ok || undefined;
try {
  if (!(await available())) {
    if (values.url) throw Error("Supplied Vite server unavailable");
    server = Bun.spawn(
      [
        process.execPath,
        join(
          dirname(Bun.resolveSync("vite/package.json", webRoot)),
          "bin/vite.js",
        ),
        "--host",
        url.hostname,
        "--port",
        url.port,
        "--strictPort",
      ],
      {
        cwd: webRoot,
        stdout: "ignore",
        stderr: "inherit",
      },
    );
    await until(available);
  }
  browser = Bun.spawn(
    [
      chrome,
      "--headless=new",
      values.gpu ? "--use-angle=metal" : "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--disable-background-networking",
      "--disable-audio-output",
      "--autoplay-policy=no-user-gesture-required",
      "--no-first-run",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  const port = await until(
    async () =>
      (
        await Bun.file(join(profile, "DevToolsActivePort"))
          .text()
          .catch(() => "")
      ).split("\n")[0] || undefined,
  );
  const pages = (await (
    await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(2000),
    })
  ).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = pages.find((p) => p.type === "page");
  if (!page) throw Error("Chrome did not create a page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  socket = ws;
  await new Promise<void>((ok, fail) => {
    ws.onopen = () => ok();
    ws.onerror = fail;
  });
  let seq = 0;
  type Reply = {
    data?: string;
    result?: { value?: unknown };
    exceptionDetails?: unknown;
  };
  const pending = new Map<
    number,
    { ok: (r: Reply) => void; fail: (e: Error) => void }
  >();
  const errors: string[] = [];
  ws.onmessage = (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id) {
      const job = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) job?.fail(Error(msg.error.message));
      else job?.ok(msg.result);
    } else if (
      msg.method === "Runtime.exceptionThrown" ||
      (msg.method === "Runtime.consoleAPICalled" &&
        msg.params.type === "error") ||
      (msg.method === "Log.entryAdded" && msg.params.entry.level === "error")
    )
      errors.push(JSON.stringify(msg.params));
  };
  async function call(method: string, params: Record<string, unknown> = {}) {
    const id = ++seq;
    const reply = new Promise<Reply>((ok, fail) =>
      pending.set(id, { ok, fail }),
    );
    ws.send(JSON.stringify({ id, method, params }));
    const timer = setTimeout(
      () => pending.get(id)?.fail(Error(`CDP timeout: ${method}`)),
      values.perf !== undefined ? 90000 : 30000,
    );
    try {
      return await reply;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }
  async function evaluate(expression: string) {
    const reply = await call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (reply.exceptionDetails)
      throw Error(JSON.stringify(reply.exceptionDetails));
    return reply.result?.value;
  }
  for (const domain of ["Page", "Runtime", "Log"])
    await call(`${domain}.enable`);
  await call("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (values.rain || values.accessibility)
    await call("Page.addScriptToEvaluateOnNewDocument", {
      source: `
  let stamp=0,next=0; const frames=new Map();
  performance.now=()=>stamp;
  requestAnimationFrame=fn=>{frames.set(++next,fn); return next};
  cancelAnimationFrame=id=>frames.delete(id);
  window.stepRain=t=>{stamp=t;const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(stamp)};
 `,
    });
  url.pathname = values.rain ? "/visuals" : "/visuals/fire";
  url.search = new URLSearchParams({
    preset: values.preset,
    seed: values.seed,
    t: values.t,
    w: values.w,
    h: values.h,
    tier: values.tier,
    panel: "0",
    quality: values.tier,
  }).toString();
  for (const key of [
    "burn",
    "size",
    "smoke",
    "sparks",
    "fuel",
    "distance",
    "stage",
    "pop",
  ] as const)
    if (values[key] !== undefined) url.searchParams.set(key, values[key]);
  await call("Page.navigate", { url: url.href });
  await until(async () => {
    if (errors.length) throw Error(errors.join("\n"));
    return (
      (await evaluate(
        values.rain ? "!!window.__hpVisuals" : "!!window.__fireShot",
      )) || undefined
    );
  });
  if (values.idle) {
    await checkFireVisibility(call, evaluate);
  } else if (values.perf !== undefined) {
    await profileFire({
      mode: values.perf,
      resume: !!values["resume-perf"],
      observeSeconds: Number(values.observe),
      url,
      width,
      height,
      dpr: Number(values.dpr),
      cpu: Number(values.cpu),
      gpu: !!values.gpu,
      call,
      evaluate,
      out,
      errors,
    });
  } else if (values.accessibility) {
    await captureAccessibility(
      values.accessibility,
      tier,
      call,
      evaluate,
      out,
      errors,
    );
  } else {
    await Bun.sleep(2300);
    const benchmark = values.bench
      ? await evaluate(`(async()=>{
      const gl = document.querySelector("canvas").getContext("webgl2");
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      if (!timer) return { renderer, gpuMedianMs: null, gpuP95Ms: null };
      const queries = [];
      for (let i = 0; i < 40; i++) {
        await new Promise(requestAnimationFrame);
        const query = gl.createQuery();
        gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        window.__fireShot(${time} + i / 30);
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        queries.push(query);
      }
      const elapsed = [];
      for (const query of queries) {
        while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
          await new Promise(requestAnimationFrame);
        }
        elapsed.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(query);
      }
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) throw Error("GPU timer disjoint");
      const samples = elapsed.slice(8).sort((a, b) => a - b);
      return { renderer, gpuMedianMs: samples[16], gpuP95Ms: samples[30] };
  })()`)
      : undefined;
    const frames: string[] = [];
    let stats: unknown;
    for (let i = 0; i < (values.sheet ? 10 : 1); i++) {
      const t = time + i / 10;
      stats = await evaluate(
        values.rain
          ? `stepRain(${t * 1000});window.__hpVisuals.stats`
          : `window.__fireShot(${t})`,
      );
      const shot = await call("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });
      if (!shot.data) throw Error("Empty screenshot");
      frames.push(shot.data);
    }
    let data = frames[0];
    if (values.sheet)
      data = String(
        await evaluate(
          `(async()=>{const c=document.createElement("canvas");c.width=${width * 5};c.height=${height * 2};const ctx=c.getContext("2d");const frames=${JSON.stringify(frames)};for(const [i,src] of frames.entries()){const im=new Image();im.src="data:image/png;base64,"+src;await im.decode();ctx.drawImage(im,(i%5)*${width},Math.floor(i/5)*${height});}return c.toDataURL().split(",")[1]})()`,
        ),
      );
    const png = Buffer.from(data, "base64");
    mkdirSync(out, { recursive: true });
    const file = join(
      out,
      `${values.rain ? "rain" : values.preset.replace(/[^\w-]/g, "-")}-${values.seed}-t${time}${values.burn ? `-b${values.burn}` : ""}${values.size ? `-size${values.size}` : ""}${values.fuel ? `-${values.fuel}` : ""}${values.distance ? `-d${values.distance}` : ""}${values.stage ? `-${values.stage}` : ""}-tier${tier}${values.burn || values.size || values.fuel ? `-${width}x${height}` : ""}${values.sheet ? "-sheet" : ""}.png`,
    );
    await Bun.write(file, png);
    console.log(
      JSON.stringify({
        file,
        benchmark,
        sha256: createHash("sha256").update(png).digest("hex"),
        stats,
        errors,
      }),
    );
    if (errors.length) process.exitCode = 1;
  }
} finally {
  clearTimeout(watchdog);
  socket?.close();
  browser?.kill();
  server?.kill();
  await Promise.all([browser?.exited, server?.exited]);
  rmSync(profile, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100,
  });
}
