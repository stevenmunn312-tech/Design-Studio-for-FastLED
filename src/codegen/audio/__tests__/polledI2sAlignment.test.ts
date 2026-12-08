import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { audioCaptureAdapterCpp } from '../audioEngineCpp'

/*
 * The polled I2S microphones (STM32 SPI2, SAMD51 ZeroI2S) against a fake
 * receiver on the host. Between two reads the receiver overruns by however
 * many words the frame took, so a read can start partway through a frame.
 * Each read must still hand back the microphone's own slot, never the empty
 * one beside it, and must find its place again after a word lost mid-block.
 *
 * The fake models what the cores' headers and the ZeroI2S source show:
 * STM32's SR carries RXNE, CHSIDE and OVR for the half in DR; the SAMD51
 * restarts reception at a frame start when RXEN is set again (the datasheet's
 * account, not benched). Needs a host g++ (WSL's on Windows) and skips without.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const FAKE_FASTLED = `
namespace fl {
using i16 = int16_t;
struct string { string& operator=(const char *) { return *this; } };
template <class T> struct span { span(T *p, size_t n) : p(p), n(n) {} T *p; size_t n; };
namespace audio {
struct Sample {
  Sample() {}
  Sample(span<const i16> s, uint32_t) : data(s.p), n(s.n) {}
  const i16 *data = nullptr;
  size_t n = 0;
};
struct IInput {
  virtual ~IInput() {}
  virtual void start() noexcept = 0;
  virtual void stop() noexcept = 0;
  virtual bool error(string *msg = nullptr) noexcept = 0;
  virtual Sample read() noexcept = 0;
};
}
}
static uint32_t fakeClock = 0;
static uint32_t micros() { return fakeClock += 1; }
static uint32_t millis() { return fakeClock / 1000; }
// One frame: the left slot holds the microphone (0x1111), the right is silent.
static const uint32_t LEFT = 0x11110000u, RIGHT = 0x00000000u;
`

const FAKE_STM32 = `
#define SPI_SR_RXNE 0x1u
#define SPI_SR_CHSIDE 0x4u
#define SPI_SR_OVR 0x40u
#define SPI_I2SCFGR_I2SMOD 1u
#define SPI_I2SCFGR_I2SCFG_0 2u
#define SPI_I2SCFGR_I2SCFG_1 4u
#define SPI_I2SCFGR_CHLEN 8u
#define SPI_I2SCFGR_DATLEN_1 16u
#define SPI_I2SCFGR_I2SE 32u
// Halves in arrival order: left high, left low, right high, right low.
static size_t at = 0;
static size_t lostAt = (size_t)-1;  // the half whose arrival overran the one before
static uint16_t halfAt(size_t n) { uint32_t word = (n / 2) % 2 ? RIGHT : LEFT; return n % 2 ? (uint16_t)word : (uint16_t)(word >> 16); }
struct Sr { operator uint32_t() const {
  if (at == lostAt) { at++; lostAt = (size_t)-1; return SPI_SR_RXNE | SPI_SR_OVR | (((at / 2) % 2) ? SPI_SR_CHSIDE : 0u); }
  return SPI_SR_RXNE | (((at / 2) % 2) ? SPI_SR_CHSIDE : 0u);
} };
struct Dr { operator uint32_t() const { return halfAt(at++); } };
struct FakeSpi { Sr SR; Dr DR; uint32_t I2SCFGR = 0; uint32_t I2SPR = 0; };
static FakeSpi spi2;
#define SPI2 (&spi2)
`

const FAKE_SAMD51 = `
#define MIC_WS 1
#define MIC_SCK 2
#define MIC_SD 3
#define I2S_32_BIT 32
#define I2S_INTFLAG_RXRDY0 1u
#define I2S_INTFLAG_RXOR0 16u
// Words in arrival order: left, right, left...
static size_t at = 0;
static size_t lostAt = (size_t)-1;
static bool overrun = false;
struct Rxor { operator bool() const { return overrun; } };
struct IntflagReg { IntflagReg &operator=(uint32_t v) { if (v & I2S_INTFLAG_RXOR0) overrun = false; return *this; } };
struct Intflag { struct { Rxor RXOR0; } bit; IntflagReg reg; };
struct RxReg { operator uint32_t() const {
  if (at == lostAt) { at++; overrun = true; lostAt = (size_t)-1; }
  return at++ % 2 ? RIGHT : LEFT;
} };
struct Rxdata { RxReg reg; };
struct FakeI2s { Intflag INTFLAG; Rxdata RXDATA; };
static FakeI2s i2s;
#define I2S (&i2s)
struct Adafruit_ZeroI2S {
  Adafruit_ZeroI2S(int, int, int, int) {}
  bool begin(int, int) { return true; }
  // Reception set going again starts at the next frame.
  void enableRx() { at = (at + 1) & ~(size_t)1; }
  void disableRx() {}
  bool rxReady() { return true; }
};
`

function program(fake: string, adapter: string[]): string {
  return `#include <cstdint>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
${FAKE_FASTLED}
${fake}
${adapter.join('\n')}
int main(int argc, char **argv) {
  // argv: halves or words already gone before the read, then the one lost mid-block.
  at = (size_t)atoi(argv[1]);
  if (argc > 2) lostAt = at + (size_t)atoi(argv[2]);
  StudioI2sMicInput mic;
  fl::audio::Sample s = mic.read();
  size_t wrong = 0;
  for (size_t i = 0; i < s.n; i++) if (s.data[i] != 0x1111) wrong++;
  printf("%zu %zu\\n", s.n, wrong);
  return 0;
}
`
}

let directory = ''
const binaries: Record<string, string> = {}
const run = (name: string, ...args: string[]) => execFileSync(wslGpp ? 'wsl' : binaries[name], wslGpp ? ['--exec', compilerPath(binaries[name]), ...args] : args)
  .toString().trim()

describe.skipIf(!nativeGpp && !wslGpp)('polled I2S microphones keep to their own slot', () => {
  beforeAll(() => {
    directory = path.resolve(mkdtempSync(path.join(tmpdir(), 'polled-i2s-')))
    if (!directory.startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error('Unexpected native-test directory')
    for (const [name, fake, backend] of [['stm32', FAKE_STM32, 'stm32-i2s'], ['samd51', FAKE_SAMD51, 'samd51-zero-i2s']] as const) {
      const source = path.join(directory, `${name}.cpp`)
      binaries[name] = path.join(directory, nativeGpp && process.platform === 'win32' ? `${name}.exe` : name)
      writeFileSync(source, program(fake, audioCaptureAdapterCpp(backend, 'Left')))
      const args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-parameter', source, '-o', binaries[name]]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
    }
  }, 120_000)

  afterAll(() => {
    if (directory) rmSync(directory, { recursive: true, force: true })
  })

  it('STM32: starts on a left slot wherever the read begins', () => {
    for (const gone of ['0', '1', '2', '3', '5']) expect(run('stm32', gone), `${gone} halves gone`).toBe('512 0')
  })

  it('STM32: finds its place again after a half lost mid-block', () => {
    expect(run('stm32', '0', '301')).toBe('512 0')
    expect(run('stm32', '2', '1000')).toBe('512 0')
  })

  it('SAMD51: starts on a left slot wherever the read begins', () => {
    for (const gone of ['0', '1', '3']) expect(run('samd51', gone), `${gone} words gone`).toBe('512 0')
  })

  it('SAMD51: starts again after a word lost mid-block', () => {
    expect(run('samd51', '0', '101')).toBe('512 0')
  })
})
