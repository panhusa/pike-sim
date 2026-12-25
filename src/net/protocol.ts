/**
 * Multiplayer wire protocol (host-authoritative). Guests send inputs; the host runs the only simulation
 * and streams snapshots: pike as small objects, prey packed into an ArrayBuffer (21 bytes each).
 * Everything received is validated: a malformed or hostile message is dropped, never trusted.
 */
import { CRAWL_MODES, type CrawlState } from "../sim/crawlerLife";
import type { Angler, Frog, Heron, Insect, InsectKind, LureState, Otter } from "../sim/extras";
import type { PreyKind } from "../sim/params";
import type { SimEvent } from "../sim/simulation";

/** Bump when the wire format changes, or what a guest must know to build the same water (5: seven more waters; 4: what crayfish and crabs are doing and where they face; 3: eel, ruffe, zander, burbot, asp, wels, crayfish and crab prey kinds; 2: bream/tench prey kinds, tyrant/heron/otter events and extras). */
export const PROTOCOL_VERSION = 5;
export const MAX_PLAYERS = 6;
export const SNAPSHOT_HZ = 15;
export const INPUT_HZ = 20;
export const ROOM_PREFIX = "pike-sim-room-";
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function makeRoomCode(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 5; i++) s += ROOM_ALPHABET[Math.floor(rand() * ROOM_ALPHABET.length)];
  return s;
}

export function normaliseRoomCode(raw: string): string | null {
  const c = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 5 && [...c].every((ch) => ROOM_ALPHABET.includes(ch)) ? c : null;
}

export function cleanName(raw: unknown): string {
  const s = typeof raw === "string" ? raw.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 16) : "";
  return s || "Pike";
}

// ---- guest -> host ----
export interface HelloMsg {
  t: "hello";
  v: number;
  name: string;
}
export interface InputMsg {
  t: "in";
  throttle: number;
  yawRate: number;
  pitchRate: number;
  /** increments once per strike press; the host turns each increment into one burst */
  burstSeq: number;
}
export interface ScoreMsg {
  t: "score";
  points: number;
}
export interface RespawnMsg {
  t: "respawn";
}
export type GuestMsg = HelloMsg | InputMsg | ScoreMsg | RespawnMsg;

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

export function parseGuestMsg(raw: unknown): GuestMsg | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case "hello":
      return { t: "hello", v: num(m.v, 0, 1e6) ?? 0, name: cleanName(m.name) };
    case "in": {
      const throttle = num(m.throttle, 0, 1), yawRate = num(m.yawRate, -1, 1), pitchRate = num(m.pitchRate, -1, 1), burstSeq = num(m.burstSeq, 0, 1e9);
      return throttle === null || yawRate === null || pitchRate === null || burstSeq === null ? null : { t: "in", throttle, yawRate, pitchRate, burstSeq: Math.floor(burstSeq) };
    }
    case "score": {
      const points = num(m.points, 0, 1e9);
      return points === null ? null : { t: "score", points: Math.floor(points) };
    }
    case "respawn":
      return { t: "respawn" };
    default:
      return null;
  }
}

// ---- host -> guest ----
export interface PikeSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
  len: number;
  weight: number;
  alive: boolean;
  health: number;
  energy: number;
  stomach: number;
  age: number;
  burst: number;
  sex: "male" | "female";
  /** a human player's pike (for tint and name tags) */
  human: boolean;
}
export interface PlayerInfo {
  pikeId: number;
  name: string;
  score: number;
}
export interface WelcomeMsg {
  t: "welcome";
  v: number;
  seed: number;
  startDay: number;
  pikeId: number;
  settings: unknown;
}
/** Insects and the fisherman, compact: [id, kind, x, y, z, aloft]; angler as plain numbers. */
export type InsectSnap = [number, number, number, number, number, number];
export interface AnglerSnap {
  bx: number;
  bz: number;
  yaw: number;
  phase: number;
  lure: [number, number, number, number, number, number, number, number]; // id, state, x, y, z, vx, vz, t
  hooked: number; // pike id or -1
  escape: number;
  hookedT: number;
}
/** Frogs: [id, x, y, z, vx, vz, dived]. */
export type FrogSnap = [number, number, number, number, number, number, number];
/** Heron: [id, targetId, t, x, z, aimX, aimZ, struck, hit]. */
export type HeronSnap = [number, number, number, number, number, number, number, number, number];
/** Otter: [id, targetId, x, y, z, yaw, leaving]. */
export type OtterSnap = [number, number, number, number, number, number, number];
export interface ExtrasSnap {
  insects: InsectSnap[];
  frogs?: FrogSnap[];
  angler: AnglerSnap | null;
  /** optional: older hosts send neither */
  heron?: HeronSnap | null;
  otter?: OtterSnap | null;
}
export interface SnapMsg {
  t: "snap";
  time: number;
  pikes: PikeSnap[];
  prey: ArrayBuffer;
  players: PlayerInfo[];
  extras?: ExtrasSnap;
}

const INSECT_KINDS: InsectKind[] = ["fly", "beetle", "mayfly"];
const LURE_STATES: LureState[] = ["cast", "sink", "retrieve", "hooked", "gone"];
const PHASES: Angler["phase"][] = ["arrive", "fish", "leave"];
const r2 = (v: number): number => Math.round(v * 100) / 100;

export function packExtras(insects: readonly Insect[], a: Angler | null, frogs: readonly Frog[] = [], heron: Heron | null = null, otter: Otter | null = null): ExtrasSnap {
  return {
    heron: heron && [heron.id, heron.targetId, r2(heron.t), r2(heron.x), r2(heron.z), r2(heron.aimX), r2(heron.aimZ), heron.struck ? 1 : 0, heron.hit ? 1 : 0],
    otter: otter && [otter.id, otter.targetId, r2(otter.pos.x), r2(otter.pos.y), r2(otter.pos.z), r2(otter.yaw), otter.outcome ? 1 : 0],
    frogs: frogs.slice(0, 16).map((f) => [f.id, r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), r2(f.vel.x), r2(f.vel.z), f.diveT > 0 ? 1 : 0]),
    insects: insects.slice(0, 64).map((f) => [f.id, INSECT_KINDS.indexOf(f.kind), r2(f.pos.x), r2(f.pos.y), r2(f.pos.z), f.aloft ? 1 : 0]),
    angler: a && {
      bx: r2(a.boat.x),
      bz: r2(a.boat.z),
      yaw: r2(a.boatYaw),
      phase: PHASES.indexOf(a.phase),
      lure: [a.lure.id, LURE_STATES.indexOf(a.lure.state), r2(a.lure.pos.x), r2(a.lure.pos.y), r2(a.lure.pos.z), r2(a.lure.vel.x), r2(a.lure.vel.z), r2(a.lure.t)],
      hooked: a.hookedId ?? -1,
      escape: r2(a.escape),
      hookedT: r2(a.hookedT),
    },
  };
}

/** Validate and rebuild extras state for the guest mirror. */
export function unpackExtras(raw: unknown): { insects: Insect[]; frogs: Frog[]; angler: Angler | null; heron: Heron | null; otter: Otter | null } | null {
  if (!isObj(raw) || !Array.isArray(raw.insects)) return null;
  const n = (v: unknown, lo = -1e4, hi = 1e4) => num(v, lo, hi) ?? 0;
  const insects: Insect[] = raw.insects
    .slice(0, 64)
    .filter((f): f is unknown[] => Array.isArray(f) && f.length === 6)
    .map((f) => {
      const kind = INSECT_KINDS[n(f[1], 0, 99)] ?? "fly";
      return { id: n(f[0], 0, 1e9), kind, pos: { x: n(f[2]), y: n(f[3], -1, 2), z: n(f[4]) }, vel: { x: 0, y: 0, z: 0 }, life: 10, grams: 1, aloft: f[5] === 1 };
    });
  const frogs: Frog[] = (Array.isArray(raw.frogs) ? raw.frogs : [])
    .slice(0, 16)
    .filter((f): f is unknown[] => Array.isArray(f) && f.length === 7)
    .map((f) => ({
      id: n(f[0], 0, 1e9),
      pos: { x: n(f[1]), y: n(f[2], -2, 2), z: n(f[3]) },
      vel: { x: n(f[4], -5, 5), y: 0, z: n(f[5], -5, 5) },
      kickT: 1,
      alive: true,
      diveT: f[6] === 1 ? 1 : 0,
    }));
  let angler: Angler | null = null;
  const a = raw.angler;
  if (isObj(a) && Array.isArray(a.lure) && a.lure.length === 8) {
    const L = a.lure as unknown[];
    const hooked = n(a.hooked, -1, 1e9);
    angler = {
      boat: { x: n(a.bx), y: 0, z: n(a.bz) },
      boatYaw: n(a.yaw, -100, 100),
      goal: { x: 0, y: 0, z: 0 },
      phase: PHASES[n(a.phase, 0, 2)] ?? "fish",
      left: 0,
      lure: { id: n(L[0], 0, 1e9), state: LURE_STATES[n(L[1], 0, 4)] ?? "gone", pos: { x: n(L[2]), y: n(L[3], -100, 5), z: n(L[4]) }, vel: { x: n(L[5], -20, 20), y: 0, z: n(L[6], -20, 20) }, t: n(L[7], 0, 1e5), depth: 1 },
      hookedId: hooked < 0 ? null : hooked,
      escape: n(a.escape, 0, 1),
      hookedT: n(a.hookedT, 0, 1e5),
    };
  }
  let heron: Heron | null = null;
  if (Array.isArray(raw.heron) && raw.heron.length === 9) {
    const h = raw.heron as unknown[];
    heron = { id: n(h[0], 0, 1e9), targetId: n(h[1], 0, 1e9), t: n(h[2], 0, 100), x: n(h[3]), z: n(h[4]), aimX: n(h[5]), aimZ: n(h[6]), struck: h[7] === 1, hit: h[8] === 1 };
  }
  let otter: Otter | null = null;
  if (Array.isArray(raw.otter) && raw.otter.length === 7) {
    const o = raw.otter as unknown[];
    const pos = { x: n(o[2]), y: n(o[3], -100, 5), z: n(o[4]) };
    otter = { id: n(o[0], 0, 1e9), targetId: n(o[1], 0, 1e9), pos, yaw: n(o[5], -100, 100), t: 0, lastSeen: { ...pos }, lostS: 0, home: { ...pos }, outcome: o[6] === 1 ? "timeout" : null };
  }
  return { insects, frogs, angler, heron, otter };
}
export interface EventsMsg {
  t: "ev";
  events: SimEvent[];
}
export interface YouMsg {
  t: "you";
  pikeId: number;
}
export interface FullMsg {
  t: "full";
  /** why the host turned us away; absent from hosts before protocol 2 */
  reason?: "players" | "version";
}
export type HostMsg = WelcomeMsg | SnapMsg | EventsMsg | YouMsg | FullMsg;

// ---- prey packing: id u32, kind u8, alive + crawl mode u8, len u16 (mm), pos 3 x i16 (cm), vel 3 x i16 (mm/s), facing i8 = 21 bytes ----
export const PREY_KINDS: PreyKind[] = ["roach", "perch", "rudd", "bream", "tench", "eel", "ruffe", "zander", "burbot", "asp", "wels", "nobleCrayfish", "signalCrayfish", "mittenCrab"];
const PREY_BYTES = 21;

export interface PreyLite {
  id: number;
  kind: PreyKind;
  alive: boolean;
  lengthCm: number;
  pos: { x: number; y: number; z: number };
  vel: { x: number; y: number; z: number };
  /** crayfish and crabs only */
  crawl?: Pick<CrawlState, "mode" | "facing">;
}

const i16 = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v)));

export function packPrey(prey: readonly PreyLite[]): ArrayBuffer {
  const live = prey.filter((f) => f.alive);
  const buf = new ArrayBuffer(live.length * PREY_BYTES);
  const dv = new DataView(buf);
  live.forEach((f, i) => {
    const o = i * PREY_BYTES;
    dv.setUint32(o, f.id, true);
    dv.setUint8(o + 4, Math.max(0, PREY_KINDS.indexOf(f.kind)));
    // alive in bit 0; what a crayfish or crab is doing above it (1 + its place in CRAWL_MODES), its facing in the last byte
    dv.setUint8(o + 5, 1 | (f.crawl ? (CRAWL_MODES.indexOf(f.crawl.mode) + 1) << 1 : 0));
    dv.setUint16(o + 6, Math.max(0, Math.min(65535, Math.round(f.lengthCm * 10))), true);
    dv.setInt16(o + 8, i16(f.pos.x * 100), true);
    dv.setInt16(o + 10, i16(f.pos.y * 100), true);
    dv.setInt16(o + 12, i16(f.pos.z * 100), true);
    dv.setInt16(o + 14, i16(f.vel.x * 1000), true);
    dv.setInt16(o + 16, i16(f.vel.y * 1000), true);
    dv.setInt16(o + 18, i16(f.vel.z * 1000), true);
    dv.setInt8(o + 20, f.crawl ? Math.round((Math.atan2(Math.sin(f.crawl.facing), Math.cos(f.crawl.facing)) / Math.PI) * 127) : 0);
  });
  return buf;
}

export function unpackPrey(buf: ArrayBuffer): PreyLite[] {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength % PREY_BYTES !== 0 || buf.byteLength > 4000 * PREY_BYTES) return [];
  const dv = new DataView(buf);
  const out: PreyLite[] = [];
  for (let o = 0; o < buf.byteLength; o += PREY_BYTES) {
    const mode = CRAWL_MODES[(dv.getUint8(o + 5) >> 1) - 1];
    out.push({
      id: dv.getUint32(o, true),
      kind: PREY_KINDS[dv.getUint8(o + 4)] ?? "roach",
      alive: (dv.getUint8(o + 5) & 1) === 1,
      lengthCm: dv.getUint16(o + 6, true) / 10,
      pos: { x: dv.getInt16(o + 8, true) / 100, y: dv.getInt16(o + 10, true) / 100, z: dv.getInt16(o + 12, true) / 100 },
      vel: { x: dv.getInt16(o + 14, true) / 1000, y: dv.getInt16(o + 16, true) / 1000, z: dv.getInt16(o + 18, true) / 1000 },
      ...(mode ? { crawl: { mode, facing: (dv.getInt8(o + 20) / 127) * Math.PI } } : {}),
    });
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

function parsePikeSnap(v: unknown): PikeSnap | null {
  if (!isObj(v)) return null;
  const f = (k: string, lo = -1e6, hi = 1e6) => num(v[k], lo, hi);
  const vals = [f("id", 0, 1e9), f("x"), f("y"), f("z"), f("yaw"), f("pitch"), f("speed"), f("len", 0, 6000), f("weight", 0, 1e9), f("health", 0, 1), f("energy", 0, 1e3), f("stomach", 0, 1e9), f("age", 0, 1e6), f("burst", 0, 100)];
  if (vals.some((x) => x === null)) return null;
  const [id, x, y, z, yaw, pitch, speed, len, weight, health, energy, stomach, age, burst] = vals as number[];
  return { id: id!, x: x!, y: y!, z: z!, yaw: yaw!, pitch: pitch!, speed: speed!, len: len!, weight: weight!, alive: v.alive === true, health: health!, energy: energy!, stomach: stomach!, age: age!, burst: burst!, sex: v.sex === "male" ? "male" : "female", human: v.human === true };
}

const EVENT_TYPES = new Set(["strike", "capture", "miss", "strike-empty", "death", "bitten", "scared", "hunter-start", "hunter-end", "tyrant-start", "tyrant-hit", "tyrant-end", "milestone", "hooked", "unhooked", "released", "angler-arrive", "angler-leave", "heron-warn", "heron-stab", "heron-dodged", "otter-start", "otter-lost", "otter-end"]);

export function parseHostMsg(raw: unknown): HostMsg | null {
  if (!isObj(raw)) return null;
  switch (raw.t) {
    case "welcome": {
      const seed = num(raw.seed, 0, 2 ** 32), startDay = num(raw.startDay, 0, 1e5), pikeId = num(raw.pikeId, 0, 1e9), v = num(raw.v, 0, 1e6);
      return seed === null || startDay === null || pikeId === null || v === null ? null : { t: "welcome", v, seed, startDay, pikeId, settings: raw.settings };
    }
    case "snap": {
      const time = num(raw.time, 0, 1e12);
      if (time === null || !Array.isArray(raw.pikes) || !Array.isArray(raw.players) || raw.pikes.length > 200) return null;
      const pikes = raw.pikes.map(parsePikeSnap).filter((p): p is PikeSnap => p !== null);
      const players = raw.players
        .slice(0, MAX_PLAYERS)
        .filter(isObj)
        .map((p) => ({ pikeId: num(p.pikeId, 0, 1e9) ?? -1, name: cleanName(p.name), score: Math.floor(num(p.score, 0, 1e9) ?? 0) }));
      const prey = raw.prey instanceof ArrayBuffer ? raw.prey : ArrayBuffer.isView(raw.prey) ? (raw.prey.buffer.slice(raw.prey.byteOffset, raw.prey.byteOffset + raw.prey.byteLength) as ArrayBuffer) : new ArrayBuffer(0);
      return { t: "snap", time, pikes, prey, players, extras: (raw.extras as ExtrasSnap | undefined) ?? undefined };
    }
    case "ev":
      return Array.isArray(raw.events) ? { t: "ev", events: raw.events.filter((e) => isObj(e) && EVENT_TYPES.has(e.type as string)).slice(0, 100) as SimEvent[] } : null;
    case "you": {
      const pikeId = num(raw.pikeId, 0, 1e9);
      return pikeId === null ? null : { t: "you", pikeId };
    }
    case "full":
      return raw.reason === "players" || raw.reason === "version" ? { t: "full", reason: raw.reason } : { t: "full" };
    default:
      return null;
  }
}
