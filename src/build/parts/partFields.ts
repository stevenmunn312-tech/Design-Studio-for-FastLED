import { gpioExpanderAddressOptions } from '../../state/peripherals/gpioExpander'
import { adcExpanderAddressOptions } from '../../state/peripherals/adcExpander'
import { i2cMultiplexerAddressOptions } from '../../state/peripherals/i2cMultiplexer'
import { PD_TRIGGER_PART_ID, pdTriggerVoltageOptions } from '../../state/peripherals/pdTrigger'
import { CONVERTER_FEED_LABELS } from '../../state/peripherals/powerConverter'
import { BATTERY_MODULE_USES } from '../../state/peripherals/battery'
import { POWER_SUPPLY_CURRENT_A, POWER_SUPPLY_VOLTAGE } from '../../state/peripherals/powerSupply'
import { PROTECTED_SWITCH_PART_ID, protectedSwitchLimitBoundsA } from '../../state/peripherals/powerSwitch'
import { requireDefaultSpec } from '../../state/peripherals/partSpec'
import { BREAKER_CURVE_OPTIONS, BREAKER_RATING_A, MAINS_VOLTAGES } from '../../state/peripherals/contactor'
/**
 * The settings a hardware-only part carries, beyond the module it is.
 *
 * Listed here because these parts have no node body for the generic property
 * editor to render into — and anything omitted becomes unreachable rather than
 * merely hidden. The SD card's output mode and volume were exactly that for one
 * commit: real settings, one of them board-validated, with nowhere left to
 * enter them once the node left the canvas.
 */
/** An I2S decoder's volume steps (ESP32-audioI2S `setVolume`, 0–21). */
export const DECODER_MAX_VOLUME = 21

export type PartField =
  | { key: string; label: string; kind: 'pin' }
  | {
    key: string; label: string; kind: 'select'
    /** The choices for the type's default part, which is what a node without a part id offers. */
    options: readonly string[]
    /** The choices the node's own part offers, when they depend on which part it is. */
    optionsFor?: (properties: Record<string, unknown>) => readonly string[]
  }
  | { key: string; label: string; kind: 'number'; min: number; max: number }
  | { key: string; label: string; kind: 'toggle' }

/** The upstream circuit of a mains switch, read by the AC plan (build/power/mainsBanks.ts). */
const MAINS_CIRCUIT_FIELDS: readonly PartField[] = [
  { key: 'mainsVac', label: 'Mains V', kind: 'select', options: MAINS_VOLTAGES },
  { key: 'breakerA', label: 'Breaker A', kind: 'number', min: BREAKER_RATING_A.min, max: BREAKER_RATING_A.max },
  { key: 'breakerCurve', label: 'Breaker curve', kind: 'select', options: BREAKER_CURVE_OPTIONS },
]

/**
 * Settings a hardware-only part edits through a picker of its own, because
 * the choices are the channels on the bench rather than a fixed list
 * (`ChannelRefField` in HardwarePartBody). Listed so the reachability test
 * knows they have an editor.
 */
export const CHANNEL_PICKER_FIELDS: Record<string, readonly string[]> = {
  PowerSupply: ['switchedBy'],
  Contactor: ['coilDriver'],
}

/**
 * Lists a part's popup edits in a section of its own (`PwmStripsField` in
 * HardwarePartBody): the plain LED strips a switch or driver carries.
 */
export const LIST_EDITOR_FIELDS: Record<string, readonly string[]> = {
  PowerSwitchOutput: ['strips'],
  PwmDriverOutput: ['strips'],
}

export const PART_FIELDS: Record<string, readonly PartField[]> = {
  // How the switch is wired is a fact about the bench, as it is for each
  // Button row.
  EncoderInput: [
    { key: 'pullup', label: 'Internal pull-up', kind: 'toggle' },
  ],
  DFPlayerOutput: [
    { key: 'uartRxPin', label: 'TX', kind: 'pin' },
    { key: 'uartTxPin', label: 'RX', kind: 'pin' },
    { key: 'busyPin', label: 'BUSY', kind: 'pin' },
    { key: 'audioOutput', label: 'Audio out', kind: 'select', options: ['Speaker', 'Line Out'] },
  ],
  CoolingFanOutput: [
    { key: 'pwmPin', label: 'PWM', kind: 'pin' },
    { key: 'tachPin', label: 'RPM', kind: 'pin' },
  ],
  BuzzerOutput: [
    { key: 'sigPin', label: 'SIG', kind: 'pin' },
  ],
  DarlingtonDriverOutput: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ key: `drive${n}Pin`, label: `${n}B`, kind: 'pin' as const })),
  RelayOutput: [
    { key: 'in1Pin', label: 'IN1', kind: 'pin' },
    { key: 'in2Pin', label: 'IN2', kind: 'pin' },
    { key: 'in3Pin', label: 'IN3', kind: 'pin' },
    { key: 'in4Pin', label: 'IN4', kind: 'pin' },
    { key: 'in5Pin', label: 'IN5', kind: 'pin' },
    { key: 'in6Pin', label: 'IN6', kind: 'pin' },
    { key: 'in7Pin', label: 'IN7', kind: 'pin' },
    { key: 'in8Pin', label: 'IN8', kind: 'pin' },
    // Shown only while a supply names one of its channels under Switched by.
    ...MAINS_CIRCUIT_FIELDS,
  ],
  // Coil driven by is its own picker: its choices are the channels on the bench.
  Contactor: MAINS_CIRCUIT_FIELDS,
  // PWM on the LR7843. A board that prints a letter per channel (the
  // Mosfetti's A to D) is labelled by its silkscreen before this is read.
  PowerSwitchOutput: [
    { key: 'signalPin', label: 'PWM', kind: 'pin' },
    ...[2, 3, 4, 5, 6, 7, 8].map((n) => ({ key: `signal${n}Pin`, label: `IN${n}`, kind: 'pin' as const })),
    // A protected switch's (the eFuse 5 Click's) lines and settings; shown
    // only for one (`powerSwitchPropertyEnabled`).
    { key: 'faultPin', label: 'FLT', kind: 'pin' },
    { key: 'powerGoodPin', label: 'PGD', kind: 'pin' },
    { key: 'sdaPin', label: 'SDA', kind: 'pin' },
    { key: 'sclPin', label: 'SCL', kind: 'pin' },
    { key: 'currentLimitA', label: 'Current limit (A)', kind: 'number', ...requireDefaultSpec(protectedSwitchLimitBoundsA(PROTECTED_SWITCH_PART_ID), 'protected switch limit') },
    { key: 'loadCurrentA', label: 'Load current (A)', kind: 'number', min: 0, max: 5 },
    { key: 'loadVoltage', label: 'Load rail (V)', kind: 'number', min: 0, max: 60 },
  ],
  MicInput: [
    { key: 'channel', label: 'Channel', kind: 'select', options: ['Left', 'Right'] },
  ],
  LineInput: [
    { key: 'i2sMclk', label: 'SCK / MCLK', kind: 'pin' },
    { key: 'i2sBclk', label: 'BCK', kind: 'pin' },
    { key: 'i2sLrclk', label: 'LRCK / WS', kind: 'pin' },
    { key: 'i2sDout', label: 'DOUT', kind: 'pin' },
    { key: 'channel', label: 'Channel', kind: 'select', options: ['Both', 'Left', 'Right'] },
  ],
  Amplifier: [
    { key: 'i2sBclk', label: 'BCLK', kind: 'pin' },
    { key: 'i2sLrc', label: 'LRC / WS', kind: 'pin' },
    { key: 'i2sDout', label: 'DIN', kind: 'pin' },
    { key: 'maxVolume', label: 'Max volume (0–21)', kind: 'number', min: 0, max: DECODER_MAX_VOLUME },
  ],
  // `feeds` is shown only for a module whose catalogue entry offers both jobs.
  // The figures off the supply's own label.
  PowerSupply: [
    { key: 'voltage', label: 'Volts', kind: 'number', min: POWER_SUPPLY_VOLTAGE.min, max: POWER_SUPPLY_VOLTAGE.max },
    { key: 'ratedCurrentA', label: 'Rated amps', kind: 'number', min: POWER_SUPPLY_CURRENT_A.min, max: POWER_SUPPLY_CURRENT_A.max },
  ],
  PowerConverter: [
    { key: 'feeds', label: 'Feeds', kind: 'select', options: Object.values(CONVERTER_FEED_LABELS) },
    { key: 'sourceVoltage', label: 'Source V', kind: 'number', min: 5, max: 48 },
  ],
  // Shown only for a board that both protects and charges.
  BatteryModule: [
    { key: 'use', label: 'Use', kind: 'select', options: BATTERY_MODULE_USES },
  ],
  BatteryPack: [
    { key: 'series', label: 'Series', kind: 'number', min: 1, max: 8 },
    { key: 'parallel', label: 'Parallel', kind: 'number', min: 1, max: 20 },
  ],
  PdTriggerSource: [
    {
      key: 'requestedVoltage', label: 'Requested V', kind: 'select',
      options: pdTriggerVoltageOptions(PD_TRIGGER_PART_ID),
      optionsFor: (properties) => pdTriggerVoltageOptions(properties.partId),
    },
  ],
  // The transceiver's three GPIOs, which a DMX node set to DMX512 reads
  // through. Its UART is allocated, so there is no field for it.
  DmxTransceiver: [
    { key: 'dmxRxPin', label: 'RO', kind: 'pin' },
    { key: 'dmxTxPin', label: 'DI', kind: 'pin' },
    { key: 'dmxEnablePin', label: 'DE/RE', kind: 'pin' },
  ],
  // The wing's MIDI_RX, which every MIDI node set to DIN reads through.
  MidiInterface: [
    { key: 'midiRxPin', label: 'MIDI_RX', kind: 'pin' },
  ],
  // The DS3231's own I2C pair, which a Clock set to DS3231 reads through.
  RtcModule: [
    { key: 'sdaPin', label: 'SDA', kind: 'pin' },
    { key: 'sclPin', label: 'SCL', kind: 'pin' },
  ],
  I2cMultiplexer: [
    { key: 'sdaPin', label: 'SDA', kind: 'pin' },
    { key: 'sclPin', label: 'SCL', kind: 'pin' },
    { key: 'resetPin', label: 'RESET', kind: 'pin' },
    { key: 'i2cAddress', label: 'Address', kind: 'select', options: [], optionsFor: (properties) => i2cMultiplexerAddressOptions(properties.partId) },
  ],
  AdcExpander: [
    { key: 'sdaPin', label: 'SDA', kind: 'pin' },
    { key: 'sclPin', label: 'SCL', kind: 'pin' },
    { key: 'i2cAddress', label: 'Address', kind: 'select', options: [], optionsFor: (properties) => adcExpanderAddressOptions(properties.partId) },
  ],
  GpioExpander: [
    { key: 'sdaPin', label: 'SDA', kind: 'pin' },
    { key: 'sclPin', label: 'SCL', kind: 'pin' },
    // No part is bundled, so the choices are always the node's own part's.
    { key: 'i2cAddress', label: 'Address', kind: 'select', options: [], optionsFor: (properties) => gpioExpanderAddressOptions(properties.partId) },
  ],
  EthernetModule: [
    { key: 'sckPin', label: 'SCLK', kind: 'pin' },
    { key: 'mosiPin', label: 'MOSI', kind: 'pin' },
    { key: 'misoPin', label: 'MISO', kind: 'pin' },
    { key: 'csPin', label: 'SCNn', kind: 'pin' },
    { key: 'intPin', label: 'INTn', kind: 'pin' },
    { key: 'resetPin', label: 'RSTn', kind: 'pin' },
  ],
  // Storage, and only storage. Audio output is derived from the parts present
  // (state/audio/audioOutput.ts) rather than set here.
  SDCard: [
    { key: 'sdCsPin', label: 'CS', kind: 'pin' },
    { key: 'sdSckPin', label: 'SCK', kind: 'pin' },
    { key: 'sdMosiPin', label: 'MOSI', kind: 'pin' },
    { key: 'sdMisoPin', label: 'MISO', kind: 'pin' },
  ],
  // These are semantic fallbacks only. HardwarePartBody resolves the selected
  // catalogue entry first because the square module prints SCL/SDA/RST/BL
  // while the touch module prints SCK/MOSI/RESET/LED for the same roles.
  TransportDisplay: [
    { key: 'sckPin', label: 'SCK', kind: 'pin' },
    { key: 'mosiPin', label: 'MOSI', kind: 'pin' },
    { key: 'misoPin', label: 'MISO', kind: 'pin' },
    { key: 'csPin', label: 'CS', kind: 'pin' },
    { key: 'dcPin', label: 'DC', kind: 'pin' },
    { key: 'resetPin', label: 'RESET', kind: 'pin' },
    { key: 'backlightPin', label: 'BACKLIGHT', kind: 'pin' },
    { key: 'touchCsPin', label: 'TOUCH CS', kind: 'pin' },
    { key: 'touchIrqPin', label: 'TOUCH IRQ', kind: 'pin' },
    { key: 'touchSckPin', label: 'TOUCH SCK', kind: 'pin' },
    { key: 'touchMosiPin', label: 'TOUCH MOSI', kind: 'pin' },
    { key: 'touchMisoPin', label: 'TOUCH MISO', kind: 'pin' },
    // 8-bit parallel lines. Labelled as the shield silkscreens them, so the
    // field beside a jumper reads the same as the pad it goes to; which of
    // these a panel shows is `transportDisplayPinKeysForProps`'s answer.
    { key: 'wrPin', label: 'LCD_WR', kind: 'pin' },
    { key: 'rdPin', label: 'LCD_RD', kind: 'pin' },
    { key: 'd0Pin', label: 'LCD_D0', kind: 'pin' },
    { key: 'd1Pin', label: 'LCD_D1', kind: 'pin' },
    { key: 'd2Pin', label: 'LCD_D2', kind: 'pin' },
    { key: 'd3Pin', label: 'LCD_D3', kind: 'pin' },
    { key: 'd4Pin', label: 'LCD_D4', kind: 'pin' },
    { key: 'd5Pin', label: 'LCD_D5', kind: 'pin' },
    { key: 'd6Pin', label: 'LCD_D6', kind: 'pin' },
    { key: 'd7Pin', label: 'LCD_D7', kind: 'pin' },
  ],
  Display: [
    { key: 'sckPin', label: 'SCK', kind: 'pin' },
    { key: 'mosiPin', label: 'MOSI', kind: 'pin' },
    { key: 'misoPin', label: 'MISO', kind: 'pin' },
    { key: 'csPin', label: 'CS', kind: 'pin' },
    { key: 'dcPin', label: 'DC', kind: 'pin' },
    { key: 'resetPin', label: 'RESET', kind: 'pin' },
    { key: 'backlightPin', label: 'BACKLIGHT', kind: 'pin' },
    { key: 'touchCsPin', label: 'TOUCH CS', kind: 'pin' },
    { key: 'touchIrqPin', label: 'TOUCH IRQ', kind: 'pin' },
    { key: 'touchSckPin', label: 'TOUCH SCK', kind: 'pin' },
    { key: 'touchMosiPin', label: 'TOUCH MOSI', kind: 'pin' },
    { key: 'touchMisoPin', label: 'TOUCH MISO', kind: 'pin' },
  ],
}

/** The choices a select field offers this node: its own part's when the field says they differ. */
export function partFieldOptions(
  field: Extract<PartField, { kind: 'select' }>,
  properties: Record<string, unknown>,
): readonly string[] {
  return field.optionsFor ? field.optionsFor(properties) : field.options
}

/** Non-pin settings whose single editing surface is the hardware popup. */
export function isHardwarePartField(nodeType: string, key: string): boolean {
  return (PART_FIELDS[nodeType]?.some((field) => field.key === key) ?? false)
    || (LIST_EDITOR_FIELDS[nodeType]?.includes(key) ?? false)
}
