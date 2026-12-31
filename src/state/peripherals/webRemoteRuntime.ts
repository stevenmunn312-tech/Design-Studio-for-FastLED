/*
 * Live, transient state for Web Remote controls in the browser: what the
 * node's own mini remote and the phone preview have set each control to.
 *
 * Like the hardware input and display runtime stores it is neither persisted
 * nor undo-tracked: a board boots with every control at its start value, and
 * so does a reload. It is written by pointer gestures and read by the
 * evaluator on every frame, so it mutates its maps in place and never goes
 * through a store `set`; React readers subscribe to a per-node revision that
 * moves only when a value changes. See displayRuntimeStore.ts for the same
 * shape.
 *
 * The preview worker has a copy of its own, filled from the snapshot each
 * request carries: nothing in the worker writes a control.
 *
 * The page's live values go the other way: the last pass's, kept here for the
 * phone. They change on most frames, so they move no revision and a reader
 * polls them, as a phone does.
 */

import type { PhoneLiveItem, PhoneLiveValues } from '../displays/phoneLive'
import type { PhoneState } from './phonePage/phonePageHtml'
import { webRemoteStartState, type WebRemoteControl, type WebRemoteState } from './webRemote'

interface ControlRuntime {
  value: WebRemoteState
  /**
   * A press not yet seen by an evaluator pass. A tap that goes down and up
   * between two passes would otherwise never reach the graph; this keeps it
   * true for exactly one sample, the screen widget's `touchPending` rule.
   */
  pending: boolean
}

const remotes = new Map<string, Map<string, ControlRuntime>>()
const liveValues = new Map<string, PhoneLiveValues>()
const revisions = new Map<string, number>()
const listeners = new Map<string, Set<() => void>>()

function bump(nodeId: string) {
  revisions.set(nodeId, (revisions.get(nodeId) ?? 0) + 1)
  listeners.get(nodeId)?.forEach((listener) => listener())
}

function runtimeFor(nodeId: string, controlId: string, fallback: WebRemoteState): ControlRuntime {
  let controls = remotes.get(nodeId)
  if (!controls) {
    controls = new Map()
    remotes.set(nodeId, controls)
  }
  let runtime = controls.get(controlId)
  if (!runtime) {
    runtime = { value: fallback, pending: false }
    controls.set(controlId, runtime)
  }
  return runtime
}

/**
 * Set a control. A boolean `true` is a press that stays pending until a pass
 * samples it, so releasing it before the next frame still reaches the graph.
 */
export function writeWebRemoteControl(nodeId: string, controlId: string, value: WebRemoteState): void {
  const fresh = remotes.get(nodeId)?.get(controlId) === undefined
  const runtime = runtimeFor(nodeId, controlId, value)
  if (value === true) runtime.pending = true
  if (!fresh && runtime.value === value) return
  runtime.value = value
  bump(nodeId)
}

/** The value a control shows, or `fallback` when nobody has touched it. */
export function readWebRemoteControl(nodeId: string, controlId: string, fallback: WebRemoteState): WebRemoteState {
  return remotes.get(nodeId)?.get(controlId)?.value ?? fallback
}

/**
 * What the board answers a designed page: every control's value in list order,
 * placed or not, and the last reading of each live item. The list page is
 * answered with `c` alone. `spectrum` is whether the page asked for its bars.
 */
export function phoneState(
  nodeId: string,
  controls: readonly WebRemoteControl[],
  revision: string,
  live: readonly (PhoneLiveItem | null)[] = [],
  spectrum = false,
): PhoneState {
  const values = readPhoneLive(nodeId)
  return {
    r: revision,
    c: controls.map((control) => {
      const value = readWebRemoteControl(nodeId, control.id, webRemoteStartState(control))
      return typeof value === 'boolean' ? (value ? 1 : 0) : value
    }),
    ...(live.length > 0 ? { l: live.map((_, index) => values?.l[index] ?? null) } : {}),
    ...(spectrum ? { f: values?.f ?? null } : {}),
  }
}

/**
 * The value one evaluator pass reads. A pending press reads true once, even
 * if the finger has already left; every other read is the current value.
 */
export function sampleWebRemoteControl(nodeId: string, controlId: string, fallback: WebRemoteState): WebRemoteState {
  const runtime = remotes.get(nodeId)?.get(controlId)
  if (!runtime) return fallback
  if (runtime.pending) {
    runtime.pending = false
    return true
  }
  return typeof runtime.value === typeof fallback ? runtime.value : fallback
}

/** Every control's state by remote, copied so it can go to the preview worker. */
export type WebRemoteSnapshot = Map<string, Map<string, ControlRuntime>>

export function snapshotWebRemotes(): WebRemoteSnapshot {
  return new Map([...remotes].map(([nodeId, controls]) => (
    [nodeId, new Map([...controls].map(([id, runtime]) => [id, { ...runtime }]))]
  )))
}

/** Hold exactly what `snapshot` does, for the worker's next pass to sample. */
export function applyWebRemoteSnapshot(snapshot: WebRemoteSnapshot): void {
  remotes.clear()
  for (const [nodeId, controls] of snapshot) remotes.set(nodeId, controls)
}

/** Let go of presses already sent in a snapshot, so each is in one pass only. */
export function releaseWebRemotePresses(): void {
  for (const controls of remotes.values()) for (const runtime of controls.values()) runtime.pending = false
}

export function webRemoteRevision(nodeId: string): number {
  return revisions.get(nodeId) ?? 0
}

export function subscribeWebRemote(nodeId: string, listener: () => void): () => void {
  let set = listeners.get(nodeId)
  if (!set) {
    set = new Set()
    listeners.set(nodeId, set)
  }
  set.add(listener)
  return () => {
    set?.delete(listener)
    if (set?.size === 0) listeners.delete(nodeId)
  }
}

/** Forget one control (removed from the remote) so a later one with its id starts fresh. */
export function forgetWebRemoteControl(nodeId: string, controlId: string): void {
  if (remotes.get(nodeId)?.delete(controlId)) bump(nodeId)
}

/** Keep what a pass read for the live items of a remote's page. */
export function publishPhoneLive(nodeId: string, values: PhoneLiveValues): void {
  liveValues.set(nodeId, values)
}

/** The last values of a remote's live items, or null before the first pass. */
export function readPhoneLive(nodeId: string): PhoneLiveValues | null {
  return liveValues.get(nodeId) ?? null
}

/** Forget the live values of one remote, or of every remote. */
export function forgetPhoneLive(nodeId?: string): void {
  if (nodeId === undefined) liveValues.clear()
  else liveValues.delete(nodeId)
}

/** Clear one remote, or every remote. */
export function resetWebRemoteRuntime(nodeId?: string): void {
  forgetPhoneLive(nodeId)
  if (nodeId === undefined) {
    const ids = [...remotes.keys()]
    remotes.clear()
    ids.forEach(bump)
    return
  }
  if (remotes.delete(nodeId)) bump(nodeId)
}
