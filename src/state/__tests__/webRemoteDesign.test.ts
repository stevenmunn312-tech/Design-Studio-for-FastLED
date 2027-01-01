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
import {
  addDisplayScreen, addDisplayWidget, createDisplayDocument, removeDisplayScreen, removeDisplayWidget,
} from '../displays/displayEditor'
import { createPhoneDocument, patchPhoneControl, phoneDocumentControls } from '../displays/phoneDocument'
import { phoneLiveInputs, phoneLiveItems } from '../displays/phoneLive'
import { ownsDesign, panelsNamingDocument, phoneRemoteFor } from '../displays/mountedDisplays'
import type { DisplayDocument } from '../displays/displayDocument'
import { NODE_LIBRARY, libraryDefaults } from '../nodeLibrary'
import { normalizeWebRemoteControls } from '../peripherals/webRemote'
import { useUiStore } from '../uiStore'
import {
  publishPhoneLive, readPhoneLive, readWebRemoteControl, resetWebRemoteRuntime, writeWebRemoteControl,
} from '../peripherals/webRemoteRuntime'
import { captureWorkspace } from '../workspacePersistence'
import { generateCpp } from '../../codegen/cppGenerator'
import { buildProjectSnapshot, parseProjectFile, serializeProject } from '../../utils/projectFileIO'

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

/** Panels each naming a design of their own. */
function panelDesigns(count: number) {
  const ids = Array.from({ length: count }, (_, i) => `d${i}`)
  return {
    nodes: ids.map((id) => node(id, 'TransportDisplay', { partId: PANEL_PART, displayId: id })),
    documents: Object.fromEntries(ids.map((id) => [id, createDisplayDocument(id, 240, 320)])),
  }
}

/** No node names a design that is gone, and no phone page is left unnamed. */
function expectWhole() {
  const named = store().nodes.map((entry) => String(entry.data.properties.displayId ?? '')).filter(Boolean)
  expect(Object.keys(documents()).sort()).toEqual([...named].sort())
  for (const entry of store().nodes) {
    const page = documents()[String(entry.data.properties.displayId ?? '')]
    if (entry.data.nodeType !== 'WebRemoteInput') continue
    if (page) expect(controls(entry.id)).toEqual(phoneDocumentControls(page))
    // Its inputs and live items are the page's, and every wire in has its input.
    const wired = new Set(store().edges.filter(({ target }) => target === entry.id).map((wire) => wire.targetHandle!))
    const inputs = (entry.data.inputs as { id: string }[]).map((port) => port.id)
    expect(inputs.sort()).toEqual((page ? phoneLiveInputs(page) : []).map((port) => port.id).sort())
    expect(entry.data.properties.phoneLive).toEqual(page ? phoneLiveItems(page, wired) : undefined)
    for (const handle of wired) expect(inputs).toContain(handle)
  }
  const inputs = store().edges.map((entry) => `${entry.target}:${entry.targetHandle}`)
  expect(new Set(inputs).size).toBe(inputs.length)
}

const visits: [string, () => Promise<void>][] = [
  ['a designer', async () => {
    enterDisplayHistoryScope('elsewhere')
    leaveDisplayHistoryScope('elsewhere')
  }],
  ['a group', async () => {
    const temporal = useGraphStore.temporal.getState()
    settle()
    temporal.pause()
    useGraphStore.setState((s) => ({
      graphs: { ...s.graphs, g: { id: 'g', name: 'G' } }, graphData: { ...s.graphData, g: { nodes: [], edges: [] } },
    }))
    temporal.resume()
    store().enterGraph('g')
    await Promise.resolve()
    store().enterGraph(ROOT_GRAPH_ID)
    await Promise.resolve()
    expect(store().activeGraphId).toBe(ROOT_GRAPH_ID)
  }],
]

/** Change the page in its own designer. */
function design(change: (page: DisplayDocument) => DisplayDocument) {
  enterDisplayHistoryScope('r')
  setDisplayDocument(change(doc()))
  settle()
  leaveDisplayHistoryScope('r')
}

const place = (page: DisplayDocument, id: string, y: number, more = {}): DisplayDocument => ({
  ...page,
  widgets: page.widgets.map((widget) => (
    widget.id === id ? { ...widget, bounds: { x: 0, y, width: 200, height: 56 }, screenId: page.screens[0].id, ...more } : widget)),
})
const widgetOf = (id: string) => doc().widgets.find((widget) => widget.id === id)
const removeLevel = () => { settle(); removeWebRemoteControl('r', 'level'); settle() }
/** Everything a step on a designed remote holds. */
const state = () => structuredClone({ page: doc(), node: propsOf('r'), ports: ports(), inputs: nodeOf('r').data.inputs, wires: wires().sort() })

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
    setDisplayDocument(patchPhoneControl(doc(), 'level', { label: 'Glow' }))
    expect(control('on').properties.initial).toBe(true)

    const saved = save()
    for (const widget of saved.displayDocuments!.r.widgets) delete widget.properties.initial
    for (const entry of saved.nodes.find(({ id }) => id === 'r')!.data.properties.controls as typeof ON[]) {
      Reflect.deleteProperty(entry.properties, 'initial')
    }
    expect(reload(saved).control('on').properties.initial).toBe(true)
    setDisplayDocument(patchPhoneControl(doc(), 'level', { label: 'Shine' }))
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
    const others = panelDesigns(8)
    useGraphStore.setState((s) => ({ nodes: [...s.nodes, ...others.nodes], displayDocuments: others.documents }))
    const setStatus = vi.spyOn(useUiStore.getState(), 'setStatus')
    createPhoneDesign('r')
    expect(documents()).toBe(others.documents)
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

  describe.each(visits)('after a visit to %s', (_where, visit) => {
    const potWire = ['correct', 'frame', 'out', 'brightness']

    it('undoes a wire that replaced another without leaving both', async () => {
      load(store().nodes, [edge('correct', 'frame', 'out', 'brightness')])
      createPhoneDesign('r')
      settle()
      store().onConnect({ source: 'r', sourceHandle: 'remote:level', target: 'out', targetHandle: 'brightness' })
      expect(wires()).toEqual(before)
      await visit()
      undo()
      expect(wires()).toEqual([potWire])
      expectWhole()
      redo()
      expect(wires()).toEqual(before)
      expectWhole()
    })

    it('undoes a deleted wire', async () => {
      createPhoneDesign('r')
      settle()
      store().onEdgesChange([{ type: 'remove', id: store().edges[0].id }])
      expect(wires()).toEqual([])
      await visit()
      undo()
      expect(wires()).toEqual(before)
      redo()
      expect(wires()).toEqual([])
      expectWhole()
    })

    it.each([
      ['removing a page', () => removePhoneDesign('r')],
      ['deleting a designed remote', () => store().deleteNode('r')],
    ])('undoes and redoes %s', async (_what, remove) => {
      createPhoneDesign('r')
      updateWebRemoteControl('r', 'level', { label: 'Glow' })
      const page = doc()
      settle()
      remove()
      await visit()
      undo()
      expect(remote().displayId).toBe('r')
      expect(doc()).toEqual(page)
      expect(wires()).toEqual(before)
      expectWhole()
      await visit()
      redo()
      expect(documents()).toEqual({})
      expectWhole()
      undo()
      expect(doc()).toEqual(page)
      expectWhole()
    })

    it('undoes making a page, and brings back each of two pages', async () => {
      createPhoneDesign('r')
      updateWebRemoteControl('r', 'level', { label: 'First' })
      settle()
      removePhoneDesign('r')
      settle()
      updateWebRemoteControl('r', 'level', { label: 'List' })
      settle()
      createPhoneDesign('r')
      settle()
      updateWebRemoteControl('r', 'level', { label: 'Second' })
      await visit()
      undo()
      expectWhole()
      undo()
      expect(remote()).not.toHaveProperty('displayId')
      expect(controls()[0].label).toBe('List')
      expectWhole()
      undo()
      undo()
      expect(doc().widgets[0].label).toBe('First')
      expect(wires()).toEqual(before)
      expectWhole()
    })

    it('undoes and redoes every edit made on the node as it would without the visit', async () => {
      createPhoneDesign('r')
      setDisplayDocument(place(doc(), 'level', 0))
      const edits = [
        () => addWebRemoteControl('r', 'Dial'),
        () => updateWebRemoteControl('r', 'level', { label: 'Glow' }),
        () => updateWebRemoteControl('r', 'level', { properties: { max: 5 } }),
        () => connectWebRemoteControl('r', 'correct', 'gamma'),
        () => store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' }),
        () => removeWebRemoteControl('r', 'level'),
        () => removeWebRemoteControl('r', 'dial'),
        () => addWebRemoteControl('r', 'Dial'),
      ]
      const states = [state()]
      for (const edit of edits) {
        const count = steps()
        edit()
        if (steps() > count) states.push(state())
      }
      expect(states.length).toBeGreaterThanOrEqual(edits.length)
      await visit()
      for (const held of states.slice(0, -1).reverse()) {
        undo()
        expect(state()).toEqual(held)
        expectWhole()
      }
      await visit()
      for (const held of states.slice(1)) {
        redo()
        expect(state()).toEqual(held)
        expectWhole()
      }
    })

    it('redoes a wire with the start it gave its control', async () => {
      createPhoneDesign('r')
      settle()
      store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
      expect(control('on').properties.initial).toBe(true)
      undo()
      expect(control('on').properties.initial).toBeUndefined()
      await visit()
      redo()
      expect(wires()).toHaveLength(2)
      expect(control('on').properties.initial).toBe(true)
      expectWhole()
    })
  })

  describe('after its designer changed the page', () => {
    beforeEach(() => {
      createPhoneDesign('r')
      setDisplayDocument(place(place(doc(), 'level', 0), 'on', 80))
      settle()
      updateWebRemoteControl('r', 'level', { label: 'Glow', properties: { max: 5 } })
    })

    it('brings a removed control back where it was, with its wire, and keeps the visit', () => {
      const held = widgetOf('level')
      removeLevel()
      design((page) => patchPhoneControl(place(page, 'on', 160), 'on', { label: 'Power' }))
      undo()
      expect(widgetOf('level')).toEqual(held)
      expect(widgetOf('on')).toMatchObject({ label: 'Power', bounds: { y: 160 } })
      expect(controls().map((entry) => entry.id)).toEqual(['level', 'on'])
      expect(wires()).toEqual(before)
      expectWhole()
      redo()
      expect(controls()).toMatchObject([{ id: 'on', label: 'Power' }])
      expect(wires()).toEqual([])
      expectWhole()
      undo()
      expect(widgetOf('level')).toEqual(held)
      design((page) => place(page, 'on', 240))
      redo()
      expect(controls().map((entry) => entry.id)).toEqual(['on'])
      expect(widgetOf('on')).toMatchObject({ bounds: { y: 240 } })
      expect(wires()).toEqual([])
      expectWhole()
    })

    it.each<[string, () => void, (page: DisplayDocument) => DisplayDocument]>([
      ['another control has its place', () => {}, (page) => place(page, 'on', 0)],
      ['its screen is gone', () => {
        const { document, screenId } = addDisplayScreen(doc())
        setDisplayDocument(place(document, 'level', 0, { screenId }))
      }, (page) => removeDisplayScreen(page, page.screens[1].id)],
      ['the page is shorter', () => setDisplayDocument(
        place({ ...doc(), designSize: { width: 360, height: 1024 } }, 'level', 900)),
      (page) => ({ ...page, designSize: { width: 360, height: 640 } })],
    ])('brings a removed control back unplaced when %s', (_why, prepare, change) => {
      settle()
      prepare()
      removeLevel()
      design(change)
      const page = doc()
      undo()
      expect(widgetOf('level')).toEqual({
        id: 'level', type: 'Slider', label: 'Glow', properties: expect.objectContaining({ max: 5 }),
      })
      expect({ ...doc(), widgets: doc().widgets.filter((widget) => widget.id !== 'level') }).toEqual(page)
      expect(wires()).toEqual(before)
      expectWhole()
    })

    it.each([[true], [false]])('brings a control back in its container only while that is there (%s)', (there) => {
      settle()
      const box = addDisplayWidget(doc(), 'Container')
      setDisplayDocument({
        ...box,
        widgets: [
          ...box.widgets.filter((widget) => widget.id !== 'level').map((widget) => (
            widget.type === 'Container' ? { ...widget, bounds: { x: 0, y: 200, width: 360, height: 200 } } : widget)),
          { ...widgetOf('level')!, bounds: { x: 40, y: 260, width: 200, height: 56 },
            parentId: box.widgets.find((widget) => widget.type === 'Container')!.id },
        ],
      })
      const held = widgetOf('level')!
      expect(held.parentId).toBeDefined()
      removeLevel()
      design((page) => (there ? place(page, 'on', 0) : removeDisplayWidget(page, held.parentId!)))
      undo()
      expect(widgetOf('level')).toMatchObject({ bounds: held.bounds })
      expect(widgetOf('level')!.parentId).toBe(there ? held.parentId : undefined)
      expectWhole()
    })

    it.each<[string, (page: DisplayDocument) => DisplayDocument]>([
      ['32 controls', (page) => ({
        ...page,
        widgets: [...page.widgets, ...Array.from({ length: 31 }, (_, i) => (
          { id: `b${i}`, type: 'Button' as const, label: `B${i}`, properties: {} }))],
      })],
      ['64 widgets', (page) => ({
        ...page,
        widgets: [...page.widgets, ...Array.from({ length: 63 }, (_, i) => (
          { id: `t${i}`, type: 'Text' as const, label: `T${i}`, properties: {} }))],
      })],
    ])('brings back neither control nor wire past %s', (_limit, fill) => {
      removeLevel()
      design(fill)
      const page = doc()
      undo()
      expect(doc()).toEqual(page)
      expect(wires()).toEqual([])
      expectWhole()
    })

    it('never gives an old wire to a new control that took its id', () => {
      settle()
      addWebRemoteControl('r', 'Dial')
      settle()
      store().onConnect({ source: 'r', sourceHandle: 'remote:dial', target: 'lit', targetHandle: 'brightness' })
      settle()
      removeWebRemoteControl('r', 'dial')
      design((page) => ({ ...page, widgets: [...page.widgets, { id: 'dial', type: 'Dial', label: 'New', properties: {} }] }))
      undo()
      expect(control('dial').label).toBe('New')
      expect(wires()).toEqual(before)
      undo()
      undo()
      expect(control('dial').label).toBe('New')
      expectWhole()
    })

    it('leaves out a control the visit removed, and undoes one added before it', () => {
      settle()
      addWebRemoteControl('r', 'Dial')
      design((page) => removeDisplayWidget(page, 'on'))
      undo()
      expect(controls().map((entry) => entry.id)).toEqual(['level'])
      expectWhole()
      redo()
      expect(controls().map((entry) => entry.id)).toEqual(['level', 'dial'])
      expectWhole()
    })

    it('brings each control of a run back from its own step', () => {
      settle()
      addWebRemoteControl('r', 'Dial')
      settle()
      updateWebRemoteControl('r', 'dial', { label: 'First' })
      settle()
      removeWebRemoteControl('r', 'dial')
      settle()
      addWebRemoteControl('r', 'Dial')
      design((page) => place(page, 'on', 160))
      undo()
      expect(controls()).toHaveLength(2)
      undo()
      expect(control('dial').label).toBe('First')
      undo()
      undo()
      expect(controls()).toHaveLength(2)
      expectWhole()
    })

    it('redoes a wire with the start it gave its control', () => {
      settle()
      store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
      undo()
      design((page) => place(page, 'on', 160))
      redo()
      expect(wires()).toHaveLength(2)
      expect(control('on').properties.initial).toBe(true)
      expectWhole()
    })
  })

  it('holds together through random edits, visits, undo and redo', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      let roll = seed
      const pick = (count: number) => {
        roll = (Math.imul(roll, 1103515245) + 12345) >>> 0
        return (roll >>> 8) % count
      }
      load([
        node('r', 'WebRemoteInput', { controls: [LEVEL, ON] }),
        node('out', 'MatrixOutput'), node('lit', 'MatrixOutput', { enabled: true }), node('correct', 'Gamma'),
        node('math', 'Math'), node('words', 'FormatNumber'), node('clock', 'RTCInput'),
      ], [edge('r', 'remote:level', 'out', 'brightness')])
      const some = () => controls()[pick(controls().length)]?.id
      const past = () => useGraphStore.temporal.getState().pastStates.length
      /** What each step holds, by its place in the stack, while no visit has changed the page since. */
      let held: string[] = []
      const now = () => JSON.stringify(state())
      const redesign = (change: (page: DisplayDocument) => DisplayDocument) => {
        if (!doc()) return
        const was = now()
        design(change)
        if (now() !== was) held = []
      }
      const edits: (() => unknown)[] = [
        () => addWebRemoteControl('r', (['Dial', 'Toggle', 'Slider', 'Text Entry'] as const)[pick(4)]),
        () => some() && removeWebRemoteControl('r', some()),
        () => some() && removeWebRemoteControl('r', some()),
        () => some() && updateWebRemoteControl('r', some(), { label: `L${pick(9)}` }),
        () => some() && updateWebRemoteControl('r', some(), { properties: { max: 2 + pick(5) } }),
        () => {
          const from = controls()[pick(controls().length)]
          if (!from || from.type === 'Text Entry') return
          store().onConnect({
            source: 'r', sourceHandle: `remote:${from.id}`, target: (['out', 'lit'] as const)[pick(2)],
            targetHandle: from.type === 'Toggle' ? 'enabled' : 'brightness',
          })
        },
        () => store().onConnect({ source: 'correct', sourceHandle: 'frame', target: 'out', targetHandle: 'brightness' }),
        () => store().edges[0] && store().onEdgesChange([{ type: 'remove', id: store().edges[pick(store().edges.length)].id }]),
        () => createPhoneDesign('r'),
        () => createPhoneDesign('r'),
        () => {
          const inputs = nodeOf('r').data.inputs as { id: string; dataType: string }[]
          const into = inputs[pick(inputs.length || 1)]
          if (!into) return
          const [source, sourceHandle] = into.dataType === 'display' ? ['clock', 'display']
            : into.dataType === 'string' ? ['words', 'text'] : ['math', 'result']
          store().onConnect({ source, sourceHandle, target: 'r', targetHandle: into.id })
        },
        () => pick(3) === 0 && removePhoneDesign('r'),
      ]
      const turns: (() => unknown)[] = [
        visits[0][1], visits[1][1], undo, undo, undo, redo, redo,
        () => redesign((page) => (some() ? place(page, some(), 80 * pick(4)) : page)),
        () => redesign((page) => (some() ? removeDisplayWidget(page, some()) : page)),
        () => redesign((page) => addDisplayWidget(page, (['Dial', 'Text', 'Container', 'Toggle'] as const)[pick(4)])),
        () => redesign((page) => addDisplayWidget(page, (['Numeric Readout', 'Marquee', 'Pattern Browser'] as const)[pick(3)])),
        () => redesign((page) => {
          const at = pick(page.widgets.length || 1)
          return page.widgets[at] ? removeDisplayWidget(page, page.widgets[at].id) : page
        }),
        () => redesign((page) => ({
          ...page,
          widgets: page.widgets.map((widget) => (widget.type === 'Text' || widget.type === 'Numeric Readout'
            ? { ...widget, properties: { ...widget.properties, source: ['graph', widget.type === 'Text' ? 'time' : 'hour'][pick(2)] } }
            : widget)),
        })),
        () => redesign((page) => (page.screens.length > 1
          ? removeDisplayScreen(page, page.screens[1].id) : addDisplayScreen(page).document)),
        () => {
          if (!doc()) return
          const was = now()
          enterDisplayHistoryScope('r')
          if (pick(3) > 0) undo()
          else redo()
          leaveDisplayHistoryScope('r')
          if (now() !== was) held = []
        },
      ]
      held[past()] = now()
      for (let step = 0; step < 40; step++) {
        const editing = pick(2) === 0
        const count = steps()
        await (editing ? edits[pick(edits.length)] : turns[pick(turns.length)])()
        const at = steps()
        const where = `seed ${seed}, step ${step}`
        if (editing) {
          if (at !== count) held.length = at
          held[at] = now()
        } else {
          if (held[at] !== undefined) expect(now(), where).toBe(held[at])
          held[at] = now()
        }
        expectWhole()
        const published = new Set(ports().map((port) => port.id))
        for (const { id } of controls()) expect(published, where).toContain(`remote:${id}`)
        for (const wire of store().edges) {
          if (wire.source === 'r') expect(published, where).toContain(wire.sourceHandle)
          if (wire.source === 'r' && wire.target === 'lit' && wire.targetHandle === 'enabled') {
            expect(control(wire.sourceHandle!.slice('remote:'.length)).properties.initial, where).toBeDefined()
          }
        }
      }
    }
  })

  it('undoes making a page after its designer changed it, with the list and wires it had', () => {
    createPhoneDesign('r')
    enterDisplayHistoryScope('r')
    setDisplayDocument(removeDisplayWidget(doc(), 'level'))
    leaveDisplayHistoryScope('r')
    expect(wires()).toEqual([])
    undo()
    expect(remote()).not.toHaveProperty('displayId')
    expect(controls().map((entry) => entry.id)).toEqual(['level', 'on'])
    expect(wires()).toEqual(before)
    expectWhole()
    redo()
    expect(controls().map((entry) => entry.id)).toEqual(['on'])
    expect(wires()).toEqual([])
    expectWhole()
  })

  it('keeps wires drawn between two designer visits when the designer undoes', () => {
    createPhoneDesign('r')
    enterDisplayHistoryScope('r')
    setDisplayDocument(removeDisplayWidget(doc(), 'level'))
    leaveDisplayHistoryScope('r')
    store().onConnect({ source: 'correct', sourceHandle: 'frame', target: 'out', targetHandle: 'brightness' })
    store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
    const drawn = wires()
    enterDisplayHistoryScope('r')
    undo()
    expect(controls()).toHaveLength(2)
    expect(wires()).toEqual(drawn)
    leaveDisplayHistoryScope('r')
  })

  it('keeps the start of a wire drawn between two designer visits when the designer undoes', () => {
    createPhoneDesign('r')
    design((page) => place(page, 'on', 0))
    store().onConnect({ source: 'r', sourceHandle: 'remote:on', target: 'lit', targetHandle: 'enabled' })
    settle()
    enterDisplayHistoryScope('r')
    undo()
    leaveDisplayHistoryScope('r')
    expect(widgetOf('on')!.bounds).toBeUndefined()
    expect(wires()).toHaveLength(2)
    expect(control('on').properties.initial).toBe(true)
    expectWhole()
  })

  it('adds no undo step for a document written unchanged, and still writes a new one', () => {
    createPhoneDesign('r')
    const count = steps()
    const held = documents()
    setDisplayDocument(structuredClone(doc()))
    expect(documents()).toBe(held)
    expect(steps()).toBe(count)
    setDisplayDocument(createDisplayDocument('new', 240, 320))
    expect(documents()).toHaveProperty('new')
    expect(steps()).toBe(count + 1)
    const panel = documents().new
    setDisplayDocument(structuredClone(panel))
    expect(documents().new).toBe(panel)
    expect(steps()).toBe(count + 1)
  })

  it('copies a remote without its page once a project has eight designs, and says so', async () => {
    const others = panelDesigns(6)
    load([...store().nodes, ...others.nodes], store().edges, others.documents)
    createPhoneDesign('r')
    const setStatus = vi.spyOn(useUiStore.getState(), 'setStatus')
    const remotes = () => store().nodes.filter((entry) => entry.data.nodeType === 'WebRemoteInput' && entry.id !== 'r')

    // Room for one more: the first copy takes it, the rest are lists.
    store().duplicateNode('r')
    await Promise.resolve()
    expect(setStatus).not.toHaveBeenCalled()
    const copyId = copy().id
    store().duplicateNode('r')
    await Promise.resolve()
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining('8 screen designs'), 'info')
    expect(Object.keys(documents())).toHaveLength(8)
    const list = remotes().find((entry) => entry.id !== copyId)!
    expect(list.data.properties).not.toHaveProperty('displayId')
    expect(controls(list.id)).toEqual(controls())
    const kept = documents()
    expect(reload(save()).documents()).toEqual(kept)

    // Within one paste and one selection as well.
    store().removeNodeCompletely(copyId)
    store().removeNodeCompletely(list.id)
    useGraphStore.setState((s) => ({
      nodes: [...s.nodes, node('r2', 'WebRemoteInput', { controls: [LEVEL], displayId: 'r' })]
        .map((entry) => ({ ...entry, selected: entry.data.nodeType === 'WebRemoteInput' })),
    }))
    const base = Object.keys(documents()).length
    store().copySelection()
    store().pasteNode({ x: 0, y: 0 })
    expect(Object.keys(documents())).toHaveLength(base + 1)
    const pasted = store().nodes.filter((entry) => entry.selected).map((entry) => entry.id)
    expect(pasted).toHaveLength(2)
    pasted.forEach((id) => store().removeNodeCompletely(id))
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((entry) => ({ ...entry, selected: entry.data.nodeType === 'WebRemoteInput' })),
    }))
    store().duplicateSelection()
    expect(Object.keys(documents())).toHaveLength(base + 1)

    // A panel in the selection keeps its design as before, so the remote waits.
    store().nodes.filter((entry) => entry.selected).forEach((entry) => store().removeNodeCompletely(entry.id))
    await Promise.resolve()
    setStatus.mockClear()
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((entry) => ({ ...entry, selected: entry.id === 'r' || entry.id === 'd0' })),
    }))
    store().copySelection()
    expect(store().clipboard!.nodes).toHaveLength(2)
    store().pasteNode({ x: 0, y: 0 })
    await Promise.resolve()
    expect(Object.keys(documents())).toHaveLength(8)
    expect(setStatus).toHaveBeenCalledTimes(1)
    setStatus.mockRestore()
  })

  it('counts only designs a node names, when making one and when loading', () => {
    const unnamed = Object.fromEntries(panelDesigns(8).nodes.map(({ id }) => [id, createDisplayDocument(id, 240, 320)]))
    useGraphStore.setState({ displayDocuments: unnamed })
    createPhoneDesign('r')
    expect(remote().displayId).toBe('r')

    const saved = save()
    saved.displayDocuments = { ...unnamed, r: saved.displayDocuments!.r }
    // An opened file is held to the limit once before the load is.
    const imported = parseProjectFile(serializeProject(buildProjectSnapshot(saved, { name: 'Pages' })), 'Pages')
    expect(Object.keys(imported.project.workspace.displayDocuments!)).toContain('r')
    expect(Object.keys(reload(saved).documents())).toEqual(['r'])
    expect(remote().displayId).toBe('r')
  })

  it('believes the document when a save disagrees with it', () => {
    createPhoneDesign('r')
    const saved = save()
    saved.displayDocuments!.r = patchPhoneControl(removeDisplayWidget(doc(), 'level'), 'on', { label: 'Power' })
    saved.edges.push(edge('r', 'remote:on', 'lit', 'enabled'))
    reload(saved)
    expect(controls()).toEqual(phoneDocumentControls(doc()))
    expect(controls()).toMatchObject([{ id: 'on', label: 'Power', properties: { initial: true } }])
    expect(ports().map((port) => port.id)).not.toContain('remote:level')
    expect(wires()).toEqual([['r', 'remote:on', 'lit', 'enabled']])
  })
})

describe('live wires into a designed remote', () => {
  const NEW_WIDGETS = ['Numeric Readout', 'Status Indicator', 'Text'] as const
  const inputs = (id = 'r') => (nodeOf(id).data.inputs as { id: string }[]).map((port) => port.id)
  const live = (id = 'r') => (propsOf(id).phoneLive as { widgetId: string }[]).map((item) => item.widgetId)
  const VALUE = 'widget:numeric-readout:value'
  const WORDS = 'widget:text:value'
  const connect = (source: string, sourceHandle: string, target: string, targetHandle: string) => (
    store().onConnect({ source, sourceHandle, target, targetHandle }))
  const into = () => wires().filter(([, , target]) => target === 'r').map((wire) => wire[3]).sort()
  const bind = (page: DisplayDocument, id: string, source: string): DisplayDocument => ({
    ...page, widgets: page.widgets.map((widget) => (widget.id === id ? { ...widget, properties: { ...widget.properties, source } } : widget)),
  })

  beforeEach(() => {
    vi.useFakeTimers()
    useGraphStore.setState({
      activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } }, graphData: {},
    })
    load([
      node('r', 'WebRemoteInput', { controls: [LEVEL, ON] }), node('out', 'MatrixOutput'),
      node('math', 'Math'), node('words', 'FormatNumber'), node('clock', 'RTCInput'), node('more', 'FormatNumber'),
    ], [edge('r', 'remote:level', 'out', 'brightness')])
    createPhoneDesign('r')
    design((page) => NEW_WIDGETS.reduce((next, type) => addDisplayWidget(next, type), page))
    connect('math', 'result', 'r', VALUE)
    connect('words', 'text', 'r', WORDS)
    settle()
  })

  afterEach(() => { settle(); vi.useRealTimers() })

  it('puts the inputs, live items and sources on the node', () => {
    expect(inputs()).toEqual([VALUE, 'widget:status-indicator:value', WORDS])
    expect(live()).toEqual(['numeric-readout', 'status-indicator', 'text'])
    expect(remote().widgetSources).toEqual({})
    design((page) => bind(page, 'status-indicator', 'valid'))
    expect(inputs()).toEqual(['display', VALUE, WORDS])
    expect(remote().widgetSources).toEqual({ 'status-indicator': { field: 'valid', roles: ['value'] } })
  })

  it.each<[string, () => void]>([
    ['its wire is removed', () => store().removeEdge(store().edges.find((e) => e.targetHandle === WORDS)!.id)],
    ['its wire is deleted by key', () => store().onEdgesChange([{ type: 'remove', id: store().edges.find((e) => e.targetHandle === WORDS)!.id }])],
    ['its input is disconnected', () => store().disconnectInput('r', WORDS)],
    ['its source is disconnected', () => store().disconnectNode('words')],
    ['its source is deleted', () => store().deleteNode('words')],
    ['its source is deleted from the bench', () => store().removeNodeCompletely('words')],
  ])('stops counting a Text when %s, and undo counts it again', (_how, unwire) => {
    unwire()
    expect(live()).toEqual(['numeric-readout', 'status-indicator'])
    expect(into()).toEqual([VALUE])
    undo()
    expect(live()).toContain('text')
    expect(into()).toEqual([VALUE, WORDS])
  })

  it('stops counting a Text whose wire an ungrouping drops', () => {
    // A group with nothing behind the output that feeds the Text.
    const bare = (id: string, nodeType: string, properties = {}) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'composite', properties, inputs: [], outputs: [] },
    }) as unknown as StudioNode
    useGraphStore.setState((s) => ({
      graphs: { ...s.graphs, g: { id: 'g', name: 'G' } },
      graphData: { ...s.graphData, g: { nodes: [bare('out-g', 'GroupOutput')], edges: [] } },
      nodes: [...s.nodes, bare('group', 'Group', { groupId: 'g' })],
      edges: [...s.edges.filter((e) => e.targetHandle !== WORDS), edge('group', 'text', 'r', WORDS)],
    }))
    settle()
    expect(store().ungroupNode('group')).toBe(true)
    expect(into()).toEqual([VALUE])
    expect(live()).toEqual(['numeric-readout', 'status-indicator'])
  })

  it('counts a Text wired from another view, and one whose wire was moved', () => {
    store().removeEdge(store().edges.find((e) => e.targetHandle === WORDS)!.id)
    store().connectRoot({ source: 'more', sourceHandle: 'text', target: 'r', targetHandle: WORDS })
    expect(live()).toContain('text')
    design((page) => addDisplayWidget(page, 'Marquee'))
    const wire = store().edges.find((e) => e.targetHandle === WORDS)!
    store().reconnectNoodle(wire, { source: 'more', sourceHandle: 'text', target: 'r', targetHandle: 'widget:marquee:value' })
    expect(live()).toEqual(['numeric-readout', 'status-indicator', 'marquee'])
  })

  it('keeps live wires through save and load', () => {
    design((page) => bind(page, 'status-indicator', 'valid'))
    connect('clock', 'display', 'r', 'display')
    const held = wires()
    const ports = nodeOf('r').data.inputs
    const properties = structuredClone(remote())
    reload(save())
    expect(wires()).toEqual(held)
    expect(nodeOf('r').data.inputs).toEqual(ports)
    expect(remote()).toEqual(properties)
  })

  it('keeps the order Tidy gave its inputs through a load and an edit', () => {
    const turned = [...(nodeOf('r').data.inputs as unknown[])].reverse()
    useGraphStore.setState((s) => ({
      nodes: s.nodes.map((entry) => (entry.id === 'r' ? { ...entry, data: { ...entry.data, inputs: turned } } : entry)) as StudioNode[],
    }))
    reload(save())
    expect(nodeOf('r').data.inputs).toEqual(turned)
    design((page) => ({ ...page, gridSize: 8, widgets: page.widgets.map((widget) => ({ ...widget, label: `${widget.label}!` })) }))
    expect(inputs()).toEqual((turned as { id: string }[]).map((port) => port.id))
  })

  it('drops a live wire when its widget is bound or removed', () => {
    design((page) => bind(page, 'text', 'time'))
    expect(into()).toEqual([VALUE])
    design((page) => removeDisplayWidget(page, 'numeric-readout'))
    expect(into()).toEqual([])
    expect(live()).toEqual(['status-indicator', 'text'])
    expect(wires()).toEqual([['r', 'remote:level', 'out', 'brightness']])
  })

  it('drops the live wire of a widget that now shows another kind of value', () => {
    design((page) => ({ ...page, widgets: page.widgets.map((widget) => (
      widget.id === 'numeric-readout' ? { ...widget, type: 'Text' as const, properties: {} } : widget)) }))
    expect(inputs()).toContain(VALUE)
    expect(into()).toEqual([WORDS])
  })

  it('takes the live wires with a removed design in one step, and undo returns both', () => {
    const held = state()
    const count = steps()
    removePhoneDesign('r')
    expect(steps()).toBe(count + 1)
    expect(into()).toEqual([])
    expect(wires()).toEqual([['r', 'remote:level', 'out', 'brightness']])
    expect(nodeOf('r').data.inputs).toEqual([])
    for (const key of ['displayId', 'phoneLive', 'widgetSources']) expect(remote()).not.toHaveProperty(key)
    undo()
    expect(state()).toEqual(held)
  })

  it('leaves nothing of a design whose document is gone', () => {
    store().removeDisplayDocument('r')
    expect(remote()).not.toHaveProperty('phoneLive')
    expect(into()).toEqual([])
  })

  it('never drops a live wire on duplicate or undo', async () => {
    const held = into()
    useGraphStore.setState((s) => ({ nodes: s.nodes.map((entry) => ({ ...entry, selected: ['r', 'math', 'words'].includes(entry.id) })) }))
    settle()
    store().copySelection()
    store().duplicateSelection()
    const second = () => copy().id
    const copied = () => wires().filter(([, , target]) => target === second()).map((wire) => wire[3]).sort()
    expect(copied()).toEqual(held)
    expect(live(second())).toEqual(live())
    expect(into()).toEqual(held)
    undo()
    expect(into()).toEqual(held)
    store().pasteNode({ x: 0, y: 0 })
    expect(copied()).toEqual(held)
    expect(live(second())).toEqual(live())
    undo()
    store().duplicateNode('r')
    // Alone it brings no wires, so its Text is a heading again.
    expect(live(second())).toEqual(['numeric-readout', 'status-indicator'])
    expect(into()).toEqual(held)
    undo()
    for (const [, visit] of visits) {
      await visit()
      connect('clock', 'hour', 'out', 'brightness')
      undo()
      expect(into()).toEqual(held)
      expect(live()).toContain('text')
    }
  })

  it('copies a remote without its page as a plain list with no live wires', () => {
    const others = panelDesigns(7)
    useGraphStore.setState((s) => ({
      nodes: [...s.nodes, ...others.nodes].map((entry) => ({ ...entry, selected: ['r', 'math'].includes(entry.id) })),
      displayDocuments: { ...s.displayDocuments, ...others.documents },
    }))
    store().duplicateSelection()
    expect(copy().data.inputs).toEqual([])
    expect(copy().data.properties).not.toHaveProperty('phoneLive')
    expect(wires().filter(([, , target]) => target === copy().id)).toEqual([])
  })

  it.each(visits)('undoes a designer\'s deletion with its wire after a visit to %s', async (_where, visit) => {
    const held = state()
    design((page) => removeDisplayWidget(page, 'numeric-readout'))
    expect(into()).toEqual([WORDS])
    await visit()
    enterDisplayHistoryScope('r')
    undo()
    leaveDisplayHistoryScope('r')
    expect(state()).toEqual(held)
    expectWhole()
  })

  it('brings back the Display wire with the widget that needed it', () => {
    design((page) => bind(page, 'status-indicator', 'valid'))
    connect('clock', 'display', 'r', 'display')
    settle()
    const held = state()
    design((page) => removeDisplayWidget(page, 'status-indicator'))
    expect(into()).not.toContain('display')
    enterDisplayHistoryScope('r')
    undo()
    leaveDisplayHistoryScope('r')
    expect(state()).toEqual(held)
  })

  it('undoes making the page after its designer added live items', () => {
    load([node('r', 'WebRemoteInput', { controls: [ON] })])
    createPhoneDesign('r')
    design((page) => addDisplayWidget(page, 'Chart'))
    expect(inputs()).toEqual(['widget:chart:value'])
    undo()
    expect(remote()).not.toHaveProperty('displayId')
    expect(remote()).not.toHaveProperty('phoneLive')
    expect(inputs()).toEqual([])
    redo()
    expect(inputs()).toEqual(['widget:chart:value'])
  })

  describe('at 16 live items', () => {
    beforeEach(() => {
      // Three so far, one of them the wired Text.
      design((page) => Array.from({ length: 13 }).reduce<DisplayDocument>((next) => addDisplayWidget(next, 'Arc Gauge'), addDisplayWidget(page, 'Marquee')))
      expect(live()).toHaveLength(16)
    })

    it.each<[string, () => void]>([
      ['a new wire', () => connect('more', 'text', 'r', 'widget:marquee:value')],
      ['a wire from the bench', () => store().connectRoot({ source: 'more', sourceHandle: 'text', target: 'r', targetHandle: 'widget:marquee:value' })],
      ['a moved wire', () => {
        store().onConnect({ source: 'more', sourceHandle: 'text', target: 'out', targetHandle: 'frame' })
        settle()
        store().reconnectNoodle(store().edges.at(-1)!, { source: 'more', sourceHandle: 'text', target: 'r', targetHandle: 'widget:marquee:value' })
      }],
    ])('refuses %s that would add one, and says why', async (_how, act) => {
      const setStatus = vi.spyOn(useUiStore.getState(), 'setStatus')
      act()
      expect(into()).toEqual([VALUE, WORDS])
      await Promise.resolve()
      expect(setStatus).toHaveBeenCalledWith(expect.stringContaining('16 live items'), 'error')
      setStatus.mockRestore()
    })

    it('takes a wire that adds none, and one moved from the Text to the Marquee', () => {
      connect('math', 'result', 'r', 'widget:arc-gauge:value')
      connect('more', 'text', 'r', WORDS)
      const wire = store().edges.find((e) => e.targetHandle === WORDS)!
      store().reconnectNoodle(wire, { source: 'more', sourceHandle: 'text', target: 'r', targetHandle: 'widget:marquee:value' })
      expect(into()).toEqual(['widget:arc-gauge:value', 'widget:marquee:value', VALUE])
      expect(live()).toHaveLength(16)
    })

    const unwireText = () => {
      store().removeEdge(store().edges.find((e) => e.targetHandle === WORDS)!.id)
      settle()
    }

    it('leaves out the wire a graph undo has no room for, and restores the rest', () => {
      unwireText()
      store().updateNodeProperty('math', 'a', 7)
      settle()
      design((page) => addDisplayWidget(page, 'Progress'))
      expect(live()).toHaveLength(16)
      undo()
      expect(propsOf('math').a).not.toBe(7)
      undo()
      expect(live()).toHaveLength(16)
      expect(live()).toContain('progress')
      expect(into()).toEqual([VALUE])
      redo()
      redo()
      expect(propsOf('math').a).toBe(7)
      expect(live()).toHaveLength(16)
      expect(into()).toEqual([VALUE])
    })

    /** What the status bar is told. A spy an earlier test left in the store comes back with its calls. */
    const watchStatus = () => vi.spyOn(useUiStore.getState(), 'setStatus').mockClear()

    it('says when an undo leaves a wire out, once', async () => {
      store().updateNodeProperty('math', 'b', 3)
      settle()
      unwireText()
      store().updateNodeProperty('math', 'a', 7)
      settle()
      design((page) => addDisplayWidget(page, 'Progress'))
      const setStatus = watchStatus()
      undo()
      await Promise.resolve()
      expect(setStatus).not.toHaveBeenCalled()
      undo()
      await Promise.resolve()
      expect(into()).toEqual([VALUE])
      expect(setStatus.mock.calls).toEqual([[expect.stringMatching(/^1 connection was left out.*16 live items/), 'error']])
      expect(useGraphStore.getState()).not.toHaveProperty('leftOut')
      // An edit on that step and its undo lose nothing more.
      connect('words', 'text', 'out', 'controls')
      connect('math', 'result', 'r', 'widget:arc-gauge:value')
      undo()
      await Promise.resolve()
      expect(into()).toEqual([VALUE])
      // An older step lacks the same wire, and has nothing new to say.
      undo()
      redo()
      await Promise.resolve()
      expect(setStatus).toHaveBeenCalledTimes(1)
      setStatus.mockRestore()
    })

    it('says when a designer undo takes a newer wire off', async () => {
      unwireText()
      design((page) => removeDisplayWidget(page, 'arc-gauge'))
      design((page) => addDisplayWidget(page, 'Progress'))
      design((page) => addDisplayWidget(page, 'Chart'))
      design((page) => removeDisplayWidget(page, 'chart'))
      connect('words', 'text', 'r', WORDS)
      expect(live()).toHaveLength(16)
      const setStatus = watchStatus()
      enterDisplayHistoryScope('r')
      undo()
      expect(store()).not.toHaveProperty('leftOut')
      leaveDisplayHistoryScope('r')
      await Promise.resolve()
      expect(live()).toHaveLength(16)
      expect(into()).toEqual([VALUE])
      expect(setStatus).toHaveBeenCalledWith(expect.stringMatching(/^1 connection was left out/), 'error')
      setStatus.mockRestore()
    })

    it('keeps the wire that is there when an undo brings back another', () => {
      design((page) => removeDisplayWidget(page, 'arc-gauge'))
      connect('more', 'text', 'r', 'widget:marquee:value')
      settle()
      unwireText()
      design((page) => addDisplayWidget(page, 'Progress'))
      undo()
      expect(into()).toEqual(['widget:marquee:value', VALUE])
      expect(live()).toHaveLength(16)
    })

    it('leaves out a wire a graph redo has no room for', () => {
      unwireText()
      connect('words', 'text', 'r', WORDS)
      undo()
      design((page) => addDisplayWidget(page, 'Progress'))
      redo()
      expect(live()).toHaveLength(16)
      expect(into()).toEqual([VALUE])
    })

    it.each(['undo', 'redo'] as const)('leaves out the wire a designer %s has no room for', (step) => {
      unwireText()
      design((page) => (step === 'redo' ? addDisplayWidget(page, 'Progress') : removeDisplayWidget(page, 'arc-gauge')))
      if (step === 'redo') {
        enterDisplayHistoryScope('r')
        undo()
        leaveDisplayHistoryScope('r')
      } else {
        design((page) => addDisplayWidget(page, 'Progress'))
        design((page) => addDisplayWidget(page, 'Chart'))
        design((page) => removeDisplayWidget(page, 'chart'))
      }
      connect('words', 'text', 'r', WORDS)
      expect(live()).toHaveLength(16)
      enterDisplayHistoryScope('r')
      if (step === 'undo') undo()
      else redo()
      leaveDisplayHistoryScope('r')
      expect(live()).toHaveLength(16)
      expect(live()).toContain(step === 'undo' ? 'chart' : 'progress')
      expect(into()).toEqual([VALUE])
    })

    it('never brings back a second Spectrum', () => {
      design((page) => addDisplayWidget(removeDisplayWidget(page, 'arc-gauge'), 'Spectrum'))
      store().updateNodeProperty('math', 'a', 7)
      settle()
      design((page) => addDisplayWidget(addDisplayWidget(removeDisplayWidget(page, 'spectrum'), 'Container'), 'Spectrum'))
      const spectrums = () => doc().widgets.filter(({ type }) => type === 'Spectrum').length
      undo()
      expect(spectrums()).toBe(1)
      enterDisplayHistoryScope('r')
      undo()
      expect(spectrums()).toBe(1)
      redo()
      expect(spectrums()).toBe(1)
      leaveDisplayHistoryScope('r')
    })

    it('undoes a deleted wire on a file already past the limit, across a visit', () => {
      const saved = save()
      saved.displayDocuments!.r.widgets.push({ id: 'extra', type: 'Chart', label: 'Extra', properties: {} })
      reload(saved)
      expect(live()).toHaveLength(17)
      unwireText()
      design((page) => ({ ...page, gridSize: 4 }))
      undo()
      expect(into()).toEqual([VALUE, WORDS])
      expect(live()).toHaveLength(17)
    })

    it('loads an edited file past the limits whole, and edits it', () => {
      const saved = save()
      const held = saved.displayDocuments!.r
      held.widgets.push(...['a', 'b'].map((id) => ({ id, type: 'Spectrum' as const, label: id, properties: {} })))
      reload(saved)
      expect(live()).toHaveLength(18)
      expect(into()).toEqual([VALUE, WORDS])
      updateWebRemoteControl('r', 'on', { label: 'Power' })
      design((page) => removeDisplayWidget(page, 'a'))
      expect(live()).toHaveLength(17)
      expect(control('on').label).toBe('Power')
    })
  })

  it('takes a design an edited file left behind off a remote that has none', () => {
    const saved = save()
    saved.displayDocuments = {}
    reload(saved)
    expect(remote()).not.toHaveProperty('phoneLive')
    expect(nodeOf('r').data.inputs).toEqual([])
    expect(into()).toEqual([])
  })

  it('generates a sketch from a design with live wires, which it does not send yet', () => {
    const { nodes, edges, displayDocuments } = store()
    const cpp = generateCpp(nodes, edges, {}, { displayDocuments })
    expect(cpp).toContain('WebServer')
  })
})

describe('the preview values of controls that leave a remote', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetWebRemoteRuntime()
    load([node('r', 'WebRemoteInput', { controls: [LEVEL] })])
  })
  afterEach(() => { vi.useRealTimers(); resetWebRemoteRuntime() })

  const value = (id: string) => readWebRemoteControl('r', id, 'start')
  /** A Toggle added on the designer's canvas, as its palette adds one. */
  const addToggle = () => {
    design((page) => addDisplayWidget(page, 'Toggle'))
    return doc().widgets.at(-1)!.id
  }

  it('forgets a control the designer deletes, so a new one with its id starts fresh', () => {
    createPhoneDesign('r')
    const id = addToggle()
    writeWebRemoteControl('r', id, true)
    writeWebRemoteControl('r', 'level', 0.5)
    design((page) => removeDisplayWidget(page, id))
    expect(addToggle()).toBe(id)
    expect(value(id)).toBe('start')
    expect(value('level')).toBe(0.5)
  })

  it('keeps the value of a control that is edited', () => {
    createPhoneDesign('r')
    writeWebRemoteControl('r', 'level', 0.5)
    design((page) => patchPhoneControl(page, 'level', { label: 'Glow' }))
    updateWebRemoteControl('r', 'level', { properties: { max: 5 } })
    removePhoneDesign('r')
    expect(value('level')).toBe(0.5)
  })

  it.each([['a list page', false], ['a designed page', true]])('forgets a control of %s that undo takes away', (_what, designed) => {
    if (designed) createPhoneDesign('r')
    settle()
    const id = addWebRemoteControl('r', 'Toggle')!
    writeWebRemoteControl('r', id, true)
    undo()
    expect(addWebRemoteControl('r', 'Toggle')).toBe(id)
    expect(value(id)).toBe('start')
  })

  it('keeps values while another graph is open, and forgets a control removed from there', async () => {
    const id = addWebRemoteControl('r', 'Toggle')!
    writeWebRemoteControl('r', id, true)
    await visits[1][1]()
    expect(value(id)).toBe(true)
    useGraphStore.setState((s) => ({
      activeGraphId: 'g', nodes: [], edges: [],
      graphData: { ...s.graphData, [ROOT_GRAPH_ID]: { nodes: s.nodes, edges: s.edges } },
    }))
    expect(value(id)).toBe(true)
    removeWebRemoteControl('r', id)
    expect(value(id)).toBe('start')
  })
})

describe('the preview\'s live values', () => {
  const VALUES = { l: [5], f: null }
  beforeEach(() => {
    vi.useFakeTimers()
    resetWebRemoteRuntime()
    load([node('r', 'WebRemoteInput', { controls: [LEVEL] }), node('sum', 'Math')])
    createPhoneDesign('r')
    design((page) => addDisplayWidget(page, 'Numeric Readout'))
    settle()
    publishPhoneLive('r', VALUES)
  })
  afterEach(() => { vi.useRealTimers(); resetWebRemoteRuntime() })

  it('stay through an edit that leaves the live items as they are', () => {
    updateWebRemoteControl('r', 'level', { label: 'Glow' })
    design((page) => place(page, 'level', 80))
    expect(readPhoneLive('r')).toEqual(VALUES)
  })

  it.each<[string, () => void]>([
    ['the page gains a live item', () => design((page) => addDisplayWidget(page, 'Arc Gauge'))],
    ['an undo takes the live item away', undo],
    ['the design is removed', () => removePhoneDesign('r')],
    ['the remote is deleted', () => store().onNodesChange([{ type: 'remove', id: 'r' }])],
    ['a project with the same remote and items is opened', () => reload(save())],
    ['the remote\'s runtime is reset', () => resetWebRemoteRuntime('r')],
  ])('go when %s', (_what, change) => {
    change()
    expect(readPhoneLive('r')).toBeNull()
  })
})
