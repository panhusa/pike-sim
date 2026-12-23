/**
 * Crayfish and crab (crawler prey, and the player who picks one): jointed, vertex-coloured models of unit length along
 * +X that walk on the lakebed at y = 0. Every part is a lofted tube or shell; `aLimb` (phase, weight, kind) lets the
 * vertex shader swing the legs, lift and work the claws, curl the tail and sweep the feelers (see applyShell).
 */
import * as THREE from "three";
import { clamp } from "../sim/math";
import type { PreyKind } from "../sim/params";
import { goesSideways, STAND } from "../sim/crawlerLife";
import { aboveBed } from "./bedGrid";
import { isCrawler } from "../sim/euroSpecies";
import { CrawlerPoser } from "./crawlerPose";
import type { RenderCtx } from "./ctx";
import { fishLod, type FishView } from "./fish";
import { applyCaustics, applyWater } from "./water";

interface Look {
  shell: string;
  /** darker saddle along the back and on the joints */
  dark: string;
  /** pale underside and leg joints */
  under: string;
  claw: string;
  /** underside and tips of the claws */
  clawTip: string;
  /** a pale patch on the hinge of the claw (the signal crayfish's "signal") */
  signal?: string;
  crab: boolean;
  clawSize: number;
}

export const LOOKS: Record<string, Look> = {
  nobleCrayfish: { shell: "#4c3a20", dark: "#241a0e", under: "#8a6a3c", claw: "#58401f", clawTip: "#a8402a", crab: false, clawSize: 1 },
  signalCrayfish: { shell: "#6a4426", dark: "#33200f", under: "#a4683a", claw: "#7c4a26", clawTip: "#c64a26", signal: "#cfe6dc", crab: false, clawSize: 1.28 },
  mittenCrab: { shell: "#64512c", dark: "#2f2712", under: "#a68f5a", claw: "#7a6638", clawTip: "#c9ba8c", crab: true, clawSize: 1 },
};

/** What a vertex belongs to, for the shader's movement. A tail vertex's weight is its distance along the tail; a sideLeg steps sideways. */
export const LIMB = { body: 0, leg: 1, claw: 2, feeler: 3, tail: 4, sideLeg: 5 } as const;
/** Where the tail joins the body: x, and the height of its middle line. */
const TAIL_ROOT = { x: -0.045, y: 0.062, length: 0.46 };
/** How far round (rad) a fully curled tail bends. */
const TAIL_CURL = 3.2;
/** Surface kinds for the shader: shell, glossy eye, the crab's fur. */
const SURFACE = { shell: 0, eye: 1, fur: 2 } as const;

export type CrawlerDetail = "hero" | "near" | "far";
const RES: Record<CrawlerDetail, { along: number; around: number; tube: number; ball: number }> = {
  hero: { along: 3, around: 20, tube: 8, ball: 12 },
  near: { along: 1, around: 10, tube: 4, ball: 6 },
  far: { along: 1, around: 6, tube: 3, ball: 4 },
};

type V3 = [number, number, number];
interface Paint {
  color: THREE.Color;
  /** colour at the far end of the part (tips) */
  tip?: THREE.Color;
  limb?: number;
  phase?: number;
  /** movement weight at the start and end of the part */
  w0?: number;
  w1?: number;
  surface?: number;
  /** claws: the shoulder they turn about */
  hinge?: V3;
}

/** Collects grids of vertices into one geometry. */
class Mesher {
  pos: number[] = [];
  col: number[] = [];
  limb: number[] = [];
  surf: number[] = [];
  hinge: number[] = [];
  idx: number[] = [];

  grid(rows: number, cols: number, wrap: boolean, at: (u: number, v: number) => V3, p: Paint): void {
    const o = this.pos.length / 3;
    const nc = wrap ? cols : cols + 1;
    const c = new THREE.Color();
    for (let r = 0; r <= rows; r++) {
      const u = r / rows;
      for (let k = 0; k < nc; k++) {
        const q = at(u, k / cols);
        this.pos.push(...q);
        c.copy(p.color);
        if (p.tip) c.lerp(p.tip, u);
        this.col.push(c.r, c.g, c.b);
        this.limb.push(p.phase ?? 0, p.limb === LIMB.tail ? Math.max(0, TAIL_ROOT.x - q[0]) : (p.w0 ?? 0) + ((p.w1 ?? 0) - (p.w0 ?? 0)) * u, p.limb ?? LIMB.body);
        this.hinge.push(...(p.hinge ?? [0, 0, 0]));
        this.surf.push(p.surface ?? SURFACE.shell);
      }
    }
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < cols; k++) {
        const k1 = wrap ? (k + 1) % cols : k + 1;
        const a = o + r * nc + k, b = o + r * nc + k1, d = o + (r + 1) * nc + k, e = o + (r + 1) * nc + k1;
        this.idx.push(a, b, d, b, e, d);
      }
  }

  /** A tube through points with a radius at each; closed to a point at both ends when the radii say so. `flat` squashes it vertically. */
  tube(pts: V3[], radii: number[], sides: number, sub: number, p: Paint, flat = 1): void {
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, "centripetal");
    const rows = (pts.length - 1) * sub;
    const c = new THREE.Vector3(), t = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
    this.grid(
      rows,
      sides,
      true,
      (u, v) => {
        // getPoint (not getPointAt) keeps u aligned with the control points, so the radii land on their joints
        curve.getPoint(u, c);
        curve.getTangent(u, t);
        side.crossVectors(t, Math.abs(t.y) > 0.9 ? X : Y).normalize();
        up.crossVectors(side, t);
        const f = u * (radii.length - 1);
        const i = Math.min(radii.length - 2, Math.floor(f));
        const r = radii[i]! + (radii[i + 1]! - radii[i]!) * (f - i);
        const a = v * Math.PI * 2;
        const s = Math.cos(a) * r, h = Math.sin(a) * r * flat;
        return [c.x + side.x * s + up.x * h, c.y + side.y * s + up.y * h, c.z + side.z * s + up.z * h];
      },
      p,
    );
  }

  /** A jointed leg: straight segments that swell in the middle and pinch at each joint. `r` is the radius of each segment. */
  leg(pts: V3[], r: number[], sides: number, detail: CrawlerDetail, p: Paint, flat = 1): void {
    if (detail === "far") return this.tube(pts, [...r, 0.0015], sides, 1, p, flat);
    const n = pts.length - 1;
    const w = (u: number): number => (p.w0 ?? 0) + ((p.w1 ?? 0) - (p.w0 ?? 0)) * u;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      const mid = (k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      const last = i === n - 1;
      const R = r[i]!;
      const col = p.tip ? p.color.clone().lerp(p.tip, i / n) : p.color;
      const tip = p.tip ? p.color.clone().lerp(p.tip, (i + 1) / n) : undefined;
      this.tube([mid(-0.04), mid(0.3), mid(0.75), mid(last ? 1 : 1.02)], [R * 0.72, R, R * 0.92, last ? 0.0012 : R * 0.6], sides, detail === "hero" ? 3 : 1, { ...p, color: col, tip, w0: w(i / n), w1: w((i + 1) / n) }, flat);
    }
  }

  ball(at: V3, r: V3, seg: number, p: Paint, yaw = 0): void {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    this.grid(
      Math.max(3, Math.round(seg * 0.75)),
      seg,
      true,
      (u, v) => {
        const th = u * Math.PI, ph = -v * Math.PI * 2;
        const x = -Math.cos(th) * r[0], y = Math.sin(th) * Math.sin(ph) * r[1], z = Math.sin(th) * Math.cos(ph) * r[2];
        return [at[0] + x * cy - z * sy, at[1] + y, at[2] + x * sy + z * cy];
      },
      p,
    );
  }

  /** A shell lofted along X: rows of [x, half width, height above the axis, axis y]; the belly is flatter than the back. */
  shell(keys: [number, number, number, number][], around: number, sub: number, p: Paint, belly = 0.4): void {
    const rows = (keys.length - 1) * sub;
    this.grid(
      rows,
      around,
      true,
      (u, v) => {
        const f = u * (keys.length - 1);
        const i = Math.min(keys.length - 2, Math.floor(f));
        const m = f - i, a = keys[i]!, b = keys[i + 1]!;
        const at = (n: 0 | 1 | 2 | 3): number => a[n] + (b[n] - a[n]) * m;
        const ang = -v * Math.PI * 2;
        const s = Math.sin(ang);
        return [at(0), at(3) + s * at(2) * (s < 0 ? belly : 1), Math.cos(ang) * at(1)];
      },
      p,
    );
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aLimb", new THREE.Float32BufferAttribute(this.limb, 3));
    g.setAttribute("aSurf", new THREE.Float32BufferAttribute(this.surf, 1));
    g.setAttribute("aHinge", new THREE.Float32BufferAttribute(this.hinge, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/** Alternating legs, as arthropods walk: neighbours and opposite sides are half a step apart. */
const legPhase = (i: number, side: number): number => ((i + (side > 0 ? 0 : 1)) % 2) * Math.PI + i * 0.35;

function crayfish(look: Look, detail: CrawlerDetail): THREE.BufferGeometry {
  const m = new Mesher();
  const q = RES[detail];
  const shell = new THREE.Color(look.shell), dark = new THREE.Color(look.dark), under = new THREE.Color(look.under), claw = new THREE.Color(look.claw), tip = new THREE.Color(look.clawTip);
  // carapace: a pointed rostrum, the head, the groove across the neck, the thorax
  m.shell(
    [[0.44, 0.002, 0.002, 0.1], [0.4, 0.014, 0.012, 0.098], [0.35, 0.036, 0.034, 0.088], [0.27, 0.064, 0.062, 0.078], [0.19, 0.08, 0.076, 0.075], [0.165, 0.078, 0.071, 0.075], [0.14, 0.086, 0.081, 0.075], [0.04, 0.094, 0.086, 0.074], [-0.03, 0.086, 0.079, 0.072], [-0.055, 0.07, 0.064, 0.07], [-0.06, 0.004, 0.004, 0.07]],
    q.around, detail === "hero" ? 3 : 1, { color: shell, tip: dark },
  );
  // abdomen: six plates, each lapping over the one behind it
  for (let i = 0; i < 6; i++) {
    const x = -0.045 - i * 0.058, w = 0.078 - i * 0.005, h = 0.062 - i * 0.0055, y = 0.066 - i * 0.004;
    m.shell(
      [[x, w * 0.86, h * 0.86, y], [x - 0.02, w, h, y], [x - 0.052, w * 1.03, h * 1.04, y], [x - 0.064, w * 0.97, h * 0.96, y], [x - 0.066, w * 0.7, h * 0.7, y]],
      q.around, 1, { color: i % 2 ? shell : shell.clone().lerp(dark, 0.25), tip: dark, limb: LIMB.tail }, 0.55,
    );
  }
  // tail fan: the telson and two paddles a side
  m.ball([-0.445, 0.043, 0], [0.062, 0.008, 0.03], q.ball, { color: shell, tip: under, limb: LIMB.tail });
  for (const s of [1, -1]) {
    m.ball([-0.435, 0.041, s * 0.047], [0.06, 0.007, 0.029], q.ball, { color: shell, tip: under, limb: LIMB.tail }, -s * 0.38);
    m.ball([-0.42, 0.038, s * 0.082], [0.057, 0.006, 0.027], q.ball, { color: shell, tip: under, limb: LIMB.tail }, -s * 0.72);
  }
  for (const s of [1, -1]) {
    // four pairs of walking legs: up and out to the knee, then down to a point
    for (let i = 0; i < 4; i++) {
      const x = 0.19 - i * 0.062, dx = 0.09 - i * 0.055, reach = 0.98 + (i === 1 || i === 2 ? 0.1 : 0);
      m.leg(
        [[x, 0.045, s * 0.055], [x + dx * 0.42, 0.098, s * 0.142 * reach], [x + dx * 0.62, 0.092, s * 0.172 * reach], [x + dx, 0.03, s * 0.232 * reach], [x + dx * 1.12, 0.0, s * 0.256 * reach]],
        [0.0135, 0.0115, 0.01, 0.006], q.tube, detail, { color: shell, tip: under, limb: LIMB.leg, phase: legPhase(i, s), w0: 0, w1: 1 },
      );
    }
    // the big claws: arm, wrist, palm, a fixed finger and a moving thumb with a gap between
    const k = look.clawSize;
    const at = (x: number, y: number, z: number): V3 => [0.4 + (x - 0.4) * k, 0.07 + (y - 0.07) * k, s * (0.165 + (z - 0.165) * k)];
    const c: Paint = { color: claw, limb: LIMB.claw, phase: s > 0 ? 0 : 1.7, hinge: [0.25, 0.06, s * 0.06] };
    m.tube([[0.25, 0.06, s * 0.06], [0.31, 0.074, s * 0.12], at(0.375, 0.08, 0.158), at(0.42, 0.078, 0.166)], [0.014, 0.02, 0.026 * k, 0.018 * k], q.tube, detail === "hero" ? 4 : 1, { ...c, color: shell, tip: claw, w0: 0, w1: 0.4 });
    m.tube([at(0.405, 0.076, 0.166), at(0.44, 0.077, 0.172), at(0.51, 0.077, 0.186), at(0.575, 0.077, 0.192), at(0.6, 0.077, 0.196)], [0.012 * k, 0.04 * k, 0.054 * k, 0.047 * k, 0.026 * k], q.tube + 2, detail === "hero" ? 4 : 1, { ...c, w0: 0.4, w1: 0.8 }, 0.56);
    m.tube([at(0.57, 0.077, 0.215), at(0.64, 0.077, 0.226), at(0.7, 0.075, 0.21), at(0.735, 0.073, 0.186)], [0.026 * k, 0.021 * k, 0.013 * k, 0.002], q.tube, detail === "hero" ? 4 : 1, { ...c, tip, w0: 0.8, w1: 1.1 }, 0.75);
    m.tube([at(0.565, 0.079, 0.168), at(0.63, 0.079, 0.154), at(0.69, 0.077, 0.158), at(0.728, 0.075, 0.176)], [0.022 * k, 0.018 * k, 0.011 * k, 0.002], q.tube, detail === "hero" ? 4 : 1, { ...c, tip, phase: (c.phase ?? 0) + 40, w0: 0.8, w1: 1.1 }, 0.75);
    if (look.signal) m.ball(at(0.566, 0.1, 0.192), [0.022 * k, 0.008 * k, 0.02 * k], q.ball, { ...c, color: new THREE.Color(look.signal), w0: 0.8, w1: 0.8 });
    // eyes on short stalks, long feelers, and a pair of short ones
    m.ball([0.352, 0.128, s * 0.034], [0.0125, 0.0125, 0.0125], q.ball, { color: new THREE.Color("#0b0a08"), surface: SURFACE.eye });
    if (detail !== "far") {
      m.tube([[0.37, 0.088, s * 0.03], [0.46, 0.12, s * 0.07], [0.62, 0.17, s * 0.16], [0.78, 0.18, s * 0.29], [0.9, 0.15, s * 0.42]], [0.008, 0.0045, 0.003, 0.002, 0.0008], detail === "hero" ? 5 : 3, detail === "hero" ? 5 : 2, { color: shell, tip: tip.clone().lerp(shell, 0.4), limb: LIMB.feeler, phase: s > 0 ? 0 : 2.1, w0: 0, w1: 1 });
      m.tube([[0.4, 0.1, s * 0.012], [0.46, 0.125, s * 0.02], [0.52, 0.13, s * 0.036]], [0.004, 0.0025, 0.0008], 3, 2, { color: shell, limb: LIMB.feeler, phase: s > 0 ? 1 : 3.4, w0: 0, w1: 0.4 });
    }
  }
  return m.build();
}

function crab(look: Look, detail: CrawlerDetail): THREE.BufferGeometry {
  const m = new Mesher();
  const q = RES[detail];
  const shell = new THREE.Color(look.shell), dark = new THREE.Color(look.dark), under = new THREE.Color(look.under), claw = new THREE.Color(look.claw), tip = new THREE.Color(look.clawTip);
  // carapace: a rounded square with teeth along the front, domed above and flat below
  const seg = detail === "hero" ? 56 : detail === "near" ? 20 : 12;
  const rim = (a: number): [number, number] => {
    const c = Math.cos(a), s = Math.sin(a), n = 3.2;
    const k = 1 / Math.pow(Math.abs(c) ** n + Math.abs(s) ** n, 1 / n);
    const front = Math.max(0, c);
    const teeth = detail === "far" ? 0 : 0.02 * front * Math.max(0, Math.cos(a * 14)) ** 2;
    return [(c * k * 0.235 + teeth) * (c < 0 ? 0.95 : 1), s * k * (0.265 - 0.03 * front)];
  };
  const rings = detail === "hero" ? 9 : 3;
  m.grid(rings, seg, true, (u, v) => {
    const r = Math.sin(u * Math.PI * 0.5);
    const [x, z] = rim(-v * Math.PI * 2);
    // dome, with the H-shaped grooves that divide the back into regions
    const groove = detail === "hero" ? 0.012 * Math.exp(-(((Math.abs(z * r) - 0.085) / 0.022) ** 2)) * Math.exp(-(((x * r) / 0.13) ** 2)) + 0.009 * Math.exp(-(((x * r + 0.01) / 0.02) ** 2)) * Math.exp(-(((z * r) / 0.08) ** 2)) : 0;
    return [x * r, 0.1 + 0.085 * Math.pow(Math.max(0, 1 - r ** 2.6), 0.6) - groove, z * r];
  }, { color: shell.clone().lerp(dark, 0.18), tip: shell });
  m.grid(2, seg, true, (u, v) => {
    const r = 1 - 0.75 * u;
    const [x, z] = rim(-v * Math.PI * 2);
    return [x * r, 0.1 - 0.055 * u, z * r];
  }, { color: shell, tip: under });
  for (const s of [1, -1]) {
    // four pairs of long flat legs arching well above the body
    for (let i = 0; i < 4; i++) {
      const x = 0.1 - i * 0.085, dx = 0.2 - i * 0.15, reach = i === 1 || i === 2 ? 1.12 : 0.96;
      m.leg(
        [[x, 0.085, s * 0.215], [x + dx * 0.42, 0.185, s * 0.385 * reach], [x + dx * 0.56, 0.178, s * 0.44 * reach], [x + dx * 0.9, 0.082, s * 0.575 * reach], [x + dx * 1.05, 0.0, s * 0.655 * reach]],
        [0.03, 0.023, 0.021, 0.012], q.tube, detail, { color: shell, tip: under, limb: LIMB.sideLeg, phase: legPhase(i, s), w0: 0, w1: 1.3 }, 0.6,
      );
    }
    // claws held in front, wrapped in the fur mittens that give the crab its name
    const c: Paint = { color: claw, limb: LIMB.claw, phase: s > 0 ? 0 : 1.7, hinge: [0.19, 0.09, s * 0.17] };
    m.tube([[0.19, 0.09, s * 0.17], [0.25, 0.1, s * 0.27], [0.33, 0.1, s * 0.25]], [0.025, 0.036, 0.028], q.tube, detail === "hero" ? 5 : 2, { ...c, color: shell, tip: claw, w0: 0, w1: 0.4 });
    m.ball([0.39, 0.095, s * 0.2], [0.075, 0.05, 0.05], q.ball, { ...c, w0: 0.5, w1: 0.7 }, -s * 0.5);
    m.ball([0.4, 0.094, s * 0.19], [0.075, 0.056, 0.058], q.ball + 2, { ...c, color: new THREE.Color("#33260f"), surface: SURFACE.fur, w0: 0.5, w1: 0.7 }, -s * 0.5);
    m.tube([[0.43, 0.1, s * 0.2], [0.49, 0.105, s * 0.175], [0.535, 0.095, s * 0.125]], [0.027, 0.02, 0.003], q.tube, detail === "hero" ? 5 : 2, { ...c, tip, w0: 0.7, w1: 1.1 });
    m.tube([[0.43, 0.08, s * 0.17], [0.48, 0.07, s * 0.14], [0.52, 0.075, s * 0.105]], [0.024, 0.017, 0.003], q.tube, detail === "hero" ? 5 : 2, { ...c, tip, phase: (c.phase ?? 0) + 40, w0: 0.7, w1: 1.1 });
    m.tube([[0.18, 0.12, s * 0.068], [0.212, 0.156, s * 0.074]], [0.014, 0.012], 4, 1, { color: shell });
    m.ball([0.216, 0.164, s * 0.076], [0.0165, 0.0165, 0.0165], q.ball, { color: new THREE.Color("#0b0a08"), surface: SURFACE.eye });
  }
  return m.build();
}

export const buildCrustaceanGeometry = (look: Look, detail: CrawlerDetail = "near"): THREE.BufferGeometry => (look.crab ? crab(look, detail) : crayfish(look, detail));

/** A crawler kind's model (unit length along +X), e.g. for a player who plays a crayfish. */
export const crustaceanGeometryFor = (kind: string, detail: CrawlerDetail = "near"): THREE.BufferGeometry => buildCrustaceanGeometry(LOOKS[kind] ?? LOOKS.nobleCrayfish!, detail);

/**
 * Shell material: walking legs, working claws and sweeping feelers in the vertex shader; mottling, pitted relief,
 * wet gloss, eyes and fur in the fragment shader. `own` is one animal's leg swing 0..1 and pose; instanced crawlers read
 * them (and a phase) from the `aGait` and `aPose` attributes instead. Apply before applyCaustics and applyWater.
 */
export interface ShellPose {
  gait: { value: number };
  /** claws raised, tail curled, claws at the mouth, claws open: each 0..1 (crawlerPose.ts) */
  pose: { value: THREE.Vector4 };
}
export const shellPose = (): ShellPose => ({ gait: { value: 0 }, pose: { value: new THREE.Vector4(0, 0, 0, 0.2) } });
/** One frame of an animal that is drawn on its own. */
export function setShellPose(own: ShellPose, p: CrawlerPoser, gait: number): void {
  own.gait.value = gait;
  own.pose.value.set(p.raise, p.curl, p.feed, p.grip);
}

export function applyShell(mat: THREE.MeshStandardMaterial, ctx: Pick<RenderCtx, "uTime" | "water">, own?: ShellPose): void {
  mat.side = THREE.DoubleSide;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = ctx.uTime;
    shader.uniforms.uWaterLight = ctx.water.uWaterLight;
    if (own) {
      shader.uniforms.uGait = own.gait;
      shader.uniforms.uPose = own.pose;
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
uniform float uTime;
${own ? "uniform float uGait;\nuniform vec4 uPose;" : "attribute vec2 aGait;\nattribute vec4 aPose;"}
attribute vec3 aLimb;
attribute vec3 aHinge;
attribute float aSurf;
varying vec3 vShell;
varying float vSurf;
vec2 shTurn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
/** Turns of a claw about its shoulder: up (z axis) and outward (y axis), from the pose; one claw feeds while the other waits. */
vec2 shClaw(vec4 pose, float side, float ph) {
  float bite = 0.5 + 0.5 * sin(uTime * 3.2 + ph + side * 1.57);
  return vec2(pose.x * 0.85 - pose.z * (0.02 + 0.08 * bite), pose.x * 0.3 - pose.z * 0.55 * bite) + vec2(sin(uTime * 2.3 + side) * 0.05 * pose.x, 0.0);
}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
{
  vec4 pose = ${own ? "uPose" : "aPose"};
  if (aLimb.z > 3.5 && aLimb.z < 4.5) objectNormal.xy = shTurn(objectNormal.xy, pose.y * ${TAIL_CURL.toFixed(3)} * aLimb.y / ${TAIL_ROOT.length.toFixed(3)});
  else if (aLimb.z > 1.5 && aLimb.z < 2.5) {
    float side = sign(aHinge.z);
    vec2 turn = shClaw(pose, side, ${own ? "0.0" : "aGait.y"});
    objectNormal.xy = shTurn(objectNormal.xy, turn.x);
    objectNormal.xz = shTurn(objectNormal.xz, turn.y * side);
  }
}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vShell = position;
vSurf = aSurf;
float gaitAmt = ${own ? "uGait" : "aGait.x"};
float gaitPh = ${own ? "0.0" : "aGait.y"};
vec4 pose = ${own ? "uPose" : "aPose"};
if (aLimb.z > 4.5) {
  // a crab's legs reach out and pull in: it goes sideways
  float lp = uTime * 13.0 + aLimb.x + gaitPh;
  float swing = max(gaitAmt, 0.05);
  transformed.z += sin(lp) * 0.075 * swing * aLimb.y;
  transformed.y += max(0.0, cos(lp)) * 0.06 * swing * aLimb.y;
} else if (aLimb.z > 3.5) {
  // the tail bends into an arc under the body
  float bend = max(pose.y, 0.02) * ${TAIL_CURL.toFixed(3)} / ${TAIL_ROOT.length.toFixed(3)};
  float th = bend * aLimb.y;
  float off = position.y - ${TAIL_ROOT.y.toFixed(3)};
  float ahead = max(0.0, position.x - ${TAIL_ROOT.x.toFixed(3)});
  transformed.x = ${TAIL_ROOT.x.toFixed(3)} + ahead - sin(th) / bend - off * sin(th);
  transformed.y = ${TAIL_ROOT.y.toFixed(3)} - (1.0 - cos(th)) / bend + off * cos(th);
} else if (aLimb.z > 2.5) {
  // feelers sweep slowly, the tips most
  float fw = aLimb.y * aLimb.y;
  transformed.y += sin(uTime * 1.7 + aLimb.x + gaitPh) * 0.05 * fw;
  transformed.z += sin(uTime * 1.1 + aLimb.x * 1.7 + gaitPh) * 0.06 * fw;
} else if (aLimb.z > 1.5) {
  // the arm sways; the thumb (phase + 40) opens and shuts
  float arm = aLimb.x > 20.0 ? aLimb.x - 40.0 : aLimb.x;
  transformed.y += (sin(uTime * 1.3 + arm + gaitPh) * 0.012 + 0.03 * gaitAmt) * aLimb.y;
  float side = sign(aHinge.z);
  if (aLimb.x > 20.0) transformed.z -= side * smoothstep(0.7, 1.1, aLimb.y) * (0.05 * pose.w - 0.004 + 0.008 * sin(uTime * 0.9 + arm + gaitPh));
  vec2 turn = shClaw(pose, side, gaitPh);
  vec3 fromHinge = transformed - aHinge;
  fromHinge.xy = shTurn(fromHinge.xy, turn.x);
  fromHinge.xz = shTurn(fromHinge.xz, turn.y * side);
  transformed = aHinge + fromHinge;
} else if (aLimb.z > 0.5) {
  float lp = uTime * 11.0 + aLimb.x + gaitPh;
  float swing = max(gaitAmt, 0.06);
  transformed.x += sin(lp) * 0.05 * swing * aLimb.y;
  transformed.y += max(0.0, cos(lp)) * 0.045 * swing * aLimb.y;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vShell;
varying float vSurf;
#ifndef PIKE_LIGHT
#define PIKE_LIGHT
uniform float uWaterLight;
#endif
float shHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float shNoise(vec3 p) {
  vec3 i = floor(p), u = fract(p);
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(mix(shHash(i), shHash(i + vec3(1, 0, 0)), u.x), mix(shHash(i + vec3(0, 1, 0)), shHash(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(shHash(i + vec3(0, 0, 1)), shHash(i + vec3(1, 0, 1)), u.x), mix(shHash(i + vec3(0, 1, 1)), shHash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float gPit;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float shPx = max(fwidth(vShell.x), max(fwidth(vShell.y), fwidth(vShell.z)));
float shFine = 1.0 - smoothstep(0.003, 0.012, shPx);
gPit = 0.0;
if (vSurf < 0.5) {
  // blotches in two sizes, and pits that show up close
  float blot = shNoise(vShell * 26.0);
  float fine = shNoise(vShell * 95.0);
  gPit = shNoise(vShell * 150.0) * shFine;
  diffuseColor.rgb *= 0.62 + 0.6 * blot;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, smoothstep(0.62, 0.8, fine) * shFine * 0.8);
  diffuseColor.rgb *= 0.75 + 0.35 * smoothstep(0.0, 0.1, vShell.y); // dirt and shade low down
} else if (vSurf > 1.5) {
  float hair = shNoise(vec3(vShell.x * 60.0, vShell.y * 260.0, vShell.z * 260.0));
  gPit = hair * shFine * 2.5;
  diffuseColor.rgb *= 0.5 + 0.9 * hair;
}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
roughnessFactor = vSurf > 1.5 ? 0.95 : vSurf > 0.5 ? 0.05 : roughnessFactor + 0.25 * gPit;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
if (gPit > 0.0) {
  vec3 shX = dFdx(vViewPosition), shY = dFdy(vViewPosition);
  vec3 shR1 = cross(shY, normal), shR2 = cross(normal, shX);
  float shDet = dot(shX, shR1);
  vec3 shG = sign(shDet) * (dFdx(gPit) * shR1 + dFdy(gPit) * shR2) * length(shX) / max(shPx, 1e-6) * 0.0022;
  normal = normalize(abs(shDet) * normal + shG);
}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{
  float shV = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  totalEmissiveRadiance += diffuseColor.rgb * uWaterLight * (0.22 + 0.5 * pow(shV, 3.0));
}`);
  };
  const key = own ? "shell" : "shell|i";
  mat.customProgramCacheKey = () => key;
}

/** How far (rad) a threatening one rears up. */
export const REAR_UP = 0.16;
const MAX_PER_KIND = 80;
const LODS = ["near", "far"] as const;

export function buildCrustaceans(ctx: RenderCtx, envMap: THREE.Texture | null = null): { material: THREE.MeshStandardMaterial; update(view?: FishView): void; dispose(): void } {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05, envMap });
  applyShell(mat, ctx);
  applyCaustics(mat, ctx, true);
  applyWater(mat, ctx);
  type Set = { mesh: THREE.InstancedMesh; gait: THREE.InstancedBufferAttribute; pose: THREE.InstancedBufferAttribute };
  const meshes = new Map<PreyKind, Record<(typeof LODS)[number], Set>>();
  for (const kind of Object.keys(ctx.sim.p.prey) as PreyKind[]) {
    if (!isCrawler(ctx.sim.p.prey[kind])) continue;
    const make = (lod: (typeof LODS)[number]): Set => {
      const g = crustaceanGeometryFor(kind, lod === "near" && ctx.gfx.quality !== "low" ? "near" : "far");
      const gait = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND * 2), 2);
      g.setAttribute("aGait", gait);
      const pose = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND * 4), 4);
      g.setAttribute("aPose", pose);
      const mesh = new THREE.InstancedMesh(g, mat, MAX_PER_KIND);
      mesh.name = `${kind} ${lod}`;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      ctx.scene.add(mesh);
      return { mesh, gait, pose };
    };
    meshes.set(kind, { near: make("near"), far: make("far") });
  }
  const tmp = new THREE.Object3D();
  tmp.rotation.order = "YZX";
  /** how each one drawn holds itself, by id */
  const posers = new Map<number, CrawlerPoser>();
  const seen = new Set<number>();
  let last = ctx.uTime.value;
  return {
    material: mat,
    update(view) {
      const dt = clamp(ctx.uTime.value - last, 0, 0.1);
      last = ctx.uTime.value;
      seen.clear();
      for (const set of meshes.values()) for (const lod of LODS) set[lod].mesh.count = 0;
      for (const f of ctx.sim.prey) {
        const set = meshes.get(f.kind);
        const lod = set && fishLod(f.pos, f.lengthCm, view);
        if (!set || !lod) continue;
        const { mesh, gait, pose } = set[lod];
        const i = mesh.count;
        if (i >= MAX_PER_KIND) continue;
        mesh.count = i + 1;
        const L = f.lengthCm / 100;
        const sp = Math.hypot(f.vel.x, f.vel.z);
        const facing = f.crawl?.facing ?? f.wanderPhase;
        let p = posers.get(f.id);
        if (!p) posers.set(f.id, (p = new CrawlerPoser(facing)));
        p.step(f.crawl?.mode ?? "rest", facing, goesSideways(f.kind), dt);
        seen.add(f.id);
        tmp.position.set(f.pos.x, aboveBed(ctx.sim.world, { x: f.pos.x, y: f.pos.y - L * STAND, z: f.pos.z }, 0), f.pos.z); // the model stands on y = 0
        tmp.rotation.set(0, -p.yaw, p.raise * REAR_UP);
        tmp.scale.setScalar(L);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        gait.setXY(i, Math.min(1, sp / (L * 0.8)), (f.id * 2.399) % 6.283);
        pose.setXYZW(i, p.raise, p.curl, p.feed, p.grip);
      }
      if (posers.size > seen.size * 2 + 20) for (const id of posers.keys()) if (!seen.has(id)) posers.delete(id);
      for (const set of meshes.values())
        for (const lod of LODS) {
          set[lod].mesh.instanceMatrix.needsUpdate = true;
          set[lod].gait.needsUpdate = set[lod].pose.needsUpdate = true;
        }
    },
    dispose() {
      for (const set of meshes.values())
        for (const lod of LODS) {
          ctx.scene.remove(set[lod].mesh);
          set[lod].mesh.geometry.dispose();
          set[lod].mesh.dispose();
        }
      mat.dispose();
    },
  };
}
