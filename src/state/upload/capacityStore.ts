import { create } from 'zustand'
import { cancelCompileCheck, compileCheck, type CompileCheckResult } from '../../utils/backendClient'

// Controller-capacity meter: a compile-only build against the helper, so a
// PatternCollection -> PatternMaster -> MatrixOutput show on a small board
// reports real flash/SRAM headroom instead of guessing until Upload fails.
//
// **User-initiated.** It used to run itself, debounced, after every graph or
// board change — an ambient "will it fit" signal, and a full board compile per
// edit pause to produce it. Two costs killed that: the obvious one (a real
// toolchain build, repeatedly, for a question nobody asked yet), and a sharper
// one — the helper serializes builds on one project directory, so a background
// check could take the lock and put itself *ahead of the user's own Upload*,
// which then sat waiting on a build it never asked for. Nothing compiles here
// now unless someone presses Check.
//
// The consequence is that a reading can describe an older graph, and saying so
// is the whole job of `stale`: `setTarget` publishes what *would* be built now,
// and any reading measured against a different target is marked out of date
// rather than left on screen looking current.
//
// `status` covers the "no trustworthy number yet" states; once a check
// completes, `result` (from `/api/compile-check`) carries whether it actually
// fit (`result.ok && !result.overflow`), overflowed (`result.overflow`), was
// never compiled because the helper was busy with another build
// (`result.busy`), or hit an unrelated compile error — the meter renders all of
// them from the status plus those flags, rather than needing a status value per
// outcome.
export type CapacityStatus =
  /** Nothing has been measured for this graph yet. The meter offers a check
   *  rather than a number; it is the normal resting state now that checks are
   *  user-initiated, not an error. */
  | 'idle'
  | 'checking'
  /** `result` describes exactly what would be built right now. */
  | 'measured'
  /** `result` is real but was measured against a different graph, board, or
   *  engine — shown, labelled, never treated as current (in particular an
   *  overflow this stale must not block an upload of a design that has since
   *  been shrunk). */
  | 'stale'
  | 'toolchain-missing'
  | 'preparing'
  /** Display images are waiting for the project to be trusted. Nothing has
   *  failed, and the Trust button beside it is the whole of the fix. */
  | 'awaiting-trust'
  | 'preparation-failed'
  /** The graph itself will not build — Graph Health says why, in full, and
   *  this is deliberately not a second copy of that sentence. */
  | 'blocked-by-graph'
  /** There is no sketch to build yet, so there is deliberately no number.
   *  Distinct from a stale reading: a graph that stopped being buildable used
   *  to leave the previous reading on screen, from a different design, looking
   *  current. */
  | 'nothing-to-measure'

/** What the measured sketch actually is. A reading is only meaningful against
 *  its subject — an SD show flashes the player, which pulls in the audio and
 *  SD libraries plus a buffer per pattern, and is always the larger binary. */
export type CapacitySubject = 'sketch' | 'player'

/** `generating` — writing the sketch in the browser; `compiling` — the helper
 *  is building it; `waiting` — the helper was busy with another build and the
 *  check will ask again shortly. */
export type CapacityCheckPhase = 'generating' | 'compiling' | 'waiting'

/** Everything needed to run a check, published by `CapacityWatcher` as the
 *  graph and board change. Held in the store so the surfaces that offer the
 *  check — a chip under the preview, a button in the deploy popup — can ask
 *  for one without knowing how to generate a sketch. */
export interface CapacityTarget {
  /** Builds the sketch a check compiles. `null` when there is nothing to build
   *  or asset preparation blocks it. Called only when a check runs: for a large
   *  pattern collection generation takes seconds, so it must never run on an
   *  ordinary edit just to keep this target current. */
  generate: (() => string | Promise<string>) | null
  /** Fingerprint of everything `generate` reads, standing in for its output in
   *  the staleness test. A change here may still produce the same sketch; the
   *  meter then calls a reading stale that is not, which is the safe side. */
  inputKey: string
  /** Asset preparation happens before a compile target can be published. */
  preparing?: boolean
  /** Preparation is waiting on trust rather than failing. */
  awaitingTrust?: boolean
  preparationError?: string
  /** True when validation, not asset preparation, is what stopped the
   *  build being measurable. Reported rather than restated: the reason
   *  belongs in Graph Health, which already carries it. */
  blockedByGraph?: boolean
  fqbn: string
  toolchainReady: boolean
  engineTag?: string
  subject: CapacitySubject
  /** The module's flash size, when the board profile records one. Part of the
   *  reading: the same sketch on the same FQBN measures against a different
   *  ceiling on an N8 than on an N16, so it belongs in the key too. */
  flashMb?: number
  /** Whether `Serial` goes to the native USB port. Part of the build, so part
   *  of the reading. */
  usbCdcOnBoot?: boolean
  /** Identity of everything a reading depends on — the staleness test. */
  key: string
}

interface CapacityState {
  status: CapacityStatus
  /** Most recent completed check. Kept when it goes stale so the meter can
   *  still show the old numbers, labelled as out of date. */
  result: CompileCheckResult | null
  /** The result before the current one, only when it was for the same board
   *  target — lets callers (e.g. Pattern Collection) show "since last check"
   *  deltas after adding/removing a pattern. */
  previousResult: CompileCheckResult | null
  /** What `result` was measured against, for the meter to name. */
  subject: CapacitySubject
  /** What a check would build right now, or `null` before anything is known. */
  target: CapacityTarget | null
  /** When the current (or most recent) check was pressed. One clock for every
   *  surface that shows the elapsed time, so the status bar and the Output tab
   *  cannot disagree, and a remount does not restart the count. */
  checkStartedAt: number | null
  /** What a running check is doing, for the Output tab to say in words. A
   *  first toolchain build takes minutes and the helper streams nothing back,
   *  so naming the step is the only progress there is. `null` when idle. */
  checkPhase: CapacityCheckPhase | null
  /** How long the most recent completed check took, end to end. */
  lastCheckMs: number | null

  /** Publish what would be built now. Cheap and side-effect-free — it never
   *  starts a build, it only decides whether an existing reading still
   *  describes the graph. */
  setTarget: (target: Omit<CapacityTarget, 'key'>) => void

  /** Run a check against the current target. The only thing in this store that
   *  compiles anything, and only ever reached from an explicit user action. */
  check: () => void

  /** Stop the running check, here and on the helper. The meter goes back to
   *  whatever it showed before the press; nothing new was measured. */
  cancel: () => void

  clear: () => void
}

// How long to wait before re-asking after the helper reported it was busy with
// another build. Deliberately short: the check that comes back busy has already
// spent the helper's whole serialization timeout waiting, so this is a pause
// between attempts, not a poll interval.
const BUSY_RETRY_MS = 3000

// How many times a busy result is retried before the meter reports it. The
// user pressed Check, so retrying beats making them press again — but not
// forever, or a walked-away-from session polls a busy helper indefinitely.
const BUSY_RETRY_LIMIT = 3

// Non-cryptographic FNV-1a — only used as a cheap change-detection key over
// the target's input fingerprint, not for anything security-sensitive.
function hashCode(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

function targetKey(t: Omit<CapacityTarget, 'key'>): string {
  return `${t.fqbn}|${t.engineTag ?? ''}|${t.subject}|${t.flashMb ?? ''}|${t.usbCdcOnBoot ? 'cdc' : ''}|${t.generate === null ? 'none' : hashCode(t.inputKey)}|${JSON.stringify([!!t.preparing, t.preparationError ?? '', !!t.blockedByGraph, !!t.awaitingTrust])}`
}

let retryTimer: ReturnType<typeof setTimeout> | null = null
let inFlightController: AbortController | null = null
/** The target a running check is measuring, so `setTarget` can tell whether one
 *  is in flight and leave its status alone. */
let inFlightKey: string | null = null
// The target the most recent completed reading was measured against. Compared
// with the live target to decide 'measured' vs 'stale'.
let measuredKey: string | null = null
// Which run each result belongs to, so a check abandoned mid-flight and then
// restarted cannot have the older answer land on top of the newer one.
let checkSeq = 0
let appliedSeq = 0

function cancelInFlight() {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  inFlightController?.abort()
  inFlightController = null
  inFlightKey = null
}

export const useCapacityStore = create<CapacityState>((set, get) => ({
  status: 'idle',
  result: null,
  previousResult: null,
  subject: 'sketch',
  target: null,
  checkStartedAt: null,
  checkPhase: null,
  lastCheckMs: null,

  setTarget: (next) => {
    const key = targetKey(next)
    const target: CapacityTarget = { ...next, key }
    const state = get()
    if (state.target?.key === key && state.target.toolchainReady === next.toolchainReady) return

    // A check in flight is deliberately *not* abandoned here when the new
    // target is still buildable. Aborting the request never stopped the
    // helper's compile (see `cancelBuild` in backendClient) — it only stopped
    // us listening, so the build ran to completion and its answer was thrown
    // away, leaving the meter back on "capacity not checked" as though the
    // press had done nothing. That is not hypothetical: `usbCdcOnBoot` is part
    // of the key and is derived from the *detected port*, so a board
    // enumerating or dropping mid-check silently discarded a full toolchain
    // build. A finished reading always lands now, labelled `stale` when the
    // target has moved on — which is the state that already exists for exactly
    // this, a real measurement of a design that has since changed.
    if (next.generate === null) {
      // Drop the reading rather than leaving it: it described a graph that no
      // longer exists, and a number with nothing behind it is worse than none.
      // Nothing to compare an answer against, so a check in flight is
      // genuinely pointless now: its reading would describe a design this
      // target says cannot be built at all, and the branch below drops the
      // stored one for the same reason.
      cancelInFlight()
      measuredKey = null
      const status = next.awaitingTrust
        ? 'awaiting-trust'
        : next.preparationError
        ? 'preparation-failed'
        : next.preparing ? 'preparing'
          : next.blockedByGraph ? 'blocked-by-graph' : 'nothing-to-measure'
      set({ target, status, result: null, previousResult: null, checkPhase: null })
      return
    }
    if (!next.toolchainReady) {
      cancelInFlight()
      set({ target, status: 'toolchain-missing', checkPhase: null })
      return
    }
    set({
      target,
      // A running check keeps saying so. It is the same compile either way,
      // and a press that goes quiet for the minute it takes reads as a button
      // that did nothing.
      status: inFlightKey !== null
        ? 'checking'
        : !state.result || measuredKey === null
          ? 'idle'
          : measuredKey === key ? 'measured' : 'stale',
    })
  },

  check: () => {
    const target = get().target
    if (!target || target.generate === null || !target.toolchainReady) return

    cancelInFlight()
    const { generate, fqbn, key, flashMb, usbCdcOnBoot, subject } = target
    let attempt = 0
    // Generated once per check, on the first attempt, and reused by busy
    // retries: the target it describes is fixed for the life of this check.
    let code: string | null = null

    const seq = ++checkSeq
    const startedAt = Date.now()
    set({ checkStartedAt: startedAt, lastCheckMs: null })
    // 'measured' only while the reading still describes the live target; a
    // target that moved during the compile makes the very same answer stale.
    const landed = () => (get().target?.key === key ? 'measured' as const : 'stale' as const)
    // An abandoned run's answer must never overwrite a newer one's.
    const superseded = () => seq < appliedSeq

    const run = () => {
      // Letting a *running* compile finish is worth it — it is already paid
      // for. Starting a new one for a target nobody is on is not, so a
      // busy-retry stops here rather than spending a build on the old design.
      if (attempt > 0 && get().target?.key !== key) {
        inFlightController = null
        inFlightKey = null
        set((s) => ({
          status: !s.result || measuredKey === null
            ? 'idle'
            : measuredKey === s.target?.key ? 'measured' : 'stale',
          checkPhase: null,
        }))
        return
      }
      const controller = new AbortController()
      inFlightController = controller
      inFlightKey = key
      set({ status: 'checking', checkPhase: code === null ? 'generating' : 'compiling' })
      // Generation is synchronous and can take seconds, so it waits one task
      // for the 'checking' state to paint before it starts.
      const sketch = code !== null ? Promise.resolve(code)
        : new Promise<string>((resolve) => setTimeout(resolve, 0)).then(() => generate()).then((text) => (code = text))
      sketch
        .then((text) => {
          if (controller.signal.aborted || superseded()) throw controller.signal.reason
          set({ checkPhase: 'compiling' })
          return compileCheck(text, fqbn, controller.signal, flashMb, usbCdcOnBoot, subject)
        })
        .then((res) => {
          if (controller.signal.aborted || superseded()) return
          if (res.busy && attempt < BUSY_RETRY_LIMIT) {
            // Nothing was measured — the helper was serializing this behind
            // another build, which during an Upload is the normal case.
            attempt += 1
            set({ checkPhase: 'waiting' })
            retryTimer = setTimeout(run, BUSY_RETRY_MS)
            return
          }
          inFlightController = null
          inFlightKey = null
          measuredKey = key
          appliedSeq = seq
          set((s) => ({
            status: landed(),
            checkPhase: null,
            lastCheckMs: Date.now() - startedAt,
            result: res,
            previousResult: s.result && s.result.target === res.target ? s.result : s.previousResult,
            subject: target.subject,
          }))
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || superseded()) return
          inFlightController = null
          inFlightKey = null
          measuredKey = key
          appliedSeq = seq
          set({
            status: landed(),
            checkPhase: null,
            lastCheckMs: Date.now() - startedAt,
            result: {
              ok: false, overflow: false, target: fqbn, flash: null, ram: null,
              // No sketch means the failure was ours, not the helper's.
              error: code === null
                ? `Could not generate the sketch: ${error instanceof Error ? error.message : String(error)}`
                : 'Capacity check unavailable — helper offline?',
            },
          })
        })
    }

    run()
  },

  cancel: () => {
    if (get().status !== 'checking') return
    // Aborting only stops us listening; the helper's compile needs its own stop.
    cancelInFlight()
    void cancelCompileCheck()
    set((s) => ({
      status: !s.result || measuredKey === null
        ? 'idle'
        : measuredKey === s.target?.key ? 'measured' : 'stale',
      checkPhase: null,
    }))
  },

  clear: () => {
    cancelInFlight()
    measuredKey = null
    appliedSeq = checkSeq
    set({
      status: 'idle', result: null, previousResult: null, subject: 'sketch', target: null,
      checkStartedAt: null, checkPhase: null, lastCheckMs: null,
    })
  },
}))
