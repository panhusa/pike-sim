import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CameraRig, type CameraMode } from "../src/render/camera";
import { drawnBedY } from "../src/render/bedGrid";
import { Rng, v3, type Vec3 } from "../src/sim/math";
import { defaultParams } from "../src/sim/params";
import type { WaterId } from "../src/sim/waters";
import { World } from "../src/sim/world";

const water = (id: WaterId): World => new World(defaultParams.world, 7919, id, true);

/** Is anything solid between two points? */
const hidden = (w: World, a: Vec3, b: Vec3): boolean => {
  for (let k = 0.04; k < 0.97; k += 0.02) if (w.inSolid(v3(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k))) return true;
  return false;
};

/** On a phone the camera stands right behind the fish, higher up. */
const viewer = (phone: boolean): { cam: THREE.PerspectiveCamera; rig: CameraRig } => {
  const cam = phone ? new THREE.PerspectiveCamera(75, 0.45) : new THREE.PerspectiveCamera(65, 16 / 9), rig = new CameraRig(cam);
  rig.phone = phone;
  return { cam, rig };
};

describe.each([
  ["stream", "chase", false], ["stream", "close", false], ["valley", "chase", false], ["valley", "side", false], ["pit", "chase", false],
  ["stream", "chase", true], ["valley", "chase", true], ["pit", "close", true],
] as [WaterId, CameraMode, boolean][])("the camera in the %s, %s view (phone: %s)", (id, mode, phone) => {
  it("keeps out of what stands there and keeps the fish in sight", () => {
    const w = water(id), r = new Rng(6);
    let seen = 0, n = 0;
    for (const s of w.solids.filter((o) => o.kind !== "ridge" && w.edgeDist(o.x, o.z) > 2 && (o.kind === "wall" || o.r > 0.3))) {
      if (n >= 70) break;
      // a fish swimming close by a stone, a wall or a tree
      const a = r.range(0, 6.28), at = v3(s.x + Math.cos(a) * (s.r + s.half + r.range(0.15, 0.8)), 0, s.z + Math.sin(a) * (s.r + s.half + r.range(0.15, 0.8)));
      at.y = w.bottomY(at.x, at.z) + r.range(0.15, 0.6);
      w.confine(at, 0.1);
      const yaw = r.range(0, 6.28), { rig } = viewer(phone);
      rig.setMode(mode);
      const pl = { pos: at, yaw, pitch: 0, speed: 0.3, lengthCm: 40, burstTimeLeft: 0 } as never;
      for (let i = 0; i < 90; i++) {
        rig.update(pl, { yaw: 0, pitch: 0 }, w, 1 / 60);
        expect(w.inSolid(rig.position), `${id} ${mode}`).toBe(false);
        expect(rig.position.y).toBeGreaterThan(Math.min(-0.03, drawnBedY(w, rig.position.x, rig.position.z)));
      }
      n++;
      if (!hidden(w, rig.position, at)) seen++;
      expect(rig.position.distanceTo(new THREE.Vector3(at.x, at.y, at.z))).toBeGreaterThan(0.12);
    }
    expect(n).toBeGreaterThan(20);
    expect(seen / n).toBeGreaterThan(0.93);
  });
});

it.each([false, true])("swimming past boulders, the camera glides: no jumps (phone: %s)", (phone) => {
  const w = water("stream"), { rig } = viewer(phone);
  const p = v3(-60, -0.35, w.centreZ(-60));
  const pl = { pos: p, yaw: 0, pitch: 0, speed: 0.8, lengthCm: 40, burstTimeLeft: 0 };
  const last = new THREE.Vector3();
  let worst = 0;
  for (let i = 0; i < 60 * 40; i++) {
    const want = Math.atan2(w.centreZ(p.x + 1.5) - p.z, 1.5);
    pl.yaw += Math.max(-0.03, Math.min(0.03, want - pl.yaw));
    p.x += (Math.cos(pl.yaw) * 0.8) / 60;
    p.z += (Math.sin(pl.yaw) * 0.8) / 60;
    w.confine(p, 0.1);
    rig.update(pl as never, { yaw: 0, pitch: 0 }, w, 1 / 60);
    if (i > 5) worst = Math.max(worst, rig.position.distanceTo(last));
    last.copy(rig.position);
  }
  expect(worst).toBeLessThan(0.2); // 12 m/s for a frame at most
});

it.each([false, true])("under a moss bank the camera stays below it too (phone: %s)", (phone) => {
  const w = water("tarn");
  let under = 0;
  for (const m of w.reeds.filter((o) => o.mat && w.depthAt(o.x, o.z) > 1.3)) {
    const at = v3(m.x, -0.1, m.z);
    w.confine(at, 0.1);
    const { rig } = viewer(phone);
    for (let i = 0; i < 90; i++) rig.update({ pos: at, yaw: m.x, pitch: 0, speed: 0.1, lengthCm: 30, burstTimeLeft: 0 } as never, { yaw: 0, pitch: 0 }, w, 1 / 60);
    const roof = w.roofAt(rig.position.x, rig.position.z);
    if (roof > 0) under++;
    expect(rig.position.y).toBeLessThan(-roof - 0.02);
  }
  expect(under).toBeGreaterThan(5);
});
