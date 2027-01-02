import { describe, it, expect } from 'vitest'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'
import { generatePlayerSketch, playerConfigFromGraph, playerControlsFromGraph, playerParticlesFromGraph } from '../playerSketchGenerator'
import { undeclaredPlayerNames } from '../../test-utils/emittedDeclarations'
import { FRAME_SAMPLE_HELPER_CPP } from '../helpers/frameSampleHelperCpp'
import { patternRenderersUseAudio } from '../showGenerator'
import { musicPlayerTiming } from '../../state/player/musicPlayerTiming'

// The show's LED target comes off a wire now — the generator's `frame` into an
// output's `frame` — so a fixture that wants its MatrixOutput read has to say
// so, exactly like a real graph does. Without the edge there is no target and
// the config falls back to defaults, which is the point of the change.
const SHOW_EDGE = [{ source: 'pg', target: 'mo', sourceHandle: 'frame', targetHandle: 'frame' }]
const generator = { id: 'pg', data: { nodeType: 'PerformanceGenerator', properties: {} } }

describe('playerSketchGenerator', () => {
  it.each([
    { audioEnvelope: false, decoderTap: false, fades: false },
    // A Music Player opens no show file, so a baked envelope has nothing to read.
    { audioEnvelope: true, decoderTap: false, fades: false },
    { audioEnvelope: false, decoderTap: true, fades: true },
  ])('only fades generic collections with audio analysis (%j)', ({ audioEnvelope, decoderTap, fades }) => {
    const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true, audioEnvelope, decoderTap })
    expect(sketch.includes('float audioEnergy = constrain((_audioBass')).toBe(fades)
    expect(sketch.includes('constrain(patternFade * 255.0f')).toBe(fades)
    expect(/float\s+_audioBass\b/.test(sketch)).toBe(fades)
  })

  // A show-file player takes its song's baked envelope as the Music Player
  // takes the decoder, when the collection listens: renderShowFrame's twin.
  it('fades and paces a show-file collection that listens to a baked envelope', () => {
    const renderers = (audioReactive: boolean[]) => ({
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [], audioReactive,
    })
    const listening = generatePlayerSketch({}, renderers([true, false]), { audioEnvelope: true })
    expect(listening).toContain('float audioEnergy = constrain((_audioBass + _audioMids + _audioTreble) / 3.0f, 0.0f, 1.0f);')
    expect(listening).toContain('static const bool PATTERN_AUDIO_REACTIVE[2] = { true, false };')
    expect(listening).toContain('? fadeFor(prevPatternId) + (fadeFor(patternId) - fadeFor(prevPatternId)) * tp')
    // The clock reads the baked loudness and the tempo in the show's header.
    expect(listening).toContain('showBpm = (float)(header[5] | (header[6] << 8)) / 10.0f;')
    expect(listening).toContain('    float bpm = showBpm;')
    expect(listening).toContain('fmaxf(_audioLoudness, 0.0f)')
    expect(listening).toContain('  float t = (float)((motionMs) & 0x7FFFFFu) / 1000.0f;')
    const loop = listening.slice(listening.indexOf('void loop() {'))
    expect(loop.indexOf('updateShowAudio(posMs);')).toBeLessThan(loop.indexOf('float audioEnergy'))
    expect(loop.indexOf('float audioEnergy')).toBeLessThan(loop.indexOf('static uint32_t motionPos'))

    // No pattern listens, or the show carries no envelope: song time, no fade.
    for (const plain of [
      generatePlayerSketch({}, renderers([false, false]), { audioEnvelope: true }),
      generatePlayerSketch({}, renderers([true, false]), { audioEnvelope: false }),
    ]) {
      expect(plain).not.toContain('audioFade')
      expect(plain).not.toContain('motionMs')
      expect(plain).not.toContain('showBpm')
      expect(plain).toContain('  float t = (float)((posMs) & 0x7FFFFFu) / 1000.0f;')
    }
  })

  // A track whose header the library gave up on stops it without an EOF;
  // the Music Player moves on rather than sitting silent until Next.
  it('skips a track that stopped before it played, but not a paused one', () => {
    const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true })
    const check = sketch.indexOf('track stopped before it played')
    expect(check).toBeGreaterThan(sketch.indexOf('  audio.loop();'))
    expect(check).toBeLessThan(sketch.indexOf('  if (audioEnded) {'))
    expect(sketch).toMatch(/if \(playbackReady && !audioEnded && !audio\.isRunning\(\)(?: && !playerPaused)?\) \{/)
  })

  // The transition dispatcher carries the frame sampler, so a Frame Warp or
  // Symmetry pattern must not emit a second copy, and the one copy has to sit
  // above the render functions that call it.
  it('emits the frame sampler once, above the patterns that sample frames', () => {
    const renderers = {
      buffers: [], helpers: [FRAME_SAMPLE_HELPER_CPP],
      functions: ['void render_p0(uint32_t ms) { (void)ms; leds[0] = _sampleFrame(leds, 0.0f, 0.0f, 0, false); }'],
      count: 1, params: [],
    }
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true })
    expect(sketch.match(/static inline CRGB _sampleFrame\(/g)).toHaveLength(1)
    expect(sketch.indexOf('_sampleFrame(')).toBeLessThan(sketch.indexOf('void render_p0('))
    // No 3D transition is reachable, so the shaded sampler is not emitted.
    expect(sketch).not.toContain('_sampleShaded')
  })

  // The preview draws each change's style from the wired pool; the device used
  // to crossfade whatever was wired.
  it('draws each pattern change from the wired transition pool', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [],
    }
    const pooled = generatePlayerSketch({}, renderers, { genericPlayer: true, transitionIds: [1, 3] })
    expect(pooled).toContain('const uint8_t TRANS_POOL[] = { 1, 3 };')
    expect(pooled).toContain('transType = TRANS_POOL[random8(TRANS_POOL_N)];')
    expect(pooled).toContain('case 3: {  // iris')
    expect(pooled).not.toContain('default: {  // crossfade (0)')
    const single = generatePlayerSketch({}, renderers, { genericPlayer: true, transitionIds: [4] })
    expect(single).not.toContain('TRANS_POOL')
    // One style is a constant passed straight to the dispatcher.
    expect(single).not.toContain('transType')
    expect(single).toContain('compositeTransition(4, leds, showA, showB, tp);')
  })

  // The slideshow honoured Seed on the board and the Music Player did not; a
  // nonzero Seed now fixes both random generators at boot instead of entropy.
  it('fixes the random generators to a nonzero Seed, and seeds from entropy at 0', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [],
    }
    const free = generatePlayerSketch({}, renderers, { genericPlayer: true, transitionIds: [1, 3] })
    const freeSetup = free.slice(free.indexOf('void setup() {'))
    expect(freeSetup).toContain('random16_add_entropy(esp_random());')
    expect(freeSetup).toContain('randomSeed(esp_random());')

    const seeded = generatePlayerSketch({}, renderers, { genericPlayer: true, transitionIds: [1, 3], seed: 42 })
    const setup = seeded.slice(seeded.indexOf('void setup() {'))
    expect(setup).toContain('random16_set_seed(42u);')
    expect(setup).toContain('randomSeed(42u);')
    expect(seeded).not.toContain('esp_random')
  })

  // A show file can put the playing pattern on both sides of a transition, and
  // rendering it as both would step its state twice a frame. A Music Player's
  // rotation only ever starts a transition to a different pattern.
  it('renders a show-file transition into the same pattern once', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [],
    }
    expect(generatePlayerSketch({}, renderers, { transitionIds: [0] }))
      .toContain('  if (tp < 1.0f && prevPatternId != patternId) {')
    expect(generatePlayerSketch({}, renderers, { genericPlayer: true })).toContain('  if (tp < 1.0f) {')
  })

  // The shows decide which styles compile; when none of them changes pattern
  // through a transition, nothing of the transition machinery is reachable.
  it('compiles no transition into a show-file player whose shows composite none', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [],
    }
    const sketch = generatePlayerSketch({}, renderers, { transitionIds: [] })
    for (const symbol of ['compositeTransition', 'showA', 'showB', 'case CMD_TRANSITION:', 'prevPatternId', 'transDurMs', 'transType']) {
      expect(sketch).not.toContain(symbol)
    }
    expect(sketch).toContain('  renderPattern(patternId, t);')
  })

  // The preview renders a transition's outgoing side from the state just
  // before it and the incoming side from the live state. A section boundary
  // sets the new palette, speed and energy at the transition's own instant,
  // after CMD_TRANSITION, so CMD_TRANSITION copies what the outgoing pattern
  // played with and the outgoing render passes the copies.
  it('renders the outgoing pattern with the role values it had when its transition began', () => {
    const rendering = (count: number, params: string[]) => ({
      buffers: [], helpers: [], count, params,
      functions: Array.from({ length: count }, (_, i) =>
        `void render_p${i}(uint32_t ms${params.map((role) => (role === 'palette' ? ', const CRGBPalette16& palette' : `, float ${role}`)).join('')}) { (void)ms; }`),
    })
    const transitionArm = (sketch: string) => {
      const start = sketch.indexOf('case CMD_TRANSITION:')
      return sketch.slice(start, sketch.indexOf('break;', start))
    }

    const collection = generatePlayerSketch({}, rendering(2, ['reactivity', 'speed', 'palette']), { transitionIds: [0] })
    expect(transitionArm(collection)).toMatch(/\bprevReactivity\s+= reactivity;\s+prevSpeed\s+= speed;\s+prevPalette\s+= palette;/)
    expect(collection).toContain('    renderPattern(prevPatternId, t, prevReactivity, prevSpeed, prevPalette);')
    expect(collection).toContain('    renderPattern(patternId, t, reactivity, speed, palette);')
    expect(collection).not.toMatch(/renderPattern\((?:prevPatternId|patternId), t\);/)
    // A palette parameter needs the prototype after FastLED.h.
    const prototype = 'void renderPattern(uint8_t pid, float t, float reactivity, float speed, const CRGBPalette16& palette);'
    expect(collection.indexOf(prototype)).toBeGreaterThan(collection.indexOf('#include <FastLED.h>'))

    // Built-in show patterns take speed and palette only, so only those are kept.
    const builtin = generatePlayerSketch({}, { ...rendering(2, ['speed', 'palette']), rawSpeed: true }, { transitionIds: [0] })
    expect(builtin).toContain('    renderPattern(prevPatternId, t, prevSpeed, prevPalette);')
    expect(builtin).not.toContain('prevReactivity')

    // One pattern is called directly, with the same values.
    const single = generatePlayerSketch({}, rendering(1, ['reactivity', 'speed', 'palette']), { transitionIds: [0] })
    expect(single).toContain('    render_p0((uint32_t)(t * 1000.0f), prevReactivity, prevSpeed, prevPalette);')
    expect(single).not.toContain('renderPattern')

    // Nothing to keep without a transition, without role values, or in a Music
    // Player, whose role values no show event changes.
    for (const sketch of [
      generatePlayerSketch({}, rendering(2, ['reactivity', 'speed', 'palette']), { transitionIds: [] }),
      generatePlayerSketch({}, rendering(2, []), { transitionIds: [0] }),
      generatePlayerSketch({}, rendering(2, ['reactivity', 'speed', 'palette']), { genericPlayer: true }),
    ]) {
      expect(sketch).not.toMatch(/prev(?:Reactivity|Speed|Palette)/)
      expect(sketch).toContain('renderPattern(patternId, t);')
    }
  })

  // A Vibe node in a slideshow pattern read _audioVibe* globals the player
  // never declared: the decoder tap hosts the processor, so it must host the
  // optional detectors too.
  it('declares, registers and polls the optional detectors its patterns read', () => {
    const renderers = {
      buffers: [], helpers: [],
      // A `(void)v;` silencer is no read, so the pattern really uses `v`.
      functions: ['void render_p0(uint32_t ms) { float v = _audioVibeMidAtt + _audioMeasurePhase; Serial.println(v); (void)ms; }'],
      count: 1, params: [],
    }
    expect(patternRenderersUseAudio(renderers)).toBe(true)
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true, decoderTap: true })
    expect(/float [^;]*_audioVibeMidAtt = 0\.0f/.test(sketch)).toBe(true)
    // Bass is registered with the detector but never read, so it is not stored.
    expect(sketch).not.toContain('_audioVibeBass')
    expect(sketch.indexOf('_audioVibeMidAtt = 0.0f')).toBeLessThan(sketch.indexOf('void render_p0('))
    expect(sketch).toContain('  (void)_audioProcessor->getVibeBass();')
    expect(sketch).toContain('  _audioVibeMidAtt = _audioProcessor->getVibeMidAtt();')
    expect(sketch).toContain('_audioProcessor->onDownbeat(')
    expect(sketch).toContain('  _audioMeasurePhase = _audioProcessor->getMeasurePhase();')
    // Only what a pattern reads is compiled.
    expect(sketch).not.toContain('_audioWave')
    expect(sketch).not.toContain('_audioPitch')
  })

  it('runs listening patterns on the motion clock and the rest on song time', () => {
    const listening = {
      buffers: [], helpers: [], count: 1, params: [],
      functions: ['void render_p0(uint32_t ms) { float v = _audioBass; Serial.println(v); (void)ms; }'],
    }
    const sketch = generatePlayerSketch({}, listening, { genericPlayer: true, decoderTap: true })
    expect(sketch).toContain('  float t = (float)((motionMs) & 0x7FFFFFu) / 1000.0f;')
    // The clock reads the loudness meter, so the tap measures it.
    expect(sketch).toContain('float     _audioLoudness = 0;')
    expect(sketch.indexOf('const uint32_t motionMs')).toBeLessThan(sketch.indexOf('float t = (float)((motionMs)'))
    const deaf = generatePlayerSketch({}, { ...listening, functions: ['void render_p0(uint32_t ms) { (void)ms; }'] }, { genericPlayer: true })
    expect(deaf).toContain('  float t = (float)((posMs) & 0x7FFFFFu) / 1000.0f;')
    expect(deaf).not.toContain('motionMs')
  })

  // The tap runs before the output's I2S DMA queue, which i2s write keeps full,
  // so an analysed beat is still 16 x 512 frames from the speaker on
  // ESP32-audioI2S 3.0.12. Blocks wait that long in the ring before analysis.
  it('holds tapped blocks for the output DMA depth before analysing them', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { float v = _audioBass; Serial.println(v); (void)ms; }'],
      count: 1, params: [],
    }
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true, decoderTap: true })
    expect(sketch).toContain('#define DECODER_TAP_OUTPUT_FRAMES 8192')
    expect(sketch).toContain('#define DECODER_TAP_DELAY_BLOCKS ((DECODER_TAP_OUTPUT_FRAMES + DECODER_TAP_BLOCK_SAMPLES / 2) / DECODER_TAP_BLOCK_SAMPLES)')
    expect(sketch).toContain('#define DECODER_TAP_BLOCKS (DECODER_TAP_DELAY_BLOCKS + 4)')
    expect(sketch).toContain('bool have = _decoderTapQueued > DECODER_TAP_DELAY_BLOCKS;')
    expect(sketch).not.toContain('bool have = _decoderTapQueued > 0;')
  })

  it('fades only the patterns that listen, crossing the factor through a transition', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
      count: 2, params: [], audioReactive: [true, false],
    }
    const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true, decoderTap: true })
    expect(sketch).toContain('static const bool PATTERN_AUDIO_REACTIVE[2] = { true, false };')
    expect(sketch).toContain('PATTERN_AUDIO_REACTIVE[pid] ? audioFade : 1.0f')
    expect(sketch).toContain('fadeFor(prevPatternId) + (fadeFor(patternId) - fadeFor(prevPatternId)) * tp')
    expect(sketch).toContain('leds[i].nscale8((uint8_t)constrain(patternFade * 255.0f, 0.0f, 255.0f));')
    // The fade and the sparks use the shared numbers, not literals of their own.
    expect(sketch).toContain('audioEnergy <= 0.025f')
    expect(sketch).toContain('/ 0.18f')
    expect(sketch).toContain('? 0.045f : 0.18f')
  })

  describe("the LED output's own fields", () => {
    const withOutput = (properties: Record<string, unknown>) => playerConfigFromGraph([
      generator,
      { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 8, height: 8, ...properties } } },
    ], SHOW_EDGE)
    const drawIndex = (sketch: string, needle: string) => sketch.indexOf(needle, sketch.indexOf('void loop()'))

    it('dims the output by its Brightness field after drawing and before show()', () => {
      const sketch = generatePlayerSketch(withOutput({ outputBrightness: 0.4 }))
      const scale = drawIndex(sketch, 'leds[_i].nscale8_video(')
      expect(scale).toBeGreaterThan(0)
      expect(sketch).toContain('0.400f')
      expect(scale).toBeLessThan(drawIndex(sketch, 'FastLED.show();'))
    })

    it('keeps an output switched off dark', () => {
      const sketch = generatePlayerSketch(withOutput({ enabled: false }))
      // Off is a constant, so blacking out is unconditional.
      expect(sketch).toMatch(/\n\s*fill_solid\(leds, NUM_LEDS, CRGB::Black\);/)
      expect(sketch).not.toContain('if (!(false))')
    })

    it('adds nothing while the fields are at lit and full', () => {
      const sketch = generatePlayerSketch(withOutput({}))
      expect(sketch).not.toContain('LED output run-time controls')
      expect(sketch).not.toContain('fill_solid(leds, NUM_LEDS, CRGB::Black)')
    })
  })

  // The player composes into `leds`, WIDTH x HEIGHT; a shape-mapped chain or a
  // wired matrix drives a physical array of its own through the table a
  // normal sketch bakes, so the SD player no longer refuses those forms.
  describe('the LED output\'s geometry', () => {
    const withOutput = (properties: Record<string, unknown>) => playerConfigFromGraph([
      generator,
      { id: 'mo', data: { nodeType: 'MatrixOutput', properties } },
    ], SHOW_EDGE)

    it('takes a string its length, not the unused grid defaults', () => {
      const cfg = withOutput({ form: 'strip', ledCount: 60, width: 16, height: 16 })
      expect([cfg.ledWidth, cfg.ledHeight, cfg.ledShape, cfg.ledXyTable]).toEqual([60, 1, null, null])
      const sketch = generatePlayerSketch(cfg)
      expect(sketch).toContain('#define NUM_LEDS      60')
      expect(sketch).not.toContain('ledsOut')
    })

    it('drives a ring through its sample map into a physical array', () => {
      const cfg = withOutput({ form: 'ring', ledCount: 24, chipset: 'WS2812B', colorOrder: 'GRB' })
      expect([cfg.ledWidth, cfg.ledHeight, cfg.ledShape?.kind, cfg.ledShape?.ledCount]).toEqual([8, 8, 'ring', 24])
      const sketch = generatePlayerSketch(cfg)
      expect(sketch).toContain('#define NUM_LEDS      64')
      expect(sketch).toContain('#define RING_LEDS 24')
      expect(sketch).toContain('CRGB leds[NUM_LEDS];')
      expect(sketch).toContain('CRGB ledsOut[RING_LEDS];')
      expect(sketch).toContain('const uint16_t _ringmap[RING_LEDS] PROGMEM = {')
      expect(sketch).toContain('FastLED.addLeds<WS2812B, LED_DATA_PIN, GRB>(ledsOut, RING_LEDS);')
      const copy = sketch.indexOf('for (int _i = 0; _i < RING_LEDS; _i++) ledsOut[_i] = leds[pgm_read_word(&_ringmap[_i])];')
      expect(copy).toBeGreaterThan(sketch.indexOf('void loop()'))
      expect(copy).toBeLessThan(sketch.indexOf('FastLED.show();', copy))
    })

    it('drives a corkscrew and a positioned string the same way', () => {
      const helix = generatePlayerSketch(withOutput({ form: 'corkscrew', ledCount: 120, corkscrewTurns: 6 }))
      expect(helix).toContain('#define CORKSCREW_LEDS 120')
      expect(helix).toContain('ledsOut[_i] = leds[pgm_read_word(&_corkscrewmap[_i])];')
      expect(helix).toContain('(ledsOut, CORKSCREW_LEDS);')
      const positioned = generatePlayerSketch(withOutput({
        form: 'strip', stripLayout: 'positions', ledCount: 3, positionsWidth: 8, positionsHeight: 4,
        positionsPreset: 'custom', positions: '0.5,0.5 2.5,1.5 3.5,3.5',
      }))
      expect(positioned).toContain('#define WIDTH         8')
      expect(positioned).toContain('#define HEIGHT        4')
      expect(positioned).toContain('const uint16_t _posmap[POS_LEDS * 2] PROGMEM = { 128,128,640,384,896,896 };')
      expect(positioned).toContain('pgm_read_word(&_posmap[_i * 2])')
      expect(positioned).toContain('(ledsOut, POS_LEDS);')
    })

    it('remaps a serpentine matrix through XY() into the physical array', () => {
      const cfg = withOutput({ form: 'matrix', width: 4, height: 2, serpentine: true })
      expect(cfg.ledXyTable).toEqual([0, 1, 2, 3, 7, 6, 5, 4])
      const sketch = generatePlayerSketch(cfg)
      expect(sketch).toContain('CRGB ledsOut[NUM_LEDS];')
      expect(sketch).toContain('const uint8_t _xytable[NUM_LEDS] PROGMEM = { 0,1,2,3,7,6,5,4 };')
      expect(sketch).toContain('ledsOut[XY(_x, _y)] = leds[_y * WIDTH + _x];')
      expect(sketch).toContain('(ledsOut, NUM_LEDS);')
      expect(generatePlayerSketch(withOutput({ form: 'matrix', width: 4, height: 2 }))).not.toContain('ledsOut')
    })

    it('renders at the Render resolution of its LED output and resamples onto the LEDs', () => {
      const at = (renderResolution: string, extra: Record<string, unknown> = {}) =>
        generatePlayerSketch(withOutput({ form: 'matrix', width: 8, height: 6, serpentine: true, ...extra, renderResolution }))

      const smooth = at('2x smooth')
      expect(smooth).toContain('#define PANEL_W  8')
      expect(smooth).toMatch(/#define WIDTH {4}16\b/)
      expect(smooth).toMatch(/#define HEIGHT {3}12\b/)
      expect(smooth).toContain('CRGB leds[NUM_LEDS];')
      expect(smooth).toContain('CRGB ledsOut[PANEL_LEDS];')
      expect(smooth).toContain('(ledsOut, PANEL_LEDS);')
      // The wiring map covers the panel, not the canvas.
      expect(smooth).toContain('_xytable[PANEL_LEDS]')
      expect(smooth).toContain('(uint16_t)y * PANEL_W + x')
      const blit = smooth.indexOf('ledsOut[XY(_x, _y)] = CRGB(_r / (SS * SS), _g / (SS * SS), _b / (SS * SS));')
      // Transitions and the beat flash run on the canvas, before the blit.
      expect(blit).toBeGreaterThan(smooth.indexOf('compositeTransition(transType, leds, showA, showB, tp);'))
      expect(blit).toBeGreaterThan(smooth.indexOf('leds[i].r = qadd8('))
      expect(blit).toBeLessThan(smooth.indexOf('FastLED.show();', blit))

      const half = at('Half')
      expect(half).toMatch(/#define WIDTH {4}4\b/)
      expect(half).toMatch(/#define HEIGHT {3}3\b/)
      expect(half).not.toContain('#define SS ')
      expect(half).toContain('int _sx4 = constrain(2 * _x - 1, 0, 4 * (WIDTH - 1));')
      expect(half).toContain('ledsOut[XY(_x, _y)] = _c;')
      // An odd side has no exact quarter weights.
      expect(at('Half', { width: 7 })).toContain('float _sx = constrain(')

      // Row-major wiring has no table, but the LEDs still need their own array.
      expect(at('2x smooth', { serpentine: false })).toContain('ledsOut[_y * PANEL_W + _x] = CRGB(')
      expect(at('Half', { serpentine: false })).toContain('ledsOut[_y * PANEL_W + _x] = _c;')
      // The Gamma field runs on the LEDs, after the blit.
      expect(at('2x smooth', { outputGamma: 2.2 })).toContain('_gf < PANEL_LEDS;')
      expect(at('Full')).not.toContain('PANEL_W')
    })

    it('keeps forms that do not resample at Full, whatever Render resolution says', () => {
      const forms = [
        { form: 'strip', ledCount: 30 },
        { form: 'ring', ledCount: 24 },
        { form: 'corkscrew', ledCount: 120 },
        { form: 'hub75', chipset: 'HUB75', width: 64, height: 32 },
      ]
      for (const form of forms) {
        const full = generatePlayerSketch(withOutput({ ...form, renderResolution: 'Full' }))
        for (const renderResolution of ['Half', '2x smooth']) {
          expect(generatePlayerSketch(withOutput({ ...form, renderResolution })), `${form.form} ${renderResolution}`).toBe(full)
        }
      }
    })
  })

  describe('Player Controls', () => {
    it('traces a chained controls bundle and lets the downstream mapper override an action', () => {
      const nodes = [
        { id: 'master', data: { nodeType: 'PatternMaster', properties: {} } },
        { id: 'base', data: { nodeType: 'ControlMap', properties: {} } },
        { id: 'controls', data: { nodeType: 'ControlMap', properties: {
          debounceMs: 45, volumeStep: 0.08, brightnessStep: 0.09,
          repeatDelayMs: 525, repeatIntervalMs: 150,
        } } },
        { id: 'old-next', data: { nodeType: 'ButtonBank', properties: { buttons: singleButtonRow(3) } } },
        { id: 'next', data: { nodeType: 'ButtonBank', properties: { buttons: singleButtonRow(7, { pullup: false }) } } },
        { id: 'volume', data: { nodeType: 'PotInput', properties: { pin: 4 } } },
        { id: 'encoder', data: { nodeType: 'EncoderInput', properties: { pinA: 8, pinB: 9, pinSW: 10 } } },
      ]
      const edges = [
        { source: 'base', sourceHandle: 'controls', target: 'controls', targetHandle: 'controlsIn' },
        { source: 'controls', sourceHandle: 'controls', target: 'master', targetHandle: 'controls' },
        { source: 'old-next', sourceHandle: FIRST_BUTTON_HANDLE, target: 'base', targetHandle: 'next' },
        { source: 'next', sourceHandle: FIRST_BUTTON_HANDLE, target: 'controls', targetHandle: 'next' },
        { source: 'volume', sourceHandle: 'value', target: 'base', targetHandle: 'volume' },
        { source: 'encoder', sourceHandle: 'position', target: 'controls', targetHandle: 'brightness' },
      ]

      expect(playerControlsFromGraph(nodes, edges)).toEqual({
        bindings: {
          next: { kind: 'button', pin: 7, pullup: false },
          volume: { kind: 'pot', pin: 4 },
          brightness: { kind: 'encoderPosition', pinA: 8, pinB: 9, pullup: true, scale: 1, key: 'encoder' },
        },
        debounceMs: 45,
        volumeStep: 0.08,
        brightnessStep: 0.09,
        repeatDelayMs: 525,
        repeatIntervalMs: 150,
      })
    })

    it('resolves a named Button Bank row as a physical player button', () => {
      const nodes = [
        { id: 'master', data: { nodeType: 'PatternMaster', properties: {} } },
        { id: 'controls', data: { nodeType: 'ControlMap', properties: {} } },
        { id: 'bank', data: { nodeType: 'ButtonBank', properties: {
          buttons: [{ id: 'playPause', label: 'Play / Pause', pin: 12, pullup: false }],
        } } },
      ]
      const edges = [
        { source: 'controls', sourceHandle: 'controls', target: 'master', targetHandle: 'controls' },
        { source: 'bank', sourceHandle: 'button-playPause', target: 'controls', targetHandle: 'playPause' },
      ]

      expect(playerControlsFromGraph(nodes, edges).bindings.playPause)
        .toEqual({ kind: 'button', pin: 12, pullup: false })
    })

    it('emits debounced transport, repeat adjustments, normalized pots, and brightness ceilings', () => {
      const sketch = generatePlayerSketch({ maxVolume: 17, ledBrightness: 143 }, undefined, {
        controls: {
          bindings: {
            playPause: { kind: 'button', pin: 2, pullup: true },
            next: { kind: 'encoderButton', pin: 10, pullup: true },
            volume: { kind: 'pot', pin: 4 },
            volumeDown: { kind: 'button', pin: 5, pullup: true },
            ledToggle: { kind: 'button', pin: 6, pullup: false },
            brightnessUp: { kind: 'button', pin: 7, pullup: true },
          },
          debounceMs: 35,
          volumeStep: 0.07,
          brightnessStep: 0.09,
          repeatDelayMs: 500,
          repeatIntervalMs: 140,
        },
      })

      expect(sketch).toContain('now - changedAt >= 35')
      expect(sketch).toContain('repeatAt = now + 500')
      expect(sketch).toContain('repeatAt = now + 140')
      expect(sketch).toContain('audio.pauseResume()')
      expect(sketch).toContain('changePlayerTrack(1);')
      expect(sketch).toContain('analogRead(4) / DS_ANALOG_FULL_SCALE')
      expect(sketch).toContain('static const uint8_t PLAYER_MAX_VOLUME = 17;')
      expect(sketch).toContain('playerVolume * PLAYER_MAX_VOLUME')
      expect(sketch).toContain('playerBrightness * showBrightness')
      expect(sketch).toContain('* 143')
      expect(sketch).toContain('ledsEnabled = !ledsEnabled; applyPlayerBrightness();')
      expect(sketch).toContain('audio.stopSong();')
      expect(sketch).toContain('servicePlayerControls();')
      expect(sketch).toContain('pinMode(6, INPUT);')
      expect(sketch).toContain('digitalRead(6) == HIGH')
      expect(sketch).toContain('playerVolume - 0.070f')
      expect(sketch).toContain('playerBrightness + 0.090f')
    })

    it('uses the HUB75 brightness API for runtime controls', () => {
      const sketch = generatePlayerSketch({ chipset: 'HUB75' }, undefined, {
        controls: {
          bindings: { brightness: { kind: 'pot', pin: 4 } },
          debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05,
          repeatDelayMs: 400, repeatIntervalMs: 120,
        },
      })
      expect(sketch).toContain('dma_display->setBrightness8(value);')
      expect(sketch).toContain('showBrightness = constrain(ev.params[0] / 255.0f')
    })

    it('emits the player selection state for pattern controls without an OLED browser', () => {
      const renderers = {
        buffers: [], helpers: [],
        functions: ['void render_p0(uint32_t ms) { (void)ms; }'],
        count: 1, params: [],
      }
      const sketch = generatePlayerSketch({}, renderers, {
        controls: {
          bindings: { patternNext: { kind: 'button', pin: 7, pullup: true } },
          debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05,
          repeatDelayMs: 400, repeatIntervalMs: 120,
        },
      })

      expect(sketch).toContain('struct PatternSel;')
      expect(sketch).toContain('static PatternSel _sel_player;')
      expect(sketch).toContain('_selBegin(_sel_player);')
      // One call site with a constant step, which the sketch's pruning pass folds.
      expect(sketch).toContain('{ _selUpdate(_sel_player, PATTERN_COUNT); }')
    })

    it('rotates the generic player relative to the cursor, so a step survives', () => {
      // The rotation used to be posMs / dwell % count, an index derived purely
      // from the clock. It was pushed into the selection every loop, so the
      // next iteration put the clock's own choice back: the press selected
      // and nothing changed.
      const renderers = {
        buffers: [], helpers: [],
        functions: ['void render_p0(uint32_t ms) { (void)ms; }',
                    'void render_p1(uint32_t ms) { (void)ms; }'],
        count: 2, params: [],
      }
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true,
        patternOrder: 'Sequential',
        controls: {
          bindings: { patternNext: { kind: 'button', pin: 7, pullup: true } },
          debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05,
          repeatDelayMs: 400, repeatIntervalMs: 120,
        },
      })

      expect(sketch).not.toContain('posMs / 8000UL')
      // Steps from where the cursor is, so a stepped pattern decides what
      // plays next rather than the clock overruling it.
      expect(sketch).toContain('(uint16_t)((selActive + 1) % PATTERN_COUNT)')
      // A move the show did not make restarts the dwell, giving a stepped
      // pattern a whole window rather than the tail of someone else's.
      expect(sketch).toMatch(/if \(selActive != rotatedFrom\) \{\s+rotatedFrom = selActive; rotatedAtMs = posMs;/)
      // posMs rewinds on a track change; the unsigned difference would wrap.
      expect(sketch).toContain('if (posMs < previousPosMs) {')
      // A step while holding gets the transition; mid-transition it cuts.
      expect(sketch).toContain('const bool cut = stepped && transDurMs > 0.0f && (float)(posMs - transStart) < transDurMs;')
      expect(sketch).toContain('transDurMs = cut ? 0.0f : (float)transitionMs;')
    })
  })

  describe('pattern order', () => {
    const renderers = {
      buffers: [], helpers: [],
      functions: Array.from({ length: 4 }, (_, i) => `void render_p${i}(uint32_t ms) { (void)ms; }`),
      count: 4, params: [],
    }
    const controls = {
      bindings: { patternNext: { kind: 'button' as const, pin: 7, pullup: true } },
      debounceMs: 30, volumeStep: 0.05, brightnessStep: 0.05,
      repeatDelayMs: 400, repeatIntervalMs: 120,
    }

    it('cuts on a Sequence step that lands mid-transition instead of holding it back', () => {
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true, patternOrder: 'Sequence', controls,
        sequence: [
          { index: 0, hold: 4, transition: 'crossfade', transitionSec: 1 },
          { index: 1, hold: 4, transition: 'wipe', transitionSec: 1 },
        ],
      })
      expect(sketch).toContain('if (seqDelta != 0) {')
      expect(sketch).toMatch(/takeSeq\(false\);\s+if \(seqTransitioning\) transDurMs = 0\.0f;/)
    })

    it.each([false, true])('walks sequentially with physical controls %s', (hasControls) => {
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true, patternOrder: 'Sequential',
        controls: hasControls ? controls : undefined,
      })
      expect(sketch).not.toContain('patternId = (uint8_t)random(')
      expect(sketch).toContain(hasControls
        ? '(uint16_t)((selActive + 1) % PATTERN_COUNT)'
        : '(uint8_t)((rotateIndex + 1) % 4)')
    })

    it.each([false, true])('defaults to random playback excluding the current pattern with physical controls %s', (hasControls) => {
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true, controls: hasControls ? controls : undefined,
      })
      expect(sketch).toContain('patternId = (uint8_t)random(4);')
      expect(sketch).toContain(hasControls
        ? '(uint16_t)((selActive + 1 + random(PATTERN_COUNT - 1)) % PATTERN_COUNT)'
        : '(uint8_t)((rotateIndex + 1 + random(3)) % 4)')
      if (hasControls) {
        expect(sketch).toContain('_selSetActive(_sel_player, PATTERN_COUNT, patternId);')
        expect(sketch).toMatch(/if \(selActive != rotatedFrom\) \{\s+rotatedFrom = selActive; rotatedAtMs = posMs;/)
      } else {
        expect(sketch).toContain('static uint8_t rotateIndex = patternId;')
      }
    })

    it('emits plain random holds when neither pacing option is on', () => {
      const sketch = generatePlayerSketch({}, renderers, { genericPlayer: true })
      expect(sketch).toContain('static uint32_t rotateMs = pickHoldMs();')
      expect(sketch).not.toContain('paceHoldMs')
    })

    it.each([false, true])('paces holds with Dwells & Bursts and physical controls %s', (hasControls) => {
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true, controls: hasControls ? controls : undefined,
        patternTiming: musicPlayerTiming({ dwellsAndBursts: true }),
      })
      expect(sketch).not.toContain('pickHoldMs')
      expect(sketch).toContain('if (posMs - rotatedAtMs >= rotateLeadMs + paceHoldMs()) {')
      expect(sketch).toContain('if (holdKind == 1) return (uint32_t)(2.0000f * maxHold * 1000.0f);')
      expect(sketch).toContain('holdKind = r < 0.1200f ? 1 : r < 0.2400f ? 2 : 0;')
      expect(sketch).toContain('if (holdKind == 2) burstLeft = 7;')
      expect(sketch).toContain('rotateLeadMs = transitionMs;\n      paceNext();')
      // Without Energy Pacing nothing reads the track's energy.
      expect(sketch).not.toContain('paceLevel')
      expect(sketch).toContain('(minHold + (maxHold - minHold) * (holdU)) * 1000.0f')
      // A wired Min Time of 0 s on the device would chain transitions back to back.
      expect(sketch).toMatch(/const float minHold = fl::max\(1\.0f, /)
      if (hasControls) expect(sketch).toContain('rotateLeadMs = selActive != patternId ? transitionMs : 0;\n      paceReset();')
    })

    it('leans holds on the decoder energy with Energy Pacing', () => {
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true, patternTiming: musicPlayerTiming({ energyPacing: true }),
      })
      // Energy needs the decoder tap even with no audio-reactive pattern.
      expect(sketch).toContain('_audioBass = _audioProcessor->getBassLevel();')
      expect(sketch).toContain('const float energy = constrain((_audioBass + _audioMids + _audioTreble) / 3.0f, 0.0f, 1.0f);')
      expect(sketch).toContain('(holdU * 0.5000f + (1.0f - intensity) * 0.5000f)')
      expect(sketch).toContain('rotateLeadMs = transitionMs;\n      paceReset();')
      // Without Dwells & Bursts there are no hold kinds.
      expect(sketch).not.toContain('holdKind')
      expect(sketch).not.toContain('paceNext')
    })

    it('leaves Performance show scheduling in charge of its patterns', () => {
      const sketch = generatePlayerSketch({}, renderers, { patternOrder: 'Random', controls })
      expect(sketch).not.toContain('patternId = (uint8_t)random(')
      expect(sketch).not.toContain('const uint32_t rotateMs')
      expect(sketch).toContain('_selSetActive(_sel_player, PATTERN_COUNT, (uint16_t)patternId);')
    })
  })

  describe('Player Particles', () => {
    it('resolves only the Particle FX node wired into Music Player', () => {
      const nodes = [
        { id: 'master', data: { nodeType: 'PatternMaster', properties: {} } },
        { id: 'fx', data: { nodeType: 'PlayerParticles', properties: {
          enabled: true, style: 'ring', color: '#3366cc', intensity: 0.72,
          randomColor: true, randomStyle: false,
        } } },
      ]
      const edges = [{ source: 'fx', sourceHandle: 'particleFx', target: 'master', targetHandle: 'particleFx' }]
      expect(playerParticlesFromGraph(nodes, edges)).toEqual({
        enabled: true, style: 6, color: { r: 51, g: 102, b: 204 }, intensity: 0.72,
        randomColor: true, randomStyle: false, volleyBursts: 3, restMs: 4000, energyGate: 0,
      })
      expect(playerParticlesFromGraph(nodes, [])).toBeNull()
    })

    it('turns live decoder beats into configured generic-player bursts', () => {
      const renderers = {
        buffers: [], helpers: [],
        functions: ['void render_p0(uint32_t ms) { fill_solid(leds, NUM_LEDS, CRGB::Blue); }'],
        count: 1, params: [],
      }
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true,
        decoderTap: true,
        particleFx: {
          enabled: true, style: 6, color: { r: 51, g: 102, b: 204 }, intensity: 0.72,
          randomColor: false, randomStyle: true, volleyBursts: 2, restMs: 2500, energyGate: 0,
        },
      })
      // No Min Energy: the beat alone opens the gate.
      expect(sketch).toContain('  if (_audioBeat) {')
      expect(sketch).toContain('#define PARTICLE_VOLLEY_BURSTS 2')
      expect(sketch).toContain('#define PARTICLE_REST_MS   2500')
      expect(sketch).toContain('if (burstVolleyLeft == 0 && (burstStart == 0 || posMs - burstStart >= PARTICLE_REST_MS)) {')
      expect(sketch).toContain('if (burstVolleyLeft > 0) { burstVolleyLeft--; burstDue = true; }')
      expect(sketch).toContain('if (burstDue) {')
      expect(sketch).toContain('burstIntensity = 0.720f;')
      expect(sketch).toContain('burstStyle = random8(25);')
      expect(sketch).toContain('burstColor = CRGB(51, 102, 204);')
      expect(sketch).toContain('CRGB base = burstColor;')
    })

    it('holds back beats below Min Energy before the volley sees them', () => {
      const renderers = {
        buffers: [], helpers: [],
        functions: ['void render_p0(uint32_t ms) { fill_solid(leds, NUM_LEDS, CRGB::Blue); }'],
        count: 1, params: [],
      }
      const sketch = generatePlayerSketch({}, renderers, {
        genericPlayer: true,
        decoderTap: true,
        particleFx: {
          enabled: true, style: 6, color: { r: 51, g: 102, b: 204 }, intensity: 0.72,
          randomColor: false, randomStyle: false, volleyBursts: 3, restMs: 4000, energyGate: 0.35,
        },
      })
      expect(sketch).toContain('  if (_audioBeat && (_audioBass + _audioMids + _audioTreble) / 3.0f >= 0.350f) {')
    })
  })

  describe('PSRAM buffers', () => {
    const renderers = {
      buffers: ['CRGB p0_buf_frame[NUM_LEDS];', 'float p0_field_noise[NUM_LEDS];'],
      helpers: [],
      functions: ['void render_p0(uint32_t ms) { fill_solid(p0_buf_frame, NUM_LEDS, CRGB::Blue); p0_field_noise[0] = 0; }'],
      count: 1,
      params: [],
    }

    it('moves transition and pattern render buffers through the shared safe allocator', () => {
      const sketch = generatePlayerSketch({ usePsram: true }, renderers, { psramAllowed: true })
      expect(sketch).toContain('CRGB leds[NUM_LEDS];')
      expect(sketch).toContain('CRGB* showA = nullptr;')
      expect(sketch).toContain('CRGB* showB = nullptr;')
      expect(sketch).toContain('CRGB* p0_buf_frame = nullptr;')
      expect(sketch).toContain('float* p0_field_noise = nullptr;')
      expect(sketch).toContain('void* p = psramFound() ? ps_malloc(n) : nullptr;')
      expect(sketch).toContain('if (!p) p = malloc(n);')
      expect(sketch).toContain('showA = (CRGB*)_psAlloc(sizeof(CRGB) * NUM_LEDS);')
      expect(sketch).toContain('p0_field_noise = (float*)_psAlloc(sizeof(float) * NUM_LEDS);')
    })

    it('keeps static internal buffers when the selected board has no PSRAM option', () => {
      const sketch = generatePlayerSketch({ usePsram: true }, renderers, { psramAllowed: false })
      expect(sketch).toContain('CRGB showA[NUM_LEDS];')
      expect(sketch).toContain('CRGB showB[NUM_LEDS];')
      expect(sketch).toContain('CRGB p0_buf_frame[NUM_LEDS];')
      expect(sketch).toContain('float p0_field_noise[NUM_LEDS];')
      expect(sketch).not.toContain('psramFound()')
      expect(sketch).not.toContain('_psAlloc(')
    })
  })

  describe('serial file receiver', () => {
    const sketch = generatePlayerSketch(playerConfigFromGraph([
      generator,
      { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 16, height: 16 } } },
    ], SHOW_EDGE))

    it('accepts the provisioner wire protocol, so shows reach a flashed board', () => {
      // Folding the receiver in is what removes a whole compile-and-flash cycle
      // from every upload: the board is flashed once and files are pushed to it
      // while it runs.
      expect(sketch).toContain('void provServiceSerial() {')
      expect(sketch).toContain('if (line == "PING") {')
      expect(sketch).toContain('if (line.startsWith("PUT ")) {')
      expect(sketch).toContain('if (line == "END") {')
      expect(sketch).toContain('Serial.println("A");')      // per-block ack
      expect(sketch).toContain('Serial.println("DONE");')
      expect(sketch).toContain('Serial.println("BYE");')
      expect(sketch).toContain('provServiceSerial();')      // called from loop()
    })

    it('bounds every read, so a dropped byte cannot wedge the board', () => {
      // The Adalight stream receiver desynced permanently on one byte lost to
      // FastLED.show()'s interrupts-disabled window, with nothing visible to
      // the host. This sketch drives LEDs too, so an unbounded wait would
      // reproduce that exactly — a timeout costs one transfer instead.
      expect(sketch).not.toContain('while (!Serial.available())')
      expect(sketch).toContain('if (millis() - last > timeoutMs) return String();')
      expect(sketch).toContain('if (millis() - last > PROV_BLOCK_TIMEOUT_MS) {')
      // ...and a host that dies mid-protocol must not leave the board mute.
      expect(sketch).toContain('millis() - provLastCommandMs > PROV_SESSION_TIMEOUT_MS')
    })

    it('raises the link on request, and puts it back afterwards', () => {
      // A song is megabytes; at 115200 that is ~11 minutes, which makes the
      // feature unusable. Boot stays slow so first contact can never be what
      // fails, and the host verifies the new rate with a PING before trusting
      // it.
      expect(sketch).toContain('if (line.startsWith("BAUD ")) {')
      expect(sketch).toContain('Serial.updateBaudRate(rate);')
      // ...and back down at the end, or the status heartbeat becomes garbage
      // in a serial monitor the user opened at 115200.
      expect(sketch).toContain('Serial.updateBaudRate(115200);')
    })

    it('holds the render loop while a transfer is running', () => {
      // Rendering ends in FastLED.show(), whose interrupts-disabled window is
      // the thing that drops UART bytes in the first place.
      expect(sketch).toContain('if (provTransferring) return;')
    })

    it('reports a mount failure in the wording the host diagnoses', () => {
      // The host turns this exact string into a real explanation (card seated?
      // FAT32? CS pin?); a human sentence here would be passed through as an
      // unrecognised greeting instead. Said once, from setup(), so it stays a
      // greeting rather than a stream the host has to filter.
      expect(sketch).toContain('if (!sdMounted) Serial.println("ERR sd-mount-failed");')
    })

    it('reports the card state on every heartbeat, not just at boot', () => {
      // A serial monitor is almost always opened after the board has booted,
      // so the one-time greeting is the line nobody sees. Without this field
      // the monitor shows uptime climbing and audioPos at 0 — a healthy-looking
      // board playing nothing, with no hint that the card is why. The help's
      // SD troubleshooting tells people to read this field first.
      expect(sketch).toContain('sd=%s')
      expect(sketch).toContain('sdMounted ? "ok" : "MISSING"')
      expect(sketch).toContain('(unsigned long)audioPosMs')
      expect(sketch).not.toContain('(unsigned long)audio.getFilePos()')
    })

    it('surfaces audio-library failures and does not claim a failed open is playing', () => {
      // ESP32-audioI2S otherwise hides decoder/I2S failures behind weak
      // callbacks, leaving a static file position as the only symptom.
      expect(sketch).toContain('void audio_info(const char* info)')
      expect(sketch).toContain('[audio] %s')
      expect(sketch).toContain('if (audio.connecttoFS(SD, path.c_str()))')
      expect(sketch).toContain('ERR audio-open-failed')
    })

    it('primes local-file decoding before expensive LED rendering can time it out', () => {
      expect(sketch).toContain('void primeAudioDecoder()')
      expect(sketch).toContain('millis() - deadline')
      // Until the first frame decodes, not until a second of playback: a
      // 400 KB cover-art tag was left half read when priming stopped early.
      expect(sketch).toContain('audio.isRunning() && audio.getBitRate() == 0')
      expect(sketch).not.toContain('audio.getAudioCurrentTime() == 0')
      expect(sketch).toMatch(/Playing \(fallback\): %s[^]*?primeAudioDecoder\(\);/)
    })

    it('dispatches the final event boundary after the audio library resets at EOF', () => {
      expect(sketch).toContain('showDurationMs = ((uint32_t)header[7])')
      expect(sketch).toContain('audioEnded = true;')
      expect(sketch).toContain('audioEnded ? showDurationMs : _songClockMs')
    })

    it('keeps trying to mount, instead of halting on a missing card', () => {
      // Nothing about a missing card is permanent — it can be unseated, or out
      // at a reader. Halting meant a physical reset was the only way back.
      expect(sketch).not.toMatch(/sd-mount-failed[^\n]*while\s*\(\s*1\s*\)/)
      expect(sketch).toContain('void sdRetryMount() {')
      expect(sketch).toContain('sdRetryMount();')
      // Releases the bus first: begin() against stale driver state can keep
      // failing even once the card is seated.
      expect(sketch).toMatch(/SD\.end\(\);\n\s*if \(!sdMountBestEffort\(\)\) return;/)
      // And retries at the speed the header parser needs, not the cautious
      // default that could not feed it — see sdMountBestEffort.
      expect(sketch).toContain('if (SD.begin(SD_CS, SPI, 20000000)) return true;')
      expect(sketch).toContain('return SD.begin(SD_CS, SPI, 4000000);')
      // ...and picks up playback once the card turns up, since setup() could
      // not have started any.
      expect(sketch).toMatch(/sdMounted = true;\n[^]*?startPlayback\(\);/)
    })

    it('sizes the RX buffer before begin(), where the driver reads it', () => {
      const rx = sketch.indexOf('Serial.setRxBufferSize(PROV_RX_BUFFER);')
      expect(rx).toBeGreaterThan(-1)
      expect(rx).toBeLessThan(sketch.indexOf('Serial.begin(115200);'))
    })

    it('resumes playback after a transfer, and stays quiet during one', () => {
      // The card changed underneath the player, so the track has to be picked
      // again — a board that arrived with an empty card would otherwise stay
      // on "no playable track" until power-cycled.
      expect(sketch).toContain('bool startPlayback() {')
      // "BYE" leaves before the link drops back to 115200 — the host is still
      // listening at whatever rate BAUD raised it to, and reordering these two
      // turns the reply it is waiting on into garbage.
      expect(sketch).toMatch(
        /Serial\.println\("BYE"\);\n\s*provEndSession\(\);\n\s*(?:playbackReady = )?startPlayback\(\);/,
      )
      // The heartbeat is line-based like the protocol's own replies, so it
      // must not interleave with them: loop() returns before it mid-transfer.
      expect(sketch.indexOf('if (provTransferring) return;')).toBeGreaterThan(0)
      expect(sketch.indexOf('if (provTransferring) return;')).toBeLessThan(sketch.indexOf('millis() - _dbgLast >= 2000'))
    })
  })

  describe('HUB75 (docs/design/hub75-output.md)', () => {
    const hub75Cfg = playerConfigFromGraph([
      generator,
      { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 8, height: 8, chipset: 'HUB75' } } },
    ], SHOW_EDGE)

    it('resolves HUB75 props from the MatrixOutput node', () => {
      expect(hub75Cfg.chipset).toBe('HUB75')
      expect(hub75Cfg.hub75Props).toMatchObject({ width: 8, height: 8, chipset: 'HUB75' })
    })

    it('drives the DMA library instead of FastLED addLeds/show, still rendering into leds', () => {
      const sketch = generatePlayerSketch(hub75Cfg)
      expect(sketch).toContain('#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>')
      expect(sketch).toContain('MatrixPanel_I2S_DMA *dma_display = nullptr;')
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 1, _hub75Pins);')
      expect(sketch).toContain('dma_display = new MatrixPanel_I2S_DMA(_hub75Cfg);')
      expect(sketch).not.toContain('#define LED_DATA_PIN')
      expect(sketch).not.toContain('FastLED.addLeds<')
      expect(sketch).not.toContain('FastLED.show();')
      // The controller's startup brightness (overridden live by
      // SET_BRIGHTNESS events) still applies to the HUB75 setup path.
      expect(sketch).toContain('dma_display->setBrightness8(128);')
      // Pattern rendering, transitions, beat flash, and the particle overlay
      // are untouched — still CRGB math into the shared `leds` buffer.
      expect(sketch).toContain('void renderPattern(')
      expect(sketch).toContain('compositeTransition(transType, leds, showA, showB, tp);')
      expect(sketch).toContain('for (int _y = 0; _y < HEIGHT; _y++) for (int _x = 0; _x < WIDTH; _x++) {')
      expect(sketch).toContain('dma_display->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
    })

    it('routes CMD_SET_BRIGHTNESS to dma_display->setBrightness8 instead of FastLED.setBrightness', () => {
      const sketch = generatePlayerSketch(hub75Cfg)
      expect(sketch).toContain('case CMD_SET_BRIGHTNESS: dma_display->setBrightness8(scale8((uint8_t)ev.params[0], 128)); break;')
      expect(sketch).not.toContain('FastLED.setBrightness(scale8((uint8_t)ev.params[0]')
    })

    it('drives a single-row HUB75 panel chain via chain_length', () => {
      const chainedCfg = playerConfigFromGraph([
        generator,
        { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 24, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 3, tilesY: 1 } } },
      ], SHOW_EDGE)
      const sketch = generatePlayerSketch(chainedCfg)
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 3, _hub75Pins);')
    })

    it('remaps square-tile per-panel rotation through a HUB75 coord table', () => {
      const rotatedCfg = playerConfigFromGraph([
        generator,
        { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 16, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 1, tileRotations: '0,90' } } },
      ], SHOW_EDGE)
      const sketch = generatePlayerSketch(rotatedCfg)
      expect(sketch).toContain('const uint16_t _hub75CoordMap[NUM_LEDS] PROGMEM = {')
      expect(sketch).toContain('dma_display->drawPixelRGB888(_hub75XY & 0xFF, _hub75XY >> 8, _c.r, _c.g, _c.b);')
    })

    it('drives a folded 2D HUB75 panel grid via VirtualMatrixPanel_T', () => {
      const gridCfg = playerConfigFromGraph([
        generator,
        { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2 } } },
      ], SHOW_EDGE)
      const sketch = generatePlayerSketch(gridCfg)
      expect(sketch).toContain('#include <ESP32-HUB75-VirtualMatrixPanel_T.hpp>')
      expect(sketch).toContain('HUB75_I2S_CFG _hub75Cfg(8, 8, 4, _hub75Pins);')
      expect(sketch).toContain('hub75Virtual = new VirtualMatrixPanel_T<CHAIN_TOP_LEFT_DOWN>(2, 2, 8, 8);')
      // Brightness has no VirtualMatrixPanel_T passthrough (confirmed against
      // the vendored header — it exposes no setBrightness8 of its own), so it
      // always targets the underlying real display, virtual grid or not.
      expect(sketch).toContain('case CMD_SET_BRIGHTNESS: dma_display->setBrightness8(scale8((uint8_t)ev.params[0], 128)); break;')
      expect(sketch).toContain('hub75Virtual->drawPixelRGB888(_x, _y, _c.r, _c.g, _c.b);')
    })

    it('remaps rotated tiles before drawing into a folded 2D HUB75 virtual grid', () => {
      const gridCfg = playerConfigFromGraph([
        generator,
        { id: 'mo', data: { nodeType: 'MatrixOutput', properties: { width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2, tileRotations: '0,90,180,270' } } },
      ], SHOW_EDGE)
      const sketch = generatePlayerSketch(gridCfg)
      expect(sketch).toContain('const uint16_t _hub75CoordMap[NUM_LEDS] PROGMEM = {')
      expect(sketch).toContain('hub75Virtual->drawPixelRGB888(_hub75XY & 0xFF, _hub75XY >> 8, _c.r, _c.g, _c.b);')
    })
  })
})

describe('Bluetooth Music Player sketch', () => {
  const renderers = {
    buffers: [], helpers: [], count: 2, params: [], audioReactive: [true, true],
    functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
  }
  const controls = {
    debounceMs: 30, volumeStep: 0.1, brightnessStep: 0.1, repeatDelayMs: 400, repeatIntervalMs: 100,
    bindings: {
      playPause: { kind: 'button' as const, pin: 2, pullup: true },
      next: { kind: 'button' as const, pin: 4, pullup: true },
      volume: { kind: 'pot' as const, pin: 34 },
    },
  }
  const sketch = (opts: Record<string, unknown> = {}) => generatePlayerSketch({}, renderers, {
    genericPlayer: true, decoderTap: true, bluetooth: { name: 'Party Lights' }, ...opts,
  })

  it('advertises an A2DP speaker and plays it through the I2S pins', () => {
    const code = sketch()
    expect(code).toContain('#define USE_AUDIOTOOLS_NS false')
    expect(code.indexOf('#include "BluetoothA2DPSink.h"')).toBeLessThan(code.indexOf('#include <FastLED.h>'))
    expect(code).toContain('#define BT_DEVICE_NAME "Party Lights"')
    expect(code).toContain('config.pin_bck = I2S_BCLK;')
    expect(code).toContain('audio.begin();')
    // No card, no track list, no serial file transfer.
    expect(code).not.toMatch(/#include <Audio\.h>|#include <SD\.h>|\bSD\.|startPlayback|provServiceSerial|PROV_RX_BUFFER/)
  })

  // The raw reader runs before the sink's volume, so the meter needs no
  // compensation and the SD decoder's gain table never ships.
  it('feeds the phone stream into the decoder tap before its volume', () => {
    const code = sketch({ stereoVuMeters: [] })
    expect(code).toContain('_a2dp.set_raw_stream_reader(_btTap);')
    expect(code).toContain('audio_process_i2s((int16_t *)data, (uint16_t)(length / 4), 16, 2, &cont);')
    expect(code).not.toContain('DECODER_VOLUME_TABLE[step]')
    // arduino-audio-tools' I2SStream queues 6 x 512 bytes of 16-bit stereo, not
    // ESP32-audioI2S's 16 x 512 frames, so the tap waits two blocks, not sixteen.
    expect(code).toContain('#define DECODER_TAP_OUTPUT_FRAMES 768')
  })

  it('sends transport to the phone and compiles transport only with controls', () => {
    expect(sketch()).not.toMatch(/pauseResume|_a2dp\.next/)
    const code = sketch({ controls })
    // Only Next is bound, so folding leaves the one direction it can take.
    expect(code).toContain('_a2dp.next();')
    expect(code).not.toContain('_a2dp.previous()')
    expect(code).toContain('if (audio.pauseResume()) playerPaused = !playerPaused;')
    expect(code).not.toContain('playerTrackCount')
  })

  it('reports the phone track details from AVRCP, not file tags', async () => {
    const { playerSongInfoCpp } = await import('../player/playerSongInfoCpp')
    const song = playerSongInfoCpp('Bluetooth')
    expect(song).toContain('static char songTitle[SONG_FIELD_BYTES]')
    expect(song).not.toMatch(/audio_id3data|audio_bitrate|songResetFromFile/)
    expect(playerSongInfoCpp('SD Card')).toContain('void audio_id3data(')
  })
})

describe('Internet Radio Music Player sketch', () => {
  const renderers = {
    buffers: [], helpers: [], count: 2, params: [], audioReactive: [true, true],
    functions: ['void render_p0(uint32_t ms) { (void)ms; }', 'void render_p1(uint32_t ms) { (void)ms; }'],
  }
  const controls = {
    debounceMs: 30, volumeStep: 0.1, brightnessStep: 0.1, repeatDelayMs: 400, repeatIntervalMs: 100,
    bindings: {
      playPause: { kind: 'button' as const, pin: 2, pullup: true },
      next: { kind: 'button' as const, pin: 4, pullup: true },
    },
  }
  const network = { include: '#include <WiFi.h>\n#define FLS_NET_SUPPORTED 1', bootstrap: 'void _netEnsureConnected() {}\nbool _netConnected() { return true; }', setup: [] }
  const radio = (overrides: Record<string, unknown> = {}) => ({
    stations: [{ name: 'Jazz "FM"', url: 'http://jazz.example.com/live' }],
    card: false, page: null, network, ...overrides,
  })
  const sketch = (opts: Record<string, unknown> = {}, radioOpts: Record<string, unknown> = {}) =>
    generatePlayerSketch({}, renderers, { genericPlayer: true, decoderTap: true, radio: radio(radioOpts), ...opts })

  it('streams the compiled stations through the same decoder, with no card or file transfer', () => {
    const code = sketch()
    expect(code.indexOf('#include <Audio.h>')).toBeLessThan(code.indexOf('#include <FastLED.h>'))
    expect(code).toContain('{ "Jazz \\"FM\\"", "http://jazz.example.com/live" },')
    expect(code).toContain('audio.connecttohost(station.url)')
    expect(code).toContain('audio.setPinout(I2S_BCLK, I2S_LRC, I2S_DOUT);')
    expect(code).toContain('_netEnsureConnected();')
    expect(code).toContain('uint32_t posMs = radioClockMs();')
    expect(code).not.toMatch(/#include <SD\.h>|\bSD\.|startPlayback|provServiceSerial|PROV_RX_BUFFER|connecttoFS|sdMounted/)
  })

  // pauseResume() waits on a lock a connecting station holds, for up to four
  // seconds. Called from the LED loop it froze the lights with it, so the
  // button only asks and the radio task does it, as it does a station change.
  it('hands Play/Pause to the radio task instead of waiting on it in the LED loop', () => {
    const code = sketch({ controls })
    expect(code).toContain('void playerPlayPause() { _radioPauseToggle = true; }')
    expect(code).toContain('if (__atomic_exchange_n(&_radioPauseToggle, false, __ATOMIC_ACQ_REL) && audio.pauseResume()) playerPaused = !playerPaused;')
    const loop = code.slice(code.indexOf('void loop() {'))
    expect(loop).not.toContain('pauseResume')
    // No transport, no request flag.
    expect(sketch()).not.toContain('_radioPauseToggle')
  })

  // The library reconnects a silent station forever by itself; the sketch is
  // what gives up on it, as the card player gives up on a file that never starts.
  it('skips a station that never plays or keeps dropping, and rests when all have failed', () => {
    const code = sketch()
    expect(code).toContain('#define RADIO_START_TIMEOUT_MS 12000u')
    expect(code).toContain('_radioSkip("no audio in time");')
    expect(code).toContain('_radioSkip("the stream keeps dropping");')
    expect(code).toContain('_radioState = RADIO_BACKOFF;')
    expect(code).toContain('audio.setConnectionTimeout(1500, 4000);')
  })

  // A station change froze the LEDs 0.4-1.2 s: the name lookup, connect,
  // redirects and decoder start all ran in the LED loop.
  it('talks to the stream only from the radio task, never the LED loop', () => {
    const code = sketch({ controls })
    const task = code.slice(code.indexOf('static void _radioTaskLoop(void *) {'), code.indexOf('static void radioStartTask()'))
    expect(task).toContain('audio.loop();')
    expect(task).toContain('radioService();')
    expect(task).toContain('vTaskDelay(1);')
    expect(code).toContain('xTaskCreatePinnedToCore(_radioTaskLoop, "radio", 8192, nullptr, 2, nullptr, 0);')
    expect(code).toMatch(/radioSetup\(\);\n[\s\S]*radioStartTask\(\);/)
    const loop = code.slice(code.indexOf('void loop() {')).replace(/\/\/.*$/gm, '')
    expect(loop).not.toMatch(/audio\.loop\(\)|radioService\(\)|audio\.stopSong\(\)|audio\.connecttohost/)
    // Next and Previous only ask; the task switches.
    expect(code).toContain('static void radioSelect(uint16_t index) {\n  _radioRequest = index;\n}')
    const service = code.slice(code.indexOf('static void radioService()'), code.indexOf('static uint32_t radioClockMs()'))
    expect(service).toContain('_radioApplyRequest();')
  })

  // ESP32-audioI2S 3.0.12 never advances getAudioCurrentTime() for a web
  // stream, so judging a stall by it reconnected every station every 10 s.
  it('judges a stalled stream by its data, not the decoded clock', () => {
    const code = sketch()
    const service = code.slice(code.indexOf('static void radioService()'), code.indexOf('static uint32_t radioClockMs()'))
    expect(service).toContain('uint32_t fill = audio.inBufferFilled();')
    expect(service).not.toContain('getAudioCurrentTime')
  })

  // On a phone hotspot every station failed with the library's bare "Request
  // failed!"; the log has to say whether the name lookup or the server failed.
  it('says whether the name lookup or the server failed', () => {
    const code = sketch()
    expect(code).toContain('if (!WiFi.hostByName(host, ip) || ip == IPAddress((uint32_t)0)) {')
    expect(code).toContain('_radioWhy = "name lookup failed";')
    expect(code).toContain('_radioWhy = "the server did not answer";')
    expect(code).toContain('if (_radioState == RADIO_IDLE) _radioSkip(_radioWhy);')
    // Every printf format ends in an escape, never a raw line break.
    expect(code).not.toMatch(/Serial\.printf\("[^"\n]*\n/)
  })

  // A router's IPv6 adverts swapped the DHCP DNS server for an IPv6 one the
  // board cannot reach, and every station then failed its lookup.
  it('puts an IPv4 DNS server back before looking a station up', () => {
    const code = sketch()
    const connect = code.slice(code.indexOf('static void _radioConnect()'), code.indexOf('static void _radioSkip('))
    expect(connect.indexOf('_radioKeepIpv4Dns();')).toBeGreaterThan(-1)
    expect(connect.indexOf('_radioKeepIpv4Dns();')).toBeLessThan(connect.indexOf('WiFi.hostByName'))
    expect(code).toContain('esp_netif_set_dns_info(netif, ESP_NETIF_DNS_MAIN, &dns)')
  })

  it('changes station with Next and Previous, and judges no paused stream', () => {
    expect(sketch()).not.toMatch(/radioSelect|playerPaused/)
    const code = sketch({ controls })
    expect(code).toContain('radioSelect((uint16_t)((radioIndex + _radioCount + direction) % _radioCount));')
    expect(code).toContain('if (playerPaused) { _radioStateMs = now; _radioProgressMs = now; return; }')
    expect(code).not.toContain('playerTrackCount')
  })

  it('reads a card playlist only when there is a card', () => {
    const code = sketch({}, { card: true })
    expect(code).toContain('#include <SD.h>')
    expect(code).toContain('File file = SD.open("/stations.m3u");')
    expect(code).toContain('if (sdMounted) radioLoadCard();')
    expect(code).not.toMatch(/provServiceSerial|_musicWalk/)
  })

  it('serves a station page that refuses cross-site posts, and edits only with a code', () => {
    const choose = sketch({}, { page: { port: 80, mdnsName: 'fastled-radio', hostName: 'fastled-radio', wired: false, accessCode: '' } })
    expect(choose).toContain('WebServer _radioServer(80);')
    expect(choose).toContain('if (_radioServer.hasHeader("X-Radio")) return true;')
    expect(choose).toContain('MDNS.begin("fastled-radio")')
    // The address by IP too, at start and in every status line: a .local
    // name does not resolve in Chrome on Windows.
    expect(choose).toContain('WiFi.localIP().toString().c_str()')
    expect(choose).toContain('Serial.printf("[radio] station page: %s (%s)\\n", radioPageAddress(), "http://fastled-radio.local/");')
    expect(choose).toContain(' page=%s\\n"')
    expect(choose).not.toMatch(/RADIO_ACCESS_CODE|\/radio\/add|Preferences prefs;\s+if \(!prefs\.begin\("flsradio", false\)\) return;\s+uint8_t n/)
    const edit = sketch({}, { page: { port: 8080, mdnsName: null, hostName: 'fastled-remote', wired: true, accessCode: 'secret-123' } })
    expect(edit).toContain('static const char RADIO_ACCESS_CODE[] = "secret-123";')
    expect(edit).toContain('_radioServer.on("/radio/add", HTTP_POST, _radioHandleAdd);')
    expect(edit).toContain('WebServer _radioServer(8080);')
    expect(edit).not.toContain('MDNS.begin(')
    expect(edit).toContain('snprintf(address, sizeof address, "http://%s:8080/",')
    expect(edit).toContain('ETH.localIP()')
    // The page's title copy comes ahead of its use, and only a page or a song brings it.
    expect(undeclaredPlayerNames(edit)).toEqual([])
    expect(edit).toContain('static void _textSet(')
    expect(sketch()).not.toContain('_textSet')
  })

  it('leaves the network to a Web Remote that already brings it', () => {
    const code = sketch()
    expect(code.match(/void _netEnsureConnected\(\)/g)).toHaveLength(1)
  })

  it('reports the station and its stream title as the song', async () => {
    const { playerSongInfoCpp } = await import('../player/playerSongInfoCpp')
    const song = playerSongInfoCpp('Internet Radio')
    expect(song).toContain('void audio_bitrate(')
    expect(song).not.toMatch(/audio_id3data|songResetFromFile/)
  })
})

describe('show brightness without player controls', () => {
  const renderers = { buffers: [], helpers: [], functions: ['void render_p0(uint32_t ms) { (void)ms; }'], count: 1, params: [] }
  it.each([false, true])('stays under the Board brightness (ramps %s)', (ramps) => {
    const sketch = generatePlayerSketch({ ledBrightness: 50 }, renderers, { ramps })
    expect(sketch).toContain('FastLED.setBrightness(50)')
    const writes = sketch.split('\n').filter((line) => /setBrightness\(.*(ev\.params\[0\]|\bto\b|\bb\b|rampBrightness\.to)/.test(line))
    expect(writes.length).toBeGreaterThan(0)
    for (const line of writes) expect(line).toMatch(/setBrightness\(scale8\(\(uint8_t\)(ev\.params\[0\]|to|b|rampBrightness\.to), 50\)\)/)
  })
  it('writes the show value straight through at full Board brightness', () => {
    const sketch = generatePlayerSketch({ ledBrightness: 255 }, renderers)
    expect(sketch).toContain('case CMD_SET_BRIGHTNESS: FastLED.setBrightness((uint8_t)ev.params[0]); break;')
  })
})

describe('Music Player sequence step values', () => {
  const renderers = {
    buffers: [], helpers: [],
    functions: Array.from({ length: 2 }, (_, i) => `void render_p${i}(uint32_t ms, float speed) { (void)ms; (void)speed; }`),
    count: 2, params: ['speed'],
  }
  const base = { hold: 4, transition: 'crossfade', transitionSec: 1 }

  it('feeds a step Speed to the patterns from the step table', () => {
    const sketch = generatePlayerSketch({}, renderers, {
      genericPlayer: true, patternOrder: 'Sequence',
      sequence: [{ ...base, index: 0, speed: 0.5 }, { ...base, index: 1, speed: 2, rampSec: 2 }],
    })
    expect(sketch).toContain('static const float seqRoleTo_speed[] PROGMEM = { 0.5f, 2.0f };')
    expect(sketch).toContain('case 0: render_p0(ms, seqRole_speed); break;')
    expect(sketch).toContain('const uint32_t seqRampAt = (uint32_t)(posMs - seqAt);')
    expect(sketch.indexOf('static float seqRole_speed')).toBeLessThan(sketch.indexOf('void renderPattern('))
    // The show-file global is not declared beside it: nothing would set it.
    expect(sketch).not.toMatch(/^float\s+speed\s+=/m)
  })

  it('keeps the table out when no step sets a value', () => {
    const plain = { ...renderers, functions: renderers.functions.map((fn) => fn.replace(', float speed', '').replace(' (void)speed;', '')), params: [] }
    const sketch = generatePlayerSketch({}, plain, {
      genericPlayer: true, patternOrder: 'Sequence',
      sequence: [{ ...base, index: 0 }, { ...base, index: 1 }],
    })
    expect(sketch).not.toContain('seqRole')
  })
})
