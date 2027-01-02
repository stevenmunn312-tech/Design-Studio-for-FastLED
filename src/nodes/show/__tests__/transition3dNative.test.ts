import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { compositeTransition } from '../evaluate'
import { SHOW_EMITTERS } from '../codegen'
import { SHOW_TRANSITIONS } from '../../../codegen/performanceGenerator'
import { transitionHelperCpp, transitionSupportCpp } from '../../../codegen/helpers/transitionHelperCpp'
import type { Frame } from '../../../state/palettes/ledColor'
import type { EmitContext } from '../../../codegen/emitContext'

/*
 * Every 3D transition as the firmware computes it, run on the PC against the
 * preview: the show dispatcher's arm and the Transition node's own code. Needs
 * a host g++ (WSL's on Windows) and skips without one.
 */

const nativeGpp = spawnSync('g++', ['--version']).status === 0
const wslGpp = !nativeGpp && process.platform === 'win32'
  && spawnSync('wsl', ['--exec', 'g++', '--version']).status === 0
const compilerPath = (value: string) => wslGpp
  ? value.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive: string) => `/mnt/${drive.toLowerCase()}`)
  : value

const STYLES = SHOW_TRANSITIONS.slice(SHOW_TRANSITIONS.indexOf('dolly'))
const IDS = STYLES.map((style) => SHOW_TRANSITIONS.indexOf(style))
const SIZES = [[16, 16], [26, 17], [15, 15], [64, 1]]
const TIMES = [0, 0.13, 0.37, 0.61, 0.88, 1]

// Smooth ramps, so float and double landing either side of a pixel centre
// differ by a rounding step and not by a whole neighbour.
const ramp = (W: number, H: number, side: 0 | 1): Frame =>
  Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => side
    ? { r: 20, g: 120 + 2 * x, b: 60 + 3 * y }
    : { r: 120 + 2 * x, g: 20, b: 60 + 3 * y }))

function nodeBody(transitionType: string): string {
  const lines: string[] = []
  const flag = { v: false }
  SHOW_EMITTERS.Transition!({
    p: { transitionType }, ln: (line: string) => lines.push(line), f: () => 't',
    ownBuf: () => 'buf_tr', srcBuf: (port: string) => `buf_${port}`,
    need3d: flag, needsFrameSample: flag,
  } as unknown as EmitContext)
  return lines.join('\n')
}

const sizeCpp = ([W, H]: number[]) => `
#undef WIDTH
#undef HEIGHT
#define WIDTH ${W}
#define HEIGHT ${H}
namespace s${W}x${H} {
${transitionSupportCpp(IDS).join('\n')}
${transitionHelperCpp(IDS)}
CRGB buf_a[NUM_LEDS], buf_b[NUM_LEDS], buf_tr[NUM_LEDS];
void nodeTransition(int id, float t) {
  switch (id) {
${STYLES.map((style, i) => `  case ${IDS[i]}: {\n${nodeBody(style)}\n  break; }`).join('\n')}
  }
}
void dump() {
  for (int i = 0; i < NUM_LEDS; i++) printf("%d %d %d ", buf_tr[i].r, buf_tr[i].g, buf_tr[i].b);
  printf("\\n");
}
// A pixel the arm skips keeps this, which no frame here contains.
void poison() { for (int i = 0; i < NUM_LEDS; i++) buf_tr[i] = CRGB(255, 255, 255); }
void run() {
  for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < WIDTH; x++) {
    buf_a[y*WIDTH+x] = CRGB(120 + 2*x, 20, 60 + 3*y);
    buf_b[y*WIDTH+x] = CRGB(20, 120 + 2*x, 60 + 3*y);
  }
  for (int id = ${IDS[0]}; id <= ${IDS[IDS.length - 1]}; id++) for (float t : { ${TIMES.map((t) => `${t.toFixed(2)}f`).join(', ')} }) {
    poison(); compositeTransition(id, buf_tr, buf_a, buf_b, t); dump();
    poison(); nodeTransition(id, t); dump();
  }
}
}
`

describe.skipIf(!nativeGpp && !wslGpp)('3D transitions on the host', () => {
  it('draw the preview frame from the show dispatcher and from a Transition node', { timeout: 60_000 }, () => {
    const dir = path.resolve(mkdtempSync(path.join(tmpdir(), 'transition-3d-')))
    try {
      const source = path.join(dir, 'transition.cpp')
      const exe = path.join(dir, nativeGpp && process.platform === 'win32' ? 'transition.exe' : 'transition')
      writeFileSync(source, `#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
using std::max; using std::min; using std::isfinite;
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
#define NUM_LEDS (WIDTH * HEIGHT)
struct CRGB {
  uint8_t r, g, b;
  enum Code { Black = 0 };
  CRGB() : r(0), g(0), b(0) {}
  CRGB(Code) : r(0), g(0), b(0) {}
  CRGB(uint8_t r_, uint8_t g_, uint8_t b_) : r(r_), g(g_), b(b_) {}
};
${SIZES.map(sizeCpp).join('\n')}
int main() { ${SIZES.map(([W, H]) => `s${W}x${H}::run();`).join(' ')} return 0; }
`)
      const args = ['-std=c++17', source, '-o', exe]
      execFileSync(wslGpp ? 'wsl' : 'g++', wslGpp ? ['--exec', 'g++', ...args.map(compilerPath)] : args)
      const out = execFileSync(wslGpp ? 'wsl' : exe, wslGpp ? ['--exec', compilerPath(exe)] : [], { maxBuffer: 64 << 20 })
        .toString().trim().split('\n').map((line) => line.trim().split(' ').map(Number))

      let line = 0
      for (const [W, H] of SIZES) {
        const a = ramp(W, H, 0), b = ramp(W, H, 1)
        for (const style of STYLES) for (const t of TIMES) {
          const preview = compositeTransition(style, a, b, t, W, H).flat().flatMap((p) => [p.r, p.g, p.b])
          for (const from of ['dispatcher', 'node']) {
            const board = out[line++]
            const where = `${style} ${W}x${H} t=${t} ${from}`
            expect(board.length, where).toBe(preview.length)
            // A silhouette edge through a pixel centre may fall either side of it.
            const off = new Set(board.flatMap((v, i) => Math.abs(v - preview[i]) > 1 ? [Math.floor(i / 3)] : []))
            expect(off.size, where).toBeLessThanOrEqual(t === 0 || t === 1 ? 0 : 2)
          }
        }
      }
      expect(line).toBe(out.length)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
