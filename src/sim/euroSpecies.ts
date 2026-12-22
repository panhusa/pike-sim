/**
 * European freshwater additions (game only): crayfish and crab (their life is crawlerLife.ts), bottom-hugging eel and
 * burbot, and the predators that can bite the player (wels catfish, zander, burbot, asp).
 * Every kind is data in params.json (`prey`); the flags here pick the behaviour.
 */
import type { Environment } from "./environment";
import { clamp, dist, norm, sub, v3 } from "./math";
import type { Params, PreyKind, PreySpec } from "./params";
import type { PikeState } from "./pike";
import type { PreyState } from "./prey";
import type { World } from "./world";

export interface PredatorSpec {
  /** it eats other fish up to this fraction of its own length */
  preyMaxFracOfBL: number;
  /** it bites a pike up to this fraction of its own length */
  pikeMaxFracOfBL: number;
  nightOnly: boolean;
}

export const isCrawler = (spec: PreySpec): boolean => (spec as { crawler?: boolean }).crawler === true;
export const isBottomHugger = (spec: PreySpec): boolean => (spec as { bottomHugger?: boolean }).bottomHugger === true;
export const predatorOf = (spec: PreySpec): PredatorSpec | null => (spec as { predator?: PredatorSpec }).predator ?? null;
export const isCrustacean = (spec: PreySpec): boolean => isCrawler(spec);

/** Carrying capacity as a share of the roach capacity (see ARCADE_ONLY_STOCK). */
export const EURO_STOCK: Partial<Record<PreyKind, number>> = {
  eel: 0.12,
  ruffe: 0.2,
  zander: 0.08,
  burbot: 0.05,
  asp: 0.06,
  wels: 0.04,
  nobleCrayfish: 0.1,
  signalCrayfish: 0.1,
  mittenCrab: 0.06,
};

/** Seconds between bites from one predator. */
export const PREDATOR_BITE_COOLDOWN_S = 6;
/** Distance (m) at which a hunting predator notices a pike, and the reach of its bite. */
const HUNT_RANGE_M = 7;
const BITE_REACH_M = 0.9;

/** Eel and burbot lie right on the lakebed and keep to it while cruising. */
export function hugBottom(f: PreyState, world: World, dt: number): void {
  const target = world.bottomY(f.pos.x, f.pos.z) + (f.lengthCm / 100) * 0.12;
  f.pos.y += clamp(target - f.pos.y, -1, 1) * Math.min(1, 2 * dt);
}

export interface PredatorHost {
  readonly prey: PreyState[];
  readonly env: Environment;
  readonly p: Params;
  readonly arcade: boolean;
  isHuman(pk: PikeState): boolean;
  hurtPlayer(pk: PikeState, cause: "predator", byId: number): void;
}

const isNight = (env: Environment): boolean => env.light < 0.3;
const bites = (f: PreyState, pk: PikeState, p: Params): boolean => pk.lengthCm <= f.lengthCm * (predatorOf(p.prey[f.kind])?.pikeMaxFracOfBL ?? 0);
/** True for a predatory fish that is out hunting now and big enough to bite this player. */
export const isAfter = (f: PreyState, pk: PikeState, env: Environment, p: Params): boolean => f.alive && bites(f, pk, p) && (isNight(env) || !predatorOf(p.prey[f.kind])!.nightOnly);

/**
 * Wels, zander, burbot and asp: a big enough one that is active (night for most) charges a pike it is
 * much larger than and bites it from close up, then ignores it for PREDATOR_BITE_COOLDOWN_S. It also
 * swallows small fish of other kinds that come within reach. Only human pike are bitten.
 */
export function stepPredators(sim: PredatorHost, pikes: readonly PikeState[], dt: number): void {
  const night = isNight(sim.env);
  for (const f of sim.prey) {
    if (!f.alive) continue;
    const pred = predatorOf(sim.p.prey[f.kind]);
    if (!pred) continue;
    f.strikeCd = Math.max(0, (f.strikeCd ?? 0) - dt);
    const L = f.lengthCm / 100;
    // small fish within reach
    for (const o of sim.prey) {
      if (!o.alive || o === f || o.kind === f.kind || o.lengthCm > f.lengthCm * pred.preyMaxFracOfBL) continue;
      if (dist(o.pos, f.pos) < L * 0.35 + 0.1 && predatorOf(sim.p.prey[o.kind]) === null && f.strikeCd === 0) {
        o.alive = false;
        f.strikeCd = 2;
        break;
      }
    }
    if (pred.nightOnly && !night) continue;
    for (const pk of pikes) {
      if (!pk.alive || !sim.isHuman(pk) || !bites(f, pk, sim.p)) continue;
      const d = dist(pk.pos, f.pos);
      if (d > HUNT_RANGE_M) continue;
      // charge: head straight at the pike at burst speed
      const spec = sim.p.prey[f.kind];
      const dir = norm(sub(pk.pos, f.pos));
      const sp = spec.burstBL * L * 0.6;
      f.vel = v3(dir.x * sp, dir.y * sp, dir.z * sp);
      f.fleeTime = 0;
      if (d < BITE_REACH_M + L * 0.3 && f.strikeCd === 0) {
        f.strikeCd = PREDATOR_BITE_COOLDOWN_S;
        sim.hurtPlayer(pk, "predator", f.id);
      }
      break;
    }
  }
}
