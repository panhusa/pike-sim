# Pike

You are a northern pike, or one of 14 other animals, in one of nine lakes and rivers. Hatch in the weeds, hunt, grow from a
1.2 cm larva into a legend, and get away when a bigger pike comes after you. Play alone or share a water with up to 5 friends.

**Play:** https://panhusa.github.io/pike-sim/ (desktop or phone, nothing to install)

Everything you see is procedural: the waters, plants, light and every fish (anatomy, scales, patterns)
are generated in code. There are no image or model files.

## How to play
- **Chill** (default): nothing can kill you, just swim and hunt. Hunters and other threats still come after you;
  if one gets you, you are **chased off** (stopped dead, combo lost) instead of hurt.
  **Challenge**: bites cost hearts, and hunters, herons, otters, anglers and starving can end your life.
- A minimap (N) shows food, bigger and smaller pike, players and the angler. **H** (or the ? button) lists every control.
- Pick the **water** when you start, from its depth chart (see [the waters](#the-waters)). Each has its own shape, clarity,
  current, cover and fish.
- **Play as any of 15 animals**: pike, perch, roach, rudd, bream, tench, ruffe, zander, asp, burbot, eel, wels
  catfish, two crayfish and the mitten crab. The start screen shows each one alive, with its size, stats and diet;
  `←`/`→` (or a gamepad stick) page through them, `Enter` starts.
- **On foot:** crayfish and the crab walk the bed and catch the fry that pick at it. A crayfish that strikes with no
  green ring flicks its tail and shoots off backwards, its way out when something hunts it; the crab goes sideways.
  The ones that live in the water hide by day and feed at night, raise their claws when cornered and flee every big fish.
- Each water has **three save slots**. The start screen lists your saved lives (continue or delete);
  pick a slot for a new life and it asks before replacing a saved one.
- **Start as** a larva (default) or a later stage: young pike (22 cm), Jack (30 cm), Hunter (40 cm),
  Predator (55 cm) or almost a Lake tyrant (74 cm).
- **The larva:** you hatch at 1.2 cm as an egg cluster bursts open in the weeds, and you can steer at once.
  You carry a yolk sac until 2.5 cm. Until 22 cm every catch grows you straight away, and schools of baby fish your
  size stay close by, so the first stages fly past (about 3 to 5 minutes to 22 cm at Normal).
- Grow through Larva, Fry, Fingerling, Juvenile, Fry-hunter, Jack, Hunter, Predator, Lake tyrant and Legend.
  A Legend (100 cm) grows ever more slowly, with no ceiling: a giant keeps growing past 140 cm (the record pike is about 140 cm), just slower and slower.
- Pick the **growth** speed: Normal, Fast (x3) or Very fast (x8). When hosting, your choices apply to everyone.
- Fish near you get a ring. **Green** = in reach, strike now. **Amber** = edible, get closer. **Grey** = too big.
- Quick catches build a combo (up to x5). Goals at the top pay bonuses; growing unlocks new stages.
- **Trials:** reaching a new stage (Fry to Lake tyrant) starts that stage's trial, worth a big bonus:
  3 catches inside 10 s, an ambush (hide still in the weeds, then catch a fish within 8 s), a perch, an insect snapped in mid-air, surviving a hunting pike,
  5 catches in a row without a miss, throwing the angler's hook, and the tyrant.
- **The Old Tyrant:** when you grow into a Lake tyrant (75 cm), the pike that rules the water comes for you.
  It is a quarter longer than you, circles and charges every few seconds. Bite it 3 times (a separate strike each
  time) to drive it off; dodge its charges. It swims away after 2 minutes if you can't, and comes back a minute later.
- At every size, now and then a pike big enough to eat you hunts you. It is a bit faster than you, so a straight
  escape works only sometimes: dodge with bursts and turns, or better, get into the weeds and keep still. It then
  searches the weed edge and gives up if it cannot spot you.
  A bite costs one of your three hearts; hearts come back over time.
- **Herons** (4 to 60 cm, in water under 1.2 m deep): a shadow passes overhead, then the beak stabs where you were a
  moment ago. Keep moving. **Otters** (10 to 70 cm) come in from the shore and chase you: hide still in the weeds or
  outswim them. Only one threat comes at a time.
- **Frogs** sit on the surface in the shallows and dive when you come close; from 14 cm you can swallow one
  from below. Schools of **bream** (20 to 45 cm, open water) and
  lone **tench** (15 to 40 cm, weedy shallows) are big meals for a grown pike.
- Insects fall onto the surface: strike them from just below for a snack. Mayflies dance above the water.
- Swim up fast and Strike near the surface to **leap** out of the water: you get a look at the shore,
  the forest and the sky, and can snap mayflies in mid-air.
- Now and then an angler comes, in a boat or on foot along the bank of the smaller waters, and casts a lure. It looks like a
  fish, but a strike gets you **hooked**: mash Strike and swim away from the angler to throw the hook. If you get landed, the angler lets
  you go only if you have hearts to spare.

**Desktop:** mouse steer · `A`/`D` (or arrows) turn · `S`/`F` dive/rise · `W` swim · `Shift`+`W` stalk · `Space`/click strike · `R` rest (still, in cover) ·
`C` camera · wheel zoom · `Q`/`E` orbit · `V` reset view · `M` sound · `Esc` menu. "Invert mouse" (start screen or menu) makes pushing the mouse forward dive;
"Mouse sensitivity" sets how far the pike turns per mouse movement. A strike aims at the fish for a split second, then shoots straight.

**No mouse:** the keyboard alone works (`A`/`D` turn, `S`/`F` dive/rise, `W` swim, `Space` strike, `Enter` on a menu),
and so does a gamepad (PlayStation names, Xbox in brackets): left stick steer, R2 (RT) swim, L2 (LT) stalk,
✕ or R1 (A / RB) strike, ○ (B) rest, △ (Y) camera, right stick orbit, Options pause, Share minimap,
✕ on a menu to resume/continue/start. **Controller setup** (start screen or menu) re-binds any action, for
any controller.

**Phone:** put your left thumb down anywhere in the lower left and the joystick comes to it. Up swims straight on (further is
faster), to the side turns, back turns round · Strike · Rest · Cam · Pause. Tilt steering can be chosen on the start screen.

**Recording:** `F9` starts recording (or open the game with `?rec=1`): the 3D view as a `.webm` video and a `.json`
log of inputs, the pike's movement, camera, frame rate and catches/strikes. `F9` again saves both to Downloads.
Nothing is uploaded.

## The waters
| Water | What to expect |
|---|---|
| **Reed lake** | Still water, reed beds all round, weed on the shelf and a deep middle |
| **Gravel pit** | Clear and deep, steep terraces, two islands, hardly any weed: they see you coming |
| **Forest tarn** | Small and brown as tea, under floating moss banks and sunken trees: nobody sees far |
| **Drowned valley** | A reservoir over old farmland: dead trees, field walls, a flooded farmhouse, the old river bed |
| **Oxbow** | A river bend left behind: shallow, warm, full of lilies and weed; tench and rudd |
| **River** | Deep slow pools and wide fast riffles; the current carries you downstream and fish hold against it |
| **Stony stream** | Narrow, clear and fast: rest in the slack water behind the boulders |
| **Great river** | Wide and deep, sandbars and stone groynes: lie where fast water meets the quiet bays |
| **Old canal** | Straight, walled and murky, lilies along the sides, a hundred years of junk on the bottom |

## Multiplayer
One player picks a water, clicks **Host** and reads out the 5-letter code; friends enter it and click **Join**.
Browsers connect directly (WebRTC); the public [PeerJS](https://peerjs.com) broker only introduces them,
and no game data goes through any server. The host's browser runs the water, so keep that tab open.
Strict corporate or some mobile networks can block direct connections.

## Graphics
Everything you see is procedural: fish bodies, scales, plants, lakebed, sky and sounds are generated in code, with no
downloaded models or textures.

- **Style:** Realistic (murky sunlit water where everything fades into the same light, caustics, sunbeams, sun shadows, a
  refracted sky seen from below, golden dawn and dusk) or Stylised (flat depth bands, toon lighting, outlined fish and logs, a
  more saturated palette). Pick it on the start screen or in the pause menu; it applies at once.
- **Quality:** Ultra, High or Low. High adds the post chain (4x MSAA, bloom, colour grade), a sun shadow map, beams marched
  through the water, denser plants and more particles. Ultra sharpens the shadows and beams, adds contact shade and the
  densest bottom grass. Low draws straight to the screen at pixel ratio 1. Computers start on Ultra and touch devices on Low.
  If 3 s of play average under 40 fps and you never picked a quality, the game steps down one level and measures again.
  Resolution also drops step by step on devices that stay slow.
- **Start-up:** "Filling the reed lake…" (or whichever water it is) builds the scene and compiles its shaders before play starts, so the first
  seconds of a life do not stutter. Plants and other repeated objects too far away to see through the water are
  not drawn. In a leap the same holds from the air: anything the water hides on the way up, and anything behind
  the camera, is left out (on Low, far reeds are thinned too).
- **Debug HUD:** add `?debug=1` to the URL to see fps, draw calls and the current quality next to the clock
  (press `T` to fast-forward time, `B` to switch the lakebed shadows off and on and compare fps on your GPU).

## Development
TypeScript + Three.js + Vite. The simulation (`src/sim`) is headless and separate from rendering
(`src/render`); tunable numbers live in `src/data/params.json`; multiplayer is in `src/net`.

```
npm install
npm run dev      # play locally
npm test         # vitest (the calibration tests take a few minutes)
npm run test:fast # vitest without calibration (what the deploy workflow runs first)
npm run build
```

**Bot playtests:** `npx tsx scripts/life-bot.ts` plays whole lives (egg to Legend) with the game layer the browser
runs (hunter clock, trials, tyrant, angler, goals) and prints one JSON line per life; `python3 scripts/life-summary.py
<files>` makes the table. Options by env: `MAP=lake,canal` (or `all`; the ids are in `src/sim/waters.ts`), `CHILL=1|0`, `SEEDS=1,2`, `MIN=40`, `START=egg|<cm>`,
`HUNT_POLICY=flee|hide`, `PROGRESS=1` (a line per game minute on stderr). About 8x real time per run on one core.

Biology runs on a calendar clock (1 game day = 600 s) while swimming is real-time; calibration tests pin
growth to published pike ranges. The game layer gives the player arcade tuning (`params.arcade`);
rivals and the calibration keep the realistic model.

## License
MIT, see [LICENSE](LICENSE). All art (models, textures, sounds) is procedural and covered by the same licence.
The menu typeface is [Anybody](https://github.com/Etcetera-Type-Co/Anybody) under the SIL Open Font License
([src/ui/fonts/OFL.txt](src/ui/fonts/OFL.txt)).
