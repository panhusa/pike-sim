/**
 * Fish skin v2 (MeshStandardMaterial chunks): counter-shading, species patterns (pike's pale bean
 * spots on olive, perch's wedge bars, silver roach, brass rudd), procedural scales with relief and
 * glints, gill cover, mouth line, lateral line pores, real eyes (iris, pupil, gloss), fins with rays,
 * scalloped edges and species fin colours, and per-region metalness/roughness. The European additions bring
 * freckles (ruffe), broken bars (zander) and marbling (burbot, wels).
 */
import * as THREE from "three";
import { ANATOMY, FIN, GILL_CURVE, profile } from "../fishModel";
import { SAC, YOUNG_CM } from "../hatchling";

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
  /** how much of the light a fin's membrane stops, 0..1 (default 0.5) */
  finSolid?: number;
  /** needle teeth along the jaws, seen when they open */
  teeth?: boolean;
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
    finSolid: 0.62,
    teeth: true,
  },
  perch: {
    back: "#2f3f1f",
    flank: "#969043",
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
    scalesAround: 13,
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
    scalesAlong: 41,
    scalesAround: 12,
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
    scalesAlong: 54,
    scalesAround: 20,
    finSolid: 0.72,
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
    finSolid: 0.92,
  },
};

/** Prey rim light strength. */
export const PREY_RIM = 0.35;
/** Daylight fill for prey (self-lit by scattered light, scaled by albedo) so they separate from the water. */
export const PREY_FILL = 0.35;

/**
 * A skin's numbers. The shader text only names their places in `uSkin`, so all fish built alike (roach, rudd, bream;
 * the player's pike and its darker rivals) share one program: each program costs a slow machine a good part of a second.
 */
class SkinTable {
  readonly numbers: number[] = [];
  private named = new Map<string, string>();
  private free = 0;
  /** A colour under a name; asking for the name again gives the same place. */
  color(name: string, hex: string, mul = 1): string {
    const known = this.named.get(name);
    if (known) return known;
    const c = new THREE.Color(hex);
    const at = `uSkin[${this.numbers.length / 4}].rgb`;
    this.numbers.push(c.r * mul, c.g * mul, c.b * mul, 0);
    this.named.set(name, at);
    return at;
  }
  /** A single number, four to a slot. */
  num(n: number): string {
    if (this.free % 4 === 0) {
      this.free = this.numbers.length;
      this.numbers.push(0, 0, 0, 0);
    }
    this.numbers[this.free] = n;
    const at = `uSkin[${Math.floor(this.free / 4)}].${"xyzw"[this.free % 4]}`;
    this.free++;
    return at;
  }
}

export const fishVertexPars = /* glsl */ `
#ifndef FISH_PARTS
#define FISH_PARTS
attribute float aPart;
attribute vec2 aUV;
attribute float aFin;
#endif
varying float vFishPart;
varying vec2 vFishUV;
varying float vFishSide;
varying float vFishFin;
varying float vFishLen;
varying vec3 vFishJaw;
varying float vFishGape;
varying float vFishSeed;`;

export const fishVertex = /* glsl */ `
vFishPart = aPart;
vFishUV = aUV;
vFishFin = aFin;
vFishSide = position.z < 0.0 ? -1.0 : 1.0;
vFishJaw = aJaw;
vFishGape = aFins.w;
vFishSeed = floor(aFins.x * 0.5) / 64.0;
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
varying vec3 vFishJaw; // body: side of the gape, gill cover, way round (belly 0 .. back 1); eye: place on its disc
varying float vFishGape;
varying float vFishSeed; // which individual, 0..1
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
// Scales overlap like roof tiles, each a disc with its free rim towards the tail; q counts them along the body and round it.
// x: how far back on its own scale a point lies (0 where it comes out from under the one before .. 1 at the rim); yz: which scale.
vec3 fishScale(vec2 q) {
  float first = floor(q.y - 0.5);
  vec3 top = vec3(0.0, 1e4, 0.0);
  for (int k = 0; k < 2; k++) {
    float row = first + float(k);
    float dy = q.y - row - 0.5;
    float reach = 0.64 - dy * dy; // discs of radius 0.8
    if (reach <= 0.0) continue;
    reach = sqrt(reach);
    float shift = 0.5 * mod(row, 2.0);
    float at = ceil(q.x - reach - shift) + shift; // the front-most scale that still reaches here lies on top
    if (at < top.y) top = vec3(1.0 - (at + reach - q.x), at, row);
  }
  return top;
}
float fishScaleRise(float t) { return smoothstep(0.0, 0.75, t) * (1.0 - smoothstep(0.84, 1.0, t)); }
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
function colorChunk(spec: SkinSpec, tint: number, species: FishSpecies, table: SkinTable): string {
  const a = ANATOMY[species];
  const f = (n: number): string => table.num(n);
  const BACK = table.color("back", spec.back, tint), FLANK = table.color("flank", spec.flank, tint), BELLY = table.color("belly", spec.belly);
  const PATTERN = table.color("pattern", spec.patternColor), IRIS = table.color("iris", spec.iris);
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
    vec2 scell = floor(sq) + one;
    vec2 sfc = fract(sq) - 0.5;
    float sd2 = vFishSide >= 0.0 ? 1.0 : -1.0;
    vec2 sj = (vec2(fishHash(scell + sd2 * 3.1), fishHash(scell * 1.3 + sd2 * 7.7)) - 0.5) * 0.44;
    float ssize = mix(0.13, 0.29, fishHash(scell + 23.0 + sd2 * 5.0));
    float present = step(0.24, fishHash(scell + 11.0 + sd2));
    vec2 se = (sfc - sj) * vec2(1.0 + 0.3 * along, 1.25 + 0.3 * along);
    float sdist = length(se);
    float spotPx = max(fwidth(sq.x), fwidth(sq.y));
    float saa = fwidth(sdist) * 1.2 + 0.01;
    float smask = smoothstep(gl - 0.01, gl + 0.05, along) * (1.0 - smoothstep(0.86, 0.9, along)) * smoothstep(0.3, 0.42, around) * (1.0 - smoothstep(0.86, 0.96, around));
    float spot = (1.0 - smoothstep(ssize - saa - 0.03, ssize + saa, sdist)) * present * smask;
    spot = mix(spot, 0.22 * smask, smoothstep(0.4, 0.9, spotPx));
    c = mix(c, ${PATTERN} * (0.85 + 0.25 * fishNoise(sq * 3.0)), spot * 0.9);
    // the head: broken pale stripes behind the eye and along the cheek
    float hs = sin(around * 34.0 + 5.0 * fishFbm(vec2(along * 22.0, around * 5.0 + vFishSide * 2.0)));
    c = mix(c, ${PATTERN} * 0.85, smoothstep(0.62, 0.85, hs) * smoothstep(0.05, 0.12, along) * (1.0 - smoothstep(gl - 0.03, gl, along)) * smoothstep(0.24, 0.36, around) * (1.0 - smoothstep(0.62, 0.76, around)) * 0.55);`
      : spec.pattern === "bars"
        ? `
    // Perch: dark wedge bars, wide on the back, tapering to points below mid-flank, leaning forward.
    float bx = (along - 0.2 + 0.05 * (around - 0.5)) * ${f(spec.patternCount / 0.64)} + 0.22 * (fishNoise(vec2(along * 18.0, around * 5.0 + vFishSide * 7.0) + one) - 0.5) + 0.5 * (vFishSeed - 0.5);
    float bc = fract(bx) - 0.5;
    // every other bar is shorter and thinner, and all have ragged edges
    float bodd = 0.72 + 0.28 * step(0.5, fract(floor(bx) * 0.5));
    float width = mix(0.07, 0.27, smoothstep(0.3, 0.8, around)) * bodd * (0.75 + 0.5 * fishNoise(vec2(along * 70.0, around * 24.0)));
    float baa = fwidth(bx) * 1.5 + 0.035;
    float bar = 1.0 - smoothstep(width - baa, width + baa, abs(bc));
    float bmask = smoothstep(0.2, 0.28, along) * (1.0 - smoothstep(0.83, 0.88, along)) * smoothstep(0.28, 0.45, around) * step(0.0, bx) * step(bx, ${f(spec.patternCount)});
    bar = mix(bar, 0.35, smoothstep(0.5, 1.0, fwidth(bx)));
    c = mix(c, ${PATTERN}, bar * bmask * smoothstep(0.3 + 0.14 * (1.0 - bodd) * 3.0, 0.5, around) * 0.85);`
        : spec.pattern === "brokenBars"
          ? `
    // Zander: narrow bars from the back, frayed and broken into blotches below the lateral line.
    float zx = (along - 0.2 + 0.03 * (around - 0.5)) * ${f(spec.patternCount / 0.66)} + 0.35 * (fishNoise(vec2(along * 26.0, around * 7.0 + vFishSide * 9.0) + one) - 0.5);
    float zc = abs(fract(zx) - 0.5);
    float zfray = fishFbm(vec2(along * 60.0, around * 16.0 + vFishSide * 4.0));
    float zw = mix(0.1, 0.27, smoothstep(0.4, 0.9, around)) * (0.55 + 0.9 * zfray);
    float zaa = fwidth(zx) * 1.5 + 0.02;
    float zbar = 1.0 - smoothstep(zw - zaa, zw + zaa, zc);
    zbar *= mix(smoothstep(0.38, 0.5, zfray), 1.0, smoothstep(0.55, 0.75, around));
    zbar = mix(zbar, 0.3, smoothstep(0.5, 1.0, fwidth(zx)));
    c = mix(c, ${PATTERN}, zbar * smoothstep(0.18, 0.26, along) * (1.0 - smoothstep(0.84, 0.88, along)) * smoothstep(0.34, 0.48, around) * 0.72);`
          : spec.pattern === "freckles"
            ? `
    // Ruffe: small dark freckles of uneven size over back and flank.
    vec2 fq = vec2(along * ${f(spec.patternCount)}, around * ${f(spec.patternCount * 0.32)} + vFishSide * 5.0);
    vec2 fcell = floor(fq) + one;
    vec2 fj = vec2(fishHash(fcell), fishHash(fcell + 19.0)) * 0.6 + 0.2;
    float fr = mix(0.12, 0.36, fishHash(fcell + 41.0));
    float fd = length(fract(fq) - fj);
    float faa = fwidth(fd) * 1.2 + 0.04;
    float frk = (1.0 - smoothstep(fr - faa, fr + faa, fd)) * step(0.3, fishHash(fcell + 5.0));
    frk = mix(frk, 0.2, smoothstep(0.4, 0.9, max(fwidth(fq.x), fwidth(fq.y))));
    c = mix(c, ${PATTERN}, frk * smoothstep(0.04, 0.12, along) * smoothstep(0.36, 0.5, around) * 0.75);`
            : spec.pattern === "marble"
              ? `
    // Burbot and wels: cloudy marbling, noise warped by noise so the patches run into each other.
    vec2 mp = vec2(along * ${f(spec.patternCount)}, around * ${f(spec.patternCount * 0.28)} + vFishSide * 6.0);
    mp += one;
    float mw1 = fishFbm(mp + 1.6 * vec2(fishFbm(mp * 0.6 + 3.1), fishFbm(mp * 0.6 + 9.4)));
    float mveins = smoothstep(0.38, 0.62, mw1 + 0.16 * (fishNoise(mp * 4.0) - 0.5));
    c = mix(c, ${PATTERN} * (0.8 + 0.4 * fishNoise(mp * 3.0)), mveins * smoothstep(0.24, 0.45, around) * (1.0 - 0.35 * smoothstep(0.8, 1.0, around)) * 0.72);`
              : "";
  const [bellyLo, bellyHi, backLo, backHi] = spec.counterShade ?? DEFAULT_SHADE;
  const spotted = spec.finSpots
    ? `
    // rows of dark spots across the dorsal fins and tail
    if (vFishFin < 1.5 || (vFishFin > 2.5 && vFishFin < 3.5)) {
      vec2 dq = vec2(along * 11.0, around * 4.5 + 0.5 * mod(floor(along * 11.0), 2.0));
      float dd = length((fract(dq) - 0.5) * vec2(1.0, 0.8));
      fc0 = mix(fc0, ${table.color("finSpots", spec.finSpots)}, (1.0 - smoothstep(0.2, 0.34, dd)) * 0.7);
    }`
    : "";
  const flecks = spec.flecks ? `
    c += ${BELLY} * step(0.86, rnd) * sFade * ${f(spec.flecks)};` : "";
  const t0 = a.eye.t, er = a.eye.r;
  const topAt = (t: number): number => profile(a.body, 1, t), deepAt = (t: number): number => topAt(t) + profile(a.body, 2, t);
  const nose = t0 * 0.56;
  const pores = species === "pike" ? `
    // a row of large pores under each jaw
    vec2 po = vec2((fract(along / 0.02) - 0.5) * 0.02, (around - 0.2) * ${f(deepAt(0.07))});
    c *= 1.0 - 0.55 * (1.0 - smoothstep(0.0011, 0.0019, length(po))) * step(0.02, along) * step(along, 0.12);` : "";
  const teeth = spec.teeth ? `
      // needle teeth on both jaws
      float tt = (lip - 0.42) / 0.5;
      float saw = abs(fract(along * 125.0) - 0.5) * 2.0;
      flesh = mix(flesh, vec3(0.8, 0.77, 0.62), step(saw, tt * 0.95 - 0.1));` : "";
  const finColor = spec.fins
    .map((hex, i) => `${i === 0 ? "" : "else "}if (vFishFin < ${i}.5) fb = ${table.color(`fin${i}`, hex, i === FIN.pectoral ? 1 : tint)};`)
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
      fc0 = mix(fc0, ${PATTERN} * 0.6, 0.2 * smoothstep(0.6, 0.35, bl) * ray);`
      : "";
  return /* glsl */ `
{
  float along = vFishUV.x;
  float around = vFishUV.y;
  gFishH = 0.0;
  gFishDH = vec2(0.0);
  gFishGlint = 0.0;
  float young = 1.0 - smoothstep(${(YOUNG_CM[0] / 100).toFixed(3)}, ${(YOUNG_CM[1] / 100).toFixed(3)}, vFishLen); // a hatchling: glassy, with little colour yet
  if (vFishPart > ${SAC - 0.5}) {
    // --- a hatchling's yolk sac: a clear amber bag with an oil drop in it ---
    diffuseColor.rgb = vec3(0.78, 0.44, 0.1) * (0.85 + 0.25 * vFishJaw.y);
    #ifdef FISH_CLEAR_FINS
    diffuseColor.a = 0.82;
    #endif
    gFishMetal = 0.0;
    gFishRough = 0.22;
  } else if (vFishPart > 2.5) {
    // --- barbel: flesh, dark at the root and paler at the tip ---
    diffuseColor.rgb = mix(${BACK}, ${BELLY} * 0.7, 0.25 + 0.55 * along);
    gFishMetal = 0.0;
    gFishRough = 0.4;
  } else if (vFishPart > 1.5) {
    // --- eye, painted on its disc: a large pupil drawn out a little forward, a thin bright iris, the dark rim of the socket ---
    vec2 ep = vFishJaw.xy;
    float r = length(ep);
    float pr = length((ep - vec2(0.03, 0.0)) * vec2(ep.x > 0.03 ? 0.82 : 1.0, 1.0));
    float ea = fwidth(r) + 0.02;
    vec3 ic = ${IRIS} * (0.7 + 0.5 * fishNoise(ep * 9.0 + vFishSide * 3.0)) * mix(1.12, 0.45, smoothstep(0.1, 0.85, ep.y));
    ic *= 1.0 + 0.7 * exp(-pow((pr - 0.52) / 0.05, 2.0)); // a bright line round the pupil
    vec3 e = mix(ic, vec3(0.012, 0.013, 0.015), 1.0 - smoothstep(0.46 - ea, 0.46 + ea, pr));
    e = mix(e, ${BACK} * 0.35, smoothstep(0.86 - ea, 0.86 + ea, r));
    e = mix(e, mix(vec3(0.01), vec3(0.62, 0.6, 0.45), smoothstep(0.62, 0.72, pr) * (1.0 - smoothstep(0.9, 1.0, r))), young); // all pupil in a thin silver ring
    diffuseColor.rgb = along > 0.5 ? ${BACK} * 0.35 : e;
    gFishMetal = 0.0;
    gFishRough = 0.05;
  } else if (vFishPart > 0.5) {
    // --- fin: along = base position, around = base->tip ---
    vec3 fb = vec3(0.5);
    ${finColor}
    bool spines = ${a.spiny ? "vFishFin < 0.5" : "false"};
    float rays = vFishFin > 2.5 && vFishFin < 3.5 ? 24.0 : spines ? 13.0 : 16.0;
    float rx = along * rays;
    float rv = abs(fract(rx) - 0.5) * 2.0; // 0 on a ray, 1 between rays
    float raw = fwidth(rx) * 2.0;
    float ray = 1.0 - smoothstep(0.1, 0.32 + raw, rv);
    // soft rays fork half way out
    float fork = spines ? 0.0 : smoothstep(0.4, 0.75, around);
    ray = mix(ray, 1.0 - smoothstep(0.15, 0.5 + raw * 2.0, abs(fract(rx * 2.0) - 0.5) * 2.0), fork);
    ray = mix(ray, 0.35, smoothstep(0.5, 1.3, raw));
    // the margin: rays stand out a little past the skin between them, and an old fish has nicks in it
    float nick = smoothstep(0.66, 0.84, fishNoise(vec2(along * 9.0 + vFishFin * 5.0 + vFishSeed * 40.0, 2.5))) * 0.12;
    float margin = 1.0 - (spines ? 0.32 : 0.035) * smoothstep(0.15, 1.0, rv) - nick;
    float ea = fwidth(around) * 1.2 + 0.004, eb = fwidth(along) * 1.2 + 0.002;
    float edge = (1.0 - smoothstep(margin - ea, margin, around)) * smoothstep(0.0, eb, along) * smoothstep(0.0, eb, 1.0 - along);
    #ifdef FISH_CLEAR_FINS
    if (edge < 0.3) discard; // a barely visible edge would still hide what is behind it
    #else
    if (edge < 0.4) discard;
    #endif
    vec3 fc0 = fb * mix(1.12, 0.74, ray * (0.85 - 0.35 * around)) * mix(0.82, 1.1, around) * (0.86 + 0.28 * fishNoise(vec2(along * 7.0, around * 5.0) + vFishFin * 3.0));
    fc0 *= 1.0 - 0.1 * ray * step(0.5, fract(around * 26.0)) * (1.0 - smoothstep(0.3, 0.8, fwidth(around * 26.0))); // the rays' joints
    // flesh and small scales run a little way out onto the fin
    float root = 1.0 - smoothstep(0.0, vFishFin > 2.5 ? (vFishFin < 3.5 ? 0.34 : 0.13) : 0.2, around + 0.1 * (ray - 0.5));
    vec3 skin = vFishFin < 1.5 ? ${BACK} : vFishFin < 2.5 ? mix(${FLANK}, ${BELLY}, 0.4) : ${FLANK};
    if (vFishFin > 2.5 && vFishFin < 3.5) skin = mix(mix(skin, ${BELLY}, 1.0 - smoothstep(${f(bellyLo)}, ${f(bellyHi)}, along)), ${BACK}, smoothstep(${f(backLo)}, ${f(backHi)}, along));
    fc0 = mix(fc0, skin * 0.9, root);
    float lum = dot(fc0, vec3(0.333));
    fc0 = mix(fc0, vec3(lum) * 1.15 + 0.03, 0.3 * around);${perchSpot}${pikeFinBlotch}${spotted}
    diffuseColor.rgb = fc0;
    // the skin between the rays lets the water behind it through
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.47, 0.33) * (0.8 + 0.3 * ray), young * 0.85);
    diffuseColor.a = edge * mix(1.0, 0.42, young) * mix(mix(${f(spec.finSolid ?? 0.5)}, 0.94, max(ray, 1.0 - smoothstep(0.9, 1.0, margin - around + 0.94))), 1.0, root);
    gFishMetal = 0.0;
    gFishRough = 0.42;
  } else {
    // --- body ---
    // the rear edge of the gill cover, a curve (gillEdge in fishModel.ts)
    float gup = max(around - 0.5, 0.0) * 2.0, gdn = max(0.5 - around, 0.0) * 2.0;
    float gl = ${f(a.gillT)} * (1.0 - ${f(GILL_CURVE.up)} * gup * gup - ${f(GILL_CURVE.down)} * pow(gdn, ${f(GILL_CURVE.bend)}));
    float head = 1.0 - smoothstep(gl - 0.004, gl + 0.004, along);
    float back = smoothstep(${f(backLo)}, ${f(backHi)}, around);
    float belly = 1.0 - smoothstep(${f(bellyLo)}, ${f(bellyHi)}, around);
    vec3 c = mix(${FLANK}, ${BACK}, back);
    c = mix(c, ${BELLY}, belly);
    // no two fish quite alike, and no two patches of one
    c *= (0.9 + 0.2 * vFishSeed) * mix(vec3(1.07, 1.0, 0.88), vec3(0.94, 1.0, 1.08), fract(vFishSeed * 7.0));
    c *= 0.88 + 0.24 * fishFbm(vec2(along * 34.0, vFishJaw.z * 14.0 + vFishSide * 5.0) + vFishSeed * 50.0);
    vec2 one = floor(vFishSeed * 64.0) * vec2(7.0, 3.0); // moves each one's markings
    ${pattern}
    // scales: counts are per body, so they shrink with the fish like the real thing, in rows spaced evenly round it
    vec2 q = vec2(along * ${f(spec.scalesAlong)}, vFishJaw.z * ${f(spec.scalesAround)});
    vec3 scl = fishScale(q);
    float rnd = fishHash(scl.yz + vFishSide * 17.0);
    float spx = max(fwidth(q.x), fwidth(q.y));
    float sFade = (1.0 - smoothstep(0.2, 0.62, spx)) * (1.0 - head) * (1.0 - smoothstep(0.86, 0.9, along)) * ${f(spec.scaleContrast)};
    float rim = smoothstep(0.8, 0.95, scl.x);
    // each lies in the shadow of the one before it, is palest before its rim, and has its own shade
    c *= mix(1.0, mix(0.74, 1.08, smoothstep(0.0, 0.5, scl.x)) * (1.0 - 0.42 * rim) * (0.88 + 0.24 * rnd), sFade * (1.0 - 0.45 * belly));
${flecks}
    // sampled at the neighbouring pixels rather than with dFdx, which is the same over 2x2 blocks and made the glints square
    float rise = fishScaleRise(scl.x);
    gFishDH = (vec2(fishScaleRise(fishScale(q + dFdx(q)).x), fishScaleRise(fishScale(q + dFdy(q)).x)) - rise) * sFade * vFishLen * ${f(1 / spec.scalesAlong)} * 0.15;
    // and is set at its own slight angle, so a turning flank glitters
    vec2 lay = (vec2(rnd, fishHash(scl.zy + 3.0)) - 0.5) * 0.34 * sFade * vFishLen * ${f(1 / spec.scalesAlong)};
    gFishDH += vec2(dot(lay, dFdx(q)), dot(lay, dFdy(q)));
    gFishGlint = rise * sFade;
    // black pigment in fine grains, thicker on the back
    float grain = along * 260.0;
    c *= 1.0 - 0.3 * smoothstep(0.55, 0.85, fishNoise(vec2(grain, vFishJaw.z * 110.0))) * smoothstep(0.3, 0.8, around) * (1.0 - smoothstep(0.35, 1.0, fwidth(grain)));
    // silver throws back a little of every colour
    float hue = rnd * 5.0 * sFade + along * 11.0 + around * 6.0;
    c *= 1.0 + ${f(spec.metal * 0.13)} * vec3(sin(hue), sin(hue + 2.1), sin(hue + 4.2));
    // lateral line: a row of darker pores
    float llY = 0.54 - ${f(spec.lateralSag)} * sin(3.1416 * clamp((along - ${f(a.gillT)}) / ${f(0.86 - a.gillT)}, 0.0, 1.0));
    float llw = 0.012 + fwidth(around);
    float ll = (1.0 - smoothstep(llw * 0.6, llw, abs(around - llY))) * step(gl, along) * (1.0 - smoothstep(0.84, 0.88, along));
    float pore = mix(0.6, step(0.5, fract(q.x)), sFade);
    c = mix(c, c * 0.55, ll * pore * 0.8);
    // gill cover: its rear edge, the fainter edge of the plate before it, and the plate between, polished and finely ribbed
    float pl = gl - ${f(a.gillT * 0.24)};
    float gw = 0.003 + fwidth(along) * 1.2;
    float gside = smoothstep(0.06, 0.2, around) * (1.0 - smoothstep(0.72, 0.92, around));
    float gill = (1.0 - smoothstep(gw * 0.5, gw, abs(along - gl))) * gside;
    float pre = (1.0 - smoothstep(gw * 0.4, gw, abs(along - pl))) * smoothstep(0.16, 0.28, around) * (1.0 - smoothstep(0.62, 0.76, around));
    float plate = smoothstep(pl - 0.003, pl + 0.003, along) * head * smoothstep(0.2, 0.34, around) * (1.0 - smoothstep(0.7, 0.84, around));
    vec2 od = vec2(along - pl, (around - 0.66) * ${f(deepAt(a.gillT))});
    float rib = sin(atan(od.y, od.x) * 26.0 + 3.0 * fishNoise(od * 90.0));
    c *= mix(vec3(1.0), vec3(1.2, 1.14, 0.98) * (1.0 - 0.1 * smoothstep(0.3, 1.0, rib)), plate);
    c = mix(c, c * 0.3, gill * 0.85);
    c = mix(c, c * 0.62, pre * 0.6);
    c *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.02, along - gl)) * step(gl, along) * gside; // its shadow on the shoulder
    // nostrils, and the socket the eye sits in
    float nd = min(length(vec2(along - ${f(nose)}, (around - ${f(0.5 + 0.5 * Math.min(0.8, a.eye.yFrac + 0.12))}) * ${f(2 * topAt(nose))})), length(vec2(along - ${f(nose + 0.007)}, (around - ${f(0.5 + 0.5 * Math.min(0.84, a.eye.yFrac + 0.16))}) * ${f(2 * topAt(nose))})));
    c *= 1.0 - 0.7 * (1.0 - smoothstep(${f(er * 0.1)}, ${f(er * 0.2)}, nd));
    float de = length(vec2(along - ${f(t0)}, (around - ${f(0.5 + 0.5 * a.eye.yFrac)}) * ${f(2 * topAt(t0))})) / ${f(er)};
    c *= (1.0 - 0.5 * (1.0 - smoothstep(1.0, 1.45, de))) * (1.0 + 0.28 * exp(-pow((de - 1.6) / 0.22, 2.0)));${pores}
    // mouth: the gape line from the snout back to tEnd, a paler jaw bone above it
    float mY = 0.5 + 0.5 * ${f(a.mouth.yFrac)};
    float wide = smoothstep(0.05, 0.22, vFishGape);
    float fore = 1.0 - smoothstep(${f(a.mouth.tEnd * 0.88)}, ${f(a.mouth.tEnd)}, along);
    float mw = (0.012 + fwidth(around)) * (1.0 - 0.6 * along / ${f(a.mouth.tEnd)});
    float mouth = (1.0 - smoothstep(mw * 0.5, mw, abs(around - mY - 0.02 * along / ${f(a.mouth.tEnd)}))) * (1.0 - smoothstep(${f(a.mouth.tEnd * 0.85)}, ${f(a.mouth.tEnd)}, along)) * (1.0 - wide);
    c *= 1.0 + 0.22 * smoothstep(0.0, 0.05, around - mY) * (1.0 - smoothstep(0.1, 0.16, around - mY)) * (1.0 - smoothstep(${f(a.mouth.tEnd * 0.9)}, ${f(a.mouth.tEnd * 1.15)}, along));
    c = mix(c, vec3(0.04, 0.03, 0.02), mouth * 0.9);
    // the gill slit and the gape are grooves: they catch light on one lip and shade on the other
    float gcut = (along - gl) / 0.007, pcut = (along - pl) / 0.007, mcut = (around - mY) / 0.03;
    gFishH -= vFishLen * (0.003 * exp(-gcut * gcut) * gside + 0.0012 * exp(-pcut * pcut) * gside + 0.0012 * exp(-mcut * mcut) * (1.0 - smoothstep(${f(a.mouth.tEnd * 0.7)}, ${f(a.mouth.tEnd * 1.1)}, along)));
    gFishH += vFishLen * 0.0011 * head * fishFbm(vec2(along * 80.0, around * ${f(80 * deepAt(a.gillT * 0.6))} + vFishSide * 4.0)); // skin over bone is not a plastic shell
    // nose tip and the top of the head a touch darker
    c *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.035, along));
    float silver = (1.0 - back) * (1.0 - head * 0.5);
    gFishMetal = mix(0.05, ${f(spec.metal)}, silver) * (1.0 - belly * 0.35) + 0.22 * plate;
    gFishRough = mix(${f(spec.rough)}, 0.34, head) - 0.08 * gFishGlint + 0.12 * (fishNoise(vec2(along * 90.0, vFishJaw.z * 40.0)) - 0.5);
    // open jaws: the skin stretched between the two sides of the gape is the inside of the mouth
    float lip = abs(vFishJaw.x);
    float inside = wide * fore * (1.0 - smoothstep(0.88, 0.94, lip));
    if (inside > 0.0) {
      vec3 flesh = mix(vec3(0.03, 0.01, 0.01), vec3(0.4, 0.15, 0.12), smoothstep(0.15, 0.95, lip));${teeth}
      // between the tips of the jaws there is only water: the lining ends in a curve from the corner forward to each lip
      float bare = ${f(a.mouth.tEnd * 0.86)} * (1.0 - pow(lip / 0.94, 3.0));
      float open = inside * (1.0 - smoothstep(bare - 0.004, bare + 0.004, along))${spec.teeth ? " * (1.0 - step(saw, tt * 0.95 - 0.1))" : ""};
      if (open > 0.5) discard;
      c = mix(c, flesh, inside);
      gFishMetal *= 1.0 - inside;
      gFishRough = mix(gFishRough, 0.3, inside);
    }
    if (young > 0.0) {
      if (gl_FrontFacing) discard; // (the body is wound inside out) glass shows what is behind the fish, not its own far side in stripes
      // amber flesh the light goes through, dark pigment cells along the back and in a line through the eye, and inside it the gut and the swim bladder
      float cells = smoothstep(0.6, 0.72, fishNoise(vec2(along * 78.0, around * 13.0 + vFishSide * 9.0)));
      vec3 glass = mix(vec3(0.56, 0.45, 0.25), vec3(0.2, 0.17, 0.09), smoothstep(0.7, 0.95, around)) * (0.85 + 0.3 * fishNoise(vec2(along * 30.0, around * 8.0)));
      glass *= 1.0 - 0.5 * exp(-pow((around - 0.6) / 0.07, 2.0));
      glass = mix(glass, vec3(0.05, 0.042, 0.03), cells * (0.7 + 0.25 * smoothstep(0.55, 0.85, around)));
      float gut = exp(-pow((along - gl - 0.17) / 0.13, 2.0) - pow((around - 0.3) / 0.15, 2.0)), air = exp(-pow((along - gl - 0.1) / 0.06, 2.0) - pow((around - 0.7) / 0.08, 2.0));
      glass = mix(mix(glass, vec3(0.5, 0.27, 0.08), gut * 0.65), vec3(0.8, 0.86, 0.84), air * 0.6);
      c = mix(c, glass, young * 0.9);
      #ifdef FISH_CLEAR_FINS
      diffuseColor.a = mix(1.0, clamp(0.5 + 0.35 * head + 0.4 * max(gut, air) + 0.4 * cells + 0.3 * smoothstep(0.8, 1.0, around), 0.0, 1.0), young);
      #endif
      gFishDH *= 1.0 - young;
      gFishMetal *= 1.0 - young;
      gFishRough = mix(gFishRough, 0.25, young);
    }
    diffuseColor.rgb = c;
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
function rimChunk(spec: SkinSpec, rim: number, fill: number, table: SkinTable): string {
  const f = (n: number): string => table.num(n);
  const RIM = f(rim);
  return /* glsl */ `
{
  float fnv = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  float fAmt = (${RIM} * pow(fnv, 3.0) + ${f(spec.sheen * 0.25)} * pow(fnv, 2.0)) * (0.25 + 0.75 * uWaterLight);
  totalEmissiveRadiance += diffuseColor.rgb * ${f(fill)} * uWaterLight;
  // fins are thin: daylight from behind shines through the membrane
  if (vFishPart > 0.5 && vFishPart < 1.5) totalEmissiveRadiance += diffuseColor.rgb * 0.3 * uWaterLight * (0.3 + 0.7 * vFishUV.y);
  totalEmissiveRadiance += diffuseColor.rgb * 1.4 * fAmt + vec3(0.8, 0.95, 0.9) * ${RIM} * 0.25 * pow(fnv, 3.0) * uWaterLight;
}`;
}

/** Every shader text made so far: its place in the list names the program. */
const texts = new Map<string, number>();

export interface FishSkin {
  /** goes before everything else in the fragment shader's globals */
  pars: string;
  color: string;
  rim: string;
  /** the uSkin table, four numbers to a slot */
  numbers: Float32Array;
  /** the same for two skins exactly when their texts are the same */
  program: string;
}
/** A species' skin as shader text and the numbers that go with it. */
export function fishSkin(species: FishSpecies, tint: number, rim: number, fill: number): FishSkin {
  const spec = SKINS[species], table = new SkinTable();
  const color = colorChunk(spec, tint, species, table), glow = rimChunk(spec, rim, fill, table);
  const pars = `uniform vec4 uSkin[${table.numbers.length / 4}];\n${fishFragmentPars}`;
  const text = pars + color + glow;
  if (!texts.has(text)) texts.set(text, texts.size);
  return { pars, color, rim: glow, numbers: new Float32Array(table.numbers), program: `skin${texts.get(text)}` };
}
