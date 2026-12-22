import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { RenderCtx } from "./ctx";
import { ditherTexture } from "./dither";
import type { GfxQuality } from "./gfxSettings";
import { gradeFragment, gradeVertex } from "./shaders/grade.glsl";
import { volumeFragment } from "./shaders/volume.glsl";
import { noiseTexture } from "./water";

export interface PostChain {
  /** the target the scene is drawn into (shaders are compiled against it ahead of play) */
  readonly sceneTarget: THREE.WebGLRenderTarget;
  /** `underwater` turns the shimmer warp on. */
  render(dt: number, underwater: boolean): void;
  resize(w: number, h: number, pixelRatio: number): void;
  dispose(): void;
}

/** Device pixel ratio for a quality: high and ultra cap at 2, low at 1 (a sub-1 display is never upscaled). */
export function pixelRatioFor(q: GfxQuality, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, q === "low" ? 1 : 2);
}

/** Per-style grade values for the colour pass. */
export function gradeFor(style: RenderCtx["gfx"]["style"]): { saturation: number; contrast: number; vignette: number } {
  return style === "stylised" ? { saturation: 1.3, contrast: 1.08, vignette: 0.25 } : { saturation: 1.02, contrast: 1.08, vignette: 0.4 };
}

/** Filmic tone curve for the realistic look; the stylised look keeps its flat colours. */
export function toneFor(style: RenderCtx["gfx"]["style"]): { mapping: THREE.ToneMapping; exposure: number } {
  return style === "stylised" ? { mapping: THREE.NoToneMapping, exposure: 1 } : { mapping: THREE.ACESFilmicToneMapping, exposure: 1.2 };
}

/** Realistic look: a pass over the scene's colour and depth for sunbeams, and on Ultra contact shade (see volume.glsl). */
class VolumePass extends ShaderPass {
  private readonly noise: THREE.Texture;
  private readonly grain = ditherTexture();
  constructor(private readonly ctx: RenderCtx) {
    const noise = noiseTexture(ctx.rng(4343));
    const w = ctx.water;
    super(
      new THREE.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          tDepth: { value: null },
          uNoise: { value: noise },
          uGrain: { value: null },
          uInvProj: { value: ctx.camera.projectionMatrixInverse },
          uCamWorld: { value: ctx.camera.matrixWorld },
          uCam: { value: ctx.camera.position },
          uFocal: { value: 1 },
          uAspect: { value: 1 },
          uTime: ctx.uTime,
          uWaterSun: w.uWaterSun,
          uSunColor: w.uSunColor,
          uWaterShallow: w.uWaterShallow,
          uWaterDensity: w.uWaterDensity,
          uBeams: { value: 0.17 },
          uContact: { value: ctx.gfx.quality === "ultra" ? 0.9 : 0 },
        },
        defines: { BEAM_STEPS: ctx.gfx.quality === "ultra" ? 18 : 9 },
        vertexShader: gradeVertex,
        fragmentShader: volumeFragment,
      }),
    );
    this.noise = noise;
    this.uniforms.uGrain!.value = this.grain;
  }
  override render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, dt: number, mask: boolean): void {
    this.uniforms.tDepth!.value = read.depthTexture;
    this.uniforms.uFocal!.value = this.ctx.camera.projectionMatrix.elements[5];
    this.uniforms.uAspect!.value = this.ctx.camera.aspect;
    super.render(r, write, read, dt, mask);
  }
  override dispose(): void {
    this.noise.dispose();
    this.grain.dispose();
    this.material.dispose();
    super.dispose();
  }
}

/**
 * High and Ultra: RenderPass (4x MSAA half-float target) → VolumePass → UnrealBloom → grade (warp, vignette) → OutputPass (sRGB).
 * Low: none (see PikeScene) — phones are fill-rate bound and a full-screen chain costs more than it gives.
 */
export function buildPost(ctx: RenderCtx): PostChain {
  const r = ctx.renderer;
  const size = r.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x * r.getPixelRatio(), size.y * r.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
  const deep = ctx.gfx.style === "realistic";
  if (deep) target.depthTexture = new THREE.DepthTexture(target.width, target.height, THREE.UnsignedIntType);
  const composer = new EffectComposer(r, target);
  const volume = deep ? new VolumePass(ctx) : null;
  const renderPass = new RenderPass(ctx.scene, ctx.camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.4, 0.55, 0.85);
  const g = gradeFor(ctx.gfx.style);
  const grade = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: ctx.uTime,
      uWarp: { value: 0 },
      uVignette: { value: g.vignette },
      uSaturation: { value: g.saturation },
      uContrast: { value: g.contrast },
      uFringe: { value: ctx.gfx.style === "stylised" ? 0 : 0.012 },
    },
    vertexShader: gradeVertex,
    fragmentShader: gradeFragment,
  });
  grade.uniforms.uTime = ctx.uTime; // ShaderPass copies its uniforms: share the clock again, or the shimmer stands still
  const output = new OutputPass();
  composer.addPass(renderPass);
  if (volume) composer.addPass(volume);
  if (ctx.gfx.style !== "stylised") composer.addPass(bloom); // stylised has no bloom (flat look)
  composer.addPass(grade);
  composer.addPass(output);
  return {
    sceneTarget: target,
    render(dt, underwater) {
      grade.uniforms.uWarp!.value = underwater ? 0.0005 : 0;
      composer.render(dt);
    },
    resize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
    },
    dispose() {
      volume?.dispose();
      bloom.dispose();
      grade.dispose();
      output.dispose();
      renderPass.dispose();
      composer.dispose(); // frees its two internal targets; the target we passed is renderTarget1
      target.dispose();
    },
  };
}
