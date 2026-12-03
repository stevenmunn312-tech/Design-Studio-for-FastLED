// The part types this app version can drive.
//
// A part type is code: a node type whose preview, firmware, ports and pin
// rules are written once, and which reads everything that differs between two
// parts of that type from the part's manifest block. A manifest names its part
// types; the app loads a downloaded part only when it knows at least one of
// them and the part's chip is one that type's code can drive. See
// docs/plans/downloadable-parts.md, "Model" and "Part type registry".
//
// Type ids are node type ids and, like every vocabulary word, permanent once
// v1.0.0 ships. A rename keeps the old id in `aliases`.

import { CHIPSET_OPTIONS } from '../../state/output/chipsetOptions'
import { LIGHT_SENSOR_DEVICES } from '../../state/peripherals/lightDevices'
import { ENVIRONMENT_SENSOR_DEVICES } from '../../state/peripherals/environmentDevices'
import { MOTION_VECTOR_DEVICES } from '../../state/peripherals/motionVectorDevices'
import { TOUCH_PAD_DEVICES } from '../../state/peripherals/touchPadDevices'
import { RTC_DEVICES } from '../../state/peripherals/rtcDevices'
import type { PartBlockKey } from './manifest/blockSpecs'
import { GPIO_EXPANDER_DEVICES } from './manifest/gpioExpanderBlock'
import { ADC_EXPANDER_DEVICES } from './manifest/adcExpanderBlock'
import { I2C_MULTIPLEXER_DEVICES } from './manifest/i2cMultiplexerBlock'

export interface PartTypeDefinition {
  /** The node type that drives parts of this type. */
  nodeType: string
  /** The node property that holds the chosen part's id. */
  property: 'partId' | 'model'
  /**
   * The manifest block this type reads. Absent while the type's per-part facts
   * still live in code, which is also why such a type is not `downloadable`.
   */
  block?: PartBlockKey
  /**
   * True when a part of this type may leave `block` out: the type has a
   * second transport that needs no block (an LDR module is read as a raw
   * analog level, with no `lightSensor` calibration).
   */
  blockOptional?: boolean
  /**
   * Blocks that file a part under this type in some role other than the type's own `block`: a part
   * carries `block` or exactly one of these, never both and never none. The LED output's data link
   * and level shifter are accessories, so none of them is ever an LED product.
   */
  accessoryBlocks?: readonly PartBlockKey[]
  /**
   * Further blocks the type reads, which a part of the type must carry. Used
   * when the facts of one part type are split across two blocks, as a colour
   * TFT's are: the shared `display` block and its own `tftPanel`.
   */
  requiredBlocks?: readonly PartBlockKey[]
  /** The block field that names the chip, when the code chooses behaviour by it. */
  deviceField?: 'device' | 'controller' | 'chipset'
  /**
   * Chips the code can drive, matched exactly against `deviceField`. Absent
   * when the field only describes the part and no code reads it.
   */
  devices?: readonly string[]
  /**
   * Whether a part that ships outside the app may use this type. False until
   * the type has been audited to read every per-part fact from its block, with
   * no branch on a bundled part's id; phase A step 3 of the plan flips these.
   */
  downloadable: boolean
  /** Earlier ids for this type that saved manifests may still use. */
  aliases?: readonly string[]
}

const type = (definition: Omit<PartTypeDefinition, 'property' | 'downloadable'> &
  Partial<Pick<PartTypeDefinition, 'property' | 'downloadable'>>): PartTypeDefinition =>
  ({ property: 'partId', downloadable: false, ...definition })

export const PART_TYPES: readonly PartTypeDefinition[] = [
  // LED outputs. `MatrixOutput` is every LED output form; an LED product is its `ledOutput` block,
  // stamped into the node's own properties (state/output/ledProduct.ts), and the chipset is code
  // (a FastLED template argument), so the list is the app's closed `CHIPSET_OPTIONS`. The NLED data
  // link (`pixelDataExtender`) and the 74AHCT125 level shifter (`levelShifter`) are also filed under
  // the type, for the shelf and for the selects that name them (`dataLinkPartId` on an output,
  // `levelShifterPartId` on the Board). They are accessories, not LED products: a part carries
  // `ledOutput` or one accessory block, never both, and only a part with `ledOutput` is offered in
  // the LED product picker, so an accessory can never be picked as an LED product.
  type({ nodeType: 'MatrixOutput', block: 'ledOutput', accessoryBlocks: ['pixelDataExtender', 'levelShifter'], deviceField: 'chipset', devices: CHIPSET_OPTIONS, downloadable: true }),
  // Power
  // The converter picture reads a part's measured pads (`converterPadsMm`) or the block's `terminalPositions`.
  // A supply that names no part is the user's own, rated off its label (`uncataloguedDefault`).
  type({ nodeType: 'PowerSupply', block: 'powerSupply', downloadable: true }),
  type({ nodeType: 'PowerConverter', block: 'powerConverter', downloadable: true }),
  type({ nodeType: 'BatteryPack', block: 'batteryCell', downloadable: true }),
  type({ nodeType: 'BatteryModule', block: 'batteryModule', downloadable: true }),
  type({ nodeType: 'PdTriggerSource', block: 'pdTrigger', downloadable: true }),
  type({ nodeType: 'PowerMonitorInput', block: 'powerMonitor', deviceField: 'device', devices: ['INA219B', 'INA226', 'INA260'], downloadable: true }),
  // Switching
  type({ nodeType: 'RelayOutput', block: 'relay', downloadable: true }),
  // A contactor carries no signal: a relay or Power Switch channel drives its coil, and the
  // AC plan reads its `contactor` coil and `mainsSwitch` ratings (build/power/mainsBanks.ts).
  type({ nodeType: 'Contactor', block: 'contactor', requiredBlocks: ['mainsSwitch'], downloadable: true }),
  // A plain LED strip (`pwmLedLoad`) is filed under the type as the switch's load, named by the
  // node's `strips` list. It is an accessory: only a part with `mosfet` is offered as the board.
  type({ nodeType: 'PowerSwitchOutput', block: 'mosfet', accessoryBlocks: ['pwmLedLoad'], downloadable: true }),
  type({ nodeType: 'DarlingtonDriverOutput', block: 'driverChip', deviceField: 'device', devices: ['ULN2803A'], downloadable: true }),
  // Pins for other parts (state/peripherals/gpioExpander.ts). No part is bundled: the first
  // needs a verified render, so the type exists for the library to fill.
  type({ nodeType: 'GpioExpander', block: 'gpioExpander', deviceField: 'device', devices: GPIO_EXPANDER_DEVICES, downloadable: true }),
  // Analog inputs for other parts (state/peripherals/adcExpander.ts). None bundled, as above.
  type({ nodeType: 'AdcExpander', block: 'adcExpander', deviceField: 'device', devices: ADC_EXPANDER_DEVICES, downloadable: true }),
  // Downstream I2C buses for other parts (state/peripherals/i2cMultiplexer.ts). None bundled, as above.
  type({ nodeType: 'I2cMultiplexer', block: 'i2cMultiplexer', deviceField: 'device', devices: I2C_MULTIPLEXER_DEVICES, downloadable: true }),
  type({ nodeType: 'PwmDriverOutput', block: 'pwmDriver', deviceField: 'device', devices: ['PCA9685'], downloadable: true }),
  type({ nodeType: 'CoolingFanOutput', block: 'fan', downloadable: true }),
  type({ nodeType: 'BuzzerOutput', block: 'buzzer', downloadable: true }),
  // Sensors
  type({ nodeType: 'LightInput', block: 'lightSensor', blockOptional: true, deviceField: 'device', devices: LIGHT_SENSOR_DEVICES, downloadable: true }),
  type({ nodeType: 'EnvironmentInput', block: 'environmentSensor', deviceField: 'device', devices: ENVIRONMENT_SENSOR_DEVICES, downloadable: true }),
  type({ nodeType: 'MotionVectorInput', block: 'motionVectorSensor', deviceField: 'device', devices: MOTION_VECTOR_DEVICES, downloadable: true }),
  // A chip listed beside the one a driver was written for speaks the same protocol on the same
  // pins, so its parts are data: the LD2410 family shares one UART frame, and every Trig/Echo
  // ranger is timed the same way (its range, trigger pulse and Echo level are block facts).
  type({ nodeType: 'PresenceInput', block: 'presenceSensor', deviceField: 'device', devices: ['HLK-LD2410C', 'HLK-LD2410B', 'HLK-LD2410'], downloadable: true }),
  type({
    nodeType: 'DistanceInput', block: 'distanceSensor', deviceField: 'device',
    devices: ['HC-SR04', 'HC-SR04P', 'RCWL-1601', 'JSN-SR04T', 'AJ-SR04M', 'VL53L0X', 'VL53L1X', 'VL53L4CD'], downloadable: true,
  }),
  type({ nodeType: 'TemperatureInput', block: 'temperatureSensor', deviceField: 'device', devices: ['DS18B20'], downloadable: true }),
  type({ nodeType: 'MotionInput', block: 'motionSensor', downloadable: true }),
  type({ nodeType: 'DigitalSensorInput', block: 'digitalSensor', downloadable: true }),
  type({ nodeType: 'AnalogSensorInput', block: 'analogSensor', downloadable: true }),
  // Controls
  // A Button or Potentiometer that names no part is the generic module the app has always drawn
  // (`uncataloguedDefault`); one node reads one part, so every row of a Button is that part.
  type({ nodeType: 'ButtonBank', block: 'button', downloadable: true }),
  type({ nodeType: 'PotInput', block: 'potentiometer', downloadable: true }),
  // A touch module carries `touchSensor`. A bare electrode on the controller's own touch pin
  // carries `touchElectrode` instead, which is why the block is optional.
  type({ nodeType: 'TouchButtonInput', block: 'touchSensor', blockOptional: true, downloadable: true }),
  type({ nodeType: 'TouchPadInput', block: 'touchPad', deviceField: 'device', devices: TOUCH_PAD_DEVICES, downloadable: true }),
  type({ nodeType: 'JoystickInput', block: 'joystick', downloadable: true }),
  type({ nodeType: 'EncoderInput', block: 'encoder', downloadable: true }),
  type({ nodeType: 'KeypadInput', block: 'keypad', downloadable: true }),
  type({ nodeType: 'IRRemoteInput', block: 'irReceiver', downloadable: true }),
  // Displays
  type({ nodeType: 'InfoDisplay', block: 'display', deviceField: 'controller', devices: ['SSD1306', 'SH1106G', 'SSD1309'], downloadable: true }),
  // The chips are the ones with a register sequence in `tftInitSequence`; the module's colour order,
  // scan direction, inversion, window offsets and glass size are its `tftPanel` and `display` blocks.
  type({ nodeType: 'TransportDisplay', block: 'display', requiredBlocks: ['tftPanel'], deviceField: 'controller', devices: ['ST7789V', 'ILI9341', 'ST7735S', 'ST7735R', 'GC9A01', 'GC9A01A'], downloadable: true }),
  type({ nodeType: 'SegmentDisplay', block: 'display', deviceField: 'controller', devices: ['TM1637', 'MAX7219', 'HT16K33'], downloadable: true }),
  // Audio. The chips are the ones the type's code can drive: the microphone's
  // FastLED factories and the app's SPH0645 adapter, the PCM1802 receive path, and the
  // I2S DACs and amplifiers (the amplifier property is `model`, kept for saves). A power
  // amplifier takes line level whatever its chip, so its `device` only describes it; its block is
  // optional because the passive 4 ohm speaker is filed under the type for the shelf and has
  // no amplifier facts, and only a part carrying the block is ever offered as an amplifier.
  type({ nodeType: 'MicInput', block: 'microphone', deviceField: 'device', devices: ['INMP441', 'ICS-43434', 'GenericMEMS', 'SPH0645LM4H'], downloadable: true }),
  type({ nodeType: 'LineInput', block: 'lineInput', deviceField: 'device', devices: ['PCM1802'], downloadable: true }),
  type({ nodeType: 'Amplifier', property: 'model', block: 'i2sAudio', deviceField: 'device', devices: ['MAX98357A', 'PCM5102A', 'UDA1334A'], downloadable: true }),
  type({ nodeType: 'PowerAmplifier', block: 'powerAmp', blockOptional: true, downloadable: true }),
  // UART player: `device` selects the command protocol the firmware carries (the DFPlayer's
  // native 10-byte frame); supply, baud, the gap between commands and the boot delay are data.
  type({ nodeType: 'DFPlayerOutput', block: 'uartPlayer', deviceField: 'device', devices: ['DFPlayer'], downloadable: true }),
  // Communication, storage and time. DmxTransceiver, MidiInterface and RtcModule name the
  // chip family their code is written for; SDCard's firmware is the same for every module,
  // so its block carries only what may be fed to it and it has no `devices` list.
  type({ nodeType: 'EthernetModule', block: 'ethernet', deviceField: 'controller', devices: ['W5500'], downloadable: true }),
  // Half-duplex RS-485 transceivers with the MAX485's RO, RE, DE, DI pins (the 3.3 V ones say so in
  // `rxLogicVolts`), and the optocouplers a MIDI input is built round, which all pull RX low for a 0.
  // A DMX fixture (`dmxFixture`) is filed under the transceiver as what hangs on its line, named
  // by a DMX Fixture node's `fixturePartId`. It is an accessory: only a part with `rs485` is the board.
  type({ nodeType: 'DmxTransceiver', block: 'rs485', accessoryBlocks: ['dmxFixture'], deviceField: 'device', devices: ['MAX485', 'MAX3485', 'SP3485', 'SN75176'], downloadable: true }),
  type({ nodeType: 'MidiInterface', block: 'midiDin', deviceField: 'device', devices: ['H11L1MS', 'H11L1', '6N138', '6N137'], downloadable: true }),
  type({ nodeType: 'SDCard', block: 'sdCard', downloadable: true }),
  type({ nodeType: 'RtcModule', block: 'rtc', deviceField: 'device', devices: RTC_DEVICES, downloadable: true }),
]

const BY_ID = new Map<string, PartTypeDefinition>()
for (const definition of PART_TYPES) {
  BY_ID.set(definition.nodeType, definition)
  for (const alias of definition.aliases ?? []) BY_ID.set(alias, definition)
}

/** The part type a manifest names, by current id or alias; undefined when this app lacks it. */
export function partTypeById(id: string): PartTypeDefinition | undefined {
  return BY_ID.get(id)
}

/** Whether `definition`'s code can drive a part whose block names `device`. */
export function partTypeDrivesDevice(definition: PartTypeDefinition, block: unknown): boolean {
  if (!definition.deviceField || !definition.devices) return true
  if (block === undefined && (definition.blockOptional || definition.accessoryBlocks)) return true
  if (typeof block !== 'object' || block === null) return false
  const device = (block as Record<string, unknown>)[definition.deviceField]
  return typeof device === 'string' && definition.devices.includes(device)
}
