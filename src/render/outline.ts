import * as THREE from "three";
import type { RenderCtx } from "./ctx";
import { applySwim } from "./fishGeometry";
import { applyWater } from "./water";

/** Outline meshes live on this layer; the camera only sees it in the stylised style (PikeScene.setGfx). */
export const OUTLINE_LAYER = 1;
/** Outline thickness as a share of body (or log) length. */
export const OUTLINE_FRAC = 0.012;

/**
 * Inverted-hull outline: back faces pushed out along the normal by `thickness` (object units), black at 0.6 alpha,
 * fogged by the water like everything else. For a fish it takes the fish's pose, so the hull follows the body.
 */
export function outlineMaterial(ctx: RenderCtx, thickness: number, swims?: "fish" | "snake"): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, side: THREE.BackSide, depthWrite: false });
  if (swims) applySwim(mat, swims === "snake");
  const posed = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    posed.call(mat, shader, renderer);
    shader.uniforms.uOutline = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uOutline;")
      .replace("#include <project_vertex>", `transformed += normalize(${swims ? "swimN" : "normal"}) * uOutline;\n#include <project_vertex>`);
  };
  mat.customProgramCacheKey = () => `${baseKey}|outline${swims ?? ""}`; // the thickness is a uniform: outlines share a program
  applyWater(mat, ctx);
  return mat;
}

/** Show or hide outlines for a style. */
export function setOutlinesVisible(camera: THREE.Camera, on: boolean): void {
  if (on) camera.layers.enable(OUTLINE_LAYER);
  else camera.layers.disable(OUTLINE_LAYER);
}
