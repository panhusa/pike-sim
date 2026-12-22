import { noiseGlsl } from "./noise.glsl";

/** Lakebed detail: sand ripples in the shallows, gravel patches, algae, dark silt and leaf crumbs, all with relief. */

export const lakebedVertexPars = /* glsl */ `
varying vec3 vBedWorld;`;

export const lakebedVertex = /* glsl */ `
vBedWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

/** Shared by the bed, stones and logs: relief from a height value (metres) through screen derivatives. */
export const reliefGlsl = /* glsl */ `
vec3 reliefNormal(vec3 viewPos, vec3 n, float h) {
  vec3 sx = dFdx(viewPos), sy = dFdy(viewPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  // a cliff between two pixels is not a slope: cap the tilt, or stone rims turn into black pixels
  float steep = length(g), most = abs(det) * 0.9;
  if (steep > most) g *= most / steep;
  return normalize(abs(det) * n - g + n * 1e-12);
}`;

export const lakebedFragmentPars = /* glsl */ `
varying vec3 vBedWorld;
${noiseGlsl}
${reliefGlsl}
float gBedH; // relief in metres
// Pebbles: nearest of the jittered cell points. x = height 0..1 of the pebble dome, y = its random id.
vec2 bedPebble(vec2 p) {
  vec2 c = floor(p);
  float best = 9.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = c + vec2(float(i), float(j));
    float h = nzHash(k), h2 = nzHash(k + 37.7);
    vec2 d = p - k - 0.2 - 0.6 * vec2(h, h2);
    d = mat2(0.8, 0.6, -0.6, 0.8) * d * vec2(1.0, 1.0 + 0.7 * h2);
    float r = length(d) / (0.3 + 0.22 * h);
    if (r < best) { best = r; id = h2; }
  }
  return vec2(sqrt(max(0.0, 1.0 - best * best)), id);
}`;

/** After <color_fragment>: on top of the vertex colour. */
export const lakebedColor = /* glsl */ `
{
  vec2 bp = vBedWorld.xz;
  float bedPx = max(fwidth(bp.x), fwidth(bp.y));      // metres per pixel: detail smaller than this fades out
  float depthHere = max(0.0, -vBedWorld.y);
  float broad = nzFbm(bp * 0.23);
  float mid = nzFbm(bp * 1.1 + 3.0);
  float grain = mix(nzValue(bp * 90.0), 0.5, smoothstep(0.004, 0.02, bedPx));
  vec3 bc = diffuseColor.rgb * (0.72 + 0.6 * broad) * (0.84 + 0.32 * mid) * (0.86 + 0.28 * grain);
  // ripples: long wandering crests in the sandy shallows
  float sandy = (1.0 - smoothstep(2.0, 5.0, depthHere)) * smoothstep(0.36, 0.56, broad);
  float rp = (bp.x * 0.86 + bp.y * 0.5) * 38.0 + mid * 13.0;
  float rip = pow(0.5 + 0.5 * sin(rp), 1.6) * sandy * (1.0 - smoothstep(0.015, 0.06, bedPx));
  bc *= 0.88 + 0.24 * rip;
  // gravel in patches: two sizes, each pebble its own colour, dark gaps between
  float gravel = smoothstep(0.5, 0.68, nzFbm(bp * 0.42 + 21.0) + (grain - 0.5) * 0.08);
  float big = 1.0 - smoothstep(0.02, 0.09, bedPx), small = 1.0 - smoothstep(0.008, 0.035, bedPx);
  vec2 p1 = big > 0.0 ? bedPebble(bp * 8.0) : vec2(0.6, 0.5);
  vec2 p2 = small > 0.0 ? bedPebble(bp * 21.0 + 5.0) : vec2(0.6, 0.5);
  float keep1 = step(0.35, p1.y) * big;
  float ph = mix(p2.x * 0.4, max(p1.x, p2.x * 0.4), keep1);
  float pid = p1.x * keep1 > p2.x * 0.4 ? p1.y : p2.y;
  vec3 pc = mix(vec3(0.11, 0.105, 0.09), vec3(0.27, 0.235, 0.17), pid) * mix(vec3(1.0), vec3(1.15, 0.92, 0.75), step(0.82, pid));
  pc *= (0.4 + 0.7 * smoothstep(0.0, 0.45, ph)) * (0.75 + 0.5 * grain);
  // silt lies between and over the stones, more in some places
  float bare = smoothstep(0.08, 0.4, ph * (0.6 + 0.9 * mid));
  bc = mix(bc, pc, gravel * mix(0.3, 0.9, bare));
  // algae film, thick where light reaches; black silt pockets lower down
  float algae = smoothstep(0.5, 0.72, nzFbm(bp * 0.8 + 47.0)) * (1.0 - smoothstep(3.0, 7.0, depthHere));
  bc = mix(bc, vec3(0.09, 0.15, 0.035) * (0.6 + 0.9 * grain), algae * 0.6);
  bc = mix(bc, bc * vec3(0.62, 0.59, 0.53), smoothstep(0.56, 0.76, nzFbm(bp * 0.9 + 5.0)));
  // crumbs of leaves and twigs
  float crumb = smoothstep(0.86, 0.97, nzValue(bp * vec2(43.0, 27.0) + mid * 6.0)) * (1.0 - smoothstep(0.01, 0.04, bedPx));
  bc = mix(bc, vec3(0.11, 0.065, 0.028), crumb * 0.7);
  diffuseColor.rgb = bc;
  gBedH = mix(rip * 0.012 + mid * 0.05 + grain * 0.0012, ph * 0.03 + mid * 0.05, gravel) + algae * grain * 0.004;
}`;

/** After <normal_fragment_maps>. */
export const lakebedNormal = /* glsl */ `
normal = reliefNormal(-vViewPosition, normal, gBedH);`;

/** Stones and sunken wood: mottled, cracked, with an algae coat on whatever faces up. */
export const rockFragmentPars = /* glsl */ `
varying vec3 vBedWorld;
${noiseGlsl}
${reliefGlsl}
float gBedH;`;
export const rockColor = /* glsl */ `
{
  vec3 w = vBedWorld;
  float px = max(length(dFdx(w)), length(dFdy(w)));
  float fine = 1.0 - smoothstep(0.01, 0.05, px);
  vec2 q = w.xz * 5.0 + vec2(w.y * 4.1, -w.y * 3.3);
  float m = nzFbm(q);
  float g = mix(0.5, nzValue(q * 9.0), fine);
  diffuseColor.rgb *= (0.6 + 0.8 * m) * (0.82 + 0.36 * g);
  vec3 up = normalize(cross(dFdx(w), dFdy(w)));
  float coat = smoothstep(0.35, 0.85, abs(up.y) * 0.7 + m * 0.55) * (1.0 - smoothstep(3.5, 8.0, -w.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.16, 0.04) * (0.55 + 0.9 * g), coat * 0.62);
  gBedH = m * 0.05 + g * 0.004;
}`;
