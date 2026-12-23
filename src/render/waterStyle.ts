/** How each water looks: its colour, what covers its bed, what grows in it and along it. The lake is the yardstick (1 = as there). */
import type { WaterId } from "../sim/waters";
import type { ShoreKind } from "./shore";

type RGB = [number, number, number];

/** Added to the odds of each kind of ground (0: as in the lake), and the tint over the textures (0.5: as painted). */
export interface GroundStyle {
  gravel: number;
  silt: number;
  algae: number;
  tint: RGB;
  /** the same in the deepest part */
  deep: RGB;
}

export interface WaterStyle {
  /** the water by day, near the surface and in the deep (sRGB) */
  shallow: number;
  deep: number;
  /** how fast it swallows red, green and blue: on the way to the eye, and of the daylight on its way down */
  takes: RGB;
  sinks: RGB;
  ground: GroundStyle;
  /** loose stones, bottom grass and lily pads for the space and the plants there are */
  stones: number;
  grass: number;
  lilies: number;
  /** weed: the dark and the pale end of its green */
  weed: [number, number];
  /** along the shore, from the water outwards */
  shore: { sedge: number; meadow: number; bushes: number; near: [number, ShoreKind[]]; far: [number, ShoreKind[]] };
  /** bare earth at the water, grass, and dry patches in it */
  land: [number, number, number];
}

const lake: WaterStyle = {
  shallow: 0x5c937a,
  deep: 0x16352c,
  takes: [1.35, 1, 1.08],
  sinks: [2, 0.75, 1],
  ground: { gravel: 0, silt: 0, algae: 0, tint: [0.5, 0.5, 0.5], deep: [0.36, 0.37, 0.36] },
  stones: 1,
  grass: 1,
  lilies: 1,
  weed: [0x2c6a3a, 0x6a9a40],
  shore: { sedge: 1, meadow: 1, bushes: 1, near: [1, ["alder", "willow", "birch"]], far: [1, ["spruce", "pine", "fir", "birch", "spruce"]] },
  land: [0x4f5b34, 0x56683a, 0x7a7a45],
};

export const STYLES: Record<WaterId, WaterStyle> = {
  lake,
  river: lake,
  // rain and ground water over washed gravel: blue-green, and hardly a plant on the raw banks
  pit: {
    ...lake,
    shallow: 0x46908f,
    deep: 0x082b3b,
    takes: [1.55, 0.98, 0.86],
    sinks: [2.4, 0.8, 0.7],
    ground: { gravel: 0.12, silt: -0.14, algae: -0.1, tint: [0.58, 0.57, 0.53], deep: [0.44, 0.47, 0.47] },
    stones: 1.3,
    grass: 0.35,
    lilies: 0.1,
    weed: [0x2f6f4a, 0x78a552],
    shore: { sedge: 0.4, meadow: 0.6, bushes: 0.7, near: [0.5, ["birch", "willow", "birch"]], far: [0.5, ["pine", "birch", "pine"]] },
    land: [0x8a7f63, 0x6f7446, 0x94875f],
  },
  // bog water: tea-brown, over peat
  tarn: {
    ...lake,
    shallow: 0x7b5527,
    deep: 0x34240f,
    takes: [0.85, 1.08, 1.5],
    sinks: [0.9, 1.3, 2.3],
    ground: { gravel: -0.5, silt: 0.5, algae: -0.2, tint: [0.34, 0.26, 0.18], deep: [0.2, 0.15, 0.11] },
    stones: 0.12,
    grass: 0.1,
    lilies: 0.5,
    weed: [0x3c5a28, 0x7f8a3a],
    shore: { sedge: 1.5, meadow: 0.5, bushes: 0.6, near: [0.8, ["birch", "spruce", "pine"]], far: [1.9, ["spruce", "pine", "spruce", "fir"]] },
    land: [0x5a5230, 0x5c6a34, 0x7c7440],
  },
  // a reservoir between wooded hills
  valley: {
    ...lake,
    shallow: 0x6d9372,
    deep: 0x15302b,
    takes: [1.3, 1, 1.12],
    sinks: [1.9, 0.8, 1.1],
    ground: { gravel: -0.08, silt: 0.12, algae: -0.06, tint: [0.46, 0.45, 0.4], deep: [0.33, 0.33, 0.29] },
    stones: 0.7,
    grass: 0.45,
    lilies: 0.12,
    shore: { sedge: 0.7, meadow: 0.8, bushes: 1, near: [0.8, ["birch", "alder", "spruce"]], far: [1.9, ["spruce", "fir", "spruce", "pine", "birch"]] },
    land: [0x6b5f42, 0x526638, 0x74743f],
  },
  // a warm, green, weedy backwater among meadows
  oxbow: {
    ...lake,
    shallow: 0x87a052,
    deep: 0x27371a,
    takes: [1.15, 0.95, 1.4],
    sinks: [1.5, 0.75, 1.6],
    ground: { gravel: -0.4, silt: 0.3, algae: 0.05, tint: [0.43, 0.4, 0.31], deep: [0.31, 0.29, 0.22] },
    stones: 0.12,
    grass: 1.1,
    lilies: 2.1,
    weed: [0x35702f, 0x8db040],
    shore: { sedge: 1.4, meadow: 1.7, bushes: 0.9, near: [1.1, ["willow", "alder", "willow"]], far: [0.35, ["alder", "birch", "willow"]] },
    land: [0x4c5a2e, 0x5f7a38, 0x86873f],
  },
  // snow melt over cobbles
  stream: {
    ...lake,
    shallow: 0x7fb5a4,
    deep: 0x2d5d59,
    takes: [1.45, 1, 0.94],
    sinks: [1.7, 0.8, 0.8],
    ground: { gravel: 0.17, silt: -0.3, algae: -0.02, tint: [0.54, 0.54, 0.51], deep: [0.45, 0.46, 0.44] },
    stones: 5,
    grass: 0.35,
    lilies: 0,
    weed: [0x2f7a38, 0x8fbf4a],
    shore: { sedge: 0.8, meadow: 1, bushes: 1.1, near: [1.2, ["alder", "birch", "spruce"]], far: [1.8, ["spruce", "fir", "spruce", "pine"]] },
    land: [0x6a6a50, 0x56703a, 0x7d7d48],
  },
  // a big silty river between low banks
  bigriver: {
    ...lake,
    shallow: 0x748468,
    deep: 0x22302a,
    takes: [1.18, 1, 1.22],
    sinks: [1.5, 0.9, 1.3],
    ground: { gravel: -0.08, silt: -0.16, algae: -0.2, tint: [0.55, 0.51, 0.42], deep: [0.38, 0.37, 0.32] },
    stones: 0.5,
    grass: 0.2,
    lilies: 0.35,
    shore: { sedge: 1, meadow: 1.3, bushes: 1.2, near: [0.9, ["willow", "willow", "alder"]], far: [0.35, ["birch", "alder", "pine"]] },
    land: [0x8a7c58, 0x62753c, 0x8d8748],
  },
  // still, murky and hemmed in
  canal: {
    ...lake,
    shallow: 0x77834f,
    deep: 0x232b16,
    takes: [1.12, 1, 1.4],
    sinks: [1.4, 0.9, 1.6],
    ground: { gravel: -0.2, silt: 0.34, algae: 0, tint: [0.38, 0.36, 0.29], deep: [0.29, 0.28, 0.23] },
    stones: 0.4,
    grass: 0.6,
    lilies: 1.2,
    weed: [0x3a6a2c, 0x86a03c],
    shore: { sedge: 0.6, meadow: 1.6, bushes: 0.5, near: [0.5, ["alder", "birch", "willow"]], far: [0.25, ["birch", "alder", "pine"]] },
    land: [0x5d5a3c, 0x647b3c, 0x86853f],
  },
};
