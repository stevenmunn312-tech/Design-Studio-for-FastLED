import { describe, expect, it } from 'vitest'
import { finishCpp, withoutUnreadAggregates, withoutUnreadLocals } from '../cppCleanup'

describe('withoutUnreadLocals and warning silencers', () => {
  it('treats a bare (void)name; as no read and drops it with the declaration', () => {
    const source = [
      'void loop() {',
      '  { float cx=1.0f,cy=2.0f;',
      '    float r=sqrtf(cx*cx+cy*cy),angle=atan2f(cy,cx); (void)cx;(void)cy;(void)r;(void)angle;',
      '    float _v=r*2.0f;',
      '    out[0]=_v; }',
      '}',
    ].join('\n')
    const result = withoutUnreadLocals(source)
    expect(result).toContain('float r=sqrtf(cx*cx+cy*cy);')
    expect(result).not.toMatch(/\bangle\b|atan2f/)
    // Silencers of what is still read stay; only the dropped names lose theirs.
    expect(result).toContain('(void)cx;(void)cy;(void)r;')
    expect(result).toContain('float _v=r*2.0f;')
  })

  it('drops geometry no block reads even when two blocks declare the same names', () => {
    const block = (formula: string) => [
      '  { for(int _y=0;_y<H;_y++){',
      '      float cx=_y*0.5f,cy=_y*0.25f;',
      '      float r=sqrtf(cx*cx+cy*cy),angle=atan2f(cy,cx); (void)cx;(void)cy;(void)r;(void)angle;',
      `      float _v=${formula};`,
      '      out[_y]=_v;}}',
    ].join('\n')
    const source = ['void loop() {', block('0.5f'), block('angle'), '}'].join('\n')
    const result = withoutUnreadLocals(source)
    // The first block reads nothing; the second keeps only what angle needs.
    expect(result.match(/sqrtf/g) ?? []).toHaveLength(0)
    expect(result.match(/atan2f/g) ?? []).toHaveLength(1)
    expect(result).not.toMatch(/\(void\)r\b/)
    expect(result.match(/\(void\)cx/g) ?? []).toHaveLength(1)
  })

  it('drops an unread constexpr local whole, leaving no qualifiers behind', () => {
    const source = ['float pass() {', '  static constexpr int RENDER_LEDS = W * H;', '  return 1.0f;', '}'].join('\n')
    expect(withoutUnreadLocals(source)).toBe(['float pass() {', '  return 1.0f;', '}'].join('\n'))
  })

  it('keeps a silenced variable that something else reads', () => {
    const source = 'void loop() { float a=x*2.0f; (void)a; out[0]=a; }'
    expect(withoutUnreadLocals(source)).toBe(source)
  })

  it('keeps a statement where the silencer was an if body', () => {
    const source = 'void loop() { float a=x*2.0f; if (k) (void)a; else out[0]=1; }'
    const result = withoutUnreadLocals(source)
    expect(result).not.toContain('float a')
    expect(result).toContain('if (k) {} else out[0]=1;')
  })

  it('keeps the effects of an unread declaration and drops its silencer', () => {
    const source = 'void loop() { int n=readSensor(); (void)n; }'
    const result = withoutUnreadLocals(source)
    expect(result).toContain('(void)(readSensor());')
    expect(result).not.toContain('(void)n')
  })

  it('leaves a name a macro mentions to the whole-sketch count', () => {
    const source = '#define USE_R r\nvoid loop() { { float r=1.0f; out[0]=USE_R; } { float r=2.0f; (void)r; } }'
    expect(withoutUnreadLocals(source)).toBe(source)
  })
})

describe('withoutUnreadLocals and record members', () => {
  it('keeps a member a final class declares after the methods that read it', () => {
    const source = `class Input final : public Base {
 public:
  void start() {
    _failed = !begin();
    if (!_failed) enable();
  }
  bool error() { return _failed; }
 private:
  bool _failed = false;
};
`
    expect(withoutUnreadLocals(source)).toContain('bool _failed = false;')
  })
})

describe('withoutUnreadAggregates', () => {
  it('drops a table and a struct value nothing reads, and keeps what is read', () => {
    const source = [
      'struct Stamp { float hour; bool valid; };',
      'struct Guard { Guard(); };',
      'static const char* const _names[] = { "a", "b" };',
      'static const uint8_t _map[4] PROGMEM = { 0, 1, 2, 3 };',
      'void loop() {',
      '  Stamp unread = { 1.0f, true };',
      '  Stamp spare;',
      '  Guard held;',
      '  uint8_t made[2] = { next(), 2 };',
      '  out[0] = pgm_read_byte(&_map[1]);',
      '}',
    ].join('\n')
    const result = withoutUnreadAggregates(source)
    expect(result).not.toMatch(/_names|unread|spare/)
    // Read, constructed, or initialized by a call that may have an effect.
    expect(result).toContain('_map[4] PROGMEM')
    expect(result).toContain('Guard held;')
    expect(result).toContain('uint8_t made[2] = { next(), 2 };')
  })
})

describe('finishCpp', () => {
  it('ends a function at the return of a bare block a folded branch left', () => {
    const result = finishCpp([
      'static int pick(int a) {',
      '  if (true) {',
      '    return a;',
      '  }',
      '  int b = a * 2;',
      '  return b;',
      '}',
      'void loop() { out[0] = pick(3); }',
    ].join('\n'))
    expect(result).not.toMatch(/int b|return b/)
    expect(result).toContain('return a;')
  })

  it('moves the analog full-scale block out of loop(), once', () => {
    const block = '#ifndef DS_ANALOG_FULL_SCALE\n#if defined(CONFIG_IDF_TARGET_ESP32S2)\n#define DS_ANALOG_FULL_SCALE 8191.0f  // 13-bit analogRead\n#elif defined(ESP32)\n#define DS_ANALOG_FULL_SCALE 4095.0f  // 12-bit analogRead\n#else\n#define DS_ANALOG_FULL_SCALE 1023.0f  // 10-bit analogRead\n#endif\n#endif\n'
    const result = finishCpp(`#include <FastLED.h>\nvoid loop() {\n${block}  out[0] = analogRead(1) / DS_ANALOG_FULL_SCALE;\n${block}  out[1] = analogRead(2) / DS_ANALOG_FULL_SCALE;\n}\n`)
    expect(result.split('#ifndef DS_ANALOG_FULL_SCALE').length - 1).toBe(1)
    expect(result.indexOf('#ifndef DS_ANALOG_FULL_SCALE')).toBeLessThan(result.indexOf('void loop()'))
  })

  it('drops an #else whose branch was pruned and an include nothing uses', () => {
    const result = finishCpp('#include <WiFiUdp.h>\nvoid loop() {\n#if defined(ESP32)\n  out[0] = 1;\n#else\n#endif\n}\n')
    expect(result).not.toMatch(/#else|WiFiUdp/)
    expect(finishCpp('#include <WiFiUdp.h>\nstatic WiFiUDP udp;\nvoid loop() { udp.flush(); }\n')).toContain('#include <WiFiUdp.h>')
  })
})

describe('folded leftovers', () => {
  it('writes a clamp of three literals as the one it picks, in the type it had', () => {
    const fold = (text: string) => finishCpp(`void loop() { out[0] = ${text}; }\n`)
    expect(fold('constrain(0.5, 0.0f, 1.0f)')).toContain('out[0] = 0.5;')
    expect(fold('constrain((0.19),0.0f,1.0f)')).toContain('out[0] = 0.19;')
    // An int amount among floats was a float: 4 / 3 must not become integer division.
    expect(fold('constrain(4,1.0f,6.0f) / 3')).toContain('out[0] = 4.0f / 3;')
    expect(fold('constrain(9,1.0f,6.0f)')).toContain('out[0] = 6.0f;')
    expect(fold('x - constrain(-2.0f,-1.0f,1.0f)')).toContain('out[0] = x - (-1.0f);')
    // A float bound picked among doubles would change value when widened: left alone.
    expect(fold('constrain(2.5, 0.0f, 0.95f)')).toContain('constrain(2.5, 0.0f, 0.95f)')
    expect(fold('constrain(v, 0.0f, 1.0f)')).toContain('constrain(v, 0.0f, 1.0f)')
  })

  it('drops a first-pass latch that guards nothing, and keeps one that does', () => {
    const spent = finishCpp('void loop() {\n  static bool _seen = false;\n  { if (!_seen) { _seen = true; } }\n  out[0] = 1;\n}\n')
    expect(spent).not.toContain('_seen')
    expect(spent).not.toMatch(/\{\s*\}/)
    const live = finishCpp('void loop() {\n  static bool _seen = false;\n  if (!_seen) { _seen = true; }\n  out[0] = _seen;\n}\n')
    expect(live).toContain('if (!_seen) { _seen = true; }')
  })
})
