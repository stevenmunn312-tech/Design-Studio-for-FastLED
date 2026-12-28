# CLAUDE.md

This file provides repository guidance to Claude Code and other coding agents.

<!-- AUTO-MANAGED: project-description -->
<!-- END AUTO-MANAGED -->

<!-- AUTO-MANAGED: build-commands -->
## Build & Development Commands

Scripts live in `package.json`. The npm scripts intentionally suppress an upstream `punycode` warning; direct `npx vite` or `npx vitest` calls may still print it.

Run only the tests a change touches: `npx vitest related <changed files> --run`, or the test files for that area. Do not run the full suite (`npm test`) locally unless the user asks: CI runs lint, the full suite and `tsc -b` on every push, and several sessions share this machine. Run `tsc -b` only when types changed, and give subagents the same rule. See [testing](docs/development/patterns/testing.md).

<!-- END AUTO-MANAGED -->

<!-- AUTO-MANAGED: architecture -->
## Architecture

`docs/index.md` is the routing index for detailed architecture, design, release, and reference documents. Each node's preview (`src/nodes/<category>/evaluate.ts`) sits beside its firmware (`<category>/codegen.ts`).

Data flows from the React Flow graph through Zustand, graph evaluation, preview/output routing, shared validation, and the selected code-generation/upload path.

<!-- END AUTO-MANAGED -->

<!-- AUTO-MANAGED: conventions -->
## Code Conventions

- Use strict TypeScript, ES modules, single quotes, two-space indentation, and extensionless relative imports.
- Use PascalCase for React components and exported types; use camelCase for functions, variables, actions, and non-component modules.
- Keep component styling in adjacent `*.module.css` files and shared design tokens in `src/themes/tokens.css`.
- Keep tests beside their domain in `__tests__/` directories with `.test.ts` or `.test.tsx` suffixes.
- Use snake_case and type annotations in Python; keep helper tests under `backend/tests/`.
- Prefer shared pure helpers where preview, validation, recording, routing, and firmware must implement the same rule.

<!-- END AUTO-MANAGED -->

<!-- MANUAL -->
## Subsystem Patterns

Detailed contracts and traps live under `docs/development/patterns/`. Read the matching file before changing that area, record new patterns there, and link rather than `@`-importing it.

- [Graph and nodes](docs/development/patterns/graph-and-nodes.md) — trust/evaluation, timing, inputs, palettes, and splicing.
- [Validation and deploy](docs/development/patterns/validation-and-deploy.md) — deploy gates, health repairs, capacity, ports, and readiness.
- [Hardware and Build Diagram](docs/development/patterns/hardware-and-build-diagram.md) — pins, buses, boards, peripherals, pads, and wires.
- [Player, shows and controls](docs/development/patterns/player-shows-and-controls.md) — playback, controls, output runtime, shows, transitions, and VU levels.
- [Fixed displays](docs/development/patterns/fixed-displays.md) — registration, envelopes, thumbnails, TFT/touch, and golden tests.
- [Custom screens](docs/development/patterns/custom-screens.md) — designs, ports, LVGL/assets, themes, templates, and Enabled.
- [Firmware generation](docs/development/patterns/firmware-generation.md) — C++ generation, escaping/order, FastLED trimming, telemetry, and calibration.
- [Build helper](docs/development/patterns/build-helper.md) — build timing, binary export, mtime writes, and sketch caching.
- [Debug node](docs/development/patterns/debug-node.md) — transient diagnostic tool, sink exclusion, save stripping and safety rules.
- [Workspace UI](docs/development/patterns/workspace-ui.md) — tabs, guides, CSS traps, and `ClampedNumberInput`.
- [Testing](docs/development/patterns/testing.md) — cold imports, timeout leakage, and full-run load.

<!-- END MANUAL -->

<!-- AUTO-MANAGED: git-insights -->
## Git Workflow

- Use plain `git`.
- `main` is the single active line. Work directly on `main` by default. Use a focused `codex/` branch only when the user explicitly requests one.
- The old `Hardware` branch is gone: `main` was pointed at it on 2026-11-09 and it was deleted on 2026-11-10. The last public-beta state is the `beta-final` tag.
- Routine pull, branch, stage, commit, push, and draft-PR operations are pre-approved.
- A session hook fast-forwards the checked-out branch from its upstream at start and on each prompt, and reports instead when tracked files are modified or the branch has diverged; see [git sync](.claude/hooks/git-sync/README.md).
- Do not force-push, rewrite shared history, delete branches, hard-reset, or discard user work without explicit approval.
- AI-assisted commits carry a `Co-Authored-By:` trailer naming the assistant that wrote them; Claude Code signs as `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.

<!-- END AUTO-MANAGED -->

<!-- AUTO-MANAGED: best-practices -->
## Best Practices

- Keep this always-loaded file concise; put feature detail in the routed document under `docs/`.
- Do not copy changelog entries, completed implementation phases, dated test counts, or validation narratives into project memory.
- Update the nearest authoritative document and link to it rather than describing the same subsystem in several places.
- Treat `docs/release/beta-support-matrix.md` as the authority for supported versus experimental hardware.
- Put scratch work in the gitignored `tmp/`, and regenerable compile fixtures, bench captures and screenshots in the gitignored `artifacts/`.

<!-- END AUTO-MANAGED -->

<!-- MANUAL -->
## Project-Specific Invariants

- Saves: before v1.0.0, remove superseded pre-1.0 node types, property names, port ids, and workspace shapes cleanly unless compatibility is requested. The released v1.0.0 format becomes the baseline; after it, those shapes require compatibility or an explicit migration and release note.
- User copy: call `MatrixOutput` the **LED output** or its concrete form label; keep `MatrixOutput` only as the code identifier.
- New nodes normally need a definition and description in `src/nodes/<category>/definitions.ts`, preview and firmware handlers, focused tests, README module/count, and a help entry with its live example in `HelpModal/reference/<category>.ts`; preserve preview/firmware parity. Input-only/no-output nodes are sinks: verify the derived `HOT_NODE_TYPES` and `TERMINAL_NODE_TYPES` include them or evaluation/codegen prunes them. See [graph and nodes](docs/development/patterns/graph-and-nodes.md).
- Preserve trust through evaluator and recursive group/pattern paths. Validate user text before C++ interpolation; gate mount-time I/O on workspace trust.
- Hardware-wide reads use `rootGraphNodes`/`rootGraphEdges` or their hooks; hardware writes always target the root graph.
- Preview animation is wall-clock driven. Master Speed scales the evaluator's single clock, never the preview; Music Player refuses it because track position is its clock.
- UI invariants: change `StudioNode` handle constants and CSS together. Popups, menus and dialogs close on Escape through `useEscapeLayer` (`src/hooks/useEscapeLayer.ts`), never their own keydown listener, so one Escape closes only the most recently opened layer.
- The hardware workbench scales each part by the cube root of its own size; physical-unit drawing reads that part's `mmScale`. Emitter runs instead scale by the emitter and draw broken to bound length. See [hardware nodes](docs/architecture/hardware-model.md).
- New physical-part visuals require verified Blender assets from `C:\Users\User\Desktop\Blender Assets\`; import through `scripts/assets/import-part-assets.py` or `scripts/assets/import-board-assets.py`. Commit only importer-produced renders and `part.json`, never `.blend`, raw PNG, or reference files; `--check` is read-only and unchanged encoded bytes are not rewritten.
- Release promises belong in `docs/release/beta-support-matrix.md`; history belongs in `CHANGELOG.md` or Git. Current code, `src/themes/tokens.css`, `NODE_LIBRARY`, `docs/index.md` links, and root `todo.md` are authoritative.

<!-- END MANUAL -->
