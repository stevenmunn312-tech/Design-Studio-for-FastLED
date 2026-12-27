import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { displayTextCppHelpers } from '../displayTextCpp'
import { DEFAULT_NUMBER_FORMAT, formatNumberText, type NumberTextFormat } from '../../../state/displays/displayText'

/*
 * Format Number's digits on the PC against the preview's formatNumberText.
 * avr-libc and newlib-nano printf have no `%llu`, so the helper writes its
 * digits by hand; this holds the hand-written digits to the browser's. Needs a
 * host g++ (WSL's on Windows) and skips without one; the first test runs
 * everywhere.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const NUMBER_HELPERS = displayTextCppHelpers({ number: true, dateTime: false, copy: false })

const FORMATS: NumberTextFormat[] = [
  DEFAULT_NUMBER_FORMAT,
  { ...DEFAULT_NUMBER_FORMAT, decimals: 2, padWidth: 3, showSign: true, prefix: 'T', suffix: 'C' },
  { ...DEFAULT_NUMBER_FORMAT, decimals: 4, padWidth: 8, maxIntegerDigits: 9 },
  { ...DEFAULT_NUMBER_FORMAT, decimals: 1, padWidth: 1, maxIntegerDigits: 2 },
]
const VALUES = [0, 1, -1, 7.5, -7.5, 0.005, 119.5, 120, 99.95, -0.04, 123456.789, 999999, 1e7, -3.14159, 1e30]

describe('Format Number digits', () => {
  it('prints no 64-bit conversion the small printf libraries lack', () => {
    expect(NUMBER_HELPERS).not.toMatch(/%[0-9*.]*ll[udi]/)
  })

  it.skipIf(!nativeGpp && !wslGpp)('prints what the preview prints, on the host', () => {
    const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'format-number-')))
    try {
      const source = path.join(dir, 'format.cpp')
      const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'format.exe' : 'format')
      const str = (text: string) => JSON.stringify(text)
      writeFileSync(source, `#include <cmath>
#include <cstdio>
#include <cstring>
using std::isfinite;
${NUMBER_HELPERS}
int main() {
  const double values[] = { ${VALUES.map((v) => String(v)).join(', ')} };
  char out[DS_TEXT_BYTES];
${FORMATS.map((f) => `  for (double v : values) { _dsFormatNumber(out, v, ${f.decimals}, ${f.padWidth}, ${f.showSign}, ${f.maxIntegerDigits}, ${str(f.prefix)}, ${str(f.suffix)}); printf("%s\\n", out); }`).join('\n')}
  return 0;
}
`)
      const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', source, '-o', exe]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : []).toString().split('\n')
      let line = 0
      for (const format of FORMATS) {
        for (const value of VALUES) expect(out[line++].trimEnd(), `${value}`).toBe(formatNumberText(value, format))
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
