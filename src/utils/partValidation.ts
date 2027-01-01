/*
 * Rules for one part or feature at a time: IR and web remotes, Ethernet, RTC,
 * buzzer, switches, PWM strips, audio chain, DFPlayer, UART and serial parts,
 * DMX fixtures, collected patterns, and the Bluetooth and radio players. Each
 * has an `...ValidationIssues` function returning diagnostics and, where a
 * caller wants plain strings, a `find...Errors` wrapper. Split from
 * validateGraph.ts, which still exports all of it.
 */
import { unbuiltCollectionIds } from '../state/patterns/patternSets'
import { expandGroups } from '../state/expandGroups'
import type { GroupRegistry } from '../state/evaluator/types'
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { tftTransportForProps } from '../state/nodeLibrary'
import { hasAudioOutputStage, i2sAudioStage, isClassicEsp32Fqbn, powerAmplifierFeed, powerAmplifierSource, powerAmplifierStage } from '../state/audio/audioOutput'
import { allocateUarts, UART_DEVICE_LABELS } from '../build/pins/uartAssignment'
import { getNetworkCredentials } from '../state/peripherals/networkCredentials'
import { formatIpv4 } from './ipv4'
import {
  displayWidgetGoTo, placedWidgets, type DisplayDocument, type DisplayDocumentRegistry, type DisplayWidget,
} from '../state/displays/displayDocument'
import { phonePageArtComplete } from '../state/peripherals/phonePage/phonePageAssets'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'
import { webRemotePageHtml } from '../state/peripherals/webRemotePage'
import { displayLayoutIssues, displayLiveTextWidgets } from '../state/displays/displayEditor'
import {
  heldPhoneLive, PHONE_LIVE_LIMITS, phoneLiveItems, phoneLiveSources, phoneWidgetName, shownPhoneLiveReadings,
  type PhoneLiveItem,
} from '../state/displays/phoneLive'
import { displayWidgetPortId } from '../state/displays/displayRegistry'
import { resolveBoundWidgets, sketchSourceProbe } from '../codegen/displays/displaySourceExpressions'
import { webRemoteLiveReplyChars } from '../codegen/peripherals/webRemoteCpp'
import { mountedCustomDisplays, namedDesign } from '../state/displays/mountedDisplays'
import { phoneDocumentControls } from '../state/displays/phoneDocument'
import { musicPlayerSource, resolveBuildMode, type BuildModeResolution } from '../state/upload/buildMode'
import { fqbnHasFiveVoltLogic, selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { pinCanDim } from '../build/boards/boardPwmPins'
import { resolvePartIdentity } from '../build/parts/partOptions'
import { mosfetChannelPinKey, partPinLabelForProperty } from '../build/parts/partCatalogue'
import {
  PROTECTED_SWITCH_I2C_PIN_KEYS,
  PROTECTED_SWITCH_INPUT_PIN_KEYS,
  PROTECTED_SWITCH_OUTPUTS,
  formatAmps,
  protectedSwitchLimit,
  protectedSwitchLimitBoundsA,
  protectedSwitchSpec,
  POWER_SWITCH_LEVEL_DEFAULT,
  powerSwitchChannelInStrip,
  powerSwitchChannels,
  powerSwitchPwmHz,
} from '../state/peripherals/powerSwitch'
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
import { moduleClocks, rtcModuleIn, rtcModuleOverVoltage } from '../state/peripherals/rtcModule'
import { bluetoothNameProblem } from '../state/player/bluetoothSink'
import {
  invalidRadioStations, normalizeRadioStations, radioAccessCodeProblem,
  RADIO_ACCESS_CODE_MAX, RADIO_ACCESS_CODE_MIN, RADIO_CARD_PLAYLIST,
} from '../state/player/radioStations'
import {
  WEB_REMOTE_NODE_TYPE, isWebRemoteControlType, normalizeWebRemoteControls, parseWebRemotePortId,
} from '../state/peripherals/webRemote'
import { espNowInputsIn } from '../state/peripherals/espNowInput'
import { homeAssistantNodesIn } from '../state/peripherals/homeAssistant'
import { fqbnHasWifi, fqbnServesWebRemote, webRemotePageLimit } from '../state/peripherals/networkCapability'
import { boardNetworkCredentialsKey, networkBoardIn } from '../state/peripherals/boardNetwork'
import { boardTakesWirelessUpdates, wirelessAddressProblem, wirelessPasswordProblem } from '../state/peripherals/wirelessUpdates'
import { dinMidiInputs, MIDI_INTERFACE_NODE_TYPE } from '../state/peripherals/midiSource'
import { DMX_TRANSCEIVER_NODE_TYPE, dmx512Inputs } from '../state/peripherals/dmxTransceiver'
import {
  DMX_FIXTURE_PART_PROPERTY, DMX_FIXTURE_TARGET_PROPERTY, dmxAddressIssues, dmxFixtureArtNetTarget, dmxFixturePartId, dmxFixturePartMissing,
  dmxFixtures, dmxFixtureTargetInvalid, dmxLineFixtures, dmxLineUsers, dmxNetworkUniverses,
} from '../state/peripherals/dmxFixture'
import {
  PWM_LOAD_SUPPLY_PROPERTY, PWM_STRIPS_PROPERTY, PWM_STRIP_NODE_TYPES, benchPwmStrips, benchStripDraws, pwmStripIssues, pwmStrips,
  pwmStripsSupplyCurrentIssue, pwmStripSupplyId, pwmStripSupplyVoltageIssue,
} from '../state/peripherals/pwmLedLoad'
import { powerSupplyName, powerSupplyRating, stripSupplyFor } from '../state/peripherals/powerSupply'
import { sharedSupplyInfo } from '../build/power/sharedSupply'
import { hasUncrossableWire } from '../build/boardLinks'
import { reachableFromOutputs } from '../codegen/emitOrder'
import { findOutputRuntimeIssues, GENERATOR_LABELS, templateControlsOf } from './displayGeneratorValidation'
import { type GraphDiagnostic, nodeLabel, validationIssueMessage } from './graphDiagnostics'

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

/**
 * The incomplete or selected performance path diagnostics should describe.
 * A wholly disconnected engine is ordinary unused canvas content, while a
 * different SD engine selected by the shared build plan owns the build and
 * must not inherit errors from a stray Performance Generator.
 */
export function relevantPerformanceGenerator(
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
export function relevantMusicPlayer(nodes: StudioNode[], edges: StudioEdge[]): StudioNode | null {
  const build = resolveBuildMode(nodes, edges)
  if (build.mode === 'player') {
    return build.engineKind === 'music-player' ? build.engine : null
  }
  return nodes.find((node) => node.data.nodeType === 'PatternMaster'
    && edges.some((edge) => edge.source === node.id || edge.target === node.id)) ?? null
}

export function irRemoteValidationIssues(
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
export function networkUsers(nodes: StudioNode[]): StudioNode[] {
  return nodes.filter(usesNetwork)
}

export interface WebRemoteValidationOptions {
  edges?: readonly StudioEdge[]
  displayDocuments?: DisplayDocumentRegistry
  phonePageArt?: Readonly<Record<string, PhonePageArt>>
  groups?: GroupRegistry
}

/**
 * Whether the generator keeps this node: it opens every group first and then
 * walks back from where the graph ends (`generateCpp`). A group it cannot open
 * stops the build with its own message, so nothing is said of what it holds.
 */
function isBuilt(node: StudioNode, nodes: readonly StudioNode[], edges: readonly StudioEdge[], groups: GroupRegistry): boolean {
  const flat = nodes.some((entry) => entry.data.nodeType === 'Group')
    ? expandGroups([...nodes], [...edges], groups)
    : { nodes: [...nodes], edges: [...edges], errors: [] }
  return flat.errors.length > 0 || reachableFromOutputs(flat.nodes, flat.edges).some(({ id }) => id === node.id)
}

/**
 * Whether an error a show or player build stops with is what keeps this remote
 * out: one about the remote itself or something its wires reach, or one that
 * names no node and may be about anything. The errors are sentences, so a node
 * is matched by its name.
 */
function keptOutByError(
  remote: StudioNode,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  displayDocuments: DisplayDocumentRegistry,
  groups: GroupRegistry,
): boolean {
  const { errors } = findOutputRuntimeIssues([...nodes], [...edges], displayDocuments, groups)
  if (errors.length === 0) return false
  const flat = expandGroups([...nodes], [...edges], groups)
  if (flat.errors.length > 0) return true
  const reached = new Set([remote.id])
  for (const id of reached) {
    for (const edge of flat.edges) if (edge.source === id) reached.add(edge.target)
  }
  const names = (error: string, entry: StudioNode) => (
    [nodeLabel(entry), String(entry.data.label || entry.id)].some((name) => (
      [':', '.', ','].some((mark) => error.includes(name + mark)))))
  return errors.some((error) => {
    const named = flat.nodes.filter((entry) => names(error, entry))
    return named.length === 0 || named.some(({ id }) => reached.has(id))
  })
}

const pageKilobytes = (bytes: number) => Math.ceil(bytes / 1024)

/**
 * The largest answer to a phone, in bytes, an ESP8266 is trusted to build. The
 * sketch asks for it in one piece at every poll. A small Web Remote sketch
 * links with about 30 KB of the chip's 80 KB taken
 * (docs/reports/compile/boards-and-links.md), so about 50 KB is left before
 * Wi-Fi, the server and the send buffers take theirs, and an ordinary pattern
 * may take 10 KB more. What stays is split up by use, so no more than a slice
 * of it is sure to be in one piece. Judgement, not a measurement: 16 texts
 * with a few sliders fit, and a page of Text Entries beside them does not.
 */
const ESP8266_REPLY_BYTES = 8 * 1024

type AboutPage = Pick<GraphDiagnostic, 'category' | 'nodeIds' | 'nodeLabel' | 'screenDesignId'>

const isBound = (item: PhoneLiveItem) => item.field !== null

/**
 * The live items a build cannot take. The app keeps a page inside its limits,
 * so passing one means an edited or imported file, and the list the node
 * carries is counted as well as the page: a sketch reads only what fits.
 */
function phoneLiveErrors(
  node: StudioNode,
  document: DisplayDocument,
  items: readonly PhoneLiveItem[],
  about: AboutPage,
): GraphDiagnostic[] {
  const label = nodeLabel(node)
  const { phoneLive } = node.data.properties as { phoneLive?: unknown }
  const carried: (Partial<PhoneLiveItem> | null | undefined)[] = Array.isArray(phoneLive) ? phoneLive : []
  const longer = <T,>(a: readonly T[], b: readonly T[]) => (b.length > a.length ? b : a)
  const nameOf = (widgetId: unknown) => phoneWidgetName(document, widgetId)
  const names = (over: readonly (Partial<PhoneLiveItem> | null | undefined)[]) => over.map((item) => nameOf(item?.widgetId)).join(', ')
  const issues: GraphDiagnostic[] = []
  const all = longer<Partial<PhoneLiveItem> | null | undefined>(items, carried)
  if (all.length > PHONE_LIVE_LIMITS.items) {
    issues.push({
      ...about, id: `${node.id}-web-remote-live-items`, severity: 'error',
      title: `${label}’s page has too many live items`,
      message: `It has ${all.length} live items and a board sends at most ${PHONE_LIVE_LIMITS.items}, so these would stay blank: ${names(all.slice(PHONE_LIVE_LIMITS.items))}.`,
      fix: 'Open the page design and remove some, or disconnect a Text or Marquee.',
    })
  }
  const isSpectrum = (item: Partial<PhoneLiveItem> | null | undefined) => item?.type === 'Spectrum'
  const spectrums = longer(items.filter(isSpectrum), carried.filter(isSpectrum))
  if (spectrums.length > PHONE_LIVE_LIMITS.spectrums) {
    issues.push({
      ...about, id: `${node.id}-web-remote-live-spectrums`, severity: 'error',
      title: `${label}’s page has more than one Spectrum`,
      message: `A page can show one Spectrum and it has ${spectrums.length}, so these would stay blank: ${names(spectrums.slice(PHONE_LIVE_LIMITS.spectrums))}.`,
      fix: 'Open the page design and keep only one.',
    })
  }
  return issues
}

/**
 * What the sketch makes of the live items: bound ones it has no reading for,
 * and an answer too big for the board. A wired item a show or player cannot
 * take is an error its own routing gives (`findOutputRuntimeIssues`).
 */
function phoneLiveWarnings(
  node: StudioNode,
  document: DisplayDocument,
  items: readonly PhoneLiveItem[],
  wired: ReadonlySet<string>,
  placed: ReadonlySet<string>,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  build: BuildModeResolution<StudioNode>,
  template: ReturnType<typeof templateControlsOf>,
  selectedFqbn: string,
  about: AboutPage,
): GraphDiagnostic[] {
  const label = nodeLabel(node)
  const issues: GraphDiagnostic[] = []
  const readings = template
    ? template.phoneLive?.readings ?? []
    : shownPhoneLiveReadings(items, [
      ...resolveBoundWidgets(phoneLiveSources(document), sketchSourceProbe(node, nodes, edges)).bindings,
      ...items.filter((item) => !isBound(item) && wired.has(displayWidgetPortId(item.widgetId, 'value')))
        .map(({ widgetId }) => ({ widgetId, role: 'value' })),
    ])
  const fed = new Set(readings.map(({ widgetId }) => widgetId))
  const unanswered = items.filter((item) => isBound(item) && placed.has(item.widgetId) && !fed.has(item.widgetId))
  if (unanswered.length > 0) {
    const builder = GENERATOR_LABELS[build.mode]
    const labels = new Map(document.widgets.map((widget) => [widget.id, widget.label || widget.type]))
    issues.push({
      ...about, id: `${node.id}-web-remote-live-unanswered`, severity: 'warning',
      title: `${label}’s page has live items with no reading`,
      message: `${builder[0].toUpperCase()}${builder.slice(1)} cannot supply what these read: ${unanswered.map(({ widgetId, field }) => `${labels.get(widgetId)} ("${field}")`).join(', ')}.`,
      fix: 'Wire a source this sketch runs, and that carries it, into the Display input, set the widget to take its value from the graph, or remove it from the page.',
    })
  }
  const answer = webRemoteLiveReplyChars(phoneDocumentControls(document), items, fed)
  if (items.length > 0 && /^esp8266:/.test(selectedFqbn) && answer > ESP8266_REPLY_BYTES) {
    issues.push({
      ...about, id: `${node.id}-web-remote-live-memory`, severity: 'warning', category: 'memory',
      title: `${label}’s page may need more memory than this board has free`,
      message: `With every text at its longest, one answer to the phone takes ${pageKilobytes(answer)} KB, and an ESP8266 often has less than that free in one piece. The page would then say the board is not answering.`,
      fix: 'Remove some Text Entry controls, or some live Text, Marquee or Pattern Browser items. An ESP32 has room for all of them.',
    })
  }
  return issues
}

/** What is wrong with the page a remote's design makes. */
function phonePageIssues(
  node: StudioNode,
  document: DisplayDocument,
  nodes: readonly StudioNode[],
  edges: readonly StudioEdge[],
  build: BuildModeResolution<StudioNode>,
  selectedFqbn: string,
  art: PhonePageArt | undefined,
  groups: GroupRegistry,
  displayDocuments: DisplayDocumentRegistry,
): GraphDiagnostic[] {
  const label = nodeLabel(node)
  const about = { category: 'connection' as const, nodeIds: [node.id], nodeLabel: label, screenDesignId: document.displayId }
  const placed = new Set(placedWidgets(document).map((widget) => widget.id))
  const wiredInputs = new Set(edges.filter((edge) => edge.target === node.id).map((edge) => edge.targetHandle ?? ''))
  const issues: GraphDiagnostic[] = []
  const limit = webRemotePageLimit(selectedFqbn)
  if (Number.isFinite(limit) && phonePageArtComplete(document, art)) {
    const { title, controls, phoneLive } = node.data.properties as Record<string, unknown>
    const html = webRemotePageHtml(title, normalizeWebRemoteControls(controls), { document, art: art ?? {}, live: heldPhoneLive(phoneLive) })
    const bytes = new TextEncoder().encode(html).length
    if (bytes > limit) {
      issues.push({
        ...about, id: `${node.id}-web-remote-page-size`, severity: 'error', category: 'board',
        title: `${label}’s page is too big for the board`,
        message: `The page is ${pageKilobytes(bytes)} KB with its images, and this board serves at most ${pageKilobytes(limit)} KB.`,
        fix: 'Open the page design and use fewer or simpler images, or place fewer widgets.',
      })
    }
  }
  const items = phoneLiveItems(document, wiredInputs)
  issues.push(...phoneLiveErrors(node, document, items, about))
  if (placed.size === 0) {
    return [...issues, {
      ...about, id: `${node.id}-web-remote-nothing-placed`, severity: 'warning',
      title: `${label}’s page is empty`,
      message: 'The page design has nothing placed on it, so the phone page opens blank.',
      fix: 'Open the page design and place its controls, or remove the design to serve the list page.',
    }]
  }
  // A wire no board link carries is missing from this board's graph, and the card naming it says enough.
  const wired = edges.some((edge) => edge.source === node.id || edge.target === node.id)
  if (!wired && hasUncrossableWire(node)) return issues
  // A normal sketch is built back from what the graph drives; a show or player
  // has only what its own controls read. An error that names the remote or what
  // it feeds has said why the page is out; any other leaves that to this card.
  const template = templateControlsOf([...nodes], [...edges], displayDocuments, groups, build)
  const built = template
    ? template.graph.instructions.some(({ nodeId }) => nodeId === node.id)
      || keptOutByError(node, nodes, edges, displayDocuments, groups)
    : isBuilt(node, nodes, edges, groups)
  if (!wired || !built) {
    return [...issues, {
      ...about, id: webRemoteNotServedId(node.id), severity: 'warning',
      title: `${label}’s page is not served`,
      message: 'A Web Remote with no working wire is left out of the sketch, so a phone finds no page.',
      fix: 'Connect one of its controls to what it should change, or feed one of its live items.',
    }]
  }
  const driven = new Set(edges.filter((edge) => edge.source === node.id).map((edge) => parseWebRemotePortId(edge.sourceHandle)))
  const controls = document.widgets.filter((widget) => isWebRemoteControlType(widget.type))
  const names = (widgets: readonly DisplayWidget[]) => widgets.map((widget) => widget.label || widget.id).join(', ')
  const unplaced = controls.filter((widget) => driven.has(widget.id) && !placed.has(widget.id))
  if (unplaced.length > 0) {
    issues.push({
      ...about, id: `${node.id}-web-remote-unplaced`, severity: 'warning',
      title: `${label} has wired controls that are not on its page`,
      message: `Nobody can reach these from the phone: ${names(unplaced)}.`,
      fix: 'Open the page design and place them, or disconnect their wires.',
    })
  }
  const unused = controls.filter((widget) => placed.has(widget.id) && !driven.has(widget.id) && !displayWidgetGoTo(document, widget))
  if (unused.length > 0) {
    issues.push({
      ...about, id: `${node.id}-web-remote-unused`, severity: 'warning',
      title: `${label}’s page has controls that do nothing`,
      message: `These are on the page and drive nothing: ${names(unused)}.`,
      fix: 'Connect them, or remove them from the page design.',
    })
  }
  return [...issues, ...phoneLiveWarnings(node, document, items, wiredInputs, placed, nodes, edges, build, template, selectedFqbn, about)]
}

/** The card of a designed page no sketch serves, which says more than that its node is disconnected. */
export const webRemoteNotServedId = (nodeId: string) => `${nodeId}-web-remote-not-served`

/**
 * The Web Remote, judged once for the deploy gate and Graph Health.
 *
 * It serves its page over the board's own Wi-Fi (or a wired link where one
 * exists), so a board with no radio is named rather than left to fail at
 * compile time, and two remotes are refused because the sketch has one web
 * server on port 80. An empty remote builds correctly and is only a warning.
 *
 * A remote with a page design is judged on that page instead: its size against
 * what the board serves, controls wired or placed without the other, and the
 * live items this build can feed. The size waits until every image the page
 * draws is in `phonePageArt`.
 */
export function webRemoteValidationIssues(
  nodes: StudioNode[],
  selectedFqbn: string,
  { edges = [], displayDocuments = {}, phonePageArt = {}, groups = {} }: WebRemoteValidationOptions = {},
): GraphDiagnostic[] {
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
    const document = namedDesign(node, displayDocuments)
    if (document) {
      issues.push(...phonePageIssues(node, document, nodes, edges, resolveBuildMode(nodes, [...edges]), selectedFqbn, phonePageArt[document.displayId], groups, displayDocuments))
      continue
    }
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

/**
 * A Board's Wireless updates switch, judged once for the deploy gate and Graph
 * Health. An unusable password stops the build: the sketch would carry no
 * listener, and the board would then need USB for the next upload.
 */
export function wirelessUpdateValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
  const board = networkBoardIn(nodes)
  if (!board || !boardTakesWirelessUpdates(board)) return []
  const label = nodeLabel(board)
  const about = { severity: 'error' as const, category: 'board' as const, nodeIds: [board.id], nodeLabel: label }
  const issues: GraphDiagnostic[] = []
  if (selectedFqbn && !/^esp(32|8266):/.test(selectedFqbn)
    || selectedFqbn && !fqbnServesWebRemote(selectedFqbn) && !wiredNetworkIn(nodes)) {
    issues.push({
      ...about, id: `${board.id}-wireless-board`,
      title: 'This board cannot take wireless updates',
      message: `Wireless updates is on, and ${selectedPhysicalBoardProfile(nodes)?.label ?? selectedFqbn} has no way to take them.`,
      fix: 'Turn Wireless updates off in the Board’s Network settings, or choose an ESP32 or ESP8266 board with Wi-Fi.',
      action: 'open-board-settings',
    })
    return issues
  }
  const { otaPassword, otaAddress } = getNetworkCredentials(boardNetworkCredentialsKey(board))
  const passwordProblem = wirelessPasswordProblem(otaPassword)
  if (passwordProblem) {
    issues.push({
      ...about, id: `${board.id}-wireless-password`,
      title: 'Wireless updates needs a password',
      message: `${label}'s update password ${passwordProblem}. It is kept on this computer, so a project from another one needs its own.`,
      fix: 'Generate or type an update password in the Board’s Network settings.',
      action: 'open-board-settings',
    })
  }
  const addressProblem = wirelessAddressProblem(otaAddress)
  if (addressProblem) {
    issues.push({
      ...about, id: `${board.id}-wireless-address`,
      title: 'The wireless update address cannot be used',
      message: `${label}'s update address ${addressProblem}.`,
      fix: 'Type the board’s IP address in its Network settings, or leave it empty to use the board’s name.',
      action: 'open-board-settings',
    })
  }
  return issues
}

export function findWirelessUpdateErrors(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return wirelessUpdateValidationIssues(nodes, selectedFqbn).map(validationIssueMessage)
}

export function findWebRemoteErrors(nodes: StudioNode[], selectedFqbn = '', options?: WebRemoteValidationOptions): string[] {
  return webRemoteValidationIssues(nodes, selectedFqbn, options)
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
export function ethernetValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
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
      message: 'The Ethernet module carries the board\'s network: Art-Net and sACN, DDP, the Web Remote, Home Assistant, NTP clock sync, Frame Stream and internet radio. With none of them in the graph, the sketch does not start it.',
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

export function findEthernetWarnings(nodes: StudioNode[], selectedFqbn = ''): string[] {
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
export function rtcModuleValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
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
export function rtcRailValidationIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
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
export function roundGlassValidationIssues(nodes: StudioNode[], edges: StudioEdge[], documents?: DisplayDocumentRegistry): GraphDiagnostic[] {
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

export function presenceSensorValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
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
export function buzzerValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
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
    // A shared supply carries other boards' strips too (build/power/sharedSupply.ts).
    const shared = sharedSupplyInfo(supply)
    const finding = pwmStripsSupplyCurrentIssue(benchSupply(supply), draw.drawMa + (shared?.otherStripMa ?? 0), draw.strips + (shared?.otherStrips ?? 0))
    if (!finding) continue
    const local = [...new Set(benchPwmStrips(nodes).filter((entry) => entry.supply?.id === supplyId).map((entry) => entry.node.id))]
    // Sorted when shared, so each board says the same card and it shows once.
    const carriers = shared?.otherStripCarriers.length ? [...new Set([...local, ...shared.otherStripCarriers])].sort() : local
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

export function findBuzzerWarnings(nodes: StudioNode[], selectedFqbn = ''): string[] {
  return buzzerValidationIssues(nodes, selectedFqbn)
    .filter((issue) => issue.severity === 'warning')
    .map(validationIssueMessage)
}

export function stepValueValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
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
export function powerAmplifierFeedIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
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

export function audioChainValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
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
export function dfPlayerValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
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
export function uartValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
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
export function serialPartValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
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
export function dmxFixtureValidationIssues(nodes: StudioNode[], selectedFqbn: string): GraphDiagnostic[] {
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
  {
    id: 'esp-now-input',
    has: (flat) => espNowInputsIn(flat.nodes).length > 0,
    title: 'ESP-NOW Input cannot listen from inside a collected pattern',
    message: (subject, one) => `${subject} ${one ? 'holds' : 'hold'} an ESP-NOW Input. `
      + 'A show or Music Player draws each collected pattern on its own and never starts its radio, so it would receive nothing on the board.',
    fix: 'Put the ESP-NOW Input on the main canvas, wired to the show or the LED output, or take the pattern out of the collection.',
  },
  {
    id: 'home-assistant',
    has: (flat) => homeAssistantNodesIn(flat.nodes).length > 0,
    title: 'Home Assistant cannot be reached from inside a collected pattern',
    message: (subject, one) => `${subject} ${one ? 'holds' : 'hold'} a Home Assistant node. `
      + 'A show or Music Player draws each collected pattern on its own and never starts its MQTT client, so the pattern would only ever read the node\'s start values on the board.',
    fix: 'Put the Home Assistant node on the main canvas, wired to the show or the LED output, or take the pattern out of the collection.',
  },
]

/** Only a wired collection counts, as only that one is compiled. */
export function collectedPatternValidationIssues(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const unbuilt = unbuiltCollectionIds(nodes, edges)
  for (const collection of nodes) {
    if (collection.data.nodeType !== 'PatternCollection' || unbuilt.has(collection.id) || !edges.some((edge) => edge.source === collection.id)) continue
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
export function bluetoothPlayerValidationIssues(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string): GraphDiagnostic[] {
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
export function radioPlayerValidationIssues(nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string): GraphDiagnostic[] {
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

/**
 * A dimmed Power Switch channel on a pin with no PWM: it compiles, and the load
 * only switches fully on or off.
 */
export function dimmedPinValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  const board = selectedPhysicalBoardProfile(nodes)
  return nodes.flatMap((node): GraphDiagnostic[] => {
    if (node.data.nodeType !== 'PowerSwitchOutput') return []
    const props = node.data.properties as Record<string, unknown>
    if (powerSwitchPwmHz(props.partId) === null) return []
    return powerSwitchChannels(props.partId).flatMap((channel): GraphDiagnostic[] => {
      const pin = props[channel.pinKey]
      if (typeof pin !== 'number' || pinCanDim(board, pin)) return []
      const level = Number(props[channel.level] ?? POWER_SWITCH_LEVEL_DEFAULT)
      const dimmed = powerSwitchChannelInStrip(props, channel)
        || edges.some((edge) => edge.target === node.id && edge.targetHandle === channel.level)
        || (level > 0 && level < 1)
      if (!dimmed) return []
      return [{
        id: `${node.id}-dim-${channel.pinKey}`, severity: 'warning', category: 'pins',
        title: `${nodeLabel(node)} cannot dim on GPIO ${pin}`,
        message: `The ${board!.label} has no PWM on GPIO ${pin}, so ${channel.input} only switches fully on or off.`,
        fix: `Move ${channel.input} to a PWM pin in the part’s pin field.`,
        nodeIds: [node.id], nodeLabel: nodeLabel(node), propertyKey: channel.pinKey,
      }]
    })
  })
}
