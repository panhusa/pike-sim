/**
 * The start screen: the animal you will play, alive in the water, on an angler's measuring board. The title's letters
 * are as wide or narrow as the animal's body. Everything that is not "pick an animal and go" sits in a side sheet.
 */
import { createMenuScene, type MenuScene } from "../render/menuScene";
import type { GfxSettings } from "../render/gfxSettings";
import type { Simulation } from "../sim/simulation";
import type { MapShape } from "../sim/world";
import { skinOf, SPECIES, speciesOf } from "../species/profiles";
import { button, h, mount, p } from "./dom";
import { growthSelect, mapOf, mapSelect, newLifeForm, slotName, startChoice, startSelect, type NewLifeConfig } from "./newLife";
import { settingsRows, type SettingsPrefs } from "./settingsRows";
import { silhouetteOf } from "./silhouette";
import type { SlotSummary } from "./slots";
import { blurbOf, eatsText, huntedText, maxCmOf, rulerSteps, statsOf, titleStretch } from "./speciesFacts";
import "./menu.css";

export interface OnlineHandlers {
  name: string;
  /** resolves when the lake is open; rejects with a readable message */
  onHost(name: string, map: MapShape, chill: boolean, growthMul: number, start: { startEgg: boolean; startCm?: number }): Promise<void>;
  onJoin(name: string, code: string): Promise<void>;
}

export interface StartHandlers {
  online?: OnlineHandlers;
  /** continue a filled slot (its sim is parsed) */
  onContinue(slot: SlotSummary & { sim: Simulation }): void;
  onNew(c: NewLifeConfig): void;
  /** erase a slot (already confirmed); the caller re-opens the menu */
  onDelete(slot: SlotSummary): void;
  onDownload(text: string): void;
  prefs: SettingsPrefs;
  /** graphics now in force, for the live picture */
  gfx: GfxSettings;
  touch: boolean;
}

export interface StartMenu {
  /** previous (-1) or next (+1) species, for a gamepad */
  step(dir: number): void;
}

type FilledSlot = SlotSummary & { sim: Simulation };
const filled = (x: SlotSummary): x is FilledSlot => !x.empty && x.sim !== undefined;

const slotLine = (x: FilledSlot): string => {
  const mode = (x.sim.settings.chill ? "chill" : x.sim.settings.deathMode) + (x.sim.player()?.alive === false ? ", dead" : "");
  return `${slotName(x)}: ${speciesOf(x.sim.settings.species).label}, ${x.lengthCm!.toFixed(1)} cm, ${Math.round(x.ageDays!)} days old, ${mode}`;
};

const confirmDelete = (x: FilledSlot): boolean => confirm(`Delete your ${x.stage} (${Math.round(x.lengthCm!)} cm) in ${slotName(x)}? This cannot be undone.`);

function savedLives(slots: SlotSummary[], hd: StartHandlers): HTMLElement {
  return h(
    "div",
    { className: "saves" },
    ...slots.map((x) => {
      const row = h("div", { className: "save" });
      if (!filled(x)) {
        row.append(h("span", { textContent: `${slotName(x)}: ${x.corrupt ? "empty (unreadable save)" : "empty"}` }));
        if (x.corrupt && x.text !== undefined) row.append(button("Download", () => hd.onDownload(x.text!)));
        return row;
      }
      row.append(h("span", { textContent: slotLine(x) }), button("Continue", () => hd.onContinue(x), "main"), button("Delete", () => confirmDelete(x) && hd.onDelete(x), "danger"));
      return row;
    }),
  );
}

function friends(o: OnlineHandlers): HTMLElement[] {
  const name = h("input", { value: o.name, maxLength: 16, placeholder: "Your name" });
  const code = h("input", { maxLength: 6, placeholder: "CODE", size: 7, autocapitalize: "characters", className: "code" } as Partial<HTMLInputElement>);
  const status = p("");
  const busy = (on: boolean, msg = ""): void => {
    status.textContent = msg;
    status.className = "";
    hostBtn.disabled = joinBtn.disabled = on;
  };
  const fail = (e: unknown): void => {
    busy(false);
    status.textContent = e instanceof Error ? e.message : String(e);
    status.className = "warn";
  };
  const map = mapSelect();
  const chill = h("input", { type: "checkbox", checked: true });
  const growth = growthSelect();
  const start = startSelect();
  const hostBtn = button(
    "Host",
    () => {
      busy(true, "Opening a lake…");
      o.onHost(name.value, mapOf(map), chill.checked, Number(growth.value) || 1, startChoice(start.value)).catch(fail);
    },
    "main",
  );
  const joinBtn = button(
    "Join",
    () => {
      busy(true, "Joining…");
      o.onJoin(name.value, code.value).catch(fail);
    },
    "main",
  );
  return [
    p("Share a lake with up to 5 friends: hunt the same fish, race for score, and watch out for bigger players. In a shared lake everyone is a pike."),
    h("div", { className: "rows" }, h("label", {}, "Name", name)),
    h("h3", { textContent: "Join a friend" }),
    p("Type the code your friend reads out."),
    h("div", { className: "inline" }, code, joinBtn),
    h("h3", { textContent: "Open your own lake" }),
    h("div", { className: "rows" }, h("label", {}, "Water", map), h("label", {}, "Start as", start), h("label", {}, "Growth", growth), h("label", { className: "check" }, chill, "Chill (nobody can die)")),
    h("div", { className: "actions" }, hostBtn),
    status,
  ];
}

/** Ticks of the measuring board: 0 at the nose, on the right, like a real one with the fish pushed against the stop. */
function drawRuler(el: HTMLElement, id: string): void {
  const max = maxCmOf(id);
  const { major, minor } = rulerSteps(max);
  const width = el.clientWidth || 600;
  const ticks: HTMLElement[] = [];
  for (let cm = 0; cm <= max + 1e-6; cm += minor) {
    const big = Math.abs(cm / major - Math.round(cm / major)) < 1e-6;
    const t = h("i", { className: big ? "major" : "" });
    t.style.right = `${(cm / max) * 100}%`;
    // the last label belongs to the full length; a round number right beside it would collide
    if (big && (cm === 0 || (1 - cm / max) * width > 72)) t.append(h("b", { textContent: String(Math.round(cm)) }));
    ticks.push(t);
  }
  const end = h("i", { className: "major end" }, h("b", { textContent: `${max} cm` }));
  end.style.right = "100%";
  el.replaceChildren(...ticks, end);
  el.setAttribute("aria-label", `Grows to ${max} cm`);
}

export function showStart(root: HTMLElement, slots: SlotSummary[], storageAvailable: boolean, hd: StartHandlers, defaultSeed?: number): StartMenu {
  const ids = Object.keys(SPECIES);
  const saves = slots.filter(filled);
  const newest = saves.reduce<FilledSlot | null>((a, b) => (!a || (b.savedAt ?? "") > (a.savedAt ?? "") ? b : a), null);
  let current = speciesOf(newest?.sim.settings.species).id;

  // --- side sheets ---
  const sheets: HTMLElement[] = [];
  let opener: HTMLElement | null = null;
  const closeSheet = (): void => {
    for (const s of sheets) s.hidden = true;
    opener?.focus();
    opener = null;
  };
  const sheet = (title: string, ...kids: Node[]): HTMLElement => {
    const el = h("section", { className: "sheet", hidden: true }, h("header", {}, h("h2", { textContent: title }), button("Close", closeSheet, "plain")), ...kids);
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", title);
    sheets.push(el);
    return el;
  };
  const opens = (label: string, target: HTMLElement, cls = "plain"): HTMLButtonElement => {
    const b = button(
      label,
      () => {
        const wasOpen = !target.hidden;
        closeSheet();
        if (wasOpen) return;
        target.hidden = false;
        opener = b;
        target.querySelector("button")!.focus({ preventScroll: true });
      },
      cls,
    );
    return b;
  };

  const form = newLifeForm(slots, defaultSeed);
  const lifeSheet = sheet("New life", form.el, h("div", { className: "actions" }, button("Done", closeSheet, "main")));
  const savesSheet = sheet("Saved lives", savedLives(slots, hd));
  const friendsSheet = hd.online ? sheet("Play with friends", ...friends(hd.online)) : null;
  const settingsSheet = sheet("Settings", h("div", { className: "rows" }, ...settingsRows(hd.prefs)));

  // --- who you are ---
  const title = h("h1", { className: "title" });
  const blurb = p("", "blurb");
  const kind = p("", "kind");
  const stats = h("dl", { className: "stats" });
  const who = h("div", { className: "who" }, title, blurb, stats, kind);

  // --- the board under the animal ---
  const ruler = h("div", { className: "ruler" });
  ruler.setAttribute("role", "img");
  const stage = h("div", { className: "stage" }, button("‹", () => step(-1), "arrow"), h("div", { className: "tank" }), button("›", () => step(1), "arrow"), ruler);
  stage.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-label", i ? "Next animal" : "Previous animal"));

  // --- go ---
  const goNew = button("Start a new life", () => {
    const c = form.read(current);
    if (c) hd.onNew(c);
  });
  const goOn = newest ? button("Continue", () => hd.onContinue(newest)) : null;
  const change = opens("", lifeSheet, "change");
  const showSummary = (): void => change.replaceChildren(`New life: ${form.summary(current)} `, h("u", { textContent: "Change" }));
  form.onChange(showSummary);
  const how = p(hd.touch ? "Stick to swim, Strike to lunge, Rest in cover." : "Mouse steers, W swims, Space strikes, H for help.", "how");
  const go = h("div", { className: "go" }, h("div", { className: "actions" }, ...(goOn ? [goOn] : []), goNew), ...(newest ? [p(slotLine(newest), "line")] : []), change, how);
  if (!storageAvailable) go.append(p("Progress will not be saved in this browser", "warn"));

  // --- the picker ---
  const cards = ids.map((id) => {
    const s = silhouetteOf(id);
    // wider for bigger animals, but compressed: a ruffe is a twelfth of a wels and must stay readable
    const width = Math.round(28 + 56 * Math.sqrt(maxCmOf(id) / 250));
    const shape = h("i");
    shape.style.cssText = `width:${width}px;aspect-ratio:${s.aspect.toFixed(3)};-webkit-mask-image:url(${s.url});mask-image:url(${s.url})`;
    const b = h("button", { type: "button", className: "card" }, shape, h("span", { textContent: speciesOf(id).label }));
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => pick(id));
    return b;
  });
  const strip = h("div", { className: "strip" }, ...cards);
  strip.setAttribute("role", "radiogroup");
  strip.setAttribute("aria-label", "Animal");

  const top = h(
    "header",
    { className: "topbar" },
    h("div", { className: "brand" }, "Pike", h("span", { textContent: " Simulator" })),
    h("nav", {}, ...(storageAvailable ? [opens("Saved lives", savesSheet)] : []), ...(friendsSheet ? [opens("Friends", friendsSheet)] : []), opens("Settings", settingsSheet)),
  );
  const canvas = h("canvas", { className: "live" });
  canvas.setAttribute("aria-hidden", "true");
  const page = h("div", { className: "start" }, canvas, h("div", { className: "shade" }), top, who, stage, go, strip, ...sheets);

  // --- wiring ---
  let scene: MenuScene | null = null;
  const fitTitle = (): void => {
    title.style.fontSize = "";
    const room = page.clientWidth * (page.clientWidth > 860 ? 0.56 : 1) - 2 * title.getBoundingClientRect().left;
    const wide = title.scrollWidth;
    if (wide > room) title.style.fontSize = `${Math.floor((parseFloat(getComputedStyle(title).fontSize) * room) / wide)}px`;
  };
  const layout = (): void => {
    fitTitle();
    drawRuler(ruler, current);
    const r = stage.querySelector(".tank")!.getBoundingClientRect();
    scene?.setStage({ left: r.left + 8, right: r.right - 8, y: r.top + r.height * 0.56 });
  };
  const pick = (id: string, dir = Math.sign(ids.indexOf(id) - ids.indexOf(current)) || 1): void => {
    current = id;
    const sp = speciesOf(id);
    title.textContent = sp.label;
    title.style.fontStretch = `${titleStretch(id)}%`;
    blurb.textContent = blurbOf(id);
    kind.textContent = [eatsText(id), huntedText(id)].filter(Boolean).join(". ") + ".";
    stats.replaceChildren(
      ...statsOf(id).flatMap(([name, v]) => {
        const bar = h("i");
        bar.style.width = `${Math.round(v * 100)}%`;
        const dd = h("dd", {}, bar);
        dd.setAttribute("aria-label", `${Math.round(v * 100)} of 100`);
        return [h("dt", { textContent: name }), dd];
      }),
    );
    showSummary();
    ruler.dataset.body = sp.locomotion === "walker" ? (id === "mittenCrab" ? "crab" : "crayfish") : "fish";
    drawRuler(ruler, id);
    cards.forEach((c, i) => {
      const on = ids[i] === id;
      c.setAttribute("aria-checked", String(on));
      c.tabIndex = on ? 0 : -1;
      if (on) strip.scrollTo({ left: c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2, behavior: scene ? "smooth" : "auto" });
    });
    // the button you most likely want: carry on as this animal, or begin as one you have no save for
    const goesOn = goOn !== null && speciesOf(newest!.sim.settings.species).id === id;
    goNew.className = goesOn ? "" : "main";
    goNew.toggleAttribute("data-default", !goesOn);
    if (goOn) {
      goOn.className = goesOn ? "main" : "";
      goOn.toggleAttribute("data-default", goesOn);
    }
    fitTitle();
    scene?.setSpecies(skinOf(id), dir);
  };
  function step(dir: number): void {
    pick(ids[(ids.indexOf(current) + dir + ids.length) % ids.length]!, dir);
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.code === "Escape") return closeSheet();
    const t = e.target as HTMLElement | null;
    if (sheets.some((s) => !s.hidden) || t?.matches?.("input, select")) return;
    const dir = e.code === "ArrowRight" ? 1 : e.code === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    step(dir);
    if (t?.classList.contains("card")) cards[ids.indexOf(current)]!.focus({ preventScroll: true });
  };
  addEventListener("keydown", onKey);
  addEventListener("resize", layout);
  let gone = false;
  mount(root, page, () => {
    gone = true;
    removeEventListener("keydown", onKey);
    removeEventListener("resize", layout);
    scene?.dispose();
  });
  pick(current);
  void document.fonts?.ready.then(() => !gone && layout());

  // the page is up first; the picture joins it a moment later (and a browser without WebGL keeps the painted backdrop)
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (gone) return;
      try {
        scene = createMenuScene(canvas, hd.gfx, matchMedia("(prefers-reduced-motion: reduce)").matches, () => page.classList.add("lit"));
        layout();
        scene.setSpecies(skinOf(current), 1);
      } catch (e) {
        console.warn("start screen picture unavailable", e);
      }
    }, 0),
  );
  return { step };
}
