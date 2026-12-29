import { describe, it, expect } from 'vitest'
import { generateStreamReceiverSketch, streamLayoutForGraph, streamReceiverCapabilityNotes } from '../streamReceiverGenerator'
import type { StudioNode } from '../../../state/graphStore'

function node(id: string, nodeType: string, category: string, props: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties: props, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

const outputNode = node('out', 'MatrixOutput', 'output', { width: 8, height: 12, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 })

describe('streamed frames arrive already dimmed', () => {
  it('leaves a HUB75 panel at full brightness, not the Board\'s a second time', () => {
    const sketch = generateStreamReceiverSketch([
      node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1', brightness: 64 }),
      node('out', 'MatrixOutput', 'output', { form: 'hub75', chipset: 'HUB75', width: 64, height: 32 }),
    ])!
    expect(sketch).toContain('dma_display->setBrightness8(255);')
  })
})

describe('streamLayoutForGraph', () => {
  it('returns null without a MatrixOutput node', () => {
    expect(streamLayoutForGraph([])).toBeNull()
  })

  it('resolves width/height from MatrixOutput, with no table for row-major', () => {
    const layout = streamLayoutForGraph([outputNode])
    expect(layout).toEqual({ outputId: 'out', width: 8, height: 12, baud: 921600 })
  })

  // A 16 MHz AVR cannot make 921600: its divider lands on 1,000,000, 8.5 % off.
  it('streams to an AVR at a rate its UART can produce', () => {
    const nodes = [node('board', 'Board', 'hardware', { profileId: 'arduino-uno-r3-dip' }), outputNode]
    expect(streamLayoutForGraph(nodes)?.baud).toBe(1000000)
    expect(generateStreamReceiverSketch(nodes)).toContain('Serial.begin(1000000);')
  })

  // A display's layout calls `max`. Bare, it is ambiguous beside FastLED's on
  // the ArduinoCore-API boards, and the receiver did not build on an UNO R4.
  it('qualifies min and max, as the main sketches do', () => {
    const nodes = [node('board', 'Board', 'hardware', { profileId: 'arduino-uno-r4-wifi' }), outputNode,
      node('oled', 'InfoDisplay', 'output', { partId: 'sh1106-oled-128x64-i2c' })]
    const sketch = generateStreamReceiverSketch(nodes)!
    expect(sketch).toContain('fl::max(')
    expect(sketch).not.toMatch(/(?<![\w:.])max\(/)
  })

  it('carries the zig-zag table when serpentine is set', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 3, height: 2, serpentine: true })
    expect(streamLayoutForGraph([out])?.xyTable).toEqual([0, 1, 2, 5, 4, 3])
  })

  it('carries the panel table of a tiled layout', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 4, height: 4, layout: 'panels', tilesX: 2, tilesY: 2 })
    expect(streamLayoutForGraph([out])?.xyTable).toEqual([0, 1, 4, 5, 2, 3, 6, 7, 8, 9, 12, 13, 10, 11, 14, 15])
  })

  it('carries a custom XY map as written', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 2, height: 2, layout: 'custom', customXYMap: '[3,1,0,2]' })
    expect(streamLayoutForGraph([out])?.xyTable).toEqual([3, 1, 0, 2])
  })

  it('names no table for HUB75 even if stale wiring is set', () => {
    // Regression: serpentine is an addressable-strip wiring concept the HUB75
    // property editor hides, but switching a node's chipset from an
    // addressable one to HUB75 leaves the old stored value in place. Both the
    // sender (buildAdalightPacket) and receiver must agree it's a no-op here.
    const out = node('out', 'MatrixOutput', 'output', { form: 'hub75', width: 4, height: 4, chipset: 'HUB75', serpentine: true, layout: 'panels', tilesX: 2, tilesY: 2 })
    expect(streamLayoutForGraph([out])?.xyTable).toBeUndefined()
  })

  it.each(['strip', 'ring', 'corkscrew'])('streams a %s as its physical N-LED chain', (form) => {
    const out = node('out', 'MatrixOutput', 'output', {
      form, ledCount: 120, width: 16, height: 16, serpentine: true,
    })
    expect(streamLayoutForGraph([out])).toEqual({
      outputId: 'out', width: 120, height: 1, baud: 921600,
    })
  })

  it('resolves the explicitly selected LED output instead of silently using the first one', () => {
    const second = node('ice-output', 'MatrixOutput', 'output', {
      width: 24, height: 1, form: 'strip', ledCount: 24, chipset: 'WS2812B', colorOrder: 'RGB', dataPin: 18,
    })

    expect(streamLayoutForGraph([outputNode, second], 'ice-output')).toEqual({
      outputId: 'ice-output', width: 24, height: 1, baud: 921600,
    })
    expect(streamLayoutForGraph([outputNode, second], 'missing-output')).toBeNull()
  })
})

describe('generateStreamReceiverSketch', () => {
  it('returns null without a MatrixOutput node', () => {
    expect(generateStreamReceiverSketch([])).toBeNull()
  })

  it('bakes in the matrix dimensions and pin', () => {
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain('#define WIDTH 8')
    expect(sketch).toContain('#define HEIGHT 12')
    expect(sketch).toContain('#define DATA_PIN 5')
    expect(sketch).toContain('#define NUM_LEDS (WIDTH * HEIGHT)')
  })

  it('sanitizes MatrixOutput data and SPI clock pins', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      width: 8,
      height: 8,
      chipset: 'APA102',
      dataPin: -4,
      clockPin: 299,
    })
    const sketch = generateStreamReceiverSketch([out])!
    expect(sketch).toContain('#define DATA_PIN 0')
    expect(sketch).toContain('#define CLOCK_PIN 255')
  })

  it('initialises FastLED with the configured chipset/order', () => {
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS);')
  })

  it('makes the pixel-only Stereo VU limitation explicit in the sketch and UI note', () => {
    const vu = node('vu', 'StereoVuMeter', 'output', { enabled: true })
    expect(streamReceiverCapabilityNotes([outputNode, vu])).toEqual([
      'Live Stream sends only the selected LED output. Stereo VU rails stay off because the receiver has no audio engine.',
    ])
    expect(generateStreamReceiverSketch([outputNode, vu])).toContain(
      '// Stereo VU rails intentionally stay off: this pixel receiver has no audio engine.',
    )
    expect(streamReceiverCapabilityNotes([outputNode, node('off', 'StereoVuMeter', 'output', { enabled: false })])).toEqual([])
  })

  it('generates for the selected output hardware rather than the first output', () => {
    const second = node('ice-output', 'MatrixOutput', 'output', {
      width: 24, height: 1, form: 'strip', ledCount: 24, chipset: 'WS2812B', colorOrder: 'RGB', dataPin: 18,
    })
    const sketch = generateStreamReceiverSketch([outputNode, second], 'ice-output')!

    expect(sketch).toContain('#define WIDTH 24')
    expect(sketch).toContain('#define HEIGHT 1')
    expect(sketch).toContain('#define DATA_PIN 18')
    expect(sketch).toContain('FastLED.addLeds<WS2812B, DATA_PIN, RGB>(leds, NUM_LEDS);')
    expect(sketch).not.toContain('#define DATA_PIN 5')
  })

  it('does not apply master brightness twice to already-adjusted stream pixels', () => {
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain('FastLED.setBrightness(255);')
    expect(sketch).not.toContain('FastLED.setBrightness(200);')
  })

  it('keeps the Board power cap while streaming at full brightness', () => {
    const board = node('board', 'Board', 'output', { powerLimit: true, milliamps: 1500 })
    const sketch = generateStreamReceiverSketch([board, outputNode])!
    expect(sketch).toContain('FastLED.setMaxPowerInVoltsAndMilliamps(5, 1500);')
    expect(generateStreamReceiverSketch([outputNode])!).not.toContain('setMaxPowerInVoltsAndMilliamps')
    const hub75 = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'HUB75' })
    expect(generateStreamReceiverSketch([board, hub75])!).not.toContain('setMaxPowerInVoltsAndMilliamps')
  })

  it('holds a configured I2S amplifier quiet while receiving LED frames', () => {
    const amplifier = node('amp', 'Amplifier', 'output', {
      model: 'max98357a-i2s-amplifier',
      i2sBclk: 14,
      i2sLrc: 15,
      i2sDout: 16,
    })
    const sketch = generateStreamReceiverSketch([outputNode, amplifier])!

    expect(sketch).toContain('#define AMP_I2S_BCLK 14')
    expect(sketch).toContain('#define AMP_I2S_LRC  15')
    expect(sketch).toContain('#define AMP_I2S_DOUT 16')
    expect(sketch).toContain('pinMode(AMP_I2S_BCLK, OUTPUT); digitalWrite(AMP_I2S_BCLK, LOW);')
    expect(sketch.indexOf('pinMode(AMP_I2S_BCLK')).toBeLessThan(sketch.indexOf('FastLED.addLeds<'))
  })

  it('implements the Adalight sync + checksum handshake', () => {
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain("'A', 'd', 'a'")
    expect(sketch).toContain('chk != (uint8_t)(hi ^ lo ^ 0x55)')
    expect(sketch).toContain('FastLED.show();')
  })

  it('reads exactly NUM_LEDS RGB triples with no XY()/serpentine remap of its own', () => {
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain('for (uint16_t i = 0; i < NUM_LEDS; i++)')
    expect(sketch).not.toContain('uint16_t XY(')
  })

  it('bounds every byte read with a timeout instead of hanging forever on a dropped byte', () => {
    // Regression: the receiver used to busy-wait on `while (!Serial.available()) {}`
    // with no timeout at every header/payload byte. A single byte lost to a UART RX
    // overflow (e.g. during FastLED.show()'s interrupts-disabled window) would
    // desync it permanently — the LEDs freeze with no error visible to the host,
    // since the write side never learns the receiver stopped consuming bytes.
    const sketch = generateStreamReceiverSketch([outputNode])!
    expect(sketch).toContain('#define READ_TIMEOUT_MS')
    expect(sketch).toContain('int readByte()')
    expect(sketch).not.toContain('while (!Serial.available()) {}')
  })

  it('emits CLOCK_PIN only for SPI chipsets', () => {
    const clockless = generateStreamReceiverSketch([outputNode])!
    expect(clockless).not.toContain('CLOCK_PIN')

    const spi = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'APA102', clockPin: 7 })
    const spiSketch = generateStreamReceiverSketch([spi])!
    expect(spiSketch).toContain('#define CLOCK_PIN 7')
  })

  describe('HUB75 (docs/design/hub75-output.md)', () => {
    const hub75Out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'HUB75' })

    it('drives the DMA library instead of FastLED addLeds/show', () => {
      const sketch = generateStreamReceiverSketch([hub75Out])!
      expect(sketch).toContain('#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>')
      expect(sketch).toContain('MatrixPanel_I2S_DMA *dma_display = nullptr;')
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 1, _hub75Pins);')
      expect(sketch).toContain('dma_display = new MatrixPanel_I2S_DMA(_hub75Cfg);')
      expect(sketch).not.toContain('#define DATA_PIN')
      expect(sketch).not.toContain('FastLED.addLeds<')
      expect(sketch).not.toContain('FastLED.show();')
      // Still reads exactly NUM_LEDS triples via the same Adalight handshake —
      // only the setup/output step differs.
      expect(sketch).toContain("'A', 'd', 'a'")
      expect(sketch).toContain('leds[i] = CRGB(r, g, bl);')
      expect(sketch).toContain('for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {')
      expect(sketch).toContain('dma_display->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
    })

    it('drives a single-row panel chain via chain_length', () => {
      const chainedOut = node('out', 'MatrixOutput', 'output', {
        width: 24, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 3, tilesY: 1,
      })
      const sketch = generateStreamReceiverSketch([chainedOut])!
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 3, _hub75Pins);')
    })

    it('drives a folded 2D panel grid via VirtualMatrixPanel_T', () => {
      const gridOut = node('out', 'MatrixOutput', 'output', {
        width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2,
      })
      const sketch = generateStreamReceiverSketch([gridOut])!
      expect(sketch).toContain('#include <ESP32-HUB75-VirtualMatrixPanel_T.hpp>')
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 4, _hub75Pins);')
      expect(sketch).toContain('hub75Virtual = new VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN>(2, 2, 8, 8);')
      expect(sketch).toContain('hub75Virtual->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
    })

    it('remaps rotated HUB75 panel tiles through a coord table before drawing', () => {
      const rotatedOut = node('out', 'MatrixOutput', 'output', {
        width: 16, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 1, tileRotations: '0,90',
      })
      const sketch = generateStreamReceiverSketch([rotatedOut])!
      expect(sketch).toContain('const uint16_t _hub75CoordMap[NUM_LEDS] PROGMEM = {')
      expect(sketch).toContain('uint16_t _hub75XY = pgm_read_word(&_hub75CoordMap[_y * WIDTH + _x]);')
      expect(sketch).toContain('dma_display->drawPixelRGB888(_hub75XY & 0xFF, _hub75XY >> 8, _c.r, _c.g, _c.b);')
    })
  })
})
