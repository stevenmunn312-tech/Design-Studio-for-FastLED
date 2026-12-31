import { describe, expect, it } from 'vitest'
import { describePort, type PortStatusInput } from '../portStatus'
import type { BackendHealth, SerialPort } from '../backendClient'

const helper = { ok: true } as BackendHealth
const com6: SerialPort = { address: 'COM6', label: 'COM6', protocol: 'serial', boards: [] }
const com7: SerialPort = { address: 'COM7', label: 'COM7 (CH340)', protocol: 'serial', boards: [] }

function port(input: Partial<PortStatusInput>) {
  return describePort({ helper, selectedPort: '', ports: [], portsScanned: true, ...input })
}

describe('describePort over the network', () => {
  it('names the address and ignores the USB port', () => {
    const status = port({ selectedPort: 'COM6', portsScanned: false, networkHost: 'lamp.local' })
    expect(status.state).toBe('connected')
    expect(status.text).toBe('Over the network · lamp.local')
  })

  it('is not ready without the build tools or a usable password', () => {
    expect(port({ helper: null, networkHost: 'lamp.local' }).state).toBe('offline')
    expect(port({ helper: undefined, networkHost: 'lamp.local' }).state).toBe('checking')
    expect(port({ networkHost: null }).state).toBe('none')
  })
})

describe('describePort', () => {
  it('names a remembered but absent port as selected and disconnected', () => {
    const status = port({ selectedPort: 'COM6', ports: [com7] })
    expect(status.state).toBe('disconnected')
    expect(status.text).toBe('COM6 selected · disconnected')
    expect(status.detail).toMatch(/refresh ports/i)
  })

  it('calls a port connected only when the last scan found it', () => {
    const status = port({ selectedPort: 'COM6', ports: [com6] })
    expect(status.state).toBe('connected')
    expect(status.text).toBe('COM6 · connected')
  })

  it('uses the port’s own label once it is present', () => {
    expect(port({ selectedPort: 'COM7', ports: [com7] }).text).toBe('COM7 (CH340) · connected')
  })

  it('does not call a port disconnected before any scan has returned', () => {
    const status = port({ selectedPort: 'COM6', portsScanned: false })
    expect(status.state).toBe('checking')
    expect(status.text).toBe('COM6 selected · checking')
    expect(port({ selectedPort: 'COM6', helper: undefined }).state).toBe('checking')
  })

  it('does not claim either way while the helper is offline', () => {
    const status = port({ selectedPort: 'COM6', helper: null, ports: [com6] })
    expect(status.state).toBe('offline')
    expect(status.text).toBe('COM6 selected · build tools off')
    expect(status.text).not.toMatch(/\bconnected\b/)
  })

  it('says when nothing is selected, and why when no board is plugged in', () => {
    expect(port({}).text).toBe('No port selected')
    expect(port({}).detail).toMatch(/plug the board in/i)
    expect(port({ ports: [com6] }).detail).toMatch(/pick/i)
  })


  // A cable with no data wires lists no port, and nothing on screen can show
  // that. It is said wherever a board was expected and none appeared.
  it('suggests another cable when a board should be there and is not', () => {
    expect(port({}).detail).toMatch(/some USB cables only charge/)
    expect(port({ selectedPort: 'COM6', ports: [] }).detail).toMatch(/some USB cables only charge/)
    // Not when a port is there to pick, or the board is connected.
    expect(port({ ports: [com6] }).detail).not.toMatch(/cable/)
    expect(port({ selectedPort: 'COM6', ports: [com6] }).detail).not.toMatch(/cable/)
  })
})
