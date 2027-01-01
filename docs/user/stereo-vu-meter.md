# Stereo VU Meter

The Stereo VU Meter is a paired addressable-LED fixture for the left and right
sides of a matrix or HUB75 frame. One explicit Audio cable drives both rails;
the main LED output remains an independent frame output.

## Add and connect it

1. Open **Hardware**, choose **LED outputs**, and add **Stereo VU Meter**.
2. If the project has exactly one Audio node, Studio connects it automatically.
   In a Music-synced SD Show or a Music Player with no Audio node yet, Studio
   adds one set to **Audio Decoder** and connects it, so the rails follow the
   songs the board plays from the card. Otherwise, connect the Audio node's
   output to the meter's **Audio** input on the graph.
3. Choose the LED Matrix or HUB75 Panel that the rails should flank. Choose
   **Standalone** if there is no main frame.
4. Set each rail's LED count, data pin, the chipset and colour order, and the
   data-in end for each rail. On a clocked chipset (APA102, SK9822, HD107,
   HD108, WS2801) set each rail's clock pin as well.

The two rails need not be the same length: a 40-LED left and a 32-LED right
each fill at their own resolution from their own level, and nothing maps one
rail's pixels onto the other's. A board can also carry several fixtures; each
is its own pair of rails on its own pins, showing the same music, because the
board has one audio source.

No Audio cable means no inferred or ambient input: the rails remain black and
Checks explains what is missing. An inactive provider turns the rails
black and clears retained peaks and trails instead of holding a stale level.
If browser microphone permission is denied, capture remains inactive, the
rails remain black, and Studio reports that permission or the selected input
must be checked; changing fixture settings never prompts for permission by
itself.

## Stereo and mono sources

- **PCM1802 Line Input** and stereo browser input retain independent left and
  right short-window levels. Feed a PCM1802 from a line-level or headphone-level
  signal, never directly from a bridge-tied speaker output.
- **Audio Decoder** measures decoded left/right PCM before the existing mono
  FFT mix. If decoding is starting or fails, a versioned baked envelope keeps
  the rails moving in song time. The decoder library attenuates that PCM by the
  playback volume before the meter can see it, so the player undoes exactly
  that factor: the rails report the music, not the listening level, and match
  what a microphone or line input on the same fixture would report. Recovered
  level is coarse at very low volume settings, where most of the resolution has
  already been discarded.
- **INMP441**, mono browser input, and mono music files intentionally mirror one
  measured channel onto both rails. Identical motion is expected, not a wiring
  fault.
- Re-export older shows before using the Stereo VU Meter. Restored library
  entries with older audio analysis are re-analysed when the music file is
  available. The generated player reads version 3 and 4 audio trailers; an
  older `.show` file does not supply its stereo envelope. A version 3 envelope
  was baked against the old full scale, so its rails stop where that scale
  clipped; analyse the song again for the full range.

Channel swap changes which signal drives each physical rail; it does not swap
their positions in the preview. The labels identify the source channel after a
swap.

For PCM1802, the Line Input **Both** choice preserves true stereo for the VU
rails and downmixes only the existing mono analyzer path. Choosing **Left** or
**Right** selects that channel for the mono analyzer and deliberately mirrors
the same selected level onto both VU rails. This is source selection, not a
channel-isolation fault.

## Level contract and parity

Live browser and PCM1802 firmware levels are short-window RMS values in the
range 0–1. Both use 512 samples at 44.1 kHz (about 11.6 ms), a 0.006 normalized
noise gate, and 0.5 RMS (about -6 dBFS) as full scale before the fixture gain
and response controls. Mastered music sits above the earlier 0.25 RMS for much
of a track, which held the rails near the top. Non-finite or negative inputs become zero; over-range input clips to
one.

The first release has no separate clipping diagnostic flag. Red pixels at the
top of Classic Ladder are part of the visualization and must not be treated as
evidence that the ADC clipped. The parity target for shared golden inputs is
within 0.01 for conditioned levels and within 2 per RGB channel after integer
rounding. Silence and a stopped or unavailable source must resolve to black.

## Visualizations

All modes use the same gain, gate, response, attack, release, peak, and silence
conditioning, so changing the presentation does not recalibrate the source.

| Mode | Presentation | Good for |
|---|---|---|
| Classic Ladder | Green lower range, yellow upper range, red at the top | Familiar level monitoring |
| Palette Fill | Base-to-tip fill sampled from the selected palette | Matching a show palette |
| Solid Channel | One configurable colour per side, brightness follows level | Clear channel identity |
| Segmented Blocks | Lit blocks separated by dark gaps | Rack-meter styling |
| Peak Cap | Filled bar with a contrasting held peak | Seeing transients and sustained level |
| Falling Comet | Bright falling head with a fading trail | Percussive music |
| Center Burst | Grows from the midpoint toward both ends | Symmetric installations |
| Frame-Inward | Grows from the outside toward the main frame | Framing the matrix |
| Dot Runner | A level marker with short persistence rather than a fill | Minimal displays |
| History Trail | Recent samples scroll along each rail | Waveform-like motion |
| Stereo Balance | Colour and motion emphasize left/right difference | Stereo imaging |
| Beat Spark | Level bars gain a brief beat-driven tip accent | Beat-forward shows |

**Manual** holds one mode. **Timed cycle** advances at the chosen interval.
**Beat cycle** advances on rate-limited beats. **Shuffle** uses a deterministic
seeded order, so replay and generated firmware do not choose unrelated modes.

## Physical direction and wiring

Each side has its own **Data-in position**. Set it to the end where the first
LED's DIN pad is physically mounted. This changes physical indexing, while the
combined preview stays logically bottom-to-top. Use **Wiring Test** before a
show: its conservative pattern identifies Left and Right independently and
makes direction mistakes visible.

Use one controller data pin per rail, a common ground, and a suitable external
5 V LED supply. A clocked chipset adds one controller clock pin per rail
beside its data pin, so two clocked rails take four GPIOs; the clock pins are
only read, reserved and shown on the bench when the chipset needs them. Ground
must be shared by the controller, audio ADC, LED supply, and both strings. Do
not power either string from the controller's USB or 3.3 V pin. Put a 330 ohm
resistor in each data and clock line and use a logic-level shifter when the
LED voltage and cable length require it. Follow Build Diagram power-injection
guidance for the combined LED count and physical run.

**Enabled** and **Brightness** can each be wired: drop a wire on the setting's
row. A Toggle into Enabled blacks the rails out and brings them back, and a knob
into Brightness dims them. The wire takes over from the setting while it is
connected, in the preview, normal sketches, slideshows and SD players alike.
Switching the rails off also clears their peaks and trails.

The fixture brightness is applied to VU pixels first. Board/global FastLED
brightness is applied at output second, so the two controls combine
multiplicatively. Player brightness controls modify that global stage. The
meter has no current cap of its own: the Board's power cap is one global
FastLED limit, applied at final output to the rails and the LED outputs
together. Treat the worst case as every LED on both rails displaying white;
decorative animations are not a power budget.

## Live Stream behavior

The Adalight Live Stream receiver accepts pixels only for the selected main LED
output and contains no audio engine. Stereo VU rails therefore stay off in Live
Stream mode; the Upload panel and generated receiver sketch state this
explicitly. Use the normal generated firmware to drive the main output and
audio-reactive rails together.

## Baked envelope

Show files append a tagged `AENV` version-3 trailer. Each frame holds bass, mids and
treble bytes, then left and right level bytes, and the trailer states a mono/stereo
channel count. A second block adds 16 equalizer bytes per frame for patterns that read
FFT bins. The player reads only this format; a show without it plays with no baked
audio. Re-export any older show so its envelope is rebuilt.

A song analysed since the detectors were baked also carries an `ADET` trailer after
`AENV` (Vibe, Song Structure and Pitch Detect records). The player loads only the
blocks its patterns read; see
[audio detectors](../design/audio-detectors-and-hardware.md#payload-and-baked-shows)
for the layouts.

When the live decoder tap resumes, the same per-fixture attack/release state
continues. Track changes clear capture values but not VU peaks, trails or mode-cycle
state.

## Bench acceptance record

Hardware support is promoted only from measured evidence. Record the board,
audio module/source, string chipset and colour order, LEDs per side, data pins,
data-in ends, supply rating, browser, and firmware toolchain. Then verify:

- silence reaches fully black with no stale peak;
- left-only, right-only, equal stereo, and mono mirroring;
- channel swap and both Top/Bottom direction settings;
- all twelve modes and all four selection policies;
- decoder start, failure fallback, resume, unplug/replug, clipping, and rapid
  transients;
- the main output and rails together without flicker, underruns, or timing
  drift; and
- maximum intended LED count while measuring supply voltage and temperature.

Until that completed record exists for a hardware combination, its status is
experimental even when generation and compile tests pass.

## Not built

- **Stereo FFT.** The device runs one FastLED processor over the mono mix. A
  per-channel spectrum needs a second 512-point FFT per chunk (about 1.5 ms per 11.6 ms
  chunk on an ESP32-S3, plus 2 KB of bins) and two 16-byte equalizer frames per baked
  envelope frame, with a channel count in the `AENV` spectrum block. `FFTAnalyzer`,
  `SpectrumVisualizer` and Beat could take a `channel` property (Mix, Left, Right). No
  VU mode reads a spectrum, so this waits for a node that wants one.
- **Rails over Live Stream.** The Adalight receiver is pixel-only on purpose (the
  smallest sketch the app makes). Rails would need two level bytes after each Adalight
  frame's pixels (0-255, with a header flag so a plain receiver ignores them) and the
  receiver rendering them with the player's `_stereoVuRender`. Nobody has asked.

## Implementation rules

- Both sides render with the same code: `stereoVuMeter.ts` in the preview and
  `stereoVuMeterCpp.ts` in the sketch, with levels from `stereoLevels.ts`.
- Clocked chipsets use `leftClockPin` and `rightClockPin`, read only when the chipset is
  in `SPI_CHIPSETS`. The catalogue, manifest, retargeting and bus topology list them as
  LED-exclusive uses conditional on the chipset. Codegen emits
  `VU_LEFT_CLOCK_PIN_<id>`/`VU_RIGHT_CLOCK_PIN_<id>` and passes `clockPinMacro` to
  `fastledSetupCpp` per rail.
- Rails are independent: `leftLedCount` and `rightLedCount`, per-rail history and
  loops. Modes that read both levels on one rail (Stereo Balance, Center Burst) do so
  at that rail's resolution. The golden vectors keep an equal-length fixture, plus one
  unequal-pair step.
- Several fixtures per board: validation runs per node, pins collide per rail through
  the bus model, RAM and power sum over fixtures, and codegen keys state and
  controllers by fixture id. Every fixture reads the same stereo levels. Cost per extra
  fixture: two rails of pixels, a history (8 bytes per LED, only when it can show
  History Trail), about 48 bytes of state, two or four GPIOs, one more scheduled output.
- Wired Enabled and Brightness resolve wire, then field, in `stereoVuLevelExprs` for
  every generator. The slideshow and SD player read them through their control graph
  (`stereoVuControlInputs`). `stereoVuCanLight` answers whether a meter needs its Audio
  wire and pins checked: a wired Enabled counts as on. Power counts both rails whatever
  Enabled says, as it does an LED output.
- The fixtures on a board share one renderer, `_stereoVuRender`, built for the union of
  modes they can reach (`stereoVuNeeds`). Only reached modes get an arm in `_vuPixel`;
  history arrays, palette, peak hold, beat glow and the shuffle table are carried only
  when a reached mode or policy reads them.
- History steps at 30 a second as in the preview; elapsed milliseconds are counted in
  thirtieths so no remainder is lost (a 33 ms period ran about 1% fast).
