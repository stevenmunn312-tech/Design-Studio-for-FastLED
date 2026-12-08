# Bench checklist: 2026-12-05 review fixes (G, H, I)

The fixes in sections G, H and I of the 2026-12-05 app review are in `main`
(commits `560e8683e`, `42e13de70`, `0ffe92fa9`). Tests and compile fixtures
cover their code; this list is what only hardware can show. It is ordered by
the rigs already on the bench, so each rig is set up once.

Record each result as a dated row in the
[support matrix](../release/beta-support-matrix.md) or a
[bench report](../reports/bench/), then tick it here. A failure gets its
serial log and a one-line description. Parts nobody here owns are at the end;
they move to the [bench backlog](bench-backlog.md).

## Rig 1: ESP32-S3 N16R8 SD Music Player

The Music Player rig from the board-link runs: microSD on SPI, MAX98357A,
the 26x17 matrix.

- [ ] **G1, MP3 timing.** Put a 3-minute constant-bitrate MP3 and a
  variable-bitrate MP3 on the card. Play each, pause for about 10 seconds,
  resume. Pass: the show moves smoothly with no once-a-second steps, and at
  the end of the song the show and the audio finish together.
- [ ] **G2, song list.** A card with 3 songs. Pass: the player opens on the
  first song that is ready, advances to the next at the end of each, wraps
  from the last to the first, and Next and Previous follow the same order.
- [ ] **I8, Set from computer.** Add the DS3231 from rig 4 to this player.
  Use Set from computer while the player is idle. Pass: the clock shows the
  right time, and copying a song to the card still works afterwards.

## Rig 2: ESP32-2432S028R ("CYD")

- [ ] **H1, touch with IRQ unwired.** In the touch settings, leave IRQ
  unwired. Pass: no press is reported while nobody touches the panel for a
  minute, and a finger dragged across the panel is tracked.
- [ ] **H6, calibration.** Run Touch Calibration again and save. Pass:
  presses on the four targets and on a few buttons land under the finger,
  in every mount rotation you use.
- [ ] **H2, Toggle.** A design with a Toggle, its Set wired to a Button.
  Pass: the label flips between its on and off text when you press the
  Toggle and when the wired Button sets it.
- [ ] **H4, degree sign.** A Text widget showing a temperature such as
  "21°C". Pass: the degree sign shows on the panel, not "?".
- [ ] **H8, shared styles and pool.** Upload one design with buttons in
  pressed, checked and disabled states. Pass: it looks the same as before
  this round. Then upload a design with 64 widgets and read
  `lv_mem_monitor()` on the serial log after setup; send the figures so
  `customDisplayLvglPool.ts` can be calibrated.
- [ ] **H9, disabled panel.** Turn the panel's Enabled off while a marquee
  runs. Pass: the panel stops updating; with a logic analyser or the
  telemetry log, no SPI frames are sent while it is off.

## Rig 3: two linked boards (ESP32-S3 and a classic ESP32 or ESP8266)

Use the board-link rigs from the network bench. A phone hotspot stands in
for the router.

- [ ] **I10, no router.** Turn the hotspot off before powering both boards.
  Pass: the boards link on the link channel, and a follower that was on the
  router falls back to it and keeps following.
- [ ] **I4, send-only follower.** A follower that only sends (a remote with
  no inputs from the leader). Pass: it never drops the link over 60 seconds.
- [ ] **I5, clock over a link.** Send a clock from the leader to the
  follower. Pass: the follower's Synced shows the leader's state, and turns
  stale when the leader is switched off.
- [ ] **I6, router reboot.** With the hotspot on and NTP synced, turn the
  hotspot off and on again. Pass: NTP shows synced only after the time is
  set, and stays synced once it is.
- [ ] **I3, two projects on one network.** Two pairs of boards, each pair
  from a different project, on the same hotspot. Pass: each follower follows
  only its own leader. Reboot one leader: its follower resyncs to it, and
  the other pair is not disturbed.

## Rig 4: DS3231 clock (Jaycar XC9044) on a classic ESP32

- [ ] **I1, daylight saving.** Set the Clock's time zone to Australia/Sydney
  and use Set from computer. Then change only the time zone to
  Australia/Brisbane and upload again. Pass: the Sydney clock shows local
  time with daylight saving (one hour ahead of Brisbane in summer), and the
  Brisbane clock shows the same moment an hour behind, without setting the
  module again (the module keeps UTC).
- [ ] **I2, Schedule Trigger.** A Schedule Trigger with NTP and Require
  Synced Time on, the board started with the hotspot off. Turn the hotspot
  on. Pass: the trigger does not fire when NTP lands.

## Hardware not on this bench

These go to the [bench backlog](bench-backlog.md) for community testing:

- **I11, W5500 started late:** power the W5500 module after the board
  boots; it should come up within a few seconds.
- **I9, I2S microphone alignment** on an STM32 F4 Black Pill (F411) and a
  SAMD51 board: the levels stay on the right channel over minutes, and on
  SAMD51 a restart realigns at a frame start.
