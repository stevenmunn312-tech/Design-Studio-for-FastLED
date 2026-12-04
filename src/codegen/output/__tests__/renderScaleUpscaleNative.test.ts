import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderScaleUpscaleCpp } from '../renderScaleCpp'

/*
 * The half-resolution upscale runs in integers on an even panel side and in
 * float on an odd one. Both emitted loops are compiled on the PC and run.
 *
 * Odd sides, one row of every width from 1 to 64, every LED and every pair of
 * neighbouring channel values (0..255 each), against the exact integer form
 * (weights over 2 x the panel side, rounded half up): the float form differs,
 * and only where the exact value is a whole level and a half, which the float
 * lands just under and rounds down. So an odd side keeps the float form.
 *
 * Even sides, the same scan along each axis, plus random frames on every even
 * panel up to 16 x 16: the integer quarter form gives the same bytes as the
 * float form. The weights there are 0, 1/4 and 3/4, which a float holds
 * exactly; a one-off scan of every colour quad at every even-side weight pair
 * (38.6 billion cases) found no difference either.
 *
 * Needs a host g++ (WSL's on Windows) and skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const MAX_SIDE = 64
const MAX_PANEL = 16

function loop(quarter: boolean): string {
  return renderScaleUpscaleCpp({
    src: 'src', srcW: 'srcW', srcH: 'srcH', dstW: 'dstW', dstH: 'dstH', leds: 'leds', dstIndex: '_y * dstW + _x', quarter,
  }).join('\n')
}

describe.skipIf(!nativeGpp && !wslGpp)('half-resolution upscale on the host', () => {
  it('uses integers on even sides with the float bytes, and float on odd sides for their ties', () => {
    const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'upscale-')))
    try {
      const source = path.join(dir, 'upscale.cpp')
      const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'upscale.exe' : 'upscale')
      writeFileSync(source, `#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <algorithm>
using std::min;
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
struct CRGB {
  uint8_t r, g, b;
  CRGB() : r(0), g(0), b(0) {}
  CRGB(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}
  bool operator!=(const CRGB& o) const { return r != o.r || g != o.g || b != o.b; }
};
static CRGB src[${MAX_SIDE * MAX_SIDE}], leds[${MAX_SIDE * MAX_SIDE}], floatOut[${MAX_SIDE * MAX_SIDE}];
static void upscaleFloat(int srcW, int srcH, int dstW, int dstH) {
${loop(false)}
}
static void upscaleQuarter(int srcW, int srcH, int dstW, int dstH) {
${loop(true)}
}
// Float and quarter outputs on the current src; returns LEDs that differ.
static long compare(int srcW, int srcH, int dstW, int dstH) {
  upscaleFloat(srcW, srcH, dstW, dstH);
  for (int i = 0; i < dstW * dstH; i++) floatOut[i] = leds[i];
  upscaleQuarter(srcW, srcH, dstW, dstH);
  long diffs = 0;
  for (int i = 0; i < dstW * dstH; i++) if (leds[i] != floatOut[i]) diffs++;
  return diffs;
}
int main() {
  // Odd sides: "odd side cases diffs offTie", float against the exact form.
  for (int dstW = 1; dstW <= ${MAX_SIDE}; dstW += 2) {
    int srcW = (dstW + 1) / 2;
    long cases = 0, diffs = 0, offTie = 0;
    for (int a = 0; a < 256; a++) for (int b = 0; b < 256; b++) {
      for (int i = 0; i < srcW; i++) src[i] = CRGB(i % 2 ? b : a, 0, 0);
      upscaleFloat(srcW, 1, dstW, 1);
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
    printf("odd %d %ld %ld %ld\\n", dstW, cases, diffs, offTie);
  }
  // Even sides along each axis: "even side cases diffs", quarter against float.
  for (int dst = 2; dst <= ${MAX_SIDE}; dst += 2) {
    int s = dst / 2;
    long cases = 0, diffs = 0;
    for (int a = 0; a < 256; a++) for (int b = 0; b < 256; b++) {
      for (int i = 0; i < s; i++) src[i] = CRGB(i % 2 ? b : a, i % 2 ? a : b, (a + b) & 255);
      diffs += compare(s, 1, dst, 1) + compare(1, s, 1, dst);
      cases += 2 * dst;
    }
    printf("even %d %ld %ld\\n", dst, cases, diffs);
  }
  // Every even panel up to ${MAX_PANEL} x ${MAX_PANEL}, random frames: "panel cases diffs".
  srand(1);
  long cases = 0, diffs = 0;
  for (int dstW = 2; dstW <= ${MAX_PANEL}; dstW += 2) for (int dstH = 2; dstH <= ${MAX_PANEL}; dstH += 2) {
    for (int frame = 0; frame < 2000; frame++) {
      for (int i = 0; i < (dstW / 2) * (dstH / 2); i++) src[i] = CRGB(rand() & 255, rand() & 255, rand() & 255);
      diffs += compare(dstW / 2, dstH / 2, dstW, dstH);
      cases += dstW * dstH;
    }
  }
  printf("panel %ld %ld\\n", cases, diffs);
  return 0;
}
`)
      const args = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror', source, '-o', exe]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : []).toString().trim()
      const rows = out.split('\n').map((line) => line.trim().split(' '))
      const numbers = (kind: string) => rows.filter(([k]) => k === kind).map((row) => row.slice(1).map(Number))
      const odd = numbers('odd')
      const even = numbers('even')
      const [[panelCases, panelDiffs]] = numbers('panel')
      expect(odd).toHaveLength(MAX_SIDE / 2)
      expect(even).toHaveLength(MAX_SIDE / 2)
      // Every case was run: 65,536 value pairs at every LED of every side.
      expect(odd.every(([side, cases]) => cases === side * 65536)).toBe(true)
      expect(even.every(([side, cases]) => cases === 2 * side * 65536)).toBe(true)
      // Odd sides: the float form differs from the exact one, only at ties.
      // The first counterexample: 7 LEDs from 4, the second LED reads 22 and 1
      // with weights 9/14 and 5/14, exactly 14.5; the float gives 14.4999990.
      expect(odd.reduce((sum, [, , diffs]) => sum + diffs, 0)).toBeGreaterThan(0)
      expect(odd.every(([, , , offTie]) => offTie === 0)).toBe(true)
      expect(odd[3][2]).toBeGreaterThan(0)
      // Even sides: the integer form gives the float form's bytes.
      expect(even.every(([, , diffs]) => diffs === 0)).toBe(true)
      expect(panelCases).toBeGreaterThan(0)
      expect(panelDiffs).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)
})
