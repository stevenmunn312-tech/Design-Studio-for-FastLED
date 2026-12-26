import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CPP_SHIM_HELPERS, makeShims } from '../fastledShims'

/*
 * The sketch's trig and beat shims, run on the PC against the preview's. The
 * FastLED functions they call are copied here from FastLED 3.10.10
 * (platforms/shared/trig8.h, platforms/shared/scale8.h with
 * FASTLED_SCALE8_FIXED), so the preview's ports are held to the C integer
 * types as well as to the shim lines. Needs a host g++ (WSL's on Windows) and
 * skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const FASTLED_CPP = `
static int16_t sin16(uint16_t theta) {
  static const uint16_t base[] = {0, 6393, 12539, 18204, 23170, 27245, 30273, 32137};
  static const uint8_t slope[] = {49, 48, 44, 38, 31, 23, 14, 4};
  uint16_t offset = (theta & 0x3FFF) >> 3;
  if (theta & 0x4000) offset = 2047 - offset;
  uint8_t section = offset / 256;
  uint16_t b = base[section];
  uint8_t m = slope[section];
  uint8_t secoffset8 = (uint8_t)(offset) / 2;
  uint16_t mx = m * secoffset8;
  int16_t y = mx + b;
  if (theta & 0x8000) y = -y;
  return y;
}
static const uint8_t b_m16_interleave[] = {0, 49, 49, 41, 90, 27, 117, 10};
static uint8_t sin8(uint8_t theta) {
  uint8_t offset = theta;
  if (theta & 0x40) offset = (uint8_t)255 - offset;
  offset &= 0x3F;
  uint8_t secoffset = offset & 0x0F;
  if (theta & 0x40) ++secoffset;
  uint8_t section = offset >> 4;
  uint8_t s2 = section * 2;
  const uint8_t *p = b_m16_interleave;
  p += s2;
  uint8_t b = *p;
  ++p;
  uint8_t m16 = *p;
  uint8_t mx = (m16 * secoffset) >> 4;
  int8_t y = mx + b;
  if (theta & 0x80) y = -y;
  y += 128;
  return y;
}
static uint8_t cos8(uint8_t theta) { return sin8(theta + 64); }
static uint8_t scale8(uint8_t i, uint8_t scale) { return (((uint16_t)i) * (1 + (uint16_t)(scale))) >> 8; }
static uint16_t scale16(uint16_t i, uint16_t scale) { return ((uint32_t)(i) * (1 + (uint32_t)(scale))) / 65536; }
`

const TESTED = ['_fsin8', '_fcos8', '_fsin16', '_fbeatsin8', '_fbeatsin16']
const SIN16_ANGLES = [0, 1, 7, 8, 2047, 2048, 4096, 16383, 16384, 16406, 20000, 32767, 32768, 40000, 49152, 65535]
const TIMES = [0, 0.001, 0.25, 0.4999, 1, 2.75, 59.999, 61.3, 3600.5, 20000.125]
// BPM, low, high: FastLED's defaults, a narrow range, a range that wraps, and
// a BPM past a byte (beatsin16 reads it as Q8.8).
const BEATS8 = [[60, 0, 255], [13, 20, 200], [240, 200, 100], [300, 0, 255]]
const BEATS16 = [[60, 0, 65535], [13, 1000, 40000], [120, 50000, 100], [300, 0, 1000], [30720, 0, 65535]]
const f = (value: number) => `${Number.isInteger(value) ? value.toFixed(1) : value}f`

describe.skipIf(!nativeGpp && !wslGpp)('formula trig and beat shims on the host', () => {
  it('gives the bytes the preview gives', () => {
    const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'fastled-shims-')))
    try {
      const source = path.join(dir, 'shims.cpp')
      const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'shims.exe' : 'shims')
      const helpers = CPP_SHIM_HELPERS.split('\n').filter((line) => TESTED.some((name) => line.startsWith(`float ${name}(`)))
      expect(helpers).toHaveLength(TESTED.length)
      writeFileSync(source, `#include <cstdint>
#include <cstdio>
${FASTLED_CPP}
${helpers.join('\n')}
int main() {
  for (int x = 0; x < 256; x++) printf("%d %d\\n", (int)_fsin8((float)x), (int)_fcos8((float)x));
  const float angles[] = { ${SIN16_ANGLES.map(f).join(', ')} };
  for (float a : angles) printf("%d\\n", (int)_fsin16(a));
  const float times[] = { ${TIMES.map(f).join(', ')} };
  const float beats8[][3] = { ${BEATS8.map((b) => `{ ${b.map(f).join(', ')} }`).join(', ')} };
  const float beats16[][3] = { ${BEATS16.map((b) => `{ ${b.map(f).join(', ')} }`).join(', ')} };
  for (float t : times) {
    for (const auto &b : beats8) printf("%d\\n", (int)_fbeatsin8(t, b[0], b[1], b[2]));
    for (const auto &b : beats16) printf("%d\\n", (int)_fbeatsin16(t, b[0], b[1], b[2]));
  }
  return 0;
}
`)
      const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', source, '-o', exe]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : []).toString().trim().split('\n')

      let line = 0
      const still = makeShims(0)
      for (let x = 0; x < 256; x++) {
        expect(out[line++].trim(), `sin8 and cos8 of ${x}`).toBe(`${still.sin8(x)} ${still.cos8(x)}`)
      }
      for (const angle of SIN16_ANGLES) expect(Number(out[line++]), `sin16 of ${angle}`).toBe(still.sin16(angle))
      for (const t of TIMES) {
        const shims = makeShims(t)
        for (const [bpm, lo, hi] of BEATS8) {
          expect(Number(out[line++]), `beatsin8(${bpm}, ${lo}, ${hi}) at ${t}`).toBe(shims.beatsin8(bpm, lo, hi))
        }
        for (const [bpm, lo, hi] of BEATS16) {
          expect(Number(out[line++]), `beatsin16(${bpm}, ${lo}, ${hi}) at ${t}`).toBe(shims.beatsin16(bpm, lo, hi))
        }
      }
      expect(line).toBe(out.length)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
