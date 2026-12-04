import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderScaleUpscaleCpp } from '../renderScaleCpp'

/*
 * Is the half-resolution upscale's float maths the same as an integer form?
 *
 * The emitted loop is compiled on the PC and run for every panel width from 1
 * to 64, every LED and every pair of neighbouring channel values (0..255 each),
 * against the exact integer form: weights over 2 x the panel side, rounded half
 * up. The answer is no. On an even side the weights are 0, 1/4 and 3/4, which a
 * float holds exactly, so every result matches; a one-off scan of every
 * colour quad at every even-side weight pair (38.6 billion cases, both axes)
 * found no difference either. On an odd side the weights are fifths,
 * sevenths and so on, and where the exact value is a whole level and a half
 * the float lands just under it and rounds down. So the float form stays
 * (see renderScaleCpp.ts). Needs a host g++ (WSL's on Windows) and skips
 * without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const MAX_SIDE = 64

describe.skipIf(!nativeGpp && !wslGpp)('half-resolution upscale on the host', () => {
  it('matches the integer form on every even side and differs only at exact ties on odd ones', () => {
    const loop = renderScaleUpscaleCpp({
      src: 'src', srcW: 'srcW', srcH: '1', dstW: 'dstW', dstH: '1', leds: 'leds', dstIndex: '_x',
    })
    const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'upscale-')))
    try {
      const source = path.join(dir, 'upscale.cpp')
      const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'upscale.exe' : 'upscale')
      writeFileSync(source, `#include <cstdint>
#include <cstdio>
#include <cmath>
#include <algorithm>
using std::min;
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
struct CRGB {
  uint8_t r, g, b;
  CRGB() : r(0), g(0), b(0) {}
  CRGB(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}
};
static CRGB src[${MAX_SIDE}], leds[${MAX_SIDE}];
static void upscale(int srcW, int dstW) {
${loop.join('\n')}
}
int main() {
  // Per side: cases, differences, and differences whose exact value is not a tie.
  for (int dstW = 1; dstW <= ${MAX_SIDE}; dstW++) {
    int srcW = (dstW + 1) / 2;
    long cases = 0, diffs = 0, offTie = 0;
    for (int a = 0; a < 256; a++) for (int b = 0; b < 256; b++) {
      for (int i = 0; i < srcW; i++) src[i] = CRGB(i % 2 ? b : a, 0, 0);
      upscale(srcW, dstW);
      for (int x = 0; x < dstW; x++) {
        int d = 2 * dstW;
        int n = constrain((2 * x + 1) * srcW - dstW, 0, (srcW - 1) * d);
        int x0 = n / d, x1 = min(x0 + 1, srcW - 1), f = n % d;
        uint32_t num = src[x0].r * (uint32_t)(d - f) + src[x1].r * (uint32_t)f;
        uint32_t exact = (num * 2 + d) / (2 * d);
        cases++;
        if (leds[x].r != exact) { diffs++; if ((num * 2) % (2 * d) != (uint32_t)d) offTie++; }
      }
    }
    printf("%d %ld %ld %ld\\n", dstW, cases, diffs, offTie);
  }
  return 0;
}
`)
      const args = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', source, '-o', exe]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : []).toString().trim()
      const rows = out.split('\n').map((line) => line.trim().split(' ').map(Number))
      expect(rows).toHaveLength(MAX_SIDE)
      const even = rows.filter(([side]) => side % 2 === 0)
      const odd = rows.filter(([side]) => side % 2 === 1)
      // Every case was run: 65,536 value pairs at every LED of every side.
      expect(rows.every(([side, cases]) => cases === side * 65536)).toBe(true)
      expect(even.every(([, , diffs]) => diffs === 0)).toBe(true)
      // Odd sides differ, and only where the exact value is a tie.
      expect(odd.reduce((sum, [, , diffs]) => sum + diffs, 0)).toBeGreaterThan(0)
      expect(rows.every(([, , , offTie]) => offTie === 0)).toBe(true)
      // The first counterexample: 7 LEDs from 4, the second LED reads 22 and 1
      // with weights 9/14 and 5/14, exactly 14.5; the float gives 14.4999990.
      expect(rows[6][2]).toBeGreaterThan(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)
})
