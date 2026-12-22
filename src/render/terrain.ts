import * as THREE from "three";
import { OUTLINE_FRAC, OUTLINE_LAYER, outlineMaterial } from "./outline";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seededRng, type RenderCtx } from "./ctx";
import { litterColor, litterPars } from "./shaders/litter.glsl";
import { GridCull, InstanceCull, type CullView } from "./cull";
import { GROUND_TILE_M, GROUND, groundMix, groundUniforms, type GroundUniforms } from "./groundTextures";
import { lakebedColor, lakebedFragmentPars, lakebedNormal, lakebedVertex, lakebedVertexPars, rockColor, rockFragmentPars, rockNormal, rockVertex, rockVertexPars } from "./shaders/lakebed.glsl";
import type { World } from "../sim/world";
import { applyCaustics, applyWater } from "./water";

const BARK_TILE_M = GROUND_TILE_M[GROUND.bark]!;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** A boulder: a ball with flat faces chiselled off it, worn smooth, its foot flattened. */
export function stoneGeometry(variant: number, detail: number): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute("normal");
  raw.deleteAttribute("uv");
  const g = mergeVertices(raw, 1e-4);
  raw.dispose();
  const rng = seededRng(7001 + variant * 131);
  const cuts = Array.from({ length: 11 }, () => ({ n: new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.9, rng() - 0.5).normalize(), at: 0.62 + rng() * 0.3 }));
  const squash = [0.62, 0.5, 0.78][variant]!;
  const p = g.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = variant * 2.1;
    const wear = 0.07 * Math.sin(v.x * 2.3 + k) * Math.cos(v.z * 2.1 - k) + 0.035 * Math.sin(v.y * 5.1 + v.x * 4.2 + k) + 0.02 * Math.sin(v.z * 9.3 + v.y * 7.2 + k);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.at;
      if (over > 0) v.addScaledVector(c.n, -over * 0.82);
    }
    v.multiplyScalar(1 + wear);
    p.setXYZ(i, v.x, Math.max(v.y * squash, -0.3), v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A fallen leaf 1 long along +y, its edges curled up: a grid, so it bends smoothly. */
function leafGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 4, 6);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const v = p.getY(i) + 0.5, u = p.getX(i) * 2;
    const half = 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 0.75);
    p.setXYZ(i, u * half, v - 0.5, 0.22 * u * u * half + 0.1 * Math.sin(v * 4 + 0.6) - 0.05);
  }
  g.computeVertexNormals();
  return g;
}

/** A sunken trunk along local Y: slightly bent and uneven, with the stumps of 2-4 branches. uv: bark tiles round and along it. */
function logGeometry(radius: number, length: number, rng: () => number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bark = (g: THREE.BufferGeometry, r: number, len: number): void => {
    const uv = g.attributes.uv!;
    const round = Math.max(1, Math.round((2 * Math.PI * r) / BARK_TILE_M));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, (uv.getY(i) * len) / BARK_TILE_M);
  };
  const trunk = new THREE.CylinderGeometry(radius * 0.8, radius, length, 20, 18);
  bark(trunk, radius, length);
  parts.push(trunk);
  const stubs = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < stubs; i++) {
    const len = radius * (1.4 + rng() * 2.4);
    const r = radius * (0.2 + rng() * 0.18);
    const s = new THREE.CylinderGeometry(r * 0.45, r, len, 9, 4);
    bark(s, r, len);
    s.translate(0, len * 0.45, 0);
    const along = (rng() - 0.5) * length * 0.8;
    const a = rng() * Math.PI * 2;
    const rr = radius * (0.85 + 0.15 * (0.5 - along / length));
    const m = new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(rr * 0.8, along, 0)).multiply(new THREE.Matrix4().makeRotationZ(-(0.7 + rng() * 0.6)));
    s.applyMatrix4(m);
    parts.push(s);
  }
  const g = mergeGeometries(parts, false)!;
  for (const x of parts) x.dispose();
  const p = g.attributes.position!;
  const k = rng() * 6;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / length;
    const swell = 1 + 0.07 * Math.sin(y * 17 + k) + 0.05 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 3 + y * 5 + k);
    p.setX(i, p.getX(i) * swell + radius * 0.5 * Math.sin(y * 3.4 + k));
    p.setZ(i, p.getZ(i) * swell + radius * 0.35 * Math.sin(y * 4.6 + k * 2));
  }
  g.computeVertexNormals();
  return g;
}

/** The bed's material. Its geometry carries `aMix` (groundMix) and `aGround` (place in the textures, m) besides a colour that tints them (mid grey: as painted). */
export function bedMaterial(ground: GroundUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ground);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${lakebedVertexPars}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${lakebedVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${lakebedFragmentPars}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${lakebedColor}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${lakebedNormal}`);
  };
  m.customProgramCacheKey = () => "bed4";
  return m;
}

/** Weathered stone, or bark, with moss on what faces up. */
export function rockMaterial(ground: GroundUniforms, bark = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: bark ? 1 : 0.95 });
  if (bark) m.defines = { ...m.defines, ROCK_BARK: "" };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ground);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${rockVertexPars}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${rockVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${rockFragmentPars}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${rockColor}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${rockNormal}`);
  };
  m.customProgramCacheKey = () => "rock2" + (bark ? "b" : "");
  return m;
}

/** Height of the land as drawn: it rises out of the water, then follows the bank. A step at the edge would show the grid's squares. */
export const landHeight = (w: World, x: number, z: number): number => Math.min(w.bankY(x, z), Math.max(0, -w.edgeDist(x, z)) * 1.4);

/**
 * Where each vertex of the bed grid (`y`: its heights, seg x seg cells) lies in the ground textures, in metres. Laid
 * straight from above, a steep river bank would stretch its pattern, so on the river the way across is measured along
 * the slope, outwards from the middle of the channel.
 */
export function groundCoords(w: World, y: ArrayLike<number>, seg: number): Float32Array {
  const n = seg + 1, e = w.size / seg, half = w.size / 2;
  const out = new Float32Array(n * n * 2);
  for (let c = 0; c < n; c++) {
    const x = c * e - half;
    const mid = w.shape === "river" ? Math.min(seg, Math.max(0, Math.round((w.centreZ(x) + half) / e))) : -1;
    for (let r = 0; r < n; r++) out.set([x, r * e - half], (r * n + c) * 2);
    if (mid < 0) continue;
    for (const dir of [1, -1])
      for (let r = mid + dir; r >= 0 && r < n; r += dir) {
        const i = r * n + c, j = i - dir * n;
        out[i * 2 + 1] = out[j * 2 + 1]! + dir * Math.hypot(e, y[i]! - y[j]!);
      }
  }
  return out;
}

/**
 * Lakebed (kinds of ground by depth and slope, from the painted textures), stones, logs and leaf litter.
 * `update` cuts the bed grid, stones and litter down to what the water's absorption leaves visible (fogCullRadius).
 */
export function buildTerrain(ctx: RenderCtx): { update(view: CullView): void; dispose(): void } {
  const w = ctx.sim.world;
  const low = ctx.gfx.quality === "low";
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const added: THREE.Object3D[] = [];
  const dispose = (): void => {
    for (const o of added) {
      ctx.scene.remove(o);
      if (o instanceof THREE.InstancedMesh) o.dispose();
    }
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  };
  const finish = (m: THREE.Material): void => {
    applyCaustics(m, ctx);
    applyWater(m, ctx);
    mats.push(m);
  };
  const ground = ctx.ground ?? groundUniforms();
  const add = (o: THREE.Object3D): void => {
    ctx.scene.add(o);
    added.push(o);
  };

  // Lakebed plane.
  const seg = w.big ? Math.min(320, Math.round(w.size / 0.9)) : 160; // keep ~1 m cells on the game-size water
  const g = new THREE.PlaneGeometry(w.size, w.size, seg, seg);
  g.rotateX(-Math.PI / 2);
  geos.push(g);
  const pos = g.attributes.position!;
  const col = new Float32Array(pos.count * 3);
  const mix = new Float32Array(pos.count * 4);
  const wet = new THREE.Color(0.5, 0.5, 0.5); // the texture's own colour
  const deepTone = new THREE.Color(0.36, 0.37, 0.36);
  const bank = new THREE.Color(0.32, 0.42, 0.2);
  const c = new THREE.Color();
  const e = w.size / seg;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const d = w.depthAt(x, z);
    const dry = w.shape === "river" ? d <= 0 : Math.hypot(x, z) / (w.size / 2) >= 1;
    pos.setY(i, dry ? landHeight(w, x, z) : -d);
    const slope = Math.hypot(w.depthAt(x + e, z) - w.depthAt(x - e, z), w.depthAt(x, z + e) - w.depthAt(x, z - e)) / (2 * e);
    const k = groundMix(x, z, d, slope);
    if (dry) c.copy(bank);
    else c.copy(wet).lerp(deepTone, clamp01(d / (w.maxDepth * 0.8)));
    mix.set(dry ? [k.gravel * 0.5, 0, 0.8, k.tone] : [k.gravel, k.silt, k.algae, k.tone], i * 4);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("aMix", new THREE.BufferAttribute(mix, 4));
  g.setAttribute("aGround", new THREE.BufferAttribute(groundCoords(w, Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i)), seg), 2));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const bedMat = bedMaterial(ground);
  finish(bedMat);
  const bed = new THREE.Mesh(g, bedMat);
  bed.name = "lakebed";
  add(bed);
  const culls: Array<{ update(v: CullView): void }> = [new GridCull(g, w.size, seg)];

  // Stones: three variants, denser in the shallows.
  const stoneCount = Math.round((low ? 300 : 600) * Math.min(3, w.areaMul));
  const sr = ctx.rng(4242);
  const stoneMat = rockMaterial(ground);
  finish(stoneMat);
  const tmp = new THREE.Object3D();
  const tint = new THREE.Color();
  const spots: { x: number; z: number; s: number }[] = [];
  for (let guard = 0; spots.length < stoneCount && guard < stoneCount * 40; guard++) {
    const a = sr() * Math.PI * 2;
    const rad = Math.sqrt(sr()) * (w.size / 2) * 0.96;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    if (w.shape === "river" && !w.inWater(x, z)) continue;
    const shallow = 1 - w.depthAt(x, z) / w.maxDepth;
    if (sr() > 0.12 + 0.88 * shallow * shallow) continue;
    spots.push({ x, z, s: 0.05 + Math.pow(sr(), 2.4) * 0.28 });
  }
  const perVariant = [0, 1, 2].map((v) => spots.filter((_, i) => i % 3 === v));
  perVariant.forEach((list, v) => {
    const sg = stoneGeometry(v, low ? 2 : 3);
    geos.push(sg);
    const im = new THREE.InstancedMesh(sg, stoneMat, list.length);
    list.forEach((sp, i) => {
      tmp.position.set(sp.x, w.bottomY(sp.x, sp.z) + sp.s * 0.15, sp.z);
      tmp.rotation.set((sr() - 0.5) * 0.4, sr() * Math.PI * 2, (sr() - 0.5) * 0.4);
      tmp.scale.set(sp.s * (0.8 + sr() * 0.5), sp.s * (0.7 + sr() * 0.5), sp.s * (0.8 + sr() * 0.5));
      tmp.updateMatrix();
      im.setMatrixAt(i, tmp.matrix);
      const grey = 0.7 + sr() * 0.75; // over the stone texture
      tint.setRGB(grey * (1 + sr() * 0.2), grey * (0.97 + sr() * 0.08), grey * (0.82 + sr() * 0.16));
      im.setColorAt(i, tint);
    });
    im.instanceMatrix.needsUpdate = true;
    im.name = "stones";
    im.frustumCulled = false; // InstanceCull changes the instance set; a cached bounding sphere would go stale
    add(im);
    culls.push(new InstanceCull(im, 0.5));
  });

  // Sunken logs.
  const logMat = rockMaterial(ground, true);
  finish(logMat);
  const lr = ctx.rng(5353);
  for (const l of w.logs) {
    const lg = logGeometry(l.radius, l.length, lr);
    geos.push(lg);
    const m = new THREE.Mesh(lg, logMat);
    m.rotation.set(0, -l.yaw, Math.PI / 2 + 0.12);
    m.position.set(l.x, l.y, l.z);
    const hullMat = outlineMaterial(ctx, OUTLINE_FRAC * l.length);
    mats.push(hullMat);
    const hull = new THREE.Mesh(lg, hullMat);
    hull.layers.set(OUTLINE_LAYER);
    m.add(hull);
    add(m);
  }

  // Leaf litter: flat leaf-shaped decals scattered around the reed patches.
  const perReed = low ? 10 : 24;
  const litterGeo = leafGeometry();
  geos.push(litterGeo);
  const litterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  litterMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vLeaf;\nvarying float vLeafId;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLeaf = uv;\nvLeafId = fract(instanceMatrix[3].x * 7.31 + instanceMatrix[3].z * 3.17);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vLeaf;\nvarying float vLeafId;${litterPars}`).replace("#include <color_fragment>", `#include <color_fragment>${litterColor}`);
  };
  litterMat.customProgramCacheKey = () => "litter1";
  finish(litterMat);
  const litter = new THREE.InstancedMesh(litterGeo, litterMat, w.reeds.length * perReed);
  const tr = ctx.rng(6161);
  const leaf = [new THREE.Color(0x6b4b22), new THREE.Color(0x7d6a2c), new THREE.Color(0x4a3b20), new THREE.Color(0x5a5a2a)];
  tmp.rotation.order = "YXZ";
  let n = 0;
  for (const r of w.reeds) {
    for (let i = 0; i < perReed; i++) {
      const a = tr() * Math.PI * 2;
      const d = Math.sqrt(tr()) * r.radius * 1.5;
      const x = r.x + Math.cos(a) * d;
      const z = r.z + Math.sin(a) * d;
      if (w.shape === "river" ? !w.inWater(x, z) : Math.hypot(x, z) > (w.size / 2) * 0.97) continue;
      const s = 0.05 + tr() * 0.055; // m
      const slim = tr() < 0.35 ? 0.32 : 0.6 + tr() * 0.2; // willow, or birch and alder
      tmp.position.set(x, w.bottomY(x, z) + 0.006, z);
      tmp.rotation.set(-Math.PI / 2 + (tr() - 0.5) * 0.35, tr() * Math.PI * 2, (tr() - 0.5) * 0.3);
      tmp.scale.set(s * slim, s, s);
      tmp.updateMatrix();
      litter.setMatrixAt(n, tmp.matrix);
      litter.setColorAt(n, tint.copy(leaf[Math.floor(tr() * leaf.length)]!).multiplyScalar(0.8 + tr() * 0.5));
      n++;
    }
  }
  litter.count = n;
  litter.instanceMatrix.needsUpdate = true;
  litter.name = "leaf litter";
  litter.frustumCulled = false;
  add(litter);
  culls.push(new InstanceCull(litter, 0.2));

  return {
    update(view) {
      for (const c of culls) c.update(view);
    },
    dispose,
  };
}
