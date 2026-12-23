import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { groundY } from "../src/render/bedGrid";
import { seededRng, type RenderCtx } from "../src/render/ctx";
import { buildExtras } from "../src/render/extras";
import { boatShadow } from "../src/render/shadows";
import { createWaterUniforms } from "../src/render/water";
import { defaultParams } from "../src/sim/params";
import { presetSettings } from "../src/sim/settings";
import { Simulation } from "../src/sim/simulation";
import { WATER_IDS, WATERS, type WaterId } from "../src/sim/waters";
import { anglerText } from "../src/ui/anglerText";

/** A water with somebody fishing in it, drawn. */
function stage(id: WaterId) {
  const sim = new Simulation({ seed: 4, settings: { ...presetSettings("natural", "permadeath", defaultParams), map: id, big: true, chill: true, rivalCount: 0 } });
  sim.arcade = true;
  sim.extras.summonAngler(0);
  for (let i = 0; i < 3000 && sim.extras.angler?.lure.state !== "retrieve"; i++) sim.extras.step(sim, 0.1);
  const scene = new THREE.Scene();
  const ctx = { scene, camera: new THREE.PerspectiveCamera(), renderer: {}, sim, gfx: { style: "realistic", quality: "high", qualityChosen: true }, uTime: { value: 0 }, water: createWaterUniforms(8), rng: (salt: number) => seededRng(salt) } as unknown as RenderCtx;
  buildExtras(ctx).update(1);
  scene.updateMatrixWorld(true);
  const box = (name: string): THREE.Box3 | null => {
    const o = scene.getObjectByName(name);
    return o?.visible ? new THREE.Box3().setFromObject(o, true) : null;
  };
  return { sim, w: sim.world, a: sim.extras.angler!, scene, box, rod: scene.getObjectByName("rod")! };
}

describe("the angler as drawn", () => {
  it.each(WATER_IDS)("%s: afloat in a boat, or standing on the bank with no boat about", (id) => {
    const { w, a, box, rod } = stage(id), who = box("angler")!, boat = box("boat");
    expect(who.isEmpty()).toBe(false);
    if (WATERS[id].bank) {
      expect(boat).toBeNull();
      const ground = groundY(w, a.boat.x, a.boat.z);
      expect(Math.abs(who.min.y - ground), "feet on the ground").toBeLessThan(0.12);
      expect(who.max.y - ground, "as tall as a person").toBeGreaterThan(1.6);
      expect(who.max.y - ground).toBeLessThan(2.05);
    } else {
      expect(boat!.min.y, "the hull is in the water").toBeLessThan(-0.05);
      expect(boat!.max.y).toBeGreaterThan(0.1);
      expect(who.min.y, "sits above the bottom of the boat").toBeGreaterThan(-0.15);
      expect(who.max.y).toBeLessThan(1.6);
    }
    expect(Math.abs((who.min.x + who.max.x) / 2 - a.boat.x), "where the simulation has it").toBeLessThan(1.3);
    expect(who.distanceToPoint(rod.position), "holds the rod").toBeLessThan(0.15);
  });
  it("is built like a person: broader than deep, and broadest at the shoulders", () => {
    const { a, w, scene } = stage("stream"), who = scene.getObjectByName("angler")!, foot = groundY(w, a.boat.x, a.boat.z);
    const back = who.matrixWorld.clone().invert();
    // how deep and how wide the figure is where the level at height h cuts it, `reach` leaving out what is held in front
    const cut = (h: number, reach: number): [number, number] => {
      const box = new THREE.Box3(), at = [0, 1, 2].map(() => new THREE.Vector3());
      who.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const p = o.geometry.attributes.position!, idx = o.geometry.index, n = idx ? idx.count : p.count;
        for (let t = 0; t < n; t += 3) {
          at.forEach((v, k) => v.fromBufferAttribute(p, idx ? idx.getX(t + k) : t + k).applyMatrix4(o.matrixWorld));
          at.forEach((v, k) => {
            const u = at[(k + 1) % 3]!, share = (foot + h - v.y) / (u.y - v.y);
            if (!(share >= 0 && share <= 1)) return;
            const q = v.clone().lerp(u, share).applyMatrix4(back);
            if (Math.abs(q.x) < reach) box.expandByPoint(q.setY(0));
          });
        }
      });
      return [box.max.x - box.min.x, box.max.z - box.min.z];
    };
    const [deep, wide] = cut(0.95, 1), shoulders = cut(1.37, 0.16)[1];
    expect(deep, "a belly, not a barrel").toBeLessThan(wide * 0.8);
    expect(wide).toBeGreaterThan(0.3);
    expect(shoulders).toBeGreaterThan(wide * 1.2);
    expect(shoulders).toBeLessThan(0.62);
  });
  it("the boat is open, dry inside, and the angler sits in it", () => {
    const { scene } = stage("lake"), boat = scene.getObjectByName("boat")!, ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
    // the first thing met from above, at a place along the boat (m from its middle, bow first) and across it
    const top = (along: number, across: number): number | null => {
      const from = boat.localToWorld(new THREE.Vector3(along, 0, across)).setY(3);
      ray.set(from, down);
      const hit = ray.intersectObject(boat, true)[0];
      return hit ? hit.point.y : null;
    };
    const floor = top(-0.25, 0)!;
    expect(floor, "waves stay out").toBeGreaterThan(0.03);
    let rim = 0;
    for (let z = 0; z < 0.8; z += 0.01) rim = Math.max(rim, top(-0.25, z) ?? 0);
    expect(rim - floor, "sides to sit behind").toBeGreaterThan(0.2);
    expect(top(-0.9, 0.2)!, "a bench").toBeGreaterThan(floor + 0.1);
    expect(top(1.7, 0.45), "pointed at the bow").toBeNull();
  });
  it("only a boat throws a boat's shadow", () => {
    for (const id of WATER_IDS) {
      const { w } = stage(id);
      let shades = 0;
      for (let x = -w.size / 2; x < w.size / 2; x += 3) for (let z = -w.size / 2; z < w.size / 2; z += 3) if (w.depthAt(x, z) > 0.8 && w.depthAt(x, z) < 2 && boatShadow(w, x, z, 0, 1)) shades++;
      expect(shades > 0, id).toBe(!WATERS[id].bank);
    }
  });
  it("the warnings name what is there", () => {
    for (const id of WATER_IDS) {
      const t = anglerText(id);
      expect(/boat/i.test(t.arrive + t.hooked), id).toBe(!WATERS[id].bank);
      expect(/bank/i.test(t.arrive + t.hooked), id).toBe(!!WATERS[id].bank);
    }
  });
});
