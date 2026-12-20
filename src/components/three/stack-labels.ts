import { CanvasTexture, SRGBColorSpace } from "three";

const COLUMNS = 5;
const CELL_RATIO = 0.6;

export type LabelAtlas = {
  readonly texture: CanvasTexture;
  /** Height over width of one cell. */
  readonly ratio: number;
  /** Texture rectangle of label `index`: left, bottom, width, height. */
  readonly cell: (index: number) => readonly [number, number, number, number];
};

/** Every label in white on one texture; each block tints its own. */
export async function createLabelAtlas(
  labels: readonly string[],
  size: number,
  anisotropy: number,
): Promise<LabelAtlas> {
  const family = getComputedStyle(document.body).fontFamily;
  const weight = 600;
  await document.fonts.load(`${weight} 64px ${family}`, labels.join("")).catch(() => {});

  const rows = Math.ceil(labels.length / COLUMNS);
  const width = size / COLUMNS;
  const height = Math.round(width * CELL_RATIO);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = rows * height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("[stack] 2D canvas unavailable");
  context.fillStyle = "#fff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  const room = width * 0.86;
  labels.forEach((label, index) => {
    let px = width * 0.175;
    context.font = `${weight} ${px}px ${family}`;
    context.letterSpacing = `${-0.02 * px}px`;
    const measured = context.measureText(label).width;
    if (measured > room) {
      px *= room / measured;
      context.font = `${weight} ${px}px ${family}`;
      context.letterSpacing = `${-0.02 * px}px`;
    }
    context.fillText(
      label,
      ((index % COLUMNS) + 0.5) * width,
      (Math.floor(index / COLUMNS) + 0.5) * height,
    );
  });

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return {
    texture,
    ratio: CELL_RATIO,
    cell: (index) => [
      (index % COLUMNS) / COLUMNS,
      1 - (Math.floor(index / COLUMNS) + 1) / rows,
      1 / COLUMNS,
      1 / rows,
    ],
  };
}
