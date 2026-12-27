import { afterEach, describe, expect, it } from 'vitest'
import type { StudioNode } from '../../state/graphStore'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import { buildGraphDiagnostics, findDeployBlockingErrors } from '../validateGraph'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: definition.label, nodeType, category: definition.category,
      properties: { ...libraryDefaults(nodeType), ...properties }, inputs: definition.inputs, outputs: definition.outputs,
    },
  } as unknown as StudioNode
}

const FQBN = 'esp32:esp32:esp32s3'
const build = (board: Record<string, unknown> = {}) => [node('board-root', 'Board', board), node('dmx', 'DMXInput')]
const cards = (board: Record<string, unknown> = {}) =>
  buildGraphDiagnostics(build(board), [], { selectedFqbn: FQBN }).filter((card) => card.id.startsWith('network-config-'))
const blocking = (board: Record<string, unknown>) =>
  findDeployBlockingErrors(build(board), [], FQBN).filter((error) => /address|subnet/.test(error))
const credentials = (ssid: string, password: string) =>
  useNetworkCredentialsStore.getState().setCredentials('board-root', { ssid, password })

afterEach(() => useNetworkCredentialsStore.getState().removeCredentials('board-root'))

describe('a static address the sketch cannot use', () => {
  const fixed = { useDhcp: false, staticIp: '10.0.0.50', staticGateway: '10.0.0.1', staticSubnet: '255.255.255.0' }

  it('blocks the build when it is mistyped', () => {
    for (const bad of [{ staticIp: '10.0.0.300' }, { staticGateway: '10.0.0' }, { staticSubnet: 'x' }, { staticDns: '1.1' }]) {
      credentials('studio', 'password1')
      expect(blocking({ ...fixed, ...bad })).toHaveLength(1)
      expect(cards({ ...fixed, ...bad })).toMatchObject([{ severity: 'error', action: 'open-board-settings' }])
    }
  })

  it('says the sketch will use DHCP instead when one is left empty', () => {
    credentials('studio', 'password1')
    const [card] = cards({ ...fixed, staticIp: '' })
    expect(card).toMatchObject({ severity: 'warning' })
    expect(card.message).toContain('uses DHCP')
    expect(blocking({ ...fixed, staticIp: '' })).toEqual([])
  })

  it('says nothing with a complete address or with DHCP on', () => {
    credentials('studio', 'password1')
    expect(cards(fixed)).toEqual([])
    expect(cards({ staticIp: 'junk' })).toEqual([])
  })
})

describe('Wi-Fi details no network accepts', () => {
  const messages = () => cards().map((card) => card.message)

  it('counts the network name in bytes', () => {
    credentials('é'.repeat(17), 'password1')
    expect(messages()).toEqual([expect.stringContaining('34 bytes')])
    credentials('a'.repeat(32), 'password1')
    expect(messages()).toEqual([])
  })

  it('wants 8 to 63 characters of password, or none', () => {
    for (const bad of ['abc12', 'p'.repeat(64)]) {
      credentials('studio', bad)
      expect(messages()).toEqual([expect.stringContaining('Wi-Fi password')])
      expect(messages()[0]).not.toContain(bad)
    }
    for (const good of ['', 'p'.repeat(8), 'p'.repeat(63), 'a1'.repeat(32)]) {
      credentials('studio', good)
      expect(messages()).toEqual([])
    }
  })
})
