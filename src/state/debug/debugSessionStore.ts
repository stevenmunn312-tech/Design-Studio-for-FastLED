// What the user has entered on each Debug node this session: meter readings
// and ticked isolation steps. Never persisted, like the node itself.

import { create } from 'zustand'
import type { MeterReadings } from './debugProfile'

interface DebugSessionState {
  readings: Record<string, MeterReadings>
  isolated: Record<string, Record<number, boolean>>
  /** The part each node's entries were made about. */
  parts: Record<string, string>
  /** Name the part a node now tests. A different part from before drops the
   *  node's readings and ticks, and returns true. */
  claim: (debugNodeId: string, partId: string) => boolean
  /** Forget what was seen during a probe run, before the next one. */
  clearProbeAnswers: (debugNodeId: string) => void
  setReading: (debugNodeId: string, stepId: string, value: number | boolean | string | undefined) => void
  setIsolated: (debugNodeId: string, index: number, done: boolean) => void
  clear: (debugNodeId: string) => void
}

const NO_READINGS: MeterReadings = {}
const NO_TICKS: Record<number, boolean> = {}

export const useDebugSessionStore = create<DebugSessionState>((set, get) => ({
  readings: {},
  isolated: {},
  parts: {},
  claim: (debugNodeId, partId) => {
    const previous = get().parts[debugNodeId]
    if (previous === partId) return false
    if (previous !== undefined) get().clear(debugNodeId)
    set((s) => ({ parts: { ...s.parts, [debugNodeId]: partId } }))
    return previous !== undefined
  },
  clearProbeAnswers: (debugNodeId) => set((s) => {
    const kept = Object.entries(s.readings[debugNodeId] ?? {}).filter(([id]) => !id.startsWith('probe-'))
    return { readings: { ...s.readings, [debugNodeId]: Object.fromEntries(kept) } }
  }),
  setReading: (debugNodeId, stepId, value) => set((s) => {
    const next = { ...(s.readings[debugNodeId] ?? {}) }
    if (value === undefined) delete next[stepId]
    else next[stepId] = value
    return { readings: { ...s.readings, [debugNodeId]: next } }
  }),
  setIsolated: (debugNodeId, index, done) => set((s) => ({
    isolated: { ...s.isolated, [debugNodeId]: { ...(s.isolated[debugNodeId] ?? {}), [index]: done } },
  })),
  clear: (debugNodeId) => set((s) => {
    const readings = { ...s.readings }
    const isolated = { ...s.isolated }
    delete readings[debugNodeId]
    delete isolated[debugNodeId]
    return { readings, isolated }
  }),
}))

export function readingsFor(state: DebugSessionState, debugNodeId: string): MeterReadings {
  return state.readings[debugNodeId] ?? NO_READINGS
}

export function isolatedFor(state: DebugSessionState, debugNodeId: string): Record<number, boolean> {
  return state.isolated[debugNodeId] ?? NO_TICKS
}
