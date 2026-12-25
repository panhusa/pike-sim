/** What the start screen says about a species. Numbers come from the profile and the simulation, never typed in here. */
import { ANATOMY } from "../render/fishModel";
import type { FishSpecies } from "../render/shaders/fishSkin.glsl";
import { isCrawler } from "../sim/euroSpecies";
import { RECORD_PIKE_CM } from "../sim/nursery";
import { defaultParams, type PreyKind } from "../sim/params";
import { SPECIES, speciesOf, type SpeciesProfile } from "../species/profiles";

const BLURB: Record<string, string> = {
  pike: "Hides in the weeds and strikes from cover.",
  perch: "A striped hunter of small fish.",
  roach: "Small, silver and on everyone's menu.",
  rudd: "Golden, with fins as red as paint.",
  bream: "As deep as a dinner plate, and slow to turn.",
  tench: "Thick, slimy and at home in the weeds.",
  ruffe: "Tiny and spiny, and easily overlooked.",
  zander: "Glassy eyes that see farther than any other fish here.",
  asp: "The fastest swimmer of them all.",
  burbot: "A bottom prowler with a whisker on its chin.",
  eel: "A ribbon of muscle with a taste for crayfish.",
  wels: "The giant. Eats anything that fits, pike included.",
  nobleCrayfish: "Walks the bottom in armour and flees tail first. Crayfish plague can kill it.",
  signalCrayfish: "The invader with white-marked claws. It carries the plague.",
  mittenCrab: "Goes sideways on eight long legs, with two furry claws in front.",
};
export const blurbOf = (id: string): string => BLURB[id] ?? "";

/** The scale of the start-screen ruler, cm: a prey species' adult length, or the record pike (a reference only, pike growth has no ceiling). */
export function maxCmOf(id: string): number {
  const base = speciesOf(id).base;
  return base ? defaultParams.prey[base].maxLengthCm : RECORD_PIKE_CM;
}

export type StatName = "Speed" | "Burst" | "Turning" | "Eyesight";
const STATS: [StatName, keyof SpeciesProfile["mul"]][] = [["Speed", "speed"], ["Burst", "burst"], ["Turning", "turn"], ["Eyesight", "vision"]];

/** Each stat as a share of the best species' value, 0..1. */
export function statsOf(id: string): [StatName, number][] {
  const mul = speciesOf(id).mul;
  return STATS.map(([name, k]) => [name, mul[k] / Math.max(...Object.values(SPECIES).map((s) => s.mul[k]))]);
}

const joinAnd = (xs: string[]): string => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function eatsText(id: string): string {
  const { diet } = speciesOf(id);
  if (diet === "any") return "Eats any fish it can swallow";
  if (diet.length === 0) return "Eats fry and insects";
  const label = (k: PreyKind): string => defaultParams.prey[k].label.toLowerCase();
  const fish = diet.filter((k) => !isCrawler(defaultParams.prey[k]));
  const crawlers = diet.filter((k) => isCrawler(defaultParams.prey[k]));
  const parts = fish.length > 3 && crawlers.length ? ["small fish"] : fish.map(label);
  if (crawlers.length) parts.push("crayfish", "crabs");
  return `Eats ${joinAnd(parts)}`;
}

export const huntedText = (id: string): string => (id === "pike" ? "Hunted by bigger pike" : speciesOf(id).huntedByPike ? "Hunted by pike" : "");

/** Width of the title's letters, 50 (narrow) to 150 (wide) percent: as slender or as deep as the animal itself. */
export function titleStretch(id: string): number {
  const a = ANATOMY[(speciesOf(id).base ?? "pike") as FishSpecies];
  if (!a) return id === "mittenCrab" ? 140 : 100;
  const depth = Math.max(...a.body.map((k) => k[1] + k[2]));
  return Math.round(Math.min(150, Math.max(50, 50 + 74 * (Math.log(1 / depth) - 1.05))));
}

/** Tick spacing for a ruler `max` cm long: a labelled mark about every fifth of it, five small ones between. */
export function rulerSteps(max: number): { major: number; minor: number } {
  const raw = max / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const major = (pow >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10]).map((m) => m * pow).find((m) => m >= raw * 0.8)!;
  return { major, minor: major / 5 };
}
