import { describe, expect, it } from "vitest";
import { AUTO_KEEP_MS, DEFAULT_GFX, GPU_REFERENCE_MS, autoQuality, afterReset, checkShaders, initialGfx, slowByChoice, minPixelRatio, pickStart, rememberAuto, loadGfx, saveGfx, warmTargets, warmMayContinue, type GfxSettings } from "../src/render/gfxSettings";
import { volumeFragment } from "../src/render/shaders/volume.glsl";
import { sustainedMs } from "../src/render/gpuTest";
import { CAMERA_MODES, CameraRig, type CameraMode } from "../src/render/camera";
import { drawnBedY } from "../src/render/bedGrid";
import { absorptionColor, applyCaustics, bandDepth, causticStrength, goldenHour, refractedSun, sunDirection, waterLook } from "../src/render/water";
import { nearFade, plantCounts, tuftCount } from "../src/render/plants";
import * as THREE from "three";
import { SKINS, applyFishSkin, type FishSpecies } from "../src/render/fish";
import { crustaceanGeometryFor, LIMB, LOOKS } from "../src/render/crustacean";
import { ANATOMY, DETAIL, FIN, buildFishModel, profile } from "../src/render/fishModel";
import { World } from "../src/sim/world";
import { defaultParams } from "../src/sim/params";
import { burstsFromEvents, particleCounts } from "../src/render/particles";
import type { SimEvent } from "../src/sim/simulation";
import { gradeFor, pixelRatioFor } from "../src/render/post";
import { shaftCount, STYLISED_BANDS } from "../src/render/water";
import { buildShafts, buildWater, createWaterUniforms } from "../src/render/water";
import { CULL_STEP, GridCull, InstanceCull, cullView, fogCullRadius, inAirWedge, seenFromAir, trianglesOf } from "../src/render/cull";
import { FISH_LOD_NEAR_M, buildFish, fishLod } from "../src/render/fish";
import { buildPlants, plantModels } from "../src/render/plants";
import { buildTerrain } from "../src/render/terrain";
import { buildExtras } from "../src/render/extras";
import { buildAbove } from "../src/render/above";
import { outlineMaterial, setOutlinesVisible } from "../src/render/outline";
import { seededRng, type RenderCtx } from "../src/render/ctx";
import { Simulation, placePlayerNearPrey } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { placeInWeedBed, startLengthCm } from "../src/sim/nursery";
import type { MapShape } from "../src/sim/world";
import { WATER_IDS, waterParams, type WaterId } from "../src/sim/waters";
import { buildScenery } from "../src/render/scenery";

const memStorage = (init: Record<string, string> = {}): Storage => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  } as Storage;
};
const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } } as unknown as Storage;

describe("loadGfx", () => {
  it("defaults for null, throwing, invalid JSON and unknown values", () => {
    expect(loadGfx(null)).toEqual(DEFAULT_GFX);
    expect(loadGfx(throwing)).toEqual(DEFAULT_GFX);
    expect(loadGfx(memStorage({ "pike.gfx.v1": "{not json" }))).toEqual(DEFAULT_GFX);
    expect(loadGfx(memStorage({ "pike.gfx.v1": JSON.stringify({ style: "neon", quality: "ultra" }) }))).toEqual(DEFAULT_GFX);
    expect(loadGfx(memStorage({ "pike.gfx.v1": "42" }))).toEqual(DEFAULT_GFX);
  });
  it("defaults are realistic / high / not chosen", () => {
    expect(DEFAULT_GFX).toEqual({ style: "realistic", quality: "high", qualityChosen: false });
  });
  it("round-trips a valid save", () => {
    const s = memStorage();
    const g: GfxSettings = { style: "stylised", quality: "low", qualityChosen: true };
    expect(saveGfx(s, g)).toBe(true);
    expect(loadGfx(s)).toEqual(g);
  });
  it("saveGfx reports failure for null or throwing storage", () => {
    expect(saveGfx(null, DEFAULT_GFX)).toBe(false);
    expect(saveGfx(throwing, DEFAULT_GFX)).toBe(false);
  });
});

describe("autoQuality", () => {
  it("drops only when quality was not chosen and the picture is not smooth", () => {
    expect(autoQuality(DEFAULT_GFX, 30).quality).toBe("low");
    expect(autoQuality(DEFAULT_GFX, 44).quality).toBe("low");
    expect(autoQuality(DEFAULT_GFX, 50).quality).toBe("high");
  });
  it("goes from Ultra to High when it is a bit slow, straight to Low when it crawls", () => {
    const ultra: GfxSettings = { ...DEFAULT_GFX, quality: "ultra" };
    expect(autoQuality(ultra, 35).quality).toBe("high");
    expect(autoQuality(ultra, 15).quality).toBe("low");
    expect(autoQuality({ ...ultra, quality: "low" }, 15).quality).toBe("low");
    expect(autoQuality(ultra, 60).quality).toBe("ultra");
  });
  it("leaves a chosen high alone", () => {
    const chosen: GfxSettings = { style: "realistic", quality: "high", qualityChosen: true };
    expect(autoQuality(chosen, 10)).toEqual(chosen);
  });
});

describe("initialGfx", () => {
  it("starts low on coarse pointers when no quality was chosen", () => {
    expect(initialGfx(DEFAULT_GFX, true).quality).toBe("low");
    expect(initialGfx(DEFAULT_GFX, true).qualityChosen).toBe(false);
  });
  it("respects a chosen quality and fine pointers", () => {
    const chosen: GfxSettings = { style: "stylised", quality: "high", qualityChosen: true };
    expect(initialGfx(chosen, true)).toEqual(chosen);
    expect(initialGfx(chosen, false)).toEqual(chosen);
    expect(initialGfx(DEFAULT_GFX, false)).toEqual({ ...DEFAULT_GFX, quality: "ultra" });
  });
});

const lum = (c: [number, number, number]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const env = (light: number, visibilityM = 6, season: "winter" | "spring" | "summer" | "autumn" = "spring") => ({ light, visibilityM, season });

describe("water absorption", () => {
  it("absorptionColor luminance falls as depth increases", () => {
    for (const season of ["winter", "spring", "summer", "autumn"] as const) {
      for (const light of [0, 0.5, 1]) {
        const look = waterLook(env(light, 6, season), "realistic");
        let prev = Infinity;
        for (let d = 0; d <= 6; d += 0.5) {
          const l = lum(absorptionColor(d, look, 6));
          expect(l).toBeLessThan(prev);
          prev = l;
        }
      }
    }
  });
  it("night is darker than noon at equal depth", () => {
    const night = waterLook(env(0.04), "realistic");
    const noon = waterLook(env(1), "realistic");
    for (const d of [0, 2, 5]) expect(lum(absorptionColor(d, night, 6))).toBeLessThan(lum(absorptionColor(d, noon, 6)));
  });
  it("density rises as visibility falls (2.2 / max(vis, 1.5))", () => {
    const ds = [12, 6, 3, 1.5].map((v) => waterLook(env(1, v), "realistic").density);
    for (let i = 1; i < ds.length; i++) expect(ds[i]).toBeGreaterThan(ds[i - 1]!);
    expect(ds[2]).toBeCloseTo(2.2 / 3, 6);
    expect(waterLook(env(1, 0.5), "realistic").density).toBeCloseTo(2.2 / 1.5, 6);
  });
  it("ambientFloor is at least 0.06 in the dark", () => {
    expect(waterLook(env(0), "realistic").ambientFloor).toBeGreaterThanOrEqual(0.06);
    expect(waterLook(env(0), "stylised").ambientFloor).toBeGreaterThanOrEqual(0.06);
  });
});

describe("caustics", () => {
  it("strength falls monotonically with depth", () => {
    for (const light of [0.3, 0.6, 1]) {
      let prev = Infinity;
      for (let d = 0; d <= 6; d += 0.25) {
        const s = causticStrength(d, light);
        expect(s).toBeLessThan(prev);
        prev = s;
      }
    }
  });
  it("is zero at night and strongest at noon", () => {
    for (const d of [0, 1, 3]) {
      expect(causticStrength(d, 0)).toBe(0);
      expect(causticStrength(d, 0.04)).toBe(0);
      expect(causticStrength(d, 1)).toBeGreaterThan(causticStrength(d, 0.5));
    }
  });
  it("is bounded in 0..1 and bright in the shallows at noon", () => {
    expect(causticStrength(0.3, 1)).toBeGreaterThan(0.6);
    expect(causticStrength(0, 1)).toBeLessThanOrEqual(1);
  });
});

describe("sun", () => {
  it("stands higher at noon than at dusk, and is bent toward the vertical under water", () => {
    const noon = sunDirection(1, new THREE.Vector3());
    const dusk = sunDirection(0.2, new THREE.Vector3());
    expect(noon.y).toBeGreaterThan(dusk.y);
    for (const s of [noon, dusk]) {
      const r = refractedSun(s, new THREE.Vector3());
      expect(r.length()).toBeCloseTo(1, 6);
      expect(r.y).toBeGreaterThan(s.y);
      expect(Math.hypot(r.x, r.z) * 1.33).toBeCloseTo(Math.hypot(s.x, s.z), 6); // Snell
    }
    expect(refractedSun(new THREE.Vector3(0, 1, 0), new THREE.Vector3()).y).toBe(1);
  });
  it("golden hour is only when the sun is low", () => {
    expect(goldenHour(0.04)).toBe(0);
    expect(goldenHour(1)).toBe(0);
    expect(goldenHour(0.35)).toBeGreaterThan(0.8);
  });
});

describe("plants", () => {
  it("bottom grass follows the quality and the area, with a ceiling", () => {
    expect(tuftCount("ultra", 1000)).toBeGreaterThan(tuftCount("high", 1000));
    expect(tuftCount("high", 1000)).toBeGreaterThan(tuftCount("low", 1000));
    expect(tuftCount("ultra", 1e9)).toBe(40000);
  });
  it("nearFade: plants are gone within 0.6 m of the camera, whole from 1.8 m, and never thicken as it nears", () => {
    expect(nearFade(0)).toBe(0);
    expect(nearFade(0.6)).toBe(0);
    expect(nearFade(1.8)).toBe(1);
    expect(nearFade(5)).toBe(1);
    let prev = -1;
    for (let d = 0; d <= 2; d += 0.01) {
      const f = nearFade(d);
      expect(f).toBeGreaterThanOrEqual(prev);
      prev = f;
    }
    expect(nearFade(1.2)).toBeCloseTo(0.5, 6);
  });
  it("plantCounts: high 40 per reed patch, 24 per weed bed; low is half, rounded", () => {
    const h = plantCounts("high", 140, 90);
    expect(h.reedBlades).toBe(140 * 40);
    expect(h.weedFronds).toBe(90 * 24);
    const l = plantCounts("low", 140, 90);
    expect(l.reedBlades).toBe(Math.round(h.reedBlades / 2));
    expect(l.weedFronds).toBe(Math.round(h.weedFronds / 2));
    expect(l.lilyPads).toBe(Math.round(h.lilyPads / 2));
    expect(h.lilyPads).toBeGreaterThan(0);
    expect(plantCounts("high", 0, 0)).toEqual({ reedBlades: 0, weedFronds: 0, lilyPads: 0 });
  });
});

describe("fish model v2 and skins", () => {
  const species: FishSpecies[] = ["pike", "perch", "roach", "rudd"];
  const everyFish = Object.keys(ANATOMY) as FishSpecies[];
  const count = (g: THREE.BufferGeometry, part: number) => {
    const a = g.getAttribute("aPart");
    let n = 0;
    for (let i = 0; i < a.count; i++) if (a.getX(i) === part) n++;
    return n;
  };
  it("has finite attributes for every species and detail level", () => {
    for (const s of everyFish)
      for (const d of [DETAIL.far, DETAIL.low, DETAIL.high, DETAIL.hero]) {
        const g = buildFishModel(s, d);
        for (const name of ["position", "aUV", "aPart", "aFin"]) {
          const arr = Array.from(g.getAttribute(name).array as ArrayLike<number>);
          expect(arr.every(Number.isFinite), `${s} ${name}`).toBe(true); // one expect per array: per-element expects made this the slowest test
        }
        expect(g.getAttribute("aUV").count).toBe(g.getAttribute("position").count);
      }
  });
  it("has a body, fins and two eyes", () => {
    for (const s of species) {
      const g = buildFishModel(s, DETAIL.high);
      expect(count(g, 0)).toBeGreaterThan(500);
      expect(count(g, 1)).toBeGreaterThan(150);
      expect(count(g, 2)).toBeGreaterThan(100);
    }
  });
  it("whiskers: two long and four short on a wels, three on a burbot, a tiny pair on a tench, none in the far model", () => {
    const D = DETAIL.hero;
    const perWhisker = (D.whisker + 1) * 6;
    const whiskers = (s: FishSpecies) => count(buildFishModel(s, D), 3) / perWhisker;
    expect(whiskers("wels")).toBe(6);
    expect(whiskers("burbot")).toBe(3);
    expect(whiskers("tench")).toBe(2);
    expect(whiskers("pike")).toBe(0);
    for (const s of everyFish) expect(count(buildFishModel(s, DETAIL.far), 3)).toBe(0);
  });
  it("snouts are blunt: a tenth of the way to the first key the head already has a quarter of its height", () => {
    for (const s of everyFish) {
      const k = ANATOMY[s].body;
      expect(profile(k, 1, k[1]![0] * 0.1), s).toBeGreaterThan(k[1]![1] * 0.25);
    }
  });
  it("only the eel swims with its whole body", () => {
    expect(everyFish.filter((s) => ANATOMY[s].snake)).toEqual(["eel"]);
  });
  it("perch has two dorsal fins, the others one", () => {
    const finIds = (s: FishSpecies) => new Set(Array.from(buildFishModel(s, DETAIL.low).getAttribute("aFin").array));
    expect(finIds("perch").has(FIN.dorsal2)).toBe(true);
    expect(finIds("pike").has(FIN.dorsal2)).toBe(false);
  });
  it("prey stay light enough to instance hundreds (high under 2500 vertices)", () => {
    for (const s of ["perch", "roach", "rudd"] as FishSpecies[]) expect(buildFishModel(s, DETAIL.high).getAttribute("position").count).toBeLessThan(2500);
  });
  it("stays inside a unit-fish box, nose at +0.5", () => {
    for (const s of species) {
      const g = buildFishModel(s, DETAIL.high);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeCloseTo(0.5, 1);
      expect(g.boundingBox!.min.x).toBeGreaterThan(-0.55);
      expect(g.boundingBox!.max.y).toBeLessThan(0.3);
    }
  });
  it("profiles pass through their keys and stay positive", () => {
    const k = ANATOMY.pike.body;
    expect(profile(k, 1, k[4]![0])).toBeCloseTo(k[4]![1], 5);
    for (let t = 0; t <= 0.9; t += 0.01) expect(profile(k, 3, t)).toBeGreaterThan(0);
  });
  it("pike is slender and perch is deep-bodied", () => {
    const depth = (s: FishSpecies) => Math.max(...ANATOMY[s].body.map((r) => r[1] + r[2]));
    expect(depth("pike")).toBeLessThan(0.14);
    expect(depth("perch")).toBeGreaterThan(0.19);
  });
  it("SKINS: six species, pike spots pale on olive, perch bars, silver roach", () => {
    expect(Object.keys(SKINS).sort()).toEqual(["asp", "bream", "burbot", "eel", "perch", "pike", "roach", "rudd", "ruffe", "tench", "wels", "zander"]);
    expect(SKINS.pike.pattern).toBe("spots");
    expect(SKINS.perch.pattern).toBe("bars");
    const lum = (hex: string) => new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }).l;
    expect(lum(SKINS.pike.patternColor)).toBeGreaterThan(lum(SKINS.pike.flank));
    expect(SKINS.roach.metal).toBeGreaterThan(0.5);
    expect(SKINS.rudd.fins).toHaveLength(6);
  });
  it("fish built alike share one shader program and differ only in their numbers", () => {
    const skin = (sp: FishSpecies, tint = 1) => {
      const m = new THREE.MeshStandardMaterial();
      applyFishSkin(m, { gfx: { quality: "high" }, water: { uWaterLight: { value: 1 } } } as never, sp, tint, 0.2, 0.1);
      const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: ["common", "color_fragment", "roughnessmap_fragment", "metalnessmap_fragment", "normal_fragment_maps", "emissivemap_fragment"].map((k) => `#include <${k}>`).join("\n") };
      m.onBeforeCompile(shader as never, null as never);
      return { key: m.customProgramCacheKey(), text: shader.fragmentShader, numbers: Array.from(shader.uniforms.uSkin!.value as Float32Array) };
    };
    const all = (Object.keys(SKINS) as FishSpecies[]).map((sp) => skin(sp));
    for (const a of all) {
      for (const b of all) expect(a.key === b.key).toBe(a.text === b.text); // one key, one text: never the wrong shader
      expect(a.numbers.every(Number.isFinite)).toBe(true);
      expect(a.text).toContain(`uniform vec4 uSkin[${a.numbers.length / 4}]`);
    }
    expect(new Set(all.map((a) => a.key)).size).toBeLessThanOrEqual(9);
    const [roach, rudd, pike, rival] = [skin("roach"), skin("rudd"), skin("pike"), skin("pike", 0.55)];
    expect(roach.key).toBe(rudd.key);
    expect(roach.numbers).not.toEqual(rudd.numbers);
    expect(pike.key).toBe(rival.key);
    expect(pike.numbers).not.toEqual(rival.numbers);
    expect(pike.key).not.toBe(roach.key);
  });
  it("outlines of any thickness share one program; a fish's and a snake's do not", () => {
    const ctx = { water: createWaterUniforms(8), gfx: { quality: "high", style: "stylised" } } as never;
    const key = (t: number, swims?: "fish" | "snake") => outlineMaterial(ctx, t, swims).customProgramCacheKey();
    expect(key(0.01)).toBe(key(0.02));
    expect(new Set([key(0.01), key(0.01, "fish"), key(0.01, "snake")]).size).toBe(3);
  });
  it("fins are see-through from High up; on Low they are cut out, which costs no blending; both cast shadows", () => {
    const skin = (quality: string) => {
      const m = new THREE.MeshStandardMaterial();
      applyFishSkin(m, { gfx: { quality } } as never, "roach", 1, 0);
      return m;
    };
    expect(skin("high").transparent).toBe(true);
    expect(skin("ultra").transparent).toBe(true);
    expect(skin("low").transparent).toBe(false);
    for (const q of ["low", "high"]) expect(skin(q).userData.solid).toBe(true);
    expect(skin("high").defines).not.toEqual(skin("low").defines); // so they do not share a program
  });
});

describe("crustacean models", () => {
  const kinds = Object.keys(LOOKS);
  const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
  it("stand on the bed, are finite, and have legs, claws and eyes at every detail", () => {
    for (const kind of kinds)
      for (const d of ["hero", "near", "far"] as const) {
        const g = crustaceanGeometryFor(kind, d);
        for (const name of ["position", "normal", "color", "aLimb"]) expect(Array.from(g.getAttribute(name).array as ArrayLike<number>).every(Number.isFinite), `${kind} ${d} ${name}`).toBe(true);
        g.computeBoundingBox();
        expect(Math.abs(g.boundingBox!.min.y), `${kind} ${d}`).toBeLessThan(0.02);
        const limb = g.getAttribute("aLimb");
        const moving = new Set(Array.from({ length: limb.count }, (_, i) => limb.getZ(i)));
        expect((moving.has(LIMB.leg) || moving.has(LIMB.sideLeg)) && moving.has(LIMB.claw), `${kind} ${d}`).toBe(true);
        expect(Array.from(g.getAttribute("aSurf").array as ArrayLike<number>)).toContain(1);
      }
  });
  it("get cheaper with distance: hero > near > far, and dozens of near ones stay affordable", () => {
    for (const kind of kinds) {
      const [hero, near, far] = (["hero", "near", "far"] as const).map((d) => tris(crustaceanGeometryFor(kind, d)));
      expect(hero!).toBeGreaterThan(near!);
      expect(near!).toBeGreaterThan(far!);
      expect(near!, kind).toBeLessThan(2600);
      expect(far!, kind).toBeLessThan(1100);
    }
  });
  it("only the signal crayfish carries the pale mark on its claws", () => {
    expect(kinds.filter((k) => LOOKS[k]!.signal)).toEqual(["signalCrayfish"]);
  });
});

describe("the outlined style's water", () => {
  it("lies in flat bands with soft edges: no hard ring round the camera", () => {
    const at = (i: number): number => bandDepth(i / 1000, STYLISED_BANDS);
    let jump = 0, flat = 0;
    for (let i = 1; i <= 1000; i++) {
      const d = at(i) - at(i - 1);
      expect(d).toBeGreaterThanOrEqual(0);
      jump = Math.max(jump, d);
      if (d < 1e-9) flat++;
    }
    expect([at(0), at(1000)]).toEqual([0, 1]);
    expect(jump).toBeLessThan(0.02);
    expect(flat).toBeGreaterThan(550); // still bands, not a slope
    expect(bandDepth(0.37, 0)).toBe(0.37);
  });
});

describe("camera rig", () => {
  for (const orbit of [0, 0.7, -1.4]) it(`a crayfish that shoots off backwards stays in the picture (camera turned ${orbit})`, () => {
    const sim = new Simulation({ seed: 3 });
    const pl = sim.addPlayer(12);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.02, 100);
    const rig = new CameraRig(cam);
    rig.zoom = 0.5;
    rig.orbit = orbit;
    const look = { yaw: 0, pitch: 0 };
    pl.pos = { x: 0, y: -1.2, z: 0 };
    for (let i = 0; i < 120; i++) rig.update(pl, look, sim.world, 1 / 60);
    pl.flick = true;
    pl.burstTimeLeft = 1.3;
    let worst = 0;
    for (let i = 0; i < 78; i++) {
      pl.pos = { x: pl.pos.x - 0.9 / 60, y: -1.2, z: 0 };
      rig.update(pl, look, sim.world, 1 / 60);
      cam.updateMatrixWorld();
      const q = new THREE.Vector3(pl.pos.x, pl.pos.y, pl.pos.z).project(cam);
      worst = Math.max(worst, q.z > 1 ? 9 : Math.max(Math.abs(q.x), Math.abs(q.y)));
    }
    expect(worst).toBeLessThan(0.45);
  });
  const world = new World(defaultParams.world, 1); // a real lake (the rig clamps over water)
  const pike = { pos: { x: 0, y: -2, z: 0 }, yaw: 0, pitch: 0, speed: 0, lengthCm: 22 } as never;
  const dist = (mode: CameraMode) => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.setMode(mode);
    for (let i = 0; i < 120; i++) rig.update(pike, { yaw: 0, pitch: 0 }, world, 1 / 60);
    return cam.position.distanceTo(new THREE.Vector3(0, -2, 0));
  };
  /** The fish's length on the screen as a share of the picture's width, and where its middle lies (-1..1). */
  const framed = (aspect: number, cm: number, y: (floor: number) => number) => {
    const cam = new THREE.PerspectiveCamera(aspect < 1 ? 75 : 65, aspect, 0.001, 100);
    const rig = new CameraRig(cam), L = cm / 100, at = { x: 0, y: y(world.bottomY(0, 0)), z: 0 };
    for (let i = 0; i < 200; i++) rig.update({ pos: at, yaw: 0, pitch: 0, speed: L, lengthCm: cm, burstTimeLeft: 0 } as never, { yaw: 0, pitch: 0 }, world, 1 / 60);
    cam.updateMatrixWorld();
    const [nose, mid, tail] = [0.5, 0, -0.5].map((t) => new THREE.Vector3(t * L, at.y, 0).project(cam));
    return { share: Math.hypot((nose!.x - tail!.x) / 2, (nose!.y - tail!.y) / 2 / aspect), mid: mid!, cam };
  };
  it("the chase camera shows the player's fish large enough to look at, at every size, by the bed and under the surface", () => {
    for (const cm of [1.2, 4, 12, 22, 60, 110])
      for (const y of [(floor: number) => floor + Math.max(0.03, cm * 0.004), () => -Math.max(0.03, cm * 0.004), () => -1.5]) {
        const wide = framed(16 / 9, cm, y), tall = framed(9 / 19, cm, y);
        expect(wide.share, `${cm} cm at ${y(world.bottomY(0, 0)).toFixed(2)} m, landscape`).toBeGreaterThan(0.11);
        expect(wide.share).toBeLessThan(0.25);
        expect(tall.share, `${cm} cm, phone`).toBeGreaterThan(0.25);
        expect(tall.share).toBeLessThan(0.55);
        for (const v of [wide, tall]) expect(Math.hypot(v.mid.x, v.mid.y)).toBeLessThan(0.45);
      }
  });
  it("the camera never goes below the bed as drawn, or out of the water, however small the fish", () => {
    for (const shape of ["lake", "river"] as MapShape[]) {
      const w = new World(defaultParams.world, 2, shape, true);
      for (let k = 0; k < 1500; k++) {
        const a = k * 2.4, r = Math.sqrt((k + 0.5) / 1500) * (w.size / 2 - 1.5), x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (!w.inWater(x, z)) continue;
        const cam = new THREE.PerspectiveCamera(65, 16 / 9), rig = new CameraRig(cam);
        rig.update({ pos: { x, y: w.bottomY(x, z) + 0.02, z }, yaw: k, pitch: 0, speed: 0, lengthCm: 1.2, burstTimeLeft: 0 } as never, { yaw: 0, pitch: 0 }, w, 1 / 60);
        const p = cam.position;
        expect(p.y, `${shape} ${x.toFixed(1)} ${z.toFixed(1)}`).toBeGreaterThan(Math.min(-0.03, drawnBedY(w, p.x, p.z) + 0.004));
        expect(p.y).toBeLessThan(-0.01);
      }
    }
  });
  it("close is nearer than chase, chase nearer than wide", () => {
    expect(dist("close")).toBeLessThan(dist("chase"));
    expect(dist("chase")).toBeLessThan(dist("wide"));
  });
  it("chase pulls back during a burst and sits above the pike (three-quarter view)", () => {
    const run = (burstTimeLeft: number) => {
      const cam = new THREE.PerspectiveCamera();
      const rig = new CameraRig(cam);
      const pk = { pos: { x: 0, y: -2, z: 0 }, yaw: 0, pitch: 0, speed: 0, lengthCm: 22, burstTimeLeft } as never;
      for (let i = 0; i < 120; i++) rig.update(pk, { yaw: 0, pitch: 0 }, world, 1 / 60);
      return cam.position.clone();
    };
    const calm = run(0);
    expect(run(1).distanceTo(new THREE.Vector3(0, -2, 0))).toBeGreaterThan(calm.distanceTo(new THREE.Vector3(0, -2, 0)) * 1.15);
    expect(calm.y).toBeGreaterThan(-2 + 0.25 * calm.distanceTo(new THREE.Vector3(0, -2, 0))); // looking down on the back
    expect(Math.abs(calm.z)).toBeGreaterThan(0.1); // off to one side, not dead behind
  });
  it("cycles through every mode and back", () => {
    const rig = new CameraRig(new THREE.PerspectiveCamera());
    const seen = CAMERA_MODES.map(() => rig.next());
    expect(new Set(seen).size).toBe(CAMERA_MODES.length);
    expect(rig.mode).toBe("chase");
  });
  it("eye view hides the player and sits at the head", () => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.setMode("eye");
    rig.update(pike, { yaw: 0, pitch: 0 }, world, 1 / 60);
    expect(rig.hidesPlayer).toBe(true);
    expect(cam.position.x).toBeGreaterThan(0);
  });
  it("zoom scales the distance", () => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.zoom = 2;
    for (let i = 0; i < 120; i++) rig.update(pike, { yaw: 0, pitch: 0 }, world, 1 / 60);
    expect(cam.position.distanceTo(new THREE.Vector3(0, -2, 0))).toBeCloseTo(dist("chase") * 2, 1);
  });
});

describe("life particles and strike bursts", () => {
  // minimal sim stand-in: burstsFromEvents only reads pikes, prey and the lakebed height
  const fakeSim = (pikeY: number, lengthCm = 40) =>
    ({
      pikes: [{ id: 1, pos: { x: 0, y: pikeY, z: 0 }, yaw: 0, pitch: 0, lengthCm }],
      prey: [{ id: 7, pos: { x: 2, y: -1, z: 3 } }],
      world: { bottomY: () => -3 },
    }) as unknown as Parameters<typeof burstsFromEvents>[2];
  const strike = { type: "strike", pikeId: 1, lockId: null, t: 5 } as SimEvent;
  const capture = { type: "capture", pikeId: 1, preyId: 7, kind: "roach", grams: 10, lengthCm: 10, t: 6 } as SimEvent;

  it("maps a strike to bubbles at the mouth", () => {
    const r = burstsFromEvents([strike], 0, fakeSim(-1));
    expect(r.bursts.map((b) => b.kind)).toEqual(["bubbles"]);
    expect(r.bursts[0]!.pos.x).toBeCloseTo(0.2); // half a body length ahead (yaw 0 faces +x)
  });
  it("a small animal stirs up a small cloud; from 30 cm up it is full size", () => {
    const size = (cm: number) => burstsFromEvents([strike], 0, fakeSim(-2.7, cm)).bursts.map((b) => b.scale);
    expect(size(40)).toEqual([1, 1]);
    expect(size(12)).toEqual([0.4, 0.4]);
    expect(size(1.2)).toEqual([0.12, 0.12]); // still seen
    expect(burstsFromEvents([capture], 0, fakeSim(-1, 6)).bursts[0]!.scale).toBeCloseTo(0.2);
  });
  it("adds silt only when the strike is near the bottom", () => {
    const r = burstsFromEvents([strike], 0, fakeSim(-2.7));
    expect(r.bursts.map((b) => b.kind).sort()).toEqual(["bubbles", "silt"]);
    expect(r.bursts.find((b) => b.kind === "silt")!.pos.y).toBe(-3);
  });
  it("maps a capture to scales at the prey position", () => {
    const r = burstsFromEvents([capture], 0, fakeSim(-1));
    expect(r.bursts).toHaveLength(1);
    expect(r.bursts[0]).toMatchObject({ kind: "scales", pos: { x: 2, y: -1, z: 3 }, t0: 6 });
  });
  it("advances next and ignores events before fromIndex", () => {
    const r = burstsFromEvents([capture, strike], 1, fakeSim(-1));
    expect(r.next).toBe(2);
    expect(r.bursts.map((b) => b.kind)).toEqual(["bubbles"]);
  });
  it("restarts from the buffer start when the event buffer was trimmed", () => {
    const r = burstsFromEvents([strike], 50, fakeSim(-1));
    expect(r.next).toBe(1);
    expect(r.bursts).toHaveLength(0); // events behind a trim are not replayed
  });
  it("low quality has half the particles of high", () => {
    expect(particleCounts("high")).toEqual({ snow: 1800, glints: 250 });
    expect(particleCounts("low")).toEqual({ snow: 900, glints: 120 });
  });
});

describe("post chain and quality", () => {
  it("high caps the pixel ratio at 2, low pins it at 1", () => {
    expect(pixelRatioFor("high", 1)).toBe(1);
    expect(pixelRatioFor("high", 1.5)).toBe(1.5);
    expect(pixelRatioFor("high", 3)).toBe(2);
    expect(pixelRatioFor("low", 3)).toBe(1);
    expect(pixelRatioFor("low", 0.8)).toBe(0.8); // never upscale a sub-1 display
  });
  it("light shafts exist on high only", () => {
    expect(shaftCount("high")).toBe(24);
    expect(shaftCount("low")).toBe(0);
  });
  it("light shafts stand in the water only, fade out above the bed and take the water's colour", () => {
    const shafts = (id: WaterId) => {
      const world = new World(defaultParams.world, 11, id, true), scene = new THREE.Scene();
      const ctx = { scene, gfx: { style: "stylised", quality: "high" }, uTime: { value: 0 }, water: createWaterUniforms(world.maxDepth, id), rng: (salt: number) => seededRng(salt), sim: { world } } as unknown as RenderCtx;
      const part = buildShafts(ctx), mesh = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      return { world, part, at: mesh.geometry.attributes.aShaft!, tint: mesh.material.uniforms.uTint!.value as THREE.Color };
    };
    const env = { light: 0.8, season: "summer", visibilityM: 6 } as never;
    for (const id of ["lake", "tarn", "stream"] as const) {
      const { world, part, at } = shafts(id);
      let lit = 0, dry = 0;
      for (const cam of [new THREE.Vector3(3, -1, 0), new THREE.Vector3(-world.size * 0.3, -0.6, world.basin?.line?.z(-world.size * 0.3) ?? 2)]) {
        part.update(env, cam);
        for (let i = 0; i < at.count; i++) {
          const x = at.getX(i), z = at.getY(i), reach = at.getW(i);
          expect(Math.max(Math.abs(x - cam.x), Math.abs(z - cam.z))).toBeLessThanOrEqual(12.01);
          expect(reach).toBeLessThanOrEqual(Math.max(0, world.depthAt(x, z)) + 1e-4);
          if (reach > 0) lit++;
          else dry++;
        }
      }
      expect(lit, id).toBeGreaterThan(5);
      if (id === "stream") expect(dry, "none in the banks").toBeGreaterThan(5);
    }
    expect(shafts("lake").tint.toArray().map((v) => +v.toFixed(2))).toEqual([0.85, 0.95, 0.8]);
    const amber = shafts("tarn").tint;
    expect(amber.r).toBeGreaterThan(amber.g * 1.4);
    expect(amber.g).toBeGreaterThan(amber.b * 1.4);
  });
});

describe("stylised style", () => {
  const env = { light: 0.8, season: "summer" as const, visibilityM: 4 };
  const lum = (c: [number, number, number]): number => Math.round((0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) * 1000);
  it("stylised absorption lies in 4 flat depth bands", () => {
    const look = waterLook(env, "stylised");
    const seen = new Map<number, number>();
    for (let d = 0; d <= 8; d += 0.05) seen.set(lum(absorptionColor(d, look, 8)), (seen.get(lum(absorptionColor(d, look, 8))) ?? 0) + 1);
    expect([...seen.values()].filter((n) => n >= 10)).toHaveLength(4); // the flats; the rest are their soft edges
  });
  it("realistic absorption stays a smooth gradient", () => {
    const look = waterLook(env, "realistic");
    const seen = new Set<number>();
    for (let d = 0; d <= 8; d += 0.05) seen.add(lum(absorptionColor(d, look, 8)));
    expect(seen.size).toBeGreaterThan(20);
  });
  it("stylised grade is more saturated than realistic", () => {
    expect(gradeFor("stylised").saturation).toBeGreaterThan(gradeFor("realistic").saturation);
  });
});

describe("pickStart", () => {
  const HD = 1920 * 1080 / 1e6;
  const auto: GfxSettings = { ...DEFAULT_GFX, quality: "ultra" };
  it("a fast graphics card gets Ultra at full resolution", () => {
    expect(pickStart(auto, GPU_REFERENCE_MS / 25, HD, 1)).toEqual({ quality: "ultra", ratio: 1 });
  });
  it("a middling one gets High", () => {
    expect(pickStart(auto, GPU_REFERENCE_MS / 7, HD, 1).quality).toBe("high");
  });
  it("an old laptop chip gets Low with fewer pixels from the first frame", () => {
    const s = pickStart(auto, GPU_REFERENCE_MS, HD, 1);
    expect(s.quality).toBe("low");
    expect(s.ratio).toBe(0.5);
  });
  it("a chip in between gets High a little softer rather than Low", () => {
    const s = pickStart(auto, GPU_REFERENCE_MS / 5.5, HD, 1);
    expect(s.quality).toBe("high");
    expect(s.ratio).toBeGreaterThan(0.7);
    expect(s.ratio).toBeLessThan(0.9);
  });
  it("never goes above the quality it was given", () => {
    expect(pickStart({ ...auto, quality: "low" }, GPU_REFERENCE_MS / 100, HD, 3)).toEqual({ quality: "low", ratio: 1 });
  });
  it("keeps a chosen quality and gives it fewer pixels instead", () => {
    const s = pickStart({ ...auto, quality: "high", qualityChosen: true }, GPU_REFERENCE_MS, HD, 1);
    expect(s).toEqual({ quality: "high", ratio: 0.5 });
  });
  it("a small phone screen keeps enough pixels to see the fish", () => {
    const phone = (412 * 915) / 1e6, s = pickStart({ ...auto, quality: "low" }, GPU_REFERENCE_MS * 2, phone, 2.6);
    expect(412 * s.ratio).toBeGreaterThan(290);
    expect(minPixelRatio(HD)).toBe(0.5);
    expect(minPixelRatio(0.01)).toBe(1);
  });
  it("a speed that could not be measured changes nothing", () => {
    expect(pickStart(auto, null, HD, 1.5)).toEqual({ quality: "ultra", ratio: 1.5 });
  });
});

describe("checkShaders", () => {
  it("only with ?debug=1 or in development: the reports stall the game", () => {
    expect(checkShaders("", false)).toBe(false);
    expect(checkShaders("?debug=1&rec=1", false)).toBe(true);
    expect(checkShaders("", true)).toBe(true);
  });
});

describe("slowByChoice", () => {
  it("tells whoever picked more than the machine can draw, and nobody else", () => {
    const high: GfxSettings = { ...DEFAULT_GFX, qualityChosen: true };
    expect(slowByChoice(high, 14)).toBe(true);
    expect(slowByChoice(high, 40)).toBe(false);
    expect(slowByChoice(DEFAULT_GFX, 14)).toBe(false); // changed for them
    expect(slowByChoice({ ...high, quality: "low" }, 14)).toBe(false); // nothing lower to pick
  });
});

describe("no black screens", () => {
  it("bad pixels are replaced before the glow can smear them over the picture", () => {
    const main = volumeFragment.slice(volumeFragment.indexOf("void main()"));
    expect(main.indexOf("clean(")).toBeGreaterThan(0);
    expect(main.lastIndexOf("clean(")).toBeGreaterThan(main.lastIndexOf("col.rgb +="));
  });
  it("no shader squares with pow(): it is undefined for numbers below zero and gives bad pixels on some cards", () => {
    const files = import.meta.glob(["../src/render/shaders/*.ts", "../src/render/*.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(20);
    for (const [name, text] of Object.entries(files)) expect(text, name).not.toMatch(/pow\((?!max\()[^;]*?, 2\.0\)/);
  });
  it("a driver reset means this quality was too much, unless it was picked by hand", () => {
    expect(afterReset({ ...DEFAULT_GFX, quality: "ultra" }).quality).toBe("high");
    expect(afterReset({ ...DEFAULT_GFX, quality: "high" }).quality).toBe("low");
    expect(afterReset({ ...DEFAULT_GFX, quality: "low" }).quality).toBe("low");
    expect(afterReset({ ...DEFAULT_GFX, quality: "ultra", qualityChosen: true }).quality).toBe("ultra");
  });
});

describe("sustainedMs", () => {
  it("is what the chip keeps up, not its first sprint nor one hiccup", () => {
    const sprint = Array.from({ length: 20 }, () => 3), steady = [7.4, 7.9, 60, 7.2, 7.5, 7.9, 7.4, 7.9, 8, 7.5];
    expect(sustainedMs([...sprint, ...steady])).toBeCloseTo(7.7, 0);
  });
  it("a sleeping chip is judged awake, and nothing measured is null", () => {
    expect(sustainedMs([40, 22, 9, 1, 1, 1, 1, 1, 1])).toBe(1);
    expect(sustainedMs([])).toBeNull();
  });
});

describe("rememberAuto", () => {
  it("the next visit starts where the last automatic drop ended, for a while", () => {
    const s = memStorage();
    rememberAuto(s, "low", 1000);
    expect(initialGfx(loadGfx(s), false, s, 2000).quality).toBe("low");
    expect(initialGfx(loadGfx(s), false, s, 1000 + AUTO_KEEP_MS + 1).quality).toBe("ultra");
  });
  it("never overrides a chosen quality, and survives broken storage", () => {
    const s = memStorage();
    rememberAuto(s, "low", 1000);
    const chosen: GfxSettings = { style: "realistic", quality: "ultra", qualityChosen: true };
    expect(initialGfx(chosen, false, s, 2000)).toEqual(chosen);
    expect(() => rememberAuto(throwing, "low", 1)).not.toThrow();
    expect(initialGfx(DEFAULT_GFX, false, throwing, 1).quality).toBe("ultra");
    expect(initialGfx(DEFAULT_GFX, false, memStorage({ "pike.gfx.auto.v1": '{"quality":"best","at":5}' }), 6).quality).toBe("ultra");
  });
});

describe("caustics on Low", () => {
  const body = (quality: GfxSettings["quality"], bed: boolean): string => {
    const m = new THREE.MeshStandardMaterial();
    const ctx = { uTime: { value: 0 }, water: createWaterUniforms(5), gfx: { ...DEFAULT_GFX, quality } } as unknown as RenderCtx;
    applyCaustics(m, ctx, bed);
    const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <lights_fragment_end>" };
    m.onBeforeCompile(shader as never, null as never);
    return m.customProgramCacheKey() + shader.fragmentShader.split("#include <lights_fragment_end>")[1];
  };
  it("dance on the lakebed only; High and Ultra have them everywhere", () => {
    expect(body("low", false)).not.toContain("cGain");
    expect(body("low", true)).toContain("cGain");
    expect(body("high", false)).toContain("cGain");
  });
  it("the two kinds never share a compiled shader", () => {
    const key = (q: GfxSettings["quality"]): string => body(q, false).split("\n")[0]!;
    expect(key("low")).not.toBe(key("high"));
  });
});

describe("warmTargets", () => {
  it("compiles only what the current quality draws before play", () => {
    expect(warmTargets(DEFAULT_GFX)).toEqual({ post: true, screen: false });
    expect(warmTargets({ ...DEFAULT_GFX, qualityChosen: true })).toEqual({ post: true, screen: false });
    expect(warmTargets({ ...DEFAULT_GFX, quality: "low", qualityChosen: true })).toEqual({ post: false, screen: true });
  });
});

describe("warmMayContinue", () => {
  it("stops a late prewarm once the scene is disposed or play started without it", () => {
    expect(warmMayContinue({ disposed: false, abandoned: false })).toBe(true);
    expect(warmMayContinue({ disposed: true, abandoned: false })).toBe(false);
    expect(warmMayContinue({ disposed: false, abandoned: true })).toBe(false);
  });
});

describe("fog culling", () => {
  it("fogCullRadius leaves under 0.5 % of an object's colour past it, and nothing is culled in the air", () => {
    for (const vis of [1, 2.5, 4.2, 9]) {
      const r = fogCullRadius(vis, false);
      const density = 2.2 / Math.max(vis, 1.5); // waterLook
      expect(Math.exp(-density * r)).toBeLessThanOrEqual(0.005 + 1e-9);
    }
    expect(fogCullRadius(9, true)).toBe(Infinity);
  });
  it("InstanceCull keeps every instance within reach, packs them first and restores all for Infinity", () => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 100);
    const mat = new THREE.Matrix4();
    for (let i = 0; i < 100; i++) m.setMatrixAt(i, mat.makeTranslation(i, 0, 0)); // x = 0..99
    const c = new InstanceCull(m, 0.5);
    c.update({ x: 50, z: 0, radius: 10 });
    const kept = new Set<number>();
    for (let i = 0; i < m.count; i++) kept.add((m.getMatrixAt(i, mat), mat.elements[12]));
    for (let x = 0; x < 100; x++) expect(kept.has(x)).toBe(Math.abs(x - 50) <= 10 + 0.5 + CULL_STEP);
    c.update({ x: 50, z: 0, radius: Infinity });
    expect(m.count).toBe(100);
    m.getMatrixAt(99, mat);
    expect(mat.elements[12]).toBe(99);
  });
  it("InstanceCull stays correct across repeated finite repacks (matrices and colours), then restores all", () => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 100);
    const mat = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < 100; i++) {
      m.setMatrixAt(i, mat.makeTranslation(i, 0, 0));
      m.setColorAt(i, col.setRGB(i / 100, 0.25, 0.5));
    }
    const c = new InstanceCull(m, 0.5);
    const check = (cx: number, r: number): void => {
      c.update({ x: cx, z: 0, radius: r });
      const got: number[] = [];
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mat);
        m.getColorAt(i, col);
        got.push(mat.elements[12]!);
        expect(col.r).toBeCloseTo(mat.elements[12]! / 100, 5);
      }
      const want: number[] = [];
      for (let x = 0; x < 100; x++) if (Math.abs(x - cx) <= r + 0.5 + CULL_STEP) want.push(x);
      expect(got.sort((a, b) => a - b)).toEqual(want);
    };
    check(80, 3);
    check(0, 3);
    check(40, 3);
    check(0, 3);
    c.update({ x: 0, z: 0, radius: Infinity });
    expect(m.count).toBe(100);
    for (let i = 0; i < 100; i++) {
      m.getMatrixAt(i, mat);
      m.getColorAt(i, col);
      expect(mat.elements[12]).toBe(i);
      expect(col.r).toBeCloseTo(i / 100, 5);
    }
  });
  it("InstanceCull hands instances past fromM to the far model: none lost, none drawn twice, colours follow", () => {
    const material = new THREE.MeshBasicMaterial();
    const near = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 100);
    const far = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 100);
    const mat = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < 100; i++) {
      near.setMatrixAt(i, mat.makeTranslation(i, 0, 0));
      near.setColorAt(i, col.setRGB(i / 100, 0.25, 0.5));
    }
    const c = new InstanceCull(near, 0.5, Infinity, { mesh: far, fromM: 4 });
    const xs = (m: THREE.InstancedMesh): number[] =>
      Array.from({ length: m.count }, (_, i) => {
        m.getMatrixAt(i, mat);
        m.getColorAt(i, col);
        expect(col.r).toBeCloseTo(mat.elements[12]! / 100, 5);
        return mat.elements[12]!;
      });
    for (const cx of [50, 20, 21.5, 80]) {
      c.update({ x: cx, z: 0, radius: 10 });
      const n = xs(near), f = xs(far);
      expect(n.length).toBeGreaterThan(5);
      expect(f.length).toBeGreaterThan(5);
      for (const x of n) expect(Math.abs(x - cx)).toBeLessThanOrEqual(4);
      for (const x of f) expect(Math.abs(x - cx)).toBeGreaterThan(4);
      const all = Array.from({ length: 100 }, (_, x) => x).filter((x) => Math.abs(x - cx) <= 10 + 0.5 + CULL_STEP);
      expect([...n, ...f].sort((a, b) => a - b)).toEqual(all);
    }
    // from the air: the same split
    c.update({ x: 50, z: 0, radius: Infinity, air: { y: 1, fx: 1, fz: 0, waterRadius: 1000 } });
    for (const x of xs(near)) expect(Math.abs(x - 50)).toBeLessThanOrEqual(4);
    expect(xs(far).length).toBeGreaterThan(30);
    // everything asked for: the full model keeps what is near, the far one the rest
    c.update({ x: 50, z: 0, radius: Infinity });
    expect(near.count + far.count).toBe(100);
  });
  it("far plants are simpler models of the same height and spread, so the switch does not show", () => {
    for (const q of ["ultra", "high", "low"] as const) {
      const models = plantModels(q);
      for (const kind of ["reed", "weed", "tuft"] as const) {
        const { near, far } = models[kind];
        const tris = (g: THREE.BufferGeometry): number => g.index!.count / 3;
        expect(tris(far) / tris(near), `${q} ${kind}`).toBeLessThanOrEqual(0.6);
        const a = new THREE.Box3().setFromBufferAttribute(near.attributes.position as THREE.BufferAttribute);
        const b = new THREE.Box3().setFromBufferAttribute(far.attributes.position as THREE.BufferAttribute);
        expect(b.max.y, `${q} ${kind} height`).toBeCloseTo(a.max.y, 1);
        expect((b.max.x - b.min.x) / (a.max.x - a.min.x), `${q} ${kind} width`).toBeGreaterThan(0.8);
        expect((b.max.x - b.min.x) / (a.max.x - a.min.x), `${q} ${kind} width`).toBeLessThan(1.25);
      }
    }
  });
  it("GridCull keeps the cells around the camera and all of them for Infinity", () => {
    const g = new THREE.PlaneGeometry(100, 100, 50, 50).rotateX(-Math.PI / 2);
    const c = new GridCull(g, 100, 50);
    const pos = g.attributes.position!;
    const idx = g.index!;
    const camX = 20;
    const camZ = -30; // off-centre and asymmetric, so a flipped row order would show
    c.update({ x: camX, z: camZ, radius: 10 });
    let dx = 0;
    let dz = 0;
    for (let i = 0; i < g.drawRange.count; i++) {
      dx = Math.max(dx, Math.abs(pos.getX(idx.getX(i)) - camX));
      dz = Math.max(dz, Math.abs(pos.getZ(idx.getX(i)) - camZ));
    }
    for (const d of [dx, dz]) {
      expect(d).toBeGreaterThanOrEqual(10 + CULL_STEP);
      expect(d).toBeLessThan(18);
    }
    c.update({ x: 0, z: 0, radius: Infinity });
    expect(g.drawRange.count).toBe(50 * 50 * 6);
  });
  it("fishLod: full model up close, coarse farther, none past the fog radius", () => {
    const view = { x: 0, y: -1, z: 0, radius: 10 };
    expect(fishLod({ x: 1, y: -1, z: 0 }, 10, view)).toBe("near");
    expect(fishLod({ x: FISH_LOD_NEAR_M + 1, y: -1, z: 0 }, 10, view)).toBe("far");
    expect(fishLod({ x: 12, y: -1, z: 0 }, 10, view)).toBe(null);
    expect(fishLod({ x: 50, y: -1, z: 0 }, 10, undefined)).toBe("near");
  });
});

/** above.ts paints a splash dot on a 2D canvas; tests have no DOM, so hand it a canvas that ignores drawing. */
function withFakeCanvas<T>(f: () => T): T {
  const g = globalThis as { document?: unknown };
  const had = "document" in g;
  const ctx2d = new Proxy({}, { get: (_t, k) => (k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {}) });
  if (!had) g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
  try {
    return f();
  } finally {
    if (!had) delete g.document;
  }
}

/**
 * The scene a player starts in, built without WebGL: water, terrain, plants, fish and extras around the
 * player's start spot, culled for the camera there. The sky, land and trees are hidden under water and
 * particles are points, so they add no triangles.
 */
function startTriangles(map: MapShape, quality: GfxSettings["quality"], startEgg: boolean, seed: number, visibilityM?: number, style: GfxSettings["style"] = "realistic", airY?: number, atSights = false): { total: number; parts: Map<string, number> } {
  const settings = { ...presetSettings("natural", "permadeath", defaultParams), map, chill: true, big: true, growthMul: 1, startEgg, ...(startEgg ? {} : { startCm: 22 }) };
  const sim = new Simulation({ seed, settings });
  const pl = sim.addPlayer(startLengthCm(settings, sim.p));
  sim.arcade = true;
  if (!(startEgg && placeInWeedBed(sim.world, pl))) placePlayerNearPrey(sim, 7, pl); // main.ts placeStart
  if (atSights) Object.assign(pl.pos, sights(sim.world));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.05, 120);
  setOutlinesVisible(camera, style === "stylised");
  const gfx: GfxSettings = { style, quality, qualityChosen: true };
  const ctx: RenderCtx = {
    scene,
    camera,
    renderer: {} as THREE.WebGLRenderer,
    sim,
    gfx,
    uTime: { value: 0 },
    water: createWaterUniforms(sim.world.maxDepth),
    rng: (salt) => seededRng(sim.seed * 2654435761 + salt),
  };
  const fish = buildFish(ctx, new THREE.Texture());
  buildWater(ctx);
  buildShafts(ctx);
  const terrain = buildTerrain(ctx);
  const plants = buildPlants(ctx);
  const extras = buildExtras(ctx);
  const scenery = buildScenery(ctx);
  const above = airY === undefined ? null : withFakeCanvas(() => buildAbove(ctx));
  const rig = new CameraRig(camera);
  for (let i = 0; i < 30; i++) rig.update(pl, { yaw: 0, pitch: 0 }, sim.world, 1 / 30);
  // a leap: the camera rises out of the water behind the pike
  if (airY !== undefined) rig.position.y = airY;
  const cam = rig.position;
  above?.update(sim.time, 1 / 60, cam.y);
  camera.updateMatrixWorld();
  const view = cullView(camera, cam, visibilityM ?? sim.env.visibilityM);
  fish.update(pl, rig.hidesPlayer, view);
  terrain.update(view);
  plants.update(view);
  scenery.update(view);
  extras.update(sim.time);
  const parts = new Map<string, number>();
  return { total: trianglesOf(scene, camera, parts), parts };
}

/** Where most of what stands and lies in a water is in view: the farmhouse, a groyne, a stretch of boulders. */
function sights(w: World): { x: number; y: number; z: number } {
  const things = [...w.solids, ...w.junk];
  let best = { x: 0, z: 0 }, most = -1;
  for (const t of things) {
    const n = things.filter((o) => Math.hypot(o.x - t.x, o.z - t.z) < 9).length;
    if (n > most) [most, best] = [n, t];
  }
  const p = { x: best.x, y: -0.5, z: best.z };
  w.confine(p, 0.4);
  return p;
}

describe("triangle budget at the start position (no GPU)", () => {
  const BUDGET = { high: 1.5e6, low: 0.5e6 };
  const clearest = defaultParams.environment.visibilityClearM; // worst case: the clearest water, noon
  for (const map of ["lake", "river"] as MapShape[]) {
    for (const quality of ["high", "low"] as const) {
      it(`${map} ${quality}: under ${BUDGET[quality] / 1e6} M triangles (larva and 22 cm starts, start-time and clearest water)`, () => {
        for (const seed of [1, 2]) {
          for (const egg of [true, false]) {
            for (const vis of [undefined, clearest]) {
              const { total, parts } = startTriangles(map, quality, egg, seed, vis);
              if (total > BUDGET[quality]) console.log(map, quality, seed, egg, vis, total, [...parts].sort((a, b) => b[1] - a[1]).slice(0, 6));
              expect(total).toBeLessThanOrEqual(BUDGET[quality]);
            }
          }
        }
      }, 60000);
    }
  }
  it.each(WATER_IDS.filter((id) => id !== "lake" && id !== "river"))("%s: inside the budget at the start and at its sights, in its clearest water", (id) => {
    const clear = waterParams(defaultParams, id).environment.visibilityClearM;
    for (const quality of ["high", "low"] as const)
      for (const [egg, there] of [[true, false], [false, false], [false, true]] as const) {
        const { total, parts } = startTriangles(id, quality, egg, 1, clear, "realistic", undefined, there);
        if (total > BUDGET[quality]) console.log(id, quality, egg, there, total, [...parts].sort((a, b) => b[1] - a[1]).slice(0, 6));
        expect(total, `${quality} ${there ? "sights" : egg ? "larva" : "22 cm"}`).toBeLessThanOrEqual(BUDGET[quality]);
      }
  }, 60000);
  it("stylised outlines stay inside the budget too (clearest water)", () => {
    for (const map of ["lake", "river"] as MapShape[]) {
      for (const quality of ["high", "low"] as const) {
        expect(startTriangles(map, quality, true, 1, clearest, "stylised").total).toBeLessThanOrEqual(BUDGET[quality]);
      }
    }
  }, 60000);
});

describe("triangle budget in a leap (camera in the air, no GPU)", () => {
  const AIR_BUDGET = { high: 1.5e6, low: 0.7e6 }; // a leap lasts 1-2 s; under water Low stays at 0.5 M
  const clearest = defaultParams.environment.visibilityClearM;
  for (const map of ["lake", "river"] as MapShape[])
    for (const quality of ["high", "low"] as const)
      it(`${map} ${quality}: under ${AIR_BUDGET[quality] / 1e6} M triangles at 0.3, 1.2 and 2.5 m (the camera ceiling in a leap)`, () => {
        for (const seed of [1, 2])
          for (const airY of [0.3, 1.2, 2.5]) {
            const { total, parts } = startTriangles(map, quality, false, seed, clearest, "realistic", airY);
            if (total > AIR_BUDGET[quality]) console.log(map, quality, seed, airY, total, [...parts].sort((a, b) => b[1] - a[1]).slice(0, 6));
            expect(total).toBeLessThanOrEqual(AIR_BUDGET[quality]);
          }
      }, 120000);

  it("seenFromAir matches the shader: underwater share of the straight ray against the absorption radius", () => {
    const R = fogCullRadius(9, false);
    // straight down: the whole path is the depth
    expect(seenFromAir(0, R - 0.01, 1, R)).toBe(true);
    expect(seenFromAir(0, R + 0.01, 1, R)).toBe(false);
    // at or above the surface: always seen (reeds stand in clear air)
    expect(seenFromAir(500, 0, 1, R)).toBe(true);
    expect(seenFromAir(500, -0.5, 1, R)).toBe(true);
    // a weed top 1 m down, camera 1 m up: path = hypot(h, 2) / 2 -> kept up to hypot = 2R
    const h = Math.sqrt((2 * R) ** 2 - 4);
    expect(seenFromAir(h - 0.01, 1, 1, R)).toBe(true);
    expect(seenFromAir(h + 0.01, 1, 1, R)).toBe(false);
  });

  it("inAirWedge keeps what is ahead and near, drops what is behind", () => {
    const a = { y: 1, fx: 1, fz: 0, waterRadius: 10 };
    expect(inAirWedge(30, 0, a, 4)).toBe(true);
    expect(inAirWedge(30, 30, a, 4)).toBe(true); // 45 deg off: inside the wide-screen wedge
    expect(inAirWedge(-30, 0, a, 4)).toBe(false);
    expect(inAirWedge(-3, 0, a, 4)).toBe(true); // near: under the camera's downward view
    expect(inAirWedge(-30, 0, { ...a, fx: 0.1 }, 4)).toBe(true); // looking straight down: keep the ring
  });

  it("an airborne cull repacks when the camera turns past the step, not on every small turn", () => {
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), 2);
    const m = new THREE.Matrix4();
    mesh.setMatrixAt(0, m.makeTranslation(20, 0.5, 0)); // ahead, above the surface
    mesh.setMatrixAt(1, m.makeTranslation(-20, 0.5, 0)); // behind
    const c = new InstanceCull(mesh, 0.1);
    const air = (yaw: number) => ({ x: 0, z: 0, radius: Infinity, air: { y: 1, fx: Math.cos(yaw), fz: Math.sin(yaw), waterRadius: 10 } });
    c.update(air(0));
    expect(mesh.count).toBe(1);
    c.update(air(Math.PI)); // turned round: the one behind is now ahead
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.array[12]).toBeCloseTo(-20);
    c.update(air(Math.PI + 0.05)); // small turn: no repack, nothing lost
    expect(mesh.instanceMatrix.array[12]).toBeCloseTo(-20);
  });
});
