/** Water-volume absorption shared by every lit material (via applyWater) and the surface shader. */

/** How fast things pale into the air, seen from a leap (per metre). */
export const AIR_HAZE = "0.0022";

/** Vertex declarations: world position for the fragment-side absorption. */
export const absorptionVertexPars = /* glsl */ `
varying vec3 vWaterWorld;`;

/** Vertex body; runs after <project_vertex>, so `transformed` is final. Mirrors three's instancing. */
export const absorptionVertex = /* glsl */ `
vec4 waterWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
waterWp = instanceMatrix * waterWp;
#endif
vWaterWorld = (modelMatrix * waterWp).xyz;`;

/** Uniforms and helpers. Colours are linear. `cameraPosition` is a three built-in. */
export const absorptionPars = /* glsl */ `
uniform vec3 uWaterShallow;
uniform vec3 uWaterDeep;
uniform float uWaterDensity;
uniform vec3 uWaterTakes; // how fast red, green and blue go on the way to the eye
uniform vec3 uWaterSinks; // and of the daylight, on its way down
uniform float uWaterFloor;
uniform float uWaterMaxDepth;
uniform float uWaterBands;
uniform float uToon;
uniform vec3 uSunColor;
#ifndef PIKE_AIR
#define PIKE_AIR
uniform vec3 uAirHorizon;
#endif
#ifndef PIKE_SUN
#define PIKE_SUN
uniform vec3 uWaterSun; // toward the sun as refracted into the water; its length is the daylight 0..1
#endif

// Water colour at a depth: shallow -> deep, smoothstep over the lake's max depth.
vec3 waterTint(float depthM) {
  float t = clamp(depthM / uWaterMaxDepth, 0.0, 1.0);
  if (uWaterBands > 1.0) { // flat steps with soft edges, as bandDepth() in water.ts
    float k = min(floor(t * uWaterBands), uWaterBands - 1.0);
    t = (k + step(k, uWaterBands - 1.5) * smoothstep(0.7, 1.0, t * uWaterBands - k)) / (uWaterBands - 1.0);
  }
  return mix(uWaterShallow, uWaterDeep, t * t * (3.0 - 2.0 * t));
}

// Light scattered toward the eye by the water itself, looking along dir: the one colour everything fades to (objects,
// surface and background alike, so nothing ends in an edge). Brighter up, darker down, a glow toward the sun.
vec3 waterInscatter(vec3 dir) {
  float camD = max(0.0, -cameraPosition.y);
  float reach = min(4.0, 1.3 / uWaterDensity);
  vec3 c = waterTint(max(0.0, camD - dir.y * reach));
  if (uWaterBands > 1.0) return c;
  float s = max(dot(dir, uWaterSun), 0.0);
  return c * (1.0 + mix(vec3(1.0), uSunColor * vec3(1.0, 1.15, 1.0), 0.5) * exp(-camD * 0.16) * (0.5 * pow(s, 3.0) + 0.6 * pow(s, 14.0)));
}
vec3 waterRayTint(vec3 wp) { return waterInscatter(normalize(wp - cameraPosition)); }

// Depth tint (red is absorbed first on the way down), a moonlit-blue minimum ambient term so dark scenes stay
// readable, then distance absorption.
// Share of the camera->point segment that runs under the surface (1 when both are underwater).
float underwaterShare(vec3 wp) {
  float a = cameraPosition.y, b = wp.y;
  if (a <= 0.0 && b <= 0.0) return 1.0;
  if (a > 0.0 && b > 0.0) return 0.0;
  return max(-a, -b) / max(abs(a - b), 1e-4);
}

// Far things pale into the air: the same haze as on the shore (AIR_HAZE).
vec3 airHaze(vec3 col, float way) { return mix(uAirHorizon, col, exp(-way * ${AIR_HAZE})); }

vec3 waterVolume(vec3 col, vec3 albedo, vec3 wp) {
  float share = underwaterShare(wp);
  if (share <= 0.0) return airHaze(col, length(wp - cameraPosition)); // in the air, seen from the air
  col *= exp(-max(0.0, -wp.y) * uWaterDensity * 0.18 * uWaterSinks);
  col = max(col, albedo * uWaterFloor * vec3(0.85, 0.95, 1.15));
  // red goes first, green last; in brown water blue goes first
  vec3 f = 1.0 - exp(-uWaterDensity * length(wp - cameraPosition) * share * uWaterTakes);
  col = mix(col, waterRayTint(wp), f);
  return share < 1.0 && cameraPosition.y > 0.0 ? airHaze(col, length(wp - cameraPosition) * (1.0 - share)) : col;
}`;

/** Fragment body; runs after <opaque_fragment>, before tone mapping (linear space). */
export const absorptionFragment = /* glsl */ `
gl_FragColor.rgb = waterVolume(gl_FragColor.rgb, diffuseColor.rgb, vWaterWorld);`;
