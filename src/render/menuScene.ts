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
import { applySwim, poseBuffers, posedGeometry, posesChanged, writePose } from "./fishGeometry";
import { bodyPlan, SwimPose } from "./swim";
import { ANATOMY, buildFishModel, DETAIL } from "./fishModel";
import { checkShaders, type GfxSettings } from "./gfxSettings";
import { groundMix, groundUniforms, startGround } from "./groundTextures";
import { plantMaterial, plantModels, type PlantKind } from "./plants";
import type { FishSpecies } from "./shaders/fishSkin.glsl";
import { domeFragment, domeVertex } from "./shaders/snell.glsl";
import { bedMaterial, rockMaterial, stoneGeometry } from "./terrain";
import { applyCaustics, applyWater, buildShafts, createWaterUniforms, setWaterLight } from "./water";
import { STYLES } from "./waterStyle";
import { waterParams, type WaterId } from "../sim/waters";

/** Screen area (CSS pixels) the animal should fill, nose to tail. */
export interface Stage {
  left: number;
  right: number;
  /** height of the body's centre line */
  y: number;
}

export interface MenuScene {
  setSpecies(skin: PreyKind | "pike", dir: number): void;
  /** the animal swims in this water: its colour, its murk and its bed */
  setWater(id: WaterId): void;
  setStage(s: Stage): void;
  dispose(): void;
}

const FOV = 32;
const DEPTH = -1.6; // the body's centre line
const BED = -2.15;
const SWAP_S = 0.45;
const DIST = 1.7; // camera distance (m) on a desktop screen, which the water is tuned for
const isCrawlerSkin = (skin: string): boolean => skin !== "pike" && isCrawler(defaultParams.prey[skin as PreyKind]);

/** The ground of a water: how much there is of each kind, and its tint. A few metres hold what a lake spreads over many: patches of each, shrunk. */
function paintBed(g: THREE.BufferGeometry, id: WaterId): void {
  const pos = g.attributes.position!, mix = g.attributes.aMix as THREE.BufferAttribute, col = g.attributes.color as THREE.BufferAttribute;
  const { ground } = STYLES[id];
  for (let i = 0; i < pos.count; i++) {
    const k = groundMix(pos.getX(i) * 3 + 60, pos.getZ(i) * 3 + 20, 2.2, 0.06, ground);
    mix.setXYZW(i, k.gravel, k.silt * 0.6, k.algae * 0.8, k.tone);
    col.setXYZ(i, ...ground.tint);
  }
  mix.needsUpdate = col.needsUpdate = true;
}

/** Rolling ground: one displaced grid over the game's ground textures. */
function buildBed(rng: () => number): THREE.BufferGeometry {
  const n = 90;
  const g = new THREE.PlaneGeometry(14, 14, n, n).rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const at = new Float32Array(pos.count * 2);
  const waves = Array.from({ length: 9 }, (_, i) => ({ kx: (rng() - 0.5) * 2.2 * (1 + i), kz: (rng() - 0.5) * 2.2 * (1 + i), ph: rng() * 6.28, a: 0.07 / (1 + i) }));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let y = 0;
    for (const w of waves) y += Math.sin(x * w.kx + z * w.kz + w.ph) * w.a;
    pos.setY(i, y - 0.02 * z);
    at.set([x, z], i * 2);
  }
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
  g.setAttribute("aMix", new THREE.BufferAttribute(new Float32Array(pos.count * 4), 4));
  g.setAttribute("aGround", new THREE.BufferAttribute(at, 2));
  paintBed(g, "lake");
  g.computeVertexNormals();
  return g;
}

export function createMenuScene(canvas: HTMLCanvasElement, gfx: GfxSettings, pixelRatio: number, still: boolean, onReady: () => void = () => undefined): MenuScene {
  const low = gfx.quality === "low";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = checkShaders(location.search, import.meta.env.DEV);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.5;
  renderer.setPixelRatio(Math.min(pixelRatio, low ? 1 : 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 40);
  const uTime = { value: 0 };
  const water = createWaterUniforms(5);
  // thinner than in the game, and nearer the lake's clarity: this is a portrait
  const clarity = (id: WaterId): number => {
    const sight = waterParams(defaultParams, id).environment.visibilityClearM / defaultParams.environment.visibilityClearM;
    return setWaterLight(water, { light: 0.42, season: "autumn", visibilityM: 8.5 * Math.sqrt(sight) }, "realistic", id).density * 0.72;
  };
  let clear = clarity("lake");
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
    applyCaustics(m, ctx, true);
    applyWater(m, ctx);
    garbage.push(m);
    return m;
  };
  const ground = groundUniforms();
  const groundPaint = startGround(renderer, ground, "low");
  garbage.push(groundPaint);
  const bedGeo = buildBed(rng);
  const bed = new THREE.Mesh(bedGeo, lit(bedMaterial(ground)));
  bed.position.y = BED;
  scene.add(bed);
  garbage.push(bedGeo);
  const groundY = (x: number, z: number): number => {
    const n = 90, p = bedGeo.attributes.position as THREE.BufferAttribute;
    const at = (k: number): number => Math.min(n, Math.max(0, Math.round(((k + 7) / 14) * n)));
    return BED + p.getY(at(z) * (n + 1) + at(x));
  };

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const scatter = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, place: (i: number) => void): void => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    for (let i = 0; i < count; i++) {
      place(i);
      mesh.setMatrixAt(i, m4.compose(v, q.setFromEuler(e), sc));
      mesh.setColorAt(i, c);
    }
    mesh.frustumCulled = false;
    scene.add(mesh);
    garbage.push(geo, mesh);
  };
  // stones half sunk in the ground
  const stoneMat = lit(rockMaterial(ground));
  for (const variant of [0, 1, 2])
    scatter(stoneGeometry(variant, low ? 2 : 3), stoneMat, 26, () => {
      const s = 0.02 + 0.13 * rng() ** 4;
      const x = (rng() - 0.5) * 6, z = -2.4 + rng() * 3.2;
      v.set(x, groundY(x, z) + s * 0.1, z);
      e.set((rng() - 0.5) * 0.5, rng() * 6.28, (rng() - 0.5) * 0.5);
      sc.set(s * (1 + rng() * 0.6), s * 0.8, s);
      const grey = 0.75 + rng() * 0.6;
      c.setRGB(grey, grey * 0.97, grey * 0.88);
    });

  // plants in clumps behind the animal and at the edges, leaving the middle open
  const models = plantModels(low ? "low" : "high");
  const clumps = Array.from({ length: 24 }, (_, i) => {
    const x = (rng() - 0.5) * 7;
    return { x, z: Math.abs(x) > 1.9 ? -1.6 + rng() * 1.4 : -3.6 + rng() * 1.4, kind: i % 3 };
  });
  const clump = (kind: number, spread: number): void => {
    const mine = clumps.filter((k) => k.kind === kind);
    const k = mine[Math.floor(rng() * mine.length)]!;
    const x = k.x + (rng() - 0.5) * spread, z = k.z + (rng() - 0.5) * spread;
    v.set(x, groundY(x, z) - 0.02, z);
    e.set((rng() - 0.5) * 0.3, rng() * 6.28, (rng() - 0.5) * 0.3);
  };
  const plants = (kind: PlantKind): THREE.Material => {
    const m = plantMaterial(ctx, kind);
    garbage.push(m);
    return m;
  };
  scatter(models.reed.near, plants("reed"), low ? 40 : 70, () => {
    clump(0, 0.35);
    sc.set(0.5 + rng() * 0.6, 1.4 + rng() * 1.3, 1);
    c.setHSL(0.19 + rng() * 0.05, 0.42, 0.24 + rng() * 0.14);
  });
  scatter(models.weed.near, plants("feather"), low ? 34 : 60, () => {
    clump(1, 0.8);
    const h = 0.3 + 0.95 * rng() ** 1.3;
    sc.set(h, h, h);
    c.setHSL(0.27 + rng() * 0.08, 0.34, 0.24 + rng() * 0.12);
  });
  scatter(models.tuft.near, plants("tuft"), low ? 30 : 60, () => {
    clump(2, 1.3);
    const h = 0.14 + 0.24 * rng();
    sc.set(h, h, h);
    c.setHSL(0.22 + rng() * 0.07, 0.4, 0.2 + rng() * 0.12);
  });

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
  const shafts = buildShafts(ctx, null);
  shafts.update({ light: 0.8 } as never, new THREE.Vector3(0, DEPTH, 0));
  garbage.push(shafts);

  // --- the animal ---
  interface Actor {
    group: THREE.Group;
    skin: string;
    crawler: boolean;
    /** a fish's own motion: `u` body lengths a second */
    swim: ((u: number, yaw: number, dt: number, yawn: boolean) => void) | null;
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
    let geo: THREE.BufferGeometry;
    let swim: Actor["swim"] = null;
    if (crawler) {
      geo = crustaceanGeometryFor(skin, "hero");
      applyShell(mat, ctx, shell);
    } else {
      const fish = skin as FishSpecies;
      const poses = poseBuffers(1);
      const p = new SwimPose(5, { ...bodyPlan(fish), flashes: false });
      geo = posedGeometry(buildFishModel(fish, DETAIL.hero), poses);
      swim = (u, yaw, dt, yawn) => {
        p.step({ speed: u * 0.4, yaw, pitch: 0, lengthM: 0.4, dt, exact: true, lunge: yawn });
        writePose(poses, 0, p);
        posesChanged(poses);
      };
      swim(0.8, 0, 1 / 60, false);
      applySwim(mat, !!ANATOMY[fish].snake);
      applyFishSkin(mat, ctx, fish, 1, 0.15, fill);
    }
    applyCaustics(mat, ctx, true);
    applyWater(mat, ctx);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const group = new THREE.Group();
    group.add(mesh);
    group.visible = false;
    scene.add(group);
    garbage.push(geo, mat);
    return { group, skin, crawler, swim, t: 0, dir };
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
    if (!warm || document.hidden || now - last < pace.minGapMs) return;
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
      // it comes in fast, then idles along, and yawns once in a while
      if (!still) actor.swim?.(0.75 + 2.6 * (1 - ease(actor.t / SWAP_S)), -actor.group.rotation.y, dt, actor.t % 11 > 10.4);
    }
    leaving = leaving.filter((a) => {
      a.t += still ? 1 : dt;
      pose(a, true);
      if (!still) a.swim?.(3.2, -a.group.rotation.y, dt, false);
      if (a.t < SWAP_S) return true;
      a.group.visible = false;
      return false;
    });
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);
  // nothing is drawn before its shaders are ready, so the page answers at once meanwhile
  let warm = false;
  const soon = (compiled: Promise<unknown>): Promise<unknown> => Promise.race([compiled, new Promise((r) => setTimeout(r, 6000))]).catch(() => undefined);
  const lakeReady = soon(renderer.compileAsync(scene, camera)).then(() => {
    if (dead) return;
    groundPaint.paint();
    warm = true;
  });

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
      void Promise.all([lakeReady, soon(ready)]).then(enter);
    },
    setWater(id) {
      clear = clarity(id);
      water.uWaterTakes.value.set(...STYLES[id].takes);
      water.uWaterSinks.value.set(...STYLES[id].sinks);
      paintBed(bedGeo, id);
      shafts.setWater(id);
      layout();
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
