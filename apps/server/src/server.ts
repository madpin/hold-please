// Bun server entry point.

import { join } from "node:path";
import { createApp } from "./app";
import { configWarnings, parseConfig, prepareDataDir } from "./config";
import { openDatabase } from "./database";
import { logError, serverError } from "./security";
import { createShutdown } from "./shutdown";

// Config messages name the variable and never echo its value, so they are safe to log.
function startupConfig() {
  try {
    return parseConfig(process.env);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "config_error",
        message: error instanceof Error ? error.message : "invalid",
      }),
    );
    process.exit(1);
  }
}

try {
  const config = startupConfig();
  for (const warning of configWarnings(config)) console.warn(warning);
  await prepareDataDir(config.dataDir);

  const publicRoot = join(import.meta.dir, "public");
  const webRoot = (await Bun.file(join(publicRoot, "index.html")).exists())
    ? publicRoot
    : join(import.meta.dir, "../../web/dist");
  const db = openDatabase(join(config.dataDir, "hold-please.db"));
  const app = createApp({ ...config, webRoot, db });
  const server = Bun.serve({
    hostname: "0.0.0.0",
    port: config.port,
    // Bun's default is 128 MB; the largest route accepts 16 KB.
    maxRequestBodySize: 32 * 1024,
    idleTimeout: 255,
    error: (cause) => serverError(config.publicUrl, cause),
    fetch: (request, server) => {
      // A completion can use three format probes and one repair.
      if (
        request.method === "POST" &&
        new URL(request.url).pathname === "/api/nl"
      )
        server.timeout(request, 190);
      return app.fetch(request, {
        socketAddress: server.requestIP(request)?.address,
      });
    },
  });
  const shutdown = createShutdown(
    () => server.stop(false),
    () => app.stopTimers(),
    () => {
      const mode = db
        .query<{ journal_mode: string }, []>("PRAGMA journal_mode")
        .get();
      if (mode?.journal_mode === "wal")
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      db.close();
    },
  );
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  console.info(`hold-please listening on port ${config.port}`);
} catch (error) {
  logError(error);
  process.exitCode = 1;
}
