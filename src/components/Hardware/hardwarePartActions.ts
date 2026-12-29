// What the Hardware workspace does when a part is added to or removed from
// the bench: the graph node it creates, the pins it claims, the wires it
// connects and the status line it reports.
import { NODE_LIBRARY } from '../../state/nodeLibrary'
import { resolveDefaultProperties } from '../../state/nodeDefaults'
import { assignHardwarePartPins, suggestedPinsOrFree } from '../../build/pins/i2cPinAssignment'
import { RELOCATABLE_PIN_REQUESTS, withAssignedPins } from '../../build/pins/pinRetarget'
import { micModuleFor } from '../../state/peripherals/micModules'
import { isEsp32S3Fqbn } from '../../state/audio/audioOutput'
import { micSupportedForBoard, micUnsupportedMessage } from '../../build/pins/micPinDefaults'
import {
  boardPartitionOf, ensureRootAudioNode, ensureRootClockNode, ensureRootReaderNode, rootGraphEdges, rootGraphNodes, useGraphStore,
  type StudioNode,
} from '../../state/graphStore'
import { selectedPhysicalBoardProfile, type PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { boardNodesIn } from '../../build/boardPartition'
import { RTC_MODULE_NODE_TYPE } from '../../state/peripherals/rtcModule'
import { DMX_TRANSCEIVER_NODE_TYPE } from '../../state/peripherals/dmxTransceiver'
import { MIDI_INTERFACE_NODE_TYPE } from '../../state/peripherals/midiSource'
import { useUploadStore } from '../../state/upload/uploadStore'
import { cardPinsOnBus, spiBusInUse } from '../../build/pins/sharedSpiBus'
import { INTEGRATED_BOARD_PROFILE_KEY, integratedSdSlotForBoard } from '../../build/boards/integratedBoardHardware'
import { sdSpiPinsForBoard } from '../../build/pins/sdPinDefaults'
import { displayHasTouch } from '../../build/parts/partCatalogue'
import { partOptionProperty } from '../../build/parts/partOptions'
import { i2cAddressForNewPart } from '../../build/parts/partI2cAddress'
import { touchPadPartThresholds } from '../../state/peripherals/touchPad'
import { isHardwareManagedSignalNodeType } from '../../build/hardware'
import { outputForm, LED_OUTPUT_FORM_LABELS } from '../../state/output/ledOutputForm'
import { automaticStereoVuLedCount, VU_LED_COUNT_CUSTOM_KEY } from '../../state/audio/stereoVuSizing'
import { audioCapabilitySources } from '../../state/audio/audioCapabilities'
import { partDerivedInputs, partDerivedOutputs } from '../../build/parts/partPorts'
import { defaultSourceVoltageFor } from '../../state/peripherals/powerConverter'
import { POWER_SUPPLY_NODE_TYPE, powerSupplyPartFacts } from '../../state/peripherals/powerSupply'
import { buttonBankOutputs, firstButtonBankRow } from '../../state/player/buttonBank'
import {
  type FixturePartEntry, type InputPartEntry, fixturePinRequests, inputPartEntries, type LedOutputEntry, LED_OUTPUT_NODE_TYPE,
  MIC_NODE_TYPE,
} from './hardwarePartCatalog'
import { resolveLedProduct, stampLedProduct } from '../../state/output/ledProduct'
import { hasDebugProfile } from '../../state/debug/debugProfiles'
import { DEBUG_NODE_TYPE, DEBUG_SOURCE_HANDLE, DEBUG_TARGET_HANDLE } from '../../state/debug/debugNode'
import type { Connection } from '@xyflow/react'
import type { NodeDefinition, StatusLevel } from '../../types'
import type { PlacementBox } from './floatingPlacement'
import type { BenchParts } from './useBenchParts'

/** A part placed from the shelf answers on the address it ships strapped to, not the node default's. */
function newPartAddress(nodeType: string, partId: unknown): Record<string, string | number> {
  const i2cAddress = i2cAddressForNewPart(nodeType, partId)
  // A touch part also starts on its own chip's thresholds, not the node default's.
  const thresholds = nodeType === 'TouchPadInput' ? touchPadPartThresholds(partId) : {}
  return { ...(i2cAddress === undefined ? {} : { i2cAddress }), ...thresholds }
}

/** Input parts reached only through a library node: Audio's, the Clock's, DMX's and MIDI's providers. */
const PROVIDER_PART_TYPES: ReadonlySet<string> = new Set([
  MIC_NODE_TYPE, 'LineInput', RTC_MODULE_NODE_TYPE, DMX_TRANSCEIVER_NODE_TYPE, MIDI_INTERFACE_NODE_TYPE,
])

/**
 * A Stereo VU Meter added before the microphone has no Audio node to wire to,
 * so the microphone's arrival completes the connection the meter's own arrival
 * makes when Audio is already there. Only a meter whose audio input is empty is
 * wired, and only when the root graph has exactly one Audio node. Returns how
 * many meters were wired.
 */
export function connectUnwiredStereoVuMeters(): number {
  const state = useGraphStore.getState()
  const nodes = rootGraphNodes(state)
  const audioNodes = nodes.filter((node) => node.data.nodeType === 'Audio')
  if (audioNodes.length !== 1) return 0
  const edges = rootGraphEdges(state)
  const meters = nodes.filter((node) => node.data.nodeType === 'StereoVuMeter'
    && !edges.some((edge) => edge.target === node.id && edge.targetHandle === 'audio'))
  for (const meter of meters) {
    state.connectRoot({ source: audioNodes[0].id, sourceHandle: 'audio', target: meter.id, targetHandle: 'audio' })
  }
  return meters.length
}

export interface InputPartActionInputs {
  addNode: (node: StudioNode, centreOnDrop?: boolean) => void
  nodes: StudioNode[]
  viewCenter: { x: number; y: number }
  setStatus: (text: string, level?: StatusLevel) => void
  selectedFqbn: string
  inputParts: BenchParts['inputParts']
  boardProfile: PhysicalBoardProfile
  hasPartOfType: (nodeType: string) => boolean
}

export function inputPartActions({
  addNode, nodes, viewCenter, setStatus, selectedFqbn, inputParts, boardProfile, hasPartOfType,
}: InputPartActionInputs) {
  /**
   * A microphone starts on the pins its board suggests, already in the node's
   * defaults, and asks for others only when a part on the bench holds one.
   */
  const assignInputPins = (entry: InputPartEntry) => {
    if (entry.nodeType !== MIC_NODE_TYPE) {
      return assignHardwarePartPins(boardProfile, selectedFqbn, nodes, entry.pinRequests, entry.nodeType, entry.properties ?? {})
    }
    const defaults = resolveDefaultProperties(
      MIC_NODE_TYPE, NODE_LIBRARY.find((candidate) => candidate.type === MIC_NODE_TYPE)?.defaultProperties, boardProfile,
    )
    const requests = RELOCATABLE_PIN_REQUESTS[MIC_NODE_TYPE]
    const suggested = Object.fromEntries(requests.map(({ key }) => [key, Number(defaults[key])]))
    const assigned = suggestedPinsOrFree(boardProfile, selectedFqbn, nodes, suggested, requests)
    return assigned.ok && assigned.pins === suggested ? { ok: true as const, pins: {} } : assigned
  }

  /*
   * Why an entry cannot be used right now, or null when it can. Drives both the
   * disabled state and the line under it, so the menu explains itself rather
   * than just going grey.
   */
  const inputPartBlocker = (entry: InputPartEntry): string | null => {
    if (entry.singleton && hasPartOfType(entry.nodeType)) return `One ${entry.label.toLowerCase()} per board`
    if (entry.requiresEsp32S3 && !isEsp32S3Fqbn(selectedFqbn)) {
      return 'PCM1802 line-in capture currently requires an ESP32-S3 board'
    }
    // A microphone the app captures itself is written for one chip; say so on
    // the shelf rather than add it and refuse it in Graph Health a moment later.
    if (entry.nodeType === MIC_NODE_TYPE && selectedFqbn
      && micModuleFor(entry.properties?.partId)?.capture
      && !micSupportedForBoard(selectedFqbn, entry.properties?.partId)) {
      return micUnsupportedMessage(entry.properties?.partId)
    }
    const assigned = assignInputPins(entry)
    return assigned.ok ? null : assigned.reason
  }

  /*
   * One creator for every signal input part. The node is the same object the graph
   * would have shown either way; what the hardware view adds is that it arrives
   * already carrying pins this board actually exposes.
   */
  const addInputPart = (entry: InputPartEntry) => {
    const definition = NODE_LIBRARY.find((candidate) => candidate.type === entry.nodeType)
    if (!definition || inputPartBlocker(entry)) return
    const assigned = assignInputPins(entry)
    if (!assigned.ok) return
    const assignedPins = assigned.pins
    // A Button Bank's pins live in its rows, so its first row takes a pin of
    // its own rather than a top-level property.
    const board = boardProfile?.id ?? selectedFqbn
    const bankPin = entry.nodeType === 'ButtonBank'
      ? assignHardwarePartPins(boardProfile, selectedFqbn, nodes, [{ key: 'pin' }], entry.nodeType, {})
      : null
    const bankRow = bankPin
      ? { buttons: firstButtonBankRow(bankPin.ok ? bankPin.pins.pin : undefined, board) }
      : {}

    const nodeId = `${entry.nodeType}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    // A provider reached only through its library node (Audio, Clock) is
    // never drawn on the signal canvas.
    const offCanvas = PROVIDER_PART_TYPES.has(entry.nodeType)
    addNode({
      id: nodeId,
      type: 'studioNode',
      position: {
        x: viewCenter.x - 180,
        y: viewCenter.y - 120 + (inputParts.length * 60),
      },
      hidden: offCanvas,
      selectable: !offCanvas,
      draggable: !offCanvas,
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        // Stamped with what the app chose, so a later board change can tell
        // an untouched pin from one the user has since wired by hand.
        properties: withAssignedPins(
          {
            ...resolveDefaultProperties(definition.type, definition.defaultProperties, boardProfile),
            ...(entry.properties ?? {}),
            ...newPartAddress(entry.nodeType, entry.properties?.partId),
            ...bankRow,
          },
          assignedPins,
          board,
        ),
        inputs: definition.inputs,
        outputs: entry.nodeType === 'ButtonBank' && 'buttons' in bankRow
          ? buttonBankOutputs(bankRow.buttons)
          : partDerivedOutputs(definition.type, entry.properties?.partId) ?? definition.outputs,
      },
    } as never)
    // A microphone or line-in is hidden on the canvas and reaches the graph
    // only through an Audio node, so the first one brings that node with it.
    const audioAdded = [MIC_NODE_TYPE, 'LineInput'].includes(entry.nodeType)
      && ensureRootAudioNode(entry.nodeType === MIC_NODE_TYPE ? 'microphone' : 'line-in') !== null
    const vuWired = [MIC_NODE_TYPE, 'LineInput'].includes(entry.nodeType) ? connectUnwiredStereoVuMeters() : 0
    // A DS3231 is read by a Clock, so the first one brings a Clock set to it;
    // a DMX transceiver and a MIDI interface bring their nodes the same way.
    const clockAdded = entry.nodeType === RTC_MODULE_NODE_TYPE && ensureRootClockNode('DS3231') !== null
    const dmxAdded = entry.nodeType === DMX_TRANSCEIVER_NODE_TYPE
      && ensureRootReaderNode('DMXInput', { inputMode: 'DMX512' }) !== null
    const midiAdded = entry.nodeType === MIDI_INTERFACE_NODE_TYPE
      && ensureRootReaderNode('MidiInput', { midiSource: 'DIN (UART)' }) !== null
    const companion = audioAdded ? `an Audio node${vuWired ? ' wired to the VU meter' : ''}` : clockAdded ? 'a Clock node'
      : dmxAdded ? 'a DMX node set to DMX512' : midiAdded ? 'a MIDI node set to DIN' : null
    const pins = [...Object.values(assignedPins), ...(bankPin?.ok ? [bankPin.pins.pin] : [])]
    setStatus(
      pins.length
        ? `Added ${entry.label} on pin${pins.length > 1 ? 's' : ''} ${pins.join(', ')}${companion ? ` and ${companion}` : ''}`
        : companion
          ? `Added ${entry.label} and ${companion} for it`
          : offCanvas
            ? `Added ${entry.label}`
            : `Added ${entry.label} and its graph node`,
      'success',
    )
  }

  return { inputPartBlocker, addInputPart }
}

export type AddProviderPartResult = { ok: true; label: string; pins: number[] } | { ok: false; reason: string }
export type AddRtcModuleResult = AddProviderPartResult

/** The bench parts a library node reads, added by a repair or a node's own button. */
export type ProviderPartNodeType = typeof RTC_MODULE_NODE_TYPE | typeof DMX_TRANSCEIVER_NODE_TYPE | typeof MIDI_INTERFACE_NODE_TYPE

/** What a status line calls each, short. */
export const PROVIDER_PART_NAMES: Readonly<Record<ProviderPartNodeType, string>> = {
  [RTC_MODULE_NODE_TYPE]: 'DS3231',
  [DMX_TRANSCEIVER_NODE_TYPE]: 'DMX transceiver',
  [MIDI_INTERFACE_NODE_TYPE]: 'MIDI interface',
}

/**
 * Put a DS3231, DMX transceiver or MIDI interface on a board's bench for the
 * library nodes set to read one: the repair on Graph Health's "has no ..."
 * card and the reading node's own button. It takes its pins exactly as the
 * shelf entry does, and lands on the board named (the primary when none is),
 * whichever board the bench shows.
 */
export function addProviderPartToBoard(nodeType: ProviderPartNodeType, boardId?: string): AddProviderPartResult {
  const state = useGraphStore.getState()
  const root = rootGraphNodes(state)
  const boards = boardNodesIn(root)
  const board = boards.find((entry) => entry.id === boardId) ?? boards[0]
  const partition = board ? boardPartitionOf(state, board.id).nodes : root
  const name = PROVIDER_PART_NAMES[nodeType]
  if (partition.some((node) => node.data.nodeType === nodeType)) return { ok: false, reason: `The board already has a ${name}` }
  const entry = inputPartEntries().find((candidate) => candidate.nodeType === nodeType)
  const definition = NODE_LIBRARY.find((candidate) => candidate.type === nodeType)
  if (!entry || !definition) return { ok: false, reason: `The ${name} is not in the parts catalogue` }
  const profile = selectedPhysicalBoardProfile(partition)
  const fqbn = profile?.compatibleFqbns[0] ?? useUploadStore.getState().selectedFqbn
  const assigned = assignHardwarePartPins(profile, fqbn, partition, entry.pinRequests, entry.nodeType, entry.properties ?? {})
  if (!assigned.ok) return { ok: false, reason: assigned.reason }
  state.addNode({
    id: `${nodeType}-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    hidden: true,
    selectable: false,
    draggable: false,
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties: {
        ...withAssignedPins(
          { ...resolveDefaultProperties(definition.type, definition.defaultProperties, profile), ...(entry.properties ?? {}) },
          assigned.pins,
          profile?.id ?? fqbn,
        ),
        // Named outright with several boards, so the bench showing another
        // board cannot claim it.
        ...(board && boards.length > 1 ? { boardId: board.id } : {}),
      },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as StudioNode)
  return { ok: true, label: entry.label, pins: Object.values(assigned.pins) }
}

/**
 * Put a Power Supply on a board's bench, for the user to rate off its label:
 * the fix on Checks' "Tell the app which supply you have". Config only, so it
 * takes no pins and stays off the canvas, as the shelf adds it.
 */
export function addPowerSupplyToBoard(boardId?: string): { ok: true; nodeId: string } | { ok: false; reason: string } {
  const state = useGraphStore.getState()
  const boards = boardNodesIn(rootGraphNodes(state))
  const board = boards.find((entry) => entry.id === boardId) ?? boards[0]
  const definition = NODE_LIBRARY.find((candidate) => candidate.type === 'PowerSupply')
  if (!definition) return { ok: false, reason: 'The Power Supply is not in the node library' }
  const nodeId = `PowerSupply-${Date.now()}-${Math.round(Math.random() * 1e6)}`
  state.addNode({
    id: nodeId,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    hidden: true,
    selectable: false,
    draggable: false,
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties: {
        ...resolveDefaultProperties(definition.type, definition.defaultProperties),
        ...(board && boards.length > 1 ? { boardId: board.id } : {}),
      },
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  } as StudioNode)
  return { ok: true, nodeId }
}

/** A DS3231 for the Clocks set to read one; see `addProviderPartToBoard`. */
export function addRtcModuleToBoard(boardId?: string): AddRtcModuleResult {
  return addProviderPartToBoard(RTC_MODULE_NODE_TYPE, boardId)
}

export interface BenchPartActionInputs {
  addNode: (node: StudioNode, centreOnDrop?: boolean) => void
  connectRoot: (connection: Connection) => void
  removeNodeCompletely: (id: string) => void
  nodes: StudioNode[]
  viewCenter: { x: number; y: number }
  setStatus: (text: string, level?: StatusLevel) => void
  inspectorNodeId: string | null
  setInspectorNodeId: (nodeId: string | null) => void
  setItemMenu: (menu: { anchor: PlacementBox; kind: string; mode: 'actions' | 'settings' } | null) => void
  selectedFqbn: string
  inputParts: BenchParts['inputParts']
  ledOutputs: BenchParts['ledOutputs']
  boardProfile: PhysicalBoardProfile
  nextLedPin: number | null
  fixtureParts: BenchParts['fixtureParts']
  hasPartOfType: (nodeType: string) => boolean
  ledOutputDefinition: NodeDefinition | undefined
}

export function benchPartActions({
  addNode, connectRoot, removeNodeCompletely, nodes, viewCenter, setStatus, inspectorNodeId,
  setInspectorNodeId, setItemMenu, selectedFqbn, inputParts, ledOutputs, boardProfile, nextLedPin,
  fixtureParts, hasPartOfType, ledOutputDefinition,
}: BenchPartActionInputs) {
  /*
   * A fixture is created hidden: it is a real part with real settings, but it
   * carries no signal, so nothing should draw it on the signal canvas. Its
   * I2S pins come from the board profile when that board names them, the same
   * precedence the microphone already follows.
   */
  /*
   * `moduleId` is the exact module the menu entry named, e.g. the PAM8403
   * rather than "an amplifier". It is stamped onto the node at creation, which
   * is now the only moment a module is chosen — the identity panel reports what
   * the part is and no longer offers to change it.
   */
  const addFixturePart = (entry: FixturePartEntry, moduleId?: string, extraProperties?: Record<string, unknown>) => {
    const definition = NODE_LIBRARY.find((candidate) => candidate.type === entry.nodeType)
    if (!definition || (entry.singleton && hasPartOfType(entry.nodeType))) return
    const moduleProperty = partOptionProperty(entry.nodeType)
    const amp = boardProfile?.peripheralPins?.max98357
    // A card joins the SPI bus a colour panel already uses, unless the board
    // has a card slot of its own.
    const usualSdPins = entry.nodeType === 'SDCard' ? sdSpiPinsForBoard(boardProfile, selectedFqbn) : null
    const spiBus = usualSdPins && !(boardProfile && integratedSdSlotForBoard(boardProfile.id)) ? spiBusInUse(nodes, boardProfile) : null
    const sdSpiPins = usualSdPins && spiBus
      ? cardPinsOnBus(spiBus, usualSdPins, boardProfile, selectedFqbn, nodes)
      : usualSdPins
    // Inputs and fixtures share one allocator: I2C joins the board bus, while
    // exclusive signals take free GPIO. Shelf availability uses the same rule.
    const pinRequests = fixturePinRequests(entry.nodeType, moduleId) ?? entry.pinRequests
    const requested = assignHardwarePartPins(
      boardProfile, selectedFqbn, nodes, pinRequests ?? [], entry.nodeType,
      { ...definition.defaultProperties, ...(moduleProperty && moduleId ? { [moduleProperty]: moduleId } : {}) },
    )
    if (!requested.ok) {
      setStatus(requested.reason, 'error')
      return
    }
    const cardPins = sdSpiPins && {
      sdCsPin: sdSpiPins.cs,
      sdSckPin: sdSpiPins.sck,
      sdMisoPin: sdSpiPins.miso,
      sdMosiPin: sdSpiPins.mosi,
    }
    // A card on a shared bus or in the board's own slot has no other pins to
    // take. A profile's curated amplifier pinout wins while it is free; the
    // allocator answers for boards that name none (an S3 has no GPIO 22-25 to
    // fall back on).
    const placed = cardPins
      ? spiBus || (boardProfile && integratedSdSlotForBoard(boardProfile.id))
        ? { ok: true as const, pins: cardPins }
        : suggestedPinsOrFree(boardProfile, selectedFqbn, nodes, cardPins, RELOCATABLE_PIN_REQUESTS.SDCard)
      : entry.profilePins && amp
        ? suggestedPinsOrFree(boardProfile, selectedFqbn, nodes, Object.fromEntries(
          Object.entries(entry.profilePins).map(([key, field]) => [key, amp[field]]),
        ), RELOCATABLE_PIN_REQUESTS.Amplifier)
        : requested
    if (!placed.ok) {
      setStatus(placed.reason, 'error')
      return
    }
    const profilePins = placed.pins
    // A fixture that carries signal has a graph half to show; one that does not
    // stays hidden, which is the whole distinction the two sets encode.
    const onCanvas = isHardwareManagedSignalNodeType(entry.nodeType)
    const nodeId = `${entry.nodeType}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    const targetOutputId = entry.nodeType === 'StereoVuMeter'
      ? nodes.find((node) => node.data.nodeType === LED_OUTPUT_NODE_TYPE
          && ['matrix', 'hub75'].includes(outputForm(node.data.properties)))?.id ?? ''
      : undefined
    const vuSizing = targetOutputId !== undefined
      ? {
          leftLedCount: automaticStereoVuLedCount(nodes, targetOutputId),
          rightLedCount: automaticStereoVuLedCount(nodes, targetOutputId),
          [VU_LED_COUNT_CUSTOM_KEY]: false,
        }
      : {}
    addNode({
      id: nodeId,
      type: 'studioNode',
      position: { x: viewCenter.x, y: viewCenter.y },
      hidden: !onCanvas,
      selectable: onCanvas,
      draggable: onCanvas,
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        properties: {
          ...withAssignedPins(
            resolveDefaultProperties(definition.type, definition.defaultProperties, boardProfile),
            profilePins,
            boardProfile?.id ?? selectedFqbn,
          ),
          ...(moduleProperty && moduleId ? { [moduleProperty]: moduleId } : {}),
          ...newPartAddress(entry.nodeType, moduleId),
          ...(entry.nodeType === 'PowerConverter' && moduleId
            ? { sourceVoltage: defaultSourceVoltageFor(moduleId) }
            : {}),
          // A catalogue supply's datasheet rating, so its fields agree with the part.
          ...(entry.nodeType === POWER_SUPPLY_NODE_TYPE && moduleId ? powerSupplyPartFacts(moduleId) : {}),
          ...(targetOutputId !== undefined ? { targetOutputId } : {}),
          ...vuSizing,
          ...extraProperties,
        },
        inputs: partDerivedInputs(entry.nodeType, moduleId) ?? definition.inputs,
        // A protected power switch's Fault and Power Good follow its part, as a keypad's keys do.
        outputs: partDerivedOutputs(entry.nodeType, moduleId) ?? definition.outputs,
      },
    } as never)
    /*
     * A touch panel is two chips, so it arrives as two nodes.
     *
     * Both from one deliberate action — taking the module off the shelf —
     * rather than one appearing later because a button was pressed. The link
     * between them is set here and never typed, since they are one part.
     */
    if (isHardwareManagedSignalNodeType(entry.nodeType)
      && displayHasTouch(moduleId ?? '')) {
      const touchDefinition = NODE_LIBRARY.find((candidate) => candidate.type === 'TouchInput')
      if (touchDefinition) {
        addNode({
          id: `TouchInput-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
          type: 'studioNode',
          position: { x: viewCenter.x + 260, y: viewCenter.y },
          data: {
            label: touchDefinition.label,
            nodeType: touchDefinition.type,
            category: touchDefinition.category,
            properties: { ...touchDefinition.defaultProperties, panelId: nodeId },
            inputs: touchDefinition.inputs,
            outputs: touchDefinition.outputs,
          },
        } as never)
      }
    }
    // A card reader is there to play music from, and music reaches the graph
    // through an Audio node, so the first reader brings one set to the decoder,
    // as a microphone brings one set to itself. An Audio node already in the
    // graph is the user's, source included, and is left alone.
    // A meter added where the board plays its own music (an SD show or a Music
    // Player) listens to that music, so it brings the same decoder Audio node.
    const meterHearsDecoder = entry.nodeType === 'StereoVuMeter'
      && audioCapabilitySources(nodes).some((source) => source.kind === 'decoder')
    const addedAudioId = entry.nodeType === 'SDCard' || meterHearsDecoder ? ensureRootAudioNode('decoder') : null
    const audioNodes = nodes.filter((node) => node.data.nodeType === 'Audio')
    const meterAudioId = entry.nodeType !== 'StereoVuMeter' ? null
      : audioNodes.length === 1 ? audioNodes[0].id : addedAudioId
    if (meterAudioId) {
      connectRoot({
        source: meterAudioId,
        sourceHandle: 'audio',
        target: nodeId,
        targetHandle: 'audio',
      })
    }
    setStatus(
      meterAudioId && addedAudioId
        ? `Added ${entry.label} and connected an Audio node set to Audio Decoder`
        : meterAudioId
          ? `Added ${entry.label} and connected Audio`
          : addedAudioId
            ? `Added ${entry.label} and an Audio node set to Audio Decoder`
            : `Added ${entry.label}`,
      'success',
    )
  }

  // `kind` is the graph node id for every part now, input or output.
  const removeHardwareItem = (kind: string) => {
    if (inspectorNodeId === kind) setInspectorNodeId(null)
    const fixture = fixtureParts.find((part) => part.node.id === kind)
    if (fixture) {
      removeNodeCompletely(fixture.node.id)
      setStatus(`Removed ${fixture.entry.label}`, 'info')
      setItemMenu(null)
      return
    }
    const input = inputParts.find((part) => part.node.id === kind)
    if (input) {
      removeNodeCompletely(input.node.id)
      setStatus(`Removed ${input.entry.label}`, 'info')
    } else {
      const output = ledOutputs.find((entry) => entry.node.id === kind)
      if (!output) {
        // A panel soldered to the board is none of these, so say why it stays.
        const node = nodes.find((entry) => entry.id === kind)
        if (typeof node?.data.properties[INTEGRATED_BOARD_PROFILE_KEY] !== 'string') return
        setStatus('This is built into the board, so it cannot be removed', 'info')
        setItemMenu(null)
        return
      }
      removeNodeCompletely(output.node.id)
      setStatus(`Removed ${output.label}`, 'info')
    }
    setItemMenu(null)
  }

    /** A new LED output's properties, with the named part's facts stamped in and locked; Custom passes through. */
  const addedLedProperties = (properties: Record<string, unknown>, partId: string | undefined) =>
    (partId ? stampLedProduct(properties, partId) : null) ?? properties

  /*
   * One creator for every form. The node is the same either way; the form
   * and the size that suits it are what the menu entry chose.
   *
   * A HUB75 panel is not on the LED data pin — it has its own ribbon, and its
   * pins come from the node's defaults — so it does not consume one.
   */
  const addLedOutput = (entry: LedOutputEntry) => {
    if (!ledOutputDefinition) return
    const needsDataPin = entry.form !== 'hub75'
    if (needsDataPin && nextLedPin === null) return
    const product = entry.partId ? resolveLedProduct(entry.partId) : null
    if (entry.partId && !product) return
    const label = product?.label ?? LED_OUTPUT_FORM_LABELS[entry.form]
    const nodeId = `${LED_OUTPUT_NODE_TYPE}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    addNode({
      id: nodeId,
      type: 'studioNode',
      position: {
        x: viewCenter.x + 120,
        y: viewCenter.y - 40 + (ledOutputs.length * 60),
      },
      data: {
        label: LED_OUTPUT_FORM_LABELS[entry.form],
        nodeType: ledOutputDefinition.type,
        category: ledOutputDefinition.category,
        properties: addedLedProperties({
          ...resolveDefaultProperties(ledOutputDefinition.type, ledOutputDefinition.defaultProperties),
          form: entry.form,
          ...entry.properties,
          ...(needsDataPin ? { dataPin: nextLedPin } : {}),
        }, entry.partId),
        inputs: ledOutputDefinition.inputs,
        outputs: ledOutputDefinition.outputs,
      },
    } as never)
    // Open the new output's settings on the bench. Without this the only sign
    // of the add is the status line, the shelf card looks like a choice that
    // did not take, and a second click quietly adds a second output.
    setInspectorNodeId(nodeId)
    setStatus(
      needsDataPin
        ? `Added ${label} on pin ${nextLedPin}`
        : `Added ${label} on its own signal ribbon`,
      'success',
    )
  }

  return { addFixturePart, removeHardwareItem, addLedOutput }
}

/**
 * "Debug this part": point a Debug node at a bench part. A selected Debug node
 * with nothing wired into it is reused; otherwise a new one is placed in the
 * root graph. A part drawn on the canvas is wired to it through its debug
 * socket; a bench-only part is named by `targetPartId`, since it has no socket.
 */
export function debugPartOnCanvas(partId: string): { ok: true; nodeId: string } | { ok: false; reason: string } {
  const state = useGraphStore.getState()
  const root = rootGraphNodes(state)
  const rootEdges = rootGraphEdges(state)
  const part = root.find((node) => node.id === partId)
  if (!part) return { ok: false, reason: 'That part is no longer on the bench' }
  if (!hasDebugProfile(part)) return { ok: false, reason: `${part.data.label} has no Debug checks yet` }
  const definition = NODE_LIBRARY.find((candidate) => candidate.type === DEBUG_NODE_TYPE)
  if (!definition) return { ok: false, reason: 'The Debug node is not in the node library' }
  const onCanvas = !part.hidden
  const selected = root.find((node) => node.id === state.selectedNodeId && node.data.nodeType === DEBUG_NODE_TYPE)
  const reusable = selected && !rootEdges.some((edge) => edge.target === selected.id && edge.targetHandle === DEBUG_TARGET_HANDLE)
  let nodeId = reusable ? selected.id : ''
  if (!nodeId) {
    nodeId = `${DEBUG_NODE_TYPE}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    const visible = root.filter((node) => !node.hidden)
    const position = onCanvas
      ? { x: part.position.x, y: part.position.y + 240 }
      : { x: Math.max(0, ...visible.map((node) => node.position.x)) + 360, y: Math.min(0, ...visible.map((node) => node.position.y)) }
    state.addNode({
      id: nodeId,
      type: 'studioNode',
      position,
      data: {
        label: definition.label,
        nodeType: definition.type,
        category: definition.category,
        properties: { ...resolveDefaultProperties(definition.type, definition.defaultProperties) },
        inputs: definition.inputs,
        outputs: definition.outputs,
      },
    } as StudioNode)
  }
  if (onCanvas) {
    state.updateNodeProperty(nodeId, 'targetPartId', '')
    state.connectRoot({ source: partId, sourceHandle: DEBUG_SOURCE_HANDLE, target: nodeId, targetHandle: DEBUG_TARGET_HANDLE })
  } else {
    state.updateNodeProperty(nodeId, 'targetPartId', partId)
  }
  return { ok: true, nodeId }
}
