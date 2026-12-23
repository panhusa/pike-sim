import { describe, expect, it } from "vitest";
import { AdaptiveResolution, MAX_STEPS_PER_FRAME, stepPlan } from "../src/ui/frameBudget";

describe("stepPlan", () => {
  it("runs one 60 Hz step per frame at 60 fps", () => {
    const { steps, dt } = stepPlan(1 / 60, 1);
    expect(steps).toBe(1);
    expect(dt).toBeCloseTo(1 / 60);
  });
  it("caps steps on a slow frame and stretches dt instead (no lag spiral)", () => {
    const { steps, dt } = stepPlan(0.1, 1);
    expect(steps).toBe(MAX_STEPS_PER_FRAME);
    expect(MAX_STEPS_PER_FRAME).toBe(2);
    expect(steps * dt).toBeCloseTo(0.1); // game time still keeps pace with wall time
  });
  it("keeps the debug time-scale path at 4 steps", () => {
    expect(stepPlan(1 / 60, 8).steps).toBe(4);
  });
});

describe("AdaptiveResolution", () => {
  const run = (a: AdaptiveResolution, dt: number, seconds: number): (number | null)[] => {
    const out: (number | null)[] = [];
    for (let t = 0; t < seconds; t += dt) out.push(a.frame(dt));
    return out;
  };
  it("leaves resolution alone at 60 fps", () => {
    const a = new AdaptiveResolution(2);
    expect(run(a, 1 / 60, 10).every((r) => r === null)).toBe(true);
    expect(a.ratio).toBe(2);
  });
  it("steps down while slow, never below the floor", () => {
    const a = new AdaptiveResolution(2);
    // a frame costs what its pixels cost
    for (let t = 0; t < 60; t += 0.05 * a.ratio * a.ratio + 0.03) a.frame(0.05 * a.ratio * a.ratio + 0.03);
    expect(a.ratio).toBe(0.5);
  });
  it("goes to about the right resolution in one jump, not in many small ones", () => {
    const a = new AdaptiveResolution(1);
    const changes = run(a, 1 / 25, 2.1).filter((r) => r !== null);
    expect(changes).toHaveLength(1);
    expect(a.ratio).toBeLessThan(0.75);
    expect(a.ratio).toBeGreaterThan(0.6);
  });
  it("gives the pixels back when fewer of them did not make it faster", () => {
    const a = new AdaptiveResolution(1);
    const changes = run(a, 1 / 25, 20).filter((r) => r !== null); // 25 fps whatever the resolution
    expect(changes).toHaveLength(2);
    expect(a.ratio).toBe(1);
  });
  it("stops at the floor it was given", () => {
    const a = new AdaptiveResolution(1, 0.8);
    a.frame(1), a.frame(1), a.frame(0.1);
    expect(a.ratio).toBe(0.8);
  });
  it("does not bother with a change too small to matter", () => {
    const a = new AdaptiveResolution(0.53);
    expect(run(a, 1 / 30, 20).every((r) => r === null)).toBe(true);
  });
  it("does not count the stall of its own change", () => {
    const a = new AdaptiveResolution(1);
    run(a, 1 / 25, 2.1);
    const at = a.ratio;
    a.frame(0.1);
    a.frame(0.1);
    run(a, 1 / 60, 6);
    expect(a.ratio).toBe(at);
  });
  it("ignores a single long frame inside a fast window", () => {
    const a = new AdaptiveResolution(2);
    a.frame(0.1);
    run(a, 1 / 60, 4);
    expect(a.ratio).toBe(2);
  });
});
