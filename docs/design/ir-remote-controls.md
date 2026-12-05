# IR remote controls for graph properties

Status: **implemented, experimental.** Software and compile are complete; the bench row is open
(see [bench backlog](../plans/bench-backlog.md)). Compile evidence is in the
[IR compile checks](../reports/compile/boards-and-links.md#ir-remote-firmware-compile-checks); hardware evidence is a partial
KS0026/ESP32-S3 pass. The feature stays experimental
([beta matrix](../release/beta-support-matrix.md#experimental-until-validated)) until a generated
sketch has compiled on every claimed board family and the receiver, repeat handling and LED timing
have run on hardware. User guidance is in the
[Hardware workbench](../user/hardware-workbench.md#add-an-ir-remote-receiver).

## Goal

A common handheld IR remote changes runtime graph properties and invokes existing actions without a
second, hidden control system. The graph stays the explanation of the behaviour:

```text
IR Receiver: Brightness + ----> Step Value: Increase
IR Receiver: Brightness - ----> Step Value: Decrease
Step Value: Value ------------> Juggle: Speed

IR Receiver: Power -----------> Trigger (Toggle) ---> LED output: Enabled
IR Receiver: Next ------------> Player Controls: Next --> Music Player: Controls
```

An IR key is an event, while a graph property expects a sustained value. A reusable stateful adapter
(`StepValue`) bridges them; the IR node never mutates another node's saved properties.

## Scope

- One demodulating three-pin IR receiver module on one exclusive digital-input GPIO. Not a bare
  photodiode, transmitter or IR blaster.
- One `IRRemoteInput` per root graph. The library's receiver API is global; multiple receivers need
  a tested multi-instance design first.
- Learned, named buttons with stable entry ids. Each entry produces a boolean event output and
  stores a canonical protocol, address and command tuple plus its repeat policy.
- Recognised protocols only, those the pinned
  [Arduino-IRremote](https://github.com/Arduino-IRremote/Arduino-IRremote) supports. Never persist
  the library's numeric protocol enum or an unstable raw capture as a button identity.
- A general `StepValue` node (in `src/nodes/math/`) that converts Increase, Decrease and Reset events
  into a bounded number. It also serves physical buttons and touch controls.
- `Trigger` stays the way to debounce, pulse or toggle a boolean destination. Player Controls and
  action ports stay the path for playback, pattern and LED-output commands.
- Normal sketches, slideshow shows and SD/performance-player sketches are all covered. A graph deploy
  validation accepts may not silently lose IR controls in one generator.

Non-goals: transmitters, macros, chords, raw waveform replay, phone remotes and persisted runtime
values. `StepValue` starts from its authored initial value after reset.

## Saved model

`IRRemoteInput` is a hardware-managed, root-owned signal node:

```ts
interface IRRemoteButton {
  id: string              // stable port identity; never derived from label/code
  label: string
  protocol: string        // allow-listed canonical name, not a library enum
  address: number
  command: number
  repeat: 'once' | 'held'
}
interface IRRemoteProperties { pin: number; partId: string; buttons: IRRemoteButton[] }
```

The output handle derives from the entry id, as `ButtonBank` does. A trailing **Learn button...**
creates a pending entry, not a persisted fake port. Renaming keeps every wire. Removing a mapped
button names the affected wires, is undoable, and never retargets them. Load normalisation bounds the
button count, strings and integer widths, deduplicates ids, and unions stored mappings with handles
edges already target.

`StepValue` has boolean `increase`, `decrease` and `reset` inputs, a float `value` output, and
authored `initial`, `minimum`, `maximum`, `step` and `wrap`. Increase and decrease react to rising
event pulses, clamp by default or wrap, and reset to the sanitised initial value. Values round to six
decimals after each step so browser and generated `float` state do not drift. Reset wins a
simultaneous pass; simultaneous Increase and Decrease cancel. State is keyed through the graph or
group instance, so two pattern instances do not share a value, and is volatile.

## Event and repeat semantics

The decoder snapshots at most one completed frame per control pass and clears all outputs before
publishing it. A matched initial frame emits a one-pass `true` pulse. A repeat frame emits another
only when that button's policy is `held` (a held Volume Up repeats while Power toggles once).
Matching uses canonical protocol, address and command. A repeat inherits the last non-repeat identity
only inside a short bounded hold window; unknown, overflowed or stale repeats produce no event.
Duplicate identities block deploy.

One pure decode, match and repeat reducer drives the browser simulation tests and generated-firmware
golden cases. The browser cannot receive IR, so the node body offers press and hold controls backed
by the transient hardware-input store (not persisted or undoable). A browser-held key emits repeat
pulses at a 100 ms cadence with false passes between them, which is what lets `StepValue`'s
rising-edge contract see every repeat as it does between physical frames.

## Learning workflow

Learning is an explicit hardware operation, modelled on touch calibration:

1. The user chooses **Learn button...** and enters a label.
2. The app uploads a receiver-only diagnostic sketch with `cache: false`, so **Upload last sketch**
   can never flash the learner in place of the project.
3. The serial connection carries a versioned line such as
   `FLS_IR protocol=NEC address=0x00 command=0x45 repeat=0`.
4. A bounded parser accepts one recognised non-repeat frame and asks the user to confirm.
5. Confirmation adds the mapping and its output in one undo step; cancel changes nothing. The port is
   always released.

The upload and serial read are gated on workspace trust. Manual entry of protocol, address and
command stays available, with the same normalisation and duplicate checks.

## Firmware and dependency

Arduino-IRremote is pinned (`_IRREMOTE_VERSION = "4.7.1"` in `backend/toolchain.py`) rather than
compiled against whatever is installed. The generator emits only the allow-listed decoder macros the
mappings need, before `#include <IRremote.hpp>`, then uses `FLS_IR_RECEIVER.decode()`, the decoded
fields and the repeat flag. One module holds the include, setup and polling for the normal generator
and the two template generators.

The dependency participates in both engines: arduino-cli readiness and exported-sketch notes;
fbuild's lazy vendoring (`_ensure_fbuild_irremote_lib`); cache invalidation when the pin changes; and
compile fixtures proving sketches without a receiver gain no library or flash/RAM cost.

IR polling is an input phase. It completes before graph resolution and destination application,
beside the control snapshot, and sits in the shared control-phase assertion.

## Hardware registration

The receiver touches the same ownership and pin surfaces as button, pot and encoder inputs:
`NODE_LIBRARY`, hardware ownership and library hiding; GPIO metadata with a `digitalInput` no-pull-up
requirement; exclusive pin topology and retargeting; `collectPinUses`, Build Diagram and the hardware
manifest; the Hardware shelf fixture and verified catalogue part; and node body, descriptions, Help
example, README inventory and node cards. One verified receiver module backs the first support row;
electrically identical modules do not earn separate UI choices.

## Validation

Graph Health and the deploy gate share one issue walk (`findDeployBlockingErrors` and
`buildGraphDiagnostics`). It reports:

- more than one IR receiver in the root graph;
- a receiver pin that is unavailable, reserved, output-only or colliding;
- no learned buttons, malformed or unsupported protocol values, or duplicate mappings;
- a wired output whose mapping is missing after normalisation;
- a board or toolchain the pinned library does not support. Support follows Arduino-IRremote 4.7.1's
  architecture list, narrowed to the cores Studio offers: `mbed`, `mbed_nano`, `mbed_rp2040`,
  `riscv`, `nRF5` and `STM32F1` are refused. ESP32-S3 replaces the library's unsupported timer
  receiver with Studio's native RMT capture adapter and keeps its decoders (Arduino-ESP32 3.x or
  newer);
- a `StepValue` with non-finite values, zero or negative step, inverted bounds or an initial value
  outside them.

Pin collisions and range mismatches use the shared diagnostics. `StepValue.value` carries its
min/max domain into the connection hint; the destination still clamps and rounds, and Map Range is
the repair when domains differ. No IR code writes into `properties` at runtime.

## Acceptance evidence

`src/state/peripherals/__tests__/irRemoteWorkflow.test.ts` holds the end-to-end workflow as one graph:
learn Power and Brightness Up and Down; wire Power through Trigger (Toggle) to LED-output Enabled;
wire Up and Down through `StepValue` to a pattern Speed property; save, reload and undo and redo with
port identities unchanged; confirm preview and firmware agree on steps, bounds, wrapping and repeats
in normal, show and player builds. The SD/player variant routes LED Toggle and Brightness through
Player Controls into Music Player, because that generator rejects runtime controls wired straight to
the LED output.

Hardware completion needs a matrix and bench record with the exact receiver, remote, board, FQBN,
GPIO, library version and toolchain. Exercise short presses, long holds, alternating keys, unknown
keys and rapid presses while the LED output calls `show()`, and at least one long clockless LED run:
interrupt blocking can lose IR frames even when a minimal receiver sketch works. Record the measured
limit or a validation warning instead of promoting an unreliable combination.
