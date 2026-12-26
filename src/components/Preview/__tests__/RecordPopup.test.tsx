import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import RecordPopup from '../RecordPopup'
import { useGraphStore, type StudioNode } from '../../../state/graphStore'

afterEach(() => { cleanup(); useGraphStore.setState({ nodes: [], edges: [] }) })

describe('RecordPopup', () => {
  it('exports every LED of a 144-LED string, on its one row', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'out', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          label: 'LED output', nodeType: 'MatrixOutput', category: 'output',
          properties: { form: 'strip', ledCount: 144 }, inputs: [], outputs: [],
        },
      } as unknown as StudioNode],
      edges: [],
    })
    render(<RecordPopup onClose={() => {}} />)
    // 2048 px / 144 LEDs leaves the default 12 px an LED in place.
    expect(screen.getByText(/1728×12px/)).toBeDefined()
  })
})
