# Testing

Traps in the Vitest suite itself: how a test's time budget is spent, and how
one failure can be the echo of another. Read this before changing a test's
setup or chasing a failure that only shows in a full run; record new test
patterns here, not in `CLAUDE.md`.

## Three projects: node, node-isolated and dom

`vite.config.ts` runs the suite as three Vitest projects. jsdom takes several
seconds to start in every file and most tests never touch a DOM; and importing
the app afresh for every file costs more than the tests themselves.

- **A `.test.ts` file runs in plain Node** (project `node`, worker threads), and
  shares its worker's loaded modules with the files before it.
- **A `.test.ts` file that could leak state gets its own modules** (project
  `node-isolated`). `NEEDS_ISOLATION` in `vite.config.ts` picks these by reading
  each file: `vi.mock` and its relatives, spies, fake timers, jsdom, store
  `getState`/`setState`, and graph evaluation. There is no list to maintain.
- **A test that fails in the suite but passes alone** may be reading state
  another file left in a module. Reproduce with
  `npx vitest run --project node --sequence.shuffle.files`; if the pattern that
  leaked is a general one, add it to `NEEDS_ISOLATION`.
- **A `.test.tsx` file runs in jsdom** (project `dom`).
- **A `.test.ts` file that needs a DOM says so on its first line:**
  `// @vitest-environment jsdom`. It needs one when it, or a store it imports,
  reads `window`, `document`, `localStorage`, `self`, `history`,
  `requestAnimationFrame` or `DOMParser`; the failure otherwise is
  "`localStorage is not defined`" and the like. Prefer keeping a logic test free
  of the DOM over adding the line.
- **Run one project** with `npx vitest run --project node` (or `node-isolated`,
  `dom`). A file belongs to one project only, so name none when running a file.
- **Before pushing a small change** the focused files, or
  `npx vitest run --changed`, are enough; CI runs everything. `--changed`
  follows imports, so it misses tests that read another file by path (workflow
  YAML, cross-stack contracts, emitted-sketch hashes).

Splitting took a full run on a 16-thread laptop from 668 s to 326 s
(environment time, summed over workers, from 4,879 s to 869 s). What is left is
mostly cold imports: a test that imports `graphStore` or `nodeLibrary`
transforms most of the app once per file.

## Timeouts and cold imports

- **The first test in a file can pay for the whole app's transform.** Each test
  gets 15 seconds (5 until the suite was split; the numbers below are from then). A file that calls `vi.resetModules()` and then
  `await import(...)`s its stores inside each test pays the cold transform of
  everything those stores reach, in the first test only. `uploadStore.test.ts`
  reaches most of the app: its first test took 4,994 of 5,000 ms, so unrelated
  growth in `src/` pushed it over.
- **Pay the cold import once, in `beforeAll`, with its own budget:**

  ```ts
  beforeAll(async () => {
    await import('../projectStore')
    await import('../uploadStore')
  }, 60_000)
  ```

  Each test's `vi.resetModules()` still gives it a fresh store instance; only
  the transform is shared (first test: about 5,000 ms down to about 200 ms).
- **A timed-out test keeps running, and its result lands in the next test.**
  Vitest does not cancel pending work, so a late-resolving mocked call records
  into the shared mocks the next test reads, and that test fails an assertion
  with another test's data. Fix the timeout; the second failure has no cause of
  its own.
- **Recognise it by where it fails:** the first test of a file near 5,000 ms in
  a full run or on a busy machine, passing alone, with the next test failing
  oddly. Check the margin with `npx vitest run <file> --reporter=verbose`
  (per-test durations).

## Pooled evaluator values

A field or frame from one evaluation is recycled by the next: every outermost
`evaluateGraph`, `evaluateGraphFull` or scalar-series call is one pool pass
(`withFramePass` in `state/evaluator/memory.ts`), and a nested evaluation shares
its caller's pass. The outermost `evaluateGraph` returns frames the caller owns;
`evaluateGraphFull`'s per-node outputs stay pooled. A test that
keeps `outputs.get(id).field` across passes compares the same reused buffer
with itself (four Reaction Diffusion runs with different feed rates once
compared equal). Copy what you keep with `Float32Array.from(field)`,
`[...field]` or `structuredClone(frame)` before the next evaluation.

## Ticks are frames

`evaluateGraph`/`evaluateGraphFull` take a `tick` in frames at 60 fps and hand
nodes `t = tick / 60`. Stepping a stateful node by "0.5" advances 8 ms, not
half a second: a rate of one event a second never fires. Step in frames (30
for half a second) and say so in the test.

## Firmware state against the preview

- **Run the emitted snippet frame by frame rather than matching its text.** A
  stateful node's firmware can contain every expected line and still drift
  (Interval rescheduled from the frame that saw the pulse, so its period
  stretched a frame each time, and the string tests passed).
  `compileCppSnippet` (`src/test-utils/cppSnippet.ts`) turns the small dialect
  the scalar and signal emitters write into a JavaScript step function, with
  `static` locals hoisted and `millis()` bound to the test's clock.
  `statefulSignalParity.test.ts` drives each preview handler and its snippet
  through the same inputs. It is not a C++ interpreter (integers are not
  wrapped): keep it to the emitters it was written for and extend it
  deliberately.
- **Read generated sketches in memory, never from `artifacts/`.** The display
  compile fixtures are built by `src/test-utils/displayCompileSketches.ts`;
  `scripts/compile-fixtures/display.ts` only writes them out for the
  compilers. A test that read the gitignored folder skipped on a clean
  checkout and in CI, and checked whatever was generated last.
- **Native parity tests compile with host `g++`** (`fourierNativeParity`,
  `turingNativeParity` and others in `src/codegen/__tests__/`) and skip where
  none is installed. To run them locally on Windows, route `g++` to WSL.
- **Keep frame times off exact thresholds.** Seconds in a double and whole
  milliseconds round differently at a boundary, so a frame landing exactly on a
  debounce or delay compares float representation, not the node. The parity
  test steps by a fractional, jittered amount for that reason.

## Full-suite runs under load

- **The full suite is CI's job.** Locally, run the tests the change touches
  (`npx vitest related <changed files> --run`, or the area's test files) and
  nothing wider unless the user asks. CI repeats lint, the whole suite and
  `tsc -b` on every push, and two sessions running the suite at once on this
  machine took over twenty minutes.
- **A change to shared sketch generation reaches tests far from `src/codegen`.**
  The finishing passes (`cppCleanup.ts`, `cppSpecialize.ts`, `cppReachability.ts`,
  `cppMinMax.ts`) and shared emit helpers change the text of every sketch, and
  tests that pin that text live under `src/codegen`, `src/nodes`, `src/state`,
  `src/utils`, `src/build`, `src/components/Upload` and
  `src/components/DisplayEditor`. Do not pick folders by hand: run
  `npx vitest related <changed source files> --run`, which follows the imports,
  or name all of those folders. Two pushes failed CI on 2026-12-28 because the
  local run covered `src/codegen` and `src/nodes` and three `src/utils` tests
  pinned folded text.
- The full suite takes about two minutes on an idle machine. Concurrent
  firmware builds or a throttling laptop stretch it several times (one run
  reported single tests at 396 s). A failure from a loaded run proves nothing
  until the file is rerun alone, then the suite on a quiet machine.
- A test that loops real work over a whole set (validate and emit firmware for
  every bundled pattern) has no cold import to move; a full run stretches it
  about five times. Give it its own timeout as the third argument to `it`
  (`bundledAudioRelease.test.ts` took 1.2 s alone and 5.8 s in the wide run
  before it had one).

## Browser–helper contract

- **What the helper sends is recorded once and checked from both sides.**
  `backend/tests/test_helper_contract.py` drives the real FastAPI app with stub
  build tools (real processes: `helper_contract_tool.py` plays arduino-cli and
  fbuild, launched through a `subprocess.Popen` subclass) and compares each
  streamed log or JSON answer with a file in
  `src/state/upload/__tests__/fixtures/helper-contract/`.
  `helperContract.test.ts` plays the same files back through the real
  `backendClient`, `parseStatus` and upload store, with only `fetch` replaced
  and streams cut into 7-byte chunks, and asserts the status a person sees
  (Done, the failure label, never a Done on the way to a failure).
- **Normalised before comparing:** the `$ command` line, durations (`1.0s`),
  the temporary folder (`<tmp>`), the export id and the host's OS name.
- **A deliberate change to helper output:** refresh with
  `FLS_REFRESH_HELPER_CONTRACT=1 pytest backend/tests/test_helper_contract.py`,
  review the fixture diff, then run `helperContract.test.ts`; it says whether
  the browser still reads the new output. A new case needs a producer in the
  pytest and a playback in the vitest: each side fails on a fixture the other
  does not cover. Both suites read these files by path, so run both after
  moving them.

## Backend tests on Linux CI

- **Never monkeypatch `os.name` or `sys.platform`.** The backend job runs on
  Ubuntu; with `os.name` patched to `"nt"`, pathlib builds `WindowsPath` and
  pytest dies with "cannot instantiate 'WindowsPath' on your system". Give the
  function an OS parameter that defaults to the real value
  (`launcher_platform_args("nt")`) and pass the platform in the test.
- **The backend job builds no frontend.** Anything needing `dist/` (the desktop
  launcher's `create_app()`) is out of reach; test the piece that does not, on a
  fresh `FastAPI()` rather than the shared helper app.
- **A Windows-only pass is not a CI pass.** Check the CI run after pushing
  backend or desktop changes made on Windows.
- **To read a build as a user meets it, use `app-build.py`:**
  `python scripts/compile-fixtures/app-build.py <sketch.ino> --fqbn <fqbn>`
  (pairs may repeat) builds with the engine the helper would choose for that
  board and prints the stream `/api/upload` sends. The matrix runners take an
  engine as an argument, so a pass on arduino-cli there says nothing about the
  app's default engine (a Pico W sketch that built on arduino-cli failed at
  fbuild's package install with long paths off).
