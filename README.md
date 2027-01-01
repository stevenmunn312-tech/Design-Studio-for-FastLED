# Design Studio for FastLED

## Build LED worlds visually. Ship them as real FastLED firmware.

Design Studio for FastLED is a live, node-based creative environment for LED strings, matrices, rings, corkscrew installations, and tiled panels. Connect patterns, palettes, signals, effects, audio analysis, and hardware output; watch the result move instantly; then generate or upload the same design as FastLED C++.

**Version 1.3 · 240 modules · included patterns · Windows, macOS, and Linux packaging · MIT core**

[Releases](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/releases) · [Run from source](#run-from-source) · [Help test hardware](#help-test-hardware)

![A Field Transform patch running in Design Studio for FastLED: three noise fields bend one image, shown live on a 16×16 LED matrix](docs/images/readme/design-studio-overview.webp)

## What's new in 1.3

- **Design your own phone page.** Lay out a Web Remote in the screen designer, with live readings, dials and up to 32 controls, and check it in Phone preview.
- **Home Assistant (experimental).** An ESP32 appears as a light whose effects can be your show's patterns.
- **Wireless updates (experimental).** Upload to an ESP32 or ESP8266 over your own Wi-Fi after the first USB upload.
- **Export PlatformIO (experimental).** Download a design as a project with every library pinned.
- **Auto Change and Pattern Set Switch.** Hold a show on one pattern until you change it, or swap between two collections.
- **Five starters** for touch screen, IR remote, phone and ESP-NOW control, and many more settings that take a wire.
- **Clocked LED strips in the Build Diagram** (APA102, SK9822, HD107), and two more chipsets, SK6822 and APA106.
- **Better bundled patterns.** Many are retuned or rebuilt under the same names, with a clearer response to music.
- **About 300 fixes** across the preview, shows, uploads and boards, and smaller sketches.

The [changelog](CHANGELOG.md) has the full list. Projects, patterns and share links made in 1.0 or later open in every later version. Work saved before 1.0 may use node names that no longer exist; see [Versioning and releases](docs/release/versioning-and-releases.md).

## From idea to LEDs—without breaking your flow

| Create | See | Perform | Deploy |
| --- | --- | --- | --- |
| Build with typed, color-coded nodes instead of starting from a blank sketch. | Preview the complete LED output and individual nodes while you edit. | Run full-screen visuals, audio-reactive patterns, and generative shows. | Generate C++, flash a controller, or stream live frames over USB. |

What makes the Studio useful:

- **Immediate visual feedback.** Adjust a speed, palette, blend, field, or particle control and see the result now.
- **A deep creative toolbox.** Choose from 240 modules spanning patterns, simulations, color, fields, effects, audio, logic, show control, hardware input, and output.
- **Preview-to-firmware parity.** The graph evaluator and C++ generator are designed together so the hardware result follows what you authored.
- **Reusable creative building blocks.** Turn any patch into a Group, save it to the Pattern Library, organize it into shelves, and reuse it in future shows.
- **A real performance workflow.** Stage view, the Control Deck, music transport, spectrum views, transitions, and beat-driven particles turn patches into playable visuals.
- **A hardware workbench, not a hidden settings popup.** Choose the exact board, add the parts you actually own, inspect board-aware pin assignments, and see the rig at a shared physical scale on its own **Hardware** tab, beside the **Graph** where its signals flow.
- **Hardware-aware guardrails.** The Checks drawer, filtered GPIO pickers, wiring diagnostics, board compatibility checks, power warnings, and measured flash/RAM capacity catch problems before upload.
- **A plan for the physical build.** The Build Diagram turns the graph into wiring: a scale controller with its real pin map, power distribution and fuses, exportable parts and connection lists, and printable assembly sheets.
- **Shareable results.** Record the preview as a PNG, GIF, or WebM clip straight from the workspace.
- **Your work stays portable.** Use named projects, Project Files, share links, recovery snapshots, and standalone `.ino` and PlatformIO project exports.

## Start with a spark, not an empty canvas

The Start Gallery includes guided starters for Juggle, FastLED’s DemoReel100, Fire, scrolling text, live audio, field warping, generative shows, music-synced SD playback, pattern slideshows, and two where the physical controls are already wired — a knob and button dimming an LED output, and an encoder stepping through a slideshow. Five more control the LEDs from a custom touch screen, a handheld IR remote, a phone page over Wi-Fi, a phone page that runs a whole pattern show, and a second board over ESP-NOW. Each starter arrives with an editable Comment node explaining what to try next.

![The full-screen Start Gallery with beginner, audio, field, and show templates](docs/images/readme/design-studio-start-gallery.webp)

Most starters are deliberately simple: a pattern flows into an LED output. Change a few controls, splice an effect directly into the wire, and the preview responds immediately. The control starters add one more idea — that a button or knob on the bench reaches the fixture along an ordinary visible cable.

| Build and preview a patch | Browse and collect reusable patterns |
| --- | --- |
| ![A Fire 2012 patch driving an LED Matrix](docs/images/readme/design-studio-patch.webp) | ![The Pattern Library open beside a live Field Transform patch](docs/images/readme/design-studio-pattern-library.webp) |

## Put the visuals center stage

Press **Stage View** or **F10** to turn the workspace into a clean operator view. The output matrix becomes the focus while spectrum, transport, frame rate, memory, and signal state remain visible. Toggle the 3D presentation, cycle spectrum styles, or press **Esc** to return to the editor.

![Stage View showing a full-screen live matrix and performance controls](docs/images/readme/design-studio-stage.webp)

## Get started

### Microsoft Store (Windows)

Install [Design Studio for FastLED from the Microsoft Store](https://apps.microsoft.com/detail/9NS90B1TWTC9). The Store signs the package and installs updates itself. A new version can reach the Store later than GitHub.

### Portable desktop packages

Check [GitHub Releases](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/releases) for an archive for your operating system. Extract it and launch **Design Studio for FastLED** (`Design Studio for FastLED.exe` on Windows).

The portable package is designed to include the Studio, local upload helper, `fbuild`, and `esptool`, so users do not need to install Node.js or Python. Keep the launcher open while using USB upload, local project files, and disk-backed Pattern Library features. See [Desktop distribution](docs/release/desktop-distribution.md) for packaging status and limitations.

> The portable archives are not code-signed or notarized. Only run archives downloaded from this repository’s official release page. See [Security messages](#security-and-privacy) below.

### Run from source

Follow [development setup](docs/getting-started/development-setup.md) for the
source checkout, Node.js requirements and platform launchers.
Use [upload-helper setup](docs/getting-started/upload-helper.md) for Python,
build engines and USB upload.

Browser authoring, preview and code export work without the helper. Compile,
USB upload, serial monitoring, Live Stream, native file dialogs and disk-backed
sync require it.

## Your first five minutes

For the complete starter-to-upload walkthrough, see [Your first project](docs/getting-started/first-project.md).

1. Choose **Start with Juggle** or open **✦ Start** and pick a guided patch.
2. Read the graph from left to right. Sources create signals or pixels; effects transform them; **LED Output** is the destination.
3. Change a speed, palette, particle style, or effect amount and watch the preview react.
4. Open the **Hardware** tab when you want to change the board, inputs, storage, audio output, or LED fixture; parts come from its **Hardware shelf**. Use the Node Library—or drag a wire onto empty canvas—for signal-processing and pattern nodes.
5. Press **? Help** for the hardware-workbench guide, shortcuts, upload guidance, illustrated examples, and searchable documentation for every module.

For an even faster experiment, use the sidebar’s **Quick recipes**: *Live spectrum*, *Beat colour jump*, and *Percussion trails* place complete audio-reactive chains on the canvas with a tutorial note.

## Three ways to create

### Design one patch

```text
Pattern → signals / palettes / effects → LED Output → LEDs
```

This is the shortest route from an idea to hardware. Every frame-producing pattern can run alone or flow through a chain of transforms, masks, feedback, fields, and color tools.

### Build a generative show

```text
Pattern → Group → Pattern Library → Pattern Collection ─┐
Buttons / knobs → Player Controls ──────────────────────┼→ Music Player → LED Output → LEDs
Player Particles ───────────────────────────────────────┘
```

Save finished patterns as reusable Groups, collect the ones you want, and let Music Player choose timing and transitions while the decoder supplies live audio. Weight a collection entry, tag it calm, lively or peak, and choose whether it restarts or resumes. Sequence order on the Music Player and the Pattern Slideshow loops steps you edit; with Beat Transitions on, a hold counts beats. Player Controls bundles physical play/pause, previous/next, volume, LED power, and brightness inputs into one Controls connection. Player Particles keeps the optional beat-overlay style, colour, randomisation, and intensity in a separate Particle FX connection. The preview and generated controller sketch share the same show structure.

### Author a music-synced SD show

```text
Music Library → Performance Generator → SD Card → LED Output
```

Analyze MP3s, generate a timed show, hand-edit it, audition it against the music, and package the player, show data, and tracks for SD-card playback. Open editor shows the show in lanes under the section bands, beat grid and energy envelope. Speed, brightness, energy and named inputs can ramp, and an edit locks that section so Regenerate keeps it. A Pattern Collection can provide the visual vocabulary.

> Music-synced SD shows are tested end to end on one ESP32-S3 build and are experimental on every other board. See the [support matrix](docs/release/beta-support-matrix.md) before planning a production installation.

## From preview to hardware

The workspace is four tabs, in the order the work is done — **Hardware**, **Graph**, **Upload**, and **Build Diagram** — and it deliberately separates the physical rig from its signal flow:

- The **Hardware** tab owns the exact board and the parts attached to it. Use its **Hardware shelf** for microphones, controls, sensors, power supplies, battery packs and pack electronics, power converters, storage, audio hardware, and LED outputs.
- Click a physical part to inspect its module identity and wiring. Pin pickers filter for suitable free GPIOs, call out conflicts and caution pins, and still allow an intentional custom GPIO.
- The **Graph** tab owns connections. Signal-carrying hardware appears there as a node; Board, SD Card, and amplifier/DAC stay on the Hardware tab only because they carry configuration rather than graph data.
- The LED output node owns dimensions, frame routing, physical layout, color correction, and supersampling. The Board owns controller-wide brightness, power cap, overclock, PSRAM policy, and serial route.

![The Hardware tab: the parts shelf beside an ESP32 board wired to buttons, an OLED, a microSD module, an I2S amplifier and an LED matrix at true scale](docs/images/readme/design-studio-hardware.webp)

Changing boards retargets only pins Studio assigned; hand-picked pins are remembered per board. Use the board’s pinout button to verify headers, and open the **Build Diagram** tab when you need the full pin-level assembly and power plan rather than the Hardware tab's overview.

Open the **Upload** tab for readiness, capacity, firmware actions, diagnostics, live streaming, and its embedded Output/Serial console. Choose the workflow that fits the moment:

- **Upload** — compile and flash a standalone FastLED sketch.
- **Re-upload last sketch** — resend the current project’s last upload without regenerating it.
- **Upload over the network** (experimental) — with **Wireless updates** on in the Board’s Network settings, an ESP32 or ESP8266 takes later uploads over your own Wi-Fi. The first one goes over USB.
- **Flash Blink** — blink the board’s built-in LED and count on the serial port, with no library, wiring or project involved, to show whether the build tools, cable, port and board work.
- **Flash Wiring Test** — verify color order, brightness, orientation, tiles, and physical pixel order before the graph is finished.
- **Flash Stream Receiver + Live Stream** — flash once, then send live preview frames over USB without recompiling after every edit.
- **View Code / Export `.ino`** — inspect, modify, or build the generated sketch yourself.
- **Export PlatformIO** (experimental) — download the sketch as a PlatformIO project for the selected board: `platformio.ini`, the sketch under `src/`, and each library pinned to the release the sketch was generated against. It needs no build tools here.
- **Upload show to SD** — provision the separate music-synced playback workflow.

The Checks drawer under the canvas continuously explains incomplete wiring, pin conflicts, output power, controller compatibility, show structure, and memory pressure. **Check capacity** performs a real compile-only check against the selected board and reports measured flash/RAM use when the toolchain can provide it.

Projects with an IR receiver pin Arduino-IRremote 4.7.1. The local helper installs or vendors that exact version only when an IR sketch is built; IR-free sketches do not acquire the dependency. An exported `.ino` includes the matching `arduino-cli lib install IRremote@4.7.1` instruction. Checks blocks unsupported selected boards and invalid learned-key or Step Value mappings before upload or export.

When it is time to build the rig rather than the patch, switch to the **Build Diagram** tab for a physical wiring workspace derived from the same graph: the selected controller drawn to scale with its real pin map, power distribution and fuse blocks, a parts list and connection list you can export as CSV, and printable assembly sheets.

## Pattern Library

The Pattern Library turns good experiments into a personal visual vocabulary:

- New saves and imports land in **New & Unsorted**.
- **Standard** and **Audio Reactive** are built-in shelves with curated patterns. Their contents grow with releases.
- **Scan patterns** adds a Studio Score judged against what each pattern is for, alongside your own 1–5 star rating. Sort or filter a collection by either.
- Create your own shelves, drag patterns between them, and remove a shelf without deleting its contents.
- Click or drag a pattern onto the canvas, or drop it directly into a Pattern Collection.
- With the local helper running, personal patterns are mirrored as shareable JSON files in `Documents/Design Studio for FastLED/My Patterns`.

Built-in patterns are immutable examples. Your own patterns remain yours to rename, organize, share, remix, and delete.

## Feature map

<details>
<summary><strong>Show all 240 modules by category</strong></summary>

- **Inputs:** Audio, Microphone, Line In, Button, Touch Button, Touch Screen, IR Remote, Web Remote, Home Assistant, Potentiometer, Encoder, Motion Sensor, Digital Sensor, Analog Sensor, Presence Sensor, Light Sensor, Environment Sensor, Temperature Probe, Distance Sensor, Joystick, Keypad, Touch Pad, Accel & Gyro, Power Monitor, DMX / Art-Net, DDP Input, ESP-NOW Input, Clock, MIDI
- **Audio:** FFT Analyzer, Beat Detect, Percussion Detect, Audio Features, Vibe, Song Structure, Pitch Detect, Audio → Hue, Frequency Band, Stereo Levels, Beat Phase
- **Signals:** Time, Interval, Random, Noise LFO, Envelope, Wave, Tempo Clock, Timer, Schedule Trigger, DMX Channel
- **Math & Logic:** Constant, Math, Clamp, Map Range, Step Value, Ease, Function, Expression, Smooth, Sample & Hold, Switch, Not, Logic, Compare, Trigger, Text Value, Format Number, Format Date/Time
- **Color:** Color, Hue Cycle, HSV → RGB, RGB → HSV, Adjust Color, Color Temperature, Heat Color, Gradient Sampler, Palette Sampler, Palette Sweep, Palette Selector, Custom Palette, Harmony Palette, Palette from Image, Poline Palette, Blend Palettes, Palette Transform, Palette Bank
- **Patterns:** Solid Color, Text, Clock Display, Line, Shape, Gauge, SD Video, Path, Fourier Epicycles, 3D Wireframe, Gradient Frame, Palette Gradient, Polar Gradient, Image, Noise, Plasma, Rainbow, Pride 2015, Pacifica, TwinkleFox, Scanner, Theater Chase, Color Wipe, Breathe, Confetti, Candle, Lightning, Sunrise, TV Simulator, Digital Rain, Juggle, Radial Burst, Spiral, Blobs, Fire, Particles, Formula Points, Flow Field, Starfield, String Particles, Network Ripple, Boids, Reaction Diffusion, Game of Life, Level Meter, Spectrum Visualizer, Waveform, Bass Pulse, Bass Rings, Midrange Waves, Midrange Bloom, Treble Sparks, Treble Prism, Audio Cascade, Beat Flash, Dance Flash, Kick Shock, Vocal Aurora, Beat Kaleidoscope, Spectra Mosaic, Percussion Blobs, Ember Pulse, Turbulent Bloom, Gravity Well, Rain Ripples, Hi-Hat Shards, Audio Flow, Color Trails, AnimARTrix, Formula Pattern, Code
- **Fields:** Field Formula, Field Noise, Slice Tiling, Truchet Tiles, Geometry Field, Wave Sim, Automaton, Fractal Field, Fluid, Turing Field, Gradient Field, Shape Field, Frame → Field, Field Math, Field Levels, Field Blur, Field Transform, Field Symmetry, Field → Frame
- **Effects:** Blur 2D, Blend, Mask, Glitter, Frame Transform, Brightness, Hue Shift, Gamma, Saturation, Array, Invert, Mirror, Trails, Frame Warp, Tile Symmetry, Frame Feedback, Frame Switch, Zones
- **Show:** Music Library, Pattern Collection, Pattern Set Switch, Transition Pool, Music Player, Pattern Slideshow, Player Controls, Player Particles, Song Info, Crossfade Cycle, Transition, Performance Generator, SD Card
- **Output:** 7-Segment Display, Amplifier, Board, Buzzer, Cooling Fan, Darlington Driver, DFPlayer Mini, DMX Fixture, Frame Stream, LED Matrix, Master Speed, OLED Display, Power Amplifier, Power Switch, PWM Driver, Relay Module, Stereo VU Meter, TFT Display
- **Hardware:** Clock Module, Ethernet, DMX Transceiver, MIDI Interface, Power Supply, Contactor, DC-DC Converter, Battery Pack, Pack Electronics, USB-C PD Trigger, GPIO Expander, ADC Expander, I2C Multiplexer
- **Tools:** Comment, Debug

</details>

<details>
<summary><strong>Advanced and experimental workflows</strong></summary>

- **Audio reactive:** live microphone and PCM1802 line-in analysis, FFT bands, beat/percussion features, audio-driven color and pattern nodes, on-device I2S MEMS microphone support (INMP441, ICS-43434, or a generic MSM261-class board), and decoded-PCM analysis for SD-player collection shows.
- **Phone page:** the Web Remote serves controls to a phone over the board’s Wi-Fi, as a list or as a page laid out in the screen designer. A designed page can show up to 16 live readings from the graph, including a slideshow’s pattern and an SD player’s song; a Spectrum works in normal sketches only. Designed pages and live items are experimental; see the [beta matrix](docs/release/beta-support-matrix.md#experimental-until-validated).
- **IR remote control:** learn named keys from a demodulating receiver, use once or held-repeat events for actions, and route increment/decrement/reset keys through Step Value to drive an exposed numeric property. Separate remote On and Off keys connect directly to Toggle’s On and Off inputs; its Out feeds the LED output’s Enabled input and remembers the state between presses. IR hardware support remains experimental; use the [Hardware guide](docs/user/hardware-workbench.md#add-an-ir-remote-receiver) and [beta matrix](docs/release/beta-support-matrix.md#experimental-until-validated) before choosing a board or receiver.
- **Fields and simulations:** scalar-field math, Slice and Truchet tilings, warping and wallpaper symmetry, multi-scale Turing fields, reaction diffusion with named presets, Fourier epicycles, Game of Life, particles, flow fields, boids, feedback, trails, image palettes, and custom formulas.
- **Show control:** reusable pattern collections with weights and energy tags, 21 transition styles, beat-driven particles, section-aware music shows, lane editing with ramps and locked sections, looping sequences, and performance controls. Weighted picks, sequences and ramped shows remain experimental until a bench row exists; see the [beta matrix](docs/release/beta-support-matrix.md#experimental-until-validated).
- **Physical layouts:** strings, rings, unwrapped-cylinder corkscrew authoring, serpentine matrices, tiled panels, multiple outputs, and custom XY maps. Only the exact combinations recorded in the support matrix count as supported today.
- **ESP-NOW Input:** reads a 0–1 number that a sketch of your own broadcasts from another ESP board, with no router, and copies the code that sketch needs. Receive only, without sender checks, and experimental.
- **Home Assistant:** makes an ESP32 a light in Home Assistant over MQTT, found by MQTT discovery: power, brightness and an effect list you name. Wired into a Pattern Slideshow or Music Player, the effects are the show's patterns, so choosing one in Home Assistant plays it. The broker login stays on your computer, the link is unencrypted, and the node is experimental.
- **DMX, Art-Net, sACN and DDP:** Art-Net and sACN (E1.31) preview through the local helper plus Art-Net, sACN or DMX512 firmware paths; a DDP Input receives a frame from xLights, LedFx or WLED, and a Frame Stream sends one on by DDP or Adalight. Hardware validation has not yet been recorded, so all modes remain experimental.
- **Clock and schedules:** build-time, manual, NTP-backed, and battery-backed DS3231 clocks; time windows and scheduled triggers; digital/analog clock patterns. The DS3231 set/read/display path is validated on one classic ESP-32D DevKit v1 combination; other clock paths and boards remain experimental.

</details>

## Projects, files, and sharing

- **Project** — the everyday named, autosaved workspace.
- **Project File** — a portable full workspace created with **Save Project File As**.
- **Share Link** — a URL containing the workspace.
- **Recovery Snapshot** — a recent browser-local restore point.
- **Pattern** — a reusable saved Group in the Pattern Library.
- **Library bundle** — patterns, palettes and pattern collections shared as a `.fastled-*.json` file, pasted JSON or a `#library=` link; it adds to your library and canvas rather than replacing a project. See [library sharing](docs/design/library-sharing.md).

Everything that ships with Studio, and everything you make on your own computer, is trusted. A share link, file or pattern made on another computer can carry Formula/Code nodes or an Art-Net listener that Studio hasn't run on yours before; only those parts wait until you choose **Trust it**, and everything else runs normally. Studio remembers what you trust on that computer, for every project, so the same code is never asked about twice. Upload still asks first while something is untrusted, since generated firmware runs on your board with no sandbox around it.

## Supported hardware

The builds below are supported, each tested end to end on real hardware for the paths it names. Start from one of them with confidence:

| Board and LEDs | Validated paths |
| --- | --- |
| ESP32-S3 · 16×16 WS2812B serpentine matrix · Windows 11 / Chrome · `fbuild` | Normal upload, Flash Wiring Test, sustained Live Stream, generative show, and an INMP441 audio-reactive show |
| ESP8266 · 10×1 WS2812B strip · Windows 11 / Chrome · `arduino-cli` | Normal upload, Flash Wiring Test, and Live Stream |
| Classic ESP32 Generic DevKit 38-pin · 16×16 WS2812B matrix · Windows 11 / Chrome · `fbuild` 2.5.16 | Normal live-graph upload |
| Classic ESP-32D DevKit v1 30-pin · DS3231 · WS2812B matrix · Windows 11 / Chrome · `fbuild` | Set RTC from Studio, read it in firmware, and render Clock Display |
| ESP32-S3 with OPI PSRAM · 60×1 and 65×1 WS2812B strings · Windows 11 / Chrome · `fbuild` 2.5.18 | Normal upload and Live Stream, with and without an INMP441 microphone driving the audio response |
| ESP32-S3 N16R8 with OPI PSRAM · microSD · MAX98357A · 16×16 WS2812B matrix · Windows 11 / Chrome · `fbuild` 2.5.18 | Music-synced SD show: card provisioning, player upload, clean audio and lighting in sync through a whole track |
| ESP32-S3 · microSD · MAX98357A · 16×16 matrix plus a Stereo VU Meter pair · Windows 11 / Chrome · `fbuild` 2.5.21 | SD Music Player with all twelve VU visualizations, a fifteen-minute soak and power draw at the cap |
| ESP32-S3 N16R8 · LDR light sensor · 32×1 WS2812B string · Windows 11 / Chrome · `fbuild` 2.5.21 | Light Sensor driving LED brightness |
| ESP32-S3 · rotary encoder · ST7789 panel · 16×16 matrix · Windows 11 / Chrome · `arduino-cli` | Encoder choosing the slideshow pattern, with the panel naming it |

The full, dated list, including the displays tested on the ESP32-S3, is the [support matrix](docs/release/beta-support-matrix.md). These builds were recorded between June and September 2026 on earlier engine versions. Every other board family (ESP32-C3, C6 and S2, RP2040, Teensy, AVR, SAMD, STM32, nRF52, UNO R4) compiles but is experimental, as are other parts and layouts: they are built to work, but this project hasn't bench-tested them yet. If something doesn't behave the way you expect, please [open a GitHub issue](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues): if it's a bug we'll fix it, and your build may join the tested list.

## Help test hardware

Real hardware reports are the fastest way to grow the list of tested builds. The Upload tab's **Share a report…** button prepares one and shows exactly what will be copied or downloaded; nothing is submitted automatically.

Useful reports include:

- operating system and Design Studio for FastLED version;
- exact board, LED chipset, dimensions, color order, pins, layout, and power arrangement;
- build engine and the path tested—compile, upload, Wiring Test, Live Stream, microphone, or SD playback;
- whether the preview matched the physical LEDs;
- the generated report plus a focused log tail, photo, or short video.

Read the [Hardware validation guide](docs/release/beta-hardware-validation.md), then open a [GitHub issue](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues). Never include Wi-Fi credentials, private project data, or unrelated logs.

> LED installations can draw substantial current. Use a correctly rated power supply, fuse and inject power where required, connect grounds correctly, and never power a large LED load through a microcontroller regulator or USB connector.

## Security and privacy

- **Unsigned portable packages:** Windows SmartScreen or macOS Gatekeeper may warn because the portable archives are not signed or notarized. Only make a one-time exception for an archive you intentionally downloaded from this repository’s release page; do not disable operating-system protections globally.
- **Microphone:** audio-reactive preview requires browser permission. Denying it simply leaves live audio nodes inactive.
- **Local helper:** USB upload, streaming, native file dialogs, and disk-backed project/pattern sync use a localhost service on your machine.
- **Network credentials:** Art-Net and NTP credentials stay in browser-local storage and are excluded from projects and share links. Generated network-enabled firmware necessarily embeds them in plain text, so treat exported `.ino` files and PlatformIO projects accordingly.
- **Art-Net preview:** the helper opens a local-network UDP listener only while an Art-Net input is active **and** the workspace is trusted. The port to listen on is stored in the graph, so an untrusted project cannot open a socket on your machine before you have looked at it.

Read [PRIVACY.md](PRIVACY.md) for the privacy policy: the app collects nothing, and sends nothing to the developer unless you choose to share a pattern on the community site. Read [SECURITY.md](SECURITY.md) for the security policy and private vulnerability-reporting process.

## Browser and desktop scope

- Designed for desktop at `1440 × 900`; supported minimum `1280 × 720`.
- Modern ES2022-capable Chromium, Firefox, and Safari can author and preview; exact tested combinations are listed in the support matrix.
- The installable PWA can reopen core authoring and preview offline after its first successful load.
- Upload, Live Stream, device discovery, native file dialogs, and disk-backed sync require the local helper on the same machine.

## Development

```bash
npm run dev            # local development server
npm run lint           # ESLint
npm test               # Vitest
npm run build          # type-check + production build
npm run preview        # serve the production build
npm run package:desktop
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for bug reports, development conventions, pull requests, and hardware validation. The [documentation index](docs/index.md) covers architecture, feature design, API reference, plans and validation evidence.

## Credits and licensing

Design Studio for FastLED’s core is MIT licensed. See [LICENSE](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md), and the [changelog](CHANGELOG.md).

**Color Trails** is adapted from prototype work by [Stefan Petrick](https://github.com/StefanPetrick), creator of [AnimARTrix](https://github.com/StefanPetrick/animartrix). The separately licensed **AnimARTrix** integration preserves Stefan’s credit and CC BY-NC-SA 4.0 terms in [its license](src/animartrix/LICENSE.md).

Design Studio for FastLED is an independent community project. It generates code for the [FastLED](https://github.com/FastLED/FastLED) library but is not affiliated with, endorsed by, or sponsored by the FastLED project or its maintainers. “FastLED” is used only to describe compatibility with that library.

Release references: [support matrix](docs/release/beta-support-matrix.md) · [supported-platform policy](docs/release/supported-platform-policy.md) · [versioning and releases](docs/release/versioning-and-releases.md) · [desktop distribution](docs/release/desktop-distribution.md)
