// A palette lookup is either a position (cycles once round the palette) or an
// amount (1 is the last colour). FastLED's default `LINEARBLEND` blends the last
// entry back into the first over indices 240..255, so an amount sampled with it
// goes dark or takes the first colour exactly where it is hottest or fullest.
// Every `ColorFromPalette` a sketch emits has to say which it is.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateCpp } from '../../../codegen/cppGenerator'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import type { StudioEdge, StudioNode } from '../../../state/graphStore'
import { samplePalette, samplePaletteClamped } from '../../../state/palettes/ledColor'
import { paletteBlendCpp, paletteLookup, paletteLookupCpp } from '../paletteLookup'

function node(id: string, nodeType: string, props: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: nodeType, nodeType, category: def?.category ?? 'pattern', properties: props,
      inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
    },
  } as unknown as StudioNode
}
const edge = (id: string, s: string, sh: string, t: string, th: string): StudioEdge =>
  ({ id, source: s, target: t, sourceHandle: sh, targetHandle: th }) as unknown as StudioEdge

function sketch(nodeType: string, props: Record<string, unknown> = {}): string {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  const out = def.outputs.find((port) => port.dataType === 'frame')!
  return generateCpp([node('p', nodeType, props), node('o', 'MatrixOutput')], [edge('e', 'p', out.id, 'o', 'frame')])
}

/** The top-level argument lists of every `ColorFromPalette(` call in `cpp`. */
function paletteCalls(cpp: string): string[][] {
  const calls: string[][] = []
  let from = 0
  for (;;) {
    const start = cpp.indexOf('ColorFromPalette(', from)
    if (start < 0) return calls
    const open = start + 'ColorFromPalette'.length
    let depth = 0, current = '', end = open
    const args: string[] = []
    for (let i = open; i < cpp.length; i++) {
      const c = cpp[i]
      if (c === '(') { depth++; if (depth === 1) continue }
      if (c === ')') { depth--; if (depth === 0) { args.push(current.trim()); end = i; break } }
      if (c === ',' && depth === 1) { args.push(current.trim()); current = ''; continue }
      current += c
    }
    calls.push(args)
    from = end + 1
  }
}

const PATTERN_SKETCHES = (): { type: string; cpp: string }[] => {
  const out: { type: string; cpp: string }[] = []
  for (const def of NODE_LIBRARY) {
    if (def.category !== 'pattern') continue
    if (!def.outputs.some((port) => port.dataType === 'frame')) continue
    out.push({ type: def.type, cpp: sketch(def.type) })
  }
  return out
}

describe('palette lookup helper', () => {
  it('picks the blend that matches the read', () => {
    expect(paletteBlendCpp('position')).toBe('LINEARBLEND')
    expect(paletteBlendCpp('amount')).toBe('LINEARBLEND_NOWRAP')
    expect(paletteLookupCpp('pal', '_h', 'amount')).toBe('ColorFromPalette(pal, _h, 255, LINEARBLEND_NOWRAP)')
    expect(paletteLookupCpp('pal', '_h', 'position', '_v')).toBe('ColorFromPalette(pal, _h, _v, LINEARBLEND)')
  })

  it('wraps a position and holds an amount in the preview', () => {
    expect(paletteLookup('fire', 1, 'position')).toEqual(samplePalette('fire', 1))
    expect(paletteLookup('fire', 1, 'amount')).toEqual(samplePaletteClamped('fire', 1))
    // 1 is the last colour for an amount, the first for a position.
    expect(paletteLookup('fire', 1, 'amount')).not.toEqual(paletteLookup('fire', 1, 'position'))
  })
})

describe('emitted palette lookups', () => {
  it('Fire reads heat as an amount in every style', () => {
    for (const fireStyle of ['classic', 'smoke', 'fire2012']) {
      const calls = paletteCalls(sketch('Fire', { fireStyle }))
      expect(calls.length, fireStyle).toBeGreaterThan(0)
      for (const args of calls) expect(args[3], fireStyle).toBe('LINEARBLEND_NOWRAP')
    }
  })

  it('Gauge reads its fraction of the scale as an amount', () => {
    const calls = paletteCalls(sketch('Gauge'))
    expect(calls.length).toBeGreaterThan(0)
    for (const args of calls) expect(args[3]).toBe('LINEARBLEND_NOWRAP')
  })

  it('a position keeps the wrapping blend', () => {
    const calls = paletteCalls(sketch('Plasma'))
    expect(calls.length).toBeGreaterThan(0)
    for (const args of calls) expect(args[3]).toBe('LINEARBLEND')
  })

  it('every pattern node names its blend on each ColorFromPalette call', () => {
    const offenders: string[] = []
    const sketches = PATTERN_SKETCHES()
    for (const { type, cpp } of sketches) {
      for (const args of paletteCalls(cpp)) {
        if (!/^LINEARBLEND(_NOWRAP)?$/.test(args[3] ?? '')) offenders.push(`${type}: ColorFromPalette(${args.join(', ')})`)
      }
    }
    expect(sketches.length).toBeGreaterThan(40)
    expect(offenders).toEqual([])
  })

  it('sees a call that leaves the blend to the default', () => {
    expect(paletteCalls('x = ColorFromPalette(pal, (uint8_t)(f(a, b) * 255));')).toEqual([['pal', '(uint8_t)(f(a, b) * 255)']])
  })

  it('names the blend at every call in the generators, including variants a default sweep misses', () => {
    // A palette wired or chosen by a property can hide a call from the sweep
    // above, so read the generators' source too.
    const root = join(process.cwd(), 'src', 'nodes')
    const offenders: string[] = []
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      let text: string
      try { text = readFileSync(join(root, dir.name, 'codegen.ts'), 'utf8') } catch { continue }
      text.split(/\r?\n/).forEach((line, index) => {
        if (!line.includes('ColorFromPalette(') || line.trim().startsWith('//')) return
        if (!/LINEARBLEND|paletteBlendCpp/.test(line)) offenders.push(`${dir.name}/codegen.ts:${index + 1}`)
      })
    }
    expect(offenders).toEqual([])
  })
})
