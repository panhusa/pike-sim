import * as THREE from "three";
import { skinOf } from "../species/profiles";
import type { PikeState } from "../sim/pike";
import { isArcadeOnly, type PreyKind } from "../sim/params";
import { aboveBed } from "./bedGrid";
import type { RenderCtx } from "./ctx";
import { inAirWedge, seenFromAir, type CullView } from "./cull";
import { OUTLINE_FRAC, OUTLINE_LAYER, outlineMaterial } from "./outline";
import { applyCaustics, applyWater } from "./water";
import { applySwim, poseBuffers, posedGeometry, posesChanged, withPose, writePose, type PoseBuffers } from "./fishGeometry";
import { ANATOMY, buildFishModel, DETAIL } from "./fishModel";
import { GrowingModel } from "./hatchling";
import { bodyPlan, SwimPose } from "./swim";
import { lungeCandidate } from "../sim/lunge";
import { goesSideways, STAND } from "../sim/crawlerLife";
import { menaceDistance } from "../sim/hunter";
import { CrawlerPoser, playerMode, sidewaysTurn } from "./crawlerPose";
import { applyShell, buildCrustaceans, crustaceanGeometryFor, REAR_UP, setShellPose, shellPose } from "./crustacean";
import { isCrawler } from "../sim/euroSpecies";
import {
  PREY_FILL,
  PREY_RIM,
  fishMetalChunk,
  fishNormalChunk,
  fishRoughChunk,
  fishSkin,
  fishVertex,
  fishVertexPars,
  type FishSpecies,
} from "./shaders/fishSkin.glsl";

export * from "./fishGeometry";
export { SKINS, type FishSpecies, type SkinSpec } from "./shaders/fishSkin.glsl";

/** Chains the species skin onto a standard material (after the tail wag, before applyWater). `tint` darkens it, `rim` is the rim-light gain. */
export function applyFishSkin(mat: THREE.MeshStandardMaterial, ctx: RenderCtx, species: FishSpecies, tint: number, rim: number, fill = 0): void {
  const skin = fishSkin(species, tint, rim, fill);
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.side = THREE.DoubleSide;
  // the skin of the fins is see-through, except on Low, where blending costs too much
  const clear = ctx.gfx.quality !== "low";
  mat.transparent = clear;
  mat.forceSinglePass = true;
  mat.userData.solid = true; // still casts a shadow (scene.ts)
  if (clear) mat.defines = { ...mat.defines, FISH_CLEAR_FINS: "" };
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uWaterLight = ctx.water.uWaterLight;
    shader.uniforms.uSkin = { value: skin.numbers };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${fishVertexPars}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${fishVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${skin.pars}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${skin.color}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${fishRoughChunk}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${fishMetalChunk}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${fishNormalChunk}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>${skin.rim}`);
  };
  mat.customProgramCacheKey = () => `${baseKey}|${skin.program}`;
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

const STILL = { x: 0, y: 0, z: 0 };
/** Metres from a fish's middle to its belly, for each cm of length. */
const LOW = 0.0006;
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

/** A fish remembered between frames: how it holds itself. */
interface Swimmer {
  pose: SwimPose;
  /** the frame it was last seen in */
  seen: number;
  /** seconds of open jaws left after a bite (predators in the lake) */
  bite: number;
  lastCd: number;
}

/**
 * Pike meshes (one per sim pike) and instanced prey fish. Prey come in two LODs (FISH_LOD_NEAR_M) and are dropped
 * past the fog radius; rival pike switch to the coarser model when far. `envMap` is for tests (no WebGL there).
 */
export function buildFish(
  ctx: RenderCtx,
  envMap: THREE.Texture = waterEnvironment(ctx.renderer),
): { update(player: PikeState, hidePlayer?: boolean, view?: FishView): void; dispose(): void } {
  /** every fish's pose, by id: prey and pikes number separately */
  const preySwim = new Map<number, Swimmer>();
  const pikeSwim = new Map<number, Swimmer>();
  let frame = 0;
  let lastTime = ctx.uTime.value;
  const swimmer = (all: Map<number, Swimmer>, id: number, species: FishSpecies): Swimmer => {
    let w = all.get(id);
    if (!w) all.set(id, (w = { pose: new SwimPose(id, bodyPlan(species)), seen: frame, bite: 0, lastCd: 0 }));
    w.seen = frame;
    return w;
  };
  const forget = (all: Map<number, Swimmer>): void => {
    for (const [id, w] of all) if (frame - w.seen > 120) all.delete(id);
  };
  const preyMeshes = new Map<PreyKind, Record<Lod, THREE.InstancedMesh>>();
  interface PikeBody {
    mesh: THREE.Mesh;
    poses: PoseBuffers;
    /** its models with its own pose, by detail */
    models: Partial<Record<Lod, THREE.BufferGeometry>>;
    /** a person's fish hatches and grows up: its near model follows */
    growing: GrowingModel | null;
  }
  const pikeBodies = new Map<number, PikeBody>();
  const tmp = new THREE.Object3D();
  const fishMats: THREE.MeshStandardMaterial[] = [];
  const details = fishDetails(ctx.gfx.quality);
  // humans are drawn as their species (the start screen's Species), rival pike always as pike
  const humanSkin = skinOf(ctx.sim.settings.species) as FishSpecies;
  // a crayfish or crab player is drawn with the crustacean model (vertex colours, no tail wag or outline)
  const humanSnake = !!ANATOMY[humanSkin]?.snake;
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
  const fishOutline = outlineMaterial(ctx, OUTLINE_FRAC, "fish");
  const snakeOutline = outlineMaterial(ctx, OUTLINE_FRAC, "snake");
  const preyOutlines = new Map<PreyKind, Record<Lod, THREE.InstancedMesh>>();
  const preyPoses = new Map<PreyKind, Record<Lod, PoseBuffers>>();

  // shadows swim with their fish
  const depthFor = (snake: boolean): THREE.MeshDepthMaterial => {
    const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    applySwim(m, snake);
    return m;
  };
  const fishDepth = depthFor(false);
  const snakeDepth = depthFor(true);

  const maxFor = (kind: PreyKind): number => (isArcadeOnly(ctx.sim.p.prey[kind]) ? MAX_ARCADE_ONLY : MAX_PREY);
  const crustaceans = buildCrustaceans(ctx, envMap);
  fishMats.push(crustaceans.material);
  const PREY_KINDS = (Object.keys(ctx.sim.p.prey) as PreyKind[]).filter((k) => !isCrawler(ctx.sim.p.prey[k])) as (PreyKind & FishSpecies)[];
  for (const kind of PREY_KINDS) {
    const cap = maxFor(kind);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.15, envMap, envMapIntensity: 1 });
    fishMats.push(mat);
    const snake = !!ANATOMY[kind].snake;
    applySwim(mat, snake);
    applyFishSkin(mat, ctx, kind, 1, PREY_RIM, PREY_FILL);
    applyCaustics(mat, ctx);
    applyWater(mat, ctx);
    const meshes = {} as Record<Lod, THREE.InstancedMesh>;
    const hulls = {} as Record<Lod, THREE.InstancedMesh>;
    const poses = {} as Record<Lod, PoseBuffers>;
    for (const lod of LODS) {
      // both LODs share the material: one shader program per species, as before
      poses[lod] = poseBuffers(cap);
      const g = withPose(buildFishModel(kind, details[lod]), poses[lod]);
      const mesh = new THREE.InstancedMesh(g, mat, cap);
      mesh.name = `${kind} ${lod}`;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = snake ? snakeDepth : fishDepth;
      mesh.count = 0;
      meshes[lod] = mesh;
      ctx.scene.add(mesh);
      const hull = new THREE.InstancedMesh(g, snake ? snakeOutline : fishOutline, cap);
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
    preyPoses.set(kind, poses);
  }

  /** isPlayer: the local player (hero detail); human: any player's pike (player colouring, not the darker rival tint). */
  const ensurePike = (pk: PikeState, isPlayer: boolean, human = isPlayer): PikeBody => {
    const known = pikeBodies.get(pk.id);
    if (known) return known;
    const poses = poseBuffers(1);
    const crawler = human && crawlerGeo;
    const snake = human && humanSnake;
    const mat = new THREE.MeshStandardMaterial(crawler ? { vertexColors: true, roughness: 0.45, metalness: 0.05, envMap, envMapIntensity: 1 } : { color: 0xffffff, roughness: 0.4, metalness: 0.15, envMap, envMapIntensity: 1 });
    fishMats.push(mat);
    if (crawler) applyShell(mat, ctx, crawlerShell);
    else {
      applySwim(mat, snake);
      // the fish you steer is lit as clearly as its prey; a rival stays a dark shape
      if (human) applyFishSkin(mat, ctx, humanSkin, 1, 0.2, PREY_FILL);
      else applyFishSkin(mat, ctx, "pike", RIVAL_TINT, 0);
    }
    applyCaustics(mat, ctx);
    applyWater(mat, ctx);
    const growing = human && !crawler ? new GrowingModel(humanSkin, isPlayer ? DETAIL.hero : DETAIL.high, poses, isPlayer ? pikeGeo.hero : humanGeo) : null;
    const models: PikeBody["models"] = crawler ? { near: crawler } : { near: growing?.geometry ?? posedGeometry(pikeGeo.rival, poses), ...(isPlayer || (human && humanSkin !== "pike") ? {} : { far: posedGeometry(pikeGeo.rivalFar, poses) }) };
    const mesh = new THREE.Mesh(models.near!, mat);
    mesh.name = crawler ? (isPlayer ? "player crawler" : "crawler") : isPlayer ? "player pike" : "pike";
    mesh.rotation.order = "YZX";
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    if (!crawler) {
      mesh.customDepthMaterial = snake ? snakeDepth : fishDepth;
      const hull = new THREE.Mesh(mesh.geometry, snake ? snakeOutline : fishOutline);
      hull.name = "pike outline";
      hull.layers.set(OUTLINE_LAYER);
      hull.frustumCulled = false;
      mesh.add(hull);
    }
    const body = { mesh, poses, models, growing };
    pikeBodies.set(pk.id, body);
    ctx.scene.add(mesh);
    return body;
  };

  /** How a pike (rival, tyrant or player) holds itself this frame. */
  const posePike = (pk: PikeState, body: PikeBody, isPlayer: boolean, species: FishSpecies, dt: number): SwimPose => {
    const w = swimmer(pikeSwim, pk.id, species);
    const L = pk.lengthCm / 100;
    // it gathers itself when something is within reach; looked up a few times a second, it takes as long to coil
    if (frame % 8 === pk.id % 8) w.lastCd = pk.speed < 1.2 * L && pk.burstCooldown <= 0 && (isPlayer ? lungeCandidate(ctx.sim, pk) !== null : pk.ai?.mode === "hunt" && pk.ai.targetId !== null) ? 1 : 0;
    const lunge = pk.burstTimeLeft > 0 && !pk.flick;
    w.pose.step({ speed: pk.speed, yaw: pk.yaw, pitch: pk.pitch, lengthM: L, dt, aim: w.lastCd, lunge, alarm: pk.ai?.mode === "flee" ? 1 : 0, exact: true });
    writePose(body.poses, 0, w.pose);
    posesChanged(body.poses);
    return w.pose;
  };

  return {
    update(player, hidePlayer = false, view) {
      // reflections dim with the light in the water (night, depth)
      const envI = 0.25 + 0.95 * ctx.water.uWaterLight.value;
      for (const m of fishMats) m.envMapIntensity = envI;
      for (const b of pikeBodies.values()) b.mesh.visible = false; // a pike that left the lake (the tyrant) is no longer listed
      frame++;
      const dt = Math.min(0.1, Math.max(0, ctx.uTime.value - lastTime));
      lastTime = ctx.uTime.value;
      // the Old Tyrant (game boss) glows a dull red while the fight is on
      const ty = ctx.sim.tyrant;
      const tyrantId = ty ? (ty.outcome ? null : ty.id) : ctx.sim.tyrantSeenId;
      for (const pk of ctx.sim.pikes) {
        const human = pk === player || ctx.sim.isHuman(pk);
        const body = ensurePike(pk, pk === player, human);
        const { mesh } = body;
        mesh.visible = pk.alive && !(hidePlayer && pk === player);
        (mesh.material as THREE.MeshStandardMaterial).emissive.setHex(pk.id === tyrantId ? TYRANT_GLOW : 0x000000);
        mesh.position.set(pk.pos.x, aboveBed(ctx.sim.world, pk.pos, pk.lengthCm * LOW), pk.pos.z);
        mesh.scale.setScalar(pk.lengthCm / 100);
        if (crawlerGeo && mesh.geometry === crawlerGeo) {
          if (pk === player) poseCrawler(pk);
          mesh.position.y = aboveBed(ctx.sim.world, { x: pk.pos.x, y: pk.pos.y - (pk.lengthCm / 100) * STAND, z: pk.pos.z }, 0); // the model stands on y = 0
          mesh.rotation.set(0, -(pk.yaw + sideOn), pk.pitch + crawlerPoser.raise * REAR_UP);
        } else {
          const pose = posePike(pk, body, pk === player, human ? humanSkin : "pike", dt);
          body.growing?.grow(pk.lengthCm);
          mesh.rotation.set(pose.roll, -pk.yaw, pk.pitch);
          if (body.models.far) {
            // rival pike: coarse model when far, never hidden by distance (three's compile() traverses hidden meshes too,
            // so the start-up shader compile does not depend on this)
            const geo = fishLod(pk.pos, pk.lengthCm, view) === "near" ? body.models.near! : body.models.far;
            mesh.geometry = geo;
            (mesh.children[0] as THREE.Mesh).geometry = geo;
          }
        }
      }
      const river = ctx.sim.world.shape === "river";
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
        const w = swimmer(preySwim, f.id, f.kind as FishSpecies);
        const L = f.lengthCm / 100;
        // through the water: a river fish holding its place swims against the current all the while
        const c = river ? ctx.sim.world.currentAt(f.pos.x, f.pos.y, f.pos.z) : STILL;
        const vx = f.vel.x - c.x, vz = f.vel.z - c.z;
        const sp = Math.hypot(vx, f.vel.y, vz);
        // a predator's bite: its cooldown has just been set again
        const cd = f.strikeCd ?? 0;
        w.bite = cd > w.lastCd + 0.5 ? 0.25 : Math.max(0, w.bite - dt);
        w.lastCd = cd;
        w.pose.step({ speed: sp, yaw: Math.atan2(vz, vx), pitch: sp > 1e-4 ? Math.asin(Math.max(-1, Math.min(1, f.vel.y / sp))) : 0, lengthM: L, dt, alarm: f.fleeTime > 0 ? 1 : f.alert * 0.5, lunge: w.bite > 0 });
        tmp.position.set(f.pos.x, aboveBed(ctx.sim.world, f.pos, f.lengthCm * LOW), f.pos.z);
        tmp.rotation.order = "YZX";
        tmp.rotation.set(w.pose.roll, -w.pose.heading, w.pose.pitch);
        tmp.scale.setScalar(L);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        writePose(preyPoses.get(f.kind)![lod], i, w.pose);
      }
      if (frame % 60 === 0) {
        forget(preySwim);
        forget(pikeSwim);
      }
      crustaceans.update(view);
      for (const [kind, meshes] of preyMeshes) {
        for (const lod of LODS) {
          const mesh = meshes[lod];
          mesh.count = slots[lod].get(kind) ?? 0;
          mesh.instanceMatrix.needsUpdate = true;
          posesChanged(preyPoses.get(kind)![lod]);
          preyOutlines.get(kind)![lod].count = mesh.count;
        }
      }
    },
    dispose() {
      crustaceans.dispose();
      for (const { mesh, models } of pikeBodies.values()) {
        ctx.scene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        if (mesh.geometry !== crawlerGeo) for (const g of Object.values(models)) g.dispose();
      }
      pikeGeo.hero.dispose();
      pikeGeo.rival.dispose();
      pikeGeo.rivalFar.dispose();
      if (humanGeo !== pikeGeo.rival && humanGeo !== pikeGeo.hero) humanGeo.dispose();
      envMap.dispose();
      for (const m of [fishDepth, snakeDepth, fishOutline, snakeOutline]) m.dispose();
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
