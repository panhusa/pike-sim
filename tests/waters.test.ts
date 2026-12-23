import { describe, expect, it } from "vitest";
import { defaultParams, type PreyKind } from "../src/sim/params";
import { presetSettings } from "../src/sim/settings";
import { placePlayerNearPrey, Simulation } from "../src/sim/simulation";
import { placeInWeedBed } from "../src/sim/nursery";
import { coverPoints } from "../src/sim/rival";
import { Rng, v3 } from "../src/sim/math";
import { Challenges, CHALLENGES } from "../src/game/challenges";
import { World } from "../src/sim/world";
import { stockOf, WATER_IDS, waterOf, waterParams, WATERS, type WaterId } from "../src/sim/waters";

const NEW = WATER_IDS.filter((id) => id !== "lake" && id !== "river");
const FLOWING: WaterId[] = ["stream", "bigriver", "canal"];
const world = (id: WaterId, seed = 1): World => new World(waterParams(defaultParams, id).world, seed * 7919, id, true);
const game = (id: WaterId, seed = 1): Simulation => {
  const sim = new Simulation({ seed, settings: { ...presetSettings("natural", "permadeath", defaultParams), map: id, big: true } });
  sim.addPlayer(40);
  sim.arcade = true;
  return sim;
};
/** Some spots of the bounding square, the same every run. */
const spots = (w: World, n: number, seed = 5): { x: number; z: number }[] => {
  const r = new Rng(seed);
  return Array.from({ length: n }, () => ({ x: r.range(-0.5, 0.5) * w.size, z: r.range(-0.5, 0.5) * w.size }));
};

describe.each(NEW)("the shape of the %s", (id) => {
  const worlds = [1, 2, 3].map((s) => world(id, s));
  it("is water where the shore says so and dry land elsewhere, no deeper than its deepest", () => {
    for (const w of worlds) {
      let wet = 0;
      for (const { x, z } of spots(w, 6000)) {
        const e = w.edgeDist(x, z), d = w.depthAt(x, z);
        expect(Number.isFinite(e) && Number.isFinite(d)).toBe(true);
        expect(d > 0, `${x} ${z}`).toBe(e > 0);
        expect(d).toBeLessThanOrEqual(w.maxDepth);
        if (e > 0.5) expect(d).toBeGreaterThan(0.1);
        if (e > 0) wet++;
      }
      // what the stock and the plants reckon with is the water there is
      expect((wet / 6000) * w.size * w.size).toBeGreaterThan(w.areaMul * Math.PI * 45 * 45 * 0.85);
      expect((wet / 6000) * w.size * w.size).toBeLessThan(w.areaMul * Math.PI * 45 * 45 * 1.15);
    }
  });
  it("stays clear of the square it is drawn in", () => {
    for (const w of worlds) for (let k = -1; k <= 1; k += 0.01) for (const [x, z] of [[k, 1], [k, -1], [1, k], [-1, k]]) expect(w.edgeDist((x! * w.size) / 2, (z! * w.size) / 2)).toBeLessThan(-0.5);
  });
  it("reaches its depth somewhere", () => {
    for (const w of worlds) expect(Math.max(...spots(w, 8000).map((p) => w.depthAt(p.x, p.z)))).toBeGreaterThan(w.maxDepth * 0.8);
  });
  it("knows the way from its shore to open water", () => {
    for (const w of worlds) {
      let tried = 0, right = 0;
      for (const { x, z } of spots(w, 9000)) {
        const e = w.edgeDist(x, z);
        if (e < -3 || e > 1.5) continue;
        const d = w.inward(x, z);
        expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 5);
        tried++;
        if (w.edgeDist(x + d.x * 0.3, z + d.z * 0.3) > e) right++;
      }
      expect(tried).toBeGreaterThan(50);
      expect(right / tried).toBeGreaterThan(0.98);
    }
  });
  it("brings a stray fish back into the water, and out of its rocks, walls and trees", () => {
    for (const w of worlds) {
      const r = new Rng(9);
      const stray = spots(w, 1500).map((p) => v3(p.x, r.range(-w.maxDepth - 1, 0.5), p.z));
      for (const s of w.solids) stray.push(v3(s.x + r.range(-0.2, 0.2), w.bottomY(s.x, s.z) + 0.3, s.z + r.range(-0.2, 0.2)));
      for (const p of stray) {
        const far = w.edgeDist(p.x, p.z) < -6;
        for (let i = 0; i < (far ? 40 : 4); i++) w.confine(p, 0.1); // a sim confines every step
        expect(w.edgeDist(p.x, p.z), `${id} at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`).toBeGreaterThan(0.3);
        expect(p.y).toBeLessThan(0);
        expect(p.y).toBeGreaterThan(w.bottomY(p.x, p.z) - 1e-6);
        expect(w.inSolid(p), `${id} at ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}`).toBe(false);
      }
    }
  });
  it("has its plants, logs, rocks and trees in the water, and the same ones for the same seed", () => {
    for (const w of worlds) for (const list of [w.reeds, w.weeds, w.logs, w.solids]) for (const o of list) expect(w.edgeDist(o.x, o.z)).toBeGreaterThan(0);
    const again = world(id, 1);
    for (const k of ["reeds", "weeds", "logs", "solids"] as const) expect(again[k]).toEqual(worlds[0]![k]);
    expect(world(id, 2).edgeDist(7, 9)).not.toBe(worlds[0]!.edgeDist(7, 9));
  });
  it("has a weed bed for a larva to hatch in, and homes for rival pike", () => {
    for (const seed of [1, 2, 3]) {
      const sim = game(id, seed), pl = sim.player()!;
      expect(placeInWeedBed(sim.world, pl)).toBe(true);
      expect(sim.world.inSolid(pl.pos)).toBe(false);
      const homes = coverPoints(sim);
      expect(homes.length).toBeGreaterThanOrEqual(12);
      for (const h of homes) expect(sim.world.edgeDist(h.x, h.z)).toBeGreaterThan(0.5);
    }
  });
  it("flows only if it is a river", () => {
    for (const w of worlds) {
      expect(w.flows).toBe(FLOWING.includes(id));
      const speeds = spots(w, 4000).filter((p) => w.edgeDist(p.x, p.z) > 0).map((p) => w.currentAt(p.x, -0.3, p.z));
      if (!w.flows) expect(speeds.every((c) => c.x === 0 && c.z === 0)).toBe(true);
      else expect(speeds.reduce((s, c) => s + c.x, 0)).toBeGreaterThan(0); // downstream is +x
    }
  });
});

describe("what makes each water its own", () => {
  const mid = (w: World, u = 0): number[] => Array.from({ length: 80 }, (_, i) => (i / 79 - 0.5) * (w.size - 60)).map((x) => {
    const c = w.currentAt(x, -0.15, w.centreZ(x) + u * w.halfWidth(x));
    return Math.hypot(c.x, c.z);
  });
  const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
  it("the stream is quick, the great river strong, the canal hardly moves", () => {
    expect(mean(mid(world("stream")))).toBeGreaterThan(0.45);
    expect(mean(mid(world("bigriver")))).toBeGreaterThan(0.45);
    expect(mean(mid(world("canal")))).toBeLessThan(0.12);
    expect(mean(mid(world("canal")))).toBeGreaterThan(0.02);
  });
  it("there is slack water behind a boulder in the stream", () => {
    const w = world("stream");
    const big = w.solids.filter((s) => s.kind === "rock" && s.r > 0.5 && w.edgeDist(s.x, s.z) > 1.8);
    expect(big.length).toBeGreaterThan(10);
    let slack = 0;
    for (const s of big) {
      const y = w.bottomY(s.x, s.z) * 0.5;
      const free = w.currentAt(s.x - s.r * 2.5, y, s.z), lee = w.currentAt(s.x + s.r * 1.6, y, s.z);
      if (Math.hypot(lee.x, lee.z) < Math.hypot(free.x, free.z) * 0.6) slack++;
    }
    expect(slack / big.length).toBeGreaterThan(0.7);
  });
  it("a young fish can live in the stream: calm margins and weed beds, fast only in the middle", () => {
    const r = new Rng(4), quick = (c: { x: number; z: number }): number => Math.hypot(c.x, c.z);
    for (const seed of [3, 14, 15]) {
      const w = new World(defaultParams.world, seed * 7919, "stream", true), v: number[] = [];
      while (v.length < 3000) {
        const { x, z } = w.scatter(r), d = w.depthAt(x, z);
        if (d >= 0.3) v.push(quick(w.currentAt(x, -d * r.range(0.1, 0.95), z)));
      }
      const slower = (than: number): number => v.filter((c) => c < than).length / v.length;
      // it swims five of its lengths a second: 10 cm hold their own in 0.35 m/s
      expect(slower(0.35), "room for a young fish").toBeGreaterThan(0.7);
      expect(slower(0.6), "hardly any of it too fast for half a pike").toBeGreaterThan(0.93);
      expect(Math.max(...v), "quick all the same").toBeGreaterThan(0.6);
      const beds = w.weeds.filter((b) => b.height > 0.3 && w.edgeDist(b.x, b.z) > 0.5);
      const inside = beds.map((b) => quick(w.currentAt(b.x, w.bottomY(b.x, b.z) + b.height * 0.5, b.z)));
      expect(beds.length).toBeGreaterThan(20);
      expect(inside.filter((c) => c < 0.2).length / beds.length, "shelter in the weeds").toBeGreaterThan(0.8);
    }
  });
  it("the weeds stream in the current that runs past them, though the water stands still inside", () => {
    const w = world("stream");
    let pulled = 0, n = 0;
    for (const b of w.weeds) {
      const y = w.bottomY(b.x, b.z) + b.height * 0.5, inside = w.currentAt(b.x, y, b.z).x, past = w.currentAt(b.x, y, b.z, false).x;
      expect(past).toBeGreaterThanOrEqual(inside);
      if (past > 0.05) [pulled, n] = [pulled + inside / past, n + 1];
    }
    expect(pulled / n).toBeLessThan(0.6);
  });
  it("the bays between the great river's groynes are quiet", () => {
    const w = world("bigriver");
    expect(mean([...mid(w, 0.88), ...mid(w, -0.88)])).toBeLessThan(mean(mid(w)) * 0.35);
  });
  it("the pit is clear and deep, the tarn dark and small", () => {
    const vis = (id: WaterId): number => game(id).env.visibilityM;
    expect(vis("pit")).toBeGreaterThan(vis("lake") * 1.3);
    expect(vis("tarn")).toBeLessThan(vis("lake") * 0.6);
    expect(world("pit").maxDepth).toBeGreaterThan(10);
    expect(world("tarn").areaMul).toBeLessThan(world("lake").areaMul * 0.35);
  });
  it("the first two waters are as they always were", () => {
    for (const id of ["lake", "river"] as const) {
      expect(waterParams(defaultParams, id)).toBe(defaultParams);
      expect(world(id).solids).toEqual([]);
    }
    expect(world("lake").round).toBe(true);
    expect(world("river").flows).toBe(true);
    for (const bad of [undefined, null, "sea", 3]) expect(waterOf(bad)).toBe("lake");
    for (const id of WATER_IDS) expect(waterOf(id)).toBe(id);
  });
});

describe("moving about in them", () => {
  it.each(["valley", "stream", "bigriver", "canal"] as WaterId[])("the %s can be swum from end to end, past everything that stands in it", (id) => {
    for (const seed of [1, 2, 3, 4]) {
      const w = world(id, seed), cell = 0.3, n = Math.ceil(w.size / cell), half = w.size / 2;
      // free: room for a big fish 0.35 m off the shore, the stones and the trees, just under the surface
      const free = (i: number, j: number): boolean => {
        const x = (i + 0.5) * cell - half, z = (j + 0.5) * cell - half;
        if (w.edgeDist(x, z) < (w.basin!.margin ?? 1.5)) return false;
        const y = -Math.min(0.35, w.depthAt(x, z) / 2);
        for (let a = 0; a < 8; a++) if (w.inSolid(v3(x + Math.cos(a * 0.785) * 0.35, y, z + Math.sin(a * 0.785) * 0.35))) return false;
        return !w.inSolid(v3(x, y, z));
      };
      const seen = new Set<number>(), todo: [number, number][] = [];
      const start = w.basin!.home(-half + 12, 0);
      todo.push([Math.floor((start.x + half) / cell), Math.floor((start.z + half) / cell)]);
      let far = -Infinity;
      while (todo.length) {
        const [i, j] = todo.pop()!, k = j * n + i;
        if (i < 0 || j < 0 || i >= n || j >= n || seen.has(k)) continue;
        seen.add(k);
        if (seen.size > 1 && !free(i, j)) continue;
        far = Math.max(far, (i + 0.5) * cell - half);
        if (far > half - 14) break;
        todo.push([i - 1, j], [i, j - 1], [i, j + 1], [i + 1, j]); // downstream first
      }
      expect(far, `seed ${seed}`).toBeGreaterThan(half - 14);
    }
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("a long fish keeps its nose out of a boulder, not only its middle", () => {
    const w = world("stream");
    const s = w.solids.filter((o) => o.kind === "rock" && o.r > 0.6 && w.edgeDist(o.x, o.z) > 2.4)[0]!;
    const yaw = 0.2, half = 0.5; // a 1 m fish swimming downstream into it
    const p = v3(s.x - Math.cos(yaw) * (s.r + 0.3) + 0.02, s.y, s.z - Math.sin(yaw) * (s.r + 0.3) - 0.1); // a little off centre
    for (let i = 0; i < 90; i++) {
      p.x += Math.cos(yaw) * 0.03;
      p.z += Math.sin(yaw) * 0.03;
      w.confine(p, 0.1);
      w.clearNose(p, yaw, 0, half, 0.04);
      expect(w.inSolid(v3(p.x + Math.cos(yaw) * half, p.y, p.z + Math.sin(yaw) * half))).toBe(false);
      expect(w.inSolid(p)).toBe(false);
    }
    expect(p.x).toBeGreaterThan(s.x); // and it slid past
  });
  it.each(["stream", "valley", "pit", "bigriver"] as WaterId[])("the %s: a fish that swims against a stone or into a gap too narrow for it finds its way past", (id) => {
    const sim = new Simulation({ seed: 5, settings: { ...presetSettings("natural", "permadeath", defaultParams), map: id, big: true, rivalCount: 0 } }), w = sim.world;
    sim.addPlayer(35);
    const pl = sim.player()!, r = new Rng(8);
    const stones = w.solids.filter((s) => s.kind === "rock" && s.r > 0.25 && w.edgeDist(s.x, s.z) > 1.3 && s.y + s.r > w.bottomY(s.x, s.z) + 0.25);
    let tried = 0, past = 0;
    const left: string[] = [];
    for (let k = 0; k < 400 && tried < 40; k++) {
      // straight at a stone, or at the middle between two that stand too close to swim through
      const s = stones[r.int(0, stones.length - 1)]!, twin = stones.find((o) => o !== s && Math.hypot(o.x - s.x, o.z - s.z) - o.r - s.r < 0.18 && Math.abs(Math.atan2(o.z - s.z, o.x - s.x)) > 0.9);
      const at = twin && k % 2 ? { x: (s.x + twin.x) / 2, z: (s.z + twin.z) / 2 } : s, way = w.flows ? 0 : r.range(0, 6.28), far = s.r + 1.3;
      const from = v3(at.x - Math.cos(way) * far, 0, at.z - Math.sin(way) * far), to = v3(at.x + Math.cos(way) * far, 0, at.z + Math.sin(way) * far);
      const room = (q: { x: number; y: number; z: number }): boolean => w.edgeDist(q.x, q.z) > 1.1 && w.depthAt(q.x, q.z) > 0.4 && !w.inSolid({ ...q, y: Math.max(w.bottomY(q.x, q.z) + 0.15, s.y) });
      if (!room(from) || !room(to)) continue;
      tried++;
      const y = Math.min(-0.15, Math.max(s.y, w.bottomY(from.x, from.z) + 0.15));
      Object.assign(pl, { pos: v3(from.x, y, from.z), yaw: way, pitch: 0, speed: 0.5, health: 1, energy: 1, alive: true });
      let there = false;
      const time = 4 + (2.6 + 3.5 * s.r) / 0.5; // s: there and half round it at half a metre a second
      for (let i = 0; i < 60 * time && !there; i++) {
        sim.prey.length = 0;
        const want = Math.atan2(to.z - pl.pos.z, to.x - pl.pos.x), turn = Math.atan2(Math.sin(want - pl.yaw), Math.cos(want - pl.yaw));
        sim.setInput(pl.id, { throttle: Math.abs(turn) > 0.8 ? 0.3 : 1, yawRate: Math.max(-1, Math.min(1, turn * 3)), pitchRate: Math.max(-1, Math.min(1, -pl.pitch * 3)), burst: false });
        sim.step(1 / 60);
        there = Math.hypot(to.x - pl.pos.x, to.z - pl.pos.z) < 0.5;
      }
      if (there) past++;
      else left.push(`${twin && k % 2 ? "gap" : "stone"} r${s.r.toFixed(2)} edge${w.edgeDist(s.x, s.z).toFixed(1)}`);
    }
    expect(tried).toBeGreaterThan(12);
    expect(past / tried, `left hanging: ${left.join(", ")}`).toBeGreaterThan(0.9);
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("a moss bank is a roof: fish hide below it and do not come up through it", () => {
    const w = world("tarn"), mats = w.reeds.filter((r) => r.mat && w.depthAt(r.x, r.z) > 1.2);
    expect(mats.length).toBeGreaterThan(20);
    for (const m of mats) {
      const p = v3(m.x, -0.02, m.z);
      w.confine(p, 0.1);
      if (Math.hypot(p.x - m.x, p.z - m.z) < 0.2) expect(p.y).toBeLessThan(-m.height);
      expect(w.coverAt(v3(m.x, -m.height - 0.3, m.z))).toBeGreaterThan(0.6);
    }
  });
  it.each(["river", "stream", "bigriver", "canal"] as WaterId[])("fish hold their place in the current of the %s, heads upstream", (id) => {
    const sim = game(id, 3), w = sim.world;
    for (let i = 0; i < 40 * 30; i++) sim.step(1 / 30); // those in the strongest water find an easier spot first
    const swimmers = sim.prey.filter((f) => !f.crawl && f.lengthCm > 5), from = new Map(swimmers.map((f) => [f.id, f.pos.x]));
    for (let i = 0; i < 45 * 30; i++) sim.step(1 / 30);
    const now = sim.prey.filter((f) => from.has(f.id));
    const shift = now.reduce((s, f) => s + f.pos.x - from.get(f.id)!, 0) / now.length;
    expect(Math.abs(shift), "metres carried off in 45 s").toBeLessThan(2);
    const inFlow = now.map((f) => ({ f, c: w.currentAt(f.pos.x, f.pos.y, f.pos.z) })).filter(({ f, c }) => Math.hypot(c.x, c.z) > (id === "stream" ? 0.08 : 0.15) && f.fleeTime <= 0); // the stream's fish keep to its margins
    if (id !== "canal") expect(inFlow.length).toBeGreaterThan(8);
    if (inFlow.length) expect(inFlow.filter(({ f, c }) => f.vel.x * c.x + f.vel.z * c.z < 0).length / inFlow.length).toBeGreaterThan(0.85);
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("a hatchling and a 22 cm pike get up the stream", () => {
    for (const cm of [1.2, 22]) {
      const sim = game("stream", 2), pl = sim.player()!, w = sim.world;
      pl.lengthCm = cm;
      const x = 20, z = w.centreZ(x);
      pl.pos = v3(x, -0.4, z);
      const a0 = pl.pos.x;
      for (let i = 0; i < 60 * 20; i++) {
        // steer up the middle line
        const to = w.centreZ(pl.pos.x - 2), want = Math.atan2(to - pl.pos.z, -2), turn = Math.atan2(Math.sin(want - pl.yaw), Math.cos(want - pl.yaw));
        sim.setInput(pl.id, { throttle: 1, yawRate: Math.max(-1, Math.min(1, turn * 3)), pitchRate: 0, burst: false });
        sim.step(1 / 60);
        pl.health = 1;
        pl.alive = true;
      }
      expect(a0 - pl.pos.x, `${cm} cm`).toBeGreaterThan(cm < 5 ? 0.4 : 4);
    }
  }, 120000); // seconds alone, a minute beside the rest of the suite
});

describe("people at the water", () => {
  it.each(WATER_IDS)("an angler comes to the %s, by boat or on foot, and casts where there is water", (id) => {
    for (const seed of [1, 2, 3]) {
      const sim = game(id, seed), w = sim.world;
      sim.extras.summonAngler(0);
      let casts = 0, fishing = 0;
      for (let i = 0; i < 240 * 10; i++) {
        sim.extras.step(sim, 0.1);
        const a = sim.extras.angler;
        if (!a) continue;
        if (a.phase === "fish") {
          fishing++;
          const e = w.edgeDist(a.boat.x, a.boat.z);
          if (WATERS[id].bank) expect(Math.abs(e), `${id}: feet at the water's edge`).toBeLessThan(0.7);
          else expect(e, `${id}: afloat`).toBeGreaterThan(1);
          if (a.lure.state === "retrieve") {
            casts++;
            expect(w.edgeDist(a.lure.pos.x, a.lure.pos.z), `${id}: lure over land`).toBeGreaterThan(-0.2);
          }
        } else if (!WATERS[id].bank && a.phase === "arrive") expect(w.inSolid(v3(a.boat.x, -0.1, a.boat.z)), `${id}: boat in a tree`).toBe(false);
      }
      expect(fishing, `${id} ${seed}`).toBeGreaterThan(300);
      expect(casts, `${id} ${seed}`).toBeGreaterThan(200);
    }
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("goals never ask for a fish that does not live there", () => {
    for (const id of WATER_IDS) {
      const g = new Challenges({ water: id }), seen = new Set<string>();
      for (let i = 0; i < CHALLENGES.length * 2; i++) {
        g.fit(50);
        seen.add(g.current.id);
        g.index++;
      }
      for (const kind of ["roach", "perch", "rudd", "bream"] as const) {
        const asked = [...seen].some((s) => s.startsWith(`catch-${kind}`));
        expect(asked, `${kind} in the ${id}`).toBe(stockOf(id, kind) > 0);
      }
    }
  });
  it("small waters hold fewer rival pike", () => {
    expect(game("lake").pikes.length).toBe(game("pit").pikes.length);
    expect(game("tarn").pikes.length).toBeLessThan(game("lake").pikes.length);
    expect(game("tarn").pikes.length).toBeGreaterThan(2);
  });
});

describe.each(NEW)("life in the %s", (id) => {
  it("goes on for a minute: everything stays in the water, out of the rocks, and moves about", () => {
    const sim = game(id, 4), w = sim.world, pl = sim.player()!;
    placePlayerNearPrey(sim);
    expect(w.edgeDist(pl.pos.x, pl.pos.z)).toBeGreaterThan(1);
    const from = new Map(sim.prey.map((f) => [f.id, { ...f.pos }]));
    expect(from.size).toBeGreaterThan(20);
    for (let i = 0; i < 60 * 20; i++) sim.step(1 / 20);
    let moved = 0, kept = 0, stranded = 0;
    for (const a of [...sim.prey, ...sim.pikes.filter((k) => k.alive)]) {
      expect(Number.isFinite(a.pos.x + a.pos.y + a.pos.z)).toBe(true);
      expect(w.edgeDist(a.pos.x, a.pos.z)).toBeGreaterThan(0.3);
      expect(a.pos.y).toBeGreaterThan(w.bottomY(a.pos.x, a.pos.z) - 0.01);
      expect(w.inSolid(a.pos), `${id}: in a rock at ${JSON.stringify(a.pos)}`).toBe(false);
    }
    for (const f of sim.prey) {
      const s = from.get(f.id);
      if (!s) continue;
      kept++;
      if (Math.hypot(f.pos.x - s.x, f.pos.z - s.z) > 1) moved++;
      if (w.edgeDist(f.pos.x, f.pos.z) < (w.basin!.margin ?? 1.5) + 0.15) stranded++;
    }
    expect(moved / kept).toBeGreaterThan(0.6);
    expect(stranded / kept, "pressed against the shore").toBeLessThan(0.35);
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("holds the fish that live there and none that do not", () => {
    const sim = game(id, 2);
    for (let i = 0; i < 90; i++) sim.step(6); // the game tops a water up every 6 s
    const kinds = new Set(sim.prey.map((f) => f.kind));
    for (const kind of Object.keys(defaultParams.prey) as PreyKind[]) if (stockOf(id, kind) === 0) expect(kinds.has(kind), kind).toBe(false);
    for (const kind of ["roach", "perch"] as const) expect(stockOf(id, kind)).toBeGreaterThan(0);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  }, 120000); // seconds alone, a minute beside the rest of the suite
  it("is the same water after saving and loading", () => {
    const sim = game(id, 3), back = Simulation.fromState(sim.toState());
    for (const p of spots(sim.world, 300)) expect(back.world.depthAt(p.x, p.z)).toBe(sim.world.depthAt(p.x, p.z));
    expect(back.env.visibilityM).toBe(sim.env.visibilityM);
  });
  it("is described in a line", () => {
    expect(WATERS[id].blurb.length).toBeGreaterThan(30);
    expect(WATERS[id].blurb.length).toBeLessThan(125);
  });
});
