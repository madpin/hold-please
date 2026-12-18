import { expect, test } from "bun:test";
import { FALLBACK_CAPABILITIES, fetchCapabilities } from "./config";

function respond(body: string, status = 200) {
  const reply = async () => new Response(body, { status });
  return reply as unknown as typeof fetch;
}

const on = { fire: true, layers: ["rain", "fire"], sceneVersions: [1, 2] };
const offline = (async () => {
  throw new TypeError("Failed to fetch");
}) as unknown as typeof fetch;
const fallback = { ...FALLBACK_CAPABILITIES, unreachable: true as const };

test("a well-formed response turns fire on", async () => {
  let path = "";
  const fetchImpl = (async (input: string) => {
    path = input;
    return new Response(JSON.stringify(on));
  }) as unknown as typeof fetch;
  expect(await fetchCapabilities(fetchImpl)).toEqual(on);
  expect(path).toBe("/api/config");
});

test("fire false passes through", async () => {
  const off = { fire: false, layers: ["rain"], sceneVersions: [1] };
  const result = await fetchCapabilities(respond(JSON.stringify(off)));
  expect(result).toEqual(off);
  expect(result.unreachable).toBeUndefined();
});

test.each([
  ["network error", offline],
  ["HTTP 500", respond(JSON.stringify(on), 500)],
  ["HTTP 404", respond("not found", 404)],
  ["invalid JSON", respond("{fire: true")],
  ["null body", respond("null")],
  ["wrong shape", respond(JSON.stringify({ fire: true }))],
  [
    'fire as the string "true"',
    respond(JSON.stringify({ ...on, fire: "true" })),
  ],
  ["layers not strings", respond(JSON.stringify({ ...on, layers: [1] }))],
  [
    "sceneVersions not integers",
    respond(JSON.stringify({ ...on, sceneVersions: ["2"] })),
  ],
])("%s falls back to fire off, unreachable", async (_, fetchImpl) => {
  expect(await fetchCapabilities(fetchImpl)).toEqual(fallback);
});

test("a timeout falls back to fire off and aborts the request", async () => {
  let aborted = false;
  function hang(_: string, init: RequestInit) {
    return new Promise<Response>(() => {
      init.signal?.addEventListener("abort", () => {
        aborted = true;
      });
    });
  }
  const result = await fetchCapabilities(hang as unknown as typeof fetch, 10);
  expect(result).toEqual(fallback);
  expect(aborted).toBe(true);
});

test("the fallback cannot be mutated through a result", async () => {
  const result = await fetchCapabilities(respond("{}"));
  result.layers.push("fire");
  expect(FALLBACK_CAPABILITIES.layers).toEqual(["rain"]);
});
