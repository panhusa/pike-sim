/** The angler, a rod in the hands: sitting in a rowing boat, or standing at the water's edge. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Angler } from "../sim/extras";
import { WATERS } from "../sim/waters";
import { groundY } from "./bedGrid";
import type { RenderCtx } from "./ctx";
import { faceAway, join, rod as limb, sheet, straight } from "./shapes";
import { applyWater } from "./water";

type V3 = [number, number, number];
const ROD_M = 2.4;

/** Where the head is cut, and how far the top jumps up in the middle of a word (m). */
const HEAD = { cut: 1.36, jump: 0.085, deep: 0.21, wide: 0.3 };

/** How far open the mouth is, 0..1: a chat every few seconds, and shouting without a break with a fish on the line. */
export function talk(timeS: number, hooked: boolean): number {
  const chatting = hooked || timeS % 8.3 < 2.6;
  // cut-out animation: the head snaps between shut and open, a little different with every word
  const word = Math.floor(timeS * (hooked ? 9 : 7)), size = Math.abs(Math.sin(word * 12.9898)) * 0.6 + 0.4;
  return chatting && word % 2 === 0 ? size : 0;
}

/** The top of the head for an open mouth (0..1); `word` tips it a little to one side or the other. */
export function setLid(lid: THREE.Object3D, open: number, word: number): void {
  lid.position.y = HEAD.jump * open;
  lid.rotation.set(Math.sin(word * 4.1) * 0.09 * open, 0, 0);
}

/** A maple leaf 1 high, flat, facing +z. */
function mapleLeaf(): THREE.BufferGeometry {
  const half: [number, number][] = [[0, 0.5], [0.09, 0.32], [0.19, 0.37], [0.15, 0.1], [0.29, 0.24], [0.33, 0.16], [0.47, 0.18], [0.42, 0.05], [0.49, 0.0], [0.27, -0.19], [0.3, -0.28], [0.03, -0.24], [0.03, -0.5]];
  return new THREE.ShapeGeometry(new THREE.Shape([...half, ...half.slice(1).reverse().map(([x, y]): [number, number] => [-x, y])].map(([x, y]) => new THREE.Vector2(x, y))));
}

type Piece = "trousers" | "boots" | "jumper" | "white" | "maple leaf" | "mittens" | "jaw" | "mouth";
type TopPiece = "face" | "palate" | "eyes" | "toque" | "trim";

/**
 * The angler as a cut-out cartoon Canadian: a box in a flag jumper, a head as wide as the body, cut straight across at
 * the mouth, and two dots for eyes. The figure looks along +x. Seated: the bench is at 0.25 m. Standing: the feet are at 0.
 */
function figure(standing: boolean): { body: Record<Piece, THREE.BufferGeometry>; top: Record<TopPiece, THREE.BufferGeometry>; hands: V3; scale: number; lift: number } {
  const box = (x: number, y: number, z: number, at: V3, r = 0.04): THREE.BufferGeometry => mergeVertices(new RoundedBoxGeometry(x, y, z, 2, r)).translate(...at);
  const ball = (at: V3, rx: number, ry: number, rz: number): THREE.BufferGeometry => new THREE.SphereGeometry(1, 12, 8).scale(rx, ry, rz).translate(...at);
  const both = (f: (side: number) => THREE.BufferGeometry[]): THREE.BufferGeometry[] => [-1, 1].flatMap(f);
  // an oval slice of the head, from the bottom up: height and share of the full width
  const slice = (rings: [number, number][]): THREE.BufferGeometry =>
    faceAway(new THREE.LatheGeometry(rings.map(([y, r]) => new THREE.Vector2(r, y)), 28).scale(HEAD.deep, 1, HEAD.wide), [0, (rings[0]![0] + rings.at(-1)![0]) / 2, 0]);
  /** where the head is cut: a dark oval, seen while they talk */
  const cutFace = (up: number): THREE.BufferGeometry => new THREE.CircleGeometry(0.985, 28).rotateX((-up * Math.PI) / 2).scale(HEAD.deep, 1, HEAD.wide).translate(0, HEAD.cut - up * 0.001, 0);
  const hands: V3 = [0.37, 0.86, 0], front = 0.155;
  const leaf = (side: number): THREE.BufferGeometry => mapleLeaf().scale(0.21, 0.23, 1).rotateY((side * Math.PI) / 2).translate(side * (front + 0.006), 0.95, 0);
  const { cut } = HEAD;
  return {
    hands,
    scale: standing ? 1 : 0.82,
    lift: standing ? 0 : -0.12, // the seat of the trousers on the bench
    body: {
      trousers: join(both((s) => (standing ? [box(0.2, 0.44, 0.2, [0, 0.29, s * 0.115])] : [box(0.46, 0.18, 0.19, [0.16, 0.54, s * 0.12]), box(0.17, 0.42, 0.18, [0.33, 0.33, s * 0.12])]))),
      boots: join(both((s) => [ball(standing ? [0.05, 0.05, s * 0.125] : [0.39, 0.12, s * 0.125], 0.17, 0.075, 0.105)])),
      jumper: join([
        box(front * 2, 0.66, 0.54, [0, 0.8, 0], 0.07),
        ...both((s) => [limb(straight([0, 1.0, s * 0.26], [0.12, 0.8, s * 0.33]), () => 0.075, 2, 10), limb(straight([0.12, 0.8, s * 0.33], [hands[0] - 0.05, hands[1], s * 0.08]), () => 0.07, 2, 10), ball([0.12, 0.8, s * 0.33], 0.075, 0.075, 0.075)]),
      ]),
      white: join([box(front * 2 + 0.006, 0.6, 0.26, [0, 0.83, 0], 0.002)]), // the middle of the flag, front and back
      "maple leaf": join([leaf(1), leaf(-1)]),
      mittens: join(both((s) => [ball([hands[0], hands[1], s * 0.055], 0.075, 0.07, 0.06), ball([hands[0] - 0.01, hands[1] + 0.06, s * 0.04], 0.028, 0.045, 0.025)])),
      jaw: slice([[cut - 0.24, 0], [cut - 0.235, 0.6], [cut - 0.2, 0.87], [cut - 0.12, 0.98], [cut, 1]]),
      mouth: join([cutFace(1), slice([[cut - 0.009, 1.005], [cut, 1.005]])]), // and a line when shut
    },
    top: {
      face: slice([[cut, 1], [cut + 0.14, 1], [cut + 0.24, 0.97], [cut + 0.34, 0.8], [cut + 0.38, 0]]),
      palate: cutFace(-1),
      eyes: join(both((s) => [ball([HEAD.deep * 0.965, cut + 0.1, s * 0.072], 0.016, 0.027, 0.022)])),
      toque: slice([[cut + 0.17, 1.04], [cut + 0.27, 1.02], [cut + 0.38, 0.85], [cut + 0.45, 0.5], [cut + 0.475, 0]]),
      trim: join([slice([[cut + 0.16, 1.0], [cut + 0.165, 1.08], [cut + 0.2, 1.1], [cut + 0.235, 1.08], [cut + 0.24, 1.0]]), ball([0, cut + 0.5, 0], 0.06, 0.055, 0.06)]),
    },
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
  const { body: pieces, top, hands, scale, lift } = figure(standing), lid = new THREE.Group();
  const red = paint(0xc8201e, 0.85), white = paint(0xf2f0ea, 0.85), skin = paint(0xf0c3a0, 0.8), black = paint(0x0c0c0e, 0.5), mouth = paint(0x4a1012, 0.8);
  const name = <K extends string>(to: THREE.Object3D, geos: Record<K, THREE.BufferGeometry>, mats: Record<K, THREE.Material>): void => {
    for (const k of Object.keys(geos) as K[]) add(to, geos[k], mats[k]).name = k;
  };
  name(body, pieces, { trousers: paint(0x2a3550, 0.9), boots: paint(0x3a2a1e, 0.7), jumper: red, white, "maple leaf": red, mittens: black, jaw: skin, mouth });
  name(lid, top, { face: skin, palate: mouth, eyes: black, toque: red, trim: white });
  lid.name = "head top";
  body.add(lid);
  body.scale.setScalar(scale);
  body.position.y = lift;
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
      const hooked = L.state === "hooked";
      setLid(lid, talk(timeS, hooked), Math.floor(timeS * 7));
      place.updateMatrixWorld();
      // the rod points from the hands toward the lure, and bends up when a fish pulls
      rod.position.set(...hands).applyMatrix4(body.matrixWorld);
      const toLure = L.state === "gone" ? a.boatYaw : Math.atan2(L.pos.z - rod.position.z, L.pos.x - rod.position.x);
      const bend = hooked ? 0.35 + Math.sin(timeS * 9) * 0.08 : 0.9;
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
