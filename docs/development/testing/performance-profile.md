# Performance profile: frame rate and main-thread spikes

How to measure the web app's frame rate, find what drops a frame, and what
the 2026-11-25 pass found. UI rules that came out of it are in
[workspace UI](../patterns/workspace-ui.md#layout-and-input-traps).

## Running it

```
npx vite build --outDir tmp/perf-dist --minify false --emptyOutDir
node scripts/perf/profile.mjs --no-profile --repeat 3          # frame rates, every scenario
node scripts/perf/profile.mjs --no-profile --repeat 3 --warm   # interactions, shaders compiled
node scripts/perf/profile.mjs --only "pan canvas"              # CPU profile: who is busy
node scripts/perf/profile.mjs --trace --only "zoom"            # DevTools trace: what kind of work
node scripts/perf/profile.mjs --uncapped --no-profile          # no 60 Hz limit: headroom
node scripts/perf/report.mjs <label> [scenario]                # spikes from a run
node scripts/perf/gap.mjs artifacts/perf/<label>-<scenario>.trace.json   # every thread, longest gap
```

The build ends with a service-worker plugin error about a file too large to
precache; the app bundle is written before it and is all the profile needs.
The script serves that build itself. Never use `vite preview` for this: it
starts a real upload helper.

`scripts/perf/profile.mjs` drives Playwright's Chromium on the real GPU. Each
scenario opens in a fresh browser in embed mode (`?iframe=true`: storage in
memory, no helper) and records every `requestAnimationFrame` interval, the
long-animation-frame reports, and a sampling CPU profile or a DevTools trace.
Results go to `artifacts/perf/<label>.json`.

Scenarios: the Graph workspace idle on five starters (microphone included, fed
by Chromium's fake capture device); Hardware, Upload, Build Diagram and Stage;
the largest outputs (a 64x64 matrix on three starters, the same matrix at
128x128 "2x smooth", a 4096-LED string, rings of 240 and 1024, a 600-LED
corkscrew); the five diffused preview styles and the 3D preview on the Music
Player starter (86 patterns, the heaviest shipped project); pan, zoom, node
drag, slider drag and node-library scroll, and a node drag over the 2x smooth
matrix. A scenario sets the LED output through the page's own controls; one
needing a project no starter builds (a ring) opens a File > Copy Graph Link
link with the change. The "large graph" pair does the same to field-warp with
its pattern nodes copied sixteen times: about 70 nodes and 69 wires, the size
of a real project, which no starter is.

## Rules for a measurement you can trust

- **Measure frame rate without the profiler.** The sampling profiler alone
  dropped a scenario from 59 to 38 fps. Profile to find who is busy; pass
  `--no-profile` to say how fast it is.
- **Skip the first frame after the profiler or trace starts** (a 150-200 ms
  stall).
- **Send input at a device's rate.** The debugging protocol does not merge
  events per frame as a real mouse does; the script sends about 125 a second.
- **Run each scenario more than once** (`--repeat 3` reports the median and
  every run's dropped frames). The same build read 60.0 and 58.6 fps an hour
  apart on a warming laptop.
- **Separate cold from warm.** The first time the browser draws an effect its
  GPU process stalls 75-180 ms, off the main thread (`DawnPlatformImpl::RunWorkerTask`
  under a raster flush). `--warm` performs the interaction once first.
- **A long frame with no script in it is not a main-thread problem.** `gap.mjs`
  shows what every thread, the GPU process included, did in the longest gap.
- **Test a guess before changing the app.** `--css "<rules>"` injects a
  stylesheet into a scenario.
- **Check the browser was not slowed while you measured.** About one run in
  ten came out several times slower with identical settings. The script times
  a fixed arithmetic loop in the page before and after each recording; in
  every slow run it took 1.3 to 10 times longer afterwards (229 to 1861 ms
  against 178). Such runs are set aside and counted in the summary line. The
  cause is not established (it happens in headless Chromium, more often with
  the frame limit lifted).
- **Know how fast the machine was.** The same build read 51 and 26 fps on the
  128x128 case when the processor ran at half speed on battery (the loop took
  about 390 ms against 178-197 ms). The check above misses a machine slow the
  whole time, so read the `machine` values (`pace` with `--repeat`) and compare
  only runs where they agree. Figures here are at 178-200 ms unless stated.
- **Output size matters more than the project.** Everything held 60 fps on
  16x16; field-warp at 64x64 ran at 17.

## What was found, 2026-11-25

Laptop with AMD Radeon integrated graphics (ANGLE, Direct3D 11), Chromium
1255, 1600x900. On a starter's own small output every page held 60 fps idle;
the spikes were in interactions, autosave and large outputs.

| # | Spike | Cause | Fix |
|---|---|---|---|
| 1 | Pan, node and slider drag: 100-200 ms frames | The canvas wrapper took inherited custom properties (`--field-x`, `--field-y` per pointer move), restyling every node; a drag reads layout each move | Written only on the two elements that draw them; glow updates once a frame; four unread properties dropped (`NodeGraphCanvas.tsx`) |
| 2 | Zoom: 180 ms frame at start | Each wheel step rastered every node at the new scale | The viewport is a compositor layer for the gesture (`holdViewportLayer`) |
| 3 | 49 ms block ten seconds after an edit | Autosave copied the workspace twice and wrote text twice, with every other project | One copy (`ownedWorkspace`); per-project text cached until it changes (`projectJson`); copy and write in separate idle slices (22 and 9 ms) |
| 4 | Node drag serialised every property of every node per move | `codegenSignature` ran on each new node array | Signed per node `data` object, which a move does not replace (`codegenGraph.ts`) |
| 5 | Layout forced on every spectrum paint | `PreviewSpectrum` measured its canvas each paint | Measured in its resize observer |
| 6 | Pointer glow was a mask over the whole canvas | Repainted in full per pointer move | A 300 px box moved by a transform (`.cursorWake`) |
| 7 | Large output: 58 ms frames eight times a second | A node thumbnail was an SVG group plus two rects per LED (8192 rects at 64x64) | Above 256 LEDs a plain grid is one picture behind a mask of LED shapes: two elements, 0.7 ms an update (`ledPreviewRaster.ts`) |
| 8 | Large output: 8 ms on every publish per wired node | A node's live-value lookup serialised whole fields to JSON | Arrays are left out; an inline editor shows a number, switch or colour (`StudioNode.tsx`) |
| 9 | Field noise: 40% of a frame at 64x64 | `inoise8x3` allocated a closure per call and branched fifteen times a call | Same function bit for bit with typed tables and no data-dependent branch, evaluated a row at a time (`inoise8x3Row`, `noiseFieldRow`): 20.5 to 11.6 ms for three four-octave fields at 128x128; `lib8tionNoise.test.ts` checks both against the plain transcription |

Row 7 was measured because a redrawn canvas has leaked renderer memory here
before: two 32x32 thumbnails updated every frame for five minutes levelled off
at 127 MB with the shipped design, against 203 MB (6 ms an update) for a
`box-shadow` per LED and 690 MB (26 ms) for SVG groups.

Before and after (`--no-profile --repeat 2`, median run):

| Scenario | Before | After |
|---|---|---|
| Idle pages (field-warp, juggle, fire, Music Player starters, Hardware, Build Diagram) | 59.8-60.0 fps, up to 1 dropped in 5 s | 60.0 fps, 0 dropped |
| Microphone starter, idle | 58.2 fps, 9 dropped | 59.6 fps, 2 dropped |
| 64x64 matrix, field-warp | 16.9-45 fps, 100-200 ms frames | 60.0 fps, 17 ms worst (11 of 12 full-speed runs) |
| 64x64 matrix, fire | 37.7 fps | 60.0 fps |
| Ring of 240 / 1024 LEDs | 52.3 / 45.9 fps | 60.0 fps |
| Corkscrew of 600 LEDs | 50.4 fps | 59.8 fps |
| Pan, node drag, slider drag, warm | 53-59 fps, 23-144 dropped | 60.0 fps, 0 dropped |
| Pan, 64x64 Music Player matrix, cold | 18.9 fps, 558 dropped | 56.9 fps, 36 dropped |
| 64x64 matrix at 128x128, field-warp | 4.3 fps | 51 fps (26 at half speed) |

With the 60 Hz limit lifted (warm, after the fixes): idle 215-486 frames a
second; pan, zoom, slider drag and library scroll 241-300; node drag 146-169;
pan with a 64x64 Music Player matrix 76.

## Large graphs, 2026-12-10: the wires, not the script

Measured on the large-graph scenarios, uncapped. A node drag on a 53-wire
graph ran at 128 frames a second, and the graph at rest ran at the same 128:
the drag was not what cost. JavaScript was 4% of the profile. Injecting
`.react-flow__edge * { animation: none }` gave 428.

Every wire sits in one SVG layer, so one moving element in it (a marching
dash, a packet) repaints the whole layer on every frame, and the cost grows
with the number of wires. Stopping only the dashes (136) or only the packets
(182) recovers little; both have to stop. Stepping the animations to 20 a
second gave 175, since each wire's duration differs and the steps do not line
up.

So past 60 wires, where packets were already dropped, the dashes now hold
still as well (`GlowEdge.tsx`). A drag on the 69-wire graph went from 197
frames a second with 4 dropped to 364 with none. Graphs of 60 wires or fewer
look and cost what they did.

Tried in the same pass and reverted, because the numbers did not move:
drawing eight frame nodes and the LED output's gamma from the frame pool
(identical frames, 0.572 against 0.573 ms a frame over 159 bundled patterns).

## Still below 60, and why

- **Headroom at the largest matrix is thin.** Field-warp at 64x64 holds 60 with
  the main thread 60-65% busy; noise functions are 35% of the profile. A slower
  processor would not hold it.
- **2x smooth on field-warp** was 51 fps at full speed on the main thread. The
  [preview worker](../../design/preview-worker.md) now holds 60 with the main
  thread idle for every graph that passes its gate; only a graph with a Touch
  node or display panel still evaluates on the main thread.
- **Pan over the Music Player's 64x64 matrix, cold: 56.9 fps.** Warm and
  uncapped it runs at 76 frames a second, with the least headroom of anything
  measured.
- **First use of an interaction after browser start: 2-5 dropped frames,
  100-180 ms**, in the GPU process, not the page. A kept browser profile
  (`--profile-dir`) pays it again each launch, and drawing the glow nearly
  invisible at load does not help. With UI effects off (View menu) a cold pan
  drops nothing.

## Left alone, and why

- **The WebGL preview: no `OffscreenCanvas`, no batching.** At 64x64 a frame's
  texture upload and draw take 4 ms of main-thread time per five seconds (7 ms
  at 128x128); the GPU process is 16% busy in the heaviest style (169 texture
  reads a pixel) with no task over 16 ms; there is one draw call a frame. The
  preview is paced to the controller's frame rate on purpose
  (`LEDPreview.tsx`), so a faster display gets no more frames from either
  thread. An offscreen worker would move 0.1% of the work.
- **Autosave's copy slice** is still 22 ms on the Music Player starter, in idle
  time. Copying only changed sub-graphs would shorten it at the price of saved
  versions sharing objects.
- **Not measured:** a display above 60 Hz, a real microphone, headed Chrome,
  Firefox and Safari, the Help, Projects and Start Gallery dialogs, and a bench
  with more parts than a starter carries.
