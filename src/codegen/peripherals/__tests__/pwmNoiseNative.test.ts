import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PWM_DRIVER_HELPER_CPP, PWM_NOISE_BAND_COUNTS, PWM_SETTLE_MS } from '../pwmDriverCpp'

/*
 * The PCA9685 channel's write rule (`_pcaChanged`) run on the PC. Each case is
 * a list of counts, one a frame at 16 ms, and the test reads back which frames
 * the sketch would have written to the chip. Needs a host g++ (WSL's on
 * Windows) and skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const FRAME_MS = 16
const helper = PWM_DRIVER_HELPER_CPP.slice(PWM_DRIVER_HELPER_CPP.findIndex((line) => line.includes('_pcaChanged(')) - 1)

/** Runs every case through one compiled program; returns the written counts per case, `frame:count`. */
function writesFor(cases: readonly (readonly number[])[]): string[][] {
  const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'pwm-noise-')))
  try {
    const source = path.join(dir, 'noise.cpp')
    const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'noise.exe' : 'noise')
    const arrays = cases.map((counts, i) => `static const uint16_t case${i}[] = { ${counts.join(', ')} };`)
    const runs = cases.map((counts, i) => `  run(case${i}, ${counts.length});`)
    writeFileSync(source, `#include <cstdint>
#include <cstdio>
static uint32_t _ms = 0;
static uint32_t millis() { return _ms; }
${helper.join('\n')}
static void run(const uint16_t *counts, int n) {
  uint16_t last = 0xFFFF, held = 0xFFFF, since = 0; int8_t dir = 0;
  for (int i = 0; i < n; i++) {
    _ms += ${FRAME_MS};
    if (_pcaChanged(counts[i], last, held, since, dir)) { last = counts[i]; printf(" %d:%d", i, counts[i]); }
  }
  printf("\\n");
}
${arrays.join('\n')}
int main() {
  _ms = 65000;  // Start near the 16-bit wrap so the settle timer crosses it.
${runs.join('\n')}
  return 0;
}
`)
    const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', source, '-o', exe]
    execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
    const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : []).toString()
    return out.split('\n').slice(0, cases.length).map((line) => line.trim().split(' ').filter(Boolean))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const range = (from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + Math.sign(to - from) * i)
const repeat = (value: number, frames: number) => Array.from({ length: frames }, () => value)

describe.skipIf(!nativeGpp && !wslGpp)('PCA9685 writes on the host', () => {
  it('writes a fade every step, drops flicker and still lands a small real change', () => {
    const settleFrames = Math.ceil(PWM_SETTLE_MS / FRAME_MS)
    const flicker = Array.from({ length: 300 }, (_, i) => 2000 + (i % 2) * 4)
    const triangle = [...range(1990, 2000), ...range(1999, 1960)]
    const [fade, noise, oneCount, dropAway, peak, crawl] = writesFor([
      range(0, 100),
      flicker,
      [...range(1995, 2000), ...repeat(1999, 20)],
      [...range(1995, 2000), 1900],
      triangle,
      [...range(1990, 2000), ...flicker.map((value) => value - 1996)],
    ])
    // A fade up is written on every frame, one count at a time.
    expect(fade).toEqual(range(0, 100).map((count, i) => `${i}:${count}`))
    // A 10-bit knob flickering one ADC step (4 counts): the first move sets the
    // direction, then 300 frames of flicker write nothing.
    expect(noise).toEqual(['0:2000', '1:2004'])
    // A one-count step back that stays is written once it has held.
    expect(oneCount.at(-1)).toBe(`${6 + settleFrames}:1999`)
    expect(oneCount).toHaveLength(7)
    // A step back past the band is written at once.
    expect(dropAway.at(-1)).toBe('6:1900')
    // A triangle's fall waits out the band, then is written every frame.
    const firstFall = 2000 - PWM_NOISE_BAND_COUNTS - 1
    const fallFrame = 11 + (2000 - 1 - firstFall)
    expect(peak.slice(0, 11)).toEqual(range(1990, 2000).map((count, i) => `${i}:${count}`))
    expect(peak[11]).toBe(`${fallFrame}:${firstFall}`)
    expect(peak.slice(11)).toEqual(range(firstFall, 1960).map((count, i) => `${fallFrame + i}:${count}`))
    // Small counts at the bottom of a fade: flicker between 4 and 8 is not rewritten.
    expect(crawl.filter((write) => Number(write.split(':')[0]) > 11)).toEqual([])
  }, 120_000)
})
