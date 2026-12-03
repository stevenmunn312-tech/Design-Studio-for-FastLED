import { afterEach, describe, expect, it } from 'vitest'
import { registerParts, resetRegisteredPartsForTests } from '../../../build/parts/partCatalogue'
import type { PartManifest } from '../../../build/parts/manifest/partManifest'
import { PART_MANIFEST_VERSION } from '../../../build/parts/manifest/vocabulary'
import { buildGraphDiagnostics } from '../../../utils/validateGraph'
import type { StudioNode } from '../../graphStore'
import { libraryDefaults, NODE_LIBRARY } from '../../nodeLibrary'
import type { DisplayDocument, DisplayWidgetType, PlacedDisplayWidget } from '../displayDocument'
import { defaultDisplayWidgetProperties, displayWidgetPortId } from '../displayRegistry'
import { createDisplayDocument, displayLayoutIssues, displayLiveTextWidgets } from '../displayEditor'
import { montserratFace, montserratLines, montserratTextWidth } from '../displayTextExtent'

/**
 * A widget placed by hand on a round glass. The templates stay inside the
 * circle by construction (`smallAndRoundTemplates.test.ts`); this is the
 * warning for a box the author put where the glass does not show it.
 */

function widget(
  id: string,
  type: DisplayWidgetType,
  [x, y, width, height]: [number, number, number, number],
  properties: Record<string, unknown> = {},
): PlacedDisplayWidget {
  return {
    id, type, label: id, bounds: { x, y, width, height },
    properties: { ...defaultDisplayWidgetProperties(type), ...properties } as PlacedDisplayWidget['properties'],
  }
}

function glass(widgets: PlacedDisplayWidget[], width = 240, height = 240): DisplayDocument {
  return { ...createDisplayDocument('panel', width, height), widgets }
}

const bezel = (document: DisplayDocument, round = true, live: ReadonlySet<string> = new Set()) => (
  displayLayoutIssues(document, 'touch-tft', null, round, live).filter((issue) => issue.code === 'bezel')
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

describe('what a round glass judges', () => {
  it('measures text as the firmware draws it, in the pinned Montserrat', () => {
    const face = montserratFace(16)
    expect(face).toBe(montserratFace(17))
    // Closing spaces take no room; a wider string takes more.
    expect(montserratTextWidth('OK  ', face)).toBe(montserratTextWidth('OK', face))
    expect(montserratTextWidth('OKOK', face)).toBe(2 * montserratTextWidth('OK', face))
    // Breaks after a space where the next word would not fit, and cuts a word too long for a line.
    expect(montserratLines('one two three', face, montserratTextWidth('one two ', face), true)).toEqual(['one two ', 'three'])
    expect(montserratLines('one two', face, 1000, false)).toEqual(['one two'])
    expect(montserratLines('abcdefgh', face, montserratTextWidth('abc', face), true)).toEqual(['abc', 'def', 'gh'])
  })

  it('judges a Text by its words, not the box it fills', () => {
    // A wide box near the top: its corners are off the glass, a short centred word is not.
    expect(bezel(glass([widget('OK', 'Text', [20, 20, 200, 32], { text: 'OK', align: 'center' })]))).toEqual([])
    // The same word set left starts in the cut corner.
    expect(bezel(glass([widget('OK', 'Text', [20, 20, 200, 32], { text: 'OK', align: 'left' })]))).toHaveLength(1)
    // Words that wrap across the whole row reach the corners too.
    expect(bezel(glass([widget('OK', 'Text', [20, 20, 200, 32], { text: 'A long title that fills the row', align: 'center' })]))).toHaveLength(1)
  })

  it('judges a Text whose words come from the graph by its box', () => {
    const document = glass([widget('OK', 'Text', [20, 20, 200, 32], { text: 'OK', align: 'center' })])
    const live = displayLiveTextWidgets(document, [displayWidgetPortId('OK', 'value')])
    expect([...live]).toEqual(['OK'])
    expect(bezel(document, true, live)).toHaveLength(1)
    expect([...displayLiveTextWidgets(document, ['enabled'])]).toEqual([])
  })

  it('judges a reading by its widest text', () => {
    // A Timecode near the top: M:SS, or H:MM:SS, sits well inside; a Button in that box does not.
    expect(bezel(glass([widget('Time', 'Timecode', [60, 20, 160, 32])]))).toEqual([])
    expect(bezel(glass([widget('Time', 'Timecode', [60, 20, 160, 32], { showHours: true })]))).toEqual([])
    expect(bezel(glass([widget('Go', 'Button', [60, 20, 160, 32])]))).toHaveLength(1)
  })

  it('takes a box with the theme\'s rounded corners', () => {
    const square = glass([widget('Go', 'Button', [24, 24, 192, 192])])
    expect(bezel({ ...square, theme: { ...square.theme, cornerRadius: 40 } })).toEqual([])
    expect(bezel({ ...square, theme: { ...square.theme, cornerRadius: 0 } })).toHaveLength(1)
  })

  it('takes a Dial as its ring, so one the width of the glass fits', () => {
    expect(bezel(glass([widget('Level', 'Dial', [0, 0, 240, 240])]))).toEqual([])
    expect(bezel(glass([widget('Level', 'Dial', [0, 0, 120, 120])]))).toHaveLength(1)
  })

  it('judges a caption by its own line', () => {
    expect(bezel(glass([widget('Go', 'Button', [50, 20, 140, 170], { showLabel: true })]))).toEqual([])
    const long = { ...widget('Go', 'Button', [50, 20, 140, 170], { showLabel: true }), label: 'A caption longer than the box' }
    expect(bezel(glass([long]))).toHaveLength(1)
  })
})

describe('Graph Health', () => {
  afterEach(() => resetRegisteredPartsForTests())

  function panelNode(partId: string): StudioNode {
    const definition = NODE_LIBRARY.find((entry) => entry.type === 'TransportDisplay')!
    return {
      id: 'tft', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'Round panel', nodeType: 'TransportDisplay', category: definition.category,
        properties: { ...libraryDefaults('TransportDisplay'), partId, tftRotation: '0', tftLayout: 'Custom design', displayId: 'screen' },
        inputs: definition.inputs, outputs: definition.outputs,
      },
    } as unknown as StudioNode
  }
  const part = (partId: string, round: boolean) => ({
    manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId, label: `Test ${partId}`,
    partTypes: ['TransportDisplay'], categories: [], verification: 'reviewed',
    sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
    dimensionsMm: { width: 35, height: 35 }, pinLabelsLeftToRight: ['GND', 'VCC', 'SCL', 'SDA', 'RST', 'DC', 'CS', 'BL'], supplyRail: 'v3v3',
    display: { controller: 'GC9A01', resolutionPx: [240, 240], interface: '4-wire SPI', touchController: null },
    tftPanel: { colorOrder: 'BGR', mirroredColumns: true, invert: true, ...(round ? { round: true } : {}) },
  }) as unknown as PartManifest

  it('says which widgets a round glass cuts off, once for the panel', () => {
    registerParts([part('test-round', true), part('test-flat', false)], 'downloaded')
    const document = { ...createDisplayDocument('screen', 240, 240), widgets: [
      widget('Title', 'Text', [0, 0, 120, 32]), widget('Play', 'Button', [176, 176, 64, 56]), widget('Middle', 'Button', [88, 104, 64, 32]),
    ] }
    const cards = buildGraphDiagnostics([panelNode('test-round')], [], { displayDocuments: { screen: document } })
    const card = cards.find((entry) => entry.id === 'tft-round-glass')
    expect(card).toMatchObject({ severity: 'warning', nodeIds: ['tft'], screenDesignId: 'screen' })
    expect(card?.message).toContain('Title and Play on Round panel')
    const flat = buildGraphDiagnostics([panelNode('test-flat')], [], { displayDocuments: { screen: document } })
    expect(flat.some((entry) => entry.id === 'tft-round-glass')).toBe(false)
  })
})
