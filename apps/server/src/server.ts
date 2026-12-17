// Bun server entry point.

import { join } from "node:path";
import { createApp } from "./app";
import { parseConfig, prepareDataDir } from "./config";

try {
  const config = parseConfig(process.env);
  await prepareDataDir(config.dataDir);

  const publicRoot = join(import.meta.dir, "public");
  const webRoot = (await Bun.file(join(publicRoot, "index.html")).exists())
    ? publicRoot
    : join(import.meta.dir, "../../web/dist");
  const app = createApp(webRoot);
  Bun.serve({ hostname: "0.0.0.0", port: config.port, fetch: app.fetch });
  console.info(`hold-please listening on port ${config.port}`);
} catch (error) {
  console.error(
    `Server startup failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exitCode = 1;
}
