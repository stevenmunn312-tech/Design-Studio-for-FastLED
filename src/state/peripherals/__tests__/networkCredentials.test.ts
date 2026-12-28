// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'design-studio-for-fastled.network-credentials.v1'

describe('networkCredentials storage', () => {
  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('still updates credentials when storage refuses the write', async () => {
    const { useNetworkCredentialsStore } = await import('../networkCredentials')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError')
    })

    expect(() => useNetworkCredentialsStore.getState().setCredentials('dmx', { ssid: 'studio' })).not.toThrow()
    expect(useNetworkCredentialsStore.getState().byNodeId.dmx).toEqual({ ssid: 'studio', password: '' })

    expect(() => useNetworkCredentialsStore.getState().removeCredentials('dmx')).not.toThrow()
    expect(useNetworkCredentialsStore.getState().byNodeId.dmx).toBeUndefined()
  })

  it('remembers a board\'s MQTT broker beside its Wi-Fi, and only fields of the right kind', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      'board-root': { ssid: 'den', password: 'wifi', mqttHost: 'ha.local', mqttPort: 1884, mqttUser: 'board', mqttPassword: 'broker' },
      'board-2': { ssid: 'den', mqttHost: 7, mqttPort: '1884', mqttUser: null, mqttPassword: ['x'] },
    }))
    const { useNetworkCredentialsStore } = await import('../networkCredentials')
    const { mqttBrokerOf } = await import('../mqttBroker')
    const stored = useNetworkCredentialsStore.getState().byNodeId
    expect(stored['board-root']).toEqual({
      ssid: 'den', password: 'wifi', mqttHost: 'ha.local', mqttPort: 1884, mqttUser: 'board', mqttPassword: 'broker',
    })
    expect(stored['board-2']).toEqual({ ssid: 'den', password: '' })
    expect(mqttBrokerOf(stored['board-2'])).toEqual({ host: '', port: 1883, username: '', password: '' })

    // A change to one field keeps the others, and reaches storage.
    useNetworkCredentialsStore.getState().setCredentials('board-root', { mqttHost: '192.168.1.10' })
    expect(JSON.parse(localStorage.getItem(KEY)!)['board-root']).toMatchObject({ ssid: 'den', mqttHost: '192.168.1.10', mqttPassword: 'broker' })
  })

  it('starts empty when storage is unreadable or holds a damaged value', async () => {
    localStorage.setItem(KEY, '{not json')
    const damaged = await import('../networkCredentials')
    expect(damaged.useNetworkCredentialsStore.getState().byNodeId).toEqual({})

    vi.resetModules()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    const blocked = await import('../networkCredentials')
    expect(blocked.useNetworkCredentialsStore.getState().byNodeId).toEqual({})
  })
})
