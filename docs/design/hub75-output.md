# HUB75 output

HUB75 scan-panel matrices (common indoor P2 to P10 modules) are a hardware family of `MatrixOutput` (the LED output), driven over a 13 to 14 signal ribbon instead of a single-wire chipset. Support status and bench evidence: [support matrix](../release/beta-support-matrix.md) and [bench backlog, HW-13](../plans/bench-backlog.md#firmware-and-show-matrix).

## Decisions

- **Not FastLED.** FastLED has no HUB75 driver, and a panel needs continuous DMA scanning, not one `FastLED.show()` per frame. Studio uses `mrcodetastic/ESP32-HUB75-MatrixPanel-DMA` (ESP32, S2 and S3 only), pinned to tag `3.0.14` (`_HUB75_VERSION` in `backend/toolchain.py`). fbuild vendors it into the project `lib/` (`_ensure_fbuild_hub75_lib`); arduino-cli installs the same release with `--no-deps` and `-DNO_GFX=1` (`_ensure_arduino_hub75_lib`). Pin a tag: tracking a branch regressed the audio library once. SmartMatrix is rejected because its ESP32 path is experimental.
- **A `chipset` option, not a node type.** `'HUB75'` swaps the `dataPin`/`clockPin` editors for the HUB75 pin set and swaps `addLeds<>()` for the DMA library's config and init. This reuses routing, power/RAM estimation and GPIO-conflict checks. A standalone node would fork the route logic.
- **One HUB75 output per board.** Mixing HUB75 with an addressable-strip output is unsupported by design. Only one `layout: 'matrix'` or `'panels'` route is allowed, with no supersampling.
- **Out of scope:** outdoor or high-PWM-frequency panels, and any board family other than ESP32/S2/S3.

## Property model (`src/state/nodeLibrary.ts`)

- Per-panel resolution is `width`/`height` divided by `tilesX`/`tilesY`, reusing the `panels` layout (`tileRotations`, `tileSerpentine`, `src/state/output/xyLayout.ts`). There are no separate resolution or chain-length properties.
- `hub75ColorDepthBits` (1 to 8) trades smoothness against CPU/DMA bandwidth. `hub75WideScan` enables `hub75EPin`, the row-select line 1:32-scan panels need.
- The `hub75R1Pin` to `hub75OePin` fields default to the library's classic-ESP32 pinout and join the shared GPIO-conflict namespace (`GPIO_PIN_PROPERTIES`, `collectPinUses`). The S3 default pinout must avoid its flash pins.

## Codegen (`src/codegen/output/hub75Cpp.ts` and the five generators)

- `generateCpp`, the wiring-diagnostic sketch, the stream receiver, the show sketch and the SD-player sketch all support HUB75. `leds[]` still holds the composited frame, so only the include, setup and output steps change.
- The frame is walked into `drawPixelRGB888(x, y, r, g, b)` instead of `FastLED.show()`. `FastLED.setMaxPowerInVoltsAndMilliamps` is skipped. The player's `SET_BRIGHTNESS` routes to `dma_display->setBrightness8()`.
- A single-row chain (`tilesY === 1`) needs no wrapper: `chain_length = tilesX`.
- A folded grid (`tilesY > 1`) sets `hub75Hardware.virtualGrid` and draws through `VirtualMatrixPanel_T` (`hub75DisplayVar()` picks the target). `chainType` is `CHAIN_TOP_LEFT_DOWN`, or `CHAIN_TOP_LEFT_DOWN_ZZ` when `tileSerpentine` is on. The wrapper has no `setBrightness8`, so brightness always goes to `dma_display`.
- Per-panel rotation is a generated `_hub75CoordMap` applied before `drawPixelRGB888`. `0/180` degrees work for any tile; `90/270` need square tiles, because the chain's panel resolution is fixed.
- `findHub75ConfigErrors` / `findHub75ConfigIssues` (`validateGraph.ts`) allow the supported shape and block every other combination (several LED outputs, unsupported layout, non-square quarter-turns, supersampling), each with its own message.
- Power: `estimatePowerLoad` rates a HUB75 pixel at `MA_PER_HUB75_PIXEL_WORST_CASE` (about 1 mA, anchored to a P4 64x64 panel drawing 1.0 to 2.5 A typical and about 4 A worst case). It is one measured panel, not a spec figure.

## Validation status

- Hardware-validated on an ESP32-S3 with a P4 64x64 panel (2026-08-09): the Flash Wiring Test, and a normal upload of a real graph including a wired `MicInput`, so HUB75 and the FastLED audio engine coexist.
- Not yet hardware-tested: multi-panel chains and grids, rotated layouts, Live Stream, and the show and player generators. The chosen `PANEL_CHAIN_TYPE` is a best-effort reading of the library source, not confirmed against real 2+ panel hardware.

## Open

- Preview fidelity: the preview renders LEDs as glowing discs. A HUB75 panel's scan-line and low-bit-depth character may deserve its own render mode.
