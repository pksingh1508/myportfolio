import { Euler, Matrix4, Quaternion, Vector3 } from "three";

/** Blocks in the object; every shape uses exactly this many. */
export const BLOCKS = 168;

/**
 * One shape: where each block sits, how it is turned and sized, and how
 * light it is (0 dark, 1 light). Units: 1 is half the height of the slot.
 */
export type CompanionShape = {
  readonly position: Float32Array;
  readonly rotation: Float32Array;
  readonly size: Float32Array;
  readonly tone: Float32Array;
};

type Block = {
  readonly at: Vector3;
  readonly turn?: Quaternion;
  readonly size: readonly [number, number, number];
  readonly tone?: number;
};

/** Width of the slot over its height, and the length of one pixel in units. */
export type SlotFit = { readonly aspect: number; readonly pixel: number };

const TAU = Math.PI * 2;
const Z = new Vector3(0, 0, 1);
const v = (x: number, y: number, z = 0) => new Vector3(x, y, z);
const about = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
const range = <T,>(count: number, make: (index: number, share: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index, index / count));

/** Turn whose z axis points along `out`. */
const facing = (out: Vector3) =>
  new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(out, v(0, 0), v(0, 1)));

/**
 * Blocks are matched between shapes from top to bottom, so a change of
 * shape sweeps through the object instead of crossing over itself.
 */
function pack(blocks: Block[]): CompanionShape {
  if (blocks.length !== BLOCKS) throw new Error(`A shape has ${blocks.length} blocks`);
  const sorted = [...blocks].sort((a, b) => b.at.y - a.at.y || a.at.x - b.at.x);
  const shape = {
    position: new Float32Array(BLOCKS * 3),
    rotation: new Float32Array(BLOCKS * 4),
    size: new Float32Array(BLOCKS * 3),
    tone: new Float32Array(BLOCKS),
  };
  sorted.forEach(({ at, turn = new Quaternion(), size, tone = 1 }, index) => {
    at.toArray(shape.position, index * 3);
    turn.toArray(shape.rotation, index * 4);
    shape.size.set(size, index * 3);
    shape.tone[index] = tone;
  });
  return shape;
}

const circle = (
  count: number,
  radius: number,
  size: Block["size"],
  { center = v(0, 0), tone = (_: number): number => 1 } = {},
): Block[] =>
  range(count, (index, share) => ({
    at: v(Math.cos(share * TAU) * radius, Math.sin(share * TAU) * radius).add(center),
    turn: about(Z, share * TAU),
    size,
    tone: tone(index),
  }));

/** Hero: a dial around the display, with a mark at every sixth tick. */
const dial = () =>
  pack([
    ...range(120, (index, share) => {
      const long = index % 6 === 0;
      const radius = long ? 0.93 : 0.955;
      return {
        at: v(Math.cos(share * TAU) * radius, Math.sin(share * TAU) * radius),
        turn: about(Z, share * TAU),
        size: [long ? 0.1 : 0.06, 0.014, 0.025] as const,
        tone: long ? 0 : 0.85,
      };
    }),
    ...circle(48, 0.8, [0.022, 0.022, 0.022], { tone: (index) => (index % 4 ? 0.8 : 0.1) }),
  ]);

/** Selected work: a film reel with five windows. */
const filmReel = () =>
  pack([
    ...circle(60, 0.93, [0.1, 0.092, 0.2]),
    ...range(5, (index) => {
      const angle = (index / 5) * TAU + Math.PI / 2;
      return circle(17, 0.245, [0.06, 0.082, 0.09], {
        center: v(Math.cos(angle) * 0.54, Math.sin(angle) * 0.54),
        tone: () => 0.8,
      });
    }).flat(),
    ...circle(16, 0.15, [0.06, 0.054, 0.24], { tone: () => 0.2 }),
    ...circle(7, 0.055, [0.05, 0.045, 0.16], { tone: () => 0.9 }),
  ]);

/** Skills: a pair of curly braces that holds The Keyboard. */
const braces = ({ aspect }: SlotFit) => {
  const reach = Math.max(0.62, aspect * 0.94);
  const rows = 42;
  // Top hook, stem, point, stem, bottom hook; sampled finely, then evenly.
  const curve = range(601, (index) => {
    const y = 0.82 - (index / 600) * 1.64;
    const hook = smooth((Math.abs(y) - 0.56) / 0.26);
    const point = smooth(1 - Math.abs(y) / 0.2);
    return v(-0.17 * hook * hook + 0.13 * point * point, y);
  });
  const at = [0];
  for (let i = 1; i < curve.length; i += 1) at.push(at[i - 1] + curve[i].distanceTo(curve[i - 1]));
  const length = at[at.length - 1];
  const step = length / rows;
  return pack(
    [-1, 1].flatMap((side) =>
      range(rows * 2, (index) => {
        const goal = (Math.floor(index / 2) + 0.5) * step;
        const near = Math.min(597, Math.max(3, at.findIndex((distance) => distance >= goal)));
        const slope = curve[near + 3].clone().sub(curve[near - 3]);
        const back = index % 2 === 1;
        return {
          at: v(side * (reach - 0.14 + curve[near].x), curve[near].y, back ? -0.07 : 0.05),
          turn: about(Z, Math.atan2(side * slope.x, -slope.y)),
          size: back ? ([0.05, step * 0.8, 0.05] as const) : ([0.055, step * 0.82, 0.075] as const),
          tone: back ? 0.08 : 0.42,
        };
      }),
    ),
  );
};

/** Blocks in each ring of the globe, from pole to pole. */
const PARALLELS = [6, 12, 17, 20, 22, 20, 17, 12, 6];

/** About: a globe of panels with one orbit. */
const globe = () => {
  const radius = 0.72;
  const tilt = new Quaternion().setFromEuler(new Euler(0.32, 0, 0.42));
  const panels = PARALLELS.flatMap((count, row) => {
    const latitude = Math.PI / 2 - ((row + 0.5) / PARALLELS.length) * Math.PI;
    const ring = Math.cos(latitude) * radius;
    return range(count, (index, share) => {
      const angle = share * TAU + row * 0.21;
      // A slow wave over the surface: a few raised, dark regions.
      const raised = Math.sin(angle * 2 + row * 0.9) + Math.cos(angle * 3 - row * 1.3) > 1.05;
      const out = v(Math.cos(angle) * ring, Math.sin(latitude) * radius, Math.sin(angle) * ring);
      return {
        at: out.clone().multiplyScalar(raised ? 1.025 : 1),
        turn: facing(out),
        size: [((TAU * ring) / count) * 0.88, 0.215, raised ? 0.11 : 0.07] as const,
        tone: raised ? 0.085 : 0.8,
      };
    });
  });
  const rest = BLOCKS - panels.length;
  return pack([
    ...panels,
    ...range(rest, (index, share) => ({
      at: v(Math.cos(share * TAU) * 1.02, 0, Math.sin(share * TAU) * 1.02).applyQuaternion(tilt),
      turn: tilt.clone().multiply(about(v(0, 1), -share * TAU)),
      size: [0.035, 0.035, index % 3 ? 0.11 : 0.05] as const,
      tone: index % 3 ? 0.6 : 0,
    })),
  ]);
};

/** Experience: a spiral staircase, climbed as the roles go by. */
const staircase = () => {
  const steps = 24;
  return pack(
    range(steps, (step, share) => {
      const angle = share * TAU * 1.5;
      const y = 0.88 - share * 1.84;
      const turn = about(v(0, 1), -angle);
      const place = (radius: number, height: number) =>
        v(Math.cos(angle) * radius, y + height, Math.sin(angle) * radius);
      return [
        ...range(4, (index) => ({
          at: place(0.2 + index * 0.125, 0),
          turn,
          size: [0.119, 0.032, 0.12 + index * 0.026] as const,
          tone: 0.92,
        })),
        { at: place(0.6, 0.12), turn, size: [0.018, 0.22, 0.018] as const, tone: 0.5 },
        { at: place(0.6, 0.24), turn, size: [0.045, 0.045, 0.19] as const, tone: 0 },
        { at: v(0, y), size: [0.11, 0.07, 0.11] as const, tone: 0.3 },
      ];
    }).flat(),
  );
};

/** Education: a graduation cap. */
const cap = () => {
  const side = 10;
  const pitch = 0.128;
  const corner = v(0.56, 0.3, 0.56);
  return pack([
    ...range(side * side, (index) => ({
      at: v(((index % side) - 4.5) * pitch, 0.3, (Math.floor(index / side) - 4.5) * pitch),
      size: [0.125, 0.065, 0.125] as const,
      tone: 0.92,
    })),
    ...range(44, (index) => {
      const row = Math.floor(index / 22);
      const angle = ((index % 22) / 22) * TAU;
      return {
        at: v(Math.cos(angle) * 0.4, 0.12 - row * 0.19, Math.sin(angle) * 0.4),
        turn: about(v(0, 1), -angle),
        size: [0.06, 0.17, 0.105] as const,
        tone: 0.65,
      };
    }),
    { at: v(0, 0.36, 0), size: [0.1, 0.05, 0.1] as const, tone: 0 },
    ...range(12, (index) => ({
      at: v(0, 0.36, 0).lerp(corner.clone().setY(0.35), (index + 1) / 12),
      turn: about(v(0, 1), Math.PI / 4),
      size: [0.03, 0.03, 0.062] as const,
      tone: 0,
    })),
    ...range(11, (index) => ({
      at: corner.clone().add(v(0.03, -0.02 - index * 0.062, 0.03)),
      size: index > 6 ? ([0.11, 0.06, 0.11] as const) : ([0.03, 0.056, 0.03] as const),
      tone: 0,
    })),
  ]);
};

/** Contact: a speech bubble around the closing words. */
const bubble = ({ aspect, pixel }: SlotFit) => {
  const tail = Math.min(46 * pixel, 0.16);
  const right = aspect;
  const top = 1;
  const bottom = -1 + tail;
  const radius = Math.min(48 * pixel, right / 2);
  const foot = -right * 0.62;
  const corners: Vector3[] = [];
  const arc = (x: number, y: number, from: number) => {
    for (let i = 0; i <= 8; i += 1) {
      const angle = from - (i / 8) * (Math.PI / 2);
      corners.push(v(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius));
    }
  };
  arc(right - radius, top - radius, Math.PI / 2);
  arc(right - radius, bottom + radius, 0);
  corners.push(v(foot + tail * 1.5, bottom), v(foot, -1), v(foot, bottom));
  arc(-right + radius, bottom + radius, -Math.PI / 2);
  arc(-right + radius, top - radius, Math.PI);
  corners.push(corners[0].clone());
  const lengths = corners.slice(1).map((point, index) => point.distanceTo(corners[index]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const gap = total / BLOCKS;
  let edge = 0;
  let before = 0;
  return pack(
    range(BLOCKS, (index) => {
      const goal = (index + 0.5) * gap;
      while (before + lengths[edge] < goal) before += lengths[edge++];
      const from = corners[edge];
      const to = corners[edge + 1];
      const strong = index % 6 === 0;
      const thick = Math.max(2 * pixel, gap * 0.16);
      return {
        at: from.clone().lerp(to, (goal - before) / lengths[edge]),
        turn: about(Z, Math.atan2(to.y - from.y, to.x - from.x)),
        size: [gap * (strong ? 0.34 : 0.62), thick * (strong ? 1.5 : 1), thick * 2] as const,
        tone: strong ? 0.42 : 0.17,
      };
    }),
  );
};

const LETTERS = [
  ["1111.", "1...1", "1...1", "1111.", "1....", "1....", "1...."],
  ["1...1", "1..1.", "1.1..", "11...", "1.1..", "1..1.", "1...1"],
];

/** Footer: the monogram from the header, inside a small orbit. */
const monogram = () => {
  const cell = 0.2;
  const letters = LETTERS.flatMap((rows, letter) =>
    rows.flatMap((row, y) =>
      Array.from(row).flatMap((mark, x) =>
        mark === "1"
          ? range(4, (index) => ({
              at: v(
                (x - 5.1 + letter * 6.2) * cell + (index % 2 ? cell / 4 : -cell / 4),
                (3 - y) * cell + (index > 1 ? cell / 4 : -cell / 4),
              ),
              size: [cell * 0.49, cell * 0.49, 0.3] as const,
              tone: 0.04,
            }))
          : [],
      ),
    ),
  );
  const rest = BLOCKS - letters.length;
  const tilt = new Quaternion().setFromEuler(new Euler(0.42, 0, -0.16));
  return pack([
    ...letters,
    ...range(rest, (index, share) => ({
      at: v(Math.cos(share * TAU) * 1.42, 0, Math.sin(share * TAU) * 1.42).applyQuaternion(tilt),
      turn: tilt.clone().multiply(about(v(0, 1), -share * TAU)),
      size: [0.035, 0.035, index % 4 ? 0.1 : 0.05] as const,
      tone: index % 4 ? 0.7 : 0.1,
    })),
  ]);
};

export const SHAPES = { dial, filmReel, braces, globe, staircase, cap, bubble, monogram } satisfies Record<
  string,
  (fit: SlotFit) => CompanionShape
>;
