/** What a fish looks like in its first weeks, and how it grows into its species' shape. */
import * as THREE from "three";
import { yolkFrac } from "../sim/nursery";
import { posedGeometry, type PoseBuffers } from "./fishGeometry";
import { ANATOMY, buildFishModel, profile, type Anatomy, type FishDetail } from "./fishModel";
import type { FishSpecies } from "./shaders/fishSkin.glsl";

/** Up to the first length (cm) it is a hatchling through and through; at the second it has its species' shape and colours. */
export const YOUNG_CM = [2, 4.5] as const;

/** 1 for a hatchling .. 0 for a fish with its adult looks. Mirrored by `young` in fishSkin.glsl.ts. */
export function youngness(lengthCm: number): number {
  const t = Math.min(1, Math.max(0, (lengthCm - YOUNG_CM[0]) / (YOUNG_CM[1] - YOUNG_CM[0])));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * The hatchling's build: blunt-headed, large-eyed and slim, with one low fold of skin along the back and belly in place
 * of fins. It has every part the adult has, so that the two models match point for point.
 */
export function youngAnatomy(a: Anatomy): Anatomy {
  const end = a.body[a.body.length - 1]![0];
  const mix = (x: number, y: number, k: number): number => x + (y - x) * k;
  const head = [1, 2, 3].map((k) => profile(a.body, k as 1 | 2 | 3, a.gillT) * 0.82);
  const body = a.body.map(([t, up, down, wide]) => {
    if (t >= a.gillT) return [t, up * 0.72, down * 0.72, wide * 0.72];
    const blunt = Math.sqrt(Math.min(1, t / 0.08));
    return [t, ...[up, down, wide].map((h, i) => Math.max(0.005, mix(h * 0.8, head[i]! * blunt, 0.7)))];
  }) as Anatomy["body"];
  const fold = (h: number) => (u: number): number => h * Math.min(1, 0.2 + u * 5);
  const from = Math.max(a.gillT + 0.12, 0.42), split = from + (end - from) * 0.45;
  const eyeT = a.eye.t * 0.85;
  return {
    ...a,
    body,
    eye: { t: eyeT, yFrac: 0.3, r: Math.max(a.eye.r * 1.2, Math.min(a.eye.r * 2.2, 0.026, profile(body, 1, eyeT) * 0.85)) },
    dorsal1: { t0: from, t1: a.dorsal2 ? split : end - 0.004, h: fold(0.026), sweep: 0.004 },
    ...(a.dorsal2 ? { dorsal2: { t0: split, t1: end - 0.004, h: () => 0.026, sweep: 0.004 } } : {}),
    anal: { t0: Math.max(from, 0.55), t1: end - 0.004, h: fold(0.024), sweep: 0.004 },
    caudal: { len: a.caudal.len * 0.75, span: Math.min(a.caudal.span, 0.046), fork: 0 },
    pectoral: { t: a.pectoral.t, len: a.pectoral.len * 0.65 },
    pelvic: { t: a.pelvic.t, len: 0.004 },
    ...(a.barbels ? { barbels: a.barbels.map((b) => ({ ...b, len: b.len * 0.3 })) } : {}),
  };
}

const SHAPE = ["position", "normal", "aRoot"] as const;

/** The aPart of the yolk sac in a growing model. */
export const SAC = 4;
/** Where a full sac lies and how large it is (half its size each way), in body lengths. */
const SAC_AT = [0.2, -0.045, 0] as const, SAC_HALF = [0.16, 0.07, 0.06] as const;

/** The model with a yolk sac in front of everything else, shrunk to a point: drawn first, it is seen through the glassy body. */
function withSac(model: THREE.BufferGeometry, ball: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = ball.getAttribute("position").count, g = new THREE.BufferGeometry();
  const own: Record<string, number[]> = { position: [...SAC_AT], aPart: [SAC], aUV: [0.3, 0.3], aFin: [-1], aRoot: [0, 0, 0], aJaw: [1, 0, 0.3] };
  for (const [name, a] of Object.entries(model.attributes)) {
    const out = new Float32Array(n * a.itemSize + a.array.length);
    if (name === "normal") out.set(ball.getAttribute("normal").array);
    else for (let i = 0; i < n; i++) out.set(own[name] ?? [], i * a.itemSize);
    out.set(a.array, n * a.itemSize);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex([...ball.index!.array, ...Array.from(model.index!.array, (i) => i + n)]);
  return g;
}

/** The model of one fish that is drawn on its own: it hatches with a yolk sac and changes shape as it grows. */
export class GrowingModel {
  readonly geometry: THREE.InstancedBufferGeometry;
  private readonly ball = new THREE.SphereGeometry(1, 14, 10);
  private readonly adult: THREE.BufferGeometry;
  /** the hatchling's shape; made only when it is needed */
  private young: THREE.BufferGeometry | null = null;
  private k = 0;
  private yolk = 0;

  constructor(private species: FishSpecies, private detail: FishDetail, poses: PoseBuffers, adult = buildFishModel(species, detail)) {
    this.adult = withSac(adult, this.ball);
    this.geometry = posedGeometry(this.adult, poses);
  }

  /** Take the shape of a fish this long. Cheap to call every frame: it only works when the shape has changed enough to see. */
  grow(lengthCm: number): void {
    const k = youngness(lengthCm), yolk = yolkFrac(lengthCm);
    const still = (now: number, was: number): boolean => now === was || (now > 0 && now < 1 && Math.abs(now - was) < 0.015);
    if (still(k, this.k) && still(yolk, this.yolk)) return;
    this.k = k;
    this.yolk = yolk;
    if (!this.young) {
      this.young = withSac(buildFishModel(this.species, this.detail, youngAnatomy(ANATOMY[this.species])), this.ball);
      for (const name of SHAPE) this.geometry.setAttribute(name, (this.adult.getAttribute(name) as THREE.BufferAttribute).clone().setUsage(THREE.DynamicDrawUsage));
    }
    for (const name of SHAPE) {
      const a = this.adult.getAttribute(name).array, b = this.young.getAttribute(name).array, out = this.geometry.getAttribute(name) as THREE.BufferAttribute;
      for (let i = 0; i < a.length; i++) out.array[i] = a[i]! + (b[i]! - a[i]!) * k;
      out.needsUpdate = true;
    }
    const unit = this.ball.getAttribute("position"), p = this.geometry.getAttribute("position"), full = yolk > 0 ? 0.4 + 0.6 * yolk : 0;
    for (let i = 0; i < unit.count; i++) p.setXYZ(i, SAC_AT[0] + unit.getX(i) * SAC_HALF[0] * full, SAC_AT[1] + unit.getY(i) * SAC_HALF[1] * full, SAC_AT[2] + unit.getZ(i) * SAC_HALF[2] * full);
  }

  dispose(): void {
    this.geometry.dispose();
    this.adult.dispose();
    this.young?.dispose();
    this.ball.dispose();
  }
}
