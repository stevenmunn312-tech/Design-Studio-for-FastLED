import { describe, expect, it } from 'vitest'
import { playerPositionMs, usePlayerTransport } from '../playerTransport'

// A Music Player's patterns run on the track position. posMs follows the
// audio element's timeupdate events, about four a second, so reading it made
// the patterns step four times a second whatever the frame rate.
describe('playerPositionMs', () => {
  const show = { nodeId: 'pg', title: 'Show', durationMs: 1000, hasPrev: false, hasNext: false, toggle() {}, seek() {}, prev() {}, next() {} }

  it('reads the local player live, between its timeupdate events', () => {
    let live = 1234.5
    const state = { transport: null, posMs: 1000, localClock: () => live }
    expect(playerPositionMs(state)).toBe(1234.5)
    live = 1251.2
    expect(playerPositionMs(state)).toBe(1251.2)
  })

  it('keeps a show transport on its own position, and falls back without a clock', () => {
    expect(playerPositionMs({ transport: show, posMs: 500, localClock: () => 9999 })).toBe(500)
    expect(playerPositionMs({ transport: null, posMs: 700, localClock: null })).toBe(700)
    expect(playerPositionMs({ transport: null, posMs: 700, localClock: () => Number.NaN })).toBe(700)
  })
})

// The preview player read only the latest command when it ran, so a second
// press dispatched in the same frame (two players, or a worker answer carrying
// both) was lost.
describe('player control commands', () => {
  const press = (sourceId: string, change: Partial<{ playPause: boolean; next: boolean }>) =>
    ({ sourceId, playPause: false, previous: false, next: false, ...change })

  it('keeps every command dispatched before the player takes them', () => {
    const transport = usePlayerTransport.getState()
    transport.takeControls()
    transport.dispatchControls(press('a', { next: true }))
    transport.dispatchControls(press('b', { playPause: true }))
    expect(usePlayerTransport.getState().takeControls().map((command) => command.sourceId)).toEqual(['a', 'b'])
    expect(usePlayerTransport.getState().takeControls()).toEqual([])
  })

  it('drops the oldest once nothing takes them', () => {
    const transport = usePlayerTransport.getState()
    transport.takeControls()
    for (let i = 0; i < 40; i++) transport.dispatchControls(press(`p${i}`, { next: true }))
    const taken = usePlayerTransport.getState().takeControls()
    expect(taken).toHaveLength(16)
    expect(taken.at(-1)?.sourceId).toBe('p39')
  })
})
