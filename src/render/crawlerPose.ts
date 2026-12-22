/**
 * How a crayfish or crab holds itself, from what it is doing (sim/crawlerLife): claws raised or at the mouth, open or
 * shut, the tail curled, the way it faces. Plain numbers, eased from frame to frame; crustacean.ts feeds them to the shader.
 */
import { FLICK_S, type CrawlMode } from "../sim/crawlerLife";
import { angleDiff, clamp } from "../sim/math";

/** Seconds of a strike until the claws snap shut. */
const SNAP_S = 0.22;
const smooth = (x: number): number => x * x * (3 - 2 * x);

/** Tail curl 0..1, `t` seconds into a flight: snaps under the body, then opens again before the next flick. */
function flickCurl(t: number): number {
  const u = (t % FLICK_S) / FLICK_S;
  return u < 0.28 ? smooth(u / 0.28) : 1 - smooth(clamp((u - 0.34) / 0.6, 0, 1));
}

export class CrawlerPoser {
  /** claws up, 0..1 */
  raise = 0;
  /** tail tucked under, 0..1 */
  curl = 0;
  /** claws working at the mouth, 0..1 */
  feed = 0;
  /** claws open, 0..1 */
  grip = 0.2;
  private mode: CrawlMode | null = null;
  private t = 0;

  constructor(public yaw: number) {}

  step(mode: CrawlMode, facing: number, crab: boolean, dt: number): void {
    this.t = mode === this.mode ? this.t + dt : 0;
    this.mode = mode;
    const to = (from: number, target: number, rate: number): number => {
      const v = from + (target - from) * (1 - Math.exp(-rate * dt));
      return Math.abs(v - target) < 0.004 ? target : v;
    };
    this.raise = to(this.raise, mode === "threat" ? 1 : mode === "strike" ? 0.35 : 0, 7);
    this.feed = to(this.feed, mode === "feed" ? 1 : 0, 5);
    if (mode === "strike") this.grip = this.t < SNAP_S ? to(this.grip, 1, 40) : to(this.grip, 0, 45);
    else this.grip = to(this.grip, mode === "threat" ? 0.95 : 0.2, 8);
    this.curl = mode === "flee" && !crab ? flickCurl(this.t) : to(this.curl, 0, 9);
    this.yaw += angleDiff(facing, this.yaw) * (1 - Math.exp(-14 * dt));
  }
}

/** Distance (m) at which something hunting it makes the player's crayfish or crab raise its claws. */
const WARY_M = 2.5;

/** What the player's own animal is doing; `menaceM` is how near something is that would eat it (Infinity: nothing). */
export function playerMode(me: { flick?: boolean; burstTimeLeft: number; speed: number; stillTime: number }, menaceM: number): CrawlMode {
  if (me.burstTimeLeft > 0) return me.flick ? "flee" : "strike";
  if (menaceM < WARY_M) return "threat";
  if (me.stillTime > 3) return "feed";
  return me.speed > 0.004 ? "walk" : "rest";
}

/** A crab the player steers walks side on: its turn (rad) from the way it goes, eased. It faces ahead to strike or stand. */
export function sidewaysTurn(turn: number, mode: CrawlMode, dt: number): number {
  return turn + ((mode === "walk" ? Math.PI / 2 : 0) - turn) * (1 - Math.exp(-(mode === "strike" ? 16 : 6) * dt));
}

/** The start page: what the animal on show does, `t` seconds in. */
export function demoPose(t: number): CrawlMode {
  const u = t % 11;
  return u < 2 ? "rest" : u < 7 ? "feed" : u < 9.5 ? "threat" : "rest";
}
