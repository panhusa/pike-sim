import type { Vec3 } from "../sim/math";
import type { World } from "../sim/world";

/** Height of the land as drawn: it rises out of the water, then follows the bank. A step at the edge would show the grid's squares. */
export const landHeight = (w: World, x: number, z: number): number => Math.min(w.bankY(x, z), Math.max(0, -w.edgeDist(x, z)) * 1.4);

/** Height of the ground at a spot, under water or dry. */
export function groundY(w: World, x: number, z: number): number {
  const d = w.depthAt(x, z);
  return d <= 0 ? landHeight(w, x, z) : -d;
}

/** Rows from a channel's shore to the edge of the square, on either side. */
const LAND_ROWS = 12;

/**
 * The bed as drawn: flat triangles over the water's bounding square, two to a cell. Columns stand along x, rows run
 * across. The cells of a wide water are square; in a channel the rows follow the bends and the banks, closer together
 * towards the shore, so the waterline is a clean edge.
 */
export class BedGrid {
  readonly nx: number;
  readonly nz: number;
  readonly half: number;
  private readonly dx: number;
  private readonly zs: Float32Array;
  private readonly ys: Float32Array;

  constructor(readonly w: World) {
    const half = (this.half = w.size / 2);
    let widest = 0;
    if (w.channel) for (let x = -half; x <= half; x += 2) widest = Math.max(widest, w.halfWidth(x));
    const across = Math.min(72, Math.max(28, 2 * Math.round(widest / 0.6))); // even: a row runs down the middle
    this.nx = w.channel ? Math.round(w.size / (widest < 8 ? 0.65 : 0.78)) : w.big ? Math.min(320, Math.round(w.size / 0.9)) : 160;
    this.nz = w.channel ? across + 2 * LAND_ROWS : this.nx;
    this.dx = w.size / this.nx;
    this.zs = new Float32Array((this.nx + 1) * (this.nz + 1));
    this.ys = new Float32Array(this.zs.length);
    for (let i = 0, k = 0; i <= this.nx; i++) {
      const x = this.x(i);
      const mid = w.channel ? w.centreZ(x) : 0, reach = w.channel ? w.halfWidth(x) * Math.hypot(1, w.centreSlope(x)) : 0;
      for (let j = 0; j <= this.nz; j++, k++) {
        let z = j * this.dx - half;
        if (w.channel) {
          const t = (2 * (j - LAND_ROWS)) / across - 1; // -1..1 from shore to shore
          if (Math.abs(t) <= 1) z = mid + reach * (0.4 * t + 0.6 * Math.sin((t * Math.PI) / 2));
          else {
            const side = Math.sign(t), shore = mid + side * reach;
            z = shore + (side * half - shore) * (((Math.abs(t) - 1) * across) / 2 / LAND_ROWS) ** 2.2;
          }
        }
        this.zs[k] = z;
        this.ys[k] = groundY(w, x, z);
      }
    }
  }
  x(i: number): number {
    return i * this.dx - this.half;
  }
  z(i: number, j: number): number {
    return this.zs[i * (this.nz + 1) + j]!;
  }
  y(i: number, j: number): number {
    return this.ys[i * (this.nz + 1) + j]!;
  }

  /** Height of the triangles at a spot. */
  heightAt(x: number, z: number): number {
    const { zs, ys, nz } = this;
    const at = Math.min(this.nx - 1e-6, Math.max(0, (x + this.half) / this.dx)), i = Math.floor(at), u = at - i;
    const a = i * (nz + 1), d = a + nz + 1;
    const mix = (v: Float32Array, p: number, q: number): number => v[p]! + (v[q]! - v[p]!) * u;
    let lo = 0;
    if (!this.w.channel) lo = Math.min(nz - 1, Math.max(0, Math.floor((z + this.half) / this.dx)));
    else
      for (let hi = nz; hi - lo > 1; ) {
        const m = (lo + hi) >> 1;
        if (mix(zs, a + m, d + m) <= z) lo = m;
        else hi = m;
      }
    // each cell is cut from its far left to its near right corner
    const cut = mix(zs, a + lo + 1, d + lo), yCut = mix(ys, a + lo + 1, d + lo);
    const o = z <= cut ? lo : lo + 1, zo = mix(zs, a + o, d + o), yo = mix(ys, a + o, d + o);
    const k = Math.abs(zo - cut) < 1e-6 ? 0 : Math.min(1, Math.max(0, (z - cut) / (zo - cut)));
    return yCut + (yo - yCut) * k;
  }
}

const grids = new WeakMap<World, BedGrid>();
export function bedGrid(w: World): BedGrid {
  let g = grids.get(w);
  if (!g) grids.set(w, (g = new BedGrid(w)));
  return g;
}

/** Height of the bed as drawn at a spot. Where the simulated bed curves, the flat triangles lie a little above or below it. */
export const drawnBedY = (w: World, x: number, z: number): number => bedGrid(w).heightAt(x, z);

/** The height to draw an animal at: where it is, but never sunk into the bed as drawn. `low`: from its middle down to its underside, in metres. */
export function aboveBed(w: World, p: Vec3, low: number): number {
  return p.y - w.bottomY(p.x, p.z) > 0.6 ? p.y : Math.max(p.y, Math.min(-0.02, drawnBedY(w, p.x, p.z) + low)); // at the shore the ground is drawn dry
}
