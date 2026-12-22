/**
 * Fish skin v2 (MeshStandardMaterial chunks): counter-shading, species patterns (pike's pale bean
 * spots on olive, perch's wedge bars, silver roach, brass rudd), procedural scales with relief and
 * glints, gill cover, mouth line, lateral line pores, real eyes (iris, pupil, gloss), fins with rays,
 * scalloped edges and species fin colours, and per-region metalness/roughness. The European additions bring
 * freckles (ruffe), broken bars (zander) and marbling (burbot, wels).
 */
import * as THREE from "three";
import { ANATOMY, FIN } from "../fishModel";

import { EURO_SKINS, type EuroFish } from "../euroFish";

export type FishSpecies = "pike" | "perch" | "roach" | "rudd" | "bream" | "tench" | EuroFish;

export interface SkinSpec {
  back: string;
  flank: string;
  belly: string;
  /** fin colours by FIN id: dorsal1, dorsal2, anal, caudal, pectoral, pelvic */
  fins: [string, string, string, string, string, string];
  iris: string;
  pattern: "spots" | "bars" | "brokenBars" | "freckles" | "marble" | "none";
  patternColor: string;
  /** bars along the body; for freckles and marble, how many cells fit along it */
  patternCount: number;
  /** rows of dark spots on the dorsal fins and tail */
  finSpots?: string;
  /** where belly turns to flank and flank to back, as heights 0 belly .. 1 back (default: DEFAULT_SHADE) */
  counterShade?: [number, number, number, number];
  /** bright flecks in the scales, 0..1 */
  flecks?: number;
  /** scale counts: along the lateral line, and rows from belly to back on one side */
  scalesAlong: number;
  scalesAround: number;
  /** how strongly scale outlines and relief show (pike scales are tiny and embedded) */
  scaleContrast: number;
  /** flank metalness / roughness (silver fish are mirror-like) */
  metal: number;
  rough: number;
  /** curvature of the lateral line (positive = sags toward the belly mid-body) */
  lateralSag: number;
  /** fresnel sheen strength */
  sheen: number;
}

const DEFAULT_SHADE: [number, number, number, number] = [0.22, 0.42, 0.58, 0.86];

export const SKINS: Record<FishSpecies, SkinSpec> = {
  ...EURO_SKINS,
  pike: {
    back: "#3a3620",
    flank: "#857a40",
    belly: "#f0e8d2",
    fins: ["#84683c", "#84683c", "#946238", "#86663a", "#a08a58", "#9a7a48"],
    iris: "#d9b744",
    pattern: "spots",
    patternColor: "#ece3ae",
    patternCount: 60,
    scalesAlong: 120,
    scalesAround: 30,
    scaleContrast: 0.6,
    metal: 0.05,
    rough: 0.46,
    lateralSag: 0,
    sheen: 0.1,
  },
  perch: {
    back: "#2f4220",
    flank: "#a3a245",
    belly: "#ebe6cf",
    fins: ["#6e6a55", "#88825e", "#e2582a", "#c3683a", "#d1a064", "#e35b2c"],
    iris: "#d0a43c",
    pattern: "bars",
    patternColor: "#1b2412",
    patternCount: 6,
    scalesAlong: 62,
    scalesAround: 22,
    scaleContrast: 0.7,
    metal: 0.2,
    rough: 0.38,
    lateralSag: -0.04,
    sheen: 0.22,
  },
  roach: {
    back: "#2e4850",
    flank: "#c9d1d1",
    belly: "#f3f3ef",
    fins: ["#6f6a62", "#6f6a62", "#d5582f", "#7a6a60", "#c98a6a", "#d75a30"],
    iris: "#c3302a",
    pattern: "none",
    patternColor: "#000000",
    patternCount: 0,
    scalesAlong: 44,
    scalesAround: 15,
    scaleContrast: 0.75,
    metal: 0.75,
    rough: 0.27,
    lateralSag: 0.07,
    sheen: 0.6,
  },
  rudd: {
    back: "#484f26",
    flank: "#d0ad4c",
    belly: "#efe4bf",
    fins: ["#8a3a24", "#8a3a24", "#cc2a1d", "#c22d20", "#c4563a", "#cf2a1c"],
    iris: "#dca535",
    pattern: "none",
    patternColor: "#000000",
    patternCount: 0,
    scalesAlong: 40,
    scalesAround: 14,
    scaleContrast: 0.75,
    metal: 0.6,
    rough: 0.3,
    lateralSag: 0.06,
    sheen: 0.45,
  },
  bream: {
    back: "#3b3a2c",
    flank: "#a98a4a",
    belly: "#d9c88f",
    fins: ["#4a4a44", "#4a4a44", "#5a554a", "#3f3f3a", "#6a604a", "#5a554a"],
    iris: "#c9b25a",
    pattern: "none",
    patternColor: "#000000",
    patternCount: 0,
    scalesAlong: 38,
    scalesAround: 20,
    scaleContrast: 0.7,
    metal: 0.55,
    rough: 0.3,
    lateralSag: 0.05,
    sheen: 0.4,
  },
  tench: {
    back: "#212c16",
    flank: "#6b7030",
    belly: "#b49e52",
    fins: ["#344020", "#344020", "#3a4624", "#2e3a1c", "#46512a", "#46512a"],
    iris: "#c0261c",
    pattern: "none",
    patternColor: "#000000",
    patternCount: 0,
    scalesAlong: 90,
    scalesAround: 26,
    scaleContrast: 0.3,
    metal: 0.22,
    rough: 0.34,
    lateralSag: 0,
    sheen: 0.3,
    flecks: 0.5,
  },
};

/** Prey rim light strength. */
export const PREY_RIM = 0.35;
/** Daylight fill for prey (self-lit by scattered light, scaled by albedo) so they separate from the water. */
export const PREY_FILL = 0.35;

const vec3 = (hex: string, mul = 1): string => {
  const c = new THREE.Color(hex);
  return `vec3(${(c.r * mul).toFixed(4)}, ${(c.g * mul).toFixed(4)}, ${(c.b * mul).toFixed(4)})`;
};
const f = (n: number): string => n.toFixed(4);

export const fishVertexPars = /* glsl */ `
attribute float aPart;
attribute vec2 aUV;
attribute float aFin;
varying float vFishPart;
varying vec2 vFishUV;
varying float vFishSide;
varying float vFishFin;
varying float vFishLen;`;

export const fishVertex = /* glsl */ `
vFishPart = aPart;
vFishUV = aUV;
vFishFin = aFin;
vFishSide = position.z < 0.0 ? -1.0 : 1.0;
#ifdef USE_INSTANCING
vFishLen = length((modelMatrix * instanceMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
#else
vFishLen = length((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
#endif`;

export const fishFragmentPars = /* glsl */ `
varying float vFishPart;
varying vec2 vFishUV;
varying float vFishSide;
varying float vFishFin;
varying float vFishLen;
#ifndef PIKE_LIGHT
#define PIKE_LIGHT
uniform float uWaterLight;
#endif
float gFishH;     // smooth relief (gill cover, gape) in metres, for the bump
vec2 gFishDH;     // scale relief: height change to the next pixel right and up, in metres
float gFishMetal;
float gFishRough;
float gFishGlint;

float fishHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fishNoise(vec2 p) {
  vec2 i = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(fishHash(i), fishHash(i + vec2(1, 0)), u.x), mix(fishHash(i + vec2(0, 1)), fishHash(i + vec2(1, 1)), u.x), u.y);
}
float fishFbm(vec2 p) {
  return 0.55 * fishNoise(p) + 0.3 * fishNoise(p * 2.1 + 7.3) + 0.15 * fishNoise(p * 4.3 + 1.7);
}
// Overlapping cycloid scales: returns (height 0..1 inside a scale, edge 0..1 at its free rear rim).
vec2 fishScales(vec2 q) {
  float row = floor(q.y);
  vec2 g = vec2(q.x + 0.5 * mod(row, 2.0), q.y);
  vec2 fc = fract(g);
  float d = length(vec2(fc.x, (fc.y - 0.5) * 1.15));
  float d2 = length(vec2(fc.x - 1.0, (fc.y - 0.5) * 1.15));
  float h = 1.0 - smoothstep(0.0, 1.05, d);
  float edge = smoothstep(0.78, 1.0, d) * (1.0 - smoothstep(0.98, 1.08, d));
  edge = max(edge, 0.0);
  return vec2(h + 0.15 * (1.0 - smoothstep(0.0, 0.6, d2)), edge);
}
vec3 fishBump(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, surfNorm);
  vec3 r2 = cross(surfNorm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * surfNorm - grad);
}`;

/** Fragment body after <color_fragment>. `tint` darkens back and flank (rival pike). */
export function fishColorChunk(spec: SkinSpec, tint = 1, species: FishSpecies = "pike"): string {
  const a = ANATOMY[species];
  const pattern =
    spec.pattern === "spots"
      ? `
    // golden low on the flank, darker cloudy bars leaning over the back
    c *= mix(vec3(1.0), vec3(1.3, 1.16, 0.85), smoothstep(0.24, 0.36, around) * (1.0 - smoothstep(0.42, 0.6, around)));
    c *= 1.0 - 0.3 * smoothstep(0.45, 0.65, fishFbm(vec2(along * 16.0 + around * 3.0, around * 2.5 + vFishSide * 9.0))) * smoothstep(0.35, 0.6, around);
    // Pike: loose rows of pale, bean-shaped spots of every size (denser and rounder toward the tail).
    vec2 sq = vec2(along / 0.036 + 0.7 * fishNoise(vec2(around * 9.0, vFishSide * 5.0)), around * 10.5 + 0.7 * fishNoise(vec2(along * 14.0, vFishSide * 3.0)));
    float srow = floor(sq.y);
    sq.x += 0.5 * mod(srow, 2.0);
    vec2 scell = floor(sq);
    vec2 sfc = fract(sq) - 0.5;
    float sd2 = vFishSide >= 0.0 ? 1.0 : -1.0;
    vec2 sj = (vec2(fishHash(scell + sd2 * 3.1), fishHash(scell * 1.3 + sd2 * 7.7)) - 0.5) * 0.44;
    float ssize = mix(0.13, 0.29, fishHash(scell + 23.0 + sd2 * 5.0));
    float present = step(0.24, fishHash(scell + 11.0 + sd2));
    vec2 se = (sfc - sj) * vec2(1.0 + 0.3 * along, 1.25 + 0.3 * along);
    float sdist = length(se);
    float spotPx = max(fwidth(sq.x), fwidth(sq.y));
    float saa = fwidth(sdist) * 1.2 + 0.01;
    float smask = smoothstep(${f(a.gillT - 0.02)}, ${f(a.gillT + 0.05)}, along) * (1.0 - smoothstep(0.86, 0.9, along)) * smoothstep(0.3, 0.42, around) * (1.0 - smoothstep(0.86, 0.96, around));
    float spot = (1.0 - smoothstep(ssize - saa - 0.03, ssize + saa, sdist)) * present * smask;
    spot = mix(spot, 0.22 * smask, smoothstep(0.4, 0.9, spotPx));
    c = mix(c, ${vec3(spec.patternColor)} * (0.85 + 0.25 * fishNoise(sq * 3.0)), spot * 0.9);
    // the head: broken pale stripes behind the eye and along the cheek
    float hs = sin(around * 34.0 + 5.0 * fishFbm(vec2(along * 22.0, around * 5.0 + vFishSide * 2.0)));
    c = mix(c, ${vec3(spec.patternColor)} * 0.85, smoothstep(0.62, 0.85, hs) * smoothstep(0.05, 0.12, along) * (1.0 - smoothstep(${f(a.gillT - 0.03)}, ${f(a.gillT)}, along)) * smoothstep(0.24, 0.36, around) * (1.0 - smoothstep(0.62, 0.76, around)) * 0.55);`
      : spec.pattern === "bars"
        ? `
    // Perch: dark wedge bars, wide on the back, tapering to points below mid-flank, leaning forward.
    float bx = (along - 0.2 + 0.05 * (around - 0.5)) * ${f(spec.patternCount / 0.64)} + 0.22 * (fishNoise(vec2(along * 18.0, around * 5.0 + vFishSide * 7.0)) - 0.5);
    float bc = fract(bx) - 0.5;
    // every other bar is shorter and thinner, and all have ragged edges
    float bodd = 0.72 + 0.28 * step(0.5, fract(floor(bx) * 0.5));
    float width = mix(0.07, 0.27, smoothstep(0.3, 0.8, around)) * bodd * (0.75 + 0.5 * fishNoise(vec2(along * 70.0, around * 24.0)));
    float baa = fwidth(bx) * 1.5 + 0.035;
    float bar = 1.0 - smoothstep(width - baa, width + baa, abs(bc));
    float bmask = smoothstep(0.2, 0.28, along) * (1.0 - smoothstep(0.83, 0.88, along)) * smoothstep(0.28, 0.45, around) * step(0.0, bx) * step(bx, ${f(spec.patternCount)});
    bar = mix(bar, 0.35, smoothstep(0.5, 1.0, fwidth(bx)));
    c = mix(c, ${vec3(spec.patternColor)}, bar * bmask * smoothstep(0.3 + 0.14 * (1.0 - bodd) * 3.0, 0.5, around) * 0.85);`
        : spec.pattern === "brokenBars"
          ? `
    // Zander: narrow bars from the back, frayed and broken into blotches below the lateral line.
    float zx = (along - 0.2 + 0.03 * (around - 0.5)) * ${f(spec.patternCount / 0.66)} + 0.35 * (fishNoise(vec2(along * 26.0, around * 7.0 + vFishSide * 9.0)) - 0.5);
    float zc = abs(fract(zx) - 0.5);
    float zfray = fishFbm(vec2(along * 60.0, around * 16.0 + vFishSide * 4.0));
    float zw = mix(0.1, 0.27, smoothstep(0.4, 0.9, around)) * (0.55 + 0.9 * zfray);
    float zaa = fwidth(zx) * 1.5 + 0.02;
    float zbar = 1.0 - smoothstep(zw - zaa, zw + zaa, zc);
    zbar *= mix(smoothstep(0.38, 0.5, zfray), 1.0, smoothstep(0.55, 0.75, around));
    zbar = mix(zbar, 0.3, smoothstep(0.5, 1.0, fwidth(zx)));
    c = mix(c, ${vec3(spec.patternColor)}, zbar * smoothstep(0.18, 0.26, along) * (1.0 - smoothstep(0.84, 0.88, along)) * smoothstep(0.34, 0.48, around) * 0.72);`
          : spec.pattern === "freckles"
            ? `
    // Ruffe: small dark freckles of uneven size over back and flank.
    vec2 fq = vec2(along * ${f(spec.patternCount)}, around * ${f(spec.patternCount * 0.32)} + vFishSide * 5.0);
    vec2 fcell = floor(fq);
    vec2 fj = vec2(fishHash(fcell), fishHash(fcell + 19.0)) * 0.6 + 0.2;
    float fr = mix(0.12, 0.36, fishHash(fcell + 41.0));
    float fd = length(fract(fq) - fj);
    float faa = fwidth(fd) * 1.2 + 0.04;
    float frk = (1.0 - smoothstep(fr - faa, fr + faa, fd)) * step(0.3, fishHash(fcell + 5.0));
    frk = mix(frk, 0.2, smoothstep(0.4, 0.9, max(fwidth(fq.x), fwidth(fq.y))));
    c = mix(c, ${vec3(spec.patternColor)}, frk * smoothstep(0.04, 0.12, along) * smoothstep(0.36, 0.5, around) * 0.75);`
            : spec.pattern === "marble"
              ? `
    // Burbot and wels: cloudy marbling, noise warped by noise so the patches run into each other.
    vec2 mp = vec2(along * ${f(spec.patternCount)}, around * ${f(spec.patternCount * 0.28)} + vFishSide * 6.0);
    float mw1 = fishFbm(mp + 1.6 * vec2(fishFbm(mp * 0.6 + 3.1), fishFbm(mp * 0.6 + 9.4)));
    float mveins = smoothstep(0.44, 0.56, mw1);
    c = mix(c, ${vec3(spec.patternColor)} * (0.8 + 0.4 * fishNoise(mp * 3.0)), mveins * smoothstep(0.24, 0.45, around) * (1.0 - 0.35 * smoothstep(0.8, 1.0, around)) * 0.72);`
              : "";
  const [bellyLo, bellyHi, backLo, backHi] = spec.counterShade ?? DEFAULT_SHADE;
  const spotted = spec.finSpots
    ? `
    // rows of dark spots across the dorsal fins and tail
    if (vFishFin < 1.5 || (vFishFin > 2.5 && vFishFin < 3.5)) {
      vec2 dq = vec2(along * 11.0, around * 4.5 + 0.5 * mod(floor(along * 11.0), 2.0));
      float dd = length((fract(dq) - 0.5) * vec2(1.0, 0.8));
      fc0 = mix(fc0, ${vec3(spec.finSpots)}, (1.0 - smoothstep(0.2, 0.34, dd)) * 0.7);
    }`
    : "";
  const flecks = spec.flecks ? `
    c += ${vec3(spec.belly)} * step(0.86, fishHash(floor(q) + 0.5 * vFishSide)) * sFade * ${f(spec.flecks)};` : "";
  const finColor = spec.fins
    .map((hex, i) => `${i === 0 ? "" : "else "}if (vFishFin < ${i}.5) fb = ${vec3(hex, i === FIN.pectoral ? 1 : tint)};`)
    .join("\n      ");
  const perchSpot =
    species === "perch"
      ? `
      // the black blotch at the rear of the spiny dorsal
      if (vFishFin < 0.5) fc0 = mix(fc0, vec3(0.03), (1.0 - smoothstep(0.08, 0.16, length(vec2((along - 0.86) * 1.2, around - 0.55)))));`
      : "";
  const pikeFinBlotch =
    species === "pike"
      ? `
      // pike fins: dark irregular blotches between the rays
      float bl = fishFbm(vec2(along * 9.0, around * 4.5) + vFishFin * 7.0);
      fc0 *= 1.0 - 0.36 * smoothstep(0.4, 0.72, bl);
      fc0 = mix(fc0, ${vec3(spec.patternColor)} * 0.6, 0.2 * smoothstep(0.6, 0.35, bl) * ray);`
      : "";
  return /* glsl */ `
{
  float along = vFishUV.x;
  float around = vFishUV.y;
  gFishH = 0.0;
  gFishDH = vec2(0.0);
  gFishGlint = 0.0;
  if (vFishPart > 2.5) {
    // --- barbel: flesh, dark at the root and paler at the tip ---
    diffuseColor.rgb = mix(${vec3(spec.back, tint)}, ${vec3(spec.belly)} * 0.7, 0.25 + 0.55 * along);
    gFishMetal = 0.0;
    gFishRough = 0.4;
  } else if (vFishPart > 1.5) {
    // --- eye: along = angle from the pupil centre / pi ---
    float r = along;
    float iris = 1.0 - smoothstep(0.24, 0.28, r);
    float pupil = 1.0 - smoothstep(0.09, 0.115, r);
    vec3 ic = ${vec3(spec.iris)} * (0.75 + 0.35 * fishNoise(vec2(r * 40.0, vFishSide * 3.0)));
    ic = mix(ic * 0.55, ic, smoothstep(0.11, 0.2, r));
    vec3 e = mix(vec3(0.05, 0.05, 0.04), ic, iris);
    e = mix(e, vec3(0.005), pupil);
    diffuseColor.rgb = e;
    gFishMetal = 0.0;
    gFishRough = 0.06;
  } else if (vFishPart > 0.5) {
    // --- fin: along = base position, around = base->tip ---
    vec3 fb = vec3(0.5);
    ${finColor}
    float rays = vFishFin > 2.5 && vFishFin < 3.5 ? 26.0 : ${a.spiny ? "(vFishFin < 0.5 ? 13.0 : 18.0)" : "18.0"};
    float rv = abs(fract(along * rays) - 0.5) * 2.0;           // 0 on a ray, 1 between rays
    float raw = fwidth(along * rays) * 2.0;
    float ray = 1.0 - smoothstep(0.15, 0.35 + raw, rv);
    // scalloped margin: membrane falls short of the ray tips
    float tipCut = 1.0 - ${a.spiny ? "(vFishFin < 0.5 ? 0.3 : 0.05)" : "0.05"} * smoothstep(0.2, 1.0, rv);
    if (around > tipCut) discard;
    vec3 fc0 = fb * (0.8 + 0.25 * ray) * mix(0.8, 1.12, around) * (0.88 + 0.24 * fishNoise(vec2(along * 7.0, around * 5.0) + vFishFin * 3.0));
    // the skin runs a little way out onto the fin
    fc0 = mix(${vec3(spec.flank, tint)} * 0.8, fc0, smoothstep(0.0, vFishFin > 2.5 && vFishFin < 3.5 ? 0.3 : 0.16, around));
    float lum = dot(fc0, vec3(0.333));
    fc0 = mix(fc0, vec3(lum) * 1.2 + 0.04, 0.35 * around);${perchSpot}${pikeFinBlotch}${spotted}
    diffuseColor.rgb = fc0;
    gFishMetal = 0.0;
    gFishRough = 0.5;
  } else {
    // --- body ---
    float back = smoothstep(${f(backLo)}, ${f(backHi)}, around);
    float belly = 1.0 - smoothstep(${f(bellyLo)}, ${f(bellyHi)}, around);
    vec3 c = mix(${vec3(spec.flank, tint)}, ${vec3(spec.back, tint)}, back);
    c = mix(c, ${vec3(spec.belly)}, belly);
    // subtle mottling so no two patches are flat
    c *= 0.9 + 0.2 * fishNoise(vec2(along * 40.0, around * 12.0 + vFishSide * 5.0));
    ${pattern}
    float head = 1.0 - smoothstep(${f(a.gillT - 0.01)}, ${f(a.gillT + 0.01)}, along);
    // scales: counts are per body, so they shrink with the fish like the real thing
    vec2 q = vec2(along * ${f(spec.scalesAlong)}, around * ${f(spec.scalesAround)});
    vec2 scl = fishScales(q);
    float spx = max(fwidth(q.x), fwidth(q.y));
    float sFade = (1.0 - smoothstep(0.16, 0.5, spx)) * (1.0 - head) * (1.0 - smoothstep(0.86, 0.9, along)) * ${f(spec.scaleContrast)};
    c *= 1.0 - 0.16 * scl.y * sFade * (1.0 - belly * 0.6);
    c += 0.04 * scl.x * sFade * (0.4 + back * 0.6);
${flecks}
    // sampled at the neighbouring pixels rather than with dFdx, which is the same over 2x2 blocks and made the glints square
    gFishDH = (vec2(fishScales(q + dFdx(q)).x, fishScales(q + dFdy(q)).x) - scl.x) * sFade * vFishLen * ${f(1 / spec.scalesAlong)} * 0.16;
    gFishGlint = scl.x * sFade;
    // lateral line: a row of darker pores
    float llY = 0.54 - ${f(spec.lateralSag)} * sin(3.1416 * clamp((along - ${f(a.gillT)}) / ${f(0.86 - a.gillT)}, 0.0, 1.0));
    float llw = 0.012 + fwidth(around);
    float ll = (1.0 - smoothstep(llw * 0.6, llw, abs(around - llY))) * step(${f(a.gillT)}, along) * (1.0 - smoothstep(0.84, 0.88, along));
    float pore = mix(0.6, step(0.5, fract(q.x)), sFade);
    c = mix(c, c * 0.55, ll * pore * 0.8);
    // gill cover: a backward-bowed crescent, and the fainter pre-opercle line ahead of it
    float gl = ${f(a.gillT)} - 0.03 * pow(abs(around - 0.5) * 2.0, 2.0);
    float gw = 0.0035 + fwidth(along) * 1.2;
    float gill = (1.0 - smoothstep(gw * 0.5, gw, abs(along - gl))) * smoothstep(0.12, 0.25, around) * (1.0 - smoothstep(0.66, 0.88, around));
    float pre = (1.0 - smoothstep(gw * 0.4, gw, abs(along - gl + 0.045))) * smoothstep(0.2, 0.3, around) * (1.0 - smoothstep(0.65, 0.75, around));
    c = mix(c, c * 0.35, gill * 0.85);
    c = mix(c, c * 0.7, pre * 0.5);
    c += vec3(0.06, 0.05, 0.03) * smoothstep(0.0, 0.03, gl - along) * (1.0 - smoothstep(0.03, 0.06, gl - along)) * head; // sheen on the cover
    // mouth: the gape line from the snout back to tEnd
    float mY = 0.5 + 0.5 * ${f(a.mouth.yFrac)};
    float mw = (0.012 + fwidth(around)) * (1.0 - 0.6 * along / ${f(a.mouth.tEnd)});
    float mouth = (1.0 - smoothstep(mw * 0.5, mw, abs(around - mY - 0.02 * along / ${f(a.mouth.tEnd)}))) * (1.0 - smoothstep(${f(a.mouth.tEnd * 0.85)}, ${f(a.mouth.tEnd)}, along));
    c = mix(c, vec3(0.04, 0.03, 0.02), mouth * 0.9);
    // the gill slit and the gape are grooves: they catch light on one lip and shade on the other
    float gcut = (along - gl) / 0.008, pcut = (along - gl + 0.045) / 0.007, mcut = (around - mY) / 0.03;
    float gside = smoothstep(0.1, 0.3, around) * (1.0 - smoothstep(0.7, 0.9, around));
    gFishH -= vFishLen * (0.003 * exp(-gcut * gcut) * gside + 0.0012 * exp(-pcut * pcut) * gside + 0.0012 * exp(-mcut * mcut) * (1.0 - smoothstep(${f(a.mouth.tEnd * 0.7)}, ${f(a.mouth.tEnd * 1.1)}, along)));
    // nose tip and the top of the head a touch darker
    c *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.035, along));
    diffuseColor.rgb = c;
    float silver = (1.0 - back) * (1.0 - head * 0.5);
    gFishMetal = mix(0.05, ${f(spec.metal)}, silver) * (1.0 - belly * 0.35);
    gFishRough = mix(${f(spec.rough)}, 0.3, head) - 0.06 * gFishGlint;
  }
}`;
}

/** After <roughnessmap_fragment> / <metalnessmap_fragment>: per-region surface. */
export const fishRoughChunk = /* glsl */ `roughnessFactor = clamp(gFishRough, 0.04, 1.0);`;
export const fishMetalChunk = /* glsl */ `metalnessFactor = clamp(gFishMetal, 0.0, 1.0);`;
/** After <normal_fragment_maps>: scale relief as a derivative bump. */
export const fishNormalChunk = /* glsl */ `
if (vFishPart < 0.5) normal = fishBump(-vViewPosition, normal, gFishDH + vec2(dFdx(gFishH), dFdy(gFishH)), faceDirection);`;

/** Fragment body after <emissivemap_fragment> (`normal` exists): fresnel sheen, prey rim and fill. */
export function fishRimChunk(spec: SkinSpec, rim: number, fill = 0): string {
  return /* glsl */ `
{
  float fnv = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  float fAmt = (${f(rim)} * pow(fnv, 3.0) + ${f(spec.sheen * 0.25)} * pow(fnv, 2.0)) * (0.25 + 0.75 * uWaterLight);
  totalEmissiveRadiance += diffuseColor.rgb * ${f(fill)} * uWaterLight;
  // fins are thin: daylight from behind shines through the membrane
  if (vFishPart > 0.5 && vFishPart < 1.5) totalEmissiveRadiance += diffuseColor.rgb * 0.3 * uWaterLight * (0.3 + 0.7 * vFishUV.y);
  totalEmissiveRadiance += diffuseColor.rgb * 1.4 * fAmt + vec3(0.8, 0.95, 0.9) * ${f(rim)} * 0.25 * pow(fnv, 3.0) * uWaterLight;
}`;
}
