/** The waters there are to live in: what each is called, how clear and warm it is, and who lives there. */
import type { Params, PreyKind } from "./params";

export const WATER_IDS = ["lake", "pit", "tarn", "valley", "oxbow", "river", "stream", "bigriver", "canal"] as const;
export type WaterId = (typeof WATER_IDS)[number];

export interface WaterKind {
  name: string;
  /** one line for the start screen */
  blurb: string;
  /** what differs from params.json's `environment` */
  climate?: Partial<Params["environment"]>;
  /** fish for the space there is, against the lake (1) */
  density?: number;
  /** stock by species against the lake's (1); 0: it does not live here */
  stock?: Partial<Record<PreyKind, number>>;
  /** rival pike against the number asked for (1) */
  rivals?: number;
  /** the angler stands on the bank: no boat fits or nobody keeps one here */
  bank?: true;
}

export const WATERS: Record<WaterId, WaterKind> = {
  lake: { name: "Reed lake", blurb: "Still water, reed beds all round, weed on the shelf and a deep middle." },
  pit: {
    name: "Gravel pit",
    blurb: "Clear and deep, with steep terraces, two islands and hardly any weed. They see you coming.",
    climate: { visibilityClearM: 15, visibilityTurbidM: 9, meanTempC: 10 },
    bank: true,
    stock: { roach: 0.9, perch: 1.3, rudd: 0.5, bream: 0.6, tench: 0.5, zander: 0.6, asp: 0, burbot: 0.5, wels: 0.5, signalCrayfish: 1.3, mittenCrab: 0 },
  },
  tarn: {
    name: "Forest tarn",
    blurb: "Small and brown as tea, under floating moss banks and sunken trees. Nobody sees far here.",
    climate: { visibilityClearM: 4, visibilityTurbidM: 2.8, meanTempC: 9 },
    density: 1.5,
    rivals: 0.5,
    bank: true,
    stock: { roach: 0.7, perch: 1.6, rudd: 0.7, bream: 0, tench: 1, eel: 1.2, ruffe: 0, zander: 0, burbot: 0, asp: 0, wels: 0, nobleCrayfish: 0, signalCrayfish: 0, mittenCrab: 0 },
  },
  valley: {
    name: "Drowned valley",
    blurb: "A reservoir over old farmland: dead trees, field walls, a flooded farmhouse and the old river bed.",
    climate: { visibilityClearM: 7, visibilityTurbidM: 3.5 },
    stock: { rudd: 0.6, bream: 1.6, tench: 0.6, ruffe: 1.5, zander: 2, asp: 0.6, wels: 1.4 },
  },
  oxbow: {
    name: "Oxbow",
    blurb: "A river bend left behind: shallow, warm, full of lilies and weed. Tench and rudd country.",
    climate: { visibilityClearM: 6, visibilityTurbidM: 3, meanTempC: 12.5 },
    density: 1.4,
    rivals: 0.65,
    bank: true,
    stock: { roach: 0.8, perch: 0.8, rudd: 2, tench: 3, ruffe: 0.4, zander: 0.3, burbot: 0, asp: 0, wels: 0.5, mittenCrab: 0.5 },
  },
  river: { name: "River", blurb: "A winding river of deep pools and quick riffles." },
  stream: {
    name: "Stony stream",
    blurb: "Narrow, clear and fast. Rest in the slack water behind the boulders and let the current bring them.",
    climate: { visibilityClearM: 12, visibilityTurbidM: 8, meanTempC: 9 },
    density: 3,
    rivals: 0.65,
    bank: true,
    stock: { roach: 0.8, perch: 0.8, rudd: 0, bream: 0, tench: 0, ruffe: 0.4, zander: 0, burbot: 2, asp: 0.5, wels: 0, nobleCrayfish: 2.5, mittenCrab: 0.3 },
  },
  bigriver: {
    name: "Great river",
    blurb: "Wide and deep, with sandbars and stone groynes. Lie where the fast water meets the quiet bays.",
    climate: { visibilityClearM: 5.5, visibilityTurbidM: 3 },
    stock: { rudd: 0.3, bream: 1.6, tench: 0, eel: 1.3, ruffe: 1.6, zander: 2, asp: 2.5, wels: 2, nobleCrayfish: 0, mittenCrab: 2.5 },
  },
  canal: {
    name: "Old canal",
    blurb: "Straight, walled and murky, with lilies along the sides and a hundred years of junk on the bottom.",
    climate: { visibilityClearM: 5, visibilityTurbidM: 3 },
    density: 1.8,
    rivals: 0.75,
    bank: true,
    stock: { roach: 1.2, perch: 1.1, rudd: 0.8, bream: 1.4, eel: 1.5, ruffe: 1.2, burbot: 0, asp: 0, wels: 0.5, nobleCrayfish: 0, signalCrayfish: 1.4, mittenCrab: 2.5 },
  },
};

/** The water of a save or a message from the network; anything unknown is the lake. */
export const waterOf = (id: unknown): WaterId => ((WATER_IDS as readonly unknown[]).includes(id) ? (id as WaterId) : "lake");

/** How much of a species lives in a water, against the lake. */
export const stockOf = (id: WaterId, kind: PreyKind): number => WATERS[id].stock?.[kind] ?? 1;

/** The parameters that hold in a water: the shared set, with its climate. The two first waters use the set itself. */
export function waterParams(p: Params, id: WaterId): Params {
  const { climate } = WATERS[id];
  return climate ? { ...p, environment: { ...p.environment, ...climate } } : p;
}
