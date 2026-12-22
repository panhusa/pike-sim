/** Plant shading helpers: leaves thin away in front of the camera (mirrored by nearFade in TS), veins, age, feathered edges. */

export const FADE_NEAR = 0.6;
export const FADE_FAR = 1.8;
/** Shared uniform: the fade distances are multiplied by this (the scene shrinks it for a tiny player). */
export const plantFadeScale = { value: 1 };

/** 0 at FADE_NEAR metres and closer, 1 from FADE_FAR on, smoothstep between. Mirrors the GLSL below. */
export function nearFade(distToCamera: number): number {
  const t = Math.min(1, Math.max(0, (distToCamera - FADE_NEAR) / (FADE_FAR - FADE_NEAR)));
  return t * t * (3 - 2 * t);
}

export const plantVertexPars = /* glsl */ `
uniform float uPlantFadeScale;
varying vec3 vPlantWorld;
varying vec2 vPlantUv;`;

/** Before <project_vertex>: what is right in front of the camera thins to nothing, instead of filling the screen. */
export const plantShrink = /* glsl */ `
{
  vec4 psWp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  psWp = instanceMatrix * psWp;
  #endif
  float psD = distance((modelMatrix * psWp).xyz, cameraPosition);
  float psK = smoothstep(${FADE_NEAR.toFixed(2)} * uPlantFadeScale, ${FADE_FAR.toFixed(2)} * uPlantFadeScale, psD);
  transformed.x *= psK;
  #ifndef PLANT_REED
  transformed.z *= psK;
  #endif
}`;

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
varying vec2 vPlantUv;`;

/** Fragment body; runs after <color_fragment>. */
export const plantFragment = /* glsl */ `
{
  #ifdef PLANT_BLADE
  float pfU = abs(vPlantUv.x * 2.0 - 1.0);
  #ifdef PLANT_FEATHER
  // fine teeth on both sides of the midrib; far off they merge into a paler, solid leaf
  float pfRow = vPlantUv.y * 13.0 - pfU * 1.6;
  float pfFar = smoothstep(0.35, 0.9, fwidth(pfRow));
  float pfLeaf = 1.0 - pow(abs(vPlantUv.y * 1.7 - 0.75), 2.2);
  float pfTooth = abs(fract(pfRow) - 0.5) * 2.0;
  if (pfU > 0.09 && (pfU > pfLeaf || (pfTooth > mix(0.52, 1.0, pfFar) && pfU > 0.09))) discard;
  diffuseColor.rgb *= mix(1.0, 0.78, pfFar) * mix(0.75, 1.15, pfU);
  #else
  diffuseColor.rgb *= mix(0.4, 1.0, smoothstep(0.0, 0.45, vPlantUv.y));
  // a paler midrib and fine veins, browning in blotches and at the tip
  float pfFine = 1.0 - smoothstep(0.15, 0.5, fwidth(vPlantUv.x * 12.0));
  float pfRib = 1.0 - smoothstep(0.04, 0.2, pfU);
  float pfVein = sin(vPlantUv.x * 63.0) * pfFine;
  diffuseColor.rgb *= 0.92 + 0.25 * pfRib + 0.17 * pfVein;
  float pfOld = sin(vPlantWorld.x * 5.1 + vPlantWorld.y * 3.7) * sin(vPlantWorld.z * 4.3 - vPlantWorld.y * 2.9);
  float pfAge = max(smoothstep(0.35, 0.9, pfOld) * 0.6, smoothstep(0.82, 1.0, vPlantUv.y) * 0.75);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 0.9, 0.5), pfAge);
  // a film of algae and silt on the lower part, broken up along the leaf
  float pfFilm = smoothstep(0.7, 0.1, vPlantUv.y) * (0.5 + 0.5 * sin(vPlantWorld.y * 31.0 + vPlantUv.x * 7.0 + vPlantWorld.x * 13.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.115, 0.06), pfFilm * 0.45);
  #endif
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
