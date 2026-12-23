/** The phone joystick as it is played: stick, steering, simulation and camera in one loop. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CameraRig, type CameraMode } from "../src/render/camera";
import { defaultParams } from "../src/sim/params";
import { stepPike, turnRate } from "../src/sim/pike";
import { presetSettings } from "../src/sim/settings";
import { Simulation } from "../src/sim/simulation";
import { Steering } from "../src/ui/steering";
import { pullStick, stickToInput } from "../src/ui/tilt";

const DEG = 180 / Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Holds the thumb `deg` degrees to the right of straight up for so many seconds each; how far the fish turned (deg) in each stretch. */
function swim(holds: [deg: number, s: number][], o: { cm?: number; mode?: CameraMode; aspect?: number } = {}) {
  const sim = new Simulation({ seed: 3, settings: { ...presetSettings("gentle", "permadeath", defaultParams), chill: true, rivalCount: 0 } });
  sim.arcade = true;
  sim.prey.length = 0; // nothing to lunge at, and much quicker
  const pl = sim.addPlayer(o.cm ?? 40);
  pl.pos = { x: -30, y: -2, z: 0 };
  pl.yaw = 0;
  const cam = new THREE.PerspectiveCamera((o.aspect ?? 0) > 1 ? 65 : 75, o.aspect ?? 412 / 915, 0.001, 200), rig = new CameraRig(cam), steer = new Steering();
  rig.phone = true;
  if (o.mode) rig.setMode(o.mode);
  steer.reset(pl);
  const turned = holds.map(([deg, s]) => {
    let sum = 0;
    for (let i = 0; i < s * 60; i++) {
      const yaw = pl.yaw, touch = { ...stickToInput(Math.sin(deg / DEG), -Math.cos(deg / DEG), pl.pitch, 0), burst: false, rest: false, level: false };
      sim.setInput(pl.id, steer.input(pl, { kbThrottle: 0, burst: false, touch, controlMode: "joystick", clearance: null, maxTurn: turnRate(pl, sim.paramsFor(pl)) }));
      sim.step(1 / 60);
      sum += wrap(pl.yaw - yaw);
      rig.update(pl, { yaw: wrap(steer.wantYaw - pl.yaw), pitch: steer.wantPitch - pl.pitch }, sim.world, 1 / 60);
    }
    return sum * DEG;
  });
  cam.updateMatrixWorld();
  const ahead = cam.getWorldDirection(new THREE.Vector3()), L = pl.lengthCm / 100;
  const at = (t: number): THREE.Vector3 => new THREE.Vector3(pl.pos.x + Math.cos(pl.yaw) * t * L, pl.pos.y, pl.pos.z + Math.sin(pl.yaw) * t * L).project(cam);
  const nose = at(0.5), tail = at(-0.5), mid = at(0);
  return {
    turned,
    /** where the fish heads on the screen: degrees to the right of straight away from you */
    aside: wrap(pl.yaw - Math.atan2(ahead.z, ahead.x)) * DEG,
    /** its length on the screen as a share of the picture's shorter side */
    share: Math.hypot(((nose.x - tail.x) / 2) * cam.aspect, (nose.y - tail.y) / 2) / Math.min(1, cam.aspect),
    mid,
    speed: pl.speed,
  };
}

describe("phone joystick", () => {
  it("a thumb that is not quite straight up still swims straight", () => {
    for (const cm of [1.2, 12, 40, 100]) for (const deg of [-14, -7, 0, 7, 14]) expect(Math.abs(swim([[deg, 5]], { cm }).turned[0]!), `${cm} cm, thumb ${deg} deg off`).toBeLessThan(3);
  });
  it("beyond that it turns, gently at first and then hard, the same to both sides", () => {
    const right = [30, 45, 60, 90].map((d) => swim([[d, 2]]).turned[0]!), left = [30, 45, 60, 90].map((d) => swim([[-d, 2]]).turned[0]!);
    expect(right[0]!).toBeGreaterThan(10);
    expect(right[0]!).toBeLessThan(80);
    expect(right[3]!).toBeGreaterThan(150);
    for (let i = 1; i < 4; i++) expect(right[i]!).toBeGreaterThan(right[i - 1]! * 1.2);
    right.forEach((r, i) => expect(-left[i]! / r).toBeCloseTo(1, 1));
  });
  it("hard over, even a hatchling turns no faster than the eye and the camera can follow", () => {
    for (const cm of [1.2, 8, 40]) {
      const v = swim([[90, 1], [90, 2]], { cm }), rate = v.turned[1]! / 2;
      expect(rate, `${cm} cm, deg/s`).toBeGreaterThan(100);
      expect(rate, `${cm} cm, deg/s`).toBeLessThan(150);
      expect(Math.abs(v.aside), `${cm} cm: swings out of line with the view`).toBeLessThan(55);
    }
  });
  it("turnRate says what the simulation does", () => {
    for (const cm of [1.2, 40, 110]) {
      const sim = new Simulation({ seed: 3 }), pl = sim.addPlayer(cm);
      pl.speed = cm / 100;
      const yaw = pl.yaw;
      stepPike(pl, { throttle: 0.2, yawRate: 1, pitchRate: 0, burst: false }, 12, 1 / 60, sim.p);
      expect(((pl.yaw - yaw) * 60) / turnRate(pl, sim.p), `${cm} cm`).toBeCloseTo(1, 2);
    }
  });
  it("back to straight up after a turn: it swims on where it points and does not swing back", () => {
    const [turn, after] = swim([[80, 1], [0, 2]]).turned;
    expect(turn!).toBeGreaterThan(50);
    expect(after!).toBeGreaterThan(-2);
    expect(after!).toBeLessThan(25);
  });
  it("up on the stick is straight away from you on the screen, in every following view", () => {
    for (const mode of ["chase", "close", "wide"] as CameraMode[]) expect(Math.abs(swim([[0, 3]], { mode }).aside), mode).toBeLessThan(4);
  });
  it("at full speed the fish is still large on the screen, held upright or sideways, and clear of the buttons", () => {
    for (const [held, aspect, least] of [["upright", 412 / 915, 0.42], ["sideways", 915 / 412, 0.33]] as const)
      for (const cm of [1.2, 12, 40, 100]) {
        const v = swim([[0, 4]], { cm, aspect }), what = `${cm} cm, ${held}`;
        expect(v.speed, what).toBeGreaterThan(0);
        expect(v.share, what).toBeGreaterThan(least);
        expect(v.share, what).toBeLessThan(0.75);
        expect(Math.abs(v.mid.x), what).toBeLessThan(0.1);
        expect(v.mid.y, what).toBeGreaterThan(-0.35);
        expect(v.mid.y, what).toBeLessThan(0.3);
      }
  });
});

describe("the stick follows the thumb", () => {
  const R = 60;
  it("stands where the thumb lands, so a touch alone does nothing", () => {
    expect(pullStick(null, { x: 113, y: 700 }, R)).toEqual({ base: { x: 113, y: 700 }, x: 0, y: 0 });
  });
  it("full tilt at the rim", () => {
    const s = pullStick({ x: 100, y: 700 }, { x: 100, y: 700 - R }, R);
    expect(s.y).toBeCloseTo(-1);
    expect(s.base).toEqual({ x: 100, y: 700 });
  });
  it("is pulled along past the rim: a crooked start straightens out, and turning back works at once", () => {
    let s = pullStick(null, { x: 100, y: 700 }, R);
    s = pullStick(s.base, { x: 125, y: 680 }, R); // the thumb slips to the right
    for (let y = 680; y >= 560; y -= 5) s = pullStick(s.base, { x: 125, y }, R);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(1);
    expect(Math.atan2(s.x, -s.y) * DEG).toBeLessThan(12);
    const back = pullStick(s.base, { x: 125, y: 560 + 2 * R }, R);
    expect(back.y).toBeGreaterThan(0.9);
  });
});
