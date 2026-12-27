import { describe, expect, it } from 'vitest'
import { buildPatternRenderers } from '../showGenerator'
import type { GroupRegistry } from '../../state/graphEvaluator'
import type { StudioNode } from '../../state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] } }) as unknown as StudioNode

const render = (...code: string[]) => buildPatternRenderers(['g'], {
  g: {
    nodes: [node('c', 'Code', { globalCode: '', code: code.join('\n') }), node('go', 'GroupOutput')],
    edges: [{ id: 'e', source: 'c', sourceHandle: 'frame', target: 'go', targetHandle: 'frame' }],
  },
} as unknown as GroupRegistry).functions[0]

describe('a collected pattern that calls FastLED.show itself', () => {
  it('keeps the rest of a line that also shows', () => {
    const fn = render(
      'if (random8() > 9) { fill_solid(leds, NUM_LEDS, CRGB::Red); FastLED.show(); }',
      'leds[0] = CRGB::Blue; FastLED.show();',
    )
    expect(fn).toContain('if (random8() > 9) { fill_solid(leds, NUM_LEDS, CRGB::Red); }')
    expect(fn).toMatch(/leds\[0\] = CRGB::Blue;\n/)
    expect(fn).not.toContain('FastLED.show')
  })

  it('does not hand the next statement to an if or else that only showed', () => {
    const fn = render(
      'if (random8() > 9)',
      '  FastLED.show();',
      'leds[0] = CRGB::Blue;',
      'if (random8() > 9) leds[1] = CRGB::Red; else FastLED.show();',
      'leds[2] = CRGB::Blue;',
    )
    expect(fn).toMatch(/if \(random8\(\) > 9\)\s*\{\}\s*leds\[0\]/)
    expect(fn).toMatch(/else \{\}\s*leds\[2\]/)
    expect(fn).not.toContain('FastLED.show')
  })

  it('leaves a comment or a string naming the call alone', () => {
    const fn = render('// FastLED.show(); is left to the show', 'Serial.print("FastLED.show();");')
    expect(fn).toContain('// FastLED.show(); is left to the show')
    expect(fn).toContain('"FastLED.show();"')
  })
})
