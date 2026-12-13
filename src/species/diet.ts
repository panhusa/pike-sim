import type { PreyKind } from "../sim/params";
import { NURSERY_END_CM } from "../sim/nursery";
import { speciesOf } from "./profiles";

/**
 * What a human player of a species may catch. Insects, frogs and baby fish (the nursery schools are
 * ordinary prey kinds) follow the gape limit only; this filter is about adult kinds.
 * A pike eats everything; other species eat the kinds on their diet list and never other pike.
 */
export function eatsPrey(speciesId: string | undefined, kind: PreyKind, lengthCm: number, ownLengthCm: number): boolean {
  const sp = speciesOf(speciesId);
  if (sp.diet === "any") return true;
  // a nursery fish (game, egg start) lives on the baby-fish schools kept near it, whatever their kind
  if (ownLengthCm < NURSERY_END_CM) return true;
  // anything small next to you is fry-sized food, whatever its kind
  if (lengthCm <= ownLengthCm * FRY_FRAC) return true;
  return sp.diet.includes(kind);
}

/** Prey this much smaller than the player count as fry, which every species eats. */
export const FRY_FRAC = 0.15;

export function eatsPike(speciesId: string | undefined): boolean {
  return speciesOf(speciesId).diet === "any";
}
