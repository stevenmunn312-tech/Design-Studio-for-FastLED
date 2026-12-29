import { describe, expect, it } from 'vitest'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { createDisplayDocument } from '../../state/displays/displayEditor'
import { touchControlPlan, touchControlWidget } from '../../state/player/wireFirstControls'
import { generateCpp } from '../cppGenerator'
import { generateShowSketch } from '../showGenerator'

// A wire-first control exists, and is wired, before it is placed on the screen.

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}
const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

const output = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 27 })
const glass = [
  node('tft', 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen',
  }),
  node('tft-touch', 'TouchInput', { panelId: 'tft' }),
]
const plan = touchControlPlan('MatrixOutput', 'brightness', output.data.properties as Record<string, unknown>)
if (!plan.ok) throw new Error(plan.refusal.message)
const empty = createDisplayDocument('screen', 240, 320)
const displayDocuments = { screen: { ...empty, widgets: [touchControlWidget('slider', plan.spec)] } }
const wire = edge('tft-touch', 'widget:slider:out', 'out', 'brightness')
const declared = /float n_tft_touch_widget_slider_out = [\d.]+f;/

describe('an unplaced wire-first control', () => {
  it('reads at rest in a normal sketch', () => {
    const sketch = generateCpp(
      [node('fill', 'SolidColor'), output, ...glass],
      [edge('fill', 'frame', 'out', 'frame'), wire], {}, { displayDocuments },
    )
    expect(sketch).toMatch(declared)
  })

  it('does not block a show build', () => {
    const groups = { pattern: {
      nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')],
    } }
    const sketch = generateShowSketch(
      [node('collection', 'PatternCollection', { patternIds: ['pattern'] }), node('show', 'PatternSlideshow'), output, ...glass],
      [edge('collection', 'patternset', 'show', 'patternset'), edge('show', 'frame', 'out', 'frame'), wire],
      groups, { displayDocuments },
    )
    expect(sketch).toMatch(declared)
  })
})
