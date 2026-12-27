// Show preview renderer — turns a generated .show event stream + a playback
// position into a rendered LED frame, so a scanned song can be played back and
// watched in sync (the browser mirror of the on-device player).
//
// It reuses the real graph evaluator: each SET_PATTERN maps to a one-node
// synthetic graph (pattern → MatrixOutput), so previewed patterns look exactly
// like the studio's. SET_PALETTE / SET_SPEED / SET_BRIGHTNESS and BEAT_FLASH are
// applied on top. A TRANSITION event crossfades (or wipes/dissolves/…) from the
// outgoing pattern to the incoming one over its `duration`, mirroring the device.

import { evaluateGraph, compositeTransition, renderParticleBurst, PARTICLE_LIFE_MS, type Frame, type GroupRegistry, type PortValue, type AudioOverride } from '../graphEvaluator'
import { hsv } from '../palettes/ledColor'
import { createShowDetectorCursor, showAudioOverride, type ShowDetectorCursor } from './showAudio'
import { NODE_LIBRARY } from '../nodeLibrary'
import { isStudioPalette } from '../palettes/paletteCatalog'
import type { StudioNode, StudioEdge } from '../graphStore'
import type { ShowFile, ShowEvent, SongSection } from '../../types/showFile'
import { BUILTIN_SHOW_PATTERNS, builtinShowPatternGroupId } from './builtinShowPatterns'
import { applyRamp, blankRampChannel, channelAt, type RampChannel } from './showRamp'
import { SHOW_DEFAULTS } from './showEventMeta'
import { clearInstanceStateByPrefix, touchInstanceStatePrefix } from '../evaluator/memory'
import type { PatternEntryPolicy } from '../patterns/patternPick'
import { isAudioReactiveSubgraph } from '../patterns/audioReactiveSubgraph'
import { blankMotionClock, motionClockStep, type MotionClock } from './motionClock'
import { silenceFadeStep, silenceFadeTarget } from './playerDynamics'
import { registerShowRenderer } from './showPlayback'

export interface ShowState {
  pattern: string
  /** Collection shows (version 2): the active index into `show.patternSet`, else -1. */
  patternIndex: number
  palette: string
  speed: number
  energy: number       // 0–1 section energy (SET_ENERGY) — drives the `reactivity` group-input role
  brightness: number   // 0–255
  /** Named inputs sampled with the same ramp rule as the roles. */
  params: Record<string, number>
}

const DEFAULT_SHOW_STATE: ShowState = { ...SHOW_DEFAULTS, patternIndex: -1, params: {} }

// ── Event index ────────────────────────────────────────────────────────────────
// showStateAt/beatFlashAt/activeTransitionAt/particleOverlayAt are each called
// several times per rendered frame (more during a transition), and a naive scan
// of `show.events` from the start makes every call O(n) — getting slower as
// playback approaches the end of a long, event-dense show. `show.events` is
// time-sorted, so instead we index it once per show object (cached by identity
// — every edit path, e.g. ShowTimeline's onChange, produces a fresh `show`
// object, so the cache never needs to be invalidated) and binary-search it.
interface ShowEventIndex {
  times: number[]              // show.events[i].t, ascending
  states: ShowState[]          // cumulative ShowState immediately after event i
  transitions: ShowEvent[]     // TRANSITION events only, ascending by t
  bursts: ShowEvent[]          // PARTICLE_BURST events only, ascending by t
  beats: ShowEvent[]           // BEAT_FLASH events only, ascending by t
}

const showIndexCache = new WeakMap<ShowFile, ShowEventIndex>()

function buildShowIndex(show: ShowFile): ShowEventIndex {
  const n = show.events.length
  const times: number[] = new Array(n)
  const states: ShowState[] = new Array(n)
  const transitions: ShowEvent[] = []
  const bursts: ShowEvent[] = []
  const beats: ShowEvent[] = []
  let st = DEFAULT_SHOW_STATE
  for (let i = 0; i < n; i++) {
    const ev = show.events[i]
    switch (ev.cmd) {
      case 'SET_PATTERN':
        // Enum shows carry a pattern name; collection shows (v2) carry an index.
        st = ev.params.index !== undefined
          ? { ...st, patternIndex: Number(ev.params.index) }
          : { ...st, pattern: String(ev.params.name) }
        break
      case 'SET_PALETTE':    st = { ...st, palette: String(ev.params.name) }; break
      case 'SET_SPEED':      st = { ...st, speed: Number(ev.params.value) }; break
      case 'SET_ENERGY':     st = { ...st, energy: Number(ev.params.value) }; break
      case 'SET_BRIGHTNESS': st = { ...st, brightness: Number(ev.params.value) }; break
      case 'SET_PARAM': {
        // A slot named for a role is that role's channel, as in the sketch.
        const name = show.params?.[Number(ev.params.index)]
        if (name === 'speed') st = { ...st, speed: Number(ev.params.value) }
        else if (name === 'reactivity') st = { ...st, energy: Number(ev.params.value) }
        break
      }
      case 'TRANSITION':     transitions.push(ev); break
      case 'PARTICLE_BURST': bursts.push(ev); break
      case 'BEAT_FLASH':     beats.push(ev); break
    }
    times[i] = ev.t
    states[i] = st
  }
  return { times, states, transitions, bursts, beats }
}

function getShowIndex(show: ShowFile): ShowEventIndex {
  let idx = showIndexCache.get(show)
  if (!idx) { idx = buildShowIndex(show); showIndexCache.set(show, idx) }
  return idx
}

/** Index of the last item with `timeOf(item) <= timeMs`, or -1 if none. */
function lastIndexAtOrBefore<T>(items: T[], timeMs: number, timeOf: (item: T) => number): number {
  let lo = 0, hi = items.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (timeOf(items[mid]) <= timeMs) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans
}

function rampMsOf(event: ShowEvent): number {
  const rampMs = Number(event.params.rampMs ?? 0)
  return Number.isFinite(rampMs) && rampMs > 0 ? rampMs : 0
}

/**
 * Pattern, palette and the ramped channels at `timeMs`. A ramp's first instant
 * is still the previous value; a missing ramp snaps. Events are time-sorted.
 */
export function showStateAt(show: ShowFile, timeMs: number): ShowState {
  const names = show.params ?? []
  let pattern = DEFAULT_SHOW_STATE.pattern
  let patternIndex = DEFAULT_SHOW_STATE.patternIndex
  let palette = DEFAULT_SHOW_STATE.palette
  const speed = blankRampChannel(DEFAULT_SHOW_STATE.speed)
  const energy = blankRampChannel(DEFAULT_SHOW_STATE.energy)
  const brightness = blankRampChannel(DEFAULT_SHOW_STATE.brightness)
  // A slot named `speed` or `reactivity` drives that role's channel, so SET_PARAM
  // and SET_SPEED on it agree and the role scaling below applies to both.
  const channels: Record<string, RampChannel> = {}
  for (const name of names) if (name !== 'speed' && name !== 'reactivity') channels[name] = blankRampChannel(0)
  for (const event of show.events) {
    if (event.t > timeMs) break
    switch (event.cmd) {
      case 'SET_PATTERN':
        if (event.params.index !== undefined && Number(event.params.index) >= 0) patternIndex = Number(event.params.index)
        else if (event.params.name !== undefined) pattern = String(event.params.name)
        break
      case 'SET_PALETTE':
        palette = String(event.params.name)
        break
      case 'SET_SPEED':
        applyRamp(speed, event.t, Number(event.params.value), rampMsOf(event))
        break
      case 'SET_ENERGY':
        applyRamp(energy, event.t, Number(event.params.value), rampMsOf(event))
        break
      case 'SET_BRIGHTNESS':
        applyRamp(brightness, event.t, Number(event.params.value), rampMsOf(event))
        break
      case 'SET_PARAM': {
        const name = names[Number(event.params.index)]
        const channel = name === 'speed' ? speed : name === 'reactivity' ? energy : name ? channels[name] : undefined
        if (channel) applyRamp(channel, event.t, Number(event.params.value), rampMsOf(event))
        break
      }
      default:
        break
    }
  }
  const params: Record<string, number> = {}
  for (const name of Object.keys(channels)) params[name] = channelAt(channels[name], timeMs)
  return {
    pattern,
    patternIndex,
    palette,
    speed: channelAt(speed, timeMs),
    energy: channelAt(energy, timeMs),
    brightness: channelAt(brightness, timeMs),
    params,
  }
}

// Any BEAT_FLASH older than this cannot move a rendered channel by even one
// 0–255 step (255 * exp(-age/decayMs) rounds to 0 well before this, since
// decayMs is at most 300ms), so it's safe — not just a close approximation —
// to stop the backward scan here instead of walking every earlier flash.
// The show-file player's `showFlashAt` makes the same scan with these numbers.
export const BEAT_FLASH_HORIZON_MS = 2000
/** A BEAT_FLASH's decay time constant: this at decay 0 ... */
export const BEAT_FLASH_MIN_DECAY_MS = 60
/** ... plus this much more at decay 255. */
export const BEAT_FLASH_DECAY_RANGE_MS = 240

/** Current beat-flash level (0–1) from the most recent BEAT_FLASH, decaying. */
export function beatFlashAt(show: ShowFile, timeMs: number): number {
  const idx = getShowIndex(show)
  let flash = 0
  for (let i = lastIndexAtOrBefore(idx.beats, timeMs, (ev) => ev.t); i >= 0; i--) {
    const ev = idx.beats[i]
    const age = timeMs - ev.t
    if (age > BEAT_FLASH_HORIZON_MS) break
    const decayMs = BEAT_FLASH_MIN_DECAY_MS + (Number(ev.params.decay) / 255) * BEAT_FLASH_DECAY_RANGE_MS
    const f = (Number(ev.params.intensity) / 255) * Math.exp(-age / decayMs)
    if (f > flash) flash = f
  }
  return Math.min(1, flash)
}

/** The song section covering a playback position, if any. */
export function sectionAt(sections: SongSection[], timeMs: number): SongSection | undefined {
  return sections.find((s) => timeMs >= s.startMs && timeMs < s.endMs)
}

function synthNode(id: string, nodeType: string, category: string, properties: Record<string, unknown>): StudioNode {
  const def = NODE_LIBRARY.find((n) => n.type === nodeType)
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category, properties, inputs: def?.inputs ?? [], outputs: def?.outputs ?? [] },
  } as unknown as StudioNode
}

const blank = (W: number, H: number): Frame =>
  Array.from({ length: H }, () => Array.from({ length: W }, () => ({ r: 0, g: 0, b: 0 })))

/** The built-in an enum show plays for a pattern name; unknown names play NoiseField. */
const builtinShowPatternName = (name: string) => (BUILTIN_SHOW_PATTERNS[name] ? name : 'NoiseField')

// Enum show: render the active built-in pattern through a synthetic graph:
// its node, the source an effect draws from, and the output. `namespace` is
// the render context's state prefix.
function renderEnumFrame(st: ShowState, timeMs: number, W: number, H: number, namespace: string): Frame {
  const name = builtinShowPatternName(st.pattern)
  const map = BUILTIN_SHOW_PATTERNS[name]
  const palette = isStudioPalette(st.palette) ? st.palette : 'rainbow'
  // Every node takes the show's palette and raw speed, as the sketch wires
  // them to every node with the port (builtinShowPatternGroups).
  const props = (node: { props?: Record<string, unknown> }) => ({ ...(node.props ?? {}), palette, speed: st.speed })
  // Stable per-pattern id so stateful patterns (Fire…) keep continuity. Keyed
  // by name, as the player compiles one function per name: Fire and Fire2012
  // are one node type but two patterns, each with its own state.
  const patId = builtinShowPatternGroupId(name)
  const pat = synthNode(patId, map.nodeType, 'pattern', props(map))
  const out = synthNode('__show_out', 'MatrixOutput', 'output', { width: W, height: H })
  const nodes = [pat, out]
  const edges = [{ id: '__show_e', source: patId, target: '__show_out', sourceHandle: 'frame', targetHandle: 'frame' }] as unknown as StudioEdge[]
  if (map.source) {
    const srcId = `${patId}_source`
    nodes.unshift(synthNode(srcId, map.source.nodeType, 'pattern', props(map.source)))
    edges.push({ id: '__show_src', source: srcId, target: patId, sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge)
  }
  // t = tick/60 = seconds, so tick = ms * 0.06 keeps animation on the song
  // clock. A built-in with a clock of its own animates that many times as
  // fast; timers on elapsed time stay unscaled, as the sketch's on millis() do.
  const tick = timeMs * 0.06
  return evaluateGraph(nodes, edges, tick * (map.clock ?? 1), W, H, {}, namespace, new Set(), {}, null, true, nodes, tick) ?? blank(W, H)
}

// ── Render context ─────────────────────────────────────────────────────────────
// What a show render carries from one frame to the next: the entry slots, the
// motion clock and silence fade, the detector cursors, and the namespace its
// patterns keep their evaluator state under. The live LED preview has one. A
// bake or a second output takes its own (`createShowRenderContext`), so
// rendering the show elsewhere cannot step the live preview's patterns, rebase
// its entry clocks or eat its downbeats, nor the other way round. The
// performance player keeps the same things in its loop (`entrySlot`,
// `motionMs`, `audioFade`).
interface EntrySlot { groupId: string; epoch: number }

export interface ShowRenderContext {
  /** Prefix of every evaluator-state key the show's patterns use. */
  readonly namespace: string
  readonly entrySlots: { current: EntrySlot | null; incoming: EntrySlot | null }
  readonly music: { motion: MotionClock | null; fade: number | null; fadeMs: number }
  /** The last envelope frame each show's detectors were served from (showAudio.ts). */
  readonly detectorCursors: WeakMap<ShowFile, ShowDetectorCursor>
}

function makeShowRenderContext(namespace: string): ShowRenderContext {
  return {
    namespace,
    entrySlots: { current: null, incoming: null },
    music: { motion: null, fade: null, fadeMs: 0 },
    detectorCursors: new WeakMap(),
  }
}

// The live preview's namespace is empty, so its state keys are the ones the
// show preview has always used.
const liveShowContext = makeShowRenderContext('')
let showContextSerial = 0

/** A render context of its own, whose patterns start from clean state. Its
 *  namespace is never reused; the evaluator's idle sweep reclaims it. */
export function createShowRenderContext(): ShowRenderContext {
  return makeShowRenderContext(`__showctx${++showContextSerial}/`)
}

const groupStatePrefix = (context: ShowRenderContext, groupId: string) => `${context.namespace}__show_${groupId}/`

// Collection show: render the active pattern group's subgraph directly (its
// GroupOutput is the terminal), feeding role values to any GroupInput nodes. A
// stable per-group state prefix keeps stateful patterns continuous across frames.

/** Clock for one side of a show frame. Restart clears by prefix and rebases.
 *  The slot is left alone when the group is already the one it holds, which is
 *  how a committed transition keeps the clock it started on the way in. */
function entryClock(
  context: ShowRenderContext, groupId: string, timeMs: number, policy: PatternEntryPolicy, slot: 'current' | 'incoming',
): number {
  const prefix = groupStatePrefix(context, groupId)
  if (policy === 'resume') {
    touchInstanceStatePrefix(prefix)
    return timeMs
  }
  const slots = context.entrySlots
  const live = slots[slot]
  if (!live || live.groupId !== groupId) {
    clearInstanceStateByPrefix(prefix)
    slots[slot] = { groupId, epoch: timeMs }
  } else if (timeMs < live.epoch) {
    // A seek back past the entry starts the clock again, as the player does.
    slots[slot] = { groupId, epoch: timeMs }
  }
  return timeMs - (slots[slot]?.epoch ?? timeMs)
}

function renderGroupFrame(
  context: ShowRenderContext, groupId: string, timeMs: number, W: number, H: number,
  groups: GroupRegistry, groupInputs: Record<string, PortValue>,
  audioOverride: AudioOverride | null, trusted: boolean,
): Frame {
  const def = groups[groupId]
  if (!def) return blank(W, H)
  const boundInputs = { ...groupInputs }
  if (audioOverride) {
    for (const node of def.nodes) {
      if (String(node.data.nodeType ?? '') !== 'GroupInput') continue
      const paramId = String((node.data.properties as { paramId?: string } | undefined)?.paramId ?? '')
      const outputType = ((node.data.outputs as { dataType?: string }[] | undefined)?.[0]?.dataType) ?? ''
      if (paramId && outputType === 'audio' && !boundInputs[paramId]) boundInputs[paramId] = audioOverride
    }
  }
  return evaluateGraph(
    def.nodes, def.edges, timeMs * 0.06, W, H, groups,
    groupStatePrefix(context, groupId), new Set([groupId]), boundInputs, audioOverride,
    trusted,
  ) ?? blank(W, H)
}

// The last envelope frame each show's detectors were served from, so a
// downbeat, drop or note-on baked on one 50 Hz frame fires once even though
// the 60 fps preview serves some frames twice. Keyed by show identity like the
// event index: an edit makes a new show object, and its cursor starts fresh.
function detectorCursorFor(context: ShowRenderContext, show: ShowFile): ShowDetectorCursor {
  let cursor = context.detectorCursors.get(show)
  if (!cursor) {
    cursor = createShowDetectorCursor()
    context.detectorCursors.set(show, cursor)
  }
  return cursor
}

// What a collection show takes from its song while it plays, as the Music
// Player takes it from the decoder: the pattern clock runs on the music's
// loudness and tempo (motionClock.ts), and the patterns that listen go to
// black in silence (playerDynamics.ts). Each render context keeps its own.

/** Forget the live preview's motion clock and silence fade, for a test that starts clean. */
export function resetShowMusicState(): void {
  const music = liveShowContext.music
  music.motion = null
  music.fade = null
  music.fadeMs = 0
}

/** The collection group a state plays, or undefined when it plays a built-in. */
function stateGroupId(show: ShowFile, st: ShowState): string | undefined {
  return show.patternSet && st.patternIndex >= 0 ? show.patternSet[st.patternIndex] : undefined
}

/** Which pattern a state renders, and so whose state a render of it steps. */
function showRendererKey(show: ShowFile, st: ShowState): string {
  const groupId = stateGroupId(show, st)
  return groupId ? `group:${groupId}` : `builtin:${builtinShowPatternName(st.pattern)}`
}

// Render the pattern active in a given ShowState (enum name or collection index),
// before brightness/flash. Shared by the steady-state and transition paths.
function renderStateFrame(
  show: ShowFile, st: ShowState, timeMs: number, W: number, H: number,
  groups: GroupRegistry, useGroupInputs: boolean, audioOverride: AudioOverride | null,
  trusted: boolean, context: ShowRenderContext,
): Frame {
  const groupId = stateGroupId(show, st)
  const palette = isStudioPalette(st.palette) ? st.palette : 'rainbow'
  // Without the show driving it, the `reactivity` role follows the baked envelope's
  // mean band level, matching showGenerator's REACTIVITY_FROM_AUDIO.
  const audioInputs: Record<string, PortValue> = audioOverride
    ? { reactivity: (audioOverride.micBass + audioOverride.micMids + audioOverride.micTreble) / 3 }
    : {}
  // SET_SPEED is a 0–2 multiplier; the `speed` role wants 0–1, so normalise it
  // (matched by the firmware player's CMD_SET_SPEED → speed normalisation). The
  // palette role passes the same palette id the studio uses.
  const namedInputs: Record<string, PortValue> = {}
  for (const [name, value] of Object.entries(st.params)) namedInputs[name] = value
  const groupInputs: Record<string, PortValue> = {
    ...audioInputs,
    ...namedInputs,
    ...(useGroupInputs ? { reactivity: st.energy, speed: Math.min(1, st.speed / 2), palette } : {}),
  }
  return groupId
    ? renderGroupFrame(context, groupId, timeMs, W, H, groups, groupInputs, audioOverride, trusted)
    : renderEnumFrame(st, timeMs, W, H, context.namespace)
}

/** The TRANSITION currently in progress at `timeMs`, if any: its start, style,
 *  and 0–1 progress. A transition runs over [t, t + duration] from the event.
 *  Transitions don't overlap, so the most recent one at-or-before `timeMs` is
 *  the only one that could still be active — no need to scan earlier ones. */
function activeTransitionAt(
  show: ShowFile, timeMs: number,
): { startMs: number; type: string; progress: number } | null {
  const idx = getShowIndex(show)
  const i = lastIndexAtOrBefore(idx.transitions, timeMs, (ev) => ev.t)
  if (i === -1) return null
  const ev = idx.transitions[i]
  const durMs = Number(ev.params.duration) * 1000
  if (durMs <= 0 || timeMs >= ev.t + durMs) return null
  return { startMs: ev.t, type: String(ev.params.type ?? 'crossfade'), progress: (timeMs - ev.t) / durMs }
}

// ── Particle-burst overlay ────────────────────────────────────────────────────
// The spark motion lives in graphEvaluator (renderParticleBurst), shared with the
// PatternMaster beat-triggered overlay; here we just find the active PARTICLE_BURST
// event and delegate. A single active burst matches the firmware's single slot.
/** Additive spark overlay for the most recent PARTICLE_BURST still within its
 *  lifetime, or null if none is active. Bursts don't overlap (the firmware
 *  keeps a single active slot), so if the most recent one at-or-before
 *  `timeMs` has already expired, no earlier one could still be live either. */
function particleOverlayAt(show: ShowFile, timeMs: number, W: number, H: number): Frame | null {
  const idx = getShowIndex(show)
  const i = lastIndexAtOrBefore(idx.bursts, timeMs, (ev) => ev.t)
  if (i === -1) return null
  const burst = idx.bursts[i]
  if (timeMs >= burst.t + PARTICLE_LIFE_MS) return null
  return renderParticleBurst(
    burst.t, timeMs, Number(burst.params.intensity) / 255,
    Number(burst.params.style ?? 0), hsv((Number(burst.params.hue) / 255) * 360, 1, 1), W, H,
  )
}

/** Render the show's LED frame at a playback position (ms). `groups` is the live
 *  group registry (collection shows). When `useGroupInputs` is on, the section
 *  energy, (normalised) speed, and palette are fed to the patterns'
 *  `reactivity`/`speed`/`palette` group-input roles. `trusted` mirrors the active
 *  workspace trust boundary: untrusted collection patterns may render ordinary
 *  nodes, but their Formula and Code preview logic remains disabled.
 *
 *  `entry` is each `patternSet` position's entry policy as the device plays it
 *  (`deviceEntryPolicies` in showEntryPolicies.ts): Restart only where the
 *  firmware compiles an entry reset, Resume (the show clock) elsewhere. A
 *  position it leaves out restarts. `context` holds what carries between
 *  frames; every caller other than the live LED preview passes its own. */
export function renderShowFrame(
  show: ShowFile, timeMs: number, W: number, H: number,
  groups: GroupRegistry = {}, useGroupInputs = false, trusted = true,
  entry: readonly PatternEntryPolicy[] = [],
  context: ShowRenderContext = liveShowContext,
): Frame {
  const st = showStateAt(show, timeMs)
  const policyOf = (index: number): PatternEntryPolicy => entry[index] === 'resume' ? 'resume' : 'restart'
  const { entrySlots, music: musicState } = context

  // Feed the song's baked bass/mids/treble and detector records to the group's
  // Audio GroupInput, mirroring the firmware player. The group's explicit Audio
  // cables decide which analyzers react; the override is not an ambient
  // analyzer input. One override serves both sides of a transition, so a
  // downbeat flagged on this frame reaches each exactly once.
  const audioOverride = showAudioOverride(show.audio, timeMs, detectorCursorFor(context, show))

  // Mid-transition: blend the outgoing pattern (state just before the switch)
  // into the incoming one (the state now, as the player renders whatever its
  // last SET_PATTERN chose) via the chosen transition style. The outgoing side
  // keeps the palette, speed and energy it had, which the player copies at
  // CMD_TRANSITION, so a section's new values reach the incoming side alone.
  // With the same pattern on both sides it renders once, as the player does:
  // twice would step its state twice a frame.
  if (show.patternSet) {
    show.patternSet.forEach((groupId, index) => {
      if (policyOf(index) === 'resume') touchInstanceStatePrefix(groupStatePrefix(context, groupId))
    })
  }
  const tr = activeTransitionAt(show, timeMs)
  const fromState = tr ? showStateAt(show, tr.startMs - 1) : null
  const samePattern = !fromState || showRendererKey(show, fromState) === showRendererKey(show, st)
  // A collection that listens to a song with a baked envelope moves with the
  // music: the patterns' clock is the song position warped by its loudness
  // and the show's tempo. Events, transitions and ramps keep song time.
  const listens = (groupId: string | undefined) => !!groupId && isAudioReactiveSubgraph(groups[groupId]?.nodes ?? [])
  const music = show.patternSet?.some(listens) ? audioOverride : null
  let patternMs = timeMs
  if (music) {
    musicState.motion ??= blankMotionClock(timeMs / 1000)
    patternMs = motionClockStep(musicState.motion, timeMs / 1000, Number(music.loudness ?? 0), show.bpm) * 1000
  } else {
    musicState.motion = null
  }
  const clockFor = (state: ShowState, slot: 'current' | 'incoming') => {
    const groupId = stateGroupId(show, state)
    if (!groupId) return patternMs
    return entryClock(context, groupId, patternMs, policyOf(state.patternIndex), slot)
  }
  let result: Frame
  if (tr && fromState && !samePattern) {
    const fromFrame = renderStateFrame(show, fromState, clockFor(fromState, 'current'), W, H, groups, useGroupInputs, audioOverride, trusted, context)
    const toFrame = renderStateFrame(show, st, clockFor(st, 'incoming'), W, H, groups, useGroupInputs, audioOverride, trusted, context)
    result = compositeTransition(tr.type, fromFrame, toFrame, tr.progress, W, H)
  } else {
    const groupId = stateGroupId(show, st)
    if (groupId && entrySlots.incoming?.groupId === groupId) entrySlots.current = entrySlots.incoming
    result = renderStateFrame(show, st, clockFor(st, 'current'), W, H, groups, useGroupInputs, audioOverride, trusted, context)
  }

  // Silence fade: a pattern that listens goes to black as the song goes quiet
  // and comes back as it returns; one that does not keeps playing. Stepped by
  // the frames the position moved, so a bake at another rate fades alike and
  // a pause holds. Mid-transition the factor crosses with the composite.
  let fade = 1
  if (music) {
    const target = silenceFadeTarget((music.micBass + music.micMids + music.micTreble) / 3)
    musicState.fade = musicState.fade === null ? target : silenceFadeStep(musicState.fade, target, (timeMs - musicState.fadeMs) * 0.06)
    musicState.fadeMs = timeMs
    const level = musicState.fade
    const fadeOf = (state: ShowState) => (listens(stateGroupId(show, state)) ? level : 1)
    fade = tr && fromState && !samePattern
      ? fadeOf(fromState) + (fadeOf(st) - fadeOf(fromState)) * tr.progress
      : fadeOf(st)
  } else {
    musicState.fade = null
  }

  const b = Math.max(0, Math.min(1, st.brightness / 255)) * fade
  const flash = beatFlashAt(show, timeMs)
  const ov = particleOverlayAt(show, timeMs, W, H)
  for (let y = 0; y < result.length; y++) {
    for (let x = 0; x < result[y].length; x++) {
      const px = result[y][x]
      // Firmware applies the white flash + additive particle sparks to the raw
      // frame, then the silence fade, then FastLED's global brightness scales
      // the result in show(). Keep that order so a brightness of zero
      // (silence) is truly dark and the sparks fade with it — and so preview
      // matches the device.
      const sp = ov?.[y][x]
      px.r = Math.round((Math.min(255, px.r + (255 - px.r) * flash + (sp?.r ?? 0))) * b)
      px.g = Math.round((Math.min(255, px.g + (255 - px.g) * flash + (sp?.g ?? 0))) * b)
      px.b = Math.round((Math.min(255, px.b + (255 - px.b) * flash + (sp?.b ?? 0))) * b)
    }
  }
  return result
}

// The Performance Generator's handler draws the playing show through this
// (showPlayback.ts says why it cannot import it).
registerShowRenderer({ renderShowFrame, createShowRenderContext })
