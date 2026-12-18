// Runs HTTP and audio-stream load tests against hold-please and writes local reports.
import { execFile, execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { FIRE_PRESETS, MIX_PRESETS } from "../packages/scene/src/fire/presets";
import { type Mix, MixSchema, renderCost } from "../packages/scene/src/mix";
import type { Scene } from "../packages/scene/src/model";

const defaults = {
  base: "http://localhost:3000",
  out: "load-test.md",
  label: "load test",
  duration: 60,
  rpm: 300,
  "streams-broadcasts": 0,
  "listeners-per": 1,
  "opus-share": 0,
  hold: 75,
  "max-renders": 8,
  "max-render-units": 0,
  "mix-ratio": "1:0:0",
  "cpu-budget": 80,
  "mem-budget-mib": 256,
  "seed-base": 7_770_000,
  "scene-offset": 0,
  scenes: "",
  "spoof-ips": 0,
  "burst-rps": 0,
  "burst-seconds": 0,
  "stats-cmd": "",
  "capacity-probe": false,
  "rate-limit-check": false,
  "i-know-this-hits-production": false,
};
type Options = typeof defaults;
type Check = {
  name: string;
  pass: boolean;
  detail?: string;
  informational?: boolean;
};
type Format = "opus" | "mp3";
export type Kind = "rain" | "fire" | "rain+fire";
export type MixRatio = { rain: number; fire: number; both: number };
type BroadcastInfo = { id: string; kind: Kind; renderCost: number };
type StreamResult = {
  id: string;
  kind?: Kind;
  renderCost?: number;
  format: Format;
  status?: number;
  contentType?: string;
  bytes: number;
  steadyBytesPerSec?: number;
  endedEarly?: boolean;
};
type RequestResult = {
  status?: number;
  latency: number;
  code?: string;
  retryAfter?: string;
  data?: unknown;
  body?: ReadableStream<Uint8Array>;
};
type RequestClass = {
  requests: number;
  ok: number;
  statuses: Record<number, number>;
  networkErrors: number;
  timeouts: number;
  cancelled: number;
  unexpected429: number;
  samples: number[];
  completed: number;
  max: number;
  first: number;
  last: number;
};
type Stats = { timestamp: string; cpu: number; memory: number };
type Report = {
  label: string;
  base: string;
  date: string;
  sha?: string;
  flags: Record<string, string | number | boolean>;
  state: string;
  reason?: string;
  notices: string[];
  requests: Record<string, RequestClass>;
  streams: StreamResult[];
  broadcasts?: BroadcastInfo[];
  maxRenderUnits?: number;
  capacity?: string;
  limits: string[];
  health: { count: number; failures: number; max: number };
  stats: Stats[];
  statsErrors: number;
  checks: Check[];
};

export function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

export class LoadError extends Error {}

export function parseMixRatio(raw: string): MixRatio {
  const parts = raw.split(":");
  const numbers = parts.map((part) =>
    /^\d+(?:\.\d+)?$/.test(part) ? Number(part) : Number.NaN,
  );
  const [rain, fire, both] = numbers;
  if (
    parts.length !== 3 ||
    numbers.some((value) => !Number.isFinite(value)) ||
    numbers.every((value) => value === 0)
  )
    throw new LoadError(
      "--mix-ratio must be rain:fire:both, three non-negative numbers with one above zero",
    );
  return { rain: rain ?? 0, fire: fire ?? 0, both: both ?? 0 };
}

// Largest-remainder split of the broadcasts, interleaved so short runs cover every kind.
export function assignKinds(ratio: MixRatio, count: number): Kind[] {
  const weights = [ratio.rain, ratio.fire, ratio.both];
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const exact = weights.map((weight) => (count * weight) / total);
  const counts = exact.map(Math.floor);
  let left = count - counts.reduce((sum, value) => sum + value, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    if ((weights[index] ?? 0) > 0) {
      counts[index] = (counts[index] ?? 0) + 1;
      left--;
    }
  }
  const kinds: Kind[] = ["rain", "fire", "rain+fire"];
  const kindsOut: Kind[] = [];
  const size = counts.reduce((sum, value) => sum + value, 0);
  while (kindsOut.length < size) {
    for (const [index, kind] of kinds.entries()) {
      if ((counts[index] ?? 0) > 0) {
        kindsOut.push(kind);
        counts[index] = (counts[index] ?? 0) - 1;
      }
    }
  }
  return kindsOut;
}

export function mixFor(kind: Exclude<Kind, "rain">, seed: number): Mix {
  const base =
    kind === "fire"
      ? FIRE_PRESETS["fire/wood-hearth"]
      : MIX_PRESETS["mix/hearth-rain"];
  return { ...base, seed };
}

// Mirrors the server's sceneCost: a v1 scene is one unit, a silent mix still pays 0.1.
export function kindCost(kind: Kind) {
  return kind === "rain" ? 1 : Math.max(0.1, renderCost(mixFor(kind, 0)));
}

// Kind and cost of a scene the server returned: a v1 scene is one rain unit, a v2 mix costs what its audible layers cost.
export function classifyScene(scene: unknown): {
  kind: Kind;
  renderCost: number;
} {
  const parsed =
    (scene as { v?: unknown } | null)?.v === 2
      ? MixSchema.safeParse(scene)
      : undefined;
  if (!parsed?.success) return { kind: "rain", renderCost: 1 };
  const types = new Set(parsed.data.layers.map(({ type }) => type));
  const kind: Kind = types.has("fire")
    ? types.has("rain")
      ? "rain+fire"
      : "fire"
    : "rain";
  return {
    kind,
    renderCost: Math.max(0.1, renderCost(parsed.data)),
  };
}

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export function costSum(costs: number[]) {
  return round(costs.reduce((sum, cost) => sum + cost, 0));
}

// The probe mix must cost more than the units left; with none that big, a rain probe must still connect.
export function selectProbe(remaining: number, hasFire: boolean) {
  const kinds: Kind[] = hasFire ? ["rain", "fire", "rain+fire"] : ["rain"];
  const over = kinds
    .map((kind) => ({ kind, cost: kindCost(kind) }))
    .sort((a, b) => a.cost - b.cost)
    .find(({ cost }) => cost > remaining + 1e-9);
  return over
    ? { ...over, expectCapacity: true }
    : { kind: "rain" as Kind, cost: 1, expectCapacity: false };
}

export function openedBroadcasts(report: Report) {
  const opened = new Set(
    report.streams
      .filter((stream) => stream.status === 200)
      .map((stream) => stream.id),
  );
  return (report.broadcasts ?? []).filter(({ id }) => opened.has(id));
}

export function budgetChecks(
  stats: Stats[],
  cpuBudget: number,
  memBudgetMiB: number,
): Check[] {
  if (!stats.length) return [];
  const cpu = Math.max(...stats.map((sample) => sample.cpu));
  const memory = Math.max(...stats.map((sample) => sample.memory));
  return [
    {
      name: `CPU peak <= ${cpuBudget}% of one core`,
      pass: cpu <= cpuBudget,
      detail: `peak ${decimal(cpu)}%`,
      informational: true,
    },
    {
      name: `Memory peak < ${memBudgetMiB} MiB`,
      pass: memory < memBudgetMiB,
      detail: `peak ${decimal(memory)} MiB`,
      informational: true,
    },
  ];
}

export class AbortDetector {
  private serverErrors: number[] = [];
  private healthFailures = 0;
  unexpected5xx = 0;

  response(now: number, status?: number, expectedCapacity = false) {
    if (status === undefined || status < 500 || expectedCapacity) return;
    this.unexpected5xx++;
    this.serverErrors = this.serverErrors.filter(
      (time) => now - time <= 10_000,
    );
    this.serverErrors.push(now);
    if (this.serverErrors.length >= 5)
      return "Five unexpected 5xx responses within 10 seconds";
  }

  health(status: number | undefined, latency: number) {
    this.healthFailures =
      status === 200 && latency <= 3000 ? 0 : this.healthFailures + 1;
    if (this.healthFailures >= 2) return "Two consecutive health checks failed";
  }
}

// Each stage occupies an equal interval, with the first request due at its start.
export function* rateSchedule(durationMs: number, rates: number[]) {
  const stageMs = durationMs / rates.length;
  for (const [stage, rate] of rates.entries()) {
    for (let index = 0; index * 1000 < stageMs * rate; index++) {
      yield stage * stageMs + (index * 1000) / rate;
    }
  }
}

function summaries(report: Report) {
  return Object.fromEntries(
    Object.entries(report.requests).map(([name, row]) => {
      const { first, last, ...metrics } = row;
      return [
        name,
        {
          ...metrics,
          p50: percentile(row.samples, 0.5),
          p95: percentile(row.samples, 0.95),
          p99: percentile(row.samples, 0.99),
          requestsPerSecond:
            row.requests / Math.max(0.001, (last - first) / 1000),
        },
      ];
    }),
  );
}

function cell(value: unknown) {
  return String(value ?? "—")
    .replace(/[\r\n]/g, " ")
    .replace(/[\\|`<>]/g, "\\$&");
}

function decimal(value: number | undefined) {
  return value?.toFixed(1) ?? "—";
}

function streamVerdict(stream: StreamResult) {
  if (
    stream.status !== 200 ||
    stream.endedEarly ||
    stream.steadyBytesPerSec === undefined
  )
    return "FAIL";
  const expected = stream.format === "mp3" ? 16_000 : 10_000;
  const tolerance = stream.format === "mp3" ? 0.1 : 0.2;
  return Math.abs(stream.steadyBytesPerSec / expected - 1) <=
    tolerance + Number.EPSILON
    ? "PASS"
    : "FAIL";
}

function contentTypeOK(stream: StreamResult) {
  const contentType = stream.contentType ?? "";
  return stream.format === "mp3"
    ? /^audio\/mpeg(?:\s*;|$)/i.test(contentType)
    : /^audio\/ogg\s*;\s*codecs="?opus"?(?:\s*;|$)/i.test(contentType);
}

function broadcastLines(report: Report) {
  const rows = report.broadcasts ?? [];
  if (!rows.length) return [];
  const opened = openedBroadcasts(report);
  const listeners = (id: string) =>
    report.streams.filter((stream) => stream.id === id && stream.status === 200)
      .length;
  return [
    "## Broadcasts",
    "",
    "| Scene ID | Kind | Render cost | Listeners |",
    "| --- | --- | ---: | ---: |",
    ...rows.map(
      ({ id, kind, renderCost }) =>
        `| ${cell(id)} | ${kind} | ${renderCost} | ${listeners(id)} |`,
    ),
    "",
    `Render cost sum ${costSum(opened.map(({ renderCost }) => renderCost))} of ${report.maxRenderUnits ?? "—"} units (${opened.length} of ${rows.length} broadcasts opened, ${report.streams.filter((stream) => stream.status === 200).length} listeners).`,
    "",
  ];
}

export function renderMarkdown(report: Report) {
  const opened = report.streams.filter(
    (stream) => stream.status === 200,
  ).length;
  const lines = [
    `# ${cell(report.label)}`,
    "",
    `**${report.state}**${report.reason ? ` — ${cell(report.reason)}` : ""}`,
    "",
    `- Base: ${cell(report.base)}`,
    `- Date: ${report.date}`,
    `- Git SHA: ${report.sha ?? "unavailable"}`,
    `- Flags: ${cell(JSON.stringify(report.flags))}`,
    ...report.notices.map((notice) => `- ${cell(notice)}`),
    "",
    "## Requests",
    "",
    "| Class | Requests | OK | Status counts | Network errors | Timeouts | Cancelled | Unexpected 429 | p50 ms | p95 ms | p99 ms | Max ms | Req/s |",
    "| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...Object.entries(summaries(report)).map(([name, row]) => {
      const statuses = Object.entries(row.statuses)
        .map(([status, count]) => `${status}×${count}`)
        .join(", ");
      return `| ${name} | ${row.requests} | ${row.ok} | ${statuses || "—"} | ${row.networkErrors} | ${row.timeouts} | ${row.cancelled} | ${row.unexpected429} | ${decimal(row.p50)} | ${decimal(row.p95)} | ${decimal(row.p99)} | ${decimal(row.max)} | ${decimal(row.requestsPerSecond)} |`;
    }),
    "",
    "## Streams",
    "",
    `Opened ${opened}, denied or failed ${report.streams.length - opened}. Throughput excludes the first 10 seconds (MP3 ±10%, Opus ±20%).`,
    "",
    "| Scene ID | Kind | Render cost | Format | Status | Content-Type | Total bytes | Steady bytes/s | Throughput |",
    "| --- | --- | ---: | --- | ---: | --- | ---: | ---: | --- |",
    ...report.streams.map(
      (stream) =>
        `| ${cell(stream.id)} | ${cell(stream.kind)} | ${cell(stream.renderCost)} | ${stream.format} | ${cell(stream.status)} | ${cell(stream.contentType)} | ${stream.bytes} | ${decimal(stream.steadyBytesPerSec)} | ${streamVerdict(stream)} |`,
    ),
    "",
    ...broadcastLines(report),
    `Capacity probe: ${cell(report.capacity ?? "not run")}`,
    "",
    "## Rate-limit checks",
    "",
    ...(report.limits.length
      ? report.limits.map((result) => `- ${cell(result)}`)
      : ["Not run."]),
    "",
    "## Health",
    "",
    `${report.health.count} polls, ${report.health.failures} failures, max ${decimal(report.health.max)} ms.`,
    "",
    "## Resource stats",
    "",
  ];
  for (const [key, unit] of [
    ["cpu", "CPU %"],
    ["memory", "memory MiB"],
  ] as const) {
    const values = report.stats.map((sample) => sample[key]);
    if (values.length)
      lines.push(
        `- ${unit}: peak ${decimal(Math.max(...values))}, mean ${decimal(values.reduce((sum, value) => sum + value, 0) / values.length)}`,
      );
  }
  lines.push(
    `- ${report.stats.length} samples, ${report.statsErrors} failed samples.`,
    "",
    "## Verdict",
    "",
  );
  lines.push(
    ...report.checks.map(
      (check) =>
        `- **${check.pass ? "PASS" : check.informational ? "WARN" : "FAIL"}** ${cell(check.name)}${check.informational ? " (informational)" : ""}${check.detail ? ` — ${cell(check.detail)}` : ""}`,
    ),
    "",
  );
  return lines.join("\n");
}

function parseArgs(args: string[]) {
  const opts = { ...defaults };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    const key = arg.slice(2) as keyof Options;
    if (!arg.startsWith("--") || !Object.hasOwn(defaults, key))
      throw new LoadError("Unknown option");
    const fallback = defaults[key];
    if (typeof fallback === "boolean") {
      Object.assign(opts, { [key]: true });
      continue;
    }
    const raw = args[++index];
    if (!raw || raw.startsWith("--"))
      throw new LoadError(`Missing value for --${key}`);
    const value = typeof fallback === "number" ? Number(raw) : raw;
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) ||
        value < 0 ||
        (![
          "opus-share",
          "duration",
          "hold",
          "burst-seconds",
          "burst-rps",
          "max-render-units",
        ].includes(key) &&
          !Number.isSafeInteger(value)))
    ) {
      throw new LoadError(`Invalid value for --${key}`);
    }
    Object.assign(opts, { [key]: value });
  }
  return opts;
}

function privateHost(host: string) {
  const [a, b] = host.split(".").map(Number);
  return (
    host === "localhost" ||
    host === "[::1]" ||
    (/^\d+\.\d+\.\d+\.\d+$/.test(host) &&
      (a === 127 ||
        a === 10 ||
        (a === 192 && b === 168) ||
        (a === 172 && b !== undefined && b >= 16 && b <= 31)))
  );
}

function plan(opts: Options) {
  let base: URL;
  try {
    base = new URL(opts.base);
  } catch {
    throw new LoadError("Invalid --base URL");
  }
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw new LoadError("--base must be an HTTP(S) origin");
  const local = privateHost(base.hostname);
  const spoof = opts["spoof-ips"];
  if (spoof && !local)
    throw new LoadError("--spoof-ips requires a local or RFC1918 base");
  if (Boolean(opts["burst-rps"]) !== Boolean(opts["burst-seconds"]))
    throw new LoadError("Set both burst options");
  if (!local && !opts["i-know-this-hits-production"]) {
    throw new LoadError("A public base requires --i-know-this-hits-production");
  }
  const offset = opts["scene-offset"];
  if (
    opts["opus-share"] > 1 ||
    spoof > 65_536 ||
    opts["listeners-per"] < 1 ||
    opts["listeners-per"] > 50 ||
    opts["streams-broadcasts"] > 50 ||
    opts["burst-rps"] > 1000 ||
    opts["seed-base"] + offset + opts["streams-broadcasts"] + 1 > 0xffff_ffff
  ) {
    throw new LoadError(
      "Options exceed the supported listener, broadcast, seed, IP, Opus or burst range",
    );
  }

  const notices: string[] = [];
  const maxListeners = 4 * (spoof || 1);
  const requested = opts["streams-broadcasts"] * opts["listeners-per"];
  const broadcasts = Math.min(opts["streams-broadcasts"], maxListeners);
  const count = Math.min(requested, maxListeners);
  if (count < requested)
    notices.push(
      `Clamped listeners from ${requested} to ${count} for the per-IP concurrency limit (at most 10 connects/min/IP).`,
    );
  // The six-way mix assigns two slots to the shared read bucket and one to timeline.
  const rpm = Math.min(opts.rpm, Math.max(330, 110 * spoof));
  if (rpm < opts.rpm)
    notices.push(
      `Clamped HTTP rate from ${opts.rpm} to ${rpm} rpm for per-IP read and timeline limits.`,
    );
  const sceneCount = Math.max(1, broadcasts + Number(opts["capacity-probe"]));
  const supplied = opts.scenes
    ? opts.scenes.split(",").slice(offset, offset + sceneCount)
    : [];
  if (
    opts.scenes &&
    (supplied.length !== sceneCount ||
      !supplied.every(validId) ||
      new Set(supplied).size !== supplied.length)
  )
    throw new LoadError(
      "--scenes must supply distinct, valid IDs at the selected offset",
    );
  const ratio = parseMixRatio(opts["mix-ratio"]);
  const hasFire = ratio.fire + ratio.both > 0;
  if (opts.scenes && hasFire)
    throw new LoadError("--scenes cannot be combined with a fire --mix-ratio");
  return {
    kinds: assignKinds(ratio, Math.max(1, broadcasts)),
    hasFire,
    maxUnits: opts["max-render-units"] || opts["max-renders"],
    base: base.origin,
    local,
    spoof,
    offset,
    notices,
    broadcasts,
    count,
    rpm,
    sceneCount,
    supplied,
  };
}

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[1-9A-HJ-NP-Za-km-z]{8}$/.test(id);
}

function timeline(index: number, seedBase: number, version: number) {
  return JSON.stringify({
    dv: version,
    slice: {
      seed: (seedBase + (index % 10 === 0 ? 2 + index : index % 2)) >>> 0,
      evolution: "random",
      arcMin: 20,
      loop: true,
    },
    fromSec: 0,
    durSec: 300,
  });
}

function retryAfter(response: Response) {
  const value = response.headers.get("retry-after");
  if (
    value &&
    (/^\d{1,15}$/.test(value) ||
      /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(
        value,
      ))
  )
    return value;
}

function statsSample(
  command: string,
  signal: AbortSignal,
): Promise<Stats | undefined> {
  return new Promise((resolve) => {
    execFile(
      "sh",
      ["-c", command],
      { signal, timeout: 2400, maxBuffer: 8 * 1024, killSignal: "SIGKILL" },
      (error, stdout) => {
        const match =
          /^(\d+(?:\.\d+)?)%,\s*(\d+(?:\.\d+)?)\s*(B|KiB|MiB|GiB)\s*\//.exec(
            stdout.trim(),
          );
        const units: Record<string, number> = {
          B: 1 / 1_048_576,
          KiB: 1 / 1024,
          MiB: 1,
          GiB: 1024,
        };
        if (error || !match) return resolve(undefined);
        resolve({
          timestamp: new Date().toISOString(),
          cpu: Number(match[1]),
          memory: Number(match[2]) * (units[match[3] ?? ""] ?? 1),
        });
      },
    );
  });
}

async function run(opts: Options) {
  const config = plan(opts);
  const { base, local, spoof, offset, rpm } = config;
  const controller = new AbortController();
  const signal = controller.signal;
  const detector = new AbortDetector();
  const flags = { ...opts, base, "stats-cmd": Boolean(opts["stats-cmd"]) };
  let sha: string | undefined;
  try {
    sha = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1000,
    }).trim();
  } catch {
    // Reports also work outside a Git checkout.
  }
  const report: Report = {
    label: opts.label,
    base,
    date: new Date().toISOString(),
    sha,
    flags,
    state: "RUNNING",
    notices: config.notices,
    requests: {},
    streams: [],
    broadcasts: [],
    maxRenderUnits: config.maxUnits,
    limits: [],
    health: { count: 0, failures: 0, max: 0 },
    stats: [],
    statsErrors: 0,
    checks: [],
  };
  const out = opts.out;
  const rawPath = `${out.replace(/\.md$/i, "")}.json`;
  const statsPath = `${out}-stats.csv`;
  if (out === rawPath)
    throw new LoadError("--out must differ from the derived JSON path");
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, renderMarkdown(report));
  function notice(message: string) {
    if (!report.notices.includes(message)) report.notices.push(message);
    console.warn(message);
  }
  for (const message of report.notices) notice(message);
  function check(name: string, pass: boolean, detail?: string) {
    report.checks.push({ name, pass, detail });
  }
  function abort(reason: string) {
    if (signal.aborted) return;
    report.state = "ABORTED";
    report.reason = reason;
    controller.abort();
  }
  const interrupted = () => abort("Interrupted");
  process.on("SIGINT", interrupted);
  process.on("SIGTERM", interrupted);

  let nextIp = 0;
  async function request(
    name: string,
    path: string,
    options: {
      body?: string;
      json?: boolean;
      stream?: AbortSignal;
      limited?: boolean;
      ip?: number;
      timeout?: number;
    } = {},
  ): Promise<RequestResult> {
    const start = performance.now();
    report.requests[name] ??= {
      requests: 0,
      ok: 0,
      statuses: {},
      networkErrors: 0,
      timeouts: 0,
      cancelled: 0,
      unexpected429: 0,
      samples: [],
      completed: 0,
      max: 0,
      first: start,
      last: start,
    };
    const row = report.requests[name];
    row.requests++;
    const headers: Record<string, string> = {
      "User-Agent": "hold-please-loadtest",
    };
    if (spoof) {
      const ip = options.ip ?? nextIp++ % spoof;
      headers["X-Forwarded-For"] = `10.77.${ip >> 8}.${ip & 255}`;
    }
    if (options.body !== undefined)
      Object.assign(headers, {
        "Content-Type": "application/json",
        "X-HP": "1",
        Origin: base,
      });
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), options.timeout ?? 5000);
    const signals = [signal, deadline.signal];
    if (options.stream) signals.push(options.stream);
    const result: RequestResult = { latency: 0 };
    try {
      const response = await fetch(base + path, {
        method: options.body === undefined ? "GET" : "POST",
        headers,
        body: options.body,
        redirect: "manual",
        signal: AbortSignal.any(signals),
      });
      const received = performance.now();
      result.status = response.status;
      row.statuses[response.status] = (row.statuses[response.status] ?? 0) + 1;
      if (response.ok) row.ok++;
      result.retryAfter = retryAfter(response);
      if (response.status === 429 && !options.limited) row.unexpected429++;
      const possibleCapacity = Boolean(
        options.stream && response.status === 503,
      );
      if (options.stream && response.ok) {
        result.body = response.body ?? undefined;
        result.data = response.headers.get("content-type")?.slice(0, 100);
      } else {
        if (!possibleCapacity) {
          const reason = detector.response(received, response.status);
          if (reason) abort(reason);
        }
        if (
          possibleCapacity ||
          response.status === 429 ||
          (options.json && (response.ok || response.status === 400))
        ) {
          try {
            result.data = await response.json();
            result.code = (
              result.data as { error?: { code?: string } } | null
            )?.error?.code;
          } finally {
            if (possibleCapacity) {
              const reason = detector.response(
                performance.now(),
                response.status,
                result.code === "at_capacity",
              );
              if (reason) abort(reason);
            }
          }
        } else {
          // Drain regular responses to reuse sockets without retaining response bodies.
          const reader = response.body?.getReader();
          if (reader)
            while (!(await reader.read()).done) {
              /* discard */
            }
        }
      }
    } catch {
      if (signal.aborted || options.stream?.aborted) row.cancelled++;
      else if (deadline.signal.aborted) row.timeouts++;
      else row.networkErrors++;
    } finally {
      clearTimeout(timer);
      row.last = performance.now();
      result.latency = row.last - start;
      row.max = Math.max(row.max, result.latency);
      // Keep representative raw samples without growing with the length of a soak.
      const completed = ++row.completed;
      const slot =
        completed <= 2048
          ? row.samples.length
          : Math.floor(Math.random() * completed);
      if (slot < 2048) row.samples[slot] = result.latency;
    }
    return result;
  }

  async function pause(ms: number) {
    if (ms > 0) await sleep(ms, undefined, { signal }).catch(() => undefined);
  }

  let lastHealthFailed = false;
  async function pollHealth() {
    const result = await request("health poll", "/healthz", { timeout: 3100 });
    if (signal.aborted) return;
    report.health.count++;
    report.health.max = Math.max(report.health.max, result.latency);
    lastHealthFailed = result.status !== 200 || result.latency > 3000;
    if (lastHealthFailed) report.health.failures++;
    const reason = detector.health(result.status, result.latency);
    if (reason) abort(reason);
  }

  async function repeat(interval: number, sample: () => Promise<void>) {
    while (!signal.aborted) {
      const start = performance.now();
      await sample();
      await pause(interval - (performance.now() - start));
    }
  }

  const healthTask = repeat(5000, pollHealth);
  const statsTask = opts["stats-cmd"]
    ? repeat(2500, async () => {
        const sample = await statsSample(opts["stats-cmd"], signal);
        if (sample) report.stats.push(sample);
        else if (!signal.aborted) report.statsErrors++;
      })
    : undefined;

  const live = new AbortController();
  const readers: Promise<void>[] = [];
  let holdTask: Promise<void> | undefined;
  async function open(
    id: string,
    format: Format,
    stop: AbortSignal,
    probe = false,
  ) {
    const response = await request(
      probe ? "capacity stream" : "stream open",
      `/stream/${id}?f=${format}`,
      { stream: stop },
    );
    if (probe) {
      await response.body?.cancel().catch(() => undefined);
      return response;
    }

    const info = report.broadcasts?.find((entry) => entry.id === id);
    const record: StreamResult = {
      id,
      kind: info?.kind,
      renderCost: info?.renderCost,
      format,
      status: response.status,
      bytes: 0,
      contentType:
        typeof response.data === "string" ? response.data : undefined,
    };
    report.streams.push(record);
    if (!response.body) return response;
    const reader = response.body.getReader();
    const start = performance.now();
    readers.push(
      (async () => {
        let steadyBytes = 0;
        try {
          while (!signal.aborted && !stop.aborted) {
            const chunk = await reader.read();
            if (chunk.done) break;
            record.bytes += chunk.value.byteLength;
            if (performance.now() - start >= 10_000)
              steadyBytes += chunk.value.byteLength;
          }
        } catch {
          // The fetch signal closes the reader at the end of the hold.
        } finally {
          record.endedEarly = !stop.aborted && !signal.aborted;
          const seconds = (performance.now() - start) / 1000 - 10;
          if (seconds > 0) record.steadyBytesPerSec = steadyBytes / seconds;
          await reader.cancel().catch(() => undefined);
        }
      })(),
    );
    return response;
  }

  async function probeCapacity(sceneFor: (kind: Kind) => Promise<string>) {
    try {
      await probeCapacityOnce(sceneFor);
    } catch (error) {
      const message =
        error instanceof LoadError ? error.message : "Capacity probe failed";
      report.capacity = message;
      check("503 at_capacity", false, message);
    }
  }

  async function probeCapacityOnce(sceneFor: (kind: Kind) => Promise<string>) {
    const health = await request("capacity health", "/healthz", {
      json: true,
      timeout: 3100,
    });
    const renders = (health.data as { renders?: number } | undefined)?.renders;
    if (health.status !== 200 || typeof renders !== "number") {
      report.capacity = "Could not read the render count";
      check("503 at_capacity", false, report.capacity);
      return;
    }
    // Units are not in /healthz: count ours exactly and any other broadcast as one unit.
    const ours = openedBroadcasts(report);
    const used = costSum([
      ...ours.map(({ renderCost }) => renderCost),
      ...Array.from({ length: Math.max(0, renders - ours.length) }, () => 1),
    ]);
    const remaining = round(config.maxUnits - used);
    const probe = selectProbe(remaining, config.hasFire);
    if (
      !probe.expectCapacity &&
      report.streams.filter((stream) => stream.status === 200).length ===
        4 * (spoof || 1)
    ) {
      notice(
        "Capacity probe below the render cap will connect after the hold frees a per-IP listener slot.",
      );
      await holdTask;
      await Promise.all(readers);
      await pause(250);
    }
    if (signal.aborted) return;
    const id = await sceneFor(probe.kind);
    const stop = new AbortController();
    const result = await open(id, "mp3", stop.signal, true);
    stop.abort();
    const pass = probe.expectCapacity
      ? result.status === 503 &&
        result.code === "at_capacity" &&
        Boolean(result.retryAfter)
      : result.status === 200;
    report.capacity = `units ${used}/${config.maxUnits}, probe ${probe.kind} cost ${probe.cost}, HTTP ${result.status ?? "unavailable"}${result.code === "at_capacity" ? " at_capacity" : ""}, Retry-After ${result.retryAfter ?? "—"}${!probe.expectCapacity && pass ? " (not at capacity)" : ""}`;
    check(
      "503 at_capacity",
      pass,
      probe.expectCapacity
        ? `probe ${probe.kind} cost ${probe.cost} > ${remaining} units left`
        : pass
          ? "Not at capacity"
          : "Unexpected probe response",
    );
  }

  async function rateCheck(
    name: string,
    attempts: number,
    batch: number,
    attempt: () => Promise<RequestResult>,
  ) {
    let count = 0;
    while (count < attempts && !signal.aborted) {
      const size = Math.min(batch, attempts - count);
      const results = await Promise.all(Array.from({ length: size }, attempt));
      const hit = results.findIndex((result) => result.status === 429);
      const result = results[hit];
      if (result) {
        report.limits.push(
          `${name} bucket triggered at request ${count + hit + 1}, Retry-After ${result.retryAfter ?? "missing"}`,
        );
        check(
          `${name} 429 + Retry-After`,
          result.code === "rate_limited" && Boolean(result.retryAfter),
        );
        return;
      }
      count += size;
    }
    report.limits.push(
      `${name} bucket did not return 429 after ${count} requests`,
    );
    check(`${name} 429 + Retry-After`, false);
  }

  async function paced(
    seconds: number,
    rates: number[],
    dispatch: (index: number) => Promise<RequestResult>,
    burst = false,
  ) {
    const start = performance.now();
    const pending = new Set<Promise<void>>();
    const completions: { time: number; latency: number }[] = [];
    let lastCheck = start;
    let dropped = 0;
    let stopped = false;
    let index = 0;
    for (const due of rateSchedule(seconds * 1000, rates)) {
      if (signal.aborted) break;
      await pause(start + due - performance.now());
      if (signal.aborted) break;
      const now = performance.now();
      if (burst && now - lastCheck >= 250 && now - start >= 5000) {
        lastCheck = now;
        while (completions[0] && now - completions[0].time > 5000)
          completions.shift();
        const p95 = percentile(
          completions.map(({ latency }) => latency),
          0.95,
        );
        if ((p95 ?? 0) > 2000) {
          stopped = true;
          notice(
            `Burst stopped early because five-second p95 reached ${decimal(p95)} ms.`,
          );
          break;
        }
      }
      if (now - start - due > 100 || pending.size >= 512) {
        dropped++;
        continue;
      }
      const job = dispatch(index++)
        .then(({ latency }) => {
          if (burst) {
            const time = performance.now();
            while (completions[0] && time - completions[0].time > 5000)
              completions.shift();
            completions.push({ time, latency });
          }
        })
        .finally(() => pending.delete(job));
      pending.add(job);
    }
    await Promise.all(pending);
    if (dropped)
      notice(
        `Skipped ${dropped} ${burst ? "burst" : "HTTP"} slots due to scheduler lag or the 512-request in-flight cap.`,
      );
    if (burst) check("Timeline burst latency", !stopped && !signal.aborted);
    if (!stopped) await pause(start + seconds * 1000 - performance.now());
  }

  try {
    const ids = [...config.supplied];
    let saveBody: string | undefined;
    if (ids.length && opts["rate-limit-check"]) {
      const existing = await request("setup scene", `/api/scenes/${ids[0]}`, {
        json: true,
      });
      const scene = (existing.data as { scene?: Scene } | undefined)?.scene;
      if (!scene)
        throw new LoadError(
          "Could not load the supplied scene for the save-limit check",
        );
      saveBody = JSON.stringify({ scene });
    }
    const planned: BroadcastInfo[] = [];
    let createScene:
      | ((kind: Kind, index: number) => Promise<string>)
      | undefined;
    if (!ids.length) {
      const presets = await request("setup presets", "/api/presets", {
        json: true,
      });
      const scene = (
        presets.data as { presets?: { scene?: Scene }[] } | undefined
      )?.presets?.[0]?.scene;
      if (!scene) throw new LoadError("Could not load a preset");
      const body = (kind: Kind, index: number) => {
        const seed = opts["seed-base"] + offset + index;
        return JSON.stringify({
          scene: kind === "rain" ? { ...scene, seed } : mixFor(kind, seed),
        });
      };
      saveBody = body("rain", 0);
      createScene = async (kind, index) => {
        const saved = await request("save scene", "/api/scenes", {
          body: body(kind, index),
          json: true,
        });
        const id = (saved.data as { id?: unknown } | undefined)?.id;
        if (!validId(id)) {
          if (saved.code === "feature_disabled")
            throw new LoadError(
              "The server answered feature_disabled: start it with FIRE_ENABLED=1 to load fire mixes",
            );
          throw new LoadError(
            `Scene save failed (HTTP ${saved.status ?? "unavailable"})`,
          );
        }
        return id;
      };
      for (const [index, kind] of config.kinds.entries()) {
        if (signal.aborted) break;
        const id = await createScene(kind, index);
        ids.push(id);
        planned.push({ id, kind, renderCost: kindCost(kind) });
      }
    } else {
      for (const id of ids.slice(0, Math.max(1, config.broadcasts))) {
        const loaded = await request("setup scene", `/api/scenes/${id}`, {
          json: true,
        });
        const scene = (loaded.data as { scene?: unknown } | undefined)?.scene;
        if (!scene)
          notice(
            `Could not load supplied scene ${id}; counting it as one rain unit.`,
          );
        planned.push({ id, ...classifyScene(scene) });
      }
    }
    report.broadcasts = planned.slice(0, config.broadcasts);
    const firstId = ids[0];
    if (!firstId || signal.aborted) throw new LoadError("No scene available");
    const opus = Math.round(config.count * opts["opus-share"]);
    await Promise.all(
      Array.from({ length: config.count }, (_, index) => {
        const id = ids[index % config.broadcasts] ?? firstId;
        return open(id, index < opus ? "opus" : "mp3", live.signal);
      }),
    );
    if (config.count) {
      holdTask = pause(opts.hold * 1000).then(() => live.abort());
    }
    const probeScene = async (kind: Kind) => {
      if (createScene) return createScene(kind, config.broadcasts);
      return ids[config.broadcasts] ?? firstId;
    };
    const capacityTask =
      opts["capacity-probe"] && !signal.aborted
        ? probeCapacity(probeScene)
        : undefined;

    const version =
      rpm || opts["burst-rps"]
        ? (await import("../packages/scene/src/director")).DIRECTOR_VERSION
        : 0;
    const mix = [
      ["page", "/"],
      ["health workload", "/healthz"],
      ["presets", "/api/presets"],
      ["read scene", `/api/scenes/${firstId}`],
      ["share page", `/s/${firstId}`],
    ] as const;
    await paced(opts.duration, [rpm / 60], (index) => {
      const endpoint = mix[index % 6];
      if (endpoint) return request(endpoint[0], endpoint[1]);
      return request("timeline", "/api/director/timeline", {
        body: timeline(Math.floor(index / 6), opts["seed-base"], version),
      });
    });

    if (opts["burst-rps"] && !signal.aborted) {
      const rate = opts["burst-rps"];
      await paced(
        opts["burst-seconds"],
        [rate / 10, rate / 3, rate],
        (index) =>
          request("timeline burst", "/api/director/timeline", {
            body: timeline(index + 1_000_000, opts["seed-base"], version),
            limited: rate > 2 * (spoof || 1),
          }),
        true,
      );
    }
    if (opts["rate-limit-check"] && saveBody && !signal.aborted) {
      // A deliberate bucket exhaustion check must reuse one client identity.
      await rateCheck("scene save", 30, 1, () =>
        request("save limit check", "/api/scenes", {
          body: saveBody,
          limited: true,
          ip: 0,
        }),
      );
      if (local && !spoof) {
        await rateCheck("scene read", 130, 10, () =>
          request("read limit check", `/api/scenes/${firstId}`, {
            limited: true,
          }),
        );
      } else {
        report.limits.push(
          "Scene read check skipped. It requires a local target without spoofed IPs.",
        );
        notice(
          "Skipped the read bucket check because it requires a local target without spoofed IPs.",
        );
      }
    }
    await Promise.all([holdTask, capacityTask]);
  } catch (error) {
    if (!signal.aborted) {
      report.state = "FAILED";
      report.reason =
        error instanceof LoadError
          ? error.message
          : "The workload could not finish";
    }
  } finally {
    live.abort();
    await Promise.all(readers);
    // Let a failed health poll get its next scheduled confirmation during teardown.
    if (!signal.aborted && (lastHealthFailed || report.health.count === 0))
      await pause(8100);
    controller.abort();
    await Promise.all([healthTask, statsTask]);
    process.off("SIGINT", interrupted);
    process.off("SIGTERM", interrupted);
  }

  if (config.count) {
    check(
      "Real-time throughput",
      report.streams.length === config.count &&
        report.streams.every((stream) => streamVerdict(stream) === "PASS"),
    );
    check(
      "Stream content types",
      report.streams.length === config.count &&
        report.streams.every(
          (stream) => stream.status === 200 && contentTypeOK(stream),
        ),
    );
  }
  const opened = openedBroadcasts(report);
  if (opened.length) {
    const sum = costSum(opened.map(({ renderCost }) => renderCost));
    report.checks.push({
      name: `Render cost sum within ${config.maxUnits} units`,
      pass: sum <= config.maxUnits + 1e-9,
      detail: `${sum} units`,
      informational: true,
    });
  }
  report.checks.push(
    ...budgetChecks(report.stats, opts["cpu-budget"], opts["mem-budget-mib"]),
  );
  check(
    "Healthz stayed 200 within 3 seconds",
    report.health.count > 0 && report.health.failures === 0,
  );
  check(
    "No unexpected 5xx",
    detector.unexpected5xx === 0,
    `${detector.unexpected5xx} observed`,
  );
  check(
    "No unexpected 429",
    Object.values(report.requests).every((row) => row.unexpected429 === 0),
  );
  const timelineRows = [
    report.requests.timeline,
    report.requests["timeline burst"],
  ];
  if (timelineRows.some(Boolean)) {
    check(
      "Timeline director version",
      timelineRows.every((row) => !row?.statuses[409]),
    );
    check(
      "Timeline responses",
      timelineRows.every(
        (row) =>
          !row ||
          (row.ok > 0 &&
            !row.networkErrors &&
            !row.timeouts &&
            Object.keys(row.statuses).every(
              (status) => status === "200" || status === "429",
            )),
      ),
    );
  }
  if (report.state === "RUNNING")
    report.state = report.checks.every(
      (result) => result.pass || result.informational,
    )
      ? "COMPLETED"
      : "FAILED";
  await Promise.all([
    writeFile(out, renderMarkdown(report)),
    writeFile(
      rawPath,
      JSON.stringify({ ...report, requests: summaries(report) }, null, 2),
    ),
    opts["stats-cmd"]
      ? writeFile(
          statsPath,
          [
            "timestamp,cpu_percent,memory_mib",
            ...report.stats.map(
              ({ timestamp, cpu, memory }) => `${timestamp},${cpu},${memory}`,
            ),
            "",
          ].join("\n"),
        )
      : undefined,
  ]);
  console.log(`${report.state}${report.reason ? ` — ${report.reason}` : ""}`);
  return report.state === "ABORTED" ? 2 : report.state === "FAILED" ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await run(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof LoadError
        ? error.message
        : "Could not write load-test reports",
    );
    process.exitCode = 1;
  }
}
