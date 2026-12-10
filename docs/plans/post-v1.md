# Deferred work

Open items deferred past v1. None blocks a release. Items dropped on purpose
are recorded in their design notes: free drawing, XY Pad, Launch Pad and TFT
video in [auxiliary displays](../design/displays.md#deferred-and-dropped);
per-input modulation from song analysis in
[collection-driven performance](../design/pattern-shows.md#collection-driven-performance-generator);
colour profile in
[pattern node expansion](../design/pattern-nodes.md#segment-networks-and-millimetre-string-positions);
and an Upload information shelf in
[workspace shelves](../design/workspace-layout.md#one-sidebar-that-follows-the-workspace).

- [ ] **D-02 · Large display panels.** Parallel-RGB LCD panels and HDMI output
  as display targets. Each is a different runtime class, with new board
  profiles, a display driver and its own LVGL memory budget
  ([auxiliary displays](../design/displays.md#deferred-and-dropped)).
- [ ] **D-03 · Linux backend and show-side Art-Net.** A Raspberry Pi/Linux
  code-generation backend beside the C++ firmware path. Art-Net in the show and
  SD-player generators is an open question, because a show already owns its
  LEDs: take the LEDs over while packets arrive, or act only as remote control.
  NTP in those generators has shipped.
- [ ] **User font import for LED text (M).** Import a bitmap font (BDF, or a
  pasted glyph sheet) as a `BitmapFont` saved with the project, validated
  before any glyph byte reaches generated C++. Follows the built-in Font
  select that landed on 2026-11-11. Proportional widths and kerning are a separate
  decision: every layout helper assumes a fixed advance today.
- [ ] **More typefaces on custom screens (M).** LVGL screens use Montserrat
  only, at even sizes 8 to 48. Extra faces, built in or imported, need an
  `lv_font_conv` step in the build helper and a flash budget per face and
  size.
- [ ] **TrueType text on LED matrices (L).** FastLED 3.10.9 carries
  `fl::TrueType` (stb_truetype). Not planned: the preview would need the
  same rasteriser in TypeScript, and the flash and RAM cost is unmeasured.
  Revisit only if large panels make the bitmap fonts look coarse.
- [ ] **macOS and Linux out of experimental (M).** Join the Apple Developer
  Program (decided 2026-11-22; enrolment deferred 2026-12-10 for its cost,
  planned for early February 2027)
  and add the signing secrets
  ([macOS signing and notarization](../release/macos-signing.md)); the build
  then signs with a Developer ID and the hardened runtime, notarizes and
  staples. Get a first signed build through its checks.
  Run the macOS package on clean Apple Silicon and Intel machines and the
  Linux package on a clean machine
  ([clean-machine smoke test](../release/clean-machine-smoke-test.md#macos-and-linux)).
  Both ship unsigned and experimental until then.
- [ ] **Compile legs never built (S).** Clocked VU rails, and a board-link
  waiting screen on a segment module or an SPI TFT. Add them to
  `scripts/compile-fixtures/review-gaps.ts`.
- [ ] **fbuild faults left on arduino-cli (S).** A board fbuild cannot build has
  no `_PIO_BOARDS` entry in `backend/toolchain.py`, so `_engine_for_board`
  builds it with arduino-cli. Today that is the UNO R4 Minima (a FastLED sketch
  compiles the core's `WiFiS3` library and fails on `D24`;
  [runbook §18](../runbooks/fbuild-workarounds.md#18-uno-r4-minima-a-fastled-sketch-compiles-the-cores-wifis3-library))
  and the XIAO nRF52840 (`__wrap_realloc` at link). Draft the §18 report and
  post it with the drafted XIAO PR comment and bare-version-pin report in
  `tmp/fbuild-main/drafts/` once Steve has read them. Map each board back to
  fbuild when a release passes its probe.
