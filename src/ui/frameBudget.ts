/** Most sim steps one rendered frame may run: a slow frame then stretches dt instead of running
 *  more steps, which would make the next frame slower still (the lag spiral). */
export const MAX_STEPS_PER_FRAME = 2;

/** How many sim steps to run this frame and their dt. Aims for ~60 Hz steps, capped at MAX_STEPS_PER_FRAME. */
export function stepPlan(frameDt: number, timeScale: number): { steps: number; dt: number } {
  const steps = timeScale === 1 ? Math.min(MAX_STEPS_PER_FRAME, Math.max(1, Math.round(frameDt * 60))) : 4;
  return { steps, dt: Math.min(0.2, (frameDt * timeScale) / steps) };
}

/**
 * Lowers the render resolution when frames are persistently slow (fill rate is the usual bottleneck). Judged over 2 s
 * windows so a single GC pause or save does not trigger it, and in one jump to about the right size, because every
 * change stalls a moment. Never raises again within a life, except when the first cut did not help: then it gives the
 * pixels back and stays there, as something else is slow.
 */
export class AdaptiveResolution {
  static readonly WINDOW_S = 2;
  static readonly SLOW_MS = 22; // window average above this (~<45 fps) counts as slow
  static readonly AIM_MS = 17;
  /** after a change: its own stall is not counted */
  static readonly SETTLE_S = 0.5;
  /** a change has to go at least this far down */
  static readonly WORTH = 0.88;
  private acc = 0;
  private frames = 0;
  private settle = 0;
  private before: { ms: number; ratio: number; first: boolean } | null = null;
  private done = false;

  constructor(public ratio: number, private readonly min = 0.5) {}

  /** Feed one frame's dt in seconds; returns the new pixel ratio when it changed, else null. */
  frame(dtS: number): number | null {
    if (this.done) return null;
    if (this.settle > 0) {
      this.settle -= dtS;
      return null;
    }
    this.acc += dtS;
    this.frames++;
    if (this.acc < AdaptiveResolution.WINDOW_S) return null;
    const ms = (this.acc / this.frames) * 1000;
    this.acc = 0;
    this.frames = 0;
    if (this.before && ms > this.before.ms * 0.93) {
      this.done = true;
      return this.before.first ? this.set(this.before.ratio) : null;
    }
    if (ms <= AdaptiveResolution.SLOW_MS) return null;
    const next = Math.max(this.min, this.ratio * Math.max(0.5, Math.sqrt(AdaptiveResolution.AIM_MS / ms)));
    if (next > this.ratio * AdaptiveResolution.WORTH) return null; // not worth its stall
    this.before = { ms, ratio: this.ratio, first: !this.before };
    return this.set(next);
  }

  private set(ratio: number): number {
    this.settle = AdaptiveResolution.SETTLE_S;
    return (this.ratio = ratio);
  }
}
