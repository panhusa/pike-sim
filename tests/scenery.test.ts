import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { groundMix } from "../src/render/groundTextures";
import { STYLES } from "../src/render/waterStyle";
import { absorptionColor, createWaterUniforms, waterLook } from "../src/render/water";
import { wallGeometry } from "../src/render/masonry";
import { buildScenery } from "../src/render/scenery";
import { buildPlants } from "../src/render/plants";
import { placeShore } from "../src/render/shore";
import { seededRng, type RenderCtx } from "../src/render/ctx";
import type { Environment } from "../src/sim/environment";
import { defaultParams } from "../src/sim/params";
import { presetSettings } from "../src/sim/settings";
import { Simulation } from "../src/sim/simulation";
import { Rng } from "../src/sim/math";
import { WATER_IDS, type WaterId } from "../src/sim/waters";
import { matDepth, World } from "../src/sim/world";

const NEW = WATER_IDS.filter((id) => id !== "lake" && id !== "river");
const water = (id: WaterId): World => new World(defaultParams.world, 7919, id, true);
const noon = { light: 1, season: "spring", visibilityM: 6 } as Environment;

/** A scene with only the scenery of a water in it. */
function stage(id: WaterId, quality: "low" | "high" = "high"): { ctx: RenderCtx; meshes: THREE.Mesh[]; w: World; part: ReturnType<typeof buildScenery> } {
  const sim = new Simulation({ seed: 1, settings: { ...presetSettings("natural", "permadeath", defaultParams), map: id, big: true, chill: true, rivalCount: 0 } });
  const scene = new THREE.Scene();
  const ctx = { scene, camera: new THREE.PerspectiveCamera(), renderer: {}, sim, gfx: { style: "realistic", quality, qualityChosen: true }, uTime: { value: 0 }, water: createWaterUniforms(8), rng: (salt: number) => seededRng(salt) } as unknown as RenderCtx;
  const part = buildScenery(ctx);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
  return { ctx, meshes, w: sim.world, part };
}
/** Every vertex of a mesh in the world; of all instances. */
function* points(m: THREE.Mesh): Generator<THREE.Vector3> {
  const p = m.geometry.attributes.position!, v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  m.updateMatrixWorld();
  const n = m instanceof THREE.InstancedMesh ? m.count : 1;
  for (let k = 0; k < n; k++) {
    if (m instanceof THREE.InstancedMesh) m.getMatrixAt(k, m4);
    else m4.identity();
    for (let i = 0; i < p.count; i++) yield v.fromBufferAttribute(p, i).applyMatrix4(m4).applyMatrix4(m.matrixWorld);
  }
}
const named = (list: THREE.Mesh[], name: string): THREE.Mesh[] => list.filter((m) => m.name.startsWith(name) && !m.name.endsWith("far"));

describe("the colours of the waters", () => {
  const day = (id: WaterId) => waterLook(noon, "realistic", id);
  it("each has its own; the lake's stay what they were", () => {
    expect(waterLook(noon, "realistic", "lake")).toEqual(waterLook(noon, "realistic"));
    expect(STYLES.river.shallow).toBe(STYLES.lake.shallow);
    const seen = NEW.map((id) => day(id).shallow.map((c) => c.toFixed(2)).join());
    expect(new Set(seen).size).toBe(NEW.length);
  });
  it("the tarn is brown, the pit blue-green, and every one is darker below and at night", () => {
    const [r, g, b] = day("tarn").shallow;
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b * 1.5);
    const pit = day("pit").shallow;
    expect(pit[2]).toBeGreaterThan(pit[0] * 1.25);
    const sum = (c: number[]): number => c.reduce((s, v) => s + v, 0);
    for (const id of WATER_IDS) {
      expect(sum(day(id).deep)).toBeLessThan(sum(day(id).shallow) * 0.75);
      expect(sum(waterLook({ ...noon, light: 0.04 }, "realistic", id).shallow)).toBeLessThan(sum(day(id).shallow) * 0.8);
    }
  });
  it("by day no water is so black that its fish cannot be made out in the depths", () => {
    const seen = (id: WaterId, share: number): number => {
      const deepest = water(id).maxDepth, c = absorptionColor(deepest * share, day(id), deepest);
      const { r, g, b } = new THREE.Color().setRGB(...c, THREE.SRGBColorSpace);
      return 0.21 * r + 0.72 * g + 0.07 * b;
    };
    for (const id of WATER_IDS) for (const share of [0.5, 1]) expect(seen(id, share), `${id}, ${share} of the way down`).toBeGreaterThan(seen("lake", share) * 0.45);
  });
  it("brown water swallows blue first, clear water red", () => {
    expect(STYLES.tarn.takes[2]).toBeGreaterThan(STYLES.tarn.takes[0]);
    expect(STYLES.lake.takes).toEqual([1.35, 1, 1.08]);
    expect(STYLES.pit.takes[0]).toBeGreaterThan(STYLES.pit.takes[2]);
  });
});

describe("the ground of the waters", () => {
  it("stones in the stream, mud in the canal, peat in the tarn, sand in the great river", () => {
    const share = (id: WaterId): Record<"gravel" | "silt" | "sand", number> => {
      const w = water(id), r = new Rng(2);
      let gravel = 0, silt = 0, sand = 0, n = 0;
      while (n < 800) {
        const { x, z } = w.scatter(r), d = w.depthAt(x, z);
        if (d <= 0) continue;
        const m = groundMix(x, z, d, 0.1, STYLES[id].ground);
        gravel += m.gravel;
        silt += m.silt * (1 - m.gravel);
        sand += (1 - m.silt) * (1 - m.gravel);
        n++;
      }
      return { gravel: gravel / n, silt: silt / n, sand: sand / n };
    };
    expect(share("stream").gravel).toBeGreaterThan(0.6);
    expect(share("canal").silt).toBeGreaterThan(0.6);
    expect(share("tarn").silt).toBeGreaterThan(0.8);
    expect(share("bigriver").sand).toBeGreaterThan(0.45);
  });
});

describe("what stands in the waters is drawn where the fish bump into it", () => {
  it("nothing on the lake and the river of old", () => {
    for (const id of ["lake", "river"] as const) expect(stage(id).meshes.length).toBe(0);
  });
  it.each(["stream", "pit", "bigriver"] as WaterId[])("boulders of the %s fill their collision ball and do not reach far out of it", (id) => {
    const { meshes, w } = stage(id), rocks = w.solids.filter((s) => s.kind === "rock"), drawn = named(meshes, "boulders") as THREE.InstancedMesh[];
    expect(drawn.reduce((s, m) => s + m.count, 0)).toBe(w.solids.filter((s) => s.kind === "rock" || s.kind === "ridge").length);
    const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
    let checked = 0;
    for (const m of drawn)
      for (let k = 0; k < m.count; k += 3) {
        m.getMatrixAt(k, m4);
        const at = new THREE.Vector3().setFromMatrixPosition(m4), s = w.solids.find((o) => Math.hypot(o.x - at.x, o.z - at.z) < 0.01)!;
        if (s.kind !== "rock") continue;
        const p = m.geometry.attributes.position!;
        let out = 0, mean = 0, n = 0;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m4);
          if (v.y < s.y - s.r * 0.4) continue; // in the bed
          const d = Math.hypot(v.x - s.x, v.y - s.y, v.z - s.z) / s.r;
          out = Math.max(out, d);
          mean += d;
          n++;
        }
        expect(out).toBeLessThan(1.3);
        expect(mean / n).toBeGreaterThan(0.72);
        expect(mean / n).toBeLessThan(1.1);
        checked++;
      }
    expect(checked).toBeGreaterThan(3);
  });
  it("walls and trees stand on the bed and end where they stop a fish", () => {
    const { meshes, w } = stage("valley");
    const walls = w.solids.filter((o) => o.kind === "wall");
    expect(walls.length).toBeGreaterThan(40);
    let count = 0;
    for (const s of walls) {
      const m = new THREE.Mesh(wallGeometry(w, s));
      count += m.geometry.attributes.position!.count;
      let top = -Infinity, low = Infinity;
      for (const v of points(m)) {
        const dx = v.x - s.x, dz = v.z - s.z, c = Math.cos(s.yaw), n = Math.sin(s.yaw);
        expect(Math.abs(dx * c + dz * n)).toBeLessThan(s.half + 0.05);
        expect(Math.abs(dz * c - dx * n)).toBeLessThan(s.r + 0.05);
        top = Math.max(top, v.y);
        low = Math.min(low, v.y);
      }
      expect(Math.abs(top - s.y)).toBeLessThan(0.08);
      expect(low).toBeLessThan(w.bottomY(s.x, s.z));
    }
    expect(named(meshes, "walls")[0]!.geometry.attributes.position!.count).toBe(count);
    const trunks = named(meshes, "drowned") as THREE.InstancedMesh[], stumps = named(meshes, "stumps") as THREE.InstancedMesh[];
    expect(trunks.reduce((s, m) => s + m.count, 0) + stumps.reduce((s, m) => s + m.count, 0)).toBe(w.solids.filter((s) => s.kind === "tree").length);
    expect(stumps[0]!.count).toBeGreaterThan(20);
  });
  it("moss banks hang down as far as the fish have to stay below them", () => {
    const { meshes, w } = stage("tarn"), banks = named(meshes, "moss banks");
    expect(banks.length).toBeGreaterThan(0);
    let n = 0;
    for (const m of banks) for (const v of points(m)) {
      if (v.y > -0.06 || n > 20000) continue;
      n++;
      const roof = w.roofAt(v.x, v.z);
      expect(-v.y).toBeLessThan(roof + 0.12);
    }
    expect(n).toBeGreaterThan(2000);
    const r = w.reeds.find((o) => o.mat)!;
    expect(matDepth(r, r.x, r.z)).toBeCloseTo(r.height, 6);
  });
  it("the canal has masonry along its walled stretches, up out of the water, and its junk on the bed", () => {
    const { meshes, w } = stage("canal");
    const quay = named(meshes, "quay")[0]!;
    let above = 0, deepest = 0;
    for (const v of points(quay)) {
      if (Math.abs(v.x) < w.size / 2 - 8) expect(Math.abs(w.edgeDist(v.x, v.z))).toBeLessThan(1);
      above = Math.max(above, v.y);
      deepest = Math.min(deepest, v.y);
    }
    expect(above).toBeGreaterThan(0.4);
    expect(deepest).toBeLessThan(-1.8);
    const junk = named(meshes, "junk") as THREE.InstancedMesh[];
    expect(junk.reduce((s, m) => s + m.count, 0)).toBe(w.junk.length);
    for (const m of junk) for (let k = 0; k < m.count; k++) {
      const m4 = new THREE.Matrix4();
      m.getMatrixAt(k, m4);
      const at = new THREE.Vector3().setFromMatrixPosition(m4);
      expect(Math.abs(at.y - w.bottomY(at.x, at.z))).toBeLessThan(0.45);
    }
  });
  it("faces outward: no wall, stone or tree is lit from within", () => {
    for (const id of ["stream", "valley", "tarn", "canal"] as WaterId[])
      for (const m of stage(id).meshes) {
        const g = m.geometry.clone();
        if (m instanceof THREE.InstancedMesh && !m.name.endsWith("far")) g.applyMatrix4(new THREE.Matrix4().fromArray(m.instanceMatrix.array)); // in its true size
        else if (m instanceof THREE.InstancedMesh) g.applyMatrix4(new THREE.Matrix4().makeScale(0.17, m.name.startsWith("drowned") ? 4.5 : 0.17, 0.17));
        const p = g.attributes.position!, nor = g.attributes.normal!, idx = g.index;
        const [a, b, c, n] = [0, 0, 0, 0].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
        let agree = 0, all = 0;
        const count = idx ? idx.count : p.count;
        for (let t = 0; t < count; t += 3 * Math.max(1, Math.floor(count / 3 / 400))) {
          const [i, j, k] = [0, 1, 2].map((o) => (idx ? idx.getX(t + o) : t + o)) as [number, number, number];
          a.fromBufferAttribute(p, i);
          b.fromBufferAttribute(p, j).sub(a);
          c.fromBufferAttribute(p, k).sub(a);
          b.cross(c);
          if (b.lengthSq() < 1e-14) continue;
          n.fromBufferAttribute(nor, i);
          all++;
          if (b.dot(n) > 0) agree++;
        }
        expect(agree / all, `${id}: ${m.name}`).toBeGreaterThan(0.93);
      }
  });
  it("is cleared away again", () => {
    for (const id of NEW) {
      const s = stage(id);
      s.part.update({ x: 0, z: 0, radius: 20 });
      s.part.dispose();
      expect(s.ctx.scene.children.length).toBe(0);
    }
  });
});

describe("what grows in and round them", () => {
  const plants = (id: WaterId) => {
    const s = stage(id);
    const p = buildPlants(s.ctx);
    const find = (name: string): THREE.InstancedMesh => s.ctx.scene.getObjectByName(name) as THREE.InstancedMesh;
    return { ...s, p, find };
  };
  it("no lilies in the stream, plenty in the oxbow; no reed grows out of a moss bank", () => {
    expect(plants("stream").p.padSpots.length).toBe(0);
    expect(plants("oxbow").p.padSpots.length).toBeGreaterThan(400);
    const t = plants("tarn"), blades = t.find("reed blades"), real = t.w.reeds.filter((r) => !r.mat), m4 = new THREE.Matrix4();
    for (let i = 0; i < blades.count; i += 5) {
      blades.getMatrixAt(i, m4);
      const [x, z] = [m4.elements[12]!, m4.elements[14]!];
      expect(real.some((r) => Math.hypot(r.x - x, r.z - z) < r.radius + 0.1)).toBe(true);
    }
  });
  it("weed in a current streams away with it, and stands up in still water", () => {
    const lean = (id: WaterId): number => {
      const s = plants(id), weeds = s.find("weed fronds"), m4 = new THREE.Matrix4(), up = new THREE.Vector3();
      let along = 0, n = 0;
      for (let i = 0; i < weeds.count; i += 3) {
        weeds.getMatrixAt(i, m4);
        up.setFromMatrixColumn(m4, 1).normalize();
        along += up.x;
        n++;
      }
      return along / n;
    };
    expect(lean("stream")).toBeGreaterThan(0.35);
    expect(Math.abs(lean("oxbow"))).toBeLessThan(0.05);
  });
  it("each shore has its own trees, all of them on land", () => {
    for (const id of NEW) {
      const w = water(id), items = placeShore(w, seededRng(1));
      expect(items.length, id).toBeGreaterThan(300);
      for (const t of items) expect(w.edgeDist(t.x, t.z)).toBeLessThan(0);
    }
    const share = (id: WaterId, kinds: string[]): number => {
      const items = placeShore(water(id), seededRng(1)).filter((t) => t.height > 5);
      return items.filter((t) => kinds.includes(t.kind)).length / items.length;
    };
    expect(share("tarn", ["spruce", "pine", "fir"])).toBeGreaterThan(0.6);
    expect(share("oxbow", ["willow", "alder", "birch"])).toBeGreaterThan(0.6);
  });
});
