/**
 * The lie of the newer waters: how far it is to the shore, how deep it is, how it flows and what stands in it. The lake
 * and the river of old are written out in world.ts; World asks a Basin for everything else. All of it is worked out from
 * the seed, in metres; the bounding square is centred on the origin, and a current runs towards +x.
 */
import { clamp, Rng, type Vec3 } from "./math";
import type { WaterId } from "./waters";
import type { Log, Reed, Weed } from "./world";

export interface Solid {
  /** rock: a ball, half sunk. wall: a box. tree: an upright trunk. ridge: a stone lying on a groyne, only drawn */
  kind: "rock" | "wall" | "tree" | "ridge";
  x: number;
  z: number;
  /** rock: height of its middle; wall and tree: height of the top */
  y: number;
  /** radius; for a wall half its thickness */
  r: number;
  /** wall: which way it runs and half its length */
  yaw: number;
  half: number;
}
export type JunkKind = "tyre" | "barrel" | "bike" | "trolley" | "crate" | "boat";
export interface Junk {
  kind: JunkKind;
  x: number;
  z: number;
  yaw: number;
  tilt: number;
}

export interface Basin {
  /** side of the bounding square */
  size: number;
  maxDepth: number;
  /** m2 of water */
  area: number;
  /** metres to the nearest shore: positive in the water */
  edge(x: number, z: number): number;
  /** depth `e` metres from the shore, e > 0 */
  floor(x: number, z: number, e: number): number;
  /** somewhere in open water, not far away */
  home(x: number, z: number): { x: number; z: number };
  /** a water with a middle line along x: a channel */
  line?: Line;
  /** 1 where the sides are masonry, 0 where they are earth */
  quay?(x: number): number;
  /** speed (m/s) along the line, high in the water */
  speed?(x: number, z: number, e: number): number;
  /** the land: height of the step at the shore, slope behind it, height of the hills beyond */
  land: { lip: number; rise: number; hills: number };
  /** how close to the shore fish come, m (1.5) */
  margin?: number;
  reeds: Reed[];
  weeds: Weed[];
  logs: Log[];
  solids: Solid[];
  junk: Junk[];
  /** places to lie in wait that are not in a plant bed */
  lairs: Vec3[];
}

const TAU = Math.PI * 2;
/** Height of a course of stones in a wall, m. */
export const COURSE_M = 0.25;
/** 0 at 0 .. 1 at 1, soft at both ends. */
const soft = (t: number): number => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
const bump = (d: number, width: number): number => Math.exp(-(d * d) / (width * width));

/** The middle line of a channel along x, `half` metres to each end, and its half width. */
export class Line {
  constructor(
    readonly half: number,
    readonly z: (x: number) => number,
    readonly slope: (x: number) => number,
    readonly wide: (x: number) => number,
  ) {}
  /** Metres to the side of the middle, + towards +z. */
  side(x: number, z: number): number {
    const s = this.slope(x);
    return (z - this.z(x)) / Math.sqrt(1 + s * s);
  }
  /** The spot `off` metres to the side of the middle at x. */
  at(x: number, off: number): { x: number; z: number } {
    const s = this.slope(x), n = 1 / Math.sqrt(1 + s * s);
    return { x: x - s * n * off, z: this.z(x) + n * off };
  }
  edge(x: number, z: number): number {
    return Math.min(this.wide(clamp(x, -this.half, this.half)) - Math.abs(this.side(x, z)), this.half - Math.abs(x));
  }
  home(x: number): { x: number; z: number } {
    const k = clamp(x, -this.half + 6, this.half - 6);
    return { x: k, z: this.z(k) };
  }
}

type Draft = Omit<Basin, "area" | "reeds" | "weeds" | "logs" | "solids" | "junk" | "lairs">;

/** Fills a basin with what grows and lies in it. Every place is tried until it is in the water at the distance asked for. */
class Planter {
  readonly basin: Basin;
  constructor(readonly rng: Rng, draft: Draft) {
    let wet = 0;
    const n = 220, cell = draft.size / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (draft.edge((i + 0.5) * cell - draft.size / 2, (j + 0.5) * cell - draft.size / 2) > 0) wet++;
    this.basin = { ...draft, area: wet * cell * cell, reeds: [], weeds: [], logs: [], solids: [], junk: [], lairs: [] };
  }
  depth(x: number, z: number): number {
    const e = this.basin.edge(x, z);
    return e > 0 ? this.basin.floor(x, z, e) : 0;
  }
  /** `n` spots whose distance from the shore and depth are in range; fewer when the water has no room for them. */
  spots(n: number, from: number, to: number, fits: (x: number, z: number, e: number, depth: number) => boolean = () => true): { x: number; z: number; depth: number }[] {
    const out: { x: number; z: number; depth: number }[] = [], b = this.basin, r = this.rng;
    for (let guard = n * 400; out.length < n && guard > 0; guard--) {
      let x = r.range(-0.5, 0.5) * b.size, z = r.range(-0.5, 0.5) * b.size;
      if (b.line) ({ x, z } = b.line.at((x = r.range(-1, 1) * (b.line.half - 1)), r.range(-1, 1) * b.line.wide(x)));
      const e = b.edge(x, z);
      if (e < from || e > to) continue;
      const depth = b.floor(x, z, e);
      if (fits(x, z, e, depth)) out.push({ x, z, depth });
    }
    return out;
  }
  reeds(n: number, from: number, to: number, radius: [number, number], fits?: (x: number, z: number, e: number, depth: number) => boolean): void {
    const r = this.rng;
    for (const p of this.spots(n, from, to, (x, z, e, d) => d < 2.2 && (fits?.(x, z, e, d) ?? true))) this.basin.reeds.push({ x: p.x, z: p.z, radius: r.range(...radius), height: r.range(0.6, 1.5) });
  }
  weeds(n: number, from: number, to: number, radius: [number, number], height: [number, number], depth: [number, number]): void {
    const r = this.rng;
    for (const p of this.spots(n, from, to, (_x, _z, _e, d) => d > depth[0] && d < depth[1])) this.basin.weeds.push({ x: p.x, z: p.z, radius: r.range(...radius), height: Math.min(p.depth * 0.8, r.range(...height)) });
  }
  logs(n: number, from: number, to: number): void {
    const r = this.rng;
    for (const p of this.spots(n, from, to)) this.basin.logs.push({ x: p.x, z: p.z, y: -p.depth + 0.25, yaw: r.range(0, Math.PI), length: r.range(3, 6), radius: r.range(0.16, 0.34) });
  }
  /** Boulders, small ones by far the most. `sunk`: how far the middle lies above the bed, in radii. */
  rocks(n: number, from: number, to: number, size: [number, number], sunk = 0.3, fits?: (x: number, z: number, e: number, depth: number) => boolean, lane?: (x: number) => number): void {
    const r = this.rng;
    for (const p of this.spots(n, from, to, fits)) {
      const s = size[0] + (size[1] - size[0]) * r.next() ** 2.4;
      // a way through for big fish: nothing but pebbles in the lane
      if (lane && s > 0.24 && Math.abs(this.basin.line!.side(p.x, p.z) - lane(p.x)) < s + 0.75) continue;
      if (this.basin.solids.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + s + (o.kind === "wall" ? o.half : 0))) continue;
      this.basin.solids.push({ kind: "rock", x: p.x, z: p.z, y: -p.depth + s * sunk, r: s, yaw: r.range(0, TAU), half: 0 });
    }
  }
  /** Dead trees still standing where the water rose round them; `tall`: metres from the bed to where they broke off. */
  trees(n: number, from: number, to: number, tall: [number, number], fits?: (x: number, z: number, e: number, depth: number) => boolean): void {
    const r = this.rng;
    for (const p of this.spots(n, from, to, fits)) this.basin.solids.push({ kind: "tree", x: p.x, z: p.z, y: -p.depth + r.range(...tall), r: r.range(0.09, 0.26), yaw: r.range(0, TAU), half: 0 });
  }
  /** A ruined wall, in pieces about a metre long: whole courses of stones are missing from some of them. */
  wall(x: number, z: number, yaw: number, half: number, tall: number, thick = 0.25): void {
    const r = this.rng, n = Math.max(1, Math.round((2 * half) / 1.15)), piece = half / n, c = Math.cos(yaw), s = Math.sin(yaw);
    let gone = r.next() < 0.5 ? 0 : 1; // courses missing here; it changes by one or two from piece to piece
    for (let k = 0; k < n; k++) {
      const u = (2 * k + 1) * piece - half, px = x + u * c, pz = z + u * s;
      gone = clamp(gone + r.int(-1, tall > 1.3 ? 2 : 1), 0, Math.floor((tall * 0.6) / COURSE_M));
      if (this.basin.edge(px, pz) < 1) continue;
      this.basin.solids.push({ kind: "wall", x: px, z: pz, y: -this.depth(px, pz) + Math.max(0.3, tall - gone * COURSE_M), r: thick, yaw, half: piece });
    }
  }
  /** Places to wait beside the largest stones and the trees: downstream of them where the water flows. */
  waitBeside(n: number): void {
    const b = this.basin, big = b.solids.filter((s) => s.kind !== "ridge").sort((p, q) => q.r + q.half - p.r - p.half);
    for (const s of big) {
      if (b.lairs.length >= n) return;
      const a = b.speed ? Math.atan(b.line!.slope(s.x)) : s.kind === "wall" ? s.yaw + Math.PI / 2 : s.yaw;
      const x = s.x + Math.cos(a) * (s.r + 0.45), z = s.z + Math.sin(a) * (s.r + 0.45);
      if (b.edge(x, z) > 1.2 && !b.solids.some((o) => o !== s && o.kind !== "ridge" && Math.hypot(o.x - x, o.z - z) < o.r + o.half + 0.3)) b.lairs.push({ x, y: -this.depth(x, z) + 0.3, z });
    }
  }
}

/** Quarry lake: clear and steep. The digger left terraces, two islands and rows of spoil on the bottom. */
function pit(seed: number): Basin {
  const r = new Rng(seed), [a0, a1, a2, a3, a4] = [0, 0, 0, 0, 0].map(() => r.range(0, TAU)) as [number, number, number, number, number];
  const R = 66, P = 3.2;
  const outline = (a: number): number => R * (Math.abs(Math.cos(a - a0)) ** P + Math.abs(Math.sin(a - a0)) ** P) ** (-1 / P) * (1 + 0.04 * Math.sin(3 * a + a1) + 0.025 * Math.sin(7 * a + a2));
  const isles = [0, 1].map((k) => {
    const a = a3 + k * Math.PI + r.range(-0.4, 0.4), d = r.range(0.4, 0.55) * R;
    return { x: Math.cos(a) * d, z: Math.sin(a) * d, a: r.range(8, 12), b: r.range(4.5, 6.5), c: Math.cos(a + 1), s: Math.sin(a + 1) };
  });
  const isle = (x: number, z: number): number => {
    let m = Infinity;
    for (const i of isles) {
      const dx = x - i.x, dz = z - i.z;
      m = Math.min(m, (Math.hypot((dx * i.c + dz * i.s) / i.a, (dz * i.c - dx * i.s) / i.b) - 1) * i.b);
    }
    return m;
  };
  const plant = new Planter(r, {
    size: 172,
    maxDepth: 12,
    edge: (x, z) => Math.min((outline(Math.atan2(z, x)) - Math.hypot(x, z)) * 0.96, isle(x, z)),
    floor: (x, z, e) => {
      const k = e + 2.4 * Math.sin(x * 0.11 + a1) * Math.sin(z * 0.09 + a2) * soft(e / 6);
      const spoil = soft((k - 27) / 8) * (0.9 + 0.9 * Math.sin((x * Math.cos(a4) + z * Math.sin(a4)) * 0.46));
      return clamp(0.12 + 1.9 * soft(e / 4) + 3.4 * soft((k - 10) / 6) + 5.9 * soft((k - 21) / 10) - spoil * 0.8, 0.12, 12);
    },
    home: (x, z) => {
      // the middle is open; an island is left by the shortest way to it
      const d = Math.hypot(x, z) || 1, a = isle(x, z) < 1 ? 0 : Math.min(d, 30);
      return { x: (x / d) * a, z: (z / d) * a };
    },
    land: { lip: 1.1, rise: 0.22, hills: 0.7 },
  });
  plant.reeds(26, 0.6, 2.2, [0.9, 2.2], (x, z) => Math.sin(Math.atan2(z, x) * 2 + a4) > 0.35);
  plant.weeds(58, 4, 10, [1.6, 4], [0.35, 0.9], [1.6, 3.2]);
  plant.weeds(18, 10, 15, [1, 2.2], [1.2, 2.6], [2.4, 5.5]);
  plant.rocks(95, 2, 40, [0.3, 1.5], 0.25, (_x, _z, e) => (e > 8 && e < 16) || (e > 20 && e < 30) || r.next() < 0.15);
  plant.trees(12, 1, 5, [1.5, 4]);
  plant.logs(7, 2, 14);
  plant.waitBeside(40);
  return plant.basin;
}

/** Moorland pool in a wood: brown water over peat, its banks floating mats of moss, trees fallen into it. */
function tarn(seed: number): Basin {
  const r = new Rng(seed), [a0, a1, a2] = [0, 0, 0].map(() => r.range(0, TAU)) as [number, number, number];
  const R = 38, outline = (a: number): number => R * (1 + 0.15 * Math.sin(2 * a + a0) + 0.08 * Math.sin(3 * a + a1) + 0.03 * Math.sin(5 * a + a2));
  const plant = new Planter(r, {
    size: 102,
    maxDepth: 5.2,
    edge: (x, z) => (outline(Math.atan2(z, x)) - Math.hypot(x, z)) * 0.95,
    floor: (x, z, e) => clamp(0.12 + 1.15 * soft(e / 1.6) + 3.75 * soft((e - 1) / 20) + 0.25 * Math.sin(x * 0.31 + a1) * Math.sin(z * 0.27 + a2) * soft(e / 5), 0.12, 5.2),
    home: () => ({ x: 0, z: 0 }),
    land: { lip: 0.25, rise: 0.05, hills: 1.2 },
    margin: 1,
  });
  const b = plant.basin;
  for (const p of plant.spots(110, 0.7, 2.1)) b.reeds.push({ x: p.x, z: p.z, radius: r.range(1.1, 2.3), height: 0.45, mat: true });
  for (const p of plant.spots(9, 6, 14)) b.reeds.push({ x: p.x, z: p.z, radius: r.range(1.3, 2.6), height: 0.45, mat: true });
  plant.reeds(16, 0.6, 1.8, [0.7, 1.4]);
  plant.weeds(34, 2, 14, [1.2, 2.8], [0.4, 1.2], [0.8, 3.4]);
  plant.logs(26, 1.2, 16);
  plant.trees(16, 0.8, 6, [1.2, 4.5]);
  plant.rocks(10, 2, 14, [0.25, 0.7]);
  plant.waitBeside(14);
  return b;
}

/** A dammed valley: what stood on the fields still stands under water, and the old river bed runs through the deep. */
function valley(seed: number): Basin {
  const r = new Rng(seed), [a, b, c, d, e0] = [0, 0, 0, 0, 0].map(() => r.range(0, TAU)) as [number, number, number, number, number];
  const line = new Line(
    112,
    (x) => 17 * Math.sin(x * 0.024 + a) + 6 * Math.sin(x * 0.061 + b),
    (x) => 17 * 0.024 * Math.cos(x * 0.024 + a) + 6 * 0.061 * Math.cos(x * 0.061 + b),
    (x) => (20 + 5 * Math.sin(x * 0.05 + c) + 3 * Math.sin(x * 0.13 + d)) * (0.35 + 0.65 * soft((112 - Math.abs(x)) / 24)),
  );
  const oldBed = (x: number, z: number): number => Math.abs(line.side(x, z) - 0.42 * line.wide(x) * Math.sin(x * 0.07 + e0));
  const plant = new Planter(r, {
    size: 236,
    maxDepth: 10,
    line,
    edge: (x, z) => line.edge(x, z),
    floor: (x, z, e) => clamp(0.12 + 4.6 * soft(e / 11) + 1.2 * soft((e - 8) / 10) + 3.6 * (1 - soft((oldBed(x, z) - 1.6) / 3.4)) * soft(e / 9) + 0.18 * Math.sin(x * 0.27 + a) * Math.sin(z * 0.31 + b) * soft(e / 5), 0.12, 10),
    home: (x) => line.home(x),
    land: { lip: 0.35, rise: 0.16, hills: 2 },
  });
  // the farmhouse: four walls, a doorway, the gable end still standing
  const site = plant.spots(1, 11, 16, (x, z) => Math.abs(x) < 70 && oldBed(x, z) > 9)[0] ?? plant.spots(1, 8, 18, (x, z) => oldBed(x, z) > 7)[0];
  if (site) {
    const yaw = r.range(0, Math.PI), cs = Math.cos(yaw), sn = Math.sin(yaw), W = 4.6, D = 3.1;
    const part = (u: number, v: number, turned: boolean, half: number, tall: number): void => plant.wall(site.x + cs * u - sn * v, site.z + sn * u + cs * v, turned ? yaw + Math.PI / 2 : yaw, half, tall, 0.3);
    part(0, -D, false, W, 1.7);
    part(-2.9, D, false, 1.7, 1.9);
    part(2.7, D, false, 1.9, 1.2);
    part(-W, 0, true, D, 3.1);
    part(W, 0, true, D, 1.4);
    part(0.8, -0.9, true, 1.9, 1.0);
    plant.basin.lairs.push({ x: site.x - cs * 2.2, y: -plant.depth(site.x - cs * 2.2, site.z - sn * 2.2) + 0.5, z: site.z - sn * 2.2 });
  }
  // field walls
  for (const p of plant.spots(12, 6, 15, (x, z) => oldBed(x, z) > 6 && (!site || Math.hypot(x - site.x, z - site.z) > 12))) {
    const yaw = Math.atan(line.slope(p.x)) + (r.next() < 0.5 ? 0 : Math.PI / 2) + r.range(-0.2, 0.2), n = r.int(1, 3);
    for (let k = 0; k < n; k++) plant.wall(p.x + Math.cos(yaw) * k * 5.4, p.z + Math.sin(yaw) * k * 5.4, yaw + r.range(-0.05, 0.05), 2.3, r.range(0.7, 1.2), 0.28);
  }
  const clearOf = (x: number, z: number): boolean => !site || Math.hypot(x - site.x, z - site.z) > 7;
  plant.trees(150, 1, 16, [2.2, 7.5], (x, z) => oldBed(x, z) > 4 && clearOf(x, z) && Math.abs(line.side(x, z)) > 2.6);
  plant.trees(45, 3, 18, [0.3, 0.6], (x, z) => oldBed(x, z) > 4 && clearOf(x, z)); // stumps
  plant.reeds(38, 0.6, 1.8, [1, 2.4]);
  plant.weeds(70, 1.6, 7, [1.4, 3.2], [0.5, 1.5], [0.6, 3.6]);
  plant.logs(16, 3, 18);
  plant.rocks(30, 3, 18, [0.3, 0.9], 0.3, clearOf);
  plant.waitBeside(50);
  return plant.basin;
}

/** A bend the river has left: a crescent, deeper on its outer side, choked with lilies and weed. */
function oxbow(seed: number): Basin {
  const r = new Rng(seed), [a0, a1] = [r.range(0, TAU), r.range(0, TAU)] as const;
  const R = 50, reach = 1.85, z0 = -17; // the arc's radius, half its angle and the middle of its circle
  const wide = (c: number): number => 4.2 + 7.6 * (1 - c * c) ** 0.6 + 0.7 * Math.sin(c * 9 + a0);
  /** place along the arc, -1..1 */
  const along = (x: number, z: number): number => Math.atan2(x, z - z0) / reach;
  const spine = (c: number): { x: number; z: number } => ({ x: Math.sin(c * reach) * R, z: z0 + Math.cos(c * reach) * R });
  const plant = new Planter(r, {
    size: 134,
    maxDepth: 3.1,
    edge: (x, z) => {
      const c = clamp(along(x, z), -1, 1), p = spine(c);
      return wide(c) - Math.hypot(x - p.x, z - p.z);
    },
    floor: (x, z, e) => {
      const c = clamp(along(x, z), -1, 1), w = wide(c), u = 1 - e / w, out = Math.hypot(x, z - z0) > R ? 1 : -1;
      return clamp(0.12 + 3.9 * (1 - u * u) ** 0.8 * (0.72 + 0.28 * out * Math.abs(u)) * (0.5 + 0.5 * soft((1 - Math.abs(c)) * 3)) + 0.12 * Math.sin(x * 0.4 + a1) * Math.sin(z * 0.37) * soft(e / 2), 0.12, 3.1);
    },
    home: (x, z) => spine(clamp(along(x, z), -0.9, 0.9)),
    land: { lip: 0.4, rise: 0.05, hills: 0.4 },
  });
  plant.reeds(95, 0.5, 2.2, [0.9, 2.3]);
  plant.weeds(110, 1.6, 11, [1.2, 3.2], [0.5, 1.7], [0.6, 3.2]);
  plant.logs(12, 1, 6);
  plant.trees(8, 0.8, 4, [1, 3]);
  plant.waitBeside(8);
  return plant.basin;
}

/** A stony stream at the foot of the hills: quick riffles over stones, short pools, boulders with slack water behind them. */
function stream(seed: number): Basin {
  const r = new Rng(seed), [a, b, c, d] = [0, 0, 0, 0].map(() => r.range(0, TAU)) as [number, number, number, number];
  const half = 125;
  const pool = (x: number): number => Math.max(0.5 + 0.5 * Math.sin(x * 0.19 + c + 0.6 * Math.sin(x * 0.043 + d)), soft((Math.abs(x) - (half - 14)) / 10));
  const line = new Line(
    half,
    (x) => 8 * Math.sin(x * 0.045 + a) + 3.5 * Math.sin(x * 0.12 + b),
    (x) => 8 * 0.045 * Math.cos(x * 0.045 + a) + 3.5 * 0.12 * Math.cos(x * 0.12 + b),
    (x) => 3.7 + 1.5 * (1 - pool(x)) + 0.35 * Math.sin(x * 0.7 + d),
  );
  const middle = (x: number): number => 0.5 + 1.45 * pool(x);
  const plant = new Planter(r, {
    size: 262,
    maxDepth: 2.1,
    line,
    edge: (x, z) => line.edge(x, z),
    floor: (x, z, e) => {
      const w = line.wide(clamp(x, -half, half)), u = 1 - Math.min(1, e / w);
      return clamp(0.12 + middle(x) * (1 - u * u) ** 0.6 * soft(e / 0.9) + 0.07 * Math.sin(x * 1.3 + a) * Math.sin(z * 1.1 + b) * soft(e), 0.12, 2.1);
    },
    home: (x) => line.home(x),
    speed: (x, _z, e) => {
      const w = line.wide(x), u = 1 - Math.min(1, e / w);
      // quick in the middle, slow along the banks: a young fish has to find water it can hold in
      return Math.min(0.85, 3.2 / (2 * w * middle(x) * 0.66)) * (1 - u * u) ** 1.4 * clamp((half - Math.abs(x)) / 8, 0, 1);
    },
    land: { lip: 0.45, rise: 0.2, hills: 2.2 },
    margin: 0.9,
  });
  const calm = (x: number): boolean => r.next() < 0.25 + 0.75 * (1 - pool(x));
  plant.rocks(460, 0.3, 6, [0.16, 1.0], 0.35, calm, (x) => 0.38 * line.wide(x) * Math.sin(x * 0.083 + b));
  plant.reeds(46, 0.3, 0.8, [0.4, 0.9], (x) => pool(x) > 0.4);
  plant.weeds(75, 0.9, 5, [0.5, 1.2], [0.35, 0.8], [0.55, 1.9]);
  plant.logs(9, 0.8, 4);
  plant.waitBeside(70);
  return plant.basin;
}

/** A great lowland river: a strong deep channel that swings from bank to bank, sandbars, and stone groynes with quiet bays between. */
function bigriver(seed: number): Basin {
  const r = new Rng(seed), [a, b, c, d] = [0, 0, 0, 0].map(() => r.range(0, TAU)) as [number, number, number, number];
  const half = 165, gap = 24;
  const line = new Line(
    half,
    (x) => 22 * Math.sin(x * 0.017 + a) + 4 * Math.sin(x * 0.045 + b),
    (x) => 22 * 0.017 * Math.cos(x * 0.017 + a) + 4 * 0.045 * Math.cos(x * 0.045 + b),
    (x) => 23 + 1.8 * Math.sin(x * 0.05 + c),
  );
  const deep = (x: number): number => 0.4 * Math.sin(x * 0.034 + d); // where the main channel runs, -1..1 across
  // the groynes stand by turns on either bank
  const groynes: { x: number; side: number; len: number }[] = [];
  for (let k = 0; -half + 22 + k * gap < half - 18; k++) groynes.push({ x: -half + 22 + k * gap, side: k % 2 ? 1 : -1, len: r.range(9.5, 13) });
  /** the nearest groyne on a bank: metres along the river from it, and its length */
  const groyne = (x: number, side: number): { along: number; len: number } => {
    let along = Infinity, len = 0;
    const k = Math.round((x + half - 22) / gap);
    for (let i = k - 1; i <= k + 1; i++) {
      const g = groynes[i];
      if (g && g.side === side && Math.abs(x - g.x) < Math.abs(along)) [along, len] = [x - g.x, g.len];
    }
    return { along, len };
  };
  const plant = new Planter(r, {
    size: 342,
    maxDepth: 7.6,
    line,
    edge: (x, z) => line.edge(x, z),
    floor: (x, z, e) => {
      const side = line.side(x, z), u = side / line.wide(clamp(x, -half, half)), g = groyne(x, side < 0 ? -1 : 1);
      // sand drops on the inside of the swing, opposite the deep; none where the deep crosses over
      const bar = 1.9 * bump(u + Math.sign(deep(x)) * 0.45, 0.22) * soft(0.5 + 0.9 * Math.sin(x * 0.062 + b)) * soft(Math.abs(deep(x)) / 0.2);
      const scour = 1.5 * Math.exp(-((e - g.len - 2.5) ** 2 + (g.along - 3) ** 2) / 14);
      const dunes = 0.14 * Math.sin(x * 0.9 + 0.8 * Math.sin(side * 0.35)) * soft((e - 9) / 5);
      const bed = 0.12 + 3.4 * soft(e / 9) + 1.0 * soft((e - 7) / 9) + 2.5 * bump(u - deep(x), 0.3) * soft((e - 5) / 8) - bar + scour + dunes;
      // a ridge of stones out from the bank, its crest just under the surface
      const crest = 0.18 + Math.max(0, Math.abs(g.along) - 0.7) / 1.25 + Math.max(0, e - g.len) / 1.1;
      return clamp(Math.min(bed, crest), 0.12, 7.6);
    },
    home: (x) => line.home(x),
    speed: (x, z, e) => {
      const side = line.side(x, z), u = side / line.wide(x), g = groyne(x, side < 0 ? -1 : 1);
      const main = 0.82 * (0.55 + 0.45 * bump(u - deep(x), 0.5)) * soft((e - 1) / 9);
      // in the lee of the groynes the water turns slowly back along the bank
      const bay = Math.abs(g.along) < gap ? 1 - soft((e - g.len + 2) / 4) : 0;
      return (main * (1 - bay) - 0.07 * bay * soft(e / 3)) * clamp((half - Math.abs(x)) / 14, 0, 1);
    },
    land: { lip: 0.5, rise: 0.09, hills: 0.5 },
  });
  const basin = plant.basin;
  for (const g of groynes)
    for (let k = 0; k < 74; k++) {
      const p = line.at(g.x + r.gauss() * 1.15, g.side * (line.wide(g.x) - r.range(0.2, g.len + 1.4))), s = r.range(0.24, 0.7), deepHere = plant.depth(p.x, p.z);
      if (deepHere > 0.12) basin.solids.push({ kind: "ridge", x: p.x, z: p.z, y: -deepHere + s * 0.35, r: s, yaw: r.range(0, TAU), half: 0 });
    }
  const inBay = (x: number, z: number, e: number): boolean => {
    const g = groyne(x, line.side(x, z) < 0 ? -1 : 1);
    return Math.abs(g.along) < gap && Math.abs(g.along) > 3 && e < g.len + 1;
  };
  plant.reeds(85, 0.6, 2.2, [0.9, 2.2], inBay);
  for (const p of plant.spots(70, 2, 10, (x, z, e, dep) => inBay(x, z, e) && dep > 0.6 && dep < 3.6)) basin.weeds.push({ x: p.x, z: p.z, radius: r.range(1.2, 3), height: Math.min(p.depth * 0.8, r.range(0.5, 1.8)) });
  plant.logs(20, 2, 14);
  plant.rocks(40, 3, 20, [0.3, 1.0], 0.25);
  // the best lies: just inside the tip of a groyne, out of the current
  for (const g of groynes) {
    const p = line.at(g.x + 3.2, g.side * (line.wide(g.x) - g.len + 1));
    if (basin.edge(p.x, p.z) > 1.2) basin.lairs.push({ x: p.x, y: -plant.depth(p.x, p.z) + 0.4, z: p.z });
  }
  plant.waitBeside(40);
  return basin;
}

/** An old ship canal: straight, partly walled, hardly flowing, with everything on the bottom that ever fell or was thrown in. */
function canal(seed: number): Basin {
  const r = new Rng(seed), [a, b] = [r.range(0, TAU), r.range(0, TAU)] as const;
  const half = 140;
  const line = new Line(half, (x) => 11 * Math.sin(x * 0.011 + a), (x) => 11 * 0.011 * Math.cos(x * 0.011 + a), () => 6.6);
  const walled = (x: number): number => Math.max(soft((Math.sin(x * 0.037 + b) - 0.25) * 6), soft((Math.abs(x) - (half - 16)) / 2));
  const plant = new Planter(r, {
    size: 292,
    maxDepth: 2.7,
    line,
    edge: (x, z) => line.edge(x, z),
    floor: (x, z, e) => {
      const m = walled(x), earth = 0.35 * soft(e / 0.6) + 2.0 * soft((e - 0.6) / 2.6), wall = 2.2 * soft(e / 0.45);
      return clamp(0.12 + earth + (wall - earth) * m + 0.25 * soft((e - 3) / 3) + 0.06 * Math.sin(x * 0.5) * Math.sin(z * 0.6 + a), 0.12, 2.7);
    },
    home: (x) => line.home(x),
    quay: walled,
    speed: (x, _z, e) => 0.075 * soft(e / 2.5) * clamp((half - Math.abs(x)) / 10, 0, 1),
    land: { lip: 0.55, rise: 0.02, hills: 0.35 },
    margin: 0.85,
  });
  const basin = plant.basin;
  plant.reeds(80, 0.45, 1.3, [0.6, 1.4], (x) => walled(x) < 0.3);
  plant.weeds(105, 0.9, 4.2, [0.7, 1.9], [0.4, 1.4], [0.6, 2.6]);
  plant.logs(7, 1.5, 6);
  const kinds: JunkKind[] = ["tyre", "tyre", "tyre", "barrel", "barrel", "bike", "trolley", "crate", "crate"];
  for (const p of plant.spots(62, 1.6, 6.4)) basin.junk.push({ kind: kinds[r.int(0, kinds.length - 1)]!, x: p.x, z: p.z, yaw: r.range(0, TAU), tilt: r.range(-0.25, 0.25) });
  for (const p of plant.spots(4, 2.6, 5)) basin.junk.push({ kind: "boat", x: p.x, z: p.z, yaw: Math.atan(line.slope(p.x)) + r.range(-0.6, 0.6), tilt: r.range(-0.2, 0.2) });
  for (const j of basin.junk) if (j.kind === "boat" || j.kind === "trolley" || basin.lairs.length < 14) basin.lairs.push({ x: j.x, y: -plant.depth(j.x, j.z) + 0.45, z: j.z });
  return basin;
}

const BUILD: Partial<Record<WaterId, (seed: number) => Basin>> = { pit, tarn, valley, oxbow, stream, bigriver, canal };

/** The basin of a water, or null for the lake and the river of old. */
export const basinFor = (id: WaterId, seed: number): Basin | null => BUILD[id]?.(seed) ?? null;
