import { expect, test } from "bun:test";
import { presetPcmChecks } from "../../tools/fire-metrics";

const hearth = {
  "Median crest (1 s, dB)": "11.82 dB, below the 14 dB wood minimum",
  "Median crest (5 s, dB)": "13.06 dB, below the 14 dB wood minimum",
  "Amplitude distribution": "No detected peaks to fit",
  "Fano factor": "Zero detected counts have undefined dispersion",
  "Envelope cross-correlation (5 s)": "0.260 exceeds 0.2",
  "Detected vs scheduled wood onsets": "0 of 465 onsets detected",
};
const stove = {
  "Envelope cross-correlation (5 s)": "0.269 exceeds 0.2",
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
    ],
  ],
  ["fire/wood-stove", stove, ["Sanity", "Envelope autocorrelation"]],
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
