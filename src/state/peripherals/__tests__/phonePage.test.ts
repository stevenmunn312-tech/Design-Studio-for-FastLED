import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error jsdom ships no type declarations; vitest already depends on it.
import { JSDOM } from 'jsdom'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayTheme, type DisplayWidget } from '../../displays/displayDocument'
import { DISPLAY_WIDGET_LIBRARY, displayGaugeGeometry, displayWidgetCaptionLayout } from '../../displays/displayRegistry'
import { displayAsset } from '../../displays/displayAssets'
import { displayWidgetTextTokens } from '../../displays/displayTheme'
import { createPhoneDocument, phoneDocumentControls } from '../../displays/phoneDocument'
import { phoneLiveItems, type PhoneLiveItem } from '../../displays/phoneLive'
import { webRemotePageRevision, type PhonePageArt } from '../phonePage/phonePageHtml'
import { webRemotePageHtml } from '../webRemotePage'

/*
 * A designed phone page as markup: what is on it, where, and that nothing an
 * author or an image file holds can become more than text or a picture.
 */

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

function design(widgets: Placed[], extra: { theme?: Partial<DisplayTheme>; screens?: DisplayDocument['screens'] } = {}): DisplayDocument {
  const base = createPhoneDocument('page', [])
  return normalizeDisplayDocument({
    ...base,
    ...(extra.screens ? { screens: extra.screens } : {}),
    theme: { ...base.theme, ...extra.theme },
    widgets: widgets.map((widget) => ({ label: widget.id, properties: {}, ...widget })),
  })!
}

const liveOf = (document: DisplayDocument, ...wired: string[]) => (
  phoneLiveItems(document, new Set(wired.map((id) => `widget:${id}:value`))))

function render(document: DisplayDocument, art: PhonePageArt = {}, title: unknown = 'Remote', live: (PhoneLiveItem | null)[] = liveOf(document)) {
  const html = webRemotePageHtml(title, phoneDocumentControls(document), { document, art, live })
  const page = new JSDOM(html).window.document as Document
  const control = (id: string) => (
    page.querySelector(`[data-i="${phoneDocumentControls(document).findIndex((entry) => entry.id === id)}"]`) as HTMLElement)
  return { html, page, control, script: page.querySelector('script')!.textContent!, style: page.querySelector('style')!.textContent! }
}

const box = (element: HTMLElement) => ['left', 'top', 'width', 'height']
  .map((side) => Number.parseFloat(element.style.getPropertyValue(side)))

const icon = 'icon:power'
const svgOf = (id: string) => readFileSync(`public/${displayAsset(id)!.file}`, 'utf8')

describe('a designed phone page', () => {
  it('is the list page without a design', () => {
    const controls = phoneDocumentControls(design([{ id: 'go', type: 'Button' }, { id: 'dial', type: 'Dial' }]))
    expect(webRemotePageHtml('T', controls, undefined)).toBe(webRemotePageHtml('T', controls))
    expect(webRemotePageHtml('T', controls)).toContain('<header>')
  })

  it('places every placed widget at its bounds and leaves unplaced ones out', () => {
    const types = [
      'Button', 'Toggle', 'Slider', 'Dial', 'Step Control', 'Choice Strip', 'Colour Picker', 'Text Entry',
      'Container', 'Image/Icon', 'Text', 'Marquee',
      'Numeric Readout', 'Timecode', 'Progress', 'Value Meter', 'Status Indicator', 'Colour Swatch', 'Pattern Browser',
      'Arc Gauge', 'Chart', 'Spectrum',
    ] as const
    expect(types).toHaveLength(Object.keys(DISPLAY_WIDGET_LIBRARY).length)
    const placed = types.map((type, index) => ({ id: `w${index}`, type, bounds: at(4 * index, 24 * index, 200 + index, 48 + index) }))
    const { page, control } = render(design([{ id: 'loose', type: 'Slider', label: 'Loose one' }, ...placed]))
    const drawn = [...page.querySelectorAll<HTMLElement>('.w')]
    expect(drawn.map(box)).toEqual(placed.map(({ bounds: { x, y, width, height } }) => [x, y, width, height]))
    expect(control('loose')).toBeNull()
    expect(page.body.textContent).not.toContain('Loose one')
    // An index counts every control, so the first placed one is 1.
    expect(drawn[0].dataset.i).toBe('1')
  })

  it('uses native controls', () => {
    const { control } = render(design([
      { id: 's', type: 'Slider', bounds: at(0, 0, 200, 48), properties: { min: 0, max: 10, step: 1, initial: 4 } },
      { id: 'x', type: 'Text Entry', bounds: at(0, 56, 200, 48) },
      { id: 'b', type: 'Button', bounds: at(0, 112, 200, 48) },
      { id: 't', type: 'Toggle', bounds: at(0, 168, 200, 48) },
      { id: 'd', type: 'Dial', bounds: at(0, 224, 120, 120), properties: { min: 0, max: 10, step: 1, initial: 4 } },
    ]))
    const slider = control('s').querySelector<HTMLInputElement>('input[type=range]')!
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['0', '10', '1', '4'])
    expect(control('x').querySelector('form > input')!.getAttribute('enterkeyhint')).toBe('send')
    expect(control('b').tagName).toBe('BUTTON')
    expect(control('t').tagName).toBe('BUTTON')
    const dial = control('d').querySelector('[role=slider]')!
    expect(['tabindex', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow'].map((name) => dial.getAttribute(name)))
      .toEqual(['0', '0', '10', '4'])
    expect(control('d').textContent).toBe('4')
  })

  it('names every control by its label, shown or not', () => {
    const types = ['Button', 'Toggle', 'Slider', 'Dial', 'Step Control', 'Choice Strip', 'Colour Picker', 'Text Entry'] as const
    const { control } = render(design(types.map((type, index) => ({
      id: `c${index}`, type, label: `Name ${index}`, bounds: at(0, index * 60, 200, 56), properties: { showLabel: index % 2 === 0 },
    }))))
    types.forEach((_, index) => {
      const element = control(`c${index}`)
      const named = element.hasAttribute('aria-label') ? element : element.querySelector('input,[role=slider]')!
      expect(named.getAttribute('aria-label')).toBe(`Name ${index}`)
    })
  })

  it('hides every screen but the first', () => {
    const { page } = render(design(
      [{ id: 'a', type: 'Button', bounds: at(0, 0, 96, 48) }, { id: 'b', type: 'Button', screenId: 'two', bounds: at(0, 0, 96, 48) }],
      { screens: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] },
    ))
    expect([...page.querySelectorAll('section')].map((screen) => [screen.getAttribute('aria-label'), screen.hidden, screen.querySelectorAll('.w').length]))
      .toEqual([['One', false, 1], ['Two', true, 1]])
  })

  it('escapes every authored string', () => {
    const evil = '</script><b>"\'&'
    const { html, page } = render(design([
      { id: 'b', type: 'Button', label: evil, bounds: at(0, 0, 96, 48), properties: { text: evil, showLabel: true } },
      { id: 't', type: 'Toggle', label: evil, bounds: at(0, 56, 96, 48), properties: { onLabel: evil, offLabel: evil } },
      { id: 'c', type: 'Choice Strip', label: evil, bounds: at(0, 112, 200, 48), properties: { options: `${evil}, ${evil}` } },
      { id: 'x', type: 'Text Entry', label: evil, bounds: at(0, 168, 200, 48), properties: { text: evil, placeholder: evil } },
      { id: 'k', type: 'Step Control', label: evil, bounds: at(0, 224, 200, 48) },
      { id: 'l', type: 'Text', label: evil, bounds: at(0, 280, 200, 48), properties: { text: evil } },
      { id: 'm', type: 'Marquee', label: evil, bounds: at(0, 336, 200, 48), properties: { text: evil } },
    ], { screens: [{ id: 'main', name: evil }] }), {}, evil)
    expect(html).not.toContain('<b>')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(page.title).toBe(evil)
    expect(page.querySelector('section')!.getAttribute('aria-label')).toBe(evil)
    expect(page.querySelector('.x')!.textContent).toBe(evil)
    expect(page.querySelector<HTMLInputElement>('input')!.value).toBe(evil)
  })

  it('lets no theme colour or property out of the style', () => {
    const document = design([{ id: 'l', type: 'Text', bounds: at(0, 0, 96, 48) }])
    document.theme.surfaceColor = '</style><b>'
    document.widgets[0].properties.color = 'red;background:url(//x)'
    const { html } = render(document)
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('//x')
  })

  it('embeds each image once and isolates it', () => {
    const hostile = `${svgOf(icon)}<!--"'\\\n)</style></script><b>é-->`
    const { html, page, style } = render(design([
      { id: 'i', type: 'Image/Icon', bounds: at(0, 0, 48, 48), properties: { assetId: icon } },
      { id: 'b', type: 'Button', bounds: at(0, 56, 96, 48), properties: { assetId: icon, presentation: 'icon' } },
      { id: 'gone', type: 'Button', bounds: at(0, 112, 96, 48), properties: { assetId: 'icon:add', presentation: 'icon', text: 'Still here' } },
      { id: 'loose', type: 'Button', properties: { assetId: 'icon:add', presentation: 'icon' } },
    ]), { [icon]: hostile, 'icon:beat': '<svg id="unused"/>' })
    expect(html.match(/data:image\/svg\+xml/g)).toHaveLength(1)
    const uri = /--a0:url\("([^"]*)"\)/.exec(style)![1]
    expect(decodeURIComponent(uri.slice('data:image/svg+xml,'.length))).toBe(hostile)
    expect(uri).not.toMatch(/["'<>\\\n#]/)
    expect(page.querySelectorAll('svg, b')).toHaveLength(0)
    expect(page.querySelectorAll('style')).toHaveLength(1)
    expect([...page.querySelectorAll<HTMLElement>('.i')].map((part) => part.getAttribute('style')))
      .toEqual(['background-image:var(--a0)', 'background-image:var(--a0)'])
    // A key whose art is missing is not left blank.
    expect(page.body.textContent).toContain('Still here')
  })

  it.each(['Button', 'Toggle'] as const)('fills an icon-only %s with its icon', (type) => {
    const { page } = render(design([
      { id: 'k', type, bounds: at(0, 0, 96, 96), properties: { assetId: icon, presentation: 'icon' } },
    ]), { [icon]: svgOf(icon) })
    const drawn = page.defaultView!.getComputedStyle(page.querySelector('.i')!)
    // An inline box takes no size.
    expect([drawn.display, drawn.width, drawn.height]).toEqual(['block', '100%', '100%'])
  })

  it('tints an icon through a mask', () => {
    const { html, page, style } = render(design([
      { id: 'i', type: 'Image/Icon', bounds: at(0, 0, 48, 48), properties: { assetId: icon, tint: true, tintColor: '#12ab34' } },
    ]), { [icon]: svgOf(icon) })
    const mask = page.querySelector('.k')!
    expect(mask.getAttribute('style')).toBe('-webkit-mask-image:var(--a0);mask-image:var(--a0);background:#12ab34')
    expect(mask.getAttribute('aria-label')).toBe('Power')
    expect(style).toContain('mask-size:contain')
    expect(html.match(/data:image/g)).toHaveLength(1)
  })

  it('covers the canvas with the background and fills around it with the theme colour', () => {
    const id = 'background:02-cyber-cyan:240x320'
    expect(displayAsset(id)).toBeDefined()
    const { style } = render(design([], { theme: { background: { kind: 'image', assetId: id }, surfaceColor: '#102030' } }), { [id]: '<svg/>' })
    expect(style).toContain('background:#102030 var(--a0) center/cover no-repeat')
    expect(style).toMatch(/body\{[^}]*background:#102030;/)
  })

  it('ends long text in dots', () => {
    const { page, style } = render(design([
      { id: 'l', type: 'Text', bounds: at(0, 0, 96, 48), properties: { text: 'x'.repeat(120), wrap: false } },
      { id: 'b', type: 'Button', bounds: at(0, 56, 96, 48), properties: { text: 'x'.repeat(120), showLabel: true } },
      { id: 'c', type: 'Choice Strip', bounds: at(0, 112, 200, 48), properties: { options: 'Long one, Two' } },
    ]))
    const rule = /([^}]*)\{[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/.exec(style)![1]
    for (const selector of ['.x', '.b .e', '.t', '.o']) {
      expect([...page.querySelectorAll(selector)].every((element) => element.matches(rule))).toBe(true)
      expect(page.querySelector(selector)).not.toBeNull()
    }
  })

  it.each([14, 16, 24])('draws captions and text where the designer does at %i px', (fontSize) => {
    const document = design([
      { id: 's', type: 'Slider', label: 'Level', bounds: at(0, 0, 200, 64), properties: { showLabel: true } },
      { id: 'l', type: 'Text', label: 'Note', bounds: at(0, 72, 200, 80), properties: { showLabel: true, text: 'Hi', fontSize: fontSize + 2, align: 'right', maxLines: 3 } },
      { id: 'short', type: 'Slider', label: 'No room', bounds: at(0, 160, 200, 20), properties: { showLabel: true } },
    ], { theme: { fontSize } })
    const { page } = render(document)
    const [slider, text, short] = [...page.querySelectorAll<HTMLElement>('.w')]
    document.widgets.slice(0, 2).forEach((widget, index) => {
      const caption = displayWidgetCaptionLayout(widget, displayWidgetTextTokens(widget, document.theme).fontSize, widget.bounds!.height)!
      const drawn = [slider, text][index].querySelector<HTMLElement>('.t')!
      expect(drawn.textContent).toBe(caption.text)
      expect([drawn.style.height, drawn.style.fontSize, drawn.style.lineHeight])
        .toEqual([`${caption.height}px`, `${caption.fontSize}px`, `${caption.height}px`])
    })
    expect(short.querySelector('.t')).toBeNull()
    const tokens = displayWidgetTextTokens(document.widgets[1], document.theme)
    expect(text.querySelector('.x')!.getAttribute('style')).toContain(
      `font-size:${tokens.fontSize}px;line-height:${tokens.lineHeight}px;text-align:right;-webkit-line-clamp:${tokens.maxLines}`)
  })

  it('cuts a widget to its container', () => {
    const { control } = render(design([
      { id: 'box', type: 'Container', bounds: at(0, 0, 200, 100) },
      { id: 'b', type: 'Button', parentId: 'box', bounds: at(150, 50, 96, 48) },
    ], { theme: { borderWidth: 2 } }))
    expect(control('b').getAttribute('style')).toContain('clip-path:inset(0px 48px 0px 0px)')
  })

  it('leaves a control the remote does not list off the page', () => {
    const document = design([{ id: 'a', type: 'Button', bounds: at(0, 112, 96, 48) }, { id: 'b', type: 'Button', bounds: at(0, 168, 96, 48) }])
    const [, listed] = phoneDocumentControls(document)
    const page = new JSDOM(webRemotePageHtml('R', [listed], { document, art: {}, live: [] })).window.document as Document
    expect(page.querySelectorAll('.w')).toHaveLength(1)
    expect(page.querySelector<HTMLElement>('[data-i]')!.dataset.i).toBe('0')
    expect(page.querySelector('[data-i]')!.getAttribute('aria-label')).toBe('b')
  })

  it('numbers live items by their place in the remote\'s list', () => {
    const document = design([
      { id: 'loose', type: 'Chart' },
      { id: 'title', type: 'Text', bounds: at(0, 0, 200, 48), properties: { text: 'Own words' } },
      { id: 'song', type: 'Text', bounds: at(0, 56, 200, 48), properties: { source: 'title' } },
      { id: 'n', type: 'Numeric Readout', bounds: at(0, 112, 96, 48) },
    ])
    const numbers = (live: (PhoneLiveItem | null)[]) => (
      [...render(document, {}, 'R', live).page.querySelectorAll<HTMLElement>('.w')].map((widget) => widget.dataset.l))
    expect(numbers(liveOf(document))).toEqual([undefined, '1', '2'])
    expect(numbers(liveOf(document, 'title'))).toEqual(['1', '2', '3'])
    // A damaged entry keeps its place, and a reading past the limit is drawn empty.
    expect(numbers([null, ...liveOf(document).slice(1)])).toEqual([undefined, '1', '2'])
    expect(numbers([])).toEqual([undefined, undefined, undefined])
    expect(render(document, {}, 'R', []).page.body.textContent).toContain('---')
    expect(render(document).page.querySelector('.x')!.textContent).toBe('Own words')
  })

  it('escapes the words around a reading', () => {
    const evil = '</script><b>"\'&'
    const affix = { prefix: '<b>"', suffix: "'&</b>" }
    const { html, page } = render(design([
      { id: 'n', type: 'Numeric Readout', label: evil, bounds: at(0, 0, 200, 48), properties: affix },
      { id: 'g', type: 'Arc Gauge', label: evil, bounds: at(0, 56, 96, 96), properties: affix },
      { id: 's', type: 'Status Indicator', label: evil, bounds: at(0, 160, 200, 48), properties: { onLabel: evil, offLabel: evil } },
      { id: 'c', type: 'Chart', label: evil, bounds: at(0, 216, 200, 96) },
      { id: 'w', type: 'Colour Swatch', label: evil, bounds: at(0, 320, 200, 96) },
    ]))
    expect(html).not.toContain('<b>')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(page.querySelector('.x')!.textContent).toBe('<b>"---\'&</b>')
    const names = [...page.querySelectorAll('.w')].map((widget) => widget.getAttribute('aria-label'))
    expect(names).toEqual([evil, evil, evil, `${evil}, recent readings`, evil])
  })

  it('draws a gauge\'s ring where the touch screen does', () => {
    const { page } = render(design([{ id: 'g', type: 'Arc Gauge', bounds: at(0, 0, 160, 120) }]))
    const { size, stroke } = displayGaugeGeometry(160, 120, createPhoneDocument('page', []).theme.borderWidth)
    const ring = page.querySelector<HTMLElement>('.d')!
    expect([ring.style.width, ring.style.height]).toEqual([`${size}px`, `${size}px`])
    expect(ring.getAttribute('style')).toContain(`stroke-width:${stroke}`)
  })

  it('turns the two arcs of a gauge and of a Dial together, never one by one', () => {
    const { page } = render(design([
      { id: 'g', type: 'Arc Gauge', bounds: at(0, 0, 120, 120) },
      { id: 'd', type: 'Dial', bounds: at(0, 128, 120, 120) },
    ]))
    const drawings = [...page.querySelectorAll('.d svg')]
    expect(drawings).toHaveLength(2)
    for (const svg of drawings) {
      const centre = Number(svg.getAttribute('viewBox')!.split(' ')[2]) / 2
      const turned = svg.querySelector('g')!
      expect(turned.getAttribute('transform')).toBe(`rotate(135 ${centre} ${centre})`)
      expect([...turned.children].map((arc) => [arc.getAttribute('class'), arc.getAttribute('transform')]))
        .toEqual([['dk', null], ['dv', null]])
    }
    // The Dial's knob turns by its own rule, outside the arcs' group.
    expect(drawings[1].querySelector('.kn')!.parentElement).toBe(drawings[1])
  })

  it('binds the row of every live item to its box, captioned or not', () => {
    const live = (Object.keys(DISPLAY_WIDGET_LIBRARY) as DisplayWidget['type'][]).filter((type) => (
      phoneLiveItems(design([{ id: 'w', type, properties: type === 'Text' || type === 'Marquee' ? { source: 'title' } : {} }]), new Set()).length > 0))
    expect(live).toHaveLength(12)
    for (const type of live) {
      for (const showLabel of [false, true]) {
        const source: DisplayWidget['properties'] = type === 'Text' || type === 'Marquee' ? { source: 'title' } : {}
        const document = design([{ id: 'w', type, bounds: at(0, 0, 200, 96), properties: { showLabel, ...source } }])
        // One the remote does not list is drawn too, and held as well.
        for (const items of [liveOf(document), []]) {
          const { page } = render(document, {}, 'R', items)
          if (items.length === 0 && 'source' in source) continue
          const widget = page.querySelector('.w')!
          const { gridTemplateRows, contain } = page.defaultView!.getComputedStyle(widget)
          const own = [...page.styleSheets[0].cssRules].filter((rule) => (
            'selectorText' in rule && widget.matches((rule as CSSStyleRule).selectorText))).map((rule) => rule.cssText).join('')
          expect(gridTemplateRows, type).toBe(widget.classList.contains('l') ? 'auto minmax(0,1fr)' : 'minmax(0,1fr)')
          // Paint containment: whatever a reading does, it stays in the box.
          expect(contain || /contain: *(\w+)/.exec(own)?.[1], type).toBe('strict')
        }
      }
    }
  })

  it('keeps the tails of a caption\'s letters without moving what is under it', () => {
    const { page, style } = render(design([{ id: 'w', type: 'Slider', bounds: at(0, 0, 200, 64), properties: { showLabel: true } }]))
    const [, rule] = /\.t\{(.*?)\}/.exec(style)!
    const [, below] = /padding-bottom:([\d.]+)em/.exec(rule)!
    // Room for the tails inside the clip, taken back from the row at once.
    expect(rule).toContain(`margin-bottom:-${below}em`)
    expect(rule).toContain('box-sizing:content-box')
    const { fontSize, height, gap } = displayWidgetCaptionLayout({ label: 'w', properties: { showLabel: true } }, 16)!
    expect(page.querySelector<HTMLElement>('.t')!.style.height).toBe(`${height}px`)
    // Segoe UI: 1.079 above the baseline, 0.251 below, a tail of 0.22.
    const tail = height / 2 + fontSize * ((1.079 - 0.251) / 2 + 0.22)
    expect(height + Number(below) * fontSize).toBeGreaterThanOrEqual(tail)
    expect(Number(below) * fontSize).toBeLessThanOrEqual(gap)
  })

  it('lets live words take their own direction and keeps the design\'s alignment', () => {
    const { page } = render(design([
      { id: 't', type: 'Text', bounds: at(0, 0, 200, 48), properties: { source: 'title', align: 'right' } },
      { id: 'q', type: 'Marquee', bounds: at(0, 56, 200, 48), properties: { source: 'title' } },
      { id: 'p', type: 'Pattern Browser', bounds: at(0, 112, 200, 64) },
      { id: 's', type: 'Status Indicator', bounds: at(0, 184, 200, 48) },
      { id: 'own', type: 'Text', bounds: at(0, 240, 200, 48), properties: { text: 'Own' } },
    ]))
    expect([...page.querySelectorAll('.y')].map((words) => words.getAttribute('dir'))).toEqual(['auto', 'auto', 'auto', 'auto'])
    expect(page.querySelectorAll('[dir]')).toHaveLength(4)
    // `start` would follow the words, so each of these names its side.
    expect(page.querySelector<HTMLElement>('.x')!.style.textAlign).toBe('right')
    expect(page.querySelector<HTMLElement>('.pb')!.style.textAlign).toBe('left')
  })

  it('aligns a Pattern Browser as it is asked to', () => {
    const { page } = render(design([{ id: 'p', type: 'Pattern Browser', bounds: at(0, 0, 200, 64), properties: { align: 'center' } }]))
    expect(page.querySelector<HTMLElement>('.pb')!.style.textAlign).toBe('center')
  })

  it('names a reversed range from its lower end', () => {
    const { page } = render(design([{ id: 'g', type: 'Progress', bounds: at(0, 0, 200, 48), properties: { min: 10, max: 0 } }]))
    const meter = page.querySelector('[role=meter]')!
    expect(['min', 'max', 'now'].map((name) => meter.getAttribute(`aria-value${name}`))).toEqual(['0', '10', '0'])
  })

  it('carries only what the design uses', () => {
    const marks = {
      Button: 'function down(', 'Text Entry': "'submit'", 'Choice Strip': "k==='choice'", 'Colour Picker': '.h ', Dial: 'function dial(',
      Slider: '.s ', 'Step Control': '.m{', Toggle: '.sw', Marquee: 'function roll(', Text: '.x{',
    } as const
    const types = Object.keys(marks) as (keyof typeof marks)[]
    for (const type of types) {
      const { script, style } = render(design([{ id: 'w', type, bounds: at(0, 0, 200, 64), properties: type === 'Text' ? { wrap: false } : {} }]))
      const carried = types.filter((other) => `${style}\n${script}`.includes(marks[other]))
      expect(carried).toEqual(type === 'Marquee' ? ['Marquee', 'Text'] : [type])
      expect(script).not.toContain('function lv(')
      expect(script).not.toContain('dataset.g')
      expect(script).not.toContain('function go(')
      expect(style).not.toContain('mask')
      expect(style).not.toContain('.i{')
    }
    const live = {
      'Numeric Readout': 'function nt(', Timecode: 'function tc(', 'Status Indicator': '.sl{', 'Colour Swatch': '.sq', 'Pattern Browser': '.pb',
      Progress: '.tr{', 'Arc Gauge': '.gv', Chart: 'function tick(', Spectrum: 'fs()',
    } as const
    const readings = Object.keys(live) as (keyof typeof live)[]
    for (const type of readings) {
      const { script, style } = render(design([{ id: 'w', type, bounds: at(0, 0, 200, 64) }]))
      const text = `${style}\n${script}`
      expect(readings.filter((other) => text.includes(live[other]))).toEqual(type === 'Arc Gauge' ? ['Numeric Readout', type] : [type])
      expect(types.filter((other) => other !== 'Text' && text.includes(marks[other]))).toEqual([])
      expect(script).toContain('function paint(')
    }
    for (const type of types) {
      const { html } = render(design([{ id: 'w', type, bounds: at(0, 0, 200, 64) }]))
      for (const mark of ['paint(', 'data-l', 'data-u', 'prefers-reduced-motion:no']) expect(html).not.toContain(mark)
    }
    const log = { min: 1, max: 100, step: 1, scale: 'log' }
    const linear = design([{ id: 'w', type: 'Dial', bounds: at(0, 0, 96, 96) }, { id: 'loose', type: 'Dial', properties: log }])
    expect(render(linear).script).not.toContain('function lv(')
    const { script } = render(design([{ id: 'w', type: 'Dial', bounds: at(0, 0, 96, 96), properties: log }]))
    expect(script).toContain('function lv(')
  })

  it('is identified by its content', () => {
    const page = (text: string) => render(design([{ id: 'b', type: 'Button', bounds: at(0, 0, 96, 48), properties: { text } }])).html
    const html = page('One')
    const revision = /data-r="([0-9a-f]{8})"/.exec(html)![1]
    expect(webRemotePageRevision(html)).toBe(revision)
    expect(page('One')).toBe(html)
    expect(webRemotePageRevision(page('Two'))).not.toBe(revision)
  })

  it('has another identity whenever its live items or their order change', () => {
    const chart = { type: 'Chart' as const }
    const placed = { ...chart, bounds: at(0, 0, 200, 96) }
    const revision = (document: DisplayDocument, live: (PhoneLiveItem | null)[] = liveOf(document)) => webRemotePageRevision(render(document, {}, 'R', live).html)
    const both = design([{ id: 'a', ...placed }, { id: 'b', ...chart }, { id: 'c', ...chart }])
    const [a, b, c] = liveOf(both)
    const lists: (PhoneLiveItem | null)[][] = [[a, b, c], [b, a, c], [a, c, b], [a, b], [a, null, c], [a, b, { ...c, field: 'title' }]]
    expect(new Set(lists.map((live) => revision(both, live))).size).toBe(lists.length)
    expect(revision(both, [{ ...a }, b, c])).toBe(revision(both))
  })
})
