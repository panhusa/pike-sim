/** Plant shading helpers: near-camera screen-door fade (mirrored by nearFade in TS) and a procedural blade edge. */

export const FADE_NEAR = 0.4;
export const FADE_FAR = 1.4;
/** Shared uniform: the fade distances are multiplied by this (the scene shrinks it for a tiny player). */
export const plantFadeScale = { value: 1 };

/** 0 at <= 0.4 m, 1 at >= 1.4 m, smoothstep between. Mirrors the GLSL below. */
export function nearFade(distToCamera: number): number {
  const t = Math.min(1, Math.max(0, (distToCamera - FADE_NEAR) / (FADE_FAR - FADE_NEAR)));
  return t * t * (3 - 2 * t);
}

export const plantVertexPars = /* glsl */ `
varying vec3 vPlantWorld;
varying vec2 vPlantUv;`;

/** Vertex body; runs after <project_vertex> (sway has already moved `transformed`). */
export const plantVertex = /* glsl */ `
{
  vec4 pfWp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  pfWp = instanceMatrix * pfWp;
  #endif
  vPlantWorld = (modelMatrix * pfWp).xyz;
  vPlantUv = uv;
}`;

export const plantFragmentPars = /* glsl */ `
varying vec3 vPlantWorld;
varying vec2 vPlantUv;

uniform float uPlantFadeScale;
float plantNearFade(float d) { return smoothstep(${FADE_NEAR.toFixed(2)} * uPlantFadeScale, ${FADE_FAR.toFixed(2)} * uPlantFadeScale, d); }
// Interleaved gradient noise: a stable screen-space dither in [0, 1).
float plantDither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Fragment body; runs after <color_fragment>. Discards by dither (no transparency sorting). */
export const plantFragment = /* glsl */ `
{
  float pfDist = distance(vPlantWorld, cameraPosition);
  if (plantNearFade(pfDist) <= plantDither(gl_FragCoord.xy)) discard;
  #ifdef PLANT_BLADE
  diffuseColor.rgb *= mix(0.45, 1.0, clamp(vPlantUv.y, 0.0, 1.0));
  // a paler midrib and fine veins, browning in blotches
  float pfRib = 1.0 - smoothstep(0.04, 0.16, abs(vPlantUv.x - 0.5));
  float pfVein = 0.5 + 0.5 * sin(vPlantUv.x * 75.0);
  diffuseColor.rgb *= 0.9 + 0.22 * pfRib + 0.1 * pfVein;
  float pfOld = sin(vPlantWorld.x * 5.1 + vPlantWorld.y * 3.7) * sin(vPlantWorld.z * 4.3 - vPlantWorld.y * 2.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 0.85, 0.5), smoothstep(0.35, 0.9, pfOld) * 0.6);
  #endif
  #ifdef PLANT_EDGE
  float pfU = abs(vPlantUv.x * 2.0 - 1.0);
  float pfWob = 0.08 * sin(vPlantUv.y * 40.0 + vPlantWorld.x * 9.0 + vPlantWorld.z * 7.0);
  if (pfU > 1.0 - 0.92 * pow(clamp(vPlantUv.y, 0.0, 1.0), 1.5) + pfWob) discard;
  #endif
}`;

/** After <lights_fragment_end>: leaves glow when the sun is behind them. */
export const plantGlow = /* glsl */ `
{
  float pfBack = pow(max(dot(normalize(vPlantWorld - cameraPosition), uWaterSun), 0.0), 2.0) + 0.18 * length(uWaterSun);
  #if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.25, 0.5) * directionalLights[0].color * pfBack * 0.4 * exp(min(vPlantWorld.y, 0.0) * 0.25);
  #endif
}`;
