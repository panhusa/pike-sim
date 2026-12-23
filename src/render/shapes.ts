/** Small modelling kit for the scenery (scenery.ts), and its natural shapes: boulders, drowned trees, stumps and moss banks. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seededRng } from "./ctx";
import { stoneGeometry } from "./terrain";

type V3 = readonly [number, number, number];
const TAU = Math.PI * 2;

/** A sheet of `nu` x `nv` cells: `at` places its corners (u, v in 0..1), `uv` lays the texture (m). */
export function sheet(nu: number, nv: number, at: (u: number, v: number) => V3, uv: (u: number, v: number) => readonly [number, number] = (u, v) => [u, v]): THREE.BufferGeometry {
  const pos: number[] = [], tex: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      pos.push(...at(i / nu, j / nv));
      tex.push(...uv(i / nu, j / nv));
      if (i === nu || j === nv) continue;
      const k = j * (nu + 1) + i;
      idx.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Turns a shape inside out if it faces the point `from` (or, with `dir`, against that direction) more than it faces away. */
export function faceAway(g: THREE.BufferGeometry, from: V3, dir?: V3): THREE.BufferGeometry {
  const p = g.attributes.position!, idx = g.index!;
  const [a, b, c, mid] = [0, 0, 0, 0].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  let sum = 0;
  for (let t = 0; t < idx.count; t += 3) {
    a.fromBufferAttribute(p, idx.getX(t));
    b.fromBufferAttribute(p, idx.getX(t + 1));
    c.fromBufferAttribute(p, idx.getX(t + 2));
    if (dir) mid.set(...dir);
    else mid.copy(a).add(b).add(c).divideScalar(3).sub(new THREE.Vector3(...from));
    sum += b.sub(a).cross(c.sub(a)).dot(mid);
  }
  return sum < 0 ? flip(g) : g;
}

/** One geometry out of many; the parts are freed. */
export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    return g;
  });
  const g = mergeGeometries(flat, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** A tapering, bent round bar: `radius(t)` along it, `sides` flats round it. The texture runs in metres / `tile`. */
export function rod(path: (t: number) => V3, radius: (t: number) => number, rows: number, sides: number, tile = 0.7): THREE.BufferGeometry {
  const p = (t: number): THREE.Vector3 => new THREE.Vector3(...path(t));
  const rings = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows, mid = p(t), dir = p(Math.min(1, t + 0.02)).sub(p(Math.max(0, t - 0.02))).normalize();
    const steep = Math.abs(dir.y) > 0.9;
    const side = new THREE.Vector3(steep ? 1 : 0, steep ? 0 : 1, 0).cross(dir).normalize();
    return { mid, r: radius(t), side, up: dir.clone().cross(side) };
  });
  const round = Math.max(1, Math.round((TAU * radius(0)) / tile)), long = p(0).distanceTo(p(1)) / tile;
  const g = sheet(
    sides,
    rows,
    (u, v) => {
      const { mid, r, side, up } = rings[Math.round(v * rows)]!, a = u * TAU;
      const at = mid.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
      return [at.x, at.y, at.z];
    },
    (u, v) => [u * round, v * long],
  );
  // facing out: away from the middle of its first ring
  const at = g.attributes.position!, n = g.attributes.normal!, m = path(0);
  let out = 0;
  for (let i = 0; i < sides; i++) out += (at.getX(i) - m[0]) * n.getX(i) + (at.getY(i) - m[1]) * n.getY(i) + (at.getZ(i) - m[2]) * n.getZ(i);
  return out < 0 ? flip(g) : g;
}
function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = g.index!;
  for (let t = 0; t < idx.count; t += 3) {
    const i = idx.getX(t);
    idx.setX(t, idx.getX(t + 1));
    idx.setX(t + 1, i);
  }
  g.computeVertexNormals();
  return g;
}
export const straight = (a: V3, b: V3) => (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A boulder that fills a ball of radius 1 round its middle; its foot goes into the bed. */
export function boulderGeometry(variant: number, detail: number): THREE.BufferGeometry {
  const g = stoneGeometry(variant, detail);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  g.translate(-(min.x + max.x) / 2, 0, -(min.z + max.z) / 2);
  g.scale(2.06 / (max.x - min.x), 1 / max.y, 2.06 / (max.z - min.z));
  g.computeVertexNormals();
  return g;
}

/** Proportions the tree is modelled in: trunk radius and height, m. An instance scales radii and height on their own. */
const TREE = { r: 0.17, tall: 4.5 };

/** A tree that has stood under water for decades: bare, its top broken off, the thin branches gone. Trunk radius 1, height 1, foot at 0. */
export function deadTreeGeometry(variant: number, fine: boolean): THREE.BufferGeometry {
  const r = seededRng(9100 + variant * 77), parts: THREE.BufferGeometry[] = [];
  const { r: R, tall: H } = TREE, k = r() * 6;
  const trunkAt = (t: number): V3 => [0.09 * Math.sin(t * 3.1 + k) - 0.09 * Math.sin(k), t * (H + 0.35) - 0.35, 0.08 * Math.sin(t * 4.3 + k * 2) - 0.08 * Math.sin(k * 2)];
  parts.push(rod(trunkAt, (t) => (t > 0.985 ? 0.012 : R * (1 - 0.48 * t) * (1 + 0.75 * Math.exp(-t * 17))), fine ? 14 : 6, fine ? 9 : 6));
  /** marks a branch for the shader, which thins it out right before the camera; a whole number of tiles, so nothing shows */
  const branch = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + 64);
    return g;
  };
  const limbs = 6 + variant;
  for (let i = 0; i < limbs; i++) {
    const t = 0.24 + (0.7 * (i + 0.6 * r())) / limbs, a = i * 2.4 + r() * 0.9, from = trunkAt(t);
    const long = (1.35 - 0.75 * t) * (0.55 + 0.75 * r()), up = 0.2 + 0.7 * r(), sag = 0.25 + 0.3 * r(), th = 0.028 + 0.026 * r();
    const at = (s: number): V3 => [from[0] + Math.cos(a) * long * s, from[1] + long * (up * s - sag * s * s), from[2] + Math.sin(a) * long * s + 0.08 * Math.sin(s * 5 + i)];
    parts.push(branch(rod(at, (s) => (s > 0.995 ? 0.002 : th * (1 - 0.72 * s)), fine ? 6 : 2, fine ? 5 : 3)));
    if (!fine) continue;
    for (let j = 0; j < 2; j++) {
      const s0 = 0.35 + 0.4 * r(), b = a + (j ? 1 : -1) * (0.5 + 0.6 * r()), root = at(s0), l = long * (0.25 + 0.3 * r());
      parts.push(branch(rod((s) => [root[0] + Math.cos(b) * l * s, root[1] + l * (0.5 * s - 0.35 * s * s), root[2] + Math.sin(b) * l * s], (s) => th * 0.42 * (1 - 0.85 * s), 3, 3)));
    }
  }
  const g = join(parts);
  return g.scale(1 / R, 1 / H, 1 / R); // the normals go along; an instance's scale brings them back
}

/** A felled tree's stump with its roots: radius 1 above them, height 1. */
export function stumpGeometry(variant: number, fine: boolean): THREE.BufferGeometry {
  const sides = fine ? 22 : 11, k = variant * 1.7;
  const reach = (a: number, t: number): number => 1 + 0.06 * Math.sin(a * 3 + k) + Math.exp(-t * 4.2) * (0.75 + 0.75 * Math.sin(a * 5 + k) ** 3);
  const side = sheet(sides, fine ? 7 : 4, (u, v) => {
    const a = u * TAU, t = v * 1.25 - 0.25, q = reach(a, Math.max(0, t));
    return [Math.cos(a) * q, t + (v === 1 ? 0.05 * Math.sin(a * 7 + k) : 0), Math.sin(a) * q];
  }, (u, v) => [u * 2, v * 0.6]);
  const top = sheet(sides, 2, (u, v) => {
    const a = u * TAU, q = reach(a, 1) * (1 - v);
    return [Math.cos(a) * q, 1 + 0.05 * Math.sin(a * 7 + k) * (1 - v), Math.sin(a) * q];
  }, (u, v) => [Math.cos(u * TAU) * (1 - v) * 0.3, Math.sin(u * TAU) * (1 - v) * 0.3]);
  return join([faceAway(side, [0, 0.4, 0]), faceAway(top, [0, 0, 0], [0, 1, 0])]);
}

/** A floating bank of peat moss, radius 1, hanging 1 down (matDepth in world.ts) and bulging a little out of the water. */
export function mossBankGeometry(variant: number, fine: boolean): THREE.BufferGeometry {
  const k = variant * 2.3, round = fine ? 30 : 16, rings = fine ? 9 : 5;
  const rim = (a: number): number => 1 + 0.035 * Math.sin(a * 5 + k) + 0.03 * Math.sin(a * 9 - k);
  const rough = (x: number, z: number): number => Math.sin(x * 7.3 + k) * Math.cos(z * 6.1 - k) + 0.6 * Math.sin(x * 15 - k) * Math.sin(z * 17 + k);
  const disc = (y: (d: number, x: number, z: number) => number, dir: V3): THREE.BufferGeometry =>
    faceAway(
      sheet(round, rings, (u, v) => {
        const a = u * TAU, d = Math.sin((v * Math.PI) / 2), x = Math.cos(a) * d * rim(a), z = Math.sin(a) * d * rim(a); // rings closer at the rim
        return [x, y(d, x, z), z];
      }, (u, v) => [u * 9, v * 1.6]), // the grain of the peat runs outwards, like its roots
      [0, 0, 0],
      dir,
    );
  const under = disc((d, x, z) => -Math.sqrt(Math.max(0, 1 - d * d)) * (0.9 + 0.1 * rough(x, z)), [0, -1, 0]);
  const top = disc((d, x, z) => 0.3 * (1 - d ** 6) * (0.8 + 0.25 * rough(x * 0.8, z * 0.8)), [0, 1, 0]);
  return join([under, top]);
}
