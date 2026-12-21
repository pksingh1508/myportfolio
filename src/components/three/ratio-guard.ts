const PIXEL_RATIO = 2;
/** Slow frames lower the pixel ratio one step at a time. */
const RATIO_STEP = 0.75;
const SLOW_FRAME_MS = 22;
const SAMPLE_FRAMES = 40;
/** A step has to win at least this much, or the drawing was not the cause. */
const WORTHWHILE = 0.9;

/**
 * Fewer pixels when frames are slow. A step that does not help is undone for
 * good: a phone in low-power mode runs at 30 frames a second whatever is
 * drawn, and would only get a blurry picture.
 */
export function createRatioGuard(set: (ratio: number) => void) {
  let limit = PIXEL_RATIO;
  /** What the last step down has to beat, while it is on trial. */
  let trial: { ms: number; ratio: number } | null = null;
  let settled = false;
  let samples: number[] = [];
  const apply = () => set(Math.min(window.devicePixelRatio, limit));

  return {
    apply,
    /** Time between two frames in a row, in milliseconds. */
    sample(elapsed: number) {
      if (settled) return;
      samples.push(elapsed);
      if (samples.length < SAMPLE_FRAMES) return;
      const median = samples.sort((a, b) => a - b)[SAMPLE_FRAMES / 2];
      samples = [];
      const current = Math.min(window.devicePixelRatio, limit);
      if (trial && median > trial.ms * WORTHWHILE) {
        limit = trial.ratio;
        settled = true;
      } else if (median > SLOW_FRAME_MS && current > 1) {
        trial = { ms: median, ratio: current };
        limit = Math.max(1, current * RATIO_STEP);
      } else {
        trial = null;
        return;
      }
      apply();
    },
  };
}
