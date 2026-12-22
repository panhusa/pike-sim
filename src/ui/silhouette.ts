/** Species silhouettes for the picker, drawn from the game's own models: fish from the side, crawlers from above. */
import { crustaceanGeometryFor } from "../render/crustacean";
import { buildFishModel, DETAIL } from "../render/fishModel";
import type { FishSpecies } from "../render/shaders/fishSkin.glsl";
import { skinOf, speciesOf } from "../species/profiles";

export interface Silhouette {
  url: string;
  /** width / height */
  aspect: number;
}
const cache = new Map<string, Silhouette>();
const WIDTH = 220;

export function silhouetteOf(id: string): Silhouette {
  const had = cache.get(id);
  if (had) return had;
  const walker = speciesOf(id).locomotion === "walker";
  const skin = skinOf(id);
  const g = walker ? crustaceanGeometryFor(skin, "near") : buildFishModel(skin as FishSpecies, DETAIL.low);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.attributes.position!;
  const up = (i: number): number => (walker ? -pos.getZ(i) : pos.getY(i));
  const [lo, hi] = walker ? [-max.z, -min.z] : [min.y, max.y];
  const k = (WIDTH - 4) / (max.x - min.x);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = Math.ceil((hi - lo) * k) + 4;
  const c = canvas.getContext("2d");
  if (c) {
    c.fillStyle = c.strokeStyle = "#000";
    c.lineWidth = 1; // closes the hairlines between triangles
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      c.beginPath(); // one by one: in a single path the near and far side of the body would cancel out
      for (let j = 0; j < 3; j++) {
        const v = idx.getX(i + j);
        const x = 2 + (pos.getX(v) - min.x) * k, y = 2 + (hi - up(v)) * k;
        if (j === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.fill();
      c.stroke();
    }
  }
  g.dispose();
  const out = { url: canvas.toDataURL(), aspect: canvas.width / canvas.height };
  cache.set(id, out);
  return out;
}
