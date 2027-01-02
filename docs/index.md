# Documentation index

This checkout documents `main`, the only development line. The current release
is `v1.3.0` (2027-01-02), on GitHub; the Microsoft Store still has `v1.2.0`. See
[versioning and releases](release/versioning-and-releases.md). The
[README](../README.md) introduces the product and
[CONTRIBUTING](../CONTRIBUTING.md) explains how to contribute.

Code is the authority. Each document owns one subject; others link to it
instead of repeating it. History lives in [CHANGELOG.md](../CHANGELOG.md) and
Git, not here. [Maintaining documentation](development/documentation.md) says
where new material goes.

## Getting started

- [Development setup](getting-started/development-setup.md)
- [Your first project](getting-started/first-project.md)
- [Upload-helper setup](getting-started/upload-helper.md)

## User guides

- [Hardware workbench](user/hardware-workbench.md): parts, wiring, power and
  the Build Diagram
- [Stereo VU Meter](user/stereo-vu-meter.md)
- [Switching audio sources on the board](user/switching-audio-sources.md)
- [Audio pattern release candidates](user/audio-pattern-candidates.md)

## Architecture

- [Hardware model](architecture/hardware-model.md): boards, parts, peripherals
  and their capabilities
- [Board capabilities](architecture/board-capabilities.md): the Board node,
  LED drivers and project custom boards
- [Build Diagram](architecture/build-diagram.md): the wiring sheet and its
  generated electrical defaults
- [LED output routing](architecture/multi-output-routing.md): route modes and
  data lanes
- [ADR 1: pattern node-group architecture](architecture/decisions/0001-pattern-node-group-architecture.md)

## Feature design

Behaviour and rationale for each feature.

### Patterns and rendering

- [Pattern nodes](design/pattern-nodes.md): contracts, parity rules and RAM
  costs for tiling, symmetry, Turing, Fourier, simulations, strings and segment
  networks
- [Field pipeline](design/field-pipeline.md): Float Field, formula nodes and
  transform nodes
- [Code node](design/code-node.md)
- [Transition catalogue](design/transition-catalogue.md)
- [Preview worker](design/preview-worker.md)
- [SD Video](design/sd-video.md)

### Audio and shows

- [Audio detectors and audio hardware](design/audio-detectors-and-hardware.md)
- [Pattern shows](design/pattern-shows.md): slideshow, collections, show
  sequencing and the Performance Generator
- [Internet radio on the Music Player](design/internet-radio.md)

### Hardware, power and parts

- [Parts library](design/parts-library.md): part types, manifests, signed
  packages, LED output parts
- [Power model](design/power-model.md): supplies, converters, batteries and
  switched banks
- [HUB75 output](design/hub75-output.md)
- [IR remote controls](design/ir-remote-controls.md)

### Boards and networks

- [Multi-board projects and board links](design/multi-board.md)
- [Networking](design/networking.md): Wi-Fi identity, wired Ethernet, DMX /
  Art-Net input, Web Remote, ESP-NOW Input and Home Assistant
- [Wireless updates](design/wireless-updates.md): uploading to an ESP32 or
  ESP8266 over the network
- [RTC clock and scheduled triggers](design/rtc-clock-and-schedule.md)

### Displays and controls

- [Displays](design/displays.md): parts, content sources, panel ownership and
  firmware
- [Touch controls](design/touch-controls.md): direct inputs, wire-first
  controls, the live touch screen and LED output status

### Workspace

- [Workspace layout](design/workspace-layout.md): four tabs, one sidebar, the
  viewport contract
- [Library sharing](design/library-sharing.md)
- [Embed mode](design/embed-mode.md)
- [Node reference layout](design/node-reference-layout.md)

## Reference

- [Display node reference](reference/displays.md)
- [Node cards](reference/node-cards.md) (generated)
- [Hardware catalogue](reference/hardware-catalogue.md) (generated)
- [Upload-helper API](reference/api/upload-helper.md)

## Development

Read the matching patterns file before changing an area: these hold the
implementation rules and known traps. [CLAUDE.md](../CLAUDE.md) routes agents
to the same files.

- [Graph and nodes](development/patterns/graph-and-nodes.md)
- [Validation and deploy](development/patterns/validation-and-deploy.md)
- [Hardware and the Build Diagram](development/patterns/hardware-and-build-diagram.md)
- [Player, shows and controls](development/patterns/player-shows-and-controls.md)
- [Fixed displays](development/patterns/fixed-displays.md)
- [Custom screens](development/patterns/custom-screens.md)
- [Firmware generation](development/patterns/firmware-generation.md)
- [Build helper](development/patterns/build-helper.md)
- [Debug node](development/patterns/debug-node.md)
- [Workspace UI](development/patterns/workspace-ui.md)
- [Testing](development/patterns/testing.md)

Other development notes:

- [Maintaining documentation](development/documentation.md)
- [Hardware asset import](development/hardware-asset-import.md)
- [Backend Python dependencies](development/backend-dependencies.md)
- [fbuild workarounds](runbooks/fbuild-workarounds.md): the pinned engine and
  what the helper compensates for

Repeatable test procedures:

- [Display budget bench](development/testing/display-budget-bench.md): touch,
  LVGL and heap on a panel
- [Network DMX bench](development/testing/dmx-network-bench.md): Art-Net and
  sACN without DMX hardware
- [Performance profile](development/testing/performance-profile.md): frame rate
  and main-thread spikes

## Plans

The [root todo](../todo.md) holds the open steps for the next releases. These
hold open work that is not scheduled.

- [Bench and community testing backlog](plans/bench-backlog.md)
- [Bench checklist for the 2026-12-05 review fixes](plans/bench-checklist-2026-12-review.md)
- [Deferred work](plans/post-v1.md)
- [Hardware expansion roadmap](plans/hardware-expansion-roadmap.md)

## Release and support

The [support matrix](release/beta-support-matrix.md) is the authority for
supported versus experimental hardware.

- [Support matrix](release/beta-support-matrix.md)
- [Supported platform policy](release/supported-platform-policy.md)
- [Hardware validation guide](release/beta-hardware-validation.md): how to
  report a bench result
- [Versioning and releases](release/versioning-and-releases.md)
- [Desktop distribution](release/desktop-distribution.md)
- [macOS signing and notarization](release/macos-signing.md)
- [Clean-machine smoke test](release/clean-machine-smoke-test.md)
- [Keyboard and screen-reader smoke test](release/accessibility-smoke-test.md)
- [Microsoft Store](release/microsoft-store.md) and its
  [listing copy](release/store-listing.md)
- [Parts publishing](release/parts-publishing.md)

## Reports and evidence

Dated results from a stated configuration. A compile proves the sketch builds,
not that it works on hardware.

Compile checks:

- [Sensors and inputs](reports/compile/sensors-and-inputs.md)
- [Actuators and power](reports/compile/actuators-and-power.md)
- [Boards and links](reports/compile/boards-and-links.md): controller and
  custom boards, board links, Ethernet, IR, PlatformIO export, designed Web
  Remote pages
- [Displays](reports/compile/displays.md)
- [Patterns and shows](reports/compile/patterns-and-shows.md)
- [v1 targeted pass](reports/compile/v1-targeted-pass.md)
- [1.2.0 compile matrix](reports/compile/release-1-2-0.md)
- [1.3.0 compile matrix](reports/compile/release-1-3-0.md)

`scripts/compile-fixtures/compile-matrix.py` builds the fixture families one at
a time and writes a log and summary to `artifacts/compile-matrix/`; run it with
`--list --engine all` to see the plan. Targeted builds may run
locally or on GitHub (`.github/workflows/compile-matrix.yml`); the whole matrix
runs only when the maintainer asks for it.

Bench records:

- [Peripheral bench](reports/bench/peripheral-bench.md): inputs, Stereo VU,
  XC4630 bring-up
- [Network and performance bench](reports/bench/network-and-performance-bench.md):
  board links, node shares

Audits:

- [Property input audit](reports/reviews/property-input-audit.md)
- [Whole-app defect audit, December 2026](reports/reviews/2026-12-whole-app-defect-audit.md)
