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
