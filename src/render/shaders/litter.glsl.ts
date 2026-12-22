import { noiseGlsl } from "./noise.glsl";

/** Fallen leaves: ribs, blotches of rot, holes and a torn edge. uv runs across (x) and along (y) the leaf. */
export const litterPars = /* glsl */ `
${noiseGlsl}`;
export const litterColor = /* glsl */ `
{
  float u = vLeaf.x * 2.0 - 1.0, v = vLeaf.y;
  vec2 q = vec2(u * 2.0, v * 4.0) + vLeafId * 31.0;
  float rot = nzFbm(q), fine = nzValue(q * 7.0);
  if (abs(u) > 0.98 - 0.5 * smoothstep(0.5, 0.72, nzValue(q * 2.3 + 9.0)) || rot + fine * 0.12 > 0.8) discard;
  float rib = 1.0 - smoothstep(0.02, 0.07, abs(u));
  float side = abs(fract((v - abs(u) * 0.22) * 8.0) - 0.5) * 2.0;
  float vein = smoothstep(0.86, 0.98, side) * (1.0 - smoothstep(0.1, 0.4, fwidth(v * 8.0)));
  diffuseColor.rgb *= mix(vec3(0.45, 0.42, 0.42), vec3(1.25, 1.12, 0.95), smoothstep(0.25, 0.65, rot)) * (0.85 + 0.3 * fine);
  diffuseColor.rgb *= 1.0 + 0.45 * rib - 0.22 * vein - 0.25 * smoothstep(0.6, 1.0, abs(u));
}`;
