import type { PikeState } from "../sim/pike";
import { speciesOf } from "./profiles";

interface Floor {
  bottomY(x: number, z: number): number;
}

/** True when human players of this species walk on the lakebed instead of swimming. */
export const isWalker = (speciesId: string | undefined): boolean => speciesOf(speciesId).locomotion === "walker";

/**
 * Bottom-walkers (crayfish, crab): the body stays level on the lakebed. Dive and rise do nothing,
 * turning and the throttle work as for a swimmer, and the burst is the tail-flip backwards escape
 * a crayfish makes, here kept forward so the strike still lands ahead of the claws.
 */
export function walkOnBottom(pk: PikeState, floor: Floor): void {
  pk.pitch = 0;
  pk.pos.y = floor.bottomY(pk.pos.x, pk.pos.z) + (pk.lengthCm / 100) * 0.15;
}
