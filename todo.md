# Todo

Active steps only. 1.2.0 is released on GitHub and the Microsoft Store
(2026-12-27). Every code finding of the two 2026-12-05 app review passes
is done and recorded in the [changelog](CHANGELOG.md) and Git history; what is
left of them needs a real machine or a later dependency release. Tick each step
when its outcome is recorded where it belongs, and empty this file when they are
done.

- **Bench and community testing** is in the
  [bench backlog](docs/plans/bench-backlog.md).
- **Deferred and follow-on work**, including macOS and Linux signing, is in the
  [post-v1 list](docs/plans/post-v1.md).
- **Completed release work** is recorded in the
  [changelog](CHANGELOG.md), the
  [support matrix](docs/release/beta-support-matrix.md), the
  [smoke tests](docs/release/clean-machine-smoke-test.md) and Git history.

## 1.2.0 release

Prepared 2026-12-17 (version, changelog, README, notices, support matrix), then
reopened 2026-12-26: **1.2.0 ships without signed macOS packages**, so users do
not wait for the fixes, and is announced quietly. Signing and the wide promotion
move to 1.3.0. In order:

- [x] Review the bug hunt fixes, then hunt for bugs that lose work.
- [x] Pin FastLED 3.10.10 and fbuild 2.5.61, with the power budget and the
  `ledDrivers.ts` tables checked against its source.
- [x] ESP-NOW Input node ([issue 210](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/210)):
  numbers from a user's own sketch, with a button that copies the sender code.
  Receive only, ESP32 and ESP8266, experimental.
- [x] Test the app by using it in a browser, with the new node and versions.
- [x] Just before code freeze: check for an fbuild release newer than the pin.
  2.5.61 was the newest on 2026-12-27.
- [x] Code freeze, 2026-12-27. Until the `v1.2.0` tag, app and helper code
  changes only to fix a fault the release checks find; docs may still change.
- [x] One full compile matrix on GitHub, on both engines, from the frozen commit
  ([run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/51995819681)).
  It found three faults, fixed and rebuilt in
  [a second](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52000370720) and
  [a third run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52027988145).
- [x] Review and update all docs, README, support matrix, notices and the in-app
  Help.

Then the [release checklist](docs/release/versioning-and-releases.md#release-checklist):

- [x] Changelog: move Unreleased into 1.2.0 and set its date to the tag date.
- [x] CI green on the commit to tag.
- [x] Annotated tag `v1.2.0` on that commit, pushed on its own. The
  [release run](https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/actions/runs/52055321550)
  passed and drafted the release; its files match `SHA256SUMS.txt`. The tag moved
  from `7925564f4` to `cdf1b9102` on 2026-12-27 for faults the smoke test found.
- [x] Clean-machine smoke test on the draft's packages, on GitHub: all five passed
  ([results](docs/release/clean-machine-smoke-test.md#results)).
- [x] Short board test of the Store package in a new standard account.
- [x] Delete the unpublished `v1.2.0-superseded` draft once 1.2.0 is out.
- [x] Release notes in the draft, keeping its integrity record.
- [x] Store MSIX from the same run submitted on 2026-12-27. Its SHA-256 matches
  `SHA256SUMS.txt` and it passed the certification kit.
- [x] The Store certified 1.2.0 and serves it, and the GitHub release is published
  (2026-12-27).
- [x] Record the release in the versioning doc's table.
- [x] Website offers 1.2.0 (2026-12-27).

## 1.3.0 release

- [ ] Apple Developer Program enrolment approved (paid 2026-12-17), secrets
  added, and a macOS-only Desktop Packages run signed, notarized and checked
  ([macOS signing](docs/release/macos-signing.md)); then
  `MACOS_SIGNING_REQUIRED=true`.

## Pattern library review

- [ ] **Decide whether to do the 32 retunes left open** (the owner's decision).
  The review stopped at its cut line, so these patterns are as they were. To
  render and measure them again, the review used a scratch harness in
  `tmp/patternreview/`, described in Task 2 of the
  [review plan](docs/superpowers/plans/2026-12-29-pattern-library-review.md).
  - **Heavy flicker (15):** String Spectrum Conveyor, String Meteor Pact, String
    Rhythm Ribbon, String Vocal Whitecaps, Pacifica Whitecap Storm, String Bass
    Tide, Velvet Ink Choir, Polar Wave Halo Engine, Harmonic Shard Array, Boid
    Thunder Flock, Turbulent Deep, Vocal Gravity Veil, Laser Monsoon Parade,
    Spiralus Percussion Shrine and Psydance.
  - **Milder faults (17):** String Midrange Marble, Tidal Glass Meditation,
    String Drum Lanterns, String Confetti Sustain, String Quiet Song Jewels,
    Polar Bloom, Wireframe Bass Cage, Sunset Bloom Spectrum, Heartline Tracer,
    Strange Attractor Fog, Ultraviolet Lava Lamp, Phyllotaxis Bloom, RGB Blob
    Thunder Garden, String Lantern Chase, Roseglass Quietude, Sunset Silk and
    Quiet Filigree.

## Open from the 2026-12-05 app review

- [ ] **F10 · macOS helper on a person's Mac.** The code is done and
  `macOS Helper Check` passed on macos-15 (2026-12-09). Still to see on a real
  desktop: a real card reader, and whether the Open/Save panel takes the
  keyboard by itself (on the runner Finder stayed frontmost, so the test
  brings the panel forward).
- [ ] **G, H and I bench checks.** In the
  [bench checklist](docs/plans/bench-checklist-2026-12-review.md), ordered by
  rig. The W5500 and STM32/SAMD51 checks moved to the bench backlog.
- [ ] **Drop the `workbox-build` glob override** in `package.json` once
  workbox-build takes glob 15 or later itself (it clears the dev-only glob and
  minimatch advisories under `vite-plugin-pwa`). Checked 2026-12-29:
  workbox-build 7.4.1 is the latest and still asks for glob `^11.0.1`, so the
  override stays. Recheck with `npm view workbox-build version dependencies.glob`
  when a release after 7.4.1 appears.
