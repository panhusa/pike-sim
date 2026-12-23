/**
 * High and Ultra (more steps, and contact shade): one full-screen pass over the drawn scene and its depth. Contact shade darkens creases and the bed under
 * things; sunbeams are marched through the water, each sample asking how much light its spot on the surface lets in.
 */
export const volumeFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D uNoise;
uniform sampler2D uGrain;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCam;
uniform float uFocal;     // projection scale (y), for the contact shade radius
uniform float uAspect;
uniform float uTime;
uniform vec3 uWaterSun;
uniform vec3 uSunColor;
uniform vec3 uWaterShallow;
uniform float uWaterDensity;
uniform float uBeams;
uniform float uContact;
varying vec2 vUv;

vec3 viewAt(vec2 uv) {
  vec4 p = uInvProj * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}

// Light let in by the surface above a point: two drifting layers, so beams open, close and wander.
float letIn(vec3 p) {
  vec2 q = p.xz - uWaterSun.xz / max(uWaterSun.y, 0.2) * p.y;
  float a = texture2D(uNoise, q * 0.030 + uTime * vec2(0.0035, 0.0022)).r;
  float b = texture2D(uNoise, q * 0.071 - uTime * vec2(0.0041, -0.0030)).g;
  return smoothstep(0.62, 1.15, a + b * 0.7);
}

// A sum gone wrong (NaN or infinity) in one spot would be spread by the glow until the whole screen is black. Read from
// the bits: a compiler may drop isnan(). Such a spot takes the colour of the water.
vec3 clean(vec3 c) {
  uvec3 b = floatBitsToUint(c) & 0x7f800000u;
  return any(equal(b, uvec3(0x7f800000u))) ? uWaterShallow * 0.6 : clamp(c, 0.0, 200.0);
}

void main() {
  vec4 col = texture2D(tDiffuse, vUv);
  col.rgb = clean(col.rgb);
  vec3 vp = viewAt(vUv);
  float dist = length(vp);
  float dither = texture2D(uGrain, gl_FragCoord.xy / 64.0).r; // one texel a pixel

  if (uContact > 0.0 && dist < 25.0) {
    vec3 n = cross(dFdx(vp), dFdy(vp));
    n /= max(length(n), 1e-9);
    float r = clamp(dist * 0.14, 0.02, 0.45);
    float occ = 0.0;
    for (int i = 0; i < 12; i++) {
      float a = (float(i) + dither) * 2.39996;
      float k = sqrt((float(i) + 0.5) / 12.0) * r * uFocal * 0.5 / dist;
      vec3 d = viewAt(vUv + vec2(cos(a) / uAspect, sin(a)) * k) - vp;
      float l2 = dot(d, d);
      occ += max(0.0, dot(d, n) - 0.012 * dist) / (l2 + 0.002) * step(l2, r * r * 4.0) * r;
    }
    float shade = clamp(1.0 - uContact * occ / 12.0, 0.25, 1.0);
    col.rgb *= mix(1.0, shade, exp(-uWaterDensity * dist)); // what the water hides has no creases
  }

  if (uBeams > 0.0 && uCam.y < 0.0) {
    vec3 dir = normalize(mat3(uCamWorld) * vp);
    float end = min(dist, 16.0);
    if (dir.y > 0.0) end = min(end, -uCam.y / dir.y);
    float st = end / float(BEAM_STEPS);
    float sum = 0.0;
    for (int i = 0; i < BEAM_STEPS; i++) {
      float t = (float(i) + dither) * st;
      vec3 p = uCam + dir * t;
      sum += letIn(p) * exp(p.y * 0.2 - t * uWaterDensity * 0.8) * smoothstep(0.0, 1.2, t);
    }
    float toSun = max(dot(dir, normalize(uWaterSun)), 0.0);
    col.rgb += mix(vec3(1.0), uSunColor, 0.6) * (uWaterShallow + 0.08) * sum * st * uBeams * length(uWaterSun) * (0.35 + 1.3 * pow(toSun, 3.0));
  }
  gl_FragColor = vec4(clean(col.rgb), 1.0);
}`;
