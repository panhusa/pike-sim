import * as THREE from "three";
import { skinOf } from "../species/profiles";
import type { PikeState } from "../sim/pike";
import { yolkFrac } from "../sim/nursery";
import { len } from "../sim/math";
import { isArcadeOnly, type PreyKind } from "../sim/params";
import type { RenderCtx } from "./ctx";
import { inAirWedge, seenFromAir, type CullView } from "./cull";
import { OUTLINE_FRAC, OUTLINE_LAYER, outlineMaterial } from "./outline";
import { applyCaustics, applyWater } from "./water";
import { addTailWag, type WagUniforms } from "./fishGeometry";
import { ANATOMY, buildFishModel, DETAIL } from "./fishModel";
import { goesSideways, STAND } from "../sim/crawlerLife";
import { menaceDistance } from "../sim/hunter";
import { CrawlerPoser, playerMode, sidewaysTurn } from "./crawlerPose";
import { applyShell, buildCrustaceans, crustaceanGeometryFor, REAR_UP, setShellPose, shellPose } from "./crustacean";
import { isCrawler } from "../sim/euroSpecies";
import {
  PREY_FILL,
  PREY_RIM,
  SKINS,
  fishColorChunk,
  fishFragmentPars,
  fishMetalChunk,
  fishNormalChunk,
  fishRimChunk,
  fishRoughChunk,
  fishVertex,
  fishVertexPars,
  type FishSpecies,
} from "./shaders/fishSkin.glsl";

export * from "./fishGeometry";
export { SKINS, type FishSpecies, type SkinSpec } from "./shaders/fishSkin.glsl";

/** Chains the species skin onto a standard material (after the tail wag, before applyWater). `tint` darkens it, `rim` is the rim-light gain. */
export function applyFishSkin(mat: THREE.MeshStandardMaterial, ctx: RenderCtx, species: FishSpecies, tint: number, rim: number, fill = 0): void {
  const spec = SKINS[species];
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.side = THREE.DoubleSide;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uWaterLight = ctx.water.uWaterLight;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${fishVertexPars}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${fishVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${fishFragmentPars}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${fishColorChunk(spec, tint, species)}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${fishRoughChunk}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${fishMetalChunk}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${fishNormalChunk}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>${fishRimChunk(spec, rim, fill)}`);
  };
  mat.customProgramCacheKey = () => `${baseKey}|skin2:${species}:${tint}:${rim}:${fill}`;
}

/**
 * Underwater light environment for fish reflections (silver flanks, wet gloss, eyes): bright Snell's
 * window above, green-blue horizon, dark bottom. Fish materials only; the scene itself is not lit by it.
 */
export function waterEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 24);
  const col = new Float32Array(geo.attributes.position!.count * 3);
  const top = new THREE.Color("#e8fbf2"), sky = new THREE.Color("#7fc2b6"), hor = new THREE.Color("#2f6a62"), low = new THREE.Color("#57523c"); // the sand below throws light back
  const c = new THREE.Color();
  for (let i = 0; i < geo.attributes.position!.count; i++) {
    const y = geo.attributes.position!.getY(i) / 10;
    if (y > 0.75) c.copy(sky).lerp(top, (y - 0.75) / 0.25);
    else if (y > 0) c.copy(hor).lerp(sky, y / 0.75);
    else c.copy(hor).lerp(low, Math.min(1, -y * 2));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.02).texture;
  pm.dispose();
  geo.dispose();
  return tex;
}

const MAX_PREY = 600;
/** Game-only species are a few schools: a small instance budget keeps them cheap on phones. */
const MAX_ARCADE_ONLY = 80;
/** Rival pike flank and back multiplier: clearly darker than the player, still pike. */
const RIVAL_TINT = 0.55;
/** Emissive red on the tyrant's body. */
const TYRANT_GLOW = 0x6a1010;
/** Fish nearer than this (m, from the camera to the nearest point of the body) keep full detail; farther ones use the coarser model. */
export const FISH_LOD_NEAR_M = 4;
type Lod = "near" | "far";
const LODS: Lod[] = ["near", "far"];

/** Where the camera is, for fish LOD and fog culling: `radius` is fogCullRadius(). */
export interface FishView extends CullView {
  y: number;
}

/** Which model a fish gets: full detail up close, the coarse one farther out, none once the water has swallowed it. */
export function fishLod(pos: { x: number; y: number; z: number }, lengthCm: number, view: FishView | undefined): Lod | null {
  if (!view) return "near";
  const d = Math.hypot(pos.x - view.x, pos.y - view.y, pos.z - view.z) - lengthCm / 200;
  if (d > view.radius) return null;
  // from the air: gone once the water on the way up has swallowed it, or behind the camera
  const a = view.air;
  if (a && !(seenFromAir(Math.max(0, Math.hypot(pos.x - view.x, pos.z - view.z) - lengthCm / 200), -pos.y - lengthCm / 200, a.y, a.waterRadius) && inAirWedge(pos.x - view.x, pos.z - view.z, a, 3 * a.y + 1))) return null;
  return d < FISH_LOD_NEAR_M ? "near" : "far";
}

/** Model detail per LOD and quality (near is what each quality always drew). */
export function fishDetails(q: RenderCtx["gfx"]["quality"]): Record<Lod, (typeof DETAIL)[keyof typeof DETAIL]> {
  return q === "low" ? { near: DETAIL.low, far: DETAIL.far } : { near: DETAIL.high, far: DETAIL.low };
}

/** Stable tail-beat phase per fish id, so a fish keeps its stroke when it changes instance slot or LOD. */
const phaseOf = (id: number): number => (((id * 2654435761) >>> 0) / 4294967296) * 20;

/**
 * Pike meshes (one per sim pike) and instanced prey fish. Prey come in two LODs (FISH_LOD_NEAR_M) and are dropped
 * past the fog radius; rival pike switch to the coarser model when far. `envMap` is for tests (no WebGL there).
 */
export function buildFish(
  ctx: RenderCtx,
  envMap: THREE.Texture = waterEnvironment(ctx.renderer),
): { update(player: PikeState, hidePlayer?: boolean, view?: FishView): void; setTailBeat(player: PikeState): void; dispose(): void } {
  const pikeUniforms = { uTime: ctx.uTime, uWag: { value: 0.06 }, uFreq: { value: 6 } };
  const preyUniforms = { uTime: ctx.uTime, uWag: { value: 0.05 }, uFreq: { value: 14 } };
  // an eel's wave runs through its whole body
  const SNAKE = { value: 1 };
  const snakePreyUniforms = { ...preyUniforms, uWag: { value: 0.045 }, uSnake: SNAKE };
  const preyMeshes = new Map<PreyKind, Record<Lod, THREE.InstancedMesh>>();
  const pikeMeshes = new Map<number, THREE.Mesh>();
  const tmp = new THREE.Object3D();
  const fishMats: THREE.MeshStandardMaterial[] = [];
  const details = fishDetails(ctx.gfx.quality);
  // humans are drawn as their species (the start screen's Species), rival pike always as pike
  const humanSkin = skinOf(ctx.sim.settings.species) as FishSpecies;
  // a crayfish or crab player is drawn with the crustacean model (vertex colours, no tail wag or outline)
  // a snake-like player: the player's own beat (setTailBeat), through the whole body
  const humanUniforms = ANATOMY[humanSkin]?.snake ? { ...pikeUniforms, uSnake: SNAKE } : pikeUniforms;
  const humanCrawler = humanSkin !== "pike" && isCrawler(ctx.sim.p.prey[humanSkin as PreyKind]);
  const crawlerGeo = humanCrawler ? crustaceanGeometryFor(humanSkin, "hero") : null;
  /** the crawler player's leg swing and pose, and how far a crab is turned side on */
  const crawlerShell = shellPose();
  const crawlerPoser = new CrawlerPoser(0);
  const crab = humanCrawler && goesSideways(humanSkin as PreyKind);
  let sideOn = 0;
  let crawlerAt = ctx.uTime.value;
  const poseCrawler = (pk: PikeState): void => {
    const dt = Math.min(0.1, Math.max(0, ctx.uTime.value - crawlerAt));
    crawlerAt = ctx.uTime.value;
    const mode = playerMode(pk, menaceDistance(ctx.sim, pk));
    crawlerPoser.step(mode, 0, crab, dt);
    if (crab) sideOn = sidewaysTurn(sideOn, mode, dt);
    setShellPose(crawlerShell, crawlerPoser, Math.min(1, pk.speed / ((pk.lengthCm / 100) * 0.8)));
  };
  const pikeGeo = { hero: crawlerGeo ?? buildFishModel(humanSkin, DETAIL.hero), rival: buildFishModel("pike", DETAIL.high), rivalFar: buildFishModel("pike", details.far) };
  const humanGeo = crawlerGeo ?? (humanSkin === "pike" ? pikeGeo.rival : buildFishModel(humanSkin, DETAIL.high));
  // stylised outlines (camera layer OUTLINE_LAYER); fish geometry is unit length, so thickness is a body-length share
  const pikeOutline = outlineMaterial(ctx, OUTLINE_FRAC, { uniforms: pikeUniforms, instanced: false });
  const humanOutline = humanUniforms === pikeUniforms ? pikeOutline : outlineMaterial(ctx, OUTLINE_FRAC, { uniforms: humanUniforms, instanced: false });
  const preyOutline = outlineMaterial(ctx, OUTLINE_FRAC, { uniforms: preyUniforms, instanced: true });
  const snakeOutline = outlineMaterial(ctx, OUTLINE_FRAC, { uniforms: snakePreyUniforms, instanced: true });
  const preyOutlines = new Map<PreyKind, Record<Lod, THREE.InstancedMesh>>();
  const phaseAttrs = new Map<PreyKind, Record<Lod, THREE.InstancedBufferAttribute>>();

  // shadows wag with their fish
  const depthFor = (u: WagUniforms, instanced: boolean): THREE.MeshDepthMaterial => {
    const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    addTailWag(m, u, instanced);
    m.customProgramCacheKey = () => (instanced ? "preydepth" : "pikedepth");
    return m;
  };
  const pikeDepth = depthFor(pikeUniforms, false);
  const humanDepth = humanUniforms === pikeUniforms ? pikeDepth : depthFor(humanUniforms, false);
  const preyDepth = depthFor(preyUniforms, true);
  const snakeDepth = depthFor(snakePreyUniforms, true);

  const maxFor = (kind: PreyKind): number => (isArcadeOnly(ctx.sim.p.prey[kind]) ? MAX_ARCADE_ONLY : MAX_PREY);
  const crustaceans = buildCrustaceans(ctx, envMap);
  fishMats.push(crustaceans.material);
  const PREY_KINDS = (Object.keys(ctx.sim.p.prey) as PreyKind[]).filter((k) => !isCrawler(ctx.sim.p.prey[k])) as (PreyKind & FishSpecies)[];
  for (const kind of PREY_KINDS) {
    const cap = maxFor(kind);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.15, envMap, envMapIntensity: 1 });
    fishMats.push(mat);
    const snake = !!ANATOMY[kind].snake;
    addTailWag(mat, snake ? snakePreyUniforms : preyUniforms, true);
    applyFishSkin(mat, ctx, kind, 1, PREY_RIM, PREY_FILL);
    applyCaustics(mat, ctx);
    applyWater(mat, ctx);
    const meshes = {} as Record<Lod, THREE.InstancedMesh>;
    const hulls = {} as Record<Lod, THREE.InstancedMesh>;
    const phases = {} as Record<Lod, THREE.InstancedBufferAttribute>;
    for (const lod of LODS) {
      // both LODs share the material: one shader program per species, as before
      const g = buildFishModel(kind, details[lod]);
      phases[lod] = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      g.setAttribute("aPhase", phases[lod]);
      const mesh = new THREE.InstancedMesh(g, mat, cap);
      mesh.name = `${kind} ${lod}`;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = snake ? snakeDepth : preyDepth;
      mesh.count = 0;
      meshes[lod] = mesh;
      ctx.scene.add(mesh);
      const hull = new THREE.InstancedMesh(g, snake ? snakeOutline : preyOutline, cap);
      hull.name = `${kind} ${lod} outline`;
      hull.instanceMatrix = mesh.instanceMatrix; // same placements as the fish
      hull.frustumCulled = false;
      hull.count = 0;
      hull.layers.set(OUTLINE_LAYER);
      hulls[lod] = hull;
      ctx.scene.add(hull);
    }
    preyMeshes.set(kind, meshes);
    preyOutlines.set(kind, hulls);
    phaseAttrs.set(kind, phases);
  }

  // yolk sac: a translucent amber ellipsoid under the head of a hatchling (child of the pike mesh, so unit-length coordinates)
  const yolkGeo = new THREE.SphereGeometry(1, 14, 10);
  const yolkMat = new THREE.MeshStandardMaterial({ color: 0xe8b84a, emissive: 0x5a3a08, roughness: 0.3, transparent: true, opacity: 0.75 });
  const yolkSacs = new Map<number, THREE.Mesh>();

  /** isPlayer: the local player (hero detail); human: any player's pike (player colouring, not the darker rival tint). */
  const ensurePike = (pk: PikeState, isPlayer: boolean, human = isPlayer): THREE.Mesh => {
    let m = pikeMeshes.get(pk.id);
    if (!m && human && crawlerGeo) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05, envMap, envMapIntensity: 1 });
      fishMats.push(mat);
      applyShell(mat, ctx, crawlerShell);
      applyCaustics(mat, ctx);
      applyWater(mat, ctx);
      m = new THREE.Mesh(crawlerGeo, mat);
      m.castShadow = m.receiveShadow = true;
      m.name = isPlayer ? "player crawler" : "crawler";
      m.rotation.order = "YZX";
      m.frustumCulled = false;
      pikeMeshes.set(pk.id, m);
      ctx.scene.add(m);
    }
    if (!m) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.15, envMap, envMapIntensity: 1 });
      fishMats.push(mat);
      addTailWag(mat, human ? humanUniforms : pikeUniforms, false);
      applyFishSkin(mat, ctx, human ? humanSkin : "pike", human ? 1 : RIVAL_TINT, 0);
      applyCaustics(mat, ctx);
      applyWater(mat, ctx);
      m = new THREE.Mesh(isPlayer ? pikeGeo.hero : human ? humanGeo : pikeGeo.rival, mat);
      m.name = isPlayer ? "player pike" : "pike";
      m.rotation.order = "YZX";
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.customDepthMaterial = human ? humanDepth : pikeDepth;
      const hull = new THREE.Mesh(m.geometry, human ? humanOutline : pikeOutline);
      hull.name = "pike outline";
      hull.layers.set(OUTLINE_LAYER);
      hull.frustumCulled = false;
      m.add(hull);
      pikeMeshes.set(pk.id, m);
      ctx.scene.add(m);
    }
    return m;
  };

  return {
    /** Tail beat follows the player's swimming speed. */
    setTailBeat(player) {
      const L = player.lengthCm / 100;
      pikeUniforms.uFreq.value = 3 + 9 * Math.min(1, player.speed / (L * 4));
      pikeUniforms.uWag.value = 0.04 + 0.08 * Math.min(1, player.speed / (L * 3));
    },
    update(player, hidePlayer = false, view) {
      // reflections dim with the light in the water (night, depth)
      const envI = 0.25 + 0.95 * ctx.water.uWaterLight.value;
      for (const m of fishMats) m.envMapIntensity = envI;
      for (const m of pikeMeshes.values()) m.visible = false; // a pike that left the lake (the tyrant) is no longer listed
      // the Old Tyrant (game boss) glows a dull red while the fight is on
      const ty = ctx.sim.tyrant;
      const tyrantId = ty ? (ty.outcome ? null : ty.id) : ctx.sim.tyrantSeenId;
      for (const pk of ctx.sim.pikes) {
        const mesh = ensurePike(pk, pk === player, pk === player || ctx.sim.isHuman(pk));
        mesh.visible = pk.alive && !(hidePlayer && pk === player);
        (mesh.material as THREE.MeshStandardMaterial).emissive.setHex(pk.id === tyrantId ? TYRANT_GLOW : 0x000000);
        mesh.position.set(pk.pos.x, pk.pos.y, pk.pos.z);
        mesh.rotation.set(0, -pk.yaw, pk.pitch);
        if (crawlerGeo && mesh.geometry === crawlerGeo) {
          if (pk === player) poseCrawler(pk);
          mesh.position.y -= (pk.lengthCm / 100) * STAND; // the model stands on y = 0
          mesh.rotation.set(0, -(pk.yaw + sideOn), pk.pitch + crawlerPoser.raise * REAR_UP);
        }
        mesh.scale.setScalar(pk.lengthCm / 100);
        if (mesh.geometry !== pikeGeo.hero && !(humanSkin !== "pike" && ctx.sim.isHuman(pk))) {
          // rival pike: coarse model when far, never hidden by distance (three's compile() traverses hidden meshes too,
          // so the start-up shader compile does not depend on this)
          const geo = pk === player || fishLod(pk.pos, pk.lengthCm, view) === "near" ? pikeGeo.rival : pikeGeo.rivalFar;
          mesh.geometry = geo;
          (mesh.children[0] as THREE.Mesh).geometry = geo;
        }
        const yolk = ctx.sim.isHuman(pk) ? yolkFrac(pk.lengthCm) : 0;
        let sac = yolkSacs.get(pk.id);
        if (yolk > 0 && !sac) {
          sac = new THREE.Mesh(yolkGeo, yolkMat);
          sac.frustumCulled = false;
          mesh.add(sac);
          yolkSacs.set(pk.id, sac);
        }
        if (sac) {
          sac.visible = yolk > 0;
          sac.position.set(0.2, -0.045, 0);
          sac.scale.set(0.16 * (0.4 + 0.6 * yolk), 0.07 * (0.4 + 0.6 * yolk), 0.06 * (0.4 + 0.6 * yolk));
        }
      }
      const counts = new Map<PreyKind, number>(); // per kind, near + far together (the instance budget)
      const slots = { near: new Map<PreyKind, number>(), far: new Map<PreyKind, number>() };
      for (const f of ctx.sim.prey) {
        if (!preyMeshes.has(f.kind)) continue; // crustaceans are drawn by buildCrustaceans
        const used = counts.get(f.kind) ?? 0;
        if (used >= maxFor(f.kind)) continue;
        counts.set(f.kind, used + 1);
        const lod = fishLod(f.pos, f.lengthCm, view);
        if (!lod) continue;
        const mesh = preyMeshes.get(f.kind)![lod];
        const i = slots[lod].get(f.kind) ?? 0;
        slots[lod].set(f.kind, i + 1);
        const sp = len(f.vel);
        const yaw = sp > 0.01 ? Math.atan2(f.vel.z, f.vel.x) : 0;
        const pitch = sp > 0.01 ? Math.asin(Math.max(-1, Math.min(1, f.vel.y / sp))) : 0;
        tmp.position.set(f.pos.x, f.pos.y, f.pos.z);
        tmp.rotation.order = "YZX";
        tmp.rotation.set(0, -yaw, pitch);
        tmp.scale.setScalar(f.lengthCm / 100);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        phaseAttrs.get(f.kind)![lod].setX(i, phaseOf(f.id));
      }
      crustaceans.update(view);
      for (const [kind, meshes] of preyMeshes) {
        for (const lod of LODS) {
          const mesh = meshes[lod];
          mesh.count = slots[lod].get(kind) ?? 0;
          mesh.instanceMatrix.needsUpdate = true;
          phaseAttrs.get(kind)![lod].needsUpdate = true;
          preyOutlines.get(kind)![lod].count = mesh.count;
        }
      }
    },
    dispose() {
      crustaceans.dispose();
      for (const m of pikeMeshes.values()) {
        ctx.scene.remove(m);
        (m.material as THREE.Material).dispose();
      }
      yolkGeo.dispose();
      yolkMat.dispose();
      pikeGeo.hero.dispose();
      pikeGeo.rival.dispose();
      pikeGeo.rivalFar.dispose();
      if (humanGeo !== pikeGeo.rival && humanGeo !== pikeGeo.hero) humanGeo.dispose();
      envMap.dispose();
      for (const m of [pikeDepth, humanDepth, preyDepth, snakeDepth, pikeOutline, humanOutline, preyOutline, snakeOutline]) m.dispose();
      for (const h of preyOutlines.values()) ctx.scene.remove(h.near, h.far); // geometry and matrix belong to the fish meshes
      for (const ms of preyMeshes.values()) {
        for (const m of [ms.near, ms.far]) {
          ctx.scene.remove(m);
          m.geometry.dispose();
          m.dispose();
        }
        (ms.near.material as THREE.Material).dispose();
      }
    },
  };
}
