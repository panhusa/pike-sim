/**
 * Playable species. A profile says how a species' body differs from the pike body the simulation
 * is built around: size, speed, senses, diet and who hunts it. New species are new entries here;
 * the code that applies them (apply.ts) never names a species.
 */
import type { PreyKind } from "../sim/params";

/** How the body moves. "swimmer" is the free 3D swimmer; "walker" is a bottom-walker (crayfish, crab), reserved for a later step. */
export type Locomotion = "swimmer" | "walker";

export interface SpeciesProfile {
  id: string;
  label: string;
  locomotion: Locomotion;
  /** Existing sim kind this profile is tuned from (its length-weight, speeds, vision); absent for the pike itself. */
  base?: PreyKind;
  /** Largest prey as a fraction of own length (pike: 0.62). */
  maxPreyFrac: number;
  /** Prey kinds this species may eat, besides insects and fry; an empty list means everything the pike can eat. */
  diet: PreyKind[] | "any";
  /** Whether a pike hunts this species when it is small enough (only a reminder for the threat code). */
  huntedByPike: boolean;
  /** Starting length in cm when "Start as" is the larva stage is not used (see nursery). */
  startCm: number;
  /** Scales on the pike body numbers: speed (cruise/sustained/burst), turn rate and vision range. */
  mul: { speed: number; burst: number; turn: number; vision: number };
}

export const PIKE: SpeciesProfile = {
  id: "pike",
  label: "Pike",
  locomotion: "swimmer",
  maxPreyFrac: 0.62,
  diet: "any",
  huntedByPike: false,
  startCm: 22,
  mul: { speed: 1, burst: 1, turn: 1, vision: 1 },
};

export const PERCH: SpeciesProfile = {
  id: "perch",
  label: "Perch",
  locomotion: "swimmer",
  base: "perch",
  maxPreyFrac: 0.5,
  diet: ["roach", "rudd", "perch"],
  huntedByPike: true,
  startCm: 10,
  mul: { speed: 0.8, burst: 0.9, turn: 1.3, vision: 0.8 },
};

export const ROACH: SpeciesProfile = {
  id: "roach",
  label: "Roach",
  locomotion: "swimmer",
  base: "roach",
  // wide enough for the nursery schools (up to half its length); past the nursery its diet allows only fry
  maxPreyFrac: 0.5,
  diet: [],
  huntedByPike: true,
  startCm: 10,
  mul: { speed: 0.85, burst: 0.8, turn: 1.4, vision: 0.7 },
};

export const SPECIES: Record<string, SpeciesProfile> = { pike: PIKE, perch: PERCH, roach: ROACH };

export function speciesOf(id: string | undefined): SpeciesProfile {
  return (id !== undefined && SPECIES[id]) || PIKE;
}

/** The fish model and skin a species is drawn with (the base sim kind, or the pike). */
export function skinOf(id: string | undefined): PreyKind | "pike" {
  return speciesOf(id).base ?? "pike";
}
