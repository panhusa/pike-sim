import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ANATOMY, DETAIL, FIN, buildFishModel, gillEdge, profile } from "../src/render/fishModel";
import type { FishSpecies } from "../src/render/shaders/fishSkin.glsl";
import { poseBuffers, posedGeometry, writePose } from "../src/render/fishGeometry";
import { SwimPose, bodyPlan } from "../src/render/swim";

const ALL = Object.keys(ANATOMY) as FishSpecies[];
const D = DETAIL.high;
const at = (g: THREE.BufferGeometry, name: string, i: number): number[] => {
  const a = g.getAttribute(name);
  return Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k));
};
const each = (g: THREE.BufferGeometry, part: number): number[] => Array.from({ length: g.getAttribute("position").count }, (_, i) => i).filter((i) => g.getAttribute("aPart").getX(i) === part);

describe("what the pose shader needs from a fish model", () => {
  it("every fin hangs on its own root: at the root line the skin and the hinge are the same place", () => {
    for (const s of ALL) {
      const g = buildFishModel(s, D);
      for (const i of each(g, 1)) {
        const fin = g.getAttribute("aFin").getX(i), root = at(g, "aRoot", i), p = at(g, "position", i);
        if (fin <= FIN.caudal && at(g, "aUV", i)[1] === 0) for (const k of [0, 1, 2]) expect(p[k]).toBeCloseTo(root[k]!, 5);
        if (fin >= FIN.pectoral) {
          expect(Math.abs(root[2]!)).toBeGreaterThan(0.001);
          expect(Math.sign(root[2]!)).toBe(Math.sign(p[2]!)); // a left fin hangs on the left side
        }
      }
    }
  });
  it("the jaws part at the gape: above it the upper jaw, below it the lower one", () => {
    for (const s of ALL) {
      const g = buildFishModel(s, D), a = ANATOMY[s], gape = 0.5 + 0.5 * a.mouth.yFrac;
      for (const i of each(g, 0)) {
        const [, around] = at(g, "aUV", i);
        const jaw = at(g, "aJaw", i)[0]!;
        expect(Math.abs(jaw)).toBe(1);
        if (Math.abs(around! - gape) > 1e-3) expect(jaw, `${s} at ${around}`).toBe(around! > gape ? 1 : -1);
        expect(at(g, "aRoot", i)[0]).toBeCloseTo(0.5 - a.mouth.tEnd, 5);
      }
    }
  });
  it("scale rows are spaced by the true way round the body, belly 0 to back 1", () => {
    const n = D.around;
    for (const s of ALL) {
      const g = buildFishModel(s, D);
      const ring = 24 * n; // some row amidships
      const p = Array.from({ length: n + 1 }, (_, c) => new THREE.Vector3(...(at(g, "position", ring + (c % n)) as [number, number, number])));
      const girth = Array.from({ length: n + 1 }, (_, c) => at(g, "aJaw", ring + (c % n))[2]!);
      expect(Math.min(...girth)).toBeLessThan(0.07); // no column need sit exactly on the midline
      expect(Math.max(...girth)).toBeGreaterThan(0.93);
      const ratio = Array.from({ length: n }, (_, c) => Math.abs(girth[c + 1]! - girth[c]!) / p[c + 1]!.distanceTo(p[c]!)).filter((_, c) => ![Math.floor(n / 4) - 1, Math.floor(n / 4), Math.floor((3 * n) / 4) - 1, Math.floor((3 * n) / 4)].includes(c)); // not where back and belly fold over
      expect(Math.max(...ratio) / Math.min(...ratio), s).toBeLessThan(1.15);
    }
  });
  it("the gill cover ends in a curve: farthest back at mid height, forward at the throat", () => {
    for (const s of ALL) {
      const t = ANATOMY[s].gillT;
      expect(gillEdge(t, 0.5)).toBeCloseTo(t, 5);
      expect(gillEdge(t, 0.1)).toBeLessThan(t * 0.85);
      expect(gillEdge(t, 0.95)).toBeLessThan(t);
      expect(gillEdge(t, 0.1)).toBeGreaterThan(t * 0.4);
    }
  });
  it("eyes sit in the head instead of standing out like balls", () => {
    for (const s of ALL) {
      const g = buildFishModel(s, D), a = ANATOMY[s], r = a.eye.r;
      const skin = profile(a.body, 3, a.eye.t);
      const out = Math.max(...each(g, 2).map((i) => Math.abs(g.getAttribute("position").getZ(i))));
      expect(out - skin, s).toBeLessThan(r * 0.35);
      // and the disc coordinates the iris is painted with run from -1 to 1
      const rim = each(g, 2).map((i) => Math.hypot(at(g, "aJaw", i)[0]!, at(g, "aJaw", i)[1]!));
      expect(Math.max(...rim)).toBeCloseTo(1, 2);
    }
  });
});

describe("one fish drawn on its own", () => {
  it("shares the model's buffers but has its own pose, and says which individual it is", () => {
    const model = buildFishModel("roach", DETAIL.low);
    const a = poseBuffers(1), b = poseBuffers(1);
    const [ga, gb] = [posedGeometry(model, a), posedGeometry(model, b)];
    expect(ga.getAttribute("position")).toBe(gb.getAttribute("position"));
    expect(ga.getAttribute("aMotion")).not.toBe(gb.getAttribute("aMotion"));
    const p = new SwimPose(7, bodyPlan("roach")), q = new SwimPose(8, bodyPlan("roach"));
    p.raise = q.raise = 1;
    writePose(a, 0, p);
    writePose(b, 0, q);
    // fins.x carries both: how far the fins are up (0..1) and, in steps of 2, which fish this is
    expect(a.fins.getX(0) % 2).toBeCloseTo(1, 5);
    expect(Math.floor(a.fins.getX(0) / 2)).not.toBe(Math.floor(b.fins.getX(0) / 2));
  });
});
