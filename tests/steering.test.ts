import { describe, expect, it } from "vitest";
import { Steering } from "../src/ui/steering";
import type { PikeState } from "../src/sim/pike";

const pike = (o: Partial<PikeState> = {}): PikeState => ({ yaw: 0, pitch: 0, lockId: null, ...o }) as PikeState;
const base = { kbThrottle: 0, burst: false, touch: null, controlMode: "tilt" as const, clearance: null };

describe("Steering", () => {
  it("turns toward a mouse-set heading, capped by the lead limit", () => {
    const s = new Steering();
    s.reset(pike());
    s.mouseMove(10000, 0, pike());
    const out = s.input(pike(), base);
    expect(s.wantYaw).toBeCloseTo(0.8); // MAX_LEAD
    expect(out.yawRate).toBe(1);
  });
  it("mouse down dives and invert flips it", () => {
    const s = new Steering();
    s.mouseMove(0, 100, pike());
    expect(s.wantPitch).toBeLessThan(0);
    const inv = new Steering();
    inv.invertMouse = true;
    inv.mouseMove(0, 100, pike());
    expect(inv.wantPitch).toBeGreaterThan(0);
  });
  it("flattens a dive near the lakebed", () => {
    const s = new Steering();
    s.wantPitch = -0.9;
    const out = s.input(pike(), { ...base, clearance: 0.1 });
    expect(s.wantPitch).toBe(-0);
    expect(out.pitchRate).toBeCloseTo(0);
  });
  it("a held pitch key rises and levels out again on release", () => {
    const s = new Steering();
    const keys = { kbTurn: 0, kbPitch: 1, padTurn: 0, padPitch: 0, padStandard: false };
    for (let i = 0; i < 120; i++) s.keysAndPad(pike(), 1 / 60, keys);
    expect(s.wantPitch).toBeCloseTo(0.75);
    for (let i = 0; i < 120; i++) s.keysAndPad(pike(), 1 / 60, { ...keys, kbPitch: 0 });
    expect(s.wantPitch).toBe(0);
  });
  it("touch steering passes the stick through and takes the larger throttle", () => {
    const s = new Steering();
    const touch = { yawRate: 0.5, pitchRate: 0.2, throttle: 0.7, burst: false, rest: false, level: false } as never;
    const out = s.input(pike(), { ...base, kbThrottle: 0.25, touch });
    expect(out).toEqual({ throttle: 0.7, yawRate: 0.5, pitchRate: 0.2, burst: false });
  });
});
