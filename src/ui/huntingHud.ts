/** Strike rings over reachable prey, the Strike button glow, and the one-line play hint. */
import type { PikeScene } from "../render/scene";
import { lungeTargets, type LungeTarget } from "../sim/lunge";
import { tooFullFor, type PikeState } from "../sim/pike";
import type { Simulation } from "../sim/simulation";
import { nextHint, HINT_TEXT, TOUCH_HINT_TEXT } from "./hints";
import { computeMarks, renderMarks } from "./markers";
import type { TouchControls } from "./touch";

export function updateHunting(s: Simulation, pl: PikeState, v: PikeScene, playing: boolean, els: { marks: HTMLElement; hint: HTMLElement }, touch: TouchControls | null, touchOn: boolean): void {
  if (!playing || !pl.alive) {
    renderMarks(els.marks, []);
    touch?.setStrikeReady(false);
    els.hint.textContent = "";
    return;
  }
  const targets = lungeTargets(s, pl);
  const pp = s.paramsFor(pl);
  const tooFull = (t: LungeTarget): boolean => {
    const grams = t.kind === "prey" ? s.prey.find((f) => f.id === t.id)?.weight : t.kind === "pike" ? s.pikes.find((k) => k.id === t.id)?.weight : undefined;
    return grams !== undefined && tooFullFor(pl, grams, pp);
  };
  const marks = computeMarks(targets, (p) => v.project(p), 5, { tooFull });
  renderMarks(els.marks, marks);
  const strikeReady = marks.some((m) => m.tone === "strike"); // the rings, the hint and the Strike glow agree
  touch?.setStrikeReady(strikeReady);
  const hint = nextHint({
    done: s.playerHintsDone,
    stillTime: pl.stillTime,
    inCover: s.world.coverAt(pl.pos) >= s.p.rest.minCover,
    hasStrikeMark: strikeReady,
  });
  els.hint.textContent = hint ? (touchOn ? TOUCH_HINT_TEXT : HINT_TEXT)[hint] : "";
}
