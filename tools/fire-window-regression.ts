// Compare standalone rain and fire captures with a same-browser baseline.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [baseline, url] = Bun.argv.slice(2);
if (!baseline) throw Error("Run with a baseline directory from origin/main");
const out = mkdtempSync(join(tmpdir(), "fire-window-regression-"));

try {
  for (const [file, args] of [
    ["rain-101-t3-tier2.png", ["--rain", "--preset", "window-storm"]],
    [
      "fire-wood-hearth-101-t3-b0.6-tier2-1280x720.png",
      ["--gpu", "--w", "1280", "--h", "720", "--burn", "0.6"],
    ],
  ] as const) {
    const expected = await Bun.file(resolve(baseline, file)).bytes();
    const browser = Bun.spawn(
      [
        process.execPath,
        "tools/fire-shots.ts",
        "--out",
        out,
        ...(url ? ["--url", url] : []),
        ...args,
      ],
      { stdout: "inherit", stderr: "inherit" },
    );
    if (await browser.exited) throw Error(`Capture failed for ${file}`);
    const actual = await Bun.file(join(out, file)).bytes();
    if (!Buffer.from(actual).equals(expected))
      throw Error(`Capture changed for ${file}`);
    console.log(`Byte-identical: ${file}`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
