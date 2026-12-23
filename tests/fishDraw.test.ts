import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/sim/params";
import { presetSettings } from "../src/sim/settings";
import { Simulation } from "../src/sim/simulation";
import type { PreyState } from "../src/sim/prey";
import { buildFish } from "../src/render/fish";
import { drawnBedY } from "../src/render/bedGrid";
import { buildTerrain } from "../src/render/terrain";
import { STAND } from "../src/sim/crawlerLife";
import type { WaterId } from "../src/sim/waters";
import { seededRng, type RenderCtx } from "../src/render/ctx";
import { createWaterUniforms } from "../src/render/water";

/** A player and one roach beside it, drawn without a GPU. */
function stage(map: WaterId = "lake") {
  const sim = new Simulation({ seed: 3, settings: { ...presetSettings("natural", "permadeath", defaultParams), map, big: true, chill: true, rivalCount: 2 } });
  const pl = sim.addPlayer(40);
  sim.arcade = true;
  const scene = new THREE.Scene();
  const ctx = { scene, camera: new THREE.PerspectiveCamera(), renderer: {}, sim, gfx: { style: "realistic", quality: "high", qualityChosen: true }, uTime: { value: 0 }, water: createWaterUniforms(8), rng: (salt: number) => seededRng(salt) } as unknown as RenderCtx;
  const fish = buildFish(ctx, new THREE.Texture());
  const roach = sim.prey.find((f) => f.kind === "roach")!;
  sim.prey.splice(0, sim.prey.length, roach);
  Object.assign(roach, { lengthCm: 15, alert: 0, fleeTime: 0 });
  roach.pos = { x: pl.pos.x + 0.5, y: pl.pos.y, z: pl.pos.z };
  const mesh = scene.getObjectByName("roach near") as THREE.InstancedMesh;
  const attr = (m: THREE.Mesh, name: string): number[] => [0, 1, 2, 3].map((k) => m.geometry.getAttribute(name).getComponent(0, k));
  const m4 = new THREE.Matrix4();
  return {
    sim, pl, roach, scene, mesh, attr, ctx,
    /** which way the drawn roach points, on the ground plane */
    nose: (): THREE.Vector3 => (mesh.getMatrixAt(0, m4), new THREE.Vector3(1, 0, 0).transformDirection(m4)),
    run(seconds: number, each?: (f: PreyState) => void): void {
      for (let i = 0; i < seconds * 60; i++) {
        each?.(roach);
        ctx.uTime.value += 1 / 60;
        fish.update(pl);
      }
    },
  };
}

describe("fish as drawn", () => {
  it("a roach that stops keeps facing the way it swam", () => {
    const s = stage();
    s.run(1, (f) => (f.vel = { x: 0, y: 0, z: -0.4 }));
    expect(s.nose().z).toBeLessThan(-0.95);
    s.run(1, (f) => (f.vel = { x: 0, y: 0, z: 0 }));
    expect(s.nose().z).toBeLessThan(-0.95);
  });
  it("each fish has its own beat: a resting rival does not wag with a sprinting player", () => {
    const s = stage();
    const rival = s.sim.pikes.find((p) => p !== s.pl)!;
    s.pl.speed = 1.6;
    rival.speed = 0;
    s.run(0.1);
    const meshes = s.scene.children.filter((o) => o.name === "player pike" || o.name === "pike") as THREE.Mesh[];
    const player = meshes.find((m) => m.name === "player pike")!;
    const other = meshes.find((m) => m.name === "pike" && m.position.distanceTo(new THREE.Vector3(rival.pos.x, rival.pos.y, rival.pos.z)) < 1e-6)!;
    const before = [player, other].map((m) => s.attr(m, "aMotion")[0]!);
    s.run(0.2);
    const [fast, slow] = [player, other].map((m, i) => (s.attr(m, "aMotion")[0]! - before[i]! + 8 * Math.PI) % (8 * Math.PI));
    expect(fast!).toBeGreaterThan(slow! * 2.5);
    expect(s.attr(player, "aMotion")[1]!).toBeGreaterThan(s.attr(other, "aMotion")[1]! * 2);
  });
  it("a river fish that holds its place faces the current and keeps swimming", () => {
    const s = stage("river");
    const w = s.sim.world;
    let spot = { x: 0, z: 0, c: 0 };
    for (let x = -60; x < 60; x += 2) {
      const z = w.centreZ(x), c = w.currentAt(x, -0.4, z);
      if (Math.hypot(c.x, c.z) > spot.c) spot = { x, z, c: Math.hypot(c.x, c.z) };
    }
    expect(spot.c).toBeGreaterThan(0.3);
    s.roach.pos = { x: spot.x, y: -0.4, z: spot.z };
    const c = w.currentAt(spot.x, -0.4, spot.z);
    s.run(1.5, (f) => (f.vel = { x: -c.x, y: 0, z: -c.z })); // what it swims through the water (stepPrey)
    const n = s.nose();
    expect((n.x * c.x + n.z * c.z) / spot.c).toBeLessThan(-0.95);
    expect(s.attr(s.mesh, "aMotion")[1]!).toBeGreaterThan(0.3);
  });
  it("a strike throws the player's jaws open and they shut again", () => {
    const s = stage();
    s.pl.burstTimeLeft = 0.4;
    s.run(0.2);
    const pike = s.scene.getObjectByName("player pike") as THREE.Mesh;
    expect(s.attr(pike, "aFins")[3]!).toBeGreaterThan(0.8);
    s.pl.burstTimeLeft = 0;
    s.run(0.5);
    expect(s.attr(pike, "aFins")[3]!).toBeLessThan(0.05);
  });
  it("shadow and outline take the same pose as the fish", () => {
    const s = stage();
    s.run(0.1);
    const pike = s.scene.getObjectByName("player pike") as THREE.Mesh;
    const hull = pike.children.find((c) => c.name === "pike outline") as THREE.Mesh;
    expect(hull.geometry.getAttribute("aMotion")).toBe(pike.geometry.getAttribute("aMotion"));
    expect((s.scene.getObjectByName("roach near outline") as THREE.Mesh).geometry).toBe(s.mesh.geometry);
    for (const m of [pike, s.mesh]) expect(m.customDepthMaterial!.customProgramCacheKey()).toContain("swim");
  });
  it("the bed's height as drawn is known exactly, and nothing small vanishes into it where it lies above the simulated one", () => {
    const s = stage("valley"), w = s.sim.world; // the old river bed has steep sides
    buildTerrain(s.ctx);
    const bed = s.scene.getObjectByName("lakebed") as THREE.Mesh;
    bed.updateMatrixWorld();
    const steep: { x: number; z: number }[] = [];
    for (let i = 0; steep.length < 12 && i < 20000; i++) {
      const x = ((i * 0.618034) % 1 - 0.5) * w.size * 0.9, z = w.centreZ(x) + ((i * 0.324718) % 1 - 0.5) * 2 * w.halfWidth(x);
      if (w.inWater(x, z) && w.depthAt(x, z) > 0.5 && drawnBedY(w, x, z) - w.bottomY(x, z) > 0.06) steep.push({ x, z });
    }
    expect(steep.length).toBe(12);
    const ray = new THREE.Raycaster();
    for (const p of steep) {
      ray.set(new THREE.Vector3(p.x, 5, p.z), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(bed)[0]!.point.y).toBeCloseTo(drawnBedY(w, p.x, p.z), 3);
    }
    // a hatchling, a fry of another kind and a crayfish, all resting on the simulated bed
    s.pl.lengthCm = 1.4;
    const cray = s.sim.prey[0]!;
    const crawler = structuredClone(cray);
    Object.assign(crawler, { id: 999, kind: "nobleCrayfish", lengthCm: 9 });
    s.sim.prey.push(crawler);
    s.roach.lengthCm = 3;
    const m4 = new THREE.Matrix4();
    for (const p of steep) {
      const floor = w.bottomY(p.x, p.z), top = drawnBedY(w, p.x, p.z);
      for (const f of [s.pl, s.roach]) f.pos = { x: p.x, y: floor + 0.01, z: p.z };
      crawler.pos = { x: p.x, y: floor + 0.09 * STAND, z: p.z };
      s.run(1 / 60);
      expect((s.scene.getObjectByName("player pike") as THREE.Mesh).position.y).toBeGreaterThan(top);
      s.mesh.getMatrixAt(0, m4);
      expect(m4.elements[13]).toBeGreaterThan(top);
      const crays = s.scene.children.filter((o) => o instanceof THREE.InstancedMesh && o.count > 0 && /cray/i.test(o.name)) as THREE.InstancedMesh[];
      expect(crays.length).toBeGreaterThan(0);
      crays[0]!.getMatrixAt(0, m4);
      expect(m4.elements[13]).toBeCloseTo(top, 2);
    }
  });
});
