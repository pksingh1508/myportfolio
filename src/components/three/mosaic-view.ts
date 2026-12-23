import {
  BufferAttribute,
  CanvasTexture,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { smoothDamp } from "../../lib/spring";
import type { ColorMode } from "../../lib/theme";
import type { HeroProject } from "../../types/portfolio";
import { createRatioGuard } from "./ratio-guard";
import { createShadowTexture, createRenderer, createStudio, tileSegments } from "./studio";

export type MosaicItem = Pick<HeroProject, "form" | "title"> & { readonly picture: string };

type MosaicViewOptions = {
  readonly items: readonly MosaicItem[];
  readonly mode: ColorMode;
  readonly onFail: () => void;
  /** Click or tap on the display: the project it shows. */
  readonly onShown: (item: number) => void;
  readonly onPick: (item: number) => void;
};

export type MosaicView = {
  /** Resolves when the picture is ready. The renderer reports the visible side separately. */
  readonly show: (item: number) => Promise<void>;
  readonly setMode: (mode: ColorMode) => void;
  /** Stops the idle swell; the pointer and scrolling still answer. */
  readonly setPaused: (paused: boolean) => void;
  readonly dispose: () => void;
};

type Follower = { value: number; velocity: number; target: number };
const follower = (value = 0): Follower => ({ value, velocity: 0, target: value });

const TILES = 240;
/** Slim dark blocks around the picture. */
const EDGES = 72;
const BLOCKS = TILES + EDGES;
/**
 * The same 240 tiles make every form, column by column, so two columns of
 * the wide form stack into one of the tall form. `top` is how many edge
 * blocks run along the top; the bottom has as many, the sides share the rest.
 */
const FORMS = {
  wide: { columns: 20, rows: 12, width: 4.1, height: 2.46, top: 23 },
  tall: { columns: 10, rows: 24, width: 1.68, height: 3.6, top: 11 },
  icon: { columns: 16, rows: 15, width: 2.7, height: 2.7, top: 18 },
} as const;
type FormName = keyof typeof FORMS;

/** Share of its cell a block fills. */
const FILL = 1.004;
const DEPTH = 0.2;
const EDGE = 0.075;
/** The display curves toward the viewer at both ends. */
const CURVE = 5.9;

/**
 * The part of the scene that always fits the stage. The still image shows
 * the same rectangle; `.mosaic-poster` in src/app/styles holds its ratio.
 */
const FRAME = { width: 4.7, height: 4.23 };
const DISTANCE = 13;
const HEADING = -0.29;
const PITCH = 0.1;
const GROUND = -1.98;

const SCROLL_TIME = 0.2;
const TILT_TIME = 0.5;
const TURN_TIME = 0.45;
const PACE_TIME = 0.9;
const TURN_LIMIT = 0.95;
const TURN_PER_PIXEL = 0.006;
const CLICK_SLOP = 6;
/** Seconds one project takes to replace the last. */
const SWAP_SECONDS = 1.32;
/** Share of a swap by which the last block trails the first. */
const SWAP_TRAIL = 0.58;
/** Someone who asks for the next project early does not wait for the rest. */
const HURRY = 3;

const HOVER_REACH = 0.95;
const HOVER_LIFT = 0.42;
/** Blocks around the pointer also turn away from it. */
const HOVER_LEAN = 0.32;
const STIFFNESS = 130;
const DAMPING = 13;
/** Click: a ring that runs outward and lifts the blocks it passes. */
const RIPPLE_SPEED = 4.6;
const RIPPLE_WIDTH = 0.42;
const RIPPLE_LIFT = 0.55;
const RIPPLE_SECONDS = 1.3;
/** The ripple is seen before the project opens over it. */
const PICK_DELAY = 170;
const LONGEST_FRAME = 1 / 30;

const LOOKS = {
  light: { body: 0xdedede, edge: 0x393939, environment: 0.9, key: 1.8, rim: 1.2, shadow: 0.23, picture: 1 },
  dark: { body: 0x6a6a6a, edge: 0x666666, environment: 0.7, key: 1.4, rim: 2.9, shadow: 0.62, picture: 0.9 },
} as const;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** The same scatter on every visit. */
const noise = (seed: number) => {
  const value = Math.sin(seed * 91.7 + 4.1) * 43758.5453;
  return value - Math.floor(value);
};
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Where every block sits in a form, and which part of the picture it shows. */
function layOut(name: FormName, pictureAspect: number) {
  const { columns, rows, width, height } = FORMS[name];
  const place = new Float32Array(BLOCKS * 2);
  const size = new Float32Array(BLOCKS * 2);
  // Edge blocks have an empty cell, which means no picture.
  const cell = new Float32Array(BLOCKS * 4);
  // The picture covers the form and is cropped from the bottom or the sides.
  const aspect = width / height;
  const shownX = Math.min(1, aspect / pictureAspect);
  const shownY = Math.min(1, pictureAspect / aspect);
  for (let k = 0; k < TILES; k += 1) {
    const column = Math.floor(k / rows);
    const row = k % rows;
    place.set([((column + 0.5) / columns - 0.5) * width, (0.5 - (row + 0.5) / rows) * height], k * 2);
    size.set([width / columns, height / rows], k * 2);
    cell.set(
      [
        (1 - shownX) / 2 + (column / columns) * shownX,
        1 - ((row + 1) / rows) * shownY,
        shownX / columns,
        shownY / rows,
      ],
      k * 4,
    );
  }
  // Clockwise from the top left, so edges slide along when the form changes.
  const { top } = FORMS[name];
  const side = EDGES / 2 - top;
  const outer = width + EDGE * 2;
  for (let k = 0; k < EDGES; k += 1) {
    const lower = k >= EDGES / 2;
    const along = lower ? k - EDGES / 2 : k;
    const sign = lower ? -1 : 1;
    const level = along < top;
    const [x, y] = level
      ? [((along + 0.5) / top - 0.5) * outer, (height + EDGE) / 2]
      : [(width + EDGE) / 2, (0.5 - (along - top + 0.5) / side) * height];
    place.set([x * sign, y * sign], (TILES + k) * 2);
    size.set(level ? [outer / top, EDGE] : [EDGE, height / side], (TILES + k) * 2);
  }
  return { name, width, height, place, size, cell };
}
type Layout = ReturnType<typeof layOut>;

/** Pictures on the two flat faces, metal on the edges between them. */
function dressMaterial(material: MeshStandardMaterial, uniforms: Record<string, { value: unknown }>) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 frontCell;
        attribute vec4 backCell;
        varying vec2 vFront;
        varying vec2 vBack;
        varying float vFace;
        varying float vDepth;
        varying float vTile;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFace = normal.z;
        vDepth = position.z;
        vTile = step(0.0001, frontCell.z);
        vec2 inside = position.xy * ${FILL.toFixed(3)};
        vFront = frontCell.xy + (inside + 0.5) * frontCell.zw;
        // Blocks turn over sideways, so the back is mirrored.
        vBack = backCell.xy + (vec2(-inside.x, inside.y) + 0.5) * backCell.zw;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D frontPicture;
        uniform sampler2D backPicture;
        uniform float pictureLight;
        varying vec2 vFront;
        varying vec2 vBack;
        varying float vFace;
        varying float vDepth;
        varying float vTile;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 front = texture2D(frontPicture, vFront).rgb;
        vec3 back = texture2D(backPicture, vBack).rgb;
        // The picture runs over the rounded edges and a little way down the
        // sides, so the slow swell never opens a visible joint.
        float wrap = smoothstep(0.36, 0.4, abs(vDepth));
        float face = max(smoothstep(0.35, 0.6, abs(vFace)), wrap) * vTile;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, (vDepth > 0.0 ? front : back) * pictureLight, face);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0), face);
        metalnessFactor = mix(metalnessFactor, 0.0, face);
        roughnessFactor = mix(roughnessFactor, 0.32, face);`,
      );
  };
}

/** An app icon on a plain ground that fills its transparent corners. */
function drawIcon(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 640;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#141414";
    context.fillRect(0, 0, 640, 640);
    context.drawImage(image, 0, 0, 640, 640);
  }
  return canvas;
}

/**
 * The hero's display: blocks that show one project at a time. For the
 * next one they turn over in a wave and rebuild the display in the form that
 * suits it: wide for a website, tall for a phone app, square for an icon.
 *
 * Blocks rise under the pointer, a click sends a ripple through them, a drag
 * turns the display, and scrolling away takes it apart.
 */
export async function createMosaicView(
  host: HTMLElement,
  { items, mode: startMode, onFail, onShown, onPick }: MosaicViewOptions,
): Promise<MosaicView> {
  const renderer = createRenderer();
  const canvas = renderer.domElement;
  canvas.className = "mosaic-canvas";
  const abort = new AbortController();
  const { signal } = abort;
  const disposables: { dispose: () => void }[] = [];
  const own = <T extends { dispose: () => void }>(item: T) => {
    disposables.push(item);
    return item;
  };
  const destroy = () => {
    abort.abort();
    disposables.forEach((item) => item.dispose());
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    let mode = startMode;
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const scene = new Scene();
    scene.environment = own(createStudio(renderer)).texture;
    await breathe();
    signal.throwIfAborted();
    const camera = new PerspectiveCamera(20, 1, 1, 40);
    const key = new DirectionalLight(0xffffff, 1);
    key.position.set(-3, 5, 5);
    const rim = new DirectionalLight(0xffffff, 1);
    rim.position.set(5, 1.5, -2);
    const wall = new Group();
    scene.add(key, rim, wall);

    /* ---- Blocks ---- */

    const geometry = own(new RoundedBoxGeometry(1, 1, 1, tileSegments(), 0.075));
    const frontCell = new InstancedBufferAttribute(new Float32Array(BLOCKS * 4), 4);
    const backCell = new InstancedBufferAttribute(new Float32Array(BLOCKS * 4), 4);
    geometry.setAttribute("frontCell", frontCell);
    geometry.setAttribute("backCell", backCell);
    const blank = own(new Texture());
    const uniforms = {
      frontPicture: { value: blank as Texture },
      backPicture: { value: blank as Texture },
      pictureLight: { value: 1 },
    };
    const material = own(new MeshStandardMaterial({ metalness: 0.74, roughness: 0.39 }));
    dressMaterial(material, uniforms);
    const mesh = own(new InstancedMesh(geometry, material, BLOCKS));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    wall.add(mesh);

    const shadow = new Mesh(
      own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
      own(
        new MeshBasicMaterial({
          color: 0x000000,
          alphaMap: own(createShadowTexture()),
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    shadow.position.y = GROUND;
    shadow.renderOrder = -1;
    scene.add(shadow);

    const applyMode = () => {
      const look = LOOKS[mode];
      const color = new Color();
      for (let k = 0; k < BLOCKS; k += 1) {
        color.set(k < TILES ? look.body : look.edge);
        mesh.setColorAt(k, color.multiplyScalar(0.86 + 0.14 * noise(k + 60)));
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      scene.environmentIntensity = look.environment;
      key.intensity = look.key;
      rim.intensity = look.rim;
      uniforms.pictureLight.value = look.picture;
    };

    /* ---- Pictures ---- */

    const pictures = new Map<number, Promise<{ texture: Texture; layout: Layout }>>();
    const load = (index: number) => {
      let picture = pictures.get(index);
      if (!picture) {
        const { form, picture: source } = items[index];
        picture = (async () => {
          const image = new Image();
          image.src = source;
          await image.decode();
          signal.throwIfAborted();
          const texture = own(form === "icon" ? new CanvasTexture(drawIcon(image)) : new Texture(image));
          texture.colorSpace = SRGBColorSpace;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
          // Uploaded now rather than in the first frame of its wave.
          renderer.initTexture(texture);
          const aspect = form === "icon" ? 1 : image.naturalWidth / image.naturalHeight;
          return { texture, layout: layOut(form, aspect) };
        })();
        // A failed picture is tried again the next time round.
        picture.catch(() => pictures.delete(index));
        pictures.set(index, picture);
      }
      return picture;
    };

    const first = await load(0);
    signal.throwIfAborted();
    let from = first.layout;
    let to = first.layout;
    let shown = 0;
    let incoming = 0;
    const setFace = (attribute: BufferAttribute, layout: Layout) => {
      attribute.copyArray(layout.cell);
      attribute.needsUpdate = true;
    };
    uniforms.frontPicture.value = first.texture;
    uniforms.backPicture.value = first.texture;
    setFace(frontCell, from);
    setFace(backCell, from);

    /* ---- Motion ---- */

    const apart = follower();
    const yaw = follower();
    const pitch = follower();
    const turn = follower();
    /** Speed of the idle swell, 0 to 1. */
    const pace = follower();
    pace.target = 1;
    const lift = new Float32Array(BLOCKS);
    const liftSpeed = new Float32Array(BLOCKS);
    const pointer = { x: 0, y: 0, on: false };
    const ripples: { x: number; y: number; age: number }[] = [];
    /** Progress of the swap under way, or null. */
    let swap: number | null = null;
    let queued: (() => void) | null = null;
    /** Each wave starts from another side. */
    let waves = 0;
    let clock = 0;
    let paused = false;
    let visible = true;
    let disposed = false;
    let wanted = 0;
    let dragging = false;
    let frame = 0;
    let previous = 0;
    let fresh = true;
    const guard = createRatioGuard((value) => renderer.setPixelRatio(value));

    const position = new Vector3();
    const size = new Vector3();
    const local = new Quaternion();
    const euler = new Euler();
    const matrix = new Matrix4();

    const trailOf = (x: number, y: number) => {
      const across = clamp01(x / 4.2 + 0.5);
      const down = clamp01(0.5 - y / 3.6);
      const side = waves % 2 ? 1 - across : across;
      return side * 0.72 + down * 0.28;
    };

    const place = (dt: number) => {
      const gone = apart.value;
      const heading = HEADING + Math.sin(clock * 0.5) * 0.026 + yaw.value + turn.value;
      wall.rotation.set(PITCH + pitch.value + gone * 0.5, heading - gone * 0.5, 0);
      wall.position.y = Math.sin(clock * 0.75) * 0.035;
      let moving = false;
      for (let k = 0; k < BLOCKS; k += 1) {
        const [ax, ay] = [from.place[k * 2], from.place[k * 2 + 1]];
        let turned = 0;
        let hop = 0;
        let x = ax;
        let y = ay;
        let width = from.size[k * 2];
        let height = from.size[k * 2 + 1];
        if (swap !== null) {
          const own = clamp01(swap * (1 + SWAP_TRAIL) - trailOf(ax, ay) * SWAP_TRAIL);
          const t = easeInOut(own);
          x = mix(ax, to.place[k * 2], t);
          y = mix(ay, to.place[k * 2 + 1], t);
          width = mix(width, to.size[k * 2], t);
          height = mix(height, to.size[k * 2 + 1], t);
          turned = t * Math.PI * (waves % 2 ? -1 : 1);
          hop = Math.sin(t * Math.PI) * (from.name === to.name ? 0.34 : 0.5 + 0.5 * noise(k));
        }

        // Up under the pointer, and wherever a ripple passes.
        let goal = 0;
        let leanX = 0;
        let leanY = 0;
        if (pointer.on && !dragging) {
          const [dx, dy] = [x - pointer.x, y - pointer.y];
          const distance = Math.hypot(dx, dy) || 1;
          const near = 1 - distance / HOVER_REACH;
          if (near > 0) goal = near * near * (3 - 2 * near) * HOVER_LIFT;
          // Follows the spring, so it eases in with the lift.
          const slope = Math.sin(Math.PI * clamp01(near)) * Math.min(1, lift[k] / 0.3) * HOVER_LEAN;
          leanX -= (dy / distance) * slope;
          leanY += (dx / distance) * slope;
        }
        for (const ripple of ripples) {
          const [dx, dy] = [x - ripple.x, y - ripple.y];
          const distance = Math.hypot(dx, dy) || 1;
          const ring = (distance - ripple.age * RIPPLE_SPEED) / RIPPLE_WIDTH;
          const strength = Math.exp(-ring * ring) * (1 - ripple.age / RIPPLE_SECONDS);
          goal += strength * RIPPLE_LIFT;
          leanX += (dy / distance) * strength * -0.5;
          leanY += (dx / distance) * strength * 0.5;
        }
        if (dt > 0) {
          liftSpeed[k] += ((goal - lift[k]) * STIFFNESS - liftSpeed[k] * DAMPING) * dt;
          lift[k] += liftSpeed[k] * dt;
        }
        if (Math.abs(goal - lift[k]) < 5e-4 && Math.abs(liftSpeed[k]) < 5e-3) {
          lift[k] = goal;
          liftSpeed[k] = 0;
        } else moving = true;

        // A slow swell keeps the surface alive; it is flat at the start, like the still.
        const swell = Math.sin(x * 1.5 - clock * 1.1) * Math.sin(y * 1.2 + clock * 0.7) * 0.03 * clamp01(clock / 2);
        const bend = x / CURVE;
        position.set(Math.sin(bend) * CURVE, y, (1 - Math.cos(bend)) * CURVE + lift[k] + swell + hop);
        euler.set(leanX, turned - bend + leanY, 0);

        // Scrolled away: the blocks leave one by one, from the bottom up.
        const wait = (0.5 + ay / 3.64) * 0.45 + noise(k + 11) * 0.2;
        const left = smooth((gone - wait * 0.7) / 0.5);
        if (left > 0) {
          const angle = Math.atan2(y, x) + (noise(k + 23) - 0.5) * 1.4;
          position.x += Math.cos(angle) * left * (0.3 + 0.8 * noise(k + 5));
          position.y += Math.sin(angle) * left * 0.5 - left * left * 0.9;
          position.z += left * (0.6 + 1.5 * noise(k + 37));
          euler.x += left * (noise(k + 41) - 0.5) * 7;
          euler.y += left * (noise(k + 53) - 0.5) * 7;
        }
        const scale = 1 - smooth((left - 0.35) / 0.65);
        const depth = k < TILES ? DEPTH : DEPTH * 1.25;
        size.set(width * FILL * scale, height * FILL * scale, depth * scale);
        mesh.setMatrixAt(k, matrix.compose(position, local.setFromEuler(euler), size));
      }
      mesh.instanceMatrix.needsUpdate = true;
      const reach = swap === null ? from.width : mix(from.width, to.width, smooth(swap));
      shadow.scale.set(reach * 1.55, 1, 1.7);
      shadow.material.opacity = LOOKS[mode].shadow * (1 - gone);
      return moving;
    };
    const draw = (dt = 0) => {
      const moving = place(dt);
      renderer.render(scene, camera);
      return moving;
    };

    const begin = (index: number, { texture, layout }: Awaited<ReturnType<typeof load>>) => {
      if (disposed || wanted !== index || index === shown) return;
      waves += 1;
      to = layout;
      incoming = index;
      uniforms.backPicture.value = texture;
      setFace(backCell, to);
      swap = 0;
      wake();
    };
    const finish = () => {
      // The backs have become the fronts: same picture, unturned blocks.
      from = to;
      uniforms.frontPicture.value = uniforms.backPicture.value;
      setFace(frontCell, from);
      swap = null;
      const next = queued;
      queued = null;
      next?.();
    };

    const tick = (now: number) => {
      if (!fresh) guard.sample(now - previous);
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
      // The last trace of the swell is invisible; do not draw seconds of it.
      if (paused && pace.value < 0.01) {
        pace.value = 0;
        pace.velocity = 0;
      }
      clock += dt * pace.value;
      step(apart, SCROLL_TIME);
      step(yaw, TILT_TIME);
      step(pitch, TILT_TIME);
      if (!dragging) step(turn, TURN_TIME);
      if (swap !== null) {
        swap += (dt / SWAP_SECONDS) * (queued ? HURRY : 1);
        // The click target and the HTML caption follow the dominant face.
        if (swap >= 0.5 && shown !== incoming) {
          shown = incoming;
          onShown(shown);
        }
        if (swap >= 1) finish();
        moving = true;
      }
      for (const ripple of ripples) ripple.age += dt;
      while (ripples.length > 0 && ripples[0].age > RIPPLE_SECONDS) ripples.shift();
      if (ripples.length > 0) moving = true;
      if (draw(dt)) moving = true;
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    function wake() {
      if (frame || disposed || !visible || document.hidden) return;
      previous = performance.now();
      fresh = true;
      frame = requestAnimationFrame(tick);
    }
    const sleep = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    /** Zero until the display passes the middle of the screen, then coming apart. */
    const onScroll = () => {
      const box = host.getBoundingClientRect();
      const past = window.innerHeight / 2 - (box.top + box.height / 2);
      const span = Math.min(box.height, window.innerHeight) * 0.8;
      apart.target = clamp01((past - span * 0.2) / span);
      wake();
    };
    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      guard.apply();
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // The camera stays put and only zooms, so the still always matches.
      const slope = Math.max(FRAME.height, FRAME.width / camera.aspect) / 2 / DISTANCE;
      camera.fov = (Math.atan(slope) * 360) / Math.PI;
      camera.position.set(0, 0, DISTANCE);
      camera.updateProjectionMatrix();
      onScroll();
      draw();
    };

    /* ---- Pointer ---- */

    const raycaster = new Raycaster();
    const point = new Vector2();
    const face = new Plane();
    const hit = new Vector3();
    /** The place on the display under a point of the screen. */
    const placeAt = (clientX: number, clientY: number) => {
      const box = canvas.getBoundingClientRect();
      point.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
      raycaster.setFromCamera(point, camera);
      wall.updateMatrixWorld();
      face.set(new Vector3(0, 0, 1), 0).applyMatrix4(wall.matrixWorld);
      if (!raycaster.ray.intersectPlane(face, hit)) return null;
      const { x, y } = wall.worldToLocal(hit);
      const inside = Math.abs(x) < to.width / 2 + 0.06 && Math.abs(y) < to.height / 2 + 0.06;
      return inside && apart.value < 0.3 ? { x, y } : null;
    };
    const setHover = (spot: { x: number; y: number } | null) => {
      canvas.style.cursor = spot ? "pointer" : "grab";
      pointer.on = spot !== null;
      if (spot) Object.assign(pointer, spot);
      wake();
    };
    let press: { id: number; x: number; y: number; at: number; turn: number } | null = null;
    let hoverFrame = 0;
    let picking = 0;

    window.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType !== "mouse" || dragging || !visible) return;
        yaw.target = (event.clientX / window.innerWidth - 0.5) * 0.3;
        pitch.target = (event.clientY / window.innerHeight - 0.5) * 0.16;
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
          if (!disposed && !dragging) setHover(placeAt(event.clientX, event.clientY));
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
        const spot = placeAt(event.clientX, event.clientY);
        if (spot) {
          ripples.push({ ...spot, age: 0 });
          wake();
          const item = shown;
          window.clearTimeout(picking);
          picking = window.setTimeout(() => onPick(item), PICK_DELAY);
        }
      }
      press = null;
      dragging = false;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });

    /* ---- Start ---- */

    applyMode();
    place(0);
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
        wanted = index;
        // A quicker choice may have come in meanwhile.
        queued = null;
        const picture = await load(index);
        if (disposed || wanted !== index) return;
        if (swap === null) begin(index, picture);
        else if (index !== incoming) queued = () => begin(index, picture);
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
        pace.target = next ? 0 : 1;
        wake();
      },
      dispose() {
        disposed = true;
        sleep();
        window.clearTimeout(picking);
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
