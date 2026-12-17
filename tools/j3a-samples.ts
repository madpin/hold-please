// Render the J3a listening set and record signal levels and block timings.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PRESETS } from "../packages/scene/src/index";

const root = process.env.NAMELESS_PROJECT_OUT;
if (!root)
  throw new Error("Set NAMELESS_PROJECT_OUT to the project output directory");
const dir = join(root, "hold-please-audio", "J3a");
mkdirSync(dir, { recursive: true });
const notes = [
  "J3a — built and tested, unheard. Stereo PCM16, 20 s at 48 kHz. RMS and peak in dBFS; centroid is power-weighted. Presets retain their own seeds; sweeps use seed 1.",
];
function run(args: string[]) {
  const result = Bun.spawnSync([process.execPath, "run", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
function render(
  name: string,
  listen: string,
  source = "default",
  args: string[] = [],
) {
  const file = join(dir, `${name}.wav`);
  const stats = run(["render", source, "--sec", "20", "--out", file, ...args]);
  notes.push(`${stats.replace(`${dir}/`, "")} | ${listen}`);
}
const cues = [
  "Light leaf taps against diffuse rain",
  "Close impacts against the rain bed",
  "Higher-intensity patter and individual impacts",
  "Distant bed with sparse close impacts",
  "Dense rain and overlapping transients",
  "Drop spread across the stereo field",
  "Large canopy impacts and delayed drips",
  "Wet asphalt splash over the bed",
  "Balance of leaf taps and steady patter",
];
for (const [i, id] of Object.keys(PRESETS).entries()) render(id, cues[i], id);
render("default", "Balance of bed, patter and close drops");
for (const [key, labels, values, cue] of [
  [
    "intensity",
    ["low", "mid", "high"],
    [0.1, 0.5, 0.9],
    "Compare impact density and level",
  ],
  [
    "distance",
    ["near", "mid", "far"],
    [0, 0.4, 0.8],
    "Compare brightness and discrete impact share",
  ],
  ["closeness", ["low", "high"], [0.1, 0.9], "Compare discrete drop rate"],
  ["dropSize", ["small", "big"], [0.5, 2], "Compare impact size and dynamics"],
] as const) {
  for (const [i, label] of labels.entries()) {
    render(`${key.toLowerCase()}-${label}`, cue, "default", [
      "--set",
      `rain.${key}=${values[i]}`,
      ...(key === "distance" ? ["--set", "rain.closeness=0.8"] : []),
    ]);
  }
}
for (const [surface, cue] of [
  ["water", "Click and rising bubble pitch"],
  ["plants", "Leaf resonance and delayed drips"],
  ["asphalt", "Sharp onset and thin-film splash"],
]) {
  for (const i of [20, 50, 90])
    render(`solo-${surface}-i${i}`, cue, "default", [
      "--solo",
      surface,
      "--set",
      `rain.intensity=${i / 100}`,
    ]);
}
notes.push(
  `128-frame block throughput, Bun ${Bun.version}`,
  run(["bench"]),
  "§5.5 estimates 2–7% typical, 7–22% worst for the complete engine; mobile target <25%. Desktop elapsed time / native block duration.",
);
writeFileSync(join(dir, "README.txt"), `${notes.join("\n")}\n`);
