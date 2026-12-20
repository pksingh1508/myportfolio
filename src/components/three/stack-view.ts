import {
  BatchedMesh,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { smoothDamp } from "../../lib/spring";
import type { StackData } from "../../lib/stack-data";
import { createLabelAtlas } from "./stack-labels";
import { BLOCK, GAP_OPEN, GAP_SHUT, layoutStack, PLATE, type StackState } from "./stack-layout";
import { PALETTES, type StackFinish } from "./stack-palette";

export type StackStats = {
  readonly calls: number;
  readonly triangles: number;
  /** Frames drawn since mount; it must stop rising once the stack rests. */
  readonly frames: number;
  readonly setupMs: number;
  readonly frameMs: number;
};

export type StackViewOptions = {
  readonly data: StackData;
  readonly state: StackState;
  readonly finish: StackFinish;
  readonly reducedMotion: boolean;
  /** Called each time the stack comes to rest. */
  readonly onRest?: (stats: StackStats) => void;
  readonly onFail?: () => void;
};

export type StackView = {
  setState: (state: StackState) => void;
  setFinish: (finish: StackFinish) => void;
  setReducedMotion: (reduced: boolean) => void;
  dispose: () => void;
};

/** A sprung value that can wait before it follows a new target. */
type Follower = { value: number; velocity: number; target: number };

const VIEW_DIRECTION = new Vector3(7, 7.6, 12).normalize();
const FIELD_OF_VIEW = 26;
const FRAMING = 1.03;
/** Response times in seconds: layers lead, blocks follow, color is quickest. */
const PLATE_TIME = 0.34;
const BLOCK_TIME = 0.26;
const TONE_TIME = 0.16;
const CAMERA_TIME = 0.5;
/** Narrower canvases move in on the open layer; its labels are too small otherwise. */
const COMPACT_WIDTH = 480;
const COMPACT_HEIGHT = 0.64;
const COMPACT_FOLLOW = 0.8;
const STAGGER = 0.02;
const LONGEST_FRAME = 1 / 30;
/** Where a block sliding forward starts to leave its plate. */
const EDGE = PLATE.depth / 2 - BLOCK.depth / 2;

/** Lets the page paint between setup steps, so none of them stalls a scroll. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const follower = (value: number): Follower => ({ value, velocity: 0, target: value });

/** Softboxes around the object: the rounded edges reflect them as clean lines. */
function createStudio(renderer: WebGLRenderer) {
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

function createShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    // alphaMap reads brightness, so the empty area has to be black.
    context.fillRect(0, 0, 256, 256);
    context.filter = "blur(22px)";
    context.fillStyle = "#fff";
    context.fillRect(64, 64, 128, 128);
  }
  return new CanvasTexture(canvas);
}

/**
 * The Stack in raw Three.js. Nothing moves on its own: a new state sets
 * targets, springs carry the parts there, and the frame loop then stops.
 */
export async function createStackView(
  host: HTMLElement,
  options: StackViewOptions,
): Promise<StackView> {
  const { data } = options;
  let { state, finish, reducedMotion } = options;
  const started = performance.now();
  const coarse = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768;
  const disposables: { dispose: () => void }[] = [];
  const own = <T extends BufferGeometry | Material | Texture>(resource: T) => {
    disposables.push(resource);
    return resource;
  };

  // Made here, not in JSX: a disposed context cannot be reused by a remount.
  const canvas = document.createElement("canvas");
  canvas.className = "stack-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });

  const destroyRenderer = () => {
    disposables.forEach((resource) => resource.dispose());
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  };

  try {
    const atlas = await createLabelAtlas(
      data.blocks.map((block) => block.label),
      coarse ? 1280 : 2048,
      Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    );
    own(atlas.texture);
    await breathe();

    const scene = new Scene();
    const studio = createStudio(renderer);
    disposables.push(studio);
    await breathe();
    scene.environment = studio.texture;
    const key = new DirectionalLight(0xffffff);
    key.position.set(-4, 9, 6);
    scene.add(key);
    const sweep = new DirectionalLight(0xffffff);
    sweep.position.set(-6, 3, -5);
    scene.add(sweep);
    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 100);
    const root = new Group();
    scene.add(root);

    const shadowTexture = own(createShadowTexture());
    const shadowMaterial = own(
      new MeshBasicMaterial({
        color: 0x000000,
        alphaMap: shadowTexture,
        transparent: true,
        depthWrite: false,
      }),
    );
    const shadow = new Mesh(
      own(new PlaneGeometry(PLATE.width * 2, PLATE.depth * 2).rotateX(-Math.PI / 2)),
      shadowMaterial,
    );
    root.add(shadow);

    const contactMaterial = own(shadowMaterial.clone());
    const contacts = new InstancedMesh(
      own(new PlaneGeometry(BLOCK.width * 2, BLOCK.depth * 2).rotateX(-Math.PI / 2)),
      contactMaterial,
      data.blocks.length,
    );
    const plateMaterial = own(new MeshStandardMaterial({ roughness: 0.5 }));
    const blockMaterial = own(new MeshStandardMaterial({ roughness: 0.4 }));
    const plates = new InstancedMesh(
      own(new RoundedBoxGeometry(PLATE.width, PLATE.height, PLATE.depth, 3, PLATE.radius)),
      plateMaterial,
      data.groups.length,
    );
    const blocks = new InstancedMesh(
      own(new RoundedBoxGeometry(BLOCK.width, BLOCK.height, BLOCK.depth, 3, BLOCK.radius)),
      blockMaterial,
      data.blocks.length,
    );
    const labels = new BatchedMesh(
      data.blocks.length,
      data.blocks.length * 4,
      data.blocks.length * 6,
      own(new MeshBasicMaterial({ map: atlas.texture, transparent: true, depthWrite: false })),
    );
    disposables.push(plates, blocks, labels, contacts);
    // The whole object is always in frame, so culling would only cost time.
    for (const mesh of [plates, blocks, labels, contacts]) mesh.frustumCulled = false;
    labels.perObjectFrustumCulled = false;
    labels.sortObjects = false;
    data.blocks.forEach((_, index) => {
      const [left, bottom, width, height] = atlas.cell(index);
      const face = new PlaneGeometry(BLOCK.width, BLOCK.width * atlas.ratio)
        .rotateX(-Math.PI / 2)
        .translate(0, BLOCK.height / 2 + 0.003, 0);
      const uv = face.getAttribute("uv");
      for (let corner = 0; corner < 4; corner += 1) {
        uv.setXY(corner, left + uv.getX(corner) * width, bottom + uv.getY(corner) * height);
      }
      labels.addInstance(labels.addGeometry(face));
      face.dispose();
    });
    contacts.renderOrder = 1;
    labels.renderOrder = 2;
    root.add(plates, contacts, blocks, labels);

    let layout = layoutStack(data, state);
    const plateMotion = layout.plates.map((pose) => ({
      y: follower(pose.y),
      tone: follower(PALETTES[finish].plate[pose.tone]),
      wait: 0,
    }));
    const blockMotion = layout.blocks.map((pose) => ({
      x: follower(pose.x),
      lift: follower(pose.lift),
      z: follower(pose.z),
      tone: follower(PALETTES[finish].block[pose.tone]),
      label: follower(PALETTES[finish].label[pose.tone]),
      wait: 0,
    }));
    const distance = follower(0);
    /** Height the camera looks at. */
    const focusY = follower(0);
    const followers = [
      ...plateMotion.flatMap((item) => [item.y, item.tone]),
      ...blockMotion.flatMap((item) => [item.x, item.lift, item.z, item.tone, item.label]),
      distance,
      focusY,
    ];

    const matrix = new Matrix4();
    const color = new Color();
    const right = new Vector3();
    const up = new Vector3();
    let frame = 0;
    let previous = 0;
    let frames = 0;
    let setupMs = 0;
    let frameMs = 0;
    let visible = true;
    let disposed = false;

    /** Aim the camera so the layout's bounding box fills the canvas. */
    const fitCamera = () => {
      const { x, z } = layout.bounds;
      const open = layout.plates.find((pose) => pose.tone === "active");
      const close = open !== undefined && host.clientWidth < COMPACT_WIDTH;
      const y = layout.bounds.y * (close ? COMPACT_HEIGHT : 1);
      focusY.target = close ? open.y * COMPACT_FOLLOW : layout.center;
      right.set(0, 1, 0).cross(VIEW_DIRECTION).normalize();
      up.copy(VIEW_DIRECTION).cross(right);
      const reach = (axis: Vector3) =>
        Math.abs(axis.x) * x + Math.abs(axis.y) * y + Math.abs(axis.z) * z;
      const slope = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
      distance.target =
        Math.max(reach(up) / slope, reach(right) / (slope * camera.aspect)) * FRAMING +
        reach(VIEW_DIRECTION) * 0.5;
    };

    const place = () => {
      // Less light reaches a layer the closer the one above it sits.
      const light = plateMotion.map((plate, index) => {
        if (index === 0) return 1;
        const clearance = plateMotion[index - 1].y.value - plate.y.value;
        const open = Math.min(1, Math.max(0, (clearance - GAP_SHUT) / (GAP_OPEN - GAP_SHUT)));
        const { shade } = PALETTES[finish];
        return shade + (1 - shade) * Math.sqrt(open);
      });
      plateMotion.forEach((plate, index) => {
        plates.setMatrixAt(index, matrix.makeTranslation(0, plate.y.value, 0));
        plates.setColorAt(index, color.setScalar(plate.tone.value * light[index]));
      });
      const rest = (PLATE.height + BLOCK.height) / 2;
      blockMotion.forEach((block, index) => {
        const plate = plateMotion[data.blocks[index].group].y.value;
        matrix.makeTranslation(block.x.value, plate + rest + block.lift.value, block.z.value);
        blocks.setMatrixAt(index, matrix);
        labels.setMatrixAt(index, matrix);
        // A traced block has left its plate and the shade with it.
        const out = Math.min(1, Math.max(0, (block.z.value - EDGE) / (PLATE.depth / 2 - EDGE)));
        const lit = light[data.blocks[index].group];
        blocks.setColorAt(index, color.setScalar(block.tone.value * (lit + (1 - lit) * out)));
        matrix.makeScale(1 - out, 1, 1 - out);
        matrix.setPosition(block.x.value, plate + PLATE.height / 2 + 0.004, block.z.value);
        contacts.setMatrixAt(index, matrix);
        labels.setColorAt(index, color.setScalar(block.label.value));
      });
      for (const mesh of [plates, blocks, contacts]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      shadow.position.y = plateMotion[plateMotion.length - 1].y.value - 0.35;
      camera.position.copy(VIEW_DIRECTION).multiplyScalar(distance.value);
      camera.position.y += focusY.value;
      camera.lookAt(0, focusY.value, 0);
    };

    const draw = () => {
      const before = performance.now();
      place();
      renderer.render(scene, camera);
      frames += 1;
      frameMs = performance.now() - before;
    };

    const rest = () => {
      frame = 0;
      options.onRest?.({
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        frames,
        setupMs,
        frameMs,
      });
    };

    const snap = () => {
      for (const item of followers) {
        item.value = item.target;
        item.velocity = 0;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - previous) / 1000, LONGEST_FRAME);
      previous = now;
      let moving = false;
      const step = (item: Follower, time: number) => {
        if (item.value === item.target && item.velocity === 0) return;
        item.value = smoothDamp(item.value, item.target, item, time, dt);
        if (Math.abs(item.value - item.target) < 1e-3 && Math.abs(item.velocity) < 1e-2) {
          item.value = item.target;
          item.velocity = 0;
        } else {
          moving = true;
        }
      };
      layout.plates.forEach((pose, index) => {
        const plate = plateMotion[index];
        if (plate.wait > 0) {
          plate.wait -= dt;
          moving = true;
        } else {
          plate.y.target = pose.y;
        }
        step(plate.y, PLATE_TIME);
        step(plate.tone, TONE_TIME);
      });
      layout.blocks.forEach((pose, index) => {
        const block = blockMotion[index];
        if (block.wait > 0) {
          block.wait -= dt;
          moving = true;
        } else {
          block.x.target = pose.x;
          block.lift.target = pose.lift;
          block.z.target = pose.z;
        }
        step(block.x, BLOCK_TIME);
        step(block.lift, BLOCK_TIME);
        step(block.z, BLOCK_TIME);
        step(block.tone, TONE_TIME);
        step(block.label, TONE_TIME);
      });
      step(distance, CAMERA_TIME);
      step(focusY, CAMERA_TIME);
      draw();
      if (moving) frame = requestAnimationFrame(tick);
      else rest();
    };

    const wake = () => {
      if (frame || disposed || !visible || document.hidden) return;
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const sleep = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    /** Aim every part at the current layout; `instant` skips the springs. */
    const aim = (instant: boolean) => {
      layout = layoutStack(data, state);
      const palette = PALETTES[finish];
      const traced = state.traced !== null;
      const focus = layout.plates.findIndex((pose) => pose.tone === "active");
      layout.plates.forEach((pose, index) => {
        plateMotion[index].wait = focus < 0 ? index * STAGGER : Math.abs(index - focus) * STAGGER;
        plateMotion[index].tone.target = palette.plate[pose.tone];
        if (instant) plateMotion[index].y.target = pose.y;
      });
      let order = 0;
      layout.blocks.forEach((pose, index) => {
        const block = blockMotion[index];
        const leads = pose.tone === "lit" || (!traced && data.blocks[index].group === focus);
        block.wait = leads ? (order += 1) * STAGGER : 0;
        block.tone.target = palette.block[pose.tone];
        block.label.target = palette.label[pose.tone];
        if (instant) {
          block.x.target = pose.x;
          block.lift.target = pose.lift;
          block.z.target = pose.z;
        }
      });
      fitCamera();
      if (!instant) {
        wake();
        return;
      }
      sleep();
      for (const item of [...plateMotion, ...blockMotion]) item.wait = 0;
      snap();
      draw();
      rest();
    };

    const applyFinish = () => {
      const palette = PALETTES[finish];
      key.intensity = palette.key;
      sweep.intensity = palette.sweep;
      plateMaterial.metalness = palette.metalness;
      blockMaterial.metalness = palette.metalness * 0.5;
      contactMaterial.opacity = palette.contact;
      scene.environmentIntensity = palette.environment;
      shadowMaterial.opacity = palette.shadow;
    };

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      fitCamera();
      for (const item of [distance, focusY]) {
        item.value = item.target;
        item.velocity = 0;
      }
      // Resizing clears the canvas, so draw again before the browser paints.
      draw();
    };

    const onVisibility = () => (document.hidden ? sleep() : wake());
    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (disposed) return;
      view.dispose();
      options.onFail?.();
    };

    applyFinish();
    place();
    await renderer.compileAsync(scene, camera);
    host.append(canvas);
    resize();
    setupMs = performance.now() - started;
    rest();

    const resizer = new ResizeObserver(resize);
    resizer.observe(host);
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
      else sleep();
    });
    watcher.observe(host);
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("webglcontextlost", onContextLost);

    const view: StackView = {
      setState(next) {
        state = next;
        aim(reducedMotion);
      },
      setFinish(next) {
        finish = next;
        applyFinish();
        // Colors change at once: the theme wipe photographs the page right after.
        aim(reducedMotion);
        for (const item of plateMotion) item.tone.value = item.tone.target;
        for (const item of blockMotion) {
          item.tone.value = item.tone.target;
          item.label.value = item.label.target;
        }
        draw();
      },
      setReducedMotion(next) {
        reducedMotion = next;
        if (next) aim(true);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        sleep();
        resizer.disconnect();
        watcher.disconnect();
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
