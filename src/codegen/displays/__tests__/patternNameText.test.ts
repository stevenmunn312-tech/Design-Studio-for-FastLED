import { describe, expect, it } from 'vitest'
import { cppStringLiteral } from '../../../state/displays/displayText'
import { readDisplaySourceField } from '../../../state/displays/displaySourceFields'
import type { DisplaySignal } from '../../../state/displays/displaySignal'
import { encodePhoneLiveValue, type PhoneLiveItem } from '../../../state/displays/phoneLive'
import { evaluateGraphFull } from '../../../state/graphEvaluator'
import type { GroupRegistry } from '../../../state/evaluator/types'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { shownPattern } from '../../../state/patterns/patternSelection'
import { patternNameTableCpp } from '../patternThumbnailCpp'

/** A long pattern name is cut once, by one rule, wherever it is shown. */
describe('a pattern name over 63 bytes', () => {
  const item = (dataType: PhoneLiveItem['dataType'], field: string): PhoneLiveItem => (
    { widgetId: 'w', type: dataType === 'string' ? 'Text' : 'Pattern Browser', dataType, field })

  it.each([
    ['Latin', 'x'.repeat(70), `${'x'.repeat(60)}...`],
    ['Cyrillic', `a${'ж'.repeat(40)}`, `a${'ж'.repeat(29)}...`],
    ['Chinese', `ab${'漢'.repeat(30)}`, `ab${'漢'.repeat(19)}...`],
    ['an emoji on the cut', `${'x'.repeat(58)}😀tail`, `${'x'.repeat(58)}...`],
    ['a name that just fits', 'x'.repeat(63), 'x'.repeat(63)],
    ['a line break', 'Night\nDrive', 'Night Drive'],
  ])('reads the same on the board and in the preview: %s', (_, name, shown) => {
    const selection = { ids: ['g'], names: [name], activeIndex: 0, count: 1 }
    const signal: DisplaySignal = { kind: 'slideshow', selection }
    expect(patternNameTableCpp('show', [name])).toContain(`_patName_show_0[] PROGMEM = ${cppStringLiteral(shown)};`)
    // The Pattern Browser, and a Text bound to the name: on a panel, then on a page.
    expect(shownPattern(selection)?.name).toBe(shown)
    expect(readDisplaySourceField(signal, 'patternName')).toBe(shown)
    expect(encodePhoneLiveValue(item('patternselect', 'selection'), selection)).toEqual([shown, 1, 1])
    expect(encodePhoneLiveValue(item('string', 'patternName'), readDisplaySourceField(signal, 'patternName'))).toBe(shown)
  })

  it('travels in full on a fixed screen, as far as the board’s does', () => {
    const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode => {
      const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
      return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
        label: nodeType, nodeType, category: definition?.category ?? 'output', properties: { ...libraryDefaults(nodeType), ...properties },
        inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [] } } as StudioNode
    }
    const edge = (source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge => (
      { id: `${source}-${target}-${targetHandle}`, source, sourceHandle, target, targetHandle } as StudioEdge)
    const groups = { a: { nodes: [node('fill', 'SolidColor'), node('end', 'GroupOutput')], edges: [edge('fill', 'frame', 'end', 'frame')] } } as unknown as GroupRegistry
    /** Every picture the panel draws while the name travels past. */
    const film = (id: string, name: string) => {
      useGraphStore.setState({ graphs: { a: { id: 'a', name, nodes: [], edges: [] } } } as never)
      const nodes = [node('set', 'PatternCollection', { patternIds: ['a'] }), node(`show-${id}`, 'PatternSlideshow'), node('out', 'MatrixOutput', { width: 8, height: 8 }),
        node(`tft-${id}`, 'TransportDisplay', { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Show Status' })]
      const edges = [edge('set', 'patternset', `show-${id}`, 'patternset'), edge(`show-${id}`, 'frame', 'out', 'frame'), edge(`show-${id}`, 'display', `tft-${id}`, 'display')]
      return Array.from({ length: 50 }, (_, step) => JSON.stringify(
        evaluateGraphFull(nodes, edges, step * 30, 8, 8, groups, true).outputs.get(`tft-${id}`)!.surface)).join()
    }
    // The two differ past the 48th byte and before the 60th.
    expect(film('one', `${'x'.repeat(50)}AAAAAAAA`)).not.toBe(film('two', `${'x'.repeat(50)}BBBBBBBB`))
  })
})
