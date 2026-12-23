import * as THREE from "three";
import type { SwimPose } from "./swim";

/** A fish's pose (SwimPose) as the shader takes it: two vec4 per fish, for one mesh as for a whole school. */
export interface PoseBuffers {
  /** tail beat (rad), its size, bend of the body (rad), S before a strike */
  motion: THREE.InstancedBufferAttribute;
  /** median fins up 0..1 (plus 2 x which individual it is), pectorals out 0..1, their beat (rad), jaws open 0..1 */
  fins: THREE.InstancedBufferAttribute;
}

export function poseBuffers(count: number): PoseBuffers {
  const make = (): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  return { motion: make(), fins: make() };
}

const TAU = Math.PI * 2;
export function writePose(b: PoseBuffers, i: number, p: SwimPose): void {
  // the shader reads the beats at whole and quarter speeds: wrapped there, they stay exact on a long day
  b.motion.setXYZW(i, p.phase % (4 * TAU), p.amp, p.bend, p.coil);
  b.fins.setXYZW(i, Math.min(p.raise, 1) + 2 * p.look, p.spread, p.scull % (4 * TAU), p.gape);
}
export function posesChanged(b: PoseBuffers): void {
  b.motion.needsUpdate = b.fins.needsUpdate = true;
}

/** Adds the pose attributes to a geometry that is drawn instanced. */
export function withPose<G extends THREE.BufferGeometry>(g: G, b: PoseBuffers): G {
  g.setAttribute("aMotion", b.motion);
  g.setAttribute("aFins", b.fins);
  return g;
}

/** The model for one fish drawn on its own: shares the model's buffers, has its own pose. */
export function posedGeometry(model: THREE.BufferGeometry, b: PoseBuffers): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, a] of Object.entries(model.attributes)) g.setAttribute(name, a);
  g.setIndex(model.index);
  g.instanceCount = 1;
  return withPose(g, b);
}

/** Vertex declarations and `swim()`, which moves a vertex and its normal from the straight model into the pose. */
export const swimPars = /* glsl */ `
#ifndef FISH_PARTS
#define FISH_PARTS
attribute float aPart;
attribute vec2 aUV;
attribute float aFin;
#endif
attribute vec4 aMotion;
attribute vec4 aFins;
attribute vec3 aRoot; // fins: where this part is hinged; body: the corner of the mouth
attribute vec3 aJaw;  // body: +1 above the gape, -1 below it; how much it is gill cover; way round

void swim(inout vec3 p, inout vec3 n) {
  float beat = aMotion.x, amp = aMotion.y;
  float finsUp = mod(aFins.x, 2.0);
  float s = 0.5 - p.x; // 0 nose .. 1 tail
  #ifdef SWIM_SNAKE
  float A = 0.03 + 0.055 * s, dA = 0.055;
  const float K = 10.5;
  #else
  float A = 0.018 - 0.06 * s + 0.155 * s * s, dA = 0.31 * s - 0.06; // least behind the head, most at the tail tip
  const float K = 6.0;
  #endif
  float at = beat - K * s;

  if (aPart > 0.5 && aPart < 1.5) {
    vec3 off = p - aRoot;
    float v = aUV.y;
    if (aFin < 2.5) {
      // dorsal and anal fins lie back when folded; standing up, they ripple
      float fold = 1.0 - finsUp;
      off.x -= abs(off.y) * fold * 0.85;
      off.y *= 1.0 - 0.72 * fold;
      off.z += 0.011 * v * v * sin(at - 1.2 + aUV.x * 2.0) * (0.4 + amp) * finsUp;
    } else if (aFin < 3.5) {
      // the tail fin gives way to the water: its tips trail the beat, its middle most
      off.y *= 0.88 + 0.15 * finsUp;
      float mid = 1.0 - 0.35 * abs(aUV.x * 2.0 - 1.0);
      off.z -= 0.05 * amp * v * v * mid * cos(at);
    } else {
      // paired fins swing out from their roots, scull in turns and feather
      float side = aRoot.z < 0.0 ? -1.0 : 1.0;
      bool pectoral = aFin < 4.5;
      float turn = aFins.z + (side > 0.0 ? 0.0 : 2.4);
      float open = pectoral ? aFins.y * (0.8 + 0.5 * sin(turn)) - 0.2 : 0.3 * finsUp - 0.12 + 0.05 * sin(turn);
      float feather = (pectoral ? 0.55 * aFins.y : 0.06) * cos(turn) * side;
      float c = cos(open), k = sin(open) * side;
      off.xz = vec2(off.x * c + off.z * k, off.z * c - off.x * k);
      n.xz = vec2(n.x * c + n.z * k, n.z * c - n.x * k);
      c = cos(feather);
      k = sin(feather);
      off.yz = vec2(off.y * c + off.z * k, off.z * c - off.y * k);
      n.yz = vec2(n.y * c + n.z * k, n.z * c - n.y * k);
      off.z += side * 0.012 * v * v * sin(turn - 1.4) * aFins.y; // the rim lags
    }
    p = aRoot + off;
  } else if (aPart < 0.5) {
    // jaws turn about the corner of the mouth, the lower one most; the gill covers swell with every breath and gape
    float fore = smoothstep(aRoot.x - 0.004, aRoot.x + 0.018, p.x);
    float a = aFins.w * fore * (aJaw.x > 0.0 ? 0.14 : -0.6);
    float c = cos(a), k = sin(a);
    vec2 h = p.xy - aRoot.xy;
    p.xy = aRoot.xy + vec2(h.x * c - h.y * k, h.x * k + h.y * c);
    n.xy = vec2(n.x * c - n.y * k, n.x * k + n.y * c);
    p.z *= 1.0 + aJaw.y * (0.4 * aFins.w + 0.07 * aFins.y * (1.0 + sin(aFins.z * 0.75)));
  }

  // --- the spine: an arc for the turn, straight at the head and at the very tail, and the swimming wave on it ---
  float wave = amp * A * sin(at);
  float slope = -amp * (dA * sin(at) - A * K * cos(at)); // per unit forward
  float cs = clamp((s - 0.1) / 0.9, 0.0, 1.0);
  wave += aMotion.w * 0.1 * cs * sin(6.2832 * cs);
  slope -= aMotion.w * 0.111 * (sin(6.2832 * cs) + 6.2832 * cs * cos(6.2832 * cs)) * step(0.0001, cs);
  float d = 0.38 - s;
  float on = clamp(d, -0.5, 0.17);
  float curve = aMotion.z / 0.67;
  curve += curve < 0.0 ? -0.001 : 0.001;
  float ang = curve * on;
  vec2 fwd = vec2(cos(ang), sin(ang));
  float half1 = sin(0.5 * ang);
  vec2 at2 = vec2(fwd.y, 2.0 * half1 * half1) / curve + (d - on) * fwd;
  float th = ang + atan(slope);
  float ct = cos(th), st = sin(th);
  p = vec3(0.12 + at2.x - fwd.y * wave - st * p.z, p.y, at2.y + fwd.x * wave + ct * p.z);
  n = vec3(n.x * ct - n.z * st, n.y, n.x * st + n.z * ct);
}`;

/** Poses a material's fish: any built-in material, lit or not. `snake`: the wave runs through the whole body (eel). Apply first. */
export function applySwim(mat: THREE.Material, snake = false): void {
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  if (snake) mat.defines = { ...mat.defines, SWIM_SNAKE: "" };
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    const lit = shader.vertexShader.includes("#include <defaultnormal_vertex>") && mat instanceof THREE.MeshStandardMaterial;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>${swimPars}`);
    shader.vertexShader = lit
      ? shader.vertexShader
          .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvec3 swimAt = position;\nswim(swimAt, objectNormal);")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = swimAt;")
      : shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvec3 swimN = vec3(normal);\nswim(transformed, swimN);");
  };
  mat.customProgramCacheKey = () => `${baseKey}|swim1${snake ? "s" : ""}`;
}
