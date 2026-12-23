/**
 * Depth charts for the water picker, as an angler would have them: the water's own colours stepped by depth, what grows
 * and stands in it, and pale land around. Drawn from the World itself, so the chart is of the water you will get.
 */
import { STYLES } from "../render/waterStyle";
import { matDepth, World } from "../sim/world";
import { defaultParams } from "../sim/params";
import { waterParams, type WaterId } from "../sim/waters";
import { h } from "./dom";

/** Depth lines, m. */
export const STEPS_M = [0.7, 1.4, 2.2, 3.5, 5.5, 8.5];

export interface ChartView {
  /** the middle of the chart, m */
  x: number;
  z: number;
  /** metres per pixel */
  scale: number;
}

type RGB = [number, number, number];
const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const BONE = rgb(0xf0f1de), INK = rgb(0x07191a), WOOD = rgb(0x5a4326);

/** The colour of each step, from the shallowest down. */
export function chartBands(id: WaterId): RGB[] {
  const shallow = mix(rgb(STYLES[id].shallow), BONE, 0.3), deep = rgb(STYLES[id].deep);
  return Array.from({ length: STEPS_M.length + 1 }, (_, i) => mix(shallow, deep, i / STEPS_M.length));
}

interface Box {
  x: number;
  z: number;
  wide: number;
  tall: number;
}
const boxes = new WeakMap<World, Box>();
/** The box a round water lies in. */
function boxOf(w: World): Box {
  const had = boxes.get(w);
  if (had) return had;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let x = -w.size / 2; x <= w.size / 2; x++)
    for (let z = -w.size / 2; z <= w.size / 2; z++)
      if (w.depthAt(x, z) > 0) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  const box = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, wide: x1 - x0 + 1, tall: z1 - z0 + 1 };
  boxes.set(w, box);
  return box;
}

/** How much there is to see on `long` metres of a channel around x: field walls, or masonry and earth side by side. */
function interest(w: World, x: number, long: number): number {
  const walls = w.solids.filter((s) => s.kind === "wall" && Math.abs(s.x - x) < long / 2).length;
  let stone = 0;
  for (let k = -0.45; k < 0.5; k += 0.1) stone += w.basin?.quay?.(x + k * long) ?? 0;
  return walls + 5 - Math.abs(stone - 5);
}

/** A round water whole, or the stretch of a channel in which its width can be read, with both banks. */
export function chartView(w: World, width: number, height: number): ChartView {
  if (!w.channel) {
    const b = boxOf(w);
    return { x: b.x, z: b.z, scale: 1.08 * Math.max(b.wide / width, b.tall / height) };
  }
  let mid = 0;
  for (let long = Math.max(70, w.halfWidth(0) * 9), best = interest(w, 0, long), x = -w.size / 2 + long / 2 + 5; x < w.size / 2 - long / 2 - 5; x += 5) {
    const k = interest(w, x, long);
    if (k > best) [best, mid] = [k, x];
  }
  for (let long = Math.max(70, w.halfWidth(0) * 9); ; long *= 1.08) {
    let lo = Infinity, hi = -Infinity;
    for (let x = mid - long / 2; x <= mid + long / 2; x += 1) {
      lo = Math.min(lo, w.centreZ(x) - w.halfWidth(x));
      hi = Math.max(hi, w.centreZ(x) + w.halfWidth(x));
    }
    const scale = long / width;
    if (hi - lo < height * scale * 0.86 || long > w.size) return { x: mid, z: (lo + hi) / 2, scale };
  }
}

/** The picture, RGBA. */
export function chartPixels(w: World, v: ChartView, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const style = STYLES[w.shape], out = new Uint8ClampedArray(width * height * 4);
  const bands = chartBands(w.shape), deep = bands[bands.length - 1]!;
  const land = mix(rgb(style.land[1]), BONE, 0.62), shore = mix(rgb(style.land[0]), INK, 0.35);
  const wx = (i: number): number => v.x + (i + 0.5 - width / 2) * v.scale;
  const wz = (j: number): number => v.z + (j + 0.5 - height / 2) * v.scale;

  // depth on every second pixel and in between by interpolation; below zero on land, so that the shore comes out smooth
  const nx = (width >> 1) + 2, nz = (height >> 1) + 2;
  const field = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = wx(i * 2), z = wz(j * 2), d = w.depthAt(x, z);
      field[j * nx + i] = d > 0 ? d : Math.min(-0.02, w.edgeDist(x, z) * 0.35);
    }
  const depth = (i: number, j: number): number => {
    const a = i >> 1, b = j >> 1, s = (i & 1) / 2, t = (j & 1) / 2, k = b * nx + a;
    return (field[k]! * (1 - s) + field[k + 1]! * s) * (1 - t) + (field[k + nx]! * (1 - s) + field[k + nx + 1]! * s) * t;
  };
  const step = (d: number): number => {
    let k = 0;
    while (k < STEPS_M.length && d > STEPS_M[k]!) k++;
    return k;
  };
  const put = (i: number, j: number, c: RGB, a = 1): void => {
    if (i < 0 || j < 0 || i >= width || j >= height) return;
    const o = (j * width + i) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = out[o + k]! + (c[k]! - out[o + k]!) * a;
    out[o + 3] = 255;
  };
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const d = depth(i, j), right = depth(i + 1, j), down = depth(i, j + 1);
      if (d <= 0) {
        put(i, j, right > 0 || down > 0 ? shore : land);
        continue;
      }
      const k = step(d);
      put(i, j, bands[k]!);
      if (right <= 0 || down <= 0) put(i, j, shore);
      else if (step(right) !== k || step(down) !== k) put(i, j, deep, 0.35);
    }

  /** every pixel within `r` metres of a place */
  const disc = (x: number, z: number, r: number, each: (i: number, j: number) => void): void => {
    const ci = (x - v.x) / v.scale + width / 2, cj = (z - v.z) / v.scale + height / 2, R = Math.max(0.7, r / v.scale);
    for (let j = Math.floor(cj - R); j <= cj + R; j++) for (let i = Math.floor(ci - R); i <= ci + R; i++) if (Math.hypot(i + 0.5 - ci, j + 0.5 - cj) <= R) each(i, j);
  };
  const stroke = (x: number, z: number, yaw: number, half: number, r: number, c: RGB, a = 1): void => {
    for (let t = -half; t <= half; t += v.scale) disc(x + Math.cos(yaw) * t, z + Math.sin(yaw) * t, r, (i, j) => put(i, j, c, a));
  };
  const weed = rgb(style.weed[0]), reed = mix(rgb(style.weed[1]), BONE, 0.25), moss = mix(land, rgb(style.weed[0]), 0.35);
  for (const b of w.weeds) disc(b.x, b.z, b.radius, (i, j) => (i + j * 2) % 4 === 0 && put(i, j, weed, 0.75));
  for (const b of w.reeds)
    if (b.mat) disc(b.x, b.z, b.radius, (i, j) => matDepth(b, wx(i), wz(j)) > 0.08 && put(i, j, moss));
    else disc(b.x, b.z, b.radius, (i, j) => i % 3 === 0 && (j + (i % 2)) % 2 === 0 && put(i, j, reed, 0.9));
  for (const l of w.logs) stroke(l.x, l.z, l.yaw, l.length / 2, l.radius, WOOD);
  for (const s of w.solids)
    if (s.kind === "wall") stroke(s.x, s.z, s.yaw, s.half, s.r, INK, 0.9);
    else if (s.kind === "tree") disc(s.x, s.z, 0.4, (i, j) => put(i, j, WOOD));
    else if (s.kind === "ridge" || s.r > 0.35) disc(s.x, s.z, s.r, (i, j) => put(i, j, BONE, s.kind === "ridge" ? 0.7 : 0.8));
  const { quay, line } = w.basin ?? {};
  if (quay && line)
    for (let i = 0; i < width; i++) {
      const x = wx(i);
      if (quay(x) > 0.5) for (const side of [-1, 1]) disc(x, line.z(x) + side * line.wide(x), 0.4, (a, b) => put(a, b, BONE));
    }
  return out;
}

const num = (x: number): string => String(Math.round(x * 10) / 10);

/** The water in figures: how big, how deep, how fast, how far you see. */
export function factsOf(w: World): string {
  let deepest = 0, fastest = 0, long = 0;
  const at = (x: number, z: number): void => {
    const d = w.depthAt(x, z);
    if (d <= 0) return;
    deepest = Math.max(deepest, d);
    if (!w.flows) return;
    const c = w.currentAt(x, -0.2, z);
    fastest = Math.max(fastest, Math.hypot(c.x, c.z));
  };
  for (let x = -w.size / 2; x < w.size / 2; x += 1.5)
    if (w.channel) {
      if (w.depthAt(x, w.centreZ(x)) > 0) long += 1.5;
      for (let k = -0.9; k <= 0.91; k += 0.15) at(x, w.centreZ(x) + k * w.halfWidth(x));
    } else for (let z = -w.size / 2; z < w.size / 2; z += 1.5) at(x, z);
  const sight = waterParams(defaultParams, w.shape).environment.visibilityClearM;
  const size = w.channel ? long : Math.max(boxOf(w).wide, boxOf(w).tall);
  // a figure stays on one line with its unit
  return `${Math.round(size)}\u00a0m ${w.channel ? "long" : "across"}, ${num(deepest)}\u00a0m deep${w.flows ? `, current up to ${num(fastest)}\u00a0m/s` : ""}. You see up to ${num(sight)}\u00a0m.`;
}

const CHART_W = 240, CHART_H = 168;
export const chartCanvas = (): HTMLCanvasElement => {
  const c = h("canvas", { width: CHART_W, height: CHART_H });
  c.setAttribute("aria-hidden", "true"); // the text beside it says the same
  return c;
};

const waters = new Map<string, World>();
/** The water a new life with this seed gets; kept, because laying it out takes a moment. */
export function waterAt(id: WaterId, seed: number, big = true): World {
  const key = `${id} ${seed} ${big}`;
  let w = waters.get(key);
  if (!w) {
    if (waters.size > 40) waters.clear(); // somebody trying seeds
    waters.set(key, (w = new World(defaultParams.world, seed, id, big)));
  }
  return w;
}

const drawn = new WeakMap<World, HTMLCanvasElement>();
export function drawChart(to: HTMLCanvasElement, w: World): void {
  let from = drawn.get(w);
  if (!from) {
    from = chartCanvas();
    const c = from.getContext("2d"), view = chartView(w, CHART_W, CHART_H);
    if (!c) return;
    c.putImageData(new ImageData(chartPixels(w, view, CHART_W, CHART_H), CHART_W, CHART_H), 0, 0);
    if (w.flows) arrows(c, w, view);
    drawn.set(w, from);
  }
  to.getContext("2d")?.drawImage(from, 0, 0);
}

/** Which way the current runs, drawn down the middle of the channel. */
function arrows(c: CanvasRenderingContext2D, w: World, v: ChartView): void {
  c.strokeStyle = "#f0f1de";
  c.lineWidth = 2.5;
  c.lineCap = c.lineJoin = "round";
  for (const at of [0.2, 0.5, 0.8]) {
    const x = v.x + (at - 0.5) * CHART_W * v.scale, s = w.centreSlope(x);
    c.save();
    c.translate(at * CHART_W, (w.centreZ(x) - v.z) / v.scale + CHART_H / 2);
    c.rotate(Math.atan(s));
    c.beginPath();
    c.moveTo(-11, 0);
    c.lineTo(11, 0);
    c.moveTo(4, -6);
    c.lineTo(11, 0);
    c.lineTo(4, 6);
    c.stroke();
    c.restore();
  }
}
