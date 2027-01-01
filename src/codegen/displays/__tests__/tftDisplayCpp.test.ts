import { describe, it, expect } from 'vitest'
import {
  TFT_DISPLAY_CPP_FORWARD,
  TFT_DISPLAY_CPP_INCLUDES,
  TFT_PANEL_RAM_BYTES,
  tftDisplayHelperProfile,
  tftDisplayHelpersCpp,
  tftDisplayGlobalCpp,
  tftDisplayLoopCpp,
  tftDisplaySetupCpp,
  type TftDisplayEmit,
} from '../tftDisplayCpp'
import { cppStringLiteral } from '../../../state/displays/displayText'
import { DISPLAY_FONT } from '../../../state/displays/displayFont'

const { w: FONT_W, h: FONT_H } = DISPLAY_FONT
const DEFAULT_FONT = DISPLAY_FONT
import {
  TFT_ROTATIONS, tftMadctl, tftRotatedSize, tftWindowOrigin, type TftRotation,
} from '../../../state/displays/tftSurface'
import { TFT_CONTROLLERS } from '../../../state/displays/__tests__/tftFixtures'
import {
  TRANSPORT_COLORS, TRANSPORT_PICTURE_INTERVAL_MS,
  fixedTransportGeometry, nowPlayingGeometry, showStatusGeometry, transportPictureBox,
} from '../../../state/displays/transportDisplay'

const st7789 = TFT_CONTROLLERS.ST7789
const st7789v = TFT_CONTROLLERS.ST7789V

const emit = (over: Partial<TftDisplayEmit> = {}): TftDisplayEmit => ({
  id: 'tft1',
  controller: st7789,
  rotation: '0',
  layout: 'Now Playing',
  csPin: 5, dcPin: 16, resetPin: 17, sckPin: 18, mosiPin: 23, backlightPin: 4,
  enabledExpr: 'true',
  dateTimeExpr: null,
  titleExpr: '_title', artistExpr: '_artist', patternNameExpr: '_pattern',
  elapsedExpr: '_elapsed', durationExpr: '_duration', progressExpr: '_progress',
  playingExpr: '_playing', volumeExpr: '_volume',
  patternIndexExpr: '_index', patternCountExpr: '_count',
  ...over,
})

const helpers = tftDisplayHelpersCpp()

/** One rotation per distinct mounted size of the 240x320 panel (portrait and landscape). */
const MOUNTED_SIZE_ROTATIONS: TftRotation[] = ['0', '90']

describe('per-sketch helper specialization', () => {
  it('sizes a clock panel for only the cache and helpers it reads', () => {
    const profile = tftDisplayHelperProfile([emit({ layout: 'Clock' })])
    const source = tftDisplayHelpersCpp(profile)

    expect(profile).toMatchObject({ textSlots: 3, valueSlots: 0, spi: true, parallel: false })
    expect(source).toContain('#define TFT_TEXT_SLOTS 3')
    expect(source).toContain('#define TFT_VALUE_SLOTS 0')
    expect(source).not.toContain('int32_t value[TFT_VALUE_SLOTS]')
    expect(source).not.toContain('_tftValueDirty')
    expect(source).not.toContain('static void _tftBar(')
    expect(source).not.toContain('static long _tftWhole(')
    expect(source).not.toContain('static void _tftTime(')
    expect(source).not.toContain('static void _tftArt(')
    expect(source).not.toContain('bool parallel;')
    expect(source).not.toContain('uint8_t d[8];')
    expect(source).toContain('SPI.transfer(value);')
  })

  it('removes SPI state and calls from a parallel-only sketch', () => {
    const panel = emit({
      layout: 'Waiting',
      parallel: { dataPins: [1, 2, 3, 4, 5, 6, 7, 8], wrPin: 9, rdPin: 10 },
    })
    const source = tftDisplayHelpersCpp(tftDisplayHelperProfile([panel]))

    expect(source).not.toContain('SPISettings')
    expect(source).not.toMatch(/\bSPI\./)
    expect(source).not.toContain('bool parallel;')
    expect(source).toContain('uint8_t d[8];')
    expect(source).toContain('digitalWrite(p.wr, HIGH);')
  })

  // pictureLines() outlines the picture's frame with _tftRect, so a Show
  // Status panel with a picture called a helper no profile had emitted.
  it('brings the rectangle helper in with a Show Status picture', () => {
    const panel = emit({ layout: 'Show Status', picture: { pixels: 'leds', width: 32, height: 8 } })
    const profile = tftDisplayHelperProfile([panel])
    expect(profile).toMatchObject({ picture: true, rect: true })
    expect(tftDisplayHelpersCpp(profile)).toContain('static void _tftRect(')
    expect(tftDisplayLoopCpp(panel).join('\n')).toContain('_tftRect(_tft_tft1,')
  })

  it('keeps the discriminator only when both transports occur', () => {
    const source = tftDisplayHelpersCpp(tftDisplayHelperProfile([
      emit(),
      emit({ id: 'parallel', parallel: { dataPins: [1, 2, 3, 4, 5, 6, 7, 8], wrPin: 9, rdPin: 10 } }),
    ]))

    expect(source).toContain('bool parallel;')
    expect(source).toContain('if (!p.parallel) { SPI.transfer(value); return; }')
  })
})

describe('the sketch preamble', () => {
  // The Arduino .ino preprocessor hoists a prototype for every function above
  // all user type definitions, so a helper taking TftPanel& fails to compile on
  // a line no generator wrote. The forward declaration is the fix; this only
  // pins that it names the struct the helpers actually define.
  it('forward-declares the struct the helpers define', () => {
    expect(TFT_DISPLAY_CPP_FORWARD).toBe('struct TftPanel;')
    expect(helpers).toContain('struct TftPanel {')
    expect(helpers).toMatch(/TftPanel\s*&/)
  })

  // Unlike the OLED, which bit-bangs and needs nothing, this panel is driven
  // through the Arduino SPI library. Stated rather than assumed.
  it('names the include the driver needs', () => {
    expect(TFT_DISPLAY_CPP_INCLUDES).toContain('#include <SPI.h>')
    expect(helpers).toContain('SPI.beginTransaction')
    expect(helpers).toContain('SPI.endTransaction')
    expect(helpers).toContain('SPI.begin(sck, miso, mosi, -1);')
    expect(helpers).toContain('#elif defined(ESP8266)')
    expect(helpers).toContain('SPI.pins(sck, MISO, mosi, -1);')
  })
})

describe('the emitted driver', () => {
  it('carries the shared font metrics rather than its own', () => {
    expect(helpers).toContain(`#define TFT_FONT_W    ${FONT_W}`)
    expect(helpers).toContain(`#define TFT_FONT_H    ${FONT_H}`)
  })

  // A glyph table typed out again is a glyph that differs from the preview.
  it('generates its glyph table from the shared font', () => {
    const expected = cppStringLiteral(
      Object.keys(DEFAULT_FONT.glyphs).filter((ch) => ch.length === 1).sort().join(''),
    )
    expect(helpers).toContain(`static const char _tftChars[] PROGMEM = ${expected};`)
    expect(helpers).toContain('static const uint8_t _tftFont[')
  })

  // Generated C++ lives inside a TypeScript template literal, where a backtick
  // in a comment terminates the template. It has cost this repo a build twice.
  it('contains no backtick that would terminate its own template', () => {
    // The glyph list is the one place a backtick belongs: it is a character
    // the font draws, and it arrives by interpolation, not in the template.
    const withoutGlyphList = helpers.split('\n')
      .filter((line) => !line.startsWith('static const char _tftChars[]')).join('\n')
    expect(withoutGlyphList).not.toContain('`')
  })

  // Fixed buffers and snprintf in generated loop code, never an Arduino String
  // reallocating once per LED frame.
  it('uses fixed buffers rather than Arduino String', () => {
    expect(helpers).not.toMatch(/\bString\b/)
    expect(helpers).toContain('snprintf')
  })

  // Wall-clock, never a frame counter: an LED loop's rate depends on the strip
  // length, so pacing on frames would run the panel at a different speed on
  // every build.
  it('paces itself on the wall clock', () => {
    expect(helpers).toContain('#define TFT_MIN_INTERVAL_MS')
    expect(helpers).toContain('#define TFT_REFRESH_MS')
    expect(helpers).toMatch(/uint32_t now = millis\(\)/)
  })

  // No framebuffer: a 240x240 frame is 115 KB and does not fit beside FastLED
  // and audio. Fields cache what they last said instead.
  it('caches fields rather than frames', () => {
    expect(helpers).toContain('char text[TFT_TEXT_SLOTS][TFT_SLOT_CHARS + 1];')
    expect(helpers).toContain('int32_t value[TFT_VALUE_SLOTS];')
    expect(helpers).not.toMatch(/uint16_t\s+buf\[/)
  })

  // Casting a NaN or an infinity to an integer type is undefined behaviour,
  // and these values come off a graph edge: an unwired port, a count that has
  // not arrived, a division that went wrong upstream.
  it('never casts a wire float straight to an integer', () => {
    expect(helpers).toContain('static long _tftWhole(float value)')
    expect(helpers).toContain('static long _tftFloorWhole(float value)')
    const loops = [
      tftDisplayLoopCpp(emit()).join('\n'),
      tftDisplayLoopCpp(emit({ layout: 'Show Status' })).join('\n'),
    ].join('\n')
    expect(loops).not.toMatch(/\(long\)\s*(lroundf|floorf)/)
  })

  it('costs hundreds of bytes of RAM, not thousands', () => {
    expect(TFT_PANEL_RAM_BYTES).toBeGreaterThan(200)
    expect(TFT_PANEL_RAM_BYTES).toBeLessThan(1024)
  })

  // Both catalogued IPS panels are wired normally-black. Without INVON the
  // panel renders a photographic negative.
  it('can invert the panel', () => {
    expect(helpers).toContain('#define TFT_INVON')
    expect(helpers).toContain('invert ? TFT_INVON : TFT_INVOFF')
  })

  // The picture is the LEDs' own canvas, packed the way rgb565() packs it in
  // the preview, a row at a time through a small buffer and no frame buffer.
  it('streams the picture by nearest LED, packed as the preview packs it', () => {
    expect(helpers).toContain('static uint8_t line[')
    expect(helpers).toContain('((c.r & 0xF8) << 8) | ((c.g & 0xFC) << 3) | (c.b >> 3)')
    expect(helpers).toContain('row[px * srcW / w]')
  })

  it('brings every colour from the shared table', () => {
    expect(helpers).toContain(`#define TFT_C_BG      0x${(TRANSPORT_COLORS.background).toString(16).padStart(4, '0').toUpperCase()}`)
    expect(helpers).toContain(`#define TFT_C_ACCENT  0x${(TRANSPORT_COLORS.accent).toString(16).padStart(4, '0').toUpperCase()}`)
  })
})

describe('setup', () => {
  it('declares one panel per node', () => {
    // The panel and its enable latch: touch sampling reads the latch, and it
    // runs before this panel's own loop lines, so it cannot be a loop local.
    expect(tftDisplayGlobalCpp(emit())).toBe(
      ['static TftPanel _tft_tft1;', 'static bool _tftOn_tft1 = true;'].join('\n'),
    )
  })

  it('hands the driver the pins the node was given', () => {
    const line = tftDisplaySetupCpp(emit()).join('\n')
    expect(line).toContain('_tftBegin(_tft_tft1, 5, 16, 17, 18, 23, 4,')
  })

  // The offsets every ST7789 library carries as a hand-written table, derived
  // here instead. Without them the picture sits off the glass with a band of
  // noise down one edge, which reads as a wiring fault.
  it.each(TFT_ROTATIONS)('emits the derived window origin at %s degrees', (rotation) => {
    const line = tftDisplaySetupCpp(emit({ rotation: rotation as TftRotation })).join('\n')
    const size = tftRotatedSize(st7789, rotation as TftRotation)
    const origin = tftWindowOrigin(st7789, rotation as TftRotation)
    const madctl = tftMadctl(st7789, rotation as TftRotation)
    expect(line).toContain(`${size.width}, ${size.height}, ${origin.col}, ${origin.row}, `
      + `0x${madctl.toString(16).padStart(2, '0')}`)
  })

  it('gives the 240x240 panel its eighty-row offset when it is mounted upside down', () => {
    expect(tftDisplaySetupCpp(emit({ rotation: '180' })).join('\n')).toContain('240, 240, 0, 80,')
  })

  it('needs no offset for the panel whose glass fills its frame memory', () => {
    const line = tftDisplaySetupCpp(emit({ controller: st7789v, rotation: '180' })).join('\n')
    expect(line).toContain('240, 320, 0, 0,')
  })

  it('tells the driver there is no backlight to drive', () => {
    expect(tftDisplaySetupCpp(emit({ backlightPin: 255 })).join('\n')).toContain(', 255, 240, 240,')
    expect(helpers).toContain('if (p.bl == 255) return;')
  })
})

describe('the loop', () => {
  const nowPlaying = tftDisplayLoopCpp(emit()).join('\n')
  const fixedTransport = tftDisplayLoopCpp(emit({ layout: 'Fixed Transport' })).join('\n')
  const showStatus = tftDisplayLoopCpp(emit({ layout: 'Show Status' })).join('\n')

  // Every coordinate comes from the shared geometry, resolved for this panel's
  // mounted size, rather than being written out again. It is the only reason
  // the panel and its preview can be claimed to match.
  it('emits Now Playing coordinates from the shared geometry', () => {
    const g = nowPlayingGeometry(240, 240)
    expect(nowPlaying).toContain(`${g.title.x}, ${g.title.y}, ${g.title.w}, ${g.title.h}, ${g.title.scale}, 1,`)
    expect(nowPlaying).toContain(`_tftBar(_tft_tft1, ${g.progress.x}, ${g.progress.y}, ${g.progress.w}, ${g.progress.h},`)
  })

  it('emits Show Status coordinates from the shared geometry', () => {
    const g = showStatusGeometry(240, 240)
    expect(showStatus).toContain(`${g.pattern.x}, ${g.pattern.y}, ${g.pattern.w}, ${g.pattern.h}, ${g.pattern.scale},`)
    expect(showStatus).toContain(`${g.status.x}, ${g.status.y}, ${g.status.w}, ${g.status.h}, ${g.status.scale},`)
  })

  it('emits Fixed Transport buttons from the shared geometry', () => {
    const g = fixedTransportGeometry(240, 240)
    expect(fixedTransport).toContain(`_tftRect(_tft_tft1, ${g.previous.rect.x}, ${g.previous.rect.y}, ${g.previous.rect.w}, ${g.previous.rect.h},`)
    expect(fixedTransport).toContain(`_tftRect(_tft_tft1, ${g.playPause.rect.x}, ${g.playPause.rect.y}, ${g.playPause.rect.w}, ${g.playPause.rect.h},`)
    expect(fixedTransport).toContain('"PREV"')
    expect(fixedTransport).toContain('"NEXT"')
  })

  it('resolves the geometry for the size the panel is mounted at', () => {
    const rotated = tftDisplayLoopCpp(emit({ controller: st7789v, rotation: '90' })).join('\n')
    const g = nowPlayingGeometry(320, 240)
    expect(rotated).toContain(`${g.title.x}, ${g.title.y}, ${g.title.w}, ${g.title.h},`)
    expect(rotated).not.toContain(`${nowPlayingGeometry(240, 320).title.y}, ${g.title.w},`)
  })

  // Short-circuiting past the dirty check leaves the cache stale behind a full
  // repaint, and the next pass then reports a change that already happened.
  it('always evaluates change detection, even on a full repaint', () => {
    for (const src of [nowPlaying, fixedTransport, showStatus]) {
      // A name's field checks its own cache inside _tftName, full repaint or not.
      expect(src).toMatch(/_tftName\(_tft_tft1, \d+, [^;]*, _tftFull_tft1\);/)
      expect(src).not.toMatch(/_tftFull_\w+ \|\| _tft(Text|Value)Dirty/)
    }
    for (const src of [nowPlaying, showStatus]) expect(src).toMatch(/_tftTextDirty\([^)]*\) \|\| _tftFull_/)
  })

  // A name too long for its row travels through it; nothing else on the glass does.
  it('hands every name to the scrolling field, and only names', () => {
    const names = (src: string) => [...src.matchAll(/_tftName\(_tft_tft1, (\d+), [^;]*?, (_tft\w+?)_tft1, /g)].map((m) => `${m[1]} ${m[2]}`)
    expect(names(nowPlaying)).toEqual(['0 _tftTitle', '1 _tftArtist', '2 _tftPattern'])
    expect(names(fixedTransport)).toEqual(['0 _tftTitle', '1 _tftPattern'])
    expect(names(showStatus)).toEqual(['0 _tftPattern'])
    expect(tftDisplayHelperProfile([emit({ layout: 'Now Playing' })]).scrollSlots).toBe(3)
    expect(tftDisplayHelperProfile([emit({ layout: 'Fixed Transport' })]).scrollSlots).toBe(2)
    expect(tftDisplayHelperProfile([emit({ layout: 'Show Status' })]).scrollSlots).toBe(1)
  })

  it('emits the scrolling field only for a sketch with a name to scroll', () => {
    const clock = tftDisplayHelpersCpp(tftDisplayHelperProfile([emit({ layout: 'Clock' })]))
    expect(clock).not.toContain('_tftName')
    expect(clock).not.toContain('TFT_SCROLL')
    expect(clock).not.toContain('scrollMs')
    const show = tftDisplayHelpersCpp(tftDisplayHelperProfile([emit({ layout: 'Show Status' })]))
    expect(show).toContain('static void _tftName(')
    expect(show).toContain('#define TFT_SCROLL_SLOTS 1')
    expect(show).toContain('#define TFT_SCROLL_STEP_MS 300')
    expect(show).toContain('uint32_t scrollMs[TFT_SCROLL_SLOTS];')
    // It reads the name in place, so nothing is cut at the cache's length.
    expect(show).toContain('_tftCell(p, x, y, w, h, at, shown, capacity, offset, period, scale, color, background);')
  })

  it('scrolls a fixture name only when it is too long for its row', () => {
    const status = (name: string) => emit({
      layout: 'LED Status', ledStatus: { name, formLabel: 'LED String', ledCount: 144, enabledExpr: 'true', brightnessExpr: '1.0f' },
    })
    const short = status('LED String')
    expect(tftDisplayHelperProfile([short]).scrollSlots).toBe(0)
    expect(tftDisplayLoopCpp(short).join('\n')).not.toContain('_tftName(')
    // The preview's own cut of a name longer than a text holds.
    expect(tftDisplayLoopCpp(status('x'.repeat(80))).join('\n')).toContain(`"${'x'.repeat(60)}..."`)
    const long = status('Front of house chandelier ring')
    expect(tftDisplayHelperProfile([long]).scrollSlots).toBe(1)
    expect(tftDisplayLoopCpp(long).join('\n')).toContain('_tftName(_tft_tft1, 0, ')
  })

  // Two fields sharing a slot would each report the other dirty forever, and
  // the panel would repaint both every pass for the rest of the run.
  it.each([['Now Playing', nowPlaying], ['Fixed Transport', fixedTransport], ['Show Status', showStatus]])(
    'gives every %s field its own cache slot', (_layout, src) => {
      const used = (pattern: RegExp) => [...src.matchAll(pattern)].map((m) => m[1])
      // Show Status draws no bars or indicators, so it caches no numeric
      // fields at all; an empty set is still a set with no collisions.
      const text = used(/_tft(?:TextDirty|Name)\(_tft_tft1, (\d+),/g)
      expect(text.length).toBeGreaterThan(0)
      for (const slots of [text, used(/_tftValueDirty\(_tft_tft1, (\d+),/g)]) {
        expect(new Set(slots).size).toBe(slots.length)
      }
    },
  )

  // A bar's value moves every frame and the bar it draws does not, so the
  // driver compares the pixels it would fill rather than the float behind them.
  it('compares bars by the pixels they would fill', () => {
    expect(nowPlaying).toMatch(/_tftValueDirty\(_tft_tft1, \d+, _tftBarFill\(/)
    expect(fixedTransport).toMatch(/_tftValueDirty\(_tft_tft1, \d+, _tftBarFill\(/)
  })

  it('drops the backlight for a disabled panel and leaves it alone', () => {
    expect(nowPlaying).toContain('_tftBacklight(_tft_tft1, _tftOn_tft1);')
    expect(nowPlaying).toContain('if (_tftOn_tft1 && _tftPaint(_tft_tft1, _tftFull_tft1))')
  })

  // An empty frame rather than a black square, so no picture reads as
  // missing instead of as LEDs that are black.
  it('frames the picture slot when there is no picture', () => {
    const g = nowPlayingGeometry(240, 240)
    expect(nowPlaying).toContain(`_tftRect(_tft_tft1, ${g.picture.x}, ${g.picture.y}, ${g.picture.w}, ${g.picture.h}, TFT_C_FRAME);`)
    expect(nowPlaying).not.toContain('_tftPicture(')
  })

  it('streams the LED canvas into the shared box at its own pace', () => {
    const g = nowPlayingGeometry(240, 240)
    const box = transportPictureBox(16, 16, g.picture)
    const src = tftDisplayLoopCpp(emit({ picture: { pixels: 'leds', width: 16, height: 16 } })).join('\n')
    expect(src).toContain(`_tftPicture(_tft_tft1, ${box.x}, ${box.y}, ${box.w}, ${box.h}, leds, 16, 16);`)
    expect(src).toContain(`(uint32_t)(millis() - _tftPictureMs_tft1) >= ${TRANSPORT_PICTURE_INTERVAL_MS}u`)
    expect(src).toContain('TFT_C_FRAME')
    expect(tftDisplayGlobalCpp(emit({ picture: { pixels: 'leds', width: 16, height: 16 } })))
      .toContain('static uint32_t _tftPictureMs_tft1 = 0;')
  })

  // Show Status pictures the slideshow's LEDs at the shared rect, and is
  // text-only without a picture — no streamer, no frame and no numeric cache
  // slot, so nothing dead is emitted for it.
  it.each(MOUNTED_SIZE_ROTATIONS)('streams Show Status from the shared geometry at %s', (rotation) => {
    const size = tftRotatedSize(st7789v, rotation)
    const g = showStatusGeometry(size.width, size.height)
    const panel = emit({
      layout: 'Show Status', controller: st7789v, rotation,
      picture: { pixels: 'leds', width: 32, height: 8 },
    })
    const box = transportPictureBox(32, 8, g.picture)
    const src = tftDisplayLoopCpp(panel).join('\n')
    expect(src).toContain(`_tftPicture(_tft_tft1, ${box.x}, ${box.y}, ${box.w}, ${box.h}, leds, 32, 8);`)
    const profile = tftDisplayHelperProfile([panel])
    expect(profile).toMatchObject({ picture: true, valueSlots: 0 })
    const helpers = tftDisplayHelpersCpp(profile)
    expect(helpers).toContain('static void _tftPicture(')
    expect(helpers).toContain('SPI.writeBytes(data, count);')
  })

  it('emits no picture machinery for a Show Status panel without one', () => {
    expect(showStatus).not.toContain('_tftPicture')
    expect(showStatus).not.toContain('_tftValueDirty')
    expect(showStatus).not.toContain('TFT_C_FRAME')
    const profile = tftDisplayHelperProfile([emit({ layout: 'Show Status' })])
    expect(profile).toMatchObject({ picture: false, valueSlots: 0 })
    const source = tftDisplayHelpersCpp(profile)
    expect(source).not.toContain('static void _tftPicture(')
    expect(source).not.toContain('static uint8_t line[')
    expect(source).not.toContain('_tftValueDirty')
  })

  // Text and fills were a byte per SPI transfer, and text one window and
  // three transactions per lit font pixel. Both now go out in blocks.
  it('sends fills and glyph cells as block writes', () => {
    const source = tftDisplayHelpersCpp(tftDisplayHelperProfile([emit({ layout: 'Show Status' })]))
    const body = (name: string) => {
      const start = source.indexOf(`static void ${name}(`)
      expect(start, name).toBeGreaterThan(-1)
      return source.slice(start, source.indexOf('\n}\n', start))
    }
    // One window per text cell, never one fill per lit pixel.
    const cell = body('_tftCell')
    expect(cell).not.toContain('_tftFillRect')
    expect(cell.match(/_tftPixelsBegin\(/g)).toHaveLength(1)
    expect(cell).toContain('lit ? color : background')
    expect(cell).toContain('_tftWriteBytes(p, block, used);')
    const run = body('_tftRun')
    expect(run).not.toContain('_tftWrite8')
    expect(run).toContain('_tftWriteBytes(p, block, pixels * 2);')
    // The SPI block write folds to writeBytes on the ESP cores.
    expect(source).toContain('#if defined(ESP32) || defined(ESP8266)\n  SPI.writeBytes(data, count);')
  })

  /*
   * Erasing a cell and then drawing over it left the cell blank between the
   * two writes, and the panel's scan caught that blank as flicker on every
   * repaint, changed or not. Each pixel now goes out once, in its final colour.
   */
  it('writes no pixel twice on a repaint, so text does not flicker', () => {
    const profile = tftDisplayHelperProfile([emit({ layout: 'Show Status' }), emit({ layout: 'Fixed Transport' })])
    const source = tftDisplayHelpersCpp(profile)
    const body = (name: string) => {
      const start = source.indexOf(`static void ${name}(`)
      expect(start, name).toBeGreaterThan(-1)
      return source.slice(start, source.indexOf('\n}\n', start))
    }
    // A field and a scrolling name paint their whole cell in one pass, no fill first.
    for (const name of ['_tftField', '_tftName']) {
      expect(body(name), name).not.toContain('_tftFillRect')
      expect(body(name), name).toContain('_tftCell(')
    }
    // A button's face is filled around its label, never under it.
    const buttons = fixedTransport.split('\n').filter((line) => /_tftFillRect|_tftFillAround/.test(line))
    expect(buttons.some((line) => line.includes('_tftFillAround('))).toBe(true)
    expect(buttons.filter((line) => line.includes('_tftFillRect('))).toEqual([])
  })

  it('keeps the parallel arm out of an SPI-only build', () => {
    const spiOnly = tftDisplayHelpersCpp(tftDisplayHelperProfile([emit({ layout: 'Show Status' })]))
    expect(spiOnly).not.toMatch(/p\.parallel|p\.d\[b\]|p\.wr\b/)
    const parallelOnly = tftDisplayHelpersCpp(tftDisplayHelperProfile([emit({
      layout: 'Show Status', parallel: { dataPins: [1, 2, 3, 4, 5, 6, 7, 8], wrPin: 9, rdPin: 10 },
    })]))
    expect(parallelOnly).not.toMatch(/\bSPI\./)
    expect(parallelOnly).toContain('for (uint32_t i = 0; i < count; i++) _tftWrite8(p, data[i]);')
  })

  // Neither the picture nor a static label changes while the sketch runs, so
  // comparing them every pass would be work with a known answer.
  it('draws the unchanging parts only on a full repaint', () => {
    expect(nowPlaying).toMatch(/if \(_tftFull_tft1\) _tftField\(_tft_tft1, [^)]*"VOL"/)
    expect(fixedTransport).toMatch(/if \(_tftFull_tft1\) _tftField\(_tft_tft1, [^)]*"VOL"/)
  })

  // The same refusal showStatusOrdinalText() makes in the browser.
  it('refuses to invent an ordinal with no collection', () => {
    expect(showStatus).toContain('"NO PATTERNS"')
    expect(showStatus).toContain('if (_tftCount_tft1 <= 0)')
  })

  // Previous and Next change the pattern on the LEDs, so there is no browsed
  // candidate to name: one pattern, one ordinal.
  it('names only the running pattern', () => {
    expect(showStatus).toContain('_tftState_tft1 = _tftCount_tft1 <= 0 ? "" : "PLAYING";')
    expect(showStatus).not.toMatch(/BROWSING|_tftBrowsing|_tftHigh/)
    expect([...showStatus.matchAll(/long (_tftAt\w+) =/g)].length).toBe(1)
  })

  it('uses fixed buffers rather than Arduino String', () => {
    for (const src of [nowPlaying, showStatus]) {
      expect(src).not.toMatch(/\bString\b/)
      expect(src).not.toContain('`')
    }
  })
})

// Derived rather than listed, the way emittedSymbols.test.ts does it: whatever
// the loop calls or names, the helpers have to define. Adding a field to a
// layout and forgetting its macro is a compile error on the bench otherwise.
describe('everything the loop reaches for', () => {
  const sources = [
    tftDisplayLoopCpp(emit()).join('\n'),
    tftDisplayLoopCpp(emit({ layout: 'Show Status' })).join('\n'),
    tftDisplaySetupCpp(emit()).join('\n'),
  ].join('\n')

  it('is a helper the driver defines', () => {
    const called = new Set([...sources.matchAll(/\b(_tft[A-Za-z0-9_]*)\s*\(/g)].map((m) => m[1]))
    expect(called.size).toBeGreaterThan(0)
    for (const name of called) {
      expect(helpers, `${name} is called but never defined`).toMatch(
        new RegExp(String.raw`\b${name}\s*\(`),
      )
    }
  })

  it('is a colour the driver defines', () => {
    const used = new Set([...sources.matchAll(/\b(TFT_C_[A-Z]+)\b/g)].map((m) => m[1]))
    expect(used.size).toBeGreaterThan(0)
    for (const macro of used) {
      expect(helpers, `${macro} is used but never defined`).toContain(`#define ${macro}`)
    }
  })

  it('is a cache slot the struct has room for', () => {
    const slots = [...sources.matchAll(/_tft(?:Text|Value)Dirty\(_tft_tft1, (\d+),/g)].map((m) => Number(m[1]))
    expect(slots.length).toBeGreaterThan(0)
    const textSlots = Number(/#define TFT_TEXT_SLOTS (\d+)/.exec(helpers)?.[1])
    const valueSlots = Number(/#define TFT_VALUE_SLOTS (\d+)/.exec(helpers)?.[1])
    expect(Math.max(...slots)).toBeLessThan(Math.max(textSlots, valueSlots))
  })
})
