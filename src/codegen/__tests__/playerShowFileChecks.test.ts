import { describe, expect, it } from 'vitest'
import { generatePlayerSketch } from '../playerSketchGenerator'

/*
 * The SD player reads a .show file it did not write and writes files a host
 * streams to it. A short or corrupt file once read garbage into the event
 * table (and an event count of 0xFFFFFFFF asked malloc for 24 GB), and a
 * failed card write still answered "A" and "DONE" over a truncated file.
 */

const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }

function body(sketch: string, signature: string): string {
  const start = sketch.indexOf(signature)
  expect(start).toBeGreaterThan(-1)
  return sketch.slice(start, sketch.indexOf('\n}\n', start))
}

describe('SD player file checks', () => {
  const sketch = generatePlayerSketch({}, renderers, {})

  it('refuses a show file it cannot read whole', () => {
    const loader = body(sketch, 'bool loadShowFile(const char* path) {')
    expect(loader).toContain("if (f.read(header, 15) != 15 || header[0]!='S'")
    // The count is bounded by the bytes left before anything is allocated.
    expect(loader.indexOf('if (count > (uint32_t)f.available() / 6) { f.close(); return false; }'))
      .toBeLessThan(loader.indexOf('malloc('))
    expect(loader).toContain('if (f.read(evBuf, 6) != 6) {')
    expect(loader).toContain('if (f.read(fb, 4) != 4) {')
    // No event read is left unchecked.
    expect(loader).not.toMatch(/\bf\.read\((?:evBuf|fb|header), \d+\);/)
    // A failed allocation leaves no stale count over a null table.
    expect(loader.indexOf('eventCount = 0;')).toBeLessThan(loader.indexOf('malloc('))
  })

  it('stops a transfer at a failed card write', () => {
    const receive = body(sketch, 'static bool provReceive(const String& path, uint32_t size) {')
    expect(receive).toContain('if (f.write(block, want) != want) {')
    expect(receive.indexOf('if (f.write(block, want) != want) {')).toBeLessThan(receive.indexOf('Serial.println("A");'))
    expect(receive).toContain('bool complete = f.size() == size;')
    expect(receive.indexOf('if (!complete) {')).toBeLessThan(receive.indexOf('Serial.println("DONE");'))
  })

  it('keeps every emitted line of both functions balanced in its quotes', () => {
    for (const fn of [body(sketch, 'bool loadShowFile('), body(sketch, 'static bool provReceive(')]) {
      for (const line of fn.split('\n')) {
        const quotes = line.replace(/\\"/g, '').replace(/'"'/g, '').match(/"/g)?.length ?? 0
        expect(quotes % 2, line).toBe(0)
      }
    }
  })
})
