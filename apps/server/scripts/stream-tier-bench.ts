// HTTP listener and throughput measurement for the MP3 and Opus tiers.
export {};

type Format = "mp3" | "opus";

const [, , base, id, mp3Arg = "1", opusArg = "1", secondsArg = "60"] =
  process.argv;
const mp3 = Number(mp3Arg);
const opus = Number(opusArg);
const seconds = Number(secondsArg);
if (
  !base ||
  !id ||
  !Number.isInteger(mp3) ||
  !Number.isInteger(opus) ||
  mp3 < 1 ||
  opus < 1 ||
  mp3 + opus > 4 ||
  !Number.isFinite(seconds) ||
  seconds < 5
) {
  throw new Error(
    "Usage: bun apps/server/scripts/stream-tier-bench.ts BASE_URL SCENE_ID [mp3=1] [opus=1] [phase_seconds=60]. Use 2–4 total listeners per IP.",
  );
}

const streamUrl = new URL(
  `stream/${encodeURIComponent(id)}`,
  `${base.replace(/\/+$/, "")}/`,
);
const abort = new AbortController();
const bytes = { mp3: 0, opus: 0 };
const listeners = { mp3: 0, opus: 0 };
const tasks: Promise<void>[] = [];
let failure: unknown;
const interrupt = () => abort.abort();
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);

async function listen(format: Format) {
  const url = new URL(streamUrl);
  url.searchParams.set("f", format);
  const response = await fetch(url, { signal: abort.signal });
  if (!response.ok || !response.body)
    throw new Error(`${format} request returned HTTP ${response.status}`);
  listeners[format]++;
  try {
    for await (const chunk of response.body) bytes[format] += chunk.byteLength;
    if (!abort.signal.aborted) throw new Error(`${format} stream ended early`);
  } finally {
    listeners[format]--;
  }
}

function add(format: Format, count: number) {
  for (let i = 0; i < count; i++) {
    tasks.push(
      listen(format).catch((cause) => {
        if (abort.signal.aborted) return;
        failure = cause;
        abort.abort();
      }),
    );
  }
}

async function phase(name: string) {
  console.log(`${name} phase (${seconds}s)`);
  const end = performance.now() + seconds * 1000;
  let previous = { ...bytes };
  let before = performance.now();
  while (!abort.signal.aborted && before < end) {
    await Bun.sleep(Math.min(5000, end - before));
    if (abort.signal.aborted) break;
    const now = performance.now();
    const rate = (format: Format) =>
      Math.round(((bytes[format] - previous[format]) * 1000) / (now - before));
    console.log(
      `MP3 ${listeners.mp3} listeners, ${rate("mp3")} B/s | Opus ${listeners.opus} listeners, ${rate("opus")} B/s`,
    );
    previous = { ...bytes };
    before = now;
  }
}

try {
  add("mp3", mp3);
  await phase("MP3-only");
  if (!abort.signal.aborted) {
    add("opus", opus);
    await phase("Mixed");
  }
} finally {
  abort.abort();
  await Promise.all(tasks);
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
}
if (failure) throw failure;
