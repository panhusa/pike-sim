import type { Params } from "../sim/params";
import { speciesOf } from "./profiles";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Params for a player of the given species: the pike body numbers with the species' length-weight,
 * maximum length, speeds, turning, vision and gape swapped in. The pike returns `p` itself (no copy),
 * so default games are bit-for-bit unchanged.
 */
export function speciesParams(p: Params, speciesId: string | undefined): Params {
  const sp = speciesOf(speciesId);
  if (sp.id === "pike") return p;
  const out = clone(p);
  const body = out.pike;
  const m = sp.mul;
  if (sp.base) {
    const prey = p.prey[sp.base];
    body.lengthWeight = { ...prey.lengthWeight };
    body.maxLengthCm = { male: prey.maxLengthCm, female: prey.maxLengthCm };
  }
  body.cruiseBL *= m.speed;
  body.maxSustainedBL *= m.speed;
  body.burstBL *= m.burst;
  body.turnRateRadS *= m.turn;
  body.burstTurnRateRadS *= m.turn;
  body.visionRangeM *= m.vision;
  body.maxPreyLengthFracOfBL = sp.maxPreyFrac;
  if (sp.locomotion === "walker") {
    // a short, slow lunge: the ring goes green only for what it covers, body lengths of burst plus the claws
    body.lungeRangeBL = 0.5 * body.burstBL * body.burstDurationS + 0.8 * body.strikeRangeBL;
    body.lungeMinRangeM = 0;
  }
  return out;
}
