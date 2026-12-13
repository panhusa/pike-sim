import { describe, expect, it, vi } from "vitest";
import { Simulation } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams, type PreyKind } from "../src/sim/params";
import type { PreyState } from "../src/sim/prey";
import { crayfishDay, EGG_WINDOW_DAYS, nobleStockFactor, PLAGUE_CONTACT_S, signalDensity } from "../src/sim/crayfish";

vi.setConfig({ testTimeout: 60000 });

const make = (len = 22, species?: "nobleCrayfish") => {
  const settings = { ...presetSettings("gentle", "permadeath", defaultParams), ...(species ? { species } : {}) };
  const sim = new Simulation({ seed: 7, settings, startHour: 12 });
  sim.addPlayer(len);
  sim.arcade = true;
  return sim;
};
let nextId = 50000;
const put = (sim: Simulation, kind: PreyKind, x: number, z: number): PreyState => {
  const f: PreyState = { id: nextId++, kind, schoolId: nextId, pos: { x, y: sim.world.bottomY(x, z) + 0.02, z }, vel: { x: 0, y: 0, z: 0 }, lengthCm: 10, weight: 20, alive: true, ageDays: 0, alert: 0, fleeTime: 0, burstLeft: 0, wanderPhase: 0, homeDepth: -2, coverTarget: null, forageTarget: null };
  sim.prey.push(f);
  return f;
};
const signals = (sim: Simulation, n: number) => {
  for (let i = 0; i < n; i++) put(sim, "signalCrayfish", 20 + i * 0.5, 20);
};
const cohort = (sim: Simulation, count: number, lineage = true) => {
  const c = { id: 900, parentIds: [1, 2], lineage, bornDay: sim.dayIndex(), count, meanLengthCm: 1 };
  sim.cohorts.push(c);
  return c;
};

describe("signal crayfish", () => {
  it("eat fresh pike eggs: a cohort shrinks faster with many signal crayfish", () => {
    const none = make();
    none.prey = none.prey.filter((f) => f.kind !== "signalCrayfish");
    const c0 = cohort(none, 10000);
    crayfishDay(none);
    expect(c0.count).toBe(10000);

    const sim = make();
    sim.prey = sim.prey.filter((f) => f.kind !== "signalCrayfish");
    signals(sim, 40);
    expect(signalDensity(sim)).toBeGreaterThan(0.5);
    const c = cohort(sim, 10000);
    crayfishDay(sim);
    expect(c.count).toBeLessThan(10000);
    expect(c.count).toBeGreaterThan(8000); // a daily nibble, not a wipe-out
    expect(sim.events.some((e) => e.type === "eggs-eaten" && e.cohortId === c.id)).toBe(true);
  });
  it("leave cohorts past the egg window alone", () => {
    const sim = make();
    signals(sim, 40);
    const c = cohort(sim, 1000);
    c.bornDay -= EGG_WINDOW_DAYS;
    crayfishDay(sim);
    expect(c.count).toBe(1000);
  });
  it("spread plague to nearby noble crayfish and shrink their stock", () => {
    const sim = make();
    sim.prey = sim.prey.filter((f) => f.kind !== "signalCrayfish" && f.kind !== "nobleCrayfish");
    signals(sim, 3);
    const near = Array.from({ length: 20 }, (_, i) => put(sim, "nobleCrayfish", 21 + (i % 4) * 0.3, 21));
    const far = Array.from({ length: 20 }, (_, i) => put(sim, "nobleCrayfish", -30 + (i % 4) * 0.3, -30));
    crayfishDay(sim);
    expect(near.filter((f) => !f.alive).length).toBeGreaterThan(10);
    expect(far.every((f) => f.alive)).toBe(true);
    expect(nobleStockFactor(0)).toBe(1);
    expect(nobleStockFactor(1)).toBeLessThan(0.5);
  });
  it("pinch a human pike still at the egg stage on the bottom", () => {
    const sim = make(1.5);
    sim.prey.length = 0;
    const pl = sim.player()!;
    pl.pos = { x: 5, y: sim.world.bottomY(5, 5) + 0.1, z: 5 };
    put(sim, "signalCrayfish", 5.6, 5);
    const h0 = pl.health;
    for (let i = 0; i < 60 * 10; i++) {
      pl.pos = { x: 5, y: sim.world.bottomY(5, 5) + 0.1, z: 5 };
      sim.step(1 / 60);
    }
    expect(pl.health < h0 || !pl.alive).toBe(true);
  });
  it("give a noble crayfish player the plague on contact", () => {
    const sim = make(12, "nobleCrayfish");
    sim.prey.length = 0;
    const pl = sim.player()!;
    const s = put(sim, "signalCrayfish", 0, 0);
    const h0 = pl.health;
    for (let i = 0; i < 60 * (PLAGUE_CONTACT_S + 1); i++) {
      s.pos = { ...pl.pos };
      s.strikeCd = 99;
      sim.step(1 / 60);
    }
    expect(sim.events.some((e) => e.type === "bitten" && e.cause === "plague") || pl.health < h0).toBe(true);
  });
});
