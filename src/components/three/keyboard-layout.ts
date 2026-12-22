import type { StackData } from "../../lib/stack-data";

/*
 * Pure layout: what the visitor is looking at -> where every key rests, how it
 * reads, and what the small screen says. No Three.js here, so the rules can be
 * read and tested on their own.
 */

export type KeyboardState = {
  /** Skill group whose row is up, or null for the keyboard at rest. */
  readonly openGroup: number | null;
  /** Key being pointed at. */
  readonly hovered: number | null;
  /** Key the visitor picked. */
  readonly selected: number | null;
  /** Traced project slug. Outranks the rest; a hover still lifts a key. */
  readonly traced: string | null;
};

export const CLOSED: KeyboardState = {
  openGroup: null,
  hovered: null,
  selected: null,
  traced: null,
};

/**
 * How a key reads; the palette turns it into grays. "on" is the inverted look.
 * "mate" shares its row with a picked key.
 */
export type KeyTone = "base" | "unused" | "on" | "onUnused" | "mate" | "dim";
export type KeyPose = { readonly lift: number; readonly tone: KeyTone };
export type KeySlot = { readonly x: number; readonly z: number; readonly width: number };
export type ScreenText = { readonly main: string; readonly side: string };
export type KeyboardLayout = {
  readonly keys: readonly KeyPose[];
  readonly screen: ScreenText;
  /** Groups marked on the screen's meter. */
  readonly marks: readonly boolean[];
};

const PITCH = 0.88;
/** Space between two keys. */
export const KEY_GAP = 0.07;
export const KEY = { height: 0.42, depth: PITCH - KEY_GAP } as const;
/** The opening the keys sit in. */
export const WELL_WIDTH = 6.9;
/** Solid strip behind the keys that carries the screen and the knob. */
export const STRIP = 1.04;
export const MARGIN = 0.2;
/** A group with more keys than this takes two rows. */
const LONGEST_ROW = 6;

const LIFT_ON = 0.17;
const LIFT_HOVER = 0.1;
const LIFT_PICKED = 0.36;

/** Keys per row. Each group starts a row, in the order of the list. */
function rowsOf(data: StackData) {
  return data.groups.flatMap((_, group) => {
    const count = data.blocks.filter((block) => block.group === group).length;
    const rows = Math.ceil(count / LONGEST_ROW);
    return Array.from({ length: rows }, (__, row) =>
      Math.floor(count / rows) + (row < count % rows ? 1 : 0),
    );
  });
}

export function keyboardSize(data: StackData) {
  const wellDepth = rowsOf(data).length * PITCH + KEY_GAP;
  return {
    wellDepth,
    width: WELL_WIDTH + MARGIN * 2,
    depth: wellDepth + STRIP + MARGIN,
    /** The strip makes the well sit in front of the middle. */
    wellZ: (STRIP - MARGIN) / 2,
  };
}

/** Center and width of each key. Rows are equally wide, so keys are not. */
export function keySlots(data: StackData): KeySlot[] {
  const { wellDepth, wellZ } = keyboardSize(data);
  const inner = WELL_WIDTH - KEY_GAP;
  return rowsOf(data).flatMap((count, row) =>
    Array.from({ length: count }, (_, column) => ({
      x: ((column + 0.5) / count - 0.5) * inner,
      z: wellZ - wellDepth / 2 + KEY_GAP / 2 + (row + 0.5) * PITCH,
      width: inner / count - KEY_GAP,
    })),
  );
}

export function layoutKeyboard(data: StackData, state: KeyboardState): KeyboardLayout {
  const project = data.projects.find((item) => item.slug === state.traced);
  const raised = (index: number) => (index === state.hovered ? LIFT_HOVER : 0);

  if (project) {
    const on = new Set(project.blocks);
    return {
      keys: data.blocks.map((_, index) => ({
        lift: (on.has(index) ? LIFT_PICKED : 0) + raised(index),
        tone: on.has(index) ? "on" : "dim",
      })),
      screen: {
        main: project.title,
        side: `${on.size} of ${on.size + project.rest.length}`,
      },
      marks: data.groups.map((_, group) =>
        project.blocks.some((index) => data.blocks[index].group === group),
      ),
    };
  }

  const pickedGroup = state.selected === null ? null : data.blocks[state.selected].group;
  const named = state.hovered ?? state.selected;
  const group = named === null ? state.openGroup : data.blocks[named].group;
  const position = (index: number) => `${index + 1} / ${data.groups.length}`;
  return {
    keys: data.blocks.map((block, index) => {
      if (index === state.selected) return { lift: LIFT_PICKED + raised(index), tone: "on" };
      if (block.group !== state.openGroup) {
        return { lift: raised(index), tone: block.used ? "base" : "unused" };
      }
      return {
        lift: LIFT_ON + raised(index),
        tone: block.group === pickedGroup ? "mate" : block.used ? "on" : "onUnused",
      };
    }),
    screen:
      named !== null
        ? { main: data.blocks[named].name, side: position(data.blocks[named].group) }
        : state.openGroup !== null
          ? { main: data.groups[state.openGroup].label, side: position(state.openGroup) }
          : { main: `${data.blocks.length} skills`, side: `${data.groups.length} groups` },
    marks: data.groups.map((_, index) => index === group),
  };
}
