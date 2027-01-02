import { describe, it, expect } from 'vitest'
import { generateCpp as generateCppImpl, audioEngineForGraph } from '../cppGenerator'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { DEFAULT_FONT, textColumns } from '../../nodes/shared/font'
import { DEFAULT_MIC_PART_ID, bundledMicModules, micModuleFor } from '../../state/peripherals/micModules'
import { corkscrewSampleMapForProps, ringSampleMapForProps } from '../../state/output/ledOutputForm'
import { resolveSlicePattern } from '../../nodes/field/sliceTiling'
import { worleyHash, seedOffset } from '../../state/evaluator/random'
import { floatLit } from '../cppLiterals'
import { gaborCellHashes } from '../../nodes/generative/evaluate'
import { reactionDiffusionSeedV } from '../../nodes/simulations/evaluate'
import { particleModeUsesRate } from '../../nodes/simulations/particleModes'
import { fourierTable, fourierTableQ } from '../../nodes/shapes/fourierOutline'
import { NODE_LIBRARY } from '../../state/nodeLibrary'
import { harmonyStopPlace } from '../../state/palettes/harmonyPalette'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'

// ── Helpers ───────────────────────────────────────────────────────────────────

function node(id: string, nodeType: string, category: string, props: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties: props, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

function edge(id: string, source: string, target: string, sh: string, th: string): StudioEdge {
  return { id, source, target, sourceHandle: sh, targetHandle: th } as unknown as StudioEdge
}

// Expand the old compact provider fixture spelling into the v1 graph contract:
// physical provider in Hardware, Audio capability on the wired graph id.
function generateCpp(...args: Parameters<typeof generateCppImpl>): ReturnType<typeof generateCppImpl> {
  const [nodes, edges, ...rest] = args
  const directProviderIds = new Set(nodes
    .filter((entry) => ['MicInput', 'LineInput'].includes(entry.data.nodeType))
    .filter((entry) => edges.some((connection) => connection.source === entry.id))
    .map((entry) => entry.id))
  const expanded = nodes.flatMap((entry) => {
    if (!directProviderIds.has(entry.id)) return [entry]
    const providerId = `${entry.id}-provider`
    return [
      { ...entry, id: providerId },
      node(entry.id, 'Audio', 'input', { sourceId: providerId }),
    ]
  })
  return generateCppImpl(expanded, edges, ...rest)
}

const outputNode = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 5 })

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('generateCpp', () => {
  it('returns comment for empty graph', () => {
    expect(generateCpp([], [])).toBe('// No nodes in graph\n')
  })

  it('always includes FastLED header and setup', () => {
    const cpp = generateCpp([outputNode], [])
    expect(cpp).toContain('#include <FastLED.h>')
    expect(cpp).toContain('void setup()')
    expect(cpp).toContain('void loop()')
    expect(cpp).toContain('FastLED.addLeds')
  })

  it('uses MatrixOutput dimensions and pin', () => {
    const cpp = generateCpp([outputNode], [])
    expect(cpp).toContain('#define WIDTH    8')
    expect(cpp).toContain('#define HEIGHT   8')
    expect(cpp).toContain('#define DATA_PIN 5')
    expect(cpp).toContain('WS2812B')
    expect(cpp).toContain('GRB')
  })

  it('holds a configured I2S amplifier quiet in a normal LED-only sketch', () => {
    const amplifier = node('amp', 'Amplifier', 'output', {
      model: 'max98357a-i2s-amplifier',
      i2sBclk: 14,
      i2sLrc: 15,
      i2sDout: 16,
    })
    const cpp = generateCpp([outputNode, amplifier], [])

    expect(cpp).toContain('#define AMP_I2S_BCLK 14')
    expect(cpp).toContain('#define AMP_I2S_LRC  15')
    expect(cpp).toContain('#define AMP_I2S_DOUT 16')
    expect(cpp).toContain('pinMode(AMP_I2S_BCLK, OUTPUT); digitalWrite(AMP_I2S_BCLK, LOW);')
    expect(cpp).toContain('pinMode(AMP_I2S_LRC, OUTPUT);  digitalWrite(AMP_I2S_LRC, LOW);')
    expect(cpp).toContain('pinMode(AMP_I2S_DOUT, OUTPUT); digitalWrite(AMP_I2S_DOUT, LOW);')
    expect(cpp.indexOf('pinMode(AMP_I2S_BCLK')).toBeLessThan(cpp.indexOf('FastLED.addLeds<'))
  })

  it('emits independently wired synchronized controllers with Board-wide brightness', () => {
    const patternA = node('pattern-a', 'SolidColor', 'pattern')
    const patternB = node('pattern-b', 'Plasma', 'pattern')
    const outA = node('out-a', 'MatrixOutput', 'output', {
      width: 8, height: 8, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB', brightness: 64,
      layout: 'matrix', serpentine: true, routeMode: 'fit',
    })
    const outB = node('out-b', 'MatrixOutput', 'output', {
      width: 16, height: 4, dataPin: 12, clockPin: 13, chipset: 'APA102', colorOrder: 'BGR', brightness: 180,
      layout: 'strip', routeMode: 'crop', routeX: 2, routeY: 1,
    })
    const cpp = generateCpp(
      [node('board', 'Board', 'output', { brightness: 64 }), patternA, patternB, outA, outB],
      [edge('ea', 'pattern-a', 'out-a', 'frame', 'frame'), edge('eb', 'pattern-b', 'out-b', 'frame', 'frame')],
    )

    expect(cpp).toContain('#define WIDTH    16')
    expect(cpp).toContain('#define HEIGHT   8')
    expect(cpp).toContain('#define DATA_PIN_out_a 5')
    expect(cpp).toContain('#define DATA_PIN_out_b 12')
    expect(cpp).toContain('#define CLOCK_PIN_out_b 13')
    expect(cpp).toContain('CRGB leds_out_a[64];')
    expect(cpp).toContain('CRGB leds_out_b[64];')
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN_out_a, GRB>(leds_out_a, 64)')
    expect(cpp).toContain('FastLED.addLeds<APA102, DATA_PIN_out_b, CLOCK_PIN_out_b, BGR>(leds_out_b, 64)')
    // The Board's level is FastLED's master, not a per-pixel scale or an output's own.
    expect(cpp).toContain('FastLED.setBrightness(64);')
    expect(cpp).not.toContain('FastLED.setBrightness(180);')
    expect(cpp).not.toContain('_c.nscale8_video(')
    expect(cpp).toContain('int _sx = (2 + _x) % WIDTH, _sy = (1 + _y) % HEIGHT;')
    expect(cpp.match(/^ {2}FastLED\.show\(\);/gm)).toHaveLength(1)
  })

  it('renders a 60x1 strip and 16x16 matrix in native passes with one reusable buffer set', () => {
    const fire = node('fire', 'Fire', 'pattern', { seed: 42 })
    const strip = node('strip', 'MatrixOutput', 'output', {
      form: 'strip', ledCount: 60, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB',
    })
    const matrix = node('matrix', 'MatrixOutput', 'output', {
      form: 'matrix', width: 16, height: 16, dataPin: 6, chipset: 'WS2812B', colorOrder: 'GRB',
    })
    const cpp = generateCpp(
      [fire, strip, matrix],
      [edge('es', 'fire', 'strip', 'frame', 'frame'), edge('em', 'fire', 'matrix', 'frame', 'frame')],
    )

    // The maximum pass is 256 pixels, not the old 60x16 composition.
    expect(cpp).toContain('#define WIDTH    16')
    expect(cpp).toContain('#define HEIGHT   16')
    expect(cpp).toContain('#define NUM_LEDS (WIDTH * HEIGHT)')
    expect(cpp).toContain('CRGB buf_fire[NUM_LEDS];')
    expect(cpp).not.toContain('60 * 16')

    // One emitted body, two shape-specialised calls. Function-local statics
    // are namespaced by the template pass rather than shared across shapes.
    expect(cpp.match(/float renderOutputPass\(float t\) \{/g)).toHaveLength(1)
    // Header and signature share a line, so arduino-cli's inserted prototypes
    // cannot land between them when this is the sketch's first function.
    expect(cpp).toContain('template<uint8_t RENDER_PASS, int RENDER_WIDTH, int RENDER_HEIGHT> float renderOutputPass(float t) {')
    expect(cpp.split('\n')).not.toContain('template<uint8_t RENDER_PASS, int RENDER_WIDTH, int RENDER_HEIGHT>')
    expect(cpp).toContain('renderOutputPass<0, 60, 1>')
    expect(cpp).toContain('renderOutputPass<1, 16, 16>')
    // Fire's `auto` direction is decided by each pass's own shape: it burns
    // along the 60x1 string and up the 16x16 matrix.
    const along = '(RENDER_WIDTH>RENDER_HEIGHT&&RENDER_HEIGHT<=2)'
    expect(cpp).toContain(`static uint8_t _fireHeat_fire[(${along}?RENDER_WIDTH:RENDER_HEIGHT)][(${along}?RENDER_HEIGHT:RENDER_WIDTH)]`)
    expect(cpp).toContain('if constexpr (RENDER_PASS == 0)')
    expect(cpp).toContain('if constexpr (RENDER_PASS == 1)')
    expect(cpp.match(/\/\/ Fire pattern/g)).toHaveLength(1)
    expect(cpp.match(/^ {2}FastLED\.show\(\);/gm)).toHaveLength(1)
  })

  it('renders identical native output shapes in one firmware pass', () => {
    const pattern = node('solid', 'SolidColor', 'pattern')
    const outputs = [5, 6].map((dataPin, index) => node(`matrix-${index}`, 'MatrixOutput', 'output', {
      form: 'matrix', width: 16, height: 16, dataPin, chipset: 'WS2812B', colorOrder: 'GRB',
    }))
    const cpp = generateCpp(
      [pattern, ...outputs],
      outputs.map((output, index) => edge(`e${index}`, 'solid', output.id, 'frame', 'frame')),
    )

    expect(cpp.match(/renderOutputPass<\d+, 16, 16>/g)).toHaveLength(1)
    expect(cpp).toContain('if constexpr (RENDER_PASS == 0)')
    expect(cpp).not.toContain('RENDER_PASS == 1')
  })

  it('keeps persistent evaluator pixels pass-local without duplicating intermediate buffers', () => {
    const solid = node('solid', 'SolidColor', 'pattern')
    const trails = node('trails', 'Trails', 'effect')
    const strip = node('strip', 'MatrixOutput', 'output', { form: 'strip', ledCount: 60, dataPin: 5 })
    const matrix = node('matrix', 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 16, dataPin: 6 })
    const cpp = generateCpp(
      [solid, trails, strip, matrix],
      [
        edge('seed', 'solid', 'trails', 'frame', 'frame'),
        edge('strip-feed', 'trails', 'strip', 'frame', 'frame'),
        edge('matrix-feed', 'trails', 'matrix', 'frame', 'frame'),
      ],
    )

    // Each pass keeps its own trails; no global copy and no copy-out.
    expect(cpp).toContain('static CRGB buf_trails[RENDER_LEDS];')
    expect(cpp).not.toMatch(/^CRGB buf_trails\[NUM_LEDS\];/m)
    expect(cpp).not.toContain('::memmove(buf_trails,')
  })

  // ── LED output forms ───────────────────────────────────────────────────────
  // A string used to be its own node type with no `case` in this generator at
  // all, so a strip-only graph compiled to a "not yet supported" comment. It is
  // one `form` of the single output node now, which is what gives it firmware.

  it('renders a string on its own 1 x N grid', () => {
    const out = node('out', 'MatrixOutput', 'output', { form: 'strip', ledCount: 144, dataPin: 18 })
    const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('#define WIDTH    144')
    expect(cpp).toContain('#define HEIGHT   1')
    expect(cpp).toContain('#define DATA_PIN 18')
    expect(cpp).toContain('CRGB leds[NUM_LEDS];')
    // Row-major already is the physical order on a single run, so no XY table.
    expect(cpp).not.toContain('_xytable')
    // The terminal node renders into `leds` directly — no second buffer to copy.
    expect(cpp).toContain('CRGB* const buf_sc = leds;')
    expect(cpp).not.toContain('::memmove(leds, buf_sc,')
  })

  it('ignores a serpentine flag a string inherited from an earlier form', () => {
    const out = node('out', 'MatrixOutput', 'output', { form: 'strip', ledCount: 60, serpentine: true })
    expect(generateCpp([out], [])).not.toContain('_xytable')
  })

  it('bakes a ring sample map and drives the ring through it', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      form: 'ring', ledCount: 24, ringStartAngle: 0, ringDirection: 'cw', dataPin: 7,
    })
    const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    // The render canvas is the square the ring is inscribed in; the LEDs are
    // the chain around it.
    expect(cpp).toContain('#define WIDTH    8')
    expect(cpp).toContain('#define HEIGHT   8')
    expect(cpp).toContain('#define RING_LEDS 24')
    expect(cpp).toContain('CRGB leds[RING_LEDS];')
    expect(cpp).toContain('const uint16_t _ringmap[RING_LEDS] PROGMEM = {')
    expect(cpp).toContain('for (int _i = 0; _i < RING_LEDS; _i++) leds[_i] = buf_sc[pgm_read_word(&_ringmap[_i])];')
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, RING_LEDS);')
  })

  it('bakes the same ring map the live preview routes through', () => {
    const props = { form: 'ring', ledCount: 16, ringStartAngle: 45, ringDirection: 'ccw' }
    const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), node('out', 'MatrixOutput', 'output', props)],
      [edge('e', 'sc', 'out', 'frame', 'frame')])
    const baked = cpp.match(/_ringmap\[RING_LEDS\] PROGMEM = \{ ([^}]+) \}/)![1]
    expect(baked.split(',').map(Number)).toEqual(ringSampleMapForProps(props))
  })

  it('drives a ring alongside a panel on its own map', () => {
    const board = node('board', 'Board', 'output', { brightness: 90 })
    const ring = node('ring', 'MatrixOutput', 'output', { form: 'ring', ledCount: 12, dataPin: 6 })
    const panel = node('panel', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 5 })
    const cpp = generateCpp(
      [board, node('sc', 'SolidColor', 'pattern'), ring, panel],
      [edge('e1', 'sc', 'ring', 'frame', 'frame'), edge('e2', 'sc', 'panel', 'frame', 'frame')],
    )
    expect(cpp).toContain('CRGB leds_ring[12];')
    expect(cpp).toContain('CRGB leds_panel[64];')
    expect(cpp).toContain('const uint16_t _ringmap_ring[12] PROGMEM = {')
    expect(cpp).toContain('leds_ring[_i] = buf_sc[pgm_read_word(&_ringmap_ring[_i])];')
    expect(cpp).toContain('FastLED.setBrightness(90);')
  })

  it('bakes a corkscrew authoring map and drives the physical chain through it', () => {
    const props = {
      form: 'corkscrew', ledCount: 120, corkscrewTurns: 6,
      corkscrewStartAngle: 30, corkscrewDirection: 'ccw',
      corkscrewDiameterMm: 100, corkscrewHeightMm: 300, dataPin: 7,
    }
    const out = node('out', 'MatrixOutput', 'output', props)
    const cpp = generateCpp(
      [node('sc', 'SolidColor', 'pattern'), out],
      [edge('e', 'sc', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('#define CORKSCREW_LEDS 120')
    expect(cpp).toContain('CRGB leds[CORKSCREW_LEDS];')
    expect(cpp).toContain('const uint16_t _corkscrewmap[CORKSCREW_LEDS] PROGMEM = {')
    expect(cpp).toContain('for (int _i = 0; _i < CORKSCREW_LEDS; _i++) leds[_i] = buf_sc[pgm_read_word(&_corkscrewmap[_i])];')
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, CORKSCREW_LEDS);')
    const baked = cpp.match(/_corkscrewmap\[CORKSCREW_LEDS\] PROGMEM = \{ ([^}]+) \}/)![1]
    expect(baked.split(',').map(Number)).toEqual(corkscrewSampleMapForProps(props))
  })

  it('drives a corkscrew beside a matrix through its own map', () => {
    const board = node('board', 'Board', 'output', { brightness: 90 })
    const corkscrew = node('corkscrew', 'MatrixOutput', 'output', {
      form: 'corkscrew', ledCount: 60, corkscrewTurns: 4, dataPin: 6,
    })
    const panel = node('panel', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 5 })
    const cpp = generateCpp(
      [board, node('sc', 'SolidColor', 'pattern'), corkscrew, panel],
      [edge('e1', 'sc', 'corkscrew', 'frame', 'frame'), edge('e2', 'sc', 'panel', 'frame', 'frame')],
    )
    expect(cpp).toContain('CRGB leds_corkscrew[60];')
    expect(cpp).toContain('const uint16_t _corkscrewmap_corkscrew[60] PROGMEM = {')
    expect(cpp).toContain('leds_corkscrew[_i] = buf_sc[pgm_read_word(&_corkscrewmap_corkscrew[_i])];')
    expect(cpp).toContain('FastLED.setBrightness(90);')
  })

  it('treats the HUB75 form as a scan panel whatever chipset string it carries', () => {
    const out = node('out', 'MatrixOutput', 'output', { form: 'hub75', chipset: 'WS2812B', width: 64, height: 32 })
    const cpp = generateCpp([out], [])
    expect(cpp).toContain('ESP32-HUB75-MatrixPanel-I2S-DMA.h')
    expect(cpp).not.toContain('FastLED.addLeds')
  })

  it('emits one controller for two runs wired in parallel on the same pin', () => {
    const a = node('a', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 18 })
    const b = node('b', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 18 })
    const cpp = generateCpp(
      [node('sc', 'SolidColor', 'pattern'), a, b],
      [edge('e1', 'sc', 'a', 'frame', 'frame'), edge('e2', 'sc', 'b', 'frame', 'frame')],
    )
    // Both panels hang off one wire, so the sketch is the one-panel sketch.
    expect(cpp).toContain('CRGB leds[NUM_LEDS];')
    expect(cpp).not.toContain('leds_a')
    expect(cpp).not.toContain('leds_b')
    expect(cpp.match(/FastLED\.addLeds/g)).toHaveLength(1)
    expect(cpp).toContain('wired in parallel with')
  })

  it('still emits a controller each when same-frame runs are on different pins', () => {
    const a = node('a', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 18 })
    const b = node('b', 'MatrixOutput', 'output', { form: 'matrix', width: 8, height: 8, dataPin: 19 })
    const cpp = generateCpp(
      [node('sc', 'SolidColor', 'pattern'), a, b],
      [edge('e1', 'sc', 'a', 'frame', 'frame'), edge('e2', 'sc', 'b', 'frame', 'frame')],
    )
    expect(cpp).toContain('CRGB leds_a[64];')
    expect(cpp).toContain('CRGB leds_b[64];')
    expect(cpp.match(/FastLED\.addLeds/g)).toHaveLength(2)
  })

  it('emits the default hardware setup (brightness 128, no correction, dither left to FastLED)', () => {
    const cpp = generateCpp([outputNode], [])
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS);')
    expect(cpp).toContain('FastLED.setBrightness(128);')
    expect(cpp).not.toContain('setCorrection')
    expect(cpp).not.toContain('setDither')
    expect(cpp).not.toContain('FASTLED_OVERCLOCK')
    expect(cpp).not.toContain('CLOCK_PIN')
  })

  it('honours Board brightness and LED output correction', () => {
    const board = node('board', 'Board', 'output', { brightness: 96 })
    const out = node('out', 'MatrixOutput', 'output', { correction: 'TypicalLEDStrip' })
    const cpp = generateCpp([board, out], [])
    expect(cpp).toContain('FastLED.setBrightness(96);')
    expect(cpp).toContain('FastLED.setCorrection(TypicalLEDStrip);')
  })

  // FastLED 3.10.10 turns dithering off at the first show, so the retired
  // switch a v1 save may still carry emits nothing.
  it('ignores the retired dither switch of an older save', () => {
    const out = node('out', 'MatrixOutput', 'output', { dither: false })
    expect(generateCpp([out], [])).not.toContain('setDither')
  })

  it('emits FastLED.setTemperature for a white point, after correction', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      correction: 'TypicalLEDStrip', whitePoint: 'Tungsten100W',
    })
    const cpp = generateCpp([out], [])
    const at = (s: string) => cpp.indexOf(s)
    expect(at('FastLED.setTemperature(Tungsten100W);')).toBeGreaterThan(at('FastLED.setCorrection(TypicalLEDStrip);'))
  })

  it('renders at half resolution and upscales into the panel when renderScale is 1/2', () => {
    const out = node('out', 'MatrixOutput', 'output', { form: 'matrix', width: 15, height: 9, renderResolution: 'Half' })
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([sc, out], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('#define PANEL_W  15')
    expect(cpp).toContain('#define WIDTH    8')
    expect(cpp).toContain('#define HEIGHT   5')
    expect(cpp).toContain('CRGB leds[PANEL_LEDS];')
    expect(cpp).toContain('for (int _y = 0; _y < PANEL_H; _y++) {')
    expect(cpp).toContain('leds[_y * PANEL_W + _x] = _c;')
    expect(cpp).not.toContain('#define SS ')
    // An odd side keeps the float upscale.
    expect(cpp).toContain('lroundf(')
    expect(cpp).not.toContain('_sx4')
  })

  it('upscales an even half-resolution panel in integer quarters', () => {
    const out = node('out', 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 10, renderResolution: 'Half' })
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([sc, out], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('#define WIDTH    8')
    expect(cpp).toContain('int _sx4 = constrain(2 * _x - 1, 0, 4 * (WIDTH - 1));')
    expect(cpp).toContain('int _sy4 = constrain(2 * _y - 1, 0, 4 * (HEIGHT - 1));')
    expect(cpp).not.toContain('float _sx')
  })

  // One Render resolution select replaced a Supersample switch and a Render
  // scale select that greyed each other out; the choice is exclusive now.
  it('leaves the sketch unchanged at Full, and keeps Half and 2x smooth apart', () => {
    const base = generateCpp([node('a', 'MatrixOutput', 'output', { width: 16, height: 16 })], [])
    const explicit = generateCpp([node('a', 'MatrixOutput', 'output', { width: 16, height: 16, renderResolution: 'Full' })], [])
    expect(explicit).toBe(base)
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const smooth = generateCpp(
      [sc, node('out', 'MatrixOutput', 'output', { width: 16, height: 16, renderResolution: '2x smooth' })],
      [edge('e1', 'sc', 'out', 'frame', 'frame')],
    )
    expect(smooth).toContain('#define SS ')
    expect(smooth).not.toContain('_sy = constrain(')
  })

  it('bakes a positioned string as a PROGMEM position map read bilinearly', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      form: 'strip', stripLayout: 'positions', ledCount: 3, positionsWidth: 8, positionsHeight: 4,
      positionsPreset: 'custom', positions: '0.5,0.5 2.5,1.5 3.5,3.5',
    })
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([sc, out], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('#define WIDTH    8')
    expect(cpp).toContain('#define HEIGHT   4')
    expect(cpp).toContain('#define POS_LEDS 3')
    expect(cpp).toContain('const uint16_t _posmap[POS_LEDS * 2] PROGMEM = { 128,128,640,384,896,896 };')
    expect(cpp).toContain('CRGB leds[POS_LEDS];')
    expect(cpp).toContain('pgm_read_word(&_posmap[_i * 2])')
    expect(cpp).toContain('leds[_i] = _c;')
  })

  it('emits only numbers from a positions list, whatever text it holds', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      form: 'strip', stripLayout: 'positions', ledCount: 2, positionsPreset: 'custom',
      positions: '1,1 2,2 */ system("x"); /*',
    })
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([sc, out], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('system')
    expect(cpp).toContain('_posmap[POS_LEDS * 2] PROGMEM = { 256,256,512,512 };')
  })

  it('leaves a straight string as it was, and ignores positions on a matrix', () => {
    const line = generateCpp([node('a', 'MatrixOutput', 'output', { form: 'strip', ledCount: 30 })], [])
    expect(line).not.toContain('POS_LEDS')
    const matrix = generateCpp([node('b', 'MatrixOutput', 'output', { form: 'matrix', stripLayout: 'positions' })], [])
    expect(matrix).not.toContain('POS_LEDS')
  })

  describe('SD Video', () => {
    const clip = { id: 'c1', name: 'Sea Waves.mp4', w: 16, h: 16, fps: 24, frames: 120 }
    const sd = () => node('sd', 'SDCard', 'show', { sdCsPin: 4, sdSckPin: 18, sdMisoPin: 19, sdMosiPin: 23 })
    const build = (props: Record<string, unknown>, extra: ReturnType<typeof node>[] = [sd()]) =>
      generateCpp(
        [node('v', 'SDVideo', 'pattern', props), node('out', 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 16 }), ...extra],
        [edge('e1', 'v', 'out', 'frame', 'frame')],
      )

    it('mounts the card once on the SD Card part\'s pins and reads the clip straight into its buffer', () => {
      const cpp = build({ clip })
      expect(cpp).toContain('#define SDV_CS   4')
      expect(cpp).toContain('#define SDV_SCK  18')
      expect(cpp).toContain('#define SDV_MISO 19')
      expect(cpp).toContain('#define SDV_MOSI 23')
      expect(cpp).toContain('_sdvReady = _sdvMount();')
      expect(cpp).toContain('SD.open("/video/Sea_Waves.sdv")')
      expect(cpp).toContain('if constexpr(16==WIDTH&&16==HEIGHT)')
      expect(cpp).toContain('.seek(16+(uint32_t)_fi*768u)')
      expect(cpp).toContain('_fi=_fi%120u;')
      expect(cpp.match(/static bool _sdvMount\(\)/g)).toHaveLength(1)
      // After every other part's setup, so no chip select on the bus still floats.
      const mount = cpp.indexOf('_sdvReady = _sdvMount();')
      expect(mount).toBeGreaterThan(cpp.indexOf('void setup() {'))
      expect(cpp.slice(mount, cpp.indexOf('void loop() {'))).not.toMatch(/pinMode\(|_tftBegin\(/)
    })

    it('holds the last frame with loop off, and names the frame rate literally', () => {
      const cpp = build({ clip, loop: false })
      expect(cpp).toContain('if(_fi>119u) _fi=119u;')
      expect(cpp).not.toContain('_fi=_fi%120u;')
      expect(cpp).toContain('(uint32_t)(fmaxf(_phase_v,0.0f)*24.0f)')
    })

    it('shares one mount between two SD Video nodes', () => {
      const cpp = generateCpp(
        [
          node('a', 'SDVideo', 'pattern', { clip }), node('b', 'SDVideo', 'pattern', { clip: { ...clip, name: 'other.mp4' } }),
          node('m', 'FrameSwitch', 'composite', {}), node('out', 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 16 }), sd(),
        ],
        [edge('e1', 'a', 'm', 'frame', 'a'), edge('e2', 'b', 'm', 'frame', 'b'), edge('e3', 'm', 'out', 'frame', 'frame')],
      )
      expect(cpp.match(/static bool _sdvMount\(\)/g)).toHaveLength(1)
      expect(cpp).toContain('/video/Sea_Waves.sdv')
      expect(cpp).toContain('/video/other.sdv')
    })

    it('reads row by row when the clip is not the canvas size', () => {
      const cpp = build({ clip: { ...clip, w: 8, h: 4 } })
      expect(cpp).toContain('if constexpr(8==WIDTH&&4==HEIGHT)')
      expect(cpp).toContain('static uint8_t _sv_vrow[24];')
    })

    it('emits nothing that touches the card without a clip, and keeps hostile names out of C++', () => {
      const none = build({})
      expect(none).not.toContain('SD.open')
      expect(none).not.toContain('_sdvMount')
      const hostile = build({ clip: { ...clip, name: '");system("x");//.mp4' } })
      expect(hostile).not.toContain('system(')
      expect(hostile).toContain('SD.open("/video/system_x.sdv")')
    })

    it('guards the whole card path for non-ESP32 targets', () => {
      const cpp = build({ clip })
      const block = cpp.slice(cpp.indexOf('// SD Video /video'))
      expect(block.indexOf('#if defined(ESP32)')).toBeGreaterThan(-1)
      expect(block.indexOf('#endif')).toBeGreaterThan(block.indexOf('#if defined(ESP32)'))
    })
  })

  it('emits no setTemperature by default, and drops an unknown white point', () => {
    expect(generateCpp([node('a', 'MatrixOutput', 'output', {})], [])).not.toContain('setTemperature')
    const bad = node('b', 'MatrixOutput', 'output', { whitePoint: 'Bogus); system("rm"' })
    expect(generateCpp([bad], [])).not.toContain('setTemperature')
  })

  it('emits a setup() pinMode for a Button honouring the pullup property', () => {
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7, { pullup: true }) })
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const edges = [
      edge('e1', 'btn', 'bm', FIRST_BUTTON_HANDLE, 'brightness'),
      edge('e2', 'sc', 'bm', 'frame', 'frame'),
      edge('e3', 'bm', 'out', 'frame', 'frame'),
    ]
    const cpp = generateCpp([btn, bm, sc, outputNode], edges)
    const pinMode = cpp.indexOf('pinMode(7, INPUT_PULLUP);')
    expect(pinMode).toBeGreaterThan(cpp.indexOf('void setup()'))
    expect(pinMode).toBeLessThan(cpp.indexOf('void loop()'))
    expect(cpp).toContain('digitalRead(7) == LOW')

    const noPull = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7, { pullup: false }) })
    expect(generateCpp([noPull, bm, sc, outputNode], edges)).toContain('pinMode(7, INPUT);')
  })

  it('emits independent Button Bank inputs using their stable output handles', () => {
    const bank = node('bank', 'ButtonBank', 'input', {
      buttons: [
        { id: 'play', label: 'Play / Pause', pin: 12, pullup: true },
        { id: 'next', label: 'Next', pin: 13, pullup: false },
      ],
    })
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const edges = [
      edge('e1', 'bank', 'bm', 'button-play', 'brightness'),
      edge('e2', 'sc', 'bm', 'frame', 'frame'),
      edge('e3', 'bm', 'out', 'frame', 'frame'),
    ]

    const cpp = generateCpp([bank, bm, sc, outputNode], edges)

    expect(cpp).toContain('pinMode(12, INPUT_PULLUP);')
    expect(cpp).toContain('digitalRead(12) == LOW')
    // Next is not wired, so its pin is never read or configured.
    expect(cpp).not.toContain('digitalRead(13)')
    expect(cpp).not.toContain('pinMode(13,')
  })

  it('never presses a Button Bank button that has no GPIO yet', () => {
    // An unassigned pin is -1; clamped into range it read GPIO0, a strapping pin.
    const bank = node('bank', 'ButtonBank', 'input', { buttons: [{ id: 'next', label: 'Next' }] })
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([bank, bm, sc, outputNode], [
      edge('e1', 'bank', 'bm', 'button-next', 'brightness'),
      edge('e2', 'sc', 'bm', 'frame', 'frame'),
      edge('e3', 'bm', 'out', 'frame', 'frame'),
    ])
    // Never pressed, so the button folds away rather than reading a pin.
    expect(cpp).not.toContain('n_bank_button_next')
    expect(cpp).not.toContain('pinMode(0,')
    expect(cpp).not.toContain('digitalRead(0)')
  })

  it('emits setup() pinModes for the EncoderInput pins it reads, honouring pullup', () => {
    const enc = node('enc', 'EncoderInput', 'input', { pinA: 18, pinB: 19, pinSW: 21, pullup: true })
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const edges = [
      edge('e1', 'enc', 'bm', 'position', 'brightness'),
      edge('e2', 'sc', 'bm', 'frame', 'frame'),
      edge('e3', 'bm', 'out', 'frame', 'frame'),
    ]
    const cpp = generateCpp([enc, bm, sc, outputNode], edges)
    const setupIdx = cpp.indexOf('void setup()')
    const loopIdx = cpp.indexOf('void loop()')
    // Only the position is wired, so the switch pin is neither read nor configured.
    expect(cpp).not.toContain('pinMode(21,')
    for (const pin of [18, 19]) {
      const pinMode = cpp.indexOf(`pinMode(${pin}, INPUT_PULLUP);`)
      expect(pinMode).toBeGreaterThan(setupIdx)
      expect(pinMode).toBeLessThan(loopIdx)
    }

    const noPull = node('enc', 'EncoderInput', 'input', { pinA: 18, pinB: 19, pinSW: 21, pullup: false })
    const cpp2 = generateCpp([noPull, bm, sc, outputNode], edges)
    for (const pin of [18, 19]) expect(cpp2).toContain(`pinMode(${pin}, INPUT);`)
  })

  it('initializes active-low relay channels inactive before enabling their GPIOs', () => {
    const button = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(12, { pullup: true }) })
    const relay = node('relay', 'RelayOutput', 'output', {
      partId: 'relay-module-4ch-5v',
      in1Pin: 5,
      in2Pin: 16,
      in3Pin: 17,
      in4Pin: 18,
      in5Pin: 19,
    })
    const cpp = generateCpp(
      [button, relay],
      [edge('relay-trigger', 'btn', 'relay', FIRST_BUTTON_HANDLE, 'channel2')],
    )

    for (const pin of [5, 16, 17, 18]) {
      const inactive = cpp.indexOf(`digitalWrite(${pin}, HIGH);`)
      const output = cpp.indexOf(`pinMode(${pin}, OUTPUT);`)
      expect(inactive).toBeGreaterThanOrEqual(0)
      expect(output).toBeGreaterThan(inactive)
    }
    expect(cpp).not.toContain('pinMode(19, OUTPUT);')
    expect(cpp).toContain('digitalWrite(16, n_btn_button_1 ? LOW : HIGH);')
  })

  it('holds an active-high solid-state relay off before enabling its two GPIOs', () => {
    const button = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(12, { pullup: true }) })
    const relay = node('relay', 'RelayOutput', 'output', {
      partId: 'seeed-grove-2ch-ssr',
      in1Pin: 5,
      in2Pin: 16,
      in3Pin: 17,
    })
    const cpp = generateCpp(
      [button, relay],
      [edge('relay-trigger', 'btn', 'relay', FIRST_BUTTON_HANDLE, 'channel1')],
    )

    for (const pin of [5, 16]) {
      const idle = cpp.indexOf(`digitalWrite(${pin}, LOW);`)
      const output = cpp.indexOf(`pinMode(${pin}, OUTPUT);`)
      expect(idle).toBeGreaterThanOrEqual(0)
      expect(output).toBeGreaterThan(idle)
    }
    expect(cpp).not.toContain('pinMode(17, OUTPUT);')
    expect(cpp).toContain('digitalWrite(5, n_btn_button_1 ? HIGH : LOW);')
    // The unwired channel stays at its idle level in the loop too.
    expect(cpp.match(/digitalWrite\(16, LOW\);/g)).toHaveLength(2)
  })

  it('drives a panel SSR from one GPIO and emits nothing for a contactor or the supplies it switches', () => {
    const button = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(12, { pullup: true }) })
    const ssr = node('ssr', 'RelayOutput', 'output', { partId: 'carlo-gavazzi-ram1a23d25', in1Pin: 5, in2Pin: 16, breakerA: 16, breakerCurve: 'D' })
    const coil = node('coil', 'RelayOutput', 'output', { partId: 'relay-module-1ch-5v', in1Pin: 17 })
    const contactor = node('k1', 'Contactor', 'hardware', { coilDriver: 'coil#1', breakerA: 16, breakerCurve: 'D' })
    const supply = node('psu', 'PowerSupply', 'hardware', { partId: 'mean-well-lrs-350-5', switchedBy: 'k1' })
    const cpp = generateCpp(
      [button, ssr, coil, contactor, supply],
      [
        edge('ssr-on', 'btn', 'ssr', FIRST_BUTTON_HANDLE, 'channel1'),
        edge('coil-on', 'btn', 'coil', FIRST_BUTTON_HANDLE, 'channel1'),
      ],
    )
    expect(cpp.indexOf('digitalWrite(5, LOW);')).toBeLessThan(cpp.indexOf('pinMode(5, OUTPUT);'))
    expect(cpp).toContain('digitalWrite(5, n_btn_button_1 ? HIGH : LOW);')
    // A one-channel part: its second pin property is never a pin.
    expect(cpp).not.toContain('pinMode(16, OUTPUT);')
    expect(cpp).toContain('digitalWrite(17, n_btn_button_1 ? LOW : HIGH);')
    for (const absent of ['k1', 'psu', 'finder', 'lrs-350']) expect(cpp).not.toContain(absent)
  })

  it('holds an active-high power switch off before enabling its GPIO, then drives it from the wire', () => {
    const button = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(12, { pullup: true }) })
    const sw = node('sw', 'PowerSwitchOutput', 'output', { partId: 'lr7843-mosfet-module', signalPin: 25 })
    const cpp = generateCpp([button, sw], [edge('switch-on', 'btn', 'sw', FIRST_BUTTON_HANDLE, 'on')])

    const off = cpp.indexOf('digitalWrite(25, LOW);')
    const output = cpp.indexOf('pinMode(25, OUTPUT);')
    expect(off).toBeGreaterThanOrEqual(0)
    expect(output).toBeGreaterThan(off)
    // Active-high, unlike the mechanical relay modules: pressed means HIGH means load on.
    expect(cpp).toContain('digitalWrite(25, n_btn_button_1 ? HIGH : LOW);')
  })

  it('rounds and clamps out-of-range pins to a valid GPIO instead of emitting them literally', () => {
    // A fractional/negative/too-large pin must never reach generated C++ as-is
    // (the shared sanitizePin helper) — mirrors the same clamp MicInput's I2S
    // pins already had.
    const touch = node('touch', 'TouchButtonInput', 'input', { pin: -5.7 })
    expect(generateCpp([touch], [])).toContain('pinMode(0,')
    expect(generateCpp([touch], [])).not.toContain('-5.7')
    // A Button row below 0 has no GPIO yet: it reads unpressed rather than GPIO0.
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(-5.7) })
    expect(generateCpp([btn], [])).toContain('bool n_btn_button_1 = false; // no GPIO assigned')
    expect(generateCpp([btn], [])).not.toContain('pinMode(0,')

    const pot = node('pot', 'PotInput', 'hardware', { pin: 9999 })
    expect(generateCpp([pot], [])).toContain('analogRead(255)')

    const enc = node('enc', 'EncoderInput', 'input', { pinA: 32.4, pinB: 33, pinSW: 25 })
    expect(generateCpp([enc], [])).toContain('pinMode(32,')

    const out = node('out', 'MatrixOutput', 'output', {
      dataPin: -9.2,
      clockPin: 500,
      chipset: 'APA102',
    })
    const outCpp = generateCpp([out], [])
    expect(outCpp).toContain('#define DATA_PIN 0')
    expect(outCpp).toContain('#define CLOCK_PIN 255')
  })

  it('emits the FASTLED_OVERCLOCK define before the FastLED include', () => {
    const board = node('board', 'Board', 'output', { overclock: 1.25 })
    const out = node('out', 'MatrixOutput', 'output')
    const cpp = generateCpp([board, out], [])
    const def = cpp.indexOf('#define FASTLED_OVERCLOCK 1.25')
    const inc = cpp.indexOf('#include <FastLED.h>')
    expect(def).toBeGreaterThanOrEqual(0)
    expect(def).toBeLessThan(inc)
  })

  it('gives SPI chipsets a clock pin and suppresses the overclock define', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      chipset: 'APA102HD', colorOrder: 'BGR', clockPin: 12,
    })
    const cpp = generateCpp([node('board', 'Board', 'output', { overclock: 1.25 }), out], [])
    expect(cpp).toContain('#define CLOCK_PIN 12')
    expect(cpp).toContain('FastLED.addLeds<APA102HD, DATA_PIN, CLOCK_PIN, BGR>(leds, NUM_LEDS);')
    expect(cpp).not.toContain('FASTLED_OVERCLOCK')
  })

  it('passes a clocked chipset\'s non-default data rate to addLeds', () => {
    const fast = node('out', 'MatrixOutput', 'output', { chipset: 'APA102', colorOrder: 'BGR', dataRateMhz: 12 })
    expect(generateCpp([fast], [])).toContain('FastLED.addLeds<APA102, DATA_PIN, CLOCK_PIN, BGR, DATA_RATE_MHZ(12)>(leds, NUM_LEDS);')
    // FastLED's own default, 0, and a rate APA102 does not offer leave the template alone.
    for (const dataRateMhz of [6, 0, 40, 'DATA_RATE_MHZ(99)']) {
      const out = node('out', 'MatrixOutput', 'output', { chipset: 'APA102', colorOrder: 'BGR', dataRateMhz })
      const cpp = generateCpp([out], [])
      expect(cpp).toContain('FastLED.addLeds<APA102, DATA_PIN, CLOCK_PIN, BGR>(leds, NUM_LEDS);')
      expect(cpp).not.toContain('DATA_RATE_MHZ')
    }
    // SK9822 leaves its 12 MHz default to FastLED. HD107's default differs by
    // FastLED code path, so its rate is always stated, 6 MHz unless set.
    const sk = node('out', 'MatrixOutput', 'output', { chipset: 'SK9822HD', colorOrder: 'BGR', dataRateMhz: 12 })
    expect(generateCpp([sk], [])).toContain('FastLED.addLeds<SK9822HD, DATA_PIN, CLOCK_PIN, BGR>(leds, NUM_LEDS);')
    const hd107 = node('out', 'MatrixOutput', 'output', { chipset: 'HD107', colorOrder: 'BGR' })
    expect(generateCpp([hd107], [])).toContain('FastLED.addLeds<HD107, DATA_PIN, CLOCK_PIN, BGR, DATA_RATE_MHZ(6)>(leds, NUM_LEDS);')
    const hd107hd = node('out', 'MatrixOutput', 'output', { chipset: 'HD107HD', colorOrder: 'BGR', dataRateMhz: 40 })
    expect(generateCpp([hd107hd], [])).toContain('FastLED.addLeds<HD107HD, DATA_PIN, CLOCK_PIN, BGR, DATA_RATE_MHZ(40)>(leds, NUM_LEDS);')
    const hd108 = node('out', 'MatrixOutput', 'output', { chipset: 'HD108', colorOrder: 'RGB', dataRateMhz: 40 })
    expect(generateCpp([hd108], [])).toContain('FastLED.addLeds<HD108, DATA_PIN, CLOCK_PIN, RGB, DATA_RATE_MHZ(40)>')
    const clockless = node('out', 'MatrixOutput', 'output', { chipset: 'WS2812B', dataRateMhz: 12 })
    expect(generateCpp([clockless], [])).not.toContain('DATA_RATE_MHZ')
  })

  it('maps SK6812-RGBW to SK6812 with an Rgbw mode', () => {
    const out = node('out', 'MatrixOutput', 'output', { chipset: 'SK6812-RGBW' })
    const cpp = generateCpp([out], [])
    expect(cpp).toContain('FastLED.addLeds<SK6812, DATA_PIN, GRB>(leds, NUM_LEDS).setRgbw(RgbwDefault());')
  })

  it('fills the RGBW white LED in the output\'s mode, and only on an RGBW strip', () => {
    const rgbw = (rgbwMode: unknown) =>
      generateCpp([node('out', 'MatrixOutput', 'output', { chipset: 'SK6812-RGBW', rgbwMode })], [])
    expect(rgbw('exact')).toContain('(leds, NUM_LEDS).setRgbw(RgbwDefault());')
    expect(rgbw('boosted')).toContain('(leds, NUM_LEDS).setRgbw(Rgbw(kRGBWDefaultColorTemp, kRGBWBoostedWhite));')
    expect(rgbw('max')).toContain('(leds, NUM_LEDS).setRgbw(Rgbw(kRGBWDefaultColorTemp, kRGBWMaxBrightness));')
    expect(rgbw('off')).toContain('(leds, NUM_LEDS).setRgbw(RgbwWhiteIsOff());')
    // A mode this version does not know falls back to exact colours, never into C++.
    expect(rgbw('kRGBWUserFunction); system("rm")')).toContain('(leds, NUM_LEDS).setRgbw(RgbwDefault());')
    const rgb = generateCpp([node('out', 'MatrixOutput', 'output', { chipset: 'SK6812', rgbwMode: 'boosted' })], [])
    expect(rgb).not.toContain('setRgbw')
  })

  it('sanitises a garbage chipset/correction so C++ template args stay valid', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      chipset: 'WS9999; system("rm")', correction: 'Bogus', brightness: 'loud',
    })
    const cpp = generateCpp([out], [])
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS);')
    expect(cpp).toContain('FastLED.setBrightness(128);')
    expect(cpp).not.toContain('setCorrection')
  })

  it('clamps a garbage width/height to a sane default (never emits NaN)', () => {
    const bad = node('out', 'MatrixOutput', 'output', { width: '1efdd6', height: -5, dataPin: 5 })
    const cpp = generateCpp([bad], [])
    expect(cpp).not.toContain('NaN')
    expect(cpp).toContain('#define WIDTH    16')  // garbage string → default
    expect(cpp).toContain('#define HEIGHT   1')   // -5 → clamped to min 1
  })

  it('emits fill_solid for SolidColor node', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const cpp = generateCpp([sc, outputNode], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('fill_solid(buf_sc, NUM_LEDS, CRGB(255, 0, 0))')
  })

  it('BrightnessMod amplifies and saturates channels instead of clamping its multiplier', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 80, g: 100, b: 200 })
    const bm = node('bm', 'BrightnessMod', 'composite', { brightness: 2.5 })
    const cpp = generateCpp(
      [sc, bm, outputNode],
      [
        edge('e1', 'sc', 'bm', 'frame', 'frame'),
        edge('e2', 'bm', 'out', 'frame', 'frame'),
      ],
    )

    expect(cpp).toContain('float _br = fmaxf(0.0f, 2.5)')
    expect(cpp).toContain('(uint8_t)(fminf(255.0f, buf_bm[_i].r * _br) + 0.5f)')
    expect(cpp).not.toContain('1.0')
    expect(cpp).not.toContain('nscale8(_br)')
  })

  it('reads a PIR the way the module drives its line, not the way a button does', () => {
    // HC-SR501's OUT idles low and goes high on movement. A button is the
    // opposite — a pulled-up contact read as LOW when pressed — so copying the
    // button case would invert every motion trigger, and plain INPUT matters
    // because the module drives the line both ways and a pull-up fights it.
    // Wired to something the output actually reaches: an unconnected sensor is
    // pruned by `reachableFromOutputs` like any other dead branch, which is
    // correct and would make this assert nothing.
    const pir = node('pir', 'MotionInput', 'input', { pin: 5 })
    const solid = node('sc', 'SolidColor', 'pattern', {})
    const swap = node('sw', 'FrameSwitch', 'composite', {})
    const other = node('sc2', 'SolidColor', 'pattern', { r: 255 })
    const cpp = generateCpp([pir, solid, other, swap, outputNode], [
      { id: 'e1', source: 'sc', target: 'sw', sourceHandle: 'frame', targetHandle: 'a' },
      { id: 'e4', source: 'sc2', target: 'sw', sourceHandle: 'frame', targetHandle: 'b' },
      { id: 'e2', source: 'pir', target: 'sw', sourceHandle: 'motion', targetHandle: 'select' },
      { id: 'e3', source: 'sw', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' },
    ] as never)
    expect(cpp).toContain('pinMode(5, INPUT);')
    expect(cpp).toContain('digitalRead(5) == HIGH')
    expect(cpp).not.toContain('pinMode(5, INPUT_PULLUP)')
  })

  it('reads an LDR as an analog level', () => {
    // The obvious use: room brightness driving output brightness.
    const ldr = node('ldr', 'LightInput', 'input', { pin: 4 })
    const solid = node('sc', 'SolidColor', 'pattern', {})
    const dim = node('dim', 'BrightnessMod', 'composite', {})
    const cpp = generateCpp([ldr, solid, dim, outputNode], [
      { id: 'e1', source: 'sc', target: 'dim', sourceHandle: 'frame', targetHandle: 'frame' },
      { id: 'e2', source: 'ldr', target: 'dim', sourceHandle: 'level', targetHandle: 'brightness' },
      { id: 'e3', source: 'dim', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' },
    ] as never)
    expect(cpp).toContain('analogRead(4) / DS_ANALOG_FULL_SCALE')
    // 12-bit on the ESP32 family, 10-bit elsewhere: a 4095 divisor everywhere
    // left an ESP8266 sensor topping out at a quarter.
    // The S2 is the exception inside the family: its ADC returns 13 bits.
    expect(cpp).toContain('#if defined(CONFIG_IDF_TARGET_ESP32S2)\n#define DS_ANALOG_FULL_SCALE 8191.0f  // 13-bit analogRead\n#elif defined(ESP32)\n#define DS_ANALOG_FULL_SCALE 4095.0f  // 12-bit analogRead\n#else\n#define DS_ANALOG_FULL_SCALE 1023.0f  // 10-bit analogRead')
  })

  it('renders a wired PerformanceGenerator as black rather than as broken C++', () => {
    // Its `frame` exists to name the LED output a show plays on, so it can be
    // wired into one — but a normal sketch has no audio transport and no card,
    // so there is no show to draw. Such a graph is already blocked (it needs an
    // SD Card, and with one the *player* generator runs instead of this), yet
    // the code preview still renders while the user fixes that, and a blit from
    // a buffer that was never declared would not compile.
    const generator = node('pg', 'PerformanceGenerator', 'show')
    const cpp = generateCpp([generator, outputNode], [
      { id: 'e', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' },
    ] as never)
    // Declared — here through the terminal-alias path, since it is the only
    // thing feeding the output, which is exactly the shape that used to blit
    // from nothing.
    expect(cpp).toContain('buf_pg = leds')
    expect(cpp).toContain('fill_solid(buf_pg, NUM_LEDS, CRGB::Black)')
    expect(cpp).toContain('// PerformanceGenerator —')
    expect(cpp).not.toContain('not yet supported')
  })

  it('TrebleSparks colours its sparks from the connected palette input', () => {
    const pal = node('c', 'PaletteSelector', 'color', { palette: 'ocean' })
    const sparks = node('ts', 'TrebleSparks', 'pattern', { treble: 1, density: 1 })
    const cpp = generateCpp(
      [pal, sparks, outputNode],
      [
        edge('e1', 'c', 'ts', 'palette', 'paletteIn'),
        edge('e2', 'ts', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('CRGB _spark = blend(ColorFromPalette(paldef_ocean, random8(), 255, LINEARBLEND), CRGB::White')
    expect(cpp).toContain('fadeToBlackBy(buf_ts, NUM_LEDS')
  })

  it('includes float t when a time-dependent node is present', () => {
    const plasma = node('p', 'Plasma', 'pattern', { speed: 1 })
    const cpp = generateCpp([plasma, outputNode], [edge('e1', 'p', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float t = (float)((millis())')
  })

  it('normalizes a 0–1 speed slider onto the node’s internal rate', () => {
    const plasma = node('p', 'Plasma', 'pattern', { speed: 1 })
    const cpp = generateCpp([plasma, outputNode], [edge('e1', 'p', 'out', 'frame', 'frame')])
    // Plasma's slider max maps to an internal rate of 2 (was a raw 0–5 speed).
    expect(cpp).toContain('* 2.000f)')
  })

  it('scales Plasma by its Scale knob and scrolls its colours on the phase', () => {
    const plasma = node('p', 'Plasma', 'pattern', { scale: 0.25 })
    const cpp = generateCpp([plasma, outputNode], [edge('e1', 'p', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_sc = (0.25 * 2.000f);')
    expect(cpp).toContain('int32_t _pk3=(int32_t)(3477.0f*(_sc)),_pk5=(int32_t)(2086.0f*(_sc)),_pkr=(int32_t)(27814.0f*(_sc));')
    // The palette scroll follows the integrated phase, so speed 0 holds still.
    expect(cpp).toContain('uint8_t _pt8=(uint8_t)(int32_t)fmodf(_phase_p*20.0f,256.0f);')
    expect(cpp).not.toContain('fmodf(t*20.0f')
  })

  it('draws fBm by default from Noise', () => {
    const cpp = generateCpp([node('n', 'Noise', 'pattern', {}), outputNode], [edge('e1', 'n', 'out', 'frame', 'frame')])
    expect(cpp).toContain('// Fractal noise (fBm of simplex octaves)')
    expect(cpp).not.toContain('SINE_FIELD')
  })

  it('emits a Boids flocking block with count-sized state and the wired colour', () => {
    const boids = node('bd', 'Boids', 'pattern', { count: 200, speed: 1, r: 10, g: 20, b: 30 })
    const cpp = generateCpp([boids, outputNode], [edge('e1', 'bd', 'out', 'frame', 'frame')])
    expect(cpp).toContain('// Boids (Reynolds flocking)')
    // count clamped to 80 ⇒ state arrays sized [80]; speed slider max ⇒ 0.700 rate.
    expect(cpp).toContain('_bx_bd[80]')
    expect(cpp).toContain('* 0.700f)')
    // Unwired colour falls back to the r/g/b props.
    expect(cpp).toContain('CRGB(10, 20, 30)')
  })

  it('bounds the Boids weights and range to their sliders, wired or not', () => {
    const range = node('rg', 'Random', 'signal', { min: -5, max: 20 })
    const cpp = generateCpp([range, node('bd', 'Boids', 'pattern', { separation: 0.6 }), outputNode], [
      edge('e1', 'rg', 'bd', 'value', 'visualRange'),
      edge('e2', 'bd', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('_sx*(0.6)*0.05f')
    expect(cpp).toContain('constrain((isfinite(n_rg_value) ? n_rg_value : 0.0f),1.0f,8.0f)')
  })

  it('reads every Boids colour mode but solid through the palette', () => {
    const mk = (colorMode: string) =>
      generateCpp([node('bd', 'Boids', 'pattern', { colorMode, count: 10, palette: 'ocean' }), outputNode], [edge('e1', 'bd', 'out', 'frame', 'frame')])
    for (const mode of ['palette', 'heading', 'density', 'position', 'radial', 'cycle']) {
      expect(mk(mode)).toContain('CRGB _bc=ColorFromPalette(paldef_ocean,(uint8_t)(')
      // The preview's hsv() wheel and FastLED's CHSV wheel disagree; no mode uses either.
      expect(mk(mode)).not.toContain('CHSV(')
      expect(mk(mode)).not.toContain('_bc0')
    }
    expect(mk('heading')).toContain('(atan2f(_diry,_dirx)/6.2831853f+0.5f)*255.0f')
    expect(mk('palette')).toContain('(uint8_t)(_i/(float)_count*255.0f)')
    // Density colours by neighbour count — only this mode allocates the _nn array.
    expect(mk('density')).toContain('_bnn_bd[_i]/8.0f')
    expect(mk('density')).toContain('int _bnn_bd[80];')
    expect(mk('palette')).not.toContain('_bnn_bd[80]')
    // Position colours by matrix coordinate.
    expect(mk('position')).toContain('_bx_bd[_i]/WIDTH+_by_bd[_i]/HEIGHT')
    // Cycle is time-driven, so it pulls in the `t` clock, wrapped before the
    // byte cast; radial builds a centre-distance ramp with pre-loop constants.
    expect(mk('cycle')).toContain('fmodf(t*0.1f,1.0f)*255.0f')
    expect(mk('cycle')).toContain('float t = (float)((millis())')
    expect(mk('radial')).toContain('float _bcx=WIDTH/2.0f,_bcy=HEIGHT/2.0f')
    expect(mk('radial')).toContain('/_bmr)*255.0f')
    // Solid keeps the single base-colour path and reads no palette.
    expect(mk('solid')).toContain('_bc=_bc0')
    expect(mk('solid')).not.toContain('atan2f')
    expect(mk('solid')).not.toContain('paldef_ocean')
  })

  it('scales Noise speed per noiseType variant', () => {
    const worley = node('w', 'Noise', 'pattern', { noiseType: 'worley', speed: 1, scale: 1 })
    const gabor = node('g', 'Noise', 'pattern', { noiseType: 'gabor', speed: 1, scale: 1 })
    const noise4d = node('n4', 'Noise', 'pattern', { noiseType: 'noise4d', speed: 1, scale: 1 })
    expect(generateCpp([worley, outputNode], [edge('e', 'w', 'out', 'frame', 'frame')])).toContain('* 5.000f)')
    expect(generateCpp([gabor, outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])).toContain('* 1.500f)')
    expect(generateCpp([noise4d, outputNode], [edge('e', 'n4', 'out', 'frame', 'frame')])).toContain('* 2.000f)')
  })

  it('does not include float t for static graphs', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 100, g: 100, b: 100 })
    const cpp = generateCpp([sc, outputNode], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('float t =')
  })

  it('emits mapFloat helper only when MapRange is present', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 0 })
    const withoutMapRange = generateCpp([sc, outputNode], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(withoutMapRange).not.toContain('mapFloat')

    const mr = node('mr', 'MapRange', 'math', { inMin: 0, inMax: 1, outMin: 0, outMax: 255 })
    const withMapRange = generateCpp([mr], [])
    expect(withMapRange).toContain('float mapFloat(')
  })

  it('emits wired MapRange output bounds', () => {
    const value = node('value', 'Math', 'math', { mathOp: 'add', a: 0.5, b: 0 })
    const lo = node('lo', 'Math', 'math', { mathOp: 'add', a: 10, b: 0 })
    const hi = node('hi', 'Math', 'math', { mathOp: 'add', a: 20, b: 0 })
    const mr = node('mr', 'MapRange', 'math', { inMin: 0, inMax: 1, outMin: 0, outMax: 1 })
    const cpp = generateCpp(
      [value, lo, hi, mr],
      [
        edge('e1', 'value', 'mr', 'result', 'value'),
        edge('e2', 'lo', 'mr', 'result', 'outMin'),
        edge('e3', 'hi', 'mr', 'result', 'outMax'),
      ])
    expect(cpp).toContain('mapFloat(n_value_result, 0, 1, n_lo_result, n_hi_result)')
  })

  it('keeps division floating-point when both unwired operands are integers', () => {
    const cpp = generateCpp([node('quarter', 'Math', 'math', { mathOp: 'divide', a: 1, b: 4 })], [])
    // Check the final specialized sketch: constant folding must not remove the cast.
    expect(cpp).toContain('(float)(1) / (4)')
  })

  it('emits Math result variable for the selected operation', () => {
    const add = node('a', 'Math', 'math', { mathOp: 'add', a: 1, b: 2 })
    const cpp = generateCpp([add], [])
    expect(cpp).toContain('n_a_result')
    expect(cpp).toContain('(1) + (2)')
    const mul = generateCpp([node('a', 'Math', 'math', { mathOp: 'multiply', a: 3, b: 4 })], [])
    expect(mul).toContain('(3) * (4)')
  })

  it('emits every Ease variant through its compatible FastLED primitive', () => {
    const expected = {
      inOutCubic: 'ease8InOutCubic(',
      inOutQuad: 'ease8InOutQuad(',
      inOutApprox: 'ease8InOutApprox(',
      inQuad: 'fl::easeInQuad8(',
      outQuad: 'fl::easeOutQuad8(',
      inCubic: 'fl::easeInCubic8(',
      outCubic: 'fl::easeOutCubic8(',
      inSine: 'fl::easeInSine8(',
      outSine: 'fl::easeOutSine8(',
      inOutSine: 'fl::easeInOutSine8(',
      triwave: 'triwave8(',
      quadwave: 'quadwave8(',
      cubicwave: 'cubicwave8(',
    }
    for (const [easeType, primitive] of Object.entries(expected)) {
      const ease = node('ease', 'Ease', 'math', { easeType, t: 0.5 })
      expect(generateCpp([ease], []), easeType).toContain(primitive)
    }

    const linear = generateCpp([node('ease', 'Ease', 'math', { easeType: 'linear', t: 0.5 })], [])
    expect(linear).toContain('float n_ease_result = (uint8_t)(constrain(0.5, 0.0f, 1.0f) * 255) / 255.0f;')
    expect(linear).not.toContain('fl::ease')

    const unknown = generateCpp([node('ease', 'Ease', 'math', { easeType: 'unknown', t: 0.5 })], [])
    expect(unknown).toContain('ease8InOutCubic(')
  })

  it('chains node output as input to downstream node', () => {
    const timeN = node('t1', 'TimeNode', 'math', {})
    const sin   = node('s1', 'Function', 'math', { fn: 'sin' })
    const cpp = generateCpp(
      [timeN, sin],
      [edge('e1', 't1', 's1', 'time', 'x')]
    )
    expect(cpp).toContain('n_t1_time')
    // dt is measured: the time since this node's previous loop, 0 on the first.
    expect(cpp).toContain('static float _timePrev_t1 = -1.0f;')
    expect(cpp).toContain('float n_t1_dt = _timePrev_t1 < 0.0f ? 0.0f : fmaxf(0.0f, n_t1_time - _timePrev_t1); _timePrev_t1 = n_t1_time;')
    // sin takes x in whole cycles, so the wired time is scaled by TWO_PI.
    expect(cpp).toContain('float n_s1_result = sin((n_t1_time) * TWO_PI);')
  })

  it('emits each Function curve over its wired or baked x', () => {
    const emit = (fn: string) => generateCpp([node('fn', 'Function', 'math', { fn, x: 0.25 })], [])
    expect(emit('sin')).toContain('float n_fn_result = sin((0.25) * TWO_PI);')
    expect(emit('cos')).toContain('float n_fn_result = cos((0.25) * TWO_PI);')
    expect(emit('abs')).toContain('float n_fn_result = fabs(0.25);')
    expect(emit('sqrt')).toContain('float n_fn_result = sqrtf(fmaxf(0.0f, 0.25));')
    expect(emit('square')).toContain('float n_fn_result = ((0.25) * (0.25));')
    expect(emit('floor')).toContain('float n_fn_result = floorf(0.25);')
    expect(emit('round')).toContain('float n_fn_result = floorf((0.25) + 0.5f);')
  })

  it('emits an HSV To RGB node on the 0–255 hue wheel', () => {
    const hsv = node('c', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 128, s: 1, v: 0.8 })
    const cpp = generateCpp([hsv], [])
    // The 0–255 hue becomes degrees on the preview's wheel, which _hsv wraps.
    expect(cpp).toContain('CRGB n_c_color = _hsv((128)*(360.0f/255.0f), 1, 0.8);')
    expect(cpp.match(/^CRGB _hsv\(float h, float s, float v\) \{$/gm)).toHaveLength(1)
  })

  it('emits a time-based HueCycle color in cycles per second', () => {
    const hueCycle = node('hc', 'HueCycle', 'color', { rate: 0.25, s: 0.8, v: 0.7 })
    const solid = node('sc', 'SolidColor', 'pattern')
    const cpp = generateCpp(
      [hueCycle, solid, outputNode],
      [
        edge('e1', 'hc', 'sc', 'color', 'color'),
        edge('e2', 'sc', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('float t = (float)((millis()) & 0x7FFFFFu) / 1000.0f;')
    expect(cpp).toContain('t * (0.25)')
    expect(cpp).toContain('fmodf(fmodf(_phase_hc, 1.0f) + 1.0f, 1.0f)')
    expect(cpp).toContain('n_hc_color = _hsv(_huePhase * 360.0f, 0.8, 0.7);')
    expect(cpp).toContain('fill_solid(buf_sc, NUM_LEDS, n_hc_color);')
  })

  it('emits a BPM-rate unipolar Wave with its low/high range', () => {
    // The old BeatSin{bpm,low,high}: a unipolar sine on a BPM rate, scaled by
    // high-low (amplitude) and lifted by low (offset).
    const bs = node('b', 'Wave', 'signal', { rateUnit: 'BPM', bpm: 120, unipolar: true, amplitude: 1, offset: 0 })
    const cpp = generateCpp([bs], [])
    // BPM reads wire-then-property, then converts to Hz.
    expect(cpp).toContain('t * (((120) / 60.0f))')
    expect(cpp).toContain('n_b_result = (1) * ((sinf(6.2831853f * _arg) + 1.0f) * 0.5f);')
  })

  it('emits Noise LFO as inoise16 fBm over time with a wrapped phase', () => {
    const ns = node('n', 'NoiseSignal', 'signal', { speed: 0.5, min: 1, max: 3, octaves: 2, seed: 7 })
    const cpp = generateCpp([ns], [])
    expect(cpp).toContain('for (int _o = 0; _o < 2; _o++) {')
    expect(cpp).toContain('fmodf(_z * _freq, 256.0f) * 65536.0f')
    expect(cpp).toContain('inoise16(_x, _y)')
    expect(cpp).toContain('(0.5 * 2.000f)')
    const clamped = generateCpp([node('m', 'NoiseSignal', 'signal', { octaves: 9 })], [])
    expect(clamped).toContain('_o < 3;')
  })

  it('resolves matrix expressions before emitting scalar properties', () => {
    // The old BeatSin{low: 'center_y', high: 'num_leds / 8'} is now a BPM Wave
    // whose offset/amplitude are sliders, which take numbers rather than
    // expressions, so the matrix expressions are carried by Random here.
    const bs = node('bx', 'Wave', 'signal', { rateUnit: 'BPM', bpm: 80, unipolar: true, offset: 3.5, amplitude: 4.5 })
    const random = node('rx', 'Random', 'signal', { min: 'max_x', max: 'w + h' })
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const b1 = node('b1', 'BrightnessMod', 'composite', {})
    const b2 = node('b2', 'BrightnessMod', 'composite', {})
    const cpp = generateCpp([bs, random, sc, b1, b2, outputNode], [
      edge('e1', 'sc', 'b1', 'frame', 'frame'),
      edge('e2', 'b1', 'b2', 'frame', 'frame'),
      edge('e3', 'b2', 'out', 'frame', 'frame'),
      edge('e4', 'bx', 'b1', 'result', 'brightness'),
      edge('e5', 'rx', 'b2', 'value', 'brightness'),
    ])
    expect(cpp).toContain('((80) / 60.0f)')
    expect(cpp).toContain('n_bx_result = (3.5) + (4.5) * ((sinf(6.2831853f * _arg) + 1.0f) * 0.5f);')
    expect(cpp).toContain('float n_rx_value = 7.0f + (random16() / 65535.0f) * 9.0f;')
  })

  it('emits seeded Random with a per-instance 16-bit LCG draw', () => {
    const random = node('rs', 'Random', 'signal', { min: -1, max: 1, seed: 77 })
    const cpp = generateCpp([random], [])
    expect(cpp).toContain('static uint32_t _rng_rs = 77u')
    expect(cpp).toContain('(_rng_rs >> 16) & 0xFFFFu')
    expect(cpp).not.toContain('random16() / 65535.0f')
  })

  it('emits a millis()-based Clock with bpm/beatsPerBar/subdivision baked in', () => {
    const clk = node('clk', 'TempoClock', 'signal', { bpm: 128, beatsPerBar: 4, subdivision: 2 })
    const cpp = generateCpp([clk], [])
    expect(cpp).toContain('_clkOrigin_clk')
    expect(cpp).toContain('float _clkBpmP_clk = fmaxf(1.0f,128);')
    // Rounded like the preview's Math.round, never truncated: a wired 3.6 is 4.
    expect(cpp).toContain('int _clkBar_clk = (int)fmaxf(1.0f,roundf(4));')
    expect(cpp).toContain('int _clkSub_clk = (int)fmaxf(1.0f,roundf(2));')
    expect(cpp).toContain('% (uint32_t)_clkBar_clk == 0u')
    expect(cpp).toContain('float n_clk_bpm')
    expect(cpp).toContain('float n_clk_phase')
    expect(cpp).toContain('bool n_clk_beat')
    expect(cpp).toContain('bool n_clk_bar')
    expect(cpp).toContain('bool n_clk_sub')
  })

  it('Clock reads tap/sync/reset from wired bool sources', () => {
    const tap = node('tapsrc', 'Compare', 'math', {})
    const clk = node('clk2', 'TempoClock', 'signal', { bpm: 100 })
    const cpp = generateCpp([tap, clk], [
      edge('e1', 'tapsrc', 'clk2', 'result', 'tap'),
    ])
    expect(cpp).toContain('n_tapsrc_result')
  })

  it('emits a sine Wave oscillator', () => {
    const w = node('w', 'Wave', 'math', { amplitude: 2, frequency: 0.5, phase: 0.25, waveform: 'sine' })
    const cpp = generateCpp([w], [])
    expect(cpp).toContain('t * (0.5)')
    expect(cpp).toContain('_arg = (_phase_n_w_result + (0.25))')
    expect(cpp).toContain('sinf(6.2831853f * _arg)')
    expect(cpp).toContain('float t = (float)((millis())') // needs the time variable
  })

  it('emits each Wave waveform shape', () => {
    const shape = (waveform: string) =>
      generateCpp([node('w', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0, waveform })], [])
    expect(shape('square')).toContain('(_ph < 0.5f) ?')
    expect(shape('sawtooth')).toContain('2.0f * _ph - 1.0f')
    expect(shape('triangle')).toContain('4.0f * fabsf(_ph - 0.5f) - 1.0f')
  })

  it('emits Math combining two waves per operation', () => {
    // Two Wave nodes feed a Math node; check the combine expression.
    const mk = (mathOp: string) => {
      const wa = node('wa', 'Wave', 'math', { amplitude: 1, frequency: 1, phase: 0, waveform: 'sine' })
      const wb = node('wb', 'Wave', 'math', { amplitude: 1, frequency: 2, phase: 0, waveform: 'sine' })
      const cw = node('cw', 'Math', 'math', { mathOp })
      return generateCpp([wa, wb, cw], [
        edge('e1', 'wa', 'cw', 'result', 'a'),
        edge('e2', 'wb', 'cw', 'result', 'b'),
      ])
    }
    expect(mk('add')).toContain('(n_wa_result) + (n_wb_result)')
    expect(mk('subtract')).toContain('(n_wa_result) - (n_wb_result)')
    expect(mk('multiply')).toContain('(n_wa_result) * (n_wb_result)')
    expect(mk('average')).toContain('((n_wa_result) + (n_wb_result)) * 0.5f')
    expect(mk('max')).toContain('max((float)(n_wa_result), (float)(n_wb_result))')
    // Modulo wraps into [0, b) and a zero divisor yields 0 rather than NaN.
    expect(mk('modulo')).toContain('((n_wb_result) == 0.0f ? 0.0f : fmodf(fmodf(n_wa_result, n_wb_result) + (n_wb_result), n_wb_result))')
  })

  it('emits Plasma Sine Grid coloured through its palette', () => {
    const nf = node('nf', 'Plasma', 'pattern', { plasmaStyle: 'sineGrid', speed: 1, scale: 1, palette: 'ocean' })
    const cpp = generateCpp([nf, outputNode], [edge('e', 'nf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
    expect(cpp).not.toContain('CHSV((uint8_t)((_v')  // no longer hardcoded hue
  })

  it('emits blur2d with an XYMap (required since FastLED 3.10)', () => {
    const blur = node('bl', 'Blur2D', 'pattern', { amount: 0.5 })
    const cpp = generateCpp([blur], [])
    expect(cpp).toContain('const uint8_t _bl=(uint8_t)(constrain(0.5,0.0f,1.0f)*255.0f); if (WIDTH==1||HEIGHT==1) blur1d(buf_bl, (uint16_t)(WIDTH*HEIGHT), _bl); else blur2d(buf_bl, WIDTH, HEIGHT, _bl, _xyMap);')
    expect(cpp).toContain('fl::XYMap _xyMap = fl::XYMap::constructRectangularGrid(WIDTH, HEIGHT);')
  })

  it('omits the XYMap declaration when nothing blurs', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const cpp = generateCpp([sc, outputNode], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('XYMap')
  })

  it('emits a Code node body verbatim into its buffer', () => {
    const code = 'leds[beatsin16(7, 0, NUM_LEDS - 1)] |= CHSV(0, 200, 255);'
    const cd = node('cd', 'Code', 'pattern', { code })
    const cpp = generateCpp([cd, outputNode], [edge('e', 'cd', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB* leds = buf_cd;')
    expect(cpp).toContain(code)   // pasted verbatim, no transpile
  })

  it('emits a Code node global section at file scope, loop body in loop()', () => {
    const cd = node('cd', 'Code', 'pattern', {
      globalCode: 'uint8_t gHue = 0;',
      code: 'leds[0] = CHSV(gHue, 255, 255);',
    })
    const cpp = generateCpp([cd, outputNode], [edge('e', 'cd', 'out', 'frame', 'frame')])
    // Global declaration lands above setup(), not inside the loop.
    expect(cpp).toContain('uint8_t gHue = 0;')
    expect(cpp.indexOf('uint8_t gHue = 0;')).toBeLessThan(cpp.indexOf('void setup()'))
    // Loop body is still emitted inside loop(), after setup().
    expect(cpp.indexOf('CRGB* leds = buf_cd;')).toBeGreaterThan(cpp.indexOf('void loop()'))
  })

  // A node id comes from the project file, so it is file content like any label.
  it('keeps a Code node id on its one comment line', () => {
    const id = 'cd\nint stray = 1;\n//'
    const cd = node(id, 'Code', 'pattern', { globalCode: 'uint8_t hue = 0;', code: 'leds[0] = CRGB(hue, 0, 0);' })
    const lines = generateCpp([cd, outputNode], [edge('e1', id, 'out', 'frame', 'frame')]).split('\n')
    expect(lines).not.toContain('int stray = 1;')
    expect(lines.filter((line) => line.includes('Code node'))).toHaveLength(1)
  })

  it('seeds a Code node buffer from a wired frame input', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const cd = node('cd', 'Code', 'pattern', { code: 'fadeToBlackBy(leds, NUM_LEDS, 40);' })
    const cpp = generateCpp([sc, cd, outputNode], [
      edge('e1', 'sc', 'cd', 'frame', 'frame'),
      edge('e2', 'cd', 'out', 'frame', 'frame'),
    ])
    // Its source has no other reader, so the Code node runs on it in place.
    expect(cpp).toContain('CRGB* const buf_sc = leds;')
    expect(cpp).not.toContain('::memmove(buf_cd, buf_sc,')
  })

  it('emits a Frame Transform that resamples from the source buffer per mode', () => {
    const mk = (properties: Record<string, unknown>) => {
      const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
      const tr = node('tr', 'FrameTransform', 'composite', properties)
      return generateCpp([sc, tr, outputNode], [
        edge('e1', 'sc', 'tr', 'frame', 'frame'),
        edge('e2', 'tr', 'out', 'frame', 'frame'),
      ])
    }
    const spin = mk({ mode: 'smooth', rotationRate: 90 })
    expect(spin).toContain('// Frame Transform: smooth, black, bilinear')
    expect(spin).toContain('_ftCo=cosf(_ftA)')
    expect(spin).toMatch(/_sampleFrame\(buf_sc, ?_sx, ?_sy/) // gathers from the source buffer
    expect(mk({ offsetXRate: 6 })).toContain('(_x-_ftOx+WIDTH)%WIDTH') // whole pixels, wrapped
    expect(mk({ mode: 'smooth', scaleRate: 90 })).toContain('float _s=powf(2.0f,_w<1.0f?_w:2.0f-_w);')
  })

  it('emits a blank Frame Transform when its frame input is unconnected', () => {
    const tr = node('tr', 'FrameTransform', 'composite', { mode: 'smooth', rotationRate: 90 })
    const cpp = generateCpp([tr, outputNode], [edge('e', 'tr', 'out', 'frame', 'frame')])
    expect(cpp).toContain('Frame Transform: no input')
  })

  it('emits an Array loop that composites accumulating copies from the source', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const mk = (props: Record<string, unknown>) => {
      const arr = node('arr', 'Array', 'composite', props)
      return generateCpp([sc, arr, outputNode], [
        edge('e1', 'sc', 'arr', 'frame', 'frame'),
        edge('e2', 'arr', 'out', 'frame', 'frame'),
      ])
    }
    const add = mk({ count: 4, offsetX: 3, offsetY: 0, angle: 30, scale: 0.9, falloff: 0.7, blendMode: 'add' })
    expect(add).toContain('// Array x4')
    expect(add).toContain('for(int _i=3;_i>=0;_i--)')       // high→low paint order
    expect(add).toContain('65536.0f/powf(fl::max(0.05f, 0.9),_i)') // per-copy scale accumulation
    expect(add).toContain('powf(0.7,_i)*65536.0f')              // per-copy falloff
    expect(add).toContain('CRGB _s=buf_sc[_aSrc];')           // samples the source buffer
    expect(add).toContain('qadd8(_o.r,_r)')                  // add = saturating add
    expect(mk({ blendMode: 'lighten' })).toContain('fl::max(_o.r,_r)')
    expect(mk({ blendMode: 'over' })).toContain('uint8_t _cov=fl::max(_r,fl::max(_g,_b));')
    // Lighten is the default, and what an unknown mode falls back to, as in the preview.
    expect(mk({})).toContain('_o.r=fl::max(_o.r,_r);')
    expect(mk({ blendMode: 'screen' })).not.toContain('qadd8(_o.r,_r)')
    // The slider's bound holds a saved count past it, as the preview does.
    expect(mk({ count: 40 })).toContain('// Array x24')
  })

  it('emits a blank Array when its frame input is unconnected', () => {
    const arr = node('arr', 'Array', 'composite', { count: 3 })
    const cpp = generateCpp([arr, outputNode], [edge('e', 'arr', 'out', 'frame', 'frame')])
    expect(cpp).toContain('Array: no input')
  })

  it('uses a runtime loop bound when count/angle are wired', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const cnt = node('cnt', 'Wave', 'signal', { waveform: 'sawtooth', unipolar: true, frequency: 1 })
    const ang = node('ang', 'TimeNode', 'signal', {})
    const arr = node('arr', 'Array', 'composite', { count: 5, angle: 0, blendMode: 'add' })
    const cpp = generateCpp([sc, cnt, ang, arr, outputNode], [
      edge('e1', 'sc', 'arr', 'frame', 'frame'),
      edge('e2', 'cnt', 'arr', 'result', 'count'),
      edge('e3', 'ang', 'arr', 'time', 'angle'),
      edge('e4', 'arr', 'out', 'frame', 'frame'),
    ])
    // Wired count → runtime bound clamped to the slider's [1,24]; wired angle → expression.
    expect(cpp).toContain('_cnt=_cnt<1?1:(_cnt>24?24:_cnt)')
    expect(cpp).toContain('for(int _i=_cnt-1;_i>=0;_i--)')
    expect(cpp).toContain('float _aa=((isfinite(n_ang_time) ? n_ang_time : 0.0f))*_i*0.01745329f;')
    expect(cpp).not.toContain('// Array x')                  // count is dynamic now
  })

  it('remaps through XY() for a serpentine matrix', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, serpentine: true })
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('uint16_t XY(uint8_t x, uint8_t y)')
    expect(cpp).toContain('leds[XY(_x, _y)] = buf_sc[_y * WIDTH + _x]')
    expect(cpp).not.toContain('::memmove(leds,')
  })

  it('uses a straight memmove (no XY) for a progressive matrix', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, outputNode], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('XY(')
    // The terminal node renders into `leds` directly — no second buffer to copy.
    expect(cpp).toContain('CRGB* const buf_sc = leds;')
    expect(cpp).not.toContain('::memmove(leds, buf_sc,')
  })

  it('renders at 2× and downscales into leds when supersample is on', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 16, height: 16, renderResolution: '2x smooth' })
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    // Render buffers are the 2× resolution; the physical strip stays 16×16.
    expect(cpp).toContain('#define SS       2')
    expect(cpp).toContain('#define PANEL_W  16')
    expect(cpp).toContain('#define PANEL_LEDS (PANEL_W * PANEL_H)')
    expect(cpp).toMatch(/#define WIDTH {4}\d+ +\/\/ render size: SS x the panel/)
    expect(cpp).toContain('CRGB leds[PANEL_LEDS];')
    expect(cpp).toContain('FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, PANEL_LEDS)')
    // Block-average downscale into the physical LED index.
    expect(cpp).toContain('CRGB _c = buf_sc[(_y * SS + _sy) * WIDTH + (_x * SS + _sx)];')
    expect(cpp).toContain('leds[_y * PANEL_W + _x] = CRGB(_r / (SS * SS), _g / (SS * SS), _b / (SS * SS));')
    expect(cpp).not.toContain('::memmove(leds,')
  })

  it('downscales through XY() when supersample and serpentine are both on', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, renderResolution: '2x smooth', serpentine: true })
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('const uint8_t _xytable[64] PROGMEM')
    expect(cpp).toContain('uint16_t XY(uint8_t x, uint8_t y) { return pgm_read_byte(&_xytable[(uint16_t)y * PANEL_W + x]); }')
    expect(cpp).toContain('leds[XY(_x, _y)] = CRGB(_r / (SS * SS), _g / (SS * SS), _b / (SS * SS));')
  })

  it('bakes a wiring table for a 2x2 panel layout', () => {
    const out = node('out', 'MatrixOutput', 'output', {
      width: 4, height: 4, layout: 'panels', tilesX: 2, tilesY: 2,
    })
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    // Each 2x2 tile is 4 LEDs; tile (0,0) covers rows 0-1 cols 0-1 -> indices 0-3
    // row-major within the tile, tile (1,0) is the next chain slot (indices 4-7).
    expect(cpp).toContain('const uint8_t _xytable[16] PROGMEM = { 0,1,4,5,2,3,6,7,8,9,12,13,10,11,14,15 };')
    expect(cpp).toContain('leds[XY(_x, _y)] = buf_sc[_y * WIDTH + _x]')
  })

  it('falls back to plain matrix wiring for an invalid custom XY map', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 4, height: 4, layout: 'custom', customXYMap: 'not json' })
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, out], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('XY(')
    // The terminal node renders into `leds` directly — no second buffer to copy.
    expect(cpp).toContain('CRGB* const buf_sc = leds;')
    expect(cpp).not.toContain('::memmove(leds, buf_sc,')
  })

  it('leaves output unchanged when supersample is off', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp([sc, outputNode], [edge('e', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('#define SS')
    expect(cpp).not.toContain('PANEL_')
    expect(cpp).toContain('#define NUM_LEDS (WIDTH * HEIGHT)')
    expect(cpp).toContain('CRGB leds[NUM_LEDS];')
  })

  it('emits Fire2012 heat simulation coloured through its palette', () => {
    const fire = node('f', 'Fire', 'pattern', { fireStyle: 'fire2012', cooling: 55, sparking: 120, palette: 'heat' })
    const cpp = generateCpp([fire], [])
    expect(cpp).toContain('Fire2012')
    expect(cpp).toContain('_heat_f')
    // The 'heat' palette reproduces the classic HeatColors fire ramp.
    expect(cpp).toContain('ColorFromPalette(paldef_heat, _heat_f[_p][_s], 255, LINEARBLEND_NOWRAP)')
  })

  it('cools and sparks the classic Fire over the preview heat range, scaled to 0-255', () => {
    // The preview takes cool..2*cool off a 0-1 cell, cool = cooling/255*0.18,
    // and lands sparks at 0.75..1.
    const cpp = generateCpp([node('f', 'Fire', 'pattern', {})], [])
    expect(cpp).toContain('*0.18f;')
    expect(cpp).toContain('(uint8_t)((1.0f+(random8()/255.0f))*_cool)')
    expect(cpp).toContain('(uint8_t)(191.25f + (random8()/255.0f)*63.75f)')
  })

  describe.each([
    ['Fire', {}],
    ['Fire2012', { fireStyle: 'fire2012' }],
  ] as const)('%s extra controls', (_label, style) => {
    const fireNode = (props: Record<string, unknown> = {}) => node('f', 'Fire', 'pattern', { ...style, ...props })
    it('direction picks which macro is the primary (flame-base) axis', () => {
      const up = generateCpp([fireNode({ direction: 'up' })], [])
      expect(up).toContain('[HEIGHT][WIDTH]')
      const left = generateCpp([fireNode({ direction: 'left' })], [])
      expect(left).toContain('[WIDTH][HEIGHT]')
      // 'left' bases at the right edge, mapping x = WIDTH-1-p.
      expect(left).toContain('WIDTH-1-(_p)')
    })

    it('turbulence widens the sideways diffusion window', () => {
      // The window is a loop bound and a divisor, never an array size, so the
      // knob reads from a per-frame local and the value is in its initialiser.
      const narrow = generateCpp([fireNode({ turbulence: 0 })], [])
      const wide = generateCpp([fireNode({ turbulence: 2 })], [])
      expect(narrow).toContain('int _fireSpread_f=(int)roundf(constrain(0,0.0f,2.0f))')
      expect(wide).toContain('int _fireSpread_f=(int)roundf(constrain(2,0.0f,2.0f))')
      for (const cpp of [narrow, wide]) {
        expect(cpp).toContain('_ds=-_fireSpread_f; _ds<=_fireSpread_f')
        expect(cpp).toContain('(_fireSpread_f*2+2)')
      }
    })

    it('writes the palette colour straight through, with no grayscale blend', () => {
      const cpp = generateCpp([fireNode()], [])
      expect(cpp).not.toContain('_pmix')
      expect(cpp).not.toContain('_pkeep')
    })

    it('mirror folds the rendered buffer symmetric across its width', () => {
      const cpp = generateCpp([fireNode({ mirror: true })], [])
      expect(cpp).toContain('WIDTH-1-_x')
    })

    it('a nonzero seed emits a per-instance LCG instead of random8()', () => {
      const seeded = generateCpp([fireNode({ seed: 7 })], [])
      expect(seeded).toContain('_fireLcg_f = 7u')
      expect(seeded).not.toContain('random8()/255.0f')
      const unseeded = generateCpp([fireNode()], [])
      expect(unseeded).not.toContain('_fireLcg_f')
      expect(unseeded).toContain('random8()/255.0f')
    })
  })

  it('emits deterministic seed hooks for seeded stochastic nodes', () => {
    const particles = generateCpp([node('p', 'Particles', 'pattern', { seed: 321 })], [])
    // The node draws from its own stream; it never reseeds FastLED's global one.
    expect(particles).toContain('static uint32_t v=321u;')
    expect(particles).not.toContain('random16_set_seed(')
    expect(particles).not.toMatch(/\brandom(?:8|16)\(/)

    const noiseCpp = generateCpp([node('n', 'Noise', 'pattern', { noiseType: 'fbm', seed: 9 })], [])
    expect(noiseCpp).toContain('float _spd=')
    // The preview's seedOffset seeds the phase clock, as speedPhase(key, t + offset) does.
    expect(noiseCpp).toContain(`(t + ${floatLit(seedOffset(9, 0), 6)}) * (_spd)`)

    const confetti = generateCpp([node('c', 'Confetti', 'pattern', { seed: 17 })], [])
    expect(confetti).toContain('static uint32_t _rng_c=17u')
    expect(confetti).not.toContain('random16(NUM_LEDS)')
  })

  it('emits a Shape polygon with a fractional-sides morph blend and AA composite', () => {
    const shape = node('sh', 'Shape', 'pattern', {
      shape: 'polygon', cx: 0.5, cy: 0.5, size: 6, sides: 5, rotation: 30,
      thickness: 1.5, filled: true, fill: '#ff0080', edge: '#00e0ff',
    })
    const cpp = generateCpp([shape, outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float n = fmaxf(3.0f, sides), lower = floorf(n), amount = n - lower;')
    expect(cpp).toContain('_sd=_sdfMorphPolygon(_lx,_ly,_sides,_size)')   // shared polygon SDF
    expect(cpp).toContain('CRGB _fill=CRGB(255, 0, 128)')                 // fill hex → CRGB
    expect(cpp).toContain('CRGB(0, 224, 255)')                           // edge hex → CRGB
    expect(cpp).toContain('nblend(buf_sh[_y*WIDTH+_x],_col,')             // over-composite
    expect((cpp.match(/\{/g) ?? []).length).toBe((cpp.match(/\}/g) ?? []).length) // balanced braces
  })

  it('emits a Shape rect/ellipse without the polygon branch', () => {
    const rectShape = node('sh', 'Shape', 'pattern', { shape: 'rect', cx: 0.5, cy: 0.5, size: 4, aspect: 2, filled: true, thickness: 0 })
    const rectCpp = generateCpp([rectShape, outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')])
    expect(rectCpp).toContain('_sd=_sdfRect(_lx,_ly,_size*_aspect,_size)')
    expect(rectCpp).not.toContain('_sd=_sdfMorphPolygon') // selected pass has no polygon branch
    const ell = node('sh', 'Shape', 'pattern', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 4, aspect: 1 })
    const ellCpp = generateCpp([ell, outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')])
    expect(ellCpp).toContain('_sd=_sdfEllipse(_lx,_ly,_size*_aspect,_size)')
  })

  it('emits wrapped Shape copies when wrap is enabled', () => {
    const shape = node('sh', 'Shape', 'pattern', { shape: 'rect', cx: 0.25, cy: 0.5, size: 2, aspect: 1, wrap: true, filled: true })
    const cpp = generateCpp([shape, outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _cxv=0.25,_cyv=0.5;')
    expect(cpp).toContain('float _cx=(WIDTH*0.5f-WIDTH)+_cxv*(WIDTH*2.0f),_cy=(HEIGHT*0.5f-HEIGHT)+_cyv*(HEIGHT*2.0f);')
    expect(cpp).toContain('float _wrapX[3]={-(float)WIDTH,0.0f,(float)WIDTH};')
    expect(cpp).toContain('float _wcx=_cx+_wrapX[_wx],_wcy=_cy+_wrapY[_wy];')
    expect((cpp.match(/\{/g) ?? []).length).toBe((cpp.match(/\}/g) ?? []).length) // balanced braces
  })

  it('emits a Shape centred on a pixel in Pixels units, with no off-edge margin', () => {
    const shape = node('sh', 'Shape', 'pattern', { shape: 'rect', units: 'pixels', cx: 4, cy: 4, size: 2, aspect: 1 })
    const cpp = generateCpp([shape, outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')], {}, { deferPruning: true })
    expect(cpp).toContain('float _cxv=4,_cyv=4;')
    expect(cpp).toContain('float _cx=_cxv+0.5f,_cy=_cyv+0.5f;')
    expect(cpp).not.toMatch(/_extentX|_mx/)
    // A value above 1 at 0–1 is a fraction like any other: no runtime test.
    const fraction = generateCpp([node('sh', 'Shape', 'pattern', { shape: 'rect', cx: 4, cy: 4 }), outputNode], [edge('e1', 'sh', 'out', 'frame', 'frame')])
    expect(fraction).not.toContain('>1.0f?')
  })

  it('Shape count/sides can be driven by a wired signal', () => {
    const shape = node('sh', 'Shape', 'pattern', { shape: 'polygon', sides: 5 })
    const time = node('tm', 'TimeNode', 'signal', {})
    const cpp = generateCpp([time, shape, outputNode], [
      edge('e1', 'tm', 'sh', 'time', 'sides'),
      edge('e2', 'sh', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('fl::max(3.0f,(float)((isfinite(n_tm_time) ? n_tm_time : 0.0f)))')   // wired sides expression
  })

  it('maps a Simplex2D palette property to its FastLED constant', () => {
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'lava' })
    const cpp = generateCpp([sx, outputNode], [edge('e1', 'sx', 'out', 'frame', 'frame')])
    expect(cpp).toContain('ColorFromPalette(paldef_lava')
  })

  it('emits custom named palettes for generated firmware', () => {
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'synthwave' })
    const cpp = generateCpp([sx, outputNode], [edge('e1', 'sx', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGBPalette16 paldef_synthwave(')
    expect(cpp).toContain('ColorFromPalette(paldef_synthwave')
  })

  it('resolves a connected PaletteSelector into the consuming node', () => {
    const sel = node('sel', 'PaletteSelector', 'color', { palette: 'ocean' })
    const sx  = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'rainbow' })
    const cpp = generateCpp([sel, sx, outputNode], [
      edge('e1', 'sel', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    // The connected selector's palette wins over the node's own property.
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
    expect(cpp).not.toContain('ColorFromPalette(paldef_rainbow')
  })

  it('resolves a connected PaletteBlend to the palette it blends', () => {
    const blend = node('bl', 'PaletteBlend', 'color', { paletteA: 'forest', paletteB: 'party', amount: 0.5 })
    const samp  = node('s', 'PaletteSampler', 'color', { t: 0.5 })
    const cpp = generateCpp([blend, samp], [edge('e1', 'bl', 's', 'palette', 'paletteIn')])
    expect(cpp).toContain('ColorFromPalette(pal_bl')
    expect(cpp).toContain('blend(paldef_forest[_i], paldef_party[_i], _amt)')
  })

  it('generates a self-contained eased palette sweep', () => {
    const sweep = node('ps', 'PaletteSweep', 'color', { palette: 'ocean', rate: 0.5, easing: 'inOutCubic' })
    const solid = node('solid', 'SolidColor', 'pattern')
    const cpp = generateCpp([sweep, solid, outputNode], [
      edge('e1', 'ps', 'solid', 'color', 'color'),
      edge('e2', 'solid', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('t * (fmaxf(0.0f, (0.5')
    expect(cpp).toContain('fmodf(fmodf(_phase_ps, 1.0f)')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
    // Ease's own byte curve gives the palette index; the sweep turns at the
    // palette's last colour, where the wrapping blend faded each leg back
    // toward the first.
    expect(cpp).toContain('ease8InOutCubic((uint8_t)(constrain(_psPos_ps, 0.0f, 1.0f) * 255)), 255, LINEARBLEND_NOWRAP);')
  })

  it('loops a palette sweep one way with the wrapping blend', () => {
    const sweep = node('ps', 'PaletteSweep', 'color', { palette: 'ocean', rate: 0.5, motion: 'loop', easing: 'linear' })
    const solid = node('solid', 'SolidColor', 'pattern')
    const cpp = generateCpp([sweep, solid, outputNode], [
      edge('e1', 'ps', 'solid', 'color', 'color'),
      edge('e2', 'solid', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _psPos_ps = _psPhase_ps;')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean, (uint8_t)(constrain(_psPos_ps, 0.0f, 1.0f) * 255), 255, LINEARBLEND);')
  })

  it('holds a Palette Sampler\'s ends when asked', () => {
    const ps = node('ps', 'PaletteSampler', 'color', { t: 1.25, palette: 'heat', ends: 'hold' })
    const sc = node('sc', 'SolidColor', 'pattern')
    const cpp = generateCpp([ps, sc, outputNode], [edge('e1', 'ps', 'sc', 'color', 'color'), edge('e2', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('{ float _ps=constrain(1.25, 0.0f, 1.0f); n_ps_color = ColorFromPalette(paldef_heat, (uint8_t)(_ps*255), 255, LINEARBLEND_NOWRAP); }')
  })

  it('inlines a group’s pattern code into the sketch', () => {
    const groups = {
      blue: {
        nodes: [
          node('sc', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'sc', 'go', 'frame', 'frame')],
      },
    }
    const grp = node('g1', 'Group', 'composite', { groupId: 'blue' })
    const cpp = generateCpp([grp, outputNode], [edge('e1', 'g1', 'out', 'frame', 'frame')], groups)
    expect(cpp).toContain('fill_solid(buf_g1__sc, NUM_LEDS, CRGB(0, 0, 255))')
  })

  it('flattens nested groups', () => {
    const groups = {
      inner: {
        nodes: [
          node('sc', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'sc', 'go', 'frame', 'frame')],
      },
      outer: {
        nodes: [
          node('ig', 'Group', 'composite', { groupId: 'inner' }),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [edge('e', 'ig', 'go', 'frame', 'frame')],
      },
    }
    const grp = node('g1', 'Group', 'composite', { groupId: 'outer' })
    const cpp = generateCpp([grp, outputNode], [edge('e1', 'g1', 'out', 'frame', 'frame')], groups)
    expect(cpp).toContain('fill_solid(buf_g1__ig__sc, NUM_LEDS, CRGB(0, 255, 0))')
  })

  it('emits a time-based Sequencer over its input buffers', () => {
    const a = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('b', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const seq = node('s', 'CrossfadeCycle', 'composite', { interval: 4, fade: 1 })
    const cpp = generateCpp([a, b, seq, outputNode], [
      edge('e1', 'a', 's', 'frame', 'p0'),
      edge('e2', 'b', 's', 'frame', 'p1'),
      edge('e3', 's', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('static CRGB* const _seq_s[] = { buf_a, buf_b };')
    expect(cpp).toContain('::memmove(buf_s, _seq_s[_idx], sizeof(CRGB) * NUM_LEDS)')
    expect(cpp).toContain('nblend(buf_s, _seq_s[(_idx + 1) % 2], NUM_LEDS, _m)')
    expect(cpp).toContain('float t = (float)((millis())')
  })

  it('a single-input Sequencer just copies that buffer', () => {
    const a = node('a', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const seq = node('s', 'CrossfadeCycle', 'composite', {})
    const cpp = generateCpp([a, seq, outputNode], [
      edge('e1', 'a', 's', 'frame', 'p0'),
      edge('e2', 's', 'out', 'frame', 'frame'),
    ])
    // A copy of a source nothing else reads: the source renders in its place.
    expect(cpp).toContain('CRGB* const buf_a = leds;')
    expect(cpp).not.toContain('::memmove(buf_s, buf_a,')
  })

  it('wires an exposed group parameter to its internal consumer', () => {
    const groups = {
      dim: {
        nodes: [
          node('gi', 'GroupInput', 'composite', { paramId: 'p' }),
          node('white', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 }),
          node('bm', 'BrightnessMod', 'composite', {}),
          node('go', 'GroupOutput', 'output', {}),
        ],
        edges: [
          edge('e1', 'gi', 'bm', 'out', 'brightness'),
          edge('e2', 'white', 'bm', 'frame', 'frame'),
          edge('e3', 'bm', 'go', 'frame', 'frame'),
        ],
      },
    }
    const pot = node('pot', 'PotInput', 'hardware', { pin: 34 })
    const grp = node('g1', 'Group', 'composite', { groupId: 'dim' })
    ;(grp.data as unknown as { inputs: unknown[] }).inputs = [{ id: 'p', label: 'p', dataType: 'float' }]
    const cpp = generateCpp([pot, grp, outputNode], [
      edge('e1', 'pot', 'g1', 'value', 'p'),
      edge('e2', 'g1', 'out', 'frame', 'frame'),
    ], groups)
    // The PotInput value reaches the group's BrightnessMod through the param.
    expect(cpp).toContain('n_pot_value')
  })

  it('emits a blended CRGBPalette16 for PaletteBlend', () => {
    const pb = node('pb', 'PaletteBlend', 'color', { paletteA: 'heat', paletteB: 'ocean', amount: 0.5 })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, sx, outputNode], [
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGBPalette16 pal_pb;')
    // Entry by entry, as the evaluator samples at i/15: no lookup at index
    // 255 to wrap entry 15 round to entry 0.
    expect(cpp).toContain('for (int _i = 0; _i < 16; _i++) pal_pb[_i] = blend(paldef_heat[_i], paldef_ocean[_i], _amt);')
    expect(cpp).not.toContain('ColorFromPalette(paldef_heat')
    expect(cpp).toContain('ColorFromPalette(pal_pb,')
  })

  it('keeps the rgb gradient emission and adds the hue helper only for hue modes', () => {
    const emit = (type: string, mixMode?: string) => {
      const g = node('gf', type, 'pattern', mixMode ? { mixMode } : {})
      return generateCpp([g, outputNode], [edge('e', 'gf', 'out', 'frame', 'frame')])
    }
    const plain = emit('GradientFrame')
    expect(plain).toContain('(uint8_t)(_gfA_gf.r*(1-_t)+_gfB_gf.r*_t+0.5f)')
    expect(plain).not.toContain('_hueMix')
    const short = emit('GradientFrame', 'hsvShort')
    expect(short).toContain('=_hueMix(_gfA_gf, _gfB_gf, _t, false);')
    expect(short.match(/static inline CRGB _hueMix\(/g)).toHaveLength(1)
    expect(short).toContain('LONGEST_HUES:SHORTEST_HUES')
    expect(emit('GradientFrame', 'hsvLong')).toContain('_hueMix(_gfA_gf, _gfB_gf, _t, true)')
  })

  it('repeats a Noise or Field Noise block shifted and blended for wrapX, once-only helper', () => {
    const emit = (type: string, cat: string, props: Record<string, unknown>) =>
      generateCpp([node('n', type, cat, props), node('m', 'FieldToFrame', 'field', {}), outputNode], type === 'Noise'
        ? [edge('e', 'n', 'out', 'frame', 'frame')]
        : [edge('e1', 'n', 'm', 'field', 'field'), edge('e2', 'm', 'out', 'frame', 'frame')])
    const plain = emit('FieldNoise', 'field', {})
    expect(plain).not.toContain('_wrapXMix')
    const wrapped = emit('FieldNoise', 'field', { wrapX: true })
    expect(wrapped.match(/static inline float _wrapXMix\(/g)).toHaveLength(1)
    expect(wrapped).toContain('inoise8((uint16_t)((_x*_fnQ)>>(8-_o)),(uint16_t)((_y*_fnQ)>>(8-_o)),_z)')
    expect(wrapped).toContain('inoise8((uint16_t)(((_x+WIDTH)*_fnQ)>>(8-_o)),(uint16_t)((_y*_fnQ)>>(8-_o)),_z)')
    expect(wrapped).toContain('field_n[_y*WIDTH+_x]=_wrapXMix(field_n[_y*WIDTH+_x],_fv*_fnInv,_x);')
    expect(wrapped.match(/for\(int _y=0;_y<HEIGHT;_y\+\+\) for\(int _x=0;_x<WIDTH;_x\+\+\)/g)).toHaveLength(2)

    for (const noiseType of ['fbm', 'noise4d', 'worley', 'plasma', 'gabor']) {
      const cpp = emit('Noise', 'pattern', { noiseType, wrapX: true })
      expect(cpp, noiseType).toContain('_wrapXMix(field_n[')
      expect(cpp, noiseType).toContain('(_x+WIDTH)')
      expect(emit('Noise', 'pattern', { noiseType }), noiseType).not.toContain('_wrapXMix')
    }
  })

  it('emits noise shaping, Worley modes and curl flow, leaving the defaults as they were', () => {
    const noise = (props: Record<string, unknown>) => generateCpp([node('n', 'Noise', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(noise({ noiseType: 'fbm' })).not.toContain('fabsf(2.0f*constrain')
    expect(noise({ noiseType: 'fbm', noiseShape: 'ridged' }))
      .toContain('field_n[_i]=(1.0f-fabsf(2.0f*constrain(field_n[_i],0.0f,1.0f)-1.0f));')
    expect(noise({ noiseType: 'fbm', noiseShape: 'billow' }))
      .toContain('field_n[_i]=fabsf(2.0f*constrain(field_n[_i],0.0f,1.0f)-1.0f);')
    // With wrapX the shape runs after both passes have been blended.
    const wrapped = noise({ noiseType: 'fbm', noiseShape: 'billow', wrapX: true })
    expect(wrapped.indexOf('_wrapXMix(field_n[')).toBeLessThan(wrapped.indexOf('field_n[_i]=fabsf('))

    const f1 = noise({ noiseType: 'worley' })
    expect(f1).toContain('float _f1=1e9f;')
    expect(f1).toContain('field_n[_y*WIDTH+_x]=fl::min(1.0f,_f1);')
    expect(f1).not.toContain('_f2')
    const gap = noise({ noiseType: 'worley', worleyMode: 'f2f1' })
    expect(gap).toContain('float _f1=1e9f,_f2=1e9f;')
    expect(gap).toContain('if(_d<_f1){_f2=_f1;_f1=_d;}else if(_d<_f2)_f2=_d;')
    expect(gap).toContain('field_n[_y*WIDTH+_x]=fl::min(1.0f,_f2-_f1);')
    expect(noise({ noiseType: 'worley', worleyMode: 'edges' })).toContain('=fl::max(0.0f,1.0f-(_f2-_f1)*3.0f);')

    // fBm writes the shared field buffer, so shaping is Noise's common line.
    const fractal = (props: Record<string, unknown>) => noise({ noiseType: 'fbm', ...props })
    expect(fractal({})).toContain('field_n[_y*WIDTH+_x]=constrain((_v/_norm)*0.5f+0.5f,0.0f,1.0f);')
    expect(fractal({})).not.toContain('fabsf(2.0f*constrain')
    expect(fractal({ noiseShape: 'ridged' }))
      .toContain('field_n[_i]=(1.0f-fabsf(2.0f*constrain(field_n[_i],0.0f,1.0f)-1.0f));')

    const flow = (props: Record<string, unknown>) => generateCpp([node('n', 'FlowField', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(flow({})).toContain('float _dx=cosf(_a),_dy=sinf(_a);')
    expect(flow({})).not.toContain('_gx=')
    const curl = flow({ flowMode: 'curl' })
    expect(curl).toContain('(_snoise2(_nx+0.05f,_ny)-_snoise2(_nx-0.05f,_ny))*5.0f')
    expect(curl).toContain('float _dx=_gy*1.5f,_dy=-_gx*1.5f;')
    expect(curl).not.toContain('float _a=')
  })

  it('emits String Particles on each track and in each mode', () => {
    const sp = (props: Record<string, unknown>, trigger = false) => generateCpp(
      [node('n', 'StringParticles', 'pattern', props), ...(trigger ? [node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7) })] : []), outputNode],
      [edge('e', 'n', 'out', 'frame', 'frame'), ...(trigger ? [edge('t', 'btn', 'n', FIRST_BUTTON_HANDLE, 'trigger')] : [])])
    const row = sp({ track: 'row' })
    expect(row).toContain('_len=WIDTH;')
    expect(row).toContain('[(HEIGHT/2)*WIDTH+_k]=CRGB(_r,_g,_bl);')
    expect(row).toContain('static float _sp_np[64]')
    expect(row).not.toContain('_sp_nix')
    expect(row).not.toContain('inoise8((uint16_t)(_k*90)')
    expect(sp({ track: 'column' })).toContain('[_k*WIDTH+WIDTH/2]=CRGB(_r,_g,_bl);')
    const ring = sp({ track: 'ring', ringLeds: 40 })
    expect(ring).toContain('_len=40;')
    expect(ring).toContain('static uint16_t _sp_nix[40];')
    expect(ring).toContain('float _cx=(WIDTH-1)/2.0f,_cy=(HEIGHT-1)/2.0f,_rad=fl::min(_cx,_cy);')
    expect(ring).toContain('_sp_nix[_k]=_y*WIDTH+_x;')
    // Drift respawns a dead slot; meteors fire on a rising trigger, over a bed.
    // Its chance is tried, and a deposit laid, once in each whole frame owed;
    // moves and life run on the 60ths since the last frame.
    expect(row).toContain('for(int _try=0;_try<_ps_n_dots;_try++) for(int _i=0;_i<_n;_i++){ if(_sp_nl[_i]<=0&&random16()<(uint32_t)((_sp)*65536.0f))')
    expect(row).toContain('float _mv=_sp_nk[_i]==0?_sp_nv[_i]*_step*_sp_nl[_i]*_pf_n:_sp_nv[_i]*_pf_n;')
    expect(row).toContain('float _dc=_sp_ndec[_sp_nk[_i]]; _sp_nl[_i]-=_dc*_pf_n;')
    expect(row).toContain('for(int _age=_ps_n_dots-1;_age>=0;_age--){')
    expect(row).toContain('float _drag=powf(0.92f,_pf_n);')
    // A frame owing no whole frame leaves the trail unfaded.
    expect(row).toContain('if(_ps_n_dots>0){')
    expect(row).not.toContain('_tr&&!_sp_nprev')
    const meteors = sp({ track: 'row', mode: 'meteors' }, true)
    expect(meteors).toContain('if(_tr&&!_sp_nprev)')
    // With nothing wired to fire them, no meteor is ever launched.
    expect(sp({ track: 'row', mode: 'meteors' })).not.toContain('_sp_nprev')
    expect(meteors).toContain('inoise8((uint16_t)(_k*90)')
    expect(sp({ mode: 'meteors', bed: 0 })).not.toContain('inoise8((uint16_t)(_k*90)')
    // The trail fades on the shared trail clock, over the track's own length.
    expect(row).toContain('fadeToBlackBy(_sp_ntr, _len, _by);')
    expect(row).toContain('qadd8(')
  })

  it('steps Fire, Boids and Reaction Diffusion once for each whole frame owed, at most four', () => {
    const gen = (type: string, props: Record<string, unknown> = {}) =>
      generateCpp([node('n', type, 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    const capped = (tag: string) => `float _psf_${tag}O = _psf_${tag}C + _pf_n; int _psf_${tag} = (int)floorf(_psf_${tag}O + 0.001f); _psf_${tag}C = _psf_${tag}O - _psf_${tag}; if (_psf_${tag} > 4) _psf_${tag} = 4;`
    for (const props of [{}, { fireStyle: 'smoke' }]) {
      const fire = gen('Fire', props)
      expect(fire).toContain('float t = (float)((millis())')
      expect(fire).toContain(capped('n_heat'))
      expect(fire).toContain('for (int _fs = 0; _fs < _psf_n_heat; _fs++) {')
    }
    const fire2012 = gen('Fire', { fireStyle: 'fire2012' })
    expect(fire2012).toContain('float t = (float)((millis())')
    expect(fire2012).toContain('for(int _fs=0;_fs<_psf_n_heat;_fs++){')
    const boids = gen('Boids', { colorMode: 'solid' })
    expect(boids).toContain('float t = (float)((millis())')
    expect(boids).toContain(capped('n_steps'))
    expect(boids).toContain('for(int _st=0;_st<_psf_n_steps;_st++){')
    // The steered velocities persist, so a frame owing no step draws from them.
    expect(boids).toContain('static float _bnx_n[80], _bny_n[80];')
    const rd = gen('ReactionDiffusion')
    expect(rd).toContain('float t = (float)((millis())')
    expect(rd).toContain('(int)floorf(8)))*_psf_n_steps; _it<_iters; _it++) {')
  })

  it('lays a Lissajous or rose dot for each whole frame owed, back along the curve', () => {
    for (const formulaType of ['lissajousPath', 'rosePath']) {
      const cpp = generateCpp([node('n', 'FormulaPoints', 'pattern', { formulaType }), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
      expect(cpp).toContain('if(_ps_n_dots>0){')
      expect(cpp).toContain('for(int _age=_ps_n_dots-1;_age>=0;_age--){')
      expect(cpp).toContain('float _phase=(_age==0?_phase_n:_phase_n-_fp_nS*((float)_age/60.0f))*2.0f;')
      expect(cpp).toContain('if(_age>0) _dc.nscale8((uint8_t)(powf(_dk,(float)_age)*255.0f));')
    }
  })

  it('emits the classic generative nodes with the shared hash', () => {
    const gen = (type: string, props: Record<string, unknown> = {}, trigger = false) => generateCpp(
      [node('n', type, 'pattern', props), ...(trigger ? [node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7) })] : []), outputNode],
      [edge('e', 'n', 'out', 'frame', 'frame'), ...(trigger ? [edge('t', 'btn', 'n', FIRST_BUTTON_HANDLE, 'trigger')] : [])])
    const hash = 'x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU;'
    const single = gen('Candle')
    expect(single).toContain(hash)
    expect(single).toContain('fill_solid(')
    expect(single).toContain('_cd(0U)')
    expect(gen('Candle', { mode: 'perPixel' })).toContain('_cd((uint32_t)(_y*WIDTH+_x+1)*977U)')
    const bolt = gen('Lightning', { color: '#102030' })
    expect(bolt).toContain('60.0f/fmaxf(0.1f,')
    expect(bolt).toContain('CRGB(16, 32, 48)')
    expect(bolt).not.toContain('_lt_npv')
    expect(gen('Lightning', {}, true)).toContain('(_tr&&!_lt_npv)')
    // Heartbeat is Breathe's lub-dub curve, on Breathe's integrated phase.
    const beat = gen('Breathe', { curve: 'heartbeat', bpm: 72 })
    expect(beat).toContain('72.0f/60.0f')
    expect(beat).toContain('fl::min(1.0f,expf(-(((_p)-0.05f)/0.04f)*(((_p)-0.05f)/0.04f))+0.7f*expf(-(((_p)-0.3f)/0.05f)*(((_p)-0.3f)/0.05f)))')
    expect(beat).toContain('_phase_n')
    const timed = gen('Sunrise')
    // stepSunrise: running seconds that add only forward steps of t.
    expect(timed).toContain('_srE_n=_srL_n<0.0f?t:_srE_n+fmaxf(0.0f,t-_srL_n); _srL_n=t;')
    expect(timed).toContain('float _p=(_srE_n-0)/fmaxf(0.001f,30);')
    // Unwired, there is nothing to restart the ramp, so no restart is emitted.
    expect(timed).not.toContain('_srP_n')
    const restarting = gen('Sunrise', {}, true)
    expect(restarting).toContain('if(_tr&&!_srP_n) _srE_n=0.0f; _srP_n=_tr;')
    expect(restarting).toContain('float _p=(_srE_n-0)/fmaxf(0.001f,30);')
    expect(gen('Sunrise', { mode: 'manual' }, true)).not.toContain('_srE_n')
    expect(timed).toContain('powf(_p,1.6f)')
    expect(gen('Sunrise', { mode: 'manual', progress: 0.5 })).not.toContain('(t-')
    const tv = gen('TVSimulator')
    // Cuts count on an integrated phase, so a live Cut Rate never jumps.
    expect(tv).toContain('uint32_t _sl=(uint32_t)floorf(_phase_n);')
    expect(tv).toContain('sinf(t*0.8f+(float)_sl)')
    expect(gen('Breathe', { curve: 'heartbeat' })).not.toContain(hash)
  })

  it('emits Digital Rain lanes and cell mapping per direction', () => {
    const rain = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'DigitalRain', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    const down = rain()
    // Spawns and steps are per 60th of a second, not per frame.
    expect(down).toContain('random16()<(uint32_t)((fminf(1.0f,_dn*0.08f*_pf_n))*65536.0f)')
    expect(down).toContain('_dr_nh[_l]+=_dr_ns[_l]*_sp*0.5f*_pf_n;')
    expect(down).toContain('static float _dr_nh[WIDTH]')
    expect(down).toContain('[_ps*WIDTH+_l]=CRGB(')
    expect(rain({ direction: 'up' })).toContain('[(HEIGHT-1-_ps)*WIDTH+_l]=CRGB(')
    const right = rain({ direction: 'right' })
    expect(right).toContain('static float _dr_nh[HEIGHT]')
    expect(right).toContain('[_l*WIDTH+_ps]=CRGB(')
    expect(rain({ direction: 'left' })).toContain('[_l*WIDTH+(WIDTH-1-_ps)]=CRGB(')
    expect(down).toContain('random16()')
    expect(down).toContain('x*=0x7feb352dU')
  })

  it('emits each Automaton type', () => {
    const am = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'Automaton', 'field', props), node('f', 'FieldToFrame', 'pattern', {}), outputNode], [edge('e', 'n', 'f', 'field', 'field'), edge('e2', 'f', 'out', 'frame', 'frame')])
    const elem = am()
    expect(elem).toContain('static uint8_t _am_nc[NUM_LEDS]')
    expect(elem).toContain('_am_now+=_sp*(float)(_now-_am_nt)*0.001f; _am_nt=_now;')
    expect(elem).toContain('if(_am_now>=0.999999f){ _am_now=fminf(1.0f,_am_now-1.0f); _am_nk++;')
    expect(elem).toContain('_am_nc[WIDTH/2]=1;')
    // The new row goes through the `n` scratch, not a WIDTH array on the stack.
    expect(elem).toContain('_am_nn[_x]=(_rule>>(')
    expect(elem).toContain('memcpy(_am_nc,_am_nn,WIDTH); }')
    expect(elem).not.toContain('_row[WIDTH]')
    expect(elem).not.toContain('_dy')
    expect(am({ seed: 5 })).toContain('_am_nc[_x]=_Rn_n::r8()<128?1:0;')
    const cyc = am({ automatonType: 'cyclic', states: 6, threshold: 2 })
    expect(cyc).toContain('_w=(_s+1)%6')
    expect(cyc).toContain('_nb>=2?_w:_s')
    expect(cyc).toContain('random8(6)')
    const brain = am({ automatonType: 'brianBrain' })
    expect(brain).toContain('_s==2?1:(_s==1?0:(_nb==2?2:0))')
    expect(brain).toContain('/2.0f;')
    const sand = am({ automatonType: 'sand' })
    expect(sand).toContain('((_x+_y+_am_nk)&1)==0?-1:1')
    expect(sand).toContain('_top*2>=WIDTH')
  })

  it('emits each Fractal type', () => {
    const fr = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'FractalField', 'field', props), node('f', 'FieldToFrame', 'pattern', {}), outputNode], [edge('e', 'n', 'f', 'field', 'field'), edge('e2', 'f', 'out', 'frame', 'frame')])
    const julia = fr()
    expect(julia).toContain('int _it=constrain((int)floorf(32),8,64);')
    expect(julia).toContain('float _jr=-0.8,_ji=0.156;')
    expect(julia).toContain('_zr=_zr0,_zi=_zi0,_kr=_jr,_ki=_ji;')
    expect(julia).toContain('logf(logf(sqrtf(_m2))*1.442695f)*1.442695f')
    expect(julia).not.toContain('fabsf(_zr)')
    expect(fr({ smooth: false })).not.toContain('log2f')
    const mandel = fr({ fractalType: 'mandelbrot' })
    expect(mandel).toContain('_zr=0.0f,_zi=0.0f,_kr=_zr0,_ki=_zi0;')
    expect(mandel).toContain('float _cx=-0.5f+0')
    expect(mandel).not.toContain('_jr')
    expect(fr({ fractalType: 'burningShip' })).toContain('_zr=fabsf(_zr); _zi=fabsf(_zi);')
    const newton = fr({ fractalType: 'newton' })
    expect(newton).toContain('_dn<1e-12f')
    expect(newton).toContain('_val=(_rt+1.0f-(float)_n/_it)/3.0f;')
    expect(newton).not.toContain('_kr')
  })

  it('emits each Gauge style', () => {
    const gg = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'Gauge', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    const bar = gg()
    expect(bar).toContain('float _cv=constrain((_v-_st)/_sp,0.0f,1.0f);')
    expect(bar).toContain('int _kk=_x; _cell(_y*WIDTH+_x,(float)_kk/WIDTH,1.0f/WIDTH,(_kk+0.5f)/WIDTH,_kk,WIDTH);')
    expect(bar).toContain('float _pk=-1.0f;')
    expect(bar).not.toContain('static float _gg_npk')
    expect(gg({ direction: 'up' })).toContain('int _kk=(HEIGHT-1-_y);')
    expect(gg({ direction: 'left' })).toContain('int _kk=(WIDTH-1-_x);')
    expect(gg({ thickness: 0.5 })).toContain('float _lim=fmaxf(0.5f,0.5f*HEIGHT*0.5f);')
    expect(gg({ segments: 4 })).toContain('floorf(_v*4+0.5f)')
    expect(gg({ gaugeStyle: 'dot' })).toContain('fabsf(_v*(_n-1)-_k)')
    const held = gg({ peakHold: 2 })
    expect(held).toContain('static float _gg_npk=0.0f')
    expect(held).toContain('_gn-_gg_nts>2000u')
    const ring = gg({ gaugeStyle: 'ring', ringLeds: 24 })
    expect(ring).toContain('static uint16_t _gg_nix[24];')
    expect(ring).toContain('_sw=360.0f;')
    expect(ring).toContain('_cell(_gg_nix[_k],_off/_sw,_stp/_sw,')
    expect(gg({ gaugeStyle: 'arc', arcStart: 90, arcSweep: 180 })).toContain('_k*_stp-90.0f')
    expect(gg({ gaugeStyle: 'arc', arcSweep: 180 })).toContain('_sw=180.0f;')
  })

  it('emits the Fluid solver once, with velocity outputs and optional force fields', () => {
    const fl = (props: Record<string, unknown> = {}, force = false) => generateCpp(
      [node('n', 'FluidSim', 'field', props), node('f', 'FieldToFrame', 'pattern', {}), ...(force ? [node('fx', 'FieldNoise', 'field', {})] : []), outputNode],
      [edge('e', 'n', 'f', 'field', 'field'), edge('e2', 'f', 'out', 'frame', 'frame'), ...(force ? [edge('e3', 'fx', 'n', 'field', 'forceX')] : [])],
    )
    const plain = fl()
    expect(plain).toContain('static void _fluidVelocity(')
    expect(plain.match(/static void _fluidVelocity\(/g)?.length).toBe(1)
    expect(plain).toContain('static float _fl_nu[NUM_LEDS]')
    expect(plain).toContain('int _it=constrain((int)floorf(8),4,20);')
    expect(plain).not.toContain('_fl_npr')
    expect(plain).not.toContain('velocityX')
    const wiredVelocity = generateCpp(
      [node('n', 'FluidSim', 'field', {}), node('f', 'FieldToFrame', 'pattern', {}), node('m', 'FieldMath', 'field', {}), outputNode],
      [edge('e', 'n', 'm', 'velocityX', 'a'), edge('e1', 'm', 'f', 'field', 'field'), edge('e2', 'f', 'out', 'frame', 'frame')],
    )
    expect(wiredVelocity).toContain('field_n_velocityX[_i]=constrain(0.5f+_fl_nu[_i]*0.25f')
    expect(wiredVelocity).not.toContain('velocityY[_i]')
    expect(plain).toContain('_fluidVelocity(_fl_nu,_fl_nv,_fl_nu0,_fl_nv0,WIDTH,HEIGHT,_it);')
    expect(plain).toContain('_fluidDye(_fl_nd,_fl_nd0,_fl_nu,_fl_nv,WIDTH,HEIGHT,0.02);')
    // Viscosity and diffusion default to zero, so neither is emitted.
    expect(plain).not.toContain('_fluidViscosity')
    expect(plain).not.toContain('_fluidDiffuse')
    const viscous = fl({ viscosity: 0.2, diffusion: 0.1 })
    expect(viscous).toContain('_fluidViscosity(_fl_nu,_fl_nv,_fl_nu0,_fl_nv0,WIDTH,HEIGHT,_it,0.2);')
    expect(viscous).toContain('_fluidDiffuse(_fl_nd,_fl_nd0,WIDTH,HEIGHT,_it,0.1);')
    const triggered = generateCpp(
      [node('n', 'FluidSim', 'field', {}), node('f', 'FieldToFrame', 'pattern', {}), node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7) }), outputNode],
      [edge('e', 'n', 'f', 'field', 'field'), edge('e2', 'f', 'out', 'frame', 'frame'), edge('t', 'btn', 'n', FIRST_BUTTON_HANDLE, 'trigger')],
    )
    expect(triggered).toContain('if(_tr&&!_fl_npr)')
    expect(plain).not.toContain('*2.0f*0.3f')
    expect(fl({}, true)).toContain('_fl_nu[_i]+=(field_fx[_i]-0.5f)*2.0f*0.3f;')
    expect(generateCpp([outputNode], [])).not.toContain('_fluidVelocity')
  })

  it('emits Rainbow as fill_rainbow along the string, or one hue step per column or row', () => {
    const rb = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'Rainbow', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    const string = rb()
    // A whole byte, wrapped before the cast: a float past 255 is undefined to convert.
    expect(string).toContain('uint8_t _h0=(uint8_t)fmodf(_phase_n,256.0f), _dh=(uint8_t)6.0f;')
    expect(string).toContain('fill_rainbow(buf_n, NUM_LEDS, _h0, _dh); }')
    const horizontal = rb({ axis: 'horizontal' })
    expect(horizontal).toContain('buf_n[_y*WIDTH+_x]=CHSV((uint8_t)(_h0+_x*_dh),240,255); }')
    expect(horizontal).not.toContain('fill_rainbow(')
    expect(rb({ axis: 'vertical' })).toContain('CHSV((uint8_t)(_h0+_y*_dh),240,255)')
  })

  it('emits Pride 2015 colorwaves only when a palette is wired or picked', () => {
    const plain = generateCpp([node('n', 'Pride2015', 'pattern', {}), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(plain).toContain('CHSV(_hue,230,_bri)')
    expect(plain).not.toContain('ColorFromPalette')
    const wave = generateCpp(
      [node('n', 'Pride2015', 'pattern', {}), node('sel', 'PaletteSelector', 'color', { palette: 'ocean' }), outputNode],
      [edge('e', 'n', 'out', 'frame', 'frame'), edge('p', 'sel', 'n', 'palette', 'paletteIn')],
    )
    expect(wave).toContain('CRGB _pc=ColorFromPalette(')
    expect(wave).toContain('_pc.nscale8(_bri)')
    expect(wave).not.toContain('CHSV(_hue,230,_bri)')
    const picked = generateCpp([node('n', 'Pride2015', 'pattern', { palette: 'lava' }), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(picked).toContain('CRGB _pc=ColorFromPalette(paldef_lava,_hue, 255, LINEARBLEND);')
    expect(picked).not.toContain('CHSV(')
  })

  it('burns Fire and Digital Rain along a string and up or down a matrix by default', () => {
    const strip = node('out', 'MatrixOutput', 'output', { form: 'strip', ledCount: 60, dataPin: 5, chipset: 'WS2812B', colorOrder: 'GRB' })
    const on = (type: string, out: StudioNode, props: Record<string, unknown> = {}) =>
      generateCpp([node('n', type, 'pattern', props), out], [edge('e', 'n', 'out', 'frame', 'frame')])
    // On the one string the sketch renders, auto resolves at generation time.
    const fireStrip = on('Fire', strip)
    expect(fireStrip).toContain('static uint8_t _fireHeat_n[WIDTH][HEIGHT];')
    expect(fireStrip).toContain('buf_n[(_s)*WIDTH+(_p)] = _c;')
    expect(fireStrip).not.toContain('HEIGHT<=2')
    expect(on('Fire', outputNode)).toContain('static uint8_t _fireHeat_n[HEIGHT][WIDTH];')
    expect(on('Fire', strip, { direction: 'up' })).toContain('static uint8_t _fireHeat_n[HEIGHT][WIDTH];')
    const rainStrip = on('DigitalRain', strip)
    expect(rainStrip).toContain('static float _dr_nh[HEIGHT]')
    expect(rainStrip).toContain('[_l*WIDTH+_ps]=CRGB(')
    expect(on('DigitalRain', outputNode)).toContain('static float _dr_nh[WIDTH]')
  })

  it('emits the Fire smoke layer only in the smoke style', () => {
    const fire = (props: Record<string, unknown> = {}) => generateCpp([node('n', 'Fire', 'pattern', props), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    const classic = fire()
    expect(classic).not.toContain('inoise8')
    expect(classic).toContain('uint8_t _h=_fireHeat_n[_p][_s]; CRGB _c=ColorFromPalette(')
    const smoke = fire({ fireStyle: 'smoke' })
    expect(smoke).toContain('_h=(uint8_t)(_h*(1.0f-0.65f*(inoise8((uint16_t)(_s*90),(uint16_t)((')
    expect(smoke).toContain('-1-_p)*77+t*205.0f))/255.0f)));')
    expect(smoke).toContain('float t = (float)((millis())')
  })

  it('emits Particles luminova with a pool for its trails', () => {
    const lum = generateCpp([node('n', 'Particles', 'pattern', { particleType: 'luminova', count: 5 }), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(lum).toContain('const int _PN=240;')
    expect(lum).toContain('static bool _pa_nem[8];')
    expect(lum).toContain('for(int i=0;i<5;i++) if(!_pa_nem[i])')
    expect(lum).toContain('for(int j=5;j<_PN;j++) if(_pa_nl[j]<=0.04f)')
    // The trail fades by the frames passed, then each emitter steps once per
    // frame owed, laying a dot already faded for the frames since.
    expect(lum).toContain('float _paKeep=powf(0.92*0.96f,_pf_n);')
    expect(lum).toContain('for(int j=5;j<_PN;j++) if(_pa_nl[j]>0.04f) _pa_nl[j]*=_paKeep;')
    expect(lum).toContain('for(int _st=0;_st<_ps_n_dots;_st++){ float _age=(float)(_ps_n_dots-1-_st), _at=t-_age/60.0f;')
    expect(lum).toContain('_pa_nl[j]=powf(_paLife,_age+1.0f);')
    expect(lum).toContain('if(i<5) _pa_nl[i]=1; }')
    expect(lum).toContain('float _paR=0.5f;')
    const other = generateCpp([node('n', 'Particles', 'pattern', { particleType: 'fountain' }), outputNode], [edge('e', 'n', 'out', 'frame', 'frame')])
    expect(other).toContain('const int _PN=120;')
    expect(other).not.toContain('_pa_nem')
  })

  it('emits Polar Gradient with rounded repeat and a floor-wrapped palette index', () => {
    const pg = node('pg', 'PolarGradient', 'pattern', { palette: 'ocean', angleOffset: 90, repeat: 3 })
    const cpp = generateCpp([pg, outputNode], [edge('e', 'pg', 'out', 'frame', 'frame')])
    expect(cpp).toContain('constrain(roundf(3),1.0f,16.0f)')
    expect(cpp).toContain('float _ao=90')
    // The integer kernel: turn and radius in 1/65536ths, wrapped by the byte index.
    expect(cpp).toContain('_pgT=(int32_t)(_ao/360.0f*65536.0f);')
    expect(cpp).toContain('_pgDr=(int32_t)(fmodf(_phase_pg_drift,256.0f)*65536.0f)')
    expect(cpp).toContain('_atan2_16(_pgdy,_pgdx)')
    expect(cpp).toContain('static uint16_t _atan2_16(int32_t y, int32_t x)')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean,_pgIdx,255,LINEARBLEND)')
  })

  it('emits Harmony Palette as runtime hue bands with baked band tables', () => {
    const hp = node('hp', 'HarmonyPalette', 'color', { hue: 40, harmony: 'analogous' })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([hp, sx, outputNode], [
      edge('e1', 'hp', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGBPalette16 pal_hp;')
    expect(cpp).toContain('static const float _off[3] = {-30.0f, 0.0f, 30.0f};')
    // Where each stop sits depends only on the harmony, so it is baked.
    const places = Array.from({ length: 16 }, (_, i) => harmonyStopPlace(3, i))
    expect(cpp).toContain(`static const uint8_t _hb[16] = {${places.map((place) => place.band).join(', ')}};`)
    // The bands are the preview's own wheel, not CHSV's.
    expect(cpp).toContain('_band[_j] = _hsv(_hue + _off[_j] * _spread, _sat, _val);')
    expect(cpp).not.toContain('hsv2rgb_spectrum')
    expect(cpp).toContain('ColorFromPalette(pal_hp,')
    // No Shade: no dip emitted.
    expect(cpp).not.toContain('_shade')
    const shaded = generateCpp([node('hp', 'HarmonyPalette', 'color', { shade: 0.6 }), sx, outputNode], [
      edge('e1', 'hp', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(shaded).toContain('float _shade = 0.6;')
    expect(shaded).toContain('_d = 1.0f - _shade * (1.0f - fabsf(2.0f * _m - 1.0f));')
  })

  it('clamps a wired blend amount the way the evaluator does', () => {
    // The evaluator clamps to 0-1 and the knob is a 0-1 slider, so only a wire
    // can be out of range - and an unclamped 1.5 wraps through the uint8_t
    // cast to a blend the preview never shows.
    const pb = node('pb', 'PaletteBlend', 'color', { paletteA: 'heat', paletteB: 'ocean', amount: 0.5 })
    const lvl = node('lvl', 'PotInput', 'input', {})
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, lvl, sx, outputNode], [
      edge('e0', 'lvl', 'pb', 'value', 'amount'),
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toMatch(/uint8_t _amt = \(uint8_t\)\(fminf\(fmaxf\(\(isfinite\(n_lvl_value\) \? n_lvl_value : 0\.0f\), 0\.0f\), 1\.0f\) \* 255\.0f\)/)
  })

  it('ships only the palettes a Palette Bank holds', () => {
    // The whole point of the node: a build carries the author's palettes and no
    // others. Each declaration is 48 bytes of RAM, so an ungated bank would
    // spend the catalogue on a graph that names three.
    const pb = node('pb', 'PaletteBank', 'color', { palettes: ['ocean', 'lava', 'forest'] })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, sx, outputNode], [
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('CRGBPalette16 paldef_ocean(')
    expect(cpp).toContain('CRGBPalette16 paldef_lava(')
    expect(cpp).toContain('CRGBPalette16 paldef_forest(')
    // Every other palette in the catalogue stays out of the build.
    expect(cpp).not.toContain('CRGBPalette16 paldef_heat(')
    expect(cpp).not.toContain('CRGBPalette16 paldef_party(')
    // Selected at runtime, and consumed downstream as an ordinary builder.
    expect(cpp).toContain('_pbPal_pb[] = {&paldef_ocean, &paldef_lava, &paldef_forest}')
    expect(cpp).toContain('CRGBPalette16 pal_pb = _pbCur_pb;')
    expect(cpp).toContain('ColorFromPalette(pal_pb,')
    // Index unwired and at 0 changes nothing, so nothing is emitted for it.
    expect(cpp).not.toContain('_pbSel_pb')
  })

  it('selects a Palette Bank position from a wired Index on each change', () => {
    const pb = node('pb', 'PaletteBank', 'color', { palettes: ['ocean', 'lava', 'forest'] })
    const knob = node('k', 'PotInput', 'input', {})
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, knob, sx, outputNode], [
      edge('e0', 'k', 'pb', 'value', 'select'),
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toMatch(/float _sv = [^;]*n_k_value[^;]*; _s = isfinite\(_sv\) \? \(long\)floorf\(_sv \+ 0\.5f\) : 0L;/)
    expect(cpp).toContain('if (!_pbSelI_pb || _s != _pbSel_pb) { _pbSel_pb = _s; _pbSelI_pb = true; long _m = _s % 3; _pbIdx_pb = (uint8_t)(_m < 0 ? _m + 3 : _m); } }')
    // The selection lands before Next and Previous step on from it.
    expect(cpp.indexOf('_pbSel_pb = _s')).toBeLessThan(cpp.indexOf('const bool _in[2]'))
  })

  it('eases a Palette Bank change with FastLED\'s palette blend on a 10 ms clock', () => {
    const bank = (blend: number) => {
      const pb = node('pb', 'PaletteBank', 'color', { palettes: ['ocean', 'lava'], blend })
      const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
      return generateCpp([pb, sx, outputNode], [
        edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
        edge('e2', 'sx', 'out', 'frame', 'frame'),
      ])
    }
    const eased = bank(12)
    expect(eased).toContain('static CRGBPalette16 _pbCur_pb;')
    expect(eased).toContain('if (!_pbInit_pb) { _pbCur_pb = _target; _pbT_pb = _now; _pbInit_pb = true; }')
    expect(eased).toContain('uint32_t _ticks = (_now - _pbT_pb) / 10u;')
    expect(eased).toContain('if (_ticks > 32u) { _ticks = 32u; _pbT_pb = _now; } else _pbT_pb += _ticks * 10u;')
    expect(eased).toContain('while (_ticks--) nblendPaletteTowardPalette(_pbCur_pb, _target, 12); }')
    expect(eased).toContain('CRGBPalette16 pal_pb = _pbCur_pb;')
    // 0 keeps the old hard cut, with no working palette at all.
    const cut = bank(0)
    expect(cut).toContain('CRGBPalette16 pal_pb = *_pbPal_pb[_pbIdx_pb];')
    expect(cut).not.toContain('_pbCur_pb')
  })

  it('wraps a Palette Bank press at both ends and cancels opposing presses', () => {
    const pb = node('pb', 'PaletteBank', 'color', { palettes: ['ocean', 'lava'] })
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(4) })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, btn, sx, outputNode], [
      edge('e0', 'btn', 'pb', FIRST_BUTTON_HANDLE, 'next'),
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])

    // The modulo is what wraps; the sign fix is what makes Previous wrap too.
    expect(cpp).toContain('int _n = ((int)_pbIdx_pb + _delta) % 2;')
    expect(cpp).toContain('_pbIdx_pb = (uint8_t)(_n < 0 ? _n + 2 : _n);')
    // One delta from two buttons, so pressing both nets to nothing.
    expect(cpp).toContain('if (_fired) _delta += (_i == 0) ? 1 : -1;')
  })

  it('debounces a Palette Bank button but not a computed pulse', () => {
    // Interval's pulse lasts one loop pass; under the button's 30 ms debounce
    // it never counted, and the bank never moved.
    const pb = node('pb', 'PaletteBank', 'color', { palettes: ['ocean', 'lava'] })
    const tick = node('tick', 'Interval', 'signal', { interval: 5 })
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(4) })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, tick, btn, sx, outputNode], [
      edge('e0', 'tick', 'pb', 'pulse', 'next'),
      edge('e1', 'btn', 'pb', FIRST_BUTTON_HANDLE, 'previous'),
      edge('e2', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e3', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('const uint32_t _debounce[2] = {0u, 30u};')
    expect(cpp).toContain('_now - _changed[_i] >= _debounce[_i]')
  })

  it('takes a computed pulse into an LED output action without the contact debounce', () => {
    const tick = node('tick', 'Interval', 'signal', { interval: 5 })
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(4) })
    const solid = node('solid', 'SolidColor', 'pattern', {})
    const cpp = generateCpp([tick, btn, solid, outputNode], [
      edge('e0', 'tick', 'out', 'pulse', 'ledToggle'),
      edge('e1', 'btn', 'out', FIRST_BUTTON_HANDLE, 'brightnessUp'),
      edge('e2', 'solid', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toMatch(/\.update\(n_tick_pulse, _pcNow_\w+, false, 0u,/)
    expect(cpp).toMatch(/\.update\(n_btn_button_1, _pcNow_\w+, true, 30u,/)
  })

  it('still produces a palette when the bank is empty', () => {
    // Everything downstream reads a palette, so an empty bank renders the
    // library default rather than refusing to build. Graph Health says so.
    const pb = node('pb', 'PaletteBank', 'color', { palettes: [] })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([pb, sx, outputNode], [
      edge('e1', 'pb', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('CRGBPalette16 pal_pb = paldef_rainbow;')
    expect(cpp).not.toContain('_pbIdx_pb')
  })

  it('builds a CRGBPalette16 from a CustomPalette and uses it downstream', () => {
    const c1 = node('c1', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 0, s: 1, v: 1 })
    const c2 = node('c2', 'HSVToRGB', 'color', { hueUnits: 'bytes', h: 120, s: 1, v: 1 })
    const cp = node('cp', 'CustomPalette', 'color', {})
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'rainbow' })
    const cpp = generateCpp([c1, c2, cp, sx, outputNode], [
      edge('e1', 'c1', 'cp', 'color', 'color0'),
      edge('e2', 'c2', 'cp', 'color', 'color1'),
      edge('e3', 'cp', 'sx', 'palette', 'paletteIn'),
      edge('e4', 'sx', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toMatch(/CRGBPalette16 pal_cp\((?:[^;]*, ){15}[^;]*\);/)
    expect(cpp).toContain('blend(n_c1_color, n_c2_color')
    expect(cpp).toContain('ColorFromPalette(pal_cp,')
  })

  it('bakes positioned CustomPalette stops into the generated palette', () => {
    const cp = node('cp', 'CustomPalette', 'color', {
      colors: ['#000000', '#ffffff', '#ff0000'],
      positions: [0, 0.25, 1],
    })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'rainbow' })
    const cpp = generateCpp([cp, sx, outputNode], [
      edge('e1', 'cp', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('CRGBPalette16 pal_cp(CRGB(0,0,0)')
    expect(cpp).toContain('CRGB(68,68,68)')
    expect(cpp).toContain('CRGB(255,0,0))')
  })

  it('bakes an uploaded Image dominant colours into a reusable palette', () => {
    const image = {
      w: 4,
      h: 1,
      pixels: [255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 255],
    }
    const img = node('img', 'Image', 'pattern', { image })
    const extract = node('extract', 'PaletteFromImage', 'color', { count: 2 })
    const noise = node('noise', 'Noise', 'pattern', { noiseType: 'fbm' })
    const cpp = generateCpp([img, extract, noise, outputNode], [
      edge('e1', 'img', 'extract', 'image', 'image'),
      edge('e2', 'extract', 'noise', 'palette', 'paletteIn'),
      edge('e3', 'noise', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('const CRGBPalette16 pal_extract(CRGB(0,0,255)')
    expect(cpp).toContain('CRGB(255,0,0));')
    expect(cpp).toContain('ColorFromPalette(pal_extract,')
  })

  it('bakes a poline palette into a CRGBPalette16 used downstream', () => {
    const pl = node('pl', 'Poline', 'color', { anchorA: '#ff0000', anchorB: '#0000ff', anchorC: '#00ff00', points: 4, position: 'sinusoidal' })
    const sx = node('sx', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'rainbow' })
    const cpp = generateCpp([pl, sx, outputNode], [
      edge('e1', 'pl', 'sx', 'palette', 'paletteIn'),
      edge('e2', 'sx', 'out', 'frame', 'frame'),
    ])
    // 16 baked CRGB stops across the configured anchors.
    expect(cpp).toContain('CRGBPalette16 pal_pl(CRGB(255,0,0)')
    expect(cpp).toMatch(/CRGBPalette16 pal_pl\((CRGB\(\d+,\d+,\d+\), ){15}CRGB\(\d+,\d+,\d+\)\);/)
    expect(cpp).toContain('ColorFromPalette(pal_pl,')
  })

  it('emits a Game of Life simulation with millis-based stepping', () => {
    const gol = node('g', 'GameOfLife', 'pattern', { speed: 8, trail: 0.37, palette: 'mojito' })
    const cpp = generateCpp([gol, outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])
    expect(cpp).toContain('static uint8_t _gc_g[NUM_LEDS], _gn_g[NUM_LEDS]')
    expect(cpp).toContain('millis() - _gt_g')
    expect(cpp).toContain('ColorFromPalette(paldef_mojito,(uint8_t)(_gb_g[_i]*255), 255, LINEARBLEND_NOWRAP)')
    // Dead cells dim on the shared trail, timed by millis() like the steps.
    expect(cpp).toContain('static float _tkeep_gT = -1.0f;')
    expect(cpp).toContain('float _tkeep_gNow = (float)((millis()) & 0x7FFFFFu) / 1000.0f;')
    expect(cpp).toContain('_gb_g[_i]=_gc_g[_i]?1.0f:_gb_g[_i]*_tkeep_g;')
  })

  it('reseeds Game of Life after four empty, frozen or period-2 steps, as the preview does', () => {
    const gol = node('g', 'GameOfLife', 'pattern', { speed: 8, trail: 0.37, palette: 'mojito' })
    const cpp = generateCpp([gol, outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])
    expect(cpp).toContain('if(_gn_g[_i]!=_gc_g[_i]) _chg=true; if(_gn_g[_i]!=_gp_g[_i]) _chg2=true;')
    expect(cpp).toContain('::memcpy(_gp_g,_gc_g,sizeof(_gc_g)); ::memcpy(_gc_g,_gn_g,sizeof(_gc_g));')
    expect(cpp).toContain('_gst_g=(_pop==0||!_chg||!_chg2)?_gst_g+1:0;')
    expect(cpp).toContain('if (_gst_g>3) {')
  })

  it('emits a Gray-Scott reaction-diffusion simulation', () => {
    const rd = node('rd', 'ReactionDiffusion', 'pattern', { feed: 0.055, kill: 0.062, steps: 8, palette: 'ocean' })
    const cpp = generateCpp([rd, outputNode], [edge('e', 'rd', 'out', 'frame', 'frame')])
    expect(cpp).toContain('static float _u_rd[NUM_LEDS]')
    expect(cpp).toContain('::memcpy(_u_rd,_un_rd,sizeof(_u_rd))')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
  })

  it('emits a Blobs metaball field', () => {
    const b = node('b', 'Blobs', 'pattern', { speed: 0.6, size: 0.22, count: 3, palette: 'lava' })
    const cpp = generateCpp([b, outputNode], [edge('e', 'b', 'out', 'frame', 'frame')])
    // Sized by the shorter side, or by the length of a string (blobSpan).
    expect(cpp).toContain('_r=(0.22 * 0.500f)*(fl::min(WIDTH,HEIGHT)>2?fl::min(WIDTH,HEIGHT):fl::max(WIDTH,HEIGHT))')
    expect(cpp).toContain('int _count=fl::max(1,fl::min(6,(int)floorf(3)))')
    expect(cpp).toContain('float _bx[6], _by[6]')
    expect(cpp).toContain('_f/(_f+1.0f)')
    expect(cpp).toContain('ColorFromPalette(paldef_lava')
  })

  it('emits a stateful FlowField with particle buffers, steering by the preview\'s noise', () => {
    const ff = node('ff', 'FlowField', 'pattern', { speed: 1, scale: 0.32, count: 50, trail: 0.53, palette: 'ocean' })
    const cpp = generateCpp([ff, outputNode], [edge('e', 'ff', 'out', 'frame', 'frame')])
    // Unwired, the count is fixed, so the pool is that size and no bigger.
    expect(cpp).toContain('const int _count=50; static float _fpx_ff[50], _fpy_ff[50], _ftr_ff[NUM_LEDS]')
    // The same _snoise2 field, translating in x, and the same ±4π angle as the preview.
    expect(cpp).toContain('float _spd=(1 * 1.500f),_sc=(0.32 * 0.250f),_z=t*0.1f;')
    expect(cpp).toContain('float _nx=_fpx_ff[_i]*_sc+_z,_ny=_fpy_ff[_i]*_sc;')
    expect(cpp).toContain('float _a=_snoise2(_nx,_ny)*12.566371f;')
    expect(cpp).not.toContain('inoise8(')
    expect(cpp).toContain('_ftr_ff[_i]*=_tkeep_ff;')
    expect(cpp).toContain('_fpx_ff[_i]+_dx*_spd*0.6f*_pf_ff')
    expect(cpp).toContain('_ftr_ff[_id]=fl::min(1.0f,_ftr_ff[_id]+0.5f*_pf_ff);')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')

    const curl = generateCpp([node('ff', 'FlowField', 'pattern', { flowMode: 'curl' }), outputNode], [edge('e', 'ff', 'out', 'frame', 'frame')])
    expect(curl).toContain('float _gx=(_snoise2(_nx+0.05f,_ny)-_snoise2(_nx-0.05f,_ny))*5.0f,_gy=(_snoise2(_nx,_ny+0.05f)-_snoise2(_nx,_ny-0.05f))*5.0f;')
    expect(curl).toContain('float _dx=_gy*1.5f,_dy=-_gx*1.5f;')
    expect(curl).not.toContain('inoise16(')

    // A wired count can reach the maximum, so the pool is the maximum.
    const lfo = node('lfo', 'LFO', 'input', {})
    const wired = generateCpp([lfo, ff, outputNode], [edge('e', 'ff', 'out', 'frame', 'frame'), edge('c', 'lfo', 'ff', 'value', 'count')])
    expect(wired).toContain('const int _count=fl::max(8,fl::min(400,(int)floorf((isfinite(n_lfo_value) ? n_lfo_value : 0.0f)))); static float _fpx_ff[400]')
  })

  it('emits a stateful Starfield with star buffers and projection', () => {
    const sf = node('sf', 'Starfield', 'pattern', { speed: 2, count: 80, r: 255, g: 255, b: 255 })
    const cpp = generateCpp([sf, outputNode], [edge('e', 'sf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('const int _count=80; static float _sfx_sf[80], _sfy_sf[80], _sfz_sf[80]')
    // Depth falls per 60th of a second, so the warp holds at any frame rate.
    expect(cpp).toContain('_sfz_sf[_i]-=_spd*0.015f*_pf_sf;')
    const lfo = node('lfo', 'LFO', 'input', {})
    const wired = generateCpp([lfo, sf, outputNode], [edge('e', 'sf', 'out', 'frame', 'frame'), edge('c', 'lfo', 'sf', 'value', 'count')])
    expect(wired).toContain('static float _sfx_sf[300], _sfy_sf[300], _sfz_sf[300]')
    expect(cpp).toContain('fill_solid(buf_sf, NUM_LEDS, CRGB::Black)')
    expect(cpp).toContain('.nscale8(')
  })

  // Each `paldef_*` is a non-const 48-byte global, so declaring all 29
  // unconditionally cost 1,392 bytes of RAM — over half an Uno's SRAM — on
  // sketches that reference none of them.
  describe('palette declarations', () => {
    it('declares no palettes when the graph names none', () => {
      const sc = node('sc', 'SolidColor', 'pattern', { r: 200, g: 40, b: 90 })
      const cpp = generateCpp([sc, outputNode], [edge('e', 'sc', 'out', 'frame', 'frame')])
      expect(cpp).not.toContain('CRGBPalette16 paldef_')
    })

    it('declares only the palettes the graph actually names', () => {
      const pf = node('pf', 'Noise', 'pattern', { noiseType: 'plasma', palette: 'ocean' })
      const cpp = generateCpp([pf, outputNode], [edge('e', 'pf', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGBPalette16 paldef_ocean(')
      expect(cpp).not.toContain('CRGBPalette16 paldef_rainbow(')
      expect(cpp).not.toContain('CRGBPalette16 paldef_lava(')
      expect((cpp.match(/CRGBPalette16 paldef_/g) ?? []).length).toBe(1)
    })

    it('declares each named palette once across several consumers', () => {
      const a = node('a', 'Noise', 'pattern', { noiseType: 'plasma', palette: 'ocean' })
      const b = node('b', 'Noise', 'pattern', { noiseType: 'fbm', palette: 'ocean' })
      const c = node('c', 'Noise', 'pattern', { noiseType: 'worley', palette: 'lava' })
      const cpp = generateCpp(
        [a, b, c, outputNode],
        [edge('e1', 'a', 'out', 'frame', 'frame'), edge('e2', 'b', 'out', 'frame', 'frame'), edge('e3', 'c', 'out', 'frame', 'frame')],
      )
      expect((cpp.match(/CRGBPalette16 paldef_ocean\(/g) ?? []).length).toBe(1)
      expect((cpp.match(/CRGBPalette16 paldef_lava\(/g) ?? []).length).toBe(1)
      expect((cpp.match(/CRGBPalette16 paldef_/g) ?? []).length).toBe(2)
    })

    it('falls back to rainbow for an unknown palette name, and declares it', () => {
      const pf = node('pf', 'Noise', 'pattern', { noiseType: 'plasma', palette: 'not-a-palette' })
      const cpp = generateCpp([pf, outputNode], [edge('e', 'pf', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGBPalette16 paldef_rainbow(')
      expect(cpp).toContain('ColorFromPalette(paldef_rainbow')
    })
  })

  it('emits a PlasmaFractal with sin sums and simplex octaves', () => {
    const pf = node('pf', 'Noise', 'pattern', { noiseType: 'plasma', speed: 1, scale: 0.15, palette: 'rainbow' })
    const cpp = generateCpp([pf, outputNode], [edge('e', 'pf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_fn+=_amp*_snoise2(_x*_fr+_phase_pf*0.1f,_y*_fr);')
    expect(cpp.match(/^float _snoise2\(float x, float y\) \{$/gm)).toHaveLength(1)
    expect(cpp).toContain('ColorFromPalette(paldef_rainbow')
    expect(cpp).toContain('float t = (float)((millis())')
  })

  it('emits an AudioFlow with flow advection scaled by bass brightness', () => {
    const af = node('af', 'AudioFlow', 'pattern', { speed: 0.5, scale: 0.5, palette: 'party', bass: 0.5, mids: 0.5, treble: 0.3 })
    const cpp = generateCpp([af, outputNode], [edge('e', 'af', 'out', 'frame', 'frame')])
    expect(cpp).toContain('inoise8(')
    expect(cpp).toContain('ColorFromPalette(paldef_party')
    expect(cpp).toContain('.nscale8(_bright)')
    expect(cpp).toContain('sqrtf(constrain(_b,0.0f,1.0f))*0.75f')
    expect(cpp).toContain('* 0.200f')
  })

  it('emits ColorTrails as persistent two-pass subpixel advection with beat bloom', () => {
    const beat = node('ctbeat', 'Compare', 'math', { a: 1, b: 0.5 })
    const ct = node('ct', 'ColorTrails', 'pattern', {
      bass: 0.4, mids: 0.3, treble: 0.2,
      independentAxes: true,
      xSpeed: 0.1, xStrength: 1, xScale: 0.33,
      ySpeed: 0.1, yStrength: 1, yScale: 0.32,
      displacement: 1.8, endpointSpeed: 0.35, colorSpeed: 0.1,
      trailLength: 14.8051, palette: 'rainbow', seed: 42,
    })
    const cpp = generateCpp([beat, ct, outputNode], [
      edge('ct-eb', 'ctbeat', 'ct', 'result', 'beat'),
      edge('ct-eo', 'ct', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB buf_cttmp_ct[NUM_LEDS];')
    expect(cpp).toContain('ColorTrails: Moving Line injection + two-pass subpixel feedback advection')
    expect(cpp).toContain('Adapted from prototype work by Stefan Petrick, creator of AnimARTrix')
    expect(cpp).toContain('https://github.com/StefanPetrick/animartrix')
    expect(cpp).toContain('0x7feb352dU')
    expect(cpp).toContain('_xf*_xf*_xf*(_xf*(_xf*6.0f-15.0f)+10.0f)')
    expect(cpp).toContain('ColorFromPalette(paldef_rainbow')
    // 1 > 0.5 always holds, so the beat is always on.
    expect(cpp).toContain('_ctBeatPulse_ct=1.0f;')
    // Integer advection: the shift in 1/256 pixel, the fade in 1/32768ths.
    expect(cpp.match(/int32_t _s8=\(int32_t\)\(constrain\(_profile\*_ctDisp,-1\.0f,1\.0f\)\*256\.0f\)/g)).toHaveLength(2)
    expect(cpp).toContain('int32_t _sx=(int32_t)_x*256-_s8;')
    expect(cpp).toContain('int32_t _sy=_y*256-_s8;')
    // Trail length is the fade's half-life in seconds, spent by elapsed 60ths.
    expect(cpp).toContain('powf(2.0f,-(_ctDtf)/(60.0f*((float)(14.8051))))')
    expect(cpp).toContain('*32768.0f+0.5f')
  })

  it('emits the ColorTrails liquid frame with morphing 2D Perlin flow', () => {
    const ct = node('liquid', 'ColorTrails', 'pattern', {
      injectionMode: 'Rainbow Border', flowMode: 'Morphing 2D',
      flowSpeed: 0.1, flowStrength: 1, flowScale: 0.33,
      displacement: 1.8, trailLength: 14.8051, palette: 'rainbow', seed: 42,
    })
    const cpp = generateCpp([ct, outputNode], [edge('liquid-out', 'liquid', 'out', 'frame', 'frame')])
    expect(cpp).toContain('ColorTrails: Rainbow Border injection')
    expect(cpp).toContain('auto _ctNoise2=')
    expect(cpp).toContain('_ctNoise2(_y*0.23f*')
    expect(cpp).toContain('2*WIDTH+2*HEIGHT-4')
    expect(cpp).toContain('_ctBlend(_x,0,_ctColor(')
    expect(cpp).not.toContain('float _x1=_cx')
    expect(cpp.match(/int32_t _s8=\(int32_t\)\(constrain\(_profile\*_ctDisp,-1\.0f,1\.0f\)\*256\.0f\)/g)).toHaveLength(2)
  })

  it('emits a credited audio-reactive AnimARTrix renderer with structural percussion', () => {
    const ax = node('ax', 'Animartrix', 'pattern', {
      effect: 'Complex Kaleido', speed: 0.72, audioAmount: 1.25,
      bass: 0.3, mids: 0.4, treble: 0.5, kick: 0.6, snare: 0.7, hihat: 0.8,
    })
    const cpp = generateCpp([ax, outputNode], [edge('ax-out', 'ax', 'out', 'frame', 'frame')])
    expect(cpp).toContain('AnimARTrix Complex Kaleido — Stefan Petrick')
    expect(cpp).toContain('CC BY-NC-SA 4.0')
    expect(cpp).toContain('https://github.com/StefanPetrick/animartrix')
    expect(cpp).toContain('_ax_axSnare')
    expect(cpp).toContain('acosf(cosf(_th*_sym))')
    expect(cpp).toContain('CRGB* const buf_ax = leds;')
  })

  it('emits MidrangeWaves through a FastLED palette with a reactivity control', () => {
    const mw = node('mw', 'MidrangeWaves', 'pattern', { reactivity: 1.4, speed: 0.5, palette: 'ocean', mids: 0.5 })
    const cpp = generateCpp([mw, outputNode], [edge('e', 'mw', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _m =')
    expect(cpp).toContain('float _strength = fl::min(1.0f, fl::max(0.0f, _intensity));')
    expect(cpp).toContain('float _motion = _spd * (1.0f + _mAmt * 1.5f * _strength);')
    // The integer kernel: contrast and intensity are frame values, the waves sin16.
    expect(cpp).toContain('_mwC=(int32_t)((0.7f + _mAmt * 1.8f * _strength)*256.0f)')
    expect(cpp).toContain('powf(_mAmt, 0.65f) * 1.25f * _strength')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean, _mwIdx, 255, LINEARBLEND_NOWRAP)')
    expect(cpp).toContain('.nscale8(_mwV)')
    expect(cpp).not.toContain('sin(_x')
  })

  it('emits BassRings as a radial sine pattern with bass-scaled density and brightness', () => {
    const br = node('br', 'BassRings', 'pattern', { bass: 0.6, reactivity: 0.75, speed: 0.625, palette: 'lava' })
    const cpp = generateCpp([br, outputNode], [edge('e', 'br', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _strength = fl::min(1.0f, fl::max(0.0f,')
    expect(cpp).toContain('float _spd = fl::min(2.0f, fl::max(0.0f,')
    expect(cpp).toContain('float _motion = _spd * (0.75f + _b * 1.75f * _strength);')
    expect(cpp).toContain('float _rings = 4.0f + _b * 8.0f * _strength;')
    // The integer kernel: the ring count is an angle step, the crisp curve a table.
    expect(cpp).toContain('_brK=(int32_t)(_rings*256.0f)')
    expect(cpp).toContain('static const uint8_t _brCrisp_br[256] PROGMEM')
    expect(cpp).toContain('ColorFromPalette(paldef_lava, _brIdx, 255, LINEARBLEND)')
    expect(cpp).not.toMatch(/sinf|powf/)
  })

  it('emits MidrangeBloom through a palette with radial bloom modulation', () => {
    const mb = node('mb', 'MidrangeBloom', 'pattern', { mids: 0.7, reactivity: 0.8, speed: 0.3, palette: 'party' })
    const cpp = generateCpp([mb, outputNode], [edge('e', 'mb', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _motion = fl::min(2.0f, fl::max(0.0f, _spd)) * (0.8f + _mAmt * 2.2f * _strength);')
    expect(cpp).toContain('_mbA1=(int32_t)(fmodf(_phase_mb*3.2f,6.2831853f)*10430.378f)')
    expect(cpp).toContain('(5.0f+_mAmt*8.0f*_strength)*3.14159265f')
    expect(cpp).toContain('ColorFromPalette(paldef_party, _mbIdx, 255, LINEARBLEND)')
    expect(cpp).toContain('.nscale8(_mbV)')
    expect(cpp).not.toMatch(/sinf|cosf|powf/)
  })

  it('emits TreblePrism as sharp diagonal treble-reactive shards', () => {
    const tp = node('tp', 'TreblePrism', 'pattern', { treble: 0.85, reactivity: 0.9, speed: 0.35, palette: 'amethyst' })
    const cpp = generateCpp([tp, outputNode], [edge('e', 'tp', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _motion = _spd * (1.2f + _t * 3.2f * _strength);')
    // The integer kernel: shard and flash curves are tables, the waves sin16.
    expect(cpp).toContain('static const uint8_t _tpShard_tp[256] PROGMEM')
    expect(cpp).toContain('pgm_read_byte(&_tpFlash_tp[_f8])')
    expect(cpp).toContain('ColorFromPalette(paldef_amethyst, (uint8_t)(((_x + _y) * 255) / (WIDTH + HEIGHT)), 255, LINEARBLEND)')
    expect(cpp).not.toMatch(/sinf|powf/)
  })

  it('emits AudioCascade as a full-spectrum palette pattern with ribbons and shimmer', () => {
    const ac = node('ac', 'AudioCascade', 'pattern', { bass: 0.8, mids: 0.7, treble: 0.9, reactivity: 0.85, speed: 0.375, palette: 'rainbow' })
    const cpp = generateCpp([ac, outputNode], [edge('e', 'ac', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _motion = _spd * (0.8f + (_b + _m + _t) * 1.4f * _strength);')
    // The integer kernel: the shimmer curve is a table, the waves sin16.
    expect(cpp).toContain('_acR=(int32_t)(fmodf(_phase_ac_ribbon,6.2831853f)*10430.378f)')
    expect(cpp).toContain('static const uint8_t _acShim_ac[256] PROGMEM')
    expect(cpp).toContain('ColorFromPalette(paldef_rainbow, _acIdx, 255, LINEARBLEND)')
    expect(cpp).toContain('.nscale8(_acV);')
    expect(cpp).not.toMatch(/sinf|cosf|powf/)
  })

  it('emits Gabor noise with its Gaussian-cosine kernel and hash helper', () => {
    const g = node('g', 'Noise', 'pattern', { noiseType: 'gabor', speed: 0.5, scale: 0.35, frequency: 1.2, orientation: 45, palette: 'ocean' })
    const cpp = generateCpp([g, outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _worleyHash(int x, int y, uint32_t seed)')
    expect(cpp).toContain('expf(')
    expect(cpp).toContain('cosf(')
    // The summed kernels are held into the Noise field, then palette-mapped.
    expect(cpp).toContain('field_g[_y*WIDTH+_x]=constrain(_v*0.5f+0.5f,0.0f,1.0f);')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
  })

  it('emits an angled palette gradient with projection normalisation', () => {
    const g = node('g', 'PaletteGradient', 'pattern', { angle: 45, repeat: 2, speed: 0, palette: 'rainbow' })
    const cpp = generateCpp([g, outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])
    expect(cpp).toContain('45*0.01745329f')
    expect(cpp).toContain('_pmax-_pmin')
    expect(cpp).toContain('ColorFromPalette(paldef_rainbow')
    // Wrapped before the byte cast: scroll and repeat leave 0..1 in normal use.
    expect(cpp).toContain('float _pp=_tn*2+_phase_g; buf_g[_y*WIDTH+_x]=ColorFromPalette(paldef_rainbow,(uint8_t)((_pp-floorf(_pp))*255),255,LINEARBLEND);')
  })

  it('declares FormulaPattern A/B inputs before using them', () => {
    const formula = node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(r + a + b + t)', a: 0.2, b: 0.4 })
    const cpp = generateCpp([formula, outputNode], [edge('e', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float a=0.2, b=0.4;')
    expect(cpp.indexOf('float a=')).toBeLessThan(cpp.indexOf('float _v=sinf((((r+a)+b)+t));'))
  })

  // A formula string travels inside a shared graph, so codegen must apply the
  // same sandboxed-parser check the preview does. Before this, the raw string
  // was pasted straight into `float _v=<formula>;`, so an untrusted project
  // could smuggle arbitrary C++ into a sketch the user then flashed.
  it('refuses to emit FormulaPattern source that the sandbox parser rejects', () => {
    const injected = '0.0f; digitalWrite(2, HIGH); float _x = 0'
    const cf = node('cf', 'FormulaPattern', 'pattern', { formula: injected })
    const cpp = generateCpp([cf, outputNode], [edge('e', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('digitalWrite(2, HIGH)')
    expect(cpp).toContain('float _v=0.0f;')
    expect(cpp).toContain('invalid formula')
  })

  it('refuses to emit FieldFormula source that the sandbox parser rejects', () => {
    const injected = '0.0f; } void evil() { for(;;)'
    const ff = node('ff', 'FieldFormula', 'field', { formula: injected })
    const toFrame = node('tf', 'FieldToFrame', 'field', {})
    const cpp = generateCpp([ff, toFrame, outputNode], [
      edge('e1', 'ff', 'tf', 'field', 'field'),
      edge('e2', 'tf', 'out', 'frame', 'frame'),
    ])
    expect(cpp).not.toContain('void evil()')
    expect(cpp).toContain('float _v=0.0f;')
  })

  it('prints a valid formula from its parse tree, with float literals', () => {
    const cf = node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x*6+t)*0.5+0.5' })
    const cpp = generateCpp([cf, outputNode], [edge('e', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _v=((sinf(((x*6.0f)+t))*0.5f)+0.5f);')
    expect(cpp).not.toContain('invalid formula')
  })

  // The de Jong coefficients are looked up from a fixed table, but the preset
  // name was echoed raw into a `//` comment — a newline ends the comment.
  it('resolves the FormulaPoints attractor preset name before echoing it', () => {
    const fp = node('fp', 'FormulaPoints', 'pattern', {
      formulaType: 'attractor',
      preset: 'classic\n  digitalWrite(2, HIGH);',
    })
    const cpp = generateCpp([fp, outputNode], [edge('e', 'fp', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('digitalWrite(2, HIGH)')
    expect(cpp).toContain('de Jong, classic)')
  })

  it('emits an Image as a PROGMEM pixel array blitted to the matrix', () => {
    const image = { w: 2, h: 2, pixels: [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255] }
    const img = node('img', 'Image', 'pattern', { image })
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('PROGMEM = {255,0,0,0,255,0,0,0,255,255,255,255}')
    expect(cpp).toContain('pgm_read_byte(')
    expect(cpp).toContain('const int _iw=2, _ih=2')
  })

  it('emits a blank fill for an Image with no uploaded picture', () => {
    const img = node('img', 'Image', 'pattern', {})
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('Image: none uploaded')
  })

  it('emits Image fit, position, rotation, and flip transforms', () => {
    const image = { w: 2, h: 1, pixels: [255, 0, 0, 0, 255, 0] }
    const img = node('img', 'Image', 'pattern', {
      image, fit: 'contain', positionX: 0.25, positionY: 1, rotation: '90', flipX: true, flipY: true,
    })
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_rw=(_rot&1)?_ih:_iw, _rh=(_rot&1)?_iw:_ih;')
    expect(cpp).toContain('fminf((float)WIDTH/_rw,(float)HEIGHT/_rh)')
    expect(cpp).toContain('(WIDTH-_dw)*0.25')
    expect(cpp).toContain('(HEIGHT-_dh)*1.0f')
    expect(cpp).toContain('_px=_rw-1-_px')
    expect(cpp).toContain('_py=_rh-1-_py')
    expect(cpp).toContain('if(_rot==1){ _sx=_py; _sy=_ih-1-_px; }')
  })

  it('emits Image smooth sampling, brightness, and background colour', () => {
    const image = { w: 2, h: 1, pixels: [0, 0, 0, 100, 200, 40] }
    const img = node('img', 'Image', 'pattern', {
      image, fit: 'contain', sampling: 'smooth', brightness: 0.5, background: '#102030',
    })
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('const float _ibr=fl::max(0.0f,fl::min(1.0f,0.5))')
    // Brightness is the last colour step, after contrast and gamma.
    expect(cpp.indexOf('_r*=_ibr; _g*=_ibr; _b*=_ibr;')).toBeGreaterThan(cpp.indexOf('float _gamma='))
    expect(cpp).toContain('_imgcolor({16.0f,32.0f,48.0f,1.0f},_x,_y); continue;')
    expect(cpp).toContain('floorf(_fx)')
    expect(cpp).toContain('_ImgPx _c00=_imgpx(')
    expect(cpp).toContain('_imgcolor({_rr,_rg,_rb,_ra},_x,_y)')
  })

  it('emits Image alpha compositing and crop/zoom controls', () => {
    const image = { w: 2, h: 1, pixels: [255, 0, 0, 0, 0, 255], alpha: [0, 128] }
    const img = node('img', 'Image', 'pattern', {
      image, zoom: 2, cropX: 0.25, cropY: 0.75, background: '#102030',
    })
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('PROGMEM = {0,128}')
    expect(cpp).toContain('_izv=1.0f/fl::max(1.0f,fl::min(8.0f,2))')
    expect(cpp).toContain('_u=(1-_izv)*0.25+_u*_izv')
    expect(cpp).toContain('_v=(1-_izv)*0.75+_v*_izv')
    expect(cpp).toContain('pgm_read_byte(&_imga_img[_ai])/255.0f')
    expect(cpp).toContain('_p.r+16.0f*(1-_p.a)')
  })

  it('emits Image colour treatment, gamma, palette reduction, and dithering', () => {
    const image = { w: 1, h: 1, pixels: [100, 120, 140] }
    const img = node('img', 'Image', 'pattern', {
      image, saturation: 0.5, contrast: 1.2, hueShift: 90, gamma: 2.2,
      paletteLevels: '4', dithering: 'ordered4x4',
    })
    const cpp = generateCpp([img, outputNode], [edge('e', 'img', 'out', 'frame', 'frame')])
    expect(cpp).toContain('powf(constrain(_r')
    expect(cpp).toContain('_idither[] PROGMEM={0,8,2,10')
    expect(cpp).toContain('(_y&3)*4+(_x&3)')
    expect(cpp).toContain('_c*3.0f/255.0f')
  })

  it('emits an Image node animation with frame data and source timing', () => {
    const animation = {
      frames: [
        { w: 1, h: 1, pixels: [255, 0, 0] },
        { w: 1, h: 1, pixels: [0, 0, 255], alpha: [128] },
      ],
      durations: [100, 200],
    }
    const animated = node('anim', 'Image', 'pattern', { animation, playbackRate: 2, loop: true })
    const cpp = generateCpp([animated, outputNode], [edge('e', 'anim', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_img_anim[] PROGMEM = {255,0,0,0,0,255}')
    expect(cpp).toContain('_imga_anim[] PROGMEM = {255,128}')
    expect(cpp).toContain('_imgd_anim[] PROGMEM = {100,200}')
    // Playback time accumulates in 64-bit fixed point, reduced before it
    // narrows: a float millis() drops its millisecond after 4.6 h, and the
    // product leaves uint32 at playback 4 in 12 days.
    expect(cpp).toContain('_ipos_anim+=(uint64_t)(uint32_t)(_inow-_ims_anim)*(uint32_t)(fl::max(0.25f,fl::min(4.0f,2))*65536.0f+0.5f); _ims_anim=_inow;')
    expect(cpp).toContain('uint64_t _it64=_ipos_anim>>16;')
    expect(cpp).toContain('uint32_t _it=(uint32_t)(_it64%300ULL);')
    expect(cpp).not.toContain('(uint32_t)(millis()*')
    expect(cpp).toContain('_ibase=_ifr*_iw*_ih')

    const once = node('once', 'Image', 'pattern', { animation, playbackRate: 1, loop: false })
    const onceCpp = generateCpp([once, outputNode], [edge('e', 'once', 'out', 'frame', 'frame')])
    expect(onceCpp).toContain('uint32_t _it=_it64<299ULL?(uint32_t)_it64:299U;')
  })

  it('emits fractal noise via summed simplex octaves', () => {
    const fn = node('fn', 'Noise', 'pattern', { noiseType: 'fbm', speed: 0.3, scale: 0.15, octaves: 4, palette: 'forest' })
    const cpp = generateCpp([fn, outputNode], [edge('e', 'fn', 'out', 'frame', 'frame')])
    expect(cpp).toContain('// Fractal noise (fBm of simplex octaves)')
    expect(cpp).toContain('_v+=_amp*_snoise2(_x*_fr+_z,_y*_fr-_z*0.5f);')
    // Octaves is a loop bound, so it reads from a local, hoisted before the
    // pixel loop, and the count is in that local's initialiser.
    expect(cpp).toContain('int _octv=(int)4.0f;')
    const block = cpp.slice(cpp.indexOf('// Fractal noise'))
    expect(block.indexOf('int _octv=')).toBeLessThan(block.indexOf('for(int _y=0;_y<HEIGHT;_y++)'))
    expect(cpp).toContain('_o<_octv;')
    expect(cpp).toContain('ColorFromPalette(paldef_forest,(uint8_t)(constrain(field_fn[_i],0.0f,1.0f)*255.0f),255,LINEARBLEND_NOWRAP)')
  })

  it('emits Worley noise with its hash helper', () => {
    const w = node('w', 'Noise', 'pattern', { noiseType: 'worley', speed: 0.5, scale: 0.3, palette: 'forest' })
    const cpp = generateCpp([w, outputNode], [edge('e', 'w', 'out', 'frame', 'frame')])
    expect(cpp.match(/^float _worleyHash\(int x, int y, uint32_t seed\) \{$/gm)).toHaveLength(1)
    // Unsigned throughout and the top 24 bits kept, as worleyHash does, so the
    // sketch places each feature point where the preview does.
    expect(cpp).toContain('uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + seed * 2246822519u;')
    expect(cpp).toContain('return (float)((h ^ (h >> 16)) >> 8) / 16777216.0f;')
    expect(cpp).toContain('_worleyHash(_cx,_cy,0u)')
    expect(cpp).toContain('ColorFromPalette(paldef_forest')
  })

  it('emits looping 4D noise around a circle in two hidden dimensions', () => {
    const n4 = node('n4', 'Noise', 'pattern', { noiseType: 'noise4d', speed: 0.5, scale: 0.5, palette: 'ocean' })
    const cpp = generateCpp([n4, outputNode], [edge('e', 'n4', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _ox=cosf(_ang+_o*0.9f)*0.8f,_oy=sinf(_ang+_o*1.1f)*0.8f;')
    expect(cpp).toContain('float _spd=')
    expect(cpp).toContain('_ang=_phase_n4*6.2831853f;')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
  })

  it('emits the right Transition code per transitionType', () => {
    const emit = (transitionType: string, props: Record<string, unknown> = {}) =>
      generateCpp([node('tr', 'Transition', 'composite', { transitionType, t: 0.5, ...props }), outputNode],
        [edge('e', 'tr', 'out', 'frame', 'frame')])
    expect(emit('crossfade')).toContain('nscale8(')       // unwired B fades A to black
    const wipe = emit('wipe', { direction: 'up' })
    expect(wipe).toContain('if((float)_y')               // wipe iterates on the y axis
    expect(emit('dissolve')).toContain('0x9E3779B1u')     // shared dissolve rank
  })

  it('wraps a Palette Sampler position before the byte cast', () => {
    const ps = node('ps', 'PaletteSampler', 'color', { t: 1.25, palette: 'rainbow' })
    const sc = node('sc', 'SolidColor', 'pattern')
    const cpp = generateCpp([ps, sc, outputNode], [edge('e1', 'ps', 'sc', 'color', 'color'), edge('e2', 'sc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('{ float _ps=1.25; n_ps_color = ColorFromPalette(paldef_rainbow, (uint8_t)((_ps-floorf(_ps))*255), 255, LINEARBLEND); }')
  })

  it('emits a Color Temperature node with the kelvinToRGB helper', () => {
    const t = node('t', 'ColorTemperature', 'color', { kelvin: 3000 })
    const sp = node('sp', 'Shape', 'pattern', { shape: 'ellipse', cx: 2, cy: 2, size: 2 })
    const cpp = generateCpp([t, sp, outputNode], [
      edge('e1', 't', 'sp', 'color', 'edge'),
      edge('e2', 'sp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB kelvinToRGB(float kelvin)')
    // Kelvin straight through, held to the slider's range as the preview holds it.
    expect(cpp).toContain('n_t_color = kelvinToRGB(3000.0f)')
  })

  it('emits an ellipse Shape SDF coverage loop with thickness', () => {
    const c = node('c', 'Shape', 'pattern', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, aspect: 1, thickness: 2, filled: false, edge: '#ff0000' })
    const cpp = generateCpp([c, outputNode], [edge('e', 'c', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _size=fl::max(0.5f,3),_aspect=fl::max(0.01f,1),')
    expect(cpp).toContain('float _th=fl::max(0.0f,2);')
    expect(cpp).toContain('float _cxv=0.5,_cyv=0.5;')
    expect(cpp).toContain('float _cx=(0.5f-_mx)+_cxv*((WIDTH-1.0f)+2.0f*_mx),_cy=(0.5f-_my)+_cyv*((HEIGHT-1.0f)+2.0f*_my);')
    expect(cpp).toContain('_sd=_sdfEllipse(_lx,_ly,_size*_aspect,_size);')
    expect(cpp).toContain('float _fc=0.0f;')                                        // unfilled: no fill coverage
    expect(cpp).toContain('float _ec=_th>0.0f?constrain(_th*0.5f+0.5f-fabsf(_sd),0.0f,1.0f):0.0f;')
    expect(cpp).toContain('CRGB _col=_fill; nblend(_col,_edge,(uint8_t)(_ec*255.0f));')
    expect(cpp).toContain('CRGB(255, 0, 0)')
  })

  it('emits an ellipse Shape fill color for filled discs', () => {
    const c = node('c', 'Shape', 'pattern', { shape: 'ellipse', cx: 0.5, cy: 0.5, size: 3, filled: true, edge: '#ff0000', fill: '#00ff00' })
    const cpp = generateCpp([c, outputNode], [edge('e', 'c', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB _fill=CRGB(0, 255, 0),_edge=CRGB(255, 0, 0);')
    expect(cpp).toContain('float _fc=constrain(0.5f-_sd,0.0f,1.0f);')
    expect(cpp).toContain('float _al=fl::max(_fc,_ec); if(_al<=0.0f) continue;')
  })

  it('emits wrapped ellipse Shape copies when wrap is enabled', () => {
    const c = node('c', 'Shape', 'pattern', { shape: 'ellipse', cx: 0, cy: 0.5, size: 3, wrap: true, edge: '#ff0000' })
    const cpp = generateCpp([c, outputNode], [edge('e', 'c', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _cxv=0,_cyv=0.5;')
    expect(cpp).toContain('float _cx=(WIDTH*0.5f-WIDTH)+_cxv*(WIDTH*2.0f),_cy=(HEIGHT*0.5f-HEIGHT)+_cyv*(HEIGHT*2.0f);')
    expect(cpp).toContain('float _wrapX[3]={-(float)WIDTH,0.0f,(float)WIDTH};')
    expect(cpp).toContain('float _wrapY[3]={-(float)HEIGHT,0.0f,(float)HEIGHT};')
    expect(cpp).toContain('float _wcx=_cx+_wrapX[_wx],_wcy=_cy+_wrapY[_wy];')
  })

  it('emits a wrapped ellipse Shape on a pixel in Pixels units', () => {
    const c = node('c', 'Shape', 'pattern', { shape: 'ellipse', units: 'pixels', cx: 8, cy: 8, size: 3, wrap: true })
    const cpp = generateCpp([c, outputNode], [edge('e', 'c', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _cxv=8,_cyv=8;')
    expect(cpp).toContain('float _cx=_cxv+0.5f,_cy=_cyv+0.5f;')
  })

  it('emits a Line as one distance-to-segment pass', () => {
    const l = node('l', 'Line', 'pattern', { units: 'pixels', x1: 0, y1: 0, x2: 7, y2: 7, r: 0, g: 200, b: 255 })
    const cpp = generateCpp([l, outputNode], [edge('e', 'l', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_hw = fmaxf(0.5f, 1) * 0.5f;')
    expect(cpp).toContain('float _x0 = 0, _y0 = 0, _x1 = 7, _y1 = 7,')
    // 0–1 scales each end onto the matrix, the first pixel to the last.
    const unit = generateCpp([node('l', 'Line', 'pattern', { x1: 0, y1: 0.5, x2: 1, y2: 0.5 }), outputNode], [edge('e', 'l', 'out', 'frame', 'frame')])
    expect(unit).toContain('float _x0 = (0)*(WIDTH-1.0f), _y0 = (0.5)*(HEIGHT-1.0f), _x1 = (1)*(WIDTH-1.0f), _y1 = (0.5)*(HEIGHT-1.0f),')
    expect(cpp).toContain('float _u = _l2 > 0.0f ? constrain(((_x - _x0) * _vx + (_y - _y0) * _vy) / _l2, 0.0f, 1.0f) : 0.0f;')
    expect(cpp).toContain('float _cov = constrain(_hw + 0.5f - sqrtf(_dx * _dx + _dy * _dy), 0.0f, 1.0f);')
    expect(cpp).not.toContain('_steps')
    expect(cpp).toContain('CRGB(0, 200, 255)')
  })

  it('emits a Path curve with subpixel splat coverage', () => {
    const p = node('p', 'Path', 'pattern', { pathShape: 'heart', t: 0.25, scale: 0.8, thickness: 1.5, r: 255, g: 220, b: 80 })
    const cpp = generateCpp([p, outputNode], [edge('e', 'p', 'out', 'frame', 'frame')])
    expect(cpp).toContain('powf(sinf(_ang), 3.0f)')
    expect(cpp).toContain('float _cov = constrain(_rad + 0.5f - sqrtf(_dx * _dx + _dy * _dy), 0.0f, 1.0f);')
    expect(cpp).toContain('_add.nscale8((uint8_t)(_cov * 255.0f));')
    expect(cpp).toContain('buf_p[_y * WIDTH + _x] += _add;')
  })

  it('bakes a custom Path outline as a PROGMEM table and falls back to the circle', () => {
    const emit = (props: Record<string, unknown>) =>
      generateCpp([node('p', 'Path', 'pattern', props), outputNode], [edge('e', 'p', 'out', 'frame', 'frame')])
    const custom = emit({ pathShape: 'custom', customPoints: '1,0 0,1 -1,0 0,-1' })
    expect(custom).toContain('static const float _pp_p[128][2] PROGMEM = {{')
    expect(custom).toContain('float _u = _tt * 128.0f; int _i0 = ((int)_u) % 128, _i1 = (_i0 + 1) % 128;')
    expect(custom).toContain('pgm_read_float_near(&_pp_p[_i0][0])')
    expect(custom).not.toContain('cosf(_ang)')
    for (const customPoints of ['', '1,0 0,1', 'nope']) {
      const bad = emit({ pathShape: 'custom', customPoints })
      expect(bad).toContain('float _px = cosf(_ang), _py = sinf(_ang);')
      expect(bad).not.toContain('_pp_p')
    }
  })

  it('Path codegen uses a wired t input over the property', () => {
    const tVal = node('tv', 'Math', 'math', { mathOp: 'add', a: 0.25, b: 0 })
    const p = node('p', 'Path', 'pattern', { pathShape: 'rose', t: 0, scale: 0.8, thickness: 1.25 })
    const cpp = generateCpp([tVal, p, outputNode], [
      edge('e1', 'tv', 'p', 'result', 't'),
      edge('e2', 'p', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _tt = (isfinite(n_tv_result) ? n_tv_result : 0.0f); _tt -= floorf(_tt);')
    expect(cpp).not.toContain('_spd')
    expect(cpp).toContain('float _pr = cosf(_ang * 4.0f);')
  })

  it('emits a rotating Wireframe3D cube with balanced braces and a baked vertex/edge table', () => {
    const wf = node('wf', 'Wireframe3D', 'pattern', { model: 'cube', spinY: 40, r: 0, g: 200, b: 255 })
    const cpp = generateCpp([wf, outputNode], [edge('e', 'wf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('static const float _vtx_wf[]')
    expect(cpp).toContain('static const uint8_t _edg_wf[]')
    // Cube: 8 vertices, 12 edges.
    expect(cpp).toContain('for (int _i = 0; _i < 8; _i++)')
    expect(cpp).toContain('for (int _e = 0; _e < 12; _e++)')
    expect(cpp).toContain('float t = (float)((millis()) & 0x7FFFFFu) / 1000.0f;')
    expect(cpp).toContain('CRGB(0, 200, 255)')
    const opens = (cpp.match(/\{/g) ?? []).length
    const closes = (cpp.match(/\}/g) ?? []).length
    expect(opens).toBe(closes)
  })

  it('Wireframe3D emits a perspective-projection branch only when selected', () => {
    const ortho = node('wfo', 'Wireframe3D', 'pattern', { model: 'octahedron', projection: 'orthographic' })
    const persp = node('wfp', 'Wireframe3D', 'pattern', { model: 'octahedron', projection: 'perspective', perspectiveStrength: 0.7 })
    const orthoCpp = generateCpp([ortho, outputNode], [edge('e', 'wfo', 'out', 'frame', 'frame')])
    const perspCpp = generateCpp([persp, outputNode], [edge('e', 'wfp', 'out', 'frame', 'frame')])
    expect(orthoCpp).not.toContain('_factor')
    expect(perspCpp).toContain('float _factor=')
  })

  it('Wireframe3D bakes a validated custom mesh instead of the cube preset', () => {
    const wf = node('wfc', 'Wireframe3D', 'pattern', {
      model: 'custom',
      mesh: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], edges: [0, 1, 1, 2] },
    })
    const cpp = generateCpp([wf, outputNode], [edge('e', 'wfc', 'out', 'frame', 'frame')])
    expect(cpp).toContain('for (int _i = 0; _i < 3; _i++)')
    expect(cpp).toContain('for (int _e = 0; _e < 2; _e++)')
  })

  it('emits a Text node with embedded font columns', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'HI', x: 0.5, y: 0.5, scroll: 0, r: 0, g: 255, b: 0 })
    const cpp = generateCpp([txt, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(cpp).toContain('static const uint8_t _txt_t_0[] PROGMEM = {')
    expect(cpp).toContain('CRGB(0, 255, 0)')
    expect(cpp).not.toContain('millis()')   // static text → no time variable
  })

  it('Text draws over a wired base frame, and on black without one', () => {
    const solo = generateCpp([node('t', 'Text', 'pattern', { text: 'A' }), outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(solo).toContain('fill_solid(buf_t, NUM_LEDS, CRGB::Black);')
    const base = node('bg', 'SolidColor', 'pattern', {})
    const over = generateCpp([base, node('t', 'Text', 'pattern', { text: 'A' }), outputNode],
      [edge('b', 'bg', 't', 'frame', 'base'), edge('e', 't', 'out', 'frame', 'frame')])
    // Text starts from the base (here the two share one buffer) and never
    // clears it to black.
    expect(over).not.toContain('fill_solid(buf_t, NUM_LEDS, CRGB::Black);')
    expect(over.indexOf('fill_solid(buf_bg, NUM_LEDS,')).toBeGreaterThan(-1)
    expect(over.indexOf('fill_solid(buf_bg, NUM_LEDS,')).toBeLessThan(over.indexOf('// Text "A"'))
  })

  it('emits one bitmap array per multiline Text row', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'A\nBC', x: 0.5, y: 0.5, scroll: 0 })
    const cpp = generateCpp([txt, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(cpp).toContain('static const uint8_t _txt_t_0[] PROGMEM = {')
    expect(cpp).toContain('static const uint8_t _txt_t_1[] PROGMEM = {')
    expect(cpp).toContain('int _yy = (_sy + 6) + _r - _offY;')
  })

  it('emits a scrolling Text node that uses millis()', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'GO', x: 0.5, y: 0.5, scroll: 4 })
    const cpp = generateCpp([txt, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float t = (float)((millis())')
    expect(cpp).toContain('_offX =')
  })

  it('emits wrapped Text copies when wrap is enabled', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'I', x: 0.25, y: 0.5, wrap: true, scroll: 0 })
    const cpp = generateCpp([txt, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(cpp).toContain('int _sx_0 = (int)floorf((WIDTH * 0.5f - WIDTH) + (0.25) * (WIDTH * 2.0f) - ((_tn_t_0) * 0.5f));')
    expect(cpp).toContain('int _wrapX[3] = {-WIDTH, 0, WIDTH};')
    expect(cpp).toContain('_sx_0 + _wrapX[_wx]')
  })

  it('emits vertically scrolling Text with a distinct offset axis', () => {
    const txt = node('t', 'Text', 'pattern', { text: 'GO', x: 0.5, y: 0.5, scroll: 2, scrollAxis: 'vertical' })
    const cpp = generateCpp([txt, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_totY =')
    expect(cpp).toContain('_offX = 0;')
    expect(cpp).not.toContain('_totX =')
  })

  it('Text codegen honours left/right and top/bottom alignment', () => {
    const left = node('t', 'Text', 'pattern', { text: 'HI', x: 0, y: 0.5, hAlign: 'left' })
    const leftCpp = generateCpp([left, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    // 'start' align drops the centring `- (halfWidth)` term entirely.
    expect(leftCpp).not.toContain('_tn_t) * 0.5f')

    const bottom = node('t2', 'Text', 'pattern', { text: 'HI', x: 0.5, y: 1, vAlign: 'bottom' })
    const bottomCpp = generateCpp([bottom, outputNode], [edge('e', 't2', 'out', 'frame', 'frame')])
    expect(bottomCpp).toContain('- (5)')   // 'end' align subtracts the font height after the floor
  })

  it('Text codegen honours letterSpacing', () => {
    const tight = node('t', 'Text', 'pattern', { text: 'HI', letterSpacing: 0 })
    const wide = node('t2', 'Text', 'pattern', { text: 'HI', letterSpacing: 3 })
    const tightCpp = generateCpp([tight, outputNode], [edge('e', 't', 'out', 'frame', 'frame')])
    const wideCpp = generateCpp([wide, outputNode], [edge('e', 't2', 'out', 'frame', 'frame')])
    const tightN = Number(tightCpp.match(/const int _tn_t_0 = (\d+);/)?.[1])
    const wideN = Number(wideCpp.match(/const int _tn_t2_0 = (\d+);/)?.[1])
    expect(wideN - tightN).toBe(2 * 3)   // 2 glyphs × 3 extra spacing columns
  })

  it('emits a luminance Mask that scales the frame buffer', () => {
    const content = node('w', 'SolidColor', 'pattern', { r: 200, g: 200, b: 200 })
    const mask    = node('m', 'GradientFrame', 'pattern', {})
    const msk     = node('mk', 'Mask', 'composite', {})
    const cpp = generateCpp([content, mask, msk, outputNode], [
      edge('e1', 'w', 'mk', 'frame', 'frame'),
      edge('e2', 'm', 'mk', 'frame', 'mask'),
      edge('e3', 'mk', 'out', 'frame', 'frame'),
    ])
    // Mask scales its content in place.
    expect(cpp).toContain('CRGB* const buf_w = leds;')
    expect(cpp).toContain('CRGB buf_m[NUM_LEDS];')
    expect(cpp).toContain('buf_mk[_i].nscale8((buf_m[_i].r + buf_m[_i].g + buf_m[_i].b) / 3)')
  })

  it('Blend normal mode cross-fades in the byte kernel and copies the result to leds', () => {
    const a  = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b  = node('b', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const lb = node('lb', 'Blend', 'composite', { blendMode: 'normal', amount: 0.5 })
    const cpp = generateCpp([a, b, lb, outputNode], [
      edge('e1', 'a', 'lb', 'frame', 'a'),
      edge('e2', 'b', 'lb', 'frame', 'b'),
      edge('e3', 'lb', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB buf_b[NUM_LEDS];')
    // The same integer kernel as every other mode, not FastLED's nblend.
    expect(cpp).toContain('uint8_t _opAll=(uint8_t)(0.5*255.0f);')
    expect(cpp).toContain('CRGB _a=buf_lb[_i], _b=buf_b[_i];')
    expect(cpp).toContain('(uint32_t)(_b.r)*_op8')
    expect(cpp).not.toContain('nblend(')
    // The terminal node renders into `leds` directly — no second buffer to
    // copy — and blends onto A in place, so A renders there too.
    expect(cpp).toContain('CRGB* const buf_lb = leds;')
    expect(cpp).toContain('CRGB* const buf_a = leds;')
    expect(cpp).not.toContain('::memmove(buf_lb, buf_a,')
    expect(cpp).not.toContain('::memmove(leds, buf_lb,')
  })

  it('Blend with B unwired copies A and blends nothing, in every mode', () => {
    const a = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    for (const blendMode of ['normal', 'multiply']) {
      const bl = node('bl', 'Blend', 'composite', { blendMode, amount: 0.5 })
      const cpp = generateCpp([a, bl, outputNode], [
        edge('e1', 'a', 'bl', 'frame', 'a'),
        edge('e3', 'bl', 'out', 'frame', 'frame'),
      ])
      expect(cpp).toContain('CRGB* const buf_a = leds;')
      expect(cpp).not.toContain('::memmove(buf_bl, buf_a,')
      expect(cpp).not.toContain('nblend(buf_bl')
      expect(cpp).not.toContain('float _op=')
    }
  })

  it('Blend non-normal mode emits a per-channel blend loop', () => {
    const a  = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b  = node('b', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const bl = node('bl', 'Blend', 'composite', { blendMode: 'multiply', amount: 0.5 })
    const cpp = generateCpp([a, b, bl, outputNode], [
      edge('e1', 'a', 'bl', 'frame', 'a'),
      edge('e2', 'b', 'bl', 'frame', 'b'),
      edge('e3', 'bl', 'out', 'frame', 'frame'),
    ])
    expect(cpp).not.toContain('nblend(buf_bl')        // not the linear path
    // Integer blend: the opacity a byte, multiply an exact /255 of the product.
    expect(cpp).toContain('uint8_t _opAll=(uint8_t)(0.5*255.0f);')
    expect(cpp).toContain('(((uint32_t)(_a.r*_b.r)+1)*257>>16)')
  })

  it('rejects an unknown group reference before emitting a sketch', () => {
    const grp = node('g1', 'Group', 'composite', { groupId: 'missing' })
    expect(() => generateCpp([grp, outputNode], [edge('e1', 'g1', 'out', 'frame', 'frame')], {}))
      .toThrow('missing group definition')
  })

  // The 13 transition variants ported from the touchscreen branch shipped with
  // placeholder C++ (comments like `/* use pixel from frame B */` instead of real
  // writes). These assert each variant emits genuine buffer compositing — seeded
  // from A, writing B into the node's own buffer — and never a stub comment.
  function transitionCpp(transitionType: string, props: Record<string, unknown> = {}) {
    const a  = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b  = node('b', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const tr = node('tr', 'Transition', 'composite', { transitionType, t: 0.5, ...props })
    return generateCpp([a, b, tr, outputNode], [
      edge('e1', 'a', 'tr', 'frame', 'a'),
      edge('e2', 'b', 'tr', 'frame', 'b'),
      edge('e3', 'tr', 'out', 'frame', 'frame'),
    ])
  }

  const NEW_VARIANTS = [
    'iris', 'clockwipe', 'push', 'checkerboard', 'diagonal', 'fadeblack',
    'fadewhite', 'blinds', 'ripple', 'spiral', 'curtain', 'scanlines', 'zoom',
  ]
  for (const variant of NEW_VARIANTS) {
    it(`Transition '${variant}' emits real buffer writes, not stub comments`, () => {
      const cpp = transitionCpp(variant)
      expect(cpp).not.toContain('/* use pixel')        // no placeholder stubs
      expect(cpp).not.toContain('/* blend A')
      expect(cpp).toContain('buf_tr[')                 // writes its own frame buffer
      // reads from at least one source buffer (A seed and/or B composite)
      expect(/buf_(a|b)\[/.test(cpp)).toBe(true)
    })
  }

  // The 3D styles are the only arms that need support functions, so they are
  // also the only place a normal sketch can end up calling something it never
  // declared — or carrying a helper block nothing uses.
  const THREE_D_VARIANTS = ['dolly', 'flip', 'cube', 'door', 'tilt', 'cuberoll', 'splitflap', 'pageturn', 'tileflip', 'spinaway']
  for (const variant of THREE_D_VARIANTS) {
    it(`Transition '${variant}' emits real buffer writes and its support helpers`, () => {
      const cpp = transitionCpp(variant)
      expect(cpp).toMatch(/buf_tr\[|CRGB\* out = buf_tr;/)
      expect(/buf_(a|b)\b/.test(cpp) || cpp.includes('_sampleUnit(buf_')).toBe(true)
      // Declared before use, exactly once however many 3D nodes there are,
      // and only for the styles that shade by depth (the rest shade by facing).
      const declarations = cpp.split('static inline float _depthShade').length - 1
      expect(declarations).toBe(['door', 'splitflap', 'pageturn', 'tileflip'].includes(variant) ? 0 : 1)
      if (declarations) expect(cpp.indexOf('static inline float _depthShade')).toBeLessThan(cpp.indexOf('void setup'))
    })
  }

  it('emits the 3D support helpers once for a sketch with several 3D transitions', () => {
    const a = node('a', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('b', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const t1 = node('t1', 'Transition', 'composite', { transitionType: 'cube', t: 0.5 })
    const t2 = node('t2', 'Transition', 'composite', { transitionType: 'tilt', t: 0.5 })
    const cpp = generateCpp([a, b, t1, t2, outputNode], [
      edge('e1', 'a', 't1', 'frame', 'a'),
      edge('e2', 'b', 't1', 'frame', 'b'),
      edge('e3', 't1', 't2', 'frame', 'a'),
      edge('e4', 'b', 't2', 'frame', 'b'),
      edge('e5', 't2', 'out', 'frame', 'frame'),
    ])
    expect(cpp.split('static inline float _depthShade').length - 1).toBe(1)
  })

  it('leaves the 3D helpers out of a sketch that uses no 3D transition', () => {
    const cpp = transitionCpp('crossfade')
    expect(cpp).not.toContain('_depthShade')
    expect(cpp).not.toContain('_sampleUnit')
  })

  // An unconnected A or B is a degenerate graph, but it must not emit a call
  // with no buffer to name: the sampler takes null and answers black.
  it('handles a 3D transition with an unconnected input', () => {
    const b = node('b', 'SolidColor', 'pattern', { r: 0, g: 255, b: 0 })
    const tr = node('tr', 'Transition', 'composite', { transitionType: 'cube', t: 0.5 })
    const cpp = generateCpp([b, tr, outputNode], [
      edge('e2', 'b', 'tr', 'frame', 'b'),
      edge('e3', 'tr', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('nullptr')
    expect(cpp).toContain('_sampleUnit')
  })

  it("Transition 'push' branches on direction at codegen time", () => {
    expect(transitionCpp('push', { direction: 'up' })).toContain('_ay=_y-(int)roundf(_tt*HEIGHT)')
    expect(transitionCpp('push', { direction: 'right' })).toContain('_ax=_x+(int)roundf(_tt*WIDTH)')
  })

  it("Transition 'checkerboard' bakes the tile size into the C++", () => {
    expect(transitionCpp('checkerboard', { tileSize: 3 })).toContain('_x/3')
  })
})

describe('Ripple codegen', () => {
  it('bakes the network and its turning tables, fits them at start-up, and keeps the trail buffer', () => {
    const ripple = node('rp', 'NetworkRipple', 'pattern', { networkPreset: 'hexagons', ledsPerEdge: 4, behaviour: 'left', width: 2 })
    const cpp = generateCpp([ripple, outputNode], [edge('e1', 'rp', 'out', 'frame', 'frame')])
    expect(cpp).toContain('// Ripple on a 19-edge network')
    expect(cpp).toContain('static const float _rp_rpnd[16][2] PROGMEM')
    expect(cpp).toContain('static const uint8_t _rp_rped[19][2] PROGMEM')
    expect(cpp).toContain('static const uint8_t _rp_rppk[38][4] PROGMEM')
    // Left picks column 1 of the baked choices; no trigonometry in the sketch.
    expect(cpp).toContain('pgm_read_byte(&_rp_rppk[_end][1])')
    expect(cpp).not.toContain('atan2f')
    expect(cpp).toContain('for(int _k=0;_k<2;_k++)')
  })

  it('explode splits down every edge and random draws from the outgoing list', () => {
    const explode = generateCpp([node('rp', 'NetworkRipple', 'pattern', { behaviour: 'explode' }), outputNode], [edge('e1', 'rp', 'out', 'frame', 'frame')])
    expect(explode).toContain('for(int _c=1;_c<_cnt;_c++)')
    const random = generateCpp([node('rp', 'NetworkRipple', 'pattern', { behaviour: 'random', seed: 7 }), outputNode], [edge('e1', 'rp', 'out', 'frame', 'frame')])
    expect(random).toContain('::r16m(_cnt)')
    expect(random).toContain('static uint32_t v=7u;')
    expect(random).not.toContain('random16_set_seed(')
  })
})

describe('Float Field codegen', () => {
  it('FieldFormula declares a float field buffer and writes into it', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: 'r' })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const cpp = generateCpp(
      [ff, f2f, outputNode],
      [edge('e1', 'ff', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('float field_ff[NUM_LEDS];')
    expect(cpp).toContain('field_ff[_y*WIDTH+_x]=isfinite(_v)?constrain(')
    // polar/centred coordinate vars available to the expression
    expect(cpp).toContain('float r=sqrtf(cx*cx+cy*cy)')
    expect(cpp).not.toContain('float prev=')
  })

  it('FieldFormula reading prev keeps a persistent field buffer and reads it back per pixel', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: 'max(prev * 0.9, fieldIn)' })
    // Varies with t, so frame invariance does not make it persistent either.
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'sin8(r*200 + t*60)/255' })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const cpp = generateCpp(
      [src, ff, f2f, outputNode],
      [edge('e0', 'src', 'ff', 'field', 'fieldIn'), edge('e1', 'ff', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    // The buffer persists (never pooled as scratch) and is read before the write.
    expect(cpp).toContain('float field_ff[NUM_LEDS];   // keeps its pixels between frames')
    expect(cpp).toContain('float prev=field_ff[_y*WIDTH+_x];')
    expect(cpp).toContain('float _v=fmaxf((prev*0.9f), fieldIn);')
    // The feeding formula does not read prev, so its buffer stays scratch.
    expect(cpp).not.toContain('float field_src[NUM_LEDS];   // keeps')
  })

  it('FieldToFrame maps the upstream field through a palette', () => {
    const ff = node('ff', 'FieldFormula', 'pattern', { formula: '0.5' })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const cpp = generateCpp(
      [ff, f2f, outputNode],
      [edge('e1', 'ff', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    // NOWRAP, as the evaluator clamps: a field of 1 keeps the last colour
    // rather than blending back round to the first.
    expect(cpp).toContain('buf_f2f[_i]=ColorFromPalette(paldef_ocean,(uint8_t)(field_ff[_i]*255),(uint8_t)(_br*255),LINEARBLEND_NOWRAP);')
  })

  it('emits the float shim helpers only when a formula uses them', () => {
    const withShim = node('ff', 'FieldFormula', 'pattern', { formula: 'sin8(r*200)/255' })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    const a = generateCpp(
      [withShim, f2f, outputNode],
      [edge('e1', 'ff', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    expect(a).toContain('float _fsin8(float x)')
    expect(a).toContain('(_fsin8((r*200.0f))/255.0f)')   // call printed as the wrapper

    const noShim = node('ff', 'FieldFormula', 'pattern', { formula: 'r' })
    const b = generateCpp(
      [noShim, f2f, outputNode],
      [edge('e1', 'ff', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    expect(b).not.toContain('_fsin8')
  })

  it('Noise declares a raw field buffer and remaps it through the palette', () => {
    const nz = node('nz', 'Noise', 'pattern', { noiseType: 'fbm', speed: 0.4, scale: 0.5, palette: 'ocean' })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const cpp = generateCpp(
      [nz, f2f, outputNode],
      [edge('e1', 'nz', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('float field_nz[NUM_LEDS];')
    expect(cpp).toContain('field_nz[_y*WIDTH+_x]=')
    expect(cpp).toContain('buf_nz[_i]=ColorFromPalette(paldef_ocean,(uint8_t)(constrain(field_nz[_i],0.0f,1.0f)*255.0f),255,LINEARBLEND_NOWRAP);')
    expect(cpp).toContain('field_nz[_i]*255')
  })

  it('FieldToFrame fills black when no field is wired', () => {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    const cpp = generateCpp([f2f, outputNode], [edge('e2', 'f2f', 'out', 'frame', 'frame')])
    expect(cpp).toContain('fill_solid(buf_f2f, NUM_LEDS, CRGB::Black)')
  })

  it('WaveSim emits a persistent damped ripple field with trigger edge detection', () => {
    const trig = node('tr', 'Math', 'math', { mathOp: 'add', a: 1, b: 0 })
    const ws = node('ws', 'WaveSim', 'field', { speed: 4, damping: 0.985, impulse: 1 })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean', brightness: 1 })
    const cpp = generateCpp(
      [trig, ws, f2f, outputNode],
      [
        edge('e1', 'tr', 'ws', 'result', 'trigger'),
        edge('e2', 'ws', 'f2f', 'field', 'field'),
        edge('e3', 'f2f', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('// WaveSim')
    expect(cpp).toContain('static float _ws_wsp[NUM_LEDS], _ws_wsc[NUM_LEDS], _ws_wsn[NUM_LEDS];')
    expect(cpp).toContain('bool _tr=(n_tr_result);')
    expect(cpp).toContain('fabsf(_ws_wsc[_i])')
    expect(cpp).toContain('field_ws[_i]=constrain(')
  })
})

describe('Wave Sim option codegen', () => {
  const emit = (props: Record<string, unknown>) => {
    const ws = node('ws', 'WaveSim', 'field', props)
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    return generateCpp([ws, f2f, outputNode], [edge('e2', 'ws', 'f2f', 'field', 'field'), edge('e3', 'f2f', 'out', 'frame', 'frame')])
  }

  it('wraps both edges and shows the magnitude by default', () => {
    const cpp = emit({})
    expect(cpp).toContain('_xm=(_x-1+WIDTH)%WIDTH,_xp=(_x+1)%WIDTH')
    expect(cpp).toContain('_ym=((_y-1+HEIGHT)%HEIGHT)*WIDTH,_yp=((_y+1)%HEIGHT)*WIDTH')
    expect(cpp).toContain('constrain(fabsf(_ws_wsc[_i])*1.5f,0.0f,1.0f)')
  })

  it('reflects at every edge when wrapEdges is off and drops the negative half for halfDuplex', () => {
    const cpp = emit({ wrapEdges: false, halfDuplex: true })
    expect(cpp).toContain('_xm=fl::max(_x-1,0),_xp=fl::min(_x+1,WIDTH-1)')
    expect(cpp).toContain('_ym=fl::max(_y-1,0)*WIDTH,_yp=fl::min(_y+1,HEIGHT-1)*WIDTH')
    expect(cpp).toContain('constrain(_ws_wsc[_i]*1.5f,0.0f,1.0f)')
    expect(cpp).not.toContain('(_x-1+WIDTH)%WIDTH')
    expect(cpp).not.toContain('%HEIGHT')
  })

  it('cycles splashes round five points until Splash X and Y are wired', () => {
    const cycle = emit({})
    expect(cycle).toContain('static uint8_t _ws_wspulse=1;')
    expect(cycle).toContain('_ws_wspx[_ws_wspulse%5],_ws_wspy[_ws_wspulse%5]')
    const placed = (ports: string[]) => {
      const ws = node('ws', 'WaveSim', 'field', {})
      const pos = node('pos', 'Math', 'math', { mathOp: 'add', a: 0.2, b: 0 })
      const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
      return generateCpp([pos, ws, f2f, outputNode], [
        ...ports.map((port) => edge(`p-${port}`, 'pos', 'ws', 'result', port)),
        edge('e2', 'ws', 'f2f', 'field', 'field'), edge('e3', 'f2f', 'out', 'frame', 'frame'),
      ])
    }
    const xOnly = placed(['splashX'])
    expect(xOnly).toContain('float _wsSx=constrain((isfinite(n_pos_result) ? n_pos_result : 0.0f),0.0f,1.0f);')
    expect(xOnly).toContain('_wsSx,_ws_wspy[_ws_wspulse%5]')
    expect(xOnly).not.toContain('_ws_wspx[')
    const both = placed(['splashX', 'splashY'])
    expect(both).toContain('_wsInject_ws(_wsSx,_wsSy,')
    expect(both).not.toContain('_ws_wspulse')
  })
})

describe('Float Field — Phase 2 codegen', () => {
  const tail = (srcId: string) => {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    return {
      nodes: [f2f, outputNode],
      edges: [edge('zf', srcId, 'f2f', 'field', 'field'), edge('zo', 'f2f', 'out', 'frame', 'frame')],
    }
  }

  it('ShapeField falloff writes a normalised distance into its field buffer', () => {
    // A tiny circle in falloff mode is the old DistanceField: distance from a point.
    const df = node('df', 'ShapeField', 'pattern', { shape: 'ellipse', fieldMode: 'falloff', size: 0.01, cx: 0.5, cy: 0.5, range: 0.5 })
    const t = tail('df')
    const cpp = generateCpp([df, ...t.nodes], t.edges)
    expect(cpp).toContain('float field_df[NUM_LEDS];')
    expect(cpp).toContain('/* ShapeField: ellipse falloff */')
    expect(cpp).toContain('float _range=0.5f*_short;')
    expect(cpp).toContain('field_df[_y*WIDTH+_x]=constrain(fmaxf(0.0f,_sd)/_range,0.0f,1.0f);')
  })

  it('FieldMath emits the operator for the selected fieldOp', () => {
    const a = node('a', 'FieldFormula', 'pattern', { formula: '0.5' })
    const b = node('b', 'FieldFormula', 'pattern', { formula: '0.4' })
    const fm = node('fm', 'FieldMath', 'pattern', { fieldOp: 'difference' })
    const t = tail('fm')
    const cpp = generateCpp([a, b, fm, ...t.nodes], [
      edge('e1', 'a', 'fm', 'field', 'a'),
      edge('e2', 'b', 'fm', 'field', 'b'),
      ...t.edges,
    ])
    expect(cpp).toContain('float _a=field_a[_i], _b=field_b[_i];')
    expect(cpp).toContain('fabsf(_a - _b)')
  })

  it('FieldTransform samples the source field with a clamped offset', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'x' })
    const dx = node('dx', 'FieldFormula', 'pattern', { formula: '1' })
    const fw = node('fw', 'FieldTransform', 'composite', { strength: 2 })
    const t = tail('fw')
    const cpp = generateCpp([src, dx, fw, ...t.nodes], [
      edge('e1', 'src', 'fw', 'field', 'field'),
      edge('e2', 'dx', 'fw', 'field', 'dx'),
      ...t.edges,
    ])
    expect(cpp).toContain('/* Field Transform: clamp, bilinear */')
    expect(cpp).toContain('float _ox=(2.0f*field_dx[_i]-1.0f)*_ftSt;')
    expect(cpp).toContain('_x0=_x0<0?0:(_x0>WIDTH-1?WIDTH-1:_x0);')
    expect(cpp).toContain('field_fw[_i]=_val;')
    const nearest = generateCpp([src, dx, { ...fw, data: { ...fw.data, properties: { strength: 2, sampling: 'nearest' } } }, ...t.nodes], [
      edge('e1', 'src', 'fw', 'field', 'field'),
      edge('e2', 'dx', 'fw', 'field', 'dx'),
      ...t.edges,
    ])
    expect(nearest).toContain('/* Field Transform: clamp, nearest */')
    expect(nearest).toContain('float _val=field_src[_sy*WIDTH+_sx];')
    expect(nearest).toContain('_sx=_sx<0?0:(_sx>WIDTH-1?WIDTH-1:_sx);')
  })
})

describe('Pattern node expansion — Phase 0 codegen', () => {
  const tail = (srcId: string) => {
    const f2f = node('phase0-f2f', 'FieldToFrame', 'field', {})
    return {
      nodes: [f2f, outputNode],
      edges: [
        edge('phase0-field', srcId, f2f.id, 'field', 'field'),
        edge('phase0-frame', f2f.id, outputNode.id, 'frame', 'frame'),
      ],
    }
  }

  it('Field Levels emits runtime bounds, quantisation, and inversion', () => {
    const src = node('levels-src', 'FieldFormula', 'field', { formula: 'x' })
    const levels = node('levels', 'FieldLevels', 'field', { low: 0.2, high: 0.8, steps: 4, invert: true })
    const t = tail(levels.id)
    const cpp = generateCpp([src, levels, ...t.nodes], [
      edge('levels-in', src.id, levels.id, 'field', 'field'),
      ...t.edges,
    ])
    expect(cpp).toContain('/* FieldLevels */')
    expect(cpp).toContain('_high<=_low?(_src>=_low?1.0f:0.0f)')
    expect(cpp).toContain('_v=roundf(_v*3.0f)/3.0f;')
    expect(cpp).toContain('field_levels[_i]=1.0f-_v')
  })

  it('Field Math mix reads both field buffers and its runtime amount', () => {
    const a = node('lerp-a', 'FieldFormula', 'field', { formula: '0.2' })
    const b = node('lerp-b', 'FieldFormula', 'field', { formula: '1' })
    const lerp = node('lerp', 'FieldMath', 'field', { fieldOp: 'mix', t: 0.25 })
    const t = tail(lerp.id)
    const cpp = generateCpp([a, b, lerp, ...t.nodes], [
      edge('lerp-a-in', a.id, lerp.id, 'field', 'a'),
      edge('lerp-b-in', b.id, lerp.id, 'field', 'b'),
      ...t.edges,
    ])
    expect(cpp).toContain('/* FieldMath: mix */')
    expect(cpp).toContain('float _t=0.25;')
    expect(cpp).toContain('float _a=field_lerp_a[_i], _b=field_lerp_b[_i]')
    expect(cpp).toContain('field_lerp[_i]=constrain(_a * (1.0f - _t) + _b * _t,0.0f,1.0f)')
  })

  it('Shape Field emits the selected SDF mode and shares one helper with Shape', () => {
    const field = node('shape-field', 'ShapeField', 'field', {
      shape: 'polygon', fieldMode: 'distance', cx: 0.5, cy: 0.5,
      size: 0.3, rotation: 0, sides: 4.5, aspect: 1, softness: 0.1, range: 0.5,
    })
    const f2f = node('shape-f2f', 'FieldToFrame', 'field', {})
    const shape = node('shape-frame', 'Shape', 'pattern', {
      shape: 'polygon', cx: 0.5, cy: 0.5, size: 3, aspect: 1, sides: 5,
      rotation: 0, thickness: 1, filled: true, wrap: false,
      fill: '#ff3080', edge: '#00e0ff',
    })
    const cpp = generateCpp([field, f2f, shape, outputNode], [
      edge('shape-field-map', field.id, f2f.id, 'field', 'field'),
      edge('shape-base', f2f.id, shape.id, 'frame', 'base'),
      edge('shape-out', shape.id, outputNode.id, 'frame', 'frame'),
    ])
    expect(cpp).toContain('/* ShapeField: polygon distance */')
    expect(cpp).toContain('_sdfMorphPolygon(_lx,_ly,_sides,_size)')
    expect(cpp).toContain('constrain(0.5f-_sd/(2.0f*_range),0.0f,1.0f)')
    expect(cpp.match(/static inline float _sdfPolygon\(/g)).toHaveLength(1)
  })
})

describe('Pattern node expansion — Phase 2 Frame Warp codegen', () => {
  // These read the ids the emitter bakes, so they read its text before
  // pruning: in a finished sketch a fixed id folds into the helper it selects.
  function generateWarp(edgeMode: string, sampling: string): string {
    const src = node('warp-source', 'GradientFrame', 'pattern', {})
    const dx = node('warp-dx', 'FieldFormula', 'field', { formula: '1' })
    const warp = node('frame-warp', 'FrameWarp', 'composite', {
      strength: 2, zoom: 1.2, rotate: 15, edgeMode, sampling,
    })
    return generateCpp([src, dx, warp, outputNode], [
      edge('warp-source-in', src.id, warp.id, 'frame', 'frame'),
      edge('warp-dx-in', dx.id, warp.id, 'field', 'dx'),
      edge('warp-output', warp.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning: true })
  }

  it.each([
    ['clamp', 0],
    ['wrap', 1],
    ['black', 2],
  ])('emits the shared sampler for %s edges', (edgeMode, modeId) => {
    const cpp = generateWarp(edgeMode, 'bilinear')
    expect(cpp).toContain(`/* FrameWarp: ${edgeMode}, bilinear */`)
    expect(cpp).toContain(`_sampleFrame(buf_warp_source,_sx,_sy,${modeId},true)`)
    expect(cpp).toContain('2.0f*field_warp_dx[_i]-1.0f')
    expect(cpp.match(/static inline CRGB _sampleFrame\(/g)).toHaveLength(1)
  })

  it('emits nearest sampling and neutral constants for unwired fields', () => {
    const src = node('warp-source', 'GradientFrame', 'pattern', {})
    const warp = node('frame-warp', 'FrameWarp', 'composite', { sampling: 'nearest' })
    const cpp = generateCpp([src, warp, outputNode], [
      edge('warp-source-in', src.id, warp.id, 'frame', 'frame'),
      edge('warp-output', warp.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning: true })
    expect(cpp).toContain('_sampleFrame(buf_warp_source,_sx,_sy,0,false)')
    expect(cpp).toContain('(2.0f*0.5f-1.0f)*_fw_st')
  })
})

describe('Pattern node expansion - Phase 3 Symmetry codegen', () => {
  // These read the ids the emitter bakes, so they read its text before
  // pruning: in a finished sketch a fixed id folds into the helper it selects.
  it.each([
    ['p1', 0, false, false], ['p2', 1, false, true], ['pm', 2, false, false],
    ['pmm', 3, false, false], ['p4', 4, false, true], ['p4m', 5, false, true],
    ['p3', 6, true, true], ['p6', 7, true, true], ['p6m', 8, true, true],
  ])('bakes %s to its shared fold id', (group, groupId, hex, rotates) => {
    const src = node('sym-field-source', 'FieldFormula', 'field', { formula: 'px/(W-1)' })
    const symmetry = node('field-symmetry', 'FieldSymmetry', 'field', {
      group, cells: 2.5, rotation: 10, spin: 15, offsetX: 0.2, offsetY: -0.3,
    })
    const map = node('sym-field-map', 'FieldToFrame', 'field', {})
    const build = (deferPruning: boolean) => generateCpp([src, symmetry, map, outputNode], [
      edge('sym-field-in', src.id, symmetry.id, 'field', 'field'),
      edge('sym-field-map', symmetry.id, map.id, 'field', 'field'),
      edge('sym-field-out', map.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning })
    const cpp = build(false)
    expect(cpp).toContain(`/* FieldSymmetry: ${group} */`)
    // The formula reads W and px only: H, x, y, py and the per-pixel geometry go.
    expect(cpp).toContain('float W=WIDTH;')
    expect(cpp).not.toMatch(/\bH=HEIGHT|sqrtf\(cx|atan2f\(cy|\bpy=_y|\by=\(float\)/)
    expect(cpp).toContain('float _v=(px/(W-1.0f))')
    expect(build(true)).toContain(`_wallpaperSourceQ8(_x,_y,${groupId},_wpK,_wpCo,_wpSi,_wpOx,_wpOy,_sx,_sy)`)
    expect(cpp).toContain('field_field_symmetry[_y*WIDTH+_x]=field_sym_field_source[constrain((_sy+128)>>8,0,HEIGHT-1)*WIDTH+constrain((_sx+128)>>8,0,WIDTH-1)]')
    expect(cpp.match(/static void _wallpaperSourceQ8/g)).toHaveLength(1)
    // Only the selected lattice and fold ship: the group id is a constant.
    expect(cpp.includes('RZ')).toBe(hex)
    expect(cpp.includes('_atan2_16(')).toBe(rotates)
    expect(cpp).not.toContain('_LatticeCell')
  })

  it('uses the shared bilinear sampler for the frame node', () => {
    const src = node('sym-frame-source', 'GradientFrame', 'pattern', {})
    const symmetry = node('symmetry', 'TileSymmetry', 'composite', { group: 'p6m' })
    const cpp = generateCpp([src, symmetry, outputNode], [
      edge('sym-frame-in', src.id, symmetry.id, 'frame', 'frame'),
      edge('sym-frame-out', symmetry.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning: true })
    expect(cpp).toContain('/* Symmetry: p6m */')
    expect(cpp).toContain('_wallpaperSourceQ8(_x,_y,8,_wpK,_wpCo,_wpSi,_wpOx,_wpOy,_sx,_sy)')
    expect(cpp).toContain('const CRGB &_q00=buf_sym_frame_source[_qc+_qa]')
    expect(cpp).toContain('buf_symmetry[_y*WIDTH+_x]=_wpC;')
    expect(cpp).not.toContain('_sampleFrame(')
  })

  it('falls back to p1 without interpolating an unknown persisted group', () => {
    const injectedGroup = '*/ invalid firmware text /*'
    const src = node('sym-frame-source', 'GradientFrame', 'pattern', {})
    const symmetry = node('symmetry', 'TileSymmetry', 'composite', { group: injectedGroup })
    const cpp = generateCpp([src, symmetry, outputNode], [
      edge('sym-frame-in', src.id, symmetry.id, 'frame', 'frame'),
      edge('sym-frame-out', symmetry.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning: true })
    expect(cpp).toContain('/* Symmetry: p1 */')
    expect(cpp).toContain('_wallpaperSourceQ8(_x,_y,0,_wpK,_wpCo,_wpSi,_wpOx,_wpOy,_sx,_sy)')
    expect(cpp).not.toContain(injectedGroup)
  })
})

describe('Pattern node expansion - Phase 6 Fourier Epicycles codegen', () => {
  function generateEpicycles(properties: Record<string, unknown>, extra: StudioNode[] = [], extraEdges: StudioEdge[] = []) {
    const fe = node('fe', 'FourierEpicycles', 'pattern', properties)
    return generateCpp([...extra, fe, outputNode], [...extraEdges, edge('fe-out', fe.id, outputNode.id, 'frame', 'frame')])
  }
  function bakedTable(cpp: string): number[][] {
    const body = cpp.match(/static const uint16_t _fe_fe\[\d+\]\[3\] PROGMEM = \{(.*)\};/)
    expect(body).not.toBeNull()
    return [...body![1].matchAll(/\{(\d+),(\d+),(\d+)\}/g)].map((row) => row.slice(1).map(Number))
  }

  it('fades the trail by a half-life on the clock, before the pen draws', () => {
    const cpp = generateEpicycles({ persistence: 0.4 })
    expect(cpp).toContain('_trail_fe')
    expect(cpp).toContain('constrain((double)(0.4), 0.0, 1.0)')
    expect(cpp).toContain('fadeToBlackBy(_fe_fetrail, NUM_LEDS, _by);')
    expect(cpp.indexOf('fadeToBlackBy(_fe_fetrail')).toBeLessThan(cpp.indexOf('_feTrail(_fe_fetrail,'))
    expect(cpp).not.toMatch(/_feTrail\([^)]*0\.4/)
  })

  it.each(['heart', 'star', 'square', 'infinity', 'lissajous', 'rose', 'circle'])('bakes the %s coefficients the preview uses', (outline) => {
    // An unwired Harmonics sizes the table itself (fourierTableSize).
    const cpp = generateEpicycles({ outline, harmonics: 24 })
    const terms = fourierTableQ(fourierTable(outline, '', 24))
    expect(cpp).toContain(`/* Fourier Epicycles: ${outline}, ${terms.length} terms */`)
    const table = bakedTable(cpp)
    expect(table).toHaveLength(terms.length)
    table.forEach(([frequency, amplitude, phase], i) => {
      expect(frequency).toBe(terms[i].frequency & 0xffff)
      expect(amplitude).toBe(terms[i].amplitude)
      expect(phase).toBe(terms[i].phase)
    })
    expect(cpp.match(/static void _fePen\(/g)).toHaveLength(1)
  })

  it('bakes custom points as numbers and falls back to the circle without echoing bad text', () => {
    const custom = generateEpicycles({ outline: 'custom', customPoints: '0,0.9 0.8,-0.6 -0.8,-0.6' })
    expect(bakedTable(custom)).toHaveLength(fourierTable('custom', '0,0.9 0.8,-0.6 -0.8,-0.6', 32).length)
    const injected = '*/ } firmware(); /*'
    const fallback = generateEpicycles({ outline: 'custom', customPoints: injected })
    expect(fallback).not.toContain(injected)
    expect(fallback).toContain('/* Fourier Epicycles: custom, 1 terms */')
    expect(generateEpicycles({ outline: '*/ evil /*' })).toContain('/* Fourier Epicycles: heart,')
  })

  it('draws the circles and pen only when asked', () => {
    const both = generateEpicycles({ outline: 'heart' })
    // The flat-row flag (a matrix here) specialises out of the call.
    expect(both).toContain('_fePen(_fe_fe, 9, _hw, _hfr, _turn, _ext, _cx, _cy, buf_fe, WIDTH, HEIGHT, _col, &_penX, &_penY);')
    expect(both).toContain('_feDisc(buf_fe,WIDTH,HEIGHT,_penX,_penY,_rad8+128,_col,false);')
    const neither = generateEpicycles({ outline: 'heart', showCircles: false, showPen: false })
    expect(neither).toContain('_fePen(_fe_fe, 9, _hw, _hfr, _turn, _ext, _cx, _cy, 0, WIDTH, HEIGHT, _col, &_penX, &_penY);')
    expect(neither).not.toContain('_rad8+128,_col,false);')
  })

  it('reads wired knobs each frame and keeps the trail in its own state', () => {
    const lfo = node('lfo', 'Function', 'math', { fn: 'sin' })
    const cpp = generateEpicycles({ outline: 'star' }, [lfo], [edge('h', lfo.id, 'fe', 'result', 'harmonics')])
    expect(cpp).not.toContain('float _h=32;')
    expect(cpp).toMatch(/float _h=[^;]*lfo[^;]*;/)
    expect(cpp).toContain('static CRGB _fe_fetrail[NUM_LEDS];')
    expect(cpp).toContain('for(int _i=0;_i<NUM_LEDS;_i++) buf_fe[_i]+=_fe_fetrail[_i];')
  })
})

describe('Pattern node expansion - Phase 5 Turing Field and Reaction Diffusion codegen', () => {
  function generateTuring(properties: Record<string, unknown>, extra: StudioNode[] = [], extraEdges: StudioEdge[] = []) {
    const turing = node('turing', 'TuringField', 'field', properties)
    const map = node('turing-map', 'FieldToFrame', 'field', {})
    return generateCpp([...extra, turing, map, outputNode], [
      ...extraEdges,
      edge('turing-map-edge', turing.id, map.id, 'field', 'field'),
      edge('turing-out-edge', map.id, outputNode.id, 'frame', 'frame'),
    ])
  }

  it('bakes the radii and runs the shared multi-scale step', () => {
    const cpp = generateTuring({ scales: 4, baseRadius: 1.5, seed: 21 })
    expect(cpp).toContain('/* Turing Field: radii 2,3,6,12 */')
    expect(cpp).toContain('static float _tf_turinga[NUM_LEDS], _tf_turingp[(WIDTH+1)*(HEIGHT+1)]; static const int _tf_turingr[4]={2,3,6,12};')
    expect(cpp).toContain('_worleyHash(_x+(int)_tf_turingepoch*31,_y-(int)_tf_turingepoch*17,21u)*2.0f-1.0f')
    expect(cpp).toContain('int _iters=fl::max(1,fl::min(4,(int)floorf(2)))*_psf_turing_steps;')
    expect(cpp).toContain('float _step=0.05;')
    expect(cpp).toContain('_turingStep(_tf_turinga,_tf_turingp,WIDTH,HEIGHT,_tf_turingr,4,_step);')
    expect(cpp).toContain('field_turing[_i]=constrain((_tf_turinga[_i]+1.0f)*0.5f,0.0f,1.0f);')
    expect(cpp.match(/static void _turingStep\(/g)).toHaveLength(1)
    expect(cpp.match(/float _worleyHash\(/g)).toHaveLength(1)
    expect(cpp).toContain('delta=d>0.000001f?amount:(d<-0.000001f?-amount:0.0f);')
  })

  it('restarts on a rising reset edge and reads wired knobs every frame', () => {
    const beat = node('beat', 'Button', 'input', {})
    const lfo = node('lfo', 'Function', 'math', { fn: 'sin' })
    const cpp = generateTuring({}, [beat, lfo], [
      edge('reset-edge', beat.id, 'turing', FIRST_BUTTON_HANDLE, 'reset'),
      edge('step-edge', lfo.id, 'turing', 'result', 'stepSize'),
    ])
    expect(cpp).toMatch(/bool _reset=[^;]+;\n\s+if\(_reset&&!_tf_turingprev\)\{ _tf_turingepoch\+\+; _tf_turinginit=false; \} _tf_turingprev=_reset;/)
    expect(cpp).not.toContain('float _step=constrain(0.05,')
  })

  it('emits the helper once for two Turing Fields', () => {
    const a = node('ta', 'TuringField', 'field', { scales: 2 })
    const b = node('tb', 'TuringField', 'field', { scales: 5, baseRadius: 8 })
    const mix = node('mix', 'FieldMath', 'field', { fieldOp: 'max' })
    const map = node('map', 'FieldToFrame', 'field', {})
    const cpp = generateCpp([a, b, mix, map, outputNode], [
      edge('a-mix', a.id, mix.id, 'field', 'a'), edge('b-mix', b.id, mix.id, 'field', 'b'),
      edge('mix-map', mix.id, map.id, 'field', 'field'), edge('map-out', map.id, outputNode.id, 'frame', 'frame'),
    ])
    expect(cpp).toContain('static const int _tf_tar[2]={1,2};')
    expect(cpp).toContain('static const int _tf_tbr[5]={8,16,32,64,128};')
    expect(cpp.match(/static void _turingStep\(/g)).toHaveLength(1)
  })

  function generateRd(properties: Record<string, unknown>, fieldWired = false, feedWired = false) {
    const rd = node('rd', 'ReactionDiffusion', 'pattern', properties)
    const nodes = [rd, outputNode]
    const edges = [edge('rd-out', rd.id, outputNode.id, 'frame', 'frame')]
    if (fieldWired) {
      const map = node('rd-map', 'FieldToFrame', 'field', {})
      const blend = node('rd-blend', 'Blend', 'composite', {})
      nodes.push(map, blend)
      edges.splice(0, 1,
        edge('rd-blend-a', rd.id, blend.id, 'frame', 'a'),
        edge('rd-map-in', rd.id, map.id, 'field', 'field'),
        edge('rd-blend-b', map.id, blend.id, 'frame', 'b'),
        edge('rd-blend-out', blend.id, outputNode.id, 'frame', 'frame'))
    }
    if (feedWired) {
      const lfo = node('rd-lfo', 'Function', 'math', { fn: 'sin' })
      nodes.push(lfo)
      edges.push(edge('rd-feed', lfo.id, rd.id, 'result', 'feed'))
    }
    return generateCpp(nodes, edges)
  }

  it('keeps V in the Field output buffer instead of a fourth static array', () => {
    const cpp = generateRd({ feed: 0.055, kill: 0.062, palette: 'ocean' }, true)
    expect(cpp).toContain('float field_rd[NUM_LEDS];')
    expect(cpp).toContain('static float _u_rd[NUM_LEDS], _un_rd[NUM_LEDS], _vn_rd[NUM_LEDS]; static bool _rd_rd = false;')
    expect(cpp).not.toContain('_v_rd')
    expect(cpp).toContain('::memcpy(field_rd,_vn_rd,NUM_LEDS*sizeof(float));')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean,(uint8_t)(field_rd[_i]*255), 255, LINEARBLEND_NOWRAP)')
    // Field → Frame reads the same buffer the simulation steps.
    expect(cpp.match(/field_rd\[/g)!.length).toBeGreaterThan(8)
  })

  it('keeps V pass-local when several output shapes share one field buffer', () => {
    const rd = node('rd', 'ReactionDiffusion', 'pattern', { palette: 'ocean' })
    const strip = node('strip', 'MatrixOutput', 'output', { form: 'strip', ledCount: 60, dataPin: 5 })
    const matrix = node('matrix', 'MatrixOutput', 'output', { form: 'matrix', width: 16, height: 16, dataPin: 6 })
    const cpp = generateCpp([rd, strip, matrix], [
      edge('strip-feed', rd.id, strip.id, 'frame', 'frame'),
      edge('matrix-feed', rd.id, matrix.id, 'frame', 'frame'),
    ])
    // V is the field buffer itself, a static of each pass.
    expect(cpp).toContain('static float field_rd[RENDER_LEDS];')
    expect(cpp).toContain('static float _u_rd[RENDER_LEDS], _un_rd[RENDER_LEDS], _vn_rd[RENDER_LEDS];')
    expect(cpp).toContain('::memcpy(field_rd,_vn_rd,RENDER_LEDS*sizeof(float));')
    expect(cpp).not.toMatch(/^float field_rd\[NUM_LEDS\];/m)
  })

  it.each([
    ['spots', '0.025f', '0.06f'],
    ['stripes', '0.02f', '0.05f'],
    ['worms', '0.022f', '0.053f'],
    ['coral', '0.04f', '0.0625f'],
    ['mitosis', '0.028f', '0.062f'],
  ])('bakes the %s preset and ignores a wired feed', (rdPreset, feed, kill) => {
    const cpp = generateRd({ rdPreset, feed: 0.01, kill: 0.01 }, false, true)
    expect(cpp).toContain(`float _f=${feed}, _k=${kill};`)
  })

  it('reads feed and kill, wires included, for the custom preset', () => {
    const cpp = generateRd({ rdPreset: 'custom', feed: 0.055, kill: 0.062 }, false, true)
    expect(cpp).toMatch(/float _f=[^,]*_lfo[^,]*, _k=0\.062;/)
    expect(generateRd({ rdPreset: '*/ injected /*', feed: 0.055, kill: 0.062 })).toContain('float _f=0.055, _k=0.062;')
  })
})

describe('Pattern node expansion - Phase 4 Truchet codegen', () => {
  // These read the ids the emitter bakes, so they read its text before
  // pruning: in a finished sketch a fixed id folds into the helper it selects.
  function generateTruchet(lattice: string, motif: string, deferPruning = false) {
    const truchet = node('truchet', 'Truchet', 'field', {
      lattice, motif, cells: 3.5, lineWidth: 0.12, scroll: 0.4, rotation: 22, seed: 17,
    })
    const map = node('truchet-map', 'FieldToFrame', 'field', {})
    return generateCpp([truchet, map, outputNode], [
      edge('truchet-map-edge', truchet.id, map.id, 'field', 'field'),
      edge('truchet-out-edge', map.id, outputNode.id, 'frame', 'frame'),
    ], {}, { deferPruning })
  }

  it.each([
    ['square', 'arcs', 0, 0, '_squareCell'],
    ['square', 'diagonals', 0, 1, '_squareCell'],
    ['square', 'smith', 0, 2, '_squareCell'],
    ['square', 'tenPrint', 0, 4, '_squareCell'],
    ['hex', 'hexArcs', 1, 3, '_hexCell'],
  ])('bakes the %s/%s motif ids and shared distance helper', (lattice, motif, latticeId, motifId, finder) => {
    const cpp = generateTruchet(lattice, motif)
    expect(cpp).toContain(`/* Truchet: ${lattice}, ${motif} */`)
    expect(generateTruchet(lattice, motif, true)).toContain(`_truchetDistanceQ12(${latticeId},${motifId},_lx,_ly,_orientation)`)
    expect(cpp).toContain('uint32_t _bits=(uint32_t)(_a+(int)_tr_truchetepoch*31)')
    expect(cpp.match(/static int32_t _truchetDistanceQ12/g)).toHaveLength(1)
    // Only the selected lattice ships: the integer cell finder keeps one branch.
    expect(cpp.includes('RZ')).toBe(finder === '_hexCell')
    expect(cpp).not.toContain('_LatticeCell')
  })

  it('falls back without interpolating an unknown motif into firmware', () => {
    const injected = '*/ firmware text /*'
    const cpp = generateTruchet('square', injected)
    expect(cpp).toContain('/* Truchet: square, arcs */')
    expect(cpp).not.toContain(injected)
  })
})

describe('Pattern node expansion — Phase 1 Slice Tiling codegen', () => {
  const generateSlice = (lattice: string) => {
    const slice = node(`slice-${lattice}`, 'SliceTiling', 'field', {
      lattice, depth: 3, symmetry: 'dihedral', preset: 'checker',
      cells: 2, rotation: 10, spin: 15, warp: 0.25, morph: 0.4, edge: 0.05,
    })
    const f2f = node(`slice-map-${lattice}`, 'FieldToFrame', 'field', {})
    return generateCpp([slice, f2f, outputNode], [
      edge(`slice-field-${lattice}`, slice.id, f2f.id, 'field', 'field'),
      edge(`slice-frame-${lattice}`, f2f.id, outputNode.id, 'frame', 'frame'),
    ])
  }

  it.each([
    ['hex', '_hexCell'],
    ['square', '_squareCell'],
    ['triangle', '_triCell'],
  ])('emits the shared helper and selected %s finder', (lattice, finder) => {
    const cpp = generateSlice(lattice)
    expect(cpp).toContain(`/* SliceTiling: ${lattice}, depth 3 */`)
    expect(cpp).toContain(`${finder}(_rx,_ry)`)
    // Only the selected lattice's cell finder ships.
    for (const candidate of ['_squareCell', '_hexCell', '_triCell']) {
      expect(cpp.split(`static inline _LatticeCell ${candidate}(`).length - 1).toBe(candidate === finder ? 1 : 0)
    }
    expect(cpp).toContain('constrain(0.5f+0.3f*_warp,0.2f,0.8f)')
    expect(cpp).toContain('const float _sector=6.283185307180f/_sides')
  })

  it('bakes preset bits into fixed byte arrays and never emits pattern text', () => {
    const cpp = generateSlice('hex')
    const pattern = resolveSlicePattern('checker', 3, '', '')
    const literal = (bytes: Uint8Array) => Array.from({ length: 8 }, (_, i) => `0x${(bytes[i] ?? 0).toString(16).padStart(2, '0')}`).join(',')
    expect(cpp).toContain(`static const uint8_t _bits_slice_hex[8] PROGMEM={${literal(pattern.bits)}};`)
    expect(cpp).toContain(`static const uint8_t _bitsB_slice_hex[8] PROGMEM={${literal(pattern.bitsB)}};`)
    expect(cpp).not.toContain('checker')
  })

  it('writes the Cell output into its own buffer only while a wire reads it', () => {
    const build = (wireCell: boolean) => {
      const slice = node('slice-cell', 'SliceTiling', 'field', { lattice: 'triangle', depth: 1, preset: 'checker', seed: 42 })
      const mix = node('slice-cell-mix', 'FieldMath', 'field', { fieldOp: 'multiply' })
      const f2f = node('slice-cell-map', 'FieldToFrame', 'field', {})
      return generateCpp([slice, mix, f2f, outputNode], [
        edge('slice-cell-a', slice.id, mix.id, 'field', 'a'),
        ...(wireCell ? [edge('slice-cell-b', slice.id, mix.id, 'cell', 'b')] : []),
        edge('slice-cell-mixed', mix.id, f2f.id, 'field', 'field'),
        edge('slice-cell-frame', f2f.id, outputNode.id, 'frame', 'frame'),
      ])
    }
    const wired = build(true)
    expect(wired).toContain('float field_slice_cell[NUM_LEDS];')
    expect(wired).toContain('float field_slice_cell_cell[NUM_LEDS];')
    expect(wired).toContain('field_slice_cell_cell[_y*WIDTH+_x]=_latticeCellValue(_cell.a,_cell.b,_cell.flipped,42u);')
    // Field Math reads the slice field on A and the Cell buffer on B.
    expect(wired).toContain('float _a=field_slice_cell[_i], _b=field_slice_cell_cell[_i];')
    expect(wired.match(/static inline float _latticeCellValue\(/g)).toHaveLength(1)

    const unwired = build(false)
    expect(unwired).not.toContain('field_slice_cell_cell')
    expect(unwired).not.toContain('_latticeCellValue(_cell')
  })

  it('turns invalid custom text into numeric all-solid bytes', () => {
    const slice = node('slice-custom', 'SliceTiling', 'field', {
      lattice: 'square', depth: 1, symmetry: 'rotational', preset: 'custom',
      bits: '*/ injected', bitsB: 'not-hex', cells: 1, rotation: 0, spin: 0,
      warp: 0, morph: 0, edge: 0,
    })
    const map = node('slice-custom-map', 'FieldToFrame', 'field', {})
    const cpp = generateCpp([slice, map, outputNode], [
      edge('slice-custom-field', slice.id, map.id, 'field', 'field'),
      edge('slice-custom-frame', map.id, outputNode.id, 'frame', 'frame'),
    ])
    expect(cpp).toContain('static const uint8_t _bits_slice_custom[8] PROGMEM={0x0f,0x00,0x00,0x00,0x00,0x00,0x00,0x00};')
    expect(cpp).not.toContain('injected')
    expect(cpp).not.toContain('not-hex')
  })
})

describe('Float Field — Phase 3 codegen', () => {
  const tail = (srcId: string) => {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    return {
      nodes: [f2f, outputNode],
      edges: [edge('zf', srcId, 'f2f', 'field', 'field'), edge('zo', 'f2f', 'out', 'frame', 'frame')],
    }
  }

  it('Field Transform emits a time-driven turn sampling the source field', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'x' })
    const fr = node('fr', 'FieldTransform', 'composite', { angle: 0, spin: 45 })
    const t = tail('fr')
    const cpp = generateCpp([src, fr, ...t.nodes], [
      edge('e1', 'src', 'fr', 'field', 'field'),
      ...t.edges,
    ])
    expect(cpp).toContain('/* Field Transform: clamp, bilinear */')
    expect(cpp).toContain('float _ftSpin=45;')     // spin baked in, integrated into _phase_fr
    expect(cpp).toContain('float t = (float)((millis())')   // needsT triggered
    expect(cpp).toContain('field_fr[_i]=_val;')
  })

  it('Field Transform bakes fixed tile counts and averages the pixels each copy squeezes', () => {
    const src = node('src', 'FieldFormula', 'pattern', { formula: 'x' })
    const ft = node('ft', 'FieldTransform', 'composite', { tilesX: 3, tilesY: 2, edgeMode: 'wrap' })
    const t = tail('ft')
    const cpp = generateCpp([src, ft, ...t.nodes], [
      edge('e1', 'src', 'ft', 'field', 'field'),
      ...t.edges,
    ])
    expect(cpp).toContain('/* Field Transform: wrap, bilinear */')
    expect(cpp).toContain('float _ftTx=constrain((int)floorf((3)+0.5f),1,8),_ftTy=constrain((int)floorf((2)+0.5f),1,8);')
    expect(cpp).toContain('int _ftN=3;')
    expect(cpp).toContain('field_ft[_i]=_sum/(float)(_ftN*_ftN);')
  })
})

describe('Geometry Field codegen', () => {
  const tail = (srcId: string) => {
    const f2f = node('f2f', 'FieldToFrame', 'pattern', {})
    return {
      nodes: [f2f, outputNode],
      edges: [edge('zf', srcId, 'f2f', 'field', 'field'), edge('zo', 'f2f', 'out', 'frame', 'frame')],
    }
  }

  /*
   * One block per formulaType is still chosen at generation time — the variant
   * is a property and there is nothing to branch on at runtime. What is no
   * longer baked is the knobs: they are property inputs, so each is hoisted to
   * a float local once per frame. An unwired one still folds to its literal in
   * the local's initialiser, so an untouched node compiles to what it always
   * did; the test below wires one and checks it reads the upstream instead.
   */
  it('emits a dedicated block per formulaType, with its knobs as frame locals', () => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType: 'fibonacciSpiral', turns: 4, speed: 0.5 })
    const t = tail('ff')
    const cpp = generateCpp([ff, ...t.nodes], t.edges)
    expect(cpp).toContain('float field_ff[NUM_LEDS];')
    expect(cpp).toContain('/* Geometry Field: fibonacciSpiral */')
    expect(cpp).toContain('float _turns=fmaxf(1.0f,4);')
    expect(cpp).toContain('field_ff[_y*WIDTH+_x]=constrain(1.0f-_delta/_bw,0.0f,1.0f);}}')
    expect(cpp).toContain('float t = (float)((millis())')   // needsT triggered
  })

  it('draws the spiral for a formulaType it does not know, as the preview does', () => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType: 'rose', speed: 0 })
    const t = tail('ff')
    const cpp = generateCpp([ff, ...t.nodes], t.edges)
    expect(cpp).toContain('/* Geometry Field: fibonacciSpiral */')
    expect(cpp).not.toContain('_atan2_16(')
  })

  it('reads a wired knob from the graph rather than baking the slider', () => {
    // The point of the property inputs: preview and firmware both follow the
    // wire. A baked literal here would be the parity break the registry's own
    // comment warns about — the preview moving while the board does not.
    const wave = node('w', 'Wave', 'signal', { amplitude: 1, frequency: 1, phase: 0 })
    const ff = node('ff', 'GeometryField', 'field', { formulaType: 'fibonacciSpiral', turns: 4 })
    const t = tail('ff')
    const cpp = generateCpp([wave, ff, ...t.nodes],
      [edge('wt', 'w', 'ff', 'result', 'turns'), ...t.edges])
    expect(cpp).toContain('float _turns=fmaxf(1.0f,(isfinite(n_w_result) ? n_w_result : 0.0f));')
    expect(cpp).not.toContain('fmaxf(1.0f,4)')
  })

  it('fibonacciSpiral derives the angular period from turns', () => {
    const ff = node('ff', 'GeometryField', 'field', {
      formulaType: 'fibonacciSpiral', turns: 4, tightness: 0.15, bandWidth: 0.25, speed: 0,
    })
    const t = tail('ff')
    const cpp = generateCpp([ff, ...t.nodes], t.edges)
    expect(cpp).toContain('/* Geometry Field: fibonacciSpiral */')
    // period = 2π/turns, now divided once a frame rather than at generation.
    expect(cpp).toContain('float _turns=fmaxf(1.0f,4);')
    expect(cpp).toContain('float _period=6.2831853f/_turns;')
    expect(cpp).toContain('fmodf(_ang+_rot-_phaseAtR,_period)')
  })

  it('goldenTiling hoists density and phase', () => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType: 'goldenTiling', density: 20, phase: 0.25, speed: 0 })
    const t = tail('ff')
    const cpp = generateCpp([ff, ...t.nodes], t.edges)
    expect(cpp).toContain('/* Geometry Field: goldenTiling */')
    expect(cpp).toContain('float _dens=fmaxf(1.0f,20),_phase=0.25;')
    expect(cpp).toContain('_r*_dens+_rot+_phase')
  })

  it('lissajousField bakes the sample count and hoists the frequencies', () => {
    const ff = node('ff', 'GeometryField', 'field', { formulaType: 'lissajousField', freqA: 5, freqB: 4, thickness: 0.1, speed: 0 })
    const t = tail('ff')
    const cpp = generateCpp([ff, ...t.nodes], t.edges)
    expect(cpp).toContain('/* Geometry Field: lissajousField */')
    expect(cpp).toContain('for(int _s=0;_s<48;_s++)')
    expect(cpp).toContain('float _fa=fmaxf(1.0f,5),_fb=fmaxf(1.0f,4);')
    expect(cpp).toContain('sinf(_fa*_sp+_rot),_ly=sinf(_fb*_sp)')
  })

  it('FormulaPattern referencing PHI emits the golden-ratio #define', () => {
    const cf = node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x*PHI)' })
    const cpp = generateCpp([cf, outputNode], [edge('e1', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('#define PHI 1.618033988749895f')
  })

  it('a formula without PHI does not emit the define', () => {
    const cf = node('cf', 'FormulaPattern', 'pattern', { formula: 'sin(x)' })
    const cpp = generateCpp([cf, outputNode], [edge('e1', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('#define PHI')
  })
})

describe('generateCpp — RadialBurst', () => {
  it('uses the Rings port as live ring density', () => {
    const density = node('density', 'Random', 'signal', { min: 2, max: 12 })
    const radial = node('radial', 'RadialBurst', 'pattern', {})
    const cpp = generateCpp([density, radial, outputNode], [
      edge('densityEdge', 'density', 'radial', 'value', 'rings'),
      edge('outEdge', 'radial', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('_rings=fl::max(1.0f,fl::min(32.0f,(isfinite(n_density_value) ? n_density_value : 0.0f)))')
    expect(cpp).toContain('_rbK=(int32_t)(_rings*128.0f)')
  })
})

// Mirror's Radial fold, which was the Kaleidoscope node.
describe('generateCpp — Mirror radial', () => {
  const src = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
  const gen = (props: Record<string, unknown> = {}, extra: StudioNode[] = [], extraEdges: StudioEdge[] = []) => {
    const kal = node('kal', 'Mirror', 'composite', { mirrorMode: 'radial', ...props })
    return generateCpp([src, kal, ...extra, outputNode], [
      edge('e1', 'sc', 'kal', 'frame', 'frame'),
      edge('e2', 'kal', 'out', 'frame', 'frame'),
      ...extraEdges,
    ])
  }

  // Regression guard: this case used to be a stub that copied the input frame
  // straight through, so the effect worked in the preview and silently
  // vanished on hardware.
  it('samples the source through the wedge fold instead of copying it through', () => {
    const cpp = gen({ segments: 6 })
    // A fold of a solid colour draws the same pixels every frame, so it is
    // drawn once into a buffer of its own (frameInvariance.ts).
    expect(cpp).toContain('static bool _drawn_kal = false;')
    expect(cpp).toContain('CRGB buf_kal[NUM_LEDS];   // keeps its pixels between frames')
    expect(cpp).toContain('buf_kal[_y*WIDTH+_x]=_kSrc<0?CRGB::Black:buf_sc[_kSrc];')
    expect(cpp).not.toContain('::memmove(buf_kal, buf_sc')
    expect(cpp).not.toContain('mirror logic to apply')
  })

  // The fold, centre and rounding are the integer kernel the evaluator
  // runs too (shared/integerPatterns.ts; native parity in
  // integerPatternsNativeParity.test.ts).
  it('folds through the shared integer kernel and angle helper', () => {
    const cpp = gen({ segments: 6 })
    // The canvas is known here, so the column swap folds away.
    expect(cpp).toContain('int32_t _kdx=2*(_x)-_kW0,_kdy=2*(_y)-_kH0;')
    expect(cpp).toContain('int32_t _ka=(int32_t)(_atan2_16(_kdy,_kdx)%_kW); if(_ka>_kW/2) _ka=_kW-_ka;')
    expect(cpp).toContain('static uint16_t _atan2_16(int32_t y, int32_t x)')
    expect(cpp).not.toMatch(/atan2f|cosf|sinf/)
  })

  // Unturned, the block is the Kaleidoscope's: no turn, no clock.
  it('emits no turn while Rotation and Spin are unwired and at 0', () => {
    const cpp = gen({ segments: 6, rotation: 0, spin: 0 })
    expect(cpp).not.toContain('_kT')
    expect(cpp).not.toContain('_phase_kal')
  })

  it('turns the fold by a fixed Rotation without a clock, so it still draws once', () => {
    const cpp = gen({ segments: 6, rotation: 45 })
    expect(cpp).toContain('uint16_t _kT=(uint16_t)(int32_t)(fmodf(45.0f+0.0f,360.0f)*65536.0f/360.0f);')
    expect(cpp).toContain('int32_t _ka=(int32_t)((uint16_t)(_atan2_16(_kdy,_kdx)-_kT)%_kW);')
    expect(cpp).not.toContain('_phase_kal')
    expect(cpp).toContain('static bool _drawn_kal = false;')
  })

  it('keeps the fold turning on the speed clock with Spin, as Tile Symmetry does', () => {
    const cpp = gen({ segments: 6, spin: 30 })
    expect(cpp).toContain('float _spin=30.0f;')
    expect(cpp).toContain('static float _phase_kal = 0.0f, _phase_kalT = -1.0f;')
    expect(cpp).toContain('fmodf(0.0f+_phase_kal,360.0f)')
    expect(cpp).not.toContain('_drawn_kal')
  })

  it('turns from a wired Rotation', () => {
    const turn = node('turn', 'Random', 'signal', { min: 0, max: 90 })
    const cpp = gen({ segments: 6 }, [turn], [edge('e3', 'turn', 'kal', 'value', 'rotation')])
    expect(cpp).toContain('fmodf(constrain((isfinite(n_turn_value) ? n_turn_value : 0.0f),-180.0f,180.0f)+0.0f,360.0f)')
  })

  // Radial has no glow; a saved glow stays off rather than reading a partner.
  it('ignores the glow fields', () => {
    expect(gen({ segments: 6, glow: true, glowAmount: 1 })).not.toContain('qadd8')
  })

  it('bakes an unwired segments property and clamps it to the evaluator range of 2-16', () => {
    expect(gen({ segments: 8 })).toContain('int32_t _kW=(int32_t)(65536.0f/constrain((float)(8),2.0f,16.0f));')
    expect(gen({ segments: 1 })).toContain('constrain((float)(1),2.0f,16.0f)')
  })

  it('recomputes the wedge angle from a wired segments input', () => {
    const seg = node('seg', 'Random', 'signal', { min: 3, max: 9 })
    const cpp = gen({ segments: 6 }, [seg], [edge('e3', 'seg', 'kal', 'value', 'segments')])
    expect(cpp).toContain('int32_t _kW=(int32_t)(65536.0f/constrain((float)((isfinite(n_seg_value) ? n_seg_value : 0.0f)),2.0f,16.0f));')
  })

  it('renders black when nothing is wired into the frame input', () => {
    const kal = node('kal', 'Mirror', 'composite', { mirrorMode: 'radial', segments: 6 })
    const cpp = generateCpp([kal, outputNode], [edge('e', 'kal', 'out', 'frame', 'frame')])
    expect(cpp).toContain('fill_solid(buf_kal, NUM_LEDS, CRGB::Black); // Mirror: no input')
  })
})

describe('generateCpp — Particles modes', () => {
  const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8 })
  const gen = (mode: string, props: Record<string, unknown> = {}) => {
    const pn = node('pp', 'Particles', 'pattern', { particleType: mode, rate: 0.5, ...props })
    return generateCpp([pn, out], [edge('e', 'pp', 'out', 'frame', 'frame')])
  }

  for (const m of [
    'fountain', 'drops', 'fireworks', 'sparkle', 'comet', 'snow',
    'rain', 'embers', 'bubbles', 'vortex', 'fireflies',
    'meteor', 'tornado', 'pinwheel', 'bounce', 'chase', 'waterfall',
  ]) {
    it(`emits a real fixed-pool engine for "${m}"`, () => {
      const cpp = gen(m)
      expect(cpp).toContain(`// Particles: ${m}`)
      expect(cpp).toContain('_PN=')
      // Colour comes from life at render time; the pool keeps none.
      expect(cpp).not.toContain('_pa_ppr[')
      expect(cpp).not.toContain('_pc=')
      // Rate is declared only where a spawn reads it, as the chance tried in
      // each whole frame owed or, for a spawn count, as itself.
      expect(cpp.includes('float _rate='), m).toBe(particleModeUsesRate(m))
      // Every mode steps on the 60ths of a second since its last frame.
      expect(cpp).toContain('float _pf_pp = _pf_ppT < 0.0f ? 1.0f :')
      // additive render of every live particle at its life brightness
      expect(cpp).toContain('float _k=fl::min(1.0f,_pa_ppl[i]), _sx=_pa_ppx[i], _sy=_pa_ppy[i];')
      expect(cpp).toContain('float _cov=constrain(')
      expect(cpp).toContain('buf_pp[_y*WIDTH+_x]+=_add;')
    })
  }

  // A save from before `swarm`, `orbit` or `confetti` was removed must still
  // build: only a known mode's branch closes the update loop.
  it.each(['swarm', 'orbit', 'confetti'])('runs the removed mode %s as fountain with balanced braces', (mode) => {
    const cpp = gen(mode)
    expect(cpp).toContain('// Particles: fountain')
    expect(cpp.split('{').length).toBe(cpp.split('}').length)
  })

  it('particles render from float centres instead of rounded integer pixels', () => {
    const cpp = gen('fountain')
    expect(cpp).not.toContain('int X=(int)(_pa_ppx[i]+0.5f), Y=(int)(_pa_ppy[i]+0.5f);')
    expect(cpp).toContain('float _dx=(_x+0.5f)-_sx,_dy=(_y+0.5f)-_sy;')
  })

  it('fireworks bursts without a per-particle colour', () => {
    // A burst once drew a random CHSV hue per particle that nothing read.
    expect(gen('fireworks')).not.toContain('CHSV(')
    expect(gen('fireworks')).toContain('int _n=14+random8()/32;')
  })

  it('comet is time-driven (needs t), laying each dot owed at its own moment', () => {
    const cpp = gen('comet')
    expect(cpp).toContain('float t = (float)((millis())')
    expect(cpp).toContain('for(int _age=_ps_pp_dots-1;_age>=0;_age--){ float _at=t-_age/60.0f;')
    expect(cpp).toContain('sin(_at*0.9f)')
    expect(cpp).toContain('_pa_ppl[i]=powf(_paLife,_age+1.0f);')
    // It fades its dots before laying new ones, so it has no update loop.
    expect(cpp).not.toContain('for(int i=0;i<_PN;i++){ if(_pa_ppl[i]<=0.04f) continue;\n')
  })

  it('scales velocities by the frames passed and keeps drag and decay over them', () => {
    const fountain = gen('fountain')
    // A spawn's chance is tried once in each whole frame owed, and one tried
    // for a later frame starts with the life the frames before it took.
    expect(fountain).toContain('for(int _try=0;_try<_ps_pp_dots;_try++) if(random8()<(int)(_rate*256.0f))')
    expect(fountain).toContain('_pa_ppl[i]=powf(_paLife,(float)(_ps_pp_dots-_try)-_pf_pp); break;')
    expect(fountain).toContain('_pa_ppx[i]+=_pa_ppvx[i]*_pf_pp; _pa_ppy[i]+=_pa_ppvy[i]*_pf_pp; _pa_ppvy[i]+=0.02f*_paGrav*_pf_pp; _pa_ppl[i]*=_paKeep;')
    expect(fountain).toContain('float _paKeep=powf(0.92,_pf_pp);')
    const fireworks = gen('fireworks')
    expect(fireworks).toContain('float _paDrag=powf(0.965f,_pf_pp);')
    expect(fireworks).toContain('for(int _try=0;_try<_ps_pp_dots;_try++) if(random8()<(int)(_rate*0.12f*256.0f))')
    expect(fireworks).toContain('float _paKeep=powf(0.92*0.985f,_pf_pp);')
    // Bubbles never decay, so a late spawn starts whole.
    expect(gen('bubbles')).not.toContain('_paLife')
    expect(gen('chase')).toContain('_pa_ppvx[i]=_pa_ppvx[i]*_paDrag+dx/d*0.025f*_pf_pp;')
    expect(gen('pinwheel')).toContain('float _paTurn=0.035f*_pf_pp;')
    // A mode that never reads Decay declares no keep.
    expect(gen('bounce')).not.toContain('_paKeep')
  })

  it('time-driven displays emit the shared animation clock', () => {
    for (const mode of ['embers', 'bubbles', 'fireflies', 'meteor', 'tornado', 'chase']) {
      expect(gen(mode)).toContain('float t = (float)((millis())')
    }
  })

  it('count sets the fixed-population pool size for fireflies and bounce', () => {
    expect(gen('fireflies', { count: 15 })).toContain('_target=15')
    expect(gen('bounce', { count: 7 })).toContain('_target=7')
  })

  it("spread widens/narrows a width-spawning mode's spawn area", () => {
    // The knob is a per-frame local now that it can carry a wire, so the value
    // is in the local's initialiser and the spawn scales by the local.
    const fountain = gen('fountain', { spread: 0.5 })
    expect(fountain).toContain('float _paSpread=0.5')
    expect(fountain).toContain('WIDTH*0.5f+(random8()/255.0f-0.5f)*WIDTH*_paSpread')
    const waterfall = gen('waterfall', { spread: 2 })
    expect(waterfall).toContain('float _paSpread=2.0f')
    expect(waterfall).toContain('(random8()/255.0f-0.5f)*0.3f*WIDTH*_paSpread')
  })

  it("gravity and bounce scale a mode's built-in accel/restitution constants", () => {
    const cpp = gen('drops', { gravity: 2, bounce: 0.5 })
    expect(cpp).toContain('float _paGrav=2.0f')
    expect(cpp).toContain('float _paBounce=0.5')
    expect(cpp).toContain('0.045f*_paGrav')
    expect(cpp).toContain('-0.55f*_paBounce')
  })

  it('declares a spawn knob only in the modes that read it', () => {
    // Every mode carrying every local costs an unused-variable warning apiece,
    // so the emitter derives which to declare from the lines it just produced.
    for (const knob of ['_paSpread', '_paGrav', '_paBounce']) {
      const cpp = gen('vortex')
      expect(cpp.includes(`float ${knob}=`), `vortex ${knob}`).toBe(false)
      expect(cpp.includes(knob), `vortex ${knob}`).toBe(false)
    }
    expect(gen('snow')).toContain('float _paSpread=')
    // Snow drifts rather than falling under gravity, so it reads neither.
    expect(gen('snow')).not.toContain('float _paGrav=')
  })

  it('keeps a wired Particles knob inside its declared domain', () => {
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp(
      [lfo, node('pp', 'Particles', 'pattern', { particleType: 'drops' }), out],
      [
        edge('e-g', 'lfo', 'pp', 'value', 'gravity'),
        edge('e-s', 'lfo', 'pp', 'value', 'size'),
        edge('e-f', 'pp', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('float _paGrav=constrain((isfinite(n_lfo_value) ? n_lfo_value : 0.0f),0.0f,3.0f)')
    // On a panel this small the radius is the 0.5 floor whatever the size.
    expect(cpp).toContain('float _paR=0.5f;')
  })

  it('size scales the rendered particle radius (visible on a larger matrix)', () => {
    const out32 = node('out', 'MatrixOutput', 'output', { width: 32, height: 32 })
    const cppSmall = generateCpp(
      [node('pp', 'Particles', 'pattern', { particleType: 'fountain', size: 1 }), out32],
      [edge('e', 'pp', 'out', 'frame', 'frame')],
    )
    const cppBig = generateCpp(
      [node('pp', 'Particles', 'pattern', { particleType: 'fountain', size: 2 }), out32],
      [edge('e', 'pp', 'out', 'frame', 'frame')],
    )
    // The panel's own radius is still folded — no wire can change WIDTH or
    // HEIGHT — and only the size scale is live, so the difference between the
    // two shows up in the local's initialiser rather than at every use.
    expect(cppSmall).toContain('float _paR=fmaxf(0.5f, 1.0f*1.0f)')
    expect(cppBig).toContain('float _paR=fmaxf(0.5f, 1.0f*2.0f)')
    expect(cppSmall).toContain('floorf(_sx-_paR-1.0f)')
  })
})

describe('Formula Points codegen', () => {
  const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8 })
  const gen = (formulaType: string, props: Record<string, unknown> = {}) => {
    const fp = node('fp', 'FormulaPoints', 'pattern', { formulaType, ...props })
    return generateCpp([fp, out], [edge('e', 'fp', 'out', 'frame', 'frame')])
  }

  for (const v of ['phyllotaxis', 'lissajousPath', 'rosePath', 'logisticMap', 'attractor']) {
    it(`emits a dedicated block for "${v}", baked at generation time`, () => {
      const cpp = gen(v)
      expect(cpp).toContain(`// Formula Points: ${v}`)
      expect(cpp).toContain('int32_t _ex=(int32_t)_px*256+128-_sx,_ey=(int32_t)_py*256+128-_sy;')
      expect(cpp).toContain('buf_fp[_py*WIDTH+_px]+=_add;')
    })
  }

  it('phyllotaxis is time-driven and bakes the golden angle', () => {
    const cpp = gen('phyllotaxis')
    expect(cpp).toContain('float t = (float)((millis())')
    expect(cpp).toContain('(uint32_t)_i*6408326u') // golden angle as a 16-bit angle in 1/256ths
  })

  it('logisticMap iterates on the clock and reads chaos through its port', () => {
    const cpp = gen('logisticMap', { chaos: 3.9 })
    // `count` iterations a 60th of a second, the fraction carried over.
    expect(cpp).toContain('float t = (float)((millis())')
    expect(cpp).toContain('float _ps_fp_itO = _ps_fp_itC + fmaxf(0.0f, (float)_fp_fpN) * _pf_fp;')
    expect(cpp).toContain('for(int _i=0;_i<_ps_fp_it-_fp_fpN;_i++) _fp_fpx=_r*_fp_fpx*(1.0f-_fp_fpx);')
    expect(cpp).toContain('for(int _i=fl::max(0,_fp_fpN-_ps_fp_it);_i<_fp_fpN;_i++){')
    // Unwired, the knob folds to its own literal and costs nothing; the
    // clamp that used to be applied here in TypeScript is emitted instead,
    // so it still holds when something is driving the port.
    expect(cpp).toContain('float _r=3.9;')
    expect(cpp).toContain('static float _fp_fpx=0.5f;')
  })

  it('logisticMap persists its running x as a static local', () => {
    const cpp = gen('logisticMap')
    expect(cpp).toContain('_fp_fpx=_r*_fp_fpx*(1.0f-_fp_fpx);')
  })

  it('attractor bakes the selected preset coefficients', () => {
    const classic = gen('attractor', { preset: 'classic' })
    expect(classic).toContain('// Formula Points: attractor (de Jong, classic)')
    expect(classic).toContain('sinf(1.4f*_fp_fpay)-cosf(-2.3f*_fp_fpax)')
    const web = gen('attractor', { preset: 'web' })
    expect(web).toContain('sinf(-0.827f*_fp_fpay)-cosf(-1.637f*_fp_fpax)')
    // Every iteration owed this frame is drawn, coloured by its place in a frame's run.
    expect(web).toContain('for(int _i=0;_i<_ps_fp_it;_i++){')
    expect(web).toContain('(uint8_t)(((float)(_i%_fp_fpN)/_fp_fpN)*255.0f)')
  })

  it('attractor and the trail variants fade the persistent buffer on the trail clock', () => {
    const cpp = gen('attractor', { trail: 0.53 })
    expect(cpp).toContain('float _fp_fpT=0.53;')
    expect(cpp).toContain('static double _trail_fpT = -1.0, _trail_fpOwed = 0.0, _trail_fpFrames = 0.0;')
    expect(cpp).toContain('fadeToBlackBy(buf_fp, NUM_LEDS, _by);')
    // The fade needs the clock even where nothing else in the variant does.
    expect(cpp).toMatch(/float t = /)
  })

  it('lissajousPath reads both frequencies through their ports and cycles hue with phase', () => {
    const cpp = gen('lissajousPath', { freqA: 5, freqB: 4 })
    expect(cpp).toContain('// Formula Points: lissajousPath')
    expect(cpp).toContain('sinf(fmaxf(1.0f, 5)*_phase), _cy=sinf(fmaxf(1.0f, 4)*_phase)')
    expect(cpp).toContain('_hue=fmodf(_phase/6.2831853f,1.0f)')
  })

  it('rosePath reads the petal count through its port', () => {
    const cpp = gen('rosePath', { petals: 7 })
    expect(cpp).toContain('float _rr=cosf(fmaxf(1.0f, 7)*_phase);')
  })

  it('unknown formulaType falls back to the phyllotaxis block', () => {
    const cpp = gen('bogus')
    expect(cpp).toContain('// Formula Points: phyllotaxis')
  })

  it('dotSize scales the rendered point radius (visible on a larger matrix)', () => {
    const out32 = node('out', 'MatrixOutput', 'output', { width: 32, height: 32 })
    const radius = (dotSize: number) => generateCpp(
      [node('fp', 'FormulaPoints', 'pattern', { formulaType: 'phyllotaxis', dotSize }), out32],
      [edge('e', 'fp', 'out', 'frame', 'frame')],
    )
    // The matrix is fixed at generation time so the base radius is still a
    // literal; only the knob scaling it is live, and the splat reads the one
    // local rather than a number baked into each coordinate.
    expect(radius(1)).toContain('int32_t _fp_fpR=(int32_t)(fmaxf(0.5f, 1.0f*fmaxf(0.1f, 1))*256.0f);')
    expect(radius(2)).toContain('int32_t _fp_fpR=(int32_t)(fmaxf(0.5f, 1.0f*fmaxf(0.1f, 2))*256.0f);')
    expect(radius(1)).toContain('_sr=_fp_fpR;')
  })

  /*
   * The point of the ports: a wired knob has to reach the firmware too.
   * Declaring the inputs while the generator went on baking the properties
   * would be the exact parity break propertyInputs forbids — the preview
   * would follow the wire and the device would not.
   */
  it('follows a wire into any of its knobs, not just the saved property', () => {
    const out8 = node('out', 'MatrixOutput', 'output', { width: 8, height: 8 })
    const wired = (port: string) => generateCpp(
      [
        node('fp', 'FormulaPoints', 'pattern', { formulaType: 'lissajousPath' }),
        node('w', 'Wave', 'signal', {}),
        out8,
      ],
      [
        edge('e', 'fp', 'out', 'frame', 'frame'),
        edge('k', 'w', 'fp', 'value', port),
      ],
    )
    expect(wired('speed')).toContain('float _fp_fpS=constrain((isfinite(n_w_value) ? n_w_value : 0.0f), 0.0f, 1.0f);')
    expect(wired('trail')).toContain('float _fp_fpT=(isfinite(n_w_value) ? n_w_value : 0.0f);')
    expect(wired('freqA')).toContain('sinf(fmaxf(1.0f, (isfinite(n_w_value) ? n_w_value : 0.0f))*_phase)')
    expect(wired('dotSize')).toContain('fmaxf(0.1f, (isfinite(n_w_value) ? n_w_value : 0.0f))')
  })
})

describe('generateCpp — INMP441 audio engine', () => {
  const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8 })
  const micBoard = node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1' })
  const micGraph = (channel = 'Left') => {
    const mic = node('mic', 'MicInput', 'hardware', { i2sWs: 39, i2sSck: 40, i2sSd: 41, channel })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    return generateCpp([micBoard, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
  }

  it('resolves an Audio capability node to its attached microphone', () => {
    const mic = node('mic', 'MicInput', 'hardware', { i2sWs: 39, i2sSck: 40, i2sSd: 41 })
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, mic, audio, fft, bp, out], [
      edge('e0', 'audio', 'fft', 'audio', 'audio'),
      edge('e1', 'fft', 'bp', 'bass', 'bass'),
      edge('e2', 'bp', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('fl::audio::Config::CreateInmp441')
    expect(cpp).toContain('_sum += _audioSpectrum[_i];')
  })

  it('captures PCM1802 line in with synchronized MCLK on ESP32-S3', () => {
    const lineIn = node('line-in', 'LineInput', 'hardware', {
      i2sMclk: 15, i2sBclk: 16, i2sLrclk: 17, i2sDout: 18, channel: 'Both', gain: 1,
    })
    const audio = node('audio', 'Audio', 'input', { sourceId: 'line-in' })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, lineIn, audio, fft, bp, out], [
      edge('e0', 'audio', 'fft', 'audio', 'audio'),
      edge('e1', 'fft', 'bp', 'bass', 'bass'),
      edge('e2', 'bp', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('#define LINE_IN_MCLK 15')
    expect(cpp).toContain('class StudioPcm1802Input final : public fl::audio::IInput')
    expect(cpp).toContain('I2S_MCLK_MULTIPLE_256')
    // Samples are read as int32_t pairs. IDF 5 packs a 24-bit width into three
    // bytes on the S3, and that width also needs a multiple-of-3 MCLK.
    const adapter = cpp.slice(cpp.indexOf('class StudioPcm1802Input'))
    expect(adapter).toContain('I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_STEREO)')
    expect(cpp).toContain('_lineInput = fl::make_shared<StudioPcm1802Input>()')
    expect(cpp).toContain('_audioProcessor = FastLED.add(_lineInput)')
    expect(cpp).toContain('uint64_t leftSquares = 0, rightSquares = 0;')
    expect(cpp).toContain('int32_t left = _raw[i * 2] >> 16;')
    expect(cpp).toContain('int32_t right = _raw[i * 2 + 1] >> 16;')
    expect(cpp).toContain('leftSquares += (uint64_t)((int64_t)left * left);')
    expect(cpp).toContain('rightSquares += (uint64_t)((int64_t)right * right);')
    expect(cpp).toContain('_leftLevel = normalizedLevel(leftSquares, frames);')
    expect(cpp).toContain('_rightLevel = normalizedLevel(rightSquares, frames);')
    // Only a VU meter or the debug line reads the side levels.
    expect(cpp).not.toContain('_audioLeftLevel')
    expect(cpp).not.toContain('CreateInmp441')
  })

  it('keeps PCM1802 left/right sample accumulation distinct for Both and mirrors a selected side', () => {
    const lineGraph = (channel: 'Left' | 'Right' | 'Both') => {
      const lineIn = node('line-in', 'LineInput', 'hardware', {
        i2sMclk: 15, i2sBclk: 16, i2sLrclk: 17, i2sDout: 18, channel, gain: 1,
      })
      const audio = node('audio', 'Audio', 'input', { sourceId: 'line-in' })
      const fft = node('fft', 'FFTAnalyzer', 'audio', {})
      const bp = node('bp', 'BassPulse', 'pattern', {})
      return generateCpp([micBoard, lineIn, audio, fft, bp, out], [
        edge('e0', 'audio', 'fft', 'audio', 'audio'),
        edge('e1', 'fft', 'bp', 'bass', 'bass'),
        edge('e2', 'bp', 'out', 'frame', 'frame'),
      ])
    }

    // The channel is known at generation, so only its #if arm is emitted.
    expect(lineGraph('Left')).toContain('_rightLevel = _leftLevel;')
    expect(lineGraph('Left')).not.toContain('LINE_IN_CHANNEL')
    expect(lineGraph('Right')).toContain('_leftLevel = _rightLevel;')
    expect(lineGraph('Right')).not.toContain('_rightLevel = _leftLevel;')
    const both = lineGraph('Both')
    expect(both).not.toContain('_rightLevel = _leftLevel;')
    expect(both).not.toContain('_leftLevel = _rightLevel;')
    expect(both.indexOf('leftSquares +=')).toBeLessThan(both.indexOf('_leftLevel = normalizedLevel(leftSquares, frames);'))
    expect(both.indexOf('rightSquares +=')).toBeLessThan(both.indexOf('_rightLevel = normalizedLevel(rightSquares, frames);'))
  })

  it('does not let one connected mic ambiently drive a different unwired analyzer', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const visualizer = node('sv', 'SpectrumVisualizer', 'pattern', {})
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const pulse = node('pulse', 'BassPulse', 'pattern', {})
    const secondOut = node('out2', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 6 })
    const cpp = generateCpp([micBoard, mic, visualizer, fft, pulse, out, secondOut], [
      edge('live-audio', 'mic', 'sv', 'audio', 'audio'),
      edge('live-frame', 'sv', 'out', 'frame', 'frame'),
      edge('unwired-level', 'fft', 'pulse', 'bass', 'bass'),
      edge('unwired-frame', 'pulse', 'out2', 'frame', 'frame'),
    ])

    expect(cpp).toContain('fl::audio::Config::CreateInmp441')
    expect(cpp).toContain('// FFTAnalyzer — connect an Audio source')
    expect(cpp).toContain('_sum += 0.0f;')
  })

  it('uses FastLED audio instead of emitting a second I2S driver and FFT', () => {
    const cpp = micGraph()
    expect(cpp).not.toContain('#include <driver/i2s_std.h>')
    expect(cpp).not.toContain('#include <driver/i2s.h>')
    expect(cpp).not.toContain('void _audioFFT(')
    expect(cpp).toContain('#define MIC_WS    39')
    expect(cpp).toContain('#define MIC_SCK   40')
    expect(cpp).toContain('#define MIC_SD    41')
    expect(cpp).toContain('#define MIC_GAIN')
    expect(cpp).toContain('fl::audio::Config::CreateInmp441(MIC_WS, MIC_SD, MIC_SCK, fl::audio::AudioChannel::Left)')
    expect(cpp).toContain('_audioProcessor = FastLED.add(config);')
    expect(cpp).toContain('_audioProcessor->setGain(MIC_GAIN);')
    // Only the spectrum is read here, so only the equaliser is registered:
    // FastLED runs every detector a getter has ever been called on.
    expect(cpp).not.toContain('getBassLevel')
    expect(cpp).not.toContain('onBeat')
    expect(cpp).toContain('_audioProcessor->getEqBin(i >> 1)')
    // Nothing here reads the side levels, so they are not computed.
    expect(cpp).not.toContain('_audioLeftLevel = _audioRightLevel')
    expect(cpp).toContain('void setupAudio()')
    expect(cpp).toContain('void updateAudio()')
    // FastLED 3.10.7+ reads the microphone from a scheduler task that only
    // fl::task::run pumps; without it the processor never sees a sample.
    expect(cpp).toContain('  fl::task::run(0);')
    expect(cpp.indexOf('fl::task::run(0);')).toBeGreaterThan(cpp.indexOf('void updateAudio()'))
    // wired into the lifecycle
    expect(cpp).toContain('setupAudio();')
    expect(cpp).toContain('updateAudio();')
    // FastLED's own conditioner defaults already match the default gate.
    expect(cpp).not.toContain('configureSignalConditioner')
  })

  it('passes a non-default input noise gate to the FastLED signal conditioner', () => {
    const mic = node('mic', 'MicInput', 'hardware', { i2sWs: 39, i2sSck: 40, i2sSd: 41, noiseGate: 1200 })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('conditioner.noiseGateOpenThreshold = 1200;')
    expect(cpp).toContain('conditioner.noiseGateCloseThreshold = 720;')
    expect(cpp).toContain('_audioProcessor->configureSignalConditioner(conditioner);')
  })

  it('prints FastLED processor levels and conditioner stats when Serial Debug is on', () => {
    const dbgMic = node('mic', 'MicInput', 'hardware', { serialDebug: true })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const on = generateCpp([micBoard, dbgMic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    // The setting is known at generation: its #if arm is kept, the macro is not needed.
    expect(on).not.toContain('#if MIC_DEBUG')
    expect(on).toContain('Serial.begin(115200);')
    expect(on).toContain('getSignalConditionerStats()')
    expect(on).toContain('Serial.printf("fastled audio bass=%.2f mids=%.2f treble=%.2f beat=%d bpm=%.0f gate=%d dc=%ld spikes=%lu\\n"')
    // Off by default, so the print block is not emitted at all.
    expect(micGraph()).not.toContain('getSignalConditionerStats()')
  })

  it('FFTAnalyzer resamples the live spectrum into bands when a mic is present', () => {
    const cpp = micGraph()
    // `bands` (default 24) genuinely drives resolution: the raw 32-bin
    // spectrum is resampled into a `_fftBands_<id>` array, then averaged in
    // contiguous thirds — not a direct read of FastLED's own _audioBass/
    // _audioMids/_audioTreble globals (which ignored `bands` entirely).
    expect(cpp).toContain('float _fftBands_fft[24];')
    expect(cpp).toContain('_sum += _audioSpectrum[_i];')
    // Gain is a per-frame local now that the knob can carry a wire.
    expect(cpp).toContain('float _fftGain_fft=1.0f')
    expect(cpp).toContain('n_fft_bass_target = constrain(n_fft_bass_raw * _fftGain_fft')
    expect(cpp).not.toContain('n_fft_bass_target = constrain(_audioBass')
    expect(cpp).not.toContain('float n_fft_bass = 0.5f')
  })

  it('applies FFT Analyzer gain and smoothing on-device', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const fft = node('fft', 'FFTAnalyzer', 'audio', { gain: 1.5, smoothing: 0.8 })
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _fftGain_fft=1.5')
    expect(cpp).toContain('float _fftSm_fft=0.8')
    expect(cpp).toContain('n_fft_bass_raw * _fftGain_fft')
    expect(cpp).toContain('_smooth * _fftSm_fft')
    expect(cpp).toContain('(1.0f-_fftSm_fft)')
  })

  it('treats FFT Analyzer smoothing as the v1 scalar without an old integer scale', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const fft = node('fft', 'FFTAnalyzer', 'audio', { smoothing: 3 })
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _fftSm_fft=0.95f')
    expect(cpp).not.toContain('0.75')
  })

  it("FFTAnalyzer analyses at 24 bins whatever its meter's Bands says", () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const fft = node('fft', 'FFTAnalyzer', 'audio', { bands: 12 })
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([micBoard, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _fftBands_fft[24];')
    expect(cpp).toContain('for (int _b = 0; _b < 24; _b++)')
    expect(cpp).not.toContain('float _fftBands_fft[12];')
  })

  it('emits Spectrum Visualizer Three Band as a palette-driven on-device equalizer', () => {
    const sb = node('sb', 'SpectrumVisualizer', 'pattern', {
      style: 'Three Band',
      reactivity: 0.7,
      speed: 0.6,
      palette: 'ocean',
      mirror: true,
    })
    const cpp = generateCpp([sb, out], [edge('e1', 'sb', 'out', 'frame', 'frame')])
    expect(cpp).toContain('fill_solid(buf_sb, NUM_LEDS, CRGB::Black);')
    expect(cpp).toContain('float _levels[3] = { _b, _m, _t };')
    expect(cpp).toContain('float _paletteScroll = _phase_sb_palette;')
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
    expect(cpp).toContain('WIDTH - 1 - _x')
    expect(cpp).toContain('// SpectrumVisualizer · Three Band')
    expect(cpp).not.toContain('// SpectrumBars')
  })

  it('reads an unwired audio-only pattern the same way in firmware as in the preview', () => {
    const bars = node('silentBars', 'SpectrumVisualizer', 'pattern', { style: 'Three Band' })
    const pulse = node('silentPulse', 'BassPulse', 'pattern', {})
    const barsCpp = generateCpp([bars, out], [edge('bars-out', 'silentBars', 'out', 'frame', 'frame')])
    const pulseCpp = generateCpp([pulse, out], [edge('pulse-out', 'silentPulse', 'out', 'frame', 'frame')])

    // Unwired bands read thirds of a spectrum that sums nothing without audio.
    expect(barsCpp).toContain('_sum+=0.0f;')
    expect(barsCpp).not.toContain('_audioSpectrum[')
    // Each unwired band is its third, eased by Smoothing as the preview eases it.
    expect(barsCpp).toContain('_svTB_silentBars[0]=_svTB_silentBars[0]<0.0f?_r:_svTB_silentBars[0]*_svKeep+_r*(1.0f-_svKeep);')
    expect(barsCpp).toContain('float _b = fl::min(1.0f, fl::max(0.0f, _svTB_silentBars[0])), _m = fl::min(1.0f, fl::max(0.0f, _svTB_silentBars[1])), _t = fl::min(1.0f, fl::max(0.0f, _svTB_silentBars[2]));')
    // Bass Pulse's unwired Bass is its 0.5 field, as the preview reads it.
    expect(pulseCpp).toContain('float _lv = 0.5')
  })

  it('emits Audio to Hue in the documented 0-360 degree range', () => {
    const audioHue = node('ah', 'AudioHue', 'audio', { bass: 1, mids: 0.5, treble: 0.25 })
    const cpp = generateCpp([audioHue], [])

    expect(cpp).toContain('float n_ah_hue = ((1)*0.5f+(0.5)*0.3f+(0.25)*0.2f)*360.0f;')
    expect(cpp).not.toContain('uint8_t n_ah_hue')
  })

  it('bakes Audio to Hue band weights as literals', () => {
    const audioHue = node('ah', 'AudioHue', 'audio', {
      bass: 1, mids: 0.5, treble: 0.25,
      bassWeight: 0, midsWeight: 0.2, trebleWeight: 1,
    })
    const cpp = generateCpp([audioHue], [])

    expect(cpp).toContain('float n_ah_hue = ((1)*0.0f+(0.5)*0.2f+(0.25)*1.0f)*360.0f;')
  })

  it('keeps Turbulent Bloom responsive across FastLED\'s upper bass range', () => {
    const bloom = node('tb', 'TurbulentBloom', 'pattern', { bass: 0.8, mids: 0.5, treble: 0.5 })
    const cpp = generateCpp([bloom, out], [edge('tb-out', 'tb', 'out', 'frame', 'frame')])

    expect(cpp).toContain('_bassPulse=0.5f+sqrtf(constrain(_b,0.0f,1.0f))*0.5f')
    expect(cpp).not.toContain('_bassPulse=fl::min(1.0f,0.5f+_b*0.9f)')
  })

  it('emits SpectrumVisualizer from the shared 32-bin spectrum with held gravity peaks', () => {
    const mic = node('svmic', 'MicInput', 'input', {})
    const visualizer = node('sv', 'SpectrumVisualizer', 'pattern', {
      style: 'Bars', bands: 16, gain: 1.25, smoothing: 0.58, tilt: 0.2,
      peakHold: 0.42, peakGravity: 1.8, waterfallSpeed: 10, palette: 'citrus',
    })
    const cpp = generateCpp([micBoard, mic, visualizer, out], [
      edge('sv-audio', 'svmic', 'sv', 'audio', 'audio'),
      edge('sv-frame', 'sv', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('SpectrumVisualizer · Bars')
    expect(cpp).toContain('float _svBands[16]')
    expect(cpp).toContain('_sum+=_audioSpectrum[_i]')
    // The hold window is a per-frame local now that the knob can carry a
    // wire, so the 420ms is in its initialiser rather than at the use.
    expect(cpp).toContain('uint32_t _svHoldMs=(uint32_t)constrain((0.42)*1000.0f,0.0f,2000.0f)')
    expect(cpp).toContain('_svHold_sv[_x]=_svNow+_svHoldMs')
    expect(cpp).toContain('float _svGrav=1.8')
    expect(cpp).toContain('_svVelocity_sv[_x]+=_svGrav*_svDt')
    expect(cpp).toContain('ColorFromPalette(paldef_citrus')
  })

  /*
   * A wired knob must arrive carrying the bound it had as a field.
   *
   * These are not normalised inputs, so an audio band or an LFO lands well
   * outside domains like gain's 0.25-4. Dropping the clamp when the literal
   * became an expression is the exact parity break declaring a property input
   * is supposed to avoid — the preview bounds it, the firmware would not.
   */
  it('keeps a wired SpectrumVisualizer knob inside its declared domain', () => {
    const lfo = node('lfo', 'LFO', 'input', {})
    const visualizer = node('sv', 'SpectrumVisualizer', 'pattern', { style: 'Bars' })
    const cpp = generateCpp([lfo, visualizer, out], [
      edge('e-gain', 'lfo', 'sv', 'value', 'gain'),
      edge('e-grav', 'lfo', 'sv', 'value', 'peakGravity'),
      edge('e-frame', 'sv', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('float _svGain=constrain((isfinite(n_lfo_value) ? n_lfo_value : 0.0f),0.25f,4.0f)')
    expect(cpp).toContain('float _svGrav=constrain((isfinite(n_lfo_value) ? n_lfo_value : 0.0f),0.2f,6.0f)')
    // The knobs nobody wired still fold to their own literals.
    expect(cpp).toContain('float _svSmooth=0.58')
  })

  it('emits the waterfall rate only in the branch that reads it', () => {
    // An unused local is a warning per sketch, so the Bars arm must not
    // declare a speed it never looks at.
    const speedLocal = 'float _svWfSpeed='
    for (const [style, present] of [['Waterfall', true], ['Bars', false]] as const) {
      const visualizer = node('svs', 'SpectrumVisualizer', 'pattern', { style })
      const cpp = generateCpp([visualizer, out], [edge('e', 'svs', 'out', 'frame', 'frame')])
      expect(cpp.includes(speedLocal), style).toBe(present)
    }
  })

  it('emits SpectrumVisualizer waterfall history and stays silent without wired audio', () => {
    const visualizer = node('svw', 'SpectrumVisualizer', 'pattern', {
      style: 'Waterfall', bands: 12, waterfallSpeed: 14, palette: 'ocean',
    })
    const cpp = generateCpp([visualizer, out], [edge('svw-frame', 'svw', 'out', 'frame', 'frame')])
    expect(cpp).toContain('SpectrumVisualizer · Waterfall')
    expect(cpp).toContain('::memmove(buf_svw,buf_svw+WIDTH')
    expect(cpp).toContain('Connect an Audio source to populate the spectrum')
    expect(cpp).not.toContain('_sum+=_audioSpectrum[_i]')
  })

  it('gates FastLED native beat with Threshold and a BPM cooldown for a live MicInput graph', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const beat = node('bd', 'BeatDetect', 'audio', { threshold: 0.08, attack: 0.3, decay: 0.05 })
    const cpp = generateCpp([micBoard, mic, beat, out], [
      edge('e1', 'mic', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('const float n_bd_gate_thr = 0.08;')
    expect(cpp).toContain('const float n_bd_gate_cool = constrain(60000.0f / (_audioBpm > 0.0f ? _audioBpm : 120.0f) * 0.6f, 250.0f, 600.0f);')
    expect(cpp).toContain('bool n_bd_beat = _audioBeat && _audioBeatConfidence >= n_bd_gate_thr && (n_bd_gate_lastBeat == 0 || millis() - n_bd_gate_lastBeat >= (uint32_t)n_bd_gate_cool);')
    expect(cpp).toContain('_audioBeatConfidence = _audioProcessor->getBeatConfidence();')
    // Nothing reads the BPM port, so it is not emitted.
    expect(cpp).not.toContain('n_bd_bpm')
    expect(cpp).not.toContain('n_bd_detector_fast')
  })

  it('reads a float wired into a bool port as true from 0.5, as the evaluator does', () => {
    const withPorts = (entry: StudioNode) => {
      const definition = NODE_LIBRARY.find((candidate) => candidate.type === entry.data.nodeType)!
      return { ...entry, data: { ...entry.data, inputs: definition.inputs, outputs: definition.outputs } } as StudioNode
    }
    const level = withPorts(node('lvl', 'Math', 'math', { mathOp: 'add', a: 0.3, b: 0 }))
    const gate = withPorts(node('gt', 'Switch', 'math', { a: 0, b: 1 }))
    const cpp = generateCpp([level, gate], [edge('e1', 'lvl', 'gt', 'result', 'select')])
    expect(cpp).toContain('float n_gt_result = ((n_lvl_result >= 0.5f)) ? (1) : (0);')
  })

  it('keeps the tunable BeatDetect envelope for external baked SD audio', () => {
    const audio = node('audio', 'GroupInput', 'composite', { paramId: 'audio' })
    audio.data.outputs = [{ id: 'out', label: 'Audio', dataType: 'audio' }]
    const beat = node('bd', 'BeatDetect', 'audio', { threshold: 0.08, attack: 0.3, decay: 0.05 })
    const cpp = generateCpp([audio, beat], [edge('audio-beat', 'audio', 'bd', 'out', 'audio')], {}, { externalAudio: true })
    expect(cpp).toContain('bool n_bd_beat = false;')
    expect(cpp).toContain('n_bd_detector_fast += (_flux - n_bd_detector_fast)')
    expect(cpp).toContain('_audioSpectrum[_i] - n_bd_detector_prevSpectrum[_i]')
  })

  it('emits heuristic PercussionDetect envelopes from the live spectrum', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const perc = node('pd', 'PercussionDetect', 'audio', { sensitivity: 0.65, decay: 0.6, separation: 0.5 })
    const cpp = generateCpp([micBoard, mic, perc, out], [
      edge('e1', 'mic', 'pd', 'audio', 'audio'),
      edge('e2', 'pd', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('static float n_pd_perc_prevSpectrum[32];')
    expect(cpp).toContain('float n_pd_kick = 0.0f, n_pd_snare = 0.0f, n_pd_hihat = 0.0f;')
    expect(cpp).toContain('_audioSpectrum[_i]')
    expect(cpp).toContain('_kickTarget')
    expect(cpp).toContain('_hihatTarget')
  })

  it('emits Vibe from the published FastLED detector globals and registers the detector', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const vibe = node('vb', 'Vibe', 'audio', { gain: 1.5 })
    const cpp = generateCpp([micBoard, mic, audio, vibe, out], [
      edge('e0', 'audio', 'vb', 'audio', 'audio'),
      edge('e2', 'vb', 'out', 'bass', 'brightness'),
      edge('e3', 'vb', 'out', 'bassSpike', 'enabled'),
    ])
    expect(cpp).toContain('float _audioVibeBass = 0.0f')
    expect(cpp).toContain('_audioVibeBass = _audioProcessor->getVibeBass();')
    expect(cpp).toContain('_audioVibeBassSpike = _audioProcessor->isVibeBassSpike();')
    expect(cpp).toContain('(void)_audioProcessor->getVibeBass();')
    expect(cpp).toContain('float _vibeGain_vb=1.5;')
    expect(cpp).toContain('float n_vb_bass = _audioVibeBass * _vibeGain_vb')
    expect(cpp).toContain('bool n_vb_bassSpike = _audioVibeBassSpike')
  })

  it('leaves the Vibe detector out of the engine when no Vibe node exists', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const beat = node('bd', 'BeatDetect', 'audio', {})
    const cpp = generateCpp([micBoard, mic, audio, beat, out], [
      edge('e0', 'audio', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'beat', 'frame'),
    ])
    expect(cpp).toContain('_audioProcessor->onBeat(')
    expect(cpp).not.toContain('getVibe')
    expect(cpp).not.toContain('_audioVibe')
  })

  it('emits Song Structure from the published counters and flags and registers its callbacks', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const ss = node('ss', 'SongStructure', 'audio', {})
    const cpp = generateCpp([micBoard, mic, audio, ss, out], [
      edge('e0', 'audio', 'ss', 'audio', 'audio'),
      edge('e2', 'ss', 'out', 'buildupProgress', 'brightness'),
      edge('e3', 'ss', 'out', 'downbeat', 'enabled'),
    ])
    expect(cpp).toContain('_audioProcessor->onDownbeat([] { _audioDownbeatCount = _audioDownbeatCount + 1; });')
    expect(cpp).toContain('_audioProcessor->onBuildupStart([] { _audioBuilding = true; });')
    expect(cpp).toContain('_audioProcessor->onBuildupEnd([] { _audioBuilding = false; });')
    expect(cpp).toContain('_audioProcessor->onDrop([] { _audioDropCount = _audioDropCount + 1; });')
    expect(cpp).toContain('_audioProcessor->onTempoStable([] { _audioTempoStable = true; });')
    // Nothing reads the measure phase, so it is not fetched.
    expect(cpp).not.toContain('_audioMeasurePhase')
    // Fetched only for an output something reads, or the debug line.
    expect(cpp).not.toContain('_audioBeatNumber')
    expect(cpp).toContain('_audioDropImpact = _audioProcessor->getDropImpact();')
    expect(cpp).toContain('_audioValence = _audioProcessor->getMoodValence();')
    expect(cpp).toContain('_audioDrop = dropCount != _audioDropSeen;')
    expect(cpp).toContain('bool n_ss_downbeat = _audioDownbeat')
    expect(cpp).toContain('_audioBuilding ? _audioBuildupProgress : 0.0f')
  })

  it('leaves the Song Structure detectors out of the engine when no such node exists', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const beat = node('bd', 'BeatDetect', 'audio', {})
    const cpp = generateCpp([micBoard, mic, audio, beat, out], [
      edge('e0', 'audio', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'beat', 'frame'),
    ])
    expect(cpp).not.toContain('onDownbeat')
    expect(cpp).not.toContain('getMoodValence')
    expect(cpp).not.toContain('_audioDrop')
  })

  it('emits an inactive Song Structure when the audio input is not wired', () => {
    const ss = node('ss', 'SongStructure', 'audio', {})
    const cpp = generateCpp([ss, out], [edge('e2', 'ss', 'out', 'beatNumber', 'brightness')])
    // A trigger that never fires folds into its reader.
    expect(generateCpp([ss, out], [edge('e3', 'ss', 'out', 'downbeat', 'enabled')])).not.toContain('n_ss_downbeat')
    expect(cpp).toContain('float n_ss_beatNumber = 0.0f')
    expect(cpp).not.toContain('_audioDownbeat')
  })

  it('emits Pitch Detect from the chunk autocorrelation helper and FastLED key callbacks', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const pd = node('pd', 'PitchDetect', 'audio', {})
    const sum = node('sum', 'Math', 'math', { mathOp: 'add' })
    const cpp = generateCpp([micBoard, mic, audio, pd, sum, out], [
      edge('e0', 'audio', 'pd', 'audio', 'audio'),
      edge('e1', 'pd', 'sum', 'hz', 'a'),
      edge('e2', 'pd', 'sum', 'keyRoot', 'b'),
      edge('e3', 'sum', 'out', 'result', 'brightness'),
      edge('e4', 'pd', 'out', 'noteOn', 'enabled'),
    ])
    expect(cpp).toContain('#define STUDIO_PITCH_MIN_LAG 44')
    expect(cpp).toContain('#define STUDIO_PITCH_MAX_LAG 252')
    expect(cpp).toContain('static float _pitchDetect(const fl::i16* pcm, size_t n, float* confOut)')
    expect(cpp).toContain('_audioProcessor->getSample()')
    expect(cpp).toContain('  _audioPitchStep();')
    expect(cpp).toContain('#include "fl/audio/detector/key.h"')
    expect(cpp).toContain('_audioProcessor->onKey([](const fl::audio::detector::Key& key)')
    expect(cpp).toContain('_audioProcessor->onKeyEnd(')
    expect(cpp).toContain('float n_pd_hz = _audioPitchHz')
    expect(cpp).toContain('bool n_pd_noteOn = _audioPitchNoteOn')
    expect(cpp).toContain('_audioKeyConf > 0.0f ? (float)_audioKeyRoot : 0.0f')
  })

  it('leaves the pitch helper out of the engine when no Pitch Detect node exists', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const beat = node('bd', 'BeatDetect', 'audio', {})
    const cpp = generateCpp([micBoard, mic, audio, beat, out], [
      edge('e0', 'audio', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'beat', 'frame'),
    ])
    expect(cpp).not.toContain('_pitchDetect')
    expect(cpp).not.toContain('onKey')
    expect(cpp).not.toContain('_audioPitch')
  })

  it('emits an inactive Pitch Detect when the audio input is not wired', () => {
    const pd = node('pd', 'PitchDetect', 'audio', {})
    const cpp = generateCpp([pd, out], [edge('e2', 'pd', 'out', 'hz', 'brightness')])
    // A trigger that never fires folds into its reader.
    expect(generateCpp([pd, out], [edge('e3', 'pd', 'out', 'noteOn', 'enabled')])).not.toContain('n_pd_noteOn')
    expect(cpp).toContain('float n_pd_hz = 0.0f')
    expect(cpp).not.toContain('_audioPitch')
  })

  it('emits Waveform per style from the published decimated samples and registers the step', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    for (const style of ['line', 'filled', 'mirror', 'ring']) {
      const wf = node('wf', 'Waveform', 'pattern', { style, gain: 3 })
      const cpp = generateCpp([micBoard, mic, audio, wf, out], [
        edge('e0', 'audio', 'wf', 'audio', 'audio'),
        edge('e2', 'wf', 'out', 'frame', 'frame'),
      ])
      expect(cpp).toContain('float _audioWave[128] = {0};')
      expect(cpp).toContain('static void _audioWaveStep()')
      expect(cpp).toContain('  _audioWaveStep();')
      expect(cpp).toContain('_audioProcessor->getSample()')
      expect(cpp).toContain(`// Waveform · ${style}`)
      expect(cpp).toContain('_audioWave[_i]')
      expect(cpp).toContain('float _wvGain=3.0f;')
      if (style === 'ring') expect(cpp).toContain('atan2f(_dy,_dx)/TWO_PI')
      else {
        // Each column's sample is carried to the next, never held per column.
        expect(cpp).toContain('float _y0=_yc-_wvV*_yc,_y1=_yc-_wvVn*_yc;')
        expect(cpp).not.toMatch(/_wv\w*\[WIDTH\]/)
      }
    }
  })

  it('prints the Song Structure, Pitch and Waveform detectors on the MIC_DEBUG line only when present', () => {
    const mic = node('mic', 'MicInput', 'hardware', { serialDebug: true })
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const ss = node('ss', 'SongStructure', 'audio', {})
    const pd = node('pd', 'PitchDetect', 'audio', {})
    const wf = node('wf', 'Waveform', 'pattern', {})
    // Only nodes that reach the output are live, so route every detector there.
    const sum = node('sum', 'Math', 'math', { mathOp: 'add' })
    const dim = node('dim', 'BrightnessMod', 'composite', {})
    const all = generateCpp([micBoard, mic, audio, ss, pd, wf, sum, dim, out], [
      edge('e0', 'audio', 'ss', 'audio', 'audio'),
      edge('e1', 'audio', 'pd', 'audio', 'audio'),
      edge('e3', 'audio', 'wf', 'audio', 'audio'),
      edge('e4', 'ss', 'sum', 'arousal', 'a'),
      edge('e5', 'pd', 'sum', 'confidence', 'b'),
      edge('e6', 'sum', 'dim', 'result', 'brightness'),
      edge('e7', 'wf', 'dim', 'frame', 'frame'),
      edge('e2', 'dim', 'out', 'frame', 'frame'),
    ])
    expect(all).toContain('Serial.printf("structure beat=%d')
    expect(all).toContain('Serial.printf("pitch hz=%.1f')
    expect(all).toContain('Serial.printf("wave min=%.2f max=%.2f\\n", lo, hi);')
    const beat = node('bd', 'BeatDetect', 'audio', {})
    const none = generateCpp([micBoard, mic, audio, beat, out], [
      edge('e0', 'audio', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'beat', 'frame'),
    ])
    expect(none).not.toContain('Serial.printf("structure')
    expect(none).not.toContain('Serial.printf("pitch')
    expect(none).not.toContain('Serial.printf("wave')
  })

  it('leaves the waveform buffer out of the engine when no Waveform node exists', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const beat = node('bd', 'BeatDetect', 'audio', {})
    const cpp = generateCpp([micBoard, mic, audio, beat, out], [
      edge('e0', 'audio', 'bd', 'audio', 'audio'),
      edge('e2', 'bd', 'out', 'beat', 'frame'),
    ])
    expect(cpp).not.toContain('_audioWave')
  })

  it('draws a flat Waveform when no audio source is wired', () => {
    const wf = node('wf', 'Waveform', 'pattern', {})
    const cpp = generateCpp([wf, out], [edge('e2', 'wf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_wv_wf[_i]=_wv_wf[_i]*_wvRetain+0.0f*(1.0f-_wvRetain);')
    expect(cpp).not.toContain('_audioWave')
  })

  it('emits an inactive Vibe when the audio input is not wired', () => {
    const vibe = node('vb', 'Vibe', 'audio', {})
    const cpp = generateCpp([vibe, out], [edge('e2', 'vb', 'out', 'bass', 'brightness')])
    expect(cpp).toContain('float n_vb_bass = 0.0f')
    // A trigger that never fires folds into its reader.
    expect(generateCpp([vibe, out], [edge('e3', 'vb', 'out', 'bassSpike', 'enabled')])).not.toContain('n_vb_bassSpike')
    expect(cpp).not.toContain('_audioVibe')
  })

  it('emits heuristic AudioFeatures outputs from the live spectrum', () => {
    const mic = node('mic', 'MicInput', 'hardware', {})
    const feat = node('af', 'AudioFeatures', 'audio', { sensitivity: 0.6, gate: 0.1, smoothing: 0.2 })
    const cpp = generateCpp([micBoard, mic, feat, out], [
      edge('e1', 'mic', 'af', 'audio', 'audio'),
      edge('e2', 'af', 'out', 'frame', 'frame'),
      edge('e3', 'af', 'out', 'loudness', 'brightness'),
    ])
    expect(cpp).toContain('static float n_af_feat_prevSpectrum[32];')
    expect(cpp).toContain('float n_af_vocals = 0.0f, n_af_energy = 0.0f;')
    // Loudness is the host's absolute meter, published only when something reads it.
    expect(cpp).toContain('float n_af_loudness = constrain(_audioLoudness, 0.0f, 1.0f);')
    expect(cpp).toContain('_chunk.rms() / 32768.0f')
    // Nothing reads Silence, so its comparison is not emitted.
    expect(cpp).not.toContain('n_af_silence')
    expect(cpp).toContain('_presenceFlux')
    expect(cpp).toContain('_energyTarget')
  })

  it('softens VocalAurora input in generated firmware', () => {
    const aurora = node('aurora', 'VocalAurora', 'pattern', { vocals: 1, reactivity: 0.7 })
    const cpp = generateCpp([aurora, out], [
      edge('e1', 'aurora', 'out', 'frame', 'frame'),
    ])

    expect(cpp).toContain('float _rawLevel=')
    expect(cpp).toContain('_rawLevel*(0.5f+_rawLevel*0.2f)')
    // Drift is an integrated phase accumulator, not absolute t scaled by the
    // level-dependent rate (which would jump on every vocals change).
    expect(cpp).toContain('_vaPhase_aurora+=_vaDt_aurora')
    expect(cpp).toContain('float _drift=_vaPhase_aurora;')
    expect(cpp).not.toContain('float _drift=t*')
  })

  it('integrates audio-modulated drift phases in generated firmware', () => {
    // Same accumulator pattern as VocalAurora for every node whose animation
    // rate depends on a live audio level (see the matching evaluator test).
    const cases: Array<[string, string[]]> = [
      ['BeatKaleidoscope', ['_bkPhase_n1+=_bkDt_n1', 'float _rot=_bkPhase_n1']],
      ['SpectraMosaic', ['_smPhase_n1+=_smDt_n1', 'float _phase=_cx*0.6f+_cy*0.9f+_smPhase_n1;']],
      ['TurbulentBloom', ['_tbFast_n1+=_tbDt_n1', 'float _tFast=_tbFast_n1,_tSlow=_tbSlow_n1;']],
      ['HiHatShards', ['_psPhase_n1+=_psDt_n1', 'float _drift=_psPhase_n1;']],
      ['AudioFlow', ['_afPhase_n1+=_afDt_n1', 'float _flow=_afPhase_n1;']],
    ]
    for (const [type, expected] of cases) {
      const gen = node('n1', type, 'pattern')
      const cpp = generateCpp([gen, out], [edge('e1', 'n1', 'out', 'frame', 'frame')])
      for (const snippet of expected) expect(cpp, type).toContain(snippet)
    }
  })

  it('honours the selected I2S channel', () => {
    expect(micGraph('Left')).toContain('fl::audio::AudioChannel::Left')
    expect(micGraph('Right')).toContain('fl::audio::AudioChannel::Right')
  })

  /*
   * Every offered module, from the one list that decides which may be offered.
   * Derived rather than a case per module, so a fourth factory cannot be added
   * to the menu without the generator being asked to call it.
   */
  const micModuleGraph = (profileId: string, partId: string) => {
    const board = node('board', 'Board', 'hardware', { profileId })
    const mic = node('mic', 'MicInput', 'hardware', { i2sWs: 39, i2sSck: 40, i2sSd: 41, partId })
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    return generateCpp([board, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
  }

  it.each(bundledMicModules().filter((module) => module.factory).map((module) => [module.label, module] as const))(
    'builds the %s with its own FastLED factory on ESP32 and its own profile on Teensy',
    (_label, module) => {
      const esp32 = micModuleGraph('espressif-esp32-s3-devkitc-1', module.partId)
      expect(esp32).toContain(`fl::audio::Config::${module.factory}(MIC_WS, MIC_SD, MIC_SCK`)
      expect(esp32).toContain(`// ── FastLED ${module.label} audio reactivity`)
      for (const other of bundledMicModules()) {
        if (other.factory && other.factory !== module.factory) expect(esp32).not.toContain(other.factory)
      }
      // Teensy takes the profile explicitly rather than through a factory.
      const teensy = micModuleGraph('teensy-4-0', module.partId)
      expect(teensy).toContain(`fl::audio::MicProfile::${module.profile}`)
    },
  )

  /*
   * FastLED's ESP32 driver cannot express this chip's timing, so the app
   * captures it itself, with the published classic-ESP32 register fix. The
   * fix is documented only for that chip, so the S3 builds no engine at all
   * rather than a capture that would read every sample one bit off.
   */
  it('captures the SPH0645LM4H with its own adapter on classic ESP32 only', () => {
    const classic = micModuleGraph('esp32-generic-devkit-38pin', 'sph0645lm4h-i2s-microphone')
    expect(classic).toContain('class StudioSph0645Input final : public fl::audio::IInput')
    expect(classic).toContain('FastLED.add(fl::make_shared<StudioSph0645Input>())')
    expect(classic).toContain('REG_SET_BIT(I2S_CONF_REG(0), I2S_RX_MSB_SHIFT);')
    expect(classic).toContain('SET_PERI_REG_BITS(I2S_TIMING_REG(0), I2S_RX_SD_IN_DELAY, 2, I2S_RX_SD_IN_DELAY_S);')
    expect(classic).toContain('#include <soc/i2s_reg.h>')
    expect(classic).toContain('#define SPH0645_SLOT 0')
    expect(classic).not.toContain('fl::audio::Config::Create')
    // No FastLED profile is applied, and the sketch says so.
    expect(classic).toContain('This capture backend applies no mic response profile')

    const s3 = micModuleGraph('espressif-esp32-s3-devkitc-1', 'sph0645lm4h-i2s-microphone')
    expect(s3).not.toContain('StudioSph0645Input')
    expect(s3).not.toContain('fl::audio::Config::Create')
  })

  it('says so when the capture backend applies no response profile', () => {
    // The hand-written wrapper is plain I2S with nowhere to put a MicProfile,
    // so on those boards a module swap is a naming change and the sketch says
    // which. The two FastLED-owned backends must not carry the note.
    const pico = micModuleGraph('raspberry-pi-pico', 'ics-43434-i2s-microphone')
    expect(pico).toContain('This capture backend applies no mic response profile')
    expect(pico).toContain('ICS-43434')
    expect(micModuleGraph('espressif-esp32-s3-devkitc-1', 'ics-43434-i2s-microphone'))
      .not.toContain('applies no mic response profile')
    expect(micModuleGraph('teensy-4-0', 'ics-43434-i2s-microphone'))
      .not.toContain('applies no mic response profile')
  })

  it('holds a module this version does not have rather than building the default', () => {
    // Emitting the default factory would flash a microphone the project did not
    // choose; the node is left out and the sketch says so (partResolution.ts).
    const code = micModuleGraph('espressif-esp32-s3-devkitc-1', 'a-module-that-was-retired')
    expect(code).not.toContain(`fl::audio::Config::${micModuleFor(DEFAULT_MIC_PART_ID)?.factory}`)
    expect(code).toContain('// Not generated: ')
    expect(code).toContain('a-module-that-was-retired')
  })

  it.each([
    ['teensy-4-0', 'CreateTeensyI2S', '#include <Audio.h>'],
    ['raspberry-pi-pico', 'class StudioI2sMicInput', '#include <I2S.h>'],
    ['adafruit-feather-m4-express', 'Adafruit_ZeroI2S _i2s', '#include <Adafruit_ZeroI2S.h>'],
    ['weact-black-pill-f411ce', 'STM32 SPI2/I2S2 polling receiver', 'SPI2->I2SCFGR'],
  ])('emits the %s capture adapter while keeping the shared processor contract', (profileId, capture, include) => {
    const board = node('board', 'Board', 'hardware', { profileId })
    const mic = node('mic', 'MicInput', 'hardware', {})
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([board, mic, fft, bp, out], [
      edge('e1', 'mic', 'fft', 'audio', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain(capture)
    expect(cpp).toContain(include)
    expect(cpp).toContain('_audioProcessor->getEqBin(i >> 1)')
  })

  it('builds a SAMD51 microphone sketch on FastLED as released, with no alias or SPI override', () => {
    const board = node('board', 'Board', 'hardware', { profileId: 'adafruit-feather-m4-express' })
    const mic = node('mic', 'MicInput', 'hardware', {})
    const cpp = generateCpp([board, mic, out], [])
    expect(cpp).not.toContain('FASTLED_FORCE_SOFTWARE_SPI')
    expect(cpp).not.toContain('PORT_PMUX_PMUXO_A')
    expect(cpp).not.toContain('EIC_IRQn')
  })

  it('falls back to silence with no mic node', () => {
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([fft, bp, out], [
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ])
    expect(cpp).not.toContain('driver/i2s.h')
    expect(cpp).not.toContain('updateAudio()')
    expect(cpp).toContain('_sum += 0.0f;')
    expect(cpp).toContain('constrain(n_fft_bass_raw * _fftGain_fft')
    expect(cpp).toContain('float n_fft_bass = n_fft_bass_smooth')
  })

  it('externalAudio references the live spectrum without emitting the engine', () => {
    // A host controller provides _audioSpectrum etc.; this subgraph must
    // resample the live array (not the always-zero placeholder) yet not
    // re-declare the engine.
    const audio = node('audio', 'GroupInput', 'composite', { paramId: 'audio' })
    audio.data.outputs = [{ id: 'out', label: 'Audio', dataType: 'audio' }]
    const fft = node('fft', 'FFTAnalyzer', 'audio', {})
    const bp = node('bp', 'BassPulse', 'pattern', {})
    const cpp = generateCpp([audio, fft, bp, out], [
      edge('e1', 'audio', 'fft', 'out', 'audio'),
      edge('e2', 'fft', 'bp', 'bass', 'bass'),
      edge('e3', 'bp', 'out', 'frame', 'frame'),
    ], {}, { externalAudio: true })
    expect(cpp).toContain('_sum += _audioSpectrum[_i];')   // live global, not the 0.0f placeholder
    expect(cpp).not.toContain('_sum += 0.0f;')
    expect(cpp).toContain('constrain(n_fft_bass_raw * _fftGain_fft')
    expect(cpp).not.toContain('void updateAudio()')          // engine is the host's job
    expect(cpp).not.toContain('driver/i2s.h')
    expect(cpp).not.toContain('setupAudio();')
  })
})

describe('audioEngineForGraph', () => {
  const micBoard = node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1' })
  it('returns null when the graph has no enabled Audio capability', () => {
    expect(audioEngineForGraph([node('fft', 'FFTAnalyzer', 'audio', {})])).toBeNull()
  })

  it('returns FastLED processor setup when Audio selects a microphone', () => {
    const mic = node('mic', 'MicInput', 'hardware', { i2sWs: 39, i2sSck: 40, i2sSd: 41, channel: 'Right' })
    const audio = node('audio', 'Audio', 'input', { sourceId: 'mic' })
    const eng = audioEngineForGraph([audio], [micBoard, mic, audio])!
    expect(eng.include).toContain('same FastLED Processor contract as preview')
    expect(eng.backend).toBe('fastled-esp32')
    expect(eng.fqbn).toBe('esp32:esp32:esp32s3')
    const joined = eng.code.join('\n')
    expect(joined).toContain('void setupAudio()')
    expect(joined).toContain('void updateAudio()')
    expect(joined).toContain('fl::audio::AudioChannel::Right')
    expect(joined).toContain('FastLED.add(config)')
    expect(joined).not.toContain('i2s_driver_install')
  })

  it('does not invent a firmware target when no Board node is selected', () => {
    expect(audioEngineForGraph([node('mic', 'MicInput', 'hardware', {})])).toBeNull()
  })
})

describe('PSRAM buffer placement (Board psramPolicy)', () => {
  const board = node('board', 'Board', 'output', { psramPolicy: 'on' })
  const psOut = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5 })
  const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
  // A Blend of two sources: it works on A in place, which therefore renders
  // into `leds` with it, while `buf_sc` (B) is a real placeable buffer.
  // `leds` never moves to PSRAM.
  const a = node('a', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
  const fd = node('fd', 'Blend', 'composite', { amount: 0.5 })
  const wiring = [
    edge('e0', 'a', 'fd', 'frame', 'a'), edge('e1', 'sc', 'fd', 'frame', 'b'),
    edge('e2', 'fd', 'out', 'frame', 'frame'),
  ]

  it('moves per-node buffers to _psAlloc and keeps leds internal', () => {
    const cpp = generateCpp([board, a, sc, fd, psOut], wiring)
    expect(cpp).toContain('CRGB* buf_sc = nullptr;')
    expect(cpp).toContain('buf_sc = (CRGB*)_psAlloc(sizeof(CRGB) * NUM_LEDS);')
    expect(cpp).toContain('void* _psAlloc(size_t n)')
    expect(cpp).toContain('#if defined(ESP32)\n  void* p = psramFound() ? ps_malloc(n) : nullptr;\n#else\n  void* p = nullptr;')
    // leds stays a static internal-RAM array — FastLED's ESP32 drivers read it
    // from ISR/DMA context where PSRAM access can fault.
    expect(cpp).toContain('CRGB leds[NUM_LEDS];')
    expect(cpp).not.toContain('CRGB buf_sc[NUM_LEDS];')
    // …and the buffers rendering into `leds` are never allocated.
    expect(cpp).toContain('CRGB* const buf_fd = leds;')
    expect(cpp).toContain('CRGB* const buf_a = leds;')
    expect(cpp).not.toMatch(/buf_(?:fd|a) = \(CRGB\*\)_psAlloc/)
  })

  it('moves the Frame Feedback history ring to PSRAM as a pointer to rows', () => {
    const fb = node('fb', 'FrameFeedback', 'composite', { delayFrames: 3 })
    const cpp = generateCpp([board, sc, fb, psOut], [
      edge('e1', 'sc', 'fb', 'frame', 'frame'), edge('e2', 'fb', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB (*_fb_fb)[NUM_LEDS] = nullptr;')
    expect(cpp).toContain('_fb_fb = (CRGB (*)[NUM_LEDS])_psAlloc(sizeof(CRGB) * 4 * NUM_LEDS);')
    expect(cpp).not.toContain('CRGB _fb_fb[4][NUM_LEDS];')
  })

  it('makes a PSRAM buffer that shares storage a reference to its pointer', () => {
    // Behind a serpentine map nothing renders into `leds`, so Blend shares A.
    const serp = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5, serpentine: true })
    const cpp = generateCpp([board, a, sc, fd, serp], wiring)
    expect(cpp).toContain('CRGB* buf_a = nullptr;')
    expect(cpp).toContain('CRGB*& buf_fd = buf_a;   // shares its storage')
    expect(cpp).not.toContain('buf_fd = (CRGB*)_psAlloc')
  })

  it('ignores Board PSRAM policy when the target gate says PSRAM is unavailable', () => {
    const cpp = generateCpp([board, a, sc, fd, psOut], wiring, {}, { psramAllowed: false })
    expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];')
    expect(cpp).not.toContain('_psAlloc')
  })

  it('emits plain static buffers when Board policy is absent', () => {
    const cpp = generateCpp([a, sc, fd, outputNode], wiring)
    expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];')
    expect(cpp).not.toContain('_psAlloc')
  })
})

describe('HUB75 codegen (docs/design/hub75-output.md)', () => {
  const hub75Out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'HUB75' })
  const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
  const wiring = [edge('e1', 'sc', 'out', 'frame', 'frame')]

  it('drives the DMA display instead of FastLED addLeds<>()', () => {
    const cpp = generateCpp([sc, hub75Out], wiring)
    expect(cpp).toContain('#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>')
    expect(cpp).toContain('MatrixPanel_I2S_DMA *dma_display = nullptr;')
    expect(cpp).not.toContain('FastLED.addLeds<')
    expect(cpp).not.toContain('CRGB leds[')
    expect(cpp).not.toContain('#define DATA_PIN')
    expect(cpp).not.toContain('#define CLOCK_PIN')
    expect(cpp).not.toContain('FastLED.show();')
  })

  it('emits the documented default pinout with E disabled (-1) when wide-scan is off', () => {
    const cpp = generateCpp([sc, hub75Out], wiring)
    expect(cpp).toContain(
      'HUB75_I2S_CFG::i2s_pins _hub75Pins = { 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, -1, 17, 18, 0 };',
    )
    expect(cpp).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 1, _hub75Pins);')
    expect(cpp).toContain('_hub75Cfg.setPixelColorDepthBits(8);')
    expect(cpp).toContain('dma_display = new MatrixPanel_I2S_DMA(_hub75Cfg);')
    expect(cpp).toContain('dma_display->begin();')
    expect(cpp).toContain('dma_display->setBrightness8(128);')
  })

  it('wires the real E pin when hub75WideScan is on', () => {
    const wideOut = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'HUB75', hub75WideScan: true, hub75EPin: 22 })
    const cpp = generateCpp([sc, wideOut], wiring)
    expect(cpp).toContain('_hub75Pins = { 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 22, 17, 18, 0 };')
  })

  it('draws the composited frame per-pixel via drawPixelRGB888', () => {
    const cpp = generateCpp([sc, hub75Out], wiring)
    expect(cpp).toContain('for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {')
    expect(cpp).toContain('dma_display->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
  })

  it('clears the panel instead of writing garbage when nothing is wired', () => {
    const cpp = generateCpp([hub75Out], [])
    expect(cpp).toContain('dma_display->clearScreen();')
    expect(cpp).not.toContain('drawPixelRGB888')
  })

  it('respects a custom color depth', () => {
    const deepOut = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, chipset: 'HUB75', hub75ColorDepthBits: 4 })
    const cpp = generateCpp([sc, deepOut], wiring)
    expect(cpp).toContain('_hub75Cfg.setPixelColorDepthBits(4);')
  })

  it('drives a single-row panel chain via chain_length, no VirtualMatrixPanel wrapper', () => {
    // 24-wide composed matrix, 3 panels of 8px each in a single row: the DMA
    // library's base class addresses the whole chain directly, so this is
    // still per-pixel drawPixelRGB888(x, y) over the FULL composed canvas —
    // no XY remap, no extra include.
    const chainedOut = node('out', 'MatrixOutput', 'output', {
      width: 24, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 3, tilesY: 1,
    })
    const cpp = generateCpp([sc, chainedOut], wiring)
    expect(cpp).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 3, _hub75Pins);')
    expect(cpp).not.toContain('VirtualMatrixPanel')
    expect(cpp).toContain('for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {')
    expect(cpp).toContain('dma_display->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
  })

  it('remaps square-tile per-panel rotation through a HUB75 coord table', () => {
    const rotatedOut = node('out', 'MatrixOutput', 'output', {
      width: 16, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 1, tileRotations: '0,90',
    })
    const cpp = generateCpp([sc, rotatedOut], wiring)
    expect(cpp).toContain('const uint16_t _hub75CoordMap[NUM_LEDS] PROGMEM = {')
    expect(cpp).toContain('uint16_t _hub75XY = pgm_read_word(&_hub75CoordMap[_y * WIDTH + _x]);')
    expect(cpp).toContain('dma_display->drawPixelRGB888(_hub75XY & 0xFF, _hub75XY >> 8, _c.r, _c.g, _c.b);')
    expect(cpp).not.toContain('dma_display->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
  })

  it('skips setMaxPowerInVoltsAndMilliamps — no FastLED controller is registered to throttle', () => {
    const board = node('board', 'Board', 'output', { powerLimit: true, milliamps: 2000 })
    const poweredOut = node('out', 'MatrixOutput', 'output', {
      width: 8, height: 8, chipset: 'HUB75',
    })
    const cpp = generateCpp([board, sc, poweredOut], wiring)
    expect(cpp).not.toContain('setMaxPowerInVoltsAndMilliamps')
  })

  it('drives a folded 2D panel grid via VirtualMatrixPanel_T', () => {
    // 16x16 composed canvas, 2x2 grid of 8px panels folded into a virtual
    // module — the base DMA class can only address one row's height
    // directly, so a 2D grid needs the VirtualMatrixPanel_T wrapper.
    const gridOut = node('out', 'MatrixOutput', 'output', {
      width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2,
    })
    const cpp = generateCpp([sc, gridOut], wiring)
    expect(cpp).toContain('#include <ESP32-HUB75-VirtualMatrixPanel_T.hpp>')
    expect(cpp).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 4, _hub75Pins);')
    expect(cpp).toContain('VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN> *hub75Virtual = nullptr;')
    expect(cpp).toContain('hub75Virtual = new VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN>(2, 2, 8, 8);')
    expect(cpp).toContain('hub75Virtual->setDisplay(*dma_display);')
    expect(cpp).toContain('for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {')
    expect(cpp).toContain('hub75Virtual->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
  })

  it('remaps rotated tiles before drawing into a folded 2D HUB75 virtual grid', () => {
    const rotatedGridOut = node('out', 'MatrixOutput', 'output', {
      width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2, tileRotations: '0,90,180,270',
    })
    const cpp = generateCpp([sc, rotatedGridOut], wiring)
    expect(cpp).toContain('const uint16_t _hub75CoordMap[NUM_LEDS] PROGMEM = {')
    expect(cpp).toContain('hub75Virtual->drawPixelRGB888(_hub75XY & 0xFF, _hub75XY >> 8, _c.r, _c.g, _c.b);')
  })

  it('selects the zig-zag chain type when the panel chain is serpentine', () => {
    const gridOut = node('out', 'MatrixOutput', 'output', {
      width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2, tileSerpentine: true,
    })
    const cpp = generateCpp([sc, gridOut], wiring)
    expect(cpp).toContain('VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN_ZZ> *hub75Virtual = nullptr;')
    expect(cpp).toContain('hub75Virtual = new VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN_ZZ>(2, 2, 8, 8);')
  })
})

describe('signal utility nodes (Smooth / SampleHold / Switch / Envelope / FrameSwitch)', () => {
  // Each scalar node drives BrightnessMod so its output participates in the sketch.
  const tail = (srcId: string, srcPort: string) => {
    const sc = node('bg', 'SolidColor', 'pattern', { r: 255, g: 255, b: 255 })
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    return {
      nodes: [sc, bm, outputNode],
      edges: [
        edge('t1', 'bg', 'bm', 'frame', 'frame'),
        edge('t2', srcId, 'bm', srcPort, 'brightness'),
        edge('t3', 'bm', 'out', 'frame', 'frame'),
      ],
    }
  }

  it('Smooth emits a millis()-based EMA seeded from the first sample', () => {
    const t = tail('sm', 'result')
    const cpp = generateCpp([node('sm', 'Smooth', 'math', { value: 0.5, response: 0.25 }), ...t.nodes], t.edges)
    expect(cpp).toContain('static float n_sm_result')
    expect(cpp).toContain('expf(')
    expect(cpp).toContain('float _smResp = fmaxf(0.0f, 0.25);')
    // The EMA step is the seeding branch's `else`; anything emitted between
    // them orphans it and the sketch stops compiling.
    expect(cpp).toMatch(/if \(!_smI_sm \|\| !isfinite\(n_sm_result\)\) \{[^\n]*\}\n\s*else if \(_smResp > 0\.01f\) n_sm_result \+=/)
    // No Fall set: nothing about one is emitted.
    expect(cpp).not.toContain('_smFall')
  })

  it('Smooth with a Fall time eases a falling value on its own time constant', () => {
    const t = tail('sm', 'result')
    const cpp = generateCpp([node('sm', 'Smooth', 'math', { value: 0.5, response: 0, fall: 0.8 }), ...t.nodes], t.edges)
    // A Response of 0 alone would be a passthrough; Fall keeps the state.
    expect(cpp).toContain('static float n_sm_result')
    expect(cpp).toContain('float _smFall = fmaxf(0.0f, 0.8);')
    expect(cpp).toContain('if (_smI_sm && _in < n_sm_result && _smFall > 0.0f) _smResp = _smFall;')
  })

  it('Smooth with ~0 response is a passthrough', () => {
    const t = tail('sm', 'result')
    const cpp = generateCpp([node('sm', 'Smooth', 'math', { value: 0.5, response: 0 }), ...t.nodes], t.edges)
    expect(cpp).toContain('float n_sm_result = 0.5;')
    expect(cpp).not.toContain('expf(')
  })

  it('SampleHold latches on a rising edge with static state', () => {
    const t = tail('sh', 'result')
    const iv = node('iv', 'Interval', 'signal', { interval: 1 })
    const cpp = generateCpp([iv, node('sh', 'SampleHold', 'math', { value: 0.5 }), ...t.nodes],
      [edge('e0', 'iv', 'sh', 'pulse', 'trigger'), ...t.edges])
    expect(cpp).toContain('static float n_sh_result')
    expect(cpp).toContain('_t && !_shP_sh')
    expect(cpp).toContain('n_iv_pulse')
  })

  it('StepValue emits the same bounded, rounded rising-edge state machine as preview', () => {
    const t = tail('step', 'value')
    const pulse = node('iv', 'Interval', 'signal', { interval: 1 })
    const cpp = generateCpp([
      pulse,
      node('step', 'StepValue', 'math', { initial: 0.1, minimum: 0, maximum: 0.3, step: 0.1, wrap: true }),
      ...t.nodes,
    ], [edge('e0', 'iv', 'step', 'pulse', 'increase'), ...t.edges])
    expect(cpp).toContain('static float n_step_value = 0.1f;')
    expect(cpp).toContain('_svInc_step && !_svIncPrev_step')
    expect(cpp).toContain('roundf((n_step_value + (_svIncEdge_step ? 0.1f : -0.1f)) * 1000000.0f)')
    expect(cpp).toContain('if (_svNext_step > 0.3f) n_step_value = 0.0f;')
    expect(cpp).toContain('else if (_svNext_step < 0.0f) n_step_value = 0.3f;')
  })

  it('Switch emits a ternary over both live inputs', () => {
    const t = tail('sw', 'result')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('sw', 'Switch', 'math', { a: 0.25, b: 0.75 }), ...t.nodes],
      [...t.edges, edge('s0', 'lfo', 'sw', 'value', 'select')])
    expect(cpp).toMatch(/float n_sw_result = \(.*n_lfo_value.*\) \? \(0\.75\) : \(0\.25\);/)
    // With nothing selecting B, A is the whole result.
    const fixed = generateCpp([node('sw', 'Switch', 'math', { a: 0.25, b: 0.75 }), ...t.nodes], t.edges)
    expect(fixed).toContain('float n_sw_result = (0.25);')
    // Unwired, its Select switch picks the side at generation time.
    const onB = generateCpp([node('sw', 'Switch', 'math', { a: 0.25, b: 0.75, select: true }), ...t.nodes], t.edges)
    expect(onB).toContain('float n_sw_result = (0.75);')
    // A wire into Select still decides, whatever the switch says.
    const wired = generateCpp([lfo, node('sw', 'Switch', 'math', { a: 0.25, b: 0.75, select: true }), ...t.nodes],
      [...t.edges, edge('s0', 'lfo', 'sw', 'value', 'select')])
    expect(wired).toMatch(/float n_sw_result = \(.*n_lfo_value.*\) \? \(0\.75\) : \(0\.25\);/)
  })

  it('Envelope decays from a millis() fire time over the decay window', () => {
    const t = tail('env', 'result')
    const iv = node('iv', 'Interval', 'signal', { interval: 1 })
    const cpp = generateCpp([iv, node('env', 'Envelope', 'signal', { decay: 0.5 }), ...t.nodes],
      [edge('e0', 'iv', 'env', 'pulse', 'trigger'), ...t.edges])
    expect(cpp).toContain('static uint32_t _envT_env')
    expect(cpp).toContain('float _envDec_env = fmaxf(50.0f, (0.5)*1000.0f);')
    expect(cpp).toContain('constrain(1.0f - _envAge_env / _envDec_env, 0.0f, 1.0f)')
  })

  it('Envelope emits an attack ramp when configured', () => {
    const t = tail('env', 'result')
    const iv = node('iv', 'Interval', 'signal', { interval: 1 })
    const cpp = generateCpp([iv, node('env', 'Envelope', 'signal', { attack: 0.25, decay: 0.5 }), ...t.nodes],
      [edge('e0', 'iv', 'env', 'pulse', 'trigger'), ...t.edges])
    expect(cpp).toContain('float _envAtk_env = fmaxf(0.0f, (0.25)*1000.0f);')
    expect(cpp).toContain('_envAge_env < (uint32_t)_envAtk_env')
    expect(cpp).toContain('_envAge_env / _envAtk_env')
    expect(cpp).toContain('(_envAge_env - (_envAtk_env > 0.0f ? (uint32_t)_envAtk_env : 0u)) / _envDec_env')
  })

  it('Trigger debounce emits a millis()-based stability window', () => {
    const t = tail('trb', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('trb', 'Trigger', 'math', { triggerOp: 'debounce', stableTime: 0.2 }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'trb', 'value', 'trigger')])
    expect(cpp).toContain('_trSince_trb')
    expect(cpp).toContain('200u')
  })

  it('Trigger toggle flips a static bool on each rising edge', () => {
    const t = tail('trt', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('trt', 'Trigger', 'math', { triggerOp: 'toggle' }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'trt', 'value', 'trigger')])
    expect(cpp).toContain('static bool n_trt_out = false;')
    expect(cpp).toContain('n_trt_out = !n_trt_out;')
    // Unwired On and Off can never fire, so they emit no branch.
    expect(cpp).not.toMatch(/if \((?:false|0)\) n_trt_out/)
  })

  it('Trigger toggle with no trigger wired holds its initial state', () => {
    const t = tail('trt', 'out')
    const cpp = generateCpp([node('trt', 'Trigger', 'math', { triggerOp: 'toggle' }), ...t.nodes], t.edges)
    // Never toggled, it is the constant false, folded into its reader.
    expect(cpp).not.toContain('n_trt_out')
    expect(cpp).not.toContain('_trP_trt')
  })

  /*
   * Changed pulses on either transition, and seeds itself on the first pass.
   *
   * The seeding is the half worth asserting: without it a graph whose switch
   * starts on would fire a press nobody made, on the device only, because the
   * evaluator seeds its own `prevTrig` from the first reading. Two sides of one
   * rule, and this is the side a preview cannot show you.
   */
  it('Trigger changed pulses on both edges after seeding its first sample', () => {
    const t = tail('trc', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('trc', 'Trigger', 'math', { triggerOp: 'changed' }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'trc', 'value', 'trigger')])
    expect(cpp).toContain('_trInit_trc')
    // Either transition, not just the rising one.
    expect(cpp).toContain('n_trc_out = (_t != _trP_trc);')
    // The opening sample seeds rather than fires.
    expect(cpp).toContain('if (!_trInit_trc) { _trP_trc = _t; _trInit_trc = true; }')
  })

  it('Trigger oneShot holds true for holdTime after a rising edge', () => {
    const t = tail('tro', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('tro', 'Trigger', 'math', { triggerOp: 'oneShot', holdTime: 0.3 }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'tro', 'value', 'trigger')])
    // Low until a first edge: no start time stands in for "never".
    expect(cpp).toContain('bool n_tro_out = _trF_tro && (millis() - _trT_tro) < 300u;')
  })

  it('Trigger pulseDivider counts rising edges up to divideBy', () => {
    const t = tail('trd', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('trd', 'Trigger', 'math', { triggerOp: 'pulseDivider', divideBy: 4 }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'trd', 'value', 'trigger')])
    expect(cpp).toContain('_trC_trd >= 4')
  })

  it('Trigger delay schedules a millis() fire time after the rising edge', () => {
    const t = tail('trl', 'out')
    const lfo = node('lfo', 'LFO', 'input', {})
    const cpp = generateCpp([lfo, node('trl', 'Trigger', 'math', { triggerOp: 'delay', delayTime: 0.4 }), ...t.nodes],
      [...t.edges, edge('t0', 'lfo', 'trl', 'value', 'trigger')])
    // Elapsed from the edge, so it survives millis() wrapping.
    expect(cpp).toContain('_trS_trl = millis();')
    expect(cpp).toContain('millis() - _trS_trl >= 400u')
  })

  it('FrameSwitch copies the selected source buffer', () => {
    const a = node('fa', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('fb', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const fs = node('fs', 'FrameSwitch', 'composite', {})
    const cpp = generateCpp([a, b, fs, outputNode], [
      edge('e1', 'fa', 'fs', 'frame', 'a'),
      edge('e2', 'fb', 'fs', 'frame', 'b'),
      edge('e3', 'fs', 'out', 'frame', 'frame'),
    ])
    // Nothing selects B, so the copy is A's, and A renders straight into
    // the output, which the switch then shares.
    expect(cpp).toContain('CRGB* const buf_fa = leds;')
    expect(cpp).not.toContain('? buf_fb : buf_fa')
  })

  it('FrameSwitch picks the side its Select switch names when nothing is wired', () => {
    const a = node('fa', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const b = node('fb', 'SolidColor', 'pattern', { r: 0, g: 0, b: 255 })
    const fs = node('fs', 'FrameSwitch', 'composite', { select: true })
    const cpp = generateCpp([a, b, fs, outputNode], [
      edge('e1', 'fa', 'fs', 'frame', 'a'),
      edge('e2', 'fb', 'fs', 'frame', 'b'),
      edge('e3', 'fs', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB* const buf_fb = leds;')
    expect(cpp).not.toContain('? buf_fb : buf_fa')
  })

  it('FrameSwitch with one wired side copies it regardless of select', () => {
    const a = node('fa', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const fs = node('fs', 'FrameSwitch', 'composite', {})
    const cpp = generateCpp([a, fs, outputNode], [
      edge('e1', 'fa', 'fs', 'frame', 'a'),
      edge('e3', 'fs', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB* const buf_fa = leds;')
    expect(cpp).not.toContain('::memmove(buf_fs, buf_fa,')
  })
})

describe('Zones', () => {
  it('seeds from base then copies each enabled+wired zone into its own rectangle', () => {
    const base = node('zbase', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const a = node('za', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const zones = node('zn', 'Zones', 'composite', { aX: 0, aY: 0, aW: 0.5, aH: 1 })
    const cpp = generateCpp([base, a, zones, outputNode], [
      edge('e1', 'zbase', 'zn', 'frame', 'base'),
      edge('e2', 'za', 'zn', 'frame', 'a'),
      edge('e3', 'zn', 'out', 'frame', 'frame'),
    ])
    // Zones works on the base in place, so the base renders into `leds`.
    expect(cpp).toContain('CRGB* const buf_zbase = leds;')
    expect(cpp).not.toContain('::memmove(buf_zn, buf_zbase,')
    expect(cpp).toContain('for (int _y=(int)floorf(0.0f*HEIGHT+0.5f); _y<(int)floorf(1.0f*HEIGHT+0.5f) && _y<HEIGHT; _y++)')
    expect(cpp).toContain('for (int _x=(int)floorf(0.0f*WIDTH+0.5f); _x<(int)floorf(0.5f*WIDTH+0.5f) && _x<WIDTH; _x++)')
    expect(cpp).toContain('buf_zn[_y*WIDTH+_x] = buf_za[_y*WIDTH+_x];')
  })

  it('seeds black when base is unwired, and skips a disabled zone', () => {
    const a = node('za2', 'SolidColor', 'pattern', { r: 9, g: 9, b: 9 })
    const zones = node('zn2', 'Zones', 'composite', { aEnabled: false })
    const cpp = generateCpp([a, zones, outputNode], [
      edge('e1', 'za2', 'zn2', 'frame', 'a'),
      edge('e2', 'zn2', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('fill_solid(buf_zn2, NUM_LEDS, CRGB::Black);')
    expect(cpp).not.toContain('buf_zn2[_y*WIDTH+_x] = buf_za2[_y*WIDTH+_x];')
  })
})

describe('Trails (feedback/persistence)', () => {
  it('fades the persistent buffer in place and re-lightens from the input (no reset)', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const tr = node('tr', 'Trails', 'composite', { decay: 0.4 })
    const cpp = generateCpp([sc, tr, outputNode], [
      edge('e1', 'sc', 'tr', 'frame', 'frame'),
      edge('e2', 'tr', 'out', 'frame', 'frame'),
    ])
    // Persistent, so never `leds`: the output dims that in place every frame.
    expect(cpp).toContain('CRGB buf_tr[NUM_LEDS];   // keeps its pixels between frames')
    expect(cpp).toContain('::memmove(leds, buf_tr, sizeof(CRGB) * NUM_LEDS);')
    expect(cpp).toContain('double _decay = 0.4; double _keep60 = 1.0 - _decay*_decay*_decay;')
    expect(cpp).toContain('double _keep = pow(_keep60, _dt * 60.0);')
    expect(cpp).toContain('fadeToBlackBy(buf_tr, NUM_LEDS, _by);')
    expect(cpp).toContain('if(buf_sc[_i].r>buf_tr[_i].r)buf_tr[_i].r=buf_sc[_i].r;')
    // No memmove/fill_solid seeding buf_tr from buf_sc — it must persist across frames.
    expect(cpp).not.toContain('::memmove(buf_tr')
  })

  it('fills solid black when unwired', () => {
    const tr = node('tr', 'Trails', 'composite', {})
    const cpp = generateCpp([tr, outputNode], [edge('e1', 'tr', 'out', 'frame', 'frame')])
    expect(cpp).toContain('fill_solid(buf_tr, NUM_LEDS, CRGB::Black);')
  })
})

describe('FrameFeedback (bounded delay feedback)', () => {
  it('emits a fixed recursive ring buffer and stores the produced output', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const fb = node('fb', 'FrameFeedback', 'composite', {
      delayFrames: 2,
      fade: 0.1,
      amount: 0.6,
      blendMode: 'screen',
      feedbackTransform: 'translate',
      offsetX: 1,
      offsetY: 0,
    })
    const cpp = generateCpp([sc, fb, outputNode], [
      edge('e1', 'sc', 'fb', 'frame', 'frame'),
      edge('e2', 'fb', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('CRGB _fb_fb[3][NUM_LEDS];')
    expect(cpp).toContain('uint8_t _fb_read_fb=(_fb_idx_fb+_fb_cap_fb-2)%_fb_cap_fb;')
    // The fade is spent by elapsed time, carried per ring slot.
    expect(cpp).toContain('static float _fbOwed_fb[3]={0},_fbT_fb=-1.0f;')
    expect(cpp).toContain('float _fbKeep=powf(1.0f-0.1,_fbDt*60.0f);')
    expect(cpp).toContain('uint8_t _fbF8=255-_fbBy,')
    expect(cpp).toContain('CRGB _fb=_fbSrc<0?CRGB(CRGB::Black):_fb_fb[_fb_read_fb][_fbSrc];')
    expect(cpp).toContain('::memmove(_fb_fb[_fb_idx_fb], buf_fb, sizeof(CRGB) * NUM_LEDS);')
  })
})

describe('FieldNoise / FrameToField', () => {
  it('FieldNoise declares a field buffer and writes an inoise8-based fBm', () => {
    const fn = node('fn', 'FieldNoise', 'pattern', { speed: 0.4, scale: 0.3, octaves: 3 })
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean' })
    const cpp = generateCpp(
      [fn, f2f, outputNode],
      [edge('e1', 'fn', 'f2f', 'field', 'field'), edge('e2', 'f2f', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('float field_fn[NUM_LEDS];')
    expect(cpp).toContain('inoise8(')
    expect(cpp).toContain('3.0f')
    expect(cpp).toContain('int _fnO=(int)3.0f;')
    expect(cpp).toContain('_fv+=(128>>_o)*inoise8(')
  })

  it('FrameToField extracts average brightness per pixel', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 128, b: 0 })
    const f2f = node('f2f', 'FrameToField', 'pattern', {})
    const back = node('back', 'FieldToFrame', 'pattern', { palette: 'ocean' })
    const cpp = generateCpp(
      [sc, f2f, back, outputNode],
      [
        edge('e1', 'sc', 'f2f', 'frame', 'frame'),
        edge('e2', 'f2f', 'back', 'field', 'field'),
        edge('e3', 'back', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('float field_f2f[NUM_LEDS];')
    expect(cpp).toContain('field_f2f[_i]=(buf_sc[_i].r+buf_sc[_i].g+buf_sc[_i].b)/3.0f/255.0f;')
  })

  it('FrameToField zeroes the field when unwired', () => {
    const f2f = node('f2f', 'FrameToField', 'pattern', {})
    const back = node('back', 'FieldToFrame', 'pattern', { palette: 'ocean' })
    const cpp = generateCpp(
      [f2f, back, outputNode],
      [edge('e1', 'f2f', 'back', 'field', 'field'), edge('e2', 'back', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('field_f2f[_i]=0.0f;')
  })
})

describe('Pride2015 / Pacifica (codegen)', () => {
  it('Pride2015 emits the shared per-pixel loop mapped through CHSV', () => {
    const pr = node('pr', 'Pride2015', 'pattern', { speed: 0.4, scale: 0.4 })
    const cpp = generateCpp([pr, outputNode], [edge('e1', 'pr', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB* const buf_pr = leds;')
    expect(cpp).toContain('buf_pr[_y*WIDTH+_x]=CHSV(')
    expect(cpp).toContain('fmodf(_phase_pr*40.0f,360.0f)')
    expect(cpp).toContain('sin16((uint16_t)((uint32_t)_i*(uint32_t)_bs+(uint32_t)_b0))')
    expect(cpp).not.toContain('sinf(')
  })

  it('Pacifica emits the layered-wave formula through ColorFromPalette with a whitecap blend', () => {
    const pa = node('pa', 'Pacifica', 'pattern', { speed: 0.35, scale: 0.5, palette: 'ocean' })
    const cpp = generateCpp([pa, outputNode], [edge('e1', 'pa', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB* const buf_pa = leds;')
    expect(cpp).toContain('CRGB _c=ColorFromPalette(paldef_ocean,_n, 255, LINEARBLEND);')
    expect(cpp).toContain('if(_w){')
    expect(cpp).not.toContain('sinf(')
  })

  it('TwinkleFox emits the shared per-pixel hash + twinkle cycle through the palette', () => {
    const tf = node('tf', 'TwinkleFox', 'pattern', { speed: 0.5, density: 0.5, palette: 'party' })
    const cpp = generateCpp([tf, outputNode], [edge('e1', 'tf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB* const buf_tf = leds;')
    expect(cpp).toContain('int _si=_i;')
    expect(cpp).toContain('_h*=0x7feb352dU;')
    expect(cpp).toContain('ColorFromPalette(paldef_party,_tc, 255, LINEARBLEND)')
    expect(cpp).toContain('_px.nscale8_video(_tb)')
    expect(cpp).not.toMatch(/sinf|powf/)
  })

  it('Scanner emits a ping-pong palette beam along the selected axis, with a tail behind it', () => {
    const sc = node('sc', 'Scanner', 'pattern', { speed: 0.45, width: 2, trail: 0.55, axis: 'vertical', palette: 'lava' })
    const cpp = generateCpp([sc, outputNode], [edge('e1', 'sc', 'out', 'frame', 'frame')])
    // The tail is the buffer fading on the trail clock, so it persists.
    expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];   // keeps its pixels between frames')
    expect(cpp).toContain('static double _trail_scT = -1.0, _trail_scOwed = 0.0, _trail_scFrames = 0.0;')
    expect(cpp).toContain('fadeToBlackBy(buf_sc, NUM_LEDS, _by);')
    expect(cpp).toContain('float _travel=_ph<=1.0f?_ph:2.0f-_ph;')
    // The beam lights the whole span it crossed since the last frame.
    expect(cpp).toContain('static float _scPrev_sc=-1.0f;')
    // Read from the bright upper part of the palette, held at its end.
    expect(cpp).toContain('ColorFromPalette(paldef_lava,(uint8_t)((0.3f+0.7f*_travel)*255.0f),255,LINEARBLEND_NOWRAP)')
    expect(cpp).toContain('const int _span=HEIGHT, _across=WIDTH;')
    expect(cpp).toContain('for(int _o=0;_o<_across;_o++) buf_sc[_c*WIDTH+_o]|=_px;')
  })

  it('Confetti emits persistent fade-and-sprinkle palette logic', () => {
    const cf = node('cf', 'Confetti', 'pattern', { speed: 0.45, density: 0.45, trail: 0.35, palette: 'party' })
    const cpp = generateCpp([cf, outputNode], [edge('e1', 'cf', 'out', 'frame', 'frame')])
    expect(cpp).toContain('CRGB buf_cf[NUM_LEDS];   // keeps its pixels between frames')
    expect(cpp).toContain('_tr=0.35;')
    expect(cpp).toContain('static double _trail_cfT = -1.0, _trail_cfOwed = 0.0, _trail_cfFrames = 0.0;')
    expect(cpp).toContain('fadeToBlackBy(buf_cf, NUM_LEDS, _by);')
    // Density alone sets the spawn count; the denormalised Speed is the hue
    // drift of 0.08 turns (20.4 of 255), rounded as Math.round is.
    expect(cpp).toContain('int _spawns=(int)roundf(_den * 0.5f * sqrtf((float)NUM_LEDS));')
    expect(cpp).toContain('if(_spawns<1 && _den > 0.08f) _spawns=1;')
    expect(cpp).toContain('uint8_t _drift=(uint8_t)(uint32_t)(_phase_cf * 20.48f);')
    expect(cpp).toContain('buf_cf[_i] += ColorFromPalette(paldef_party, random8() + _drift, 255, LINEARBLEND);')
  })

  it('Juggle draws fresh multi-dot palette motion each frame and supports the Sinelon count=1 case', () => {
    const jg = node('jg', 'Juggle', 'pattern', { speed: 0.5, count: 1, palette: 'rainbow' })
    const cpp = generateCpp([jg, outputNode], [edge('e1', 'jg', 'out', 'frame', 'frame')])
    // No fade of its own: tails come from a Trails node spliced after it.
    expect(cpp).not.toContain('keeps its pixels between frames')
    expect(cpp).not.toContain('_trail_jg')
    expect(cpp).toContain('const int _dots=1;')
    expect(cpp).toContain('fill_solid(buf_jg,NUM_LEDS,CRGB::Black);')
    expect(cpp).toContain('float _phase=0.0f;')
    expect(cpp).toContain('float _travel=sinf(_phase_jg*(2.5f+_d*0.35f)+_d*0.9f+_phase)*0.5f+0.5f;')
    expect(cpp).toContain('ColorFromPalette(paldef_rainbow, (uint8_t)fmodf((_travel*0.35f+_d/(float)_dots)*255.0f, 255.0f), 255, LINEARBLEND);')
  })

  it('Juggle reads live Count and Speed wires instead of baking their saved values', () => {
    const jg = node('jg', 'Juggle', 'pattern', { speed: 0, count: 1 })
    const count = node('count', 'Math', 'math', { a: 3.6, b: 0 })
    const speed = node('speed', 'Math', 'math', { a: 0.7, b: 0 })
    const cpp = generateCpp([jg, count, speed, outputNode], [
      edge('frame', 'jg', 'out', 'frame', 'frame'),
      edge('count-wire', 'count', 'jg', 'result', 'count'),
      edge('speed-wire', 'speed', 'jg', 'result', 'speed'),
    ])
    expect(cpp).toContain('const float _count=n_count_result;')
    expect(cpp).toContain('isfinite(_count) ? (int)roundf(constrain(_count,1.0f,8.0f)) : 4')
    expect(cpp).toContain('n_speed_result')
    expect(cpp.indexOf('float n_count_result')).toBeLessThan(cpp.indexOf('const float _count='))
    expect(cpp).not.toContain('const int _dots=1;')
  })
})

describe('Saturation / RGBToHSV (codegen)', () => {
  it('Saturation scales sat on the preview wheel', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 200, g: 50, b: 50 })
    const satn = node('satn', 'Saturation', 'composite', { amount: 0 })
    const cpp = generateCpp(
      [sc, satn, outputNode],
      [edge('e1', 'sc', 'satn', 'frame', 'frame'), edge('e2', 'satn', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('float _sm = 0; for (int _i = 0; _i < NUM_LEDS; _i++) buf_satn[_i] = _hsvAdjust(buf_satn[_i], 0.0f, _sm);')
  })

  it('Saturation keeping brightness emits luminance-preserving, rounded channel scaling', () => {
    const sc = node('scb', 'SolidColor', 'pattern', { r: 170, g: 140, b: 120 })
    const cb = node('cb', 'Saturation', 'composite', { amount: 2.5, keepBrightness: true })
    const cpp = generateCpp(
      [sc, cb, outputNode],
      [edge('e1', 'scb', 'cb', 'frame', 'frame'), edge('e2', 'cb', 'out', 'frame', 'frame')],
    )
    expect(cpp).toContain('float _sm = fmaxf(0.0f, 2.5);')
    expect(cpp).toContain('float _l = buf_cb[_i].r * 0.2126f + buf_cb[_i].g * 0.7152f + buf_cb[_i].b * 0.0722f;')
    expect(cpp).toContain('buf_cb[_i].r = (uint8_t)(constrain(_l + (buf_cb[_i].r - _l) * _sm, 0.0f, 255.0f) + 0.5f);')
    expect(cpp).not.toContain('_hsvAdjust')
  })

  it('GradientSampler emits editable fallback swatches when color inputs are unwired', () => {
    const bc = node('bc', 'GradientSampler', 'color', {
      rA: 10, gA: 20, bA: 30,
      rB: 110, gB: 220, bB: 130,
      t: 0.25, mixMode: 'rgb',
    })
    const cpp = generateCpp([bc], [])
    expect(cpp).toContain('CRGB _gsA_bc=CRGB(10, 20, 30),_gsB_bc=CRGB(110, 220, 130);')
    // T is clamped as the preview clamps it, so a wired 1.5 cannot wrap a channel.
    expect(cpp).toContain('float _gsT_bc = constrain(0.25, 0.0f, 1.0f);')
    expect(cpp).toContain('CRGB n_bc_color = CRGB((uint8_t)(_gsA_bc.r*(1-_gsT_bc)+_gsB_bc.r*_gsT_bc+0.5f),(uint8_t)(_gsA_bc.g*(1-_gsT_bc)+_gsB_bc.g*_gsT_bc+0.5f),(uint8_t)(_gsA_bc.b*(1-_gsT_bc)+_gsB_bc.b*_gsT_bc+0.5f));')
  })

  /*
   * Both gradient nodes declare Color A / Color B inputs and the evaluator has
   * always followed them, but the generator baked the rA..bB fields and never
   * looked at the wire — so a Temperature into Color A moved the preview and
   * left the firmware on the default. Exactly the parity break a property
   * input is not allowed to introduce, found while giving the channels
   * themselves sockets.
   */
  it('follows a wire into a gradient end rather than baking the field', () => {
    const temp = node('tp', 'ColorTemperature', 'color', {})
    for (const type of ['GradientFrame', 'GradientSampler'] as const) {
      const grad = node('g', type, type === 'GradientFrame' ? 'pattern' : 'color', {
        rA: 10, gA: 20, bA: 30, rB: 200, gB: 210, bB: 220,
      })
      // The sampler's colour reaches the output through a Solid Color.
      const solid = node('sc', 'SolidColor', 'pattern', {})
      const reader = type === 'GradientFrame'
        ? { nodes: [], edges: [edge('e', 'g', 'out', 'frame', 'frame')] }
        : { nodes: [solid], edges: [edge('e', 'g', 'sc', 'color', 'color'), edge('e0', 'sc', 'out', 'frame', 'frame')] }
      const unwired = generateCpp([grad, ...reader.nodes, outputNode], reader.edges)
      expect(unwired, type).toContain('CRGB(10, 20, 30)')

      const wired = generateCpp([grad, temp, ...reader.nodes, outputNode], [
        ...reader.edges,
        edge('e2', 'tp', 'g', 'color', 'colorA'),
      ])
      expect(wired, type).toContain('n_tp_color')
      // The end that is still a field keeps its swatch; only A moved.
      expect(wired, type).not.toContain('CRGB(10, 20, 30)')
      expect(wired, type).toContain('CRGB(200, 210, 220)')
    }
  })

  it('RGBToHSV emits h/s/v floats via rgb2hsv_approximate', () => {
    const c = node('c', 'CHSV', 'color', { hue: 0, sat: 255, val: 255 })
    const rh = node('rh', 'RGBToHSV', 'color', {})
    const sc = node('sc', 'SolidColor', 'pattern', {})
    const bm = node('bm', 'BrightnessMod', 'composite', {})
    const cpp = generateCpp(
      [c, rh, sc, bm, outputNode],
      [
        edge('e1', 'c', 'rh', 'rgb', 'color'),
        edge('e2', 'sc', 'bm', 'frame', 'frame'),
        edge('e3', 'rh', 'bm', 'v', 'brightness'),
        edge('e4', 'bm', 'out', 'frame', 'frame'),
      ],
    )
    expect(cpp).toContain('CRGB _hsv_rh = n_c_rgb;')
    expect(cpp).toContain('float n_rh_v = _rgbVal(_hsv_rh);')
    // Only V is wired; the hue and saturation ports are never read.
    expect(cpp).not.toContain('n_rh_h')
    expect(cpp).not.toContain('n_rh_s')
  })

  it('RGBToHSV emits its editable color fallback when unwired', () => {
    const rh = node('rh', 'RGBToHSV', 'color', { r: 0, g: 255, b: 0 })
    const cpp = generateCpp([rh], [])
    expect(cpp).toContain('CRGB _hsv_rh = CRGB(0, 255, 0);')
  })
})

describe('EncoderInput (codegen)', () => {
  it('emits a polling quadrature decode with static per-node state', () => {
    const enc = node('enc', 'EncoderInput', 'input', { pinA: 32, pinB: 33, pinSW: 25 })
    const cpp = generateCpp([enc], [])
    expect(cpp).toContain('static int8_t _encLast_enc = 0;')
    expect(cpp).toContain('static float _encPos_enc = 0;')
    // Decoded in a function, called from loop() and from the frame wait, so a
    // step between two frames is not lost.
    expect(cpp).toContain('static void _encPoll_enc() {')
    expect(cpp).toContain('{ _encPoll_enc(); delay(1); }')
    expect(cpp.indexOf('static void _encPoll_enc() {')).toBeLessThan(cpp.indexOf('void _paceFrame(uint32_t periodUs) {'))
    expect(cpp).toContain('digitalRead(32)')
    expect(cpp).toContain('digitalRead(33)')
    // Counted in quadrature steps, published in clicks.
    expect(cpp).toContain('float n_enc_position = _encPos_enc / 4.0f;')
    expect(cpp).toContain('bool n_enc_pressed = digitalRead(25) == LOW;')
  })

  it('omits the reset-on-press latch when resetOnPress is off (the default)', () => {
    const enc = node('enc', 'EncoderInput', 'input', { pinA: 32, pinB: 33, pinSW: 25, resetOnPress: false })
    const cpp = generateCpp([enc], [])
    expect(cpp).not.toContain('_encSwLast_enc')
  })

  it('zeros the running position on a press edge when resetOnPress is on', () => {
    const enc = node('enc', 'EncoderInput', 'input', { pinA: 32, pinB: 33, pinSW: 25, resetOnPress: true })
    const cpp = generateCpp([enc], [])
    expect(cpp).toContain('static bool _encSwLast_enc = false;')
    expect(cpp).toContain('if (n_enc_pressed && !_encSwLast_enc) { _encPos_enc = 0; }')
    expect(cpp).toContain('_encSwLast_enc = n_enc_pressed;')
    // The latch must run before `position` is read out, so the same frame a
    // press lands already reports the reset value.
    expect(cpp.indexOf('_encPos_enc = 0;')).toBeLessThan(cpp.indexOf('float n_enc_position = _encPos_enc / 4.0f;'))
  })
})

describe('RTCInput (codegen)', () => {
  it('emits compile-time-seeded firmware clock support by default', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {})
    const cpp = generateCpp([rtc], [])
    expect(cpp).toContain('struct _RtcDateTime {')
    expect(cpp).toContain('_rtcSeedValid_rtc = _rtcParseBuildStamp(__DATE__, __TIME__, _rtcBuild_rtc);')
    expect(cpp).toContain('static uint64_t _rtcElapsedMillis_rtc = 0;')
    expect(cpp).toContain('n_rtc_valid = true;')
    expect(cpp).toContain('n_rtc_secondsOfDay = (float)_rtcSecondsOfDay_rtc + _rtcMillisRema_rtc / 1000.0f;')
    expect(cpp).toContain('_RtcDateTimeValue n_rtc_dateTime = { n_rtc_valid, n_rtc_synced, n_rtc_stale')
    expect(cpp).not.toContain('_rtcNtpConfigured_rtc')
  })

  it('emits a manual firmware clock seed when requested', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {
      timeSource: 'Manual',
      startYear: 2026,
      startMonth: 12,
      startDay: 31,
      startHour: 23,
      startMinute: 59,
      startSecond: 58,
    })
    const cpp = generateCpp([rtc], [])
    expect(cpp).toContain('_rtcSeedValid_rtc = _rtcValidDateTime(2026, 12, 31, 23, 59, 58);')
    expect(cpp).toContain('_rtcBaseDays_rtc = _rtcDaysFromCivil(2026, 12, 31);')
    expect(cpp).toContain('_rtcBaseSeconds_rtc = (uint32_t)(23) * 3600u + (uint32_t)(59) * 60u + (uint32_t)(58);')
    expect(cpp).not.toContain('_rtcNtpConfigured_rtc')
  })

  it('emits NTP configuration state only for an NTP clock', () => {
    const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'NTP' })
    const cpp = generateCpp([rtc], [])
    expect(cpp).toContain('static bool _rtcNtpConfigured_rtc = false;')
    expect(cpp).toContain('if (_netConnected() && !_rtcNtpConfigured_rtc)')
  })

  it('reads a DS3231 directly over Wire without a third-party RTC library', () => {
    const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'DS3231' })
    const cpp = generateCpp([rtc], [])
    expect(cpp).toContain('#include <Wire.h>')
    expect(cpp).toContain("Wire.begin();  // I2C parts on the board's default SDA/SCL pins")
    expect(cpp).toContain('bool _rtcReadDs3231(_RtcDateTime &out, bool &oscillatorStopped)')
    expect(cpp).toContain('Wire.beginTransmission(0x68);')
    expect(cpp).toContain('oscillatorStopped = (Wire.read() & 0x80u) != 0;')
    expect(cpp).toContain('void _rtcHandleSerialSet()')
    expect(cpp).toContain('FLS_RTC_SET %d-%d-%d %d:%d:%d')
    expect(cpp).toContain('Serial.println(F("RTC clock set successfully")')
    expect(cpp).toContain('Serial.println(F("RTC clock set failed"))')
    expect(cpp).toContain('n_rtc_synced = !_rtcChipStale_rtc;')
    expect(cpp).toContain('n_rtc_stale = _rtcChipStale_rtc;')
    expect(cpp).not.toContain('#include <RTClib.h>')
    expect(cpp).not.toContain('_rtcParseBuildStamp(__DATE__, __TIME__, _rtcBuild_rtc);')
    expect(cpp).not.toContain('_rtcNtpConfigured_rtc')
  })

  it('uses an exact Espressif board profile when its Wire pins differ from the generic target', () => {
    const board = node('board', 'Board', 'input', { profileId: 'seeed-xiao-esp32s3' })
    const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'DS3231' })
    const cpp = generateCpp([board, rtc], [])
    expect(cpp).toContain('Wire.begin(5, 6);  // I2C pins from the parts on the bus')
  })

  it('starts Wire on the DS3231 module\'s pins for a Clock set to DS3231', () => {
    const board = node('board', 'Board', 'input', { profileId: 'seeed-xiao-esp32s3' })
    const module = node('ds3231', 'RtcModule', 'hardware', { sdaPin: 7, sclPin: 8 })
    const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'DS3231' })
    const cpp = generateCpp([board, module, rtc], [])
    expect(cpp).toContain('Wire.begin(7, 8);  // I2C pins from the parts on the bus')
    expect(cpp).toContain('_rtcReadDs3231')
    // A module no Clock reads starts nothing: the sketch carries no I2C for it.
    const idle = generateCpp([board, module, node('rtc', 'RTCInput', 'input', { timeSource: 'NTP' })], [])
    expect(idle).not.toContain('Wire.begin(')
  })
})

describe('ScheduleTrigger (codegen)', () => {
  const clocked = (props: Record<string, unknown>) => generateCpp(
    [node('rtc', 'RTCInput', 'input', {}), node('sch', 'ScheduleTrigger', 'signal', props)],
    [edge('dt', 'rtc', 'sch', 'dateTime', 'dateTime')],
  )

  // The firmware trigger has to fire on the crossing, not while inside a
  // one-second band, or a coarse clock or slow frame drops the day's pulse.
  it('fires a trigger on the crossing and remembers the previous sample', () => {
    const cpp = clocked({ scheduleMode: 'Trigger', start: '18:00' })
    expect(cpp).toContain('static float _schedulePrevSeconds_sch = -1.0f;')
    expect(cpp).toContain('static int32_t _schedulePrevDay_sch = -1;')
    expect(cpp).toContain('float _scheduleSeconds_sch = constrain(n_rtc_dateTime.secondsOfDay, 0.0f, 86399.999f);')
    expect(cpp).toContain('_scheduleSince_sch < 64800.0f && _scheduleSeconds_sch >= 64800.0f')
    expect(cpp).toContain('_schedulePrevSeconds_sch = _scheduleTimeReady_sch ? _scheduleSeconds_sch : -1.0f;')
    // Both sides clamp the calendar date, so the one-pulse-per-day key matches.
    expect(cpp).toContain('constrain((int)roundf(n_rtc_dateTime.day), 1, 31)')
    // Active never rises in Trigger mode, so there are no window edges to track.
    expect(cpp).not.toContain('_schedulePrevActive_sch')
  })

  it('emits window progress with the span baked in, and no trigger state', () => {
    const cpp = clocked({ scheduleMode: 'Window', start: '18:00', end: '20:00' })
    expect(cpp).toContain('float n_sch_progress = 0.0f;')
    // 18:00 → 20:00 is a 7200 s span starting at 64800 s.
    expect(cpp).toContain('n_sch_progress = constrain(_scheduleElapsed_sch / 7200.0f, 0.0f, 1.0f);')
    expect(cpp).toContain('bool _scheduleTimeReady_sch = n_rtc_dateTime.valid;')
    expect(cpp).not.toContain('_scheduleDayKey_sch')
    expect(cpp).not.toContain('_scheduleWeekday_sch')
  })

  it('measures a midnight-wrapping window across the wrap', () => {
    const cpp = clocked({ scheduleMode: 'Window', start: '22:00', end: '02:00' })
    // 22:00 → 02:00 is four hours, and the pre-midnight part is 7200 s long.
    expect(cpp).toContain('n_sch_progress = constrain(_scheduleElapsed_sch / 14400.0f, 0.0f, 1.0f);')
    expect(cpp).toContain('? _scheduleSeconds_sch - 79200.0f : 7200.0f + _scheduleSeconds_sch;')
  })

  it('reads Synced and the weekday only when a rule needs them', () => {
    const cpp = clocked({ scheduleMode: 'Window', start: '09:00:30', end: '17:30', requireSync: true, dayMode: 'Custom', saturday: false, sunday: false })
    expect(cpp).toContain('bool _scheduleTimeReady_sch = n_rtc_dateTime.valid && n_rtc_dateTime.synced;')
    expect(cpp).toContain('int _scheduleWeekday_sch = constrain((int)roundf(n_rtc_dateTime.weekday), 0, 6);')
    // Monday to Friday: bits 1-5.
    expect(cpp).toContain('bool _scheduleDayAllowed_sch = (62u >> _scheduleWeekday_sch) & 1u;')
    expect(cpp).toContain('_scheduleSeconds_sch >= 32430.0f')
  })

  it('emits only low outputs when no clock is wired', () => {
    const cpp = generateCpp([node('sch', 'ScheduleTrigger', 'signal', { scheduleMode: 'Window' })], [])
    expect(cpp).toContain('bool n_sch_active = false;')
    expect(cpp).not.toContain('_schedule')
  })

  // An unreadable time falls back to the field's default on both sides.
  it('falls back to the default time for an unreadable field', () => {
    expect(clocked({ scheduleMode: 'Window', start: '25:00', end: '23:00' })).toContain('_scheduleSeconds_sch >= 64800.0f')
  })
})

describe('ClockDisplay (codegen)', () => {
  it('reads time and health through the DateTime connection', () => {
    const rtc = node('rtc', 'RTCInput', 'input', { timeSource: 'DS3231' })
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital + Date' })
    const cpp = generateCpp([rtc, clk, outputNode], [
      edge('dt', 'rtc', 'clk', 'dateTime', 'dateTime'),
      edge('frame', 'clk', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('(n_rtc_dateTime.valid && n_rtc_dateTime.synced && !n_rtc_dateTime.stale)')
    expect(cpp).toContain('n_rtc_dateTime.secondsOfDay')
    expect(cpp).toContain('n_rtc_dateTime.day')
    expect(cpp).toContain('n_rtc_dateTime.month')
  })

  it('emits a dynamic bitmap text renderer for RTC-fed clock/date modes', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {})
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital + Date' })
    const cpp = generateCpp([rtc, clk, outputNode], [
      edge('e1', 'rtc', 'clk', 'dateTime', 'dateTime'),
      edge('e5', 'clk', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('auto _clkCols = [&](char _ch, uint8_t *_cols)')
    expect(cpp).toContain('snprintf(_clkSub_clk, sizeof(_clkSub_clk), "%02d.%02d", (int)(n_rtc_dateTime.day), (int)(n_rtc_dateTime.month))')
    expect(cpp).toContain('if ((n_rtc_dateTime.valid && n_rtc_dateTime.synced && !n_rtc_dateTime.stale))')
    expect(cpp).toContain('_clkText(_clkMain_clk')
  })

  // The runtime glyph table has to come from the shared bitmap font, not a
  // hand-written copy, or preview and firmware can drift apart silently.
  it('bakes its glyph table from the shared font', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {})
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital HH:MM' })
    const cpp = generateCpp([rtc, clk, outputNode], [
      edge('e1', 'rtc', 'clk', 'dateTime', 'dateTime'),
      edge('e2', 'clk', 'out', 'frame', 'frame'),
    ])
    const chars = /static const char _clkChars_clk\[\] PROGMEM = "([^"]+)";/.exec(cpp)?.[1] ?? ''
    expect(chars).not.toHaveLength(0)
    const table = /static const uint8_t _clkGlyphs_clk\[\]\[3\] PROGMEM = \{(.+)\};/.exec(cpp)?.[1] ?? ''
    const rows = table.split('}, ').map((row) => row.replace(/[{}]/g, '').split(',').map(Number))
    expect(rows).toHaveLength(chars.length)
    for (let i = 0; i < chars.length; i++) {
      expect(rows[i]).toEqual(textColumns(chars[i], DEFAULT_FONT, 0))
    }
  })

  it('scales the analog face radius by matrix size only when scaleWithMatrix is on', () => {
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Analog', radius: 6 })
    const cpp = generateCpp([clk, outputNode], [edge('e1', 'clk', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _clkRad_clk = fl::max(2.0f, 6);')

    const scaled = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Analog', radius: 6, scaleWithMatrix: true })
    const scaledCpp = generateCpp([scaled, outputNode], [edge('e1', 'clk', 'out', 'frame', 'frame')])
    // The shorter side, or a one-row strip's length (sizingSide).
    expect(scaledCpp).toContain('float _clkRad_clk = fl::max(2.0f, 6*((fl::min(WIDTH,HEIGHT)==1?fl::max(WIDTH,HEIGHT):fl::min(WIDTH,HEIGHT))/16.0f));')
  })

  // Wiring the time but not the valid flag used to preview a running clock and
  // then flash permanent dashes.
  it('reads health from a wired DateTime, and shows dashes with none', () => {
    const rtc = node('rtc', 'RTCInput', 'input', {})
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital HH:MM' })
    const wired = generateCpp([rtc, clk, outputNode], [
      edge('e1', 'rtc', 'clk', 'dateTime', 'dateTime'),
      edge('e2', 'clk', 'out', 'frame', 'frame'),
    ])
    expect(wired).toContain('if ((n_rtc_dateTime.valid && n_rtc_dateTime.synced && !n_rtc_dateTime.stale)) snprintf(_clkMain_clk')
    const bare = generateCpp([clk, outputNode], [edge('e1', 'clk', 'out', 'frame', 'frame')])
    expect(bare).not.toContain('snprintf(_clkMain_clk, sizeof(_clkMain_clk), "%02d:%02d"')
  })

  it('draws the wired Seconds on the stopwatch/timer faces, with no transport state of its own', () => {
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' })
    const tmr = node('tmr', 'Timer', 'signal', { mode: 'Timer', durationSec: 90 })
    const cpp = generateCpp([tmr, clk, outputNode], [edge('e0', 'tmr', 'clk', 'seconds', 'seconds'), edge('e1', 'clk', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _clkShow_clk = constrain((isfinite(n_tmr_seconds) ? n_tmr_seconds : 0.0f), 0.0f, 359999.0f);')
    expect(cpp).toContain('snprintf(_clkMain_clk, sizeof(_clkMain_clk), "%02d:%02d"')
    expect(cpp).not.toContain('_clkRemaining_clk')
    expect(cpp).not.toContain('_clkElapsed_clk')
    expect(cpp).not.toContain('n_clk_seconds')
    expect(cpp).not.toContain('n_clk_done')
  })

  it('an unwired Seconds draws zero', () => {
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Stopwatch' })
    const cpp = generateCpp([clk, outputNode], [edge('e1', 'clk', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _clkShow_clk = 0.0f;')
  })
})

describe('Timer (codegen)', () => {
  const build = (props: Record<string, unknown>, wires: Array<[string, string]> = []) => {
    const tmr = node('tmr', 'Timer', 'signal', props)
    const clk = node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Timer' })
    return generateCpp([node('src', 'Interval', 'signal', {}), tmr, clk, outputNode], [
      edge('e0', 'tmr', 'clk', 'seconds', 'seconds'), edge('e1', 'clk', 'out', 'frame', 'frame'),
      ...wires.map(([port, target], i) => edge(`w${i}`, 'src', 'tmr', port, target)),
    ])
  }

  it('emits millis-driven countdown state that reads only what a Timer needs', () => {
    const cpp = build({ mode: 'Timer', durationSec: 90 })
    expect(cpp).toContain('uint32_t _tmrNow_tmr = millis();')
    expect(cpp).toContain('float _tmrDur_tmr = 90.0f;')
    expect(cpp).toContain('_tmrAcc_tmr = _tmrAcc_tmr > _tmrDt_tmr ? _tmrAcc_tmr - _tmrDt_tmr : 0u;')
    expect(cpp).toContain('static uint32_t _tmrAcc_tmr = 0;')
    // Run is fixed on and Reset is never wired, so neither carries any code.
    expect(cpp).not.toContain('if (true)')
    expect(cpp).not.toContain('_tmrPrevReset_tmr')
  })

  it('a Stopwatch carries no Duration state and never finishes', () => {
    const cpp = build({ mode: 'Stopwatch', durationSec: 90 })
    expect(cpp).toContain('_tmrAcc_tmr = _tmrAcc_tmr + _tmrDt_tmr;')
    expect(cpp).not.toContain('_tmrDur_tmr')
    expect(cpp).not.toContain('_tmrLastDur_tmr')
  })

  it('wired Reset adds the edge detector and a false Run drops the count', () => {
    const off = build({ mode: 'Timer', run: false })
    // The count is pruned entirely: nothing ever advances it.
    expect(off).not.toContain('_tmrDt_tmr')
    const cpp = build({ mode: 'Timer' }, [['pulse', 'reset']])
    expect(cpp).toContain('static bool _tmrPrevReset_tmr = false;')
    expect(cpp).toContain('if (_tmrReset_tmr && !_tmrPrevReset_tmr)')
  })

  it('a graph without a Timer emits no timer code', () => {
    const cpp = generateCpp([node('clk', 'ClockDisplay', 'pattern', { displayMode: 'Digital HH:MM' }), outputNode], [edge('e1', 'clk', 'out', 'frame', 'frame')])
    expect(cpp).not.toContain('_tmr')
  })
})

describe('bypassed nodes (codegen)', () => {
  // The generic `node()` helper leaves inputs/outputs empty; bypass needs the
  // real frame/field port lists to find a matching pass-through pair.
  const withPorts = (n: StudioNode, inputs: { id: string; dataType: string }[], outputs: { id: string; dataType: string }[]) => {
    ;(n.data as unknown as { inputs: unknown; outputs: unknown }).inputs = inputs
    ;(n.data as unknown as { inputs: unknown; outputs: unknown }).outputs = outputs
    return n
  }

  it('a bypassed frame node copies its input buffer instead of rendering its own effect', () => {
    const sc = node('sc', 'SolidColor', 'pattern', { r: 255, g: 0, b: 0 })
    const bm = withPorts(
      node('bm', 'BrightnessMod', 'composite', { brightness: 0, bypassed: true }),
      [{ id: 'frame', dataType: 'frame' }, { id: 'brightness', dataType: 'float' }],
      [{ id: 'frame', dataType: 'frame' }],
    )
    const cpp = generateCpp([sc, bm, outputNode], [
      edge('e1', 'sc', 'bm', 'frame', 'frame'),
      edge('e2', 'bm', 'out', 'frame', 'frame'),
    ])
    // The bypass passes its source through, rendered straight into `leds`.
    expect(cpp).toContain('CRGB* const buf_sc = leds;')
    expect(cpp).not.toContain('::memmove(buf_bm, buf_sc,')
    // The node's own brightness-scaling logic must not run.
    expect(cpp).not.toContain('nscale8')
  })

  it('a bypassed field node memcpys its input field buffer', () => {
    const fn = node('fn', 'FieldNoise', 'pattern', { speed: 0.4, scale: 0.3, octaves: 3 })
    const fw = withPorts(
      node('fw', 'FieldTransform', 'composite', { spin: 10, bypassed: true }),
      [{ id: 'field', dataType: 'field' }, { id: 'angle', dataType: 'float' }],
      [{ id: 'field', dataType: 'field' }],
    )
    const f2f = node('f2f', 'FieldToFrame', 'pattern', { palette: 'ocean' })
    const cpp = generateCpp([fn, fw, f2f, outputNode], [
      edge('e1', 'fn', 'fw', 'field', 'field'),
      edge('e2', 'fw', 'f2f', 'field', 'field'),
      edge('e3', 'f2f', 'out', 'frame', 'frame'),
    ])
    // A bypass is a copy of a source nothing else reads, so it shares it.
    expect(cpp).toContain('float* const field_fw = field_fn;   // shares its storage')
    expect(cpp).not.toContain('memcpy(field_fw, field_fn,')
  })
})

describe('generateCpp — BeatFlash', () => {
  const beat = node('beat', 'ButtonBank', 'input', { buttons: singleButtonRow(0) })
  const base = node('base', 'SolidColor', 'pattern', { r: 10, g: 20, b: 30 })
  const flash = (id: string, props: Record<string, unknown>) => generateCpp([beat, base, node(id, 'BeatFlash', 'pattern', props)], [
    edge('e1', 'beat', id, FIRST_BUTTON_HANDLE, 'beat'),
    edge('e2', 'base', id, 'frame', 'frame'),
  ])

  it('defaults to a solid CRGB flash colour, lightened, fired on a rising edge and timed by the clock', () => {
    const cpp = flash('bf', {})
    expect(cpp).toContain('CRGB(255, 255, 255)')
    expect(cpp).toContain('if (_fBeat_bf && !_flashPrev_bf) _flashRise_bf = true;')
    // Above 1 the flash would grow instead of fading and never let go; the
    // share is kept per 60th of a second, whatever the loop rate.
    expect(cpp).toContain('_fDecay_bf = constrain(0.85,0.0f,1.0f);')
    expect(cpp).toContain('else _flash_bf *= (_fDecay_bf>0.0f?powf(_fDecay_bf,_flashbfDt*60.0f):0.0f);')
    expect(cpp).toContain('_flash_bf * 0.45')
    expect(cpp).not.toContain('ColorFromPalette(paldef_rainbow')
    // Lighten adds only the part of the flash colour above the base pixel.
    expect(cpp).toContain('qadd8(buf_bf[_i].r, (uint8_t)constrain(((float)_fc_bf.r - buf_bf[_i].r) * _feff_bf, 0.0f, 255.0f))')
  })

  it('samples a palette instead of the solid colour when Color is Palette', () => {
    const cpp = flash('bf2', { colorSource: 'palette', palette: 'ocean' })
    expect(cpp).toContain('ColorFromPalette(paldef_ocean')
    expect(cpp).not.toContain('CRGB(255, 255, 255)')
    expect(flash('bf2s', { colorSource: 'solid', palette: 'ocean' })).not.toContain('ColorFromPalette(paldef_ocean')
  })

  it('Replace overwrites the pixel outright instead of blending', () => {
    const cpp = flash('bf3', { flashMode: 'replace', r: 0, g: 255, b: 0 })
    expect(cpp).toContain('CRGB(0, 255, 0)')
    expect(cpp).toMatch(/buf_bf3\[_i\] = CRGB\(/)
  })

  it('Add adds the flash colour without subtracting the base', () => {
    expect(flash('bf4', { flashMode: 'add' })).toContain('qadd8(buf_bf4[_i].r, (uint8_t)constrain(_fc_bf4.r * _feff_bf4, 0.0f, 255.0f))')
  })
})

describe('KickShock / PercussionBlobs / RainRipples pool-spawner codegen', () => {
  it('KickShock consumes its tiles input and remaps pixels into tile-local coordinates', () => {
    const tiles = node('tiles', 'Random', 'signal', { min: 2, max: 4 })
    const ks = node('ksTiles', 'KickShock', 'pattern', {})
    const cpp = generateCpp([tiles, ks, outputNode], [
      edge('tilesEdge', 'tiles', 'ksTiles', 'value', 'tiles'),
      edge('outEdge', 'ksTiles', 'out', 'frame', 'frame'),
    ])
    expect(cpp).toContain('roundf((isfinite(n_tiles_value) ? n_tiles_value : 0.0f))')
    expect(cpp).toContain('int32_t _ksT=_tiles')
    expect(cpp).toContain('((((2*_x+1)*_ksT)%(2*WIDTH))*8)/_ksT-8')
  })

  it('KickShock bakes count into the static array size and combine mode', () => {
    const ks = node('ks', 'KickShock', 'pattern', { count: 5, blendMode: 'max' })
    const cpp = generateCpp([ks, outputNode], [edge('e', 'ks', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_ksBorn_ks[5]')
    expect(cpp).toContain('_ksX_ks[5]')
    expect(cpp).toContain('%5)')
    expect(cpp).toContain('if(_c>_w) _w=_c;')
    expect(cpp).not.toContain('_w+=(_g*_ksFd[_k])>>15;')
  })

  it('KickShock defaults to additive combine and count=8', () => {
    const ks = node('ks2', 'KickShock', 'pattern', {})
    const cpp = generateCpp([ks, outputNode], [edge('e', 'ks2', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_ksBorn_ks2[8]')
    expect(cpp).toContain('_w+=(_g*_ksFd[_k])>>15;')
    expect(cpp).not.toMatch(/sqrtf\(_rdx|expf\(/)
  })

  it('KickShock divides speed by decay so total ring travel stays constant', () => {
    const ks = node('ks3', 'KickShock', 'pattern', { decay: 2 })
    const cpp = generateCpp([ks, outputNode], [edge('e', 'ks3', 'out', 'frame', 'frame')])
    // Both the divisor and the ring lifetimes read the one decay local, so
    // the relationship holds whatever is driving it.
    expect(cpp).toContain('float _ksLife=fmaxf(0.05f, 2);')
    expect(cpp).toContain('/_ksLife, _spdS=_spdK*1.8f;')
    expect(cpp).toContain('_lifeK=1.9f*_ksLife')
  })

  it('KickShock spawnSpread=0 keeps every ring spawn at the shared centre', () => {
    const ks = node('ks4', 'KickShock', 'pattern', {})
    const cpp = generateCpp([ks, outputNode], [edge('e', 'ks4', 'out', 'frame', 'frame')])
    expect(cpp).toContain('float _ksSpread=0.0f;')
    expect(cpp).toContain('-_ksCx)*_ksSpread')
  })

  it('PercussionBlobs bakes only count, and scales its radii and lifetimes live', () => {
    const pb = node('pb', 'PercussionBlobs', 'pattern', { count: 6, size: 2, decay: 0.5, blendMode: 'max' })
    const cpp = generateCpp([pb, outputNode], [edge('e', 'pb', 'out', 'frame', 'frame')])
    // The pool length is fixed when the sketch is built; the per-kind radii
    // and lifetimes are the authored ratios scaled by a live multiplier.
    expect(cpp).toContain('_pbx_pb[6]')
    expect(cpp).toContain('float _pbSize=fmaxf(0.1f, 2);')
    expect(cpp).toContain('float _pbLife=fmaxf(0.05f, 0.5);')
    expect(cpp).toContain('_pr[3]={0.34f*_pbSize,0.2f*_pbSize,0.1f*_pbSize}')
    expect(cpp).toContain('_pl[3]={1.4f*_pbLife,0.7f*_pbLife,0.35f*_pbLife}')
    expect(cpp).toContain('_field=fl::max(_field,')
  })

  it('PercussionBlobs defaults to additive combine', () => {
    const pb = node('pb2', 'PercussionBlobs', 'pattern', {})
    const cpp = generateCpp([pb, outputNode], [edge('e', 'pb2', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_field+=_pbAmp[_bl]/')
  })

  it('RainRipples bakes only count, reads the multipliers, and defaults to max combine', () => {
    const rr = node('rr', 'RainRipples', 'pattern', { count: 4, thickness: 2, decay: 0.5 })
    const cpp = generateCpp([rr, outputNode], [edge('e', 'rr', 'out', 'frame', 'frame')])
    // `count` is the length of the static ripple arrays, so it is still fixed
    // when the sketch is built; the multipliers are per-frame locals.
    expect(cpp).toContain('_rrx_rr[4]')
    expect(cpp).toContain('float _rrLife=fmaxf(0.05f, 0.5);')
    expect(cpp).toContain('float _rrBand=fmaxf(0.05f, 2);')
    expect(cpp).toContain('_life=(1.6f/_spd)*_rrLife')
    expect(cpp).toContain('_band=(0.9f+(1.0f-_strength)*0.6f)*_rrBand')
    expect(cpp).toContain('_v=fl::max(_v,_ring*_rrFade[_r]); }')
  })

  it('RainRipples follows a wire into a multiplier', () => {
    const rr = node('rrw', 'RainRipples', 'pattern', {})
    const wave = node('w', 'Wave', 'signal', {})
    const cpp = generateCpp(
      [rr, wave, outputNode],
      [edge('e', 'rrw', 'out', 'frame', 'frame'), edge('k', 'w', 'rrw', 'value', 'thickness')],
    )
    expect(cpp).toContain('float _rrBand=fmaxf(0.05f, (isfinite(n_w_value) ? n_w_value : 0.0f));')
  })

  it('RainRipples blendMode="add" switches to additive combine', () => {
    const rr = node('rr2', 'RainRipples', 'pattern', { blendMode: 'add' })
    const cpp = generateCpp([rr, outputNode], [edge('e', 'rr2', 'out', 'frame', 'frame')])
    expect(cpp).toContain('_v+=_ring*_rrFade[_r];')
  })

  it('RainRipples spawnSpread defaults to 1 (fully random)', () => {
    const rr = node('rr3', 'RainRipples', 'pattern', {})
    const btn = node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(7) })
    const cpp = generateCpp([rr, btn, outputNode], [edge('e', 'rr3', 'out', 'frame', 'frame'), edge('t', 'btn', 'rr3', FIRST_BUTTON_HANDLE, 'trigger')])
    expect(cpp).toContain('float _rrSpread=1.0f;')
    expect(cpp).toContain('-_rrCx)*_rrSpread')
  })
})

describe('show-pipeline nodes in a normal sketch', () => {
  // These five have no emit() case by design — a different generator handles
  // them. The default branch used to label them "not yet supported in code
  // gen", which two shipped starters baked into their exported .ino.
  const SHOW_PIPELINE = ['MusicLibrary', 'PerformanceGenerator', 'SDCard', 'PatternCollection', 'TransitionPool']

  it('explains where each one is handled instead of calling it unsupported', () => {
    for (const type of SHOW_PIPELINE) {
      const cpp = generateCpp([node(`n-${type}`, type, 'show', {})], [])
      expect(cpp, type).toContain(`// ${type} —`)
      expect(cpp, type).not.toContain('not yet supported')
    }
  })

  describe('dead-branch pruning', () => {
    // emit() used to run over every node on the canvas, so a parked pattern got
    // a global buffer and a full render in loop() — executing every frame, after
    // FastLED.show(), on pixels nothing displays.
    const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5 })
    const live = node('live', 'Rainbow', 'pattern')

    it('emits nothing for a node that cannot reach an output', () => {
      const cpp = generateCpp([out, live, node('orphan', 'Fire', 'pattern')],
        [edge('e1', 'live', 'out', 'frame', 'frame')])
      expect(cpp).not.toContain('buf_orphan')
      expect(cpp).not.toContain('_fireHeat_orphan')
      expect(cpp).toContain('fill_rainbow(buf_live')
    })

    it('drops a whole branch whose end feeds nothing', () => {
      const cpp = generateCpp(
        [out, live, node('d1', 'Fire', 'pattern'), node('d2', 'Blur2D', 'pattern')],
        [edge('e1', 'live', 'out', 'frame', 'frame'), edge('e2', 'd1', 'd2', 'frame', 'frame')],
      )
      expect(cpp).not.toContain('buf_d1')
      expect(cpp).not.toContain('buf_d2')
      // …including the XYMap only the dropped Blur2D needed.
      expect(cpp).not.toContain('XYMap')
    })

    it('does not emit the audio engine for a MicInput wired to nothing', () => {
      const board = node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1' })
      const cpp = generateCpp([board, out, live, node('mic', 'MicInput', 'hardware', {})],
        [edge('e1', 'live', 'out', 'frame', 'frame')])
      expect(cpp).not.toContain('void setupAudio()')
      expect(cpp).not.toContain('CreateInmp441')
    })

    it('keeps the Board node, which is configuration rather than dataflow', () => {
      const board = node('board', 'Board', 'hardware', { profileId: 'espressif-esp32-s3-devkitc-1' })
      const mic = node('mic', 'MicInput', 'hardware', {})
      const fft = node('fft', 'FFTAnalyzer', 'audio', {})
      const bp = node('bp', 'BassPulse', 'pattern', {})
      const cpp = generateCpp([board, mic, fft, bp, out], [
        edge('e1', 'mic', 'fft', 'audio', 'audio'),
        edge('e2', 'fft', 'bp', 'bass', 'bass'),
        edge('e3', 'bp', 'out', 'frame', 'frame'),
      ])
      expect(cpp).toContain('CreateInmp441')
    })

    it('leaves a graph with no output alone', () => {
      // Nothing to walk back from; validateGraph reports the missing output.
      expect(generateCpp([node('m', 'Math', 'math', { mathOp: 'add', a: 1, b: 2 })], []))
        .toContain('n_m_result')
    })
  })

  describe('terminal buffer alias', () => {
    const out = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5 })

    it('renders the node feeding the output straight into leds', () => {
      const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), out],
        [edge('e1', 'sc', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGB* const buf_sc = leds;')
      expect(cpp).not.toContain('CRGB buf_sc[NUM_LEDS];')
      expect(cpp).not.toContain('::memmove(leds, buf_sc,')
    })

    it('keeps a real buffer when the frame also feeds something else', () => {
      // A second consumer reads that buffer, so it cannot be the output array.
      const cpp = generateCpp(
        [node('sc', 'SolidColor', 'pattern'), node('fd', 'BrightnessMod', 'composite'), out],
        [
          edge('e1', 'sc', 'out', 'frame', 'frame'),
          edge('e2', 'sc', 'fd', 'frame', 'frame'),
        ],
      )
      expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];')
      expect(cpp).toContain('::memmove(leds, buf_sc,')
    })

    it('keeps a real buffer when the output remaps pixels on the way out', () => {
      const serp = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5, serpentine: true })
      const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), serp],
        [edge('e1', 'sc', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];')
      expect(cpp).toContain('leds[XY(_x, _y)] = buf_sc[_y * WIDTH + _x]')
    })

    it('keeps a real buffer when supersampling downscales into leds', () => {
      const ssOut = node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 5, renderResolution: '2x smooth' })
      const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), ssOut],
        [edge('e1', 'sc', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGB buf_sc[NUM_LEDS];')
    })

    it('does not shadow leds inside a Code node that aliases the output', () => {
      // Wired, the Code node reseeds its buffer every frame, so it may alias.
      const code = node('cd', 'Code', 'pattern', { code: 'leds[0] = CRGB::Red;' })
      const cpp = generateCpp([node('sc', 'SolidColor', 'pattern'), code, out], [
        edge('e0', 'sc', 'cd', 'frame', 'frame'),
        edge('e1', 'cd', 'out', 'frame', 'frame'),
      ])
      expect(cpp).toContain('CRGB* const buf_cd = leds;')
      expect(cpp).not.toContain('CRGB* leds = leds;')
    })

    it('keeps a real buffer when the terminal node carries pixels between frames', () => {
      // An unwired Code node fades its own last frame. Aliased, the output's
      // in-place dimmer would compound into that state every frame.
      const code = node('cd', 'Code', 'pattern', { code: 'fadeToBlackBy(leds, NUM_LEDS, 20);' })
      const cpp = generateCpp([code, out], [edge('e1', 'cd', 'out', 'frame', 'frame')])
      expect(cpp).toContain('CRGB buf_cd[NUM_LEDS];   // keeps its pixels between frames')
      expect(cpp).not.toContain('CRGB* const buf_cd = leds;')
      expect(cpp).toContain('::memmove(leds, buf_cd, sizeof(CRGB) * NUM_LEDS);')
    })
  })

  it('still flags a genuinely unknown node type as unsupported', () => {
    const cpp = generateCpp([node('mystery', 'NotARealNode', 'pattern', {})], [])
    expect(cpp).toContain('NotARealNode — not yet supported in code gen')
  })
})

describe('generated-comment escaping', () => {
  // Node labels reach the sketch as `// Physical wiring map for <label>.` in
  // the multi-output branch. A newline there would end the comment and turn
  // the rest of the label into code.
  it('cannot break out of a // comment via a node label', () => {
    const evil = 'Panel A\n#include <evil.h>\nvoid pwn() { }'
    const a = { ...node('outA', 'MatrixOutput', 'output', { width: 8, height: 8, serpentine: true, dataPin: 5 }) }
    a.data.label = evil
    const b = node('outB', 'MatrixOutput', 'output', { width: 8, height: 8, serpentine: true, dataPin: 6 })
    const src = node('sc', 'SolidColor', 'pattern', { r: 1, g: 2, b: 3 })
    const cpp = generateCpp(
      [src, a, b],
      [edge('e1', 'sc', 'frame', 'outA', 'frame'), edge('e2', 'sc', 'frame', 'outB', 'frame')],
      // A solid fill never reads the map, so pruning would take the comment too.
      {}, { deferPruning: true },
    )

    // The label's text may still appear — inside the comment, which is fine.
    // What must never happen is it occupying a line of its own as real code.
    const lines = cpp.split('\n').map((l) => l.trim())
    expect(lines.some((l) => l.startsWith('#include <evil.h>'))).toBe(false)
    expect(lines.some((l) => l.startsWith('void pwn()'))).toBe(false)

    // It is flattened onto the single comment line instead, still readable.
    const commentLines = lines.filter((l) => l.startsWith('// Physical wiring map for'))
    expect(commentLines.some((l) => l.includes('Panel A') && l.includes('void pwn()'))).toBe(true)
  })
})

describe('starter templates', () => {
  it('never generate a sketch claiming a supported node is unsupported', async () => {
    const { STARTER_TEMPLATES } = await import('../../state/patterns/starterTemplates')
    const { generateShowSketch, isPatternShow } = await import('../showGenerator')
    for (const template of STARTER_TEMPLATES) {
      const graph = template.build()
      const opts = { displayDocuments: graph.displayDocuments }
      const code = isPatternShow(graph.nodes, graph.edges)
        ? generateShowSketch(graph.nodes, graph.edges, {}, opts)
        : generateCpp(graph.nodes, graph.edges, {}, opts)
      expect(code, template.id).not.toContain('not yet supported')
    }
  })
})

/*
 * A direct action wire has to reach the pixels, not just the latch.
 *
 * `outputRuntimeEmit` decided whether to emit the run-time block from whether
 * anything could move the latch, and asked only about the `controls` bundle.
 * A button wired straight to Toggle blackout therefore emitted its latch,
 * flipped `_ledOn_`, and emitted nothing that read it: the preview blacked the
 * fixture out and the device carried on lit. Silent, and only visible on a
 * bench — which is the class of parity break these generators exist to avoid.
 *
 * Asserted through the pixels rather than through the latch, because the latch
 * was always correct; what was missing was a reader.
 */
describe('direct LED output actions reach the fixture', () => {
  const graph = (targetHandle: string) => ({
    nodes: [
      node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 27 }),
      node('fill', 'SolidColor', 'pattern'),
      node('btn', 'ButtonBank', 'input', { buttons: singleButtonRow(12) }),
    ],
    edges: [
      edge('f', 'fill', 'out', 'frame', 'frame'),
      edge('a', 'btn', 'out', FIRST_BUTTON_HANDLE, targetHandle),
    ],
  })

  it.each(['ledToggle', 'brightnessUp', 'brightnessDown'])('emits a reader for %s', (handle) => {
    const { nodes, edges } = graph(handle)
    const loop = generateCpp(nodes, edges).split('void loop() {')[1]
    // The latch moves...
    expect(loop).toContain('{ // LED output controls latch')
    // ...and something downstream acts on where it moved to.
    expect(loop).toContain('{ // LED output run-time controls')
    expect(loop).toContain('if (!(_ledOn_out))')
    expect(loop).toContain('_ledLevel_out')
  })

  it('still emits nothing for an output nobody has touched', () => {
    const loop = generateCpp(
      [node('out', 'MatrixOutput', 'output', { width: 8, height: 8, dataPin: 27 }), node('fill', 'SolidColor', 'pattern')],
      [edge('f', 'fill', 'out', 'frame', 'frame')],
    ).split('void loop() {')[1]
    expect(loop).not.toContain('LED output run-time controls')
    expect(loop).not.toContain('LED output controls latch')
  })
})

/*
 * A seed has to reshuffle the same cells in the preview and on the LEDs. The
 * emitted `_worleyHash(...)` call names its cell offsets and its seed, and
 * random.test.ts holds `worleyHash` to a BigInt model of that C function, so
 * the preview's value for each cell must be `worleyHash` of exactly the
 * arguments read back out of the sketch. Gabor Noise once hashed with
 * `seededHash` in the preview while its sketch shifted time instead; Reaction
 * Diffusion seeded its patch three different ways.
 */
describe('seeded cells agree between preview and sketch', () => {
  const calls = (cpp: string) => [...cpp.matchAll(/_worleyHash\(_(x|cx)([+-]\d+)?,_(y|cy)([+-]\d+)?,(\d+)u\)/g)]
    .map((match) => ({ dx: Number(match[2] ?? 0), dy: Number(match[4] ?? 0), seed: Number(match[5]) }))

  it.each([0, 9, 4321])('Gabor Noise with seed %i', (seed) => {
    const sketch = generateCpp([node('g', 'Noise', 'pattern', { noiseType: 'gabor', seed }), outputNode], [edge('e', 'g', 'out', 'frame', 'frame')])
    const [first, second] = calls(sketch)
    expect([first, second]).toEqual([{ dx: 0, dy: 0, seed }, { dx: 31, dy: -17, seed }])
    // The seed no longer shifts time, which the preview never did.
    expect(sketch).toContain('cosf(6.2831853f*_fr*_proj+_phase_g+_h*6.2831853f)')
    for (let cx = -4; cx <= 12; cx++) for (let cy = -4; cy <= 12; cy++) {
      expect(gaborCellHashes(cx, cy, seed), `${cx},${cy}`).toEqual([
        worleyHash(cx + first.dx, cy + first.dy, first.seed),
        worleyHash(cx + second.dx, cy + second.dy, second.seed),
      ])
    }
  })

  it.each([0, 9, 4321])('Reaction Diffusion with seed %i', (seed) => {
    const sketch = generateCpp([node('rd', 'ReactionDiffusion', 'pattern', { seed }), outputNode], [edge('e', 'rd', 'out', 'frame', 'frame')])
    // The hash is emitted even unseeded: the patch hashes at seed 0 too.
    expect(sketch).toContain('float _worleyHash(int x, int y, uint32_t seed) {')
    const patch = sketch.match(/\]=(\d+\.\d+)f\+_worleyHash\(_x,_y,(\d+)u\)\*(\d+\.\d+)f;/)
    expect(patch).not.toBeNull()
    const [, base, emittedSeed, span] = patch!
    expect(Number(emittedSeed)).toBe(seed)
    for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
      expect(reactionDiffusionSeedV(x, y, seed), `${x},${y}`)
        .toBe(Math.fround(Number(base) + worleyHash(x, y, Number(emittedSeed)) * Number(span)))
    }
  })
})
