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
#if defined(ROCK_BARK) || defined(ROCK_BLOCKS)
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
  #if defined(ROCK_BARK) || defined(ROCK_BLOCKS)
  vBarkUv = uv;
  #endif
}`;

/** Stones and logs: weathered stone or bark, moss on whatever faces up, silt settling on it in deep water. */
export const rockFragmentPars = /* glsl */ `${groundPars}
varying vec3 vBedWorld;
varying vec3 vRockN;
#if defined(ROCK_BARK) || defined(ROCK_BLOCKS)
varying vec2 vBarkUv;
#endif
vec3 gRockTilt; // what to add to the world normal`;
export const rockColor = /* glsl */ `
{
  vec3 w = vBedWorld, wx = dFdx(w), wy = dFdy(w), n = normalize(vRockN);
  float h, open;
  vec3 col;
  #ifdef ROCK_BARK
  // a branch right before the eye thins away
  if (vBarkUv.x > 40.0 && length(w - cameraPosition) < 0.75 * (0.45 + 0.55 * fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))))) discard;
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
  // the same stone far larger, for blotches as big as a boulder: the tiles never show
  vec2 bp = k.x > k.z ? w.zy : w.xy;
  Ground blotch = groundAt(bp + w.xz * 0.35, dFdx(bp), dFdy(bp), 4.0, 3.3, 0.8);
  col *= 0.45 + 1.1 * blotch.h;
  float film = smoothstep(0.42, 0.75, blotch.h) * (1.0 - smoothstep(2.0, 6.5, -w.y));
  #endif
  #ifdef ROCK_BLOCKS
  // courses of stones, each stone of its own width and shade, with dark joints between them
  vec2 bu = vBarkUv, bdx = dFdx(bu), bdy = dFdy(bu);
  vec2 q = vec2(bu.x / 0.46, bu.y / 0.25 + 0.1 * sin(bu.x * 1.7));
  float course = floor(q.y), odd = fract(sin(course * 91.7) * 4375.5);
  q.x = q.x * (0.8 + 0.45 * odd) + odd * 7.0;
  float own = fract(sin(dot(vec2(floor(q.x), course), vec2(12.99, 78.23))) * 43758.5);
  vec2 f = fract(q) - 0.5, rim = (0.5 - abs(f)) * vec2(0.46, 0.25); // m to the joint
  float soft = max(0.028, 1.5 * max(length(bdx), length(bdy)));
  col *= mix(0.32, 1.0, smoothstep(0.0, soft, min(rim.x, rim.y) - 0.01 * h)) * (0.68 + 0.6 * own);
  float turn = bdx.x * bdy.y - bdx.y * bdy.x;
  vec3 alongU = (wx * bdy.y - wy * bdx.y) * sign(turn), alongV = (wy * bdx.x - wx * bdy.x) * sign(turn);
  gRockTilt += normalize(alongU + 1e-9) * sign(f.x) * 0.55 * (1.0 - smoothstep(0.0, 0.05, rim.x)) + normalize(alongV + 1e-9) * sign(f.y) * 0.55 * (1.0 - smoothstep(0.0, 0.05, rim.y));
  #endif
  col *= diffuseColor.rgb * mix(0.4, 1.0, open);
  float up = n.y + (h - 0.5) * 0.9;
  Ground moss = groundAt(w.xz, wx.xz, wy.xz, 3.0, 1.1, 0.6);
  float mossy = smoothstep(0.2, 0.75, up) * (1.0 - smoothstep(4.0, 8.0, -w.y));
  float dusty = smoothstep(0.45, 0.95, up) * smoothstep(2.5, 6.0, -w.y);
  #ifndef ROCK_BARK
  mossy = max(mossy, 0.55 * film);
  #endif
  col = mix(col, moss.col * 1.1 * mix(0.4, 1.0, moss.open), mossy * 0.9);
  col = mix(col, vec3(0.17, 0.142, 0.095) * (0.7 + 0.6 * h), dusty * 0.8);
  gRockTilt = mix(gRockTilt, -vec3(moss.slope.x, 0.0, moss.slope.y), mossy * 0.8) * (1.0 - 0.6 * dusty);
  // shade where it meets the bed
  diffuseColor.rgb = col;
}`;
export const rockNormal = /* glsl */ `
normal = normalize((viewMatrix * vec4(normalize(inverseTransformDirection(normal, viewMatrix) + gRockTilt * 0.8), 0.0)).xyz);`;
