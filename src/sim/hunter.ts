import { isAfter } from "./euroSpecies";
import { angleDiff, clamp, dist, type Vec3 } from "./math";
import { lungeCandidate } from "./lunge";
import type { PikeInput, PikeState } from "./pike";
import type { Simulation } from "./simulation";
import type { Params } from "./params";

/**
 * Game "hunter" event: one big pike is sent after the player. It always knows where the player is,
 * unless the player hides (still, in cover, and not too close): then it swims to the last seen spot
 * and gives up after searchS. Transient game state, not saved.
 */
export interface Hunter {
  id: number;
  /** the human pike it is after */
  targetId: number;
  /** seconds since the hunt began */
  t: number;
  lastSeen: Vec3;
  /** seconds the player has been hidden from it */
  lostS: number;
  /** how it ended, set once */
  outcome: null | "escaped" | "timeout" | "bit-player" | "scared-player" | "ate-player" | "hunter-died";
}

export const HUNTER = {
  durationS: 25,
  searchS: 4,
  hideStillS: 1.2,
  hideMinCover: 0.35,
  noticeRangeM: 1.5,
  /**
   * While the player hides, the hunter searches the weed edge this far short of where it last saw it (pike
   * hunt along weed edges, not through dense beds). Heading straight for the spot always found a hidden
   * player, so hiding was worse than fleeing (life-bot: bitten in 7 of 9 hunts hiding vs 2 of 9 fleeing).
   */
  searchShortM: 2.5,
  /**
   * No hunter would need to be longer than this (cm): about the biggest pike ever recorded. A hunter must be
   * able to swallow its target (1.77 x its length), so from about 79 cm no pike can hunt the player any more
   * (life-bot: a 130 cm Legend was being hunted by 290 cm pike).
   */
  maxCm: 140,
  /** A pike added for a hunt leaves the lake once out of every human's sight (m), or this long after the hunt. */
  leaveOutOfSightM: 25,
  leaveAfterS: 20,
  spawnBehindM: 14,
  /** hunter length relative to the smallest pike that can swallow the player */
  sizeMargin: 1.1,
  /**
   * Hunter cruise speed as a multiple of its target's (arcade) cruise speed, in m/s. At normal pike speed a
   * hunter only matched an arcade player and never closed its 14 m start gap (life-bot: closest 13.5 m in
   * 20 of 20 hunts). life-bot, 30 cm start, 8 min x 4 seeds, with searchShortM: fleeing straight is bitten in
   * 2 of 12 hunts, hiding in the weeds escapes 12 of 13 (1.2: never bitten fleeing; 1.5: 2 of 3).
   */
  paceVsTarget: 1.35,
};

/**
 * The hunter's own params during a hunt: the shared set with the player's arcade agility (accel, turning)
 * and a cruise speed of HUNTER.paceVsTarget x the target's. Strike and lunge stay the natural ones.
 */
export function hunterParams(base: Params, targetParams: Params, hunterCm: number, targetCm: number): Params {
  const out = structuredClone(base);
  const tp = targetParams.pike;
  out.pike.maxSustainedBL = (HUNTER.paceVsTarget * tp.maxSustainedBL * targetCm) / hunterCm;
  out.pike.accelBL = Math.max(base.pike.accelBL, tp.accelBL);
  out.pike.turnRateRadS = Math.max(base.pike.turnRateRadS, tp.turnRateRadS);
  return out;
}

/** Largest human pike a hunter can still be sent after (HUNTER.maxCm hunter). */
export function huntableMaxCm(p: Params): number {
  return (HUNTER.maxCm * p.pike.maxPreyLengthFracOfBL) / HUNTER.sizeMargin;
}

/** Hunter body length needed to swallow the player. */
export function hunterMinLength(sim: Simulation, player: PikeState): number {
  return (player.lengthCm / sim.p.pike.maxPreyLengthFracOfBL) * HUNTER.sizeMargin;
}

export interface HideRule {
  hideStillS: number;
  hideMinCover: number;
  noticeRangeM: number;
}

/** The player is hidden from a seeker: still long enough, in cover, and not right next to it. */
export function playerHidden(sim: Simulation, seeker: { pos: Vec3 }, player: PikeState, rule: HideRule = HUNTER): boolean {
  const d = Math.hypot(player.pos.x - seeker.pos.x, player.pos.y - seeker.pos.y, player.pos.z - seeker.pos.z);
  return player.stillTime >= rule.hideStillS && sim.world.coverAt(player.pos) >= rule.hideMinCover && d > rule.noticeRangeM;
}

/** Full-speed chase toward the player (or its last seen spot), bursting when the player is lungeable. */
export function hunterInput(sim: Simulation, pk: PikeState, h: Hunter, dt: number): PikeInput {
  const pl = sim.pikes.find((k) => k.id === h.targetId);
  if (!pl || !pl.alive) return { throttle: 0.3, yawRate: 0, pitchRate: 0, burst: false };
  if (playerHidden(sim, pk, pl)) h.lostS += dt;
  else {
    h.lostS = 0;
    h.lastSeen = { ...pl.pos };
  }
  let to = h.lastSeen;
  if (h.lostS > 0) {
    // searching: cruise to the weed edge short of the last seen spot, not into it
    const ex = to.x - pk.pos.x;
    const ez = to.z - pk.pos.z;
    const d = Math.hypot(ex, ez);
    const k = d > HUNTER.searchShortM ? (d - HUNTER.searchShortM) / d : 0;
    to = { x: pk.pos.x + ex * k, y: to.y, z: pk.pos.z + ez * k };
  }
  const dx = to.x - pk.pos.x;
  const dy = to.y - pk.pos.y;
  const dz = to.z - pk.pos.z;
  const yawErr = angleDiff(Math.atan2(dz, dx), pk.yaw);
  const pitchErr = Math.atan2(dy, Math.hypot(dx, dz)) - pk.pitch;
  const burst = h.lostS === 0 && lungeCandidate(sim, pk)?.id === pl.id;
  return {
    throttle: h.lostS > 0 ? 0.5 : Math.abs(yawErr) > 1.2 ? 0.5 : 1,
    yawRate: clamp(yawErr * 3, -1, 1),
    pitchRate: clamp(pitchErr * 3, -1, 1),
    burst,
  };
}

/** How far off (m) the nearest thing is that would eat this player: the pike sent after it, or a big predatory fish on the hunt. */
export function menaceDistance(sim: Simulation, pk: PikeState): number {
  const h = sim.hunter?.targetId === pk.id ? sim.pikes.find((o) => o.alive && o.id === sim.hunter?.id) : undefined;
  let d = h ? dist(h.pos, pk.pos) : Infinity;
  for (const f of sim.prey) if (isAfter(f, pk, sim.env, sim.p)) d = Math.min(d, dist(f.pos, pk.pos));
  return d;
}
