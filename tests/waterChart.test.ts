import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/sim/params";
import { WATER_IDS, type WaterId } from "../src/sim/waters";
import { World } from "../src/sim/world";
import { chartBands, chartPixels, chartView, factsOf, STEPS_M } from "../src/ui/waterChart";

const W = 240, H = 168; // as in the game
const worlds = new Map(WATER_IDS.map((id) => [id, new World(defaultParams.world, 5, id, true)]));
const world = (id: WaterId): World => worlds.get(id)!;
const shot = (id: WaterId, w = world(id)) => {
  const v = chartView(w, W, H), px = chartPixels(w, v, W, H);
  const at = (i: number, j: number) => ({ x: v.x + (i + 0.5 - W / 2) * v.scale, z: v.z + (j + 0.5 - H / 2) * v.scale });
  const rgb = (i: number, j: number) => [0, 1, 2].map((c) => px[(j * W + i) * 4 + c]!) as [number, number, number];
  return { w, v, px, at, rgb };
};
/** the box the water lies in, m */
const box = (w: World): { across: number; tall: number } => {
  const b = [Infinity, -Infinity, Infinity, -Infinity];
  for (let x = -w.size / 2; x < w.size / 2; x += 0.5)
    for (let z = -w.size / 2; z < w.size / 2; z += 0.5) if (w.depthAt(x, z) > 0) [b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, x), Math.max(b[1]!, x), Math.min(b[2]!, z), Math.max(b[3]!, z)];
  return { across: b[1]! - b[0]!, tall: b[3]! - b[2]! };
};
const lum = (c: number[]): number => 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!;

describe("depth charts", () => {
  it("every chart shows water and the land around it", () => {
    for (const id of WATER_IDS) {
      const { w, at } = shot(id);
      let wet = 0;
      for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) if (w.depthAt(at(i, j).x, at(i, j).z) > 0) wet++;
      expect(wet / (W * H), id).toBeGreaterThan(0.1);
      expect(wet / (W * H), id).toBeLessThan(0.85);
    }
  });
  it("a round water is shown whole; of a channel both banks are in the picture from end to end", () => {
    for (const id of WATER_IDS) {
      const { w, v } = shot(id);
      const halfX = (v.scale * W) / 2, halfZ = (v.scale * H) / 2;
      if (!w.channel) {
        for (let a = 0; a < 6.28; a += 0.1)
          for (let r = 1; r < w.size; r += 2) {
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            if (w.depthAt(x, z) > 0) expect(Math.abs(x - v.x) < halfX && Math.abs(z - v.z) < halfZ, `${id} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(true);
          }
        // and it fills the chart
        expect(Math.max(box(w).across / (2 * halfX), box(w).tall / (2 * halfZ)), id).toBeGreaterThan(0.85);
        continue;
      }
      for (let x = v.x - halfX; x <= v.x + halfX; x += 3) for (const side of [-1, 1]) expect(Math.abs(w.centreZ(x) + side * w.halfWidth(x) - v.z), `${id} at ${x.toFixed(0)}`).toBeLessThan(halfZ);
    }
  });
  it("the deeper, the darker", () => {
    for (const id of WATER_IDS) {
      const steps = chartBands(id).map(lum);
      expect(steps).toHaveLength(STEPS_M.length + 1);
      for (let k = 1; k < steps.length; k++) expect(steps[k]!, `${id} step ${k}`).toBeLessThan(steps[k - 1]!);
      const { w, at, rgb } = shot(id), wet: [number, number][] = [];
      for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) if (w.depthAt(at(i, j).x, at(i, j).z) > 0) wet.push([w.depthAt(at(i, j).x, at(i, j).z), lum(rgb(i, j))]);
      wet.sort((p, q) => p[0] - q[0]);
      const mean = (t: [number, number][]): number => t.reduce((n, p) => n + p[1], 0) / t.length;
      const tenth = Math.round(wet.length / 10);
      expect(mean(wet.slice(-tenth)), id).toBeLessThan(mean(wet.slice(tenth, 3 * tenth)) - 12);
    }
  });
  it("no two waters have the same colour of water", () => {
    const tone = (id: WaterId): number[] => {
      const { w, at, rgb } = shot(id), t = [0, 0, 0, 0];
      for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) if (w.depthAt(at(i, j).x, at(i, j).z) > 1) [0, 1, 2, 3].forEach((c) => (t[c]! += c < 3 ? rgb(i, j)[c]! : 1));
      return [0, 1, 2].map((c) => t[c]! / t[3]!);
    };
    const tones = WATER_IDS.filter((id) => id !== "river").map((id) => [id, tone(id)] as const); // the old river has the lake's water
    for (const [a, one] of tones) for (const [b, other] of tones) if (a < b) expect(Math.hypot(...one.map((v, c) => v - other[c]!)), `${a} and ${b}`).toBeGreaterThan(8);
  });
});

describe("what makes a water worth a look is on its chart", () => {
  it("the canal: masonry, as a pale line along the bank, and earth banks beside it", () => {
    for (const seed of [5, 9, 77, 1234]) {
      const { w, v, rgb } = shot("canal", new World(defaultParams.world, seed, "canal", true));
      let walls = 0, pale = 0;
      for (let i = 4; i < W - 4; i++) {
        const x = v.x + (i + 0.5 - W / 2) * v.scale;
        if (w.basin!.quay!(x) < 0.99) continue;
        walls++;
        const j = Math.round((w.centreZ(x) - w.halfWidth(x) - v.z) / v.scale + H / 2);
        if ([-3, -2, -1, 0, 1, 2].some((o) => lum(rgb(i, j + o)) > 205)) pale++;
      }
      expect(walls / W, `seed ${seed}`).toBeGreaterThan(0.25);
      expect(walls / W, `seed ${seed}`).toBeLessThan(0.75);
      expect(pale / walls, `seed ${seed}`).toBeGreaterThan(0.9);
    }
  });
  it("the drowned valley: field walls", () => {
    for (const seed of [5, 9, 77, 1234]) {
      const { w, v } = shot("valley", new World(defaultParams.world, seed, "valley", true));
      expect(w.solids.filter((s) => s.kind === "wall" && Math.abs(s.x - v.x) < (v.scale * W) / 2).length, `seed ${seed}`).toBeGreaterThan(40);
    }
  });
});

describe("the facts under the picker", () => {
  it("size, depth, current and sight are the real ones", () => {
    for (const id of WATER_IDS) {
      const w = world(id), raw = factsOf(w), text = raw.replace(/\u00a0/g, " ");
      expect(raw, "a figure and its unit stay on one line").not.toMatch(/\d m/);
      const m = /^(\d+) m (across|long), ([\d.]+) m deep(?:, current up to ([\d.]+) m\/s)?\. You see up to ([\d.]+) m\.$/.exec(text);
      expect(m, `${id}: ${text}`).not.toBeNull();
      expect(m![2]).toBe(w.channel ? "long" : "across");
      const b = box(w);
      expect(Math.abs(Number(m![1]) - Math.max(b.across, b.tall)), `${id} size`).toBeLessThan(3);
      let deepest = 0, fastest = 0;
      for (let x = -w.size / 2; x < w.size / 2; x += 1.5) for (let z = -w.size / 2; z < w.size / 2; z += 1.5) {
        const d = w.depthAt(x, z);
        if (d <= 0) continue;
        deepest = Math.max(deepest, d);
        const f = w.currentAt(x, -0.2, z);
        fastest = Math.max(fastest, Math.hypot(f.x, f.z));
      }
      expect(Number(m![3]), `${id} depth`).toBeCloseTo(deepest, 0);
      expect(m![4] !== undefined, id).toBe(w.flows);
      if (w.flows) expect(Math.abs(Number(m![4]) - fastest), `${id} ${m![4]} against ${fastest}`).toBeLessThan(0.15);
    }
  });
});
