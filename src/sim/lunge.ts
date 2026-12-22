import { staysDown } from "../species/walk";
import { angleDiff, clamp, dot, forward, norm, sub, v3, type Vec3 } from "./math";
import { eatsPike, eatsPrey } from "../species/diet";
import { pikeSenses } from "./sensing";
import { preySpeed } from "./prey";
import type { PikeInput, PikeState } from "./pike";
import type { Params } from "./params";
import type { Simulation } from "./simulation";
import { FROG, LURE_LENGTH_CM } from "./extras";

export interface LungeTarget {
  id: number;
  kind: "prey" | "pike" | "insect" | "frog" | "lure";
  pos: Vec3;
  distance: number; // m, from the pike's mouth
  edible: boolean;
  inRange: boolean;
  inCone: boolean;
}

/** Lunge reach from the mouth: body lengths, but never under the absolute floor (small pike still lunge ~1 m). */
export function lungeRange(pk: PikeState, p: Params): number {
  // the floor shrinks for tiny fish (a 2 cm fry cannot lunge 1.8 m); unchanged from ~22 cm up
  return Math.max(p.pike.lungeRangeBL * (pk.lengthCm / 100), Math.min(p.pike.lungeMinRangeM, 9 * (pk.lengthCm / 100)));
}

/** Sensed targets around a pike, best lunge target first. Only what pikeSenses perceives is listed. */
export function lungeTargets(sim: Simulation, pk: PikeState): LungeTarget[] {
  const p = sim.paramsFor(pk);
  const human = sim.isHuman(pk);
  const species = sim.settings.species;
  const L = pk.lengthCm / 100;
  const f = forward(pk.yaw, pk.pitch);
  const mouth = v3(pk.pos.x + f.x * L * 0.5, pk.pos.y + f.y * L * 0.5, pk.pos.z + f.z * L * 0.5);
  const range = lungeRange(pk, p);
  const maxLen = p.pike.maxPreyLengthFracOfBL * pk.lengthCm;
  // a crab cannot leave the bed: only what swims within reach of its claws counts
  const headroom = human && staysDown(species) ? p.pike.strikeRangeBL * L * 0.9 : Infinity;
  const scored: { t: LungeTarget; score: number }[] = [];

  const consider = (id: number, kind: LungeTarget["kind"], pos: Vec3, speed: number, lengthCm: number): void => {
    if (kind === "insect" || kind === "frog") {
      // a silhouette on the bright surface: seen within a few metres, inside the vision cone
      const d = Math.hypot(pos.x - pk.pos.x, pos.y - pk.pos.y, pos.z - pk.pos.z);
      if (d > Math.min(6, sim.env.visibilityM)) return;
    } else {
      const sensed = pikeSenses(pk, { pos, speed, lengthCm, inCover: kind === "lure" ? 0 : sim.world.coverAt(pos) }, sim.env, p);
      if (!sensed) return;
    }
    const toT = sub(pos, mouth);
    const distance = Math.hypot(toT.x, toT.y, toT.z);
    const cosAngle = distance > 1e-6 ? dot(f, norm(toT)) : 1;
    const angle = Math.acos(Math.min(1, Math.max(-1, cosAngle)));
    const t: LungeTarget = {
      id,
      kind,
      pos,
      distance,
      // game boss: its target may lunge at the tyrant (a bite, not a meal)
      edible: lengthCm <= maxLen || (kind === "pike" && id === sim.tyrant?.id && !sim.tyrant.outcome && pk.id === sim.tyrant.targetId),
      inRange: distance <= range && pos.y - pk.pos.y <= headroom,
      inCone: angle <= p.pike.lungeConeRad,
    };
    scored.push({ t, score: cosAngle * 1.0 - (distance / range) * 0.5 });
  };

  for (const prey of sim.prey)
    if (prey.alive && (!human || eatsPrey(species, prey.kind, prey.lengthCm, pk.lengthCm))) consider(prey.id, "prey", prey.pos, preySpeed(prey), prey.lengthCm);
  if (!human || eatsPike(species)) for (const o of sim.pikes) if (o.alive && o !== pk) consider(o.id, "pike", o.pos, o.speed, o.lengthCm);
  if (sim.arcade && sim.isHuman(pk)) {
    const lure = sim.extras.lureLive();
    if (lure) consider(lure.id, "lure", lure.pos, 0.9, LURE_LENGTH_CM);
    const nearSurface = pk.pos.y > -0.6;
    for (const f of sim.extras.insects) if (!f.aloft || nearSurface) consider(f.id, "insect", f.pos, 0.1, 1);
    // a frog is only a target for a pike that can swallow it, and not while it is under water
    if (pk.lengthCm >= FROG.minPikeCm) for (const f of sim.extras.frogs) if (f.diveT <= 0) consider(f.id, "frog", f.pos, 0.1, FROG.lengthCm);
  }

  return scored.sort((a, b) => b.score - a.score || a.t.id - b.t.id).map((s) => s.t);
}

/** Best target that can actually be lunged at now: edible, in range and inside the cone. */
export function lungeCandidate(sim: Simulation, pk: PikeState): LungeTarget | null {
  return lungeTargets(sim, pk).find((t) => t.edible && t.inRange && t.inCone) ?? null;
}

const HOMING_GAIN = 4;

/**
 * Game only: a human's lunge aims for this long at the start of the burst, then runs straight, so a
 * dodging fish does not drag the player's heading around (playtest: "it turns rapidly after a miss").
 */
export const PLAYER_AIM_S = 0.25;
/** Game only: cap on the human's homing turn command (fraction of the burst turn rate). */
export const PLAYER_HOMING_MAX = 0.6;

/** Committed-lunge steering: turn toward the target, no throttle, burst held. */
export function homingInput(pk: PikeState, target: Vec3, maxRate = 1): PikeInput {
  const dx = target.x - pk.pos.x;
  const dy = target.y - pk.pos.y;
  const dz = target.z - pk.pos.z;
  const yawErr = angleDiff(Math.atan2(dz, dx), pk.yaw);
  const pitchErr = Math.atan2(dy, Math.hypot(dx, dz)) - pk.pitch;
  return {
    throttle: 0,
    yawRate: clamp(yawErr * HOMING_GAIN, -maxRate, maxRate),
    pitchRate: clamp(pitchErr * HOMING_GAIN, -maxRate, maxRate),
    burst: true,
  };
}
