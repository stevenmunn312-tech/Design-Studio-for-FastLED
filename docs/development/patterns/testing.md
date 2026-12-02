# Testing

Traps in the Vitest suite itself: how a test's time budget is spent, and how
one failure can be the echo of another. Read this before changing a test's
setup or chasing a failure that only shows up in a full run; record new test
patterns here, not in `CLAUDE.md`.

## Timeouts and cold imports

- **The first test in a file can pay for the whole app's transform.** Vitest
  gives each test 5 seconds. A file that calls `vi.resetModules()` and then
  `await import(...)`s its stores inside each test pays the cold transform of
  everything those stores reach, and it pays it in the first test only. Later
  tests only re-evaluate modules already transformed, in a fraction of the
  time. `uploadStore.test.ts` reaches most of the app: its first test took
  4,994 ms of its 5,000, so any growth elsewhere in `src/` pushed it over.
  That happened on 2026-09-27, when Power Switch dimming added a few modules
  and a test nobody had touched began to fail.
- **Pay the cold import once, in `beforeAll`, with its own budget.** Import
  the same modules there before any test runs:

  ```ts
  beforeAll(async () => {
    await import('../projectStore')
    await import('../uploadStore')
  }, 60_000)
  ```

  Each test's `vi.resetModules()` still gives it a fresh store instance; only
  the transform is shared. `uploadStore.test.ts`'s first test dropped from
  about 5,000 ms to about 200 ms. The timeout then measures the test rather
  than the size of the app.
- **A timed-out test keeps running, and its result lands in the next test.**
  Vitest does not cancel the timed-out test's pending work. Its awaited call
  (in the case above, a mocked upload) resolves later and records into the
  shared mocks the following test reads, so that test fails an assertion with
  another test's data (a board target without its PSRAM option). Fix the
  timeout; the second failure has no cause of its own.
- **Recognise it by where it fails.** The first test of a file fails near
  5,000 ms in a full run, or on a slower or busier machine. It may pass alone
  or on rerun, and the next test in the file fails oddly. Check the margin
  with `npx vitest run <file> --reporter=verbose`, which prints each test's
  duration. On 2026-09-27 the other files that reset and re-import stores
  (`capacityStore`, `masterBrightnessScale`, `projectStore`, `streamStore`,
  `uiStore`) peaked at 1.6 s (`masterBrightnessScale`) or much less.

## Pooled evaluator values

- **A field or frame from one evaluation is recycled by the next.**
  `evaluateGraphFull` starts each pass with `advanceFramePool()`, and field
  and frame values come from those pools. A test that keeps
  `outputs.get(id).field` from one pass and compares it after another pass is
  comparing the same reused buffer with itself: four Reaction Diffusion runs
  with different feed rates once compared equal. Copy what you keep with
  `Float32Array.from(field)`, `[...field]` or `structuredClone(frame)` before
  the next evaluation.

## Ticks are frames

- `evaluateGraph`/`evaluateGraphFull` take a `tick` in frames at 60 fps and
  hand nodes `t = tick / 60` seconds. A test that steps a stateful node by
  "0.5" advances it 8 ms, not half a second: a rate of one event a second
  never fires and a `dt`-driven node looks frozen. Step in frames (30 for
  half a second) and say so in the test.

## Firmware state against the preview

- **Run the emitted snippet, frame by frame, rather than matching its text.**
  A stateful node's firmware can contain every expected line and still drift
  from the preview over a run: Interval rescheduled from the frame that saw
  the pulse, not the pulse's due time, so its period stretched by a frame
  every time, and the string tests passed. `compileCppSnippet`
  (`src/test-utils/cppSnippet.ts`) turns the small dialect the scalar and
  signal emitters write into a JavaScript step function, with `static`
  locals hoisted so they persist across calls and `millis()` bound to the
  test's clock. `statefulSignalParity.test.ts` drives each preview handler and
  its snippet through the same inputs and compares every frame. It is not a
  C++ interpreter: integers are not wrapped, so keep it to the emitters it
  was written for and extend it deliberately.
- **Keep frame times off exact thresholds.** Seconds in a double and whole
  milliseconds round differently at a boundary, so a frame landing exactly
  on a debounce or delay time compares float representation, not the node.
  The parity test's frames step by a fractional, jittered amount for that
  reason.

## Full-suite runs under load

- The full suite takes about two minutes on an otherwise idle machine. Firmware
  builds running at the same time, or a laptop throttling on a failing
  battery, stretch it several times over: one such run reported single tests
  at 396 seconds and failures in files that pass on a quiet rerun. A failure
  from a loaded run proves nothing until the file is rerun alone, and then
  the suite is rerun on a quiet machine.
- A test that loops real work over a whole set (validate and emit firmware for
  every bundled pattern) has no cold import to move: its time is the work, and
  a full run stretches it about five times. Give it its own timeout as the
  third argument to `it`. `bundledAudioRelease.test.ts` took 1.2 s alone and
  5.8 s in the wide run before it had one.

## Backend tests on Linux CI

- **Never monkeypatch `os.name` or `sys.platform`.** The backend job runs on
  Ubuntu. With `os.name` patched to `"nt"`, pathlib builds `WindowsPath`
  objects and pytest itself dies with "cannot instantiate 'WindowsPath' on
  your system", taking the rest of the run with it. Give the function an OS
  parameter that defaults to the real value (`launcher_platform_args("nt")`)
  and pass the platform in the test.
- **The backend job builds no frontend.** Anything that needs `dist/` (the
  desktop launcher's `create_app()`) is out of reach there; test the piece
  that does not, on a fresh `FastAPI()` rather than the shared helper app.
- **A Windows-only pass is not a CI pass.** Check the CI run after pushing
  backend or desktop changes made on Windows.
- **To read a build as a user meets it, use `app-build.py`.**
  `python scripts/compile-fixtures/app-build.py <sketch.ino> --fqbn <fqbn>`
  (pairs may repeat) builds with the engine the helper would choose for that
  board and prints the stream `/api/upload` sends for a compile, live, with
  the app's closing lines. The matrix runners take an engine as an argument
  and record a report; a pass on arduino-cli there says nothing about what
  the app's default engine does on the same board. On 2026-11-26 a Pico W
  sketch that built on arduino-cli failed this way, at fbuild's package
  install with long paths off.
