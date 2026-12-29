import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import ImageNodeBody from '../ImageNodeBody'
import { useGraphStore } from '../../../../state/graphStore'
import { useUiStore } from '../../../../state/uiStore'

function pick(header: string) {
  vi.stubGlobal('ImageDecoder', undefined)
  vi.stubGlobal('Image', class {
    width = 1; height = 1; onload: null | (() => void) = null; onerror = null
    set src(_value: string) { queueMicrotask(() => this.onload?.()) }
  })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => {}, clearRect: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }),
  } as never)
  useGraphStore.setState({ nodes: [{
    id: 'i', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: 'Image', nodeType: 'Image', category: 'input', properties: {}, inputs: [], outputs: [] },
  }] as never, edges: [], activeGraphId: 'root' } as never)
  useUiStore.setState({ statusText: 'Ready', statusLevel: 'idle' })
  const { container } = render(<ImageNodeBody nodeId="i" />)
  const bytes = new TextEncoder().encode(header)
  const file = new File([bytes], 'picture.webp', { type: 'image/webp' })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer })
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } })
}

const image = () => (useGraphStore.getState().nodes[0].data.properties as { image?: unknown }).image

describe('ImageNodeBody WebP without ImageDecoder', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('loads a single-frame file as a still', async () => {
    pick('RIFF\u0010\u0000\u0000\u0000WEBPVP8 ')
    await waitFor(() => expect(image()).toBeTruthy())
    expect(useUiStore.getState().statusLevel).toBe('idle')
  })

  it('still says an animated one cannot be decoded', async () => {
    pick('RIFF\u0010\u0000\u0000\u0000WEBPVP8X\u000a\u0000\u0000\u0000\u0002')
    await waitFor(() => expect(useUiStore.getState().statusLevel).toBe('error'))
    expect(image()).toBeUndefined()
  })
})
