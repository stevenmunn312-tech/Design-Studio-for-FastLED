// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import DataLanesSection from '../DataLanesSection'
import { useGraphStore } from '../../../../state/graphStore'
import { useUploadStore } from '../../../../state/upload/uploadStore'
import { boardPartition } from '../../../../build/boardPartition'
import { boardProfileById } from '../../../../build/boards/boardProfiles'
import { splitAcrossPinsForGraph } from '../../../../build/pins/splitAcrossPins'

const node = (id: string, nodeType: string, properties: Record<string, unknown>) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
})

describe('DataLanesSection with two boards', () => {
  afterEach(cleanup)

  it.each([
    ['esp32-devkit-v1-30pin-esp32d', 'espressif-esp32-s3-devkitc-1'],
    ['espressif-esp32-s3-devkitc-1', 'teensy-4-0'],
  ])('picks lane pins from the output’s own board (first %s, second %s)', (first, second) => {
    const out = { boardId: 'board-2', width: 16, height: 16, chipset: 'WS2812B', pin: 4 }
    useGraphStore.setState({
      nodes: [
        node('board-root', 'Board', { profileId: first }),
        node('board-2', 'Board', { profileId: second }),
        node('out', 'MatrixOutput', out),
      ] as never, edges: [], graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } }, activeGraphId: 'root',
    } as never)
    const profile = boardProfileById(second)!
    const fqbn = profile.compatibleFqbns[0]
    useUploadStore.setState({ selectedFqbn: fqbn })

    const partition = boardPartition(useGraphStore.getState().nodes, [], 'board-2')
    const expected = splitAcrossPinsForGraph(profile, fqbn, partition.nodes, 'out', { lanes: 2 })
    expect(expected.ok).toBe(true)

    render(<DataLanesSection nodeId="out" nodeLabel="out" properties={out} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'out data lanes' }), { target: { value: '2' } })
    const stored = useGraphStore.getState().nodes.find((entry) => entry.id === 'out')!.data.properties.lanePins
    expect(stored).toEqual(expected.ok ? expected.lanePins : null)
  })
})
