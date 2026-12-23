import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BOAT_SHADOW_REACH_M, MAX_SHADOWS, MIN_SHADOW_CM, SHADOW_REACH_M, boatShadow, buildShadows, plantShadows, fishShadow, logShadows, shadowHalfM, shadowStrength, sunShadows } from "../src/render/shadows";
import { smoothShadowPars } from "../src/render/shaders/shadow.glsl";
import { createWaterUniforms } from "../src/render/water";
import { seededRng, type RenderCtx } from "../src/render/ctx";
import type { GfxSettings } from "../src/render/gfxSettings";
import { Simulation } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams } from "../src/sim/params";
import { startLengthCm } from "../src/sim/nursery";

function makeCtx(quality: GfxSettings["quality"], style: GfxSettings["style"] = "stylised"): { ctx: RenderCtx; sim: Simulation } {
  const settings = { ...presetSettings("natural", "permadeath", defaultParams), map: "lake" as const, chill: true, big: true, growthMul: 1, startCm: 22 };
  const sim = new Simulation({ seed: 7, settings });
  sim.addPlayer(startLengthCm(settings, sim.p));
  const ctx: RenderCtx = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: {} as THREE.WebGLRenderer,
    sim,
    gfx: { style, quality, qualityChosen: true },
    uTime: { value: 0 },
    water: createWaterUniforms(sim.world.maxDepth),
    rng: (salt) => seededRng(sim.seed * 2654435761 + salt),
  };
  return { ctx, sim };
}

describe("shadowStrength", () => {
  it("is darkest on the bed, fades with height and vanishes at the reach", () => {
    const s0 = shadowStrength(0, 1);
    expect(s0).toBeGreaterThan(0.3);
    expect(shadowStrength(1, 1)).toBeLessThan(s0);
    expect(shadowStrength(SHADOW_REACH_M, 1)).toBe(0);
    expect(shadowStrength(SHADOW_REACH_M + 3, 1)).toBe(0);
  });
  it("follows the light: none at night, clamped above 1", () => {
    expect(shadowStrength(0.5, 0)).toBe(0);
    expect(shadowStrength(0.5, 0.5)).toBeCloseTo(shadowStrength(0.5, 1) / 2, 6);
    expect(shadowStrength(0.5, 5)).toBe(shadowStrength(0.5, 1));
  });
  it("the boat reaches further than a fish", () => {
    expect(BOAT_SHADOW_REACH_M).toBeGreaterThan(SHADOW_REACH_M);
  });
});

describe("fishShadow", () => {
  const { sim } = makeCtx("high");
  const w = sim.world;
  const bed = w.bottomY(0, 0);
  it("sits just above the bed, under the fish", () => {
    const s = fishShadow(w, { x: 0, y: bed + 0.5, z: 0 }, 0.3, 40, 1)!;
    expect(s).not.toBeNull();
    expect(s.x).toBe(0);
    expect(s.z).toBe(0);
    expect(s.y).toBeGreaterThan(bed);
    expect(s.y).toBeLessThan(bed + 0.1);
    expect(s.yaw).toBe(0.3);
    expect(s.len).toBeGreaterThan(s.wid);
  });
  it("is sharper and darker nearer the bed", () => {
    const low = fishShadow(w, { x: 0, y: bed + 0.2, z: 0 }, 0, 40, 1)!;
    const high = fishShadow(w, { x: 0, y: bed + 3, z: 0 }, 0, 40, 1)!;
    expect(low.strength).toBeGreaterThan(high.strength);
    expect(high.len).toBeGreaterThan(low.len);
  });
  it("is null for larvae, high fish, leaping fish and at night", () => {
    expect(fishShadow(w, { x: 0, y: bed + 0.3, z: 0 }, 0, MIN_SHADOW_CM - 0.5, 1)).toBeNull();
    expect(fishShadow(w, { x: 0, y: bed + SHADOW_REACH_M + 1, z: 0 }, 0, 40, 1)).toBeNull();
    expect(fishShadow(w, { x: 0, y: 0.4, z: 0 }, 0, 40, 1)).toBeNull();
    expect(fishShadow(w, { x: 0, y: bed + 0.3, z: 0 }, 0, 40, 0)).toBeNull();
  });
});

describe("log and boat shadows", () => {
  const { sim } = makeCtx("high");
  it("one per log, long axis along the log", () => {
    const spots = logShadows(sim.world);
    expect(spots.length).toBe(sim.world.logs.length);
    spots.forEach((s, i) => {
      const l = sim.world.logs[i]!;
      expect(s.yaw).toBe(l.yaw);
      expect(s.len).toBeGreaterThan(l.length);
      expect(s.strength).toBeGreaterThan(0);
    });
  });
  it("boat shadow is strong in the shallows and nearly gone over deep water", () => {
    const w = sim.world;
    const shallow = boatShadow(w, w.size * 0.45, 0, 0, 1)!;
    expect(shallow.strength).toBeGreaterThan(0.2);
    const deep = boatShadow(w, 0, 0, 0, 1);
    expect(deep === null || deep.strength < shallow.strength / 5).toBe(true);
    expect(boatShadow(w, w.size * 0.45, 0, 0, 0)).toBeNull();
  });
});

describe("plantShadows", () => {
  const { sim } = makeCtx("high");
  it("one round, soft patch per reed bed and weed bed, lighter than a body", () => {
    const w = sim.world;
    const spots = plantShadows(w);
    expect(spots.length).toBe(w.reeds.length + w.weeds.length);
    for (const s of spots) {
      expect(s.len).toBe(s.wid);
      expect(s.strength).toBeGreaterThan(0);
      expect(s.strength).toBeLessThanOrEqual(0.3);
    }
  });
});

describe("buildShadows", () => {
  const env = { light: 1 };
  it("builds nothing on Low", () => {
    const { ctx } = makeCtx("low");
    const sh = buildShadows(ctx);
    expect(ctx.scene.children.length).toBe(0);
    sh.update(env);
    sh.dispose();
  });
  it("draws one instance per visible caster on High and cleans up", () => {
    const { ctx, sim } = makeCtx("high");
    const sh = buildShadows(ctx);
    const mesh = ctx.scene.getObjectByName("bed shadows") as THREE.InstancedMesh;
    expect(mesh).toBeDefined();
    sh.update(env);
    expect(mesh.count).toBeGreaterThan(0);
    expect(mesh.count).toBeLessThanOrEqual(MAX_SHADOWS);
    expect(mesh.count).toBeGreaterThanOrEqual(sim.world.logs.length + sim.world.reeds.length);
    sh.update({ light: 0 });
    expect(mesh.count).toBe(0); // no light, no shadows
    sh.dispose();
    expect(ctx.scene.getObjectByName("bed shadows")).toBeUndefined();
  });
  it("leaves the realistic look to the sun's shadow map: never both kinds of shadow", () => {
    for (const q of ["high", "ultra"] as const) {
      const { ctx } = makeCtx(q, "realistic");
      expect(sunShadows(ctx.gfx)).toBe(true);
      buildShadows(ctx).update(env);
      expect(ctx.scene.getObjectByName("bed shadows")).toBeUndefined();
      expect(sunShadows(makeCtx(q).ctx.gfx)).toBe(false);
    }
    expect(sunShadows(makeCtx("low", "realistic").ctx.gfx)).toBe(false);
  });
  it("culls casters beyond the view radius", () => {
    const { ctx } = makeCtx("high");
    const sh = buildShadows(ctx);
    const mesh = ctx.scene.getObjectByName("bed shadows") as THREE.InstancedMesh;
    sh.update(env);
    const all = mesh.count;
    sh.update(env, { x: 1e6, z: 1e6, radius: 10 });
    expect(mesh.count).toBe(0);
    expect(all).toBeGreaterThan(0);
    sh.dispose();
  });
});

describe("sun shadows", () => {
  it("are smoothed without the per-pixel dots three.js leaves in a wide soft edge", () => {
    const three = THREE.ShaderChunk.shadowmap_pars_fragment;
    const sunPart = (chunk: string): string => chunk.slice(chunk.indexOf("float getShadow("), chunk.indexOf("float getShadow(") + 1800); // lamps with a cube map come later
    expect(sunPart(three)).toContain("interleavedGradientNoise( gl_FragCoord.xy )"); // what is replaced is still there in this version
    expect(sunPart(smoothShadowPars)).not.toContain("interleavedGradientNoise( gl_FragCoord.xy )");
    expect(smoothShadowPars.split("float getShadow(").length).toBe(three.split("float getShadow(").length);
    expect((smoothShadowPars.match(/[{}]/g) ?? []).length % 2).toBe(0);
  });
  it("cover less water, and so are finer, round a tiny fish", () => {
    expect(shadowHalfM(60)).toBe(13);
    expect(shadowHalfM(22)).toBe(13);
    expect(shadowHalfM(1.2)).toBeLessThan(6);
    const steps = new Set(Array.from({ length: 300 }, (_, i) => shadowHalfM(1 + i * 0.1)));
    expect(steps.size).toBeLessThanOrEqual(4); // in a few steps: each change moves every shadow edge a little
    for (let cm = 1; cm < 60; cm += 0.5) expect(shadowHalfM(cm + 0.5)).toBeGreaterThanOrEqual(shadowHalfM(cm));
  });
});
