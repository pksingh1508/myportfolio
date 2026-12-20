export type Spring = { velocity: number };

/**
 * Critically damped smoothing (Game Programming Gems 4, §1.10). `spring`
 * carries the rate of change between frames, so retiming or retargeting it
 * never produces a jolt, and any frame interval is stable.
 */
export function smoothDamp(
  current: number,
  target: number,
  spring: Spring,
  smoothTime: number,
  dt: number,
) {
  const omega = 2 / smoothTime;
  const k = omega * dt;
  const decay = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const change = current - target;
  const temp = (spring.velocity + omega * change) * dt;
  spring.velocity = (spring.velocity - omega * temp) * decay;
  return target + (change + temp) * decay;
}
