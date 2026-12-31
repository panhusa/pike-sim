/** The choices for a new life: what the player can set, and the form that sets it. */
import type { DangerPreset, DeathMode } from "../sim/settings";
import { WATER_IDS, waterOf, WATERS, type WaterId } from "../sim/waters";
import { startLengthCm } from "../sim/nursery";
import { defaultParams } from "../sim/params";
import { h, options, p } from "./dom";
import type { SlotNo, SlotSummary } from "./slots";
import { chartCanvas, drawChart, factsOf, waterAt } from "./waterChart";

const MODES: [DeathMode, string][] = [
  ["permadeath", "Permadeath: one life, then the save is erased"],
  ["lineage", "Lineage: continue as your offspring"],
  ["rewind", "Rewind: return to the last daily snapshot"],
];

export interface NewLifeConfig {
  deathMode: DeathMode;
  preset: DangerPreset | "custom";
  rivalCount: number;
  rivalSizeScale: number;
  aggression: number;
  seed: number;
  map: WaterId;
  /** nothing can kill you: just swim and hunt */
  chill: boolean;
  /** growth speed multiplier (the Growth option) */
  growthMul: number;
  /** start as a hatchling larva (grow through every stage) instead of a later stage */
  startEgg: boolean;
  /** the later "Start as" stage's length (absent with startEgg) */
  startCm?: number;
  /** which save slot of the chosen water this life goes into */
  slot: SlotNo;
  /** the species you play (src/species/profiles.ts); absent: pike */
  species?: string;
}

const START_AS: [string, string][] = [
  ["egg", "Larva (hatch at 1.2 cm)"],
  ["22", "Young (22 cm)"],
  ["30", "Jack (30 cm)"],
  ["40", "Hunter (40 cm)"],
  ["55", "Predator (55 cm)"],
  ["74", "Almost a Lake tyrant (74 cm)"],
];

/** "Start as" value to settings: the larva keeps startEgg, every later stage is a start length. */
export function startChoice(value: string): { startEgg: boolean; startCm?: number } {
  const cm = Number(value);
  return value === "egg" || !Number.isFinite(cm) ? { startEgg: true } : { startEgg: false, startCm: cm };
}

export const startSelect = (): HTMLSelectElement => options(h("select"), START_AS);
export const growthSelect = (): HTMLSelectElement => options(h("select"), [["1", "Normal"], ["3", "Fast (x3)"], ["8", "Very fast (x8)"]]);

export interface WaterPicker {
  el: HTMLElement;
  value(): WaterId;
  /** draws the charts, the chosen one first, and one at a time so that the page keeps answering */
  draw(): void;
}

/** The waters to choose from, each with the depth chart of what this seed makes of it. */
export function waterPicker(name: string, seed: () => number): WaterPicker {
  const cards = WATER_IDS.map((id) => {
    const input = h("input", { type: "radio", name, value: id, checked: id === "lake" }), chart = chartCanvas();
    return { id, input, chart, el: h("label", {}, input, chart, h("span", { textContent: WATERS[id].name })) };
  });
  const value = (): WaterId => waterOf(cards.find((c) => c.input.checked)?.id);
  const blurb = p(""), facts = p("");
  let drawing = 0;
  const describe = (): void => {
    blurb.textContent = WATERS[value()].blurb;
    facts.textContent = drawing ? factsOf(waterAt(value(), seed())) : "";
  };
  const grid = h("fieldset", { className: "waters" }, h("legend", { textContent: "Water" }), ...cards.map((c) => c.el));
  grid.addEventListener("change", describe);
  describe();
  return {
    el: h("div", {}, grid, h("div", { className: "water-about" }, blurb, facts)),
    value,
    draw() {
      const mine = ++drawing, todo = [...cards].sort((a, b) => Number(b.input.checked) - Number(a.input.checked));
      const next = (): void => {
        const c = todo.shift();
        if (!c || mine !== drawing || !c.chart.isConnected) return;
        drawChart(c.chart, waterAt(c.id, seed()));
        setTimeout(next, 0);
      };
      next();
      describe();
    },
  };
}

export const slotName = (s: { map: WaterId; n: number }): string => `${WATERS[s.map].name} ${s.n}`;

export interface NewLifeForm {
  el: HTMLElement;
  /** One line that says what "Start a new life" will do now. */
  summary(species: string): string;
  /** The settings, or null when the player backs out of replacing a save. */
  read(species: string): NewLifeConfig | null;
  onChange(fn: () => void): void;
  water(): WaterId;
  seed(): number;
  /** draws the water charts (when the form comes into view) */
  draw(): void;
  /** the "Start as" value (see startChoice) */
  start(): string;
  /** choose a "Start as" value, as if picked in the form */
  setStart(value: string): void;
}

export function newLifeForm(slots: SlotSummary[], defaultSeed?: number): NewLifeForm {
  const slider = (min: number, max: number, step: number, value: number): HTMLInputElement => h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value) });
  const play = options(h("select"), [["chill", "Chill: nothing can kill you"], ["challenge", "Challenge: hunters, anglers, hunger"]]);
  const mode = options(h("select"), MODES);
  const preset = options(h("select"), [["gentle", "Gentle"], ["natural", "Natural"], ["harsh", "Harsh"], ["custom", "Custom"]]);
  preset.value = "natural";
  const rivals = slider(0, 16, 1, 8);
  const size = slider(0.6, 1.5, 0.05, 1);
  const aggr = slider(0.3, 2, 0.05, 1);
  const row = (label: string, input: HTMLInputElement): HTMLElement => {
    const val = h("output", { textContent: input.value });
    input.addEventListener("input", () => (val.textContent = input.value));
    return h("label", {}, label, h("span", { className: "slider" }, input, val));
  };
  const custom = h("div", { className: "rows", hidden: true }, row("Rival pikes", rivals), row("Rival size", size), row("Aggression", aggr));
  const danger = h("div", { className: "rows", hidden: true }, h("label", {}, "Death mode", mode), h("label", {}, "Danger", preset), custom);
  const start = startSelect();
  const growth = growthSelect();
  const slotSel = h("select");
  const seed = h("input", { type: "number", value: String(defaultSeed ?? Math.floor(Math.random() * 1e9)) });
  const seedNo = (): number => Number(seed.value) || 1;
  const water = waterPicker("water", seedNo);

  const slotsOf = (): SlotSummary[] => slots.filter((x) => x.map === water.value());
  const fillSlots = (): void => {
    const list = slotsOf();
    slotSel.replaceChildren(
      ...list.map((x) => h("option", { value: String(x.n), textContent: `${x.n} ${x.empty ? (x.corrupt ? "(unreadable save)" : "(empty)") : `(replaces ${x.stage} ${Math.round(x.lengthCm!)} cm)`}` })),
    );
    slotSel.value = String((list.find((x) => x.empty && !x.corrupt) ?? list[0])?.n ?? 1);
  };
  fillSlots();
  water.el.addEventListener("change", fillSlots);
  seed.addEventListener("change", water.draw);
  preset.addEventListener("change", () => (custom.hidden = preset.value !== "custom"));
  play.addEventListener("change", () => (danger.hidden = play.value === "chill"));

  const el = h("div", { className: "rows" }, water.el, h("label", {}, "Play", play), danger, h("label", {}, "Start as", start), h("label", {}, "Growth", growth), h("label", {}, "Save slot", slotSel), h("label", {}, "Seed", seed));
  return {
    el,
    summary(species) {
      // small species start shorter than the stage asked for
      const from = start.value === "egg" ? "from a larva" : `from ${Math.round(startLengthCm({ ...startChoice(start.value), species }, defaultParams))} cm`;
      const growing = growth.value === "1" ? "" : `, growth x${growth.value}`;
      return `${WATERS[water.value()].name}, ${play.value}, ${from}${growing}`;
    },
    read(species) {
      const target = slotsOf().find((x) => String(x.n) === slotSel.value);
      if (target?.corrupt && !confirm(`This replaces the unreadable save in ${slotName(target)}. Continue?`)) return null;
      if (target && !target.empty && !confirm(`This replaces your ${target.stage} (${Math.round(target.lengthCm!)} cm) in ${slotName(target)}. Continue?`)) return null;
      return {
        deathMode: mode.value as DeathMode,
        preset: preset.value as NewLifeConfig["preset"],
        rivalCount: Number(rivals.value),
        rivalSizeScale: Number(size.value),
        aggression: Number(aggr.value),
        seed: seedNo(),
        map: water.value(),
        chill: play.value === "chill",
        growthMul: Number(growth.value) || 1,
        ...startChoice(start.value),
        slot: (Number(slotSel.value) || 1) as SlotNo,
        ...(species === "pike" ? {} : { species }),
      };
    },
    onChange(fn) {
      el.addEventListener("change", fn);
    },
    water: water.value,
    seed: seedNo,
    draw: water.draw,
    start: () => start.value,
    setStart(value) {
      if (start.value === value) return;
      start.value = value;
      start.dispatchEvent(new Event("change", { bubbles: true }));
    },
  };
}
