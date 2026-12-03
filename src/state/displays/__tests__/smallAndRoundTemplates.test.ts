import { describe, expect, it } from 'vitest'
import {
  DISPLAY_TEMPLATES, NARROW_TEMPLATE_SIZES, ROUND_GLASS_EDGE, SMALL_TEMPLATE_SIZES, TEMPLATE_NARROW_BOX, TEMPLATE_ROUND_BOX,
  TEMPLATE_SMALL_BOX, applyDisplayTemplate, canonicalDisplayTemplateBounds, displayTemplate, displayTemplatesForSource,
  templateComposition, type DisplayTemplateWidget,
} from '../displayTemplates'
import { createDisplayDocument, displayLayoutIssues, resizeDisplayDocument } from '../displayEditor'
import { DEFAULT_DISPLAY_THEME, placedWidgets } from '../displayDocument'
import { isDisplayTouchTarget } from '../displayRegistry'
import { formatNumberText, normalizeNumberFormat } from '../displayText'
import { montserratFace, montserratTextWidth, montserratWidestDigit } from '../displayTextExtent'

/**
 * Screen Design templates on the two kinds of glass the 240-wide compositions
 * were never authored for: a small panel, and a round one.
 */

const ids = (templates: readonly { id: string }[]) => templates.map((template) => template.id)

describe('templates on a small glass', () => {
  const SMALL = ['clock', 'power-monitor', 'now-playing', 'audio-reactor', 'diagnostics']

  it('offers the templates that have readings to show, and none that are all controls', () => {
    for (const size of SMALL_TEMPLATE_SIZES) {
      const { mapped, other } = displayTemplatesForSource(null, size)
      expect(mapped).toEqual([])
      expect(ids(other), `${size.width}x${size.height}`).toEqual(SMALL)
    }
    expect(ids(DISPLAY_TEMPLATES.filter((template) => template.smallWidgets))).toEqual(SMALL)
  })

  it('still promotes the template the wired source fills', () => {
    const { mapped, other } = displayTemplatesForSource('clock', { width: 128, height: 160 })
    expect(ids(mapped)).toEqual(['clock'])
    expect(ids(other)).not.toContain('clock')
  })

  it('offers every template when no glass is named, as before', () => {
    expect(displayTemplatesForSource(null).other).toEqual(DISPLAY_TEMPLATES)
  })

  it('places each one cleanly, whole, with no control on it', () => {
    for (const size of SMALL_TEMPLATE_SIZES) {
      for (const id of SMALL) {
        const template = displayTemplate(id as never)!
        const document = applyDisplayTemplate(createDisplayDocument('panel', size.width, size.height), template.id)
        const key = `${size.width}x${size.height}/${id}`
        expect(document.widgets, key).toHaveLength(template.smallWidgets!.length)
        expect(displayLayoutIssues(document), key).toEqual([])
        expect(document.widgets.some((widget) => isDisplayTouchTarget(widget.type)), key).toBe(false)
      }
    }
  })

  it('authors each inside a 128-pixel square and centres it on the glass', () => {
    for (const template of DISPLAY_TEMPLATES) {
      for (const spec of template.smallWidgets ?? []) {
        expect(spec.bounds.x + spec.bounds.width, `${template.id}/${spec.label}`).toBeLessThanOrEqual(TEMPLATE_SMALL_BOX)
        expect(spec.bounds.y + spec.bounds.height, `${template.id}/${spec.label}`).toBeLessThanOrEqual(TEMPLATE_SMALL_BOX)
      }
    }
    const authored = displayTemplate('clock')!.smallWidgets!
    const portrait = placedWidgets(applyDisplayTemplate(createDisplayDocument('panel', 128, 160), 'clock'))
    const landscape = placedWidgets(applyDisplayTemplate(createDisplayDocument('panel', 160, 128), 'clock'))
    expect(portrait.map((widget) => widget.bounds)).toEqual(authored.map((spec) => ({ ...spec.bounds, y: spec.bounds.y + 16 })))
    expect(landscape.map((widget) => widget.bounds)).toEqual(authored.map((spec) => ({ ...spec.bounds, x: spec.bounds.x + 16 })))
  })

  it('re-centres a recognised template when the panel is turned', () => {
    const portrait = applyDisplayTemplate(createDisplayDocument('panel', 128, 160), 'now-playing')
    const landscape = resizeDisplayDocument(portrait, { width: 160, height: 128 }, '90')
    expect(placedWidgets(landscape).map((widget) => widget.bounds))
      .toEqual(templateComposition(displayTemplate('now-playing')!, 160, 128)!.map((spec) => spec.bounds))
    expect(displayLayoutIssues(landscape)).toEqual([])
  })

  it('uses only widgets its full-size template has, in the same order, bound the same', () => {
    for (const template of DISPLAY_TEMPLATES) {
      const full = template.widgets.map((spec) => `${spec.type}/${spec.label}/${String(spec.properties?.source ?? '')}`)
      for (const variant of [template.smallWidgets, template.roundWidgets]) {
        if (!variant) continue
        const own = variant.map((spec) => `${spec.type}/${spec.label}/${String(spec.properties?.source ?? '')}`)
        expect(full.filter((entry) => own.includes(entry)), template.id).toEqual(own)
      }
    }
  })
})

describe('templates on a narrow glass', () => {
  const NARROW = ['clock', 'power-monitor', 'now-playing', 'audio-reactor', 'diagnostics']

  it('offers the same templates as a small glass', () => {
    for (const size of NARROW_TEMPLATE_SIZES) {
      expect(ids(displayTemplatesForSource(null, size).other), `${size.width}x${size.height}`).toEqual(NARROW)
    }
    expect(ids(DISPLAY_TEMPLATES.filter((template) => template.narrowWidgets))).toEqual(NARROW)
  })

  it('places each one cleanly, whole, with no control on it, centred on the glass', () => {
    for (const size of NARROW_TEMPLATE_SIZES) {
      for (const id of NARROW) {
        const template = displayTemplate(id as never)!
        const document = applyDisplayTemplate(createDisplayDocument('panel', size.width, size.height), template.id)
        const key = `${size.width}x${size.height}/${id}`
        expect(displayLayoutIssues(document), key).toEqual([])
        expect(document.widgets.some((widget) => isDisplayTouchTarget(widget.type)), key).toBe(false)
        const dx = (size.width - TEMPLATE_NARROW_BOX) / 2
        const dy = (size.height - TEMPLATE_NARROW_BOX) / 2
        expect(placedWidgets(document).map((widget) => widget.bounds), key)
          .toEqual(template.narrowWidgets!.map((spec) => ({ ...spec.bounds, x: spec.bounds.x + dx, y: spec.bounds.y + dy })))
      }
    }
    for (const template of DISPLAY_TEMPLATES) {
      for (const spec of template.narrowWidgets ?? []) {
        expect(spec.bounds.x + spec.bounds.width, `${template.id}/${spec.label}`).toBeLessThanOrEqual(TEMPLATE_NARROW_BOX)
        expect(spec.bounds.y + spec.bounds.height, `${template.id}/${spec.label}`).toBeLessThanOrEqual(TEMPLATE_NARROW_BOX)
      }
    }
  })

  it('re-centres a recognised template when the panel is turned', () => {
    const portrait = applyDisplayTemplate(createDisplayDocument('panel', 80, 160), 'clock')
    const landscape = resizeDisplayDocument(portrait, { width: 160, height: 80 }, '90')
    expect(placedWidgets(landscape).map((widget) => widget.bounds))
      .toEqual(templateComposition(displayTemplate('clock')!, 160, 80)!.map((spec) => spec.bounds))
  })

  it('offers nothing on a glass narrower than the composition', () => {
    expect(displayTemplatesForSource(null, { width: 64, height: 160 }).other).toEqual([])
    expect(templateComposition(displayTemplate('clock')!, 64, 160)).toBeUndefined()
  })
})

/**
 * The widest text a small or narrow template's reading draws, as the firmware's
 * font measures it: a clock reading at its longest, three-digit readings, and
 * a Timecode as it always shows. Each digit is the face's widest.
 */
function widestReading(spec: DisplayTemplateWidget): string | null {
  const properties = spec.properties ?? {}
  if (spec.type === 'Text') {
    if (properties.source === 'time') return '88:88:88'
    if (properties.source === 'date') return '8888-88-88'
    return typeof properties.text === 'string' && !properties.scroll ? properties.text : null
  }
  if (spec.type === 'Numeric Readout') {
    return formatNumberText(Math.min(888, Number(properties.max ?? 100)), normalizeNumberFormat(properties)).replace(/[0-9]/g, '8')
  }
  if (spec.type === 'Timecode') return properties.showHours === true ? '8:88:88' : '88:88'
  return null
}

describe('readings on a small or narrow glass', () => {
  it('fit across their box in the font the firmware draws', () => {
    const border = DEFAULT_DISPLAY_THEME.borderWidth
    for (const template of DISPLAY_TEMPLATES) {
      for (const spec of [...template.smallWidgets ?? [], ...template.narrowWidgets ?? []]) {
        const text = widestReading(spec)
        if (text === null) continue
        const fontPx = Number(spec.properties?.fontSize ?? DEFAULT_DISPLAY_THEME.fontSize)
        const face = montserratFace(fontPx)
        expect(montserratTextWidth(text.replace(/8/g, montserratWidestDigit(face)), face), `${template.id}/${spec.label}`)
          .toBeLessThanOrEqual(spec.bounds.width - 2 * border)
      }
    }
  })
})

describe('templates on a round glass', () => {
  const D = TEMPLATE_ROUND_BOX
  const inCircle = (bounds: { x: number; y: number; width: number; height: number }) =>
    [bounds.x, bounds.x + bounds.width].every((x) => [bounds.y, bounds.y + bounds.height].every((y) => (
      Math.hypot(x - (D / 2), y - (D / 2)) <= (D / 2) - ROUND_GLASS_EDGE
    )))

  it('has a composition for every template', () => {
    expect(ids(displayTemplatesForSource(null, { width: D, height: D, round: true }).other)).toEqual(ids(DISPLAY_TEMPLATES))
  })

  it('keeps every box of every template inside the circle, with no layout issue', () => {
    for (const template of DISPLAY_TEMPLATES) {
      const document = applyDisplayTemplate(createDisplayDocument('panel', D, D), template.id, undefined, undefined, true)
      const placed = placedWidgets(document)
      expect(placed, template.id).toHaveLength(template.roundWidgets!.length)
      expect(displayLayoutIssues(document), template.id).toEqual([])
      for (const [index, widget] of placed.entries()) {
        expect(widget.bounds, `${template.id}/${widget.label}`).toEqual(template.roundWidgets![index].bounds)
        expect(inCircle(widget.bounds), `${template.id}/${widget.label}`).toBe(true)
      }
    }
  })

  it('is where the square composition does not fit: its corners are behind the bezel', () => {
    for (const template of DISPLAY_TEMPLATES) {
      const square = placedWidgets(applyDisplayTemplate(createDisplayDocument('panel', D, D), template.id))
      expect(square.every((widget) => inCircle(widget.bounds)), template.id).toBe(false)
    }
  })

  it('centres every row on the glass', () => {
    for (const template of DISPLAY_TEMPLATES) {
      const rows = new Map<number, Array<{ x: number; width: number }>>()
      for (const spec of template.roundWidgets!) rows.set(spec.bounds.y, [...(rows.get(spec.bounds.y) ?? []), spec.bounds])
      for (const [y, row] of rows) {
        const left = Math.min(...row.map((bounds) => bounds.x))
        const right = Math.max(...row.map((bounds) => bounds.x + bounds.width))
        // LED Performance's readout shares a row of toggles at its own height.
        if (template.id === 'led-performance' && (y === 144 || y === 152)) continue
        expect(left + right, `${template.id} row ${y}`).toBe(D)
      }
    }
  })

  it('keeps every control and reading except a heading the circle has no row for', () => {
    for (const template of DISPLAY_TEMPLATES) {
      const dropped = template.widgets.map((spec) => spec.label)
        .filter((label) => !template.roundWidgets!.some((spec) => spec.label === label))
      expect(dropped, template.id).toEqual(template.id === 'led-performance' ? ['Heading'] : [])
    }
  })

  it('reflows a recognised template between a square glass and a round one', () => {
    const square = applyDisplayTemplate(createDisplayDocument('panel', D, D), 'minimal-transport')
    const round = resizeDisplayDocument(square, { width: D, height: D }, '0', true)
    expect(placedWidgets(round).map((widget) => widget.bounds))
      .toEqual(displayTemplate('minimal-transport')!.roundWidgets!.map((spec) => spec.bounds))
    const back = resizeDisplayDocument(round, { width: D, height: D }, '0')
    expect(placedWidgets(back).map((widget) => widget.bounds)).toEqual(placedWidgets(square).map((widget) => widget.bounds))
  })

  it('leaves a template with a different widget count to the ordinary resize', () => {
    // LED Performance has no heading on a round glass, so its six widgets do
    // not pair with the seven of the square composition.
    const round = applyDisplayTemplate(createDisplayDocument('panel', D, D), 'led-performance', undefined, undefined, true)
    expect(canonicalDisplayTemplateBounds(placedWidgets(round), 320, 240)).toBeUndefined()
    expect(canonicalDisplayTemplateBounds(placedWidgets(round), D, D, true)).toBeDefined()
  })
})
