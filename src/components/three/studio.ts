import {
  BoxGeometry,
  CanvasTexture,
  Color,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";

/** Acquire the real context once. Unsupported browsers keep their HTML fallback. */
export function createRenderer(canvas = document.createElement("canvas"), lowPower = false) {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: lowPower ? "low-power" : "default",
  });
  if (!context) throw new Error("WebGL2 unavailable");
  return new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
}

/** A single bevel segment is enough on small screens for the instanced tiles. */
export function tileSegments() {
  return window.matchMedia("(pointer: coarse), (max-width: 767px)").matches ? 1 : 2;
}

/** Softboxes around the object: the rounded edges reflect them as clean lines. */
export function createStudio(renderer: WebGLRenderer) {
  const studio = new Scene();
  const box = new BoxGeometry();
  const panels: readonly [Color, Vector3, Vector3][] = [
    [new Color(0.32, 0.32, 0.32), new Vector3(), new Vector3(20, 20, 20)],
    [new Color(5, 5, 5), new Vector3(0, 9, 1), new Vector3(9, 0.1, 5)],
    [new Color(6, 6, 6), new Vector3(-9, 3, 3), new Vector3(0.1, 4, 9)],
    [new Color(3, 3, 3), new Vector3(9, 2, -3), new Vector3(0.1, 5, 6)],
    [new Color(1.6, 1.6, 1.6), new Vector3(1, 1, 9.5), new Vector3(10, 3, 0.1)],
  ];
  const materials = panels.map(([color, position, scale], index) => {
    const material = new MeshBasicMaterial({ color, side: index === 0 ? 1 : 2 });
    const mesh = new Mesh(box, material);
    mesh.position.copy(position);
    mesh.scale.copy(scale);
    studio.add(mesh);
    return material;
  });
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(studio, 0.03);
  generator.dispose();
  box.dispose();
  materials.forEach((material) => material.dispose());
  return target;
}

export function createShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    // alphaMap reads brightness, so the empty area has to be black.
    context.fillRect(0, 0, 256, 256);
    // Only the shadow of a square drawn off the canvas: Safari has no
    // canvas `filter`, and a shadow blurs the same everywhere.
    context.shadowColor = "#fff";
    context.shadowBlur = 44;
    context.shadowOffsetX = 512;
    context.fillRect(64 - 512, 64, 128, 128);
  }
  return new CanvasTexture(canvas);
}
