/**
 * The integer pattern kernels' C++ lines, compiled natively with FastLED's
 * own sin16 and scale8, must give the preview's bytes exactly for the same
 * per-frame integers. Skipped where no host `g++` is installed.
 */
import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { INOISE8_3D_HOST_CPP, INOISE8_HOST_CPP, LIB8TION_HOST_CPP, inoise8, inoise8x3 } from '../../nodes/shared/lib8tion'
import {
  PACIFICA_PIXEL_CPP, PLASMA_PIXEL_CPP, PLASMA_ROW_CPP, PRIDE_PIXEL_CPP, PRISM_FLASH_TABLE, PRISM_SHARD_TABLE,
  SHOCK_GAUSS_TABLE, SHOCK_ISQRT_CPP, TWINKLE_PIXEL_CPP, auroraFrameCpp, auroraPixel, auroraPixelCpp,
  auroraRow, cascadeFrame, cascadeFrameCpp, cascadePixel, cascadePixelCpp, pacificaPixel, plasmaFrame, plasmaIndex,
  powTableCpp, pridePixel, prismPixel, prismPixelCpp, shockFrame, shockPixel, shockPixelCpp, stormFrameCpp,
  stormPixel, stormPixelCpp, twinklePixel,
  BLOOM_CRISP_TABLE, RINGS_CRISP_TABLE, TURBULENT_CRISP_TABLE, WELL_CRISP_TABLE, bloomFrame, bloomPixel, bloomPixelCpp,
  ringsFrame, ringsPixel, ringsPixelCpp, turbulentFrame, turbulentPixel, turbulentPixelCpp, wellFrame, wellIndex, wellPixel, wellPixelCpp, WELL_INDEX_CPP,
  wordTableCpp,
  ATAN16_HELPER_CPP, KALEIDO_PIXEL_CPP, atan2_16, kaleidoFrame, kaleidoPixel,
  EMBER_PIXEL_CPP, MOSAIC_PIXEL_CPP, WAVES_PIXEL_CPP, emberFrame, emberPixel, mosaicCell, wavesFrame, wavesPixel,
  BURST_PIXEL_CPP, POLAR_PIXEL_CPP, SPIRAL_PIXEL_CPP, burstFrame, burstPixel, polarFrame, polarPixel, spiralFrame, spiralPixel,
  trailColumnPass, trailColumnPassCpp, trailRowPass, trailRowPassCpp,
  kaleidoSource, kaleidoSourceCpp,
  NOISE_FIELD_PIXEL_CPP, noiseFieldFrame, noiseFieldSum,
  sineFieldFrame, sineFieldSum, SINE_FIELD_VALUE_CPP,
  ARRAY_OVER_CPP, ARRAY_SOURCE_CPP, arrayCopy, arrayOver, arraySource,
  blendMix8, blendMix8Cpp, feedbackFrame, feedbackSource, feedbackSourceCpp,
  WALLPAPER_HELPER_CPP, sampleFrameQ8, sampleFrameQ8Cpp, wallpaperFrame, wallpaperSourceQ8,
  LATTICE_Q12_CPP, TRUCHET_Q12_CPP, latticeCellQ12, truchetDistanceQ12, truchetFrame, truchetLineQ16, truchetPixel,
  truchetPixelCpp,
  wireVertexQ8, wireframeEdgeCpp, wireframeEdgeQ8,
  phyllotaxisPoint, phyllotaxisPointCpp, splatDiscQ8, splatDiscQ8Cpp,
} from '../../nodes/shared/integerPatterns'

const HAS_GPP = spawnSync('g++', ['--version']).status === 0

function runNative(W: number, H: number, frame: string[], pixel: string[], print: string): number[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'int-pattern-parity-'))
  try {
    const source = path.join(dir, 'kernel.cpp'), binary = path.join(dir, 'kernel')
    writeFileSync(source, [
      '#include <cstdio>', '#include <cstdint>', '#include <cstdlib>', '#include <algorithm>', 'using std::min; using std::max;',
      'struct CRGB { uint8_t r, g, b; CRGB() : r(0), g(0), b(0) {} CRGB(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}',
      '  void nscale8(uint8_t s) { r = ((uint16_t)r * (s + 1)) >> 8; g = ((uint16_t)g * (s + 1)) >> 8; b = ((uint16_t)b * (s + 1)) >> 8; }',
      '  CRGB &operator+=(const CRGB &o) { r = r + o.r > 255 ? 255 : r + o.r; g = g + o.g > 255 ? 255 : g + o.g; b = b + o.b > 255 ? 255 : b + o.b; return *this; } };',
      'template <class T> static T constrain(T v, T lo, T hi) { return v < lo ? lo : v > hi ? hi : v; }', LIB8TION_HOST_CPP, INOISE8_HOST_CPP, INOISE8_3D_HOST_CPP, ATAN16_HELPER_CPP,
      `#define WIDTH ${W}`, `#define HEIGHT ${H}`, LATTICE_Q12_CPP, WALLPAPER_HELPER_CPP, TRUCHET_Q12_CPP,
      'int main(){', ...frame, '  int _i=0;',
      '  for(int _y=0;_y<HEIGHT;_y++) for(int _x=0;_x<WIDTH;_x++){', ...pixel.map((l) => `    ${l}`),
      `    printf(${print}); _i++; } }`,
    ].join('\n'))
    execFileSync('g++', ['-O2', '-Wall', '-Werror', '-Wno-unused-variable', '-Wno-unused-function', '-o', binary, source])
    return execFileSync(binary, { encoding: 'utf8' }).trim().split(/\s+/).map(Number)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function grid(W: number, H: number, pixel: (x: number, y: number, i: number) => number[]): number[] {
  const out: number[] = []
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) out.push(...pixel(x, y, i))
  return out
}

// Frames far from the origin as well as near it: the angles wrap, and the
// phase of a long-running sketch is large.
const SIZES = [[16, 16], [17, 5], [64, 1]] as const

describe.skipIf(!HAS_GPP)('integer pattern kernels native parity', () => {
  it.each(SIZES)('Plasma matches on %ix%i', (W, H) => {
    // The classic size and a scaled one: Scale multiplies each per-pixel step.
    const steps = [plasmaFrame(0, 1), plasmaFrame(0, 1.37)]
    for (const f of [
      { ...steps[0], a1: 0, a2: 0, a3: 0, a4: 0, t8: 0 },
      { ...steps[1], a1: -40211, a2: 61234, a3: -7, a4: 30001, t8: 201 },
    ]) {
      const native = runNative(W, H,
        [`int32_t _pa1=${f.a1},_pa2=${f.a2},_pa3=${f.a3},_pa4=${f.a4},_pk3=${f.k3},_pk5=${f.k5},_pkr=${f.kr}; uint8_t _pt8=${f.t8};`],
        [PLASMA_ROW_CPP, ...PLASMA_PIXEL_CPP], '"%u ",_idx')
      expect(grid(W, H, (x, y) => [plasmaIndex(x, y, W, H, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Pride2015 matches on %ix%i', (W, H) => {
    for (const f of [{ hueStep: 437, hue0: 0, briStep: 12516, bri0: 0 }, { hueStep: 2184, hue0: -65000, briStep: 62582, bri0: -12345 }]) {
      const native = runNative(W, H,
        [`int32_t _hs=${f.hueStep},_h0=${f.hue0},_bs=${f.briStep},_b0=${f.bri0};`],
        PRIDE_PIXEL_CPP, '"%u %u ",_hue,_bri')
      expect(grid(W, H, (_x, _y, i) => { const p = pridePixel(i, f); return [p.hue, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Pacifica matches on %ix%i', (W, H) => {
    for (const f of [
      { k1: 1564, k2x: 782, k2y: 521, k3: 417, kfx: 4694, kfy: 2086, a1: 0, a2: 0, a3: 0, af: 0 },
      { k1: 6258, k2x: 3129, k2y: 2086, k3: 1669, kfx: 18774, kfy: 8344, a1: 50211, a2: -31000, a3: 12, af: -64000 },
    ]) {
      const native = runNative(W, H, [
        `int32_t _k1=${f.k1},_k2x=${f.k2x},_k2y=${f.k2y},_k3=${f.k3},_kfx=${f.kfx},_kfy=${f.kfy};`,
        `int32_t _a1=${f.a1},_a2=${f.a2},_a3=${f.a3},_af=${f.af};`,
      ], PACIFICA_PIXEL_CPP, '"%u %u ",_n,_w')
      expect(grid(W, H, (x, y) => { const p = pacificaPixel(x, y, f); return [p.n, p.w] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('TwinkleFox matches on %ix%i', (W, H) => {
    for (const f of [{ phase32: 0, whole: 6, fraction: 0 }, { phase32: 16_000_000, whole: 3, fraction: 128 }, { phase32: 777_777, whole: 1, fraction: 255 }]) {
      const seed = 7 * 131
      const native = runNative(W, H, [`uint32_t _tp32=${f.phase32}; int _tn=${f.whole}; uint8_t _tf=${f.fraction};`],
        [`int _si=_i+${seed};`, ...TWINKLE_PIXEL_CPP], '"%u %u ",_tc,_tb')
      expect(grid(W, H, (_x, _y, i) => { const p = twinklePixel(i + seed, f); return [p.color, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('TreblePrism matches on %ix%i', (W, H) => {
    for (const f of [{ wa: 0, wb: 0, wf: 0, shardGain: 255, flashGain: 229 }, { wa: -61000, wb: 33333, wf: -2, shardGain: 76, flashGain: 0 }]) {
      const native = runNative(W, H, [
        powTableCpp('_tpShard_n', PRISM_SHARD_TABLE), powTableCpp('_tpFlash_n', PRISM_FLASH_TABLE),
        `int32_t _wa=${f.wa},_wb=${f.wb},_wf=${f.wf}; uint8_t _g1=${f.shardGain},_g2=${f.flashGain};`,
      ], prismPixelCpp('n'), '"%u ",_pv')
      expect(grid(W, H, (x, y) => [prismPixel(x, y, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('HiHatShards matches on %ix%i', (W, H) => {
    // The tables come from the frame lines; the frame integers are set after them.
    const tables = stormFrameCpp('0.0f', '1.0f', '0.5f', '0.0f', '1.0f', '0.0f', 'n').filter((l) => l.startsWith('static'))
    for (const f of [
      { scale: 32768, cos: 32767, sin: 0, freq: 205, phase: 0, gain: 255, mids: 0 },
      { scale: 58982, cos: -23170, sin: 23170, freq: 845, phase: -40000, gain: 63, mids: 6553 },
    ]) {
      const native = runNative(W, H, [
        ...tables,
        `int32_t _psSc=${f.scale},_psCo=${f.cos},_psSi=${f.sin},_psFr=${f.freq},_psP0=${f.phase},_psM=${f.mids}; uint8_t _psG=${f.gain};`,
      ], stormPixelCpp('n'), '"%u %u ",_psIdx,_psV')
      expect(grid(W, H, (x, y) => { const p = stormPixel(x, y, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('AudioCascade matches on %ix%i', (W, H) => {
    const tables = cascadeFrameCpp('0', '0', '0', '0', '0', '0', '0', '0', 'n').filter((l) => l.startsWith('static'))
    for (const f of [
      cascadeFrame(W, H, 0.5, 0.5, 0.5, 0.7, 0, 0, 0, 0),
      cascadeFrame(W, H, 1, 0.2, 0.9, 1, 812.3, -77.1, 4021.9, 55.5),
    ]) {
      const native = runNative(W, H, [
        ...tables,
        `int32_t _acRx=${f.rx},_acRy=${f.ry},_acSx=${f.sx},_acSy=${f.sy},_acHx=${f.hx},_acHy=${f.hy},_acR=${f.ribbon},_acS=${f.sweep},_acH=${f.shimmer};`,
        `uint8_t _acG1=${f.bodyGain},_acB=${f.bass},_acG2=${f.shimmerGain}; int32_t _acPx=${f.px},_acPy=${f.py},_acP0=${f.p0};`,
      ], cascadePixelCpp('n'), '"%u %u ",_acIdx,_acV')
      expect(grid(W, H, (x, y) => { const p = cascadePixel(x, y, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('VocalAurora matches on %ix%i', (W, H) => {
    const table = auroraFrameCpp('1.0f', 'n')[0]
    for (const [drift, level, brightness] of [[0, 0, 255], [37.25, 1.9, 101]]) {
      const rows = Array.from({ length: H }, (_, y) => auroraRow(y, H, drift, level))
      const native = runNative(W, H, [
        table, `int32_t _vaInv=${Math.trunc(65536 / Math.max(2, W))}; uint8_t _vaVB=${brightness};`,
        `static const int32_t _offs[${H}][3]={${rows.map((r) => `{${r.off.join(',')}}`).join(',')}};`,
        `static const int32_t _amps[${H}][3]={${rows.map((r) => `{${r.amp.join(',')}}`).join(',')}};`,
      ], ['const int32_t *_vaOff=_offs[_y], *_vaAmp=_amps[_y];', ...auroraPixelCpp('n')], '"%u ",_vaV')
      expect(grid(W, H, (x, y) => [auroraPixel(x, W, rows[y], brightness)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('KickShock matches on %ix%i', (W, H) => {
    for (const [tiles, additive] of [[1, true], [3, false]] as const) {
      const tw = W / tiles, th = H / tiles, cx = (tw - 1) / 2, cy = (th - 1) / 2
      const f = shockFrame(tiles, cx, cy, Math.max(1e-6, Math.hypot(cx, cy)), 0.8, 0.6, 31.7, additive, [
        { x: cx, y: cy, age: 0.4, speed: 0.6, band: 0.1, life: 1.9 },
        { x: cx * 0.3, y: cy * 1.4, age: 0.1, speed: 1.08, band: 0.003, life: 1 },
      ])
      const list = (k: 'x' | 'y' | 'radius' | 'band' | 'fade') => f.rings.map((r) => r[k]).join(',')
      const native = runNative(W, H, [
        `static const uint16_t _ksGauss_n[257] PROGMEM = {${SHOCK_GAUSS_TABLE.join(',')}};`, SHOCK_ISQRT_CPP,
        `int32_t _ksT=${f.tiles},_ksCx4=${f.cx},_ksCy4=${f.cy},_ksInvM=${f.invMax},_ksPJ=${f.jitterPhase};`,
        `uint8_t _ksG=${f.gain},_ksC=${f.floor},_ksHA=${f.jitter},_ksPI=${f.palette};`,
        `int32_t _ksRx[]={${list('x')}},_ksRy[]={${list('y')}},_ksRr[]={${list('radius')}},_ksKb[]={${list('band')}}; uint8_t _ksFd[]={${list('fade')}}; int _ksN=${f.rings.length};`,
      ], shockPixelCpp(additive, 'n'), '"%u %u ",_ksIdx,_ksV')
      expect(grid(W, H, (x, y) => { const p = shockPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it('the inoise8 port matches FastLED across cells, wraps and fractions', () => {
    // 64x64 points stepped by primes, so every cell corner, fraction and wrap is hit.
    const native = runNative(64, 64, [], ['uint16_t _nx=(uint16_t)(_x*1031+_y*7), _ny=(uint16_t)(_y*1021+_x*13+40000);'], '"%u ",inoise8(_nx,_ny)')
    expect(grid(64, 64, (x, y) => [inoise8(x * 1031 + y * 7, y * 1021 + x * 13 + 40000)])).toEqual(native)
  }, 60_000)

  it.each(SIZES)('BassRings matches on %ix%i', (W, H) => {
    for (const f of [ringsFrame(Math.hypot(W / 2, H / 2), 4, 0, 0.04, 0.16), ringsFrame(Math.hypot(W / 2, H / 2), 12, -903.7, 0.14, 1)]) {
      const native = runNative(W, H, [
        powTableCpp('_brCrisp_n', RINGS_CRISP_TABLE),
        `int32_t _brInvM=${f.invMax},_brK=${f.rings},_brP=${f.phase}; uint8_t _brF=${f.floor},_brG=${f.gain};`,
      ], ringsPixelCpp('n'), '"%u %u ",_brIdx,_brV')
      expect(grid(W, H, (x, y) => { const p = ringsPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('GravityWell matches on %ix%i', (W, H) => {
    const cx = (W - 1) / 2, cy = (H - 1) / 2
    for (const f of [wellFrame(cx, cy, Math.max(1e-6, Math.hypot(cx, cy)), 5, 0, 0.03, 0.15), wellFrame(cx + 1.7, cy - 0.4, Math.max(1e-6, Math.hypot(cx, cy)), 15, 77.7, 0.11, 1)]) {
      const native = runNative(W, H, [
        powTableCpp('_gwCrisp_n', WELL_CRISP_TABLE),
        `int32_t _gwX=${f.wx},_gwY=${f.wy},_gwInvM=${f.invMax},_gwK=${f.k},_gwP=${f.phase}; uint8_t _gwF=${f.floor},_gwG=${f.gain};`,
      ], [...wellPixelCpp('n'), WELL_INDEX_CPP], '"%u %u ",_gwIdx,_gwV')
      expect(grid(W, H, (x, y) => [wellIndex(x, y, f), wellPixel(x, y, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('MidrangeBloom matches on %ix%i', (W, H) => {
    for (const f of [bloomFrame(W, H, 0, 0.5, 0.7), bloomFrame(W, H, 433.1, 1, 1)]) {
      const native = runNative(W, H, [
        powTableCpp('_mbCrisp_n', BLOOM_CRISP_TABLE),
        `int32_t _mbIx=${f.invX},_mbIy=${f.invY},_mbA1=${f.a1},_mbA2=${f.a2},_mbBP=${f.bloomPhase},_mbBK=${f.bloomStep},_mbP0=${f.p0}; uint8_t _mbG=${f.gain};`,
      ], bloomPixelCpp('n'), '"%u %u ",_mbIdx,_mbV')
      expect(grid(W, H, (x, y) => { const p = bloomPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('TurbulentBloom matches on %ix%i', (W, H) => {
    for (const f of [turbulentFrame(W, H, 0, 0, 0.45, 0.75, 0, 0.6), turbulentFrame(W, H, 391.2, -57.3, 0.75, 1.2, 1201.5, 1)]) {
      const native = runNative(W, H, [
        wordTableCpp('_tbCrisp_n', TURBULENT_CRISP_TABLE),
        `int32_t _tbIx=${f.invX},_tbIy=${f.invY},_tbF=${f.fast},_tbS=${f.slow},_tbTA=${f.trebleAmp},_tbMA=${f.midsAmp},_tbP1=${f.p1},_tbP2=${f.p2};`,
        `uint8_t _tbG=${f.gain},_tbPI=${f.palette};`,
      ], turbulentPixelCpp('n'), '"%u %u ",_tbIdx,_tbV')
      expect(grid(W, H, (x, y) => { const p = turbulentPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it('the integer atan2 matches across octants, axes and large inputs', () => {
    const native = runNative(64, 64, [], ['int32_t _ay=(_y-32)*(_y%3?37:1031), _ax=(_x-32)*(_x%5?29:977);'], '"%u ",_atan2_16(_ay,_ax)')
    expect(grid(64, 64, (x, y) => [atan2_16((y - 32) * (y % 3 ? 37 : 1031), (x - 32) * (x % 5 ? 29 : 977))])).toEqual(native)
    // Within 0.01 degree of Math.atan2 away from the origin.
    for (let i = 1; i < 2000; i++) {
      const x = Math.round(Math.cos(i) * i * 7), y = Math.round(Math.sin(i * 1.3) * i * 5)
      if (!x && !y) continue
      const exact = ((Math.atan2(y, x) / (2 * Math.PI)) * 65536 + 65536) % 65536
      const err = Math.abs(((atan2_16(y, x) - exact + 98304) % 65536) - 32768)
      expect(err).toBeLessThan(65536 / 36000)
    }
  }, 60_000)

  it.each(SIZES)('BeatKaleidoscope matches on %ix%i', (W, H) => {
    const cx = (W - 1) / 2, cy = (H - 1) / 2
    for (const f of [kaleidoFrame(Math.max(1e-6, Math.hypot(cx, cy)), 0, 6, 0, 0, 0.7, 0), kaleidoFrame(Math.max(1e-6, Math.hypot(cx, cy)), -71.3, 12, 1, 803.2, 1, 270)]) {
      const native = runNative(W, H, [
        `int32_t _bkInvM=${f.invMax},_bkRot=${f.rotation},_bkW=${f.wedge},_bkK8=${f.ring8},_bkK5=${f.ring5},_bkP=${f.phase};`,
        `uint8_t _bkG=${f.gain},_bkPB=${f.punch},_bkH=${f.hue};`,
      ], KALEIDO_PIXEL_CPP, '"%u %u ",_bkIdx,_bkV')
      expect(grid(W, H, (x, y) => { const p = kaleidoPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('EmberPulse matches on %ix%i', (W, H) => {
    for (const f of [emberFrame(W, H, 0.5, 0.5, 0.5, 0.7, 0, 0), emberFrame(W, H, 1, 0.1, 0.9, 1, -301.4, 1)]) {
      const native = runNative(W, H, [
        `int32_t _epSx=${f.stepX},_epSy=${f.stepY},_epB=${f.bass},_epM=${f.mids},_epT=${f.treble},_epF1=${f.f1},_epF2=${f.f2},_epS3=${f.strength3},_epS65=${f.strength65},_epBu=${f.burst};`,
      ], EMBER_PIXEL_CPP, '"%u ",_epH')
      expect(grid(W, H, (x, y) => [emberPixel(x, y, H, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('MidrangeWaves matches on %ix%i', (W, H) => {
    for (const f of [wavesFrame(0, 0.7, 0.1), wavesFrame(-655.1, 2.5, 1)]) {
      const native = runNative(W, H, [`int32_t _mwPx=${f.px},_mwPy=${f.py},_mwC=${f.contrast}; uint8_t _mwI=${f.intensity};`], WAVES_PIXEL_CPP, '"%u %u ",_mwIdx,_mwV')
      expect(grid(W, H, (x, y) => { const p = wavesPixel(x, y, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('SpectraMosaic finds the same cell on %ix%i', (W, H) => {
    for (const n of [2, 3, 7, 8]) {
      const native = runNative(W, H, [`int _smN=${n};`], MOSAIC_PIXEL_CPP, '"%d ",_mc')
      expect(grid(W, H, (x, y) => [mosaicCell(y, n, H) * n + mosaicCell(x, n, W)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Spiral matches on %ix%i', (W, H) => {
    for (const f of [spiralFrame(W, H, 2, 0, 0), spiralFrame(W, H, 7.5, -88.8, 1234.5)]) {
      const native = runNative(W, H, [`int32_t _spInvM=${f.invMax},_spArms=${f.arms},_spP=${f.phase}; uint8_t _spPI=${f.palette};`], SPIRAL_PIXEL_CPP, '"%u %u ",_spIdx,_spV')
      expect(grid(W, H, (x, y) => { const p = spiralPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('RadialBurst matches on %ix%i', (W, H) => {
    for (const f of [burstFrame(W, H, 8, 0), burstFrame(W, H, 32, 501.25)]) {
      const native = runNative(W, H, [`int32_t _rbInvM=${f.invMax},_rbK=${f.rings},_rbP=${f.phase};`], BURST_PIXEL_CPP, '"%u %u ",_rbIdx,_rbV')
      expect(grid(W, H, (x, y) => { const p = burstPixel(x, y, W, H, f); return [p.index, p.bri] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('PolarGradient matches on %ix%i', (W, H) => {
    for (const f of [polarFrame(W, H, 0, 0.3, 1, 0), polarFrame(W, H, 45, -71.4, 16, 0.6), polarFrame(W, H, 300, 255.9, 3, 1)]) {
      const native = runNative(W, H, [`int32_t _pgInvM=${f.invMax},_pgT=${f.turn},_pgDr=${f.drift},_pgRp=${f.repeat},_pgMx=${f.mix};`], POLAR_PIXEL_CPP, '"%u ",_pgIdx')
      expect(grid(W, H, (x, y) => [polarPixel(x, y, W, H, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('ColorTrails advection matches on %ix%i', (W, H) => {
    let seed = 12345
    const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24
    const start = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: rand(), g: rand(), b: rand() })))
    const rowShifts = Array.from({ length: H }, (_, y) => [256, -256, 0, 1, -1, 129, -77][y % 7])
    const colShifts = Array.from({ length: W }, (_, x) => [-200, 13, 256, 0, -1][x % 5])
    const fade15 = 32742
    const frame = start.map((row) => row.map((c) => ({ ...c }))), tmp = start.map((row) => row.map(() => ({ r: 0, g: 0, b: 0 })))
    for (let y = 0; y < H; y++) trailRowPass(frame, tmp, y, rowShifts[y], W)
    for (let x = 0; x < W; x++) trailColumnPass(tmp, frame, x, colShifts[x], fade15, H)
    const bytes = start.flat().flatMap((c) => [c.r, c.g, c.b]).join(',')
    const dir = mkdtempSync(path.join(tmpdir(), 'int-pattern-parity-'))
    try {
      const source = path.join(dir, 'trails.cpp'), binary = path.join(dir, 'trails')
      writeFileSync(source, [
        '#include <cstdio>', '#include <cstdint>',
        'struct CRGB { uint8_t r, g, b; CRGB() : r(0), g(0), b(0) {} CRGB(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {} };',
        `#define WIDTH ${W}`, `#define HEIGHT ${H}`,
        `static const uint8_t _start[] = {${bytes}}; static CRGB ob[WIDTH*HEIGHT], tmp[WIDTH*HEIGHT];`,
        `static const int32_t _rows[] = {${rowShifts.join(',')}}, _cols[] = {${colShifts.join(',')}};`,
        'int main(){ for(int i=0;i<WIDTH*HEIGHT;i++) ob[i]=CRGB(_start[i*3],_start[i*3+1],_start[i*3+2]); uint32_t _fd15=' + fade15 + ';',
        `  for(int _y=0;_y<HEIGHT;_y++){ int32_t _s8=_rows[_y]; ${trailRowPassCpp('ob', 'tmp')} }`,
        `  for(int _x=0;_x<WIDTH;_x++){ int32_t _s8=_cols[_x]; ${trailColumnPassCpp('tmp', 'ob')} }`,
        '  for(int i=0;i<WIDTH*HEIGHT;i++) printf("%u %u %u ", ob[i].r, ob[i].g, ob[i].b); }',
      ].join('\n'))
      execFileSync('g++', ['-O2', '-Wall', '-Werror', '-Wno-unused-variable', '-Wno-unused-function', '-o', binary, source])
      const native = execFileSync(binary, { encoding: 'utf8' }).trim().split(/\s+/).map(Number)
      expect(frame.flat().flatMap((c) => [c.r, c.g, c.b])).toEqual(native)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it.each([...SIZES, [1, 30]] as const)('Mirror radial finds the same source pixel on %ix%i', (W, H) => {
    for (const segments of [2, 5, 6, 16]) {
      const wedge = Math.trunc(65536 / segments)
      const native = runNative(W, H, [`int32_t _kW=${wedge};`], kaleidoSourceCpp(false), '"%d ",_kSrc')
      expect(grid(W, H, (x, y) => [kaleidoSource(x, y, W, H, wedge)])).toEqual(native)
    }
  }, 60_000)

  // The turn wraps round the 16-bit circle on both sides, past a whole turn
  // and backwards too.
  it.each([...SIZES, [1, 30]] as const)('Mirror radial turns the same on %ix%i', (W, H) => {
    for (const [segments, turn] of [[6, 1], [5, 8192], [7, 40000], [16, 65535]]) {
      const wedge = Math.trunc(65536 / segments)
      const native = runNative(W, H, [`int32_t _kW=${wedge}; uint16_t _kT=${turn};`], kaleidoSourceCpp(true), '"%d ",_kSrc')
      expect(grid(W, H, (x, y) => [kaleidoSource(x, y, W, H, wedge, turn)])).toEqual(native)
    }
  }, 60_000)

  it('the 3-D inoise8 port matches FastLED across cells, wraps and fractions', () => {
    const native = runNative(64, 64, [], ['uint16_t _nx=(uint16_t)(_x*1031+_y*7), _ny=(uint16_t)(_y*1021+_x*13+40000), _nz=(uint16_t)(_x*_y*77+_x*3);'], '"%u ",inoise8(_nx,_ny,_nz)')
    expect(grid(64, 64, (x, y) => [inoise8x3(x * 1031 + y * 7, y * 1021 + x * 13 + 40000, x * y * 77 + x * 3)])).toEqual(native)
  }, 60_000)

  it.each(SIZES)('FieldNoise matches on %ix%i', (W, H) => {
    for (const f of [noiseFieldFrame(0.3, 0, 4), noiseFieldFrame(1.2, 1777.7, 6), noiseFieldFrame(0.05, -12.5, 1)]) {
      const native = runNative(W, H, [`int32_t _fnQ=${f.freq}; uint16_t _z=${f.z}; int _fnO=${f.octaves};`], NOISE_FIELD_PIXEL_CPP, '"%d ",_fv')
      expect(grid(W, H, (x, y) => [noiseFieldSum(x, y, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Noise (field) matches on %ix%i', (W, H) => {
    for (const f of [sineFieldFrame(0.5, 0), sineFieldFrame(2, -401.3)]) {
      const sum = SINE_FIELD_VALUE_CPP.replace('*(1.0f/131072.0f)', '')
      const native = runNative(W, H, [`int32_t _nfK=${f.step},_nfPx=${f.px},_nfPy=${f.py};`], [`int32_t _sum=${sum};`], '"%d ",_sum')
      expect(grid(W, H, (x, y) => [sineFieldSum(x, y, f)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Array finds the same source pixel on %ix%i', (W, H) => {
    for (const c of [arrayCopy(0, 3, 0, 0, 1, 0.7), arrayCopy(3, 3, -1.5, 25, 0.8, 0.7), arrayCopy(31, -0.4, 0.9, -170, 0.05, 1)]) {
      const native = runNative(W, H, [`int32_t _aox=${c.ox},_aoy=${c.oy},_aco=${c.cos},_asi=${c.sin},_ainv=${c.inv};`], ARRAY_SOURCE_CPP, '"%d ",_aSrc')
      expect(grid(W, H, (x, y) => [arraySource(x, y, W, H, c)])).toEqual(native)
    }
  }, 60_000)

  it('Array over-blend matches for every base and cover', () => {
    const native = runNative(256, 256, [], [`uint8_t _ob=${ARRAY_OVER_CPP('_x', '_y', '(uint8_t)((_x*7+_y)&255)')};`], '"%u ",_ob')
    expect(grid(256, 256, (x, y) => [arrayOver(x, y, (x * 7 + y) & 255)])).toEqual(native)
  }, 60_000)

  it.each(['multiply', 'screen', 'overlay', 'add', 'difference', 'lighten'])('the %s blend matches for every pair at several opacities', (mode) => {
    for (const op of [0, 1, 128, 254, 255]) {
      const native = runNative(256, 256, [`uint8_t _op=${op};`], [`uint8_t _a=_x,_b=_y; uint8_t _m=${blendMix8Cpp(mode, '_a', '_b', '_op')};`], '"%u ",_m')
      expect(grid(256, 256, (x, y) => [blendMix8(mode, x, y, op)])).toEqual(native)
    }
  }, 120_000)

  it.each(SIZES)('FrameFeedback finds the same source pixel on %ix%i', (W, H) => {
    for (const mode of ['translate', 'rotate', 'scale', 'zoomTurn', 'none']) {
      for (const f of [feedbackFrame(0.6, -1.3, 7, 1.05), feedbackFrame(-17.2, 3.9, -135, 0.3)]) {
        const native = runNative(W, H, [`int32_t _fbDx=${f.dx},_fbDy=${f.dy},_fbCo=${f.cos},_fbSi=${f.sin},_fbInv=${f.inv};`], feedbackSourceCpp(mode), '"%d ",_fbSrc')
        expect(grid(W, H, (x, y) => [feedbackSource(mode, x, y, W, H, f)])).toEqual(native)
      }
    }
  }, 120_000)

  it.each(SIZES)('the wallpaper lookup matches for every group on %ix%i', (W, H) => {
    for (const f of [wallpaperFrame(W, 2, 0, 0, 0, 0), wallpaperFrame(W, 7.3, -33, 911.4, 2.6, -7.9), wallpaperFrame(W, 0.5, 180, -360, -8, 8)]) {
      for (let group = 0; group < 9; group++) {
        const native = runNative(W, H, [`int32_t _wpK=${f.k8},_wpCo=${f.cos},_wpSi=${f.sin},_wpOx=${f.ox},_wpOy=${f.oy};`],
          [`int32_t _sx,_sy; _wallpaperSourceQ8(_x,_y,${group},_wpK,_wpCo,_wpSi,_wpOx,_wpOy,_sx,_sy);`], '"%d %d ",_sx,_sy')
        expect(grid(W, H, (x, y) => wallpaperSourceQ8(group, x, y, W, H, f))).toEqual(native)
      }
    }
  }, 180_000)

  it.each(SIZES)('the Q8 bilinear sampler matches on %ix%i', (W, H) => {
    const src = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => ({ r: (x * 37 + y * 11) & 255, g: (x * y * 7) & 255, b: (255 - x * 13) & 255 })))
    const bytes = src.flat().map((c) => `CRGB(${c.r},${c.g},${c.b})`).join(',')
    const native = runNative(W, H, [`static const CRGB _src[WIDTH*HEIGHT]={${bytes}};`],
      [`int32_t _sx=_x*301-700,_sy=_y*277-300;`, ...sampleFrameQ8Cpp('_src')], '"%u %u %u ",_wpC.r,_wpC.g,_wpC.b')
    expect(grid(W, H, (x, y) => { const c = sampleFrameQ8(src, x * 301 - 700, y * 277 - 300, W, H); return [c.r, c.g, c.b] })).toEqual(native)
  }, 60_000)

  it.each([false, true])('the lattice cell finder matches with hex %s', (hex) => {
    const native = runNative(64, 64, [], ['int32_t _lx,_ly,_a,_b; _latticeCellQ12((_x-32)*977+_y*13,(_y-32)*1013-_x*7,' + hex + ',_lx,_ly,_a,_b);'], '"%d %d %d %d ",_lx,_ly,_a,_b')
    expect(grid(64, 64, (x, y) => { const c = latticeCellQ12((x - 32) * 977 + y * 13, (y - 32) * 1013 - x * 7, hex); return [c.lx, c.ly, c.a, c.b] })).toEqual(native)
  }, 60_000)

  it.each([[0, 0], [0, 1], [0, 2], [0, 4], [1, 3]])('Truchet distance matches for lattice %i motif %i', (lattice, motif) => {
    for (const orientation of [0, 1]) {
      const native = runNative(64, 64, [], [`int32_t _d=_truchetDistanceQ12(${lattice},${motif},(_x-32)*97,(_y-32)*89,${orientation});`, 'int32_t _v=_truchetLineQ16(_d,(_x*_y)&2047);'], '"%d %d ",_d,_v')
      expect(grid(64, 64, (x, y) => { const d = truchetDistanceQ12(lattice, motif, (x - 32) * 97, (y - 32) * 89, orientation); return [d, truchetLineQ16(d, (x * y) & 2047)] })).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('a Truchet pixel matches end to end on %ix%i', (W, H) => {
    for (const [hex, motif, orientations] of [[false, 0, 2], [false, 2, 1], [true, 3, 2]] as const) {
      const f = truchetFrame(W, 4.5, -37, 123.4, 0.08)
      const native = runNative(W, H, [`int32_t _trK=${f.k8},_trCo=${f.cos},_trSi=${f.sin},_trOx=${f.scroll},_trW=${f.width};`],
        [...truchetPixelCpp(hex, '3', 42, orientations), `int32_t _v=_truchetLineQ16(_truchetDistanceQ12(${hex ? 1 : 0},${motif},_lx,_ly,_orientation),_trW);`], '"%d ",_v')
      expect(grid(W, H, (x, y) => [truchetPixel(x, y, W, H, f, hex, motif, 3, 42, orientations)])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('Wireframe3D edges match on %ix%i', (W, H) => {
    // A projected cube: some vertices off canvas, one edge degenerate.
    const verts = [[-1.3, 0.2, 0], [W * 0.7, H * 0.3, 0.9], [W * 0.4, H + 1.7, 0.4], [W * 0.4, H + 1.7, 0.4], [W - 0.5, -0.8, 1], [W * 0.5, H * 0.5, 0.55]]
      .map(([x, y, d]) => wireVertexQ8(x, y, d))
    const edges = [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0, 1, 4]
    const color = { r: 0, g: 200, b: 255 }
    for (const depthShade of [true, false]) {
      const frame = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 0, g: 0, b: 0 })))
      for (let e = 0; e < edges.length / 2; e++) wireframeEdgeQ8(frame, verts[edges[e * 2]], verts[edges[e * 2 + 1]], color, depthShade, W, H)
      const list = (k: 'x' | 'y' | 'depth') => verts.map((v) => v[k]).join(',')
      const native = runNative(W, H, [
        `static CRGB _out[WIDTH*HEIGHT]; static const uint8_t _edg[]={${edges.join(',')}}; CRGB _wfColor(0,200,255);`,
        `int32_t _sxq[]={${list('x')}},_syq[]={${list('y')}},_sdq[]={${list('depth')}};`,
        ...wireframeEdgeCpp('_out', '_edg', edges.length / 2, depthShade),
      ], [], '"%u %u %u ",_out[_i].r,_out[_i].g,_out[_i].b')
      expect(frame.flat().flatMap((c) => [c.r, c.g, c.b])).toEqual(native)
    }
  }, 60_000)

  it.each(SIZES)('the soft-disc splat matches on %ix%i', (W, H) => {
    const discs = [[-300, 200, 128], [W * 120, H * 90, 700], [W * 256 + 100, -50, 2000], [1000, 1000, 0]]
    const frame = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 0, g: 0, b: 0 })))
    discs.forEach(([x, y, r], k) => splatDiscQ8(frame, x, y, r, { r: 250 - k * 40, g: 90, b: k * 60 }, W, H))
    const native = runNative(W, H, [
      'static CRGB _out[WIDTH*HEIGHT];',
      ...discs.flatMap(([x, y, r], k) => splatDiscQ8Cpp(String(x), String(y), String(r), `CRGB(${250 - k * 40},90,${k * 60})`, '_out')),
    ], [], '"%u %u %u ",_out[_i].r,_out[_i].g,_out[_i].b')
    expect(frame.flat().flatMap((c) => [c.r, c.g, c.b])).toEqual(native)
  }, 60_000)

  it.each(SIZES)('phyllotaxis points match on %ix%i', (W, H) => {
    for (const [n, spin] of [[60, 0], [300, -20000], [1, 31337]]) {
      const native = runNative(W, H, [`int32_t _ps16=${spin};`], phyllotaxisPointCpp(String(n)), '"%d %d %u ",_phx,_phy,_phi')
      const expected: number[] = []
      for (let i = 0; i < Math.min(n, W * H); i++) { const p = phyllotaxisPoint(i, n, spin, W, H); expected.push(p.x, p.y, p.index) }
      expect(native.slice(0, expected.length)).toEqual(expected)
    }
  }, 60_000)
})
