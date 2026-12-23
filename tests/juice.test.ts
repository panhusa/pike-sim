import { describe, expect, it } from "vitest";
import { LayerFade } from "../src/ui/layerFade";

const layer = (): { style: { opacity: string; visibility: string }; writes: () => number } => {
  let n = 0;
  const kept: Record<string, string> = { opacity: "", visibility: "" };
  const style = Object.defineProperties({}, Object.fromEntries(Object.keys(kept).map((k) => [k, { get: () => kept[k], set: (v: string) => (n++, (kept[k] = v)) }]))) as { opacity: string; visibility: string };
  return { style, writes: () => n };
};

describe("LayerFade", () => {
  it("hides a full-screen layer that shows nothing, so the browser does not draw it", () => {
    const l = layer(), f = new LayerFade(l);
    f.set(0);
    expect(l.style.visibility).toBe("hidden");
    f.set(0.6);
    expect(l.style.visibility).toBe("visible");
    expect(Number(l.style.opacity)).toBeCloseTo(0.6);
  });
  it("leaves the page alone while the value barely moves", () => {
    const l = layer(), f = new LayerFade(l);
    f.set(0.5);
    const before = l.writes();
    for (let i = 0; i < 60; i++) f.set(0.5 + Math.sin(i) * 0.005);
    expect(l.writes()).toBe(before);
  });
  it("takes odd values", () => {
    const l = layer(), f = new LayerFade(l);
    f.set(7);
    expect(l.style.opacity).toBe("1");
    f.set(NaN);
    expect(l.style.visibility).toBe("hidden");
  });
});
