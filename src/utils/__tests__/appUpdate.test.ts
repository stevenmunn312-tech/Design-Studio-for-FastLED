// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { updateIsArriving, type UpdateRegistration } from '../appUpdate'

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
