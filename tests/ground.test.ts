import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GROUND, GROUND_TILE_M, groundMix, groundUniforms, startGround } from "../src/render/groundTextures";
import { stoneGeometry } from "../src/render/terrain";
import { bladeGeometry } from "../src/render/plants";

describe("what the lakebed is made of", () => {
  const spots = Array.from({ length: 900 }, (_, i) => ({ x: ((i * 37) % 200) - 100 + 0.3, z: ((i * 91) % 190) - 95 + 0.7 }));
  const share = (k: "gravel" | "silt" | "algae", depth: number, slope = 0) => spots.reduce((a, s) => a + groundMix(s.x, s.z, depth, slope)[k], 0) / spots.length;
  it("every share is between none and all", () => {
    for (const s of spots) for (const d of [0.2, 2, 6, 12]) for (const v of Object.values(groundMix(s.x, s.z, d, 0.4))) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it("deep water collects silt, slopes shed it and show gravel, algae need light", () => {
    expect(share("silt", 9)).toBeGreaterThan(share("silt", 1) + 0.3);
    expect(share("gravel", 3, 0.5)).toBeGreaterThan(share("gravel", 3, 0) + 0.1);
    expect(share("algae", 9)).toBeLessThan(0.02);
    expect(share("algae", 1.5)).toBeGreaterThan(0.1);
  });
  it("is patchy, not the same everywhere, and has no jumps", () => {
    const v = spots.map((s) => groundMix(s.x, s.z, 2.5, 0.05).gravel);
    expect(Math.max(...v)).toBeGreaterThan(0.85);
    expect(Math.min(...v)).toBeLessThan(0.05);
    for (const s of spots.slice(0, 200)) expect(Math.abs(groundMix(s.x, s.z, 2.5, 0).gravel - groundMix(s.x + 0.05, s.z, 2.5, 0).gravel)).toBeLessThan(0.15);
  });
  it("has a tile size for every layer, and a stand-in texture until the real ones are painted", () => {
    expect(GROUND_TILE_M).toHaveLength(Object.keys(GROUND).length);
    const u = groundUniforms();
    for (const t of [u.uGroundColor.value, u.uGroundRelief.value]) expect((t as THREE.DataArrayTexture).image.depth).toBe(GROUND_TILE_M.length);
  });
});

describe("painting the ground", () => {
  /** A renderer that only writes down what it is asked to do. */
  const recorder = () => {
    const log: string[] = [], programs = new Set<string>();
    let target: THREE.RenderTarget | null = null;
    const each = (s: THREE.Object3D, f: (m: THREE.ShaderMaterial) => void): void => s.traverse((o) => [(o as THREE.Mesh).material ?? []].flat().forEach((m) => f(m as THREE.ShaderMaterial)));
    const r = {
      capabilities: { getMaxAnisotropy: () => 4 },
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => target,
      setRenderTarget: (t: THREE.RenderTarget | null) => void (target = t),
      compile: (s: THREE.Scene) => (log.push("compile"), each(s, (m) => programs.add(m.fragmentShader))),
      render: (s: THREE.Scene) => (log.push("draw"), each(s, (m) => expect(programs.has(m.fragmentShader), "drawn with a program that was not started").toBe(true))),
    };
    return { log, programs, r: r as unknown as THREE.WebGLRenderer };
  };
  it("starts all its shaders at once and draws nothing until asked, so they compile while the lake is built", () => {
    const { log, programs, r } = recorder(), u = groundUniforms(), before = u.uGroundColor.value;
    const job = startGround(r, u, "low");
    expect(log).toEqual(["compile"]);
    expect(programs.size).toBe(GROUND_TILE_M.length + 2); // one a layer, one for colours, one for relief
    expect(u.uGroundColor.value).toBe(before);
    job.paint();
    expect(log.filter((l) => l === "draw")).toHaveLength(GROUND_TILE_M.length * 3);
    expect(u.uGroundColor.value).not.toBe(before);
    expect(r.getRenderTarget()).toBeNull();
    const n = log.length;
    job.paint(); // once is enough
    expect(log).toHaveLength(n);
    job.dispose();
  });
  it("keeps its shaders small: random numbers come from a texture, not from a hash written out hundreds of times", () => {
    const { programs, r } = recorder();
    startGround(r, groundUniforms(), "low");
    for (const p of programs) expect(p).not.toMatch(/uvec|>>|sin\(dot/);
  });
  it("can be thrown away before it was painted", () => {
    const { log, r } = recorder(), job = startGround(r, groundUniforms(), "low");
    job.dispose();
    job.paint();
    expect(log).toEqual(["compile"]);
  });
});

describe("stones and reeds", () => {
  it("a stone is closed and smooth-shaded: neighbouring faces share their corners", () => {
    for (const v of [0, 1, 2]) {
      const g = stoneGeometry(v, 2);
      expect(g.index!.count / 3).toBeGreaterThan(g.attributes.position!.count * 1.8); // a closed mesh has about 2 faces a corner
      g.computeBoundingBox();
      const s = g.boundingBox!.getSize(new THREE.Vector3());
      expect(s.y).toBeLessThan(Math.max(s.x, s.z)); // lies flat
      expect(Array.from(g.attributes.normal!.array).every(Number.isFinite)).toBe(true);
    }
  });
  it("a reed closes round itself at the foot, so it stands in the bed like a stalk and not like a strip of paper", () => {
    const g = bladeGeometry(8), p = g.attributes.position!;
    const at = (lo: number, hi: number) => Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) >= lo && p.getY(i) <= hi);
    const size = (ids: number[], k: 0 | 2) => Math.max(...ids.map((i) => p.getComponent(i, k))) - Math.min(...ids.map((i) => p.getComponent(i, k)));
    const foot = at(0, 0.001);
    expect(size(foot, 0)).toBeLessThan(size(at(0.24, 0.26), 0) * 0.45); // narrow
    expect(size(foot, 2) / size(foot, 0)).toBeGreaterThan(0.7); // and as deep as it is wide
  });
  it("a reed blade is folded along its middle, narrows to a point and leans over at the top", () => {
    const g = bladeGeometry(8);
    const p = g.attributes.position!;
    const widthAt = (lo: number, hi: number): number => {
      const xs = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) >= lo && p.getY(i) <= hi).map((i) => Math.abs(p.getX(i)));
      return Math.max(...xs);
    };
    expect(widthAt(0.2, 0.4)).toBeGreaterThan(widthAt(0.8, 0.9) * 1.5);
    expect(widthAt(0.99, 1.1)).toBeLessThan(0.003);
    const top = Array.from({ length: p.count }, (_, i) => i).filter((i) => p.getY(i) > 0.9);
    expect(Math.max(...top.map((i) => Math.abs(p.getZ(i))))).toBeGreaterThan(0.08);
  });
});
