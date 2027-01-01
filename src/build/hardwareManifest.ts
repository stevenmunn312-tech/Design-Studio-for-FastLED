import type { StudioEdge, StudioNode } from '../state/graphStore'
import { stereoVuRailCounts } from '../state/audio/stereoVuSizing'
import {
  SPI_CHIPSETS,
  stereoVuPinKeys,
  gpioRequirementForProperty,
  libraryDefaults,
  oledTransportForProps,
  pinPropertyIsUnwired,
  tftTransportForProps,
  transportDisplayPinKeysForProps,
  type GpioPropertyRequirement,
} from '../state/nodeLibrary'
import { boardByFqbn } from '../state/upload/uploadStore'
import { controllerSettings, ledSupplyVolts } from './controllerSettings'
import { PLANNED_ONE_WIRE_CHIPSETS, backupDataInput, ledChipsetPlanned } from './power/ledRail'
import { sharedSupplyInfo } from './power/sharedSupply'
import { targetFamilyFromFqbn, type BuildTargetFamily } from './buildProfile'
import {
  boardLogicVolts,
  boardPinForGpio,
  exactBoardLabel,
  selectedPhysicalBoardProfile,
  type PhysicalBoardPinProfile,
  type PhysicalBoardProfile,
} from './boards/boardProfiles'
import { rtcI2cPinsForProfile } from './pins/rtcPins'
import { segmentControllerFor, segmentControllerIsI2c } from '../state/displays/segmentDisplay'
import { OLED_TRANSPORT_PINS, asOledAddress, oledAddressLabel } from '../state/displays/oledSurface'
import { isHardwareNodeType, ledPitchMm } from './hardware'
import { closestLedSpacingMm, positionsMmPerUnit, stringPositions, stringSpanMm } from '../state/output/stringPositions'
import { partById, partPinLabelForProperty, type PartMosfetProtectionSpec } from './parts/partCatalogue'
import { PART_FIELDS } from './parts/partFields'
import type { BusAssignment } from './pins/busTopology'
import { sdSpiPinsForBoard } from './pins/sdPinDefaults'
import { resolvePartIdentity } from './parts/partOptions'
import { I2C_BUS_PROPERTY, isPartPinRef, usesOffBoardI2cBus } from './parts/partReferences'
import { i2cMultiplexerChannelPinLabels } from './parts/manifest/i2cMultiplexerBlock'
import { boardHasInternalDac, hasAudioOutputStage, powerAmplifierFeed, powerAmplifierSource } from '../state/audio/audioOutput'
import { micModuleFor } from '../state/peripherals/micModules'
import { LED_OUTPUT_FORM_LABELS, outputForm, outputGridDims, outputLedTotal } from '../state/output/ledOutputForm'
import { ledProductOf } from '../state/output/ledProduct'
import { LANE_PIN_KEY_PREFIX, claimedLanePins, dataLanePlan, dataLaneRunsAreColumns } from '../state/output/dataLanes'
import { chainEntry, matrixWiringApplies, matrixWiringFromProps } from '../state/output/xyLayout'
import { normalizeButtonBankEntries } from '../state/player/buttonBank'
import { relayLoadLabel, relayPinKeys } from '../state/peripherals/relayModule'
import {
  DEFAULT_POWER_SWITCH_PART_ID, POWER_SWITCH_RGB_COMPONENTS, PROTECTED_SWITCH_INPUT_PIN_KEYS, formatAmps,
  powerSwitchChannelDims, powerSwitchChannelInStrip, powerSwitchChannels, powerSwitchPwmHz, powerSwitchRgb,
  powerSwitchRgbLeads, protectedSwitchLimit, protectedSwitchPowerOnLimit, protectedSwitchSpec,
} from '../state/peripherals/powerSwitch'
import { BUZZER_PART_ID, BUZZER_PITCH_MAX_HZ, BUZZER_PITCH_MIN_HZ, buzzerPitchHz, buzzerSpec } from '../state/peripherals/buzzer'
import {
  PCA9685_PART_ID, formatPwmDriverAddress, pwmDriverAddress, pwmDriverHz, pwmDriverSpec,
} from '../state/peripherals/pwmDriver'
import { DARLINGTON_PART_ID, darlingtonPinKeys, darlingtonSpec } from '../state/peripherals/darlingtonDriver'
import { PD_TRIGGER_PART_ID, converterSourceFor, pdTriggerSpec, pdTriggerVoltage } from '../state/peripherals/pdTrigger'
import { POWER_SUPPLY_NODE_TYPE, powerSupplyName, powerSupplyRating, powerSupplyRatingLabel, stripSupplyFor, supplyForLoad } from '../state/peripherals/powerSupply'
import { CONTACTOR_NODE_TYPE, DEFAULT_CONTACTOR_PART_ID } from '../state/peripherals/contactor'
import { formatAmps as formatMainsAmps, mainsCircuitStatement, planMainsBanks, type MainsBank, type MainsPlan } from './power/mainsBanks'
import { DEFAULT_POWER_MONITOR_PART_ID, formatI2cAddress, powerMonitorAddress, powerMonitorSpec } from '../state/peripherals/powerMonitor'
import { DMX_TRANSCEIVER_NODE_TYPE, DMX_TRANSCEIVER_PART_ID, rs485RxLevelFact, rs485Spec, rs485TerminationFact } from '../state/peripherals/dmxTransceiver'
import { DEFAULT_RTC_MODULE_PART_ID, rtcSpec, rtcSubtitle } from '../state/peripherals/rtcModule'
import { DEFAULT_SD_CARD_PART_ID, sdCardSpec, sdCardSubtitle } from '../state/peripherals/sdCard'
import { partIdOrDefault } from '../state/peripherals/partSpec'
import { MIDI_BAUD, MIDI_DIN_PART_ID, MIDI_INTERFACE_NODE_TYPE, midiCableFact, midiDinSpec } from '../state/peripherals/midiSource'
import { allocateUarts, type UartDevice } from './pins/uartAssignment'
import { DEFAULT_PRESENCE_PART_ID, PRESENCE_UART_PORT, presenceSensorSpec } from '../state/peripherals/presenceSensor'
import { touchButtonSpec, touchElectrodeSpec } from '../state/peripherals/touchButton'
import { analogSensorSpec } from '../state/peripherals/analogSensor'
import { digitalSensorSpec } from '../state/peripherals/digitalSensor'
import { buttonLamp, buttonRead } from '../state/peripherals/button'
import { receiveDividerFitted, receiveDividerSource } from './pins/receiveDivider'
import { pwmChannelName, pwmStrips, pwmStripSupplyId, type PwmStrip } from '../state/peripherals/pwmLedLoad'
import { dmxFixtureChannelsLabel, dmxSentFixtures } from '../state/peripherals/dmxFixture'
import {
  I2C_MULTIPLEXER_NODE_TYPE, formatI2cMultiplexerAddress, i2cMultiplexerAddress, i2cMultiplexerChip, i2cMultiplexerResetPin, muxChannelIssues, muxChannelRef,
  muxChannelUses,
} from '../state/peripherals/i2cMultiplexer'
import {
  ADC_EXPANDER_NODE_TYPE, ADC_NEGATIVE_PIN_KEY, adcExpanderRailVolts, adcChannelIssues, adcChannelUses, adcExpanderAddress, adcExpanderChip, formatAdcExpanderAddress,
} from '../state/peripherals/adcExpander'
import {
  GPIO_EXPANDER_NODE_TYPE, expanderPinIssues, expanderPinUses, formatGpioExpanderAddress, gpioExpanderAddress, gpioExpanderChip,
} from '../state/peripherals/gpioExpander'
import {
  DEFAULT_LIGHT_SENSOR_PART_ID,
  formatLightSensorAddress,
  lightSensorAddress,
  lightSensorPinKeys,
  lightSensorTransport,
} from '../state/peripherals/lightSensor'
import {
  BME280_PART_ID,
  environmentAddress,
  environmentMeasures, environmentTransport,
  environmentSensorSpec,
  formatEnvironmentAddress,
} from '../state/peripherals/environmentSensor'
import { DS18B20_PART_ID, formatPullUp, temperatureSensorSpec } from '../state/peripherals/temperatureSensor'
import {
  HCSR04_PART_ID, distanceSensorAddress, distanceSensorSpec, distanceSensorTransport, distanceSensorXshutPin, formatDistanceSensorAddress,
} from '../state/peripherals/distanceSensor'
import { KY023_PART_ID } from '../state/peripherals/joystick'
import { KEYPAD_PART_ID, keypadColKeys, keypadColumnCount, keypadKeyCount, keypadRowCount, keypadRowKeys } from '../state/peripherals/keypad'
import {
  MPU6050_PART_ID, formatMotionVectorAddress, motionVectorAddress, motionVectorSpec,
} from '../state/peripherals/motionVector'
import {
  MPR121_PART_ID, formatTouchPadAddress, touchPadAddress, touchPadElectrodeCount, touchPadSpec,
} from '../state/peripherals/touchPad'
import { DEFAULT_ETHERNET_PART_ID, ETHERNET_PIN_KEYS, ethernetSpec, ethernetSpiHostForFqbn } from '../state/peripherals/ethernetModule'
import { converterRoleFor, DEFAULT_SOURCE_VOLTAGE, powerConverterModuleFor } from '../state/peripherals/powerConverter'
import { batteryCellSpec, batteryFunctions, batteryModuleSpecFor, packFacts } from '../state/peripherals/battery'
import { dataLinkPartId, dataLinkSpec } from '../state/peripherals/pixelDataExtender'
import { boardNeedsLevelShifter, levelShifterPartIdFor, levelShifterSpec, outputNeedsLevelShifter } from '../state/peripherals/levelShifter'
import { unknownAccessoryParts } from './parts/partResolution'
import {
  COOLING_FAN_PART_ID,
  coolingFanSpec,
} from '../state/peripherals/coolingFan'
import {
  DFPLAYER_PART_ID,
  dfPlayerAudioOutput,
  dfPlayerUartPort,
  uartPlayerMaxCurrentLabel,
  uartPlayerSpec,
  uartPlayerSupplyLabel,
} from '../state/peripherals/dfPlayer'

export interface HardwarePinUse {
  label: string
  nodeId: string
  nodeType: string
  propertyKey: string
  pin: number
  requirement: GpioPropertyRequirement | null
  /** Bus role, where the property name alone cannot resolve it. */
  bus?: BusAssignment
  /** Exact physical pad for a board-owned fixed peripheral alias. */
  boardPinId?: string
  /** True when the board/core owns this assignment rather than a node field. */
  boardDefault?: boolean
  /** Reviewed physical alias when a rendered pad is not present in the map. */
  boardPinLabel?: string
  /**
   * This line's place among all of its part's lines, set only where it is not
   * the line's place in the item's `pins`: an earlier line of the part is on a
   * GPIO expander or an external ADC and so claims no controller pin. A pad
   * found by position reads this, or a joystick with VRx on an ADC drew its
   * VRy wire to the VRx pad.
   */
  signalOrder?: number
}

/**
 * One line of a part that is wired to another part in place of the controller:
 * a pin of a GPIO expander, a channel of an external ADC, or the SDA or SCL
 * of an I2C multiplexer channel (state/peripherals/gpioExpander.ts,
 * adcExpander.ts, i2cMultiplexer.ts). The Build Diagram draws a wire for it
 * between the two parts.
 */
export interface HardwareProviderLine {
  /** The property that names the pin, as the consumer tables key it. */
  propertyKey: string
  /** The line's place among all of its part's lines; see `HardwarePinUse.signalOrder`. */
  order: number
  /** The pad the wire leaves the part from, in the part's own words. */
  label: string
  /** The diagram item of the expander, ADC or multiplexer. */
  providerItemId: string
  /** The pin, or the ADC's or multiplexer's channel. */
  pin: number
  /** The chip's name for that pin or line: GPA3, P5, A0, SD2. */
  pinLabel: string
}

export function boardPinForUse(
  profile: PhysicalBoardProfile | undefined,
  use: HardwarePinUse,
): PhysicalBoardPinProfile | undefined {
  if (use.boardPinId) {
    const exact = profile?.pins?.find((pin) => pin.id === use.boardPinId)
    if (exact) return exact
  }
  return boardPinForGpio(profile, use.pin)
}

export function boardPinLabelForUse(
  profile: PhysicalBoardProfile | undefined,
  use: HardwarePinUse,
): string {
  return boardPinForUse(profile, use)?.label
    ?? use.boardPinLabel
    ?? `${use.boardDefault ? 'Arduino pin' : 'GPIO'} ${use.pin}`
}

export interface HardwareManifestItem {
  id: string
  kind: 'controller' | 'matrix-output' | 'mic-input' | 'line-input' | 'rtc-input' | 'sd-card' | 'amplifier' | 'button-input' | 'touch-button-input' | 'pot-input' | 'encoder-input' | 'motion-input' | 'digital-sensor-input' | 'analog-sensor-input' | 'light-input' | 'environment-input' | 'temperature-input' | 'distance-input' | 'joystick-input' | 'keypad-input' | 'motion-vector-input' | 'touch-pad-input' | 'ir-input' | 'relay-output' | 'power-switch-output' | 'contactor' | 'buzzer-output' | 'cooling-fan-output' | 'pwm-driver-output' | 'gpio-expander' | 'adc-expander' | 'i2c-multiplexer' | 'darlington-driver-output' | 'pd-trigger' | 'power-monitor-input' | 'presence-input' | 'dmx-input' | 'midi-input' | 'ethernet' | 'power-supply' | 'power-converter' | 'battery-pack' | 'battery-module' | 'segment-display' | 'info-display' | 'transport-display' | 'unsupported'
  title: string
  subtitle: string
  sourceNodeId?: string
  sourceNodeType?: string
  supported: boolean
  pins: HardwarePinUse[]
  /** This part's lines that are wired to a GPIO expander or an external ADC. */
  providerLines?: HardwareProviderLine[]
  /**
   * A shared supply's loads on other boards (build/power/sharedSupply.ts):
   * full white in mW, and their plain LED strips. Not a fact of the part.
   */
  otherBoards?: { ledMw: number; stripMa: number; strips: number }
  facts: Record<string, unknown>
  reasons?: string[]
}

/**
 * Parts on the power path, not the signal path: no GPIO, and wired by the
 * electrical plan rather than as peripherals. Every filter that keeps power
 * parts out of signal rows, ground rows and peripheral cards reads this set.
 */
export const POWER_PATH_KINDS: ReadonlySet<HardwareManifestItem['kind']> = new Set([
  'power-supply',
  'power-converter',
  'pd-trigger',
  'battery-pack',
  'battery-module',
])

export interface HardwareManifest {
  targetFamily: BuildTargetFamily
  targetLabel: string
  controller: HardwareManifestItem
  items: HardwareManifestItem[]
  primaryItems: HardwareManifestItem[]
  unsupportedItems: HardwareManifestItem[]
  /** The AC side: switched supply banks, their breakers and contactor coils (build/power/mainsBanks.ts). */
  mains?: MainsPlan
}

const BUILD_DIAGRAM_SUPPORTED_NODE_TYPES = new Set([
  'MatrixOutput',
  'StereoVuMeter',
  'MicInput',
  'LineInput',
  'TouchButtonInput',
  'ButtonBank',
  'PotInput',
  'EncoderInput',
  'RtcModule',
  'GpioExpander',
  'AdcExpander',
  'I2cMultiplexer',
  'SDCard',
  'Amplifier',
  'PowerAmplifier',
  'DFPlayerOutput',
  'MotionInput',
  'DigitalSensorInput',
  'AnalogSensorInput',
  'PresenceInput',
  'LightInput',
  'EnvironmentInput',
  'TemperatureInput',
  'DistanceInput',
  'JoystickInput',
  'KeypadInput',
  'MotionVectorInput',
  'TouchPadInput',
  'IRRemoteInput',
  'PowerMonitorInput',
  'RelayOutput',
  'PowerSwitchOutput',
  'BuzzerOutput',
  'CoolingFanOutput',
  'PwmDriverOutput',
  'DarlingtonDriverOutput',
  DMX_TRANSCEIVER_NODE_TYPE,
  MIDI_INTERFACE_NODE_TYPE,
  'EthernetModule',
  'PowerSupply',
  'PowerConverter',
  'PdTriggerSource',
  CONTACTOR_NODE_TYPE,
  'BatteryPack',
  'BatteryModule',
  'SegmentDisplay',
  'InfoDisplay',
  'TransportDisplay',
  'TouchInput',
])

/**
 * The Stereo VU Meter's reviewed wiring is a pair of 5 V rails; its 12 V
 * equivalents are not planned. LED outputs take every chipset
 * `ledChipsetPlanned` names, 12 V included.
 */
const STEREO_VU_ONE_WIRE_CHIPSETS = new Set(
  // No backup data line either: the meter's two runs draw no BI tie.
  [...PLANNED_ONE_WIRE_CHIPSETS].filter((chipset) => ledSupplyVolts(chipset) === 5 && backupDataInput(chipset) === undefined),
)

/** A pin count in words, for the few sentences that spell one out (a keypad's rows and columns). */
const NUMBER_WORDS: readonly string[] = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

function nodeLabel(node: StudioNode): string {
  return String(node.data.label ?? node.data.nodeType)
}

/**
 * Silkscreen first, then the hardware field's own name, then the property key.
 * A hand-listed SPI map left parallel lines unlabelled (`undefined` on the
 * wire) the moment a second transport arrived.
 */
function pinPropertyLabel(partId: string, nodeType: string, key: string): string {
  return partPinLabelForProperty(partId, key)
    ?? PART_FIELDS[nodeType]?.find((field) => field.key === key)?.label
    ?? key
}

/**
 * A protected switch's facts for the sheet and the electrical plan: what it
 * is, the limit the sketch sets and the range it can really trip in, and the
 * load the user stated. The numbers travel as numbers so the plan can size
 * against them; the strings are what the sheet prints.
 */
function protectedSwitchFacts(props: Record<string, unknown>, protection: PartMosfetProtectionSpec): Record<string, unknown> {
  const limit = protectedSwitchLimit(props)
  const powerOn = protectedSwitchPowerOnLimit(protection)
  const loadCurrentA = Number(props.loadCurrentA)
  const loadVoltage = Number(props.loadVoltage)
  return {
    protection: `${protection.device} eFuse, ${protection.side}-side, soft start about ${protection.softStartMs} ms, ${protection.faultResponse === 'auto-retry' ? 'retries after a fault' : 'latches off after a fault'}`,
    logic: `${protection.logicVolts} V only`,
    ...(limit ? {
      currentLimit: `${formatAmps(limit.nominalA)} set; trips between ${formatAmps(limit.lowA)} and ${formatAmps(limit.highA)}`,
      currentLimitCode: limit.code,
      limitNominalA: Math.round(limit.nominalA * 100) / 100,
      // Rounded outwards, so the plan never reads a narrower band than the part has.
      limitLowA: Math.floor(limit.lowA * 100) / 100,
      limitHighA: Math.ceil(limit.highA * 100) / 100,
    } : {}),
    powerOnLimit: `${formatAmps(powerOn.lowA)}-${formatAmps(powerOn.highA)} until the sketch writes the limit`,
    loadSupplyMinV: protection.loadSupplyMinV,
    loadSupplyMaxV: protection.loadSupplyMaxV,
    loadCurrentA: Number.isFinite(loadCurrentA) && loadCurrentA > 0 ? loadCurrentA : 0,
    loadVoltage: Number.isFinite(loadVoltage) ? loadVoltage : 0,
    signals: `Fault from ${protection.faultLabel} (${protection.faultActiveLow ? 'low' : 'high'} in a fault), Power Good from ${protection.powerGoodLabel}`,
  }
}

function matrixOutputLabel(node: StudioNode, ordinal: number, count: number): string {
  const label = LED_OUTPUT_FORM_LABELS[outputForm(node.data.properties as Record<string, unknown>)]
  return count > 1 ? `${label} ${ordinal}` : label
}

/** A Stereo VU rail is always a 5 V rail (`STEREO_VU_ONE_WIRE_CHIPSETS`). */
const STEREO_VU_NOMINAL_VOLTAGE = 5

/**
 * SDA and SCL are driven low and released by the controller, so each needs an
 * output-capable pin: an input-only GPIO (34–39 on the classic ESP32) can
 * listen on the bus but never answer, and the board check must refuse it the
 * way it refuses an LED data pin there. `gpioRequirementForProperty` answers
 * null for the pair because a bus line is not an ordinary pin assignment; the
 * electrical requirement is stated here, where the pair is claimed.
 */
const I2C_LINE_REQUIREMENT: GpioPropertyRequirement = { capability: 'digitalOutput', pullup: false }

/**
 * A pin field's value as a GPIO number, or undefined when it is unset.
 *
 * `Number('')` is 0, so a cleared field read through `Number(value ?? fallback)`
 * claimed GPIO 0 instead of falling back to the board's default pad.
 */
function configuredPin(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

export function collectPinUses(nodes: StudioNode[], selectedFqbn = ''): HardwarePinUse[] {
  const uses: HardwarePinUse[] = []
  const rtcPins = rtcI2cPinsForProfile(selectedPhysicalBoardProfile(nodes))
  const sdSpiPins = sdSpiPinsForBoard(selectedPhysicalBoardProfile(nodes), selectedFqbn)
  const matrixOutputs = nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
  const matrixOrdinal = new Map(matrixOutputs.map((node, index) => [node.id, index + 1]))
  const pushBus = (
    node: StudioNode, label: string, propertyKey: string, value: unknown, bus: BusAssignment,
  ) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return
    uses.push({
      label,
      nodeId: node.id,
      nodeType: node.data.nodeType,
      propertyKey,
      pin: value,
      requirement: gpioRequirementForProperty(node.data.nodeType, propertyKey, node.data.properties as Record<string, unknown>),
      bus,
    })
  }
  const push = (node: StudioNode, label: string, propertyKey: string, value: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return
    const nodeType = node.data.nodeType
    // A line the module ties on its own PCB claims no GPIO, so it must not
    // enter this walk: everything downstream — board compatibility, collision
    // checking, allocation, the diagram's wires — reads a use as a pin in use.
    if (pinPropertyIsUnwired(nodeType, propertyKey, value)) return
    const props = node.data.properties as Record<string, unknown>
    uses.push({
      label,
      nodeId: node.id,
      nodeType,
      propertyKey,
      pin: value,
      requirement: gpioRequirementForProperty(nodeType, propertyKey, props),
    })
  }
  const pushI2c = (node: StudioNode, baseLabel: string, props: Record<string, unknown>) => {
    // A bus or a line on another part (a mux channel, an expander pin) is not the
    // board's SDA/SCL pair. Claiming the default pair for it would be a pin
    // nothing is wired to; the node is reported instead (partResolution.ts).
    if (usesOffBoardI2cBus(props) || isPartPinRef(props.sdaPin) || isPartPinRef(props.sclPin)) return
    const sdaPin = configuredPin(props.sdaPin) ?? rtcPins?.sda.arduinoPin ?? 21
    const sclPin = configuredPin(props.sclPin) ?? rtcPins?.scl.arduinoPin ?? 22
    const sdaIsDefault = !!rtcPins && sdaPin === rtcPins.sda.arduinoPin
    const sclIsDefault = !!rtcPins && sclPin === rtcPins.scl.arduinoPin
    uses.push({
      label: `${baseLabel} SDA`, nodeId: node.id, nodeType: node.data.nodeType,
      propertyKey: 'sdaPin', pin: sdaPin, requirement: I2C_LINE_REQUIREMENT,
      boardPinId: sdaIsDefault ? rtcPins.sda.boardPin?.id : undefined,
      boardDefault: sdaIsDefault,
      boardPinLabel: sdaIsDefault ? rtcPins.sda.displayLabel : undefined,
    })
    uses.push({
      label: `${baseLabel} SCL`, nodeId: node.id, nodeType: node.data.nodeType,
      propertyKey: 'sclPin', pin: sclPin, requirement: I2C_LINE_REQUIREMENT,
      boardPinId: sclIsDefault ? rtcPins.scl.boardPin?.id : undefined,
      boardDefault: sclIsDefault,
      boardPinLabel: sclIsDefault ? rtcPins.scl.displayLabel : undefined,
    })
  }
  // The internal DAC is a pin claim only where the sketch would drive it: the
  // classic ESP32, chosen by FQBN or by the Board node's profile when the
  // caller passed none. Claiming GPIO25/26 everywhere held a Pico W's pot off
  // GPIO26 for a DAC that board does not have.
  const dacFqbn = selectedFqbn || selectedPhysicalBoardProfile(nodes)?.compatibleFqbns[0] || ''
  for (const node of nodes) {
    const props = node.data.properties as Record<string, unknown>
    const baseLabel = node.data.nodeType === 'MatrixOutput'
      ? matrixOutputLabel(node, matrixOrdinal.get(node.id) ?? 1, matrixOutputs.length)
      : nodeLabel(node)
    switch (node.data.nodeType) {
      case 'MicInput':
        push(node, `${baseLabel} I2S WS`, 'i2sWs', props.i2sWs)
        push(node, `${baseLabel} I2S SCK`, 'i2sSck', props.i2sSck)
        push(node, `${baseLabel} I2S SD`, 'i2sSd', props.i2sSd)
        break
      case 'LineInput':
        push(node, `${baseLabel} I2S MCLK`, 'i2sMclk', props.i2sMclk)
        push(node, `${baseLabel} I2S BCLK`, 'i2sBclk', props.i2sBclk)
        push(node, `${baseLabel} I2S LRCLK`, 'i2sLrclk', props.i2sLrclk)
        push(node, `${baseLabel} I2S DOUT`, 'i2sDout', props.i2sDout)
        break
      // Wired whether or not a DMX512 or DIN node reads them yet, like the
      // DS3231: the part is on the bench. The UART is not a pin
      // (pins/uartAssignment.ts).
      case DMX_TRANSCEIVER_NODE_TYPE:
        push(node, `${baseLabel} TX pin`, 'dmxTxPin', props.dmxTxPin)
        push(node, `${baseLabel} RX pin`, 'dmxRxPin', props.dmxRxPin)
        push(node, `${baseLabel} enable pin`, 'dmxEnablePin', props.dmxEnablePin)
        break
      case MIDI_INTERFACE_NODE_TYPE:
        push(node, `${baseLabel} RX pin`, 'midiRxPin', props.midiRxPin)
        break
      case 'MatrixOutput':
        if (outputForm(props) === 'hub75') {
          const hub75Props = { ...libraryDefaults('MatrixOutput'), ...props }
          push(node, `${baseLabel} R1 pin`, 'hub75R1Pin', hub75Props.hub75R1Pin)
          push(node, `${baseLabel} G1 pin`, 'hub75G1Pin', hub75Props.hub75G1Pin)
          push(node, `${baseLabel} B1 pin`, 'hub75B1Pin', hub75Props.hub75B1Pin)
          push(node, `${baseLabel} R2 pin`, 'hub75R2Pin', hub75Props.hub75R2Pin)
          push(node, `${baseLabel} G2 pin`, 'hub75G2Pin', hub75Props.hub75G2Pin)
          push(node, `${baseLabel} B2 pin`, 'hub75B2Pin', hub75Props.hub75B2Pin)
          push(node, `${baseLabel} row-select A`, 'hub75APin', hub75Props.hub75APin)
          push(node, `${baseLabel} row-select B`, 'hub75BPin', hub75Props.hub75BPin)
          push(node, `${baseLabel} row-select C`, 'hub75CPin', hub75Props.hub75CPin)
          push(node, `${baseLabel} row-select D`, 'hub75DPin', hub75Props.hub75DPin)
          if (hub75Props.hub75WideScan === true) push(node, `${baseLabel} row-select E`, 'hub75EPin', hub75Props.hub75EPin)
          push(node, `${baseLabel} clock pin`, 'hub75ClkPin', hub75Props.hub75ClkPin)
          push(node, `${baseLabel} latch pin`, 'hub75LatPin', hub75Props.hub75LatPin)
          push(node, `${baseLabel} output-enable pin`, 'hub75OePin', hub75Props.hub75OePin)
        } else {
          push(node, `${baseLabel} data pin`, 'dataPin', props.dataPin)
          if (SPI_CHIPSETS.has(String(props.chipset ?? 'WS2812B'))) push(node, `${baseLabel} clock pin`, 'clockPin', props.clockPin)
          // Every lane of a chain split across pins drives its own GPIO.
          for (const lane of claimedLanePins(props)) {
            uses.push({
              label: `${baseLabel} lane ${lane.lane} data pin`,
              nodeId: node.id,
              nodeType: node.data.nodeType,
              propertyKey: `${LANE_PIN_KEY_PREFIX}${lane.index}`,
              pin: lane.pin,
              requirement: { capability: 'digitalOutput', pullup: false },
            })
          }
        }
        break
      case 'StereoVuMeter':
        // Two data lines always; the two clock lines only on a clocked
        // chipset, so a clockless fixture never holds pins it does not drive.
        push(node, `${baseLabel} left data pin`, 'leftDataPin', props.leftDataPin)
        push(node, `${baseLabel} right data pin`, 'rightDataPin', props.rightDataPin)
        if (stereoVuPinKeys(props).includes('leftClockPin')) {
          push(node, `${baseLabel} left clock pin`, 'leftClockPin', props.leftClockPin)
          push(node, `${baseLabel} right clock pin`, 'rightClockPin', props.rightClockPin)
        }
        break
      case 'InfoDisplay': {
        // Which wires exist depends on the module: a 7-pin SPI SH1106 has a
        // select, a data/command and a reset line, and a 4-pin I2C SSD1306 has
        // none of the three. Reserving all seven would hold five pins the
        // sketch never drives and hand the next part a bus it should share.
        if (oledTransportForProps(props) === 'i2c') {
          pushI2c(node, baseLabel, props)
          break
        }
        push(node, `${baseLabel} CS`, 'csPin', props.csPin)
        push(node, `${baseLabel} DC`, 'dcPin', props.dcPin)
        push(node, `${baseLabel} RESET`, 'resetPin', props.resetPin)
        push(node, `${baseLabel} SCK`, 'sckPin', props.sckPin)
        push(node, `${baseLabel} MOSI`, 'mosiPin', props.mosiPin)
        break
      }
      // Display (the document node) has no pins — it names no peripheral
      // item in either switch below either, for the same reason.
      case 'TransportDisplay': {
        const partId = String(props.partId ?? 'st7789-tft-240x240')
        for (const key of transportDisplayPinKeysForProps(props)) {
          const label = pinPropertyLabel(partId, 'TransportDisplay', key)
          push(node, `${baseLabel} ${label}`, key, props[key])
        }
        break
      }
      case 'SegmentDisplay': {
        // Which pins exist depends on the module. A TM1637's two wires are its
        // own; a MAX7219 clocks a bit-banged shift register that an SPI OLED
        // may share (`softspi`), so its roles are resolved here — the only walk that knows
        // which module the node is — and carried on the use itself.
        const segment = segmentControllerFor(partById(String(props.partId ?? ''))?.display?.controller)
        if (segmentControllerIsI2c(segment)) {
          pushI2c(node, baseLabel, props)
        } else if (segment.id === 'MAX7219') {
          pushBus(node, `${baseLabel} CLK`, 'clkPin', props.clkPin, { kind: 'softspi', role: 'sck' })
          pushBus(node, `${baseLabel} DIN`, 'dinPin', props.dinPin, { kind: 'softspi', role: 'mosi' })
          pushBus(node, `${baseLabel} LOAD/CS`, 'csPin', props.csPin, { kind: 'softspi', role: 'cs' })
        } else {
          push(node, `${baseLabel} CLK`, 'clkPin', props.clkPin)
          push(node, `${baseLabel} DIO`, 'dioPin', props.dioPin)
        }
        break
      }
      case 'TouchButtonInput':
        push(node, `${baseLabel} SIG pin`, 'pin', props.pin)
        break
      case 'ButtonBank':
        for (const button of normalizeButtonBankEntries(props.buttons)) {
          // A row on a GPIO expander claims no controller pin.
          if (typeof button.pin !== 'number') continue
          uses.push({
            label: `${button.label} pin`,
            nodeId: node.id,
            nodeType: node.data.nodeType,
            propertyKey: `buttons.${button.id}.pin`,
            pin: button.pin,
            requirement: { capability: 'digitalInput', pullup: buttonRead(props, button.pullup).pullup },
          })
        }
        break
      case 'PotInput':
        push(node, `${baseLabel} pin`, 'pin', props.pin)
        break
      case 'MotionInput':
        push(node, `${baseLabel} OUT pin`, 'pin', props.pin)
        break
      // One signal line; the requirement (analog, or digital with the part's
      // pull-up) is read from the part by `gpioRequirementForProperty`.
      case 'DigitalSensorInput':
        push(node, `${baseLabel} signal pin`, 'pin', props.pin)
        break
      // A differential part's S- is always an ADC input, never a GPIO: it is
      // walked only so the Build Diagram knows its place among the part's lines.
      case 'AnalogSensorInput':
        push(node, `${baseLabel} signal pin`, 'pin', props.pin)
        if (analogSensorSpec(props.partId)?.differential) push(node, `${baseLabel} S- pin`, ADC_NEGATIVE_PIN_KEY, props[ADC_NEGATIVE_PIN_KEY])
        break
      // One UART receive line, from the sensor's TX pad.
      case 'PresenceInput':
        push(node, `${baseLabel} RX pin`, 'rxPin', props.rxPin)
        break
      // An SPI bus plus two control lines. Where the chip gives the module an
      // SPI host of its own, the bus lines are its alone; on a one-host chip it
      // shares `SPI` with any colour panel, so they are SPI lines the panel
      // also drives (see state/peripherals/ethernetModule.ts).
      case 'EthernetModule': {
        const shared = ethernetSpiHostForFqbn(selectedFqbn) === 'shared'
        const line = (label: string, key: string, role: BusAssignment['role']) => shared
          ? pushBus(node, `${baseLabel} ${label}`, key, props[key], { kind: 'spi', role })
          : push(node, `${baseLabel} ${label}`, key, props[key])
        line('SCLK', 'sckPin', 'sck')
        line('MOSI', 'mosiPin', 'mosi')
        line('MISO', 'misoPin', 'miso')
        line('SCNn', 'csPin', 'cs')
        push(node, `${baseLabel} INTn`, 'intPin', props.intPin)
        push(node, `${baseLabel} RSTn`, 'resetPin', props.resetPin)
        break
      }
      // One pin whatever the remote has: the receiver demodulates every key
      // onto the same line, so the learned buttons cost no GPIO of their own.
      case 'IRRemoteInput':
        push(node, `${baseLabel} OUT pin`, 'pin', props.pin)
        break
      case 'LightInput':
        if (lightSensorTransport(props.partId) === 'i2c') pushI2c(node, baseLabel, props)
        else push(node, `${baseLabel} signal pin`, 'pin', props.pin)
        break
      case 'EnvironmentInput':
        if (environmentTransport(props.partId) === 'gpio') push(node, `${baseLabel} DATA pin`, 'pin', props.pin)
        else pushI2c(node, baseLabel, props)
        break
      case 'TemperatureInput':
        push(node, `${baseLabel} DATA pin`, 'pin', props.pin)
        break
      case 'MotionVectorInput':
      case 'TouchPadInput':
      case 'PwmDriverOutput':
        pushI2c(node, baseLabel, props)
        break
      case 'KeypadInput':
        keypadRowKeys(props.partId).forEach((key, index) => push(node, `${baseLabel} row ${index + 1} pin`, key, props[key]))
        keypadColKeys(props.partId).forEach((key, index) => push(node, `${baseLabel} column ${index + 1} pin`, key, props[key]))
        break
      case 'JoystickInput':
        push(node, `${baseLabel} X axis pin`, 'xPin', props.xPin)
        push(node, `${baseLabel} Y axis pin`, 'yPin', props.yPin)
        push(node, `${baseLabel} switch pin`, 'swPin', props.swPin)
        break
      case 'DistanceInput':
        if (distanceSensorTransport(props.partId) === 'i2c') {
          pushI2c(node, baseLabel, props)
          const xshut = distanceSensorXshutPin(props)
          if (xshut !== null) push(node, `${baseLabel} SHDN`, 'xshutPin', xshut)
          break
        }
        push(node, `${baseLabel} Trig pin`, 'trigPin', props.trigPin)
        push(node, `${baseLabel} Echo pin`, 'echoPin', props.echoPin)
        break
      case 'EncoderInput':
        push(node, `${baseLabel} pin A`, 'pinA', props.pinA)
        push(node, `${baseLabel} pin B`, 'pinB', props.pinB)
        push(node, `${baseLabel} switch pin`, 'pinSW', props.pinSW)
        break
      case 'RelayOutput': {
        const inputLabels = partById(String(props.partId ?? ''))?.relay?.channelInputLabels
        for (const [index, key] of relayPinKeys(props.partId).entries()) {
          push(node, `${baseLabel} ${inputLabels?.[index] ?? `IN${index + 1}`}`, key, props[key])
        }
        break
      }
      case 'DarlingtonDriverOutput':
        darlingtonPinKeys().forEach((key, index) => push(node, `${baseLabel} ${index + 1}B`, key, props[key]))
        break
      case 'BuzzerOutput':
        push(node, `${baseLabel} ${pinPropertyLabel(String(props.partId ?? BUZZER_PART_ID), 'BuzzerOutput', 'sigPin')}`, 'sigPin', props.sigPin)
        break
      case 'CoolingFanOutput':
        push(node, `${baseLabel} PWM`, 'pwmPin', props.pwmPin)
        push(node, `${baseLabel} RPM`, 'tachPin', props.tachPin)
        break
      case 'DFPlayerOutput':
        push(node, `${baseLabel} TX`, 'uartRxPin', props.uartRxPin)
        push(node, `${baseLabel} RX`, 'uartTxPin', props.uartTxPin)
        push(node, `${baseLabel} BUSY`, 'busyPin', props.busyPin)
        break
      case 'PowerSwitchOutput':
        // Named as the board prints each input: PWM on the LR7843, A to D on
        // the Mosfetti, PWM1 to PWM4 on the YYNMOS-4.
        for (const channel of powerSwitchChannels(props.partId)) {
          push(node, `${baseLabel} ${channel.input}`, channel.pinKey, props[channel.pinKey])
        }
        // A protected switch reads its FLT and PGD lines and writes its
        // current limit over the board's I2C bus.
        if (protectedSwitchSpec(props.partId)) {
          for (const key of PROTECTED_SWITCH_INPUT_PIN_KEYS) {
            push(node, `${baseLabel} ${pinPropertyLabel(String(props.partId), 'PowerSwitchOutput', key)}`, key, props[key])
          }
          pushI2c(node, baseLabel, props)
        }
        break
      // Both join the board's one I2C bus, on the board's own Wire pair
      // unless the node names another. A DS3231 on the bench is wired
      // whether or not a Clock reads it yet.
      case 'PowerMonitorInput':
      case 'RtcModule':
      case 'GpioExpander':
      case 'AdcExpander':
        pushI2c(node, baseLabel, props)
        break
      case 'I2cMultiplexer': {
        pushI2c(node, baseLabel, props)
        const reset = i2cMultiplexerResetPin(props)
        if (reset !== null) push(node, `${baseLabel} RESET`, 'resetPin', reset)
        break
      }
      case 'SDCard':
        for (const [propertyKey, label, fallback] of [
          ['sdCsPin', `${baseLabel} CS pin`, sdSpiPins?.cs],
          ['sdSckPin', `${baseLabel} SCK`, sdSpiPins?.sck],
          ['sdMosiPin', `${baseLabel} MOSI`, sdSpiPins?.mosi],
          ['sdMisoPin', `${baseLabel} MISO`, sdSpiPins?.miso],
        ] as const) {
          const pin = configuredPin(props[propertyKey]) ?? fallback
          if (pin === undefined) continue
          uses.push({
            label,
            nodeId: node.id,
            nodeType: node.data.nodeType,
            propertyKey,
            pin,
            requirement: gpioRequirementForProperty(node.data.nodeType, propertyKey, props),
            boardDefault: fallback !== undefined && pin === fallback,
          })
        }
        /*
         * The internal DAC has no part of its own — it *is* the output stage,
         * on two pins the library fixes for us, so they are claimed here.
         *
         * A card with no audio stage falls back to the internal DAC only on
         * the classic ESP32 (`boardHasInternalDac`, the same rule
         * `audioOutputMode` builds the player with); every other board has
         * no DAC to fall back on, and the show's missing amplifier is already
         * an error there. Claiming 25/26 on those boards held a Pico W's
         * GPIO26 against a pot for a stage that could never exist. A power
         * amplifier on the bench claims them itself.
         */
        if (!hasAudioOutputStage(nodes) && boardHasInternalDac(dacFqbn)) {
          push(node, `${baseLabel} internal DAC L (GPIO25)`, 'internalDacLeft', 25)
          push(node, `${baseLabel} internal DAC R (GPIO26)`, 'internalDacRight', 26)
        }
        break
      case 'PowerAmplifier':
        /*
         * An analog power amplifier has no I2S receiver in it. Fed by a DAC it
         * touches no GPIO at all — its line in comes off the DAC's line out —
         * and fed by nothing else it takes line level from the classic ESP32's
         * own DAC, on the two pins the library fixes.
         *
         * Distinct keys, not one `internalDac` for both: the diagram builds a
         * connection id from `${item.id}:${propertyKey}`, so a shared key
         * collapses the pair into one id — the two DAC pins rendered as a
         * duplicate of GPIO25 with GPIO26 missing.
         */
        if (powerAmplifierFeed(nodes) === 'internalDac') {
          push(node, `${baseLabel} line in L (GPIO25)`, 'internalDacLeft', 25)
          push(node, `${baseLabel} line in R (GPIO26)`, 'internalDacRight', 26)
        }
        break
      case 'Amplifier': {
        push(node, `${baseLabel} I2S BCLK`, 'i2sBclk', props.i2sBclk)
        push(node, `${baseLabel} I2S LRC`, 'i2sLrc', props.i2sLrc)
        push(node, `${baseLabel} I2S DOUT`, 'i2sDout', props.i2sDout)
        break
      }
    }
  }
  return uses
}

const ACCESSORY_REASON_NAMES: Record<string, string> = {
  partId: 'LED product',
  dataLinkPartId: 'data link part',
  levelShifterPartId: 'level shifter',
}

/** Why an output is held when it names a part this version does not have. */
function unknownAccessoryReason(property: string, id: string): string {
  return `The ${ACCESSORY_REASON_NAMES[property] ?? 'part'} "${id}" is not in this version of Design Studio, so this output is not drawn. Choose a part this version lists, or open the project in a newer Design Studio.`
}

function buildMatrixOutputItem(node: StudioNode, ordinal: number, count: number, pinUses: HardwarePinUse[], powerCapMa: number | null): HardwareManifestItem {
  const props = node.data.properties as Record<string, unknown>
  const form = outputForm(props)
  const { width, height } = outputGridDims(props)
  const pixelCount = outputLedTotal(props)
  const chipset = String(props.chipset ?? 'WS2812B')
  const extender = dataLinkSpec(props)
  const chipsetReasons = ledChipsetPlanned(chipset)
    ? []
    : [`${chipset} needs a dedicated Build Diagram signal and power profile before physical wiring can be generated.`]
  const product = ledProductOf(props)
  const backupData = backupDataInput(chipset)
  // A named part this version lacks is held, never drawn as Custom or Direct.
  const unknownAccessories = unknownAccessoryParts('MatrixOutput', props).map((part) => unknownAccessoryReason(part.property, part.id))
  // A positioned string carries its shape and its physical span, so the
  // diagram can picture where the LEDs hang instead of a straight run.
  const positioned = stringPositions(props)
  const mmPerUnit = positioned ? positionsMmPerUnit(props, positioned, ledPitchMm(form, props.partId)) : null
  const span = positioned && mmPerUnit ? stringSpanMm(positioned, mmPerUnit) : null
  // Where the data-in wire lands on the panel, for the diagram's picture of
  // it. Only an LED matrix in a matrix or panels layout has one to state.
  const wiring = matrixWiringApplies(props) ? matrixWiringFromProps(props) : null
  // The corner the chain really starts in and the way it sets off, whatever
  // the layout: read back from the firmware's own table, so a rotated first
  // panel or a custom map is pictured where it is.
  const dataIn = form === 'matrix' ? chainEntry(width, height, props) : null
  return {
    id: `output:${node.id}`,
    kind: 'matrix-output',
    title: matrixOutputLabel(node, ordinal, count),
    subtitle: (form === 'matrix' || form === 'hub75'
      ? `${width}×${height} ${chipset} route`
      : `${pixelCount}-LED ${chipset} ${form} route`)
      + (span ? ` · positioned over ${span.widthMm} × ${span.heightMm} mm` : '')
      + (extender ? ' · differential link' : ''),
    sourceNodeId: node.id,
    sourceNodeType: node.data.nodeType,
    supported: ledChipsetPlanned(chipset) && unknownAccessories.length === 0,
    pins: pinUses,
    facts: {
      width,
      height,
      pixelCount,
      form,
      routeOrdinal: ordinal,
      layout: String(props.layout ?? 'matrix'),
      ...(wiring ? { serpentine: wiring.serpentine, startCorner: wiring.startCorner, firstRun: wiring.firstRun } : {}),
      ...(dataIn ? { dataIn } : {}),
      chipset,
      ...(unknownAccessories.length > 0 ? { unknownParts: unknownAccessories } : {}),
      // The named LED product, so the electrical plan reads its voltage and current.
      ...(product ? { ledPartId: product.partId } : {}),
      // A 12 V WS2811 strip lights three LEDs per addressed pixel.
      ...(product?.spec.ledsPerPixel && product.spec.ledsPerPixel > 1 ? { ledsPerPixel: product.spec.ledsPerPixel } : {}),
      // A WS2815's backup data input, tied to ground at the strip's first pixel.
      ...(backupData ? { backupDataInput: backupData } : {}),
      ...(positioned && mmPerUnit && span ? {
        positions: positioned.points,
        positionCanvas: { width: positioned.canvasW, height: positioned.canvasH },
        positionsMmPerUnit: mmPerUnit,
        spanMm: span,
        closestLedSpacingMm: closestLedSpacingMm(positioned, mmPerUnit),
      } : {}),
      ...(extender ? {
        dataLinkPartId: dataLinkPartId(props),
        dataLinkMaxDistanceMeters: extender.maxDistanceMeters,
        dataLinkConductors: extender.pairConductors,
      } : {}),
      // The LED rail: the product's, else the Custom output's own choice, else the chipset's usual.
      nominalVoltage: ledSupplyVolts(chipset, props.partId, props.supplyVolts),
      desiredCurrentCapMa: powerCapMa,
    },
    reasons: chipsetReasons.length + unknownAccessories.length > 0 ? [...chipsetReasons, ...unknownAccessories] : undefined,
  }
}

/**
 * An LED output's Build Diagram items: the fixture, or one item per lane when
 * its chain is split across data pins.
 *
 * Each lane is a physical run starting at its own first LED, so it is drawn
 * the way a separate run is: its own data wire, level-shifter channel and
 * resistor, and its own TX/RX pair where the output uses a data extender.
 * Lane 1 keeps the fixture's id, so anything that finds the output by its id
 * still lands on the chain's start. The current cap is split by LED count,
 * so the power plan's totals are the fixture's own.
 */
function buildMatrixOutputItems(node: StudioNode, ordinal: number, count: number, pinUses: HardwarePinUse[], powerCapMa: number | null): HardwareManifestItem[] {
  const props = node.data.properties as Record<string, unknown>
  const plan = dataLanePlan(props)
  const whole = buildMatrixOutputItem(node, ordinal, count, pinUses, powerCapMa)
  if (plan.lanes <= 1) return [whole]
  const { width } = outputGridDims(props)
  const tileRows = props.layout === 'panels'
    ? Math.max(1, Math.floor(outputGridDims(props).height / Math.max(1, Math.round(Number(props.tilesY ?? 1)))))
    : 1
  // A lane of whole rows is drawn as those rows (whole columns, on a matrix
  // wired by columns); a lane of panels that are not whole rows of the grid as
  // the panels side by side.
  const gridHeight = outputGridDims(props).height
  const full = outputGridDims(props)
  const laneGrid = outputForm(props) === 'matrix' && dataLaneRunsAreColumns(props) && plan.perLane % gridHeight === 0
    ? { width: plan.perLane / gridHeight, height: gridHeight }
    : outputForm(props) === 'matrix' && plan.perLane % width === 0
    ? { width, height: plan.perLane / width }
    : outputForm(props) === 'matrix'
      ? { width: plan.perLane / tileRows, height: tileRows }
      : { width: plan.perLane, height: 1 }
  return Array.from({ length: plan.lanes }, (_, index) => {
    const lane = index + 1
    const key = index === 0 ? 'dataPin' : `${LANE_PIN_KEY_PREFIX}${index - 1}`
    const first = index * plan.perLane
    return {
      ...whole,
      id: index === 0 ? whole.id : `${whole.id}:lane${lane}`,
      title: `${whole.title} · lane ${lane} of ${plan.lanes}`,
      subtitle: `LEDs ${first + 1}–${first + plan.perLane} of ${plan.perLane * plan.lanes} · ${whole.subtitle}`,
      pins: pinUses.filter((pin) => pin.propertyKey === key),
      facts: {
        ...whole.facts,
        width: laneGrid.width,
        height: laneGrid.height,
        pixelCount: plan.perLane,
        lane,
        laneCount: plan.lanes,
        laneFirstLed: first,
        // Each lane is its own run with its own data-in end.
        ...(whole.facts.dataIn ? { dataIn: chainEntry(full.width, full.height, props, first, plan.perLane) } : {}),
        desiredCurrentCapMa: powerCapMa == null ? null : Math.round(powerCapMa / plan.lanes),
      },
    }
  })
}

/**
 * The rails have no cap of their own. FastLED's limit is one global
 * `setMaxPowerInVoltsAndMilliamps`, the Board's, and it covers every
 * controller the sketch registers, so each rail is given its share of that
 * cap by LED count, as an LED output is.
 */
function buildStereoVuMeterItems(
  node: StudioNode, pinUses: HardwarePinUse[], capMaPerLed: number | null,
): HardwareManifestItem[] {
  const props = node.data.properties as Record<string, unknown>
  const counts = stereoVuRailCounts(props)
  const chipset = String(props.chipset ?? 'WS2812B')
  // A clocked 5 V rail draws like a clockless one and is wired the same way
  // plus a clock line, so the fixture rows accept the clocked chipsets too.
  const clocked = SPI_CHIPSETS.has(chipset)
  const supported = STEREO_VU_ONE_WIRE_CHIPSETS.has(chipset) || clocked
  return (['left', 'right'] as const).map((side) => {
    const ledCount = counts[side]
    // Data first: the physical diagram draws an output's first pin as its
    // data run, and the clock pin rides along as a second use on the item.
    const railKeys = [`${side}DataPin`, ...(clocked ? [`${side}ClockPin`] : [])]
    const direction = String(props[`${side}Direction`] ?? 'Bottom')
    return {
      id: `output:${node.id}:${side}`,
      kind: 'matrix-output',
      title: `${nodeLabel(node)} — ${side === 'left' ? 'Left' : 'Right'}`,
      subtitle: `${ledCount}-LED ${chipset} vertical rail; data-in at ${direction.toLowerCase()}`,
      sourceNodeId: node.id,
      sourceNodeType: node.data.nodeType,
      supported,
      pins: railKeys.flatMap((key) => pinUses.filter((pin) => pin.propertyKey === key)),
      facts: {
        pixelCount: ledCount,
        width: 1,
        height: ledCount,
        form: 'strip',
        layout: 'strip',
        side,
        dataIn: direction,
        chipset,
        clocked,
        colorOrder: String(props.colorOrder ?? 'GRB'),
        nominalVoltage: STEREO_VU_NOMINAL_VOLTAGE,
        desiredCurrentCapMa: capMaPerLed == null ? null : Math.round(capMaPerLed * ledCount),
        pairedFixtureId: node.id,
      },
      reasons: supported
        ? undefined
        : [`${chipset} is outside the reviewed Stereo VU Meter wiring profile.`],
    }
  })
}

/** A lux chip as people call it: the BH1750FVI is the BH1750. */
function luxChipName(device: string | undefined): string {
  return !device || device === 'BH1750FVI' ? 'BH1750' : device
}

/**
 * Whether an I2C part has its bus: both lines on controller pins, or a channel
 * of an I2C multiplexer, which claims no controller pin
 * (state/peripherals/i2cMultiplexer.ts). Validation judges the channel itself.
 */
function hasI2cPair(pins: readonly HardwarePinUse[], node: StudioNode): boolean {
  if (muxChannelRef(node.data.properties as Record<string, unknown>)) return true
  return pins.some((pin) => pin.propertyKey === 'sdaPin') && pins.some((pin) => pin.propertyKey === 'sclPin')
}

/**
 * Where each of a part's lines sits among all its lines, by property, counting
 * the ones on a provider. `collectPinUses` skips a line that names a pin on
 * another part, so the part is walked once more with every such line standing
 * on a controller pin; only the order of what comes back is read.
 */
function partLineOrders(node: StudioNode, selectedFqbn: string): Map<string, number> {
  const properties = node.data.properties as Record<string, unknown>
  // A part on a multiplexer channel is walked as if on the controller's bus, so its SDA and SCL come back too.
  const placed = Object.fromEntries(Object.entries(properties)
    .filter(([key]) => key !== I2C_BUS_PROPERTY)
    .map(([key, value]) => [key, isPartPinRef(value) ? 0 : value]))
  if (Array.isArray(properties.buttons)) {
    placed.buttons = properties.buttons.map((row) =>
      row && typeof row === 'object' && isPartPinRef((row as { pin?: unknown }).pin) ? { ...row, pin: 0 } : row)
  }
  const walked = collectPinUses([{ ...node, data: { ...node.data, properties: placed } }], selectedFqbn)
  return new Map(walked.filter((use) => use.nodeId === node.id).map((use, index) => [use.propertyKey, index]))
}

/**
 * Record on each item the lines it has on a GPIO expander, an external ADC
 * or an I2C multiplexer channel, and the true place of the lines it still has
 * on the controller. Only sound references are recorded: one with a finding
 * against it is drawn as nothing.
 */
function attachProviderLines(items: HardwareManifestItem[], nodes: StudioNode[], selectedFqbn: string): void {
  const faulty = new Set([
    ...expanderPinIssues(nodes).flatMap((issue) => issue.nodeIds.map((nodeId) => `${nodeId}:${issue.key}`)),
    ...adcChannelIssues(nodes).flatMap((issue) => issue.nodeIds.map((nodeId) => `${nodeId}:${issue.key}`)),
  ])
  const faultyBus = new Set(muxChannelIssues(nodes).map((issue) => issue.nodeId))
  const chipLabels = new Map<string, readonly string[]>()
  for (const node of nodes) {
    const properties = node.data.properties as Record<string, unknown>
    if (node.data.nodeType === GPIO_EXPANDER_NODE_TYPE) chipLabels.set(node.id, gpioExpanderChip(properties)?.pinLabels ?? [])
    if (node.data.nodeType === ADC_EXPANDER_NODE_TYPE) chipLabels.set(node.id, adcExpanderChip(properties)?.channelLabels ?? [])
  }
  const uses = [
    ...expanderPinUses(nodes).map((use) => ({
      nodeId: use.nodeId, key: use.key, label: use.label, providerId: use.expanderId, providerKind: 'gpio-expander',
      pin: use.pin, pinLabel: chipLabels.get(use.expanderId)?.[use.pin],
    })),
    ...adcChannelUses(nodes).map((use) => ({
      nodeId: use.nodeId, key: use.key, label: use.label, providerId: use.adcId, providerKind: 'adc-expander',
      pin: use.channel, pinLabel: chipLabels.get(use.adcId)?.[use.channel],
    })),
  ].filter((use) => !faulty.has(`${use.nodeId}:${use.key}`))
  // A part on a multiplexer channel: its SDA and SCL each run to that channel's pads.
  for (const use of muxChannelUses(nodes)) {
    if (faultyBus.has(use.nodeId)) continue
    const labels = i2cMultiplexerChannelPinLabels(use.channel)
    const line = { nodeId: use.nodeId, providerId: use.muxId, providerKind: 'i2c-multiplexer', pin: use.channel }
    uses.push({ ...line, key: 'sdaPin', label: 'SDA', pinLabel: labels.sda }, { ...line, key: 'sclPin', label: 'SCL', pinLabel: labels.scl })
  }
  for (const item of items) {
    const node = nodes.find((entry) => entry.id === item.sourceNodeId)
    const own = uses.filter((use) => use.nodeId === item.sourceNodeId)
    if (!node || own.length === 0) continue
    const orders = partLineOrders(node, selectedFqbn)
    // A Button row is keyed by its place in the saved list on the provider's
    // side and by its own id on the controller's.
    const rows = node.data.nodeType === 'ButtonBank' ? normalizeButtonBankEntries(node.data.properties.buttons) : []
    const orderOf = (key: string) => {
      const row = /^buttons\[(\d+)\]\.pin$/.exec(key)
      return orders.get(row ? `buttons.${rows[Number(row[1])]?.id}.pin` : key)
    }
    item.providerLines = own.flatMap((use): HardwareProviderLine[] => {
      const order = orderOf(use.key)
      const { pinLabel } = use
      if (order === undefined || pinLabel === undefined) return []
      return [{
        propertyKey: use.key, order, label: use.label,
        providerItemId: `${use.providerKind}:${use.providerId}`, pin: use.pin, pinLabel,
      }]
    })
    item.pins = item.pins.map((pin, index) => {
      const order = orders.get(pin.propertyKey)
      return order === undefined || order === index ? pin : { ...pin, signalOrder: order }
    })
  }
}

function buildPeripheralItem(node: StudioNode, kind: HardwareManifestItem['kind'], subtitle: string, pinUses: HardwarePinUse[]): HardwareManifestItem {
  /*
   * Every peripheral names the exact module it is, resolved the same way both
   * views resolve it. Consumers that need a picture, a size or a datasheet
   * caveat then have one key to look it up by, rather than each keeping its own
   * table of which render belongs to which kind — which is how the Build
   * Diagram came to draw four different audio modules as a MAX98357A and to
   * draw a display as nothing at all.
   */
  const identity = resolvePartIdentity(node.data.nodeType, node.data.properties as Record<string, unknown>)
  return {
    id: `${kind}:${node.id}`,
    kind,
    title: nodeLabel(node),
    subtitle,
    sourceNodeId: node.id,
    sourceNodeType: node.data.nodeType,
    supported: true,
    pins: pinUses,
    facts: identity ? { partId: identity.option.id } : {},
  }
}

/**
 * The supply a potentiometer takes, in volts. A pot is a divider read against
 * the reference of whatever reads its wiper, so it takes that reader's rail:
 * an external ADC's own supply when every wiper is on one ADC, otherwise the
 * controller's logic rail. On the wrong rail it reads only part of its travel
 * (3.3 V into a 5 V ADC) or drives the input past its supply (5 V into a
 * 3.3 V one). A joystick's axes are two pots and follow the same rule.
 */
function potSupplyVolts(nodes: readonly StudioNode[], node: StudioNode, wiperKeys: readonly string[], logicVolts: number, fqbn: string): number {
  const props = node.data.properties as Record<string, unknown>
  const wipers = wiperKeys.map((key) => props[key])
  const first = wipers[0]
  if (isPartPinRef(first) && wipers.every((wiper) => isPartPinRef(wiper) && wiper.part === first.part)) {
    const adc = nodes.find((candidate) => candidate.id === first.part && candidate.data.nodeType === ADC_EXPANDER_NODE_TYPE)
    if (adc) return adcExpanderRailVolts(nodes, adc, fqbn)
  }
  return logicVolts
}

/** A node whose saved part this version does not have: listed, unsupported, and carrying no other part's facts. */
function unknownPartItem(node: StudioNode, kind: HardwareManifestItem['kind'], pinUses: HardwarePinUse[]): HardwareManifestItem {
  return {
    ...buildPeripheralItem(node, kind, `${nodeLabel(node)} uses a part this version does not have`, pinUses),
    supported: false,
    reasons: ['This part is not one this version of Design Studio has, so nothing is built for it.'],
  }
}

/**
 * The plain LED strips a Power Switch or PWM Driver lists, as the plan and the
 * sheet read them; nothing when it lists none. Each strip is one line of
 * `strips`, and the parallel `strip…` lists carry what the plan rebuilds the
 * strips from. A PWM Driver's caption says which channels gate the MOSFETs,
 * which no controller wire shows.
 */
function pwmStripFacts(nodes: readonly StudioNode[], nodeType: string, props: Record<string, unknown>): Record<string, unknown> {
  const strips = pwmStrips(nodeType, props)
  if (strips.length === 0) return {}
  const driver = nodeType === 'PwmDriverOutput'
  // A Power Switch's channels are printed from 1; a PCA9685's from 0.
  const shown = (channel: number) => (driver ? channel : channel + 1)
  const line = (strip: PwmStrip): string => {
    const load = strip.load
    if (!load) return `${strip.setting.lengthM} m of ${strip.setting.partId}, a part this version does not have`
    const first = shown(strip.leads[0].channel)
    const last = shown(strip.leads[strip.leads.length - 1].channel)
    return `${load.lengthM} m of ${load.label} on ${first === last ? `channel ${first}` : `channels ${first}–${last}`}, ${load.volts} V, `
      + `${load.amps.toFixed(1)} A at full brightness (${Math.round(load.watts)} W), ${load.heaviestChannel
        ? `${load.channelAmps.toFixed(1)} A on its ${pwmChannelName(load.heaviestChannel)} lead`
        : `${load.channelAmps.toFixed(1)} A a channel`}`
  }
  // The bench supply each shares (Powered by); empty means its own supply.
  const supplyItem = (strip: PwmStrip) => {
    const supply = stripSupplyFor(nodes, { poweredBy: pwmStripSupplyId(nodeType, props, strip) })
    return supply ? `power-supply:${supply.id}` : ''
  }
  const known = strips.filter((strip) => strip.load)
  const gates = known.flatMap((strip) => strip.leads)
  return {
    strips: strips.map(line),
    stripParts: strips.map((strip) => strip.setting.partId),
    stripLengthsM: strips.map((strip) => strip.setting.lengthM),
    stripSupplies: strips.map(supplyItem),
    ...(driver ? {
      stripFirstChannels: strips.map((strip) => strip.setting.firstChannel),
      // Short enough for one caption line over the board: one strip names its
      // leads, several only how many channels gate MOSFETs.
      ...(gates.length === 0 ? {} : {
        stripLeads: known.length > 1
          ? `${known.length} STRIPS · ${gates.length} FET GATES`
          : gates.length === 1
            ? `FET GATE ${gates[0].lead.toUpperCase()} → CH${gates[0].channel}`
            : `FET GATES ${gates.map(({ lead }) => lead.toUpperCase()).join(' ')} → CH${gates[0].channel}–${gates[gates.length - 1].channel}`,
      }),
    } : {}),
  }
}

function buildUnsupportedItem(node: StudioNode, pinUses: HardwarePinUse[]): HardwareManifestItem {
  return {
    id: `unsupported:${node.id}`,
    kind: 'unsupported',
    title: nodeLabel(node),
    subtitle: `${node.data.nodeType} is not wired into Build Diagram yet`,
    sourceNodeId: node.id,
    sourceNodeType: node.data.nodeType,
    supported: false,
    pins: pinUses,
    facts: {},
    reasons: ['This hardware type is outside the current Build Diagram MVP and will stay diagram-profile unavailable for now.'],
  }
}

export function buildHardwareManifest(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = ''): HardwareManifest {
  const targetFamily = targetFamilyFromFqbn(selectedFqbn)
  const board = boardByFqbn(selectedFqbn)
  const physicalBoard = selectedPhysicalBoardProfile(nodes)
  const logicVolts = boardLogicVolts(physicalBoard, selectedFqbn)
  const pinUses = collectPinUses(nodes, selectedFqbn)
  const pinUsesByNodeId = new Map<string, HardwarePinUse[]>()
  for (const pinUse of pinUses) {
    const list = pinUsesByNodeId.get(pinUse.nodeId) ?? []
    list.push(pinUse)
    pinUsesByNodeId.set(pinUse.nodeId, list)
  }
  const matrixOutputs = nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
  const settings = controllerSettings(nodes)
  const hasBatteryPack = nodes.some((node) => node.data.nodeType === 'BatteryPack')
  // Every LED the Board's one global cap is shared across: the LED outputs and
  // both rails of each Stereo VU Meter.
  const vuRailPixels = nodes
    .filter((node) => node.data.nodeType === 'StereoVuMeter')
    .reduce((sum, node) => {
      const counts = stereoVuRailCounts(node.data.properties as Record<string, unknown>)
      return sum + counts.left + counts.right
    }, 0)
  const converterSource = converterSourceFor(nodes)
  const totalPixels = matrixOutputs.reduce((sum, node) => {
    const props = node.data.properties as Record<string, unknown>
    return sum + outputLedTotal(props)
  }, 0) + vuRailPixels
  const capMaPerLed = settings.powerLimit && totalPixels > 0 ? settings.milliamps / totalPixels : null
  /*
   * What the diagram draws, derived rather than listed.
   *
   * This was a hand-maintained list of node types, and it fell behind twice for
   * the same reason: `collectPinUses` reserved a part's wires while nothing
   * drew the part, so the bench looked wired and the diagram silently omitted
   * it. The amplifier went missing that way, and so did the displays.
   *
   * Every part the workbench owns belongs on a wiring diagram. Board is the one
   * exclusion — it is the thing everything else is wired *to*, drawn as the
   * controller rather than as a peripheral. The DMX transceiver and the MIDI
   * interface are bench parts, so a DMX or MIDI library node never draws
   * anything itself, whatever its source.
   */
  const hardwareNodes = nodes.filter((node) => {
    const nodeType = node.data.nodeType
    if (nodeType === 'Board') return false
    if (!isHardwareNodeType(nodeType)) return false
    return true
  })
  // Which UART each serial part opens: the same answer the firmware and the
  // validator read (pins/uartAssignment.ts).
  const uartAllocation = allocateUarts(nodes, selectedFqbn)
  const uartFact = (device: UartDevice, reader: string, baud: string, direction: 'receive' | 'send' = 'receive') => {
    const port = uartAllocation.ports.get(device)
    if (port) return `UART${port} ${direction} at ${baud}, allocated automatically`
    if (!uartAllocation.uarts) return 'Needs an ESP32-family board for its UART'
    if (uartAllocation.conflicts.some((conflict) => conflict.device === device)) return 'No UART left: every UART on this board is taken'
    return `A UART is allocated once a ${reader} reads it`
  }

  // One level shifter part for the whole board, chosen on the Board node; every LED data route runs
  // through it. A 5 V-logic board has none: its pins already drive 5 V data. Nor does a
  // board whose own 5 V buffers carry every LED output (a QuinLED Dig-Uno, a Sparkle
  // Motion): fitting a 74AHCT125 behind them adds a chip that does nothing. With one output
  // off those pads the board keeps the chip for all of them, which is redundant on the
  // buffered ones but never wrong, and keeps one channel per line on the diagram.
  const shiftedOutputs = physicalBoard?.levelShiftedOutputs ?? []
  const ledPins = (node: StudioNode) => (pinUsesByNodeId.get(node.id) ?? []).map((use) => use.pin)
  const ledNodes = nodes.filter((node) => node.data.nodeType === 'MatrixOutput' || node.data.nodeType === 'StereoVuMeter')
  const boardBuffersEveryOutput = boardNeedsLevelShifter(logicVolts) && ledNodes.length > 0
    && ledNodes.every((node) => !outputNeedsLevelShifter(logicVolts, ledPins(node), shiftedOutputs))
  const levelShifterPartId = boardNeedsLevelShifter(logicVolts) && !boardBuffersEveryOutput
    ? levelShifterPartIdFor(nodes.find((node) => node.data.nodeType === 'Board')?.data.properties as Record<string, unknown> | undefined)
    : null
  /** Every LED output's item, the Stereo VU Meter's rails included, says how its lines reach 5 V logic. */
  const withDataLine = (item: HardwareManifestItem): HardwareManifestItem => {
    if (levelShifterPartId === null) {
      return { ...item, facts: { ...item.facts, dataLine: boardBuffersEveryOutput
        ? '5 V logic from the board’s own level-shifted output, no level shifter'
        : '5 V logic from the controller pin, no level shifter' } }
    }
    const withShifter = { ...item, facts: { ...item.facts, levelShifterPartId } }
    if (levelShifterSpec(levelShifterPartId)) return withShifter
    // The Board names a level shifter this version lacks: the chip is not
    // drawn as nothing, the output is held with the reason.
    return {
      ...withShifter,
      supported: false,
      reasons: [...(item.reasons ?? []), unknownAccessoryReason('levelShifterPartId', levelShifterPartId)],
      facts: { ...withShifter.facts, unknownParts: [...(Array.isArray(item.facts.unknownParts) ? item.facts.unknownParts : []), unknownAccessoryReason('levelShifterPartId', levelShifterPartId)] },
    }
  }
  const items = hardwareNodes.map((node) => {
    const pins = pinUsesByNodeId.get(node.id) ?? []
    if (!BUILD_DIAGRAM_SUPPORTED_NODE_TYPES.has(node.data.nodeType) && node.data.nodeType !== 'MatrixOutput') {
      return buildUnsupportedItem(node, pins)
    }
    switch (node.data.nodeType) {
      case 'MatrixOutput':
        return buildMatrixOutputItems(
          node,
          matrixOutputs.findIndex((entry) => entry.id === node.id) + 1,
          matrixOutputs.length,
          pins,
          capMaPerLed == null
            ? null
            : Math.round(capMaPerLed * outputLedTotal(node.data.properties as Record<string, unknown>)),
        ).map(withDataLine)
      case 'StereoVuMeter':
        return buildStereoVuMeterItems(node, pins, capMaPerLed).map(withDataLine)
      case 'MicInput':
        return buildPeripheralItem(
          node,
          'mic-input',
          `${micModuleFor((node.data.properties as Record<string, unknown>).partId)?.label ?? nodeLabel(node)} microphone input`,
          pins,
        )
      case 'LineInput': {
        // Named by the node's own part and chip, like the amplifier: a node
        // naming another part is that part (or an unresolved one), never the PCM1802.
        const identity = resolvePartIdentity('LineInput', node.data.properties as Record<string, unknown>)
        const block = identity?.entry?.lineInput
        const title = block
          ? `${block.device} ${block.channels === 1 ? 'mono' : 'stereo'} line-level ADC`
          : identity?.option.label ?? nodeLabel(node)
        return {
          ...buildPeripheralItem(node, 'line-input', title, pins),
          supported: ['i2sMclk', 'i2sBclk', 'i2sLrclk', 'i2sDout']
            .every((key) => pins.some((pin) => pin.propertyKey === key)),
          facts: {
            partId: identity?.option.id ?? '',
            input: block?.channels === 1 ? 'mono-line-level' : 'stereo-line-level',
            output: 'i2s',
          },
          reasons: pins.length === 4
            ? undefined
            : ['This line-in ADC has no complete MCLK/BCLK/LRCLK/DOUT pin set configured.'],
        }
      }
      case 'TouchButtonInput': {
        const props = node.data.properties as Record<string, unknown>
        const electrode = touchElectrodeSpec(props.partId)
        if (electrode) {
          const pad = buildPeripheralItem(node, 'touch-button-input', 'Touch pad on a touch-sensing pin', pins)
          return {
            ...pad,
            facts: { ...pad.facts, transport: 'native', device: 'Bare electrode', trigger: `${electrode.thresholdPercent}% change from rest` },
          }
        }
        const spec = touchButtonSpec(props.partId)
        if (!spec) return unknownPartItem(node, 'touch-button-input', pins)
        const item = buildPeripheralItem(node, 'touch-button-input', 'Capacitive touch button', pins)
        return {
          ...item,
          facts: {
            ...item.facts,
            device: spec.device,
            trigger: `active-${spec.activeLevel}`,
            mode: spec.mode,
            supplyVoltage: 3.3,
            responseMs: `${spec.responseMinMs}-${spec.responseMaxMs}`,
          },
        }
      }
      case 'ButtonBank': {
        const peripheral = buildPeripheralItem(node, 'button-input', 'Momentary button input', pins)
        // Every row is a button of its own, so the parts list counts them.
        const buttonCount = normalizeButtonBankEntries(node.data.properties.buttons).length
        const item: HardwareManifestItem = { ...peripheral, facts: { ...peripheral.facts, buttonCount } }
        // A lit button's lamp is always on, one per row: the diagram, the
        // lists and the electrical plan read how it is fed off the part.
        return buttonLamp(item.facts.partId)
          ? { ...item, facts: { ...item.facts, lampCount: buttonCount } }
          : item
      }
      case 'PotInput': {
        const item = buildPeripheralItem(node, 'pot-input', 'Analog potentiometer input', pins)
        return { ...item, facts: { ...item.facts, supplyVoltage: potSupplyVolts(nodes, node, ['pin'], logicVolts, selectedFqbn) } }
      }
      case 'EncoderInput':
        return buildPeripheralItem(node, 'encoder-input', 'Rotary encoder input', pins)
      case 'MotionInput': {
        const partId = String((node.data.properties as Record<string, unknown>).partId ?? 'hc-sr501-pir-sensor')
        const entry = partById(partId)
        return {
          ...buildPeripheralItem(node, 'motion-input', entry?.label ?? 'HC-SR501 PIR motion sensor', pins),
          title: entry?.label ?? nodeLabel(node),
          facts: { partId },
        }
      }
      case 'DigitalSensorInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const entry = partById(partId)
        const spec = digitalSensorSpec(partId)
        const item = buildPeripheralItem(node, 'digital-sensor-input', entry?.label ?? 'Digital sensor', pins)
        return {
          ...item,
          title: entry?.label ?? nodeLabel(node),
          supported: spec !== null,
          facts: {
            ...item.facts,
            partId,
            ...(spec ? {
              activeLevel: spec.activeLevel,
              pullUp: spec.pullUp,
              debounceMs: spec.debounceMs,
              ...(spec.supplyVolts !== undefined ? { supplyVoltage: spec.supplyVolts } : {}),
            } : {}),
          },
          reasons: spec ? undefined : ['This sensor part is not in the catalogue, or its catalogue entry is not a digital sensor.'],
        }
      }
      case 'AnalogSensorInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const entry = partById(partId)
        const spec = analogSensorSpec(partId)
        const item = buildPeripheralItem(node, 'analog-sensor-input', entry?.label ?? 'Analog sensor', pins)
        return {
          ...item,
          title: entry?.label ?? nodeLabel(node),
          supported: spec !== null,
          facts: {
            ...item.facts,
            partId,
            ...(spec ? {
              unit: spec.unit,
              supplyVoltage: spec.supplyVolts,
              adcRange: `${spec.adcRange.minVolts}-${spec.adcRange.maxVolts} V`,
              range: `${spec.outputMin}-${spec.outputMax} ${spec.unit}`,
            } : {}),
          },
          reasons: spec ? undefined : ['This sensor part is not in the catalogue, or its catalogue entry is not an analog sensor.'],
        }
      }
      case 'IRRemoteInput':
        return buildPeripheralItem(node, 'ir-input', 'Demodulating IR receiver', pins)
      // A supply has no pins. The plan reads its rating: the datasheet's for a
      // catalogue part (whose id is in the facts), else the figures typed off
      // its label.
      case POWER_SUPPLY_NODE_TYPE: {
        const rating = powerSupplyRating(node.data.properties as Record<string, unknown>)
        const item = buildPeripheralItem(node, 'power-supply', `${powerSupplyRatingLabel(rating)} supply`, pins)
        return {
          ...item,
          title: powerSupplyName(nodes, node),
          ...otherBoardsOn(node),
          facts: {
            ...item.facts,
            voltage: rating.voltage,
            ratedCurrentMa: Math.round(rating.ratedCurrentA * 1000),
            wattage: rating.wattage,
          },
        }
      }
      // On the power path, not the signal path: no pins. Its ratings are the
      // catalogue's, read by the plan from the part id; its role is the
      // catalogue's too, unless the module offers a choice and `feeds` makes it.
      case 'PowerConverter': {
        const props = node.data.properties as Record<string, unknown>
        const module = powerConverterModuleFor(props.partId)
        // A single PD trigger decides the source voltage; the typed one stands
        // only when nothing upstream does (converterSourceFor).
        const sourceVoltage = converterSource.kind === 'pd-trigger'
          ? converterSource.voltage
          : Number(props.sourceVoltage ?? DEFAULT_SOURCE_VOLTAGE)
        return {
          ...buildPeripheralItem(node, 'power-converter', `${hasBatteryPack ? 'Battery pack' : `${sourceVoltage} V`} to ${module?.spec.outputSetV ?? 5} V ${module?.spec.topology ?? 'converter'}`, pins),
          title: module?.label ?? nodeLabel(node),
          supported: Boolean(module),
          facts: {
            partId: module?.partId ?? String(props.partId ?? ''),
            role: module ? converterRoleFor(module.spec, props.feeds) : 'controller',
            sourceVoltage,
            source: hasBatteryPack ? 'battery pack'
              : converterSource.kind === 'pd-trigger' ? `${sourceVoltage} V from the USB-C PD trigger`
                : `${sourceVoltage} V DC source`,
            terminals: module?.spec.terminals ?? [],
            isolated: module?.spec.isolated ?? false,
          },
          reasons: module ? undefined : ['This converter part is not in the catalogue.'],
        }
      }
      case 'BatteryPack': {
        const props = node.data.properties as Record<string, unknown>
        const facts = packFacts(props.partId, props.series, props.parallel)
        const cell = batteryCellSpec(props.partId)
        return {
          ...buildPeripheralItem(node, 'battery-pack', facts
            ? `${facts.series}S${facts.parallel}P ${facts.chemistry} pack · ${facts.nominalV} V, ${facts.capacityAh} Ah`
            : 'Unknown battery cell', pins),
          title: facts ? `${facts.series}S${facts.parallel}P ${facts.label}` : nodeLabel(node),
          supported: Boolean(facts && cell),
          facts: facts ? { ...facts } : { partId: String(props.partId ?? '') },
          reasons: facts ? undefined : ['This battery cell is not in the catalogue.'],
        }
      }
      case 'BatteryModule': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const entry = partById(partId)
        // As wired: a combined board set to charge only is not the protection.
        const spec = batteryModuleSpecFor(partId, props.use)
        const functions = batteryFunctions(spec)
        return {
          ...buildPeripheralItem(node, 'battery-module', spec
            ? `${spec.series}S ${spec.chemistries.join('/')} · ${functions.join(', ')}`
            : 'Unknown pack electronics', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: Boolean(spec),
          facts: { partId, use: String(props.use ?? ''), series: spec?.series, chemistries: spec?.chemistries ?? [], functions },
          reasons: spec ? undefined : ['This battery module is not in the catalogue.'],
        }
      }
      // An upstream source, not a signal device: no pins, and the plan reads the
      // voltage it requests to check it against the converter it feeds.
      case 'PdTriggerSource': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? PD_TRIGGER_PART_ID)
        const entry = partById(partId)
        const spec = pdTriggerSpec(partId)
        if (!spec) return unknownPartItem(node, 'pd-trigger', pins)
        const voltage = pdTriggerVoltage(props)
        return {
          ...buildPeripheralItem(node, 'pd-trigger', `${voltage ?? '?'} V USB-C PD trigger`, pins),
          title: entry?.label ?? nodeLabel(node),
          supported: voltage !== null,
          facts: {
            partId,
            requestedVoltage: voltage ?? 0,
            maxCurrent: `${spec.maxCurrentA} A`,
            maxPower: `${spec.maxPowerW} W`,
            selection: spec.selection,
          },
          reasons: voltage === null ? [`${String(props.requestedVoltage)} V is not a voltage this trigger can request.`] : undefined,
        }
      }
      case 'EthernetModule': {
        const partId = String((node.data.properties as Record<string, unknown>).partId ?? DEFAULT_ETHERNET_PART_ID)
        const entry = partById(partId)
        const spec = ethernetSpec(partId)
        if (!spec) return unknownPartItem(node, 'ethernet', pins)
        const wired = ETHERNET_PIN_KEYS.every((key) => pins.some((pin) => pin.propertyKey === key))
        const item = buildPeripheralItem(node, 'ethernet', entry?.label ?? 'Wired Ethernet module', pins)
        return {
          ...item,
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            ...item.facts,
            controller: spec.controller,
            link: spec.link,
            supplyVoltage: 3.3,
            cable: 'RJ45 to the lighting network; carries the board\'s network in place of Wi-Fi',
          },
          reasons: wired ? undefined : ['This Ethernet module does not have its complete SPI and control pin set configured.'],
        }
      }
      case 'PresenceInput': {
        const entry = partById(String((node.data.properties as Record<string, unknown>).partId ?? DEFAULT_PRESENCE_PART_ID))
        const spec = presenceSensorSpec((node.data.properties as Record<string, unknown>).partId)
        if (!spec) return unknownPartItem(node, 'presence-input', pins)
        const wired = pins.some((pin) => pin.propertyKey === 'rxPin')
        const item = buildPeripheralItem(node, 'presence-input', entry?.label ?? 'Radar presence sensor', pins)
        return {
          ...item,
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            ...item.facts,
            uart: `UART${PRESENCE_UART_PORT} receive at ${spec.baud} baud; sensor RX and OUT unwired`,
            range: `${spec.maxRangeMeters} m in ${spec.gateMeters} m gates`,
          },
          reasons: wired ? undefined : ['This presence sensor does not have its RX pin configured.'],
        }
      }
      case 'LightInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DEFAULT_LIGHT_SENSOR_PART_ID)
        const entry = partById(partId)
        const transport = lightSensorTransport(partId)
        const address = lightSensorAddress(props)
        const keys = lightSensorPinKeys(props)
        const wired = keys.every((key) => pins.some((pin) => pin.propertyKey === key))
        const item = buildPeripheralItem(node, 'light-input', entry?.label ?? 'Ambient light sensor', pins)
        return {
          ...item,
          title: entry?.label ?? nodeLabel(node),
          supported: wired && (transport !== 'i2c' || address !== null),
          facts: {
            ...item.facts,
            partId,
            transport,
            calibrated: transport === 'i2c',
            ...(transport === 'i2c' ? {
              i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatLightSensorAddress(address),
              range: `0-${entry?.lightSensor?.maxLux ?? 65_535} lux`,
            } : {}),
          },
          reasons: !wired
            ? [`This ${transport === 'i2c' ? `${luxChipName(entry?.lightSensor?.device)} does not have complete SDA/SCL pins` : 'LDR does not have an analog pin'} configured.`]
            : transport === 'i2c' && address === null
              ? [`${String(props.i2cAddress)} is not an address this ${luxChipName(entry?.lightSensor?.device)} can select.`]
              : undefined,
        }
      }
      case 'RelayOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? 'relay-module-1ch-5v')
        const entry = partById(partId)
        const relay = entry?.relay
        const keys = relayPinKeys(partId)
        // A channel on a GPIO expander is wired, though it claims no controller pin.
        const complete = keys.every((key) => isPartPinRef(props[key]) || pins.some((pin) => pin.propertyKey === key))
        return {
          ...buildPeripheralItem(node, 'relay-output', entry?.label ?? '5 V relay module', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: complete,
          facts: {
            partId,
            channels: relay?.channels ?? keys.length,
            trigger: relay?.trigger ?? 'active-low',
            contacts: relay?.contacts ?? 'SPDT (NO/COM/NC)',
            contactRating: relay?.contactRating ?? '',
            load: relayLoadLabel(relay?.loadKind),
            leakage: relay?.leakage ?? '',
            isolation: relay?.isolation ?? '',
            ...(relay?.zeroCross !== undefined ? { zeroCross: relay.zeroCross } : {}),
            ...(relay?.minimumLoad ? { minimumLoad: relay.minimumLoad } : {}),
            // The printed control ground: GND on a module, A2- on a panel SSR's control input.
            groundTerminal: relayGroundTerminal(entry?.pinLabelsLeftToRight ?? [], relay?.channelInputLabels ?? []),
          },
          reasons: complete ? undefined : ['This relay module does not have every active channel input pin configured.'],
        }
      }
      // No pins: a relay or Power Switch channel switches its coil, and the
      // supplies it feeds name it. Its banks and coil drive are added below
      // from the AC plan.
      case CONTACTOR_NODE_TYPE: {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DEFAULT_CONTACTOR_PART_ID)
        const entry = partById(partId)
        const coil = entry?.contactor
        const ratings = entry?.mainsSwitch
        if (!entry || !coil || !ratings) return unknownPartItem(node, 'contactor', pins)
        return {
          ...buildPeripheralItem(node, 'contactor', entry.label, pins),
          title: nodeLabel(node),
          facts: {
            partId,
            contacts: coil.contacts,
            coil: `${coil.coilTerminals.join('-')}: ${coil.coilVoltageV} V ${coil.coilKind === 'ac-dc' ? 'AC/DC' : coil.coilKind.toUpperCase()}, ${coil.coilCurrentMa} mA, ${coil.coilOperateMinV}-${coil.coilOperateMaxV} V`,
            rating: `${ratings.continuousA} A to ${ratings.continuousAmbientC} °C, ${ratings.surgePeakA} A peak making current, ${ratings.maxLoadVac} VAC`,
            turnOn: ratings.turnOn === 'zero-cross' ? 'Zero cross' : 'Contacts close anywhere in the mains cycle',
          },
        }
      }
      case 'DarlingtonDriverOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DARLINGTON_PART_ID)
        const entry = partById(partId)
        const spec = darlingtonSpec(partId)
        if (!spec) return unknownPartItem(node, 'darlington-driver-output', pins)
        const wired = darlingtonPinKeys().every((key) => pins.some((pin) => pin.propertyKey === key))
        return {
          ...buildPeripheralItem(node, 'darlington-driver-output', entry?.label ?? 'Darlington driver', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            channels: String(spec.channels),
            inputActiveLevel: spec.inputActiveLevel,
            outputType: spec.outputType,
            maxOutputVoltage: `${spec.maxOutputVoltageV} V`,
            maxChannelCurrent: `${spec.maxChannelCurrentMa} mA`,
            loadSupply: 'separate; COM to the load supply for coils and motors',
          },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} does not have eight free pins for the driver's inputs.`],
        }
      }
      case 'PwmDriverOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? PCA9685_PART_ID)
        const entry = partById(partId)
        const spec = pwmDriverSpec(partId)
        if (!spec) return unknownPartItem(node, 'pwm-driver-output', pins)
        const address = pwmDriverAddress(props)
        const wired = hasI2cPair(pins, node)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this PWM driver.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this PCA9685 can be set to.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'pwm-driver-output', entry?.label ?? 'PWM driver', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatPwmDriverAddress(address),
            channels: String(spec.channels),
            pwmHz: `${pwmDriverHz(props)} Hz`,
            outputSupply: 'V+ on the module, separate from the controller',
            ...pwmStripFacts(nodes, 'PwmDriverOutput', { ...props, partId }),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'BuzzerOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? BUZZER_PART_ID)
        const entry = partById(partId)
        const spec = buzzerSpec(partId)
        if (!spec) return unknownPartItem(node, 'buzzer-output', pins)
        const wired = pins.some((pin) => pin.propertyKey === 'sigPin')
        return {
          ...buildPeripheralItem(node, 'buzzer-output', entry?.label ?? 'Buzzer', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            type: spec.type,
            // A passive part has no sounding level: it sounds while its pin carries a tone.
            ...(spec.type === 'active' ? { activeLevel: spec.activeLevel } : {}),
            // An active part's pitch is its own; a passive part plays what the graph asks.
            pitch: spec.type === 'active'
              ? (spec.resonanceKHz === null ? 'fixed by the part' : `${spec.resonanceKHz} kHz`)
              : edges.some((edge) => edge.target === node.id && edge.targetHandle === 'pitch')
                ? `from the graph, ${BUZZER_PITCH_MIN_HZ}-${BUZZER_PITCH_MAX_HZ} Hz`
                : `${buzzerPitchHz(props.pitchHz)} Hz`,
            maxCurrent: `${spec.maxCurrentMa} mA`,
          },
          reasons: wired ? undefined : ['This buzzer does not have its signal pin configured.'],
        }
      }
      case 'CoolingFanOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? COOLING_FAN_PART_ID)
        const entry = partById(partId)
        const spec = coolingFanSpec(partId)
        if (!spec) return unknownPartItem(node, 'cooling-fan-output', pins)
        const wired = pins.some((pin) => pin.propertyKey === 'pwmPin')
          && pins.some((pin) => pin.propertyKey === 'tachPin')
        const boardSupported = !selectedFqbn || selectedFqbn.startsWith('esp32:')
        const reasons = [
          ...(wired ? [] : ['This fan needs both PWM and RPM pins configured.']),
          ...(boardSupported ? [] : ['The 25 kHz fan driver currently requires an ESP32-family board.']),
        ]
        return {
          ...buildPeripheralItem(node, 'cooling-fan-output', entry?.label ?? 'Cooling fan', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && boardSupported,
          facts: {
            partId,
            supply: `${spec.supplyVoltageV} V`,
            maxCurrent: `${Math.round(spec.maxCurrentA * 1000)} mA`,
            pwm: `${spec.pwmHz / 1000} kHz active-high`,
            maxRpm: `${spec.maxRpm} rpm`,
            tachometer: `${spec.tachPulsesPerRevolution} pulses/revolution; ${spec.tachOutput}`,
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'DFPlayerOutput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = partIdOrDefault(props.partId, DFPLAYER_PART_ID)
        const entry = partById(partId)
        const spec = uartPlayerSpec(partId)
        if (!spec) return unknownPartItem(node, 'amplifier', pins)
        const wired = ['uartRxPin', 'uartTxPin', 'busyPin']
          .every((key) => pins.some((pin) => pin.propertyKey === key))
        const boardSupported = !selectedFqbn || selectedFqbn.startsWith('esp32:')
        const uartPort = selectedFqbn ? dfPlayerUartPort(selectedFqbn) : null
        const reasons = [
          ...(wired ? [] : ['This player needs controller RX, controller TX, and BUSY pins configured.']),
          ...(boardSupported ? [] : ['The DFPlayer UART firmware currently requires an ESP32-family board.']),
        ]
        return {
          ...buildPeripheralItem(node, 'amplifier', entry?.label ?? 'DFPlayer Mini', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && boardSupported,
          facts: {
            partId,
            stage: 'player',
            output: dfPlayerAudioOutput(props.audioOutput) === 'Line Out' ? 'line' : 'speaker',
            supply: uartPlayerSupplyLabel(spec),
            maxCurrent: uartPlayerMaxCurrentLabel(spec),
            storage: 'on-module microSD, FAT16/FAT32, up to 32 GB',
            uart: uartPort === null
              ? `UART2 on classic ESP32 and S3, UART1 on S2/C3/C6/H2; ${spec.baud} baud, 8N1`
              : `UART${uartPort} at ${spec.baud} baud, 8N1`,
            volume: '30 steps',
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'PowerSwitchOutput': {
        // The GPIO side is ordinary wiring; the load side is not, so its
        // limits travel as facts from the catalogued module rather than as
        // pins. The part is described by what it switches, not only what it
        // is wired to.
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DEFAULT_POWER_SWITCH_PART_ID)
        const entry = partById(partId)
        const spec = entry?.mosfet
        const channels = powerSwitchChannels(partId)
        const protection = protectedSwitchSpec(partId)
        const protectedKeys = protection ? PROTECTED_SWITCH_INPUT_PIN_KEYS : []
        // The rheostat's bus may be a multiplexer channel, which claims no controller pin.
        const wired = channels.every((channel) => pins.some((pin) => pin.propertyKey === channel.pinKey))
          && protectedKeys.every((key) => pins.some((pin) => pin.propertyKey === key))
          && (!protection || hasI2cPair(pins, node))
        // A dimmed channel's pin carries PWM, which a wiring review needs to
        // know: the load sees the frequency, not only the on/off state.
        const pwmHz = powerSwitchPwmHz(partId)
        const wiredPort = (port: string) => edges.some((edge) => edge.target === node.id && edge.targetHandle === port)
        const nodeProps = { ...props, partId }
        const drives = channels.map((channel) => {
          const drive = pwmHz !== null && powerSwitchChannelDims(nodeProps, channel, wiredPort) ? `PWM ${pwmHz} Hz` : 'on/off'
          const name = powerSwitchChannelInStrip(nodeProps, channel)
            ? `${channel.label} (${POWER_SWITCH_RGB_COMPONENTS[channel.index].toUpperCase()})`
            : channel.label
          return name === null ? drive : `${name} ${drive}`
        })
        // An RGB strip's common positive goes to the load supply, and its
        // colour leads to the first three channels' switched outputs, which
        // the sheet names on the part since no controller wire shows them.
        const rgb = powerSwitchRgb(nodeProps)
        const stripLeads = rgb
          ? powerSwitchRgbLeads(partId).map((terminal, index) => `${POWER_SWITCH_RGB_COMPONENTS[index].toUpperCase()} → ${terminal}`).join(' · ')
          : undefined
        return {
          ...buildPeripheralItem(node, 'power-switch-output', entry?.label ?? 'DC MOSFET switch', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            channels: channels.length,
            drive: drives.join(', '),
            trigger: spec?.trigger ?? 'active-high',
            // Not isolated means the controller's ground is the load
            // supply's negative, which is wiring, not a detail.
            isolation: spec === undefined ? '' : spec.optoIsolated ? 'opto-isolated' : 'none: shares ground with the load supply',
            loadSupply: spec?.loadSupply ?? '',
            continuousCurrent: spec?.continuousCurrent ?? '',
            flybackDiode: spec?.flybackDiode ?? false,
            loadTerminals: (spec?.loadTerminals ?? []).join(' / '),
            ...(stripLeads === undefined ? {} : {
              load: `RGB strip on channels ${channels.slice(0, POWER_SWITCH_RGB_COMPONENTS.length).map((channel) => channel.label).join(', ')}`,
              stripLeads,
              stripCommon: 'strip + (common anode) to the load supply +; a common-cathode strip cannot be switched low-side',
            }),
            ...(protection ? protectedSwitchFacts(props, protection) : {}),
            ...pwmStripFacts(nodes, 'PowerSwitchOutput', nodeProps),
          },
          reasons: wired
            ? undefined
            : [protection
              ? 'This protected switch does not have its EN, FLT, PGD and I2C pins all configured.'
              : channels.length === 1
                ? 'This power switch does not have its PWM input pin configured.'
                : 'This power switch does not have every channel input pin configured.'],
        }
      }
      case 'PowerMonitorInput': {
        // What it measures travels as facts: the address the straps select,
        // and the limits a wiring review has to hold the load to.
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DEFAULT_POWER_MONITOR_PART_ID)
        const entry = partById(partId)
        const spec = powerMonitorSpec(partId)
        if (!spec) return unknownPartItem(node, 'power-monitor-input', pins)
        const address = powerMonitorAddress(props)
        const wired = hasI2cPair(pins, node)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this monitor.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this board's jumpers can select.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'power-monitor-input', entry?.label ?? 'I²C power monitor', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatI2cAddress(address),
            busVoltageMax: `${spec.busVoltageMaxV} V`,
            currentMax: `${spec.currentMaxA} A`,
            shuntOhms: spec.shuntOhms,
            senseSide: spec.senseSide,
            senseTerminals: spec.device === 'INA219B' ? 'Vin+ from supply / Vin- to load' : 'IN+ from supply / IN- to load',
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'EnvironmentInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? BME280_PART_ID)
        const entry = partById(partId)
        const spec = environmentSensorSpec(partId)
        if (!spec) return unknownPartItem(node, 'environment-input', pins)
        // A sensor on a data pin of its own has one wire and no address.
        const onPin = environmentTransport(partId) === 'gpio'
        const address = onPin ? 0 : environmentAddress(props)
        const wired = onPin ? pins.some((pin) => pin.propertyKey === 'pin') : hasI2cPair(pins, node)
        const reasons = [
          ...(wired ? [] : [onPin
            ? 'This sensor has no DATA pin assigned.'
            : `${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this sensor.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${spec.device} can select.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'environment-input', entry?.label ?? 'Environment sensor', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            ...(onPin ? {} : { i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatEnvironmentAddress(address) }),
            temperatureRange: `${spec.temperatureMinC} to ${spec.temperatureMaxC} °C`,
            // Only what the chip measures: a BMP280 has no humidity, an AHT20 no pressure.
            ...(environmentMeasures(spec).humidity ? { humidityRange: `${spec.humidityMinPercent} to ${spec.humidityMaxPercent} % RH` } : {}),
            ...(environmentMeasures(spec).pressure ? { pressureRange: `${spec.pressureMinHpa} to ${spec.pressureMaxHpa} hPa` } : {}),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'TemperatureInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? DS18B20_PART_ID)
        const entry = partById(partId)
        const spec = temperatureSensorSpec(partId)
        if (!spec) return unknownPartItem(node, 'temperature-input', pins)
        const wired = pins.some((pin) => pin.propertyKey === 'pin')
        return {
          ...buildPeripheralItem(node, 'temperature-input', entry?.label ?? 'Temperature probe', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            temperatureRange: `${spec.temperatureMinC} to ${spec.temperatureMaxC} °C`,
            pullUp: formatPullUp(spec.pullUpOhms),
          },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} has no free pin for the probe's DATA wire.`],
        }
      }
      case 'MotionVectorInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? MPU6050_PART_ID)
        const entry = partById(partId)
        const spec = motionVectorSpec(partId)
        if (!spec) return unknownPartItem(node, 'motion-vector-input', pins)
        const address = motionVectorAddress(props)
        const wired = hasI2cPair(pins, node)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this sensor.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${spec.device} can select.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'motion-vector-input', entry?.label ?? 'Motion sensor', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatMotionVectorAddress(address),
            accelRange: `±${spec.accelRangeG} g`,
            ...(spec.gyroRangeDps === undefined ? {} : { gyroRange: `±${spec.gyroRangeDps} °/s` }),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'TouchPadInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? MPR121_PART_ID)
        const entry = partById(partId)
        const address = touchPadAddress(props)
        const wired = hasI2cPair(pins, node)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this touch controller.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${touchPadSpec(partId)?.device ?? 'touch controller'} can select.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'touch-pad-input', entry?.label ?? 'Touch pad', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatTouchPadAddress(address),
            electrodes: String(touchPadElectrodeCount(partId)),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'KeypadInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? KEYPAD_PART_ID)
        const entry = partById(partId)
        const rows = keypadRowCount(partId)
        const columns = keypadColumnCount(partId)
        // A line on a GPIO expander is wired, though it claims no controller pin.
        const wired = [...keypadRowKeys(partId), ...keypadColKeys(partId)].every((key) => isPartPinRef(props[key]) || pins.some((pin) => pin.propertyKey === key))
        return {
          ...buildPeripheralItem(node, 'keypad-input', entry?.label ?? nodeLabel(node), pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: { partId, keys: `${keypadKeyCount(partId)} (${rows} x ${columns})`, supply: 'none (passive matrix)' },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} does not have ${NUMBER_WORDS[rows + columns] ?? rows + columns} free pins for the keypad's rows and columns.`],
        }
      }
      case 'JoystickInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? KY023_PART_ID)
        const entry = partById(partId)
        // A line on a GPIO expander or an external ADC is wired, though it claims no controller pin.
        const wired = ['xPin', 'yPin', 'swPin'].every((key) => isPartPinRef(props[key]) || pins.some((pin) => pin.propertyKey === key))
        return {
          ...buildPeripheralItem(node, 'joystick-input', entry?.label ?? 'Joystick', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: { partId, supplyVoltage: potSupplyVolts(nodes, node, ['xPin', 'yPin'], logicVolts, selectedFqbn), axes: '2 analog + switch' },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} does not have three free pins for VRx, VRy and SW.`],
        }
      }
      case 'DistanceInput': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? HCSR04_PART_ID)
        const entry = partById(partId)
        const spec = distanceSensorSpec(partId)
        if (!spec) return unknownPartItem(node, 'distance-input', pins)
        const transport = distanceSensorTransport(partId)
        if (transport === 'i2c') {
          const address = distanceSensorAddress(props)
          const i2cWired = hasI2cPair(pins, node)
          return {
            ...buildPeripheralItem(node, 'distance-input', entry?.label ?? `${spec.device} distance sensor`, pins),
            title: entry?.label ?? nodeLabel(node),
            supported: i2cWired && address !== null,
            facts: {
              partId,
              transport,
              distanceRange: `${spec.minMm / 10} to ${spec.maxMm / 10} cm`,
              i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatDistanceSensorAddress(address),
            },
            reasons: !i2cWired
              ? [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this distance sensor.`]
              : address === null ? [`${String(props.i2cAddress)} is not an address this ${spec.device} answers on.`] : undefined,
          }
        }
        const wired = pins.some((pin) => pin.propertyKey === 'trigPin')
          && pins.some((pin) => pin.propertyKey === 'echoPin')
        return {
          ...buildPeripheralItem(node, 'distance-input', entry?.label ?? 'Distance sensor', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            transport,
            distanceRange: `${spec.minMm / 10} to ${spec.maxMm / 10} cm`,
            echoLevel: `${spec.echoVolts ?? 5} V`,
          },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} does not have two free pins for Trig and Echo.`],
        }
      }
      case DMX_TRANSCEIVER_NODE_TYPE: {
        // Three GPIOs to the transceiver; the bus side (B, A, GND) goes to the
        // XLR cable, not to the controller, so it travels as facts.
        const partId = partIdOrDefault((node.data.properties as Record<string, unknown>).partId, DMX_TRANSCEIVER_PART_ID)
        const entry = partById(partId)
        const spec = rs485Spec(partId)
        if (!spec) return unknownPartItem(node, 'dmx-input', pins)
        const sent = dmxSentFixtures(nodes)
        const sendsDmx = sent.length > 0
        const missing = (['dmxTxPin', 'dmxRxPin', 'dmxEnablePin'] as const)
          .filter((key) => !pins.some((pin) => pin.propertyKey === key))
        return {
          ...buildPeripheralItem(node, 'dmx-input', entry?.label ?? 'RS-485 transceiver', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: missing.length === 0,
          facts: {
            partId,
            uart: uartFact('dmx', 'DMX node set to DMX512', '250 kbaud', sendsDmx ? 'send' : 'receive'),
            supply: `${spec.supplyVolts} V`,
            rxLevel: rs485RxLevelFact(spec, receiveDividerFitted(logicVolts)),
            enable: sendsDmx
              ? 'RE and DE bridged, on one GPIO, held high: the board sends to the DMX Fixture nodes'
              : 'RE and DE bridged, on one GPIO',
            dmxCable: 'XLR pin 1 to GND, pin 2 (Data-) to B, pin 3 (Data+) to A',
            termination: rs485TerminationFact(spec),
            // Each fixture on the line and the channels it takes, to set on the fixture itself.
            ...(sendsDmx ? { fixtures: sent.map((fixture) => `${nodeLabel(fixture)}: ${dmxFixtureChannelsLabel(fixture)}`).join('; ') } : {}),
          },
          reasons: missing.length === 0
            ? undefined
            : [`${physicalBoard?.label ?? 'The selected board'} does not have the DMX512 TX, RX and enable pins configured.`],
        }
      }
      case MIDI_INTERFACE_NODE_TYPE: {
        // One GPIO: the wing's MIDI_RX pad carries the optocoupler output to
        // the board's RX. The DIN cable plugs into the wing, and the MIDI nodes
        // only listen, so MIDI_TX stays unwired.
        const partId = partIdOrDefault((node.data.properties as Record<string, unknown>).partId, MIDI_DIN_PART_ID)
        const entry = partById(partId)
        const spec = midiDinSpec(partId)
        if (!spec) return unknownPartItem(node, 'midi-input', pins)
        const wired = pins.some((pin) => pin.propertyKey === 'midiRxPin')
        return {
          ...buildPeripheralItem(node, 'midi-input', entry?.label ?? 'MIDI DIN interface', pins),
          title: entry?.label ?? nodeLabel(node),
          supported: wired,
          facts: {
            partId,
            uart: `${uartFact('midi', 'MIDI node set to DIN', `${MIDI_BAUD} baud`)}; MIDI_TX unwired`,
            midiCable: midiCableFact(spec),
          },
          reasons: wired ? undefined : [`${physicalBoard?.label ?? 'The selected board'} does not have a MIDI RX pin configured.`],
        }
      }
      case 'RtcModule': {
        const partId = partIdOrDefault((node.data.properties as Record<string, unknown>).partId, DEFAULT_RTC_MODULE_PART_ID)
        const spec = rtcSpec(partId)
        if (!spec) return unknownPartItem(node, 'rtc-input', pins)
        return {
          ...buildPeripheralItem(node, 'rtc-input', rtcSubtitle(spec), pins),
          supported: hasI2cPair(pins, node),
          facts: { partId },
          reasons: pins.length === 2
            ? undefined
            : [`${physicalBoard?.label ?? 'The selected board'} does not have complete RTC SDA/SCL properties.`],
        }
      }
      case I2C_MULTIPLEXER_NODE_TYPE: {
        // Two bus lines to the controller. The parts on its channels are listed as facts.
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const chip = i2cMultiplexerChip(props)
        if (!chip) return unknownPartItem(node, 'i2c-multiplexer', pins)
        const address = i2cMultiplexerAddress(props)
        const wired = hasI2cPair(pins, node)
        const behind = muxChannelUses(nodes).filter((use) => use.muxId === node.id)
        const channels = [...new Set(behind.map((use) => use.channel))].sort((left, right) => left - right)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this multiplexer.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${chip.device} can be set to.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'i2c-multiplexer', partById(partId)?.label ?? 'I2C multiplexer', pins),
          title: partById(partId)?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            device: chip.device,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatI2cMultiplexerAddress(address),
            channels: `${channels.length} of ${chip.channels} in use`,
            ...Object.fromEntries(channels.map((channel) => [`channel${channel}`, behind
              .filter((use) => use.channel === channel)
              .map((use) => { const user = nodes.find((entry) => entry.id === use.nodeId); return user ? nodeLabel(user) : use.nodeId })
              .join(', ')])),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case ADC_EXPANDER_NODE_TYPE: {
        // Two bus lines to the controller. The parts on its inputs are listed as facts.
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const chip = adcExpanderChip(props)
        if (!chip) return unknownPartItem(node, 'adc-expander', pins)
        const address = adcExpanderAddress(props)
        const wired = hasI2cPair(pins, node)
        const taken = adcChannelUses(nodes).filter((use) => use.adcId === node.id)
        const railVolts = adcExpanderRailVolts(nodes, node, selectedFqbn)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this ADC.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${chip.device} can be set to.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'adc-expander', partById(partId)?.label ?? 'External ADC', pins),
          title: partById(partId)?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            device: chip.device,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatAdcExpanderAddress(address),
            channels: `${taken.length} of ${chip.channels} in use`,
            supplyVoltage: railVolts,
            supply: `${railVolts} V, with every part on its inputs`,
            ...Object.fromEntries(taken.map((use) => {
              const user = nodes.find((entry) => entry.id === use.nodeId)
              return [`channel${use.channel}`, `${chip.channelLabels[use.channel] ?? use.channel}: ${user ? nodeLabel(user) : use.nodeId} ${use.label}`]
            })),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case GPIO_EXPANDER_NODE_TYPE: {
        // Two bus lines to the controller. The parts on its pins are listed as facts.
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? '')
        const chip = gpioExpanderChip(props)
        if (!chip) return unknownPartItem(node, 'gpio-expander', pins)
        const address = gpioExpanderAddress(props)
        const wired = hasI2cPair(pins, node)
        const taken = expanderPinUses(nodes).filter((use) => use.expanderId === node.id)
        const reasons = [
          ...(wired ? [] : [`${physicalBoard?.label ?? 'The selected board'} does not have complete SDA/SCL properties for this expander.`]),
          ...(address === null ? [`${String(props.i2cAddress)} is not an address this ${chip.device} can be set to.`] : []),
        ]
        return {
          ...buildPeripheralItem(node, 'gpio-expander', partById(partId)?.label ?? 'GPIO expander', pins),
          title: partById(partId)?.label ?? nodeLabel(node),
          supported: wired && address !== null,
          facts: {
            partId,
            device: chip.device,
            i2cAddress: address === null ? String(props.i2cAddress ?? '') : formatGpioExpanderAddress(address),
            pins: `${taken.length} of ${chip.pins} in use`,
            pullUps: chip.pullUp === 'switchable' ? 'set by the sketch for each input' : 'always on: every pin rests high',
            ...(chip.drivesHigh ? {} : { outputs: 'sink only: wire a load between the supply and the pin' }),
            ...Object.fromEntries(taken.map((use) => {
              const user = nodes.find((entry) => entry.id === use.nodeId)
              return [`pin${use.pin}`, `${chip.pinLabels[use.pin] ?? use.pin}: ${user ? nodeLabel(user) : use.nodeId} ${use.label}`]
            })),
          },
          reasons: reasons.length > 0 ? reasons : undefined,
        }
      }
      case 'SegmentDisplay': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? 'tm1637-4digit-display')
        const controller = segmentControllerFor(partById(partId)?.display?.controller)
        return {
          ...buildPeripheralItem(node, 'segment-display',
            `${partById(partId)?.label ?? controller.id} 7-segment display`, pins),
          supported: controller.pins.every((key) => pins.some((pin) => pin.propertyKey === key)),
          facts: {
            partId, controller: controller.id, digits: controller.digits,
            ...(segmentControllerIsI2c(controller) ? { i2cAddress: String(props.i2cAddress ?? '') } : {}),
          },
          reasons: controller.pins.every((key) => pins.some((pin) => pin.propertyKey === key))
            ? undefined
            : [`This ${controller.id} has no complete ${controller.pins.join('/')} pin set configured.`],
        }
      }
      case 'InfoDisplay': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? 'sh1106-oled-128x64')
        const entry = partById(partId)
        const transport = oledTransportForProps(props)
        const keys = OLED_TRANSPORT_PINS[transport]
        // An I2C panel may be on a multiplexer channel, which claims no controller pin.
        const complete = transport === 'i2c' ? hasI2cPair(pins, node) : keys.every((key) => pins.some((pin) => pin.propertyKey === key))
        const labels = transport === 'i2c' ? 'SDA/SCL' : 'CS/DC/RESET/CLK/MOSI'
        return {
          ...buildPeripheralItem(node, 'info-display',
            `${entry?.label ?? 'Monochrome OLED'} display`, pins),
          supported: complete,
          facts: {
            partId,
            controller: entry?.display?.controller ?? 'SH1106',
            resolution: entry?.display?.resolutionPx?.join('x') ?? '128x64',
            transport,
            // Only meaningful on I2C, and omitted rather than reported as a
            // default the SPI module does not answer to.
            ...(transport === 'i2c'
              ? { i2cAddress: oledAddressLabel(asOledAddress(props.i2cAddress)) }
              : {}),
          },
          reasons: complete
            ? undefined
            : [`This OLED has no complete ${labels} pin set configured.`],
        }
      }
      // The Touch node names no peripheral item of its own: it is the
      // digitiser of a panel this diagram already draws, one module with two
      // chips rather than two parts on the bench.
      case 'TouchInput':
        return []
      case 'TransportDisplay': {
        const props = node.data.properties as Record<string, unknown>
        const partId = String(props.partId ?? 'st7789-tft-240x240')
        const entry = partById(partId)
        // A tied reset or an always-on backlight is configured, not missing:
        // it contributes no pin use, so asking for one would report a
        // correctly-wired integrated panel as incomplete.
        const keys = transportDisplayPinKeysForProps(props)
          .filter((key) => !pinPropertyIsUnwired('TransportDisplay', key, props[key]))
        const complete = keys.every((key) => pins.some((pin) => pin.propertyKey === key))
        const bus = tftTransportForProps(props) === 'parallel' ? 'parallel' : 'SPI'
        return {
          ...buildPeripheralItem(node, 'transport-display', `${entry?.label ?? 'Colour TFT'} display`, pins),
          supported: complete,
          facts: {
            partId,
            controller: entry?.display?.controller ?? 'ST7789',
            resolution: entry?.display?.resolutionPx?.join('x') ?? '240x240',
            transport: entry?.display?.interface ?? 'SPI',
            touchController: entry?.display?.touchController ?? null,
          },
          reasons: complete
            ? undefined
            : [`This colour display does not have its complete ${bus} pin set configured.`],
        }
      }
      case 'SDCard': {
        const partId = partIdOrDefault((node.data.properties as Record<string, unknown>).partId, DEFAULT_SD_CARD_PART_ID)
        const spec = sdCardSpec(partId)
        const spiPins = pins.filter((pin) => ['sdCsPin', 'sdSckPin', 'sdMosiPin', 'sdMisoPin'].includes(pin.propertyKey))
        if (!spec) return unknownPartItem(node, 'sd-card', spiPins)
        return {
          ...buildPeripheralItem(node, 'sd-card', sdCardSubtitle(spec), spiPins),
          supported: ['sdCsPin', 'sdSckPin', 'sdMosiPin', 'sdMisoPin']
            .every((key) => spiPins.some((pin) => pin.propertyKey === key)),
          facts: { partId, supplyVoltage: spec.supplyVolts },
          reasons: spiPins.length === 4
            ? undefined
            : ['The selected board does not have a reviewed default SPI bus for the SD card.'],
        }
      }
      case 'Amplifier': {
        const identity = resolvePartIdentity('Amplifier', node.data.properties as Record<string, unknown>)
        const partId = identity?.option.id ?? ''
        // Named by the module, not by the role: "Amplifier" on a bench holding
        // a PCM5102A would be wrong twice over — it is a DAC, and it is line
        // level. The part's own summary already says which.
        return {
          ...buildPeripheralItem(node, 'amplifier', identity?.option.summary ?? 'Audio output module', pins),
          title: identity?.entry?.label ?? identity?.option.label ?? nodeLabel(node),
          supported: ['i2sBclk', 'i2sLrc', 'i2sDout'].every((key) => pins.some((pin) => pin.propertyKey === key)),
          facts: { partId, stage: 'i2s', output: identity?.entry?.i2sAudio?.output ?? 'speaker' },
          reasons: pins.length === 3
            ? undefined
            : ['This audio module has no complete set of I2S pins configured.'],
        }
      }
      case 'PowerAmplifier': {
        const identity = resolvePartIdentity('PowerAmplifier', node.data.properties as Record<string, unknown>)
        const partId = identity?.option.id ?? ''
        const feed = powerAmplifierFeed(nodes) ?? 'internalDac'
        const source = powerAmplifierSource(nodes)
        const sourceIdentity = source
          ? resolvePartIdentity(source.data.nodeType, source.data.properties as Record<string, unknown>)
          : null
        // The full title matches the DAC's own row on the sheet and in the
        // connection table; the short module name fits a caption.
        const sourceTitle = source
          ? sourceIdentity?.entry?.label ?? sourceIdentity?.option.label ?? nodeLabel(source)
          : null
        const reasons = feed === 'speakerAmp'
          ? [`${sourceTitle ?? 'The I2S amplifier'} drives a speaker, not a line input — use a PCM5102A or UDA1334A to feed this amplifier.`]
          : feed === 'internalDac' && pins.length !== 2
            ? ['Nothing feeds this amplifier line level.']
            : undefined
        return {
          ...buildPeripheralItem(node, 'amplifier', identity?.option.summary ?? 'Analog power amplifier', pins),
          title: identity?.entry?.label ?? identity?.option.label ?? nodeLabel(node),
          // Fed by a DAC it has no GPIO, and that is complete rather than
          // missing: its line in comes off the DAC's line out.
          supported: reasons === undefined,
          facts: {
            partId,
            stage: 'power',
            feed,
            ...(source ? { fedByNodeId: source.id } : {}),
            ...(sourceTitle ? { fedBy: sourceTitle, fedByModule: sourceIdentity?.option.label ?? sourceTitle } : {}),
          },
          reasons,
        }
      }
      default:
        return buildUnsupportedItem(node, pins)
    }
  }).flat()
  // A part driving a 5 V line into a 3.3 V board's pin gets the receive divider
  // (src/build/pins/receiveDivider.ts); the diagram and inspector read this fact.
  if (receiveDividerFitted(logicVolts)) {
    for (const item of items) {
      if (item.supported && receiveDividerSource(item.kind, item.facts.partId, item.facts.transport)) item.facts.receiveDivider = '1 kΩ / 2 kΩ'
    }
  }
  attachProviderLines(items, nodes, selectedFqbn)
  // The AC side. Each switch and supply carries its bank's figures as facts,
  // so the sheet, the inspector rows and the exports quote the plan.
  const mains = planMainsBanks(nodes)
  for (const item of items) {
    const banks = mains.banks.filter((bank) => bank.switchNodeId === item.sourceNodeId)
    if (banks.length > 0) {
      const circuit = mains.circuits.find((candidate) => candidate.nodeId === item.sourceNodeId)
      item.facts.mainsBanks = banks.map((bank) => mainsBankSummary(bank)).join(' · ')
      item.facts.mainsTerminals = switchMainsTerminals(banks[0])
      if (circuit) {
        const breaker = circuit.breakerA === null ? 'not declared' : `${circuit.breakerA} A${circuit.breakerCurve ? ` ${circuit.breakerCurve}` : ''}`
        item.facts.mainsCircuit = `${circuit.mainsVac} V; ${formatMainsAmps(circuit.steadyA)} steady, ${formatMainsAmps(circuit.inrushA)} inrush; breaker ${breaker}`
        item.facts.mainsCaption = `MAINS ${formatMainsAmps(circuit.steadyA)} · ${formatMainsAmps(circuit.inrushA)} PEAK · BREAKER ${breaker.toUpperCase()}`
        item.facts.mainsStatement = mainsCircuitStatement(circuit)
      }
    }
    const coil = mains.coils.find((candidate) => candidate.contactorId === item.sourceNodeId)
    if (coil) {
      item.facts.coilDrivenBy = coil.driverTitle ?? 'nothing yet'
      // What each coil terminal meets, short on the sheet and in full on hover.
      const [a1, a2] = coil.coilTerminals
      const intoA1 = coil.wiring.find((wire) => wire.toTerminal === a1)
      const fromA2 = coil.wiring.find((wire) => wire.fromTerminal === a2)
      if (intoA1 && fromA2) {
        item.facts.coilPadLabels = [
          coil.driverNodeType === 'RelayOutput' ? 'RELAY NO' : `+${coil.coilV} V`,
          coil.driverNodeType === 'RelayOutput' ? `${coil.coilV} V 0 V` : 'SWITCH OUT-',
        ]
        item.facts.coilPadTips = [
          `${a1} ← ${intoA1.from} ${intoA1.fromTerminal}`,
          `${a2} → ${fromA2.to} ${fromA2.toTerminal}`,
        ]
      }
    }
    const driven = mains.coils.filter((candidate) => candidate.driverNodeId === item.sourceNodeId)
    if (driven.length > 0) {
      item.facts.drivesCoils = driven.map((candidate) => candidate.contactorTitle).join(', ')
      item.facts.coilCaption = `COIL ${driven.map((candidate) => candidate.driverTitle?.replace(/^.* channel /, 'CH ') ?? '').join(', ')} → ${driven.map((candidate) => candidate.contactorTitle.toUpperCase()).join(', ')}`
    }
    if (item.kind === 'power-supply') {
      const bank = mains.banks.find((candidate) => candidate.supplies.some((supply) => supply.supplyId === item.sourceNodeId))
      const figures = bank?.supplies.find((supply) => supply.supplyId === item.sourceNodeId)
      if (bank && figures) {
        item.facts.switchedBy = bank.title
        item.facts.mainsInput = `${formatMainsAmps(figures.steadyA)} at ${bank.mainsVac} V, ${formatMainsAmps(figures.inrushA)} inrush${figures.basis === 'typical' ? ' (datasheet typical)' : ''}`
      }
    }
  }
  // Which supply feeds each LED item: the resolver the bench's Powered by
  // field reads, so a lane or VU rail follows its own fixture's choice.
  for (const item of items) {
    if (item.kind !== 'matrix-output') continue
    const load = nodes.find((node) => node.id === item.sourceNodeId)
    const supply = load ? supplyForLoad(nodes, load.data.properties as Record<string, unknown>) : undefined
    if (supply) item.facts.supplyItemId = `power-supply:${supply.id}`
  }

  const controller: HardwareManifestItem = {
    id: 'controller',
    kind: 'controller',
    title: exactBoardLabel(nodes, selectedFqbn) ?? board?.label ?? (selectedFqbn || 'No board target selected'),
    subtitle: selectedFqbn ? `Target family: ${targetFamily}` : 'Select a board target in the LED output setup',
    supported: true,
    pins: [],
    facts: {
      selectedFqbn,
      targetFamily,
      boardLabel: board?.label ?? null,
      hardwareNodeCount: hardwareNodes.length,
      connectedEdgeCount: edges.length,
      brightness: settings.brightness,
      overclock: settings.overclock,
      powerLimit: settings.powerLimit,
      volts: settings.powerLimit ? settings.volts : null,
      milliamps: settings.powerLimit ? settings.milliamps : null,
      psram: settings.usePsram ? settings.psramMode : null,
    },
  }

  return {
    targetFamily,
    targetLabel: board?.label ?? (selectedFqbn || 'No board target selected'),
    controller,
    items,
    primaryItems: items.filter((item) => item.supported),
    unsupportedItems: items.filter((item) => !item.supported),
    mains,
  }
}

/** What other boards of the project run from a shared supply, for its item. */
function otherBoardsOn(supply: StudioNode): Pick<HardwareManifestItem, 'otherBoards'> {
  const shared = sharedSupplyInfo(supply)
  if (!shared || (shared.otherLedMw <= 0 && shared.otherStripMa <= 0)) return {}
  return { otherBoards: { ledMw: shared.otherLedMw, stripMa: shared.otherStripMa, strips: shared.otherStrips } }
}

/** "Contactor → Power Supply 1 + Power Supply 2: 7.56 A, 132 A inrush", for a switch's caption and facts. */
function mainsBankSummary(bank: MainsBank): string {
  const names = bank.supplies.map((supply) => supply.name).join(' + ')
  return `${bank.title} → ${names}: ${formatMainsAmps(bank.steadyA)}, ${formatMainsAmps(bank.inrushA)} inrush`
}

/** The mains terminals a switch prints, for the labelled terminals on the sheet. */
function switchMainsTerminals(bank: MainsBank): string {
  return (bank.spec?.terminals ?? []).join(', ')
}

/** A relay part's printed control ground: GND, or the one pad that is neither a channel input nor a supply. */
function relayGroundTerminal(labels: readonly string[], inputs: readonly string[]): string {
  if (labels.includes('GND')) return 'GND'
  return labels.find((label) => !inputs.includes(label) && !/^(VCC|VIN|5V|\+5V|3V3)$/i.test(label)) ?? 'GND'
}
