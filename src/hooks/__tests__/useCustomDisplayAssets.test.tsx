import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPatternContentTrustForTests } from '../../state/patterns/patternTrust'
import { useCustomDisplayAssets } from '../useCustomDisplayAssets'
import { useGraphStore, type StudioNode, type StudioEdge } from '../../state/graphStore'
import { createDisplayDocument } from '../../state/displays/displayEditor'
import { bakeCustomDisplayAssets, type BakedCustomDisplayAssets } from '../../utils/bakeCustomDisplayAssets'
import { customDisplayAssetRequests, type BakedCustomDisplayAsset } from '../../state/displays/customDisplayResources'
import { createPhoneDocument } from '../../state/displays/phoneDocument'
import { clearPhonePageArtForTests } from '../../utils/phonePageArt'

vi.mock('../../utils/bakeCustomDisplayAssets', () => ({ bakeCustomDisplayAssets: vi.fn() }))

const screenNode = {
  id: 'screen', type: 'studioNode', position: { x: 0, y: 0 },
  data: { nodeType: 'TransportDisplay', label: 'Touch panel', category: 'output',
    properties: { tftLayout: 'Custom design', displayId: 'document' }, inputs: [], outputs: [] },
} as StudioNode

/** A panel with a design of its own. There is nothing to plug it into. */
function panelNode(id: string, displayId: string): StudioNode {
  return { ...screenNode, id, data: { ...screenNode.data, label: id,
    properties: { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId } } } as StudioNode
}

const nodes = [{ ...screenNode, data: { ...screenNode.data,
  properties: { partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'document' } } } as StudioNode]
const edges: StudioEdge[] = []

function documentWithArt(width = 2) {
  const document = createDisplayDocument('document')
  document.widgets = [{ id: 'art', type: 'Image/Icon', label: 'Art',
    bounds: { x: 0, y: 0, width, height: 1 },
    properties: { assetId: 'icon:power', tint: true } }]
  return document
}

function deferred() {
  let resolve!: (value: BakedCustomDisplayAssets) => void
  const promise = new Promise<BakedCustomDisplayAssets>((done) => { resolve = done })
  return { promise, resolve }
}

describe('firmware display asset preparation', () => {
  beforeEach(() => {
    vi.mocked(bakeCustomDisplayAssets).mockReset()
    clearPhonePageArtForTests()
    useGraphStore.setState({ trusted: true, displayDocuments: { document: documentWithArt() } })
  })

  /*
   * Keyed by the design, which is also what the emitted symbol names use.
   *
   * They used to be keyed by node, because two panels could show one document
   * and each needed an entry. A design belongs to its panel now, so the two
   * keys are the same thing and the document is the honest one: the artwork is
   * the screen's, not the glass's.
   */
  it('shares a bake between build consumers and keys finished bytes by design', async () => {
    const pending = deferred()
    vi.mocked(bakeCustomDisplayAssets).mockReturnValue(pending.promise)
    const first = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    const second = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    expect(first.result.current.pending).toBe(true)
    expect(second.result.current.assets).toBeUndefined()
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(1)
    const asset: BakedCustomDisplayAsset = {
      ...customDisplayAssetRequests(useGraphStore.getState().displayDocuments.document)[0],
      data: new Uint8Array([4, 8]),
    }
    await act(async () => pending.resolve({ assets: [asset], issues: [] }))
    expect(first.result.current.assets).toEqual({ document: [asset] })
    expect(second.result.current.assets).toEqual(first.result.current.assets)
  })

  it('discards late completions after a document-only edit', async () => {
    const old = deferred()
    const current = deferred()
    vi.mocked(bakeCustomDisplayAssets).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const { result } = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    act(() => useGraphStore.setState({ displayDocuments: { document: documentWithArt(3) } }))
    await act(async () => current.resolve({ assets: [], issues: [] }))
    expect(result.current.pending).toBe(false)
    await act(async () => old.resolve({ assets: [], issues: [{ code: 'asset-data', message: 'Old failure' }] }))
    expect(result.current.errors).toEqual([])
    expect(result.current.documents.document.widgets[0].bounds!.width).toBe(3)
  })

  it('keeps one failed bake from publishing partial assets for the others', async () => {
    const otherDocument = documentWithArt(3)
    useGraphStore.setState({ displayDocuments: { ...useGraphStore.getState().displayDocuments, other: otherDocument } })
    const pending = deferred()
    const otherAsset = { ...customDisplayAssetRequests(otherDocument)[0], data: new Uint8Array([1, 2, 3]) }
    vi.mocked(bakeCustomDisplayAssets).mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ assets: [otherAsset], issues: [] })
    // Two panels, two designs. Each bakes on its own, so a decoder still
    // working on the first cannot hold up the second.
    const sharedNodes = [...nodes, panelNode('other', 'other')]
    const { result } = renderHook(() => useCustomDisplayAssets(sharedNodes, true, edges))
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(2)
    await act(async () => pending.resolve({ assets: [], issues: [{ code: 'asset-data', message: 'Power: decoder failed' }] }))
    expect(result.current.errors).toEqual(['Touch panel: Power: decoder failed'])
    expect(result.current.assets).toEqual({})
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(2)
  })

  it('names unexpected bake rejections and permits retrying them', async () => {
    vi.mocked(bakeCustomDisplayAssets).mockRejectedValueOnce(new Error('Canvas unavailable'))
      .mockResolvedValueOnce({ assets: [], issues: [] })
    const { result } = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    await waitFor(() => expect(result.current.errors).toEqual(['Touch panel: could not prepare display images: Canvas unavailable']))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.errors).toEqual([])
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(2)
  })

  it('gates I/O on trust and removes cached bytes immediately when trust is revoked', async () => {
    // Untrusted means the project holds code this machine has not seen.
    clearPatternContentTrustForTests()
    useGraphStore.setState({ trusted: false, nodes: [{ id: 'untrusted-code', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Code', nodeType: 'Code', category: 'logic', properties: { code: 'from elsewhere' }, inputs: [], outputs: [] } }] as never })
    vi.mocked(bakeCustomDisplayAssets).mockResolvedValue({ assets: [], issues: [] })
    const { result } = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    expect(bakeCustomDisplayAssets).not.toHaveBeenCalled()
    expect(result.current.errors.join(' ')).toContain('until you trust this project')
    act(() => useGraphStore.setState({ trusted: true }))
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(1)
    clearPatternContentTrustForTests()
    act(() => useGraphStore.setState({ trusted: false }))
    expect(result.current.assets).toEqual({})
    expect(result.current.errors.join(' ')).toContain('until you trust this project')
  })

  it('retries failed preparation for both the capacity and upload consumers', async () => {
    vi.mocked(bakeCustomDisplayAssets).mockResolvedValueOnce({
      assets: [], issues: [{ code: 'asset-data', message: 'HTTP 404' }],
    }).mockResolvedValue({ assets: [], issues: [] })
    const first = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    const second = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    await waitFor(() => expect(first.result.current.errors).toEqual(['Touch panel: HTTP 404']))
    await waitFor(() => expect(second.result.current.errors).toEqual(first.result.current.errors))
    act(() => first.result.current.retry())
    await waitFor(() => expect(first.result.current.pending).toBe(false))
    await waitFor(() => expect(second.result.current.pending).toBe(false))
    expect(first.result.current.errors).toEqual([])
    expect(second.result.current.errors).toEqual([])
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(2)
  })

  it('does not fetch for an unsupported generator, or for a panel with no design', () => {
    renderHook(() => useCustomDisplayAssets(nodes, false, edges))
    renderHook(() => useCustomDisplayAssets([], true, []))
    // A panel that has not been given a screen emits no widgets, so there is
    // no artwork to fetch and nothing that can block a build.
    const bare = renderHook(() => useCustomDisplayAssets([panelNode('bare', '')], true, []))
    expect(bare.result.current.pending).toBe(false)
    expect(bare.result.current.errors).toEqual([])
    expect(bakeCustomDisplayAssets).not.toHaveBeenCalled()
  })

  it('returns missing-document and invalid-asset errors before fetching', () => {
    useGraphStore.setState({ displayDocuments: {} })
    const missing = renderHook(() => useCustomDisplayAssets(nodes, true, edges))
    expect(missing.result.current.errors.join(' ')).toContain('screen document is missing')
    const document = documentWithArt()
    document.widgets[0].properties.assetId = 'unknown-asset'
    act(() => useGraphStore.setState({ displayDocuments: { document } }))
    expect(missing.result.current.errors.join(' ')).toContain('unknown-asset')
    expect(bakeCustomDisplayAssets).not.toHaveBeenCalled()
  })

  it.each(['show', 'player'])('reports unsupported %s wiring before baking and responds to wire-only edits', async (generator) => {
    const masterType = generator === 'player' ? 'PatternMaster' : 'PatternSlideshow'
    const showNodes = [{ ...screenNode, data: { ...screenNode.data,
      properties: { partId: 'st7789v-xpt2046-touch-240x320', tftRotation: '90', tftLayout: 'Custom design', displayId: 'document' } } },
    ...['PatternCollection', masterType, 'MatrixOutput', 'TextValue',
      ...(generator === 'player' ? ['SDCard', 'Amplifier'] : [])].map((nodeType) => ({
      ...screenNode, id: nodeType, data: { ...screenNode.data, nodeType, properties: { patternIds: ['p'] } },
    })),
    // The panel carries the design. Rotation is its property — a 240x320 panel
    // rotated 90 degrees mounts as 320x240, matching the document's default
    // design size.
    ]
    const showEdges = [
      { id: '1', source: 'PatternCollection', sourceHandle: 'patternset', target: masterType, targetHandle: 'patternset' },
      { id: '2', source: masterType, sourceHandle: 'frame', target: 'MatrixOutput', targetHandle: 'frame' },
      // Only the bad widget wire (last) gets dropped by the rerender below.
      { id: '4', source: 'TextValue', sourceHandle: 'text', target: 'screen', targetHandle: 'widget:deleted:value' },
    ] as StudioEdge[]
    vi.mocked(bakeCustomDisplayAssets).mockResolvedValue({ assets: [], issues: [] })
    const { result, rerender } = renderHook(({ wires }) => useCustomDisplayAssets(showNodes, true, wires), { initialProps: { wires: showEdges } })
    expect(result.current.errors.join(' ')).toContain('widget:deleted:value')
    expect(bakeCustomDisplayAssets).not.toHaveBeenCalled()
    rerender({ wires: showEdges.slice(0, 2) })
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.errors).toEqual([])
    expect(bakeCustomDisplayAssets).toHaveBeenCalledTimes(1)
  })

  describe('a Web Remote page design', () => {
    const remote = (displayId: string) => ({ ...screenNode, id: 'remote', data: { ...screenNode.data,
      nodeType: 'WebRemoteInput', label: 'Web Remote', properties: { displayId } } }) as StudioNode
    const remoteNodes = [remote('page')]
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    const page = (assetId = 'icon:power') => {
      const document = createPhoneDocument('page', [])
      document.widgets = assetId ? [{ id: 'art', type: 'Image/Icon', label: 'Art',
        bounds: { x: 0, y: 0, width: 48, height: 48 }, properties: { assetId } }] : []
      return document
    }
    const serve = (body: string) => {
      const fetchMock = vi.fn(async () => new Response(body))
      vi.stubGlobal('fetch', fetchMock)
      return fetchMock
    }
    afterEach(() => vi.unstubAllGlobals())

    it('loads its art as SVG text, not through the panel raster path', async () => {
      serve(SVG)
      useGraphStore.setState({ displayDocuments: { page: page(), unused: { ...page(), displayId: 'unused' } } })
      const { result, rerender } = renderHook(() => useCustomDisplayAssets(remoteNodes, true, edges))
      expect(result.current.pending).toBe(true)
      expect(result.current.phoneArt).toEqual({})
      await waitFor(() => expect(result.current.pending).toBe(false))
      expect(result.current.phoneArt).toEqual({ page: { 'icon:power': SVG } })
      expect(result.current.assets).toEqual({})
      expect(bakeCustomDisplayAssets).not.toHaveBeenCalled()
      const art = result.current.phoneArt
      rerender()
      expect(result.current.phoneArt).toBe(art)
    })

    it('holds a build on art that did not load, and retries it', async () => {
      serve('<!doctype html>')
      useGraphStore.setState({ displayDocuments: { page: page() } })
      const { result } = renderHook(() => useCustomDisplayAssets(remoteNodes, true, edges))
      await waitFor(() => expect(result.current.pending).toBe(false))
      expect(result.current.errors).toEqual(['Web Remote: Could not load Power: the file is not an SVG image'])
      expect(result.current.phoneArt).toEqual({})
      serve(SVG)
      act(() => result.current.retry())
      await waitFor(() => expect(result.current.phoneArt).toEqual({ page: { 'icon:power': SVG } }))
      expect(result.current.errors).toEqual([])
    })

    it('waits for trust once for panels and pages alike', () => {
      const fetchMock = serve(SVG)
      clearPatternContentTrustForTests()
      useGraphStore.setState({ displayDocuments: { document: documentWithArt(), page: page() },
        trusted: false, nodes: [{ id: 'untrusted-code', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Code', nodeType: 'Code', category: 'logic', properties: { code: 'from elsewhere' }, inputs: [], outputs: [] } }] as never })
      const both = [...nodes, ...remoteNodes]
      const { result } = renderHook(() => useCustomDisplayAssets(both, true, edges))
      expect(result.current.errors).toEqual(['Display images are waiting until you trust this project.'])
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is ready at once without art, and fetches nothing when not building', () => {
      const fetchMock = serve(SVG)
      useGraphStore.setState({ displayDocuments: { page: page('') } })
      const bare = renderHook(() => useCustomDisplayAssets(remoteNodes, true, edges))
      expect(bare.result.current.pending).toBe(false)
      expect(bare.result.current.phoneArt).toEqual({ page: {} })
      bare.unmount()
      useGraphStore.setState({ displayDocuments: { page: page() } })
      const off = renderHook(() => useCustomDisplayAssets(remoteNodes, false, edges))
      expect(off.result.current.pending).toBe(false)
      expect(off.result.current.phoneArt).toEqual({})
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
