/*
 * A Web Remote's page design owns its controls: the node's list and ports are
 * read off the document, every edit goes to the document, and wires follow
 * the controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addWebRemoteControl,
  connectWebRemoteControl,
  enterDisplayHistoryScope,
  hasDerivedDisplayPorts,
  leaveDisplayHistoryScope,
  removeWebRemoteControl,
  ROOT_GRAPH_ID,
  updateWebRemoteControl,
  useGraphStore,
  type StudioEdge,
  type StudioNode,
} from '../graphStore'
import { addDisplayScreen, createDisplayDocument, removeDisplayScreen, removeDisplayWidget } from '../displays/displayEditor'
import { createPhoneDocument, patchPhoneControl, phoneDocumentControls } from '../displays/phoneDocument'
import { ownsDesign, panelsNamingDocument, phoneRemoteFor } from '../displays/mountedDisplays'
import type { DisplayDocument } from '../displays/displayDocument'
import { NODE_LIBRARY, libraryDefaults } from '../nodeLibrary'
import { normalizeWebRemoteControls } from '../peripherals/webRemote'
import { useUiStore } from '../uiStore'
import { captureWorkspace } from '../workspacePersistence'

type Workspace = ReturnType<typeof captureWorkspace>

const PANEL_PART = 'st7789v-xpt2046-touch-240x320'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition.inputs, outputs: definition.outputs,
    },
  } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({
  id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle, type: 'glowEdge',
}) as StudioEdge

const store = () => useGraphStore.getState()
const nodeOf = (id: string) => store().nodes.find((entry) => entry.id === id)!
const propsOf = (id: string) => nodeOf(id).data.properties
const remote = () => propsOf('r')
const controls = (id = 'r') => normalizeWebRemoteControls(propsOf(id).controls)
const control = (id: string) => controls().find((entry) => entry.id === id)!
const ports = (id = 'r') => (nodeOf(id).data.outputs as { id: string; label: string }[])
const wires = () => store().edges.map(({ source, sourceHandle, target, targetHandle }) => [source, sourceHandle, target, targetHandle])
const documents = () => store().displayDocuments
const doc = () => documents().r
const setDisplayDocument = (document: DisplayDocument) => store().setDisplayDocument(document)
const createPhoneDesign = (id: string) => store().createPhoneDesign(id)
const removePhoneDesign = (id: string) => store().removePhoneDesign(id)
/** Close the undo burst, so the next edit is a step of its own. */
const settle = () => vi.advanceTimersByTime(500)
const steps = () => { settle(); return useGraphStore.temporal.getState().pastStates.length }
const undo = () => { settle(); useGraphStore.temporal.getState().undo() }
const redo = () => useGraphStore.temporal.getState().redo()
const save = (): Workspace => structuredClone(captureWorkspace(store()))
const reload = (saved: Workspace) => {
  store().loadGraph(saved.nodes, saved.edges, saved)
  return { documents, control }
}
const copy = () => store().nodes.find((entry) => entry.data.nodeType === 'WebRemoteInput' && entry.id !== 'r')!

const LEVEL = { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 1, step: 0.01 } }
const ON = { id: 'on', type: 'Toggle', label: 'On', properties: {} }

function load(nodes: StudioNode[], edges: StudioEdge[] = [], displayDocuments = {}) {
  store().loadGraph(nodes, edges, { displayDocuments } as never)
  useGraphStore.temporal.getState().clear()
}

let before: ReturnType<typeof wires>

describe('a Web Remote page design', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useGraphStore.setState({
      activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, graphData: {},
    })
    load([
      node('r', 'WebRemoteInput', { controls: [LEVEL, ON] }),
      node('out', 'MatrixOutput'), node('lit', 'MatrixOutput', { enabled: true }), node('correct', 'Gamma'),
    ], [edge('r', 'remote:level', 'out', 'brightness')])
    before = wires()
  })

  afterEach(() => {
    settle()
    vi.useRealTimers()
  })

  it('designs a page in one undo step and keeps every wire', () => {
    createPhoneDesign('r')
    expect(remote().displayId).toBe('r')
    expect(wires()).toEqual(before)
    expect(doc()).toMatchObject({ surface: 'phone' })
    expect(doc().widgets.every((widget) => widget.bounds === undefined)).toBe(true)
    expect(steps()).toBe(1)
    undo()
    expect(documents()).toEqual({})
    expect(remote().displayId).toBeUndefined()
  })

  it('projects designer edits onto the node and drops a removed control\'s wire', () => {
    createPhoneDesign('r')
    setDisplayDocument(patchPhoneControl(doc(), 'level', { label: 'Glow' }))
    expect(controls()[0].label).toBe('Glow')
    expect(ports()[0]).toMatchObject({ id: 'remote:level', label: 'Glow' })
    expect(wires()).toEqual(before)
    setDisplayDocument(removeDisplayWidget(doc(), 'level'))
    expect(wires()).toEqual([])
    expect(ports().map((port) => port.id)).not.toContain('remote:level')
  })

  it('sends node edits to the document first', () => {
    createPhoneDesign('r')
    updateWebRemoteControl('r', 'level', { properties: { max: 5 } })
    expect(doc().widgets.find((widget) => widget.id === 'level')?.properties.max).toBe(5)
    expect(controls()).toEqual(phoneDocumentControls(doc()))
    expect(wires()).toEqual(before)
    expect(addWebRemoteControl('r', 'Dial')).toBe('dial')
    expect(doc().widgets.map((widget) => widget.id)).toEqual(['level', 'on', 'dial'])
    settle()
    removeWebRemoteControl('r', 'level')
    expect(doc().widgets.map((widget) => widget.id)).toEqual(['on', 'dial'])
    expect(controls()).toEqual(phoneDocumentControls(doc()))
    expect(wires()).toEqual([])
    undo()
    expect([controls().length, doc().widgets.length, wires().length]).toEqual([3, 3, 1])
  })

  it('adds no undo step for an edit that changes nothing', () => {
    createPhoneDesign('r')
    updateWebRemoteControl('r', 'level', { properties: { max: 5 } })
    const count = steps()
    const held = nodeOf('r')
    updateWebRemoteControl('r', 'level', { label: 'Level', properties: { max: 5 } })
    updateWebRemoteControl('r', 'gone', { label: 'x' })
    removeWebRemoteControl('r', 'gone')
    createPhoneDesign('r')
    expect(steps()).toBe(count)
    expect(nodeOf('r')).toBe(held)
  })

  it('edits the design from inside a pattern group', () => {
    createPhoneDesign('r')
    const s = store()
    useGraphStore.setState({
      activeGraphId: 'g', graphs: { ...s.graphs, g: { id: 'g', name: 'G' } },
      graphData: { [ROOT_GRAPH_ID]: { nodes: s.nodes, edges: s.edges } }, nodes: [], edges: [],
    })
    updateWebRemoteControl('r', 'level', { label: 'Glow' })
    const root = store().graphData[ROOT_GRAPH_ID]
    expect(doc().widgets[0].label).toBe('Glow')
    expect(root.nodes.find((entry) => entry.id === 'r')!.data.properties.controls).toEqual(phoneDocumentControls(doc()))
    expect(root.edges).toHaveLength(1)
  })

  it('undoes a dropped wire, its control and its widget together', () => {
    createPhoneDesign('r')
    settle()
    expect(connectWebRemoteControl('r', 'correct', 'gamma').ok).toBe(true)
    expect(controls()).toHaveLength(3)
    expect(doc().widgets.at(-1)?.properties.initial).toBe(controls().at(-1)?.properties.initial)
    undo()
    expect([controls().length, doc().widgets.length, wires().length]).toEqual([2, 2, 1])
    redo()
    expect([controls().length, doc().widgets.length, wires().length]).toEqual([3, 3, 2])
  })

  it('keeps a wired start through the next projection, on connect and on load', () => {
    createPhoneDesign('r')
    store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
    setDisplayDocument(doc())
    expect(control('on').properties.initial).toBe(true)

    const saved = save()
    for (const widget of saved.displayDocuments!.r.widgets) delete widget.properties.initial
    for (const entry of saved.nodes.find(({ id }) => id === 'r')!.data.properties.controls as typeof ON[]) {
      Reflect.deleteProperty(entry.properties, 'initial')
    }
    expect(reload(saved).control('on').properties.initial).toBe(true)
    setDisplayDocument(doc())
    expect(control('on').properties.initial).toBe(true)
  })

  it('leaves a start the design already has', () => {
    createPhoneDesign('r')
    updateWebRemoteControl('r', 'on', { properties: { initial: false } })
    store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
    expect(reload(save()).control('on').properties.initial).toBe(false)
  })

  it('saves, loads, duplicates, deletes and removes a design', () => {
    createPhoneDesign('r')
    const kept = documents()
    expect(reload(save()).documents()).toEqual(kept)
    expect(wires()).toEqual(before)
    store().duplicateNode('r')
    expect(Object.keys(documents())).toHaveLength(2)
    expect(copy().data.properties.displayId).not.toBe('r')
    expect(controls(copy().id)).toEqual(controls())
    store().removeNodeCompletely(copy().id)
    expect(Object.keys(documents())).toEqual(['r'])
    settle()
    removePhoneDesign('r')
    expect(documents()).toEqual({})
    expect(remote()).not.toHaveProperty('displayId')
    expect(controls()).toHaveLength(2)
    expect(wires()).toEqual(before)
    undo()
    expect(documents()).toEqual(kept)
    expect(remote().displayId).toBe('r')
  })

  it.each([
    ['the canvas menu', () => store().deleteNode('r')],
    ['the Delete key', () => store().onNodesChange([{ type: 'remove', id: 'r' }])],
  ])('takes the design with a remote deleted by %s, and undo returns both', (_how, remove) => {
    createPhoneDesign('r')
    settle()
    remove()
    expect(documents()).toEqual({})
    undo()
    expect(Object.keys(documents())).toEqual(['r'])
    expect(remote().displayId).toBe('r')
    expect(wires()).toEqual(before)
  })

  it('copies the design with a selection and with a paste', () => {
    createPhoneDesign('r')
    store().copyNode('r')
    store().pasteNode({ x: 200, y: 0 })
    expect(documents()[copy().id]).toEqual({ ...doc(), displayId: copy().id })
    store().removeNodeCompletely(copy().id)
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((entry) => ({ ...entry, selected: entry.id === 'r' })) }))
    store().duplicateSelection()
    expect(copy().data.properties.displayId).toBe(copy().id)
    expect(documents()[copy().id]).toEqual({ ...doc(), displayId: copy().id })
  })

  it('keeps wires when a screen holding wired controls is removed', () => {
    createPhoneDesign('r')
    const two = addDisplayScreen(doc()).document
    const second = two.screens[1].id
    setDisplayDocument({
      ...two,
      widgets: two.widgets.map((widget) => (
        { ...widget, screenId: second, bounds: { x: 0, y: widget.id === 'level' ? 0 : 80, width: 200, height: 56 } })),
    })
    expect(doc().widgets.every((widget) => widget.screenId === second)).toBe(true)
    setDisplayDocument(removeDisplayScreen(doc(), second, ['level']))
    expect(controls().map((entry) => entry.id)).toEqual(['level'])
    expect(doc().widgets[0].bounds).toBeUndefined()
    expect(wires()).toEqual(before)
  })

  it('brings a removed control\'s wire back when the designer undoes it', () => {
    createPhoneDesign('r')
    enterDisplayHistoryScope('r')
    setDisplayDocument(removeDisplayWidget(doc(), 'level'))
    settle()
    leaveDisplayHistoryScope('r')
    expect(wires()).toEqual([])
    enterDisplayHistoryScope('r')
    undo()
    expect(controls()).toHaveLength(2)
    expect(wires()).toEqual(before)
    leaveDisplayHistoryScope('r')
  })

  it('never offers a phone design to a panel or the reverse', () => {
    const panel = node('tft', 'TransportDisplay', { partId: PANEL_PART, displayId: 'tft' })
    const panelDesign = createDisplayDocument('tft', 240, 320)
    // The same size as the glass, so only the surface can refuse it.
    const phone = { ...createPhoneDocument('r', []), designSize: { width: 240, height: 320 } }
    load([node('r', 'WebRemoteInput', { controls: [LEVEL, ON], displayId: 'r' }), panel], [], { tft: panelDesign, r: phone })
    useGraphStore.setState({ displayDocuments: { tft: panelDesign, r: phone } })
    const held = store()
    store().adoptScreenDesign('tft', 'r')
    expect(store().nodes).toBe(held.nodes)
    expect(documents()).toBe(held.displayDocuments)

    // Each naming the other's design, as an edited file could.
    const inputs = NODE_LIBRARY.find((entry) => entry.type === 'TransportDisplay')!.inputs
    load([
      node('r', 'WebRemoteInput', { controls: [LEVEL, ON], displayId: 'tft' }),
      node('tft', 'TransportDisplay', { partId: PANEL_PART, displayId: 'r' }),
    ], [], { tft: panelDesign, r: createPhoneDocument('r', normalizeWebRemoteControls([LEVEL])) })
    expect(remote()).not.toHaveProperty('displayId')
    expect(controls()).toHaveLength(2)
    expect(propsOf('tft').displayId).toBe('')
    expect((nodeOf('tft').data.inputs as unknown[])).toHaveLength(inputs.length)
    expect(documents()).toEqual({})
  })

  it('answers who owns a design', () => {
    createPhoneDesign('r')
    const panel = node('tft', 'TransportDisplay', { displayId: 'r' })
    expect(ownsDesign(nodeOf('r'), doc())).toBe(true)
    expect(ownsDesign(panel, doc())).toBe(false)
    expect(ownsDesign(panel, createDisplayDocument('r', 240, 320))).toBe(true)
    expect(ownsDesign(nodeOf('r'), createDisplayDocument('r', 240, 320))).toBe(false)
    expect(phoneRemoteFor('r', store().nodes)).toBe(nodeOf('r'))
    expect(phoneRemoteFor('', store().nodes)).toBeNull()
    expect(phoneRemoteFor('other', store().nodes)).toBeNull()
    expect(panelsNamingDocument('r', store().nodes)).toEqual([nodeOf('r')])
    expect(hasDerivedDisplayPorts('WebRemoteInput')).toBe(true)
  })

  it('makes no ninth design and says why, nor one for a remote in a group', async () => {
    const others = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`d${i}`, createDisplayDocument(`d${i}`, 240, 320)]))
    useGraphStore.setState({ displayDocuments: others })
    const setStatus = vi.spyOn(useUiStore.getState(), 'setStatus')
    createPhoneDesign('r')
    expect(documents()).toBe(others)
    expect(remote()).not.toHaveProperty('displayId')
    await Promise.resolve()
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining('8 screen designs'), 'info')
    setStatus.mockRestore()

    useGraphStore.setState({
      displayDocuments: {}, activeGraphId: 'g', graphData: { [ROOT_GRAPH_ID]: { nodes: [], edges: [] } },
    })
    createPhoneDesign('r')
    expect(documents()).toEqual({})
  })

  it('leaves a remote without a design alone when a screen design changes', () => {
    const held = nodeOf('r')
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, node('tft', 'TransportDisplay', { partId: PANEL_PART })] }))
    store().createScreenDesignForPanel('tft')
    setDisplayDocument({ ...documents().tft, gridSize: 4 })
    expect(nodeOf('r')).toBe(held)
    expect(wires()).toEqual(before)
  })
})
