// End-to-end check of the fireplace flag against a running server: bun tests/e2e/fire-e2e.ts --base URL [--origin PUBLIC_URL] --flag on|off
export {};

const args = process.argv.slice(2);
function option(name: string, fallback?: string) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
}

const rawBase = option("base", "http://127.0.0.1:3000") ?? "";
const base = rawBase.replace(/\/$/, "");
const origin = option("origin", base);
const flag = option("flag");
const seconds = Number(option("seconds", "5"));
if ((flag !== "on" && flag !== "off") || !Number.isFinite(seconds)) {
  console.error(
    "Usage: bun tests/e2e/fire-e2e.ts --base http://127.0.0.1:3000 --flag on|off [--seconds 5]",
  );
  process.exit(2);
}

const results: { name: string; ok: boolean; detail: string }[] = [];
async function check(name: string, run: () => Promise<string | undefined>) {
  try {
    const detail = (await run()) ?? "";
    results.push({ name, ok: true, detail });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, detail });
    console.log(`FAIL ${name} — ${detail}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// biome-ignore lint/suspicious/noExplicitAny: parsed server JSON
type Json = Record<string, any>;

async function getJson(path: string) {
  const response = await fetch(base + path);
  assert(response.ok, `GET ${path} answered ${response.status}`);
  return (await response.json()) as Json;
}

async function post(scene: unknown) {
  const response = await fetch(`${base}/api/scenes`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-HP": "1",
      Origin: origin ?? base,
    },
    body: JSON.stringify({ scene }),
  });
  return { status: response.status, body: (await response.json()) as Json };
}

async function save(scene: unknown) {
  const { status, body } = await post(scene);
  assert(
    (status === 200 || status === 201) && typeof body.id === "string",
    `save answered ${status} ${JSON.stringify(body.error ?? body)}`,
  );
  return body.id as string;
}

async function loadScene(id: string) {
  return (await getJson(`/api/scenes/${id}`)).scene as Json;
}

const run = Math.random().toString(36).slice(2, 8);
const seedBase = 1_000_000 + Math.floor(Math.random() * 1_000_000);

async function share(id: string) {
  const response = await fetch(`${base}/s/${id}`);
  assert(response.status === 200, `share page answered ${response.status}`);
  const html = await response.text();
  const meta = (property: string) => {
    const pattern = new RegExp(
      `<meta property="${property}" content="([^"]*)"`,
    );
    return pattern.exec(html)?.[1];
  };
  return { title: meta("og:title"), description: meta("og:description") };
}

// Reads a stream for `ms`, then aborts it; the steady rate ignores the first two seconds.
async function readStream(id: string, format: "mp3" | "opus", ms: number) {
  const controller = new AbortController();
  const response = await fetch(`${base}/stream/${id}?f=${format}`, {
    signal: controller.signal,
  });
  const info = {
    status: response.status,
    contentType: response.headers.get("content-type") ?? "",
    bytes: 0,
    steadyPerSec: 0,
  };
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return info;
  }
  const start = performance.now();
  const timer = setTimeout(() => controller.abort(), ms);
  let steady = 0;
  try {
    const reader = response.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      info.bytes += chunk.value.byteLength;
      if (performance.now() - start >= 2000) steady += chunk.value.byteLength;
    }
  } catch {
    // The abort at the end of the window closes the reader.
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  info.steadyPerSec = steady / Math.max(0.5, (ms - 2000) / 1000);
  return info;
}

async function checkMp3(id: string) {
  const info = await readStream(id, "mp3", seconds * 1000);
  assert(info.status === 200, `stream answered ${info.status}`);
  assert(
    /^audio\/mpeg/i.test(info.contentType),
    `Content-Type ${info.contentType}`,
  );
  assert(info.bytes >= 16_000, `only ${info.bytes} bytes in ${seconds} s`);
  // A real-time MP3 stream carries about 16000 bytes/s; half of that is the floor.
  const rate = Math.round(info.steadyPerSec);
  assert(rate >= 8000, `steady rate ${rate} bytes/s`);
  return `${info.bytes} bytes, ${rate} B/s steady`;
}

async function checkOpus(id: string) {
  const info = await readStream(id, "opus", 3000);
  if (info.status === 406) return "Opus unavailable on this server, skipped";
  assert(info.status === 200, `opus stream answered ${info.status}`);
  assert(
    /^audio\/ogg\s*;\s*codecs="?opus"?/i.test(info.contentType),
    `Content-Type ${info.contentType}`,
  );
  assert(info.bytes > 0, "no Opus bytes arrived");
  return `${info.bytes} bytes`;
}

console.log(`fire e2e against ${base}, flag ${flag}`);

await check("GET /healthz is ok", async () => {
  const health = await getJson("/healthz");
  assert(health.ok === true, `ok is ${health.ok}`);
  assert(
    health.fire === (flag === "on"),
    `fire is ${health.fire}, expected ${flag === "on"}`,
  );
  return `fire ${health.fire}`;
});

await check("GET /api/config matches the flag", async () => {
  const config = await getJson("/api/config");
  assert(config.fire === (flag === "on"), `fire is ${config.fire}`);
  const layers = JSON.stringify(config.layers);
  const expected = flag === "on" ? '["rain","fire"]' : '["rain"]';
  assert(layers === expected, `layers ${layers}, expected ${expected}`);
  return `layers ${layers}`;
});

const presets = (await getJson("/api/presets").catch(() => ({}))) as Json;
const list = (presets.presets ?? []) as Json[];
const sceneOf = (kind: string) =>
  list.find((preset) => preset.kind === kind)?.scene as Json | undefined;

if (flag === "on") {
  await check("GET /api/presets lists fire and mix presets", async () => {
    const kinds = new Set(list.map((preset) => preset.kind));
    assert(kinds.has("rain"), "no rain presets");
    assert(kinds.has("fire"), "no fire presets");
    assert(kinds.has("mix"), "no rain+fire presets");
    return `${list.length} presets`;
  });

  const saved: { fire?: string; mix?: string } = {};
  for (const [key, label, offset, layers] of [
    ["fire", "fire", 1, ["fire"]],
    ["mix", "rain+fire", 2, ["rain", "fire"]],
  ] as const) {
    await check(`save ${label} scene and read it back`, async () => {
      const scene = sceneOf(key);
      assert(scene, `no ${label} preset to save`);
      const body = {
        ...scene,
        name: `E2E ${label} ${run}`,
        seed: seedBase + offset,
      };
      const id = await save(body);
      saved[key] = id;
      const stored = await loadScene(id);
      assert(stored.v === 2, `stored v ${stored.v}`);
      assert(stored.name === body.name, `stored name ${stored.name}`);
      assert(stored.seed === body.seed, `stored seed ${stored.seed}`);
      const types = (stored.layers as Json[]).map((layer) => layer.type);
      assert(same(types, layers), `stored layers ${types}`);
      const fire = (stored.layers as Json[]).find((l) => l.type === "fire");
      const sent = (scene.layers as Json[]).find((l) => l.type === "fire");
      assert(
        same(fire?.params?.fuel, sent?.params?.fuel) &&
          same(fire?.params?.fire, sent?.params?.fire),
        "stored fire parameters differ from the saved ones",
      );
      const again = await post(body);
      assert(
        again.body.id === id && again.body.created === false,
        "saving the same mix twice must return the same id",
      );
      return id;
    });

    await check(`share page for the ${label} scene`, async () => {
      const id = saved[key];
      assert(id, "scene was not saved");
      const { title, description } = await share(id);
      assert(title?.includes(`E2E ${label} ${run}`), `og:title ${title}`);
      assert(/fire/i.test(description ?? ""), `og:description ${description}`);
      if (key === "mix")
        assert(
          /rain/i.test(description ?? ""),
          `og:description ${description}`,
        );
      return description;
    });
  }

  await check("stream the fire scene (MP3)", async () => {
    assert(saved.fire, "scene was not saved");
    return checkMp3(saved.fire);
  });
  await check("stream the fire scene (Opus)", async () => {
    assert(saved.fire, "scene was not saved");
    return checkOpus(saved.fire);
  });
  await check("stream the rain+fire scene (MP3)", async () => {
    assert(saved.mix, "scene was not saved");
    return checkMp3(saved.mix);
  });
} else {
  await check("GET /api/presets has no fire presets", async () => {
    assert(list.length > 0, "no presets");
    assert(
      list.every(
        (preset) => preset.kind === undefined || preset.kind === "rain",
      ),
      "fire or mix presets are listed",
    );
    return `${list.length} presets`;
  });

  await check("fire layer rejected as feature_disabled", async () => {
    const { status, body } = await post({
      v: 2,
      name: `E2E fire ${run}`,
      seed: seedBase,
      layers: [{ type: "fire" }],
    });
    assert(status === 400, `status ${status}, expected 400`);
    assert(
      body.error?.code === "feature_disabled",
      `error code ${body.error?.code}`,
    );
    return `HTTP ${status} ${body.error.code}`;
  });

  let rainId: string | undefined;
  await check("a rain scene still saves", async () => {
    const rain = list[0]?.scene as Json | undefined;
    assert(rain, "no rain preset");
    rainId = await save({ ...rain, name: `E2E rain ${run}`, seed: seedBase });
    const stored = await loadScene(rainId);
    assert(stored.seed === seedBase, `stored seed ${stored.seed}`);
    return rainId;
  });
  await check("a rain scene still streams (MP3)", async () => {
    assert(rainId, "scene was not saved");
    return checkMp3(rainId);
  });
}

const failed = results.filter((result) => !result.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
if (failed.length) {
  console.log("Failing checks:");
  for (const result of failed)
    console.log(`  - ${result.name}: ${result.detail}`);
  process.exit(1);
}
