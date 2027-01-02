# Versioning and Releases

Design Studio for FastLED uses semantic versioning. Releases below `1.0.0` were
public betas whose formats could change between versions; from `1.0.0` the save
format is a compatibility baseline (below).

## Development lines and the v1 baseline

`main` is the single development line. The last state of the 0.7 public-beta
line is the `beta-final` tag. `v0.8.0` (2026-11-16) was the first release cut
from `main`; it does not migrate 0.7 saves. The 1.0 releases:

| Release | Date | Notes |
| --- | --- | --- |
| `v1.0.0` to `v1.0.3` | 2026-11-22 to 2026-11-28 | Tagged, never published. |
| `v1.0.4` | 2026-11-28 | First published: Microsoft Store and GitHub release. |
| `v1.0.5` | 2026-12-01 | First release that downloads parts from the online library. |
| `v1.1.0` | 2026-12-05 | Opens the library to part types 1.0.5 refuses (buttons, pots, pin providers, 24 V LEDs, DMX output). On the Store and GitHub. |
| `v1.2.0` | 2026-12-27 | 54 patterns, ESP-NOW Input, bitmap fonts, and fixes for lost work. Not promoted widely: macOS signing was not ready. On the Store and GitHub. |
| `v1.3.0` | 2027-01-02 | Designed phone pages, Home Assistant, wireless updates, PlatformIO export and retuned patterns. macOS still unsigned, so not promoted widely. On GitHub; not submitted to the Store yet. |

A version tag never moves (decided 2026-12-08). A tag on a broken commit is
left as it is, and the fix ships as the next patch version. Earlier, a tag
could move while nothing was published or submitted (`v1.0.5` moved once, to
`da96529a7`, to take the wrong-board check). `v1.1.0` broke even that: it was published from `1014e30`, whose CI had
failed, then recreated on `6317102` with a feature commit, and nothing
recorded which MSIX the Store certified. The
[release workflow](#release-workflow) exists to stop a repeat.

`v1.2.0` broke the rule once more: on 2026-12-27, with only an unpublished draft
made from it, the tag moved from `7925564f4` to `cdf1b9102` to take the faults the
smoke test found. The rule stands. Smoke-test the Desktop Packages build before
tagging ([On GitHub](clean-machine-smoke-test.md#on-github)), so a fault found
there needs no new tag.

**The v1 save format froze on 2026-11-21** and is the compatibility baseline.
A save written by v1.0.0 must open in every later version. Adding a node type,
port, property or optional field is free. Removing or renaming one, or changing
what a saved value means, needs a migration from format 1, a raised
`SAVE_FORMAT_VERSION` and a release note. The freeze covers the whole project
file:

- the graph: node type ids, port ids (edges and exposed inputs) and property
  keys, held by `src/state/__tests__/saveFormatBaseline.json`, which its test
  checks against `NODE_LIBRARY`;
- panels and screens: display documents, at `schemaVersion` 1. A document
  with another schema version is dropped on load, so a schema change also
  raises `SAVE_FORMAT_VERSION`;
- controls: the Control Deck (`performanceDeck`: pins and scenes), and the
  control nodes such as Control Map, which the graph baseline covers;
- pattern files and `#share=` links, which carry the same workspace shape.

Project and pattern files carry `formatVersion` (currently 1, from
`src/state/saveFormat.ts`). A file without it predates versions and reads as 1.
An app refuses a file with a higher number rather than dropping what it does
not know: Open Project File and pattern import say so, the Projects and
Patterns folders leave such files out of the list, and the helper will not
overwrite one with an older format's save. Raise the number only together with
a migration from the previous format.

### Pre-v1 cleanup record

Before the freeze, superseded shapes were removed with no migration. A save
that still uses one opens with that content unknown or unread. The breaks that
can still surprise someone:

- **2026-09-24:** show-time bindings for group inputs named `bass`, `mids`,
  `treble`, `kick`, `snare`, `hihat`, `vocals`, `beat` and `silence`; the
  untagged three-band `.show` audio trailer (the player reads only the tagged
  `AENV` trailer); `BuildProfile.physicalBoardProfileId`; the Board's `usePsram`
  and `usbCdcOnBoot` fields (saves store `psramPolicy` and `serialRoute`);
  the `hardware` node category; and the `AnimatedImage` and `LedStringOutput`
  node types. Hardware part selections persist catalogue ids and LED outputs
  persist `form`.
- **2026-10-20:** the `AENV` trailer moved to version 3, adding 16 equalizer
  bins per frame. A saved song whose analysis or show predates the `spectrum`
  track is analysed again on project load, discarding manual timeline edits to
  that show.
- **2026-11-10:** the audio-reactive patterns' `energy` property and port became
  `reactivity` with no migration, so a wire from Audio Features' Energy or
  Loudness into it is a deliberate choice. The group-input roles are
  `reactivity`, `speed` and `palette`; an undriven `reactivity` follows the mean
  audio band. The show file's `SET_ENERGY` command keeps its name. Speed on
  fourteen audio patterns (Bass Rings through Hi-Hat Shards) now runs the
  internal rate at twice the slider; an unconverted saved pattern plays twice
  as fast.
- **2026-11-17:** File > Import/Export Graph JSON were removed. Open Project File
  reads only the project format.
- **2026-12-16:** the VU meter's full scale moved from 0.25 to 0.5 RMS, and the
  `AENV` trailer to version 4 with the same layout. A version 3 envelope and a
  saved analysis without `channelLevelReference` keep their timeline edits:
  their channel levels are restated on the new scale where they are read, and
  the player sketch reads both versions. Loudness keeps its scale.
- **2026-11-21:** the round-eight alias table was deleted. Saves from before
  2026-11-19 that use the nine old type ids (`Clock`, `Temperature`,
  `FieldWarp`, `CustomFormula`, `PrismStorm`, `Sequencer`, `Ripple`, `Symmetry`,
  `TransitionSet`) or the renamed ports and properties open with those nodes
  unknown. Content trusted only in the first trust store
  (`trusted-pattern-content.v1`) is asked about once more. Kept on purpose: the
  Amplifier's `MAX98357A` value, bench layout ids such as `microwave-motion`,
  and the whole-show freeze for a music entry edited before show locks
  (2026-10-19), which lives in the music library.

## Version scheme

- `MAJOR`: intentionally breaking release-line changes or a stable
  support-policy reset.
- `MINOR` (`x.y.0`): new features, meaningful workflow changes, or new
  supported rows.
- `PATCH` (`x.y.z`): fixes, tests, docs, dependency refreshes, or packaging
  changes that do not intentionally change the main workflow.

Tags use a `v` prefix (`v1.1.0`) and point at the exact commit that matches the
release notes and packaged artifacts.

## Release checklist

1. Update `README.md` and `CHANGELOG.md`; remove shipped items from the
   active-only `todo.md`. Keep `CLAUDE.md` limited to durable agent guidance.
2. Update `package.json`'s version field.
3. Review [the support matrix](beta-support-matrix.md) and the
   [supported-platform policy](supported-platform-policy.md) so the support
   promise matches the validation evidence.
4. Review `THIRD_PARTY_NOTICES.md` for new bundled assets or dependency changes.
5. Run the verification gates for the release scope. Run `npm run -s build`
   before pushing app code (the build fails when the entry chunk passes the PWA precache limit).
6. Commit the version bump and changelog update and push it to `main`. Let
   CI finish green on that commit.
7. Create an annotated tag `vX.Y.Z` on that commit and push the tag on its
   own: `git push origin vX.Y.Z`. The [release workflow](#release-workflow)
   gates it, builds every package and drafts the GitHub release.
8. Repeat the [clean-machine smoke test](clean-machine-smoke-test.md) on the
   draft's packages. Sign and notarize platform executables before describing
   them as supported.
9. Replace the draft's notes with the release notes, keeping its integrity
   record, and publish the draft by hand.
10. Submit the Store MSIX from the same workflow run, after checking it
    against the draft's `SHA256SUMS.txt`
    ([Microsoft Store](microsoft-store.md#submit)).

## Release workflow

`.github/workflows/release.yml` runs when a `vX.Y.Z` tag is pushed. It builds
only a commit that CI already proved, records a SHA-256 for every package, and
leaves a draft. It never publishes a release, never edits or deletes an
existing one, and never creates, moves or deletes a tag.

1. **Gate** (`scripts/release/release_gate.py gate`, read-only API calls with
   the run's token). It refuses, listing every failed check in the run
   summary, unless:
   - the tag is `vX.Y.Z` and `package.json` at the tagged commit has version
     `X.Y.Z`;
   - `main` contains the tagged commit;
   - the newest `ci.yml` run on that exact commit, from a push or started by
     hand, concluded success. Pull-request runs do not count: they test a
     merge, not the commit. While that run is queued or running the gate
     waits, up to 75 minutes; if no run appears within 5 minutes it refuses;
   - no GitHub release exists for the tag yet; and
   - the repository variables `MSIX_IDENTITY_NAME`, `MSIX_PUBLISHER` and
     `MSIX_PUBLISHER_DISPLAY_NAME` are set, so the MSIX is Store-ready.
2. **Packages.** It calls the [Desktop Packages](desktop-distribution.md#github-package-workflow)
   workflow for all four platforms, checking out the gated commit by SHA. Each
   job writes a `.sha256` beside its package and attests its provenance, as in
   a manual run.
3. **Checksums.** One `SHA256SUMS.txt` lists every package, the Store MSIX
   included, in `sha256sum` format. It refuses if a package is missing,
   unexpected, or no longer matches the hash its build job wrote. The file is
   the run artifact `release-checksums-vX.Y.Z`, kept 90 days.
4. **Draft.** Just before drafting it checks again that the tag still points
   at the gated commit and that no release appeared, and verifies each archive
   against `SHA256SUMS.txt`. Then it drafts the release on the existing tag
   (`gh release create --draft --verify-tag`) with the four archives and
   `SHA256SUMS.txt`. The draft's notes hold an integrity record: the commit,
   the green CI run, the packaging run and the MSIX's SHA-256. The MSIX is not
   attached: unsigned, it does not install, and the Store signs its own copy.

Only the draft job can write to the repository (`contents: write`); the gate
reads (`contents`, `actions`), and the packaging jobs get what Desktop
Packages already asks for. Every action is pinned to a commit SHA.

**The Store record.** The MSIX submitted to Partner Center is the
`msix-store-upload-windows-x86_64` artifact of the release run (kept 30
days), and its SHA-256 must equal the `.msix` line of the published
`SHA256SUMS.txt`. Check it before uploading:
`sha256sum --check --ignore-missing SHA256SUMS.txt`, or on Windows
`Get-FileHash <file>.msix`. That line is the lasting record of which package
the Store certified.

**When the gate refuses.**

- *CI failed, or was cancelled by a later push:* if the failure was flaky,
  start CI on the tag (`gh workflow run ci.yml --ref vX.Y.Z`), then use
  **Re-run failed jobs** on the release run. If the commit is broken, fix it
  on `main` and release the next patch version; the refused tag stays where
  it is.
- *No CI run:* `ci.yml` skips commits that change only docs, and runs only on
  the newest commit of a push. Start it on the tag as above.
- *Version or branch:* the tag is on the wrong commit; nothing was built.
- Pushing more than three tags at once starts no workflow; push the release
  tag on its own, or run the workflow by hand.

**By hand** (Actions > Release > Run workflow, from `main`) the workflow takes
an existing tag and a mode: `gate-only` runs the checks alone; `build` also
packages and writes `SHA256SUMS.txt` but drafts nothing; `draft-release` is
the full flow. In the first two an existing release or unset Store variables
are warnings, not refusals. Use them to try the gate on an old tag: on
`v1.1.0` it refuses, because CI never ran on `6317102`.

`backend/tests/test_release_workflow.py` covers the gate's rules, the checksum
file and the workflows' shape (triggers, permissions, pins, draft-only).
