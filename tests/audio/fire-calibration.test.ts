import { expect, test } from "bun:test";
import { presetPcmChecks } from "../../tools/fire-metrics";

const hearth = {
  "Median crest (1 s, dB)": "11.47 dB, below the 14 dB wood minimum",
  "Fano factor": "0.891 is below 1.2",
  "Envelope cross-correlation (5 s)": "0.238 exceeds 0.2",
};
const stove = {
  "Envelope cross-correlation (5 s)": "0.256 exceeds 0.2",
};

for (const [id, parked, passing] of [
  [
    "fire/wood-hearth",
    hearth,
    [
      "Sanity",
      "30–400 Hz tilt (dB/oct)",
      "Envelope autocorrelation",
      "Lapping depth (dB)",
      "Median crest (5 s, dB)",
      "Amplitude distribution",
      "Detected vs audible scheduled wood onsets",
    ],
  ],
  [
    "fire/wood-stove",
    stove,
    [
      "Sanity",
      "Envelope autocorrelation",
      "Detected vs audible scheduled wood onsets",
    ],
  ],
] as const) {
  test(`${id} retains its scored PCM checks`, () => {
    const rows = presetPcmChecks(id, 60);
    expect(
      rows
        .filter((r) => r.pass === false)
        .map((r) => r.check)
        .sort(),
    ).toEqual(Object.keys(parked).sort());
    for (const check of passing)
      expect(rows.find((r) => r.check === check)?.pass).toBe(true);
  }, 15000);
}

for (const id of ["fire/campfire", "fire/fire-pit"] as const) {
  test(`${id} crackle remains detectable over outdoor foley`, () => {
    const rows = presetPcmChecks(id, 60);
    expect(
      rows.find(
        (row) => row.check === "Detected vs audible scheduled wood onsets",
      )?.pass,
    ).toBe(true);
  }, 15000);
}
