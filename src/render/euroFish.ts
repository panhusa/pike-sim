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
      [0.03, 0.012, 0.01, 0.014],
      [0.08, 0.016, 0.014, 0.016],
      [0.2, 0.017, 0.016, 0.016],
      [0.5, 0.017, 0.016, 0.016],
      [0.75, 0.015, 0.014, 0.014],
      [0.92, 0.01, 0.01, 0.009],
      [0.98, 0.005, 0.005, 0.004],
    ],
    squareness: 2,
    gillT: 0.1,
    eye: { t: 0.04, yFrac: 0.4, r: 0.006 },
    mouth: { tEnd: 0.03, yFrac: -0.1 },
    dorsal1: { t0: 0.25, t1: 0.97, h: (u) => 0.012 + 0.006 * (1 - u), sweep: 0.0 },
    anal: { t0: 0.3, t1: 0.97, h: (u) => 0.01 + 0.005 * (1 - u), sweep: 0.0 },
    caudal: { len: 0.02, span: 0.02, fork: 0 },
    pectoral: { t: 0.11, len: 0.025 },
    pelvic: { t: 0.5, len: 0.001 },
  },
  // ruffe: a small stocky perch with one long spiny dorsal and a big head
  ruffe: {
    body: [
      [0, 0.008, 0.008, 0.01],
      [0.05, 0.04, 0.03, 0.03],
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
      [0.04, 0.026, 0.02, 0.02],
      [0.1, 0.043, 0.036, 0.032],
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
  },
  // asp: a slim silver chub with a sharply forked tail and an oversized, upturned mouth
  asp: {
    body: [
      [0, 0.005, 0.005, 0.008],
      [0.04, 0.024, 0.024, 0.018],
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
    caudal: { len: 0.07, span: 0.07, fork: 0 },
    pectoral: { t: 0.2, len: 0.07 },
    pelvic: { t: 0.42, len: 0.045 },
  },
};

const plain = { pattern: "none" as const, patternColor: "#000000", patternCount: 0 };

export const EURO_SKINS: Record<EuroFish, SkinSpec> = {
  eel: { back: "#1f2a1a", flank: "#4a4a22", belly: "#d8c870", fins: ["#252a1a", "#252a1a", "#3a3a20", "#252a1a", "#4a4a28", "#4a4a28"], iris: "#a8a068", ...plain, scalesAlong: 140, scalesAround: 8, scaleContrast: 0.05, metal: 0.05, rough: 0.35, lateralSag: 0, sheen: 0.3 },
  ruffe: { back: "#4a4a28", flank: "#8c8444", belly: "#d6cfa0", fins: ["#6e6a40", "#6e6a40", "#8c8444", "#7a7444", "#9a9050", "#9a9050"], iris: "#c8a050", pattern: "spots", patternColor: "#2a2814", patternCount: 30, scalesAlong: 40, scalesAround: 14, scaleContrast: 0.4, metal: 0.1, rough: 0.5, lateralSag: 0, sheen: 0.12 },
  zander: { back: "#3a4a3c", flank: "#8e9a78", belly: "#e8e8d8", fins: ["#6a6a58", "#6a6a58", "#a8a690", "#7a7a68", "#b8b098", "#b8b098"], iris: "#d8dccc", pattern: "bars", patternColor: "#2a362a", patternCount: 7, scalesAlong: 70, scalesAround: 20, scaleContrast: 0.45, metal: 0.25, rough: 0.35, lateralSag: 0, sheen: 0.25 },
  burbot: { back: "#3a3418", flank: "#7a6c30", belly: "#c8bc80", fins: ["#4a4220", "#4a4220", "#5a5028", "#4a4220", "#6a5c30", "#6a5c30"], iris: "#b89a40", pattern: "spots", patternColor: "#201a0a", patternCount: 24, scalesAlong: 120, scalesAround: 14, scaleContrast: 0.05, metal: 0.03, rough: 0.55, lateralSag: 0, sheen: 0.1 },
  asp: { back: "#2e4650", flank: "#b8c4c8", belly: "#f0f0ec", fins: ["#6a6a66", "#6a6a66", "#a8b0b4", "#4a5256", "#a8b0b4", "#a8b0b4"], iris: "#e0e0d0", ...plain, scalesAlong: 56, scalesAround: 17, scaleContrast: 0.7, metal: 0.8, rough: 0.25, lateralSag: 0.05, sheen: 0.6 },
  wels: { back: "#1a1e16", flank: "#4a4c34", belly: "#cfc9a8", fins: ["#26281c", "#26281c", "#3a3c2a", "#26281c", "#3a3c2a", "#3a3c2a"], iris: "#6a6a40", pattern: "spots", patternColor: "#12140e", patternCount: 36, scalesAlong: 160, scalesAround: 12, scaleContrast: 0.02, metal: 0.03, rough: 0.4, lateralSag: 0, sheen: 0.18 },
};
