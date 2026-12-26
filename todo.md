# Todo

Active steps only. 1.1.0 is released on GitHub, the website and the Microsoft
Store (2026-12-05). Every code finding of the two 2026-12-05 app review passes
is done and recorded in the [changelog](CHANGELOG.md) and Git history; what is
left of them needs a real machine or a later dependency release. The
[2026-12-26 bug hunt](#bug-hunt-2026-12-26) has one decision and four leads left. Tick each when
its outcome is recorded where it belongs, and empty this file when they are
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

Prepared 2026-12-17 (version, changelog, README, notices, support matrix).
**1.2.0 ships with signed and notarized macOS packages and waits for them**
([macOS signing](docs/release/macos-signing.md)). The steps left follow the
[release checklist](docs/release/versioning-and-releases.md#release-checklist).

- [ ] Apple Developer Program enrolment approved (paid 2026-12-17), secrets
  added, and a macOS-only Desktop Packages run signed, notarized and checked;
  then `MACOS_SIGNING_REQUIRED=true`.
- [ ] Changelog date set to the tag date.
- [ ] CI green on the commit to tag.
- [ ] Annotated tag `v1.2.0` on that commit, pushed on its own; the release
  workflow gates it and drafts the GitHub release. It has never run past its
  gate.
- [ ] Clean-machine smoke test on the draft's packages.
- [ ] Release notes in the draft, keeping its integrity record; publish.
- [ ] Store MSIX from the same run, checked against `SHA256SUMS.txt`, submitted
  from Edge.
- [ ] Record the release in the versioning doc's table and point the website
  at it.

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
  minimatch advisories under `vite-plugin-pwa`).

## Bug hunt 2026-12-26

What is left of four parallel hunts over the code at `9b165e008`. Everything else
they found is fixed and in the [changelog](CHANGELOG.md). Line numbers are from
that commit.

### Low

- [ ] **B49 · The Delete key does not do what Help says (R in the store).** Help
  and Delete Selected leave the physical part on the bench; the key removes it
  and leaves dead Control Deck pins (`src/state/graphStore.ts:872`). A test
  expects the key to remove a display, so **decide which behaviour is right
  first**. *Fix:* send the key through `deleteSelection`, or correct Help; clean
  up deck pins either way. *Test:* key and menu agree.

### To confirm before scheduling

Leads traced in code with no proof that a person can reach them.

- [ ] **Open project saved elsewhere:** the Projects window takes a newer disk
  version of the open project into the list while the canvas keeps the old graph
  (`refreshFromDisk` in `src/state/projectStore.ts`), so the next save may
  overwrite the newer one.
- [ ] **Code node start-up:** the 100 ms timeout includes worker start-up
  (`src/state/codeSandboxRuntime.ts:1001`), so a slow computer may never draw.
- [ ] **Vendored libraries:** the HUB75, audio and ZeroI2S checks test only that
  files exist, so a later version pin may keep the old copy.
- [ ] **ESP32-S3 with an SD card and an ST7789:** automatic placement can put them
  on two SPI buses, which the upload gate then blocks.
