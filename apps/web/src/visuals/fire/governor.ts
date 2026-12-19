// One-way fire quality steps and frame timing windows.
import type { Tier } from "../quality";

export enum FireStep {
  Full,
  Scale,
  Particles,
  Lighting,
  Atmosphere,
  FlameDetail,
  Capped,
  Off,
}

export const FIRE_FRAME_BUDGET_MS = 25;
const WINDOW_MS = 1000;
const WARMUP_MS = 4000;

export function initialFireTier(width: number): Tier {
  return width > 0 && width <= 600 ? 1 : 2;
}

export class FireGovernor {
  readonly stats = {
    tier: 2 as Tier,
    step: FireStep.Full,
    resolutionScale: 1,
    fps: 0,
    frameMsP95: 0,
  };
  private samples: number[] = [];
  private elapsed = 0;
  private late = 0;
  private warmup = WARMUP_MS;
  private slow = 0;
  private initial: Tier = 2;

  reset() {
    this.samples.length = 0;
    this.elapsed = 0;
    this.late = 0;
    this.warmup = WARMUP_MS;
    this.slow = 0;
  }

  settle(tier: Tier) {
    this.initial = tier;
    this.stats.step = FireStep.Full;
    this.stats.tier = tier;
    this.stats.resolutionScale = tier === 2 ? 1 : tier === 1 ? 0.5 : 0;
    this.reset();
  }

  sample(ms: number, auto: boolean, callbackGap = ms) {
    if (!Number.isFinite(ms) || ms <= 0 || !this.stats.tier) return;
    this.warmup = Math.max(0, this.warmup - ms);
    this.samples.push(ms);
    // Exclude refreshes deliberately skipped by the 30 fps cap from overload detection.
    const budget =
      this.stats.step === FireStep.Capped
        ? 1000 / 30 + 1
        : FIRE_FRAME_BUDGET_MS;
    if (callbackGap > budget) this.late++;
    this.elapsed += ms;
    if (this.elapsed < WINDOW_MS) return;
    this.samples.sort((a, b) => a - b);
    const s = this.stats;
    s.fps = (1000 * this.samples.length) / this.elapsed;
    s.frameMsP95 = this.samples[Math.ceil(this.samples.length * 0.95) - 1];
    const overloaded =
      this.late > this.samples.length - Math.ceil(this.samples.length * 0.95);
    this.samples.length = 0;
    this.elapsed = 0;
    this.late = 0;
    this.slow = auto && !this.warmup && overloaded ? this.slow + 1 : 0;
    if (this.slow < 3) return;
    this.slow = 0;
    s.step++;
    if (s.step === FireStep.Scale)
      s.resolutionScale = this.initial === 1 ? 0.375 : 0.5;
    if (s.step === FireStep.FlameDetail) s.tier = 1;
    if (s.step === FireStep.Off) {
      s.tier = 0;
      s.resolutionScale = 0;
    }
  }
}
