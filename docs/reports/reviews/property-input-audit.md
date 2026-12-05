# Property input audit

Historical snapshot of the audit behind property inputs (the step 1 audit of [direct controls and output status](../../design/touch-controls.md#property-inputs)). It classified every input on the 174 nodes of that date as **main** (always visible) or **optional** (hideable, exposable on demand), plus action inputs.

This is not a live catalogue. The current declarations in [`NODE_LIBRARY`](../../../src/state/nodeLibrary.ts) own the inventory, and the generated [node cards](../../reference/node-cards.md) are the maintained reference. `src/state/__tests__/propertyInputs.test.ts` asserts that every `propertyInputs` declaration has a matching `defaultProperties` key and a declared input port. `src/state/__tests__/propertyInputFallbacks.test.ts` asserts that each exposed field holds the literal both the evaluator and the generator fall back to, so a declaration is inert until someone moves the slider. Live versus bake-time player, show and group fields are locked in `src/state/player/runtimeControlScope.ts`.

## Classification rules

| Class | Meaning | Examples |
| --- | --- | --- |
| Main | Carries the substance the node operates on | `frame`, `base`, `display`, `audio`, `field`, `color`, `palette`, `patternset`, `transitionset`, `music`, `image`, `dmx`, `datetime`, `playercontrols`, `controls` |
| Optional | A tuning parameter | `speed`, `scale`, `count`, `fade`, `amount`, `decay`, `rate`, `intensity`, position and size fields, audio bands (`bass`, `mids`, `treble`, `kick`, `snare`, `hihat`, `vocals`, `energy`), `enabled`, `run`, `reset`, `trigger`, `gate`, `sel` |
| Action | A momentary trigger or toggle | `ledToggle`, `brightnessUp`, `brightnessDown` |
| Rebuild-only | Pin assignments, hardware models, memory allocation, chipset and colour order | Never exposable as sockets: these are properties, not inputs |

## Decisions

| Area | Decision | Reason |
| --- | --- | --- |
| Math, signal, colour, field and audio nodes | Every number and switch port is declared and listed in `defaultExposedInputs`, so it stays drawn | An undeclared port drew a second, dead property row (D-08.6). Their inputs are the node's substance. |
| Nodes with only optional inputs (`Sin`, `Abs`, `Smooth`, `MapRange`, `Clamp`, `Switch`, `Counter`, and similar) | All inputs stay visible | Hiding any would make the node blank. |
| Pattern, composite and show nodes with mixed inputs | Optional tuning parameters get `propertyInputs`; frame, base, colour and palette ports stay main | These nodes benefit from the main/optional split. |
| `InfoDisplay`, `TransportDisplay`, `SegmentDisplay` | `enabled` stays default-visible | A panel's on/off state is worth seeing. |
| `MasterSpeed` | `speed` stays visible | It has only `speed` and `controls`; both are its substance. |

## Still not exposable as property inputs

These read no property on either side, so exposing one is a code change on both the evaluator and the generator, not a declaration.

- **Boolean and trigger inputs** (`beat`, `silence`, `trigger`, `tap`, `sync`, `reset`). A held checkbox is the wrong affordance for a pulse. If they become controllable they want a momentary action input.
- **ClockDisplay's external time fields** (`secondsOfDay`, `valid`, `day`, `month`), for the same reason.
- **Text and Boids colour.** The fallback is three separate `r`/`g`/`b` properties, so there is no single key for a `propertyInputs` mapping to name.
- **`FrameSwitch.sel` and `PatternMaster.beat`.** Neither has a saved manual fallback property.

## Nodes with no inputs

Audio, Storage, MicInput, LineInput, MusicLibrary, Interval, TimeNode, Random, TextValue, BeatSin, PaletteSelector, ButtonInput, TouchInput, MotionInput, LightInput, PotInput, EncoderInput, DMXInput, MidiInput, SDCard, Amplifier, Comment, Board, ControlMap, TransitionSet, FormulaField and RTCInput have outputs only or are pure configuration nodes.
