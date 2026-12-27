import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { cppCode, pruneCpp } from '../cppReachability'
import type { StudioNode, StudioEdge } from '../../state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] } }) as unknown as StudioNode

describe('apostrophes that open no character literal', () => {
  it('keeps the code after a digit separator visible to the cleanup passes', () => {
    const source = "int big = 1'000;\nint wide = 0xFF'FF;\nvoid used() { }\nvoid loop() { used(); go(big + wide); char c = 'a'; }"
    expect(cppCode(source)).toContain('void used()')
    expect(pruneCpp(source)).toBe(source)
  })

  it('keeps a Code node helper and its variable when a number is written with separators', () => {
    const cpp = generateCpp([
      node('c1', 'Code', {
        globalCode: "uint32_t period = 1'000;\nvoid spin() { fill_solid(leds, NUM_LEDS, CRGB::Red); }",
        code: "if (millis() % period < 1'000) spin();",
      }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ], [{ id: 'e', source: 'c1', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as unknown as StudioEdge])
    expect(cpp).toContain("uint32_t period = 1'000;")
    expect(cpp).toContain('void spin()')
    expect(cpp).toContain('void setup()')
  })

  it('does not let an apostrophe in a directive swallow the following lines', () => {
    const source = "#warning can't happen\nvoid used() { }\nvoid loop() { used(); char c = 'x'; }"
    expect(cppCode(source)).toContain('void used()')
  })

  it('carries a comment ending in a backslash onto the next line', () => {
    expect(cppCode('// note \\\nstill comment\nint a;')).toBe('         \n             \nint a;')
  })

  it.each([
    "'\\''", "'\\\\'", "'\"'", "u8'a'", "L'a'", '"http://x"', 'R"("\' //)"',
  ])('masks the literal %s and nothing after it', (literal) => {
    const masked = cppCode(`auto v = ${literal}; int after;`)
    expect(masked).toMatch(/; int after;$/)
    expect(masked).not.toContain('//')
  })
})
