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

  it('does not call a clip audio reactive for sound shown only on a phone page', () => {
    const made = (id: string, nodeType: string, properties: object, inputs: object[] = []) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label: nodeType, nodeType, category: 'input', properties, inputs, outputs: [] },
    } as unknown as StudioNode)
    useGraphStore.setState({
      nodes: [
        made('audio', 'Audio', { sourceId: 'kind:microphone' }),
        made('r', 'WebRemoteInput', {}, [{ id: 'widget:bars:value', dataType: 'audio' }]),
        made('out', 'MatrixOutput', { form: 'strip', ledCount: 8 }),
      ],
      edges: [{ id: 'e1', source: 'audio', sourceHandle: 'audio', target: 'r', targetHandle: 'widget:bars:value' }],
    })
    render(<RecordPopup onClose={() => {}} />)
    expect(screen.queryByText(/reacts to audio/)).toBeNull()
  })
})
