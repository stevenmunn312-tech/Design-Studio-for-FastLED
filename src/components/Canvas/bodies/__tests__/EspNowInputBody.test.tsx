import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import HardwareInputBody from '../HardwareInputBody'
import { NODE_LIBRARY, libraryDefaults } from '../../../../state/nodeLibrary'
import { useGraphStore, type StudioNode } from '../../../../state/graphStore'
import { espNowSenderSketch } from '../../../../state/peripherals/espNowInput'
import { useHardwareInputStore } from '../../../../state/peripherals/hardwareInputStore'
import { unpluggedPreviewKey } from '../../../../state/peripherals/sensorPreview'

const writeText = vi.fn<(text: string) => Promise<void>>()

beforeEach(() => {
  writeText.mockReset().mockResolvedValue()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const def = NODE_LIBRARY.find((entry) => entry.type === 'EspNowInput')!
  useGraphStore.setState({ edges: [], nodes: [{
    id: 'room', type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType: def.type, category: def.category, inputs: def.inputs, outputs: def.outputs,
      properties: { ...libraryDefaults(def.type), channel: 6, valueNumber: 3 } },
  } as StudioNode] })
})
afterEach(cleanup)

describe('ESP-NOW Input body', () => {
  it('copies the sender code with this node\'s channel and value number', async () => {
    render(<HardwareInputBody nodeId="room" nodeType="EspNowInput" />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy sender code' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(espNowSenderSketch({ channel: 6, valueNumber: 3 }))
  })

  it('says so when the browser refuses the copy', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    render(<HardwareInputBody nodeId="room" nodeType="EspNowInput" />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy sender code' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeTruthy()
  })

  it('can lose the signal', () => {
    render(<HardwareInputBody nodeId="room" nodeType="EspNowInput" />)
    fireEvent.click(screen.getByRole('button', { name: /lose signal/i }))
    expect(useHardwareInputStore.getState().button.get(unpluggedPreviewKey('room'))).toBe(true)
  })
})
