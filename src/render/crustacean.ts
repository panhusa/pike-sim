/**
 * Crayfish and crab (crawler prey): one small instanced mesh per kind, walking on the lakebed.
 * Geometry is built from a few primitives with vertex colours; unit length along +X.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { len } from "../sim/math";
import type { PreyKind } from "../sim/params";
import { isCrawler } from "../sim/euroSpecies";
import type { RenderCtx } from "./ctx";
import type { CullView } from "./cull";
import { applyWater } from "./water";

type Look = { shell: number; claw: number; crab: boolean; clawSize: number };
export const LOOKS: Record<string, Look> = {
  nobleCrayfish: { shell: 0x4a3a22, claw: 0x6a4a28, crab: false, clawSize: 1 },
  signalCrayfish: { shell: 0x5a3a24, claw: 0xb8582a, crab: false, clawSize: 1.3 },
  mittenCrab: { shell: 0x6a6a3a, claw: 0x8a8a52, crab: true, clawSize: 1 },
};

function part(g: THREE.BufferGeometry, color: number, m: THREE.Matrix4): THREE.BufferGeometry {
  const out = g.toNonIndexed();
  out.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = out.attributes.position!.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  out.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  out.deleteAttribute("uv");
  return out;
}

export function buildCrustaceanGeometry(look: Look): THREE.BufferGeometry {
  const sph = new THREE.SphereGeometry(0.5, 8, 6);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const M = (x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
  const parts: THREE.BufferGeometry[] = [];
  if (look.crab) {
    parts.push(part(sph, look.shell, M(0, 0.08, 0, 0.5, 0.14, 0.7)));
    for (const s of [-1, 1]) {
      parts.push(part(sph, look.claw, M(0.38, 0.1, s * 0.36, 0.3 * look.clawSize, 0.16, 0.22 * look.clawSize))); // furry mitten claw
      for (let i = 0; i < 3; i++) parts.push(part(box, look.shell, M(-0.1 + i * 0.12, 0.04, s * 0.58, 0.04, 0.04, 0.38, 0)));
    }
  } else {
    parts.push(part(sph, look.shell, M(0.15, 0.08, 0, 0.45, 0.14, 0.2))); // carapace
    parts.push(part(sph, look.shell, M(-0.25, 0.06, 0, 0.45, 0.1, 0.15))); // abdomen
    parts.push(part(box, look.shell, M(-0.5, 0.04, 0, 0.12, 0.03, 0.22))); // tail fan
    for (const s of [-1, 1]) {
      parts.push(part(box, look.shell, M(0.38, 0.07, s * 0.1, 0.3, 0.04, 0.04, s * 0.2))); // arm
      parts.push(part(sph, look.claw, M(0.58, 0.07, s * 0.2, 0.26 * look.clawSize, 0.07, 0.14 * look.clawSize))); // claw
      for (let i = 0; i < 3; i++) parts.push(part(box, look.shell, M(0.08 - i * 0.1, 0.02, s * 0.2, 0.03, 0.03, 0.22)));
    }
    parts.push(part(box, look.shell, M(0.55, 0.12, 0, 0.35, 0.01, 0.01, 0))); // antennae
  }
  const g = mergeGeometries(parts, false)!;
  parts.forEach((x) => x.dispose());
  sph.dispose();
  box.dispose();
  return g;
}

/** A crawler kind's model (unit length along +X), e.g. for a player who plays a crayfish. */
export const crustaceanGeometryFor = (kind: string): THREE.BufferGeometry => buildCrustaceanGeometry(LOOKS[kind] ?? LOOKS.nobleCrayfish!);

const MAX_PER_KIND = 80;

export function buildCrustaceans(ctx: RenderCtx): { update(view?: CullView & { y: number }): void; dispose(): void } {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
  applyWater(mat, ctx);
  const meshes = new Map<PreyKind, THREE.InstancedMesh>();
  for (const kind of Object.keys(ctx.sim.p.prey) as PreyKind[]) {
    if (!isCrawler(ctx.sim.p.prey[kind])) continue;
    const mesh = new THREE.InstancedMesh(buildCrustaceanGeometry(LOOKS[kind] ?? LOOKS.nobleCrayfish!), mat, MAX_PER_KIND);
    mesh.name = kind;
    mesh.frustumCulled = false;
    mesh.count = 0;
    ctx.scene.add(mesh);
    meshes.set(kind, mesh);
  }
  const tmp = new THREE.Object3D();
  tmp.rotation.order = "YZX";
  return {
    update(view) {
      const used = new Map<PreyKind, number>();
      for (const f of ctx.sim.prey) {
        const mesh = meshes.get(f.kind);
        if (!mesh) continue;
        const i = used.get(f.kind) ?? 0;
        if (i >= MAX_PER_KIND) continue;
        if (view && Math.hypot(f.pos.x - view.x, f.pos.y - view.y, f.pos.z - view.z) > view.radius) continue;
        used.set(f.kind, i + 1);
        const sp = len(f.vel);
        const yaw = sp > 0.01 ? Math.atan2(f.vel.z, f.vel.x) : f.wanderPhase; // rests facing wherever it last wandered
        tmp.position.set(f.pos.x, f.pos.y, f.pos.z);
        tmp.rotation.set(0, -yaw, 0);
        tmp.scale.setScalar(f.lengthCm / 100);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
      }
      for (const [kind, mesh] of meshes) {
        mesh.count = used.get(kind) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const m of meshes.values()) {
        ctx.scene.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      mat.dispose();
    },
  };
}
