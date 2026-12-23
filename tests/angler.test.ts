import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { setLid, talk } from "../src/render/angler";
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
  it("is a cut-out Canadian: a box of a body, a head as wide, dots for eyes", () => {
    const { scene } = stage("stream"), who = scene.getObjectByName("angler")!;
    who.rotation.set(0, 0, 0);
    who.parent!.rotation.set(0, 0, 0);
    scene.updateMatrixWorld(true);
    const size = (name: string): THREE.Vector3 => new THREE.Box3().setFromObject(who.getObjectByName(name)!, true).getSize(new THREE.Vector3());
    const body = size("jumper"), head = size("jaw"), eyes = size("eyes");
    expect(head.z, "elbows and all").toBeGreaterThan(body.z * 0.62);
    expect(body.x, "flat, like cut from card").toBeLessThan(body.z * 0.75);
    expect(eyes.y, "beady").toBeLessThan(0.06);
    expect(who.getObjectByName("maple leaf")).toBeDefined();
  });
  it("the head is cut in two at the mouth, and the top flaps when they talk", () => {
    const gap = (open: number): number => {
      const { scene } = stage("stream"), who = scene.getObjectByName("angler")!, lid = who.getObjectByName("head top")!;
      setLid(lid, open, 0);
      scene.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(lid, true).min.y - new THREE.Box3().setFromObject(who.getObjectByName("jaw")!, true).max.y;
    };
    expect(Math.abs(gap(0)), "shut").toBeLessThan(0.01);
    expect(gap(1), "open").toBeGreaterThan(0.06);
  });
  it("they chat now and then, and do not stop shouting with a fish on", () => {
    const share = (hooked: boolean): number => {
      let open = 0;
      for (let i = 0; i < 6000; i++) if (talk(i / 100, hooked) > 0.3) open++;
      return open / 6000;
    };
    expect(share(false)).toBeGreaterThan(0.08);
    expect(share(false)).toBeLessThan(0.35);
    expect(share(true)).toBeGreaterThan(0.4);
    for (let i = 0; i < 1000; i++) expect(Math.abs(talk(i / 37, i % 2 === 0) - 0.5)).toBeLessThanOrEqual(0.5);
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
