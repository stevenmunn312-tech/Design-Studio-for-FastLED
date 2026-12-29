// @vitest-environment jsdom
import { fireEvent, render, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import GraphHealthDrawer from '../GraphHealthDrawer'
import { ROOT_GRAPH_ID, useGraphStore, type StudioNode } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: def?.label ?? nodeType, nodeType, category: def?.category ?? 'input',
    properties: { ...libraryDefaults(nodeType), ...properties }, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [],
  } } as StudioNode
}
const sensor = (id: string, i2cAddress: string, extra: Record<string, unknown> = {}) => node(id, 'EnvironmentInput', {
  partId: 'adafruit-bme280-environment-sensor', i2cAddress, sdaPin: 21, sclPin: 22, ...extra,
})
const board = (id: string) => node(id, 'Board', { profileId: 'esp32-devkit-v1-30pin-esp32d' })

describe('I2C address repair with two boards', () => {
  it('offers Board 1 an address that only Board 2 uses, and sets it', () => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    useUiStore.setState({ graphHealthOpen: true, workspaceMode: 'graph', activeBoardId: 'board-root', designWorkspaceView: { kind: 'graph' } })
    useGraphStore.getState().loadGraph([
      board('board-root'), board('board-2'),
      sensor('env-a', '0x77'), sensor('env-b', '0x77'), sensor('env-c', '0x76', { boardId: 'board-2' }),
    ], [], { activeGraphId: ROOT_GRAPH_ID, graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } } })
    render(<GraphHealthDrawer />)
    const card = [...document.querySelectorAll('article')].find((article) => /Use 0x76/.test(article.textContent ?? ''))!
    fireEvent.click(within(card).getByRole('button', { name: 'Use 0x76' }))
    const moved = useGraphStore.getState().nodes.find((entry) => entry.id === 'env-b')
    expect((moved?.data.properties as { i2cAddress: string }).i2cAddress).toBe('0x76')
  })
})
