# Whole-app defect audit: design

Date: 2026-12-29. Status: awaiting Steve's approval of this document.

## Intent

Steve wants to find hidden bugs: real defects a user could hit that the test suite and day-to-day use have not surfaced. The app has grown to about 350,000 lines outside tests and has never had a whole-app audit; the only review on file is the October node property audit (`docs/reports/reviews/property-input-audit.md`).

He chose the longest and most expensive option on purpose. Depth and coverage matter more than cost or duration.

## Goals

- Read every line of shipped application code at least once with a defect-hunting eye.
- Separately follow the rules that cross subsystem boundaries, because that is where two areas can each look right and still disagree.
- Deliver one ranked report in which every listed finding has survived an independent attempt to disprove it.

## Non-goals

- Style, naming, structure, duplication, refactoring ideas, test-coverage remarks, performance tuning without a user-visible failure.
- Fixing anything. The audit reports; fixes follow after Steve triages the report.
- Dev-only tooling: `scripts/compile-fixtures`, `scripts/assets`, `scripts/bench`, `scripts/blender`, `scripts/docs`, `src/dev`, `src/test-utils`.
- Generated files (`src/build/generated`) and the part and board data files as data. Whether a library part's pinout matches the vendor is a separate source-check job. The code that reads those files is in scope.
- Remarks that something is untested on hardware, or requests for bench tests.

## Anti-goals

- A report padded with plausible but unproven findings. A wrong finding costs Steve more than a missed one costs the audit, because each costs triage time and erodes trust in the rest.
- Any change to tracked files other than the final report and its index link.
- Load on the shared machine: no full test suite, no `tsc -b`, no firmware compiles, no `npm run build`, no dev server or helper started, nothing touching ports 5173, 5199, 8008.

## What counts as a defect

A finding qualifies only if all of these hold:

1. A user can reach it through the app, a saved project, a shared or untrusted project, or generated firmware running on a board.
2. It states a concrete trigger (graph, property values, sequence of actions, or file content) and the wrong result (crash, hang, wrong pixels, preview and firmware disagreeing, firmware that fails to compile, lost or corrupted project data, a deploy gate that passes what it should block or blocks what it should pass, wrong wiring or power figure, a trust or injection hole).
3. It names the file and line where the fault is.

Projects saved by v1.0.0 or later are supported input: failing to load one correctly is a defect. Shapes that only existed before v1.0.0 are not.

Severity scale, used by reviewers and kept or corrected by verifiers:

- **Critical**: data loss, hardware-risk figures wrong in the unsafe direction (power, pins), code execution or C++ injection from an untrusted project.
- **High**: crash or hang, firmware fails to compile for a valid graph, preview and firmware visibly disagree, a deploy gate wrong.
- **Medium**: wrong behaviour with a workaround, or only under unusual but valid settings.
- **Low**: cosmetic or narrow wrong behaviour that is still unambiguously wrong.

## Approaches considered

**A. Sweep by subsystem.** One reviewer per area reads all its code. Full line coverage, but blind to faults that live between areas.

**B. Sweep by rule and journey.** Reviewers each follow one rule across areas (for example, preview versus firmware parity). Finds the boundary faults; leaves code that no rule touches unread.

**C. Both, then verify.** A and B, then an independent disproof pass on every finding, then one merge. Chosen by Steve on 2026-12-29: his worry is hidden bugs, and in this app those concentrate at boundaries, while A alone gives the line coverage. The disproof pass is what keeps the report trustworthy.

## Design

### Pinning

The audit reads one commit. Record `git rev-parse HEAD` at the start; every reviewer and verifier is told that SHA, and the report states it. Other sessions keep committing to `main` during the run; findings are against the pinned SHA. Reviewers read the working checkout (no worktrees: they have no `node_modules`), so a verifier who finds the cited lines changed since the pin checks the finding against `git show <sha>:<path>`.

### Stage 1a: subsystem sweep (27 reviewers)

Each reviewer gets one area of roughly 8,000 to 16,000 lines, reads all of it, adjacent `*.module.css` included, (tests excluded, though tests may be read to learn intent), and reads the matching file under `docs/development/patterns/` first so that documented contracts are known and deliberate behaviour is not reported as a bug.

Areas (my split, by measured size; the planner may rebalance but must keep every in-scope path assigned to exactly one reviewer):

| # | Area |
|---|------|
| 1 | `src/components/Canvas` (about 16,100 lines of code plus 7,400 of CSS; two reviewers, split by file) |
| 2 | `src/components/BuildDiagram` |
| 3 | `src/components/Hardware` |
| 4 | `src/components/Preview`, `src/components/DisplayEditor` |
| 5 | `src/components/Upload`, `src/state/upload` |
| 6 | `src/components/HelpModal` (including whether live examples are valid graphs) |
| 7 | Remaining `src/components/*`, `src/App.tsx`, `src/main.tsx`, `src/hooks`, `src/themes` |
| 8 | `src/state/*.ts` top-level files, first half by size (`graphStore.ts` alone is 4,301 lines) |
| 9 | `src/state/*.ts` top-level files, second half |
| 10 | `src/state/patterns` |
| 11 | `src/state/displays` |
| 12 | `src/state/peripherals` |
| 13 | `src/state/player`, `src/state/output` |
| 14 | `src/state/evaluator`, `debug`, `palettes`, `audio`, `library` |
| 15 | `src/codegen/*.ts` top-level files |
| 16 | `src/codegen/peripherals` |
| 17 | `src/codegen/displays` |
| 18 | `src/codegen/player`, `audio`, `sketches`, `helpers`, `output`, `platformio` |
| 19 | `src/nodes/shared`, `output`, `show`, `code`, `graph`, `hardware` |
| 20 | `src/nodes/audioReactive`, `audio`, `shapes`, `simulations` |
| 21 | `src/nodes/field`, `generative`, `composite`, `input`, `color`, `math`, `signal` |
| 22 | `src/build/boards`, `src/build/pins`, `src/build/power` |
| 23 | `src/build/parts`, `src/build/*.ts` top-level files |
| 24 | `src/utils`, `src/audio`, `src/midi`, `src/animartrix`, `src/types` |
| 25 | `backend/` (non-test), `desktop/`, `scripts/release`, root `vite-plugin-upload-helper.ts`, the launchers (`.bat`, `.command`, `start.sh`) and hosted-deploy files (`Dockerfile`, `deploy/`, `render.yaml`) |
| 26 | Shipped content: `src/assets/bundled-patterns` (55 pattern JSON files) and every other built-in graph or template the planner finds. Method differs: load each graph against the node definitions and check for unknown node types, missing or renamed ports and properties, out-of-range values, and anything that would fail validation or code generation. Reading only; no pattern taste remarks. |

Area 25 is about 12,000 lines of Python plus the launcher; split it in two if the reviewer brief would exceed what one agent can read with care.

### Stage 1b: cross-area rules (10 reviewers)

Each follows one rule end to end, wherever the code leads:

1. **Preview versus firmware parity, pattern nodes.** For each node type, compare `evaluate.ts` with `codegen.ts`: same maths, same clamps, same defaults, same handling of unconnected inputs and edge values.
2. **Preview versus firmware parity, audio and show nodes.** Same, for audio-reactive, Music Player, shows and transitions, including timing.
3. **User text into C++.** Every path by which a user-entered string (names, labels, file names, custom screen text) reaches generated firmware or a file path: validation, escaping, identifier collisions.
4. **Trust.** Untrusted or shared projects: what runs or performs I/O at load or mount, through evaluator and recursive group and pattern paths.
5. **Save and load round trip.** Every persisted shape since v1.0.0: load, migrate, save, reload. Lost fields, stale ids, Debug-node stripping, autosave races.
6. **Root graph and multi-board.** Hardware reads and writes inside groups and patterns; board partitioning; pin, bus and capacity conflicts across boards.
7. **Validation versus reality.** Each deploy gate and health repair against what code generation actually emits: gates that pass graphs which then fail to compile, and gates that block valid graphs.
8. **Sink and pruning.** Derived `HOT_NODE_TYPES` and `TERMINAL_NODE_TYPES` against every input-only node; nodes wrongly pruned from evaluation or codegen; dead code emitted for a graph that cannot reach it.
9. **Clock and playback.** Wall-clock preview, Master Speed, Music Player track clock, show transitions, pause and resume, tab hidden and restored.
10. **Build and upload path.** Browser to helper to compiler to board: error handling, cancelled or overlapping builds, port handling, helper restart or silence, binary export.

### Finding format

Every reviewer returns structured findings: title, severity, file and line, trigger, expected result, actual result, the reasoning chain in a few sentences, and how to check it (the smallest test or trace that would show it). Reviewers are told that zero findings is an acceptable result and that guesses are not.

### Stage 2: disproof (about 18 verifiers)

Findings are grouped by the area of the faulty file, so two reviewers who found the same thing land with the same verifier. Each verifier is fresh, sees the finding's claim, location and trigger, and is told to try to prove it wrong: look for a guard elsewhere, a caller that never passes that value, a documented contract that makes the behaviour intended, a test that already pins the opposite.

Where a finding can be executed cheaply, the verifier writes a throwaway test under the gitignored `tmp/audit/` and runs only that file with `npx vitest run <file>` (or `pytest <file>` with `backend/.venv`). The vitest projects in `vite.config.ts` include only `src/**`, so the plan must provide a small vitest config under `tmp/audit/` that verifiers pass with `--config`; no test file is placed under `src/`. Verdicts:

- **Confirmed**: reproduced by execution.
- **Plausible**: the trace holds against the code and no refutation was found, but it was not executed (needs hardware, a compile, or a browser).
- **Rejected**: refuted, with the reason.

### Stage 3: merge (1 agent, then my own read)

Merge duplicates, order by severity then verdict, and write the report. I then read the report against the code for every Critical and High finding before handing it to Steve.

### The report

`docs/reports/reviews/2026-12-whole-app-defect-audit.md`, linked from `docs/index.md` beside the existing review. Contents:

- Pinned SHA, date, what was and was not covered.
- Summary table: counts by severity and verdict.
- Findings, Critical first. Each: title, severity, verdict, `file:line`, trigger, expected, actual, and for Confirmed ones the reproducing test body inline (the `tmp/` file itself is not committed).
- Areas that returned no findings, listed by name, so silence is visible.
- Rejected findings as a count with one line each, so a later audit does not re-raise them.

The report is committed by path. Nothing else is committed.

### Security findings stay private

The repository is public and `SECURITY.md` says exploit details wait for a fix. So the output is split:

- A finding is a security finding if it involves trust, untrusted or shared project content, injection into generated C++ or file paths, the helper's network boundary, or code execution. When in doubt, the merge agent treats it as one.
- Security findings go, in full, to the gitignored `tmp/audit/security-findings.md`. They are never committed, pushed, or put in a commit message.
- The committed report carries only a count: "N security findings held back under SECURITY.md", with no titles, files or lines.
- I check the staged diff for held-back material before committing the public report.
- `tmp/` is local only and is not backed up; Steve decides what happens to that file once fixes land.

### Scale and cost

27 sweep reviewers, 10 rule reviewers, about 18 verifiers, 1 merge: about 56 agents. That is above the "45 to 50" I quoted before measuring the areas; the difference is the sweep needing 26 areas (Canvas doubled), not 18, to keep each one small enough to read with care. Expect several hours of wall time. Agents run in limited batches, not all at once.

## Decided by Steve

- Scope: the whole codebase, by subsystem, longest and most expensive option.
- Target: real defects users could hit; no style or structure remarks.
- Approach C, with the disproof pass.
- Security findings stay in a gitignored file; the public report is committed without them.

## My calls (correct any of these)

- Report only; no fixes during the audit.
- The proof standard and severity scale above.
- Dev tooling, generated files and part data excluded.
- The 26-area split and the ten rules. Bundled patterns are in scope as area 26, because Steve asked for the whole codebase.
- Report path and layout.
- Agent count of about 56.

## Left to the planner

- The exact wording of reviewer and verifier briefs.
- Batch size and ordering, and how the run is orchestrated.
- Splitting the two `src/state` top-level halves file by file.
- Whether area 25 is one reviewer or two.
