import {
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { smoothDamp } from "../../lib/spring";
import type { ColorMode } from "../../lib/theme";
import { BLOCKS, SHAPES, type CompanionShape } from "./companion-shapes";
import { createRatioGuard } from "./ratio-guard";
import { createRenderer, createStudio, tileSegments } from "./studio";

export type CompanionView = {
  readonly setMode: (mode: ColorMode) => void;
  /** Ignores the pointer while something covers the page. */
  readonly setCovered: (covered: boolean) => void;
  readonly dispose: () => void;
};

type Pose = readonly [x: number, y: number, z: number];

/**
 * Where the object stops. `from` is the element whose arrival starts the
 * change; the object then fills the first of the `slots` that is laid out.
 * `pose` turns it by how far the section has travelled (0 to 1).
 */
type Station = {
  readonly from: string;
  readonly slots: readonly string[];
  readonly shape: keyof typeof SHAPES;
  readonly pose: (travel: number) => Pose;
  /** How much it leans toward the pointer. */
  readonly lean: number;
  /** Where the change to it runs, if not in the usual band. */
  readonly band?: readonly [start: number, end: number];
  /** Tones swapped: a shape drawn dark on light becomes light on dark. */
  readonly ink?: boolean;
  /** Sits on a dark panel in both color modes. */
  readonly night?: boolean;
};

const reelPose = (travel: number): Pose => [-0.18, -0.5, -travel * 9];

const STATIONS: readonly Station[] = [
  { from: ".hero-section", slots: ['[data-companion-slot="hero"]'], shape: "dial", lean: 0.48, pose: (t) => [-0.2, 0.3, -t * 3.2] },
  { from: "#work", slots: ['[data-companion-slot="work"]'], shape: "filmReel", lean: 1, night: true, pose: reelPose },
  { from: ".work-reel", slots: ['[data-companion-slot="reel"]'], shape: "filmReel", lean: 1, night: true, band: [0.36, 0.02], pose: (t) => reelPose(t * 3) },
  { from: "#skills", slots: ['[data-companion-slot="skills"]', ".keyboard-stage"], shape: "braces", lean: 0.3, pose: (t) => [0, (t - 0.5) * 0.24, 0] },
  { from: "#about", slots: ['[data-companion-slot="about"]'], shape: "globe", lean: 1, pose: (t) => [0.22, t * 3.4, 0] },
  { from: "#experience", slots: ['[data-companion-slot="experience"]'], shape: "staircase", lean: 1, pose: (t) => [0.39, t * 6, 0] },
  { from: "#education", slots: ['[data-companion-slot="education"]'], shape: "cap", lean: 1, pose: (t) => [0.5, -1.15 + t * 1.3, 0.06] },
  { from: "#contact", slots: [".finale-bubble"], shape: "bubble", lean: 0.12, night: true, band: [0.6, 0.2], pose: () => [0, 0, 0] },
  { from: ".site-footer", slots: ['[data-companion-slot="footer"]'], shape: "monogram", lean: 1, band: [0.55, 0.25], night: true, ink: true, pose: (t) => [0.08, -1.2 * (1 - smooth(t * 2.4)), 0] },
];

/** A change of shape runs while the next section's top crosses this band. */
const CHANGE_BAND = [0.74, 0.32] as const;
/** Share of a change by which the last block trails the first. */
const STAGGER = 0.32;

const FOV = 24;
/** This canvas covers the screen, so it stays below double density there. */
const LARGE_CANVAS = 700_000;
const LARGE_RATIO = 1.5;
const LONGEST_FRAME = 1 / 30;

const MORPH_TIME = 0.17;
const TURN_TIME = 0.21;
const LEAN_TIME = 0.4;
const GROW_TIME = 0.55;
/** Offsets of single blocks, in pixels: a slightly loose spring. */
const STIFFNESS = 95;
const DAMPING = 12.5;
const HOVER_REACH = 105;
const HOVER_PUSH = 20;
const BURST_SPEED = 1050;
const CLICK_REACH = 26;
const INTERACTIVE = "a, button, input, textarea, select, label, summary, [role='button'], .reel-canvas, .site-header, [aria-modal='true']";

const LOOKS = {
  light: { key: 1.8, rim: 0.92, environment: 0.95 },
  dark: { key: 1.55, rim: 1.9, environment: 0.85 },
} as const;
/** Darkest and lightest block, on light and on dark surfaces. */
const TONES = { light: [0.012, 0.78], dark: [0.09, 0.86] } as const;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The same scatter on every visit. */
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return value - Math.floor(value);
};

type Follower = { value: number; velocity: number; target: number };
const follower = (value = 0): Follower => ({ value, velocity: 0, target: value });

/**
 * One object that lives behind the text for the length of the homepage and
 * rebuilds itself for every section. Scroll decides which shape and place
 * it has, so it runs backwards as well; springs only soften the way there.
 * Blocks move aside for the pointer and burst apart on a click. It never
 * moves on its own and stops drawing at rest.
 */
export async function createCompanionView(
  host: HTMLElement,
  options: { readonly mode: ColorMode; readonly onFail: () => void },
): Promise<CompanionView> {
  const renderer = createRenderer(document.createElement("canvas"), true);
  const canvas = renderer.domElement;
  const abort = new AbortController();
  const { signal } = abort;
  const environment = createStudio(renderer);
  const geometry = new RoundedBoxGeometry(1, 1, 1, tileSegments(), 0.14);
  const material = new MeshStandardMaterial({ metalness: 0.58, roughness: 0.41, envMap: environment.texture });
  const mesh = new InstancedMesh(geometry, material, BLOCKS);
  const destroy = () => {
    abort.abort();
    mesh.dispose();
    geometry.dispose();
    material.dispose();
    environment.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    let mode = options.mode;
    let covered = false;
    let disposed = false;
    let width = 0;
    let height = 0;
    const scene = new Scene();
    const camera = new PerspectiveCamera(FOV, 1, 10, 10_000);
    const key = new DirectionalLight(0xffffff, 1);
    key.position.set(-0.6, 1, 0.9);
    const rim = new DirectionalLight(0xffffff, 1);
    rim.position.set(0.9, 0.2, -0.5);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, new Color());
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh, key, rim);
    canvas.className = "companion-canvas";

    const applyMode = () => {
      const look = LOOKS[mode];
      key.intensity = look.key;
      rim.intensity = look.rim;
      material.envMapIntensity = look.environment;
    };

    /* ---- Where it is ---- */

    type Stop = Station & {
      readonly anchor: HTMLElement;
      readonly slots: readonly string[];
      slot: HTMLElement;
      built: { shape: CompanionShape; width: number; height: number } | null;
    };
    let stops: Stop[] = [];
    const isLaidOut = (element: HTMLElement) => element.offsetWidth > 0 && element.offsetHeight > 0;
    /** Slots come and go with the breakpoints. */
    const findStops = () => {
      stops = STATIONS.flatMap((station): Stop[] => {
        const anchor = document.querySelector<HTMLElement>(station.from);
        const slot = station.slots
          .map((selector) => document.querySelector<HTMLElement>(selector))
          .find((element) => element && isLaidOut(element));
        if (!anchor || !slot) return [];
        const old = stops.find((stop) => stop.from === station.from);
        return [{ ...station, anchor, slot, built: old?.built ?? null }];
      });
    };
    /** Center and half height of a slot; its shape is built for that size. */
    const placeOf = (stop: Stop) => {
      const box = stop.slot.getBoundingClientRect();
      const free = stop.shape === "bubble" || stop.shape === "braces";
      // Other shapes are about as wide as tall and have to fit both ways.
      const wide = stop.shape === "monogram" ? 1.45 : 1;
      const half = free ? box.height / 2 : Math.min(box.height, box.width / wide) / 2;
      if (!stop.built || Math.abs(stop.built.width - box.width) > 1 || Math.abs(stop.built.height - box.height) > 1) {
        const shape = SHAPES[stop.shape]({ aspect: box.width / box.height, pixel: 2 / box.height });
        stop.built = { shape, width: box.width, height: box.height };
      }
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, half, shape: stop.built.shape };
    };
    // Keep framing shapes quieter than the screenshots and contact text.
    const toneOf = (stop: Stop, shape: CompanionShape, k: number) => {
      const tone = stop.ink ? 1 - shape.tone[k] : shape.tone[k];
      if (stop.shape === "filmReel") return tone * 0.55;
      if (stop.shape === "dial") return mix(0.36, tone, 0.55);
      return tone;
    };
    const travelOf = (stop: Stop) => {
      const box = stop.anchor.getBoundingClientRect();
      return clamp01((height - box.top) / (height + box.height));
    };

    /* ---- Motion ---- */

    /** Position along the stations: 2.4 is 40% of the way from the third to the fourth. */
    const stage = follower();
    const leanX = follower();
    const leanY = follower();
    const grow = follower();
    grow.target = 1;
    const turn = [follower(), follower(), follower()];
    let turned = false;
    const offset = new Float32Array(BLOCKS * 3);
    const speed = new Float32Array(BLOCKS * 3);
    const spin = new Float32Array(BLOCKS);
    const spinSpeed = new Float32Array(BLOCKS);
    const rest = new Float32Array(BLOCKS * 3);
    const pointer = { x: 0, y: 0, on: false };
    let night = 0;
    let frame = 0;
    let previous = 0;
    let fresh = true;
    let blank = false;

    const aim = () => {
      const end = document.documentElement.scrollHeight - height;
      let next = 0;
      for (const { anchor, band = CHANGE_BAND } of stops.slice(1)) {
        const top = anchor.getBoundingClientRect().top;
        // The last sections may never reach the end of the band on a tall screen.
        const last = Math.max(band[1] * height, top + window.scrollY - end);
        const first = Math.max(band[0] * height, last + 1);
        next += clamp01((first - top) / (first - last));
      }
      stage.target = next;
    };

    const body = new Quaternion();
    const euler = new Euler();
    const local = new Quaternion();
    const other = new Quaternion();
    const twist = new Quaternion();
    const point = new Vector3();
    const size = new Vector3();
    const matrix = new Matrix4();
    const color = new Color();
    const axis = new Vector3();

    const draw = (dt: number) => {
      const at = Math.max(0, Math.min(stops.length - 1, stage.value));
      const index = Math.min(stops.length - 2, Math.floor(at));
      const share = at - index;
      const from = stops[index];
      const to = stops[index + 1];
      const a = placeOf(from);
      const b = placeOf(to);
      const eased = smooth(share);
      const x = mix(a.x, b.x, eased) - width / 2;
      const y = height / 2 - mix(a.y, b.y, eased);
      const half = mix(a.half, b.half, eased);
      const poseA = from.pose(travelOf(from));
      const poseB = to.pose(travelOf(to));
      let moving = false;
      turn.forEach((item, side) => {
        item.target = mix(poseA[side], poseB[side], eased);
        if (!turned) item.value = item.target;
        else if (follow(item, TURN_TIME, dt)) moving = true;
      });
      turned = true;
      const lean = mix(from.lean, to.lean, eased);
      euler.set(turn[0].value + leanY.value * 0.3 * lean, turn[1].value + leanX.value * 0.5 * lean, turn[2].value);
      body.setFromEuler(euler);
      night = mode === "dark" ? 1 : mix(Number(from.night ?? false), Number(to.night ?? false), eased);

      // Nothing to see: one empty picture, then no drawing until it returns.
      const reach = half * 2.4 * Math.max(1, width / Math.max(1, height)) + 200;
      const away = Math.abs(y) > height / 2 + reach;

      // The same shape in a new place just moves there.
      const travels = from.shape === to.shape;
      for (let k = 0; k < BLOCKS; k += 1) {
        const trail = k / BLOCKS;
        const t = smooth(share * (1 + STAGGER) - trail * STAGGER);
        const p = k * 3;
        const q = k * 4;
        const [pa, pb] = [a.shape.position, b.shape.position];
        point.set(mix(pa[p], pb[p], t), mix(pa[p + 1], pb[p + 1], t), mix(pa[p + 2], pb[p + 2], t));
        // On the way, every block swings out on its own arc.
        const swing = travels ? 0 : Math.sin(t * Math.PI);
        if (swing > 0.001) {
          const angle = noise(k) * Math.PI * 2;
          const far = swing * (0.08 + 0.19 * noise(k + 500));
          point.x += Math.cos(angle) * far;
          point.y += Math.sin(angle) * far;
          point.z += (noise(k + 900) - 0.5) * swing * 0.65;
        }
        const born = smooth(grow.value * 1.7 - trail * 0.7);
        point.multiplyScalar(half * (1 + (1 - born) * 0.7)).applyQuaternion(body);
        rest[p] = point.x + x;
        rest[p + 1] = point.y + y;
        rest[p + 2] = point.z;

        local.fromArray(a.shape.rotation, q).slerp(other.fromArray(b.shape.rotation, q), t);
        axis.set(noise(k + 40) - 0.5, noise(k + 80) - 0.5, noise(k + 120) - 0.5).normalize();
        twist.setFromAxisAngle(axis, swing * 1.65 + spin[k]);
        local.premultiply(body).multiply(twist);

        if (stepBlock(k, half, dt)) moving = true;
        const push = Math.min(1, Math.hypot(offset[p], offset[p + 1], offset[p + 2]) / 60);
        point.set(rest[p] + offset[p], rest[p + 1] + offset[p + 1], rest[p + 2] + offset[p + 2]);
        const [sa, sb] = [a.shape.size, b.shape.size];
        size
          .set(mix(sa[p], sb[p], t), mix(sa[p + 1], sb[p + 1], t), mix(sa[p + 2], sb[p + 2], t))
          .multiplyScalar(half * born * (1 + push * 0.3));
        mesh.setMatrixAt(k, matrix.compose(point, local, size));

        const tone = mix(toneOf(from, a.shape, k), toneOf(to, b.shape, k), t);
        const dark = mix(TONES.light[0], TONES.dark[0], night);
        const light = mix(TONES.light[1], TONES.dark[1], night);
        const level = mix(dark, light, tone);
        // Blocks the pointer pushes take the opposite tone.
        color.setScalar(mix(level, mix(light, dark, tone), push * 0.55));
        mesh.setColorAt(k, color);
      }
      if (away && blank) return moving;
      blank = away;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      renderer.render(scene, camera);
      return moving;
    };

    function follow(item: Follower, time: number, dt: number) {
      if (item.value === item.target && item.velocity === 0) return false;
      if (dt === 0) return true;
      item.value = smoothDamp(item.value, item.target, item, time, dt);
      if (Math.abs(item.value - item.target) < 2e-4 && Math.abs(item.velocity) < 2e-3) {
        item.value = item.target;
        item.velocity = 0;
        return false;
      }
      return true;
    }

    /** One block's own offset: pushed by the pointer, pulled back by a spring. */
    function stepBlock(k: number, half: number, dt: number) {
      const p = k * 3;
      let goalX = 0;
      let goalY = 0;
      let goalZ = 0;
      if (pointer.on) {
        const dx = rest[p] - pointer.x;
        const dy = rest[p + 1] - pointer.y;
        const distance = Math.hypot(dx, dy) || 1;
        const reach = Math.min(HOVER_REACH, half * 0.75);
        if (distance < reach) {
          const strength = (1 - distance / reach) ** 2 * HOVER_PUSH * Math.min(1, half / 130);
          goalX = (dx / distance) * strength;
          goalY = (dy / distance) * strength;
          goalZ = strength * 1.6;
        }
      }
      let moving = false;
      [goalX, goalY, goalZ].forEach((goal, side) => {
        const i = p + side;
        if (dt > 0) {
          speed[i] += ((goal - offset[i]) * STIFFNESS - speed[i] * DAMPING) * dt;
          offset[i] += speed[i] * dt;
        }
        if (Math.abs(goal - offset[i]) < 0.03 && Math.abs(speed[i]) < 0.6) {
          offset[i] = goal;
          speed[i] = 0;
        } else moving = true;
      });
      if (dt > 0) {
        spinSpeed[k] += (-spin[k] * 34 - spinSpeed[k] * 7.5) * dt;
        spin[k] += spinSpeed[k] * dt;
      }
      if (Math.abs(spin[k]) < 1e-3 && Math.abs(spinSpeed[k]) < 1e-2) {
        spin[k] = 0;
        spinSpeed[k] = 0;
      } else moving = true;
      return moving;
    }

    const guard = createRatioGuard((ratio) => {
      const large = width * height > LARGE_CANVAS;
      renderer.setPixelRatio(large ? Math.min(ratio, LARGE_RATIO) : ratio);
    });

    const tick = (now: number) => {
      if (!fresh) guard.sample(now - previous);
      fresh = false;
      const dt = Math.min((now - previous) / 1000, LONGEST_FRAME);
      previous = now;
      const steps = [
        follow(stage, MORPH_TIME, dt),
        follow(leanX, LEAN_TIME, dt),
        follow(leanY, LEAN_TIME, dt),
        follow(grow, GROW_TIME, dt),
      ];
      const moving = draw(dt) || steps.includes(true);
      frame = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame || disposed || document.hidden || stops.length < 2) return;
      previous = performance.now();
      fresh = true;
      frame = requestAnimationFrame(tick);
    };
    const sleep = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const measure = () => {
      const [nextWidth, nextHeight] = [host.clientWidth, host.clientHeight];
      if (!nextWidth || !nextHeight) return;
      if (nextWidth !== width || nextHeight !== height) {
        [width, height] = [nextWidth, nextHeight];
        guard.apply();
        renderer.setSize(width, height, false);
        // One unit is one pixel on the plane the object stands on.
        const distance = height / 2 / Math.tan((FOV * Math.PI) / 360);
        camera.aspect = width / height;
        camera.position.z = distance;
        camera.near = distance / 4;
        camera.far = distance * 2;
        camera.updateProjectionMatrix();
        blank = false;
      }
      findStops();
      if (stops.length < 2) return;
      aim();
      draw(0);
      wake();
    };

    /* ---- Pointer ---- */

    const toScene = (event: PointerEvent | MouseEvent) => {
      pointer.x = event.clientX - width / 2;
      pointer.y = height / 2 - event.clientY;
    };
    const nearest = () => {
      let best = Infinity;
      for (let p = 0; p < BLOCKS * 3; p += 3) {
        best = Math.min(best, Math.hypot(rest[p] - pointer.x, rest[p + 1] - pointer.y));
      }
      return best;
    };
    const isFree = (target: EventTarget | null) =>
      target instanceof Element &&
      !target.closest(INTERACTIVE) &&
      // The other scenes show this cursor over their own objects.
      !(target instanceof HTMLCanvasElement && target.style.cursor === "pointer");

    window.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerType !== "mouse" || covered) return;
        toScene(event);
        pointer.on = true;
        leanX.target = event.clientX / width - 0.5;
        leanY.target = event.clientY / height - 0.5;
        wake();
      },
      { signal, passive: true },
    );
    const leave = () => {
      if (!pointer.on) return;
      pointer.on = false;
      leanX.target = 0;
      leanY.target = 0;
      wake();
    };
    document.documentElement.addEventListener("pointerleave", leave, { signal });
    window.addEventListener(
      "click",
      (event) => {
        // Keyboard clicks have no place on the screen.
        if (covered || event.detail === 0 || !isFree(event.target)) return;
        if (!window.getSelection()?.isCollapsed) return;
        toScene(event);
        if (nearest() > CLICK_REACH) return;
        for (let k = 0; k < BLOCKS; k += 1) {
          const p = k * 3;
          const dx = rest[p] - pointer.x;
          const dy = rest[p + 1] - pointer.y;
          const distance = Math.hypot(dx, dy) || 1;
          const force = BURST_SPEED * (0.35 + 0.65 * Math.exp(-distance / 160)) * (0.6 + 0.8 * noise(k + 7));
          speed[p] += (dx / distance) * force;
          speed[p + 1] += (dy / distance) * force;
          speed[p + 2] += (noise(k + 21) - 0.3) * force;
          spinSpeed[k] += (noise(k + 33) > 0.5 ? 1 : -1) * (10 + 14 * noise(k + 55));
        }
        wake();
      },
      { signal },
    );

    /* ---- Start ---- */

    applyMode();
    host.append(canvas);
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        if (!disposed) options.onFail();
      },
      { signal },
    );
    window.addEventListener(
      "scroll",
      () => {
        if (stops.length < 2) return;
        aim();
        wake();
      },
      { signal, passive: true },
    );
    document.addEventListener("visibilitychange", () => (document.hidden ? sleep() : wake()), { signal });
    const resizer = new ResizeObserver(measure);
    resizer.observe(host);
    // Late fonts and pictures move the slots.
    resizer.observe(document.body);
    measure();
    // A page opened halfway down starts with the shape that belongs there.
    stage.value = stage.target;
    turned = false;
    await renderer.compileAsync(scene, camera);
    signal.throwIfAborted();

    return {
      setMode(next) {
        if (next === mode) return;
        mode = next;
        applyMode();
        blank = false;
        if (stops.length > 1) draw(0);
      },
      setCovered(next) {
        covered = next;
        if (next) leave();
      },
      dispose() {
        disposed = true;
        sleep();
        resizer.disconnect();
        destroy();
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
