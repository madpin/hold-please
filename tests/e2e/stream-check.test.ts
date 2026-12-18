import { expect, test } from "bun:test";
import {
  assertStreamStayedOpen,
  readStream,
  type StreamInfo,
} from "./stream-check";

const info = (extra: Partial<StreamInfo> = {}): StreamInfo => ({
  status: 200,
  contentType: "audio/mpeg",
  bytes: 100_000,
  steadyPerSec: 16_000,
  endedEarly: false,
  ...extra,
});

function serve(handler: (request: Request) => Response | Promise<Response>) {
  return Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handler });
}

test("a stream that stayed open passes, an early end or a read error fails", () => {
  expect(() => assertStreamStayedOpen(info(), 5000)).not.toThrow();
  expect(() =>
    assertStreamStayedOpen(info({ endedEarly: true }), 5000),
  ).toThrow(/ended early/);
  expect(() => assertStreamStayedOpen(info({ error: "reset" }), 5000)).toThrow(
    /read failed: reset/,
  );
});

test("a server that never sends headers fails at the headers deadline", async () => {
  const server = serve(() => new Promise<Response>(() => undefined));
  try {
    const started = performance.now();
    await expect(
      readStream(`http://127.0.0.1:${server.port}/`, 3000, 200),
    ).rejects.toThrow(/no response headers/);
    expect(performance.now() - started).toBeLessThan(2000);
  } finally {
    await server.stop(true);
  }
});

test("a stream that closes before the window is reported as ended early", async () => {
  const server = serve(() => new Response(new Uint8Array(500)));
  try {
    const result = await readStream(`http://127.0.0.1:${server.port}/`, 1500);
    expect(result.endedEarly).toBe(true);
    expect(result.bytes).toBe(500);
  } finally {
    await server.stop(true);
  }
});

test("a stream that stays open to the end of the window is not ended early", async () => {
  const server = serve(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(500));
          },
        }),
      ),
  );
  try {
    const result = await readStream(`http://127.0.0.1:${server.port}/`, 400);
    expect(result.endedEarly).toBe(false);
    expect(result.error).toBeUndefined();
    expect(result.bytes).toBe(500);
  } finally {
    await server.stop(true);
  }
});
