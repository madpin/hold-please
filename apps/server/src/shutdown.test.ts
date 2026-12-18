// Shutdown ordering and live MP3 drain.
import { expect, jest, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createShutdown, SHUTDOWN_MS } from "./shutdown";

test("shutdown closes streams before waiting and closes SQLite after drain", async () => {
  const events: string[] = [];
  const drain = Promise.withResolvers<void>();
  const shutdown = createShutdown(
    () => {
      events.push("stop");
      return drain.promise;
    },
    () => events.push("streams"),
    () => events.push("database"),
    (code) => events.push(`exit ${code}`),
  );
  const pending = shutdown();
  expect(events).toEqual(["stop", "streams"]);
  await shutdown();
  expect(events.at(-1)).toBe("exit 1");
  drain.resolve();
  await pending;
  expect(events.slice(-2)).toEqual(["database", "exit 0"]);
});

test("the hard deadline forces exit while a request is stalled", async () => {
  jest.useFakeTimers();
  const drain = Promise.withResolvers<void>();
  try {
    const exit = mock((_code: number) => {});
    const pending = createShutdown(
      () => drain.promise,
      () => {},
      () => {},
      exit,
    )();
    jest.advanceTimersByTime(SHUTDOWN_MS - 1);
    expect(exit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(1);
    drain.resolve();
    await pending;
  } finally {
    jest.useRealTimers();
  }
});

let port: number | undefined;
if (process.platform !== "win32") {
  try {
    const probe = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response(),
    });
    port = probe.port;
    await probe.stop();
  } catch (e) {
    if (process.env.CI) throw e;
  }
}

test.skipIf(!port)(
  "SIGTERM drains an MP3 response and stops listening",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "hp-shutdown-"));
    const origin = `http://localhost:${port}`;
    const child = Bun.spawn(
      [process.execPath, join(import.meta.dir, "server.ts")],
      {
        env: {
          ...process.env,
          PORT: String(port),
          PUBLIC_URL: origin,
          DATA_DIR: dir,
          SECRET: Buffer.alloc(32, 1).toString("base64"),
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    try {
      const startup = AbortSignal.timeout(5000);
      while (true) {
        try {
          if ((await fetch(`${origin}/healthz`, { signal: startup })).ok) break;
        } catch {}
        startup.throwIfAborted();
        if (child.exitCode !== null)
          throw new Error("Server exited during startup");
        await Bun.sleep(25);
      }
      const saved = await fetch(`${origin}/api/scenes`, {
        method: "POST",
        headers: { "X-HP": "1", Origin: origin },
        body: JSON.stringify({ scene: { seed: 1 } }),
      });
      expect(saved.status).toBe(201);
      const { id } = (await saved.json()) as { id: string };
      const stream = await fetch(`${origin}/stream/${id}`, {
        signal: AbortSignal.timeout(SHUTDOWN_MS),
      });
      expect(stream.status).toBe(200);
      if (!stream.body) throw new Error("Missing stream body");
      const reader = stream.body.getReader();
      expect((await reader.read()).value?.length).toBeGreaterThan(0);
      const start = performance.now();
      child.kill("SIGTERM");
      while (!(await reader.read()).done) {}
      expect(await child.exited).toBe(0);
      expect(performance.now() - start).toBeLessThan(SHUTDOWN_MS);
      expect(
        (await child.stdout.text())
          .split("\n")
          .filter((line) => line === '{"event":"shutdown"}'),
      ).toHaveLength(1);
      await expect(
        fetch(`${origin}/healthz`, { keepalive: false }),
      ).rejects.toThrow();
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
      await child.exited;
      await rm(dir, { recursive: true, force: true });
    }
  },
  16000,
);
