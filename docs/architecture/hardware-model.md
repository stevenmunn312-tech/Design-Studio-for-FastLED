# Hardware model

What each hardware part is and the contract it keeps: one node per physical part, shown in the views where it has meaning. The user steps are in the [hardware workbench guide](../user/hardware-workbench.md). Implementation traps are in [hardware and the Build Diagram](../development/patterns/hardware-and-build-diagram.md). Power rules are in the [power model](../design/power-model.md).

## One component, two views

- The **hardware workbench** shows the selected board and every attached part. It owns physical existence, exact module identity and wiring assignments.
- The **graph** shows only parts that carry signal. It owns dataflow edges and composition-facing properties.

Both views read and update the same root-graph node. Hardware-only nodes are not rendered on the graph but stay persisted graph records, so validation and generators have one source of truth.

The app always renders the graph and hardware panes together, split by a resizable horizontal divider. The lower pane switches between **Hardware** and **Upload** tabs. Its camera supports pan, zoom, Fit and anchor preservation across layout changes. The Upload tab holds the deployment tools (readiness, measured-capacity check, compile/upload/cancel, firmware reuse/export, diagnostics, Stream Receiver/Live Stream, Output/Serial console), never the LED output node.

## Hardware is created from the workbench

Hardware node types are hidden from the Node Library and canvas picker. **Add Hardware** is the creation path for:

- signal inputs: I2S MEMS microphone (INMP441, ICS-43434 or generic), PCM1802 line-in ADC, button, button bank, Grove capacitive touch, potentiometer, encoder, PIR motion, HLK-LD2410C radar presence, ambient light, INA219 power monitor and RTC modules;
- switching outputs: 1, 2, 4 and 8-channel active-low 5 V relays, the Seeed Grove 2-channel AC solid-state relay, the LR7843 MOSFET module, the four-channel MonkMakes Mosfetti, the four-channel YYNMOS-4 (LR7843 revision) and the MikroE eFuse 5 Click;
- workbench-only fixtures: SD Card and amplifier/DAC modules; and
- LED String, LED Matrix, LED Ring, LED Corkscrew and HUB75 Panel outputs.

Creation targets the root graph even while a pattern group is being edited. The new part takes board-profile starting pins where available; GPIO allocation respects capability, existing uses and the selected part option.

**Board changes.** Changing boards retargets assignments Studio made and keeps explicit user choices.

- User-selected pins are remembered by part and board (`pinsByBoard`, the app's picks too) and tried first on return.
- A part arriving on a board it has not been on takes that board's pins, not the old board's GPIO numbers: an ESP32 LED output on 13 lands on the S3's first LED-capable pin and is on 13 again back on the ESP32.
- A wired LED output follows the same rule. Whether it has a Frame wire says nothing about who chose its data pin; holding it in place once left an ESP32 starter's GPIO 13 on an S3's SD MISO line.
- Opening a project is not a board change, even when its board differs from the project open before: its pins are the ones it was saved with (`workspaceLoadCount` in the graph store tells the two apart).

Deleting a hardware-managed signal node on the canvas removes its signal edges but keeps the part. Removing it through the workbench deletes the root-graph record. A canvas edit must never silently claim a physical part was unplugged.

## Which parts appear in the graph

`isHardwareManagedSignalNodeType` (`src/build/hardware.ts`) defines the parts visible in both views: physical inputs, outputs and auxiliary displays. `MatrixOutput` is the implementation type behind all five LED-output forms. Use that set as the type list when changing graph ownership.

`isHardwareOnlyNodeType` derives the parts that carry configuration but no graph data: `Board`, `Amplifier`, `PowerAmplifier`, `SDCard`, `EthernetModule`, `PowerSupply`, `PowerConverter`, `PdTriggerSource`, `BatteryPack` and `BatteryModule`. Power, converter, battery and PD-trigger nodes have ports and pins of none; their rules are in the [power model](../design/power-model.md) ([supply and PD trigger nodes](../design/power-model.md#supply-and-pd-trigger-nodes), [converters](../design/power-model.md#power-converters), [battery](../design/power-model.md#lithium-battery-source)). The generated-electrical constants are in [Generated Electrical Defaults](build-diagram.md#generated-electrical-defaults).

## Switching outputs

**`RelayOutput`** is a terminal sink. The selected module sets one to eight boolean channel inputs and matching GPIOs.

- Firmware writes the idle level before the pin becomes an output. A mechanical (active-low) module idles HIGH so reset does not click it. An active-high module, the Grove phototriac board, idles LOW so reset does not switch the load on. The idle level comes from `relay.trigger`.
- The catalogue `relay` block carries load kind, off-state leakage and isolation. The Build Diagram and part inspector show them. A phototriac is AC only and leaks when off; a dry contact is AC or DC and open when off.
- Contact ratings and mains warnings stay on the exact catalogue part. Switched-load terminals are not low-voltage GPIO wiring, and an AC-only load is not a graph error because the load is not in the graph.
- Mains supply banks that a relay channel switches: see [switched supply banks](../design/power-model.md#ac-side-switched-supply-banks).

**`DarlingtonDriverOutput`** (ULN2803A) has eight boolean inputs `channel1` to `channel8` on `drive1Pin` to `drive8Pin`: the relay's shape with an active-high contract. The `driverChip` block carries channel count, the on level, output type and limits, and the package pinout in pin order (also the diagram's pad order). The part is a bare DIP, so pad points are the lead tips measured from the render (pins 1 to 9 down the left edge, 10 to 18 up the right). The diagram draws 1B to 8B and GND and no supply pad, because COM is the load supply's clamp return. Firmware latches each pin LOW first.

**`PwmDriverOutput`** (PCA9685) is on the board's one `Wire` bus with sixteen float inputs `channel0` to `channel15` (0 to 1).

- The `pwmDriver` block carries channel count, resolution, the offered addresses (0x40 to 0x6F; 0x70 is the all-call address), the oscillator and the frequency range, so firmware, address picker and validation read one source.
- Prescale is `clamp(round(osc / (4096 * hz)) - 1, 3, 255)` in `pwmDriverPrescale`.
- Firmware configures the chip on first contact and after any failed write (retried once a second while absent, without stalling the loop) and writes only wired channels, and only when the quantised level moves past ADC flicker (`_pcaChanged`, `pwmDriverCpp.ts`). A count continuing in its last direction goes out at once; one that turns back goes out when more than 16 counts away or after 100 ms. Knob flicker stops rewriting the chip, a fade stays smooth, and a small reversal lands at most 100 ms late.
- The full-off and full-on bits are set at the ends so 0 and 1 are true 0% and 100%. Initialization writes ALL_LED_OFF_H before sleep, so a controller-only reboot clears retained outputs. Unwired channels stay off.
- Address validation and bus collision detection use the firmware's resolver. The helper goes in the sketch once through `globalLines`. The diagram powers VCC from the logic rail, draws SDA and SCL only, leaves OE floating (enabled) and V+ undrawn.

**`BuzzerOutput`** is the smallest sink: one boolean `on` input, one GPIO (`sigPin`). The `buzzer` block carries type, the sounding pin level, the loudest pitch and the current.

- Firmware latches the silent level before the pin becomes an output. An active part (KY-012) follows `on` with `digitalWrite`.
- A passive part (KY-006) has no oscillator. `partDerivedInputs` adds a float `pitch` input backed by `pitchHz`; firmware calls `tone()` when the sound starts or the rounded pitch changes and `noTone()` when it stops. Pitch clamps to 100 to 10,000 Hz (`buzzerPitchHz`).
- The core's tone generator drives one pin at a time, so Graph Health refuses a second passive buzzer.
- Neither module takes a supply, so `peripheralPowerPadIndex` reports none and the diagram draws the signal pad and ground only. Only the normal sketch generator emits it; the browser preview is a no-op.

### Power Switch (`PowerSwitchOutput`)

The DC counterpart of the relay: MOSFET channels, each with a boolean `On`, a 0-1 `Level` and one GPIO. The board decides the channel count (LR7843 one; Mosfetti and YYNMOS-4 four).

- Every channel is active-high. Firmware latches each pin LOW before making it an output.
- The load side is described, not wired: the `mosfet` block (supply range, continuous current, active level, isolation, flyback diode, terminal order) travels into the manifest as facts with channel count and each channel's drive.
- The switch takes no controller supply, so `peripheralPowerPadIndex` reports none and the diagram draws GND and the channel inputs only. It must not fall back to pad 0 (GND on the LR7843).
- Channel one keeps the one-channel names `on`, `level`, `signalPin`; the rest are `on2`, `level2`, `signal2Pin` and on (`powerSwitchChannels`, `src/state/peripherals/powerSwitch.ts`). Port labels and channel rows follow the board's printed letters (`mosfet.channelLabels`): the Mosfetti reads On A to Level D. A board whose input terminals print something else lists `mosfet.channelInputLabels`: the YYNMOS-4 ports read On 1 to Level 4 while its pins and pads read PWM1 to PWM4.
- Each YYNMOS-4 input is a PWM and GND pair (one optocoupler LED), so the diagram draws a ground on every numbered GND (`peripheralChannelGroundPadIndexes`); a repeated plain GND gets one.
- Everything that draws, normalises or creates the node asks `partDerivedInputs` for ports, as the relay does. The library declares the other channels' `Level` ports as `variantInputs` so each can be a property input; the node hides rows for channels its board lacks.

| | LR7843 | MonkMakes Mosfetti | YYNMOS-4 (LR7843 revision) |
| --- | --- | --- | --- |
| Channels | 1, printed PWM | 4, printed A to D | 4, PWM1 to PWM4, each with its own GND |
| Gate drive | optocoupler, from the load supply | the GPIO directly; 100 k pull-down | optocoupler from an onboard 78L12 (never above about 12 V) |
| Isolation | opto-isolated | none: header GND is the load supply's negative | opto-isolated, every input separately |
| Load supply | 6-28 V DC | 3-16 V DC | 7-28 V DC (the regulator needs 7 V, so not a 5 V rail) |
| Current | 15 A (module guidance) | 2 A per channel and in total (one resettable fuse) | 5 A per channel, 10 A through the one DC- terminal |
| Flyback diode | none | one per channel | an M7 (1 A) per channel |
| PWM | 500 Hz, derived from the gate drive | 1 kHz, from MonkMakes' examples | 500 Hz, same optocoupler drive as the LR7843 |

**`Level` dimming.** `Level` is a property input (default 1). `powerSwitch.ts` holds the one per-channel rule the evaluator and emitter share:

- A channel dims only when the module has a catalogued `mosfet.pwmHz` and something asks for less than full: a wire on Level, or the field below 1. An unwired Level of 1 emits the original `digitalWrite` firmware unchanged, and a switch saved without the field reads it as 1.
- Nothing wired is off. A wire on `On` gates the load. With `On` unwired, a wire on Level alone may run a dimmed load, so a knob can be a dimmer. The Level field is not a signal and never turns the load on.
- Firmware drives an 8-bit duty through one shim, `flsPwmBegin`/`flsPwmWrite` (`powerSwitchCpp.ts`): LEDC on ESP32 (`ledcAttach` on core 3, a channel per dimmed channel on core 2), `analogWriteFreq` on ESP8266 and RP2040, `analogWriteFrequency` on Teensy, AVR's fixed ~490 Hz timer PWM. The duty is written only when it changes, because rewriting it every frame restarts ESP8266's software waveform.
- `powerSwitchPwmPlan` plans every dimmed channel in the sketch together. ESP32 core 2 LEDC channels share a timer in pairs at one frequency, so each frequency starts on an even channel (an LR7843 at 500 Hz takes channel 0; a Mosfetti's 1 kHz channels start at 2). ESP8266 and RP2040 set one frequency for every pin, so the shim uses the lowest any dimmed part asks for. Slower is the safe direction.
- The frequency is the part's, not the app's. The LR7843's gate charges through a 4.7 k divider, so it switches in tens of microseconds; 500 Hz keeps switching loss below conduction loss at the module's 15 A guidance (derivation in the part's `Sources.md` in the asset workspace).
- The preview publishes each channel's share of power as `load`, `load2` and on, drawn as one bar per channel. The diagram states each channel's drive as `on/off` or `PWM 500 Hz`, prefixed with its letter on a lettered board.

**RGB strip load.** A board with three or more dimmable channels (Mosfetti, YYNMOS-4) can carry a plain non-addressable RGB strip. `loadType` is `channels` or `rgb`, a select rather than "Color is wired": the colour field must light the strip with nothing in Color, the three channels lose their own On and Level ports, and the diagram must know the load without reading wiring. `powerSwitchRgb` reads `rgb` on a board that cannot carry a strip as `channels`.

- Channels 1 to 3 (A to C) are red, green and blue. Their ports become one `On`, `Color` and `Brightness` (`POWER_SWITCH_RGB_PORTS`, from `partDerivedInputs`); channel 4 keeps `On 4` and `Level 4`. Pins keep their printed names plus the colour (`PWM1 (R)`).
- The gate (`powerSwitchRgbGate`): a wire on On decides; otherwise a wire on Color or Brightness runs the strip. The `color` field (default `#ff6000`) and `brightness` field never light it alone.
- Each channel's level is its colour byte over 255 times Brightness (`powerSwitchRgbLevels`), written through the same shim at the part's frequency and 8 bits. No gamma or colour correction, so one colour wired to an addressable output and the strip looks the same. The three channels join `powerSwitchPwmPlan`.
- The low-side boards switch each colour lead to ground, so the strip must share its positive (common anode, nearly every strip sold) on the load supply positive, not through a channel. The diagram captions where each lead lands (`powerSwitchRgbLeads`: `OUT1-` to `OUT3-`, or `A-` to `C-`).
- The preview publishes the duties as `load` to `load3` and the colour as `stripColor` (a swatch). A strip with a wire that can light it makes a build worth uploading on its own (`analogOutput` in `resolveBuildMode`).

**Protected high-side switch.** The MikroE eFuse 5 Click (`mikroe-efuse-5-click`) is a TI TPS16530 eFuse on the positive lead of one 4.5-58 V DC load with soft start, current limit and fault reporting. Its `mosfet.protection` block is read through `protectedSwitchSpec`.

- One channel, EN (active-high into SHDN, pulled low on the board). It cannot dim, so it has no Level.
- Outputs from the part (`partDerivedOutputs`): Fault (open-drain FLT, low in a fault) and Power Good (PGD). The sketch reads each only while a wire takes it. The preview has nothing to overload: Fault reads false and Power Good follows the gate (`protectedSwitchPreview`).
- Current limit `currentLimitA`. An AD5171 50 kohm rheostat on ILIM sets it (I = 18 / R in kohm). The sketch writes a code in setup before EN can rise, using only the volatile write. The rheostat powers up at mid-scale, a lower limit than any Studio sets. It may be 30% off end to end, so every code is a band (`protectedSwitchLimitAt`), and Studio offers only codes whose band keeps the eFuse inside its specified 4-30 kohm: 0.8 to 2.8 A nominal.
- `loadCurrentA` and `loadVoltage` travel to the diagram as facts. `build/power/protectedSwitchPlan.ts` blocks a rail outside VIN's range or a load above the band's top, warns about a load above its bottom, and recommends wiring for the top. Graph Health refuses the out-of-range rail, a 5 V board (the lines are 3.3 V only), unset lines, and a Fault or Power Good wire left after the part is swapped. It warns about either load without holding the upload (the firmware is right either way).
- The rheostat answers at 0x2C, fixed by the board, so two on one bus collide (`PART_ADDRESS_RESOLVERS`).

A four-channel LR7843-class board with high-current channels is still wanted; none found has a reliable reference (see the [hardware expansion roadmap](../plans/hardware-expansion-roadmap.md)).

## Sensors and inputs

**`PowerMonitorInput`** measures a DC load and publishes `volts`, `amps` and `watts`. The `powerMonitor` block (shunt ohms, selectable addresses, bus-voltage and current limits) is read by firmware, address picker and validation (`state/peripherals/powerMonitor.ts`).

- It joins the board's one `Wire` bus beside the RTC and any I2C display. SDA/SCL follow the board's Wire pair on a board change. `i2cBusValidationIssues` (`validateGraph.ts`) asks whenever two I2C parts disagree.
- Firmware reads the bus (0x02) and shunt (0x01) registers directly, with no library and no calibration register: amps are shunt voltage over the catalogued shunt, watts is volts times amps. A monitor that does not answer reads zero.
- The INA226 is a second part: `device: 'INA226'`, 2 milliohm shunt, 36 V, 20 A, sixteen addresses. Firmware picks the driver by device name, so a sketch carries the INA219 helper, the INA226 helper or both, once each. Scales differ (bus 1.25 mV, shunt 2.5 uV per bit) and its configuration is rewritten at setup. The inspector lists each part's addresses through `propertyOptions`; validation rejects an address the part cannot be strapped to.
- The browser has no sensor; the node body offers volts and amps sliders across the part's range. The boards have no regulator and pull bus lines up to VIN, so the diagram powers them from the logic rail, not 5 V. Normal sketch generator only.

**`PresenceInput`** reads one HLK-LD2410C radar at 256000 baud and publishes `presence`, `moving`, `still`, `distance` (mm) and `connected` (a report within the last second).

- The module streams without a command, so the board needs one receive GPIO: sensor TX to the node's RX pin; sensor RX and OUT stay unwired.
- Firmware validates all four header bytes, follows the frame's little-endian length, accepts basic and engineering reports and expires a stale report after one second. One shared parser owns ESP32 UART1, so validation permits one sensor. Normal, slideshow and player generators share it through `controlInputCpp`.
- The UART allocator (`src/build/pins/uartAssignment.ts`) gives a DMX transceiver or DIN MIDI interface on the same board the UART left over and refuses one when none is (a one-UART chip).
- The browser models moving/still latches and a distance slider across the 6 m range. The diagram powers VCC from 5 V and wires the 3.3 V UART TX directly to the receive pin.

**`TouchButtonInput`** is the Seeed Grove Touch Sensor (SKU 101020037, TTP223-BA6). It publishes one `touched` boolean.

- The fitted board is in factory momentary, active-high mode: firmware configures SIG as plain `INPUT` and reads HIGH while touched. It must not reuse a Button row's internal pull-up, because the sensor drives the line.
- The `touchSensor` block owns polarity, mode, 2.0-5.5 V range and 60-220 ms response. The diagram powers VCC from 3V3 (SIG stays in the logic domain), leaves NC unwired, and orders the touch-face pads `SIG, NC, VCC, GND` left to right.
- Preview, normal, slideshow and player generators share the contract; the on-node touch control drives preview. It is distinct from a display's `Touch` node, which carries screen coordinates.

**`LightInput`** is one node for several modules chosen by `partId` from the catalogue (`lightSensorModules()`, `state/peripherals/lightSensor.ts`). All publish `level` (0-1) and `lux`.

- An LDR is a divider on one ADC pin: `level` is relative brightness and `lux` stays 0 (no calibration to illuminance). A part with a `lightSensor` block is an I2C chip read by one of three drivers by the block's `device` (`LIGHT_DRIVER_BY_DEVICE`, `lightDevices.ts`): BH1750FVI, VEML7700 or TSL2591. Address list and range come from the block.
- BH1750 (Adafruit): 0x23 or 0x5C (ADDR high). Firmware talks to the chip directly (power on, continuous high-resolution mode, a two-byte read every 180 ms divided by 1.2); `level` is `lux / maxLux`, clamped. Drivers live in `codegen/peripherals/lightSensorCpp.ts`.
- Claimed pins and shown fields follow the module (`lightSensorPinKeys`, `isPropertyEnabled`). An address the part cannot select is a deploy-blocking error. The BH1750 breakout's level shifter pulls SDA/SCL up to VIN, so the diagram powers VIN from 3V3. Normal, slideshow and player generators emit it (the latter two through `controlInputCpp`).

**`EnvironmentInput`** is the Adafruit product-2652 BME280 on the shared I2C bus. It publishes `temperature` (degC), `humidity` (%RH) and `pressure` (hPa), preserving physical units.

- The `environmentSensor` block owns the two SDO-selected addresses and the ranges. `environmentSensorCpp.ts` reads the Bosch calibration registers once per node and applies the published compensation directly, with no library. A failed transaction zeros that pass and retries initialization. The browser's three sliders span the same ranges.
- The diagram resolves SDA to the board's SDI pad and SCL to SCK, leaves SDO and CS unwired in I2C mode, and powers VIN from 3V3. All three generators share the emitter through `controlInputCpp`.

**`TouchPadInput`** is an MPR121 twelve-electrode controller on the board I2C bus. Twelve booleans would make the node taller than wide, so it publishes `electrode` (the lowest electrode touched, 0 to 11, held after release), `touched`, `count` and `connected`.

- Firmware resets the chip, accepts it only if CONFIG2 reads its 0x24 reset value, writes Adafruit's baseline-filter, debounce, auto-configuration and threshold values, enables all twelve electrodes and reads the two status bytes each frame. A missing chip reads untouched with `connected` false and is retried once a second.
- The part carries its address list, electrode count and default thresholds; `i2cAddress` joins the shared-bus collision check. The diagram powers Vin from 3V3 and draws SDA and SCL only (no IRQ).

**`KeypadInput`** is a membrane matrix keypad up to 4x4, one GPIO per row and column; the `keypad` block sets rows, columns and legends. It publishes `key` (the last key pressed as an index 0 to rows x columns - 1, row by row) and `pressed`.

- Firmware scans column by column: rows are `INPUT_PULLUP`, one column at a time is driven LOW, and a row reading LOW is the closed key. Two matching reads accept a key (a debounce of a frame or two); the last key is held after release.
- With no diodes in the matrix, two keys down can ghost a third and only the first found is reported.
- The keypad is passive: `peripheralPowerPadIndex` returns null and `peripheralHasGround` is false. Rows request a pin with a pull-up; columns request `digitalOutput`.

**`MotionInput`** has two modules chosen by `partId`: HC-SR501 PIR and RCWL-0516 microwave radar. Both drive OUT high on movement at 3.3 V, so node, preview and firmware are the same; the choice changes only the picture, notes and diagram. The RCWL-0516 prints 3V3 as well as VIN, but 3V3 is its regulator output, so `peripheralPowerPadIndex` lands a motion sensor's supply on VIN before falling back to the first power-looking label. OUT holds about two seconds after the last movement and nothing in the graph compensates, so a design needing a pulse should edge-detect it.

**`MotionVectorInput`** is the GY-521 MPU-6050 on the shared I2C bus. It publishes acceleration in g (`accelX/Y/Z`), rotation in degrees per second (`gyroX/Y/Z`) and `connected`, holding the last good values when a read fails.

- The `motionVectorSensor` block owns the addresses and full-scale ranges; preview sliders and firmware count scaling (32768 over the range) both read it, and setup writes the matching full-scale codes. `motionVectorCpp.ts` wakes the chip (PWR_MGMT_1, gyro X PLL clock) and reads one 14-byte burst from ACCEL_XOUT_H. A missing sensor is retried once a second.
- The address is a property (0x68 or 0x69), validated like the BME280's. The default collides with a DS3231 at 0x68, which the shared address check reports. VCC comes from 3V3 because the board's pull-ups follow it.

**`JoystickInput`** is the KY-023: two analog axes and a push switch on three GPIOs.

- Axes publish -1 to 1 with 0 at rest (a stick's centre means something, unlike `PotInput`'s 0-1). A `deadzone` removes resting play and rescales so full travel still reaches 1. `joystickAxis` (`state/peripherals/joystick.ts`) and the firmware's `_joyAxis` compute the same thing from a slider position and from an ADC count against the board's full scale (12-bit on the ESP32 family, 10-bit elsewhere; `codegen/helpers/analogReadCpp.ts`).
- `pressed` reads LOW through `INPUT_PULLUP`. The axes request `analogInput`; `swPin` needs a pin with a pull-up, which GPIO 34 to 39 lack. The module is marked +5V but is two potentiometers and a switch, so the diagram powers it from 3V3 to keep both axes in ADC range. The `joystick` block records the pot value and switch sense.

**`DistanceInput`** has three parts and one node whose transport follows the part, as `LightInput` does. The `distanceSensor.interface` is `I2C` or a pulse pair; `distanceSensorTransport` returns `i2c` or the pulse transport, `distanceSensorPinKeys` swaps Trig/Echo for SDA/SCL, and the manifest, pin plans, GPIO requirements, inspector fields, validation and diagram each read the transport rather than a list of part ids. It publishes `distance` in millimetres and `connected`.

- **HC-SR04** (pulse): Trig requests `digitalOutput`, Echo `digitalInput`. A sensor that hears no echo has no reading, so a timeout clears `connected` and holds the last good distance (no sentinel). The block owns the 20-4000 mm window, 10 us trigger and 5 V Echo level. `distanceSensorCpp.ts` raises Trig, times Echo with `pulseIn` and converts at 0.1715 mm per microsecond, with no library. `pulseIn` blocks up to a round trip past 4 m, so a reading is taken at most every 60 ms (the module's recommended cycle) and held between. The module runs on 5 V and Echo swings to 5 V, so the diagram powers VCC from 5 V and reuses the DMX transceiver's `receiveDivider` (1 kohm series, 2 kohm shunt, Echo to 3.33 V; the controller wire ends on the junction).
- **VL53L0X** (I2C time-of-flight): the block carries the address list and a 30-1200 mm window; trigger pulse and echo level are optional because only a pulse part has them. Firmware uses Pololu's VL53L0X library (`init`, `startContinuous`, `readRangeContinuousMillimeters`) because ST's init and calibration sequence is long and cannot be checked without hardware. It reads at most every 60 ms and re-runs `init` once a second when absent. `VL53L0X_VERSION` is pinned and mirrored by `_VL53L0X_VERSION` in the backend, which installs it through arduino-cli, vendors it for fbuild and puts it in the sketch hash; a test fails if the two drift. The diagram powers VIN from the logic rail (the board level-shifts its bus to VIN) and draws no Echo divider. Two sensors on one bus each take a shutdown pin and an address from 0x30 to 0x33, leaving 0x29 free; a peer that does not feed an output is still emitted so its shutdown pin is held while the other boots.
- **VL53L1X**: same path. The catalogue `device` names the chip and `distanceSensorLibraryInclude` picks `VL53L1X.h` or `VL53L0X.h`, so a sketch includes only the library its sensors need (the show and player compilers read the same function). Its firmware sets long distance mode and a 50 ms budget, polls `dataReady`, reads with `read(false)`, accepts a range only when `range_status` is valid, and treats one second without data as lost. `init` checks the model id, so an absent sensor costs no stall. The backend pins it separately (`_VL53L1X_VERSION` mirrored by `VL53L1X_VERSION`), with its own install, vendoring, hash marker and drift test.

**`TemperatureInput`** is the waterproof DS18B20 probe of Adafruit product 381 on one GPIO. It publishes `temperature` (degC) and `connected`; a failed read clears `connected` and holds the last good value (no -127 sentinel).

- The `temperatureSensor` block owns the -55 to 125 degC range and the 4.7 kohm pull-up. `temperatureSensorCpp.ts` bit-bangs 1-Wire with no library: reset, skip ROM, convert, read the scratchpad 800 ms later and check its CRC-8, so a timing slip drops a reading rather than corrupting one. Each bit slot runs with interrupts off.
- One probe per pin (which is why skip ROM is safe); the pin claim rejects a second. The bus is driven low and released, so the request is `digitalOutput` and input-only GPIOs are refused.
- The wires are ordered VCC, GND, DATA so DATA is the last pad. The diagram draws the pull-up under the probe to its right (`dataPullUp`), crossing neither supply stub, and ends DATA's controller wire on the resistor junction.

**Buttons and encoders.** `ButtonBank` is the Button node, labelled Button, for one or several independent momentary buttons. A single button is a one-row Button, so a button grows a second without rewiring the first. It starts with one row, Button 1 (`firstButtonBankRow`), on a pin the board plan hands out.

- Its final hollow output, Add button..., is a UI-only invitation. Connecting it creates a stable boolean output named after the destination input (for example **Play / Pause**), allocates a free board-compatible GPIO, and exposes another empty socket in the same undoable transaction. Disconnecting keeps the row and its wiring.
- The graph shows the inherited name, preview press control and assigned GPIO; the workbench inspector edits name, pin and per-button pull-up. Stable row ids keep edges intact when labels or pins change; removing a row there also removes the noodles it fed.
- Board retargeting tracks app-assigned and user-owned pins per row and restores hand wiring on return. A row with no GPIO (pin -1) is never pressed in firmware (not sanitised onto boot-strapping GPIO0), and Graph Health says so.
- A bare encoder (SR1230) hides the internal pull-up toggle: its `encoder` block says it has no pull-ups, so `encoderUsesPullup` always answers yes, and its pulses and detents set how much each transition adds to Position.

**`EthernetModule`** is a hardware-only WIZnet WIZ850io (W5500) with no ports. It carries Art-Net and NTP over a cable instead of Wi-Fi, claiming SCLK, MOSI, MISO, SCNn, INTn and RSTn from the general pool, on its own SPI host where the chip has a second. See [wired Ethernet](../design/networking.md#wired-ethernet).

## Wiring ownership

Clicking a part opens `HardwarePartBody` in a workbench inspector. GPIO fields use `BoardPinPicker`, which filters by required capability, distinguishes recommended and caution pins, detects conflicts across root hardware and allows an explicit custom GPIO. Other settings come from `PART_FIELDS` (`src/build/parts/partFields.ts`): selects, number fields bounded through `ClampedNumberInput`, and toggles such as an Encoder's internal pull-up (a wiring fact, so it lives beside the pin as on each Button row). Every field carries its `propertyDescription` as its tooltip.

The workbench draws automatic semantic links between the board and parts. They confirm attachment; they are not editable graph edges or a complete schematic. The Build Diagram owns pin-level connections, level shifting, power distribution, fusing, parts/connection exports and print sheets.

## Board ownership

Every project has a primary root Board node, `board-root`, and may add more (`board-2`, `board-3`, ...). Each Board selects an exact physical profile and owns the settings generated firmware applies only once: master brightness, global clockless-chipset overclock, global power cap, PSRAM policy/mode and serial route. Board/profile selection and durable controller policy live with the project. The selected USB port, build engine, toolchain state and readiness stay desk-local deployment state.

Each hardware part and LED output attaches to one Board through `boardId` (none means the primary). Pattern nodes and controls attach to none. A board's firmware, pins, capacity, power and validation are computed from its **partition** of the root graph (`boardPartition`, `src/build/boardPartition.ts`). The partition rules, upload targets, save shape and clock sync are in the [multi-board design](../design/multi-board.md); `activeBoardId` in `uiStore` names the board the panes show. A Raspberry Pi backend is out of scope. LED output rendering is in [LED output routing](multi-output-routing.md).

### Boards with hardware already on them

An integrated board has its panel soldered to the same PCB on pins nobody chose, so allocating for it is wrong every time (the ESP32-2432S028R "CYD" bench notes record all twelve display pins typed by hand). `src/build/boards/integratedBoardHardware.ts` states what is fitted to which profile. Two things read it:

- `graphStore.selectBoardProfile`, the one action board choice goes through (`BoardNodeBody` on the Hardware tab owns the select and the side-by-side `BoardPinoutPicker`), materializes the panel and its `TouchInput` when that profile is chosen. It is idempotent and adoption-first: a panel placed earlier, or one the user wired to the same fixed pinout, is updated in place. Whether the glass gets a Touch node is the part catalogue's answer (`display.touchController`).
- `pinRetarget`'s `ownedNow` answers with those pins before any other rule, so they are claimed (every other part routes around them) and never moved. Board-fitted wiring outranks even a remembered user choice.

The marker property `integratedBoardProfileId` names the board a panel is fitted to. Leaving that board keeps the panel (a screen design or wired layout is the user's work); it stops being fitted hardware and its pins become movable. Selecting the board again re-adopts it.

A line tied off-GPIO (the CYD's panel reset is wired to `EN`) is `NO_PIN` (255), the value firmware already guards on. `pinPropertyIsUnwired` (`nodeLibrary.ts`) names the only properties allowed to carry it. Every pin claim derives from `collectPinUses`, which exempts it, so a tied reset never reads as a part on GPIO 255. An OLED drives its reset unconditionally and has no exemption.

What is left for everything else is a second question. The CYD package has no `pinSafetySummary`, so its profile had no `pinSafety` and other parts' pins came from the chip table (which starts at the board's USB-serial TX on a classic ESP32). `src/build/boards/boardPinSafetyOverrides.ts` supplies that half by hand, as `boardI2cDefaults.ts` supplies a bus manifests cannot see, and wins over imported data.

- The reserved half is derived from `integratedBoardHardware.ts`, so a bench rerun that corrects a panel pin corrects the safety table. A line tied off-GPIO reserves nothing.
- A pin reserved for the fitted panel is not denied to it. `findExactBoardPinIssues` turns a reserved pin into a build-blocking error, so validation asks `integratedPinsFor` (the question `ownedNow` asks) instead of answering twice.

That leaves **GPIO22 and GPIO27**: of four GPIO pads, GPIO21 drives the backlight and GPIO35 is input-only. A graph can ask for one part too many (a DS3231 takes the board's own I2C bus, which is both). The app then says the board is full as a count, not a fault. `assignPartPins` builds its refusal from the profile allowlist: either every spare pad is named with the part holding it, or *n* pads are left and the part needs more. A board with no allowlist keeps the general "No free GPIO" wording. On a board change a part that cannot move keeps its arrival pin, and `findExactBoardPinIssues` adds that no spare pin exists, so the repair is freeing a pad. `boardSparePins` answers both.

Not modelled, deliberately: this board's microSD slot, RGB LED, light sensor and speaker amplifier. Their pins are unmeasured on the bench unit, and the allowlist keeps them out of the allocator's reach. An unmeasured pin stays `unknown`.

## LED outputs

One `MatrixOutput` implementation backs five physical forms exposed separately by **Add Hardware**, each with its own label and renderer: LED String, LED Matrix, LED Ring, LED Corkscrew and HUB75 Panel. The form cannot be changed from the signal node; the workbench creates the object the user owns.

- The workbench inspector owns GPIO assignments and module identity.
- The graph node owns size/count, chipset, colour order, a clocked chipset's data rate, frame fit/crop route, matrix/panel/custom mapping (for an LED matrix: the corner LED 0 sits in, whether the first run is a row or column, and whether runs zig-zag; see [matrix wiring order](../development/patterns/hardware-and-build-diagram.md#matrix-wiring-order)), correction, dithering and supersampling.
- The Board owns brightness, power, overclock and memory policy.

The corkscrew uses an unwrapped-cylinder authoring canvas (horizontal axis around the cylinder, vertical down its height). LED count, turns, start angle, winding direction, diameter and height produce one shared preview/firmware sample map; its physical preview draws the same helical chain front-on with depth cues.

Every output renders in its own shape. Clicking a workbench output also selects the route in the side preview. Multi-output firmware stays one synchronized sketch for one board.

### Long data runs

An LED output's **data link** property says how its one-wire pixel signal reaches the LEDs. **Direct** is ordinary short wiring. **NLED Pixel Data Extender** puts a matched transmitter/receiver pair on the route (`nled-pixel-data-extender-pair`, `state/peripherals/pixelDataExtender.ts`).

- It is a physical fact only: generated firmware is identical, so the evaluator and generators need nothing. The manifest records the pair on the output (`dataLinkPartId`); the diagram draws TX and RX below the fixture, and connection and BOM exports route the data through TX, the twisted A/B/ground run and RX into DIN. Distance and conductor facts come from the part's `pixelDataExtender` block, not constants.
- The pair carries one asynchronous line. A clocked chipset or HUB75 ribbon cannot use it, so `findPixelDataExtenderErrors` blocks deploy and Graph Health explains. Clocked and HUB75 outputs normally disable the field, but it stays editable while it names the extender so the choice can be undone.

## Hardware part identity and rendering

Exact part options drive label, pin roles, notes, thumbnail and workbench render. Board and part assets carry verified dimensions. Graph nodes use compact thumbnails only; the workbench is the recognition view ("this is the module you are holding", not a measurable ratio between two). LED fixtures add live output previews, diffuser treatment and sampled light spill.

An LED part is drawn as its own emitters on bare board, never over a photograph of itself. A string is a matrix one row high and a VU rail is one column. One pitch (`WS2812B_PITCH_MM`) gives a run both its length and square cells, and `LED_CELL_FILL` centres the LED in its cell, so a drawn LED lands on drawn board by construction. A string is drawn one pitch tall, not at tape's 8 mm width. A lit LED is one group (package plus bloom) inheriting a single fill, so a frame costs one attribute write per emitter. `EMITTER_GLOW` is one stacked-layer bloom for every part (not a blur, because content changes every frame). The preview overflows its part's box on purpose, because light lands past the board edge.

### Size is compressed, not shared

Each part is drawn at the cube root of its size (`SCALE_COMPRESSION`, `hardwareLayout.ts`). One shared millimetre scale would span twenty to one once a panel and a microphone share a bench; a 320 mm panel reads about 1.5 times a 63 mm controller, not five. The factor is one per part, so no part distorts and the size ordering holds. Do not reintroduce a single shared `mmScale`: anything drawn in physical units on a part (an LED pitch, a diffuser tile) reads that part's own `mmScale` from its `PlacedPart`.

### Runs are sized by their emitters, and drawn broken

A run of repeated emitters (a string, a VU rail) has a length that is only how much tape was bought, so a metre would draw a hairline. A run is scaled by its emitter and bounded by drawing it **broken**: both ends at true pitch, the middle removed, two strokes across the cut, and the real count in the caption. A 2D panel is never broken.

- Emitter size matches a panel's when one is on the bench (`emitterMm`, matched in `partScale`), because every WS2812B is the same component. `RUN_MIN_EMITTER_BANDS` is the floor with no panel. A part on a different LED (a HUB75 panel's 4 mm pixel) deliberately does not match.
- `hardwareLayout.ts` owns the cut. The box, bare board and live emitters read one answer, and a broken run's cells keep their real indices (the LED after the break is LED 59). The cut is independent of the band, so shrink-to-fit cannot add or remove emitters.
- The gap is masked into the board layer and diffuser, never the part (a mask would clip the LEDs' bloom). Emitters leave the gap empty; the two cut strokes are a sibling of the part.

### The bench is a bus

Parts sit in two rows: everything feeding the board above, everything it drives below (read off the runs, not declared).

- Runs are orthogonal with rounded corners: down out of a part, along a horizontal lane between the rows, down into the next. Adding a part widens the bench.
- Each run gets its own lane, ordered left to right. Every run is a different pin, so a shared trunk would wrongly say they were joined. Crossings remain where a wide row fans out of a narrow board.
- Labels sit outside: upper-row above, lower-row below, the board (wired both sides) beside.
- Captions are counter-scaled to one readable size on screen. Where a part is too small to label, detail drops before type size: pin summary first, then the name. The layout measures the slot a part was given, and a row sizes its slots for the labels they carry.

## Audio and storage capabilities

The graph has an `Audio` capability node whose source picker is derived from attached board hardware: microphones, PCM1802 line-in ADCs and, when an SD Card, amplifier and Music Player define the on-board player, the player's decoder tap.

- The picker lists only Microphone, Line Input and Audio Decoder, Microphone by default. Every choice is selectable before its Hardware provider exists; the node then stays disabled and explains how to enable it. Adding the provider resolves the entry to its concrete label, such as `Microphone - INMP441`.
- Audio cables carry the live/recorded/baked payload through FFT, beat, percussion, feature, spectrum, group, preview and firmware paths, so analysis nodes never read ambient browser state. `MicInput` and `LineInput` stay concrete Hardware providers for wiring and codegen but are not signal nodes and carry no graph cables.
- The selected source names the same **role** in both environments, not the same device. **Microphone** is the computer's microphone in the app and the attached microphone on hardware. **Audio Decoder** is the in-app music player in preview and the Music Player's decoder tap on hardware. The browser cannot sample an attached controller's peripherals.
- PCM1802 line-in (ESP32-S3) captures a player's line-level DAC output (never a bridge-tied speaker output). The part owns MCLK, BCLK, LRCLK and DOUT, exposes left/right/both channel selection and feeds the same FastLED audio processor as the microphone path. Preview uses the browser/OS source.
- The Audio node's **Source** input switches source at run time ([user guide](../user/switching-audio-sources.md)). `state/audio/audioSourceSwitch.ts` owns the rules both sides run: the list is the bench's sources, one per kind in menu order; a bool wire steps on each debounced press, anything else picks by position (rounded, wrapping); `audioSwitchProblems` names what a board or build cannot do. Firmware opens every source at once, each on its own I2S port, and feeds one FastLED `Processor` from the active one: in a Music Player build the decoder tap's analysis task reads the capture input in place of the ring (`playerSketchGenerator.ts`, `codegen/player/playerAudioSwitch.ts`); in a single-board sketch `updateAudio` reads every input and hands over the active one's blocks (`audioEngineCpp.ts`).
- Collection shows compile against the player-hosted audio globals. The pinned ESP32-audioI2S callback queues decoded PCM before I2S/DAC output, and FastLED's Processor derives EQ bands, beat and BPM from it. The baked show envelope is a startup and decoder-failure fallback only.
- Microphone and amplifier parts and their chain model are in [audio detectors and hardware](../design/audio-detectors-and-hardware.md#hardware-microphones-and-amplifiers).

A `Storage` capability abstracts the root hardware graph's providers: the SD Card part, onboard flash and the USB transfer path. It defaults only when there is one provider; otherwise the choice is explicit. SD Card stays a workbench-only part used by the music-synchronised player.
