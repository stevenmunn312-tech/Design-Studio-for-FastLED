import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
// @ts-expect-error jsdom ships no type declarations; vitest already depends on it.
import { JSDOM, VirtualConsole } from 'jsdom'
import { normalizeDisplayDocument, type DisplayWidget } from '../../displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../displays/phoneDocument'
import { logTravelValue, RANGE_TRAVEL_STEPS } from '../../rangeScale'
import { dialValueFromDrag } from '../../../components/DisplayEditor/displayRunPreview'
import type { PhoneState } from '../phonePage/phonePageHtml'
import { webRemoteStartState } from '../webRemote'
import { webRemotePageHtml } from '../webRemotePage'

/*
 * A designed page at work, in a browser with a board it can lose. The board
 * takes a change when it arrives and answers at once, unless `holdReplies`.
 */

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>

interface Request {
  url: string
  body: string | null
  keepalive: boolean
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

function open(widgets: Placed[] = DESIGN, width = 360, height = 640, url = 'http://board.local/', hidden = false) {
  const base = createPhoneDocument('page', [])
  const document = normalizeDisplayDocument({
    ...base,
    screens: [{ id: 'main', name: 'Main' }, { id: 'second', name: 'Second' }],
    widgets: widgets.map((widget, index) => ({
      label: widget.id, properties: {}, bounds: { x: 0, y: 56 * (index % 10), width: 200, height: 48 }, ...widget,
    })),
  })!
  const controls = phoneDocumentControls(document)
  const html = webRemotePageHtml('R', controls, { document, art: {} })
  const own = /data-r="(\w+)"/.exec(html)![1]
  const board = {
    r: own,
    c: controls.map((control) => Number(webRemoteStartState(control)) || webRemoteStartState(control)) as PhoneState['c'],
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
          const reply = JSON.stringify({ r: board.r, c: board.c })
          const request: Request = {
            url: target,
            body: init.body ?? null,
            keepalive: init.keepalive === true,
            answer: async (ok = took) => {
              board.waiting = board.waiting.filter((entry) => entry !== request)
              if (ok) resolve({ ok: true, json: async () => JSON.parse(reply) })
              else reject(new Error('gone'))
              await settle()
            },
          }
          init.signal.addEventListener('abort', () => reject(new Error('aborted')))
          board.requests.push(request)
          if (board.held) board.waiting.push(request)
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
const polls = () => page.board.requests.filter((request) => request.url === '/s').length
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

  it('waits 3 seconds at most for a slow board', async () => {
    holdReplies()
    await vi.advanceTimersByTimeAsync(1000)
    const before = polls()
    await vi.advanceTimersByTimeAsync(4000)
    await reply()
    await vi.advanceTimersByTimeAsync(2900)
    expect(polls()).toBe(before)
    await vi.advanceTimersByTimeAsync(200)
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
