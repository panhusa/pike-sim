#!/usr/bin/env python3
"""Summarise life-bot JSON lines: one row per run, then the stage timeline and the slowest goals.
Usage: python3 scripts/life-summary.py results/*.json"""
import json
import sys

runs = []
for path in sys.argv[1:]:
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line.startswith("{"):
                runs.append(json.loads(line))

STAGES = ["Fry", "Fingerling", "Jack", "Hammerhandle", "Young pike", "Pike", "Big pike", "Lake tyrant", "Legend"]
print(f"{'run':<22}{'min':>5}{'cm':>7}{'catch':>6}{'hit%':>5}{'bites':>6}{'scare':>6}{'dry s':>6}{'busy%':>6}{'stuck':>6}  death / tyrant")
for r in runs:
    name = f"{r['map']} {'chill' if r['chill'] else 'chall'} s{r['seed']}"
    hit = round(100 * r["catches"] / r["strikes"]) if r["strikes"] else 0
    busy = round(100 * r["threatBusyS"] / max(1, r["playMin"] * 60))
    d = r["death"]
    death = f"died {d['cause']} @{d['t']}s {d['cm']}cm" if d else "alive"
    print(f"{name:<22}{r['playMin']:>5}{r['endCm']:>7}{r['catches']:>6}{hit:>5}{r['bites']:>6}{r['scares']:>6}{r['longestDry']:>6}{busy:>6}{r.get('stuckS', 0):>6}  {death}  {' '.join(r['tyrant'])}")

print("\nstage reached at (play s):")
names = [s for s in STAGES if any(s in r["stageAt"] for r in runs)] or sorted({k for r in runs for k in r["stageAt"]})
for r in runs:
    name = f"{r['map']} {'chill' if r['chill'] else 'chall'} s{r['seed']}"
    print(f"  {name:<22}" + " ".join(f"{k}:{r['stageAt'][k]}" for k in r["stageAt"]))

print("\nthreats / outcomes:")
for r in runs:
    name = f"{r['map']} {'chill' if r['chill'] else 'chall'} s{r['seed']}"
    print(f"  {name:<22}{json.dumps(r['threats'])}  {json.dumps(r['outcomes'])}")

print("\ngoals (longest time on one goal, trial times, goal stuck at the end):")
for r in runs:
    name = f"{r['map']} {'chill' if r['chill'] else 'chall'} s{r['seed']}"
    print(f"  {name:<22}done {len(r['goals'])}  longest {r['longestGoal']}  trials {r['trialT']}  now {r.get('currentGoal')} ({r.get('trialStuckS', 0)} s)")
