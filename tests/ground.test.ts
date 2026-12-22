import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GROUND, GROUND_TILE_M, groundMix, groundUniforms } from "../src/render/groundTextures";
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
