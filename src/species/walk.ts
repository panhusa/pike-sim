import type { PikeState } from "../sim/pike";
import { FLICK_S, flickPulse } from "../sim/crawlerLife";
import type { Vec3 } from "../sim/math";
import { speciesOf } from "./profiles";

interface Floor {
  bottomY(x: number, z: number): number;
}

/** True when human players of this species walk on the lakebed instead of swimming. */
export const isWalker = (speciesId: string | undefined): boolean => speciesOf(speciesId).locomotion === "walker";

/** A walker that shoots off backwards when it strikes at nothing (crayfish). */
export const flicksTail = (speciesId: string | undefined): boolean => speciesOf(speciesId).gait === "tailFlick";
/** A walker that goes sideways and never leaves the bed (crab). */
export const staysDown = (speciesId: string | undefined): boolean => speciesOf(speciesId).gait === "sideways";

/** How high (m) a jump lifts a walker off the lakebed, and how fast (m/s) it sinks back. */
export const FLIP_LIFT_M = 0.5;
export const SINK_MPS = 0.6;
/** Speed (body lengths a second) of a tail flick at its strongest. */
const FLICK_BL = 7;

/**
 * Bottom-walkers (crayfish, crab): walking, the body stays level on the lakebed and dive/rise do
 * nothing; turning and the throttle work as for a swimmer. A crayfish that strikes at a fish jumps: while the
 * burst lasts it may leave the bottom (up to FLIP_LIFT_M) to grab it, then it sinks back down. A crab stays `down`.
 */
export function walkOnBottom(pk: PikeState, floor: Floor, dt = 0, down = false): void {
  const rest = floor.bottomY(pk.pos.x, pk.pos.z) + (pk.lengthCm / 100) * 0.15;
  if (down) {
    pk.pitch = 0;
    pk.pos.y = rest;
    return;
  }
  if (pk.burstTimeLeft > 0) {
    pk.pos.y = Math.min(Math.max(pk.pos.y, rest), rest + FLIP_LIFT_M);
    return;
  }
  pk.pitch = 0;
  pk.pos.y = Math.max(rest, pk.pos.y - SINK_MPS * dt);
}

/**
 * One step of a player crayfish's tail flicks, in place of the burst's own step forwards from `from`: backwards in
 * jerks, in a low arc, still facing what it flees. Ends with the burst, at a standstill.
 */
export function flickBack(pk: PikeState, from: Vec3, floor: Floor, burstS: number, dt: number): void {
  pk.pitch = 0;
  const L = pk.lengthCm / 100;
  const back = FLICK_BL * L * flickPulse(FLICK_S - ((burstS - pk.burstTimeLeft) % FLICK_S)) * dt;
  pk.pos.x = from.x - Math.cos(pk.yaw) * back;
  pk.pos.z = from.z - Math.sin(pk.yaw) * back;
  const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, pk.burstTimeLeft / burstS)));
  pk.pos.y = floor.bottomY(pk.pos.x, pk.pos.z) + L * 0.15 + arc * Math.min(FLIP_LIFT_M, 0.05 + 0.8 * L);
  if (pk.burstTimeLeft > 0) return;
  pk.flick = false;
  pk.speed = 0;
}
