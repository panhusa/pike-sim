import { basinFor, type Basin, type Junk, type Solid } from "./basin";
import { clamp, Rng, type Vec3 } from "./math";
import type { Params } from "./params";
import type { WaterId } from "./waters";

export interface Reed {
  x: number;
  z: number;
  radius: number;
  height: number; // metres below the surface the stems reach down from the surface
  /** a floating bank of moss instead of reeds: it hangs from the surface */
  mat?: true;
}
export interface Weed {
  x: number;
  z: number;
  radius: number;
  height: number; // metres up from the bottom
}
export interface Log {
  x: number;
  z: number;
  y: number;
  yaw: number;
  length: number;
  radius: number;
}

/** Which water: the lake and the river of old are laid out here, all others in basin.ts. */
export type MapShape = WaterId;

/** River layout: a meandering channel along x, flowing toward +x, pools (deep, slow) and riffles (wide, shallow, fast). */
const RIVER = {
  /** bounding square = lake size x this */
  sizeMul: 1.6,
  /** water flow (m3/s): speed = flow / cross-section */
  flow: 7,
  maxSpeed: 0.9,
};

/** Game-size water (settings.big): what the game plays on; the biology tests keep the small default. */
export const BIG = {
  lakeMul: 1.8,
  riverLenMul: 2.4,
  /** plant beds per square metre, relative to the small water */
  plantDensity: 2,
  /** blades/fronds per bed, relative to the small water (renderer) */
  bladesPerBed: 1.5,
};

/** How far along a line (0..1) it meets a solid grown by `room`; 1 if it does not. */
function wayTo(s: Solid, p: Vec3, dx: number, dy: number, dz: number, room: number): number {
  const x = p.x - s.x, z = p.z - s.z, r = s.r + room;
  if (s.kind === "rock") {
    const y = p.y - s.y, a = dx * dx + dy * dy + dz * dz, b = x * dx + y * dy + z * dz, c = x * x + y * y + z * z - r * r, q = b * b - a * c;
    const t = q > 0 && c > 0 ? (-b - Math.sqrt(q)) / a : 1;
    return t > 0 && t < 1 ? t : 1;
  }
  // over the ground first, then: is the line below the top there?
  let from = 0, to = 1;
  if (s.kind === "tree") {
    const a = dx * dx + dz * dz, b = x * dx + z * dz, c = x * x + z * z - r * r, q = b * b - a * c;
    if (q <= 0 || a < 1e-9) return 1;
    from = (-b - Math.sqrt(q)) / a;
    to = (-b + Math.sqrt(q)) / a;
  } else {
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    for (const [o, v, h] of [[x * c + z * n, dx * c + dz * n, s.half + room], [z * c - x * n, dz * c - dx * n, r]] as const) {
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(o) > h) return 1;
        continue;
      }
      const [t0, t1] = [(-h - o) / v, (h - o) / v];
      from = Math.max(from, Math.min(t0, t1));
      to = Math.min(to, Math.max(t0, t1));
    }
  }
  if (from < 0) from = 0;
  if (to > 1) to = 1;
  if (from >= to) return 1;
  // the stretch of it that lies below the top
  const top = s.y + room - p.y;
  if (dy > 1e-9) to = Math.min(to, top / dy);
  else if (dy < -1e-9) from = Math.max(from, top / dy);
  else if (top < 0) return 1;
  return from < to ? from : 1;
}

/** The banks of the lake and the river. */
const LAND = { lip: 0.6, rise: 6 / 45, hills: 1 };
const hillPhases = (seed: number): number[] => [1, 2, 3].map((k) => ((Math.abs(Math.sin(seed * 12.9898 + k * 78.233)) * 43758.5453) % 1) * 6.28);

/** A moss bank is thickest in the middle. */
export function matDepth(r: Reed, x: number, z: number): number {
  const d = Math.hypot(x - r.x, z - r.z) / r.radius;
  return d < 1 ? r.height * Math.sqrt(1 - d * d) : 0;
}
/** Where in a reed bed, or under a moss bank, a fish hides (height). */
export const reedShelterY = (r: Reed): number => (r.mat ? -r.height - 0.35 : -r.height * 0.5);

interface Cell {
  reeds: Reed[];
  weeds: Weed[];
  logs: Log[];
  solids: Solid[];
  junk: Junk[];
}

/** Level distance from a point to the side of a solid; negative inside. */
function gapTo(s: Solid, x: number, z: number): number {
  const dx = x - s.x, dz = z - s.z;
  if (s.kind !== "wall") return Math.hypot(dx, dz) - s.r;
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), a = Math.abs(dx * c + dz * n) - s.half, b = Math.abs(dz * c - dx * n) - s.r;
  return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
}

export class World {
  /** side of the square that holds all the water (render and spawn bounds) */
  readonly size: number;
  readonly maxDepth: number;
  readonly shape: MapShape;
  /** game-size water (see BIG) */
  readonly big: boolean;
  /** water area relative to the small default of the same shape */
  readonly areaMul: number;
  readonly reeds: Reed[] = [];
  readonly weeds: Weed[] = [];
  readonly logs: Log[] = [];
  /** what a fish cannot swim through: boulders, walls, standing trees (the newer waters only) */
  readonly solids: Solid[] = [];
  /** what people have thrown in */
  readonly junk: Junk[] = [];
  /** places to lie in wait outside the plant beds */
  readonly lairs: Vec3[] = [];
  /** the lie of one of the newer waters; null for the lake and the river */
  readonly basin: Basin | null;
  /** river shape phases (unused on the lake) */
  private ph = [0, 0, 0, 0];
  /** hill phases for the land around the water (from the seed, without touching the world RNG) */
  private readonly hillPh: number[];

  constructor(p: Params["world"], seed: number, shape: MapShape = "lake", big = false) {
    this.shape = shape;
    this.big = big;
    this.basin = basinFor(shape, seed);
    if (this.basin) {
      const b = this.basin;
      this.size = b.size;
      this.maxDepth = b.maxDepth;
      this.areaMul = b.area / (Math.PI * (p.size / 2) ** 2);
      this.hillPh = hillPhases(seed);
      this.reeds = b.reeds;
      this.weeds = b.weeds;
      this.logs = b.logs;
      this.solids = b.solids;
      this.junk = b.junk;
      this.lairs = b.lairs;
      return;
    }
    this.areaMul = big ? (shape === "river" ? BIG.riverLenMul : BIG.lakeMul * BIG.lakeMul) : 1;
    const beds = big ? this.areaMul * BIG.plantDensity : 1; // plant-bed count multiplier
    const logsK = this.areaMul;
    this.maxDepth = p.maxDepth;
    this.hillPh = hillPhases(seed);
    if (shape === "river") {
      this.size = p.size * RIVER.sizeMul * (big ? BIG.riverLenMul : 1);
      this.buildRiver(seed, beds, logsK);
      return;
    }
    this.size = p.size * (big ? BIG.lakeMul : 1);
    const rng = new Rng(seed);
    const half = this.size / 2;
    // Reed belt on the shallow rim, weed beds on the shelf, a few sunken logs.
    for (let i = 0; i < Math.round(140 * beds); i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = half * rng.range(0.72, 0.93);
      this.reeds.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, radius: rng.range(1.2, 3.2), height: rng.range(0.8, 1.8) });
    }
    for (let i = 0; i < Math.round(90 * beds); i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = half * rng.range(0.35, 0.8);
      this.weeds.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, radius: rng.range(1.5, 4), height: rng.range(0.6, 1.8) });
    }
    for (let i = 0; i < Math.round(6 * logsK); i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = half * rng.range(0.45, 0.8);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      this.logs.push({ x, z, y: -this.depthAt(x, z) + 0.3, yaw: rng.range(0, Math.PI), length: rng.range(3, 6), radius: rng.range(0.2, 0.35) });
    }
  }

  /** Is it the round lake? */
  get round(): boolean {
    return this.shape === "lake";
  }
  /** How close to the shore fish come, m. */
  private get margin(): number {
    return this.basin?.margin ?? 1.5;
  }
  /** Is there a current? */
  get flows(): boolean {
    return this.shape === "river" || !!this.basin?.speed;
  }
  /** Is it long and narrow, with a middle line along x (centreZ, halfWidth)? */
  get channel(): boolean {
    return this.shape === "river" || !!this.basin?.line;
  }

  // ---------------- river ----------------
  private get riverHalfLen(): number {
    return this.size / 2 - 4;
  }
  /** Channel centreline z at x, and its slope. */
  centreZ(x: number): number {
    if (this.basin) return this.basin.line?.z(x) ?? 0;
    const [a, b] = this.ph;
    return 14 * Math.sin(x * 0.045 + a!) + 6 * Math.sin(x * 0.11 + b!);
  }
  centreSlope(x: number): number {
    if (this.basin) return this.basin.line?.slope(x) ?? 0;
    const [a, b] = this.ph;
    return 14 * 0.045 * Math.cos(x * 0.045 + a!) + 6 * 0.11 * Math.cos(x * 0.11 + b!);
  }
  /** 0 = riffle .. 1 = pool at x along the river (the two ends are pools). */
  poolness(x: number): number {
    const [, , c, d] = this.ph;
    const wave = 0.5 + 0.5 * Math.sin(x * 0.085 + c!) * (0.75 + 0.25 * Math.sin(x * 0.031 + d!));
    const end = clamp((Math.abs(x) - (this.riverHalfLen - 22)) / 14, 0, 1);
    return Math.max(wave, end);
  }
  /** Half the channel width (m) at x: riffles spread wide, pools are narrower and deep. */
  halfWidth(x: number): number {
    if (this.basin) return this.basin.line?.wide(x) ?? this.size / 2;
    return 6.5 + 3.5 * (1 - this.poolness(x));
  }
  private channelDepth(x: number): number {
    return 0.7 + this.poolness(x) * (this.maxDepth * 0.75 - 0.7);
  }
  /** Signed lateral offset from the centreline, measured across the channel. */
  private lateral(x: number, z: number): number {
    const s = this.centreSlope(x);
    return (z - this.centreZ(x)) / Math.sqrt(1 + s * s);
  }

  private buildRiver(seed: number, beds: number, logsK: number): void {
    const rng = new Rng(seed);
    this.ph = [rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28)];
    const L = this.riverHalfLen;
    const at = (x: number, u: number): [number, number] => {
      // a point at fraction u (-1..1) across the channel at x
      const s = this.centreSlope(x);
      const n = 1 / Math.sqrt(1 + s * s);
      const off = u * this.halfWidth(x);
      return [x - s * n * off, this.centreZ(x) + n * off];
    };
    // reeds fringe both banks, thicker on slow pool margins
    for (let i = 0; i < Math.round(150 * beds); i++) {
      const x = rng.range(-L + 2, L - 2);
      const [rx, rz] = at(x, (rng.next() < 0.5 ? -1 : 1) * rng.range(0.7, 0.95));
      if (rng.next() > 0.35 + 0.65 * this.poolness(x)) continue;
      this.reeds.push({ x: rx, z: rz, radius: rng.range(1.0, 2.6), height: rng.range(0.6, 1.4) });
    }
    // weed beds in the pools' slack water
    for (let i = 0, cap = Math.round(70 * beds); i < Math.round(120 * beds) && this.weeds.length < cap; i++) {
      const x = rng.range(-L + 3, L - 3);
      if (this.poolness(x) < 0.45) continue;
      const [wx, wz] = at(x, rng.range(-0.7, 0.7));
      this.weeds.push({ x: wx, z: wz, radius: rng.range(1.4, 3.4), height: rng.range(0.6, 1.6) });
    }
    // snags: fallen trees lodged along the banks
    for (let i = 0; i < Math.round(9 * logsK); i++) {
      const x = rng.range(-L + 6, L - 6);
      const [lx, lz] = at(x, (rng.next() < 0.5 ? -1 : 1) * rng.range(0.3, 0.65));
      this.logs.push({ x: lx, z: lz, y: -this.depthAt(lx, lz) + 0.3, yaw: rng.range(0, Math.PI), length: rng.range(3, 6), radius: rng.range(0.2, 0.35) });
    }
  }

  /**
   * Distance (m) from a point to the nearest shore, positive in the water, negative on land.
   * The lake's is radial; the river's is across the channel (and to its two ends).
   */
  edgeDist(x: number, z: number): number {
    if (this.basin) return this.basin.edge(x, z);
    if (this.shape === "lake") return this.size / 2 - Math.hypot(x, z);
    const across = this.halfWidth(x) - Math.abs(this.lateral(x, z));
    return Math.min(across, this.riverHalfLen - Math.abs(x));
  }

  /** Unit horizontal direction from a point toward open water (away from the nearest shore). */
  inward(x: number, z: number): { x: number; z: number } {
    if (this.basin) return this.uphill(this.basin, x, z);
    if (this.shape === "lake") {
      const r = Math.hypot(x, z) || 1;
      return { x: -x / r, z: -z / r };
    }
    const L = this.riverHalfLen;
    if (L - Math.abs(x) < this.halfWidth(x) - Math.abs(this.lateral(x, z))) return { x: -Math.sign(x) || 1, z: 0 };
    const s = this.centreSlope(x);
    const n = 1 / Math.sqrt(1 + s * s);
    const side = Math.sign(this.lateral(x, z)) || 1;
    return { x: s * n * side, z: -n * side };
  }

  /** The way the distance to the shore grows; where it does not (a ridge, a middle line), towards open water. */
  private uphill(b: Basin, x: number, z: number): { x: number; z: number } {
    const h = 0.12;
    let dx = b.edge(x + h, z) - b.edge(x - h, z), dz = b.edge(x, z + h) - b.edge(x, z - h), l = Math.hypot(dx, dz);
    if (l < h * 0.6) {
      const to = b.home(x, z);
      [dx, dz] = [to.x - x, to.z - z];
      l = Math.hypot(dx, dz);
    }
    return l > 1e-9 ? { x: dx / l, z: dz / l } : { x: 1, z: 0 };
  }

  /** Water current (m/s) at a point: zero on the lake; downstream along the river, fastest mid-channel and up high. */
  currentAt(x: number, y: number, z: number, weeds = true): Vec3 {
    if (this.shape === "lake") return { x: 0, y: 0, z: 0 };
    if (this.basin) return this.basinCurrent(this.basin, x, y, z, weeds);
    const hw = this.halfWidth(x);
    const u = this.lateral(x, z) / hw;
    if (Math.abs(u) >= 1) return { x: 0, y: 0, z: 0 };
    const area = 2 * hw * this.channelDepth(x) * 0.6;
    const ends = clamp((this.riverHalfLen - Math.abs(x)) / 10, 0, 1); // fades out in the end pools
    const floor = this.bottomY(x, z);
    const nearBed = clamp((y - floor) / 0.8, 0.35, 1);
    const sp = Math.min(RIVER.maxSpeed, RIVER.flow / area) * (1 - u * u) * nearBed * ends;
    const s = this.centreSlope(x);
    const n = 1 / Math.sqrt(1 + s * s);
    return { x: sp * n, y: 0, z: sp * s * n };
  }

  private basinCurrent(b: Basin, x: number, y: number, z: number, weeds: boolean): Vec3 {
    const e = b.speed ? b.edge(x, z) : 0;
    if (!b.speed || e <= 0) return { x: 0, y: 0, z: 0 };
    const depth = b.floor(x, z, e);
    let sp = b.speed(x, z, e) * clamp((y + depth) / Math.min(0.8, depth * 0.6), 0.3, 1);
    const s = this.centreSlope(x), n = 1 / Math.sqrt(1 + s * s);
    // slack water behind the stones: longest close to the bed, gone well above them
    const cell = this.coverCell(x, z);
    for (const o of cell?.solids ?? []) {
      if (o.kind !== "rock" || o.r < 0.25) continue;
      const dx = x - o.x, dz = z - o.z, down = (dx * n + dz * s * n) / o.r, off = Math.abs(dz * n - dx * s * n) / o.r;
      if (down < 0.3 || down > 4.5 || off > 1.4 || y > o.y + o.r * 1.8) continue;
      sp *= 1 - 0.85 * (1 - clamp((down - 2) / 2.5, 0, 1)) * (1 - clamp((off - 0.7) / 0.7, 0, 1));
    }
    // and among the weeds, where the young live
    if (weeds)
      for (const o of cell?.weeds ?? []) {
        const d = Math.hypot(x - o.x, z - o.z) / o.radius;
        if (d < 1) sp *= 1 - 0.55 * (1 - d ** 4) * (1 - clamp((y + depth - o.height) / 0.3, 0, 1));
      }
    return { x: sp * n, y: 0, z: sp * s * n };
  }

  /** Height of dry land (renderers): a bank rising from the water, gentler further out, rolling hills beyond. */
  bankY(x: number, z: number): number {
    const e = Math.max(0, -this.edgeDist(x, z));
    const land = this.basin?.land ?? LAND;
    const bank = land.lip + Math.min(e, 40) * land.rise + Math.max(0, e - 40) * 0.04;
    if (e <= 6) return bank;
    const h = this.hillPh;
    const a = Math.atan2(z, x);
    const d = Math.hypot(x, z);
    const hills = (Math.sin(a * 3 + h[0]!) * 0.5 + Math.sin(a * 7 + h[1]!) * 0.3 + Math.sin(d * 0.05 + a * 2 + h[2]!) * 0.4 + 1) * 4;
    const t = clamp((e - 6) / 34, 0, 1);
    return bank + hills * land.hills * t * t * (3 - 2 * t);
  }

  /** Water depth in metres at a horizontal position: shallow rim, dished lake. */
  depthAt(x: number, z: number): number {
    if (this.basin) {
      const e = this.basin.edge(x, z);
      return e > 0 ? this.basin.floor(x, z, e) : 0;
    }
    if (this.shape === "river") {
      const u = Math.abs(this.lateral(x, z)) / this.halfWidth(x);
      if (u >= 1 || Math.abs(x) >= this.riverHalfLen) return 0;
      const endFall = clamp((this.riverHalfLen - Math.abs(x)) / 3, 0, 1);
      const ripple = 0.15 * Math.sin(x * 0.4) * Math.sin(z * 0.33);
      return clamp((this.channelDepth(x) * Math.pow(1 - u * u, 0.6) + ripple) * endFall, 0.15, this.maxDepth);
    }
    const r = Math.hypot(x, z) / (this.size / 2);
    if (r >= 1) return 0;
    const dish = Math.sin((1 - r) * Math.PI * 0.5);
    const ripple = 0.25 * Math.sin(x * 0.18) * Math.sin(z * 0.15);
    return clamp(0.2 + dish * (this.maxDepth - 0.2) + ripple * dish, 0.15, this.maxDepth);
  }

  bottomY(x: number, z: number): number {
    return -this.depthAt(x, z);
  }

  /** Is the horizontal position inside the lake basin? */
  inWater(x: number, z: number): boolean {
    if (!this.round) return this.edgeDist(x, z) > Math.min(1, this.margin - 0.1);
    return Math.hypot(x, z) < this.size / 2 - 1;
  }

  /**
   * Cover density in [0,1] at a point: how much vegetation or wood hides a fish there.
   * Used by both camouflage (pike) and shelter-seeking (prey).
   */
  coverAt(pos: Vec3): number {
    const cell = this.coverCell(pos.x, pos.z);
    if (!cell) return 0;
    let c = 0;
    for (const r of cell.reeds) {
      const d = Math.hypot(pos.x - r.x, pos.z - r.z);
      if (r.mat) {
        // dark under a moss bank, right out to its rim
        if (d < r.radius && pos.y > -r.height - 1.1) c = Math.max(c, Math.min(0.9, (1 - d / r.radius) * 2.6));
      } else if (d < r.radius && pos.y > -r.height - 0.2) c = Math.max(c, 1 - d / r.radius);
    }
    if (cell.weeds.length) {
      const floor = this.bottomY(pos.x, pos.z);
      for (const w of cell.weeds) {
        const d = Math.hypot(pos.x - w.x, pos.z - w.z);
        if (d < w.radius && pos.y < floor + w.height) c = Math.max(c, (1 - d / w.radius) * 0.9);
      }
    }
    for (const l of cell.logs) {
      const d = Math.hypot(pos.x - l.x, pos.z - l.z);
      if (d < l.length * 0.6 && Math.abs(pos.y - l.y) < 0.8) c = Math.max(c, 0.6 * (1 - d / (l.length * 0.6)));
    }
    for (const s of cell.solids) {
      const top = s.kind === "rock" ? s.y + s.r : s.y;
      if (s.kind === "ridge" || pos.y > top + 0.2) continue;
      const near = 1 - gapTo(s, pos.x, pos.z) / 0.9;
      if (near > 0) c = Math.max(c, Math.min(0.65, (s.kind === "tree" ? 0.45 : 0.4 + s.r * 0.35) * Math.min(1, near * 1.5)));
    }
    for (const j of cell.junk) {
      const d = Math.hypot(pos.x - j.x, pos.z - j.z), r = j.kind === "boat" ? 2 : 0.9;
      if (d < r && pos.y < this.bottomY(j.x, j.z) + 0.9) c = Math.max(c, 0.6 * Math.min(1, (1 - d / r) * 2));
    }
    return clamp(c, 0, 1);
  }

  // Uniform grid over the lake: each cell lists the features whose cover radius touches it, so coverAt
  // checks a handful of patches instead of all ~240 (it runs per prey x pike every step). Built lazily
  // from the feature arrays; results are identical to a full scan.
  private static readonly CELL = 4;
  private grid: Cell[] | null = null;
  private gridN = 0;

  private coverCell(x: number, z: number): Cell | null {
    if (!this.grid) this.buildGrid();
    const half = this.size / 2 + World.CELL;
    const i = Math.floor((x + half) / World.CELL);
    const j = Math.floor((z + half) / World.CELL);
    if (i < 0 || j < 0 || i >= this.gridN || j >= this.gridN) return null;
    return this.grid![j * this.gridN + i]!;
  }

  private buildGrid(): void {
    const C = World.CELL;
    const half = this.size / 2 + C; // one cell of padding past the shore
    const n = (this.gridN = Math.ceil(this.size / C) + 2);
    const g = (this.grid = Array.from({ length: n * n }, (): Cell => ({ reeds: [], weeds: [], logs: [], solids: [], junk: [] })));
    const add = <T>(pick: (c: Cell) => T[], item: T, x: number, z: number, r: number): void => {
      const i0 = Math.max(0, Math.floor((x - r + half) / C));
      const i1 = Math.min(n - 1, Math.floor((x + r + half) / C));
      const j0 = Math.max(0, Math.floor((z - r + half) / C));
      const j1 = Math.min(n - 1, Math.floor((z + r + half) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) pick(g[j * n + i]!).push(item);
    };
    for (const r of this.reeds) add((c) => c.reeds, r, r.x, r.z, r.radius);
    for (const w of this.weeds) add((c) => c.weeds, w, w.x, w.z, w.radius);
    for (const l of this.logs) add((c) => c.logs, l, l.x, l.z, l.length * 0.6);
    // as far as they are felt: the slack water behind a stone, the hiding place beside a wall
    for (const s of this.solids) if (s.kind !== "ridge") add((c) => c.solids, s, s.x, s.z, s.kind === "rock" && this.flows ? s.r * 4.7 : s.r + s.half + 1.6);
    for (const j of this.junk) add((c) => c.junk, j, j.x, j.z, 2);
  }

  /** How far down the moss reaches here, 0 where there is none. */
  roofAt(x: number, z: number): number {
    let low = 0;
    for (const r of this.coverCell(x, z)?.reeds ?? []) if (r.mat) low = Math.max(low, matDepth(r, x, z));
    return low;
  }

  /** Is a point inside a boulder, a wall or a tree? */
  inSolid(p: Vec3): boolean {
    return (this.coverCell(p.x, p.z)?.solids ?? []).some((s) => {
      if (s.kind === "rock") return Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < s.r;
      return s.kind !== "ridge" && p.y < s.y && gapTo(s, p.x, p.z) < 0;
    });
  }

  /** Slide a point out of whatever it is in, sideways (over the top only from just below it). `room`: how far to stay off. */
  private outOfSolids(pos: Vec3, room: number): boolean {
    let hit = false;
    for (const s of this.coverCell(pos.x, pos.z)?.solids ?? []) {
      const need = s.r + room;
      let dx = pos.x - s.x, dz = pos.z - s.z;
      if (s.kind === "rock") {
        const dy = pos.y - s.y, d = Math.hypot(dx, dy, dz);
        if (d >= need) continue;
        // out along the ground: a stone is gone round, or over if the fish is already near its top
        const flat = Math.sqrt(Math.max(0, need * need - dy * dy)), l = Math.hypot(dx, dz);
        if (dy > need * 0.8) pos.y = s.y + Math.sqrt(Math.max(0, need * need - l * l)) + 1e-4;
        else {
          if (l < 1e-6) [dx, dz] = [1, 0];
          const k = (flat + 1e-4) / (l < 1e-6 ? 1 : l);
          pos.x = s.x + dx * k;
          pos.z = s.z + dz * k;
        }
        hit = true;
        continue;
      }
      if (s.kind === "ridge" || pos.y >= s.y + room) continue;
      if (s.kind === "tree") {
        const l = Math.hypot(dx, dz);
        if (l >= need) continue;
        if (l < 1e-6) [dx, dz] = [1, 0];
        const k = (need + 1e-4) / (l < 1e-6 ? 1 : l);
        pos.x = s.x + dx * k;
        pos.z = s.z + dz * k;
        hit = true;
        continue;
      }
      const c = Math.cos(s.yaw), n = Math.sin(s.yaw), along = dx * c + dz * n, off = dz * c - dx * n;
      if (Math.abs(along) >= s.half + room || Math.abs(off) >= need) continue;
      hit = true;
      if (s.y + room - pos.y < 0.12) {
        pos.y = s.y + room + 1e-4;
        continue;
      }
      // the nearest face: a side, or an end
      const a = Math.abs(off) - need, b = Math.abs(along) - s.half - room;
      const u = a >= b ? along : (along < 0 ? -1 : 1) * (s.half + room + 1e-4), v = a >= b ? (off < 0 ? -1 : 1) * (need + 1e-4) : off;
      pos.x = s.x + u * c - v * n;
      pos.z = s.z + u * n + v * c;
    }
    return hit;
  }

  /** Out of every stone, wall and tree, and still in the water. */
  private clearSolids(pos: Vec3, room: number): boolean {
    let hit = false;
    for (let k = 0; k < 6; k++) {
      pos.y = Math.max(pos.y, this.bottomY(pos.x, pos.z) + room);
      if (!this.outOfSolids(pos, room)) {
        if (this.edgeDist(pos.x, pos.z) > this.margin - 0.5) return hit;
        this.pushInside(pos, this.margin - 0.3);
      }
      hit = true;
    }
    if (!this.inSolid(pos) && this.edgeDist(pos.x, pos.z) > this.margin - 0.5) return true;
    // wedged between stones, or a stone and the shore: the nearest free spot
    for (let r = 0.25; r < 6; r += 0.25)
      for (let a = 0; a < 12; a++) {
        const x = pos.x + Math.cos(a * 0.5236) * r, z = pos.z + Math.sin(a * 0.5236) * r;
        if (this.edgeDist(x, z) < this.margin - 0.3) continue;
        const at = { x, y: Math.max(pos.y, this.bottomY(x, z) + room), z };
        if (this.inSolid(at) || this.outOfSolids({ ...at }, room)) continue;
        pos.x = at.x;
        pos.y = at.y;
        pos.z = at.z;
        return true;
      }
    return true;
  }

  /** Push a point (the camera) out of what it is in, `room` metres clear. */
  keepOut(pos: Vec3, room: number): void {
    for (let k = 0; k < 4 && this.outOfSolids(pos, room); k++);
  }

  /** How much of the way from a fish to an eye is free of stones, walls and trees: 0..1. `room`: how wide the view is, m. */
  freeSight(from: Vec3, to: Vec3, room: number): number {
    if (!this.solids.length) return 1;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, far = Math.hypot(dx, dy, dz);
    if (far < 1e-6) return 1;
    let free = 1;
    const seen = new Set<Solid>();
    for (let d = 0, n = Math.ceil(far / 1.5); d <= n; d++)
      for (const s of this.coverCell(from.x + (dx * d) / n, from.z + (dz * d) / n)?.solids ?? []) {
        if (seen.has(s)) continue;
        seen.add(s);
        // a fish that touches a stone still sees past it
        const gap = s.kind === "rock" ? Math.hypot(from.x - s.x, from.y - s.y, from.z - s.z) - s.r : from.y > s.y ? room : gapTo(s, from.x, from.z);
        free = Math.min(free, wayTo(s, from, dx, dy, dz, Math.min(room, Math.max(0, gap * 0.8))));
      }
    return free;
  }

  /** A long fish: keep its nose out of the stones as well as its middle. `half`: middle to nose, m. */
  clearNose(pos: Vec3, yaw: number, pitch: number, half: number, room: number): void {
    if (!this.solids.length || half <= 0) return;
    const c = Math.cos(pitch) * half, nose = { x: pos.x + Math.cos(yaw) * c, y: pos.y + Math.sin(pitch) * half, z: pos.z + Math.sin(yaw) * c };
    const was = { ...nose };
    if (!this.outOfSolids(nose, room)) return;
    pos.x += nose.x - was.x;
    pos.y += nose.y - was.y;
    pos.z += nose.z - was.z;
    // the push may have moved the middle into the next stone
    this.confine(pos, 0.1);
  }

  /** Water with nothing solid nearer than `room`. */
  private isFree(p: Vec3, room: number): boolean {
    return this.edgeDist(p.x, p.z) > this.margin - 0.1 && !this.outOfSolids({ ...p }, room);
  }

  /** Can a fish swim `ahead` m on along its heading before its nose (`half` before its middle) touches something? */
  openAhead(pos: Vec3, yaw: number, half: number, ahead: number): boolean {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let d = 0, far = half + ahead; d < far + 0.1; d += 0.1) {
      const at = Math.min(d, far);
      if (!this.isFree({ x: pos.x + c * at, y: pos.y, z: pos.z + s * at }, 0.05)) return false;
    }
    return true;
  }

  /** The way past what stands before a fish: 1 to its right, -1 to its left, 0 over the top; null if nothing does, or there is no way near. */
  wayPast(pos: Vec3, yaw: number, half: number): -1 | 0 | 1 | null {
    if (this.openAhead(pos, yaw, half, 0.15)) return null;
    for (let d = 0.1; d < 2.6; d += 0.1) {
      for (const side of [1, -1] as const)
        if (this.openAhead({ x: pos.x - Math.sin(yaw) * side * d, y: pos.y, z: pos.z + Math.cos(yaw) * side * d }, yaw, half, 0.4)) return side;
      if (d < 1.5 && pos.y + d < -0.12 && this.openAhead({ ...pos, y: pos.y + d }, yaw, half, 0.4)) return 0;
    }
    return null;
  }

  /** Any spot of the water's square, or of a channel: for whoever looks for a place by trying (it may still be on land). */
  scatter(rng: Pick<Rng, "range">): { x: number; z: number } {
    const line = this.basin?.line;
    if (!line) return { x: rng.range(-0.5, 0.5) * this.size, z: rng.range(-0.5, 0.5) * this.size };
    const x = rng.range(-1, 1) * (line.half - 6);
    return line.at(x, rng.range(-1, 1) * line.wide(x));
  }

  /** Keep a leaping fish over the lake (horizontal limit only). */
  confineXZ(pos: Vec3): void {
    if (!this.round) {
      this.pushInside(pos, this.margin);
      return;
    }
    const maxR = this.size / 2 - 1.5;
    const r = Math.hypot(pos.x, pos.z);
    if (r > maxR) {
      pos.x *= maxR / r;
      pos.z *= maxR / r;
    }
  }

  /** Not on the round lake: push a point back into the water until it is `margin` from the bank. */
  private pushInside(pos: Vec3, margin: number): boolean {
    let hit = false;
    if (this.basin && this.basin.edge(pos.x, pos.z) < -12) {
      const to = this.basin.home(pos.x, pos.z); // far out on land: straight home
      pos.x = to.x;
      pos.z = to.z;
      return true;
    }
    for (let i = 0; i < 4; i++) {
      const e = this.edgeDist(pos.x, pos.z);
      if (e >= margin) break;
      const d = this.inward(pos.x, pos.z);
      pos.x += d.x * (margin - e + 0.01);
      pos.z += d.z * (margin - e + 0.01);
      hit = true;
    }
    return hit;
  }

  /** Keep a camera (or anything) over the water horizontally, `margin` from the shore. */
  clampXZ(pos: { x: number; z: number }, margin: number): void {
    if (!this.round) {
      this.pushInside(pos as Vec3, margin);
      return;
    }
    const maxR = this.size / 2 - margin;
    const r = Math.hypot(pos.x, pos.z);
    if (r > maxR) {
      pos.x *= maxR / r;
      pos.z *= maxR / r;
    }
  }

  /** Keep a fish inside the water volume; returns true if it was pushed back. */
  confine(pos: Vec3, margin = 0.15): boolean {
    let hit = false;
    if (!this.round) hit = this.pushInside(pos, this.margin);
    else {
      const maxR = this.size / 2 - 1.5;
      const r = Math.hypot(pos.x, pos.z);
      if (r > maxR) {
        pos.x *= maxR / r;
        pos.z *= maxR / r;
        hit = true;
      }
    }
    if (this.solids.length && this.clearSolids(pos, margin)) hit = true;
    if (this.basin) {
      const roof = this.roofAt(pos.x, pos.z);
      if (roof > 0 && pos.y > -roof - margin) {
        pos.y = -roof - margin;
        hit = true;
      }
    }
    const floor = this.bottomY(pos.x, pos.z) + margin;
    if (pos.y < floor) {
      pos.y = floor;
      hit = true;
    }
    if (pos.y > -margin) {
      pos.y = -margin;
      hit = true;
    }
    return hit;
  }
}
