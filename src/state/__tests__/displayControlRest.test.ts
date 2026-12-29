// A wired screen control rests in the preview where a build seeds it: at the
// property it drives, with no seed written when the project is loaded.
import { describe, it, expect, beforeEach } from 'vitest'
import { useGraphStore, ROOT_GRAPH_ID, type StudioEdge, type StudioNode } from '../graphStore'
import { evaluateGraphFull } from '../graphEvaluator'
import { useDisplayRuntimeStore } from '../displays/displayRuntimeStore'
import { displayRuntimeId } from '../displays/mountedDisplays'
import { createDisplayDocument } from '../displays/displayEditor'
import { defaultDisplayWidgetProperties } from '../displays/displayRegistry'
import type { DisplayDocument, DisplayWidget } from '../displays/displayDocument'
import { displayRunValue } from '../../components/DisplayEditor/displayRunPreview'
import { writeControlDriverValue } from '../player/wireFirstControls'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}, outputs: unknown[] = []) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: nodeType, nodeType, category: 'hardware', properties, inputs: [], outputs },
}) as unknown as StudioNode
const edge = (widgetId: string, targetHandle: string) => ({
  id: widgetId, source: 'touch', sourceHandle: `widget:${widgetId}:out`, target: 'juggle', targetHandle,
}) as unknown as StudioEdge
const widget = (id: string, type: DisplayWidget['type'], properties: Record<string, number> = {}): DisplayWidget => ({
  id, type, label: id, bounds: { x: 0, y: 0, width: 200, height: 48 },
  properties: { ...defaultDisplayWidgetProperties(type), ...properties },
})

const slider = widget('slider', 'Slider', { min: 0, max: 16 })
const stepper = widget('step', 'Step Control', { min: 0, max: 16, step: 2 })
const nodes = [
  node('panel', 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'screen',
  }),
  node('touch', 'TouchInput', { panelId: 'panel' }, [
    { id: 'widget:slider:out', dataType: 'float' },
    { id: 'widget:step:out', dataType: 'float' },
  ]),
  node('juggle', 'Juggle', { count: 5, speed: 2 }),
]
const edges = [edge('slider', 'count'), edge('step', 'speed')]
const screen: DisplayDocument = { ...createDisplayDocument('screen', 320, 240), widgets: [slider, stepper] }

const runtimeId = () => displayRuntimeId('panel', 'screen', nodes)
const read = (wires = edges) => evaluateGraphFull(nodes, wires, 0).outputs.get('touch')!
const drawn = (item: DisplayWidget) => (
  displayRunValue(item, useDisplayRuntimeStore.getState().readDisplayWidget(runtimeId(), item.id))
)

describe('a wired screen control before anyone touches it', () => {
  beforeEach(() => {
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
    useGraphStore.setState({ nodes, edges, displayDocuments: { screen }, activeGraphId: ROOT_GRAPH_ID })
  })

  it('rests at the property it drives, in the graph and on the glass', () => {
    // A Step Control lands on its step, as `_cdSetStep` does on the board.
    expect(read()).toMatchObject({ 'widget:slider:out': 5, 'widget:step:out': 2 })
    expect(drawn(slider)).toBe(5)
    expect(drawn(stepper)).toBe(2)
  })

  it('keeps the value a finger set', () => {
    read()
    const runtime = useDisplayRuntimeStore.getState()
    runtime.touchDisplayWidget(runtimeId(), 'slider', 11)
    runtime.releaseDisplayWidget(runtimeId(), 'slider')
    read()
    expect(read()['widget:slider:out']).toBe(11)
    expect(drawn(slider)).toBe(11)
  })

  const type = (value: number) => {
    writeControlDriverValue({ srcId: 'touch', srcPort: 'widget:slider:out' }, useGraphStore.getState().nodes, value)
    useGraphStore.getState().updateNodeProperty('juggle', 'count', value)
    return evaluateGraphFull(useGraphStore.getState().nodes, edges, 0).outputs.get('touch')!['widget:slider:out']
  }
  const touches = () => (
    useDisplayRuntimeStore.getState().readDisplayWidget(runtimeId(), 'slider')?.touchCount
  )

  it('rests at a value typed in the property row without counting a touch', () => {
    read()
    expect(type(9)).toBe(9)
    expect(drawn(slider)).toBe(9)
    expect(touches()).toBe(0)
  })

  it('moves a control a finger has set when a value is typed', () => {
    read()
    const runtime = useDisplayRuntimeStore.getState()
    runtime.touchDisplayWidget(runtimeId(), 'slider', 11)
    runtime.releaseDisplayWidget(runtimeId(), 'slider')
    expect(type(9)).toBe(9)
    expect(drawn(slider)).toBe(9)
  })

  it('returns to its own start once unwired', () => {
    read()
    expect(read([])['widget:slider:out']).toBe(0)
    expect(drawn(slider)).toBe(0)
  })
})
