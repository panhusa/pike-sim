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
import { DEFAULT_GFX, checkShaders, warmMayContinue, warmTargets, usesPost, type GfxSettings } from "./gfxSettings";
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

/** The parts a quality change replaces while they are being prepared. */
interface Staged {
  ctx: RenderCtx;
  terrain?: ReturnType<typeof buildTerrain>;
  plants?: ReturnType<typeof buildPlants>;
  scenery?: ReturnType<typeof buildScenery>;
  particles?: ReturnType<typeof buildParticles>;
  shafts?: ReturnType<typeof buildShafts>;
  shadows?: ReturnType<typeof buildShadows>;
  post?: PostChain | null;
}
const stagedParts = (n: Staged): Part[] => [n.terrain, n.plants, n.scenery, n.particles, n.shafts, n.shadows, n.post].filter((p): p is NonNullable<typeof p> => !!p);
/** A change of quality waits this long for the shaders at most. */
const CHANGE_TIMEOUT_MS = 20000;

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
  /** canvas size in CSS pixels, kept: asking the page makes it lay itself out */
  private width = 1;
  private height = 1;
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
  /** asked for by setPixelRatio(), applied by render() */
  private nextRatio: number | null = null;
  /** what the next quality change takes out of the scene */
  private replaceable: Set<THREE.Object3D>;
  /** counts settings changes: a later one overtakes a changeGfx() still preparing */
  private change = 0;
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

  constructor(canvas: HTMLCanvasElement, sim: Simulation, gfx: GfxSettings = { ...DEFAULT_GFX }, pixelRatio = pixelRatioFor(gfx.quality, window.devicePixelRatio)) {
    this.gfx = gfx;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.debug.checkShaderErrors = checkShaders(location.search, import.meta.env.DEV);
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
    const first = this.scene.children.length;
    this.terrain = buildTerrain(this.ctx);
    this.plants = buildPlants(this.ctx);
    this.scenery = buildScenery(this.ctx);
    this.replaceable = new Set(this.scene.children.slice(first));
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
  private markShadows(scene = this.scene): void {
    scene.traverse((o) => {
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

  /**
   * Render resolution multiplier (AdaptiveResolution lowers it on slow devices), from the next frame on: resizing wipes
   * the canvas, and done after drawing it showed as a black flash.
   */
  setPixelRatio(r: number): void {
    this.nextRatio = r;
  }

  /**
   * Apply new graphics settings at once: quality rebuilds density-dependent parts and the post chain, style rebuilds the
   * grade. A quality this scene never drew before stalls while its shaders compile; changeGfx() does not.
   */
  setGfx(s: GfxSettings): void {
    this.change++;
    if (s.quality === this.gfx.quality) return this.setStyle(s);
    const next = this.staged(s);
    for (const build of this.builders(next)) build();
    this.swapIn(next);
  }

  /**
   * The same without a stall: the new parts are built one per frame beside the old ones and their shaders compile in the
   * background, then everything changes in one frame. Resolves true once drawn with `s`, false when a later change or
   * dispose() came first.
   */
  async changeGfx(s: GfxSettings): Promise<boolean> {
    if (s.quality === this.gfx.quality) {
      this.setGfx(s);
      return true;
    }
    const token = ++this.change;
    const live = (): boolean => token === this.change && !this.disposed;
    const next = this.staged(s);
    try {
      for (const build of this.builders(next)) {
        await new Promise((r) => setTimeout(r, 30)); // a drawn frame between two parts
        if (!live()) break;
        build();
      }
      if (live()) await this.compileStaged(next, live);
    } catch (e) {
      if (live()) console.warn("preparing the new graphics quality failed", e); // still swapped in: three.js compiles on first use
    }
    if (!live() || !next.shadows) {
      for (const p of stagedParts(next)) p.dispose();
      return false;
    }
    this.swapIn(next);
    return true;
  }

  private setStyle(s: GfxSettings): void {
    const styleChanged = s.style !== this.gfx.style;
    this.gfx = s;
    this.ctx.gfx = s;
    this.applyLook();
    setOutlinesVisible(this.camera, s.style === "stylised");
    if (!styleChanged) return;
    this.buildPostChain();
    this.shadows.dispose();
    this.shadows = buildShadows(this.ctx);
    this.shadows.setEnabled(this.shadowsOn);
    this.shafts.dispose();
    this.shafts = buildShafts(this.ctx);
    this.parts = this.partList();
  }

  /** What a quality change replaces, in a scene of its own until swapIn(). */
  private staged(s: GfxSettings): Staged {
    return { ctx: { ...this.ctx, gfx: s, scene: new THREE.Scene() } };
  }

  /** Quality sets plant, stone, litter and particle density. One step per part; the shadows come last. */
  private builders(n: Staged): Array<() => void> {
    const { ctx } = n;
    return [
      () => (n.terrain = buildTerrain(ctx)),
      () => (n.plants = buildPlants(ctx)),
      () => (n.scenery = buildScenery(ctx)),
      () => {
        n.particles = buildParticles(ctx);
        n.shafts = buildShafts(ctx);
        n.post = usesPost(ctx.gfx.quality) ? buildPost(ctx) : null;
        n.shadows = buildShadows(ctx);
      },
    ];
  }

  /**
   * Compile what the scene will draw after the swap: other shadows and another target make other programs. One material
   * at a time with drawn frames between: some drivers draw nothing while they compile, and all at once took them seconds.
   */
  private async compileStaged(n: Staged, live: () => boolean): Promise<void> {
    const { gfx, scene } = n.ctx;
    this.markShadows(scene);
    const one = new Map<THREE.Material, THREE.Mesh>();
    for (const from of [scene, this.scene])
      from.traverse((o) => {
        if (this.replaceable.has(o)) return; // on its way out
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (m && !Array.isArray(m) && !one.has(m)) one.set(m, o as THREE.Mesh);
      });
    const map = this.renderer.shadowMap, target = n.post?.sceneTarget ?? null, until = performance.now() + CHANGE_TIMEOUT_MS;
    for (const o of one.values()) {
      const had = map.enabled, cast = this.sunlight.castShadow;
      let ready: Promise<unknown>;
      try {
        map.enabled = this.sunlight.castShadow = sunShadows(gfx);
        ready = this.compileFor(target, o); // reads the switches at once; only waiting for the driver is left
      } finally {
        map.enabled = had;
        this.sunlight.castShadow = cast;
      }
      await Promise.race([ready, new Promise((r) => setTimeout(r, 2000))]);
      // some drivers leave the real work for the first use: let that be now, one program at a time
      const made = this.renderer.properties.get(o.material) as { programs?: Map<string, { getUniforms(): unknown }> };
      for (const program of made.programs?.values() ?? []) program.getUniforms();
      await new Promise((r) => setTimeout(r, 20));
      if (!live() || performance.now() > until) return;
    }
  }

  /** Put the new parts in the scene, in place of the old ones. */
  private swapIn(n: Staged): void {
    const styleChanged = n.ctx.gfx.style !== this.gfx.style;
    this.gfx = this.ctx.gfx = n.ctx.gfx;
    this.applyLook();
    this.renderer.setPixelRatio(pixelRatioFor(this.gfx.quality, window.devicePixelRatio));
    this.nextRatio = null;
    // moved first, disposed after: a shader both use is then never thrown away and compiled again
    const staging = n.ctx.scene;
    n.ctx.scene = this.scene; // where the parts remove themselves from
    this.replaceable = new Set(staging.children);
    if (staging.children.length) this.scene.add(...staging.children);
    const old: Part[] = [this.terrain, this.plants, this.scenery, this.particles, this.shafts, this.shadows, ...(this.post ? [this.post] : [])];
    this.terrain = n.terrain!;
    this.plants = n.plants!;
    this.scenery = n.scenery!;
    this.particles = n.particles!;
    this.shafts = n.shafts!;
    this.shadows = n.shadows!;
    this.shadows.setEnabled(this.shadowsOn);
    this.post = n.post ?? null;
    // the old parts leave the scene now; what they held is freed
    for (const p of old) p.dispose();
    this.markShadows();
    if (styleChanged) setOutlinesVisible(this.camera, this.gfx.style === "stylised");
    this.parts = this.partList();
    this.resize();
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
    const w = (this.width = c.clientWidth || window.innerWidth);
    const h = (this.height = c.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.post?.resize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.baseFov = this.camera.aspect < 1 ? 75 : 65;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** Project a world position to canvas pixels using the current camera. */
  project(pos: Vec3): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(this.camera);
    const { width: w, height: h } = this;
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
    if (!live()) return;
    this.render(player, timeS, env, 0, { yaw: 0, pitch: 0 });
    // reading one pixel back waits until it is really drawn: here, not in the first second of play
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Play started without waiting for prewarm() (timeout): its remaining stages and the warm frame are skipped. */
  abandonPrewarm(): void {
    this.warmAbandoned = true;
  }

  /** Create the pike meshes (and a hatchling's yolk sac) for the current pikes, as the first frame would. */
  prepareActors(player: PikeState): void {
    this.fish.update(player, this.rig.hidesPlayer);
  }

  /** compileAsync against one render target (it selects the program variant); compile() itself runs synchronously. */
  private compileFor(target: THREE.WebGLRenderTarget | null, scene: THREE.Object3D = this.scene): Promise<unknown> {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(target);
    try {
      return r.compileAsync(scene, this.camera, this.scene);
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** Draw the current sim state from the player's pike. `look` is extra camera yaw/pitch offset. */
  render(player: PikeState, timeS: number, env: Environment, dt: number, look: { yaw: number; pitch: number }): void {
    if (this.nextRatio !== null) {
      this.renderer.setPixelRatio(this.nextRatio);
      this.nextRatio = null;
      this.resize();
    }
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
