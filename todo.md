# Todo

Active steps only. 1.1.0 is released on GitHub, the website and the Microsoft
Store (2026-12-05). Every code finding of the two 2026-12-05 app review passes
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
