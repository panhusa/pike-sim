import * as THREE from "three";
import type { World } from "../sim/world";
import type { RenderCtx } from "./ctx";
import { AIR_HAZE } from "./shaders/absorption.glsl";
import { STYLES, type WaterStyle } from "./waterStyle";

/**
 * What grows on land, seen in a leap: trees, bushes and sedge painted once into a texture and
 * stood up as two crossed cards each.
 */
export type ShoreKind = "spruce" | "fir" | "pine" | "birch" | "alder" | "willow" | "bush" | "thorn" | "sedge" | "meadow";

type Rng = () => number;
/** Draws in plant units: the foot at (0, 0), the top at y = 1, x within +-aspect / 2. */
type Painter = (g: CanvasRenderingContext2D, r: Rng, half: number) => void;

interface Look {
  /** place in the texture: x, y, width, height as fractions, from the top left */
  cell: [number, number, number, number];
  /** width / height */
  aspect: number;
  paint: Painter;
}

const TAU = Math.PI * 2;
const hsl = (h: number, s: number, l: number): string => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(1)}%)`;
const line = (g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, colour: string, bend = 0): void => {
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2 + Math.abs(bend) * 0.4, x1, y1);
  g.stroke();
};

/** A conifer: whorls of drooping branches with hanging twigs, dark inside, the tips catching the light. */
const conifer =
  (hue: number, light: number, droop: number): Painter =>
  (g, r, half) => {
    line(g, 0, 0, 0, 0.96, 0.02, hsl(24, 25, 14));
    const tiers = 38, spokes = 11;
    for (const front of [false, true])
      for (let i = 0; i < tiers; i++) {
        const t = i / (tiers - 1);
        const y = 0.05 + 0.93 * Math.pow(t, 0.92);
        const reach = half * 0.98 * (Math.pow(1 - t, 0.8) * (0.72 + 0.28 * r()) + 0.03);
        for (let b = 0; b < spokes; b++) {
          const a = ((b + r()) / spokes) * TAU;
          if (Math.sin(a) > 0 !== front) continue;
          const out = Math.cos(a) * reach;
          const twigs = 3 + Math.round((9 * Math.abs(out)) / half);
          for (let k = 0; k < twigs; k++) {
            const u = (k + r()) / twigs;
            const x = out * u, top = y - reach * droop * u * u + 0.01 * r();
            const len = (0.02 + 0.032 * r()) * (1.1 - 0.5 * t);
            const l = light * (0.45 + 0.35 * u + (front ? 0.25 : 0) + 0.25 * r());
            line(g, x, top, x + out * 0.1 * r() + 0.004 * (r() - 0.5), top - len, 0.007 + 0.005 * r(), hsl(hue + 12 * r(), 30 + 12 * r(), l));
          }
        }
      }
  };

/** Leaves in clusters round the ends of the branches: dark below and inside, lit on top. `hang` lets twigs trail down. */
function clusters(g: CanvasRenderingContext2D, r: Rng, blobs: [number, number, number][], hue: number, sat: number, light: number, leaves: number, leaf: number, hang = 0): void {
  for (const [bx, by, rad] of blobs)
    for (let i = 0; i < leaves; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * rad;
      const up = (Math.sin(a) * d) / rad;
      const x = bx + Math.cos(a) * d, y = by + Math.sin(a) * d * 0.8 - hang * r() * r();
      g.fillStyle = hsl(hue + 16 * (r() - 0.5), sat, light * (0.62 + 0.42 * up + 0.4 * r()));
      g.beginPath();
      g.ellipse(x, y, leaf * (0.6 + 0.8 * r()), leaf * (0.35 + 0.4 * r()), r() * TAU, 0, TAU);
      g.fill();
    }
}

const birch: Painter = (g, r, half) => {
  const bark = hsl(45, 12, 80);
  line(g, 0, 0, 0.02, 0.93, 0.026, bark, 0.02);
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 17; i++) {
    const t = i / 16, side = i % 2 ? 1 : -1;
    const y = 0.34 + 0.56 * t, x = side * half * (0.62 * Math.sin(Math.PI * (0.18 + 0.72 * t))) * (0.35 + 0.65 * r());
    line(g, 0.01, y - 0.09, x, y, 0.007, hsl(30, 14, 34), side * 0.01);
    blobs.push([x, y, 0.085 + 0.05 * r()]);
  }
  clusters(g, r, blobs, 78, 42, 33, 230, 0.0085, 0.16);
  // the trunk shows between the leaves, with its dark marks
  line(g, 0, 0, 0.012, 0.42, 0.028, bark, 0.008);
  for (let i = 0; i < 16; i++) line(g, -0.012 + 0.012 * r(), 0.02 + 0.4 * r(), 0.004 + 0.012 * r(), 0.02 + 0.4 * r() * 0.98, 0.004, hsl(20, 12, 16));
};

/** A round, dense crown: a trunk (or, for a bush, no trunk to speak of) that forks into it. */
const broadleaf =
  (hue: number, sat: number, light: number, low: number, hang: number): Painter =>
  (g, r, half) => {
    const blobs: [number, number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const t = r();
      const y = low + (0.9 - low) * t;
      const x = (r() * 2 - 1) * half * 0.74 * Math.sqrt(Math.max(0, 1 - (2 * t - 0.85) ** 2 * 0.55));
      blobs.push([x, y, 0.1 + 0.05 * r()]);
    }
    blobs.sort((a, b) => b[1] - a[1]);
    const wood = hsl(28, 16, 20), fork = low * 0.75;
    line(g, 0, 0, 0.01, 0.6, 0.03, wood, 0.012);
    blobs.forEach(([x, y], i) => i % 2 && line(g, 0.008, fork + (y - fork) * 0.25, x, y, 0.01, wood, x * 0.12));
    clusters(g, r, blobs, hue, sat, light, 250, 0.0105, hang);
  };

const pine: Painter = (g, r, half) => {
  line(g, 0, 0, 0.02, 0.6, 0.032, hsl(22, 20, 25), 0.012);
  line(g, 0.014, 0.45, 0.01, 0.93, 0.022, hsl(20, 48, 38), -0.012);
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 15; i++) {
    const t = i / 14, side = i % 2 ? 1 : -1;
    const y = 0.52 + 0.42 * t, x = side * half * (0.85 - 0.6 * t) * (0.3 + 0.7 * r());
    line(g, 0.012, y - 0.05, x, y, 0.009, hsl(20, 40, 28), side * 0.012);
    blobs.push([x, y, 0.075 + 0.04 * r()]);
  }
  // needles in flat cushions
  for (const [bx, by, rad] of blobs)
    for (let i = 0; i < 260; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * rad, up = (Math.sin(a) * d) / rad;
      const x = bx + Math.cos(a) * d * 1.35, y = by + Math.sin(a) * d * 0.55;
      const b = Math.PI * (0.15 + 0.7 * r());
      line(g, x, y, x + Math.cos(b) * 0.016, y + Math.sin(b) * 0.018, 0.0045, hsl(105 + 25 * r(), 26, 17 + 9 * up + 9 * r()));
    }
};

/** A clump: blades fan out from its foot, the outer ones shorter and bowing over; some carry a flower or a seed head. */
const grass =
  (hue: number, blades: number, flowers: number): Painter =>
  (g, r, half) => {
    for (let i = 0; i < blades; i++) {
      const out = (r() + r() + r()) / 1.5 - 1; // most of them near the middle
      const x = out * half * 0.42 + (r() - 0.5) * 0.06;
      const h = (0.45 + 0.52 * r()) * (1 - 0.55 * out * out);
      const tip = Math.max(-half * 0.97, Math.min(half * 0.97, x + out * half * 0.55 + (r() - 0.5) * 0.12));
      line(g, x, 0, tip, h, 0.007 + 0.009 * r(), hsl(hue + 26 * (r() - 0.5), 30 + 14 * r(), 15 + 22 * r() * h + 8 * h), (x - tip) * 0.35);
      if (i < flowers) {
        g.fillStyle = [hsl(48, 70, 58), hsl(0, 0, 88), hsl(285, 28, 56), hsl(28, 30, 34)][i % 4]!;
        g.beginPath();
        g.ellipse(tip, h, 0.013, 0.018, 0, 0, TAU);
        g.fill();
      }
    }
  };

const LOOKS: Record<ShoreKind, Look> = {
  spruce: { cell: [0, 0, 0.25, 0.5], aspect: 0.42, paint: conifer(118, 24, 0.42) },
  fir: { cell: [0.25, 0, 0.25, 0.5], aspect: 0.5, paint: conifer(96, 27, 0.25) },
  pine: { cell: [0.5, 0, 0.25, 0.5], aspect: 0.52, paint: pine },
  birch: { cell: [0.75, 0, 0.25, 0.5], aspect: 0.5, paint: birch },
  alder: { cell: [0, 0.5, 0.25, 0.5], aspect: 0.66, paint: broadleaf(96, 36, 25, 0.26, 0) },
  willow: { cell: [0.25, 0.5, 0.375, 0.5], aspect: 0.95, paint: broadleaf(76, 34, 33, 0.3, 0.3) },
  bush: { cell: [0.625, 0.5, 0.375, 0.25], aspect: 1.5, paint: broadleaf(88, 38, 28, 0.16, 0.05) },
  thorn: { cell: [0.625, 0.75, 0.125, 0.25], aspect: 1.1, paint: broadleaf(68, 32, 31, 0.2, 0) },
  sedge: { cell: [0.75, 0.75, 0.125, 0.25], aspect: 0.9, paint: grass(74, 170, 0) },
  meadow: { cell: [0.875, 0.75, 0.125, 0.25], aspect: 1.1, paint: grass(84, 150, 22) },
};
export const SHORE_KINDS = Object.keys(LOOKS) as ShoreKind[];

/** Paints every plant into its own cell of a square canvas. */
export function paintShore(g: CanvasRenderingContext2D, size: number, r: Rng): void {
  g.lineCap = "round";
  for (const kind of SHORE_KINDS) {
    const { cell: [x, y, w, h], aspect, paint } = LOOKS[kind];
    g.save();
    g.beginPath();
    g.rect(x * size + 1, y * size + 1, w * size - 2, h * size - 2); // never into the neighbour's cell
    g.clip();
    g.setTransform((w * size) / aspect, 0, 0, -h * size, (x + w / 2) * size, (y + h) * size);
    paint(g, r, aspect / 2);
    g.restore();
  }
}

/**
 * Two crossed cards 1 high and `aspect` wide, foot at the origin, each with a front and a back of its own. The normals
 * lean towards the viewer, outwards at the edges and up: a crown is shaded as round, never dark because it is the card's back.
 */
export function cardGeometry(aspect: number, [cx, cy, cw, ch]: Look["cell"]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const half = aspect / 2;
  for (const yaw of [0, Math.PI / 2])
    for (const back of [1, -1]) {
      const along = [Math.cos(yaw) * back, Math.sin(yaw) * back] as const; // the card's right, seen from its front
      const face = [-along[1], along[0]] as const;
      const o = pos.length / 3;
      for (const [sx, y] of [[-1, 0], [1, 0], [-1, 1], [1, 1]] as const) {
        pos.push(along[0] * sx * half, y, along[1] * sx * half);
        const n = new THREE.Vector3(along[0] * sx * 0.8 + face[0] * 0.6, 0.35 + 0.5 * y, along[1] * sx * 0.8 + face[1] * 0.6).normalize();
        nor.push(n.x, n.y, n.z);
        uv.push(cx + cw * (0.5 + sx * 0.5 * back), 1 - (cy + ch * (1 - y)));
      }
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export interface ShoreItem {
  kind: ShoreKind;
  x: number;
  y: number;
  z: number;
  height: number;
  yaw: number;
  /** 0..1, for its own shade of green */
  tint: number;
}

/** Bands from the water outwards: how many (on the small water), how far from the edge (m), how tall, what. A water's style thins, thickens and changes them. */
type Band = { n: number; from: number; to: number; fade: number; height: [number, number]; kinds: ShoreKind[] };
const bandsOf = ({ shore: s }: WaterStyle): Band[] => [
  { n: 900 * s.sedge, from: 0.7, to: 4, fade: 2.5, height: [0.6, 1.3], kinds: ["sedge", "sedge", "meadow"] },
  { n: 700 * s.meadow, from: 2.5, to: 22, fade: 9, height: [0.5, 1], kinds: ["meadow", "meadow", "sedge"] },
  { n: 230 * s.bushes, from: 1.8, to: 14, fade: 5, height: [1.3, 3.4], kinds: ["bush", "thorn", "bush"] },
  { n: 150 * s.near[0], from: 2.5, to: 22, fade: 8, height: [6, 12], kinds: s.near[1] },
  { n: 330 * s.far[0], from: 7, to: 75, fade: 26, height: [9, 19], kinds: s.far[1] },
];

/** Where it all grows: thick near the shore, thinning outwards, never in the water. */
export function placeShore(w: World, r: Rng): ShoreItem[] {
  const half = w.size / 2, line = w.basin?.line;
  const more = Math.max(1, w.size / (w.channel ? 144 : 90)); // more shore on the game-size water
  const items: ShoreItem[] = [];
  for (const b of bandsOf(STYLES[w.shape])) {
    const want = items.length + Math.round(b.n * more);
    for (let tries = 0; items.length < want && tries < b.n * more * 400; tries++) {
      let x: number, z: number;
      if (line) {
        x = (r() * 2 - 1) * (half + b.to * 0.5);
        const k = Math.min(line.half, Math.max(-line.half, x)), out = line.wide(k) + b.from + (b.to - b.from) * r();
        ({ x, z } = line.at(x, r() < 0.5 ? out : -out));
      } else {
        const a = r() * TAU, d = w.round ? half + b.to * r() : Math.sqrt(r()) * (half + b.to);
        x = Math.cos(a) * d;
        z = Math.sin(a) * d;
      }
      const e = -w.edgeDist(x, z);
      if (e < b.from || e > b.to || r() > Math.exp(-(e - b.from) / b.fade)) continue;
      const height = b.height[0] + (b.height[1] - b.height[0]) * r();
      items.push({ kind: b.kinds[Math.floor(r() * b.kinds.length)]!, x, y: w.bankY(x, z) - 0.04 - height * 0.012, z, height, yaw: r() * TAU, tint: r() });
    }
  }
  return items;
}

/** The planted shore, one draw call per kind. */
export function buildShore(ctx: RenderCtx): { group: THREE.Group; dispose(): void } {
  const size = ctx.gfx.quality === "low" ? 1024 : 2048;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  paintShore(canvas.getContext("2d")!, size, ctx.rng(4244));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.premultiplyAlpha = true; // so the empty parts do not darken the leaves in the smaller mip levels
  map.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1, alphaTest: 0.42 });
  haze(mat, ctx, "/= max(diffuseColor.a, 0.02)");
  const group = new THREE.Group();
  const items = placeShore(ctx.sim.world, ctx.rng(4242));
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  const meshes = SHORE_KINDS.map((kind) => {
    const mine = items.filter((t) => t.kind === kind);
    const m = new THREE.InstancedMesh(cardGeometry(LOOKS[kind].aspect, LOOKS[kind].cell), mat, Math.max(1, mine.length));
    m.count = mine.length;
    m.name = `shore ${kind}`;
    m.frustumCulled = false;
    mine.forEach((t, i) => {
      o.position.set(t.x, t.y, t.z);
      o.rotation.set(0, t.yaw, 0);
      o.scale.set(t.height * (0.85 + 0.3 * t.tint), t.height, t.height * (0.85 + 0.3 * t.tint));
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      const shade = 0.8 + 0.45 * ((t.tint * 7.3) % 1);
      m.setColorAt(i, c.setRGB(shade * (0.92 + 0.22 * t.tint), shade, shade * (0.98 - 0.16 * t.tint)));
    });
    group.add(m);
    return m;
  });
  return {
    group,
    dispose() {
      for (const m of meshes) {
        m.geometry.dispose();
        m.dispose();
      }
      mat.dispose();
      map.dispose();
    },
  };
}

/** Far things pale into the air. `unmix` undoes the premultiplied alpha of a painted map. */
export function haze(mat: THREE.MeshStandardMaterial, ctx: RenderCtx, unmix = ""): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAirHorizon = ctx.water.uAirHorizon;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAirWay;").replace("#include <project_vertex>", "#include <project_vertex>\nvAirWay = length(mvPosition.xyz);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAirWay;\nuniform vec3 uAirHorizon;")
      .replace("#include <map_fragment>", `#include <map_fragment>${unmix && `\ndiffuseColor.rgb ${unmix};`}`)
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>\ngl_FragColor.rgb = mix(uAirHorizon, gl_FragColor.rgb, exp(-vAirWay * ${AIR_HAZE}));`);
  };
  mat.customProgramCacheKey = () => "haze1" + unmix;
}
