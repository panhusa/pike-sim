/**
 * Ground, rock and bark surfaces, painted once at start into tiling textures (see groundTextures.ts). Everything here is
 * periodic over uv 0..1, so a tile has no seam. Each layer gives a colour and a height; the bake turns heights into normals.
 */

/** Layers of the texture array, in order. */
export const GROUND = { sand: 0, gravel: 1, silt: 2, algae: 3, rock: 4, bark: 5 } as const;

export const groundVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** What every layer's shader can use. Kept small on purpose, as compiling it is what a slow machine waits for: loops count to a uniform, which no driver can write out in full, and chance comes out of a texture. */
const groundLib = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDice; // 256 x 256 x 4 random numbers
uniform int uOne;

vec4 gDice(vec2 p) { return texelFetch(tDice, ivec2(p + 0.5) & 255, 0); }
vec2 gWrap(vec2 c, vec2 per) { return mod(c, per); }

// Gradient noise, about -0.7..0.7, repeating every per cells.
float gNoise(vec2 p, vec2 per, float seed) {
  vec2 i = floor(p), f = p - i, s = vec2(seed * 57.0), o = vec2(1.0, 0.0);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 a = 6.2831853 * vec4(gDice(gWrap(i, per) + s).x, gDice(gWrap(i + o, per) + s).x, gDice(gWrap(i + o.yx, per) + s).x, gDice(gWrap(i + 1.0, per) + s).x);
  vec4 v = cos(a) * (f.x - vec4(0.0, 1.0, 0.0, 1.0)) + sin(a) * (f.y - vec4(0.0, 0.0, 1.0, 1.0));
  return mix(mix(v.x, v.y, u.x), mix(v.z, v.w, u.x), u.y);
}
float gFbm(vec2 uv, vec2 per, int oct, float seed) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < oct * uOne; i++) { s += a * gNoise(uv * per, per, seed + float(i)); per *= 2.0; a *= 0.5; }
  return s;
}
float gRidge(vec2 uv, vec2 per, int oct, float seed) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < oct * uOne; i++) { s += a * (1.0 - 2.0 * abs(gNoise(uv * per, per, seed + float(i)))); per *= 2.0; a *= 0.5; }
  return s;
}

// Rounded stones on a jittered grid of n cells: x = dome height 0..1, y = random id, z = distance to the rim.
vec3 gStones(vec2 uv, float n, float keep, float seed) {
  vec2 p = uv * n, c = floor(p);
  vec3 best = vec3(0.0, 0.0, 1.0);
  for (int j = 0; j < 9 * uOne; j++) {
    vec2 k = c + vec2(float(j % 3), float(j / 3)) - 1.0;
    vec4 h = gDice(gWrap(k, vec2(n)) + seed * 91.0);
    if (h.z > keep) continue;
    vec2 d = p - k - 0.22 - 0.56 * h.xy;
    float a = 6.2831853 * h.w, ca = cos(a), sa = sin(a);
    d = vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y) * vec2(1.0, 1.15 + 0.6 * h.x);
    // water-worn, not round: the outline wanders and flattens
    float th = atan(d.y, d.x);
    float r = length(d) / ((0.3 + 0.17 * h.y) * (1.0 + 0.09 * sin(th * 2.0 + h.z * 40.0) + 0.06 * sin(th * 3.0 + h.x * 30.0)));
    float dome = pow(max(0.0, 1.0 - pow(r, 2.6)), 0.55) * (0.65 + 0.35 * h.x);
    if (dome > best.x) best = vec3(dome, fract(h.x * 7.3 + h.w * 3.1), r);
  }
  return best;
}

vec3 stoneColor(float id, vec2 uv, float seed) {
  vec3 c = id < 0.3 ? vec3(0.27, 0.25, 0.21) : id < 0.52 ? vec3(0.36, 0.3, 0.21) : id < 0.68 ? vec3(0.17, 0.165, 0.155) : id < 0.82 ? vec3(0.31, 0.21, 0.145) : id < 0.93 ? vec3(0.42, 0.38, 0.31) : vec3(0.22, 0.24, 0.23);
  float speck = gNoise(uv * 210.0, vec2(210.0), seed + id * 9.0), blot = gFbm(uv, vec2(24.0), 3, seed + 4.0);
  return c * (1.0 + 0.55 * speck + 0.7 * blot);
}

// Short straight bits (twigs, reed litter): x = cover 0..1, y = id.
vec2 gSticks(vec2 uv, float n, float keep, float len, float wid, float seed) {
  vec2 p = uv * n, c = floor(p);
  vec2 best = vec2(0.0);
  for (int j = 0; j < 9 * uOne; j++) {
    vec2 k = c + vec2(float(j % 3), float(j / 3)) - 1.0;
    vec4 h = gDice(gWrap(k, vec2(n)) + seed * 73.0);
    if (h.z > keep) continue;
    float a = 6.2831853 * h.w;
    vec2 d = p - k - h.xy, t = vec2(cos(a), sin(a));
    float x = dot(d, t), y = dot(d, vec2(-t.y, t.x)) + 0.12 * x * x * (h.x - 0.5) * 6.0;
    float L = len * (0.5 + 0.5 * h.y);
    float m = smoothstep(wid, wid * 0.35, abs(y) * (1.0 + 0.5 * abs(x) / L)) * smoothstep(L, L * 0.85, abs(x));
    if (m > best.x) best = vec2(m, h.x);
  }
  return best;
}`;

/** By layer: sets col (linear) and h (0..1, times GROUND_RELIEF_M in groundTextures.ts) at uv. */
const surfaces = [
  /* glsl */ `
  // sand: wandering ripples with sharp crests and dark, coarse troughs
  float warp = gFbm(uv, vec2(3.0), 3, 5.0) * 1.9 + gFbm(uv, vec2(9.0), 2, 8.0) * 0.5;
  float ph = fract(uv.x * 17.0 + uv.y * 3.0 + warp);
  float rip = ph < 0.68 ? smoothstep(0.0, 0.68, ph) : 1.0 - smoothstep(0.68, 1.0, ph);
  float amp = smoothstep(-0.22, 0.2, gFbm(uv + 0.37, vec2(4.0), 2, 11.0));
  float lump = gFbm(uv, vec2(7.0), 4, 14.0);
  h = 0.35 + 0.34 * (rip - 0.5) * amp + 0.3 * lump + 0.05 * grain + 0.03 * grain2;
  col = mix(vec3(0.29, 0.24, 0.155), vec3(0.47, 0.4, 0.275), clamp(0.5 + 0.5 * (rip - 0.4) * amp + 1.1 * lump, 0.0, 1.0));
  col *= 1.0 + 0.5 * grain + 0.35 * grain2;
  float dark = smoothstep(0.42, 0.55, gNoise(uv * 230.0, vec2(230.0), 21.0));
  col = mix(col, vec3(0.1, 0.085, 0.065), dark * (0.45 + 0.4 * (1.0 - rip) * amp));
  vec3 chip = gStones(uv, 46.0, 0.09, 31.0);
  col = mix(col, stoneColor(chip.y, uv, 3.0) * 1.15, smoothstep(0.02, 0.2, chip.x));
  h = max(h, h * 0.75 + chip.x * 0.22);
  vec2 bit = gSticks(uv, 15.0, 0.16, 0.45, 0.035, 5.0);
  col = mix(col, vec3(0.13, 0.085, 0.045), bit.x * 0.85);
  h += bit.x * 0.05;`,
  /* glsl */ `
  // gravel: three sizes, the big ones lying on the small
  vec3 a = gStones(uv, 11.0, 0.62, 1.0), b = gStones(uv + 0.13, 23.0, 0.8, 2.0), c = gStones(uv + 0.29, 52.0, 0.95, 3.0);
  float base = 0.12 + 0.05 * gFbm(uv, vec2(12.0), 3, 6.0) + 0.03 * grain;
  float ha = a.x * 0.78, hb = b.x * 0.42, hc = c.x * 0.2;
  h = base; col = vec3(0.12, 0.1, 0.07) * (1.0 + 0.7 * grain2);
  if (hc + base > h) { h = hc + base; col = mix(col, stoneColor(c.y, uv, 1.0), smoothstep(0.0, 0.25, c.x)); }
  if (hb + base > h) { col = mix(col, stoneColor(b.y, uv, 2.0), smoothstep(0.0, 0.06, hb + base - h)); h = hb + base; }
  if (ha + base > h) { col = mix(col, stoneColor(a.y, uv, 5.0), smoothstep(0.0, 0.05, ha + base - h)); h = ha + base; }
  // silt settles low
  col = mix(vec3(0.16, 0.135, 0.09) * (1.0 + 0.4 * grain), col, smoothstep(0.12, 0.3, h));
  h += 0.012 * grain;`,
  /* glsl */ `
  // silt: soft lumps, burrows, crumbs and rotting litter
  float lump = gFbm(uv, vec2(6.0), 5, 41.0), fine = gFbm(uv, vec2(38.0), 3, 45.0);
  h = 0.4 + 0.55 * lump + 0.16 * fine + 0.02 * grain;
  col = mix(vec3(0.13, 0.108, 0.07), vec3(0.24, 0.2, 0.13), clamp(0.5 + 1.2 * lump + 0.8 * fine, 0.0, 1.0)) * (1.0 + 0.3 * grain2);
  vec3 hole = gStones(uv, 26.0, 0.07, 51.0);
  float pit = smoothstep(0.75, 0.3, hole.z) * step(0.001, hole.x), rim = smoothstep(1.0, 0.8, hole.z) * (1.0 - pit) * step(0.001, hole.x);
  h += 0.08 * rim - 0.2 * pit; col *= 1.0 - 0.55 * pit + 0.12 * rim;
  vec2 s1 = gSticks(uv, 9.0, 0.5, 0.7, 0.05, 61.0), s2 = gSticks(uv, 24.0, 0.55, 0.5, 0.07, 62.0);
  col = mix(col, mix(vec3(0.09, 0.055, 0.03), vec3(0.27, 0.2, 0.1), s2.y), s2.x * 0.8);
  col = mix(col, mix(vec3(0.07, 0.045, 0.025), vec3(0.23, 0.16, 0.08), s1.y), s1.x * 0.9);
  h += 0.1 * s1.x + 0.05 * s2.x;`,
  /* glsl */ `
  // algae: a felt of fine threads in cushions
  vec2 q = uv + 0.012 * vec2(gFbm(uv, vec2(16.0), 3, 71.0), gFbm(uv, vec2(16.0), 3, 72.0));
  float cushion = gFbm(uv, vec2(8.0), 4, 73.0);
  float thread = gRidge(q, vec2(60.0), 3, 75.0);
  h = 0.4 + 0.6 * cushion + 0.2 * (thread - 0.5) + 0.03 * grain;
  col = mix(vec3(0.05, 0.064, 0.024), vec3(0.18, 0.195, 0.082), clamp(0.25 + 1.3 * cushion + 0.55 * thread, 0.0, 1.0));
  col = mix(col, vec3(0.19, 0.15, 0.07), smoothstep(0.1, 0.35, gFbm(uv, vec2(5.0), 3, 78.0)) * 0.6) * (1.0 + 0.4 * grain2);`,
  /* glsl */ `
  // rock: broad weathering, pits, short jagged cracks that come and go, pale lichen spots
  float broad = gFbm(uv, vec2(4.0), 6, 81.0), pit = gFbm(uv, vec2(40.0), 3, 84.0);
  vec2 q = uv + 0.045 * vec2(gFbm(uv, vec2(12.0), 2, 88.0), gFbm(uv, vec2(12.0), 2, 89.0));
  float crack = smoothstep(0.9, 0.99, gRidge(q, vec2(5.0), 1, 87.0) * 2.0) * smoothstep(0.06, 0.24, gFbm(uv, vec2(6.0), 3, 86.0));
  h = 0.5 + 0.7 * broad + 0.22 * pit + 0.03 * grain - 0.14 * crack;
  col = mix(vec3(0.17, 0.165, 0.15), vec3(0.4, 0.38, 0.34), clamp(0.5 + 1.1 * broad + 0.7 * pit, 0.0, 1.0));
  col *= (1.0 + 0.4 * grain + 0.35 * grain2) * (1.0 - 0.45 * crack);
  vec3 lich = gStones(uv, 17.0, 0.22, 91.0);
  col = mix(col, vec3(0.44, 0.45, 0.36), smoothstep(0.0, 0.3, lich.x + 0.25 * pit) * 0.5 * step(0.001, lich.x));`,
  /* glsl */ `
  // bark: long plates split by dark furrows (along v)
  vec2 q = vec2(uv.x + 0.02 * gFbm(uv, vec2(5.0, 3.0), 3, 95.0), uv.y);
  float plate = gRidge(q, vec2(14.0, 3.0), 3, 96.0), fib = gNoise(q * vec2(150.0, 14.0), vec2(150.0, 14.0), 98.0);
  h = 0.75 - 0.75 * smoothstep(0.45, 0.85, plate) + 0.12 * fib + 0.2 * gFbm(uv, vec2(9.0, 7.0), 3, 99.0);
  col = mix(vec3(0.045, 0.033, 0.024), vec3(0.24, 0.185, 0.13), smoothstep(0.0, 0.75, h)) * (1.0 + 0.6 * fib + 0.3 * grain2);`,
];

/** Pass 1: a layer's surface as it is, into a half-float target. One small program a layer. */
export const groundRawFragment = (layer: number): string => /* glsl */ `${groundLib}
void main() {
  vec2 uv = vUv;
  vec3 col; float h;
  float grain = gNoise(uv * 340.0, vec2(340.0), 1.0), grain2 = gNoise(uv * 170.0, vec2(170.0), 2.0);
${surfaces[layer]}
  gl_FragColor = vec4(max(col, 0.0), clamp(h, 0.0, 1.0));
}`;

const fromRaw = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tRaw;
uniform float uTexel;
uniform float uSteep;`;

/** Pass 2: colour (square root, so 8 bits are enough in the darks) and height. */
export const groundColorFragment = /* glsl */ `${fromRaw}
void main() { vec4 s = texture2D(tRaw, vUv); gl_FragColor = vec4(sqrt(clamp(s.rgb, 0.0, 1.0)), s.a); }`;

/** Pass 3: slope of the height (rg: a quarter of the real slope, plus a half), and how open the spot lies (b). */
export const groundReliefFragment = /* glsl */ `${fromRaw}
float H(float x, float y) { return texture2D(tRaw, vUv + vec2(x, y) * uTexel).a; }
void main() {
  float h = H(0.0, 0.0);
  vec2 g = vec2(H(1.0, 0.0) - H(-1.0, 0.0), H(0.0, 1.0) - H(0.0, -1.0)) / (2.0 * uTexel) * uSteep;
  float around = 0.0;
  for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236, k = 3.0 + 3.0 * float(i % 3); around += H(cos(a) * k, sin(a) * k); }
  gl_FragColor = vec4(clamp(g * 0.25, -0.5, 0.5) + 0.5, clamp(1.0 - 3.0 * max(0.0, around / 12.0 - h), 0.0, 1.0), 1.0);
}`;
