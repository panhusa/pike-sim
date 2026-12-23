import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { RenderCtx } from "./ctx";
import { InstanceCull, type CullView, type FarModel } from "./cull";
import type { GfxQuality } from "./gfxSettings";
import { BIG } from "../sim/world";
import { nearFade, plantFadeScale, plantFragment, plantFragmentPars, plantGlow, plantShrink, plantVertex, plantVertexPars } from "./shaders/plantFade.glsl";
import { applyCaustics, applyWater } from "./water";
import { STYLES } from "./waterStyle";

export { nearFade };

/** Instance counts per quality: high is 40 blades per reed patch and 24 fronds per weed bed, low is half. */
/** `perBed` scales blades/fronds per bed (BIG.bladesPerBed on the game-size water); lily pads stay per bed. */
export function plantCounts(q: GfxQuality, reeds: number, weeds: number, perBed = 1): { reedBlades: number; weedFronds: number; lilyPads: number } {
  const k = q === "low" ? 0.5 : 1;
  return {
    reedBlades: Math.round(reeds * 40 * k * perBed),
    weedFronds: Math.round(weeds * 24 * k * perBed),
    lilyPads: Math.round((reeds + weeds) * (perBed > 1 ? 3 : 5) * k),
  };
}

const FADE_KEY = "|plants5";
export type PlantKind = "reed" | "feather" | "tuft" | "plain";

/** Leaves thin away right in front of the camera; veins, age and (feather) the comb of a milfoil leaf. Chains earlier onBeforeCompile; apply BEFORE applyCaustics. */
function applyPlantFade(mat: THREE.Material, kind: PlantKind): void {
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.defines = { ...mat.defines, ...(kind === "reed" ? { PLANT_REED: "", PLANT_BLADE: "" } : kind === "tuft" ? { PLANT_BLADE: "" } : kind === "feather" ? { PLANT_BLADE: "", PLANT_FEATHER: "" } : {}) };
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uPlantFadeScale = plantFadeScale;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${plantVertexPars}`)
      .replace("#include <project_vertex>", `${plantShrink}\n#include <project_vertex>${plantVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${plantFragmentPars}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${plantFragment}`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>${plantGlow}`);
  };
  mat.customProgramCacheKey = () => baseKey + FADE_KEY + kind;
}

/** Tufts of bottom grass per square metre of lakebed: they fill the ground between the beds. */
export function tuftCount(q: GfxQuality, areaM2: number): number {
  return Math.min(40000, Math.round(areaM2 * { ultra: 1.1, high: 0.6, low: 0.2 }[q]));
}

/** Sways the plants of a material (lit, or the depth material that draws their shadow). */
function sway<M extends THREE.Material>(mat: M, uTime: { value: number }): M {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
          float baseX = instanceMatrix[3].x; float baseZ = instanceMatrix[3].z;
          float h = abs(position.y);
          transformed.x += sin(uTime * 0.9 + baseX * 0.7 + baseZ * 0.3) * 0.08 * h * h;
          transformed.z += cos(uTime * 0.7 + baseZ * 0.6) * 0.06 * h * h;`,
      );
  };
  mat.customProgramCacheKey = () => "plantsway1";
  return mat;
}
const swayMaterial = (uTime: { value: number }, side: THREE.Side): THREE.MeshStandardMaterial => sway(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, side }), uTime);

/** A plant's whole material: it sways, thins away before the camera, and is lit through the water like everything else. */
export function plantMaterial(ctx: RenderCtx, kind: PlantKind, m = swayMaterial(ctx.uTime, THREE.DoubleSide)): THREE.MeshStandardMaterial {
  applyPlantFade(m, kind);
  applyCaustics(m, ctx);
  applyWater(m, ctx);
  return m;
}

/**
 * A leaf along +y, narrowing to a point and leaning over towards +z: two strips folded along the middle, or one flat
 * strip. `stalk` closes the fold at the foot, as a reed's leaves do round their stem.
 */
function leafRibbon(width: number, height: number, rows: number, lean: number, folded = true, stalk = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const foot = stalk ? Math.max(0, 1 - v * 5) : 0;
    const flat = 0.5 * width * Math.min(1, 0.55 + v * 2.2) * Math.pow(1 - v, 0.62);
    const half = flat * (1 - 0.68 * foot);
    const z = lean * v * v;
    // folded, less so towards the tip
    for (const side of folded ? [-1, 0, 1] : [-1, 1]) {
      pos.push(side * half, v * height, z - (side ? 0 : half * (0.75 + 1.15 * foot)));
      uv.push(0.5 + side * 0.5, v);
    }
    if (r === rows) continue;
    const n = folded ? 3 : 2;
    for (let a = r * n; a < r * n + n - 1; a++) idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A tuft: narrow blades leaning out from one root, 1 m tall before scaling. */
function tuftGeometry(rows: number, blades: number, wide = 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < blades; b++) {
    const h = 0.55 + 0.45 * Math.abs(Math.sin(b * 2.7 + 0.6));
    const blade = leafRibbon((0.085 + 0.03 * Math.sin(b * 4.1)) * wide, h, rows, (0.2 + 0.5 * Math.abs(Math.sin(b * 1.9))) * h, false);
    blade.translate(0, 0, 0.03);
    blade.rotateY((b / blades) * Math.PI * 2 + b * 0.35);
    parts.push(blade);
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** One reed blade, base at y = 0, tip at y = 1. */
export const bladeGeometry = (rows: number): THREE.BufferGeometry => leafRibbon(0.05, 1, rows, 0.15, true, true);

interface Frond {
  whorls: number;
  /** leaves in a whorl */
  leaves: number;
  /** segments along a leaf, so its tip can curl */
  bends: number;
  /** leaf width factor */
  wide?: number;
  /** crossed stem strips and their segments */
  stem: [number, number];
}

/** Milfoil: a thin stem with whorls of feathery leaves (the comb is cut in the shader), tilted out, turned a little each whorl. */
function frondGeometry({ whorls, leaves, bends, wide = 1, stem: [strips, rows] }: Frond): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < strips; i++) {
    const stem = new THREE.PlaneGeometry(0.014, 1, 1, rows);
    stem.translate(0, 0.5, 0);
    const uv = stem.attributes.uv!;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.5, 0.5); // the leaf's midrib: never cut away
    stem.rotateY((i / strips) * Math.PI);
    parts.push(stem);
  }
  for (let w = 0; w < whorls; w++) {
    const y = 0.08 + Math.pow(w / whorls, 0.85) * 0.88;
    const size = 1.05 - (w / whorls) * 0.6;
    for (let c = 0; c < leaves; c++) {
      const card = new THREE.PlaneGeometry(0.085 * size * wide, 0.19 * size, 1, bends);
      card.translate(0, 0.095 * size, 0);
      const p = card.attributes.position!;
      for (let i = 0; i < p.count; i++) p.setZ(i, -0.9 * p.getY(i) ** 2 / size); // tips curl up again
      card.rotateX(1.0 - (w / whorls) * 0.45);
      card.rotateY((c / leaves) * Math.PI * 2 + w * 0.7);
      card.translate(0, y, 0);
      parts.push(card);
    }
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  g.computeVertexNormals();
  return g;
}

/** Each plant's model up close and the simpler one past PLANT_FAR_M (same height and spread; fewer, wider leaves). */
export function plantModels(q: GfxQuality): Record<"reed" | "weed" | "tuft", { near: THREE.BufferGeometry; far: THREE.BufferGeometry }> {
  const low = q === "low";
  const pair = (near: THREE.BufferGeometry, far: THREE.BufferGeometry): { near: THREE.BufferGeometry; far: THREE.BufferGeometry } => {
    const [n, f] = [near, far].map((g) => (g.computeBoundingBox(), g.boundingBox!.getSize(new THREE.Vector3())));
    far.scale(n!.x / f!.x, 1, n!.z / f!.z);
    return { near, far };
  };
  return {
    reed: pair(bladeGeometry(low ? 4 : 8), leafRibbon(0.05, 1, low ? 3 : 4, 0.15, false)),
    weed: low
      ? pair(frondGeometry({ whorls: 7, leaves: 4, bends: 1, stem: [2, 3] }), frondGeometry({ whorls: 6, leaves: 3, bends: 1, wide: 1.2, stem: [1, 1] }))
      : pair(frondGeometry({ whorls: 11, leaves: 4, bends: 2, stem: [2, 3] }), frondGeometry({ whorls: 9, leaves: 4, bends: 1, wide: 1.1, stem: [1, 3] })),
    tuft: pair(tuftGeometry(low ? 2 : 3, low ? 6 : 8), tuftGeometry(low ? 1 : 2, low ? 5 : 6, 1.35)),
  };
}

/** Where the simpler plant models take over (m from the camera). */
const PLANT_FAR_M = { ultra: 14, high: 8, low: 4 };

/** Disc with a wedge cut out, lying flat (normal +y), radius 1. */
function padGeometry(): THREE.BufferGeometry {
  const segs = 22;
  const notch = 0.5;
  const pos: number[] = [0, 0, 0];
  for (let i = 0; i <= segs; i++) {
    const a = notch / 2 + (i / segs) * (Math.PI * 2 - notch);
    pos.push(Math.cos(a), 0, Math.sin(a));
  }
  const idx: number[] = [];
  for (let i = 1; i <= segs; i++) idx.push(0, i + 1, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Reach (m) of a plant instance past its base on the ground plane: lean, curve, sway, leaf cards; pads by radius. */
const PLANT_REACH = 1.5;
const PAD_REACH = 0.6;
/** Camera in the air: reeds past this distance (m) are thinned to every second one (blades are under a pixel wide there). */
const AIR_THIN_REEDS_M = { low: 35, high: 55, ultra: 70 };
/** Camera in the air: bottom grass past this distance (m) is thinned the same way (all qualities). */
const AIR_THIN_GRASS_M = 8;

/**
 * Reeds (blades), bottom weed (milfoil fronds) and lily pads with stems. Placement is seeded per world.
 * `update` drops the instances lost in the water's absorption around the camera (see fogCullRadius).
 */
export function buildPlants(ctx: RenderCtx): { update(view: CullView): void; dispose(): void; padSpots: Array<[number, number]> } {
  const w = ctx.sim.world, style = STYLES[w.shape];
  const stands = w.reeds.filter((r) => !r.mat); // the moss banks are scenery.ts's
  const counts = plantCounts(ctx.gfx.quality, stands.length, w.weeds.length, w.big ? BIG.bladesPerBed : 1);
  counts.lilyPads = Math.round(counts.lilyPads * style.lilies);
  const perReed = stands.length ? counts.reedBlades / stands.length : 0;
  const perWeed = w.weeds.length ? counts.weedFronds / w.weeds.length : 0;
  const edge = (w.size / 2) * 0.99;
  const outside = (x: number, z: number): boolean => (w.round ? Math.hypot(x, z) > edge : w.edgeDist(x, z) < 0.4);
  const tmp = new THREE.Object3D();
  tmp.rotation.order = "YXZ";
  const across = new THREE.Vector3(), tilt = new THREE.Quaternion();
  /** Bends what `tmp` holds, `tall` m of it, the way the current goes; returns by how much (rad). `give`: 1 for soft weed. */
  const bend = (tall: number, give: number): number => {
    if (!w.flows) return 0;
    const { x, y, z } = tmp.position, c = w.currentAt(x, y + tall * 0.6, z, false), v = Math.hypot(c.x, c.z);
    if (v < 0.02) return 0;
    const angle = Math.atan(v * 2.6) * give;
    tmp.quaternion.premultiply(tilt.setFromAxisAngle(across.set(c.z / v, 0, -c.x / v), angle));
    return angle;
  };
  const col = new THREE.Color();
  const added: THREE.InstancedMesh[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.frustumCulled = false; // instances span the whole lake; per-instance culling is not worth the bounds upkeep
    ctx.scene.add(m);
    added.push(m);
    return m;
  };
  const material = (kind: PlantKind, m?: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    const out = plantMaterial(ctx, kind, m);
    mats.push(out);
    return out;
  };

  // Reed blades: grow from the bottom through the surface, olive to yellow-green, darker at the base (shader).
  const models = plantModels(ctx.gfx.quality);
  const bladeGeo = models.reed.near;
  const reedMat = material("reed");
  const rr = ctx.rng(9101);
  const reeds = add(bladeGeo, reedMat, counts.reedBlades);
  const olive = new THREE.Color(0x5f6e2a);
  const lime = new THREE.Color(0x9bab3c);
  let n = 0;
  const dead = new THREE.Color(0x8c7a4a);
  // they grow in stools: a few leaves fan out from one root, the first the tallest
  const STOOL = 5;
  for (const r of stands) {
    let cx = 0, cz = 0, fan = 0;
    for (let i = 0; i < perReed; i++) {
      const first = i % STOOL === 0;
      const a = rr() * Math.PI * 2;
      const d = Math.sqrt(rr()) * r.radius;
      if (first) [cx, cz, fan] = [r.x + Math.cos(a) * d, r.z + Math.sin(a) * d, rr() * Math.PI * 2];
      const out = fan + ((i % STOOL) / (STOOL - 1)) * Math.PI * 2;
      const x = first ? cx : cx + Math.cos(out) * (0.02 + rr() * 0.05);
      const z = first ? cz : cz + Math.sin(out) * (0.02 + rr() * 0.05);
      const tall = first ? 1 : 0.45 + rr() * 0.55;
      const lean = first ? rr() * 0.08 : 0.08 + rr() * 0.2;
      const wide = rr(), extra = rr(), tint = rr(), old = rr();
      if (outside(x, z)) continue;
      const bottom = w.bottomY(x, z);
      // the leaf bows over towards its own +z: turn that outwards
      tmp.position.set(x, bottom - 0.03, z);
      tmp.rotation.set(lean, Math.PI / 2 - out, 0);
      bend(-bottom, 0.22);
      tmp.scale.set(0.45 + wide * 0.75, (-bottom + 0.3 + r.height * 0.25 + extra * 0.5) * tall, 1 + extra);
      tmp.updateMatrix();
      reeds.setMatrixAt(n, tmp.matrix);
      reeds.setColorAt(n, (old < 0.1 ? col.copy(dead) : col.copy(olive).lerp(lime, tint)).multiplyScalar(0.8 + wide * 0.35));
      n++;
    }
  }
  reeds.count = n;
  reeds.instanceMatrix.needsUpdate = true;
  if (reeds.instanceColor) reeds.instanceColor.needsUpdate = true;

  // Weed: milfoil fronds from the bed.
  const frondGeo = models.weed.near;
  const weedMat = material("feather");
  const wr = ctx.rng(9102);
  const weeds = add(frondGeo, weedMat, counts.weedFronds);
  const deep = new THREE.Color(style.weed[0]);
  const pale = new THREE.Color(style.weed[1]);
  n = 0;
  for (const wd of w.weeds) {
    for (let i = 0; i < perWeed; i++) {
      const a = wr() * Math.PI * 2;
      const d = Math.sqrt(wr()) * wd.radius;
      const x = wd.x + Math.cos(a) * d;
      const z = wd.z + Math.sin(a) * d;
      let h = wd.height * (0.6 + wr() * 0.7);
      tmp.position.set(x, w.bottomY(x, z) - 0.02, z);
      tmp.rotation.set((wr() - 0.5) * 0.25, wr() * Math.PI * 2, (wr() - 0.5) * 0.25);
      h *= 1 + 0.7 * Math.sin(bend(h, 1)); // drawn out long where it streams
      tmp.scale.set(h * 0.9, h, h * 0.9);
      tmp.updateMatrix();
      weeds.setMatrixAt(n, tmp.matrix);
      weeds.setColorAt(n, col.copy(deep).lerp(pale, wr()).multiplyScalar(0.85 + wr() * 0.3));
      n++;
    }
  }
  weeds.count = n;
  weeds.instanceMatrix.needsUpdate = true;
  if (weeds.instanceColor) weeds.instanceColor.needsUpdate = true;

  // Bottom grass: small tufts in drifts over the lit part of the bed.
  const tuftGeo = models.tuft.near;
  const tuftMat = material("tuft");
  const gr = ctx.rng(9104);
  const roomM2 = w.basin ? w.basin.area * style.grass : w.size * w.size * (w.round ? 0.78 : 0.4);
  const tufts = add(tuftGeo, tuftMat, tuftCount(ctx.gfx.quality, roomM2));
  const tuftDark = new THREE.Color(0x35602c);
  const tuftPale = new THREE.Color(0x8fa045);
  const tuftMax = tufts.count;
  n = 0;
  for (let k = 0; k < tuftMax * 2 && n < tuftMax; k++) {
    const { x, z } = w.basin ? w.scatter({ range: (lo, hi) => lo + (hi - lo) * gr() }) : { x: (gr() - 0.5) * w.size, z: (gr() - 0.5) * w.size };
    const pick = gr();
    const yaw = gr() * Math.PI * 2;
    const size = gr();
    const tint = gr();
    if (outside(x, z)) continue;
    const depth = w.depthAt(x, z);
    const drift = 0.5 + 0.5 * Math.sin(x * 0.42 + 1.3 * Math.sin(z * 0.23)) * Math.sin(z * 0.37 + 1.1 * Math.sin(x * 0.19));
    if (depth < 0.35 || pick > drift * drift * 1.5 * (1 - depth / (w.maxDepth * 1.05))) continue;
    const h = Math.min(depth * 0.5, 0.1 + 0.26 * size * size + 0.08 * drift);
    tmp.position.set(x, w.bottomY(x, z) - 0.01, z);
    tmp.rotation.set(0, yaw, 0);
    bend(h, 0.7);
    tmp.scale.set(h * 0.8, h, h * 0.8);
    tmp.updateMatrix();
    tufts.setMatrixAt(n, tmp.matrix);
    tufts.setColorAt(n, col.copy(tuftDark).lerp(tuftPale, tint * tint));
    n++;
  }
  tufts.count = n;
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;

  // their shadows sway with them
  const depthMat = sway(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), ctx.uTime);
  mats.push(depthMat);
  reeds.customDepthMaterial = weeds.customDepthMaterial = tufts.customDepthMaterial = depthMat;

  // Lily pads over shallow reed and weed areas, with thin stems to the bottom.
  const padGeo = padGeometry();
  const stemGeo = new THREE.CylinderGeometry(0.005, 0.009, 1, 4, 1, true);
  stemGeo.translate(0, 0.5, 0);
  const padMat = material("plain", new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x2f5a22, emissiveIntensity: 0.55 }));
  const stemMat = material("plain", new THREE.MeshStandardMaterial({ color: 0x4d6b2e, roughness: 0.9 }));
  const lr = ctx.rng(9103);
  const pads = add(padGeo, padMat, counts.lilyPads);
  const stems = add(stemGeo, stemMat, counts.lilyPads);
  const patches = [...stands.map((r) => ({ x: r.x, z: r.z, radius: r.radius })), ...w.weeds.map((d) => ({ x: d.x, z: d.z, radius: d.radius }))];
  const padGreen = new THREE.Color(0x3f6e2a);
  const padYellow = new THREE.Color(0x7d8a32);
  n = 0;
  const padSpots: Array<[number, number]> = []; // test hook: where pads ended up
  // Clusters of 3-6 pads around a centre inside a patch; centres cycle over the patches.
  for (let c = 0, tries = 0; n < counts.lilyPads && patches.length && tries < counts.lilyPads * 4; tries++, c++) {
    const p = patches[c % patches.length]!;
    const ca = lr() * Math.PI * 2;
    const cd = Math.sqrt(lr()) * p.radius * 1.2;
    const cx = p.x + Math.cos(ca) * cd;
    const cz = p.z + Math.sin(ca) * cd;
    const members = 3 + Math.floor(lr() * 4);
    for (let m = 0; m < members && n < counts.lilyPads; m++) {
      const a = lr() * Math.PI * 2;
      const d = Math.sqrt(lr()) * 0.9;
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      const s = 0.2 + lr() * 0.3;
      const yaw = lr() * Math.PI * 2;
      const tint = lr();
      const depth = w.depthAt(x, z);
      if (outside(x, z) || depth < 0.2 || depth > 2.5) continue;
      tmp.position.set(x, -0.01, z);
      tmp.rotation.set(0, yaw, 0);
      tmp.scale.set(s, 1, s);
      tmp.updateMatrix();
      pads.setMatrixAt(n, tmp.matrix);
      pads.setColorAt(n, col.copy(padGreen).lerp(padYellow, tint * 0.6));
      tmp.position.set(x, -depth, z);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(1, depth - 0.01, 1);
      tmp.updateMatrix();
      stems.setMatrixAt(n, tmp.matrix);
      padSpots.push([x, z]);
      n++;
    }
  }
  pads.count = stems.count = n;
  pads.instanceMatrix.needsUpdate = stems.instanceMatrix.needsUpdate = true;
  if (pads.instanceColor) pads.instanceColor.needsUpdate = true;

  geos.push(bladeGeo, frondGeo, tuftGeo, padGeo, stemGeo, models.reed.far, models.weed.far, models.tuft.far);
  tufts.name = "bottom grass";
  reeds.name = "reed blades";
  weeds.name = "weed fronds";
  pads.name = "lily pads";
  stems.name = "lily stems";
  const farOf = (near: THREE.InstancedMesh, geo: THREE.BufferGeometry): FarModel => {
    const mesh = add(geo, near.material as THREE.Material, near.count);
    mesh.name = `${near.name} far`;
    mesh.customDepthMaterial = depthMat;
    return { mesh, fromM: PLANT_FAR_M[ctx.gfx.quality] };
  };
  const culls = [
    new InstanceCull(reeds, PLANT_REACH, AIR_THIN_REEDS_M[ctx.gfx.quality], farOf(reeds, models.reed.far)),
    new InstanceCull(weeds, PLANT_REACH, Infinity, farOf(weeds, models.weed.far)),
    new InstanceCull(tufts, 0.5, AIR_THIN_GRASS_M, farOf(tufts, models.tuft.far)),
    new InstanceCull(pads, PAD_REACH),
    new InstanceCull(stems, PAD_REACH),
  ];
  return {
    padSpots,
    update(view) {
      for (const c of culls) c.update(view);
    },
    dispose() {
      for (const o of added) {
        ctx.scene.remove(o);
        o.dispose();
      }
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
