# Pattern library review: design

Date: 2026-12-29

## Intent

Steve asked for every built-in pattern in the pattern library to be checked
for correct wiring and sensible properties, and for the patterns that are
lacking to be improved in structure, colour, audio response and timing. The
choice of which patterns need work, and what the work is, is delegated.

The reason, as read from the project (Steve has not been asked to confirm
it): the bonus pack and the calm matrix set raised the bar, and the older
shelves should not look broken or second-rate beside them when 1.2.0 ships.

## What exists today

213 bundled patterns: 80 on the Standard shelf and 133 on the Audio Reactive
shelf. Sources are the JSON files in `src/assets/bundled-patterns/` and the
seed modules in `src/state/patterns/` (`bundledPatterns.ts`,
`bundledStringPatterns.ts`, `bundledScenicPatterns.ts`,
`bundledAudioShelf3.ts`, `bundledAudioReleaseA.ts`, `bundledAudioReleaseB.ts`,
`bundledAudioPack.ts`, `bundledSavedAudioPatterns.ts`). Ids come from a
pattern's position in its shelf list.

`bundledPatternIntegrity.test.ts` and `bundledPatternRanges.test.ts` already
hold every wire and setting to the node library and its slider ranges, so
there are no dangling ports or unknown settings to find.

A first survey (scratch scripts in `tmp/patternaudit/`) found:

- Two nodes that feed nothing: Beat Detect in Bass Cathedral Collapse and
  FFT Analyzer in Cellular Percussion Grid.
- Six Graph Health range warnings: Forest Cathedral, Spectral Field Vortex,
  Fractal Voyage, Psydance, Ultraviolet Kaleido Pulse, Moonflower Release.
  In Psydance a 0 to 1 bass level drives Array Angle, whose range is -180 to
  180, so the array turns one degree at most.
- About ten more wires that carry a 0 to 1 signal straight into a wide input
  (Fractal Field centre and constant, hue inputs in degrees, Geometry Field
  frequency). Some may be intended; each needs a look.
- Audio taste drift against what Steve has approved since: 58 audio patterns
  still hold a symmetric Smooth of 0.35 s or more from the withdrawn "settled
  response" baseline; four have a Beat Detect threshold of 0.2 (Cinder Storm,
  Fractal Voyage, Polar Bloom, Ultraviolet Kaleido Pulse); two stack two beat
  responses (Percussion Symphony, Radial Kick Halo).
- Studio Scores: 127 at 90 or more, 53 from 75 to 89, 17 from 60 to 74, 5
  from 53 to 59. The weakest are mostly audio string patterns, plus Kick Drum
  Wavefield, Heartline Tracer, Opal Resonance Basin and Percussion Symphony.
- Eleven patterns built on a Code node (the scenic scenes, the three games,
  DemoReel BPM) score 29 offline only because the rater's Code sandbox needs
  a Worker, which Node does not have. They are not known to be faulty. They
  can be rendered offline the way `bundledScenicPatterns.test.ts` does it
  (`handleRunRequest`).

## Goals

1. Every bundled pattern is wired as intended: no unused nodes, no Graph
   Health warnings, no signal that cannot move the input it drives.
2. Every bundled audio pattern follows the approved audio taste (below).
3. Patterns that look weak are improved. Where the structure is the problem,
   the graph is rebuilt under the same name and idea.
4. Each change is backed by a before and after render and, for audio
   patterns, a frame-change measurement on real music.

## Non-goals

- No pattern is removed, renamed, reordered or added. Ids do not move.
- No change to node definitions, the evaluator, firmware generation or the
  Studio Score. A node bug found on the way is reported, and fixed only if it
  is small and blocks a pattern.
- No change to the shared energy stage's table (`ENERGY_DYNAMICS`); it is
  Steve's by-ear baseline.
- Patterns in Steve's own My Patterns folder and his project copies are not
  touched. Library fixes reach a project copy through "Update from library".
- No bench or compile sweep. Firmware coverage stays with the existing tests.

## Anti-goals

- A pattern that scores higher but strobes, lags the music, or has lost the
  idea its name promises.
- Blanket retunes: one number applied to every pattern without looking at
  what the signal drives.
- Changing a pattern that already looks good just to have touched it.

## Constraints

- Audio taste, from Steve's past verdicts:
  - Dynamics follow loudness: calm passages calm, loud passages energetic.
  - One beat response per pattern, restrained. Never a full-frame Beat Flash
    on top of a node that already snaps on the beat.
  - Beat Detect threshold near 0.4, for strong kicks only.
  - Pulses rise fast (about 0.08 s) and fall calmly. Slow symmetric
    smoothing belongs only on hue, speed and structure.
  - Wired speed is wanted; never fix twitch by unwiring speed.
  - No white sparkle added for energy.
- Most numeric inputs are not normalised. Anything other than a listed
  `speed` or `scale` input needs a Map Range with a sensible floor.
- A rebuilt pattern keeps its name, its place in its list, its input and
  output ports, and its Best displayed on tags unless the rebuild changes
  what it suits. It must still generate firmware.
- Render weight: a rebuild should not cost much more than the graph it
  replaces. Check `renderCost.relative`; flag anything above about 3 Plasmas.
- Preview and firmware parity is the nodes' job; patterns use stock nodes
  only, so no new parity risk is expected.
- Repository rules: run only the touched tests; no local full suite or
  build; scratch work in `tmp/`, kept renders in `artifacts/`.

## Approaches considered

**A. Walk all 213 one at a time.** Open, judge and retune each pattern in
turn. Thorough, but most patterns are already good, the cost is high, and
there is no shared yardstick, so later patterns get judged differently from
early ones.

**B. Sweep, triage, then rebuild in batches (chosen).** First fix what a
script can find across the whole library. Then render every pattern to
contact sheets, sort them by eye into keep, retune and rebuild, and work the
retune and rebuild lists in batches by family, with Steve looking at each
batch before the next starts. Effort goes where the weakness is, the
mechanical fixes land early and safely, and Steve's live check (the only way
to see strobe and lag) happens while a batch is still cheap to change.

**C. Let the Studio Score decide.** Fix whatever scores under 75. Cheapest,
but the score saturates above 90 for anything decent, cannot see strobing or
lag, and would miss a dull pattern that scores well.

Steve handed over the how; B is the author's pick.

## Design

### Phase 1: wiring sweep (all 213)

Turn the survey scripts into the working checklist and clear it:

- Remove or wire each unused node.
- Clear each Graph Health warning with a Map Range sized to the input, or
  by correcting the range when the wire was right and the numbers wrong.
- Judge each raw 0 to 1 wire into a wide input; add a Map Range where the
  signal cannot do its job.
- Add a test beside the existing integrity tests: no bundled pattern has a
  node that reaches no output, and none raises a Graph Health warning. This
  keeps the sweep's result from eroding.

### Phase 2: audio taste sweep (133 audio patterns)

For each audio pattern, classify what every Smooth and every beat source
drives:

- Smooth into brightness, size, or another pulse: fast rise, calm fall.
- Smooth into hue, speed or structure: slow symmetric is right; leave it.
- Beat Detect at 0.2: raise toward 0.4 unless the render shows the pattern
  then goes dead.
- Two beat responses: keep the one that carries the pattern's idea.

The bonus pack and the release builder patterns were built to this taste
already; expect few changes there.

### Phase 3: triage by eye (all 213)

Render every pattern on the displays it is tagged for (16x16 and 32x32
matrix, 60-LED string, ring) across silent, steady and pulse scenarios, plus
real music for audio patterns. Code-node patterns render through
`handleRunRequest`. Sort each pattern into:

- **Keep**: looks good; untouched beyond phases 1 and 2.
- **Retune**: structure is sound; colour, contrast, speed or response
  amounts need work.
- **Rebuild**: the structure cannot deliver the idea.

The triage list, with one line of reason per retune and rebuild, goes to
Steve before phase 4. Expected size from the survey: 25 to 40 patterns, most
of them audio string patterns and the low scorers named above.

### Phase 4: retune and rebuild in batches

Batches by family, in this order: audio string, audio matrix, standard
string, standard matrix. For each pattern:

1. Before sheet.
2. Change the graph. Known good moves: closed palettes with a tinted trough
   so every frame holds contrast; distance or radial fields folded into
   bands under a flowing palette; warped noise contours; a dim underglow
   under sparse content; loudness-led pace with one mood-scaled beat
   response.
3. After sheet, and for audio the frame-change measurement at room level and
   line level: count of frames whose mean change exceeds 0.06, compared with
   the old graph and with approved patterns.
4. Check render weight and that firmware still generates.

Each batch is committed on its own and Steve looks at it in the app before
the next batch starts. His verdict on a batch is final for that batch.

### Finishing

- Regenerate `bundledExceptionalAudio.ts` (`npm run gen:exceptional-audio`).
- Update any test that pins a changed pattern's values
  (`bundledPatternDrive.test.ts`, `bundledAudioRelease.test.ts`,
  `bundledStringPatterns.test.ts`).
- Before and after sheets kept in `artifacts/pattern-review/`; scratch
  removed from `tmp/`.
- A CHANGELOG line.

## Review stops, gates and release

These are the author's calls, settled after a reviewer read the design.

- **Release.** `v1.2.0` is tagged, so this lands in the release after it.
  There is no deadline. Within each family the weakest patterns go first, so
  the work can stop after any batch and still have fixed the worst.
- **Triage list.** It is sent to Steve for information, not for sign-off;
  phase 4 starts without waiting. He can move a pattern between keep, retune
  and rebuild at any time, including at a batch review.
- **Review stops.** Phase 1 is committed without a live check: it changes
  only wires that did nothing or did the wrong thing. Phase 2 is committed as
  its own batch with a live check by Steve before phase 4, because it changes
  the feel of many audio patterns and strobe and lag show only live. Each
  phase 4 batch has the same stop.
- **A rejected pattern.** It is reworked once from Steve's note. If he
  rejects it again, or says so the first time, the old graph is restored.
  Every pattern lives in its own JSON file or its own seed entry, so one
  pattern can be restored without reverting the batch.
- **The measurement gate.** Each audio pattern is compared with its own old
  graph on the same music (the tracks in `artifacts/analyzer-ab/` and the
  guitar recording in `tmp/jekyll/guitar.f32`) at room level and line level.
  A change fails when it has more frames whose mean change exceeds 0.06 than
  the old graph had, unless the old graph was close to still and the rise is
  the point of the change; a rise is then held under the bonus pack's
  figures (fewer than 20 such frames on a driving track). The gate catches
  strobe only. Lag is Steve's live check.

## Decided by Steve

- Weak patterns may be rebuilt under the same name and idea.
- Nothing is removed.
- The fourteen patterns promoted from his own library
  (`bundledSavedAudioPatterns.ts`), including those he approved by ear, are
  treated like the rest: retune and rebuild are allowed, with his live check.
  Two of them, Peacock Mosaic Drift and Prism Fracture, hold the energy stage
  as saved `dyn*` nodes that `energyDynamics.test.ts` pins to the stage's
  table; a rebuild keeps those nodes as they are.

## The author's calls

- Approach B and the phase order.
- The triage thresholds: judged by eye, with the Studio Score as a floor
  only.
- The new guard test in phase 1.
- Batch order and the review stop after each batch.
- Leaving the energy stage table alone.

## Left to the builder

- The per-pattern changes themselves.
- The shape of the render and measurement harness (the Jekyll pack tooling
  in `tmp/jekyll/` is a starting point).
- Whether a raw wire flagged by the survey is a defect or intended.
