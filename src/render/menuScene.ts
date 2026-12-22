/**
 * The start screen's live picture: the chosen animal swimming in open water over a weedy bed. Its own small renderer
 * and scene (no lake, no simulation), built from the same water, skins and models as the game, so it is up at once.
 */
import * as THREE from "three";
import { isCrawler } from "../sim/euroSpecies";
import { defaultParams, type PreyKind } from "../sim/params";
import { seededRng, type RenderCtx } from "./ctx";
import { CrawlerPoser, demoPose } from "./crawlerPose";
import { applyShell, crustaceanGeometryFor, setShellPose, shellPose } from "./crustacean";
import { applyFishSkin, waterEnvironment } from "./fish";
import { addTailWag } from "./fishGeometry";
import { ANATOMY, buildFishModel, DETAIL } from "./fishModel";
import type { GfxSettings } from "./gfxSettings";
import type { FishSpecies } from "./shaders/fishSkin.glsl";
import { domeFragment, domeVertex } from "./shaders/snell.glsl";
import { applyCaustics, applyWater, buildShafts, createWaterUniforms, setWaterLight } from "./water";

/** Screen area (CSS pixels) the animal should fill, nose to tail. */
export interface Stage {
  left: number;
  right: number;
  /** height of the body's centre line */
  y: number;
}

export interface MenuScene {
  setSpecies(skin: PreyKind | "pike", dir: number): void;
  setStage(s: Stage): void;
  dispose(): void;
}

const FOV = 32;
const DEPTH = -1.6; // the body's centre line
const BED = -2.15;
const SWAP_S = 0.45;
const DIST = 1.7; // camera distance (m) on a desktop screen, which the water is tuned for
const isCrawlerSkin = (skin: string): boolean => skin !== "pike" && isCrawler(defaultParams.prey[skin as PreyKind]);

/** Rolling silt with stones: one displaced grid, coloured per vertex. */
function buildBed(rng: () => number): THREE.BufferGeometry {
  const n = 90;
  const g = new THREE.PlaneGeometry(14, 14, n, n).rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const waves = Array.from({ length: 9 }, (_, i) => ({ kx: (rng() - 0.5) * 2.2 * (1 + i), kz: (rng() - 0.5) * 2.2 * (1 + i), ph: rng() * 6.28, a: 0.07 / (1 + i) }));
  const c = new THREE.Color(), silt = new THREE.Color("#8a7f58"), dark = new THREE.Color("#4a452c");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let y = 0;
    for (const w of waves) y += Math.sin(x * w.kx + z * w.kz + w.ph) * w.a;
    pos.setY(i, y - 0.02 * z);
    c.copy(dark).lerp(silt, THREE.MathUtils.clamp(0.5 + y * 4 + (rng() - 0.5) * 0.3, 0, 1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** One ribbon leaf, unit height, with a twist; bent and swayed per instance in the vertex shader. */
function buildLeaf(): THREE.BufferGeometry {
  const rows = 9;
  const g = new THREE.PlaneGeometry(1, 1, 2, rows).translate(0, 0.5, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const v = pos.getY(i);
    const w = 0.028 * Math.sin(Math.PI * Math.min(1, 0.18 + 0.82 * v)) ** 0.6 * (v > 0.98 ? 0.1 : 1);
    const a = v * 2.4;
    pos.setXYZ(i, pos.getX(i) * w * Math.cos(a), v, pos.getX(i) * w * Math.sin(a));
  }
  g.computeVertexNormals();
  return g;
}

export function createMenuScene(canvas: HTMLCanvasElement, gfx: GfxSettings, still: boolean, onReady: () => void = () => undefined): MenuScene {
  const low = gfx.quality === "low";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.5;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, low ? 1 : 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 40);
  const uTime = { value: 0 };
  const water = createWaterUniforms(5);
  const clear = setWaterLight(water, { light: 0.42, season: "autumn", visibilityM: 8.5 }, "realistic").density * 0.72;
  // the builders below read only these; there is no lake behind the start screen
  const ctx = { scene, camera, renderer, uTime, water, gfx: { style: "stylised", quality: low ? "low" : "high", qualityChosen: true }, rng: (salt: number) => seededRng(977 + salt) } as unknown as RenderCtx;
  const rng = seededRng(41);
  const envMap = waterEnvironment(renderer);
  const garbage: { dispose(): void }[] = [renderer, envMap];

  const domeGeo = new THREE.SphereGeometry(1, 32, 24);
  const domeMat = new THREE.ShaderMaterial({ uniforms: { ...water }, vertexShader: domeVertex, fragmentShader: domeFragment, side: THREE.BackSide, depthWrite: false, depthTest: false });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  garbage.push(domeGeo, domeMat);

  const sun = new THREE.DirectionalLight(0xffe2b0, 4.2);
  sun.position.set(-1.5, 5, 2.4);
  scene.add(sun, new THREE.HemisphereLight(0xbfe2dc, 0x2a3226, 1.25));
  const bounce = new THREE.DirectionalLight(0xa8d8b8, 0.7);
  bounce.position.set(1, -1, 3);
  scene.add(bounce);

  const lit = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    applyCaustics(m, ctx);
    applyWater(m, ctx);
    garbage.push(m);
    return m;
  };
  const bedGeo = buildBed(rng);
  const bed = new THREE.Mesh(bedGeo, lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  bed.position.y = BED;
  scene.add(bed);
  garbage.push(bedGeo);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  // stones half sunk in the silt
  const stoneGeo = new THREE.SphereGeometry(1, 18, 12);
  {
    const p = stoneGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(1 + 0.13 * Math.sin(v.x * 3.1 + 1) * Math.cos(v.y * 2.7) + 0.08 * Math.sin(v.z * 5.3));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    stoneGeo.computeVertexNormals();
  }
  const stones = new THREE.InstancedMesh(stoneGeo, lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })), 90);
  for (let i = 0; i < stones.count; i++) {
    const s = 0.018 + 0.11 * rng() ** 4;
    v.set((rng() - 0.5) * 6, BED - 0.01, -2.4 + rng() * 3.4);
    m4.compose(v, q.setFromEuler(e.set(rng() * 3, rng() * 6, rng() * 3)), sc.set(s * (1 + rng() * 0.6), s * 0.7, s));
    stones.setMatrixAt(i, m4);
    stones.setColorAt(i, c.setHSL(0.11 + rng() * 0.06, 0.12 + rng() * 0.14, 0.16 + rng() * 0.2));
  }
  scene.add(stones);
  garbage.push(stoneGeo, stones);

  // tape grass in clumps behind the animal and at the edges, leaving the middle open
  const leafGeo = buildLeaf();
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  leafMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec3 root = instanceMatrix[3].xyz;
      float bend = position.y * position.y;
      transformed.x += bend * (0.16 * sin(uTime * 0.7 + root.x * 1.7 + root.z) + 0.1 * sin(root.x * 37.0));
      transformed.z += bend * 0.1 * sin(uTime * 0.9 + root.z * 2.3);`,
    );
  };
  leafMat.customProgramCacheKey = () => "menuleaf";
  const leaves = new THREE.InstancedMesh(leafGeo, lit(leafMat), low ? 200 : 420);
  const clumps = Array.from({ length: 22 }, () => {
    const x = (rng() - 0.5) * 7;
    return { x, z: Math.abs(x) > 1.9 ? -1.6 + rng() * 1.6 : -3.4 + rng() * 1.6, h: 0.35 + 1.3 * rng() ** 1.6 };
  });
  for (let i = 0; i < leaves.count; i++) {
    const k = clumps[i % clumps.length]!;
    const h = k.h * (0.55 + 0.6 * rng());
    v.set(k.x + (rng() - 0.5) * 0.45, BED - 0.03, k.z + (rng() - 0.5) * 0.35);
    m4.compose(v, q.setFromEuler(e.set((rng() - 0.5) * 0.2, rng() * 6.28, (rng() - 0.5) * 0.25)), sc.set(1 + rng(), h, 1 + rng()));
    leaves.setMatrixAt(i, m4);
    leaves.setColorAt(i, c.setHSL(0.17 + rng() * 0.09, 0.4 + rng() * 0.25, 0.12 + rng() * 0.14));
  }
  leaves.frustumCulled = false;
  scene.add(leaves);
  garbage.push(leafGeo, leaves);

  // drifting specks
  const N = 160;
  const speck = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) speck.set([(rng() - 0.5) * 5, BED + rng() * 2.2, -2 + rng() * 3.2], i * 3);
  const speckGeo = new THREE.BufferGeometry();
  speckGeo.setAttribute("position", new THREE.BufferAttribute(speck, 3));
  const speckMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: `uniform float uTime; varying float vA;
void main() {
  vec3 p = position + vec3(0.12 * sin(uTime * 0.21 + position.y * 9.0) + 0.03 * uTime, 0.06 * sin(uTime * 0.3 + position.x * 7.0), 0.0);
  p.x = mod(p.x + 2.5, 5.0) - 2.5;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vA = 0.3 + 0.3 * sin(position.z * 40.0);
  gl_PointSize = clamp(9.0 / -mv.z, 1.0, 5.0);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(0.85, 0.95, 0.8, vA * smoothstep(0.5, 0.1, d)); }`,
    transparent: true,
    depthWrite: false,
  });
  scene.add(new THREE.Points(speckGeo, speckMat));
  garbage.push(speckGeo, speckMat);
  const shafts = buildShafts(ctx);
  shafts.update({ light: 0.8 } as never, new THREE.Vector3(0, DEPTH, 0));
  garbage.push(shafts);

  // --- the animal ---
  interface Actor {
    group: THREE.Group;
    skin: string;
    crawler: boolean;
    /** seconds since it was told to come (or go) */
    t: number;
    dir: number;
  }
  const shell = shellPose();
  const poser = new CrawlerPoser(0);
  const fill = 0.3;
  const makeActor = (skin: PreyKind | "pike", dir: number): Actor => {
    const crawler = isCrawlerSkin(skin);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05, vertexColors: crawler, envMap, envMapIntensity: 1.15 });
    const geo = crawler ? crustaceanGeometryFor(skin, "hero") : buildFishModel(skin as FishSpecies, DETAIL.hero);
    if (crawler) applyShell(mat, ctx, shell);
    else {
      const snake = !!ANATOMY[skin as FishSpecies].snake;
      addTailWag(mat, { uTime, uWag: { value: snake ? 0.03 : 0.028 }, uFreq: { value: snake ? 5 : 3.4 }, uSnake: { value: snake ? 1 : 0 } }, false);
      applyFishSkin(mat, ctx, skin as FishSpecies, 1, 0.15, fill);
    }
    applyCaustics(mat, ctx);
    applyWater(mat, ctx);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const group = new THREE.Group();
    group.add(mesh);
    group.visible = false;
    scene.add(group);
    garbage.push(geo, mat);
    return { group, skin, crawler, t: 0, dir };
  };
  // every animal shown stays built while the menu is open, so paging back and forth never compiles a shader twice
  const cast = new Map<string, Actor>();
  let actor: Actor | null = null;
  let leaving: Actor[] = [];
  let wanted = "";

  // --- drag to turn the animal round ---
  let turn = 0, turnV = 0, dragX: number | null = null;
  const down = (ev: PointerEvent): void => {
    dragX = ev.clientX;
    canvas.setPointerCapture?.(ev.pointerId);
  };
  const move = (ev: PointerEvent): void => {
    if (dragX === null) return;
    turnV = (ev.clientX - dragX) * 0.009;
    turn += turnV;
    dragX = ev.clientX;
  };
  const up = (): void => void (dragX = null);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);

  let stage: Stage = { left: 0.2, right: 0.8, y: 0.45 };
  let w = 0, h = 0;
  const layout = (): void => {
    w = canvas.clientWidth || innerWidth;
    h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // far enough back that one body length spans the stage, then slide the picture so it sits there
    const span = Math.max(80, stage.right - stage.left);
    const perPx = 1 / span;
    const dist = (h * perPx) / (2 * Math.tan((FOV * Math.PI) / 360));
    // a phone's camera stands farther back: thin the water to match, or the animal fades into it
    water.uWaterDensity.value = clear * Math.min(1, DIST / dist);
    camera.position.set(0, DEPTH + 0.05, dist);
    camera.lookAt(0, DEPTH, 0);
    camera.setViewOffset(w, h, w / 2 - (stage.left + stage.right) / 2, h / 2 - stage.y, w, h);
    camera.updateProjectionMatrix();
  };
  addEventListener("resize", layout);

  const ease = (x: number): number => 1 - (1 - Math.min(1, x)) ** 3;
  const pose = (a: Actor, out: boolean): void => {
    const k = ease(a.t / SWAP_S);
    const off = out ? -a.dir * k * 2.2 : a.dir * (1 - k) * 2.2;
    const bob = still ? 0 : Math.sin(uTime.value * 0.9) * 0.012;
    const sway = still ? 0 : Math.sin(uTime.value * 0.35) * 0.16;
    const eel = a.skin === "eel";
    if (a.crawler) {
      const crab = a.skin === "mittenCrab";
      a.group.scale.setScalar(crab ? 0.76 : 0.74);
      a.group.position.set(off, DEPTH - 0.14, 0);
      a.group.rotation.set(0.4, (crab ? -0.95 : -0.32) + sway + turn, 0, "XYZ");
    } else {
      a.group.position.set(off, DEPTH + bob, 0);
      a.group.rotation.set(eel ? 0.5 : 0.08, (eel ? -0.3 : -0.22) + sway + turn, still ? 0 : Math.sin(uTime.value * 0.5) * 0.02, eel ? "XYZ" : "YXZ");
    }
  };

  let raf = 0, last = performance.now(), dead = false;
  // a machine that cannot keep up gets fewer pixels, then a slide show: the buttons must stay quick whatever happens
  const pace = { frames: 0, acc: 0, minGapMs: 0 };
  const watchPace = (dt: number): void => {
    pace.acc += dt;
    if (++pace.frames < 12) return;
    const ms = (pace.acc / pace.frames) * 1000;
    pace.frames = pace.acc = 0;
    if (ms < 32 || pace.minGapMs) return;
    if (renderer.getPixelRatio() > 0.6) {
      renderer.setPixelRatio(renderer.getPixelRatio() > 1 ? 1 : 0.6);
      layout();
    } else if (ms > 90) pace.minGapMs = 700;
  };
  const frame = (now: number): void => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || now - last < pace.minGapMs) return;
    if (actor) watchPace((now - last) / 1000);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!still) uTime.value += dt;
    if (dragX === null) {
      turn += turnV;
      turnV *= Math.exp(-dt * 4);
      turn += (Math.round(turn / (2 * Math.PI)) * 2 * Math.PI - turn) * Math.min(1, dt * 0.8); // drifts back to side-on
    }
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) layout();
    if (actor?.crawler) {
      const walking = still ? 0 : 1 - ease(actor.t / SWAP_S);
      poser.step(still || walking > 0.1 ? "walk" : demoPose(actor.t), 0, actor.skin === "mittenCrab", dt);
      setShellPose(shell, poser, walking);
    }
    if (actor) {
      actor.t += still ? 1 : dt;
      pose(actor, false);
    }
    leaving = leaving.filter((a) => {
      a.t += still ? 1 : dt;
      pose(a, true);
      if (a.t < SWAP_S) return true;
      a.group.visible = false;
      return false;
    });
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return {
    setSpecies(skin, dir) {
      if (wanted === skin) return;
      wanted = skin;
      let next = cast.get(skin);
      if (!next) cast.set(skin, (next = makeActor(skin, dir)));
      const enter = (): void => {
        if (dead || wanted !== skin || !next || actor === next) return;
        leaving = leaving.filter((a) => a !== next);
        if (actor) leaving.push(Object.assign(actor, { t: 0, dir }));
        else onReady();
        next.t = actor ? 0 : SWAP_S;
        next.dir = dir;
        actor = next;
        pose(next, false);
        next.group.visible = true;
        turn = turnV = 0;
      };
      // the one on screen swims on until the next one's shader is ready
      next.group.visible = true;
      const ready = renderer.compileAsync(next.group, camera, scene);
      if (actor !== next) next.group.visible = false;
      Promise.race([ready, new Promise((r) => setTimeout(r, 4000))]).then(enter, enter);
    },
    setStage(s) {
      stage = s;
      layout();
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", layout);
      garbage.reverse().forEach((g) => g.dispose());
      renderer.forceContextLoss();
    },
  };
}
