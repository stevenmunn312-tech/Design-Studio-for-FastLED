import { describe, expect, it, onTestFinished } from 'vitest'
// @ts-expect-error jsdom ships no type declarations; vitest already depends on it.
import { JSDOM, VirtualConsole } from 'jsdom'
import { normalizeWebRemoteControls, webRemoteQuantize } from '../webRemote'
import { webRemotePageHtml } from '../webRemotePage'
import { RANGE_TRAVEL_STEPS } from '../../rangeScale'
import { dialValueFromDrag, stepDisplayControlValue } from '../../../components/DisplayEditor/displayRunPreview'
import type { DisplayWidget } from '../../displays/displayDocument'

/*
 * A Dial on the phone page: a ring dragged up and down, held to the arithmetic
 * of the touch screen's Dial, and following the board like any other control.
 */

interface DialSetup {
  min: number
  max: number
  step: number
  scale?: string
  start: number
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

function dialControls(setup: DialSetup) {
  const { min, max, step, scale = 'linear', start } = setup
  return normalizeWebRemoteControls([
    { id: 'd', type: 'Dial', label: 'D', properties: { min, max, step, scale, initial: start } },
  ])
}

const dialWidget = (setup: DialSetup) => dialControls(setup)[0] as unknown as DisplayWidget

/** The page as the board serves it, with a board that records `/set` and holds `state`. */
async function dialOnPage(setup: DialSetup) {
  const board = { state: [setup.start], sent: [] as number[] }
  const dom = new JSDOM(webRemotePageHtml('R', dialControls(setup)), {
    url: 'http://board.local/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(window: { Element: { prototype: object } }) {
      Object.assign(window.Element.prototype, { setPointerCapture: () => {} })
      Object.assign(window, {
        fetch: async (url: string, init?: { body: string }) => {
          if (url === '/set') {
            const value = Number(new URLSearchParams(init!.body).get('v'))
            board.sent.push(value)
            board.state = [value]
          }
          return { ok: true, json: async () => board.state }
        },
      })
    },
  })
  onTestFinished(() => dom.window.close())
  await tick()
  const { document } = dom.window
  const ring = document.querySelector('[role=slider]')!
  const pointer = async (type: string, clientY = 0, pointerId = 1) => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, clientY })
    Object.defineProperty(event, 'pointerId', { value: pointerId })
    ring.dispatchEvent(event)
    await tick()
  }
  const poll = async (value: number) => {
    board.state = [value]
    document.dispatchEvent(new dom.window.Event('visibilitychange'))
    await tick()
  }
  const press = async (key: string) => {
    ring.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    await tick()
  }
  const shown = () => ({
    now: ring.getAttribute('aria-valuenow'),
    number: ring.querySelector('output')!.textContent,
    sweep: Number(ring.querySelector('.dv')!.getAttribute('stroke-dasharray')!.split(' ')[0]),
  })
  return { ring, board, pointer, poll, press, shown }
}

describe('a Dial on the phone page', () => {
  it.each([
    { min: 0, max: 100, step: 1, scale: 'linear', start: 20, dy: -30 },
    { min: 0, max: 1, step: 0.01, scale: 'linear', start: 0.5, dy: 24 },
    { min: 1, max: 1000, step: 1, scale: 'log', start: 10, dy: -40 },
    { min: 0, max: 100, step: 5, scale: 'linear', start: 90, dy: -500 },
    { min: -1, max: 1, step: 0.01, scale: 'linear', start: -0.5, dy: -15 },
    { min: 2.5, max: 7.5, step: 1, scale: 'linear', start: 3.5, dy: -37 },
    { min: 0.1, max: 120, step: 0.1, scale: 'log', start: 1.5, dy: -41 },
  ])('a drag lands where the touch screen Dial does: $min-$max $scale $dy', async (row) => {
    const page = await dialOnPage(row)
    await page.pointer('pointerdown', 300)
    await page.pointer('pointermove', 300 + row.dy)
    await page.pointer('pointerup', 300 + row.dy)
    const preview = dialValueFromDrag(dialWidget(row), row.start, row.dy)
    expect(page.board.sent.at(-1)).toBeCloseTo(preview, 6)
    // The firmware's rule leaves that value where the page put it.
    expect(webRemoteQuantize(dialControls(row)[0], page.board.sent.at(-1))).toBeCloseTo(preview, 6)
  })

  it('is a slider to a screen reader and moves one step per arrow key', async () => {
    const setup = { min: 0, max: 10, step: 1, start: 4 }
    const { ring, press, board } = await dialOnPage(setup)
    expect(ring.getAttribute('role')).toBe('slider')
    expect(ring.getAttribute('tabindex')).toBe('0')
    expect(ring.getAttribute('aria-valuemin')).toBe('0')
    expect(ring.getAttribute('aria-valuemax')).toBe('10')
    expect(ring.getAttribute('aria-valuenow')).toBe('4')
    expect(ring.ownerDocument.getElementById(ring.getAttribute('aria-labelledby')!)!.textContent).toBe('D')
    await press('ArrowUp')
    expect(ring.getAttribute('aria-valuenow')).toBe(String(stepDisplayControlValue(dialWidget(setup), 4, 1)))
    await press('ArrowLeft')
    expect(ring.getAttribute('aria-valuenow')).toBe('4')
    await press('ArrowRight')
    await press('ArrowDown')
    await press('ArrowDown')
    expect(ring.getAttribute('aria-valuenow')).toBe('3')
    await press('End')
    expect(ring.getAttribute('aria-valuenow')).toBe('10')
    await press('Home')
    expect(ring.getAttribute('aria-valuenow')).toBe('0')
    expect(board.sent).toEqual([5, 4, 5, 4, 3, 10, 0])
  })

  it('draws the value it starts at, and one that arrives by poll', async () => {
    const page = await dialOnPage({ min: 1, max: 1000, step: 1, scale: 'log', start: 10 })
    expect(page.shown()).toEqual({ now: '10', number: '10', sweep: expect.closeTo(90, 4) })
    await page.poll(100)
    expect(page.shown()).toEqual({ now: '100', number: '100', sweep: expect.closeTo(180, 4) })
  })

  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])(
    'holds against the board while dragged, then sends and follows again after %s',
    async (release) => {
      const page = await dialOnPage({ min: 0, max: 120, step: 1, start: 0 })
      await page.pointer('pointerdown', 200)
      await page.pointer('pointermove', 140)
      await page.poll(7)
      expect(page.shown()).toEqual({ now: '60', number: '60', sweep: expect.closeTo(135, 4) })
      page.board.sent.length = 0
      await page.pointer(release, 140)
      expect(page.board.sent).toEqual([60])
      await page.pointer('lostpointercapture', 140)
      expect(page.board.sent).toEqual([60])
      await page.poll(30)
      expect(page.shown().now).toBe('30')
    },
  )

  it('writes nothing for a plain tap, and follows the board afterwards', async () => {
    const page = await dialOnPage({ min: 0, max: 120, step: 1, start: 0 })
    await page.pointer('pointerdown', 200)
    await page.poll(7)
    await page.pointer('pointerup', 200)
    await page.pointer('lostpointercapture', 200)
    expect(page.board.sent).toEqual([])
    await page.poll(7)
    expect(page.shown().now).toBe('7')
  })

  // 12 is off the step, as a value from the board may be.
  it.each([60, 12])('writes nothing for a press that only moves sideways, at %s', async (held) => {
    const page = await dialOnPage({ min: 0, max: 120, step: 5, start: 0 })
    await page.poll(held)
    await page.pointer('pointerdown', 200)
    await page.pointer('pointermove', 200)
    await page.pointer('pointerup', 200)
    expect(page.board.sent).toEqual([])
  })

  it('sends the final value of a drag that leaves its start and returns', async () => {
    const page = await dialOnPage({ min: 0, max: 120, step: 1, start: 30 })
    await page.pointer('pointerdown', 200)
    await page.pointer('pointermove', 140)
    await page.pointer('pointermove', 200)
    await page.pointer('pointerup', 200)
    expect(page.board.sent[0]).toBe(90)
    expect(page.board.sent.at(-1)).toBe(30)
  })

  it('leaves a drag to the finger that began it', async () => {
    const page = await dialOnPage({ min: 0, max: 120, step: 1, start: 0 })
    await page.pointer('pointerdown', 200, 1)
    await page.pointer('pointerdown', 50, 2)
    await page.pointer('pointermove', 10, 2)
    await page.pointer('pointerup', 10, 2)
    expect(page.board.sent).toEqual([])
    await page.pointer('pointermove', 180, 1)
    expect(page.shown().now).toBe('20')
  })

  it('works beside a linear slider when the Dial alone is log', async () => {
    const controls = normalizeWebRemoteControls([
      { id: 'd', type: 'Dial', label: 'D', properties: { min: 1, max: 1000, step: 1, scale: 'log', initial: 10 } },
      { id: 's', type: 'Slider', label: 'S', properties: { min: 0, max: 100, step: 1 } },
    ])
    const sent: string[] = []
    const dom = new JSDOM(webRemotePageHtml('R', controls), {
      url: 'http://board.local/', runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window: object) {
        Object.assign(window, {
          fetch: async (url: string, init?: { body: string }) => {
            if (url === '/set') sent.push(init!.body)
            return { ok: true, json: async () => [10, 0] }
          },
        })
      },
    })
    onTestFinished(() => dom.window.close())
    await tick()
    const input = dom.window.document.querySelector('input')!
    input.value = '40'
    input.dispatchEvent(new dom.window.Event('change'))
    await tick()
    expect(sent).toEqual(['i=1&v=40'])
  })

  it('works beside a log slider when the Dial alone is linear', async () => {
    const controls = normalizeWebRemoteControls([
      { id: 'd', type: 'Dial', label: 'D', properties: { min: 0, max: 100, step: 1, initial: 20 } },
      { id: 's', type: 'Slider', label: 'S', properties: { min: 1, max: 1000, step: 1, scale: 'log', initial: 10 } },
    ])
    const sent: string[] = []
    const errors: unknown[] = []
    const virtualConsole = new VirtualConsole()
    virtualConsole.on('jsdomError', (error: unknown) => errors.push(error))
    const dom = new JSDOM(webRemotePageHtml('R', controls), {
      url: 'http://board.local/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
      beforeParse(window: { Element: { prototype: object } }) {
        Object.assign(window.Element.prototype, { setPointerCapture: () => {} })
        Object.assign(window, {
          fetch: async (url: string, init?: { body: string }) => {
            if (url === '/set') sent.push(init!.body)
            return { ok: true, json: async () => [20, 10] }
          },
        })
      },
    })
    onTestFinished(() => dom.window.close())
    await tick()
    const { document } = dom.window
    const ring = document.querySelector('[role=slider]')!
    for (const [type, clientY] of [['pointerdown', 300], ['pointermove', 270], ['pointerup', 270]] as const) {
      const event = new dom.window.MouseEvent(type, { bubbles: true, clientY })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      ring.dispatchEvent(event)
      await tick()
    }
    expect(sent.at(-1)).toBe('i=0&v=45')
    sent.length = 0
    const input = document.querySelector('input')!
    input.value = String(RANGE_TRAVEL_STEPS / 2)
    input.dispatchEvent(new dom.window.Event('change'))
    await tick()
    // Half the travel of 1-1000 is its geometric middle.
    expect(sent).toEqual(['i=1&v=32'])
    expect(errors).toEqual([])
  })

  it('adds no Dial code to a page without one', () => {
    const page = webRemotePageHtml('T', normalizeWebRemoteControls([{ id: 's', type: 'Slider', label: 'S' }]))
    expect(page).not.toContain('function dial(')
    expect(page).not.toContain('ddraw')
    expect(page).not.toContain('.dl{')
  })
})
