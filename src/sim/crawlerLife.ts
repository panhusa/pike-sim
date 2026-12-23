/**
 * Game only: how crayfish and crabs live. By day they sit in cover, at night they walk from spot to spot, stopping to
 * rest and pick at food. Something that could eat them makes them raise their claws, then flee: a crayfish flicks its
 * tail and shoots off backwards in hops, a crab scuttles sideways. Tired out with the enemy still there, they turn to
 * face it, claws up.
 */
import type { Environment } from "./environment";
import { angleDiff, clamp, dist, Rng, v3, type Vec3 } from "./math";
import type { Params, PreyKind, PreySpec } from "./params";
import type { PikeState } from "./pike";
import type { PreyState } from "./prey";
import { preyDetectionRate } from "./sensing";
import type { World } from "./world";

export const CRAWL_MODES = ["walk", "rest", "feed", "hide", "threat", "flee", "strike"] as const;
export type CrawlMode = (typeof CRAWL_MODES)[number];

export interface CrawlState {
  mode: CrawlMode;
  /** where the head points (yaw), apart from the way it moves */
  facing: number;
  /** seconds left of what it is doing (while fleeing: until the next tail flick) */
  t: number;
  goal: { x: number; z: number } | null;
  /** the goal is a hiding place, not a feeding spot */
  den: boolean;
  /** height above the bed (m) and how fast it rises (m/s): a crayfish between two flicks */
  lift: number;
  rise: number;
  /** seconds until it has the strength to flee again */
  tired: number;
  /** seconds it keeps after prey (a signal crayfish raiding pike larvae, see crayfish.ts) */
  chase: number;
}

/** Crabs walk and flee sideways; crayfish walk forwards and flee tail first. */
export const goesSideways = (kind: PreyKind): boolean => kind === "mittenCrab";
/** Height of the body's reference point above the bed, as a share of its length. */
export const STAND = 0.15;

/** Seconds from one tail flick to the next, and the upward kick (m/s) of each. */
export const FLICK_S = 0.4;
const FLICK_RISE = 0.5;
/** Each flick is a jerk and a glide: share of full speed, `left` seconds before the next one. */
export const flickPulse = (left: number): number => 0.35 + 0.65 * clamp(left / FLICK_S, 0, 1);
const SINK = 1.6; // m/s², a crayfish is a little heavier than water
const TIRED_S = 5;
/** Alarm (0..1) at which it shows its claws, and at which it runs. */
const THREAT_AT = 0.1;
const FLEE_AT = 0.38;
/** Light (0..1) below which the average animal comes out; each has its own, and signal crayfish are bolder. */
const OUT_BELOW = 0.32;
const DEN_RANGE_M = 14;

export function newCrawl(facing = 0): CrawlState {
  return { mode: "rest", facing, t: 0, goal: null, den: false, lift: 0, rise: 0, tired: 0, chase: 0 };
}

/** Fish that eat crayfish and crabs, by the largest share of their own length they can swallow. */
const EATERS: Partial<Record<PreyKind, number>> = { eel: 0.3, perch: 0.35 };
const swallows = (spec: PreySpec, kind: PreyKind): number => (spec as { predator?: { preyMaxFracOfBL: number } }).predator?.preyMaxFracOfBL ?? EATERS[kind] ?? 0;
export const eatsCrawlers = (f: PreyState, p: Params): boolean => swallows(p.prey[f.kind], f.kind) > 0;
/** A pike this many times as long as the crawler is one to run from. */
const PIKE_SIZE = 1.5;

const hash = (id: number): number => ((id * 2654435761) >>> 0) / 4294967296;
const isOut = (f: PreyState, light: number): boolean => light < OUT_BELOW + 0.14 * hash(f.id) + (f.kind === "signalCrayfish" ? 0.1 : 0);

interface Threat {
  pos: Vec3;
  rate: number;
}

/** The enemy it notices most, and how strongly. */
function worstThreat(f: PreyState, pikes: readonly PikeState[], enemies: readonly PreyState[], env: Environment, world: World, p: Params, noticeOf?: (pk: PikeState) => number): Threat | null {
  const spec = p.prey[f.kind];
  let worst: Threat | null = null;
  for (const pk of pikes) {
    if (!pk.alive || pk.lengthCm < f.lengthCm * PIKE_SIZE) continue;
    const rate = preyDetectionRate(f.pos, spec, pk, env, world, p) * (noticeOf ? noticeOf(pk) : 1);
    if (rate > (worst?.rate ?? 0)) worst = { pos: pk.pos, rate };
  }
  const range = Math.min(spec.visionRangeM, env.visibilityM * 1.1);
  for (const e of enemies) {
    // most are far off: settle that first
    const far = range + 0.35 * (e.lengthCm / 100);
    if (Math.abs(e.pos.x - f.pos.x) > far || Math.abs(e.pos.z - f.pos.z) > far) continue;
    if (!e.alive || e === f || e.lengthCm * swallows(p.prey[e.kind], e.kind) < f.lengthCm) continue;
    const d = Math.max(0, dist(e.pos, f.pos) - 0.35 * (e.lengthCm / 100)); // from its body, not its middle
    if (d >= range) continue;
    const x = 1 - d / range;
    const rate = x * x * 2.2 * (0.4 + spec.wariness);
    if (rate > (worst?.rate ?? 0)) worst = { pos: e.pos, rate };
  }
  return worst;
}

/** The nearest place to hide: under a log, against a stone, in what lies about, or inside a reed or weed bed. Each animal has its own spot there. */
function findDen(f: PreyState, world: World): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bestD = DEN_RANGE_M;
  const h = hash(f.id);
  const offer = (x: number, z: number, radius: number, liking: number): void => {
    const d = Math.max(0, Math.hypot(x - f.pos.x, z - f.pos.z) - radius) * liking;
    if (d >= bestD) return;
    // just inside the near edge
    const a = Math.atan2(f.pos.z - z, f.pos.x - x) + (h - 0.5) * 1.2;
    const r = Math.min(Math.hypot(x - f.pos.x, z - f.pos.z), Math.max(0, radius - 0.15 - 0.35 * h));
    const at = { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r };
    if (!world.inWater(at.x, at.z)) return;
    bestD = d;
    best = at;
  };
  for (const l of world.logs) offer(l.x, l.z, 0.3, 0.6);
  for (const s of world.solids) if (s.kind !== "ridge") offer(s.x, s.z, s.r + 0.2, 0.7);
  for (const j of world.junk) offer(j.x, j.z, 0.4, 0.6);
  for (const w of world.weeds) offer(w.x, w.z, w.radius, 1);
  for (const r of world.reeds) offer(r.x, r.z, r.radius, 1);
  return best;
}

/** Somewhere a short walk away to look for food, sometimes along the edge of a weed bed. */
function findFood(f: PreyState, world: World, rng: Rng): { x: number; z: number } | null {
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    const bed = i < 2 && rng.next() < 0.5 ? world.weeds.find((w) => Math.hypot(w.x - f.pos.x, w.z - f.pos.z) < w.radius + 3) : undefined;
    const r = bed ? bed.radius * rng.range(0.8, 1.1) : rng.range(0.4, 2);
    const x = (bed?.x ?? f.pos.x) + Math.cos(a) * r, z = (bed?.z ?? f.pos.z) + Math.sin(a) * r;
    if (!world.inWater(x, z)) continue;
    const depth = world.depthAt(x, z);
    if (depth > 0.4 && depth < 5) return { x, z };
  }
  return null;
}

const turnTo = (from: number, to: number, max: number): number => {
  const a = from + clamp(angleDiff(to, from), -max, max);
  return Math.atan2(Math.sin(a), Math.cos(a));
};

/** Moves along `dir` at `speed`, turning into the gait first: `offset` is the angle from the head to the way it goes. */
function go(f: PreyState, c: CrawlState, dir: number, speed: number, offset: number, turnRate: number, dt: number): void {
  c.facing = turnTo(c.facing, dir - offset, turnRate * dt);
  const way = c.facing + offset;
  const v = speed * Math.max(0, Math.cos(angleDiff(way, dir)));
  f.vel = v3(Math.cos(way) * v, 0, Math.sin(way) * v);
}
/** A crab leads with whichever side is closer to the way it wants to go. */
const sideOf = (facing: number, dir: number): number => (angleDiff(dir, facing) >= 0 ? Math.PI / 2 : -Math.PI / 2);

/** One step of a crayfish or crab in the lake. Returns true on the tick it bolts. */
export function stepCrawler(
  f: PreyState,
  pikes: readonly PikeState[],
  enemies: readonly PreyState[],
  env: Environment,
  world: World,
  dt: number,
  rng: Rng,
  p: Params,
  noticeOf?: (pk: PikeState) => number,
): boolean {
  const c = (f.crawl ??= newCrawl(Math.atan2(f.vel.z, f.vel.x)));
  const spec = p.prey[f.kind];
  const L = f.lengthCm / 100;
  const crab = goesSideways(f.kind);
  const warm = clamp(0.4 + 0.6 * (env.tempC / 15), 0.3, 1.2);
  const threat = worstThreat(f, pikes, enemies, env, world, p, noticeOf);
  const rate = threat?.rate ?? 0;
  f.alert = clamp(f.alert + (rate > 0.35 ? (rate - 0.35) * 1.2 : -0.25) * dt, 0, 1);
  c.t -= dt;
  c.tired = Math.max(0, c.tired - dt);
  c.chase = Math.max(0, c.chase - dt);

  let bolted = false;
  if (c.mode !== "flee" && threat && f.alert > FLEE_AT && c.tired <= 0) {
    c.mode = "flee";
    c.t = 0;
    c.goal = null;
    f.fleeTime = crab ? rng.range(1.5, 2.5) : FLICK_S * (3 + Math.floor(rng.range(0, 2)));
    bolted = true;
  }

  f.vel = v3();
  if (c.mode === "flee") {
    // away from the enemy, or straight on when it is out of sight
    const away = threat ? Math.atan2(f.pos.z - threat.pos.z, f.pos.x - threat.pos.x) : c.facing + (crab ? sideOf(c.facing, c.facing) : Math.PI);
    f.fleeTime -= dt;
    if (crab) go(f, c, away, spec.burstBL * L, sideOf(c.facing, away), 8, dt);
    else {
      if (c.t <= 0) {
        c.t = FLICK_S;
        c.rise = FLICK_RISE;
      }
      go(f, c, away, spec.burstBL * L * flickPulse(c.t), Math.PI, 14, dt);
    }
    if (f.fleeTime <= 0) {
      f.fleeTime = 0;
      c.tired = TIRED_S;
      c.mode = "rest";
      c.t = 1;
    }
  } else if (c.mode === "strike" && c.t > 0) {
    // claws busy: hold still
  } else if (threat && ((f.alert > THREAT_AT && rate > 0.1) || (c.tired > 0 && rate > 0.3))) {
    // too close to ignore, or too tired to run: stand and show the claws
    c.mode = "threat";
    c.t = 0.6;
    c.facing = turnTo(c.facing, Math.atan2(threat.pos.z - f.pos.z, threat.pos.x - f.pos.x), 5 * dt);
  } else if (c.mode === "threat" && c.t > 0) {
    // keeps them up a moment longer
  } else calm(f, c, isOut(f, env.light), spec.cruiseBL * L * warm, crab, world, rng, dt);

  f.pos.x += f.vel.x * dt;
  f.pos.z += f.vel.z * dt;
  c.rise -= SINK * dt;
  c.lift += c.rise * dt;
  if (c.lift <= 0) c.lift = c.rise = 0;
  f.vel.y = c.rise;
  world.confine(f.pos, 0.1);
  f.pos.y = Math.min(-0.05, world.bottomY(f.pos.x, f.pos.z) + L * STAND + c.lift);
  return bolted;
}

/** Nothing to fear: hide by day, look for food at night. */
function calm(f: PreyState, c: CrawlState, out: boolean, pace: number, crab: boolean, world: World, rng: Rng, dt: number): void {
  if (c.chase > 0 && c.goal) pace *= 2;
  else if (!out) {
    if (!c.den || (c.mode !== "walk" && c.mode !== "hide")) {
      // also after a fright: back to the nearest cover
      c.goal = findDen(f, world) ?? { x: f.pos.x, z: f.pos.z };
      c.den = true;
      c.mode = "walk";
    }
  } else if (c.den || c.mode === "hide") {
    c.den = false;
    c.mode = "rest";
    c.t = rng.range(0, 3);
    c.goal = null;
  } else if (c.mode !== "walk" && c.t <= 0) {
    c.goal = findFood(f, world, rng);
    c.mode = c.goal ? "walk" : "rest";
    c.t = 25; // gives up on a spot it cannot reach
  }
  if (!c.goal || (c.mode !== "walk" && c.chase <= 0)) return;
  c.mode = "walk";
  const dx = c.goal.x - f.pos.x, dz = c.goal.z - f.pos.z;
  if (Math.hypot(dx, dz) < Math.max(0.05, pace * dt * 2) || (c.t <= 0 && !c.den && c.chase <= 0)) {
    if (c.den) c.mode = "hide";
    else {
      c.mode = rng.next() < 0.65 ? "feed" : "rest";
      c.t = c.mode === "feed" ? rng.range(3, 8) : rng.range(1.5, 4);
      c.goal = null;
    }
    return;
  }
  const dir = Math.atan2(dz, dx);
  go(f, c, dir, pace, crab ? sideOf(c.facing, dir) : 0, crab ? 4 : 2.5, dt);
}
