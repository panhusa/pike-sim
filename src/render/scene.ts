import * as THREE from "three";
import type { Environment } from "../sim/environment";
import type { PikeState } from "../sim/pike";
import type { Vec3 } from "../sim/math";
import type { Simulation } from "../sim/simulation";
import { CameraRig } from "./camera";
import { seededRng, type RenderCtx } from "./ctx";
import { buildAbove, landOut } from "./above";
import { buildExtras } from "./extras";
import { buildFish } from "./fish";
import { HatchBurst } from "./hatch";
import { DEFAULT_GFX, warmMayContinue, warmTargets, usesPost, type GfxSettings } from "./gfxSettings";
import { groundUniforms, startGround, type GroundJob } from "./groundTextures";
import { buildParticles } from "./particles";
import { buildPlants } from "./plants";
import { buildTerrain } from "./terrain";
import { cullView } from "./cull";
import { setOutlinesVisible } from "./outline";
import { buildPost, pixelRatioFor, toneFor, type PostChain } from "./post";
import { plantFadeScale } from "./shaders/plantFade.glsl";
import { buildScenery } from "./scenery";
import { buildShadows, shadowHalfM, sunShadows } from "./shadows";
import { buildShafts, buildWater, createWaterUniforms } from "./water";

type Part = { dispose(): void };

/** Texels a side of the sun's shadow map. */
const shadowTexels = (g: GfxSettings): number => (g.quality === "ultra" ? 2048 : 1024);

/** Orchestrator: owns the renderer, lights and camera, and delegates the world to the build* modules. */
export class PikeScene {
  readonly scene = new THREE.Scene();
  private hatch: HatchBurst;
  readonly camera = new THREE.PerspectiveCamera(65, 1, 0.05, 120);
  readonly renderer: THREE.WebGLRenderer;
  /** resting field of view: wider in portrait so a phone shows more than a sliver of water */
  baseFov = 65;
  private ctx: RenderCtx;
  readonly rig: CameraRig;
  private sunlight = new THREE.DirectionalLight(0xffffff, 1.5);
  private ambient = new THREE.HemisphereLight(0xb4d8cf, 0x8c8264, 0.9); // from below: daylight thrown back by the sand
  private sunDir = new THREE.Vector3();
  private sunSide = new THREE.Vector3();
  private sunUp = new THREE.Vector3();
  private fish: ReturnType<typeof buildFish>;
  private particles: ReturnType<typeof buildParticles>;
  private extras: ReturnType<typeof buildExtras>;
  private above: ReturnType<typeof buildAbove>;
  private water: ReturnType<typeof buildWater>;
  private terrain: ReturnType<typeof buildTerrain>;
  private plants: ReturnType<typeof buildPlants>;
  private scenery: ReturnType<typeof buildScenery>;
  private shafts: ReturnType<typeof buildShafts>;
  private shadows: ReturnType<typeof buildShadows>;
  private shadowsOn = true;
  private post: PostChain | null = null;
  private parts: Part[];
  private groundPaint: GroundJob;
  private gfx: GfxSettings;
  /** set by dispose(); a late prewarm stage then does nothing */
  private disposed = false;
  /** set by abandonPrewarm() when play started without waiting for the prewarm (timeout) */
  private warmAbandoned = false;
  /** Draw calls in the last rendered frame, summed over every pass (for the ?debug=1 HUD). */
  drawCalls = 0;

  constructor(canvas: HTMLCanvasElement, sim: Simulation, gfx: GfxSettings = { ...DEFAULT_GFX }) {
    this.gfx = gfx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(pixelRatioFor(gfx.quality, window.devicePixelRatio));
    this.renderer.info.autoReset = false; // the post chain renders several passes per frame; reset once per frame
    this.scene.add(this.sunlight, this.sunlight.target, this.ambient);
    const sh = this.sunlight.shadow;
    sh.camera.near = 1;
    sh.camera.far = 60;
    sh.bias = -0.0004;
    sh.normalBias = 0.02;
    sh.intensity = 0.85;
    this.ctx = { scene: this.scene, camera: this.camera, renderer: this.renderer, sim, gfx, uTime: { value: 0 }, water: createWaterUniforms(sim.world.maxDepth, sim.world.shape), rng: (salt) => seededRng(sim.seed * 2654435761 + salt) };
    this.ctx.ground = groundUniforms();
    this.groundPaint = startGround(this.renderer, this.ctx.ground, gfx.quality);
    this.rig = new CameraRig(this.camera);
    setOutlinesVisible(this.camera, gfx.style === "stylised");
    this.applyLook();
    this.fish = buildFish(this.ctx);
    this.hatch = new HatchBurst(this.scene);
    this.particles = buildParticles(this.ctx);
    this.water = buildWater(this.ctx);
    this.terrain = buildTerrain(this.ctx);
    this.plants = buildPlants(this.ctx);
    this.scenery = buildScenery(this.ctx);
    this.extras = buildExtras(this.ctx);
    this.above = buildAbove(this.ctx);
    this.shafts = buildShafts(this.ctx);
    this.shadows = buildShadows(this.ctx);
      this.shadows.setEnabled(this.shadowsOn);
    this.parts = this.partList();
    this.markShadows();
    this.resize();
    this.buildPostChain();
    window.addEventListener("resize", this.onResize);
  }

  /** Dev/test hook: world x,z of every lily pad. */
  get padSpots(): Array<[number, number]> {
    return this.plants.padSpots;
  }

  private partList(): Part[] {
    return [this.terrain, this.plants, this.scenery, this.water, this.fish, this.particles, this.extras, this.above, this.shafts, this.shadows];
  }

  /** Tone curve and sun shadow map for the current settings. */
  private applyLook(): void {
    const tone = toneFor(this.gfx.style);
    this.renderer.toneMapping = tone.mapping;
    this.renderer.toneMappingExposure = tone.exposure;
    const on = sunShadows(this.gfx);
    this.renderer.shadowMap.enabled = on;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sunlight.castShadow = on;
    const n = shadowTexels(this.gfx);
    const sh = this.sunlight.shadow;
    if (sh.mapSize.x !== n) {
      sh.mapSize.set(n, n);
      sh.map?.dispose(); // made again at the new size
      sh.map = null;
    }
  }

  /** Everything solid in the lake casts and takes shadows; the world above the water does not. */
  private markShadows(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !(m.material instanceof THREE.MeshStandardMaterial) || this.above.owns(m)) return;
      m.receiveShadow = true;
      m.castShadow = m.name !== "lakebed" && (!m.material.transparent || !!m.material.userData.solid);
    });
  }

  /** Keep the shadow map over what the camera looks at, moved in whole texels so its edges do not crawl. */
  private aimSun(lengthCm: number): void {
    const half = shadowHalfM(lengthCm), cam = this.sunlight.shadow.camera;
    if (cam.right !== half) {
      cam.left = cam.bottom = -half;
      cam.right = cam.top = half;
      cam.updateProjectionMatrix();
    }
    const dir = this.sunDir.copy(this.ctx.water.uWaterSun.value).normalize();
    if (!this.sunlight.castShadow) {
      this.sunlight.position.copy(dir).multiplyScalar(30);
      return;
    }
    const at = this.sunlight.target.position;
    this.camera.getWorldDirection(at);
    at.y = 0;
    at.multiplyScalar(half * 0.55).add(this.rig.position);
    // snap across the light's own axes
    const texel = (2 * half) / shadowTexels(this.gfx);
    this.sunSide.set(dir.y, -dir.x, 0).normalize();
    this.sunUp.crossVectors(dir, this.sunSide);
    const a = at.dot(this.sunSide);
    const b = at.dot(this.sunUp);
    at.addScaledVector(this.sunSide, Math.round(a / texel) * texel - a).addScaledVector(this.sunUp, Math.round(b / texel) * texel - b);
    this.sunlight.position.copy(at).addScaledVector(dir, 30);
    this.sunlight.shadow.camera.up.copy(this.sunUp);
  }

  /** High quality and up render through the post chain; low renders straight to the canvas. */
  private buildPostChain(): void {
    this.post?.dispose();
    this.post = usesPost(this.gfx.quality) ? buildPost(this.ctx) : null;
    this.resize();
  }

  /** Render resolution multiplier (AdaptiveResolution lowers it on slow devices). */
  setPixelRatio(r: number): void {
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  /** Apply new graphics settings live: quality rebuilds density-dependent parts and the post chain, style rebuilds the grade. */
  setGfx(s: GfxSettings): void {
    const qualityChanged = s.quality !== this.gfx.quality;
    const styleChanged = s.style !== this.gfx.style;
    this.gfx = s;
    this.ctx.gfx = s;
    this.applyLook();
    if (qualityChanged) this.renderer.setPixelRatio(pixelRatioFor(s.quality, window.devicePixelRatio));
    if (qualityChanged || styleChanged) this.buildPostChain();
    if (styleChanged && !qualityChanged) {
      this.shadows.dispose();
      this.shadows = buildShadows(this.ctx);
      this.shadows.setEnabled(this.shadowsOn);
      this.shafts.dispose();
      this.shafts = buildShafts(this.ctx);
      this.parts = this.partList();
    }
    setOutlinesVisible(this.camera, s.style === "stylised");
    if (!qualityChanged) return;
    // Quality sets plant, stone/litter and particle density: rebuild them, freeing the old geometry and materials.
    this.terrain.dispose();
    this.plants.dispose();
    this.scenery.dispose();
    this.particles.dispose();
    this.terrain = buildTerrain(this.ctx);
    this.plants = buildPlants(this.ctx);
    this.scenery = buildScenery(this.ctx);
    this.particles = buildParticles(this.ctx);
    this.shafts.dispose();
    this.shafts = buildShafts(this.ctx);
    this.markShadows();
    this.shadows.dispose();
    this.shadows = buildShadows(this.ctx);
      this.shadows.setEnabled(this.shadowsOn);
    this.parts = this.partList();
  }

  /** Debug A/B: toggle the lakebed shadows; returns the new state. Survives quality/style rebuilds. */
  toggleShadows(): boolean {
    this.shadowsOn = !this.shadowsOn;
    this.shadows.setEnabled(this.shadowsOn);
    this.sunlight.shadow.intensity = this.shadowsOn ? 0.85 : 0;
    return this.shadowsOn;
  }

  private onResize = (): void => this.resize();

  /** Release GPU resources and listeners; the canvas can then host a new PikeScene. */
  dispose(): void {
    this.disposed = true;
    window.removeEventListener("resize", this.onResize);
    this.hatch.dispose();
    try {
      for (const p of [...this.parts, this.groundPaint, ...(this.post ? [this.post] : [])]) {
        try {
          p.dispose();
        } catch (e) {
          console.error("dispose failed", e);
        }
      }
    } finally {
      this.sunlight.dispose();
      this.renderer.dispose();
    }
  }

  private resize(): void {
    const c = this.renderer.domElement;
    const w = c.clientWidth || window.innerWidth;
    const h = c.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.resize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = (c.clientWidth || window.innerWidth) / (c.clientHeight || window.innerHeight);
    this.baseFov = this.camera.aspect < 1 ? 75 : 65;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** Project a world position to canvas pixels using the current camera. */
  project(pos: Vec3): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(this.camera);
    const c = this.renderer.domElement;
    const w = c.clientWidth || window.innerWidth;
    const h = c.clientHeight || window.innerHeight;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
  }

  /** Start the egg-cluster hatch effect (2.5 s) at a world position. */
  hatchAt(pos: Vec3, timeS: number): void {
    this.hatch.start(pos, timeS);
  }

  /**
   * Compile every shader the scene can use before the first play frame, hidden actors (heron, otter, frogs, hatch
   * burst) included, then draw one frame so the post passes compile too. Without this, three.js compiles each
   * program on the frame that first draws it: the first play frame stalls for seconds and later first sightings hitch.
   * Uses KHR_parallel_shader_compile where the browser has it (the page stays responsive while drivers compile).
   */
  async prewarm(player: PikeState, timeS: number, env: Environment): Promise<void> {
    const live = (): boolean => warmMayContinue({ disposed: this.disposed, abandoned: this.warmAbandoned });
    this.prepareActors(player);
    const want = warmTargets(this.gfx);
    if (want.post && this.post && live()) await this.compileFor(this.post.sceneTarget);
    if (want.screen && live()) await this.compileFor(null);
    if (live()) this.render(player, timeS, env, 0, { yaw: 0, pitch: 0 });
  }

  /** Play started without waiting for prewarm() (timeout): its remaining stages and the warm frame are skipped. */
  abandonPrewarm(): void {
    this.warmAbandoned = true;
  }

  /** Create the pike meshes (and a hatchling's yolk sac) for the current pikes, as the first frame would. */
  prepareActors(player: PikeState): void {
    this.fish.update(player, this.rig.hidesPlayer);
  }

  /**
   * Compile the canvas (Low) variants in the background so an automatic drop to Low does not stall on compiles.
   * Only where KHR_parallel_shader_compile exists: without it compiling would block the frame it runs in.
   */
  warmOtherQuality(): void {
    if (!this.post || !this.renderer.extensions.has("KHR_parallel_shader_compile")) return;
    this.compileFor(null).catch((e: unknown) => console.warn("background shader compile failed", e));
  }

  /** compileAsync against one render target (it selects the program variant); compile() itself runs synchronously. */
  private compileFor(target: THREE.WebGLRenderTarget | null): Promise<unknown> {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(target);
    try {
      return r.compileAsync(this.scene, this.camera);
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** Draw the current sim state from the player's pike. `look` is extra camera yaw/pitch offset. */
  render(player: PikeState, timeS: number, env: Environment, dt: number, look: { yaw: number; pitch: number }): void {
    this.ctx.uTime.value = timeS;
    this.groundPaint.paint(); // before the first frame only

    // Light follows the time of day; water colour and absorption are driven from env after the camera moves.
    const day = env.light;
    this.sunlight.intensity = 0.2 + 3.1 * day;
    this.sunlight.color.copy(this.ctx.water.uSunColor.value);
    this.ambient.intensity = 0.3 + 1.0 * day;

    this.rig.update(player, look, this.ctx.sim.world, dt);
    // drop what the water's absorption hides (and draw distant fish coarser): the triangle budget
    const cam = this.rig.position;
    const view = cullView(this.camera, cam, env.visibilityM);
    this.fish.update(player, this.rig.hidesPlayer, view);
    this.terrain.update(view);
    this.plants.update(view);
    this.scenery.update(view);
    // tiny fish: bring the near plane and the plant fade in with the camera, so a 1 cm larva is visible in its weed bed
    const near = Math.min(0.05, Math.max(0.003, this.rig.lastDist * 0.15));
    if (Math.abs(this.camera.near - near) > near * 0.1) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    plantFadeScale.value = Math.min(1, Math.max(0.03, player.lengthCm / 22));
    this.hatch.update(timeS);
    this.water.update(env, this.rig.position.y);
    this.aimSun(player.lengthCm);
    this.sunlight.shadow.autoUpdate = this.rig.position.y <= 0; // a leap shows the whole shore: keep the last map
    this.particles.update(timeS, dt, this.rig.position, env);
    this.shafts.update(env, this.rig.position);
    this.extras.update(timeS);
    this.shadows.update(env, view);
    const inAir = this.rig.position.y > 0;
    this.above.update(timeS, dt, this.rig.position.y);
    const far = inAir ? Math.max(420, landOut(this.ctx.sim.world.size / 2) + 60) : 120;
    if (this.camera.far !== far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.info.reset();
    if (this.post) this.post.render(dt, !inAir);
    else this.renderer.render(this.scene, this.camera);
    this.drawCalls = this.renderer.info.render.calls;
  }
}
