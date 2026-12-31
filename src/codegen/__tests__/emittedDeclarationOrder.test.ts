// A node's value must be declared before the line that reads it.
//
// The sibling `emittedSymbols.test.ts` asserts that a symbol the sketch
// mentions, the sketch also declares. This asserts the other half of the same
// property, which turns out to be a different bug: the symbol *was* declared,
// 58 lines further down than the block reading it.
//
// A normal sketch is one `loop()` of straight-line C++, so a node's local is
// only in scope after its own declaration. The generator orders nodes
// topologically to guarantee that — but it deliberately drops edges into a
// display panel first, to keep a panel's own `out -> graph -> set` feedback
// from looking like a cycle. That filter used to drop *every* edge into a
// panel, including `display` and `enabled`, so a source feeding nothing but a
// panel had no reason to be ordered before it. An RTC driving a fixed Clock
// layout emitted its value after the block that read it, and the sketch named
// an undeclared variable.
//
// Every text-level test read that as correct, because the text is correct — it
// is the *order* that is wrong. Only a compiler noticed, four hours into a
// compile matrix. This catches it in a second.

import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { createDisplayDocument } from '../../state/displays/displayEditor'
import { defaultDisplayWidgetProperties } from '../../state/displays/displayRegistry'
import { createPhoneDocument } from '../../state/displays/phoneDocument'
import type { DisplayDocument, DisplayWidgetType } from '../../state/displays/displayDocument'
import { syncDisplayNodesInContent } from '../../state/displayNodeSync'
import { signalLoopIssues } from '../../utils/validateGraph'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../state/graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: definition?.category ?? 'output',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => ({
  id: [source, sourceHandle, target, targetHandle].join('-'),
  source, sourceHandle, target, targetHandle,
}) as StudioEdge

const panel = (id: string, properties: Record<string, unknown> = {}) => node(id, 'TransportDisplay', {
  partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0',
  sckPin: 12, mosiPin: 11, misoPin: 13, csPin: 14, dcPin: 9, resetPin: 8, backlightPin: 7,
  ...properties,
})
const touch = (panelId = 'tft', id = `${panelId}-touch`) => node(id, 'TouchInput', { panelId })

/**
 * Every `n_<node>_<port>` local the loop reads, paired with where it is set.
 *
 * Derived from the emitted text rather than from a list of variables, so a
 * node added later is covered without being named here. A declaration is any
 * line that introduces the identifier with a type in front of it or assigns it
 * at the top level of the loop; a use is any other mention.
 */
function firstUseBeforeDeclaration(source: string): string[] {
  const loop = source.slice(source.indexOf('void loop() {'))
  const lines = loop.split('\n')
  const declaredAt = new Map<string, number>()
  const usedAt = new Map<string, number>()
  const declaration = /^\s*(?:static\s+)?[A-Za-z_][A-Za-z0-9_:<>,\s*&]*?\b(n_[A-Za-z0-9_]+)\s*(?:=|\[|;)/
  lines.forEach((line, index) => {
    const declared = declaration.exec(line)
    if (declared && !declaredAt.has(declared[1])) declaredAt.set(declared[1], index)
    for (const match of line.matchAll(/\bn_[A-Za-z0-9_]+\b/g)) {
      const name = match[0]
      if (declared && declared[1] === name) continue
      if (!usedAt.has(name)) usedAt.set(name, index)
    }
  })
  const faults: string[] = []
  for (const [name, used] of usedAt) {
    const declared = declaredAt.get(name)
    // A name with no declaration at all is `emittedSymbols`' business, not this
    // test's; this one is only about order.
    if (declared !== undefined && declared > used) {
      faults.push(`${name}: used on loop line ${used + 1}, declared on ${declared + 1}`)
    }
  }
  return faults
}

describe('emitted declaration order', () => {
  /*
   * The exact shape that regressed: a source wired to nothing but a panel.
   *
   * With an LED output in the graph the source is usually pulled early for
   * other reasons, which is why the three generator fixtures kept compiling
   * while this one did not.
   */
  it('declares an RTC before the fixed layout that reads it', () => {
    const nodes = [node('board', 'Board'), panel('tft', { tftLayout: 'Clock' }), node('rtc', 'RTCInput')]
    const edges = [edge('rtc', 'display', 'tft', 'display')]
    expect(firstUseBeforeDeclaration(generateCpp(nodes, edges))).toEqual([])
  })

  /*
   * A panel's own feedback must still not constrain the order.
   *
   * This is what the over-broad filter was protecting: a slider's output
   * through Math and back into the same panel's Set. Narrowing the filter to
   * widget edges has to leave that working, or the fix trades one broken
   * sketch for another.
   */
  it('orders a panel whose own widget output feeds back into it', () => {
    const nodes = [
      node('board', 'Board'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
      panel('tft'), touch(), node('math', 'Math', { mathOp: 'multiply', b: 0.5 }), node('fill', 'SolidColor'),
    ]
    const edges = [
      edge('fill', 'frame', 'out', 'frame'),
      edge('tft-touch', 'widget:slider:out', 'math', 'a'),
      edge('math', 'result', 'tft', 'widget:slider:set'),
    ]
    expect(() => generateCpp(nodes, edges)).not.toThrow()
    expect(firstUseBeforeDeclaration(generateCpp(nodes, edges))).toEqual([])
  })

  it('declares an RTC before a panel that also renders pixels', () => {
    const nodes = [
      node('board', 'Board'), node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
      panel('tft', { tftLayout: 'Clock' }), node('rtc', 'RTCInput'), node('fill', 'SolidColor'),
    ]
    const edges = [edge('fill', 'frame', 'out', 'frame'), edge('rtc', 'display', 'tft', 'display')]
    expect(firstUseBeforeDeclaration(generateCpp(nodes, edges))).toEqual([])
  })

  // The LED Performance screen: the panel shows the output's status and its
  // touch controls run that same output. Blocked as a loop until 2026-12-27.
  it.each(['output first', 'panel first'])('orders a panel that shows and controls one LED output, %s', (order) => {
    const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 })
    const pair = order === 'output first' ? [out, panel('tft'), touch()] : [panel('tft'), touch(), out]
    const nodes = [node('board', 'Board'), ...pair, node('dim', 'Math', { mathOp: 'multiply', a: 0.5, b: 0.5 }), node('fill', 'SolidColor')]
    const edges = [
      edge('fill', 'frame', 'out', 'frame'), edge('dim', 'result', 'out', 'brightness'),
      edge('out', 'display', 'tft', 'display'), edge('tft-touch', 'controls', 'out', 'controls'),
    ]
    const cpp = generateCpp(nodes, edges)
    expect(cpp).toContain('n_tft_touch_controls')
    expect(firstUseBeforeDeclaration(cpp)).toEqual([])
    expect(signalLoopIssues(nodes, edges)).toEqual([])
  })

  // The Touch Screen Control starter: a control sets what feeds the output, and
  // the output's status shows on the same panel. The sort entered the loop
  // wherever the canvas put its first node, so only some orders broke.
  it.each(['Custom design', 'LED Performance'])('orders what a widget sets while the panel shows the output, %s', (tftLayout) => {
    const parts = [
      node('dim', 'Math', { mathOp: 'multiply', b: 0.5 }), node('blobs', 'Blobs'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }),
    ]
    const design = createDisplayDocument('screen', 240, 320)
    const slider = {
      id: 'slider', type: 'Slider', label: 'Speed', screenId: design.screens[0].id,
      bounds: { x: 10, y: 10, width: 200, height: 40 }, properties: defaultDisplayWidgetProperties('Slider'),
    } as DisplayDocument['widgets'][number]
    const displayDocuments = { screen: { ...design, widgets: [slider] } }
    const edges = [
      edge('tft-touch', 'widget:slider:out', 'dim', 'a'), edge('dim', 'result', 'blobs', 'speed'),
      edge('blobs', 'frame', 'out', 'frame'), edge('out', 'display', 'tft', 'display'),
    ]
    const synced = syncDisplayNodesInContent({ nodes: [panel('tft', { displayId: 'screen', tftLayout }), touch()], edges: [] }, displayDocuments)
    for (const order of [parts, [...parts].reverse(), [parts[1], parts[0], parts[2]]]) {
      for (const nodes of [[...order, ...synced.nodes], [...synced.nodes, ...order]]) {
        const cpp = generateCpp([node('board', 'Board'), ...nodes], edges, {}, { displayDocuments })
        expect(cpp).toContain('n_tft_touch_widget_slider_out')
        expect(cpp).not.toContain('not yet supported')
        expect(firstUseBeforeDeclaration(cpp)).toEqual([])
      }
    }
  })

  it('declares control outputs before their readers with live wires in the graph', () => {
    // Slider, Math and Numeric Readout on one page: the readout's wire closes
    // no loop, for the remote stores it after the graph.
    const document = createPhoneDocument('page', [])
    const widget = (id: string, type: DisplayWidgetType, y: number) => ({
      id, type, label: id, properties: defaultDisplayWidgetProperties(type), bounds: { x: 0, y, width: 200, height: 48 },
    })
    document.widgets = [widget('level', 'Slider', 0), widget('shown', 'Numeric Readout', 60), widget('clock', 'Text', 120)]
    document.widgets[2].properties = { ...document.widgets[2].properties, source: 'time' }
    const displayDocuments = { page: document }
    // Listed first and last in turn, for the order must not come from the canvas.
    const nodes = [node('math', 'Math', { mathOp: 'multiply', b: 2 }), node('rtc', 'RTCInput'), node('fill', 'SolidColor'),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 4 }), node('r', 'WebRemoteInput', { displayId: 'page' })]
    const edges = [edge('r', 'remote:level', 'math', 'a'), edge('math', 'result', 'r', 'widget:shown:value'),
      edge('rtc', 'display', 'r', 'display'), edge('math', 'result', 'out', 'brightness'), edge('fill', 'frame', 'out', 'frame')]
    for (const order of [nodes, [...nodes].reverse()]) {
      const content = syncDisplayNodesInContent({ nodes: order, edges }, displayDocuments)
      expect(content.edges).toHaveLength(edges.length)
      const cpp = generateCpp(content.nodes, content.edges, {}, { displayDocuments })
      expect(cpp).toContain('_wrLive_r[0] = (float)(n_math_result);')
      expect(firstUseBeforeDeclaration(cpp)).toEqual([])
    }
  })
})
