import * as THREE from "three";
import type { BedGrid } from "./bedGrid";

/**
 * Distance culling against the water's own absorption. Every lit material fades to the water colour as
 * 1 - exp(-density * distance) with density = 2.2 / max(visibility, 1.5) (see waterLook / absorption.glsl).
 * Past this radius less than 0.5 % of an object's own colour is left (well under one 8-bit step against
 * the water tint), so geometry there is invisible and need not be drawn. Infinity in the air: seen from
 * above, reeds stand in clear air and the water surface is see-through.
 */
export function fogCullRadius(visibilityM: number, cameraInAir: boolean): number {
  if (cameraInAir) return Infinity;
  return (Math.log(200) * Math.max(visibilityM, 1.5)) / 2.2;
}

/** The camera has to move this far (m) before a cull is repacked; the kept radius is padded by the same amount. */
export const CULL_STEP = 1;
/** In the air the camera may turn this far (rad) or rise this far (m) before a repack; the cone and height are padded by it. */
export const AIR_TURN_STEP = 0.18;
export const AIR_RISE_STEP = 0.25;
/**
 * Half-width (rad) of the ground-plane wedge kept in front of an airborne camera: half the horizontal field
 * of view of a wide phone screen (65 deg vertical at 2.3:1 is about 55 deg) plus room for the turn step.
 */
export const AIR_CONE_HALF = 1.15;

/** True when a cull last packed for `l` may miss something visible from `v` (the padding is used up). */
function needsRepack(l: CullView | null, v: CullView): boolean {
  if (!l) return true;
  if ((l.radius === Infinity) !== (v.radius === Infinity)) return true;
  if (v.radius === Infinity) {
    if (!v.air || !l.air) return !!v.air !== !!l.air;
    const turn = Math.abs(Math.atan2(l.air.fx * v.air.fz - l.air.fz * v.air.fx, l.air.fx * v.air.fx + l.air.fz * v.air.fz));
    return Math.hypot(v.x - l.x, v.z - l.z) >= CULL_STEP || turn >= AIR_TURN_STEP || v.air.y - l.air.y >= AIR_RISE_STEP || Math.abs(v.air.waterRadius - l.air.waterRadius) >= CULL_STEP;
  }
  return Math.hypot(v.x - l.x, v.z - l.z) + Math.abs(v.radius - l.radius) >= CULL_STEP;
}

/** The airborne camera, for a cull that knows what the water still hides and what is behind the camera. */
export interface AirView {
  /** camera height above the surface (m, > 0) */
  y: number;
  /** horizontal forward of the camera (unit or zero when looking straight up or down) */
  fx: number;
  fz: number;
  /** fogCullRadius(visibility, false): the underwater absorption radius */
  waterRadius: number;
}

export interface CullView {
  x: number;
  z: number;
  /** fogCullRadius(); Infinity draws everything */
  radius: number;
  /** set when the camera is in the air (radius Infinity): culls by underwater path and the view wedge */
  air?: AirView;
}

/**
 * Seen from the air, a point `depth` m under the surface, `horiz` m away (on the ground plane) from a camera
 * `camY` m up: the shader absorbs it over the underwater share of the straight camera ray (underwaterShare in
 * absorption.glsl). True while that path is shorter than `waterRadius`, i.e. some of its colour still shows.
 */
export function seenFromAir(horiz: number, depth: number, camY: number, waterRadius: number): boolean {
  if (depth <= 0) return true;
  const vert = camY + depth;
  return (Math.hypot(horiz, vert) * depth) / vert <= waterRadius;
}

/** True when ground point (dx, dz) from the camera lies in the kept wedge, or is too near for the wedge to matter. */
export function inAirWedge(dx: number, dz: number, a: AirView, near: number): boolean {
  const d = Math.hypot(dx, dz);
  if (d <= near) return true;
  const f = Math.hypot(a.fx, a.fz);
  if (f < 0.2) return true; // looking almost straight down or up: the whole ring around is in view
  return (dx * a.fx + dz * a.fz) / (d * f) >= Math.cos(AIR_CONE_HALF);
}

/** Within this many camera heights (plus the instance reach) everything is kept in the air: the view looks down there. */
const AIR_NEAR_HEIGHTS = 3;

/** A coarser model for the instances past `fromM` (m from the camera, on the ground plane). It shares the material, so no new shader; one more draw call. */
export interface FarModel {
  mesh: THREE.InstancedMesh;
  fromM: number;
}

/** One mesh being filled with the instances it draws. */
class Pack {
  private k = 0;
  constructor(readonly mesh: THREE.InstancedMesh) {}

  start(): void {
    this.k = 0;
  }
  /** always copy: the buffers still hold the previous pack, so slot k is not instance k */
  add(mats: Float32Array, cols: Float32Array | null, i: number): void {
    (this.mesh.instanceMatrix.array as Float32Array).set(mats.subarray(i * 16, i * 16 + 16), this.k * 16);
    if (cols && this.mesh.instanceColor) (this.mesh.instanceColor.array as Float32Array).set(cols.subarray(i * 3, i * 3 + 3), this.k * 3);
    this.k++;
  }
  finish(): void {
    const m = this.mesh;
    m.count = this.k;
    m.instanceMatrix.clearUpdateRanges();
    m.instanceMatrix.addUpdateRange(0, this.k * 16);
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) {
      m.instanceColor.clearUpdateRanges();
      m.instanceColor.addUpdateRange(0, this.k * 3);
      m.instanceColor.needsUpdate = true;
    }
  }
}

/**
 * Keeps only the instances of an InstancedMesh whose base lies within the cull radius (plus `margin`, the
 * instance's own reach) of the camera, measured on the ground plane (never more than the true distance).
 * The full set is snapshotted at construction; kept instances are packed to the front and `count` is cut.
 * With a `far` model the ones past its distance are drawn by that mesh instead.
 */
export class InstanceCull {
  private readonly mats: Float32Array;
  private readonly cols: Float32Array | null;
  private readonly xs: Float32Array;
  private readonly zs: Float32Array;
  /** world height of each instance's highest point (from the geometry's bounding box) */
  private readonly tops: Float32Array;
  private readonly total: number;
  private readonly near: Pack;
  private readonly far: Pack | null;
  private readonly fromM: number;
  private last: CullView | null = null;

  /**
   * `airThinM`: in the air, past this ground distance only every second instance is kept (Low quality reeds:
   * single blades are under a pixel there, the clump still reads). Infinity keeps all.
   */
  constructor(
    readonly mesh: THREE.InstancedMesh,
    private readonly margin: number,
    private readonly airThinM = Infinity,
    far?: FarModel,
  ) {
    const n = (this.total = mesh.count);
    this.mats = mesh.instanceMatrix.array.slice(0, n * 16) as Float32Array;
    this.cols = mesh.instanceColor ? (mesh.instanceColor.array.slice(0, n * 3) as Float32Array) : null;
    this.near = new Pack(mesh);
    this.far = far ? new Pack(far.mesh) : null;
    this.fromM = far?.fromM ?? Infinity;
    if (far) {
      far.mesh.count = 0;
      if (this.cols && !far.mesh.instanceColor) far.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(far.mesh.instanceMatrix.count * 3), 3);
    }
    this.xs = new Float32Array(n);
    this.zs = new Float32Array(n);
    this.tops = new Float32Array(n);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = new THREE.Box3();
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      this.xs[i] = this.mats[i * 16 + 12]!;
      this.zs[i] = this.mats[i * 16 + 14]!;
      m4.fromArray(this.mats, i * 16);
      this.tops[i] = box.copy(mesh.geometry.boundingBox!).applyMatrix4(m4).max.y;
    }
  }

  /** Instances in the full (uncut) set. */
  get size(): number {
    return this.total;
  }

  /** Whether instance i, (dx, dz) from the camera, can be seen at all from `v`. */
  private kept(i: number, dx: number, dz: number, v: CullView): boolean {
    if (v.radius !== Infinity) {
      const r = v.radius + this.margin + CULL_STEP;
      return dx * dx + dz * dz <= r * r;
    }
    if (!v.air) return true;
    // in the air: drop what the water swallows on the way to the camera, and what is behind the camera
    const a = v.air;
    const camY = a.y + AIR_RISE_STEP;
    const horiz = Math.max(0, Math.hypot(dx, dz) - this.margin - CULL_STEP);
    if (i & 1 && horiz > this.airThinM) return false;
    return seenFromAir(horiz, -this.tops[i]!, camY, a.waterRadius + CULL_STEP) && inAirWedge(dx, dz, a, AIR_NEAR_HEIGHTS * camY + this.margin + CULL_STEP);
  }

  update(v: CullView): void {
    if (!needsRepack(this.last, v)) return;
    this.last = { ...v };
    const { near, far } = this;
    const from2 = this.fromM * this.fromM;
    near.start();
    far?.start();
    for (let i = 0; i < this.total; i++) {
      const dx = this.xs[i]! - v.x;
      const dz = this.zs[i]! - v.z;
      if (!this.kept(i, dx, dz, v)) continue;
      (far && dx * dx + dz * dz > from2 ? far : near).add(this.mats, this.cols, i);
    }
    near.finish();
    far?.finish();
  }
}

/**
 * Cuts a rotated PlaneGeometry grid (rotateX(-PI/2), `seg` x `seg` cells over `size` m, centred on the origin)
 * down to the square of cells around the camera by rewriting its index. Normals and colours were computed on
 * the full grid first, so there are no seams. One draw call, as before.
 */
export class GridCull {
  private readonly full: Uint16Array | Uint32Array;
  private readonly index: THREE.BufferAttribute;
  private last: CullView | null = null;

  constructor(
    private readonly geo: THREE.BufferGeometry,
    private readonly size: number,
    private readonly seg: number,
  ) {
    const idx = geo.index!;
    this.full = (idx.array as Uint16Array | Uint32Array).slice();
    this.index = idx;
  }

  update(v: CullView): void {
    if (!needsRepack(this.last, v)) return;
    this.last = { ...v };
    const dst = this.index.array as Uint16Array | Uint32Array;
    let n = 0;
    if (v.radius === Infinity) {
      dst.set(this.full);
      n = this.full.length;
    } else {
      const cell = this.size / this.seg;
      const half = this.size / 2;
      const r = v.radius + CULL_STEP + cell;
      const clampCell = (c: number): number => Math.min(this.seg - 1, Math.max(0, Math.floor(c)));
      const x0 = clampCell((v.x - r + half) / cell);
      const x1 = clampCell((v.x + r + half) / cell);
      const z0 = clampCell((v.z - r + half) / cell);
      const z1 = clampCell((v.z + r + half) / cell);
      const inside = v.x + r > -half && v.x - r < half && v.z + r > -half && v.z - r < half;
      if (inside) {
        for (let iz = z0; iz <= z1; iz++) {
          const a = (iz * this.seg + x0) * 6;
          const b = (iz * this.seg + x1 + 1) * 6;
          dst.set(this.full.subarray(a, b), n);
          n += b - a;
        }
      }
    }
    this.geo.setDrawRange(0, n);
    this.index.clearUpdateRanges();
    this.index.addUpdateRange(0, n);
    this.index.needsUpdate = true;
  }
}

/** Cuts a channel's bed, whose index runs column after column (bedGeometry), down to the stretch around the camera. */
export class ColumnCull {
  private last: CullView | null = null;
  constructor(
    private readonly geo: THREE.BufferGeometry,
    private readonly grid: BedGrid,
  ) {}
  update(v: CullView): void {
    if (!needsRepack(this.last, v)) return;
    this.last = { ...v };
    const { nx, nz, half } = this.grid, per = nz * 6, dx = (2 * half) / nx, r = v.radius + CULL_STEP;
    const from = Math.min(nx, Math.max(0, Math.floor((v.x - r + half) / dx))), to = Math.min(nx, Math.max(0, Math.ceil((v.x + r + half) / dx)));
    if (v.radius === Infinity) this.geo.setDrawRange(0, nx * per);
    else this.geo.setDrawRange(from * per, (to - from) * per);
  }
}

/** Triangles of one mesh as the renderer would submit them (index or position count, draw range, instance count). */
export function meshTriangles(o: THREE.Mesh): number {
  const g = o.geometry;
  const verts = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
  const start = Math.max(0, g.drawRange.start);
  const count = Math.max(0, Math.min(verts, g.drawRange.start + g.drawRange.count) - start);
  const ig = g instanceof THREE.InstancedBufferGeometry && Number.isFinite(g.instanceCount) ? g.instanceCount : 1;
  const instances = (o instanceof THREE.InstancedMesh ? o.count : 1) * ig;
  return Math.floor(count / 3) * instances;
}

/**
 * Triangles a camera draws from `root` per frame: visible meshes (the whole parent chain) on a layer the
 * camera sees. No frustum test, so it is the worst case over every view direction from that spot.
 * Points and lines count as no triangles.
 */
export function trianglesOf(root: THREE.Object3D, camera: THREE.Camera, byName?: Map<string, number>): number {
  let sum = 0;
  const walk = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    if (o instanceof THREE.Mesh && o.layers.test(camera.layers)) {
      const t = meshTriangles(o);
      sum += t;
      if (byName && t) {
        const k = o.name || o.geometry.type;
        byName.set(k, (byName.get(k) ?? 0) + t);
      }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return sum;
}

const fwd = new THREE.Vector3();
/** The cull view for a camera at `cam`: the absorption radius under water, the air view above it. */
export function cullView(camera: THREE.Camera, cam: { x: number; y: number; z: number }, visibilityM: number): CullView & { y: number } {
  const radius = fogCullRadius(visibilityM, cam.y > 0);
  if (cam.y <= 0) return { x: cam.x, y: cam.y, z: cam.z, radius };
  camera.getWorldDirection(fwd);
  return { x: cam.x, y: cam.y, z: cam.z, radius, air: { y: cam.y, fx: fwd.x, fz: fwd.z, waterRadius: fogCullRadius(visibilityM, false) } };
}
