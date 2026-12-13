import { describe, expect, it } from "vitest";
import { Simulation } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams } from "../src/sim/params";
import { speciesParams } from "../src/species/apply";
import { SPECIES, speciesOf } from "../src/species/profiles";

const mk = (species?: string) => {
  const sim = new Simulation({ seed: 5, settings: { ...presetSettings("gentle", "permadeath", defaultParams), species } });
  sim.arcade = true;
  return sim;
};

describe("species", () => {
  it("pike (and unknown ids) return the shared params untouched", () => {
    expect(speciesParams(defaultParams, undefined)).toBe(defaultParams);
    expect(speciesParams(defaultParams, "pike")).toBe(defaultParams);
    expect(speciesOf("nope").id).toBe("pike");
  });

  it("a perch body is smaller-mouthed, slower and turns tighter, without touching the shared params", () => {
    const before = JSON.stringify(defaultParams);
    const p = speciesParams(defaultParams, "perch");
    expect(p.pike.maxPreyLengthFracOfBL).toBeLessThan(defaultParams.pike.maxPreyLengthFracOfBL);
    expect(p.pike.maxLengthCm.female).toBe(defaultParams.prey.perch.maxLengthCm);
    expect(p.pike.cruiseBL).toBeLessThan(defaultParams.pike.cruiseBL);
    expect(p.pike.turnRateRadS).toBeGreaterThan(defaultParams.pike.turnRateRadS);
    expect(JSON.stringify(defaultParams)).toBe(before);
  });

  it("the sim gives the player the species body but rivals the pike body", () => {
    const sim = mk("perch");
    const pl = sim.addPlayer(10);
    const rival = sim.addPike(60);
    expect(sim.paramsFor(pl).pike.maxPreyLengthFracOfBL).toBe(SPECIES.perch!.maxPreyFrac);
    expect(sim.paramsFor(rival)).toBe(sim.p);
  });
});

import { eatsPike, eatsPrey } from "../src/species/diet";
import { walkOnBottom, isWalker } from "../src/species/walk";
import { startLengthCm } from "../src/sim/nursery";
import { lungeTargets } from "../src/sim/lunge";

describe("species diet, start and walking", () => {
  it("pike eat anything; a roach past the nursery eats only fry; a perch eats its diet and no pike", () => {
    expect(eatsPrey(undefined, "bream", 40, 60)).toBe(true);
    expect(eatsPike(undefined)).toBe(true);
    expect(eatsPrey("roach", "perch", 8, 30)).toBe(false);
    expect(eatsPrey("roach", "perch", 3, 30)).toBe(true); // fry
    expect(eatsPrey("roach", "perch", 8, 10)).toBe(true); // nursery
    expect(eatsPrey("perch", "roach", 10, 30)).toBe(true);
    expect(eatsPrey("perch", "tench", 10, 30)).toBe(false);
    expect(eatsPike("perch")).toBe(false);
  });

  it("a later start stage is capped below the species' adult length", () => {
    expect(startLengthCm({ startCm: 74 }, defaultParams)).toBe(74);
    expect(startLengthCm({ startCm: 74, species: "roach" }, defaultParams)).toBeCloseTo(defaultParams.prey.roach.maxLengthCm * 0.85);
    expect(startLengthCm({ startEgg: true, species: "roach" }, defaultParams)).toBe(1.2);
  });

  it("a perch player's lunge never targets a pike", () => {
    const sim = mk("perch");
    const pl = sim.addPlayer(30);
    const small = sim.addPike(8);
    small.pos = { x: pl.pos.x + 0.3, y: pl.pos.y, z: pl.pos.z };
    expect(lungeTargets(sim, pl).some((t) => t.kind === "pike")).toBe(false);
  });

  it("a walker stays level on the bottom", () => {
    SPECIES.testWalker = { ...SPECIES.perch!, id: "testWalker", locomotion: "walker" };
    try {
      expect(isWalker("testWalker")).toBe(true);
      expect(isWalker("perch")).toBe(false);
      const sim = mk("testWalker");
      const pl = sim.addPlayer(10);
      pl.pitch = 0.5;
      walkOnBottom(pl, sim.world);
      expect(pl.pitch).toBe(0);
      expect(pl.pos.y).toBeCloseTo(sim.world.bottomY(pl.pos.x, pl.pos.z) + 0.015);
    } finally {
      delete SPECIES.testWalker;
    }
  });
});
