/**
 * Tiling textures of the lakebed, rock and bark (shaders/ground.glsl.ts), painted once on the GPU when a scene starts:
 * sharp up close, properly filtered far off, and far cheaper than working the same detail out for every pixel.
 */
import * as THREE from "three";
import type { GfxQuality } from "./gfxSettings";
import { GROUND, groundColorFragment, groundRawFragment, groundReliefFragment, groundVertex } from "./shaders/ground.glsl";

export { GROUND };
/** Metres one tile covers, and metres between its lowest and highest point, by layer. */
export const GROUND_TILE_M = [2.0, 1.7, 2.6, 1.5, 0.9, 0.7];
const GROUND_RELIEF_M = [0.05, 0.085, 0.06, 0.05, 0.05, 0.03];
const LAYERS = GROUND_TILE_M.length;

export interface GroundUniforms {
  uGroundColor: { value: THREE.Texture };
  uGroundRelief: { value: THREE.Texture };
}

const flat = (rgba: [number, number, number, number]): THREE.DataArrayTexture => {
  const t = new THREE.DataArrayTexture(new Uint8Array(Array.from({ length: LAYERS }, () => rgba).flat()), 1, 1, LAYERS);
  t.needsUpdate = true;
  return t;
};
/** Plain stand-ins (mid grey, flat) until the ground is painted. */
export const groundUniforms = (): GroundUniforms => ({ uGroundColor: { value: flat([140, 130, 110, 128]) }, uGroundRelief: { value: flat([128, 128, 255, 255]) } });

const texels = (q: GfxQuality): number => (q === "low" ? 512 : 1024);

/** Random numbers for the shaders: the same every time, so every lake has the same kinds of ground. */
function dice(): THREE.DataTexture {
  const n = 256, data = new Uint8Array(n * n * 4);
  let s = 0x2f6e2b1;
  for (let i = 0; i < data.length; i++) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i] = (t ^ (t >>> 14)) & 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.needsUpdate = true;
  return t;
}

export interface GroundJob {
  /** Paints the textures into the uniforms; the first call does the work, and waits for any shader still compiling. */
  paint(): void;
  dispose(): void;
}

/** Hands the ground's shaders to the driver, which compiles them while the rest of the scene is built. paint() uses them. */
export function startGround(r: THREE.WebGLRenderer, u: GroundUniforms, q: GfxQuality): GroundJob {
  const n = texels(q);
  const make = (): THREE.WebGLArrayRenderTarget =>
    new THREE.WebGLArrayRenderTarget(n, n, LAYERS, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: Math.min(q === "low" ? 4 : 8, r.capabilities.getMaxAnisotropy()) });
  const raw = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const uniforms = { tDice: { value: dice() }, uOne: { value: 1 }, tRaw: { value: raw.texture }, uTexel: { value: 1 / n }, uSteep: { value: 0 } };
  const mat = (fragmentShader: string): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms, vertexShader: groundVertex, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
  const surfaces = GROUND_TILE_M.map((_, layer) => mat(groundRawFragment(layer)));
  const [colors, reliefs] = [mat(groundColorFragment), mat(groundReliefFragment)];
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(new THREE.PlaneGeometry(2, 2), [...surfaces, colors, reliefs]);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const cam = new THREE.Camera();
  /** Runs `f` drawing into other targets than the screen, and puts everything back. */
  const aside = (f: () => void): void => {
    const was = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(raw); // a program is made for the kind of target it draws to
    f();
    r.setRenderTarget(was);
    r.shadowMap.autoUpdate = shadows;
  };
  const tidy = (): void => {
    quad.geometry.dispose();
    for (const m of [...surfaces, colors, reliefs]) m.dispose();
    uniforms.tDice.value.dispose();
    raw.dispose();
  };
  aside(() => r.compile(scene, cam));
  let waiting = true;
  let painted: THREE.WebGLArrayRenderTarget[] = [];
  return {
    paint() {
      if (!waiting) return;
      waiting = false;
      const color = make(), relief = make();
      aside(() => {
        for (let layer = 0; layer < LAYERS; layer++) {
          uniforms.uSteep.value = GROUND_RELIEF_M[layer]! / GROUND_TILE_M[layer]!;
          for (const [m, target, at] of [[surfaces[layer]!, raw, 0], [colors, color, layer], [reliefs, relief, layer]] as const) {
            quad.material = m;
            r.setRenderTarget(target, at);
            r.render(scene, cam);
          }
        }
      });
      tidy();
      u.uGroundColor.value.dispose();
      u.uGroundRelief.value.dispose();
      u.uGroundColor.value = color.texture;
      u.uGroundRelief.value = relief.texture;
      painted = [color, relief];
    },
    dispose() {
      if (waiting) tidy();
      waiting = false;
      for (const t of painted) t.dispose();
      painted = [];
    },
  };
}

// --- where each kind of ground lies ---
const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const s = (t: number): number => t * t * (3 - 2 * t);
  const fx = s(x - ix), fy = s(y - iy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x: number, y: number): number => 0.6 * noise(x, y) + 0.4 * noise(x * 2.1 + 17, y * 2.1 + 9);
const step = (lo: number, hi: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

const AS_IN_THE_LAKE = { gravel: 0, silt: 0, algae: 0 };

/** How much of each kind of ground lies at a spot (0..1; sand is what is left), and a slow drift of tone. `more`: what this water has more of. */
export function groundMix(x: number, z: number, depthM: number, slope: number, more = AS_IN_THE_LAKE): { gravel: number; silt: number; algae: number; tone: number } {
  const g = fbm(x * 0.16 + 21, z * 0.16 + 5), s = fbm(x * 0.12 + 3, z * 0.12 + 40), a = fbm(x * 0.27 + 47, z * 0.27 + 11);
  return {
    gravel: step(0.46, 0.64, g + slope * 0.45 - step(4, 9, depthM) * 0.12 + more.gravel),
    silt: step(0.4, 0.62, s * 0.75 + step(1.5, 8, depthM) * 0.42 - slope * 0.5 + more.silt),
    algae: step(0.48, 0.66, a + more.algae) * (1 - step(3.5, 7.5, depthM)),
    tone: fbm(x * 0.09 + 70, z * 0.09 + 80),
  };
}
