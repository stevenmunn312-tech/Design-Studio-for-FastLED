import { describe, expect, it } from 'vitest'
import { NODE_DESCRIPTIONS, NODE_LIBRARY } from '../../../state/nodeLibrary'
import { nodeSearchRank, searchNodes } from '../nodeSearch'

describe('node search', () => {
  it('finds nodes by type, category and description, not only by label', () => {
    const solid = NODE_LIBRARY.find((n) => n.type === 'SolidColor')!
    expect(nodeSearchRank(solid, 'solidcolor')).toBe(2)
    const described = NODE_LIBRARY.find((def) => {
      const description = NODE_DESCRIPTIONS[def.type] ?? ''
      const word = description.split(/\W+/).find((w) => w.length > 6)
      return !!word && !def.label.toLowerCase().includes(word.toLowerCase())
    })!
    const word = (NODE_DESCRIPTIONS[described.type] ?? '').split(/\W+/).find((w) => w.length > 6)!
    expect(searchNodes(NODE_LIBRARY, word)).toContain(described)
  })

  it('lists label matches before matches found only in descriptions', () => {
    const results = searchNodes(NODE_LIBRARY, 'color')
    const firstDescriptionOnly = results.findIndex((def) => nodeSearchRank(def, 'color') === 3)
    const lastLabelMatch = results.map((def) => nodeSearchRank(def, 'color')).lastIndexOf(1)
    expect(lastLabelMatch).toBeGreaterThanOrEqual(0)
    if (firstDescriptionOnly >= 0) expect(lastLabelMatch).toBeLessThan(firstDescriptionOnly)
  })
})
