import { describe, expect, it } from 'vitest'
import type { DisplayDocument, DisplayWidgetType, PlacedDisplayWidget } from '../displayDocument'
import { defaultDisplayWidgetProperties } from '../displayRegistry'
import { createDisplayDocument, displayLayoutIssues } from '../displayEditor'

/**
 * A widget placed by hand on a round glass. The templates stay inside the
 * circle by construction (`smallAndRoundTemplates.test.ts`); this is the
 * warning for a box the author put where the glass does not show it.
 */

function widget(
  id: string,
  type: DisplayWidgetType,
  [x, y, width, height]: [number, number, number, number],
): PlacedDisplayWidget {
  return { id, type, label: id, bounds: { x, y, width, height }, properties: defaultDisplayWidgetProperties(type) }
}

function glass(widgets: PlacedDisplayWidget[], width = 240, height = 240): DisplayDocument {
  return { ...createDisplayDocument('panel', width, height), widgets }
}

const bezel = (document: DisplayDocument, round = true) => (
  displayLayoutIssues(document, 'touch-tft', null, round).filter((issue) => issue.code === 'bezel')
)

describe('a hand-placed widget on a round glass', () => {
  it('says when a corner of its box is outside the circle', () => {
    const issues = bezel(glass([widget('Title', 'Text', [0, 0, 120, 32])]))
    expect(issues).toEqual([{
      widgetId: 'Title',
      code: 'bezel',
      message: 'Title is partly outside the round glass, so its corners do not show.',
    }])
  })

  it('says nothing for a box inside the circle', () => {
    // The square inscribed in a 240 circle is 169 pixels a side.
    expect(bezel(glass([widget('Title', 'Text', [40, 40, 160, 160])]))).toEqual([])
    expect(bezel(glass([widget('Wide', 'Text', [8, 104, 224, 32])]))).toEqual([])
  })

  it('says nothing on a rectangular glass', () => {
    expect(bezel(glass([widget('Title', 'Text', [0, 0, 120, 32])]), false)).toEqual([])
    expect(displayLayoutIssues(glass([widget('Title', 'Text', [0, 0, 120, 32])]))).toEqual([])
  })

  it('checks a control the same way', () => {
    expect(bezel(glass([widget('Play', 'Button', [176, 176, 64, 56])]))).toHaveLength(1)
    expect(bezel(glass([widget('Play', 'Button', [88, 176, 64, 48])]))).toEqual([])
  })

  it('takes an Arc Gauge as its ring, so one the width of the glass fits', () => {
    expect(bezel(glass([widget('Level', 'Arc Gauge', [0, 0, 240, 240])]))).toEqual([])
    expect(bezel(glass([widget('Level', 'Arc Gauge', [0, 0, 120, 120])]))).toHaveLength(1)
    expect(bezel(glass([widget('Level', 'Arc Gauge', [60, 60, 120, 120])]))).toEqual([])
  })

  it('leaves a Container to the widgets in front of it', () => {
    expect(bezel(glass([widget('Frame', 'Container', [0, 0, 240, 240])]))).toEqual([])
  })

  it('takes an image as large as the glass as a backdrop, and a smaller one as a box', () => {
    expect(bezel(glass([widget('Backdrop', 'Image/Icon', [0, 0, 240, 240])]))).toEqual([])
    expect(bezel(glass([widget('Logo', 'Image/Icon', [0, 0, 64, 64])]))).toHaveLength(1)
  })

  it('reports a widget beyond the screen once, as beyond the screen', () => {
    const issues = displayLayoutIssues(glass([widget('Title', 'Text', [200, 100, 80, 32])]), 'touch-tft', null, true)
    expect(issues.map((issue) => issue.code)).toEqual(['bounds'])
  })

  it('uses the circle of the shorter side', () => {
    // No round glass is catalogued that is not square; the rule still holds.
    expect(bezel(glass([widget('Title', 'Text', [40, 100, 160, 40])], 240, 280))).toEqual([])
    expect(bezel(glass([widget('Title', 'Text', [40, 0, 160, 40])], 240, 280))).toHaveLength(1)
  })
})
