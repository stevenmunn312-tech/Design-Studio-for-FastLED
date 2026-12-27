// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendSafetyBand, inlineSvgComputedStyles, inlineSvgImages } from '../svgExport'

describe('inlineSvgImages', () => {
  afterEach(() => vi.restoreAllMocks())

  it('embeds external board renders in standalone SVG exports', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image')
    image.setAttribute('href', '/assets/esp32-s3-devkitc-1.png')
    svg.append(image)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['board-render'], { type: 'image/png' }),
    } as Response)

    await inlineSvgImages(svg)

    expect(fetchMock).toHaveBeenCalledWith(new URL('/assets/esp32-s3-devkitc-1.png', window.location.href))
    expect(image.getAttribute('href')).toMatch(/^data:image\/png;base64,/)
  })

  it('embeds a downloaded part picture (a blob: URL) so the SVG stands alone', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image')
    const blobUrl = 'blob:http://localhost:3000/5a1b7c2e-0f4d-4c1e-9d55-aa00bb11cc22'
    image.setAttribute('href', blobUrl)
    svg.append(image)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['verified-webp'], { type: 'image/webp' }),
    } as Response)

    await inlineSvgImages(svg)

    // `new URL(blob:..., base)` keeps the blob URL whole, so the fetch reads the verified bytes.
    expect(String(fetchMock.mock.calls[0][0])).toBe(blobUrl)
    expect(image.getAttribute('href')).toMatch(/^data:image\/webp;base64,/)
    expect(svg.outerHTML).not.toContain('blob:')
  })
})

describe('appendSafetyBand', () => {
  it('adds the safety line below the drawing without moving it', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 40 1120 600')
    svg.setAttribute('height', '600')
    const text = 'Guidance only, not a certified design. Mains wiring can kill. Build at your own risk.'

    appendSafetyBand(svg, text)

    const [x, y, width, height] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
    expect([x, y, width]).toEqual([0, 40, 1120])
    expect(height).toBeGreaterThan(600)
    expect(svg.getAttribute('height')).toBe(String(height))
    const band = svg.querySelector('[data-safety-band]')
    expect(band?.querySelector('rect')?.getAttribute('y')).toBe('640')
    expect(Array.from(band?.querySelectorAll('tspan') ?? []).map((span) => span.textContent).join(' ')).toBe(text)
  })

  it('wraps a long line so it stays inside a narrow sheet', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 300 200')
    appendSafetyBand(svg, 'word '.repeat(60).trim())
    const spans = Array.from(svg.querySelectorAll('tspan'))
    expect(spans.length).toBeGreaterThan(1)
    for (const span of spans) expect((span.textContent ?? '').length * 13 * 0.55).toBeLessThanOrEqual(300 - 24)
  })
})

describe('inlineSvgComputedStyles', () => {
  const SVG = 'http://www.w3.org/2000/svg'
  const styleOf = (values: Record<string, string>) => ({ getPropertyValue: (name: string) => values[name] ?? '' })

  it('writes class-driven stroke, fill and font onto the clone, once per change', () => {
    const svg = document.createElementNS(SVG, 'svg')
    const wire = document.createElementNS(SVG, 'path')
    wire.setAttribute('class', 'powerWire')
    const label = document.createElementNS(SVG, 'text')
    label.setAttribute('class', 'caption')
    svg.append(wire, label)
    const styles = new Map<Element, Record<string, string>>([
      [svg, { fill: 'rgb(0, 0, 0)', stroke: 'none', 'font-family': 'Inter', 'font-size': '16px', opacity: '1', display: 'block' }],
      // A CSS-module wire: no fill, a red stroke. Without it the file drew a black polygon.
      [wire, { fill: 'none', stroke: 'rgb(216, 73, 56)', 'stroke-width': '6px', 'font-family': 'Inter', 'font-size': '16px', opacity: '0.36', display: 'inline' }],
      [label, { fill: 'rgb(0, 0, 0)', stroke: 'none', 'font-family': 'Inter', 'font-size': '11px', 'font-weight': '700', opacity: '1', display: 'inline' }],
    ])
    const clone = svg.cloneNode(true) as SVGSVGElement

    inlineSvgComputedStyles(svg, clone, (element) => styleOf(styles.get(element) ?? {}))

    const inline = (element: Element) => Object.fromEntries((element.getAttribute('style') ?? '')
      .split(';').filter(Boolean).map((part) => part.split(':').map((side) => side.trim())))
    const read = (element: Element) => ({ getPropertyValue: (name: string) => inline(element)[name] ?? '' })
    const [cloneWire, cloneLabel] = Array.from(clone.children).map(read)
    const cloneRoot = read(clone)
    // The root carries every inherited value: nothing outside the file supplies it.
    expect(cloneRoot.getPropertyValue('font-family')).toBe('Inter')
    expect(cloneRoot.getPropertyValue('fill')).toBe('rgb(0, 0, 0)')
    expect(cloneRoot.getPropertyValue('opacity')).toBe('')
    expect(cloneWire.getPropertyValue('fill')).toBe('none')
    expect(cloneWire.getPropertyValue('stroke')).toBe('rgb(216, 73, 56)')
    expect(cloneWire.getPropertyValue('stroke-width')).toBe('6px')
    expect(cloneWire.getPropertyValue('opacity')).toBe('0.36')
    // Same as the parent: inherited, so not repeated.
    expect(cloneWire.getPropertyValue('font-family')).toBe('')
    expect(cloneLabel.getPropertyValue('font-size')).toBe('11px')
    expect(cloneLabel.getPropertyValue('font-weight')).toBe('700')
    expect(cloneLabel.getPropertyValue('fill')).toBe('')
    // The source in the app is left alone.
    expect(wire.getAttribute('style')).toBeNull()
  })
})
