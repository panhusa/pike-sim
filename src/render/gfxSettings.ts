export type GfxStyle = "realistic" | "stylised";
export type GfxQuality = "ultra" | "high" | "low";
/** Best first: the automatic drop goes down one step at a time. */
export const QUALITIES: readonly GfxQuality[] = ["ultra", "high", "low"];
/** High and Ultra draw through the post chain. */
export const usesPost = (q: GfxQuality): boolean => q !== "low";
export interface GfxSettings {
  style: GfxStyle;
  quality: GfxQuality;
  /** true once the user picked a quality explicitly; disables the automatic drop to low */
  qualityChosen: boolean;
}

export const DEFAULT_GFX: Readonly<GfxSettings> = Object.freeze({ style: "realistic", quality: "high", qualityChosen: false });
const KEY = "pike.gfx.v1";

/** Stored settings, or DEFAULT_GFX when storage is missing, blocked, corrupt or holds unknown values. */
export function loadGfx(storage: Storage | null): GfxSettings {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return { ...DEFAULT_GFX };
    const o = JSON.parse(raw) as Partial<GfxSettings> | null;
    if (!o || typeof o !== "object") return { ...DEFAULT_GFX };
    if ((o.style !== "realistic" && o.style !== "stylised") || !QUALITIES.includes(o.quality as GfxQuality)) return { ...DEFAULT_GFX };
    return { style: o.style, quality: o.quality as GfxQuality, qualityChosen: o.qualityChosen === true };
  } catch {
    return { ...DEFAULT_GFX };
  }
}

export function saveGfx(storage: Storage | null, s: GfxSettings): boolean {
  try {
    if (!storage) return false;
    storage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

const rank = (q: GfxQuality): number => QUALITIES.indexOf(q);

/** A lower quality when the user has not picked one and the picture is not smooth: one step down, or straight to Low when it crawls. */
export function autoQuality(s: GfxSettings, avgFps: number): GfxSettings {
  if (s.qualityChosen || avgFps >= 45) return s;
  return { ...s, quality: s.quality === "ultra" && avgFps >= 25 ? "high" : "low" };
}

/** The graphics driver gave up and started again during play: one step down, unless the player picked the quality. */
export const afterReset = (s: GfxSettings): GfxSettings => (s.qualityChosen ? s : { ...s, quality: QUALITIES[Math.min(QUALITIES.length - 1, rank(s.quality) + 1)]! });

/** The player's own choice is far too slow here: nothing is changed behind their back, but they are told. */
export const slowByChoice = (s: GfxSettings, avgFps: number): boolean => s.qualityChosen && s.quality !== "low" && avgFps < 25;

const AUTO_KEY = "pike.gfx.auto.v1";
/** How long the result of an automatic drop is remembered: a machine that was only busy gets another chance. */
export const AUTO_KEEP_MS = 7 * 24 * 3600 * 1000;

/** Remember where the automatic drop ended, so the next visit starts there instead of stuttering down again. */
export function rememberAuto(storage: Storage | null, quality: GfxQuality, nowMs: number): void {
  try {
    storage?.setItem(AUTO_KEY, JSON.stringify({ quality, at: nowMs }));
  } catch {
    /* blocked or full: measured again next time */
  }
}

function recallAuto(storage: Storage | null, nowMs: number): GfxQuality | null {
  try {
    const o = JSON.parse(storage?.getItem(AUTO_KEY) ?? "null") as { quality?: GfxQuality; at?: number } | null;
    return o && QUALITIES.includes(o.quality!) && nowMs - (o.at ?? 0) <= AUTO_KEEP_MS ? o.quality! : null;
  } catch {
    return null;
  }
}

/**
 * The best quality to try unless the user already chose one: Low on touch devices, else Ultra, or where the last
 * automatic drop ended. pickStart() may still lower it.
 */
export function initialGfx(stored: GfxSettings, coarsePointer: boolean, storage: Storage | null = null, nowMs = Date.now()): GfxSettings {
  if (stored.qualityChosen) return stored;
  return { ...stored, quality: coarsePointer ? "low" : (recallAuto(storage, nowMs) ?? "ultra") };
}

/** Device pixel ratio for a quality: high and ultra cap at 2, low at 1 (a sub-1 display is never upscaled). */
export function pixelRatioFor(q: GfxQuality, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, q === "low" ? 1 : 2);
}

/** Shader error reports hold everything up for seconds while a driver compiles: only for whoever asks (?debug=1) and in development. */
export const checkShaders = (search: string, dev: boolean): boolean => dev || new URLSearchParams(search).get("debug") === "1";

/** What measureGpu() gives on an Intel HD 4400 (a 2013 laptop chip), the machine FRAME_MS was measured on. */
export const GPU_REFERENCE_MS = 7.5;
/** Milliseconds a frame takes on that chip: a part per frame, and a part per million pixels. */
const FRAME_MS: Record<GfxQuality, { frame: number; mpx: number }> = {
  ultra: { frame: 56, mpx: 50 },
  high: { frame: 54, mpx: 44 },
  low: { frame: 20, mpx: 15 },
};
/** The start may be a little under 60 fps: the resolution follows during play. */
const START_MS = 20;
/** A quality is worth having from this share of the full resolution on: High a little soft still beats a sharp Low. */
const WORTH_FROM: Record<GfxQuality, number> = { ultra: 1, high: 0.75, low: 0 };
/** The fewest pixels a canvas of `mpx` million CSS pixels is drawn with: half the resolution, more on a small phone screen. */
export const minPixelRatio = (mpx: number): number => Math.min(1, Math.max(0.5, Math.sqrt(0.2 / mpx)));

/**
 * Quality and pixel ratio to start with, from the measured GPU time (measureGpu, null when unknown), the canvas size in
 * millions of CSS pixels and the screen's pixel ratio. Never above the quality in `s`; a chosen quality is kept.
 */
export function pickStart(s: GfxSettings, gpuMs: number | null, mpx: number, devicePixelRatio: number): { quality: GfxQuality; ratio: number } {
  const top = (q: GfxQuality): number => pixelRatioFor(q, devicePixelRatio);
  if (gpuMs === null) return { quality: s.quality, ratio: top(s.quality) };
  const slower = gpuMs / GPU_REFERENCE_MS;
  const time = (q: GfxQuality, ratio: number): number => slower * (FRAME_MS[q].frame + FRAME_MS[q].mpx * mpx * ratio * ratio);
  const quality = s.qualityChosen ? s.quality : (QUALITIES.slice(rank(s.quality)).find((q) => time(q, Math.min(1, top(q)) * WORTH_FROM[q]) <= START_MS) ?? "low");
  const room = (START_MS / slower - FRAME_MS[quality].frame) / (FRAME_MS[quality].mpx * mpx);
  return { quality, ratio: Math.min(top(quality), Math.max(minPixelRatio(mpx), Math.sqrt(Math.max(0, room)))) };
}

/**
 * Shader variants to compile before the first play frame: only what the current quality draws. High draws the scene
 * into the post chain's target and Low straight to the canvas, which three.js compiles as different programs.
 */
export function warmTargets(s: GfxSettings): { post: boolean; screen: boolean } {
  const high = usesPost(s.quality);
  return { post: high, screen: !high };
}

/** A prewarm stage may still run: the scene is alive and play has not already started without it (timeout). */
export function warmMayContinue(state: { disposed: boolean; abandoned: boolean }): boolean {
  return !state.disposed && !state.abandoned;
}
