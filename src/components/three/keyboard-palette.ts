import type { KeyTone } from "./keyboard-layout";

export type KeyboardFinish = "graphite" | "porcelain";

type Palette = {
  readonly key: Readonly<Record<KeyTone, number>>;
  readonly legend: Readonly<Record<KeyTone, number>>;
  /** Light the legend gives off by itself, as if lit from below. */
  readonly shine: Readonly<Record<KeyTone, number>>;
  /** Light that spills onto the plate around a key. */
  readonly spill: Readonly<Record<KeyTone, number>>;
  readonly frame: number;
  readonly base: number;
  readonly plate: number;
  readonly switch: number;
  readonly stem: number;
  readonly knob: number;
  readonly pointer: number;
  readonly metalness: number;
  /** Main light, which casts the shadows, and a low one from behind. */
  readonly keyLight: number;
  readonly rimLight: number;
  readonly environment: number;
  readonly shadow: number;
};

/** sRGB gray (0-255) to the linear value Three.js shades with. */
export const gray = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const grays = <K extends string>(values: Record<K, number>) =>
  Object.fromEntries(
    Object.entries<number>(values).map(([key, value]) => [key, gray(value)]),
  ) as Record<K, number>;

const NONE = { base: 0, unused: 0, on: 0, onUnused: 0, mate: 0, dim: 0 };

export const PALETTES: Readonly<Record<KeyboardFinish, Palette>> = {
  graphite: {
    key: grays({ base: 44, unused: 34, on: 244, onUnused: 150, mate: 92, dim: 30 }),
    legend: grays({ base: 225, unused: 170, on: 8, onUnused: 12, mate: 245, dim: 110 }),
    shine: { base: 0.36, unused: 0.12, on: 0, onUnused: 0, mate: 0.4, dim: 0.04 },
    spill: { base: 0, unused: 0, on: 0.85, onUnused: 0.35, mate: 0.14, dim: 0 },
    frame: gray(62),
    base: gray(40),
    plate: gray(20),
    switch: gray(48),
    stem: gray(190),
    knob: gray(120),
    pointer: gray(250),
    metalness: 0.7,
    keyLight: 1.7,
    rimLight: 2.4,
    environment: 0.62,
    shadow: 0.55,
  },
  porcelain: {
    key: grays({ base: 226, unused: 202, on: 22, onUnused: 78, mate: 138, dim: 212 }),
    legend: grays({ base: 18, unused: 84, on: 255, onUnused: 235, mate: 255, dim: 150 }),
    shine: { ...NONE, on: 0.35, onUnused: 0.2 },
    spill: NONE,
    frame: gray(206),
    base: gray(176),
    plate: gray(58),
    switch: gray(38),
    stem: gray(235),
    knob: gray(205),
    pointer: gray(14),
    metalness: 0.55,
    keyLight: 1.75,
    rimLight: 0.35,
    environment: 0.5,
    shadow: 0.26,
  },
};
