# Hardware and the Build Diagram

Traps and rules for pins, buses, boards, peripheral parts and the Build Diagram. Per-part behaviour contracts live in [hardware model](../../architecture/hardware-model.md); Build Diagram design is in [build diagram](../../architecture/build-diagram.md); parts-system rules are in [parts library](../../design/parts-library.md). Record implementation traps here, not product description.

## Pins and boards

- A pin property holds a board GPIO number, or the reserved
  `{ part: <nodeId>, pin: <number> }` for a pin on another part (a GPIO expander);
  an I2C node may carry `i2cBus`, absent for the board's bus or
  `{ part, channel }` for a multiplexer channel. The shapes and guards live in
  `src/build/parts/partReferences.ts`; v1.0.0 resolves neither, so a later release
  adds expanders and muxes without a save migration
  ([plan](../../design/parts-library.md#pins-and-buses-on-other-parts)).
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
- Check the render's header layout against the maker's pinout before giving it a `CONTROLLER_SPECS` entry, and a clone's pitch and pad count against a component-side photo. Interior pads are their own anchors (`inner-N`); a board with more than two columns names extra columns through `railAnchorPoints`' prefix argument. Derive `imageWidthMm` as 800 / (pad pitch in source px / pitch in mm). Sample the render's alpha at each pad centre: it must sit in a see-through hole, whose area-equivalent radius is `holeRadiusPx`. In a Blender generator, name nothing after a USB receptacle that is not part of it: the rebuild groups every object whose name starts with the receptacle's prefix.
- A picture whose pads are in place but whose labels are wrong stays on the generic schematic (a wire to a mislabelled pad misleads). A picture with right labels but a slightly offset header keeps its render with a caveat. The render gates name any board that falls back into the first state.
- Check a clone's rail order against a component-side photo; pinout images are often of the underside, which reverses both rails. Supply pads sit beside the USB connector on every catalogue board. Read a mechanical drawing's dimension against what it points at (the D1 Mini's 20.4 mm is its mounting holes; the rails are 22.86 mm apart).
- Number a board's pins the way its own core does, with a `boardGpio.ts` table per core (nRF52840 DK uses port numbers; Feather and XIAO use D numbers). List analog pins in A-number order for `analogLabels`. Generate pin maps from the component side, USB at the bottom.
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
- Sparkle Motion (`adafruit-sparkle-motion`) and Mini (`adafruit-sparkle-motion-mini`) are ESP32-MINI-1 boards on `esp32:esp32:esp32`. STEMMA QT is SDA 14 / SCL 13 on the full board (21 and 22 are LED outputs) and SDA 19 / SCL 22 on the Mini. The full board's GPIO9 and GPIO10 are Serial1 pads, so `boardPinTable` keeps a pin the profile exposes even where the generic table calls GPIO6-11 flash. Neither has a render (generic schematic). The onboard ICS-43434 and the full board's IR receiver are reserved.
- A DFPlayer Mini is one UART-controlled player, not a second music-sync decoder. `DFPlayerOutput` owns controller RX, controller TX and an active-low BUSY input. Preview Playing follows the requested Play level; firmware replaces it with the BUSY pin. Commands go out one at a time, 100 ms apart, after a 1 s card start. Classic ESP32 and S3 open UART2 so a presence sensor can keep UART1; S2, C3, C6 and H2 have only UART1, and the UART allocator refuses a presence sensor there. Find the family with `targetFamilyFromFqbn`, not a search for `esp32s2` in the FQBN (`lolin_s2_mini` is an S2 and shares UART1 with a presence sensor). Speaker mode uses SPK1/SPK2; Line Out lets DAC_L/DAC_R feed a power amplifier. Only the normal sketch generator emits it.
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
- A relay's load kind, leakage and isolation (the `relay` block) are Build Diagram facts and inspector rows, never a graph-health error, because the switched load is not a node. Contract: [hardware model](../../architecture/hardware-model.md#switching-outputs). Signal pads use `channelInputLabels` (CTR1, CTR2 on the Seeed Grove `seeed-grove-2ch-ssr`), not left-to-right header order and not IN1/IN2. Channels the module lacks are hidden by `relayChannelPropertyEnabled`.
- **Mains supply banks (experimental):** every rule lives in `build/power/mainsBanks.ts` (`planMainsBanks`); Graph Health, the plan, the sheet and the exports read it, so add a rule there, never in one view. Rules and figures: [switched supply banks](../../design/power-model.md#ac-side-switched-supply-banks). Traps:
  - `switchedBy` is a channel reference (`<nodeId>#<n>`, or a `Contactor`'s bare id; `channelRef` and `parseChannelRef` in `state/peripherals/contactor.ts`). A `Contactor` is hardware-only with no firmware; its `coilDriver` names a relay or Power Switch channel the same way.
  - Figures come only from the catalogue (`powerSupply.acInput`, `mainsSwitch`, `contactor`). A missing figure is `null`, shown as unknown and warned, never a pass.
  - The manifest carries the plan as `manifest.mains` and copies each switch's caption into item facts. The sheet labels a switch's mains terminals (`mainsTerminalPoints`, from `mainsSwitch.terminalPositions`) and draws no conductor from them. A contactor's A1 and A2 get short labelled leads and no controller ground (`peripheralHasGround`). Every mains row or caption carries `MAINS_WIRING_STATEMENT`.
  - A relay module's `mainsVac`, `breakerA` and `breakerCurve` show only once a supply names one of its channels. A panel SSR's control ground prints `A2-`, which is in the ground pad names and is the relay item's `groundTerminal` fact.
- A four-wire PWM fan is one bidirectional device, not an output plus a sensor. `CoolingFanOutput` owns an active-high PWM GPIO and an open-collector tachometer GPIO with pull-up. Its part metadata carries PWM frequency and pulses per revolution, so preview, firmware, manifest and diagram restate neither. ESP32 firmware latches PWM low before output mode, counts falling tach edges in an ISR and publishes RPM from a timed pulse window. Keep board gating beside both deploy validation and Graph Health, and keep the browser RPM an estimate.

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
- A chip pin a stock board never brings out is `boardLacksPad`
  (`boardPinPolicy.ts`): its pin review (`pinSafety`) does not name it and its
  pin map has no available pad with that GPIO, which is what the Build Diagram
  draws as NOT ON BOARD. `boardPinTable` moves it to the caution list with no
  capabilities, so the picker stops offering it, and `exactBoardPinFindings`
  reports a saved pin on it as a warning without moving it (saves keep their
  pins). A pin either record names keeps that record's verdict; a profile with
  no pool or no pin map makes no claim. Pins a pin map omits but the board
  really has (bottom pads, aliases) need the map extended, not an exemption.
- Underside pads get a bottom-view render, not a note. The board's
  `controllerGeometry.ts` spec names it in `underside` (`<id>-bottom.webp`,
  imported from board.json's `underside.render` by `import-board-assets.py`),
  with each pad's point measured on it in the top render's pixel frame. Such a
  board sits at the slot's left edge and the view is drawn as an inset beside
  it only when a wire lands on one of its pads (`controllerUndersideInUse`).
  Its anchors are `under-<pin>` with `labelAlign: 'bottom'`, and the render
  gate lists them in `NOT_A_HOLE`. The Teensy 4.0 and 4.1 use it; the XIAO
  ESP32S3's four back pads still draw as NOT ON BOARD until it has a bottom
  render.
- An analog request in `assignPartPins` may also take the input-only ADC1
  pads (`useWithCaution` pins that read analog but cannot drive: a classic
  ESP32's GPIO34-39) after the pool, since the pool lists general-purpose
  pins only. ADC2 pads rank last for analog only while the radio may be on;
  pass `{ wifiRadio }` when the caller knows (`wifiRadioUsedIn`).
- A board's own SD slot is integrated hardware: `integratedPinsFor('SDCard', …)`
  recognises a card on all four slot pins (`CYD_SD_PINS`) and
  `integratedSdSlotForBoard` names them. The CYD wires the slot and the panel
  to separate SPI buses, and the generated sketch drives one, so they cannot
  run together yet (`spi-split-bus`).
- Hardware soldered to the controller is stated once in `integratedBoardHardware.ts` and read by `selectBoardProfile` (materializes the fitted panel and Touch node; idempotent, scoped to the board being changed, adopts a panel already wired to the same fixed pinout instead of duplicating it) and `pinRetarget`'s `ownedNow` (claimed, never moved). A line tied off-GPIO is `NO_PIN` (255); `pinPropertyIsUnwired` names the only properties that may carry it, and `collectPinUses` exempts it. An OLED reset has no exemption. `boardPinSafetyOverrides.ts` supplies `pinSafety` for a board whose package has no `pinSafetySummary` (only the CYD), deriving the reserved half from the fitted wiring. `findExactBoardPinIssues` must ask `integratedPinsFor`, so a pin reserved for fitted hardware is not denied to it. `UNLISTED_SAFETY_IDS` (via `lacksPinAdvice`) counts a profile with no `pinSafety` as a gap, as well as one with an empty allowlist. Detail: [boards with hardware already on them](../../architecture/hardware-model.md#boards-with-hardware-already-on-them).
- `Board` is hidden on the graph canvas, so `PROPERTY_GROUPS` never renders for it. `BoardNodeBody.tsx` (Hardware tab) stands in and does not read that registry: add a Board property control there by hand, gated on the predicate the generator uses (`boardSupportsTelemetry` for telemetry) and read straight off the node, not through `controllerSettings` (durable policy). `reportTelemetry` is a bench control (off by default, ESP-only) because HW-11's display-budget bench reads it. `DeviceTelemetryCard` mounts beside the Output console so it travels into the docked Upload tab (`MatrixOutputDeployPopup.test.tsx`).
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
  Design: [stereo-vu-expansion](../../user/stereo-vu-meter.md#implementation-rules).
- Audio output chains follow the resolved physical source. The Hardware view
  places the power amplifier below its DAC or line-output player, then draws
  separate L/R speaker renders below the amplifier. These speakers are layout
  endpoints, not saved graph nodes; their render and footprint come from the
  imported `speaker-4ohm-3w-40mm` asset. The Build Diagram uses `fedByNodeId` from
  the manifest to reserve a shared column for the source and amplifier; labels
  are not identifiers. Analog wires resolve the catalogued output/input pads,
  preferring AGND/AUX-GND over a module's digital or supply ground; an amplifier with an AGND for each
  input has them all joined (`extraAnalogGroundPads`). Reserve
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

- Battery protection wiring separates cell terminals from protected output terminals, resolved from `powerTerminals` by role. Cell positive is `B+`, `+BAT` or `BAT+`; protected positive is `P+` or `OUT+` (else the cell positive: the 1S 10 A board has only `B+`, `B-`, `C-`, where `C-` is protected negative). A regulated `5V+` is not that pad. Cell negative is `B-`, `-BAT`, `BAT-` or `B0`; system ground is `P-` or `OUT-`. A combined power-and-balance pad gets one conductor, a separate balancer its own `B-` and `B+`, and a charger on the cell pads is not wired again from +BATT. `BatteryAssembly` mirrors the Samsung cell render (positive-left). Pack board titles wrap (`moduleTitleLines`), draw last over a halo, and `BATTERY_MODULE_ROW_PITCH` leaves room. Topology rules: [battery ground and fuses](../../design/power-model.md#lithium-battery-source).
- **Two VL53 sensors on one I2C bus leave 0x29 free.** All VL53L0X, VL53L1X and VL53L4CD wake at 0x29; assignable addresses 0x30 to 0x33 live in `distanceSensor.ts`. `distanceSensorBusIssues` refuses a shared pair where a sensor stays on 0x29, repeats an address, or lacks its own SHDN/XSHUT GPIO. `NO_PIN` on `xshutPin` is not a pin claim. The sketch holds every shutdown pin low, releases one, `init` at 0x29, `setAddress` before any other write, and re-drives the pin low if `init` fails. A fresh object assignment resets the driver to 0x29. `i2cDistanceBusPeers` pulls an unwired peer into the sketch. A single sensor keeps the original sequence.
- **An actively driven touch module is not a mechanical button.** `TouchButtonInput` (Seeed Grove, TTP223-BA6) is one exclusive digital input with no pull-up, powered from 3V3. Polarity comes from the `touchSensor` block through `touchButtonSpec`; normal codegen and the control graph both emit through `controlInputCpp`. Its pin order `SIG, NC, VCC, GND` is locked (rotate the photographed edge, do not mirror).
- A hardware option the generator cannot honestly build is not offered. `micModules()` (`micModules.ts`, a thin read of the catalogue) is the one list of I2S MEMS microphones, and a module earns a row only with exactly one capture path: an app-owned `captureAdapter` or a FastLED `Config` factory plus `MicProfile`. The SPH0645LM4H uses `StudioSph0645Input` and is limited to classic ESP32 by `micSupportedForBoard`. The FastLED factory and profile are closed lists in `blockSpecs.ts` because they reach the sketch. Only the FastLED-native ESP32 and Teensy backends apply a `MicProfile`; the plain-I2S adapter on Pico/SAMD51/STM32 changes only the name and wiring picture, and the sketch says so in a comment. `PART_PIN_PROPERTY_ALIASES` maps `i2sWs`/`i2sSck`/`i2sSd` across each module's silkscreen names.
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
  [audio part expansion](../../design/audio-detectors-and-hardware.md#hardware-microphones-and-amplifiers).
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
- **IR receiver:** `IRRemoteInput` is a hardware-managed, root-owned signal node (`HARDWARE_MANAGED_SIGNAL_NODE_TYPES`, `HARDWARE_LIBRARY_HIDDEN_NODE_TYPES`) claiming one exclusive digital-input pin with no pull-up, because the module drives the line. User steps: [hardware workbench](../../user/hardware-workbench.md#add-an-ir-remote-receiver). Every IR combination is experimental in `docs/release/beta-support-matrix.md`.
  - **Modules.** The part's `irReceiver` block, read through `irReceiverSpec` (`irModules.ts`), is the one source; pin order decides (a KY-022 puts supply on the centre pin, a bare TSOP38238 puts ground there). An unset `partId` is `DEFAULT_IR_RECEIVER_PART_ID`; an unknown one is `null` and the node is held. A clone's outer-pin swap is a per-part `note`. KS0026 declares `supplyVoltage: 5`; `receiveDividerSource` (part) and `receiveDividerFitted` (board, from `boardLogicVolts`) decide the divider, written as the item's `receiveDivider` fact, which a hand-built test item must carry. A 5 V-logic board takes the line directly.
  - **Keys.** Outputs derive from `buttons` (`irRemoteOutputs`): one port per key, one GPIO, one `pin` use of kind `'ir-input'`. `normalizeLoadedGraph` unions stored `buttons` with handles its edges leave from (`irRemoteHandlesFromEdges`); a retained row keeps an empty `protocol`, which validation reports. `IR_REMOTE_LEARN_HANDLE` is an invitation and mints no key. Add, rename, remove and learn are one undo step each (`learnIrRemoteButton` moves pending Learn wires to the new key). Key bools are `n_<id>_button_<key>`; `once` drops repeat frames, `held` keeps them. The limit is 32 keys. `liveExamples.test.ts` keeps Learn and Add button sockets out of live examples.
  - **Registration** touches `nodeLibrary.ts`, `pinRetarget.ts` (`PART_PIN_PLANS.IRRemoteInput`) and `performanceDeck.ts` (`WIRING_KEYS`), deliberately not `busTopology.ts` (the default is already exclusive). See [registering a display](fixed-displays.md#registering-a-display).
  - **Preview.** `IRRemoteBody` presses through `hardwareInputStore`. The held-key simulator spaces frames 100 ms apart with false passes between, or a downstream rising-edge `StepValue` advances once.
  - **Learning** (`useIrLearnStore`) uploads `generateIrLearnSketch` with `cache: false`, captures a non-repeat `FLS_IR v=1` line and refuses an untrusted workspace before any flash.
  - **Library.** Arduino-IRremote is pinned at 4.7.1 (`IR_REMOTE_VERSION` / `_IRREMOTE_VERSION`); fbuild vendors tag `v4.7.1`, arduino-cli installs it, and `// FLS-IRREMOTE:` changes sketch bytes on a pin change. `irRemoteHeader` emits only the `DECODE_*` families the keys use. IRremote must precede `Audio.h` (ESP32-audioI2S pulls in `using namespace std`, which collides with IRremote's `void_t`); `irRemoteGenerators.test.ts` asserts it. Keep the IR header one includes entry (control graphs deduplicate by line) and put the capture class in globals after all library includes.
  - **Polling.** `irRemoteProjectEmission` (`irRemoteCpp.ts`) does one `FLS_IR_RECEIVER.decode()` in the `sample-ir` phase, shared by `cppGenerator.ts` and the show and player control graphs. Held repeats inherit the last frame's protocol/address/command for up to 250 ms. Firmware defers the next decode one false pass after a pulse so consecutive captures make separate rising edges. A full NEC command needs `len=68`; reject `len=64` rather than guess.
  - **ESP32-S3** uses the native RMT adapter (`irRmtReceiverCpp.ts`, Arduino-ESP32 3.x), selected by `FLS_IR_RECEIVER`: 1 MHz capture, 12 ms idle timeout, a four-frame ISR queue that drops the newest, a 48-bit raw buffer, repeat identity seeded for at most 250 ms, UNKNOWN noise discarded.
  - **Debug.** The saved `debug` checkbox adds `FLS_IR_DEBUG`, `FLS_IR_MATCH`, `FLS_IR_DECODE` and, on S3, `FLS_IR_CAPTURE`, `FLS_IR_RAW`, `FLS_IR_TIMINGS` at 115200 baud. Only counters run in the ISR.
  - **Validation** is one issue walk projected into `findDeployBlockingErrors` and Graph Health: second receiver, empty/invalid/duplicate/missing mappings, unsupported FQBN, bad Step Value domains. `irRemoteWorkflow.test.ts` holds the Power to Toggle and Up/Down/Reset to Step Value flows across all generators (the player route goes through Player Controls).
  - Compile evidence: [IR compile checks](../../reports/compile/boards-and-links.md#ir-remote-firmware-compile-checks) (`npm run gen:compile-fixtures -- ir`); the fbuild RP2040 leg fails on a boot2 assembler issue that is not a Studio bug.
- **Power switch and protected switch (experimental):** contracts in [hardware model](../../architecture/hardware-model.md#power-switch-powerswitchoutput). Traps:
  - Every view takes ports from `partDerivedInputs` (`src/build/parts/partPorts.ts`) and outputs from `partDerivedOutputs`. Every creation path must use both (the shelf once left a new eFuse with no outputs). A new part-derived node joins that helper rather than adding a ternary at each call site.
  - A property that changes ports (`loadType` RGB) needs the node's properties at every `partDerivedInputs` call. Per-channel readers go through `powerSwitchSeparateChannels` and `powerSwitchChannelDims`.
  - The switch takes no controller supply, so `peripheralPowerPadIndex` returns `null`. A module with no supply pad must say so rather than fall back to pad 0 (GND on the LR7843).
  - Find channel pins by printed letter (`mosfet.channelLabels` through `partPinLabelForProperty`). `mosfet.channelInputLabels` wins for pins and pads while ports keep the channel label. `GND1`, `GND2` pads are per-channel returns (`peripheralChannelGroundPadIndexes`); a repeated plain `GND` is one net.
  - A new field that decides emitted firmware must default, for older saves, to what the evaluator and emitter fall back to (`powerSwitchDims` once read a missing Level as 0 and turned every saved switch into PWM).
  - `powerSwitchPwmPlan` plans every dimmed channel in the sketch together; PWM frequency comes from `mosfet.pwmHz`.
  - eFuse: Level is neither port nor property on a part that cannot dim (`channelPorts`). Write the AD5171 with instruction byte 0x00 only: 0x80 blows its OTP fuses. Every rheostat code is a tolerance band (`protectedSwitchLimitAt`). A wire left on Fault or Power Good after a swap to a bare board reads `false`, and validation names it. A plan whose fixed pin answer covers only some keys must allocate the rest. 5 V boards (`fqbnHasFiveVoltLogic`) are refused.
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
- **Light, environment, distance, temperature and power-monitor sensors (experimental):** the per-part contracts are in [hardware model](../../architecture/hardware-model.md#sensors-and-inputs). Traps:
  - Choose a module from its one list or catalogue block (`lightSensorModules()`, `environmentSensor`, `distanceSensor`, `temperatureSensor`, `powerMonitor`); the transport decides claimed pins and shown fields (`lightSensorPinKeys`, `isPropertyEnabled`). Never branch on a node type for the bus.
  - A breakout that level-shifts or pulls its I2C lines up to VIN (BH1750, INA219, BME280) is powered from 3V3 by `peripheralPowerNet` despite the VIN silkscreen. A 1-Wire probe's pull-up would hold the pin at the supply, so it also takes 3V3, and its wire order VCC, GND, DATA must survive a render replacement (`dataPullUp` crosses no stub).
  - A 5 V Echo or receiver output gets the divider through `receiveDividerSource()` and the `SOURCES` table in `receiveDivider.ts`. Add a new 5 V output there; a part with `echoVolts` of 3.6 or less gets none. Re-measure the pad row if the render is replaced.
  - `i2cBusValidationIssues` (`validateGraph.ts`) refuses any two I2C parts on different SDA/SCL pairs.
  - Power-monitor `debug` keeps unwired monitors in normal and template builds, deduplicates the shared diagnostic helper apart from each chip helper, initializes Serial at 115200 before sensor setup, and limits diagnostic output to once a second per node ([user guide](../../user/hardware-workbench.md#measure-a-dc-load)).
  - Compile evidence: [light-sensor compile checks](../../reports/compile/sensors-and-inputs.md#light-sensor-firmware-compile-checks) (`npm run gen:compile-fixtures -- light`).
- An I2C part with its own address resolver must use it in `i2cAddressFor` as
  well as firmware and validation: register it in `PART_ADDRESS_RESOLVERS`
  (`busTopology.ts`), one table for every such part, rather than a per-type
  branch. The PWM driver's unprefixed hex and missing address defaults once
  resolved differently in bus collision detection, hiding two devices
  answering on the same address; the touch pad's unprefixed `5A` was then
  invisible to the walk the same way (`Number('5A')` is NaN) until the table
  covered every resolver. Reject partial address parses; `parseInt` alone
  accepts trailing text that the configuration did not offer.
- **Power converters and battery (hardware-only):** ratings come from the catalogue's `powerConverter`, `batteryModule` and cell blocks, never from code. Contracts and sizing rules are in the [power model](../../design/power-model.md) ([converters](../../design/power-model.md#power-converters), [battery](../../design/power-model.md#lithium-battery-source)). Traps:
  - Read a converter's role from the manifest item (`facts.role`) or `converterRoleFor(spec, properties.feeds)`, never `spec.role` alone: a module with `roles` is a rail or controller converter per node.
  - Read converter terminal names and isolation from `powerConverter.terminals`, never model-specific branches. Keep converters in `POWER_PATH_KINDS`.
  - Controller-supply checks live in the electrical plan (`controllerSupply`), not the deploy gate, because firmware is unchanged.
  - Read a bench board's battery functions through `batteryModuleSpecFor(partId, use)`, not `batteryModuleSpec` (a charge-and-protect board set to Charging provides no protection). Validate required functions across all selected boards, not one node per function.
  - Power wording on any surface goes through `supplyCoverageSentences` so surfaces never disagree.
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
  DE. See [DMX / Art-Net input](../../design/networking.md#the-transceiver).
- **GPIO expander (experimental):** a pin property may hold `{ part, pin }` instead of a number: pin `pin` of the `GpioExpander` node `part` (`state/peripherals/gpioExpander.ts`). Only parts in `EXPANDER_CONSUMERS` may. The ordinary sketch builds it; a show and a music-player build read its inputs.
  - Never read a pin property with `Number(...)` or `sanitizePin` in a part an expander may carry. Emit through `digitalReadCpp`, `inputPinModeCpp` and `digitalWriteCpp` (`codegen/hardwarePins.ts`), which take the property as saved. Read a Button row's GPIO through `buttonBoardPin` (-1 on an expander), never `entry.pin`, and keep the row as it is in any pass that reassigns pins.
  - A reference claims no GPIO: `collectPinUses` skips it, so an "every pin is configured" check must also accept `isPartPinRef` (relay and joystick do).
  - A part may put only some pins on a provider. Consumer tables are keyed by property: an encoder lists `pinSW` but not its quadrature lines; a joystick lists `swPin` here and `xPin`/`yPin` in `ADC_CONSUMERS`. A reference in a property no table lists is held by the unresolved-node gate.
  - Not candidates: an IR receiver and anything decoded from pulse timing, and a bare touch electrode (read by the controller's own touch hardware).
  - A matrix keypad is the one part not read from the frame's read. It must be wholly on one expander (`keypadExpanderId`), which carries `_gpxKeypad_<id>` and is talked to directly each frame (nine short transfers for a 4x4, so set the Board's I2C speed to 400 kHz). `GpioExpanderEmit.keypad` asks for the routine, set by `gpioExpanderEmitsFor` only for a keypad the sketch keeps; `keypadScansOnController` keeps the controller's scan helper out of such a sketch. A new part needing more than one read a frame follows this shape: a routine on the expander's side, never a second copy of the chip's registers in the part.
  - A part whose lines share one carrier moves as a whole in one `updateNodeProperties` edit: `keypadPinsOnExpander` and `keypadPinsOnBoard` (`build/pins/keypadWiring.ts`) return every line's new value or null, and the panel greys a carrier that returns null. A line already on the target keeps its pin.
  - A line returning to the controller is placed with `assignPartPins`, never the first entry of the board's GPIO table (which lists strapping and UART pins, GPIO 0 to 3 on an ESP32, ahead of the safe pool).
  - `resolveNodeNumericProperties` and `isPinAppOwned` leave a reference as saved; any new pin-rewriting pass must too. `withoutUnresolved` and `unresolvedNodes` hold a node with a reference unless the caller passes `{ expanderPins: true }` (the ordinary sketch's and show's generators do, and the checks through `resolvesExpanderPins` in `validateGraph.ts`).
  - Which providers a sketch carries is decided in one place, `codegen/peripherals/pinProvidersCpp.ts`: expanders and ADCs with a line taken by a kept part, and the mux channel a part is behind. The ordinary sketch passes its sorted nodes; a show's control graph (`controlGraphCpp`) passes the parts it read. A new generator that reads parts asks there, polls each provider once before the parts, and opens a part's channel ahead of its setup lines and at the head of its loop lines. In the control graph a part's setup lines are one entry with its channel select (setup is a set of lines, so a shared select would be emitted once).
  - What a chip's pins can do is code (`GPIO_EXPANDER_CHIPS`), not manifest data. The diagram lists used pins as facts on the expander and draws a wire from the part to it; see "Wires between two parts" under Build Diagram.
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
- **I2C multiplexer (experimental):** an `I2cMultiplexer` node (`state/peripherals/i2cMultiplexer.ts`) gives a part a bus of its own. The part names it `{ part, channel }` in `i2cBus` and claims no controller pin: `collectPinUses` skips its SDA and SCL, so nothing derived from pin uses (`i2cDevices`, the address collision walk, the diagram wires) sees it. Ask `hasI2cPair` (`hardwareManifest.ts`) whether an I2C part has its bus, never the two pin uses, and read a part's bus from `muxChannelRef`, never the `sdaPin` it still carries.
  - Only parts in `MUX_CONSUMERS` may sit on a channel: add one only when the sketch opens the channel ahead of every transfer. A part whose transfers are its own setup or loop lines gets that from the generator; a part that talks elsewhere (a provider's poll or flush, a helper a Clock calls, one setup write) goes in `OPENS_OWN_CHANNEL` too and opens it at each place itself. Channel address faults are found in `muxChannelValidationIssues`; `{ expanderPins: true }` resolves a sound channel too.
  - **RESET:** `resetPin` is optional and `NO_PIN` by default (`pinPropertyMayBeUnwired`), claimed only when wired; read it with `i2cMultiplexerResetPin`. Generators pass `i2cMultiplexerLinks(nodes)` (a player with no control graph passes the display's `i2cBus.links`) to `i2cMultiplexerGlobalsCpp`, which pulses it in `_i2cBus` before a chip's first write and after a refused one. A sketch with no wired RESET is byte-identical to one without the property.
  - **Nested:** a multiplexer is itself a `MUX_CONSUMERS` part. Walk a part's way in with `muxChannelPath` (outermost first, null unless sound), never by reading one `i2cBus`; bus pins are the outermost chip's (`i2cBusBehind(...).multiplexer`). The `loop` and `upstream` issues of `muxChannelIssues` refuse a chip behind itself and anything behind a channel that cannot open. Every multiplexer needs its own address across the whole bus (the helper keys chips by address, `i2cMultiplexerLinks`). With none nested the helper is the flat one, byte for byte; nested, it adds `_muxUp`/`_muxUpCh` and opens each channel outermost first. The Hardware tab keeps a multiplexer off its own channels and those of a chip behind it (`sitsBehindMux`).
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
  one. See [wired Ethernet](../../design/networking.md#wired-ethernet); firmware compile
  evidence is tracked in
  [Ethernet compile checks](../../reports/compile/boards-and-links.md#wired-ethernet-firmware-compile-checks).
- **Data lanes (experimental):** each lane pin is claimed as `lanePins.<i>` in `collectPinUses` with an explicit digital-output requirement (the key is not a property). `BoardPinPicker` reads a lane key's requirement from `dataPin`. The manifest emits one `matrix-output` item per lane, so wires, shifter channels and extender pairs need no lane logic. `movePartPinToFree` and board retargeting never move lane pins; `DataLanesSection.tsx` re-assigns them. Contract: [data lanes](../../architecture/multi-output-routing.md#data-lanes-experimental).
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
  BOM). Each chip's 0.1 µF bypass is drawn by `LevelShifterBypass` at
  `levelShifterBypassPoint` (under the chip picture, above its detour lanes);
  print cuts avoid it through `levelShifterChipBottom`. Data lanes need no
  extra code here: one item per lane already means one resistor and one
  channel per lane. The sheet routes four lanes per chip at most (`channels` is 1 to 4). A
  part this version cannot read draws no chip and the data runs go straight to
  the panel. The firmware never reads either accessory. Parts of other shapes
  (a different pinout) need verified Blender assets; a data-only part reusing a
  known pinout does not.
  A 5 V-logic board (`boardNeedsLevelShifter`, from `boardLogicVolts`) gets no
  shifter: its outputs carry `facts.dataLine` instead of
  `facts.levelShifterPartId`, and `outputDataDirect` routes pin, 330 Ω resistor,
  DIN. The connection rows, BOM, plan sentences and shared-net callout read the
  same facts, so none of them names a chip the sheet does not draw.
  A board whose own 5 V buffers drive its LED outputs lists those pads in
  `PhysicalBoardProfile.levelShiftedOutputs` (QuinLED Dig-Uno and Dig-Quad,
  Sparkle Motion and Sparkle Motion Mini). When every LED output sits on one
  (`outputNeedsLevelShifter`), the manifest fits no shifter and `dataLine`
  says the board shifts it. One output off those pads keeps the chip for all
  of them, so each output still has one channel on the sheet.
  The shifter's output lanes share a corridor ending at
  `LS_OUTPUT_CORRIDOR_MAX_X`, short of the resistor column; past eight
  outputs `levelShifterOutputX(index, count)` narrows the 13-unit spacing to
  fit, so pass the output count.
- **Data link part (experimental):** `dataLinkPartId` is a physical-route fact only; firmware is identical. The manifest item records it, and `itemLayouts`, `buildConnectionRows` and `buildBomRows` read the part's `pixelDataExtender` block (`dataLinkSpec(props)`) for every figure and string: no id or vendor string lives in code. An unknown part reads as Direct. `findPixelDataExtenderErrors` blocks clocked and HUB75 outputs, and `isPropertyEnabled` keeps the field editable while it names the extender so the choice can be undone. Contract: [long data runs](../../architecture/hardware-model.md#long-data-runs).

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
- Online parts file under their own group heading in every tab, LED outputs
  included (`shelfRows`). Only the Custom LED forms, which have no `partId`, sit
  above the first heading. Appending online rows at the end of a tab puts them
  all under the last bundled group.
- Past `OUTPUTS_PER_ROW` (8) the parts the board drives wrap into balanced
  rows (`hardwareLayout.ts`). A run to a lower row takes the lane nearest the
  board, goes round the outside of every row above and drops in from its own
  channel; ordered furthest-round first, the detours nest without crossing.
  `hardwareArrangementBounds` includes link points so fit frames the detours.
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
- `BoardSelector` (`src/components/Hardware/BoardSelector.tsx`) is the one strip all three tabs share; it draws nothing with one board, so a surface needs no `boards.length > 1` guard. Labels come from `boardOrdinalLabel` and `boardProfileLabel` (`boardSelection.ts`).
- Network endpoints (`isNetworkEndpointNodeType`: Web Remote, DMX, DDP, Stream Output) carry `boardId` only as root nodes: the "BOARD 2" pill and `RunsOnBoardPicker` show only in the root graph, `stampActiveBoard` stamps them only there, and choosing the primary clears the property. `removeBoard` moves them to the primary, clearing the id so a re-added `board-2` does not reclaim them.
- The board link's `linkId` and its key are made by one `graphStore`
  subscription on the edit that takes the root graph from no link to one,
  never on `loadGraph` (which raises `loadingWorkspace` around its set) and
  never on later edits to a project that already had a link; the repair is
  `renewBoardLinkKey`. The write pauses history, so it rides on the edit's
  own undo step. The canvas draws link wires from `boardLinkWireLabels`
  (`src/components/Canvas/boardLinkWireLabels.ts`), which skips drag frames
  by comparing node data identity (`sameNodeData`). See
  [board links](../../design/multi-board.md#board-links).

## Indicator LEDs on the bench

- Indicator LEDs are measured from the model by `Blender Assets/Scripts/measure_part_indicators.py` into the manifest's `indicators`. Importers carry them onto the render they were measured on (`render.indicators`), `scripts/assets/render_indicators.py` validates them and scales a board's with its downsized render, and `BenchIndicators` draws them only when that render is on screen (`indicatorRenderFor`).
- Measurement checks camera visibility: it samples rays through the lens and excludes fully occluded LEDs. An occluded LED means fixing the source model placement, re-rendering and remeasuring; excluding the overlay does not repair the asset. Staged renders pass `relight_qa.py` before `relight_promote.py`.
- The board rebuild names each LED `LED n` with `LED n lens` and `LED n die`; a die material ending " lit" renders emitting. A lit LED is a power LED: the render shows it on and the bench adds only glow. Record an unlit LED only under an explicit rule that never targets a rendered-lit LED, because baked light cannot be turned off. A board that renders more than one LED lit records none. `board_rebuild/relight.py` turns user/status LEDs off (QA allows only light to be removed), recolours and reseats LEDs, rendering twice (off, then on) so QA can check each step. Boards whose single lit LED may be a user or charge LED are skipped by name until checked.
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
  portal outside `.diagramPane`, so they stay white. The SVG export writes each
  element's computed paint and font into the file (`inlineSvgComputedStyles`),
  because CSS-module classes do not travel with it; it sets
  `data-export-capture` on the pane for that synchronous read, and the dark
  rules are scoped `.diagramPane:not([data-export-capture])`, so the file is
  the white sheet in every theme. A new dark rule keeps that scope. A new
  light-coloured box or label on the sheet needs a `data-sheet` role or a
  class in that block, or it glares on screen.
- Print splits the signal sheet over several pages past four LED outputs
  (`signalPrintPages`): bands of the one drawing, cut only between output
  cards and clear of the controller, shifter chips and modules, so chip and channel
  numbers stay the connection schedule's.
- Power figures go through `src/build/power/powerFormat.ts`: three
  significant figures for currents, power and voltages, two for a drop below
  a volt, mA below an amp. Drawn part labels use `formatAmps`
  (`signalPresentation.ts`), the same figure set tight ("7.5A").
- Manual zoom and fit share one floor (`clampDiagramZoom`, 0.2), and
  `stepDiagramZoom` never moves the wrong way.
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
- **An LED output's rail is its chipset's (or product's) voltage, read once.** The manifest item's `nominalVoltage` is `ledSupplyVolts(chipset, partId)`: a product's own 5, 12 or 24 V (`LED_OUTPUT_SUPPLY_VOLTS`), else a Custom output's `supplyVolts` where its chipset is sold at that voltage, else the chipset's usual rail (`ledRailOptionsVolts`, usual first: WS2811 12, 5 or 24; WS2814 24 or 12). Pass `supplyVolts` wherever `chipset` and `partId` go, or use `ledOutputSupplyVolts(props)`: a caller that drops it plans a 24 V strip on 12 V.
  - LED wiring is counted in lines, not outputs. `ledLines` (`build/ledLines.ts`) lists each output's data line, then the clock line of a clocked one, and its index is the level-shifter channel. The sheet, its height, the print pages, the connection list, the parts list and the parts summary all read it. Counting outputs instead hides the chip that only clock lines need.
  - `ledChipsetPlanned` decides which chipsets are planned: the one-wire set and the APA102 family.
  - `PLANNED_ONE_WIRE_CHIPSETS` in `build/power/ledRail.ts` also owns the other rail facts every view reads: `backupDataInput` (a WS2815's BI, tied to GND at the first pixel; manifest fact, connection row and output-card pad), `injectionCapacitorFor` (6.3 V on 5 V, 25 V up to 12 V, 50 V up to 24 V; the sheet swaps the capacitor render), `railNetLabel` and `ledHighRailLabel`. Name a rail from its voltage through those two, never from a `> 5.5` test: the `v12` net stub is the symbol of any rail above 5 V and takes the real name as its `label`. Name a zone's voltage from `supply.voltage` or `converter.outputVoltage`, never a literal 5 V.
  - A supply zone has a `voltage` and never mixes rails, so 5 V and 12 V outputs get separate zones and wattages. The level shifter and a data link's transmitter take 5 V logic power from a 5 V zone if there is one, else the controller's 5V pin, never a 12 V or 24 V bus. `supplySegments` keeps a segment per rail; `supplyCoverage` and `ledSupplyRatingMa` compare current at the cap's voltage (the lowest LED rail), so amps at 5 V and 24 V are never added. A controller buck whose source voltage equals a zone's rail is fed from that supply (`controllerSupply.sourceSupplyId`): its rated input adds to the zone's recommendation, not its trunk. The Stereo VU Meter stays 5 V-only.
  - A rail converter makes one rail, and each output chooses its source with `railConverterFor` (`build/power/ledRailSource.ts`), the one rule the plan and Graph Health (`ledRailValidation.ts`) share: the converter that makes its voltage, else its own supply directly (which must be at its rail, `:supply-voltage`). A supply named at the output's rail that is not that converter's source wins over the converter. Zones never mix converters (`groupSupplies` keys a zone on its converter); converters share one source voltage; two models of one rail are refused (`rail-converter-part-types`); one no output takes is a `:rail-unused` warning; LEDs straight on the converters' own supply count against it (`:source-undersized`). Only a battery build blocks an output no converter makes the rail for (`:rail-voltage`), since it has no supply to sit on.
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
- A microphone is an ordinary peripheral row item. Its channel-select pad (`L/R`, `LR`, `SEL`) carries no GPIO and is found by `micChannelSelectPadIndex`. It draws the plain GND symbol with a longer stub (`CHANNEL_SELECT_STUB_DROP`), and `peripheralLaneBase(rowItems)` deepens only a row that carries one. Right-side control wires rank after every bus wire (`CONTROL_CORRIDOR_MIN_SLOT`), or a control wire could cut through an output wire.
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
- A pad is coloured at its drilled hole: `peripheralPadRadius` scales the manifest's `padHoleRadiusPx` by the same `fittedRenderBox` factor `peripheralPadPoint` uses, falling back to `DEFAULT_PAD_HOLE_RADIUS`. `padGeometry.test.ts` requires every part with `pads` to also have `padHoleRadiusPx`. Re-measure `pads` whenever a render changes shape.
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
- Scale and place a chip photo from the same measured leg pitch the wiring terminals use. The level shifter's render and pads come from its catalogue part (`levelShifterFor`), never a hand-typed box.
- Wire hover (`wireHover.tsx`) uses a wider transparent twin path (`wireHitArea`, `data-pan-background`) and CSS `:hover` on its group, with no React state. `WireBloomFilter` uses `userSpaceOnUse` units, because a straight wire's bounding box has zero width or height and a bbox-relative filter would erase it. `WireTooltip` is portalled to `document.body` so zoom does not scale or clip it.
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
  which stays import-free. See [segment networks](../../design/pattern-nodes.md#segment-networks-and-millimetre-string-positions).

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
  `button-input` or `digital-sensor-input` item reads as ground, because a relay's COM is a
  load terminal. A bare switch on a Digital Sensor (the bundled SS-01GL microswitch) is wired
  the same way: NO is its signal pad.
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
- **A supply part is read, and stamped only as a fallback.** A `PowerSupply` with a `partId` is rated by its block (`powerSupplyRating`), not by `voltage`/`ratedCurrentA`. An empty `partId` is the user's own supply (`uncataloguedDefault`), never the first option. The diagram keys on `ownedSupply.partId` and `terminalPositions`; a part without them falls back to the generic drawing. Contract: [supply and PD trigger nodes](../../design/power-model.md#supply-and-pd-trigger-nodes).
- **A downloaded part never borrows a bundled render.** `partRenderSrc` returns the verified
  bytes for the revision registered now, or `null` and the placeholder. Never fall back to the
  type's default part's picture, and never draw a node that names a part as another part.
- **Load a workspace with `loadWorkspaceAfterParts`**, never bare `loadGraph`, from every entry point that has a save's `parts`: it registers embedded envelopes first and drops a superseded load. A share link too long for envelopes carries `{ revision }` only; resolve with `PartsLibrary.resolveReferenced` before loading.
- **Uninstall is refused while a part is in use.** Extend `partIdsInUse()` (`graphStore`: open graphs, undo/redo history, copy clipboard) when a new place can hold a node. See [uninstall](../../design/parts-library.md#uninstall).

## Saves carry their parts

The workspace `parts` map and its trust rules are in [parts library: saves](../../design/parts-library.md#saves). `registerEmbeddedParts` (`signedParts.ts`) runs before the graph loads; a copy that is unsigned, tampered, unknown-key or wrong-id never registers and its node stays held. Pattern files carry no part nodes (hardware nodes are group-excluded). `SAVE_FORMAT_VERSION` stays 1: the field is optional.

## Pins the sketch cannot move

SPI on non-ESP boards is fixed: add a new profile to `BOARD_SPI_PINS` (`boardSpiPins.ts`) from its core variant file, never from a guess. `BOARD_PWM_PINS` (`boardPwmPins.ts`) lists boards where only some pins dim; a board missing there makes no claim.
