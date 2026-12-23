/** The angler, a rod in the hands: sitting in a rowing boat, or in waders at the water's edge. */
import * as THREE from "three";
import type { Angler } from "../sim/extras";
import { WATERS } from "../sim/waters";
import { groundY } from "./bedGrid";
import type { RenderCtx } from "./ctx";
import { faceAway, join, rod as limb, sheet, straight } from "./shapes";
import { applyWater } from "./water";

type V3 = [number, number, number];
const ROD_M = 2.4;

/** A closed body of level ovals, from the bottom up: height, half its depth (x), half its width (z), how far forward it sits. */
function ovals(rings: [number, number, number, number?][], z = 0): THREE.BufferGeometry {
  const line = (k: number): THREE.CatmullRomCurve3 => new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(r[k] ?? 0, 0, 0)));
  const [high, deep, wide, fore] = [0, 1, 2, 3].map(line) as [THREE.CatmullRomCurve3, THREE.CatmullRomCurve3, THREE.CatmullRomCurve3, THREE.CatmullRomCurve3];
  const rows = (rings.length - 1) * 3, mid = rings[Math.floor(rings.length / 2)]!;
  return faceAway(
    sheet(14, rows + 2, (u, v) => {
      // the first and the last ring are points: they close the body
      const j = Math.round(v * (rows + 2)) - 1, t = Math.min(1, Math.max(0, j / rows)), k = j < 0 || j > rows ? 0 : 1, a = u * Math.PI * 2;
      return [fore.getPoint(t).x + Math.cos(a) * deep.getPoint(t).x * k, high.getPoint(t).x, z + Math.sin(a) * wide.getPoint(t).x * k];
    }),
    [mid[3] ?? 0, mid[0], z],
  );
}

/** The figure looks along +x. Seated: the bench is at 0.25 m. Standing: the feet are at 0. */
function figure(standing: boolean): Record<"waders" | "coat" | "hat" | "skin", THREE.BufferGeometry> & { hands: V3 } {
  const tube = (a: V3, b: V3, r0: number, r1: number): THREE.BufferGeometry => limb(straight(a, b), (t) => r0 + (r1 - r0) * t, 2, 9);
  const ball = (x: number, y: number, z: number, rx: number, ry: number, rz: number): THREE.BufferGeometry => new THREE.SphereGeometry(1, 10, 7).scale(rx, ry, rz).translate(x, y, z);
  // all heights below are those of someone standing with the hips at 0.88 m
  const down = standing ? 0 : -0.56, hands: V3 = [0.4, 1.1 + down, 0];
  const both = (f: (side: number) => THREE.BufferGeometry[]): THREE.BufferGeometry[] => [-1, 1].flatMap(f);
  const legs = both((s) =>
    standing
      ? [ovals([[0.06, 0.062, 0.056], [0.3, 0.07, 0.064], [0.5, 0.078, 0.072, 0.012], [0.72, 0.09, 0.084], [0.82, 0.085, 0.075], [0.88, 0.05, 0.045]], s * 0.092), ball(0.055, 0.055, s * 0.11, 0.15, 0.06, 0.06)]
      : [tube([0, 0.32, s * 0.1], [0.42, 0.36, s * 0.14], 0.105, 0.085), ball(0.42, 0.36, s * 0.14, 0.085, 0.085, 0.085), tube([0.42, 0.36, s * 0.14], [0.48, -0.06, s * 0.14], 0.08, 0.07)],
  );
  // straps over the shoulders
  const straps = both((s) => [limb((t) => [0.142 * Math.cos(Math.PI * t), 1.2 + 0.262 * Math.sin(Math.PI * t) ** 0.8, s * (0.075 + 0.025 * Math.sin(Math.PI * t))], () => 0.013, 10, 5)]);
  const upper = [
    ovals([[0.74, 0.06, 0.09], [0.79, 0.105, 0.165], [0.88, 0.128, 0.185], [1.02, 0.122, 0.165], [1.14, 0.132, 0.178], [1.23, 0.137, 0.188]]),
    ovals([[1.045, 0.129, 0.172], [1.06, 0.134, 0.178], [1.08, 0.129, 0.174]]), // the belt
    ...straps,
  ];
  const arms = both((s) => {
    const shoulder: V3 = [0, 1.385, s * 0.195], elbow: V3 = [0.01, 1.13, s * 0.262], wrist: V3 = [hands[0] - 0.045, 1.105, s * 0.04];
    return [ball(...shoulder, 0.07, 0.068, 0.066), tube(shoulder, elbow, 0.064, 0.052), ball(...elbow, 0.053, 0.053, 0.053), tube(elbow, wrist, 0.052, 0.036)];
  });
  const hat = faceAway(new THREE.LatheGeometry([[0.085, 1.745], [0.19, 1.7], [0.2, 1.706], [0.122, 1.765], [0.107, 1.855], [0.08, 1.88], [0, 1.886]].map(([r, y]) => new THREE.Vector2(r, y)), 18), [0, 1.8, 0]);
  const level = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.translate(0, down, 0);
  return {
    waders: join([...legs, ...upper.map(level)]),
    coat: join([ovals([[1.1, 0.12, 0.165], [1.22, 0.129, 0.18], [1.33, 0.125, 0.205], [1.41, 0.1, 0.18], [1.46, 0.064, 0.09], [1.5, 0.055, 0.062]]), ...arms].map(level)),
    hat: hat.rotateZ(-0.05).translate(-0.085, down, 0), // pulled down a little in front
    skin: join(
      [
        ovals([[1.46, 0.045, 0.048], [1.54, 0.05, 0.05, 0.004], [1.57, 0.08, 0.062, 0.02], [1.65, 0.1, 0.078, 0.013], [1.74, 0.097, 0.077, 0], [1.8, 0.06, 0.05, -0.006]]),
        ball(0.112, 1.645, 0, 0.022, 0.028, 0.014), // nose
        ...both((s) => [ball(-0.004, 1.65, s * 0.08, 0.02, 0.03, 0.012), ball(hands[0] - 0.005, 1.1, s * 0.028, 0.048, 0.034, 0.03)]), // ears, hands
      ].map(level),
    ),
    hands,
  };
}

/** A rowing boat, its bow along +x and the water at 0: the planks from outside, and the wood one sees inside. */
function rowingBoat(): { hull: THREE.BufferGeometry; inside: THREE.BufferGeometry } {
  // a point of its skin: t along it (0 stern, 1 bow), s round it (-1 one rim, 0 the keel, 1 the other rim)
  const skin = (inset: number, keel: number) => (t: number, s: number): V3 => {
    const half = Math.max(0.012, 0.6 * (1 - 0.16 * (1 - t) ** 2) * (1 - Math.max(0, (t - 0.4) / 0.6) ** 2.4) - inset);
    const rim = 0.38 + 0.12 * t ** 3, low = keel + (rim - keel) * 0.6 * Math.max(0, (t - 0.7) / 0.3) ** 2, a = (Math.abs(s) * Math.PI) / 2;
    return [-1.7 + inset + (3.65 - 2 * inset) * t, low + (rim - low) * (1 - Math.cos(a)) ** 1.2, Math.sign(s) * half * Math.sin(a) ** 0.7];
  };
  const outer = skin(0, -0.2), inner = skin(0.035, 0.13); // the floor boards lie above the waves
  const shell = (f: typeof outer): THREE.BufferGeometry => sheet(18, 16, (u, v) => f(v, u * 2 - 1));
  const stern = (f: typeof outer, dir: number): THREE.BufferGeometry =>
    faceAway(sheet(18, 1, (u, v) => { const [x, y, z] = f(0, u * 2 - 1); return [x, y + (0.38 - y) * v, z]; }), [0, 0, 0], [dir, 0, 0]);
  const both = (f: (side: number) => THREE.BufferGeometry[]): THREE.BufferGeometry[] => [-1, 1].flatMap(f);
  const plank = (s: number, r: number): THREE.BufferGeometry => limb((t) => outer(t, s), () => r, 16, 6);
  return {
    hull: join([faceAway(shell(outer), [0, 0.3, 0]), stern(outer, -1), new THREE.BoxGeometry(3, 0.09, 0.05).translate(-0.15, -0.2, 0), ...both((k) => [plank(k * 0.52, 0.01), plank(k * 0.75, 0.01)])]),
    inside: join([
      faceAway(shell(inner), [0, 0, 0], [0, 1, 0]),
      stern(inner, 1),
      ...both((k) => [plank(k, 0.026)]),
      limb(straight(outer(0, -1), outer(0, 1)), () => 0.026, 1, 6),
      ...[-0.9, 0.45].map((x) => new THREE.BoxGeometry(0.24, 0.03, 0.92).translate(x, 0.26, 0)), // benches
      // the oars, laid in
      ...both((k) => [limb(straight([-1.35, 0.31, k * 0.33], [0.95, 0.4, k * 0.2]), () => 0.019, 2, 6), new THREE.SphereGeometry(1, 8, 6).scale(0.3, 0.012, 0.07).rotateZ(0.04).translate(1.12, 0.41, k * 0.19)]),
    ]),
  };
}

export interface AnglerView {
  /** Places everything; returns the tip of the rod. */
  update(a: Angler, timeS: number): THREE.Vector3;
  show(on: boolean): void;
  dispose(): void;
}

export function buildAngler(ctx: RenderCtx, parent: THREE.Object3D): AnglerView {
  const w = ctx.sim.world, standing = WATERS[w.shape].bank === true;
  const owned: { dispose(): void }[] = [];
  const paint = (color: number, roughness: number): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness });
    applyWater(m, ctx);
    owned.push(m);
    return m;
  };
  const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    owned.push(geo);
    to.add(m);
    return m;
  };
  /** both turn and rock together */
  const place = new THREE.Group(), body = new THREE.Group();
  body.name = "angler";
  place.add(body);
  const { waders, coat, hat, skin, hands } = figure(standing);
  add(body, waders, paint(standing ? 0x4d5540 : 0x3f4a55, 0.6));
  add(body, coat, paint(0x7a4632, 0.95));
  add(body, hat, paint(0x6f6a45, 0.9));
  add(body, skin, paint(0xc89a78, 0.7));
  if (!standing) {
    body.position.x = -0.9; // on the bench in the stern
    const boat = new THREE.Group(), { hull, inside } = rowingBoat();
    boat.name = "boat";
    add(boat, hull, paint(0x2f5a48, 0.6));
    add(boat, inside, paint(0x94764c, 0.85));
    place.add(boat);
  }
  const rod = add(parent, new THREE.CylinderGeometry(0.006, 0.015, ROD_M, 6).translate(0, ROD_M / 2, 0), paint(0x222222, 0.4));
  rod.name = "rod";
  parent.add(place);

  const e = new THREE.Euler(), tip = new THREE.Vector3();
  return {
    update(a, timeS) {
      const L = a.lure, afloat = standing ? 0 : 1;
      place.position.set(a.boat.x, standing ? groundY(w, a.boat.x, a.boat.z) : Math.sin(timeS * 1.3) * 0.03, a.boat.z);
      place.rotation.set(Math.sin(timeS * 0.9) * 0.025 * afloat, -a.boatYaw, Math.sin(timeS * 1.1) * 0.02 * afloat);
      place.updateMatrixWorld();
      // the rod points from the hands toward the lure, and bends up when a fish pulls
      rod.position.set(...hands).applyMatrix4(body.matrixWorld);
      const toLure = L.state === "gone" ? a.boatYaw : Math.atan2(L.pos.z - rod.position.z, L.pos.x - rod.position.x);
      const bend = L.state === "hooked" ? 0.35 + Math.sin(timeS * 9) * 0.08 : 0.9;
      rod.quaternion.setFromEuler(e.set(0, -toLure, -bend, "YXZ"));
      rod.rotateZ(-Math.PI / 2 + bend); // lay the rod out toward the lure
      return tip.set(0, ROD_M, 0).applyQuaternion(rod.quaternion).add(rod.position);
    },
    show(on) {
      place.visible = rod.visible = on;
    },
    dispose() {
      for (const o of owned) o.dispose();
    },
  };
}
