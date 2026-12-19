// Stress inputs for the mixed fireplace frame capture.
export const sampleRate = 30;
export const duration = 60;
export const scenarios = ["fire", "lightning", "combined"] as const;

export function stressInput(step: number) {
  const time = step / sampleRate;
  // Alternate packed bursts and staggered attacks to expose opposing transitions.
  const beat = step % 30;
  const burst =
    step % 60 < 30
      ? beat < 5
      : beat < 4 || (beat >= 10 && beat < 14) || (beat >= 20 && beat < 24);
  const fire = burst
    ? {
        kind: step % 2 ? ("pop" as const) : ("flare" as const),
        frame: step * 1600,
        x: (step % 3) / 2 - 0.5,
        amp: 1,
      }
    : undefined;
  return { time, fire, lightning: step % 5 === 0 || step % 11 === 0 };
}
