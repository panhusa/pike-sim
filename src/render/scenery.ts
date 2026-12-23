/**
 * What stands and lies in the newer waters besides plants and logs: boulders, ruins, drowned trees, banks of moss and
 * junk. Everything a fish cannot swim through is drawn where the simulation has it (Solid in sim/basin.ts).
 */
import * as THREE from "three";
import type { Solid } from "../sim/basin";
import { matDepth, type Reed } from "../sim/world";
import type { RenderCtx } from "./ctx";
import { InstanceCull, type CullView } from "./cull";
import { groundUniforms } from "./groundTextures";
import { JUNK } from "./junk";
import { gateGeometry, quayGeometry, wallGeometry } from "./masonry";
import { plantMaterial, plantModels } from "./plants";
import { boulderGeometry, deadTreeGeometry, join, mossBankGeometry, stumpGeometry } from "./shapes";
import { rockMaterial } from "./terrain";
import { applyCaustics, applyWater } from "./water";

/** From here on (m) the coarser models do. */
const FAR_M = { ultra: 16, high: 9, low: 5 };

interface Placed {
  x: number;
  y: number;
  z: number;
  scale: [number, number, number];
  turn: [number, number, number];
  tint: [number, number, number];
}

export function buildScenery(ctx: RenderCtx): { update(view: CullView): void; dispose(): void } {
  const w = ctx.sim.world, q = ctx.gfx.quality, low = q === "low";
  const added: THREE.Mesh[] = [], mats: THREE.Material[] = [], culls: InstanceCull[] = [];
  const ground = ctx.ground ?? groundUniforms();
  const add = (m: THREE.Mesh, name: string): void => {
    m.name = name;
    ctx.scene.add(m);
    added.push(m);
  };
  const lit = <M extends THREE.Material>(m: M): M => {
    applyCaustics(m, ctx);
    applyWater(m, ctx);
    mats.push(m);
    return m;
  };
  const made = new Map<string, THREE.MeshStandardMaterial>();
  const rock = (kind: "stone" | "bark" | "blocks"): THREE.MeshStandardMaterial => {
    const m = made.get(kind) ?? lit(rockMaterial(ground, kind));
    made.set(kind, m);
    return m;
  };
  /** One mesh per model, a coarser one far off, only what is near the camera. */
  const many = (name: string, list: Placed[], near: THREE.BufferGeometry, mat: THREE.Material, reach: number, far?: THREE.BufferGeometry): void => {
    if (!list.length) return void [near, far].forEach((g) => g?.dispose());
    const m = new THREE.InstancedMesh(near, mat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
    o.rotation.order = "YXZ";
    list.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(...p.turn);
      o.scale.set(...p.scale);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.setRGB(...p.tint));
    });
    m.frustumCulled = false; // InstanceCull changes what it draws
    add(m, name);
    let coarse: THREE.InstancedMesh | undefined;
    if (far) {
      coarse = new THREE.InstancedMesh(far, mat, list.length);
      coarse.frustumCulled = false;
      add(coarse, `${name} far`);
    }
    culls.push(new InstanceCull(m, reach, Infinity, coarse && { mesh: coarse, fromM: FAR_M[q] }));
  };
  const r = ctx.rng(7117);
  const grey = (from: number, to: number): [number, number, number] => {
    const g = from + (to - from) * r();
    return [g * (1 + r() * 0.12), g, g * (0.86 + r() * 0.14)];
  };
  const kinds = (f: (s: Solid) => boolean): Solid[] => w.solids.filter(f);

  // boulders, and the stones that groynes are heaped up from
  const boulders: Placed[] = kinds((s) => s.kind === "rock" || s.kind === "ridge").map((s) => ({ x: s.x, y: s.y, z: s.z, scale: [s.r, s.r * (0.9 + 0.12 * r()), s.r], turn: [0, s.yaw, 0], tint: grey(0.75, 1.3) }));
  for (let v = 0; v < 3; v++) many(`boulders ${v}`, boulders.filter((_, i) => i % 3 === v), boulderGeometry(v, low ? 3 : 7), rock("stone"), 1.6, boulderGeometry(v, low ? 1 : 3));

  // masonry
  const walls = kinds((s) => s.kind === "wall");
  if (walls.length) {
    add(new THREE.Mesh(join(walls.map((s) => wallGeometry(w, s))), rock("blocks")), "walls");
    const rubble: Placed[] = [];
    for (const s of walls)
      for (let k = 0; k < Math.round(s.half * 3.2); k++) {
        const u = (r() * 2 - 1) * s.half, off = (r() < 0.5 ? 1 : -1) * (s.r + 0.1 + 0.5 * r() ** 2), c = Math.cos(s.yaw), n = Math.sin(s.yaw);
        const x = s.x + u * c - off * n, z = s.z + u * n + off * c, size = 0.07 + 0.13 * r();
        rubble.push({ x, y: w.bottomY(x, z) + size * 0.3, z, scale: [size * 1.3, size * 0.8, size], turn: [r() * 0.5, r() * 6.3, r() * 0.4], tint: grey(0.8, 1.2) });
      }
    many("rubble", rubble, boulderGeometry(1, low ? 1 : 2), rock("stone"), 0.4);
  }
  const quay = quayGeometry(w);
  if (quay) add(new THREE.Mesh(quay, rock("blocks")), "quay");
  const gates = gateGeometry(w);
  if (gates) {
    const wood = lit(rockMaterial(ground, "bark"));
    wood.color.setRGB(0.62, 0.55, 0.46);
    add(new THREE.Mesh(gates, wood), "gates");
  }

  // drowned trees, and the stumps of those that were felled before the water came
  const height = (s: Solid): number => s.y - w.bottomY(s.x, s.z);
  const wood = (s: Solid, over: number): Placed => {
    const tall = height(s), k = 0.75 + 0.5 * r();
    return { x: s.x, y: s.y - tall, z: s.z, scale: [s.r * over, tall, s.r * over], turn: [0, s.yaw, 0], tint: [k, k * 0.98, k * 0.94] };
  };
  const trees = kinds((s) => s.kind === "tree" && height(s) >= 0.8).map((s) => wood(s, 1)), stumps = kinds((s) => s.kind === "tree" && height(s) < 0.8).map((s) => wood(s, 1.25));
  for (let v = 0; v < 3; v++) many(`drowned trees ${v}`, trees.filter((_, i) => i % 3 === v), deadTreeGeometry(v, !low), rock("bark"), 2, deadTreeGeometry(v, false));
  many("stumps", stumps, stumpGeometry(0, !low), rock("bark"), 0.8);

  // moss banks: dark peat below, moss on top, roots hanging out of them
  const banks = w.reeds.filter((b) => b.mat);
  const peat = (b: Reed): Placed => {
    const k = 0.7 + 0.5 * r();
    return { x: b.x, y: 0, z: b.z, scale: [b.radius, b.height, b.radius], turn: [0, r() * 6.3, 0], tint: [1.05 * k, 0.85 * k, 0.62 * k] };
  };
  for (let v = 0; v < 2; v++) many(`moss banks ${v}`, banks.filter((_, i) => i % 2 === v).map(peat), mossBankGeometry(v, !low), rock("bark"), 2.8);
  if (banks.length) {
    const roots: Placed[] = [];
    for (const b of banks)
      for (let k = 0, n = low ? 12 : 44; k < n; k++) {
        // every third at the rim, where the moss trails into the water
        const rim = k % 3 === 0, a = r() * 6.283, d = (rim ? 0.9 + 0.08 * r() : Math.sqrt(r()) * 0.95) * b.radius, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
        const long = rim ? 0.15 + 0.25 * r() : 0.12 + 0.6 * r() ** 2.4, s = 0.6 + 0.6 * r(), green = rim ? 1.25 : 1;
        roots.push({ x, y: 0.04 - matDepth(b, x, z), z, scale: [long * 0.5, long, long * 0.5], turn: [Math.PI, r() * 6.3, 0], tint: [0.36 * s, 0.27 * s * green, 0.13 * s] });
      }
    const tufts = plantModels(q).tuft, mat = plantMaterial(ctx, "tuft");
    mats.push(mat);
    many("roots", roots, tufts.near, mat, 0.6, tufts.far);
  }

  for (const kind of new Set(w.junk.map((j) => j.kind))) {
    const { model, tint, stuff = "stone" } = JUNK[kind];
    const list = w.junk.filter((j) => j.kind === kind).map((j): Placed => {
      const k = 0.8 + 0.4 * r(), upright = kind === "tyre" && j.tilt > 0.12, boat = kind === "boat"; // some tyres stand half buried
      return { x: j.x, y: w.bottomY(j.x, j.z) + (upright ? 0.12 : boat ? -0.14 : -0.02), z: j.z, scale: [1, 1, 1], turn: [upright ? 1.35 : j.tilt, j.yaw, j.tilt * (boat ? 0.15 : 0.6)], tint: [tint[0] * k, tint[1] * k, tint[2] * k] };
    });
    many(`junk ${kind}`, list, model(), rock(stuff), kind === "boat" ? 2.2 : 1);
  }

  return {
    update(view) {
      for (const c of culls) c.update(view);
    },
    dispose() {
      for (const m of added) {
        ctx.scene.remove(m);
        m.geometry.dispose();
        if (m instanceof THREE.InstancedMesh) m.dispose();
      }
      for (const m of mats) m.dispose();
    },
  };
}
