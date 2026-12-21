import {
  type BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LinearMipmapLinearFilter,
  type Material,
  Matrix4,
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
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { smoothDamp } from "../../lib/spring";
import type { ColorMode } from "../../lib/theme";
import { createRatioGuard } from "./ratio-guard";
import { createShadowTexture, createStudio } from "./studio";

export type DeviceItem = {
  readonly device: "laptop" | "phone";
  readonly title: string;
  /** Screenshot for the laptop, app icon for the phone. */
  readonly picture: string;
};

type DevicesViewOptions = {
  readonly items: readonly DeviceItem[];
  readonly mode: ColorMode;
  readonly onFail: () => void;
  /** Click or tap on a device: the item on its screen. */
  readonly onPick: (item: number) => void;
};

export type DevicesView = {
  readonly show: (item: number) => void;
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
const PHONE = { width: 0.8, height: 1.68, thickness: 0.085, radius: 0.14, bezel: 0.04 };
/** Lid rotation from upright: leaning back, and lying on the keyboard. */
const LID_OPEN = -0.27;
const LID_SHUT = Math.PI / 2;

/**
 * The part of the scene that always fits the stage. The still image shows
 * the same rectangle; `.devices-poster` in globals.css holds its ratio.
 */
const FRAME = { width: 4.5, height: 4.05, centerY: 1.12 };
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
const SWAP_SECONDS = 0.95;
const LONGEST_FRAME = 1 / 30;

const LOOKS = {
  light: { body: 0xededed, keys: 0x1d1d1d, well: 0x121212, pad: 0xe0e0e0, mark: 0x8c8c8c, metalness: 0.4, roughness: 0.34, environment: 0.75, key: 1.8, rim: 0.6, shadow: 0.26 },
  dark: { body: 0x585858, keys: 0x101010, well: 0x070707, pad: 0x484848, mark: 0xa3a3a3, metalness: 0.7, roughness: 0.36, environment: 0.7, key: 1.6, rim: 3, shadow: 0.6 },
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
uniform float gray;
uniform float shine;
vec3 look(sampler2D picture, vec2 crop, vec2 at) {
  // Cropped evenly at the sides, and from the bottom.
  return texture2D(picture, vec2(0.5 + (at.x - 0.5) * crop.x, 1.0 - (1.0 - at.y) * crop.y)).rgb;
}
void main() {
  vec3 color = vUv.y < slide
    ? look(next, nextCrop, vec2(vUv.x, vUv.y + 1.0 - slide))
    : look(last, lastCrop, vec2(vUv.x, vUv.y - slide * 0.25)) * (1.0 - 0.45 * slide);
  color = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), gray);
  // Window light across the glass; it travels as the device turns.
  float band = vUv.x * 0.8 + vUv.y * 0.6 - shine;
  color += 0.05 * smoothstep(0.0, 0.5, band) * smoothstep(1.1, 0.5, band);
  vec2 corner = abs(vUv - 0.5) * size - size * 0.5 + radius;
  float edge = length(max(corner, 0.0)) - radius;
  gl_FragColor = vec4(color, 1.0 - smoothstep(-fwidth(edge), 0.0, edge));
  #include <colorspace_fragment>
}`;

function createScreen(width: number, height: number, radius: number, gray: boolean) {
  const blank = new Texture();
  const uniforms = {
    last: { value: blank },
    next: { value: blank },
    lastCrop: { value: new Vector2(1, 1) },
    nextCrop: { value: new Vector2(1, 1) },
    size: { value: new Vector2(width, height) },
    radius: { value: radius },
    slide: { value: 1 },
    gray: { value: gray ? 1 : 0 },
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
    show(texture: Texture, instant: boolean) {
      const { width: w, height: h } = texture.image as { width: number; height: number };
      const wanted = width / height;
      uniforms.last.value = uniforms.next.value;
      uniforms.lastCrop.value.copy(uniforms.nextCrop.value);
      uniforms.next.value = texture;
      uniforms.nextCrop.value.set(Math.min(1, wanted / (w / h)), Math.min(1, w / h / wanted));
      progress = instant ? 1 : 0;
      uniforms.slide.value = progress;
    },
    /** True while a picture is sliding in. */
    step(dt: number) {
      if (progress === 1) return false;
      progress = Math.min(1, progress + dt / SWAP_SECONDS);
      uniforms.slide.value =
        progress < 0.5 ? 8 * progress ** 4 : 1 - (-2 * progress + 2) ** 4 / 2;
      return true;
    },
  };
}

const fontFamily = () => getComputedStyle(document.body).fontFamily;

/** The app's icon and name on a light screen: neither app has screenshots. */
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
  context.beginPath();
  context.roundRect(190, 30, 180, 50, 25);
  context.fill();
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

    const metal = own(new MeshStandardMaterial());
    const padMetal = own(new MeshStandardMaterial());
    const keyPlastic = own(new MeshStandardMaterial({ roughness: 0.62 }));
    const well = own(new MeshStandardMaterial({ roughness: 0.8 }));
    const glass = own(new MeshStandardMaterial({ color: 0x050505, roughness: 0.25 }));

    const stage = new Group();
    const laptop = new Group();
    scene.add(stage);
    stage.add(laptop);

    const base = new Mesh(
      own(slab(BASE.width, BASE.depth, BASE.height, BASE.radius, 0.022).rotateX(-Math.PI / 2)),
      metal,
    );
    laptop.add(base);
    const flat = (geometry: ShapeGeometry, material: Material, y: number, z: number) => {
      const mesh = new Mesh(own(geometry.rotateX(-Math.PI / 2)), material);
      mesh.position.set(0, y, z);
      laptop.add(mesh);
    };
    const deck = { width: 2.86, depth: 1.08, z: -0.36 };
    flat(panel(deck.width, deck.depth, 0.05), well, BASE.height + 0.003, deck.z);
    flat(panel(1.16, 0.7, 0.05), padMetal, BASE.height + 0.003, 0.65);

    const unit = (deck.width - 0.05) / 15;
    const gap = 0.022;
    const rowDepth = (deck.depth - 0.05) / (KEY_ROWS.length - 0.4);
    const keys = new InstancedMesh(
      own(new RoundedBoxGeometry(1, 0.03, 1, 2, 0.012)),
      keyPlastic,
      KEY_ROWS.reduce((sum, row) => sum + row.length, 0),
    );
    disposables.push(keys);
    const matrix = new Matrix4();
    let count = 0;
    let z = deck.z - deck.depth / 2 + 0.025;
    KEY_ROWS.forEach((row, index) => {
      const depth = index === 0 ? rowDepth * 0.6 : rowDepth;
      let x = -deck.width / 2 + 0.025;
      for (const width of row) {
        matrix.makeScale(width * unit - gap, 1, depth - gap);
        matrix.setPosition(x + (width * unit) / 2, BASE.height + 0.014, z + depth / 2);
        keys.setMatrixAt(count, matrix);
        count += 1;
        x += width * unit;
      }
      z += depth;
    });
    laptop.add(keys);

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
    const laptopScreen = createScreen(BASE.width - LID.bezel * 2, LID.height - LID.bezel * 2 - 0.05, 0.05, false);
    laptopScreen.mesh.position.set(0, LID.height / 2 + 0.025, 0.007);
    const markMaterial = own(
      new MeshBasicMaterial({ alphaMap: own(new CanvasTexture(drawMark())), transparent: true }),
    );
    const mark = new Mesh(own(new PlaneGeometry(0.9, 0.45)), markMaterial);
    mark.position.set(0, LID.height / 2, -LID.thickness - 0.004);
    // Reads upright from the front once the lid is shut.
    mark.rotation.x = Math.PI;
    lid.add(lidBody, lidGlass, laptopScreen.mesh, mark);

    const phone = new Group();
    stage.add(phone);
    const phoneBody = new Mesh(
      own(
        slab(PHONE.width, PHONE.height, PHONE.thickness, PHONE.radius, 0.026).translate(0, 0, -PHONE.thickness),
      ),
      metal,
    );
    const phoneGlass = new Mesh(own(panel(PHONE.width - 0.03, PHONE.height - 0.03, PHONE.radius - 0.015)), glass);
    phoneGlass.position.z = 0.002;
    const phoneScreen = createScreen(
      PHONE.width - PHONE.bezel * 2,
      PHONE.height - PHONE.bezel * 2,
      PHONE.radius - PHONE.bezel,
      true,
    );
    phoneScreen.mesh.position.z = 0.005;
    phone.add(phoneBody, phoneGlass, phoneScreen.mesh);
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
    stage.add(laptopShadow);

    const applyMode = () => {
      const look = LOOKS[mode];
      const paint = (material: MeshStandardMaterial, color: number) => material.color.set(new Color(color));
      paint(metal, look.body);
      paint(padMetal, look.pad);
      paint(keyPlastic, look.keys);
      paint(well, look.well);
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

    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const textures = new Map<number, Promise<Texture>>();
    const load = (index: number) => {
      let texture = textures.get(index);
      if (!texture) {
        texture = (async () => {
          const item = items[index];
          const image = new Image();
          image.src = item.picture;
          await image.decode();
          signal.throwIfAborted();
          const made =
            item.device === "phone"
              ? new CanvasTexture(drawApp(image, item.title))
              : new Texture(image);
          made.colorSpace = SRGBColorSpace;
          made.minFilter = LinearMipmapLinearFilter;
          made.anisotropy = anisotropy;
          made.needsUpdate = true;
          own(made);
          // Uploaded now rather than in the first frame of its slide.
          renderer.initTexture(made);
          return made;
        })();
        textures.set(index, texture);
      }
      return texture;
    };

    /* ---- Motion ---- */

    const shut = follower();
    const yaw = follower();
    const pitch = follower();
    const turn = follower();
    const lead = follower();
    let clock = 0;
    let paused = false;
    let visible = true;
    let disposed = false;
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
      laptop.position.set(0, Math.sin(clock * 0.8) * 0.035, -0.22 * lead.value);
      lid.rotation.x = LID_OPEN + (LID_SHUT - LID_OPEN) * fold;
      phone.position.set(
        1.42 - 0.12 * lead.value + 0.3 * fold,
        0.7 + Math.sin(clock * 0.95) * 0.05 + 0.16 * lead.value + 0.55 * fold,
        1.32 + 0.4 * lead.value,
      );
      phone.rotation.set(-0.08, 0.16 + Math.sin(clock * 0.6) * 0.06 + 0.12 * lead.value, -0.07 + 0.03 * lead.value);
      laptopScreen.uniforms.shine.value = 0.25 - (heading - HEADING) * 1.6;
      phoneScreen.uniforms.shine.value = 0.25 - (heading - HEADING) * 1.6;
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
      if (!paused) clock += dt;
      const step = (item: Follower, time: number) => {
        if (item.value === item.target && item.velocity === 0) return;
        item.value = smoothDamp(item.value, item.target, item, time, dt);
        if (Math.abs(item.value - item.target) < 1e-4 && Math.abs(item.velocity) < 1e-3) {
          item.value = item.target;
          item.velocity = 0;
        } else moving = true;
      };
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
            canvas.style.cursor = hitAt(event.clientX, event.clientY) ? "pointer" : "grab";
          }
        });
      },
      { signal },
    );
    const lift = (event: PointerEvent) => {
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
    canvas.addEventListener("pointerup", lift, { signal });
    canvas.addEventListener("pointercancel", lift, { signal });

    /* ---- Start ---- */

    applyMode();
    await breathe();
    const first = { laptop: items.findIndex((item) => item.device === "laptop"), phone: items.findIndex((item) => item.device === "phone") };
    const pictures = await Promise.all([load(first.laptop), load(first.phone)]);
    laptopScreen.show(pictures[0], true);
    laptopScreen.item = first.laptop;
    phoneScreen.show(pictures[1], true);
    phoneScreen.item = first.phone;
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
      show(index) {
        const screen = items[index].device === "phone" ? phoneScreen : laptopScreen;
        lead.target = screen === phoneScreen ? 1 : 0;
        wake();
        if (screen.item !== index) {
          screen.item = index;
          load(index).then(
            (texture) => {
              // A quicker choice may have come in meanwhile.
              if (disposed || screen.item !== index) return;
              screen.show(texture, false);
              wake();
            },
            () => {},
          );
        }
        // Its turn comes in a few seconds.
        load((index + 1) % items.length).catch(() => {});
      },
      setMode(next) {
        if (next === mode) return;
        mode = next;
        applyMode();
        draw();
      },
      setPaused(next) {
        paused = next;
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
