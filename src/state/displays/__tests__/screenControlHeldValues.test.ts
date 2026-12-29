import { beforeEach, describe, expect, it } from 'vitest'
import { evaluateGraphFull } from '../../graphEvaluator'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../graphStore'
import { NODE_LIBRARY } from '../../nodeLibrary'
import { displayRunValue } from '../../../components/DisplayEditor/displayRunPreview'
import type { DisplayWidget } from '../displayDocument'
import { createDisplayDocument } from '../displayEditor'
import { displayControlHeldValue, displayControlSetState } from '../displayRegistry'
import { useDisplayRuntimeStore } from '../displayRuntimeStore'

/*
 * A Set value is held to a control's range on the board (`constrain`,
 * `_cdSetStep`, `_rsLogValue`), so the preview must hold it too.
 */

const bounds = { x: 0, y: 0, width: 120, height: 32 }
const cases: { id: string; type: DisplayWidget['type']; properties: DisplayWidget['properties']; set: number; held: number }[] = [
  { id: 'slider', type: 'Slider', properties: { min: 0, max: 10, step: 1 }, set: 25, held: 10 },
  { id: 'dial', type: 'Dial', properties: { min: 2, max: 10, step: 1 }, set: -3, held: 2 },
  // A linear Slider does not snap a Set value; a log one and a Step Control do.
  { id: 'plain', type: 'Slider', properties: { min: 0, max: 10, step: 1 }, set: 4.4, held: 4.4 },
  { id: 'log', type: 'Slider', properties: { min: 0.1, max: 120, step: 0.1, scale: 'log' }, set: 14.44, held: 14.4 },
  { id: 'step', type: 'Step Control', properties: { min: 0, max: 10, step: 2 }, set: 4.7, held: 4 },
]

const widgets = cases.map(({ id, type, properties }) => ({ id, type, label: id, bounds, properties })) as DisplayWidget[]

function node(
  id: string,
  nodeType: string,
  properties: Record<string, unknown>,
  ports: { inputs?: unknown[]; outputs?: unknown[] } = {},
): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition.category, properties,
      inputs: ports.inputs ?? definition.inputs, outputs: ports.outputs ?? definition.outputs,
    },
  } as unknown as StudioNode
}

describe('a Set that is not a finite number', () => {
  const control = (type: DisplayWidget['type'], properties: DisplayWidget['properties'] = {}) => (
    { id: 'c', type, label: 'c', bounds, properties: { min: 2, max: 10, step: 2, ...properties } }
  ) as DisplayWidget

  beforeEach(() => useDisplayRuntimeStore.getState().resetDisplayRuntime())

  const shown = (widget: DisplayWidget, value: unknown) => {
    const runtime = useDisplayRuntimeStore.getState()
    runtime.publishDisplayRoleValue('d', 'c', 'set', displayControlSetState(widget, value) as number)
    return displayRunValue(widget, runtime.readDisplayWidget('d', 'c'))
  }

  it.each([NaN, Infinity, -Infinity])('puts a stepped or log control at its minimum for %s', (value) => {
    expect(shown(control('Step Control'), value)).toBe(2)
    expect(shown(control('Choice Strip', { options: 'a,b,c' }), value)).toBe(0)
    expect(shown(control('Slider', { scale: 'log' }), value)).toBe(2)
  })

  it('leaves a linear Slider as constrain does, and draws NaN at the minimum', () => {
    expect(shown(control('Slider'), Infinity)).toBe(10)
    expect(shown(control('Slider'), -Infinity)).toBe(2)
    expect(displayControlHeldValue(control('Slider'), NaN)).toBeNaN()
    expect(shown(control('Slider'), NaN)).toBe(2)
  })

  it('reads a flag on a numeric control as 0 or 1', () => {
    expect(shown(control('Slider', { min: 0 }), true)).toBe(1)
    expect(shown(control('Step Control', { min: 0, step: 1 }), true)).toBe(1)
  })
})

describe('a Set value on a screen control', () => {
  beforeEach(() => {
    useDisplayRuntimeStore.getState().resetDisplayRuntime()
    useGraphStore.getState().loadGraph([], [])
    useGraphStore.getState().setDisplayDocument({ ...createDisplayDocument('panel', 320, 240), widgets })
  })

  it('is held to the range in the graph output and on the preview screen', () => {
    const screen = node('screen', 'TransportDisplay', {
      tftLayout: 'Custom design', displayId: 'panel', partId: 'st7789v-xpt2046-touch-240x320',
    }, { inputs: cases.map(({ id }) => ({ id: `widget:${id}:set`, label: id, dataType: 'float' })) })
    const touch = node('touch', 'TouchInput', { panelId: 'screen' }, {
      outputs: cases.map(({ id }) => ({ id: `widget:${id}:out`, label: id, dataType: 'float' })),
    })
    const sources = cases.map(({ id, set }) => node(`src-${id}`, 'Math', { mathOp: 'add', a: set, b: 0 }))
    const edges = cases.map(({ id }) => ({
      id, source: `src-${id}`, sourceHandle: 'result', target: 'screen', targetHandle: `widget:${id}:set`,
    })) as unknown as StudioEdge[]

    const outputs = evaluateGraphFull([screen, touch, ...sources], edges, 1, 8, 8, {}, true).outputs.get('touch')!

    for (const { id, held } of cases) {
      expect(outputs[`widget:${id}:out`], id).toBe(held)
      const widget = widgets.find((entry) => entry.id === id)!
      expect(displayRunValue(widget, useDisplayRuntimeStore.getState().readDisplayWidget('panel', id)), id).toBe(held)
    }
  })
})
