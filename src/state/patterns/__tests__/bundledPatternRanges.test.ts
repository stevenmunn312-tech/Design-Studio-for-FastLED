import { describe, expect, it } from 'vitest'
import { BUNDLED_PATTERNS } from '../bundledPatterns'
import { propertyMetaFor } from '../../nodeLibrary'

/*
 * A stored number outside its slider's range cannot be shown or re-entered by
 * the control that edits it. Ranges come from the metadata the controls draw.
 */
describe('bundled pattern values against their controls', () => {
  it('sit inside each slider range, wired or not, nested groups included', () => {
    const outside: string[] = []
    let checked = 0
    for (const pattern of BUNDLED_PATTERNS) {
      const graphs = [pattern.subgraph, ...Object.values(pattern.groups ?? {})]
      for (const node of graphs.flatMap((graph) => graph.nodes)) {
        const nodeType = String(node.data.nodeType)
        const properties = (node.data.properties ?? {}) as Record<string, unknown>
        for (const [key, value] of Object.entries(properties)) {
          // A numeric string reaches the node as its number.
          if (typeof value !== 'number' && !(typeof value === 'string' && value.trim() !== '')) continue
          const number = Number(value)
          if (Number.isNaN(number)) continue
          const meta = propertyMetaFor(nodeType, key, properties)
          if (meta?.control !== 'slider') continue
          checked += 1
          if (number >= meta.min && number <= meta.max) continue
          outside.push(`${pattern.name}: ${nodeType}.${key} (${node.id}) is ${value}, range ${meta.min} to ${meta.max}`)
        }
      }
    }
    expect(checked).toBeGreaterThan(1000)
    expect(outside).toEqual([])
  })
})
