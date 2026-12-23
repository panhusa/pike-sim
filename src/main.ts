import { afterReset, autoQuality, initialGfx, loadGfx, minPixelRatio, pickStart, rememberAuto, saveGfx, slowByChoice, type GfxSettings } from "./render/gfxSettings";
import { PikeScene } from "./render/scene";
import { CAMERA_LABEL, CAMERA_MODES, type CameraMode } from "./render/camera";
import { defaultParams } from "./sim/params";
import { angleDiff, clamp } from "./sim/math";
import { continueAsOffspring, lifeSummary, offspringOptions } from "./sim/lifecycle";
import { MILESTONE_TEXT } from "./sim/milestones";
import { turnRate, type PikeInput, type PikeState } from "./sim/pike";
import { restBlockers, restFor } from "./sim/rest";
import { parseSave, toSaveFile } from "./sim/save";
import { Minimap } from "./ui/minimap";
import { presetSettings, type SimSettings } from "./sim/settings";
import { placePlayerNearPrey, Simulation, type SimEvent } from "./sim/simulation";
import { AdaptiveResolution, stepPlan } from "./ui/frameBudget";
import { GameSession } from "./ui/gameSession";
import { BurstOutcomes, catchText } from "./ui/outcome";
import { hideOverlay } from "./ui/dom";
import { slotName, type NewLifeConfig } from "./ui/newLife";
import { showDeath, showLoading, showOnlineDeath, showPause } from "./ui/screens";
import type { SettingsPrefs } from "./ui/settingsRows";
import { showStart, type SharedWater, type StartMenu } from "./ui/startMenu";
import { isTouchDevice, loadControlMode, mountTouchControls, requestMotionPermission, saveControlMode, type ControlMode, type TouchControls, type TouchInput } from "./ui/touch";
import { persistDeath, persistNewLife } from "./ui/policy";
import { measureGpu } from "./render/gpuTest";
import { browserStorage, type SaveStore } from "./ui/storage";
import { lifeOf, listSlots, migrateV1, slotStore } from "./ui/slots";
import { GamepadInput, type PadState } from "./ui/gamepad";
import { openPadSetup, padSetupOpen } from "./ui/padSetup";
import { BLOCKER_TEXT, MISS_TEXT, pulseStomach, say, updateHud } from "./ui/hud";
import { Steering } from "./ui/steering";
import { RecControl } from "./ui/recControl";
import { OnlineHud } from "./ui/onlineHud";
import { updateHunting } from "./ui/huntingHud";
import { joinLake, loadName, onlinePlayers, openLake, saveName, waitFor, type Net } from "./net/lobby";
import { speciesOf } from "./species/profiles";
import { EGG_LENGTH_CM, placeInWeedBed, startLengthCm } from "./sim/nursery";

const $ = (id: string) => document.getElementById(id)!;
const canvas = $("c") as HTMLCanvasElement;
const overlay = $("overlay");
const query = new URLSearchParams(location.search);

// --- session recorder: F9 (or ?rec=1) records video + a JSON log of inputs and play, F9 again saves both ---
const rec = new RecControl();
const recStart = (): void => rec.start(canvas, { sim, touch: touchOn, gfx, steer });
const debug = query.get("debug") === "1";
let shadowsLabel = "";
const saveStorage = browserStorage();
migrateV1(saveStorage);
/** the save slot of the life being played (set by Continue / Start a new life on the start screen) */
let store: SaveStore = slotStore(saveStorage, "lake", 1);
// --- camera: C cycles modes, wheel zooms, Q/E orbit, V resets; the mode is remembered ---
const CAM_KEY = "pike.camera.v1";
function loadCameraMode(): CameraMode {
  try {
    const m = localStorage.getItem(CAM_KEY) as CameraMode | null;
    return m && CAMERA_MODES.includes(m) ? m : "chase";
  } catch {
    return "chase";
  }
}
function showCameraLabel(): void {
  if (view) $("cam").textContent = `Camera: ${CAMERA_LABEL[view.rig.mode]}  (C)`;
}
function nextCamera(): void {
  if (!view) return;
  const m = view.rig.next();
  try {
    localStorage.setItem(CAM_KEY, m);
  } catch {
    /* storage blocked */
  }
  showCameraLabel();
  say(`Camera: ${CAMERA_LABEL[m]}`, 1500);
  rec.event("camera", { mode: m });
}
addEventListener(
  "wheel",
  (e) => {
    if (!view || mode !== "playing") return;
    view.rig.zoom = clamp(view.rig.zoom * Math.exp(e.deltaY * 0.0012), 0.45, 2.8);
  },
  { passive: true },
);
const storedGfx = loadGfx(browserStorage());
let gfx = initialGfx(storedGfx, window.matchMedia?.("(pointer: coarse)").matches ?? false, browserStorage());
/** Apply and remember a graphics change. An automatic quality (touch default, fps drop) is never saved as a choice. */
function changeGfx(next: GfxSettings): void {
  gfx = next;
  saveGfx(browserStorage(), next.qualityChosen ? next : { ...next, quality: storedGfx.quality });
  void applyGfx();
}
/** Draw with `gfx`. The picture keeps moving in the old quality until the new one is ready. */
async function applyGfx(): Promise<void> {
  const v = view;
  if (!v) return;
  adaptiveRes = null; // nothing is judged by the frames in between
  if ((await v.changeGfx(gfx)) && view === v) adaptiveRes = new AdaptiveResolution(v.renderer.getPixelRatio(), minPixelRatio(screenMpx()));
}
const screenMpx = (): number => (innerWidth * innerHeight) / 1e6;
/** The graphics chip's speed, measured once, as the start page comes up. */
let gpuMs: number | null | undefined;
const startFor = (s: GfxSettings): ReturnType<typeof pickStart> => pickStart(s, (gpuMs ??= measureGpu()), screenMpx(), devicePixelRatio);
/** A laptop's chip may sprint through the first test: once more behind the first loading screen, and the slower one counts. */
let measuredTwice = false;
function measureAgain(): void {
  if (measuredTwice) return;
  measuredTwice = true;
  const again = measureGpu();
  if (gpuMs != null && again !== null) gpuMs = Math.max(gpuMs, again);
}
/** Settle on a quality this machine can draw and the resolution to start with, instead of finding out by stuttering. */
function fitGfx(): number {
  const start = startFor(gfx);
  gfx = { ...gfx, quality: start.quality };
  return start.ratio;
}
const gfxPref = {
  get style() {
    return gfx.style;
  },
  get quality() {
    return gfx.quality;
  },
  onStyle: (style: GfxSettings["style"]) => changeGfx({ ...gfx, style }),
  onQuality: (quality: GfxSettings["quality"]) => changeGfx({ ...gfx, quality, qualityChosen: true }),
};
const game = new GameSession(canvas);
addEventListener("pointerdown", () => game.audio.unlock());
addEventListener("touchstart", () => game.audio.unlock(), { passive: true });

// --- multiplayer: null in single player ---
let net: Net | null = null;
let myName = loadName();
const onlineHud = new OnlineHud($("room"), $("board"), $("tags"));

type Mode = "menu" | "loading" | "playing" | "paused" | "dead";
let mode: Mode = "menu";
let sim: Simulation | null = null;
let view: PikeScene | null = null;
/** Performance marks (scripts/startup-profile.py): set on entering a life, cleared after the first play frame is drawn. */
let firstRender = false;
let pendingPermission: Promise<boolean> | undefined;
let eventCursor = 0;
let lastDay = 0;

// --- input: the mouse sets a desired heading, the body turns toward it at its own rate ---
const steer = new Steering();
const gamepad = new GamepadInput();
let pad: PadState = gamepad.read([]);
const mousePref = steer.pref;
const keys = new Set<string>();
let burstQueued = false;
let restLatch = false; // after a rest stop, R must be released before resting again
const TIME_SCALES = [1, 10, 60];
let timeScaleIdx = 0;

// --- minimap and controls help ---
const minimap = new Minimap(document.getElementById("minimap") as HTMLCanvasElement);
const keysPanel = document.getElementById("keys")!;
function toggleKeys(show = !keysPanel.classList.contains("show")): void {
  keysPanel.classList.toggle("show", show); // an overlay over the running game; H or a tap closes it
}
document.getElementById("helpBtn")!.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleKeys();
});
keysPanel.addEventListener("click", () => toggleKeys(false));
let shownMode = "";

addEventListener("keydown", (e) => {
  keys.add(e.code);
  game.audio.unlock();
  if (e.code === "KeyH") toggleKeys();
  if (e.code === "F9") {
    e.preventDefault();
    if (rec.active) void rec.stop();
    else recStart();
  }
  if (e.code === "KeyN") say(minimap.toggle() ? "Minimap on (N)" : "Minimap off (N)");
  if (e.code === "KeyM") say(game.audio.toggleMute() ? "Sound off (M)" : "Sound on (M)");
  if (e.code === "KeyC" && mode === "playing") nextCamera();
  if (e.code === "KeyV" && view) {
    view.rig.orbit = 0;
    view.rig.zoom = 1;
  }
  if (e.code === "Space") burstQueued = true;
  if (e.code === "KeyB" && debug && view) shadowsLabel = view.toggleShadows() ? "" : "  ·  shadows off";
  if (e.code === "KeyT" && debug) timeScaleIdx = (timeScaleIdx + 1) % TIME_SCALES.length;
  if (e.code === "Escape") pause();
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "KeyR") restLatch = false;
});
canvas.addEventListener("mousedown", () => {
  if (mode === "playing" && !touchOn) burstQueued = true;
});
addEventListener("mousemove", (e) => {
  if (mode !== "playing" || document.pointerLockElement !== canvas) return;
  rec.mouse.dx += e.movementX;
  rec.mouse.dy += e.movementY;
  steer.mouseMove(e.movementX, e.movementY, sim?.player() ?? undefined);
});
canvas.addEventListener("click", () => {
  if (mode === "playing" && !touchOn && document.pointerLockElement !== canvas) lockPointer();
});
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== canvas && !touchOn) pause();
});

// --- phone controls (tilt / joystick); desktop path is untouched when touchOn is false ---
const touchOn = isTouchDevice();
/** Pointer lock needs a user gesture; after an async online join there is none, so a refusal is fine (a click locks). */
function lockPointer(): void {
  try {
    const r = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
    r?.catch?.(() => undefined);
  } catch {
    /* refused without a gesture */
  }
}
let controlMode: ControlMode = loadControlMode();
let touch: TouchControls | null = null;
let touchIn: TouchInput | null = null;
const controlsPref = touchOn ? { get mode() { return controlMode; }, onChange: (m: ControlMode) => ((controlMode = m), saveControlMode(m)) } : undefined;
function mountTouch(permission?: Promise<boolean>): void {
  if (!touchOn) return;
  touch?.dispose();
  touch = mountTouchControls($("touch"), { mode: controlMode, onPause: pause, onCamera: () => nextCamera(), permission });
  document.body.classList.add("touch");
}
const motionPermission = (): Promise<boolean> | undefined => (touchOn && controlMode === "tilt" ? requestMotionPermission() : undefined);

function playerInput(pl: PikeState): PikeInput {
  return (rec.lastInput = playerInputRaw(pl));
}

function playerInputRaw(pl: PikeState): PikeInput {
  const kbThrottle = Math.max(pad.throttle, keys.has("KeyW") || keys.has("ArrowUp") ? (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 0.25 : 1) : 0);
  const burst = burstQueued || !!touchIn?.burst;
  burstQueued = false;
  if (touchIn) touchIn.burst = false; // edge-triggered: one strike per press, not one per sim step
  const clearance = sim ? pl.pos.y - sim.world.bottomY(pl.pos.x, pl.pos.z) : null;
  return steer.input(pl, { kbThrottle, burst, touch: touchIn, controlMode, clearance, maxTurn: sim ? turnRate(pl, sim.paramsFor(pl)) : undefined });
}

// --- HUD ---
let outcomes = new BurstOutcomes();
function sayOutcome(e: SimEvent | null, s: Simulation): void {
  if (!e) return;
  if (e.type === "capture") {
    s.playerHintsDone = true;
    if (e.kind === "insect") say(`Snapped up an insect (+${e.grams.toFixed(1)} g)`);
    else if (e.kind === "frog") say(`Gulped a frog (+${Math.round(e.grams)} g)`);
    else say(catchText(e.kind === "pike" ? "pike" : s.p.prey[e.kind].label.toLowerCase(), e.lengthCm, e.grams));
    pulseStomach();
  } else if (e.type === "miss") say(MISS_TEXT[e.reason]);
  else if (e.type === "strike-empty") say("Nothing in range.");
}
function handleEvent(e: SimEvent, s: Simulation, pl: PikeState): void {
  if (view) game.event(e, s, pl, view);
  if (e.type === "milestone") return say(MILESTONE_TEXT[e.id]);
  if (!("pikeId" in e) || e.pikeId !== pl.id) return;
  sayOutcome(outcomes.push(e), s); // one line per burst: outcomes are buffered until the burst is over
}

function drainEvents(s: Simulation, pl: PikeState): void {
  for (; eventCursor < s.events.length; eventCursor++) {
    rec.simEvent(s.events[eventCursor]!, pl);
    handleEvent(s.events[eventCursor]!, s, pl);
  }
  if (s.events.length < eventCursor) eventCursor = s.events.length; // buffer was trimmed
  sayOutcome(outcomes.end(pl.alive && pl.burstTimeLeft > 0), s);
}

// --- saving ---
let lastSaveWarn = -Infinity;
function autosave(daily = false): void {
  // a shared lake is never saved; on the start screen the life was saved on the way there (and its slot may be deleted)
  if (net || mode === "menu" || !sim || !sim.player()?.alive) return;
  const text = toSaveFile(sim, new Date());
  let ok = store.save(text);
  if (daily && sim.settings.deathMode === "rewind") ok = store.saveRewind(text) && ok;
  if (!ok) warnSaveFailed();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") autosave();
});
addEventListener("pagehide", () => autosave());

// --- life flow ---
function settingsFrom(c: NewLifeConfig): SimSettings {
  const base = presetSettings(c.preset === "custom" ? "natural" : c.preset, c.deathMode, defaultParams);
  const s = c.preset === "custom" ? { ...base, rivalCount: c.rivalCount, rivalSizeScale: c.rivalSizeScale, aggression: c.aggression } : base;
  return { ...s, map: c.map, chill: c.chill, big: true, growthMul: c.growthMul, startEgg: c.startEgg, ...(c.species ? { species: c.species } : {}), ...(c.startCm === undefined ? {} : { startCm: c.startCm }) };
}

function warnSaveFailed(): void {
  if (!store.available || performance.now() - lastSaveWarn < 60000) return;
  lastSaveWarn = performance.now();
  say("Progress could not be saved");
}

/** Bumped on every enter (and when leaving online play), so a scene still compiling for an abandoned life is dropped. */
let enterToken = 0;
/** Next frame painted, so the loading screen shows before the main thread is busy building the scene. */
const nextPaint = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
/** Play starts after this even if shaders are still compiling (a lost WebGL context never reports them ready). */
const PREWARM_TIMEOUT_MS = 8000;
const PER_LIFE_MARKS = ["pike:scene0", "pike:prewarm0", "pike:render0", "pike:enter"];
const PER_LIFE_MEASURES = ["pike:scene", "pike:prewarm", "pike:firstRender"];

/**
 * Start playing `next`: show "Filling the lake…", build the scene and compile its shaders, then play.
 * The same simulation with a live scene (a respawn, continuing as offspring) keeps its scene, so a host never stops
 * simulating the shared lake for its guests.
 * Resolves true once playing (or on the death screen), false when another enter or a leave replaced it meanwhile.
 */
async function enter(next: Simulation, sameLife = false): Promise<boolean> {
  const token = ++enterToken;
  for (const n of PER_LIFE_MARKS) performance.clearMarks(n);
  for (const n of PER_LIFE_MEASURES) performance.clearMeasures(n);
  next.arcade = true; // game feel for the player; the realistic model stays the default in tests
  if (!(view && sim === next)) {
    view?.dispose();
    view = null;
    sim = null; // nothing renders or steps until the new scene is warm
    mode = "loading";
    showLoading(overlay, next.world.shape);
    if (!touchOn) lockPointer(); // still inside the click that started the life
    await nextPaint();
    if (token !== enterToken) return false;
    let v: PikeScene;
    try {
      performance.mark("pike:scene0");
      measureAgain();
      const ratio = fitGfx();
      v = new PikeScene(canvas, next, gfx, ratio);
      performance.measure("pike:scene", "pike:scene0");
    } catch (e) {
      console.error("scene build failed", e);
      if (net) leaveOnline();
      else openMenu();
      say("Could not start the 3D view. Try again, or reload the page.", 8000);
      return false;
    }
    v.rig.phone = touchOn;
    v.rig.setMode(loadCameraMode());
    performance.mark("pike:prewarm0");
    try {
      const timedOut = await Promise.race([
        v.prewarm(next.player()!, next.time, next.env).then(() => false),
        new Promise<boolean>((r) => setTimeout(() => r(true), PREWARM_TIMEOUT_MS)),
      ]);
      if (timedOut) v.abandonPrewarm(); // a late prewarm must not render outside frame()
    } catch (e) {
      console.error("shader prewarm failed", e); // play anyway: three.js compiles on first use
    }
    performance.measure("pike:prewarm", "pike:prewarm0");
    if (token !== enterToken) {
      v.dispose();
      return false;
    }
    sim = next;
    view = v;
  } else view.prepareActors(next.player()!); // same scene: the new pike's meshes exist before its first frame
  if (!view || !sim) return false;
  showCameraLabel();
  adaptiveRes = new AdaptiveResolution(view.renderer.getPixelRatio(), minPixelRatio(screenMpx()));
  fpsProbe = { acc: 0, frames: 0, done: false };
  const pl = sim.player()!;
  mountTouch(pendingPermission);
  pendingPermission = undefined;
  steer.reset(pl);
  eventCursor = sim.events.length;
  outcomes = new BurstOutcomes();
  game.authority = net?.kind !== "guest";
  if (!sameLife) game.enter(sim);
  document.body.classList.toggle("online", net !== null);
  lastDay = Math.floor(sim.time / sim.p.environment.dayLengthS);
  (window as unknown as { __pike: unknown }).__pike = { sim, view, player: pl };
  if (!pl.alive) {
    die(false, false);
    return true;
  }
  mode = "playing";
  hideOverlay(overlay);
  if (!touchOn) lockPointer();
  if (query.get("rec") === "1") recStart();
  if (sim.settings.startEgg && pl.lengthCm <= EGG_LENGTH_CM + 1e-6) {
    view.hatchAt(pl.pos, sim.time);
    say("You hatched in the weeds. Eat the tiny fish around you to grow", 4500);
    rec.event("hatch");
  }
  performance.mark("pike:enter", { detail: { programs: view.renderer.info.programs?.length ?? 0 } });
  firstRender = true;
  rec.event("enter", { settings: { ...sim.settings }, lengthCm: pl.lengthCm, online: net?.kind ?? null });
  return true;
}

/**
 * The graphics driver was reset (too much work, a driver update, a laptop switching chips): what was painted on the card
 * is gone, so the view is built again around the same life.
 */
canvas.addEventListener("webglcontextrestored", () => {
  if (!view) return;
  const life = sim, was = mode;
  view.dispose();
  view = null;
  if (!life || was === "menu") return; // the next life builds its own
  const next = afterReset(gfx);
  if (next.quality !== gfx.quality) rememberAuto(browserStorage(), next.quality, Date.now());
  gfx = next;
  rec.event("context-restored");
  void enter(life, true).then((ok) => ok && was === "paused" && pause());
});

/** Where a new human pike starts: a larva hatching in a weed bed, or within sight of food. */
function placeStart(s: Simulation, pl: PikeState): void {
  if (!(s.settings.startEgg && placeInWeedBed(s.world, pl))) placePlayerNearPrey(s, 7, pl);
}

function newLife(settings: SimSettings, seed: number): void {
  performance.clearMeasures("pike:sim");
  performance.clearMeasures("pike:save");
  performance.mark("pike:sim0");
  const s = new Simulation({ seed, settings });
  const pl = s.addPlayer(startLengthCm(settings, s.p));
  s.arcade = true;
  placeStart(s, pl);
  performance.measure("pike:sim", "pike:sim0");
  const kind = speciesOf(settings.species).label.toLowerCase();
  void enter(s).then((ok) => ok && say(`You are a ${pl.sex} ${kind}`));
  performance.mark("pike:save0");
  if (!persistNewLife(store, settings.deathMode, toSaveFile(s, new Date()))) warnSaveFailed();
  performance.measure("pike:save", "pike:save0");
}

// --- multiplayer flow ---
async function hostGame(name: string, water: SharedWater): Promise<void> {
  myName = saveName(name);
  const { host, sim: s, code } = await openLake(myName, { ...water, place: placeStart });
  net = { kind: "host", host };
  pendingPermission = motionPermission();
  void enter(s).then((ok) => ok && say(`Your code is ${code}. Friends join with it.`, 12000));
}

async function joinGame(name: string, rawCode: string): Promise<void> {
  myName = saveName(name);
  const { guest, code } = await joinLake(myName, rawCode);
  guest.onClosed = () => {
    if (net?.kind !== "guest") return;
    leaveOnline();
    say("The host closed the game", 8000);
  };
  net = { kind: "guest", guest };
  pendingPermission = motionPermission();
  void enter(guest.sim).then((ok) => ok && say(`Joined ${code}`));
}

function leaveOnline(): void {
  if (net?.kind === "host") net.host.close();
  if (net?.kind === "guest") net.guest.close();
  net = null;
  onlineHud.clear();
  enterToken++; // drop a scene still compiling for this lake
  view?.dispose();
  view = null;
  sim = null;
  openMenu();
}

function respawnOnline(): void {
  if (!sim || !net) return;
  if (net.kind === "host") {
    const old = sim.player();
    const pl = sim.addPlayer(startLengthCm(sim.settings, sim.p));
    if (old) sim.humanIds.delete(old.id);
    placeStart(sim, pl);
    void enter(sim);
    return;
  }
  const g = net.guest;
  g.respawn();
  waitFor(() => g.ready, 10000, "The host did not respawn you").then(
    () => void enter(g.sim),
    () => leaveOnline(),
  );
}

let startMenu: StartMenu | null = null;
const settingsPrefs = (): SettingsPrefs => ({
  controls: controlsPref,
  mouse: touchOn ? undefined : mousePref,
  gfx: gfxPref,
  padSetup: touchOn ? undefined : () => openPadSetup(gamepad.maps),
});

function openMenu(): void {
  mode = "menu";
  touch?.dispose();
  touch = null;
  touchIn = null;
  if (document.pointerLockElement) document.exitPointerLock?.();
  const seed = query.get("seed");
  performance.mark("pike:menu0");
  startMenu = showStart(
    overlay,
    listSlots(saveStorage),
    saveStorage !== null,
    {
      onContinue(x) {
        let life: Simulation;
        try {
          life = lifeOf(x);
        } catch (e) {
          console.warn("save cannot be continued", e);
          return alert(`${slotName(x)} is damaged and cannot be continued.`);
        }
        store = slotStore(saveStorage, x.map, x.n);
        pendingPermission = motionPermission();
        void enter(life);
      },
      onNew(c) {
        store = slotStore(saveStorage, c.map, c.slot);
        pendingPermission = motionPermission();
        newLife(settingsFrom(c), c.seed);
      },
      onDelete(x) {
        if (!slotStore(saveStorage, x.map, x.n).clear()) say("Could not delete that save");
        openMenu();
      },
      onDownload(t) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([t], { type: "application/json" }));
        a.download = "pike-save.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      online: { name: myName, onHost: hostGame, onJoin: joinGame },
      prefs: settingsPrefs(),
      picture() {
        fitGfx();
        // the picture costs about as much as the lake on Low
        return { gfx, pixelRatio: gfx.quality === "low" ? startFor({ ...gfx, qualityChosen: true }).ratio : devicePixelRatio };
      },
      touch: touchOn,
    },
    seed === null ? undefined : Number(seed),
  );
  performance.measure("pike:menu", "pike:menu0");
}

function pause(): void {
  if (mode !== "playing" || !sim) return;
  rec.event("pause");
  mode = "paused";
  keys.clear();
  touchIn = null;
  if (document.pointerLockElement) document.exitPointerLock?.();
  autosave();
  showPause(
    overlay,
    sim.milestones,
    () => {
      mode = "playing";
      hideOverlay(overlay);
      if (touchOn) mountTouch(motionPermission());
      else lockPointer();
    },
    () => {
      if (net) return leaveOnline();
      autosave();
      openMenu();
    },
    settingsPrefs(),
    net ? (net.kind === "host" ? `You are hosting under the code ${net.host.code}.` : "You are in a friend's water.") : undefined,
  );
}

function die(noOffspring = false, persist = true): void {
  if (!sim) return;
  if (net) {
    const pl = sim.player();
    mode = "dead";
    keys.clear();
    game.death();
    if (document.pointerLockElement) document.exitPointerLock?.();
    const killer = pl?.killedBy !== undefined ? playerName(pl.killedBy) : null;
    const cause = pl?.deathCause === "caught" ? "An angler landed you. Into the keep net!" : pl?.deathCause === "heron" ? "A heron speared you." : pl?.deathCause === "otter" ? "An otter caught you." : pl?.deathCause === "predator" ? (pl.lengthCm < 3 ? "Something on the bottom ate you while you were tiny." : "A big predatory fish got you.") : pl?.deathCause === "plague" ? "Crayfish plague, caught from a signal crayfish." : killer ? `${killer} ate you.` : pl?.deathCause === "starvation" ? "You starved." : "A bigger pike got you.";
    return showOnlineDeath(overlay, cause, game.points, respawnOnline, leaveOnline);
  }
  const s = lifeSummary(sim);
  if (!s) return;
  mode = "dead";
  keys.clear();
  game.death();
  if (document.pointerLockElement) document.exitPointerLock?.();
  const dm = sim.settings.deathMode;
  if (persist && !persistDeath(store, dm, toSaveFile(sim, new Date()))) warnSaveFailed();
  let rewindDay: number | null = null;
  if (dm === "rewind") {
    const t = store.loadRewind();
    const r = t === null ? null : parseSave(t);
    if (r?.ok) rewindDay = r.sim.env.dayOfYear;
  }
  const opts = offspringOptions(sim);
  const lastSettings = sim.settings;
  showDeath(
    overlay,
    s,
    dm,
    { rewindDay, offspringLiving: opts.living, offspringCohorts: opts.cohorts, noOffspring, species: sim.settings.species },
    {
      onNew: () => newLife(lastSettings, Math.floor(Math.random() * 1e9)),
      onRewind() {
        const t = store.loadRewind();
        const r = t === null ? null : parseSave(t);
        if (r?.ok) {
          void enter(r.sim).then((ok) => ok && autosave());
        } else newLife(lastSettings, Math.floor(Math.random() * 1e9));
      },
      onOffspring() {
        const r = continueAsOffspring(sim!);
        if (!r.ok) return die(true, false);
        if (r.fastForwardDays > 0) say(`Time passes: ${Math.round(r.fastForwardDays)} days`);
        void enter(sim!).then((ok) => ok && autosave());
      },
    },
  );
}

// --- main loop ---
function simulate(s: Simulation, pl: PikeState, frameDt: number): string {
  let blockedText = "";
  touchIn = touch?.read(sim?.player()?.pitch) ?? null;
  if (touchIn && !touchIn.rest) restLatch = false;
  if (pad.connected && !pad.rest && !keys.has("KeyR")) restLatch = false;
  const restHeld = keys.has("KeyR") || !!touchIn?.rest || pad.rest;
  if (restHeld && !restLatch && net) blockedText = "No resting in shared water";
  else if (restHeld && !restLatch) {
    const blockers = restBlockers(s).filter((b) => b !== "dead");
    if (blockers.length === 0) {
      const stop = restFor(s, s.p.rest.bioSecondsPerFrame);
      if (stop.reason === "threat" || stop.reason === "hunger") {
        say(stop.reason === "threat" ? "A large pike is approaching!" : "Hunger wakes you");
        restLatch = true;
        autosave();
      }
      return `Resting… day ${s.env.dayOfYear}`;
    }
    blockedText = `Can't rest: ${blockers.map((b) => BLOCKER_TEXT[b]).join(" / ")}`;
  }
  const scale = TIME_SCALES[debug ? timeScaleIdx : 0]!;
  const { steps, dt } = stepPlan(frameDt, scale);
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) {
    s.setInput(pl.id, mode === "playing" ? playerInput(pl) : { throttle: 0, yawRate: 0, pitchRate: 0, burst: false });
    if (net?.kind === "host") net.host.beforeStep();
    s.step(dt);
  }
  stepMs = stepMs * 0.95 + ((performance.now() - t0) / steps) * 0.05;
  return blockedText;
}


const huntEls = { marks: $("marks"), hint: $("hint") };
function playerName(pikeId: number): string | null {
  return onlinePlayers(net).find((p) => p.pikeId === pikeId)?.name ?? null;
}
function updateOnlineHud(s: Simulation, pl: PikeState, v: PikeScene): void {
  const players = onlinePlayers(net);
  const label = net?.kind === "host" ? `Code ${net.host.code} · ${players.length} player${players.length === 1 ? "" : "s"}` : `Online · ${players.length} players`;
  onlineHud.update(players, s, pl, v, label, game.points);
}

let adaptiveRes: AdaptiveResolution | null = null;
let toldSlow = false;
/** First 3 s of play decide the automatic drop to a lower quality (only when the player never chose one). */
let fpsProbe = { acc: 0, frames: 0, done: false };
let fpsShown = 0;
let stepMs = 0;
function probeQuality(dt: number): void {
  if (fpsProbe.done || !view) return;
  fpsProbe.acc += dt;
  if (fpsProbe.acc < 0) return;
  fpsProbe.frames++;
  if (fpsProbe.acc < 3) return;
  fpsProbe.done = true;
  const fps = fpsProbe.frames / fpsProbe.acc;
  if (slowByChoice(gfx, fps) && !toldSlow) {
    toldSlow = true;
    say(`${gfx.quality === "ultra" ? "Ultra" : "High"} graphics are slow on this machine. Low, in the settings, runs smoother`, 7000);
  }
  const next = autoQuality(gfx, fps);
  if (next.quality === gfx.quality) return;
  rememberAuto(browserStorage(), next.quality, Date.now());
  gfx = next; // not saved as a choice
  void applyGfx().then(() => {
    if (next.quality !== "low" && gfx === next) fpsProbe = { acc: -1, frames: 0, done: false }; // measure again once it settles
  });
}

let last = performance.now();
/** The overlay's main button (keyboard Enter / gamepad A on a menu): resume, continue, respawn or start. */
function overlayDefault(): HTMLButtonElement | null {
  const marked = overlay.querySelector<HTMLButtonElement>("button[data-default]");
  if (marked) return marked;
  const btns = [...overlay.querySelectorAll("button")];
  for (const label of ["Resume", "Continue", "Respawn", "Start a new life"]) {
    const b = btns.find((x) => x.textContent === label && !x.disabled);
    if (b) return b;
  }
  return null;
}
addEventListener("keydown", (e) => {
  if (e.code !== "Enter" || mode === "playing" || overlay.style.display === "none" || padSetupOpen()) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "BUTTON")) return; // native Enter there
  overlayDefault()?.click();
});

let padCentred = true;
/** Gamepad buttons and keyboard/stick steering, once per rendered frame. */
function padAndKeys(frameDt: number): void {
  if (padSetupOpen()) {
    pad = gamepad.read([]); // the setup screen owns the controller while it is open
    return;
  }
  pad = gamepad.read();
  if (pad.minimap) say(minimap.toggle() ? "Minimap on" : "Minimap off");
  if (mode !== "playing") {
    if (mode === "menu") {
      // the stick pages through the animals, one per push
      if (Math.abs(pad.turn) < 0.3) padCentred = true;
      else if (padCentred && Math.abs(pad.turn) > 0.6) {
        padCentred = false;
        startMenu?.step(Math.sign(pad.turn));
      }
    }
    if (pad.pause && mode === "paused") overlayDefault()?.click();
    else if (pad.strike) overlayDefault()?.click();
    return;
  }
  if (pad.pause) return pause();
  if (pad.camera) nextCamera();
  if (pad.strike) burstQueued = true;
  const pl = sim?.player();
  if (!pl || !view || touchIn) return;
  view.rig.orbit += pad.orbit * 1.6 * frameDt;
  steer.keysAndPad(pl, frameDt, {
    kbTurn: (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0),
    kbPitch: (keys.has("KeyF") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0),
    padTurn: pad.turn,
    padPitch: pad.pitch,
    padStandard: pad.standard,
  });
}

function frame(now: number): void {
  const wallDt = (now - last) / 1000;
  const frameDt = Math.min(0.1, wallDt);
  last = now;
  padAndKeys(frameDt);
  if (mode !== shownMode) {
    shownMode = mode;
    document.body.classList.toggle("playing", mode === "playing");
    if (mode === "menu") toggleKeys(false);
  }
  // behind the start screen nothing of the last life is drawn or stepped
  if (sim && view && mode !== "menu") {
    let restText = "";
    const alive = !!sim.player()?.alive;
    if (net?.kind === "guest") {
      // the host simulates; the guest predicts its own pike and smooths the rest
      touchIn = touch?.read(sim?.player()?.pitch) ?? null;
      const me = sim.player();
      net.guest.frame(frameDt, me && mode === "playing" ? playerInput(me) : { throttle: 0, yawRate: 0, pitchRate: 0, burst: false });
      net.guest.reportScore(game.points, frameDt);
    } else if (alive && (mode === "playing" || (net && mode === "paused"))) restText = simulate(sim, sim.player()!, frameDt * (net ? 1 : game.timeScale()));
    if (net?.kind === "host") {
      net.host.hostScore = game.points;
      net.host.tick(frameDt);
    }
    const pl = sim.player()!;
    const day = Math.floor(sim.time / sim.p.environment.dayLengthS);
    if (mode === "playing" && day !== lastDay) {
      lastDay = day;
      autosave(true);
    }
    drainEvents(sim, pl);
    rec.frame({ mode, sim, pl, view, frameDt, keys, pad, touchIn, gfx, steer });
    if (mode === "playing" && !pl.alive) die();
    if (firstRender) performance.mark("pike:render0");
    view.render(pl, sim.time, sim.env, frameDt, { yaw: angleDiff(steer.wantYaw, pl.yaw), pitch: steer.wantPitch - pl.pitch });
    if (firstRender) performance.measure("pike:firstRender", "pike:render0");
    firstRender = false;
    if (mode === "playing") probeQuality(Math.min(1, wallDt));
    if (debug && frameDt > 0) fpsShown += (1 / frameDt - fpsShown) * 0.05;
    const ratio = mode === "playing" && fpsProbe.done ? adaptiveRes?.frame(Math.min(1, wallDt)) : null;
    if (ratio) view.setPixelRatio(ratio);
    if (mode === "playing") view.rig.orbit += ((keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0)) * 1.6 * frameDt;
    game.frame(frameDt, sim, pl, view, mode === "playing" && !restText.startsWith("Resting")); // no hunter clock during rest
    const dbgText = debug ? `  ·  ×${TIME_SCALES[timeScaleIdx]}  ·  step ${stepMs.toFixed(2)} ms  ·  ${fpsShown.toFixed(0)} fps  ·  ${view?.drawCalls ?? 0} calls  ·  ${gfx.quality}${shadowsLabel}` : "";
    updateHud(sim, pl, restText, dbgText);
    updateHunting(sim, pl, view, mode === "playing", huntEls, touch, touchOn);
    if (net) updateOnlineHud(sim, pl, view);
    const showing = mode === "playing" || mode === "paused";
    if (showing && minimap.visible) {
      minimap.show();
      minimap.update(frameDt, sim, pl);
    } else minimap.hide();
    (window as unknown as { __pike: unknown }).__pike = { sim, view, player: pl };
  }
  requestAnimationFrame(frame);
}
openMenu();
requestAnimationFrame(frame);
