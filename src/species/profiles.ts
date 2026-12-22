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
  /** Walkers in the game: a crayfish flicks its tail to shoot backwards when there is nothing to grab; a crab goes sideways and never leaves the bed. */
  gait?: "tailFlick" | "sideways";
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

/** A swimmer tuned from an existing sim kind. */
const fish = (base: PreyKind, label: string, maxPreyFrac: number, diet: PreyKind[] | "any", mul: SpeciesProfile["mul"], huntedByPike = true): SpeciesProfile => ({
  id: base,
  label,
  locomotion: "swimmer",
  base,
  maxPreyFrac,
  diet,
  huntedByPike,
  startCm: 10,
  mul,
});

/** A bottom-walker (see walk.ts): small fish it ambushes from the lakebed, fry, and other crawlers. */
const crawler = (base: PreyKind, label: string, gait: SpeciesProfile["gait"]): SpeciesProfile => ({
  id: base,
  label,
  locomotion: "walker",
  gait,
  base,
  maxPreyFrac: 0.5,
  diet: ["roach", "rudd", "perch", "ruffe", "nobleCrayfish", "signalCrayfish", "mittenCrab"],
  huntedByPike: true,
  startCm: 6,
  mul: { speed: 0.5, burst: 0.45, turn: 1.5, vision: 0.4 },
});

// Peaceful fish (roach-like) live on fry and insects past the nursery; their gape is wide only so the
// nursery schools (up to half their length) are edible.
const PEACEFUL = { speed: 0.85, burst: 0.8, turn: 1.4, vision: 0.7 };

export const SPECIES: Record<string, SpeciesProfile> = {
  pike: PIKE,
  perch: PERCH,
  roach: ROACH,
  rudd: fish("rudd", "Rudd", 0.5, [], PEACEFUL),
  bream: fish("bream", "Bream", 0.5, [], { speed: 0.7, burst: 0.6, turn: 1.1, vision: 0.7 }),
  tench: fish("tench", "Tench", 0.5, [], { speed: 0.5, burst: 0.55, turn: 1.2, vision: 0.6 }),
  ruffe: fish("ruffe", "Ruffe", 0.5, [], { speed: 0.7, burst: 0.75, turn: 1.3, vision: 0.6 }),
  zander: fish("zander", "Zander", 0.4, ["roach", "rudd", "perch", "ruffe", "bream"], { speed: 1, burst: 0.9, turn: 1, vision: 1.2 }),
  asp: fish("asp", "Asp", 0.35, ["roach", "rudd", "ruffe", "bream"], { speed: 1.2, burst: 1.05, turn: 1, vision: 1.1 }),
  burbot: fish("burbot", "Burbot", 0.45, ["ruffe", "perch", "roach", "eel", "nobleCrayfish", "signalCrayfish", "mittenCrab"], { speed: 0.6, burst: 0.7, turn: 1, vision: 0.6 }),
  eel: fish("eel", "Eel", 0.3, ["ruffe", "roach", "nobleCrayfish", "signalCrayfish", "mittenCrab"], { speed: 0.7, burst: 0.6, turn: 1.2, vision: 0.5 }),
  // the wels eats anything that fits, pike included
  wels: fish("wels", "Wels catfish", 0.5, "any", { speed: 0.6, burst: 0.6, turn: 0.8, vision: 0.5 }, false),
  nobleCrayfish: crawler("nobleCrayfish", "Noble crayfish", "tailFlick"),
  signalCrayfish: crawler("signalCrayfish", "Signal crayfish", "tailFlick"),
  mittenCrab: crawler("mittenCrab", "Mitten crab", "sideways"),
};

export function speciesOf(id: string | undefined): SpeciesProfile {
  return (id !== undefined && SPECIES[id]) || PIKE;
}

/** The fish model and skin a species is drawn with (the base sim kind, or the pike). */
export function skinOf(id: string | undefined): PreyKind | "pike" {
  return speciesOf(id).base ?? "pike";
}
