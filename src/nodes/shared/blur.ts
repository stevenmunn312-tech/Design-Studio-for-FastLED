// FastLED 3.10.5's blur (fl/gfx/blur.cpp.hpp), byte for byte: along a line,
// every pixel keeps `255-amount` of itself and seeps `amount>>1` into both
// neighbours. `blur1d` is one pass along a string; `blur2d` is that pass over
// every row and then every column. The Blur node's preview and the Code node's
// `blur1d`/`blur2d` both run this; the sketch calls FastLED's own.

import { scale8 } from './lib8tion'

interface Pixel { r: number; g: number; b: number }

/** Blur `count` lines of `length` pixels in place; `at(line, i)` is pixel `i` of a line. */
export function blurLines(amount: number, count: number, length: number, at: (line: number, i: number) => Pixel): void {
  const keep = 255 - amount, seep = amount >> 1
  for (let line = 0; line < count; line++) {
    let carry: Pixel = { r: 0, g: 0, b: 0 }
    for (let i = 0; i < length; i++) {
      const px = at(line, i)
      const part = { r: scale8(px.r, seep), g: scale8(px.g, seep), b: scale8(px.b, seep) }
      if (i) {
        const prev = at(line, i - 1)
        prev.r = Math.min(255, prev.r + part.r); prev.g = Math.min(255, prev.g + part.g); prev.b = Math.min(255, prev.b + part.b)
      }
      px.r = Math.min(255, scale8(px.r, keep) + carry.r)
      px.g = Math.min(255, scale8(px.g, keep) + carry.g)
      px.b = Math.min(255, scale8(px.b, keep) + carry.b)
      carry = part
    }
  }
}
