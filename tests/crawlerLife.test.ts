import { describe, expect, it, vi } from "vitest";
import { packPrey, unpackPrey } from "../src/net/protocol";
import { menaceDistance } from "../src/sim/hunter";
import { lungeCandidate, lungeTargets } from "../src/sim/lunge";
import { angleDiff } from "../src/sim/math";
import { defaultParams, type PreyKind } from "../src/sim/params";
import type { PreyState } from "../src/sim/prey";
import { parseSave, toSaveFile } from "../src/sim/save";
import { presetSettings } from "../src/sim/settings";
import { Simulation } from "../src/sim/simulation";

vi.setConfig({ testTimeout: 30_000 }); // minutes of lake life: a second here, more on a busy machine
const NOON = 12, MIDNIGHT = 0;
let nextId = 90000;

/** A quiet game lake at an hour of the day: the player far off, no other fish unless a test adds them. */
function lake(hour: number, opt: { species?: string; len?: number; map?: "lake" | "river" } = {}): Simulation {
  const sim = new Simulation({ seed: 4, startHour: hour, settings: { ...presetSettings("gentle", "permadeath", defaultParams), rivalCount: 0, ...(opt.species ? { species: opt.species } : {}), ...(opt.map ? { map: opt.map } : {}) } });
  sim.addPlayer(opt.len ?? 22);
  sim.arcade = true;
  sim.prey.length = 0;
  return sim;
}
const coverDist = (sim: Simulation, x: number, z: number): number =>
  Math.min(...sim.world.reeds.map((r) => Math.hypot(r.x - x, r.z - z) - r.radius), ...sim.world.weeds.map((w) => Math.hypot(w.x - x, w.z - z) - w.radius), ...sim.world.logs.map((l) => Math.hypot(l.x - x, l.z - z) - 0.3));
/** Open bed, 1-4 m deep, with the nearest hiding place lo..hi metres away and the player at least 15 m off. */
function openSpot(sim: Simulation, lo = 2, hi = 4): { x: number; z: number } {
  const pl = sim.player()!.pos;
  for (let r = 0; r < sim.world.size / 2; r += 0.5)
    for (let a = 0; a < 6.28; a += 0.3) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!sim.world.inWater(x, z)) continue;
      const d = sim.world.depthAt(x, z), c = coverDist(sim, x, z);
      if (d > 1 && d < 4 && c > lo && c < hi && Math.hypot(x - pl.x, z - pl.z) > 15) return { x, z };
    }
  throw new Error("no open spot");
}
function put(sim: Simulation, kind: PreyKind, x: number, z: number, lengthCm: number, up = 0.02): PreyState {
  const f: PreyState = { id: nextId++, kind, schoolId: nextId, pos: { x, y: sim.world.bottomY(x, z) + up, z }, vel: { x: 0, y: 0, z: 0 }, lengthCm, weight: 20, alive: true, ageDays: 0, alert: 0, fleeTime: 0, burstLeft: 0, wanderPhase: 1, homeDepth: -2, coverTarget: null, forageTarget: null };
  sim.prey.push(f);
  return f;
}
/** Steps for `s` seconds, only the given animals in the water; `each` sees every step. */
function run(sim: Simulation, s: number, keep: PreyState[], each?: (t: number) => void): void {
  for (let i = 0; i < s * 30; i++) {
    sim.prey = sim.prey.filter((f) => keep.includes(f));
    sim.step(1 / 30);
    each?.(i / 30);
  }
}
const facing = (f: PreyState): number => f.crawl?.facing ?? Math.atan2(f.vel.z, f.vel.x);
const speed = (f: PreyState): number => Math.hypot(f.vel.x, f.vel.z);
const above = (sim: Simulation, f: PreyState): number => f.pos.y - sim.world.bottomY(f.pos.x, f.pos.z) - (f.lengthCm / 100) * 0.15;
/** Cosine between where it moves and where it looks: 1 forwards, 0 sideways, -1 backwards. */
const heading = (f: PreyState): number => Math.cos(angleDiff(Math.atan2(f.vel.z, f.vel.x), facing(f)));

describe("crayfish and crabs in the lake: the day", () => {
  for (const kind of ["nobleCrayfish", "mittenCrab"] as PreyKind[]) {
    it(`${kind} walks to cover by day and stays there`, () => {
      const sim = lake(NOON);
      const s = openSpot(sim);
      const f = put(sim, kind, s.x, s.z, 9);
      run(sim, 150, [f]);
      expect(coverDist(sim, f.pos.x, f.pos.z)).toBeLessThan(0.3);
      const at = { ...f.pos };
      run(sim, 15, [f]);
      expect(Math.hypot(f.pos.x - at.x, f.pos.z - at.z)).toBeLessThan(0.1);
    });
    it(`${kind} forages at night, and really stops on the way`, () => {
      const sim = lake(MIDNIGHT);
      const s = openSpot(sim);
      const f = put(sim, kind, s.x, s.z, 9);
      let walked = 0, still = 0, longest = 0, fed = 0;
      let last = { ...f.pos };
      run(sim, 90, [f], () => {
        const d = Math.hypot(f.pos.x - last.x, f.pos.z - last.z);
        last = { ...f.pos };
        walked += d;
        still = d < 0.0003 ? still + 1 / 30 : 0;
        longest = Math.max(longest, still);
        if (f.crawl?.mode === "feed") fed++;
      });
      expect(walked).toBeGreaterThan(0.8);
      expect(longest).toBeGreaterThan(1);
      expect(fed).toBeGreaterThan(0);
    });
  }
  for (const [what, gap, seen] of [["threatened", 0.75, "threat"], ["chased", 0.4, "flee"]] as const)
    it(`${what} in its hiding place by day, it goes back into cover once the danger is gone`, () => {
      const sim = lake(NOON);
      const s = openSpot(sim, 0.4, 0.8);
      const f = put(sim, "nobleCrayfish", s.x, s.z, 9);
      run(sim, 60, [f]);
      expect(f.crawl!.mode).toBe("hide");
      const modes = new Set<string>();
      const e = put(sim, "perch", f.pos.x + gap, f.pos.z, 38, 0.15);
      const at = { ...e.pos };
      for (let i = 0; i < 20 && !modes.has(seen); i++) run(sim, 0.2, [f, e], () => (modes.add(f.crawl!.mode), (e.pos = { ...at })));
      expect([...modes]).toContain(seen);
      run(sim, 70, [f]); // still daylight
      expect(f.crawl!.mode).toBe("hide");
      expect(coverDist(sim, f.pos.x, f.pos.z)).toBeLessThan(0.3);
    });
  it("holds on to the riverbed: resting, the current does not carry it off", () => {
    const sim = lake(NOON, { map: "river" });
    const w = sim.world.weeds.find((q) => sim.world.inWater(q.x, q.z) && Math.hypot(sim.world.currentAt(q.x, sim.world.bottomY(q.x, q.z), q.z).x, 0) > 0.05)!;
    const f = put(sim, "nobleCrayfish", w.x, w.z, 9);
    run(sim, 40, [f]);
    const at = { ...f.pos };
    run(sim, 20, [f]);
    expect(Math.hypot(f.pos.x - at.x, f.pos.z - at.z)).toBeLessThan(0.1);
  });
});

/** Puts an enemy `gap` m from the crawler and keeps it there relative to where the crawler started. */
function scareWith(sim: Simulation, f: PreyState, kind: PreyKind | "pike", lengthCm: number, gap = 0.45): PreyState[] {
  if (kind === "pike") {
    const pk = sim.addPike(lengthCm, { x: f.pos.x + gap, y: f.pos.y + 0.15, z: f.pos.z }, "female");
    pk.stomachG = 1e9;
    return [f];
  }
  const e = put(sim, kind, f.pos.x + gap, f.pos.z, lengthCm, 0.15);
  e.strikeCd = 1e9; // it only looms: a crawler caught at once would prove nothing
  return [f, e];
}

describe("crayfish and crabs in the lake: danger", () => {
  it("a crayfish shoots off tail first, clear of the bed, and settles again", () => {
    const sim = lake(MIDNIGHT);
    const s = openSpot(sim);
    const f = put(sim, "nobleCrayfish", s.x, s.z, 12);
    const keep = scareWith(sim, f, "pike", 60);
    let backwards = 0, forwards = 0, high = 0;
    const x0 = f.pos.x;
    run(sim, 6, keep, () => {
      if (speed(f) > 0.3) heading(f) < -0.7 ? backwards++ : forwards++;
      high = Math.max(high, above(sim, f));
    });
    expect(backwards).toBeGreaterThan(5);
    expect(forwards).toBe(0);
    expect(high).toBeGreaterThan(0.04);
    expect(high).toBeLessThan(0.6);
    expect(x0 - f.pos.x).toBeGreaterThan(0.6);
    run(sim, 3, [f]);
    expect(above(sim, f)).toBeLessThan(0.02);
  });
  it("a crab always goes sideways and never leaves the bed", () => {
    const sim = lake(MIDNIGHT);
    const s = openSpot(sim);
    const f = put(sim, "mittenCrab", s.x, s.z, 8);
    const keep = scareWith(sim, f, "pike", 60);
    let moving = 0, high = 0, worst = 0;
    const x0 = f.pos.x;
    run(sim, 25, keep, () => {
      high = Math.max(high, above(sim, f));
      if (speed(f) < 0.02) return;
      moving++;
      worst += Math.abs(heading(f));
    });
    expect(moving).toBeGreaterThan(20);
    expect(worst / moving).toBeLessThan(0.3);
    expect(high).toBeLessThan(0.01);
    expect(x0 - f.pos.x).toBeGreaterThan(0.3);
  });
  for (const [kind, len] of [["wels", 120], ["burbot", 60], ["zander", 70], ["eel", 65], ["perch", 38]] as [PreyKind, number][])
    it(`a crayfish flees a ${kind} too`, () => {
      const sim = lake(MIDNIGHT);
      const s = openSpot(sim);
      const f = put(sim, "signalCrayfish", s.x, s.z, 9);
      const keep = scareWith(sim, f, kind, len, 0.3 + len / 200); // its mouth 0.3 m off
      let fled = false;
      const at = { ...keep[1]!.pos };
      run(sim, 5, keep, () => {
        fled ||= speed(f) > 0.3 && f.pos.x < s.x;
        keep[1]!.pos = { ...at }; // hanging over it
      });
      expect(fled).toBe(true);
    });
  it("but not a fish too small to eat it", () => {
    const sim = lake(MIDNIGHT);
    const s = openSpot(sim);
    const f = put(sim, "signalCrayfish", s.x, s.z, 12);
    const keep = scareWith(sim, f, "perch", 14);
    let top = 0;
    run(sim, 5, keep, () => (top = Math.max(top, speed(f))));
    expect(top).toBeLessThan(0.2);
  });
  it("cornered (tired out, the enemy still there) it turns to face it with raised claws", () => {
    const sim = lake(MIDNIGHT);
    const s = openSpot(sim);
    const f = put(sim, "nobleCrayfish", s.x, s.z, 12);
    const pk = sim.addPike(60, { x: f.pos.x + 0.45, y: f.pos.y + 0.15, z: f.pos.z }, "female");
    let facedOff = 0;
    run(sim, 12, [f], () => {
      pk.stomachG = 1e9;
      // it keeps following
      pk.pos = { x: f.pos.x + 0.45, y: f.pos.y + 0.15, z: f.pos.z };
      pk.speed = 0;
      if (f.crawl?.mode === "threat" && Math.abs(angleDiff(Math.atan2(pk.pos.z - f.pos.z, pk.pos.x - f.pos.x), facing(f))) < 0.5) facedOff++;
    });
    expect(facedOff).toBeGreaterThan(30);
  });
});

describe("crawler state on the wire and in saves", () => {
  const scared = (): { sim: Simulation; f: PreyState } => {
    const sim = lake(MIDNIGHT);
    const s = openSpot(sim);
    const f = put(sim, "nobleCrayfish", s.x, s.z, 12);
    const keep = scareWith(sim, f, "pike", 60);
    for (let i = 0; i < 200 && f.crawl?.mode !== "flee"; i++) run(sim, 1 / 30, keep);
    return { sim, f };
  };
  it("a guest sees which way it faces and what it is doing", () => {
    const { sim, f } = scared();
    expect(f.crawl?.mode).toBe("flee");
    const back = unpackPrey(packPrey(sim.prey)).find((q) => q.id === f.id)!;
    expect(back.crawl?.mode).toBe("flee");
    expect(Math.abs(angleDiff(back.crawl!.facing, f.crawl!.facing))).toBeLessThan(0.03);
  });
  it("fish carry no crawler state, and still arrive whole", () => {
    const sim = lake(NOON);
    const f = put(sim, "roach", 3, 3, 12, 1);
    const [back] = unpackPrey(packPrey([f]));
    expect(back!.crawl).toBeUndefined();
    expect(back!.lengthCm).toBe(12);
    expect(back!.pos.x).toBeCloseTo(3);
  });
  it("survives a save, and a save from before it existed still runs", () => {
    const { sim, f } = scared();
    const r = parseSave(toSaveFile(sim, new Date(0)));
    if (!r.ok) throw new Error("save did not parse");
    const g = r.sim.prey.find((q) => q.id === f.id)!;
    expect(g.crawl).toEqual(f.crawl);
    delete g.crawl;
    r.sim.step(1 / 60);
    expect((g as PreyState).crawl?.mode).toBeDefined();
  });
});

describe("playing a crayfish or a crab", () => {
  const idle = { throttle: 0, yawRate: 0, pitchRate: 0, burst: false };
  const ready = (species: string, len: number) => {
    const sim = lake(NOON, { species, len });
    const pl = sim.player()!;
    const s = openSpot({ ...sim, world: sim.world, player: () => ({ pos: { x: 1e3, y: 0, z: 1e3 } }) } as unknown as Simulation);
    pl.pos = { x: s.x, y: sim.world.bottomY(s.x, s.z), z: s.z };
    pl.yaw = 0;
    run(sim, 0.5, []);
    return { sim, pl };
  };
  const lift = (sim: Simulation): number => sim.player()!.pos.y - sim.world.bottomY(sim.player()!.pos.x, sim.player()!.pos.z) - (sim.player()!.lengthCm / 100) * 0.15;

  it("crayfish: Strike with nothing in reach flicks you backwards off the bed and down again", () => {
    const { sim, pl } = ready("nobleCrayfish", 14);
    const x0 = pl.pos.x;
    sim.setInput(pl.id, { ...idle, burst: true });
    run(sim, 1 / 30, []);
    sim.setInput(pl.id, idle);
    let high = 0, minX = pl.pos.x;
    run(sim, 2.5, [], () => {
      high = Math.max(high, lift(sim));
      minX = Math.min(minX, pl.pos.x);
    });
    expect(x0 - pl.pos.x).toBeGreaterThan(0.3);
    expect(high).toBeGreaterThan(0.05);
    expect(lift(sim)).toBeLessThan(0.02);
    expect(Math.abs(angleDiff(pl.yaw, 0))).toBeLessThan(0.1); // still facing what it fled from
    expect(sim.events.some((e) => e.type === "strike-empty")).toBe(false);
  });
  it("crayfish: Strike with a fish in the green ring still goes for the fish", () => {
    const { sim, pl } = ready("nobleCrayfish", 14);
    const fish = put(sim, "roach", pl.pos.x + 0.42, pl.pos.z, 4, 0.12);
    fish.wanderPhase = 0;
    expect(lungeCandidate(sim, pl)?.id).toBe(fish.id);
    const x0 = pl.pos.x;
    sim.setInput(pl.id, { ...idle, burst: true });
    run(sim, 0.3, [fish]);
    expect(pl.pos.x).toBeGreaterThan(x0);
  });
  it("crab: never leaves the bed, whatever you press", () => {
    const { sim, pl } = ready("mittenCrab", 8);
    let high = 0;
    for (let i = 0; i < 300; i++) {
      const fish = put(sim, "roach", pl.pos.x + Math.cos(pl.yaw) * 0.2, pl.pos.z + Math.sin(pl.yaw) * 0.2, 2, 0.2);
      sim.setInput(pl.id, { throttle: 1, yawRate: 0.2, pitchRate: 1, burst: i % 20 === 0 });
      run(sim, 1 / 30, [fish]);
      high = Math.max(high, lift(sim));
    }
    expect(high).toBeLessThan(0.01);
  });
  it("knows how close the nearest thing that could eat it is", () => {
    const { sim, pl } = ready("nobleCrayfish", 10);
    expect(menaceDistance(sim, pl)).toBe(Infinity);
    put(sim, "asp", pl.pos.x + 1, pl.pos.z, 15); // too small to bite it
    put(sim, "zander", pl.pos.x + 1, pl.pos.z, 70); // hunts at night
    expect(menaceDistance(sim, pl)).toBe(Infinity);
    put(sim, "asp", pl.pos.x + 2, pl.pos.z, 60, 0);
    expect(menaceDistance(sim, pl)).toBeCloseTo(2, 1);
  });
  /** Someone who walks at the nearest fish and strikes when the ring is green: fish caught and strikes at nothing in a minute. */
  const minuteOfHunting = (species: string, len: number): { caught: number; strikes: number; empty: number } => {
    const sim = lake(NOON, { species, len });
    const pl = sim.player()!;
    const s = openSpot({ ...sim, world: sim.world, player: () => ({ pos: { x: 1e3, y: 0, z: 1e3 } }) } as unknown as Simulation);
    pl.pos = { x: s.x, y: sim.world.bottomY(s.x, s.z), z: s.z };
    for (let i = 0; i < 30 * 60; i++) {
      const t = lungeTargets(sim, pl).find((q) => q.edible);
      const err = t ? angleDiff(Math.atan2(t.pos.z - pl.pos.z, t.pos.x - pl.pos.x), pl.yaw) : 0.5;
      sim.setInput(pl.id, { throttle: Math.abs(err) < 1 ? 1 : 0.2, yawRate: Math.max(-1, Math.min(1, err * 3)), pitchRate: 0, burst: !!lungeCandidate(sim, pl) });
      sim.step(1 / 30);
    }
    const n = (type: string): number => sim.events.filter((e) => e.type === type && "pikeId" in e && e.pikeId === pl.id).length;
    return { caught: n("capture"), strikes: n("strike"), empty: n("strike-empty") };
  };
  for (const species of ["mittenCrab", "nobleCrayfish"])
    for (const len of [1.2, 4, 8, 14])
      it(`a ${len} cm ${species} can feed itself: fry near it pick at the bed, and a green ring is within its strike`, () => {
        const m = minuteOfHunting(species, len);
        expect(m.caught, JSON.stringify(m)).toBeGreaterThanOrEqual(3);
        expect(m.empty / m.strikes, JSON.stringify(m)).toBeLessThan(0.5);
      });
});
