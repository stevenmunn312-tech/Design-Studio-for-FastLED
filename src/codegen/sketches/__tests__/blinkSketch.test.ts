import { describe, expect, it } from 'vitest'
import { BLINK_SERIAL_BAUD, BLINK_SERIAL_MARKER, generateBlinkSketch } from '../blinkSketch'

describe('generateBlinkSketch', () => {
  const sketch = generateBlinkSketch()

  it('needs no library, so a missing or broken one cannot fail it', () => {
    expect(sketch).not.toMatch(/#include/)
    expect(sketch).not.toMatch(/FastLED\.|CRGB/)
  })

  it('touches the built-in LED only where the core names one', () => {
    const guarded = sketch.split('#ifdef LED_BUILTIN').slice(1).map((part) => part.split(/#else|#endif/)[0])
    const outside = sketch.replace(/#ifdef LED_BUILTIN[\s\S]*?#endif/g, '')
    expect(guarded.join('')).toMatch(/pinMode\(LED_BUILTIN, OUTPUT\)/)
    expect(outside).not.toMatch(/LED_BUILTIN/)
  })

  it('counts on the serial port for a board with no LED to watch', () => {
    expect(sketch).toContain(`Serial.begin(${BLINK_SERIAL_BAUD});`)
    expect(sketch).toContain(`Serial.print(F("${BLINK_SERIAL_MARKER} "));`)
    expect(sketch).toMatch(/#else\s+Serial\.println\(F\(" \(this board names no built-in LED\)"\)\);/)
  })

  it('balances its conditionals', () => {
    expect(sketch.match(/#ifdef/g)?.length).toBe(sketch.match(/#endif/g)?.length)
  })
})
