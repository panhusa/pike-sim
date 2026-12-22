import { describe, expect, it } from "vitest";
import { crustaceanGeometryFor, LIMB } from "../src/render/crustacean";
import { CrawlerPoser, demoPose, playerMode, sidewaysTurn } from "../src/render/crawlerPose";
import { CRAWL_MODES, FLICK_S, type CrawlMode } from "../src/sim/crawlerLife";

/** Holds a mode for `s` seconds at 60 frames a second and returns the pose at the end (and its extremes). */
function hold(mode: CrawlMode, s: number, crab = false, p = new CrawlerPoser(0)) {
  let hiCurl = 0, loCurl = 1, hiGrip = 0, loGrip = 1;
  for (let i = 0; i < s * 60; i++) {
    p.step(mode, 0, crab, 1 / 60);
    if (i < 6) continue;
    hiCurl = Math.max(hiCurl, p.curl); loCurl = Math.min(loCurl, p.curl);
    hiGrip = Math.max(hiGrip, p.grip); loGrip = Math.min(loGrip, p.grip);
  }
  return { p, hiCurl, loCurl, hiGrip, loGrip };
}

describe("crayfish and crab poses", () => {
  it("raises open claws as a threat and lowers them again", () => {
    const { p } = hold("threat", 1);
    expect(p.raise).toBeGreaterThan(0.95);
    expect(p.grip).toBeGreaterThan(0.8);
    hold("walk", 1.5, false, p);
    expect(p.raise).toBeLessThan(0.05);
    expect(p.grip).toBeLessThan(0.3);
  });
  it("curls the tail once per flick while a crayfish flees, and never for a crab", () => {
    const fish = hold("flee", FLICK_S * 3);
    expect(fish.hiCurl).toBeGreaterThan(0.9);
    expect(fish.loCurl).toBeLessThan(0.25);
    expect(hold("flee", 1, true).hiCurl).toBe(0);
    let beats = 0, was = 0;
    const p = new CrawlerPoser(0);
    for (let i = 0; i < FLICK_S * 3 * 240 - 2; i++) {
      p.step("flee", 0, false, 1 / 240);
      if (was < 0.5 && p.curl >= 0.5) beats++;
      was = p.curl;
    }
    expect(beats).toBe(3);
  });
  it("straightens the tail once it has got away", () => {
    const { p } = hold("flee", 0.1);
    expect(hold("rest", 0.6, false, p).p.curl).toBeLessThan(0.03);
  });
  it("snaps its claws shut when it strikes", () => {
    const s = hold("strike", 0.5);
    expect(s.hiGrip).toBeGreaterThan(0.8);
    expect(s.p.grip).toBeLessThan(0.1);
  });
  it("brings the claws to its mouth to feed", () => {
    expect(hold("feed", 1).p.feed).toBeGreaterThan(0.9);
    expect(hold("rest", 1).p.feed).toBe(0);
  });
  it("turns smoothly to a new facing, the short way round", () => {
    const p = new CrawlerPoser(3);
    p.step("walk", -3, false, 1 / 60);
    expect(Math.abs(p.yaw)).toBeGreaterThan(3);
    for (let i = 0; i < 60; i++) p.step("walk", -3, false, 1 / 60);
    expect(Math.cos(p.yaw + 3)).toBeGreaterThan(0.999);
  });
  it("stays finite and in range for every mode, even after a long pause", () => {
    for (const mode of CRAWL_MODES) {
      const p = new CrawlerPoser(1);
      p.step(mode, 1, false, 30);
      for (const v of [p.raise, p.curl, p.feed, p.grip]) {
        expect(v, mode).toBeGreaterThanOrEqual(0);
        expect(v, mode).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("the player's crayfish or crab", () => {
  const me = { flick: false, burstTimeLeft: 0, speed: 0, stillTime: 0 };
  it("curls its tail in a flick, strikes with its claws, threatens a hunter and picks at the bed when idle", () => {
    expect(playerMode({ ...me, flick: true, burstTimeLeft: 1 }, Infinity)).toBe("flee");
    expect(playerMode({ ...me, burstTimeLeft: 1 }, Infinity)).toBe("strike");
    expect(playerMode(me, 1)).toBe("threat");
    expect(playerMode({ ...me, speed: 0.1 }, Infinity)).toBe("walk");
    expect(playerMode({ ...me, stillTime: 6 }, Infinity)).toBe("feed");
    expect(playerMode({ ...me, stillTime: 1 }, Infinity)).toBe("rest");
  });
  it("a crab is turned side on while it walks, and faces ahead to strike or when it stands", () => {
    let t = 0;
    for (let i = 0; i < 60; i++) t = sidewaysTurn(t, "walk", 1 / 60);
    expect(t).toBeCloseTo(Math.PI / 2, 1);
    for (let i = 0; i < 60; i++) t = sidewaysTurn(t, "strike", 1 / 60);
    expect(Math.abs(t)).toBeLessThan(0.1);
  });
  it("shows what it can do on the start page: feeds, and now and then raises its claws", () => {
    const seen = new Set(Array.from({ length: 300 }, (_, i) => demoPose(i / 10)));
    expect(seen).toEqual(new Set(["rest", "feed", "threat"]));
  });
});

describe("the jointed models", () => {
  const kinds = (skin: string): Set<number> => {
    const a = crustaceanGeometryFor(skin, "near").getAttribute("aLimb");
    return new Set(Array.from({ length: a.count }, (_, i) => a.getZ(i)));
  };
  it("a crayfish has a tail that bends, a crab legs that step sideways", () => {
    expect(kinds("nobleCrayfish")).toEqual(new Set([LIMB.body, LIMB.leg, LIMB.claw, LIMB.feeler, LIMB.tail]));
    expect(kinds("mittenCrab")).toEqual(new Set([LIMB.body, LIMB.claw, LIMB.sideLeg]));
  });
  it("the bend starts at the root of the tail, and every claw knows its own shoulder", () => {
    for (const skin of ["nobleCrayfish", "signalCrayfish", "mittenCrab"]) {
      const g = crustaceanGeometryFor(skin, "near");
      const limb = g.getAttribute("aLimb"), hinge = g.getAttribute("aHinge"), pos = g.getAttribute("position");
      for (let i = 0; i < limb.count; i++) {
        if (limb.getZ(i) === LIMB.tail) expect(limb.getY(i)).toBeCloseTo(Math.max(0, -0.045 - pos.getX(i)), 4);
        if (limb.getZ(i) !== LIMB.claw) continue;
        expect(Math.sign(hinge.getZ(i))).toBe(Math.sign(pos.getZ(i)));
        expect(hinge.getX(i)).toBeGreaterThan(0.1);
      }
    }
  });
});
