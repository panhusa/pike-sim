import { clamp } from "../sim/math";
import { condition, hunger, type PikeState } from "../sim/pike";
import type { RestBlocker } from "../sim/rest";
import type { Simulation, MissReason } from "../sim/simulation";

const $ = (id: string) => document.getElementById(id)!;

export const BLOCKER_TEXT: Record<RestBlocker, string> = { dead: "", moving: "moving", "no-cover": "no cover", "rival-near": "large pike nearby" };
export const MISS_TEXT: Record<MissReason, string> = { evaded: "Missed: it dodged.", "too-big": "Too big to swallow.", full: "Too full to swallow.", "off-axis": "Off target." };
const SEASONS = { winter: "Winter", spring: "Spring", summer: "Summer", autumn: "Autumn" } as const;

/** Show a line in the message log (at most 6 at once); it fades after `ms`. */
export function say(text: string, ms = 5000): void {
  const logEl = $("log");
  const d = document.createElement("div");
  d.textContent = text;
  logEl.appendChild(d);
  setTimeout(() => d.remove(), ms);
  while (logEl.children.length > 6) logEl.firstChild?.remove();
}

let pulseTimer = 0;
/** Flash the stomach bar after a catch. */
export function pulseStomach(): void {
  const bar = $("stomachBar");
  bar.classList.add("pulse");
  clearTimeout(pulseTimer);
  pulseTimer = window.setTimeout(() => bar.classList.remove("pulse"), 400);
}

/** Fill the stat bars, clock, season line and rest line; `debugText` is appended to the clock (debug HUD). */
export function updateHud(s: Simulation, pl: PikeState, restText: string, debugText = ""): void {
  const p = s.paramsFor(pl);
  $("len").textContent = `${pl.lengthCm.toFixed(1)} cm`;
  $("wt").textContent = pl.weight >= 1000 ? `${(pl.weight / 1000).toFixed(2)} kg` : `${Math.round(pl.weight)} g`;
  $("age").textContent = `${pl.ageDays.toFixed(1)} days`;
  $("enTxt").textContent = `${Math.round(pl.energy)}%`;
  ($("enBar").firstElementChild as HTMLElement).style.width = `${(pl.energy / p.pike.energyMax) * 100}%`;
  const h = hunger(pl, p, s.env.tempC);
  $("hgTxt").textContent = condition(pl, p) < 0.8 ? "starving" : h > 0.6 ? "hungry" : h > 0.25 ? "peckish" : "full";
  ($("hungerBar").firstElementChild as HTMLElement).style.width = `${clamp(h, 0, 1) * 100}%`;
  $("stomTxt").textContent = `${Math.round(pl.stomachG)} g`;
  ($("stomachBar").firstElementChild as HTMLElement).style.width = `${clamp(pl.stomachG / (pl.weight * p.pike.stomachMaxFracOfWeight), 0, 1) * 100}%`;
  $("spd").textContent = `${(pl.speed / (pl.lengthCm / 100)).toFixed(1)} BL/s`;
  const hh = Math.floor(s.env.dayFraction * 24);
  const mm = Math.floor((s.env.dayFraction * 24 - hh) * 60);
  $("clock").textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}${debugText}`;
  $("env").textContent = `${SEASONS[s.env.season]} · day ${s.env.dayOfYear} · ${s.env.tempC.toFixed(1)} °C · vis ${s.env.visibilityM.toFixed(1)} m`;
  $("rest").textContent = restText;
}
