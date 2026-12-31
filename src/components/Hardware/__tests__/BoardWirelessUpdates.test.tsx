import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import BoardNetworkSettings from '../BoardNetworkSettings'
import BoardPopup from '../../Upload/BoardPopup'
import { NODE_LIBRARY, libraryDefaults } from '../../../state/nodeLibrary'
import { useGraphStore, type StudioNode } from '../../../state/graphStore'
import { getNetworkCredentials, useNetworkCredentialsStore } from '../../../state/peripherals/networkCredentials'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useUiStore } from '../../../state/uiStore'
import { findWirelessUpdateErrors } from '../../../utils/partValidation'
import { findBoardCompatibilityErrors } from '../../../utils/validateGraph'

const BOARD = 'board-root'
const ESP32 = 'esp32:esp32:esp32'

function board(properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'Board')!
  return {
    id: BOARD, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: def.label, nodeType: def.type, category: def.category, inputs: def.inputs, outputs: def.outputs,
      properties: { ...libraryDefaults(def.type), ...properties } },
  } as StudioNode
}
const boardProps = () => useGraphStore.getState().nodes[0].data.properties as Record<string, unknown>
const setPassword = (otaPassword: string) => useNetworkCredentialsStore.getState().setCredentials(BOARD, { otaPassword })

beforeEach(() => {
  localStorage.clear()
  useGraphStore.setState({ nodes: [board()], edges: [], activeGraphId: 'root' })
  useUiStore.setState({ activeBoardId: BOARD })
  useUploadStore.setState({
    helper: { ok: true, engine: 'fbuild', fbuild: true, arduinoCli: true }, portsScanned: true, busy: false,
    selectedFqbn: ESP32, selectedPort: 'COM7', overNetwork: false,
    ports: [{ address: 'COM7', label: 'USB Serial', protocol: 'serial', boards: [] }], refreshPorts: vi.fn(),
  })
})
afterEach(() => {
  cleanup()
  useNetworkCredentialsStore.getState().removeCredentials(BOARD)
})

describe('the Wireless updates switch', () => {
  it('is off to begin with, and turning it on makes a password kept out of the project', () => {
    render(<BoardNetworkSettings boardNodeId={BOARD} />)
    const toggle = screen.getByRole('checkbox', { name: 'Wireless updates' }) as HTMLInputElement
    expect(toggle.checked).toBe(false)
    expect(screen.queryByLabelText('Update password')).toBeNull()

    fireEvent.click(toggle)
    const password = getNetworkCredentials(BOARD).otaPassword!
    expect(password).toMatch(/^[A-Za-z0-9]{20}$/)
    expect(boardProps().wirelessUpdates).toBe(true)
    expect(JSON.stringify(boardProps())).not.toContain(password)
    expect((screen.getByLabelText('Update password') as HTMLInputElement).value).toBe(password)
  })

  it('keeps a password that is already there, and replaces a bad one on request', () => {
    setPassword('one-from-last-year')
    render(<BoardNetworkSettings boardNodeId={BOARD} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Wireless updates' }))
    expect(getNetworkCredentials(BOARD).otaPassword).toBe('one-from-last-year')

    fireEvent.change(screen.getByLabelText('Update password'), { target: { value: 'short' } })
    expect(screen.getByRole('alert').textContent).toMatch(/shorter than 12/)
    fireEvent.click(screen.getByRole('button', { name: 'Generate a password' }))
    expect(getNetworkCredentials(BOARD).otaPassword).toHaveLength(20)
  })

  it('is not offered on a board with no Wi-Fi, but can still be turned off there', () => {
    useUploadStore.setState({ selectedFqbn: 'arduino:avr:uno' })
    const { rerender } = render(<BoardNetworkSettings boardNodeId={BOARD} />)
    expect(screen.queryByRole('checkbox', { name: 'Wireless updates' })).toBeNull()
    useGraphStore.setState({ nodes: [board({ wirelessUpdates: true })] })
    rerender(<BoardNetworkSettings boardNodeId={BOARD} />)
    expect(screen.getByRole('checkbox', { name: 'Wireless updates' })).toBeTruthy()
  })
})

describe('the deploy gate', () => {
  it('stops a build whose board or password could take no update', () => {
    const on = [board({ wirelessUpdates: true })]
    expect(findWirelessUpdateErrors([board()], 'arduino:avr:uno')).toEqual([])
    expect(findWirelessUpdateErrors(on, ESP32)[0]).toMatch(/update password is empty/)
    setPassword('a-good-long-password')
    expect(findWirelessUpdateErrors(on, ESP32)).toEqual([])
    expect(findWirelessUpdateErrors(on, 'esp8266:esp8266:d1_mini')).toEqual([])
    // The UNO R4 WiFi has a radio, and no way to take a program over it.
    for (const fqbn of ['arduino:avr:uno', 'arduino:renesas_uno:unor4wifi']) {
      expect(findWirelessUpdateErrors(on, fqbn)).toHaveLength(1)
    }
    useNetworkCredentialsStore.getState().setCredentials(BOARD, { otaAddress: '192.168.1' })
    expect(findWirelessUpdateErrors(on, ESP32)[0]).toMatch(/not an IP address/)
  })

  it('says it once', () => {
    expect(findBoardCompatibilityErrors([board({ wirelessUpdates: true })], 'arduino:avr:uno').join())
      .not.toMatch(/Wi-Fi-capable/)
  })
})

describe('choosing the network as the port', () => {
  const select = () => document.querySelector('select') as HTMLSelectElement

  it('is offered beside the USB ports only while the switch is on', () => {
    render(<BoardPopup />)
    expect(Array.from(select().options, (option) => option.value)).toEqual(['COM7'])
    cleanup()
    useGraphStore.setState({ nodes: [board({ wirelessUpdates: true })] })
    render(<BoardPopup />)
    expect(Array.from(select().options, (option) => option.textContent)).toEqual(['USB Serial', 'Over the network'])
  })

  it('keeps the USB port behind the choice and names the board by its address', () => {
    setPassword('a-good-long-password')
    useNetworkCredentialsStore.getState().setCredentials(BOARD, { otaAddress: '192.168.1.44' })
    useGraphStore.setState({ nodes: [board({ wirelessUpdates: true })] })
    render(<BoardPopup />)
    fireEvent.change(select(), { target: { value: 'network' } })
    expect(useUploadStore.getState()).toMatchObject({ overNetwork: true, selectedPort: 'COM7' })
    expect(screen.getByText(/Over the network · 192\.168\.1\.44/)).toBeTruthy()

    fireEvent.change(select(), { target: { value: 'COM7' } })
    expect(useUploadStore.getState().overNetwork).toBe(false)
  })
})
