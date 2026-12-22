/** Fine, even grain (blue noise) for hiding the steps of marched light: neighbouring pixels differ, nothing clumps or repeats. */
import * as THREE from "three";

/** n x n values 0..255 that tile; the same every time. */
export function ditherValues(n: number): Uint8Array {
  let s = 0x9e3779b9;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // fill the emptiest spot next, over and over: each new value lands far from the ones just before it
  const R = 6;
  const kernel = new Float32Array((2 * R + 1) ** 2);
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) kernel[(y + R) * (2 * R + 1) + x + R] = Math.exp(-(x * x + y * y) / (2 * 1.9 * 1.9));
  const crowd = Float32Array.from({ length: n * n }, () => rnd() * 0.02);
  const out = new Uint8Array(n * n);
  for (let rank = 0; rank < n * n; rank++) {
    let at = 0;
    for (let i = 1; i < n * n; i++) if (crowd[i]! < crowd[at]!) at = i;
    out[at] = Math.floor((rank / (n * n)) * 256);
    const cx = at % n, cy = (at - cx) / n;
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) crowd[((cy + y + n) % n) * n + ((cx + x + n) % n)]! += kernel[(y + R) * (2 * R + 1) + x + R]!;
    crowd[at] = Infinity;
  }
  return out;
}

export function ditherTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(ditherValues(64), 64, 64, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
