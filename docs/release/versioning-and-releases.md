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

A tag may move only while no release is published and no package is submitted
to the Store (`v1.0.5` moved once, to `da96529a7`, to take the wrong-board
check).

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
6. Build each advertised desktop archive on its target OS with
   `npm run package:desktop`; record checksums and repeat the
   [clean-machine smoke test](clean-machine-smoke-test.md).
7. Sign and notarize platform executables before describing them as supported.
8. Commit the version bump and changelog update.
9. Create an annotated tag `vX.Y.Z` and push the commit and tag together.
10. Submit the Store package built from that tag
    ([Microsoft Store](microsoft-store.md#submit)).
