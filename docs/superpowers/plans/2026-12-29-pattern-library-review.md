# Pattern Library Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every one of the 213 bundled patterns is wired as intended, every audio pattern follows the approved audio taste, and the weak patterns are retuned or rebuilt under the same name.

**Architecture:** Two library-wide sweeps guarded by a new test, then a by-eye triage from contact sheets, then retune and rebuild batches by family. A scratch harness renders sheets and measures frame change on real music; it is not shipped. Steve checks each audio-affecting batch live before the next starts.

**Tech Stack:** TypeScript, Vitest, the repo's `scripts/run-ts.mjs` harness, pattern JSON in `src/assets/bundled-patterns/`, seed modules in `src/state/patterns/`.

**Spec:** `docs/superpowers/specs/2026-12-29-pattern-library-review-design.md`

## Global Constraints

- No pattern is removed, renamed, reordered or added. Ids come from list position and must not move.
- A changed pattern keeps its name, its input and output ports, and its Best displayed on tags unless the rebuild changes what it suits.
- No change to node definitions, the evaluator, firmware generation, the Studio Score, or `ENERGY_DYNAMICS` / `AUDIO_LIGHT_FLOORS` in `src/state/patterns/energyDynamics.ts`.
- Peacock Mosaic Drift and Prism Fracture keep their saved `dyn*` nodes unchanged.
- Audio taste: dynamics follow loudness; one restrained beat response per pattern; Beat Detect threshold near 0.4; pulses rise in about 0.08 s and fall calmly; slow symmetric Smooth only on hue, speed and structure; wired speed stays wired; no white sparkle added for energy.
- Inputs other than a `speed` or `scale` listed in `src/nodes/shared/speedRange.ts` are not normalised: use a Map Range with a sensible floor. Keep its label "Map Range".
- Render weight of a changed pattern: `renderCost.relative` not much above the old graph; flag anything above 3.
- Strobe gate: a changed audio pattern must not have more frames whose mean change exceeds 0.06 than its old graph on the same music, at gain 0.12 and gain 1. Where the old graph was close to still, fewer than 20 such frames on a driving track.
- Run only touched tests: `npx vitest run <files>`. No `npm test`, no local build. `tsc -b` only if types changed.
- Scratch in `tmp/patternreview/` (gitignored); kept sheets in `artifacts/pattern-review/` (gitignored).
- Commits go to `main`, staged by path, with the trailer `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`. Other sessions share this checkout: read the diff and stage only this work's files.
- Edit pattern JSON with the Edit tool or a `python -I` script that dumps `indent=1, ensure_ascii=False` plus a trailing newline. Never a heredoc that contains backslashes.

## Review Focus

1. **A changed pattern loses or renames a port.** A project copy refreshed with "Update from library" would drop its wires. Pinned by the port-signature test in Task 1.
2. **Silence.** An audio pattern with no sound should rest dim but visible, not black and not frozen at full. Pinned by the silent-scenario check in Task 2's harness and applied in Tasks 3 and 5 to 8.
3. **A different display size.** A matrix rebuild tuned at 16x16 should still read at 32x32 and at a non-square 32x8. Pinned by the size sheets in Task 2 and checked per rebuild.
4. **Firmware.** A rebuilt graph must still generate C++. Pinned by the firmware test in Task 1, which covers every bundled pattern, not only the strings and the release sets.
5. **A double energy stage.** A rebuild that saves its own brightness swell and also receives `withEnergyDynamics` at load would dim twice and go black in quiet passages. Pinned by the silent-scenario floor in Task 2 and the node-id rule in Task 5.

---

### Task 1: Guard tests and the wiring sweep

**Files:**
- Create: `src/state/patterns/__tests__/bundledPatternWiring.test.ts`
- Create: `src/state/patterns/__tests__/fixtures/bundledPatternPorts.json`
- Modify: pattern JSON files and seed modules named by the failing test

**Interfaces:**
- Consumes: `BUNDLED_PATTERNS` from `src/state/patterns/bundledPatterns`; `buildGraphDiagnostics(nodes, edges, { target: 'group', groups })` from `src/utils/validateGraph`; `generateCpp` from `src/codegen/cppGenerator` (follow the call in `bundledStringPatterns.test.ts`, "generates firmware for each recipe instantiated as a group on an LED string").
- Produces: `bundledPatternPorts.json`, an object keyed by pattern id holding `{ name, inputs, outputs }` with each port as `id:dataType`. Later tasks must leave it unchanged.

- [ ] **Step 1: Write the fixture.** A one-off `tmp/patternreview/ports.ts` run with `node scripts/run-ts.mjs` writes `bundledPatternPorts.json` from the current, unchanged library. End the script with `process.exit(0)`.

- [ ] **Step 2: Write the failing tests** in `bundledPatternWiring.test.ts`:

```ts
describe('bundled pattern wiring', () => {
  it('has no node that reaches no output', () => {
    // walk edges back from every GroupOutput; collect `${pattern.name}: ${node.id} (${nodeType})`
    expect(unused).toEqual([])
  })
  it('raises no Graph Health warning or error', () => {
    // buildGraphDiagnostics per pattern, groups = pattern.groups ?? {}
    expect(found).toEqual([])
  })
  it('keeps every name and port signature', () => {
    expect(current).toEqual(bundledPatternPorts)
  })
  it('generates firmware for every pattern', () => {
    // instantiate each as a group on its first tagged display; expect no throw and non-empty C++
  })
})
```

- [ ] **Step 3: Run and record the failures.**

Run: `npx vitest run src/state/patterns/__tests__/bundledPatternWiring.test.ts`
Expected: the first test names Beat Detect in Bass Cathedral Collapse and FFT Analyzer in Cellular Percussion Grid; the second names Forest Cathedral, Spectral Field Vortex, Fractal Voyage, Psydance, Ultraviolet Kaleido Pulse and Moonflower Release; the third passes. If the firmware test fails for a pattern, that is a finding: report it to Steve before fixing.

- [ ] **Step 4: Fix each named defect.** For an unused node, read the graph first: wire it if the pattern's idea plainly meant it to drive something, otherwise delete it and its edges. For a range warning, insert a Map Range sized to the input's range, with output numbers chosen so the visible effect matches what the pattern did when it looked right (Psydance: bass 0 to 1 onto an Array Angle swing of about -25 to 25). Where the wire was right and the saved range wrong, correct the range.

- [ ] **Step 5: Judge the raw wires the survey listed** (`tmp/patternaudit/static.json`, field `rawWires`): Smooth into Fractal Field `cRe`, `cIm`, `centerX`, `centerY`; Function into Geometry Field `freqA`; Wave into Shape `rotation`; Sample Hold into Hue Shift; Audio Hue into hue inputs in degrees; Beat Detect `bpm` into Beat Phase `bpm`. Check each source's real output range in its node's `evaluate.ts`. Audio Hue and `bpm` are expected to be already in the target's units; leave those. Add a Map Range only where the signal cannot move the input. `Smooth → BrightnessMod.brightness` (47 patterns) is the energy stage and is correct.

- [ ] **Step 6: Run the touched tests.**

Run: `npx vitest run src/state/patterns/__tests__/bundledPatternWiring.test.ts src/state/patterns/__tests__/bundledPatternIntegrity.test.ts src/state/patterns/__tests__/bundledPatternRanges.test.ts src/state/patterns/__tests__/bundledPatternDrive.test.ts`
Expected: PASS. `bundledPatternDrive.test.ts` pins Spectral Field Vortex and Ultraviolet Kaleido Pulse values; if a fix moved one, update the pinned number and say so in the commit.

- [ ] **Step 7: Commit and push.** Message: `fix(patterns): clear unused nodes and range warnings across the bundled library`.

---

### Task 2: Review harness and the "before" record

**Files:**
- Create (scratch, not committed): `tmp/patternreview/lib.ts`, `tmp/patternreview/sheets.ts`, `tmp/patternreview/measure.ts`
- Output: `artifacts/pattern-review/before/<pattern name>.png`, `artifacts/pattern-review/before.json`

**Interfaces:**
- Consumes: `captureWindows(pattern, W, H, {}, true, scenario, runs)` and `ratePattern` from `src/state/patterns/patternRating`; `handleRunRequest` from `src/state/codeSandbox.worker` and `transpileSections` from `src/state/codeSandboxRuntime` for Code-node patterns (as in `bundledScenicPatterns.test.ts`); `FastLedAudioAnalyzer` plus `evaluateGraph` as wired in `energyStageLoudness.test.ts`; the PNG encoder in `scripts/assets/display-sheets.ts`; the builder and real-audio harness in `tmp/jekyll/lib.ts` as a starting point.
- Produces:
  - `sheets.ts <tag> [name filter]` writes one PNG per pattern to `artifacts/pattern-review/<tag>/`: rows for silent, steady and pulse, at each tagged display (matrix at 16x16, 32x32 and 32x8; string at 60x1; ring from its 19x19 canvas), plus a strip of 36 consecutive frames on real music for audio patterns.
  - `measure.ts <tag> [name filter]` writes `artifacts/pattern-review/<tag>.json`: per pattern `{ name, score, cost, silentMean, perTrack: { [track]: { gain012: { strobeFrames, meanChange }, gain1: { strobeFrames, meanChange } } } }`. `strobeFrames` counts frames whose mean per-pixel change exceeds 0.06. `silentMean` is mean brightness 0 to 1 over the silent scenario.
  - Tracks: two from `artifacts/analyzer-ab/*.fastled.wav` (one driving, one calm, chosen once and named in `lib.ts`) and `tmp/jekyll/guitar.f32`.

- [ ] **Step 1: Build `lib.ts`, `sheets.ts`, `measure.ts`.** Render sequentially; end each script with `process.exit(0)`.
- [ ] **Step 2: Prove the harness on three known patterns:** Cinder Storm (approved by ear), Autumn Brook (Code node; must not be black), String Vocal Comet (low scorer). Read the three PNGs with the Read tool and confirm each shows a recognisable picture.
- [ ] **Step 3: Run both scripts for all 213 with tag `before`.** Say the expected duration to Steve first; run in the background.
- [ ] **Step 4: Check the record.** `before.json` has 213 rows; list any pattern with `silentMean` below 0.02 or above 0.9 as a Review Focus 2 finding for triage.

No commit: outputs are gitignored.

---

### Task 3: Audio taste sweep

**Files:**
- Modify: audio pattern JSON files and audio seed modules (`bundledAudioShelf3.ts`, `bundledStringPatterns.ts`, `bundledAudioReleaseA.ts`, `bundledAudioReleaseB.ts`, `bundledAudioPack.ts`) only where the classification below calls for it
- Create (scratch): `tmp/patternreview/taste.ts`

**Interfaces:**
- Consumes: Task 2's `measure.ts` and `before.json`.
- Produces: `artifacts/pattern-review/taste.md`, one line per changed pattern: what changed and why.

- [ ] **Step 1: Write `taste.ts`.** For every audio pattern, for every Smooth, follow its output forward through math nodes to the first non-math input and print `pattern | Smooth id | response | fall | drives nodeType.port`. Also print every Beat Detect threshold and every node that responds to a beat on its own (BeatFlash, BeatKaleidoscope, KickShock, PercussionBlobs, RadialBurst, BassPulse, HiHatShards).
- [ ] **Step 2: Apply the rules.**
  - Smooth of 0.35 s or more driving brightness, size, radius, intensity or another pulse: `response` 0.08, `fall` 0.3 to 0.45 (pick by how sparse the pattern is; sparse content takes the longer fall).
  - Smooth driving hue, speed, palette position, zoom drift or structure: leave.
  - Beat Detect threshold below 0.3: set 0.4. If the pulse scenario then shows no beat response at all, step down by 0.05 to a floor of 0.3.
  - Two beat responses (Percussion Symphony, Radial Kick Halo): keep the one the name promises; drive the other from a loudness or band follower instead.
  - Skip any pattern whose `before` sheet already looks right and whose numbers already meet the rules.
- [ ] **Step 3: Measure with tag `taste`** for the changed patterns and compare with `before.json`. Any pattern over the strobe gate: lengthen its `fall` or lower its amount until it passes.
- [ ] **Step 4: Run touched tests.**

Run: `npx vitest run src/state/patterns/__tests__/bundledPatternWiring.test.ts src/state/patterns/__tests__/bundledPatternRanges.test.ts src/state/patterns/__tests__/bundledAudioRelease.test.ts src/state/patterns/__tests__/bundledStringPatterns.test.ts src/state/patterns/__tests__/energyDynamics.test.ts src/state/patterns/__tests__/bundledPatternDrive.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit and push.** Message: `fix(patterns): quick-rise pulses and one beat response on the audio shelf`.
- [ ] **Step 6: Stop for Steve's live check.** Give him `taste.md` as a short list and ask him to listen. Rework once from his note; a second rejection of a pattern restores its old graph (`git checkout <commit before Task 3> -- "<file>"` for a JSON pattern, or the old seed entry).

---

### Task 4: Triage

**Files:**
- Output: `artifacts/pattern-review/triage.md`

**Interfaces:**
- Consumes: `artifacts/pattern-review/before/*.png`, `before.json`, `taste.json`.
- Produces: `triage.md` with three lists: keep (names only), retune and rebuild (name, family, one-line reason, and for rebuild one line on the new structure). Families: audio string, audio matrix, standard string, standard matrix. Within each family, weakest first.

- [ ] **Step 1: Read every sheet** with the Read tool, family by family. Judge by eye: contrast in every frame, a palette with a trough, motion that reads at the display's size, the name's idea visible, pace neither frozen nor frantic, audio response visible between steady and pulse rows. The Studio Score is a floor only.
- [ ] **Step 2: Write `triage.md`.** Start from the survey's low scorers (String Vocal Comet, String Snare Sprinkles, String Confetti Sustain, Heartline Tracer, Kick Drum Wavefield, String Moon Comet, String Stereo Lanterns, Opal Resonance Basin, String Quiet Song Jewels, DemoReel Sinelon, Percussion Symphony) but let the sheets decide. DemoReel patterns reproduce a known sketch: retune only if broken, never restyle.
- [ ] **Step 3: Send the retune and rebuild lists to Steve in the reply** for information. Do not wait for sign-off. If the list exceeds 45 patterns, say so and name the cut line you propose.

---

### Tasks 5 to 8: Retune and rebuild batches

One task per family, in this order: **5 audio string, 6 audio matrix, 7 standard string, 8 standard matrix.** The same steps apply to each.

**Files:**
- Modify: the JSON file or seed entry of each pattern on that family's retune and rebuild lists
- Modify: any test that pins a changed pattern's values
- Output: `artifacts/pattern-review/after/<pattern name>.png`, `artifacts/pattern-review/after-<family>.json`

**Interfaces:**
- Consumes: `triage.md`; Task 2's scripts; `before.json`.
- Produces: a commit per batch; a short list for Steve of what changed in each pattern.

Per pattern:

- [ ] **Step 1: Change the graph.** Use stock nodes only. Proven moves: a closed Custom Palette or Poline with a deep tinted trough in the middle; distance or radial fields folded into bands under a flowing palette; warped Field Noise contours (Field Levels 0.3 to 0.7 before the palette); a dim underglow under sparse content; for audio, pace from Loudness through a slow Smooth and one beat response through a fast-rise Smooth. Known failures to avoid: full-frame Beat Flash through a palette, quad Mirror after a wedge kaleidoscope, Gradient Field speed above 0.1 with hard stops, Polar Gradient spin above 0.2, a raw band into any `speed` that is not in `speedRange.ts`.
- [ ] **Step 2: Keep identity.** Same name, same list position, same ports. A rebuilt audio graph that receives `withEnergyDynamics` at load must not carry its own brightness swell and must not use a node id starting `dyn`; a pattern in `AUDIO_PACK_SEEDS`, the release sets, Peacock Mosaic Drift or Prism Fracture keeps the stage it already holds.
- [ ] **Step 3: Render and measure** with tag `after` for this pattern only. Read the sheet beside its `before` sheet. Required: visibly better by the triage reason; reads at every size on the sheet; `silentMean` between 0.02 and 0.9 for audio patterns; strobe gate met; `cost` within the render-weight constraint.
- [ ] **Step 4: Iterate** until Step 3 holds. If three attempts do not beat the old graph, leave the pattern as it was and note it for Steve.

Per batch:

- [ ] **Step 5: Run touched tests.**

Run: `npx vitest run src/state/patterns/__tests__/bundledPatternWiring.test.ts src/state/patterns/__tests__/bundledPatternIntegrity.test.ts src/state/patterns/__tests__/bundledPatternRanges.test.ts` plus `bundledStringPatterns.test.ts` (string families), `bundledAudioRelease.test.ts` and `energyDynamics.test.ts` (audio families), `bundledScenicPatterns.test.ts` (standard matrix), `bundledPatternDrive.test.ts` and `websiteFeaturedPatterns.test.ts` when a pattern they pin changed.
Expected: PASS. A pinned value that moved on purpose is updated in the same commit.

- [ ] **Step 6: Commit and push.** Message: `feat(patterns): retune and rebuild <family> patterns`, body listing each pattern and its change in one line.
- [ ] **Step 7: Stop for Steve's live check** with that list. Same rework and restore rule as Task 3.

---

### Task 9: Finish

**Files:**
- Modify: `src/state/patterns/bundledExceptionalAudio.ts` (generated)
- Modify: `CHANGELOG.md`
- Modify: `BUNDLED_BEST_ON` in `src/state/patterns/bundledPatterns.ts` only where a rebuild changed what a pattern suits

- [ ] **Step 1: Regenerate the exceptional list.** Run: `npm run gen:exceptional-audio`. Read the diff; a pattern leaving the list after this work is a finding to explain.
- [ ] **Step 2: Run** `npx vitest run src/state/patterns/__tests__/bundledExceptionalAudio.test.ts src/state/patterns/__tests__/starterTemplates.test.ts src/state/patterns/__tests__/patternTags.test.ts`. Expected: PASS.
- [ ] **Step 3: Add a CHANGELOG entry** under the unreleased heading: wiring fixes, audio response retune, and the names of rebuilt patterns.
- [ ] **Step 4: Delete `tmp/patternreview/` and `tmp/patternaudit/`.** Keep `artifacts/pattern-review/`.
- [ ] **Step 5: Commit and push.** Message: `chore(patterns): regenerate the exceptional audio list after the library review`.
- [ ] **Step 6: Report to Steve:** counts per phase, patterns left unchanged after three attempts, and any node bug found on the way.
