// Moving a part's pins when the board changes — and knowing when not to.
//
// "Edit a pin and the part is yours" is the rule the design note states, and
// until now it was not implemented: `micPinsAreDefault` existed for exactly
// this and was never called, so every board change rewrote a microphone's I2S
// pins whether or not they had been wired by hand. A board someone has wired
// differently is a fact about their bench, not a preference to correct.
//
// Ownership is recorded rather than guessed. When the app assigns a pin it also
// remembers the value it assigned; a pin still holding that value is the app's
// to move, and a pin holding anything else is the user's to keep. No heuristic
// about "does this look like a default", no coincidences, and it survives a
// round trip through a saved project.
//
// And it is remembered *per board*. Wiring a pin by hand is a decision about
// the board in front of you — the same reason `micOverridesByFqbn` keeps the
// microphone's settings per upload target rather than in one global bucket —
// so an edit is kept for the board it was made on, applied again the next time
// that board is selected, and ignored on every other.
//
// That last part is the whole point. A project already built and enclosed uses
// the pins it is soldered to, not the pins most people use: an ESP8266 LED run
// on a non-standard data pin had that pin overwritten with the default on
// every board change, so each reflash produced dark LEDs, a pin edit, and
// another flash — every time. Following the suggested pins is right for a new
// build and wrong for one that already exists, and only the user knows which
// they have. Remembering what they chose is how the app stops asking.

import { environmentPinKeys, environmentTransport } from '../../state/peripherals/environmentSensor'
import { darlingtonPinKeys } from '../../state/peripherals/darlingtonDriver'
import type { StudioNode } from '../../state/graphStore'
import type { PhysicalBoardProfile } from '../boards/boardProfiles'
import { assignPartPins, type PartPinRequest } from '../parts/partPinAssignment'
import { isPartPinRef } from '../parts/partReferences'
import { micPinDefaultsForBoard, micPinIsDefault } from './micPinDefaults'
import { outputForm } from '../../state/output/ledOutputForm'
import { KEYPAD_MAX_COL_KEYS, KEYPAD_MAX_ROW_KEYS, keypadColKeys, keypadRowKeys } from '../../state/peripherals/keypad'
import { profileI2cDefault } from '../boards/boardI2cDefaults'
import { fixedSpiPins } from '../boards/boardSpiPins'
import { boardOffersPins } from '../boards/boardPinPolicy'
import {
  SPI_CHIPSETS,
  stereoVuPinKeys,
  oledTransportForProps,
  tftTransportForProps,
  segmentControllerForProps,
  transportDisplayPinKeysForProps,
} from '../../state/nodeLibrary'
import { OLED_TRANSPORT_PINS } from '../../state/displays/oledSurface'
import { sdSpiPinsForBoard, type SdSpiPins } from './sdPinDefaults'
import { cardPinsOnBus, isSpiPanel, panelPinsOnBus, spiBusOf, type SharedSpiBus } from './sharedSpiBus'
import { normalizeButtonBankEntries, type ButtonBankEntry } from '../../state/player/buttonBank'
import { touchButtonTransport } from '../../state/peripherals/touchButton'
import { integratedPinsFor, integratedSdSlotForBoard } from '../boards/integratedBoardHardware'
import { relayMaxPinKeys, relayPinKeys } from '../../state/peripherals/relayModule'
import {
  ALL_POWER_SWITCH_CHANNELS, PROTECTED_SWITCH_I2C_PIN_KEYS, PROTECTED_SWITCH_INPUT_PIN_KEYS, powerSwitchPinKeys, protectedSwitchSpec,
  powerSwitchPwmHz,
} from '../../state/peripherals/powerSwitch'
import { lightSensorPinKeys, lightSensorTransport } from '../../state/peripherals/lightSensor'
import { distanceSensorPinKeys, distanceSensorTransport } from '../../state/peripherals/distanceSensor'
import { i2cMultiplexerResetPin } from '../../state/peripherals/i2cMultiplexer'

/** Property holding the values the app last assigned, keyed by pin property. */
export const ASSIGNED_PINS_KEY = 'assignedPins'
/** Property holding the board those assignments were made for. */
export const ASSIGNED_BOARD_KEY = 'assignedPinsBoard'
/** Property holding pins the user chose, kept per board so returning to a
 *  board brings its own wiring back. */
export const USER_PINS_KEY = 'userPinsByBoard'

/**
 * Property holding every pin the part last held on each board, the app's
 * picks as well as the user's. The user's are kept outright through
 * `USER_PINS_KEY`; this is what lets the app's own picks come back too, so an
 * LED output on GPIO 13 of an ESP32 is on 13 again after a visit to an S3.
 */
export const PIN_HISTORY_KEY = 'pinsByBoard'

type PinsByBoard = Record<string, Record<string, number>>

function pinsByBoardAt(properties: Record<string, unknown>, key: string): PinsByBoard {
  const stored = properties[key]
  return stored && typeof stored === 'object' ? { ...(stored as PinsByBoard) } : {}
}

/** The user's own pin choices, per board. */
export function userPinsByBoard(properties: Record<string, unknown>): PinsByBoard {
  return pinsByBoardAt(properties, USER_PINS_KEY)
}

/**
 * The pins each hardware part owns, and where they come from on a board.
 *
 * `peripheral` names a slot in the board profile's `peripheralPins` — a fixed
 * function of the pads rather than any free GPIO, which is why an I2S trio
 * cannot simply be allocated from the general pool.
 */
interface PartPinPlan {
  /** Pin properties this part carries, in assignment order. */
  keys: string[]
  /**
   * Keys for one exact module, where a node type covers several.
   *
   * A Segment Display is a TM1637's CLK and DIO or a MAX7219's CLK, DIN and
   * load line. Retargeting the union would hand out pins the generated sketch
   * never drives, and retargeting the wrong pair would leave the real ones
   * pointing at the board being left.
   */
  keysFor?: (properties: Record<string, unknown>) => string[]
  peripheral?: 'inmp441' | 'max98357'
  /** Field order matching `keys`, for reading the profile's peripheral entry. */
  peripheralFields?: string[]
  /** Capability each key demands, when allocated from the general pool. */
  requests?: PartPinRequest[]
  /** `requests` for a type whose part decides the capability (a touch electrode needs a touch pin). */
  requestsFor?: (properties: Record<string, unknown>) => PartPinRequest[]
  /**
   * Pins to try first for each key, when allocated from the general pool.
   * Without it a movable pin lands on the pool's first free pad, so a part
   * that already sat on a good pin was moved for no reason.
   */
  preferred?: (
    profile: PhysicalBoardProfile | undefined,
    properties: Record<string, unknown>,
    /** Whether the part's current pins were chosen for another board. */
    arriving: boolean,
  ) => Record<string, number[]>
  /**
   * Where the pins come from when the profile names no peripheral entry.
   *
   * A profile knows which pads a specific board exposes and an FQBN only names
   * the chip, so the profile wins — but a board whose profile carries no entry
   * still has a chip-level answer, and losing it would leave the part where it
   * was on a board that cannot reach those pins.
   */
  fromFqbn?: (fqbn: string) => Record<string, number> | null
  fromProfile?: (
    profile: PhysicalBoardProfile | undefined,
    /** The node's own settings, for a plan whose answer depends on the module. */
    properties: Record<string, unknown>,
  ) => Record<string, number> | null
}

export const PART_PIN_PLANS: Record<string, PartPinPlan> = {
  MatrixOutput: {
    keys: ['dataPin', 'clockPin'],
    keysFor: (properties) => SPI_CHIPSETS.has(String(properties.chipset ?? 'WS2812B'))
      ? ['dataPin', 'clockPin']
      : ['dataPin'],
    requests: [
      { key: 'dataPin', capability: 'digitalOutput' },
      { key: 'clockPin', capability: 'digitalOutput' },
    ],
    // On the same board the data lead stays where it is while the board
    // offers that pin, so a starter keeps the bench's lead. Arriving from
    // another board it goes where a newly added output would
    // (`nextFreeLedDataPin`): the board's own FastLED pin, then its pool. The
    // old board's GPIO says nothing about this one — an ESP32's 13 is an S3's
    // SD card MISO.
    preferred: (profile, properties, arriving) => {
      const led = profile?.peripheralPins?.fastLedData
      const current = Number(properties.dataPin)
      return {
        dataPin: [
          ...(!arriving && Number.isFinite(current) ? [current] : []),
          ...(led ? [led.recommendedDefault, ...led.commonAlternatives] : []),
        ],
      }
    },
  },
  MicInput: {
    keys: ['i2sWs', 'i2sSck', 'i2sSd'],
    peripheral: 'inmp441',
    peripheralFields: ['wsLrclk', 'sckBclk', 'sdDout'],
    fromFqbn: (fqbn) => {
      const pins = micPinDefaultsForBoard(fqbn)
      return pins ? { i2sWs: pins.i2sWs, i2sSck: pins.i2sSck, i2sSd: pins.i2sSd } : null
    },
  },
  LineInput: {
    keys: ['i2sMclk', 'i2sBclk', 'i2sLrclk', 'i2sDout'],
    // The ESP32 GPIO matrix can route the three clocks to ordinary output
    // pins and receive the ADC's DOUT on an input-capable pin. Unlike INMP441,
    // no board profile currently carries a preferred PCM1802 quartet.
    requests: [
      { key: 'i2sMclk' },
      { key: 'i2sBclk' },
      { key: 'i2sLrclk' },
      { key: 'i2sDout', capability: 'digitalInput' },
    ],
  },
  StereoVuMeter: {
    keys: ['leftDataPin', 'rightDataPin', 'leftClockPin', 'rightClockPin'],
    // Clock lines move only when the chipset reads them, as for the LED output.
    keysFor: (properties) => [...stereoVuPinKeys(properties)],
    requests: [
      { key: 'leftDataPin' }, { key: 'rightDataPin' },
      { key: 'leftClockPin', capability: 'digitalOutput' }, { key: 'rightClockPin', capability: 'digitalOutput' },
    ],
  },
  Amplifier: {
    keys: ['i2sBclk', 'i2sLrc', 'i2sDout'],
    peripheral: 'max98357',
    peripheralFields: ['bclk', 'lrc', 'din'],
    /*
     * Only a handful of profiles name a curated `max98357` pinout, and without
     * a fallback the rest could not move this part at all: `next` came back
     * null and the retarget skipped it, so changing board left the amplifier
     * pointing at the old board's pins — sometimes at pads the new board does
     * not bring out. Every other multi-pin part has a second answer (MicInput
     * an FQBN default, RTC and SD a profile one); this had none.
     *
     * Three plain digital lines is the honest request. ESP32 I2S routes
     * through the GPIO matrix, so the peripheral imposes nothing beyond
     * "output-capable" — which is why the curated entries, where they exist,
     * are a tidy choice rather than a hardware constraint.
     */
    requests: [{ key: 'i2sBclk' }, { key: 'i2sLrc' }, { key: 'i2sDout' }],
  },
  DarlingtonDriverOutput: {
    keys: darlingtonPinKeys(),
    requests: darlingtonPinKeys().map((key) => ({ key, capability: 'digitalOutput' as const })),
  },
  BuzzerOutput: { keys: ['sigPin'], requests: [{ key: 'sigPin', capability: 'digitalOutput' }] },
  CoolingFanOutput: {
    keys: ['pwmPin', 'tachPin'],
    requests: [
      { key: 'pwmPin', capability: 'digitalOutput' },
      { key: 'tachPin', capability: 'digitalInput' },
    ],
  },
  DFPlayerOutput: {
    keys: ['uartRxPin', 'uartTxPin', 'busyPin'],
    requests: [
      { key: 'uartRxPin', capability: 'digitalInput' },
      { key: 'uartTxPin', capability: 'digitalOutput' },
      { key: 'busyPin', capability: 'digitalInput' },
    ],
  },
  RelayOutput: {
    keys: relayMaxPinKeys(),
    keysFor: (properties) => relayPinKeys(properties.partId),
    requests: relayMaxPinKeys().map((key) => ({
      key,
      capability: 'digitalOutput',
    })),
  },
  PowerSwitchOutput: {
    keys: [...ALL_POWER_SWITCH_CHANNELS.map((channel) => channel.pinKey), ...PROTECTED_SWITCH_INPUT_PIN_KEYS, ...PROTECTED_SWITCH_I2C_PIN_KEYS],
    keysFor: (properties) => [
      ...powerSwitchPinKeys(properties.partId),
      ...(protectedSwitchSpec(properties.partId) ? PROTECTED_SWITCH_I2C_PIN_KEYS : []),
    ],
    // A protected switch's rheostat joins the board's I2C bus, as a BH1750 does.
    fromProfile: (profile, properties) => {
      if (!protectedSwitchSpec(properties.partId)) return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [
      ...ALL_POWER_SWITCH_CHANNELS.map((channel) => ({
        key: channel.pinKey,
        capability: 'digitalOutput' as const,
      })),
      ...PROTECTED_SWITCH_INPUT_PIN_KEYS.map((key) => ({ key, capability: 'digitalInput' as const })),
      ...PROTECTED_SWITCH_I2C_PIN_KEYS.map((key) => ({ key })),
    ],
    requestsFor: (properties) => {
      const dims = powerSwitchPwmHz(properties.partId) !== null
      return [
        ...ALL_POWER_SWITCH_CHANNELS.map((channel) => ({ key: channel.pinKey, capability: 'digitalOutput' as const, pwm: dims })),
        ...PROTECTED_SWITCH_INPUT_PIN_KEYS.map((key) => ({ key, capability: 'digitalInput' as const })),
        ...PROTECTED_SWITCH_I2C_PIN_KEYS.map((key) => ({ key })),
      ]
    },
  },
  TouchButtonInput: {
    keys: ['pin'],
    requests: [{ key: 'pin' }],
    requestsFor: (properties) => [touchButtonTransport(properties.partId) === 'native' ? { key: 'pin', capability: 'touch' } : { key: 'pin' }],
  },
  PotInput: { keys: ['pin'], requests: [{ key: 'pin', capability: 'analogInput' }] },
  MotionInput: { keys: ['pin'], requests: [{ key: 'pin' }] },
  // One signal line each. The analog one needs an ADC pin; the digital one's
  // pull-up is the part's (`gpioRequirementForProperty`), which validation
  // checks against the pin the plan picks.
  DigitalSensorInput: { keys: ['pin'], requests: [{ key: 'pin' }] },
  AnalogSensorInput: { keys: ['pin'], requests: [{ key: 'pin', capability: 'analogInput' }] },
  // The 1-Wire bus is driven low and released, so it needs an output-capable pin.
  TemperatureInput: { keys: ['pin'], requests: [{ key: 'pin', capability: 'digitalOutput' }] },
  // The part's rows read through a pull-up and its columns driven low in turn.
  KeypadInput: {
    keys: [...KEYPAD_MAX_ROW_KEYS, ...KEYPAD_MAX_COL_KEYS],
    keysFor: (properties) => [...keypadRowKeys(properties.partId), ...keypadColKeys(properties.partId)],
    requests: [
      ...KEYPAD_MAX_ROW_KEYS.map((key) => ({ key })),
      ...KEYPAD_MAX_COL_KEYS.map((key) => ({ key, capability: 'digitalOutput' as const })),
    ],
  },
  // Two analog axes and a switch with a pull-up.
  JoystickInput: {
    keys: ['xPin', 'yPin', 'swPin'],
    requests: [
      { key: 'xPin', capability: 'analogInput' },
      { key: 'yPin', capability: 'analogInput' },
      { key: 'swPin' },
    ],
  },
  // Trig is driven and Echo is read.
  DistanceInput: {
    keys: ['trigPin', 'echoPin', 'sdaPin', 'sclPin'],
    keysFor: distanceSensorPinKeys,
    fromProfile: (profile, properties) => {
      if (distanceSensorTransport(properties.partId) !== 'i2c') return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [
      { key: 'trigPin', capability: 'digitalOutput' },
      { key: 'echoPin', capability: 'digitalInput' },
      { key: 'sdaPin' },
      { key: 'sclPin' },
      { key: 'xshutPin', capability: 'digitalOutput' },
    ],
  },
  // One UART receive line: the sensor streams unprompted, so its RX is unwired.
  PresenceInput: { keys: ['rxPin'], requests: [{ key: 'rxPin' }] },
  // TX drives DI and the enable line drives the bridged DE/RE; RO is read
  // through the receive divider. The UART is allocated, not a pin.
  DmxTransceiver: {
    keys: ['dmxTxPin', 'dmxRxPin', 'dmxEnablePin'],
    requests: [
      { key: 'dmxTxPin', capability: 'digitalOutput' },
      { key: 'dmxRxPin', capability: 'digitalInput' },
      { key: 'dmxEnablePin', capability: 'digitalOutput' },
    ],
  },
  // The wing's MIDI_RX: the optocoupler output, listened to only.
  MidiInterface: { keys: ['midiRxPin'], requests: [{ key: 'midiRxPin', capability: 'digitalInput' }] },
  // One pin however many keys are learned: a receiver demodulates every
  // one of them onto the same line.
  IRRemoteInput: { keys: ['pin'], requests: [{ key: 'pin' }] },
  LightInput: {
    keys: ['pin', 'sdaPin', 'sclPin'],
    keysFor: lightSensorPinKeys,
    fromProfile: (profile, properties) => {
      if (lightSensorTransport(properties.partId) !== 'i2c') return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [
      { key: 'pin', capability: 'analogInput' },
      { key: 'sdaPin' },
      { key: 'sclPin' },
    ],
  },
  EncoderInput: {
    keys: ['pinA', 'pinB', 'pinSW'],
    requests: [{ key: 'pinA' }, { key: 'pinB' }, { key: 'pinSW' }],
  },
  RtcModule: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  GpioExpander: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  // RESET moves only when it is wired; left on No GPIO it claims nothing.
  I2cMultiplexer: {
    keys: ['sdaPin', 'sclPin', 'resetPin'],
    keysFor: (properties) => i2cMultiplexerResetPin(properties) === null ? ['sdaPin', 'sclPin'] : ['sdaPin', 'sclPin', 'resetPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [{ key: 'sdaPin' }, { key: 'sclPin' }, { key: 'resetPin', capability: 'digitalOutput' }],
  },
  AdcExpander: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  // Shares the one I2C bus with the RTC and any I2C display, so it follows the
  // board's own Wire pair exactly as they do.
  PowerMonitorInput: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  PwmDriverOutput: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  TouchPadInput: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  MotionVectorInput: {
    keys: ['sdaPin', 'sclPin'],
    fromProfile: (profile) => {
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
  },
  EnvironmentInput: {
    keys: ['pin', 'sdaPin', 'sclPin'],
    keysFor: (properties) => environmentPinKeys(properties.partId),
    fromProfile: (profile, properties) => {
      if (environmentTransport(properties.partId) === 'gpio') return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [{ key: 'pin', capability: 'digitalOutput' }, { key: 'sdaPin' }, { key: 'sclPin' }],
  },
  /*
   * Displays retarget like every other part, and the reason is worth stating:
   * without a plan here a display is invisible to this walk twice over. It
   * keeps the pins it was given on the board being left — pointing at pads the
   * new board may not bring out — and it never enters `claimed`, so the parts
   * that *do* retarget are handed its pins on top of it. One omission, two
   * faults, and both look like wiring mistakes rather than software ones.
   */
  SegmentDisplay: {
    keys: ['clkPin', 'dioPin', 'dinPin', 'csPin', 'sdaPin', 'sclPin'],
    keysFor: (properties) => [...segmentControllerForProps(properties).pins],
    // An I2C module belongs on the board's I2C bus, as an I2C OLED does below.
    fromProfile: (profile, properties) => {
      if (!segmentControllerForProps(properties).pins.includes('sdaPin')) return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [{ key: 'clkPin' }, { key: 'dioPin' }, { key: 'dinPin' }, { key: 'csPin' }],
  },
  InfoDisplay: {
    keys: [...OLED_TRANSPORT_PINS.spi, ...OLED_TRANSPORT_PINS.i2c],
    // The chosen module's wires, and no others: retargeting an I2C SSD1306
    // must not go looking for three free pins it has no header for.
    keysFor: (properties) => [...OLED_TRANSPORT_PINS[oledTransportForProps(properties)]],
    /*
     * An I2C module belongs on the board's I2C bus, not on two free pins.
     * Allocating from the general pool would put the OLED and the DS3231 on
     * different pairs — two buses the generated sketch has one `Wire` for —
     * and the second device would simply never answer. Returning null for an
     * SPI module lets it fall through to the requests below, which is where
     * four wires that go anywhere output-capable belong.
     */
    fromProfile: (profile, properties) => {
      if (oledTransportForProps(properties) !== 'i2c') return null
      const defaults = profileI2cDefault(profile)
      return defaults
        ? { sdaPin: defaults.sda.arduinoPin, sclPin: defaults.scl.arduinoPin }
        : null
    },
    requests: [
      { key: 'csPin' }, { key: 'dcPin' }, { key: 'resetPin' },
      { key: 'sckPin' }, { key: 'mosiPin' },
      { key: 'sdaPin' }, { key: 'sclPin' },
    ],
  },
  TransportDisplay: {
    // Both transports' lines. `keysFor` narrows this to the ones a given module
    // actually has, so a retarget never moves a pin the fitted panel lacks.
    keys: [
      'sckPin', 'mosiPin', 'misoPin', 'csPin', 'dcPin', 'resetPin', 'backlightPin',
      'touchCsPin', 'touchIrqPin', 'touchSckPin', 'touchMosiPin', 'touchMisoPin',
      'wrPin', 'rdPin',
      'd0Pin', 'd1Pin', 'd2Pin', 'd3Pin', 'd4Pin', 'd5Pin', 'd6Pin', 'd7Pin',
    ],
    keysFor: transportDisplayPinKeysForProps,
    // An SPI panel on a board whose `SPI` cannot be moved goes on the core's pins.
    fromProfile: (profile, properties) => {
      const spi = tftTransportForProps(properties) === 'spi' ? fixedSpiPins(profile) : undefined
      return spi ? { sckPin: spi.sck, mosiPin: spi.mosi, misoPin: spi.miso } : null
    },
    requests: [
      { key: 'sckPin' }, { key: 'mosiPin' }, { key: 'misoPin', capability: 'digitalInput' },
      { key: 'csPin' }, { key: 'dcPin' }, { key: 'resetPin' }, { key: 'backlightPin' },
      { key: 'touchCsPin' }, { key: 'touchIrqPin', capability: 'digitalInput' },
      { key: 'touchSckPin' }, { key: 'touchMosiPin' },
      { key: 'touchMisoPin', capability: 'digitalInput' },
      // The two touch electrodes the firmware samples (`PARALLEL_TOUCH_ANALOG_PIN_KEYS`)
      // ask for analogInput, which is what keeps a retarget from landing them
      // on ADC2 - readable on a bench and dead once the radio is on. csPin and
      // dcPin appear twice on purpose: `keysFor` leaves only the set this
      // module has, and on an SPI panel they are ordinary outputs. d0Pin and
      // d1Pin are touch electrodes too, but only ever driven.
      { key: 'csPin', capability: 'analogInput' }, { key: 'dcPin', capability: 'analogInput' },
      { key: 'd0Pin' }, { key: 'd1Pin' },
      { key: 'wrPin' }, { key: 'rdPin' },
      { key: 'd2Pin' }, { key: 'd3Pin' }, { key: 'd4Pin' },
      { key: 'd5Pin' }, { key: 'd6Pin' }, { key: 'd7Pin' },
    ],
  },
  // Display (the document node) has no plan — it has no pins to retarget.
  /*
   * From the general pool rather than the board's SPI defaults: on a chip with
   * a second SPI host the module has that host to itself (see
   * state/peripherals/ethernetModule.ts), so its bus lines are its own and any
   * output-capable pins will do, and the default SPI pins stay free for a
   * colour panel on the `SPI` object.
   */
  EthernetModule: {
    keys: ['sckPin', 'mosiPin', 'misoPin', 'csPin', 'intPin', 'resetPin'],
    requests: [
      { key: 'sckPin' }, { key: 'mosiPin' }, { key: 'misoPin', capability: 'digitalInput' },
      { key: 'csPin' }, { key: 'intPin', capability: 'digitalInput' }, { key: 'resetPin' },
    ],
  },
  SDCard: {
    keys: ['sdCsPin', 'sdSckPin', 'sdMisoPin', 'sdMosiPin'],
    fromProfile: (profile) => {
      const pins = sdSpiPinsForBoard(profile)
      return pins ? sdPinProperties(pins) : null
    },
    fromFqbn: (fqbn) => {
      const pins = sdSpiPinsForBoard(undefined, fqbn)
      return pins ? sdPinProperties(pins) : null
    },
  },
}

/**
 * Parts whose board-suggested pins are a convenience, not a fixed function: an
 * ESP32 routes I2S and SPI to any pad. When another part holds one of the
 * suggested pins, these are what to ask the board for instead.
 */
export const RELOCATABLE_PIN_REQUESTS: Readonly<Record<string, readonly PartPinRequest[]>> = {
  MicInput: [{ key: 'i2sWs' }, { key: 'i2sSck' }, { key: 'i2sSd', capability: 'digitalInput' }],
  Amplifier: [{ key: 'i2sBclk' }, { key: 'i2sLrc' }, { key: 'i2sDout' }],
  SDCard: [
    { key: 'sdCsPin' }, { key: 'sdSckPin' }, { key: 'sdMisoPin', capability: 'digitalInput' }, { key: 'sdMosiPin' },
  ],
}

function sdPinProperties(pins: SdSpiPins): Record<string, number> {
  return {
    sdCsPin: pins.cs,
    sdSckPin: pins.sck,
    sdMisoPin: pins.miso,
    sdMosiPin: pins.mosi,
  }
}

/**
 * Stamp the values the app just assigned, and the board they are for, so a
 * later edit is recognisable and a later board change knows to ignore it.
 */
export function withAssignedPins(
  properties: Record<string, unknown>,
  pins: Record<string, number>,
  /** The board these are for — a profile id, since the profile knows the
   *  header where an FQBN only names the chip. */
  board?: string,
): Record<string, unknown> {
  if (Object.keys(pins).length === 0) return properties
  // Assignments only compose while they are for the same board; a new board
  // starts a fresh record rather than inheriting the old one's values.
  const sameBoard = !board || properties[ASSIGNED_BOARD_KEY] === board
  const previous = sameBoard ? (properties[ASSIGNED_PINS_KEY] ?? {}) as Record<string, number> : {}
  return {
    ...properties,
    ...pins,
    [ASSIGNED_PINS_KEY]: { ...previous, ...pins },
    ...(board ? { [ASSIGNED_BOARD_KEY]: board } : {}),
  }
}

/**
 * Whether the app may move this pin.
 *
 * A recorded assignment that still matches is the app's. Anything else is the
 * user's — including a pin edited back to the value the app once chose, which
 * is indistinguishable from an untouched one and is treated as untouched,
 * because the outcome is identical either way.
 *
 * An edit made for a *different* board does not protect anything here: it was
 * a decision about that board's header, and holding a part to it on a board
 * that may not even expose the pin would be worse than moving it.
 *
 * With no record at all — a node from a project saved before provenance was
 * kept — the microphone falls back to the check that was written for it and
 * never used: pins matching one of Studio's known board starting points were
 * never hand-wired. Other parts default to movable, which is what they did
 * before this existed.
 */
export function isPinAppOwned(
  nodeType: string,
  properties: Record<string, unknown>,
  key: string,
  board?: string,
  /** Which board these pin values were chosen on, when the node carries no
   *  stamp of its own — the board being left. */
  pinsBelongTo?: string,
): boolean {
  // A pin on another part (a GPIO expander's) is on no board: a board change
  // must leave it where it is, whatever board the node was stamped for.
  if (isPartPinRef(properties[key])) return false
  const stampedFor = typeof properties[ASSIGNED_BOARD_KEY] === 'string'
    ? properties[ASSIGNED_BOARD_KEY] as string
    : pinsBelongTo
  // Values chosen on another board say nothing about this one, so they are
  // free to move here. This is what stops an edit with no board attached from
  // being treated as deliberate on every board at once.
  if (board && stampedFor && stampedFor !== board) return true

  const assigned = properties[ASSIGNED_PINS_KEY] as Record<string, number> | undefined
  const recorded = assigned?.[key]
  if (typeof recorded === 'number') return Number(properties[key]) === recorded
  // Per pin, not per trio: asking whether all three match one board's starting
  // point means editing the SD pin alone makes WS and SCK look hand-wired too,
  // and all three stop following the board.
  if (nodeType === 'MicInput') return micPinIsDefault(properties, key)
  return true
}

/** The pin keys this node actually wires, module included. */
function planKeys(plan: PartPinPlan, properties: Record<string, unknown>): string[] {
  return plan.keysFor ? plan.keysFor(properties) : plan.keys
}

/** The allocation requests for the keys this node actually wires. */
function planRequests(
  plan: PartPinPlan,
  properties: Record<string, unknown>,
  profile?: PhysicalBoardProfile,
  arriving = false,
  /** The pins this part last held on this board, tried before anything else. */
  previously: Record<string, number> = {},
): PartPinRequest[] | undefined {
  const requests = plan.requestsFor?.(properties) ?? plan.requests
  if (!requests) return undefined
  const keys = new Set(planKeys(plan, properties))
  const preferred = plan.preferred?.(profile, properties, arriving) ?? {}
  return requests
    .filter((request) => keys.has(request.key))
    .map((request) => {
      const pins = [
        ...(typeof previously[request.key] === 'number' ? [previously[request.key]] : []),
        ...(preferred[request.key] ?? []),
      ]
      return pins.length ? { ...request, preferred: pins } : request
    })
}

function peripheralPins(
  plan: PartPinPlan,
  profile: PhysicalBoardProfile | undefined,
): Record<string, number> | null {
  if (!plan.peripheral || !plan.peripheralFields) return null
  const entry = profile?.peripheralPins?.[plan.peripheral] as Record<string, number> | undefined
  if (!entry) return null
  const pins: Record<string, number> = {}
  plan.keys.forEach((key, index) => {
    const value = entry[plan.peripheralFields![index]]
    if (typeof value === 'number') pins[key] = value
  })
  return Object.keys(pins).length === plan.keys.length ? pins : null
}

/**
 * A part's fixed starting pins on this board: the profile's peripheral entry,
 * then its own board rule, then the chip's. One question for both the ordering
 * and the assignment below, so the two cannot disagree. A default this board
 * does not actually offer (a custom header without the chip's SD pins) is no
 * answer at all, so the part allocates from the pool or keeps its pins and is
 * reported, rather than being moved onto a pad that is not there.
 */
function fixedPinsFor(
  plan: PartPinPlan,
  profile: PhysicalBoardProfile | undefined,
  properties: Record<string, unknown>,
  fqbn: string,
): Record<string, number> | null {
  const pins = peripheralPins(plan, profile) ?? plan.fromProfile?.(profile, properties) ?? plan.fromFqbn?.(fqbn) ?? null
  return pins && boardOffersPins(profile, pins) ? pins : null
}

export interface RetargetResult {
  nodes: StudioNode[]
  /** How many parts actually moved, for the status line. */
  moved: number
}

/**
 * Pins a Button's rows keep on `boardKey` whatever else moves: the ones the
 * user chose for that board on an earlier visit. Every other row is placed
 * afresh by `retargetButtonBankPins`.
 */
function heldButtonRowPins(nodes: readonly StudioNode[], boardKey: string): number[] {
  return nodes
    .filter((node) => node.data.nodeType === 'ButtonBank')
    .flatMap((node) => normalizeButtonBankEntries((node.data.properties as Record<string, unknown>).buttons))
    .flatMap((entry) => {
      const pin = entry.userPinsByBoard?.[boardKey]
      return pin === undefined ? [] : [pin]
    })
}

/** A Button's pins live in stable rows rather than top-level properties. */
function retargetButtonBankPins(
  inputNodes: StudioNode[],
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  previousBoard?: string,
): RetargetResult {
  const boardKey = profile?.id ?? fqbn
  let nodes = inputNodes
  let moved = 0

  for (const bank of inputNodes.filter((node) => node.data.nodeType === 'ButtonBank')) {
    const original = normalizeButtonBankEntries((bank.data.properties as Record<string, unknown>).buttons)
    const resolved: ButtonBankEntry[] = []
    let bankMoved = false

    for (const [index, entry] of original.entries()) {
      // A row on a GPIO expander is on no board: a board change leaves it there.
      if (typeof entry.pin !== 'number') { resolved.push(entry); continue }
      const leaving = entry.assignedBoard ?? previousBoard
      const memory = { ...(entry.userPinsByBoard ?? {}) }
      const wasAppAssigned = entry.assignedPin !== undefined && entry.pin === entry.assignedPin
      if (leaving && leaving !== boardKey && !wasAppAssigned) memory[leaving] = entry.pin

      const remembered = memory[boardKey]
      let pin = remembered
      let appAssigned = false
      if (pin === undefined) {
        const withoutCurrent = original.filter((_, candidateIndex) => candidateIndex !== index)
        const claimNodes = nodes.map((node) => node.id === bank.id
          ? {
              ...node,
              data: {
                ...node.data,
                properties: {
                  ...node.data.properties,
                  // Earlier rows use their newly-resolved pins; later rows
                  // retain their current pins. Only this row is released.
                  buttons: [...resolved, ...withoutCurrent.filter((candidate) =>
                    !resolved.some((done) => done.id === candidate.id))],
                },
              },
            }
          : node)
        const assignment = assignPartPins(profile, fqbn, claimNodes, [{ key: 'pin' }])
        if (assignment.ok) {
          pin = assignment.pins.pin
          appAssigned = true
        }
      }
      if (pin === undefined) pin = entry.pin
      if (pin !== entry.pin) bankMoved = true
      resolved.push({
        ...entry,
        pin,
        assignedBoard: boardKey,
        ...(appAssigned ? { assignedPin: pin } : { assignedPin: undefined }),
        ...(Object.keys(memory).length > 0 ? { userPinsByBoard: memory } : { userPinsByBoard: undefined }),
      })
      nodes = nodes.map((node) => node.id === bank.id
        ? { ...node, data: { ...node.data, properties: { ...node.data.properties, buttons: resolved } } }
        : node)
    }
    if (bankMoved) moved += 1
  }
  return { nodes, moved }
}

/**
 * Move every part onto the newly selected board.
 *
 * Three things happen per part, in order. Any pin the user had chosen for the
 * board being left is written into that board's memory. Any pin they had
 * previously chosen for the board being arrived at is restored. Whatever is
 * left over — the pins the app placed and the user never touched — is assigned
 * from the new board's profile.
 *
 * Runs as one pass so parts cannot collide: each part's pins become visible to
 * the next through `claimed`. Peripheral pins resolve before the general pool,
 * because an I2S trio is a fixed function of the pads while a button can sit
 * anywhere. Pins the user owns are claimed but never moved, so a retargeted
 * part routes around their wiring instead of landing on top of it. A Button's
 * rows go last of all, onto whatever the rest left free.
 */
export function retargetHardwarePins(
  inputNodes: StudioNode[],
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  /**
   * The board being left, for parts carrying no stamp of their own.
   *
   * Without it a hand-wired pin on an older node has no board attached, and
   * treating it as the user's everywhere strands it: an SD pin set to 18 on one
   * DevKit stayed 18 on every board afterwards, including boards with no GPIO
   * 18 at all. Attributing it to the board it was actually set on is what lets
   * it be remembered there and released everywhere else.
   */
  previousBoard?: string,
): RetargetResult {
  const parts = retargetPartPins(inputNodes, profile, fqbn, previousBoard)
  const buttons = retargetButtonBankPins(parts.nodes, profile, fqbn, previousBoard)
  return { nodes: buttons.nodes, moved: parts.moved + buttons.moved }
}

/** Every part with a pin plan; a Button's rows are `retargetButtonBankPins`'. */
function retargetPartPins(
  nodes: StudioNode[],
  profile: PhysicalBoardProfile | undefined,
  fqbn: string,
  previousBoard: string | undefined,
): RetargetResult {
  /*
   * Memory is keyed on the *profile*, not the FQBN.
   *
   * The profile is what knows the header — which pads this exact board breaks
   * out — while an FQBN only names the chip, and several profiles share one.
   * `esp32:esp32:esp32` belongs to both the 38-pin generic DevKit and the
   * 30-pin DevKit v1, so keying on it meant switching between two boards with
   * genuinely different headers looked like no change at all: pins never
   * moved, and a choice made on one board would have been restored onto the
   * other as if their pinouts matched.
   */
  const boardKey = profile?.id ?? fqbn
  const updates = new Map<string, { pins: Record<string, number>; memory: PinsByBoard; history: PinsByBoard; mine: string[] }>()
  const claimed = new Set<number>()
  /*
   * Parts this pass has already answered for.
   *
   * Their pins are in `claimed`; their *node properties* still hold whatever
   * they arrived with, and updates are only applied at the end. Handing those
   * stale properties to `assignPartPins` alongside the claim set made every
   * processed part claim twice — an SD card counted as both its library
   * default 10/11/12/13 and its board pins 5/18/19/23 — and a crowded classic
   * ESP32 then ran out of pool and left the next part silently on defaults
   * that were already taken.
   */
  const resolvedIds = new Set<string>()

  /* What the user has chosen for *this* board, either just now on it or on a
     previous visit. Off the table before anything is handed out. */
  const ownedNow = (node: StudioNode): Record<string, number> => {
    const plan = PART_PIN_PLANS[node.data.nodeType]
    if (!plan) return {}
    const properties = node.data.properties as Record<string, unknown>
    /*
     * Hardware soldered to the controller board outranks every rule below it.
     *
     * A CYD's panel is on the pins it is on: there is no choice to remember,
     * nothing to restore, and nowhere to move it to. Answering here rather
     * than with a `fromProfile` plan is what also takes those pins out of the
     * pool, so the LED output added next is not handed the backlight.
     */
    const integrated = integratedPinsFor(node.data.nodeType, properties, boardKey)
    if (integrated) return integrated
    const stampedFor = properties[ASSIGNED_BOARD_KEY]
    const remembered = userPinsByBoard(properties)[boardKey] ?? {}
    const out: Record<string, number> = { ...remembered }
    /*
     * Live edits count only while this really is the board they were made on.
     * An unstamped node is *not* treated as belonging to the board being
     * arrived at — its pins were chosen somewhere else, and claiming them here
     * is what pinned an edited pin across every board.
     */
    if (stampedFor === boardKey) {
      for (const key of planKeys(plan, properties)) {
        if (!isPinAppOwned(node.data.nodeType, properties, key, boardKey)) {
          const pin = Number(properties[key])
          if (Number.isFinite(pin)) out[key] = pin
        }
      }
    }
    return out
  }

  for (const node of nodes) {
    for (const pin of Object.values(ownedNow(node))) claimed.add(pin)
  }
  /*
   * A Button's rows are placed after every part here, so a row cannot take a
   * pin the board fixes for a card or an I2S trio. Until then a row holds a
   * pin only where the user chose one for this board; its other rows are
   * about to move, so their current pins are not claimed.
   */
  for (const pin of heldButtonRowPins(nodes, boardKey)) claimed.add(pin)

  /*
   * Parts on fixed pins go first, so the pool the rest allocate from already
   * has those pins out of it.
   *
   * "Fixed" has to be asked of this part *as configured*, not of its plan:
   * `InfoDisplay` carries a `fromProfile` for its I2C variant that returns
   * null for its SPI one, so testing whether the function merely exists put an
   * SPI OLED in the fixed group and let it allocate ahead of the SD card and
   * the amplifier — which then took their board pins on top of it, three
   * collisions in a graph the allocator had just built. Resolving the answer
   * is the same call the loop below makes, so the two cannot disagree.
   */
  const takesFixedPins = (node: StudioNode): boolean => {
    const plan = PART_PIN_PLANS[node.data.nodeType]
    if (!plan) return false
    return fixedPinsFor(plan, profile, node.data.properties as Record<string, unknown>, fqbn) != null
  }
  const order = [...nodes].sort((a, b) => Number(takesFixedPins(b)) - Number(takesFixedPins(a)))

  // The SPI bus an SD card and any colour panels share: the one the user chose
  // for a part on this board, else that of the first part placed below.
  let spiBus: SharedSpiBus | null = null
  const sharesSpi = !fixedSpiPins(profile)
  for (const node of sharesSpi ? nodes : []) {
    spiBus ??= spiBusOf(node, ownedNow(node), profile)
  }
  const pinsOnSharedBus = (node: StudioNode): Record<string, number> | null => {
    if (!spiBus) return null
    // The board's own soldered panel or card slot is on its own tracks.
    if (profile && integratedPinsFor(node.data.nodeType, node.data.properties, profile.id)) return null
    if (isSpiPanel(node)) return panelPinsOnBus(spiBus)
    const usual = node.data.nodeType === 'SDCard' && !(profile && integratedSdSlotForBoard(profile.id)) ? sdSpiPinsForBoard(profile, fqbn) : null
    return usual && sdPinProperties(cardPinsOnBus(spiBus, usual, profile, fqbn, claimedAsNodes(claimed)))
  }

  for (const node of order) {
    const plan = PART_PIN_PLANS[node.data.nodeType]
    if (!plan) continue
    const properties = node.data.properties as Record<string, unknown>
    // A HUB75 panel takes a signal ribbon, not pins from this pool.
    if (node.data.nodeType === 'MatrixOutput' && outputForm(properties) === 'hub75') continue

    /* Remember what the user chose for the board being left, before anything
       overwrites it — this is what makes returning to that board bring their
       wiring back rather than the app's suggestion. */
    // A node with no stamp of its own is attributed to the board being left,
    // which is where its pins were actually chosen.
    const stamped = properties[ASSIGNED_BOARD_KEY]
    const leaving = typeof stamped === 'string' ? stamped : previousBoard
    const arriving = typeof leaving === 'string' && leaving !== boardKey
    const memory = userPinsByBoard(properties)
    const history = pinsByBoardAt(properties, PIN_HISTORY_KEY)
    if (arriving) {
      const chosen: Record<string, number> = {}
      const held: Record<string, number> = {}
      for (const key of planKeys(plan, properties)) {
        const pin = Number(properties[key])
        if (!Number.isFinite(pin)) continue
        held[key] = pin
        if (!isPinAppOwned(node.data.nodeType, properties, key, leaving, leaving)) chosen[key] = pin
      }
      if (Object.keys(chosen).length > 0) {
        memory[leaving] = { ...memory[leaving], ...chosen }
      }
      if (Object.keys(held).length > 0) {
        history[leaving] = { ...history[leaving], ...held }
      }
    }

    // Their earlier choices for the board being arrived at win outright.
    const mine = ownedNow(node)
    const movable = planKeys(plan, properties).filter((key) =>
      mine[key] === undefined
      && isPinAppOwned(node.data.nodeType, properties, key, boardKey, leaving))
    if (movable.length === 0 && Object.keys(mine).length === 0) continue

    const onBus = movable.length === 0 ? {} : pinsOnSharedBus(node)
    let fixed: Record<string, number> | null = onBus ?? fixedPinsFor(plan, profile, properties, fqbn)
    const relocatable = !onBus && fixed && fqbn.startsWith('esp32:') ? RELOCATABLE_PIN_REQUESTS[node.data.nodeType] : undefined
    if (relocatable && fixed) {
      const free = (pins: Record<string, number>) => movable.every((key) => !claimed.has(pins[key]))
      // Pins this part was moved to on this board, now or on an earlier visit,
      // so a reload does not send it back to the suggested ones.
      const before = arriving ? history[boardKey] : stamped === boardKey ? properties as Record<string, number> : undefined
      const held = before && Object.fromEntries(movable.map((key) => [key, Number(before[key])]))
      if (held && Object.values(held).every(Number.isFinite) && boardOffersPins(profile, held) && free(held)) {
        fixed = held
      } else if (!free(fixed)) {
        const moved = assignPartPins(
          profile, fqbn, claimedAsNodes(claimed), relocatable.filter((request) => movable.includes(request.key)),
        )
        if (moved.ok) fixed = moved.pins
      }
    }
    // The keys the board's fixed answer leaves open: all of them with no
    // answer, none for a part whose answer covers every pin, and the rest of a
    // part that fixes only some (a protected switch's I2C pair, beside its EN,
    // FLT and PGD lines, which are allocated).
    const open = movable.filter((key) => fixed?.[key] === undefined)
    let next: Record<string, number> | null = fixed
      // Only the movable subset, and only when the board actually says
      // something different from what is already there.
      ? Object.fromEntries(movable.filter((key) => fixed[key] !== undefined).map((key) => [key, fixed[key]]))
      : null
    if (open.length > 0 && planRequests(plan, properties)?.length) {
      const assigned = assignPartPins(
        profile,
        fqbn,
        // Everything spoken for, expressed as the claim set `assignPartPins`
        // understands — but never this part's own current pins, or it could
        // not be handed back the pin it already holds and every board change
        // would shuffle parts that had no reason to move. Nor the stale pins
        // of a part already answered for: `claimed` is what it actually holds.
        // A fixed pin this part just took is held too.
        [
          ...nodes.filter((other) => other.id !== node.id && !resolvedIds.has(other.id)
            && other.data.nodeType !== 'ButtonBank'),
          ...claimedAsNodes(new Set([...claimed, ...Object.values(next ?? {})])),
        ],
        (planRequests(plan, properties, profile, arriving, arriving ? history[boardKey] : undefined) ?? [])
          .filter((request) => open.includes(request.key)),
      )
      next = assigned.ok ? { ...(next ?? {}), ...assigned.pins } : null
    }
    if (!next) continue

    // The user's remembered pins for this board sit alongside whatever the app
    // just placed, and take precedence where both have something to say.
    const resolved = { ...next, ...mine }
    for (const pin of Object.values(resolved)) claimed.add(pin)
    resolvedIds.add(node.id)
    if (sharesSpi) spiBus ??= spiBusOf(node, resolved, profile)

    const changed = Object.entries(resolved).filter(([key, pin]) => Number(properties[key]) !== pin)
    const memoryChanged = JSON.stringify(memory) !== JSON.stringify(userPinsByBoard(properties))
      || JSON.stringify(history) !== JSON.stringify(pinsByBoardAt(properties, PIN_HISTORY_KEY))
    if (changed.length === 0 && !memoryChanged) continue
    updates.set(node.id, {
      pins: Object.fromEntries(changed),
      memory,
      history,
      // Restored pins are the user's, so they must not be stamped as the app's
      // or the next board change would treat them as free to move.
      mine: Object.keys(mine),
    })
  }

  if (updates.size === 0) return { nodes, moved: 0 }
  return {
    // A part whose only change was recording what the user chose has not
    // moved, and saying so would be a status line about nothing.
    moved: [...updates.values()].filter((update) => Object.keys(update.pins).length > 0).length,
    nodes: nodes.map((node) => {
      const update = updates.get(node.id)
      if (!update) return node
      const appPlaced = Object.fromEntries(
        Object.entries(update.pins).filter(([key]) => !update.mine.includes(key)),
      )
      const restored = Object.fromEntries(
        Object.entries(update.pins).filter(([key]) => update.mine.includes(key)),
      )
      return {
        ...node,
        data: {
          ...node.data,
          properties: {
            ...withAssignedPins(node.data.properties as Record<string, unknown>, appPlaced, boardKey),
            ...restored,
            [USER_PINS_KEY]: update.memory,
            ...(Object.keys(update.history).length > 0 ? { [PIN_HISTORY_KEY]: update.history } : {}),
            [ASSIGNED_BOARD_KEY]: boardKey,
          },
        },
      }
    }),
  }
}

/** Pins already handed out this pass, shaped so `assignPartPins` skips them. */
function claimedAsNodes(claimed: Set<number>): StudioNode[] {
  return [...claimed].map((pin, index) => ({
    id: `__claimed-${index}`,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'claimed', nodeType: 'TouchButtonInput', category: 'input',
      properties: { pin }, inputs: [], outputs: [],
    },
  } as unknown as StudioNode))
}

/**
 * Follow a changed default I2C pair on the same board.
 *
 * Editing a custom board keeps its assignment identity, so this is not a board
 * change and nothing else moves. Only the I2C pins the app placed follow the
 * new pair; a pin the user chose for a device stays, and the shared-bus check
 * reports it if it no longer matches the bus.
 */
export function retargetDefaultI2c(
  inputNodes: StudioNode[],
  profile: PhysicalBoardProfile,
): RetargetResult {
  let moved = 0
  const nodes = inputNodes.map((node) => {
    const plan = PART_PIN_PLANS[node.data.nodeType]
    const properties = node.data.properties as Record<string, unknown>
    const pins = plan?.fromProfile?.(profile, properties)
    if (!plan || !pins || !('sdaPin' in pins) || !('sclPin' in pins)) return node
    const next = Object.fromEntries(['sdaPin', 'sclPin']
      .filter((key) => planKeys(plan, properties).includes(key)
        && Number(properties[key]) !== pins[key]
        && isPinAppOwned(node.data.nodeType, properties, key, profile.id))
      .map((key) => [key, pins[key]]))
    if (Object.keys(next).length === 0) return node
    moved += 1
    return { ...node, data: { ...node.data, properties: withAssignedPins(properties, next, profile.id) } }
  })
  return { nodes: moved > 0 ? nodes : inputNodes, moved }
}
