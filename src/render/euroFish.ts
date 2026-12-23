/** Anatomy and skins for the European additions that are fish (eel, ruffe, zander, burbot, asp, wels). */
import type { Anatomy } from "./fishModel";
import type { SkinSpec } from "./shaders/fishSkin.glsl";

export type EuroFish = "eel" | "ruffe" | "zander" | "burbot" | "asp" | "wels";

const bump = (u: number, peak: number, sharp = 1): number => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), sharp) * peak;

export const EURO_ANATOMY: Record<EuroFish, Anatomy> = {
  // eel: a snake. Dorsal, tail and anal fin are one continuous ribbon.
  eel: {
    body: [
      [0, 0.004, 0.004, 0.006],
      [0.03, 0.013, 0.011, 0.015],
      [0.08, 0.022, 0.02, 0.022],
      [0.2, 0.027, 0.026, 0.025],
      [0.5, 0.027, 0.026, 0.024],
      [0.75, 0.022, 0.021, 0.018],
      [0.92, 0.014, 0.014, 0.009],
      [0.98, 0.009, 0.009, 0.004],
    ],
    squareness: 2,
    gillT: 0.1,
    eye: { t: 0.04, yFrac: 0.4, r: 0.006 },
    mouth: { tEnd: 0.03, yFrac: -0.1 },
    dorsal1: { t0: 0.25, t1: 0.97, h: (u) => 0.018 * Math.min(1, 0.15 + u * 8), sweep: 0.0 },
    anal: { t0: 0.3, t1: 0.97, h: (u) => 0.016 * Math.min(1, 0.15 + u * 8), sweep: 0.0 },
    caudal: { len: 0.035, span: 0.022, fork: 0 },
    pectoral: { t: 0.11, len: 0.025 },
    pelvic: { t: 0.5, len: 0.001 },
    snake: true,
  },
  // ruffe: a small stocky perch with one long spiny dorsal and a big head
  ruffe: {
    body: [
      [0, 0.008, 0.008, 0.01],
      [0.05, 0.05, 0.038, 0.036],
      [0.12, 0.075, 0.055, 0.05],
      [0.25, 0.1, 0.075, 0.058],
      [0.4, 0.1, 0.078, 0.055],
      [0.6, 0.075, 0.06, 0.04],
      [0.75, 0.05, 0.042, 0.026],
      [0.86, 0.034, 0.03, 0.014],
    ],
    squareness: 2.2,
    gillT: 0.3,
    eye: { t: 0.12, yFrac: 0.4, r: 0.026 },
    mouth: { tEnd: 0.08, yFrac: -0.2 },
    spiny: true,
    dorsal1: { t0: 0.25, t1: 0.7, h: (u) => 0.035 + bump(u * 0.9 + 0.05, 0.06, 0.5), sweep: 0.02 },
    anal: { t0: 0.6, t1: 0.74, h: (u) => 0.02 + bump(u, 0.04, 0.6), sweep: 0.02 },
    caudal: { len: 0.14, span: 0.1, fork: 0.2 },
    pectoral: { t: 0.27, len: 0.1 },
    pelvic: { t: 0.3, len: 0.08 },
  },
  // zander: slim, pike-like with two dorsals; big glassy eye and fanged mouth
  zander: {
    body: [
      [0, 0.005, 0.005, 0.008],
      [0.04, 0.03, 0.025, 0.024],
      [0.1, 0.046, 0.04, 0.034],
      [0.2, 0.06, 0.05, 0.04],
      [0.35, 0.07, 0.058, 0.042],
      [0.5, 0.068, 0.058, 0.04],
      [0.65, 0.055, 0.048, 0.032],
      [0.78, 0.04, 0.036, 0.022],
      [0.87, 0.028, 0.026, 0.012],
    ],
    squareness: 2.3,
    gillT: 0.22,
    eye: { t: 0.1, yFrac: 0.45, r: 0.022 },
    mouth: { tEnd: 0.1, yFrac: -0.05 },
    spiny: true,
    dorsal1: { t0: 0.27, t1: 0.47, h: (u) => 0.03 + 0.05 * Math.pow(1 - u, 0.6) * Math.min(1, u * 8 + 0.4), sweep: 0.03 },
    dorsal2: { t0: 0.52, t1: 0.7, h: (u) => 0.02 + bump(u * 0.9 + 0.08, 0.04, 0.6), sweep: 0.03 },
    anal: { t0: 0.6, t1: 0.74, h: (u) => 0.02 + bump(u * 0.9 + 0.08, 0.04, 0.6), sweep: 0.025 },
    caudal: { len: 0.13, span: 0.1, fork: 0.3 },
    pectoral: { t: 0.24, len: 0.08 },
    pelvic: { t: 0.3, len: 0.075 },
  },
  // burbot: a cod-like eel: long low body, long second dorsal and anal fins, round tail, chin barbel
  burbot: {
    body: [
      [0, 0.006, 0.006, 0.012],
      [0.04, 0.026, 0.02, 0.034],
      [0.1, 0.04, 0.034, 0.05],
      [0.2, 0.05, 0.044, 0.05],
      [0.4, 0.05, 0.044, 0.042],
      [0.6, 0.044, 0.04, 0.032],
      [0.8, 0.032, 0.03, 0.02],
      [0.92, 0.02, 0.02, 0.01],
    ],
    squareness: 2.2,
    gillT: 0.18,
    eye: { t: 0.08, yFrac: 0.5, r: 0.011 },
    mouth: { tEnd: 0.085, yFrac: -0.1 },
    dorsal1: { t0: 0.25, t1: 0.35, h: (u) => 0.02 + bump(u, 0.025), sweep: 0.0 },
    dorsal2: { t0: 0.38, t1: 0.94, h: (u) => 0.03 + bump(u * 0.9, 0.025, 0.5), sweep: 0.0 },
    anal: { t0: 0.45, t1: 0.94, h: (u) => 0.025 + bump(u * 0.9, 0.022, 0.5), sweep: 0.0 },
    caudal: { len: 0.07, span: 0.08, fork: 0 },
    pectoral: { t: 0.2, len: 0.09 },
    pelvic: { t: 0.2, len: 0.06 },
    // one long whisker on the chin and a short one at each nostril
    barbels: [
      { t: 0.035, yFrac: -0.98, side: 0, len: 0.05, dir: [0.35, -1, 0], r: 0.0036 },
      { t: 0.018, yFrac: 0.7, side: 0.55, len: 0.018, dir: [0.7, 0.7, 0.4], r: 0.0022 },
    ],
  },
  // asp: a slim silver chub with a sharply forked tail and an oversized, upturned mouth
  asp: {
    body: [
      [0, 0.005, 0.005, 0.008],
      [0.04, 0.029, 0.03, 0.021],
      [0.1, 0.045, 0.044, 0.03],
      [0.2, 0.062, 0.062, 0.038],
      [0.35, 0.07, 0.07, 0.04],
      [0.5, 0.066, 0.068, 0.038],
      [0.65, 0.052, 0.054, 0.03],
      [0.78, 0.036, 0.036, 0.02],
      [0.86, 0.026, 0.026, 0.01],
    ],
    squareness: 2,
    gillT: 0.22,
    eye: { t: 0.085, yFrac: 0.35, r: 0.017 },
    mouth: { tEnd: 0.1, yFrac: 0.3 },
    dorsal1: { t0: 0.42, t1: 0.54, h: (u) => 0.02 + 0.06 * Math.pow(1 - u, 0.9) * Math.min(1, u * 6 + 0.3), sweep: 0.04 },
    anal: { t0: 0.6, t1: 0.74, h: (u) => 0.015 + 0.05 * Math.pow(1 - u, 0.9) * Math.min(1, u * 6 + 0.3), sweep: 0.03 },
    caudal: { len: 0.17, span: 0.15, fork: 0.75 },
    pectoral: { t: 0.23, len: 0.09 },
    pelvic: { t: 0.43, len: 0.075 },
  },
  // wels catfish: huge flat head, wide mouth, long anal fin, tiny dorsal, paddle tail
  wels: {
    body: [
      [0, 0.01, 0.012, 0.02],
      [0.04, 0.03, 0.026, 0.065],
      [0.1, 0.05, 0.04, 0.085],
      [0.2, 0.065, 0.055, 0.075],
      [0.35, 0.07, 0.06, 0.06],
      [0.5, 0.06, 0.055, 0.045],
      [0.65, 0.048, 0.044, 0.032],
      [0.8, 0.036, 0.034, 0.02],
      [0.9, 0.028, 0.027, 0.012],
    ],
    squareness: 2,
    gillT: 0.2,
    eye: { t: 0.07, yFrac: 0.55, r: 0.007 },
    mouth: { tEnd: 0.12, yFrac: -0.05 },
    dorsal1: { t0: 0.22, t1: 0.27, h: (u) => 0.015 + bump(u, 0.012), sweep: 0.0 },
    anal: { t0: 0.38, t1: 0.92, h: (u) => 0.025 + bump(u * 0.9, 0.025, 0.5), sweep: 0.0 },
    caudal: { len: 0.09, span: 0.062, fork: 0 },
    pectoral: { t: 0.2, len: 0.09 },
    pelvic: { t: 0.42, len: 0.05 },
    // two long feelers from the upper jaw, four short ones under the chin
    barbels: [
      { t: 0.03, yFrac: 0.25, side: 1, len: 0.2, dir: [0.75, 0.3, 0.75], r: 0.0056 },
      { t: 0.045, yFrac: -0.8, side: 0.95, len: 0.06, dir: [0.2, -0.8, 0.5], r: 0.0036 },
      { t: 0.03, yFrac: -0.9, side: 0.55, len: 0.045, dir: [0.35, -0.9, 0.25], r: 0.0032 },
    ],
  },
};

const plain = { pattern: "none" as const, patternColor: "#000000", patternCount: 0 };

export const EURO_SKINS: Record<EuroFish, SkinSpec> = {
  // eel: dark above, brassy below, with a fairly sharp line between; slime makes it the glossiest fish here
  eel: { back: "#1c2414", flank: "#5a5626", belly: "#dccb78", fins: ["#252a1a", "#252a1a", "#5a5630", "#252a1a", "#4a4a28", "#4a4a28"], iris: "#c0a850", ...plain, counterShade: [0.3, 0.46, 0.5, 0.7], scalesAlong: 140, scalesAround: 8, scaleContrast: 0.05, metal: 0.08, rough: 0.2, lateralSag: 0, sheen: 0.55, finSolid: 0.95 },
  ruffe: { back: "#4a4826", flank: "#978c48", belly: "#dcd6ac", fins: ["#7c754a", "#7c754a", "#968c50", "#857e4c", "#a39858", "#a39858"], iris: "#7a5a90", pattern: "freckles", patternColor: "#241f10", patternCount: 46, finSpots: "#2a2412", scalesAlong: 40, scalesAround: 14, scaleContrast: 0.5, metal: 0.18, rough: 0.42, lateralSag: -0.03, sheen: 0.18 },
  // zander: broken bars on a pale brassy flank, a glassy eye, spotted dorsal fins
  zander: { back: "#34442f", flank: "#a09468", belly: "#eeeede", fins: ["#7e7c62", "#7e7c62", "#aaa890", "#85836c", "#a0987a", "#b3a988"], iris: "#bfc4a0", pattern: "brokenBars", patternColor: "#273322", patternCount: 9, finSpots: "#25281c", scalesAlong: 70, scalesAround: 22, scaleContrast: 0.55, metal: 0.3, rough: 0.32, lateralSag: -0.02, sheen: 0.28, teeth: true },
  burbot: { back: "#4a3f1c", flank: "#8c7a38", belly: "#d3c792", fins: ["#5c5026", "#5c5026", "#75683a", "#5c5026", "#80703a", "#a39660"], iris: "#b89a40", pattern: "marble", patternColor: "#1c1608", patternCount: 44, scalesAlong: 120, scalesAround: 14, scaleContrast: 0.05, metal: 0.03, rough: 0.36, lateralSag: 0, sheen: 0.25, finSolid: 0.92 },
  asp: { back: "#2b444e", flank: "#bccacd", belly: "#f3f4f0", fins: ["#6a6a66", "#6a6a66", "#b0a49c", "#4a5256", "#b4b4ae", "#c0a89c"], iris: "#e4dfae", ...plain, scalesAlong: 62, scalesAround: 19, scaleContrast: 0.75, metal: 0.82, rough: 0.22, lateralSag: 0.05, sheen: 0.6 },
  // wels: scaleless, near black above, pale clouds on the flank
  wels: { back: "#14180f", flank: "#3c3f28", belly: "#d8d1b2", fins: ["#24261a", "#24261a", "#45452f", "#24261a", "#3a3a28", "#5a573e"], iris: "#a89a48", pattern: "marble", patternColor: "#5c5a38", patternCount: 38, scalesAlong: 160, scalesAround: 12, scaleContrast: 0, metal: 0.04, rough: 0.27, lateralSag: 0, sheen: 0.38, finSolid: 0.95 },
};
