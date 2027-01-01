import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NODE_LIBRARY } from '../nodeLibrary'
import { exposableInputsFor, exposedPropertyInputs, normalizeExposedInputs, propertyInputsFor, wiredPropertyIsInert } from '../propertyInputs'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../graphStore'
import { captureWorkspace } from '../workspacePersistence'

function node(id: string, nodeType = 'Juggle'): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    nodeType, label: def.label, category: def.category, properties: { ...def.defaultProperties },
    inputs: def.inputs, outputs: def.outputs,
  } }
}

describe('property input exposure', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useGraphStore.setState({ nodes: [node('juggle')], edges: [], activeGraphId: ROOT_GRAPH_ID,
      graphData: {}, graphs: { root: { id: ROOT_GRAPH_ID, name: 'Main' } }, displayDocuments: {} })
    vi.advanceTimersByTime(500)
    useGraphStore.temporal.getState().clear()
  })
  afterEach(() => { vi.runOnlyPendingTimers(); vi.useRealTimers() })

  it('only offers verified, declared property inputs and preserves their types', () => {
    for (const def of NODE_LIBRARY) {
      // A port some part option adds (a four-channel switch's Level B) is
      // declared in `variantInputs`, and counts exactly as `inputs` do.
      const ports = [...def.inputs, ...(def.variantInputs ?? [])]
      for (const [key, id] of Object.entries(def.propertyInputs ?? {})) {
        expect(def.defaultProperties, `${def.type}.${key}`).toHaveProperty(key)
        expect(ports.filter((port) => port.id === id)).toHaveLength(1)
        expect(propertyInputsFor(def.type).find((port) => port.id === id))
          .toMatchObject({ ...ports.find((port) => port.id === id), propertyKey: key })
      }
    }
    expect(propertyInputsFor('Board')).toEqual([])
    expect(propertyInputsFor('Blend').map((port) => port.propertyKey)).toEqual(['amount'])
    expect(normalizeExposedInputs('Blend', undefined)).toEqual([])
    expect(propertyInputsFor('Juggle').map((port) => port.propertyKey)).toEqual(['speed', 'count', 'palette'])
    expect(normalizeExposedInputs('Juggle', undefined)).toEqual([])
    expect(normalizeExposedInputs('TransportDisplay', undefined)).toEqual(['enabled'])
    expect(propertyInputsFor('PatternMaster').map((port) => port.propertyKey))
      .toEqual(['volume', 'autoChange', 'minTime', 'maxTime', 'transitionSec', 'beatTransitions', 'energyPacing', 'dwellsAndBursts'])
    expect(exposableInputsFor('MatrixOutput').filter((port) => port.kind === 'action').map((port) => port.id))
      .toEqual(['ledToggle', 'brightnessUp', 'brightnessDown'])
    expect(exposableInputsFor('PatternMaster').filter((port) => port.kind === 'action').map((port) => port.id))
      .toEqual(['playPause', 'previous', 'next', 'volumeUp', 'volumeDown', 'ledToggle', 'brightnessUp', 'brightnessDown', 'patternPrevious', 'patternNext'])
    expect(exposableInputsFor('PatternSlideshow').filter((port) => port.kind === 'action').map((port) => port.id))
      .toEqual(['patternPrevious', 'patternNext'])
    expect(exposableInputsFor('PerformanceGenerator').filter((port) => port.kind === 'action').map((port) => port.id))
      .toEqual(['playPause', 'previous', 'next', 'volumeUp', 'volumeDown', 'ledToggle', 'brightnessUp', 'brightnessDown'])
  })

  /*
   * A port that shares its id with a property is the wire for that property:
   * the preview and the sketch both read it wire-then-property. Undeclared, the
   * node drew the port as a row of its own and the property as another, and a
   * wire left the property row editable while nothing read it. Declaring it
   * puts the socket on the property row and locks the row while wired; the
   * node's defaults keep the socket drawn. Colour and palette ports carry the
   * substance a node works on rather than a setting, so they stay rows.
   */
  it('declares every number or switch port that shares its id with a property', () => {
    const undeclared: string[] = []
    for (const def of NODE_LIBRARY) {
      const defaults = def.defaultProperties ?? {}
      const declared = new Set(Object.values(def.propertyInputs ?? {}))
      for (const port of def.inputs) {
        if (port.dataType !== 'float' && port.dataType !== 'bool') continue
        if (port.id in defaults && !declared.has(port.id)) undeclared.push(`${def.type}.${port.id}`)
      }
    }
    expect(undeclared).toEqual([])
    // Clamp's bounds are nearly always typed, so only Value is drawn until asked
    // for; the others are still declared, so their hidden sockets take a drop.
    expect(normalizeExposedInputs('Clamp', undefined)).toEqual(['value'])
    expect(exposableInputsFor('Clamp').map((port) => port.id)).toEqual(['value', 'min', 'max'])
  })

  it('bounds imported visibility data and reveals wired ports without mutating the graph', () => {
    expect(normalizeExposedInputs('Juggle', ['frame', 'speed', 'speed', 'seed', {}, 'count']))
      .toEqual(['speed', 'count'])
    expect(exposedPropertyInputs('Juggle', [], new Set(['paletteIn', 'count'])).map((port) => port.id))
      .toEqual(['count', 'paletteIn'])
  })

  it('exposes and hides inputs without changing saved values or allowing a wired input to hide', () => {
    const store = useGraphStore.getState()
    store.setNodeInputExposed('juggle', 'count', true)
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toEqual(['count'])
    expect(useGraphStore.getState().nodes[0].data.properties.count).toBe(4)
    store.setNodeInputExposed('juggle', 'count', false)
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toEqual([])
    store.setNodeInputExposed('juggle', 'seed', true)
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toEqual([])
    useGraphStore.setState({ nodes: [node('out', 'MatrixOutput')] })
    useGraphStore.getState().setNodeInputExposed('out', 'ledToggle', true)
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toEqual(['ledToggle'])
    useGraphStore.setState({ nodes: [node('juggle')], edges: [] })
    useGraphStore.setState({ edges: [{ id: 'wire', source: 'source', sourceHandle: 'out', target: 'juggle', targetHandle: 'count' }] })
    const before = useGraphStore.getState()
    store.setNodeInputExposed('juggle', 'count', false)
    expect(useGraphStore.getState()).toBe(before)
  })

  // A wired property has one value source: combining two means an explicit
  // mix or select node, not two noodles quietly summing on one socket.
  it('lets the second source replace the first rather than both driving one property', () => {
    const store = useGraphStore.getState()
    store.onConnect({ source: 'a', sourceHandle: 'out', target: 'juggle', targetHandle: 'count' })
    store.onConnect({ source: 'b', sourceHandle: 'out', target: 'juggle', targetHandle: 'count' })
    expect(useGraphStore.getState().edges.map((edge) => edge.source)).toEqual(['b'])
  })

  it('pulls one wire without touching the node’s saved value or its other inputs', () => {
    useGraphStore.setState({ edges: [
      { id: 'count-wire', source: 'src', sourceHandle: 'out', target: 'juggle', targetHandle: 'count' },
      { id: 'speed-wire', source: 'src', sourceHandle: 'out', target: 'juggle', targetHandle: 'speed' },
    ] })
    useGraphStore.getState().disconnectInput('juggle', 'count')
    expect(useGraphStore.getState().edges.map((edge) => edge.id)).toEqual(['speed-wire'])
    expect(useGraphStore.getState().nodes[0].data.properties.count).toBe(4)
    const before = useGraphStore.getState()
    useGraphStore.getState().disconnectInput('juggle', 'count')
    expect(useGraphStore.getState()).toBe(before)
  })

  it('keeps exposure through workspace serialization, load and undo/redo', () => {
    useGraphStore.getState().setNodeInputExposed('juggle', 'count', true)
    vi.advanceTimersByTime(500)
    useGraphStore.temporal.getState().undo()
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toBeUndefined()
    useGraphStore.temporal.getState().redo()
    expect(useGraphStore.getState().nodes[0].data.exposedInputs).toEqual(['count'])
    const saved = JSON.parse(JSON.stringify(captureWorkspace(useGraphStore.getState())))
    useGraphStore.getState().loadGraph(saved.nodes, saved.edges, saved)
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'juggle')?.data.exposedInputs).toEqual(['count'])
  })

  it('edits root-owned display exposure from inside a group without changing the group', () => {
    const groupNode = node('inside')
    useGraphStore.setState({ nodes: [groupNode], activeGraphId: 'group',
      graphData: { root: { nodes: [node('panel', 'TransportDisplay')], edges: [] } } })
    useGraphStore.getState().setNodeInputExposed('panel', 'enabled', false)
    expect(useGraphStore.getState().nodes).toEqual([groupNode])
    expect(useGraphStore.getState().graphData.root.nodes[0].data.exposedInputs).toEqual([])
  })

  it('copies exposure with the node without sharing mutable presentation state', () => {
    useGraphStore.getState().setNodeInputExposed('juggle', 'count', true)
    useGraphStore.getState().copyNode('juggle')
    useGraphStore.getState().pasteNode({ x: 250, y: 0 })
    const copy = useGraphStore.getState().nodes.find((entry) => entry.id !== 'juggle')!
    expect(copy.data.exposedInputs).toEqual(['count'])
    useGraphStore.getState().setNodeInputExposed(copy.id, 'trail', true)
    expect(useGraphStore.getState().nodes.find((entry) => entry.id === 'juggle')?.data.exposedInputs).toEqual(['count'])
  })
})

describe('wiredPropertyIsInert', () => {
  /*
   * A Geometry Field knob belongs to one variant. Wiring a control to `turns`
   * and then switching to golden tiling leaves a real edge that does nothing,
   * and the canvas draws it dark rather than removing it — the variant is a
   * dropdown away from making it live again.
   */
  it('reports a wire into a property the chosen variant does not use', () => {
    expect(wiredPropertyIsInert('GeometryField', 'turns', { formulaType: 'fibonacciSpiral' })).toBe(false)
    expect(wiredPropertyIsInert('GeometryField', 'turns', { formulaType: 'goldenTiling' })).toBe(true)
    expect(wiredPropertyIsInert('GeometryField', 'density', { formulaType: 'goldenTiling' })).toBe(false)
  })

  it('says nothing about a port that is not a property input', () => {
    // Speed is live under every variant; a non-property port and a missing
    // handle are both simply not this rule's business.
    expect(wiredPropertyIsInert('GeometryField', 'speed', { formulaType: 'goldenTiling' })).toBe(false)
    expect(wiredPropertyIsInert('GeometryField', 'field', { formulaType: 'fibonacciSpiral' })).toBe(false)
    expect(wiredPropertyIsInert('GeometryField', null, { formulaType: 'fibonacciSpiral' })).toBe(false)
  })
})
