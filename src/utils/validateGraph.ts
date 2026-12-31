import { collectionPatternIds, patternSetSources } from '../state/patterns/patternSets'
import { expandGroups } from '../state/expandGroups'
import type { GroupRegistry } from '../state/evaluator/types'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import {
  ADDRESSABLE_CHIPSET_OPTIONS,
  CLOCKLESS_CHIPSET_OPTIONS,
  isPortlessNodeType,
  SPI_CHIPSETS,
  supportsScalarExpression,
} from '../state/nodeLibrary'
import { isLinearForm, outputForm } from '../state/output/ledOutputForm'
import { paletteBankEntries } from '../state/palettes/paletteBank'
import { wiredShowPalettes } from '../state/patterns/patternCollectionWiring'
import { hasAudioOutputStage, isClassicEsp32Fqbn, isEsp32S3Fqbn } from '../state/audio/audioOutput'
import { targetFamilyFromFqbn } from '../build/buildProfile'
import { resolveShowTarget } from '../state/player/showTarget'
import { evaluateScalarExpression, SCALAR_EXPRESSION_HELP } from '../nodes/shared/scalarExpression'
import { isFieldFormulaValid, isNodeFormulaValid, isScalarFormulaValid } from '../nodes/shared/formulaLang'
import { isValidRtcDateTime } from '../state/peripherals/rtc'
import { clockTimeZone, isKnownTimeZone } from '../state/peripherals/timeZones'
import { parseScheduleTime } from '../nodes/signal/schedule'
import { validateMatrixLayout, tileRotationAt } from '../state/output/xyLayout'
import { compositionDims } from '../state/output/outputRouting'
import { wantsSupersample } from '../state/output/renderScale'
import { closestLedSpacingMm, positionsMmPerUnit, stringPositions } from '../state/output/stringPositions'
import { asSdVideoClip, sdvPath } from '../state/evaluator/sdVideo'
import { MAX_PIN_NUMBER } from '../build/boards/boardGpio'
import { collectPinUses } from '../build/hardwareManifest'
import { parseIpv4 } from './ipv4'
import { wifiPasswordProblem, wifiSsidProblem } from './wifiCredentialValidation'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import { resolveBuildMode } from '../state/upload/buildMode'
import {
  findPinCollisions,
  findI2cAddressCollisions,
  pinCollisionTitle,
  pinCollisionFix,
  addressCollisionMessage,
  busAssignmentFor,
} from '../build/pins/busTopology'
import { profileI2cDefault } from '../build/boards/boardI2cDefaults'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { undersizedSegments } from '../build/power/powerCap'
import { ledIdleMilliamps } from '../codegen/output/powerLimitCpp'
import { converterRoles, powerConverterModuleFor } from '../state/peripherals/powerConverter'
import { micFqbnForBoardProfile, micSupportedForBoard, micUnsupportedMessage } from '../build/pins/micPinDefaults'
import { estimateWireTime, wireTimeAdvice } from './wireTime'
import { findLedDriverErrors, ledDriverDiagnostics } from './ledDriverIssues'
import { ledPitchMm } from '../build/hardware'
import { ledProductDiagnostics } from './ledProductValidation'
import { ledRailDiagnostics } from './ledRailValidation'
import { mainsDiagnostics } from './mainsValidation'
import { withoutUnresolved } from '../build/parts/partResolution'
import { shownDesignId } from '../state/displays/transportDisplay'
import { templateControlPlan } from '../state/displays/templateControlPlan'
import { stereoVuCanLight } from '../state/audio/stereoVuSizing'
import { audioCapabilitySources, resolveAudioCapabilitySource } from '../state/audio/audioCapabilities'
import { audioSourceSwitchFor, audioSwitchProblems } from '../state/audio/audioSourceSwitch'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import { usesNetwork } from '../codegen/peripherals/networkCpp'
import { boardSyncsClock } from '../codegen/peripherals/boardSyncCpp'
import { findSignalLoops, reachableFromOutputs } from '../codegen/emitOrder'
import { hasUncrossableWire } from '../build/boardLinks'
import {
  boardHostnameProblem, boardNetworkCredentialsIn, boardNetworkIdentity, networkBoardIn,
} from '../state/peripherals/boardNetwork'
import { wifiRadioUsedIn } from '../build/wifiRadio'
import { WEB_REMOTE_NODE_TYPE } from '../state/peripherals/webRemote'
import { fqbnHasWifi } from '../state/peripherals/networkCapability'
import { espNowInputValidationIssues } from './espNowInputValidation'
import { homeAssistantValidationIssues } from './homeAssistantValidation'
import { HOME_ASSISTANT_NODE_TYPE } from '../state/peripherals/homeAssistant'
import { dinMidiInputs, midiUsesUart } from '../state/peripherals/midiSource'
import { dmx512Inputs } from '../state/peripherals/dmxTransceiver'
import { findDataLaneErrors, findDataLaneIssuesInGraph } from './dataLaneValidation'
import { withoutTransientNodes } from '../state/debug/debugNode'
import {
  dataLinkLabel,
  dataLinkPartId,
  pixelDataExtenderSupports,
  usesDataLink,
} from '../state/peripherals/pixelDataExtender'
import {
  type GraphDiagnostic,
  type GraphDiagnosticOptions,
  type GraphRepair,
  NO_CONTROLS_TO_CARRY,
  nodeLabel,
  validationIssueMessage,
} from './graphDiagnostics'
import { estimatePowerLoad } from './powerEstimate'
import { advisoryRamMessage, DISPLAY_NODE_TYPES, estimateFirmwareRam, findFirmwareRamBudgetIssue } from './firmwareRamEstimate'
import {
  boardPinCompatibilityFindings,
  type BoardPinFinding,
  deliberatelySharedPinUses,
  exactBoardPinFindings,
  findBoardPinCompatibility,
  findCustomBoardIssues,
  findExactBoardPinIssues,
  findMirroredOutputMismatches,
  findPinConflicts,
  findPinRangeWarnings,
  freeStrapAddress,
  i2cDevices,
  isValidPinNumber,
  selectedBoardProfile,
} from './boardPinValidation'
import {
  audioChainValidationIssues,
  bluetoothPlayerValidationIssues,
  buzzerValidationIssues,
  collectedPatternValidationIssues,
  dfPlayerValidationIssues,
  dmxFixtureValidationIssues,
  ethernetValidationIssues,
  findAudioChainErrors,
  findBluetoothPlayerErrors,
  findBuzzerErrors,
  findBuzzerWarnings,
  findCollectedPatternErrors,
  findDfPlayerErrors,
  findDmxFixtureErrors,
  findEthernetErrors,
  findEthernetWarnings,
  findIrRemoteErrors,
  findPowerAmplifierFeedErrors,
  findPresenceSensorErrors,
  findProtectedSwitchErrors,
  findPwmStripErrors,
  findRadioPlayerErrors,
  findRtcModuleErrors,
  findSerialPartErrors,
  findStepValueErrors,
  findUartErrors,
  findWebRemoteErrors,
  findWirelessUpdateErrors,
  irRemoteValidationIssues,
  networkUsers,
  powerAmplifierFeedIssues,
  presenceSensorValidationIssues,
  dimmedPinValidationIssues,
  protectedSwitchValidationIssues,
  pwmStripValidationIssues,
  radioPlayerValidationIssues,
  relevantMusicPlayer,
  relevantPerformanceGenerator,
  roundGlassValidationIssues,
  rtcModuleValidationIssues,
  rtcRailValidationIssues,
  serialPartValidationIssues,
  stepValueValidationIssues,
  uartValidationIssues,
  webRemoteNotServedId,
  webRemoteValidationIssues,
  wirelessUpdateValidationIssues,
} from './partValidation'
import {
  controlGraphCause,
  directControlCollisionIssues,
  findPlayerControlMappingWarnings,
  findSharedControlSourceWarnings,
  findSignalRangeWarnings,
  findUnusablePlayerControlWarnings,
  type InertControlIssue,
  inertControlIssues,
  playerControlMappingIssues,
  sharedControlSourceIssues,
  showEngineIssues,
  signalRangeIssues,
  unusablePlayerControlIssues,
} from './showControlValidation'
import {
  adcRailValidationIssues,
  analogSensorRangeIssues,
  findI2cBusErrors,
  findFixedI2sPinErrors,
  findSpiBusErrors,
  findUnresolvedPartErrors,
  i2cBusValidationIssues,
  fixedI2sPinValidationIssues,
  spiBusValidationIssues,
  unmeasuredEnvironmentOutputIssues,
  unmeasuredGyroOutputIssues,
  unresolvedPartValidationIssues,
} from './busValidation'
import { findDisplayGeneratorIssues, findOmittedPartIssues, findOutputRuntimeIssues, findPanelEnableRecoveryIssues } from './displayGeneratorValidation'
import { codeGlobalValidationIssues, findCodeGlobalErrors } from './codeGlobalValidation'

export { NO_CONTROLS_TO_CARRY } from './graphDiagnostics'
export type {
  GraphDiagnosticSeverity,
  GraphDiagnosticCategory,
  GraphDiagnosticAction,
  GraphRepair,
  GraphDiagnosticFix,
  GraphDiagnostic,
  GraphDiagnosticOptions,
} from './graphDiagnostics'
export { ledDrivingOutputs, outputLedCount, estimatePowerLoad } from './powerEstimate'
export type { PowerEstimate } from './powerEstimate'
export {
  DISPLAY_RAM_BYTES_BY_NODE_TYPE,
  DISPLAY_NODE_TYPES,
  estimatePatternFirmwareRam,
  patternRamBudget,
  estimateFirmwareRam,
  BOARD_LINK_WIFI_DRIVER_RAM_BYTES,
  advisoryRamBudgetFor,
  firmwareRamContributors,
  findFirmwareRamBudgetIssue,
} from './firmwareRamEstimate'
export type {
  FirmwareRamEstimate,
  FirmwareRamContributor,
  FirmwareRamBudgetIssue,
  PatternFirmwareRam,
  PatternRamBudget,
} from './firmwareRamEstimate'
export {
  deliberatelySharedPinUses,
  i2cStrapAddressAvailable,
  findPinConflicts,
  findMirroredOutputMismatches,
  isValidPinNumber,
  findPinRangeWarnings,
  findCustomBoardIssues,
  selectedBoardProfile,
  findExactBoardPinIssues,
  exactBoardPinFindings,
  findBoardPinCompatibility,
  boardPinCompatibilityFindings,
} from './boardPinValidation'
export type { BoardPinCompatibility, BoardPinFinding, BoardPinFindings } from './boardPinValidation'
export {
  irRemoteSupportedForFqbn,
  findWebRemoteErrors,
  findEthernetErrors,
  findRtcModuleErrors,
  protectedSwitchValidationIssues,
  pwmStripValidationIssues,
  findPwmStripErrors,
  findProtectedSwitchErrors,
  findBuzzerErrors,
  findPowerAmplifierFeedErrors,
  findAudioChainErrors,
  findIrRemoteErrors,
  findPresenceSensorErrors,
  findDfPlayerErrors,
  findUartErrors,
  findSerialPartErrors,
  findDmxFixtureErrors,
  findCollectedPatternErrors,
  findRadioPlayerErrors,
  findBluetoothPlayerErrors,
  findStepValueErrors,
} from './partValidation'
export {
  findSignalRangeWarnings,
  findSignalRangeHints,
  findUnusablePlayerControlWarnings,
  findSharedControlSourceWarnings,
  findPlayerControlMappingWarnings,
} from './showControlValidation'
export {
  unmeasuredGyroOutputIssues,
  unmeasuredEnvironmentOutputIssues,
  findI2cBusErrors,
  findFixedI2sPinErrors,
  findSpiBusErrors,
  unresolvedPartValidationIssues,
  findUnresolvedPartErrors,
  tftLayoutFitValidationIssues,
} from './busValidation'
export {
  selectedGenerator,
  findOutputRuntimeIssues,
  findDisplayGeneratorIssues,
  findPanelEnableRecoveryIssues,
} from './displayGeneratorValidation'
export type { SelectedGenerator, PanelEnableRecoveryIssue } from './displayGeneratorValidation'

export interface ValidationResult {
  errors:   string[]
  warnings: string[]
}

// Boards ESP32-HUB75-MatrixPanel-DMA actually supports (its 'LCD mode' DMA
// peripheral) — the classic ESP32 and its S2/S3 successors, not the RISC-V
// C3/C6/H2 variants (or any other board family). Plain base FQBNs: the
// upload UI passes `selectedFqbn` without a `:PSRAM=…` suffix here (that's
// only appended at the actual build/compile call site).
/** HUB75's LCD-mode DMA is in the classic ESP32, S2 and S3, on any board built round one. */
function fqbnSupportsHub75(fqbn: string): boolean {
  if (isClassicEsp32Fqbn(fqbn) || isEsp32S3Fqbn(fqbn)) return true
  return fqbn.startsWith('esp32:esp32:') && targetFamilyFromFqbn(fqbn) === 'esp32-s2'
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
    if (!stereoVuCanLight(node, edges)) return []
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
  if (!wiredNetworkIn(nodes)) {
    const { ssid, password } = boardNetworkCredentialsIn(nodes)
    if (!ssid.trim()) warnings.push(boardMissingSsidMessage(label))
    const ssidProblem = wifiSsidProblem(ssid)
    if (ssidProblem) warnings.push(`${label}'s Wi-Fi name ${ssidProblem}`)
    const passwordProblem = wifiPasswordProblem(password)
    if (passwordProblem) warnings.push(`${label}'s Wi-Fi password ${passwordProblem}`)
  }
  const hostnameProblem = boardHostnameProblem(identity.hostname)
  if (hostnameProblem) warnings.push(`${label}'s hostname ${hostnameProblem}`)
  if (!identity.useDhcp) {
    for (const [value, what] of [[identity.staticIp, 'static IP address'], [identity.staticGateway, 'gateway address'], [identity.staticSubnet, 'subnet mask']]) {
      if (!value) warnings.push(`${label} has no ${what}, so the sketch ignores the static settings and uses DHCP`)
    }
  }
  return warnings
}

/**
 * Static-address fields that are filled in but are not addresses. Unlike an
 * empty one they cannot be what was meant, so they stop the build.
 */
function findNetworkAddressErrors(nodes: StudioNode[]): string[] {
  if (networkUsers(nodes).length === 0) return []
  const board = networkBoardIn(nodes)
  const identity = boardNetworkIdentity(board)
  if (identity.useDhcp) return []
  const label = board ? nodeLabel(board) : 'Board'
  return ([
    [identity.staticIp, 'static IP address'], [identity.staticGateway, 'gateway address'],
    [identity.staticSubnet, 'subnet mask'], [identity.staticDns, 'DNS address'],
  ] as const).flatMap(([value, what]) => (value && !isIpv4(value) ? [`${label} has an invalid ${what}`] : []))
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
  // Card files are named after the clip, and FAT ignores case. A copied node
  // keeps its clip's ID, so it shares the file rather than clashing.
  const cardFiles = new Map<string, { node: StudioNode; id: string; file: string }>()
  for (const node of used) {
    const clip = asSdVideoClip((node.data.properties as Record<string, unknown>).clip)
    if (!clip) {
      errors.push(`${name(node)} has no clip. Drop a video on the node to import it.`)
      continue
    }
    const path = sdvPath(clip.name)
    const first = cardFiles.get(path.toLowerCase())
    if (!first) cardFiles.set(path.toLowerCase(), { node, id: clip.id, file: clip.name })
    else if (first.id !== clip.id) {
      errors.push(`${name(first.node)} (${first.file}) and ${name(node)} (${clip.name}) both use ${path} on the SD card, so one clip would overwrite the other. Import one of them again, or rename its video file and import that.`)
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

/**
 * Wires that run in a ring: the sketch would read a value before declaring it,
 * though the preview runs it. Only nodes that are built count, and collected
 * patterns are walked as their own graphs.
 */
export function signalLoopIssues(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const visited = new Set<string>()
  // A Music Player or show build has its own generator for the root graph; only
  // its collected patterns are ordered here.
  const rootOrdered = resolveBuildMode(nodes, edges).mode === 'sketch'
  const visit = (graphNodes: StudioNode[], graphEdges: StudioEdge[], sink: string) => {
    const flat = expandGroups(graphNodes, graphEdges, groups)
    const live = reachableFromOutputs(flat.nodes, flat.edges, sink)
    const ordered = sink === 'GroupOutput' || rootOrdered
    for (const loop of ordered ? findSignalLoops(live, flat.edges) : []) {
      const names = loop.map(nodeLabel).join(', ')
      issues.push({
        id: `signal-loop-${loop.map((node) => node.id).join('-')}`, severity: 'error', category: 'connection',
        title: 'Wires form a loop',
        message: `${names} feed each other in a loop, which the generated sketch cannot order.`,
        fix: 'Remove one wire in the loop.',
        nodeIds: loop.map((node) => node.id),
      })
    }
    for (const node of live) {
      const ids = node.data.nodeType === 'PatternCollection' ? node.data.properties.patternIds : undefined
      if (!Array.isArray(ids)) continue
      for (const id of ids) {
        if (typeof id !== 'string' || visited.has(id) || !groups[id]) continue
        visited.add(id)
        visit(groups[id].nodes, groups[id].edges, 'GroupOutput')
      }
    }
  }
  visit(nodes, edges, 'MatrixOutput')
  return issues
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
  const found = new Map<string, { collection: StudioNode; count: number }>()
  for (const edge of edges) {
    if (String(edge.targetHandle ?? '') !== 'patternset') continue
    const { collections, sets } = patternSetSources(nodes, edges, edge.target)
    // Two sets behind a live Pattern Set Switch share one cursor.
    const collection = sets ? nodes.find((node) => node.id === sets.switchId) : collections[0]
    const count = collections.reduce((sum, entry) => sum + collectionPatternIds(entry).length, 0)
    if (collection && count > MAX_FIRMWARE_PATTERNS) found.set(collection.id, { collection, count })
  }
  return [...found.values()]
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

/**
 * Whether the one-board network gate speaks for `node`: a network user that
 * does not name its board in its own findings. The Web Remote, an internet
 * radio Music Player, a Home Assistant node and a Board's wireless updates do
 * (webRemoteValidationIssues, wirelessUpdateValidationIssues,
 * radioPlayerValidationIssues, homeAssistantValidationIssues).
 */
export function underNetworkGate(node: Pick<StudioNode, 'data'>): boolean {
  const type = node.data.nodeType
  if (type === 'Board') return boardSyncsClock(node)
  return usesNetwork(node) && type !== WEB_REMOTE_NODE_TYPE && type !== 'PatternMaster' && type !== HOME_ASSISTANT_NODE_TYPE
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
  if (selectedFqbn && nodes.some((node) => node.data.nodeType === 'LineInput') && !isEsp32S3Fqbn(selectedFqbn)) {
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
  // A cable, from the bench's module or the board's own port, stands in for
  // the radio; `wiredNetworkIn` is the one resolver that knows both.
  if (selectedFqbn && nodes.some(underNetworkGate) && !wiredNetworkIn(nodes) && !fqbnHasWifi(selectedFqbn)) {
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
  ) && !fqbnSupportsHub75(selectedFqbn)) {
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
 * unresolved, so the deploy UI passes its prepared documents. `phonePageArt`
 * is the same: without a page design's art its size is not judged, so the
 * deploy UI, which builds nothing until that art is in, passes it.
 */
export function findDeployBlockingErrors(
  nodes: StudioNode[],
  edges: StudioEdge[],
  selectedFqbn = '',
  displayDocuments?: DisplayDocumentRegistry,
  groups: GroupRegistry = {},
  phonePageArt?: GraphDiagnosticOptions['phonePageArt'],
): string[] {
  // A Debug node and its wire are a workshop instrument, not project content.
  const live = withoutTransientNodes(nodes, edges)
  if (live.nodes !== nodes) {
    return findDeployBlockingErrors([...live.nodes], [...live.edges], selectedFqbn, displayDocuments, groups, phonePageArt)
  }
  // A node this version cannot build is reported once, here, and left out of
  // every other rule: its spec would be a stand-in, so a pin or address error
  // computed from it would blame the wrong thing.
  const unresolved = findUnresolvedPartErrors(nodes, edges)
  // Some of these (a layout that does not fit, a strap address) hold no node
  // out, so the graph is only checked again when one was removed.
  // Every build reads a GPIO expander, an external ADC and an I2C multiplexer.
  const resolved = unresolved.length > 0 ? withoutUnresolved(nodes, edges, { expanderPins: true }) : null
  if (resolved && resolved.held.length > 0) {
    return [...unresolved, ...findDeployBlockingErrors(resolved.nodes, resolved.edges, selectedFqbn, displayDocuments, groups, phonePageArt)]
  }
  // Both walks can name the same problem; the display half is the more specific
  // sentence, so it wins and the runtime half is deduped against it (the same
  // order validateGraph and the drawer already use).
  const displayIssues = findDisplayGeneratorIssues(nodes, edges, displayDocuments, groups)
  const runtimeIssues = findOutputRuntimeIssues(nodes, edges, displayDocuments, groups).errors
    .filter((message) => !displayIssues.errors.includes(message))

  return [
    ...unresolved,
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
    ...findCodeGlobalErrors(nodes, edges, groups),
    ...findStereoVuMeterErrors(nodes, edges),
    ...findIrRemoteErrors(nodes, edges, selectedFqbn),
    ...findPresenceSensorErrors(nodes, selectedFqbn),
    ...findDfPlayerErrors(nodes),
    ...findProtectedSwitchErrors(nodes, edges, selectedFqbn),
    ...findPwmStripErrors(nodes),
    ...signalLoopIssues(nodes, edges, groups).map(validationIssueMessage),
    ...findUartErrors(nodes, selectedFqbn),
    ...findBluetoothPlayerErrors(nodes, edges, selectedFqbn),
    ...findRadioPlayerErrors(nodes, edges, selectedFqbn),
    ...findBuzzerErrors(nodes, selectedFqbn),
    ...findEthernetErrors(nodes, selectedFqbn),
    ...findWebRemoteErrors(nodes, selectedFqbn, { edges, displayDocuments, phonePageArt }),
    ...findWirelessUpdateErrors(nodes, selectedFqbn),
    ...espNowInputValidationIssues(nodes, selectedFqbn).map(validationIssueMessage),
    ...homeAssistantValidationIssues(nodes, edges, selectedFqbn)
      .filter((issue) => issue.severity === 'error').map(validationIssueMessage),
    ...findI2cBusErrors(nodes),
    ...findSpiBusErrors(nodes, edges),
    ...findNetworkAddressErrors(nodes),
    ...findFixedI2sPinErrors(nodes),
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
    const yours = supply.otherBoardsMa > 0 ? `this board's ${amps(supply.ratingMa)} share of your supply` : supply.segments.length > 1 ? `your supplies' ${amps(supply.ratingMa)}` : `your ${amps(supply.ratingMa)} supply`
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
  // A cap at or under what the LED chips draw with every LED off: FastLED
  // finds no brightness that fits and keeps the whole fixture dark.
  const idleMa = ledIdleMilliamps(nodes, power.supplyVolts)
  if (board && power.configuredMa != null && power.configuredMa <= idleMa) {
    const raised = power.defaultCapMa > idleMa ? power.defaultCapMa : null
    diagnostics.push({
      id: `${board.id}-cap-under-idle`, severity: 'warning', category: 'power',
      title: 'The power cap keeps the LEDs dark',
      message: `The cap is ${amps(power.configuredMa)}, and the chips in ${power.ledCount} LEDs draw about ${amps(idleMa)} even when every LED is off. Nothing is left to light them, so FastLED keeps them off.`,
      fix: raised != null ? `Raise the cap to ${amps(raised)}.` : 'Use a larger supply, or fewer LEDs.',
      nodeIds: [], nodeLabel: nodeLabel(board),
      ...(raised != null ? {
        action: 'set-power-cap' as const,
        repair: { kind: 'set-power-cap' as const, milliamps: raised, ...(boardId ? { boardId } : {}) },
      } : {}),
    })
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

/**
 * Rich, continuously consumable validation for editor UI. `validateGraph`
 * intentionally keeps its compact string result for deploy callers; this
 * companion supplies stable ids, node attribution, and concrete remediation.
 */
const I2C_BUS_REPAIR_FIX = 'Move every I2C part together onto the board’s SDA and SCL pins, so they stay on one bus.'

/**
 * The pin a board-pin message is about, when Studio can move it by itself.
 *
 * Only a plain numeric field on a node — a part's own `pin`, `dataPin`, … —
 * qualifies. A pin the board or core owns, or one kept inside a list (a
 * Button Bank row), is left to the pin field, where the author can see which
 * row they are changing. An I2C line is never moved alone: that would split the
 * bus its other parts share, so it offers the bus-wide repair instead.
 */
function movablePinRepair(nodes: StudioNode[], finding: BoardPinFinding): GraphRepair | null {
  if (finding.boardDefault) return null
  const node = nodes.find((entry) => entry.id === finding.nodeId)
  const value = (node?.data.properties as Record<string, unknown> | undefined)?.[finding.propertyKey]
  if (typeof value !== 'number') return null
  const use = collectPinUses(nodes).find((entry) => entry.nodeId === finding.nodeId && entry.propertyKey === finding.propertyKey)
  if (node && (use?.bus ?? busAssignmentFor(node.data.nodeType, finding.propertyKey)).kind === 'i2c') {
    return profileI2cDefault(selectedBoardProfile(nodes)) ? { kind: 'move-i2c-pins' } : null
  }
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
      fix: 'Import a clip (again, for two that share a card file), add an SD Card part, and use an ESP32 normal sketch. Keep SD Video out of collected show patterns.',
      nodeIds: nodes.filter((node) => ['SDVideo', 'Group', 'PatternCollection'].includes(node.data.nodeType)).map((node) => node.id),
    })
  }
  const target = options.target ?? 'matrix'
  const terminalType = target === 'group' ? 'GroupOutput' : 'MatrixOutput'
  const terminalName = target === 'group' ? 'Group Output' : 'LED output'
  const terminals = nodes.filter((node) => node.data.nodeType === terminalType)
  const terminal = terminals[0]
  const buildCapabilities = target === 'matrix' ? resolveBuildMode(nodes, edges).capabilities : null
  // The same sinks `validateGraph` accepts in place of an LED output.
  const hasStandaloneOutput = buildCapabilities?.standaloneVuOutput === true
    || buildCapabilities?.standaloneDisplayOutput === true
    || buildCapabilities?.analogOutput === true
    || buildCapabilities?.streamOutput === true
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

  for (const [index, message] of findAudioSourceSwitchIssues(nodes, edges, options.selectedFqbn).errors.entries()) {
    diagnostics.push({
      id: `audio-switch-${index}`, severity: 'error', category: 'board',
      title: 'Audio source switch needs more I2S ports', message,
      fix: 'Remove an audio source from the bench, or choose a board with enough I2S ports.',
      nodeIds: nodes.filter((node) => node.data.nodeType === 'Audio').map((node) => node.id),
      action: 'choose-board',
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
  diagnostics.push(...dimmedPinValidationIssues(nodes, edges))
  diagnostics.push(...signalLoopIssues(nodes, edges, options.groups))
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
  diagnostics.push(...codeGlobalValidationIssues(nodes, edges, options.groups))
  // A remote inside a group serves its list page, whatever design it names.
  diagnostics.push(...webRemoteValidationIssues(nodes, options.selectedFqbn ?? '', target === 'group' ? {} : {
    edges, displayDocuments: options.displayDocuments, phonePageArt: options.phonePageArt, groups: options.groups,
  }))
  diagnostics.push(...wirelessUpdateValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...espNowInputValidationIssues(nodes, options.selectedFqbn ?? ''))
  diagnostics.push(...homeAssistantValidationIssues(nodes, edges, options.selectedFqbn ?? ''))
  diagnostics.push(...i2cBusValidationIssues(nodes))
  diagnostics.push(...spiBusValidationIssues(nodes, edges))
  diagnostics.push(...fixedI2sPinValidationIssues(nodes))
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
    if (!stereoVuCanLight(meter, edges)) continue
    diagnostics.push(...ledRailDiagnostics(meter, nodes, nodeLabel(meter)))
    if (!incoming.has(`${meter.id}:audio`)) {
      // With an Audio node already on the canvas the card can wire it itself;
      // with none, a board that plays its own music (an SD show or a Music
      // Player) can add the decoder's and wire that.
      const audio = nodes.find((node) => node.data.nodeType === 'Audio')
      const audioId = audio?.id
        ?? (audioCapabilitySources(nodes).some((source) => source.kind === 'decoder') ? null : undefined)
      diagnostics.push({
        id: `${meter.id}-audio`, severity: 'error', category: 'connection',
        title: 'Stereo VU Meter has no Audio input',
        message: 'The paired side strings stay black until an Audio node is connected.',
        fix: 'Connect Audio to the meter’s Audio socket, or disable the fixture.',
        nodeIds: [meter.id], nodeLabel: nodeLabel(meter),
        ...(audioId !== undefined ? {
          action: 'connect-audio' as const,
          repair: { kind: 'connect-audio' as const, audioId, targetId: meter.id },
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
          fix: repair?.kind === 'move-i2c-pins' ? I2C_BUS_REPAIR_FIX : repair
            ? 'Move it to a free pin the board supports, or pick one yourself in the part’s pin field.'
            : 'Choose a compatible pin from the board-aware pin picker.',
          nodeIds: [finding.nodeId],
          propertyKey: finding.propertyKey,
          ...(repair ? { action: repair.kind as 'move-pin' | 'move-i2c-pins', repair } : {}),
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
          ? repair?.kind === 'move-i2c-pins' ? I2C_BUS_REPAIR_FIX : repair
            ? 'Move it to a free pin the board brings out, or pick one yourself in the part’s pin field.'
            : 'Pick a pin the board brings out to a header, or change the board on the Board node.'
          : 'Check the board pinout before wiring, or move to a pin with no caveat.',
        nodeIds: [finding.nodeId],
        propertyKey: finding.propertyKey,
        ...(repair ? { action: repair.kind as 'move-pin' | 'move-i2c-pins', repair } : {}),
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
  const addressErrors = findNetworkAddressErrors(nodes)
  ;[...addressErrors, ...findNetworkConfigWarnings(nodes)].forEach((message) => {
    diagnostics.push({
      id: `network-config-${message.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      severity: addressErrors.includes(message) ? 'error' : 'warning',
      category: 'board',
      title: 'Network settings need attention',
      message,
      fix: 'Open the Board’s network settings and enter or correct the Wi-Fi details, name or address, or turn DHCP on.',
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

  if (options.selectedFqbn && !isEsp32S3Fqbn(options.selectedFqbn)) {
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
  if (options.selectedFqbn && !fqbnSupportsHub75(options.selectedFqbn)) {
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
    for (const node of nodes.filter(underNetworkGate)) {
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
  const omittedParts = findOmittedPartIssues(nodes, edges, options.groups)
  omittedParts.forEach((issue) => diagnostics.push({
    id: `omitted-part-${issue.nodeId}`,
    severity: 'error', category: 'connection',
    title: 'This build leaves a wired part out',
    message: issue.message,
    fix: issue.fix,
    nodeIds: [issue.nodeId],
    nodeLabel: issue.nodeLabel,
  }))
  const omittedMessages = new Set(omittedParts.map((issue) => `${issue.message} ${issue.fix}`))
  findOutputRuntimeIssues(nodes, edges, options.displayDocuments, options.groups).errors.filter((message) => !omittedMessages.has(message) && !liveDisplayIssues.errors.includes(message)).forEach((message, index) => diagnostics.push({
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
      title: `${collection.data.nodeType === 'PatternCollection' ? 'Pattern Collection' : 'Pattern Set Switch'} holds more than ${MAX_FIRMWARE_PATTERNS} patterns`,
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
    // Nor is a remote whose only wire cannot cross boards: that card says it.
    if (hasUncrossableWire(node) || diagnostics.some((issue) => issue.id === webRemoteNotServedId(node.id))) continue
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

export function validateGraph(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn = '', displayDocuments?: DisplayDocumentRegistry, groups: GroupRegistry = {}, phonePageArt?: GraphDiagnosticOptions['phonePageArt']): ValidationResult {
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
  errors.push(...findDeployBlockingErrors(nodes, edges, selectedFqbn, displayDocuments, groups, phonePageArt))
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
  warnings.push(...webRemoteValidationIssues(nodes, selectedFqbn, { edges, displayDocuments, groups })
    .filter((issue) => issue.severity === 'warning').map(validationIssueMessage))
  warnings.push(...homeAssistantValidationIssues(nodes, edges, selectedFqbn)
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
