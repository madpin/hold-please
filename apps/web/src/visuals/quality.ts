// Frame timing windows and adaptive resolution tiers.
export type Tier = 0 | 1 | 2;
export type Quality = Tier | "auto";
export class QualityController {
  stats = { tier: 2 as Tier, fps: 0, frameMsP95: 0, resolutionScale: 1 };
  private samples: number[] = [];
  private elapsed = 0;
  private fast = 0;
  private idle = 0;
  reset() {
    this.samples = [];
    this.elapsed = 0;
    this.fast = 0;
    this.idle = 0;
  }
  sample(ms: number, auto: boolean) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    this.samples.push(ms);
    this.elapsed += ms;
    if (this.elapsed < 2000) return;
    const s = this.stats;
    s.fps = (1000 * this.samples.length) / this.elapsed;
    this.samples.sort((a, b) => a - b);
    s.frameMsP95 = this.samples[Math.ceil(this.samples.length * 0.95) - 1];
    // Tier 0 stops drawing, so 60 Hz timing can't earn an upgrade: retry tier 1
    // after a cooldown (a still-slow retry drops back within one window).
    let retry = false;
    if (auto && s.tier === 0) {
      this.idle += this.elapsed;
      if (this.idle >= 30000) {
        retry = true;
        this.idle = 0;
      }
    } else this.idle = 0;
    this.fast = s.frameMsP95 < 12 ? this.fast + this.elapsed : 0;
    if (auto && s.frameMsP95 > 22 && s.tier > 0) s.tier = (s.tier - 1) as Tier;
    if (auto && (retry || this.fast >= 10000)) {
      s.tier = Math.min(2, s.tier + 1) as Tier;
      this.fast = 0;
    }
    this.elapsed = 0;
    this.samples = [];
  }
}
