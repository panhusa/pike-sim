import { isFish, type ChallengeDef } from "./challenges";

const trial = (id: string, text: string, bonus: number, target: number, step: ChallengeDef["step"]): ChallengeDef => ({
  id: `trial-${id}`,
  text: `Trial: ${text}`,
  bonus,
  target,
  trial: true,
  step,
});

/**
 * Ambush trial: a catch within this long (play s) after the pike last sat still in cover counts. Long enough
 * to dart out of the weeds at a fish passing nearby: a 5 cm fingerling reaches only 0.45 m, and small fish
 * seldom swim that close to a hidden pike. life-bot (hide 10 s, hunt 15 s; 3 seeds x lake/river, 5 min):
 * 2.5 s -> 4 of 6 done, 8 s -> 6 of 6, about 1.5 min.
 */
export const AMBUSH_WINDOW_S = 8;

/** One trial per growth stage (key = stage index), started when the pike reaches that stage. */
export const TRIALS: Record<number, ChallengeDef> = {
  1: trial("triple", "3 catches inside 10 s", 1000, 1, (e, st) => {
    if (e.type !== "catch" || !isFish(e)) return 0;
    st.times = [...st.times.filter((t) => e.t - t <= 10), e.t];
    return st.times.length >= 3 ? 1 : 0;
  }),
  2: trial("ambush", `hide still in the weeds, then catch a fish within ${AMBUSH_WINDOW_S} s`, 1500, 1, (e) => (e.type === "catch" && isFish(e) && e.ambush ? 1 : 0)),
  3: trial("perch", "catch a perch", 2000, 1, (e) => (e.type === "catch" && e.kind === "perch" ? 1 : 0)),
  4: trial("air", "snap an insect in mid-air", 2500, 1, (e) => (e.type === "catch" && e.kind === "insect" && e.airborne ? 1 : 0)),
  5: trial("hunted", "survive a hunting pike", 3000, 1, (e) => (e.type === "hunter-survived" ? 1 : 0)),
  6: trial("clean", "5 catches in a row without a miss", 3500, 5, (e) => (e.type === "miss" ? -Infinity : e.type === "catch" && isFish(e) ? 1 : 0)),
  7: trial("hook", "throw the angler's hook", 4000, 1, (e) => (e.type === "hook-thrown" ? 1 : 0)),
  8: trial("tyrant", "drive off the Old Tyrant (bite it 3 times)", 10000, 1, (e) => (e.type === "tyrant-beaten" ? 1 : 0)),
};
