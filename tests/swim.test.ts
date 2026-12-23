import { describe, expect, it } from "vitest";
import { SwimPose, bodyPlan, type SwimInput } from "../src/render/swim";

const DT = 1 / 60;
/** Runs a pose for `s` seconds and returns what it looked like on every frame. */
function run(p: SwimPose, s: number, at: (t: number) => Partial<SwimInput> = () => ({}), L = 0.15): { phase: number; amp: number; bend: number; heading: number; pitch: number; roll: number; raise: number; spread: number; gape: number; coil: number }[] {
  const out = [];
  for (let i = 0; i < Math.round(s / DT); i++) {
    p.step({ speed: 0, yaw: 0, pitch: 0, lengthM: L, dt: DT, ...at(i * DT) });
    out.push({ phase: p.phase, amp: p.amp, bend: p.bend, heading: p.heading, pitch: p.pitch, roll: p.roll, raise: p.raise, spread: p.spread, gape: p.gape, coil: p.coil });
  }
  return out;
}
const hz = (f: { phase: number }[]): number => (f[f.length - 1]!.phase - f[0]!.phase) / (2 * Math.PI) / ((f.length - 1) * DT);
const roach = (id = 1): SwimPose => new SwimPose(id, bodyPlan("roach"));
const pike = (id = 1): SwimPose => new SwimPose(id, bodyPlan("pike"));

describe("how a fish moves", () => {
  it("beats its tail faster the faster it swims, and small fish faster than big ones", () => {
    const beat = (lengths: number, L: number): number => hz(run(pike(), 4, () => ({ speed: lengths * L }), L).slice(60));
    expect(beat(3, 0.4)).toBeGreaterThan(beat(1, 0.4) * 1.5);
    expect(beat(2, 0.08)).toBeGreaterThan(beat(2, 1) * 1.3);
    expect(beat(0, 0.4)).toBeLessThan(1.2);
    expect(beat(12, 0.01)).toBeLessThan(10); // more could not be seen at 60 pictures a second
  });
  it("never jumps to another point of the beat when its speed changes", () => {
    const f = run(pike(), 6, (t) => ({ speed: t % 1 < 0.5 ? 0.1 : 2.4 }), 0.4);
    for (let i = 1; i < f.length; i++) {
      const step = f[i]!.phase - f[i - 1]!.phase;
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(2 * Math.PI * 10 * DT);
    }
  });
  it("curves into a turn, to the side it turns to, and straightens again", () => {
    const f = run(pike(), 3, (t) => ({ speed: 0.6, yaw: Math.min(t, 1) * 1.5 }), 0.4);
    expect(f[45]!.bend).toBeGreaterThan(0.25); // yaw grows towards the fish's own +z
    expect(Math.abs(f[f.length - 1]!.bend)).toBeLessThan(0.04);
    expect(run(pike(), 0.75, (t) => ({ speed: 0.6, yaw: -t * 1.5 }), 0.4)[44]!.bend).toBeLessThan(-0.25);
  });
  it("whips round in a C when it is startled: a strong bend at once, the new heading soon after", () => {
    const p = roach();
    run(p, 1, () => ({ speed: 0.15 }));
    const f = run(p, 0.6, () => ({ speed: 0.9, yaw: 2.6 }));
    expect(Math.max(...f.slice(0, 10).map((x) => Math.abs(x.bend)))).toBeGreaterThan(0.9);
    expect(f[1]!.heading).toBeLessThan(1); // it turns, it does not flip over in one picture
    expect(Math.abs(f[18]!.heading - 2.6)).toBeLessThan(0.3);
  });
  it("turns the short way round", () => {
    const p = roach();
    run(p, 1, () => ({ speed: 0.3, yaw: 3 }));
    const f = run(p, 0.5, () => ({ speed: 0.3, yaw: -3 }));
    expect(f.every((x) => Math.cos(x.heading) < -0.9)).toBe(true);
  });
  it("keeps its heading when it stops, and does not stand on its head when it drifts up or down", () => {
    const p = roach();
    run(p, 1, () => ({ speed: 0.3, yaw: 1.2 }));
    const f = run(p, 1, () => ({ speed: 0.002, yaw: 0, pitch: 1.5 }));
    expect(f[59]!.heading).toBeCloseTo(1.2, 1);
    expect(Math.abs(f[59]!.pitch)).toBeLessThan(0.2);
  });
  it("small school fish swim in bursts and glide between them; a pike beats steadily", () => {
    const amps = run(roach(), 8, () => ({ speed: 0.15 })).slice(60).map((x) => x.amp);
    expect(Math.max(...amps)).toBeGreaterThan(0.6);
    expect(Math.min(...amps)).toBeLessThan(0.2);
    const steady = run(pike(), 8, () => ({ speed: 0.4 }), 0.4).slice(60).map((x) => x.amp);
    expect(Math.max(...steady) - Math.min(...steady)).toBeLessThan(0.1);
  });
  it("spreads its fins and sculls when it hangs still, folds them when it sprints", () => {
    const still = run(roach(), 2, () => ({ speed: 0 })).at(-1)!, sprint = run(roach(), 2, () => ({ speed: 1 })).at(-1)!;
    expect(still.raise).toBeGreaterThan(0.7);
    expect(still.spread).toBeGreaterThan(0.6);
    expect(sprint.raise).toBeLessThan(0.35);
    expect(sprint.spread).toBeLessThan(0.15);
    // and flares them to brake
    const p = roach();
    run(p, 1, () => ({ speed: 0.9 }));
    expect(Math.max(...run(p, 0.4, (t) => ({ speed: Math.max(0.1, 0.9 - t * 4) })).map((x) => x.spread))).toBeGreaterThan(0.6);
  });
  it("a perch puts its spines up when it is alarmed", () => {
    const at = (alarm: number): number => run(new SwimPose(3, bodyPlan("perch")), 1.5, () => ({ speed: 0.5, alarm })).at(-1)!.raise;
    expect(at(1)).toBeGreaterThan(at(0) + 0.3);
  });
  it("a pike coils before the strike, opens its jaws on the way and shuts them after", () => {
    const p = pike();
    expect(run(p, 1, () => ({ speed: 0.05, aim: 1 }), 0.6).at(-1)!.coil).toBeGreaterThan(0.6);
    const lunge = run(p, 0.35, () => ({ speed: 4, lunge: true }), 0.6);
    expect(Math.max(...lunge.map((x) => x.gape))).toBeGreaterThan(0.85);
    expect(Math.abs(lunge.at(-1)!.coil)).toBeLessThan(0.1);
    expect(run(p, 0.6, () => ({ speed: 1 }), 0.6).at(-1)!.gape).toBeLessThan(0.08);
  });
  it("silver fish turn on their side for a moment now and then, but not in flight; a pike never does", () => {
    const most = (p: SwimPose, input: Partial<SwimInput>): number => Math.max(...run(p, 40, () => ({ speed: 0.15, ...input })).map((x) => Math.abs(x.roll)));
    expect(most(roach(), {})).toBeGreaterThan(0.7);
    expect(most(roach(), { alarm: 1 })).toBeLessThan(0.3);
    expect(most(pike(), {})).toBeLessThan(0.3);
  });
  it("survives a jump in time or place without wild values", () => {
    const p = roach();
    run(p, 1, () => ({ speed: 0.3 }));
    p.step({ speed: 40, yaw: 3, pitch: 1, lengthM: 0.15, dt: 5 });
    p.step({ speed: 0, yaw: -3, pitch: -1, lengthM: 0.15, dt: 0 });
    for (const v of [p.phase, p.amp, p.bend, p.heading, p.pitch, p.roll, p.raise, p.spread, p.gape, p.coil]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(p.bend)).toBeLessThan(2.2);
  });
  it("no two fish of a school keep time with each other", () => {
    const starts = Array.from({ length: 12 }, (_, i) => roach(i).phase % (2 * Math.PI));
    expect(new Set(starts.map((x) => x.toFixed(1))).size).toBeGreaterThan(8);
  });
});
