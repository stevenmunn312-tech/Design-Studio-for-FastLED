# Deferred until after v1

Moved out of the [root todo](../../todo.md) on 2026-11-12. Nothing here is
needed to release v1.

Scope set item by item on 2026-10-21. Items dropped then are recorded in
their design notes: free drawing, XY Pad, Launch Pad and TFT video in
[auxiliary displays](../design/auxiliary-displays.md#deferred-dropped-and-why);
per-input modulation from song analysis in
[collection-driven performance](../design/collection-driven-performance.md);
colour profile in
[pattern node expansion](pattern-node-expansion.md#phase-11--output-layout-and-media-follow-ons);
and an Upload information shelf in
[workspace shelves](workspace-shelves.md#order).

- [ ] **D-02 · Large display panels.** Parallel-RGB LCD panels and HDMI output
  as display targets. Each is a different runtime class, with new board
  profiles, a display driver and its own LVGL memory budget
  ([auxiliary displays](../design/auxiliary-displays.md#deferred-dropped-and-why)).
- [ ] **D-03 · Linux backend and show-side Art-Net.** A Raspberry Pi/Linux
  code-generation backend beside the C++ firmware path. Art-Net in the show and
  SD-player generators is an open question, because a show already owns its
  LEDs: take the LEDs over while packets arrive, or act only as remote control.
  NTP in those generators shipped with D-03.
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
  Program (decided 2026-11-22), then sign the macOS app with a Developer ID
  and the hardened runtime, notarize and staple it
  ([signing and publishing](../release/desktop-distribution.md#signing-and-publishing)).
  Run the macOS package on clean Apple Silicon and Intel machines and the
  Linux package on a clean machine
  ([clean-machine smoke test](../release/clean-machine-smoke-test.md#macos-and-linux)).
  Both ship unsigned and experimental until then.
- [ ] **Compile legs never built (S).** Clocked VU rails, and a board-link
  waiting screen on a segment module or an SPI TFT. Add them to
  `scripts/compile-fixtures/review-gaps.ts`.
- [ ] **fbuild faults left on arduino-cli (S).** v1 shipped on fbuild 2.5.52
  and waited for no later release (decided 2026-11-20); 1.0.2 moved to
  2.5.55 on 2026-11-26 for the Windows long-paths fix only, and `main` to
  2.5.56 on 2026-11-28 for the same fix on Pico, Teensy and STM32. A board fbuild
  cannot build has no `_PIO_BOARDS` entry, so `_engine_for_board` builds it
  with arduino-cli: today the UNO R4 Minima
  ([runbook §18](../runbooks/fbuild-workarounds.md#18-uno-r4-minima-a-fastled-sketch-compiles-the-cores-wifis3-library))
  and the XIAO nRF52840 (`__wrap_realloc` at link). After v1, draft the
  §18 report (a FastLED sketch for the Minima compiles the core's `WiFiS3`
  library and fails on `D24`), and post it with the drafted XIAO PR comment
  and bare-version-pin report in `tmp/fbuild-main/drafts/` once Steve has
  read them. Map each board back to fbuild when a release passes its probe.
