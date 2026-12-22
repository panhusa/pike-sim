import { noiseGlsl } from "./noise.glsl";

/** Animated caustic light patterns on lit materials (via applyCaustics). Runs before the water absorption. */

export const causticVertexPars = /* glsl */ `
varying vec3 vCausticWorld;`;

/** Vertex body; runs after <project_vertex>. Mirrors three's instancing. */
export const causticVertex = /* glsl */ `
vec4 causticWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
causticWp = instanceMatrix * causticWp;
#endif
vCausticWorld = (modelMatrix * causticWp).xyz;`;

export const causticFragmentPars = /* glsl */ `
uniform float uTime;
#ifndef PIKE_LIGHT
#define PIKE_LIGHT
uniform float uWaterLight;
#endif
#ifndef PIKE_SUN
#define PIKE_SUN
uniform vec3 uWaterSun;
#endif
varying vec3 vCausticWorld;
${noiseGlsl}

// Mirror of causticStrength() in water.ts: depth fade times the day/night blend.
float causticStrength(float depthM, float light) {
  float t = clamp((light - 0.04) / 0.86, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t) * exp(-depthM * 0.34);
}

// Folded sine field: the thin bright web that a rippled surface focuses onto the bed, about one cell per metre. The web
// blurs with depth, and its edges split a little into colours. A slow warp hides the repeat.
vec3 causticPattern(vec2 p, float t, float depthM) {
  p += (vec2(nzValue(p * 0.23 + t * 0.03), nzValue(p * 0.23 + 9.1 - t * 0.03)) - 0.5) * 2.4;
  vec2 q = mod(p * 1.9, 6.28318) - 250.0;
  vec2 i = q;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float k = t * 0.55 * (1.0 - 3.5 / float(n + 1));
    i = q + vec2(cos(k - i.x) + sin(k + i.y), sin(k - i.y) + cos(k + i.x));
    c += 1.0 / length(vec2(q.x / (sin(i.x + k) / 0.005), q.y / (cos(i.y + k) / 0.005)));
  }
  c = abs(1.17 - pow(c / 4.0, 1.4));
  float soft = clamp(depthM / 6.0, 0.0, 1.0);
  vec3 web = smoothstep(vec3(0.60, 0.615, 0.63), vec3(0.93), vec3(c)); // the split start gives the coloured rim
  return pow(web, vec3(mix(2.6, 1.5, soft))) * mix(2.6, 1.5, soft);
}`;

/** Fragment body; runs after <lights_fragment_end>: the web gathers and spreads the sunlight, so shadows stay dark. */
export const causticFragment = /* glsl */ `
{
  float cDepth = max(0.0, -vCausticWorld.y);
  float cStr = causticStrength(cDepth, uWaterLight);
  if (cStr > 0.004 && vCausticWorld.y < 0.0) {
    // follow the refracted sun ray up to the surface point the light came through
    vec2 cAt = vCausticWorld.xz + uWaterSun.xz / max(uWaterSun.y, 0.2) * cDepth;
    vec3 cGain = 1.0 + cStr * (causticPattern(cAt, uTime, cDepth) * 2.6 - 0.45);
    reflectedLight.directDiffuse *= cGain / (1.0 + 0.32 * max(cGain - 1.8, 0.0)); // bright, but the sand never burns out
  }
}`;
