import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/sim/params";
import { World, type MapShape } from "../src/sim/world";
import { seededRng } from "../src/render/ctx";
import { cardGeometry, placeShore, type ShoreKind } from "../src/render/shore";
import { groundCoords } from "../src/render/terrain";
import { landHeight } from "../src/render/bedGrid";

const big = (map: MapShape): World => new World(defaultParams.world, 1, map, true);

describe("the shore seen in a leap", () => {
  for (const map of ["lake", "river"] as MapShape[])
    it(`${map}: everything stands on land, rooted in it; sedge at the water, bushes behind, then trees`, () => {
      const w = big(map);
      const items = placeShore(w, seededRng(1));
      expect(items.length).toBeGreaterThan(600);
      for (const t of items) {
        expect(w.edgeDist(t.x, t.z)).toBeLessThan(0);
        const sunk = w.bankY(t.x, t.z) - t.y;
        expect(sunk).toBeGreaterThanOrEqual(0);
        expect(sunk).toBeLessThan(0.6);
      }
      const from = (kinds: ShoreKind[]): number => {
        const d = items.filter((t) => kinds.includes(t.kind)).map((t) => -w.edgeDist(t.x, t.z)).sort((a, b) => a - b);
        return d[Math.floor(d.length / 2)]!;
      };
      expect(from(["sedge"])).toBeLessThan(from(["bush"]));
      expect(from(["bush"])).toBeLessThan(from(["spruce", "pine"]));
      expect(new Set(items.map((t) => t.kind)).size).toBeGreaterThanOrEqual(7);
    });

  it("a card is lit from the side it is seen from, and round like a crown", () => {
    const g = cardGeometry(0.5, [0, 0, 1, 1]);
    const p = g.attributes.position!, n = g.attributes.normal!, idx = g.index!;
    const v = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(a, i);
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)] as [number, number, number];
      const face = v(p, b).sub(v(p, a)).cross(v(p, c).sub(v(p, a))).normalize();
      for (const i of [a, b, c]) {
        expect(v(n, i).dot(face)).toBeGreaterThan(0.1); // never the dark back of a card
        expect(n.getY(i)).toBeGreaterThan(0);
        // the left edge of the crown faces left, the right one right
        const side = v(p, i).setY(0);
        expect(side.dot(v(n, i))).toBeGreaterThan(0);
      }
    }
  });
});

describe("the waterline", () => {
  it("follows the river's edge instead of the grid's squares", () => {
    const w = big("river");
    const seg = 320, e = w.size / seg;
    const at = (x: number, z: number): number => (w.depthAt(x, z) <= 0 ? landHeight(w, x, z) : -w.depthAt(x, z));
    let off = 0, count = 0;
    for (let c = 12; c < seg - 12; c++)
      for (let r = 0; r < seg; r++) {
        const x = c * e - w.size / 2, z = r * e - w.size / 2;
        const a = at(x, z), b = at(x, z + e);
        if (a > 0 === b > 0) continue;
        off += Math.abs(w.edgeDist(x, z + (e * a) / (a - b)));
        count++;
      }
    expect(count).toBeGreaterThan(400);
    expect(off / count).toBeLessThan(0.12);
  });
  it("land rises from the water without a step and joins the bank", () => {
    const w = big("lake");
    const half = w.size / 2;
    expect(landHeight(w, half + 0.01, 0)).toBeLessThan(0.05);
    expect(landHeight(w, half + 3, 0)).toBeCloseTo(w.bankY(half + 3, 0), 6);
  });
});

describe("the pattern on the bed", () => {
  it("runs down a steep river bank at its true size instead of stretching", () => {
    const w = big("river");
    const seg = 320, n = seg + 1, e = w.size / seg;
    const y = new Float32Array(n * n);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const x = c * e - w.size / 2, z = r * e - w.size / 2, d = w.depthAt(x, z);
        y[r * n + c] = d <= 0 ? landHeight(w, x, z) : -d;
      }
    const uv = groundCoords(w, y, seg);
    let steepest = 0;
    for (let c = 0; c < n; c += 3)
      for (let r = 0; r + 1 < n; r++) {
        const i = r * n + c, j = i + n;
        const real = Math.hypot(e, y[j]! - y[i]!);
        steepest = Math.max(steepest, real / e);
        expect(uv[j * 2 + 1]! - uv[i * 2 + 1]!).toBeCloseTo(real, 3);
      }
    expect(steepest).toBeGreaterThan(1.8); // seen from above it would be squeezed this much
  });
  it("is laid straight from above on the gentle lake", () => {
    const w = big("lake");
    const seg = 8, uv = groundCoords(w, new Float32Array(81), seg);
    expect(uv[0]).toBeCloseTo(-w.size / 2);
    expect(uv[1]).toBeCloseTo(-w.size / 2);
    expect(uv[160]).toBeCloseTo(w.size / 2);
    expect(uv[161]).toBeCloseTo(w.size / 2);
  });
});
