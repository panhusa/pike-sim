/**
 * Game only: what the invasive signal crayfish does to the lake.
 * - It eats pike eggs and yolk-sac larvae: fresh cohorts lose extra fry each day, scaled by how many
 *   signal crayfish live in the lake (full stock costs about 60% of a clutch over the egg window).
 * - It carries crayfish plague: noble crayfish near one die off, and the noble stock the lake holds
 *   shrinks while signal crayfish are common.
 * - A human pike still an egg or larva gets pinched by signal crayfish that find it on the bottom, and a
 *   human noble crayfish catches the plague from touching one.
 */
import { newCrawl } from "./crawlerLife";
import { dist, norm, sub } from "./math";
import type { PikeState } from "./pike";
import type { Simulation } from "./simulation";
import { EURO_STOCK } from "./euroSpecies";

/** Days after spawning that a cohort is still eggs / yolk-sac larvae in the weeds. */
export const EGG_WINDOW_DAYS = 12;
/** Extra daily fry mortality at full signal crayfish stock (rate; 12 days x 0.08 leaves about 38%). */
export const SIGNAL_EGG_PREDATION_PER_DAY = 0.08;
/** A noble crayfish within this distance (m) of a signal crayfish can catch the plague. */
export const PLAGUE_RANGE_M = 6;
/** Daily plague death rate per nearby signal crayfish. */
export const PLAGUE_RATE_PER_DAY = 0.6;
/** A human pike shorter than this (cm) is small enough for a signal crayfish to eat. */
export const EGG_RAID_MAX_CM = 3;
/** How far (m) a signal crayfish notices an egg-stage player, and its pinch reach. */
const RAID_RANGE_M = 3;
const PINCH_REACH_M = 0.35;
const PINCH_COOLDOWN_S = 5;
/** Seconds of contact with a signal crayfish before a noble crayfish player loses a heart. */
export const PLAGUE_CONTACT_S = 3;
const CONTACT_RANGE_M = 0.8;

/** Live signal crayfish relative to their carrying capacity (0 when none, about 1 at full stock). */
export function signalDensity(sim: Simulation): number {
  const roachCap = sim.capacity.get("roach") ?? 0;
  const cap = Math.max(1, Math.round(roachCap * (EURO_STOCK.signalCrayfish ?? 0.1)));
  let n = 0;
  for (const f of sim.prey) if (f.alive && f.kind === "signalCrayfish") n++;
  return Math.min(2, n / cap);
}

/** Share of its usual stock the lake keeps of noble crayfish while signal crayfish spread plague. */
export const nobleStockFactor = (density: number): number => Math.max(0.3, 1 - 0.7 * Math.min(1, density));

/** Daily, before cohorts grow: signal crayfish eat eggs, and the plague kills noble crayfish near them. */
export function crayfishDay(sim: Simulation): void {
  const density = signalDensity(sim);
  if (density <= 0) return;
  const day = sim.dayIndex();
  const keep = Math.exp(-SIGNAL_EGG_PREDATION_PER_DAY * density);
  for (const c of sim.cohorts) {
    if (day - c.bornDay >= EGG_WINDOW_DAYS || c.count < 1) continue;
    const eaten = c.count * (1 - keep);
    c.count -= eaten;
    if (c.lineage && eaten >= 1) sim.events.push({ type: "eggs-eaten", cohortId: c.id, count: Math.round(eaten), t: sim.time });
  }
  const signals = sim.prey.filter((f) => f.alive && f.kind === "signalCrayfish");
  for (const f of sim.prey) {
    if (!f.alive || f.kind !== "nobleCrayfish") continue;
    let near = 0;
    for (const s of signals) if (dist(s.pos, f.pos) < PLAGUE_RANGE_M) near++;
    if (near > 0 && sim.rng.next() < 1 - Math.exp(-PLAGUE_RATE_PER_DAY * near)) f.alive = false;
  }
}

/**
 * Every tick (arcade): signal crayfish go for an egg-stage human pike on the bottom nearby, and a human
 * noble crayfish touching a signal crayfish builds up plague exposure. Exposure is transient (not saved).
 */
export function stepCrayfish(sim: Simulation, pikes: readonly PikeState[], dt: number, exposure: Map<number, number>): void {
  const species = sim.settings.species ?? "pike";
  const humans = pikes.filter((pk) => pk.alive && sim.isHuman(pk));
  if (humans.length === 0) return;
  const eggs = species === "pike" ? humans.filter((pk) => pk.lengthCm < EGG_RAID_MAX_CM) : [];
  const nobles = species === "nobleCrayfish" ? humans : [];
  if (eggs.length === 0 && nobles.length === 0) return;
  const touching = new Set<number>();
  for (const f of sim.prey) {
    if (!f.alive || f.kind !== "signalCrayfish") continue;
    f.strikeCd = Math.max(0, (f.strikeCd ?? 0) - dt);
    for (const pk of eggs) {
      const d = dist(pk.pos, f.pos);
      if (d > RAID_RANGE_M || pk.pos.y - sim.world.bottomY(pk.pos.x, pk.pos.z) > 1) continue;
      // crawl toward it along the bottom, at a hurry (crawlerLife)
      const c = (f.crawl ??= newCrawl());
      c.goal = { x: pk.pos.x, z: pk.pos.z };
      c.den = false;
      c.chase = 0.3;
      if (d < PINCH_REACH_M && f.strikeCd === 0) {
        f.strikeCd = PINCH_COOLDOWN_S;
        c.mode = "strike";
        c.t = 0.6;
        sim.hurtPlayer(pk, "predator", f.id);
      }
      break;
    }
    for (const pk of nobles) if (dist(pk.pos, f.pos) < CONTACT_RANGE_M) touching.add(pk.id);
  }
  for (const pk of nobles) {
    if (!touching.has(pk.id)) continue;
    const t = (exposure.get(pk.id) ?? 0) + dt;
    if (t >= PLAGUE_CONTACT_S) {
      exposure.set(pk.id, 0);
      sim.hurtPlayer(pk, "plague", -1);
    } else exposure.set(pk.id, t);
  }
}
