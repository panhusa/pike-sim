/** Settings shown both on the start screen and in the pause menu. */
import { button, h, options } from "./dom";

export interface ControlsPref {
  mode: "tilt" | "joystick";
  onChange(m: "tilt" | "joystick"): void;
}
export function controlsRow(c: ControlsPref): HTMLElement {
  const sel = options(h("select"), [["tilt", "Tilt (motion sensor)"], ["joystick", "Joystick"]]);
  sel.value = c.mode;
  sel.addEventListener("change", () => c.onChange(sel.value as ControlsPref["mode"]));
  return h("label", {}, "Controls", sel);
}

export interface GfxPref {
  style: "realistic" | "stylised";
  quality: "ultra" | "high" | "low";
  onStyle(s: "realistic" | "stylised"): void;
  onQuality(q: GfxPref["quality"]): void;
}
export function graphicsRow(g: GfxPref): HTMLElement {
  const style = options(h("select", { id: "gfxStyle" }), [["realistic", "Realistic"], ["stylised", "Stylised"]]);
  style.value = g.style;
  style.addEventListener("change", () => g.onStyle(style.value as GfxPref["style"]));
  const quality = options(h("select", { id: "gfxQuality" }), [["ultra", "Ultra"], ["high", "High"], ["low", "Low (faster)"]]);
  quality.value = g.quality;
  quality.addEventListener("change", () => g.onQuality(quality.value as GfxPref["quality"]));
  return h("div", { className: "rows" }, h("label", {}, "Graphics", style), h("label", {}, "Quality", quality));
}

/** Desktop mouse preference: inverted = flight style (push the mouse forward to dive). */
export interface MousePref {
  invertY: boolean;
  onChange(invertY: boolean): void;
  sens: number;
  onSens(v: number): void;
}
export function mouseRow(m: MousePref): HTMLElement {
  const box = h("input", { type: "checkbox", checked: m.invertY });
  box.addEventListener("change", () => m.onChange(box.checked));
  const sens = h("input", { type: "range", min: "0.2", max: "2", step: "0.1", value: String(m.sens), id: "mouseSens" });
  const val = h("output", { textContent: m.sens.toFixed(1) });
  sens.addEventListener("input", () => {
    val.textContent = Number(sens.value).toFixed(1);
    m.onSens(Number(sens.value));
  });
  return h("div", { className: "rows" }, h("label", {}, "Mouse sensitivity", h("span", { className: "slider" }, sens, val)), h("label", { className: "check" }, box, "Invert mouse (push forward to dive, pull back to rise)"));
}

export interface SettingsPrefs {
  controls?: ControlsPref; // touch devices only
  mouse?: MousePref; // desktop only
  gfx?: GfxPref;
  /** opens Controller setup (any gamepad or joystick) */
  padSetup?: () => void;
}
export function settingsRows(s: SettingsPrefs): HTMLElement[] {
  return [...(s.controls ? [controlsRow(s.controls)] : []), ...(s.gfx ? [graphicsRow(s.gfx)] : []), ...(s.mouse ? [mouseRow(s.mouse)] : []), ...(s.padSetup ? [button("Controller setup", s.padSetup, "plain")] : [])];
}
