// A bounded, typed dependency graph for scalar paths outside pattern renderers.
// Building the IR performs no I/O or evaluation of authored scripts. Template
// generators use the same resolver for validation and emission.
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { FLOAT_TO_BOOL_THRESHOLD, inputClampRange, resolveNodeNumericProperties, wireDropRefusal } from '../state/nodeLibrary'
import { compositionDims } from '../state/output/outputRouting'
import { controlInputCpp, SERIAL_DEBUG_INPUT_TYPES, type ControlInputEmission } from './controlInputCpp'
import { sanitizePin } from './hardwarePins'
import { gpioExpanderSketchCpp } from './peripherals/gpioExpanderCpp'
import { adcExpanderSketchCpp } from './peripherals/adcExpanderCpp'
import { I2C_MULTIPLEXER_FORWARD_CPP, i2cMultiplexerGlobalsCpp } from './peripherals/i2cMultiplexerCpp'
import { i2cMultiplexerLinks } from '../state/peripherals/i2cMultiplexer'
import { adcExpanderEmitsFor, gpioExpanderEmitsFor, i2cBusBehind } from './peripherals/pinProvidersCpp'
import { i2cDistanceBusPeers } from '../state/peripherals/distanceSensor'
import { irRemoteProjectEmission, type IrRemoteProjectNode } from './peripherals/irRemoteCpp'
import { displayTextCppHelperBlocks } from './displays/displayTextCpp'
import { TIME_CONTROL_OUTPUTS, timeNodeCpp } from './signalTimeCpp'
import { animSecondsCpp } from './player/masterSpeedCpp'
import { MAP_FLOAT_CPP, SCALAR_CONTROL_NODES, scalarControlCpp, scalarControlInputDefaults, scalarControlInputType, type ControlDataType } from './scalarControlCpp'
import { COLOR_CONTROL_NODES, colorControlCpp } from './colorControlCpp'
import { TIMED_CONTROL_NODES, timedControlCpp } from './signalControlCpp'
import { GRAPH_CONTROL_NODES, graphControlCpp } from './graphControlNodesCpp'
import { RTC_CONTROL_OUTPUTS, rtcControlEmission, rtcDateTimeSymbol, rtcTimeSource } from './peripherals/rtcInputCpp'
import { RTC_CPP_FORWARD } from './peripherals/rtcCpp'
import { boardTakesWirePins, WIRE_BEGIN_DEFAULT_CPP } from './peripherals/wireBeginCpp'
import { webRemoteControlEmission, webRemoteOutputTypes } from './peripherals/webRemoteCpp'
import type { PhonePageDesign } from '../state/peripherals/phonePage/phonePageHtml'
import { isPhoneLiveInput } from '../state/displays/phoneLive'
import { espNowInputEmission } from './peripherals/espNowInputCpp'
import { ESP_NOW_INPUT_NODE_TYPE } from '../state/peripherals/espNowInput'
import { homeAssistantControlEmission } from './peripherals/homeAssistantCpp'
import { HOME_ASSISTANT_NODE_TYPE, homeAssistantFollowing, type HomeAssistantShow } from '../state/peripherals/homeAssistant'
import { boardLinkControlEmission, boardLinkPlan, type BoardLinkPlan } from './peripherals/espNowLinkCpp'
import { BOARD_LINK_IN_NODE_TYPE } from '../build/boardLinks'
import { HUE_MIX_HELPER_CPP } from './helpers/hueMixHelperCpp'
import { HSV_HELPER_CPP } from './helpers/hsvHelperCpp'
import { KELVIN_TO_RGB_CPP } from './helpers/kelvinCpp'

export const MAX_CONTROL_GRAPH_NODES = 256
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, '_')

export interface ControlReference {
  nodeId: string
  port: string
  type: ControlDataType
  /** The source's own type, where a switch is read as a number or a number as a switch. */
  from?: 'float' | 'bool'
}
export type ControlOperand =
  | { kind: 'literal'; value: number }
  | { kind: 'reference'; reference: ControlReference; clamp?: { min: number; max: number } }

/** A colour input is either one wired CRGB or the three channel fields under it. */
export type ColorControlInput =
  | { kind: 'float'; operand: ControlOperand }
  | { kind: 'color'; reference: ControlReference }
  | { kind: 'channels'; channels: [ControlOperand, ControlOperand, ControlOperand] }

export type ControlInstruction =
  | { kind: 'time'; nodeId: string }
  | { kind: 'gpio'; nodeId: string; emission: ControlInputEmission }
  | { kind: 'remote'; nodeId: string }
  | { kind: 'scalar'; nodeId: string; nodeType: string; properties: Record<string, unknown>; inputs: Record<string, ControlOperand> }
  | { kind: 'color'; nodeId: string; nodeType: string; properties: Record<string, unknown>; inputs: Record<string, ColorControlInput> }
  | { kind: 'timed'; nodeId: string; nodeType: string; properties: Record<string, unknown>; inputs: Record<string, string>; attackWired: boolean }

export function controlReferenceCpp(reference: ControlReference): string {
  const symbol = `n_${safeId(reference.nodeId)}_${safeId(reference.port)}`
  // As the preview reads the same wire: on is 1, and a number is on from the threshold up.
  if (reference.from === 'bool' && reference.type === 'float') return `(${symbol} ? 1.0f : 0.0f)`
  if (reference.from === 'float' && reference.type === 'bool') return `(${symbol} >= ${FLOAT_TO_BOOL_THRESHOLD}f)`
  return symbol
}

export function createControlGraph(
  nodes: StudioNode[], edges: StudioEdge[], sampledSources: readonly ControlReference[] = [],
  /** The show this sketch is built around, for a Home Assistant light whose effects are its patterns. */
  show: HomeAssistantShow | null = null,
  /** The page design a Web Remote serves, by its node id. */
  phoneDesign?: (remoteId: string) => PhonePageDesign | undefined,
) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const incoming = new Map(edges.map((edge) => [`${edge.target}:${edge.targetHandle}`, edge]))
  const { w, h } = compositionDims(nodes, edges)
  const instructions: ControlInstruction[] = []
  const errors = new Set<string>()
  const done = new Set<string>(), visiting = new Set<string>()
  const symbols = new Map<string, string>()
  const usedSamples = new Map<string, ControlReference>()
  const label = (id: string) => String(byId.get(id)?.data.label || id)
  // The outputs a source feeds, so one with a costly unused output skips it.
  const portsReadFrom = (nodeId: string) => new Set([
    ...edges.filter((edge) => edge.source === nodeId).map((edge) => edge.sourceHandle ?? ''),
    ...sampledSources.filter((source) => source.nodeId === nodeId).map((source) => source.port),
  ])
  const fail = (message: string): null => { errors.add(message); return null }
  const samples = new Map(sampledSources.map((source) => [JSON.stringify([source.nodeId, source.port]), source]))
  // The live widgets each remote's page has a reading for, and its emission.
  // That holds the whole page and is settled only once the readings are, so it
  // is made when the graph is emitted, once.
  const remoteFed = new Map<string, ReadonlySet<string>>()
  const remotes = new Map<string, ControlInputEmission>()
  const remoteEmission = (nodeId: string): ControlInputEmission => {
    let emission = remotes.get(nodeId)
    if (!emission) {
      emission = webRemoteControlEmission(safeId(nodeId), byId.get(nodeId)!.data.properties, nodes, {
        design: phoneDesign?.(nodeId),
        fed: remoteFed.get(nodeId) ?? new Set(),
      })
      remotes.set(nodeId, emission)
    }
    return emission
  }
  // One serial reader serves every DS3231. The first chip to be emitted owns it.
  let rtcSerialArmed = false
  // Planned on the first link-in reached; most graphs have none.
  let linkPlan: BoardLinkPlan | null | undefined
  const linkEmission = (node: StudioNode): ControlInputEmission | null => {
    if (linkPlan === undefined) linkPlan = boardLinkPlan(nodes)
    return boardLinkControlEmission(linkPlan, node, safeId(node.id))
  }
  // Samples are declared before the graph even when no consumer reads them.
  // Reserve all their symbols so an otherwise unused output cannot collide.
  for (const source of sampledSources) {
    const symbol = controlReferenceCpp(source), owner = JSON.stringify([source.nodeId, source.port])
    if (symbols.has(symbol) && symbols.get(symbol) !== owner) fail(`${label(source.nodeId)}: control identifiers collide after sanitization. Rename or recreate this node.`)
    symbols.set(symbol, owner)
  }

  // A producer emits all its outputs, including ones no consumer asks for.
  // Reserve every emitted symbol, not just the currently requested port.
  const reserve = (nodeId: string, ports: readonly string[]): boolean => {
    for (const port of ports) {
      const symbol = controlReferenceCpp({ nodeId, port, type: 'float' })
      const owner = JSON.stringify([nodeId, port])
      if (symbols.has(symbol) && symbols.get(symbol) !== owner) {
        fail(`${label(nodeId)}: control identifiers collide after sanitization. Rename or recreate this node.`)
        return false
      }
      symbols.set(symbol, owner)
    }
    return true
  }
  const full = (): boolean => {
    if (visiting.size + done.size < MAX_CONTROL_GRAPH_NODES) return false
    fail(`Control graph exceeds ${MAX_CONTROL_GRAPH_NODES} nodes. Split or simplify its wiring.`)
    return true
  }

  /** The source of a wire, as its input reads it. A switch counts as a number, and a number as a
   *  switch, only on an input that takes such a wire at all (`wireDropRefusal`), and on a phone
   *  page's live items, which read either in the preview and a normal sketch. */
  const feed = (edge: StudioEdge, type: ControlDataType): ControlReference | null => {
    const other = type === 'float' ? 'bool' : type === 'bool' ? 'float' : null
    const port = { id: edge.targetHandle ?? '', label: '', dataType: type }
    const target = String(byId.get(edge.target)?.data.nodeType)
    const converts = other !== null && (isPhoneLiveInput(target, port.id) || wireDropRefusal(other, target, port) === null)
    return resolve(edge.source, edge.sourceHandle ?? '', type, converts)
  }

  const resolve = (nodeId: string, port: string, type: ControlDataType, mayConvert = false): ControlReference | null => {
    const node = byId.get(nodeId)
    if (!node) return fail(`Control graph: missing source ${nodeId}.`)
    const color = Object.hasOwn(COLOR_CONTROL_NODES, node.data.nodeType) ? COLOR_CONTROL_NODES[node.data.nodeType] : undefined
    const scalar = !color && Object.hasOwn(SCALAR_CONTROL_NODES, node.data.nodeType) ? SCALAR_CONTROL_NODES[node.data.nodeType] : undefined
    // Timed nodes and the stateful math nodes take their inputs the same way:
    // a C++ expression per port, an unwired one its property's value.
    const timed = color || scalar ? undefined
      : Object.hasOwn(TIMED_CONTROL_NODES, node.data.nodeType) ? TIMED_CONTROL_NODES[node.data.nodeType]
      : Object.hasOwn(GRAPH_CONTROL_NODES, node.data.nodeType) ? GRAPH_CONTROL_NODES[node.data.nodeType]
      : undefined
    const rtc = node.data.nodeType === 'RTCInput'
    const clock = node.data.nodeType === 'TimeNode'
    // A Web Remote reads the whole graph for the shared network, so it is
    // built by `remoteEmission` rather than `controlInputCpp`, which sees one node.
    const remote = node.data.nodeType === 'WebRemoteInput'
    // Its radio depends on the board's network, so it too reads the whole graph.
    const espNow = node.data.nodeType === ESP_NOW_INPUT_NODE_TYPE
      ? espNowInputEmission(safeId(node.id), node.data.properties, nodes, portsReadFrom(node.id)) : null
    // The MQTT light reads the whole graph for the shared network and its broker.
    const homeAssistant = node.data.nodeType === HOME_ASSISTANT_NODE_TYPE
      ? homeAssistantControlEmission(
        safeId(node.id), node.data.properties, nodes, portsReadFrom(node.id),
        homeAssistantFollowing(nodes, edges, node.id, show),
      ) : null
    // A value another board sends, read off the board link before this pass.
    const linked = node.data.nodeType === BOARD_LINK_IN_NODE_TYPE ? linkEmission(node) : null
    const gpio = scalar || clock || color || timed || rtc || remote ? null
      : espNow ?? homeAssistant ?? linked ?? controlInputCpp(node.data.nodeType, safeId(node.id), node.data.properties, portsReadFrom(node.id))
    const sample = samples.get(JSON.stringify([nodeId, port]))
    const outputs: Readonly<Record<string, ControlDataType>> = clock ? TIME_CONTROL_OUTPUTS
      : scalar ? { [scalar.port]: scalar.type }
      : color ? color.outputs
      : timed ? timed.outputs
      : rtc ? RTC_CONTROL_OUTPUTS
      : remote ? webRemoteOutputTypes(node.data.properties)
      : gpio?.outputs ?? {}
    const actualType = sample?.type ?? (Object.hasOwn(outputs, port) ? outputs[port] : undefined)
    const converts = mayConvert && ((actualType === 'bool' && type === 'float') || (actualType === 'float' && type === 'bool'))
    if (actualType !== type && !converts) return fail(`${label(nodeId)}.${port}: control graph requires ${type}; this source or port is unsupported.`)
    const reference: ControlReference = { nodeId, port, type, ...(converts ? { from: actualType as 'float' | 'bool' } : {}) }
    const owner = JSON.stringify([nodeId, port])
    if (!reserve(nodeId, sample ? [port] : Object.keys(outputs))) return null
    // Touch outputs depend on the pre-pass sample, never on a wired Set value.
    if (sample) { usedSamples.set(owner, sample); return reference }
    if (done.has(nodeId)) return reference
    if (visiting.has(nodeId)) return fail(`${label(nodeId)}: control graph contains an instantaneous cycle. Remove a feedback wire.`)
    if (full()) return null
    visiting.add(nodeId)
    if (clock) {
      instructions.push({ kind: 'time', nodeId })
    } else if (remote) {
      instructions.push({ kind: 'remote', nodeId })
    } else if (gpio) {
      instructions.push({ kind: 'gpio', nodeId, emission: gpio })
    } else if (color) {
      const properties = node.data.properties
      const inputs: Record<string, ColorControlInput> = {}
      const takeFloat = (inputPort: string, fallback: number): ControlOperand | null => {
        const edge = incoming.get(`${nodeId}:${inputPort}`)
        if (edge) {
          const upstream = feed(edge, 'float')
          if (!upstream) return null
          const clamp = properties.clampInputs ? inputClampRange(node.data.nodeType, inputPort) : null
          return { kind: 'reference', reference: upstream, ...(clamp ? { clamp } : {}) }
        }
        const value = Number(properties[inputPort] ?? fallback)
        if (!Number.isFinite(value)) return fail(`${label(nodeId)}.${inputPort}: control value must be finite.`)
        return { kind: 'literal', value }
      }
      for (const [inputPort, fallback] of Object.entries(color.floats)) {
        const operand = takeFloat(inputPort, fallback)
        if (!operand) { visiting.delete(nodeId); return null }
        inputs[inputPort] = { kind: 'float', operand }
      }
      for (const spec of color.colors) {
        const edge = incoming.get(`${nodeId}:${spec.port}`)
        if (edge) {
          const upstream = feed(edge, 'color')
          if (!upstream) { visiting.delete(nodeId); return null }
          inputs[spec.port] = { kind: 'color', reference: upstream }
        } else {
          const channels: ControlOperand[] = []
          for (let index = 0; index < spec.channels.length; index++) {
            const operand = takeFloat(spec.channels[index], spec.defaults[index])
            if (!operand) { visiting.delete(nodeId); return null }
            channels.push(operand)
          }
          inputs[spec.port] = { kind: 'channels', channels: channels as [ControlOperand, ControlOperand, ControlOperand] }
        }
      }
      instructions.push({ kind: 'color', nodeId, nodeType: node.data.nodeType, properties, inputs })
    } else if (rtc) {
      // dateTime is not a control port. Emitting the node writes the struct
      // beside these scalars; the first DS3231 owns the one serial reader.
      const serialSet = !rtcSerialArmed && rtcTimeSource(node.data.properties) === 'DS3231'
      if (serialSet) rtcSerialArmed = true
      instructions.push({
        kind: 'gpio', nodeId,
        emission: rtcControlEmission(safeId(node.id), node.data.properties, nodes, serialSet),
      })
    } else if (timed) {
      const inputs: Record<string, string> = {}
      let attackWired = false
      for (const [inputPort, spec] of Object.entries(timed.inputs)) {
        const edge = incoming.get(`${nodeId}:${inputPort}`)
        if (spec.type === 'datetime') {
          // A clock is the RTC's struct, written when the RTC is emitted, so
          // resolving one of its scalars schedules that. Unwired stays empty.
          if (!edge) { inputs[inputPort] = ''; continue }
          if (byId.get(edge.source)?.data.nodeType !== 'RTCInput') {
            visiting.delete(nodeId)
            return fail(`${label(nodeId)}.${inputPort}: control graph reads a clock only from a Clock's DateTime.`)
          }
          if (!resolve(edge.source, 'valid', 'bool')) { visiting.delete(nodeId); return null }
          inputs[inputPort] = rtcDateTimeSymbol(safeId(edge.source))
          continue
        }
        if (edge) {
          const upstream = feed(edge, spec.type)
          if (!upstream) { visiting.delete(nodeId); return null }
          if (inputPort === 'attack') attackWired = true
          let expression = controlReferenceCpp(upstream)
          if (spec.type === 'float' && node.data.properties.clampInputs) {
            const clamp = inputClampRange(node.data.nodeType, inputPort)
            if (clamp) expression = `constrain(${expression}, ${clamp.min}, ${clamp.max})`
          }
          inputs[inputPort] = expression
        } else if (spec.type === 'bool') {
          // Enabled follows its property (default on). Every other bool
          // follows its own switch (Timer's Run, Switch's Select) when it has
          // one, else its fallback, as the preview reads it.
          const own = node.data.properties[inputPort]
          const on = inputPort === 'enabled' ? own !== false : own === undefined ? spec.fallback !== 0 : own === true
          inputs[inputPort] = on ? 'true' : 'false'
        } else {
          const value = Number(node.data.properties[inputPort] ?? spec.fallback)
          if (!Number.isFinite(value)) {
            visiting.delete(nodeId)
            return fail(`${label(nodeId)}.${inputPort}: control value must be finite.`)
          }
          inputs[inputPort] = String(value)
        }
      }
      instructions.push({
        kind: 'timed', nodeId, nodeType: node.data.nodeType,
        properties: node.data.properties, inputs, attackWired,
      })
    } else {
      const properties = resolveNodeNumericProperties(node.data.nodeType, node.data.properties, w, h)
      const inputs: Record<string, ControlOperand> = {}
      for (const [input, fallback] of Object.entries(scalarControlInputDefaults(node.data.nodeType, properties))) {
        const edge = incoming.get(`${nodeId}:${input}`)
        if (edge) {
          const upstream = feed(edge, scalarControlInputType(node.data.nodeType, input))
          if (!upstream) { visiting.delete(nodeId); return null }
          const clamp = properties.clampInputs ? inputClampRange(node.data.nodeType, input) : null
          inputs[input] = { kind: 'reference', reference: upstream, ...(clamp ? { clamp } : {}) }
        } else {
          const value = Number(properties[input] ?? fallback)
          if (!Number.isFinite(value)) { visiting.delete(nodeId); return fail(`${label(nodeId)}.${input}: control value must be finite.`) }
          inputs[input] = { kind: 'literal', value }
        }
      }
      instructions.push({ kind: 'scalar', nodeId, nodeType: node.data.nodeType, properties, inputs })
    }
    visiting.delete(nodeId)
    done.add(nodeId)
    // A laser sensor's peer has to be emitted with it. `done` is filled by this
    // walk, which callers run after createControlGraph returns, so the peer
    // cannot be chosen before the walk.
    if (node.data.nodeType === 'DistanceInput') {
      for (const peer of i2cDistanceBusPeers(nodes, nodes.filter((entry) => done.has(entry.id)))) {
        if (done.has(peer.id) || visiting.has(peer.id)) continue
        const peerEmission = controlInputCpp(peer.data.nodeType, safeId(peer.id), peer.data.properties)
        if (!peerEmission) continue
        instructions.push({ kind: 'gpio', nodeId: peer.id, emission: peerEmission })
        done.add(peer.id)
      }
    }
    return reference
  }

  const input = (nodeId: string, port: string, type: ControlDataType): ControlReference | null => {
    const edge = incoming.get(`${nodeId}:${port}`)
    return edge ? feed(edge, type) : null
  }
  /** Add a producer that no port was asked of, once. False when the graph cannot take it. */
  const append = (instruction: ControlInstruction, ports: readonly string[]): boolean => {
    if (done.has(instruction.nodeId)) return true
    if (full() || !reserve(instruction.nodeId, ports)) return false
    instructions.push(instruction)
    done.add(instruction.nodeId)
    return true
  }
  /** Put a remote whose page shows values in the sketch, whether or not a wire
   *  reaches one of its controls. `fed` are the live widgets with a reading. */
  const requireRemote = (nodeId: string, fed: ReadonlySet<string>): void => {
    remoteFed.set(nodeId, fed)
    append({ kind: 'remote', nodeId }, Object.keys(webRemoteOutputTypes(byId.get(nodeId)!.data.properties)))
  }
  /** Declare the struct a clock from another board is read into. False when its link carries no time. */
  const requireLinkedClock = (nodeId: string): boolean => {
    const emission = linkEmission(byId.get(nodeId)!)
    return emission !== null && append({ kind: 'gpio', nodeId, emission }, ['dateTime'])
  }
  // Include unwired hardware when diagnostics are explicitly requested.
  for (const node of nodes) {
    if (!SERIAL_DEBUG_INPUT_TYPES.includes(node.data.nodeType) || node.data.properties.debug !== true) continue
    const emission = controlInputCpp(node.data.nodeType, safeId(node.id), node.data.properties)!
    instructions.push({ kind: 'gpio', nodeId: node.id, emission })
    done.add(node.id)
  }
  return { instructions, errors, resolve, input, requireRemote, requireLinkedClock, remoteEmission, usedSamples, wirePins: boardTakesWirePins(nodes), nodes, dims: { w, h } }
}

/** Emit each producer exactly once in dependency order. Values live for the
 * whole loop, so all downstream consumers observe the same GPIO sample.
 *
 * A part read here may be wired through another part, where the graph it was
 * built from still holds such parts (a show build; a music-player build holds
 * them back before this is reached). A pin on a GPIO expander or a channel of
 * an external ADC is read from that provider, which is polled once ahead of
 * every producer. A part behind an I2C multiplexer has its channel opened
 * ahead of its setup lines and at the head of its lines in the loop.
 *
 * `otherI2cBuses` are the multiplexer addresses the rest of the sketch opens
 * a channel on (a show's OLED), so the one helper closes those too.
 */
export function controlGraphCpp(
  graph: ReturnType<typeof createControlGraph>, timeExpr = animSecondsCpp('millis()'), otherI2cBuses: readonly number[] = [],
) {
  if (graph.errors.size) throw new Error([...graph.errors].join('\n'))
  const setup = new Set<string>(), helpers = new Set<string>(), includes = new Set<string>(), loop: string[] = []
  const irNodes: IrRemoteProjectNode[] = []
  let needsTime = false
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const read: StudioNode[] = []
  const i2cBuses = new Set<number>(otherI2cBuses)
  const isWireBegin = (line: string) => line.trimStart().startsWith('Wire.begin(')
  const busPins = (node: StudioNode) => {
    const properties = node.data.properties as Record<string, unknown>
    return `${sanitizePin(properties.sdaPin, 21)}, ${sanitizePin(properties.sclPin, 22)}`
  }
  for (const instruction of graph.instructions) {
    if (instruction.kind === 'time') {
      needsTime = true
      loop.push(...timeNodeCpp(safeId(instruction.nodeId), '_controlTime'))
      continue
    }
    if (instruction.kind === 'gpio' || instruction.kind === 'remote') {
      const emission = instruction.kind === 'remote' ? graph.remoteEmission(instruction.nodeId) : instruction.emission
      if (emission.ir) {
        irNodes.push(emission.ir)
        continue
      }
      const node = byId.get(instruction.nodeId)
      if (node) read.push(node)
      const bus = node ? i2cBusBehind(graph.nodes, node) : null
      if (bus) {
        // The part's own pin properties are not the bus's: the multiplexer's are.
        // Its setup lines are one entry, so the channel stays open across them.
        i2cBuses.add(bus.address)
        setup.add(`  Wire.begin(${busPins(bus.multiplexer)});  // I2C multiplexer bus`)
        const own = emission.setup.filter((line) => !isWireBegin(line))
        if (own.length > 0) setup.add([`  ${bus.select}`, ...own].join('\n'))
        if (emission.loop.length > 0) loop.push(`  ${bus.select}`)
      } else {
        emission.setup.forEach((line) => setup.add(line))
      }
      emission.helpers?.forEach((helper) => helpers.add(helper))
      emission.includes?.forEach((include) => includes.add(include))
      emission.i2cMultiplexers?.forEach((address) => i2cBuses.add(address))
      loop.push(...emission.loop)
      continue
    }
    if (instruction.kind === 'color') {
      const operandCpp = (operand: ControlOperand): string => {
        if (operand.kind === 'literal') return String(operand.value)
        const expression = controlReferenceCpp(operand.reference)
        return operand.clamp ? `constrain(${expression}, ${operand.clamp.min}, ${operand.clamp.max})` : expression
      }
      const channelCpp = (operand: ControlOperand): string => {
        if (operand.kind === 'literal') return String(operand.value)
        return `(uint8_t)(constrain(${operandCpp(operand)}, 0.0f, 255.0f) + 0.5f)`
      }
      const floats: Record<string, string> = {}
      const colors: Record<string, string> = {}
      for (const [port, input] of Object.entries(instruction.inputs)) {
        if (input.kind === 'float') floats[port] = operandCpp(input.operand)
        else if (input.kind === 'color') colors[port] = controlReferenceCpp(input.reference)
        else colors[port] = `CRGB(${input.channels.map(channelCpp).join(', ')})`
      }
      const emitted = colorControlCpp(
        instruction.nodeType, safeId(instruction.nodeId), instruction.properties, floats, colors, '_controlTime',
      )!
      loop.push(...emitted.loop)
      needsTime ||= emitted.needsTime
      if (emitted.needsMapFloat) helpers.add(MAP_FLOAT_CPP)
      if (emitted.needsKelvin) helpers.add(KELVIN_TO_RGB_CPP)
      if (emitted.needsHueMix) helpers.add(HUE_MIX_HELPER_CPP)
      if (emitted.needsHsv) helpers.add(HSV_HELPER_CPP)
      continue
    }
    if (instruction.kind === 'timed') {
      // Wall-clock millis and the node's own statics. Not the animation clock.
      const timedLines = timedControlCpp(
        instruction.nodeType, safeId(instruction.nodeId), instruction.properties,
        instruction.inputs, instruction.attackWired,
      )
      if (timedLines) { loop.push(...timedLines); continue }
      const emitted = graphControlCpp(
        instruction.nodeType, safeId(instruction.nodeId), instruction.properties, instruction.inputs,
        { time: '_controlTime', width: graph.dims.w, height: graph.dims.h },
      )!
      loop.push(...emitted.loop)
      emitted.helpers.forEach((helper) => helpers.add(helper))
      needsTime ||= emitted.needsTime
      continue
    }
    const emitted = scalarControlCpp(instruction.nodeType, safeId(instruction.nodeId), instruction.properties, (port) => {
      const operand = instruction.inputs[port]
      if (operand.kind === 'literal') return String(operand.value)
      const expression = controlReferenceCpp(operand.reference)
      return operand.clamp ? `constrain(${expression}, ${operand.clamp.min}, ${operand.clamp.max})` : expression
    }, '_controlTime')!
    loop.push(...emitted.loop)
    needsTime ||= emitted.needsTime
    if (emitted.needsMapFloat) helpers.add(MAP_FLOAT_CPP)
    if (emitted.needsDisplayText) {
      for (const block of displayTextCppHelperBlocks({ number: true, dateTime: false, copy: false })) helpers.add(block)
    }
  }
  // Ahead of every other producer: a key bool has to exist before the scalar
  // that reads it, and the decode has to be the input half's sample rather
  // than whichever line the dependency walk reached the receiver.
  const ir = irRemoteProjectEmission(irNodes)
  for (const line of ir.setup) setup.add(line)
  for (const include of ir.includes) includes.add(include)
  // The expanders and ADCs the parts read above are wired to, found in the
  // whole graph. Inputs only: nothing here drives an output.
  const gpioExpanders = gpioExpanderEmitsFor(graph.nodes, read)
  const adcExpanders = adcExpanderEmitsFor(graph.nodes, read)
  const gpioExpanderCpp = gpioExpanderSketchCpp(gpioExpanders)
  const adcExpanderCpp = adcExpanderSketchCpp(adcExpanders)
  for (const provider of [...gpioExpanders, ...adcExpanders]) {
    // Behind a multiplexer, its poll opens the channel and the bus is the multiplexer's.
    if (provider.bus) {
      i2cBuses.add(provider.bus.address)
      setup.add(`  Wire.begin(${busPins(provider.bus.multiplexer)});  // I2C multiplexer bus`)
    } else {
      setup.add(`  Wire.begin(${busPins(provider.node)});  // ${provider.device} I2C bus`)
    }
  }
  const i2cMultiplexerGlobals = i2cMultiplexerGlobalsCpp([...i2cBuses], i2cMultiplexerLinks(graph.nodes))
  if (gpioExpanders.length > 0 || adcExpanders.length > 0 || i2cMultiplexerGlobals.length > 0) includes.add('#include <Wire.h>')
  // One bus start. A DS3231 names the pins the parts actually use; another
  // sensor's begin is the fallback when no RTC claimed the bus.
  const wireBegins = [...setup].filter((line) => line.trimStart().startsWith('Wire.begin('))
  // Each sensor names its pins; only the ESP cores' Wire.begin takes them.
  const wireBegin = wireBegins.length > 0 && !graph.wirePins ? WIRE_BEGIN_DEFAULT_CPP
    : wireBegins.find((line) => line.includes('I2C pins from the parts on the bus')) ?? wireBegins[0]
  const forwards = [
    ...([...helpers].some((block) => block.includes('struct _RtcDateTime {')) ? [RTC_CPP_FORWARD] : []),
    // Declared ahead of every helper: a display's own code opens its channel too.
    ...(i2cMultiplexerGlobals.length > 0 ? [I2C_MULTIPLEXER_FORWARD_CPP] : []),
  ]
  return {
    irDebug: ir.debug,
    powerMonitorDebug: graph.instructions.some((instruction) => instruction.kind === 'gpio'
      && instruction.emission.serialDebug === true),
    setup: [
      ...(wireBegin ? [wireBegin] : []),
      ...[...setup].filter((line) => !line.trimStart().startsWith('Wire.begin(')),
    ],
    helpers: [...helpers],
    forwards,
    includes: [...includes],
    // Whole blocks, never lines: a caller that dedupes what it is handed
    // would otherwise fold every closing brace into one.
    globals: [
      ...ir.globals,
      ...[i2cMultiplexerGlobals, gpioExpanderCpp.globals, adcExpanderCpp.globals]
        .filter((block) => block.length > 0).map((block) => block.join('\n')),
    ],
    loop: [
      ...gpioExpanderCpp.poll, ...adcExpanderCpp.poll,
      ...ir.sample, ...(needsTime ? [`  float _controlTime = ${timeExpr};`] : []), ...loop,
    ],
  }
}
