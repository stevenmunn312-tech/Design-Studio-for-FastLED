import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOARD_PROFILES, type PhysicalBoardProfile } from '../boardProfiles'
import { GENERATED_BOARD_PROFILES } from '../../generated/boardCapabilityData'
import { BOARD_RENDER_HOLES } from '../../generated/boardRenderHoles'
import { controllerRender, renderTerminalPoint } from '../../../components/BuildDiagram/controllerGeometry'

/*
 * Gates between a board's render and its pin profile. A board's picture and
 * its pin map are made separately, so nothing else notices when they drift:
 * a missing Build Diagram entry falls back to the schematic, a painted hole
 * still looks like a hole at thumbnail size, and a render whose silkscreen
 * runs one pin off reads fine until a wire lands on the wrong pad.
 *
 * Each exception below names a board that fails a gate today and why. Fix the
 * board and delete its line; the tests fail if an exception is no longer
 * needed, so the lists only shrink.
 */

/** Boards with a render and pins but no measured Build Diagram entry yet. */
const UNMEASURED: Record<string, string> = {
}

/** Anchors that are not meant to land in a hole. */
const NOT_A_HOLE: Record<string, string> = {
  ...Object.fromEntries(['left-1', 'right-1', 'right-4', 'right-5', 'right-6', 'right-7', 'right-8', 'right-9']
    .map((anchor) => [`quinled-dig-quad:${anchor}`, 'screw terminal; the wire lands on its screw'])),
  ...Object.fromEntries(['left-1', 'left-2', 'right-3', 'right-4', 'right-5', 'right-6']
    .map((anchor) => [`quinled-dig-uno:${anchor}`, 'screw terminal; the wire lands on its screw'])),
  ...Object.fromEntries(['bottom-1', 'bottom-2', 'bottom-3', 'bottom-4']
    .map((anchor) => [`seeed-xiao-esp32s3:${anchor}`, 'surface pad on the back of the board, not a through-hole'])),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6]
    .map((pin) => [`adafruit-grand-central-m4:icsp-${pin}`, 'pin of the fitted ICSP header; the wire takes a jumper on the pin'])),
  ...Object.fromEntries([...Array.from({ length: 16 }, (_, index) => 24 + index)]
    .map((pin) => [`teensy-4-0:under-${pin}`, 'surface pad on the underside, drawn in the Underside view'])),
  ...Object.fromEntries([48, 49, 50, 51, 52, 53, 54]
    .map((pin) => [`teensy-4-1:under-${pin}`, 'surface pad on the underside, drawn in the Underside view'])),
  ...Object.fromEntries(['cn1', 'p3', 'p1'].flatMap((socket) => [1, 2, 3, 4].map((pin) => `${socket}-${pin}`))
    .map((anchor) => [`esp32-2432s028r:${anchor}`, 'contact inside a fitted JST socket; the wire plugs into the socket'])),
}

/** Boards whose render silkscreen does not yet match the authored pin labels. */
const LABELS_DISAGREE: Record<string, string> = {
}

/** Rails whose render runs the other way from the profile's own schematic anchors. */
const RAIL_ORDER_DIFFERS: Record<string, string> = {
  'quinled-dig-uno:left': 'screw terminals and headers scattered over the board, not one rail',
  'esp32-2432s028r:p1': 'the schematic and the render disagree on which end of P1 is pin 1; not yet checked against a board',
}

const RENDER_DIR = join(process.cwd(), 'public', 'boards')

function rendered(profile: PhysicalBoardProfile) {
  return Boolean(profile.render) && (profile.pins?.length ?? 0) > 0
}

/** An anchor's centre in the shipped webp's pixels. */
function anchorPixel(profile: PhysicalBoardProfile, anchorId: string) {
  const render = controllerRender(profile)!
  const point = renderTerminalPoint(render, anchorId)
  if (!point) return undefined
  const scale = profile.render!.widthPx / render.sourceWidth
  return {
    x: ((point.x - render.x) / render.width) * render.sourceWidth * scale,
    y: ((point.y - render.y) / render.height) * render.sourceHeight * scale,
  }
}

function tokens(label: string) {
  return label.toUpperCase().replace(/~/g, '').split(/[^A-Z0-9.]+/).filter(Boolean)
    .map((token) => token.replace(/^GPIO(\d+)$/, 'IO$1'))
}

const ALIASES: Record<string, string> = {
  RESET: 'RST', MO: 'MOSI', MI: 'MISO', '3.3V': '3V3', '3V': '3V3', VBUS: 'USB', VBAT: 'BAT', VB: 'BAT', ADC: 'A0', G: 'GND',
}

/** A silkscreen token's readings: RX0 is RX, VBUS is USB, a bare 4 or D4 is GPIO4, and an STM32 board prints PA0 as A0. */
function readings(token: string) {
  const out = [ALIASES[token] ?? token]
  const number = /^D?(\d+)$/.exec(token)
  if (number) out.push(`IO${number[1]}`)
  const port = /^P([A-K]\d+)$/.exec(token)
  if (port) out.push(port[1])
  return out
}

/** Silkscreen abbreviates and boards name GPIOs differently; any shared reading counts. */
function sameLabel(printed: string, authored: string) {
  const want = tokens(authored).flatMap(readings)
  return tokens(printed).flatMap(readings).some((token) => want.some((other) =>
    token === other || (Math.min(token.length, other.length) >= 2 && (token.startsWith(other) || other.startsWith(token)))))
}

describe('board render gates', () => {
  it('records the holes of the renders that actually ship', () => {
    const shipped = readdirSync(RENDER_DIR).filter((file) => file.endsWith('.webp'))
    expect(Object.keys(BOARD_RENDER_HOLES).sort()).toEqual(shipped.map((file) => file.replace(/\.webp$/, '')).sort())
    for (const file of shipped) {
      const digest = createHash('sha256').update(readFileSync(join(RENDER_DIR, file))).digest('hex')
      expect(BOARD_RENDER_HOLES[file.replace(/\.webp$/, '')].sha256, `${file}: run scripts/assets/measure-board-holes.py`).toBe(digest)
    }
  })

  it('gives every rendered board a measured Build Diagram picture', () => {
    const missing = BOARD_PROFILES.filter((profile) => rendered(profile) && !controllerRender(profile)).map((profile) => profile.id)
    expect(missing.sort()).toEqual(Object.keys(UNMEASURED).sort())
  })

  it('lands every pad anchor in a see-through hole of the shipped render', () => {
    const misses: string[] = []
    for (const profile of BOARD_PROFILES) {
      if (!rendered(profile) || !controllerRender(profile)) continue
      const holes = BOARD_RENDER_HOLES[profile.id]?.holes ?? []
      for (const pin of profile.pins ?? []) {
        const key = `${profile.id}:${pin.anchorId}`
        const at = anchorPixel(profile, pin.anchorId)
        const inHole = at && holes.some(([x, y, r]) => Math.hypot(at.x - x, at.y - y) <= Math.max(r, 2))
        if (!inHole) misses.push(key)
      }
    }
    expect(misses.sort()).toEqual(Object.keys(NOT_A_HOLE).sort())
  })

  /*
   * The label printed beside the pad a wire lands on must name that wire's
   * pin. The render's own rail labels (board.json, carried as the generated
   * profile) run top to bottom down a side rail and left to right along a top
   * or bottom one, so each measured anchor is matched by its rank along its
   * rail, not by anchor number: some authored profiles number a rail from the
   * USB end up. Scattered layouts (terminal blocks) are left to the hole gate,
   * and a rail the render never names has nothing to compare.
   */
  it('prints the authored pin label beside the pad each wire lands on', () => {
    const disagree: string[] = []
    for (const profile of BOARD_PROFILES) {
      const generated = GENERATED_BOARD_PROFILES.find((entry) => entry.id === profile.id)
      if (!generated || !rendered(profile) || !controllerRender(profile)) continue
      const rails = new Set((profile.pins ?? []).map((pin) => pin.anchorId.replace(/-\d+$/, '')))
      let ok = true
      for (const rail of rails) {
        const across = rail === 'top' || rail === 'bottom'
        const printed = generated.pins
          .filter((pin) => pin.anchorId.startsWith(`${rail}-`))
          .sort((a, b) => Number(a.anchorId.split('-')[1]) - Number(b.anchorId.split('-')[1]))
          .map((pin) => pin.label)
        const landed = (profile.pins ?? [])
          .filter((pin) => pin.anchorId.startsWith(`${rail}-`))
          .flatMap((pin) => {
            const at = anchorPixel(profile, pin.anchorId)
            return at ? [{ pin, at }] : []  // an anchor with no point fails the hole gate
          })
          .sort((a, b) => (across ? a.at.x - b.at.x : a.at.y - b.at.y))
        if (printed.length === 0) continue
        const spread = Math.max(...landed.map(({ at }) => (across ? at.y : at.x))) - Math.min(...landed.map(({ at }) => (across ? at.y : at.x)))
        if (spread > profile.render!.widthPx * 0.05) continue
        if (printed.length !== landed.length) { ok = false; break }
        if (landed.some(({ pin }, index) => !sameLabel(printed[index], pin.label))) { ok = false; break }
      }
      if (!ok) disagree.push(profile.id)
    }
    expect(disagree.sort()).toEqual(Object.keys(LABELS_DISAGREE).sort())
  })

  /*
   * The label gate compares the render with its own board.json, and both come
   * from one generator config: a picture whose rails are turned end to end
   * (5V printed at the far end from the USB) passes it once the entry is
   * measured to match the picture. The profile's schematic anchors are drawn
   * separately from the maker's pinout, so the pads along each rail must run
   * the same way in both. Pairs level in either drawing (the two columns of a
   * Zio connector) say nothing and are skipped.
   */
  it('runs each rail the same way as the profile schematic', () => {
    const reversed: string[] = []
    for (const profile of BOARD_PROFILES) {
      const render = controllerRender(profile)
      if (!rendered(profile) || !render) continue
      const rails = new Map<string, string[]>()
      for (const pin of profile.pins ?? []) {
        const rail = pin.anchorId.replace(/-\d+$/, '')
        rails.set(rail, [...(rails.get(rail) ?? []), pin.anchorId])
      }
      for (const [rail, ids] of rails) {
        const points = ids.flatMap((id) => {
          const schematic = profile.pinAnchors?.find((anchor) => anchor.id === id)
          const drawn = renderTerminalPoint(render, id)
          return schematic && drawn ? [{ schematic, drawn }] : []
        })
        if (points.length < 3) continue
        const span = (axis: 'x' | 'y') => Math.max(...points.map((p) => p.drawn[axis])) - Math.min(...points.map((p) => p.drawn[axis]))
        const axis = span('y') >= span('x') ? 'y' : 'x'
        let same = 0
        let opposite = 0
        for (let i = 0; i < points.length; i++) {
          for (let j = i + 1; j < points.length; j++) {
            const schematic = points[i].schematic[axis] - points[j].schematic[axis]
            const drawn = points[i].drawn[axis] - points[j].drawn[axis]
            if (Math.abs(schematic) < 1e-6 || Math.abs(drawn) < 1e-6) continue
            if (Math.sign(schematic) === Math.sign(drawn)) same++
            else opposite++
          }
        }
        if (opposite > same) reversed.push(`${profile.id}:${rail}`)
      }
    }
    expect(reversed.sort()).toEqual(Object.keys(RAIL_ORDER_DIFFERS).sort())
  })
})
