// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGraphStore, type StudioNode } from '../../state/graphStore'
import { clearPatternContentTrustForTests } from '../../state/patterns/patternTrust'
import { DISPLAY_ASSETS, displayAsset } from '../../state/displays/displayAssets'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget } from '../../state/displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../state/displays/phoneDocument'
import { webRemotePageHtml } from '../../state/peripherals/webRemotePage'
import { phonePageAssetIds } from '../../state/peripherals/phonePage/phonePageAssets'
import {
  clearPhonePageArtForTests, loadPhonePageArt, useDisplayAssetRetry, usePhonePageArt, usePhonePageArtRegistry,
} from '../phonePageArt'

const BACKGROUND = 'background:02-cyber-cyan:240x320'
const TRUST = 'Display images are waiting until you trust this project.'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>'

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>
const at = (x: number, y: number) => ({ x, y, width: 96, height: 48 })

function design(widgets: Placed[], background?: string): DisplayDocument {
  const base = createPhoneDocument('page', [])
  return normalizeDisplayDocument({
    ...base,
    screens: [{ id: 'main', name: 'Main' }, { id: 'two', name: 'Two' }],
    theme: background ? { ...base.theme, background: { kind: 'image', assetId: background } } : base.theme,
    widgets: widgets.map((widget) => ({ label: widget.id, properties: {}, ...widget })),
  })!
}

const image = (id: string, assetId: string, extra: Partial<Placed> = {}): Placed => (
  { id, type: 'Image/Icon', bounds: at(0, 0), properties: { assetId }, ...extra })

const oneIcon = () => design([image('i', 'icon:power')])

/** An untrusted project holds code this machine has not seen; without any, it trusts itself again. */
function distrust() {
  clearPatternContentTrustForTests()
  useGraphStore.setState({ trusted: false, nodes: [{ id: 'code', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Code', nodeType: 'Code', category: 'logic', properties: { code: 'from elsewhere' }, inputs: [], outputs: [] } }] as never })
}

beforeEach(() => {
  clearPhonePageArtForTests()
  useGraphStore.setState({ trusted: true, nodes: [] })
})
afterEach(() => vi.unstubAllGlobals())

describe('the artwork a phone page uses', () => {
  const everything = () => design([
    // Second screen first in the list: first use follows the page, screen by screen.
    image('later', 'icon:beat', { screenId: 'two' }),
    image('i', 'icon:power', { properties: { assetId: 'icon:power', tint: true } }),
    { id: 'b', type: 'Button', bounds: at(0, 56), properties: { assetId: 'icon:add', presentation: 'icon' } },
    { id: 't', type: 'Toggle', bounds: at(0, 112), properties: { assetId: 'icon:power', presentation: 'icon-text' } },
    { id: 'words', type: 'Button', bounds: at(0, 168), properties: { assetId: 'icon:memory', presentation: 'text' } },
    { id: 'loose', type: 'Image/Icon', properties: { assetId: 'icon:colour-picker' } },
    { id: 'live', type: 'Numeric Readout', bounds: at(0, 224), properties: { assetId: 'icon:memory' } },
  ], BACKGROUND)

  it('lists each asset once and skips unplaced widgets', () => {
    expect(phonePageAssetIds(everything())).toEqual([BACKGROUND, 'icon:power', 'icon:add', 'icon:beat'])
  })

  it('lists exactly what the generated page draws', () => {
    const document = everything()
    const ids = phonePageAssetIds(document)
    const art = Object.fromEntries(Object.keys(DISPLAY_ASSETS).map((id) => [id, `<svg id="${id}"/>`]))
    const html = webRemotePageHtml('R', phoneDocumentControls(document), { document, art, live: [] })
    const drawn = [...html.matchAll(/url\("data:image\/svg\+xml,([^"]*)"\)/g)]
      .map((match) => /id="([^"]*)"/.exec(decodeURIComponent(match[1]))![1])
    expect(drawn).toEqual(ids)
  })
})

describe('loading phone page artwork', () => {
  it('fetches the pack files and strips comments and space between tags only', async () => {
    const source = '<svg  viewBox="0 0 4 4">\n  <!-- note -->\n  <path d="M0 0\n L1 1"/>\n</svg>\n'
    const fetchText = vi.fn(async () => source)
    const result = await loadPhonePageArt(oneIcon(), fetchText)
    expect(fetchText.mock.calls).toEqual([[`/${displayAsset('icon:power')!.file}`]])
    expect(result).toEqual({ art: { 'icon:power': '<svg  viewBox="0 0 4 4"><path d="M0 0\n L1 1"/></svg>' }, issues: [] })
  })

  it('accepts the installed files as they are', async () => {
    const document = design([image('i', 'icon:power')], BACKGROUND)
    const result = await loadPhonePageArt(document, async (url) => readFileSync(`public${url}`, 'utf8'))
    expect(result.issues).toEqual([])
    expect(Object.keys(result.art)).toEqual([BACKGROUND, 'icon:power'])
  })

  it('fetches only catalogue files', async () => {
    const document = oneIcon()
    document.widgets[0].properties.assetId = '../secrets.svg'
    const fetchText = vi.fn(async () => SVG)
    const result = await loadPhonePageArt(document, fetchText)
    expect(fetchText).not.toHaveBeenCalled()
    expect(result).toEqual({ art: {}, issues: ['Asset ../secrets.svg is not in the installed display pack.'] })
  })

  it('reports a failed fetch by asset name and does not keep it', async () => {
    const document = oneIcon()
    const fetchText = vi.fn<(url: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('HTTP 404')).mockResolvedValue(SVG)
    expect(await loadPhonePageArt(document, fetchText))
      .toEqual({ art: {}, issues: ['Could not load Power: HTTP 404'] })
    expect(await loadPhonePageArt(document, fetchText)).toEqual({ art: { 'icon:power': SVG }, issues: [] })
    expect(await loadPhonePageArt(document, fetchText)).toEqual({ art: { 'icon:power': SVG }, issues: [] })
    expect(fetchText).toHaveBeenCalledTimes(2)
  })

  it('shares one request set between callers asking together', async () => {
    const document = oneIcon()
    const fetchText = vi.fn(async () => SVG)
    const [first, second] = await Promise.all([loadPhonePageArt(document, fetchText), loadPhonePageArt(document, fetchText)])
    expect(second).toBe(first)
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  it('keeps a loaded file for every design, and never a failed one', async () => {
    const fetchText = vi.fn<(url: string) => Promise<string>>()
      .mockResolvedValueOnce(SVG).mockRejectedValueOnce(new Error('HTTP 404')).mockResolvedValue(SVG)
    const both = () => design([image('i', 'icon:power'), image('j', 'icon:add')])
    expect(await loadPhonePageArt(both(), fetchText)).toEqual({
      art: { 'icon:power': SVG }, issues: [`Could not load ${displayAsset('icon:add')!.label}: HTTP 404`] })
    expect((await loadPhonePageArt(both(), fetchText)).issues).toEqual([])
    expect(fetchText.mock.calls.map(([url]) => url)).toEqual(
      ['icon:power', 'icon:add', 'icon:add'].map((id) => `/${displayAsset(id)!.file}`))
    // Trust is asked first, kept file or not.
    distrust()
    expect(await loadPhonePageArt(both(), fetchText)).toEqual({ art: {}, issues: [TRUST] })
  })

  it.each([
    ['an HTML fallback page', '<!doctype html><html><body><svg></svg></body></html>'],
    ['text', 'not found'],
    ['a cut-off file', '<svg viewBox="0 0 1 1"><path/>'],
  ])('refuses %s', async (_what, body) => {
    expect(await loadPhonePageArt(oneIcon(), async () => body))
      .toEqual({ art: {}, issues: ['Could not load Power: the file is not an SVG image'] })
  })

  it('treats an HTTP error as a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(SVG, { status: 500 })))
    expect((await loadPhonePageArt(oneIcon())).issues).toEqual(['Could not load Power: HTTP 500'])
  })

  it('waits for trust', async () => {
    const document = oneIcon()
    const fetchText = vi.fn(async () => SVG)
    distrust()
    expect(await loadPhonePageArt(document, fetchText)).toEqual({ art: {}, issues: [TRUST] })
    expect(fetchText).not.toHaveBeenCalled()
    useGraphStore.setState({ trusted: true })
    await loadPhonePageArt(document, fetchText)
    // Cached art is not handed out once trust is gone.
    distrust()
    expect(await loadPhonePageArt(document, fetchText)).toEqual({ art: {}, issues: [TRUST] })
  })
})

describe('usePhonePageArt', () => {
  const respond = () => {
    const pending: ((body: string) => void)[] = []
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      pending.push((body) => resolve(new Response(body)))
    }))
    vi.stubGlobal('fetch', fetchMock)
    return { fetchMock, answer: async (at: number, body = SVG) => { await act(async () => pending[at](body)) } }
  }

  it('is ready only with the current document, and keeps its references', async () => {
    const { answer } = respond()
    const first = oneIcon()
    const second = design([image('i', 'icon:add')])
    const { result, rerender } = renderHook(({ document }) => usePhonePageArt(document, true), { initialProps: { document: first } })
    expect(result.current).toEqual({ art: {}, ready: false, issues: [] })
    rerender({ document: second })
    await answer(0)
    expect(result.current.ready).toBe(false)
    await answer(1)
    expect(result.current).toEqual({ art: { 'icon:add': SVG }, ready: true, issues: [] })
    const settled = result.current
    rerender({ document: second })
    expect(result.current).toBe(settled)
  })

  it('is ready at once with a changed design whose art is loaded, unless trust is gone', async () => {
    const { fetchMock, answer } = respond()
    const { result, rerender } = renderHook(({ document }) => usePhonePageArt(document, true), { initialProps: { document: oneIcon() } })
    await answer(0)
    rerender({ document: oneIcon() })
    expect(result.current).toEqual({ art: { 'icon:power': SVG }, ready: true, issues: [] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => distrust())
    expect(result.current).toEqual({ art: {}, ready: false, issues: [TRUST] })
  })

  it('gives the art that did load beside the reason for the rest', async () => {
    const { answer } = respond()
    const document = design([image('i', 'icon:power'), image('j', 'icon:add')])
    const { result } = renderHook(() => usePhonePageArt(document, true))
    await answer(0)
    await answer(1, 'gone')
    expect(result.current).toEqual({ art: { 'icon:power': SVG }, ready: false, issues: [expect.stringContaining('not an SVG')] })
  })

  it('does not ask again by itself after a failure, but does on retry', async () => {
    const { fetchMock, answer } = respond()
    const document = oneIcon()
    const { result, rerender } = renderHook(() => usePhonePageArt(document, true))
    await answer(0, 'gone')
    rerender()
    expect(result.current).toEqual({ art: {}, ready: false, issues: ['Could not load Power: the file is not an SVG image'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => useDisplayAssetRetry.getState().retry())
    await answer(1)
    await waitFor(() => expect(result.current.ready).toBe(true))
  })

  it('fetches nothing while disabled, untrusted or without art', () => {
    const { fetchMock } = respond()
    const document = oneIcon()
    expect(renderHook(() => usePhonePageArt(document, false)).result.current).toEqual({ art: {}, ready: false, issues: [] })
    distrust()
    expect(renderHook(() => usePhonePageArt(document, true)).result.current).toEqual({ art: {}, ready: false, issues: [TRUST] })
    const bare = design([])
    expect(renderHook(() => usePhonePageArt(bare, true)).result.current).toEqual({ art: {}, ready: true, issues: [] })
    expect(renderHook(() => usePhonePageArt(undefined, true)).result.current).toEqual({ art: {}, ready: true, issues: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the art the checks measure pages with', () => {
  const remote = (displayId?: string) => ({ id: `r-${displayId}`, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Web Remote', nodeType: 'WebRemoteInput', category: 'input', properties: { displayId }, inputs: [], outputs: [] } }) as StudioNode

  it('leaves a design out until all of its art is in', async () => {
    const fetchMock = vi.fn(async (url: string) => ({ ok: !url.includes('add'), text: async () => SVG }))
    vi.stubGlobal('fetch', fetchMock)
    const documents = { page: oneIcon(), bare: design([]), broken: design([image('i', 'icon:add')]) }
    const nodes = [remote('page'), remote('bare'), remote('broken'), remote('gone'), remote()]
    const { result, rerender } = renderHook(() => usePhonePageArtRegistry(nodes, documents))
    expect(result.current).toEqual({ bare: {} })
    await waitFor(() => expect(result.current).toEqual({ page: { 'icon:power': SVG }, bare: {} }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const settled = result.current
    rerender()
    expect(result.current).toBe(settled)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
