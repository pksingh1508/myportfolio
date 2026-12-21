import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LinearMipmapLinearFilter,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { smoothDamp } from "../../lib/spring";
import type { ColorMode } from "../../lib/theme";
import { createRatioGuard } from "./ratio-guard";
import { createShadowTexture, createStudio } from "./studio";

export type DeviceItem = {
  readonly device: "laptop" | "phone";
  readonly title: string;
  readonly picture: string;
  /** The picture is an app icon, to be drawn on a plain screen. */
  readonly icon: boolean;
  /** For an app with a website: what the laptop shows meanwhile. */
  readonly website: string | null;
};

type DevicesViewOptions = {
  readonly items: readonly DeviceItem[];
  readonly mode: ColorMode;
  readonly onFail: () => void;
  /** Click or tap on a device: the item on its screen. */
  readonly onPick: (item: number) => void;
};

export type DevicesView = {
  /** Resolves when the item starts to slide in, which can wait for its picture. */
  readonly show: (item: number) => Promise<void>;
  readonly setMode: (mode: ColorMode) => void;
  /** Stops the idle sway; the pointer and scrolling still answer. */
  readonly setPaused: (paused: boolean) => void;
  readonly dispose: () => void;
};

type Follower = { value: number; velocity: number; target: number };
const follower = (value = 0): Follower => ({ value, velocity: 0, target: value });

/** Laptop and phone, in scene units. */
const BASE = { width: 3.3, depth: 2.2, height: 0.1, radius: 0.15 };
const LID = { height: 2.14, thickness: 0.055, bezel: 0.065 };
const PHONE = { width: 0.8, height: 1.68, thickness: 0.085, radius: 0.15, bezel: 0.034 };
/** Lid rotation from upright: leaning back, and lying on the keyboard. */
const LID_OPEN = -0.27;
/** Top of the keys, above the ground the laptop stands on. */
const KEY_TOP = BASE.height + 0.031;
const LID_SHUT = Math.PI / 2;

/**
 * The part of the scene that always fits the stage. The still image shows
 * the same rectangle; `.devices-poster` in globals.css holds its ratio.
 */
const FRAME = { width: 4.5, height: 4.05, centerY: 0.98 };
const DISTANCE = 13;
const VIEW_DIRECTION = new Vector3(0, 0.3, 1).normalize();
const HEADING = -0.4;

const SCROLL_TIME = 0.22;
const TILT_TIME = 0.55;
const LEAD_TIME = 0.5;
const TURN_TIME = 0.45;
const TURN_LIMIT = 0.85;
const TURN_PER_PIXEL = 0.006;
const CLICK_SLOP = 6;
/** Seconds one project takes to slide over the last. */
const SWAP_SECONDS = 1.05;
/** The sway eases in after the still, and out when paused. */
const PACE_TIME = 0.9;
const HOVER_TIME = 0.3;
const LONGEST_FRAME = 1 / 30;

const LOOKS = {
  light: { body: 0xededed, keys: 0x222222, frame: 0xf4f4f4, pad: 0xe2e2e2, mark: 0x8c8c8c, line: 0x9a9a9a, metalness: 0.5, roughness: 0.33, environment: 0.88, key: 1.95, rim: 0.7, shadow: 0.26, glow: 0.05 },
  dark: { body: 0x585858, keys: 0x1a1a1a, frame: 0x8a8a8a, pad: 0x4a4a4a, mark: 0xa3a3a3, line: 0x2a2a2a, metalness: 0.78, roughness: 0.35, environment: 0.78, key: 1.6, rim: 3, shadow: 0.6, glow: 0.16 },
} as const;

/** Key widths per row, in key units; every row adds up to 15. */
const KEY_ROWS = [
  Array.from({ length: 14 }, () => 15 / 14),
  [...Array.from({ length: 13 }, () => 1), 2],
  [1.5, ...Array.from({ length: 12 }, () => 1), 1.5],
  [1.8, ...Array.from({ length: 11 }, () => 1), 2.2],
  [2.3, ...Array.from({ length: 10 }, () => 1), 2.7],
  [1, 1, 1.1, 1.3, 5.3, 1.3, 1, 1, 1, 1],
];

/** What each key says, row by row, in the order of KEY_ROWS. */
const LEGENDS = [
  "esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 ⏻",
  "` 1 2 3 4 5 6 7 8 9 0 - = delete",
  "tab Q W E R T Y U I O P [ ] \\",
  "caps A S D F G H J K L ; ' return",
  "shift Z X C V B N M , . / shift",
  "fn ⌃ ⌥ ⌘ _ ⌘ ⌥ ← ↕ →",
].map((row) => row.split(" "));

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function roundedShape(width: number, height: number, radius: number) {
  const x = width / 2;
  const y = height / 2;
  return new Shape()
    .moveTo(-x + radius, -y)
    .lineTo(x - radius, -y)
    .absarc(x - radius, -y + radius, radius, -Math.PI / 2, 0, false)
    .lineTo(x, y - radius)
    .absarc(x - radius, y - radius, radius, 0, Math.PI / 2, false)
    .lineTo(-x + radius, y)
    .absarc(-x + radius, y - radius, radius, Math.PI / 2, Math.PI, false)
    .lineTo(-x, -y + radius)
    .absarc(-x + radius, -y + radius, radius, Math.PI, Math.PI * 1.5, false);
}

/** A slab with rounded corners and softened edges, from z = 0 to `thickness`. */
function slab(width: number, height: number, thickness: number, radius: number, bevel: number) {
  const raw = new ExtrudeGeometry(roundedShape(width - bevel * 2, height - bevel * 2, radius - bevel), {
    depth: thickness - bevel * 2,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 4,
    curveSegments: 14,
  }).translate(0, 0, bevel);
  const smooth = toCreasedNormals(raw, 0.7);
  if (smooth !== raw) raw.dispose();
  return smooth;
}

const panel = (width: number, height: number, radius: number) =>
  new ShapeGeometry(roundedShape(width, height, radius), 14);

const SCREEN_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The next picture slides up over the last one, inside rounded corners. */
const SCREEN_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D last;
uniform sampler2D next;
uniform vec2 lastCrop;
uniform vec2 nextCrop;
uniform vec2 size;
uniform float radius;
uniform float slide;
uniform float lastGray;
uniform float nextGray;
uniform float shine;
vec3 look(sampler2D picture, vec2 crop, float gray, vec2 at) {
  // Cropped evenly at the sides, and from the bottom.
  vec3 color = texture2D(picture, vec2(0.5 + (at.x - 0.5) * crop.x, 1.0 - (1.0 - at.y) * crop.y)).rgb;
  return mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), gray);
}
void main() {
  vec3 color = vUv.y < slide
    ? look(next, nextCrop, nextGray, vec2(vUv.x, vUv.y + 1.0 - slide))
    : look(last, lastCrop, lastGray, vec2(vUv.x, vUv.y - slide * 0.25))
      * (1.0 - 0.4 * slide)
      // The arriving picture lies on top and shades the one it covers.
      * mix(1.0, 0.7 + 0.3 * smoothstep(0.0, 0.14, vUv.y - slide), smoothstep(0.0, 0.1, slide));
  // Window light across the glass; it travels as the device turns.
  float band = vUv.x * 0.8 + vUv.y * 0.6 - shine;
  color += 0.045 * smoothstep(0.0, 0.5, band) * smoothstep(1.1, 0.5, band);
  vec2 corner = abs(vUv - 0.5) * size - size * 0.5 + radius;
  float edge = length(max(corner, 0.0)) - radius;
  gl_FragColor = vec4(color, 1.0 - smoothstep(-fwidth(edge), 0.0, edge));
  #include <colorspace_fragment>
}`;

/** Light from the screen on the keyboard: the picture, blurred by its own mipmaps. */
const GLOW_FRAGMENT = `
varying vec2 vUv;
uniform sampler2D last;
uniform sampler2D next;
uniform float slide;
uniform float strength;
void main() {
  vec2 at = vec2(vUv.x, 0.12 + 0.5 * (1.0 - vUv.y));
  vec3 color = mix(texture2D(last, at, 7.0).rgb, texture2D(next, at, 7.0).rgb, slide);
  float reach = vUv.y * vUv.y * smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
  // No alpha: this only adds light, and must not fill in the empty canvas.
  gl_FragColor = vec4(color * reach * strength, 0.0);
  #include <colorspace_fragment>
}`;

function createScreen(width: number, height: number, radius: number) {
  const blank = new Texture();
  const uniforms = {
    last: { value: blank },
    next: { value: blank },
    lastCrop: { value: new Vector2(1, 1) },
    nextCrop: { value: new Vector2(1, 1) },
    size: { value: new Vector2(width, height) },
    radius: { value: radius },
    slide: { value: 1 },
    lastGray: { value: 0 },
    nextGray: { value: 0 },
    shine: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: SCREEN_VERTEX,
    fragmentShader: SCREEN_FRAGMENT,
    transparent: true,
  });
  const mesh = new Mesh(new PlaneGeometry(width, height), material);
  let progress = 1;
  return {
    mesh,
    material,
    uniforms,
    /** Item on this screen, or on its way there. */
    item: -1,
    show(texture: Texture, gray: boolean, instant: boolean) {
      const { width: w, height: h } = texture.image as { width: number; height: number };
      const wanted = width / height;
      uniforms.last.value = uniforms.next.value;
      uniforms.lastCrop.value.copy(uniforms.nextCrop.value);
      uniforms.lastGray.value = uniforms.nextGray.value;
      uniforms.next.value = texture;
      uniforms.nextGray.value = gray ? 1 : 0;
      uniforms.nextCrop.value.set(Math.min(1, wanted / (w / h)), Math.min(1, w / h / wanted));
      progress = instant ? 1 : 0;
      uniforms.slide.value = progress;
    },
    /** True while a picture is sliding in. */
    step(dt: number) {
      if (progress === 1) return false;
      progress = Math.min(1, progress + dt / SWAP_SECONDS);
      uniforms.slide.value =
        progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      return true;
    },
    /** Rises and falls once per swap: 0 at rest, 1 halfway. */
    swell: () => Math.sin(Math.PI * uniforms.slide.value),
  };
}

const fontFamily = () => getComputedStyle(document.body).fontFamily;

/** An app's icon and name on a light screen, until it has a screenshot. */
function drawApp(icon: HTMLImageElement, title: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 560;
  canvas.height = 1244;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const shade = context.createLinearGradient(0, 0, 0, canvas.height);
  shade.addColorStop(0, "#ffffff");
  shade.addColorStop(1, "#dcdcdc");
  context.fillStyle = shade;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#0a0a0a";
  const size = 270;
  const x = (canvas.width - size) / 2;
  context.save();
  context.beginPath();
  context.roundRect(x, 400, size, size, 62);
  context.shadowColor = "rgb(0 0 0 / 0.35)";
  context.shadowBlur = 60;
  context.shadowOffsetY = 26;
  context.fill();
  context.shadowColor = "transparent";
  context.clip();
  context.imageSmoothingQuality = "high";
  context.drawImage(icon, x, 400, size, size);
  context.restore();
  context.font = `600 50px ${fontFamily()}`;
  context.textAlign = "center";
  const lines = [""];
  for (const word of title.split(" ")) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim();
    if (context.measureText(longer).width > canvas.width - 110) lines.push(word);
    else lines[lines.length - 1] = longer;
  }
  lines.forEach((line, index) => context.fillText(line, canvas.width / 2, 775 + index * 58));
  return canvas;
}

function drawMark() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#fff";
    context.font = `700 200px ${fontFamily()}`;
    context.letterSpacing = "-10px";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("PK", 251, 138);
  }
  return canvas;
}

/** All keys as one mesh, lying flat around the origin, and their legends. */
function createKeyboard(width: number, depth: number) {
  const unit = (width - 0.05) / 15;
  const rowDepth = (depth - 0.05) / (KEY_ROWS.length - 0.4);
  const gap = 0.026;
  const legends = document.createElement("canvas");
  legends.width = 2048;
  legends.height = Math.round((2048 * depth) / width);
  const scale = legends.width / width;
  const context = legends.getContext("2d");
  if (context) {
    // alphaMap reads brightness, so the empty area has to be black.
    context.fillRect(0, 0, legends.width, legends.height);
    context.fillStyle = "#fff";
    context.textAlign = "center";
    context.textBaseline = "middle";
  }
  const parts: BufferGeometry[] = [];
  let z = -depth / 2 + 0.025;
  KEY_ROWS.forEach((row, rowIndex) => {
    const deep = rowIndex === 0 ? rowDepth * 0.6 : rowDepth;
    let x = -width / 2 + 0.025;
    row.forEach((units, index) => {
      const middle = x + (units * unit) / 2;
      parts.push(
        new RoundedBoxGeometry(units * unit - gap, 0.05, deep - gap, 3, 0.016).translate(middle, 0.004, z + deep / 2),
      );
      const legend = LEGENDS[rowIndex][index];
      if (context && legend !== "_") {
        const size = rowIndex === 0 ? 22 : legend.length > 1 ? 26 : 42;
        context.font = `500 ${size}px ${fontFamily()}`;
        context.fillText(legend, (middle + width / 2) * scale, (z + deep / 2 + depth / 2) * scale);
      }
      x += units * unit;
    });
    z += deep;
  });
  const geometry = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return { geometry, legends };
}

/** Rows of fine holes either side of the keyboard. */
function drawGrille() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 594;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    for (let row = 0; row < 66; row += 1) {
      for (let column = 0; column < 7; column += 1) {
        context.beginPath();
        context.arc(5 + column * 9, 5 + row * 9, 2.3, 0, Math.PI * 2);
        context.fill();
      }
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  const material = new MeshBasicMaterial({
    color: 0x101010,
    alphaMap: texture,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  material.addEventListener("dispose", () => texture.dispose());
  return material;
}

/** Two USB-C ports and a round one, on the laptop's left (-1) or right (1). */
function portsGeometry(side: number) {
  const parts = [
    panel(0.1, 0.034, 0.017).translate(side * 0.72, BASE.height / 2, 0),
    panel(0.1, 0.034, 0.017).translate(side * 0.54, BASE.height / 2, 0),
    new CircleGeometry(0.019, 20).translate(side * 0.38, BASE.height / 2, 0),
  ];
  const merged = mergeGeometries(parts).rotateY((side * Math.PI) / 2);
  parts.forEach((part) => part.dispose());
  return merged;
}

function buttonsGeometry() {
  const x = PHONE.width / 2;
  const button = (side: number, y: number, length: number) =>
    new RoundedBoxGeometry(0.026, length, 0.034, 3, 0.011).translate(side * x, y, -PHONE.thickness / 2);
  const parts = [button(1, 0.27, 0.26), button(-1, 0.52, 0.09), button(-1, 0.32, 0.16), button(-1, 0.12, 0.16)];
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

/** Thin bands in the frame, just proud of the metal. */
function antennasGeometry() {
  const parts = [-1, 1].map((side) =>
    new BoxGeometry(PHONE.width + 0.0015, 0.011, PHONE.thickness - 0.044).translate(
      0,
      side * (PHONE.height / 2 - 0.2),
      -PHONE.thickness / 2,
    ),
  );
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

/**
 * The hero's laptop and phone in raw Three.js: the laptop plays the web
 * projects, the phone the mobile apps. They sway slightly, lean toward the
 * pointer, and turn with a drag. Scrolling past folds the laptop shut.
 */
export async function createDevicesView(
  host: HTMLElement,
  { items, mode, onFail, onPick }: DevicesViewOptions,
): Promise<DevicesView> {
  const disposables: { dispose: () => void }[] = [];
  const own = <T extends BufferGeometry | Material | Texture>(resource: T) => {
    disposables.push(resource);
    return resource;
  };
  const canvas = document.createElement("canvas");
  canvas.className = "devices-canvas";
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  const listening = new AbortController();
  const { signal } = listening;
  const destroy = () => {
    listening.abort();
    disposables.forEach((resource) => resource.dispose());
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    const scene = new Scene();
    const studio = createStudio(renderer);
    disposables.push(studio);
    scene.environment = studio.texture;
    const key = new DirectionalLight(0xffffff);
    key.position.set(-4, 7, 7);
    const rim = new DirectionalLight(0xffffff);
    rim.position.set(5, 4, -5);
    scene.add(key, rim);
    const camera = new PerspectiveCamera(20, 1, 4, 40);
    await breathe();

    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const metal = own(new MeshStandardMaterial());
    const padMetal = own(new MeshStandardMaterial());
    const keyPlastic = own(new MeshStandardMaterial({ roughness: 0.55, envMapIntensity: 0.55 }));
    const frameMetal = own(new MeshStandardMaterial({ metalness: 0.95, roughness: 0.27 }));
    const hingeMetal = own(new MeshStandardMaterial({ color: 0x1c1c1c, metalness: 0.6, roughness: 0.4 }));
    // Unlit: gaps and ports are holes, and holes catch no light.
    const well = own(new MeshBasicMaterial({ color: 0x050505 }));
    const line = own(new MeshBasicMaterial());
    const glass = own(new MeshStandardMaterial({ color: 0x040404, roughness: 0.16, envMapIntensity: 0.3 }));
    const lens = own(new MeshStandardMaterial({ color: 0x161616, roughness: 0.08 }));

    const stage = new Group();
    const laptop = new Group();
    scene.add(stage);
    stage.add(laptop);

    const base = new Mesh(
      own(slab(BASE.width, BASE.depth, BASE.height, BASE.radius, 0.028).rotateX(-Math.PI / 2)),
      metal,
    );
    laptop.add(base);
    const flat = (geometry: ShapeGeometry, material: Material, y: number, z: number) => {
      const mesh = new Mesh(own(geometry.rotateX(-Math.PI / 2)), material);
      mesh.position.set(0, y, z);
      laptop.add(mesh);
    };
    const deck = { width: 2.72, depth: 1.1, z: -0.36 };
    flat(panel(deck.width, deck.depth, 0.06), well, BASE.height + 0.002, deck.z);
    flat(panel(1.21, 0.73, 0.06), line, BASE.height + 0.002, 0.66);
    flat(panel(1.198, 0.718, 0.055), padMetal, BASE.height + 0.0035, 0.66);
    // The scoop that opens the lid.
    flat(panel(0.44, 0.03, 0.015), line, BASE.height + 0.002, BASE.depth / 2 - 0.036);
    const grille = own(drawGrille());
    for (const side of [-1, 1]) {
      const speaker = new Mesh(own(new PlaneGeometry(0.11, 1.02).rotateX(-Math.PI / 2)), grille);
      speaker.position.set(side * 1.475, BASE.height + 0.002, deck.z);
      laptop.add(speaker);
      const ports = new Mesh(own(portsGeometry(side)), well);
      ports.position.x = side * (BASE.width / 2 + 0.001);
      laptop.add(ports);
    }
    const hinge = new Mesh(own(new CylinderGeometry(0.034, 0.034, 2.62, 20).rotateZ(Math.PI / 2)), hingeMetal);
    hinge.position.set(0, BASE.height + 0.004, -BASE.depth / 2 + 0.03);
    laptop.add(hinge);

    const keyboard = createKeyboard(deck.width, deck.depth);
    const keys = new Mesh(own(keyboard.geometry), keyPlastic);
    keys.position.set(0, BASE.height + 0.002, deck.z);
    const legendTexture = own(new CanvasTexture(keyboard.legends));
    legendTexture.anisotropy = anisotropy;
    const legends = new Mesh(
      own(new PlaneGeometry(deck.width, deck.depth).rotateX(-Math.PI / 2)),
      own(new MeshBasicMaterial({ color: 0xb4b4b4, alphaMap: legendTexture, transparent: true, depthWrite: false })),
    );
    legends.position.set(0, KEY_TOP + 0.001, deck.z);
    laptop.add(keys, legends);
    await breathe();

    const lid = new Group();
    lid.position.set(0, BASE.height + 0.004, -BASE.depth / 2 + 0.03);
    laptop.add(lid);
    const lidBody = new Mesh(
      own(
        slab(BASE.width, LID.height, LID.thickness, BASE.radius, 0.018).translate(0, LID.height / 2, -LID.thickness),
      ),
      metal,
    );
    const lidGlass = new Mesh(own(panel(BASE.width - 0.03, LID.height - 0.03, BASE.radius - 0.015)), glass);
    lidGlass.position.set(0, LID.height / 2, 0.003);
    const laptopScreen = createScreen(BASE.width - LID.bezel * 2, LID.height - LID.bezel * 2 - 0.05, 0.05);
    laptopScreen.mesh.position.set(0, LID.height / 2 + 0.025, 0.007);
    const markMaterial = own(
      new MeshBasicMaterial({ alphaMap: own(new CanvasTexture(drawMark())), transparent: true }),
    );
    const mark = new Mesh(own(new PlaneGeometry(0.9, 0.45)), markMaterial);
    mark.position.set(0, LID.height / 2, -LID.thickness - 0.004);
    // Reads upright from the front once the lid is shut.
    mark.rotation.x = Math.PI;
    const webcam = new Mesh(own(new CircleGeometry(0.011, 20)), lens);
    webcam.position.set(0, LID.height - 0.036, 0.006);
    lid.add(lidBody, lidGlass, laptopScreen.mesh, mark, webcam);
    const glowMaterial = own(
      new ShaderMaterial({
        uniforms: {
          last: laptopScreen.uniforms.last,
          next: laptopScreen.uniforms.next,
          slide: laptopScreen.uniforms.slide,
          strength: { value: 0 },
        },
        vertexShader: SCREEN_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        blending: AdditiveBlending,
        premultipliedAlpha: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    const glow = new Mesh(own(new PlaneGeometry(BASE.width - 0.1, 1.5).rotateX(-Math.PI / 2)), glowMaterial);
    glow.position.set(0, KEY_TOP + 0.004, -BASE.depth / 2 + 0.81);
    laptop.add(glow);

    const phone = new Group();
    stage.add(phone);
    const phoneBody = new Mesh(
      own(
        slab(PHONE.width, PHONE.height, PHONE.thickness, PHONE.radius, 0.024).translate(0, 0, -PHONE.thickness),
      ),
      frameMetal,
    );
    const phoneGlass = new Mesh(own(panel(PHONE.width - 0.03, PHONE.height - 0.03, PHONE.radius - 0.015)), glass);
    phoneGlass.position.z = 0.002;
    const phoneScreen = createScreen(
      PHONE.width - PHONE.bezel * 2,
      PHONE.height - PHONE.bezel * 2,
      PHONE.radius - PHONE.bezel,
    );
    phoneScreen.mesh.position.z = 0.005;
    const island = new Mesh(own(panel(0.21, 0.058, 0.029)), well);
    island.position.set(0, PHONE.height / 2 - 0.088, 0.007);
    const selfie = new Mesh(own(new CircleGeometry(0.016, 24)), lens);
    selfie.position.set(0.072, PHONE.height / 2 - 0.088, 0.009);
    const buttons = new Mesh(own(buttonsGeometry()), frameMetal);
    const antennas = new Mesh(own(antennasGeometry()), line);
    phone.add(phoneBody, phoneGlass, phoneScreen.mesh, island, selfie, buttons, antennas);
    for (const screen of [laptopScreen, phoneScreen]) {
      disposables.push(screen.mesh.geometry, screen.material);
    }

    const shadowMaterial = own(
      new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: own(createShadowTexture()),
        transparent: true,
        depthWrite: false,
      }),
    );
    const shadowPlane = own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const laptopShadow = new Mesh(shadowPlane, shadowMaterial);
    laptopShadow.position.y = -0.42;
    laptopShadow.scale.set(5, 1, 3.6);
    laptopShadow.renderOrder = -1;
    const phoneShadow = new Mesh(shadowPlane, shadowMaterial);
    phoneShadow.position.set(1.4, -0.419, 1.02);
    phoneShadow.renderOrder = -1;
    stage.add(laptopShadow, phoneShadow);
    // And the softer one the phone leaves on the deck behind it.
    const deckShadow = new Mesh(shadowPlane, own(shadowMaterial.clone()));
    deckShadow.position.set(1.08, BASE.height + 0.005, 0.62);
    deckShadow.scale.set(1.1, 1, 0.94);
    laptop.add(deckShadow);

    const applyMode = () => {
      const look = LOOKS[mode];
      const paint = (material: MeshStandardMaterial, color: number) => material.color.set(new Color(color));
      paint(metal, look.body);
      paint(padMetal, look.pad);
      paint(keyPlastic, look.keys);
      paint(frameMetal, look.frame);
      line.color.set(look.line);
      markMaterial.color.set(look.mark);
      for (const material of [metal, padMetal]) {
        material.metalness = look.metalness;
        material.roughness = look.roughness;
      }
      scene.environmentIntensity = look.environment;
      key.intensity = look.key;
      rim.intensity = look.rim;
      shadowMaterial.opacity = look.shadow;
    };

    /* ---- Pictures ---- */

    const textures = new Map<string, Promise<Texture>>();
    const load = (source: string, iconOf: string | null) => {
      let texture = textures.get(source);
      if (!texture) {
        texture = (async () => {
          const image = new Image();
          image.src = source;
          await image.decode();
          signal.throwIfAborted();
          const made = iconOf === null ? new Texture(image) : new CanvasTexture(drawApp(image, iconOf));
          made.colorSpace = SRGBColorSpace;
          made.minFilter = LinearMipmapLinearFilter;
          made.anisotropy = anisotropy;
          made.needsUpdate = true;
          own(made);
          // Uploaded now rather than in the first frame of its slide.
          renderer.initTexture(made);
          return made;
        })();
        // A failed picture is tried again the next time round.
        texture.catch(() => textures.delete(source));
        textures.set(source, texture);
      }
      return texture;
    };
    /** Everything an item puts on the two screens. */
    const picturesOf = (item: DeviceItem) =>
      [
        { screen: item.device === "phone" ? phoneScreen : laptopScreen, source: item.picture, icon: item.icon },
        ...(item.website ? [{ screen: laptopScreen, source: item.website, icon: false }] : []),
      ].map((part) => ({ ...part, texture: load(part.source, part.icon ? item.title : null) }));

    /* ---- Motion ---- */

    const shut = follower();
    const yaw = follower();
    const pitch = follower();
    const turn = follower();
    const lead = follower();
    /** Speed of the sway, 0 to 1. */
    const pace = follower();
    pace.target = 1;
    const laptopHover = follower();
    const phoneHover = follower();
    let clock = 0;
    let paused = false;
    let visible = true;
    let disposed = false;
    let wanted = 0;
    let dragging = false;
    let frame = 0;
    let previous = 0;
    let fresh = true;
    const ratio = createRatioGuard((value) => renderer.setPixelRatio(value));

    const place = () => {
      const fold = shut.value;
      const heading = HEADING + Math.sin(clock * 0.55) * 0.055 + yaw.value + turn.value;
      stage.rotation.set(pitch.value + fold * 0.42, heading + fold * 0.22, 0);
      // Tipping forward lowers the front edge; this keeps it on the canvas.
      stage.position.y = fold * 0.55;
      const lift = Math.sin(clock * 0.8) * 0.035 + 0.05 * laptopHover.value;
      laptop.position.set(0, lift, -0.22 * lead.value);
      lid.rotation.x = LID_OPEN + (LID_SHUT - LID_OPEN) * fold;
      // Nearer than the laptop, so it answers the pointer a little more.
      const float = Math.sin(clock * 0.95) * 0.05 + 0.16 * lead.value + 0.06 * phoneHover.value;
      phone.position.set(
        1.42 - 0.12 * lead.value + 0.3 * fold - yaw.value * 0.5,
        0.7 + float + 0.55 * fold,
        1.32 + 0.4 * lead.value,
      );
      phone.rotation.set(
        -0.08,
        0.16 + Math.sin(clock * 0.6) * 0.06 + 0.12 * lead.value + yaw.value * 0.35 - 0.1 * phoneScreen.swell(),
        -0.07 + 0.03 * lead.value,
      );
      // A shadow spreads as its object rises.
      laptopShadow.scale.set(5 + lift * 3, 1, 3.6 + lift * 3);
      phoneShadow.position.x = phone.position.x;
      phoneShadow.scale.set(1.6 + float, 1, 0.7 + float * 0.6);
      const look = LOOKS[mode];
      glowMaterial.uniforms.strength.value = look.glow * (1 - fold);
      deckShadow.material.opacity = look.shadow * 0.9 * (1 - fold) * (1 - lead.value * 0.6);
      laptopScreen.uniforms.shine.value = 0.25 - (heading - HEADING) * 1.6;
      phoneScreen.uniforms.shine.value = 0.25 - (heading - HEADING + phone.rotation.y - 0.16) * 1.6;
    };
    const draw = () => {
      place();
      renderer.render(scene, camera);
    };

    const tick = (now: number) => {
      if (!fresh) ratio.sample(now - previous);
      fresh = false;
      const dt = Math.min((now - previous) / 1000, LONGEST_FRAME);
      previous = now;
      let moving = !paused;
      const step = (item: Follower, time: number) => {
        if (item.value === item.target && item.velocity === 0) return;
        item.value = smoothDamp(item.value, item.target, item, time, dt);
        if (Math.abs(item.value - item.target) < 1e-4 && Math.abs(item.velocity) < 1e-3) {
          item.value = item.target;
          item.velocity = 0;
        } else moving = true;
      };
      step(pace, PACE_TIME);
      // The last trace of sway is invisible; do not draw seconds of it.
      if (paused && pace.value < 0.01) {
        pace.value = 0;
        pace.velocity = 0;
      }
      clock += dt * pace.value;
      step(laptopHover, HOVER_TIME);
      step(phoneHover, HOVER_TIME);
      step(shut, SCROLL_TIME);
      step(yaw, TILT_TIME);
      step(pitch, TILT_TIME);
      step(lead, LEAD_TIME);
      if (!dragging) step(turn, TURN_TIME);
      moving = laptopScreen.step(dt) || moving;
      moving = phoneScreen.step(dt) || moving;
      draw();
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame || disposed || !visible || document.hidden) return;
      previous = performance.now();
      fresh = true;
      frame = requestAnimationFrame(tick);
    };
    const sleep = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      ratio.apply();
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // The camera stays put and only zooms, so the still always matches.
      const slope = Math.max(FRAME.height, FRAME.width / camera.aspect) / 2 / DISTANCE;
      camera.fov = (Math.atan(slope) * 360) / Math.PI;
      camera.position.copy(VIEW_DIRECTION).multiplyScalar(DISTANCE);
      camera.position.y += FRAME.centerY;
      camera.lookAt(0, FRAME.centerY, 0);
      camera.updateProjectionMatrix();
      onScroll();
      draw();
    };

    /** Zero until the devices pass the middle of the screen, then folding. */
    const onScroll = () => {
      const box = host.getBoundingClientRect();
      const past = window.innerHeight / 2 - (box.top + box.height / 2);
      const span = Math.min(box.height, window.innerHeight) * 0.46;
      const progress = Math.max(0, Math.min(1, (past - span * 0.15) / span));
      shut.target = progress * progress * (3 - 2 * progress);
      wake();
    };

    /* ---- Pointer ---- */

    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const hitAt = (x: number, y: number) => {
      const box = canvas.getBoundingClientRect();
      pointer.set(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
      raycaster.setFromCamera(pointer, camera);
      const [hit] = raycaster.intersectObjects([base, lidBody, phoneBody], false);
      if (!hit) return null;
      return hit.object === phoneBody ? phoneScreen : laptopScreen;
    };
    let press: { id: number; x: number; y: number; at: number; turn: number } | null = null;
    let hoverFrame = 0;
    /** The device under the pointer rises a little. */
    const setHover = (screen: typeof laptopScreen | null) => {
      canvas.style.cursor = screen ? "pointer" : "grab";
      laptopHover.target = screen === laptopScreen ? 1 : 0;
      phoneHover.target = screen === phoneScreen ? 1 : 0;
      wake();
    };

    window.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType !== "mouse" || dragging || !visible) return;
        yaw.target = (event.clientX / window.innerWidth - 0.5) * 0.24;
        pitch.target = (event.clientY / window.innerHeight - 0.5) * 0.1;
        wake();
      },
      { signal, passive: true },
    );
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, turn: turn.value };
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (event) => {
        if (press && event.pointerId === press.id) {
          const dx = event.clientX - press.x;
          if (!dragging && Math.abs(dx) >= CLICK_SLOP && Math.abs(dx) > Math.abs(event.clientY - press.y)) {
            dragging = true;
            press.x = event.clientX;
            press.turn = turn.value;
            press.at = event.timeStamp;
            canvas.setPointerCapture(event.pointerId);
            canvas.style.cursor = "grabbing";
          }
          if (dragging) {
            // Undo the resistance first, so a catch mid-swing starts in place.
            const start = Math.atanh(Math.max(-0.99, Math.min(0.99, press.turn / TURN_LIMIT)));
            const pull = ((event.clientX - press.x) * TURN_PER_PIXEL) / TURN_LIMIT;
            const next = TURN_LIMIT * Math.tanh(start + pull);
            const seconds = Math.max(0.004, (event.timeStamp - press.at) / 1000);
            turn.velocity = turn.velocity * 0.6 + ((next - turn.value) / seconds) * 0.4;
            press.at = event.timeStamp;
            turn.value = next;
            turn.target = next;
            wake();
          }
          return;
        }
        if (event.pointerType !== "mouse" || hoverFrame) return;
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = 0;
          if (!disposed && !dragging) {
            setHover(hitAt(event.clientX, event.clientY));
          }
        });
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerleave",
      () => {
        cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
        if (!dragging) setHover(null);
      },
      { signal },
    );
    const release = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      if (dragging) {
        if (event.timeStamp - press.at > 80) turn.velocity = 0;
        turn.target = 0;
        canvas.style.cursor = "grab";
        wake();
      } else if (
        event.type === "pointerup" &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP
      ) {
        const screen = hitAt(event.clientX, event.clientY);
        if (screen && screen.item >= 0) onPick(screen.item);
      }
      press = null;
      dragging = false;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });

    /* ---- Start ---- */

    applyMode();
    await breathe();
    for (const device of ["laptop", "phone"] as const) {
      const index = items.findIndex((item) => item.device === device);
      const screen = device === "phone" ? phoneScreen : laptopScreen;
      const [part] = picturesOf(items[index]).filter((candidate) => candidate.screen === screen);
      screen.show(await part.texture, part.icon, true);
      screen.item = index;
    }
    await breathe();
    await renderer.compileAsync(scene, camera);
    signal.throwIfAborted();

    host.append(canvas);
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        if (!disposed) onFail();
      },
      { signal },
    );
    window.addEventListener("scroll", onScroll, { signal, passive: true });
    document.addEventListener("visibilitychange", () => (document.hidden ? sleep() : wake()), { signal });
    const resizer = new ResizeObserver(resize);
    resizer.observe(host);
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
      else sleep();
    });
    watcher.observe(host);
    resize();

    return {
      async show(index) {
        const item = items[index];
        wanted = index;
        const parts = picturesOf(item).filter(({ screen }) => screen.item !== index);
        const ready = await Promise.all(parts.map(({ texture }) => texture)).catch(() => []);
        // A quicker choice may have come in meanwhile.
        if (disposed || wanted !== index) return;
        ready.forEach((texture, at) => {
          const { screen, icon } = parts[at];
          screen.item = index;
          screen.show(texture, icon, false);
        });
        lead.target = item.device === "phone" ? 1 : 0;
        wake();
        // Its turn comes in a few seconds.
        for (const { texture } of picturesOf(items[(index + 1) % items.length])) texture.catch(() => {});
      },
      setMode(next) {
        if (next === mode) return;
        mode = next;
        applyMode();
        draw();
      },
      setPaused(next) {
        paused = next;
        pace.target = next ? 0 : 1;
        wake();
      },
      dispose() {
        disposed = true;
        sleep();
        cancelAnimationFrame(hoverFrame);
        resizer.disconnect();
        watcher.disconnect();
        destroy();
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
