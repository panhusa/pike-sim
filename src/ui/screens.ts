/** Menu dialogs over the game: loading, pause and death. The start screen is startMenu.ts. */
import { MILESTONE_TEXT, type MilestoneId } from "../sim/milestones";
import { speciesOf } from "../species/profiles";
import type { LifeSummary } from "../sim/lifecycle";
import type { DeathMode } from "../sim/settings";
import { WATERS, type WaterId } from "../sim/waters";
import { button, h, mount, p } from "./dom";
import { settingsRows, type SettingsPrefs } from "./settingsRows";

const dialog = (...kids: (Node | string)[]): HTMLElement => h("div", { className: "dialog" }, ...kids);
const actions = (...kids: Node[]): HTMLElement => h("div", { className: "actions" }, ...kids);

const TIPS = [
  "Strike when the ring around a fish turns green.",
  "Hold still in the weeds and a hunting pike may lose you.",
  "Chain catches quickly for a higher combo.",
  "Swim up fast and strike to leap out of the water.",
  "Keep still in cover and hold Rest to let time pass.",
  "Press H, or tap the question mark, to see every control.",
];

/** Shown while a life's scene is built and its shaders compile (a second or two on a slow machine). */
export function showLoading(root: HTMLElement, water: WaterId): void {
  mount(root, h("div", { className: "dialog loading" }, h("h1", { textContent: `Filling the ${WATERS[water].name.toLowerCase()}…` }), p(TIPS[Math.floor(Math.random() * TIPS.length)]!)));
}

function milestoneList(ids: MilestoneId[]): HTMLElement {
  if (ids.length === 0) return p("No milestones yet.");
  return h("ul", {}, ...ids.map((id) => h("li", { textContent: MILESTONE_TEXT[id] })));
}

export function showOnlineDeath(root: HTMLElement, cause: string, score: number, onRespawn: () => void, onLeave: () => void): void {
  mount(root, dialog(h("h1", { textContent: "You died" }), p(cause), p(`Score this life: ${score.toLocaleString("en")}`), actions(button("Respawn", onRespawn, "main"), button("Leave the water", onLeave))));
}

export interface DeathHandlers {
  onNew(): void;
  onRewind(): void;
  onOffspring(): void;
}

export function showDeath(
  root: HTMLElement,
  s: LifeSummary,
  mode: DeathMode,
  extra: { rewindDay: number | null; offspringLiving: number; offspringCohorts: number; noOffspring: boolean; species?: string },
  hd: DeathHandlers,
): void {
  const cause =
    s.cause === "eaten" ? `Eaten by a ${Math.round(s.byLengthCm ?? 0)} cm pike` : s.cause === "caught" ? "Caught by an angler" : s.cause === "heron" ? "Speared by a heron" : s.cause === "otter" ? "Caught by an otter" : s.cause === "predator" ? "Bitten by a big fish" : s.cause === "plague" ? "Crayfish plague" : "Starved";
  const kids: Node[] = [h("h1", { textContent: `Your ${speciesOf(extra.species).label.toLowerCase()} died` }), p(cause), p(`Lived ${s.ageDays.toFixed(1)} days, reached ${s.lengthCm.toFixed(1)} cm`), milestoneList(s.milestones)];
  const row: Node[] = [];
  if (mode === "rewind" && extra.rewindDay !== null) row.push(button(`Rewind to day ${extra.rewindDay}`, hd.onRewind, "main"));
  if (mode === "lineage") {
    if (extra.noOffspring) kids.push(p("No surviving offspring", "warn"));
    else row.push(button(`Continue as offspring (${extra.offspringLiving + extra.offspringCohorts} available)`, hd.onOffspring, "main"));
  }
  row.push(button("Start a new life", hd.onNew, row.length ? "" : "main"));
  mount(root, dialog(...kids, actions(...row)));
}

export function showPause(root: HTMLElement, milestones: MilestoneId[], onResume: () => void, onMenu: () => void, prefs: SettingsPrefs, online?: string): void {
  mount(
    root,
    dialog(
      h("h1", { textContent: online ? "Menu" : "Paused" }),
      ...(online ? [p(`${online} Life in the water goes on while this menu is open.`)] : []),
      actions(button("Resume", onResume, "main"), button(online ? "Leave the water" : "Save and return to menu", onMenu)),
      h("h2", { textContent: "Settings" }),
      h("div", { className: "rows" }, ...settingsRows(prefs)),
      h("h2", { textContent: "Milestones" }),
      milestoneList(milestones),
    ),
  );
}
