import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultParams } from "../src/sim/params";
import { World, type MapShape } from "../src/sim/world";
import { seededRng } from "../src/render/ctx";
import { cardGeometry, placeShore, type ShoreKind } from "../src/render/shore";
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
