// Stream MP3 transient and crackle-band regression checks.
import { expect, test } from "bun:test";
import { MP3_CI_PRESETS, presetMp3Checks } from "../../tools/fire-metrics";

const missingDecoder = !Bun.which("ffmpeg");
for (const id of MP3_CI_PRESETS)
  test.skipIf(missingDecoder)(
    `${id} retains crackle at 128 kbps${missingDecoder ? " (ffmpeg decoder unavailable)" : ""}`,
    async () => {
      for (const row of await presetMp3Checks(id, 10))
        expect(
          row.pass,
          `${row.check}: ${row.value} (expected ${row.expected})`,
        ).toBe(true);
    },
    30_000,
  );
