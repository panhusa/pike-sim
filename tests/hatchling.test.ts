import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ANATOMY, DETAIL, FIN, buildFishModel } from "../src/render/fishModel";
import { GrowingModel, SAC, youngAnatomy, youngness } from "../src/render/hatchling";
import { poseBuffers } from "../src/render/fishGeometry";
import type { FishSpecies } from "../src/render/shaders/fishSkin.glsl";

const ALL = Object.keys(ANATOMY) as FishSpecies[];
const D = DETAIL.high;
const spread = (g: THREE.BufferGeometry, keep: (part: number, fin: number, x: number) => boolean, axis: 0 | 1 | 2): number => {
  const p = g.getAttribute("position"), part = g.getAttribute("aPart"), fin = g.getAttribute("aFin");
  const v = Array.from({ length: p.count }, (_, i) => i).filter((i) => keep(part.getX(i), fin.getX(i), p.getX(i))).map((i) => p.getComponent(i, axis));
  return Math.max(...v) - Math.min(...v);
};

describe("hatchlings", () => {
  it("have larger eyes for their size, a slimmer body and hardly any pelvic fins, whatever they grow into", () => {
    for (const s of ALL) {
      const adult = buildFishModel(s, D), young = buildFishModel(s, D, youngAnatomy(ANATOMY[s]));
      const eye = (part: number, _: number, x: number): boolean => part === 2 && x > -1;
      expect(spread(young, eye, 1), `${s} eye`).toBeGreaterThan(spread(adult, eye, 1) * 1.15);
      const trunk = (part: number, _: number, x: number): boolean => part === 0 && x < 0;
      expect(spread(young, trunk, 1), `${s} body`).toBeLessThan(spread(adult, trunk, 1) * 0.85);
      const pelvic = (part: number, fin: number): boolean => part === 1 && fin === FIN.pelvic;
      expect(spread(young, pelvic, 0), `${s} pelvic`).toBeLessThan(0.03);
      expect(Array.from(young.getAttribute("position").array).every(Number.isFinite)).toBe(true);
    }
  });
  it("are built of the same parts as the adult, point for point, so one can grow into the other", () => {
    for (const s of ALL) {
      const adult = buildFishModel(s, D), young = buildFishModel(s, D, youngAnatomy(ANATOMY[s]));
      expect(young.getAttribute("position").count).toBe(adult.getAttribute("position").count);
      expect(Array.from(young.index!.array)).toEqual(Array.from(adult.index!.array));
      for (const name of ["aPart", "aFin"]) expect(Array.from(young.getAttribute(name).array)).toEqual(Array.from(adult.getAttribute(name).array));
    }
  });
  it("take their species' shape gradually between 2 and 4.5 cm", () => {
    expect([youngness(1.2), youngness(2), youngness(4.5), youngness(30)]).toEqual([1, 1, 0, 0]);
    const poses = poseBuffers(1), m = new GrowingModel("pike", D, poses);
    const sac = Array.from(m.geometry.getAttribute("aPart").array).filter((v) => v === SAC).length;
    const now = (): Float32Array => Float32Array.from(m.geometry.getAttribute("position").array).slice(sac * 3); // without the yolk sac, which comes first
    const adult = Float32Array.from(buildFishModel("pike", D).getAttribute("position").array);
    const gap = (a: Float32Array, b: Float32Array): number => a.reduce((w, v, i) => Math.max(w, Math.abs(v - b[i]!)), 0);
    m.grow(1.2);
    let was = now();
    expect(gap(was, adult)).toBeGreaterThan(0.02);
    for (let cm = 1.2; cm < 6; cm *= 1.01) {
      m.grow(cm);
      const is = now();
      expect(gap(is, was), `at ${cm.toFixed(2)} cm`).toBeLessThan(0.01); // a hundredth of its length: a pixel or two
      was = is;
    }
    expect(gap(was, adult)).toBeLessThan(1e-6);
    m.grow(1.2); // the next life starts over
    expect(gap(now(), adult)).toBeGreaterThan(0.02);
    expect(m.geometry.getAttribute("aMotion")).toBe(poses.motion);
  });
  it("carry a yolk sac under the belly that is part of the body, so it bends along, and is used up at 2.5 cm", () => {
    const m = new GrowingModel("pike", D, poseBuffers(1)), part = m.geometry.getAttribute("aPart");
    const ids = Array.from({ length: part.count }, (_, i) => i).filter((i) => part.getX(i) === SAC);
    const size = (cm: number): number[] => {
      m.grow(cm);
      const p = m.geometry.getAttribute("position");
      return [0, 1, 2].map((k) => Math.max(...ids.map((i) => p.getComponent(i, k))) - Math.min(...ids.map((i) => p.getComponent(i, k))));
    };
    const fresh = size(1.2), half = size(1.85);
    expect(fresh[0]).toBeGreaterThan(0.2);
    const p = m.geometry.getAttribute("position");
    m.grow(1.2);
    expect(Math.min(...ids.map((i) => p.getY(i)))).toBeLessThan(-0.08); // below the belly
    for (const k of [0, 1, 2]) expect(half[k]!).toBeLessThan(fresh[k]! * 0.85);
    expect(Math.max(...size(2.5))).toBeLessThan(1e-6);
    expect(Math.max(...size(40))).toBeLessThan(1e-6);
    expect(m.geometry.index!.getX(0)).toBe(ids[0]); // drawn first: the glassy body lies over it
  });
  it("a fish that starts grown never pays for a hatchling's model", () => {
    const m = new GrowingModel("pike", D, poseBuffers(1)), before = m.geometry.getAttribute("position");
    m.grow(22);
    m.grow(60);
    expect(m.geometry.getAttribute("position")).toBe(before);
  });
});
