import { describe, expect, it } from "vitest";
import { ANATOMY } from "../src/render/fishModel";
import { SPECIES } from "../src/species/profiles";
import { startChoice } from "../src/ui/newLife";
import { blurbOf, eatsText, huntedText, maxCmOf, rulerSteps, statsOf, titleStretch } from "../src/ui/speciesFacts";
import page from "../src/ui/startMenu.ts?raw";
import dialogs from "../src/ui/screens.ts?raw";
import form from "../src/ui/newLife.ts?raw";
import html from "../index.html?raw";

const ids = Object.keys(SPECIES);

describe("start screen species facts", () => {
  it("every playable species has a line of its own, a size and four stats in 0..1", () => {
    expect(new Set(ids.map(blurbOf)).size).toBe(ids.length);
    for (const id of ids) {
      expect(blurbOf(id).length, id).toBeGreaterThan(10);
      expect(maxCmOf(id), id).toBeGreaterThan(5);
      expect(statsOf(id)).toHaveLength(4);
      for (const [name, v] of statsOf(id)) {
        expect(v, `${id} ${name}`).toBeGreaterThan(0);
        expect(v, `${id} ${name}`).toBeLessThanOrEqual(1);
      }
    }
  });
  it("the claims in the text hold: the asp is fastest, the zander sees farthest, the wels is the giant", () => {
    const best = (k: number) => ids.filter((id) => statsOf(id)[k]![1] === 1);
    expect(best(0)).toEqual(["asp"]);
    expect(best(3)).toEqual(["zander"]);
    expect(ids.reduce((a, b) => (maxCmOf(b) > maxCmOf(a) ? b : a))).toBe("wels");
  });
  it("diet and danger come from the profile", () => {
    expect(eatsText("roach")).toBe("Eats fry and insects");
    expect(eatsText("perch")).toBe("Eats roach, rudd and perch");
    expect(eatsText("wels")).toBe("Eats any fish it can swallow");
    expect(eatsText("mittenCrab")).toBe("Eats small fish, crayfish and crabs");
    expect(huntedText("roach")).toBe("Hunted by pike");
    expect(huntedText("wels")).toBe("");
  });
  it("title letters follow the body: eel widest, bream narrowest, all inside the font's range", () => {
    const w = Object.fromEntries(ids.map((id) => [id, titleStretch(id)]));
    for (const id of ids) {
      expect(w[id], id).toBeGreaterThanOrEqual(50);
      expect(w[id], id).toBeLessThanOrEqual(150);
    }
    const fish = ids.filter((id) => id in ANATOMY);
    expect(Math.max(...fish.map((id) => w[id]!))).toBe(w.eel);
    expect(Math.min(...fish.map((id) => w[id]!))).toBe(w.bream);
  });
  it("ruler marks are round numbers, three to eight labels per species", () => {
    for (const id of ids) {
      const { major, minor } = rulerSteps(maxCmOf(id));
      expect(major / minor).toBeCloseTo(5);
      expect(maxCmOf(id) / major, id).toBeGreaterThanOrEqual(3);
      expect(maxCmOf(id) / major, id).toBeLessThanOrEqual(8);
    }
  });
  it("Start as: a larva or a length", () => {
    expect(startChoice("egg")).toEqual({ startEgg: true });
    expect(startChoice("40")).toEqual({ startEgg: false, startCm: 40 });
  });
});

describe("menu styles", () => {
  it("do not reuse class names the HUD already styles", () => {
    const hud = new Set([...html.slice(html.indexOf("<style>"), html.indexOf("</style>")).matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!));
    const menu = [...(page + dialogs + form).matchAll(/className: "([^"]+)"/g)].flatMap((m) => m[1]!.split(" "));
    expect(menu.length).toBeGreaterThan(10);
    expect(menu.filter((n) => hud.has(n))).toEqual([]);
  });
});

describe("start screen stages", () => {
  it("every species has the larva first, then larger starts, each with a story of its own", async () => {
    const { stagesFor } = await import("../src/ui/stageFacts");
    for (const id of ids) {
      const all = stagesFor(id);
      expect(all[0]!.value, id).toBe("egg");
      expect(all[0]!.cm, id).toBeCloseTo(1.2);
      expect(all.length, id).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < all.length; i++) {
        expect(all[i]!.cm, id).toBeGreaterThan(all[i - 1]!.cm);
        expect(all[i]!.hard, id).toBeLessThan(all[i - 1]!.hard);
      }
      for (const s of all) {
        expect(s.share, id).toBeGreaterThan(0);
        expect(s.share, id).toBeLessThanOrEqual(1);
        expect(s.note.length + s.eats.length + s.danger.length, id).toBeGreaterThan(30);
      }
    }
  });
  it("the pike has all six starts; a roach folds its big ones into one full-grown start", async () => {
    const { stagesFor, stageFor } = await import("../src/ui/stageFacts");
    expect(stagesFor("pike").map((s) => s.name)).toEqual(["Larva", "Young", "Jack", "Hunter", "Predator", "Giant"]);
    expect(stagesFor("pike")[1]!.danger).toBe("Pike over 35 cm can swallow you.");
    const roach = stagesFor("roach");
    expect(roach.at(-1)!.name).toBe("Full grown");
    expect(roach.at(-1)!.cm).toBeCloseTo(35 * 0.85);
    // a stage the roach folded away means its largest start
    expect(stageFor("roach", "74").value).toBe(roach.at(-1)!.value);
    expect(stagesFor("wels")[2]!.danger).toBe("Nothing in the water hunts you.");
  });
});
