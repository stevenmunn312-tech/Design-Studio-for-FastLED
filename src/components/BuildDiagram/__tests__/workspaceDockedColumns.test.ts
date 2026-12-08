import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * `.workspace` and `.workspaceDocked` tie on specificity, so whichever comes
 * later in the file wins. A second `@media (max-width: 1280px)` block near the
 * end once re-declared the two-column grid after the docked override, and a
 * docked diagram collapsed into a 300px column at 1280px. jsdom has no layout
 * engine to catch it, so the order is asserted against the stylesheet.
 */
const CSS = readFileSync(resolve(process.cwd(), 'src/components/BuildDiagram/BuildDiagramWorkspace.module.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')

interface Declaration { media: string; selector: string; index: number; columns: string }

/** Every top-level or @media rule that sets grid-template-columns, in file order. */
function columnDeclarations(source: string): Declaration[] {
  const found: Declaration[] = []
  const rule = /([^{}]+)\{([^{}]*)\}/g
  const media = /@media([^{]+)\{/g
  const blocks: Array<{ query: string; start: number; end: number }> = []
  for (let match = media.exec(source); match; match = media.exec(source)) {
    let depth = 1
    let at = match.index + match[0].length
    while (depth > 0 && at < source.length) {
      if (source[at] === '{') depth += 1
      if (source[at] === '}') depth -= 1
      at += 1
    }
    blocks.push({ query: match[1].trim(), start: match.index, end: at })
  }
  for (let match = rule.exec(source); match; match = rule.exec(source)) {
    if (!/grid-template-columns/.test(match[2])) continue
    const block = blocks.find((candidate) => match!.index > candidate.start && match!.index < candidate.end)
    const selector = match[1].replace(/@media[^{]*$/, '').trim()
    const columns = /grid-template-columns:\s*([^;]+);/.exec(match[2])?.[1].replace(/\s+/g, ' ').trim() ?? ''
    found.push({ media: block?.query ?? '', selector, index: match.index, columns })
  }
  return found
}

describe('Build Diagram docked columns', () => {
  it('lets the docked rule win at every breakpoint that sets the grid', () => {
    const declarations = columnDeclarations(CSS)
    const queries = new Set(declarations.map((declaration) => declaration.media))
    expect(queries.has('(max-width: 1280px)')).toBe(true)
    for (const query of queries) {
      const lastPlain = Math.max(-1, ...declarations
        // A single column is what the docked rule asks for anyway.
        .filter((declaration) => declaration.media === query && declaration.selector === '.workspace'
          && declaration.columns !== 'minmax(0, 1fr)')
        .map((declaration) => declaration.index))
      if (lastPlain < 0) continue
      // Any breakpoint at or below a docked override must keep it last.
      const docked = declarations.filter((declaration) => declaration.selector === '.workspaceDocked'
        && declaration.index > lastPlain)
      expect(docked.length, `a .workspaceDocked rule follows the last two-column .workspace rule at ${query || 'top level'}`).toBeGreaterThan(0)
    }
  })

  it('declares one 1280px block', () => {
    expect(CSS.match(/@media \(max-width: 1280px\)/g)).toHaveLength(1)
  })
})
