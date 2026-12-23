/**
 * Development only (vite dev server): /scripts/fish-lab.html?fish=pike,roach&pose=swim,turn,gape&view=side
 * Shows species in rows and poses in columns, to judge models, skins and motion side by side.
 * view: side, top, front, close (the head). cm=1.4 shows them at that length (a hatchling's shape and colours) instead of a metre. film=N steps a pose through N moments instead (columns).
 */
import * as THREE from "three";
import { applySwim, poseBuffers, writePose } from "../src/render/fishGeometry";
import { applyFishSkin, waterEnvironment } from "../src/render/fish";
import { ANATOMY, DETAIL } from "../src/render/fishModel";
import { GrowingModel } from "../src/render/hatchling";
import { SwimPose, bodyPlan } from "../src/render/swim";
import type { FishSpecies } from "../src/render/shaders/fishSkin.glsl";
import { applyWater, createWaterUniforms, setWaterLight } from "../src/render/water";
import type { RenderCtx } from "../src/render/ctx";

const q = new URLSearchParams(location.search);
const fish = (q.get("fish") ?? "pike,perch,roach").split(",") as FishSpecies[];
const view = q.get("view") ?? "side";
const detail = DETAIL[(q.get("detail") ?? "hero") as keyof typeof DETAIL];
type Look = Partial<Pick<SwimPose, "phase" | "amp" | "bend" | "coil" | "raise" | "spread" | "scull" | "gape">>;
const POSES: Record<string, Look> = {
  still: { amp: 0, raise: 1, spread: 0.3, scull: 0 },
  swim: { amp: 1, phase: 0.6, raise: 0.6, spread: 0.2 },
  swim2: { amp: 1, phase: 3.7, raise: 0.6, spread: 0.2 },
  turn: { amp: 0.4, bend: 0.8, raise: 0.9, spread: 0.5 },
  c: { amp: 0.2, bend: 1.8, raise: 1, spread: 0.8 },
  coil: { amp: 0.05, coil: 0.9, raise: 0.9, spread: 0.6 },
  gape: { amp: 0.4, gape: 1, raise: 0.6, spread: 0.3 },
  hover: { amp: 0.15, raise: 1, spread: 0.9, scull: 1 },
  sprint: { amp: 1.2, phase: 2, raise: 0.12, spread: 0.02 },
};
const film = Number(q.get("film") ?? 0);
const names = film ? Array.from({ length: film }, (_, i) => `t${i}`) : (q.get("pose") ?? "still,swim,turn").split(",");
const cw = Number(q.get("w") ?? 420), ch = Number(q.get("h") ?? 220);
const canvas = document.querySelector("canvas")!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(cw * names.length, ch * fish.length);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = Number(q.get("exposure") ?? 1.5);
renderer.setScissorTest(true);
const envMap = waterEnvironment(renderer);
const water = createWaterUniforms(5);
setWaterLight(water, { light: 0.9, season: "summer", visibilityM: 60 }, "realistic");
water.uWaterDensity.value *= 0.25;
const camera = new THREE.PerspectiveCamera(20, cw / ch, 0.003, 50);
const scene = new THREE.Scene();
const ctx = { scene, camera, renderer, uTime: { value: 0 }, water, gfx: { style: "realistic", quality: "high", qualityChosen: true } } as unknown as RenderCtx;
scene.background = new THREE.Color(0x2b5a55);
const sun = new THREE.DirectionalLight(0xfff0d0, 3);
sun.position.set(0.5, 3, 1.6);
scene.add(sun, new THREE.HemisphereLight(0xb4d8cf, 0x8c8264, 1.2));

const cm = Number(q.get("cm") ?? 100), size = cm / 100;
const at = new THREE.Vector3(0, -1.5, 0);
const place = (id: FishSpecies): void => {
  const deep = Math.max(...ANATOMY[id].body.map((k) => k[1] + k[2]));
  const d = (view === "close" ? 0.95 : 1.75) * size;
  const look = at.clone();
  if (view === "close") look.x += 0.36 * size;
  const dir = { side: [0, 0.05, 1], top: [0, 1, 0.02], front: [1, 0.12, 0.35], close: [0.25, 0.08, 1], quarter: [0.75, 0.35, 0.8] }[view] ?? [0, 0, 1];
  camera.position.copy(look).add(new THREE.Vector3(...(dir as [number, number, number])).normalize().multiplyScalar(d * (view === "close" ? 0.6 + deep * 1.7 : 1)));
  camera.lookAt(look);
};

fish.forEach((id, row) => {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.15, envMap, envMapIntensity: 1.1 });
  applySwim(mat, !!ANATOMY[id].snake);
  applyFishSkin(mat, ctx, id, 1, 0, 0);
  applyWater(mat, ctx);
  const live = new SwimPose(3, bodyPlan(id));
  names.forEach((name, col) => {
    const poses = poseBuffers(1);
    const p = new SwimPose(1, bodyPlan(id));
    if (film) {
      // a startled fish: it cruises, turns round on the spot and is off
      for (let k = 0; k < (col ? 2 : 60); k++) live.step({ speed: col ? 1.6 : 0.3, yaw: col ? 2.4 : 0, pitch: 0, lengthM: 0.3, dt: 1 / 60, alarm: col ? 1 : 0 });
      Object.assign(p, { phase: live.phase, amp: live.amp, bend: live.bend, coil: live.coil, raise: live.raise, spread: live.spread, scull: live.scull, gape: live.gape });
    } else Object.assign(p, POSES[name] ?? {});
    writePose(poses, 0, p);
    const model = new GrowingModel(id, detail, poses);
    model.grow(cm);
    const mesh = new THREE.Mesh(model.geometry, mat);
    mesh.scale.setScalar(size);
    mesh.frustumCulled = false;
    mesh.position.copy(at);
    if (film) mesh.rotation.y = -live.heading;
    scene.add(mesh);
    place(id);
    const y = ch * (fish.length - 1 - row);
    renderer.setViewport(cw * col, y, cw, ch);
    renderer.setScissor(cw * col, y, cw, ch);
    renderer.render(scene, camera);
    scene.remove(mesh);
    const tag = document.createElement("div");
    tag.className = "tag";
    tag.style.cssText = `left:${cw * col + 6}px;top:${ch * row + 4}px`;
    tag.textContent = `${id} ${name}`;
    document.body.append(tag);
  });
});
document.title = "ready";
