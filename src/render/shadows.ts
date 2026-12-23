import * as THREE from "three";
import type { Vec3 } from "../sim/math";
import { WATERS } from "../sim/waters";
import type { World } from "../sim/world";
import type { RenderCtx } from "./ctx";
import type { GfxSettings } from "./gfxSettings";
import type { CullView } from "./cull";

/** The sun casts a real shadow map (High and Ultra, realistic); the decals below are then not drawn. */
export const sunShadows = (g: Pick<GfxSettings, "quality" | "style">): boolean => g.quality !== "low" && g.style === "realistic";

/** Half the width (m) of the square of water the sun's shadow map covers. A tiny fish sees little water, and that from close by: less of it, finer shadows. */
export const shadowHalfM = (lengthCm: number): number => (lengthCm < 3.5 ? 5 : lengthCm < 9 ? 8 : 13);

/** One soft shadow on the lakebed: an ellipse centred on (x, z), `len` along `yaw`, `wid` across. */
export interface ShadowSpot {
  x: number;
  z: number;
  /** world y of the decal (just above the bed) */
  y: number;
  yaw: number;
  len: number;
  wid: number;
  /** peak opacity 0..1 */
  strength: number;
}

/** Instance budget: prey (up to 600 per species, most culled by the fog) plus pikes, logs, plant patches and the boat. */
export const MAX_SHADOWS = 3000;
/** A fish this far above the bed (m) casts no visible shadow: the water scatters the light before it lands. */
export const SHADOW_REACH_M = 5;
/** The boat sits on the surface, so its shadow reaches further before the water swallows it. */
export const BOAT_SHADOW_REACH_M = 8;
/** Fish shorter than this (cm) cast none (larvae are too small to see one). */
export const MIN_SHADOW_CM = 3;
/** Darkest a shadow gets (opacity) at noon with the caster on the bed. */
const PEAK = 0.7;
/** Share of the water's absorption applied to a decal's opacity: a shadow lies on the bed, so murk should not erase it as fast as it fogs a fish. */
const FADE = 0.6;
/** Darkest a plant patch gets: dappled, never as dark as a body. */
const PLANT_PEAK = 0.3;
/** Lift above the bed so the decal does not z-fight with the terrain. */
const LIFT = 0.04;

/**
 * Opacity of a shadow cast from `height` m above the bed at day brightness `light` (0 night .. 1 noon).
 * Falls off smoothly to zero at `reach`, so shadows sharpen and darken as a fish nears the bottom.
 */
export function shadowStrength(height: number, light: number, reach = SHADOW_REACH_M): number {
  if (height >= reach) return 0;
  const k = 1 - Math.max(0, height) / reach;
  return PEAK * Math.min(1, Math.max(0, light)) * k * k;
}

/** The shadow of a fish at `pos`, or null when it is too small, too high, out of the water or too faint to matter. */
export function fishShadow(world: World, pos: Vec3, yaw: number, lengthCm: number, light: number): ShadowSpot | null {
  if (lengthCm < MIN_SHADOW_CM || pos.y > 0) return null;
  const bed = world.bottomY(pos.x, pos.z);
  const h = pos.y - bed;
  const strength = shadowStrength(h, light);
  if (strength < 0.01) return null;
  const L = lengthCm / 100;
  // the shadow spreads (and, via strength, fades) with the height of the fish above the bed
  const spread = 1 + 0.35 * Math.max(0, h);
  return { x: pos.x, z: pos.z, y: bed + LIFT, yaw, len: L * 1.3 * spread, wid: L * 0.4 * spread, strength };
}

/** Shadows of the sunken logs: fixed, so they are computed once (strength is scaled by the light each frame). */
export function logShadows(world: World): ShadowSpot[] {
  const out: ShadowSpot[] = [];
  for (const l of world.logs) {
    const bed = world.bottomY(l.x, l.z);
    out.push({ x: l.x, z: l.z, y: bed + LIFT, yaw: l.yaw, len: l.length * 1.15, wid: l.radius * 3.4, strength: shadowStrength(Math.max(0, l.y - bed), 1) });
  }
  return out;
}

/** Shadows of reed beds and weed patches on the bed below them: fixed, round and soft, stronger for taller stands. */
export function plantShadows(world: World): ShadowSpot[] {
  const out: ShadowSpot[] = [];
  for (const r of world.reeds) {
    const bed = world.bottomY(r.x, r.z);
    out.push({ x: r.x, z: r.z, y: bed + LIFT, yaw: 0, len: r.radius * 2.2, wid: r.radius * 2.2, strength: PLANT_PEAK * Math.min(1, 0.5 + r.height / 2) });
  }
  for (const wd of world.weeds) {
    const bed = world.bottomY(wd.x, wd.z);
    out.push({ x: wd.x, z: wd.z, y: bed + LIFT, yaw: 0, len: wd.radius * 2, wid: wd.radius * 2, strength: PLANT_PEAK * Math.min(1, wd.height / 1.2) });
  }
  return out;
}

/** The angler's boat on the surface above the bed: a big, very soft shadow, visible only in the shallows. None where they stand on the bank. */
export function boatShadow(world: World, x: number, z: number, yaw: number, light: number): ShadowSpot | null {
  if (WATERS[world.shape].bank) return null;
  const bed = world.bottomY(x, z);
  const strength = shadowStrength(-bed, light, BOAT_SHADOW_REACH_M);
  if (strength < 0.01) return null;
  const spread = 1 + 0.12 * -bed;
  return { x, z, y: bed + LIFT, yaw, len: 4.6 * spread, wid: 1.9 * spread, strength };
}

/** Radial falloff texture (alpha in the green channel, which is what alphaMap reads): solid core, soft edge. */
function falloffTexture(crisp: boolean): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const r = Math.hypot((i + 0.5) / n - 0.5, (j + 0.5) / n - 0.5) * 2; // 0 centre .. 1 edge
      const t = Math.min(1, Math.max(0, (1 - r) / 0.85));
      const a = crisp ? (r < 0.9 ? 1 : 0) : t * t * (3 - 2 * t);
      const k = (j * n + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(a * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface Shadows {
  update(env: { light: number }, view?: CullView): void;
  /** Debug A/B switch: hide the decals (and skip their per-frame work) to measure what they cost on a real GPU. */
  setEnabled(on: boolean): void;
  dispose(): void;
}

/**
 * Soft shadows on the lakebed under every fish, the sunken logs, reed and weed patches and the angler's boat: instanced flat quads
 * with a radial falloff, darkening the bed (fading out with the water's absorption; crisp-edged in the stylised look). For the stylised look: the
 * realistic look has a real sun shadow map instead (scene.ts) and Low builds nothing. The sun is treated as straight overhead, so a shadow sits directly below its caster.
 */
export function buildShadows(ctx: RenderCtx): Shadows {
  if (ctx.gfx.quality === "low" || sunShadows(ctx.gfx)) return { update() {}, setEnabled() {}, dispose() {} };
  const world = ctx.sim.world;
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2); // flat, long axis along +x like a fish body
  const strengths = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHADOWS), 1);
  strengths.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aStrength", strengths);
  const tex = falloffTexture(ctx.gfx.style === "stylised");
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // The decal is not fogged toward the water colour like lit objects (a black decal would turn pale in murk); its
  // opacity fades with the same absorption instead, so a distant shadow melts into the bed.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterDensity = ctx.water.uWaterDensity;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aStrength;\nvarying float vShadowStrength;\nvarying vec3 vShadowWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvec4 shadowWp = instanceMatrix * vec4(transformed, 1.0);\nvShadowWorld = (modelMatrix * shadowWp).xyz;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvShadowStrength = aStrength;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vShadowStrength;\nvarying vec3 vShadowWorld;\nuniform float uWaterDensity;")
      .replace("#include <alphamap_fragment>", `#include <alphamap_fragment>\ndiffuseColor.a *= vShadowStrength * exp(-${FADE.toFixed(2)} * uWaterDensity * length(vShadowWorld - cameraPosition));`);
  };
  mat.customProgramCacheKey = () => "shadow-decal";
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_SHADOWS);
  mesh.name = "bed shadows";
  mesh.frustumCulled = false;
  mesh.count = 0;
  ctx.scene.add(mesh);

  const statics = [...logShadows(world), ...plantShadows(world)];
  const tmp = new THREE.Object3D();
  let n = 0;
  const put = (s: ShadowSpot, scale = 1): void => {
    if (n >= MAX_SHADOWS) return;
    tmp.position.set(s.x, s.y, s.z);
    tmp.rotation.set(0, -s.yaw, 0);
    tmp.scale.set(s.len, 1, s.wid);
    tmp.updateMatrix();
    mesh.setMatrixAt(n, tmp.matrix);
    strengths.setX(n, s.strength * scale);
    n++;
  };
  const near = (x: number, z: number, view: CullView | undefined): boolean => !view || Math.hypot(x - view.x, z - view.z) <= view.radius;

  let enabled = true;
  return {
    setEnabled(on) {
      enabled = on;
      mesh.visible = on;
    },
    update(env, view) {
      if (!enabled) return;
      n = 0;
      const light = env.light;
      for (const l of statics) if (l.strength * light >= 0.01 && near(l.x, l.z, view)) put(l, light);
      for (const pk of ctx.sim.pikes) {
        if (!pk.alive || !near(pk.pos.x, pk.pos.z, view)) continue;
        const s = fishShadow(world, pk.pos, pk.yaw, pk.lengthCm, light);
        if (s) put(s);
      }
      for (const f of ctx.sim.prey) {
        if (n >= MAX_SHADOWS) break;
        if (!near(f.pos.x, f.pos.z, view)) continue;
        const sp = Math.hypot(f.vel.x, f.vel.y, f.vel.z);
        const s = fishShadow(world, f.pos, sp > 0.01 ? Math.atan2(f.vel.z, f.vel.x) : 0, f.lengthCm, light);
        if (s) put(s);
      }
      const a = ctx.sim.arcade ? ctx.sim.extras.angler : null;
      if (a) {
        const s = boatShadow(world, a.boat.x, a.boat.z, a.boatYaw, light);
        if (s) put(s);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      strengths.needsUpdate = true;
    },
    dispose() {
      ctx.scene.remove(mesh);
      mesh.dispose();
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
