// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  removeOfflineInstall,
  servedByDesktopApp,
  updateIsArriving,
  type CacheStore,
  type UpdateRegistration,
} from '../appUpdate'

function registration(over: Partial<UpdateRegistration> = {}): UpdateRegistration {
  return { installing: null, waiting: null, update: vi.fn(async () => undefined), ...over }
}

describe('updateIsArriving', () => {
  it('is false on a first install, without asking for an update', async () => {
    const reg = registration()
    expect(await updateIsArriving({ controller: null, getRegistration: async () => reg })).toBe(false)
    expect(reg.update).not.toHaveBeenCalled()
  })

  it('is false when the check finds nothing new', async () => {
    const reg = registration()
    expect(await updateIsArriving({ controller: {}, getRegistration: async () => reg })).toBe(false)
    expect(reg.update).toHaveBeenCalledOnce()
  })

  it('is true when a new worker is already installing', async () => {
    const reg = registration({ installing: {} })
    expect(await updateIsArriving({ controller: {}, getRegistration: async () => reg })).toBe(true)
    expect(reg.update).not.toHaveBeenCalled()
  })

  it('is true when the check starts an install', async () => {
    const reg = registration()
    reg.update = vi.fn(async () => { reg.installing = {} })
    expect(await updateIsArriving({ controller: {}, getRegistration: async () => reg })).toBe(true)
  })

  it('does not hold the app when the check never answers or fails', async () => {
    const hung = registration({ update: () => new Promise(() => {}) })
    expect(await updateIsArriving({ controller: {}, getRegistration: async () => hung }, 20)).toBe(false)
    const failing = registration({ update: async () => { throw new Error('offline') } })
    expect(await updateIsArriving({ controller: {}, getRegistration: async () => failing }, 20)).toBe(false)
    expect(await updateIsArriving({ controller: {}, getRegistration: () => new Promise(() => {}) }, 20)).toBe(false)
  })
})

function cacheStore(keys: string[]): CacheStore & { left: string[] } {
  const store = {
    left: [...keys],
    keys: async () => [...store.left],
    delete: vi.fn(async (key: string) => {
      store.left = store.left.filter((k) => k !== key)
      return true
    }),
  }
  return store
}

describe('removeOfflineInstall', () => {
  it('unregisters every worker, empties every cache and asks for a reload when a worker served the page', async () => {
    const workers = [{ unregister: vi.fn(async () => true) }, { unregister: vi.fn(async () => true) }]
    const caches = cacheStore(['workbox-precache-v2', 'workbox-runtime'])
    expect(await removeOfflineInstall({ controller: {}, getRegistrations: async () => workers }, caches)).toBe(true)
    for (const worker of workers) expect(worker.unregister).toHaveBeenCalledOnce()
    expect(caches.left).toEqual([])
  })

  it('needs no reload when no worker served the page', async () => {
    const worker = { unregister: vi.fn(async () => true) }
    const caches = cacheStore(['workbox-precache-v2'])
    expect(await removeOfflineInstall({ controller: null, getRegistrations: async () => [worker] }, caches)).toBe(false)
    expect(worker.unregister).toHaveBeenCalledOnce()
    expect(caches.left).toEqual([])
  })

  it('opens on what it has when removal fails or does not answer', async () => {
    expect(await removeOfflineInstall(undefined, undefined)).toBe(false)
    const refusing = { unregister: async () => { throw new Error('denied') } }
    expect(await removeOfflineInstall({ controller: {}, getRegistrations: async () => [refusing] }, undefined)).toBe(true)
    expect(await removeOfflineInstall({ controller: {}, getRegistrations: () => new Promise(() => {}) }, undefined, 20)).toBe(false)
  })
})

describe('servedByDesktopApp', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('reads the helper address the desktop app sets', () => {
    expect(servedByDesktopApp()).toBe(false)
    vi.stubGlobal('window', {})
    expect(servedByDesktopApp()).toBe(false)
    vi.stubGlobal('window', { __FLS_HELPER_ORIGIN__: 'http://127.0.0.1:51234' })
    expect(servedByDesktopApp()).toBe(true)
  })
})

describe('the offline install', () => {
  // vite-plugin-pwa turns these on for `autoUpdate` only while it injects the
  // registration itself. src/main.tsx registers the worker, so the build must
  // state them: without them an update waits until every tab has closed.
  it('lets a new build take over without waiting for every tab to close', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const config = readFileSync(resolve(__dirname, '../../../vite.config.ts'), 'utf8')
    expect(config).toMatch(/injectRegister:\s*false/)
    expect(config).toMatch(/skipWaiting:\s*true/)
    expect(config).toMatch(/clientsClaim:\s*true/)
  })
})
