# Changelog

All notable changes to this project should be documented in this file.

The format is based on Keep a Changelog and the project uses semantic
versioning. 1.0.0 is the first stable release: its save format is the
compatibility baseline, so a later version opens every v1 project, pattern and
share link, migrating it where a shape has changed.

## [Unreleased]

### Added

- Five 3D transitions: **Cube Roll** turns the cube upward, **Split Flap** drops the top
  half like a departure board, **Page Turn** turns the right half like a book, **Tile
  Flip** flips square tiles in a wave, and **Spin Away** spins the old pattern off into
  the distance. Pick them on a Transition node, in a Transition Pool or on a show's
  timeline.
- Eight Player Particles styles: **galaxy**, **starburst**, **wave**, **heart**, **atom**,
  **bounce**, **lightning** and **cannons**. Random Style and the Performance Generator
  pick from them too, and a show's particle events can use them.

### Fixed

- **Add control…** dropped on Player Controls' Volume or Brightness makes a slider that
  starts at full. It made a button, which Checks then refused. Dropped on Pattern
  Selection it now says to use Previous Pattern and Next Pattern.
- **Upload** says **Preparing…** as soon as it is clicked. It showed
  nothing until a large project's sketch had been generated.

### Changed

- Home Assistant, ESP-NOW Input, designed Web Remote pages, wireless updates and Export
  PlatformIO are no longer labelled experimental: each has run on hardware.
- Live items on a designed Web Remote page are no longer labelled experimental on an
  ESP32. An ESP32-S3 and a classic ESP32 held 60 fps with two phones reading 16 of them.
  On an ESP8266 they stay experimental.

## [1.3.0] - 2027-01-02

1.3.0 adds control from a phone page, Home Assistant and a touch screen, wireless
updates, and a PlatformIO export. It retunes many of the bundled patterns and fixes
about 300 faults. Projects from 1.0 and later open unchanged. New hardware and network
features are experimental until the [support matrix](docs/release/beta-support-matrix.md)
says otherwise.

### Added

- The Build Diagram plans **clocked LED strips** (APA102, SK9822 and HD107): the clock
  wire runs beside the data wire through its own level-shifter channel and 330 ohm
  resistor, on the sheet, the printed pages, the connection list and the parts list.
  They were listed as unsupported before.
- **SK6822** and **APA106** chipsets on the LED output and the Stereo VU Meter.
- Five Start Gallery starters for controlling LEDs without a wired knob:
  **Touch Screen Control** (a three-screen touch panel with dials for a pattern's
  shape, a palette picker, and the LEDs' power and brightness),
  **IR Remote** (the kit remote stepping patterns, dimming and blacking out),
  **Web Remote** (a designed phone page for a campfire, with dials, sliders, a
  palette picker and live readings),
  **Web Remote Show** (a phone page running a pattern show, with the pattern's name,
  step buttons and an Auto Change switch) and
  **ESP-NOW Dimmer** (a second board dimming the LEDs by radio). The screen and
  phone starters open with their controls already made and wired.
- Two sensor parts come with the app, so Digital Sensor and Analog Sensor work
  with no download: the **Omron SS-01GL lever microswitch** and the **DFRobot
  capacitive soil moisture sensor** (SEN0193). The two nodes' Help examples use
  them, so the example's toggle and slider work. They read "unavailable" before.
- **Find address** on the Web Remote node shows the board's address as a number, for a
  phone that cannot open the `.local` name, such as one running the hotspot.
- **Auto Change** on Pattern Slideshow and Music Player. Turn it off and the show
  stays on one pattern until a button, encoder, IR remote, Web Remote, touch screen
  or Home Assistant changes it. The node then shows its Previous Pattern and Next
  Pattern inputs, the hold, beat and pacing settings are greyed and keep their
  values, and Checks warns when no control is connected. Auto Change is also an
  input, so a Web Remote toggle or a switch can turn it on and off as the show runs.
- The Pattern Browser on a touch screen or phone page has an **Alignment**
  setting: left, center or right.
- **Pattern Set Switch** gives a Pattern Slideshow two Pattern Collections and
  swaps between them from a button or switch.
- **Home Assistant** (experimental) makes an ESP32 a light in Home Assistant over
  MQTT, found by MQTT discovery: power, brightness and an effect list you name,
  each wired wherever the design needs it. Wire its Controls into a Pattern
  Slideshow or a Music Player and the effects are that show's patterns: choose
  one in Home Assistant to play it, and Home Assistant shows the pattern playing
  as the show moves on. The broker's address and login are kept on this computer
  with the Wi-Fi, never in the project or a share link. The link to the broker is
  unencrypted, and the light has no colour control.
- **Wireless updates** (experimental) upload to an ESP32 or ESP8266 over your own
  network, for a board that is awkward to reach with a cable. Turn it on in the
  Board's Network settings, upload once over USB, then choose **Over the network**
  as the port. Normal sketches, slideshows and the Music Player all take updates,
  the LEDs go dark while one arrives, and a failed transfer keeps the old program.
  It is off by default and has its own password, kept on this computer and never
  in the project. The program crosses the network unencrypted with the Wi-Fi
  password inside it, so use it only on a network you trust.
- A Pattern Slideshow's **Audio Reactive** can be wired, so a Toggle switches the
  patterns between listening and ignoring the music while the show runs, in the
  preview and on the board. Drop the wire on the row, or use **Expose input…**.
- Switches that change the picture or the show can be wired, in the preview and on
  the board. A Pattern Slideshow and a Music Player take a wire on **Beat
  Transitions**, **Energy Pacing** and **Dwells & Bursts**. So do 26 pattern, field,
  palette and frame switches, such as Flip, Wrap, Filled, Mirror's Glow and each
  zone's Enabled, and a 7-segment display's colon.
- The Stereo VU Meter's **Enabled** and **Brightness** can be wired, so a Toggle
  switches the rails and a knob dims them, in the preview and on the board.
- **Export PlatformIO** (experimental), on the Upload tab beside Export .ino,
  downloads the design as a PlatformIO project for the selected board:
  `platformio.ini`, the sketch, and each library pinned to the release the
  sketch was generated against. The platform is pinned too, so a project
  builds the same way later. Unzip it and run `pio run`. It needs no build
  tools here. ESP32 boards use the Arduino core this app builds with, which
  needs PlatformIO Core 6.2.0 or newer. Ten boards have no PlatformIO project,
  the Raspberry Pi Pico family among them; there the button says why and
  Export .ino still works.
- The Web Remote node has a **Copy** button beside its address.
- The Web Remote has a **Dial** control: a ring on the phone page that you drag
  up and down or step with the arrow keys. Like a Slider, it can travel its
  range linearly or logarithmically.
- A Web Remote now holds up to **32 controls** (it held 16). With more than
  eight, the node shows only the wired ones, and **Show … unwired** brings back
  the rest.
- **Design page** on a Web Remote lays out its phone page in the screen designer:
  controls placed where you want them, several screens, themes and backgrounds,
  icons, text and containers. **Phone preview** shows the page the board will
  serve. A page can be up to 64 KB on an ESP32 and 32 KB on an ESP8266.
- A designed Web Remote page shows **live items** (experimental): readouts,
  timecodes, bars, meters, gauges, charts, a Spectrum, status lights, swatches, a
  Pattern Browser and wired or bound text, up to 16 on a page with one Spectrum.
  A slideshow can show its pattern's name, place and count, and an SD player
  its song and pattern too. A Spectrum works in normal sketches only.
- With several boards, a Pattern Slideshow or Music Player shown on another
  board's Web Remote now stays on the board whose LEDs it drives.
- An older version of the app that opens a project drops a Web Remote's page
  design, keeps only its first 16 controls, and drops every Dial with its wire.

### Changed

- Dragging a wire highlights only the settings it makes sense on, and only those
  take it. An on/off wire no longer drops on a number such as Min Time, and a number
  no longer drops on a switch. An on/off wire still feeds a math node's value, so a
  Toggle through Smooth fades the LED brightness, now in slideshow and Music Player
  sketches too. Wires already in a project keep working.
- Generated sketches are smaller. A panel of 256 LEDs or fewer stores its wiring
  map in half the flash. Display fonts, seven-segment digits, the presence
  sensor's frame bytes and Slice Tiling's pattern bits no longer take RAM on
  AVR and ESP8266 boards. Tables, clock values and sampler code that a project
  does not use are left out.
- Rain Ripples, Percussion Blobs, Vocal Aurora, Plasma and Image do less work
  per pixel, with the same picture.
- The "1 unavailable" count on the Hardware shelf says, on hover, which parts
  it means and why each cannot be added.
- The save prompt shown before leaving a project says plainly what is unsaved
  and what opens next.
- The First project guide opens by itself the first time you start with Juggle
  from the Start Gallery. Close it and it stays closed; **File > First Project
  Guide** brings it back.
- Node settings read in sentence case ("Speed", "Set default"), on the canvas and
  in the Help node cards.
- The View menu's on/off settings have fixed names (Reduced motion, High
  contrast, UI effects, Signal dimming) with a tick when on, instead of a circle
  and a name that changed with the state.
- **Expose input…** on a node explains itself in a tooltip.
- Checks stops an upload when two Code nodes in one sketch, or in the patterns of
  one collection, declare the same name in **Global**. The sketch could not
  compile before; the card now names the clash and the nodes to rename it in.
- A power supply on one board can feed LED outputs on another. Each board is
  sized from its share of the supply, a wrong voltage is reported on every board
  that uses it, and a relay on another board counts as its switch.
- Pressing Next or Previous while a Sequence is mid-transition cuts to the new
  pattern in the preview, on the SD player and in the slideshow sketch alike.
- A mistyped static address, gateway, subnet or DNS now stops the upload; the
  sketch used to ignore it and take an address from the router without saying.
- Checks warns about a Wi-Fi name longer than 32 bytes and a password that is
  not empty, 8 to 63 characters, or 64 hex digits.
- A supply within 10% of the LEDs' voltage, such as 5.1 V for 5 V LEDs, is
  accepted; it used to raise the "can damage the LEDs" card.
- A group's Group Output can no longer be deleted, since nothing could put it back.
- Bundled audio patterns answer the music more cleanly. **Glass Rain Resonator**
  rises quickly with the bass and falls calmly, **Laser Monsoon Parade**'s prism
  follows the bass a little more closely, and **Cinder Storm**, **Polar Bloom**
  and **Ultraviolet Kaleido Pulse** pick out clearer beats.
- Forty bundled audio patterns are retuned or rebuilt under the same names, for
  clearer shapes, motion and response to the music:
  - For LED strings: **String Vocal Comet**, **String Snare Sprinkles**,
    **String Singing Candles**, **Aurora Echo Choir**, **Aurora Comet Foundry**,
    **Juggle After Dark** and **Mainstage Confetti Singularity**.
  - **Aurora Voice**, **Bass Furnace**, **Beat Temple**, **Cellular Percussion
    Grid**, **Chromafluid Cathedral**, **Chromasonic Vortex**, **Chromatic Orbit
    Reactor**, **Confetti Cannonade**, **Ember Mandala**, **Ember Storm**,
    **Fibonacci Spiral Drive**, **Fractal Voyage**, **Golden Ratio Cathedral**,
    **Harmonic Lantern Loom**, **Hyperspace Kick**, **Kaleido Bass
    Singularity**, **Kick Drum Wavefield**, **Midrange Bloom Cathedral**,
    **Morphing Neon River**, **Noctilucent Origami**, **Opal Resonance Basin**,
    **Percussion Symphony**, **Plasma Beat Lattice**, **Prism Storm**,
    **Prismatic Waterfall Cathedral**, **Radial Kick Halo**, **Reaction
    Bloom**, **Resonant Velvet**, **Shell and Vortex**, **Silk Attractor**,
    **Snare Rain**, **Spectra Mosaic Night** and **Spectral Field Vortex**.
- Thirty-one more bundled patterns are retuned. Fifteen audio patterns that
  flickered heavily now move with the loudness of the music instead of
  flashing: **Boid Thunder Flock**, **Harmonic Shard Array**, **Laser Monsoon
  Parade**, **Pacifica Whitecap Storm**, **Polar Wave Halo Engine**,
  **Psydance**, **Spiralus Percussion Shrine**, **String Bass Tide**, **String
  Meteor Pact**, **String Rhythm Ribbon**, **String Spectrum Conveyor**,
  **String Vocal Whitecaps**, **Turbulent Deep**, **Velvet Ink Choir** and
  **Vocal Gravity Veil**. Sixteen with smaller faults are tidied: **Heartline
  Tracer**, **Polar Bloom**, **Quiet Filigree**, **RGB Blob Thunder Garden**,
  **Roseglass Quietude**, **Strange Attractor Fog**, **String Confetti
  Sustain**, **String Drum Lanterns**, **String Lantern Chase**, **String
  Midrange Marble**, **String Quiet Song Jewels**, **Sunset Bloom Spectrum**,
  **Sunset Silk**, **Tidal Glass Meditation**, **Ultraviolet Lava Lamp** and
  **Wireframe Bass Cage**.
- Sixteen of those audio patterns move more in loud music, which had come out too
  calm: **Bass Furnace**, **Boid Thunder Flock**, **Fibonacci Spiral Drive**,
  **Harmonic Shard Array**, **Juggle After Dark**, **Midrange Bloom Cathedral**,
  **Morphing Neon River**, **Opal Resonance Basin**, **Psydance**, **Resonant
  Velvet**, **String Meteor Pact**, **String Midrange Marble**, **String Singing
  Candles**, **Tidal Glass Meditation**, **Turbulent Deep** and **Vocal Gravity
  Veil**. Their speed now reaches full at the loudness music has in a room.
- Twenty-one more audio patterns speed up with loud music as intended:
  **Aurora Voice**, **Beat Temple**, **Chromafluid Cathedral**, **Chromatic Orbit
  Reactor**, **Ember Mandala**, **Ember Storm**, **Laser Monsoon Parade**,
  **Pacifica Whitecap Storm**, **Plasma Beat Lattice**, **Polar Wave Halo
  Engine**, **Prismatic Waterfall Cathedral**, **Reaction Bloom**, **RGB Blob
  Thunder Garden**, **Spiralus Percussion Shrine**, **Strange Attractor Fog**,
  **String Bass Tide**, **String Rhythm Ribbon**, **String Spectrum Conveyor**,
  **String Vocal Whitecaps**, **Ultraviolet Lava Lamp** and **Velvet Ink Choir**.
- Eighteen bundled standard patterns are reworked under the same names:
  **Aurora Veil**, **Boreal Loom**, **Cathedral Glass**, **Celestial Weave**,
  **Cloud Chamber**, **Forest Cathedral**, **Ink Bloom**, **Moonpool Aviary**,
  **Mosslight Cloister**, **Paper Lantern Drift**, **Pearl Tissue**, **Petal
  Drift**, **Quiet Harbor**, **Spiral Bloom**, **String Candle Garland**,
  **String Candy Rain**, **String Moon Comet** and **String Rose Heartbeat**.
- **Confetti Cannonade** is no longer marked as displayed on a string, and
  **Fibonacci Spiral Drive**, **Cathedral Glass** and **Kaleido Reef** are no
  longer marked as displayed on a ring.
- The **Music-synced SD Show** starter and the show examples in Help open with a
  different set of patterns, taken from a freshly rated list of the
  highest-scoring audio patterns.

### Security

- Projects from older versions no longer keep the unused Wi-Fi name and password
  fields when opened or saved.
- A shared pattern now carries default values for the Home Assistant device
  name, the clock's time server and the Web Remote page title.
- Shared and exported patterns now carry only pattern nodes, without hardware
  parts, network settings or passwords, and project share links no longer
  include saved passwords.
- Formula names are checked against the known functions and constants before a
  formula is accepted.
- Help now says which actions wait for Run it on a project from someone else,
  and which download the sketch source without asking.
- A project file from somewhere else could carry text that ended up as code in
  the sketch Studio generated from it. The **Image** node now checks every
  stored pixel value and writes each one as a byte, and the **Code** node no
  longer lets a node's id leave its comment line.
- **Pattern Insights** asks before it runs a pattern whose Formula or Code node
  sits inside a nested group. It asked only when that node sat at the top
  level, so a nested one ran in the scan without the question.

### Fixed

- Help was read again in full against the app: wrong setting names, steps and
  descriptions are corrected, its pictures are redrawn, and every example can be
  wired by hand. The Light Sensor's **Max lux**, the Joystick's **Dead zone** and
  MIDI's **CC** now have proper names on their nodes.
- The Build Diagram draws a Stereo VU Meter's level shifter, 330 ohm resistors and
  clock wires, and its wrapped title no longer runs under the card above.
- A long song title in Cyrillic, Chinese or another non-Latin script no longer ends
  in a broken character on an SD, Bluetooth or radio player's screen, or on the
  radio's station page. It is cut on a whole character.
- A Music Player's or Performance Generator's LED output reports its wired
  **Brightness** and **Enabled** on a phone page, a custom screen and the LED Status
  screen. The board showed the output's own settings while the wires dimmed the LEDs.
- A very long pattern name ends the same way in the preview and on the board, on a
  fixed screen, a custom screen and a phone page. The preview cut it in other places.
- A small OLED or a fixed colour screen counts a name by its characters, as the preview
  does. The board counted bytes, so an accented or non-Latin name was cut too early
  and drew several `?` for one letter.
- A button, toggle or image with an icon can be dragged in the screen designer. Only
  its edges took hold; a press on the icon dragged a ghost of the picture.
- **Tidy** keeps a Web Remote left of what it controls when readings come back to its
  page. It was moved to the far right.
- Connecting a wire leaves a Web Remote where you put it. With a reading wired to its
  page, each new wire moved it right of the reading's source.
- An undo that cannot bring a wire back, because the phone page has no room among its
  16 live items, says so. The wire was left out without a word.
- The warning that a phone page is not served shows beside an upload error that has
  nothing to do with the page. It stayed hidden until that error was fixed.
- A second show on a board, shown on another board's screen, is refused by name.
  The screen showed the pattern of the show that board does run.
- A custom screen wired to a show, player or LED output that the sketch does not
  run stays blank, with a warning. It showed the song or pattern of the one the
  sketch does run.
- A **Pattern Slideshow** listening to a microphone or line input no longer drops to
  about 10 fps on a dual-core ESP32. Listening now runs on the second core, so it
  takes no time from the LEDs.
- **Render resolution** works on a Pattern Slideshow, a Music Player and a
  Performance Generator show. Half and 2x smooth showed in the preview but the board
  always rendered at Full.
- The LED Output preview follows a **Web Remote** as its controls move. It stayed
  on their starting values, so switching a wired Enabled on left it black.
- A Web Remote Toggle starts where the switch it is wired to is set, in the preview
  and on the board. It started off, so LEDs with Enabled wired came up dark. A
  saved project needs no rewiring.
- The preview starts the microphone for sound shown only on a touch screen, such
  as a Spectrum on a custom screen.
- A Dial on a custom screen draws its ring on the panel, with a round knob. The
  board drew no ring, and the preview drew a smaller dial than the design's.
- A control on a custom screen can set what feeds an LED output while that
  output's status shows on the same screen. Some of those sketches did not
  compile.
- A Button that changes the screen no longer shows as "sets nothing" in Checks or
  dimmed in the screen designer.
- Art on a Button with no text fills the button in the preview instead of being
  cropped, as it does on the board.
- A Pattern Slideshow with **Audio Reactive** off no longer reacts on the board.
  The preview ignored the microphone, but the sketch's audio patterns still heard it.
- Dragging the input end of a wire onto a setting whose socket is hidden moves the
  wire there. It used to unplug it.
- An Internet Radio Music Player with no stations on the node, taking them from the
  card or the phone page, now compiles. The sketch stopped at `RADIO_BUILTIN`.
- Export Binary with fbuild could hand out an older build, or fail, on a PC with
  Windows long paths off, which is the default.
- Uploading to an ESP32 DOIT DevKit V1 with Arduino CLI no longer stops with
  "invalid option 'PartitionScheme'".
- A starter opened as a new project takes pins for the board that project
  opens on. Parts such as a screen were given an ESP32-S3's pins while the
  project opened on the classic ESP32, which blocked the upload, and the
  starter's power cap was not set.
- The build helper could stop answering after a build or upload whose browser
  tab had closed or reloaded: tidying up that build could leave the helper
  waiting on itself. It no longer can.
- Typing a value into a property driven by a screen control you had not touched
  no longer counts as a touch, so a level on the screen's Controls wire stays
  idle until you move it.
- The preview now shows a screen control the way the board does when its Set
  input is not a finite number or is a true/false signal.
- A value sent to a screen slider or dial from the graph could go past the
  control's range in the preview, although the board held it inside; the preview
  now matches.
- A newly wired screen control could show a slightly different value from the
  board until reload; it now starts on the same value.
- The screen designer showed wired controls at a different position from the
  preview and the board; it now shows the value they will actually start at.
- Regenerating a show with a locked section no longer leaves the LEDs stuck
  part-way through a fade, or lit after the song ends.
- A song with only a few seconds of sound before it goes silent now fades the
  lights fully up and back down, instead of cutting out part-way through the
  fade-in.
- After reopening a project, a wired screen control in the preview now starts at
  the setting it controls, as it does on the board, instead of at its minimum.
- A Slider or Dial with its Maximum set below its Minimum no longer builds a
  sketch with reversed limits.
- A generated show no longer ends lit, or jumps to full brightness while
  opening, when a new section or buildup starts in its first or last five
  seconds.
- After a short silence near the start of a song, the LEDs now rejoin the
  opening fade instead of jumping to full brightness.
- Very short songs, and songs with a long silent intro, now fade up fully and
  back down to black.
- An ESP32-C61 on the port was named as an ESP32-C6; it is now named correctly,
  and uploading a C61 project to a different chip is caught before the build.
- Some ESP32-P4 boards were treated as having their own Wi-Fi; all P4 boards are
  now treated as having none.
- A Teensy or Pico 2 target with board options was read as a different chip,
  giving wrong LED driver and frame timing information.
- A screen control wired to two settings started at its default on the board; it
  now starts at the value of the first one you wired.
- A slider or dial whose Maximum equalled its Minimum read 0 on the board
  instead of that value.
- With a full station list, the Music Player now says why stations cannot be
  added.
- The encoder dial's tooltip now mentions its keyboard controls.
- A Music Player show of field-heavy patterns is no longer refused for memory it
  does not use. The memory estimate counted a buffer for every field and frame
  node, where the sketch lets buffers that are never in use together share one.
  It also now counts the particles and samples that nodes such as Boids,
  Starfield and Waveform keep. On a classic ESP32 a show within 8 KB of the
  board's limit is now refused, because the estimate can read a little low.
- The Music Player's memory check now counts patterns that use groups, and
  collections placed inside a group, so it no longer under-reports the memory a
  show needs.
- A board target with extra build options (such as PSRAM) is now recognised as
  the right ESP32 chip.
- ESP32-C2, C5, C61 and P4 boards are no longer treated as an original ESP32, so
  features only that chip has are no longer offered on them.
- Twelve bundled patterns stored settings outside their sliders' ranges; they
  are now in range, and none of them looks any different.
- A generated show for a track that starts with silence no longer lights the
  LEDs during the silence; its opening fade now begins when the sound does.
- A silence near the end of a track no longer cancels a generated show's closing
  fade, so the show still ends dark.
- A screen control wired to two inputs is no longer shown as doing nothing, and
  deleting it or its screen returns it to Connected instead of destroying it.
- Deleting down to one screen now warns that the wire into the panel's Screen
  input will be removed.
- Starts at now shows the value a screen control actually starts at when the
  stored number is outside its Minimum and Maximum.
- The preview sliders and encoder dial on input nodes can now be used from the
  keyboard.
- A button, keypad key or touch pad held in the preview no longer stays stuck
  down if you switch away while holding it.
- Importing a playlist now tells you how many stations were left out, either
  because the list is full or because the board cannot play them.
- Moving or adding a clip in the sequence editor can no longer stack two steps
  on the same start, where they took each other's settings.
- A generated show no longer lights the LEDs during a quiet break just because a
  new song section starts inside it.
- Pressing Enter, Space or Escape in the lane editor no longer selects or
  deselects the node behind it.
- Errors about splitting an LED output across data pins no longer call a string,
  ring or corkscrew "LED Matrix".
- The memory estimate now counts what is inside Group nodes on the canvas, so a
  sketch too big for the board is caught before building.
- A custom target such as the TinyS2 or TinyS3 is now recognised as its real
  chip instead of a classic ESP32.
- The Kick Drum Wavefield pattern's saved impulse now sits within its slider.
- A library that failed to download on the fbuild engine is no longer reported
  as your sketch not compiling; the build stops and says the download did not
  finish.
- The capacity check no longer says 'Compile failed' when the build engine could
  not install a board's tools; it says the board could not be set up.
- Setting the clock no longer resets the board as the port opens, which lost the
  time command.
- On Linux, a first run without python3-venv no longer leaves uploading disabled
  after the package is installed.
- Cancelling a board support install during its FastLED step no longer prints a
  FastLED failure line.
- Spectral Field Vortex now moves its warp in both directions; one of them had
  been frozen.
- Kick Drum Wavefield now splashes harder for harder drum hits.
- Ultraviolet Kaleido Pulse's speed now sits within its slider, so you can
  return to the shipped setting.
- Microphone levels no longer lag or stick when the app is busy.
- Switching board tabs no longer stops the microphone preview.
- With reduced motion on, pulsing buttons stay still instead of flickering.
- A workspace tab's "updated" highlight no longer stays on if you switch tabs
  quickly.
- The pattern picker now opens with the cursor in the search box.
- Cancelling a build while a library was installing no longer reports a failed
  install.
- An empty Text widget on a custom screen no longer shows the word "Text" on the
  board.
- A Toggle with a blank Off label now shows its On label.
- A shorted temperature probe wire is no longer read as a connected probe at 0
  C.
- Removing a phone-added radio station no longer makes the board start a
  different one after a reboot.
- Math on large typed whole numbers now gives the right answer on AVR boards.
- Text starting with "buf_" or "field_" now draws as typed in slideshows and
  Music Player pattern collections.
- Push transitions no longer leave a black line on the board at odd sizes.
- A resting Dolly transition no longer shows one pixel of the next pattern on
  the board.
- The preview now takes a tapped tempo when one button drives both Tap and Sync.
- Beat Phase no longer speeds up when each beat has a quick second hit.
- Focus selected on the Build Diagram now centres the part you selected.
- Printed wiring pages no longer cut sensor, button and knob pictures in half.
- The glow around lit parts on the Hardware bench now dims with the Board
  brightness.
- Removing a board's built-in screen now explains why it cannot be removed
  instead of doing nothing.
- View board pinout now works for a custom board that is not the first board.
- Wiring warnings now call an LED string, ring or corkscrew by its own name, not
  LED Matrix.
- A build with 5 V and 12 V outputs no longer adds their amps together under one
  voltage in the Build Diagram.
- The audio source switch now warns about one-I2S-port boards such as the LOLIN
  S2 Mini and XIAO ESP32C3.
- The memory check now counts patterns' grouped nodes, so an oversized show is
  caught before the build.
- Two SD Video clips that would overwrite each other on the card are now
  reported before upload.
- Preview buttons, keypad keys and touch pads now work from the keyboard with
  Space or Enter.
- Ordinary WebP pictures now load in browsers that cannot decode animations.
- A removed song can be added again by picking the same file.
- Pressing Enter on a full radio station list no longer throws away what you
  typed.
- Ctrl+G now groups with Caps Lock on.
- A slightly shaky click in the segment network editor now connects nodes
  instead of moving one.
- The Custom Size window now covers the screen instead of being squeezed into
  the node.
- Typing a minus sign or clearing a number field on a node no longer sets it to
  0.
- A DDP or DMX input removed while its listener was still starting no longer
  keeps listening.
- After dragging a section, transition length or ramp handle in the lane editor,
  the next click on an event now selects it.
- Arrow keys in the lane editor no longer also move the node behind the window.
- Editing a sequence now keeps each step's transition, values and tags with its
  step when you move, delete, copy or paste it, and arrow keys move beat-counted
  steps one beat.
- A song that ends in silence now stays dark, even if a new section starts
  during the silence.
- A new slider or dial no longer shows 0 under Starts at when it really starts
  at its Minimum.
- A half-typed position or size no longer jumps to the next widget you click on
  a screen design.
- After Undo, the screen Name field no longer keeps the undone name and re-
  applies it when you leave the field.
- Closing touch calibration during its upload no longer leaves the serial port
  held open.
- Fixed Transport button labels are no longer cut to a letter or two on small
  colour panels.
- A second control with the same template job that does nothing now gets a Graph
  Health card.
- On a design shown on two panels, wired controls are no longer captioned and
  reported as not connected.
- Deleting a screen now warns that the wires into its readings go too.
- Recorded GIFs now play at their real speed.
- View Code no longer downloads a sketch that Export would refuse.
- Uploads can no longer be started from View Code or the setup wizard during a
  capacity check.
- The Debug node now explains that parts on an external ADC or expander need the
  meter checks.
- Pattern Collection settings stay with their patterns when groups are pasted in
  under new ids.
- Removing a board also removes the key and MIDI bindings for its controls.
- A Web Remote slider touched without moving keeps following the board.
- A project passed through a computer without its music files keeps its song
  analysis.
- Key bindings can no longer be set on app shortcuts with Shift or other
  modifiers held.
- The capacity meter resumes once a workspace is trusted.
- A Debug run now stops and says so when the serial monitor closes.
- The serial monitor no longer shows disconnected after a quick restart.
- Opening a project file can no longer overwrite a different version already in
  the Projects folder.
- Help no longer says the preview receives only Art-Net; it receives Art-Net or
  sACN, and nothing in DMX512 mode.
- The DMX Transceiver help no longer tells you to send Art-Net to a DMX512 node,
  which never listens for it.
- The Temperature Probe example no longer turns cool water teal or violet
  instead of staying blue.
- With the fbuild engine, an upload that succeeded after retrying a busy port
  is no longer reported as failed.
- Rechecking an unchanged design that is too large now says so, with the sizes,
  instead of reporting 'Compile failed'.
- Cancel now stops a board support install or update completely, not just the
  current step.
- Closing the Windows app during a build now asks only once, and can no longer
  leave it running with no window.
- Restarting a board with a Touch Screen no longer snaps another board back to a
  slider's or toggle's start value.
- The connection schedule and its CSV now list the power wire for joysticks,
  displays, relay modules, sensors and other parts.
- The power limit is now set at 5 V when a 5 V Stereo VU Meter shares a build
  with a 12 V or 24 V LED output; it was set at the higher voltage, allowing far
  more power than intended.
- Battery runtime is no longer overstated, and the short-runtime warning no
  longer goes missing, when LED outputs run at different voltages.
- Printed signal-wiring pages no longer cut off the lower buttons on builds with
  more than four LED outputs.
- A control wired to something but not yet placed on the screen no longer stops
  the build.
- A Slider or Dial with a non-zero minimum and no start value now starts at its
  minimum on the board instead of reporting 0.
- A Step Control whose maximum is not on a whole step now sends and shows the
  same value on the board as in the preview.
- The preview of a Step Control, Slider or Dial no longer sends rounded values
  the board would never send.
- Degree signs and bullets from Text Value or Format Number now show on custom
  screens instead of "?".
- A second screen's transport or level control with the same role no longer does
  nothing with no way to wire it; its Touch output is now shown.
- Connect template controls no longer puts two wires into one input.
- Rotating a screen design no longer pushes a Container's contents out of it.
- The Clock layout no longer cuts the time and date to "12:..." on small colour
  panels.
- Clicking a widget in the screen editor no longer adds an undo step and loses
  Redo.
- Deleting a widget in a design shared by two panels now asks before removing
  the second panel's wires.
- Opening a project with an unavailable touch panel no longer deletes its Touch
  control wires.
- A Step Control with a minimum of 0.5 and a step of 1 no longer shows rounded
  values.
- The Music Player no longer replays the previous song's pattern change partway
  into the next song.
- A button or other signal wired to the Music Player's Beat input now fires
  Player Particles on the uploaded SD player, not only in the preview.
- Effects placed after a Pattern Slideshow now follow Master Speed on the board,
  as they do in the preview.
- The Music Player's Volume setting now takes effect, in the preview and on the
  uploaded player.
- A generated show for a song that fades out to silence no longer lights the
  LEDs again right at the end.
- Editing a sequence no longer turns the transition back to step 1 into a hard
  cut.
- Moving a step in the sequence editor no longer discards its transition, speed,
  brightness and energy.
- Arrow keys now nudge events in the show editor while Beat or Section snap is
  on.
- Seeking backwards during a Performance Generator show no longer freezes the
  time display and cursor.
- Live Stream to a HUB75 panel no longer dims the picture twice.
- In builds with no LED output, unconnected nodes are no longer compiled into
  the sketch, so a half-written Code node left on the canvas cannot break the
  upload.
- With a static IP and the DNS field left empty, the board now uses the gateway
  for DNS, so host names resolve.
- The preview no longer goes blank or stops updating after switching between a
  standalone Stereo VU and a matrix.
- Master Speed at 0 now freezes the preview completely.
- GIF and WebM exports made with a pattern group open now use the Board
  brightness and react to audio.
- Color Trails' rainbow border on an LED string now shows the whole palette on
  the board, not about half of it.
- Spectrum Visualizer and Waveform no longer freeze or slow in the preview when
  Master Speed is low.
- A radial Gradient Field on a long LED string now renders correctly on AVR
  boards.
- A Keypad's Digit no longer reads 1 in the preview before any key is pressed.
- Ring Gauge and String Particles no longer leave some ring LEDs dark on the
  board.
- A rotated Shape rectangle no longer has its corners cut off in the preview.
- Tempo Clock locked to a steady Sync or Tap pulse now keeps pulsing Beat and
  Bar.
- A changing wired Count no longer restarts Flow Field, Starfield or Boids in
  the preview.
- Beat Phase no longer stays stuck on a too-slow tempo after a sparse intro or a
  pause.
- DDP and network DMX input no longer stop reaching the preview when you leave
  the Graph tab.
- Deleting one of two DDP or DMX Input nodes no longer silences the other.
- A Power Converter on a board without the battery pack or PD trigger shows its
  source voltage field again.
- Button names can now contain spaces and be cleared before retyping.
- Escape in a Web Remote settings field now discards the edit instead of saving
  it.
- Dragging a pattern to empty canvas and picking Pattern Collection now adds the
  pattern to it.
- Ticking "set default" on one LED output no longer saves another output's
  settings.
- Typing a decimal such as 0.5 into a number-or-expression field keeps the
  point.
- The first project guide no longer reports blockers on a two-board project that
  Checks considers fine.
- The I2C address repair button now works when a second board already uses that
  address.
- Moving a line back to a full board no longer silently assigns GPIO 0.
- Unequal stereo VU rails now draw at their real relative lengths with every LED
  in its place.
- A button added on a second board now gets a pin that board actually has.
- HUB75 and Line In are no longer refused on named ESP32 boards such as the Nano
  ESP32 and Feather ESP32-S3.
- When an audio source switch blocks Upload, Checks now says why.
- Checks no longer says the LED output is missing when a Frame Stream or RGB
  strip is the output.
- Bare touch pads with low readings no longer get stuck as touched after slow
  temperature or humidity drift.
- Uploading a show to a Nano ESP32 no longer builds the player without PSRAM.
- With only one port detected, the port list no longer looks selected when it is
  not, which left Upload disabled.
- The serial monitor now stops when the port or board changes instead of showing
  the old board's output under the new port's name.
- After the LED test's Color Order repair, the Debug node no longer offers to
  change it straight back.
- Pointing a Debug node at another part now clears the previous part's readings.
- Two SD Video clips with similar file names no longer overwrite each other on
  the SD card.
- Library patterns containing nested groups are now scored and sized with the
  nested parts included.
- A share link copied during PANIC now carries your real brightness and control
  values, not the blackout.
- MIDI bindings no longer stop working after closing the Control Deck while it
  was listening.
- Adding a quick recipe inside a pattern group no longer creates a second LED
  output or broken wiring; the recipe is added to the main graph.
- Changing brightness during PANIC with a pattern group open no longer lights
  the output, and Restore keeps the new value.
- Disconnecting or re-routing a panel's Display wire now updates the Touch
  node's outputs straight away.
- Opening a project file that was copied into the Projects folder no longer
  fails to save or later duplicates it.
- Jumping to Hardware from Graph Health while editing a screen no longer hides
  the parts shelf and preview.
- A Sequence step's Speed, Energy, Brightness and named-input values changed the
  preview but never reached the board. Pattern Slideshow and Music Player
  sketches now play them, ramps included, for each pattern that has the matching
  Group Input. A value now holds from the last step that set it on the first
  pass too, as it always did on later passes, and a ramp keeps moving through a
  transition.
- The Sequence editor no longer offers a Palette lane. Neither the preview nor
  the board played a step's palette.
- Wiring test, stream receiver, SD player and slideshow builds left an 8-bit
  parallel colour panel blank, and could drive a backlight pin the panel does
  not have. They now drive the panel on its 8-bit bus and leave that pin alone.
- Touch on a resistive parallel panel did not work in wiring test, stream
  receiver and slideshow builds, which read pins that were never wired. Touch is
  now read from the panel itself.
- SD player and slideshow builds with a custom screen on a resistive parallel
  touch panel failed to compile. The missing touch code is now included.
- In SD player and slideshow builds, on-screen sliders and toggles started at
  zero or off, so a brightness slider left the LEDs dark until touched. They now
  start at the setting they control.
- A pattern that uses a Sequencer with Restart entry no longer fails to compile
  in a slideshow or player build.
- On a music player with no controls, a show's brightness changes could go above
  the Board brightness. They now stay under it.
- A slideshow that switches between two one-pattern sets with a wired Transition
  now compiles.
- A slideshow or music-player build left out a wired relay, power switch, PWM or
  Darlington driver, buzzer, cooling fan, DFPlayer, Frame Stream or DMX fixture
  without saying so. Graph Health and the Upload tab now name each such part
  before upload.
- Splitting an LED output on a second board into data lanes could pick pins from
  the first board. The pins now come from the board the output is on.
- Wiring the same pattern into LED outputs on two boards no longer changes the
  second board's data pin to match the first.
- In a project with more than one board, **Re-upload last firmware** could flash
  one board's sketch onto another. Each board now keeps its own, and the button
  is off until that board has been uploaded.
- Uploading or exporting for a second board used the first board's flash size
  and USB serial setting. It now uses its own.
- The setup wizard flashed a wiring test despite graph errors such as a pin
  conflict. Its test buttons are now off for the same graph errors as the Upload
  tab.
- An **Invert** node with nothing wired into it lit every LED full white on the
  board. It now stays black, as the preview shows.
- The **DFPlayer** node's Play switch was ignored by the uploaded sketch.
  Turning it on now starts the track.
- A formula that called a FastLED function with the wrong number of values
  previewed, then failed to compile. The app now reports it as invalid.
- After the LED output was resized, a **Code** node's preview could light only
  part of the new canvas. Its Global section now runs again for the new size.
- Bluetooth music, and the SPH0645 microphone, passed the classic-ESP32 check on
  the Nano ESP32, LOLIN S2 Mini, LOLIN S3 and LOLIN C3 Mini, where the build
  then failed. The app now says they need a classic ESP32.
- With the fbuild engine, a sketch less than 1% too big for the board could be
  uploaded anyway. It is now refused as too large.
- The wiring sheet drew the data wire of a positioned LED string onto its GND
  pad. It now goes to DIN.
- Reopening a project could load a show generated in another project for the
  same song, such as the demo track. Each project now keeps its own. An older
  project's unedited demo track is analysed once more.
- Starting a live stream could restart the board, or leave an ESP32-S3 on its
  native USB port waiting in download mode with nothing showing. The port now
  opens without pulsing the reset lines.
- PCM1802 line-in on the ESP32-S3 read its samples at the wrong width, which
  gave nonsense levels and spectrum. It now reads 32-bit words.
- A plain PWM strip's sizing sentence now names a feed wire that carries its
  fuse. It sized the wire to the strip's draw alone, so a long strip could be
  told to use a 20 A fuse on AWG 18 wire, or 40 A on AWG 12: wire the fuse
  would not protect. The addressable LED and battery plans already sized wire
  to the fuse.
- A copied **SD Video** node keeps its video. The copy and the original shared
  one stored clip, so Remove or a new import on either took the video from
  both. Undo after Remove brings the video back as well as its name.
- The Board menu stays on screen the first time it opens. It could run off the
  bottom of the window, with the Network and MQTT broker settings out of reach.
- Checks cards, their Show hardware buttons and the note after grouping name an
  LED output as what it is, such as LED String. They all said LED Matrix.
- On macOS and Linux, closing the app window within three seconds of opening it
  stops the Studio. It reopened in the default browser.
- Online LED parts sit under their own Strips, Rings, Matrices or HUB75 panels
  heading on the Hardware shelf. They were all listed below HUB75 panels.
- The Build Diagram wires the Noctua NF-A4x10 5V PWM fan to 5 V. It drew the
  fan's supply from the 3.3 V rail.
- The Build Diagram joins every signal ground of an amplifier with one for each
  input. It wired only the first.
- The First project guide no longer sends a project to Check capacity while
  Checks still shows something blocking upload, such as an LED output with
  nothing wired to it. It says how many things block, and its button opens
  Checks.
- The First project guide no longer covers the Hardware bench's zoom buttons,
  its wiring-diagram link or the empty-bench hint, and the bench now frames
  its parts above the guide instead of partly under it.
- The Board menu named a pin a new LED output never took ("LED data →
  GPIO18" on an ESP32, where the bench uses 13 to keep the SD card's clock
  free). It now reads "Next LED output → GPIO…" with the pin the bench will
  use.
- Sliders in the Board menu drew the browser's blue instead of the app's
  amber.
- Scrollbars in the node library, parts shelf, menus and Help follow the theme
  instead of drawing the browser's light bar on the dark interface.
- Help's Quick Start names the LED String the Juggle starter actually loads, and
  the Start Gallery's Blank Canvas card names the Start Gallery button.
- Audio nodes placed after a Pattern Slideshow or Music Player, such as a Spectrum
  Visualizer on the other side of a Frame Switch, now hear live audio on the
  board. An FFT Analyzer's bands can drive numbers there too.
- Select all followed by Duplicate or Copy and Paste no longer copies the hidden
  Board and bench parts, which turned the project into a multi-board one with
  pin conflicts.
- Undo brings back a group's or a collection's contents after ungrouping or
  clearing it and then visiting another group or the screen designer.
- Grouping nodes that have an unselected node wired between them is refused with
  a note, instead of making a loop that blacked out the preview.
- Grouping everything inside a group leaves that group's own input and output
  ports in place.
- **Raise the cap** on the low power cap card now raises it.
- Regenerating a show with a locked section keeps the fades and ramps at the
  edges of the lock; a locked intro could go black.
- Editing a show no longer reloads its song and sends playback back to the start.
- A Music Player Sequence keeps stepping after the next track starts or the
  track is seeked backwards.
- On the SD player, Next and Previous Pattern wired through Player Controls now
  step a show in Sequence order. They did nothing there.
- Song titles tagged in big-endian UTF-16 read correctly.
- A project file with a damaged music library entry opens instead of stopping
  half-way.
- Code node: an `enum` used only through its values is kept; an unused
  `unsigned int` or `long int` is removed whole, not left as a stray word; and a
  `bool` changed through a reference is no longer replaced by a constant.
- The board now matches the preview for a Field Formula that divides by zero,
  Network Ripple set to explode, Starfield star positions, and Text scrolling
  backwards.
- The Upload tab's Graph row no longer says Ready while Checks lists something
  that blocks the upload.
- A show whose player sketch is larger than 1 MiB uploads.
- An SD video imported again with the same size and new content is written to
  the card, and the node says whether it wrote the file or found it there.
- Deleting a project or pattern whose file is in use says so and keeps it,
  instead of reporting success and bringing it back later.
- Closing the serial monitor frees the port at once.
- Ungrouping keeps a Speed or Reactivity you tuned inside the group, so the
  pattern moves as it did.
- A Control Deck pin on a node's speed or reactivity keeps working when the node
  is grouped, and returns to the node when it is ungrouped.
- Deleting a group, a collection pattern, a pin or a scene no longer leaves pins,
  MIDI bindings or key bindings pointing at something that is gone.
- Song titles and artists show for files with large cover art, and for tags
  saved with unsynchronisation.
- A mono track lights both sides of a stereo level meter in browsers without
  AudioWorklet.
- A new song no longer gives a restarted pattern a wild clock on the SD player,
  and seeking a show backwards no longer runs a pattern in negative time.
- A beat-counted Sequence step counts only the beats heard while it holds, on the
  SD player as in the preview.
- The radio station page accepts the right access code after the board has been
  up for more than 24 days, and a Bluetooth show keeps smooth timing on a stream
  that runs for days.
- Code node: a line such as `if (x) { draw(); FastLED.show(); }` keeps its
  `draw()` in a show; a number written `1'000` no longer hides the code after
  it; and two functions with one name and different parameters are not reported
  as a clash.
- Very large, negative or non-numeric property values in a saved project no
  longer produce a sketch that cannot compile.
- Fire in Fire2012 style no longer wraps to full heat on the board at high
  Cooling or on short matrices.
- Wired Text with accented letters, symbols or emoji takes one cell per
  character on the board, as in the preview.
- DMX Channel rounds a fractional threshold on the board as the preview does.
- Network Ripple keeps its existing ripples when every slot is full, in the
  preview as on the board.
- The Build Diagram and the strip overload card count every board that shares a
  supply; a contactor coil driven from another board is found; and a supply that
  is only switched by a board is not taken as that board's default.
- Moving one part's I2C pin offers to move the whole bus, so a shared bus is not
  split.
- A Stereo VU Meter on a supply of the wrong voltage gets a Checks card.
- Installing board support no longer says ready when the FastLED library failed
  to install, and updating it no longer says complete when the board index did
  not update.
- Export Binary and Check capacity read the build's results before another build
  can replace them.
- Closing the page releases an internet radio station at once.
- A song or SD video named after a Windows device, such as CON, is written to
  the card under a name every version of Windows accepts.
- Deleting a project or pattern whose file is locked before the build tools have
  read it reports the failure.
- One relay channel wired to two contactor coils, or to a coil and a supply, is
  reported when the two are on different boards, on each board involved.
- Grouping, ungrouping, copying or duplicating a node while PANIC holds the
  lights dark keeps the node's own values instead of PANIC's zeros. A value
  typed into a blacked-out property is kept for Restore, and a group saved to
  the library during PANIC is saved as designed.
- Closing the page during an upload no longer leaves the next build waiting: a
  flash in progress finishes, nothing further starts, and the build lock is
  released.
- Deleting an item no longer fails because some other file in the folder is
  locked.
- Preview and board agree in more edge cases: Confetti, Three Band, Rain
  Ripples, Audio Flow, Luminova and the meteor bed no longer depend on how a
  board rounds an out-of-range number; Clock Display rounds negative halves the
  same way; sparkle and spawn chances in Treble Sparks, Particles, Fire and
  Glitter match; and Heat Color in the preview matches FastLED's.
- An Expression that produces no number (such as 0/0) no longer leaves a
  pattern stuck or a colour undefined on the board; it counts as zero, as in the
  preview, and the pattern recovers when the value does.
- A build started after closing or reloading the page during a compile no
  longer fails with "another build is still running" after three minutes. It
  waits for the earlier compile to finish, which is left running so the build
  cache stays intact, and says what it is waiting for.
- A build whose page has gone no longer starts a library download, retries a
  failed fbuild step, or stops fbuild's background service needlessly.
- A wired number that is not a number, or is infinite, now reads as zero in
  every drawing node, audio control, timer, easing, Smooth, transition, LED
  output brightness and DFPlayer control, the same in the preview and on the
  board. An infinite value used to pin some controls at their maximum.
- Spawn chances in String Particles, Digital Rain and Sand match between
  preview and board, including a chance of exactly 1.
- Kick Shock, Turbulent Bloom, Beat Kaleidoscope, Spiral and Spectra Mosaic no
  longer flash a wrong hue when an angle rounds up to a full turn.
- Cancelling an arduino-cli compile, or closing the helper during one, no
  longer risks a later build failing with `ld: file truncated`. The helper
  notes each compile as it starts and, when one is stopped part-way, deletes
  the cache files that compile wrote, so the next build recompiles them.
- A compile left running by a closed or reloaded page is now stopped when a
  build for a different sketch or board is waiting behind it. A build for the
  same sketch and board still waits, since the earlier compile's work is
  reused, and a flash in progress is never stopped.
- A switch or button wired into a number input reaches the sketch as 0 or 1
  instead of a raw true/false value.
- A sketch using Shape, Blobs, Clock Display or a few audio
  patterns did not compile on SAMD, megaAVR and UNO R4 boards (a bare `min` or
  `max` after a `?:` was ambiguous there).
- A Music Player show file that was cut short or damaged could restart the
  board on the next song, or leave the last song's events and levels running
  under the new one. The song now plays with no show.
- On an ESP32, one oversized packet on the port stopped Art-Net, sACN, NTP or
  clock sync from receiving again until the board restarted.
- In a slideshow or Music Player, a wire that carried "not a number" into
  Master Speed froze the animation for good, and into Brightness or Volume
  gave a wrong level for that frame.
- Timer and Stopwatch restarted when the board had been on for 49.7 days.
- On an AVR board: Clock Display showed wrong digits past nine hours, Formula
  Points coloured points past the 128th wrongly, scrolling Text jumped after a
  long run, and Color Trails, Formula Points, Wireframe 3D and Fourier
  Epicycles drew wrongly past the 127th LED of a strip.
- A clock-synced follower could cut its first transition short.
- A Music Player receiving files over USB could run out of memory when sent a
  line with no end.
- Bundled patterns no longer carry nodes that did nothing or settings that
  Graph Health warns about. Bass now reaches **Psydance**'s array angle, though
  the movement is slight.

## [1.2.0] - 2026-12-27

Fifty-four more bundled patterns: twenty-one calm scenes, and thirty-three that
follow music, three of them small games written in a single Code node. ESP-NOW
Input takes a number from a sketch of your own on another ESP32. Text and clock
displays take your own bitmap fonts, FastLED's classic example sketches preview as
pasted, and Flash Blink checks a board, cable and port with nothing from the
project. Most of the release is fixes, many of them to stop work being lost.

### Added

- Twenty-one calm patterns on the Standard shelf, for a matrix of 16x16 or larger.
  Seven are drifting clouds of colour, seven are shapes wandering over a quiet
  ground, and seven are countryside scenes, among them a sunset over a lake, sheep
  grazing in a meadow and koi under a willow. They keep moving without flashes or
  jitter, and strong colour appears only as a small focal point.
- The Code node preview runs single-precision C++: float literals such as `0.5f`
  and calls such as `sinf`, `sqrtf`, `fabsf` and `fmodf`, which used to stop the
  preview with an error.
- **ESP-NOW Input** (experimental): a node that reads a number, from 0 to 1, that a
  sketch of your own broadcasts from another ESP32, with no router. **Copy sender
  code** on the node gives you the code for that sketch with the node's channel
  already in it, and Help shows the same code. It only receives, and it does not
  check who is sending.
- Checks warns when a power cap is so low that FastLED would keep every LED off, and
  offers a cap that lights them.
- Thirty more patterns on the Audio Reactive shelf. Ten change character with the
  music, soft and slow on a quiet song and bold and sharp on a driving one; twenty
  are new audio-reactive scenes. All follow the beat lightly on calm music and
  harder on loud music, and are tuned for a 32x32 matrix.
- Road Hoppers on the Audio Reactive shelf: green frogs leap across a busy road
  of cars and trucks on the beat, dodging traffic as they go, with more frogs
  and more traffic as the music drives harder. Most make it across. It is one
  Code node, so open it to see how a small game runs on a matrix.
- Sky Siege on the Audio Reactive shelf: a fleet of block drones marches on
  the beat and drops bombs while a cannon behind crumbling shields dodges and
  fires back, each hit bursting into sparks. Louder music brings a bigger
  fleet, more bombs and a saucer. Like Road Hoppers it is one Code node.
- Maze Grazer on the Audio Reactive shelf: a grazer eats its way round a fresh
  random maze while hunters give chase, and a power pellet turns the chase
  round. The maze glows on the beat, the grazer runs in time with it, and
  louder music lets more hunters out. It is one Code node too.
- The Stereo VU Meter works in a Music-synced SD Show. With an amplifier on the
  bench, the Audio node's Audio Decoder source is the show's songs from the
  card, as it is for a Music Player. Adding a meter to a show with no Audio
  node adds one set to Audio Decoder and wires it, and Checks offers the
  same for a meter already on the bench. In the preview the rails follow the
  show's song as it plays.
- Text and Clock Display can draw in your own bitmap font. Set Font to Imported
  font, then drop a BDF file on the node, or type or paste the glyphs as rows of
  `#` and `.`; Edit glyphs reopens them to redraw a letter. A font is up to
  16×16 pixels and printable ASCII, every letter takes the same cell, and it is
  saved on the node, so it travels with the project and a shared pattern. The
  preview and the board draw the same glyphs.
- Flash Blink, under Diagnostics on the Upload tab. It flashes a sketch that only
  blinks the board's built-in LED and counts on the serial port at 115200 baud,
  using no library, no wiring and nothing from the project. It needs only a
  board and a port, so it works with no LED output and with a graph that cannot
  deploy, and shows whether the build tools, cable, port and board work.
- The Performance Generator has a Palettes input. Wire a Palette Bank into it and
  Cycle steps through the bank's palettes in its order, while Mood gives calm
  sections the bank's quieter palettes and loud sections its more vivid ones. A
  Palette Selector works too. A built show only carries the palettes it uses.
  Fixed keeps its own palette, and Checks warns when a palette built from
  colours is wired, since a show can only switch to a named palette.
- A DemoReel100 starter in the Start Gallery: FastLED's classic example as a
  graph. Its six patterns (rainbow, rainbow with glitter, confetti, sinelon,
  juggle, bpm) sit in a Pattern Collection and a Pattern Slideshow plays them
  in the sketch's order, ten seconds each with a cut between, on an LED strip.
  Five are built from the node that does the job and are in the style of the
  original, not byte-exact; bpm is the original lines in a Code node. All six
  are also in the Pattern Library as DemoReel patterns.
- The Noise node has a FastLED Noise type: octaves of FastLED's own `inoise8`,
  the noise FastLED sketches draw, coloured by the palette. It is the noise
  Field Noise already drew by default, so preview and controller match to the
  byte. Existing graphs are unchanged.
- Four more clocked LED chipsets on the LED output and the Stereo VU Meter:
  SK9822, SK9822HD, HD107 and HD107HD, the APA102 family's other parts, each
  with a clock pin and a data rate. SK9822 starts at FastLED's 12 MHz. HD107
  starts at 6 MHz and goes to 40: FastLED's own HD107 default differs between
  its code paths, so the sketch always states the rate. Experimental: none of
  the four has been run on real LEDs.
- More of FastLED's own example sketches preview in the Code node as pasted:
  paste the whole sketch into Global Code and put `loop();` in the loop.
  DemoReel100, Pride2015, Pacifica, Noise and Blur now run, joining Fire2012.
  The preview gained `beatsin88`, `beat88`, `scale16`, `cos16`, `inoise8`,
  `blur1d`, `blur2d`, `dim8_raw`, `addmod8`, `memset8` and `GET_MILLIS`, the
  `fl::` prefix, `.red`/`.green`/`.blue`, `CEveryNMillis` timer objects, flash
  palette tables, a list of pattern functions, and `#if`/`#else` blocks that
  keep only the branch a 32-bit board compiles.

### Changed

- Sketches build with FastLED 3.10.10 and the upload helper uses fbuild 2.5.61. The
  first upload after updating takes longer while they download and build. The power
  cap counts only the LEDs, as before: FastLED 3.10.10 would otherwise also take the
  board's own draw off it and dim them more. The Seeed XIAO nRF52840 builds with
  fbuild again. The UNO R4 Minima still builds with arduino-cli.
- Help is checked against the app and corrected throughout. It now covers Flash Blink,
  Export Binary and working without a mouse.
- The Build Diagram shows pads the board picture used to leave out. A wire to a
  Teensy 4.0's pins 24-39 or a Teensy 4.1's memory pads 48-54 lands on an
  Underside view of the board drawn beside it. A Nucleo-144 maps both of its
  long morpho headers, ten more free pins among them, and a Grand Central M4
  its ICSP header (pins 64-66). The Grand Central's picture now has its one
  real ICSP header in place of the Mega's two.
- The Performance Generator's Beat Flash checkbox is now a Beat Flashes slider, and
  a Particle Bursts slider joins it. Each sets how many accent beats get that
  accent, from 0 for none to 1 for every one. A beat gets a burst or a flash,
  never both. A saved project keeps its choice: Beat Flash off opens as 0. The
  defaults give about the mix as before, though a verse and a chorus now share
  accents out the same way. Generate the shows again to hear a change.
- A failed upload now says which step failed and what to do about it. The
  Upload tab shows "Sketch didn't compile", "Upload failed — check the board
  and port" or "Build tools couldn't set up this board" in place of "Error —
  see output", with the build tools' own sentence beneath it (the BOOT and RST
  hint for a board that would not connect, for one). The failure stays until
  the next run or until the output is cleared; it used to vanish after five
  seconds. An error in the status bar stays for 20 seconds and can be
  dismissed.
- A running build shows how long it has been going, says "Fetching libraries
  (first build)" while it downloads them, and after 30 seconds notes that a
  board's first build takes several minutes.
- When the build tools are not running, the hosted site says to start or
  download the desktop version. It used to give the instructions for a source
  checkout. Requests that fail no longer show "TypeError: Failed to fetch".
- The Light theme is readable where it was not: Start Gallery cards, the amber
  and red notes on the Upload tab, the Projects Delete button, and the DMX, RTC
  and FFT node bodies drew pale text on a light surface or dark text on a dark
  one.
- The Music Library's Clear and removing a custom board ask first. Both threw
  away work on one click: every song's analysis, or a board's hand-typed
  details.
- File drop zones on the Image, SD Video, 3D Wireframe and Music Library nodes
  can be reached and opened from the keyboard, and the show timeline moves
  with the arrow keys. Close and remove buttons drawn as a symbol are named
  for screen readers.
- When no port appears, Studio suggests trying another USB cable, since some
  only charge. The first-project guide says how to start the build tools
  instead of pointing at another tab, and the empty canvas no longer mentions
  a Start button that does not exist.
- The Build Diagram, Hardware and screen editor workspaces show "Loading…"
  while they load, and a confirmation no longer waits on another dialog's
  code.
- In the Code node preview, `PartyColors_p` and FastLED's other seven preset
  palettes are now FastLED's own colours. They were the Studio palettes of the
  same names, so the preview and the board disagreed. `beat8` and `beat16`
  follow the board's integer arithmetic exactly, and a cast inside a cast
  (`(uint32_t)((uint32_t)a * b)`) no longer stops the preview. The sketch sent
  to the board is unchanged.
- A sketch with several LED outputs now hands the Board's brightness to FastLED
  (`FastLED.setBrightness`), as a single-output sketch always has, in place of
  scaling every pixel itself. FastLED's temporal dithering then has a level to
  work on, which smooths dim colours when the Frame rate is 100 or more and the
  board keeps up. FastLED does not dither on AVR boards, RGBW strips, WS2816 or
  the HD chipsets. The very dimmest pixels can now go dark where the old scaling
  kept them faintly lit. A Stereo VU Meter's rails follow the Board's level the
  same way. Not yet checked on real LEDs.
- A Performance Generator's show now plays down its Show wire, as Music Player
  and Pattern Slideshow frames do. The generator node and the LED output node
  show it in their previews, and frame nodes between them (Brightness, Blur,
  Invert and so on) now apply to the show in the main preview, as they already
  did on the device. The master brightness dims it there too. Before, the main
  preview drew the show over the output last, so it skipped those nodes and
  left both node previews black.
- An upload that uses hardware with no bench run counts as untested, so its
  hardware report lists it: GPIO and ADC expanders, I2C multiplexers, DMX
  Fixtures, LED outputs above 5 V, plain LED strips on a Power Switch or PWM
  Driver, the RGBW White LED modes other than Exact colours, and parts from
  the online library that are not bench-tested. Such an upload ends with the
  invitation to share a report, even on a board and LED setup already tested.
- The Arduino CLI engine installs the libraries it pins (FastLED, LVGL and
  the rest) into the app's own sketchbook, `.arduino-sketchbook` in the
  app's build folder, instead of the Arduino IDE's. The IDE's sketches keep
  the library versions you chose. Board cores are still shared with the IDE.
  The first build after updating downloads those libraries once.
- The LED output no longer offers a Dither switch. FastLED 3.10.9 turns
  temporal dithering off at the first frame, so the switch never changed the
  LEDs. Projects that saved it still open; the value is kept and ignored.
- `beatsin8` and `beatsin16` in Formula Pattern, Field Formula and Expression
  run on the formula's clock `t` on the board, as they always have in the
  preview, instead of the board's uptime. Master Speed now changes their rate
  on the LEDs, and a pattern set to Restart starts its beat again when a show
  or slideshow enters it.
- The Performance Generator's Edit lanes editor is easier to use. Drag a
  speed, brightness, energy or input dot up or down to change its value, and
  a ramp's end diamond to change where it ends; a tag by the pointer shows
  the value as you drag. Each lane has a + that adds an event at the
  playhead, and clicking a lane name folds it away. An overview strip of the
  whole song replaces the scroll slider: drag its box to scroll, an edge to
  zoom. Fit shows the whole song and double-clicking a section zooms to it.
  Ctrl+A selects everything in view, Escape clears the selection before it
  closes the editor, the shortcuts moved behind a ? button, and the event
  inspector stays in view at the bottom.
- The Performance Generator has one show editor. Its Edit timeline list and
  Edit lanes button are replaced by an Open editor button and a strip that
  shows every event and the playhead; click the strip to jump there. Change
  an event's kind by deleting it and adding one on the other lane.
- Large graphs are smoother to work in. Past 60 wires the dashes on the wires
  hold still, as the moving packets already stopped there: any moving wire made
  the browser redraw every wire on every frame. On a 69-wire graph, dragging a
  node went from 197 to 364 frames a second with the frame limit lifted. Graphs
  of 60 wires or fewer look as they did. Dimmed wires and wires into an ignored
  input now fade without also losing colour.
- Dragging a node no longer reruns the graph checks on every mouse move. The
  Checks drawer, the first-project guide and the Debug node check again when
  the graph itself changes.
- The app loads about 700 KB less in its first second: the sketch generators
  now load when you press Check, upload or view code. The first Check takes a
  moment longer.
- While a Performance Generator show plays, the LED preview panel no longer
  redraws its controls on every frame, and node LED thumbnails are no longer
  rebuilt each time their node redraws.
- With the display editor open, the hidden LED preview runs at the slower rate
  it uses when its panel is closed. Live Stream follows that rate while the
  editor is open.
- Less background work: the two-minute recovery snapshot skips a project that
  has not been touched, and a DDP Input node asks once a second, not twenty
  times, while the upload helper is not running.

### Fixed

- On Windows, opening the app a second time while it was still starting could freeze
  it until it was ended in Task Manager, or open a second copy in the web browser.
  The one window now comes forward.
- On macOS and Linux, builds work with a proxy set in the environment that has no
  exception for localhost. They stopped on "daemon did not become healthy".
- A Music Player show of about a hundred patterns builds on an ESP32-S3. It fitted the
  board, but stopped with `literal target out of range`.
- Checks now stops an SD Music Player show with too many patterns for the board's
  memory, and says to take some out. It counted the patterns but not the player's own
  code, so the show failed only at the end of the build.
- The upload helper can install the board support Arduino CLI needs for the Seeed
  XIAO nRF52840 and the SparkFun Pro Micro. It had no download address for either, so
  the install failed.
- A microphone, amplifier or SD card added on an ESP32 no longer lands on a pin another
  part already uses, and changing board keeps them apart too where the board has room.
- The Standard LED preview no longer washes out to white where a broad area is
  bright, such as a pale sky. Glow from neighbouring LEDs now levels off, so
  colours, shading and the gaps between LEDs stay visible.
- Opening the Projects window can no longer switch this tab to the project
  another tab has open, or away from one whose file was removed, and then save
  over the wrong project.
- A project or pattern file that is locked, damaged or on a drive that is away is
  no longer taken for a deleted one. The browser keeps its copy and says the file
  could not be read.
- Saving during PANIC keeps your brightness and pinned controls, not the blackout's
  zeros, and Undo no longer brings those zeros back.
- A group that holds another group keeps the inner one in the Pattern Library, so
  it works in every project. Save such a pattern again to repair an older copy.
- Leaving a project before its music has loaded no longer saves an empty track list.
- Save Project File As no longer replaces another project when the name was typed
  without its file ending; it uses the next free name.
- Opening another project while Save Project File As waits no longer mixes the two.
- Undo works after a node is first drawn on the canvas. The node's size used to
  count as an edit, so Undo could stick there and never reach the change itself.
- Undoing Ungroup, or a pattern removed from a collection, gives back a group that
  opens. Projects saved with such a group are repaired as they load.
- A Group, Pattern Collection or designed display pasted into another project
  brings its contents, name and screen design with it.
- A copied display without a design can be given one, and a copied touch layer
  follows the copied display.
- A pin count on a custom board, or the time of a show event, is applied when you
  finish typing it. Typing 18 used to pass through 1 and drop the pins above it.
- Custom Palette stops drag by their swatch and stay under the pointer past their
  neighbours. The buttons no longer push the swatch aside when you point at it.
- Ctrl+Shift+Z redoes, and the Ctrl shortcuts work with Caps Lock on.
- A share link pasted into the address bar of an open tab opens.
- Ctrl+K no longer opens the node picker over an open dialog.
- PANIC holds the whole Control Deck: scenes, pinned controls and brightness wait
  for Restore.
- Songs whose titles have no letters a card file name can hold, or differ only in
  capitals, each get their own files on the SD card.
- Copying a show to a card reader replaces an older show of the same size.
- Cancel stops an upload while it checks that the player fits.
- The Debug node, IR button mapping and touch calibration no longer listen to a
  board when their upload never ran.
- The desktop app starts behind a proxy that has no localhost exception.
- Windows Open and Save dialogs, and builds under a Windows user name with accents
  or other scripts, handle those characters correctly.
- A locked file from an older version no longer stops the local helper starting.
- HUB75 builds recover after a failed library download without a restart.
- Internet radio stations that answer in the older Icecast form play in the preview.
- Unplugging a board during a serial SD transfer is reported in the output.
- Export Firmware gives Raspberry Pi Pico boards a `.uf2` file.
- An oversized Art-Net, sACN or DDP packet no longer stops the live preview, and one
  damaged pattern file no longer hides the rest of the Pattern Library.
- Renaming a project only in its letter case on a Mac no longer deletes its file, and
  a very long project name can be saved.
- Recordings and share clips of Code patterns move, and Code patterns have their
  picture in the Pattern Browser, on screen and in uploaded firmware.
- Latches, counters and simulations survive the preview being hidden or paused.
- Changing the BPM of a Tempo Clock no longer fires a burst of beats, and Interval
  pulses once after a pause instead of catching up.
- Gamma no longer turns black after a dimmed or fading show.
- LED output buttons, RTC Manual time and Stereo VU meters ignore Master Speed in the
  preview, as they do on the board.
- In the Code node preview, CRGB variables copy and add like the board's, integers
  drop their fractions, and the common C maths functions work. Arithmetic between
  whole colours says it is not supported instead of drawing black.
- Recording a string longer than 64 LEDs exports all of it.
- Changing playback speed no longer makes Image animations or SD Video jump, and SD
  Video at Speed 0 holds its frame. Polar Gradient no longer jumps when Radial Mix
  moves.
- A negative band no longer upsets the colours of Spectra Mosaic.
- SPI colour screens on boards other than the ESP32 go on the board's own SPI pins.
  SPI, I2C and I2S pins such a board cannot use are reported before an upload.
- Wires that form a loop are reported instead of failing to compile, and a screen
  layout that does not fit no longer crashes the upload checks.
- Flow Field, String Particles, Game of Life and Fractal Field build on AVR boards,
  and Power Monitor screens build on SAMD boards.
- Potentiometers, light sensors and joysticks can be added on the Uno, Nano, Pico and
  other boards whose analog pins are a separate group.
- Dimmed Power Switch outputs go on PWM pins, with a warning where the pin has none.
- I2C OLEDs are no longer blocked on the Nano Every's own I2C pins, and the automatic
  LED data pin leaves the I2C and SPI pins free where it can.
- DFPlayer control no longer stalls after about 49 days of running.
- The power plan's feeds add up to every LED.
- The Delete key disconnects a hardware part and leaves it on the bench, as Help says,
  and deleting a node by key also clears its Control Deck pins.
- A save made in another browser or computer is no longer overwritten by the copy open
  here, neither after opening the Projects window nor by the next autosave after a
  refused one. Reload to keep both.
- When another tab saves the project you have open, leaving it or selecting something
  no longer puts this tab's older version over that save. If you edit here too, your
  edits go into a copy named "(other tab)", so both are kept.
- Saves made while the local helper was stopped no longer let a later one replace work
  saved from another browser in between.
- Work saved after the computer's clock was set back is written to disk.
- A backup copy of a project file, made in the Projects folder, stays when the project
  is next saved. Deleting the project sets such a copy aside as a `.bak` file.
- Saving or leaving a project while the app is still loading it no longer empties it.
- Undo in the main graph no longer takes back parts, wiring, scenes and pinned controls
  added while a group was open.
- Replacing a pattern in the Pattern Library leaves other patterns of the same name
  alone, and a pattern that could not be saved anywhere says so.
- Ctrl+Z in the Build Diagram no longer undoes a graph edit you cannot see.
- The custom board editor asks before closing with changes that are not applied.
- A touch screen that shows an LED output's status and controls that same output, as
  the LED Performance screen does, uploads again and no longer counts as a loop.
- In the Code node preview, text printed with `Serial.print("count = ")` is left alone
  and a pointer to an array works.
- A recording with a Code node keeps its music and show in time.
- Code nodes draw on slow computers, where loading the preview used to count as the
  code running too long.
- A colour screen and an SD card added to an ESP32 share one SPI bus, so the build is no
  longer blocked. On the ESP32-S3 they were put on two.
- An update that changes the version of the HUB75, music player or SAMD51 microphone
  library now replaces the copy already downloaded.
- Updating boards no longer says Update complete when a core failed to
  download. The run carries on with the other cores, then shows Update failed
  and names the core in the Output console.
- The serial monitor now gives the upload helper's reason when it cannot open
  the port, such as a live stream holding it, instead of a bare status code.
- The Stereo VU Meter no longer sits near the top through most mastered music.
  Its full scale was about -12 dBFS, which loud tracks spend much of their time
  above, and the level clipped before the meter's Gain could pull it back. Full
  scale is now about -6 dBFS, so the rails move with the music and Gain can
  lift a quiet track. Audio-reactive patterns respond as before: Loudness keeps
  its scale. Shows already made keep their edits; re-analyse a song to give its
  rails the full range.
- A Code node keeps its A and B inputs when the Global section only reads a
  colour's `.b` (or any field named `a` or `b`). The B input used to be dropped,
  so the loop stopped with "b is not defined".
- Opening another project asks "Save current project before continuing?" only
  when the open project has changes a save would keep. It used to ask every
  time, even about a project nobody had touched.
- Open Project File on a project's own file in the Projects folder opens that
  project. It used to make a copy each time ("Name 2", "Name 3"), saved to
  the folder whether or not you chose to save.
- An update that installs while you work in the browser app stays on offer:
  the status bar keeps a Reload to update button until you reload. The
  message that announced it was gone in five seconds, and the next screen
  opened after it reloaded the app unasked.
- The first screen opened after such an update still reloads the app, onto
  the new build, but now opens once it is back. Help, the Build Diagram, a
  screen design, a board or deploy popup used to be lost with the click that
  asked for it. A live touch screen that was open comes back with it.
  During a build or an upload the app does not reload itself, and Reload to
  update waits: the reload would cut the page off from a board mid-flash.
- A Text node drawing wired text kept its font table in RAM on AVR boards: 220
  bytes of an Uno's 2,048 for the 3×5 font and 470 for 5×8. The table now
  stays in flash, and so do a typed Text's letters and Clock Display's digits.
- A custom screen with a wide slider no longer freezes the board when the
  slider is dragged fast. The slider's fill was drawn through a temporary
  37 KB image to clip it to the track's rounded corners, and once LVGL's memory
  had no free block that big the drawing waited for ever. The fill of a Slider,
  Progress or Value Meter is now rounded like its track, as the preview already
  showed it, and needs no such image.
- A Pattern Slideshow or Music Player cutting to a pattern built on a Code node
  no longer flashes black for a frame or two in the preview, as DemoReel100 did
  entering bpm. The preview keeps its last picture until the Code node's first
  frame arrives. The board never showed the flash.
- The show editor now keeps saying what is locked: a "sections locked" note with an
  Unlock all button stays in its header, and the time ruler marks each locked span.
  Hovering either explains the hatching. Before, the only explanation faded after four
  seconds.
- Right-clicking inside the show editor, or another editor a node opens, no longer
  opens the graph's node menu behind it. A click there no longer selects the node
  either.
- The Performance Generator's Mood palette mode now follows the song: each
  section gets a palette for its own mood, so calm verses and loud choruses
  differ, and every chorus shares one palette. Before, Mood kept a single
  palette for the whole song. Cycle now steps through the palettes in order,
  a new one each section, instead of drawing at random. A show changes when
  it is next regenerated; locked sections keep their palettes.
- An edit in the Edit lanes editor now locks the song section it touches, as
  an edit on the node's timeline already did, and the editor says which
  section it locked. Before, those edits were not locked, so changing a
  generator setting could regenerate the show over them.
- The browser's copy of your projects and recovery snapshots no longer runs
  out of room. It lived in localStorage, about 5 MB for everything, rewritten
  whole on every save; a few projects with music filled it and later saves
  were lost. It now lives in IndexedDB, which has the disk's room, and a save
  writes only the project that changed. The first launch moves what you have
  across and keeps the old copy until the move has succeeded. A browser with
  no IndexedDB carries on as before.
- An Uno, Nano, Mega, Leonardo, Micro or Nano Every project with an I2C part
  (or anything else that uses Wire, SPI or EEPROM) builds with the default build
  engine, which used to stop on "Wire.h: No such file or directory".
- Closing the app seconds after an edit no longer risks that edit. The
  desktop window waits for the save to land before it goes (it looks closed
  at once). A browser tab asks before leaving only in the rare case that the
  save has not landed anywhere yet.
- `sin8`, `cos8` and `sin16` in a formula give the preview the same numbers
  the board computes. The preview used a true sine, so a formula built on them
  could differ from the LEDs by a few steps of brightness or position.
- A part on a pin number that is a second name for a header pin is drawn on
  that pin in the Build Diagram instead of NOT ON BOARD, and Checks no longer
  warns about it: A6 to A11 (pins 24 to 29) on the Leonardo, Micro and Pro
  Micro, pins 62 and 63 (SDA and SCL) on the Grand Central M4, and A4 and A5
  (pins 18 and 19) on the Nano Every.
- A part set to a pin the chip cannot use, on a board with no pad for that
  pin either (GPIO6 to GPIO11 on a classic ESP32), blocks the upload again
  with the reason. Since the pad warning was added it only warned, and the
  build then failed in FastLED.
- The desktop app's first launch after an update no longer runs the build from
  before it. The app no longer keeps an offline copy of its page, which it
  never needed, because its helper serves the page from disk. The page itself
  is checked on every load, and an offline copy left by an earlier build is
  removed, with one reload onto the current build.
- Touch on a TFT mounted at 90 or 270 degrees landed at the opposite corner:
  the touch mapping turned the other way from the picture. Landscape presses
  now land where they are made, on custom screens, the fixed layouts and the
  calibration targets alike.
- A custom screen under a Pattern Slideshow or Music Player now uses its
  Touch node's calibration and Flip X / Flip Y. Its sketch used the default
  calibration whatever Calibrate touch measured, so on an ESP32-2432S028R left
  and right stayed swapped.
- The "Browser storage is full" warning no longer repeats every 30 seconds
  while the helper is saving projects to the Projects folder. The desktop
  app's projects can outgrow its browser storage with nothing lost. The
  warning still shows when the helper is not taking saves.
- When browser storage is full, recovery snapshots now give way oldest first
  and only as far as needed, instead of all of them on every save. The
  message saying so shows once a session, and not at all while the helper
  keeps the project files.
- A pin that may be left unwired, such as a touch panel's IRQ, can now be set
  to No GPIO even when it sits on a pin outside the board's known list. On the
  ESP32-2432S028R the built-in display's T_IRQ (GPIO 36) had no way to unwire
  it.
- An upload, show upload or card write that the helper refused (a busy port,
  a missing toolchain) or that ended without finishing no longer shows Done.
  It shows the helper's reason, and only a finished run counts as flashed.
- Opening a project file that has the same id as a project already here
  opens it as a copy beside that project, instead of overwriting it.
- Two tabs open on the same browser no longer overwrite each other's
  projects or Pattern Library. A tab takes the other's saves as they happen,
  and says so when the project open in it was changed elsewhere.
- When browser storage is full, Studio clears the recovery snapshots to keep
  saving projects, and says so when even that is not enough.
- Recovery snapshots belong to the project they were taken in, so Recover
  can no longer restore one project's graph into another.
- Autosave now writes at least once a minute during steady editing, and
  never rewrites a graph that has not changed.
- A project from a file, a share link or the Projects folder with a node
  missing its position no longer breaks the canvas; the node is repaired. A
  Projects folder entry that is not a project is left out.
- Switching, opening or deleting a project can no longer save the previous
  graph into the next one while its parts load.
- A share link now checks the Projects folder before creating its project.
- One malformed Pattern Library entry no longer hides the whole library.
- An app update reloads the page only before you start working; after that
  it asks you to reload.
- Undo now brings back a deleted node's Performance Deck pins, and two
  separate edits made within half a second are two undo steps.
- Music no project uses any more is removed from browser storage, and a
  track that could not be stored says so.
- Graph shortcuts (undo, select all, copy, duplicate, paste, group) no
  longer act on the canvas behind an open dialog or menu, or while another
  workspace covers it, and Delete no longer deletes nodes behind a dialog.
- Checks: "Move to a free pin" moves the part the card names, cards
  from two boards no longer merge when their details differ, a held node no
  longer breaks the whole drawer, and two I2C parts on one address get a
  "Use 0x.." button that moves the second to a free address.
- Checks refuses SPI parts that are not on one shared SCK/MOSI pair,
  including a CYD's own SD slot beside its panel, before an upload that
  could not read the card.
- The "large for this board" RAM warning follows each chip's own SRAM, so
  small boards are warned before they fail to link.
- QuinLED and Adafruit Sparkle Motion boards with buffered LED outputs no
  longer get a level shifter in the build list.
- ADC2 pins are flagged for analog only when the sketch turns Wi-Fi on, and
  analog inputs can be given the input-only pins 34 to 39.
- The Build Diagram keeps level-shifter wires out of the resistors and output
  panels on boards with many outputs.
- Palette lookups that read an amount no longer wrap their brightest values
  to the first colour on the board.
- Transitions end exactly on the incoming pattern, Tempo Clock and Timer stay
  on time over days, Gauge peak hold keeps its time at any frame rate, and
  numbers on small displays print on boards without 64-bit printf.
- Shows and Music Players run Smooth, Ease, Switch, Not, Sample & Hold,
  Expression and Timer in their control graph, as a normal sketch does.
- The SD player's silence fade matches the preview at any frame rate, a
  damaged show file is refused instead of read past its end, and a failed
  card write during a serial show upload reports the board's reason.
- A pattern a show cannot run on the board (DDP Input inside a collected
  pattern) is refused with a Checks card.
- The preview says "Preview stopped" with the reason when a node fails,
  instead of freezing, and a Music Player's quiet-song fade no longer erases
  a pattern's trails.
- Live audio analysis reads fixed 512-sample blocks, so beats and levels no
  longer depend on the browser's frame timing.
- Two quick preview button presses are both applied, and AnimARTrix speeds
  stay smooth through slow frames.
- Custom screen number fields accept typed values and keep Minimum at or
  below Maximum. Right-click Copy, Duplicate and Delete act on the whole
  selection. The node search picker ranks matches and takes Enter and the
  arrow keys. Context menus stay on screen, take the keyboard, and open from
  the Menu key or Shift+F10. A node that fails to draw shows an error in its
  own box instead of blanking the canvas.
- Cancel now stops a build still waiting behind another, and the card
  transfer of a show upload. If the helper has stopped answering, Cancel
  frees the app after 10 seconds instead of leaving it busy. Outside Windows,
  Cancel also stops the tools a build started.
- A helper that stops answering shows as offline instead of as a board that
  was unplugged, and Studio notices when it comes back, without a reload.
- A build that starts while another runs no longer rebuilds FastLED from
  scratch. A quiet but running build no longer loses its turn to the next
  one; only an abandoned build is stopped and replaced.
- Export Binary on the fbuild engine now saves a whole ESP32 image to flash
  at 0x0, as arduino-cli does, instead of the app part alone with no offset
  named.
- Closing or reloading a tab that streams to a board frees the board's port
  at once; a crashed tab frees it after 90 seconds.
- Only one native file dialog opens at a time, and Open Project File says
  when another is still open. On Windows the Open dialog comes to the front
  as Save does; on macOS the dialogs no longer run off the main thread.
- Autosave and the Projects list no longer read every project file each
  time.
- The parts library rebuilds its trusted signing keys from the signed
  indexes each time, so nothing written into its browser cache can add a key.
- On macOS, Copy to SD card offers only removable drives. Internet radio
  connects only to the station address it checked. The helper no longer
  starts both build tools to answer every status check. Libraries the helper
  downloads are checked against a recorded SHA-256 before they are installed.
- The SD player's show now moves smoothly with the song instead of stepping
  once a second, and its beat flashes fade over time as in the preview.
- A Performance SD player plays every analysed song in turn, each with its own
  show, instead of the first song over and over. Next and Previous step
  through them.
- Songs analysed after a reload use the Performance Generator's settings, and
  a show made while a pattern group is open uses the whole collection.
- Baking a Performance show, streaming to a board and recording no longer
  disturb the live preview, and the preview honours each pattern's Restart or
  Resume setting as the board does.
- Song analysis can be cancelled, an analysis error is no longer rerun on the
  main thread, and the audio is no longer copied a second time to analyse it.
- Deck MIDI and key bindings fire once per press: a sustain pedal no longer
  turns Panic on and off again, and pinned values hold still during Panic.
- Song analysis is kept beside the audio instead of in every autosave and
  recovery snapshot, about 1 MB per two-minute song.
- An XPT2046 touch panel with no IRQ pin no longer reads as always pressed.
- A custom screen's Toggle shows its on or off label as its state changes.
- Colour Swatch hex and RGB captions, Value Meter warning zones and the
  Pattern Browser's position now show on the device as in the preview. The
  Pattern Browser's Show thumbnail option is gone: no screen had pictures for
  it.
- Screen text matches between preview and device: number prefixes and
  suffixes keep 16 characters, "°" and "•" draw, common symbols are spelled
  with characters the panel font has, and anything else is named in a warning
  instead of showing as "?". Font sizes are even from 8 to 48 on both sides.
- Touch calibration lands presses under the finger, on every mount rotation.
- A screen design refuses its 65th widget with a message instead of dropping
  it, and warns when its widgets near the screen library's memory. Running out
  of that memory now prints a line on the serial console.
- A turned-off custom panel no longer sends frames over SPI.
- A DS3231 clock follows daylight saving: the chip keeps UTC and the board
  applies the Clock's time zone. Press Set from computer once after updating;
  a module set by an earlier version holds local time. Set from computer also
  works on the SD player now.
- A Schedule Trigger no longer fires when the clock jumps, such as when NTP
  first lands after boot.
- Clock sync and board links use a new version of their messages: reflash
  every synced or linked board together. Two projects on one network no
  longer follow each other, followers resync after a leader restarts, a
  linked clock keeps its synced and stale state, a send-only board no longer
  drops its link every minute, and a linked board whose router is gone keeps
  its link.
- NTP reads as synced only once the time has actually been set, and stays so
  across a router restart.
- An Ethernet module that is not ready at boot is tried again.
- Loudness from a mic behind an audio source switch matches the mic alone.
- STM32 and SAMD51 I2S microphones stay aligned to their own channel.
- Ungrouping one copy of a group, or removing a pattern from a collection, no
  longer deletes content that other copies or the clipboard still use.
- Blur 2D on an LED string blurs along the string instead of only dimming it.
- A group input fed by a wire outside the group can no longer take a show
  role, which left that wire reading nothing. Clearing a role gives the input
  back its own port.
- A group can no longer be pasted inside itself, and a graph error is no
  longer offered as a display image to retry.
- Formulas and FastLED maths in the preview match the board more closely: a
  NaN condition counts as true, arithmetic keeps the board's float precision,
  and scale8, blend8 and beatsin round as FastLED does.
- A pattern with a Code node is rated on current frames, and its weight
  counts the time its own code takes, not the wait for the code's worker.
- A Music Player or Slideshow preview restarts a Restart pattern on entry only
  when the board does, so the preview and the LEDs stay in step.
- Speed and spin settings show their units: Mirror and Tile Symmetry spin in
  degrees a second, Automaton in steps a second, Game of Life in generations
  a second, Wave Sim and Turing Field in steps a frame. A node's setting
  label that is too long to show in full shows it when you hover over it.
- A library bundle from a newer version of the app is refused with a message.
- A Seed on a simulation node no longer reseeds the random numbers every
  other node draws from.
- Mirror's radial fold fills a one-column strip, and the Audio Spectrum
  starter opens without a warning.
- The pin picker no longer recommends pins a board does not bring out to a
  header or pad, and a project using one gets a warning to check the board
  before wiring it.
- Export SVG keeps its colours and fonts outside the app.
- The Build Diagram no longer collapses into a narrow column at 1280 px.
- Fit and zoom work on large builds, Zoom out never zooms in, and the bench
  wraps many LED outputs into rows.
- The parts list counts one Button for each row of a Button Bank, and each
  level shifter gets its 0.1 µF bypass capacitor, in the parts list and
  drawn under the chip on the sheet.
- Printing spreads signal wiring over pages of four LED outputs.
- The serial and output logs stay where you scrolled while a board prints.
- Power figures read to three significant figures, and fuse captions name
  their supply the same way everywhere.
- The privacy notice names the parts-library fetch and every folder an
  uninstall leaves behind, and the portable readme no longer says Node.js is
  bundled.
- Opening the desktop app while a different version is running says so,
  instead of bringing the other version forward. A Studio started on another
  port finds its own helper.
- Closing the desktop window during a build, upload or card transfer asks
  first.
- A first build checks for the 5 GB its tools need, and a full disk or a
  failed download is named as such rather than as a build failure. The
  helper's output says so too: it no longer ends with "The sketch didn't
  compile" when the sketch was never compiled.
- The desktop bundle's license notices cover every Python package and npm
  package it ships, and the Python runtime.
- An embedded demo no longer installs the app for offline use in the
  visitor's browser. The hosted site answers a missing file with 404, sends a
  Content Security Policy, and runs a supported nginx.
- The help's example graph images are a fraction of their former size.
- The source launchers reinstall the app's dependencies when an update
  changes them.

## [1.1.0] - 2026-12-05

The parts library reaches new kinds of hardware: push buttons, potentiometers,
GPIO and ADC expanders, I2C multiplexers, more clock modules and sensors, and
24 V LEDs on a rail of their own, with a DMX Fixture node for lights. Every
hardware addition is experimental until a bench run is recorded for it.

### Added

- An SK6812 RGBW LED output has a White LED setting under Rendering. It
  chooses how the white LED in each pixel is lit from the graph's colours:
  Exact colours (the default, and what earlier versions did), Boosted white,
  Brightest, RGB only, or White only. White only lights just the white LED:
  each pixel's brightness sets it, red, green and blue stay dark, and the
  preview shows the output in black and white to match. The LED output's
  help page explains how the white LED is used. Experimental: the new modes
  have not been run on a strip yet.

- An Analog Sensor part can be differential, such as a load cell's bridge or
  a current shunt: its S+ and S- pads go to one of an ADS1115's input pairs,
  and its reading may go below zero. The Hardware tab offers S+ only the
  inputs that pair and S- only the partners, and Graph Health refuses a
  controller pin for one.
- An ADC board reads each input with the narrowest gain that holds its part,
  so a sensor whose output stays low reads in finer steps. A potentiometer or
  a joystick still reads the whole rail.
- A TSL2591 light sensor steps its own gain to the light, so it reads from a
  dark room to direct sun (about 88,000 lux) instead of clipping near 6,000.
- A Touch Pad on a CAP1188 has a Sensitivity, 1x to 8x, for a light touch or
  a pad behind a thicker cover.
- Graph Health warns when a 5 V clock module, such as a DS1307, sits on a
  3.3 V board, whose I2C lines its pull-ups lift to 5 V. A DS1307 part must
  name the 5 V rail.
- A DMX Fixture can be sent by Art-Net or sACN over the board's Wi-Fi or
  Ethernet instead of the DMX line: choose Sent over and a universe. Art-Net
  is broadcast and sACN multicast, so there is no address to set, and
  addresses are checked per universe.
- An Art-Net DMX Fixture has a Send to setting: type the address of the
  Art-Net node that drives it and the universe is sent there alone, instead
  of broadcast to the whole network. Fixtures on one universe that name
  different nodes each get the same packet. Graph Health refuses an address
  that is not one, and warns when a fixture left on broadcast makes the
  whole universe broadcast. Experimental: not run on a network node yet.
- A board that receives Art-Net answers a lighting console's ArtPoll, so it
  appears in the console's node list with its hostname, address and the
  universe it listens on. Each Art-Net DMX / Art-Net node on a board answers
  as its own port. Only a node listening on port 6454 hears the poll.
  Experimental: not yet seen in a real console.
- A DMX fixture with red, green and blue channels has a Colour input that
  fills them; a channel wired on its own still wins.
- Each DMX Fixture node shows the channels it takes and its line or universe,
  and the DMX transceiver's details in the Build Diagram list the fixtures on
  the line.
- Graph Health refuses a DMX Fixture inside a pattern collected by a show or
  Music Player, which would send nothing on the board.
- An external ADC runs from the controller's logic rail unless its part names
  one, and reads a level of that rail, so a potentiometer on a 5 V ADC reads
  its whole travel. Graph Health warns when the ADC's rail differs from the
  controller's I2C lines, when an analog sensor on it can output more than its
  rail, and when a joystick's two axes are read against different rails.
- A Power Switch or PWM Driver can carry several plain LED strips, listed
  under LED strips in the Hardware inspector. A Power Switch's strips fill its
  channels in order, a colour strip first, and share one voltage and one
  supply (Strips powered by). A PWM Driver's strips each name their first
  channel and their own supply, and may not share a channel. A bench supply's
  current is checked once for every strip on it.
- A PWM Driver (PCA9685) can name a plain LED strip, its length and the
  channel its first lead takes. The Build Diagram checks the leads fit the
  driver's channels, names a logic-level MOSFET for each lead sized from the
  heaviest lead, sizes the strip's supply, fuse and wire, and captions which
  channels gate the MOSFETs. Powered by can put it on a bench supply.

- A plain LED strip part can give each lead's own watts, so a strip whose
  white draws more than a colour is checked on that lead: the switch board's
  channel rating and the length that fits read the heaviest lead.
- A Power Switch's plain LED strip can share a supply on the bench: choose it
  under Strips powered by. The Build Diagram and Graph Health check the strip
  against that supply, and the LEDs' default power cap leaves room for the
  strip on it. Left at Its own supply, nothing changes.
- A build can mix LED rails around converters. Each LED output runs from the
  converter that makes its voltage, or straight from its own supply when none
  does: a 24 V strip on a 24 V supply beside 5 V pixels behind a 24 V to 5 V
  converter, or a 5 V and a 12 V converter on one 24 V source. The power plan,
  Graph Health, BOM and Build Diagram follow, and a converter no output uses
  is flagged.
- Push buttons and potentiometers can come from the parts library. A Button
  reads a normally closed contact or a module with its own resistor correctly,
  and a Potentiometer with an audio (log) taper still reads as knob position.
- A lit push button's lamp is wired on the Build Diagram: to a 5 V, 12 V or
  24 V rail, through a series resistor when the lamp is a bare LED. The
  connection list and BOM include it, and the power plan states its draw.
- 24 V LEDs: the Build Diagram plans them on their own rail, with a 50 V
  capacitor and 24 V named in every caption and instruction. A WS2811 output
  that names no product can be set to 5, 12 or 24 V.
- LED chipsets WS2813, WS2814 (24 V RGBW), WS2818, UCS1903B and UCS2903.
- A converter that makes a 12 V LED rail from a 24 V supply.
- Power Switch can name the plain LED strip it drives and its length. The
  Build Diagram checks the strip against the switch board and sizes its
  supply, fuse and wire.
- Environment Sensor reads a BMP280, AHT20 or AHT21, and the SHT3x and SHT4x
  families, as well as the BME280.
- Light Sensor reads a VEML7700 or TSL2591, Power Monitor an INA260, and the
  OLED Display drives SSD1309 panels.
- Parts built round compatible chips need no new release: 3.3 V and waterproof
  Trig/Echo rangers, the LD2410B radar, MAX3485 and SP3485 transceivers, and
  6N138 MIDI inputs.
- Choosing a part sets the I2C address it ships on.
- Touch Button can read a bare electrode (wire, foil or painted pad) on an
  ESP32, S2 or S3's own touch pin, once a library part names one.
- Colour panels on an ST7735 (the small 128x160 and 128x128 modules) or a
  GC9A01 (the round 240x240 one) work from the parts library. Now Playing and
  Show Status have a layout for small glass: the same rows, in smaller type,
  around a smaller picture. A panel still too small for its layout is named
  in Graph Health. Experimental: neither has been lit on the bench yet.
- A round panel is laid out as a circle. Each fixed layout keeps its rows,
  order and type size, centred, with nothing behind the bezel; the picture is
  smaller where the circle leaves less room. The node shows the glass round.
- Screen Design templates fit a round panel and a small one. On a round glass
  every template has a layout inside the circle, and the editor shows the
  glass round. On a small glass (a side under 200 pixels) the five templates
  with readings to show are offered, as readings only, centred; the
  all-control templates are not offered there, in place of landing as a pile
  of overlapping boxes. A narrower glass, such as the 0.96-inch 80x160
  module, is offered the same five with their two or three main readings.
- On a round panel the Screen Design editor, and Graph Health, say when a
  widget placed by hand shows part of what it says behind the bezel. Text and
  readings are measured as the panel draws them, so a short centred word in a
  wide box fits; a Dial or Arc Gauge is measured as its ring; a box keeps its
  rounded corners. A Container, and an image as large as the glass, are taken
  as a backdrop.
- A round touch panel showing a fixed layout takes each press on the control
  drawn there.
- On every colour panel, a track, artist, pattern or fixture name too long
  for its row now scrolls through it in place of being cut off with "...".
  It rests at its start, moves a character at a time, and comes round again.
- Distance Sensor reads a VL53L4CD from the parts library: the short-range
  laser sensor, 1 mm to about 1.3 m. It uses Pololu's VL53L4CD library, which
  the build helper installs the first time a sketch needs it. Experimental:
  no reading has been taken on the bench yet.
- The DS3231 RTC node is now named Clock Module, since it also takes a DS1307,
  PCF8523 or PCF8563. Add DS3231 on the Clock reads Add clock module. Saved
  projects are unchanged.
- Environment Sensor reads a DHT22, AM2302 or DHT11 from the parts library, on
  one data pin in place of the I2C bus. 7-Segment Display drives an HT16K33
  four-digit I2C backpack. Experimental: neither has been run on the bench
  yet.
- Clock reads more clock modules from the parts library: DS1307, PCF8523 and
  PCF8563 beside the DS3231. The time source that reads one is now called
  Clock module; projects saved with it set to DS3231 open unchanged.
  Experimental: none of the three has been read or set on the bench yet.
- Accel & Gyro reads more chips from the parts library: the LSM6DS3 family
  (LSM6DS3, LSM6DS3TR-C, LSM6DSO, LSM6DSOX) and the LIS3DH and LIS2DH12
  accelerometers, which have no gyroscope and leave the three gyro outputs at
  0. Touch Pad reads the eight-electrode CAP1188. Experimental: none has been
  read on the bench yet.
- I2C Multiplexer: a TCA9548A board splits the I2C bus into eight channels,
  so two parts on one fixed address (two OLEDs, two laser distance sensors)
  can each have a channel. A part is moved onto a channel with the new I2C bus
  setting in the Hardware tab. It needs a multiplexer part from the parts
  library and runs in an ordinary sketch. Experimental: no multiplexer has
  been run on the bench yet.
- A Clock Module, PWM Driver, GPIO Expander, ADC Expander and the current
  limit of a protected Power Switch can each sit on an I2C Multiplexer
  channel too. Experimental: not run on the bench yet.
- An I2C Multiplexer can have its RESET pad wired to a GPIO. The sketch
  then resets the chip before it first opens a channel and whenever the
  chip stops answering, so a part that holds its channel's lines low cannot
  hang the bus. Experimental: not run on a board yet.
- The Debug node tests a part on an I2C Multiplexer channel: its I2C scan
  opens the part's channel, and says when the multiplexer does not answer or
  the module is wired to the board's own SDA and SCL instead of the channel's
  pads. Debugging the multiplexer itself lists what answers on each channel.
  Experimental: not run on a board yet.
- An I2C Multiplexer can sit on a channel of another, for more channels
  than one chip has. The sketch opens the outer channel before the inner
  one, the Build Diagram wires the inner chip to the outer chip's channel
  pads, and the Debug node's I2C scan opens every channel on the way. Graph
  Health refuses a multiplexer behind itself, a part whose way in cannot be
  opened, a part sharing an address with one on a channel on the way, and
  two multiplexers on one address anywhere on the bus. Experimental: not run
  on a board yet.
- The Build Diagram draws a wire from a part on an I2C Multiplexer channel to
  that channel's SD and SC pads, and lists it in the connection table.
- Pattern Slideshow and Music Player builds now read parts on a GPIO
  Expander, an ADC Expander or an I2C Multiplexer channel, their OLED
  included, and drive an HT16K33 7-segment backpack. Before, only an
  ordinary sketch did.
- ADC Expander: an ADS1115 or ADS1015 board on the I2C bus gives the
  controller four more analog inputs. A Potentiometer, Analog Sensor or
  analog Light Sensor can be moved onto one in the Hardware tab. It needs an
  ADC part from the parts library, runs in an ordinary sketch, and is powered
  from 3.3 V. Each axis of a Joystick can sit on one too. Experimental: no ADC
  has been read on the bench yet.
- GPIO Expander: an MCP23017 or PCF8574 board on the I2C bus gives the
  controller more digital pins. A Button, Digital Sensor, Motion Sensor,
  Touch Button module or Relay Module can be moved onto one of its pins in the
  Hardware tab, and so can the push switch of a Rotary Encoder or a Joystick,
  and a whole Keypad: a PCF8574 has exactly the eight pins a 4x4 needs.
  The Keypad's "Keypad wired to" choice moves all its rows and columns onto
  an expander, or back to the controller, in one step.
  It needs an expander part from the parts library. Experimental: no expander
  has been driven on the bench yet.
- The Build Diagram draws a wire from a part to the GPIO Expander pin or ADC
  Expander input it is on, and lists it in the connection table. A part with
  only some lines on an expander or ADC no longer shows its other wires on
  the wrong pads.
- DMX Fixture: a new node that sends levels to a DMX light through the DMX
  transceiver, on an ESP32. Each input is one channel from the fixture's
  address. A fixture from the parts library names its own channels; without
  one the node is a run of numbered channels. Experimental: no light has been
  driven on the bench yet.

### Fixed

- The Build Diagram draws each row of a Button as its own switch. A Button of
  three rows was one picture with all three signal wires landing on one pad,
  which read as three GPIOs joined at one button.
- Supply and ground symbols on the Build Diagram no longer overprint. Two
  close pads, such as VIN and GND on an I2C module, hang their symbols one
  below the other; pads up a module's side, as on the PCF8574 board, hang
  theirs beside it instead of across the wires climbing to that side; and a
  pot's legs no longer cover its GND and 3V3 labels. The level shifter's pin
  labels drop the "P" so a row's two labels fit between the chip's pins, and
  a +24V rail caption clears the GND beside it.
- A part found on the Hardware shelf by its online name (for example
  "STEMMA QT") is still found after it is downloaded. The search hid the new
  card, because the card's shorter label did not hold those words.
- Every online library part has a place on the Hardware shelf before it is
  downloaded, and keeps it after. A new I/O expansion tab holds the GPIO
  expanders (MCP23017, PCF8574), the ADS1115 ADC board and the TCA9548A I2C
  multiplexer: before, they were found only by searching and then landed
  under Inputs › Other parts. A plain LED strip now has a card under LED
  outputs › Strips that adds a Power Switch carrying it, instead of
  disappearing from the shelf once downloaded.
- A Hardware shelf search result that matched on text its card does not
  show, such as the relay chip of the Seeed Grove SSR ("Omron G3MC-202P" for
  a search of "mc"), now shows that text on the card, so no result looks
  unrelated to the search.
- A downloaded part can be uninstalled once its nodes are deleted from the
  project. Uninstall counted the undo history and the copy buffer as use and
  kept refusing; it now also clears those, so undo cannot bring back a node
  without its part.
- Online library parts sit under their own group on the Hardware shelf. They
  were listed at the end of their tab, so the Mean Well supplies read as if
  they were contactors, the last group in the Power tab. Each now appears
  under its own heading, such as Power › Supplies, in category order. After a
  download the shelf scrolls to the part's new card and marks it for a few
  seconds, instead of the row just disappearing.
- The Hardware shelf no longer says the online parts library is unavailable
  on a fresh install when the shelf opens twice before the first download of
  the list finishes. Every opening now waits for that one download, and a
  failed one is tried again the next time the shelf opens.
- Animations on a board that runs for days stay smooth. The sketch's
  animation time counted seconds since power-on in a `float`, which steps in
  8 ms quanta after a day, 16 ms after two days and an eighth of a second
  after two weeks, so motion stuttered and then moved in jumps. It now starts
  again from zero every 2 hours 20 minutes; each step stays within a
  millisecond, at the cost of one jump in the animations at each restart.
  Timers carry on across it: a Sunrise keeps its ramp, Lightning keeps
  striking, and slideshow timing, Timer, Metronome and Tempo Clock run on
  `millis()` as before. A Level Meter's peak hold now times itself in whole
  milliseconds for the same reason.
- A Stereo VU Meter set to one mode (Manual) builds only that mode into the
  board. A meter that never shows History Trail no longer keeps its history,
  which frees 8 bytes of RAM for every LED on its rails, and a meter that
  never draws from a palette no longer declares one. History Trail now
  scrolls at 30 steps a second on the board, as in the preview; it ran about
  1% fast.
- An ADS1115 or ADS1015 reading several inputs in a fast sketch could, now
  and then, give one input another input's reading: the sketch's wait for a
  conversion could end before the chip had finished. It now waits the full
  2 ms.
- The Build Diagram lands each wire on the right pad of boards that print
  short names: a KY-040 encoder's CLK and DT, an ST7735's A0, an SSD1309's
  D/C, an HT16K33 backpack's D and C, and a DHT11 module's DATA. A bare
  potentiometer's numbered lugs take ground on 1 and the supply on 3, so
  turning it clockwise raises the reading.
- On a 128x32 OLED, the Clock layout still says whether the time is synced:
  the line moves up where the divider was, instead of being dropped.
- Text on a custom screen sits on the panel where the Screen Design editor
  shows it. The editor draws the panel's own font (Montserrat), so a line
  that fits in the editor fits on the glass. On the panel, Text and readings
  are inset from the border and centred top to bottom, a reading is centred
  across, a Text keeps to its maximum lines and ends the last in "...", and
  the editor now honours a Text's Left and Right alignment. A Status
  Indicator shows its On or Off label beside its light on the panel, as it
  does in the editor.
- A PCF8523 clock module left in 12-hour mode by other software is read at
  the right hour, not as a 24-hour time, before it is set from the computer.
- The Build Diagram's power sheet names each zone's own rail: a converter
  zone's output voltage, a recommended supply's voltage and the wire legend
  no longer read 5 V on a 12 V or 24 V zone, and the parts list rates each
  bulk capacitor for its rail instead of listing 6.3 V parts for every feed.
- On an Arduino Uno or another 5 V board, the Build Diagram no longer adds a
  level shifter to the LED data line: the board's own pins drive 5 V data,
  through the 330 Ω resistor alone. The connection list, BOM and power plan
  follow.
- On an Arduino Uno or another 5 V board, an HC-SR04's Echo, a MAX485's RO and
  a 5 V IR receiver's output are wired straight to the pin. The 1 kΩ / 2 kΩ
  divider they need on a 3.3 V board left too little margin there.
- On an Arduino Uno or another 5 V board, the Build Diagram and the
  connection table power a Potentiometer and a Joystick from 5 V, so the knob
  reaches the whole analog range. On an external ADC they take that ADC's
  supply.
- A pin moved back from a GPIO Expander to the controller takes one of the
  board's safe pins. It used to take GPIO 0 on an ESP32, a boot pin.
- A distance sensor whose Echo is already 3.3 V no longer gets a divider.
- A project keeps a downloaded data link or level shifter when it is saved or
  shared; only a node's main part was carried before.
- Power cover across supplies at different voltages is compared as power. It
  used to add their amps, and ignored supplies above the lowest LED voltage.
- Text on a colour TFT fixed layout no longer flickers. Every repaint, even of
  text that had not changed, cleared the text's box and then drew the letters
  over it, and the panel sometimes showed the empty box in between. Each box
  is now drawn in one pass, every pixel in its final colour, and Fixed
  Transport buttons and the picture frame are filled around their label and
  picture rather than under them. Text that ran past the bottom of its box
  now stops at the box's edge. Checked on a CYD: no flicker.

### Changed

- A colour TFT draws text and screen designs faster. A fixed layout sent each
  lit pixel of a letter as its own small fill, a byte at a time; it now sends
  each line of text as one block, and fills go out in blocks too. A screen
  design sends each band LVGL draws as one block instead of a byte at a time,
  and an SPI panel's build no longer carries the code for a parallel panel.
  What the panel shows is the same. On a CYD the Clock layout reads correctly
  and runs at 60 frames a second, up from 55.
- A show or Music Player draws each pattern straight into the LED buffer. Each
  pattern used to draw into a buffer of its own and copy it over every frame.
  Most shows now need one frame buffer less (768 bytes for a 16x16 panel) and
  skip that copy; what the LEDs show is the same. The RAM estimate counts it
  the same way. Not yet run on a board.
- A PCA9685 PWM Driver no longer rewrites a channel for every flicker of a
  knob. A level that keeps moving the way it last moved is still sent at
  once, however small the step, so fades stay smooth. A level that turns back
  is sent once it is more than 16 steps (of 4096) away or has held for a
  tenth of a second. Not yet checked on a board.
- The INA219 and INA226 power monitors share one register read, so a sketch
  with both carries it once.
- A half-resolution panel with an even width and height upscales in whole
  numbers instead of floating point, so a board without a floating-point
  unit no longer emulates it there. The LEDs show exactly the same colours.
  A panel with an odd side keeps the floating-point upscale. Not yet run on
  a board.

## [1.0.5] - 2026-12-01

The online parts library is on, the hardware shelf is bigger, and 12 V LEDs
have a rail of their own. Every hardware addition is experimental until a
bench run is recorded for it.

### Added

- **Online parts library.** The Hardware shelf lists parts published on
  `parts.designstudioforfastled.com` beside the bundled ones, in the category
  each belongs to, with a **Download** button. A downloaded part is checked
  against the project's signing keys, joins the shelf, and travels inside any
  project that uses it, so the project opens offline and on another computer.
  The first library part is the HUB75 panel, 64 × 32 P4. Versions 1.0.0 to
  1.0.4 cannot download parts.
- **12 V addressable LEDs.** The Build Diagram and power plan have a 12 V LED
  rail. New products: WS2815 strip (60 LEDs/m), WS2811 12 V strip (60 LEDs/m)
  and WS2811 12 mm bullet strings.
- **LED products:** SK6812 RGBW strip (60 LEDs/m), WS2812B strips at 30 and
  144 LEDs/m, WS2812B flexible matrices 8 × 32 and 8 × 8, Adafruit NeoPixel
  Stick (8) and NeoPixel Jewel (7).
- **Power supplies:** Mean Well LRS-350-5 and LRS-350-12 as exact catalogue
  parts. A supply that names no part still uses your own figures.
- **Protected power switch:** the MikroE eFuse 5 Click as a Power Switch
  part. One 4.5 to 58 V high-side DC channel with soft start, new **Fault**
  and **Power Good** outputs read from the board, and a current limit (0.8 to
  2.8 A) that the sketch writes to the board before the output can turn on.
  The limit's real trip point varies by about a third either way; the Build
  Diagram and Checks show the band and compare your stated load with it. For
  3.3 V boards only.
- **Switched supply banks.** A power supply can name the relay channel or
  contactor on its mains feed. The Build Diagram, Checks and the exported
  lists then compare the bank's input current and switch-on inrush, from the
  supply datasheets, with the switch and with the upstream breaker you
  declare. Mains terminals are labelled and never routed, and every mains row
  says that mains wiring is for a licensed electrician. New parts: the Carlo
  Gavazzi RAM1A23D25 panel solid-state relay (25 A, zero cross, driven from a
  GPIO) and the Finder 22.44 contactor (40 A, 4 NO), whose 24 V coil a relay
  or Power Switch channel switches. The Mean Well LRS-350 supplies carry
  their datasheet AC input current, inrush and efficiency.
- **Level shifter:** SN74HCT245, with DIR tied high and unused inputs grounded
  on the Build Diagram.
- **Exact board profiles** written from the makers' pinouts, each drawn on the
  Build Diagram with wires on its real pads:
  - Arduino Uno R3 (DIP and SMD), Nano, Mega 2560, Leonardo, Micro, Nano
    Every, Nano 33 IoT, Zero, UNO R4 Minima and UNO R4 WiFi;
  - Espressif ESP32-DevKitC V4, ESP32-C3-DevKitM-1, ESP32-S2-DevKitC-1,
    ESP32-C6-DevKitM-1 and ESP32-H2-DevKitM-1; ESP32-C6 and ESP32-H2 Super
    Mini; LOLIN C3 Mini and S2 Mini; NodeMCU v2 and WEMOS D1 R2;
  - Adafruit Feather ESP32 V2, ESP32-S2, ESP32-S3, HUZZAH ESP8266, M0
    Express, M4 Express and nRF52840 Express; QT Py ESP32-S2 and QT Py
    SAMD21; Grand Central M4;
  - Raspberry Pi Pico, Pico 2 and Pico 2 W; Teensy LC, 3.2, 3.6 and 4.0;
  - Seeed XIAO ESP32C3, ESP32C6 and nRF52840; SparkFun Pro Micro 5V; Nordic
    nRF52840 DK; STM32 Blue Pill, WeAct Black Pill F411CE, Nucleo F429ZI and
    F439ZI; and the ESP32-2432S028R (CYD).
- The Adafruit Feather M0 Express is its own upload target.
- A [hardware catalogue](docs/reference/hardware-catalogue.md) lists every
  board, LED chipset and part by category.

### Fixed

- Searching the Hardware shelf for a size typed with the letter x, such as
  `64x64`, found nothing, because the labels write it 64×64.
- A level shifter carrying fewer than four outputs left its spare inputs
  floating on the Build Diagram; each is now grounded.
- Board pictures that drew pins in the wrong place or printed the wrong label
  were rebuilt from the makers' pinouts. Among them, the QT Py SAMD21 and XIAO
  nRF52840 pictures had their labels end to end, and the Mega 2560 and Feather
  ESP32-S3 pictures had the wrong header layout. Every header pin on a board
  picture is now a see-through hole.
- After an app update, the first launch opened the project and then, ten or
  more seconds later, went blank and reloaded onto the new version. The app
  now waits for the update behind a short "Finishing an update…" notice and
  opens once. The first launch after updating to this version still reloads
  the old way, because the previous version is the one that starts it.
- Upload asks an ESP32 or ESP8266 board what chip it is before it builds.
  When the board is not the chip the project is set to, such as an ESP32-S3
  plugged in while a new project is still on the classic ESP32, the upload
  stops in a second or two and names the chip, instead of failing at the end
  of a build for the wrong one. Pressing Upload again builds anyway. A board
  that does not answer is uploaded to as before.
- The SparkFun Pro Micro 5V builds for its 16 MHz CPU.
- Start shows the app's icon for the Microsoft Store package.

Known limits: several board pictures draw a USB-C socket where the real board
has Micro-USB or USB-B (each board's notes say so), and the nRF52840 DK's
outline and header positions are estimates from Nordic's pinout diagram.

### Changed

- QuinLED Dig-Quad v3.1: the board no longer offers SDA (GPIO21) and SCL
  (GPIO22). QuinLED documents no I2C header on it, and the old Build Diagram
  wired them to pads the board does not have. New I2C parts default to Q4
  (GPIO32) for SDA and Q1 (GPIO15) for SCL; while I2C is in use, Q1R cannot
  drive a relay. A project that already put I2C parts on GPIO21/GPIO22 still
  opens, but the pin picker now marks those pins as on no header and the
  Build Diagram has no pad for them: move the parts to Q4 and Q1. The board
  also no longer suggests a MAX98357 amplifier starting point, since the
  microphone's starting point leaves no three free header pins.

## [1.0.4] - 2026-11-28

A first build no longer fails when a download of the board's tools breaks off
part-way, as the first ESP32 download often did in 1.0.3.

### Fixed

- When a download of the board's tools breaks off, the build starts again by
  itself, up to twice. Before, the first build of an ESP32 board often
  stopped with "error decoding response body" and needed Upload pressed
  again. If the download keeps breaking, the message now says to check the
  internet connection instead of suggesting another build engine.
- The desktop app keeps the previous run's `desktop.log` as
  `desktop.previous.log`, so restarting after a problem no longer erases its
  record.

## [1.0.3] - 2026-11-28

Raspberry Pi Pico, Teensy and STM32 boards build on Windows with long-path
support off, the Windows default; 1.0.2 could not install their packages
there. Also adds the Debug node, switching the audio source while the board
runs, and the fixes from a review of the generated firmware.

### Added

- A **Debug** node, under the new Tools group, helps you bench-test one
  hardware part.
  - **Connecting it:** wire the part's Debug socket into the node, or choose
    **Debug this part** on a part in the Hardware view. Every part on the
    hardware shelf has checks, except Pack Electronics.
  - **What it shows:** what Checks already know about the part, its common
    faults, and how to isolate it.
  - **Meter checks:** low-voltage checks you answer with your readings or
    Yes/No. A verdict names the likely fault, and offers a one-click fix where
    the fix is a setting.
  - **Test on the board:** many parts can also upload a short test sketch
    that reads the part live and reports in the node. These include buttons,
    sensors, encoder, potentiometer, I2C parts, LED output, microphone, SD
    card and power monitor. The LED test asks what colour the strip shows and
    can set the colour order for you. Afterwards the node offers to upload
    your project again.
  - **Not part of the project:** Debug changes neither the preview nor the
    firmware, and it is never saved. Its checks never ask you to measure mains
    or open a power supply.
  - **Serial Debug output:** Serial Debug on a microphone or line input, and
    Debug on a power monitor, now also print an `FLS_DBG` line beside their
    existing output.

- The Audio node has a **Source** input that switches its source while the
  board runs. Drop a Button, IR key, Web Remote control or Encoder on the
  body's Source row: a press steps to the next source, a number picks one by
  position. It cycles through the sources on the bench, so a Music Player
  build with a microphone switches between music in the room and music from
  the SD card. The board opens every source at once on its own I2S port, and
  analysis, beat and VU levels follow the switch; the preview follows it too.
  Checks says when a board has too few I2S ports for the sources on the bench.

### Fixed

- Raspberry Pi Pico, Teensy and STM32 boards build on a Windows PC with long
  path support off, the Windows default. The build engine is now fbuild
  2.5.56; before, it could not install those boards' packages there.
- Adding the MAX98357A amplifier from the Hardware shelf on an ESP32-S3 board
  now gives it three free pins from the board. Before, it kept the classic
  ESP32 pins 26, 25 and 22, which the S3 does not have, so Checks showed three
  errors and Upload was blocked.
- A Stereo VU Meter added before the microphone or line-in is now wired to the
  Audio node when the audio part arrives, as it already was in the other order.
  A meter you wired yourself is left alone.
- Dropping a Web Remote control on a row that another wire already drives now
  replaces that wire, as a hand-drawn wire does. Before, the drop was refused.
- Text with Wrap on at a size above 1 no longer draws overlapping copies when
  the text is wider than the matrix, and its scroll loops without a jump.
  Preview and firmware follow the same rule; size 1 is unchanged.
- A show, player or screen sketch with an I2C sensor or OLED now builds on
  boards other than the ESP family. It started the bus with pin arguments,
  which only the ESP cores accept: the build failed on AVR, RP2040, Teensy and
  UNO R4, and on Adafruit SAMD boards it started the board as an I2C
  peripheral, so no sensor answered.
- IR key learning and the rotary encoder's Debug option now build on UNO, Nano
  and Nano Every. Both printed with `Serial.printf`, which those cores lack,
  so a remote's keys could not be learned on them.
- The Board's power limit now counts each LED at the draw the Build Diagram
  sizes for: 300 mW for a 5 V RGB LED, 720 mW for a 12 V WS2811 pixel. It
  used FastLED's default of 210 mW, so the limit let through 1.4 times the
  set current at 5 V and about 3.4 times on 12 V WS2811. A limited build is
  dimmer at its limit than before.
- A potentiometer, joystick or light sensor on an ESP32-S2 reads its full
  range. The S2's ADC returns 13 bits, so a pot reached full at half travel.
- Stereo VU rails follow the Board's brightness in a sketch with several LED
  outputs or a HUB75 panel; they ran at full level.
- The Wi-Fi hostname reaches the router on ESP32 boards.
- SD Video mounts its card after the panel and touch chip selects on the same
  bus are held high.
- Touch calibration sends the panel's own init sequence, as a project sketch
  does, so an ILI9341 comes up with its proper power and gamma settings.
- Live Stream to an UNO, Nano or Mega uses 1,000,000 baud, a rate a 16 MHz
  AVR can produce; 921600 came out 8.5 % off.
- Live Stream and the wiring test now build on an UNO R4, a SAMD board or a
  Nano Every when the project has an OLED, segment display or TFT.
- The Stereo VU Meter cycles its modes in the same order in the preview and
  on the board. A project's preview order changes to match its hardware.
- On the Music Player from a card or Internet Radio, the Stereo VU rails and
  Loudness no longer run about a fifth of a second ahead of the sound.
- Internet Radio: Play/Pause no longer freezes the lights while a station is
  connecting.
- The Setup Wizard's wiring test builds for the board being set up. In a
  project with two boards it started the other board's displays.
- When the build engine cannot install a board's tools, the Output console
  says so and suggests arduino-cli, instead of "The sketch didn't compile".
- A panel fed over a board link says CHECK SENDER BOARD when the link drops,
  not WIRE DISPLAY INPUT.
- A W5500 Ethernet module on an ESP32-C3 or C6 now starts. The sketch asked
  those chips for a second SPI bus they do not have, so the module never
  came up.
- A rotary encoder is read about a thousand times a second instead of once
  a frame, so a quick turn no longer loses steps. Not yet bench-tested.
- A clock-sync follower on Wi-Fi keeps its radio awake and eases its clock
  toward the leader's instead of stepping it on every message.
- The wiring test sends each frame once; it paced itself with a call that
  re-sent the frame until the next one was due.

### Changed

- An SPI OLED or MAX7219 on the same clock and data pins as a colour panel,
  SD card or Ethernet module is reported as a pin conflict. These parts
  drive their own clock and data and went dark once the SPI bus started.
  Two of them may still share a pair with each other.
- The LED output's Gamma is a table built into the sketch instead of a
  calculation on every pixel of every frame. Colours are unchanged; frames
  are faster, most on UNO-class and ESP8266 boards, and the sketch is about
  1.5 KB smaller on an UNO.
- A sketch carries only the display drivers its parts use: an SPI OLED no
  longer brings the I2C library (28 KB smaller on an ESP32-S3), and a TM1637
  no longer brings the MAX7219 driver.
- A BME280 is read once a second, the rate it measures at, not every frame.
- The I2C bus runs at 400 kHz. The Board has a new **I2C speed** setting,
  400 kHz by default; choose 100 kHz for long or unshielded wires, or when a
  correctly wired part is not found. Sensor reads and OLED redraws take
  about a quarter of the time.
- A sketch with a microphone runs only the audio detectors its graph reads.
- An IR receiver on an UNO-class board: the LEDs are sent only between IR
  codes, so a code is no longer cut short by a send. Temporal dithering is
  off on those boards while a receiver is fitted. Not yet bench-tested.

## [1.0.2] - 2026-11-26

ESP32 boards build and upload on Windows with long-path support off, the
Windows default, including from the Microsoft Store install. 1.0.1 could not
build any ESP32 sketch there.

### Added

- A first visit opens on a light show instead of the workspace: Opaline Sunset
  with a Play button, then the Music Player show running to its demo track as
  bare lights, then **Enter the Studio**, which lands in that show's project
  on an ESP32-S3 with the graph laid out. **Skip to the studio** leads to the
  Start Gallery, where a first visit used to begin. **File > Watch the Intro**
  plays it again.
- Embed mode, a pilot: the web app opened with `?iframe=true` runs as a live demo
  inside another site's iframe. It opens on the Field Transform starter (or
  `&starter=<starter id>`), keeps everything in memory and never contacts the
  upload helper. A `Dockerfile` builds the web app as a static site for
  hosting it. See `docs/design/embed-mode.md`.

### Changed

- Panning the canvas, dragging a node and dragging a slider hold 60 frames a
  second on integrated graphics, where a large project used to fall to 53
  with frames of up to a fifth of a second. Zooming no longer starts with a
  180 ms frame, and autosave no longer holds the editor for 49 ms after an
  edit to a large project. `scripts/perf/profile.mjs` measures all of it; see
  `docs/development/testing/performance-profile.md`.
- A large LED output no longer slows the editor. A 64 x 64 matrix ran the
  Field Transform starter at 17 frames a second and Fire at 38; both now hold
  60, as do rings and corkscrews of hundreds of LEDs, which ran at 46 to 52.
  Node thumbnails of more than 256 LEDs are drawn as one picture, and noise
  fields are worked out about twice as fast, to the same values.
- The macOS and Linux desktop packages open the Studio in its own window,
  with no tabs or address bar, when Google Chrome, Microsoft Edge, Brave or
  Chromium is installed; that browser draws the window. Linux also adds the
  Studio to the application menu on first launch. Without one of those
  browsers the Studio opens in the default browser as before. Both packages
  remain experimental and are not yet tested on a Mac or a Linux desktop.
- The Performance Generator has a **Beat Flash** checkbox. Off drops the
  white full-frame flashes from a generated show and keeps the particle
  bursts. It starts on, as shows flashed before.
- The LED previews show the light the LEDs emit. An LED is far brighter in
  its low and middle values than a screen showing the same numbers, so the
  preview, the LED output's thumbnail, the Hardware bench, recordings and
  share captures now draw LED values through a display curve. A pattern's own
  thumbnail is unchanged: it shows the colours the pattern makes.
- A new LED output starts with Gamma 2.2 (it was 1, off). With it the LEDs
  match the colours designed on screen, and the preview looks as it did
  before. An output saved with Gamma 1 keeps it, and its preview now shows
  what that does on hardware: brighter and washed out. Set Gamma to 2.2 on
  the LED output (Rendering) to get the designed look on screen and on the
  LEDs. HUB75 outputs are unaffected.
- With Gamma on, an LED output turns off the values too dark for the LEDs to
  show (under 15 of 255 at Gamma 2.2). FastLED's gamma lit every one of them
  at its lowest step, so a pattern resting near black glowed faintly across
  the whole fixture.

- Audio patterns playing decoded music (the Music Player, shows and the
  hardware player) reach full brightness at a lower level. Full was set for
  the loudest commercial masters, so music at streaming level, the demo
  track included, never got past about three quarters. It now reaches full
  in that music's loud passages. Very loud masters spend more time near the
  top than before. Microphone and line input are unchanged.
- A Performance Generator show whose collection has audio patterns follows
  its song the way a Music Player does. The patterns that listen fade to
  black whenever the song goes silent and come back as it returns, and the
  patterns move slower through quiet passages and faster through loud ones
  and at higher tempos. Patterns that do not listen keep playing, and the
  show's own events keep song time. The preview and the SD player agree.
  Bake the preview again to see it in a show baked before.

### Fixed

- ESP32 boards build on Windows with long-path support off, the Windows
  default. fbuild, the default build engine, moves from 2.5.52 to 2.5.55, which
  installs the ESP32 toolchain and framework under short paths there; 2.5.52
  refused them, so a new user could not build any ESP32 sketch.
- The Windows desktop app finishes ESP32 builds again. Its build engine was
  refused permission to run the bundled esptool from the app's install folder,
  so every build stopped at "cannot convert firmware.elf to firmware.bin". The
  app now runs a copy kept in its build folder.
- The macOS and Linux desktop packages start again straight after closing.
  For about a minute after the Studio closed, a new launch reported that
  port 8008 was in use.
- A Performance Generator show changes pattern with the music. Section
  changes used to come about a second before the drop or breakdown they
  marked; they now land on its beat, with the palette, speed and brightness
  that go with them. Between sections a pattern holds for whole phrases (four
  bars, or less for a short Min Time) counted from the last change, where it
  used to switch on whichever beat followed Min Time. A change inside a
  section takes a switch of its own, and no pattern is brought in just before
  the next change. Regenerate a show to get the new timing.
- A Pattern Collection no longer offers **Update from library** for a pattern
  nobody changed. Reopening a project, or opening a collected pattern, was
  enough to mark its copy as out of date.
- The Music Player preview's volume slider no longer dims the lights. The
  preview measured the music after the volume was applied, so at the default
  90% every audio pattern ran about a tenth dimmer than on hardware, and
  turning the music down turned the show down with it. Muting, or volume at
  zero, still rests the lights, as it does on a board.
- Adding an LED output from the Hardware shelf opens that output's wiring
  panel beside it, and each shelf card shows a `+`. Before, the only sign was
  a status line, and a second click quietly added a second output.

## [1.0.1] - 2026-11-22

The first Microsoft Store release. The same app as 1.0.0, with one fix for
the Store install.

### Fixed

- On Windows, library downloads and build output go in
  `.design-studio-for-fastled` in your user folder. A Microsoft Store install
  keeps its data under a much longer folder, and on a PC with long paths off
  (the Windows default) the deepest build files would have passed Windows'
  260-character limit for anyone with a username of about nine characters or
  more, failing their first build. Uninstalling leaves this cache behind; it
  is safe to delete. Projects stay in Documents.

## [1.0.0] - 2026-11-22

The first stable release. It supports the ESP32-S3, classic ESP32 and ESP8266
combinations recorded in the
[support matrix](docs/release/beta-support-matrix.md), on Windows 11 with
Chrome; every other board family builds but is experimental.

**Upgrading from 0.8.0:** nine node types and several ports were renamed (see
Changed). Projects, patterns and share links saved by 0.8.0 that use those
nodes open with them unknown, and their settings are lost. Rebuild those
nodes, or keep 0.8.0 for old projects.

### Added

- The save format is frozen as the v1 baseline. A test holds every node type,
  port and property a saved file can name, so a later change to one must come
  with a migration.
- Keyboard and screen-reader access, checked with NVDA:
  - Each node's ports are one Tab stop, and the arrow keys step between
    them, so a connection can be made without a mouse. Starting one says
    which port is waiting; finishing it says what was connected.
  - Nodes and connections show a focus ring.
  - Every overlay dialog takes focus, keeps Tab inside, closes on Escape and
    returns focus.
  - Focus stays on the canvas after adding, deleting or deselecting.
  - Deletions are announced, Checks speak one sentence, the status bar no
    longer says "Ready" after every message, and the workspace is a main
    landmark.
- A privacy policy ([PRIVACY.md](PRIVACY.md)): the app collects nothing and
  sends nothing to the developer.

- **Power Supply** on the Hardware shelf, under Power: enter the volts and
  rated amps off the label of a supply you already have, one per supply. With
  several, each LED output chooses its supply under Powered by. The Build
  Diagram draws each LED power zone on its own supply, never mixes two
  supplies in one zone, and blocks a supply whose voltage does not match the
  LEDs it feeds. The main fuse, trunk and branch wiring are sized to that
  supply when it is smaller than the LEDs' full-white draw, since no more
  current can flow; a firmware power cap still never sizes hardware. With
  several supplies, one smaller than its own segment's full white is flagged
  as advice. A supply feeding a rail converter is checked against the
  converter's source voltage and its draw. Ticking the Board's power cap, or
  loading a starter, now sets it to 85% of your supplies' rating less the
  controller's own draw, so a smaller supply is kept inside its rating;
  starters keep the supplies already on the bench. The Board, Readiness,
  Build Diagram and LED output wizard now say what your supply allows ("Full
  white needs 15.4 A. Your 5 A supply allows about 25% brightness. Wired for a
  5 V 5 A supply."). Checks replaces "Set a power cap for this many LEDs"
  with supply-aware advice: cap a supply that cannot reach full white, lower
  a cap above what the supply allows, flag one of several supplies smaller
  than its LEDs, keep a BMS on a battery with no current limit, and, for a
  large fixture with no supply entered, ask which supply you have (Add Power
  Supply, or Not now for this project).
- Project and pattern files record their save format version. A file saved by
  a newer Design Studio is refused with a message instead of opening with its
  newer parts dropped, and the helper will not overwrite it from an older app.
- Eleven more patterns on the Standard shelf, none needing sound: the ten
  featured on the website (Stillwater Halo, Roseglass Quietude, Mosslight
  Cloister, Paper Lantern Drift, Moonpool Aviary, Quiet Filigree, Tiled Aurora
  Silk, Echo Basin, Veil of Petals and Pearl Tissue) and Opaline Sunset, a sun
  going down into a glinting sea under an opal sky. A copy of one already in
  My Patterns is hidden while it still matches the bundled pattern.
- Parts are data. Every bundled board add-on, sensor, display, audio part, LED
  product and power part is described by a part manifest, and the Hardware
  shelf groups parts by category, with a search box. Node help lists the
  parts each node takes. Saves and share links carry the parts they use, so
  a project opens on a Studio that has never seen them, and an unknown part
  is held and reported instead of being swapped for a default. Downloading
  signed parts from a parts library is built in, and is off until a parts
  host is configured.
- Digital Sensor and Analog Sensor part types, for parts that are read as a
  plain pin.
- The LED output takes an LED product from the parts picker, which fills in
  and locks the chipset, colour order, voltage and current it states.
- The Build Diagram asks for a safety acknowledgement the first time it opens
  on a machine: the wiring, fuse and power figures are guidance, LED currents
  can start a fire, and mains wiring can kill. The printed sheets, the CSV
  and the SVG exports carry the same warning.
- Share links record their format version, and a link made by a newer Design
  Studio is refused with a message.
- The macOS download is a `Design Studio for FastLED.app` bundle with the
  brand icon, in place of a folder and a terminal launcher.
- Pattern Insights scores each pattern on the displays named by its Best
  displayed on tags, at fixed sizes, so a score no longer depends on the open
  project's matrix.

### Changed

- Five patterns are rebuilt. Peacock Mosaic Drift is a staggered mosaic of
  feather eyes that dilate with the bass, and Prism Fracture a crystal of
  spectrum-shaded faces that the mids turn and the bass splits into shards;
  both now rest subdued and brighten with the music like the rest of the
  Audio Reactive shelf. Of the website's featured patterns, Stillwater Halo is
  a ring of light breathing over rippling water, Tiled Aurora Silk a turning
  hexagonal tiling of green, violet and rose, and Veil of Petals a flower that keeps
  unfurling from a lit heart. A copy of the old Peacock Mosaic Drift or Prism
  Fracture in a collection keeps the old graph until it is updated from the
  library.
- Firmware builds with fbuild 2.5.52 (2.5.51 before). ESP8266 sketches that
  use Wi-Fi and UNO R4 WiFi network sketches now build with fbuild instead of
  being handed to arduino-cli, nRF52840 boards build with link-time
  optimisation again, and the Raspberry Pi Pico W builds with fbuild. The
  Seeed XIAO nRF52840 and Arduino UNO R4 Minima still build with arduino-cli.
- Nine node type ids now match their labels (Tempo Clock, Color Temperature,
  Field Transform, Formula Pattern, Hi-Hat Shards, Crossfade Cycle, Network
  Ripple, Tile Symmetry and Transition Pool), and port names are consistent
  across nodes (`mids`, `select`, `enabled`, `color`, `rotation`,
  `subdivision`). Hue Shift, Adjust Color, Image and Beat Kaleidoscope all
  take their hue offset in degrees as Hue Shift. Saves that use the old ids
  are not migrated (see Upgrading from 0.8.0 above).
- Music Player patterns animate on a clock that runs slower in quiet passages
  and faster at loud peaks and fast tempos, instead of on raw track time.
- A Dwells & Bursts burst holds each change for two seconds after its
  transition, so its changes no longer run together.
- The Music Player starter opens with the full show: every bundled
  audio-reactive pattern, all 21 transitions, beat-led changes and Player
  Particles on loud passages.
- Audio patterns brighten close to evenly from 0% to 100% volume, decoded
  music rests in calm passages and swells like a room microphone hears it,
  and pulse inputs rise with the beat instead of being smoothed flat. Ten
  slow audio patterns move more and three that strobed are calmer.
- The Stage no longer shows a My Pattern label above the pattern name, and the
  status bar no longer shows a Frame fps chip that read as a second,
  disagreeing preview FPS.
- The Build Diagram turns the fuse block so the trunks leave its studs
  straight, hops ground runs over the +5 V runs they cross, and draws the
  power supply from its terminal side so the wires meet its screws.
- Popups close on Escape one layer at a time: Projects, Recover Snapshot,
  Board & Port, Arduino CLI, the code view, the hardware validation report,
  and the SD card prompt while nothing has been written to the card.
- The start scripts install the helper's dependencies at the pinned versions
  in `backend/constraints.txt`, and reinstall when either file changes.
- A draft release is marked a pre-release only for a tag with a pre-release
  suffix, and its notes state the signing state of each download.

### Fixed

- Power figures agree everywhere. The Board, Checks and the Build Diagram
  read one full-white draw per LED: a HUB75 panel is no longer planned as
  WS2812B strip, a 12 V WS2811 pixel counts about 60 mA instead of 25 mA,
  and an RGBW LED counts its white channel. The suggested supply now always
  rounds up; just past a 10 A step it used to round down into the headroom.
- Aurora Comet Foundry, Chromasonic Vortex, Glass Rain Resonator, Laser
  Monsoon Parade, Mainstage Confetti Singularity and Tidal Glass Meditation
  take their colour from the music again. Each wired a colour made from the
  sound into a pattern node's Color input. Those inputs became palette inputs,
  the wire was left pointing at nothing, and the node drew on its default
  palette. The music's hue now reaches each node as a palette built around it.
- Roseglass Quietude and Moonpool Aviary, two of the website's featured
  patterns, draw their backdrop gradient top to bottom again. It had run
  sideways since Gradient Frame's Vertical switch became an Angle.
- String Rainbow Conveyor, String Candle Garland, String Spectrum Conveyor and
  String Singing Candles no longer carry a palette node that nothing used,
  which Graph Health flagged.
- Firmware and preview agree on Blobs and Breathe at the palette ends, Game of
  Life's generation interval, the step rate of WaveSim, FluidSim and Turing
  Field, and mask rounding. A sketch that calls `random8`, `ease8`, `sin8` or
  other FastLED helpers keeps the FastLED include.
- A second board is checked against its own board target, not the first
  board's. ESP32-C3 GPIO11 is no longer offered: it powers the SPI flash.
- Each LED output draws from one power supply zone. A larger one is split into
  consecutive feeds per zone, with a warning naming the LED after which to cut
  +5 V.
- A looping Music Player no longer drifts and stops after about four and a
  half hours.
- Starters lay out after their node bodies load, so the Music Player starter's
  Transition Pool no longer opens on top of the collection.
- Formula Points attractors fill the frame, and Silk Attractor pulses on the
  beat.
- The Music Player's light lands with the sound in the preview.
- A pattern whose shelf the browser did not have no longer vanishes from a
  saved workspace, and saved files no longer carry React Flow's runtime
  fields.
- Security: a project file copied into the Projects folder by hand is no
  longer trusted to run its Formula and Code nodes, the Code node's preview
  sandbox closes `import()` and the ways to build code at run time, saved
  select text can no longer reach the sketch, the helper's radio relay refuses
  addresses on this computer, the Art-Net listener caps its universes, and the
  desktop window opens only web and mail links.
- The helper uses the fbuild installed with it, not another one on PATH.
- The HC-SR501 motion sensor is wired to the 5 V rail, and an analog sensor
  whose output can rise above a 3.3 V board's ADC reference is flagged.
- Help's support matrix link and clone step point at `main`.
- Help's About tab no longer says "public beta", and its saving guide no
  longer mentions graph JSON.
- The plain Raspberry Pi Pico builds with fbuild on the Earle Philhower core
  its board names, not the Mbed core, where a FastLED sketch failed on the
  core's Wi-Fi headers.
- Ctrl+Z and Ctrl+Y work while a property slider has keyboard focus.
- The desktop package builds on a computer with no developer tools. The helper
  had needed git to fetch FastLED and the other pinned libraries, and fbuild
  had needed uv to install its esptool; libraries now download as release
  archives and fbuild uses the bundled esptool.
- The Windows desktop app opens in its own window when unzipped from a
  download. Windows had marked the extracted files as coming from the
  internet, .NET refused to load them, and the app opened in the browser
  instead.

### Removed

- File → Import Graph JSON and Export Graph JSON. Save Project File As and
  Open Project File cover the same workspace; a bare graph JSON file no longer
  opens as a project.
- The pre-1.0 alias table that let saves from before the node renames open.
- Content trusted only in the first trust store (replaced on 2026-09-26) is
  asked about once more.

## [0.8.0] - 2026-11-16

The first release from `main`, the line heading to v1.0. Saves from 0.7 and
earlier are not migrated: the retired node types, properties and workspace
shapes listed in [versioning and releases](docs/release/versioning-and-releases.md)
are no longer recognised, so an older project can lose settings or show
unsupported nodes.

### Added

- Four more studio themes in View → Theme: Midnight (true black for dark rooms
  and OLED screens), Nord, Dracula and Gruvbox. Popup highlights and the Help
  getting-started accent now follow the theme's accent instead of staying cyan.
- Hardware: the TPS61023 1S 5 V boost module has a Feeds setting. Set to
  Controller, it powers the board's 5 V pin from a single lithium cell in
  place of USB, and the Build Diagram draws it under the board with its
  input fuse. Left on LED rail it works as before. A battery build with no
  controller supply now names the converter that fits its pack.
- Hardware: a 1S 10 A Li-ion protection board joins Pack Electronics, so one
  cell can power LEDs and the controller together. A board that both
  protects and charges, such as the TP4056 module, has a Use setting:
  Charging only wires it as the charger beside a higher-rated protection
  board. Adding it to an already protected pack selects that for you.
- Text and Clock Display have a Font select. Alongside the original 3×5
  capitals there are 4×6, 5×8 and bold 6×8 fonts with lower case and full
  keyboard punctuation; preview and firmware draw the same glyphs. Existing
  graphs keep the 3×5 font and generate the same firmware as before. Clock
  Display leaves a one-pixel column between digits in the new fonts.
- LED matrix: choose the corner the first LED sits in (Start corner) and
  whether the first run is a row or a column (First run), alongside
  Serpentine, so a panel wired from any corner in either direction maps
  correctly without a custom map. The Build Diagram rings LED 0 on each
  matrix and draws the direction of its first run, and data lanes on a
  matrix wired by columns are cut on whole columns. Existing projects are
  unchanged.
- Pattern Insights shows an estimated cost for each pattern: a render weight
  relative to a plain Plasma pattern, and the firmware RAM it would take on
  the project's canvas. Both are estimates for comparing patterns, not
  measurements from a board. The Pattern Collection picker shows the cost,
  sorts by render weight or estimated RAM, and has a Hide heavy chip.
  Existing scores are rescanned to pick up the render weight.
- Pattern Insights and the Add patterns picker weigh a pattern's RAM against
  the chosen board: the estimate is stated as a share of that board's
  internal-RAM budget, and Light, Medium and Heavy follow the share, so the
  same pattern reads heavier on a smaller board or a larger canvas. A build
  that keeps render buffers in PSRAM counts only what stays internal. With no
  board budget the band stays per LED.
- Pattern Insights shows an estimated flash size for each pattern, taken from
  the firmware it generates and fitted to four compiled show sketches. It is
  the pattern alone; a collection shares helper code and takes less than the
  sum.
- A pattern's render weight is now one number whatever the project: Pattern
  Insights times it in a short pass of its own on a fixed 32x32 grid and
  keeps the fastest of six blocks. It moves about 5% between scans, where
  the old figure moved about 15% and read higher on small grids. Existing
  scores are rescanned to pick it up.
- OLED and colour TFT fixed layouts draw in a 5x8 font with lower case, so a
  track title or pattern name reads as it was written. There is no Font
  property: the layouts were re-measured for the one font. An OLED row now
  holds 20 characters rather than 31, the boot card is titled "Design
  Studio", and an unwired panel reads "WAITING FOR SIGNAL / WIRE DISPLAY
  INPUT". On a colour TFT every row of words is 16 pixels tall, and the
  clock time and an LED output's level are larger. Not yet compiled or seen
  on a panel.
- The Add patterns picker on a Pattern Collection suggests running Pattern
  Insights when the library holds patterns with no current Studio Score. The
  suggestion is a strip in the picker: it can be dismissed, the scan can be
  stopped, and choosing and adding patterns never waits for it.
- Adding an SD card reader on the Hardware tab adds an Audio node set to
  Audio Decoder when the project has none.
- The Music Player and Music-synced SD Show starters open with twenty of the
  best built-in audio-reactive patterns in their Pattern Collection, and the
  SD Show starter opens with the demo track already analysed into a show.
  The Music Player starter previously loaded all 100 audio patterns.
- The Performance Generator's show plays only in the main LED preview; the
  node's "Show in main LED preview" switch and its own small canvas are
  removed.
- The app reloads itself when an update replaces the files behind it, so a
  new build shows on first launch instead of the second, and a popup opened
  just after an update no longer blanks the window.
- Checks offers Connect Audio on a Stereo VU Meter with no Audio input when
  an Audio node is on the canvas, and no longer adds a second "is
  disconnected" card for the same missing wire.
- The Pattern Collection picker's Rating chips can be pressed together, so
  Strong and Exceptional list every pattern scored 75 or better.
- Psydance is tagged best on an LED matrix. The Board settings no longer
  repeat the Report telemetry tooltip as a note under the switch.
- Twelve more bundled audio patterns are tagged best on an LED matrix. Two
  of them have names now: "My Pattern" is Sunset Bloom Spectrum and "New
  Group temp" is Citrus Spectrum Bars. Aurora Voice rests brighter, keeps
  its curtains lit between phrases and only leans its hue on a beat (about
  20°, at a 0.4 threshold): the beat used to spin the hue through 40 full
  turns, which read as a rainbow strobe. Cascade Surge leads with its rainbow
  ribbons over a cool bass wash in place of a flat red one. A personal copy
  of any of these four saved before the change stays in the library beside
  the bundled one.
- The MAX485 DMX transceiver and the Adafruit MIDI FeatherWing are bench
  parts on a new DMX & MIDI shelf, with pins assigned automatically and
  renders rebuilt from new 3-D models. A DMX node set to DMX512 and MIDI
  nodes set to DIN read them, adding a part brings its node, and Graph
  Health (and a button on the node) offers to add the missing part.
- Touch-screen Sliders and Dials and Web Remote sliders have a Scale setting
  (linear or log). A control wired to a log property takes its scale, and
  Match target range includes it.
- Audio Features has a Level output: Loudness lifted by Sensitivity (6.4× at
  the default, raw at 0), eased over 0.15 s and held to 0–1, ready for a 0–1
  input without a Smooth node.
- The band patterns (Bass Pulse, Bass Rings, Midrange Waves, Midrange Bloom,
  Treble Sparks, Treble Prism, Audio Cascade, Spectra Mosaic, Ember Pulse,
  Turbulent Bloom, Gravity Well, Hi-Hat Shards, Audio Flow, Color Trails and
  AnimARTrix) take an optional Audio input. While it carries audio, each
  unwired band follows its third of the spectrum as FFT Analyzer at its
  defaults would send it, so a first patch is one wire. Wired bands still
  win.
- Dance Flash has a Color select (Solid, Palette) and a Palette input;
  Palette runs the palette down the figure. Ember Pulse has a Color select
  (Heat, Palette) and a Palette input; Heat, the default, is still FastLED's
  HeatColor ramp.
- A Gamma setting on the LED output (Rendering, 1 = off) applies FastLED's
  video gamma to everything the output sends, before its Brightness, in the
  preview and in every sketch, so a finished graph no longer needs a
  trailing Gamma node. HUB75 outputs keep their driver's own curve.
- Math Switch has a Select switch: unwired, it picks A or B, so the node
  works as a manual A/B toggle or a remote control.
- Text and Clock Display have a Size (1–4) that draws the 3×5 font larger,
  each font pixel a square of that many pixels with the gaps scaled to
  match, for 32×32 and 64×32 HUB75 panels. Size 1 draws exactly as before.
- NTP Clocks have a time-zone picker: 41 city zones that follow their
  daylight-saving dates on the board and in the preview, plus UTC and fixed
  UTC offsets. Alberta and Manitoba have their own entries, on the permanent
  daylight time they adopted in 2026 (tzdata 2026c and 2026e). ESP32 uses `configTzTime`, ESP8266 `configTime(tz, server)`,
  and the UNO R4 WiFi applies the zone's rule itself. Graph Health warns
  about an unknown zone, and about NTP clocks on one ESP board set to
  different zones.
- Noise has a Contrast that spreads any type's field toward both ends of the
  palette, and built-in Simplex and Noise 3D presets. Plasma has a Style:
  Classic, Sine Grid or Sine 2D.
- A Network group in the Board's settings: hostname, DHCP or a static address,
  and Wi-Fi name and password. Every network feature on that board shares it,
  and each board in a multi-board project has its own.
- The DS3231 RTC as a bench part (Hardware → Clocks). A Clock set to DS3231
  reads it, and Graph Health and the Clock offer Add a DS3231 when it is
  missing.
- Frame Transform has a Mode (Exact or Smooth) and a per-second rate for
  Rotate, Scale and Offset X/Y. Smooth adds Edges and Sampling.
- Field Transform has Angle, Spin, Zoom, Tiles X/Y and Edges (Clamp, Wrap or
  Mirror).
- Shape Field draws a rose (Petals) and Gielis's superformula (Lobes, N1-N3,
  A, B), placed, sized and filled like its other shapes in Fill, Distance and
  Falloff.
- Shape Field's Spin keeps any of its shapes turning, in degrees a second.
- Shape, Text, Clock Display and Line have a Units select, 0-1 (the default)
  or Pixels.
- Power Switch can drive a plain RGB strip. On a Mosfetti or YYNMOS-4, set
  Load to RGB strip: channels 1-3 become red, green and blue, driven from one
  Color with Brightness at the board's own PWM rate, and channel 4 stays a
  separate load. The Build Diagram shows where each strip lead lands.
- Audio previews with the computer's microphone or line input before the part
  is on the bench; deploy still asks for the part.
- DMX / Art-Net and DDP Input have a Live output, for falling back to your own
  show when the source goes quiet.
- Nodes can fold less common outputs behind an "N more outputs" button; wired
  outputs always stay visible. RTC Clock, Accel & Gyro, Touch Pad and Keypad
  use it.
- Touch Pad has a Pad output per electrode, and Keypad a Key output per key
  and a Digit output (the last number key pressed, as printed).
- Accel & Gyro has a Shake output (g away from rest).
- Presence Sensor has a Connected output.
- Sensors with a Connected output have an Unplug toggle on their preview
  stand-in.
- The MIDI node has a Play note pad and a CC slider.
- IR Remote has an "Add kit remote" preset with the 17-key NEC kit remote.
- The Code node has A and B inputs, read as `a` and `b` in the loop.
- Audio → Hue Balance mode (default for new nodes), with Hue Start and Span;
  Weighted Sum is kept.
- Vibe 0-1 Output toggle; Pitch Detect Pitch class output; Frequency Band
  presets.
- Dance Flash Gap select (30 s, 1-2 min, 2-5 min).
- Adjust Color node: shift one colour's hue and scale its saturation and
  brightness in one node.
- Map Range "Clamp output" option holds the result between Out Min and Out
  Max.
- Compare chooses >, <, ≥ or ≤ and takes a Hysteresis band against flicker
  near the threshold.
- Smooth has an optional Fall time for fast-attack, slow-release levels.
- Palette Sampler "Ends" option (Wrap or Hold ends).
- Palette Sweep "Loop" motion.
- Palette Transform Black point control and its own preset palette.
- Harmony Palette Shade control.
- Palette Bank Index input picks a palette directly.
- Poline "trough" preset with a dark tinted middle anchor.
- Saturation's Keep Brightness, which does Color Boost's job and can also
  desaturate.
- Frame Switch's Select switch.
- A Trigger input on Random; Min and Max are wireable.
- Frame Feedback's Zoom + Turn transform.
- Zones' per-zone Fit.
- Frame Warp's built-in swirl, ripple and turbulence.
- Word labels on the symmetry group dropdowns.
- Scopes on Noise LFO and Envelope.
- Field Formula A and B values, so a constant needs no wired node.
- Wave Sim Splash X and Y inputs place splashes.
- Field Math's B Value stands in for an unwired B field.
- Field → Frame Low and High.
- Frame → Field Conversion (average, max, luma).
- Text Base input.
- Path Speed while T is unwired, and star, square and infinity shapes.
- Shape Scale with matrix (on for new nodes).
- Line Thickness.
- Rainbow Axis (String, Horizontal, Vertical) and a Pride 2015 Palette select
  ('none' is the rainbow).
- Plasma Scale.
- A Sunrise Trigger input that restarts the timed ramp.
- Board frame rate control beside Master brightness.
- An "LED outputs are on the Hardware tab" row in the sidebar's Output
  section.
- **Audio Features gains a Loudness output.** Energy and the spectrum adapt
  to the loudest moment of the last few seconds, so a quiet verse after a
  loud chorus reads nearly as energetic as the chorus. Loudness is how loud
  the sound actually is, 0 to 1 on the same scale as the Stereo VU Meter,
  from the microphone, line input, Music Player or a recording; the Audio
  node's gain sets how loud counts as full. Firmware reads it the same way
  on the board.

- **Internet radio on the Music Player.** Set Music Source to Internet Radio
  and list stations on the node, by stream URL or from a search of the
  radio-browser.info directory. The board streams them over Wi-Fi through
  the I2S amplifier and reacts to them as to a card; Next and Previous change
  station, and a panel shows the station and what is on air. A station that
  does not start within 12 seconds, or keeps dropping, is skipped. A
  `stations.m3u` on the SD card replaces the list without a new build, and
  the optional Phone Station Page picks stations from a phone, and with an
  access code adds and removes them. The preview plays the stations too,
  through the upload helper, and its patterns react to them. The board prints
  the station page's address on serial. Any ESP32 with Wi-Fi. Experimental.

- **Bluetooth music on the Music Player.** Set Music Source to Bluetooth and
  the board becomes a speaker a phone pairs with under Bluetooth Name: it
  plays the phone's music through the I2S amplifier, reacts to it as it does
  to a card, sends Play / Pause, Previous and Next back to the phone, and
  shows the phone's title and artist on a panel. No SD card needed. Classic
  ESP32 and arduino-cli only. Experimental: compiles for the classic ESP32,
  not yet run on a board.
- **Vibe, Song Structure and Pitch Detect read a show's song.** Song analysis
  bakes each detector's per-frame output beside the envelope, the show
  preview and pattern card play it back, and the SD player reads it from a
  new `ADET` trailer when a collected pattern uses one of the nodes, firing
  downbeat, drop and note-on once per frame on both sides. Waveform stays
  live-only. Analyse a song again to gain the tracks; older shows keep
  reading those nodes as inactive.
- **Several boards in one project.** The Hardware pane's board menu adds
  another controller; each bench part and LED output belongs to one board,
  and the Hardware pane, Build Diagram and Upload tab work on the board
  chosen in a selector strip, each with its own pins, wiring sheet, FQBN and
  port. Graph Health validates every board and names the board in its
  findings; a wire from one board's part into another board's pattern is an
  error. **Keep boards in time** makes the first board broadcast its clock
  and show state over the network so the others stay on the same frame and
  the same pattern. Experimental: generated, not yet compiled on hardware.
- **Library bundles.** Export a pattern, a palette or a whole collection
  (with its show profiles) as a file, copy it as a share link, or export the
  library; import by dropping files on the sidebar, pasting a link or JSON
  into its Import popup, or opening a link. Imported content is never
  trusted by the import itself: trust is asked for when it reaches the
  canvas, as for a dropped pattern, and an import never overwrites a library
  entry that has the same id but different content.
- **Arduino UNO R4 WiFi** can now sync NTP and receive Art-Net, sACN and DDP
  through its WiFiS3 library. Experimental until its first compile.
- **Dance Flash** stamps a 16×16 silhouette over a frame every two to five
  minutes and
  scales it to the largest square the matrix holds, centred: a DJ at the decks, a man dancing, a woman
  dancing, or the two together. Each flash picks one pose and may mirror it
  left to right. Place it after an audio-reactive pattern. A wired Beat input
  holds the flash for the next beat.
- The screen editor checks a design against the glass it is drawn for: each
  panel's measured size, resolution and touch surface set how large a control
  must be to hit, how far apart controls must be, and the smallest readable
  text, and Layout issues warn, in millimetres, where a design falls short.
- **Chart** and **Spectrum** screen widgets. A Chart plots a wired or bound
  number over time, one reading per interval, as a line or bars. A Spectrum
  draws live microphone or line-in audio as bars in a normal sketch. The
  preview and the device fold the spectrum into bars by the same rule, and
  only a design with one compiles LVGL's chart.
- **Web Remote** serves a phone control page over the board's Wi-Fi on ESP32
  and ESP8266: Buttons, Toggles, Sliders, Step Controls, Choice Strips,
  Colour Pickers and Text Entries, each an output of the node with its touch-screen widget's
  range, start value and output. Drag **Add control…** onto a property row to
  make the right control for it. The node is an operable remote in the
  preview, and **Phone preview** shows the page the board serves. Normal
  sketches support every control; shows and SD players read it through their
  control graph. A board without Wi-Fi is named in Graph Health.
- **Text Entry** screen widget: a one-line field that opens an on-screen
  keyboard when tapped and outputs the text once it is confirmed. Its text can
  feed any text input, and a wired Set replaces it while nobody is typing. In
  Run you type with your own keyboard. Only a design with a Text Entry
  compiles the LVGL keyboard, through a new `FLS-LVGL-WIDGETS` marker the
  helper reads.
- **Screen designs** can hold up to eight screens, drawn as tabs in the screen
  editor. A Button's **Go to screen** moves the glass to another screen when
  tapped, and a panel whose design has more than one screen gains a **Screen**
  input that picks one by number from the graph. The preview, the live touch
  screen, the normal sketch, the show and the SD player all follow the same
  rule. A design saved with one screen loads as a single **Main** screen and
  builds exactly as before.
- **Display Panel**'s **Show Status** and **Now Playing** layouts picture the
  LEDs live: the show or player streams its own LED canvas into the picture
  square ten times a second, so the picture moves and a collection of any size
  is pictured. This replaces Now Playing's baked artwork and its eight-pattern,
  144 KB flash limit, and nothing is baked at upload any more. A browsed
  pattern is named, not pictured. The preview and the device place and scale
  the picture by one rule. Experimental on glass until a bench row checks it,
  including beside an SD card on the same SPI bus.

- **Pattern Collection** entries gain a weight from 0 to 16 (default 1),
  calm / lively / peak tags, and a restart or resume entry. Weight 0 is
  skipped by automatic picks and can still be chosen by hand, from a timeline,
  or by a sequence step that names it. Restart clears the pattern as the
  transition that brings it in begins; Resume keeps what it was doing. The
  preview, the Pattern Slideshow, the Music Player and the Performance
  Generator share one pick rule. Equal weights over the whole collection keep
  the previous random order.
- **Sequence** order on the Pattern Slideshow and the Music Player loops the
  steps you edit: a pattern or a tag pick, a hold, and a transition. With Beat
  Transitions on, a Music Player hold counts beats. Previous and Next move
  between steps. Energy Pacing and Dwells & Bursts stay off during a sequence.
  An empty sequence holds the current pattern. A step follows its pattern when
  the collection is reordered, and picks by its tags while that pattern is
  out of the collection.
- The **Performance Generator** gains **Edit lanes**: pattern, transition,
  palette, speed, brightness, energy, flash, particles, and one lane per named
  float input, under the song's section bands, beat grid and energy envelope.
  Speed, brightness, energy and named inputs can ramp. An edit locks the
  section it falls in, and Regenerate keeps that span. Revert clears the locks
  and rebuilds the show. These show tools are experimental until a bench row
  compares the preview with the LEDs.
- The **Audio** node gains a **Noise gate** slider beside Gain for a
  microphone source, and both controls for a line input: the raw sample
  level (of 32767, default 500, FastLED's own) a sound must reach before
  analysis hears it. Raise it when room hiss moves the LEDs; 0 turns
  the gate off. Preview and firmware both apply it, and the preview now gates
  before gain as FastLED does, so a raised gain no longer lifts hiss through
  the gate.
- **Music Player** gains **Energy Pacing** (holds lean toward Min Time as the
  music grows more intense and toward Max Time as it calms) and **Dwells &
  Bursts** (an occasional hold of twice Max Time, and an occasional run
  of eight quick changes). Both are off by default; the preview and
  the SD player sketch both follow them.
- **Player Particles** gains a Frequency group: **Bursts in a Row** (1–8
  beats that each throw a burst), **Rest** (0–30 s before the next run;
  0 bursts on every beat) and **Min Energy** (beats quieter than this mean
  band energy do not burst). The preview and the SD player sketch both
  follow them; they replace the fixed three-burst, four-second cadence.
- The nodes the library audit found missing. Patterns: **Theater Chase**,
  **Color Wipe**, **Breathe** and a **Level Meter** bar for any 0–1 level.
  Effects: a **Glitter** overlay, a static **Frame Transform** (quarter
  turns, flips, a wrapping slide) and a **Mask** input on Blend that scales
  its opacity per pixel. Fields: **Gradient Field** (linear, radial,
  angular; offset and repeat), **Float → Field** and **Field Blur**. Audio:
  **Frequency Band** (one level from a Hz range), **Stereo Levels** (left,
  right, balance) and **Beat Phase** (a per-beat saw re-synced by Beat
  Detect, a bar phase and a count). Colour: **Palette Transform** (reverse,
  rotate, dim). **Text** takes a wired string and draws it at run time from
  one emitted font table. Inputs: a **DDP Input** frame source (xLights,
  LedFx, WLED) with a trust-held helper listener, **sACN (E1.31)** as a third
  DMX input mode (helper and firmware, with the universe's multicast group),
  and a **DIN (UART)** source on the MIDI node that deploys, drawn on the
  Build Diagram as the Adafruit MIDI FeatherWing. Outputs: a
  **Frame Stream** (DDP over the network or Adalight on the serial) and an
  **Analog RGB Strip** on three PWM pins. The Board gains a **frame rate**
  cap that paces every sketch and the preview alike.
- Four primitive nodes: **Color** (a picked swatch as a Color output),
  **Constant** (a number, accepting matrix-relative expressions such as
  `w/2`), **Logic** (and, or, xor, nand, nor over two booleans) and
  **Expression** (one number per frame from a formula over `a`, `b`, `t`, `W`
  and `H`, with the FastLED shims, the Code editor and the same trust gate and
  deploy validation as Custom Formula). Constant, Logic and Color also run in
  a show's control graph.

- **Frame performance tools** (experimental). Graph Health shows the frame
  rate a graph's LED wiring can reach on the chosen board, and the readiness
  strip shows it too. When the wire sets the pace, Graph Health offers fixes: a
  lower frame rate, a faster clock on APA102, HD108 and WS2801 outputs (their
  LED output gains a data-rate setting), **Split across pins**, or a parallel
  driver. **Split across pins** feeds one LED output from several data pins at
  once. The Board gains an **LED driver** choice where FastLED offers more than
  one, such as LCD_CAM on the ESP32-S3. Device telemetry reports render and
  send time separately, plus the three costliest nodes by name.

### Changed

- The Light theme is reworked. Nodes are white on a grey canvas with firmer
  borders, and category colours are darkened so they read on white. LEDs keep
  a dark backdrop in the preview, Stage and on each node, and the Build
  Diagram sheet, the minimap and the group bar no longer turn grey or black.
- Juggle no longer has a Trail control: it draws its dots fresh each frame,
  and a Trails node spliced after it gives them tails, so there is one fade to
  set instead of two stacked ones that washed overlapping dots out to white.
  A saved Trail value, and any wire into the old Trail input, is dropped on
  load. The bundled patterns that used it carry a Trails node with the
  matching decay, so they look as before. The Juggle starter's note and
  checklist now say to set the spliced Trails' Decay to 0.3.
- A Comment note grows to fit its text instead of cutting it off at four
  lines, so the starters' checklist notes read in full.
- Firmware builds against FastLED 3.10.9 (3.10.8 before) and fbuild 2.5.51
  (2.5.45 before). 3.10.9 builds ESP32-C3 and C6 as released, so the
  helper no longer passes them `-DFL_NO_EXCEPT=`.
  It also builds SAMD51 as released: the helper no longer patches the
  library, and a SAMD51 microphone sketch no longer forces software SPI.
  The helper's LVGL archive retry for fbuild on Windows is gone, fixed in
  fbuild 2.5.44.
- Serial parts' UARTs are allocated automatically: the radar and DFPlayer
  keep their fixed ports, then the DMX transceiver and the MIDI interface
  each take the lowest free UART. Graph Health names who holds a port when a
  board runs out. Every DIN MIDI node on a board reads the one jack through
  a shared reader.
- Sliders whose range spans decades move on a log scale: Color Trails' Trail
  length (the usual 10-18 s now sit about two thirds along), Breathe rate,
  Interval and Sequencer interval, Music Player and Pattern Slideshow hold
  times, Trigger debounce, One Shot hold and Buzzer pitch. Values are stored
  as before. Control Deck faders, MIDI faders and scene morphs follow the
  same scale; a deck pin or touch widget made earlier keeps linear travel
  until it is pinned again or its range is matched.
- Fire, Boids and Reaction Diffusion run at the same pace at any board frame
  rate down to 15 fps, and a board above 60 fps no longer speeds them up.
  Reaction Diffusion's Steps counts per 60th of a second.
- On a one-row strip, Path and Fourier Epicycles sweep their point (and
  Fourier's trail) along the strip, and Fourier hides its guide circles
  there. Matrices are unchanged.
- The built-in Kaleidoscope show pattern draws a six-segment kaleidoscope of
  a fine plasma, turning slowly in the show's palette and speed.
- The audio patterns' Energy setting is stored as `reactivity`, as a
  property and a port, so it no longer shares a name with Audio Features'
  Energy output and wiring Energy or Loudness into it is a deliberate
  choice. Show group inputs use the `reactivity` role in place of `energy`
  (Use Group Inputs, Pattern Slideshow and Music Player inputs, and the show
  and SD-player sketches); the show's Energy lane drives that role. Bundled
  patterns keep their wires.
- Speed on Bass Rings, Midrange Waves, Midrange Bloom, Treble Prism, Audio
  Cascade, Kick Shock, Vocal Aurora, Beat Kaleidoscope, Spectra Mosaic,
  Ember Pulse, Turbulent Bloom, Gravity Well, Rain Ripples and Hi-Hat Shards
  defaults to 0.5, the old look, and 1 now runs twice as fast. Bundled
  patterns look exactly as before.
- Gravity Well has a Color select and a Palette input. New nodes start on
  Palette, which colours the rings by distance from the well; R, G and B
  show on Solid, a wired Color still wins, and every bundled use keeps its
  look on Solid.
- Color Trails links its axes: one Flow speed, strength and scale drive rows
  and columns, and Independent axes shows separate X and Y speed, strength
  and scale (formerly amplitude and frequency). Persistence, a share kept
  per frame, is replaced by Trail length, the trail's half-life in seconds
  (0.1–120 s) timed by elapsed time. The bundled Color Trails patterns keep
  their look.
- Audio Features' Help points 0–1 inputs at Level instead of Loudness plus a
  Smooth node.
- Mirror has a Radial axis, the kaleidoscope fold, with Segments, Rotation
  and Spin (Tile Symmetry's), so the wedges can turn; glow is hidden for
  Radial.
- Button and Button Bank are one node, Button. It starts with one button and
  grows another with **Add button…** without rewiring the first; one shelf
  entry covers both. The Player Buttons and Screen template holds its three
  buttons as rows of one Button.
- Noise keeps fbm, Noise 4D, Worley, Plasma Fractal and Gabor. Simplex and
  Noise 3D are fbm presets, and Sine Grid and Sine 2D moved to Plasma with
  their own speed and scale ranges. Bundled seeds, show built-ins and the
  Help example are converted.
- LED strings, rings and corkscrews can have up to 4096 LEDs (was 300),
  positioned strings included, and the LED count is typed in. Segment
  networks stay at 300. String Particles' and Gauge's ring LED count can
  match any ring, and Stereo VU rail lengths go up to their 1024 limit,
  typed in.
- A saved Clock's UTC offset loads as the matching fixed-offset time zone.
- Scale with matrix (Shape, and Clock Display's analog face) sizes by a
  one-row strip's length.
- Formula Shapes is now Geometry Field: a Fibonacci spiral, golden-ratio rings
  or a Lissajous curve as a field. Saved projects that use it need the node
  added again.
- The RTC Clock is now Clock, a library node. Compile Time, Manual and NTP
  need no part, and NTP uses the Board's network.
- The Web Remote and radio station pages answer at the Board's hostname
  (fastled-board.local by default).
- Network checks ask the Board once (Wi-Fi name, hostname, static address) and
  their cards open that board's settings.
- Field Warp is now Field Transform, and its offset ports read "Offset X" and
  "Offset Y".
- Frame Warp keeps only its field and built-in displacement; turning and
  zooming a whole frame is Frame Transform's job.
- Shape, Text and Clock Display no longer read a position above 1 as a pixel,
  so a wired value overshooting 1 slides just past the edge instead of jumping
  to pixel 1. Set Units to Pixels for pixel positions.
- Pixel positions count from pixel centres on Shape, Text, Clock Display and
  Line alike (0 the first pixel, max_x the last).
- Line defaults to 0-1 Units, where 0 is the first pixel and 1 the last; a
  fresh Line still runs corner to corner. Lines saved with pixel ends need
  Units set to Pixels.
- Power Switch's Help example is now an RGB cove light that follows the
  matrix. A Power Switch RGB strip with a wire that can light it makes a graph
  buildable without an LED output.
- Encoder Position counts clicks rather than quarter steps.
- Presence Sensor Distance is in millimetres, like Distance Sensor.
- `previewPort` is renamed `udpPort` ("UDP port") on DMX / Art-Net and DDP
  Input.
- Custom Formula is renamed Formula Pattern, and its A and B sockets show by
  default.
- Motion Sensor's preview control is a latching toggle.
- A Button Bank added from the bench starts with one button on a pin.
- A DC-DC converter fed by a USB-C PD trigger takes the trigger's voltage as
  its source; the mismatch warning is gone.
- Ethernet copy and the network disagreement warning name all network nodes.
- Audio-reactive patterns draw their band and drum sockets by default.
- Bass Pulse's Bass defaults to 0.5; Kick Shock and Percussion Blobs play a
  slow demo beat while no drum is wired.
- Beat Flash has one Mode select (Lighten, Add, Replace) and a Color select
  (Solid, Palette); Intensity defaults to 0.45.
- Frequency Band's Hz sliders cover the EQ's 90 Hz-5.1 kHz.
- Beat Detect shows Attack and Decay under "Baked show".
- FFT Analyzer's Bands sets only the meter; the analysis split is fixed.
- Prism Storm is labelled Hi-Hat Shards; Color Trails' Seed is labelled
  Profile.
- Help examples for Vibe, Vocal Aurora, Beat Phase, Pitch Detect and Audio →
  Hue; added "which level to use" guidance.
- Dropdowns show readable names instead of internal ids.
- Gradient Sampler and Gradient Frame show their two colours as swatches;
  Gradient Sampler's six per-channel sockets are removed.
- Color Temperature takes Kelvin (1800-9000 K) instead of a 0-1 Warmth.
- Harmony Palette holds each harmony hue as a band instead of sweeping the
  hues between.
- Palette Sweep easing uses Ease's curves (saved values sine/quad/cubic become
  inOutSine/inOutQuad/inOutCubic).
- Step Value's Initial/Minimum/Maximum/Step accept any value up to ±1,000,000;
  Increase/Decrease/Reset can take Touch buttons.
- Map Range and Clamp show only the Value socket by default.
- A new Palette Bank starts with four presets.
- HSV ports read Hue / Saturation / Brightness consistently; HSV → RGB's byte
  units are labelled "0-255 wheel" with the Hue slider to 255.
- Custom Palette's strip numbers the stops its Color 1-4 inputs drive.
- Ease no longer offers Fast Approx (saved nodes keep it), and its in-out
  curves are titled "Ease In/Out".
- The Effects sidebar is grouped into Layer, Color, Geometry and Trails &
  Blur.
- Schedule Trigger reads an RTC Clock's DateTime from one wire. Start and end
  are time fields (seconds optional). Enable moved to Timing.
- Transform's Rate row names its unit and steps by 0.1.
- Array lightens by default, and its copy limit is 24 everywhere.
- Wave is unipolar by default, and its frequency steps by 0.01 Hz.
- Clock is renamed Tempo Clock, and Symmetry is renamed Tile Symmetry.
- Frame Feedback's mix port is called Opacity.
- Field Formula's x and y run 0 to 1, like Custom Formula's; new px and py
  give the pixel column and row.
- Fluid's Speed is now Quality (solver passes).
- Fractal Field's Spin is now Rotation.
- Fractal Field's Zoom is now Depth, zoom in doublings, so a steady ramp flies
  in evenly.
- Spin rows and ports show their units (°/s or turns/s).
- Several field and shape ports now read the same as their property rows.
- Wave Sim's wrap setting (now Wrap edges) covers both axes.
- Gradient Frame's Vertical switch is a wireable Angle.
- Shape Field's circle is named ellipse, matching Shape.
- Field Warp defaults to strength 2 with bilinear sampling.
- Image Sampling sits under Transform.
- Clock Display's Scale with matrix is greyed out outside the analogue modes.
- Fourier Epicycles' Persistence is a half-life (1 halves the trail every 2
  s).
- Every trail now uses one Trail knob (0 none, 1 longest, about a 2 s
  half-life) timed by the clock, on Confetti, Juggle, Scanner, Flow Field,
  Network Ripple, String Particles, Game of Life and Formula Points.
- Boids colours every mode except Solid from the palette; Spectrum is removed,
  and rows are enabled per colour mode.
- Renamed Radial Burst Arms to Rings, Blobs Scale to Size, Reaction Diffusion
  Speed to Steps, and Particles modes Gravity to Drops and Attractor to Chase.
- Ripple is now labelled Network Ripple, and Formula Points' attractor reads
  de Jong Attractor.
- Unit labels for Game of Life, Lightning, Network Ripple and Particles rates.
- Fire Turbulence steps in whole values.
- Noise defaults to fBm, and its Field type is labelled Sine Grid.
- Flow Field Scale range now spans the usable eddy sizes.
- Confetti's amount comes from Density alone; Speed is relabelled Color Drift.
- Starfield's description no longer promises streaks.
- Master brightness shows as a percentage on the Board and in the Control
  Deck.
- Music Player help no longer says the SD player only crossfades, and its
  Bluetooth and radio details moved into tooltips.
- Player Particles Style is a named list instead of a 0-16 slider (a saved
  number plays the default "rise").
- The show engines' timing is labelled Min Time (s), Max Time (s) and
  Transition (s), and the Performance Generator uses the same names
  (patternHold/transitionDuration renamed minTime/transitionSec).
- Pattern Slideshow always holds between Min and Max Time (default 8-30 s);
  Interval and the Transitions switch are removed.
- "Max volume (0-21)" is one label everywhere.
- Help lists all four TFT modules and says when to use Player Controls.
- A Performance Generator show plays in the main LED preview by default.
- Sequencer is renamed Crossfade Cycle.
- Info Display, Display Panel and Segment Display are renamed OLED Display,
  TFT Display and 7-Segment Display.
- The LED output's Supersample and Render scale are one "Render resolution"
  select (Half / Full / 2x smooth).
- **fbuild is the default build engine again.** The helper builds with fbuild
  whenever it is installed and falls back to arduino-cli when it is not. The
  three-minute wait on an unchanged ESP32 build that made arduino-cli the
  default was fixed in fbuild 2.5.22, so Board & Port no longer marks fbuild
  as experimental. A choice you saved there still wins.

- **The Windows desktop app opens in its own window.** It no longer opens a
  browser tab and a console window. The Studio appears in a native window
  drawn by the Microsoft Edge WebView2 Runtime that is part of Windows, and
  closing it stops the app. External links still open in your browser, exports
  ask where to save, and launching the app again brings the open window
  forward. Compiles, uploads and file dialogs no longer flash console windows.
  The window stays sharp at any display scale and when moved to a monitor
  with a different one. Without WebView2 the app falls back to your browser. macOS and Linux still
  open in the browser.

- **The Windows bundle can be packed for the Microsoft Store.** `npm run
  package:desktop -- --msix` also writes an MSIX package with the app's icon
  and Store logos; the launcher executable now carries the app icon too. See
  `docs/release/microsoft-store.md` for building, local testing and
  submission.

- **Projects and My Patterns move to Documents.** Saved projects and patterns
  now live in `Documents/Design Studio for FastLED`, where you would look for
  them and where uninstalling the app cannot remove them. The first start
  after updating moves them from the app-data folder, one file at a time,
  without overwriting anything; downloaded toolchains and build caches stay
  in app data.

- **Audio patterns follow the energy of the music.** Every bundled audio
  pattern except the fourteen promoted saved patterns now rests subdued
  while the music is quiet and, as it gets louder, gains colour, then full
  brightness. The response follows a smoothed loudness
  level, never single beats, and sits at the end of each pattern as
  ordinary nodes. The stage follows Audio Features' new Loudness, so a
  quiet verse rests and a loud chorus lights however loud the song was a
  moment ago, and it lands within about a tenth of a second of the sound.
  Its ranges are sized to a microphone at gain 1 hearing music in the room,
  so the brightness and colour actually move on a laptop mic; louder
  sources simply hold the stage open.
  Harmonic Shard Array's polygon no longer leaves the panel on loud bass.

- **Previous Pattern**, **Next Pattern** and an encoder now change the pattern
  on the LEDs straight away, with nothing to confirm. A single step while a
  pattern is holding gets the show's usual transition; a step during a
  transition cuts straight to the new pattern, so stepping fast lands on each
  pattern in turn. Panels name the new pattern the moment a step lands. The
  **Confirm** control is gone from Player Controls, the Slideshow, the Music
  Player and the **Pattern Deck** screen template, and saved wires into it are
  dropped on load. **Show Status** and the OLED **Pattern Browser** lose their
  browsing rows, and the **Highlighted pattern** and **Browsing** screen
  fields are removed. Show Status's picture moves down into the space the
  browsing rows left. The **Browse a Slideshow** starter steps the slideshow
  with its encoder.
- Sketches wait for a fixed deadline at the end of each frame and send it
  once. FastLED's `delay` re-sent every frame at least twice, so long strips
  now run up to twice as fast. Nodes whose pixels never change are drawn once.
  Plasma, Pride2015, Pacifica, TwinkleFox and TreblePrism draw with integer
  maths, which is 30 to 450 times faster on an ESP8266. They look the same,
  except that TwinkleFox gives each pixel a new twinkle schedule. Its preview
  and LEDs now agree; before, the float hash differed between the two.
- Every other pattern that cost 10 ms or more a frame on an ESP8266 now draws
  with integer maths too: the audio patterns from Prism Storm to Ember Pulse,
  the noise, field, polar and symmetry patterns, Kaleidoscope, Colour Trails,
  Array, Blend, Frame Feedback, Truchet, Wireframe 3D, Formula Field, Formula
  Points and Fourier Epicycles. Turing Field, Slice Tiling, Reaction
  Diffusion, Custom Formula and Animartrix stay float. The preview runs the
  same integer code, so it matches the LEDs. Field Noise and Turbulent Bloom
  now use FastLED's `inoise8` in the preview as on the LEDs, so their texture
  changes slightly. Midrange Waves uses the full colour range. Frame Feedback
  modes without an integer form fall back to Screen.
- The Music Library analyses songs without Essentia. Beats, tempo, key and
  mood now come from an analyzer built on FastLED's own audio detectors, with
  an offline beat tracker that reads the whole song. On a 41-song test library
  it matched the tagged tempo as often as Essentia did, and its beats landed on
  the kick drum in 33 songs where Essentia's did in 24. Analysis is about five
  times faster, the 2.5 MB WebAssembly download is gone, and the app no longer
  bundles AGPL-licensed code. Songs analysed before this change keep their saved
  analysis until they are analysed again.

- Regenerating a performance show writes one ramp where it used to write a
  short ladder: buildups, silence, and the five-second brightness fade at each
  end of the song. A saved show that does not use a ramp or a named input stays
  byte-identical on the card. A show saved with the old whole-show edit freeze,
  and no lock list, still stays frozen until Revert. New collection and show
  fields load as weight 1, no energy tags, restart, and no sequence.
- A new **Player Particles** node starts with Enabled on, so wiring it into
  a Music Player shows bursts at once. Saved nodes keep their own setting.

- The **Node Reference** in Help is rewritten for every node. Each page now has
  its own overview, set-up steps where hardware or assets are needed, copy for
  every port, and a hand-made Try it live example that features that node and
  is drawn exactly as it looks on the canvas. Input and hardware pages, which
  used a sketched box diagram and generic text, now use the same layout as
  the rest; the copy that described the old Touch Screen controls, Beat
  Detect's live diagnostics and MIDI velocity was corrected along the way.
- Overlapping nodes are merged: Sin, Cos and Abs are one **Function** node
  (sin, cos, abs, sqrt, square, floor, round); Mod is Math's `modulo` and
  Complex Wave's operations are Math's (`average` added); CHSV is HSV → RGB
  with a hue-units select (degrees or FastLED bytes); Blend Colors is Gradient
  Sampler; Circle is Shape's ellipse; Field Lerp is Field Math's `mix` with a
  wireable T; Fade to Black is Brightness; XY → Index is removed. Color
  Temperature's control is now named `warmth`. A saved pattern that holds one
  of the merged nodes shows it as an unknown type until it is replaced.
- A second round of merges: Fire 2012 is Fire's **fire2012** style; Fractal
  Noise and Gabor Noise are Noise's **fbm** and **gabor** types, with
  Octaves, Frequency and Orientation inputs and a field output they lacked;
  Counter and BeatSin are **Wave**, which gains a Hz or BPM rate, an Offset
  and a Unipolar switch (a unipolar sawtooth is the 0–1 ramp, a unipolar sine
  at a BPM is beatsin, now on the shared clock so Master Speed reaches it);
  Distance Field is Shape Field's **falloff** mode (0 on the shape, rising to
  1 at Range beyond it); Spectrum Bars is Spectrum Visualizer's **Three
  Band** style, whose unwired bands read the spectrum's thirds; the
  Particles **swarm** mode is gone, as Boids does it. Renamed: Formula Field
  is **Formula Shapes**, Fractal is **Fractal Field**, Touch is **Touch
  Screen**, Buck Converter is **DC-DC Converter** and Transitions is **Transition Pool**. Moved:
  Kaleidoscope to Effects, Image and SD Video to a **Media** shelf, and the
  Ethernet, DC-DC Converter, battery and PD trigger parts to a **Hardware**
  category of their own in the Help reference. The bundled patterns, live
  examples and node cards follow; pre-1.0, no save migration.
- Transform's Rate runs from −360 to 360, so it turns counter-clockwise,
  shrinks or slides back; Angle shows only for translate. Clock Display
  drops its Seconds Today, Valid, Day and Month inputs: DateTime from an RTC
  Clock is its one clock feed. Sunrise's Start and Duration are typed
  seconds since power-on.

- A generative show compiles as a controller sketch plus one header per
  pattern (`pattern_0.h`, `pattern_1.h`, …) in the helper's sketch folder, for
  uploads, capacity checks and binary exports. View Code and Export .ino show
  the same sketch as one file, with each pattern's header marked as a block.
- The LED Output pane now draws a ring, a corkscrew and a positioned string in
  their real shape, where the node's own preview already did, instead of as a
  straight row of LEDs.
- A ring, corkscrew or positioned string can now be driven by the Music Player
  and by the music-sync SD player. Those sketches compose into one canvas and
  copy it through the same LED map the normal sketch bakes, so the pattern on
  the bench matches the preview. Graph Health no longer refuses those forms in
  a show, and a serpentine, tiled or custom-mapped matrix now takes its wiring
  map in those builds too, where it was silently driven row-major before. The
  SD player also takes a string its length instead of the unused grid defaults.
- A pasted FastLED classic such as DemoReel100 now moves in the Code node's
  preview as it does on the board. The Global section runs once and keeps its
  variables across frames, so a `gHue` counter advances instead of resetting;
  `uint8_t` and the other 8- and 16-bit types wrap at their width; and
  `EVERY_N_MILLISECONDS`, `EVERY_N_MILLIS` and `EVERY_N_SECONDS` fire on the
  preview clock. `leds[i] += c` saturates and `leds[i] |= c` takes the
  per-channel maximum, as FastLED's operators do. The firmware is unchanged.
- An RTC Clock synced by NTP now keeps real time in generative-show and
  SD-player firmware, not only in the normal sketch. Those builds bring up the
  same Wi-Fi or wired Ethernet connection, with the same credentials and
  addressing, so an LED Clock Display, a screen or a Schedule Trigger in a show
  reads network time. Graph Health no longer refuses an NTP clock wired into
  those builds.
- Screen design widgets may now overlap. Later widgets draw over earlier ones,
  and the designer can bring a widget forward or send it back (Ctrl+] and
  Ctrl+[). Only controls take a touch, so text or an image over a button lets
  the press through; two controls over each other are reported. A new
  **Container** groups widgets: drop widgets inside it, or draw it round them,
  and they move, copy and delete with it and are clipped to its edge. On the
  panel it is an LVGL parent object, so the LVGL configuration is unchanged.
- Screen designs gain a **Marquee**: one line of text that keeps travelling
  across, entering on the right, at a speed you set. Unlike a scrolling Text,
  it moves even when the text fits, and new text carries on from where the old
  had reached. It runs in the designer preview and on the panel, and needs no
  change to the LVGL configuration.
- Screen designs gain a **Colour Picker** and an **Arc Gauge**. The Colour
  Picker is a hue strip: drag along it to output a colour at its own saturation
  and brightness, or wire a colour to its optional Set input to move it. The Arc
  Gauge shows a ranged number as a 270-degree arc with the formatted value in
  the middle. Both run in the designer preview, the live touch surface and all
  three firmware builds, and need no change to the LVGL configuration.
  Dragging the Touch node's Add control socket onto a colour input — Solid
  Colour, Text, Line, Blend, Gradient, Circle and Shape fills, and the other
  nodes that hold a colour of their own — makes a Colour Picker that starts at
  that colour.
- Screen designs gain two touch controls. **Choice Strip** shows two to six
  options from a comma-separated list and outputs the chosen one, counting the
  first as 0. **Step Control** has minus and plus keys that move a value one
  Step inside its range, repeating while held. Both have an optional Set input,
  and a new Step Control wired to a property takes that property's range. On
  the panel they are built from LVGL buttons and labels, so the LVGL
  configuration is unchanged.
- Lithium battery power planning now supports exact-cell series/parallel packs,
  combined or separate protection, balancing and charging boards, and
  catalogue-defined non-isolated 5 V converters. Build Diagram derives the
  protected source window, sizes uncapped full-white current, wire and fuse,
  checks fuse-class interrupt rating and converter limits, reports runtime,
  and draws a dedicated Battery Assembly sheet with B-/P- separation and a
  fused `+BATT` output. The feature adds no firmware and remains experimental
  pending three physical reference builds and independent electrical review.
- The YYNMOS-4 four-channel MOSFET board (the LR7843 revision) joins the
  Hardware shelf as a Power Switch for LED rails and heavier DC loads: four
  opto-isolated channels, 1 to 4, each switched from its own On and dimmed
  from its own Level at 500 Hz, 7-28 V, 5 A a channel and 10 A for the board.
  Its pins read PWM1 to PWM4, and the Build Diagram draws a ground on each of
  its GND1 to GND4, since every input is its own optocoupler. Its gate drive
  cannot work from a 5 V rail. It is modelled from a seller listing, and its
  terminal order follows the family's earlier boards, so it stays experimental
  until a bench run confirms both.
- Two VL53L0X or VL53L1X sensors can share one I2C bus. Give each its own SHDN or
  XSHUT pin and an address from 0x30 to 0x33. One sensor on its own still uses 0x29
  and leaves the shutdown pin unconnected. This stays experimental until a
  tape-measure check is recorded.
- Displays on the Hardware tab now show their live output on the module's own
  screen. OLED and colour TFT panels show the picture the evaluator draws,
  including a mounted screen design. Segment modules light the segments,
  colon and points the firmware would. A rotation set for an upside-down or
  sideways mounting shows that way on the bench, as it would on a real panel.
  The XC4630 shield is pictured from behind, so its screen is not shown.
  The ESP32-2432S028R shows its output on the board's own screen, which is
  also where the display is configured, instead of beside a second module.
- Indicator LEDs on the Hardware tab now light as they would on the real
  parts. Power LEDs on modules and ESP32 boards glow. Relay channel LEDs light
  while their channel is on, and Mosfetti channel LEDs dim with their
  channel. IR receiver indicators light while a key is held on the node. The
  ZY12PDN's LED shows the colour of its requested voltage.
- The Arduino Nano, Nano Every, Uno R3, Uno R4 Minima and R4 WiFi,
  nRF52840 DK and Nucleo-144 pictures no longer show TX, RX, user LEDs or the
  R4 WiFi matrix lit. An idle board lights only its power LED, which now glows
  on the Hardware tab. The Arduino power LEDs are green, and the Uno R3's L
  LED no longer sits on top of a resistor.
- New SD Video node plays a video from the SD card. Drop a video on the node and
  Studio shrinks it to the LED canvas and keeps it as raw frames; Write to card
  copies the clip to a card in a reader, and the sketch reads it back frame by
  frame with no decoder on the board. ESP32 boards only, in a normal sketch, and
  the deploy check needs an SD Card part on the bench. Clips stay in this
  browser, not in the saved project.
- An LED String can now be laid out by position. Choose Positions under String
  Layout and each LED sits at its own spot on a canvas you size, reading the
  picture under it smoothly: hang the string in a curve with the Catenary preset
  (sailboat masts), or type an x,y pair per LED. The LED Output node draws the
  string over its canvas. Music Player and SD player builds do not support a
  positioned string yet and say so before upload.
- The LED output gains a Render scale setting (Rendering group) for matrix
  panels: `1/2` renders the graph at half the panel's resolution and upscales it
  smoothly onto the LEDs, a quarter of the render cost and memory on a large
  panel with a softer picture. It cannot combine with Supersample, and the
  live preview shows the same upscale.
- The LED output gains a White point setting (Rendering group): pick the colour
  temperature the LEDs treat as white, such as Tungsten100W for a warmer white.
  It is emitted as `FastLED.setTemperature` in normal, show, player and stream
  sketches, and it lowers brightness because it scales the channels. The live
  preview is unchanged.
- Pride 2015 gains a Palette port: wire one and it becomes Kriegsman's
  colorwaves, the same sweep and breathing wave read through your palette. Left
  unwired it is the rainbow it always was. Fire gains a Fire Style: `smoke`
  drifts a second noise layer up through the flame and dims it. Particles gains
  a `luminova` mode: noise-steered emitters that spiral over the matrix and
  leave soft fading trails.
- New Fluid field node: stable-fluids smoke at LED resolution on a wrapping
  canvas. Dye comes out as the field, and the flow comes out as two velocity
  fields so Frame Warp can carry a picture along it. Inject dye anywhere, fire a
  puff on a trigger, or stir it with a Field Formula through the force inputs.
- New Gauge node: shows a 0 to 1 value as a bar, a ring, an arc or a dot, in
  any direction, with optional blocks, a held peak marker, and a base frame
  underneath. Ring and arc land on the pixels an LED ring reads. Put a Map
  Range in front of a sensor to scale it.
- New Fractal field node: Julia, Mandelbrot, Newton and Burning Ship sets, with
  c, zoom, centre and spin as ports (wire an LFO to morph a Julia set or fly
  into a Mandelbrot one) and a smooth colour option. Iterations run 8 to 64.
- New Automaton field node with four cellular automata: elementary rules that
  scroll down the canvas (rule 90 draws Sierpinski's triangle), cyclic spirals,
  Brian's Brain, and falling sand that piles up and clears. A rising Reset
  restarts it.
- New Digital Rain node: falling streams with bright heads and fading tails,
  with density, speed, tail length and flicker. Direction is down, up, left or
  right, so a string can run the rain along its length.
- Five classic light effects join Patterns: Candle (one flame or one per
  pixel), Lightning (random strikes of two to five flashes, or one per trigger),
  Heartbeat (a lub-dub pulse at a set BPM), Sunrise (night blue to warm white,
  timed or driven by a progress input) and TV Simulator (scene cuts between
  coloured blocks).
- New String Particles node: particles drawn along a row, a column, or the
  pixels an LED Ring reads. `drift` wanders and fades; `meteors` fires a streak
  with debris on each trigger, over a noise bed. Set Ring LEDs to the LED
  output's LED count and every particle lands on a ring pixel.
- Noise, Field Noise and Fractal Noise gain a Noise Shape: `ridged` gives sharp
  bright crests and `billow` gives rounded lumps with dark creases. Noise's
  Worley variant gains a Worley Mode (`f1`, `f2f1`, or `edges` for thin lines on
  the cell borders), and Flow Field gains a Flow Mode: `curl` steers particles
  along the noise's curl, so they swirl without piling up. Every default is the
  old look.
- Path gains a Custom shape: type x,y pairs from -1 to 1 into Custom Points
  and the point glides along a smooth closed curve through every one. It reads
  the same text as Fourier Epicycles, and anything that is not an outline draws
  the circle. The sketch bakes a 128-point table into flash (1 KB).
- Wave Sim gains Half Duplex, which shows only the positive half of the wave so
  crests read as raised water, and Wrap X, which is on as before; turn it off and
  the left and right edges reflect waves instead. A one-row canvas already gives a
  one-dimensional wave.
- Noise and Field Noise gain Wrap X, which joins the left and right edges
  without a seam for an LED ring or corkscrew canvas. It blends the field with a
  copy of itself shifted one canvas width, keeping contrast, at the cost of a
  second noise pass per pixel.
- Gradient Frame and Gradient Sampler gain a Mix Mode: `rgb` (the default, so
  every saved graph is unchanged), or `hsvShort` and `hsvLong`, which travel round
  the hue wheel the short or the long way like FastLED's `SHORTEST_HUES` and
  `LONGEST_HUES`. The sketch uses `blend` on `CHSV`, so it matches the preview
  to a count or two.
- Polar Gradient sweeps a palette around the canvas centre by angle, by radius,
  or a spiral of both, with spin and radial scroll over time. Repeat rounds to
  whole turns, so the angular sweep has no seam and reads as a wheel on an LED
  ring.
- Harmony Palette builds a 16-stop palette from a colour-wheel harmony
  (complementary, analogous, triadic, split complementary or tetradic) around a
  base hue. Hue, Saturation, Value and Spread take wires, and the sketch
  rebuilds the palette live with `CHSV`.
- Noise LFO is a signal node that drifts smoothly between Min and Max, the
  FastLED modulator idiom that Random's fresh draw every frame is not. Speed,
  Min and Max take wires; Octaves (1–3) and Seed shape it. The sketch reads
  `inoise16`, so the curve differs slightly from the preview's simplex noise.
- Waveform draws the raw audio waveform over a base frame as a line, filled,
  mirror or ring trace, in a palette, with gain, thickness and smoothing. The
  ring follows the inscribed circle, so an LED Ring shows it. The sketch
  publishes 128 peak-preserving samples and only when a Waveform node is
  present; without audio it draws a flat trace.

- Pitch Detect reads a single voice or instrument: Hz, MIDI note, a one-frame
  Note on pulse, Velocity, Confidence, and the musical key (root, minor,
  confidence). It listens from about 175 Hz to 1 kHz. FastLED's own pitch
  detector cannot voice with the 512-sample chunks its I2S input delivers, so
  the firmware runs the same autocorrelation over the chunk directly; key
  detection is FastLED's. The sketch includes the helper only when a Pitch
  Detect node is present.

- Song Structure reads FastLED's downbeat, buildup, drop, tempo and mood
  detectors: one-frame Downbeat and Drop pulses, Beat number, Measure phase,
  Building with its progress, Drop impact, Tempo stable, Valence and Arousal.
  The sketch registers the detectors only when a Song Structure node is
  present, and a baked show reads them as inactive.

- Vibe reads FastLED's MilkDrop-style detector: bass, mid and treble relative
  to the song's own average (1.0 means average), smoothed copies, and a spike
  flag per band. Effects driven by it look the same at any volume. The levels
  fade to zero when the music stops. The sketch registers the detector only
  when a Vibe node is present.

- Palette Bank eases from one palette to the next instead of cutting, with
  FastLED's `nblendPaletteTowardPalette` on a 10 ms clock in the sketch and a
  byte-for-byte copy of it in the preview. Blend sets the speed; 0 keeps the
  old instant switch.

- Three included patterns show off the new pattern nodes: Breathing Rosette
  breathes a Slice Tiling through a slow sine, Liquid Mirage swirls Worley
  noise through Frame Warp and Frame Feedback, and Truchet Beat Maze rerolls
  a 10 PRINT maze on every beat. The library now holds 73 patterns.

- Fourier Epicycles redraws an outline — heart, star, square, infinity, the
  Path curves, or up to 128 of your own points — with a chain of rotating
  circles taken from its Fourier series. A fractional Harmonics knob grows one
  circle into the full outline, and the pen leaves a fading trail that stays
  a continuous line at low frame rates. The coefficient table is baked into
  the sketch at 12 bytes of flash per circle, and the drawing matches the
  preview byte for byte.

- Turing Field grows McCabe's multi-scale Turing patterns, labyrinths inside
  labyrinths that keep reorganising, with two to five nested scales and a
  reset input. Reaction Diffusion gains a Field output carrying its V
  concentration, at no extra firmware RAM, and named Spots, Stripes, Worms,
  Coral and Mitosis presets tuned for its solver. Custom stays the default.

- Truchet Tiles draws deterministic, rerollable arc and line networks across
  square or hexagonal lattices. Cell count, glow width, scrolling, and rotation
  are wireable, with shared preview and firmware distance geometry.

- Field Symmetry and Symmetry repeat scalar fields or finished frames through
  nine square and hexagonal wallpaper groups. Cells, rotation, spin, and
  offsets are wireable, and one shared fold keeps preview and generated
  firmware aligned.

- Frame Warp adds Milkdrop-style per-pixel displacement to any frame. Two
  fields steer X/Y source reads while centred zoom and rotation shape the
  feedback motion; clamp, wrap and black edges and nearest or bilinear sampling
  match between the browser preview and generated firmware. The new shared
  sampler also replaces the private copy used by 3D transitions.

- Slice Tiling adds recursive solid/void polygon slices on hexagonal, square,
  and triangular lattices, with twelve morphable presets, custom hexadecimal
  patterns, tileable vertex warping, and matching preview/firmware geometry.
  Its Cell output holds one value per polygon: multiply it into the Field
  output with Field Math and each polygon's slices take their own palette
  colour, reshuffled by Seed. The node's help example is that graph.

- Field Levels, Field Lerp, and Shape Field begin the procedural-pattern
  expansion. Shapes now share signed-distance primitives between preview and
  generated firmware, and Shape Field can emit either coverage or a signed-
  distance ramp for smooth field morphs.

- The MonkMakes Mosfetti joins the Hardware shelf as a four-channel Power
  Switch for small DC loads. Each channel, A to D, has its own On and Level and
  dims at 1 kHz, and the Build Diagram lands each wire on its lettered pin. A
  Power Switch now takes its channel count from the board chosen, as a relay
  module does. Experimental until a bench run is recorded.

- Copy Graph Link warns when the link is past about 30 KB. The link is still
  copied, and the warning points at Save Project File, which keeps a project
  that size without relying on a URL.

### Changed

- The bundled audio patterns no longer carry a Beat Flash. Twenty-seven
  library patterns flashed white or a palette colour on every beat over the
  pattern underneath; the flash is gone and the pattern's own frame runs
  straight through, with the Beat Detect that only fed the flash removed too.
  The node remains in the library for patterns of your own.
- Opening a group tidies it: the nodes glide into columns and the view fits
  them, so a bundled pattern opens readable rather than wherever its seed
  left its nodes. The main graph is left as laid out.
- Player Particles now come in volleys: three beats in a row each spawn a
  burst, then the sparks rest four seconds, in the preview and on the SD
  player. Every beat spawned a burst, which at dance tempos never let the
  sparks clear.
- The Music Player fades a pattern that listens to audio to black when the
  track goes quiet and brings it back when the music returns, in the preview
  as the SD player already did on the device. A pattern with no audio node
  keeps playing; the fade crosses with a transition between the two kinds.
  The SD player now fades only those patterns, where before it faded them all.

### Fixed

- Boards fbuild has no environment for (22 of the 61 offered, such as the
  LOLIN S2 mini and Pico W) build with arduino-cli where it is installed.
  They had stopped on "no fbuild board mapping" since fbuild became the
  default engine. The LOLIN D1 mini now builds with fbuild.
- An ESP8266 sketch that uses Wi-Fi builds with arduino-cli where it is
  installed. fbuild fails to link it.
- An Arduino UNO R4 WiFi sketch that uses the network builds with arduino-cli
  where it is installed. fbuild does not find the board's WiFiS3 library.
- A sketch that reads only Audio Features' Level or Silence now compiles. The
  loudness they are derived from was published only for the Loudness output.
- A sketch with two LED outputs of different shapes now compiles when no node
  reads the LED count. The cleanup left half a declaration behind.
- Fifteen more boards build with fbuild: the XIAO, LOLIN and Adafruit
  ESP32 variants, WeMos D1, HUZZAH ESP8266, Pico 2 W, Micro, Pro Micro and
  the Feather nRF52840.
- An nRF52840 DK sketch no longer fails at link with fbuild (`offset out of
  range`): its environment is built without link-time optimisation.
- The capacity meter no longer overstates RAM on an ESP32-S3 built with
  fbuild, which counted a 50 KB placeholder section as used memory.
- A HUB75 sketch now builds on the Arduino CLI engine. The helper installs
  the pinned HUB75 library on first use, as it already did for fbuild.
- The LED preview no longer stays black after the computer sleeps or locks.
  It lost its graphics context and now redraws without it.
- Patterns that failed to compile on Adafruit SAMD boards (Feather M0 and M4,
  Grand Central, Matrix Portal) with "call of overloaded 'max' is ambiguous"
  now build.
- The ESP32-H2 builds with fbuild. It had stopped on "unknown board
  'esp32-h2-devkitc-1'".
- A DMX512 input compiles again. Its library does not build on the current
  ESP32 core, so the sketch now reads the DMX line itself; there is no
  library to install on either build engine.
- A SAMD51 microphone sketch failed to compile with
  "'_failed' was not declared": firmware cleanup removed a member of the
  capture class.
- A SAMD51 microphone sketch built with Arduino CLI now installs the
  Adafruit Zero I2S and Zero DMA libraries it needs.
- The wire-time estimate for SM16824E LEDs uses FastLED's corrected 1.2 µs
  bit, not 1.3 µs.
- Live Stream maps a panel layout and a custom XY map the way a flashed
  sketch does. It had streamed both as one plain matrix, so tiled and
  custom-wired outputs showed a scrambled picture.
- The demo track is no longer stored again in the browser each time a show
  starter is opened. It is read from the app, so a project that holds it also
  plays it in a browser that never opened the starter. Copies stored by
  earlier opens are left in place.
- The built-in Simplex2D show pattern runs at the pace it had before Noise's
  types merged, at every show speed, in the preview and on the board. It had
  run 2.5 times slower.
- String Particles' trails and Formula Points' Lissajous and rose trails
  stay as bright and unbroken at 30 fps as at 60, and Particles' Rate spawns
  as many a second at any frame rate (Rate 0.3 at 30 fps spawned about 15%
  fewer).
- Radial Mirror lights a one-row strip: the fold's source landed below the
  row, so the Kaleidoscope show pattern and bundled radial patterns drew a
  strip black.
- Two DIN MIDI nodes on one board no longer split the jack's bytes between
  them.
- Short trails are as bright at 30 fps as at 60: Confetti, Juggle, Scanner,
  Trails, Ripple, String Particles, Formula Points and Fourier Epicycles
  drew a trail up to 8% brighter, with up to a quarter more lit pixels, on a
  board running at half the frame rate.
- Graph Health and the deploy gate refuse a MIDI node set to DIN inside a
  collected pattern. A show or Music Player built it without a jack reader,
  so it sat idle on the board while the preview played.
- Help's node cards show long names in full, such as DMX Transceiver, MIDI
  Interface and DC-DC Converter, in smaller type instead of cutting them
  off.
- Centred patterns work on one-row strips, rings and corkscrews: Geometry
  Field's Lissajous no longer renders near-black, Shape Field's default
  circle is no longer a speck, Path and Fourier Epicycles have room to move,
  and formula `cx`/`cy` read the strip's middle row instead of its bottom
  edge. Shape Field, Path and Fourier size by the strip's length. Every
  matrix renders unchanged.
- Particles (every mode), String Particles and Formula Points' logistic map
  and attractor move, fade, spawn and iterate on the clock, so a 30 fps
  board keeps the 60 fps pace. Output at 60 fps is unchanged.
- Noise 4D, Plasma Fractal and Sine 2D no longer cut seams through palettes
  such as lava. Plasma Fractal is now centred on the palette's middle.
- The RAM estimate no longer over-counts a long string beside a matrix, and
  now counts Flow Field, Field Blur and String Particles' per-LED state.
  Waveform and the 1-D Automaton no longer put a per-column array on the
  loop stack, which a long string would overflow.
- On a board change, a button is placed after the parts whose pins the board
  fixes, so it no longer lands on an SD card's or I2S trio's pin. A player
  sketch no longer reads a button with no pin assigned as GPIO0.
- Fourier Epicycles and the other saved-up trail fades (Juggle, Confetti,
  Scanner, Trails and the rest) now step on the same frames on the board as in
  the preview. The sketch kept the saved-up fade in single precision, and a
  rounding difference now and then moved a step by a frame, after which the
  two drifted apart.
- Network settings on every network node after the first were ignored by the
  firmware, and clock sync and board-link checks read the wrong node's Wi-Fi.
- Frame Stream had no way to set Wi-Fi.
- Turning a field no longer forces wrapping; it holds the edge by default, so
  a ramp no longer pulls the far side into the corners.
- Tiling a field averages the pixels each copy shrinks instead of skipping
  them, so detail no longer drops out.
- Shape Field's Aspect is shown for the ellipse again; only the rectangle had
  it.
- In the preview, the Analog + Date clock's date no longer jumps when the face
  sits in the top rows; it stays on the row under the face, as on the LEDs.
- SACN on the default universe 0 never received anything; it now listens to
  universe 1.
- The MIDI Channel filter now applies in the preview as it does on the board.
- Graph Health and the deploy gate now catch a DIN MIDI UART that clashes with
  another device.
- Distance Sensor Help no longer claims Connected tells an empty room from an
  unplugged HC-SR04.
- Beat Flash, Beat Kaleidoscope and Ember Pulse fire once per rising beat
  instead of on every frame the input is true.
- Audio smoothing and beat envelopes (FFT Analyzer, Percussion Detect, Audio
  Features, Frequency Band, Beat Flash, Beat Kaleidoscope, Ember Pulse) keep
  time by the clock, so a non-60 fps Board responds as fast.
- Audio Features' Silence follows absolute Loudness, so a quiet verse no
  longer counts as silence after a loud chorus.
- Beat Phase follows the measured beat after two beats, so Count and Bar no
  longer double-step when BPM does not match the song.
- Beat Flash's lighten mode matches between preview and device and never
  darkens the base.
- Spectrum Visualizer's Three Band bars no longer jitter (unwired bands follow
  Smoothing).
- Audio Flow's preview noise matches the device.
- Gradient Sampler clamps T, so a wired value outside 0-1 no longer wraps the
  colour on hardware.
- Poline palettes no longer posterise on hardware; preview and firmware use
  the same blended table.
- Custom Palette's description and Help no longer claim up to four evenly
  spaced colours.
- Schedule Trigger's Trigger mode now fires every day, and Weekdays mode now
  runs, where unwired clock fields had broken both.
- Gamma's preview matches FastLED on dim pixels.
- Transform's Scale mode zooms in and out forever instead of freezing.
- Blend's and Frame Feedback's Normal mode, Brightness and Mirror's glow now
  match between preview and board.
- Mirror's Diagonal works on non-square matrices.
- Frame Feedback's echo fades at the same speed at any frame rate.
- Gradient Field's rings are round and its angles true on non-square panels
  and strips; Angle also turns the angular ramp.
- Gradient Frame no longer divides by zero on a strip.
- Path's T wraps instead of stopping at 1.
- Image brightness applies after contrast, so 0 is black.
- Fourier Epicycles' Harmonics slider reaches 64 while unwired.
- Automaton runs at its exact speed.
- Line no longer doubles its colour; coordinates are pixel centres.
- Scanner's glow now trails behind the beam, and the beam stays bright at the
  dark end of palettes such as lava.
- Fire and Digital Rain run along a string by default (new Auto direction),
  and Blobs are no longer near-black on a string.
- Rainbow and Pride 2015 colours in the preview now match FastLED's rainbow
  wheel on the controller.
- A wired TV Simulator Cut Rate or a heartbeat BPM no longer makes the picture
  jump.
- Network Ripple's network JSON row is enabled only for the custom preset.
- Plasma at speed 0 now holds still.
- The Particles preview holds no more particles than the controller; Rate and
  Decay are enabled only where they apply; and the unused per-particle colour
  (360 bytes of RAM) is removed.
- Flow Field draws the same flow on the controller as in the preview.
- Starfield and Flow Field no longer reserve their largest pool when Count is
  not wired.
- Game of Life reseeds boards stuck flipping between two states.
- Starfield, Digital Rain and Flow Field keep their pace when the frame rate
  drops.
- Board help says to size the power supply from the Required power supply
  figure and use the cap only to limit brightness or heat.
- A Power Amplifier with no DAC is reported on every board (an error when
  music would play through it), since the board's own DAC is silent with the
  pinned audio library.
- The no-Frame diagnostic no longer tells you to wire a non-existent SD Card
  input.
- Master Speed help now says a music-player build refuses it.
- The Music Player's Seed is honoured on the board.
- The DFPlayer doorbell example plays through after the button is released.
- Analog RGB Strip default pins no longer clash with the Amplifier.
- Trails now fades all the way to black. Below a channel level of about 148
  at the default Decay, each frame's rounding took nothing off, so old light
  hung on for ever, in the preview and on the LEDs. Decay keeps its meaning,
  now spent by elapsed time like Juggle's and Confetti's fades.
- Treble Sparks fade the same way on the LEDs as in the preview: they linger
  when the treble is quiet and stay crisp when it is loud. The board had it
  the other way round.
- Palette Sweep turns at the palette's last colour on the board. FastLED's
  wrapping blend faded the end of each leg back toward the first colour.
- Text and the digital Clock Display read a wired X or Y above 1 as a pixel
  position on the board, as the preview, Shape and the analog clock do. The
  board treated it as a fraction and drew the text off-screen.
- A pot, light sensor or joystick reaches full scale on every board. Every
  sketch divided by the ESP32's 12-bit range, so on an ESP8266 a pot topped
  out at a quarter and a centred joystick read -0.75.
- Patterns that run free (Seed 0) and random show transitions differ after
  each power-up. Normal and SD player sketches never seeded the random
  generator, so Confetti, Fire and the rest replayed the same sequence every
  boot. A fixed seed is still repeatable.
- A new Reaction Diffusion grows coral at once. Its starting Feed and Kill
  only held the starting square on this node's solver.
- Field Noise's Seed gives a different field, even at Speed 0. It was scaled
  by speed, so nearby seeds looked alike and every seed was the same at rest.
- Custom Palette's move-left and move-right buttons move the colour. Saving
  re-sorted the stops and undid the move, and pressing a button also dragged
  the stop to the pointer.
- Player Particles' wired Enabled, Intensity, Color, Random Style and Random
  Color work on the board, in a Pattern Slideshow and on the SD player. The
  sketch baked the node's own fields, so a button that enabled the sparks in
  the preview did nothing on the LEDs.

- Fullscreen Stage in the Windows desktop app fills the screen again. The
  WebView2 window kept its title bar and the taskbar, because the page's
  fullscreen only filled the web view; the window now goes borderless over
  the screen and comes back maximized on Esc or double-click.
- The preview's "Double-click to …" hint shows for a few seconds on hover or
  after a step, then fades. It was a native tooltip, which stayed up while
  the pointer rested, and fullscreen hides the cursor so it never moved.
- The production build no longer opens to a blank page. Two of its code
  chunks imported each other, so one read the other's values before they
  existed. The chunks are merged, and the build now fails on any such cycle.
- Two Performance Deck scenes saved in the same millisecond no longer share
  an id, which left a morph between them standing still.
- A Music Player's patterns in the preview animate at the preview's frame
  rate while a track or station plays. Their clock is the track position,
  which the preview took from the audio element's progress events, about four
  a second, so the patterns stepped four times a second whatever the FPS read.
- A project can no longer be replaced by an older browser copy. When the
  upload helper stopped answering and a large project no longer fit in the
  browser's storage, a reload showed an old or blank copy, and the next save
  after the helper returned wrote it over the project on disk. A save now
  names the version it was edited from, the helper refuses one edited from an
  older save than the file holds, and such a copy is kept beside the project
  as "(browser copy)". The status bar says when a save reached neither the
  helper nor the browser, and the dev server restarts a helper that has
  stopped answering.
- A Bluetooth Music Player with an OLED or segment display no longer fails to
  compile: the display's fault card named the SD player's card and track
  state, which a Bluetooth sketch does not have. Its panel now shows no fault
  card; an internet radio's names missing Wi-Fi or stations.
- A Performance Generator show no longer renders a pattern twice a frame when
  a transition leads into the pattern already playing, which made its trails
  fade and its simulations run at double speed for the transition, in the
  preview and on the device. Generated shows no longer contain such a
  transition: a new section avoids the pattern already playing, as a switch
  within a section always did, and keeps it when it is the section's only
  choice. A hand-edited one now renders the pattern once. A player whose shows
  never change pattern through a transition, such as one from a one-pattern
  collection, compiles no transition code. In the preview, Fire and Fire2012
  (and the three Noise built-ins) no longer share one state, and a transition
  blends into the pattern the show has set at that moment, as the device does.
- In a Performance Generator show, the pattern fading out of a transition now
  keeps its palette, speed and energy on the device until the transition ends,
  as the preview shows it. The SD player switched it to the next section's
  palette and speed as the crossfade began, at every section change: built-in
  patterns always showed this, and collection patterns did with Use group
  inputs on.
- Open Project File and Save Project File As now start in the app's Projects
  folder when the helper is running, using the helper's file dialog; a
  browser picker cannot be pointed at a folder. Without the helper they use
  the browser's picker as before.
- A Code node whose pasted loop runs slower than one preview frame now shows
  its frames instead of staying blank while the sandbox worker's queue grew
  without bound; one run is in flight at a time and later frames coalesce.
  A runaway loop in pasted code is now terminated while the preview is
  animating, where the per-frame calls used to keep resetting the timeout.
- Saving a pattern, or a project through the Save As dialog, writes a temporary
  file and replaces the target, so a crash mid-write keeps the last complete
  file. A pattern save no longer deletes the old file before the new one exists.
- A project or shared graph whose edge is missing a port handle now counts that
  edge as skipped on load instead of loading it as a wire that carries nothing.
- A single-LED corkscrew draws its LED at the top of the shape in the LED
  Output pane, where the firmware sample map reads it, instead of mid-height.
- The screen designer scrolls a Text title at the panel's own speed, 40 pixels
  per second with one loop held between 0.3 and 10 seconds, rather than a
  little faster than the panel and never speeding up for a long title.
- Battery Assembly, the connection list and the fuse recommendation now follow
  one path: pack positive lands on the cell pad, the main fuse leaves the
  protected positive, and a charger return joins that protected negative.
  Combined charge-and-protection boards are not wired back onto the cell pads.
  A separate balancer keeps its own end taps. The main fuse is sized for charge
  current as well as discharge. A third pack board fits on the sheet, and an
  integrated 5 V output is not drawn a second time in the converter zone.
- Wire tooltips now wrap long descriptions and anchor toward the inside of the
  browser viewport, so hovering near any edge does not cut off their text.
- Battery buck-converter wires now land on catalogue-defined terminal centres
  instead of positions inherited from the tall Mean Well converter. Output
  positive routes around output negative, P− is shown as the system ground
  net, and the left-edge `+BATT` and `P− / GND` captions stay inside the sheet.
- The Build Diagram now lists power-plan problems under **Fix before
  building**, where they are always visible, and Readiness names them. A
  converter fed outside its input range used to show only "waiting for
  exact-board confirmation", even with the board chosen. An unsupported part
  gives its own reason instead of LED chipset advice, and power-path parts
  (converters, the PD trigger) no longer get a controller ground row in the
  connection list.
- An Interval, Beat Detect or other computed signal wired into a Palette
  Bank's Next or Previous, a Control Map, Music Player or LED output action now
  presses it. Its one-frame pulse was dropped by the 30 ms button debounce, so
  a 5-second Interval never changed the palette. Only physical buttons are
  debounced now, in the preview and the sketch; an LED output's own actions
  now debounce a physical button in firmware as the preview always did.

- Formula nodes now declare their documented `W` and `H` variables in generated
  firmware as well as in the browser preview.

- Seeded Gabor Noise and Reaction Diffusion now start from the same hashed
  cells on the LEDs as in the preview. Gabor firmware previously used Seed as
  a time offset while the preview used it in a browser-only hash, and Reaction
  Diffusion used different seeded and unseeded starting patches on each side.

- Generative shows and music-sync collections now compile when a pattern in
  them uses Shape, Shape Field or Slice Tiling, or a Field Formula that uses
  PHI. The show kept each pattern's drawing code but left out the helper
  functions those nodes call, and Slice Tiling's pattern tables, so the build
  failed. Shape shows had worked until Shape moved onto the shared
  signed-distance helpers.

- Worley noise puts each cell's feature point in the same place on the LEDs as
  in the preview. The firmware hash kept different bits of the number the
  preview used, so every cell landed somewhere else on hardware; Gabor Noise
  and Prism Storm share the hash and had the same fault. The preview looks the
  same; the hardware now matches it.

- Field → Frame maps a field of 1 to the palette's last colour instead of
  wrapping it round to the first, in the preview and on the LEDs. Solid Slice
  Tiling slices, filled Shape Fields and Field Levels thresholds were coming
  out the same colour as the empty space around them. The Noise node's own
  frame output shares the mapping and gets the same fix.

- Every built-in palette on the LEDs now ends on its last colour. The 16-colour
  table each sketch declares had its first colour copied into the last slot,
  so the brightest values of any pattern using a built-in palette turned dark
  on hardware while the preview looked right. Palette Blend had the same
  fault in the preview and in firmware, and its firmware now blends the two
  palettes entry by entry, as the preview does.

- A pattern or project named `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, or
  `LPT1`–`LPT9` no longer tries to create that device file on Windows. The
  saved name gains a trailing underscore (`CON_`).

- The local upload helper refuses a request whose `Host` is not this machine,
  and refuses a cross-site call that would compile, flash, write a drive, or
  open the serial port. `GET /api/health` still answers a local host. The
  boundary is described in `SECURITY.md`.

- A malformed share link no longer sticks the app on an empty canvas. Nodes
  and wires that have no loadable shape are left out and counted in the status
  line; a link that is not a workspace at all is discarded, and the saved
  project still opens. Project files and Graph JSON imports use the same check.

- Launching from source now requires Node.js 20.19+, 22.13+, or 24+. The
  launchers used to accept Node 18, then Vitest 4 and jsdom 29 failed on first
  run without saying to upgrade. `package.json` records the same range, and
  Node 21 and 23 are not supported.

- Inter and JetBrains Mono ship with the app. A launch no longer asks Google
  Fonts for them, and an offline install keeps those faces instead of dropping
  back to the system font. Audiowide was already a local file; it is now in the
  offline precache as well.

- The ESP32-2432S028R ("CYD") offered pins it does not bring out. Its board
  package carries no pin-safety summary, so the profile arrived with none at
  all and every part added to it drew from the chip-level ESP32 table — whose
  first entry is GPIO1, this board's USB-serial TX. The board now states what
  it actually exposes: a pool of GPIO22 and GPIO27, since of its four GPIO pads
  GPIO21 drives the fitted panel's backlight and GPIO35 is input-only, and
  every pin the panel and digitiser are soldered to is reserved with the reason
  showing in the pinout view. Two pads is a small pool, so a graph can ask for
  one part too many — a DS3231 takes the board's own I²C bus, which is both of
  them — and the part that cannot be placed now earns a named error instead of
  a plausible-looking pin on hardware already using it.

- A board with no pin-safety data at all was not counted as missing any. The
  audit behind "every board with header pins has positive pin advice" asked
  whether a profile's list of known-good pins was empty, which a profile
  carrying no such list can never be, so the one board in the catalogue with no
  data read as complete while the allocator quietly fell back to chip-level
  rules behind it.

- A music-synced show is no longer packaged after its Pattern Collection has
  moved underneath it. A show schedules patterns by *position*, and the player
  compiles one pattern table from the first ready show, so reordering the
  collection — or deleting a pattern group, or wiring the collection up after
  generating — wrote a card that played the wrong patterns in perfect time with
  the music, and a second song generated against a different collection mapped
  its numbers onto the first one's patterns. Uploading now says which song is
  out of step and what to do about it. The common case fixes itself: shows
  regenerate when the collection changes, not only when the generator's own
  controls do.

- A retarget let an already-placed part claim its old pins as well as its new
  ones. Updates are applied at the end of the pass, so a part that had been
  answered for still held the pins it arrived with, and those went to the
  allocator beside the claim set — an SD card counting as its library default
  10/11/12/13 and as its board pins 5/18/19/23 at the same time. Roomy boards
  never noticed; a classic ESP32 carrying a card, an amplifier, three buttons,
  an LED output and a screen ran out of pool with pins still free, and a failed
  allocation leaves a part on library defaults that are usually the pins
  already taken — so it surfaced as an ordinary pin conflict rather than as
  anything to do with allocation.

- Parts on fixed pins were sorted by whether their plan carried a board lookup,
  not by whether that lookup answered. An SPI OLED carries one that returns
  null for its transport, so it allocated ahead of the SD card and the
  amplifier, which then took their board pins on top of it.

- Four board profiles curated a MAX98357 pinout onto their own I²C bus —
  DIN on GPIO 22, which is SCL on both 38-pin ESP32 DevKits. Fine alone, and
  refused by pin validation the moment any I²C part was present, an OLED or the
  DS3231 included. The board's bus is now claimed before the amplifier, which
  falls through to three plain digital lines from the pool.

- A Display Panel showing a screen design, with its own Controls output still
  wired, was advised to wire Music Player to its Display input and choose Now
  Playing — advice that would have dropped the design it was showing, since the
  two content inputs are exclusive. It now says the design owns the touch.

- Double-clicking an unconnected screen design opened an editor with no size
  behind it, bypassing the Edit button that was already disabled there.


- arduino-cli reuses its build cache between compiles. Each build got a fresh
  `tempfile.mkdtemp()` directory, and arduino-cli keys its cache on a hash of
  the sketch path, so every compile was a guaranteed miss that rebuilt the whole
  of FastLED and then left the result behind — 215 stale directories and 16 GB
  of them on the machine this was found on. Builds now run from one reused
  directory per sketch name, with a private throwaway directory as the fallback
  when a second build is already using it.

- An fbuild re-upload no longer rebuilds work it already has. The helper
  rewrote the generated sketch on every run and re-patched the vendored FastLED
  headers on every helper start, both with the bytes already on disk — and
  fbuild decides what to recompile from mtimes, so an unchanged design still
  recompiled its largest translation unit, relinked, and rebuilt every FastLED
  object that includes a patched header. Both writers now skip a write that
  would change nothing.

- The Music Player's VU rails report the music rather than the listening level.
  Two separate faults stacked here, and only a bench found either. The decoder
  tap published a raw RMS while every other producer of a channel level applied
  the shared noise gate and full-scale reference, so the rails read roughly four
  times low. Underneath that, ESP32-audioI2S attenuates decoded PCM by the
  playback volume before the tap can see it, so the rails shrank when the
  listener turned the music down while a microphone or line input on the same
  fixture kept metering its source — one fixture meaning two different things
  depending on where its audio came from.
- The Board power-cap fields accept a number whose first digit is below the
  minimum. Both were controlled inputs re-clamped on every keystroke, so typing
  toward a 3000 mA cap was rewritten to the 100 mA minimum before the second
  digit arrived and the value simply could not be reached.

- A Segment Display keeps a whole digit in front of the decimal point. A
  value under 1 lit the point on an otherwise blank digit, so 0.4 read as a
  dot with nothing before it — which on a module whose whole job is to be read
  at a glance looks like a fault rather than a number.
- A Segment Display in Index mode shows dashes for a reading that is not a
  number, the same as Number mode already did. It folded one to 0 and showed a
  confident first-pattern instead, and only in the browser: the generated
  firmware rounded before checking, and rounding a NaN is not obliged to land
  anywhere in particular.
- Editing a Pattern Collection no longer interrupts the show playing it.
  The show's state was keyed on the pattern count, so adding or removing one
  pattern restarted the whole show at a random pattern with a fresh dwell —
  building a collection meant repeatedly interrupting the thing you were
  building it for. A reorder now keeps playing the same pattern, and removing
  the playing one hands its slot to whatever took it.
- Displays are evaluated every preview frame rather than at the slower
  publish cadence. They were treated as code-generation terminals but not as
  evaluation ones, so a display and everything wired into it were skipped on
  most frames and a wired progress bar crawled while its input moved
  smoothly.
- Wires now meet a display's header where it actually is. Pad positions were
  measured for audio modules only, so every other part fell back to a generic
  placement and its wires met the picture wherever that landed. The measured
  set now covers the OLEDs, both segment modules and the ST7789, and describes
  a vertical header as well as a horizontal one — the MAX7219's runs down its
  left edge.
- Corrected the pads the Build Diagram draws on several modules. Pad names
  were hardcoded per part category and had drifted from the hardware: a DS3231
  was drawn with four pads reading 3V3/SDA/SCL/GND where the module has six
  reading 32K/SQW/SCL/SDA/VCC/GND, so its data lines were labelled the wrong
  way round and its supply wire was drawn to the 32K pad; an LDR was drawn
  VCC/SIG/GND where the board is silkscreened S/VCC/GND, putting its supply on
  the signal pad. Pads, supply, ground and each signal now come from the
  catalogue's measured header, so the drawing matches the board in front of
  you and a new module is correct the day its asset lands.
- The Build Diagram draws each part as the exact module it is, resolved from
  the part the item names rather than a table keyed by category. Four audio
  modules shared one entry and were all drawn as a MAX98357A; displays had no
  entry and were drawn as bare pin stubs.
- The Build Diagram now draws auxiliary displays. Its part list was
  hand-maintained and had fallen behind twice the same way: pin collection
  reserved a part's wires while nothing drew the part, so the bench looked
  wired and the diagram silently omitted it. The list is now derived from
  hardware ownership, so a part the workbench owns is a part the diagram
  draws.
- Displays now follow a board change. Without a pin-retarget plan a Segment or
  Info Display kept the pins it was given on the board being left — on an
  ESP32-S3 that could mean GPIO 32, which is wired to flash — and it never
  entered the claimed set, so parts that did retarget were assigned its pins on
  top of it. One omission produced both faults, and both looked like wiring
  mistakes.

### Removed

- Saved projects are not migrated for the node removals, renames and property
  changes below (pre-1.0); every bundled pattern, Help example and starter
  template was converted.
- The DMX node's UART and pin settings (`dmxPort`, `dmxTxPin`, `dmxRxPin`,
  `dmxEnablePin`) and the MIDI node's `midiUart` and `midiRxPin`; the bench
  parts and the UART allocator own them, and old saves drop them on load.
- The Kaleidoscope node; use Mirror's Radial axis. Bundled patterns, seeds,
  Help examples and the Kaleidoscope show pattern are converted and look the
  same.
- The single-button node type (`ButtonInput`): Button is now the bank
  (`ButtonBank`) with one row.
- The `energy` property, port and group-input role on audio patterns (now
  `reactivity`).
- The Noise types `simplex`, `noise3d`, `field` and `sine`, and the Clock's
  `timezoneOffsetMinutes` property (converted on load).
- Geometry Field's Rose and Superformula variants; use Shape Field's Rose and
  Superformula shapes. Moonflower Release and the Help starfish now draw with
  Shape Field.
- Per-node Wi-Fi, hostname and addressing fields on DMX / Art-Net, DDP Input,
  Web Remote, Clock, Frame Stream and the Music Player radio, and the "network
  nodes disagree" warning. Older saves drop these fields, and the Clock's
  DS3231 pins, without migration.
- The Transform, Field Rotate and Field Tile nodes, and Frame Warp's Zoom and
  Rotate (bundled patterns and Help examples converted).
- The Analog RGB Strip node (use Power Switch with Load set to RGB strip).
- Particles' Confetti mode (use the Confetti node) and Orbit mode; saved uses
  of either run as Fountain.
- The Storage node, which nothing could read.
- Beat Detect's Flux, Onset, Contrast, Threshold and Cooldown outputs; the
  node's readout shows them instead.
- Lerp (use Map Range) and Gate (use Switch).
- Color Boost (use Saturation with Keep Brightness).
- The Float → Field node.
- Text's unused font property.
- The Heartbeat node; use Breathe's new Heartbeat curve (BPM now 1-240).
- Fire's Palette Mix.
- The Stereo VU Meter's own power cap, which no firmware applied; its rails
  share the Board's cap.
- The Power Amplifier's own volume setting.
- The Music Library's wire into the Performance Generator; the library is
  portless.

### Added

- **Isolated 5 V LED-rail conversion from 12 V or 24 V.** The Hardware shelf
  now offers the Mean Well SD-100A-5 and SD-100B-5. The electrical plan applies
  their imported 40 °C derating curves, adds converters until every full-white
  zone retains 20% headroom, sizes each source-side fuse and conductor, and
  recommends the shared upstream source. The Build Diagram and exports show
  FG, the isolated-output ground bond, output main fuse and 5 V trunk; converter
  outputs are never paralleled.

- **Three starters where the controls are already wired.** Both existing
  control-bearing starters left Player Controls as a stub with nothing plugged
  into either end, so the one thing a beginner most needs to see — that
  blackout, dimming and pattern intent are ordinary visible cables — was the
  one thing they had to work out unaided. *Dimmer and Blackout* is a knob and a
  button reaching an LED output's Controls latch with no player in the graph.
  *Browse a Slideshow* is an encoder turning a highlight and a press committing
  it, with an OLED as the Pattern Browser that makes highlight-then-confirm
  mean anything — the LEDs only ever show what is already running. *Player
  Buttons and Screen* is three buttons named on the Player Controls node
  reaching the player on one cable, with an OLED taking the player's single
  Display wire.

- **Create screen design, on the panel.** A design has no size until something
  physical says what size it is, so it is no longer authored at an arbitrary
  size and told afterwards that it does not fit. A Display Panel mints the
  design instead: one node, one document already the panel's rotated size, and
  the ordinary content cable between them, in one undoable step. An unconnected
  design shows no size at all and cannot be opened, saying which panel to
  connect instead; the editor names the panel it is drawn for and offers the
  way back to it.

- **A 0–1 signal wired into another domain is now named.** Wired values are
  passed straight through — only the speed/scale class is stretched onto a
  node's own rate — so an audio band into Fire 2012's Sparking set it to about
  1 out of 255 and the fire never lit, into Reaction Diffusion's Feed it landed
  ten times past a usable range, into Starfield's Count it asked for one star.
  Nothing errored and the graph on screen was the graph that was drawn, which is
  what made it expensive to find. Graph Health now names the wire and the Map
  Range that repairs it, and the status bar says it as the wire lands — a range
  mismatch is a fact about the two ports, already true, and no later wiring
  makes it false.


- **Stereo VU Meter.** A paired addressable-LED fixture for the left and right
  sides of a matrix frame, added from Hardware and driven by one explicit Audio
  wire. Twelve visualizations — Classic Ladder, Palette Fill, Solid Channel,
  Segmented Blocks, Peak Cap, Falling Comet, Center Burst, Frame-Inward, Dot
  Runner, History Trail, Stereo Balance and Beat Spark — with Manual, Timed
  cycle, Beat cycle and seeded Shuffle selection. True-stereo sources drive the
  rails independently; mono sources mirror one measured channel to both rather
  than pretending to separation they do not have. Works in normal sketches,
  generative shows and the SD Music Player, and validated end to end on
  hardware: see the [bench record](docs/reports/bench/peripheral-bench.md#stereo-vu-meter).

- Uploads report how long they took. Each phase's exit line carries its own
  duration and the run ends with one total, so a build that felt slow can be
  read rather than guessed at — and the two engines can finally be compared on
  the same sketch. The total also lands on the Output console's status once the
  upload finishes. Both fbuild and arduino-cli get it from the same place, so
  neither engine reports it differently from the other.

- Graph Health now says when a display the build cannot drive is on the canvas.
  A show controller has no display support at all and would drop the part, and
  the SD player runs a fixed template, so a display port fed from a Wave or a
  Math node has nothing to read there. Either case used to build successfully
  and leave the screen dark, which sends you looking at wiring that is fine.
- The SD-card player sketch can now drive a display, and reads the track's own
  tags to fill it. A finished build takes a card of music the app has never
  seen, and the player scrapes title, artist, album, genre, year and bitrate
  from the files themselves; a file with no tags falls back to its name. Wires
  from Music Player to a display resolve to what the player reads on device, and
  a port fed from something the player sketch cannot evaluate is reported rather
  than silently left blank.
- The Music Player now reports what it is playing: title, artist, album,
  genre, year, status, elapsed, duration, remaining, progress, volume and
  bitrate. The player holds the music, so the player says what the music is —
  which matters most for a card of files the app has never seen. The browser
  fills in what it genuinely knows and leaves the tag fields empty rather than
  guessing them from a filename.
- Added a mounted-rotation setting to the Info Display. A 1-bit OLED has no
  idea which way up it is bolted, so the controller is told to scan forwards or
  backwards; the setting turns the picture without turning what the screen
  says. Both pairs were confirmed on a bench SH1106.
- Added the MAX7219 8-digit module behind the existing Segment Display node.
  Digit count, brightness range, colon presence and pin set are now controller
  facts rather than module-wide constants, so one node contract covers a
  four-digit two-wire part and an eight-digit three-wire one. A MAX7219 can
  share clock and data with other SPI devices given its own load line, while a
  TM1637's two wires stay exclusive.
- Added the Info Display node and a shared 1-bit OLED surface: a 128x64 panel
  showing a Now Playing, Clock, or Status screen, on either an SH1106 over SPI
  or an SSD1306 over I2C. The surface knows nothing about the bus, the
  controller's column offset lives in its descriptor rather than being fixed up
  per device, and text rasterises through the same bitmap font the LED Text
  node draws with. The panel is pushed only when its pixels change or a refresh
  interval passes.
- Added the ST7789V 2.4-inch 240x320 touch TFT part, the module carrying the
  display, XPT2046 touch and a microSD slot on one SPI bus. Every device the
  plan names for launch is now modelled and catalogued.
- Added the MAX7219 8-digit segment and SH1106 1.3-inch OLED display parts
  from verified assets. A part manifest that declares a board profile is now
  skipped by the part importer and reported, so an integrated display board is
  not offered as a module to attach to another board.
- Added the Segment Display part and node: a TM1637 four-digit module added
  from the hardware workbench, showing a number, an HH:MM clock, or a position
  in a collection. Preview and firmware render the digits through one shared
  model, the driver is emitted inline so nothing has to be fetched or pinned,
  and the module is rewritten only when the digits change or a refresh
  interval passes.
- Auxiliary displays are now code-generation terminals. Previously the sketch
  kept only what fed an LED output, so a configured display and everything
  wired into it would have been pruned away and left the part dark on a board
  that compiled and uploaded cleanly.
- Added the four launch display parts to the catalogue from verified Blender
  assets: TM1637 4-digit, SSD1306 128x64 OLED, ST7789 240x240 TFT, and
  ILI9341 320x240 with XPT2046 touch. Each carries its controller, panel
  resolution, interface, and touch controller imported from the asset rather
  than declared in the app.
- Added a Transport Control node that drives the player through the same
  command bundle Player Controls publishes, and reads the transport back as
  title, elapsed, duration, progress, pattern name, and pattern position — the
  status a display needs, which the graph could not reach before. Seek is a
  change rather than a value, so a parked scrub does not drag playback back to
  itself, and wiring it warns that no firmware generator can emit it yet.
- Added bus-aware pin validation: I2C clients may share SDA and SCL, and SPI
  clients may share SCK, MOSI, and MISO, while chip selects, reset, and other
  exclusive lines still conflict. Two devices answering one I2C address are now
  reported as an address fault rather than as a fault in the pins they
  correctly share, and deploy validation and the Graph Health drawer read the
  same walk.
- Added a `string` port type for auxiliary-display text, with Text Value,
  Format Number, and Format Date/Time nodes. Preview and generated firmware
  format through one shared model, so a display cannot read one thing in the
  browser and another on the bench; generated code uses fixed buffers and
  `snprintf` rather than an Arduino `String` refreshed once per LED frame.
- Added the auxiliary displays design note recording the data model, frame
  ordering, generator rules, bus-sharing rules, driver candidates, and the
  measurement gates no display family ships without.
- Added LED Corkscrew as a dedicated output form with chain length, turns,
  starting angle, winding direction, diameter, and height controls; an
  unwrapped-cylinder authoring canvas; a depth-aware physical preview; and one
  shared browser/firmware sampling map.
- Added an `Audio` capability node whose source picker is derived from attached
  board audio hardware, defaults a single microphone, and clearly reports when
  no source exists.
- Added an on-board player decoder tap that feeds decoded PCM into FastLED audio
  analysis before I2S/DAC output, with the baked show envelope retained as a
  startup and decoder-failure fallback.
- Added ESP32-S3 PCM1802 stereo line-in hardware with four-wire I2S capture,
  Audio capability discovery, board-aware pin assignment and validation,
  generated FastLED analysis, and complete Build Diagram wiring/export support.
- Added a `Storage` capability node that selects the SD, onboard flash, or USB
  storage attached to the board, and resolves which provider a show reads from.
- Added a Button Bank hardware input that grows a new named button output each
  time one is connected, with per-button pin assignment and pull-up, board-aware
  automatic GPIO selection, and pin-conflict validation for every row.
- Added generic SD playback for tracks with no pre-baked event timeline: the
  player rotates the collected patterns on a wall-clock cadence while their own
  audio nodes react to the live decoder signal, and fades down during genuine
  silence.

### Changed

- **The panel and the design are named apart.** "Transport Display" named the
  glass after one of the four things it can show, and "Custom Display" named
  the document with the same words as the panel input it plugs into — so a
  sentence about connecting one to the other used one phrase for both ends.
  The panel is now the **Display Panel** and the document the **Screen
  Design**, on the node, its port, the hardware shelf, in-app Help, the node
  cards and the guides. Saved workspaces pick up the new names on load.

- **The control picker offers only what the chain can act on.** It filtered on
  type alone, so a Player Controls node wired to an LED output still offered
  Play / Pause, Volume and Previous Track; choosing one minted a port, accepted
  the wire, passed validation and did nothing — the failure that has someone
  pressing a button and blaming their soldering. Each option also says whether
  it is an edge or a position, since "Volume" beside "Volume Up" does not say
  which of the two you get.


- The capacity meter reads its flash and RAM figures from fbuild's own output
  rather than from a private cache file beside the build. fbuild used to print
  no size line at all when an incremental build decided nothing had changed —
  the common case for a meter that re-checks an unchanged sketch — so the
  helper reached into `.firmware_size_cache.json` to get the numbers back. That
  was reported upstream and fixed, so the reach-in is gone.
- The upload helper pins fbuild 2.5.21 and no longer stubs out FastLED's SD
  unity file. That patch existed because the file included `SPI.h`
  unconditionally while fbuild never put `SPI` on the include path for a
  vendored local library, so every ESP8266 build failed on a file nothing in
  this project calls. FastLED has since put `SPI` in the guard that admits the
  Arduino SD backend, and has renamed the file besides — so the patch was
  aiming at a path that no longer exists on a fresh clone, which is a workaround
  that can only mislead. ESP8266 and ESP32-S3 both build with the real file.
- Removed the Transport Control node. It both commanded the player and reported
  what was playing, which left two nodes claiming to be the transport and put
  the song information beside the player rather than on it. The model now
  follows the appliance: Music Player holds the music and says what it is
  playing, Player Controls controls it. Everything Transport Control offered is
  available across those two, except its browser-only Seek, which no firmware
  generator could emit.
- FFT, beat, percussion, audio-feature, and spectrum analysis now consume the
  payload carried by their Audio connection in preview, recording, group/show,
  and generated-firmware paths instead of reading ambient audio state.
- PSRAM now defaults to an automatic policy that enables external render
  buffers only for exact board profiles with a recorded PSRAM interface, while
  retaining manual On/Off and QSPI/OPI controls.
- Serial routing on native-USB ESP32 targets now defaults to automatic
  detection from the selected port's USB identity, with explicit Native USB
  and UART bridge overrides for ambiguous devices.
- Default master brightness is now 128 rather than 200, so a first upload on a
  dense build is less likely to hit the power cap or overheat the strip.
- The Generative Show starter is now Music Player, and lays out an Audio source
  and Player Controls already wired into Pattern Master.
- The Hardware pane now shows the GPIO assigned to each part and scales its
  layout spacing with the band size.

### Fixed

- New Project now creates a blank project directly instead of opening a Save As
  dialog after the user chooses to continue without saving the previous project.
- Opening a project file or recent project no longer asks whether to save when
  the current graph contains only its automatic Board node.
- Open Project File now launches its file picker directly from the menu click,
  preventing browsers from silently blocking it after an asynchronous fallback.
- Save Project File As now opens the platform save dialog directly from the
  menu click, preserving the browser permission needed to choose both the file
  name and save location; helper-backed Windows dialogs are explicitly owned
  and topmost so they cannot wait invisibly behind the app.
- Live Stream now sends the palette and RGB frame for the LED output whose
  receiver was flashed, even when another output is selected in the preview,
  and no longer applies the Board master brightness a second time on-device.
- The Music Player starter no longer exports a sketch describing its Player
  Controls node as unsupported; the node is generated by the SD show player,
  and the sketch now says so.

## [0.7.0] - 2026-08-09

### Added

- Added HUB75 scan-panel output as a third `MatrixOutput` hardware family for
  classic ESP32, ESP32-S2, and ESP32-S3 boards. The generated firmware uses
  `ESP32-HUB75-MatrixPanel-DMA` for single panels, horizontal chains, folded
  2D grids, serpentine panel chains, and independently rotated panel tiles.
  Normal uploads, Flash Wiring Test, Live Stream, generative shows, and the
  music-sync SD player all share the same HUB75 configuration and output path.
  Single-panel output and the general wiring diagnostic have been exercised on
  a real ESP32-S3 with a P4 64×64 panel; chained, folded, rotated, streaming,
  and show/player paths remain experimental until their own hardware passes.

- Added a dedicated **Flash HUB75 Topology** wiring-test mode for folded grids.
  Each tile holds unmistakable fixed-colour corners, logical X/Y axes and
  coordinates, configured rotation, panel-chain ordinal, and a direction arrow
  that reverses on serpentine rows. The normal wiring-test cycle includes the
  same topology phase automatically when the MatrixOutput configuration is a
  valid folded HUB75 grid.

- Added a curated ten-pattern featured set and prepared matching community-site
  pattern payloads for richer public examples.

- Added WASM preview-versus-firmware parity tests and a firmware-RAM calibration
  harness, providing byte-level render comparisons and measured checks for the
  pre-upload memory estimator.

### Changed

- Updated the bundled/helper build path to fbuild 2.5.15 and moved the remaining
  GitHub Actions JavaScript runtimes from Node 20 to Node 24.

### Fixed

- Live-audio recordings no longer open on a silent frame when the first browser
  animation sample lands after capture frame zero. The leading level is
  backfilled from the first real sample without duplicating its beat pulse.

- Generated firmware now renders the same palette colours the preview shows.
  Six palettes — `rainbow`, `heat`, `ocean`, `lava`, `forest` and `party` —
  carried a `fastled:` shortcut that emitted FastLED's same-named built-in
  (`RainbowColors_p`, `HeatColors_p`, …) into the sketch, while the preview
  rendered this project's own colour stops. Same palette name, different
  colours, on the default palette of every palette-consuming node. The other
  23 palettes already baked their stops into a `paldef_*` table and matched;
  all 29 now take that path.

  Measured by compiling the generated sketch to WASM and diffing its LED bytes
  against the evaluator frame by frame: a static ramp through `rainbow` went
  from mean Δ 43.6/255 per channel (max 152) to Δ 9.0 (max 50), and Plasma
  from Δ 39–61 to a flat Δ 13.5 — the drift over time disappearing along with
  it. The remainder is a separate, smaller issue: FastLED spreads 16 palette
  entries over 16 intervals and wraps the last back to the first, while
  `samplePalette` spreads them over 15 and clamps.

  **If you have flashed a design using any of those six palettes, its colours
  will change on the next upload** — toward what the preview has always shown.
  Saved projects are unaffected; nothing about their stored shape changes.

- Generated sketches now declare only the palettes they actually name. Every
  palette was previously emitted regardless of use — 29 `CRGBPalette16`
  globals, non-const and so RAM-resident at 48 bytes each. A typical
  single-palette design now spends 48 bytes.

  Measured on a real Arduino Uno build of an 8×8 Plasma sketch: RAM fell from
  1,831 to 775 bytes (89.4% → 37.8% of the 2 KB available) and flash from
  15,032 to 7,072 bytes. That sketch was within a whisker of running out of
  SRAM purely from colour tables nothing read.

  The flash saving is the larger and less obvious half. These globals carry
  dynamic initialisers, so each one also emits constructor code that runs at
  startup — roughly 360 bytes of flash apiece on top of its 48 bytes of RAM.
  An unused palette cost about 408 bytes in total, not 48.

  The SD-show player still declares all of them, and must: a `.show` file
  stores a palette id that `SET_PALETTE` resolves during playback, so any
  palette may be selected by a file the sketch was never compiled against.
  The generative-show controller also keeps the full set, since its pattern
  bodies are rewritten in from separate codegen runs whose palette use isn't
  visible at that point; it targets ESP32-class hardware where the cost is
  under half a percent of RAM.

- The pre-upload RAM estimate now counts palette tables. It had ignored them
  entirely, under-reporting by up to ~1.4 KB. It resolves them the way codegen
  does — reading palette-typed input ports from the node library rather than
  restating which nodes consume one — counting one shared table per distinct
  named palette plus one per palette-building node. The live capacity meter
  was never affected; it reads the real figure from the linker.

## [0.6.1] - 2026-08-06

### Fixed

- Fixed the LED matrix preview collapsing to a postage stamp on short
  viewports — most visibly on Windows at 125% display scaling, where the
  browser viewport drops under the 620px height breakpoint. In that compact
  layout the canvas gave up height three times as fast as the spectrum and
  transport below it, so it rode down onto its own minimum while the
  decoration kept its space; the block was meant to do the opposite. The
  transport rows now hold a content-sized floor of their own so they cannot
  be clipped in return, and the panel scrolls when the matrix and the
  controls do not both fit.

## [0.6.0] - 2026-08-06

### Added

- Shared patterns now carry a looping 5s preview clip captured through the
  same evaluator and renderer the live preview uses, so the community
  gallery can play each card back from that clip instead of live-evaluating
  every pattern on the page at once; live evaluation is reserved for the one
  pattern a visitor actually opens.
- The sharer's own 1–5 star rating now travels with a per-pattern community
  share, seeding the site's rating with a real opinion instead of starting
  every shared pattern at zero. Whole-project shares have no single Pattern
  Library entry to have been rated, so they omit it.

### Changed

- Custom Palette and Poline nodes now show the interactive stop/anchor rail
  at the top of the node body, where the separate gradient preview strip
  used to be, removing the duplicate gradient display.

### Fixed

- Fixed whole-project community shares silently substituting an unrelated
  inner subgraph for the actual canvas content whenever the project used any
  Group nodes: the share path was flattening the top-level canvas and every
  nested group's subgraph into one node list, so the evaluator's terminal
  search could land on a stray nested `GroupOutput` instead of the canvas's
  real one.
- Fixed shared patterns with `MatrixOutput` stripped (the normal
  hardware-agnostic share shape) rendering a "tiny preview": capture fell
  back to evaluating at a hardcoded 16x16 grid while still packing bytes at
  the caller's requested size, leaving roughly three-quarters of every
  frame black.
- Reduced per-frame allocation in the AnimARTrix evaluator path by drawing
  its pixel buffer from the same recycling pool every other node type
  already uses, instead of allocating a fresh buffer every frame.

## [0.5.1] - 2026-08-03

### Changed

- Community sharing now sends a single, hardware-agnostic pattern instead of
  a whole project. A new **Share** icon on each Pattern Library entry hands
  that saved pattern's graph to the community site as-is. The existing
  command-bar **Share** action still hands over the whole active project, but
  now collapses it down to that same shape first, stripping Matrix Output
  and its wires so the shared graph plugs into anyone's rig via that node's
  own defaults rather than the sharer's board, pins, or chipset. Controller
  and LED count still travel along as separate, editable metadata.

## [0.5.0] - 2026-08-03

### Added

- Added a **Share** action to the command bar and File menu that hands the
  current named project directly to the community site: it packages the
  project along with its detected controller and LED count and opens them in
  a new community tab for the maker to review before publishing. Blocked
  pop-ups and projects over the 2 MB community upload limit are reported
  in place; the existing copyable graph share link remains available as a
  separate action, and the handoff does not persist the project or share
  authentication between sites.

### Changed

- Replaced the universal Pattern Ratings percentage with **Pattern Insights**:
  Studio now judges each pattern against an inferred or manually selected
  intent, examines the complete captured run plus multiple audio scenarios,
  and presents a verdict with weak/typical/strong evidence and actionable
  critique. Persistent personal 1–5 star ratings remain independent of Studio
  Score and can be used alongside intent and score when building collections.
  Library scans are now explicit and cancellable and are subject to the same
  per-pattern trust gate described below.

### Fixed

- Fixed preview recordings (PNG/GIF/WebM) diverging from the live preview in
  five ways: exports now render through the same renderers the on-screen
  matrix uses, so soft/dreamy/cyberpunk/neon/CRT styles and cross-LED glow
  bleed are captured correctly instead of exporting flat; a captured
  PerformanceGenerator show overlay is no longer dropped; a new warm-up
  option renders and discards leading frames so Fire/Trails/Particles/Game of
  Life/Reaction-Diffusion start settled instead of in their blank boot state;
  and 1-row/1-column strip exports no longer gain a phantom black row. A
  related fix replays a folded recording of the live microphone so
  audio-reactive graphs animate in exports instead of sampling one frozen
  instant.

- Fixed a freeze when a full Pattern Insights library scan completed:
  evidence thumbnails now render directly from packed pixel bytes and
  memoize so unrelated card updates don't redraw every canvas, instead of
  mounting the full live LED renderer three times per result card.

- Fixed a GIF export freeze by moving quantization and LZW compression off
  the UI thread, replacing the expensive gradient median-cut path with a
  fast balanced RGB palette, and adding backpressure, cancellation, and
  bounded finalization memory.

- Fixed a WebM recording freeze by rasterizing frames through the shared
  pixel-buffer renderer, skipping obsolete catch-up frames instead of
  blocking the page, and showing an explicit finalization state after the
  last frame.

- Fixed a PNG export freeze by rendering snapshots through the same shared
  rasterizer and showing an explicit finalization state while the browser
  compresses the image.

### Security

- Nested subgraphs — a Group, or a pattern reached through
  `Pattern Collection → Show Engine` — now honor the workspace's untrusted
  trust flag. `evaluateGraph`'s two recursion points previously fell back to
  their `trusted = true` default, so an imported, share-linked, or
  project-file workspace the user had not yet approved via "Trust and run"
  would still execute `CustomFormula`/`FieldFormula`/`Code` nodes as soon as
  they sat inside a group or a pattern collection — the normal shape of a
  shared pattern.

- Pattern Insights scanning now resolves trust per pattern instead of always
  rendering as trusted. Bundled curated patterns run as before; any other
  pattern containing a gated node (directly or in a nested group) prompts
  "Trust and rate" vs. "Skip this pattern" before it executes. A yes is
  remembered by content; a no is not cached, so the pattern is asked again
  on the next scan rather than left permanently unrateable.

## [0.4.0] - 2026-08-02

### Added

- Added a **3D Wireframe** pattern node. It renders rotating built-in
  Platonic-solid presets or an uploaded custom mesh with orthographic or
  perspective projection, optional depth shading, independent X/Y/Z spin,
  live preview, and matching FastLED code generation. Oversized custom meshes
  are automatically decimated within the node's validated vertex/edge limits.

- Added an RTC clock and time-of-day scheduling. An **RTC Clock** source node
  publishes calendar fields plus `valid`/`synced`/`stale` status from one of
  four time sources: the sketch's compile-time build stamp, a manually
  entered date/time, NTP over Wi-Fi, or a battery-backed DS3231 on the board's
  default I²C bus. The DS3231 path uses Arduino Wire directly, needs no RTClib
  dependency, and maps the chip's oscillator-stop flag to `stale`. A
  **Schedule Trigger** node reads that clock through ordinary ports and fires a
  time-of-day window (with a 0–1 progress output) or a one-shot daily trigger,
  gated by day-of-week rules. A **Clock Display** node renders the time as a
  digital or analog face, or runs as a local stopwatch/timer. Preview mirrors
  whichever time source is selected; generated firmware runs a free-running
  software clock for the first three sources (NTP corrects it once Wi-Fi/sync
  succeeds rather than staying dark until then), and Graph Health flags
  unsupported boards, incomplete
  schedules, and an unwired clock display. NTP time sync shares the same
  Wi-Fi bootstrap and browser-local credential store as Art-Net input.
  Experimental until hardware validation passes for software-clock drift, a
  real NTP sync, and a physical DS3231 are recorded.

- Added DMX / Art-Net input. A **DMX / Art-Net** source node carries one
  512-channel universe down a single `dmx` wire, and a **DMX Channel** node
  decodes one slot into a normalized value, a raw byte, and active/changed
  flags. Preview receives Art-Net through a UDP listener in the local helper,
  with connection, packet-rate, and live-channel status on the node. Generated
  firmware implements both transports: Art-Net over Wi-Fi on ESP32/ESP8266, and
  real DMX512 through an RS-485 transceiver on ESP32 (`esp_dmx`, vendored
  automatically by the `fbuild` engine). Validation blocks DMX512 on non-ESP32
  targets and network modes on boards without Wi-Fi, folds the DMX UART pins
  into the shared GPIO conflict check, and flags missing or conflicting Wi-Fi
  settings. Experimental until a hardware validation pass is recorded.

- Added multiple Matrix Output routes in one project. Each route can select an
  independent frame branch and configure its own pins, chipset/color order,
  dimensions, physical layout, brightness, and fit/crop mapping. Preview can
  switch between routes; generated firmware initializes all controllers and
  updates them with one synchronized show call, with cross-output GPIO/layout,
  aggregate power, and RAM validation.

- Added preview recording and export: a **⏺ Record** button in the LED
  preview header opens a dialog that captures the matrix as a PNG snapshot,
  an animated GIF, or a WebM video, with duration, frame rate, scale
  (pixels per LED), seamless-loop crossfade, and LED-look vs. flat-pixel
  style options. Clips render offline and deterministically from the graph
  (stateful nodes run in an isolated state namespace, so the live preview
  is undisturbed), and the GIF encoder is built in with no new dependencies.

- Added an always-available Graph Health drawer with continuously refreshed,
  node-attributed diagnostics for wiring, expressions, pin conflicts,
  preview-only behavior, output power, internal RAM, show structure, and board
  compatibility. Each issue includes a specific repair and can locate the
  affected node or open the relevant workspace control.

- Added a dockable **Performance Deck** for pinning graph properties as large
  knobs, faders, toggles, or selectors. Performers can save and recall parameter
  scenes, morph between two scenes, invoke a panic/restore action, and learn MIDI
  or keyboard bindings without leaving the live graph.

- Added **Pattern Ratings**, an offline quality pass over saved and bundled
  patterns that scores structure, colour balance, brightness, stability, graph
  health, and audio wiring. Rated selections can be turned directly into a
  Pattern Collection, and the bundled audio-reactive shelf was expanded and
  polished using the same checks.

- Added **Palette from Image**, which extracts two to eight representative
  colours from an uploaded image using weighted median-cut quantisation and
  bakes the resulting palette into generated firmware.

- Added opt-in beta hardware coverage reports. The deploy panel identifies
  whether the current host/board/layout/workflow has a recorded support row and
  lets testers explicitly copy or download a privacy-reviewed report; nothing
  is submitted automatically.

- Expanded the node catalogue and node controls with additional Ease variants,
  board-aware pin selection, richer Audio Hue weighting, matrix-aware shape
  sizing, and the completed node-reference/card set for the current library.

### Changed

- Reworked project management around named, autosaved workspaces with recent
  project access, create/duplicate/rename/delete controls, per-project upload
  targets, helper-backed disk mirroring, recovery snapshots, and explicit
  save/continue prompts. Legacy autosaves migrate into the default project.

- Improved the first-run path with guided starters, a redesigned Start gallery,
  clearer in-app help, progressive node-library disclosure, quick audio recipes,
  and refreshed README imagery and pixel branding.

- Expanded the Matrix Output workflow with a streamlined setup wizard, build
  engine switching, custom board-manager URLs and core updates, board-aware GPIO
  guidance, live flash/RAM capacity reporting, wiring diagnostics, and clearer
  upload/readiness errors.

- Added resizable workbench panels and layout presets, improved graph fitting and
  tidy/splice behavior, and completed keyboard/screen-reader smoke coverage for
  the core authoring and upload path.

- Updated the helper toolchain to `fbuild 2.5.4` and broadened recorded hardware
  coverage to include ESP8266 strip upload, wiring diagnostics, and live stream,
  plus ESP32-S3 microphone-driven generative-show transitions and particles.

- Kept RTC/NTP, DMX/Art-Net, PSRAM, tiled/custom layouts, and the music-sync SD
  pipeline explicitly experimental until their remaining hardware-validation
  runs are recorded in the beta support matrix.

### Fixed

- Fixed sustained live streaming freezes caused by unread helper output pipes,
  blocked serial writes, and receiver reads that could wait forever after a
  dropped byte. Also fixed all 1-row/1-column layouts silently dropping every
  streamed frame because display dimensions were used instead of frame
  dimensions.

- Fixed music-sync SD provisioning and playback issues found on real hardware:
  first-write acknowledgement timeouts, undersized ESP32 app partitions,
  excessive audio-library memory use, an invalid DAC API, and incorrect playback
  position tracking.

- Fixed show-codegen buffer/brace issues, Kaleidoscope code generation,
  brightness amplification, stale upload ports, upload contrast/error recovery,
  and misleading unsupported-node comments in generated show firmware.

- Fixed project and graph-state regressions including lost browser-only projects,
  an unreachable project manager, invisible no-save state, group navigation
  discarding undo history, duplicate ids during multi-pattern drops, and node
  drags requiring two Undo presses.

- Fixed pattern-library selection and rendering issues, invalid palette fallbacks,
  sidebar preference loss on an empty canvas, record-dialog Escape handling,
  Save As picker fallback, context-menu layering, preview sizing, and excessive
  code generation/store subscriptions during ordinary graph interaction.

- Fixed Intel macOS desktop dependency resolution by retaining the
  `cryptography <49` constraint required by `esptool 5.3.1`, compiling the
  matching fbuild 2.5.4 source in macOS packages, and adding Intel macOS to the
  cross-platform dependency-compatibility matrix.

### Security

- Wi-Fi credentials entered for Art-Net input or NTP time sync are held in a
  browser-local store keyed by node id instead of as node properties, so they
  never travel in project files, share links, or the helper-backed `Projects/`
  mirror. Previously saved values migrate into the local store and are stripped
  from the project on load. Generated firmware still embeds the credential in
  plain text, since a sketch has no other way to join a network.

- Refreshed vulnerable transitive development dependencies used by linting and
  production builds. Both the production and full npm dependency audits now
  report zero known advisories.

## [0.3.0] - 2026-07-20

Renamed the project to **Design Studio for FastLED** following trademark
feedback that "FastLED ___" read as an official FastLED product rather than a
compatible companion tool.

### Changed

- Renamed the app from "FastLED Studio" to "Design Studio for FastLED"
  throughout: display text (README, docs, in-app UI, generated-firmware
  comments), `package.json`/PWA manifest identifiers, localStorage key
  prefixes, the desktop app's per-user data folder, release-artifact naming,
  and the Windows/macOS launcher files.
- Replaced the branding SVGs and the empty-canvas start-screen wordmark PNG
  with versions reading "Design Studio" (paired with the existing "for
  FastLED" tagline), and retook the README screenshots against the renamed
  app.
- Updated hardcoded repository links (Help modal, hardware-validation report
  links, issue templates, README, CONTRIBUTING) to the renamed GitHub
  repository, `stevenmunn312-tech/Design-Studio-for-FastLED`.

### Fixed

- Check out Git history in the desktop draft-release job before invoking the
  GitHub CLI to create or update a release.

## [0.2.0] - 2026-07-17

First public beta.

### Added

- Public-beta release docs: a beta support matrix, supported-platform policy,
  versioning/tagging procedure, third-party notices, and security reporting
  instructions.
- A multiline-aware Text authoring path with a clearer font manager in the
  Inspector, keeping preview and codegen aligned for custom fonts.
- Concrete PWA install icons and explicit offline/hardware-workflow guidance in
  the README and Help modal.
- Backend Python dependency pinning via direct requirements, a shared
  constraints file, and CI coverage for clean installs on Windows, macOS, and
  Linux.
- A documented desktop viewport contract covering the supported minimum window
  size and the expected degrade path below it.
- A self-contained desktop distribution path: PyInstaller freezes the existing
  frontend/upload helper, bundles fbuild and esptool, isolates mutable user data,
  launch-smokes the result, and emits a portable platform archive.
- Contribution scaffolding for the beta: `CONTRIBUTING.md` plus GitHub issue
  forms for bug reports, hardware validation reports, and feature requests.
- An in-app **About** tab in Help (also reachable from View → About) showing
  the app version, maintainer, MIT license, and credits for Stefan Petrick /
  AnimARTrix, FastLED, Essentia, and the bundled open-source dependencies.
- A tagged/manual GitHub Actions workflow that builds, launch-smokes,
  checksums, and uploads portable desktop archives for Windows, Linux, macOS
  Apple Silicon, and macOS Intel/Rosetta, with optional draft pre-release
  assembly after every platform passes.

### Changed

- The public-beta support promise is now narrower and explicit: only recorded
  end-to-end validation rows are promoted from experimental status.
- Release/readiness references in `README.md`, `CLAUDE.md`, `docs/index.md`,
  and `todo.md` now point to the release docs as the source of truth.
- `README.md` now states the beta stability scope explicitly: breaking changes
  are expected between beta releases, file formats are not final, and saved
  work should be exported before upgrading.

### Removed

- Untracked leftover working-session screenshots from the repository root and
  `artifacts/`, and gitignored those paths.

### Fixed

- Allow the desktop packaging dependency set to resolve on Intel macOS by
  keeping `cryptography` below the upper bound required by `esptool 5.3.1`.
- Replace the unusable macOS executables in the upstream `fbuild 2.5.0` wheel
  with binaries compiled from its exact tagged source commit on each Mac
  architecture before freezing the desktop bundle.

## [0.1.0] - Initial pre-beta baseline

### Added

- Browser-based node-graph authoring for FastLED matrix patterns with live
  preview, code generation, hardware upload helpers, generative shows, and
  music-synced SD-show tooling.
