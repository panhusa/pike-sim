/** What people have thrown into a canal, in metres, lying as it came to rest: the origin is on the bed below its middle. */
import * as THREE from "three";
import type { JunkKind } from "../sim/basin";
import { faceAway, join, rod, sheet, straight } from "./shapes";

const TAU = Math.PI * 2;
/** Metres of a boat to a unit of the masonry shader's uv, along and across: boards about 2 m long and 14 cm wide. */
const HULL = [4.6, 0.56] as const;
/** `sawn`: laid out for the masonry shader, whose courses, drawn out long, are the boards of a hull (see HULL). */
const plank = (x: number, y: number, z: number, at: readonly [number, number, number], sawn = false): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(x, y, z);
  const uv = g.attributes.uv!, p = g.attributes.position!;
  // the grain runs along the longest side
  for (let i = 0; i < uv.count; i++) {
    const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
    const along = x >= z ? a : c, over = (x >= z ? c : a) + b;
    if (sawn) uv.setXY(i, along / HULL[0], over / HULL[1]);
    else uv.setXY(i, over / 0.5, along / 0.5);
  }
  return g.translate(...at);
};

function tyre(): THREE.BufferGeometry {
  // tread outside, two walls, and hollow within
  const ring = (r0: number, z0: number, r1: number, z1: number, lugs = 0): THREE.BufferGeometry =>
    sheet(30, 1, (u, v) => {
      const a = u * TAU, r = (r0 + (r1 - r0) * v) * (1 + lugs * Math.sign(Math.sin(a * 15)));
      return [Math.cos(a) * r, z0 + (z1 - z0) * v, Math.sin(a) * r];
    }, (u, v) => [u * 2, v * 0.2]);
  const up = (g: THREE.BufferGeometry, y: number): THREE.BufferGeometry => faceAway(g, [0, 0, 0], [0, y, 0]);
  const parts = [
    faceAway(ring(0.315, -0.07, 0.315, 0.07, 0.012), [0, 0, 0]),
    up(ring(0.3, 0.085, 0.2, 0.075), 1),
    up(ring(0.3, -0.085, 0.2, -0.075), -1),
    up(ring(0.315, 0.07, 0.3, 0.085), 1),
    up(ring(0.315, -0.07, 0.3, -0.085), -1),
  ];
  // the inside of the tread and of the walls, seen through the hole
  const hollow = ring(0.285, -0.075, 0.285, 0.075);
  const idx = hollow.index!, out = faceAway(hollow, [0, 0, 0]);
  for (let t = 0; t < idx.count; t += 3) {
    const i = idx.getX(t);
    idx.setX(t, idx.getX(t + 1));
    idx.setX(t + 1, i);
  }
  out.computeVertexNormals();
  parts.push(out);
  return join(parts).translate(0, 0.07, 0);
}

function barrel(): THREE.BufferGeometry {
  const profile = [0.02, 0.27, 0.27, 0.29, 0.29, 0.285, 0.302, 0.285, 0.285, 0.302, 0.285, 0.29, 0.29, 0.27, 0.27, 0.02];
  const along = [0.015, 0.015, 0, 0, 0.02, 0.27, 0.29, 0.31, 0.57, 0.59, 0.61, 0.86, 0.88, 0.88, 0.865, 0.865];
  const g = sheet(20, profile.length - 1, (u, v) => {
    const i = Math.round(v * (profile.length - 1)), a = u * TAU;
    return [along[i]! - 0.44, Math.cos(a) * profile[i]!, Math.sin(a) * profile[i]!];
  }, (u, v) => [u * 2, v]);
  return faceAway(g, [0, 0, 0]).translate(0, 0.2, 0); // on its side, a third of it in the mud
}

function bike(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hub = { back: [-0.52, 0.33, 0], front: [0.54, 0.33, 0] } as const, crank = [-0.08, 0.3, 0] as const, seat = [-0.24, 0.78, 0] as const, head = [0.36, 0.84, 0] as const;
  for (const [x, y] of [hub.back, hub.front]) {
    parts.push(new THREE.TorusGeometry(0.325, 0.02, 5, 26).translate(x, y, 0));
    for (let k = 0; k < 9; k++) parts.push(rod(straight([x, y, 0], [x + Math.cos((k / 9) * TAU) * 0.31, y + Math.sin((k / 9) * TAU) * 0.31, 0]), () => 0.0035, 1, 3));
  }
  const tube = (a: readonly [number, number, number], b: readonly [number, number, number], r = 0.017): void => void parts.push(rod(straight(a, b), () => r, 1, 6));
  tube(crank, seat);
  tube(crank, head);
  tube([seat[0] + 0.03, seat[1] - 0.09, 0], head);
  tube(hub.back, crank, 0.011);
  tube(hub.back, seat, 0.011);
  tube(head, hub.front, 0.014);
  tube(seat, [seat[0] - 0.03, 0.9, 0], 0.012);
  tube(head, [0.33, 0.97, 0], 0.013);
  tube([0.33, 0.97, -0.27], [0.33, 0.97, 0.27], 0.012);
  tube([crank[0], crank[1], -0.12], [crank[0] + 0.1, crank[1] - 0.14, -0.12], 0.01);
  tube([crank[0], crank[1], 0.12], [crank[0] - 0.1, crank[1] + 0.14, 0.12], 0.01);
  parts.push(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 14).rotateX(Math.PI / 2).translate(crank[0], crank[1], 0.03));
  parts.push(new THREE.SphereGeometry(1, 10, 6).scale(0.13, 0.03, 0.07).translate(seat[0] - 0.04, 0.92, 0));
  // it lies on its side, the front wheel a little up
  return join(parts).translate(0, -0.45, 0).rotateX(Math.PI / 2 - 0.16).translate(0, 0.1, 0);
}

function trolley(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const wire = (a: readonly [number, number, number], b: readonly [number, number, number], r = 0.0045): void => void parts.push(rod(straight(a, b), () => r, 1, 4));
  // the basket narrows towards the front and the bottom
  const corner = (u: number, v: number, side: number): readonly [number, number, number] => [-0.42 + 0.84 * u + (u ? -0.06 : 0.02) * (1 - v), 0.42 + 0.42 * v, side * (0.27 - 0.06 * u - 0.03 * (1 - v))];
  const mix = (a: readonly number[], b: readonly number[], t: number): readonly [number, number, number] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
  for (const side of [1, -1]) {
    for (const v of [0, 0.33, 0.66, 1]) wire(corner(0, v, side), corner(1, v, side), v === 1 ? 0.009 : 0.0045);
    for (let k = 0; k <= 9; k++) wire(mix(corner(0, 0, side), corner(1, 0, side), k / 9), mix(corner(0, 1, side), corner(1, 1, side), k / 9));
  }
  for (const u of [0, 1]) {
    for (const v of [0, 0.33, 0.66, 1]) wire(corner(u, v, -1), corner(u, v, 1), v === 1 ? 0.009 : 0.0045);
    for (let k = 1; k < 6; k++) wire(mix(corner(u, 0, -1), corner(u, 0, 1), k / 6), mix(corner(u, 1, -1), corner(u, 1, 1), k / 6));
  }
  for (let k = 1; k < 9; k++) wire(mix(corner(0, 0, -1), corner(1, 0, -1), k / 9), mix(corner(0, 0, 1), corner(1, 0, 1), k / 9));
  for (const side of [1, -1]) {
    wire([-0.46, 0.92, side * 0.26], [-0.4, 0.16, side * 0.24], 0.012);
    wire([-0.4, 0.16, side * 0.24], [0.4, 0.13, side * 0.2], 0.012);
    for (const x of [-0.38, 0.38]) parts.push(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 12).rotateX(Math.PI / 2).translate(x, 0.07, side * 0.21));
  }
  wire([-0.46, 0.92, -0.27], [-0.46, 0.92, 0.27], 0.016);
  // tipped over on its side
  return join(parts).translate(0, -0.5, 0).rotateX(Math.PI / 2 + 0.12).translate(0, 0.2, 0);
}

function crate(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], [x, y, z] = [0.56, 0.34, 0.38];
  for (const side of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const h = 0.055 + k * 0.115;
      parts.push(plank(x, 0.095, 0.014, [0, h, (side * z) / 2]), plank(0.014, 0.095, z, [(side * x) / 2, h, 0]));
    }
    for (const a of [1, -1]) parts.push(plank(0.035, y, 0.035, [(a * (x - 0.05)) / 2, y / 2, (side * (z - 0.05)) / 2]));
  }
  for (let k = 0; k < 4; k++) parts.push(plank(x, 0.012, 0.08, [0, 0.01, (k - 1.5) * 0.093]));
  return join(parts);
}

/** A sunken rowing boat, open, with its thwarts; mud has filled the bottom of it. */
function boat(): THREE.BufferGeometry {
  const L = 3.5;
  const half = (u: number): number => 0.6 * Math.min(1, 0.62 + 1.7 * u) * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.45) / 0.55) ** 2.4)) + 0.012; // u: 0 stern .. 1 bow
  const rim = (u: number): number => 0.42 + 0.12 * u * u, keel = (u: number): number => 0.02 + 0.2 * Math.max(0, u - 0.72) ** 2 * 6;
  const hull = (inset: number) =>
    sheet(22, 10, (u, v) => {
      const s = v * 2 - 1, b = Math.max(0.004, half(u) - inset), k = Math.abs(s) ** 1.5;
      return [(u - 0.5) * (L - inset * 2), keel(u) + inset + (rim(u) - keel(u) - inset) * k ** 1.25, Math.sign(s) * b * Math.abs(s) ** 0.62];
    }, (u, v) => [(u * L) / HULL[0], (v * 2.1) / HULL[1]]);
  const outer = faceAway(hull(0), [0, 0.5, 0]), inner = hull(0.035);
  const idx = inner.index!, p = inner.attributes.position!, n = inner.attributes.normal!;
  // the inside faces its own middle
  let into = 0;
  for (let i = 0; i < p.count; i++) into += -p.getZ(i) * n.getZ(i) + (0.6 - p.getY(i)) * n.getY(i);
  if (into < 0) {
    for (let t = 0; t < idx.count; t += 3) {
      const i = idx.getX(t);
      idx.setX(t, idx.getX(t + 1));
      idx.setX(t + 1, i);
    }
    inner.computeVertexNormals();
  }
  const parts = [outer, inner];
  for (const side of [1, -1]) parts.push(rod((t) => [(t - 0.5) * L, rim(t) + 0.005, side * (half(t) - 0.015)], () => 0.026, 18, 5, 40));
  for (const u of [0.18, 0.42, 0.68]) parts.push(plank(0.24, 0.025, 2 * half(u) - 0.06, [(u - 0.5) * L, 0.3, 0], true));
  parts.push(plank(0.03, 0.4, 2 * half(0) - 0.02, [-L / 2, 0.23, 0], true));
  parts.push(faceAway(sheet(12, 4, (u, v) => [(u - 0.5) * 2.7, 0.12 + 0.035 * Math.sin(u * 9) * Math.cos(v * 4), (v - 0.5) * 1.7 * half(u * 0.8 + 0.1)], () => [0.2, 0.12]), [0, 0, 0], [0, 1, 0]));
  return join(parts);
}

/** What each is made of: the shader of stone (also metal and rubber under a film of algae), bark for rough wood, or boards. */
export const JUNK: Record<JunkKind, { model(): THREE.BufferGeometry; tint: [number, number, number]; stuff?: "bark" | "blocks" }> = {
  tyre: { model: tyre, tint: [0.2, 0.2, 0.21] },
  barrel: { model: barrel, tint: [0.75, 0.42, 0.24] },
  bike: { model: bike, tint: [0.62, 0.34, 0.2] },
  trolley: { model: trolley, tint: [0.7, 0.62, 0.52] },
  crate: { model: crate, tint: [1.1, 0.95, 0.75], stuff: "bark" },
  boat: { model: boat, tint: [1, 0.74, 0.5], stuff: "blocks" },
};
