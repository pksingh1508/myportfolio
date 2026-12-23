import { CanvasTexture, SRGBColorSpace } from "three";
import type { StackData } from "../../lib/stack-data";
import { keyboardSize, keySlots, KEY, WELL_WIDTH, type ScreenText } from "./keyboard-layout";

const WEIGHT = 600;
/** How much too wide a word may be before it is broken instead of shrunk. */
const MOST_SQUEEZE = 1.18;
const fontFamily = () => getComputedStyle(document.body).fontFamily;

function context2d(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("[keyboard] 2D canvas unavailable");
  return { canvas, context };
}

/**
 * Every legend, drawn where its key sits: the texture is a picture of the
 * whole key well seen from above, so a key finds its legend by position. A dot
 * marks the keys that have work to show.
 */
export async function createLegends(data: StackData, width: number, anisotropy: number) {
  const family = fontFamily();
  const text = data.blocks.map((block) => block.label).join("");
  await document.fonts.load(`${WEIGHT} 64px ${family}`, text).catch(() => {});

  const { wellDepth, wellZ } = keyboardSize(data);
  const unit = width / WELL_WIDTH;
  const { canvas, context } = context2d(width, wellDepth * unit);
  context.fillStyle = "#fff";
  context.textBaseline = "alphabetic";
  keySlots(data).forEach((slot, index) => {
    const { label, used } = data.blocks[index];
    const left = (slot.x - slot.width / 2 + WELL_WIDTH / 2) * unit;
    const top = (slot.z - KEY.depth / 2 - wellZ + wellDepth / 2) * unit;
    const inset = 0.155 * unit;
    const room = slot.width * unit - inset * 1.8;
    let lines = label.split(" ");
    let px = 0.215 * unit;
    const setFont = () => {
      context.font = `${WEIGHT} ${px}px ${family}`;
      context.letterSpacing = `${-0.03 * px}px`;
    };
    setFont();
    const widest = () => Math.max(...lines.map((line) => context.measureText(line).width));
    // "PostgreSQL" takes two lines rather than small print.
    if (widest() > room * MOST_SQUEEZE) lines = label.split(/ |(?<=[a-z])(?=[A-Z])/);
    const longest = widest();
    if (longest > room) {
      px *= room / longest;
      setFont();
    }
    lines.forEach((line, row) => {
      context.fillText(line, left + inset, top + inset + px * (0.78 + row * 1.08));
    });
    if (!used) return;
    context.beginPath();
    context.arc(left + inset + 0.03 * unit, top + (KEY.depth - 0.19) * unit, 0.034 * unit, 0, Math.PI * 2);
    context.fill();
  });

  const texture = new CanvasTexture(canvas);
  texture.anisotropy = anisotropy;
  return texture;
}

export const SCREEN_RATIO = 7.6;

/** The small screen: one line that rolls to the next, and a group meter. */
export function createScreen(width: number, anisotropy: number) {
  const { canvas, context } = context2d(width, width / SCREEN_RATIO);
  const { height } = canvas;
  const family = fontFamily();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const pad = height * 0.34;

  const line = (text: ScreenText, y: number, alpha: number) => {
    context.globalAlpha = Math.max(0, alpha);
    context.fillStyle = "#fff";
    context.textAlign = "left";
    // Reserve the counter first so long project and group names cannot overlap it.
    const titleFont = `${WEIGHT} ${height * 0.42}px ${family}`;
    const counterFont = `500 ${height * 0.31}px ${family}`;
    context.font = counterFont;
    context.letterSpacing = "0px";
    const counterWidth = context.measureText(text.side).width;
    context.font = titleFont;
    context.letterSpacing = `${-0.03 * height * 0.42}px`;
    context.fillText(text.main, pad, y, width - pad * 3 - counterWidth);
    context.font = counterFont;
    context.letterSpacing = "0px";
    context.fillStyle = "#cccccc";
    context.textAlign = "right";
    context.fillText(text.side, width - pad, y);
    context.globalAlpha = 1;
  };

  return {
    texture,
    /** `progress` runs from 0 (all `from`) to 1 (all `to`). */
    draw(from: ScreenText, to: ScreenText, progress: number, marks: readonly number[]) {
      context.fillStyle = "#070707";
      context.fillRect(0, 0, canvas.width, height);
      context.textBaseline = "middle";
      const middle = height * 0.45;
      const roll = height * 0.6;
      if (progress < 1) line(from, middle - progress * roll, 1 - progress * 1.6);
      line(to, middle + (1 - progress) * roll, progress * 1.6 - 0.6);
      const gap = height * 0.09;
      const each = (width - pad * 2 - gap * (marks.length - 1)) / marks.length;
      marks.forEach((mark, index) => {
        const level = Math.round(48 + mark * 207);
        context.fillStyle = `rgb(${level} ${level} ${level})`;
        context.fillRect(pad + index * (each + gap), height * 0.82, each, height * 0.05);
      });
      texture.needsUpdate = true;
    },
  };
}
