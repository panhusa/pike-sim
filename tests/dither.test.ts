import { describe, expect, it } from "vitest";
import { ditherValues } from "../src/render/dither";

describe("dither grain", () => {
  const n = 64;
  const d = ditherValues(n);
  const mean = (f: (x: number, y: number) => number): number => {
    let s = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) s += f(x, y);
    return s / (n * n);
  };
  const at = (x: number, y: number): number => d[((y + n) % n) * n + ((x + n) % n)]! / 255 - 0.5;
  const corr = (dx: number, dy: number): number => mean((x, y) => at(x, y) * at(x + dx, y + dy)) / mean((x, y) => at(x, y) ** 2);
  it("uses every level equally", () => {
    const h = new Array(8).fill(0);
    for (const v of d) h[Math.min(7, v >> 5)]++;
    for (const c of h) expect(Math.abs(c - 512)).toBeLessThan(20);
  });
  it("neighbours differ, so it reads as fine grain and not as clumps", () => {
    for (const [x, y] of [[1, 0], [0, 1], [1, 1], [-1, 1]] as const) expect(corr(x, y)).toBeLessThan(-0.02);
  });
  it("has no rows, columns or weave: farther pixels are unrelated", () => {
    for (let dy = 0; dy < 12; dy++) for (let dx = -12; dx < 12; dx++) if (Math.hypot(dx, dy) > 3) expect(Math.abs(corr(dx, dy)), `${dx},${dy}`).toBeLessThan(0.12);
  });
});
