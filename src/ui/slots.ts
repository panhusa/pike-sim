import { stageOf, STAGES } from "../game/score";
import { readSave } from "../sim/save";
import { Simulation, type SimState } from "../sim/simulation";
import { WATER_IDS, waterOf, type WaterId } from "../sim/waters";
import { createSaveStore, LEGACY_KEY, LEGACY_REWIND_KEY, type SaveStore } from "./storage";

export const SLOTS_PER_MAP = 3;
export type SlotNo = 1 | 2 | 3;

export const slotKey = (map: WaterId, n: SlotNo): string => `pike.save.v2.${map}.${n}`;

export interface SlotSummary {
  map: WaterId;
  n: SlotNo;
  empty: boolean;
  /** the slot holds text that does not parse: shown as empty, may be overwritten */
  corrupt?: boolean;
  /** the raw text of a corrupt slot (offered as a download) */
  text?: string;
  stage?: string;
  lengthCm?: number;
  ageDays?: number;
  savedAt?: string;
  /** what was saved; `lifeOf` brings it back */
  state?: SimState;
}
export type FilledSlot = SlotSummary & { state: SimState };
export const isFilled = (x: SlotSummary): x is FilledSlot => !x.empty && x.state !== undefined;

/** The life in a filled slot, ready to continue. Throws when the save contradicts itself. */
export const lifeOf = (x: SlotSummary): Simulation => Simulation.fromState(x.state!);

/** The per-life store (load/save/rewind/clear) bound to one slot's keys. */
export function slotStore(storage: Storage | null, map: WaterId, n: SlotNo): SaveStore {
  const k = slotKey(map, n);
  return createSaveStore(storage, k, `${k}.rewind`);
}

function read(storage: Storage | null, k: string): string | null {
  try {
    return storage?.getItem(k) ?? null;
  } catch {
    return null;
  }
}

function slotNos(): SlotNo[] {
  return Array.from({ length: SLOTS_PER_MAP }, (_, i) => (i + 1) as SlotNo);
}

/** Three entries for every water. */
export function listSlots(storage: Storage | null): SlotSummary[] {
  const out: SlotSummary[] = [];
  for (const map of WATER_IDS)
    for (const n of slotNos()) {
      const text = read(storage, slotKey(map, n));
      if (text === null) {
        out.push({ map, n, empty: true });
        continue;
      }
      const r = readSave(text);
      const pk = r.ok ? r.state.pikes.find((p) => p.id === r.state.playerId) : undefined;
      if (!r.ok || !pk) {
        out.push({ map, n, empty: true, corrupt: true, text });
        continue;
      }
      out.push({ map, n, empty: false, stage: STAGES[stageOf(pk.lengthCm).index]!.name, lengthCm: pk.lengthCm, ageDays: pk.ageDays, savedAt: r.savedAt, state: r.state });
    }
  return out;
}

function mapOf(text: string): WaterId {
  try {
    return waterOf((JSON.parse(text) as { state?: { settings?: { map?: unknown } } }).state?.settings?.map);
  } catch {
    return "lake";
  }
}

/** One-time move of the single v1 save into slot 1 of its water; a no-op once any v2 slot exists. */
export function migrateV1(storage: Storage | null): void {
  if (!storage) return;
  const text = read(storage, LEGACY_KEY);
  if (text === null) return;
  for (const map of WATER_IDS) for (const n of slotNos()) if (read(storage, slotKey(map, n)) !== null) return;
  try {
    const k = slotKey(mapOf(text), 1);
    storage.setItem(k, text);
    const rw = storage.getItem(LEGACY_REWIND_KEY);
    if (rw !== null) storage.setItem(`${k}.rewind`, rw);
    storage.removeItem(LEGACY_KEY);
    storage.removeItem(LEGACY_REWIND_KEY);
  } catch {
    /* storage full or blocked: keep the v1 save where it is */
  }
}
