import type { StackData } from "../../lib/stack-data";

/*
 * Pure layout: what the visitor is looking at -> where every plate and block
 * rests. No Three.js here, so the rules can be read and tested on their own.
 */

export type StackState = {
  /** Layer to open, or null for the closed stack. */
  readonly openGroup: number | null;
  /**
   * Block being pointed at. It lifts but never opens a layer by itself: that
   * would move the stack out from under the pointer and end the hover.
   */
  readonly hovered: number | null;
  /** Block the visitor picked. */
  readonly selected: number | null;
  /** Traced project slug. Decides the arrangement; a hover still lifts a block. */
  readonly traced: string | null;
};

export const CLOSED: StackState = {
  openGroup: null,
  hovered: null,
  selected: null,
  traced: null,
};

/** How a block reads; the palette turns it into a gray. */
export type BlockTone = "base" | "unused" | "active" | "activeUnused" | "lit" | "dim";
export type PlateTone = "base" | "active" | "dim";

export type BlockPose = { x: number; lift: number; z: number; tone: BlockTone };
export type PlatePose = { y: number; tone: PlateTone };
export type StackLayout = {
  readonly plates: readonly PlatePose[];
  /** Relative to the block's own plate, so a block always rides its layer. */
  readonly blocks: readonly BlockPose[];
  /** Height the camera aims at; below center when blocks hang over the front. */
  readonly center: number;
  /** Half-size of the box the camera has to fit. */
  readonly bounds: { readonly x: number; readonly y: number; readonly z: number };
};

export const PLATE = { width: 3.7, height: 0.07, depth: 2.8, radius: 0.03 } as const;
export const BLOCK = { width: 0.98, height: 0.28, depth: 0.56, radius: 0.055 } as const;

const COLUMN = 1.08;
const ROW = 0.64;
/** Distance between neighbouring plates that are shut. */
export const GAP_SHUT = 0.46;
/** Clearance above the open layer, so the plate over it hides nothing. */
export const GAP_OPEN = 1.8;
/** Extra clearance per row beyond two: the back row is the first to be hidden. */
const GAP_PER_ROW = 0.3;
const GAP_BELOW_OPEN = 0.72;
const GAP_TRACED = 1.08;
const GAP_UNTRACED = 0.5;
/** A traced block slides this far past the front edge of its plate. */
const TRACE_REACH = 0.42;
/** How much lower the hanging blocks make the object look. */
const TRACE_DROP = 0.24;
const HOVER_LIFT = 0.14;
const SELECT_LIFT = 0.2;
const NUDGE = 0.05;

/** Blocks per row, back to front; the widest rows sit where they read best. */
const ROWS: Readonly<Record<number, readonly number[]>> = {
  4: [2, 2],
  5: [2, 3],
  6: [3, 3],
  10: [2, 3, 3, 2],
};

function rowsFor(count: number): readonly number[] {
  if (ROWS[count]) return ROWS[count];
  const rows = Array.from({ length: Math.floor(count / 3) }, () => 3);
  return count % 3 ? [count % 3, ...rows] : rows;
}

/** Resting slot of each block on its plate. Constant, so hit testing can use it. */
export function restingSlots(data: StackData) {
  return data.groups.flatMap((_, group) => {
    const rows = rowsFor(data.blocks.filter((block) => block.group === group).length);
    return rows.flatMap((columns, row) =>
      Array.from({ length: columns }, (__, column) => ({
        x: (column - (columns - 1) / 2) * COLUMN,
        z: (row - (rows.length - 1) / 2) * ROW,
        row,
      })),
    );
  });
}

export function layoutStack(data: StackData, state: StackState): StackLayout {
  const project = data.projects.find((item) => item.slug === state.traced);
  const raisedIndex = project ? null : (state.hovered ?? state.selected);
  const open = project ? null : state.openGroup;
  const lit = new Set(project?.blocks);
  const litGroups = new Set(project?.blocks.map((index) => data.blocks[index].group));

  const gaps = data.groups.slice(1).map((_, above) => {
    const below = above + 1;
    if (project) return litGroups.has(below) ? GAP_TRACED : GAP_UNTRACED;
    if (below === open) {
      const count = data.blocks.filter((block) => block.group === below).length;
      return GAP_OPEN + (rowsFor(count).length - 2) * GAP_PER_ROW;
    }
    return above === open ? GAP_BELOW_OPEN : GAP_SHUT;
  });
  const height = gaps.reduce((sum, gap) => sum + gap, 0);
  let y = height / 2;
  const plates = data.groups.map((_, group): PlatePose => {
    if (group > 0) y -= gaps[group - 1];
    return {
      y,
      tone: project ? "dim" : group === open ? "active" : "base",
    };
  });

  const slots = restingSlots(data);
  const blocks = data.blocks.map((block, index): BlockPose => {
    const slot = slots[index];
    if (project) {
      const lift = index === state.hovered ? HOVER_LIFT : 0;
      if (!lit.has(index)) return { x: slot.x, lift, z: slot.z, tone: "dim" };
      const row = project.blocks.filter((other) => data.blocks[other].group === block.group);
      return {
        x: (row.indexOf(index) - (row.length - 1) / 2) * COLUMN,
        lift,
        z: PLATE.depth / 2 + TRACE_REACH,
        tone: "lit",
      };
    }
    if (index === state.selected) return { ...slot, lift: SELECT_LIFT, tone: "lit" };
    const active = block.group === open;
    const tone: BlockTone = active
      ? block.used ? "active" : "activeUnused"
      : block.used ? "base" : "unused";
    if (index === state.hovered) return { ...slot, lift: HOVER_LIFT, tone };
    // Neighbours in the same row make room for the raised block.
    const raised =
      raisedIndex !== null && data.blocks[raisedIndex].group === block.group
        ? slots[raisedIndex]
        : null;
    const nudge = raised && raised.row === slot.row ? Math.sign(slot.x - raised.x) * NUDGE : 0;
    return { x: slot.x + nudge, lift: 0, z: slot.z, tone };
  });

  // Never tighter than a typical open layer, so most scroll steps do not zoom.
  const shut = GAP_SHUT * (data.groups.length - 1);
  const openHeight = shut + GAP_OPEN - GAP_SHUT + GAP_BELOW_OPEN - GAP_SHUT;
  return {
    plates,
    blocks,
    center: project ? -TRACE_DROP : 0,
    bounds: {
      x: PLATE.width / 2,
      y: Math.max(height, project || open !== null ? openHeight : shut) / 2 + BLOCK.height + (project ? TRACE_DROP : 0),
      z: PLATE.depth / 2,
    },
  };
}
