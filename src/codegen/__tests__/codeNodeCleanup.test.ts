import { describe, expect, it } from 'vitest'
import { generateCpp } from '../cppGenerator'
import { withoutUnreadLocals } from '../cppCleanup'
import { pruneCpp } from '../cppReachability'
import { foldConstants } from '../cppSpecialize'
import type { StudioNode, StudioEdge } from '../../state/graphStore'

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) =>
  ({ id, type: 'studioNode', position: { x: 0, y: 0 }, data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] } }) as unknown as StudioNode
const out = node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB' })
const run = (globalCode: string, code: string) =>
  generateCpp([node('c1', 'Code', { globalCode, code }), out],
    [{ id: 'e', source: 'c1', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' } as unknown as StudioEdge])
const fill = 'fill_solid(leds, NUM_LEDS, CRGB::Red);'

describe('Code node enums in the finished sketch', () => {
  it('keeps a plain enum used only through its enumerators', () => {
    const cpp = run('enum Mode { IDLE, RUNNING };\nint state = IDLE;',
      'if (state == IDLE) state = RUNNING;\nfill_solid(leds, NUM_LEDS, state == RUNNING ? CRGB::Red : CRGB::Blue);')
    expect(cpp).toContain('enum Mode { IDLE, RUNNING };')
    expect(cpp).toContain('int state = IDLE;')
  })

  it('keeps scoped, explicitly valued and unnamed enums that are used', () => {
    const source = [
      'enum class Mode : uint8_t { IDLE, RUNNING };',
      'enum Step { SLOW = 2, FAST = (1 << 3), };',
      'enum { LIMIT = 4 };',
      'enum Unused { NEVER };',
      'void setup() {}',
      'void loop() { use(Mode::IDLE, FAST, LIMIT); }',
    ].join('\n')
    const result = pruneCpp(source)
    expect(result).toContain('enum class Mode')
    expect(result).toContain('enum Step')
    expect(result).toContain('enum { LIMIT = 4 };')
    expect(result).not.toContain('enum Unused')
  })
})

describe('removing an unread declaration', () => {
  it.each([
    'unsigned int', 'long int', 'unsigned long', 'unsigned long long', 'signed int', 'short',
    'unsigned', 'static unsigned long', 'const unsigned int', 'volatile long', 'static const long int',
  ])('takes every type word of `%s` with it', (type) => {
    const source = `void loop() {\n  ${type} spare = 0;\n  go();\n}`
    expect(withoutUnreadLocals(source)).toBe('void loop() {\n  go();\n}')
  })

  it('takes every type word of a write-only variable and its stores', () => {
    const result = withoutUnreadLocals('void loop() {\n  unsigned long last = 0;\n  last = 5;\n  go();\n}')
    expect(result).not.toMatch(/\b(?:unsigned|long|last)\b/)
  })

  it('keeps the whole declaration behind a word it does not know', () => {
    const source = 'void loop() {\n  MY_ATTR int spare = 0;\n  go();\n}'
    expect(withoutUnreadLocals(source)).toBe(source)
  })

  it('leaves no stray type word in a sketch with unread Code node variables', () => {
    for (const cpp of [
      run('', `unsigned int spare = 0;\n${fill}`),
      run('unsigned int speed = 3;', fill),
      run('', `long int spare = 0;\n${fill}`),
    ]) {
      expect(cpp).not.toMatch(/^\s*(?:unsigned|long)\s*$/m)
      expect(cpp).not.toMatch(/\b(?:spare|speed)\b/)
    }
  })
})

describe('a bool that something else can write', () => {
  const loop = (...body: string[]) => ['void loop() {', '  static bool flag = false;', ...body, '}'].join('\n')

  it.each([
    'bool& r = flag; r = !r; go(r);',
    'bool &r(flag); r = !r; go(r);',
    'auto& r = flag; r = !r; go(r);',
    'bool& r = pick ? flag : other; r = !r;',
    'bool* p = &flag; *p = true; go(flag);',
    'bool* p = (bool*)&flag; *p = true;',
    'Toggle t = { flag }; t.flip(); go(flag);',
    'toggle(flag); go(flag);',
  ])('is not folded to a literal: %s', (body) => {
    const source = loop(`  ${body}`)
    expect(foldConstants(source)).toBe(source)
  })

  it('is not folded when a function hands out a reference to it', () => {
    const source = `static bool flag = false;\nbool& ref() { return flag; }\nvoid loop() { ref() = true; go(flag); }`
    expect(foldConstants(source)).toBe(source)
  })

  it('still folds when it is only read, bit-and included', () => {
    expect(foldConstants(loop('  go(mask & flag); if (flag) go(1);'))).not.toContain('flag')
  })

  it('stays a variable in the sketch when a Code node writes it through a reference', () => {
    const cpp = run('', 'static bool flag = false;\nbool& r = flag;\nr = !r;\nfill_solid(leds, NUM_LEDS, r ? CRGB::Red : CRGB::Blue);')
    expect(cpp).toContain('bool& r = flag;')
    expect(cpp).toContain('static bool flag = false;')
  })
})
