import * as THREE from "three";
import type { Environment } from "../sim/environment";
import type { RenderCtx } from "./ctx";
import type { GfxQuality, GfxStyle } from "./gfxSettings";
import { absorptionFragment, absorptionPars, absorptionVertex, absorptionVertexPars } from "./shaders/absorption.glsl";
import { smoothShadowPars } from "./shaders/shadow.glsl";
import { toonFragment } from "./shaders/toon.glsl";
import { causticFragment, causticFragmentPars, causticVertex, causticVertexPars } from "./shaders/caustics.glsl";
import { STYLES } from "./waterStyle";
import type { WaterId } from "../sim/waters";
import type { World } from "../sim/world";
import { domeFragment, domeVertex, snellFragment, snellVertex } from "./shaders/snell.glsl";

type RGB = [number, number, number];

/** Water colours (sRGB 0..1), absorption per metre and the minimum ambient term. */
export interface WaterLook {
  shallow: RGB;
  deep: RGB;
  density: number;
  ambientFloor: number;
  /** Flat depth bands for the stylised look; 0 = smooth gradient. */
  bands: number;
}

const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
/** The lake by night; another water keeps its own cast after dark. */
const NIGHT_SHALLOW = hex(0x2b4c5e);
const NIGHT_DEEP = hex(0x0d1d27);
const atNight = (night: RGB, day: RGB, lakeDay: RGB): RGB => night.map((v, i) => (v * day[i]!) / lakeDay[i]!) as RGB;
/** Summer algae make the water greener; winter water is bluer and clearer. */
const SEASON_TINT: Record<Environment["season"], RGB> = {
  winter: [0.94, 1.03, 1.14],
  spring: [1, 1, 1],
  summer: [0.93, 1.05, 0.86],
  autumn: [1.04, 0.99, 0.9],
};

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => x * x * (3 - 2 * x);
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function grade(c: RGB, tint: RGB, style: GfxStyle): RGB {
  let out: RGB = [c[0] * tint[0], c[1] * tint[1], c[2] * tint[2]];
  if (style === "stylised") {
    // A little more saturation and brightness for the painted look.
    const l = (out[0] + out[1] + out[2]) / 3;
    out = out.map((v) => (l + (v - l) * 1.25) * 1.08) as RGB;
  }
  return out.map(clamp01) as RGB;
}

/** Day/night blend: 0 in the dark, 1 from mid-morning. */
const dayness = (light: number): number => smooth(clamp01((light - 0.04) / 0.86));

export function waterLook(env: Pick<Environment, "light" | "season" | "visibilityM">, style: GfxStyle, id: WaterId = "lake"): WaterLook {
  const t = dayness(env.light);
  const tint = SEASON_TINT[env.season];
  const shallow = hex(STYLES[id].shallow), deep = hex(STYLES[id].deep);
  return {
    shallow: grade(mixRGB(atNight(NIGHT_SHALLOW, shallow, hex(STYLES.lake.shallow)), shallow, t), tint, style),
    deep: grade(mixRGB(atNight(NIGHT_DEEP, deep, hex(STYLES.lake.deep)), deep, t), tint, style),
    density: 2.2 / Math.max(env.visibilityM, 1.5),
    ambientFloor: 0.03 + 0.22 * (1 - t) + (style === "stylised" ? 0.02 : 0),
    bands: style === "stylised" ? STYLISED_BANDS : 0,
  };
}

export const STYLISED_BANDS = 4;

/** Depth fraction in `bands` flat steps with soft edges when bands > 1 (same as the GLSL waterTint). */
export function bandDepth(t: number, bands: number): number {
  if (bands <= 1) return t;
  const k = Math.min(Math.floor(t * bands), bands - 1);
  return (k + (k < bands - 1 ? smooth(clamp01((t * bands - k - 0.7) / 0.3)) : 0)) / (bands - 1);
}

/** Water colour at a depth: shallow to deep by depth/maxDepth, smoothstepped (same as the GLSL waterTint). */
export function absorptionColor(depthM: number, look: WaterLook, maxDepth: number): RGB {
  return mixRGB(look.shallow, look.deep, smooth(bandDepth(clamp01(depthM / maxDepth), look.bands)));
}

/** Golden hour: 1 with the sun low (dawn and dusk), 0 at night and by day. */
export function goldenHour(light: number): number {
  return smooth(clamp01((light - 0.06) / 0.2)) * (1 - smooth(clamp01((light - 0.4) / 0.45)));
}

/** Unit vector toward the sun: high at noon, low at dawn and dusk. Writes into `out`. */
export function sunDirection(light: number, out: THREE.Vector3): THREE.Vector3 {
  const lift = 0.45 + 1.9 * clamp01(light);
  return out.set(0.8, lift, 0.42).normalize();
}

/** The sun ray bends toward the vertical under water (n = 1.33). Unit vector toward the light, seen from below. */
export function refractedSun(sun: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const horiz = Math.hypot(sun.x, sun.z);
  if (horiz < 1e-4) return out.set(0, 1, 0);
  const sinT = Math.min(1, horiz) / 1.33;
  return out.set((sun.x / horiz) * sinT, Math.sqrt(1 - sinT * sinT), (sun.z / horiz) * sinT);
}

/** Uniforms shared by every material that applyWater touches and by the surface shader. Colours are linear. */
export interface WaterUniforms {
  uWaterShallow: { value: THREE.Color };
  uWaterDeep: { value: THREE.Color };
  uWaterDensity: { value: number };
  /** How fast red, green and blue go: on the way to the eye, and of the daylight on its way down. */
  uWaterTakes: { value: THREE.Vector3 };
  uWaterSinks: { value: THREE.Vector3 };
  uWaterFloor: { value: number };
  uWaterMaxDepth: { value: number };
  /** Env light 0..1, drives the caustic fade. */
  uWaterLight: { value: number };
  /** The sky above the water (linear), for the surface seen from the air and the sky dome. */
  uAirZenith: { value: THREE.Color };
  uAirHorizon: { value: THREE.Color };
  /** Unit vector toward the sun. */
  uSunDir: { value: THREE.Vector3 };
  /** Toward the sun as refracted into the water; its length is the daylight 0..1. */
  uWaterSun: { value: THREE.Vector3 };
  /** Colour of the sunlight (linear): white at noon, golden when the sun is low. */
  uSunColor: { value: THREE.Color };
  /** Stylised look: flat depth bands (0 = smooth) and the 3-band toon light ramp (0 off, 1 on). */
  uWaterBands: { value: number };
  uToon: { value: number };
}

export function createWaterUniforms(maxDepth: number, id: WaterId = "lake"): WaterUniforms {
  return {
    uWaterTakes: { value: new THREE.Vector3(...STYLES[id].takes) },
    uWaterSinks: { value: new THREE.Vector3(...STYLES[id].sinks) },
    uWaterShallow: { value: new THREE.Color() },
    uWaterDeep: { value: new THREE.Color() },
    uWaterDensity: { value: 0.3 },
    uWaterFloor: { value: 0.06 },
    uWaterMaxDepth: { value: maxDepth },
    uWaterLight: { value: 1 },
    uAirZenith: { value: new THREE.Color() },
    uAirHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(10, 30, 5).normalize() },
    uWaterSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uWaterBands: { value: 0 },
    uToon: { value: 0 },
  };
}

/** Caustic brightness factor 0..1 at a depth: day/night blend times exp(-0.34 d). Mirrors causticStrength in the GLSL. */
export function causticStrength(depthM: number, light: number): number {
  return dayness(light) * Math.exp(-Math.max(0, depthM) * 0.34);
}

const CAUSTIC_KEY = "|caustic3";

/**
 * Adds animated caustics to a lit material. Chains earlier onBeforeCompile; apply BEFORE applyWater.
 * On Low they are drawn only where `onLow` asks for them (the bed and the animals): the pattern is the dearest part of
 * every pixel, and reeds and weeds cover the screen several times over.
 */
export function applyCaustics(mat: THREE.Material, ctx: RenderCtx, onLow = false): void {
  const drawn = onLow || ctx.gfx.quality !== "low";
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uTime = ctx.uTime;
    shader.uniforms.uWaterLight = ctx.water.uWaterLight;
    shader.uniforms.uWaterSun = ctx.water.uWaterSun;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${causticVertexPars}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${causticVertex}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${causticFragmentPars}`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${drawn ? causticFragment : ""}`);
  };
  mat.customProgramCacheKey = () => baseKey + CAUSTIC_KEY + (drawn ? "" : "off");
}

const WATER_KEY = "|water5";

/** Adds water-volume absorption to a built-in material. Chains any earlier onBeforeCompile (sway, tail wag). */
export function applyWater(mat: THREE.Material, ctx: RenderCtx): void {
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, ctx.water);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${absorptionVertexPars}`)
      .replace("#include <project_vertex>", `#include <project_vertex>${absorptionVertex}`);
    let fs = shader.fragmentShader
      .replace("#include <common>", `#include <common>${absorptionVertexPars}${absorptionPars}`)
      .replace("#include <shadowmap_pars_fragment>", smoothShadowPars)
      .replace("#include <tonemapping_fragment>", `${absorptionFragment}\n#include <tonemapping_fragment>`);
    // lit materials get the stylised toon ramp (a uniform switch, so the style changes without recompiling)
    if (fs.includes("#include <lights_fragment_end>")) fs = fs.replace("#include <opaque_fragment>", `${toonFragment}\n#include <opaque_fragment>`);
    shader.fragmentShader = fs;
  };
  // The wrapper's source is the same for every material, so key on what it wraps.
  mat.customProgramCacheKey = () => baseKey + WATER_KEY;
}

export function noiseTexture(rng: () => number): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(rng() * 256);
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Day sky is HDR (> 1) so the window reads as the brightest thing on screen through the absorption.
const DAY_SKY = new THREE.Color().setRGB(0.62, 0.8, 0.95, THREE.SRGBColorSpace).multiplyScalar(1.15);
const DAY_SKY_EDGE = new THREE.Color().setRGB(0.7, 0.82, 0.84, THREE.SRGBColorSpace);
const NIGHT_SKY = new THREE.Color().setRGB(0.16, 0.22, 0.32, THREE.SRGBColorSpace);
const NIGHT_SKY_EDGE = new THREE.Color().setRGB(0.09, 0.13, 0.19, THREE.SRGBColorSpace);

const AIR_ZENITH_DAY = new THREE.Color().setRGB(0.32, 0.55, 0.9, THREE.SRGBColorSpace);
const AIR_HORIZON_DAY = new THREE.Color().setRGB(0.78, 0.86, 0.93, THREE.SRGBColorSpace);
const AIR_ZENITH_NIGHT = new THREE.Color().setRGB(0.02, 0.03, 0.08, THREE.SRGBColorSpace);
const AIR_HORIZON_NIGHT = new THREE.Color().setRGB(0.08, 0.1, 0.16, THREE.SRGBColorSpace);

const GOLD = new THREE.Color(1, 0.62, 0.3);

/** Sets the shared uniforms that follow the time of day, season and clarity (all but the sky colours). */
export function setWaterLight(u: WaterUniforms, env: Pick<Environment, "light" | "season" | "visibilityM">, style: GfxStyle, id: WaterId = "lake"): WaterLook {
  const look = waterLook(env, style, id);
  u.uWaterShallow.value.setRGB(...look.shallow, THREE.SRGBColorSpace);
  u.uWaterDeep.value.setRGB(...look.deep, THREE.SRGBColorSpace);
  u.uWaterDensity.value = look.density;
  u.uWaterFloor.value = look.ambientFloor;
  u.uWaterLight.value = env.light;
  u.uWaterBands.value = look.bands;
  u.uToon.value = style === "stylised" ? 1 : 0;
  const gold = goldenHour(env.light);
  sunDirection(env.light, u.uSunDir.value);
  refractedSun(u.uSunDir.value, u.uWaterSun.value).multiplyScalar(Math.max(dayness(env.light), 0.6 * gold));
  u.uSunColor.value.setRGB(1, 0.95, 0.84).lerp(GOLD, gold);
  return look;
}

/** The water volume (shared uniforms, background) and the surface seen from below (Snell's window). */
export function buildWater(ctx: RenderCtx): { update(env: Environment, cameraY: number): void; dispose(): void } {
  const w = ctx.sim.world;
  const noise = noiseTexture(ctx.rng(777));
  const uniforms = { ...ctx.water, uTime: ctx.uTime, uSky: { value: new THREE.Color() }, uSkyEdge: { value: new THREE.Color() }, uNoise: { value: noise } };
  const g = new THREE.PlaneGeometry(w.size, w.size).rotateX(Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: snellVertex,
    fragmentShader: snellFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.position.y = 0;
  ctx.scene.add(m);
  const background = new THREE.Color();
  ctx.scene.background = background;
  // open water behind everything, in the same colour that objects fade to
  const domeGeo = new THREE.SphereGeometry(1, 32, 24);
  const domeMat = new THREE.ShaderMaterial({ uniforms: { ...ctx.water }, vertexShader: domeVertex, fragmentShader: domeFragment, side: THREE.BackSide, depthWrite: false, depthTest: false });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = "open water";
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  ctx.scene.add(dome);
  const golden = new THREE.Color();

  return {
    update(env, cameraY) {
      const u = ctx.water;
      const look = setWaterLight(u, env, ctx.gfx.style, w.shape);
      const t = dayness(env.light);
      const gold = goldenHour(env.light);
      dome.visible = cameraY <= 0;
      u.uAirZenith.value.copy(AIR_ZENITH_NIGHT).lerp(AIR_ZENITH_DAY, t);
      u.uAirHorizon.value.copy(AIR_HORIZON_NIGHT).lerp(AIR_HORIZON_DAY, t);
      u.uAirHorizon.value.lerp(golden.setRGB(1, 0.55, 0.26), gold * 0.75);
      if (cameraY > 0) background.copy(u.uAirHorizon.value);
      else background.setRGB(...absorptionColor(Math.max(0, -cameraY), look, u.uWaterMaxDepth.value), THREE.SRGBColorSpace);
      uniforms.uSky.value.copy(NIGHT_SKY).lerp(DAY_SKY, t);
      uniforms.uSkyEdge.value.copy(NIGHT_SKY_EDGE).lerp(DAY_SKY_EDGE, t).lerp(golden.setRGB(1, 0.5, 0.22), gold * 0.8);
    },
    dispose() {
      ctx.scene.remove(m, dome);
      domeGeo.dispose();
      domeMat.dispose();
      if (ctx.scene.background === background) ctx.scene.background = null;
      g.dispose();
      mat.dispose();
      noise.dispose();
    },
  };
}

/** Number of light-shaft quads: for the stylised High look (the realistic look marches its beams through the water, see volume.glsl). */
export function shaftCount(q: GfxQuality): number {
  return q === "low" ? 0 : 24;
}

const SHAFT_BOX = 24; // shafts wrap in a box this wide around the camera
const SHAFT_LEN = 9;

const shaftVertex = /* glsl */ `
attribute vec4 aShaft; // x and z at the surface; width; how deep it reaches before the bed swallows it
attribute float aPhase;
uniform vec3 uCam;
uniform vec3 uAxis;     // unit, pointing down along the refracted sun ray
uniform float uLen;
varying vec2 vUv;
varying float vPhase;
varying float vDepth;
varying float vReach;
varying float vDist;
void main() {
  vec3 top = vec3(aShaft.x, -0.02, aShaft.y);
  vec3 along = uAxis * (position.y * uLen);       // position.y in 0..1
  vec3 mid = top + uAxis * (0.5 * uLen);
  vec3 side = normalize(cross(uAxis, normalize(uCam - mid))) * aShaft.z;
  vec3 world = top + along + side * position.x;   // position.x in -0.5..0.5
  vUv = vec2(position.x + 0.5, position.y);
  vPhase = aPhase;
  vDepth = -world.y;
  vReach = aShaft.w;
  vDist = distance(world, uCam);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

const shaftFragment = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform float uWaterDensity;
uniform vec3 uTint;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vPhase;
varying float vDepth;
varying float vReach;
varying float vDist;
void main() {
  if (vReach <= 0.0) discard; // it would stand in the bank
  float edge = sin(vUv.x * 3.14159);
  edge *= edge;
  float flicker = texture2D(uNoise, vec2(vUv.x * 0.35 + vPhase, vUv.y * 0.12 - uTime * 0.025)).r;
  flicker = 0.45 + 0.9 * flicker;
  float fall = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y)) * exp(-vDepth * 0.28) * (1.0 - smoothstep(0.35 * vReach, 0.85 * vReach, vDepth));
  float near = smoothstep(0.8, 3.0, vDist);       // a shaft hugging the lens would fill the screen
  float fog = exp(-vDist * uWaterDensity * 0.9);
  float a = edge * flicker * fall * near * fog * uStrength;
  gl_FragColor = vec4(uTint, a); // additive blending multiplies by alpha itself
}`;

/** The shafts' colour in the lake; elsewhere it leans to the colour of the water there. */
const SHAFT_TINT: RGB = [0.85, 0.95, 0.8];

export interface Shafts {
  update(env: Environment, cam: THREE.Vector3): void;
  setWater(id: WaterId): void;
  dispose(): void;
}

/** Sunlight shafts hanging from the surface (additive, noise-scrolled, depth-faded), clear of the bed of `world`. Stylised look only; empty on low. */
export function buildShafts(ctx: RenderCtx, world: World | null = ctx.sim.world): Shafts {
  const n = ctx.gfx.style === "stylised" ? shaftCount(ctx.gfx.quality) : 0;
  if (n === 0) return { update() {}, setWater() {}, dispose() {} };
  const rng = ctx.rng(4242);
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // x -0.5..0.5, y 0..1
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const spots: { x: number; z: number; width: number }[] = [];
  const phase = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    spots.push({ x: (rng() - 0.5) * SHAFT_BOX, z: (rng() - 0.5) * SHAFT_BOX, width: 0.6 + rng() * 1.6 });
    phase[i] = rng() * 10;
  }
  const shaft = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("aShaft", shaft);
  g.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
  g.instanceCount = n;
  const noise = noiseTexture(ctx.rng(4343));
  const axis = new THREE.Vector3();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() },
      uAxis: { value: axis },
      uLen: { value: SHAFT_LEN },
      uTime: ctx.uTime,
      uStrength: { value: 0 },
      uWaterDensity: ctx.water.uWaterDensity,
      uTint: { value: new THREE.Color(...SHAFT_TINT) },
      uNoise: { value: noise },
    },
    vertexShader: shaftVertex,
    fragmentShader: shaftFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  ctx.scene.add(m);
  quad.dispose();
  /** into a box centred on the camera, so the shafts never run out */
  const wrap = (at: number, cam: number): number => cam + (((((at - cam) / SHAFT_BOX + 0.5) % 1) + 1) % 1) * SHAFT_BOX - 0.5 * SHAFT_BOX;
  const setWater = (id: WaterId): void => {
    const here = new THREE.Color(STYLES[id].shallow), lake = new THREE.Color(STYLES.lake.shallow), lean = (k: "r" | "g" | "b"): number => Math.sqrt(here[k] / lake[k]);
    (mat.uniforms.uTint!.value as THREE.Color).setRGB(SHAFT_TINT[0] * lean("r"), SHAFT_TINT[1] * lean("g"), SHAFT_TINT[2] * lean("b"));
  };
  if (world) setWater(world.shape);
  return {
    setWater,
    update(env, cam) {
      refractedSun(ctx.water.uSunDir.value, axis).negate();
      mat.uniforms.uCam!.value.copy(cam);
      spots.forEach((s, i) => {
        const x = wrap(s.x, cam.x), z = wrap(s.z, cam.z);
        let reach = 1e3;
        if (world) {
          // the bed under the opening, and where the slanting shaft comes down on it
          const under = Math.max(0, world.depthAt(x, z)), slant = -under / axis.y;
          reach = Math.max(0, Math.min(under, world.depthAt(x + axis.x * slant, z + axis.z * slant)));
        }
        shaft.setXYZW(i, x, z, s.width, reach);
      });
      shaft.needsUpdate = true;
      const under = cam.y < 0 ? 1 : 0;
      mat.uniforms.uStrength!.value = 0.45 * dayness(env.light) * under;
    },
    dispose() {
      ctx.scene.remove(m);
      g.dispose();
      mat.dispose();
      noise.dispose();
    },
  };
}
