/** Walls under water: the drowned farm and its field walls, and a canal's masonry with the gates at its ends. */
import * as THREE from "three";
import type { World } from "../sim/world";
import type { Solid } from "../sim/basin";
import { faceAway, join, sheet } from "./shapes";

/** How far a wall goes down into the bed, m: the ground under it slopes. */
const FOOT = 0.8;

/** One piece of a wall in the world: the box the simulation keeps fish out of, with rough faces and an uneven top. */
export function wallGeometry(w: World, s: Solid): THREE.BufferGeometry {
  const long = s.half * 2, base = w.bottomY(s.x, s.z), tall = s.y - base;
  // measured along the whole wall, so the stones run on from piece to piece
  const from = s.x * Math.cos(s.yaw) + s.z * Math.sin(s.yaw) - s.half;
  const top = (u: number): number => tall - 0.03 - 0.03 * Math.sin((from + u * long) * 9.3) * Math.sin((from + u * long) * 4.1);
  const thick = (u: number, y: number): number => s.r + 0.022 * Math.sin((from + u * long) * 6.1 + y * 9.7) + 0.018 * Math.sin((from + u * long) * 13 - y * 17);
  const nu = Math.max(2, Math.ceil(long / 0.2)), nv = Math.ceil((tall + FOOT) / 0.2);
  const at = (u: number, v: number, side: number): readonly [number, number, number] => {
    const y = -FOOT + (top(u) + FOOT) * v;
    return [(u - 0.5) * long, y, side * thick(u, y)];
  };
  const faces = [1, -1].map((side) => faceAway(sheet(nu, nv, (u, v) => at(u, v, side), (u, v) => [from + u * long + (side > 0 ? 0 : 3.3), -FOOT + (top(u) + FOOT) * v]), [0, 0, 0], [0, 0, side]));
  const cap = faceAway(sheet(nu, 2, (u, v) => {
    const y = top(u);
    return [(u - 0.5) * long, y + 0.02 * Math.sin(v * Math.PI), (v * 2 - 1) * thick(u, y)];
  }, (u, v) => [from + u * long, v * 2 * s.r + 5]), [0, 0, 0], [0, 1, 0]);
  const ends = [0, 1].map((u) => faceAway(sheet(2, nv, (z, v) => {
    const [x, y, t] = at(u, v, 1);
    return [x, y, (z * 2 - 1) * t];
  }, (z, v) => [z * 2 * s.r, -FOOT + (top(u) + FOOT) * v]), [0, 0, 0], [u * 2 - 1, 0, 0]));
  const g = join([...faces, cap, ...ends]);
  g.rotateY(-s.yaw);
  g.translate(s.x, base, s.z);
  return g;
}

/** How far the masonry of a canal stands out from the shoreline, and how high above the water its coping lies (m). */
const FACE = 0.5;
const COPING = 0.56;

/** The masonry along both sides of a canal, or null where there is none. Blocks are laid out in uv, larger than a field wall's. */
export function quayGeometry(w: World): THREE.BufferGeometry | null {
  const line = w.basin?.line, quay = w.basin?.quay;
  if (!line || !quay) return null;
  const parts: THREE.BufferGeometry[] = [], step = 0.9, big = 1.35;
  for (const side of [1, -1])
    for (let from = -line.half; from < line.half; from += step) {
      if (quay(from) < 0.5) continue;
      let to = from;
      while (to < line.half && quay(to) >= 0.5) to += step;
      to = Math.min(to, line.half);
      const n = Math.max(1, Math.round((to - from) / step)), x = (u: number): number => from + (to - from) * u;
      /** across: m from the shoreline, + into the water */
      const spot = (u: number, into: number, y: number): readonly [number, number, number] => {
        const p = line.at(x(u), side * (line.wide(x(u)) - into));
        return [p.x, y, p.z];
      };
      const foot = (u: number): number => {
        const p = line.at(x(u), side * (line.wide(x(u)) - FACE));
        return w.bottomY(p.x, p.z) - 0.5;
      };
      const out: readonly [number, number, number] = [0, 0, -side];
      parts.push(
        faceAway(sheet(n, 8, (u, v) => spot(u, FACE + 0.02 * Math.sin(u * 91 + v * 40), foot(u) + (COPING - 0.17 - foot(u)) * v), (u, v) => [x(u) / big, (foot(u) + (COPING - 0.17 - foot(u)) * v) / big]), [0, 0, 0], out),
        // the coping: a course that stands out a little, flat on top
        faceAway(sheet(n, 1, (u, v) => spot(u, FACE + 0.06, COPING - 0.17 + 0.17 * v), (u, v) => [x(u) / 2.2, v * 0.16 + 0.04]), [0, 0, 0], out),
        faceAway(sheet(n, 1, (u, v) => spot(u, FACE + 0.06 - 0.95 * v, COPING), (u, v) => [x(u) / 2.2, v * 0.17 + 0.04]), [0, 0, 0], [0, 1, 0]),
        faceAway(sheet(n, 1, (u, v) => spot(u, FACE + 0.06 - 0.06 * v, COPING - 0.17), (u, v) => [x(u), v * 0.05]), [0, 0, 0], [0, -1, 0]),
        // where it ends it turns back into the bank
        ...[0, 1].map((u) => faceAway(sheet(1, 6, (s, v) => spot(u, FACE + 0.04 - 0.95 * s, foot(u) + (COPING - foot(u)) * v), (s, v) => [s / big, (foot(u) + (COPING - foot(u)) * v) / big]), [0, 0, 0], [u * 2 - 1, 0, 0])),
      );
      from = to;
    }
  return join(parts);
}

/** The lock gates that close a canal at both ends: planks and cross beams; uv as for bark. */
export function gateGeometry(w: World): THREE.BufferGeometry | null {
  const line = w.basin?.line;
  if (!line || !w.basin?.quay) return null;
  const parts: THREE.BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, upright: boolean): void => {
    const g = new THREE.BoxGeometry(sx, sy, sz, 1, upright ? 6 : 1, upright ? 1 : 10);
    const uv = g.attributes.uv!, p = g.attributes.position!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, upright ? (p.getZ(i) + p.getX(i) + z) / 0.7 : (p.getY(i) + p.getX(i)) / 0.7, (upright ? p.getY(i) : p.getZ(i)) / 0.7);
    g.translate(x, y, z);
    parts.push(g);
  };
  for (const end of [1, -1]) {
    const x = end * (line.half - 0.35), z = line.z(x), wide = line.wide(x), deep = w.maxDepth + 0.4, top = 0.75, planks = Math.round((2 * wide) / 0.3);
    for (let k = 0; k < planks; k++) box(0.1, deep + top, (2 * wide) / planks - 0.018, x + 0.012 * Math.sin(k * 2.7), (top - deep) / 2, z - wide + ((k + 0.5) * 2 * wide) / planks, true);
    for (const y of [-2.1, -1.1, -0.1, 0.62]) box(0.2, 0.24, 2 * wide, x - end * 0.14, y, z, false);
  }
  return join(parts);
}
