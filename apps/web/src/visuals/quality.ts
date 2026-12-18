// Frame timing windows and the one-way adaptive quality governor.
export type Tier = 0 | 1 | 2;
export type Quality = Tier | "auto";
const WINDOW_MS = 2000;
const WARMUP_MS = 4000;
const SLOW_MEDIAN_MS = 20;
const SLOW_WINDOWS = 3;
const COOLDOWN_MS = 60000;
const STEP_COOLDOWN_MS = 120000;
// Auto mode only steps down, and only when most frames are slow for several
// windows in a row; one slow tail (GC, a tab switch, shader compile) is not
// enough. A step-up would re-enter the cost that caused the step-down, so a
// session never climbs back. A change waits a minute after startup or a manual
// choice, and two minutes after an automatic step.
export class QualityController {
  stats = { tier: 2 as Tier, fps: 0, frameMsP95: 0, resolutionScale: 1 };
  private samples: number[] = [];
  private elapsed = 0;
  private slow = 0;
  private clock = 0;
  private settledAt = WARMUP_MS;
  private changedAt = 0;
  private cooldown = COOLDOWN_MS;
  reset() {
    this.samples = [];
    this.elapsed = 0;
    this.slow = 0;
    this.settledAt = this.clock + WARMUP_MS;
  }
  settle(tier: Tier, cooldown = COOLDOWN_MS) {
    this.stats.tier = tier;
    this.changedAt = this.clock;
    this.cooldown = cooldown;
    this.reset();
  }
  sample(ms: number, auto: boolean) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.samples.push(ms);
    this.elapsed += ms;
    this.clock += ms;
    if (this.elapsed < WINDOW_MS) return;
    const s = this.stats;
    s.fps = (1000 * this.samples.length) / this.elapsed;
    this.samples.sort((a, b) => a - b);
    const n = this.samples.length;
    s.frameMsP95 = this.samples[Math.ceil(n * 0.95) - 1];
    const median = this.samples[Math.ceil(n * 0.5) - 1];
    this.elapsed = 0;
    this.samples = [];
    if (!auto || this.clock < this.settledAt) {
      this.slow = 0;
      return;
    }
    this.slow = median > SLOW_MEDIAN_MS ? this.slow + 1 : 0;
    if (
      s.tier > 0 &&
      this.slow >= SLOW_WINDOWS &&
      this.clock - this.changedAt >= this.cooldown
    )
      this.settle((s.tier - 1) as Tier, STEP_COOLDOWN_MS);
  }
}
