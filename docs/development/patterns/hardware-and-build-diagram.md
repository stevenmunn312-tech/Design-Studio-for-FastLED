# Hardware and the Build Diagram

Pins, buses and boards, the peripheral parts and how each is chosen, and how the
Build Diagram draws them.

Moved out of the always-loaded `CLAUDE.md` so a session reads it only when
working in this area; record new patterns for this area here, not there. History
of the entries before the move: `git log -p -- CLAUDE.md`.

## Pins and boards

- A pin property holds a board GPIO number, or the reserved
  `{ part: <nodeId>, pin: <number> }` for a pin on another part (a GPIO expander);
  an I2C node may carry `i2cBus`, absent for the board's bus or
  `{ part, channel }` for a multiplexer channel. The shapes and guards live in
  `src/build/parts/partReferences.ts`; v1.0.0 resolves neither, so a later release
  adds expanders and muxes without a save migration
  ([plan](../../plans/downloadable-parts.md#pins-and-buses-on-other-parts)).
  `collectPinUses` skips an object pin and an off-board bus (never claiming the
  default SDA/SCL pair for one), `sanitizePin` reads one as unset, the pin
  editors show it read-only, and the node is blocked like an unknown part
  (`validation-and-deploy.md`). Extend `partReferences.ts` when the resolver
  arrives; do not read `props.xPin` with `Number()` where a reference can sit.

- `BoardPinPicker` disables occupied GPIO options and names their hardware
  with "Pin used by …". `pinAssignmentBlockers` reads `collectPinUses` and
  `findPinCollisions` within the edited part's board partition; do not scan raw
  properties or treat every duplicate number as a conflict. Matching I2C/SPI
  lines and parallel LED outputs may share, but I2S remains exclusive. Test
  proposed LED pins with `outputMirrorLeaders`, and never exempt unrelated
  hardware on a mirror's pin. Nested Button rows pass their collector key
  (`buttons.<id>.pin`) separately from their GPIO capability key (`pin`).
  On a board change a Button's rows are placed after every part with a pin
  plan (`retargetButtonBankPins` runs last in `retargetHardwarePins`), so a
  row cannot take a pin the new board fixes for a card or an I2S trio; until
  then only the pins a row remembers for that board (`userPinsByBoard`) are
  claimed. A single button is a one-row Button, so this order is what every
  button gets.
  Existing conflicting selections stay visible, and the custom GPIO entry
  keeps its warning as the advanced wiring escape hatch.

- A mirrored LED output shares its leader's data pin on purpose, and a
  mirrored clocked chipset (`SPI_CHIPSETS`) shares the clock pin the same
  way: `deliberatelySharedPinUses` exempts the mirror's `clockPin` only when
  it equals the leader's, so a mirror naming a different clock pin keeps a
  real claim. Exempting the data pin alone refused every mirrored APA102 pair.

- `collectPinUses` states the I2C pair's electrical requirement itself
  (`I2C_LINE_REQUIREMENT`, digital output), because
  `gpioRequirementForProperty` answers null for a bus pair and
  `findBoardPinCompatibility` skips a use with no requirement — a DS3231 on
  the classic ESP32's input-only GPIO34/35 once passed. A part left on the
  board's audited default pair (`boardDefault`) is exempt from the chip table
  there, since `boardI2cDefaults.ts` outranks it; the NRF52840 chip table
  lists QSPI port numbers (P0.17–P0.23) as Arduino pins, so the Feather
  nRF52840's SDA/SCL (pins 22/23) read as flash lines until that table is
  corrected. Pin fields are read through `configuredPin`: `Number('')` is 0,
  so a cleared SDA, SCL or card pin field claimed GPIO 0 instead of falling
  back to the board's default pad.

- The card's internal-DAC claim on GPIO25/26 follows `boardHasInternalDac`
  (the classic ESP32 by FQBN, or by the Board profile's first compatible FQBN
  when the caller passed none), the rule `audioOutputMode` builds the player
  with. Claiming them on every board held a Pico W's GPIO26 against a pot for
  a DAC that board does not have.

- A shelf card's tab comes from its part's categories (`shelfTabFor` in
  `shelfGrouping.ts`): the tab above the first of them that lies under a tab,
  else the tab its node type is listed in. The shelf files an online part by
  the same rule before download (`shelfTabForCategories`), so a part never
  changes tab on arrival. Every top category of the tree needs a tab; a tree
  tab is kept while empty, since online parts may fill it. `shelfTabs.test.ts`
  holds both. A plain strip (`pwmLedLoad`) is not a node: its card adds the
  first Power Switch board that carries it, with the strip on it.
- Hardware shelf availability and creation both use `assignHardwarePartPins`.
  It reads the configured transport through `collectPinUses`: I2C inputs and
  fixtures share the selected board's SDA/SCL pair, while exclusive signals
  use `assignPartPins`. An occupied I2C bus is not a full board. A non-I2C
  claim on either bus pin blocks addition and names the hardware to move.
  Never allocate an I2C OLED's two pins as independent free GPIOs.

- A board drawn on the Build Diagram as its render, with wires on its pads,
  needs an authored profile in `boardProfiles.ts` and a measured entry in
  `CONTROLLER_SPECS` (`controllerGeometry.ts`); an imported profile alone gets
  the generic schematic. Take the rail X, first and last pad Y and USB mouth
  from the package's `measuredPixelGeometry`, the scale from the camera's
  orthographic span, and check each pad centre against its see-through hole
  in the render before trusting them. `controllerGeometry.test.ts` holds pad
  counts, power anchors and aspect to the shipped render. Check the
  manifest's mouth row against the render's alpha: the full rebuild moved
  USB-C receptacles without updating every manifest.
- A controller whose connections are scattered terminals, not two straight
  headers, uses `anchorPoints` in `controllerGeometry.ts`. Measure each anchor
  from the Blender scene and map its own left/right wire-routing side. Do not
  force screw terminals into the legacy equal-pitch rail interpolation; the
  Dig-Uno and Dig-Quad are the reference profiles. Large controller assemblies
  set `establishesScale: false`; fit only that render into the fixed slot so a
  100 mm power board does not shrink every compact development board.
  Straight rails with uneven gaps, like the Uno's shield headers, use
  `railAnchorPoints` with the package's per-pad Y list; the Uno also sets
  `establishesScale: false`.
- Check the render's header layout against the maker's pinout before giving it
  a `CONTROLLER_SPECS` entry. The Mega 2560 and Feather ESP32-S3 models drew
  headers the real boards do not have until they were rebuilt, as did the
  Feather ESP32 V2 and Feather HUZZAH (13 + 15 pads for Adafruit's 12 + 16)
  and the ESP32-C6 and ESP32-H2 Super Minis (1.27 mm rails with the interior
  pads folded onto them); check a clone's pitch and pad count against a
  component-side photo. Interior pads are their own anchors (`inner-N` on the
  Super Minis). In a Blender generator, name nothing after a USB receptacle
  that is not part of it: the board rebuild groups every object whose name
  starts with the receptacle's prefix, and a "USB-UART bridge" chip stretched
  that group over the DevKitM-1 boards' lower left header and hid its labels
  as if they lay under the USB-C. Derive `imageWidthMm` as 800 / (pad pitch in source
  px / pitch in mm); it matches the shipped entries, the S3 DevKitC-1's
  PCB-width figure to within 0.3 %. A board with more than two columns (the
  LOLIN S2 Mini) names its extra columns through `railAnchorPoints`' prefix
  argument. Sample the render's alpha at each pad centre: it must sit in a
  see-through hole, and the hole's area-equivalent radius is `holeRadiusPx`.
- A picture whose pads are in place but whose printed labels are wrong stays
  on the generic schematic: a wire drawn to a pad the picture labels
  differently misleads more than a schematic does. A picture whose labels are
  right but whose header sits slightly off keeps its render, with a caveat.
  No board is in either state since the 2026-11-30 rebuilds (the Micro, Pro
  Micro and Uno-shaped boards were the last); the render gates name any board
  that falls back into the first.
- Check a clone board's rail order against a photo of the component side.
  Pinout images are often of the underside with USB at the top, and copying
  one without turning it over reverses both rails; the ESP32-C3 Super Mini
  shipped that way until 2026-10-08. Supply pads sit beside the USB connector
  on every board in the catalogue, which makes the mistake easy to spot. Read
  a mechanical drawing's dimensions against what they point at, too: the D1
  Mini's 20.4 mm is its mounting holes, and its rails are 22.86 mm apart.
- Number a board's pins the way its own core does, and give each core its own
  `boardGpio.ts` table. The nRF52840 DK core uses port numbers (P1.01 is 33)
  while the Feather and XIAO cores use D numbers (the Feather's SDA is 22), so
  one shared table marked the Feather's I2C pins as QSPI flash. `analogLabels`
  names pins in list order, so list analog pins in A-number order: the Teensy
  3.2 and 3.6 tables once called pin 31 A10. The Blue Pill and Black Pill
  generated maps were copied turned round and from underneath; on the
  component side with USB at the bottom, PB12 is beside the USB on the right.
- A part that only feeds a library node is a provider, not a signal node: the
  Microphone and Line In for **Audio**, the DS3231 (`RtcModule`) for the
  **Clock** (`RTCInput`) set to DS3231, the MAX485 (`DmxTransceiver`) for a
  **DMX / Art-Net** node set to DMX512, and the MIDI FeatherWing
  (`MidiInterface`) for every **MIDI** node set to DIN. The last three are
  hardware-only, with no ports. The library node carries the source choice and
  the outputs; the part carries only its identity and pins, is hidden on the
  canvas, and is found by scanning the board's partition (`rtcModuleIn`,
  `dmxTransceiverIn`, `midiInterfaceIn`). Adding the part brings its library
  node when the graph has none (`ensureRootAudioNode`, `ensureRootReaderNode`);
  an SD card reader, a fixture rather than a provider, brings an Audio node
  set to the decoder by the same rule,
  and a choice whose part is missing is a validation finding whose repair adds
  it (`add-rtc-module`, `add-bench-part` through `addProviderPartToBoard`, also
  a button on the reading node), never a second set of outputs on the part. With
  the part on exactly one board, `boardPartition` anchors its readers there.
- Ethernet built into a board is a profile fact (`onboardEthernet`), never an
  `EthernetModule`. Ask `wiredNetworkIn`, not `ethernetModuleIn`, whether a
  cable carries the network: the board's port wins, and a module beside it is
  idle. A board with no USB sets `hasUsb: false` and omits `usbPoint`; the
  power plan, sheet and connection export then name its power-in pin.
- Adafruit Sparkle Motion (`adafruit-sparkle-motion`, PID 6100) and Sparkle
  Motion Mini (`adafruit-sparkle-motion-mini`, PID 6160) are ESP32-MINI-1
  boards on `esp32:esp32:esp32`. The full board's STEMMA QT bus is SDA GPIO14
  and SCL GPIO13, because GPIO21 and GPIO22 are its level-shifted LED outputs;
  the Mini's bus is SDA GPIO19 and SCL GPIO22. SIG pads are 74LVC2G34 outputs
  at 5 V. The full board's GPIO9 and GPIO10 are Serial1 pads: the generic
  ESP32 table calls GPIO6-11 flash pins, which is true of a WROOM module, so
  `boardPinTable` keeps a pin the profile exposes and does not reserve.
  Neither board has a Blender render, so the Build Diagram stays on the
  generic schematic. The onboard ICS-43434, and the full board's IR receiver,
  are soldered down and reserved.

- A DFPlayer Mini is one UART-controlled player, not a second music-sync
  decoder. `DFPlayerOutput` owns controller RX, controller TX and an
  active-low BUSY input. Preview Playing follows the requested Play level;
  firmware replaces it with the BUSY pin. Commands go out one at a time,
  100 ms apart, after a 1 s card start. Classic ESP32 and S3 open UART2 so
  a presence sensor can keep UART1; S2, C3, C6 and H2 have only UART1, and
  the UART allocator refuses a presence sensor there. That port comes from
  `targetFamilyFromFqbn`, not a search for
  `esp32s2` in the FQBN: `lolin_s2_mini` is an S2 and shares UART1 with a
  presence sensor. Speaker mode uses SPK1/SPK2. Line Out is the wiring choice that
  lets DAC_L/DAC_R feed a power amplifier. The normal sketch is the only
  generator that emits it.
- **A UART is allocated, never picked.** `src/build/pins/uartAssignment.ts`
  is the one answer to which hardware UART each serial reader opens, read by
  validation (`uartValidationIssues`), the Build Diagram's `uart` fact and the
  firmware. The radar (`PRESENCE_UART_PORT`) and the DFPlayer
  (`dfPlayerUartPort`) open the port their firmware fixes and are placed
  first; the DMX transceiver and then the MIDI interface take the lowest
  UART still free, and only while a node reads them. UART0 is the console and
  is never handed out. A UART is a peripheral, not a GPIO, so it stays out of
  `collectPinUses`. A fixed port another fixed reader holds, or no UART left,
  is a conflict naming the holders. The generator is not told which ESP32 it
  builds for, so `firmwareUartPorts` allocates for the classic/S3 branch and
  the one-UART branch and `uartPortDeclarationCpp` picks between them with
  `CONFIG_IDF_TARGET_*`, as the DFPlayer driver does; validation, run against
  the selected FQBN, refuses the branch that has no port.
- A relay module's load kind, off-state leakage and isolation live on the
  catalogue `relay` block and are shown as Build Diagram facts and as Load,
  Leakage and Isolation rows in the part inspector. They are not a graph-health
  error: the switched load is not a node. Mechanical Songle-class modules are
  `ac-dc` dry contacts with no leakage. The Seeed Grove 2-channel board
  (`seeed-grove-2ch-ssr`) is two Omron G3MC-202P phototriacs: AC only, 1.5 mA
  leakage at 200 VAC, 2,500 VAC input-to-output, active-high, zero-cross.
  Firmware takes the idle level from `relay.trigger`: HIGH before `pinMode` for
  active-low, LOW before `pinMode` for active-high. Signal pads use
  `channelInputLabels` (CTR1, CTR2), not the left-to-right header order and not
  IN1/IN2. Channel pins the module does not have are hidden by
  `relayChannelPropertyEnabled`.
- **Mains supply banks (experimental):** a `PowerSupply`'s `switchedBy` names
  the switch on its mains feed as a channel reference (`<nodeId>#<n>` for a
  `RelayOutput` channel, a `Contactor`'s bare id; `channelRef` and
  `parseChannelRef` in `state/peripherals/contactor.ts`). A `Contactor` is
  hardware-only with no firmware; its `coilDriver` names a relay or Power
  Switch channel the same way. Every rule is `build/power/mainsBanks.ts`
  (`planMainsBanks`): Graph Health, the plan, the sheet and the exports read
  it, so add a rule there, never in one view. Its figures come only from the
  catalogue: `powerSupply.acInput`, `mainsSwitch` (on an SSR relay part or a
  contactor) and `contactor`; a missing figure is `null`, shown as unknown and
  warned, never treated as a pass. The manifest carries the plan as
  `manifest.mains` and copies each switch's caption and statement into its
  item facts. The sheet labels a switch's mains terminals
  (`mainsTerminalPoints`, from `mainsSwitch.terminalPositions`) and draws no
  conductor from them; a contactor's A1 and A2 get short labelled leads and no
  controller ground (`peripheralHasGround`). Every mains row or caption
  carries `MAINS_WIRING_STATEMENT`. A relay module's `mainsVac`, `breakerA`
  and `breakerCurve` are shown only once a supply names one of its channels.
  A panel SSR's control ground prints `A2-`, which is in the ground pad names
  and is the relay item's `groundTerminal` fact for the connection list. See
  [power conversion](../../plans/power-conversion-and-protection.md#ac-side-switched-supply-banks-experimental-2026-11-30).
- A four-wire PWM fan is one bidirectional graph device, not separate output
  and sensor fixtures. `CoolingFanOutput` owns an active-high PWM GPIO and an
  open-collector tachometer GPIO with pull-up. Its exact part metadata carries
  PWM frequency and pulses per revolution so preview, firmware, manifest and
  Build Diagram do not restate those values. Generated ESP32 firmware latches
  PWM low before output mode, counts falling tach edges in an ISR and publishes
  RPM from a timed pulse window. Keep board gating beside both deploy validation
  and Graph Health, and keep the browser RPM explicitly an estimate.

- Pin collision checking is bus-aware, not a flat duplicate-claim check:
  `src/build/pins/busTopology.ts` declares each pin's kind and role and derives the
  bus *instance* from the pins themselves, and both `validateGraph.ts` and the
  Graph Health drawer call its one `findPinCollisions`.
- A bus kind states how the firmware drives the lines, not what the part's
  datasheet calls them. The SPI OLEDs and the MAX7219 are `softspi`: their
  drivers toggle clock and data with `digitalWrite`. Two of them may share a
  pair, but a `softspi` line on a pin the board's SPI host drives (`spi`: a
  colour panel, SD card or shared-host Ethernet module) is the `bit-banged`
  collision. Once the host starts it owns those pins: ESP32 core 3 refuses
  `digitalWrite` on them with only a debug-level log, and the part stays
  dark. Give a part the `spi` kind only when its driver goes through
  `_spiBusBegin` and `SPI` transactions.
- A role that depends on the board is resolved in `collectPinUses` from the
  selected FQBN (the wired-Ethernet module's bus lines are shareable SPI lines
  only on a one-host chip), so any collision check has to pass the FQBN
  through. One that omits it judges the board as unchosen, and on a C3 that
  once refused the very bus sharing Ethernet validation required.
- `assignPartPins`' refusal (`noPinReason` in `src/build/parts/partPinAssignment.ts`)
  speaks in the board's own words only when the profile states a pad allowlist
  (`pinSafety.safeGeneralPurpose`): it names which spare pins are held and by
  what (`holderList`, skipping stand-in `__claimed-` nodes), or how many are
  left against how many the part still needs; a profile-less board keeps the
  general "No free GPIO" wording, since a chip-table pool is no claim about the
  board's pads. `findExactBoardPinIssues` reads the same allowlist through
  `boardSparePins`, so a part stranded on a reserved pin after a board change is
  told the board is full and to free a pad. See
  [hardware nodes](../../architecture/hardware-model.md).
- Hardware soldered to the controller board is stated once, in
  `src/build/boards/integratedBoardHardware.ts`, and read twice:
  `graphStore.selectBoardProfile` (the one action board choice goes through —
  the Hardware tab's `BoardNodeBody` owns both the select and the side-by-side
  `BoardPinoutPicker`, Build Diagram only reports the board) materializes a
  CYD's fitted panel and Touch node when that profile is chosen — idempotent,
  scoped to the board being changed (on Board 2 both nodes carry its
  `boardId`, and only Board 2's own panels are adopted), and adopting a panel
  already wired to the same fixed pinout, or failing that a touch screen
  already on that board (a shield cannot stay wired beside the board's own
  glass), rather than duplicating it — and `pinRetarget`'s `ownedNow` answers with those pins ahead
  of every other rule, so they are claimed (everything else routes around them)
  and never moved (there is nowhere to move them to). A line the board ties
  off-GPIO, like that panel's reset on `EN`, is `NO_PIN` (255) — the value the
  firmware already guards on — and `pinPropertyIsUnwired` in `nodeLibrary.ts`
  names the only properties allowed to carry it, exactly the ones a sketch
  guards; `collectPinUses` exempts it there, since every pin claim derives from
  that one walk and a tied reset otherwise reads as a part on GPIO 255 and
  refuses the build. An OLED's reset is driven unconditionally and has no
  exemption. That module is now read a third time, by
  `src/build/boards/boardPinSafetyOverrides.ts`, which supplies `pinSafety` for a board
  whose asset package carries no `pinSafetySummary` (only the CYD) the way
  `boardI2cDefaults.ts` supplies a bus the manifests cannot see, and wins over
  imported data for the same reason a hand-authored profile does: the *reserved*
  half is derived from the fitted wiring rather than restated, and `NO_PIN`
  reserves nothing. Two consequences a first attempt got wrong.
  `safeGeneralPurpose` is the allowlist `assignPartPins` draws from, so stating
  it is what stops the chip-level fallback offering GPIO1 — and on this board it
  leaves a two-pin pool, small enough that an ordinary graph exhausts it and the
  unplaced part keeps the pin it arrived on. And a pin reserved *for* fitted
  hardware must not be denied *to* it: `findExactBoardPinIssues` turns reserved
  into a build blocker, so it asks `integratedPinsFor` — `ownedNow`'s own
  question — or every CYD graph reports eleven errors about wiring nobody can
  change. `UNLISTED_SAFETY_IDS` (via `lacksPinAdvice`) counts a profile with *no*
  `pinSafety` as a gap as well as one with an empty allowlist; asking only the
  second let the sole board with no data read as complete. See
  [hardware nodes](../../architecture/hardware-model.md#boards-with-hardware-already-on-them).
- `Board` is a hardware-only node type and is `hidden` on the graph canvas, so
  the grouped property controls `PROPERTY_GROUPS` declares for it (its "Bench"
  group included) never render anywhere — that generic renderer only draws for
  visible canvas nodes. `src/components/Canvas/bodies/BoardNodeBody.tsx`, rendered from
  the Hardware tab, stands in for the hidden node but does not read
  `PROPERTY_GROUPS`; a Board property needing a UI control must be added there
  by hand. `reportTelemetry`'s checkbox has been added, reverted and restored,
  and the reason it is back is the whole of its scope: it was removed once touch
  calibration got its own generated instrument sketch
  (`src/codegen/sketches/touchCalibrationSketch.ts`) and stopped needing telemetry, which
  left no *user* needing the word — but HW-11's display-budget bench reads this
  switch and nothing else, and an instrument that cannot be switched on is not
  an instrument. So it is a bench control, not a feature: off by default,
  ESP-only, and the note under it says to leave it off for a finished build and
  that calibration does not need it. `DeviceTelemetryCard` is mounted beside the
  Output console rather than in the deploy `controls`, and travels with the
  console into the docked branch too — that branch renders the console alone, so
  a card attached to the workbench body would be absent from the Upload tab,
  which is the one place anyone looks for it (`MatrixOutputDeployPopup.test.tsx`
  holds this). The invariant this bullet exists to record still holds: adding a
  property to `PROPERTY_GROUPS` alone does nothing for `Board`, since
  `BoardNodeBody.tsx` doesn't read that registry — any future control for a
  Board property needs to be hand-added there, gated on the same predicate the
  generator gates emission on (`boardSupportsTelemetry` for this one), and read
  straight off the node rather than through `controllerSettings` (durable
  controller *policy*) for a per-session instrument like this.

- **Read the selected board through the resolver, never by `profileId`.**
  `profileId` may be `custom`, which no catalogue lookup knows.
  `selectedPhysicalBoardProfile` (or `resolveBoardSelection` for a bare Board
  property bag) returns the stock profile or the project's custom board; ask
  `boardProfileById` only for the stock catalogue. Default buses follow the
  same rule: `profileI2cDefault(profile)`, not `boardI2cDefault(profile.id)`,
  and a chip-level default (SD, I2S) is adopted on a custom board only when
  `boardOffersPins` says the header carries it. A custom pool is always
  explicit (`boardHasExplicitPinPool`): an empty one is no pins, not the chip
  table. The resolver caches by the saved definition object, so a store
  selector gets the same profile back until the Board properties change; keep
  that when touching it, or selectors re-render forever. See
  [Board architecture](../../architecture/board-capabilities.md#project-custom-boards).
- **A dialog opened from the workbench board menu must not be portalled.**
  `HardwarePane` closes the board menu on any `pointerdown` outside the menu's
  own DOM, so a portalled `CustomBoardEditor` lost its first click and
  unmounted with the menu. It renders in place with a fixed backdrop, as
  `BoardPinoutPicker` does. The board pinout (`BoardPinoutPopup`) is the one
  App-level exception: its overlay sits at z-index 1050, above the floating
  menus (1000), and `HardwarePane` ignores outside clicks while
  `pinoutProfileId` is set, so the menu stays open beneath it; Escape needs no
  such check, since the pinout opened later and so is the higher Escape layer.
  `AppDialogHost` sits at 1200, above both, matching its place as the last
  layer opened.

## Peripherals

- A Stereo VU Meter's four GPIO properties are not four wires. The clock pins
  (`leftClockPin`, `rightClockPin`) exist on every fixture but are read only
  on a clocked chipset, so every reader of its pins goes through
  `stereoVuPinKeys(properties)` in `nodeLibrary.ts`: the manifest's pin uses,
  the bench pad row (`useBenchParts`), retargeting's `keysFor`, and the
  property-panel visibility rule. Reading `GPIO_PIN_PROPERTIES` or the
  catalogue's `pinFields` directly reserves and draws two clock lines a
  WS2812B fixture never drives — the same trap the OLED Display's transport
  pins avoid with `oledTransportForProps`. The fixture's rails are independent
  lengths (`stereoVuRailCounts`), the Build Diagram item for each rail carries
  its data pin first and its clock pin second (the physical sheet draws an
  output's first pin as its data run), and the fixture is no longer a
  singleton anywhere: not in the catalogue, not in `SINGLETON_NODE_TYPES`.
  Design: [stereo-vu-expansion](../../design/stereo-vu-expansion.md).
- Audio output chains follow the resolved physical source. The Hardware view
  places the power amplifier below its DAC or line-output player, then draws
  separate L/R speaker renders below the amplifier. These speakers are layout
  endpoints, not saved graph nodes; their render and footprint come from the
  imported `speaker-4ohm-3w-40mm` asset. The Build Diagram uses `fedByNodeId` from
  the manifest to reserve a shared column for the source and amplifier; labels
  are not identifiers. Analog wires resolve the catalogued output/input pads,
  preferring AGND/AUX-GND over a module's digital or supply ground. Reserve
  their routing lanes in the source row before placing the amplifier.
- Every catalogued render drawn as a peripheral needs manifest `pads`
  (render pixels, in `pinLabelsLeftToRight` order, written in its overlay) measured from that render's own holes; `padGeometry.test.ts` refuses
  one without. The fallback describes only the bundled button, potentiometer
  and encoder artwork (`BUNDLED_RENDER_PX`), so a part without a table drew
  its wires wherever that artwork's header fell. Re-measure when a render is
  replaced: the bundled renders once changed to 1024 x 1024 and left every
  pad below its hole. A leg hidden under a bare part's body
  (`REAR_ROW_PARTS`, the SR1230's switch legs) is wired around the picture by
  `peripheralRearRoute`, signal and ground alike.
- The physical SVG frame includes the left controller corridors, which can
  extend beyond x=0 on dense builds. Keep its viewBox, background, workspace
  width and fit bounds in sync through `physicalDiagramFrame`. Preserve the
  print sheet's CSS sizing so the wider viewBox still fits a printed page.

- Battery protection wiring distinguishes cell terminals from protected output
  terminals. Resolve those pads from `powerTerminals` by role. Cell positive is
  `B+`, `+BAT` or `BAT+`. Protected positive is `P+` or `OUT+` when the board
  prints one, otherwise the cell positive (the 1S 10 A board has only `B+`,
  `B-` and `C-`, where `C-` is the protected negative). A regulated `5V+` output is not that
  pad. Pack positive lands on the cell positive. The main fuse leaves the
  protected positive and feeds the +BATT bus, and it is sized for the greater
  of full-white discharge and charge current, because the charger sits on the
  load side of the fuse. Cell negative is `B-`, `-BAT`, `BAT-` or `B0`. System
  ground is `P-` or `OUT-`, or the regulated output negative when that is the
  board's only protected return. A combined power-and-balance pad on the
  protection board gets one drawn conductor. A separate balancer still draws
  its own `B-` and `B+`. A charger whose battery terminals are those cell pads
  is not wired again from +BATT. An integrated 5 V output is drawn on the
  assembly; its converter zone joins that output by net stub. The battery pack
  graphic draws each series junction through every parallel row, and routes
  board conductors below the pack so labels never obscure connection paths.
  The Samsung cell reference render faces positive-left; `BatteryAssembly`
  mirrors each copy so the schematic reads B- on the left and B+ on the right.
  Pack board titles wrap to two lines (`moduleTitleLines`) and are drawn last
  over a halo, because catalogue names are wider than a board box and the bus
  and charger wires rise through the space above it; `BATTERY_MODULE_ROW_PITCH`
  leaves room for the second line.

- **Two VL53 sensors on one I2C bus leave 0x29 free.** Every VL53L0X, VL53L1X
  and VL53L4CD wakes at 0x29, and the catalogue address list stays that power-on address.
  Assignable addresses 0x30 to 0x33 live in `distanceSensor.ts`. `distanceSensorBusIssues`
  refuses a shared SDA/SCL pair where any sensor stays on 0x29, repeats an assigned
  address, or lacks its own SHDN/XSHUT GPIO. `NO_PIN` on `xshutPin` means the line is
  not driven and is not a pin claim. The sketch holds every wired shutdown pin low,
  releases one sensor, calls `init` at 0x29, then `setAddress` before any further
  register write, and drives that pin low again if `init` fails. A fresh object
  assignment points the driver back at 0x29, because the library stores the address
  privately. `i2cDistanceBusPeers` pulls an unwired peer into the normal sketch and
  the show/player control graph when another sensor on the same pins is emitted.
  A single sensor may stay at 0x29 with SHDN unwired, and that sketch keeps the
  original Pololu sequence.
- **An actively driven touch module is not a mechanical button.**
  `TouchButtonInput` represents the exact Seeed Grove Touch Sensor
  (TTP223-BA6): one exclusive digital-input GPIO, no pull-up, active-high
  momentary output, and a 3V3 supply in the Build Diagram so its SIG level stays
  in the controller's logic domain. Its polarity and electrical facts come from
  the catalogue `touchSensor` block through `touchButtonSpec`, rather than being
  restated in each generator. Normal codegen and the show/player control graph
  both use `controlInputCpp`, so all three paths emit the same plain `INPUT` and
  part-derived pressed level. The render faces the touch side and its catalogue
  pin order is deliberately locked as `SIG, NC, VCC, GND`; this is the
  left-to-right result of rotating the reference board's photographed right
  edge clockwise, not mirroring the board.
- A hardware option the generator cannot honestly build is not offered:
  `MIC_MODULES` in `src/state/peripherals/micModules.ts` is the one list of I2S MEMS
  microphones the app may present, and a module earns a row when it names
  exactly one way to be captured, either an app-owned `capture` adapter or
  FastLED's factory and profile. The one adapter today is the SPH0645LM4H:
  FastLED's ESP32 driver ignores `mCommFormat` and cannot express its timing, so
  `StudioSph0645Input` in `audioEngineCpp.ts` applies the published classic-ESP32
  register fix. `micSupportedForBoard(fqbn, partId)` limits it to classic ESP32
  at every check, because the S3 has no documented equivalent. Otherwise a
  module needs both the `fl::audio::Config` factory it needs (`CreateInmp441`,
  `CreateIcs43434`, `CreateGenericMEMS`) and the matching
  `fl::audio::MicProfile` member — not every module that happens to wire the
  same way (an analog electret board has no I2S `Config` variant at all, so it
  stays off the list). `partOptions.ts`'s `MicInput` options map over
  `MIC_MODULES` rather than restating them, and `audioEngineCpp.ts` resolves
  `micModuleFor(p.partId)` in `audioEngineForGraph` and threads the chosen
  `MicModule` into `audioEngineCpp`, which calls
  `Config::${micModule.factory}`/`MicProfile::${micModule.profile}` — a fourth
  module can't reach the Add Hardware menu without the generator also being able
  to build it. Only the FastLED-native ESP32 and Teensy backends actually apply
  a `MicProfile`; the hand-written `StudioI2sMicInput` adapter used on
  Pico/SAMD51/STM32 is plain I2S with no profile hook, so on those backends the
  generated sketch says in a comment that the module choice changed only the
  name and wiring picture, not the captured signal. `partCatalogue.ts`'s
  `PART_PIN_PROPERTY_ALIASES` gained `i2sWs`/`i2sSck`/`i2sSd` (each module
  silkscreens the same three signals under different names — WS/SCK/SD vs
  LRCL/BCLK/DOUT) so pin fields and the Build Diagram resolve pads by name per
  board rather than needing a per-module pin list.
- **Audio output is a two-role chain, resolved by role, never by
  `nodes.find('Amplifier')`.** `Amplifier` is the I2S stage on the board's pins
  (MAX98357A, PCM5102A, UDA1334A; each option states
  `output: 'speaker' | 'line'`). `PowerAmplifier` is the analog stage (PAM8403,
  PAM8610, DX-0809). It claims **no GPIO** when a DAC feeds it and GPIO25/26
  only when nothing does. `src/state/audio/audioOutput.ts` owns the answers
  (`i2sAudioStage`, `powerAmplifierFeed` → `dac`/`internalDac`/`speakerAmp`,
  `audioVolumeStage`), and `hasAudioOutputStage` lives in the import-free
  `buildMode.ts` so the build-mode resolver can ask it too. A speaker amp
  feeding a power amp is one structured issue in both the gate and Graph Health.
  A DAC alone is deliberately not warned about, since powered speakers are a
  correct build. See
  [audio part expansion](../../design/audio-hardware.md#phases).
- **The four audio types read their parts' blocks and are open to downloads.**
  `microphone` (`device`, `fastledFactory`, `fastledProfile`, optional
  `captureAdapter`), `lineInput` (`device`, `channels`), `i2sAudio` (`device`,
  `output`) and `powerAmp` (`device`, `supplyVolts`, `channels`, `inputKind`) are
  carried by each part's overlay, not by a code list. `micModules.ts` is a thin
  read of the catalogue (`micModuleFor`, `bundledMicModules`); the SPH0645 adapter
  and library pins stay code, selected by `captureAdapter`. The FastLED factory
  and profile are closed lists in `blockSpecs.ts` because they reach the sketch.
  `Amplifier` keeps its `model` property and the `MAX98357A` alias, because
  every earlier save holds that value. The passive 4 ohm speaker is filed under
  `PowerAmplifier` for the shelf and is never offered as an amplifier (a type row
  needs the `powerAmp` block).
- **IR receiver (D-05a):** `IRRemoteInput` has a saved `debug` checkbox
  (off by default). Enabling it adds
  serial diagnostics to the normal project, slideshow, or SD-player upload;
  upload again after changing it and open the serial monitor at 115200 baud.
  `FLS_IR_DEBUG` reports the effective protocol/address/command/repeat and
  `FLS_IR_MATCH` names the output pulses. On ESP32-S3, `FLS_IR_CAPTURE` reports
  cumulative captured/dropped/invalid counts once a second; `FLS_IR_RAW` shows
  uncorrected header/first-bit/stop timings in microseconds; `FLS_IR_TIMINGS`
  lists every captured mark and space in microseconds, starting with the header
  mark and excluding the initial gap and trailing idle, before normalization.
  A full NEC command requires `len=68`; `len=64` is missing two bit pairs and
  must remain rejected rather than guessing a key from its following repeat.
  `FLS_IR_DECODE` shows the
  decoder result, including rejected UNKNOWN captures. Only counters run in
  the ISR; all serial output runs in the main loop. Disabled diagnostics emit
  no logging or counter overhead. Debug also captures before any keys are
  learned or wired, enabling the supported decoder families for inspection.
  It is a hardware-managed, root-owned
  signal node (`HARDWARE_MANAGED_SIGNAL_NODE_TYPES` and
  `HARDWARE_LIBRARY_HIDDEN_NODE_TYPES` in `hardware.ts`) claiming one exclusive
  digital-input pin with no pull-up — the receiver module drives the line
  itself, the way a PIR does, so a pull-up would fight its output stage.
  The Keyestudio KS0026 option in `irModules.ts` declares
  `supplyVoltage: 5` from its manufacturer specification; the Build Diagram
  uses that fact for both its supply rail and its conservative signal divider.
  Other IR options use the logic rail and a direct signal connection. The
  KS0026's `-, +, S` header geometry comes from its own imported Blender render.
  `build/pins/receiveDivider.ts` owns the divider source rules shared by the diagram
  and the Hardware captions. `numericPinSummary` adds “See build diagram” to
  the affected assigned input pin (KS0026 S, HC-SR04 Echo, MAX485 RO/RX), rather
  than presenting it as a direct connection.
  The part decides whether its line swings to 5 V (`receiveDividerSource`); the
  board decides whether that needs the divider (`receiveDividerFitted`, from
  `boardLogicVolts`). A 5 V-logic board takes the line directly, because the
  divider's 3.3 V sits barely above its 0.6 × VCC input-high threshold. The
  manifest writes the decision as the item's `receiveDivider` fact, which the
  layout reads, so a hand-built test item needs that fact to get a divider.
  Its
  outputs are the keys someone has learned, derived from `buttons` the way a
  Button derives its own: an IR key is an identity in a saved mapping
  rather than a pin, so the node grows one output port per key
  (`irRemoteOutputs` in `irRemote.ts`) but still costs exactly one GPIO however
  many keys exist — `collectPinUses` (`src/build/hardwareManifest.ts`) pushes a
  single `pin` use regardless of button count, and `buildHardwareManifest`
  reports it as its own peripheral kind, `'ir-input'`. Load normalization
  (`normalizeLoadedGraph` in `graphStore.ts`) unions the stored `buttons`
  mapping with the handles its edges already leave from
  (`irRemoteHandlesFromEdges`), so a damaged or truncated save can't take a live
  wire down with it — the retained row keeps an empty `protocol`, which is what
  makes it visibly invalid to validation rather than a plausible mapping nobody
  authored, and the wire survives to be repaired. The trailing
  `IR_REMOTE_LEARN_HANDLE` socket is an invitation, not a signal, and mints no
  button from a wire dropped on it. Saving a learned key transfers all pending
  wires from Learn to that new key, retaining edge identities and destinations
  in the same undo step as the mapping (`learnIrRemoteButton`). A canceled or
  rejected save leaves those wires alone. `liveExamples.test.ts` keeps
  that socket, and a Button's Add button… socket, out of every live
  example. Registration touches
  `nodeLibrary.ts` (pin property, `gpioRequirementForProperty`),
  `pinRetarget.ts` (`PART_PIN_PLANS.IRRemoteInput`) and `performanceDeck.ts`
  (`WIRING_KEYS`), but deliberately **not** `busTopology.ts`:
  `busAssignmentFor`'s default is already `{ kind: 'none', role: 'exclusive' }`,
  which is exactly what a line nothing shares means, so a `BUS_ASSIGNMENTS` row
  would only restate it — the same registration-point list
  [the displays bullet](fixed-displays.md#registering-a-display) documents,
  minus the ones a plain GPIO input doesn't need (bus assignments beyond
  `exclusive`, controller descriptors). The node body (`IRRemoteBody`) presses
  and holds through `hardwareInputStore`; the evaluator turns that into the same
  once/held pulses as `reduceIrRemoteFrame`, and its held-key simulator spaces
  frames at 100 ms with false passes between them — without those idle passes a
  downstream rising-edge `StepValue` advances only once. Add, rename and remove
  are one undo step each (`addIrRemoteButton`, `updateIrRemoteButton`,
  `removeIrRemoteButton`), a rename keeps the entry id, and removing a wired key
  asks first. Learning (`useIrLearnStore`) uploads `generateIrLearnSketch` with
  `cache: false` once per mapping session. **Map IR remote buttons** shows build
  progress, captures a non-repeat `FLS_IR v=1` line from shared serial ingest,
  then asks for its name. Saving through `learnIrRemoteButton` is one undo step
  per key and returns to listening without uploading again. Done releases the
  port and retains saved keys; an unnamed capture is discarded. Duplicate codes
  remain available to retry, and listening stops accepting keys at the 32-key
  limit. An untrusted workspace is refused before any flash.
  Arduino-IRremote is pinned at 4.7.1 (`IR_REMOTE_VERSION` /
  `_IRREMOTE_VERSION`). `irRemoteHeader` emits only the `DECODE_*` families a
  sketch's keys use, and emits nothing when there are none, so an IR-free sketch
  does not acquire the library. fbuild vendors tag `v4.7.1` lazily and hides
  that checkout from other sketches; arduino-cli installs `IRremote@4.7.1`;
  `// FLS-IRREMOTE:` changes the sketch bytes when the pin changes. Project
  sketches poll through `irRemoteProjectEmission` (`irRemoteCpp.ts`): one
  `FLS_IR_RECEIVER.decode()` in the `sample-ir` input phase, after the control
  snapshot and before destination apply, shared by `cppGenerator.ts` and the
  show and player control graphs. Held repeats inherit the last complete
  frame's protocol/address/command for
  up to 250 ms between frames, so NEC keys still match when the decoder labels
  their full repeats NEC2. Explicit repeat codes must match the remembered
  address and command. Firmware defers the next decode for one false graph pass
  after a pulse, so consecutive captures still create separate rising edges for
  Step Value and other event consumers. A key bool is named like any other GPIO
  output
  (`n_<id>_button_<key>`), so a direct action or Player Controls resolves it; `once`
  drops repeat frames and `held` keeps them. A key with no protocol stays false
  and does not pull in the library. `irRemoteWorkflow.test.ts` holds the
  first-release Power → Toggle and Up/Down/Reset → Step Value workflow across
  preview, save/reload, undo/redo, normal, slideshow, and SD/player generation;
  the player route goes through Player Controls because direct LED-output runtime
  controls are unsupported there. Validation is one structured issue walk
  projected into both `findDeployBlockingErrors` and Graph Health: it blocks a
  second receiver, empty/invalid/duplicate/missing mappings, unsupported
  selected FQBNs, and bad Step Value domains, while the existing shared
  pin-collision and signal-range walks remain authoritative for those concerns.
  Board support follows the pinned release's architecture declaration; S3 uses
  the native RMT adapter in `irRmtReceiverCpp.ts`, not the unsupported timer
  receiver. `FLS_IR_RECEIVER` selects that adapter at compile time for both the
  learner and all project generators, and otherwise aliases `IrReceiver`.
  RMT captures active-low timings at 1 MHz with a 12 ms idle timeout (NEC's
  leading mark alone is 9 ms). The ISR copies timings and completion time into
  a four-frame queue and immediately re-arms capture, independently of LED
  rendering. ESP-IDF permits `rmt_receive` in ISR context. Queue saturation
  drops the newest frame without stopping capture. The main loop alone loads
  IRremote's reserved-entry-zero raw buffer and copies both rawlen/gap fields
  into decodedIRData; `resume()` resets only the decoder, never active RMT RX.
  Gap measurement uses capture time, not the time the loop
  resumes after LED output. The S3 raw buffer covers the saved protocol list's
  maximum 48 bits. Its RMT API requires Arduino-ESP32 3.x / ESP-IDF 5 or newer.
  The adapter seeds repeat identity from the last recognized capture for at
  most 250 ms; UNKNOWN noise is discarded instead of poisoning IRremote's
  previous decoded identity. A damaged full NEC header invalidates that key.
  For a recent NEC-family key only, a canonical 9 ms/2.25 ms repeat prefix uses
  IRremote's bounded greater-range stop-mark matcher before normalizing the
  stop mark and trimming trailing glitches. Full commands keep the library's
  ordinary decoder checks. This accommodates stretched 750–800 µs repeat marks
  without broadening every decoder's tolerance or replaying stale buttons.
  Keep the full IR header as one includes entry: the show/player control
  graphs deduplicate entries, so splitting conditional blocks into lines
  silently removes repeated preprocessor directives. The capture class belongs
  in globals after all library includes. Putting it beside IRremote's early
  include in the player makes fbuild insert its CRGB-typed function prototypes
  before FastLED.h; IRremote itself must still precede Audio.h. A custom board on a
  supported core is not rejected merely for having an unknown board id. The shelf fixture and verified
  receiver renders followed: `IR_RECEIVER_MODULES` in `src/state/peripherals/irModules.ts`
  is the one list of demodulating receivers an `IRRemoteInput` can be, the same
  shape `MIC_MODULES` already has — the deciding fact here is *pin order* rather
  than existence, since a KY-022 breakout puts its supply on the centre pin and
  a bare TSOP38238 puts ground there, so treating them as interchangeable would
  put the supply rail on a GPIO for half of users. `irReceiverModuleFor(partId)`
  falls back to the shelf's first entry for an unset or stale `partId`,
  mirroring `micModuleFor`'s same rule; `partOptions.ts`'s `IRRemoteInput` options and
  `hardwarePartCatalog.ts`'s `IR_INPUT_PARTS` shelf rows both map over the list rather
  than restating it. A KY-022 clone's documented outer-pin swap is carried as a
  per-entry `note` rather than averaged away. User-facing operation and repairs
  live in `docs/user/hardware-workbench.md#add-an-ir-remote-receiver`;
  `docs/release/beta-support-matrix.md` keeps all IR combinations experimental
  until an exact bench row exists. IRremote must be included before `Audio.h`:
  ESP32-audioI2S's public header pulls in `using namespace std`, after which
  IRremote 4.7.1's global `void_t` alias collides with `std::void_t`; the player
  generator emits graph includes ahead of `Audio.h` for this reason, asserted by
  `irRemoteGenerators.test.ts`. Firmware compile evidence across
  generators/toolchains/boards — including the still-open fbuild legs (RP2040
  fails on a boot2 assembler issue that isn't a Studio bug;
  SAMD/Renesas/Teensy/STM32 unexercised) — is tracked in
  [IR compile checks](../../reports/compile/ir-compile-checks.md), reproduced with
  `npm run gen:compile-fixtures -- ir` and `scripts/compile-fixtures/compile-ir-smoke.py`.
- **Power switch (experimental):** `PowerSwitchOutput`
  (`src/state/peripherals/powerSwitch.ts`) is the relay's DC counterpart: active-high
  MOSFET channels, one GPIO each, load-side limits read from the catalogue's
  `mosfet` block. The board decides the channel count (LR7843 one, Mosfetti
  and YYNMOS-4 four), and every view gets the ports from `partDerivedInputs`
  (`src/build/parts/partPorts.ts`), as for a relay; a new part-derived node joins
  that helper rather than adding its own ternary at each call site. It takes no
  supply from the controller, so `peripheralPowerPadIndex` returns `null` for
  it and `peripheralPowerNet` follows; a module with no supply pad must say so
  rather than fall back to pad 0, which on the LR7843 is GND and drew a VCC
  wire onto it. Channel pins are found on the sheet by the board's printed
  letters (`mosfet.channelLabels` through `partPinLabelForProperty`), not by
  position; a board whose inputs print something else names them in
  `mosfet.channelInputLabels` (the YYNMOS-4's PWM1 to PWM4), which wins for
  pins and pads while ports keep the channel label. A pad printed `GND1`,
  `GND2` and so on is one channel's own return: the diagram draws a ground on
  each (`peripheralChannelGroundPadIndexes`), where a repeated plain `GND` is
  one net the board joins and gets one stub. A PWM choice made per node can collide across nodes: channels share
  LEDC timers on ESP32 core 2 and one frequency on ESP8266 and RP2040, so
  `powerSwitchPwmPlan` plans every dimmed channel in the sketch together. Dimming reads
  its PWM frequency from the part (`mosfet.pwmHz`), because a module's gate
  drive decides how fast it can switch; a module without one only switches.
  When a new field decides which firmware a node emits, a node saved before
  the field existed must read the default the evaluator and emitter fall back
  to: `powerSwitchDims` first read a missing Level as 0 and turned every
  existing switch into PWM. A property that changes the ports (`loadType`'s
  RGB strip trades channels 1 to 3 for On, Color and Brightness) needs the
  node's properties at every `partDerivedInputs` call, not just its part, and
  every per-channel reader goes through `powerSwitchSeparateChannels` and
  `powerSwitchChannelDims` so a strip channel is never also emitted as a
  switch. See [hardware nodes](../../architecture/hardware-model.md).
- **Protected power switch (experimental):** an eFuse is a Power Switch part,
  not a node type: its `mosfet` block carries a `protection` block
  (`protectedSwitchSpec`), and the bare MOSFET boards are unchanged. A
  protected part has one channel and no `pwmHz`, so Level is neither a port
  nor a property (`channelPorts` drops Level on any board that cannot dim).
  Its outputs come from the part, Fault and Power Good through
  `partDerivedOutputs`, and are listed as the definition's `variantOutputs`
  so the save baseline holds their ids. Every creation path must take
  outputs from `partDerivedOutputs` as well as inputs from `partDerivedInputs`
  (the shelf's module path once left a new eFuse with no outputs in its
  data). The sketch reads FLT and PGD only while a wire takes them, and a
  wire left on them after a swap to a bare board reads `false`, which the
  generator folds away; validation names that wire. The current limit is a
  code for the board's AD5171 rheostat, written in setup with instruction
  byte 0x00 only (0x80 would blow its OTP fuses for good), before the loop
  can raise EN. The rheostat's ±30% end-to-end tolerance makes every setting
  a band (`protectedSwitchLimitAt`): Studio offers only codes whose whole band
  keeps the eFuse inside the resistance its datasheet specifies, rounds a
  request down to the step at or below it, and the electrical plan sizes from
  the top of the band and warns from the bottom. The I2C pair joins the
  board's bus as a BH1750's does (`fromProfile` in its pin plan); a plan whose
  fixed answer covers only some keys now allocates the rest, where it used to
  write `undefined` to them. Its lines are 3.3 V only, so a 5 V board
  (`fqbnHasFiveVoltLogic`) is refused.
- **Generic sensors (data-only parts, experimental):** `DigitalSensorInput` and
  `AnalogSensorInput` are the first part types with no row of code per part.
  Behaviour is fixed in code; every per-part fact is the catalogue entry's
  `digitalSensor` or `analogSensor` block (`PartDigitalSensorSpec`,
  `PartAnalogSensorSpec`), read through `digitalSensorSpec` / `analogSensorSpec`
  (`src/state/peripherals/`). Those return `null` for an unknown id **or a
  block that fails `*SpecIssue`**, and callers treat the part as unavailable:
  the preview rests at inactive or zero, firmware emits the same with the id
  sanitised into a comment, the manifest item is `supported: false`, and
  `i2cBusValidationIssues` blocks the upload. Nothing substitutes another
  part, so `PART_OPTIONS` rows are getters over the catalogue with
  `uncataloguedDefault`, and `useBenchParts` skips its same-node-type
  footprint fallback for these two types. The shelf rows come from
  `sensorInputPartEntries()`, which `inputPartEntries()` reads through the
  runtime catalogue registry (below). A digital reading is the
  part being *actuated* whatever level that is on the pin (`activeLevel`);
  `pullUp: 'internal'` is legal only for an active-low part, and is what
  `gpioRequirementForProperty` turns into the pull-up pin requirement. An
  analog reading is `analogRead / full scale` mapped across `adcRange` in
  volts, through the calibration curve, held to `outputMin`/`outputMax`.
  `interpolateCurve` and `CALIBRATION_CURVE_CPP` (`calibrationCurve.ts`) are
  one rule in two languages, compared by `calibrationCurveNative.test.ts`.
  The importer validates both blocks with the same rules
  (`digital_sensor_issue`, `analog_sensor_issue`); tests use fixture parts from
  `src/state/peripherals/__tests__/sensorFixtures.ts`, never a real part id.
  No bundled part carries either block yet, so both shelves are empty and the
  help examples show an unavailable reading until one lands.
- **Light sensor (experimental):** `LightInput` picks its module from
  `LIGHT_SENSOR_MODULES` (`src/state/peripherals/lightSensor.ts`), the same one-list shape
  as `MIC_MODULES`: an LDR on one ADC pin or the Adafruit BH1750 on the shared
  I2C bus. The module's transport decides the claimed pins
  (`lightSensorPinKeys`) and the shown fields (`isPropertyEnabled`). An LDR's
  Lux is a flat zero rather than an invented conversion, since a bare divider
  has no calibration. The BH1750's breakout pulls the controller side of SDA/SCL
  up to VIN, so `peripheralPowerNet` powers it from 3V3 despite the VIN
  silkscreen, the same trap as the INA219. See
  [hardware nodes](../../architecture/hardware-model.md). Firmware compile evidence
  (BH1750 normal/slideshow/player, the LDR path, and a no-sensor guard, all
  classic ESP32) is tracked in
  [light-sensor compile checks](../../reports/compile/light-sensor-compile-checks.md), reproduced
  with `npm run gen:compile-fixtures -- light` and
  `scripts/compile-fixtures/compile-presence-smoke.py` (shared with the presence-sensor checks
  via `--label light`).
- **Environment sensor (experimental):** `EnvironmentInput` is the exact
  Adafruit product-2652 BME280. It publishes temperature (°C), humidity (% RH)
  and pressure (hPa) as physical values. The imported `environmentSensor`
  block owns 0x76/0x77 and the three measurement ranges; preview controls,
  validation, manifest facts and direct compensated firmware all read that
  contract. On the I2C route, SDA lands on the breakout's SDI pad and SCL on
  SCK; SDO and CS remain unwired. The Build Diagram powers VIN from 3V3.
- **Distance sensor (experimental):** `DistanceInput` is the HC-SR04. Trig is
  `digitalOutput`, Echo is `digitalInput`. VCC takes the 5 V rail, so Echo swings
  to 5 V and gets the same 1 kΩ / 2 kΩ divider as the MAX485's RO. A part whose
  `distanceSensor.echoVolts` is 3.6 or less gets none
  (`distanceEchoNeedsDivider`), as a 3.3 V transceiver and IR receiver get none:
  `receiveDivider` looks up the property and pad per part kind in
  `SOURCES` in `src/build/pins/receiveDivider.ts`, read through
  `receiveDividerSource()`, so add a new 5 V output there rather than copying the
  drawing. The render shows the transducer face; its pad row was computed from
  the model's own coordinates (12 px/mm), so re-measure if the render is replaced.
- **Temperature probe (experimental):** `TemperatureInput` is the waterproof
  DS18B20 (Adafruit product 381). One GPIO, requested as `digitalOutput`
  because 1-Wire is driven low and released. The bare probe has no pull-up, so
  the diagram draws a 4.7 kΩ resistor from DATA to 3V3 under the probe
  (`dataPullUp` in `physicalDiagramLayout.ts`). Wire order VCC, GND, DATA puts
  DATA last so that resistor crosses no supply stub; keep that order if the
  render is replaced. VCC comes from 3V3, never 5 V, since the pull-up would
  hold the pin at the supply. Firmware is library-free and CRC-checked; see
  [hardware nodes](../../architecture/hardware-model.md).
- **Power monitor (experimental):** `PowerMonitorInput` reads an INA219 or INA226
  over I2C.
  INA219 and INA226 both have an opt-in `debug` checkbox. Keep unwired debug
  monitors in normal and template builds, deduplicate the shared diagnostic
  helper separately from each chip helper, and initialize Serial at 115200
  before sensor setup (shared with RTC, IR and telemetry). Per-node wrap-safe
  timers limit reads' diagnostic output to once a second; measurement still
  runs every loop, and failed reads still zero the graph outputs. See the
  [user guide](../../user/hardware-workbench.md#measure-a-dc-load).
  The INA219 board's VIN has no regulator and sets the chip's I2C pull-up level, so the
  Build Diagram powers it from 3V3 via `peripheralPowerNet` even though the pad
  silkscreens VIN. The one-I2C-bus check moved out of display-specific code into
  `i2cBusValidationIssues` in `validateGraph.ts` (deploy gate + Graph Health),
  so it now refuses any two I2C parts on different SDA/SCL pairs, not only when
  a display is among them. See [hardware nodes](../../architecture/hardware-model.md).
- An I2C part with its own address resolver must use it in `i2cAddressFor` as
  well as firmware and validation: register it in `PART_ADDRESS_RESOLVERS`
  (`busTopology.ts`), one table for every such part, rather than a per-type
  branch. The PWM driver's unprefixed hex and missing address defaults once
  resolved differently in bus collision detection, hiding two devices
  answering on the same address; the touch pad's unprefixed `5A` was then
  invisible to the walk the same way (`Number('5A')` is NaN) until the table
  covered every resolver. Reject partial address parses; `parseInt` alone
  accepts trailing text that the configuration did not offer.
- **Power converters (hardware-only):** `src/state/peripherals/powerConverter.ts` resolves
  ratings from the catalogue's `powerConverter` block (never restated);
  `sourceVoltageIssue`'s minimum is `max(inputMinV, outputSetV + minHeadroomV)`.
  For the LM2596 controller buck, `ratedInputCurrentMa` sizes the input
  fuse/wire for the converter's full rated output, not an estimated load, and
  the electrical plan (`controllerSupply`, not the deploy gate: firmware is
  unchanged) blocks a board whose onboard power path is unverified, a board with
  no `power-in` pin, an out-of-range source voltage, and a second controller
  converter. For the isolated Mean Well SD-100A/B-5 LED-rail converters,
  `deratedCurrentMa` reads the imported temperature curve at
  `ENCLOSURE_AMBIENT_C` (40 °C), `groupSupplies` packs each 5 V zone only while
  it retains the ordinary 20% headroom, and each zone gets its own source-side
  fuse/conductor plus output main fuse/trunk. That ceiling applies to a new
  zone as well as one already open. A feed larger than the budget is split
  into smaller feeds on separate isolated zones; a load that still cannot fit
  (one pixel exceeds the zone) blocks the plan. Input current follows each
  zone's headroom-adjusted load and is not capped at the converter rating.
  A controller buck joins the same
  upstream-source budget; different source voltages, mixed rail models and
  out-of-range sources block the electrical plan. The Build Diagram follows
  terminals 1 V+, 2 V-, 3 FG, 4-5 -V and 6-7 +V, including the isolated-output
  ground bond; converter outputs are never paralleled. A converter's role
  is read from its manifest item (`facts.role`) or `converterRoleFor(spec,
  properties.feeds)`, never `spec.role` alone: a module whose catalogue block
  lists `roles` (the TPS61023 boost) is an LED-rail or a controller converter
  per node, and `spec.role` is only its default. See
  [hardware nodes](../../architecture/hardware-model.md#converting-a-12-v-or-24-v-source-to-5-v).
- **Lithium battery source (hardware-only):** `BatteryPack` selects the exact
  cell plus series/parallel counts, while each `BatteryModule` selects one board
  whose catalogue `batteryModule` block declares its protection, balance,
  charger and output functions. Keep converters in `POWER_PATH_KINDS`: they
  belong in the battery-to-rail path, not controller-ground or peripheral rows.
  Derive minimum, full and ceiling pack voltages from cell and module data.
  Size input current, fuses and wire at minimum voltage; block converter
  overvoltage at ceiling and warn for low-end dropout. Read converter terminal
  names and isolation from `powerConverter.terminals`, never from model-specific
  branches. Size hardware for uncapped full white, held to the converter's
  output limit when it has one (`supplyCeilingMa`); a FastLED limit affects only
  running current and runtime. Any power wording (Board, Readiness, Build
  Diagram, wizard) goes through `supplyCoverageSentences`, so the surfaces
  never disagree about what a supply allows. The board's protected-negative pad is the sole 0 V net, B- is internal to the
  protected pack, and intermediate balance taps are sense leads. One board can
  provide several functions, so validate required functions across selected
  boards without requiring one node per function. Read a bench board's
  functions through `batteryModuleSpecFor(partId, use)`, never
  `batteryModuleSpec` alone: a charge-and-protect board set to Charging only
  provides no protection, and the manifest, the plan and the shelf must agree
  on that. `batteryModuleSpec` is the catalogue's answer, for asking what a
  board could do. See
  [battery power](../../plans/battery-power.md).
- **DMX transceiver (experimental):** the "C25B" MAX485 module is a bench part,
  `DmxTransceiver` (`src/state/peripherals/dmxTransceiver.ts`), drawn as
  `dmx-input`. It holds the three GPIOs (`dmxTxPin`, `dmxRxPin`,
  `dmxEnablePin`, from free pins through its `PART_PIN_PLANS` entry) and a
  `DMXInput` set to DMX512 reads it, so the DMX node keeps only its source,
  universe and UDP port and never draws anything itself. One per board
  (`dmx-transceiver-count`): the receiver reads one line. It takes **5 V**, its rated
  supply, so RO swings to 5 V: `receiveDivider` draws 1 kΩ from RO to a junction
  and 2 kΩ to ground, and `peripheralSignalEndPoint` ends the RX wire on that
  junction for both the lane allocator and the router, so the wire's lane is
  chosen for the point it climbs to. RE has no GPIO:
  `transceiverEnableBridgePads` finds it by name and the sheet draws a jumper to
  DE. See [DMX / Art-Net input](../../design/dmx-artnet-input.md#the-transceiver).
- **GPIO expander (experimental):** a pin property may hold `{ part, pin }`
  in place of a number: pin `pin` of the `GpioExpander` node `part`
  (`src/state/peripherals/gpioExpander.ts`). Only the parts in
  `EXPANDER_CONSUMERS` may. The ordinary sketch builds it; a show and a
  music-player build read its inputs. Rules that follow:
  - Never read a pin property with `Number(...)` or `sanitizePin` in a part an
    expander may carry. Emit through `digitalReadCpp`, `inputPinModeCpp` and
    `digitalWriteCpp` (`src/codegen/hardwarePins.ts`), which take the property
    as saved.
  - A Button row's `pin` may be a reference too. Read a row's GPIO through
    `buttonBoardPin` (-1 on an expander), never `entry.pin` as a number, and
    keep the row as it is in any pass that reassigns pins.
  - A reference claims no GPIO: `collectPinUses` skips it, so a "every pin is
    configured" check must also accept `isPartPinRef` (the relay's and the
    joystick's do).
  - A part may put only some of its pins on a provider. The consumer tables
    are keyed by property, so an encoder lists `pinSW` and not its quadrature
    lines, and a joystick lists `swPin` here and `xPin`/`yPin` in
    `ADC_CONSUMERS`. A reference in a property a table does not list is held
    by the unresolved-node gate.
  - Not candidates, by design: an IR receiver and anything else decoded from
    pulse timing, and a bare touch electrode (read by the controller's own
    touch hardware).
  - A matrix keypad is the one part not read from the frame's read. It has to
    be wholly on one expander (`keypadExpanderId`), which then carries
    `_gpxKeypad_<id>` and is talked to directly each frame: the cost is nine
    short transfers for a 4x4, so it is the reason to set the Board's I2C
    speed to 400 kHz. `GpioExpanderEmit.keypad` asks for the routine, set by
    `gpioExpanderEmitsFor` only for a keypad the sketch keeps, and
    `keypadScansOnController` keeps the controller's scan helper out of a
    sketch whose keypad is on an expander. A new part that needs more than
    one read a frame follows this shape: a routine on the expander's side,
    never a second copy of the chip's registers in the part.
  - A part whose lines must all share one carrier is moved as a whole, in one
    `updateNodeProperties` edit: `keypadPinsOnExpander` and
    `keypadPinsOnBoard` (`src/build/pins/keypadWiring.ts`) return every
    line's new value or null, and the panel greys out a carrier that returns
    null. A line already on the target keeps its pin.
  - A line coming back to the controller is placed with `assignPartPins`, the
    same choice as a new part's pins, never the first entry of the board's
    GPIO table: that table lists strapping and UART pins (GPIO 0 to 3 on an
    ESP32) ahead of the profile's safe pool.
  - `resolveNodeNumericProperties` and `isPinAppOwned` leave a reference as
    saved. Any new pass that rewrites pin properties must do the same.
  - `withoutUnresolved` and `unresolvedNodes` hold a node with a reference
    unless the caller passes `{ expanderPins: true }`. The ordinary sketch's
    and the show's generators do, and the checks do for both
    (`resolvesExpanderPins` in `validateGraph.ts`).
  - Which providers a sketch carries is decided in one place,
    `src/codegen/peripherals/pinProvidersCpp.ts`: the expanders and ADCs with
    a line taken by a part the sketch keeps, and the multiplexer channel a
    part is behind. The ordinary sketch passes its sorted nodes; a show's
    control graph (`controlGraphCpp`) passes the parts it read. A new
    generator that reads parts asks there too, polls each provider once
    before the parts, and opens a part's channel ahead of its setup lines and
    at the head of its loop lines. In the control graph a part's setup lines
    are one entry with its channel select, because setup is a set of lines
    and a shared select line would be emitted once.
  - What a chip's pins can do is code (`GPIO_EXPANDER_CHIPS`), not manifest
    data. The diagram lists used pins as facts on the expander and draws a
    wire from the part to it; see "Wires between two parts" under Build
    Diagram.
- **External ADC (experimental):** the analog twin of the GPIO expander: an
  `AdcExpander` node (`src/state/peripherals/adcExpander.ts`), named by the
  same `{ part, pin }` in an analog pin property, with `pin` the channel. Only
  the parts in `ADC_CONSUMERS` may. Emit an analog read through
  `analogPinLevelCpp` (`src/codegen/hardwarePins.ts`), which returns the
  expression and the prelude it needs; never `analogLevelCpp(sanitizePin(...))`
  in a part an ADC may carry. Its level is a fraction of the ADC's rail
  (`adcExpanderRailVolts`: the part's `supplyRail`, else the controller's logic
  rail), as a controller pin's is of its logic rail. Each conversion takes
  the narrowest gain that holds what its input must read (`adcConversions`,
  `gainFor`): the rail for a pot, a joystick or a light sensor, less for an
  analog sensor whose curve tops out lower. `adcRailIssues` warns where the
  rail does not suit the bus, a sensor on it or a joystick's other axis. The
  two providers are separate modules with separate consumer tables;
  `{ expanderPins: true }` on the unresolved-node gate covers both.
- **Differential analog sensor:** a part whose `analogSensor.differential` is
  true (manifest format 2) has S+ in `pin` and S- in `negPin`, both
  `{ part, pin }` on one ADC and one of its chip's `differentialPairs`. Its
  `adcRange` and curve may be below 0 V. `negPin` is never a GPIO property:
  `collectPinUses` walks it only so the Build Diagram has its place, and a
  number there claims nothing the gate accepts. A controller pin for S+ is an
  error (`-differential-pin`); a pair the chip cannot read is `pair` in
  `adcChannelIssues`, on both sides. Its level is the part's own range, 0 at
  `minVolts` and 1 at `maxVolts`, so the analog sensor's sketch is unchanged.
  Moving S+ in the Hardware tab goes through `adcPinUpdates`, which takes S-
  along to the first free partner.
- **Clock module:** the Clock's module time source is saved as `DS3231` for
  every chip. Never branch on that string to mean the DS3231 chip: ask
  `rtcModuleDevice(nodes)` which chip the bench carries, and
  `clockReadsModule` whether a Clock reads it.
- **A chip that changes a part type's wiring:** an Environment Sensor is on
  the I2C bus or (a DHT22) on one data pin, and a 7-Segment Display has pins
  of its own or (an HT16K33) is on the bus. Ask `environmentTransport` or
  `segmentControllerIsI2c`; never assume either type's bus from its node type.
  Each new reader of `sdaPin` on these two types needs the same question.
- **A second chip in a part type:** follow `environmentDevices.ts`,
  `motionVectorDevices.ts` and `touchPadDevices.ts`: a leaf chip map the type
  registry reads, one helper block per driver, and a `...HelperBlocksCpp`
  that emits only the blocks a sketch uses. Never name the first chip in a
  message or a comment the user sees; read `spec.device`. A property in a
  chip's own units (a touch threshold) is reset from the part when the part
  changes, beside the I2C address in `graphStore.ts`.
- **I2C multiplexer (experimental):** an `I2cMultiplexer` node
  (`src/state/peripherals/i2cMultiplexer.ts`) gives a part a bus of its own.
  The part names it as `{ part, channel }` in `i2cBus` and then claims no
  controller pin: `collectPinUses` skips its SDA and SCL, so nothing derived
  from pin uses (`i2cDevices`, the address collision walk, the diagram's
  wires) sees it. Ask `hasI2cPair` in `hardwareManifest.ts` whether an I2C
  part has its bus, never the two pin uses directly, and read a part's bus
  from `muxChannelRef`, never from the `sdaPin` it still carries. Only the
  parts in `MUX_CONSUMERS` may sit on a channel: add one only when the
  sketch opens the channel ahead of every transfer it makes. A part whose
  transfers are its own setup or loop lines gets that from the generator; a
  part that talks elsewhere (a provider's poll or flush, a helper a Clock
  calls, one setup write) goes in `OPENS_OWN_CHANNEL` too and opens it at
  each of those places itself, so the generator does not prefix its loop
  lines for nothing. Channel address faults are found in
  `muxChannelValidationIssues`; `{ expanderPins: true }` on the
  unresolved-node gate resolves a sound channel too.
  - **RESET:** `resetPin` is optional and `NO_PIN` by default
    (`pinPropertyMayBeUnwired`), claimed only when wired. Read it with
    `i2cMultiplexerResetPin`; generators pass `i2cMultiplexerLinks(nodes)`
    (or, for a player with no control graph, the display's `i2cBus.links`)
    to `i2cMultiplexerGlobalsCpp`, which pulses it in `_i2cBus` before a
    chip's first write and after a refused one. A sketch with no wired RESET
    is byte-identical to one without the property.
  - **Nested:** a multiplexer is itself a `MUX_CONSUMERS` part, so it may
    sit on another's channel. Walk a part's way in with `muxChannelPath`
    (outermost first, null unless sound), never by reading one `i2cBus`; the
    bus pins are the outermost chip's (`i2cBusBehind(...).multiplexer`). The
    `loop` and `upstream` issues of `muxChannelIssues` refuse a chip behind
    itself and anything behind a channel that cannot open. Every multiplexer
    needs its own address across the whole bus, because the helper's tables
    key chips by address (`i2cMultiplexerLinks`). With no chip behind
    another, the helper is the flat one, byte for byte; nested, it adds
    `_muxUp`/`_muxUpCh` and opens each channel on the way outermost first.
    The Hardware tab keeps a multiplexer off its own channels and off those
    of a chip behind it (`sitsBehindMux`).
- **DMX fixtures (experimental):** a `DmxFixture` node
  (`src/state/peripherals/dmxFixture.ts`) set to DMX line (`sendOver`) is sent
  through the same transceiver, which then drives the line (DE/RE held high)
  and cannot be read: line fixtures beside a `DMXInput` set to DMX512 are the
  `dmx-fixture-direction` error. Ask `dmxLineUsers` for every node that makes
  the sketch open the transceiver's UART, and `dmxSentFixtures` for the line
  fixtures a sketch really sends to; do not filter on `DMXInput` or on
  `dmxFixtures` alone. A fixture set to Art-Net or sACN needs no transceiver:
  it is a network user (`dmxFixtureUsesNetwork` in `usesNetwork`), grouped by
  `dmxNetworkUniverses`, and address overlaps are judged per universe. A part
  with red, green and blue channels adds a `color` input
  (`DMX_FIXTURE_COLOUR_PORT`) that fills them where their own input is not
  wired. The transceiver's `fixtures` fact and the node body
  (`DmxFixtureBody`) say each fixture's channels. The fixture is no bench part and has no pins: its
  channel list is an accessory part (`dmxFixture` block, filed under
  `DmxTransceiver`, named by `fixturePartId`), and its ports follow that part or
  `channelCount` through `partDerivedInputs`, which needs the node's properties.
  Fixtures are mains powered and stay out of the electrical plan.
- **DIN MIDI interface (experimental):** Adafruit's MIDI FeatherWing is a
  bench part, `MidiInterface` (`MIDI_DIN_PART_ID` in
  `src/state/peripherals/midiSource.ts`), drawn as `midi-input`. It holds
  `midiRxPin`, and every `MidiInput` set to DIN reads it through one shared
  parser (`src/codegen/peripherals/midiDinCpp.ts`): a UART hands each byte out
  once, so a reader per node would split the jack's bytes. Each node's emitter
  registers what it watches in `midiDinReaders`, and the generator's dead-code
  pass keeps only the dispatch lines whose outputs a wire reads. Only three of its
  28 Feather pads carry a wire: 3.3V, GND and MIDI_RX (the H11L1MS output,
  pulled up to the wing's 3V, so no divider). The other pads keep the board's
  generic net names, and one of them is `G`, which the ground-pad lookup also
  matches; `peripheralGroundPadIndex` keeps the first `GND` because both sit
  on the same row, and a test holds that.
- **Wired Ethernet (experimental):** `EthernetModule` is a hardware-only WIZnet
  WIZ850io (W5500) that replaces Wi-Fi for Art-Net and NTP in every generated sketch;
  both call the transport-neutral `_netEnsureConnected`/`_netConnected`, and
  only `src/codegen/peripherals/ethernetCpp.ts`'s bootstrap differs. It takes
  `SPIClass(HSPI)` where the chip has a second SPI host, because a colour panel
  owns the default `SPI` object and `SPI.begin` keeps the first pins it is
  given; on the one-host C3/C6 it shares `SPI` and validation requires the
  panel's SCLK/MOSI. Its two-row header is why `peripheralApproach` exists: a
  wire to a top-row pad climbs between the bottom-row pads rather than through
  one. See [wired Ethernet](../../design/wired-ethernet.md); firmware compile
  evidence is tracked in
  [Ethernet compile checks](../../reports/compile/ethernet-compile-checks.md).
- **Data lanes (experimental):** an LED output split across data pins
  (`dataLanes`, `lanePins`; `src/state/output/dataLanes.ts`) claims each lane
  pin as `lanePins.<i>` in `collectPinUses`, with an explicit digital-output
  requirement since the key is not a property. `BoardPinPicker` reads a lane
  key's requirement from `dataPin` and counts lane pins (its own output's
  included) as conflicts. The manifest emits one `matrix-output` item per lane
  (lane 1 keeps `output:<id>`), so wires, level-shifter channels and extender
  pairs need no lane logic of their own. `movePartPinToFree` and board
  retargeting do not move lane pins: the hardware panel's Data lanes section
  (`DataLanesSection.tsx`) re-assigns them. Contract in
  [multi-output routing](../../architecture/multi-output-routing.md#data-lanes-experimental).
- **Level shifter part (Board property `levelShifterPartId`, default
  `sn74ahct125n-dip14`):** one part per board, carried on every output's
  manifest item as `facts.levelShifterPartId`. Its `levelShifter` block names
  the chip, package, channels per chip, supply range and the pad labels of each
  channel's input, output and /OE plus VCC and GND; the pins are looked up in the
  part's own measured `pads` (`resolveLevelShifterPads`, also run by the manifest
  validator). `levelShifterGeometry` (`physicalDiagramLayout.ts`) scales the
  render so its pad pitch is the fixed 25-unit terminal pitch and places each
  terminal on its pad's row; `wireRouting.ts` takes the geometry, so chip
  grouping is `ceil(outputs / channels)` everywhere (sheet, connection rows,
  BOM). The sheet routes four lanes per chip at most (`channels` is 1 to 4). A
  part this version cannot read draws no chip and the data runs go straight to
  the panel. The firmware never reads either accessory. Parts of other shapes
  (a different pinout) need verified Blender assets; a data-only part reusing a
  known pinout does not.
  A 5 V-logic board (`boardNeedsLevelShifter`, from `boardLogicVolts`) gets no
  shifter: its outputs carry `facts.dataLine` instead of
  `facts.levelShifterPartId`, and `outputDataDirect` routes pin, 330 Ω resistor,
  DIN. The connection rows, BOM, plan sentences and shared-net callout read the
  same facts, so none of them names a chip the sheet does not draw.
- **Data link part (experimental):** an LED output's `dataLinkPartId`
  property (empty is Direct, otherwise any catalogue part carrying a
  `pixelDataExtender` block; `src/state/peripherals/pixelDataExtender.ts`)
  is a physical-route fact only — firmware
  emits the identical one-wire signal either way, so the evaluator and
  generators need no teaching. Choosing a link records
  `dataLinkPartId` on the manifest item; from
  that, `itemLayouts` (`physicalDiagramLayout.ts`) grows the card by
  `OUTPUT_DATA_EXTENDER_HEIGHT` to draw the TX/RX pair below the fixture, and
  `buildConnectionRows`/`buildBomRows` (`buildExports.ts`) route through TX, the
  twisted A/B/GND run, and RX into DIN instead of wiring the output straight to
  DIN. Distance and conductor facts (`pairConductors`, `maxDistanceMeters`) come
  from the part's own `pixelDataExtender` block
  (`dataLinkSpec(props)`), and the BOM and sheet wording (pair name, supply
  range, conductor list, distance in feet) is built from it too: no id and no
  NLED string lives in code. A part this version does not hold reads as Direct. The pair carries
  one asynchronous line, so a clocked chipset or a HUB75 ribbon can't use it —
  `findPixelDataExtenderErrors` (via `pixelDataExtenderSupports`) blocks deploy,
  and `isPropertyEnabled` disables `dataLinkPartId` on SPI/HUB75 outputs, but the
  field stays editable while it already names the extender, so a chipset change
  that invalidated the choice can be undone from the field itself rather than
  getting stuck disabled. See
  [hardware nodes](../../architecture/hardware-model.md#long-data-runs); marked
  experimental (unvalidated long-run distance) in
  `docs/release/beta-support-matrix.md`.

## Hardware workbench

- A shelf card adds a part on every click; it never selects one. LED outputs
  have no limit, so `addLedOutput` opens the new output's wiring panel
  (`setInspectorNodeId`) and each enabled card carries a `+` mark. Without
  both, a card reads as a choice that did not take and a second click adds a
  second output unnoticed. A panel opened by a part action has no anchor:
  `HardwarePane` waits for the new part to stop moving, then anchors to it.
- Hardware shelf subcategories live in `hardwareShelfModel.ts`, ordered by
  purpose and node type. Small, single-purpose categories stay flat. Subcategory
  headings in `HardwarePartsShelf` follow the filtered items, so search never
  leaves empty headings; search also matches category and subcategory names.
  Audio contains Audio Inputs and Audio Outputs; microphones and line inputs
  appear only there. Power contains Batteries, Power Conversion and Switching
  Power. Power monitors remain with the other input sensors.
- Hardware captions counter-scale through overview zooms so labels stay
  readable. Above 1:1 zoom they grow with their parts through the full zoom
  range.
- Pin captions follow each catalogue part's `pinLabelsLeftToRight` order. GPIO
  numbers never reorder physical header labels.

### Several boards

- The Hardware pane, the Build Diagram and the Upload tab (with its
  `CapacityWatcher`) all read the **active board's partition** —
  `useBoardPartition(activeBoardId)` from `graphStore`, `activeBoardId` from
  `uiStore` — never the root nodes directly for anything that is per board:
  parts, LED outputs, pin allocation (`assignHardwarePartPins`,
  `nextFreeLedDataPin`), the hardware manifest, the deploy gate, the sketch
  and `controllerSettings`. Inside a partition there is exactly one Board, so
  the one-board helpers keep working; given the root graph they would find the
  first Board and every board's parts. `BoardNodeBody` and the board menu's
  `BoardFleetControls` follow the same rule for the board they were opened
  for. The store's `retargetHardwarePins` moves only the active board's
  partition and merges it back into root order. The root graph is still the
  place for hardware *writes* and for the board list itself
  (`useBoardNodes` in `boardSelection.ts`). See
  [multi-board](../../design/multi-board.md).
- `BoardSelector` (`src/components/Hardware/BoardSelector.tsx`) is the one
  strip all three tabs share; it draws nothing with one board, so a surface
  that includes it needs no `boards.length > 1` guard of its own. Labels come
  from `boardOrdinalLabel` ("Board 2") and `boardProfileLabel` in
  `boardSelection.ts`, so headings and sheets name a board the way its tab
  does.
- Network endpoints (`isNetworkEndpointNodeType`: Web Remote, DMX, DDP,
  Stream Output) carry `boardId` like parts, but only as root nodes: the
  "BOARD 2" pill and the "Runs on" picker (`RunsOnBoardPicker`) show only
  in the root graph, `stampActiveBoard` stamps them only when they land
  there, and choosing the primary clears the property. `removeBoard` moves
  them to the primary instead of deleting them, clearing the id so a re-added
  `board-2` does not reclaim them.
- The board link's `linkId` and its key are made by one `graphStore`
  subscription on the edit that takes the root graph from no link to one,
  never on `loadGraph` (which raises `loadingWorkspace` around its set) and
  never on later edits to a project that already had a link; the repair is
  `renewBoardLinkKey`. The write pauses history, so it rides on the edit's
  own undo step. The canvas draws link wires from `boardLinkWireLabels`
  (`src/components/Canvas/boardLinkWireLabels.ts`), which skips drag frames
  by comparing node data identity (`sameNodeData`). See
  [board links](../../design/board-links.md).

## Indicator LEDs on the bench

- A part's or board's indicator LEDs are measured from its model by
  `Blender Assets/Scripts/measure_part_indicators.py` into the manifest's
  `indicators`. The importers carry them onto the render they were measured
  on (`render.indicators`); `scripts/assets/render_indicators.py` validates them for
  both importers and scales a board's with its downsized render.
  `BenchIndicators` draws them only when that render is the picture on screen
  (`indicatorRenderFor`).
- Indicator measurement must also check camera visibility: a projected lens
  rectangle can belong to an LED buried under another component. The measurement
  script samples camera rays through the lens and excludes fully occluded LEDs,
  ignoring objects hidden from the render. An occluded LED requires correcting
  its source model placement against the board references, re-rendering and
  remeasuring; excluding its overlay alone does not repair the asset. The generic
  ESP32-S3 N16R8 power/TX/RX row sits below BOOT on exposed PCB. Its source repair
  script is `Blender Assets/Scripts/fix_n16r8_status_led_seats.py`; staged renders
  pass `relight_qa.py` before promotion with `relight_promote.py`.
- The board rebuild names each LED `LED n` with `LED n lens` and `LED n die`,
  and a die material ending " lit" was rendered emitting. A lit LED is a power
  LED: the render already shows it on, so the bench adds only its glow. An
  unlit LED is recorded only under an explicit rule in that script, and a rule
  never targets a rendered-lit LED, because baked light cannot be turned off.
  A board that renders more than one LED lit records none, since which one is
  power is not in the model. The generators had lit the Arduino Nano's TX, RX
  and L, the Uno's L, the R4s' TX/RX, SCK and matrix, the nRF52840 DK's user
  LEDs and the Nucleo-144's LD1-LD3, which an idle board has dark.
  `board_rebuild/relight.py` turned those off and re-rendered them; it names
  each LED from the generator's object names in the pre-rebuild backups. Run
  `relight_qa.py` before `relight_promote.py` when relighting a board. QA
  allows only light to be removed: glossy leads and gold rings reflect an LED
  from across the board, so a fixed radius around it is the wrong test. The
  same script recolours LEDs (the Arduino power LEDs are green) and reseats
  one the generator put on another part (the Uno R3's L). Those render twice:
  first with the LED off, so QA can check the first step only removed light
  and the second only added it. Boards whose single lit LED may be a user or
  charge LED are skipped by name until checked against the board.
- What lights a state-driven LED is read from the same evaluated values the
  firmware acts on (`indicatorGlow`): a relay publishes each coil as
  `relayEnergisedKey(n)`, a Power Switch its per-channel `load` (so a dimmed
  Mosfetti channel LED dims with it), an IR receiver `IR_RECEIVING_KEY` while a
  key is held, and a ZY12PDN shows its requested voltage's stock-firmware
  colour. These keys are read-back values like the displays' surfaces, not
  ports. A rule's LED order follows the generator: relay channel n's status
  LED is at increasing x, and Mosfetti A to D run left to right.

## Build Diagram

- **Board render gates** (`src/build/boards/__tests__/boardRenderGates.test.ts`):
  a board's render and its authored pin map are made separately, so four
  tests hold them together. Every board with a render and pins needs a
  measured `controllerGeometry.ts` entry; every pad anchor must land in a
  see-through hole of the shipped `public/boards/<id>.webp`; and the label the
  render prints beside each pad (its `board.json` rails, carried as the
  generated profile) must name the authored pin a wire lands on, matched by
  position along the rail, since some profiles number a rail from the USB end.
  That label gate cannot see a picture turned end to end: board.json comes
  from the same generator config, and an entry measured to the picture
  agrees with it (the QT Py SAMD21 and XIAO nRF52840 shipped that way, 5V at
  the far end from the USB). So the pads along each rail must also run the
  same way as the profile's own schematic `pinAnchors`, which are drawn from
  the maker's pinout. Its token match also accepts a printed label with an
  extra wrong name ("D2/SDA" passes for D2), so read the picture as well.
  Holes come from `scripts/assets/measure-board-holes.py`, which writes
  `src/build/generated/boardRenderHoles.ts` with each webp's SHA-256;
  `import-board-assets.py` runs it at the end of every import, and the hash
  test fails if a render changes any other way. Known gaps are listed with
  a reason in the test; a list entry that is no longer needed fails too, so
  fix the board and delete its line. The generator does not write
  `board.json`'s rail labels: change both together.
- Fuse blocks are drawn turned half a turn (`FUSE_BLOCK_ROTATION`), + stud on top,
  so their terminals match the PSU's order (+V above -V). +5 V drops onto the
  top stud from its lane; ground crosses the narrow band under that stud and
  drops the centre gutter to the - stud, so neither trunk crosses a wire.
  Ground returns fan out below the block. `fuseBlockPoints` returns turned
  positions; read every terminal through it. The renders have no Blender
  source, so each fuse cap is redrawn from the unturned render
  (`fuseCap`) to keep circuit numbers upright and matching the schedule.
- With + on the block's sides and ground along its bottom, some branch
  crossings are topological and cannot be routed away. Ground runs hop every
  +5 V run they cross (`withWireJumps` in `wireJumps.ts`), and all +5 V
  branches are drawn before any ground return so the hop sits on top. Ground
  hops, not +5 V, because a +5 V run can meet its own ground a few pixels
  before its corner, leaving no room for a hop.
- The sheet's attributes are the white print sheet. On screen, outside the
  Light theme, `BuildDiagramWorkspace.module.css` repaints only the chrome
  dark: the paper and boxes tagged `data-sheet` (`paper`, `panel`, `note`,
  `frame`, `halo`), label text, and near-black ground wires. Part drawings,
  renders and wire-role colours keep their physical colours. Print sheets
  portal outside `.diagramPane` and the SVG export clones bare attributes, so
  both stay white. A new light-coloured box or label on the sheet needs a
  `data-sheet` role or a class in that block, or it glares on screen.
- Every SVG id is per sheet. Print renders the screen sheet and each print
  sheet in one document, and `url(#id)` resolves to the first match, which
  print hides; a shared `component-shadow` id blanked every part drawn with
  it. `PhysicalAssemblyDiagram` derives its ids from `useId()` and passes the
  shadow filter down (`shadowFilter`); CSS reads the wire bloom through
  `--wire-bloom-filter`. A cropped sheet also clips to its crop: the page
  letterboxes the viewBox and an SVG clips only at its viewport, so the
  neighbouring zone's callout printed above the band.
- Power feed points are named by LED along the data chain
  (`injectionLocation`: "LED 129"), never by `positionMm`, which assumes a
  60/m strip and means nothing on a folded panel.
- A library node can be a diagram item. `buildHardwareManifest` draws what
  `isHardwareNodeType` owns plus the graph-side nodes that claim GPIO
  (`DMXInput`, `MidiInput`), each named in the `hardwareNodes` filter. A new
  one needs that filter, the `BUILD_DIAGRAM_SUPPORTED_NODE_TYPES` set, a
  `kind`, a section in `diagramSections.ts`, pads in `UNCATALOGUED_PADS` /
  `SIGNAL_PAD_NAMES` when it has no catalogued part, and a
  `peripheralPowerPadIndex` rule when the controller feeds it nothing (MOSFET
  gates, like the ULN2803A).
- **Check a new part's printed pad names before publishing it.** A wire finds
  its pad by name: `PART_PIN_PROPERTY_ALIASES` for the property, then
  `SIGNAL_PAD_NAMES` for the kind, then a positional guess that lands on the
  wrong pad without any warning. A part that prints a short name (A0 for DC,
  D and C for SDA and SCL, CLK and DT for an encoder) needs that name in one
  of the two lists. A bare pot's numbered lugs are a rule in
  `peripheralPowerPadIndex` and `peripheralGroundPadIndex`.
- A load on a part's output side is not a diagram item: no controller wire
  reaches it. Say where it lands as a caption over the part, budgeted in
  `peripheralHasCaption`, and as item facts. A Power Switch carrying an RGB
  strip is the worked example (`powerSwitchStripLeads`: `STRIP R → OUT1- ·
  G → OUT2- · B → OUT3-`); the strip has no node and no render of its own.
- **An LED output's rail is its chipset's (or product's) voltage, read once.**
  The manifest item's `nominalVoltage` is `ledSupplyVolts(chipset, partId)`:
  a product's own 5, 12 or 24 V (`LED_OUTPUT_SUPPLY_VOLTS`), else a Custom
  output's `supplyVolts` where its chipset is sold at that voltage, else the
  chipset's usual rail (`ledRailOptionsVolts`, usual first: WS2811 12, 5 or 24;
  WS2814 24 or 12). Pass `supplyVolts` wherever `chipset` and `partId` go, or
  use `ledOutputSupplyVolts(props)`: a caller that drops it plans a 24 V strip
  on 12 V. The chipsets the planner draws are
  `PLANNED_ONE_WIRE_CHIPSETS` in `src/build/power/ledRail.ts`, which also owns
  the other rail facts every view reads: `backupDataInput` (a WS2815's BI, tied
  to GND at the first pixel; a manifest fact, a connection row and a pad on the
  output card), `injectionCapacitorFor` (6.3 V on 5 V, 25 V up to 12 V, 50 V
  up to 24 V; the sheet swaps the capacitor render with it), `railNetLabel` and
  `ledHighRailLabel`. Name a rail from its voltage through those two, never
  from a `> 5.5` test: the `v12` net stub is the symbol of any rail above 5 V
  and takes the real name as its `label`. A supply zone
  has a `voltage` and never mixes rails, so a 5 V and a 12 V output on one
  build get separate zones and per-zone wattage. The level shifter and a data
  link's transmitter take 5 V logic power from a 5 V zone when there is one,
  else the controller's 5V pin: never a 12 V or 24 V bus. Supplies on
  different rails are compared as power: `supplySegments` keeps a segment per
  rail, and `supplyCoverage` and `ledSupplyRatingMa` read them as current at
  the cap's voltage (the lowest LED rail), so amps at 5 V and 24 V are never
  added. A controller buck whose
  source voltage equals a zone's rail is fed from that supply
  (`controllerSupply.sourceSupplyId`): its rated input adds to the zone's
  recommendation, not its trunk. A rail converter makes one rail, and each
  output chooses its source with `railConverterFor` (`build/power/ledRailSource.ts`),
  the one rule the plan and Graph Health (`ledRailValidation.ts`) share: the
  converter that makes its voltage, else its own supply directly, which then
  has to be at its rail (`:supply-voltage`). A supply named at the output's
  rail that is not that converter's source wins over the converter. Zones
  never mix converters (`groupSupplies` keys a zone on its converter too);
  converters share one source voltage, two models of one rail are refused
  (`rail-converter-part-types`), and one no output takes is a `:rail-unused`
  warning. LEDs straight on the converters' own supply count against it with
  them (`:source-undersized`). Only a battery build blocks an output no
  converter makes the rail for (`:rail-voltage`): it has no supply to sit on.
  Name a zone's voltage from `supply.voltage` or `converter.outputVoltage`,
  never a literal 5 V.
  The Stereo VU Meter stays 5 V-only.
- Power-zone headers own three rows: zone name, electrical rating, then main
  fuse and trunk. Part artwork, fuse-block captions and shared-net symbols
  start below those rows. Four-terminal converters keep catalogue order
  `IN+`, `IN-`, `OUT+`, `OUT-`; the output positive must remain left of output
  negative, and each terminal gets a visible pad label when the render does not
  show usable screw-terminal markings.

- Exports go dark only for a missing exact board, and the sheet says so
  beside the buttons (`noExactBoardReason` in `BuildDiagramWorkspace.tsx`).
  Since `App.tsx` snaps the Upload target to the Board node's profile, the
  reachable reason is a bench with no board chosen; the Board-versus-Upload
  mismatch wording covers only the render between a board change and that
  snap, so it needs no action of its own. The draft / reference copy above
  the buttons is about signal and power review and never names the board.
- A peripheral's supply and ground stubs are placed by `peripheralStubPlaces`
  (`physicalDiagramLayout.ts`), never at a fixed lead from the pad. Every
  symbol hangs below the picture, stubs closer than a caption's width step
  down `STUB_STAGGER` one below the next, and a pad in a side column hangs its
  stub beside the part through a `route`, lowest pad innermost, clear of the
  wires that climb to that side. `peripheralStubDrop` charges the deeper stubs
  to the row's lane base. Channel-select, lamp, divider and pull-up stubs keep
  their own drops.
- A Button of several rows is drawn as one switch per row: `splitButtonRows`
  (`buttonRows.ts`) splits it inside `PhysicalAssemblyDiagram` and wherever
  the workspace sizes the sheet, and maps a row back to its Button for
  selection. The manifest, pin tables and device count keep the one item.
- A peripheral title is centred on its picture and has to stay inside the
  column slot (`PERIPHERAL_RENDER_W` + `PERIPHERAL_GAP`). Catalogue labels run
  past that on one line, so `fitPartTitle` wraps them to two lines at the
  measured Inter 16px advances, and the gap is wide enough that the longer
  line of the widest label still clears its neighbour. The caption above a
  title (line-in, shared pads, XLR) moves up with the wrap. Output cards use
  the same fitter against the card width, with the subtitle left under the
  title. `physicalDiagramLayout.test.ts` places the longest catalogue labels
  in adjacent columns and refuses an overlap.
- On the Build Diagram, a microphone is an ordinary peripheral row item, not a
  bespoke top-of-sheet slot: `itemLayouts` (`physicalDiagramLayout.ts`) dropped
  the `mic-input` carve-out and the
  `MicrophoneGraphic`/`microphoneTerminalPoint`/`MICROPHONE_PAD_*` machinery in
  `PhysicalAssemblyDiagram.tsx` is gone, because all three catalogued mics
  (INMP441, ICS-43434, generic I2S MEMS) are six-pad rows along the bottom edge
  like every other module — the bespoke slot only ever bought a pad *column* for
  free routing, and reading pads from the manifest's measured `pads`
  makes that unnecessary. A microphone's channel-select pad (`L/R`/`LR`/`SEL`,
  tied to ground to pick the left channel, which is the app's default) carries
  no GPIO, so it isn't one of the item's connections: `micChannelSelectPadIndex`
  finds it by label the same way `POWER_PAD_LABELS`/`GROUND_PAD_LABELS` find
  supply/ground, and it draws with the plain GND symbol (one net, one symbol,
  per the common-net rule) but a longer stub — `CHANNEL_SELECT_STUB_DROP` — so
  its "GND (LEFT)" caption doesn't overprint the plain GND label beside it.
  Because that stub sits deeper than the ordinary VCC/GND ones,
  `peripheralLaneBase(rowItems)` replaces the old flat `PERIPHERAL_LANE_BASE`
  constant wherever a row's first control lane is placed — a row is deepened
  only when one of its own items actually carries a channel-select pad, priced
  per row rather than sheet-wide. Right-side control wires no longer interleave
  with the bus (output) wires in `rightLaneSlots`/`assignControlCorridors`: they
  now rank strictly after every bus wire, offset by at least
  `CONTROL_CORRIDOR_MIN_SLOT` (5), because a bus wire's corridor stops around
  y~520 while a control wire keeps descending through the module lanes and
  through the USB block's x=291 boundary — interleaved, a right-rail control pin
  sitting above every output pin could take slot 0 and cut straight through it.
- The Build Diagram draws a part from its manifest alone: pad points
  (`pads`), hole radius (`padHoleRadiusPx`) and supply (`supplyRail`, plus
  `powerPadLabel` when the usual supply names pick the wrong pad) are written in
  the part's overlay, never in `physicalDiagramLayout.ts`. `supplyRail: 'none'`
  means no supply pad is drawn. With no `supplyRail`, a declared
  `facts.supplyVoltage` (4.5 V and up is 5 V) and then the printed pad label
  decide, so a part must not rely on a per-kind or per-id rule in code.
  The one exception is a divider read against its reader's reference: a
  Potentiometer and a Joystick's axes take the rail of whatever reads the wiper
  (`potSupplyVolts` in `hardwareManifest.ts`: an external ADC's rail, else
  `boardLogicVolts`, 5 V on AVR), ahead of their manifest's `supplyRail`, which
  is written for a 3.3 V controller. The connection table's power row follows
  the same fact.
  `legacyPadEquivalence.test.ts` holds every bundled part to the numbers the
  retired tables produced; do not regenerate its fixture from current code.
- A pad on the Build Diagram is coloured at its drilled hole, not at a fixed
  dot: `peripheralPadRadius` (`physicalDiagramLayout.ts`) looks up
  the manifest's `padHoleRadiusPx` — each part's hole radius measured in its own
  render's pixels, from the hole's transparency — and scales it by the same
  `fittedRenderBox` factor `peripheralPadPoint` already uses to place the pad,
  so the colour fills the hole without painting over the plated ring around it;
  a part with no measured hole falls back to `DEFAULT_PAD_HOLE_RADIUS`.
  `fittedRenderBox` itself was factored out of `peripheralPadPoint` so both
  functions derive one `preserveAspectRatio="meet"` fitted box from a part's
  render instead of two. The old hand-guessed
  `PAD_X_RATIOS_SD_5V`/`PAD_X_RATIOS_SD_3V3` spreads (assuming every SD card was
  a 400x690 picture) are gone; both microSD boards now have real
  `pads` measured from their drilled holes, and the UDA1334A
  and `st7789v-xpt2046-touch-240x320` rows were re-measured after their renders
  changed shape (504x324 and 651x1169 respectively) — the old tables assumed the
  prior render's dimensions and put every pad tens of pixels off.
  `src/components/BuildDiagram/__tests__/padGeometry.test.ts` is the invariant:
  every part with `pads` must also have a `padHoleRadiusPx`
  entry (`peripheralPadRadius` must not fall back to the default), or a small
  board's rings get painted over.
- **Wires between two parts.** A part's line on a GPIO expander or an external
  ADC is drawn as a wire from the part's pad to the provider's. So are the SDA
  and SCL of a part on an I2C multiplexer channel, to the pads the chip names
  SD<n> and SC<n> (`i2cMultiplexerChannelPinLabels`): `partLineOrders` walks
  the part with its `i2cBus` dropped so the pair has its place. An I2C part's
  `supported` asks `hasI2cPair`, never for the two pin uses, or a part on a
  channel is listed as not wired.
  - `buildHardwareManifest` records each such line on the part's item as
    `providerLines` (`attachProviderLines`): the property, the chip pin and
    its name, and the line's `order` among all the part's lines. Only a sound
    reference is recorded. The same pass sets `signalOrder` on the lines the
    part still has on the controller. A pad found by position must read it
    (`padIndexForLine`), never the index in `item.pins`: a line on a provider
    is not in `pins`, so a joystick with VRx on an ADC drew its VRy wire to
    the VRx pad.
  - `providerLinks` (`physicalDiagramLayout.ts`) turns them into wires. The
    provider's pad is the one its part prints with the chip's own name for the
    pin (GPA3, P5, A0), matched without case. A provider part that prints no
    such pad gets no wire, and its facts still list the line: write those
    names in `pinLabelsLeftToRight` when adding an expander or ADC part.
  - `assignProviderLanes` (`wireRouting.ts`) gives each wire a lane below its
    row's control lanes, counted into the row's height by `itemLayouts`. Its
    horizontal run crosses no control wire; where it climbs to a pad it hops
    the control lanes passing under that pad, and earlier wires of its own
    kind (`withWireJumps`). Some crossing is topological: both ends are pads
    on a row's bottom edge and a pad between them may be wired to the
    controller.
  - A wire whose parts are in different rows changes rows in a corridor of
    its own right of the third column (`PROVIDER_CORRIDOR_X`), and
    `physicalDiagramFrame` widens the sheet for them. The lane order within a
    row (wires that stay, then those leaving upwards inner corridor first,
    then those leaving downwards outer corridor first) is what keeps two of
    these wires from crossing at the corridors; `providerWires.test.ts` holds
    it.
  - Each wire is also a row in the connection table, from the provider.
  - There is no local SVG rasteriser. To see the sheet, drive the dev server
    with the repo's Playwright: register test provider parts in the page, set
    the graph, open Build Diagram, and screenshot the sheet's SVG at 2x.
- A Build Diagram wire's hover tooltip names the pad printed on the *part*, not
  the controller's use label for that pin: `connection.useLabel` speaks for the
  controller (the ESP32 drives I2S data *out*), so an amplifier's data wire read
  "I2S DOUT" over a pad silkscreened DIN. `PhysicalAssemblyDiagram.tsx` now
  resolves `peripheralPadLabel(layout.item, padIndex)` and prefers it —
  `${connection.pinLabel} · ${layout.item.title} ${padName}` (e.g. "GPIO16 ·
  MAX98357A I2S amplifier DIN") — falling back to the old `pinLabel · useLabel`
  shape only when the pad carries no printed label.
  `BuildDiagramWorkspace.test.tsx` asserts both that a wire's tip matches the
  part's pad name exactly (`^GPIO\s?4 · Button SIG$`) and that the amplifier
  case never reads DOUT.
- A chip photo on the Build Diagram must be scaled and placed *from the same
  measured leg pitch the wiring terminals are cut to*, never fitted into an
  independently hand-typed box. The level shifter's render and pad positions
  come from its catalogue part (`levelShifterFor`: manifest `render` and `pads`),
  so the photographed leg pitch and the terminal rows share one source, the same
  discipline manifest `pads` apply to module pads.
- Put each LED data resistor after the 74AHCT125 output and next to the LED
  DIN terminal. The short resistor-to-DIN lead represents required physical
  placement; putting the resistor beside the controller or shifter can leave
  the long cable unterminated and reduce its damping effect.
- Show local GND and +5V net symbols on every LED output card. These identify
  the panel power terminals while the detailed fused feed routes remain in the
  power section.
- Build Diagram wire hover (`src/components/BuildDiagram/wireHover.tsx`) blooms
  a wire's visible stroke and names its connection without a React re-render on
  every pointer move. A drawn wire is 3-10 units wide and usually viewed zoomed
  out, so `HoverWire` pairs the visible `path` with a wider transparent twin
  (`wireHitArea`, marked `data-pan-background` so dragging it still pans the
  sheet) inside one `<g>`, and CSS `:hover` on that group alone drives the glow
  — no state, no listener. `WireBloomFilter`'s region is declared in
  `userSpaceOnUse` units rather than the default bounding-box units, because
  most wires are straight horizontal/vertical runs whose bbox has zero height or
  width, which would make a bbox-relative filter region collapse to nothing and
  the hovered wire disappear instead of glow. `WireTooltip` is portalled to
  `document.body` rather than drawn inside the diagram's own SVG coordinates,
  since that surface is pan/zoom-transformed and an in-place tooltip would
  shrink with zoom and clip at the viewport edge.

## Matrix wiring order

- One rule says which LED a grid cell is: `matrixLedIndex(x, y, width, height,
  { serpentine, startCorner, firstRun })` in `src/state/output/xyLayout.ts`.
  LED 0 sits in `startCorner`, the first run leaves it along a row
  (`horizontal`) or a column (`vertical`), runs stack away from that corner,
  and `serpentine` turns every odd run round. Top-left by rows is the order
  every output had before the two properties existed, so their defaults need
  no migration and a graph at defaults generates the same C++ byte for byte
  (`matrixWiringCodegen.test.ts`).
- Read the properties only through `matrixWiringFromProps`, and ask
  `matrixWiringApplies` whether the output chooses a corner at all. The two
  properties belong to the LED matrix form in its `matrix` and `panels`
  layouts. In `panels` they describe each panel's own wiring and are applied
  after `tileRotations`, exactly as `serpentine` is, so they describe the
  panel as bought and rotation describes how it was mounted. A `custom` map,
  a HUB75 panel, a string, a ring and a corkscrew ignore them, and their
  controls are hidden there (`isPropertyEnabled`).
- Firmware never gets a formula. `buildXYTable` bakes the rule into the
  `_xytable` PROGMEM table the graph sketch, show sketch, player sketch and
  wiring diagnostic already index through `XY()`, so a new order costs no new
  C++ and leaves no branch for a combination the graph does not use. Only
  plain row-major returns `null` and keeps the memmove path. The live-stream
  packet builder (`src/utils/adalight.ts`) calls `matrixLedIndex` directly,
  because the receiver sketch has no `XY()`.
- The Build Diagram does not restate the rule either. `chainEntry` reads the
  finished table back for the cell holding the first LED of a stretch of the
  chain and the step to the next one, and the manifest stores it as the
  `dataIn` fact (one per lane on a split chain). `MatrixDataEntry` in
  `PeripheralGraphics.tsx` rings that LED on the card's sample grid and draws
  the first run from it, so a rotated first panel or a custom map is pictured
  where it really starts. A plain matrix also gets its whole order traced
  through the four-by-four sample by `matrixLedIndex`. The DIN terminal stays
  on the card's left edge: it is where the wire meets the card, not where the
  pad is on the panel.
- Data lanes are cut on whole runs: rows, or columns when the first run is
  vertical (`dataLaneRunsAreColumns` in `dataLanes.ts`).

## Positioned strings on the output card

- A positioned string (`stripLayout: 'positions'`) reaches the Build Diagram
  as facts on its manifest item: `positions`, `positionCanvas`,
  `positionsMmPerUnit`, `spanMm` and `closestLedSpacingMm`, built in
  `buildMatrixOutputItem` from `stringPositions.ts`. The card decides its
  height from `outputIsSingleRow(item)`, not from `facts.form`, so a
  positioned string gets the full card and `PositionedString` draws the
  polyline fitted by `positionedStringPoints`. Add a new layout by adding
  facts and a graphic; never by teaching the card about output properties.
- The catenary's millimetre scale comes from the tape (`ledCount × pitchMm`
  over the arc), so `positionsMmPerUnit` is ignored for it; a custom list uses
  the property. Keep the scale beside the points in `stringPositions.ts`,
  which stays import-free. See [segment networks](../../design/segment-networks.md).

## Runtime part catalogue

`PART_CATALOGUE` in `src/build/parts/partCatalogue.ts` is a registry: the
bundled parts first, then whatever `registerParts(manifests, origin)` adds (a
save's embedded manifests, a package from the signed index). Only a manifest
that `validatePartManifest` calls `ok` is added. A registered part never
replaces a bundled one; a higher revision replaces an earlier downloaded one.
`catalogueVersion()` moves on every change (a direct write to `PART_CATALOGUE`
counts, which is how tests add fixture parts), `subscribeCatalogue` announces
it and `partOrigin(id)` says where a part came from.

- Never cache a value derived from the catalogue at module load. Read it when
  asked or wrap it in `memoByCatalogue`. `PART_OPTIONS` rows, `inputPartEntries()`
  and `powerConverterPartIds()` already do.
- A component that reads the catalogue while rendering, outside a hook that
  already depends on the graph, calls `usePartCatalogueVersion()`; a `useMemo`
  that reads it lists the version as a dependency.
- A registered part gets an option row per usable type (label, `copy.summary`,
  `copy.wiringNote`) and, for a type with an input row, a shelf row built from
  the type's default row and the manifest's own footprint and silkscreen.
  Fixture types list modules through `partOptionsFor`, so they need no row.
- Option rows of the types in `catalogueTypeOptions` (`partOptions.ts`) are their bundled
  manifests, in `bundledPartsForType` order: label is `copy.optionLabel` (the short menu
  name; `label` when absent), then `copy.summary` and `copy.wiringNote`. `copy.optionOrder`
  fixes a bundled part's place and so the type's default (first) row; a registered part
  always follows the bundled ones, whatever its `optionOrder`, so it cannot become the
  default. `catalogueOptionRows.test.ts` pins the rows against a frozen copy of the old literals.
- Input shelf rows for the types in `CATALOGUED_INPUT_TYPES` (`hardwarePartCatalog.ts`) are
  one per part: the manifest's `label`, `copy.hint` or `copy.summary` and `dimensionsMm`, with
  the type supplying signal port, data type and pins (read from the part's own `interface` where
  it differs). The type's default part keeps the type's layout id; others are `<id>-<part id>`.
  `useBenchParts` never draws a node that names a part as another part: no entry, no picture.
  `partRenderForNodeType` follows the same rule; only the button bank, potentiometer and encoder
  module (no catalogue entry) keep a bundled picture.
- **A load that is not a node is an accessory part with its own plan file.** A Power Switch's
  or PWM Driver's plain LED strips are the `strips` list (`PwmStripSetting`: `partId`,
  `lengthM`, and on a driver only `firstChannel` and `poweredBy`), normalised by
  `pwmStripSettings` and placed on channels by `pwmStrips`: a switch's strips fill its
  channels in list order, a driver's each start at their own `firstChannel`. Their findings
  are `pwmStripIssues` (one list, each issue numbered by strip), read by both Graph Health
  (`pwmStripValidationIssues`) and `planPwmLoads`, as the protected switch's are by
  `protectedSwitchPlan.ts`. On a switch a colour strip must come first (the RGB load is
  channels 1 to 3) and every strip shares one rail; on a driver no two strips may share a
  channel. `PWM_STRIP_NODE_TYPES` is the one list of nodes that can name a strip; a manifest
  kind maps back to its node type in `pwmLoadPlan.ts`, which rebuilds the node's properties
  from the item's parallel `strip*` facts. A PWM Driver's outputs are logic level, so its
  strips have no board current or voltage limit: the plan names a MOSFET a lead per strip
  (`pwmDriverMosfetAdvice`, twice the heaviest lead's current and the rail), and the sheet
  caption (`stripLeads`) stays one line for five leads, then counts strips and gates. The list
  is edited in `PwmStripsField`; `LIST_EDITOR_FIELDS` (`partFields.ts`) keeps it out of the
  generic canvas rows. An accessory part is filed under its node's type
  with `accessoryBlocks`, kept out of the board menu by `isOffered` in `partOptions.ts`, and
  named in `ACCESSORY_PART_PROPERTIES` (`signedParts.ts`) so a save carries it. A module that
  both `powerSwitch.ts` and the strip code need goes in `pwmLedLoad.ts`, which imports
  `powerSwitch.ts` and never the reverse.
  A strip has its own off-bench supply unless a bench supply is named
  (`pwmStripSupplyId`: the node's `poweredBy` on a switch, the strip's own on a
  driver; `stripSupplyFor`, no fallback to the first supply, unlike an LED
  output's `supplyForLoad`). A named supply's voltage is checked per strip
  (`pwmStripSupplyVoltageIssue`, blocks); its current once per supply across
  the bench (`benchStripDraws`, `pwmStripsSupplyCurrentIssue`, warns when the
  strips alone pass the rating). The draw is carried: `SupplySegment.stripMa`
  takes it off the rating the LEDs and their default cap get, the plan's owned
  zone gets `stripLoadMa` (not on the trunk: each strip has its own fused lead
  at the supply terminal) and the converters' source check adds it
  (`stripDrawsBySupply`). Per-lead draw comes from
  `pwmLedLoadChannelWatts` (the part's `channelWattsPerMeter`, else an even
  share); `channelAmps` is the heaviest lead, the supply reads `wattsPerMeter`.
- **`touch` is a pin capability, never assumed.** `boardPins({ touch })` lists the chip's own
  touch pads (ESP32, S2, S3 only); `pinSupports` and `pinCan` answer false for a pin with no
  capability list, unlike the digital roles. A Touch Button part carries `touchSensor` (a
  module, any pin) or `touchElectrode` (a bare pad, a touch pin): `touchButtonTransport` is
  the one question, and the shelf row, `PART_PIN_PLANS.requestsFor`, `gpioRequirementForProperty`
  and the Build Diagram (one wire, no supply, no ground) all ask it. In a sketch, setup lines
  are kept as a set and file-scope helpers are deduplicated by whole string, so
  `nativeTouchCpp` emits one whole line per pad and one shared macro block; a bare `{` or
  `#if` line would be dropped for the second pad. An input's `helpers` reach a normal sketch
  only for the types `controlInput` names in `src/nodes/input/codegen.ts`.
- A Button, Potentiometer or Encoder node names one part or none. None is the generic module
  (`uncataloguedDefault` in `partOptions.ts`, pads in `UNCATALOGUED_PADS`), and every reader
  must keep working with a `null` spec. A named part changes how the pin is read, never the
  node's ports: `buttonRead` (a normally closed contact inverts; a module output drops the
  row's pull-up) and `potPositionCpp` (a log taper is undone, so the value stays the knob's
  position and matches the preview slider). A Button's rows are all the node's one part. A
  bare contact's manifest sets `supplyRail: none`; its ground wire lands on COM, which only a
  `button-input` item reads as ground, because a relay's COM is a load terminal.
- A lit button carries a `lamp` block beside its `button` block, only on a bare contact with
  `supplyRail: none`, so the part still has one supply wire: the lamp's. The lamp is always on
  and no pin drives it. `lampFeed` (`src/build/parts/manifest/lampBlock.ts`) is the one rule
  for how it is fed, and the validator refuses a lamp it cannot feed. A `rated` lamp takes the
  highest rail not above its rating, so a 6 V lamp runs dim on 5 V rather than burning on
  12 V. A `bare-led` runs from 5 V through the smallest resistor in `LAMP_SERIES_OHMS`, the
  values the diagram has a picture of, so the drawn colour bands are the value to fit. The
  item's `lampCount` fact (one lamp per row) is what the diagram (`lampTerminals`,
  `lampResistor`), the connection table, the BOM and the plan's sentence
  (`buttonLampPlan.ts`) read. The lamp's minus pad is never the contact's ground pad. Lamp
  current is not in the power cap, like any other module's draw; the plan states it.
- SDCard, RtcModule, DFPlayerOutput, DmxTransceiver and MidiInterface read their parts' facts
  from the `sdCard`, `rtc`, `uartPlayer`, `rs485` and `midiDin` blocks, through
  `sdCardSpec`, `rtcSpec`, `uartPlayerSpec`, `rs485Spec` and `midiDinSpec` (a missing id is the
  default part, an unknown id is `null` and the manifest item is `unknownPartItem`). These blocks
  exist only in overlays: `import-part-assets.py` lets an overlay carry them because no
  `part.json` does, and refuses one that part.json also carries. `hardwareManifest.ts` reads the
  node's own `partId`, never the type's default id; the receive-divider rule for DMX follows the
  block's `rxLogicVolts`. The chip-selected code stays code: the DFPlayer frame, MIDI baud 31250
  and the DS3231 register driver (its 0x68 is in `rtcCpp.ts`, and the block's `i2cAddress` must
  equal it, which `storageCommsBlocks.test.ts` pins). Their shelf entries in `FIXTURE_PARTS` are
  still one literal per bundled part (X4).
- A block the repo authors itself (`motionSensor`, `keypad`, `irReceiver`) lives in the part's
  overlay, not its `part.json`: `OVERLAY_BLOCKS` in `import-part-assets.py` lets an overlay carry
  it, validates its shape and refuses one `part.json` also carries. A keypad's block is also
  checked across its fields (`keypadBlockIssue`, one rule for the validator and the reader), and
  the type derives its row and column pins, its outputs (`partDerivedOutputs`, which a node keeps
  as saved for an unknown part) and its scan helper from it; the library's pin and output
  superset is bounded by `KEYPAD_MAX_ROWS` and `KEYPAD_MAX_COLUMNS`, as a relay's is by
  `MAX_RELAY_CHANNELS`.
- A colour panel whose part is unknown has no controller: `tftControllerForProps` returns null
  (a missing `partId` is the default panel), firmware readers use `requireTftController` (the
  unresolved-part gate holds the node first), and `mountedPanelGeometry` returns null so the
  panel mounts no design. Nothing substitutes ST7789 silicon.
- `FIXTURE_PARTS`, node defaults and `PROPERTY_META` address options read named
  bundled ids, which are never replaced, so they stay constants.
- Tests add parts with `registerParts` and call `resetRegisteredPartsForTests`
  after. A type is closed to downloads until its `downloadable` flag flips, so a
  test of the downloaded rules opens the type it uses and restores it.

## Adding a part, adding a block, and the load and uninstall rules

- **Add a part.** Measured facts come from the Blender asset's `part.json`; everything else is
  the repository overlay `src/build/parts/overlays/<part-id>.json` (see
  [hardware asset import](../hardware-asset-import.md)). Run
  `python scripts/assets/import-part-assets.py "<Parts folder>" --only <part-id>` to regenerate
  `partCatalogueData.ts` and the render, never a whole re-encode, then commit only the importer's
  output. Give the part `verification: reviewed`, or `bench` only with a recorded run. Do not add
  the id to any code list: `downloadableTypes.test.ts` fails when a bundled part of an open type
  differs from a fresh-id copy.
- **Add a block** (a new facts record a type reads, such as `motionSensor`). Touch all of:
  its spec and validator in `manifest/blockSpecs.ts`, the field-name list in `OVERLAY_BLOCKS` in
  `import-part-assets.py` (a block `part.json` cannot carry), the optional field on
  `PartCatalogueEntry` and its reader, the type's `block` in `partTypes.ts` (and its
  `downloadable` flag once no branch on a bundled id remains), and a case in
  `downloadableTypes.test.ts`. A block read must return `null` for an unknown part, never a
  default.
- **LED products are the `ledOutput` block, stamped, not read.** An LED output's optional `partId`
  (empty is Custom) stamps the part's facts into the node's own properties
  (`state/output/ledProduct.ts`); the node stays the evaluated truth. Locked while a part is
  named: `chipset`, a fixed `ledCount`, a grid's `width`/`height` (tile size times the node's
  tile count), HUB75 `hub75WideScan`, and a stated `wiring`. Editable: `colorOrder` and a cuttable
  `ledCount` (clamped to `maxCount`, snapped to `cutEvery`). Changing `form` to one the part does
  not fit, or Make custom, detaches it. Every edit and `normalizeLoadedGraph` re-stamp, so any new
  locked key must be added to `ledProductFacts` and `lockedLedKeys` together. A part's
  `part.json` still says `ledLayout`; the importer folds it into `ledOutput` (a strip's pictured
  `count` is dropped, the overlay gives `maxCount`). A fixed-count strip whose LEDs are not in a
  line (the NeoPixel Jewel) carries `positions` (canvas, `mmPerUnit`, one point per LED in wiring
  order); it stamps the positioned-string keys (`stripLayout`, `positions` and the canvas) and
  locks them, so the preview, sketch and Build Diagram read the layout the existing way. `fullWhiteMa` is the datasheet maximum and
  every value needs a source in `sources`.
- **An LED output part is an LED product or one accessory.** `MatrixOutput` is open to downloads
  (`downloadable: true`). The data link (`pixelDataExtender`) and the Board's level shifter
  (`levelShifter`) are also filed under it, for the shelf and for the selects that name them, but
  `PartTypeDefinition.accessoryBlocks` makes a part carry `ledOutput` or exactly one accessory block,
  never both and never none. The LED product picker, `ledProducts()`, the option rows and the shelf's
  product rows all key on `ledOutput`, so an accessory is never offered as an LED product; help lists
  data links and level shifters apart from the products (`accessoryHelpEntries`). The registry test
  proves a fresh-id copy of each LED product through `stampLedProduct`, and each accessory through
  the select that names it.
- **A level shifter's fixed pins are block facts.** `tieHighPads` and `tieLowPads` name pads the
  board holds at VCC or ground (the 74HCT245's DIR, and inputs the datasheet says must not
  float). A chip with fewer outputs than channels also grounds each spare channel's input and
  any /OE no used channel shares. `levelShifterChipTies` lists a chip's tied pads; the sheet draws
  a stub and the connection list a row for each, and channels that share one /OE get one enable
  stub and row. Never branch on the device name for wiring.
- **A supply part is read, and stamped only as a fallback.** A `PowerSupply` with a `partId`
  naming a `powerSupply` block is rated by the block (`powerSupplyRating`), not by its
  `voltage`/`ratedCurrentA`; the shelf stamps the same figures so a part later missing still
  plans sanely. An empty `partId` is the user's own supply (`uncataloguedDefault`), never the
  first option. The Build Diagram's supply drawing keys on `ownedSupply.partId` and the block's
  `terminalPositions`; a supply part without them falls back to the generic drawing.
- **A downloaded part never borrows a bundled render.** `partRenderSrc` returns the verified
  bytes for the revision registered now, or `null` and the placeholder. Never fall back to the
  type's default part's picture, and never draw a node that names a part as another part.
- **Load a workspace with `loadWorkspaceAfterParts`**, never bare `loadGraph`, from every entry
  point that has a save's `parts`: it registers
  embedded envelopes first and drops a superseded load. A share link too long for envelopes
  carries `{ revision }` only; resolve with `PartsLibrary.resolveReferenced` before loading.
- **Uninstall is refused while a part is in use.** `PartsLibrary.uninstall(partId, { inUse })`
  takes `partIdsInUse()` (`graphStore`): every open project's graphs, undo/redo history and the
  copy clipboard. Extend that function when a new place can hold a node; do not delete a part a
  node still names. See [part packages](../../design/part-packages.md#uninstall).

## Saves carry their parts

A workspace has an optional `parts` map (`src/build/parts/savedParts.ts`): `{ [partId]: { revision, envelope? } }`, written by `captureWorkspace`. Only a downloaded part carries its signed envelope; bundled parts list a revision only. On load, `registerEmbeddedParts` (`signedParts.ts`) verifies each envelope against the trusted keys and registers it as `downloaded` before the graph loads; an unsigned, tampered, unknown-key or wrong-id copy never registers and its node stays held. Pattern files carry no part nodes (hardware nodes are group-excluded). `SAVE_FORMAT_VERSION` stays 1: the field is optional and an older app ignores it.
