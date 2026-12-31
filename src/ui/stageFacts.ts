/** What each "Start as" choice means, for the start screen: how big you are, what you can catch, what can catch you. Numbers come from the profiles and the simulation. */
import { startLengthCm } from "../sim/nursery";
import { defaultParams } from "../sim/params";
import { PIKE, speciesOf } from "../species/profiles";
import { maxCmOf } from "./speciesFacts";

/** The "Start as" values, smallest first: the larva, then start lengths in cm. */
export const START_VALUES = ["egg", "22", "30", "40", "55", "74"] as const;

const NAME: Record<string, string> = { egg: "Larva", "22": "Young", "30": "Jack", "40": "Hunter", "55": "Predator", "74": "Giant" };
const NOTE: Record<string, string> = {
  egg: "Hatch in a weed bed with a yolk sac and grow through every stage. The longest road, and the most dangerous.",
  "22": "A small fish among big ones: hunt the little ones, hide from the rest.",
  "30": "Quick and hungry, and big enough for most small fish.",
  "40": "Much of the water is food now. Only the big ones are a threat.",
  "55": "Strong and heavy. Few things in the water can take you.",
  "74": "One growth spurt from the top of the lake.",
};
const HARD = ["Hardest", "Hard", "Tough", "Fair", "Easier", "Easiest"];

export interface StageFacts {
  /** the "Start as" value it stands for */
  value: string;
  name: string;
  /** the length you start at, for this species */
  cm: number;
  /** 0..1 of the species' full length (the ruler) */
  share: number;
  /** 1 (easiest) .. 6 (hardest) */
  hard: number;
  hardText: string;
  note: string;
  eats: string;
  danger: string;
}

const cmText = (cm: number): string => `${cm < 10 ? cm.toFixed(1).replace(/\.0$/, "") : Math.round(cm)} cm`;
export { cmText as stageCmText };

/**
 * The starts this species can choose, smallest first. A small species cannot start past 85% of its adult length,
 * so the later stages fold into one "Full grown" start.
 */
export function stagesFor(species: string): StageFacts[] {
  const sp = speciesOf(species);
  const max = maxCmOf(species);
  const out: StageFacts[] = [];
  START_VALUES.forEach((value, i) => {
    const cm = startLengthCm(value === "egg" ? { startEgg: true, species } : { startCm: Number(value), species }, defaultParams);
    if (out.some((s) => Math.abs(s.cm - cm) < 0.05)) return;
    const capped = value !== "egg" && cm < Number(value) - 0.05;
    const hard = START_VALUES.length - i;
    const gape = cm * sp.maxPreyFrac;
    // the biggest pike that can swallow you is the threat that sets your size apart
    const eaterCm = cm / PIKE.maxPreyFrac;
    const danger =
      value === "egg"
        ? "Insects, small fish and pike can all eat you."
        : species === "pike"
          ? `Pike over ${cmText(eaterCm)} can swallow you.`
          : sp.huntedByPike
            ? `Pike over ${cmText(eaterCm)} hunt you.`
            : "Nothing in the water hunts you.";
    out.push({
      value,
      name: capped ? "Full grown" : NAME[value]!,
      cm,
      share: Math.min(1, cm / max),
      hard,
      hardText: HARD[START_VALUES.length - hard]!,
      note: capped ? `Start as a grown ${sp.label.toLowerCase()} at ${cmText(cm)}, as big as your kind gets.` : NOTE[value]!,
      eats: value === "egg" ? "Lives on its yolk, then plankton and insects." : `Can swallow prey up to ${cmText(gape)}.`,
      danger,
    });
  });
  return out;
}

/** The start for a "Start as" value; a value this species folds away becomes its largest start. */
export function stageFor(species: string, value: string): StageFacts {
  const all = stagesFor(species);
  return all.find((s) => s.value === value) ?? (value === "egg" ? all[0]! : all[all.length - 1]!);
}
