import { describe, expect, it } from 'vitest'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { createControlGraph, controlGraphCpp, controlReferenceCpp, MAX_CONTROL_GRAPH_NODES } from '../controlGraph'
import { KELVIN_TO_RGB_CPP } from '../helpers/kelvinCpp'
import { SCALAR_CONTROL_NODES, scalarControlInputDefaults } from '../scalarControlCpp'
import { generateCpp } from '../cppGenerator'
import { evaluateGraphFull } from '../../state/graphEvaluator'
import { addDisplayWidget, createDisplayDocument } from '../../state/displays/displayEditor'
import { displayDocumentPorts } from '../../state/displays/displayRegistry'
import { assertWireable } from '../../test-utils/assertWireable'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'math',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

describe('typed control graph', () => {
  it('shares Toggle On/Off state commands between normal and template control paths', () => {
    const nodes = [node('on', 'ButtonBank', { buttons: singleButtonRow(0) }), node('off', 'ButtonBank', { buttons: singleButtonRow(0) }), node('press', 'ButtonBank', { buttons: singleButtonRow(0) }),
      node('toggle', 'Trigger', { triggerOp: 'toggle', initialState: true })]
    const edges = [edge('on', FIRST_BUTTON_HANDLE, 'toggle', 'on'), edge('off', FIRST_BUTTON_HANDLE, 'toggle', 'off'), edge('press', FIRST_BUTTON_HANDLE, 'toggle', 'trigger')]
    const graph = createControlGraph(nodes, edges)
    expect(graph.resolve('toggle', 'out', 'bool')).toEqual({ nodeId: 'toggle', port: 'out', type: 'bool' })
    expect([...graph.errors]).toEqual([])
    const emitted = controlGraphCpp(graph).loop
    const normal = generateCpp(nodes, edges)
    for (const line of emitted) expect(normal).toContain(line)
    expect(emitted.join('\n')).toContain('if (n_off_button_1) n_toggle_out = false; else if (n_on_button_1) n_toggle_out = true;')
    expect(emitted.join('\n')).toContain('static bool n_toggle_out = true;')
  })
  it.each([true, false])('respects button polarity for pullup=%s in every shared emitter', (pullup) => {
    const graph = createControlGraph([node('button', 'ButtonBank', { buttons: singleButtonRow(12, { pullup }) }),
      node('encoder', 'EncoderInput', { pinSW: 13, pullup })], [])
    graph.resolve('button', FIRST_BUTTON_HANDLE, 'bool')
    graph.resolve('encoder', 'pressed', 'bool')
    const cpp = controlGraphCpp(graph)
    expect(cpp.setup).toContain(`  pinMode(12, ${pullup ? 'INPUT_PULLUP' : 'INPUT'});`)
    for (const pin of [12, 13]) expect(cpp.loop.join('\n')).toContain(`digitalRead(${pin}) == ${pullup ? 'LOW' : 'HIGH'}`)
  })
  it('keeps operation ports and numeric dependencies aligned with the node registry', () => {
    for (const [type, output] of Object.entries(SCALAR_CONTROL_NODES)) {
      const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
      expect(definition.outputs).toContainEqual(expect.objectContaining({ id: output.port, dataType: output.type }))
      const properties = { ...libraryDefaults(type), ...(type === 'Trigger' ? { triggerOp: 'toggle' } : {}) }
      expect(Object.keys(scalarControlInputDefaults(type, properties)).sort())
        .toEqual(definition.inputs.filter((port) => ['float', 'bool'].includes(port.dataType)).map((port) => port.id).sort())
    }
  })

  it('orders a shared producer once ahead of both numeric and boolean consumers', () => {
    const nodes = [node('compare', 'Compare'), node('math', 'Math', { mathOp: 'multiply', b: 2 }), node('knob', 'PotInput', { pin: 33 })]
    const graph = createControlGraph(nodes, [edge('knob', 'value', 'math', 'a'), edge('math', 'result', 'compare', 'a')])
    expect(graph.resolve('compare', 'result', 'bool')).toEqual({ nodeId: 'compare', port: 'result', type: 'bool' })
    expect(graph.resolve('math', 'result', 'float')).not.toBeNull()
    expect(graph.instructions.map((instruction) => instruction.nodeId)).toEqual(['knob', 'math', 'compare'])
    const cpp = controlGraphCpp(graph).loop.join('\n')
    expect(cpp.match(/analogRead\(33\)/g)).toHaveLength(1)
    expect(cpp).toContain('float n_math_result = (n_knob_value) * (2);')
    expect(cpp).toContain('bool n_compare_result = (n_math_result) > (0.5);')
  })

  it('uses the normal-sketch emitters for a numeric chain and formatted text', () => {
    const document = addDisplayWidget(createDisplayDocument('screen', 240, 320), 'Text')
    const displayPorts = displayDocumentPorts(document)
    const tft = node('tft', 'TransportDisplay', { displayId: 'screen' })
    tft.data.inputs = [...(tft.data.inputs as never[]), ...displayPorts.inputs]
    const touch = node('tft-touch', 'TouchInput', { panelId: 'tft' })
    touch.data.outputs = [
      ...(touch.data.outputs as never[]),
      ...displayPorts.outputs,
    ]
    const nodes = [node('knob', 'PotInput'), node('map', 'MapRange', { outMin: -1, outMax: 1 }),
      node('clamp', 'Clamp'), node('format', 'FormatNumber', { decimals: 2, suffix: ' V' }), tft, touch]
    const edges = [edge('knob', 'value', 'map', 'value'), edge('map', 'result', 'clamp', 'value'),
      edge('clamp', 'result', 'format', 'value'), edge('format', 'text', 'tft', 'widget:text:value')]
    assertWireable(nodes, edges, { screen: document })
    const graph = createControlGraph(nodes, edges)
    graph.input('tft', 'widget:text:value', 'string')
    const emitted = controlGraphCpp(graph)
    const normal = generateCpp(
      [...nodes, node('out', 'MatrixOutput')],
      edges,
      {},
      // Raw emitter text: the finished sketch specialises _dsFormatNumber to
      // its one call's decimals and width, as the show's finish does too.
      { displayDocuments: { screen: document }, deferPruning: true },
    )
    for (const line of emitted.loop) expect(normal).toContain(line)
    for (const helper of emitted.helpers) expect(normal).toContain(helper)
    expect(emitted.loop.join('\n')).not.toContain('String(')
  })

  it('shares the StepValue state machine between normal and template control paths', () => {
    const nodes = [
      node('button', 'ButtonBank', { buttons: singleButtonRow(0) }),
      node('step', 'StepValue', { initial: 0.25, minimum: 0, maximum: 1, step: 0.25, wrap: true }),
    ]
    const edges = [edge('button', FIRST_BUTTON_HANDLE, 'step', 'increase')]
    const graph = createControlGraph(nodes, edges)
    expect(graph.resolve('step', 'value', 'float')).toEqual({ nodeId: 'step', port: 'value', type: 'float' })
    const emitted = controlGraphCpp(graph).loop
    const normal = generateCpp(nodes, edges)
    for (const line of emitted) expect(normal).toContain(line)
    expect(emitted.join('\n')).toContain('_svIncEdge_step')
    expect(emitted.join('\n')).toContain('if (_svNext_step > 1.0f) n_step_value = 0.0f;')
  })

  it('retains operation identities, zero-span mapping and a clamped remap', () => {
    // A save without A/B falls back to the operation's identity.
    const withoutOperands = (entry: StudioNode, ...keys: string[]) => {
      for (const key of keys) delete (entry.data.properties as Record<string, unknown>)[key]
      return entry
    }
    const nodes = [
      withoutOperands(node('multiply', 'Math', { mathOp: 'multiply' }), 'a', 'b'),
      withoutOperands(node('divide', 'Math', { mathOp: 'divide', b: 0 }), 'a'),
      node('map', 'MapRange', { value: 6, inMin: 3, inMax: 3, outMin: 7 }),
      node('held', 'MapRange', { value: 2, clampOutput: true }), node('out', 'MatrixOutput', { width: 16, height: 16 })]
    const graph = createControlGraph(nodes, [])
    for (const id of ['multiply', 'divide', 'map', 'held']) graph.resolve(id, 'result', 'float')
    const cpp = controlGraphCpp(graph)
    expect(cpp.loop.join('\n')).toContain('float n_multiply_result = (1) * (1);')
    expect(cpp.loop.join('\n')).toContain('((0) == 0.0f ? 0.0f : (float)(1) / (0))')
    expect(cpp.helpers.join('\n')).toContain('if (inMax == inMin) return outMin;')
    // Clamp output holds the remap between Out Min and Out Max on the board too.
    expect(cpp.loop.join('\n')).toContain('fmaxf(fminf(0, 1), fminf(fmaxf(0, 1), mapFloat(2, 0, 1, 0, 1)))')
    // Browser values are the same edge cases the shared C++ operations encode.
    const { outputs } = evaluateGraphFull(nodes, [], 0, 16, 16)
    expect(outputs.get('multiply')?.result).toBe(1)
    expect(outputs.get('divide')?.result).toBe(0)
    expect(outputs.get('map')?.result).toBe(7)
    expect(outputs.get('held')?.result).toBe(1)
  })

  it('reads a switch as 1 and 0 on a value input, and refuses it on any other number', () => {
    const nodes = [node('press', 'ButtonBank', { buttons: singleButtonRow(0) }), node('toggle', 'Trigger', { triggerOp: 'toggle' }),
      node('fade', 'Smooth', { response: 1 }), node('out', 'MatrixOutput')]
    const edges = [edge('press', FIRST_BUTTON_HANDLE, 'toggle', 'trigger'), edge('toggle', 'out', 'fade', 'value'), edge('fade', 'result', 'out', 'brightness')]
    const graph = createControlGraph(nodes, edges)
    expect(graph.input('out', 'brightness', 'float')).toEqual({ nodeId: 'fade', port: 'result', type: 'float' })
    expect([...graph.errors]).toEqual([])
    expect(controlGraphCpp(graph).loop.join('\n')).toContain('float _in = (n_toggle_out ? 1.0f : 0.0f);')
    const straight = createControlGraph(nodes, [edges[0], edge('toggle', 'out', 'out', 'brightness')])
    expect(straight.input('out', 'brightness', 'float')).toBeNull()
    expect([...straight.errors].join()).toContain('requires float')
  })
  it('rejects wrong types, missing sources, unknown handles and unsupported nodes', () => {
    for (const [nodes, id, port, type] of [
      [[node('button', 'ButtonBank', { buttons: singleButtonRow(0) })], 'button', FIRST_BUTTON_HANDLE, 'float'],
      [[node('math', 'Math')], 'math', 'value', 'float'],
      [[node('sample', 'PaletteSampler')], 'sample', 'color', 'color'],
      [[], 'missing', 'value', 'float'],
    ] as const) {
      const graph = createControlGraph([...nodes], [])
      expect(graph.resolve(id, port, type)).toBeNull()
      expect(() => controlGraphCpp(graph)).toThrow()
    }
  })

  it('applies the existing wired-input clamp without clamping property fallbacks', () => {
    const graph = createControlGraph([node('source', 'Math', { a: 2 }), node('wave', 'Wave', { clampInputs: true })],
      [edge('source', 'result', 'wave', 'phase')])
    graph.resolve('wave', 'result', 'float')
    expect(controlGraphCpp(graph).loop.join('\n')).toContain('constrain(n_source_result, 0, 1)')
  })

  it('rejects feedback rather than breaking a cycle with a default value', () => {
    const graph = createControlGraph([node('a', 'Math'), node('b', 'Math')],
      [edge('a', 'result', 'b', 'a'), edge('b', 'result', 'a', 'a')])
    expect(graph.resolve('a', 'result', 'float')).toBeNull()
    expect(() => controlGraphCpp(graph)).toThrow('instantaneous cycle')
  })

  it('bounds dependency depth and refuses identifiers that would collide in C++', () => {
    const nodes = Array.from({ length: MAX_CONTROL_GRAPH_NODES + 1 }, (_, i) => node(`n${i}`, 'Math'))
    const edges = nodes.slice(1).map((n, i) => edge(n.id, 'result', nodes[i].id, 'a'))
    const graph = createControlGraph(nodes, edges)
    expect(graph.resolve('n0', 'result', 'float')).toBeNull()
    expect(() => controlGraphCpp(graph)).toThrow('exceeds')
    const collision = createControlGraph([node('a-b', 'Math'), node('a_b', 'Math')], [])
    collision.resolve('a-b', 'result', 'float')
    expect(collision.resolve('a_b', 'result', 'float')).toBeNull()
    expect(() => controlGraphCpp(collision)).toThrow('identifiers collide')
  })

  it('sanitizes handle punctuation and bounds authored text without interpolating code', () => {
    expect(controlReferenceCpp({ nodeId: 'screen-id', port: 'widget:slider:out', type: 'float' }))
      .toBe('n_screen_id_widget_slider_out')
    const graph = createControlGraph([node('title', 'TextValue', { text: '"; evil(); //\n' + 'x'.repeat(1000) })], [])
    graph.resolve('title', 'text', 'string')
    const cpp = controlGraphCpp(graph).loop.join('\n')
    expect(cpp).toContain('\\"; evil();')
    expect(cpp).not.toContain('x'.repeat(100))
  })

  it('emits self-contained colour nodes with the normal sketch formulas', () => {
    const nodes = [
      node('hsv', 'HSVToRGB'), node('blend', 'GradientSampler', { mixMode: 'rgb' }), node('rgb', 'RGBToHSV'),
      node('heat', 'HeatColor'), node('temp', 'ColorTemperature'),
      node('grad', 'GradientSampler', { mixMode: 'hsvLong' }),
    ]
    const edges = [edge('hsv', 'color', 'blend', 'colorA'), edge('blend', 'color', 'rgb', 'color')]
    const graph = createControlGraph(nodes, edges)
    expect(graph.resolve('rgb', 'h', 'float')).toEqual({ nodeId: 'rgb', port: 'h', type: 'float' })
    expect(graph.resolve('temp', 'color', 'color')?.type).toBe('color')
    expect(graph.resolve('heat', 'color', 'color')).not.toBeNull()
    expect(graph.resolve('grad', 'color', 'color')).not.toBeNull()
    expect([...graph.errors]).toEqual([])
    const emitted = controlGraphCpp(graph)
    // No LED output: every colour node stays in the sketch, including ones
    // nothing renders. A matrix would prune the ones that do not feed it.
    const normal = generateCpp(nodes, edges)
    for (const line of emitted.loop) expect(normal, line).toContain(line)
    expect(emitted.helpers).toContain(KELVIN_TO_RGB_CPP)
    expect(emitted.helpers.filter((helper) => helper === KELVIN_TO_RGB_CPP)).toHaveLength(1)
    expect(emitted.loop.join('\n')).toContain('_hueMix(_gsA_grad, _gsB_grad, _gsT_grad, true)')
    expect(emitted.loop.join('\n')).toContain('float _gsT_grad = constrain(0, 0.0f, 1.0f);')
    const kelvinLines = normal.split('\n')
    const start = kelvinLines.findIndex((line) => line.startsWith('CRGB kelvinToRGB('))
    let end = start
    while (kelvinLines[end] !== '}') end++
    expect(kelvinLines.slice(start, end + 1).join('\n')).toBe(KELVIN_TO_RGB_CPP)
  })

  it('refuses a palette colour and keeps Hue Cycle on the control clock', () => {
    const palette = createControlGraph([node('sample', 'PaletteSampler')], [])
    expect(palette.resolve('sample', 'color', 'color')).toBeNull()
    expect([...palette.errors].join(' ')).toContain('unsupported')
    const hue = createControlGraph([node('cycle', 'HueCycle')], [])
    hue.resolve('cycle', 'color', 'color')
    const loop = controlGraphCpp(hue).loop.join('\n')
    expect(loop).toContain('float _controlTime = (float)((millis()) & 0x7FFFFFu) / 1000.0f;')
    // Integrated (speedPhase), so a wired rate that moves changes speed.
    expect(loop).toContain('_phase_cycle + (_controlTime - _phase_cycleT) * (0.1)')
    expect(loop).toContain('fmodf(fmodf(_phase_cycle, 1.0f) + 1.0f, 1.0f)')
  })
})
