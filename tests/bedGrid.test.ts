import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { bedGrid, drawnBedY, groundY } from "../src/render/bedGrid";
import { bedGeometry, groundCoords } from "../src/render/terrain";
import { CULL_STEP, ColumnCull } from "../src/render/cull";
import { defaultParams } from "../src/sim/params";
import { Rng } from "../src/sim/math";
import { WATER_IDS, type WaterId } from "../src/sim/waters";
import { World } from "../src/sim/world";

const water = (id: WaterId, seed = 1): World => new World(defaultParams.world, seed * 7919, id, true);
const CHANNELS = WATER_IDS.filter((id) => water(id).channel);

describe.each(WATER_IDS)("the bed of the %s as drawn", (id) => {
  const w = water(id), g = bedGrid(w), half = w.size / 2;
  it("covers the whole square, without folds", () => {
    for (const [i, x] of [[0, -half], [g.nx, half]] as const) expect(g.x(i)).toBeCloseTo(x, 4);
    for (let i = 0; i <= g.nx; i++) {
      expect(g.z(i, 0)).toBeCloseTo(-half, 4);
      expect(g.z(i, g.nz)).toBeCloseTo(half, 4);
      for (let j = 1; j <= g.nz; j++) expect(g.z(i, j)).toBeGreaterThan(g.z(i, j - 1) + 0.004);
    }
  });
  it("lies close to the bed the fish swim over", () => {
    const r = new Rng(3), off: number[] = [];
    while (off.length < 1500) {
      const { x, z } = w.scatter(r);
      if (w.edgeDist(x, z) > 1.2) off.push(Math.abs(drawnBedY(w, x, z) - w.bottomY(x, z)));
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length * 0.95)]!).toBeLessThan(0.07);
    expect(off[off.length - 1]!).toBeLessThan(0.4);
  });
  it("is where drawnBedY says it is", () => {
    const geo = bedGeometry(w), mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const r = new Rng(4), ray = new THREE.Raycaster();
    for (let k = 0; k < 12; k++) {
      const x = r.range(-0.48, 0.48) * w.size, z = w.channel && k % 3 ? w.centreZ(x) + r.range(-1.4, 1.4) * w.halfWidth(x) : r.range(-0.48, 0.48) * w.size;
      ray.set(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(mesh)[0]!.point.y).toBeCloseTo(drawnBedY(w, x, z), 3);
    }
    expect(geo.index!.count).toBe(g.nx * g.nz * 6);
    // faces up
    geo.computeVertexNormals();
    for (let k = 0; k < 50; k++) expect(geo.attributes.normal!.getY(Math.floor(r.range(0, geo.attributes.normal!.count)))).toBeGreaterThan(0);
  });
  it("carries its pattern down steep sides at its true size", () => {
    const uv = groundCoords(w);
    for (let i = 0; i <= g.nx; i += 7)
      for (let j = 0; j < g.nz; j++) {
        const a = i * (g.nz + 1) + j, d = uv[a * 2 + 3]! - uv[a * 2 + 1]!, flat = g.z(i, j + 1) - g.z(i, j);
        expect(uv[a * 2]).toBeCloseTo(g.x(i), 3);
        expect(d).toBeCloseTo(w.channel ? Math.hypot(flat, g.y(i, j + 1) - g.y(i, j)) : flat, 2);
      }
  });
});

describe.each(CHANNELS)("the banks of the %s", (id) => {
  it("follow the shore: a row of the grid runs along each waterline", () => {
    const w = water(id), g = bedGrid(w);
    let off = 0, n = 0;
    for (let i = 0; i <= g.nx; i++) {
      const x = g.x(i);
      if (Math.abs(x) > w.size / 2 - 12) continue;
      let best = Infinity;
      for (let j = 0; j <= g.nz; j++) best = Math.min(best, Math.abs(w.edgeDist(x, g.z(i, j))));
      off += best;
      n++;
    }
    expect(off / n).toBeLessThan(0.02);
  });
  it("cost no more than the lake's: only the stretch around the camera is drawn", () => {
    const w = water(id), g = bedGrid(w), geo = bedGeometry(w), cull = new ColumnCull(geo, g);
    cull.update({ x: 5, z: 0, radius: 25 });
    const { start, count } = geo.drawRange, per = g.nz * 6;
    expect(g.x(start / per)).toBeLessThan(5 - 25 - CULL_STEP + 0.01);
    expect(g.x((start + count) / per)).toBeGreaterThan(5 + 25 + CULL_STEP - 0.01);
    expect(count / 3).toBeLessThan(26000);
    cull.update({ x: 5, z: 0, radius: Infinity });
    expect(geo.drawRange.count / 3).toBeLessThan(110000);
  });
});

it("land and bed meet at the waterline", () => {
  for (const id of WATER_IDS) {
    const w = water(id);
    for (let i = 0; i < 200; i++) {
      const { x, z } = w.scatter(new Rng(i + 1)), d = w.inward(x, z), e = w.edgeDist(x, z);
      const at = { x: x - d.x * e, z: z - d.z * e };
      if (Math.abs(w.edgeDist(at.x, at.z)) < 0.02) expect(Math.abs(groundY(w, at.x, at.z)), id).toBeLessThan(0.3);
    }
  }
});
