import { describe, expect, it } from 'vitest'
import {
  adoptDisplayWidgets, createDisplayDocument, displayContainerInnerBounds, duplicateDisplayScreen, resizeDisplayDocument,
} from '../displayEditor'
import { applyDisplayTemplate } from '../displayTemplates'
import { designControlBundle } from '../designControlBundle'
import { displayDocumentTouchOutputPorts, displayStepDecimals } from '../displayRegistry'
import { templateControlPlan } from '../templateControlPlan'
import { transportClockGeometry } from '../transportDisplay'
import { fitTftText } from '../tftSurface'
import { displayWidgetParent, type DisplayDocument, type DisplayWidget, type PlacedDisplayWidget } from '../displayDocument'
import { NODE_LIBRARY, libraryDefaults } from '../../nodeLibrary'
import type { StudioEdge, StudioNode } from '../../graphStore'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: nodeType, nodeType, category: definition?.category ?? 'output',
    properties: { ...libraryDefaults(nodeType), ...properties },
    inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
  } } as StudioNode
}

const edge = (source: string, sourceHandle: string, target: string, targetHandle: string) =>
  ({ id: `${source}-${sourceHandle}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle }) as StudioEdge

/** A Now Playing screen and a copy of it: two Previous, Play and Next buttons. */
const twice = () => duplicateDisplayScreen(
  applyDisplayTemplate(createDisplayDocument('screen', 240, 320), 'now-playing'), 'main',
).document

describe('two controls with the same role', () => {
  it('hides only the ports the Controls bundle carries', () => {
    const document = twice()
    const panel = node('tft', 'TransportDisplay', { displayId: 'screen' })
    const ports = displayDocumentTouchOutputPorts(document)
    const hidden = ports.filter((port) => port.carriedByControls).map((port) => port.id)
    const bundled = designControlBundle(panel, document, [panel], []).map((control) => control.portId)
    expect(hidden.sort()).toEqual(bundled.sort())
    const nexts = document.widgets.filter((widget) => widget.properties?.controlRole === 'transportNext')
    expect(nexts).toHaveLength(2)
    expect(ports.find((port) => port.id === `widget:${nexts[1].id}:out`)?.carriedByControls).toBeUndefined()
  })

  it('are never both planned onto one input', () => {
    const document = twice()
    const panel = node('tft', 'TransportDisplay', { displayId: 'screen' })
    const plan = templateControlPlan(
      panel, document,
      [panel, node('player', 'PatternMaster'), node('touch', 'TouchInput', { panelId: 'tft' }), node('pc', 'PlayerControls')],
      [edge('player', 'display', 'tft', 'display'), edge('pc', 'controls', 'player', 'controls')],
    )
    const targets = plan.wires.map((wire) => wire.targetPort)
    expect(targets).toEqual([...new Set(targets)])
    const second = document.widgets.filter((widget) => widget.properties?.controlRole === 'transportNext')[1]
    expect(plan.unrouted.map((entry) => entry.widgetId)).toContain(second.id)
  })
})

describe('rotating a design with a Container', () => {
  it('keeps each child at the same place inside it', () => {
    const base = createDisplayDocument('screen', 320, 240)
    const before = adoptDisplayWidgets({ ...base, widgets: [
      { id: 'box', type: 'Container', label: 'Box', bounds: { x: 40, y: 40, width: 160, height: 160 }, properties: {} },
      { id: 'text', type: 'Text', label: 'Words', bounds: { x: 48, y: 160, width: 96, height: 32 }, properties: {} },
    ] as DisplayWidget[] }, ['text'])
    const read = (document: DisplayDocument) => {
      const box = document.widgets.find((widget) => widget.id === 'box') as PlacedDisplayWidget
      const text = document.widgets.find((widget) => widget.id === 'text') as PlacedDisplayWidget
      expect(displayWidgetParent(document, text)?.id).toBe('box')
      const inner = displayContainerInnerBounds(box, document.theme)
      expect(text.bounds.y + text.bounds.height).toBeLessThanOrEqual(inner.y + inner.height)
      return { dx: text.bounds.x - box.bounds.x, dy: text.bounds.y - box.bounds.y }
    }
    const was = read(before)
    expect(read(resizeDisplayDocument(before, { width: 240, height: 320 }, '0'))).toEqual(was)
  })
})

describe('the Clock layout on small glass', () => {
  it.each([[128, 160], [128, 128], [80, 160], [160, 128], [240, 320]])('says the whole time, date and state at %ix%i', (width, height) => {
    const g = transportClockGeometry(width, height)
    for (const [text, box] of [['12:34:56', g.time], ['2026-12-29', g.date], ['NOT SYNCED', g.status]] as const) {
      expect(fitTftText(text, box.w, box.scale)).toBe(text)
      expect(box.x + box.w).toBeLessThanOrEqual(width)
    }
  })

  it('leaves the 240-pixel composition as it was', () => {
    const g = transportClockGeometry(240, 320)
    expect([g.time.x, g.time.w, g.time.scale, g.date.scale, g.status.scale]).toEqual([8, 224, 3, 2, 2])
  })
})

describe('Step Control decimals', () => {
  it('counts the minimum places as well as the step places', () => {
    const decimals = (min: number, step: number) =>
      displayStepDecimals({ type: 'Step Control', properties: { min, max: 10, step } })
    expect(decimals(0.5, 1)).toBe(1)
    expect(decimals(0, 0.25)).toBe(2)
    expect(decimals(0, 1)).toBe(0)
  })
})
