// The game's growth must never stop: a well-fed player pike keeps growing past 140 cm, at every Growth option.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CameraRig } from "../src/render/camera";
import { gameGrow } from "../src/sim/nursery";
import { defaultParams } from "../src/sim/params";
import type { PikeState } from "../src/sim/pike";
import { parseHostMsg } from "../src/net/protocol";
import { parseSave, toSaveFile } from "../src/sim/save";
import { Simulation } from "../src/sim/simulation";
import { World } from "../src/sim/world";
import { presetSettings } from "../src/sim/settings";

const GROWTH_OPTIONS = [1, 3, 8];
/** A well-fed game pike takes a mid-size fish (the biggest game prey is about 40 cm). */
const preyFor = (lengthCm: number): number => Math.min(40, 0.45 * lengthCm);

function pikeAt(lengthCm: number): PikeState {
  return { lengthCm, weight: 0, stomachG: 0, energyBalanceJ: 0 } as unknown as PikeState;
}

/** Catch until the pike reaches `target` cm; returns the number of catches, or -1 if it never does. */
function catchesTo(from: number, target: number, mul: number, maxCatches = 2_000_000): number {
  const pk = pikeAt(from);
  for (let n = 1; n <= maxCatches; n++) {
    const before = pk.lengthCm;
    gameGrow(pk, preyFor(pk.lengthCm), mul, defaultParams);
    if (!(pk.lengthCm > before)) return -1; // a catch that adds nothing: growth has stopped
    if (pk.lengthCm >= target) return n;
  }
  return -1;
}

describe("game growth has no ceiling", () => {
  for (const mul of GROWTH_OPTIONS) {
    it(`Growth x${mul}: a 139 cm pike keeps growing past 140, 200 and 300 cm`, () => {
      const pk = pikeAt(139);
      gameGrow(pk, preyFor(139), mul, defaultParams);
      expect(pk.lengthCm).toBeGreaterThan(139);
      expect(catchesTo(139, 140.5, mul)).toBeGreaterThan(0);
      expect(catchesTo(139, 200, mul)).toBeGreaterThan(0);
      expect(catchesTo(139, 300, mul)).toBeGreaterThan(0);
    });
  }

  it("the gain per catch stays positive well above 140 cm", () => {
    for (const mul of GROWTH_OPTIONS) {
      for (const L of [150, 200, 300]) {
        const pk = pikeAt(L);
        gameGrow(pk, preyFor(L), mul, defaultParams);
        expect(pk.lengthCm - L, `Growth x${mul} at ${L} cm`).toBeGreaterThan(0.05);
      }
    }
  });

  // The same growth through the game's own path (Simulation.humanGrow, called on each catch), Chill and Challenge.
  for (const chill of [true, false]) {
    for (const mul of GROWTH_OPTIONS) {
      it(`game path, ${chill ? "Chill" : "Challenge"} Growth x${mul}: a 139 cm player keeps growing`, () => {
        const sim = new Simulation({ seed: 5, settings: { ...presetSettings("gentle", "permadeath", defaultParams), map: "lake", chill, big: true, growthMul: mul, startCm: 139 } });
        sim.arcade = true;
        const pl = sim.addPlayer(139);
        const humanGrow = (sim as unknown as { humanGrow(pk: PikeState, preyCm: number): void }).humanGrow.bind(sim);
        for (let i = 0; i < 2000 && pl.lengthCm < 300; i++) {
          const before = pl.lengthCm;
          humanGrow(pl, preyFor(pl.lengthCm));
          expect(pl.lengthCm).toBeGreaterThan(before);
        }
        expect(pl.lengthCm).toBeGreaterThanOrEqual(300);
      });
    }
  }
});

describe("a giant in multiplayer", () => {
  it("a snapshot of a 520 cm, 1300 kg pike is accepted (the snapshot used to drop it: len <= 500, weight <= 1e6 g)", () => {
    const pike = { id: 3, x: 1, y: -0.5, z: 2, yaw: 0, pitch: 0, speed: 1, len: 520, weight: 1.3e6, alive: true, health: 1, energy: 50, stomach: 1e4, age: 900, burst: 0, sex: "female", human: true };
    const m = parseHostMsg({ t: "snap", time: 1000, pikes: [pike], players: [], prey: new ArrayBuffer(0) });
    expect(m && m.t === "snap" ? m.pikes.map((p) => p.len) : []).toEqual([520]);
  });
});

describe("a saved giant", () => {
  it("comes back at its size and keeps growing", () => {
    const sim = new Simulation({ seed: 5, settings: { ...presetSettings("gentle", "permadeath", defaultParams), map: "lake", chill: true, big: true, startCm: 139 } });
    const pl = sim.addPlayer(139);
    pl.lengthCm = 260;
    const r = parseSave(toSaveFile(sim, new Date(0)));
    if (!r.ok) throw new Error(r.reason);
    const back = r.sim.pikes.find((k) => k.id === pl.id)!;
    expect(back.lengthCm).toBe(260);
    gameGrow(back, preyFor(260), 1, defaultParams);
    expect(back.lengthCm).toBeGreaterThan(260);
  });
});

describe("the camera behind a giant", () => {
  /** Metres between camera and fish after 4 s of swimming at `bl` body lengths a second. */
  const gap = (lengthCm: number, bl: number): number => {
    const rig = new CameraRig(new THREE.PerspectiveCamera(65, 16 / 9)), w = new World(defaultParams.world, 7919, "lake", true);
    const pl = { pos: { x: -20, y: -2, z: 0 }, yaw: 0, pitch: 0, speed: (bl * lengthCm) / 100, lengthCm, burstTimeLeft: 0 };
    for (let i = 0; i < 240; i++) {
      pl.pos.x += pl.speed / 60 / 10; // a tenth of its speed, so it stays over open water
      rig.update(pl as never, { yaw: 0, pitch: 0 }, w, 1 / 60);
    }
    return rig.position.distanceTo(new THREE.Vector3(pl.pos.x, pl.pos.y, pl.pos.z));
  };
  it("keeps it in sight: the water is clear for about 9 m, so the camera cannot stay body lengths away", () => {
    // at 5 m and more a pike melted into the haze (seen on screen at 250 and 300 cm)
    for (const cm of [200, 250, 300, 400]) expect(gap(cm, 0)).toBeLessThan(4.5);
  });
  it("still shows a bigger pike from further away, never from inside it", () => {
    const far = [100, 140, 200, 300, 500, 900].map((cm) => gap(cm, 0));
    for (let i = 1; i < far.length; i++) expect(far[i]!).toBeGreaterThan(far[i - 1]!);
    expect(gap(900, 0)).toBeGreaterThan(9 * 0.7);
  });
  it("does not fall behind a fast giant", () => {
    expect(gap(300, 4.4) - gap(300, 0)).toBeLessThan(0.15);
  });
  it("is unchanged up to 140 cm", () => {
    expect(gap(60, 0)).toBeCloseTo(1.11, 2);
    expect(gap(139, 0)).toBeCloseTo(2.57, 2);
  });
});
