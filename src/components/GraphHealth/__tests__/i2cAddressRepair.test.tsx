import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, within } from '@testing-library/react'
import GraphHealthDrawer from '../GraphHealthDrawer'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition?.label ?? nodeType, nodeType, category: definition?.category ?? 'input',
      properties: { ...libraryDefaults(nodeType), ...properties },
      inputs: definition?.inputs ?? [], outputs: definition?.outputs ?? [],
    },
  } as StudioNode
}

const sensor = (id: string) => node(id, 'EnvironmentInput', {
  partId: 'adafruit-bme280-environment-sensor', i2cAddress: '0x77', sdaPin: 21, sclPin: 22,
})

describe('Graph Health I2C address repair', () => {
  beforeEach(() => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    useUiStore.setState({ graphHealthOpen: true, workspaceMode: 'graph', designWorkspaceView: { kind: 'graph' } })
    useGraphStore.getState().loadGraph([sensor('env-a'), sensor('env-b')], [], {
      activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
    })
  })

  it('moves the clashing sensor to its free strap address', () => {
    const { getByText, queryByText } = render(<GraphHealthDrawer />)
    const card = getByText('Two I2C devices answer to the same address').closest('article')!
    fireEvent.click(within(card).getByRole('button', { name: 'Use 0x76' }))
    const props = (id: string) => useGraphStore.getState().nodes.find((entry) => entry.id === id)?.data.properties
    expect(props('env-b')?.i2cAddress).toBe('0x76')
    expect(props('env-a')?.i2cAddress).toBe('0x77')
    expect(queryByText('Two I2C devices answer to the same address')).toBeNull()
  })
})
