import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error jsdom ships no type declarations; vitest already depends on it.
import { JSDOM } from 'jsdom'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayTheme, type DisplayWidget } from '../../displays/displayDocument'
import { displayWidgetCaptionLayout } from '../../displays/displayRegistry'
import { displayAsset } from '../../displays/displayAssets'
import { displayWidgetTextTokens } from '../../displays/displayTheme'
import { createPhoneDocument, phoneDocumentControls } from '../../displays/phoneDocument'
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

function render(document: DisplayDocument, art: PhonePageArt = {}, title: unknown = 'Remote') {
  const html = webRemotePageHtml(title, phoneDocumentControls(document), { document, art })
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
    ] as const
    const placed = types.map((type, index) => ({ id: `w${index}`, type, bounds: at(8 * index, 48 * index, 200 + index, 48 + index) }))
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

  it('leaves live items and controls the remote does not list off the page', () => {
    const document = design([
      { id: 'n', type: 'Numeric Readout', label: 'Reading', bounds: at(0, 0, 96, 48), properties: { showLabel: true } },
      { id: 'title', type: 'Text', bounds: at(0, 56, 200, 48), properties: { text: 'Own words', source: 'title' } },
      { id: 'a', type: 'Button', bounds: at(0, 112, 96, 48) },
      { id: 'b', type: 'Button', bounds: at(0, 168, 96, 48) },
    ])
    const [, listed] = phoneDocumentControls(document)
    const html = webRemotePageHtml('R', [listed], { document, art: {} })
    const page = new JSDOM(html).window.document as Document
    expect(page.querySelectorAll('.w')).toHaveLength(2)
    expect(page.querySelector('.x')!.textContent).toBe('Own words')
    expect(page.querySelector<HTMLElement>('[data-i]')!.dataset.i).toBe('0')
    expect(page.querySelector('[data-i]')!.getAttribute('aria-label')).toBe('b')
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
})
