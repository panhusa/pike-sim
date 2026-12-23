/** Lakebed, stones and sunken wood, from the painted ground textures (groundTextures.ts): colour, relief and shade in the gaps. */

export const lakebedVertexPars = /* glsl */ `
attribute vec4 aMix;
attribute vec2 aGround;
varying vec4 vMix;
varying vec2 vGround;`;

export const lakebedVertex = /* glsl */ `
vMix = aMix;
vGround = aGround;`;

const groundPars = /* glsl */ `
uniform sampler2DArray uGroundColor;
uniform sampler2DArray uGroundRelief;
struct Ground { vec3 col; float h; vec2 slope; float open; };
// One layer at plane coordinates p (m), turned so that the layers' grids never line up. Slope is dh/dp.
Ground groundAt(vec2 p, vec2 dx, vec2 dy, float layer, float tile, float turn) {
  mat2 R = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) / tile;
  vec3 at = vec3(R * p, layer);
  vec4 c = textureGrad(uGroundColor, at, R * dx, R * dy);
  vec3 r = textureGrad(uGroundRelief, at, R * dx, R * dy).xyz;
  return Ground(c.rgb * c.rgb, c.a, ((r.xy - 0.50196) * 4.0) * (R * tile), r.z);
}
// b lies over a where its share m is large; the higher surface wins along the border, so stones stick out of silt.
Ground groundOver(Ground a, Ground b, float m) {
  float w = clamp((b.h - a.h + m * 2.5 - 1.25) * 3.0 + 0.5, 0.0, 1.0);
  return Ground(mix(a.col, b.col, w), mix(a.h, b.h, w), mix(a.slope, b.slope, w), mix(a.open, b.open, w));
}`;

export const lakebedFragmentPars = /* glsl */ `${groundPars}
varying vec4 vMix; // gravel, silt, algae, tone
varying vec2 vGround; // place in the textures (m), see groundCoords
vec2 gBedSlope;`;

/** After <color_fragment>. */
export const lakebedColor = /* glsl */ `
{
  vec2 bp = vGround, bx = dFdx(bp), by = dFdy(bp);
  Ground g = groundAt(bp, bx, by, 0.0, 2.0, 0.35);
  // the same sand at another size and angle in places: no repeat to be seen from above
  Ground g2 = groundAt(bp + 7.3, bx, by, 0.0, 3.3, 1.45);
  float swap = smoothstep(0.42, 0.58, vMix.w);
  g = Ground(mix(g.col, g2.col, swap), mix(g.h, g2.h, swap), mix(g.slope, g2.slope, swap), mix(g.open, g2.open, swap));
  if (vMix.y > 0.01) g = groundOver(g, groundAt(bp, bx, by, 2.0, 2.6, 2.1), vMix.y);
  if (vMix.x > 0.01) g = groundOver(g, groundAt(bp, bx, by, 1.0, 1.7, 0.9), vMix.x);
  if (vMix.z > 0.01) g = groundOver(g, groundAt(bp, bx, by, 3.0, 1.5, 2.7), vMix.z * 0.92);
  // close to the eye: grains and threads finer than the tiles hold
  float px = max(length(bx), length(by));
  float near = 1.0 - smoothstep(0.0005, 0.0022, px);
  if (near > 0.0) {
    Ground f = groundAt(bp, bx, by, vMix.z > 0.6 ? 3.0 : 2.0, 0.31, 1.9);
    g.col *= mix(1.0, clamp(dot(f.col, vec3(0.4, 0.45, 0.15)) / (vMix.z > 0.6 ? 0.1 : 0.155), 0.55, 1.6), near * 0.75);
    g.slope += f.slope * 0.35 * near;
  }
  // closer still, where a hatchling lives: single grains of sand, or threads of algae; not on the stones
  float grain = (1.0 - smoothstep(0.00012, 0.0005, px)) * (1.0 - smoothstep(0.3, 0.5, g.h) * vMix.x);
  if (grain > 0.0) {
    bool weedy = vMix.z > 0.6;
    Ground f = groundAt(bp, bx, by, weedy ? 3.0 : 1.0, weedy ? 0.09 : 0.06, 0.6);
    vec3 tone = f.col / (weedy ? 0.1 : 0.21);
    g.col *= mix(vec3(1.0), clamp(mix(vec3(dot(tone, vec3(0.333))), tone, 0.35), 0.45, 1.7), grain * 0.7);
    g.slope += f.slope * 0.5 * grain;
    g.open *= mix(1.0, f.open, grain * 0.8);
  }
  diffuseColor.rgb = g.col * (vColor.rgb * 2.0) * (0.78 + 0.44 * vMix.w) * mix(0.35, 1.0, g.open);
  gBedSlope = g.slope;
}`;

/** After <normal_fragment_maps>. */
export const lakebedNormal = /* glsl */ `
{
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  wn = normalize(wn + vec3(-gBedSlope.x, 0.0, -gBedSlope.y) * 0.9);
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}`;

export const rockVertexPars = /* glsl */ `
varying vec3 vBedWorld;
varying vec3 vRockN;
#ifdef ROCK_BARK
varying vec2 vBarkUv;
#endif`;
export const rockVertex = /* glsl */ `
{
  vec4 rockWp = vec4(transformed, 1.0);
  vec3 rockN = objectNormal;
  #ifdef USE_INSTANCING
  rockWp = instanceMatrix * rockWp;
  mat3 rockM = mat3(instanceMatrix);
  rockN = rockM * (rockN / vec3(dot(rockM[0], rockM[0]), dot(rockM[1], rockM[1]), dot(rockM[2], rockM[2])));
  #endif
  vBedWorld = (modelMatrix * rockWp).xyz;
  vRockN = normalize(mat3(modelMatrix) * rockN);
  #ifdef ROCK_BARK
  vBarkUv = uv;
  #endif
}`;

/** Stones and logs: weathered stone or bark, moss on whatever faces up, silt settling on it in deep water. */
export const rockFragmentPars = /* glsl */ `${groundPars}
varying vec3 vBedWorld;
varying vec3 vRockN;
#ifdef ROCK_BARK
varying vec2 vBarkUv;
#endif
vec3 gRockTilt; // what to add to the world normal`;
export const rockColor = /* glsl */ `
{
  vec3 w = vBedWorld, wx = dFdx(w), wy = dFdy(w), n = normalize(vRockN);
  float h, open;
  vec3 col;
  #ifdef ROCK_BARK
  vec2 ux = dFdx(vBarkUv), uy = dFdy(vBarkUv);
  Ground b = groundAt(vBarkUv, ux, uy, 5.0, 1.0, 0.0);
  col = b.col; h = b.h; open = b.open;
  // the slope along the bark's own axes, turned into the world
  float det = ux.x * uy.y - ux.y * uy.x;
  vec3 tu = (wx * uy.y - wy * ux.y) * sign(det), tv = (wy * ux.x - wx * uy.x) * sign(det);
  gRockTilt = -(normalize(tu + 1e-9) * b.slope.x + normalize(tv + 1e-9) * b.slope.y);
  #else
  vec3 k = pow(abs(n), vec3(4.0));
  k /= k.x + k.y + k.z;
  Ground gx = groundAt(w.zy, wx.zy, wy.zy, 4.0, 0.9, 0.0), gy = groundAt(w.xz, wx.xz, wy.xz, 4.0, 0.9, 0.0), gz = groundAt(w.xy, wx.xy, wy.xy, 4.0, 0.9, 0.0);
  col = gx.col * k.x + gy.col * k.y + gz.col * k.z;
  h = gx.h * k.x + gy.h * k.y + gz.h * k.z;
  open = gx.open * k.x + gy.open * k.y + gz.open * k.z;
  gRockTilt = -(k.x * vec3(0.0, gx.slope.y, gx.slope.x) + k.y * vec3(gy.slope.x, 0.0, gy.slope.y) + k.z * vec3(gz.slope.xy, 0.0));
  #endif
  col *= diffuseColor.rgb * mix(0.4, 1.0, open);
  float up = n.y + (h - 0.5) * 0.9;
  Ground moss = groundAt(w.xz, wx.xz, wy.xz, 3.0, 1.1, 0.6);
  float mossy = smoothstep(0.2, 0.75, up) * (1.0 - smoothstep(4.0, 8.0, -w.y));
  float dusty = smoothstep(0.45, 0.95, up) * smoothstep(2.5, 6.0, -w.y);
  col = mix(col, moss.col * 1.1 * mix(0.4, 1.0, moss.open), mossy * 0.9);
  col = mix(col, vec3(0.17, 0.142, 0.095) * (0.7 + 0.6 * h), dusty * 0.8);
  gRockTilt = mix(gRockTilt, -vec3(moss.slope.x, 0.0, moss.slope.y), mossy * 0.8) * (1.0 - 0.6 * dusty);
  // shade where it meets the bed
  diffuseColor.rgb = col;
}`;
export const rockNormal = /* glsl */ `
normal = normalize((viewMatrix * vec4(normalize(inverseTransformDirection(normal, viewMatrix) + gRockTilt * 0.8), 0.0)).xyz);`;
