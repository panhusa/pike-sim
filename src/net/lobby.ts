/**
 * Opening and joining an online lake: the room codes, the transport, the welcome handshake, and the
 * player's remembered name. The game loop and screens stay in main.ts.
 */
import { defaultParams } from "../sim/params";
import { presetSettings } from "../sim/settings";
import { Simulation } from "../sim/simulation";
import type { MapShape } from "../sim/world";
import type { PikeState } from "../sim/pike";
import { startLengthCm } from "../sim/nursery";
import { NetHost } from "./host";
import { awaitWelcome, NetGuest } from "./guest";
import { cleanName, makeRoomCode, normaliseRoomCode, PROTOCOL_VERSION } from "./protocol";
import { hostRoom, joinRoom } from "./transport";

export type Net = { kind: "host"; host: NetHost } | { kind: "guest"; guest: NetGuest };

const NAME_KEY = "pike.name.v1";
export function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? `Pike${Math.floor(100 + Math.random() * 900)}`;
  } catch {
    return "Pike";
  }
}
/** Clean and remember the name; returns the cleaned name. */
export function saveName(n: string): string {
  const name = cleanName(n);
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* storage blocked */
  }
  return name;
}

export function waitFor(cond: () => boolean, ms: number, msg: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const tick = (): void => {
      if (cond()) return resolve();
      if (performance.now() - t0 > ms) return reject(new Error(msg));
      setTimeout(tick, 100);
    };
    tick();
  });
}

export interface HostOptions {
  map: MapShape;
  chill: boolean;
  growthMul: number;
  start: { startEgg: boolean; startCm?: number };
  /** where the host's pike starts (main.ts: weed bed for a larva, else near food) */
  place: (s: Simulation, pl: PikeState) => void;
}

/** Open a lake under a fresh room code (one retry with another code) and build its shared simulation. */
export async function openLake(name: string, o: HostOptions): Promise<{ host: NetHost; sim: Simulation; code: string }> {
  let code = makeRoomCode();
  let t;
  try {
    t = await hostRoom(code);
  } catch {
    code = makeRoomCode(); // the code may be taken: one retry with a fresh one
    t = await hostRoom(code).catch((e: unknown) => {
      throw new Error(`Could not open a lake (${e instanceof Error ? e.message : "no connection"}). Check your internet connection.`);
    });
  }
  const sim = new Simulation({ seed: Math.floor(Math.random() * 1e9), settings: { ...presetSettings("gentle", "permadeath", defaultParams), map: o.map, chill: o.chill, big: true, growthMul: o.growthMul, ...o.start } });
  const hpl = sim.addPlayer(startLengthCm(sim.settings, sim.p));
  sim.arcade = true;
  o.place(sim, hpl);
  const host = new NetHost(sim, t, code);
  host.hostName = name;
  return { host, sim, code };
}

/** Join a lake by its code: connect, handshake, and wait for the host's first snapshot. */
export async function joinLake(name: string, rawCode: string): Promise<{ guest: NetGuest; code: string }> {
  const code = normaliseRoomCode(rawCode);
  if (!code) throw new Error("A lake code is 5 letters and digits");
  const t = await joinRoom(code).catch((e: unknown) => {
    console.warn("join failed", e);
    throw new Error(e instanceof Error && /code/.test(e.message) ? e.message : "Could not reach that lake. Check the code, and that the host still has the game open.");
  });
  try {
    const w = await awaitWelcome(t, name, PROTOCOL_VERSION);
    const guest = new NetGuest(t, w);
    await waitFor(() => guest.ready, 10000, "The host did not send the lake");
    return { guest, code };
  } catch (e) {
    t.close();
    throw e;
  }
}

export function onlinePlayers(net: Net | null): { pikeId: number; name: string; score: number }[] {
  if (net?.kind === "host") return net.host.players();
  if (net?.kind === "guest") return net.guest.players;
  return [];
}
