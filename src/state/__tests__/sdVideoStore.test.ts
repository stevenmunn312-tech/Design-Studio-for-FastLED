import { describe, expect, it } from 'vitest'
import { deleteSdVideo, getSdVideoBytes, loadSdVideo, saveSdVideo } from '../sdVideoStore'

// A valid `.sdv` header is not needed here: these clips never leave memory.
const clip = (byte: number) => new Uint8Array([byte, byte, byte])

describe('SD video store', () => {
  it('gives a deleted clip back when its record returns by undo', async () => {
    await saveSdVideo('undo', clip(7))
    await deleteSdVideo('undo')
    expect(getSdVideoBytes('undo')).toBeNull()

    expect(Array.from((await loadSdVideo('undo'))!)).toEqual([7, 7, 7])
    expect(getSdVideoBytes('undo')).not.toBeNull()
  })

  it('keeps a clip saved again under a deleted id', async () => {
    await saveSdVideo('again', clip(1))
    await deleteSdVideo('again')
    await saveSdVideo('again', clip(2))
    expect(Array.from((await loadSdVideo('again'))!)).toEqual([2, 2, 2])
  })

  it('has nothing for a clip that was never stored', async () => {
    await deleteSdVideo('never')
    expect(await loadSdVideo('never')).toBeNull()
  })
})
