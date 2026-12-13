/**
 * European freshwater additions (game only): bottom-crawling crayfish and crab, bottom-hugging eel and
 * burbot, and the predators that can bite the player (wels catfish, zander, burbot, asp).
 * Every kind is data in params.json (`prey`); the flags here pick the behaviour.
 */
import type { Environment } from "./environment";
import { add, clamp, dist, norm, Rng, scale, sub, v3, type Vec3 } from "./math";
import type { Params, PreyKind, PreySpec } from "./params";
import type { PikeState } from "./pike";
import type { PreyState } from "./prey";
import { preyDetectionRate } from "./sensing";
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

/**
 * Crayfish and crabs walk on the lakebed: slow, hiding in cover, and when a pike comes close they
 * scuttle away with a short fast burst. Returns true on the tick it bolts.
 */
export function stepCrawler(
  f: PreyState,
  pikes: readonly PikeState[],
  env: Environment,
  world: World,
  dt: number,
  rng: Rng,
  p: Params,
  noticeOf?: (pk: PikeState) => number,
): boolean {
  const spec = p.prey[f.kind];
  const L = f.lengthCm / 100;
  let worst = 0;
  let threat: PikeState | null = null;
  for (const pk of pikes) {
    if (!pk.alive) continue;
    const r = preyDetectionRate(f.pos, spec, pk, env, world, p) * (noticeOf ? noticeOf(pk) : 1);
    if (r > worst) {
      worst = r;
      threat = pk;
    }
  }
  f.alert = clamp(f.alert + (worst > 0.35 ? (worst - 0.35) * 1.2 : -0.25) * dt, 0, 1);
  let bolted = false;
  if (f.fleeTime <= 0 && threat && f.alert > 0.5) {
    f.fleeTime = 1.5 + rng.range(0, 1);
    f.burstLeft = spec.burstDurationS;
    bolted = true;
  }
  let desire = v3();
  let speed = spec.cruiseBL * L * clamp(0.4 + 0.6 * (env.tempC / 15), 0.3, 1.2);
  if (f.fleeTime > 0 && threat) {
    f.fleeTime -= dt;
    desire = norm(add(sub(f.pos, threat.pos), v3(rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3))));
    desire.y = 0;
    speed = spec.burstBL * L * (f.burstLeft > 0 ? 1 : 0.4);
    f.burstLeft = Math.max(0, f.burstLeft - dt);
  } else {
    f.fleeTime = 0;
    f.wanderPhase += dt * 0.3;
    desire = v3(Math.cos(f.wanderPhase * 1.7), 0, Math.sin(f.wanderPhase));
    if (rng.next() < dt * 0.4) speed = 0; // crayfish stop a lot
  }
  const r = Math.hypot(f.pos.x, f.pos.z);
  const edge = world.size / 2 - 6;
  if (r > edge) desire = add(desire, v3((-f.pos.x / r) * 2, 0, (-f.pos.z / r) * 2));
  desire = norm(desire);
  const k = Math.min(1, 8 * dt);
  const tv = scale(desire, speed);
  f.vel = v3(f.vel.x + (tv.x - f.vel.x) * k, 0, f.vel.z + (tv.z - f.vel.z) * k);
  f.pos = add(f.pos, scale(f.vel, dt));
  world.confine(f.pos, 0.1);
  f.pos.y = world.bottomY(f.pos.x, f.pos.z) + L * 0.15; // walks on the bottom
  return bolted;
}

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

/**
 * Wels, zander, burbot and asp: a big enough one that is active (night for most) charges a pike it is
 * much larger than and bites it from close up, then ignores it for PREDATOR_BITE_COOLDOWN_S. It also
 * swallows small fish of other kinds that come within reach. Only human pike are bitten.
 */
export function stepPredators(sim: PredatorHost, pikes: readonly PikeState[], dt: number): void {
  const night = sim.env.light < 0.3;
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
      if (!pk.alive || !sim.isHuman(pk) || pk.lengthCm > f.lengthCm * pred.pikeMaxFracOfBL) continue;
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
