// Life bot: a whole game life, played by a simple bot, with the game layer the browser runs (hunter clock,
// stage trials, tyrant caller, angler at stage 7, goals). Reports where the game is slow, dry, unfair or stuck.
// Run: npx tsx scripts/life-bot.ts   env: MAP=lake,river,... (or all; see src/sim/waters.ts) CHILL=1|0 SEEDS=1,2 MIN=40 G=1 START=egg|<cm> JSON=1
import { Simulation, type SimEvent } from "../src/sim/simulation";
import { presetSettings } from "../src/sim/settings";
import { defaultParams } from "../src/sim/params";
import { lungeCandidate, lungeRange } from "../src/sim/lunge";
import { angleDiff, clamp, type Vec3 } from "../src/sim/math";
import { placeInWeedBed, startLengthCm } from "../src/sim/nursery";
import { placePlayerNearPrey } from "../src/sim/simulation";
import { stageOf, STAGES } from "../src/game/score";
import { Challenges, type ChallengeEvent } from "../src/game/challenges";
import { AMBUSH_WINDOW_S as GAME_WINDOW, TRIALS } from "../src/game/trials";
import { TyrantCaller } from "../src/game/tyrantCall";
import { DangerClock } from "../src/game/danger";
import type { PikeInput, PikeState } from "../src/sim/pike";
import { WATER_IDS, waterOf, type WaterId } from "../src/sim/waters";

const MIN = Number(process.env.MIN ?? 40);
/** ambush trial: seconds the bot waits hidden before hunting for 15 s */
const AMBUSH_WAIT_S = Number(process.env.AMBUSH_WAIT_S ?? 10);
/** what the bot does when a hunter or an otter comes: "flee" (straight away) or "hide" (weeds within 8 m) */
const HUNT_POLICY = process.env.HUNT_POLICY ?? "flee";
/** the game's ambush window, or a trial value */
const AMBUSH_WINDOW_S = Number(process.env.AMBUSH_WINDOW_S ?? GAME_WINDOW);
const DT = 1 / 60;

function steer(pl: PikeState, to: Vec3, throttle: number, burst = false): PikeInput {
  const dx = to.x - pl.pos.x, dy = to.y - pl.pos.y, dz = to.z - pl.pos.z;
  const yawErr = angleDiff(Math.atan2(dz, dx), pl.yaw);
  const pitchErr = Math.atan2(dy, Math.hypot(dx, dz)) - pl.pitch;
  return { throttle: Math.abs(yawErr) > 0.8 ? Math.min(throttle, 0.3) : throttle, yawRate: clamp(yawErr * 3, -1, 1), pitchRate: clamp(pitchErr * 3, -1, 1), burst };
}
const away = (pl: PikeState, from: { x: number; z: number }, m = 12): Vec3 => {
  const a = Math.atan2(pl.pos.z - from.z, pl.pos.x - from.x);
  return { x: pl.pos.x + Math.cos(a) * m, y: pl.pos.y, z: pl.pos.z + Math.sin(a) * m };
};
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function runLife(seed: number, map: WaterId, chill: boolean, growthMul: number, start: string) {
  const startEgg = start === "egg";
  const settings = { ...presetSettings("gentle", "permadeath", defaultParams), map, chill, big: true, growthMul, startEgg, ...(startEgg ? {} : { startCm: Number(start) }) };
  const sim = new Simulation({ seed, settings });
  sim.arcade = true;
  const pl = sim.addPlayer(startLengthCm(settings, sim.p));
  if (!(startEgg && placeInWeedBed(sim.world, pl))) placePlayerNearPrey(sim, 7, pl);

  const goals = new Challenges({ chill });
  const danger = new DangerClock(mulberry(seed));
  const tyrants = new TyrantCaller();
  let stageIndex = stageOf(pl.lengthCm).index;
  let playT = 0, hiddenT = -99, lastCatch = 0, goalSince = 0, burstCd = 0;
  let targetId = -1, targetSince = 0;
  const banned = new Map<number, number>();
  const out = {
    seed, map, chill, growthMul, start,
    stageAt: {} as Record<string, number>,
    catches: 0, kinds: {} as Record<string, number>, strikes: 0, misses: 0,
    threats: {} as Record<string, number>, outcomes: {} as Record<string, number>,
    bites: 0, scares: 0, death: null as null | { t: number; cause: string; cm: number },
    goals: [] as { t: number; id: string; took: number }[],
    longestGoal: { id: "", s: 0 }, longestDry: 0, dryAtCm: 0,
    trialT: {} as Record<string, number>,
    tyrant: [] as string[], endCm: 0, playMin: 0,
    threatBusyS: 0,
    /** swimming hard and getting nowhere: against a bank, a wall or a stone */
    stuckS: 0,
    /** why strikes failed */
    missWhy: {} as Record<string, number>,
    /** closest body-to-body distance (m) each hunter got */
    huntClosest: [] as number[],
    /** strikes and catches while the ambush trial runs: from hiding (stillness in cover just before) or in the open */
    ambush: { hiddenStrikes: 0, hiddenCatches: 0, openStrikes: 0, openCatches: 0, hiddenS: 0 } as Record<string, number>,
  };
  const goal = (done: ReturnType<Challenges["push"]>) => {
    if (!done) return;
    const took = playT - goalSince;
    out.goals.push({ t: Math.round(playT), id: done.id, took: Math.round(took) });
    if (done.trial) out.trialT[done.id] = Math.round(took);
    goalSince = playT;
  };
  const push = (e: ChallengeEvent) => goal(goals.push(e));
  let trialStart = 0;
  let huntMin = Infinity;
  // ambush trial, like a player: get into the weeds and sit still for AMBUSH_WAIT_S (striking at anything in
  // reach), then dart out and hunt for 15 s, then hide again
  let ambushPhase: "hide" | "hunt" = "hide", ambushPhaseT = 0;
  const ambushHide = (hidden: boolean): boolean => {
    ambushPhaseT += hidden || ambushPhase === "hunt" ? DT : 0;
    if (ambushPhase === "hide" && ambushPhaseT >= AMBUSH_WAIT_S) [ambushPhase, ambushPhaseT] = ["hunt", 0];
    else if (ambushPhase === "hunt" && ambushPhaseT >= 15) [ambushPhase, ambushPhaseT] = ["hide", 0];
    return ambushPhase === "hide";
  };
  const wall0 = Date.now();
  let wallMark = wall0;
  for (let i = 0; i < MIN * 3600 && pl.alive; i++) {
    playT += DT;
    if (process.env.PROGRESS && i % 3600 === 0) {
      const now = Date.now();
      process.stderr.write(`[${map} ${chill ? "chill" : "chall"} s${seed}] t=${Math.round(playT)}s ${pl.lengthCm.toFixed(1)}cm at ${pl.pos.x.toFixed(0)},${pl.pos.z.toFixed(0)} ${(-pl.pos.y).toFixed(1)}m catches=${out.catches} stuck=${out.stuckS.toFixed(0)}s goal=${goals.current.id} prey=${sim.prey.length} pikes=${sim.pikes.length} insects=${sim.extras.insects.length} lastMin=${((now - wallMark) / 1000).toFixed(1)}s wall=${Math.round((now - wall0) / 1000)}s\n`);
      wallMark = now;
    }
    // --- the game layer (GameSession.frame, authority side)
    tyrants.tick(sim);
    const busy = sim.hunter !== null || sim.tyrant !== null || sim.extras.heron !== null || sim.extras.otter !== null;
    if (busy) out.threatBusyS += DT;
    if (sim.hunter && sim.hunter.targetId === pl.id) {
      const hk = sim.pikes.find((k) => k.id === sim.hunter!.id);
      if (hk) huntMin = Math.min(huntMin, dist(hk.pos, pl.pos) - (hk.lengthCm + pl.lengthCm) / 200);
    }
    if (danger.tick(DT, busy, pl.lengthCm)) sim.startHunter(pl.id);
    if (pl.stillTime >= 1 && sim.world.coverAt(pl.pos) >= 0.35) {
      hiddenT = playT;
      if (goals.current.id === "trial-ambush") out.ambush.hiddenS! += DT;
    }
    const st = stageOf(pl.lengthCm);
    if (st.index > stageIndex) {
      stageIndex = st.index;
      out.stageAt[STAGES[st.index]!.name] = Math.round(playT);
      const t = TRIALS[st.index];
      if (t) { goals.startTrial(t); goalSince = playT; trialStart = playT; }
      if (st.index === 5) danger.hunterWithin(10);
      if (st.index === 7) sim.extras.summonAngler(20);
    }
    const before = goals.current.id;
    goals.fit(pl.lengthCm);
    if (goals.current.id !== before) goalSince = playT;
    const onGoal = playT - goalSince;
    if (onGoal > out.longestGoal.s) out.longestGoal = { id: goals.current.id, s: Math.round(onGoal) };
    if (playT - lastCatch > out.longestDry) { out.longestDry = Math.round(playT - lastCatch); out.dryAtCm = +pl.lengthCm.toFixed(1); }

    // --- the bot player
    burstCd -= DT;
    const L = pl.lengthCm / 100;
    let input: PikeInput = { throttle: 0, yawRate: 0, pitchRate: 0, burst: false };
    const a = sim.extras.angler, hr = sim.extras.heron, ot = sim.extras.otter, hu = sim.hunter, ty = sim.tyrant;
    const hunterK = hu && hu.targetId === pl.id ? sim.pikes.find((k) => k.id === hu.id) : undefined;
    const tyK = ty && !ty.outcome && ty.targetId === pl.id ? sim.pikes.find((k) => k.id === ty.id) : undefined;
    if (a && a.hookedId === pl.id) {
      input = steer(pl, away(pl, a.boat), 1, burstCd <= 0);
      if (burstCd <= 0) burstCd = 0.15;
    } else if (tyK) {
      // bite it: face it, burst in reach
      const reach = dist(pl.pos, tyK.pos) - (tyK.lengthCm / 100) * 0.3 <= lungeRange(pl, sim.p);
      input = steer(pl, tyK.pos, ty!.phase === "charge" ? 0.6 : 1, reach && burstCd <= 0);
      if (input.burst) burstCd = 0.6;
    } else if (hr && !hr.struck && hr.targetId === pl.id) {
      input = steer(pl, { ...away(pl, { x: hr.aimX, z: hr.aimZ }, 8), y: pl.pos.y - 1 }, 1, burstCd <= 0 && hr.t > 0.5);
      if (input.burst) burstCd = 1.2;
    } else if (hunterK || (ot && !ot.outcome && ot.targetId === pl.id)) {
      const from = hunterK ? hunterK.pos : ot!.pos;
      // "hide": into weeds within 8 m and sit still there; else (and for "flee") swim straight away
      const c = HUNT_POLICY === "hide" ? (sim.world.coverAt(pl.pos) >= 0.4 ? pl.pos : nearestCover(sim, pl.pos, 8)) : null;
      if (c === pl.pos) input = { throttle: 0, yawRate: 0, pitchRate: 0, burst: false };
      else if (c) input = steer(pl, c, 1, burstCd <= 0 && dist(pl.pos, from) < 4);
      else input = steer(pl, away(pl, from), 1, burstCd <= 0 && dist(pl.pos, from) < 4);
      if (input.burst) burstCd = 1.2;
      if (c === pl.pos) { sim.setInput(pl.id, input); sim.step(DT); for (const e of sim.events as SimEvent[]) onEvent(e); sim.events.length = 0; continue; }
    } else if (goals.current.id === "trial-ambush" && ambushHide(sim.world.coverAt(pl.pos) >= 0.35 && pl.stillTime >= 1)) {
      // hide phase: into the weeds, then still (the burst check below strikes at anything in reach)
      if (sim.world.coverAt(pl.pos) < 0.35) {
        const c = nearestCover(sim, pl.pos);
        input = c ? steer(pl, c, 0.6) : input;
      }
    } else {
      const maxLen = sim.p.pike.maxPreyLengthFracOfBL * pl.lengthCm;
      const t = playT;
      let best: Vec3 | null = null, bd = Infinity, bestId = -1;
      for (const f of sim.prey) {
        if (!f.alive || f.lengthCm > maxLen || (banned.get(f.id) ?? 0) > t) continue;
        const d = dist(f.pos, pl.pos);
        if (d < bd) { bd = d; best = f.pos; bestId = f.id; }
      }
      for (const b of sim.extras.insects) {
        if (b.aloft || (banned.get(b.id) ?? 0) > t) continue;
        const d = dist(b.pos, pl.pos);
        if (d < bd) { bd = d; best = b.pos; bestId = b.id; }
      }
      if (bestId !== targetId) { targetId = bestId; targetSince = t; }
      else if (bestId >= 0 && t - targetSince > 6 && t - lastCatch > 6) { banned.set(bestId, t + 25); targetSince = t; }
      if (best) input = steer(pl, best, clamp(bd / (6 * L), 0.15, 1));
    }
    if (!input.burst && burstCd <= 0 && lungeCandidate(sim, pl)) { input.burst = true; burstCd = 0.3; }
    sim.setInput(pl.id, input);
    const from = { x: pl.pos.x, z: pl.pos.z };
    sim.step(DT);
    if (input.throttle > 0.5 && Math.hypot(pl.pos.x - from.x, pl.pos.z - from.z) < 0.1 * L * DT) out.stuckS += DT;
    for (const e of sim.events as SimEvent[]) onEvent(e);
    sim.events.length = 0;
  }
  function onEvent(e: SimEvent) {
    const me = pl.id;
    const th = (k: string) => (out.threats[k] = (out.threats[k] ?? 0) + 1);
    const oc = (k: string) => (out.outcomes[k] = (out.outcomes[k] ?? 0) + 1);
    switch (e.type) {
      case "strike":
        if (e.pikeId !== me) return;
        out.strikes++;
        if (goals.current.id === "trial-ambush") out.ambush[playT - hiddenT <= AMBUSH_WINDOW_S ? "hiddenStrikes" : "openStrikes"]++;
        return;
      case "capture":
        if (e.pikeId !== me) return;
        out.catches++; out.kinds[e.kind] = (out.kinds[e.kind] ?? 0) + 1; lastCatch = playT;
        if (goals.current.id === "trial-ambush") out.ambush[playT - hiddenT <= AMBUSH_WINDOW_S ? "hiddenCatches" : "openCatches"]++;
        push({ type: "catch", kind: e.kind, lengthCm: e.lengthCm, t: playT, airborne: sim.airborne.has(me), ambush: playT - hiddenT <= AMBUSH_WINDOW_S });
        return;
      case "miss": case "strike-empty":
        if (e.pikeId !== me || (e.type === "miss" && e.reason === "full")) return;
        out.misses++;
        out.missWhy[e.type === "miss" ? e.reason : "empty"] = (out.missWhy[e.type === "miss" ? e.reason : "empty"] ?? 0) + 1;
        if (goals.current.id === "trial-ambush") out.ambush[e.type === "miss" ? "miss-" + e.reason : "empty"] = (out.ambush[e.type === "miss" ? "miss-" + e.reason : "empty"] ?? 0) + 1;
        push({ type: "miss" }); return;
      case "bitten": if (e.pikeId === me) out.bites++; return;
      case "scared": if (e.pikeId === me) { out.scares++; oc("scared-" + e.cause); } return;
      case "death": if (e.pikeId === me) out.death = { t: Math.round(playT), cause: e.cause, cm: +pl.lengthCm.toFixed(1) }; return;
      case "hunter-start": if (e.targetId === me) th("hunter"); return;
      case "hunter-end": if (e.targetId === me) { out.huntClosest.push(+huntMin.toFixed(1)); huntMin = Infinity; oc("hunter-" + e.outcome); if (e.outcome === "escaped" || e.outcome === "timeout") push({ type: "hunter-survived" }); } return;
      case "heron-warn": if (e.pikeId === me) th("heron"); return;
      case "heron-stab": if (e.pikeId === me) oc(e.hit ? "heron-hit" : "heron-miss"); return;
      case "heron-dodged": if (e.pikeId === me) push({ type: "heron-dodged" }); return;
      case "otter-start": if (e.pikeId === me) th("otter"); return;
      case "otter-lost": if (e.pikeId === me) push({ type: "otter-lost" }); return;
      case "otter-end": if (e.pikeId === me) oc("otter-" + e.outcome); return;
      case "hooked": if (e.pikeId === me) th("hooked"); return;
      case "unhooked": if (e.pikeId === me) { oc("unhooked"); push({ type: "hook-thrown" }); } return;
      case "released": if (e.pikeId === me) oc("released"); return;
      case "angler-arrive": th("angler"); return;
      case "leap": if (e.pikeId === me) push({ type: "leap" }); return;
      case "tyrant-start": if (e.targetId === me) { th("tyrant"); out.tyrant.push(`start@${Math.round(playT)}`); } return;
      case "tyrant-hit": out.tyrant.push(`hit${e.hp}@${Math.round(playT)}`); return;
      case "tyrant-end": if (e.targetId === me) { out.tyrant.push(`${e.outcome}@${Math.round(playT)}`); if (e.outcome === "beaten") push({ type: "tyrant-beaten" }); } return;
      default: return;
    }
  }
  out.endCm = +pl.lengthCm.toFixed(1);
  out.playMin = +(playT / 60).toFixed(1);
  out.threatBusyS = Math.round(out.threatBusyS);
  out.stuckS = Math.round(out.stuckS);
  (out as Record<string, unknown>).currentGoal = goals.current.id;
  (out as Record<string, unknown>).trialStuckS = goals.current.trial ? Math.round(playT - trialStart) : 0;
  return out;
}

function nearestCover(sim: Simulation, p: Vec3, maxM = 80): Vec3 | null {
  for (let r = 0.5; r <= maxM; r += 1)
    for (let k = 0; k < 24; k++) {
      const q = { x: p.x + Math.cos((k / 24) * Math.PI * 2) * r, y: p.y, z: p.z + Math.sin((k / 24) * Math.PI * 2) * r };
      if (sim.world.inWater(q.x, q.z) && sim.world.coverAt(q) >= 0.5) return q;
    }
  return null;
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

if (process.argv[1]?.endsWith("life-bot.ts")) {
  const maps = process.env.MAP === "all" ? WATER_IDS : (process.env.MAP ?? "lake,river").split(",").map(waterOf);
  const chills = process.env.CHILL ? [process.env.CHILL === "1"] : [true, false];
  for (const map of maps)
    for (const chill of chills)
      for (const seed of (process.env.SEEDS ?? "1").split(",").map(Number)) {
        const t0 = Date.now();
        const r = runLife(seed, map, chill, Number(process.env.G ?? 1), process.env.START ?? "egg");
        console.log(JSON.stringify({ ...r, wallS: Math.round((Date.now() - t0) / 1000) }));
      }
}
