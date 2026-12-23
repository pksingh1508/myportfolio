import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  Shape,
} from "three";

/** Points around a rounded rectangle, counterclockwise from above. */
function outline(halfWidth: number, halfDepth: number, radius: number, steps: number) {
  const points: [number, number][] = [];
  const corners = [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ] as const;
  for (const [x, z, quarter] of corners) {
    for (let step = 0; step <= steps; step += 1) {
      const angle = ((quarter + step / steps) * Math.PI) / 2;
      points.push([
        x * (halfWidth - radius) + Math.cos(angle) * radius,
        z * (halfDepth - radius) + Math.sin(angle) * radius,
      ]);
    }
  }
  return points;
}

const TAPER = 0.066;
const FILLET = 0.055;
const DISH = 0.065;
const CORNER = 0.085;

/**
 * A sculpted keycap standing on y = 0: tapered sides, a soft edge, and a
 * shallow dish on top that catches the light.
 */
export function createKeycap(
  width: number,
  height: number,
  depth: number,
  uvAt: (x: number, z: number) => readonly [number, number],
) {
  const steps = 4;
  const rings: { points: [number, number][]; y: number }[] = [];
  const wall = (inset: number, y: number) =>
    rings.push({ points: outline(width / 2 - inset, depth / 2 - inset, CORNER, steps), y });
  wall(0, 0);
  wall(TAPER * 0.5, (height - FILLET) * 0.5);
  wall(TAPER, height - FILLET);
  for (let step = 1; step <= 4; step += 1) {
    const angle = (step / 4) * (Math.PI / 2);
    wall(TAPER + FILLET * (1 - Math.cos(angle)), height - FILLET + FILLET * Math.sin(angle));
  }
  const rim = rings[rings.length - 1].points;
  for (const scale of [0.94, 0.82, 0.62, 0.36, 0.001]) {
    rings.push({
      points: rim.map(([x, z]) => [x * scale, z * scale]),
      y: height - DISH * (1 - scale * scale),
    });
  }

  const count = rim.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  rings.forEach(({ points, y }, ring) => {
    points.forEach(([x, z], point) => {
      positions.push(x, y, z);
      uvs.push(...uvAt(x, z));
      if (ring === 0) return;
      const next = (point + 1) % count;
      const above = ring * count;
      const below = above - count;
      indices.push(below + point, above + point, below + next);
      indices.push(below + next, above + point, above + next);
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function trace(path: Path, x: number, z: number, width: number, depth: number, radius: number) {
  const points = outline(width / 2, depth / 2, radius, 8);
  points.forEach(([px, pz], index) => {
    if (index === 0) path.moveTo(x + px, z + pz);
    else path.lineTo(x + px, z + pz);
  });
  path.closePath();
}

type Opening = { z: number; width: number; depth: number; radius: number };

/** A flat slab with rounded, polished edges, and an optional opening. Bottom at y = 0. */
export function createSlab(width: number, height: number, depth: number, radius: number, opening?: Opening) {
  const bevel = 0.045;
  const shape = new Shape();
  trace(shape, 0, 0, width - bevel * 2, depth - bevel * 2, radius - bevel);
  if (opening) {
    const hole = new Path();
    // Extruding turns the shape's y into -z.
    trace(hole, 0, -opening.z, opening.width + bevel * 2, opening.depth + bevel * 2, opening.radius + bevel);
    shape.holes.push(hole);
  }
  return new ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 1,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, bevel, 0);
}

/** A knurled knob, bottom at y = 0. */
export function createKnob(radius: number, height: number, ridges: number) {
  const segments = ridges * 4;
  const geometry = new CylinderGeometry(radius * 0.97, radius, height, segments, 1);
  const position = geometry.getAttribute("position");
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    if (Math.hypot(x, z) < radius * 0.5) continue;
    const scale = 1 - 0.046 * (0.5 + 0.5 * Math.cos(Math.atan2(z, x) * ridges));
    position.setX(index, x * scale);
    position.setZ(index, z * scale);
  }
  geometry.computeVertexNormals();
  return geometry.translate(0, height / 2, 0);
}
