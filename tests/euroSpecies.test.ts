import { describe, expect, it, vi } from "vitest";
import { Simulation } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams, isArcadeOnly, type PreyKind } from "../src/sim/params";
import { isCrawler, predatorOf } from "../src/sim/euroSpecies";
import { packPrey, unpackPrey } from "../src/net/protocol";

vi.setConfig({ testTimeout: 120000 });

const NEW: PreyKind[] = ["eel", "ruffe", "zander", "burbot", "asp", "wels", "nobleCrayfish", "signalCrayfish", "mittenCrab"];
const make = (len = 22, hour = 12) => {
  const sim = new Simulation({ seed: 4, settings: presetSettings("gentle", "permadeath", defaultParams), startHour: hour });
  sim.addPlayer(len);
  sim.arcade = true;
  return sim;
};
const run = (sim: Simulation, s: number) => {
  for (let i = 0; i < s * 60; i++) sim.step(1 / 60);
};

describe("European freshwater species", () => {
  it("are arcade-only and never stocked in the realistic model", () => {
    for (const k of NEW) expect(isArcadeOnly(defaultParams.prey[k])).toBe(true);
    const sim = new Simulation({ seed: 3 });
    expect(sim.prey.some((f) => NEW.includes(f.kind))).toBe(false);
  });
  it("arrive in the arcade lake through restock and survive the wire", () => {
    const sim = make();
    run(sim, 600);
    const seen = new Set(sim.prey.map((f) => f.kind));
    for (const k of NEW) expect(seen.has(k), k).toBe(true);
    const back = unpackPrey(packPrey(sim.prey));
    for (const k of NEW) expect(back.some((f) => f.kind === k), k).toBe(true);
  }, 300_000); // ten minutes of lake life: over a minute alone, more on a busy machine
  it("crayfish and crab walk on the lakebed", () => {
    const sim = make();
    run(sim, 600);
    const crawlers = sim.prey.filter((f) => isCrawler(defaultParams.prey[f.kind]));
    expect(crawlers.length).toBeGreaterThan(0);
    for (const f of crawlers) expect(f.pos.y - sim.world.bottomY(f.pos.x, f.pos.z)).toBeLessThan(0.1);
  }, 300_000);
  it("a wels at night bites a small pike", () => {
    const sim = make(30, 0);
    const pl = sim.player()!;
    expect(predatorOf(defaultParams.prey.wels)?.nightOnly).toBe(true);
    sim.prey.length = 0;
    pl.pos = { x: 0, y: -2, z: 0 };
    sim.prey.push({ id: 9999, kind: "wels", schoolId: 9999, pos: { x: 3, y: -2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, lengthCm: 120, weight: 20000, alive: true, ageDays: 0, alert: 0, fleeTime: 0, burstLeft: 0, wanderPhase: 0, homeDepth: -2, coverTarget: null, forageTarget: null });
    const h0 = pl.health;
    run(sim, 6);
    expect(sim.events.some((e) => e.type === "bitten" || e.type === "scared" || e.type === "death")).toBe(true);
    expect(pl.health < h0 || !pl.alive || sim.chill).toBe(true);
  });
});
