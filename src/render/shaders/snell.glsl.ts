import { absorptionPars } from "./absorption.glsl";

/** cos(48.6 deg): rays steeper than this from the surface normal leave the water (Snell's window). */
export const SNELL_COS = Math.cos((48.6 * Math.PI) / 180);

export const snellVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/** Open water: a dome round the camera in the colour everything fades to. */
export const domeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 10.0, 1.0);
}`;
export const domeFragment = /* glsl */ `
${absorptionPars}
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(waterInscatter(normalize(vDir)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The surface: from below the sky is refracted into Snell's window and the lake is mirrored outside it. */
export const snellFragment = /* glsl */ `
${absorptionPars}
uniform float uTime;
uniform vec3 uSky;
uniform vec3 uSkyEdge;
uniform vec3 uAirZenith;
uniform vec3 uAirHorizon;
uniform vec3 uSunDir;
uniform float uWaterLight;
uniform sampler2D uNoise;
varying vec3 vWorld;

float ripple(vec2 p) { return texture2D(uNoise, p).r; }

// Slope of the waves: six crossing swells, then fine ripples that fade out with distance (they would only shimmer there).
vec2 waveGrad(vec2 p, float t, float fine) {
  vec2 g = vec2(0.0);
  float a = 0.034, k = 0.9, w = 1.1;
  vec2 d = vec2(0.8, 0.6);
  for (int i = 0; i < 6; i++) {
    float keep = i < 3 ? 1.0 : fine;
    g += d * a * keep * cos(dot(d, p) * k + t * w + float(i) * 1.7);
    d = mat2(-0.37, 0.93, -0.93, -0.37) * d;
    a *= 0.9; k *= 1.62; w *= 1.27;
  }
  vec2 e = vec2(0.016, 0.0);
  vec2 q = p * 0.055 + vec2(t * 0.013, t * 0.008);
  float h = ripple(q);
  g += vec2(ripple(q + e.xy) - h, ripple(q + e.yx) - h) * 0.22 * fine;
  return g;
}

// The world above, along a ray in the air: sky, a far line of trees, the sun.
vec3 airColor(vec3 r) {
  vec3 c = mix(uSkyEdge, uSky, smoothstep(0.02, 0.75, r.y));
  // broken cloud, soft and bright
  vec2 cq = r.xz / (r.y + 0.25) * 0.028 + uTime * 0.00004;
  float cl = texture2D(uNoise, cq).r * 0.55 + texture2D(uNoise, cq * 2.3 + 0.37).g * 0.3 + texture2D(uNoise, cq * 5.1 + 0.71).b * 0.15;
  c = mix(c, (uSkyEdge * 0.5 + uSunColor * 0.75) * clamp(uWaterLight * 1.3, 0.05, 1.0), smoothstep(0.48, 0.66, cl) * 0.8 * smoothstep(0.05, 0.3, r.y));
  float az = atan(r.z, r.x);
  float trees = 0.13 + 0.05 * sin(az * 9.0) + 0.03 * sin(az * 23.0 + 1.0) + 0.02 * sin(az * 61.0);
  c = mix(uSkyEdge * vec3(0.10, 0.16, 0.10), c, smoothstep(trees - 0.02, trees + 0.03, r.y));
  float s = max(dot(r, uSunDir), 0.0);
  return c + uSunColor * uWaterLight * (pow(s, 1400.0) * 30.0 + pow(s, 90.0) * 1.6 + pow(s, 9.0) * 0.35);
}

void main() {
  float dist = length(vWorld - cameraPosition);
  vec2 g = waveGrad(vWorld.xz, uTime, exp(-dist * 0.13));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = (vWorld - cameraPosition) / dist;
  if (cameraPosition.y > 0.0) {
    // From above: Fresnel mix of the sky's reflection and the lake's own colour; see-through when steep.
    vec3 rv = reflect(v, n);
    rv.y = abs(rv.y);
    float fres = 0.02 + 0.98 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 5.0);
    vec3 refl = mix(uAirHorizon, uAirZenith, pow(clamp(rv.y, 0.0, 1.0), 0.55));
    float s = max(dot(rv, uSunDir), 0.0);
    vec3 sun = uSunColor * (pow(s, 1800.0) * 5.0 + pow(s, 120.0) * 0.25) * uWaterLight;
    vec3 body = uWaterDeep * 0.8 + uWaterShallow * 0.15;
    gl_FragColor = vec4(mix(body, refl, fres) + sun, clamp(0.5 + fres * 0.7, 0.0, 0.97));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // From below: Fresnel from water (1.33) into air; past the critical angle everything is mirrored.
  float cosI = clamp(dot(v, n), 0.0, 1.0);
  float sinT2 = 1.7689 * (1.0 - cosI * cosI);
  float mirror = 1.0;
  vec3 sky = vec3(0.0);
  if (sinT2 < 1.0) {
    float cosT = sqrt(1.0 - sinT2);
    float rs = (1.33 * cosI - cosT) / (1.33 * cosI + cosT);
    float rp = (cosT * 1.33 - cosI) / (cosT * 1.33 + cosI);
    mirror = clamp(0.5 * (rs * rs + rp * rp), 0.0, 1.0);
    sky = airColor(normalize(1.33 * v + (cosT - 1.33 * cosI) * n));
  }
  vec3 back = reflect(v, n);
  // the mirrored lake: lit water going down, brighter where a ripple throws the view toward the lit shallows
  vec3 lake = waterInscatter(normalize(vec3(back.x, back.y * 0.6, back.z))) * (0.82 + 2.2 * max(0.0, g.x + g.y));
  vec3 col = mix(sky, lake, mirror);
  vec3 f = 1.0 - exp(-uWaterDensity * dist * vec3(1.35, 1.0, 1.08));
  gl_FragColor = vec4(mix(col, waterInscatter(v), f), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
