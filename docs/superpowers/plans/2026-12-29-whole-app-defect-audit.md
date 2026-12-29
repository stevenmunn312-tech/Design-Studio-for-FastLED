# Whole-App Defect Audit Run Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce one ranked, independently verified report of real defects a user could hit, covering every line of shipped application code at one pinned commit.

**Architecture:** Three stages, each a separate orchestrated run that reads and writes JSON files under the gitignored `tmp/audit/`, so a stage can be rerun without repeating the ones before it. Stage 1 runs 27 sweep reviewers and 10 rule reviewers; stage 2 runs up to 20 fresh verifiers who try to disprove each finding; stage 3 merges, splits off security findings, and writes the report.

**Tech Stack:** Read-only subagents orchestrated with the Workflow tool (Steve approved about 56 agents on 2026-12-29), Node for the coverage and leak checks, `npx vitest run --config tmp/audit/vitest.config.ts` and `backend/.venv/Scripts/python.exe -m pytest` for throwaway reproductions.

**Spec:** `docs/superpowers/specs/2026-12-29-whole-app-defect-audit-design.md`. Executors read both. The spec's defect definition, severity scale, verdict definitions and security rule are used verbatim in the briefs below and are not restated here.

## Changes after Task 1 (2026-12-29, agreed with Steve)

Measuring the manifest at the pin (1,220 files, 345,808 lines) showed two areas too large for one reviewer. The sweep is now 29 reviewers, not 27:

- S25 is `src/utils` alone; new S28 takes `src/audio`, `src/midi`, `src/animartrix`, `src/types` (pattern doc: player-shows-and-controls).
- S27 and new S29 each take half of `src/assets/bundled-patterns`, alternating by file size. Both use the S27 brief.
- If S26 ever needs the split described in Task 1 Step 4, the new id is S30.

Wherever this plan says 27 sweep reviewers or `S01`..`S27`, read 29 and `S01`..`S29`; stage 1 is 39 reviewers. `tmp/audit/manifest.json`, built by `tmp/audit/build-manifest.mjs`, is the authority for file assignment. The harness also carries a jsdom smoke test, `tmp/audit/tests/smoke-dom.test.tsx`.

## Global Constraints

- The audit reads one commit: the SHA written to `tmp/audit/pin.txt` in Task 1.
- No agent edits, creates or deletes a tracked file. The only tracked changes in the whole run are the report and one line in `docs/index.md`, made in Task 6.
- No full test suite, no `tsc -b`, no firmware compile, no `npm run build`, no dev server or helper started, nothing touching ports 5173, 5199 or 8008.
- At most 6 agents run at once.
- No style, naming, structure, duplication, refactoring, coverage or performance remarks. No remarks that something is untested on hardware.
- Security findings never appear in a tracked file, a commit message, or chat output beyond a count.
- Zero findings from a reviewer is an acceptable result.

## Review Focus

Ways this audit can fail that no single step proves on its own; each has a check in the task named.

1. A reviewer reports an area as read but skipped files. Every reviewer returns the list of files it read; Task 3 compares that list with the manifest and reruns the gaps.
2. A finding cites lines that moved after the pin. Verifiers check citations with `git show <sha>:<path>` (Task 4 brief).
3. Security detail leaks into the public report. Task 6 greps the staged diff for every held-back title, file path and trigger string before committing.
4. An agent edits a tracked file. `git status --porcelain` is compared with the Task 1 baseline after each stage (Tasks 3, 4, 5).
5. The same defect is reported by a sweep reviewer and a rule reviewer and counted twice. Task 4 groups findings by faulty file so both reach one verifier; Task 5 merges on `file` plus overlapping line range.

## File Structure

All under `tmp/audit/` (gitignored) unless stated:

| Path | Purpose |
|------|---------|
| `pin.txt` | Pinned SHA, one line |
| `baseline-status.txt` | `git status --porcelain` at start |
| `manifest.json` | `{ "<reviewerId>": { "title", "paths": [files], "patternDocs": [files] } }` |
| `check-coverage.mjs` | Verifies manifest covers every in-scope file exactly once; later verifies reviewers read them |
| `vitest.config.ts`, `tests/` | Config and folder for throwaway reproductions |
| `findings/<reviewerId>.json` | Stage 1 output |
| `verdicts/<groupId>.json` | Stage 2 output |
| `merged.json` | Stage 3 output: deduplicated, ordered |
| `security-findings.md` | Held-back findings in full |
| `docs/reports/reviews/2026-12-whole-app-defect-audit.md` | Tracked public report |

Finding record (stage 1 output, array per file, wrapped as `{ reviewerId, filesRead: string[], findings: Finding[] }`):

```json
{
  "id": "S07-03",
  "title": "one line, states the wrong result",
  "severity": "critical | high | medium | low",
  "file": "src/path/file.ts",
  "lineStart": 120,
  "lineEnd": 134,
  "trigger": "exact graph, property values, action sequence or file content",
  "expected": "what a user would correctly get",
  "actual": "what happens instead",
  "reasoning": "three to six sentences tracing trigger to fault",
  "howToCheck": "smallest test or trace that would show it",
  "security": false
}
```

Verdict record (stage 2 output, array per file): the finding's `id`, `verdict` (`confirmed`, `plausible`, `rejected`), `severity` (kept or corrected), `reason` (two to five sentences), `reproduction` (test file body as a string, only when `confirmed`), `security` (boolean, may be raised to true, never lowered), `duplicateOf` (another finding id or null).

---

### Task 1: Pin, baseline and manifest

**Files:**
- Create: `tmp/audit/pin.txt`, `tmp/audit/baseline-status.txt`, `tmp/audit/manifest.json`, `tmp/audit/check-coverage.mjs`

**Interfaces:**
- Produces: `manifest.json` keyed by reviewer id (`S01`..`S27`); `node tmp/audit/check-coverage.mjs manifest` exits 0 when every in-scope file is assigned exactly once; `node tmp/audit/check-coverage.mjs read` exits 0 when every manifest file appears in its reviewer's `filesRead`.

- [ ] **Step 1: Pin and baseline**

```bash
mkdir -p tmp/audit/findings tmp/audit/verdicts tmp/audit/tests
git rev-parse HEAD > tmp/audit/pin.txt
git status --porcelain > tmp/audit/baseline-status.txt
```

- [ ] **Step 2: Write `check-coverage.mjs`**

In-scope set: `git ls-files` at the pin, filtered to `src/`, `backend/`, `desktop/`, `scripts/release/`, `vite-plugin-upload-helper.ts`, root `*.bat`, `*.command`, `start.sh`, `Dockerfile`, `deploy/`, `render.yaml`; extensions `.ts`, `.tsx`, `.css`, `.py`, `.json` under `src/assets/bundled-patterns` only, and the launcher and deploy files by name. Excluded: any path containing `__tests__/` or `/tests/`, `src/build/generated/`, `src/dev/`, `src/test-utils/`, `src/build/parts/library/`, `src/build/parts/overlays/`, board data JSON, `backend/.venv/`. Mode `manifest` prints unassigned and doubly assigned files. Mode `read` prints, per reviewer, manifest files missing from `filesRead`.

- [ ] **Step 3: Write `manifest.json`**

Reviewer ids and areas (spec areas 1 to 26; Canvas and `src/state` top level are each two reviewers):

| Id | Paths | Pattern docs to read first |
|----|-------|----------------------------|
| S01 | `src/components/Canvas/*` (files directly in the folder) | workspace-ui, graph-and-nodes |
| S02 | `src/components/Canvas/**` subfolders (`bodies/` and the rest) | workspace-ui, hardware-and-build-diagram |
| S03 | `src/components/BuildDiagram` | hardware-and-build-diagram |
| S04 | `src/components/Hardware` | hardware-and-build-diagram |
| S05 | `src/components/Preview`, `src/components/DisplayEditor` | player-shows-and-controls, custom-screens |
| S06 | `src/components/Upload`, `src/state/upload` | validation-and-deploy, build-helper |
| S07 | `src/components/HelpModal` | graph-and-nodes |
| S08 | all other `src/components/*`, `src/App.tsx`, `src/App.module.css`, `src/main.tsx`, `src/hooks`, `src/themes` | workspace-ui |
| S09 | `src/state/` top level, graph half: `graphStore.ts`, `graphStoreTypes.ts`, `graphGroups.ts`, `graphNodeHelpers.ts`, `graphConnections.ts`, `graphEvaluator.ts`, `graphReader.ts`, `expandGroups.ts`, `dropAutoConnect.ts`, `groupSourceType.ts`, `snapshotHistory.ts`, `rootGraphScope.ts`, `displayNodeSync.ts`, `boardNodes.ts`, `outputFolding.ts` | graph-and-nodes |
| S10 | every other file directly in `src/state/` | graph-and-nodes, workspace-ui |
| S11 | `src/state/patterns` | graph-and-nodes |
| S12 | `src/state/displays` | fixed-displays, custom-screens |
| S13 | `src/state/peripherals` | hardware-and-build-diagram |
| S14 | `src/state/player`, `src/state/output` | player-shows-and-controls |
| S15 | `src/state/evaluator`, `debug`, `palettes`, `audio`, `library` | graph-and-nodes, debug-node |
| S16 | files directly in `src/codegen/` | firmware-generation |
| S17 | `src/codegen/peripherals` | firmware-generation, hardware-and-build-diagram |
| S18 | `src/codegen/displays` | firmware-generation, fixed-displays, custom-screens |
| S19 | `src/codegen/player`, `audio`, `sketches`, `helpers`, `output`, `platformio` | firmware-generation, player-shows-and-controls |
| S20 | `src/nodes/shared`, `output`, `show`, `code`, `graph`, `hardware` | graph-and-nodes |
| S21 | `src/nodes/audioReactive`, `audio`, `shapes`, `simulations` | graph-and-nodes |
| S22 | `src/nodes/field`, `generative`, `composite`, `input`, `color`, `math`, `signal` | graph-and-nodes |
| S23 | `src/build/boards`, `src/build/pins`, `src/build/power` | hardware-and-build-diagram, validation-and-deploy |
| S24 | `src/build/parts` (code, not `library/` or `overlays/` data), files directly in `src/build/` | hardware-and-build-diagram |
| S25 | `src/utils`, `src/audio`, `src/midi`, `src/animartrix`, `src/types` | validation-and-deploy |
| S26 | `backend/` non-test, `desktop/`, `scripts/release`, `vite-plugin-upload-helper.ts`, launchers, `Dockerfile`, `deploy/`, `render.yaml` | build-helper |
| S27 | `src/assets/bundled-patterns/*.json` and any other built-in graph or template found by `grep -rl '"nodes"' src --include=*.json` outside `library/` and `overlays/` | graph-and-nodes |

Pattern doc names resolve to `docs/development/patterns/<name>.md`. Expand each row to an explicit file list from `git ls-files`.

- [ ] **Step 4: Verify the manifest**

Run: `node tmp/audit/check-coverage.mjs manifest`
Expected: exit 0, "0 unassigned, 0 doubly assigned". If S26 exceeds 14,000 lines, split it into `backend/` (S26) and the rest (S28) and rerun.

### Task 2: Reproduction harness

**Files:**
- Create: `tmp/audit/vitest.config.ts`, `tmp/audit/tests/smoke.test.ts`

**Interfaces:**
- Produces: `npx vitest run --config tmp/audit/vitest.config.ts tmp/audit/tests/<name>.test.ts` runs one throwaway test that can import from `src/`.

- [ ] **Step 1: Write `tmp/audit/vitest.config.ts`**

`root` is the repository root; `plugins` and `resolve` copied from `vite.config.ts` as far as tests need them; `test.globals: true`; `test.setupFiles: ['src/test-utils/setup.ts']`; `test.environment: 'node'` (a test that needs a DOM starts with `// @vitest-environment jsdom`); `test.include: ['tmp/audit/tests/**/*.test.{ts,tsx}']`; `test.testTimeout: 15_000`; no `projects`.

- [ ] **Step 2: Write the smoke test**

```ts
import { NODE_LIBRARY } from '../../../src/state/nodeLibrary'

test('audit harness imports app code', () => {
  expect(Object.keys(NODE_LIBRARY).length).toBeGreaterThan(0)
})
```

If `NODE_LIBRARY` is not exported from that module under that name, import it from where `grep -rn "export const NODE_LIBRARY" src` finds it.

- [ ] **Step 3: Run it**

Run: `npx vitest run --config tmp/audit/vitest.config.ts tmp/audit/tests/smoke.test.ts`
Expected: 1 passed. Then `git status --porcelain` equals `baseline-status.txt`.

### Task 3: Stage 1, find (37 reviewers)

**Files:**
- Create: `tmp/audit/findings/S01.json` .. `S27.json`, `tmp/audit/findings/R01.json` .. `R10.json`

**Interfaces:**
- Consumes: `pin.txt`, `manifest.json`.
- Produces: one findings file per reviewer in the record shape above.

- [ ] **Step 1: Run the 27 sweep reviewers, 6 at a time**

Each agent returns the wrapped record as structured output; the orchestrator writes it to `findings/<id>.json`. Agents write nothing themselves. Brief, with `<…>` filled from the manifest:

```
You are auditing one area of Design Studio for FastLED for real defects.
Repository: C:\dev\Design-Studio-for-FastLED. Audit commit: <sha>.
Your area: <title>. Files: <explicit list>.

First read CLAUDE.md, then <pattern docs>, then
docs/superpowers/specs/2026-12-29-whole-app-defect-audit-design.md
sections "What counts as a defect" and "Non-goals". Documented behaviour
is not a defect.

Then read every file in your list, whole, in order. Do not skim and do not
sample. You may read any other file to follow a call, and tests to learn
intent. For each function ask: which input, state or ordering makes this
produce a wrong result, and can a user cause it?

Report a finding only when you can state the trigger, the wrong result and
the faulty line. If you cannot name a concrete trigger, do not report it.
Guesses, "might", style, naming, structure, missing tests, performance and
"untested on hardware" are out. Zero findings is an acceptable result.

Set "security": true for anything involving trust, untrusted or shared
project content, injection into generated C++ or file paths, the helper's
network boundary, or code execution.

Read only. Do not edit, create or delete any file. Do not run tests,
builds, compilers, dev servers or the helper.

Return: reviewerId "<id>", filesRead (every file you read whole), and
findings in the given schema, ids "<id>-01", "<id>-02", ...
```

S27 replaces the fourth paragraph with: "For each graph file, check every node type exists in the node definitions, every port id and property name it uses exists on that node type, every property value is inside the declared range or option list, and nothing would be rejected by validation or pruned from code generation. Do not remark on how a pattern looks."

- [ ] **Step 2: Run the 10 rule reviewers, 6 at a time**

Same brief, with "Your area" and the file list replaced by "Your rule: <rule text from the spec, Stage 1b, items 1 to 10>. Follow it through every file it touches; start from <entry points>." Entry points: R01 and R02 `src/nodes/*/evaluate.ts` beside `codegen.ts`; R03 `src/codegen` and `grep -rn "escape\|sanitize\|identifier" src/codegen src/utils`; R04 `grep -rn -i "trust" src`; R05 `src/state/saveFormat.ts`, `projectStore.ts`, `workspacePersistence.ts`, `browserProjectDb.ts`, `backend/storage.py`; R06 `src/state/rootGraphScope.ts`, `boardNodes.ts`, `src/utils/multiBoardValidation.ts`, `boardLinkValidation.ts`; R07 `src/utils/graphDiagnostics.ts` and `docs/development/patterns/validation-and-deploy.md`; R08 `grep -rn "HOT_NODE_TYPES\|TERMINAL_NODE_TYPES" src`; R09 `src/state/player`, `src/components/Preview`, `src/nodes/show`; R10 `src/components/Upload`, `src/state/upload`, `vite-plugin-upload-helper.ts`, `backend/app.py`, `firmware.py`, `toolchain.py`. `filesRead` lists what was read whole; there is no manifest check for rule reviewers.

- [ ] **Step 3: Check coverage and cleanliness**

Run: `node tmp/audit/check-coverage.mjs read`
Expected: exit 0. For any reviewer with missing files, run one more agent with the same brief restricted to those files, ids continuing from that reviewer's last, and append to its findings file. Repeat until exit 0.

Run: `git status --porcelain | diff - tmp/audit/baseline-status.txt`
Expected: no output, apart from changes other sessions committed or made (check `git log <sha>..HEAD --oneline` and attribute; anything not attributable stops the run).

- [ ] **Step 4: Checkpoint to Steve**

Report in chat: reviewers finished, total findings by claimed severity, security count only. No titles for security findings. Continue without waiting.

### Task 4: Stage 2, disprove (up to 20 verifiers)

**Files:**
- Create: `tmp/audit/verdicts/V01.json` .. `V20.json`, throwaway tests under `tmp/audit/tests/`

**Interfaces:**
- Consumes: all `findings/*.json`, `pin.txt`, the Task 2 harness.
- Produces: one verdict per finding id, in the verdict record shape above.

- [ ] **Step 1: Group findings by faulty file**

Group by the `file` prefix: V01 `src/components/Canvas`; V02 `BuildDiagram`; V03 `Hardware`; V04 `Preview`, `DisplayEditor`; V05 `Upload`, `src/state/upload`; V06 other components, `HelpModal`, app shell, hooks, themes; V07 `src/state` top level; V08 `state/patterns`; V09 `state/displays`; V10 `state/peripherals`; V11 rest of `src/state`; V12 `src/codegen` top level; V13 `codegen/peripherals`; V14 `codegen/displays`; V15 rest of `src/codegen`; V16 `src/nodes`; V17 `src/build`; V18 `src/utils`, `audio`, `midi`, `animartrix`, `types`; V19 `backend`, `desktop`, `scripts`, root files; V20 `src/assets`. A group with no findings spawns no verifier. A group with more than 25 findings is split in two.

- [ ] **Step 2: Run the verifiers, 6 at a time**

Each verifier receives its findings with `reasoning` removed, so it traces the code itself. Brief:

```
You are checking defect reports against Design Studio for FastLED.
Repository: C:\dev\Design-Studio-for-FastLED. Audit commit: <sha>.
Assume each report is wrong until the code forces you to agree.

Read CLAUDE.md, the pattern docs for this area (<list>), and the spec
sections "What counts as a defect" and "Stage 2: disproof".

For each finding: read the cited lines. If they do not match the claim,
compare with `git show <sha>:<file>`. Then look for what would make the
report wrong: a guard in a caller, a value that can never reach this code,
a clamp at the input, a documented contract, an existing test that pins
the opposite behaviour. Check whether a user can actually produce the
trigger through the app, a saved project or generated firmware.

Where the finding can be executed in a unit test, write one file
tmp/audit/tests/<finding-id>.test.ts (or .py) that fails because of the
defect, and run only that file:
  npx vitest run --config tmp/audit/vitest.config.ts tmp/audit/tests/<finding-id>.test.ts
  backend/.venv/Scripts/python.exe -m pytest tmp/audit/tests/<finding-id>_test.py
A test that fails for another reason (import error, bad setup) proves
nothing: fix the test or do not count it.

Verdicts: confirmed (your test fails because of the defect), plausible
(trace holds, no refutation, cannot be executed here), rejected (refuted;
say by what). Keep or correct the severity. Raise "security" to true if it
fits the spec's security rule; never lower it. If two findings are the
same defect, set duplicateOf on the weaker one.

You may write only under tmp/audit/tests/. No other file changes. No full
test run, no tsc, no compiles, no build, no dev server, no helper.

Return one verdict record per finding id.
```

- [ ] **Step 3: Check completeness and cleanliness**

Every finding id has exactly one verdict; rerun a verifier for any missing ids. `git status --porcelain` still matches the baseline as in Task 3 Step 3.

### Task 5: Stage 3, merge and split

**Files:**
- Create: `tmp/audit/merged.json`, `tmp/audit/security-findings.md`

**Interfaces:**
- Consumes: `findings/*.json`, `verdicts/*.json`.
- Produces: `merged.json` as `{ sha, public: Merged[], security: Merged[], rejected: {id, title, reason}[], cleanAreas: string[] }`, where `Merged` is a finding joined with its verdict, `reasoning` restored, and `reportedBy: string[]`.

- [ ] **Step 1: Merge (one agent, or by hand if under 60 findings)**

Drop `duplicateOf` entries into their target's `reportedBy`. Merge any remaining pair with the same `file` and overlapping line range that describe one fault. Order by severity (critical first), then verdict (confirmed before plausible), then file. `security: true` findings go to `security`, the rest to `public`. `cleanAreas` lists reviewer titles whose findings were none or all rejected.

- [ ] **Step 2: My own read of every Critical and High**

For each, public and security, open the cited lines and the reproduction and decide whether I would stake the report on it. Anything I cannot follow is downgraded to plausible or moved to rejected with the reason recorded. This step is done by the session lead, not delegated.

- [ ] **Step 3: Write `tmp/audit/security-findings.md`**

Full detail for every `security` entry: title, severity, verdict, `file:line`, trigger, expected, actual, reasoning, reproduction. Header states the SHA and that the file is local only and not backed up.

### Task 6: Public report

**Files:**
- Create: `docs/reports/reviews/2026-12-whole-app-defect-audit.md`
- Modify: `docs/index.md` (one line after the "Property input audit" entry, line 195 at the pin)

**Interfaces:**
- Consumes: `merged.json`.

- [ ] **Step 1: Write the report**

Sections in order: scope and method (SHA, date, what was covered, what was excluded, agent counts); summary table of counts by severity and verdict for public findings; one line "N security findings held back under SECURITY.md" with nothing else about them; findings, each with title, severity, verdict, `file:line`, trigger, expected, actual, and for confirmed ones the reproduction test body in a code block; areas with no findings; rejected findings, one line each. Rejected findings that were flagged security are counted in the held-back line and not listed.

Index line: `- [Whole-app defect audit, December 2026](reports/reviews/2026-12-whole-app-defect-audit.md)`

- [ ] **Step 2: Leak check**

```bash
git add -- docs/reports/reviews/2026-12-whole-app-defect-audit.md docs/index.md
node -e "
const m=require('./tmp/audit/merged.json');
const d=require('child_process').execSync('git diff --cached',{encoding:'utf8'});
const pub=new Set(m.public.map(f=>f.file));
const hits=[];
for(const f of m.security){
  for(const s of [f.id,f.title,f.trigger]) if(s&&d.includes(s)) hits.push(f.id+': '+s.slice(0,40));
  if(!pub.has(f.file)&&d.includes(f.file)) hits.push(f.id+': path');
}
console.log(hits.length?hits.join('\n'):'no leaks');process.exit(hits.length?1:0)"
```

Expected: `no leaks`. Also confirm `git diff --cached --stat` lists exactly the two files.

- [ ] **Step 3: Commit and push**

```bash
git commit -m "docs(audit): whole-app defect audit, December 2026" \
  -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>" \
  -- docs/reports/reviews/2026-12-whole-app-defect-audit.md docs/index.md
git push
```

The commit message carries no finding detail.

- [ ] **Step 4: Hand over**

Tell Steve: counts by severity and verdict, the top five public findings in one line each, the security count and the path of the local file, areas with no findings, and anything the audit could not cover. Then ask which findings to fix first. No fixes before that answer.
