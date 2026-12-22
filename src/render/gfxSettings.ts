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

/** One step down (Ultra, High, Low) when the user has not picked a quality and the measured fps is poor. */
export function autoQuality(s: GfxSettings, avgFps: number): GfxSettings {
  return !s.qualityChosen && avgFps < 40 ? { ...s, quality: s.quality === "ultra" ? "high" : "low" } : s;
}

/** Starting settings unless the user already chose a quality: touch devices begin on low, the rest on ultra. */
export function initialGfx(stored: GfxSettings, coarsePointer: boolean): GfxSettings {
  return stored.qualityChosen ? stored : { ...stored, quality: coarsePointer ? "low" : "ultra" };
}

/**
 * Shader variants to compile before the first play frame: only what the current quality draws. High draws the scene
 * into the post chain's target and Low straight to the canvas, which three.js compiles as different programs.
 */
export function warmTargets(s: GfxSettings): { post: boolean; screen: boolean } {
  const high = usesPost(s.quality);
  return { post: high, screen: !high };
}

/** While the automatic drop to Low is still possible, Low's canvas variants are compiled in the background after play starts. */
export function backgroundWarm(s: GfxSettings): boolean {
  return s.quality === "high" && !s.qualityChosen;
}

/** A prewarm stage may still run: the scene is alive and play has not already started without it (timeout). */
export function warmMayContinue(state: { disposed: boolean; abandoned: boolean }): boolean {
  return !state.disposed && !state.abandoned;
}
