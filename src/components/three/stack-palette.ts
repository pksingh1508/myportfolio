import type { BlockTone, PlateTone } from "./stack-layout";

export type StackFinish = "graphite" | "porcelain";

type Palette = {
  readonly plate: Readonly<Record<PlateTone, number>>;
  readonly block: Readonly<Record<BlockTone, number>>;
  readonly label: Readonly<Record<BlockTone, number>>;
  /** Light from the front, and a low one from behind that sweeps the plates. */
  readonly key: number;
  readonly sweep: number;
  readonly environment: number;
  readonly metalness: number;
  /** Floor shadow, and the softer one under each block. */
  readonly shadow: number;
  readonly contact: number;
  /** Brightness left on a layer that is shut under the one above. */
  readonly shade: number;
};

/** sRGB gray (0-255) to the linear value Three.js shades with. */
const gray = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const grays = <K extends string>(values: Record<K, number>) =>
  Object.fromEntries(
    Object.entries<number>(values).map(([key, value]) => [key, gray(value)]),
  ) as Record<K, number>;

export const PALETTES: Readonly<Record<StackFinish, Palette>> = {
  graphite: {
    plate: grays({ base: 34, active: 44, dim: 28 }),
    block: grays({ base: 52, unused: 40, active: 92, activeUnused: 58, lit: 250, dim: 34 }),
    label: grays({ base: 200, unused: 164, active: 255, activeUnused: 196, lit: 10, dim: 116 }),
    key: 1.3,
    sweep: 2.6,
    environment: 0.6,
    metalness: 0.45,
    shadow: 0.55,
    contact: 0.6,
    shade: 0.5,
  },
  porcelain: {
    plate: grays({ base: 226, active: 232, dim: 232 }),
    block: grays({ base: 238, unused: 222, active: 255, activeUnused: 228, lit: 18, dim: 232 }),
    label: grays({ base: 64, unused: 104, active: 10, activeUnused: 84, lit: 255, dim: 150 }),
    key: 1.2,
    sweep: 0.5,
    environment: 0.5,
    metalness: 0,
    shadow: 0.2,
    contact: 0.2,
    shade: 0.84,
  },
};
