import type { Vec3 } from "../sim/math";
import type { World } from "../sim/world";

/** Height of the land as drawn: it rises out of the water, then follows the bank. A step at the edge would show the grid's squares. */
export const landHeight = (w: World, x: number, z: number): number => Math.min(w.bankY(x, z), Math.max(0, -w.edgeDist(x, z)) * 1.4);

/** Height of the ground at a spot, under water or dry. */
export function groundY(w: World, x: number, z: number): number {
  const d = w.depthAt(x, z);
  return d <= 0 ? landHeight(w, x, z) : -d;
}

/** The bed is drawn as a grid of flat triangles over the water's bounding square, about a metre a cell: this many cells a side. */
export const bedSegments = (w: World): number => (w.big ? Math.min(320, Math.round(w.size / 0.9)) : 160);

/**
 * Height of the bed as drawn at a spot. Where the simulated bed curves, on the sides of a river above all, the flat
 * triangles lie above it, by a third of a metre at worst.
 */
export function drawnBedY(w: World, x: number, z: number): number {
  const half = w.size / 2, cell = w.size / bedSegments(w);
  const i = Math.floor((x + half) / cell), j = Math.floor((z + half) / cell);
  const u = (x + half) / cell - i, v = (z + half) / cell - j;
  const at = (a: number, b: number): number => groundY(w, (i + a) * cell - half, (j + b) * cell - half);
  // each cell is cut from its far left to its near right corner, as THREE.PlaneGeometry does
  const left = at(0, 1), right = at(1, 0);
  if (u + v <= 1) {
    const near = at(0, 0);
    return near + u * (right - near) + v * (left - near);
  }
  const far = at(1, 1);
  return far + (1 - u) * (left - far) + (1 - v) * (right - far);
}

/** The height to draw an animal at: where it is, but never sunk into the bed as drawn. `low`: from its middle down to its underside, in metres. */
export function aboveBed(w: World, p: Vec3, low: number): number {
  return p.y - w.bottomY(p.x, p.z) > 0.6 ? p.y : Math.max(p.y, Math.min(-0.02, drawnBedY(w, p.x, p.z) + low)); // at the shore the ground is drawn dry
}
