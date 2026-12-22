import { describe, expect, it } from "vitest";
import { COMBO_MAX, COMBO_WINDOW_S, Score, stageOf, STAGES } from "../src/game/score";
import { CHALLENGES, Challenges } from "../src/game/challenges";
import { DANGER, DangerClock } from "../src/game/danger";
import { Simulation } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams } from "../src/sim/params";
import { HUNTER, huntableMaxCm, hunterInput, hunterMinLength } from "../src/sim/hunter";

describe("Score", () => {
  it("multiplies quick catches and resets after the window", () => {
    const s = new Score();
    expect(s.catch(5, 0).mult).toBe(1);
    expect(s.catch(5, 5).mult).toBe(2);
    expect(s.catch(5, 10).mult).toBe(3);
    expect(s.catch(5, 10 + COMBO_WINDOW_S + 1).mult).toBe(1);
  });
  it("caps the multiplier", () => {
    const s = new Score();
    let m = 0;
    for (let i = 0; i < 10; i++) m = s.catch(5, i).mult;
    expect(m).toBe(COMBO_MAX);
  });
  it("pays at least 50 points times the multiplier", () => {
    expect(new Score().catch(0.2, 0).points).toBe(50);
  });
});

describe("stages", () => {
  it("starts at the first stage and progresses to the next", () => {
    expect(stageOf(1.2)).toEqual({ index: 0, progress: 0 });
    expect(stageOf(1.85).progress).toBeCloseTo(0.5);
    expect(stageOf(2.5).index).toBe(1);
    expect(stageOf(22).index).toBe(STAGES.findIndex((s) => s.name === "Fry-hunter")); // the young-pike start
    expect(stageOf(24).progress).toBeCloseTo(0.5);
    expect(stageOf(30).index).toBe(5);
    expect(stageOf(200)).toEqual({ index: STAGES.length - 1, progress: 1 });
  });
});

describe("Challenges", () => {
  it("Chill keeps the survive goal (hunters chase there too), and it fits any size", () => {
    const c = new Challenges({ chill: true });
    const seen = new Set<string>();
    for (let i = 0; i < CHALLENGES.length; i++) {
      seen.add(c.current.id);
      c.index++;
    }
    expect(seen.has("survive")).toBe(true);
    expect(CHALLENGES.find((d) => d.id === "survive")!.minPikeCm).toBeUndefined();
    expect(new Challenges().current.id).toBe(CHALLENGES[0]!.id);
  });

  it("completes the first challenge and moves on", () => {
    const c = new Challenges();
    expect(c.current.id).toBe(CHALLENGES[0]!.id);
    expect(c.push({ type: "catch", kind: "roach", lengthCm: 10, t: 0 })).toBeNull();
    expect(c.push({ type: "catch", kind: "roach", lengthCm: 10, t: 1 })?.id).toBe(CHALLENGES[0]!.id);
    expect(c.current.id).toBe(CHALLENGES[1]!.id);
  });
  it("quick double needs two catches within 10 s", () => {
    const c = new Challenges();
    c.index = CHALLENGES.findIndex((d) => d.id === "quick-double");
    expect(c.push({ type: "catch", kind: "roach", lengthCm: 10, t: 0 })).toBeNull();
    expect(c.push({ type: "catch", kind: "roach", lengthCm: 10, t: 20 })).toBeNull();
    expect(c.push({ type: "catch", kind: "perch", lengthCm: 10, t: 25 })?.id).toBe("quick-double");
  });
});

describe("DangerClock", () => {
  it("fires first at 45 s for a small fish, 90 s for a grown one, and pauses during a hunt", () => {
    const small = new DangerClock(() => 0);
    expect(small.tick(44, false, 5)).toBe(false);
    expect(small.tick(5, true, 5)).toBe(false);
    expect(small.tick(1, false, 5)).toBe(true);
    expect(small.left).toBe(DANGER.GAP_SMALL_MIN_S);
    const big = new DangerClock(() => 1);
    expect(big.tick(89, false, 30)).toBe(false);
    expect(big.tick(1, false, 30)).toBe(true);
    expect(big.left).toBe(DANGER.GAP_GROWN_MAX_S);
  });
  it("hunterWithin brings the next hunter forward, never back", () => {
    const c = new DangerClock(() => 0);
    c.hunterWithin(10);
    expect(c.left).toBe(10); // before the first tick
    c.left = 4;
    c.hunterWithin(10);
    expect(c.left).toBe(4); // a hunter due sooner keeps its time
    c.left = 70;
    c.hunterWithin(10);
    expect(c.left).toBe(10);
  });
});

describe("hunter event", () => {
  const make = () => {
    const sim = new Simulation({ seed: 5, settings: presetSettings("gentle", "permadeath", defaultParams) });
    sim.addPlayer(sim.p.pike.startLengthCm);
    sim.arcade = true;
    return sim;
  };
  it("sends a pike big enough to eat the player, from behind", () => {
    const sim = make();
    const pl = sim.player()!;
    const id = sim.startHunter()!;
    const hk = sim.pikes.find((k) => k.id === id)!;
    expect(hk.lengthCm).toBeGreaterThanOrEqual(hunterMinLength(sim, pl));
    expect(Math.hypot(hk.pos.x - pl.pos.x, hk.pos.z - pl.pos.z)).toBeLessThanOrEqual(HUNTER.spawnBehindM + 0.5);
    expect(sim.events.some((e) => e.type === "hunter-start")).toBe(true);
  });
  it("closes in on a player who sits in open water", () => {
    const sim = make();
    const pl = sim.player()!;
    const id = sim.startHunter()!;
    const hk = sim.pikes.find((k) => k.id === id)!;
    const d0 = Math.hypot(hk.pos.x - pl.pos.x, hk.pos.z - pl.pos.z);
    for (let i = 0; i < 180; i++) sim.step(1 / 60);
    expect(Math.hypot(hk.pos.x - pl.pos.x, hk.pos.z - pl.pos.z)).toBeLessThan(d0 - 2);
  });
  it("ends with an outcome event within its duration", () => {
    const sim = make();
    const pl = sim.player()!;
    sim.startHunter();
    for (let i = 0; i < (HUNTER.durationS + 1) * 60 && sim.hunter; i++) {
      sim.setInput(pl.id, { throttle: 1, yawRate: 0.3, pitchRate: 0, burst: false });
      sim.step(1 / 60);
    }
    expect(sim.hunter).toBeNull();
    expect(sim.events.some((e) => e.type === "hunter-end")).toBe(true);
  });
  it("cruises at paceVsTarget x the player's arcade speed, with the player's agility; the strike stays natural", () => {
    const sim = make();
    const pl = sim.player()!;
    const id = sim.startHunter()!;
    const hk = sim.pikes.find((k) => k.id === id)!;
    const hp = sim.paramsFor(hk).pike;
    const pp = sim.paramsFor(pl).pike;
    expect((hp.maxSustainedBL * hk.lengthCm) / (pp.maxSustainedBL * pl.lengthCm)).toBeCloseTo(HUNTER.paceVsTarget, 6);
    expect(hp.turnRateRadS).toBe(Math.max(sim.p.pike.turnRateRadS, pp.turnRateRadS));
    expect(hp.lungeRangeBL).toBe(sim.p.pike.lungeRangeBL);
    // the hunt over: back to the shared params
    sim.hunter = null;
    expect(sim.paramsFor(hk)).toBe(sim.p);
  });
  it("gains on a player fleeing in a straight line", () => {
    const sim = make();
    const pl = sim.player()!;
    const id = sim.startHunter()!;
    const hk = sim.pikes.find((k) => k.id === id)!;
    const gap = () => Math.hypot(hk.pos.x - pl.pos.x, hk.pos.z - pl.pos.z);
    // warm both up to speed first, then measure the closing over 5 s
    for (let i = 0; i < 120; i++) {
      sim.setInput(pl.id, { throttle: 1, yawRate: 0, pitchRate: 0, burst: false });
      sim.step(1 / 60);
    }
    const d0 = gap();
    for (let i = 0; i < 300 && sim.hunter && pl.alive; i++) {
      sim.setInput(pl.id, { throttle: 1, yawRate: 0, pitchRate: 0, burst: false });
      sim.step(1 / 60);
    }
    expect(gap()).toBeLessThan(d0 - 1);
  });
  it("searching for a hidden player, it stops short of the last seen spot", () => {
    const sim = make();
    const pl = sim.player()!;
    const id = sim.startHunter()!;
    const hk = sim.pikes.find((k) => k.id === id)!;
    const h = sim.hunter!;
    h.lostS = 1;
    h.lastSeen = { x: hk.pos.x + 10, y: hk.pos.y, z: hk.pos.z };
    hk.yaw = 0;
    const inp = hunterInput(sim, hk, h, 0); // dt 0: no hidden-time update; still searching
    void pl;
    expect(inp.throttle).toBe(0.5);
    expect(inp.burst).toBe(false);
  });
});

describe("hunters and big pike", () => {
  const make = (cm: number) => {
    const sim = new Simulation({ seed: 5, settings: presetSettings("gentle", "permadeath", defaultParams) });
    sim.addPlayer(cm);
    sim.arcade = true;
    return sim;
  };
  it("no hunter for a pike nothing in the water could swallow (hunter over HUNTER.maxCm)", () => {
    const max = huntableMaxCm(defaultParams);
    expect(make(max - 1).startHunter()).not.toBeNull();
    expect(make(max + 1).startHunter()).toBeNull();
  });
  it("a pike added for a hunt leaves the lake after it; residents stay", () => {
    const sim = make(60);
    const before = sim.pikes.map((k) => k.id);
    const id = sim.startHunter()!;
    expect(before).not.toContain(id); // no resident that big: one was added
    sim.hunter!.t = 1e9; // the hunt times out
    for (let i = 0; i < (HUNTER.leaveAfterS + 2) * 60; i++) sim.step(1 / 60);
    expect(sim.pikes.some((k) => k.id === id)).toBe(false);
    expect(sim.pikes.filter((k) => before.includes(k.id)).length).toBe(before.length); // residents are never removed
  }, 30000);
  it("goals needing a heron, an otter or a hunter are skipped for pike too big for them", () => {
    const c = new Challenges();
    c.index = CHALLENGES.findIndex((d) => d.id === "dodge-heron");
    c.fit(80);
    expect(c.current.id).not.toBe("dodge-heron");
    for (let i = 0; i < CHALLENGES.length * 2; i++) {
      c.fit(120);
      expect(["dodge-heron", "lose-otter", "survive"]).not.toContain(c.current.id);
      c.index++;
    }
    const small = new Challenges();
    small.index = CHALLENGES.findIndex((d) => d.id === "dodge-heron");
    small.fit(30);
    expect(small.current.id).toBe("dodge-heron");
  });
});
