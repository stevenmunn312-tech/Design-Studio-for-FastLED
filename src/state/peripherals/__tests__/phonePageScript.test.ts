import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
// @ts-expect-error jsdom ships no type declarations; vitest already depends on it.
import { JSDOM, VirtualConsole } from 'jsdom'
import { normalizeDisplayDocument, type DisplayWidget } from '../../displays/displayDocument'
import { displayChartPoints, displayChartUnit } from '../../displays/displayRegistry'
import { createPhoneDocument, phoneDocumentControls } from '../../displays/phoneDocument'
import { phoneLiveItems, type PhoneLiveValue } from '../../displays/phoneLive'
import { logTravelValue, RANGE_TRAVEL_STEPS } from '../../rangeScale'
import { dialValueFromDrag } from '../../../components/DisplayEditor/displayRunPreview'
import type { PhoneState } from '../phonePage/phonePageHtml'
import { webRemoteStartState } from '../webRemote'
import { webRemotePageHtml } from '../webRemotePage'
import { PHONE_LIVE_VECTORS } from './phoneLiveVectors'

/*
 * A designed page at work, in a browser with a board it can lose. The board
 * takes a change when it arrives and answers at once, unless `holdReplies` or
 * a `replyMs`.
 */

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>

interface Request {
  url: string
  body: string | null
  keepalive: boolean
  at: number
  answered?: number
  answer: (ok?: boolean) => Promise<void>
}

const RANGE = { min: 0, max: 120, step: 1, initial: 0 }

/** Control 0 goes to the second screen, 1 is a Slider, 2 a plain Button, 3 a Dial. */
const DESIGN: Placed[] = [
  { id: 'next', type: 'Button', properties: { goTo: 'second' } },
  { id: 'level', type: 'Slider', properties: RANGE },
  { id: 'go', type: 'Button' },
  { id: 'dial', type: 'Dial', properties: RANGE },
  { id: 'on', type: 'Toggle' },
  { id: 'name', type: 'Text Entry', properties: { text: 'Lamp' } },
  { id: 'mood', type: 'Choice Strip', properties: { options: 'Calm, Lively, Peak' } },
  { id: 'steps', type: 'Step Control', properties: { min: 0.5, max: 9, step: 1, initial: 0.5 } },
  { id: 'back', type: 'Button', screenId: 'second', properties: { goTo: 'main' } },
]

let page: ReturnType<typeof open>

function open(widgets: Placed[] = DESIGN, width = 360, height = 640, url = 'http://board.local/', hidden = false, readings: PhoneLiveValue[] = []) {
  const base = createPhoneDocument('page', [])
  const document = normalizeDisplayDocument({
    ...base,
    screens: [{ id: 'main', name: 'Main' }, { id: 'second', name: 'Second' }],
    widgets: widgets.map((widget, index) => ({
      label: widget.id, properties: {}, bounds: { x: 0, y: 56 * (index % 10), width: 200, height: 48 }, ...widget,
    })),
  })!
  const controls = phoneDocumentControls(document)
  const live = phoneLiveItems(document, new Set())
  const html = webRemotePageHtml('R', controls, { document, art: {}, live })
  const own = /data-r="(\w+)"/.exec(html)![1]
  const board = {
    r: own,
    c: controls.map((control) => Number(webRemoteStartState(control)) || webRemoteStartState(control)) as PhoneState['c'],
    l: live.map((_, index) => readings[index] ?? null),
    f: null as number[] | null,
    replyMs: 0,
    gone: false,
    held: false,
    requests: [] as Request[],
    waiting: [] as Request[],
  }
  board.c = board.c.map((value) => (typeof value === 'boolean' ? Number(value) : value))
  const errors: string[] = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message))
  const dom = new JSDOM(html, {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole,
    beforeParse(window: Record<string, unknown> & { Element: { prototype: object }; document: Document }) {
      Object.defineProperty(window.document, 'hidden', { value: hidden, configurable: true })
      Object.assign(window.Element.prototype, { setPointerCapture: () => {} })
      Object.assign(window, {
        Date, innerWidth: width, innerHeight: height,
        fetch: (target: string, init: { body?: string; keepalive?: boolean; signal: AbortSignal }) => new Promise((resolve, reject) => {
          const set = target === '/set' ? new URLSearchParams(init.body) : null
          const took = !board.gone
          if (took && set) {
            const index = Number(set.get('i'))
            board.c[index] = typeof board.c[index] === 'string' ? set.get('v')! : Number(set.get('v'))
          }
          const reply = JSON.stringify({
            r: board.r, c: board.c, ...(live.length > 0 ? { l: board.l } : {}), ...(target === '/s?f=1' ? { f: board.f } : {}),
          })
          const request: Request = {
            url: target,
            body: init.body ?? null,
            keepalive: init.keepalive === true,
            at: Date.now(),
            answer: async (ok = took) => {
              request.answered = Date.now()
              board.waiting = board.waiting.filter((entry) => entry !== request)
              if (ok) resolve({ ok: true, json: async () => JSON.parse(reply) })
              else reject(new Error('gone'))
              await settle()
            },
          }
          init.signal.addEventListener('abort', () => reject(new Error('aborted')))
          board.requests.push(request)
          if (board.held) board.waiting.push(request)
          else if (board.replyMs > 0) setTimeout(() => void request.answer(), board.replyMs)
          else void request.answer()
        }),
      })
    },
  })
  onTestFinished(() => dom.window.close())
  return { dom, board, errors, own, controls, document: dom.window.document as Document, root: document }
}

const settle = () => vi.advanceTimersByTimeAsync(0)
const index = (id: string) => page.controls.findIndex((control) => control.id === id)
const control = (id: string) => page.document.querySelector<HTMLElement>(`[data-i="${index(id)}"]`)!
const input = (id: string) => control(id).querySelector('input')!
const sent = () => page.board.requests.filter((request) => request.url === '/set').map((request) => request.body)
const pollRequests = () => page.board.requests.filter((request) => request.url !== '/set')
const polls = () => pollRequests().length
/** The values sent for one control, or for every one. */
const values = (id?: string) => sent().map((body) => new URLSearchParams(body!))
  .filter((body) => id === undefined || Number(body.get('i')) === index(id)).map((body) => Number(body.get('v')))
const holdReplies = () => { page.board.held = true }
const reply = async (ok?: boolean) => page.board.waiting[0]?.answer(ok)
const replyAll = async () => {
  page.board.held = false
  while (page.board.waiting.length > 0) await reply()
  await settle()
}
const poll = async (state: Partial<PhoneState> = {}) => {
  Object.assign(page.board, state)
  await vi.advanceTimersByTimeAsync(1000)
}
const strip = () => page.document.getElementById('o')!
const reloads = () => page.errors.filter((message) => message.includes('navigation')).length
const visibleScreen = () => {
  const shown = [...page.document.querySelectorAll('section')].map((screen, at) => (screen.hidden ? null : page.root.screens[at].id))
  return shown.filter(Boolean).join()
}

function fire(target: Element, type: string, at: { y?: number; pointer?: number } = {}) {
  const event = new page.dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientY: at.y ?? 0, detail: 1 })
  Object.defineProperty(event, 'pointerId', { value: at.pointer ?? 1 })
  target.dispatchEvent(event)
}
const hold = (id: string) => fire(control(id), 'pointerdown')
const release = (id: string) => { fire(control(id), 'pointerup'); fire(control(id), 'lostpointercapture') }
/** The control drawn at a control's place on the screen showing now. */
const onTop = (at: HTMLElement) => [...page.document.querySelectorAll<HTMLElement>('section:not([hidden]) [data-i]')]
  .filter((entry) => entry.style.top === at.style.top).at(-1)
/** What a click does to it. */
const click = (target: HTMLElement | undefined) => {
  const field = target?.querySelector('input')
  if (field?.type === 'range') {
    fire(field, 'pointerdown')
    field.value = '27'
    for (const type of ['input', 'change']) field.dispatchEvent(new page.dom.window.Event(type, { bubbles: true }))
    fire(field, 'pointerup')
  } else if (field) field.focus()
  else if (target) fire(target.querySelector('button') ?? target, 'click')
}
/**
 * A finger's tap. The touch events go to the control first touched, and unless
 * it cancels them the browser then clicks whatever is there by that time.
 */
const tap = async (id: string) => {
  const target = control(id)
  hold(id)
  release(id)
  const lift = new page.dom.window.Event('touchend', { bubbles: true, cancelable: true })
  target.dispatchEvent(lift)
  if (!lift.defaultPrevented) click(onTop(target))
  await settle()
}
const key = (target: Element, type: string, name: string) => target.dispatchEvent(
  new page.dom.window.KeyboardEvent(type, { key: name, bubbles: true, cancelable: true }))
const change = (id: string, type: 'input' | 'change', value: number | string) => {
  input(id).value = String(value)
  input(id).dispatchEvent(new page.dom.window.Event(type, { bubbles: true }))
}
/** Drag the Slider through these values, the finger left down. */
const drag = (through: number[], id = 'level') => {
  fire(input(id), 'pointerdown')
  through.forEach((value) => change(id, 'input', value))
}
const drop = (value: number, id = 'level') => { fire(input(id), 'pointerup'); change(id, 'change', value) }
const ring = (id = 'dial') => control(id).querySelector('[role=slider]')!

const setHidden = (hidden: boolean) => {
  Object.defineProperty(page.document, 'hidden', { value: hidden, configurable: true })
  page.document.dispatchEvent(new page.dom.window.Event('visibilitychange'))
}
const hidePage = () => setHidden(true)
const showPage = () => setHidden(false)

beforeEach(async () => {
  vi.useFakeTimers()
  page = open()
  await settle()
})
afterEach(() => { vi.useRealTimers() })

describe('fitting the phone', () => {
  it.each([[360, 640, 1], [320, 568, 320 / 360], [412, 760, 412 / 360], [900, 1400, 1.5], [740, 340, 1]])(
    'fits %i x %i at %f', (width, height, scale) => {
      page = open(DESIGN, width, height)
      const canvas = page.document.getElementById('p')!
      expect(Number(/scale\((.*)\)/.exec(canvas.style.transform)![1])).toBeCloseTo(scale, 4)
      const wrapper = page.document.getElementById('f')!
      expect(Number.parseFloat(wrapper.style.width)).toBeCloseTo(360 * scale, 3)
      expect(Number.parseFloat(wrapper.style.height)).toBeCloseTo(640 * scale, 3)
    })

  it('keeps its size while the keyboard shortens the page, and follows a turn', () => {
    const { window } = page.dom
    const scale = () => page.document.getElementById('p')!.style.transform
    const resize = (innerWidth: number, innerHeight: number) => {
      Object.assign(window, { innerWidth, innerHeight })
      window.dispatchEvent(new window.Event('resize'))
    }
    resize(412, 760)
    const portrait = scale()
    input('name').focus()
    resize(412, 300)
    expect(scale()).toBe(portrait)
    resize(760, 412)
    expect(scale()).toBe('scale(1)')
  })
})

describe('changing screen', () => {
  it('goes to another screen on this phone only, and still sends the press', async () => {
    await tap('next')
    expect(visibleScreen()).toBe('second')
    expect(sent()).toEqual(['i=0&v=1', 'i=0&v=0'])
    await tap('back')
    expect(visibleScreen()).toBe('main')
  })

  it.each([
    ['Toggle', {}], ['Slider', RANGE], ['Choice Strip', { options: 'Calm, Lively' }], ['Text Entry', {}],
  ] as const)('leaves a %s under the finger on the next screen alone', async (type, properties) => {
    const bounds = { x: 0, y: 0, width: 200, height: 48 }
    page = open([
      { id: 'next', type: 'Button', bounds, properties: { goTo: 'second' } },
      { id: 'under', type, bounds, screenId: 'second', properties },
    ])
    await settle()
    await tap('next')
    expect(visibleScreen()).toBe('second')
    expect(sent()).toEqual(['i=0&v=1', 'i=0&v=0'])
    expect(page.document.activeElement!.tagName).toBe('SECTION')
  })

  it('goes when the finger lifts away from the Button, and only for the finger that pressed it', async () => {
    fire(control('next'), 'pointerdown', { pointer: 1 })
    fire(control('next'), 'pointerdown', { pointer: 2 })
    fire(control('next'), 'pointerup', { pointer: 2 })
    fire(control('next'), 'lostpointercapture', { pointer: 2 })
    control('next').click()
    await settle()
    expect(visibleScreen()).toBe('main')
    expect(values('next')).toEqual([1])
    fire(control('next'), 'pointerup', { pointer: 1, y: 500 })
    await settle()
    expect(visibleScreen()).toBe('second')
    expect(values('next')).toEqual([1, 0])
  })

  it('does not go on a cancelled press', async () => {
    hold('next')
    fire(control('next'), 'pointercancel')
    await settle()
    expect(visibleScreen()).toBe('main')
    expect(values()).toEqual([1, 0])
  })

  it('lets go of another held Button and ends a drag', async () => {
    hold('go')
    drag([40])
    await tap('next')
    expect(values('go')).toEqual([1, 0])
    change('level', 'input', 70)
    await vi.advanceTimersByTimeAsync(2000)
    expect(values('go')).toEqual([1, 0])
    expect(values('level')).toEqual([40])
  })

  it('goes by key and by a screen reader\'s click', async () => {
    key(control('next'), 'keydown', 'Enter')
    key(control('next'), 'keyup', 'Enter')
    await settle()
    expect(visibleScreen()).toBe('second')
    control('back').click()
    await settle()
    expect(visibleScreen()).toBe('main')
    expect(sent()).toHaveLength(4)
  })
})

describe('sending', () => {
  it('keeps one drag update in flight, skips to the newest and always sends the last', async () => {
    holdReplies()
    drag([10, 20, 30])
    expect(sent()).toEqual(['i=1&v=10'])
    await reply()
    expect(sent().at(-1)).toBe('i=1&v=30')
    drop(30)
    await replyAll()
    expect(values('level')).toEqual([10, 30])
  })

  it('never drops or reorders presses and releases', async () => {
    holdReplies()
    hold('go'); release('go'); hold('go'); release('go')
    await replyAll()
    expect(values()).toEqual([1, 0, 1, 0])
  })

  it('does not move a newer number ahead of a press queued between', async () => {
    holdReplies()
    drag([10, 20])
    hold('go')
    change('level', 'input', 30)
    await replyAll()
    expect(sent().slice(0, 4)).toEqual(['i=1&v=10', 'i=1&v=20', 'i=2&v=1', 'i=1&v=30'])
  })

  it('repeats a held Button every 400 ms, never piling repeats up', async () => {
    hold('go')
    await vi.advanceTimersByTimeAsync(1250)
    expect(values('go')).toEqual([1, 1, 1, 1])
    holdReplies()
    await vi.advanceTimersByTimeAsync(2000)
    expect(values('go')).toHaveLength(5)
    release('go')
    await replyAll()
    expect(values('go')).toEqual([1, 1, 1, 1, 1, 0])
  })

  it('sends each other control\'s value', async () => {
    control('on').click()
    control('mood').querySelectorAll('button')[2].click()
    control('steps').querySelectorAll('button')[1].click()
    await settle()
    expect([values('on'), values('mood'), values('steps')]).toEqual([[1], [2], [1.5]])
    expect(control('on').getAttribute('aria-pressed')).toBe('true')
    expect(control('on').textContent).toBe('ON')
    expect(control('mood').querySelector('[aria-pressed=true]')!.textContent).toBe('Peak')
    expect(control('steps').querySelector('output')!.textContent).toBe('1.5')
  })

  it('sends confirmed text only', async () => {
    const field = input('name')
    field.focus()
    field.value = 'Draft'
    await poll()
    expect(field.value).toBe('Draft')
    field.blur()
    expect(field.value).toBe('Lamp')
    field.focus()
    field.value = 'A & B'
    field.form!.dispatchEvent(new page.dom.window.Event('submit', { cancelable: true }))
    await settle()
    expect(sent()).toEqual([`i=${index('name')}&v=A%20%26%20B`])
    expect(field.value).toBe('A & B')
  })

  it('turns a Dial by the touch screen\'s arithmetic', async () => {
    fire(ring(), 'pointerdown', { y: 300 })
    fire(ring(), 'pointermove', { y: 263 })
    fire(ring(), 'pointerup', { y: 263 })
    await settle()
    const expected = dialValueFromDrag(page.root.widgets.find((widget) => widget.id === 'dial')!, 0, -37)
    expect(values('dial')).toEqual([expected])
    expect(ring().getAttribute('aria-valuenow')).toBe(String(expected))
    expect(control('dial').textContent).toBe(String(expected))
  })

  it('moves a log Slider along its travel, a step at least for each key', async () => {
    const log = { min: 0.1, max: 120, step: 0.1 }
    page = open([{ id: 'level', type: 'Slider', properties: { ...log, scale: 'log', initial: 0.1 } }])
    await settle()
    let value = 0.1
    for (const position of [1, RANGE_TRAVEL_STEPS / 2]) {
      value = logTravelValue(position, value, log.min, log.max, log.step)
      change('level', 'input', position)
      input('level').dispatchEvent(new page.dom.window.Event('change'))
      await settle()
      expect(values().at(-1)).toBeCloseTo(value, 6)
      expect(Number(input('level').getAttribute('aria-valuetext'))).toBeCloseTo(value, 6)
    }
    expect(values()).toHaveLength(2)
  })
})

describe('following the board', () => {
  it('shows what the board holds', async () => {
    await poll({ c: [0, 60, 0, 30, 1, 'Desk', 1, 3.5, 0] })
    expect(input('level').value).toBe('60')
    expect(control('level').style.getPropertyValue('--p')).toBe('0.5')
    expect(ring().getAttribute('aria-valuenow')).toBe('30')
    expect(control('on').getAttribute('aria-pressed')).toBe('true')
    expect(input('name').value).toBe('Desk')
  })

  it('never lets a late answer move a control that has moved since', async () => {
    holdReplies()
    await vi.advanceTimersByTimeAsync(1000)
    const early = page.board.waiting[0]
    drag([50])
    drop(50)
    await page.board.waiting[1].answer()
    expect(input('level').value).toBe('50')
    await early.answer()
    expect(input('level').value).toBe('50')
    page.board.held = false
    await poll({ c: page.board.c.map((value, at) => (at === 1 ? 7 : value)) })
    expect(input('level').value).toBe('7')
  })

  it('keeps a value still waiting to be sent when a poll answers without it', async () => {
    holdReplies()
    control('on').click()
    drag([30])
    drop(30)
    await vi.advanceTimersByTimeAsync(1000)
    const asked = page.board.waiting.at(-1)!
    expect(asked.url).toBe('/s')
    await asked.answer()
    expect(input('level').value).toBe('30')
    await replyAll()
    expect(values('level')).toEqual([30])
  })

  it('leaves a control alone while a finger holds it', async () => {
    fire(ring(), 'pointerdown', { y: 300 })
    drag([])
    await poll({ c: page.board.c.map((value) => (typeof value === 'number' ? 1 : value)) })
    expect(ring().getAttribute('aria-valuenow')).toBe('0')
    expect(input('level').value).toBe('0')
    fire(ring(), 'pointerup', { y: 300 })
    fire(input('level'), 'pointerup')
    await poll()
    expect(sent()).toEqual([])
    expect(ring().getAttribute('aria-valuenow')).toBe('1')
  })

  it('polls no faster than a slow board answers, and never twice at once', async () => {
    holdReplies()
    await vi.advanceTimersByTimeAsync(1000)
    const before = polls()
    await vi.advanceTimersByTimeAsync(900)
    expect(polls()).toBe(before)
    await reply()
    await vi.advanceTimersByTimeAsync(2600)
    expect(polls()).toBe(before)
    await vi.advanceTimersByTimeAsync(200)
    expect(polls()).toBe(before + 1)
  })

  it('gives a very slow board three reply times too', async () => {
    holdReplies()
    await vi.advanceTimersByTimeAsync(1000)
    const before = polls()
    await vi.advanceTimersByTimeAsync(4000)
    await reply()
    await vi.advanceTimersByTimeAsync(11_990)
    expect(polls()).toBe(before)
    await vi.advanceTimersByTimeAsync(20)
    expect(polls()).toBe(before + 1)
  })

  it('asks nothing when opened hidden, until it is shown', async () => {
    page = open(DESIGN, 360, 640, undefined, true)
    page.dom.window.dispatchEvent(new page.dom.window.Event('pageshow'))
    await vi.advanceTimersByTimeAsync(3300)
    expect(polls()).toBe(0)
    showPage()
    expect(polls()).toBe(1)
  })

  it('stops polling while hidden and asks at once when shown', async () => {
    const before = polls()
    hidePage()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(polls()).toBe(before)
    showPage()
    expect(polls()).toBe(before + 1)
  })
})

describe('losing the phone or the board', () => {
  it('releases a held Button when the phone locks, and sends no old drag after it', async () => {
    hold('go')
    drag([40])
    hidePage()
    await replyAll()
    expect(values('go').at(-1)).toBe(0)
    const count = sent().length
    showPage()
    await settle()
    // The finger is still down when the screen lights again.
    change('level', 'input', 90)
    drop(95)
    await vi.advanceTimersByTimeAsync(3000)
    expect(sent()).toHaveLength(count)
  })

  it.each(['pointerup', 'pointercancel'])('takes assistive input again after the %s of a finger it cut off', async (lift) => {
    drag([40])
    hidePage()
    showPage()
    await settle()
    const count = sent().length
    fire(input('level'), lift)
    // The browser's own last event of that finger.
    change('level', 'change', 95)
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent()).toHaveLength(count)
    change('level', 'input', 60)
    change('level', 'change', 60)
    await settle()
    expect(values('level').at(-1)).toBe(60)
  })

  it('gets the release out without waiting for an answer', async () => {
    holdReplies()
    hold('go')
    drag([40])
    hidePage()
    expect(sent()).toEqual(['i=2&v=1', 'i=1&v=40', 'i=2&v=0'])
    expect(page.board.requests.filter((request) => request.url === '/set').every((request) => request.keepalive)).toBe(true)
  })

  it('ends a Dial drag when hidden, and takes a new one afterwards', async () => {
    fire(ring(), 'pointerdown', { y: 300 })
    fire(ring(), 'pointermove', { y: 280 })
    hidePage()
    await settle()
    showPage()
    await settle()
    fire(ring(), 'pointermove', { y: 200 })
    fire(ring(), 'pointerup', { y: 200 })
    await settle()
    expect(values('dial')).toEqual([20])
    fire(ring(), 'pointerdown', { y: 300, pointer: 2 })
    fire(ring(), 'pointermove', { y: 290, pointer: 2 })
    fire(ring(), 'pointerup', { y: 290, pointer: 2 })
    await settle()
    expect(values('dial').at(-1)).toBe(30)
  })

  it('ends a press and forgets what waited when the connection is lost', async () => {
    holdReplies()
    hold('go')
    drag([40])
    page.board.gone = true
    await reply(false)
    expect(control('go').classList.contains('p')).toBe(false)
    expect(strip().hidden).toBe(false)
    page.board.gone = page.board.held = false
    change('level', 'input', 80)
    drop(80)
    await vi.advanceTimersByTimeAsync(5000)
    expect(strip().hidden).toBe(true)
    expect(sent()).toEqual(['i=2&v=1'])
    expect(input('level').value).toBe('0')
  })

  it('gives up on a board that never answers', async () => {
    holdReplies()
    hold('go')
    await vi.advanceTimersByTimeAsync(5000)
    expect(strip().hidden).toBe(false)
  })

  it('reloads when the board serves another page', async () => {
    await poll({ r: 'ffffffff', c: [] })
    expect(reloads()).toBe(1)
  })

  it('reloads once for one other page, then says so and drives nothing', async () => {
    await poll({ r: 'ffffffff' })
    await poll()
    await poll()
    expect(reloads()).toBe(1)
    expect(strip().hidden).toBe(false)
    await tap('go')
    control('on').click()
    await settle()
    expect(sent()).toEqual([])
    await poll({ r: 'eeeeeeee' })
    expect(reloads()).toBe(2)
    await poll({ r: page.own })
    expect(strip().hidden).toBe(true)
  })

  it('drives nothing on a board that changed while the phone was locked', async () => {
    hidePage()
    page.board.r = 'ffffffff'
    showPage()
    hold('go')
    release('go')
    await settle()
    expect(sent()).toEqual([])
    expect(reloads()).toBe(1)
  })

  it('takes the list page\'s answer as another page', async () => {
    Object.assign(page.dom.window, { fetch: async () => ({ ok: true, json: async () => [0, 1] }) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(reloads()).toBe(1)
  })

  it('shows the offline strip only while the board does not answer', async () => {
    expect(strip().hidden).toBe(true)
    page.board.gone = true
    await poll()
    expect(strip().hidden).toBe(false)
    page.board.gone = false
    await poll()
    expect(strip().hidden).toBe(true)
  })
})

describe('in Phone preview', () => {
  it('talks to the studio in the same messages, and never reloads', async () => {
    page = open(DESIGN, 360, 640, 'about:srcdoc')
    const { window } = page.dom
    const posted: unknown[] = []
    const answer = (v: PhoneState) => window.dispatchEvent(
      new window.MessageEvent('message', { data: { fls: 'wr', v }, source: window.parent }))
    window.addEventListener('message', (event: MessageEvent) => { if ('op' in event.data) posted.push(event.data) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(posted).toContainEqual({ fls: 'wr', op: 'get' })
    answer({ r: page.own, c: [0, 60] })
    expect(input('level').value).toBe('60')
    await tap('go')
    await vi.advanceTimersByTimeAsync(1)
    expect(posted.filter((message) => (message as { op: string }).op === 'set'))
      .toEqual([{ fls: 'wr', op: 'set', i: 2, v: 1 }, { fls: 'wr', op: 'set', i: 2, v: 0 }])
    expect(page.board.requests).toHaveLength(0)
    answer({ r: 'ffffffff', c: [] })
    expect(reloads()).toBe(0)
    expect(strip().hidden).toBe(false)
  })
})

/* Live items: readings the board sends and the page draws. */

const second = { screenId: 'second' }
const SPECTRUM: Placed = { id: 'music', type: 'Spectrum', label: 'Music', properties: { bars: 4 } }
const GAUGE: Placed = { id: 'heat', type: 'Arc Gauge', label: 'Heat', bounds: { x: 0, y: 200, width: 120, height: 120 }, properties: { min: 0, max: 200, decimals: 1, suffix: ' C' } }
const CHART: Placed = { id: 'trend', type: 'Chart', label: 'Trend', bounds: { x: 0, y: 330, width: 200, height: 80 }, properties: { min: 0, max: 10, points: 8, interval: 0.5 } }
const TITLE: Placed = { id: 'title', type: 'Text', properties: { text: 'Nothing yet', source: 'title' } }
const [NEXT, LEVEL] = DESIGN
const BACK = DESIGN.at(-1)!
const LIVE: Placed[] = [NEXT, LEVEL, GAUGE, TITLE, CHART, SPECTRUM, { ...GAUGE, id: 'far', ...second }, BACK]

/** The widget drawn for a design's widget, live or not. */
const drawn = (id: string) => {
  const widget = page.root.widgets.find((entry) => entry.id === id)!
  const screen = page.document.querySelectorAll('section')[page.root.screens.findIndex((entry) => entry.id === (widget.screenId ?? 'main'))]
  const { x, y } = widget.bounds!
  return [...screen.querySelectorAll<HTMLElement>('.w')].find((entry) => entry.style.left === `${x}px` && entry.style.top === `${y}px`)!
}
const words = (shown: HTMLElement) => {
  const element = shown.cloneNode(true) as HTMLElement
  element.querySelectorAll('[hidden]').forEach((hidden) => hidden.remove())
  const lines = [...element.querySelectorAll('.pb > *')].map((line) => line.textContent)
  return lines.length > 0 ? lines.join('\n') : element.textContent
}
const plot = (id: string) => drawn(id).querySelector('path')!.getAttribute('d') ?? ''
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** Opens a design whose board starts with these readings, and lets the first poll in. */
const openLive = async (widgets: Placed[], l: PhoneLiveValue[] = [], f: number[] | null = null) => {
  page = open(widgets, 360, 640, undefined, false, l)
  page.board.f = f
  await advance(1000)
}
/** The rest between a poll's answer and the next poll. */
async function gapBetweenPolls(widgets: Placed[], { replyMs = 0 } = {}) {
  page = open(widgets)
  page.board.replyMs = replyMs
  await advance(8000)
  const [before, after] = pollRequests().slice(1)
  return after.at - before.answered!
}
const maxInFlight = () => Math.max(...pollRequests().map((request) => (
  pollRequests().filter((other) => other.at <= request.at && (other.answered ?? Infinity) > request.at).length)))

describe('live readings', () => {
  it.each(PHONE_LIVE_VECTORS)('shows every row of the value table as the touch screen does: $name', async (row) => {
    const source: Placed['properties'] = row.item.type === 'Text' || row.item.type === 'Marquee' ? { source: 'title' } : {}
    const widget: Placed = { id: 'item', type: row.item.type, bounds: { x: 0, y: 0, width: 200, height: 120 }, properties: { ...row.properties, ...source } }
    await openLive([widget], [row.encoded], row.bars ?? null)
    expect(page.board.l).toHaveLength(1)
    expect(words(drawn('item'))).toBe(row.shown)
    // The reading after it is not mixed up with this one, and none is shown as none.
    const missing = PHONE_LIVE_VECTORS.find((entry) => entry.item.type === row.item.type && entry.name.endsWith('missing')
      && JSON.stringify(entry.properties) === JSON.stringify(row.properties))
    if (!missing) return
    page.board.l = [null]
    await advance(1000)
    expect(words(drawn('item'))).toBe(missing.shown)
    expect(page.errors).toEqual([])
  })

  it('writes live text as text', async () => {
    const evil = '<img src=x onerror=alert(1)></script>'
    await openLive([
      TITLE, { id: 'line', type: 'Marquee', properties: { source: 'title' } }, { id: 'pick', type: 'Pattern Browser', properties: {} },
    ], [evil, evil, [evil, 1, 2]])
    expect([words(drawn('title')), words(drawn('line')), words(drawn('pick'))]).toEqual([evil, evil, `${evil}\n1 of 2`])
    expect(page.document.images).toHaveLength(0)
  })

  it('fills a bar and an arc to the reading, held to the range', async () => {
    const range = { min: -10, max: 10 }
    await openLive([
      { id: 'bar', type: 'Progress', properties: range },
      { id: 'up', type: 'Value Meter', properties: { ...range, orientation: 'vertical', warningLow: -5, warningHigh: 5 } },
      { id: 'arc', type: 'Arc Gauge', bounds: { x: 0, y: 200, width: 120, height: 120 }, properties: range },
    ], [5, 5, 5])
    const fill = (id: string) => drawn(id).style.getPropertyValue('--p')
    const arc = () => Number.parseFloat(drawn('arc').querySelector('.dv')!.getAttribute('stroke-dasharray')!)
    const warns = () => drawn('up').classList.contains('al')
    expect([fill('bar'), fill('up'), arc(), warns()]).toEqual(['0.75', '0.75', 202.5, false])
    for (const [reading, place, warning] of [[5.1, 0.755, true], [-6, 0.2, true], [-5, 0.25, false], [900, 1, true], [null, 0, false]] as const) {
      page.board.l = [reading, reading, reading]
      await advance(250)
      expect(Number(fill('bar'))).toBeCloseTo(place, 6)
      expect(Number(fill('up'))).toBeCloseTo(place, 6)
      expect(arc()).toBeCloseTo(270 * place, 4)
      expect(warns()).toBe(warning)
    }
  })

  it('lights a Status Indicator and paints a swatch in the touch screen\'s ink', async () => {
    await openLive([{ id: 'lit', type: 'Status Indicator', properties: {} }, { id: 'paint', type: 'Colour Swatch', properties: {} }], [1, 0xffee00])
    const paint = () => drawn('paint').querySelector<HTMLElement>('.sq')!.style
    expect(drawn('lit').classList.contains('on')).toBe(true)
    expect([paint().background, paint().color]).toEqual(['rgb(255, 238, 0)', 'rgb(0, 0, 0)'])
    page.board.l = [0, 0x000010]
    await advance(250)
    expect(drawn('lit').classList.contains('on')).toBe(false)
    expect([paint().background, paint().color]).toEqual(['rgb(0, 0, 16)', 'rgb(255, 255, 255)'])
    page.board.l = [null, null]
    await advance(250)
    expect(paint().background).toBe('')
  })

  it('tells a screen reader the reading, without announcing each one', async () => {
    await openLive([
      GAUGE, { id: 'bar', type: 'Value Meter', label: 'Load', properties: { min: 0, max: 10, warningHigh: 8 } },
      { id: 'paint', type: 'Colour Swatch', label: 'Mood', properties: { showHex: false } },
      { id: 'hours', type: 'Numeric Readout', label: 'Hours', properties: {} }, CHART, SPECTRUM,
    ], [null, null, null, null])
    const meter = (id: string) => ['role', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']
      .map((name) => drawn(id).getAttribute(name))
    expect(meter('heat')).toEqual(['meter', 'Heat', '0', '200', '0', 'No reading'])
    Object.assign(page.board, { l: [230.5, 9, 0xff8800, 4] })
    await advance(250)
    expect(meter('heat')).toEqual(['meter', 'Heat', '0', '200', '200', '230.5 C'])
    expect(meter('bar')).toEqual(['meter', 'Load', '0', '10', '9', '9, warning'])
    expect(drawn('paint').getAttribute('aria-label')).toBe('Mood #FF8800')
    expect([drawn('hours').getAttribute('role'), drawn('hours').getAttribute('aria-label')]).toEqual(['group', 'Hours'])
    for (const id of ['trend', 'music']) {
      expect(drawn(id).getAttribute('role')).toBe('img')
      expect(drawn(id).querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    }
    expect(page.document.querySelectorAll('[aria-live],[role=status]')).toHaveLength(1)
  })

  it('names a reading in a reversed range, and a gauge\'s whole text when it is not drawn', async () => {
    await openLive([
      { id: 'bar', type: 'Progress', properties: { min: 10, max: 0 } },
      { ...GAUGE, properties: { ...GAUGE.properties, prefix: 'About ', showValue: false } },
    ], [7, 60])
    const now = () => ['aria-valuemin', 'aria-valuemax', 'aria-valuenow'].map((name) => drawn('bar').getAttribute(name))
    expect(now()).toEqual(['0', '10', '7'])
    page.board.l = [50, null]
    await advance(250)
    expect(now()).toEqual(['0', '10', '10'])
    page.board.l = [null, 60]
    await advance(250)
    expect(now()).toEqual(['0', '10', '0'])
    expect(words(drawn('heat'))).toBe('')
    expect(drawn('heat').getAttribute('aria-valuetext')).toBe('About 60.0 C')
  })

  it('leaves the status strip alone while it is already hidden', async () => {
    await openLive([GAUGE], [50])
    let writes = 0
    const observer = new page.dom.window.MutationObserver((records: MutationRecord[]) => { writes += records.length })
    observer.observe(strip(), { attributes: true })
    await advance(1000)
    expect(writes).toBe(0)
    page.board.gone = true
    await advance(250)
    expect([strip().hidden, writes]).toEqual([false, 1])
    page.board.gone = false
    await advance(1000)
    expect([strip().hidden, writes]).toEqual([true, 2])
  })

  it('touches only what changed, and nothing on another screen', async () => {
    await openLive(LIVE, [50, 'Ocean', 5, null, 50], [9, 9, 9, 9])
    const changes: Element[] = []
    const observer = new page.dom.window.MutationObserver((records: MutationRecord[]) => {
      changes.push(...records.map((record) => (record.target as Element).closest('.w')!))
    })
    observer.observe(page.document.getElementById('p')!, { subtree: true, childList: true, attributes: true, characterData: true })
    // The chart is read at its own interval, so its line is still filling.
    page.board.l = [50, 'Fire', 5, null, 90]
    await advance(120)
    expect(new Set(changes)).toEqual(new Set([drawn('title')]))
    expect(words(drawn('far'))).toBe('--- C')
    await tap('next')
    expect(words(drawn('far'))).toBe('90.0 C')
  })

  it('puts a Slider back that the browser moved after the page ended its drag', async () => {
    await openLive([LEVEL, GAUGE], [10])
    drag([40])
    hidePage()
    showPage()
    await settle()
    change('level', 'input', 95)
    await advance(250)
    expect([input('level').value, values('level').at(-1)]).toEqual(['40', 40])
  })

  it('takes the newer of two answers that arrive in the wrong order', async () => {
    await openLive([LEVEL, GAUGE], [10])
    holdReplies()
    await advance(250)
    const early = page.board.waiting[0]
    page.board.l = [60]
    drag([50])
    await page.board.waiting[1].answer()
    expect(words(drawn('heat'))).toBe('60.0 C')
    await early.answer()
    expect(words(drawn('heat'))).toBe('60.0 C')
  })

  it('eases a gauge between readings, unless the phone asks for less motion', async () => {
    await openLive([GAUGE, { id: 'bar', type: 'Progress', properties: {} }], [50, 0.5])
    const style = page.document.querySelector('style')!.textContent!
    const eased = /@media\(prefers-reduced-motion:no-preference\)\{(.*?)\}\}/.exec(style)![1]
    expect(eased).toContain('transition:')
    expect(style.replace(eased, '')).not.toContain('transition')
    const selectors = [...`${eased}}`.matchAll(/([^{}]+)\{[^}]*\}/g)].map(([, selector]) => selector).join(',')
    expect(drawn('heat').querySelector('.dv')!.matches(selectors)).toBe(true)
    expect(drawn('bar').querySelector('i')!.matches(selectors)).toBe(true)
  })

  it('eases only what moves, and the colour a bar warns with', async () => {
    await openLive([GAUGE, { id: 'bar', type: 'Progress', properties: {} }], [50, 0.5])
    const style = page.document.querySelector('style')!.textContent!
    const eased = [...style.matchAll(/([^{}]+)\{transition:([^}]+)\}/g)].map(([, selector, value]) => [selector, value])
    expect(eased).toEqual([
      ['.tr i', 'transform 250ms linear,background-color 250ms linear'],
      ['.ga .dv', 'stroke-dasharray 250ms linear'],
    ])
  })

  it('moves new text on from where the old had come to', async () => {
    const line: Placed = { id: 'line', type: 'Marquee', properties: { source: 'title', speed: 50 } }
    page = open([line, { ...TITLE, properties: { ...TITLE.properties, scroll: true } }])
    const { window } = page.dom
    const runs: { target: Element; from: string; to: string; duration: number; currentTime: number; cancelled: boolean }[] = []
    Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { get: () => 200 })
    Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', { get(this: HTMLElement) { return 10 * this.textContent!.length } })
    Object.assign(window, { matchMedia: () => ({ matches: false }) })
    Object.assign(window.Element.prototype, { animate(this: Element, [from, to]: { transform: string }[], { duration }: { duration: number }) {
      const run = { target: this, from: from.transform, to: to.transform, duration, currentTime: 0, cancelled: false }
      runs.push(run)
      return Object.assign(run, { cancel: () => { run.cancelled = true } })
    } })
    page.board.l = ['A'.repeat(10), 'short']
    await advance(1000)
    const marquee = drawn('line').querySelector('.q > span')!
    const first = runs.filter((run) => run.target === marquee).at(-1)!
    // Standing at the left edge, 200 px in at 50 px a second.
    expect(first).toMatchObject({ from: 'translateX(200px)', to: 'translateX(-100px)', duration: 6000, currentTime: 4000 })
    first.currentTime = 5000
    page.board.l = ['B'.repeat(20), 'C'.repeat(30)]
    await advance(250)
    expect(first.cancelled).toBe(true)
    expect(runs.filter((run) => run.target === marquee).at(-1)).toMatchObject({ to: 'translateX(-200px)', currentTime: 5000, cancelled: false })
    // Only the text that no longer fits goes round, with one hidden copy of it.
    const text = drawn('title').querySelector('.q > span')!
    expect(runs.filter((run) => run.target === text)).toHaveLength(1)
    expect(text.querySelectorAll('[aria-hidden=true]')).toHaveLength(1)
    page.board.l = ['B'.repeat(20), 'fits']
    await advance(250)
    expect(text.textContent).toBe('fits')
    const count = runs.length
    await advance(2000)
    expect(runs).toHaveLength(count)
  })
})

describe('polling for live readings', () => {
  const designs: Record<string, Placed[]> = {
    'Spectrum on this screen': [NEXT, SPECTRUM, BACK],
    'Spectrum on another screen': [NEXT, { ...SPECTRUM, ...second }, BACK],
    'gauge on this screen': [NEXT, GAUGE, BACK],
    'chart on another screen': [NEXT, { ...CHART, ...second }, BACK],
    'gauge on another screen': [NEXT, { ...GAUGE, ...second }, BACK],
    'controls only': DESIGN,
  }

  it.each([
    ['Spectrum on this screen', 100], ['Spectrum on another screen', 1000], ['gauge on this screen', 250],
    ['chart on another screen', 250], ['gauge on another screen', 1000], ['controls only', 1000],
  ])('polls at the pace of what it shows: %s, %i ms', async (design, wait) => {
    expect(await gapBetweenPolls(designs[design])).toBe(wait)
  })

  it('gives a slow board three reply times of rest and never overlaps', async () => {
    expect(await gapBetweenPolls(designs['gauge on this screen'], { replyMs: 400 })).toBe(1200)
    expect(maxInFlight()).toBe(1)
  })

  it('stops while hidden, resumes at once and waits 1000 ms after a failure', async () => {
    await openLive([SPECTRUM], [null], [1, 2, 3, 4])
    hidePage()
    let before = polls()
    await advance(5000)
    expect(polls()).toBe(before)
    holdReplies()
    showPage()
    expect(polls()).toBe(++before)
    await reply(false)
    await advance(999)
    expect(polls()).toBe(before)
    await advance(1)
    expect(polls()).toBe(before + 1)
  })

  it('asks for the Spectrum only while one is on screen', async () => {
    await openLive([NEXT, { ...SPECTRUM, ...second }, BACK], [null], [0, 64, 128, 255])
    expect(pollRequests().every((request) => request.url === '/s')).toBe(true)
    expect(plot('music')).toBe('')
    await tap('next')
    const from = polls()
    await advance(100)
    expect(pollRequests().slice(from).map((request) => request.url)).toEqual(['/s?f=1'])
    expect(plot('music')).toBe('M0.1 255v-0h.8V255zM1.1 255v-64h.8V255zM2.1 255v-128h.8V255zM3.1 255v-255h.8V255z')
    page.board.f = null
    await advance(100)
    expect(plot('music')).toBe('')
    await tap('back')
    const after = polls()
    await advance(1000)
    expect(pollRequests().slice(after).map((request) => request.url)).toEqual(['/s'])
  })

  it('does not put the next try off when the screen changes while the board is gone', async () => {
    await openLive([NEXT, { ...GAUGE, ...second }, BACK], [50])
    page.board.gone = true
    await advance(1000)
    page.board.gone = false
    const before = polls()
    await advance(900)
    await tap('next')
    expect([strip().hidden, polls()]).toEqual([false, before])
    await advance(100)
    expect([strip().hidden, polls()]).toEqual([true, before + 1])
  })

  it('shows no old bars on the way back to a Spectrum', async () => {
    await openLive([NEXT, SPECTRUM, BACK], [null], [9, 9, 9, 9])
    expect(plot('music')).toContain('v-9h')
    await tap('next')
    await advance(3000)
    holdReplies()
    page.board.f = [200, 200, 200, 200]
    await tap('back')
    expect(plot('music')).toBe('')
    await replyAll()
    await advance(1000)
    expect(plot('music')).toContain('v-200h')
  })

  it('starves neither a drag nor the Spectrum of the other', async () => {
    page = open([LEVEL, SPECTRUM])
    Object.assign(page.board, { f: [1, 2, 3, 4], replyMs: 20 })
    await advance(1000)
    const before = { polls: polls(), sets: sent().length }
    fire(input('level'), 'pointerdown')
    for (let step = 1; step <= 100; step++) {
      change('level', 'input', step)
      await advance(20)
    }
    drop(110)
    await advance(200)
    // Two seconds: a poll every 120 ms, a change with every answer.
    expect(polls() - before.polls).toBeGreaterThanOrEqual(15)
    expect(sent().length - before.sets).toBeGreaterThanOrEqual(80)
    expect(values('level').at(-1)).toBe(110)
    expect(maxInFlight()).toBe(1)
  })

  it('asks in Phone preview at the same pace', async () => {
    page = open([NEXT, SPECTRUM, BACK], 360, 640, 'about:srcdoc')
    const { window } = page.dom
    const asked: unknown[] = []
    window.addEventListener('message', (event: MessageEvent) => { if (event.data.op === 'get') asked.push(event.data) })
    await advance(305)
    expect(asked).toHaveLength(4)
    expect(asked.at(-1)).toEqual({ fls: 'wr', op: 'get', f: 1 })
    const answer = (v: PhoneState) => window.dispatchEvent(new window.MessageEvent('message', { data: { fls: 'wr', v }, source: window.parent }))
    answer({ r: page.own, c: [], l: [null], f: [255, 0, 0, 0] })
    expect(plot('music')).toContain('v-255h')
    // An answer to a change says nothing about the Spectrum.
    answer({ r: page.own, c: [], l: [null] })
    expect(plot('music')).toContain('v-255h')
  })
})

describe('a chart on the page', () => {
  const lines = () => plot('trend').split('M').slice(1)
  const points = () => plot('trend').split(/[ML]/).slice(1)

  it('reads at its own interval, at most the points it shows, the newest on the right', async () => {
    page = open([CHART], 360, 640, undefined, false, [5])
    await advance(1100)
    expect(points()).toEqual(['5 0.5000', '6 0.5000', '7 0.5000'])
    page.board.l = [10]
    await advance(10_000)
    const shown = displayChartPoints(page.root.widgets[0])
    expect(points()).toEqual(Array.from({ length: shown }, (_, at) => `${at} 0.0000`))
  })

  it('keeps chart history through a screen change and leaves a gap while offline', async () => {
    page = open([NEXT, CHART, BACK], 360, 640, undefined, false, [5])
    await advance(700)
    await tap('next')
    await advance(1000)
    await tap('back')
    expect(points()).toHaveLength(4)
    page.board.gone = true
    await advance(1000)
    page.board.gone = false
    await advance(1200)
    expect(lines()).toHaveLength(2)
    expect(points().length).toBeLessThan(displayChartPoints(page.root.widgets.find((widget) => widget.id === 'trend')!))
  })

  it('leaves a gap for the time the phone was locked', async () => {
    await openLive([CHART], [5])
    hidePage()
    await advance(1500)
    showPage()
    await advance(600)
    expect(lines()).toHaveLength(2)
    hidePage()
    await advance(3_600_000)
    showPage()
    await advance(600)
    expect(points()).toHaveLength(1)
  })

  it('plots nothing without a range, as the touch screen does', async () => {
    const flat = { ...CHART, properties: { ...CHART.properties, min: 10, max: 10 } }
    await openLive([flat, { ...flat, id: 'columns', bounds: { x: 0, y: 420, width: 200, height: 80 }, properties: { ...flat.properties, max: 0, style: 'bar' } }], [5, 5])
    expect(displayChartUnit(5, 10, 10)).toBeNull()
    expect([plot('trend'), plot('columns')]).toEqual(['', ''])
  })

  it('leaves no timer running while the page is hidden', async () => {
    const others = vi.getTimerCount()
    await openLive([CHART], [5])
    hidePage()
    await settle()
    expect(vi.getTimerCount()).toBe(others)
    showPage()
    await advance(1100)
    page.board.l = [10]
    await advance(1100)
    expect(points().at(-1)).toBe('7 0.0000')
  })

  describe('on its time grid while the phone sleeps', () => {
    const slow = { ...CHART, properties: { ...CHART.properties, interval: 60 } }
    const sleep = async (ms: number) => { hidePage(); await advance(ms); showPage() }
    /** Opens the chart, its first reading taken at once, at 0 s. */
    const start = async (widget: Placed) => {
      page = open([widget], 360, 640, undefined, false, [5])
      await settle()
      expect(points()).toEqual(['7 0.5000'])
    }

    it('samples a slow chart on time however often the page is hidden', async () => {
      await start(slow)
      for (let second = 0; second < 55; second += 5) { await advance(4000); await sleep(1000) }
      await advance(4999)
      expect(points()).toHaveLength(1)
      await advance(1)
      expect(points()).toHaveLength(2)
      for (let second = 60; second < 115; second += 5) { await advance(4000); await sleep(1000) }
      await advance(4999)
      expect(points()).toHaveLength(2)
      await advance(1)
      expect(points()).toEqual(['5 0.5000', '6 0.5000', '7 0.5000'])
      expect(lines()).toHaveLength(1)
    })

    it('leaves one gap for each reading missed, and goes on where the next was due', async () => {
      await start(slow)
      await advance(20_000)
      // Asleep from 20 s to 210 s: 60, 120 and 180 s are missed.
      await sleep(190_000)
      await settle()
      expect(points()).toEqual(['4 0.5000'])
      await advance(29_999)
      expect(points()).toEqual(['4 0.5000'])
      await advance(1)
      expect(points()).toEqual(['3 0.5000', '7 0.5000'])
    })

    it('keeps the pace of a fast chart, with one timer after many rounds', async () => {
      await start(CHART)
      const timers = vi.getTimerCount()
      await advance(200)
      for (let round = 0; round < 20; round++) await sleep(0)
      await settle()
      expect(vi.getTimerCount()).toBe(timers)
      await advance(299)
      expect(points()).toHaveLength(1)
      await advance(1)
      expect(points()).toHaveLength(2)
      await advance(1000)
      expect(points()).toHaveLength(4)
    })
  })

  it('draws no reading as a gap, and bars when asked for them', async () => {
    await openLive([{ ...CHART, properties: { ...CHART.properties, style: 'bar' } }], [2.5])
    page.board.l = [null]
    await advance(1000)
    page.board.l = [10]
    await advance(700)
    expect(plot('trend')).toMatch(/^(M\d\.1 1v-0\.2500h\.8V1z)+M\d\.1 1v-1\.0000h\.8V1z(M7\.1 1v-1\.0000h\.8V1z)?$/)
  })
})

it('runs every part without an error, moving text included', async () => {
  page = open([
    ...DESIGN,
    { id: 'hue', type: 'Colour Picker' },
    { id: 'tall', type: 'Slider', bounds: { x: 0, y: 0, width: 96, height: 200 }, properties: { orientation: 'vertical' } },
    { id: 'text', type: 'Text', properties: { text: 'Long', scroll: true } },
    { id: 'line', type: 'Marquee', properties: { text: 'Hello', speed: 50 } },
  ])
  await tap('next')
  change('hue', 'input', 90)
  await settle()
  expect(page.errors).toEqual([])
  expect(values('hue')).toEqual([90])
})
