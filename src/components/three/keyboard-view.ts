import {
  AdditiveBlending,
  BatchedMesh,
  Box3,
  BoxGeometry,
  Color,
  DirectionalLight,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { smoothDamp } from "../../lib/spring";
import type { StackData } from "../../lib/stack-data";
import {
  KEY,
  keyboardSize,
  keySlots,
  layoutKeyboard,
  STRIP,
  WELL_WIDTH,
  type KeyboardState,
} from "./keyboard-layout";
import { PALETTES, type KeyboardFinish } from "./keyboard-palette";
import { createKeycap, createKnob, createSlab } from "./keyboard-parts";
import { createLegends, createScreen, SCREEN_RATIO } from "./keyboard-textures";
import { createRatioGuard } from "./ratio-guard";
import { createShadowTexture, createStudio } from "./studio";

export type KeyboardStats = {
  readonly calls: number;
  readonly triangles: number;
  /** Frames drawn since mount; it must stop rising once the keyboard rests. */
  readonly frames: number;
  readonly setupMs: number;
  readonly frameMs: number;
};

export type KeyboardViewOptions = {
  readonly data: StackData;
  readonly state: KeyboardState;
  readonly finish: KeyboardFinish;
  readonly reducedMotion: boolean;
  /** Called each time the keyboard comes to rest. */
  readonly onRest?: (stats: KeyboardStats) => void;
  readonly onFail?: () => void;
  /** Mouse over a key that has work to show, or off it. */
  readonly onHover?: (block: number | null) => void;
  /** Click or tap: a key, or null for anywhere else on the stage. */
  readonly onPick?: (block: number | null) => void;
};

export type KeyboardView = {
  setState: (state: KeyboardState) => void;
  setFinish: (finish: KeyboardFinish) => void;
  setReducedMotion: (reduced: boolean) => void;
  dispose: () => void;
};

type Follower = { value: number; velocity: number; target: number };

const FIELD_OF_VIEW = 24;
/** How far the camera looks down, and how far the keyboard is turned. */
const PITCH = 0.9;
const HEADING = 0.2;
/** Narrow stages need the width for the legends. */
const COMPACT_HEADING = 0.1;
const COMPACT_WIDTH = 480;
const FRAMING = 1.02;
/** Room at the sides for the companion's braces, which narrow stages lack. */
const SIDE_ROOM = 1.3;

/** Heights of the parts, bottom to top. */
const BASE_HEIGHT = 0.2;
const PLATE_HEIGHT = 0.07;
const FRAME_HEIGHT = 0.42;
const KEY_REST = 0.35;
const SWITCH = { size: 0.44, height: 0.2 };
const SCREEN_WIDTH = 5.35;
const KNOB = { radius: 0.36, height: 0.34, turn: Math.PI / 5 };

/** Keys are sprung with a little bounce; everything else lands softly. */
const KEY_STIFFNESS = 340;
const KEY_DAMPING = 23;
const PRESS_DEPTH = 0.17;
const TONE_TIME = 0.14;
const TURN_TIME = 0.42;
const KNOB_TIME = 0.26;
const SCREEN_TIME = 0.24;
const LEAN_TIME = 0.4;
const STAGGER = 0.032;

/** Hand passing over the keys: they rise under it. */
const HILL_REACH = 1.25;
const HILL_LIFT = 0.13;
/** The keyboard leans toward the pointer, in radians. */
const LEAN = 0.055;

/** A click sends a wave outward, in units and units per second. */
const WAVE_SPEED = 11;
const WAVE_REACH = 5;
const WAVE_KICK = 2.3;

/**
 * Exploded view: scrolling in puts it together. Where the middle of the stage
 * is in the viewport (0 top, 1 bottom) when it starts and ends.
 */
const APART_FROM = 0.92;
const APART_TO = 0.46;
const APART_TIME = 0.2;
const APART_ZOOM = 0.3;

const TURN_LIMIT = (28 * Math.PI) / 180;
const TURN_PER_PIXEL = 0.0055;
/** Movement below this many pixels is a click. */
const CLICK_SLOP = 6;
/** Time to cross the gap between two keys before the hover ends. */
const HOVER_GRACE_MS = 110;
const LONGEST_FRAME = 1 / 30;

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const follower = (value: number): Follower => ({ value, velocity: 0, target: value });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => value * value * (3 - 2 * value);
/** Repeatable, so the still image and the live scene agree. */
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return value - Math.floor(value);
};

/**
 * The Keyboard in raw Three.js: a row of keys per skill group, a knob that
 * turns to the group, and a small screen that names it. Nothing moves on its
 * own: scrolling, pointing, and new state set targets, springs carry the parts
 * there, and the frame loop then stops.
 */
export async function createKeyboardView(
  host: HTMLElement,
  options: KeyboardViewOptions,
): Promise<KeyboardView> {
  const { data } = options;
  let { state, finish, reducedMotion } = options;
  const started = performance.now();
  const coarse = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
  const disposables: { dispose: () => void }[] = [];
  const own = <T extends { dispose: () => void }>(resource: T) => {
    disposables.push(resource);
    return resource;
  };

  // Made here, not in JSX: a disposed context cannot be reused by a remount.
  const canvas = document.createElement("canvas");
  canvas.className = "keyboard-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const destroyRenderer = () => {
    disposables.forEach((resource) => resource.dispose());
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    const count = data.blocks.length;
    const slots = keySlots(data);
    const size = keyboardSize(data);
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const legends = own(await createLegends(data, coarse ? 1536 : 2048, anisotropy));
    const screen = createScreen(coarse ? 768 : 1024, anisotropy);
    own(screen.texture);
    await breathe();

    const scene = new Scene();
    const studio = own(createStudio(renderer));
    scene.environment = studio.texture;
    await breathe();

    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 100);
    const root = new Group();
    scene.add(root);
    const light = new DirectionalLight(0xffffff);
    light.position.set(-5, 10, -3.5);
    light.castShadow = true;
    light.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
    light.shadow.radius = 3;
    light.shadow.normalBias = 0.025;
    light.shadow.bias = -0.0004;
    Object.assign(light.shadow.camera, { left: -6.2, right: 6.2, top: 6.2, bottom: -6.2, near: 1, far: 24 });
    const rim = new DirectionalLight(0xffffff);
    rim.position.set(7, 3.5, -5);
    scene.add(light, rim);
    own(light);

    // Everything but the keys.
    const metal = () => own(new MeshStandardMaterial({ roughness: 0.34 }));
    const solid = (geometry: Mesh["geometry"], material: MeshStandardMaterial) => {
      const mesh = new Mesh(own(geometry), material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };
    const frameMaterial = metal();
    const baseMaterial = metal();
    const knobMaterial = metal();
    knobMaterial.roughness = 0.28;
    const plateMaterial = own(new MeshStandardMaterial({ roughness: 0.6 }));
    const pointerMaterial = own(new MeshStandardMaterial({ roughness: 0.4 }));
    const glassMaterial = own(new MeshStandardMaterial({ color: 0x050505, roughness: 0.12 }));

    const base = solid(createSlab(size.width - 0.12, BASE_HEIGHT, size.depth - 0.12, 0.3), baseMaterial);
    const frameTop = solid(
      createSlab(size.width, FRAME_HEIGHT, size.depth, 0.34, {
        z: size.wellZ,
        width: WELL_WIDTH,
        depth: size.wellDepth,
        radius: 0.13,
      }),
      frameMaterial,
    );
    const plate = solid(new BoxGeometry(WELL_WIDTH + 0.1, PLATE_HEIGHT, size.wellDepth + 0.1), plateMaterial);
    const stripZ = -size.depth / 2 + STRIP / 2 + 0.03;
    const screenHeight = SCREEN_WIDTH / SCREEN_RATIO;
    const screenX = -WELL_WIDTH / 2 + SCREEN_WIDTH / 2 + 0.06;
    const glass = solid(createSlab(SCREEN_WIDTH + 0.12, 0.12, screenHeight + 0.1, 0.12), glassMaterial);
    const display = new Mesh(
      own(new PlaneGeometry(SCREEN_WIDTH, screenHeight).rotateX(-Math.PI / 2)),
      own(new MeshBasicMaterial({ map: screen.texture })),
    );
    display.position.y = 0.123;
    glass.add(display);
    const knob = solid(createKnob(KNOB.radius, KNOB.height, 40), knobMaterial);
    const pointerLine = new Mesh(own(new BoxGeometry(0.045, 0.02, KNOB.radius * 0.55)), pointerMaterial);
    pointerLine.position.set(0, KNOB.height + 0.004, -KNOB.radius * 0.55);
    knob.add(pointerLine);

    // The switch under each key; seen while the keyboard is apart.
    const switchMaterial = own(new MeshStandardMaterial({ roughness: 0.45 }));
    const stemMaterial = own(new MeshStandardMaterial({ roughness: 0.4 }));
    const switches = own(
      new InstancedMesh(own(createSlab(SWITCH.size, SWITCH.height, SWITCH.size, 0.08)), switchMaterial, count),
    );
    const stems = own(
      new InstancedMesh(own(new BoxGeometry(0.17, 0.12, 0.17)), stemMaterial, count),
    );

    // Light on the plate around a key.
    const spillMaterial = own(
      new MeshBasicMaterial({
        alphaMap: own(createShadowTexture()),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    const spills = own(
      new InstancedMesh(own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), spillMaterial, count),
    );

    /*
     * Each key's batch color carries three numbers instead of a color: the gray
     * of the cap, the gray of its legend, and how much the legend glows.
     */
    const keyMaterial = own(new MeshStandardMaterial({ map: legends, roughness: 0.46 }));
    keyMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <map_fragment>", "float legend = texture2D(map, vMapUv).a;")
        .replace("#include <color_fragment>", "diffuseColor.rgb = vec3(mix(vColor.r, vColor.g, legend));")
        .replace(
          "#include <emissivemap_fragment>",
          "totalEmissiveRadiance += vec3(vColor.g * vColor.b * legend);",
        );
    };
    const caps = new Map<number, number>();
    const keycaps = slots.map((slot) =>
      createKeycap(slot.width, KEY.height, KEY.depth, (x, z) => [
        (slot.x + x) / WELL_WIDTH + 0.5,
        0.5 - (slot.z + z - size.wellZ) / size.wellDepth,
      ]),
    );
    const vertices = keycaps.reduce((sum, item) => sum + item.getAttribute("position").count, 0);
    const corners = keycaps.reduce((sum, item) => sum + (item.index?.count ?? 0), 0);
    const keys = own(new BatchedMesh(count, vertices, corners, keyMaterial));
    keycaps.forEach((geometry, index) => {
      caps.set(index, keys.addInstance(keys.addGeometry(geometry)));
      geometry.dispose();
    });
    // The whole object is always in frame, so culling would only cost time.
    keys.perObjectFrustumCulled = false;
    keys.sortObjects = false;
    for (const mesh of [keys, switches, stems, spills]) mesh.frustumCulled = false;
    keys.castShadow = true;
    keys.receiveShadow = true;
    switches.receiveShadow = true;
    root.add(switches, stems, spills, keys);

    // Soft shadow on the ground.
    const groundMaterial = own(
      new MeshBasicMaterial({ color: 0x000000, alphaMap: spillMaterial.alphaMap, transparent: true, depthWrite: false }),
    );
    const ground = new Mesh(
      own(new PlaneGeometry(size.width * 1.6, size.depth * 1.6).rotateX(-Math.PI / 2)),
      groundMaterial,
    );
    ground.position.y = -0.5;
    root.add(ground);

    let layout = layoutKeyboard(data, state);
    const keyMotion = data.blocks.map((_, index) => {
      const { lift, tone } = layout.keys[index];
      const palette = PALETTES[finish];
      return {
        lift: follower(lift),
        cap: follower(palette.key[tone]),
        legend: follower(palette.legend[tone]),
        shine: follower(palette.shine[tone]),
        spill: follower(palette.spill[tone]),
        /** Raised by the hand above it. */
        hill: 0,
        wait: 0,
        /** Seconds until the wave of a click arrives, and its strength. */
        kickIn: -1,
        kick: 0,
      };
    });
    const marks = layout.marks.map((mark) => follower(mark ? 1 : 0));
    const turn = follower(0);
    const leanX = follower(0);
    const leanZ = follower(0);
    const knobTurn = follower(0);
    const apart = follower(0);
    const roll = follower(1);
    const tones = keyMotion.flatMap((key) => [key.cap, key.legend, key.shine, key.spill]);
    const gentle: [Follower, number][] = [
      ...tones.map((item): [Follower, number] => [item, TONE_TIME]),
      ...marks.map((item): [Follower, number] => [item, TONE_TIME]),
      [leanX, LEAN_TIME],
      [leanZ, LEAN_TIME],
      [knobTurn, KNOB_TIME],
      [apart, APART_TIME],
      [roll, SCREEN_TIME],
    ];
    let shownText = layout.screen;
    let pastText = layout.screen;

    /** Key held down by the pointer, picked or not. */
    let pressed: number | null = null;
    let heading = HEADING;
    let distance = 20;
    let frame = 0;
    let previous = 0;
    let fresh = true;
    let frames = 0;
    let setupMs = 0;
    let frameMs = 0;
    let visible = true;
    let disposed = false;
    let dragging = false;

    const matrix = new Matrix4();
    const at = new Vector3();
    const scale = new Vector3(1, 1, 1);
    const spin = new Quaternion();
    const euler = new Euler();
    const color = new Color();

    /** Aim the camera so the resting keyboard fills the canvas. */
    const fitCamera = () => {
      const compact = host.clientWidth < COMPACT_WIDTH;
      heading = compact ? COMPACT_HEADING : HEADING;
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      const x = (size.width * cos + size.depth * sin) / 2;
      const z = (size.width * sin + size.depth * cos) / 2;
      const slope = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
      const high = z * Math.sin(PITCH) + 0.5 * Math.cos(PITCH);
      // The near edge looks larger, so it decides the width.
      const near = z * Math.cos(PITCH);
      distance = Math.max(high / slope + near * 0.55, (x * (compact ? 1.05 : SIDE_ROOM)) / (slope * camera.aspect) + near * 0.55) * FRAMING;
    };

    const place = () => {
      const whole = apart.value;
      const shake = clamp01(whole);
      root.rotation.set(leanX.value, heading + turn.value - shake * 0.35, leanZ.value);
      root.position.y = -shake * 1.25;
      root.updateMatrixWorld();
      const reach = distance * (1 + shake * APART_ZOOM);
      camera.position.set(0, Math.sin(PITCH) * reach, Math.cos(PITCH) * reach);
      camera.lookAt(0, 0, 0);

      const part = (from: number) => smooth(clamp01((shake - from) / (1 - from)));
      const top = BASE_HEIGHT + part(0.05) * 1.15;
      const plateY = BASE_HEIGHT + part(0.12) * 0.5;
      base.position.y = 0;
      frameTop.position.y = top;
      plate.position.set(0, plateY + PLATE_HEIGHT / 2, size.wellZ);
      glass.position.set(screenX, top + FRAME_HEIGHT - 0.07 + part(0.2) * 0.5, stripZ);
      knob.position.set(WELL_WIDTH / 2 - KNOB.radius - 0.08, top + FRAME_HEIGHT + part(0.3) * 1.1, stripZ);
      knob.rotation.y = -knobTurn.value;

      keyMotion.forEach((key, index) => {
        const slot = slots[index];
        // The front row lands first, and no two keys of a row together.
        const order = 0.5 * (1 - (slot.z / size.depth + 0.5)) + 0.18 * noise(index);
        const loose = smooth(clamp01((shake - 0.5 * order) / (1 - 0.5 * order)));
        const drift = loose * (1.7 + noise(index + 40) * 1.5);
        at.set(slot.x, KEY_REST + key.lift.value + drift, slot.z);
        euler.set(
          loose * (noise(index + 80) - 0.5) * 0.9,
          loose * (noise(index + 120) - 0.5) * 0.7,
          loose * (noise(index + 160) - 0.5) * 0.9,
        );
        const id = caps.get(index) ?? index;
        keys.setMatrixAt(id, matrix.compose(at, spin.setFromEuler(euler), scale));
        keys.setColorAt(id, color.setRGB(key.cap.value, key.legend.value, key.shine.value));

        const seat = plateY + PLATE_HEIGHT;
        switches.setMatrixAt(index, matrix.makeTranslation(slot.x, seat, slot.z));
        // The stem goes down with its key.
        const sink = Math.min(0, key.lift.value) + part(0.12) * 0.09;
        stems.setMatrixAt(index, matrix.makeTranslation(slot.x, seat + SWITCH.height + sink, slot.z));
        matrix.makeScale(slot.width * 2.2, 1, KEY.depth * 2.2);
        matrix.setPosition(slot.x, seat + 0.012, slot.z);
        spills.setMatrixAt(index, matrix);
        spills.setColorAt(index, color.setScalar(key.spill.value * (1 - loose)));
      });
      for (const mesh of [switches, stems, spills]) mesh.instanceMatrix.needsUpdate = true;
      if (spills.instanceColor) spills.instanceColor.needsUpdate = true;
      groundMaterial.opacity = PALETTES[finish].shadow * (1 - shake * 0.5);
    };

    let drawnScreen = "";
    const paintScreen = () => {
      const levels = marks.map((mark) => mark.value);
      const signature = `${pastText.main}|${shownText.main}|${shownText.side}|${roll.value}|${levels.join()}`;
      if (signature === drawnScreen) return;
      drawnScreen = signature;
      screen.draw(pastText, shownText, roll.value, levels);
    };

    const draw = () => {
      const before = performance.now();
      place();
      paintScreen();
      renderer.render(scene, camera);
      frames += 1;
      frameMs = performance.now() - before;
    };

    const report = () => {
      options.onRest?.({
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        frames,
        setupMs,
        frameMs,
      });
    };

    const rest = () => {
      frame = 0;
      report();
    };

    const ratio = createRatioGuard((value) => renderer.setPixelRatio(value));

    const tick = (now: number) => {
      if (disposed) return;
      // The first frame after a rest has no real interval behind it.
      if (!fresh) ratio.sample(now - previous);
      fresh = false;
      const dt = Math.min((now - previous) / 1000, LONGEST_FRAME);
      previous = now;
      let moving = false;
      const settle = (item: Follower) => {
        if (Math.abs(item.value - item.target) < 1e-3 && Math.abs(item.velocity) < 1e-2) {
          item.value = item.target;
          item.velocity = 0;
        } else {
          moving = true;
        }
      };
      const ease = (item: Follower, time: number) => {
        if (item.value === item.target && item.velocity === 0) return;
        item.value = smoothDamp(item.value, item.target, item, time, dt);
        settle(item);
      };
      for (const [item, time] of gentle) ease(item, time);
      if (!dragging) ease(turn, TURN_TIME);

      keyMotion.forEach((key, index) => {
        if (key.wait > 0) {
          key.wait -= dt;
          moving = true;
          if (key.wait <= 0) retone(index);
        }
        if (key.wait <= 0) {
          key.lift.target =
            index === pressed ? -PRESS_DEPTH : layout.keys[index].lift + key.hill;
        }
        if (key.kickIn >= 0) {
          moving = true;
          key.kickIn -= dt;
          if (key.kickIn < 0) key.lift.velocity += key.kick;
        }
        const { lift } = key;
        if (lift.value === lift.target && lift.velocity === 0) return;
        // Two short steps keep a stiff spring stable on slow frames.
        for (let step = 0; step < 2; step += 1) {
          const force = (lift.target - lift.value) * KEY_STIFFNESS - lift.velocity * KEY_DAMPING;
          lift.velocity += (force * dt) / 2;
          lift.value += (lift.velocity * dt) / 2;
        }
        // The switch stops a key at the bottom.
        if (lift.value < -PRESS_DEPTH) {
          lift.value = -PRESS_DEPTH;
          lift.velocity = Math.max(0, lift.velocity);
        }
        settle(lift);
      });
      draw();
      if (moving) frame = requestAnimationFrame(tick);
      else rest();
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

    const retone = (index: number) => {
      const palette = PALETTES[finish];
      const { tone } = layout.keys[index];
      const key = keyMotion[index];
      key.cap.target = palette.key[tone];
      key.legend.target = palette.legend[tone];
      key.shine.target = palette.shine[tone];
      key.spill.target = palette.spill[tone];
    };

    /** Put every part where it is going. */
    const snap = () => {
      keyMotion.forEach((key, index) => {
        key.wait = 0;
        key.kickIn = -1;
        retone(index);
        key.lift.target = layout.keys[index].lift + key.hill;
        key.lift.value = key.lift.target;
        key.lift.velocity = 0;
      });
      for (const item of [...gentle.map(([one]) => one), turn]) {
        item.value = item.target;
        item.velocity = 0;
      }
    };

    const drawStill = () => {
      sleep();
      snap();
      draw();
      rest();
    };

    let staged = `${state.openGroup}/${state.traced}`;

    /** Aim every part at the current state. */
    const aim = () => {
      const before = layout;
      layout = layoutKeyboard(data, state);
      // Only a new arrangement plays in sequence; a hover answers at once.
      const stage = `${state.openGroup}/${state.traced}`;
      const sequence = stage !== staged;
      staged = stage;
      let order = 0;
      keyMotion.forEach((key, index) => {
        const rises = layout.keys[index].lift > before.keys[index].lift;
        if (sequence) key.wait = rises ? (order += 1) * STAGGER : 0;
        if (key.wait <= 0) retone(index);
      });
      layout.marks.forEach((mark, index) => {
        marks[index].target = mark ? 1 : 0;
      });
      if (state.openGroup !== null) knobTurn.target = (state.openGroup + 1) * KNOB.turn;
      else if (state.traced === null) knobTurn.target = 0;
      if (layout.screen.main !== shownText.main || layout.screen.side !== shownText.side) {
        pastText = shownText;
        shownText = layout.screen;
        roll.value = 0;
        roll.velocity = 0;
      }
      if (reducedMotion) drawStill();
      else wake();
    };

    /** The wave a click sends through the keys around it. */
    const strike = (index: number) => {
      keyMotion.forEach((key, other) => {
        const away = Math.hypot(slots[other].x - slots[index].x, slots[other].z - slots[index].z);
        if (other === index || away > WAVE_REACH) return;
        key.kickIn = away / WAVE_SPEED;
        key.kick = WAVE_KICK * (1 - away / WAVE_REACH) ** 1.5;
      });
    };

    const onScroll = () => {
      if (reducedMotion) return;
      const box = host.getBoundingClientRect();
      const middle = (box.top + box.height / 2) / window.innerHeight;
      const next = clamp01((middle - APART_TO) / (APART_FROM - APART_TO));
      if (next === apart.target) return;
      apart.target = next;
      if (next > 0.1) letGo();
      if (visible) wake();
      else apart.value = next;
    };

    const applyFinish = () => {
      const palette = PALETTES[finish];
      light.intensity = palette.keyLight;
      rim.intensity = palette.rimLight;
      scene.environmentIntensity = palette.environment;
      for (const [material, tone] of [
        [frameMaterial, palette.frame],
        [baseMaterial, palette.base],
        [plateMaterial, palette.plate],
        [switchMaterial, palette.switch],
        [stemMaterial, palette.stem],
        [knobMaterial, palette.knob],
        [pointerMaterial, palette.pointer],
      ] as const) {
        material.color.setScalar(tone);
      }
      for (const material of [frameMaterial, baseMaterial, knobMaterial]) material.metalness = palette.metalness;
      spills.visible = palette.spill.on > 0;
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      ratio.apply();
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      fitCamera();
      onScroll();
      // Resizing clears the canvas, so draw again before the browser paints.
      draw();
    };

    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const inverse = new Matrix4();
    const surface = new Plane(new Vector3(0, 1, 0), -(KEY_REST + KEY.height));
    const box = new Box3();
    const extent = new Vector3();
    const hit = new Vector3();

    /** Aim the ray, in the keyboard's own space. */
    const aimRay = (clientX: number, clientY: number) => {
      const bounds = canvas.getBoundingClientRect();
      pointer.set(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((clientY - bounds.top) / bounds.height) * 2,
      );
      raycaster.setFromCamera(pointer, camera);
      raycaster.ray.applyMatrix4(inverse.copy(root.matrixWorld).invert());
      return raycaster.ray;
    };

    /**
     * Key under a screen position, or null. It tests where keys rest, not where
     * they are: a key that moves away would otherwise lose the hover.
     */
    const keyAt = (clientX: number, clientY: number) => {
      if (apart.value > 0.1) return null;
      const ray = aimRay(clientX, clientY);
      let nearest = Infinity;
      let found: number | null = null;
      slots.forEach((slot, index) => {
        const { lift } = layout.keys[index];
        // Reaches down to the plate, so a raised key has no gap under it.
        at.set(slot.x, KEY_REST + (KEY.height + lift) / 2, slot.z);
        box.setFromCenterAndSize(at, extent.set(slot.width, KEY.height + lift, KEY.depth));
        if (!ray.intersectBox(box, hit)) return;
        const away = hit.distanceToSquared(ray.origin);
        if (away >= nearest) return;
        nearest = away;
        found = index;
      });
      return found;
    };
    const usable = (index: number | null) =>
      index !== null && data.blocks[index].used ? index : null;

    let hovered: number | null = null;
    let hoverFrame = 0;
    let hoverEnd = 0;
    let press: { id: number; x: number; y: number; at: number; turn: number } | null = null;
    const last = { x: 0, y: 0 };

    const setHover = (block: number | null) => {
      canvas.style.cursor = dragging ? "grabbing" : block !== null ? "pointer" : reducedMotion ? "" : "grab";
      window.clearTimeout(hoverEnd);
      if (block === hovered) return;
      const apply = () => {
        hovered = block;
        options.onHover?.(block);
      };
      if (block === null) hoverEnd = window.setTimeout(apply, HOVER_GRACE_MS);
      else apply();
    };
    /** Raise the keys under the hand, and lean toward it. */
    const follow = (clientX: number, clientY: number) => {
      if (reducedMotion || apart.value > 0.1) return;
      const point = aimRay(clientX, clientY).intersectPlane(surface, hit);
      keyMotion.forEach((key, index) => {
        const away = point ? Math.hypot(point.x - slots[index].x, point.z - slots[index].z) : Infinity;
        key.hill = smooth(clamp01(1 - away / HILL_REACH)) * HILL_LIFT;
      });
      leanX.target = -pointer.y * LEAN;
      leanZ.target = -pointer.x * LEAN;
      wake();
    };
    const letGo = () => {
      for (const key of keyMotion) key.hill = 0;
      leanX.target = 0;
      leanZ.target = 0;
      wake();
    };
    const release = () => {
      if (pressed === null) return;
      pressed = null;
      wake();
    };
    const endDrag = () => {
      press = null;
      release();
      if (!dragging) return;
      dragging = false;
      turn.target = 0;
      wake();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, turn: turn.value };
      if (reducedMotion) return;
      pressed = keyAt(event.clientX, event.clientY);
      if (pressed !== null) keyMotion[pressed].wait = 0;
      wake();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (press && event.pointerId === press.id && !reducedMotion) {
        const dx = event.clientX - press.x;
        if (!dragging && Math.abs(dx) >= CLICK_SLOP && Math.abs(dx) > Math.abs(event.clientY - press.y)) {
          dragging = true;
          // From here on, so passing the threshold does not jump.
          press.x = event.clientX;
          press.at = event.timeStamp;
          press.turn = turn.value;
          canvas.setPointerCapture(event.pointerId);
          release();
          letGo();
          setHover(null);
        }
        if (dragging) {
          // Undo the resistance first, so a catch mid-swing starts in place.
          const start = Math.atanh(Math.max(-0.99, Math.min(0.99, press.turn / TURN_LIMIT)));
          const pull = ((event.clientX - press.x) * TURN_PER_PIXEL) / TURN_LIMIT;
          const next = TURN_LIMIT * Math.tanh(start + pull);
          const seconds = Math.max(0.004, (event.timeStamp - press.at) / 1000);
          // Hand the spring the speed of the hand, so letting go is seamless.
          turn.velocity = turn.velocity * 0.6 + ((next - turn.value) / seconds) * 0.4;
          press.at = event.timeStamp;
          turn.value = next;
          turn.target = next;
          wake();
          return;
        }
      }
      if (event.pointerType !== "mouse") return;
      last.x = event.clientX;
      last.y = event.clientY;
      hoverFrame ||= requestAnimationFrame(() => {
        hoverFrame = 0;
        if (disposed || dragging) return;
        setHover(usable(keyAt(last.x, last.y)));
        follow(last.x, last.y);
      });
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      const still = Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP;
      const held = event.timeStamp - press.at > 80;
      if (dragging && held) turn.velocity = 0;
      const click = !dragging && still;
      const key = keyAt(event.clientX, event.clientY);
      endDrag();
      if (click) {
        if (key !== null && !reducedMotion) {
          // A quick tap still shows the key going down.
          keyMotion[key].lift.velocity = Math.min(keyMotion[key].lift.velocity, -4.5);
          strike(key);
          wake();
        }
        // A key without work to show only moves.
        if (key === null || usable(key) !== null) options.onPick?.(key);
      }
      if (event.pointerType === "mouse") setHover(usable(key));
    };
    const onPointerLeave = () => {
      cancelAnimationFrame(hoverFrame);
      hoverFrame = 0;
      if (dragging) return;
      press = null;
      release();
      letGo();
      setHover(null);
    };

    const onVisibility = () => (document.hidden ? sleep() : wake());
    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (disposed) return;
      view.dispose();
      options.onFail?.();
    };

    applyFinish();
    onScroll();
    apart.value = apart.target;
    place();
    paintScreen();
    await renderer.compileAsync(scene, camera);
    host.append(canvas);
    resize();
    setupMs = performance.now() - started;
    // Not `rest`: a frame may be waiting, and dropping it would let it outlive the view.
    report();

    const resizer = new ResizeObserver(resize);
    resizer.observe(host);
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
      else sleep();
    });
    watcher.observe(host);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("pointerleave", onPointerLeave);

    const view: KeyboardView = {
      setState(next) {
        state = next;
        aim();
      },
      setFinish(next) {
        finish = next;
        applyFinish();
        // Colors change at once: the theme wipe photographs the page right after.
        keyMotion.forEach((_, index) => retone(index));
        for (const item of tones) {
          item.value = item.target;
          item.velocity = 0;
        }
        draw();
      },
      setReducedMotion(next) {
        reducedMotion = next;
        if (!next) {
          onScroll();
          return;
        }
        endDrag();
        letGo();
        turn.target = 0;
        apart.target = 0;
        drawStill();
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        sleep();
        cancelAnimationFrame(hoverFrame);
        window.clearTimeout(hoverEnd);
        resizer.disconnect();
        watcher.disconnect();
        window.removeEventListener("scroll", onScroll);
        document.removeEventListener("visibilitychange", onVisibility);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        destroyRenderer();
      },
    };
    return view;
  } catch (error) {
    destroyRenderer();
    throw error;
  }
}
