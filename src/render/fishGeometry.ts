import * as THREE from "three";

/** Shared swimming uniforms. `uSnake` 0: the wave grows toward the tail (most fish); 1: it runs through the whole body (eel). */
export interface WagUniforms {
  uTime: { value: number };
  uWag: { value: number };
  uFreq: { value: number };
  uSnake?: { value: number };
}

const STIFF = { value: 0 };

/** The wave's uniforms as a shader takes them (a missing uSnake is a stiff-bodied fish). */
export const wagUniforms = (u: WagUniforms): Required<WagUniforms> => ({ uTime: u.uTime, uWag: u.uWag, uFreq: u.uFreq, uSnake: u.uSnake ?? STIFF });

export const wagPars = (instanced: boolean): string => `
uniform float uTime;
uniform float uWag;
uniform float uFreq;
uniform float uSnake;${instanced ? "\nattribute float aPhase;" : ""}`;

/** Vertex body: a wave travelling from head to tail. */
export const wagBody = (instanced: boolean): string => `
float tailAmt = clamp(0.5 - position.x, 0.0, 1.0);
float ph = uTime * uFreq * mix(1.0, 0.45, uSnake) + ${instanced ? "aPhase" : "0.0"} - tailAmt * mix(-5.0, 10.0, uSnake);
transformed.z += sin(ph) * uWag * mix(tailAmt * tailAmt, 0.25 + 0.75 * tailAmt, uSnake);`;

/** Adds a travelling tail wave to a standard material. */
export function addTailWag(mat: THREE.Material, uniforms: WagUniforms, instanced: boolean): void {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wagUniforms(uniforms));
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${wagPars(instanced)}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${wagBody(instanced)}`);
  };
}
