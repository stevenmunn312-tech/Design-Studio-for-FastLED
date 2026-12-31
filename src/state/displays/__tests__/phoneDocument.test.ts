import { describe, expect, it } from 'vitest'
import {
  MAX_WEB_REMOTE_CONTROLS,
  normalizeWebRemoteControls,
  parseWebRemotePortId,
  WEB_REMOTE_CONTROL_TYPES,
  webRemotePortId,
} from '../../peripherals/webRemote'
import {
  DISPLAY_DOCUMENT_SCHEMA_VERSION,
  DISPLAY_WIDGET_TYPES,
  normalizeDisplayDocument,
  type DisplayDocument,
} from '../displayDocument'
import {
  appendPhoneControl,
  createPhoneDocument,
  isPhoneDocument,
  patchPhoneControl,
  PHONE_CANVAS,
  phoneControlRefusal,
  phoneDocumentControls,
  phoneWidgetGroup,
  resizePhoneDocument,
} from '../phoneDocument'
import { webRemotePageHtml } from '../../peripherals/webRemotePage'

const panelDocument = {
  schemaVersion: DISPLAY_DOCUMENT_SCHEMA_VERSION,
  displayId: 'panel',
  designSize: { width: 320, height: 240 },
  widgets: [{ id: 'title', type: 'Text', label: 'L'.repeat(60), properties: { text: 't'.repeat(150) } }],
}

function phone(widgets: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: DISPLAY_DOCUMENT_SCHEMA_VERSION,
    displayId: 'r1',
    surface: 'phone',
    designSize: { width: 360, height: 640 },
    gridSize: 8,
    widgets,
    ...overrides,
  }
}

const slider = (id: string, label = id) => ({ id, type: 'Slider', label, properties: {} })
const phoneWith = (ids: string[]) => phone(ids.map((id) => slider(id)))
const phoneWithSliders = (count: number, label: string) =>
  phone(Array.from({ length: count }, (_, index) => slider(`s${index}`, label)))

const read = (value: unknown) => normalizeDisplayDocument(value)!
const ids = (document: DisplayDocument) => document.widgets.map((widget) => widget.id)

/** Every control type, with properties a load has to clamp, cut or drop. */
const everyControl = WEB_REMOTE_CONTROL_TYPES.map((type) => ({
  id: `My ${type}`,
  type,
  label: `  ${type} ${'x'.repeat(60)}`,
  properties: {
    min: -2, max: 5, step: 0.5, initial: type === 'Toggle' ? true : 3, scale: 'linear',
    text: 't'.repeat(200), placeholder: 'p'.repeat(50), maxLength: 500, options: 'o, '.repeat(60),
    offLabel: 'No', onLabel: 'Yes', saturation: 4, brightness: 0.5, orientation: 'vertical', fontSize: 20,
  },
}))

describe('phone surface documents', () => {
  it('creates an unplaced widget per control and projects the same controls back', () => {
    const controls = normalizeWebRemoteControls([
      { id: 'level', type: 'Slider', label: 'Level', properties: { min: 0, max: 5, step: 1, initial: 3 } },
      { id: 'on', type: 'Toggle', label: 'On', properties: { initial: true } },
      { id: 'spin', type: 'Dial', label: 'Spin' }])
    const document = normalizeDisplayDocument(createPhoneDocument('r1', controls))!
    expect(document).toMatchObject({ surface: 'phone', gridSize: 8, designSize: { width: 360, height: 640 } })
    expect(document.widgets.every((widget) => widget.bounds === undefined)).toBe(true)
    expect(phoneDocumentControls(document)).toEqual(controls)
    expect(isPhoneDocument(document)).toBe(true)
  })

  it('leaves a panel document exactly as it was', () => {
    const panel = normalizeDisplayDocument(panelDocument)!
    expect(panel).not.toHaveProperty('surface')
    expect(panel.widgets[0].label).toHaveLength(60)
    expect(panel.widgets[0].properties.text).toHaveLength(150)
    expect(isPhoneDocument(panel)).toBe(false)
    expect(isPhoneDocument(null)).toBe(false)
    expect(DISPLAY_DOCUMENT_SCHEMA_VERSION).toBe(1)
  })

  it('drops any surface but phone', () => {
    expect(read({ ...panelDocument, surface: 'tablet' })).not.toHaveProperty('surface')
  })

  it('keeps both controls when port-safe ids collide, and the first keeps its id', () => {
    const result = phoneDocumentControls(normalizeDisplayDocument(phoneWith(['slider1', 'Slider 1']))!).map((c) => c.id)
    expect(result).toEqual(['slider1', 'slider1-2'])
    expect(ids(read(phoneWith(['Slider 1', 'slider1'])))).toEqual(['slider1', 'slider1-2'])
  })

  it('holds 32 controls, 40-character labels, 120-character text and 1024 px', () => {
    const big = normalizeDisplayDocument(phoneWithSliders(40, 'x'.repeat(90)))!
    expect(phoneDocumentControls(big)).toHaveLength(32)
    expect(phoneDocumentControls(big)[0].label).toHaveLength(40)
    expect(resizePhoneDocument(big, 5000).designSize.height).toBe(1024)
    const text = read(phone([{ id: 'a', type: 'Text', label: 'y'.repeat(90), properties: { text: 'z'.repeat(150) } }]))
    expect(text.widgets[0].label).toHaveLength(40)
    expect(text.widgets[0].properties.text).toHaveLength(120)
  })

  it('keeps the first 32 controls and every other widget around them', () => {
    const widgets: unknown[] = Array.from({ length: 34 }, (_, index) => slider(`s${index}`))
    widgets.splice(10, 0, { id: 'heading', type: 'Text', label: 'Heading', properties: {} })
    widgets.push({ id: 'after', type: 'Text', label: 'After', properties: {} })
    const document = read(phone(widgets))
    expect(phoneDocumentControls(document).map((control) => control.id))
      .toEqual(Array.from({ length: MAX_WEB_REMOTE_CONTROLS }, (_, index) => `s${index}`))
    expect(ids(document)).toContain('heading')
    expect(ids(document).at(-1)).toBe('after')
  })

  it('projects every control type as the node list would read it, and stays there', () => {
    const document = read(phone(everyControl))
    expect(phoneDocumentControls(document)).toEqual(normalizeWebRemoteControls(everyControl))
    expect(read(document)).toEqual(document)
    expect(normalizeWebRemoteControls(phoneDocumentControls(document))).toEqual(phoneDocumentControls(document))
  })

  it('stays put when cutting an id to 32 characters leaves a hyphen at its end', () => {
    const document = read(phoneWith([`${'a'.repeat(31)}-b`]))
    expect(ids(document)).toEqual(['a'.repeat(31)])
    expect(read(document)).toEqual(document)
  })

  it('gives a Container with no saved id no children it did not have', () => {
    for (const id of [undefined, 7, '']) {
      const box = { id, type: 'Container', label: '', properties: {}, bounds: { x: 0, y: 0, width: 200, height: 120 } }
      const loose = { ...slider('loose'), bounds: { x: 8, y: 8, width: 120, height: 48 } }
      const empty = { ...slider('empty'), parentId: '', bounds: { x: 8, y: 64, width: 120, height: 48 } }
      const document = read(phone([box, loose, empty]))
      expect(document.widgets).toHaveLength(3)
      for (const widget of document.widgets) expect(widget).not.toHaveProperty('parentId')
    }
  })

  it.each([32, 40])('keeps colliding %i-character ids short enough to be ports', (length) => {
    const long = 'a'.repeat(length)
    const saved = [slider(long), slider(long), slider(`${long}!`)]
    const expected = ['a'.repeat(32), `${'a'.repeat(30)}-2`, `${'a'.repeat(30)}-3`]
    const list = normalizeWebRemoteControls(saved)
    expect(list.map((control) => control.id)).toEqual(expected)
    expect(normalizeWebRemoteControls(list)).toEqual(list)
    const document = read(phone(saved))
    expect(ids(document)).toEqual(expected)
    expect(phoneDocumentControls(document)).toEqual(list)
    expect(read(document)).toEqual(document)
    for (const id of expected) expect(parseWebRemotePortId(webRemotePortId(id))).toBe(id)
  })

  it('cuts no hyphen into the end of a shortened stem', () => {
    const long = `${'a'.repeat(29)}-bb`
    expect(normalizeWebRemoteControls([slider(long), slider(long)])[1].id).toBe(`${'a'.repeat(29)}-2`)
  })

  it('keeps short colliding ids as they were', () => {
    const stem = 'a'.repeat(30)
    expect(normalizeWebRemoteControls([slider(stem), slider(stem)]).map((c) => c.id)).toEqual([stem, `${stem}-2`])
  })

  it('keeps long colliding ids on their own widgets when a Container reorders them', () => {
    const long = 'a'.repeat(32)
    const bounds = { x: 8, y: 8, width: 120, height: 48 }
    const box = { id: 'box', type: 'Container', label: '', properties: {}, bounds: { x: 0, y: 0, width: 200, height: 120 } }
    const inside = { ...slider(long, 'Inside'), parentId: 'box', bounds }
    const document = read(phone([inside, slider(long, 'Loose'), box]))
    expect(document.widgets.map((widget) => widget.label)).toEqual(['Loose', '', 'Inside'])
    const byLabel = (value: DisplayDocument) => Object.fromEntries(value.widgets.map((w) => [w.label, w.id]))
    expect(byLabel(document)).toEqual({ Inside: long, Loose: `${'a'.repeat(30)}-2`, '': 'box' })
    expect(read(document)).toEqual(document)
  })

  it('holds an imported page to the phone canvas', () => {
    const size = (width: unknown, height: unknown, widgets: unknown[] = []) => (
      read(phone(widgets, { designSize: { width, height }, gridSize: 3 })))
    expect(size(1024, 1)).toMatchObject({ designSize: { width: 360, height: 640 }, gridSize: 8 })
    expect(size(1, 5000).designSize).toEqual({ width: 360, height: 1024 })
    expect(size(360, 'tall').designSize.height).toBe(640)
    for (const height of [803.6, 804, 805, 1019.9]) {
      expect(size(360, height).designSize.height)
        .toBe(resizePhoneDocument(size(360, 640), height).designSize.height)
    }
    const wide = size(1024, 100, [{ ...slider('s'), bounds: { x: 900, y: 900, width: 500, height: 500 } }])
    expect(wide.widgets[0].bounds).toEqual({ x: 359, y: 639, width: 1, height: 1 })
    expect(read({ ...panelDocument, designSize: { width: 1024, height: 1 }, gridSize: 3 }))
      .toMatchObject({ designSize: { width: 1024, height: 1 }, gridSize: 3 })
  })

  it('keeps screen-only properties on the widget and out of the control', () => {
    const document = read(phone([{ id: 'v', type: 'Slider', label: 'V', properties: { orientation: 'vertical' } }]))
    expect(document.widgets[0].properties.orientation).toBe('vertical')
    expect(phoneDocumentControls(document)[0].properties).not.toHaveProperty('orientation')
  })

  it('moves a renamed Container\'s children to its new id', () => {
    const box = { id: 'My Box', type: 'Container', label: '', properties: {}, bounds: { x: 0, y: 0, width: 200, height: 120 } }
    const child = { ...slider('Level'), parentId: 'My Box', bounds: { x: 8, y: 8, width: 120, height: 48 } }
    const stray = { ...slider('stray'), parentId: 'mybox', bounds: { x: 8, y: 64, width: 120, height: 48 } }
    const document = read(phone([box, child, stray]))
    expect(ids(document)).toEqual(['mybox', 'level', 'stray'])
    expect(document.widgets[1].parentId).toBe('mybox')
    expect(document.widgets[2]).not.toHaveProperty('parentId')
  })
})

describe('phone control edits', () => {
  const start = () => read(createPhoneDocument('r1', []))

  it('appends an unplaced control with the list\'s defaults', () => {
    const { document, added } = appendPhoneControl(start(), 'Slider')
    expect(added).toMatchObject({ id: 'slider', type: 'Slider', label: 'Slider 1' })
    expect(phoneDocumentControls(document)).toEqual([added])
    expect(document.widgets[0].bounds).toBeUndefined()
    const toggle = appendPhoneControl(document, 'Toggle', 'Lamp', { initial: true })
    expect(toggle.added).toEqual({ id: 'toggle', type: 'Toggle', label: 'Lamp', properties: { initial: true } })
  })

  it('takes an id no other widget on the page has', () => {
    const document = read(phone([{ id: 'text', type: 'Text', label: 'Heading', properties: {} }]))
    const next = appendPhoneControl(document, 'Text Entry')
    expect(next.added?.id).toBe('text-2')
    expect(ids(next.document)).toEqual(['text', 'text-2'])
  })

  it('refuses a 33rd control and a 65th widget', () => {
    const full = read(phoneWithSliders(32, 'S'))
    expect(appendPhoneControl(full, 'Button')).toEqual({ document: full, added: null })
    const crowded = read(phone(Array.from({ length: 64 }, (_, index) => (
      { id: `t${index}`, type: 'Text', label: '', properties: {} }))))
    expect(appendPhoneControl(crowded, 'Button')).toEqual({ document: crowded, added: null })
  })

  it('patches one control by the list\'s rules', () => {
    const { document } = appendPhoneControl(start(), 'Toggle')
    const patched = patchPhoneControl(document, 'toggle', { label: 'n'.repeat(60), properties: { initial: true } })
    expect(phoneDocumentControls(patched)[0]).toMatchObject({ id: 'toggle', properties: { initial: true } })
    expect(phoneDocumentControls(patched)[0].label).toHaveLength(40)
    expect(phoneDocumentControls(patchPhoneControl(patched, 'toggle', { label: '' }))[0].label).toBe('Toggle 1')
    expect(patchPhoneControl(document, 'missing', { label: 'x' })).toBe(document)
  })

  it('resizes in 8 px steps and never cuts a placed widget', () => {
    const document = start()
    expect(resizePhoneDocument(document, 805).designSize.height).toBe(808)
    expect(resizePhoneDocument(document, 100).designSize.height).toBe(PHONE_CANVAS.height)
    expect(resizePhoneDocument(document, Number.NaN)).toBe(document)
    const low = read(phone([{ ...slider('s'), bounds: { x: 0, y: 700, width: 120, height: 50 } }], {
      designSize: { width: 360, height: 1024 },
    }))
    expect(resizePhoneDocument(low, 640).designSize.height).toBe(752)
  })
})

describe('the widgets a phone page offers', () => {
  it('puts every widget type in one group', () => {
    const inGroup = (group: string) => DISPLAY_WIDGET_TYPES.filter((type) => phoneWidgetGroup(type) === group)
    expect(inGroup('Controls').sort()).toEqual([...WEB_REMOTE_CONTROL_TYPES].sort())
    expect(inGroup('Layout').sort()).toEqual(['Container', 'Image/Icon', 'Marquee', 'Text'])
    expect(inGroup('Live items')).toHaveLength(10)
  })

  it('refuses controls past 32 and says how many fit', () => {
    const page = (count: number) => createPhoneDocument('r1', Array.from({ length: count }, (_, index) => (
      { id: `b${index}`, type: 'Button', label: `B${index}`, properties: {} })))
    const buttons = (count: number) => Array.from({ length: count }, () => ({ type: 'Button' as const }))
    expect(phoneControlRefusal(page(30), buttons(2))).toBeNull()
    expect(phoneControlRefusal(page(30), buttons(3))).toMatch(/32 controls.*2 more, not 3/)
    expect(phoneControlRefusal(page(32), buttons(1))).toContain('32 controls')
    expect(phoneControlRefusal(page(32), [{ type: 'Container' }])).toBeNull()
  })
})

describe('control characters in a damaged or hand-edited design', () => {
  // NUL, start of heading, backspace, vertical tab, form feed, escape, unit separator.
  const JUNK = '\u0000\u0001\u0008\u000b\u000c\u001b\u001f'
  const dirty = (words: string) => `${JUNK}${[...words].join(JUNK)}${JUNK}`
  const widgets = (text: (words: string) => string) => [
    { id: 'words', type: 'Text', label: text('Heading'), screenId: 'main',
      bounds: { x: 0, y: 0, width: 200, height: 40 }, properties: { text: text('two\tparts\r\nlines') } },
    { id: 'bare', type: 'Marquee', label: text('Bare'), screenId: 'main',
      bounds: { x: 0, y: 48, width: 200, height: 40 }, properties: {} },
    // A phone control's label has its own rule, which leaves spaces, so it is clean here.
    { id: 'pick', type: 'Choice Strip', label: 'Pick', screenId: 'main',
      bounds: { x: 0, y: 96, width: 200, height: 56 }, properties: { options: text('One, Two') } },
  ]
  const saved = (text: (words: string) => string, surface: 'phone' | undefined) => ({
    ...phone(widgets(text), { screens: [{ id: 'main', name: text('Home') }] }), surface,
  })

  it.each([['a phone page', 'phone' as const], ['a touch screen', undefined]])(
    'are cut from the words of %s, keeping tabs and line breaks', (_what, surface) => {
      const document = read(saved(dirty, surface))
      expect(document).toEqual(read(saved((words) => words, surface)))
      expect(document.widgets[0].properties.text).toBe('two\tparts\r\nlines')
      expect(document.widgets[0].label).toBe('Heading')
      expect(document.screens[0].name).toBe('Home')
    })

  it('never reach the page the board serves', () => {
    const document = read(saved(dirty, 'phone'))
    const html = webRemotePageHtml(dirty('Title'), phoneDocumentControls(document), { document, art: {}, live: [] })
    expect([...html].filter((ch) => ch < ' ' && !'\t\r\n'.includes(ch))).toEqual([])
    expect(html).toContain('two\tparts')
  })
})
