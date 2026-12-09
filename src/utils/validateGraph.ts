import { expandGroups } from '../state/expandGroups'
import type { GroupRegistry } from '../state/evaluator/types'
import { playerControlGraph } from '../codegen/player/playerControlGraph'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import {
  ADDRESSABLE_CHIPSET_OPTIONS,
  CLOCKLESS_CHIPSET_OPTIONS,
  isPortlessNodeType,
  NODE_LIBRARY,
  SPI_CHIPSETS,
  supportsScalarExpression,
  xptTouchPinsForProps,
} from '../state/nodeLibrary'
import { isLinearForm, outputForm, outputLedTotal } from '../state/output/ledOutputForm'
import { PALETTE_BUILDER_NODE_TYPES, tftTransportForProps } from '../state/nodeLibrary'
import { formatSignalRange, outputSignalRange, signalRangeMismatch } from '../nodes/shared/signalRange'
import { paletteBankBlend, paletteBankEntries } from '../state/palettes/paletteBank'
import { wiredShowPalettes } from '../state/patterns/patternCollectionWiring'
import type { SignalRangeMismatch } from '../nodes/shared/signalRange'
import { playerControlFunction, type PlayerControlFunction } from '../state/player/playerControlAssignments'
import { buttonBankEntryForHandle } from '../state/player/buttonBank'
import { hasAudioOutputStage, i2sAudioStage, isClassicEsp32Fqbn, powerAmplifierFeed, powerAmplifierSource, powerAmplifierStage } from '../state/audio/audioOutput'
import { allocateUarts, UART_DEVICE_LABELS } from '../build/pins/uartAssignment'
import { resolveShowTarget } from '../state/player/showTarget'
import { stereoVuTotalLeds } from '../state/audio/stereoVuSizing'
import { evaluateScalarExpression, SCALAR_EXPRESSION_HELP } from '../nodes/shared/scalarExpression'
import { fieldFormulaReadsPrev, isFieldFormulaValid, isNodeFormulaValid, isScalarFormulaValid } from '../nodes/shared/formulaLang'
import { isValidRtcDateTime } from '../state/peripherals/rtc'
import { clockTimeZone, isKnownTimeZone } from '../state/peripherals/timeZones'
import { parseScheduleTime } from '../nodes/signal/schedule'
import { buildXYTable, validateMatrixLayout, tileRotationAt } from '../state/output/xyLayout'
import { compositionDims, leadingOutputRoutes, outputMirrorLeaders, outputRoutes, renderBufferDims } from '../state/output/outputRouting'
import { renderScaleHalf, wantsSupersample } from '../state/output/renderScale'
import { closestLedSpacingMm, positionsMmPerUnit, stringPositions, usesPositions } from '../state/output/stringPositions'
import { asSdVideoClip } from '../state/evaluator/sdVideo'
import { boardGpioInfo } from '../state/upload/uploadStore'
import { boardLacksPad, boardPinTable } from '../build/boards/boardPinPolicy'
import { capabilityLabel, MAX_PIN_NUMBER, pinSupports } from '../build/boards/boardGpio'
import { getNetworkCredentials } from '../state/peripherals/networkCredentials'
import { collectPinUses, type HardwarePinUse } from '../build/hardwareManifest'
import { boardSparePins } from '../build/parts/partPinAssignment'
import { browserThumbnailIssues } from './browserThumbnails'
import { formatIpv4, parseIpv4 } from './ipv4'
import {
  controlChainDestinations, controlChainSinks, playerDisplaysFromGraph, SHOW_DISPLAY_EXPRESSIONS,
} from '../codegen/player/playerDisplays'
import { OLED_PANEL_RAM_BYTES } from '../codegen/displays/infoDisplayCpp'
import { SEGMENT_DISPLAY_RAM_BYTES } from '../codegen/displays/segmentDisplayCpp'
import { TFT_PANEL_RAM_BYTES } from '../codegen/displays/tftDisplayCpp'
import { CUSTOM_DISPLAY_LVGL_HEAP_BYTES } from '../codegen/displays/customDisplayLvglCpp'
import { customDisplayRamBytes } from '../codegen/displays/customDisplayRam'
import { customDisplayLvglPoolWarning } from '../codegen/displays/customDisplayLvglPool'
import { PERSISTENT_FRAME_NODE_TYPES } from '../codegen/renderBuffers'
import { COSTLY_INVARIANT_NODE_TYPES, frameInvariantNodeIds } from '../codegen/frameInvariance'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { displayLayoutIssues, displayLiveTextWidgets } from '../state/displays/displayEditor'
import { displayControlEdges, displayControlInertReason } from '../state/player/wireFirstControls'
import { powerMonitorAddress, powerMonitorAddressOptions } from '../state/peripherals/powerMonitor'
import { pwmDriverAddress } from '../state/peripherals/pwmDriver'
import { distanceSensorAddress, distanceSensorAddressOptions, distanceSensorBusIssues, distanceSensorSpec, distanceSensorTransport } from '../state/peripherals/distanceSensor'
import { showControlRouting, showControlOutputIds } from '../codegen/player/showControlRouting'
import {
  customDisplayMountPlan, mountedCustomDisplays, mountedSizeIssue, panelDisplaySourceKind,
} from '../state/displays/mountedDisplays'
import { transportTouchRegions } from '../state/displays/transportTouch'
import {
  normalSketchSourceExpressions, resolveBoundWidgets, unresolvedBindingIssue, PROBE_CLOCK_EXPR, linkedDisplayFieldsOf,
  PROBE_LED_STATUS,
} from '../codegen/displays/displaySourceExpressions'
import { engineFrameOutputs, musicPlayerHasMusic, musicPlayerSource, resolveBuildMode } from '../state/upload/buildMode'
import {
  findPinCollisions, findI2cAddressCollisions, pinCollisionMessage,
  pinCollisionTitle, pinCollisionFix, addressCollisionMessage,
  busAssignmentFor, formatI2cAddress, i2cAddressFor, type AddressCollision,
} from '../build/pins/busTopology'
import { boardPinVerdict, fqbnHasFiveVoltLogic, selectedBoardResolution, selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { integratedPinsFor, integratedSdSlotForBoard } from '../build/boards/integratedBoardHardware'
import type { PhysicalBoardProfile } from '../build/boards/boardProfiles'
import { recommendedSupplyCurrentMa } from '../build/power/powerSupplySizing'
import { advisoryRamBudget, type AdvisoryRamBudget } from '../build/ramBudgets'
import { boardFamily, defaultPowerCapMa, ledLoads, supplyCoverage, supplySegments, undersizedSegments, type SupplyCoverage } from '../build/power/powerCap'
import { converterRoles, powerConverterModuleFor } from '../state/peripherals/powerConverter'
import type { BuildTargetFamily } from '../build/buildProfile'
import { pinWarningForCapability } from '../build/boards/boardGpio'
import { micFqbnForBoardProfile, micSupportedForBoard, micUnsupportedMessage } from '../build/pins/micPinDefaults'
import { controllerSettings } from '../build/controllerSettings'
import { estimateWireTime, wireTimeAdvice } from './wireTime'
import { findLedDriverErrors, ledDriverDiagnostics } from './ledDriverIssues'
import type { LedDriverChoice } from '../build/ledDrivers'
import { isHardwareManagedSignalNodeType, ledPitchMm } from '../build/hardware'
import { partOptionsFor, resolvePartIdentity } from '../build/parts/partOptions'
import { ledProductDiagnostics } from './ledProductValidation'
import { ledRailDiagnostics } from './ledRailValidation'
import { mainsDiagnostics } from './mainsValidation'
import { describeUnresolved, unknownPartId, unresolvedNodeLabel, unresolvedNodes, withoutUnresolved } from '../build/parts/partResolution'
import { displayHasTouch, mosfetChannelPinKey, partById, partPinLabelForProperty } from '../build/parts/partCatalogue'
import {
  PROTECTED_SWITCH_I2C_PIN_KEYS, PROTECTED_SWITCH_INPUT_PIN_KEYS, PROTECTED_SWITCH_OUTPUTS, formatAmps,
  protectedSwitchLimit, protectedSwitchLimitBoundsA, protectedSwitchSpec,
} from '../state/peripherals/powerSwitch'
import { designControlBundle } from '../state/displays/designControlBundle'
import { CUSTOM_DESIGN_LAYOUT, shownDesignId } from '../state/displays/transportDisplay'
import { displayWidgetIsControl, normalizeDisplayControlRole, parseDisplayWidgetPortId } from '../state/displays/displayRegistry'
import { templateControlPlan } from '../state/displays/templateControlPlan'
import { resolveAudioCapabilitySource, selectedAudioCapabilityKind } from '../state/audio/audioCapabilities'
import { audioSourceSwitchFor, audioSwitchProblems } from '../state/audio/audioSourceSwitch'
import {
  duplicateIrRemoteMappings,
  irRemoteButtonIdFromHandle,
  irRemoteHandlesFromEdges,
  normalizeIrRemoteButtons,
} from '../state/peripherals/irRemote'
import { STEP_VALUE_DEFAULTS } from '../nodes/shared/stepValue'
import { presenceSupportedForFqbn } from '../state/peripherals/presenceSensor'
import { buzzerIsPassive } from '../state/peripherals/buzzer'
import { ETHERNET_NODE_TYPE, ethernetSpiHostForFqbn, wiredNetworkIn } from '../state/peripherals/ethernetModule'
import { networkUsedIn, usesNetwork } from '../codegen/peripherals/networkCpp'
import {
  boardHostnameProblem, boardNetworkCredentialsIn, boardNetworkIdentity, networkBoardIn,
} from '../state/peripherals/boardNetwork'
import { moduleClocks, rtcModuleIn, rtcModuleOverVoltage } from '../state/peripherals/rtcModule'
import { bluetoothNameProblem } from '../state/player/bluetoothSink'
import {
  invalidRadioStations, normalizeRadioStations, radioAccessCodeProblem,
  RADIO_ACCESS_CODE_MAX, RADIO_ACCESS_CODE_MIN, RADIO_CARD_PLAYLIST,
} from '../state/player/radioStations'
import { BOARD_LINK_OUT_NODE_TYPE, isBoardLinkNodeType, outputPortDataType } from '../build/boardLinks'
import { wifiRadioUsedIn } from '../build/wifiRadio'
import { WEB_REMOTE_NODE_TYPE, normalizeWebRemoteControls } from '../state/peripherals/webRemote'
import { fqbnHasWifi, fqbnServesWebRemote } from '../state/peripherals/networkCapability'
import { particleMode, particlePoolSize } from '../nodes/simulations/particleModes'
import { dinMidiInputs, MIDI_INTERFACE_NODE_TYPE, midiUsesUart } from '../state/peripherals/midiSource'
import { DMX_TRANSCEIVER_NODE_TYPE, dmx512Inputs } from '../state/peripherals/dmxTransceiver'
import { expanderPinIssues, expanderPinUses, gpioExpanderChip, type ExpanderPinIssueId } from '../state/peripherals/gpioExpander'
import {
  adcChannelIssues, adcChannelUses, adcExpanderChip, adcRailIssues, type AdcChannelIssueId, type AdcRailIssue,
} from '../state/peripherals/adcExpander'
import { isPartPinRef } from '../build/parts/partReferences'
import { partI2cAddressFacts } from '../build/parts/partI2cAddress'
import {
  SEGMENT_I2C_ADDRESSES, formatSegmentI2cAddress, segmentControllerFor, segmentControllerIsI2c, segmentI2cAddress,
} from '../state/displays/segmentDisplay'
import {
  asTransportDisplayLayout, transportLayoutFits, transportLayoutForKind, type TransportDisplayLayout,
} from '../state/displays/transportDisplay'
import { asTftRotation, tftRotatedSize } from '../state/displays/tftSurface'
import { DISPLAY_SOURCE_NODE_TYPES } from '../state/displays/displaySignal'
import { tftControllerForProps } from '../state/nodeLibrary'
import {
  i2cMultiplexerAddress, i2cMultiplexerChip, i2cMultiplexers, muxChannelIssues, muxChannelPath, muxChannelUses, type MuxChannelIssueId,
} from '../state/peripherals/i2cMultiplexer'
import {
  DMX_FIXTURE_PART_PROPERTY, DMX_FIXTURE_TARGET_PROPERTY, dmxAddressIssues, dmxFixtureArtNetTarget, dmxFixturePartId, dmxFixturePartMissing,
  dmxFixtures, dmxFixtureTargetInvalid, dmxLineFixtures, dmxLineUsers, dmxNetworkUniverses,
} from '../state/peripherals/dmxFixture'
import {
  formatLightSensorAddress, lightSensorAddress, lightSensorAddressOptions, lightSensorDevice, lightSensorTransport,
} from '../state/peripherals/lightSensor'
import { ANALOG_SENSOR_NODE_TYPE, analogSensorSpec } from '../state/peripherals/analogSensor'
import type { AdcExpanderChip } from '../build/parts/manifest/adcExpanderBlock'
import { DIGITAL_SENSOR_NODE_TYPE, digitalSensorSpec } from '../state/peripherals/digitalSensor'
import {
  PWM_LOAD_SUPPLY_PROPERTY, PWM_STRIPS_PROPERTY, PWM_STRIP_NODE_TYPES, benchPwmStrips, benchStripDraws, pwmStripIssues, pwmStrips,
  pwmStripsSupplyCurrentIssue, pwmStripSupplyId, pwmStripSupplyVoltageIssue,
} from '../state/peripherals/pwmLedLoad'
import { powerSupplyName, powerSupplyRating, stripSupplyFor } from '../state/peripherals/powerSupply'
import {
  environmentAddress, environmentAddressOptions, environmentMeasures, environmentSensorSpec, environmentTransport, formatEnvironmentAddress,
} from '../state/peripherals/environmentSensor'
import { motionVectorAddress, motionVectorAddressOptions, motionVectorMeasuresGyro, motionVectorSpec } from '../state/peripherals/motionVector'
import { touchPadAddress, touchPadAddressOptions, touchPadSpec } from '../state/peripherals/touchPad'
import { findDataLaneErrors, findDataLaneIssuesInGraph } from './dataLaneValidation'
import { withoutTransientNodes } from '../state/debug/debugNode'
import {
  dataLinkLabel,
  dataLinkPartId,
  pixelDataExtenderSupports,
  usesDataLink,
} from '../state/peripherals/pixelDataExtender'

export interface ValidationResult {
  errors:   string[]
  warnings: string[]
}

// Boards ESP32-HUB75-MatrixPanel-DMA actually supports (its 'LCD mode' DMA
// peripheral) — the classic ESP32 and its S2/S3 successors, not the RISC-V
// C3/C6/H2 variants (or any other board family). Plain base FQBNs: the
// upload UI passes `selectedFqbn` without a `:PSRAM=…` suffix here (that's
// only appended at the actual build/compile call site).
// More than one catalogue entry maps to the classic ESP32 (the original Xtensa
// dual-core part): the generic `esp32` board and the 30-pin DOIT DevKit v1
// (ESP-32D / WROOM-32D). Capabilities that exist only on that silicon — the
// built-in DAC, HUB75's LCD-mode DMA — must accept every one of them, so gate
// on this set rather than comparing against a single FQBN string.
const CLASSIC_ESP32_FQBNS: ReadonlySet<string> = new Set([
  'esp32:esp32:esp32',
  'esp32:esp32:esp32doit-devkit-v1',
])

export function isClassicEsp32(fqbn: string): boolean {
  return CLASSIC_ESP32_FQBNS.has(fqbn)
}

const HUB75_SUPPORTED_FQBNS = new Set([...CLASSIC_ESP32_FQBNS, 'esp32:esp32:esp32s2', 'esp32:esp32:esp32s3'])

/** Architectures the pinned Arduino-IRremote 4.7.1 release supports and
 * Studio offers boards on.
 *
 * Match the architecture segment of the FQBN rather than maintaining a second
 * board list: custom boards using a supported core should not be refused just
 * because Studio has never seen their board id. ESP32-S3 uses our native RMT
 * capture adapter with the pinned library's protocol decoders, bypassing its
 * unsupported timer receiver.
 *
 * The release also declares mbed, mbed_nano, mbed_rp2040, riscv, nRF5 and
 * STM32F1. Studio offers no board on any of them and FastLED builds on none it
 * can reach (docs/reports/compile/boards-and-links.md#ir-remote-firmware-compile-checks), so they are refused.
 */
const IR_REMOTE_SUPPORTED_ARCHITECTURES: ReadonlySet<string> = new Set([
  'avr', 'megaavr', 'samd', 'esp8266', 'esp32', 'stm32', 'rp2040', 'renesas_uno',
])

export function irRemoteSupportedForFqbn(fqbn: string): boolean {
  if (!fqbn) return true
  const [, architecture = ''] = fqbn.toLowerCase().split(':')
  return IR_REMOTE_SUPPORTED_ARCHITECTURES.has(architecture)
}

// Nodes whose live preview reads a browser-only API with no embedded-hardware
// equivalent (mirrors the PREVIEW_NOTES on-node caption in StudioNode.tsx).
// The generated firmware always sees these nodes' idle default — a used one
// is worth flagging explicitly rather than letting the substitution pass
// silently.
const PREVIEW_ONLY_NODE_TYPES: ReadonlySet<string> = new Set(['MidiInput'])

/** Web MIDI never deploys; a MIDI node reading a DIN jack on a UART does. */
function isPreviewOnlyNode(node: StudioNode): boolean {
  if (!PREVIEW_ONLY_NODE_TYPES.has(node.data.nodeType)) return false
  return !(node.data.nodeType === 'MidiInput' && midiUsesUart(node.data.properties as Record<string, unknown>))
}

export function findPreviewOnlyWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  const used = nodes.filter(n =>
    isPreviewOnlyNode(n) && edges.some(e => e.source === n.id)
  )
  if (used.length === 0) return []
  const names = used.map(n => String(n.data.label ?? n.data.nodeType)).join(', ')
  return [`${names} ${used.length > 1 ? 'are' : 'is'} preview-only — the generated firmware will see the idle default instead of live input`]
}

/** A used Audio capability must resolve to one concrete hardware source. */
export function findAudioCapabilityErrors(
  nodes: StudioNode[],
  edges: StudioEdge[],
  capabilityNodes: readonly StudioNode[] = nodes,
): string[] {
  return nodes
    .filter((node) =>
      node.data.nodeType === 'Audio' &&
      edges.some((edge) => edge.source === node.id) &&
      !resolveAudioCapabilitySource(capabilityNodes, String(node.data.properties.sourceId ?? ''))
    )
    .map((node) => `${nodeLabel(node)} has no attached source — add a microphone, line-in ADC, or SD music player, or choose an available source`)
}

/**
 * What stops the Audio node's wired Source switch working on this graph and
 * board: errors block a deploy, warnings explain what the board will do
 * instead. The same sentences appear in the Audio node's body.
 */
export function findAudioSourceSwitchIssues(
  nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = '',
): { errors: string[]; warnings: string[] } {
  const sw = audioSourceSwitchFor(nodes, edges)
  if (!sw) return { errors: [], warnings: [] }
  const build = resolveBuildMode(nodes, edges)
  const board = selectedPhysicalBoardProfile(nodes)
  const problems = audioSwitchProblems(sw, {
    buildMode: build.mode === 'player' && build.engineKind === 'performance-show' ? 'performance' : build.mode,
    fqbn: micFqbnForBoardProfile(board) ?? (selectedFqbn || board?.compatibleFqbns[0]),
    boardLabel: board?.label,
  })
  return {
    errors: problems.filter((problem) => problem.severity === 'error').map((problem) => problem.message),
    warnings: problems.filter((problem) => problem.severity === 'warning').map((problem) => problem.message),
  }
}

export function findStereoVuMeterErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return nodes.flatMap((node) => {
    if (node.data.nodeType !== 'StereoVuMeter') return []
    const props = node.data.properties as Record<string, unknown>
    if (props.enabled === false) return []
    const label = nodeLabel(node)
    const errors: string[] = []
    if (!edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio')) {
      errors.push(`${label} has no Audio input connected — connect an Audio node or disable the fixture`)
    }
    for (const [key, side] of [['leftDataPin', 'left'], ['rightDataPin', 'right']] as const) {
      const pin = props[key]
      if (typeof pin !== 'number' || !isValidPinNumber(pin)) {
        errors.push(`${label} ${side} data pin is missing or invalid — choose a whole-number GPIO from 0–${MAX_PIN_NUMBER}`)
      }
    }
    const chipset = String(props.chipset ?? 'WS2812B')
    if (!(ADDRESSABLE_CHIPSET_OPTIONS as readonly string[]).includes(chipset)) {
      errors.push(`${label} uses unsupported chipset ${chipset} — choose an addressable chipset for both rails`)
    } else if (SPI_CHIPSETS.has(chipset)) {
      // A clocked rail is a data line and a clock line; the clock pins are
      // only a question once the chipset asks for them.
      for (const [key, side] of [['leftClockPin', 'left'], ['rightClockPin', 'right']] as const) {
        const pin = props[key]
        if (typeof pin !== 'number' || !isValidPinNumber(pin)) {
          errors.push(`${label} ${side} clock pin is missing or invalid — ${chipset} needs a clock line beside each rail's data line; choose a whole-number GPIO from 0–${MAX_PIN_NUMBER}`)
        }
      }
    }
    const targetOutputId = String(props.targetOutputId ?? '')
    if (targetOutputId && !nodes.some((candidate) =>
      candidate.id === targetOutputId && candidate.data.nodeType === 'MatrixOutput')) {
      errors.push(`${label} targets an LED output that no longer exists — choose another target or use Standalone`)
    }
    return errors
  })
}

function findRtcWarnings(nodes: StudioNode[]): string[] {
  const warnings = nodes.flatMap((node) => {
    if (node.data.nodeType !== 'RTCInput') return []
    const props = node.data.properties as Record<string, unknown>
    const source = String(props.timeSource ?? 'Compile Time')
    const label = String(node.data.label ?? node.data.nodeType)
    if (source === 'Manual') {
      const valid = isValidRtcDateTime({
        year: Number(props.startYear ?? 0),
        month: Number(props.startMonth ?? 0),
        day: Number(props.startDay ?? 0),
        hour: Number(props.startHour ?? 0),
        minute: Number(props.startMinute ?? 0),
        second: Number(props.startSecond ?? 0),
      })
      return valid ? [] : [`${label} has an invalid manual RTC start date/time`]
    }
    if (source !== 'NTP') return []
    const found: string[] = []
    // The Wi-Fi name NTP joins with is the Board's, asked once by the
    // network warnings below for every network user.
    if (!String(props.ntpServer ?? '').trim()) found.push(`${label} is missing its NTP server`)
    // Preview and firmware both run an unreadable zone as UTC.
    if (props.timeZone !== undefined && !isKnownTimeZone(props.timeZone)) {
      found.push(`${label} has a time zone this version does not know, so it keeps UTC; choose its zone again`)
    }
    return found
  })
  // The ESP cores hold one zone for the whole chip (`configTzTime` sets the
  // process's TZ), so the last clock configured would set it for every clock.
  const zones = new Set(nodes
    .filter((node) => node.data.nodeType === 'RTCInput'
      && String((node.data.properties as Record<string, unknown>).timeSource ?? 'Compile Time') === 'NTP')
    .map((node) => clockTimeZone(node.data.properties as Record<string, unknown>)))
  const board = selectedPhysicalBoardProfile(nodes)
  const espCore = !board || board.targetFamilies.some((family) => family === 'esp8266' || family.startsWith('esp32'))
  if (zones.size > 1 && espCore) {
    warnings.push('NTP clocks on one ESP board share one time zone, so clocks set to different zones would all read the last one; set them to the same zone')
  }
  return warnings
}

function isIpv4(value: unknown): boolean {
  return parseIpv4(value) !== null
}

/**
 * The board's one network identity, asked once whatever uses it: the sketch
 * joins as the Board (state/peripherals/boardNetwork.ts), so a graph with
 * three network nodes has one Wi-Fi name to supply, not three.
 */
function findNetworkConfigWarnings(nodes: StudioNode[]): string[] {
  if (networkUsers(nodes).length === 0) return []
  const warnings: string[] = []
  const board = networkBoardIn(nodes)
  const label = board ? nodeLabel(board) : 'Board'
  const identity = boardNetworkIdentity(board)
  // With a cable there are no Wi-Fi credentials to supply; the addressing
  // settings still apply to the wired interface.
  if (!wiredNetworkIn(nodes) && !boardNetworkCredentialsIn(nodes).ssid.trim()) warnings.push(boardMissingSsidMessage(label))
  const hostnameProblem = boardHostnameProblem(identity.hostname)
  if (hostnameProblem) warnings.push(`${label}'s hostname ${hostnameProblem}`)
  if (!identity.useDhcp) {
    if (!isIpv4(identity.staticIp)) warnings.push(`${label} has an invalid static IP address`)
    if (!isIpv4(identity.staticGateway)) warnings.push(`${label} has an invalid gateway address`)
    if (!isIpv4(identity.staticSubnet)) warnings.push(`${label} has an invalid subnet mask`)
    if (identity.staticDns && !isIpv4(identity.staticDns)) warnings.push(`${label} has an invalid DNS address`)
  }
  return warnings
}

/** The Board's "no Wi-Fi name" warning, which a syncing board's own error replaces (multiBoardValidation). */
export function boardMissingSsidMessage(boardLabel: string): string {
  return `${boardLabel} is missing its Wi-Fi SSID`
}

/** Schedule problems, each attributed to the node that owns it so the Graph
 *  Health drawer can select and fit it like every other node diagnostic. */
function findScheduleIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
): { nodeId: string; message: string; fix: string }[] {
  const incoming = new Set(edges.filter((edge) => edge.target && edge.targetHandle).map((edge) => `${edge.target}:${edge.targetHandle}`))
  const issues: { nodeId: string; message: string; fix: string }[] = []
  for (const node of nodes) {
    if (node.data.nodeType !== 'ScheduleTrigger') continue
    const label = String(node.data.label ?? node.data.nodeType)
    if (!incoming.has(`${node.id}:dateTime`)) {
      issues.push({
        nodeId: node.id,
        message: `${label} should be wired to a Clock's DateTime`,
        fix: 'Wire a Clock node’s DateTime output into this schedule.',
      })
    }
    const props = node.data.properties as Record<string, unknown>
    const isWindow = String(props.scheduleMode ?? 'Window') === 'Window'
    const start = parseScheduleTime(props.start)
    const end = isWindow ? parseScheduleTime(props.end) : 0
    if (start === null || end === null) {
      // Both sides then fall back to the default time, which is rarely meant.
      issues.push({
        nodeId: node.id,
        message: `${label} has an invalid schedule time`,
        fix: 'Enter the start and end as 24-hour times such as 18:00 or 18:00:30.',
      })
    } else if (isWindow) {
      if (start === end) {
        // `active` uses an inclusive compare, so an equal start/end is on for a
        // single instant — almost always a half-finished window, not intent.
        issues.push({
          nodeId: node.id,
          message: `${label} starts and ends at the same time, so it is only ever active for that one instant`,
          fix: 'Move the end time later than the start, or switch the node to Trigger mode for a one-shot pulse.',
        })
      }
    }
  }
  return issues
}

export interface PowerEstimate {
  ledCount: number
  /** Worst-case draw if every LED shows full-white at once, in mA. */
  worstCaseMa: number
  /** `volts`/`milliamps` × configured cap, or null when `powerLimit` is off. */
  configuredMa: number | null
  /** Worst-case draw rounded up to a sane PSU-shopping figure. */
  recommendedMa: number
  /** Standard continuous supply size at the LEDs' voltage, including electrical-plan headroom. */
  requiredSupplyMa: number
  requiredSupplyWattage: number
  /** The LEDs' supply voltage, derived from their chipset. */
  supplyVolts: number
  /** The board family whose controller draw the supply figures subtract. */
  family: BuildTargetFamily
  /** What the user's own supplies allow, or null when none feeds the LEDs. */
  supply: SupplyCoverage | null
  /** The cap ticking the Board sets: from the supply when there is one, else the full-white figure. */
  defaultCapMa: number
  /** True once a configured cap exists and falls short of a sane safety margin
   *  below worst case (see `POWER_CAP_MIN_COVERAGE`) — not simply "any cap
   *  below the theoretical full-white max", since FastLED's power capping is
   *  designed to auto-dim in that everyday case and a cap can never clear a
   *  100%-of-worst-case bar without being pointless. */
  exceedsConfigured: boolean
}

// A configured power cap almost never needs to cover a full-white-everywhere
// moment — that's the scenario FastLED's power capping exists to auto-dim
// gracefully, and real patterns rarely hit it. A cap at or above this fraction
// of the theoretical worst case is treated as a deliberate, adequate safety
// margin rather than a misconfiguration to keep flagging.
const POWER_CAP_MIN_COVERAGE = 2 / 3

/** Nodes that drive physical LEDs, in every form. */
export function ledDrivingOutputs(nodes: StudioNode[]): StudioNode[] {
  return nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
}

/** LEDs on one output: a panel's grid, or a chain's length. Every estimate that
 *  costs LEDs — power draw, firmware RAM — counts through here, so a string or
 *  a ring can never be silently priced at zero the way it was while only a
 *  width x height grid was understood. */
export function outputLedCount(node: StudioNode): number {
  return outputLedTotal(node.data.properties as Record<string, unknown>)
}

export function estimatePowerLoad(nodes: StudioNode[], fqbn?: string): PowerEstimate | null {
  // Every LED output and enabled Stereo VU Meter (two physical runs). A VU
  // fixture alone is still real load: omitting it made Board claim no supply
  // was needed for the exact standalone topology the generator supports.
  const loads = ledLoads(nodes)
  if (loads.length === 0) return null
  const ledCount = loads.reduce((sum, load) => sum + load.leds, 0)
  const controller = controllerSettings(nodes)
  // Each load draws at its own chipset's voltage (the figure the Build
  // Diagram's electrical plan uses too). The supply, cap and warnings work in
  // one voltage, the controller's, so mixed rails are summed as power and
  // read back as current at that voltage.
  const worstCaseMa = loads.reduce((sum, load) => sum + load.fullWhiteMw, 0) / controller.volts
  const configuredMa = controller.powerLimit ? controller.milliamps : null
  const recommendedMa = Math.ceil(worstCaseMa / 100) * 100
  // The supply to buy is sized for the uncapped full-white load, never from
  // the firmware cap: a cap that is changed, cleared or never flashed must
  // not overload a supply that was bought for it.
  const requiredSupplyMa = recommendedSupplyCurrentMa(worstCaseMa)
  const family = boardFamily(nodes, fqbn)
  return {
    ledCount,
    worstCaseMa,
    configuredMa,
    recommendedMa,
    requiredSupplyMa,
    requiredSupplyWattage: Number(((requiredSupplyMa / 1000) * controller.volts).toFixed(1)),
    supplyVolts: controller.volts,
    family,
    supply: supplyCoverage(supplySegments(nodes), worstCaseMa, family, controller.volts),
    defaultCapMa: defaultPowerCapMa(nodes, family, recommendedMa),
    exceedsConfigured: configuredMa != null && configuredMa < worstCaseMa * POWER_CAP_MIN_COVERAGE,
  }
}

export interface FirmwareRamEstimate {
  ledCount: number
  /** The physical `leds` CRGB array — always internal RAM, never PSRAM. */
  ledsArrayBytes: number
  /** Per-node `buf_<id>` CRGB render buffers reachable from MatrixOutput. */
  frameBufferBytes: number
  /** Per-node `field_<id>` float buffers reachable from MatrixOutput. */
  fieldBufferBytes: number
  /** Known simulation-node state beyond their own render buffer (heat maps,
   *  Game of Life cell grids, Reaction-Diffusion's u/v grids, particle pools,
   *  …) — these stay in internal RAM even when PSRAM is enabled (a noted
   *  follow-up in CLAUDE.md), so they're tracked separately from the buffers. */
  statefulBytes: number
  /** `CRGBPalette16` globals the sketch declares — the shared `paldef_<name>`
   *  tables plus one `pal_<id>` per palette-building node. 48 bytes each, and
   *  always internal: codegen never PSRAM-allocates them. */
  paletteBytes: number
  /** The per-panel globals auxiliary displays declare — an Info Display's two
   *  page-major frames dominate this, a Segment Display's digit cache is tens
   *  of bytes. Always internal, and counted whether or not the display is
   *  wired: a display is a sink, so codegen emits it either way. Flash is not
   *  counted here — the font tables and any baked thumbnails are PROGMEM and
   *  the compile-capacity check measures those for real. */
  displayBytes: number
  /** The Wi-Fi driver ESP-NOW brings up on a board that links to another but
   *  joins no network of its own (`BOARD_LINK_WIFI_DRIVER_RAM_BYTES`); zero
   *  on a board that is on Wi-Fi already or has no link. Always internal. */
  radioBytes: number
  /** Whether the Board's `usePsram` is on (frame/field buffers move to PSRAM). */
  usesPsram: boolean
  /** RAM that must fit in the MCU's internal SRAM regardless of PSRAM. */
  internalBytes: number
  /** RAM offloaded to external PSRAM (0 when `usePsram` is off). */
  psramBytes: number
}

export interface FirmwareRamContributor {
  label: string
  bytes: number
}

export interface FirmwareRamBudgetIssue {
  profile: PhysicalBoardProfile
  estimate: FirmwareRamEstimate
  budgetBytes: number
  largestContributor: FirmwareRamContributor
  message: string
}

const OUTPUT_DATATYPES_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, new Set(def.outputs.map((o) => o.dataType))])
)

/**
 * Field outputs other than a node's `field` port (Slice Tiling's `cell`). The
 * generator gives each its own `field_<id>_<port>` buffer, but only while a
 * wire reads it, so the budget counts one per wired port.
 */
const EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, def.outputs.filter((o) => o.dataType === 'field' && o.id !== 'field').map((o) => o.id)])
)

/** Input ports that consume a `palette`, so a node's palette references can be resolved. */
const PALETTE_INPUT_PORTS_BY_NODE_TYPE = new Map(
  NODE_LIBRARY.map((def) => [def.type, def.inputs.filter((i) => i.dataType === 'palette').map((i) => i.id)])
)

/**
 * Internal RAM each auxiliary display's global costs, by node type.
 *
 * The figures live with the structs that define them; this is only the routing
 * from a node type to its emitter, and it is the one part of this that cannot
 * be derived — two panels are two different structs. `validateGraph.test.ts`
 * holds it against `DISPLAY_NODE_TYPES` so a third panel cannot be added and
 * silently measured as free. When the planned `DISPLAY_PARTS` registry lands,
 * this map is the first thing it should absorb.
 */
export const DISPLAY_RAM_BYTES_BY_NODE_TYPE: Record<string, number> = {
  InfoDisplay: OLED_PANEL_RAM_BYTES,
  SegmentDisplay: SEGMENT_DISPLAY_RAM_BYTES,
  // The real figure now the driver exists, and it is far below the full-frame
  // estimate that stood here: the colour panel keeps no framebuffer at all.
  // 240x240 is 115 KB and 240x320 is 153 KB, neither of which fits beside
  // FastLED and audio, so each field caches the text or the integer it last
  // drew and repaints only when that changes. Hundreds of bytes rather than
  // the OLED's thousands, on fifty times the pixels.
  TransportDisplay: TFT_PANEL_RAM_BYTES,
  // `Display` has no row on purpose: a screen document is not hardware, so it
  // has no fixed cost of its own. What it costs is its panel's draw buffer and
  // its own widget caches, priced below through the mounted-panel plan — and
  // nothing at all when no panel shows it.
}

/**
 * Every auxiliary display in the library, for the RAM figure above and for the
 * checks that ask what a build can draw.
 *
 * Derived, not listed, for the fixed panels: a workbench-owned node whose
 * catalogued modules carry a display spec is a display. The catalogue is the
 * honest signal — "a sink the bench owns" would sweep in the LED output, and
 * "no outputs" would drop the touch panel that is meant to arrive next, since
 * its whole point is sending something back.
 *
 * `Display` (the document node) is added explicitly rather than derived: the
 * panel/document split (see
 * docs/design/displays.md#panel-ownership) left it
 * selecting no catalogued module of its own, so the same derivation that
 * finds InfoDisplay/SegmentDisplay/TransportDisplay can no longer see it —
 * but it still costs RAM when wired to a panel and still needs the same
 * "what can this build draw" checks below.
 */
export const DISPLAY_NODE_TYPES = new Set([
  ...NODE_LIBRARY
    .filter((def) => isHardwareManagedSignalNodeType(def.type)
      && partOptionsFor(def.type).some((option) => !!partById(option.id)?.display))
    .map((def) => def.type),
  'Display',
])

/**
 * Internal RAM the displays present in `nodes` add to the sketch.
 *
 * Custom screens are priced from the mounted-panel plan, which is what the
 * generators emit from: a design no panel names produces no firmware and so
 * costs nothing, and the panel drawing one is not also charged for the
 * fixed-layout field caches it never emits. The panel is what states the rotation, so rotating it really does
 * move the draw buffer — reading rotation off the document priced a portrait
 * buffer for a landscape screen.
 */
function displayRamBytes(
  nodes: StudioNode[],
  documents?: DisplayDocumentRegistry,
): number {
  const mounted = customDisplayMountPlan(nodes).mounted
  const customPanels = new Set(mounted.map((mount) => mount.panel.id))
  return nodes.reduce(
    (sum, n) => {
      if (n.data.nodeType === 'Display' || customPanels.has(n.id)) return sum
      return sum + (DISPLAY_RAM_BYTES_BY_NODE_TYPE[n.data.nodeType] ?? 0)
    },
    mounted.reduce(
      (sum, mount) => sum + customDisplayRamBytes(mount.panel.data.properties, documents?.[mount.documentId]),
      // LVGL's built-in heap and the shared handler timestamp are emitted once.
      mounted.length > 0 ? CUSTOM_DISPLAY_LVGL_HEAP_BYTES + 4 : 0,
    ),
  )
}

/** `sizeof(CRGBPalette16)` — 16 CRGB entries. */
const PALETTE_BYTES = 48

// Node types whose emit case builds its own `pal_<id>` table rather than
// referencing a shared `paldef_<name>` one. Derived beside the node library
// rather than restated here: this list and `cppGenerator`'s `paletteExpr` were
// two hand-written copies of one fact, and a palette node joining only one of
// them prices memory the sketch does not allocate, or allocates memory nothing
// prices.
const PALETTE_BUILDER_TYPES = PALETTE_BUILDER_NODE_TYPES

// Extra `static` state a handful of simulation nodes allocate beyond their own
// frame/field render buffer — mirrors the arrays cppGenerator.ts emits for
// each (see the matching `case`). Not tracked for every node, just the ones
// with materially large fixed per-LED overhead.
const STATEFUL_EXTRA_BYTES_PER_LED: Record<string, number> = {
  Fire: 1,                // uint8 heat[HEIGHT][WIDTH], every style
  GameOfLife: 7,          // uint8 cells + next + two-back, float bright
  ReactionDiffusion: 12,  // 3 float arrays (u, un, vn); v is its own field buffer
  FluidSim: 24,           // six float arrays (u, v, u0, v0, d, d0); the outputs are their own field buffers
  Automaton: 2,           // uint8 cells + uint8 next
  WaveSim: 12,            // 3 float arrays (p, c, n) beyond its own field buffer
  TuringField: 8,         // float state a plus a (W+1)(H+1) summed-area table
  FourierEpicycles: 3,    // CRGB trail, kept apart from the output it is added to
  FlowField: 4,           // float trail per LED beside its particle pool
  FieldBlur: 4,           // float separable-blur scratch
  StringParticles: 3,     // CRGB trail per track cell (a ring track is shorter)
}
// Particles uses a fixed-size pool independent of matrix size (see the
// `Particles` case in cppGenerator.ts): 6 floats per slot; particles are
// coloured by life when drawn, so the pool keeps no colour.
const PARTICLE_BYTES_PER_SLOT = 24
// One float history per rail plus the aligned StereoVuState emitted by
// stereoVuMeterCpp.ts. The two CRGB rail arrays are counted as physical LED
// storage below, not as state.
const STEREO_VU_STATE_BYTES = 48
const STEREO_VU_HISTORY_BYTES_PER_RAIL_LED = 4

function emittedStereoVuMeters(nodes: StudioNode[], edges: readonly StudioEdge[]): StudioNode[] {
  return nodes.filter((node) =>
    node.data.nodeType === 'StereoVuMeter'
    && edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio'))
}

/** What one graph allocates, before PSRAM placement and the `leds` array. */
interface GraphAllocations {
  /** CRGB render buffers, persistent ones included. */
  frameBufferBytes: number
  /** The part of `frameBufferBytes` owned by node types that can keep pixels
   *  between frames. A collected pattern keeps these; the rest is pooled. */
  persistentFrameBytes: number
  fieldBufferBytes: number
  /** The part of `fieldBufferBytes` a Field Formula keeps between frames by
   *  reading `prev`. A collected pattern keeps these; the rest is pooled. */
  persistentFieldBytes: number
  statefulBytes: number
  /** Frame Feedback history rings, placed with the render buffers. */
  feedbackBytes: number
  namedPalettes: Set<string>
  builderPalettes: number
}

/** Nodes feeding `roots`, the roots included: only these get storage in codegen. */
function reachableFrom(roots: readonly string[], edges: readonly StudioEdge[]): Set<string> {
  const incomingByTarget = new Map<string, StudioEdge[]>()
  for (const e of edges) {
    const list = incomingByTarget.get(e.target) ?? []
    list.push(e)
    incomingByTarget.set(e.target, list)
  }
  const reachable = new Set<string>()
  const stack = [...roots]
  while (stack.length) {
    const id = stack.pop()!
    if (reachable.has(id)) continue
    reachable.add(id)
    for (const e of incomingByTarget.get(id) ?? []) stack.push(e.source)
  }
  return reachable
}

function graphAllocations(
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  reachable: ReadonlySet<string>,
  dims: { w: number; h: number },
  aliasedTerminalId: string | null,
): GraphAllocations {
  const { w, h } = dims
  const renderLedCount = w * h
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let frameBufferBytes = 0, persistentFrameBytes = 0, fieldBufferBytes = 0, persistentFieldBytes = 0, statefulBytes = 0, feedbackBytes = 0
  for (const id of reachable) {
    const n = byId.get(id)
    if (!n) continue
    const outputTypes = OUTPUT_DATATYPES_BY_NODE_TYPE.get(n.data.nodeType)
    if (outputTypes?.has('frame') && id !== aliasedTerminalId) {
      frameBufferBytes += renderLedCount * 3
      if (PERSISTENT_FRAME_NODE_TYPES.has(n.data.nodeType)) persistentFrameBytes += renderLedCount * 3
    }
    if (outputTypes?.has('field')) {
      const wiredExtras = (EXTRA_FIELD_OUTPUTS_BY_NODE_TYPE.get(n.data.nodeType) ?? [])
        .filter((port) => edges.some((e) => e.source === id && e.sourceHandle === port)).length
      fieldBufferBytes += renderLedCount * 4 * (1 + wiredExtras)
      if (n.data.nodeType === 'FieldFormula'
        && fieldFormulaReadsPrev(String((n.data.properties as Record<string, unknown>).formula ?? ''))) {
        persistentFieldBytes += renderLedCount * 4
      }
    }
    // ColorTrails' separable subpixel advection needs one intermediate CRGB
    // frame in addition to its persistent output buffer. Codegen declares it
    // as a normal render buffer, so PSRAM moves it together with the others.
    if (n.data.nodeType === 'ColorTrails') frameBufferBytes += renderLedCount * 3
    if (n.data.nodeType === 'SpectrumVisualizer') {
      // levels, peaks, peak velocity (float) + peak hold deadline (uint32)
      // are one value per rendered column; the waterfall reuses its frame buffer.
      statefulBytes += w * 16
    }

    const extraPerLed = STATEFUL_EXTRA_BYTES_PER_LED[n.data.nodeType]
    if (extraPerLed) statefulBytes += renderLedCount * extraPerLed
    // The summed-area table's extra row and column beyond one float per LED.
    if (n.data.nodeType === 'TuringField') statefulBytes += (w + h + 1) * 4
    // A blending Palette Bank keeps its working CRGBPalette16 between frames.
    if (n.data.nodeType === 'PaletteBank'
      && paletteBankBlend(n.data.properties as Record<string, unknown>) > 0
      && paletteBankEntries(n.data.properties as Record<string, unknown>).length > 0) statefulBytes += 48
    if (n.data.nodeType === 'Particles') {
      const mode = particleMode((n.data.properties as Record<string, unknown>)?.particleType)
      statefulBytes += particlePoolSize(mode) * PARTICLE_BYTES_PER_SLOT
    }
    if (n.data.nodeType === 'FrameFeedback') {
      const delay = Math.max(1, Math.min(32, Math.round(Number((n.data.properties as Record<string, unknown>)?.delayFrames ?? 2))))
      // Ring buffer stores `delay` previous outputs plus the slot currently
      // being written. It moves to PSRAM with the render buffers.
      feedbackBytes += renderLedCount * 3 * (delay + 1)
    }
  }

  // Palette globals. Codegen declares one shared `paldef_<name>` per distinct
  // named palette a sketch references, plus one `pal_<id>` per palette-building
  // node — resolved the same way cppGenerator's `paletteExpr` does, reading the
  // palette-typed input ports from NODE_LIBRARY rather than restating which
  // nodes consume one. Errs toward over-counting if an emit case declares a
  // palette port it never samples, which is the safe direction for a budget.
  const namedPalettes = new Set<string>()
  let builderPalettes = 0
  const incomingByHandle = new Map<string, StudioEdge>()
  for (const e of edges) {
    if (e.target && e.targetHandle) incomingByHandle.set(`${e.target}:${e.targetHandle}`, e)
  }
  for (const id of reachable) {
    const n = byId.get(id)
    if (!n) continue
    if (PALETTE_BUILDER_TYPES.has(n.data.nodeType)) builderPalettes++
    for (const port of PALETTE_INPUT_PORTS_BY_NODE_TYPE.get(n.data.nodeType) ?? []) {
      const wired = incomingByHandle.get(`${id}:${port}`)
      const src = wired ? byId.get(wired.source) : undefined
      // A builder upstream resolves to its own `pal_<id>`, already counted above.
      if (src && PALETTE_BUILDER_TYPES.has(src.data.nodeType)) continue
      const props = ((src ?? n).data.properties ?? {}) as Record<string, unknown>
      // An unwired port named after its own preset property (Palette Blend's
      // paletteA, Palette Transform's paletteIn) reads that preset, as codegen does.
      const preset = src ? props.palette : (props[port] ?? props.palette)
      namedPalettes.add(String(preset ?? 'rainbow').toLowerCase())
    }
  }
  return { frameBufferBytes, persistentFrameBytes, fieldBufferBytes, persistentFieldBytes, statefulBytes, feedbackBytes, namedPalettes, builderPalettes }
}

/**
 * The node a frame wire feeds into `leds` without a buffer of its own, as
 * cppGenerator's terminal alias decides it: the wire's only reader, and not a
 * type that can keep its pixels.
 */
function terminalAliasSource(
  feed: StudioEdge | undefined, byId: ReadonlyMap<string, StudioNode>, edges: readonly StudioEdge[],
): string | null {
  if (!feed || feed.sourceHandle !== 'frame') return null
  if (PERSISTENT_FRAME_NODE_TYPES.has(String(byId.get(feed.source)?.data.nodeType))) return null
  const consumers = edges.filter((e) => e.source === feed.source && e.sourceHandle === 'frame')
  return consumers.length === 1 ? feed.source : null
}

/** One pattern subgraph priced on its own: what feeds its Group Output. Its
 *  last node draws into `leds` in a show, as it does alone in a sketch. */
function patternAllocations(
  group: { nodes: readonly StudioNode[]; edges: readonly StudioEdge[] },
  dims: { w: number; h: number },
): GraphAllocations {
  const terminals = group.nodes.filter((n) => n.data.nodeType === 'GroupOutput').map((n) => n.id)
  const byId = new Map(group.nodes.map((n) => [n.id, n]))
  const feed = group.edges.find((e) => terminals.includes(e.target) && e.targetHandle === 'frame')
  return graphAllocations(group.nodes, group.edges, reachableFrom(terminals, group.edges), dims,
    terminals.length === 1 ? terminalAliasSource(feed, byId, group.edges) : null)
}

/** What one pattern asks of firmware RAM at a canvas size, split the way a
 *  show sketch places it. */
export interface PatternFirmwareRam {
  /** Stays allocated for as long as the pattern is in the sketch: persistent
   *  frame and field buffers, Frame Feedback history, simulation state and
   *  palette tables. In a Pattern Collection every pattern pays its own. */
  keptBytes: number
  /** Render buffers the pattern only needs while it draws. A collection pools
   *  these at its largest pattern's size, so only the largest one counts. */
  scratchBytes: number
  /** Both together: the pattern running alone in a sketch. */
  totalBytes: number
  /** What stays in internal RAM on a board that keeps render buffers in
   *  PSRAM: simulation state and palette tables. */
  internalWithPsramBytes: number
}

/**
 * The same per-node model the deploy gate prices a Pattern Collection with
 * (`collectionAllocations`), for one pattern at a time, so Pattern Insights
 * and the collection picker cannot drift from it. Like that estimate it does
 * not look inside nested groups, and it leaves out the `leds` array and the
 * show's two transition frames, which belong to the sketch rather than to a
 * pattern.
 */
export function estimatePatternFirmwareRam(
  group: { nodes: readonly StudioNode[]; edges: readonly StudioEdge[] },
  dims: { w: number; h: number },
): PatternFirmwareRam {
  const pattern = patternAllocations(group, dims)
  const keptBytes = pattern.persistentFrameBytes + pattern.persistentFieldBytes
    + pattern.statefulBytes + pattern.feedbackBytes
    + (pattern.namedPalettes.size + pattern.builderPalettes) * PALETTE_BYTES
  const scratchBytes = (pattern.frameBufferBytes - pattern.persistentFrameBytes)
    + (pattern.fieldBufferBytes - pattern.persistentFieldBytes)
  const internalWithPsramBytes = pattern.statefulBytes
    + (pattern.namedPalettes.size + pattern.builderPalettes) * PALETTE_BYTES
  return { keptBytes, scratchBytes, totalBytes: keptBytes + scratchBytes, internalWithPsramBytes }
}

/** The internal-RAM budget a pattern is weighed against: the selected board's
 *  declared graph-allocation budget, the one the deploy gate enforces. */
export interface PatternRamBudget {
  budgetBytes: number
  boardLabel: string
  /** Render buffers go to PSRAM on this build, so they are not in the budget. */
  usesPsram: boolean
}

/** Undefined when no board is chosen or its budget is not declared. */
export function patternRamBudget(nodes: StudioNode[]): PatternRamBudget | undefined {
  const profile = selectedBoardProfile(nodes)
  if (!profile || profile.internalRamBudgetBytes === undefined) return undefined
  return {
    budgetBytes: profile.internalRamBudgetBytes,
    boardLabel: profile.label,
    usesPsram: controllerSettings(nodes).usePsram,
  }
}

/**
 * What the patterns of every reachable Pattern Collection add to a show
 * sketch. Only one pattern renders at a time, so scratch buffers are pooled
 * at the largest pattern's size (showGenerator's `_pool_*`). Persistent
 * buffers, Frame Feedback rings, simulation state and palettes are each
 * pattern's own, so they add up. Two transition frames (`showA`/`showB`) are
 * counted whenever there is a collection, which over-counts a show without
 * transitions by those two frames: the safe direction for a budget.
 */
function collectionAllocations(
  nodes: readonly StudioNode[],
  reachable: ReadonlySet<string>,
  groups: GroupRegistry,
  dims: { w: number; h: number },
): GraphAllocations | null {
  const patternIds = new Set<string>()
  for (const node of nodes) {
    if (node.data.nodeType !== 'PatternCollection' || !reachable.has(node.id)) continue
    const ids = (node.data.properties as Record<string, unknown>)?.patternIds
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') patternIds.add(id)
  }
  const total: GraphAllocations = {
    frameBufferBytes: 0, persistentFrameBytes: 0, fieldBufferBytes: 0, persistentFieldBytes: 0, statefulBytes: 0, feedbackBytes: 0,
    namedPalettes: new Set(), builderPalettes: 0,
  }
  let scratchFrame = 0, scratchField = 0, priced = 0
  for (const id of patternIds) {
    const group = groups[id]
    if (!group) continue
    priced++
    const pattern = patternAllocations(group, dims)
    total.persistentFrameBytes += pattern.persistentFrameBytes
    total.persistentFieldBytes += pattern.persistentFieldBytes
    scratchFrame = Math.max(scratchFrame, pattern.frameBufferBytes - pattern.persistentFrameBytes)
    scratchField = Math.max(scratchField, pattern.fieldBufferBytes - pattern.persistentFieldBytes)
    total.statefulBytes += pattern.statefulBytes
    total.feedbackBytes += pattern.feedbackBytes
    for (const name of pattern.namedPalettes) total.namedPalettes.add(name)
    total.builderPalettes += pattern.builderPalettes
  }
  if (priced === 0) return null
  const transitionFrames = 2 * dims.w * dims.h * 3
  total.frameBufferBytes = total.persistentFrameBytes + scratchFrame + transitionFrames
  total.fieldBufferBytes = total.persistentFieldBytes + scratchField
  return total
}

/**
 * Rough RAM budget for the generated sketch: the physical `leds` array plus
 * every frame/field render buffer reachable from MatrixOutput (unreached
 * nodes get no buffer in codegen, so isolated nodes don't inflate this), plus
 * known-heavy simulation-node state. Operates on the graph passed in (like
 * the rest of this module) — it does not recurse into group subgraphs, except
 * that with `groups` it prices the patterns a reachable Pattern Collection
 * compiles into a show (`collectionAllocations`).
 */
export function estimateFirmwareRam(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups?: GroupRegistry,
): FirmwareRamEstimate | null {
  const outputs = ledDrivingOutputs(nodes)
  const stereoVuMeters = emittedStereoVuMeters(nodes, edges)
  if (outputs.length === 0 && stereoVuMeters.length === 0) return null
  // The canvas the sketch sizes its buffers by. With a long string beside a
  // matrix, the all-native composition (widest by tallest) would price
  // buffers no pass allocates and refuse a graph that fits.
  const { w, h } = renderBufferDims(nodes, edges)
  // Runs wired in parallel off one pin share a single `leds` array, so RAM
  // counts them once — unlike power, which counts every physical run because
  // each one is a real panel on the PSU.
  const controllers = new Set(leadingOutputRoutes(nodes, edges).map((route) => route.id))
  const outputLedCountTotal = outputs
    .filter((output) => controllers.has(output.id))
    .reduce((sum, output) => sum + outputLedCount(output), 0)
  const stereoVuLedCount = stereoVuMeters.reduce((sum, meter) =>
    sum + stereoVuTotalLeds(meter.data.properties as Record<string, unknown>), 0)
  const ledCount = outputLedCountTotal + stereoVuLedCount

  // Only nodes that actually feed the terminal frame get a buffer in the
  // generated sketch — walk backward from MatrixOutput to find them.
  const incomingByTarget = new Map<string, StudioEdge[]>()
  for (const e of edges) {
    const list = incomingByTarget.get(e.target) ?? []
    list.push(e)
    incomingByTarget.set(e.target, list)
  }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const reachable = reachableFrom([...outputs.map((output) => output.id), ...stereoVuMeters.map((meter) => meter.id)], edges)

  // The node feeding a single plain output renders into `leds` rather than
  // owning a buffer that is copied over (cppGenerator's terminal alias), so it
  // is not counted. The conditions are restated here rather than shared,
  // because codegen's own check runs against expression-resolved properties it
  // derives internally; when the two disagree this over-counts by one frame,
  // which is the safe direction for a budget. The compile-check meter remains
  // the authority on actual usage. A node type that can persist is never
  // aliased: whether this one does depends on its variant, so assume it does.
  const aliasedTerminalId = (() => {
    if (outputs.length !== 1) return null
    const output = outputs[0]
    const p = output.data.properties as Record<string, unknown>
    if (outputForm(p) === 'ring' || outputForm(p) === 'corkscrew' || wantsSupersample(p) || renderScaleHalf(p) || usesPositions(p)) return null
    if (outputForm(p) === 'hub75') return null
    if (buildXYTable(w, h, p)) return null
    const source = terminalAliasSource((incomingByTarget.get(output.id) ?? []).find((e) => e.targetHandle === 'frame'), byId, edges)
    // A costly node drawing the same pixels every frame is drawn once into a
    // buffer of its own (frameInvariance.ts); the graph rule can only
    // over-count, since codegen also requires its text to read nothing varying.
    // A show's patterns freeze nothing, so their alias skips this.
    if (source && COSTLY_INVARIANT_NODE_TYPES.has(String(byId.get(source)?.data.nodeType))
      && frameInvariantNodeIds(nodes, edges).has(source)) return null
    return source
  })()

  const dims = { w, h }
  const root = graphAllocations(nodes, edges, reachable, dims, aliasedTerminalId)
  const patterns = groups ? collectionAllocations(nodes, reachable, groups, dims) : null
  const frameBufferBytes = root.frameBufferBytes + (patterns?.frameBufferBytes ?? 0)
  const fieldBufferBytes = root.fieldBufferBytes + (patterns?.fieldBufferBytes ?? 0)
  let statefulBytes = root.statefulBytes + (patterns?.statefulBytes ?? 0)
  const feedbackBytes = root.feedbackBytes + (patterns?.feedbackBytes ?? 0)
  // Each rail keeps its own float history, so the per-LED figure is per rail
  // LED: `stereoVuTotalLeds` is both rails and the constant is one float.
  statefulBytes += stereoVuMeters.reduce((sum, meter) =>
    sum + STEREO_VU_STATE_BYTES
      + stereoVuTotalLeds(meter.data.properties as Record<string, unknown>) * STEREO_VU_HISTORY_BYTES_PER_RAIL_LED, 0)

  // Palette globals. Codegen declares one shared `paldef_<name>` per distinct
  // named palette a sketch references, plus one `pal_<id>` per palette-building
  // node — resolved the same way cppGenerator's `paletteExpr` does, reading the
  // palette-typed input ports from NODE_LIBRARY rather than restating which
  // nodes consume one. Errs toward over-counting if an emit case declares a
  // palette port it never samples, which is the safe direction for a budget.
  const namedPalettes = new Set([...root.namedPalettes, ...(patterns?.namedPalettes ?? [])])
  const builderPalettes = root.builderPalettes + (patterns?.builderPalettes ?? 0)
  const paletteBytes = (namedPalettes.size + builderPalettes) * PALETTE_BYTES

  // Displays are sinks, so they are not in `reachable` and never will be —
  // they are walked *from*, not to. Count them over the whole graph instead.
  const displayBytes = displayRamBytes(nodes, displayDocuments)

  const radioBytes = boardLinkRadioBytes(nodes)

  const ledsArrayBytes = ledCount * 3
  const usesPsram = controllerSettings(nodes).usePsram
  if (!usesPsram) statefulBytes += feedbackBytes
  const psramBytes = usesPsram ? frameBufferBytes + fieldBufferBytes + feedbackBytes : 0
  const internalBytes = ledsArrayBytes + statefulBytes + paletteBytes + displayBytes + radioBytes
    + (usesPsram ? 0 : frameBufferBytes + fieldBufferBytes)

  return { ledCount, ledsArrayBytes, frameBufferBytes, fieldBufferBytes, statefulBytes, paletteBytes, displayBytes, radioBytes, usesPsram, internalBytes, psramBytes }
}

/**
 * The heap the ESP32 Wi-Fi driver takes once ESP-NOW starts it: Espressif's
 * default configuration (ESP-IDF's "Wi-Fi Buffer Usage": ten static RX
 * buffers of 1.6 KB, the dynamic RX and TX buffers, the management queues and
 * the driver's own state), which Arduino-core measurements put at a 40-50 KB
 * fall in free heap on `WiFi.mode(WIFI_STA)`. The top of that range, because a
 * budget errs high. The figure awaits the board-link bench row
 * (docs/plans/bench-backlog.md), which records what a linked render board really pays; replace
 * it with that measurement. See docs/design/multi-board.md#board-links, "Limits".
 */
export const BOARD_LINK_WIFI_DRIVER_RAM_BYTES = 50 * 1024

/**
 * What a board partition pays for its board link's radio. A board already on
 * Wi-Fi (an Art-Net, NTP, Web Remote or clock-sync user that is not on a
 * cable) has the driver up anyway, so the link costs it nothing more; a board
 * on wired Ethernet alone, or on no network, starts the driver for the link.
 */
function boardLinkRadioBytes(nodes: readonly StudioNode[]): number {
  if (!nodes.some((node) => isBoardLinkNodeType(String(node.data.nodeType)))) return 0
  const onWifi = nodes.some(usesNetwork) && !wiredNetworkIn(nodes)
  return onWifi ? 0 : BOARD_LINK_WIFI_DRIVER_RAM_BYTES
}

/**
 * The "worth a heads-up" figure for a board whose exact profile declares no
 * design-allocation budget: a known chip's share of its own SRAM, else a flat
 * 40,000 bytes (`advisoryRamBudget`). Advisory only: only a selected board's
 * declared budget turns the estimate into a hard pre-build verdict. Null when
 * the board has a declared budget, which `findFirmwareRamBudgetIssue` judges.
 */
export function advisoryRamBudgetFor(nodes: StudioNode[], selectedFqbn = ''): AdvisoryRamBudget | null {
  const profile = selectedBoardProfile(nodes)
  if (profile?.internalRamBudgetBytes !== undefined) return null
  return advisoryRamBudget([selectedFqbn, ...(profile?.compatibleFqbns ?? [])].filter(Boolean))
}

/** "~2,048 bytes" below 10 KB, where kilobytes round a small chip's whole RAM away; "~38 KB" above. */
function ramAmount(bytes: number): string {
  return bytes < 10 * 1024 ? `~${Math.round(bytes).toLocaleString('en-US')} bytes` : `~${Math.round(bytes / 1024)} KB`
}

/** The advisory warning's sentence, or null when the estimate is within it. */
function advisoryRamMessage(nodes: StudioNode[], selectedFqbn: string, internalBytes: number): string | null {
  const budget = advisoryRamBudgetFor(nodes, selectedFqbn)
  if (!budget || internalBytes <= budget.bytes) return null
  return budget.sram
    ? `LED and display allocations need ${ramAmount(internalBytes)} of internal RAM, and this board's ${budget.sram.chip} has ${ramAmount(budget.sram.bytes)} in all, which the core and the sketch share`
    : `LED and display allocations need ${ramAmount(internalBytes)} of internal RAM before other framework and network overhead, which is large for many boards`
}

/** Internal-only categories, kept separate so an over-budget verdict can tell
 * the user which part of the design is worth shrinking first. */
export function firmwareRamContributors(estimate: FirmwareRamEstimate): FirmwareRamContributor[] {
  const contributors: FirmwareRamContributor[] = [
    { label: 'display allocations', bytes: estimate.displayBytes },
    { label: 'physical LED array', bytes: estimate.ledsArrayBytes },
    { label: 'simulation state', bytes: estimate.statefulBytes },
    { label: 'palette tables', bytes: estimate.paletteBytes },
    { label: 'board link radio', bytes: estimate.radioBytes },
  ]
  if (!estimate.usesPsram) {
    contributors.push(
      { label: 'frame render buffers', bytes: estimate.frameBufferBytes },
      { label: 'field render buffers', bytes: estimate.fieldBufferBytes },
    )
  }
  return contributors.filter((contributor) => contributor.bytes > 0)
}

/**
 * A hard internal-RAM verdict exists only when the exact selected board has a
 * declared allowance. Profiles without one deliberately retain the historical
 * flat warning: guessing a limit for an unknown/custom board would be worse
 * than asking its compiler for a measurement.
 */
export function findFirmwareRamBudgetIssue(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups?: GroupRegistry,
): FirmwareRamBudgetIssue | null {
  const profile = selectedBoardProfile(nodes)
  const budgetBytes = profile?.internalRamBudgetBytes
  if (!profile || budgetBytes === undefined) return null
  const estimate = estimateFirmwareRam(nodes, edges, displayDocuments, groups)
  if (!estimate || estimate.internalBytes <= budgetBytes) return null
  const largestContributor = firmwareRamContributors(estimate)
    .sort((a, b) => b.bytes - a.bytes)[0]
    ?? { label: 'graph allocations', bytes: estimate.internalBytes }
  const estimatedKb = Math.round(estimate.internalBytes / 1024)
  const budgetKb = Math.round(budgetBytes / 1024)
  const contributorKb = Math.round(largestContributor.bytes / 1024)
  return {
    profile,
    estimate,
    budgetBytes,
    largestContributor,
    message: `Estimated internal RAM (~${estimatedKb} KB) exceeds ${profile.label}'s ~${budgetKb} KB design budget. Largest contributor: ${largestContributor.label} (~${contributorKb} KB).`,
  }
}

/**
 * Pin uses that are a shared GPIO on purpose, as `nodeId:propertyKey` keys.
 *
 * LED outputs wired in parallel share a data pin deliberately — that is what
 * makes them one controller driving two panels — so the mirror's data pin is
 * dropped and the GPIO reads as the single assignment it is. A clocked chipset
 * (APA102, WS2801, HD108) carries its clock down the same cable, so a mirror
 * on the leader's clock pin is the same single assignment and is dropped too;
 * a mirror naming a different clock pin keeps its claim, since that pin is
 * not the shared one. Every other pin on those nodes still collides normally.
 *
 * Shared by both pin-collision walks (`findPinConflicts` for deploy validation,
 * `buildGraphDiagnostics` for the Graph Health drawer). They are separate
 * loops over the same data and have already drifted once: exempting only the
 * first left the drawer still calling a deliberately shared pin an error.
 */
export function deliberatelySharedPinUses(nodes: StudioNode[], edges: StudioEdge[]): Set<string> {
  const routes = outputRoutes(nodes)
  const leaders = outputMirrorLeaders(routes, edges)
  const byId = new Map(routes.map((route) => [route.id, route]))
  const shared = new Set<string>()
  for (const route of routes) {
    const leader = byId.get(leaders.get(route.id) ?? route.id)
    if (!leader || leader.id === route.id) continue
    shared.add(`${route.id}:dataPin`)
    const props = route.node.data.properties as Record<string, unknown>
    const leaderProps = leader.node.data.properties as Record<string, unknown>
    if (SPI_CHIPSETS.has(String(props.chipset ?? 'WS2812B')) && props.clockPin === leaderProps.clockPin) {
      shared.add(`${route.id}:clockPin`)
    }
  }
  return shared
}

/**
 * I2C devices in the graph, paired with the pin uses that place them on a bus.
 *
 * Address collisions need the node as well as its pins, so this is assembled
 * once and handed to the shared checker rather than re-derived by each walk.
 */
function i2cDevices(nodes: StudioNode[]) {
  const uses = collectPinUses(nodes)
  return nodes
    .map((node) => ({
      nodeId: node.id,
      nodeType: node.data.nodeType,
      props: node.data.properties as Record<string, unknown>,
      uses: uses.filter((use) =>
        use.nodeId === node.id && busAssignmentFor(use.nodeType, use.propertyKey).kind === 'i2c'),
    }))
    .filter((device) => device.uses.length > 0)
}

/** The addresses the devices on one SDA/SCL pair answer to, each device's own counted once. */
function i2cBusAddresses(nodes: StudioNode[], sda: number, scl: number, except?: string): Set<number> {
  const role = (use: HardwarePinUse) => (use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)).role
  const used = new Set<number>()
  for (const device of i2cDevices(nodes)) {
    if (device.nodeId === except) continue
    if (device.uses.find((use) => role(use) === 'sda')?.pin !== sda) continue
    if (device.uses.find((use) => role(use) === 'scl')?.pin !== scl) continue
    const address = i2cAddressFor(device.nodeType, device.props)
    if (address !== null) used.add(address)
  }
  return used
}

/**
 * One device in an address clash that its own straps can move to an address
 * nothing on the bus answers to, and that address. Later devices are moved
 * before the first, which is usually the one the rest were wired around.
 */
function freeStrapAddress(nodes: StudioNode[], collision: AddressCollision): { nodeId: string; address: string } | null {
  const used = i2cBusAddresses(nodes, collision.sda, collision.scl)
  const ids = [...new Set(collision.uses.map((use) => use.nodeId))]
  for (const nodeId of [...ids.slice(1), ids[0]]) {
    const node = nodes.find((entry) => entry.id === nodeId)
    if (!node) continue
    const props = node.data.properties as Record<string, unknown>
    const facts = partI2cAddressFacts(node.data.nodeType, props.partId)
    for (const candidate of facts?.addresses ?? []) {
      if (used.has(candidate)) continue
      const address = formatI2cAddress(candidate)
      // Only an address the part's own resolver reads back is offered.
      if (i2cAddressFor(node.data.nodeType, { ...props, i2cAddress: address }) !== candidate) continue
      return { nodeId, address }
    }
  }
  return null
}

/**
 * Whether `address` is still a strap position `nodeId`'s part offers and no
 * other device on its bus answers to: the re-check the Graph Health repair
 * makes before it writes, since the card may be older than the graph.
 */
export function i2cStrapAddressAvailable(nodes: StudioNode[], nodeId: string, address: string): boolean {
  const node = nodes.find((entry) => entry.id === nodeId)
  if (!node) return false
  const props = node.data.properties as Record<string, unknown>
  const value = i2cAddressFor(node.data.nodeType, { ...props, i2cAddress: address })
  if (value === null || value === i2cAddressFor(node.data.nodeType, props)) return false
  if (!partI2cAddressFacts(node.data.nodeType, props.partId)?.addresses.includes(value)) return false
  const device = i2cDevices(nodes).find((entry) => entry.nodeId === nodeId)
  const role = (use: HardwarePinUse) => (use.bus ?? busAssignmentFor(use.nodeType, use.propertyKey)).role
  const sda = device?.uses.find((use) => role(use) === 'sda')?.pin
  const scl = device?.uses.find((use) => role(use) === 'scl')?.pin
  if (sda === undefined || scl === undefined) return false
  return !i2cBusAddresses(nodes, sda, scl, nodeId).has(value)
}

/**
 * Pin faults for deploy validation.
 *
 * Bus-aware since displays made sharing normal: two I2C clients may share SDA
 * and SCL, and two SPI clients may share SCK/MOSI/MISO, so the old "any GPIO
 * claimed twice" rule would have reported correct wiring as broken. What each
 * pin *is* lives in build/pins/busTopology.ts; this function only formats the
 * verdict.
 */
export function findPinConflicts(nodes: StudioNode[], edges: StudioEdge[] = [], selectedFqbn = ''): string[] {
  const shared = deliberatelySharedPinUses(nodes, edges)
  const uses = collectPinUses(nodes, selectedFqbn)
  const conflicts = findPinCollisions(uses, shared).map(pinCollisionMessage)
  const addresses = findI2cAddressCollisions(i2cDevices(nodes))
    .filter((collision) => collision.uses.some((use) => use.nodeType !== 'DistanceInput'))
    .map(addressCollisionMessage)
  return [...conflicts, ...addresses].sort()
}

/**
 * Parallel runs share one array, so the leader's length is the one that reaches
 * the wire and a shorter run lights only the first part of it.
 *
 * A **warning**, not an error, because uneven parallel runs are a real build:
 * eight strips forming a star with four of them half length is exactly this
 * shape, and taking a prefix is what the designer wants there. Worth saying out
 * loud — it is also what an accidental size typo looks like — but never worth
 * blocking an upload over, so the copy describes the behaviour rather than
 * demanding a fix.
 */
export function findMirroredOutputMismatches(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  const routes = outputRoutes(nodes)
  const leaders = outputMirrorLeaders(routes, edges)
  const byId = new Map(routes.map((route) => [route.id, route]))
  const issues: string[] = []
  for (const route of routes) {
    const leaderId = leaders.get(route.id)
    if (!leaderId || leaderId === route.id) continue
    const leader = byId.get(leaderId)
    if (!leader) continue
    const mine = outputLedTotal(route.node.data.properties as Record<string, unknown>)
    const theirs = outputLedTotal(leader.node.data.properties as Record<string, unknown>)
    if (mine !== theirs) {
      const shorter = mine < theirs ? route.label : leader.label
      issues.push(`${route.label} (${mine} LEDs) and ${leader.label} (${theirs} LEDs) are wired in parallel on GPIO ${route.dataPin}, so both carry the same data and ${shorter} lights only the first ${Math.min(mine, theirs)} pixels of it. Intended for uneven runs; match their lengths or split the pin if it is not.`)
    }
  }
  return issues.sort()
}

export function isValidPinNumber(pin: number): boolean {
  return Number.isInteger(pin) && pin >= 0 && pin <= MAX_PIN_NUMBER
}

export function findPinRangeWarnings(nodes: StudioNode[]): string[] {
  const warnings = collectPinUses(nodes)
    .filter((use) => !isValidPinNumber(use.pin))
    .map((use) => use.pin === -1
      ? `${use.label} has no GPIO assigned yet, so it does nothing on the board. Pick one in its hardware panel.`
      : `${use.label} is set to ${use.pin}, which isn't a valid Arduino pin number (expected a whole number from 0–${MAX_PIN_NUMBER})`)
  return warnings.sort()
}

export interface BoardPinCompatibility {
  errors: string[]
  warnings: string[]
}

/**
 * Problems with the project's own custom board definition.
 *
 * A definition or GPIO-map problem blocks firmware: an unreadable or
 * unsupported map has no trustworthy pins, and the board never falls back to
 * another one. An unresolved default I2C pair or controller power method is a
 * warning: generated pin numbers stay as assigned, existing parts on missing
 * pads are reported by the exact-board check, and power belongs to the
 * electrical plan.
 */
export function findCustomBoardIssues(nodes: StudioNode[]): BoardPinCompatibility {
  const resolution = selectedBoardResolution(nodes)
  if (resolution.kind !== 'custom') return { errors: [], warnings: [] }
  const message = (text: string) => `Custom board: ${text}`
  return {
    errors: resolution.issues
      .filter((issue) => issue.scope === 'definition' || issue.scope === 'gpio')
      .map((issue) => message(issue.message)),
    warnings: resolution.issues
      .filter((issue) => issue.scope === 'i2c' || issue.scope === 'power')
      .map((issue) => message(issue.message)),
  }
}

/** The exact board a Board node names, stock or custom, if it resolves. */
export function selectedBoardProfile(nodes: StudioNode[]): PhysicalBoardProfile | undefined {
  return selectedPhysicalBoardProfile(nodes)
}

function endSentence(text = ''): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * Pin checks the FQBN cannot make.
 *
 * `findBoardPinCompatibility` above validates against the *chip*, which is why
 * a Seeed XIAO and an ESP32-S3-DevKitC-1 look identical to it — both are
 * `esp32:esp32:esp32s3`. The XIAO reaches GPIO39-42 only through underside
 * pads, so a microphone on GPIO39 passes every chip-level rule and still
 * cannot be wired. The Board node's profile is the only thing that knows.
 *
 * Silent when no Board node is present, when its profile carries no safety
 * data, or when a pin's standing is `unknown` — an allowlist is not exhaustive,
 * so absence is not evidence against a pin. The one exception is a pin the
 * board's physical pin map has no pad for as well (`boardLacksPad`): two
 * reviewed records agreeing it is not there is the Build Diagram's NOT ON
 * BOARD, and the upload gate must say the same.
 *
 * And silent for a board's own fitted hardware. A CYD's panel pins are
 * reserved *for* the panel, not denied *to* it: reporting them would make
 * every graph on that board unbuildable over wiring nobody chose and nobody
 * can change. `integratedPinsFor` is the same question `pinRetarget.ownedNow`
 * asks before every other rule, asked here rather than answered a second way.
 */
export function findExactBoardPinIssues(nodes: StudioNode[]): BoardPinCompatibility {
  return pinFindingMessages(exactBoardPinFindings(nodes))
}

/**
 * One pin check's verdict on one pin use, with the use it is about.
 *
 * The cards and repairs are built from these fields, never by matching a
 * part's label against the start of the message: two parts whose labels share
 * a prefix ("Button" and "Button 2") made "Move to a free pin" move the wrong
 * one.
 */
export interface BoardPinFinding {
  message: string
  nodeId: string
  propertyKey: string
  pin: number
  /** The pin is the board's own SDA/SCL default or another pin the board, not the part, owns. */
  boardDefault: boolean
}

export interface BoardPinFindings {
  errors: BoardPinFinding[]
  warnings: BoardPinFinding[]
}

function pinFindingMessages(findings: BoardPinFindings): BoardPinCompatibility {
  return {
    errors: findings.errors.map((finding) => finding.message),
    warnings: findings.warnings.map((finding) => finding.message),
  }
}

function pinFinding(use: HardwarePinUse, message: string): BoardPinFinding {
  return { message, nodeId: use.nodeId, propertyKey: use.propertyKey, pin: use.pin, boardDefault: use.boardDefault === true }
}

const byMessage = (a: BoardPinFinding, b: BoardPinFinding) => (a.message < b.message ? -1 : a.message > b.message ? 1 : 0)

/** `findExactBoardPinIssues`, with the pin use each finding is about. */
export function exactBoardPinFindings(nodes: StudioNode[]): BoardPinFindings {
  const profile = selectedBoardProfile(nodes)
  const errors: BoardPinFinding[] = []
  const warnings: BoardPinFinding[] = []
  if (!profile?.pinSafety) return { errors, warnings }
  const isOwnFittedPin = ownFittedPinTest(nodes, profile.id)
  const uses = collectPinUses(nodes)
  // A part left on a reserved pin after a board change is there because the
  // allocator had nowhere to move it. Saying so turns "pick another pin" into
  // the real repair when there is no other pin to pick.
  const spare = boardSparePins(profile, new Set(uses.map((use) => use.pin)))
  const full = spare !== null && spare.length === 0
    ? ` The ${profile.label} has no spare pin to move it to, so remove a part to free one.`
    : ''
  for (const use of uses) {
    if (!isValidPinNumber(use.pin)) continue
    if (isOwnFittedPin(use.nodeId, use.propertyKey, use.pin)) continue
    const verdict = boardPinVerdict(profile, use.pin)
    if (verdict.standing === 'reserved') {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which isn't available on a ${profile.label}: ${full ? endSentence(verdict.reason) + full : verdict.reason}`))
    } else if (verdict.standing === 'caution') {
      warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin} on a ${profile.label}: ${verdict.reason}`))
    } else if (boardLacksPad(profile, use.pin)) {
      // The chip has the pin but this board's pin map shows no header or pad
      // for it, which the Build Diagram draws as NOT ON BOARD. A warning, not
      // a blocker: several maps are still missing real pins (Teensy bottom
      // pads, Pro Micro, Nucleo-144 morpho, Grand Central), so the map may be
      // what is wrong. Reported, never rewritten: a saved project keeps its pin.
      warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which the ${profile.label} pin map does not show as a header pin or pad. Check the board before wiring it.`))
    }
  }
  return { errors, warnings }
}

/** Checks every generated pin role against the selected board's Arduino pin
 * table. Custom boards without a table keep the numeric-only fallback. */
/**
 * Whether a pin use is a board's own fitted wiring on `profileId`. Neither the
 * exact profile nor the chip table may report one: there is no other pin to
 * choose, so a caveat on it can only be read as a repair nobody can make.
 */
function ownFittedPinTest(nodes: StudioNode[], profileId: string | undefined) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return (nodeId: string, propertyKey: string, pin: number): boolean => {
    const node = byId.get(nodeId)
    if (!node || !profileId) return false
    const fitted = integratedPinsFor(
      String(node.data.nodeType),
      node.data.properties as Record<string, unknown>,
      profileId,
    )
    return fitted?.[propertyKey] === pin
  }
}

export function findBoardPinCompatibility(nodes: StudioNode[], selectedFqbn: string): BoardPinCompatibility {
  return pinFindingMessages(boardPinCompatibilityFindings(nodes, selectedFqbn))
}

/** `findBoardPinCompatibility`, with the pin use each finding is about. */
export function boardPinCompatibilityFindings(nodes: StudioNode[], selectedFqbn: string): BoardPinFindings {
  const profile = selectedBoardProfile(nodes)
  const gpio = profile
    ? boardPinTable(profile, selectedFqbn)
    : (selectedFqbn ? boardGpioInfo(selectedFqbn) : undefined)
  if (!gpio) return { errors: [], warnings: [] }
  const errors: BoardPinFinding[] = []
  const warnings: BoardPinFinding[] = []
  const isOwnFittedPin = ownFittedPinTest(nodes, profile?.id)
  // An ADC2 pin is only a problem for an analog read while the radio is up.
  const radio = wifiRadioUsedIn(nodes)
  for (const use of collectPinUses(nodes)) {
    if (!isValidPinNumber(use.pin) || !use.requirement) continue
    if (isOwnFittedPin(use.nodeId, use.propertyKey, use.pin)) continue
    // A part left on the board's audited SDA/SCL pair (`boardI2cDefaults.ts`)
    // is on pads the board itself documents for I2C; that record wins over the
    // chip table the way it wins over imported pin data. A pair the user moved
    // is checked like any other output line.
    if (use.boardDefault && busAssignmentFor(use.nodeType, use.propertyKey).kind === 'i2c') continue
    // A pin the chip offers but the exact board reserves is
    // `findExactBoardPinIssues`' error, in the board's own words.
    // `boardPinTable` withdraws it so the picker stops offering it; reporting
    // that withdrawal here as well would say it twice.
    if (profile && boardPinVerdict(profile, use.pin).standing === 'reserved'
      && !boardGpioInfo(selectedFqbn)?.caution.some((pin) => pin.pin === use.pin)) continue
    // Likewise a pin the board has no pad for, unless the chip itself cannot
    // use it (an ESP32's flash lines): that stays an error here, or the
    // no-pad warning would be all that stood before a build that fails.
    if (boardLacksPad(profile, use.pin)
      && !boardGpioInfo(selectedFqbn)?.caution.some((pin) => pin.pin === use.pin)) continue
    const unavailable = gpio.caution.find((pin) => pin.pin === use.pin)
    if (unavailable) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which is unavailable on the selected board: ${unavailable.note}`))
      continue
    }
    const pin = gpio.recommended.find((candidate) => candidate.pin === use.pin)
    if (!pin) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which isn't listed as a usable pin on the selected board`))
      continue
    }
    if (!pinSupports(pin, use.requirement.capability)) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which doesn't support ${capabilityLabel(use.requirement.capability)} on the selected board`))
      continue
    }
    if (use.requirement.pullup && !pinSupports(pin, 'pullup')) {
      errors.push(pinFinding(use, `${use.label} uses pin ${use.pin}, which has no internal pull-up on the selected board`))
      continue
    }
    const warning = pinWarningForCapability(pin, use.requirement.capability, { wifiRadio: radio })
    if (warning) warnings.push(pinFinding(use, `${use.label} uses pin ${use.pin}: ${warning}`))
  }
  return { errors: errors.sort(byMessage), warnings: warnings.sort(byMessage) }
}

export { wifiRadioUsedIn }

export function findMatrixLayoutErrors(nodes: StudioNode[]): string[] {
  return nodes.filter((node) => node.data.nodeType === 'MatrixOutput').flatMap((output, index) => {
    const props = output.data.properties as Record<string, unknown>
    // Strings, rings, and corkscrews have dedicated chain/shape geometry. A
    // stale matrix layout in a migrated node is not part of their output path.
    if (isLinearForm(outputForm(props))) return []
    const width = Math.max(0, Math.round(Number(props.width ?? 0)))
    const height = Math.max(0, Math.round(Number(props.height ?? 0)))
    const base = String(output.data.label ?? output.data.nodeType)
    const label = nodes.filter((node) => node.data.nodeType === 'MatrixOutput').length > 1 ? `${base} ${index + 1}` : base
    return validateMatrixLayout(width, height, props).map((message) => `${label}: ${message}`)
  })
}

/** A one-wire extender cannot carry a separate clock line or a HUB75 ribbon. */
/**
 * What an SD Video node needs before its sketch can play anything.
 *
 * Only nodes that feed an output count: a parked one emits nothing. The clip and
 * the card are both physical facts the sketch cannot invent, and the SD library
 * is the ESP32 core's. A music-sync or show build carries its own SD mount on
 * the same bus, so the two cannot share it.
 */
export function findSdVideoErrors(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = '', groups: GroupRegistry = {}): string[] {
  const hasVideo = (graphNodes: StudioNode[]) => graphNodes.some((node) => node.data.nodeType === 'SDVideo')
  if (!hasVideo(nodes) && (!nodes.some((node) => ['Group', 'PatternCollection'].includes(node.data.nodeType))
    || !Object.values(groups).some((group) => hasVideo(group.nodes)))) return []
  const used: StudioNode[] = []
  const visited = new Set<string>()
  const visit = (graphNodes: StudioNode[], graphEdges: StudioEdge[], sinkType: string) => {
    const flat = expandGroups(graphNodes, graphEdges, groups)
    const upstream = new Map<string, string[]>()
    for (const edge of flat.edges) upstream.set(edge.target, [...(upstream.get(edge.target) ?? []), edge.source])
    const live = new Set<string>()
    const stack = flat.nodes.filter((node) => node.data.nodeType === sinkType).map((node) => node.id)
    while (stack.length) {
      const id = stack.pop()!
      if (live.has(id)) continue
      live.add(id)
      stack.push(...(upstream.get(id) ?? []))
    }
    for (const node of flat.nodes.filter((entry) => live.has(entry.id))) {
      if (node.data.nodeType === 'SDVideo') used.push(node)
      if (node.data.nodeType !== 'PatternCollection') continue
      const ids = node.data.properties.patternIds
      if (!Array.isArray(ids)) continue
      for (const id of ids) {
        if (typeof id !== 'string' || visited.has(id) || !groups[id]) continue
        visited.add(id)
        visit(groups[id].nodes, groups[id].edges, 'GroupOutput')
      }
    }
  }
  visit(nodes, edges, 'MatrixOutput')
  if (used.length === 0) return []
  const name = (node: StudioNode) => String(node.data.label ?? 'SD Video')
  const errors: string[] = []
  for (const node of used) {
    if (!asSdVideoClip((node.data.properties as Record<string, unknown>).clip)) {
      errors.push(`${name(node)} has no clip. Drop a video on the node to import it.`)
    }
  }
  if (!nodes.some((node) => node.data.nodeType === 'SDCard')) {
    errors.push('SD Video reads its clip from an SD card. Add an SD Card part to the bench.')
  }
  if (selectedFqbn && !selectedFqbn.startsWith('esp32:')) {
    errors.push('SD Video needs an ESP32-family board, because the generated sketch reads the card with the ESP32 SD library.')
  }
  if (resolveBuildMode(nodes, edges).mode !== 'sketch') {
    errors.push('SD Video plays in a normal sketch, not in a Music Player or show build, which mount the SD card themselves.')
  }
  return errors
}

export function findPixelDataExtenderErrors(nodes: StudioNode[]): string[] {
  return nodes
    .filter((node) => node.data.nodeType === 'MatrixOutput')
    .flatMap((node) => {
      const props = node.data.properties as Record<string, unknown>
      if (!usesDataLink(props)
        || pixelDataExtenderSupports(props, CLOCKLESS_CHIPSET_OPTIONS)) return []
      const label = nodeLabel(node)
      const chipset = outputForm(props) === 'hub75'
        ? 'HUB75 signal ribbon'
        : `${String(props.chipset ?? 'this chipset')} data and clock lines`
      return [`${label}: ${dataLinkLabel(dataLinkPartId(props))} carries one asynchronous pixel-data line, not ${chipset}. Set data link to Direct, or choose a one-wire clockless chipset.`]
    })
}

/**
 * What a music-sync show needs on the bench before it can be built.
 *
 * The player is a whole firmware for a whole board: it reads the card, decodes
 * the song, turns it into sound, and drives the LEDs. Every one of those is a
 * physical thing, and every one of them has to be named — until this existed
 * the generator filled the gaps by scanning and defaulting, so the LED output
 * was whichever MatrixOutput came first in the node array (or a hardcoded 16x16
 * WS2812B on GPIO18 when there was none), and the audio path was inferred from
 * whatever the board could theoretically do. A board flashed from those
 * assumptions lights nothing, plays nothing, and explains neither.
 *
 * The bench is also how the player will learn to talk to parts it does not know
 * about yet: an audio module is a declared part with a model, so a new one is a
 * new entry in the catalogue rather than a new guess here.
 *
 * Reported per missing piece rather than as one "show is incomplete", because
 * each one is a different thing to go and do.
 */
/**
 * The most patterns one sketch can hold. The show and SD-player generators
 * keep their pattern cursors in `uint8_t` and draw with `random8(PATTERN_COUNT)`,
 * whose limit is a byte, so a 256th pattern wraps the cursor to 0 and the
 * collection past that point is never reached. Refused here, before the gate,
 * rather than widened in firmware, since a show that long is not a build
 * anyone has made and the cursors are shared by every pattern engine.
 */
export const MAX_FIRMWARE_PATTERNS = 255

/** Collections a pattern engine would compile, with more patterns than its cursors address. */
function oversizedPatternCollections(nodes: StudioNode[], edges: StudioEdge[]): { collection: StudioNode; count: number }[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const seen = new Set<string>()
  const found: { collection: StudioNode; count: number }[] = []
  for (const edge of edges) {
    if (String(edge.targetHandle ?? '') !== 'patternset' || seen.has(String(edge.source))) continue
    const collection = byId.get(String(edge.source))
    if (!collection || collection.data.nodeType !== 'PatternCollection') continue
    seen.add(collection.id)
    const ids = (collection.data.properties as Record<string, unknown>).patternIds
    const count = Array.isArray(ids) ? ids.length : 0
    if (count > MAX_FIRMWARE_PATTERNS) found.push({ collection, count })
  }
  return found
}

export function findPatternCountErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return oversizedPatternCollections(nodes, edges).map(({ collection, count }) =>
    `${nodeLabel(collection)} holds ${count} patterns, but a sketch can play at most ${MAX_FIRMWARE_PATTERNS} — remove ${count - MAX_FIRMWARE_PATTERNS} or split the show across collections`)
}

export function findShowRequirementErrors(
  nodes: StudioNode[], edges: StudioEdge[],
): string[] {
  const generator = relevantPerformanceGenerator(nodes, edges)
  if (!generator) return []
  const errors: string[] = []

  const { reached, problem } = resolveShowTarget(nodes, edges, generator.id)
  if (problem === 'unconnected') {
    errors.push('Performance Generator is not sending its show anywhere — wire its Show output into an LED output, so the player knows which hardware to drive')
  } else if (problem === 'ambiguous') {
    errors.push(`Performance Generator drives ${reached.length} LED outputs — the SD player runs one. Disconnect all but the output the show plays on.`)
  }

  // The card is the whole point: the player streams the song and the .show file
  // off it at runtime. Without one there is nothing to play and no player to
  // build, and the graph would fall through to an ordinary sketch — which has
  // no case for this node, so the LEDs would simply stay dark.
  if (!nodes.some((node) => node.data.nodeType === 'SDCard')) {
    errors.push('The music show has no SD Card — add one on the Hardware tab, since the player reads the song and the timed show file from the card at runtime')
  }

  // Nothing on the bench turns the decoded song into sound. The board's own
  // pins are not an answer: an I2S amplifier, an I2S DAC and an analog amp are
  // three different parts, wired three different ways, and the player has to
  // emit code for the one that is actually there. Inferring it from what the
  // board *could* do meant a graph with no audio module at all still generated
  // a confident I2S sketch (or a DAC one) for hardware nobody had described.
  // A power amplifier with nothing feeding it is powerAmplifierFeedIssues'
  // error, which a show build raises on every board.
  if (!hasAudioOutputStage(nodes)) {
    errors.push('The music show has nothing to play the song through — add an Amplifier on the Hardware tab (a MAX98357A drives a speaker directly; a PCM5102A or UDA1334A DAC feeds a power amplifier or powered speakers)')
  }

  return errors
}

/**
 * The incomplete or selected performance path diagnostics should describe.
 * A wholly disconnected engine is ordinary unused canvas content, while a
 * different SD engine selected by the shared build plan owns the build and
 * must not inherit errors from a stray Performance Generator.
 */
function relevantPerformanceGenerator(
  nodes: StudioNode[], edges: StudioEdge[],
): StudioNode | null {
  const build = resolveBuildMode(nodes, edges)
  if (build.mode === 'player') {
    return build.engineKind === 'performance-show' ? build.engine : null
  }
  return nodes.find((node) => node.data.nodeType === 'PerformanceGenerator'
    && edges.some((edge) => edge.source === node.id || edge.target === node.id)) ?? null
}

/** Music Player whose completeness is relevant to this graph/build. */
function relevantMusicPlayer(nodes: StudioNode[], edges: StudioEdge[]): StudioNode | null {
  const build = resolveBuildMode(nodes, edges)
  if (build.mode === 'player') {
    return build.engineKind === 'music-player' ? build.engine : null
  }
  return nodes.find((node) => node.data.nodeType === 'PatternMaster'
    && edges.some((edge) => edge.source === node.id || edge.target === node.id)) ?? null
}

export interface Hub75ConfigIssue {
  nodeId: string
  label: string
  message: string
}

// HUB75 is a deliberately single-route output family: if a board is driving a
// HUB75 panel, this project does not also support an addressable-strip output
// on that same board. Supersampling is still unsupported too. Layout is either
// 'matrix' (one panel) or 'panels' (a single-row or folded 2D chain). Per-
// panel rotation is now supported by a generated coordinate remap layered on
// top of the DMA library's own chain routing, with one remaining shape guard:
// 90°/270° quarter-turns only make sense when each panel tile is square,
// because the library's panel resolution is fixed per chain.
// Block every other combination rather than silently generating a broken
// sketch.
//
// All five sketch generators that share these hardware helpers now have real
// HUB75 support (generateCpp, generateWiringDiagnosticSketch,
// generateStreamReceiverSketch, generateShowSketch, and
// playerSketchGenerator), so this gate only needs to cover config shapes
// none of them can emit yet (mixed-output HUB75, unsupported layout, non-
// square quarter-turns, supersample) — not which generator a given graph would
// reach.
// What the output physically is comes from the part on the bench, so the way
// out of a HUB75 limit is a different part, not a chipset setting.
const HUB75_REPLACE_PANEL = 'replace the panel with an addressable LED matrix on the Hardware tab'

export function findHub75ConfigIssues(nodes: StudioNode[]): Hub75ConfigIssue[] {
  const issues: Hub75ConfigIssue[] = []
  const matrixOutputs = nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
  const singleOutput = matrixOutputs.length === 1
  matrixOutputs.forEach((output, index) => {
    const props = output.data.properties as Record<string, unknown>
    if (outputForm(props) !== 'hub75') return
    const base = String(output.data.label ?? output.data.nodeType)
    const label = matrixOutputs.length > 1 ? `${base} ${index + 1}` : base
    if (!singleOutput) {
      issues.push({
        nodeId: output.id, label,
        message: `${label}: a HUB75 panel supports only one LED output route — remove the other output route(s), or ${HUB75_REPLACE_PANEL}.`,
      })
      return
    }
    const layout = String(props.layout ?? 'matrix')
    if (layout === 'panels') {
      const tilesY = Math.max(1, Math.round(Number(props.tilesY ?? 1)))
      const tilesX = Math.max(1, Math.round(Number(props.tilesX ?? 1)))
      const width = Math.max(0, Math.round(Number(props.width ?? 0)))
      const height = Math.max(0, Math.round(Number(props.height ?? 0)))
      const tileW = width % tilesX === 0 ? width / tilesX : 0
      const tileH = height % tilesY === 0 ? height / tilesY : 0
      const quarterTurn = Array.from({ length: tilesX * tilesY }, (_, i) => tileRotationAt(props, i)).some((r) => r === 90 || r === 270)
      if (quarterTurn && tileW > 0 && tileH > 0 && tileW !== tileH) {
        issues.push({
          nodeId: output.id, label,
          message: `${label}: a HUB75 chain supports 90°/270° per-panel rotation only when each panel tile is square — use square panel tiles, change those panels to 0°/180°, or ${HUB75_REPLACE_PANEL}.`,
        })
        return
      }
    } else if (layout !== 'matrix') {
      issues.push({
        nodeId: output.id, label,
        message: `${label}: a HUB75 panel supports only the Matrix layout or a Panels chain so far — switch layout to Matrix or Panels, or ${HUB75_REPLACE_PANEL}.`,
      })
      return
    }
    if (wantsSupersample(props)) {
      issues.push({
        nodeId: output.id, label,
        message: `${label}: a HUB75 panel doesn't support supersampling yet — set Render resolution to Full, or ${HUB75_REPLACE_PANEL}.`,
      })
    }
  })
  return issues
}

export function findHub75ConfigErrors(nodes: StudioNode[]): string[] {
  return findHub75ConfigIssues(nodes).map((issue) => issue.message)
}

/** Validate the narrower shape required by the dedicated HUB75 2D topology
 *  wiring test. Normal HUB75 output also supports one panel and one horizontal
 *  row; the topology pattern is intentionally limited to folded grids because
 *  its job is to expose row folds, panel-chain serpentine order, and per-tile
 *  mounting rotation. Kept separate from build validation so a perfectly
 *  valid single-panel project is never diagnosed as unhealthy merely because
 *  this optional hardware test does not apply to it. */
export function findHub75TopologyDiagnosticErrors(nodes: StudioNode[], outputNodeId?: string): string[] {
  const output = nodes.find((node) => node.id === outputNodeId && node.data.nodeType === 'MatrixOutput')
    ?? nodes.find((node) => node.data.nodeType === 'MatrixOutput')
  if (!output) return ['Add an LED output before flashing the HUB75 2D topology test.']

  const props = output.data.properties as Record<string, unknown>
  if (outputForm(props) !== 'hub75') {
    return ['Set the LED output form to HUB75 Panel to use the 2D panel-topology test.']
  }

  const configIssue = findHub75ConfigIssues(nodes).find((issue) => issue.nodeId === output.id)
  if (configIssue) return [configIssue.message]
  if (String(props.layout ?? 'matrix') !== 'panels') {
    return ['Set the LED output layout to Panels to use the HUB75 2D panel-topology test.']
  }

  const width = Math.max(0, Math.round(Number(props.width ?? 0)))
  const height = Math.max(0, Math.round(Number(props.height ?? 0)))
  const layoutErrors = validateMatrixLayout(width, height, props)
  if (layoutErrors.length > 0) return layoutErrors.map((message) => `${String(output.data.label ?? 'LED output')}: ${message}`)

  const tilesY = Math.max(1, Math.round(Number(props.tilesY ?? 1)))
  if (tilesY < 2) {
    return ['Set Panels Y to at least 2; the dedicated topology test is for folded 2D HUB75 grids.']
  }
  return []
}

export function findBoardCompatibilityErrors(nodes: StudioNode[], selectedFqbn: string): string[] {
  const errors: string[] = []
  if (selectedFqbn) {
    // One message per module on the graph, not per node: the board refuses
    // them all for the same reason, and naming the module is what tells a
    // reader the fault is the board rather than the microphone they wired.
    // Asked per module, because one module (the SPH0645) is refused on boards
    // that take the others.
    const refused = new Set(nodes
      .filter((node) => node.data.nodeType === 'MicInput')
      .map((node) => (node.data.properties as Record<string, unknown>).partId)
      .filter((partId) => !micSupportedForBoard(selectedFqbn, partId))
      .map((partId) => micUnsupportedMessage(partId)))
    errors.push(...refused)
  }
  if (selectedFqbn && nodes.some((node) => node.data.nodeType === 'LineInput') && !selectedFqbn.startsWith('esp32:esp32:esp32s3')) {
    errors.push('PCM1802 line-in firmware currently requires an ESP32-S3 board so Studio can generate its synchronized MCLK/BCLK/LRCLK receive path')
  }
  if (selectedFqbn && nodes.some((node) => node.data.nodeType === 'CoolingFanOutput') && !selectedFqbn.startsWith('esp32:')) {
    errors.push('Cooling Fan firmware currently requires an ESP32-family board for its 25 kHz PWM output')
  }
  if (selectedFqbn && nodes.some((node) => node.data.nodeType === 'DFPlayerOutput') && !selectedFqbn.startsWith('esp32:')) {
    errors.push('DFPlayer Mini firmware currently requires an ESP32-family board for its assignable UART')
  }
  if (selectedFqbn && dmx512Inputs(nodes).length > 0 && !selectedFqbn.startsWith('esp32:')) {
    errors.push('DMX512 firmware input requires an ESP32-family board because the generated receiver reads an ESP32 UART')
  }
  // The shared DIN reader opens an ESP32 HardwareSerial on the allocated UART.
  if (selectedFqbn && dinMidiInputs(nodes).length > 0 && !selectedFqbn.startsWith('esp32:')) {
    errors.push('DIN MIDI firmware input requires an ESP32-family board for its hardware UART')
  }
  // The Web Remote and an internet radio Music Player name their board in
  // their own findings (webRemoteValidationIssues, radioPlayerValidationIssues).
  // A cable, from the bench's module or the board's own port, stands in for
  // the radio; `wiredNetworkIn` is the one resolver that knows both.
  if (selectedFqbn && nodes.some((node) => usesNetwork(node) && node.data.nodeType !== WEB_REMOTE_NODE_TYPE && node.data.nodeType !== 'PatternMaster')
    && !wiredNetworkIn(nodes) && !fqbnHasWifi(selectedFqbn)) {
    errors.push('Art-Net, sACN, DDP and NTP time sync require a Wi-Fi-capable ESP32-family board, ESP8266 or Arduino UNO R4 WiFi')
  }
  // Show audio requirements live in findShowRequirementErrors. A power
  // amplifier with nothing to feed it is powerAmplifierFeedIssues'.
  // ESP32-HUB75-MatrixPanel-DMA needs the ESP32/S2/S3 'LCD mode' DMA
  // peripheral; RISC-V ESP32 variants (C3/C6/H2) have no such hardware, per
  // the library's own supported-variants list — confirmed against its README
  // at the vendored tag, not guessed. Every other board family (AVR, RP2040,
  // SAMD, STM32, Teensy, ESP8266, …) is out entirely too.
  if (selectedFqbn && nodes.some((node) =>
    node.data.nodeType === 'MatrixOutput' && outputForm(node.data.properties as Record<string, unknown>) === 'hub75'
  ) && !HUB75_SUPPORTED_FQBNS.has(selectedFqbn)) {
    errors.push('HUB75 output requires a classic ESP32, ESP32-S2, or ESP32-S3 board — the DMA library needs their LCD-mode peripheral, which RISC-V ESP32 variants (C3/C6/H2) and other board families don\'t have')
  }
  errors.push(...findBoardPinCompatibility(nodes, selectedFqbn).errors)
  // Board-exact checks need no FQBN — the Board node names the board directly,
  // and it catches what the chip-level table above cannot.
  errors.push(...findCustomBoardIssues(nodes).errors)
  errors.push(...findExactBoardPinIssues(nodes).errors)
  return errors
}

export function findScalarExpressionErrors(nodes: StudioNode[]): string[] {
  const { w: width, h: height } = compositionDims(nodes)
  const errors: string[] = []

  for (const node of nodes) {
    const props = node.data.properties as Record<string, unknown>
    for (const [key, value] of Object.entries(props)) {
      if (
        typeof value === 'string' &&
        supportsScalarExpression(node.data.nodeType, key) &&
        evaluateScalarExpression(value, width, height) == null
      ) {
        errors.push(`${node.data.label} ${key} has an invalid numeric expression: ${value || '(empty)'}`)
      }
    }
  }
  return errors
}

/** Formula nodes whose source the sandboxed parser rejects. The preview
 *  already renders these blank, but an invalid formula must also block export
 *  and upload: the C++ generator refuses to emit unvalidated source (it falls
 *  back to a blank render), so without this the sketch would silently differ
 *  from what the node claims to do. */
export function findFormulaErrors(nodes: StudioNode[]): string[] {
  const errors: string[] = []
  for (const node of nodes) {
    const valid = formulaValidator(node.data.nodeType)
    if (!valid) continue
    const formula = String((node.data.properties as Record<string, unknown>).formula ?? '')
    if (!valid(formula)) {
      errors.push(`${node.data.label} has an invalid formula: ${formula || '(empty)'}`)
    }
  }
  return errors
}

/** The sandboxed parser a formula node's `formula` must pass, or null for any
 *  other node. Expression is one value a frame, so its vocabulary is smaller. */
function formulaValidator(nodeType: string): ((formula: string) => boolean) | null {
  if (nodeType === 'FormulaPattern') return isNodeFormulaValid
  if (nodeType === 'FieldFormula') return isFieldFormulaValid
  if (nodeType === 'Expression') return isScalarFormulaValid
  return null
}

/**
 * The graph rules that block a build, flash, or export — one list, read by both
 * the deploy UI and `validateGraph`.
 *
 * The deploy popup used to assemble this itself, which is how rules kept going
 * missing from it. `findHub75ConfigErrors` was absent for a while, so Graph
 * Health flagged an unsupported HUB75 shape while Upload stayed clickable.
 * `findScalarExpressionErrors` was the same omission found again: an expression
 * the parser rejects resolves to that property's library default in
 * `resolveNodeNumericProperties`, so the flashed sketch does something other
 * than what the node's own editor says — exactly the divergence
 * `findFormulaErrors` exists to stop.
 *
 * It is every graph rule `validateGraph` calls an error, in one call, so the
 * two cannot disagree. Six classes were exempt when this was extracted —
 * unresolved Audio and Storage capabilities, Stereo VU Meter configuration,
 * display-generator and output-runtime issues, and error-severity show-engine
 * issues — each a "compiles, then the part stays dark" rule that nonetheless
 * left Upload clickable. They are enforced now.
 *
 * Two kinds of rule are deliberately NOT here:
 *
 *   - Graph *shape* (no output, no Frame wired). `validateGraph` reports it as
 *     an error; the deploy UI expresses it per action ("connect a frame to
 *     enable export"), because which port must be wired depends on the action.
 *   - Anything measured rather than derived from the graph: the live
 *     capacity-check overflow, display-asset preparation, and the RAM budget
 *     all come from stores or an async bake, so the popup adds those itself.
 *
 * `displayDocuments` is optional only because most callers have no registry to
 * pass; omitting it when one exists reports a custom screen's bindings as
 * unresolved, so the deploy UI passes its prepared documents.
 */
export function findDeployBlockingErrors(
  nodes: StudioNode[],
  edges: StudioEdge[],
  selectedFqbn = '',
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
): string[] {
  // A Debug node and its wire are a workshop instrument, not project content.
  const live = withoutTransientNodes(nodes, edges)
  if (live.nodes !== nodes) {
    return findDeployBlockingErrors([...live.nodes], [...live.edges], selectedFqbn, displayDocuments, groups)
  }
  // A node this version cannot build is reported once, here, and left out of
  // every other rule: its spec would be a stand-in, so a pin or address error
  // computed from it would blame the wrong thing.
  const unresolved = findUnresolvedPartErrors(nodes, edges)
  if (unresolved.length > 0) {
    // Every build reads a GPIO expander, an external ADC and an I2C multiplexer.
    const live = withoutUnresolved(nodes, edges, { expanderPins: true })
    return [...unresolved, ...findDeployBlockingErrors(live.nodes, live.edges, selectedFqbn, displayDocuments, groups)]
  }
  // Both walks can name the same problem; the display half is the more specific
  // sentence, so it wins and the runtime half is deduped against it (the same
  // order validateGraph and the drawer already use).
  const displayIssues = findDisplayGeneratorIssues(nodes, edges, displayDocuments, groups)
  const runtimeIssues = findOutputRuntimeIssues(nodes, edges, displayDocuments, groups).errors
    .filter((message) => !displayIssues.errors.includes(message))

  return [
    ...findPinConflicts(nodes, edges, selectedFqbn),
    ...findMatrixLayoutErrors(nodes),
    ...findPixelDataExtenderErrors(nodes),
    ...findDataLaneErrors(nodes, edges),
    ...findSdVideoErrors(nodes, edges, selectedFqbn, groups),
    ...findShowRequirementErrors(nodes, edges),
    ...findPatternCountErrors(nodes, edges),
    ...findAudioCapabilityErrors(nodes, edges),
    ...findAudioSourceSwitchIssues(nodes, edges, selectedFqbn).errors,
    ...findRtcModuleErrors(nodes, edges),
    ...findSerialPartErrors(nodes, edges),
    ...findDmxFixtureErrors(nodes, selectedFqbn),
    ...findCollectedPatternErrors(nodes, edges, groups),
    ...findStereoVuMeterErrors(nodes, edges),
    ...findIrRemoteErrors(nodes, edges, selectedFqbn),
    ...findPresenceSensorErrors(nodes, selectedFqbn),
    ...findDfPlayerErrors(nodes),
    ...findProtectedSwitchErrors(nodes, edges, selectedFqbn),
    ...findPwmStripErrors(nodes),
    ...findUartErrors(nodes, selectedFqbn),
    ...findBluetoothPlayerErrors(nodes, edges, selectedFqbn),
    ...findRadioPlayerErrors(nodes, edges, selectedFqbn),
    ...findBuzzerErrors(nodes, selectedFqbn),
    ...findEthernetErrors(nodes, selectedFqbn),
    ...findWebRemoteErrors(nodes, selectedFqbn),
    ...findI2cBusErrors(nodes),
    ...findSpiBusErrors(nodes, edges),
    ...findStepValueErrors(nodes),
    ...findAudioChainErrors(nodes),
    ...findPowerAmplifierFeedErrors(nodes, edges),
    ...findHub75ConfigErrors(nodes),
    ...findScalarExpressionErrors(nodes),
    ...findFormulaErrors(nodes),
    ...findBoardCompatibilityErrors(nodes, selectedFqbn),
    ...findLedDriverErrors(nodes),
    ...directControlCollisionIssues(nodes, edges).map((issue) => `${issue.title}. ${issue.fix}`),
    ...displayIssues.errors,
    ...runtimeIssues,
    ...showEngineIssues(nodes, edges)
      .filter((issue) => issue.severity === 'error')
      .map((issue) => `${issue.title}. ${issue.fix}`),
  ]
}

export type GraphDiagnosticSeverity = 'error' | 'warning'
export type GraphDiagnosticCategory =
  | 'connection'
  | 'expression'
  | 'pins'
  | 'layout'
  | 'preview'
  | 'power'
  | 'memory'
  | 'board'
  | 'show'

/** Said after a panel's name when its screen design gives the Touch node's
 *  Controls nothing to carry; Graph Health keys its disconnect repair on it. */
export const NO_CONTROLS_TO_CARRY = "'s screen design has no transport controls for its Touch node's Controls to carry."

export type GraphDiagnosticAction =
  | 'open-node-library'
  | 'open-led-outputs'
  | 'open-audio-outputs'
  | 'add-audio-node'
  | 'connect-audio'
  | 'choose-board'
  | 'insert-map-range'
  | 'place-touch-control'
  | 'connect-template-controls'
  | 'move-pin'
  | 'move-i2c-pins'
  | 'open-board-settings'
  | 'connect-show-output'
  | 'add-pattern-collection'
  | 'route-controls-to-engine'
  | 'disconnect-touch-controls'
  | 'open-start-gallery'
  | 'lower-frame-rate'
  | 'raise-data-rate'
  | 'split-across-pins'
  | 'set-led-driver'
  | 'renew-board-link-key'
  | 'set-panel-layout'
  | 'add-rtc-module'
  | 'add-bench-part'
  | 'set-power-cap'
  | 'add-power-supply'
  | 'dismiss-supply-prompt'
  | 'set-i2c-address'

/**
 * Everything a repairing action needs to perform what it names.
 *
 * A discriminated union rather than an optional field per repair, so the
 * drawer's one handler stays exhaustive: adding a repair that forgets its
 * branch fails to compile instead of rendering a button that does nothing.
 * Only actions that *perform* something carry one — most diagnostics name a
 * fix the author has to aim themselves.
 */
export type GraphRepair =
  /** The wire to splice a Map Range into, and the domain the target reads. */
  | { kind: 'signal-range'; edgeId: string; outMin: number; outMax: number }
  /** The connected control to put on its screen, and the screen to put it on. */
  | { kind: 'place-touch-control'; displayId: string; widgetId: string }
  /** The panel whose template controls should be wired to its own source. */
  | { kind: 'connect-template-controls'; panelId: string }
  /** A part's pin to move to a free, safe pin on the chosen board. */
  | { kind: 'move-pin'; nodeId: string; propertyKey: string }
  | { kind: 'move-i2c-pins'; boardId?: string }
  /** The show engine to wire into the only LED output there is. */
  | { kind: 'connect-show-output'; engineId: string; outputId: string }
  /** The Audio node on the canvas to wire into a node's empty Audio input. */
  | { kind: 'connect-audio'; audioId: string; targetId: string }
  /** The Music Player to give a new, wired Pattern Collection. */
  | { kind: 'add-pattern-collection'; playerId: string }
  /** A Controls wire into an LED output to move onto the player engine's own
   *  Controls input, which carries the same lamp commands the player obeys. */
  | { kind: 'route-controls-to-engine'; edgeId: string; engineId: string }
  /** A Touch node whose Controls wire carries nothing, because its screen
   *  design has no template-placed controls left to put on it. */
  | { kind: 'disconnect-touch-controls'; touchId: string }
  /** The Board frame rate the wire can keep up with. */
  | { kind: 'set-frame-rate'; frameRate: number; boardId?: string }
  /** A clocked LED output's faster supported clock (`dataRateMhz`). */
  | { kind: 'set-data-rate'; nodeId: string; dataRateMhz: number }
  /** An LED output's chain split into lanes, with free pins for lanes 2..N. */
  | { kind: 'split-across-pins'; nodeId: string; dataLanes: number; lanePins: number[] }
  /** The Board LED driver to choose: a parallel one, or 'auto' to give a peripheral back. */
  | { kind: 'set-led-driver'; ledDriver: LedDriverChoice; boardId?: string }
  /** A board link with no key on this machine: make the project a new link
   *  key (and a link id, when it has none), which every linked board must
   *  then be flashed with. */
  | { kind: 'renew-board-link-key' }
  /** A Display Panel's fixed layout to switch to. */
  | { kind: 'set-panel-layout'; panelId: string; layout: string }
  /** A DS3231 to put on the board's bench, for the Clocks that read one. */
  | { kind: 'add-rtc-module'; boardId?: string }
  /** A DMX transceiver or MIDI interface to put on the board's bench, for the
   *  DMX512 or DIN node that reads it. */
  | { kind: 'add-bench-part'; nodeType: 'DmxTransceiver' | 'MidiInterface'; boardId?: string }
  /** The Board power cap to turn on, or lower, to what the user's supply allows. */
  | { kind: 'set-power-cap'; milliamps: number; boardId?: string }
  /** A Power Supply to put on the board's bench, for the user to rate. */
  | { kind: 'add-power-supply'; boardId?: string }
  /** Hide the "which supply" prompt for this project. */
  | { kind: 'dismiss-supply-prompt' }
  /** A strap address the part offers that nothing else on its I2C bus answers to. */
  | { kind: 'set-i2c-address'; nodeId: string; address: string }

/** One button on a card: what it names, and the repair it performs. */
export interface GraphDiagnosticFix {
  action: GraphDiagnosticAction
  repair?: GraphRepair
}

export interface GraphDiagnostic {
  id: string
  severity: GraphDiagnosticSeverity
  category: GraphDiagnosticCategory
  title: string
  message: string
  fix: string
  /** Every item involved in the issue. Pin diagnostics open their hardware
   *  inspectors; graph diagnostics frame the set and select the first node. */
  nodeIds: string[]
  /** The wires at fault, when the problem is a connection rather than a
   *  node. Locating a card with these frames and lights the wires themselves,
   *  so a problem on one cable is not hunted for across every node it
   *  touches. */
  edgeIds?: string[]
  /** The screen design a card is about, so it can open that screen in the
   *  designer rather than framing the nodes around it. */
  screenDesignId?: string
  nodeLabel?: string
  propertyKey?: string
  action?: GraphDiagnosticAction
  /** Present only on diagnostics whose action performs a repair. */
  repair?: GraphRepair
  /** Further fixes after `action`, each its own button, for advice that has
   *  more than one way out (the wire-time card, `wireTimeAdvice`). */
  moreFixes?: GraphDiagnosticFix[]
}

export interface GraphDiagnosticOptions {
  groups?: GroupRegistry
  displayDocuments?: DisplayDocumentRegistry
  selectedFqbn?: string
  /** Group subgraphs terminate at GroupOutput rather than MatrixOutput. */
  target?: 'matrix' | 'group'
  /** Root hardware catalogue used by Audio nodes inside a nested group. */
  capabilityNodes?: readonly StudioNode[]
  /** The project answered Not now to "Tell the app which supply you have". */
  supplyPromptDismissed?: boolean
}

/**
 * The power cards, all advice: the wiring is sized to the user's supply, so
 * none of these holds an upload. The supply the user has is the basis; a cap
 * below full white is the cap doing its job and is never reported. The cards
 * name no nodes to locate (except a supply): the cap is on the Board.
 */
function supplyDiagnostics(nodes: StudioNode[], options: GraphDiagnosticOptions): GraphDiagnostic[] {
  const power = estimatePowerLoad(nodes, options.selectedFqbn)
  if (!power) return []
  const diagnostics: GraphDiagnostic[] = []
  const board = nodes.find((node) => node.data.nodeType === 'Board')
  const boardId = board?.id
  const amps = (ma: number) => `${Number((ma / 1000).toFixed(ma < 10_000 ? 2 : 1))} A`
  const supply = power.supply
  if (supply && board) {
    const yours = supply.segments.length > 1 ? `your supplies' ${amps(supply.ratingMa)}` : `your ${amps(supply.ratingMa)} supply`
    if (!supply.coversFullWhite && power.configuredMa == null) {
      diagnostics.push({
        id: `${board.id}-supply-uncapped`, severity: 'warning', category: 'power',
        title: 'Your supply cannot run these LEDs at full white',
        message: `Full white needs ${amps(power.worstCaseMa)}, more than ${yours} can give. Bright scenes would overload it: it would sag, reset the board or shut down.`,
        fix: `Turn on the power cap at ${amps(power.defaultCapMa)}, 85% of the supply less the controller. FastLED then dims only the brightest scenes, to about ${supply.brightnessPercent}% brightness.`,
        nodeIds: [], nodeLabel: nodeLabel(board),
        action: 'set-power-cap',
        repair: { kind: 'set-power-cap', milliamps: power.defaultCapMa, ...(boardId ? { boardId } : {}) },
      })
    } else if (power.configuredMa != null && power.configuredMa > supply.capMa && !supply.coversFullWhite) {
      diagnostics.push({
        id: `${board.id}-supply-cap-high`, severity: 'warning', category: 'power',
        title: 'The power cap is above what your supply allows',
        message: `The cap is ${amps(power.configuredMa)}, and ${yours} allows ${amps(supply.capMa)}: 85% of its rating less the controller.`,
        fix: `Lower the cap to ${amps(supply.capMa)} so bright scenes stay inside the supply.`,
        nodeIds: [], nodeLabel: nodeLabel(board),
        action: 'set-power-cap',
        repair: { kind: 'set-power-cap', milliamps: supply.capMa, ...(boardId ? { boardId } : {}) },
      })
    }
  }
  for (const segment of undersizedSegments(supply)) {
    diagnostics.push({
      id: `${segment.nodeId}-segment-undersized`, severity: 'warning', category: 'power',
      title: `${segment.name} is smaller than its LEDs at full white`,
      message: `The LEDs on ${segment.name} draw ${amps(segment.fullWhiteMa)} at full white, and it is rated ${amps(segment.ratingMa)}. The power cap is one figure for the whole board, so it cannot keep this supply inside its rating when its LEDs are the bright ones.`,
      fix: `Use a ${segment.voltage} V ${amps(segment.neededMa)} supply for these LEDs, or move some of them to another supply under Powered by. The wiring is sized for the ${amps(segment.ratingMa)} supply, so it stays safe.`,
      nodeIds: [segment.nodeId], nodeLabel: segment.name,
    })
  }
  // A pack whose LED rail has no output current limit: nothing but the pack's
  // own protection stops a short, so that protection has to be there.
  const pack = nodes.find((node) => node.data.nodeType === 'BatteryPack')
  if (pack) {
    const railLimits = nodes
      .filter((node) => node.data.nodeType === 'PowerConverter')
      .map((node) => powerConverterModuleFor(node.data.properties.partId)?.spec)
      .filter((spec): spec is NonNullable<typeof spec> => !!spec && converterRoles(spec).includes('led-rail'))
      .map((spec) => spec.outputCurrentLimit)
    if (railLimits.length === 0 || railLimits.some((limit) => limit !== 'fixed')) {
      diagnostics.push({
        id: `${pack.id}-battery-unlimited`, severity: 'warning', category: 'power',
        title: 'Nothing limits the LED current from the battery',
        message: 'The pack feeds the LEDs directly or through a converter with no output current limit, so the wiring is sized for full white and only the pack protection stops a short.',
        fix: 'Keep a protection board (BMS) with a low-voltage cutoff on the pack, rated for the full-white draw, as the Build Diagram shows.',
        nodeIds: [pack.id], nodeLabel: nodeLabel(pack),
      })
    }
  }
  // Nothing on the power path at all: ask which supply the user has, once,
  // when the LEDs need more than a USB port or a phone charger gives.
  const hasPowerPath = nodes.some((node) => POWER_PATH_NODE_TYPES.has(node.data.nodeType))
  if (!hasPowerPath && !options.supplyPromptDismissed && board && power.worstCaseMa >= POWER_WARN_MA) {
    diagnostics.push({
      id: 'supply-prompt', severity: 'warning', category: 'power',
      title: 'Tell the app which supply you have',
      message: `Full white needs ${amps(power.worstCaseMa)}. The Build Diagram suggests a ${amps(power.requiredSupplyMa)} supply; with your own supply entered, the wiring, fuses and power cap follow it instead.`,
      fix: 'Add a Power Supply and type the volts and amps off its label.',
      nodeIds: [], nodeLabel: nodeLabel(board),
      action: 'add-power-supply',
      repair: { kind: 'add-power-supply', ...(boardId ? { boardId } : {}) },
      moreFixes: [{ action: 'dismiss-supply-prompt', repair: { kind: 'dismiss-supply-prompt' } }],
    })
  }
  return diagnostics
}

const POWER_WARN_MA = 5_000
const POWER_PATH_NODE_TYPES: ReadonlySet<string> = new Set(['PowerSupply', 'PowerConverter', 'PdTriggerSource', 'BatteryPack', 'BatteryModule'])

function nodeLabel(node: StudioNode): string {
  return String(node.data.label ?? node.data.nodeType)
}

function validationIssueMessage(issue: GraphDiagnostic): string {
  return `${issue.title}: ${issue.message} — ${issue.fix}`
}

function irRemoteValidationIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  selectedFqbn: string,
): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const receivers = nodes.filter((node) => node.data.nodeType === 'IRRemoteInput')
  if (receivers.length > 1) {
    issues.push({
      id: 'ir-remote-count', severity: 'error', category: 'connection',
      title: 'Only one IR receiver can be active',
      message: `${receivers.map(nodeLabel).join(', ')} add ${receivers.length} IR receivers, but the generated firmware has one global decoder.`,
      fix: 'Keep one IR Receiver in the root Hardware workbench and remove the others.',
      nodeIds: receivers.map((node) => node.id),
      nodeLabel: 'IR receivers',
    })
  }

  for (const receiver of receivers) {
    const label = nodeLabel(receiver)
    const props = receiver.data.properties as Record<string, unknown>
    const rawButtons = props.buttons
    const buttons = normalizeIrRemoteButtons(rawButtons)
    const requiredHandles = irRemoteHandlesFromEdges(receiver.id, edges)
    const requiredHandleSet = new Set(requiredHandles)
    const storedHandles = new Set(buttons.map((button) => `button-${button.id}`))

    if (selectedFqbn && !irRemoteSupportedForFqbn(selectedFqbn)) {
      issues.push({
        id: `${receiver.id}-board-ir`, severity: 'error', category: 'board',
        title: 'IR receive is incompatible with the selected board',
        message: `${label} cannot use Arduino-IRremote 4.7.1 on ${selectedFqbn}; Studio builds IR receive only on the architectures it offers boards for.`,
        fix: 'Choose a supported target such as AVR, ESP8266, ESP32 / ESP32-C3 / ESP32-S3, SAMD, STM32, RP2040, or remove the IR Receiver.',
        nodeIds: [receiver.id], nodeLabel: label, action: 'choose-board',
      })
    }

    if (buttons.length === 0 && requiredHandles.length === 0) {
      issues.push({
        id: `${receiver.id}-buttons-empty`, severity: 'error', category: 'connection',
        title: 'IR Receiver has no learned keys',
        message: `${label} has no learned key mappings, so it cannot publish a control event.`,
        fix: 'Use Learn button… on the IR Receiver, or add a key manually and enter its protocol, address, and command.',
        nodeIds: [receiver.id], nodeLabel: label, propertyKey: 'buttons',
      })
    }

    for (const handle of requiredHandles.filter((candidate) => !storedHandles.has(candidate))) {
      const mappingId = irRemoteButtonIdFromHandle(handle) ?? handle
      issues.push({
        id: `${receiver.id}-mapping-missing-${mappingId}`, severity: 'error', category: 'connection',
        title: 'A wired IR key has no mapping',
        message: `${label} output ${handle} is wired, but no learned key with mapping id ${mappingId} exists.`,
        fix: 'Repair that key on the IR Receiver with its protocol, address, and command, or remove the orphaned wire.',
        nodeIds: [receiver.id], nodeLabel: label, propertyKey: 'buttons',
      })
    }

    for (const button of buttons) {
      if (button.protocol) continue
      const wired = requiredHandleSet.has(`button-${button.id}`)
      issues.push({
        id: `${receiver.id}-protocol-${button.id}`, severity: 'error', category: 'connection',
        title: wired ? 'A wired IR key has no valid mapping' : 'IR key protocol is missing or unsupported',
        message: wired
          ? `${label} key ${button.label} is wired from mapping id ${button.id}, but has no recognized protocol.`
          : `${label} key ${button.label} has no recognized protocol in its protocol property.`,
        fix: `Learn ${button.label} again, choose a supported protocol on its key row${wired ? ', or remove its wire' : ''}.`,
        nodeIds: [receiver.id], nodeLabel: label, propertyKey: 'buttons',
      })
    }

    if (Array.isArray(rawButtons)) {
      rawButtons.forEach((candidate, index) => {
        if (!candidate || typeof candidate !== 'object') return
        const raw = candidate as Record<string, unknown>
        const keyLabel = String(raw.label ?? `Button ${index + 1}`).trim() || `Button ${index + 1}`
        for (const propertyKey of ['address', 'command'] as const) {
          const numeric = Number(raw[propertyKey])
          if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 0xffff_ffff) continue
          issues.push({
            id: `${receiver.id}-${propertyKey}-${index}`, severity: 'error', category: 'connection',
            title: `IR key ${propertyKey} is invalid`,
            message: `${label} key ${keyLabel} has ${propertyKey} ${String(raw[propertyKey])}; it must be a whole number from 0 to 4294967295.`,
            fix: `Learn ${keyLabel} again, or enter a valid ${propertyKey} on its key row.`,
            nodeIds: [receiver.id], nodeLabel: label, propertyKey: 'buttons',
          })
        }
      })
    }

    const byId = new Map(buttons.map((button) => [button.id, button]))
    for (const duplicate of duplicateIrRemoteMappings(rawButtons)) {
      const duplicateButtons = duplicate.buttonIds.map((id) => byId.get(id)).filter(Boolean)
      const names = duplicateButtons.map((button) => button!.label).join(', ')
      issues.push({
        id: `${receiver.id}-duplicate-${duplicate.buttonIds.join('-')}`, severity: 'error', category: 'connection',
        title: 'Two IR keys use the same code',
        message: `${label} keys ${names} both use ${duplicate.identity.protocol} address ${duplicate.identity.address}, command ${duplicate.identity.command}.`,
        fix: 'Learn one of those keys again or correct its protocol, address, or command so each mapping is unique.',
        nodeIds: [receiver.id], nodeLabel: label, propertyKey: 'buttons',
      })
    }
  }
  return issues
}

/** Nodes that need the sketch's network, asked of the one predicate the generators use. */
function networkUsers(nodes: StudioNode[]): StudioNode[] {
  return nodes.filter(usesNetwork)
}

/**
 * The Web Remote, judged once for the deploy gate and Graph Health.
 *
 * It serves its page over the board's own Wi-Fi (or a wired link where one
 * exists), so a board with no radio is named rather than left to fail at
 * compile time, and two remotes are refused because the sketch has one web
 * server on port 80. An empty remote builds correctly and is only a warning.
 */
function webRemoteValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const remotes = nodes.filter((node) => node.data.nodeType === WEB_REMOTE_NODE_TYPE)
  if (remotes.length === 0) return []
  const issues: GraphDiagnostic[] = []
  if (remotes.length > 1) {
    issues.push({
      id: 'web-remote-count', severity: 'error', category: 'connection',
      title: 'Only one Web Remote can be served',
      message: `${remotes.length} Web Remote nodes are in the graph, but the board serves one control page on port 80.`,
      fix: 'Move every control onto one Web Remote and delete the others.',
      nodeIds: remotes.map((node) => node.id), nodeLabel: 'Web Remotes',
    })
  }
  if (selectedFqbn && !fqbnServesWebRemote(selectedFqbn) && !wiredNetworkIn(nodes)) {
    const board = selectedPhysicalBoardProfile(nodes)?.label ?? selectedFqbn
    // The UNO R4 WiFi has a radio but no WebServer library for the page.
    const why = fqbnHasWifi(selectedFqbn)
      ? `which the selected board (${board}) has, but its core has no web server for the page.`
      : `which the selected board (${board}) does not have.`
    for (const node of remotes) {
      issues.push({
        id: `${node.id}-board-web-remote`, severity: 'error', category: 'board',
        title: 'The Web Remote needs Wi-Fi',
        message: `${nodeLabel(node)} serves its phone page over Wi-Fi, ${why}`,
        fix: 'Choose an ESP32, ESP32-S2, S3, C3 or C6 board or an ESP8266 in Board & Port.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }
  for (const node of remotes) {
    if (normalizeWebRemoteControls((node.data.properties as Record<string, unknown>).controls).length > 0) continue
    issues.push({
      id: `${node.id}-web-remote-empty`, severity: 'warning', category: 'connection',
      title: `${nodeLabel(node)} has no controls`,
      message: 'The phone page would open with nothing on it.',
      fix: 'Drag Add control… onto a property row to make a control for it, or add one in the node.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node),
    })
  }
  return issues
}

export function findWebRemoteErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return webRemoteValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

/**
 * Wired Ethernet, judged as one walk for the deploy gate and Graph Health.
 *
 * The module is only ever read by the network bootstrap, so a bench with one
 * and nothing using the network is a warning rather than an error: the build
 * is correct, it just carries a part that does nothing. See
 * state/peripherals/ethernetModule.ts for the SPI-host rule behind the panel check.
 */
function ethernetValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const modules = nodes.filter((node) => node.data.nodeType === ETHERNET_NODE_TYPE)
  if (modules.length === 0) return []
  const issues: GraphDiagnostic[] = []
  const module = modules[0]
  if (modules.length > 1) {
    issues.push({
      id: 'ethernet-count', severity: 'error', category: 'connection',
      title: 'Only one Ethernet module can be used',
      message: `${modules.length} Ethernet modules are on the bench, but the generated sketch brings up one network interface.`,
      fix: 'Keep one Ethernet module in the Hardware workbench and remove the others.',
      nodeIds: modules.map((node) => node.id), nodeLabel: 'Ethernet modules',
    })
  }
  const board = selectedPhysicalBoardProfile(nodes)
  if (board?.onboardEthernet) {
    issues.push({
      id: `${module.id}-ethernet-onboard`, severity: 'warning', category: 'board',
      title: 'The board has Ethernet built in',
      message: `The ${board.label} carries the network on its own Ethernet port, so the generated sketch never starts the Ethernet module.`,
      fix: 'Remove the Ethernet module from the Hardware workbench.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module),
    })
    return issues
  }
  if (networkUsers(nodes).length === 0) {
    issues.push({
      id: `${module.id}-ethernet-unused`, severity: 'warning', category: 'board',
      title: 'Nothing uses the Ethernet module',
      message: 'The Ethernet module carries the board\'s network: Art-Net and sACN, DDP, the Web Remote, NTP clock sync, Frame Stream and internet radio. With none of them in the graph, the sketch does not start it.',
      fix: 'Add a network node, such as DMX / Art-Net in a network mode, DDP Input, Web Remote or a Clock synced by NTP, or remove the Ethernet module.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module),
    })
    return issues
  }
  const host = ethernetSpiHostForFqbn(selectedFqbn)
  if (host === null) {
    issues.push({
      id: `${module.id}-board-ethernet`, severity: 'error', category: 'board',
      title: 'Wired Ethernet is incompatible with the selected board',
      message: `The Ethernet module is driven by the ESP32 core's W5500 support, which ${selectedFqbn} does not provide.`,
      fix: 'Choose an ESP32, ESP32-S2, S3, C3 or C6 board in Board & Port, or remove the Ethernet module to use Wi-Fi.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module), action: 'choose-board',
    })
  }
  if (host === 'shared') {
    const eth = module.data.properties as Record<string, unknown>
    for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay'
      && tftTransportForProps(node.data.properties as Record<string, unknown>) !== 'parallel')) {
      const props = panel.data.properties as Record<string, unknown>
      if (Number(props.sckPin) === Number(eth.sckPin) && Number(props.mosiPin) === Number(eth.mosiPin)) continue
      issues.push({
        id: `${module.id}-${panel.id}-ethernet-spi`, severity: 'error', category: 'pins',
        title: 'The Ethernet module and the display panel need the same SPI bus',
        message: `This chip has one SPI host, so the Ethernet module and ${nodeLabel(panel)} share it, and the bus keeps the pins it was first started on. Their SCLK and MOSI pins differ.`,
        fix: "Give the Ethernet module the panel's SCK and MOSI pins (each keeps its own chip select), or choose a board with a second SPI host.",
        nodeIds: [module.id, panel.id], nodeLabel: nodeLabel(module),
      })
    }
  }
  return issues
}

export function findEthernetErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return ethernetValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

function findEthernetWarnings(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return ethernetValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'warning')
    .map(validationIssueMessage)
}

/**
 * A Clock set to DS3231 and the module it reads, judged as one walk for the
 * deploy gate and Graph Health, as Audio is judged against its Microphone.
 *
 * A wired Clock reading a DS3231 with none on the bench is an error whose
 * repair adds the module: the sketch would read an I2C address nothing
 * answers. A module that no Clock reads is a warning, like an Ethernet
 * module nothing uses: the build is right, the part does nothing.
 */
function rtcModuleValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  const module = rtcModuleIn(nodes)
  const readers = moduleClocks(nodes)
  const issues: GraphDiagnostic[] = []
  if (!module) {
    // The partition's Board, so the repair adds the module to this board.
    const boardId = nodes.find((node) => node.data.nodeType === 'Board')?.id
    for (const clock of readers.filter((node) => edges.some((edge) => edge.source === node.id))) {
      issues.push({
        id: `${clock.id}-rtc-module`, severity: 'error', category: 'connection',
        title: `${nodeLabel(clock)} has no clock module to read`,
        message: 'Its time source is the clock module, and there is none on the bench.',
        fix: 'Add a clock module such as a DS3231, or choose Compile Time, Manual or NTP as the time source.',
        nodeIds: [clock.id], nodeLabel: nodeLabel(clock), propertyKey: 'timeSource',
        action: 'add-rtc-module', repair: { kind: 'add-rtc-module', ...(boardId ? { boardId } : {}) },
      })
    }
  } else if (readers.length === 0) {
    issues.push({
      id: `${module.id}-rtc-module-unused`, severity: 'warning', category: 'board',
      title: 'Nothing reads the clock module',
      message: `${nodeLabel(module)} is on the bench, but no Clock has the clock module as its time source, so the sketch never reads it.`,
      fix: 'Set a Clock’s time source to Clock module, or remove the module from the Hardware tab.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module),
    })
  }
  return issues
}

/**
 * A clock module powered from 5 V on a 3.3 V controller: its pull-ups lift
 * the bus past the controller's supply. A warning with a plain fix, as for an
 * ADC on another rail (`adcRailValidationIssues`).
 */
function rtcRailValidationIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
  const found = rtcModuleOverVoltage(nodes, fqbn)
  const module = found ? nodes.find((node) => node.id === found.moduleId) : undefined
  if (!found || !module) return []
  const chip = found.device === 'DS1307' ? ' A DS1307 keeps time only on 4.5 to 5.5 V, so it cannot simply move to 3.3 V.' : ''
  return [{
    id: `${module.id}-rtc-rail`, severity: 'warning', category: 'power',
    title: `${nodeLabel(module)} runs from 5 V but the controller's I2C lines are 3.3 V`,
    message: `${nodeLabel(module)} takes the board's 5 V pin, and the pull-ups on most such modules sit on that supply, so SDA and SCL are pulled to 5 V, past the controller's 3.3 V.${chip}`,
    fix: 'Remove the module’s SDA and SCL pull-up resistors and pull both lines up to 3.3 V instead (the chip reads 3.3 V as high), or fit an I2C level shifter.',
    nodeIds: [module.id], nodeLabel: nodeLabel(module), propertyKey: 'partId',
  }]
}

/**
 * Widgets of a screen design that a round glass cuts off, one warning a panel.
 * The editor says the same thing beside each widget (`displayLayoutIssues`,
 * code `bezel`); this is where it is seen without opening the design. A
 * shared design is judged on each panel that shows it.
 */
function roundGlassValidationIssues(nodes: StudioNode[], edges: StudioEdge[], documents?: DisplayDocumentRegistry): GraphDiagnostic[] {
  return mountedCustomDisplays(nodes).flatMap(({ panel, documentId, geometry }): GraphDiagnostic[] => {
    const document = documents?.[documentId]
    if (!geometry.controller.round || !document) return []
    const wired = edges.flatMap((edge) => (edge.target === panel.id && edge.targetHandle ? [edge.targetHandle] : []))
    const cut = displayLayoutIssues(document, 'touch-tft', null, true, displayLiveTextWidgets(document, wired))
      .filter((issue) => issue.code === 'bezel')
    if (cut.length === 0) return []
    const labels = cut.map((issue) => document.widgets.find((widget) => widget.id === issue.widgetId)?.label || issue.widgetId)
    const named = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
    return [{
      id: `${panel.id}-round-glass`, severity: 'warning', category: 'board',
      title: `${labels.length === 1 ? 'A widget is' : 'Widgets are'} cut off by ${nodeLabel(panel)}’s round glass`,
      message: `${named} on ${nodeLabel(panel)}’s screen ${labels.length === 1 ? 'reaches' : 'reach'} past the circle the glass shows, so part of ${labels.length === 1 ? 'it' : 'them'} is behind the bezel.`,
      fix: 'Open the screen design and move them toward the middle, or make them smaller.',
      nodeIds: [panel.id], nodeLabel: nodeLabel(panel), screenDesignId: documentId,
    }]
  })
}

export function findRtcModuleErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return rtcModuleValidationIssues(nodes, edges)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

function presenceSensorValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const sensors = nodes.filter((node) => node.data.nodeType === 'PresenceInput')
  const issues: GraphDiagnostic[] = []
  if (sensors.length > 1) {
    issues.push({
      id: 'presence-sensor-count', severity: 'error', category: 'connection',
      title: 'Only one radar presence sensor can be active',
      message: `${sensors.map(nodeLabel).join(', ')} add ${sensors.length} sensors, but the generated reader owns one UART stream.`,
      fix: 'Keep one Presence Sensor in the root Hardware workbench and remove the others.',
      nodeIds: sensors.map((node) => node.id), nodeLabel: 'Presence sensors',
    })
  }
  for (const sensor of sensors) {
    if (selectedFqbn && !presenceSupportedForFqbn(selectedFqbn)) {
      issues.push({
        id: `${sensor.id}-board-presence`, severity: 'error', category: 'board',
        title: 'Radar presence sensing is incompatible with the selected board',
        message: `${nodeLabel(sensor)} needs a remappable ESP32 hardware UART, which ${selectedFqbn} does not provide through this generator.`,
        fix: 'Choose an ESP32-family target, or remove the Presence Sensor.',
        nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), action: 'choose-board',
      })
    }
  }
  // Its UART1 against the board's other serial readers is uartValidationIssues'.
  return issues
}

/**
 * A passive buzzer is played by the core's tone(), which drives one pin at a
 * time: on ESP32 a second tone() is refused while the first plays, and AVR has
 * one tone timer. Two would leave one silent with nothing to say why.
 *
 * On AVR that timer is also IRremote's receive timer. The firmware hands it
 * back when each tone stops, so the remote recovers, but it hears nothing
 * while a tone plays.
 */
function buzzerValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const passive = nodes.filter((node) => node.data.nodeType === 'BuzzerOutput'
    && buzzerIsPassive((node.data.properties as Record<string, unknown>).partId))
  const issues: GraphDiagnostic[] = []
  if (passive.length > 1) {
    issues.push({
      id: 'passive-buzzer-count', severity: 'error', category: 'connection',
      title: 'Only one passive buzzer can play',
      message: `${passive.map(nodeLabel).join(', ')} are ${passive.length} passive buzzers, but the board's tone generator drives one pin at a time.`,
      fix: 'Keep one passive buzzer and remove the others, or use an active buzzer such as the KY-012 for the extra beeps.',
      nodeIds: passive.map((node) => node.id), nodeLabel: 'Passive buzzers',
    })
  }
  const receivers = nodes.filter((node) => node.data.nodeType === 'IRRemoteInput')
  if (passive.length > 0 && receivers.length > 0 && selectedFqbn.startsWith('arduino:avr:')) {
    issues.push({
      id: 'passive-buzzer-ir-timer', severity: 'warning', category: 'board',
      title: 'The IR remote cannot hear while the passive buzzer plays',
      message: 'On AVR boards tone() borrows the IR receiver\'s timer, so a key pressed during a tone is missed. Reception resumes as soon as the tone stops.',
      fix: 'Keep tones short, or use an active buzzer such as the KY-012, which needs no timer.',
      nodeIds: [...passive, ...receivers].map((node) => node.id), nodeLabel: 'Buzzer and IR remote',
    })
  }
  return issues
}

/**
 * A protected high-side switch (an eFuse on the Power Switch node), judged on
 * what the sketch and the board can actually do: its logic domain against the
 * selected board, the rail it is told it carries, its lines, and the load it
 * is told about against the band its limit can trip in. The electrical plan
 * reads the same limit band (`protectedSwitchLimit`), so the two never
 * disagree about whether a load fits.
 */
export function protectedSwitchValidationIssues(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const node of nodes.filter((entry) => entry.data.nodeType === 'PowerSwitchOutput')) {
    const props = node.data.properties as Record<string, unknown>
    const spec = protectedSwitchSpec(props.partId)
    const limit = protectedSwitchLimit(props)
    if (!spec || !limit) {
      // A board swapped from an eFuse to a bare MOSFET board leaves its Fault
      // and Power Good wires reading lines the new board has not got.
      const stale = edges.filter((edge) => edge.source === node.id
        && PROTECTED_SWITCH_OUTPUTS.some((port) => port.id === edge.sourceHandle))
      if (stale.length > 0) {
        issues.push({
          id: `${node.id}-protected-switch-stale-outputs`, severity: 'error', category: 'connection',
          nodeIds: [node.id], nodeLabel: nodeLabel(node), edgeIds: stale.map((edge) => edge.id),
          title: `${nodeLabel(node)} has no Fault or Power Good on this board`,
          message: 'Those outputs belong to a protected switch such as the eFuse 5 Click; the selected board has no fault or power-good line, so the wires carry nothing.',
          fix: 'Delete the wires, or choose the protected switch again.',
        })
      }
      continue
    }
    const label = nodeLabel(node)
    const base = { nodeIds: [node.id], nodeLabel: label }
    if (selectedFqbn && fqbnHasFiveVoltLogic(selectedFqbn)) {
      issues.push({
        ...base, id: `${node.id}-protected-switch-logic`, severity: 'error', category: 'board',
        title: `${label} needs 3.3 V logic`,
        message: `The selected board drives its pins at 5 V, and this switch's EN, FLT, PGD and I2C lines are ${spec.logicVolts} V only: the board pulls them to its own 3V3.`,
        fix: 'Choose a 3.3 V board such as an ESP32, or use a MOSFET board on this one.',
      })
    }
    const railVolts = Number(props.loadVoltage)
    if (!(railVolts >= spec.loadSupplyMinV && railVolts <= spec.loadSupplyMaxV)) {
      issues.push({
        ...base, id: `${node.id}-protected-switch-voltage`, severity: 'error', category: 'power', propertyKey: 'loadVoltage',
        title: `${label} cannot switch a ${String(props.loadVoltage)} V rail`,
        message: `Its VIN accepts ${spec.loadSupplyMinV} to ${spec.loadSupplyMaxV} V: below that the eFuse stays off, and above it the board's protection is overrun.`,
        fix: `Set the load rail to the supply you connect to VIN, from ${spec.loadSupplyMinV} to ${spec.loadSupplyMaxV} V, or switch this load another way.`,
      })
    }
    const missing = [mosfetChannelPinKey(0), ...PROTECTED_SWITCH_INPUT_PIN_KEYS, ...PROTECTED_SWITCH_I2C_PIN_KEYS]
      .filter((key) => !Number.isInteger(Number(props[key])) || props[key] === '' || props[key] === null || props[key] === undefined)
    if (missing.length > 0) {
      issues.push({
        ...base, id: `${node.id}-protected-switch-pins`, severity: 'error', category: 'pins', propertyKey: missing[0],
        title: `${label} is not fully wired`,
        message: `It needs EN, FLT, PGD, SDA and SCL on the board; ${missing.map((key) => partPinLabelForProperty(String(props.partId), key) ?? key).join(', ')} ${missing.length === 1 ? 'has' : 'have'} no pin.`,
        fix: 'Choose a pin for each line in the part\'s wiring.',
      })
    }
    if (!edges.some((edge) => edge.target === node.id && edge.targetHandle === 'on')) {
      issues.push({
        ...base, id: `${node.id}-protected-switch-on`, severity: 'warning', category: 'connection',
        title: `${label} never turns on`,
        message: 'Nothing is wired into On, so the sketch holds EN low and the load stays off.',
        fix: 'Wire a Button, a schedule or another bool into On.',
      })
    }
    const asked = Number(props.currentLimitA)
    const bounds = protectedSwitchLimitBoundsA(props.partId)
    if (bounds && Number.isFinite(asked) && asked > 0 && (asked < bounds.min - 1e-9 || asked > bounds.max + 1e-9)) {
      issues.push({
        ...base, id: `${node.id}-protected-switch-limit`, severity: 'warning', category: 'power', propertyKey: 'currentLimitA',
        title: `${label} sets ${formatAmps(limit.nominalA)}, not ${formatAmps(asked)}`,
        message: `Its rheostat's ±${Math.round(spec.currentLimit.toleranceFraction * 100)}% tolerance keeps Studio's setting where the whole trip band stays inside the eFuse's specified ${spec.currentLimit.minAmps}-${spec.currentLimit.maxAmps} A.`,
        fix: 'Choose a limit inside the field\'s range, or a MOSFET board for a larger load.',
      })
    }
    const load = Number(props.loadCurrentA)
    if (Number.isFinite(load) && load > limit.lowA) {
      const certain = load > limit.highA
      issues.push({
        ...base, id: `${node.id}-protected-switch-over-limit`, severity: 'warning', category: 'power', propertyKey: 'loadCurrentA',
        title: certain ? `${label}'s load is over its limit` : `${label}'s load is near its limit`,
        message: certain
          ? `The load draws ${formatAmps(load)}, above the most the ${formatAmps(limit.nominalA)} limit can pass (${formatAmps(limit.highA)}), so the eFuse will trip each time it turns on.`
          : `The load draws ${formatAmps(load)}, and the ${formatAmps(limit.nominalA)} limit can trip from ${formatAmps(limit.lowA)}.`,
        fix: 'Raise the current limit, or move this load to a MOSFET board.',
      })
    }
  }
  return issues
}

/**
 * The plain LED strips a Power Switch or PWM Driver lists, against its board
 * and the bench supplies they share: the same findings the electrical plan
 * reads (`pwmStripIssues`, `pwmStripSupplyVoltageIssue`,
 * `pwmStripsSupplyCurrentIssue`). The strips on one supply are judged
 * together, every board's, once for the supply.
 */
export function pwmStripValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const benchSupply = (supply: StudioNode) => {
    const rating = powerSupplyRating(supply.data.properties as Record<string, unknown>)
    return { name: powerSupplyName(nodes, supply), voltage: rating.voltage, ratedCurrentMa: Math.round(rating.ratedCurrentA * 1000) }
  }
  for (const node of nodes.filter((entry) => PWM_STRIP_NODE_TYPES.has(entry.data.nodeType))) {
    const props = node.data.properties as Record<string, unknown>
    const nodeType = node.data.nodeType
    // The strips against this board: the electrical plan's own findings.
    for (const finding of pwmStripIssues(nodeType, props)) {
      issues.push({
        id: `${node.id}-strip${finding.strip}-${finding.id}`, severity: finding.blocking ? 'error' : 'warning', category: 'power',
        title: finding.title, message: finding.detail, fix: finding.fix,
        nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: PWM_STRIPS_PROPERTY,
      })
    }
    for (const strip of pwmStrips(nodeType, props)) {
      if (!strip.load) {
        issues.push({
          id: `${node.id}-strip${strip.number}-unknown`, severity: 'warning', category: 'power',
          title: 'An LED strip is a part this version does not have',
          message: `${nodeLabel(node)} lists the strip "${strip.setting.partId}", which is not in the parts library this version holds, so its voltage and current are not checked${nodeType === 'PowerSwitchOutput' ? ', and the strips after it are placed as if it took no channels' : ''}. The sketch is not affected.`,
          fix: 'Download the strip from the parts library, or remove it from the list.',
          nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: PWM_STRIPS_PROPERTY,
        })
        continue
      }
      // The bench supply it shares, when it names one (Powered by).
      const supply = stripSupplyFor(nodes, { poweredBy: pwmStripSupplyId(nodeType, props, strip) })
      const finding = supply ? pwmStripSupplyVoltageIssue(strip.load, benchSupply(supply)) : null
      if (finding) {
        issues.push({
          id: `${node.id}-strip${strip.number}-${finding.id}`, severity: 'error', category: 'power',
          title: finding.title, message: finding.detail, fix: finding.fix,
          nodeIds: [node.id], nodeLabel: nodeLabel(node),
          propertyKey: nodeType === 'PwmDriverOutput' ? PWM_STRIPS_PROPERTY : PWM_LOAD_SUPPLY_PROPERTY,
        })
      }
    }
  }
  for (const [supplyId, draw] of benchStripDraws(nodes)) {
    const supply = nodes.find((node) => node.id === supplyId)!
    const finding = pwmStripsSupplyCurrentIssue(benchSupply(supply), draw.drawMa, draw.strips)
    if (!finding) continue
    const carriers = [...new Set(benchPwmStrips(nodes).filter((entry) => entry.supply?.id === supplyId).map((entry) => entry.node.id))]
    issues.push({
      id: `${supplyId}-strips-${finding.id}`, severity: 'warning', category: 'power',
      title: finding.title, message: finding.detail, fix: finding.fix,
      nodeIds: [supplyId, ...carriers], nodeLabel: nodeLabel(supply),
    })
  }
  return issues
}

export function findPwmStripErrors(nodes: StudioNode[]): string[] {
  return pwmStripValidationIssues(nodes).filter((issue) => issue.severity === 'error').map(validationIssueMessage)
}

export function findProtectedSwitchErrors(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = ''): string[] {
  return protectedSwitchValidationIssues(nodes, edges, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

export function findBuzzerErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return buzzerValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

function findBuzzerWarnings(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return buzzerValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'warning')
    .map(validationIssueMessage)
}

function stepValueValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const node of nodes.filter((candidate) => candidate.data.nodeType === 'StepValue')) {
    const label = nodeLabel(node)
    const props = node.data.properties as Record<string, unknown>
    const numeric = {
      initial: Number(props.initial ?? STEP_VALUE_DEFAULTS.initial),
      minimum: Number(props.minimum ?? STEP_VALUE_DEFAULTS.minimum),
      maximum: Number(props.maximum ?? STEP_VALUE_DEFAULTS.maximum),
      step: Number(props.step ?? STEP_VALUE_DEFAULTS.step),
    }
    for (const propertyKey of ['initial', 'minimum', 'maximum', 'step'] as const) {
      if (Number.isFinite(numeric[propertyKey])) continue
      issues.push({
        id: `${node.id}-${propertyKey}-finite`, severity: 'error', category: 'expression',
        title: `Step Value ${propertyKey} is not finite`,
        message: `${label} ${propertyKey} is ${String(props[propertyKey])}, so preview and firmware would fall back to different authored intent.`,
        fix: `Enter a finite number for ${propertyKey} on ${label}.`,
        nodeIds: [node.id], nodeLabel: label, propertyKey,
      })
    }
    if (Number.isFinite(numeric.step) && numeric.step <= 0) {
      issues.push({
        id: `${node.id}-step-positive`, severity: 'error', category: 'expression',
        title: 'Step Value step must be positive',
        message: `${label} step is ${numeric.step}, so Increase and Decrease cannot advance by a valid amount.`,
        fix: `Set ${label} step to a number greater than zero.`,
        nodeIds: [node.id], nodeLabel: label, propertyKey: 'step',
      })
    }
    const boundsValid = Number.isFinite(numeric.minimum) && Number.isFinite(numeric.maximum)
      && numeric.maximum > numeric.minimum
    if (Number.isFinite(numeric.minimum) && Number.isFinite(numeric.maximum) && !boundsValid) {
      issues.push({
        id: `${node.id}-bounds`, severity: 'error', category: 'expression',
        title: 'Step Value bounds are inverted',
        message: `${label} minimum ${numeric.minimum} is not below maximum ${numeric.maximum}.`,
        fix: `Set ${label} minimum below its maximum.`,
        nodeIds: [node.id], nodeLabel: label, propertyKey: 'minimum',
      })
    }
    if (boundsValid && Number.isFinite(numeric.initial)
      && (numeric.initial < numeric.minimum || numeric.initial > numeric.maximum)) {
      issues.push({
        id: `${node.id}-initial-range`, severity: 'error', category: 'expression',
        title: 'Step Value initial value is outside its bounds',
        message: `${label} initial ${numeric.initial} is outside ${numeric.minimum}–${numeric.maximum}.`,
        fix: `Move ${label} initial inside its minimum and maximum, or widen those bounds.`,
        nodeIds: [node.id], nodeLabel: label, propertyKey: 'initial',
      })
    }
  }
  return issues
}

/**
 * A power amplifier with nothing on the bench to feed it line level.
 *
 * The board's own DAC is no way out on any board. ESP32-audioI2S 3.0.12 under
 * IDF 5 prints "internal DAC is not supported" and assigns no pins, so the
 * player's `Audio audio(true)` is silent by construction (bench-confirmed on a
 * classic ESP32 with a PAM8403). A build that plays music through it is
 * therefore an error on every board; on a bench with nothing playing yet it
 * is a warning, since the LED firmware still builds.
 */
function powerAmplifierFeedIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  if (powerAmplifierFeed(nodes) !== 'internalDac') return []
  const power = powerAmplifierStage(nodes)!
  const label = resolvePartIdentity('PowerAmplifier', power.data.properties as Record<string, unknown>)?.option.label ?? nodeLabel(power)
  const plays = resolveBuildMode(nodes, edges).mode === 'player' || relevantPerformanceGenerator(nodes, edges) !== null
  return [{
    id: `${power.id}-audio-out`, severity: plays ? 'error' : 'warning', category: 'board',
    title: 'This power amplifier needs a DAC',
    message: `${label} needs an analog line-level input, and no DAC or line-output player feeds it. The board's own DAC cannot: the audio library the player is built with does not drive it, so the speakers would stay silent.`,
    fix: 'Add a PCM5102A or UDA1334A DAC on the Hardware tab to feed the power amplifier.',
    action: 'open-audio-outputs',
    nodeIds: [power.id], nodeLabel: label,
  }]
}

export function findPowerAmplifierFeedErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return powerAmplifierFeedIssues(nodes, edges)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

/**
 * An output chain that cannot be wired, whatever the graph plays.
 *
 * A power amplifier takes line level. A DAC's line out is that; a MAX98357A's
 * bridge-tied speaker output is not — neither of its legs is ground, and
 * wiring one into a line input shorts half the bridge through the input's
 * return. It is refused as a bench description rather than as a show problem,
 * because the parts are wrong before any sketch is built.
 */

function audioChainValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  if (powerAmplifierFeed(nodes) !== 'speakerAmp') return []
  const power = powerAmplifierStage(nodes)!
  const stage = powerAmplifierSource(nodes)!
  // Named by module: both nodes are titled by their role on a hidden bench,
  // and "Amplifier cannot feed Power Amplifier" says nothing about the parts.
  const moduleName = (node: StudioNode) =>
    resolvePartIdentity(node.data.nodeType, node.data.properties as Record<string, unknown>)?.option.label ?? nodeLabel(node)
  return [{
    id: `${power.id}-speaker-feed`, severity: 'error', category: 'pins',
    title: 'A speaker amplifier cannot feed a power amplifier',
    message: `The ${moduleName(stage)} drives a speaker from a bridge-tied output, not line level, so the ${moduleName(power)} has nothing it can take as an input.`,
    fix: stage.data.nodeType === 'DFPlayerOutput'
      ? 'Set DFPlayer Mini Audio out to Line Out and wire DAC_L/DAC_R into the power amplifier, or remove the power amplifier and use SPK1/SPK2 directly.'
      : 'Swap the MAX98357A for a PCM5102A or UDA1334A DAC, whose line out feeds the power amplifier — or remove the power amplifier and let the MAX98357A drive the speaker.',
    nodeIds: [power.id, stage.id], nodeLabel: moduleName(power),
  }]
}

export function findAudioChainErrors(nodes: StudioNode[]): string[] {
  return audioChainValidationIssues(nodes).map(validationIssueMessage)
}

export function findIrRemoteErrors(
  nodes: StudioNode[],
  edges: StudioEdge[],
  selectedFqbn = '',
): string[] {
  return irRemoteValidationIssues(nodes, edges, selectedFqbn).map(validationIssueMessage)
}

export function findPresenceSensorErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return presenceSensorValidationIssues(nodes, selectedFqbn).map(validationIssueMessage)
}

/**
 * One DFPlayer owns one hardware UART, the one `uartValidationIssues` checks
 * against the board's other serial readers.
 */
function dfPlayerValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const players = nodes.filter((node) => node.data.nodeType === 'DFPlayerOutput')
  if (players.length <= 1) return []
  return [{
    id: 'dfplayer-count', severity: 'error', category: 'connection',
    title: 'Only one DFPlayer Mini can be active',
    message: `${players.map(nodeLabel).join(', ')} add ${players.length} players, but the generated driver owns one UART.`,
    fix: 'Keep one DFPlayer Mini in the root Hardware workbench and remove the others.',
    nodeIds: players.map((node) => node.id), nodeLabel: 'DFPlayer Mini',
  }]
}

export function findDfPlayerErrors(nodes: StudioNode[]): string[] {
  return dfPlayerValidationIssues(nodes).map(validationIssueMessage)
}

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * Every serial reader on the board gets a UART of its own, from the one
 * allocator the firmware and the Build Diagram also read
 * (build/pins/uartAssignment.ts). The radar and the DFPlayer open fixed
 * ports; the DMX transceiver and the MIDI interface take what is left, so the
 * only clashes left are a fixed port another fixed reader holds (the DFPlayer
 * beside the radar on a chip with no UART2) and a board with no UART left.
 * A second jack is not a UART clash: every DIN node reads the one interface,
 * and a second interface is `serialPartValidationIssues`' count error.
 */
function uartValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const allocation = allocateUarts(nodes, selectedFqbn)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const labels = (ids: readonly string[]) => ids.flatMap((id) => {
    const node = byId.get(id)
    return node ? [nodeLabel(node)] : []
  }).join(', ')
  return allocation.conflicts.map((conflict): GraphDiagnostic => {
    const device = UART_DEVICE_LABELS[conflict.device]
    const nodeIds = [...conflict.nodeIds, ...conflict.holders.flatMap((holder) => holder.nodeIds)]
    if (conflict.port !== null) {
      const holder = conflict.holders[0]
      return {
        id: `${conflict.device}-uart`, severity: 'error', category: 'pins',
        title: `${sentenceCase(device.replace(/^the /, ''))} and another device both use UART${conflict.port}`,
        message: `${labels(conflict.nodeIds)} cannot share UART${conflict.port}. ${sentenceCase(holder ? UART_DEVICE_LABELS[holder.device] : 'another reader')} already owns UART${conflict.port} on this board, and ${device} opens that same port because this chip has no UART2.`,
        fix: 'Choose a classic ESP32 or ESP32-S3, which has a UART2, or remove one of the two devices.',
        nodeIds, nodeLabel: `UART${conflict.port}`,
      }
    }
    const spare = allocation.uarts?.length === 1
      ? 'this board’s only spare UART, UART1, is taken'
      : 'both of this board’s spare UARTs are taken'
    const held = conflict.holders.map((holder) => `${UART_DEVICE_LABELS[holder.device]} has UART${holder.port}`).join(' and ')
    const otherwise = conflict.device === 'dmx' ? 'switch the DMX node to Art-Net or sACN' : 'set the MIDI nodes to Web MIDI'
    return {
      id: `uart-${conflict.device}`, severity: 'error', category: 'pins',
      title: `No UART left for ${device}`,
      message: `${sentenceCase(device)} needs a UART of its own, and ${spare}${held ? `: ${held}` : ''}.`,
      fix: allocation.uarts?.length === 1
        ? `Choose a classic ESP32 or ESP32-S3, which has a second UART, remove another serial part, or ${otherwise}.`
        : `Remove another serial part from the bench, or ${otherwise}.`,
      nodeIds, nodeLabel: 'UART',
    }
  })
}

export function findUartErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return uartValidationIssues(nodes, selectedFqbn).map(validationIssueMessage)
}

/** The DMX transceiver and the MIDI interface: bench parts a library node reads. */
const SERIAL_PROVIDERS = [
  {
    nodeType: DMX_TRANSCEIVER_NODE_TYPE, name: 'DMX transceiver', partName: 'MAX485 DMX transceiver',
    readers: dmx512Inputs, readerNoun: 'DMX node set to DMX512', propertyKey: 'inputMode', source: 'DMX512',
    otherwise: 'choose Art-Net or sACN as the firmware source', id: 'dmx-transceiver',
  },
  {
    nodeType: MIDI_INTERFACE_NODE_TYPE, name: 'MIDI interface', partName: 'MIDI FeatherWing',
    readers: dinMidiInputs, readerNoun: 'MIDI node set to DIN', propertyKey: 'midiSource', source: 'DIN',
    otherwise: 'set the source to Web MIDI', id: 'midi-interface',
  },
] as const

/**
 * A DMX node set to DMX512 and a MIDI node set to DIN against the part each
 * reads, judged as one walk for the deploy gate and Graph Health, as a Clock
 * is judged against its DS3231.
 *
 * A wired reader with no part on the bench is an error whose repair adds the
 * part: the sketch would open a UART nothing is wired to. A part nothing reads
 * is a warning, like a DS3231 no Clock reads. A second part is an error: the
 * board reads one, so the second would be wired for nothing.
 */
function serialPartValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  // The partition's Board, so the repair adds the part to this board.
  const boardId = nodes.find((node) => node.data.nodeType === 'Board')?.id
  for (const provider of SERIAL_PROVIDERS) {
    const parts = nodes.filter((node) => node.data.nodeType === provider.nodeType)
    const readers: StudioNode[] = provider.readers(nodes)
    // A transceiver that only sends to DMX Fixture nodes is in use, though no node reads it.
    const users = provider.nodeType === DMX_TRANSCEIVER_NODE_TYPE ? dmxLineUsers(nodes) : readers
    if (parts.length > 1) {
      issues.push({
        id: `${provider.id}-count`, severity: 'error', category: 'connection',
        title: `Only one ${provider.name} can be read`,
        message: `${parts.map(nodeLabel).join(', ')} put ${parts.length} on this board, but every ${provider.readerNoun} reads the first, so the others are wired for nothing.`,
        fix: `Keep one ${provider.name} on this board’s bench and remove the others.`,
        nodeIds: parts.map((node) => node.id), nodeLabel: provider.partName,
      })
    }
    if (parts.length === 0) {
      for (const reader of readers.filter((node) => edges.some((edge) => edge.source === node.id))) {
        issues.push({
          id: `${reader.id}-${provider.id}`, severity: 'error', category: 'connection',
          title: `${nodeLabel(reader)} has no ${provider.name} to read`,
          message: `Its source is ${provider.source}, and there is no ${provider.name} on the bench.`,
          fix: `Add a ${provider.partName}, or ${provider.otherwise}.`,
          nodeIds: [reader.id], nodeLabel: nodeLabel(reader), propertyKey: provider.propertyKey,
          action: 'add-bench-part',
          repair: { kind: 'add-bench-part', nodeType: provider.nodeType, ...(boardId ? { boardId } : {}) },
        })
      }
    } else if (users.length === 0) {
      issues.push({
        id: `${parts[0].id}-${provider.id}-unused`, severity: 'warning', category: 'board',
        title: `Nothing reads the ${provider.name}`,
        message: `The ${provider.name} is on the bench, but no ${provider.readerNoun} reads it, so the sketch never opens it.`,
        fix: `Set a node’s source to ${provider.source}, or remove the ${provider.name} from the Hardware tab.`,
        nodeIds: [parts[0].id], nodeLabel: nodeLabel(parts[0]),
      })
    }
  }
  return issues
}

export function findSerialPartErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return serialPartValidationIssues(nodes, edges)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

/**
 * DMX Fixture nodes against the line they are sent on, judged as one walk for
 * the deploy gate and Graph Health.
 *
 * A fixture with no transceiver has nothing to send through, and the repair
 * adds one. A transceiver drives the line or listens to it, so fixtures beside
 * a DMX node set to DMX512 are refused. The sender is ESP32 firmware. Two
 * fixtures on one channel, or one past channel 512, are address errors
 * (state/peripherals/dmxFixture.ts). An Art-Net Send to that is no address is
 * an error; an Art-Net universe some fixtures send to a node and others
 * broadcast is a warning, since it is then broadcast. A fixture part this
 * version lacks keeps its saved channels and is a warning.
 */
function dmxFixtureValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const fixtures = dmxFixtures(nodes)
  if (fixtures.length === 0) return []
  const issues: GraphDiagnostic[] = []
  // A fixture sent over the network needs no transceiver and no UART: the
  // board's network carries it, and the network gate judges the board.
  const onLine = dmxLineFixtures(nodes)
  const ids = onLine.map((node) => node.id)
  const boardId = nodes.find((node) => node.data.nodeType === 'Board')?.id
  if (onLine.length > 0 && !nodes.some((node) => node.data.nodeType === DMX_TRANSCEIVER_NODE_TYPE)) {
    issues.push({
      id: 'dmx-fixture-transceiver', severity: 'error', category: 'connection',
      title: onLine.length === 1 ? `${nodeLabel(onLine[0])} has no DMX transceiver to send through` : 'The DMX fixtures have no DMX transceiver to send through',
      message: 'A fixture set to DMX line is sent on a DMX512 cable, and there is no DMX transceiver on the bench to drive it.',
      fix: 'Add a MAX485 DMX transceiver, set the fixture to Art-Net or sACN, or remove it.',
      nodeIds: ids, nodeLabel: nodeLabel(onLine[0]),
      action: 'add-bench-part',
      repair: { kind: 'add-bench-part', nodeType: DMX_TRANSCEIVER_NODE_TYPE, ...(boardId ? { boardId } : {}) },
    })
  }
  const readers = dmx512Inputs(nodes)
  if (onLine.length > 0 && readers.length > 0) {
    issues.push({
      id: 'dmx-fixture-direction', severity: 'error', category: 'connection',
      title: 'One DMX transceiver cannot both read and send',
      message: `${readers.map(nodeLabel).join(', ')} reads the DMX512 line and ${onLine.map(nodeLabel).join(', ')} would send on it. A transceiver drives the line or listens to it, never both.`,
      fix: 'Switch the DMX node or the fixtures to Art-Net or sACN, or remove the fixtures.',
      nodeIds: [...readers.map((node) => node.id), ...ids], nodeLabel: nodeLabel(readers[0]),
    })
  }
  if (onLine.length > 0 && selectedFqbn && !selectedFqbn.startsWith('esp32:')) {
    issues.push({
      id: 'dmx-fixture-board', severity: 'error', category: 'board',
      title: 'DMX Fixture is incompatible with the selected board',
      message: 'The generated DMX512 sender writes an ESP32 UART.',
      fix: 'Choose an ESP32-family board in Board & Port, or set the fixtures to Art-Net or sACN.',
      nodeIds: ids, nodeLabel: nodeLabel(onLine[0]), action: 'choose-board',
    })
  }
  for (const issue of dmxAddressIssues(nodes, nodeLabel)) {
    issues.push({
      id: `dmx-fixture-${issue.id}-${issue.nodeIds.join('-')}`, severity: 'error', category: 'connection',
      title: issue.title, message: issue.detail, fix: issue.fix,
      nodeIds: issue.nodeIds, nodeLabel: nodeLabel(nodes.find((node) => node.id === issue.nodeIds[0])!),
      propertyKey: 'address',
    })
  }
  for (const node of fixtures) {
    const properties = node.data.properties as Record<string, unknown>
    if (!dmxFixtureTargetInvalid(properties)) continue
    issues.push({
      id: `${node.id}-dmx-fixture-target`, severity: 'error', category: 'connection',
      title: `${nodeLabel(node)} sends to an address that is not one`,
      message: `Send to is “${String(properties[DMX_FIXTURE_TARGET_PROPERTY]).trim()}”, which is not an IPv4 address a node can have, such as 192.168.1.60.`,
      fix: 'Type the Art-Net node’s address, or leave Send to empty to broadcast.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: DMX_FIXTURE_TARGET_PROPERTY,
    })
  }
  // One packet a universe: a fixture left on broadcast sends it to every node, the named ones included.
  for (const universe of dmxNetworkUniverses(nodes)) {
    if (universe.protocol !== 'Art-Net') continue
    const named = universe.fixtures.filter((node) => dmxFixtureArtNetTarget(node.data.properties as Record<string, unknown>))
    const open = universe.fixtures.filter((node) => !named.includes(node) && !dmxFixtureTargetInvalid(node.data.properties as Record<string, unknown>))
    if (named.length === 0 || open.length === 0) continue
    const addresses = [...new Set(named.map((node) => formatIpv4(dmxFixtureArtNetTarget(node.data.properties as Record<string, unknown>)!)))]
    issues.push({
      id: `dmx-fixture-broadcast-${universe.universe}`, severity: 'warning', category: 'connection',
      title: `Art-Net universe ${universe.universe} is broadcast`,
      message: `${open.map(nodeLabel).join(', ')} ${open.length === 1 ? 'has' : 'have'} no Send to address, and fixtures on one universe share its packet, so it is broadcast to every node on the network instead of sent to ${addresses.join(' and ')} alone.`,
      fix: `Type the node’s address in Send to on ${open.length === 1 ? nodeLabel(open[0]) : 'each of them'}, or clear it on ${named.length === 1 ? nodeLabel(named[0]) : 'the others'}.`,
      nodeIds: [...open, ...named].map((node) => node.id), nodeLabel: nodeLabel(open[0]), propertyKey: DMX_FIXTURE_TARGET_PROPERTY,
    })
  }
  for (const node of fixtures) {
    const properties = node.data.properties as Record<string, unknown>
    if (!dmxFixturePartMissing(properties)) continue
    issues.push({
      id: `${node.id}-dmx-fixture-part`, severity: 'warning', category: 'connection',
      title: `${nodeLabel(node)} names a fixture this version does not have`,
      message: `The fixture part ${dmxFixturePartId(properties)} is not installed, so its channels are the ones the project was saved with and each rests at 0 while unwired.`,
      fix: 'Install the fixture from the parts library, or choose another fixture.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: DMX_FIXTURE_PART_PROPERTY,
    })
  }
  return issues
}

export function findDmxFixtureErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return dmxFixtureValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

/**
 * What a collected pattern cannot do on the board. A show or Music Player
 * compiles each collected pattern on its own, as a render function that
 * returns a frame: it cannot see the bench's parts, and the host sketch hands
 * it none, so these would rest idle on the board while the preview played.
 * Refused rather than built silent.
 *
 * - A wired MIDI node set to DIN: no jack reader reaches it.
 * - A DMX fixture: nothing sends what it is given, on the line or the network.
 */
const COLLECTED_PATTERN_RULES: readonly {
  id: string
  /** Whether one pattern, its groups expanded, has the thing. */
  has: (flat: { nodes: StudioNode[]; edges: StudioEdge[] }) => boolean
  title: string
  /** `subject` is "One pattern in X" or "2 patterns in X"; `one` whether it is a single pattern. */
  message: (subject: string, one: boolean) => string
  fix: string
}[] = [
  {
    id: 'midi-din',
    has: (flat) => dinMidiInputs(flat.nodes).some((node) => flat.edges.some((edge) => edge.source === node.id)),
    title: 'DIN MIDI cannot be read inside a collected pattern',
    message: (subject, one) => `${subject} ${one ? 'reads' : 'read'} a MIDI node set to DIN. `
      + 'A show or Music Player draws each collected pattern on its own, out of reach of the MIDI interface, so the node would read nothing on the board.',
    fix: 'Open the pattern and set its MIDI node to Web MIDI, or take the pattern out of the collection.',
  },
  {
    id: 'dmx-fixture',
    has: (flat) => dmxFixtures(flat.nodes).length > 0,
    title: 'A DMX fixture cannot be sent from inside a collected pattern',
    message: (subject, one) => `${subject} ${one ? 'holds' : 'hold'} a DMX Fixture. `
      + 'A show or Music Player draws each collected pattern on its own and keeps only its frame, so the fixture would be sent nothing on the board.',
    fix: 'Move the DMX Fixture out of the pattern onto the main canvas, or take the pattern out of the collection.',
  },
  {
    // The show generator refuses it too (`buildPattern`), since its listener
    // starts in a setup() a collected pattern never runs; this says so first.
    id: 'ddp-input',
    has: (flat) => flat.nodes.some((node) => node.data.nodeType === 'DdpInput'),
    title: 'DDP Input cannot listen from inside a collected pattern',
    message: (subject, one) => `${subject} ${one ? 'holds' : 'hold'} a DDP Input. `
      + 'A show or Music Player draws each collected pattern on its own and never starts its network listener, so it would receive nothing on the board.',
    fix: 'Use DDP Input in a normal sketch, or take the pattern out of the collection.',
  },
]

/** Only a wired collection counts, as only that one is compiled. */
function collectedPatternValidationIssues(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const collection of nodes) {
    if (collection.data.nodeType !== 'PatternCollection' || !edges.some((edge) => edge.source === collection.id)) continue
    const ids = (collection.data.properties as Record<string, unknown>).patternIds
    if (!Array.isArray(ids)) continue
    const patterns = ids.flatMap((id) => {
      const group = typeof id === 'string' ? groups[id] : undefined
      return group ? [expandGroups(group.nodes, group.edges, groups)] : []
    })
    for (const rule of COLLECTED_PATTERN_RULES) {
      const count = patterns.filter(rule.has).length
      if (count === 0) continue
      issues.push({
        id: `${collection.id}-pattern-${rule.id}`, severity: 'error', category: 'show',
        title: rule.title,
        message: rule.message(`${count === 1 ? 'One pattern' : `${count} patterns`} in ${nodeLabel(collection)}`, count === 1),
        fix: rule.fix,
        nodeIds: [collection.id], nodeLabel: nodeLabel(collection),
      })
    }
  }
  return issues
}

export function findCollectedPatternErrors(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): string[] {
  return collectedPatternValidationIssues(nodes, edges, groups).map(validationIssueMessage)
}

/**
 * A Music Player set to Bluetooth is an A2DP speaker. That needs Bluetooth
 * Classic, which only the classic ESP32 has: the S2 has no Bluetooth at all,
 * and the S3, C3, C6 and H2 have Bluetooth Low Energy only, which a phone
 * cannot stream music over.
 */
function bluetoothPlayerValidationIssues(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string): GraphDiagnostic[] {
  const player = relevantMusicPlayer(nodes, edges)
  if (!player || musicPlayerSource(player) !== 'Bluetooth') return []
  const issues: GraphDiagnostic[] = []
  const label = nodeLabel(player)
  if (selectedFqbn && !isClassicEsp32Fqbn(selectedFqbn)) {
    issues.push({
      id: `${player.id}-bluetooth-board`, severity: 'error', category: 'board',
      title: 'Bluetooth music needs a classic ESP32',
      message: 'A phone streams music over Bluetooth Classic (A2DP). Only the classic ESP32 has it: '
        + 'the ESP32-S3, C3, C6 and H2 have Bluetooth Low Energy only, and the S2 has no Bluetooth.',
      fix: 'Choose a classic ESP32 board, or set Music Source to SD Card.',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  if (hasAudioOutputStage(nodes) && !i2sAudioStage(nodes)) {
    issues.push({
      id: `${player.id}-bluetooth-i2s`, severity: 'error', category: 'show',
      title: 'Bluetooth music needs an I2S amplifier or DAC',
      message: 'The Bluetooth player sends the phone’s music out over I2S. A power amplifier alone '
        + 'would need the internal DAC, which the Bluetooth player does not drive.',
      fix: 'Add a MAX98357A, or a PCM5102A or UDA1334A DAC to feed the power amplifier, on the Hardware tab.',
      action: 'open-audio-outputs',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  const nameProblem = bluetoothNameProblem((player.data.properties as Record<string, unknown>).bluetoothName)
  if (nameProblem) {
    issues.push({
      id: `${player.id}-bluetooth-name`, severity: 'error', category: 'show',
      title: 'The Bluetooth name cannot be used',
      message: nameProblem,
      fix: 'Set Bluetooth Name on the Music Player to a short name such as Design Studio.',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  if (networkUsedIn(nodes)) {
    issues.push({
      id: `${player.id}-bluetooth-radio`, severity: 'warning', category: 'board',
      title: 'Wi-Fi and Bluetooth music share one radio',
      message: 'The ESP32 has one 2.4 GHz radio. While the sketch also uses Wi-Fi or Ethernet networking, '
        + 'it takes turns with the Bluetooth stream, which can make the music stutter.',
      fix: 'Remove the network feature from this board if the music drops out.',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  return issues
}

/**
 * A Music Player set to Internet Radio streams over the shared network with
 * ESP32-audioI2S, so it needs an ESP32 with Wi-Fi (or a cable), an I2S stage
 * to play through, and at least one place its stations can come from. The
 * Wi-Fi name and addressing are the Board's, said by the network warnings.
 */
function radioPlayerValidationIssues(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string): GraphDiagnostic[] {
  const player = relevantMusicPlayer(nodes, edges)
  if (!player || musicPlayerSource(player) !== 'Internet Radio') return []
  const issues: GraphDiagnostic[] = []
  const label = nodeLabel(player)
  const props = player.data.properties as Record<string, unknown>
  if (selectedFqbn && (!selectedFqbn.startsWith('esp32:') || (!fqbnHasWifi(selectedFqbn) && !wiredNetworkIn(nodes)))) {
    issues.push({
      id: `${player.id}-radio-board`, severity: 'error', category: 'board',
      title: 'Internet radio needs an ESP32 with Wi-Fi',
      message: 'The radio streams stations with the ESP32 audio decoder over Wi-Fi. The selected board is not an ESP32 with a network.',
      fix: 'Choose an ESP32, ESP32-S3, C3 or C6 board, or set Music Source to SD Card.',
      nodeIds: [player.id], nodeLabel: label, action: 'choose-board',
    })
  }
  if (hasAudioOutputStage(nodes) && !i2sAudioStage(nodes)) {
    issues.push({
      id: `${player.id}-radio-i2s`, severity: 'error', category: 'show',
      title: 'Internet radio needs an I2S amplifier or DAC',
      message: 'The radio sends its stations out over I2S. A power amplifier alone would need the internal DAC, which the radio does not drive.',
      fix: 'Add a MAX98357A, or a PCM5102A or UDA1334A DAC to feed the power amplifier, on the Hardware tab.',
      action: 'open-audio-outputs',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  const stations = normalizeRadioStations(props.stations)
  const card = nodes.some((node) => node.data.nodeType === 'SDCard')
  const pageAdds = props.stationPage === true && !!getNetworkCredentials(player.id).accessCode
  if (stations.length === 0) {
    issues.push(card || pageAdds
      ? {
          id: `${player.id}-radio-stations`, severity: 'warning', category: 'show',
          title: 'No stations are built in',
          message: `The board will play only what ${card ? `${RADIO_CARD_PLAYLIST} on the card` : ''}${card && pageAdds ? ' or ' : ''}${pageAdds ? 'the phone page adds' : ''} holds.`,
          fix: 'Add a station on the Music Player, by URL or from the station search.',
          nodeIds: [player.id], nodeLabel: label,
        }
      : {
          id: `${player.id}-radio-stations`, severity: 'error', category: 'show',
          title: 'The radio has no stations',
          message: 'Internet Radio plays the stations listed on the Music Player, and the list is empty.',
          fix: 'Add a station on the Music Player, by URL or from the station search.',
          nodeIds: [player.id], nodeLabel: label,
        })
  }
  const invalid = invalidRadioStations(props.stations)
  if (invalid.length > 0) {
    issues.push({
      id: `${player.id}-radio-invalid`, severity: 'warning', category: 'show',
      title: `${invalid.length} station${invalid.length === 1 ? ' is' : 's are'} left out`,
      message: `Station ${invalid[0].index + 1}: ${invalid[0].problem} The board is built without ${invalid.length === 1 ? 'it' : 'them'}.`,
      fix: 'Remove the station and add it again with its stream URL.',
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  const codeProblem = props.stationPage === true ? radioAccessCodeProblem(getNetworkCredentials(player.id).accessCode) : null
  if (codeProblem) {
    issues.push({
      id: `${player.id}-radio-access-code`, severity: 'error', category: 'show',
      title: 'The station page access code cannot be used',
      message: codeProblem,
      fix: `Set an access code of ${RADIO_ACCESS_CODE_MIN} to ${RADIO_ACCESS_CODE_MAX} characters on the Music Player, or clear it to allow choosing stations only.`,
      nodeIds: [player.id], nodeLabel: label,
    })
  }
  return issues
}

export function findRadioPlayerErrors(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = ''): string[] {
  return radioPlayerValidationIssues(nodes, edges, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

export function findBluetoothPlayerErrors(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = ''): string[] {
  return bluetoothPlayerValidationIssues(nodes, edges, selectedFqbn)
    .filter((issue) => issue.severity === 'error')
    .map(validationIssueMessage)
}

export function findStepValueErrors(nodes: StudioNode[]): string[] {
  return stepValueValidationIssues(nodes).map(validationIssueMessage)
}

interface PlayerControlMappingIssue {
  id: string
  domain: 'volume' | 'brightness'
  nodeIds: string[]
  nodeLabel: string
  message: string
}

interface DirectControlCollisionIssue {
  id: string
  nodeIds: string[]
  nodeLabel: string
  title: string
  message: string
  fix: string
}

interface ShowEngineIssue {
  id: string
  severity: 'error' | 'warning'
  title: string
  message: string
  fix: string
  nodeIds: string[]
  nodeLabel: string
}

/**
 * The two nodes that run a collection, and the hardware each one needs.
 *
 * They used to be one node: a Music Player with no card attached *was* the
 * music-free show, which meant the difference between the two workflows was
 * invisible on the canvas and the failure — a player with nothing to play —
 * looked like a working graph. Now each says what it is, so each can be told
 * what it is missing.
 */
function showEngineIssues(nodes: StudioNode[], edges: StudioEdge[]): ShowEngineIssue[] {
  const issues: ShowEngineIssue[] = []
  // Straight, or through frame nodes the engine runs as its post-chain.
  const reachesOutput = (node: StudioNode): boolean => engineFrameOutputs(node, nodes, edges).length > 0

  for (const master of nodes.filter((node) => node.data.nodeType === 'PatternMaster')) {
    if (!reachesOutput(master)) continue
    const hasMusic = musicPlayerHasMusic(master, nodes)
    const hasAmplifier = hasAudioOutputStage(nodes)
    if (hasMusic && hasAmplifier) continue
    const missing = !hasMusic && !hasAmplifier
      ? 'an SD card and an amplifier'
      : !hasMusic ? 'an SD card' : 'an amplifier'
    issues.push({
      id: `${master.id}-player-hardware`,
      severity: 'error',
      title: `Music Player has no music to play — this build is missing ${missing}`,
      message: 'A Music Player plays music from a card, or from a phone over Bluetooth, and drives an amplifier. '
        + 'Without both a source and an amplifier, the build has no decoder, and the sketch renders this node as a black fill.',
      fix: hasMusic
        ? 'Add an amplifier on the Hardware tab, or swap the Music Player for a Pattern Slideshow, '
          + 'which runs the same collection on a timer and needs neither.'
        : 'Add the missing part on the Hardware tab, set Music Source to Bluetooth to play from a phone, '
          + 'or swap the Music Player for a Pattern Slideshow, which runs the same collection on a timer and needs neither.',
      nodeIds: [master.id],
      nodeLabel: nodeLabel(master),
    })
  }

  for (const slideshow of nodes.filter((node) => node.data.nodeType === 'PatternSlideshow')) {
    const collectionEdge = edges.find((edge) =>
      edge.target === slideshow.id && (edge.targetHandle ?? '') === 'patternset')
    if (!collectionEdge) {
      issues.push({
        id: `${slideshow.id}-patterns`,
        severity: 'warning',
        title: 'Pattern Slideshow has no patterns',
        message: 'No Pattern Collection is wired to the Pattern Slideshow.',
        fix: 'Connect a Pattern Collection pattern-set output to the Pattern Slideshow.',
        nodeIds: [slideshow.id],
        nodeLabel: nodeLabel(slideshow),
      })
    }

    // A slideshow hosts no decoder, so the decoder source has nothing to tap.
    // Caught here rather than on a bench, where it presents as a mic that never
    // hears anything.
    const audioEdge = edges.find((edge) =>
      edge.target === slideshow.id && (edge.targetHandle ?? '') === 'audio')
    const audioNode = audioEdge
      && nodes.find((node) => node.id === audioEdge.source && node.data.nodeType === 'Audio')
    // Audio Reactive fades on silence. With nothing to listen to, every frame
    // is silence, so the slideshow fades to black and stays there.
    if (!audioNode && (slideshow.data.properties as Record<string, unknown>).audioReactive === true) {
      issues.push({
        id: `${slideshow.id}-audio-reactive-unwired`,
        severity: 'error',
        title: 'Audio-reactive Pattern Slideshow has no audio',
        message: 'Audio Reactive fades the slideshow to black during silence. With no Audio node '
          + 'wired to it, the slideshow hears only silence and stays black.',
        fix: 'Wire an Audio node set to Microphone or Line Input into the slideshow\'s Audio input, '
          + 'or turn Audio Reactive off.',
        nodeIds: [slideshow.id],
        nodeLabel: nodeLabel(slideshow),
      })
    }
    if (audioNode) {
      const kind = selectedAudioCapabilityKind(
        nodes, (audioNode.data.properties as Record<string, unknown>).sourceId)
      if (kind === 'decoder') {
        issues.push({
          id: `${slideshow.id}-audio-decoder`,
          severity: 'error',
          title: 'Pattern Slideshow cannot listen to the Audio Decoder',
          message: 'The decoder is the Music Player’s own audio. A slideshow plays no files, '
            + 'so there is no decoded stream for it to analyse.',
          fix: 'Set the Audio node to Microphone or Line Input, or use a Music Player instead.',
          nodeIds: [slideshow.id, audioNode.id],
          nodeLabel: nodeLabel(audioNode),
        })
      }
    }
  }

  return issues
}

/** Check conflicting mappings across a complete chained Player Controls domain. */
function playerControlMappingIssues(nodes: StudioNode[], edges: StudioEdge[]): PlayerControlMappingIssue[] {
  const controls = nodes.filter((node) => node.data.nodeType === 'ControlMap')
  const byId = new Map(controls.map((node) => [node.id, node]))
  const neighbours = new Map(controls.map((node) => [node.id, new Set<string>()]))
  for (const edge of edges) {
    if (edge.targetHandle !== 'controlsIn' || !byId.has(edge.source) || !byId.has(edge.target)) continue
    neighbours.get(edge.source)?.add(edge.target)
    neighbours.get(edge.target)?.add(edge.source)
  }

  const issues: PlayerControlMappingIssue[] = []
  const visited = new Set<string>()
  for (const control of controls) {
    if (visited.has(control.id)) continue
    const component: string[] = []
    const pending = [control.id]
    visited.add(control.id)
    while (pending.length > 0) {
      const id = pending.pop()!
      component.push(id)
      for (const neighbour of neighbours.get(id) ?? []) {
        if (visited.has(neighbour)) continue
        visited.add(neighbour)
        pending.push(neighbour)
      }
    }

    const componentIds = new Set(component)
    const wiredHandles = new Set(edges
      .filter((edge) => componentIds.has(edge.target) && edge.targetHandle)
      .map((edge) => edge.targetHandle as string))
    for (const domain of ['volume', 'brightness'] as const) {
      const stepHandles = domain === 'volume' ? ['volumeUp', 'volumeDown'] : ['brightnessUp', 'brightnessDown']
      if (!wiredHandles.has(domain) || !stepHandles.some((handle) => wiredHandles.has(handle))) continue
      const first = byId.get(component[0])!
      issues.push({
        id: `player-controls-${component.slice().sort().join('-')}-${domain}`,
        domain,
        nodeIds: component,
        nodeLabel: nodeLabel(first),
        message: `${domain === 'volume' ? 'Volume' : 'Brightness'} has both an absolute control and up/down buttons in the same Player Controls chain`,
      })
    }
  }
  return issues
}

/**
 * A single physical action must not reach the same destination twice: once
 * directly and once through a Player Controls node bundle.
 *
 * Two separate buttons mapped to the same Play/Pause or LED Toggle action are
 * fine. The bad shape is one source output feeding both routes. LED outputs
 * apply their bundle and direct inputs in separate passes, so a doubled
 * blackout press toggles off and immediately back on; slideshow pattern steps
 * can similarly advance twice.
 */
function directControlCollisionIssues(nodes: StudioNode[], edges: StudioEdge[]): DirectControlCollisionIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const libraryByType = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))
  const controlMaps = new Set(nodes.filter((node) => node.data.nodeType === 'ControlMap').map((node) => node.id))
  const upstreamMaps = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.targetHandle !== 'controlsIn' || !controlMaps.has(edge.source) || !controlMaps.has(edge.target)) continue
    upstreamMaps.set(edge.target, [...(upstreamMaps.get(edge.target) ?? []), edge.source])
  }

  const upstreamClosure = (root: string): string[] => {
    const seen = new Set<string>()
    const pending = [root]
    while (pending.length > 0) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      pending.push(...(upstreamMaps.get(id) ?? []))
    }
    return [...seen]
  }

  const sourceKey = (edge: StudioEdge): string => `${edge.source}:${edge.sourceHandle ?? ''}`
  const issues: DirectControlCollisionIssue[] = []
  const seenIssues = new Set<string>()
  for (const destination of nodes) {
    const actionInputs = new Set(libraryByType.get(destination.data.nodeType)?.actionInputs ?? [])
    if (actionInputs.size === 0) continue
    const controlsEdges = edges.filter((edge) =>
      edge.target === destination.id
      && edge.targetHandle === 'controls'
      && controlMaps.has(edge.source))
    if (controlsEdges.length === 0) continue

    const bundledSources = new Map<string, { edge: StudioEdge; controlMapId: string }>()
    for (const controlsEdge of controlsEdges) {
      for (const controlMapId of upstreamClosure(controlsEdge.source)) {
        for (const controlEdge of edges) {
          if (controlEdge.target !== controlMapId) continue
          const action = playerControlFunction(controlEdge.targetHandle)
          if (!action || action.kind !== 'momentary' || !actionInputs.has(action.id)) continue
          bundledSources.set(`${action.id}|${sourceKey(controlEdge)}`, { edge: controlEdge, controlMapId })
        }
      }
    }
    if (bundledSources.size === 0) continue

    for (const directEdge of edges) {
      if (directEdge.target !== destination.id) continue
      const action = playerControlFunction(directEdge.targetHandle)
      if (!action || action.kind !== 'momentary' || !actionInputs.has(action.id)) continue
      const duplicate = bundledSources.get(`${action.id}|${sourceKey(directEdge)}`)
      if (!duplicate) continue
      const issueId = `direct-control-collision-${destination.id}-${action.id}-${directEdge.source}-${directEdge.sourceHandle ?? 'out'}`
      if (seenIssues.has(issueId)) continue
      seenIssues.add(issueId)
      const source = byId.get(directEdge.source)
      const controlMap = byId.get(duplicate.controlMapId)
      const sourceName = source ? nodeLabel(source) : directEdge.source
      const destinationName = nodeLabel(destination)
      const controlMapName = controlMap ? nodeLabel(controlMap) : 'Player Controls'
      issues.push({
        id: issueId,
        nodeIds: [directEdge.source, duplicate.controlMapId, destination.id],
        nodeLabel: destinationName,
        title: `${action.label} reaches ${destinationName} twice`,
        message: `${sourceName} sends ${action.label} to ${destinationName} both directly and through ${controlMapName}. `
          + 'That one press would be applied twice.',
        fix: 'Keep either the direct action wire or the Player Controls route for that source, not both.',
      })
    }
  }
  return issues
}

/**
 * I2C parts that cannot share the one bus the generated sketch starts.
 *
 * Two SDA/SCL pairs is legal wiring — an ESP32 has a second I2C host — but
 * every generator emits a single `Wire.begin`, so the devices on the other pair
 * simply never answer. That failure looks exactly like a bad solder joint from
 * the outside, which is why it is an error here rather than something to
 * discover with a multimeter.
 *
 * Any two I2C parts can disagree: this once asked only when a display was on
 * the bus, which was right while the RTC was the only other I2C part, and
 * stopped being right when a power monitor could sit beside it.
 */
/**
 * A wire from an Environment Sensor output its chip does not measure (humidity
 * on a BMP280, pressure on an AHT20 or SHT31). That output reads 0 for ever,
 * which looks like a dead sensor, so the wire is named.
 */
/**
 * A wire from a gyroscope output of an Accel & Gyro whose chip has none (a
 * LIS3DH). That output reads 0 for ever, so the wire is named.
 */
export function unmeasuredGyroOutputIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === 'MotionVectorInput')) {
    const spec = motionVectorSpec((sensor.data.properties as Record<string, unknown>).partId)
    if (!spec || motionVectorMeasuresGyro(spec)) continue
    if (!edges.some((edge) => edge.source === sensor.id && /^gyro[XYZ]$/.test(String(edge.sourceHandle)))) continue
    issues.push({
      id: `${sensor.id}-unmeasured-gyro`, severity: 'warning', category: 'connection',
      title: 'This sensor has no gyroscope',
      message: `${nodeLabel(sensor)} is ${/^[AEIOU]/.test(spec.device) ? 'an' : 'a'} ${spec.device}, an accelerometer only, so its three Gyro outputs always read 0.`,
      fix: 'Remove the wires from the Gyro outputs, or use a part with a gyroscope (an MPU-6050 or an LSM6DS3).',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor),
    })
  }
  return issues
}

export function unmeasuredEnvironmentOutputIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === 'EnvironmentInput')) {
    const spec = environmentSensorSpec((sensor.data.properties as Record<string, unknown>).partId)
    if (!spec) continue
    const measured = environmentMeasures(spec)
    for (const what of ['humidity', 'pressure'] as const) {
      if (measured[what] || !edges.some((edge) => edge.source === sensor.id && edge.sourceHandle === what)) continue
      issues.push({
        id: `${sensor.id}-unmeasured-${what}`, severity: 'warning', category: 'connection',
        title: `This sensor does not measure ${what}`,
        message: `${nodeLabel(sensor)} is ${/^[AEIOU]/.test(spec.device) ? 'an' : 'a'} ${spec.device}, which has no ${what} sensor, so its ${what} output always reads 0.`,
        fix: `Remove the wire from ${what}, or use a part that measures it (a BME280 measures all three).`,
        nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor),
      })
    }
  }
  return issues
}

function i2cBusValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []

  // A monitor strapped to an address its board cannot select is a part the
  // firmware talks to and nothing answers, which reads as a dead sensor.
  for (const monitor of nodes.filter((node) => node.data.nodeType === 'PowerMonitorInput')) {
    const props = monitor.data.properties as Record<string, unknown>
    if (powerMonitorAddress(props) !== null) continue
    issues.push({
      id: `${monitor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Power monitor address is not one its jumpers can select',
      message: `${nodeLabel(monitor)} is set to ${String(props.i2cAddress)}, but this board answers only on ${powerMonitorAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose the address matching the board\'s A0/A1 solder jumpers.',
      nodeIds: [monitor.id], nodeLabel: nodeLabel(monitor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'DistanceInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (distanceSensorTransport(props.partId) !== 'i2c' || distanceSensorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Distance sensor address is not one this sensor answers on',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${distanceSensorSpec(props.partId)?.device ?? 'sensor'} answers only on ${distanceSensorAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose 0x29 for one sensor. To put more than one on the bus, give each a different address from 0x30 to 0x33 and wire its SHDN or XSHUT pin.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const issue of distanceSensorBusIssues(nodes.map((node) => ({
    id: node.id,
    label: nodeLabel(node),
    properties: node.data.properties as Record<string, unknown>,
  })))) {
    issues.push({
      id: `distance-bus-${issue.propertyKey}-${issue.nodeIds.join('-')}`,
      severity: 'error',
      category: 'pins',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      nodeIds: issue.nodeIds,
      nodeLabel: 'Distance Sensor',
      propertyKey: issue.propertyKey,
    })
  }

  // The generic sensors are their catalogue part and nothing else: an id the
  // catalogue lacks (or one whose block is not this kind of sensor) has no
  // level, pull-up or calibration to generate from, and is never read as
  // some other part.
  for (const sensor of nodes.filter((node) => node.data.nodeType === DIGITAL_SENSOR_NODE_TYPE
    || node.data.nodeType === ANALOG_SENSOR_NODE_TYPE)) {
    const props = sensor.data.properties as Record<string, unknown>
    const digital = sensor.data.nodeType === DIGITAL_SENSOR_NODE_TYPE
    const spec = digital ? digitalSensorSpec(props.partId) : analogSensorSpec(props.partId)
    // A differential sensor is read across two ADC inputs; a controller pin reads one against ground.
    if (spec && !digital && analogSensorSpec(props.partId)?.differential && !isPartPinRef(props.pin)) {
      issues.push({
        id: `${sensor.id}-differential-pin`, severity: 'error', category: 'pins',
        title: `${nodeLabel(sensor)} needs an external ADC`,
        message: `${nodeLabel(sensor)} puts out the voltage between its S+ and S- pads, which can go below zero. A controller's analog pin reads one pad against ground, so it cannot read this part.`,
        fix: 'Add an ADC board (an ADS1115) and wire S+ and S- to one of its input pairs in the Hardware tab.',
        nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'pin',
      })
    }
    if (spec !== null) continue
    // A named id this version lacks is reported once, by the unknown-part rule.
    if (unknownPartId(sensor.data.nodeType, props) !== null) continue
    issues.push({
      id: `${sensor.id}-sensor-part`, severity: 'error', category: 'pins',
      title: `${digital ? 'Digital' : 'Analog'} sensor part is not available`,
      message: `${nodeLabel(sensor)} names the part "${String(props.partId ?? '')}", which this version of Design Studio does not have as a ${digital ? 'digital' : 'analog'} sensor, so it cannot say how to read the pin.`,
      fix: 'Replace it with a part from the Hardware shelf, or update Design Studio if the part needs a newer version.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'partId',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'LightInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (lightSensorTransport(props.partId) !== 'i2c' || lightSensorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: lightSensorDevice(props.partId) === 'BH1750FVI'
        ? 'Light sensor address is not one its ADDR pin can select'
        : 'Light sensor address is not one the part answers on',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${lightSensorDevice(props.partId) === 'BH1750FVI' ? 'BH1750' : lightSensorDevice(props.partId) ?? 'sensor'} answers only on ${lightSensorAddressOptions(props.partId).join(', ')}.`,
      fix: lightSensorDevice(props.partId) === 'BH1750FVI'
        ? `Choose ${formatLightSensorAddress(0x23)} with ADDR low, or ${formatLightSensorAddress(0x5c)} with ADDR tied high.`
        : `Choose ${lightSensorAddressOptions(props.partId).join(' or ')}: this chip has one fixed address.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'EnvironmentInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    const environmentSpec = environmentSensorSpec(props.partId)
    if (environmentTransport(props.partId) === 'gpio' || environmentAddress(props) !== null) continue
    const selectable = environmentAddressOptions(props.partId)
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Environment sensor address is not one the part can be set to',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${environmentSpec?.device ?? 'sensor'} answers only on ${selectable.join(', ')}.`,
      fix: environmentSpec?.device === 'BME280'
        ? `Choose ${formatEnvironmentAddress(0x77)} with SDO high, or ${formatEnvironmentAddress(0x76)} with SDO tied low.`
        : `Choose ${selectable.join(' or ')}, whichever the board's address strap is set to.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'MotionVectorInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (motionVectorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Accel & Gyro address is not one its address strap can select',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${motionVectorSpec(props.partId)?.device ?? 'sensor'} answers only on ${motionVectorAddressOptions(props.partId).join(', ')}.`,
      fix: `Choose ${motionVectorAddressOptions(props.partId).join(' or ')}, to match the board's address pad.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const driver of nodes.filter((node) => node.data.nodeType === 'PwmDriverOutput')) {
    const props = driver.data.properties as Record<string, unknown>
    if (pwmDriverAddress(props) !== null) continue
    issues.push({
      id: `${driver.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'PWM Driver address is not one its jumpers can select',
      message: `${nodeLabel(driver)} is set to ${String(props.i2cAddress)}, but this PCA9685 is offered only on 0x40 to 0x6F.`,
      fix: 'Choose 0x40 with no jumpers bridged, or the address its A0 to A5 pads select.',
      nodeIds: [driver.id], nodeLabel: nodeLabel(driver), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'TouchPadInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (touchPadAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Touch Pad address is not one its ADDR strap can select',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${touchPadSpec(props.partId)?.device ?? 'touch controller'} answers only on ${touchPadAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose 0x5A with ADDR on GND, 0x5B on 3V, 0x5C on SDA or 0x5D on SCL.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  const devices = i2cDevices(nodes)
  if (devices.length < 2) return issues
  const buses = new Map<string, { names: string[]; ids: string[] }>()
  for (const device of devices) {
    const role = (use: { nodeType: string; propertyKey: string }) =>
      busAssignmentFor(use.nodeType, use.propertyKey).role
    const sda = device.uses.find((use) => role(use) === 'sda')
    const scl = device.uses.find((use) => role(use) === 'scl')
    if (!sda || !scl) continue
    const key = `${sda.pin}/${scl.pin}`
    const named = nodes.find((node) => node.id === device.nodeId)
    const bus = buses.get(key) ?? { names: [], ids: [] }
    bus.names.push(named ? nodeLabel(named) : device.nodeType)
    bus.ids.push(device.nodeId)
    buses.set(key, bus)
  }
  if (buses.size < 2) return issues

  const described = [...buses]
    .map(([pins, bus]) => `${bus.names.join(' and ')} on SDA ${pins.split('/')[0]} / SCL ${pins.split('/')[1]}`)
    .join('; ')
  issues.push({
    id: 'i2c-split-bus', severity: 'error', category: 'pins',
    action: 'move-i2c-pins', repair: { kind: 'move-i2c-pins' },
    title: 'I2C parts are on more than one bus',
    message: `The generated sketch starts one I2C bus, but this build has ${buses.size}: ${described}.`,
    fix: 'Put every I2C part on the same SDA and SCL pins — sharing them is correct, and only the addresses have to differ.',
    nodeIds: [...buses.values()].flatMap((bus) => bus.ids),
    nodeLabel: 'I2C bus',
  })
  return issues
}

/**
 * A 3.3 V controller's ADC reference. A sensor that can swing above it, such as
 * a 5 V module, would clip or stress the pin (an ESP32 reads cleanly only up to
 * about 3.1 V with attenuation, so even a full 3.3 V output is near the limit).
 */
const ADC_REFERENCE_VOLTS_3V3 = 3.3

/**
 * An analog sensor whose output can go above what a 3.3 V board's ADC accepts.
 * A warning, not a blocker: a divider or a 3.3 V supply fixes it, and the part
 * may already be wired that way. 5 V families (AVR, Uno R4) and an unknown
 * board are left alone, since the reference there is not known to be lower.
 * A sensor on an external ADC's input is judged against that ADC's rail
 * instead (`adcRailValidationIssues`).
 */
function analogSensorRangeIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
  const family = boardFamily(nodes, fqbn)
  if (family === 'avr' || family === 'renesas' || family === 'unknown') return []
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === ANALOG_SENSOR_NODE_TYPE)) {
    const props = sensor.data.properties as Record<string, unknown>
    const spec = analogSensorSpec(props.partId)
    if (!spec || spec.differential || isPartPinRef(props.pin) || spec.adcRange.maxVolts <= ADC_REFERENCE_VOLTS_3V3) continue
    issues.push({
      id: `${sensor.id}-adc-range`, severity: 'warning', category: 'pins',
      title: 'Analog sensor can output more than the pin accepts',
      message: `${nodeLabel(sensor)} can output up to ${spec.adcRange.maxVolts} V, but this board's analog pins accept ${ADC_REFERENCE_VOLTS_3V3} V at most. A reading above that clips, and a higher voltage can damage the pin.`,
      fix: 'Power the module from 3.3 V if it allows it, or put a voltage divider (for example 10 kΩ and 20 kΩ) between its output and the pin.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'pin',
    })
  }
  return issues
}

/**
 * Where an external ADC's rail does not suit the controller or the parts on its
 * inputs (state/peripherals/adcExpander.ts). Warnings with a plain fix.
 */
function adcRailValidationIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return adcRailIssues(nodes, fqbn).map((issue): GraphDiagnostic => {
    const adc = name(issue.adcId)
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<AdcRailIssue['id'], { title: string; message: string; fix: string; propertyKey: string }> = {
      logic: {
        title: `${adc} runs from ${issue.railVolts} V but the controller's I2C lines are ${issue.logicVolts} V`,
        message: `${adc}'s part is powered from ${issue.railVolts} V, so its SDA and SCL work at ${issue.railVolts} V. ${issue.railVolts > issue.logicVolts
          ? `Its pull-ups lift the controller's ${issue.logicVolts} V bus pins past their supply.`
          : `It may not read the controller's ${issue.logicVolts} V highs reliably.`}`,
        fix: `Use an ADC board powered from ${issue.logicVolts} V, or fit an I2C level shifter on SDA and SCL.`,
        propertyKey: 'partId',
      },
      sensor: {
        title: `${part} can output more than ${adc} accepts`,
        message: `${part} can output up to ${issue.maxVolts} V, but ${adc} runs from ${issue.railVolts} V and reads ${issue.railVolts} V at most. A reading above that clips, and an input past the ADC's supply can damage it.`,
        fix: `Power the sensor from ${issue.railVolts} V if it allows it, or put a voltage divider between its output and the ADC input.`,
        propertyKey: 'pin',
      },
      axes: {
        title: `${part}'s axes are read against different rails`,
        message: `One axis is on ${adc}, which runs from ${issue.railVolts} V, and the other is read at ${issue.railVolts === issue.logicVolts ? 'another rail' : `the controller's ${issue.logicVolts} V`}. The stick has one supply, so one axis stops short of full travel or drives its input past its supply.`,
        fix: 'Put both axes on the same ADC, or both on controller pins.',
        propertyKey: 'xPin',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-adc-rail-${issue.id}`, severity: 'warning', category: 'power',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: issue.id === 'logic' ? adc : part,
    }
  })
}

export function findI2cBusErrors(nodes: StudioNode[]): string[] {
  return i2cBusValidationIssues(nodes).map(validationIssueMessage)
}

/**
 * Parts on the board's SPI host whose clock and data pins disagree.
 *
 * The sketch drives every SPI client through the one `SPI` object
 * (`codegen/helpers/spiBusCpp.ts`): the first to start it sets SCK and MOSI,
 * and a later client can add only a MISO. A colour panel and an SD card on
 * two pin sets both pass the pin checks and then one of them is deaf: the
 * card does not mount, or the panel stays dark. Its own chip select is each
 * part's; the clock and data lines have to be shared.
 *
 * The clients: every colour panel on SPI (a parallel panel and an XPT2046 on
 * lines of its own are bit-banged, not on the host), and the SD card when the
 * build mounts it (a player or show build, or SD Video). The Ethernet module
 * shares the host only on a one-host chip, and has its own rule there.
 */
function spiBusValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  const pin = (value: unknown) => (typeof value === 'number' && isValidPinNumber(value) ? value : null)
  const clients: { node: StudioNode; sck: number; mosi: number }[] = []
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = panel.data.properties as Record<string, unknown>
    if (tftTransportForProps(props) !== 'spi') continue
    const sck = pin(props.sckPin)
    const mosi = pin(props.mosiPin)
    if (sck !== null && mosi !== null) clients.push({ node: panel, sck, mosi })
  }
  const cardMounted = resolveBuildMode(nodes, edges).mode !== 'sketch'
    || nodes.some((node) => node.data.nodeType === 'SDVideo')
  const card = cardMounted ? nodes.find((node) => node.data.nodeType === 'SDCard') : undefined
  if (card) {
    const props = card.data.properties as Record<string, unknown>
    const sck = pin(props.sdSckPin)
    const mosi = pin(props.sdMosiPin)
    if (sck !== null && mosi !== null) clients.push({ node: card, sck, mosi })
  }
  const buses = new Map<string, typeof clients>()
  for (const client of clients) {
    const key = `${client.sck}/${client.mosi}`
    buses.set(key, [...(buses.get(key) ?? []), client])
  }
  if (buses.size < 2) return []
  const nodeIds = clients.map((client) => client.node.id)
  const described = [...buses.values()]
    .map((bus) => `${bus.map((client) => nodeLabel(client.node)).join(' and ')} on SCK ${bus[0].sck} / MOSI ${bus[0].mosi}`)
    .join('; ')
  // A CYD's card slot and panel are soldered to the board's two buses: there
  // are no pins to move, so the only advice is which part to leave out.
  const profile = selectedBoardProfile(nodes)
  const slot = profile ? integratedSdSlotForBoard(profile.id) : null
  const cardInSlot = !!card && !!profile && integratedPinsFor('SDCard', card.data.properties as Record<string, unknown>, profile.id) !== null
  if (slot && cardInSlot && profile) {
    return [{
      id: 'spi-split-bus', severity: 'error', category: 'pins',
      title: `The ${profile.label}'s card slot and panel are on separate SPI buses`,
      message: `The board wires its microSD slot and its panel to different SPI pins (${described}), and the generated sketch drives one SPI bus, so it cannot read the card while it draws on the panel.`,
      fix: 'Leave out the SD Card or the TFT Display in this build. A sketch that drives the second bus is not available yet.',
      nodeIds, nodeLabel: 'SPI bus',
    }]
  }
  return [{
    id: 'spi-split-bus', severity: 'error', category: 'pins',
    title: 'SPI parts are on more than one bus',
    message: `The generated sketch drives one SPI bus, which keeps the clock and data pins it starts on, but this build has ${buses.size}: ${described}.`,
    fix: 'Put every SPI part on the same SCK and MOSI pins (and MISO, where it reads) — sharing them is correct; each part keeps its own chip select.',
    nodeIds, nodeLabel: 'SPI bus',
  }]
}

export function findSpiBusErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return spiBusValidationIssues(nodes, edges).map(validationIssueMessage)
}

/**
 * Nodes this version cannot build: a part it does not have, or a pin or I2C bus
 * on another part. One error card per reason, naming the node and the id.
 *
 * A real blocker for Upload, said plainly with a way out, never a guess: the
 * node is kept as saved, left out of the generated code, and the project opens
 * fine in a version that knows the part. `build/parts/partResolution.ts` is the
 * one rule every kind goes through.
 */
export function unresolvedPartValidationIssues(nodes: StudioNode[], edges: StudioEdge[] = []): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = [
    ...expanderPinValidationIssues(nodes), ...adcChannelValidationIssues(nodes), ...muxChannelValidationIssues(nodes),
    ...i2cSegmentDisplayValidationIssues(nodes),
    ...tftLayoutFitValidationIssues(nodes, edges),
  ]
  // A pin on a GPIO expander or an external ADC is judged above, with what is wrong with it.
  const onExpander = new Set([...expanderPinUses(nodes), ...adcChannelUses(nodes)].map((use) => `${use.nodeId}:${use.key}`))
  // So is the bus of a part on an I2C multiplexer channel.
  const onMultiplexer = new Set(muxChannelUses(nodes).map((use) => use.nodeId))
  for (const { node, reasons } of unresolvedNodes(nodes)) {
    for (const reason of reasons) {
      if (reason.kind === 'pin' && onExpander.has(`${node.id}:${reason.key}`)) continue
      if (reason.kind === 'bus' && onMultiplexer.has(node.id)) continue
      const { title, detail, fix } = describeUnresolved(reason)
      const label = unresolvedNodeLabel(node)
      const id = reason.kind === 'part'
        ? `${node.id}-unknown-part${reason.property === 'dataLinkPartId' || reason.property === 'levelShifterPartId' ? `-${reason.property}` : ''}`
        : reason.kind === 'pin' ? `${node.id}-part-pin-${reason.key}` : `${node.id}-part-bus`
      issues.push({
        id, severity: 'error', category: reason.kind === 'part' ? 'connection' : 'pins',
        title, message: `${label}: ${detail}.`, fix,
        nodeIds: [node.id], nodeLabel: label,
        propertyKey: reason.kind === 'part' ? reason.property : reason.key,
      })
    }
  }
  return issues
}

export function findUnresolvedPartErrors(nodes: StudioNode[], edges: StudioEdge[] = []): string[] {
  return unresolvedPartValidationIssues(nodes, edges).map(validationIssueMessage)
}

/**
 * A colour panel whose glass is too small for the layout its source draws. The
 * fixed layouts were composed for 240-pixel panels; Now Playing and Show
 * Status do not fit a 128x160 or 80x160 glass, and drawing one anyway would
 * address rows the panel does not have. A panel showing a Screen Design draws
 * that instead and is not judged here.
 */
export function tftLayoutFitValidationIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = panel.data.properties as Record<string, unknown>
    const controller = tftControllerForProps(props)
    if (!controller || shownDesignId(props) !== '') continue
    const wire = edges.find((edge) => edge.target === panel.id && edge.targetHandle === 'display')
    const source = wire ? byId.get(wire.source) : undefined
    const kind = source ? DISPLAY_SOURCE_NODE_TYPES[source.data.nodeType] : undefined
    const layout: TransportDisplayLayout = asTransportDisplayLayout(props.tftLayout) === 'Diagnostics'
      ? 'Diagnostics'
      : (kind ? transportLayoutForKind(kind, props.tftLayout) : null) ?? 'Waiting'
    const size = tftRotatedSize(controller, asTftRotation(props.tftRotation))
    if (transportLayoutFits(layout, size.width, size.height, controller.round)) continue
    issues.push({
      id: `${panel.id}-tft-layout-fit`, severity: 'error', category: 'connection',
      title: `${nodeLabel(panel)} is too small for ${layout}`,
      message: `${layout} needs more room than this ${size.width}x${size.height} panel has, so part of it would be drawn off the glass.`,
      fix: 'Wire a Clock, a Power Monitor or an LED output to it, turn the panel the other way, or draw a Screen Design made for its size.',
      nodeIds: [panel.id], nodeLabel: nodeLabel(panel), propertyKey: 'tftLayout',
    })
  }
  return issues
}

/**
 * A segment module on the I2C bus (an HT16K33 backpack): an address its pads
 * cannot select.
 */
function i2cSegmentDisplayValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const modules = nodes.filter((node) => node.data.nodeType === 'SegmentDisplay'
    && segmentControllerIsI2c(segmentControllerFor(partById(String((node.data.properties as Record<string, unknown>).partId ?? ''))?.display?.controller)))
  if (modules.length === 0) return []
  const issues: GraphDiagnostic[] = []
  for (const module of modules) {
    const props = module.data.properties as Record<string, unknown>
    if (segmentI2cAddress(props) !== null) continue
    issues.push({
      id: `${module.id}-i2c-address`, severity: 'error', category: 'pins',
      title: '7-segment display address is not one its pads can select',
      message: `${nodeLabel(module)} is set to ${String(props.i2cAddress)}, but an HT16K33 answers only on ${SEGMENT_I2C_ADDRESSES.map(formatSegmentI2cAddress).join(', ')}.`,
      fix: 'Choose the address matching the board’s A0 to A2 solder pads; 0x70 with none bridged.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module), propertyKey: 'i2cAddress',
    })
  }
  return issues
}

/**
 * The parts on an I2C multiplexer channel, judged as one walk for the deploy
 * gate and Graph Health (state/peripherals/i2cMultiplexer.ts).
 *
 * Beside a missing multiplexer, a channel the chip lacks, a multiplexer loop
 * and one that cannot be reached, three address faults: two parts on one
 * channel answering on one address; a part behind a multiplexer sharing an
 * address with one in front of it (on the controller bus or a channel on the
 * way), which is heard whichever channel is open; and two multiplexers on
 * separate branches sharing an address, which the sketch cannot tell apart.
 */
function muxChannelValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = muxChannelUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  const faulty = muxChannelIssues(nodes)
  const issues = faulty.map((issue): GraphDiagnostic => {
    const mux = byId.get(issue.muxId)
    const chip = mux ? i2cMultiplexerChip(mux.data.properties as Record<string, unknown>) : null
    const part = name(issue.nodeId)
    const text: Record<MuxChannelIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is on an I2C multiplexer that is not on this board`,
        message: mux
          ? `${name(issue.muxId)} names no multiplexer part this version drives, or an address its pads cannot select, so there is no channel to open.`
          : 'The multiplexer it was wired to has been removed, or is on another board.',
        fix: 'Choose the controller bus or a multiplexer on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is on a channel the multiplexer does not have`,
        message: `${name(issue.muxId)} has ${chip?.channels ?? 0} channels, numbered from 0, and this is channel ${issue.channel}.`,
        fix: 'Choose one of the multiplexer’s own channels for it in the Hardware tab.',
      },
      loop: {
        title: `${part} is on a multiplexer loop`,
        message: `${name(issue.muxId)} sits, through its own channels, behind ${part}, so no channel on the way can be opened first.`,
        fix: 'Put the outermost multiplexer on the controller bus in the Hardware tab.',
      },
      upstream: {
        title: `${part} is behind a multiplexer that cannot be reached`,
        message: `${name(issue.muxId)} is itself on a channel that cannot be opened, so nothing behind it is heard.`,
        fix: `Fix the I2C bus of ${name(issue.muxId)} first.`,
      },
    }
    return {
      id: `${issue.nodeId}-i2c-multiplexer-${issue.id}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: [issue.nodeId], nodeLabel: part, propertyKey: 'i2cBus',
    }
  })

  const sound = uses.filter((use) => !faulty.some((issue) => issue.nodeId === use.nodeId))
  const addressOf = (id: string) => {
    const node = byId.get(id)
    return node ? i2cAddressFor(node.data.nodeType, node.data.properties as Record<string, unknown>) : null
  }
  // Each sound part by the channels opened to reach it, outermost first:
  // '' is the controller's own bus, the multiplexers on it among its parts.
  const keyOf = (hops: readonly { muxId: string; channel: number }[]) => hops.map((hop) => `${hop.muxId}#${hop.channel}`).join('/')
  const paths = new Map(sound.map((use) => {
    const node = byId.get(use.nodeId)
    return [use.nodeId, node ? muxChannelPath(nodes, node) ?? [] : []] as const
  }))
  const heard = new Map<string, Map<number, string>>([['', new Map()]])
  const hear = (key: string, address: number, nodeId: string) => {
    const at = heard.get(key) ?? new Map<number, string>()
    heard.set(key, at)
    if (!at.has(address)) at.set(address, nodeId)
  }
  for (const device of i2cDevices(nodes)) {
    const address = i2cAddressFor(device.nodeType, device.props)
    if (address !== null) hear('', address, device.nodeId)
  }
  for (const use of sound) {
    const address = addressOf(use.nodeId)
    if (address !== null) hear(keyOf(paths.get(use.nodeId) ?? []), address, use.nodeId)
  }
  const onChannel = new Map<string, string>()
  for (const use of sound) {
    const address = addressOf(use.nodeId)
    if (address === null) continue
    const part = name(use.nodeId)
    const path = paths.get(use.nodeId) ?? []
    // In front: the controller's bus, then each channel on the way. A part
    // there answers whichever channel further in is open.
    for (let depth = 0; depth < path.length; depth++) {
      const front = heard.get(keyOf(path.slice(0, depth)))?.get(address)
      if (front === undefined || front === use.nodeId) continue
      const where = depth === 0
        ? 'is on the controller bus'
        : `is on channel ${path[depth - 1].channel} of ${name(path[depth - 1].muxId)}, on the way to this one,`
      issues.push({
        id: `${use.nodeId}-i2c-multiplexer-address-in-front`, severity: 'error', category: 'pins',
        title: `${part} shares ${formatI2cAddress(address)} with a part in front of the multiplexer`,
        message: `${name(front)} ${where} and answers on ${formatI2cAddress(address)} too. A part in front of a multiplexer is heard whichever channel is open, so the two would answer together.`,
        fix: `Move ${name(front)} onto a channel of its own, or change the address of one of them.`,
        nodeIds: [use.nodeId, front], nodeLabel: part, propertyKey: 'i2cBus',
      })
      break
    }
    const slot = `${keyOf(path)}#${address}`
    const first = onChannel.get(slot)
    if (first === undefined) { onChannel.set(slot, use.nodeId); continue }
    issues.push({
      id: `${first}-${use.nodeId}-i2c-multiplexer-address-shared`, severity: 'error', category: 'pins',
      title: `${name(first)} and ${part} share a channel and an address`,
      message: `Both are on channel ${use.channel} of ${name(use.muxId)} and answer on ${formatI2cAddress(address)}.`,
      fix: 'Move one of them to a free channel.',
      nodeIds: [first, use.nodeId], nodeLabel: part, propertyKey: 'i2cBus',
    })
  }

  // The sketch names each multiplexer by its address, so two on separate
  // branches may not share one either. Two on one way in are the findings
  // above, and two on the controller's bus the general address clash.
  const muxKeys = new Map<number, { id: string; key: string }>()
  for (const mux of i2cMultiplexers(nodes)) {
    if (faulty.some((issue) => issue.nodeId === mux.id)) continue
    const address = i2cMultiplexerAddress(mux.data.properties as Record<string, unknown>)
    if (address === null) continue
    const key = keyOf(paths.get(mux.id) ?? [])
    const first = muxKeys.get(address)
    if (!first) { muxKeys.set(address, { id: mux.id, key }); continue }
    const related = (outer: string, inner: string) => outer === '' || inner === outer || inner.startsWith(`${outer}/`)
    if (related(first.key, key) || related(key, first.key)) continue
    const part = nodeLabel(mux)
    issues.push({
      id: `${first.id}-${mux.id}-i2c-multiplexer-address-reused`, severity: 'error', category: 'pins',
      title: `${name(first.id)} and ${part} are multiplexers on one address`,
      message: `Both answer on ${formatI2cAddress(address)}. They sit on separate channels, but the sketch tells each multiplexer which channel to open by its address.`,
      fix: 'Bridge a different address on one of them.',
      nodeIds: [first.id, mux.id], nodeLabel: part, propertyKey: 'i2cAddress',
    })
  }
  return issues
}

/**
 * The channels parts name on an external ADC, judged as one walk for the
 * deploy gate and Graph Health (state/peripherals/adcExpander.ts), as the
 * pins on a GPIO expander are below.
 */
/** An ADC's input pairs for a message: "A0 and A1, A0 and A3, ..." (S+ first). */
function pairList(chip: AdcExpanderChip | null): string {
  if (!chip) return 'none this version knows'
  return chip.differentialPairs.map(([positive, negative]) => `${chip.channelLabels[positive]} and ${chip.channelLabels[negative]}`).join(', ')
}

function adcChannelValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = adcChannelUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return adcChannelIssues(nodes).map((issue): GraphDiagnostic => {
    const adc = byId.get(issue.adcId)
    const chip = adc ? adcExpanderChip(adc.data.properties as Record<string, unknown>) : null
    const input = chip?.channelLabels[issue.channel] ?? `channel ${issue.channel}`
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<AdcChannelIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is wired to an external ADC that is not on this board`,
        message: adc
          ? `${name(issue.adcId)} names no ADC part this version drives, so there is no chip to read.`
          : 'The ADC it was wired to has been removed, or is on another board.',
        fix: 'Choose a controller analog pin or an ADC on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is wired to an input the ADC does not have`,
        message: `${name(issue.adcId)} has ${chip?.channels ?? 0} inputs, numbered from 0, and this is input ${issue.channel}.`,
        fix: 'Choose one of the ADC’s own inputs for it in the Hardware tab.',
      },
      shared: {
        title: `${issue.nodeIds.map(name).join(' and ')} share ${input}`,
        message: `Both are wired to ${input} of ${name(issue.adcId)}. An input carries one part.`,
        fix: 'Move one of them to a free input.',
      },
      pair: {
        title: `${part}'s S+ and S- are not an input pair`,
        message: `${part} reads the voltage between its S+ and S- pads, which ${name(issue.adcId)} measures only across one of its input pairs: ${pairList(chip)}.`,
        fix: 'Choose S+ and S- from one of those pairs in the Hardware tab.',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-adc-expander-${issue.id}-${issue.key}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: part, propertyKey: issue.key,
    }
  })
}

/**
 * The pins parts name on a GPIO expander, judged as one walk for the deploy
 * gate and Graph Health (state/peripherals/gpioExpander.ts).
 *
 * Each is an error, because the part is left out of the sketch until it is
 * put right. Every build reads an expander: the ordinary sketch directly, a
 * show and a music player through their control graph.
 */
function expanderPinValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = expanderPinUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return expanderPinIssues(nodes).map((issue): GraphDiagnostic => {
    const expander = byId.get(issue.expanderId)
    const chip = expander ? gpioExpanderChip(expander.data.properties as Record<string, unknown>) : null
    const pin = chip?.pinLabels[issue.pin] ?? `pin ${issue.pin}`
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<ExpanderPinIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is wired to a GPIO expander that is not on this board`,
        message: expander
          ? `${name(issue.expanderId)} names no expander part this version drives, so there is no chip to read.`
          : 'The expander it was wired to has been removed, or is on another board.',
        fix: 'Choose a controller pin or an expander on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is wired to a pin the expander does not have`,
        message: `${name(issue.expanderId)} has ${chip?.pins ?? 0} pins, numbered from 0, and this is pin ${issue.pin}.`,
        fix: 'Choose one of the expander’s own pins for it in the Hardware tab.',
      },
      'output-only': {
        title: `${part} cannot be read on ${pin}`,
        message: `${pin} of ${name(issue.expanderId)} is an output only on this chip, so an input wired to it always reads the same.`,
        fix: 'Move it to another pin of the expander.',
      },
      split: {
        title: `${part} has to be wholly on one GPIO expander`,
        message: 'A keypad is scanned a column at a time, so every row and column line has to be on the same expander, or every one on the controller.',
        fix: 'Move the rest of its row and column pins to the same expander in the Hardware tab, or all of them back to controller pins.',
      },
      'sink-only': {
        title: `${part} needs more current than ${name(issue.expanderId)} gives at high`,
        message: 'Its input is switched on by a high level, and this expander only pulls a pin low: high is a weak pull-up that cannot drive it.',
        fix: 'Wire it to a controller pin or an MCP23017, or use an active-low module.',
      },
      shared: {
        title: `${issue.nodeIds.map(name).join(' and ')} share ${pin}`,
        message: `Both are wired to ${pin} of ${name(issue.expanderId)}. A pin carries one part.`,
        fix: 'Move one of them to a free pin.',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-gpio-expander-${issue.id}-${issue.key}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: part, propertyKey: issue.key,
    }
  })
}

/**
 * Which generator this graph would actually be built by.
 *
 * Mirrors the upload path's own order: `sdShowConnected` (`utils/showUpload.ts`)
 * is tested before `isPatternShow`. Checking the graph shape without that order
 * said no to graphs that would have built fine, and an error nobody can act on
 * teaches people to ignore the drawer.
 *
 * `sdShowConnected` has two arms and only one was mirrored here, so a Show
 * Engine writing a timed show to a card — which builds the *player* sketch —
 * was reported as a show controller, and the same graph without a card, which
 * builds an ordinary sketch, was reported as one too. Neither mattered while
 * every generator but the normal one refused displays outright; both do now
 * that all three draw.
 *
 * One walk because two checks need it — what can draw a display, and what can
 * honour an LED output's run-time controls. They were about to be two copies.
 */
export type SelectedGenerator = 'sketch' | 'show' | 'player'

export function selectedGenerator(nodes: StudioNode[], edges: StudioEdge[]): SelectedGenerator {
  return resolveBuildMode(nodes, edges).mode
}

/**
 * LED-output blackout and dimming a show or player build would silently drop.
 *
 * `cppGenerator` emits these controls from the wired expression, because a
 * normal sketch evaluates the whole graph. The show and player generators do
 * not: they render collected patterns and a fixed transport, with no way to
 * evaluate an arbitrary node feeding an output's `enabled` pin. Emitting
 * nothing there would flash firmware that ignores a physical blackout button,
 * which is the same failure as a display left dark — the user's next move is
 * to suspect the wiring.
 *
 * The SD player has a real route for this and the message names it: Player
 * Controls' LED On/Off and Brightness reach the same place through the
 * transport bundle the player already reads.
 */
/**
 * Master Speed in a build whose clock is not the sketch's own.
 *
 * A music player's animation time *is* the track position — patterns are
 * synced to what is playing. Scaling that would slide the LEDs off the music,
 * so refusing here is the correct behaviour rather than a missing feature. A
 * show controller has separate wall and animation clocks, so its own Master
 * Speed slider is safe: dwell and transitions continue on elapsed seconds.
 * Its fixed template evaluates the same bounded scalar-control graph used by
 * display widgets and output controls, so a supported wire into Speed is live.
 */
function masterSpeedGeneratorErrors(
  nodes: StudioNode[], generator: SelectedGenerator,
): string[] {
  const knobs = nodes.filter((node) => node.data.nodeType === 'MasterSpeed')
  if (knobs.length === 0 || generator === 'sketch') return []
  const names = knobs.map((node) => nodeLabel(node)).join(', ')
  if (generator === 'player') {
    return [`${names}: a music-player build animates on the track's own position, so scaling time would slide the LEDs off the music. Remove it, or drive the patterns from a normal sketch.`]
  }
  return []
}

export function findOutputRuntimeIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
): { errors: string[] } {
  const build = resolveBuildMode(nodes, edges)
  const generator = build.mode
  if (generator === 'sketch') return { errors: expandGroups(nodes, edges, groups).errors }

  const speedErrors = masterSpeedGeneratorErrors(nodes, generator)
  const templateControls = generator === 'show'
    ? showControlRouting(nodes, edges, displayDocuments, build.engine?.id, groups)
    : generator === 'player'
      ? playerControlGraph(nodes, edges, displayDocuments, build.engine?.id, groups) : null
  // An output's own Enabled and Brightness fields are fixed values, which the
  // player sketch applies to that output's frame (playerConfigFromGraph's
  // outputEnabled/outputBrightness), so they need no rule here.
  if (generator === 'player') {
    return { errors: [...speedErrors, ...(templateControls?.errors ?? [])] }
  }
  const showOutputs = generator === 'show'
    ? showControlOutputIds(nodes, edges, build.engine?.id) : new Set<string>()

  // The show's Controls and scalar paths are resolved above. The SD player owns its own
  // transport latch rather than these per-output inputs.
  const RUNTIME_PORTS = new Set(['enabled', 'brightness', 'controls', 'ledToggle', 'brightnessUp', 'brightnessDown'])
  const wired = nodes.filter((node) => node.data.nodeType === 'MatrixOutput'
    && edges.some((edge) => edge.target === node.id
      && RUNTIME_PORTS.has(String(edge.targetHandle))
      && !(generator === 'show' && showOutputs.has(node.id))))
  if (wired.length === 0) return { errors: [...speedErrors, ...(templateControls?.errors ?? [])] }

  const errors: string[] = []
  const names = wired.map((node) => nodeLabel(node)).join(', ')
  errors.push(`${names}: a generated show controller cannot read these Enabled, Brightness or LED action wires. `
    + 'Wire supported controls to a slideshow LED output; use a normal sketch for other output routes.')

  return { errors: [...errors, ...speedErrors, ...(templateControls?.errors ?? [])] }
}

/**
 * Displays the selected build cannot actually drive.
 *
 * The rule this enforces is the display plan's blunt one: a generator either
 * emits a display and its bindings or it says why not. What it must never do is
 * build successfully and leave the part dark, because the first thing anyone
 * does then is doubt their wiring — and the wiring is fine.
 *
 * Two ways that happens. A generator with no display support at all will drop
 * the part outright. And the SD player, which does support displays, runs a
 * fixed template rather than a compiled graph, so it can read the Music Player
 * it is built around and nothing else; a display fed from a Wave has no value
 * to show there however reasonable the wire looks on the canvas.
 */
/** How each build path names itself in a sentence about what it cannot supply. */
const GENERATOR_LABELS: Record<'sketch' | 'show' | 'player', string> = {
  sketch: 'a normal sketch',
  show: 'a generated show controller',
  player: 'an SD player',
}

export function findDisplayGeneratorIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
): { errors: string[]; warnings: string[] } {
  const displays = nodes.filter((node) => DISPLAY_NODE_TYPES.has(node.data.nodeType))
  if (displays.length === 0) return { errors: [], warnings: [] }

  const errors: string[] = []
  const warnings: string[] = []

  /*
   * A display naming a module the catalogue does not have is a build nobody
   * can check.
   *
   * Everything downstream falls back to a plausible panel rather than
   * refusing — the controller resolvers to ST7789, the generators to their
   * own pin defaults — so the sketch is emitted against a guess, and the
   * guess is what gets flashed. Naming it here is the only place the *cause*
   * is visible; without it the graph reports either nothing at all or a
   * scattering of pin errors about a module the author never chose.
   */
  for (const display of displays) {
    // Scoped to the colour panel, which is where the claim is true. An OLED
    // or a segment module resolves its transport to a default rather than to
    // nothing, so its pins are still collected and still checked; only this
    // node had a reader that answered an unknown module with no pins at all.
    if (display.data.nodeType !== 'TransportDisplay') continue
    const props = display.data.properties as Record<string, unknown>
    const partId = String(props.partId ?? '')
    if (partById(partId)) continue
    errors.push(
      `${nodeLabel(display)} has no module selected${partId ? ` ("${partId}" is not a known part)` : ''}`
      + ', so its pins cannot be checked against the board. Choose the module on the node.',
    )
  }

  const build = resolveBuildMode(nodes, edges)
  const generator = build.mode
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const templateControls = generator === 'show'
    ? showControlRouting(nodes, edges, displayDocuments, build.engine?.id, groups)
    : generator === 'player'
      ? playerControlGraph(nodes, edges, displayDocuments, build.engine?.id, groups) : null
  const templateSourceIds = build.templateDisplaySourceIds ?? undefined
  const resolvedTft = new Map(playerDisplaysFromGraph(nodes as never, edges as never, {
    expressions: generator === 'show' ? SHOW_DISPLAY_EXPRESSIONS : undefined,
    kinds: generator === 'show' ? ['slideshow'] : generator === 'player'
      ? ['player'] : ['clock', 'player', 'slideshow'],
    controlSources: templateControls?.displaySources,
    sourceIds: templateSourceIds,
    ledStatusFor: templateControls?.ledStatusFor,
    clockFor: templateControls?.clockFor,
  }).tft.map((display) => [display.id, display]))

  // All three generators draw a configured display now:
  //
  //   normal sketch      cppGenerator          emits it from the node walk
  //   SD player          playerSketchGenerator resolves it against the player
  //   pattern show       showGenerator         resolves it against the show
  //
  // What still separates them is what each has to *say*. The player is holding
  // a file; the show is rotating patterns and has no music at all; a normal
  // sketch has neither and evaluates the wire itself. Those differences show
  // up below as unresolved ports and as a transport a Controls wire can reach,
  // not as a generator that leaves the part dark.
  // Geometry belongs to the panel, so every build path asks the panel — a
  // normal sketch had no equivalent check at all and emitted a landscape
  // design onto a portrait panel without a word. The template plan resolves
  // this through the same helper, so its copy of the message is dropped rather
  // than reported twice.
  const mountPlan = customDisplayMountPlan(nodes)
  for (const mounted of mountedCustomDisplays(nodes)) {
    const document = displayDocuments?.[mounted.documentId]
    if (!document) continue
    const issue = mountedSizeIssue(nodeLabel(mounted.document), mounted.geometry, document.designSize)
    if (issue) errors.push(issue)
  }
  // One LVGL pool serves every design this sketch mounts, and running out of
  // it stops the board at start-up, so the estimate warns before that.
  const poolWarning = customDisplayLvglPoolWarning([...new Set(mountPlan.mounted.map((mount) => mount.documentId))]
    .flatMap((id) => displayDocuments?.[id] ?? []))
  if (poolWarning) warnings.push(poolWarning)
  // A design nobody has plugged in is free to sit in the workspace — it costs
  // no RAM, bakes no images and blocks no build. What it cannot do is drive
  // anything: its widgets are never created, so a normal sketch referenced a
  // control variable it had not declared. The wire is the mistake, not the
  for (const issue of templateControls?.custom.errors ?? []) {
    if (!errors.includes(issue)) errors.push(issue)
  }

  /*
   * Widgets reading a field this build has no source for.
   *
   * A warning rather than an error, and deliberately so: a binding is often a
   * template's default — a Now Playing screen dropped on a panel before the
   * Music Player is wired — and the widget draws its own fallback text, the
   * same blank a fixed Now Playing layout leaves for the same missing reading.
   * Saying it once per panel and field is enough to explain a screen that looks
   * emptier than the editor did.
   */
  if (templateControls) {
    for (const { label, field } of templateControls.custom.unresolvedSources) {
      warnings.push(unresolvedBindingIssue(label, field, GENERATOR_LABELS[generator]))
    }
  } else {
    for (const mounted of mountPlan.mounted) {
      const document = displayDocuments?.[mounted.documentId]
      if (!document) continue
      // A normal sketch answers for a clock and nothing else: its Music Player
      // renders as a black fill and a Pattern Slideshow would have built the
      // show controller instead. The probe asks which fields the table holds,
      // not what they emit to.
      const kind = panelDisplaySourceKind(mounted.panel, nodes, edges)
      // A reading from another board answers exactly the fields its link
      // carries, which the partition chose from this panel's own bindings.
      const linked = linkedDisplayFieldsOf(mounted.panel, nodes, edges)
      const table = linked ?? normalSketchSourceExpressions(
        kind === 'clock' ? PROBE_CLOCK_EXPR : null,
        kind === 'ledOutput' ? PROBE_LED_STATUS : null,
        kind === 'powerMonitor' ? { volts: '_probeVolts', amps: '_probeAmps', watts: '_probeWatts' } : null,
      )
      const unresolved = resolveBoundWidgets(mounted.panel.data.properties.widgetSources, table).unresolved
      for (const { field } of unresolved) {
        warnings.push(unresolvedBindingIssue(nodeLabel(mounted.panel), field, GENERATOR_LABELS.sketch))
      }
    }
  }

  // The outputs this show renders, resolved once for every panel below.
  const renderedShowOutputs = generator === 'show'
    ? showControlOutputIds(nodes, edges, build.engine?.id) : null
  /** Panels whose glass belongs to an authored document rather than a layout. */
  const customMountedPanels = new Set(mountPlan.mounted.map((mount) => mount.panel.id))

  for (const display of displays.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = display.data.properties as Record<string, unknown>
    /*
     * A design set aside keeps its wires, and they read at rest in preview
     * and firmware alike. Worth one line, because the fixed layout on the
     * glass gives no hint that some controls elsewhere went quiet.
     */
    if (String(props.displayId ?? '') && !shownDesignId(props)) {
      const glass = nodes.find((node) => node.data.nodeType === 'TouchInput'
        && String((node.data.properties as Record<string, unknown>).panelId ?? '') === display.id)
      const restingWires = edges.filter((edge) => (
        (edge.source === glass?.id && parseDisplayWidgetPortId(String(edge.sourceHandle ?? ''))?.role === 'out')
        || (edge.target === display.id && parseDisplayWidgetPortId(String(edge.targetHandle ?? '')))
      )).length
      if (restingWires > 0) {
        warnings.push(`${nodeLabel(display)} is showing a fixed layout, so ${restingWires} `
          + `${restingWires === 1 ? 'wire' : 'wires'} to its screen design ${restingWires === 1 ? 'is' : 'are'} at rest. `
          + `Set Layout to ${CUSTOM_DESIGN_LAYOUT} to use ${restingWires === 1 ? 'it' : 'them'} again.`)
      }
    }
    if (!displayHasTouch(String(props.partId ?? ''))) continue
    if (tftTransportForProps(props) === 'spi') {
      const touch = xptTouchPinsForProps(props)
      const sharesClock = touch.sckPin === Number(props.sckPin ?? 18)
      const sharesData = touch.mosiPin === Number(props.mosiPin ?? 23)
      // A hardware transaction uses both host outputs; software SPI must not
      // reclaim either output from the panel's peripheral.
      if (sharesClock !== sharesData) {
        errors.push(`${nodeLabel(display)}: touch shares only part of the panel's SPI bus. `
          + 'Share both SCK and MOSI, or give touch its own SCK and MOSI pins.')
      }
    }
    /*
     * Touch leaves through the Touch node, not the panel.
     *
     * A panel has no outputs at all now — the digitiser is a separate chip and
     * became a node of its own, linked to the glass by `panelId`. This asked
     * whether the *panel* sourced a `controls` edge, which nothing can do, so
     * every branch below was unreachable and a genuinely misrouted touch panel
     * was reported as fine.
     */
    const touchNode = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String((node.data.properties as Record<string, unknown>).panelId ?? '') === display.id)
    // Controls that leave over a board link are answered on the board that
    // receives them, which sees the bundle arrive like any other.
    const controlsWired = !!touchNode
      && edges.some((edge) => edge.source === touchNode.id && edge.sourceHandle === 'controls'
        && nodeById.get(edge.target)?.data.nodeType !== BOARD_LINK_OUT_NODE_TYPE)
    // A fixed panel's touch regions are transport and volume — no layout emits
    // pattern intent — so an LED output's latch is the only thing it can
    // command outside a player build. In a show it has to be an output that
    // show actually renders: a latch on an output the slideshow never draws to
    // is a wire to a part of the graph the controller does not build.
    const destinations = touchNode
      ? controlChainDestinations(touchNode.id, edges as never, nodeById as never)
      : new Set<string>()
    const reachesOutput = [...destinations].some((id) =>
      nodeById.get(id)?.data.nodeType === 'MatrixOutput'
      && (renderedShowOutputs === null || renderedShowOutputs.has(id)))
    const resolved = resolvedTft.get(display.id)
    const touchActions = resolved
      ? transportTouchRegions(resolved.controller, resolved.rotation, resolved.layout)
      : []
    /*
     * A panel showing a screen design has no fixed layout to sample: its
     * Controls carry whichever of the design's widgets a template gave a job
     * (Previous, Play, Next, Volume...), and nothing else. So the questions are
     * the design's, not the layout's — every branch below reads the resolved
     * fixed layout, which is Waiting here, and would repair the wrong thing.
     */
    if (controlsWired && customMountedPanels.has(display.id)) {
      const document = displayDocuments?.[String(props.displayId ?? '')]
      // Asked without the Touch node, so a control also wired individually
      // still counts: it has a job either way, and "has none" would be false.
      const fields = new Set(document
        ? designControlBundle(display, document, nodes, edges).map((control) => control.field)
        : [])
      const lampFields = ['ledToggle', 'brightness'].some((field) => fields.has(field as never))
      const reachesEngine = !!build.engine && destinations.has(build.engine.id)
      if (fields.size === 0) {
        errors.push(
          `${nodeLabel(display)}${NO_CONTROLS_TO_CARRY} `
          + 'Only controls a template placed (Previous, Play, Next, Volume, Brightness, Blackout) travel on Controls; '
          + "wire any other widget's own output on the Touch node to what it should command, or disconnect Controls.",
        )
      } else if (generator === 'player' && !reachesEngine) {
        errors.push(
          `${nodeLabel(display)} has its Touch node's Controls wired, but that chain does not reach Music Player. `
          + 'Complete the control chain so the player sketch samples touch, or disconnect Controls.',
        )
      } else if (generator !== 'player' && !reachesOutput && !(generator === 'show' && reachesEngine)) {
        errors.push(
          `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach anything this build can act on. `
          + "Wire it through to an LED output's Controls input, or disconnect it.",
        )
      } else if (generator === 'sketch' && !lampFields) {
        errors.push(
          `${nodeLabel(display)}'s screen design carries only music transport on Controls, which an LED output cannot use. `
          + 'Add Brightness or Blackout controls to the design, or export a music-player build through Upload show to SD.',
        )
      }
    } else if (controlsWired && generator === 'sketch' && !reachesOutput) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach anything a normal sketch can act on. `
        + "Wire it through to an LED output's Controls input to drive blackout and brightness, "
        + 'disconnect it to use the panel as a read-only display, or export a music-player build through Upload show to SD.',
      )
    } else if (controlsWired && generator === 'show' && !reachesOutput) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but the chain does not reach a slideshow LED output's Controls input. `
        + 'A show has no transport to command from a fixed screen; '
        + 'disconnect Controls for a read-only display, or use a music-player build for music actions.',
      )
    } else if (controlsWired && generator === 'player'
      && (!build.engine || !destinations.has(build.engine.id))) {
      errors.push(
        `${nodeLabel(display)} has its Touch node's Controls wired, but that chain does not reach Music Player. `
        + 'Complete the control chain so the player sketch samples touch, or disconnect Controls to use the panel as read-only.',
      )
    } else if (controlsWired && generator === 'player' && touchActions.length === 0) {
      errors.push(`${nodeLabel(display)} resolves to the read-only ${resolved?.layout ?? 'Waiting'} layout, so its Touch node emits no actions. `
        + "Wire Music Player to the panel's Display input and choose Now Playing or Fixed Transport, "
        + "or disconnect the Touch node's Controls.")
    } else if (controlsWired && generator !== 'player' && reachesOutput) {
      const actionDescription = touchActions.length > 0
        ? 'only music transport and volume actions, which an LED output cannot consume'
        : 'no touch actions'
      errors.push(`${nodeLabel(display)} resolves to ${resolved?.layout ?? 'Waiting'}, which has ${actionDescription}. `
        + 'Give the panel a screen design whose Toggle and Slider outputs drive the LED output for blackout and brightness, '
        + "or disconnect the Touch node's Controls to keep this fixed screen read-only.")
    }
    const calibrationProps = (touchNode?.data.properties ?? props) as Record<string, unknown>
    const raw = (key: string, fallback: number) => {
      const value = Number(calibrationProps[key] ?? fallback)
      return Number.isFinite(value) ? value : fallback
    }
    const xMin = raw('touchXMin', 200)
    const xMax = raw('touchXMax', 3900)
    const yMin = raw('touchYMin', 200)
    const yMax = raw('touchYMax', 3900)
    if (xMin < 0 || xMax > 4095 || xMin >= xMax || yMin < 0 || yMax > 4095 || yMin >= yMax) {
      errors.push(`${nodeLabel(display)} has invalid touch calibration. Each minimum must be below its maximum and all four raw XPT2046 values must be between 0 and 4095.`)
    }
  }

  // A collection too big to picture bakes nothing, and the panel then says
  // "NO PATTERNS" — the same thing it says for a browser wired to nobody. The
  // difference matters and only this message carries it.
  for (const { display, issue } of browserThumbnailIssues(nodes, edges, templateSourceIds)) {
    errors.push(`${nodeLabel(display)}: ${issue}`)
  }

  // Both template generators resolve a display's ports against what the
  // template itself knows, so both can be handed a wire they cannot read. Same
  // walk, same message shape, and the table is the generator's own — a show
  // controller reports every song wire, because it has no song.
  if (generator === 'player' || generator === 'show') {
    const template = generator === 'show'
      ? {
        expressions: SHOW_DISPLAY_EXPRESSIONS,
        kinds: ['slideshow'] as const,
        label: 'show controller sketch',
        fix: 'the Pattern Slideshow this show runs on',
      }
      : {
        expressions: undefined,
        kinds: ['player'] as const,
        label: 'SD player sketch',
        fix: 'the Music Player this build plays from',
      }
    for (const issue of playerDisplaysFromGraph(
      nodes as never, edges as never, {
        expressions: template.expressions,
        kinds: template.kinds,
        controlSources: templateControls?.displaySources,
        sourceIds: templateSourceIds,
        ledStatusFor: templateControls?.ledStatusFor,
        clockFor: templateControls?.clockFor,
      },
    ).unresolved) {
      const display = nodes.find((node) => node.id === issue.display)
      // A simple panel has one content input, so name it as one thing rather
      // than as a port id nobody typed.
      const what = issue.port === 'display' ? 'its Display input' : issue.port
      warnings.push(
        `${display ? nodeLabel(display) : 'A display'}: ${what} is wired to ${issue.source}, which the ${template.label} cannot read. `
        + `On the device that panel stays blank — wire it to ${template.fix}, or drive the display from a normal sketch.`,
      )
    }
  }

  return { errors, warnings }
}

export interface PanelEnableRecoveryIssue {
  panelId: string
  touchNodeId: string
  panelLabel: string
  message: string
  fix: string
}

/**
 * A panel whose only way back on is the glass it just turned off.
 *
 * Enabled is one runtime signal with one meaning everywhere: dark, no touch
 * read, widget outputs at rest. That contract is what makes this shape a trap
 * rather than a bug — the firmware is behaving exactly as specified, and the
 * panel is simply unreachable until the board is reflashed or power-cycled.
 *
 * Deliberately not repaired by waking the panel on the next press, and not by
 * quietly converting the toggle into a momentary control: either would make
 * Enabled mean something different on this panel than on every other one, and
 * the user asked for a latch. It is reported so the consequence is visible at
 * the moment the connection is drawn, and left to the user to answer — usually
 * with a physical button, a schedule, or a second panel.
 *
 * The rule is the unambiguous one: warn only when the panel's own Touch node
 * is the *sole* origin of the signal. An origin is a node in the upstream
 * closure of Enabled with nothing feeding it, so a Toggle, a Player Controls node or
 * any amount of logic between the glass and the panel is seen through. A graph
 * that also mixes in some constant is not flagged, which can miss a contrived
 * shape; that is the right way to be wrong here, because a warning that fires
 * on a correct graph is what teaches people to stop reading the drawer.
 */
export function findPanelEnableRecoveryIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
): PanelEnableRecoveryIssue[] {
  const panels = nodes.filter((node) => node.data.nodeType === 'TransportDisplay')
  if (panels.length === 0) return []

  const incoming = new Map<string, StudioEdge[]>()
  for (const edge of edges) incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge])

  const issues: PanelEnableRecoveryIssue[] = []
  for (const panel of panels) {
    const enabledEdges = (incoming.get(panel.id) ?? []).filter((edge) => edge.targetHandle === 'enabled')
    if (enabledEdges.length === 0) continue
    const touchNode = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String(node.data.properties.panelId ?? '') === panel.id)
    if (!touchNode) continue

    // Upstream closure of Enabled, collecting the nodes nothing feeds.
    const origins = new Set<string>()
    const seen = new Set<string>()
    const pending = enabledEdges.map((edge) => edge.source)
    while (pending.length > 0) {
      const id = pending.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const sources = (incoming.get(id) ?? []).map((edge) => edge.source)
      if (sources.length === 0) origins.add(id)
      else pending.push(...sources)
    }
    if (origins.size !== 1 || !origins.has(touchNode.id)) continue

    const label = nodeLabel(panel)
    issues.push({
      panelId: panel.id,
      touchNodeId: touchNode.id,
      panelLabel: label,
      message: `${label} is switched off by its own touchscreen and by nothing else. `
        + 'A panel that is off reads no touch, so the control that turned it off cannot turn it back on '
        + 'and the screen stays dark until the board is restarted.',
      fix: 'Give Enabled a second source the panel does not own — a physical button, a schedule, or a '
        + 'control on another panel. Combine the two with a logic node rather than replacing this wire.',
    })
  }
  return issues
}

interface InertControlIssue {
  id: string
  reason: 'unplaced' | 'unconnected'
  /** A control a template gave a job, which the Touch node's Controls wire
   *  would carry; reported per panel rather than per control. */
  templateRole: boolean
  panelId: string
  touchNodeId: string
  displayId: string
  widgetId: string
  widgetLabel: string
  panelLabel: string
}

/**
 * Touch controls that exist and are doing nothing, in both directions.
 *
 * A control created by wiring it and never placed is the one worth saying out
 * loud: the firmware can read it and no finger can reach it, and there is
 * nothing on the canvas to see, because the widget lives in a screen design
 * one workspace away. The other direction — placed, driving nothing — is
 * visible in the designer but not from the graph.
 *
 * Warnings, and nothing is removed. A control drawn before its wire, or wired
 * before it is composed onto the screen, is an ordinary half-finished state
 * rather than a fault, and deleting either half to resolve it would throw away
 * work the author has not finished doing.
 *
 * The third inert cause — wired to a property the node currently ignores —
 * is deliberately **not** reported here. It is already said on the wire, it is
 * one dropdown away from being live, and a Geometry Field with a knob belonging
 * to another variant is a correct graph; a warning that fires on one of those
 * teaches people to stop reading the drawer.
 */
function inertControlIssues(
  nodes: StudioNode[],
  edges: StudioEdge[],
  displayDocuments?: DisplayDocumentRegistry,
): InertControlIssue[] {
  if (!displayDocuments) return []
  const issues: InertControlIssue[] = []
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    // A design set aside for a fixed layout is not on the glass at all, so
    // "no finger can reach it" is true of every control and says nothing.
    const displayId = shownDesignId(panel.data.properties)
    const document = displayId ? displayDocuments[displayId] : undefined
    if (!document) continue
    const touch = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String(node.data.properties.panelId ?? '') === panel.id)
    if (!touch) continue

    const wired = displayControlEdges(displayId, nodes, edges)
    // A template's controls travel on the Touch node's one Controls wire, so
    // once that wire exists they have their jobs without a cable each.
    const controlsWired = edges.some((edge) => edge.source === touch.id && edge.sourceHandle === 'controls')
    for (const widget of document.widgets) {
      const templateRole = displayWidgetIsControl(widget.type)
        && normalizeDisplayControlRole(widget.properties?.controlRole) !== null
      if (templateRole && controlsWired) continue
      const reason = displayControlInertReason(widget, wired.get(widget.id), nodes)
      if (reason !== 'unplaced' && reason !== 'unconnected') continue
      issues.push({
        id: `${panel.id}-${widget.id}-${reason}`,
        reason,
        templateRole,
        panelId: panel.id,
        touchNodeId: touch.id,
        displayId,
        widgetId: widget.id,
        widgetLabel: widget.label.trim() || widget.type,
        panelLabel: nodeLabel(panel),
      })
    }
  }
  return issues
}

interface SignalRangeIssue {
  edgeId: string
  sourceId: string
  targetId: string
  targetLabel: string
  message: string
  fix: string
  title: string
  /** The same fact in one line, for the status bar at connection time. */
  hint: string
  /** The domain the target reads, so the drawer's fix can fill it in. */
  range: SignalRangeMismatch
}

/**
 * Wires carrying a 0–1 signal into an input that reads some other domain.
 *
 * The graph on screen is the graph the author drew — nothing is disconnected,
 * nothing errors, the pattern just sits nearly dark. That is the expensive
 * kind of mistake, and the only place it can be caught is here, by comparing
 * what the source promises against the slider the target reads. See
 * `nodes/shared/signalRange.ts` for why one side is derived and the other listed.
 */
function signalRangeIssues(nodes: StudioNode[], edges: StudioEdge[]): SignalRangeIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const issues: SignalRangeIssue[] = []
  for (const edge of edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) continue
    const sourceRange = outputSignalRange(source.data.nodeType, edge.sourceHandle, source.data.properties)
    if (!sourceRange) continue
    const range = signalRangeMismatch(target.data.nodeType, edge.targetHandle, sourceRange)
    if (!range) continue
    const sourcePort = (source.data.outputs as { id: string; label?: string }[] | undefined)
      ?.find((port) => port.id === edge.sourceHandle)
    const targetPort = (target.data.inputs as { id: string; label?: string }[] | undefined)
      ?.find((port) => port.id === edge.targetHandle)
    const sourceName = `${nodeLabel(source)} ${sourcePort?.label ?? edge.sourceHandle}`
    const targetName = `${nodeLabel(target)} ${targetPort?.label ?? edge.targetHandle}`
    const span = formatSignalRange(range)
    const sourceSpan = formatSignalRange(sourceRange)
    issues.push({
      edgeId: String(edge.id),
      sourceId: source.id,
      targetId: target.id,
      targetLabel: nodeLabel(target),
      title: `${targetName} reads ${span}, not 0–1`,
      message: `${sourceName} carries ${sourceSpan}, which does not match ${targetName}'s ${span} range.`,
      fix: `Insert a Map Range between them with In ${sourceSpan} and Out ${span}.`,
      hint: sourceRange.min === 0 && sourceRange.max === 1
        ? `${targetName} reads ${span}, not 0–1 — insert a Map Range with Out ${span}`
        : `${targetName} reads ${span}, not ${sourceSpan} — insert a Map Range with Out ${span}`,
      range,
    })
  }
  return issues
}

export function findSignalRangeWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return signalRangeIssues(nodes, edges).map((issue) => `${issue.message} ${issue.fix}`)
}

/**
 * The same finding, one line, for the moment the wire is drawn.
 *
 * A range mismatch is a fact about the two ports, not about how finished the
 * graph is, so it is the one thing worth saying immediately: it is already
 * wrong and no later wiring makes it right. Everything else Graph Health
 * reports can be transiently true halfway through building a patch, which is
 * why the drawer keeps it and the canvas does not.
 */
export function findSignalRangeHints(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return signalRangeIssues(nodes, edges).map((issue) => issue.hint)
}

/**
 * One control given two jobs on the same Player Controls node.
 *
 * A press is one event, so a button wired to both Brightness Up and
 * Brightness Down sends +step and -step in the same frame and nets to
 * nothing; a pair that does not cancel is still one press doing two things,
 * which no physical control can be read as doing. Every row is a port that
 * accepts the wire, so nothing stops it being drawn; this is where it is said.
 */
function sharedControlSourceIssues(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const jobsBySource = new Map<string, { target: StudioNode; source: StudioNode; functions: string[] }>()
  for (const edge of edges) {
    const target = byId.get(edge.target)
    const source = byId.get(edge.source)
    if (!target || !source || target.data.nodeType !== 'ControlMap') continue
    const entry = playerControlFunction(edge.targetHandle)
    if (!entry) continue
    const key = `${edge.target}|${edge.source}|${edge.sourceHandle ?? ''}`
    const existing = jobsBySource.get(key)
    if (existing) existing.functions.push(entry.label)
    else jobsBySource.set(key, { target, source, functions: [entry.label] })
  }
  const issues: string[] = []
  for (const { target, source, functions } of jobsBySource.values()) {
    if (functions.length < 2) continue
    issues.push(
      `${nodeLabel(source)} drives ${functions.length} controls on ${nodeLabel(target)} `
      + `(${functions.join(', ')}). One press cannot mean two things — `
      + 'give each job its own control, or disconnect the wires you do not want.',
    )
  }
  return issues
}

/**
 * The buttons that do a continuous job in steps, by that job's id: up then
 * down, or previous then next.
 *
 * Only the pairing lives here. The words come from the node the wire lands
 * on, so advice names rows the author can find there — Previous Pattern and
 * Next Pattern for Pattern Selection, not a "Pattern Selection Up" that no
 * node has.
 */
const CONTINUOUS_CONTROL_STEPPERS: Readonly<Record<string, readonly [string, string]>> = {
  volume: ['volumeUp', 'volumeDown'],
  brightness: ['brightnessUp', 'brightnessDown'],
  patternSelect: ['patternPrevious', 'patternNext'],
}

const LIBRARY_BY_TYPE = new Map(NODE_LIBRARY.map((definition) => [definition.type, definition]))

interface PortLike { id: string; label: string; dataType: string }

/** An input as this node declares it: its own minted ports first, then the library's. */
function declaredInput(node: StudioNode, id: string | null | undefined): PortLike | undefined {
  const own = (node.data as { inputs?: readonly PortLike[] }).inputs?.find((port) => port.id === id)
  return own ?? LIBRARY_BY_TYPE.get(node.data.nodeType)?.inputs.find((port) => port.id === id)
}

/** An output in words, including a Button's rows, which live in its properties. */
function outputPortName(node: StudioNode, handle: string | null | undefined): string {
  const own = (node.data as { outputs?: readonly PortLike[] }).outputs
  const library = LIBRARY_BY_TYPE.get(node.data.nodeType)?.outputs ?? []
  const button = node.data.nodeType === 'ButtonBank'
    ? buttonBankEntryForHandle((node.data.properties as Record<string, unknown>).buttons, handle) : undefined
  const ports = own?.length ? own : library
  const port = button?.label ?? ports.find((entry) => entry.id === handle)?.label
  return port && (button || ports.length > 1) ? `${nodeLabel(node)}’s ${port}` : nodeLabel(node)
}

/**
 * Whether an input is one of the jobs a physical control is given.
 *
 * Player Controls has a row per job, and every node a Controls wire can end
 * at also takes some jobs as wires of their own — an LED output's Brightness,
 * Music Player's Volume and Next. A port named for a job, of that job's type,
 * on a node that reads the Controls bundle means that job, which is what lets
 * one rule judge both.
 */
function controlJobInput(target: StudioNode, handle: string | null | undefined): PlayerControlFunction | undefined {
  const entry = playerControlFunction(handle)
  if (!entry) return undefined
  if (target.data.nodeType === 'ControlMap') return entry
  if (declaredInput(target, 'controls')?.dataType !== 'playercontrols') return undefined
  return declaredInput(target, entry.id)?.dataType === entry.dataType ? entry : undefined
}

/**
 * A press driving a level, or a level driving a press.
 *
 * `portsCompatible` lets bool and float interconvert, which is right for
 * arithmetic and wrong for a physical control: a button on Volume or on an
 * LED output's Brightness jumps between off and full — and rests at off, so
 * the fixture stays dark until somebody holds the button — while a knob on
 * Play / Pause fires each time it passes halfway.
 */
function controlKindMismatch(
  target: StudioNode,
  edge: StudioEdge,
  source: StudioNode | undefined,
): { title: string; message: string; fix: string } | null {
  const entry = controlJobInput(target, edge.targetHandle)
  if (!entry || !source) return null
  // A Button's rows are read from its properties as well as its ports.
  const sourceType = outputPortDataType(source, edge.sourceHandle)
  if ((sourceType !== 'bool' && sourceType !== 'float') || sourceType === entry.dataType) return null
  const job = `${declaredInput(target, entry.id)?.label ?? entry.label} on ${nodeLabel(target)}`
  if (entry.kind === 'momentary') {
    return {
      title: 'A knob is doing a button’s job',
      message: `${job} is driven by a knob, so it fires each time the knob passes halfway.`,
      fix: 'Use a button.',
    }
  }
  const steppers = (CONTINUOUS_CONTROL_STEPPERS[entry.id] ?? [])
    .map((id) => declaredInput(target, id)?.label)
    .filter((label): label is string => !!label)
  // An output's or player's own step inputs are hidden until exposed or wired.
  const hidden = target.data.nodeType === 'ControlMap' ? '' : ' (Expose input shows them)'
  return {
    title: 'A button is doing a knob’s job',
    message: `${job} is driven by a press, so it only jumps between off and full.`,
    fix: steppers.length === 2
      ? `Use a knob, or the ${steppers[0]} and ${steppers[1]} rows${hidden} for buttons.`
      : 'Use a knob or a slider.',
  }
}

interface PlayerControlIssue {
  nodeId: string
  nodeLabel: string
  edgeId: string
  title: string
  message: string
  fix: string
}

/**
 * A wired Player Controls row that nothing downstream can act on, or a
 * control of the wrong kind on any control job.
 *
 * Every function is a port on the node, so a wire can land on one whose job
 * the bundle's destination does not have — Volume on a chain that reaches
 * only an LED output, Next Pattern on a Performance Generator whose patterns
 * come from the show file. The wire connects and does nothing, which is the
 * failure that leaves someone pressing a button and blaming their soldering.
 * A bundle that reaches nothing yet is not judged: the node body says so.
 *
 * The kind rule (`controlKindMismatch`) is judged wherever a job is wired:
 * on a Player Controls row, and straight into the node that does the job.
 */
function unusablePlayerControlIssues(nodes: StudioNode[], edges: StudioEdge[]): PlayerControlIssue[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const issues: PlayerControlIssue[] = []
  const reached = new Map<string, { sinks: Set<string>; names: string[] }>()
  const reach = (control: StudioNode) => {
    let found = reached.get(control.id)
    if (!found) {
      found = {
        sinks: controlChainSinks(control.id, edges, byId),
        names: [...controlChainDestinations(control.id, edges, byId)]
          .map((id) => byId.get(id)).filter((node): node is StudioNode => !!node).map(nodeLabel).sort(),
      }
      reached.set(control.id, found)
    }
    return found
  }
  for (const edge of edges) {
    const target = byId.get(edge.target)
    const entry = target && controlJobInput(target, edge.targetHandle)
    if (!target || !entry) continue
    if (target.data.nodeType === 'ControlMap') {
      const { sinks, names } = reach(target)
      if (sinks.size > 0 && !entry.destinations.some((destination) => sinks.has(destination))) {
        issues.push({
          nodeId: target.id, nodeLabel: nodeLabel(target), edgeId: edge.id,
          title: 'A control here does nothing',
          message: `${entry.label} on ${nodeLabel(target)} does nothing: its Controls reach ${names.join(', ')}, which cannot act on it.`,
          fix: 'Move the wire to a row the destination can act on, or wire Controls to a node that has this job.',
        })
        continue
      }
    }
    const mismatch = controlKindMismatch(target, edge, byId.get(edge.source))
    if (mismatch) issues.push({ nodeId: target.id, nodeLabel: nodeLabel(target), edgeId: edge.id, ...mismatch })
  }
  return issues
}

export function findUnusablePlayerControlWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return unusablePlayerControlIssues(nodes, edges).map((issue) => `${issue.message} ${issue.fix}`)
}

/** The control graph's typed refusal, as the routing walks append it. */
const CONTROL_GRAPH_TYPE_CAUSE = /\.([A-Za-z0-9_:-]+): control graph requires (bool|float|color); this source or port is unsupported\./
const CONTROL_VALUE_WORDS: Record<string, string> = { bool: 'on / off', float: 'a level', color: 'a colour' }

/**
 * A firmware refusal that leads with its cause.
 *
 * The routing walks headline the consumer ("LED Matrix: a generated show
 * controller cannot evaluate the wire feeding brightness."), follow it with
 * general advice, and append the control graph's own reason last, in its
 * terms ("Button.button-1: control graph requires float; …"). Read in that
 * order the one sentence that says what is wrong arrives after the advice
 * for every other case. This finds that reason, says it in the canvas's
 * words — the row and port labels the author sees — and puts it first. When
 * the reason is a button on a level, or a knob on a press, the fix is the
 * same rule's fix rather than the general advice.
 */
function controlGraphCause(
  text: string,
  nodes: StudioNode[],
  edges: StudioEdge[],
): { message: string; fix?: string; edgeIds: string[] } | null {
  const match = CONTROL_GRAPH_TYPE_CAUSE.exec(text)
  if (!match) return null
  const before = text.slice(0, match.index)
  // The walk names a node by its label, or its id when it has none.
  const source = nodes
    .map((node) => ({ node, name: String(node.data.label || node.id) }))
    .filter(({ name }) => name && before.endsWith(name))
    .sort((a, b) => b.name.length - a.name.length)[0]
  if (!source) return null
  const [, port, required] = match
  const rest = `${before.slice(0, before.length - source.name.length)} ${text.slice(match.index + match[0].length)}`
    .replace(/\s+/g, ' ').trim()
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const wires = edges.filter((edge) => edge.source === source.node.id && (edge.sourceHandle ?? '') === port)
  const wire = wires.find((edge) => {
    const target = byId.get(edge.target)
    return target && declaredInput(target, edge.targetHandle)?.dataType === required
  }) ?? wires[0]
  const target = wire && byId.get(wire.target)
  const kind = wire && target ? controlKindMismatch(target, wire, source.node) : null
  const inputLabel = wire && target ? declaredInput(target, wire.targetHandle)?.label : undefined
  const split = rest.match(/^(.+?[.!?])(?:\s+(\S[\s\S]*))?$/)
  const advice = split?.[2]
  // The walk names the input by its id; the node shows its label.
  const headline = (split?.[1] ?? rest).replace(
    `the wire feeding ${wire?.targetHandle}.`, `the wire feeding ${inputLabel ?? wire?.targetHandle}.`)
  if (kind) return { message: `${kind.message} ${headline}`.trim(), fix: kind.fix, edgeIds: [wire!.id] }
  const from = outputPortName(source.node, port)
  const actual = outputPortDataType(source.node, port)
  const into = target ? `${inputLabel ?? wire!.targetHandle} on ${nodeLabel(target)}` : ''
  const want = CONTROL_VALUE_WORDS[required] ?? required
  const cause = actual && CONTROL_VALUE_WORDS[actual]
    ? `${from} sends ${CONTROL_VALUE_WORDS[actual]}, but ${into || 'the input it feeds'} needs ${want}.`
    : `${from} is not something this build can read as ${want}${into ? ` for ${into}` : ''}.`
  return {
    message: `${cause} ${headline}`.trim(),
    ...(advice ? { fix: advice } : {}),
    edgeIds: wire ? [wire.id] : [],
  }
}

export function findSharedControlSourceWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return sharedControlSourceIssues(nodes, edges)
}

export function findPlayerControlMappingWarnings(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return playerControlMappingIssues(nodes, edges).map((issue) => `${issue.message} — the absolute control will override button changes`)
}

/**
 * Rich, continuously consumable validation for editor UI. `validateGraph`
 * intentionally keeps its compact string result for deploy callers; this
 * companion supplies stable ids, node attribution, and concrete remediation.
 */
/**
 * The pin a board-pin message is about, when Studio can move it by itself.
 *
 * Only a plain numeric field on a node — a part's own `pin`, `dataPin`, … —
 * qualifies. A pin the board or core owns, or one kept inside a list (a
 * Button Bank row), is left to the pin field, where the author can see which
 * row they are changing.
 */
function movablePinRepair(nodes: StudioNode[], finding: BoardPinFinding): GraphRepair | null {
  if (finding.boardDefault) return null
  const node = nodes.find((entry) => entry.id === finding.nodeId)
  const value = (node?.data.properties as Record<string, unknown> | undefined)?.[finding.propertyKey]
  if (typeof value !== 'number') return null
  return { kind: 'move-pin', nodeId: finding.nodeId, propertyKey: finding.propertyKey }
}

/**
 * Graph Health for a graph holding nodes this version cannot build: their own
 * cards first, then every other card from the graph without them.
 *
 * The cards that are about the graph's shape still read the whole graph: a
 * held LED output is not a missing one, and a node wired only to a held node
 * is wired, not disconnected.
 */
function withHeldNodeCards(
  nodes: StudioNode[],
  edges: StudioEdge[],
  buildable: { nodes: StudioNode[]; edges: StudioEdge[] },
  options: GraphDiagnosticOptions,
): GraphDiagnostic[] {
  const held = unresolvedPartValidationIssues(nodes, edges)
  const heldIds = new Set(held.map((issue) => issue.id))
  const wired = new Set(edges.flatMap((edge) => [edge.source, edge.target]))
  const terminalType = (options.target ?? 'matrix') === 'group' ? 'GroupOutput' : 'MatrixOutput'
  const hasTerminal = nodes.some((node) => node.data.nodeType === terminalType)
  const empty = nodes.every((node) => node.data.nodeType === 'Board')
  const rest = buildGraphDiagnostics(buildable.nodes, buildable.edges, options).filter((issue) => {
    if (heldIds.has(issue.id)) return false
    if (issue.id === `missing-${terminalType}` && hasTerminal) return false
    if (issue.id === 'graph-empty' && !empty) return false
    const disconnected = issue.id.match(/^(.*)-disconnected$/)
    return !(disconnected && wired.has(disconnected[1]))
  })
  return [...held, ...rest]
}

export function buildGraphDiagnostics(
  nodes: StudioNode[],
  edges: StudioEdge[],
  options: GraphDiagnosticOptions = {},
): GraphDiagnostic[] {
  // A Debug node's wire names a part under test, not a signal: it must not
  // make an unwired part look connected, or report itself as disconnected.
  const live = withoutTransientNodes(nodes, edges)
  if (live.nodes !== nodes) return buildGraphDiagnostics([...live.nodes], [...live.edges], options)
  // A node this version cannot build is explained once, by its own card, and
  // every other rule runs without it, as the deploy gate does: its spec would
  // be a stand-in, and a firmware walk handed a held TFT panel throws.
  const buildable = withoutUnresolved(nodes, edges, { expanderPins: true })
  if (buildable.nodes !== nodes) return withHeldNodeCards(nodes, edges, buildable, options)
  const diagnostics: GraphDiagnostic[] = []
  for (const [index, message] of findSdVideoErrors(nodes, edges, options.selectedFqbn, options.groups).entries()) {
    diagnostics.push({
      id: `sd-video-${index}`, severity: 'error', category: 'show',
      title: 'SD Video setup needs attention', message,
      fix: 'Import a clip, add an SD Card part, and use an ESP32 normal sketch. Keep SD Video out of collected show patterns.',
      nodeIds: nodes.filter((node) => ['SDVideo', 'Group', 'PatternCollection'].includes(node.data.nodeType)).map((node) => node.id),
    })
  }
  const target = options.target ?? 'matrix'
  const terminalType = target === 'group' ? 'GroupOutput' : 'MatrixOutput'
  const terminalName = target === 'group' ? 'Group Output' : 'LED output'
  const terminals = nodes.filter((node) => node.data.nodeType === terminalType)
  const terminal = terminals[0]
  const buildCapabilities = target === 'matrix' ? resolveBuildMode(nodes, edges).capabilities : null
  const hasStandaloneOutput = buildCapabilities?.standaloneVuOutput === true
    || buildCapabilities?.standaloneDisplayOutput === true
  const incoming = new Set(edges.filter((edge) => edge.target && edge.targetHandle).map((edge) => `${edge.target}:${edge.targetHandle}`))

  // Every root graph carries its Board node, so "empty" means nothing but
  // that — the same count `landOnStartingWorkspace` uses.
  if (nodes.every((node) => node.data.nodeType === 'Board')) {
    // A new project is not a fault: it is where everyone starts. Upload is
    // still held back — by the Upload tab's own "something to upload" reason —
    // so this only has to point somewhere good.
    diagnostics.push({
      id: 'graph-empty', severity: target === 'group' ? 'error' : 'warning', category: 'connection',
      title: target === 'group' ? 'This group is empty' : 'Nothing here yet',
      message: target === 'group'
        ? 'There is no signal path inside this group.'
        : 'Pick a starter in the Start Gallery, or drag a pattern in from the node library.',
      fix: target === 'group' ? 'Return to the main graph and recreate this group.' : 'Juggle is a good first starter: it walks you through the basics.',
      nodeIds: [],
      action: target === 'group' ? 'open-node-library' : 'open-start-gallery',
    })
    return diagnostics
  }

  if (!terminal && !hasStandaloneOutput) {
    diagnostics.push({
      id: `missing-${terminalType}`, severity: 'error', category: 'connection',
      title: `${terminalName} is missing`,
      message: `This ${target === 'group' ? 'group' : 'graph'} has no terminal for its rendered frame.`,
      fix: target === 'group' ? 'Recreate the group so it receives a Group Output terminal.' : 'Add an LED output from the LED outputs section of the Hardware shelf.',
      nodeIds: [], action: target === 'matrix' ? 'open-led-outputs' : undefined,
    })
  } else {
    // An SD Card is a portless bench part, so a card on the bench changes
    // nothing here: an LED output only ever takes its pixels on Frame.
    for (const candidate of terminals) {
      const connected = target === 'group'
        ? ((candidate.data.inputs as { id: string }[] | undefined)?.length
          ? (candidate.data.inputs as { id: string }[]).some((port) => incoming.has(`${candidate.id}:${port.id}`))
          : incoming.has(`${candidate.id}:frame`))
        : incoming.has(`${candidate.id}:frame`)
      if (connected) continue
      diagnostics.push({
        id: `${candidate.id}-input`, severity: 'error', category: 'connection',
        title: `${terminalName} has no input`,
        message: target === 'group'
          ? 'Nothing is connected to the group output ports.'
          : 'No Frame signal reaches the output.',
        fix: target === 'group'
          ? 'Connect a signal to a matching Group Output port.'
          : 'Connect a pattern’s Frame output to the LED output.',
        nodeIds: [candidate.id], nodeLabel: nodeLabel(candidate),
      })
    }
  }

  for (const audioNode of nodes.filter((node) =>
    node.data.nodeType === 'Audio' &&
    edges.some((edge) => edge.source === node.id) &&
    !resolveAudioCapabilitySource(options.capabilityNodes ?? nodes, String(node.data.properties.sourceId ?? ''))
  )) {
    diagnostics.push({
      id: `${audioNode.id}-source`,
      severity: 'error',
      category: 'connection',
      title: 'Audio has no attached source',
      message: 'This Audio signal is in use, but it does not resolve to attached audio hardware.',
      fix: 'Add a microphone or line-in ADC in Hardware, or configure an SD player, then choose it from the Audio source list.',
      nodeIds: [audioNode.id],
      nodeLabel: nodeLabel(audioNode),
      propertyKey: 'sourceId',
    })
  }

  // The compact deploy errors and these rich drawer entries are projected
  // from the same structured findings. Keep this ahead of incidental pin and
  // disconnected-node warnings so the actual authored repair is prominent.
  diagnostics.push(...unresolvedPartValidationIssues(nodes, edges))
  diagnostics.push(...irRemoteValidationIssues(nodes, edges, options.selectedFqbn ?? ''))
  diagnostics.push(...presenceSensorValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...dfPlayerValidationIssues(nodes))
  diagnostics.push(...protectedSwitchValidationIssues(nodes, edges, options.selectedFqbn ?? ''))
  diagnostics.push(...pwmStripValidationIssues(nodes))
  diagnostics.push(...uartValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...bluetoothPlayerValidationIssues(nodes, edges, options.selectedFqbn ?? ''))
  diagnostics.push(...radioPlayerValidationIssues(nodes, edges, options.selectedFqbn ?? ''))
  diagnostics.push(...buzzerValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...ethernetValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...rtcModuleValidationIssues(nodes, edges))
  diagnostics.push(...serialPartValidationIssues(nodes, edges))
  diagnostics.push(...dmxFixtureValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...collectedPatternValidationIssues(nodes, edges, options.groups))
  diagnostics.push(...webRemoteValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...i2cBusValidationIssues(nodes))
  diagnostics.push(...spiBusValidationIssues(nodes, edges))
  diagnostics.push(...unmeasuredEnvironmentOutputIssues(nodes, edges))
  diagnostics.push(...unmeasuredGyroOutputIssues(nodes, edges))
  diagnostics.push(...analogSensorRangeIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...adcRailValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...rtcRailValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...roundGlassValidationIssues(nodes, edges, options.displayDocuments))
  diagnostics.push(...stepValueValidationIssues(nodes))
  diagnostics.push(...audioChainValidationIssues(nodes))
  diagnostics.push(...powerAmplifierFeedIssues(nodes, edges))

  for (const meter of nodes.filter((node) => node.data.nodeType === 'StereoVuMeter')) {
    const props = meter.data.properties as Record<string, unknown>
    if (props.enabled === false) continue
    if (!incoming.has(`${meter.id}:audio`)) {
      // With an Audio node already on the canvas the card can wire it itself.
      const audio = nodes.find((node) => node.data.nodeType === 'Audio')
      diagnostics.push({
        id: `${meter.id}-audio`, severity: 'error', category: 'connection',
        title: 'Stereo VU Meter has no Audio input',
        message: 'The paired side strings stay black until an Audio node is connected.',
        fix: 'Connect Audio to the meter’s Audio socket, or disable the fixture.',
        nodeIds: [meter.id], nodeLabel: nodeLabel(meter),
        ...(audio ? {
          action: 'connect-audio' as const,
          repair: { kind: 'connect-audio' as const, audioId: audio.id, targetId: meter.id },
        } : {}),
      })
    }
    for (const [key, side] of [['leftDataPin', 'left'], ['rightDataPin', 'right']] as const) {
      const pin = props[key]
      if (typeof pin !== 'number' || !isValidPinNumber(pin)) {
        diagnostics.push({
          id: `${meter.id}-${key}`, severity: 'error', category: 'pins',
          title: `Stereo VU Meter ${side} data pin is not a usable GPIO`,
          message: `The ${side} rail is set to ${pin === undefined ? 'nothing' : String(pin)}.`,
          fix: `Enter a whole-number GPIO from 0–${MAX_PIN_NUMBER} for the ${side} rail.`,
          nodeIds: [meter.id], nodeLabel: nodeLabel(meter), propertyKey: key,
        })
      }
    }
    const meterChipset = String(props.chipset ?? 'WS2812B')
    if (!(ADDRESSABLE_CHIPSET_OPTIONS as readonly string[]).includes(meterChipset)) {
      diagnostics.push({
        id: `${meter.id}-chipset`, severity: 'error', category: 'layout',
        title: 'Stereo VU Meter chipset is not supported',
        message: `${meterChipset} is not an addressable string chipset FastLED can drive as a rail.`,
        fix: 'Choose an addressable chipset (WS2812B, SK6812, APA102, …) for the meter.',
        nodeIds: [meter.id], nodeLabel: nodeLabel(meter), propertyKey: 'chipset',
      })
    } else if (SPI_CHIPSETS.has(meterChipset)) {
      for (const [key, side] of [['leftClockPin', 'left'], ['rightClockPin', 'right']] as const) {
        const pin = props[key]
        if (typeof pin !== 'number' || !isValidPinNumber(pin)) {
          diagnostics.push({
            id: `${meter.id}-${key}`, severity: 'error', category: 'pins',
            title: `Stereo VU Meter ${side} clock pin is not a usable GPIO`,
            message: `${meterChipset} needs a clock line beside each rail's data line; the ${side} rail's clock is set to ${pin === undefined ? 'nothing' : String(pin)}.`,
            fix: `Enter a whole-number GPIO from 0–${MAX_PIN_NUMBER} for the ${side} rail's clock.`,
            nodeIds: [meter.id], nodeLabel: nodeLabel(meter), propertyKey: key,
          })
        }
      }
    }
    const targetOutputId = String(props.targetOutputId ?? '')
    if (targetOutputId && !nodes.some((node) =>
      node.id === targetOutputId && node.data.nodeType === 'MatrixOutput')) {
      diagnostics.push({
        id: `${meter.id}-target`, severity: 'error', category: 'connection',
        title: 'Stereo VU Meter target is missing',
        message: 'The selected LED output was removed or is no longer available.',
        fix: 'Choose another target LED output, or select Standalone.',
        nodeIds: [meter.id], nodeLabel: nodeLabel(meter), propertyKey: 'targetOutputId',
      })
    }
  }

  // The same walk deploy validation uses. These were separate loops over the
  // same data once and drifted apart, leaving this drawer calling a
  // deliberately shared pin an error after findPinConflicts had stopped.
  const sharedPinUses = deliberatelySharedPinUses(nodes, edges)
  for (const collision of findPinCollisions(collectPinUses(nodes, options.selectedFqbn ?? ''), sharedPinUses)) {
    const uses = collision.uses
    diagnostics.push({
      id: `pin-${collision.pin}`, severity: 'error', category: 'pins',
      title: pinCollisionTitle(collision),
      message: uses.map((use) => use.label).join(' · '),
      fix: pinCollisionFix(collision.reason),
      nodeIds: [...new Set(uses.map((use) => use.nodeId))],
      nodeLabel: uses.length === 2 ? uses.map((use) => use.label).join(' / ') : `${uses.length} pin roles`,
    })
  }
  for (const collision of findI2cAddressCollisions(i2cDevices(nodes))) {
    if (collision.uses.every((use) => use.nodeType === 'DistanceInput')) continue
    // Never "a second bus on other pins": the sketch starts one I2C bus, so
    // that advice led straight into the split-bus error, whose repair put the
    // parts back on one bus and the clash back with them.
    const strap = freeStrapAddress(nodes, collision)
    const ids = [...new Set(collision.uses.map((use) => use.nodeId))]
    const moved = strap ? nodes.find((node) => node.id === strap.nodeId) : undefined
    diagnostics.push({
      id: `i2c-address-${collision.address}`, severity: 'error', category: 'pins',
      title: `Two I2C devices answer to the same address`,
      message: addressCollisionMessage(collision),
      fix: strap && moved
        ? `Set ${nodeLabel(moved)} to ${strap.address} with its address strap or solder jumper; nothing else on this bus answers there.`
        : 'Change one device’s address with its strap or solder jumper if it has one, or put one of them on its own channel of an I2C Multiplexer.',
      nodeIds: strap ? [strap.nodeId, ...ids.filter((id) => id !== strap.nodeId)] : ids,
      nodeLabel: 'I2C bus',
      ...(strap ? {
        propertyKey: 'i2cAddress',
        action: 'set-i2c-address' as const,
        repair: { kind: 'set-i2c-address' as const, nodeId: strap.nodeId, address: strap.address },
      } : {}),
    })
  }
  findMirroredOutputMismatches(nodes, edges).forEach((message, index) => {
    diagnostics.push({
      id: `mirror-mismatch-${index}`, severity: 'warning', category: 'layout',
      title: 'Parallel runs are different lengths',
      message,
      fix: 'Nothing to fix if the uneven runs are deliberate. Otherwise match their LED counts, or give one its own data pin so they become independent outputs.',
      nodeIds: [], nodeLabel: 'LED outputs',
    })
  })
  for (const [index, message] of sharedControlSourceIssues(nodes, edges).entries()) {
    diagnostics.push({
      id: `shared-control-source-${index}`, severity: 'warning', category: 'connection',
      title: 'One control has two jobs',
      message,
      fix: 'Give each job its own button or knob, or disconnect the extra wires from Player Controls.',
      nodeIds: nodes.filter((node) => node.data.nodeType === 'ControlMap').map((node) => node.id),
      nodeLabel: 'Player Controls',
    })
  }
  for (const [index, issue] of unusablePlayerControlIssues(nodes, edges).entries()) {
    diagnostics.push({
      id: `unusable-player-control-${index}`, severity: 'warning', category: 'connection',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      nodeIds: [issue.nodeId],
      nodeLabel: issue.nodeLabel,
      edgeIds: [issue.edgeId],
    })
  }
  for (const bank of nodes.filter((node) => node.data.nodeType === 'PaletteBank')) {
    // A bank with nothing ticked still builds — everything downstream reads a
    // palette, so it reports the library default rather than refusing — which
    // is exactly why it needs saying: the node looks wired and does nothing a
    // Palette Selector would not do.
    if (paletteBankEntries(bank.data.properties as Record<string, unknown>).length > 0) continue
    diagnostics.push({
      id: `palette-bank-empty-${bank.id}`, severity: 'warning', category: 'connection',
      title: 'Palette Bank is empty',
      message: `${nodeLabel(bank)} holds no palettes, so it reports the default and Next does nothing.`,
      fix: 'Tick the palettes to ship in the bank on the node.',
      nodeIds: [bank.id],
      nodeLabel: nodeLabel(bank),
    })
  }
  for (const issue of signalRangeIssues(nodes, edges)) {
    diagnostics.push({
      id: `signal-range-${issue.edgeId}`, severity: 'warning', category: 'connection',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      nodeIds: [issue.targetId, issue.sourceId],
      nodeLabel: issue.targetLabel,
      // Named *and* performed: opening the node library left the user to find
      // Map Range, place it, splice it and type four numbers that the
      // diagnostic had already worked out.
      action: 'insert-map-range',
      edgeIds: [issue.edgeId],
      repair: {
        kind: 'signal-range',
        edgeId: issue.edgeId,
        outMin: issue.range.min,
        outMax: issue.range.max,
      },
    })
  }
  for (const use of collectPinUses(nodes)) {
    if (isValidPinNumber(use.pin)) continue
    diagnostics.push({
      id: `pin-range-${use.nodeId}-${use.label}`, severity: 'warning', category: 'pins',
      title: `${use.label} isn't a valid GPIO number`,
      message: `Set to ${use.pin} — expected a whole number from 0–${MAX_PIN_NUMBER}.`,
      fix: 'Enter a whole number GPIO pin in range for the selected board.',
      nodeIds: [use.nodeId], nodeLabel: use.label,
    })
  }
  if (options.selectedFqbn) {
    const boardPins = boardPinCompatibilityFindings(nodes, options.selectedFqbn)
    for (const [severity, findings] of [['error', boardPins.errors], ['warning', boardPins.warnings]] as const) {
      findings.forEach((finding, index) => {
        const repair = severity === 'error' ? movablePinRepair(nodes, finding) : null
        diagnostics.push({
          id: `board-pin-${severity}-${index}`,
          severity,
          category: 'pins',
          title: severity === 'error' ? 'Pin is incompatible with the selected board' : 'Selected pin has a board caveat',
          message: finding.message,
          fix: repair
            ? 'Move it to a free pin the board supports, or pick one yourself in the part’s pin field.'
            : 'Choose a compatible pin from the board-aware pin picker.',
          nodeIds: [finding.nodeId],
          propertyKey: finding.propertyKey,
          ...(repair ? { action: 'move-pin' as const, repair } : {}),
        })
      })
    }
  }
  // Board-exact pin standing. Distinct from the FQBN checks above: the chip
  // table cannot tell a XIAO from an S3-DevKitC-1, and only one of them can
  // reach GPIO39 with a jumper wire.
  const customBoard = findCustomBoardIssues(nodes)
  for (const [severity, messages] of [['error', customBoard.errors], ['warning', customBoard.warnings]] as const) {
    messages.forEach((message, index) => {
      diagnostics.push({
        id: `custom-board-${severity}-${index}`,
        severity,
        category: 'board',
        title: severity === 'error' ? 'Custom board definition needs repair' : 'Custom board setup is incomplete',
        message,
        fix: 'Open Board settings, choose Edit custom board, and complete or correct the highlighted rows.',
        nodeIds: [],
        action: 'open-board-settings',
      })
    })
  }
  const exactBoard = exactBoardPinFindings(nodes)
  for (const [severity, findings] of [['error', exactBoard.errors], ['warning', exactBoard.warnings]] as const) {
    findings.forEach((finding, index) => {
      const repair = severity === 'error' ? movablePinRepair(nodes, finding) : null
      diagnostics.push({
        id: `board-exact-${severity}-${index}`,
        severity,
        category: 'pins',
        title: severity === 'error'
          ? 'Pin is not available on the chosen board'
          : 'Pin has a caveat on the chosen board',
        message: finding.message,
        fix: severity === 'error'
          ? repair
            ? 'Move it to a free pin the board brings out, or pick one yourself in the part’s pin field.'
            : 'Pick a pin the board brings out to a header, or change the board on the Board node.'
          : 'Check the board pinout before wiring, or move to a pin with no caveat.',
        nodeIds: [finding.nodeId],
        propertyKey: finding.propertyKey,
        ...(repair ? { action: 'move-pin' as const, repair } : {}),
      })
    })
  }
  const matrixOutputs = nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
  const matrixOutput = matrixOutputs[0]
  const hub75Issues = findHub75ConfigIssues(nodes)
  for (const matrixOutput of matrixOutputs) {
    const props = matrixOutput.data.properties as Record<string, unknown>
    const width = Math.max(0, Math.round(Number(props.width ?? 0)))
    const height = Math.max(0, Math.round(Number(props.height ?? 0)))
    validateMatrixLayout(width, height, props).forEach((message, index) => {
      diagnostics.push({
        id: `${matrixOutput.id}-layout-${index}`, severity: 'error', category: 'layout',
        title: 'Matrix layout is invalid', message,
        fix: 'Correct the panel grid, rotations, or custom XY map in the LED output layout controls.',
        nodeIds: [matrixOutput.id], nodeLabel: nodeLabel(matrixOutput),
      })
    })
    diagnostics.push(...ledProductDiagnostics(matrixOutput, nodeLabel(matrixOutput)))
    diagnostics.push(...ledRailDiagnostics(matrixOutput, nodes, nodeLabel(matrixOutput)))
    // Two LEDs closer than the tape's pitch cannot both sit where a custom
    // list puts them. The layout still lights, so this is a warning.
    const positioned = stringPositions(props)
    if (positioned && positioned.source === 'custom') {
      const pitch = ledPitchMm(outputForm(props), props.partId)
      const closest = closestLedSpacingMm(positioned, positionsMmPerUnit(props, positioned, pitch))
      if (closest !== null && closest < pitch) {
        diagnostics.push({
          id: `${matrixOutput.id}-positions-spacing`, severity: 'warning', category: 'layout',
          title: 'Positioned LEDs overlap on the bench',
          message: `Two consecutive LEDs sit ${closest.toFixed(1)} mm apart, closer than the tape's ${pitch} mm pitch at ${positionsMmPerUnit(props, positioned, pitch)} mm per canvas pixel.`,
          fix: 'Spread the positions list, or raise Mm per unit so the canvas covers the real span.',
          nodeIds: [matrixOutput.id], nodeLabel: nodeLabel(matrixOutput), propertyKey: 'positions',
        })
      }
    }
    const hub75Issue = hub75Issues.find((issue) => issue.nodeId === matrixOutput.id)
    if (hub75Issue) {
      diagnostics.push({
        id: `${matrixOutput.id}-hub75-config`, severity: 'error', category: 'layout',
        title: 'HUB75 configuration is not supported',
        message: hub75Issue.message,
        fix: `Keep the HUB75 panel on a single LED output route, with Matrix or Panels layout and Supersample off, or ${HUB75_REPLACE_PANEL}.`,
        nodeIds: [matrixOutput.id], nodeLabel: nodeLabel(matrixOutput),
      })
    }
    const extenderIssue = findPixelDataExtenderErrors([matrixOutput])[0]
    if (extenderIssue) {
      diagnostics.push({
        id: `${matrixOutput.id}-pixel-data-extender`, severity: 'error', category: 'connection',
        title: 'Pixel data extender is incompatible with this output',
        message: extenderIssue,
        fix: 'Set data link to Direct, or choose a one-wire clockless chipset.',
        nodeIds: [matrixOutput.id], nodeLabel: nodeLabel(matrixOutput), propertyKey: 'dataLinkPartId',
      })
    }
  }
  findDataLaneIssuesInGraph(nodes, edges).forEach((issue, index) => {
    diagnostics.push({
      id: `${issue.nodeId}-data-lanes-${index}`, severity: 'error', category: 'pins',
      title: 'Data lanes cannot be built',
      message: issue.message,
      fix: 'Choose a lane count the output offers and a pin for each lane in its hardware panel, or set Data lanes to 1.',
      nodeIds: [issue.nodeId], nodeLabel: issue.nodeLabel, propertyKey: 'dataLanes',
    })
  })

  const { w: expressionWidth, h: expressionHeight } = compositionDims(nodes, edges)
  for (const node of nodes) {
    const props = node.data.properties as Record<string, unknown>
    for (const [key, value] of Object.entries(props)) {
      if (
        typeof value === 'string' &&
        supportsScalarExpression(node.data.nodeType, key) &&
        evaluateScalarExpression(value, expressionWidth, expressionHeight) == null
      ) {
        diagnostics.push({
          id: `${node.id}-expression-${key}`, severity: 'error', category: 'expression',
          title: `${nodeLabel(node)} has an invalid expression`,
          message: `${key}: ${value || '(empty)'}`,
          fix: `Replace “${key}” with a number or a valid expression. ${SCALAR_EXPRESSION_HELP}.`,
          nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: key,
        })
      }
    }
  }

  for (const node of nodes) {
    const valid = formulaValidator(node.data.nodeType)
    if (!valid) continue
    const formula = String((node.data.properties as Record<string, unknown>).formula ?? '')
    if (valid(formula)) continue
    const scalar = node.data.nodeType === 'Expression'
    diagnostics.push({
      id: `${node.id}-formula`, severity: 'error', category: 'expression',
      title: `${nodeLabel(node)} has an invalid formula`,
      message: `formula: ${formula || '(empty)'}`,
      fix: scalar
        ? 'Formulas may use only numbers, the built-in variables (a, b, t, W, H), the FastLED shims, and arithmetic — no statements or other identifiers. Preview and firmware both output 0 from this node until it parses.'
        : 'Formulas may use only numbers, the built-in variables (x, y, cx, cy, r, angle, t, W, H, a, b, fieldIn), the FastLED shims, and arithmetic — no statements or other identifiers. Preview and firmware both render this node blank until it parses.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: 'formula',
    })
  }

  for (const node of nodes) {
    if (node.data.nodeType !== 'RTCInput') continue
    const props = node.data.properties as Record<string, unknown>
    if (String(props.timeSource ?? 'Compile Time') !== 'Manual') continue
    if (isValidRtcDateTime({
      year: Number(props.startYear ?? 0),
      month: Number(props.startMonth ?? 0),
      day: Number(props.startDay ?? 0),
      hour: Number(props.startHour ?? 0),
      minute: Number(props.startMinute ?? 0),
      second: Number(props.startSecond ?? 0),
    })) continue
    diagnostics.push({
      id: `${node.id}-rtc-manual-start`,
      severity: 'warning',
      category: 'preview',
      title: `${nodeLabel(node)} has an invalid manual clock start`,
      message: 'The generated firmware clock will stay invalid until the manual year, month, day, hour, minute, and second form a real calendar time.',
      fix: 'Enter a real local date/time, or switch the Clock node back to Compile Time.',
      nodeIds: [node.id],
      nodeLabel: nodeLabel(node),
    })
  }

  // Clock modes have no implicit browser/hardware clock. DateTime is the one
  // source.
  for (const node of nodes) {
    if (node.data.nodeType !== 'ClockDisplay') continue
    const mode = String((node.data.properties as Record<string, unknown>).displayMode ?? 'Digital HH:MM')
    if (mode === 'Stopwatch' || mode === 'Timer') {
      // These faces draw a wired Seconds; unwired they sit at 00:00.
      if (edges.some((e) => e.target === node.id && e.targetHandle === 'seconds')) continue
      diagnostics.push({
        id: `${node.id}-clock-no-seconds`,
        severity: 'warning',
        category: 'connection',
        title: `${nodeLabel(node)} has no Timer wired`,
        message: 'Nothing is connected to Seconds, so preview and generated firmware show 00:00.',
        fix: 'Wire a Timer node’s Seconds output into this node, or switch it to a clock mode.',
        nodeIds: [node.id],
        nodeLabel: nodeLabel(node),
      })
      continue
    }
    if (edges.some((e) => e.target === node.id && e.targetHandle === 'dateTime')) continue
    diagnostics.push({
      id: `${node.id}-clock-no-time`,
      severity: 'warning',
      category: 'connection',
      title: `${nodeLabel(node)} has no clock wired`,
      message: 'No DateTime source is connected, so preview and generated firmware display “--:--”.',
      fix: 'Wire a Clock node’s DateTime output into this node, or switch it to Stopwatch/Timer and wire a Timer.',
      nodeIds: [node.id],
      nodeLabel: nodeLabel(node),
    })
  }

  // Keyed by the message, not its index, so two boards' different warnings
  // keep their own cards when the per-board lists are merged by id.
  const networkBoard = networkBoardIn(nodes)
  findNetworkConfigWarnings(nodes).forEach((message) => {
    diagnostics.push({
      id: `network-config-${message.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      severity: 'warning',
      category: 'board',
      title: 'Network settings need attention',
      message,
      fix: 'Open the Board’s network settings and enter the Wi-Fi name, or correct the name or address.',
      // The Board: its network settings are where every one of these is set.
      nodeIds: networkBoard ? [networkBoard.id] : [],
      action: 'open-board-settings',
    })
  })

  findScheduleIssues(nodes, edges).forEach((issue, index) => {
    const node = nodes.find((entry) => entry.id === issue.nodeId)
    diagnostics.push({
      id: `schedule-${issue.nodeId}-${index}`,
      severity: 'warning',
      category: 'connection',
      title: 'Schedule setup is incomplete',
      message: issue.message,
      fix: issue.fix,
      nodeIds: [issue.nodeId],
      nodeLabel: node ? nodeLabel(node) : undefined,
    })
  })

  for (const node of nodes) {
    if (!isPreviewOnlyNode(node) || !edges.some((edge) => edge.source === node.id)) continue
    diagnostics.push({
      id: `${node.id}-preview-only`, severity: 'warning', category: 'preview',
      title: `${nodeLabel(node)} works only in preview`,
      message: 'Generated firmware receives this node’s idle default instead of its live browser input.',
      fix: 'Replace it with a hardware input node, or disconnect it before generating firmware.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node),
    })
  }

  if (target === 'matrix') diagnostics.push(...supplyDiagnostics(nodes, options))
  // Mains supply banks, their switches, breakers and contactor coils.
  if (target === 'matrix') diagnostics.push(...mainsDiagnostics(nodes))

  // Hardware facts live in the root graph, which is what `matrix` checks.
  if (target === 'matrix') diagnostics.push(...wireTimeAdvice(estimateWireTime(nodes, edges), nodes))
  // The Board's chosen LED driver: peripheral conflicts and lane timing.
  if (target === 'matrix') diagnostics.push(...ledDriverDiagnostics(nodes))

  const ram = estimateFirmwareRam(nodes, edges, options.displayDocuments, options.groups)
  const ramBudgetIssue = findFirmwareRamBudgetIssue(nodes, edges, options.displayDocuments, options.groups)
  const memoryNode = matrixOutput ?? nodes.find((node) => node.data.nodeType === 'Board')
  if (ramBudgetIssue) {
    diagnostics.push({
      id: `${memoryNode?.id ?? 'graph'}-memory-budget`, severity: 'error', category: 'memory',
      title: 'Internal RAM estimate exceeds this board',
      message: ramBudgetIssue.message,
      fix: 'Reduce the named allocation, shrink LED dimensions or custom screens, or choose a board with a larger declared internal-RAM budget. PSRAM can hold render buffers only.',
      nodeIds: memoryNode ? [memoryNode.id] : [],
      nodeLabel: memoryNode ? nodeLabel(memoryNode) : ramBudgetIssue.profile.label,
      action: 'choose-board',
    })
  } else if (memoryNode && ram) {
    const advisory = advisoryRamMessage(nodes, options.selectedFqbn ?? '', ram.internalBytes)
    if (advisory) {
      diagnostics.push({
        id: `${memoryNode.id}-memory`, severity: 'warning', category: 'memory',
        title: 'Internal RAM estimate is high',
        message: `${advisory}.`,
        fix: 'Reduce LED dimensions, buffer-heavy nodes or custom screens. PSRAM can hold LED render buffers; display buffers and the LVGL heap remain internal. Use the compile-capacity check to measure the selected board.',
        nodeIds: [memoryNode.id], nodeLabel: nodeLabel(memoryNode),
      })
    }
  }

  if (options.selectedFqbn) {
    const fqbn = options.selectedFqbn
    for (const node of nodes.filter((entry) => entry.data.nodeType === 'MicInput'
      && !micSupportedForBoard(fqbn, (entry.data.properties as Record<string, unknown>).partId))) {
      diagnostics.push({
        id: `${node.id}-board`, severity: 'error', category: 'board',
        title: 'Microphone is incompatible with the selected board',
        message: micUnsupportedMessage((node.data.properties as Record<string, unknown>).partId),
        fix: 'Choose a board with I2S microphone support in Board & Port, or remove the Microphone node.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  if (options.selectedFqbn && !options.selectedFqbn.startsWith('esp32:esp32:esp32s3')) {
    for (const node of nodes.filter((entry) => entry.data.nodeType === 'LineInput')) {
      diagnostics.push({
        id: `${node.id}-board`, severity: 'error', category: 'board',
        title: 'Line in is incompatible with the selected board',
        message: 'PCM1802 line-in firmware currently requires an ESP32-S3 board for its synchronized four-wire I2S receive path.',
        fix: 'Choose an ESP32-S3 board in Board & Port, or remove the Line In hardware.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  if (options.selectedFqbn && !options.selectedFqbn.startsWith('esp32:')) {
    for (const node of nodes.filter((entry) => entry.data.nodeType === 'CoolingFanOutput')) {
      diagnostics.push({
        id: `${node.id}-board-cooling-fan`, severity: 'error', category: 'board',
        title: 'Cooling fan is incompatible with the selected board',
        message: 'The generated 25 kHz PWM fan driver currently uses the ESP32 LEDC peripheral.',
        fix: 'Choose an ESP32-family board in Board & Port, or remove the Cooling Fan hardware.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
    for (const node of nodes.filter((entry) => entry.data.nodeType === 'DFPlayerOutput')) {
      diagnostics.push({
        id: `${node.id}-board-dfplayer`, severity: 'error', category: 'board',
        title: 'DFPlayer Mini is incompatible with the selected board',
        message: 'The generated DFPlayer driver currently uses an ESP32 hardware UART with assignable RX and TX pins.',
        fix: 'Choose an ESP32-family board in Board & Port, or remove the DFPlayer Mini hardware.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  // The HUB75 board-family block was the one deploy blocker with nothing in the
  // drawer to explain it. Upload refused the graph, while Graph Health showed
  // only whatever incidental pin errors the default HUB75 pinout happened to
  // provoke on that chip — which reads as "fix your pins" rather than "this
  // chip cannot drive HUB75 at all".
  if (options.selectedFqbn && !HUB75_SUPPORTED_FQBNS.has(options.selectedFqbn)) {
    for (const node of nodes.filter((entry) =>
      entry.data.nodeType === 'MatrixOutput'
      && outputForm(entry.data.properties as Record<string, unknown>) === 'hub75'
    )) {
      diagnostics.push({
        id: `${node.id}-board-hub75`, severity: 'error', category: 'board',
        title: 'HUB75 output is incompatible with the selected board',
        message: 'The HUB75 DMA driver needs the LCD-mode peripheral found on the classic ESP32, ESP32-S2, and ESP32-S3; RISC-V ESP32 variants (C3/C6/H2) and other board families have none.',
        fix: `Choose a classic ESP32, ESP32-S2, or ESP32-S3 board in Board & Port, or ${HUB75_REPLACE_PANEL}.`,
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  if (options.selectedFqbn && !options.selectedFqbn.startsWith('esp32:')) {
    for (const node of dmx512Inputs(nodes)) {
      diagnostics.push({
        id: `${node.id}-board-dmx512`, severity: 'error', category: 'board',
        title: 'DMX512 input is incompatible with the selected board',
        message: 'The generated DMX512 receiver reads an ESP32 UART.',
        fix: 'Choose an ESP32-family board in Board & Port, or switch the DMX node to Art-Net mode.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
    for (const node of dinMidiInputs(nodes)) {
      diagnostics.push({
        id: `${node.id}-board-midi-din`, severity: 'error', category: 'board',
        title: 'DIN MIDI input is incompatible with the selected board',
        message: 'The generated DIN MIDI reader opens an ESP32 hardware UART.',
        fix: 'Choose an ESP32-family board in Board & Port, or set the MIDI node to Web MIDI.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  if (options.selectedFqbn && !wiredNetworkIn(nodes) && !fqbnHasWifi(options.selectedFqbn)) {
    for (const node of nodes.filter((entry) => usesNetwork(entry) && entry.data.nodeType !== WEB_REMOTE_NODE_TYPE && entry.data.nodeType !== 'PatternMaster')) {
      diagnostics.push({
        id: `${node.id}-board-network`, severity: 'error', category: 'board',
        title: 'Network sync is incompatible with the selected board',
        message: 'Art-Net, sACN, DDP and NTP time sync need a Wi-Fi-capable ESP32-family board, ESP8266 or Arduino UNO R4 WiFi target.',
        fix: 'Choose an ESP32-family board, an ESP8266 or the Arduino UNO R4 WiFi in Board & Port, or switch the node back to a non-network mode.',
        nodeIds: [node.id], nodeLabel: nodeLabel(node), action: 'choose-board',
      })
    }
  }

  // Everything the music-sync player needs named rather than guessed. The
  // generator itself is the node to select for all of them: it is the node that
  // declares the show, and the one whose missing wire is the usual cause.
  const generator = relevantPerformanceGenerator(nodes, edges)
  if (generator) {
    // A show file switches palette by name, so a palette built from colours
    // cannot feed it: the wire looks live and Mood and Cycle ignore it.
    const wiredPalettes = wiredShowPalettes(nodes, edges, generator.id)
    if (wiredPalettes && wiredPalettes.palettes === null) {
      diagnostics.push({
        id: `${generator.id}-show-palettes`, severity: 'warning', category: 'show',
        title: 'The show cannot use this palette',
        message: `${nodeLabel(wiredPalettes.source)} builds its palette from colours, and a show file can only switch to a named palette, so Mood and Cycle use the built-in palettes.`,
        fix: 'Wire a Palette Bank or a Palette Selector into the generator’s Palettes input instead.',
        nodeIds: [generator.id, wiredPalettes.source.id], nodeLabel: nodeLabel(generator),
      })
    }
    const show = resolveShowTarget(nodes, edges, generator.id)
    if (show.problem === 'unconnected') {
      // With exactly one LED output free to take it, the destination is not
      // a choice, so the card can make the wire itself.
      const outputs = nodes.filter((node) => node.data.nodeType === 'MatrixOutput')
      const only = outputs.length === 1 && !incoming.has(`${outputs[0].id}:frame`) ? outputs[0] : undefined
      diagnostics.push({
        id: `${generator.id}-show-target`, severity: 'error', category: 'show',
        title: 'The show is not going anywhere',
        message: 'Performance Generator has music and patterns but no LED output, so nothing says which hardware the player should drive.',
        fix: only
          ? `Connect it to ${nodeLabel(only)}.`
          : 'Wire the generator\'s Show output into the LED output it should drive.',
        nodeIds: [generator.id], nodeLabel: nodeLabel(generator),
        ...(only ? {
          action: 'connect-show-output' as const,
          repair: { kind: 'connect-show-output' as const, engineId: generator.id, outputId: only.id },
        } : {}),
      })
    } else if (show.problem === 'ambiguous') {
      diagnostics.push({
        id: `${generator.id}-show-target-many`, severity: 'error', category: 'show',
        title: 'The show drives more than one LED output',
        message: `The SD player allocates one LED array and one controller, but this show reaches ${show.reached.length} outputs.`,
        fix: 'Disconnect all but the output the show plays on.',
        nodeIds: [generator.id, ...show.reached.map((node) => node.id)], nodeLabel: nodeLabel(generator),
      })
    }
    if (!nodes.some((node) => node.data.nodeType === 'SDCard')) {
      diagnostics.push({
        id: `${generator.id}-show-card`, severity: 'error', category: 'show',
        title: 'The music show has no SD Card',
        message: 'The player reads the song and its timed show file off the card while it runs, so a show without one has nothing to play.',
        fix: 'Add an SD Card on the Hardware tab and set its SPI pins.',
        nodeIds: [generator.id], nodeLabel: nodeLabel(generator),
      })
    }
    // The board's own pins are not an answer here: an I2S amplifier, an I2S DAC
    // and an analog amp are three parts wired three ways, and the player emits
    // code for whichever one is on the bench.
    // A power amplifier with nothing to feed it is powerAmplifierFeedIssues'.
    if (!hasAudioOutputStage(nodes)) {
      diagnostics.push({
        id: `${generator.id}-show-audio`, severity: 'error', category: 'show',
        title: 'The music show has nothing to play the song through',
        message: 'Nothing on the bench turns the decoded song into sound, so the player has no audio hardware to generate code for.',
        fix: 'Add an Amplifier on the Hardware tab. A MAX98357A drives a speaker straight off I2S; a PCM5102A or UDA1334A DAC feeds a power amplifier or powered speakers.',
        nodeIds: [generator.id], nodeLabel: nodeLabel(generator),
      })
    }
  }

  const master = relevantMusicPlayer(nodes, edges)
  if (master && !incoming.has(`${master.id}:patternset`)) {
    diagnostics.push({
      id: `${master.id}-patterns`, severity: 'warning', category: 'show',
      title: 'Music Player has no patterns',
      message: 'No Pattern Collection is wired to the Music Player.',
      fix: 'Give it a Pattern Collection, then add the patterns you want it to play.',
      nodeIds: [master.id], nodeLabel: nodeLabel(master),
      action: 'add-pattern-collection',
      repair: { kind: 'add-pattern-collection', playerId: master.id },
    })
  }

  for (const issue of showEngineIssues(nodes, edges)) {
    diagnostics.push({
      id: issue.id, severity: issue.severity, category: 'show',
      title: issue.title, message: issue.message, fix: issue.fix,
      nodeIds: issue.nodeIds, nodeLabel: issue.nodeLabel,
    })
  }

  for (const issue of playerControlMappingIssues(nodes, edges)) {
    diagnostics.push({
      id: issue.id,
      severity: 'warning',
      category: 'connection',
      title: `${issue.domain === 'volume' ? 'Volume' : 'Brightness'} controls conflict`,
      message: `${issue.message}. The absolute control will override button changes.`,
      fix: `Disconnect either the absolute ${issue.domain} input or its up/down button inputs from this Player Controls chain.`,
      nodeIds: issue.nodeIds,
      nodeLabel: issue.nodeLabel,
    })
  }
  for (const issue of directControlCollisionIssues(nodes, edges)) {
    diagnostics.push({
      id: issue.id,
      severity: 'error',
      category: 'connection',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      nodeIds: issue.nodeIds,
      nodeLabel: issue.nodeLabel,
    })
  }
  // A warning, not an error: the graph is buildable and does what it says.
  // What it does is just unrecoverable from the glass, which is worth seeing
  // while the wire is being drawn rather than on a bench.
  for (const issue of findPanelEnableRecoveryIssues(nodes, edges)) {
    diagnostics.push({
      id: `panel-enable-recovery-${issue.panelId}`,
      severity: 'warning',
      category: 'connection',
      title: 'This panel cannot be switched back on',
      message: issue.message,
      fix: issue.fix,
      nodeIds: [issue.panelId, issue.touchNodeId],
      nodeLabel: issue.panelLabel,
    })
  }

  /*
   * Both halves of an inert touch control, and neither is repaired by
   * removing anything.
   *
   * Only the unplaced half carries a performing action. Placing one control
   * the author asked for, into the first free rectangle, is the same act the
   * Connected group's own button performs — unlike auto-placing on connect,
   * which this design rejects because six wires would drop six overlapping
   * widgets onto a composition uninvited. The other half needs a wire aimed at
   * a particular property, which only the author can choose, so it names the
   * gesture and frames the nodes instead of pretending to guess.
   */
  const inert = inertControlIssues(nodes, edges, options.displayDocuments)
  /*
   * A template's controls waiting for their wire, said once per screen.
   *
   * They all want the same one wire, so a card per button was five ways of
   * saying one thing. Where the plan can connect them, the card does it;
   * where it cannot, it says the plan's own reason instead of a gesture.
   */
  const waitingByPanel = new Map<string, InertControlIssue[]>()
  for (const issue of inert) {
    if (issue.reason !== 'unconnected' || !issue.templateRole) continue
    waitingByPanel.set(issue.panelId, [...(waitingByPanel.get(issue.panelId) ?? []), issue])
  }
  for (const [panelId, waiting] of waitingByPanel) {
    const panel = nodes.find((node) => node.id === panelId)
    const document = panel ? options.displayDocuments?.[shownDesignId(panel.data.properties)] : undefined
    if (!panel || !document) continue
    const plan = templateControlPlan(panel, document, nodes, edges)
    const labels = waiting.map((issue) => issue.widgetLabel)
    const named = labels.length === 1 ? labels[0]
      : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
    const sourceEdge = edges.find((edge) => edge.target === panelId && edge.targetHandle === 'display')
    const source = sourceEdge ? nodes.find((node) => node.id === sourceEdge.source) : undefined
    const canConnect = plan.wires.length > 0
    diagnostics.push({
      id: `template-controls-waiting-${panelId}`,
      severity: 'warning',
      category: 'connection',
      title: labels.length === 1 ? 'A screen control isn’t connected yet' : 'Screen controls aren’t connected yet',
      message: `${named} on ${waiting[0].panelLabel}’s screen ${labels.length === 1 ? 'isn’t' : 'aren’t'} connected to anything yet, so pressing ${labels.length === 1 ? 'it' : 'them'} does nothing.`,
      fix: canConnect
        ? `Connect ${labels.length === 1 ? 'it' : 'them'} to ${source ? nodeLabel(source) : 'this screen’s source'}${plan.controlsWire ? ' with one Controls wire' : ''}.`
        : plan.unrouted[0]?.reason ?? 'Wire this screen’s Display input to the player or slideshow it controls.',
      nodeIds: [panelId, waiting[0].touchNodeId],
      nodeLabel: waiting[0].panelLabel,
      screenDesignId: waiting[0].displayId,
      ...(canConnect ? {
        action: 'connect-template-controls' as const,
        repair: { kind: 'connect-template-controls' as const, panelId },
      } : {}),
    })
  }

  for (const issue of inert) {
    if (issue.reason === 'unconnected' && issue.templateRole) continue
    diagnostics.push(issue.reason === 'unplaced' ? {
      id: `inert-control-unplaced-${issue.id}`,
      severity: 'warning',
      category: 'connection',
      title: 'This control has nowhere to be touched',
      message: `${issue.widgetLabel} is wired and the firmware can read it, but it is not on `
        + `${issue.panelLabel}'s screen, so no finger can reach it.`,
      fix: 'Place it on the screen — from here, or by dragging it out of the designer’s Connected group.',
      nodeIds: [issue.panelId, issue.touchNodeId],
      nodeLabel: issue.panelLabel,
      screenDesignId: issue.displayId,
      action: 'place-touch-control',
      repair: { kind: 'place-touch-control', displayId: issue.displayId, widgetId: issue.widgetId },
    } : {
      id: `inert-control-unconnected-${issue.id}`,
      severity: 'warning',
      category: 'connection',
      title: 'This control sets nothing',
      message: `${issue.widgetLabel} is drawn on ${issue.panelLabel}'s screen, but nothing is wired `
        + 'to what it would set, so pressing it on the panel does nothing.',
      fix: 'Drag from the Touch node’s Add control… socket onto the property it should drive, or delete '
        + 'the widget from the screen design.',
      nodeIds: [issue.touchNodeId, issue.panelId],
      nodeLabel: issue.panelLabel,
      screenDesignId: issue.displayId,
    })
  }

  // Keep the live drawer aligned with deploy validation. Display-generator
  // mismatches are especially misleading because the screen itself may still
  // render while a field stays blank or every touch is ignored.
  /*
   * These two walks report whole sentences, each of which already says what to
   * do after saying what is wrong. Splitting at the first sentence lets the
   * card lead with that remedy instead of pointing back at its own message.
   */
  // Wires a firmware refusal already names, so the kind warning on the same
  // wire does not say it a second time beneath it.
  const firmwareCauseEdges = new Set<string>()
  const problemAndRepair = (text: string, fallback: string): { message: string; fix: string; edgeIds?: string[] } => {
    const cause = controlGraphCause(text, nodes, edges)
    if (cause) {
      cause.edgeIds.forEach((id) => firmwareCauseEdges.add(id))
      return { message: cause.message, fix: cause.fix ?? fallback, ...(cause.edgeIds.length ? { edgeIds: cause.edgeIds } : {}) }
    }
    const split = text.match(/^(.+?[.!?])\s+(\S[\s\S]*)$/)
    return split ? { message: split[1], fix: split[2] } : { message: text, fix: fallback }
  }
  const liveDisplayIssues = findDisplayGeneratorIssues(nodes, edges, options.displayDocuments, options.groups)
  const displayNodeIds = nodes.filter((node) => DISPLAY_NODE_TYPES.has(node.data.nodeType)).map((node) => node.id)
  /*
   * Where a firmware message is actually pointing.
   *
   * Both walks name the node first ("LED Matrix: …", "Display Panel: …",
   * "Display Panel's screen design …"), so the card can go to that node and
   * the wires the walk objects to, instead of framing every display or every
   * LED output on the canvas.
   */
  const namedNode = (message: string, candidates: StudioNode[]) => candidates.find((node) =>
    [nodeLabel(node), String(node.data.label ?? ''), node.id]
      .some((name) => name && [':', '.', "'s "].some((joint) => message.startsWith(`${name}${joint}`))))
  const displayTarget = (message: string) => {
    const panel = namedNode(message, nodes.filter((node) => DISPLAY_NODE_TYPES.has(node.data.nodeType)))
    if (!panel) return {}
    const touch = nodes.find((node) => node.data.nodeType === 'TouchInput'
      && String(node.data.properties.panelId ?? '') === panel.id)
    const wires = edges.filter((edge) => edge.target === panel.id || (touch && edge.source === touch.id))
    const designId = panel.data.nodeType === 'TransportDisplay' ? shownDesignId(panel.data.properties) : ''
    /*
     * A Controls wire with nothing to carry has only one fix that loses
     * nothing: take it away. The other Controls complaints are about a chain
     * that does not reach far enough, where the wire may be half of something
     * the author is still building, so those stay advice.
     */
    const emptyControls = touch && message.includes(NO_CONTROLS_TO_CARRY)
      ? edges.filter((edge) => edge.source === touch.id && edge.sourceHandle === 'controls')
      : []
    return {
      nodeIds: [panel.id, ...(touch ? [touch.id] : [])],
      nodeLabel: nodeLabel(panel),
      ...(wires.length ? { edgeIds: wires.map((edge) => edge.id) } : {}),
      ...(designId ? { screenDesignId: designId } : {}),
      ...(touch && emptyControls.length ? {
        edgeIds: emptyControls.map((edge) => edge.id),
        fix: 'Disconnect the Controls wire: it has nothing to carry until a template places controls on this screen.',
        action: 'disconnect-touch-controls' as const,
        repair: { kind: 'disconnect-touch-controls' as const, touchId: touch.id },
      } : {}),
    }
  }
  const RUNTIME_INPUTS = new Set(['enabled', 'brightness', 'controls', 'ledToggle', 'brightnessUp', 'brightnessDown'])
  const playerEngine = (() => {
    const build = resolveBuildMode(nodes, edges)
    return build.mode === 'player' ? build.engine : null
  })()
  const outputTarget = (message: string) => {
    const output = namedNode(message, nodes.filter((node) => node.data.nodeType === 'MatrixOutput'))
    if (!output) return {}
    const wires = edges.filter((edge) => edge.target === output.id && RUNTIME_INPUTS.has(String(edge.targetHandle)))
    /*
     * One Controls wire on a player build has an unambiguous new home: the
     * engine's own Controls input carries the same lamp commands, and the
     * player obeys them there. Anything else — a button on Enabled, a knob on
     * Brightness — needs a mapping only the author can choose.
     */
    const engineControlsFree = !!playerEngine
      && !edges.some((edge) => edge.target === playerEngine.id && edge.targetHandle === 'controls')
    const movable = playerEngine && engineControlsFree && wires.length === 1 && wires[0].targetHandle === 'controls'
      ? wires[0] : undefined
    return {
      nodeIds: [output.id, ...new Set(wires.map((edge) => edge.source))],
      nodeLabel: nodeLabel(output),
      ...(wires.length ? { edgeIds: wires.map((edge) => edge.id) } : {}),
      ...(movable && playerEngine ? {
        fix: `Move the Controls wire onto ${nodeLabel(playerEngine)}, which carries the same commands and runs the lights on this build.`,
        action: 'route-controls-to-engine' as const,
        repair: { kind: 'route-controls-to-engine' as const, edgeId: movable.id, engineId: playerEngine.id },
      } : {}),
    }
  }
  liveDisplayIssues.errors.forEach((message, index) => diagnostics.push({
    id: `display-generator-error-${index}`,
    severity: 'error',
    category: 'connection',
    title: 'Display firmware cannot honour this setup',
    ...problemAndRepair(message, 'Change the wiring it names, then try again.'),
    nodeIds: displayNodeIds,
    nodeLabel: displayNodeIds.length === 1
      ? nodeLabel(nodes.find((node) => node.id === displayNodeIds[0])!)
      : 'Displays',
    ...displayTarget(message),
  }))
  liveDisplayIssues.warnings.forEach((message, index) => diagnostics.push({
    id: `display-generator-warning-${index}`,
    severity: 'warning',
    category: 'connection',
    title: 'Display firmware will leave a value blank',
    ...problemAndRepair(message, 'Wire the value to a source this build can read.'),
    nodeIds: displayNodeIds,
    nodeLabel: displayNodeIds.length === 1
      ? nodeLabel(nodes.find((node) => node.id === displayNodeIds[0])!)
      : 'Displays',
    ...displayTarget(message),
  }))

  // Output-control failures must be visible before deploy too, including a
  // supported touch chain with an unsupported local Player Controls override.
  findOutputRuntimeIssues(nodes, edges, options.displayDocuments, options.groups).errors.filter((message) => !liveDisplayIssues.errors.includes(message)).forEach((message, index) => diagnostics.push({
    id: `output-runtime-error-${index}`,
    severity: 'error', category: 'connection',
    title: 'Output firmware cannot honour these controls',
    ...problemAndRepair(message, 'Change the wiring it names, then try again.'),
    nodeIds: nodes.filter((node) => ['MatrixOutput', 'ControlMap', 'MasterSpeed'].includes(node.data.nodeType)).map((node) => node.id),
    nodeLabel: 'Output controls',
    ...outputTarget(message),
  }))
  for (let index = diagnostics.length - 1; index >= 0; index--) {
    const diagnostic = diagnostics[index]
    if (diagnostic.id.startsWith('unusable-player-control-') && diagnostic.edgeIds?.some((id) => firmwareCauseEdges.has(id))) {
      diagnostics.splice(index, 1)
    }
  }

  const perfGen = generator
  if (perfGen && incoming.has(`${perfGen.id}:patternset`)) {
    const link = edges.find((edge) => edge.target === perfGen.id && edge.targetHandle === 'patternset')
    const collection = link && nodes.find((node) => node.id === link.source && node.data.nodeType === 'PatternCollection')
    const patternIds = collection ? ((collection.data.properties as { patternIds?: string[] }).patternIds ?? []) : []
    if (collection && patternIds.length === 0) {
      diagnostics.push({
        id: `${collection.id}-empty`, severity: 'warning', category: 'show',
        title: 'Pattern Collection is empty',
        message: 'The connected collection cannot produce a show without patterns.',
        fix: 'Add at least one saved pattern to this Pattern Collection.',
        nodeIds: [collection.id], nodeLabel: nodeLabel(collection),
      })
    }
  }

  // Said of every wired collection, whichever engine plays it: the byte-wide
  // pattern cursors are shared by the show and the SD player alike.
  for (const { collection, count } of oversizedPatternCollections(nodes, edges)) {
    diagnostics.push({
      id: `${collection.id}-too-many-patterns`, severity: 'error', category: 'show',
      title: `Pattern Collection holds more than ${MAX_FIRMWARE_PATTERNS} patterns`,
      message: `${nodeLabel(collection)} lists ${count} patterns, but the sketch's pattern cursor counts to ${MAX_FIRMWARE_PATTERNS}, so the ones past it would never play.`,
      fix: `Remove ${count - MAX_FIRMWARE_PATTERNS} patterns from ${nodeLabel(collection)}, or split the show across collections.`,
      nodeIds: [collection.id], nodeLabel: nodeLabel(collection),
    })
  }

  // A hardware part chosen as the source of an Audio capability node is wired
  // by that choice, not by a cable, so it is never "disconnected".
  const capabilityProviderIds = audioCapabilityProviderIds(nodes)

  for (const node of nodes) {
    if (
      node.data.nodeType === terminalType ||
      isPortlessNodeType(node.data.nodeType) ||
      capabilityProviderIds.has(node.id) ||
      edges.some((edge) => edge.source === node.id || edge.target === node.id)
    ) continue
    // An enabled meter with no wires already has its "no Audio input" card,
    // which names the one wire it needs; a second card would say it again.
    if (node.data.nodeType === 'StereoVuMeter'
      && (node.data.properties as Record<string, unknown>).enabled !== false) continue
    // A microphone is hidden on the canvas and reaches the graph through an
    // Audio node, so with none there is nothing to locate or wire — say what to add.
    if ((node.data.nodeType === 'MicInput' || node.data.nodeType === 'LineInput')
      && !nodes.some((other) => other.data.nodeType === 'Audio')) {
      diagnostics.push({
        id: `${node.id}-unused`, severity: 'warning', category: 'connection',
        title: `${nodeLabel(node)} is not used yet`,
        message: 'Audio reaches the graph through an Audio node, and there is not one yet.',
        fix: 'Add an Audio node. It picks up this hardware on its own.',
        nodeIds: [], nodeLabel: nodeLabel(node),
        action: 'add-audio-node',
      })
      continue
    }
    diagnostics.push({
      id: `${node.id}-disconnected`, severity: 'warning', category: 'connection',
      title: `${nodeLabel(node)} is disconnected`,
      message: 'This node does not send or receive any signal.',
      fix: 'Connect one of its outputs to a compatible downstream input, or remove the unused node.',
      nodeIds: [node.id], nodeLabel: nodeLabel(node),
    })
  }

  return diagnostics
}

/** The hardware parts an Audio node names as its source. The choice wires
 *  them, not a cable, so neither the diagnostics nor the warning list calls
 *  them disconnected. */
function audioCapabilityProviderIds(nodes: StudioNode[]): Set<string> {
  const ids = new Set<string>()
  for (const node of nodes) {
    const sourceId = (node.data.properties as Record<string, unknown>).sourceId
    const provider = node.data.nodeType === 'Audio' ? resolveAudioCapabilitySource(nodes, sourceId) : null
    if (provider) ids.add(provider.node.id)
  }
  return ids
}

export function validateGraph(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = '', displayDocuments?: DisplayDocumentRegistry, groups: GroupRegistry = {}): ValidationResult {
  const errors: string[] = [], warnings: string[] = []
  if (nodes.length === 0) { errors.push('No nodes in graph'); return { errors, warnings } }

  const outputs = nodes.filter(n => n.data.nodeType === 'MatrixOutput')
  const capabilities = resolveBuildMode(nodes, edges).capabilities
  const hasOutput = outputs.length > 0
    || capabilities.standaloneVuOutput
    || capabilities.standaloneDisplayOutput
    || capabilities.analogOutput
    || capabilities.streamOutput
  if (!hasOutput) errors.push('LED output is missing')

  const incoming = new Set(edges.filter(e => e.target && e.targetHandle).map(e => `${e.target}:${e.targetHandle}`))
  if (outputs.length > 0) {
    for (const [index, out] of outputs.entries()) {
      /*
       * A frame is the only thing that reaches an LED output — the SD card is a
       * bench part rather than a cable into this node.
       *
       * An SD show used to be excused from this, on the grounds that the player
       * drives its LEDs from the card so the output is configured rather than
       * wired. The exception is gone: the Performance Generator has a `frame`
       * output now and the show's destination is that edge, so a show answers
       * this requirement the same way every other graph does.
       */
      if (!incoming.has(`${out.id}:frame`)) {
        errors.push(outputs.length === 1
          ? 'LED output has no Frame input connected'
          : `LED output ${index + 1} has no Frame input connected`)
      }
    }
  }

  // Every error this function reports about the graph itself comes from the one
  // list the deploy UI gates on, so a rule cannot be an error here and a no-op
  // at the Upload button. Only the warning halves are collected separately
  // below.
  errors.push(...findDeployBlockingErrors(nodes, edges, selectedFqbn, displayDocuments, groups))
  // The gate above names a node this version cannot build; every warning below
  // reads the graph without it, as the gate's own rules do. A firmware walk
  // handed a held TFT panel throws.
  warnings.push(...validateWarnings(withoutUnresolved(nodes, edges, { expanderPins: true }), selectedFqbn, displayDocuments, groups, errors))

  const capabilityProviders = audioCapabilityProviderIds(nodes)
  const isolated = nodes.filter(n =>
    n.data.nodeType !== 'MatrixOutput' &&
    !isPortlessNodeType(n.data.nodeType) &&
    !capabilityProviders.has(n.id) &&
    !edges.some(e => e.source === n.id || e.target === n.id)
  )
  if (isolated.length > 0)
    warnings.push(`${isolated.length} node${isolated.length > 1 ? 's' : ''} not connected to anything`)

  return { errors, warnings }
}

/** `validateGraph`'s warnings, and the RAM budget error, for a buildable graph. */
function validateWarnings(
  graph: { nodes: StudioNode[]; edges: StudioEdge[] },
  selectedFqbn: string,
  displayDocuments: DisplayDocumentRegistry | undefined,
  groups: GroupRegistry,
  errors: string[],
): string[] {
  const { nodes, edges } = graph
  const warnings: string[] = []
  const incoming = new Set(edges.filter(e => e.target && e.targetHandle).map(e => `${e.target}:${e.targetHandle}`))
  warnings.push(...findPreviewOnlyWarnings(nodes, edges))
  warnings.push(...findAudioSourceSwitchIssues(nodes, edges, selectedFqbn).warnings)
  warnings.push(...findRtcWarnings(nodes))
  warnings.push(...findCustomBoardIssues(nodes).warnings)
  warnings.push(...findNetworkConfigWarnings(nodes))
  warnings.push(...findEthernetWarnings(nodes, selectedFqbn))
  warnings.push(...rtcModuleValidationIssues(nodes, edges)
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...serialPartValidationIssues(nodes, edges)
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...dmxFixtureValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...webRemoteValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...findBuzzerWarnings(nodes, selectedFqbn))
  warnings.push(...powerAmplifierFeedIssues(nodes, edges)
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...findScheduleIssues(nodes, edges).map((issue) => issue.message))
  warnings.push(...findPinRangeWarnings(nodes))
  warnings.push(...findBoardPinCompatibility(nodes, selectedFqbn).warnings)
  warnings.push(...findPlayerControlMappingWarnings(nodes, edges))
  warnings.push(...findSharedControlSourceWarnings(nodes, edges))
  warnings.push(...findUnusablePlayerControlWarnings(nodes, edges))
  warnings.push(...findSignalRangeWarnings(nodes, edges))
  // Errors from this walk are already in the deploy gate above.
  warnings.push(...findDisplayGeneratorIssues(nodes, edges, displayDocuments, groups).warnings)

  warnings.push(...findMirroredOutputMismatches(nodes, edges))
  // Its errors are already in the deploy gate above.
  warnings.push(...ledDriverDiagnostics(nodes).filter((issue) => issue.severity === 'warning').map((issue) => issue.title))

  const ram = estimateFirmwareRam(nodes, edges, displayDocuments, groups)
  const ramBudgetIssue = findFirmwareRamBudgetIssue(nodes, edges, displayDocuments, groups)
  if (ramBudgetIssue) {
    errors.push(ramBudgetIssue.message)
  } else if (ram) {
    const advisory = advisoryRamMessage(nodes, selectedFqbn, ram.internalBytes)
    if (advisory) {
      warnings.push(`${advisory} — reduce LED dimensions or custom screens and run a compile-capacity check. PSRAM moves LED render buffers only; display allocations remain internal`)
    }
  }

  const master = relevantMusicPlayer(nodes, edges)
  if (master && !incoming.has(`${master.id}:patternset`)) {
    warnings.push('Music Player has no Pattern Collection wired')
  }

  // Error-severity show-engine issues likewise arrive through the deploy gate.
  for (const issue of showEngineIssues(nodes, edges)) {
    if (issue.severity !== 'error') warnings.push(issue.title)
  }

  // Music-sync generator: an empty collection produces nothing. The songs come
  // from the Music Library's store, with no wire to check; packaging refuses a
  // show with no analysed song (showPackagingIssues).
  const perfGen = relevantPerformanceGenerator(nodes, edges)
  if (perfGen && incoming.has(`${perfGen.id}:patternset`)) {
    const link = edges.find(e => e.target === perfGen.id && e.targetHandle === 'patternset')
    const coll = link && nodes.find(n => n.id === link.source && n.data.nodeType === 'PatternCollection')
    const ids = coll ? ((coll.data.properties as { patternIds?: string[] }).patternIds ?? []) : []
    if (coll && ids.length === 0) {
      warnings.push('Pattern Collection wired to Performance Generator is empty')
    }
  }
  return warnings
}
