import { describe, expect, it } from 'vitest'
import { textColumns, textLetterSpacing } from '../font'

describe('textLetterSpacing', () => {
  it('keeps the slider range as it is', () => {
    expect([0, 1, 4].map((value) => textLetterSpacing(value))).toEqual([0, 1, 4])
    expect(textLetterSpacing(undefined)).toBe(1)
  })

  it('bounds a value no layout could hold', () => {
    // 5e9 used to throw "Invalid array length" out of textColumns.
    const spacing = textLetterSpacing(5e9)
    expect(spacing).toBe(32)
    expect(() => textColumns('HI', undefined, spacing)).not.toThrow()
    expect(textLetterSpacing(-3)).toBe(0)
    expect(textLetterSpacing('wide')).toBe(1)
    expect(textLetterSpacing(Infinity)).toBe(1)
  })
})
