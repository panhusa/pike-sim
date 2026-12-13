import type { PikeState } from "../sim/pike";
import { speciesOf } from "./profiles";

interface Floor {
  bottomY(x: number, z: number): number;
}

/** True when human players of this species walk on the lakebed instead of swimming. */
export const isWalker = (speciesId: string | undefined): boolean => speciesOf(speciesId).locomotion === "walker";

/** How high (m) a tail-flip lifts a walker off the lakebed, and how fast (m/s) it sinks back. */
export const FLIP_LIFT_M = 0.5;
export const SINK_MPS = 0.6;

/**
 * Bottom-walkers (crayfish, crab): walking, the body stays level on the lakebed and dive/rise do
 * nothing; turning and the throttle work as for a swimmer. The strike is a tail-flip: while it lasts
 * the walker may leave the bottom (up to FLIP_LIFT_M) to grab a fish, then it sinks back down.
 */
export function walkOnBottom(pk: PikeState, floor: Floor, dt = 0): void {
  const rest = floor.bottomY(pk.pos.x, pk.pos.z) + (pk.lengthCm / 100) * 0.15;
  if (pk.burstTimeLeft > 0) {
    pk.pos.y = Math.min(Math.max(pk.pos.y, rest), rest + FLIP_LIFT_M);
    return;
  }
  pk.pitch = 0;
  pk.pos.y = Math.max(rest, pk.pos.y - SINK_MPS * dt);
}
