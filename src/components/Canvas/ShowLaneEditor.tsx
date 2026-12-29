import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeLayer } from '../../hooks/useEscapeLayer'
import { useModalFocus } from '../../hooks/useModalFocus'
import { useGraphStore } from '../../state/graphStore'
import { paletteCssGradient } from '../../state/palettes/paletteCatalog'
import {
  SHOW_DEFAULTS, SHOW_EVENT_META, SHOW_VALUE_RANGES, formatShowTime, showEventSummary, showPatternLabel,
} from '../../state/player/showEventMeta'
import {
  channelMarks, channelPath, channelRange, clipboardEvents, deleteEvents, eventsInWindow, isValueCommand,
  freeStepTime, laneCommands, withStepEvents, moveEvents,moveSection, nearestClipStart, newLaneEvent, nudgeEvents, paletteClips, pasteEvents,
  patternClips, rampCommands, replaceEvents, retypeSection, rulerTicks, setEventRamp, setEventValue,
  settleSteps, sharesStepStart, setTransitionDuration,snapModes, snapTime, toggleSectionLock, valueFromDrag, zoomAround, type SnapMode,
} from '../../state/player/showLanes'
import { locksAfterEdit, type ShowLock } from '../../state/player/showLocks'
import type { ShowCommand, ShowEvent, ShowFile, SongSection } from '../../types/showFile'
import ClampedNumberInput from './ClampedNumberInput'
import ShowEventFields from './ShowEventFields'
import styles from './ShowLaneEditor.module.css'

interface ShowLaneEditorProps {
  show: ShowFile
  title: string
  sections: readonly SongSection[]
  beats: readonly number[]
  /** Sampled song energy. Empty for a sequence, which has no analysis. */
  energy?: readonly { t: number; overall: number }[]
  locks: readonly ShowLock[]
  /** A sequence keeps values only where a step starts and has no flashes or bursts. */
  kind?: 'song' | 'sequence'
  /** Song position for the playhead. Absent when nothing plays alongside the editor. */
  positionMs?: number
  playing?: boolean
  onSeek?: (ms: number) => void
  onTogglePlay?: () => void
  onClose: () => void
  onCommit: (show: ShowFile, locks: ShowLock[]) => void
}

type ValueCommand = 'SET_SPEED' | 'SET_BRIGHTNESS' | 'SET_ENERGY' | 'SET_PARAM'
type ValueRange = { min: number; max: number }
/** A value point that moves up and down as well as along time. */
type ValueAxis = { cmd: ValueCommand; range: ValueRange }
type DragStep = { dx: number; dy: number }

const SECTION_TYPES: SongSection['type'][] = ['intro', 'verse', 'buildup', 'drop', 'chorus', 'bridge', 'outro']

const VALUE_H = 52
const VALUE_PAD = 7
/** Pixels between a value lane's lowest and highest value. */
const VALUE_SPAN = VALUE_H - VALUE_PAD * 2
/** Track width before the first measure, and in a DOM without layout. */
const FALLBACK_WIDTH = 720
const MAX_ZOOM = 32
const LOCK_NOTICE_MS = 4000
const FOLDED_KEY = 'design-studio-for-fastled.showLanes.folded'
const LOCK_TIP = 'Locked: your edits here stay when the show regenerates. Unlock with the padlock on a section, or Unlock all.'
// Pattern clips cycle through these so a pattern that returns is easy to spot.
const PATTERN_COLORS = [
  'var(--accent-pattern)', 'var(--accent-color)', 'var(--accent-show)', 'var(--accent-library)',
  'var(--accent-output)', 'var(--accent-audio)', 'var(--accent-composite)', 'var(--accent-math)',
]

type Snapshot = { events: ShowEvent[]; sections: SongSection[]; durationMs: number }

/** Keeps a clip's label in view when the clip starts left of the window. */
function stickyInset(left: number): number {
  return Math.max(8, 8 - left)
}

function patternColor(key: string | number): string {
  const n = typeof key === 'number' ? key : [...key].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  return PATTERN_COLORS[((n % PATTERN_COLORS.length) + PATTERN_COLORS.length) % PATTERN_COLORS.length]
}

function formatValue(cmd: ValueCommand, v: number): string {
  if (cmd === 'SET_BRIGHTNESS') return String(Math.round(v))
  if (cmd === 'SET_SPEED') return `×${v.toFixed(2)}`
  return v.toFixed(2)
}

function sectionLocked(locks: readonly ShowLock[], section: SongSection): boolean {
  return locks.some((lock) => lock.startMs <= section.startMs && lock.endMs >= section.endMs)
}

function readFolded(): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Full-size lane editor. The node timeline stays the overview. */
export default function ShowLaneEditor({
  show, title, sections, beats, energy = [], locks, kind = 'song',
  positionMs, playing = false, onSeek, onTogglePlay, onClose, onCommit,
}: ShowLaneEditorProps) {
  const dialogRef = useModalFocus<HTMLDivElement>(onClose)
  const [events, setEvents] = useState<ShowEvent[]>(show.events)
  const [sectionList, setSectionList] = useState<SongSection[]>(sections.map((section) => ({ ...section })))
  const [spanLocks, setSpanLocks] = useState<ShowLock[]>([...locks])
  const [selected, setSelected] = useState<number[]>([])
  const modes = snapModes(beats, sectionList)
  const [snap, setSnap] = useState<SnapMode>(modes[0])
  const [zoom, setZoom] = useState(1)
  const [scroll, setScroll] = useState(0)
  const [undo, setUndo] = useState<Snapshot[]>([])
  const [redo, setRedo] = useState<Snapshot[]>([])
  const [saved, setSaved] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [folded, setFolded] = useState(readFolded)
  // What a drag in progress is doing, shown beside the pointer.
  const [readout, setReadout] = useState<{ x: number; y: number; text: string } | null>(null)
  // Sections an edit has just locked: a note in the header and a flash on the band.
  const [lockNotice, setLockNotice] = useState<{ text: string; starts: number[]; id: number } | null>(null)
  const clipboard = useRef<ShowEvent[]>([])
  const dragged = useRef(false)
  // Window listeners of the pointer gestures in progress. A gesture ends on
  // pointerup or pointercancel (a touch the browser takes over, a lost
  // capture), and closing the editor mid-gesture removes them all.
  const pointerGestures = useRef(new Set<() => void>())
  useEffect(() => {
    const gestures = pointerGestures.current
    return () => {
      for (const stop of [...gestures]) stop()
    }
  }, [])
  // Escape answers the most recent layer: the shortcut list, then the
  // selection, and only then the dialog.
  useEscapeLayer(() => setShortcutsOpen(false), shortcutsOpen)
  useEscapeLayer(() => setSelected([]), selected.length > 0)
  useEffect(() => {
    if (!lockNotice) return
    const timer = window.setTimeout(() => setLockNotice(null), LOCK_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [lockNotice])
  // Slider edits on one event land as one undo step, not one per tick.
  const lastMerge = useRef<string | null>(null)
  // Every track shares the grid's flexible column, so the pattern track's
  // width places clips, ramps, value lines and the energy envelope on one axis.
  const trackRef = useRef<HTMLDivElement>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const overviewRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(FALLBACK_WIDTH)
  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return
    const measure = () => {
      if (track.clientWidth > 0) setWidth(track.clientWidth)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(track)
    return () => observer?.disconnect()
  }, [])

  const durationMs = show.durationMs
  const minWindowMs = durationMs / MAX_ZOOM
  const windowMs = Math.max(1, durationMs / zoom)
  const maxScroll = Math.max(0, durationMs - windowMs)
  const startMs = Math.max(0, Math.min(maxScroll, scroll))
  const endMs = startMs + windowMs
  // Markers, clips and keyboard edits share this sorted index space. Sorting
  // only inside a drag would move whichever event landed on that index.
  const ordered = useMemo(() => replaceEvents(show, events).events, [show, events])
  const visible = useMemo(() => eventsInWindow(ordered, startMs, endMs), [ordered, startMs, endMs])
  const clips = useMemo(() => patternClips({ ...show, events: ordered }), [show, ordered])
  const palettes = useMemo(() => paletteClips(ordered, durationMs), [ordered, durationMs])
  const xOf = (t: number) => ((t - startMs) / windowMs) * width
  const tOf = (x: number) => startMs + (x / width) * windowMs
  const pct = (ms: number) => `${(ms / Math.max(1, durationMs)) * 100}%`
  // SET_PARAM carries a slot's position in `show.params`, so an invalid name
  // keeps its slot: filtering first would shift every lane after it.
  const paramSlots = show.params ?? []
  const paramNames = paramSlots.filter((name) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
  const lanes = laneCommands(kind)
  const graphs = useGraphStore((s) => s.graphs)
  // A pattern's group name, else the name its show event was written with.
  const patternLabels = useMemo(() => {
    if (!show.patternSet) return undefined
    const written = new Map<number, string>()
    for (const event of show.events) {
      if (event.cmd === 'SET_PATTERN' && event.params.index !== undefined && event.params.name !== undefined) {
        written.set(Number(event.params.index), String(event.params.name))
      }
    }
    return show.patternSet.map((gid, i) => graphs[gid]?.name ?? written.get(i) ?? `#${i + 1}`)
  }, [show.patternSet, show.events, graphs])

  // The playhead runs on between the parent's position updates.
  const [livePos, setLivePos] = useState(positionMs ?? 0)
  useEffect(() => {
    if (positionMs === undefined) return
    if (!playing) {
      setLivePos(positionMs)
      return
    }
    const base = positionMs
    const t0 = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      setLivePos(Math.min(durationMs, base + (now - t0)))
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [positionMs, playing, durationMs])
  // Turn the page when the playhead runs off a zoomed view.
  useEffect(() => {
    if (!playing || positionMs === undefined || zoom === 1) return
    if (livePos < startMs || livePos > endMs) setScroll(Math.max(0, livePos - windowMs * 0.1))
  }, [livePos, playing, positionMs, zoom, startMs, endMs, windowMs])

  // Wheel scrolls through time; Ctrl+wheel zooms around the pointer. The
  // listener is not passive so the page does not scroll as well.
  const view = useRef({ zoom, startMs, width, windowMs })
  view.current = { zoom, startMs, width, windowMs }
  useEffect(() => {
    const lanesEl = lanesRef.current
    const track = trackRef.current
    if (!lanesEl || !track) return
    const onWheel = (event: WheelEvent) => {
      const { zoom: z, startMs: s, width: w, windowMs: win } = view.current
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const anchor = s + ((event.clientX - track.getBoundingClientRect().left) / w) * win
        const next = zoomAround(z, s, anchor, event.deltaY < 0 ? 1.25 : 0.8, durationMs, MAX_ZOOM)
        setZoom(next.zoom)
        setScroll(next.startMs)
        return
      }
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (z === 1 || delta === 0) return
      event.preventDefault()
      setScroll(Math.max(0, Math.min(durationMs - win, s + (delta / w) * win)))
    }
    lanesEl.addEventListener('wheel', onWheel, { passive: false })
    return () => lanesEl.removeEventListener('wheel', onWheel)
  }, [durationMs])

  function zoomBy(factor: number) {
    const anchor = positionMs !== undefined && livePos >= startMs && livePos <= endMs ? livePos : startMs + windowMs / 2
    const next = zoomAround(zoom, startMs, anchor, factor, durationMs, MAX_ZOOM)
    setZoom(next.zoom)
    setScroll(next.startMs)
  }

  /** Show `fromMs`–`toMs`, no narrower than the deepest zoom allows. */
  function showSpan(fromMs: number, toMs: number) {
    const span = Math.max(minWindowMs, Math.min(durationMs, toMs - fromMs))
    setZoom(durationMs / span)
    setScroll(Math.max(0, Math.min(durationMs - span, fromMs)))
  }

  function fileOf(nextEvents: ShowEvent[], nextSections: SongSection[]): ShowFile {
    const file = replaceEvents(show, nextEvents)
    return nextSections.length > 0 ? { ...file, sections: nextSections } : file
  }

  /** Tell the user which sections an edit has just locked. */
  function announceLocks(next: readonly ShowLock[]) {
    if (sectionList.length === 0) {
      if (spanLocks.length === 0 && next.length > 0) {
        setLockNotice({ text: 'Show locked · Regenerate keeps your edits', starts: [], id: Date.now() })
      }
      return
    }
    const fresh = sectionList.filter((section) => !sectionLocked(spanLocks, section) && sectionLocked(next, section))
    if (fresh.length === 0) return
    const names = [...new Set(fresh.map((section) => section.type))]
    const label = names.join(', ')
    setLockNotice({
      text: `${label[0].toUpperCase()}${label.slice(1)} locked · Regenerate keeps ${fresh.length > 1 ? 'them' : 'it'}`,
      starts: fresh.map((section) => section.startMs),
      id: Date.now(),
    })
  }

  /**
   * Store an edit. `select` names events by their place in `next`; by default
   * an edit that keeps every event keeps the selection on the same events
   * wherever the sort moves them. A song edit locks the sections it touched,
   * so Regenerate keeps it.
   */
  function commit(next: ShowEvent[], options: { sections?: SongSection[]; merge?: string; select?: number[] } = {}) {
    // Steps on one start read each other's values, so no edit may leave two.
    if (kind === 'sequence' && sharesStepStart(next)) return
    const nextSections = options.sections ?? sectionList
    if (!options.merge || options.merge !== lastMerge.current) {
      setUndo((stack) => [...stack.slice(-40), { events, sections: sectionList, durationMs }])
      setRedo([])
    }
    lastMerge.current = options.merge ?? null
    const keep = (options.select ?? (next.length === ordered.length ? selected : [])).map((index) => next[index])
    let orderedEvents = replaceEvents(show, next).events
    const kept = keep.map((event) => orderedEvents.indexOf(event)).filter((index) => index >= 0)
    // A sequence starts on its first step. Moving or deleting that step shortens
    // the loop, so the axis follows it back to zero.
    const lead = kind === 'sequence' ? orderedEvents.find((event) => event.cmd === 'SET_PATTERN')?.t ?? 0 : 0
    if (lead > 0) orderedEvents = orderedEvents.map((event) => ({ ...event, t: Math.max(0, event.t - lead) }))
    const file = { ...fileOf(orderedEvents, nextSections), durationMs: durationMs - lead }
    const nextLocks = kind === 'song'
      ? locksAfterEdit(fileOf(events, sectionList), file, nextSections, spanLocks)
      : spanLocks
    if (kind === 'song') announceLocks(nextLocks)
    setEvents(orderedEvents)
    setSectionList(nextSections)
    setSpanLocks(nextLocks)
    setSelected(kept)
    setSaved(true)
    onCommit(file, nextLocks)
  }

  function restore(snapshot: Snapshot) {
    lastMerge.current = null
    setEvents(snapshot.events)
    setSectionList(snapshot.sections)
    setSelected([])
    setSaved(true)
    onCommit({ ...fileOf(snapshot.events, snapshot.sections), durationMs: snapshot.durationMs }, spanLocks)
  }

  function undoEdit() {
    const next = undo[undo.length - 1]
    if (!next) return
    setUndo((stack) => stack.slice(0, -1))
    setRedo((stack) => [...stack, { events, sections: sectionList, durationMs }])
    restore(next)
  }

  function redoEdit() {
    const next = redo[redo.length - 1]
    if (!next) return
    setRedo((stack) => stack.slice(0, -1))
    setUndo((stack) => [...stack, { events, sections: sectionList, durationMs }])
    restore(next)
  }

  function snapAt(timeMs: number) {
    return snapTime(timeMs, snap, beats, sectionList, durationMs)
  }

  /** Where an event of `cmd` lands. A sequence's values sit on step starts. */
  function snapFor(cmd: ShowCommand | undefined, timeMs: number) {
    if (kind === 'sequence' && cmd !== 'SET_PATTERN' && clips.length > 0) return nearestClipStart(clips, timeMs)
    return snapAt(timeMs)
  }

  /** The lane an event is drawn on, as `folded` names it. */
  function laneOf(event: ShowEvent): string {
    return event.cmd === 'SET_PARAM' ? `param:${paramSlots[Number(event.params.index)] ?? ''}` : event.cmd
  }

  /** Whether an event is on screen: its lane exists for this kind and is open. */
  function isDrawn(event: ShowEvent): boolean {
    if (event.cmd === 'SET_PATTERN') return true
    if (event.cmd === 'SET_PARAM') {
      const name = paramSlots[Number(event.params.index)]
      if (name === undefined || !paramNames.includes(name)) return false
    } else if (!lanes.includes(event.cmd)) {
      return false
    }
    return !folded.has(laneOf(event))
  }

  function toggleFold(lane: string) {
    setFolded((current) => {
      const next = new Set(current)
      if (!next.delete(lane)) next.add(lane)
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...next]))
      } catch {
        // localStorage unavailable: the lane still folds for this session.
      }
      return next
    })
    setSelected((current) => current.filter((index) => ordered[index] && laneOf(ordered[index]) !== lane))
  }

  /** Follow one pointer gesture on the window until it ends or is cancelled. */
  function trackPointer(move: (pointer: PointerEvent) => void, end?: (completed: boolean) => void) {
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      pointerGestures.current.delete(stop)
    }
    const up = () => {
      stop()
      end?.(true)
    }
    const cancel = () => {
      stop()
      end?.(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    pointerGestures.current.add(stop)
  }

  /**
   * Drag a mark: `apply` previews each move and returns the readout shown by
   * the pointer, `end` commits a finished drag, and a cancelled one puts the
   * preview back with `revert`. Only a `vertical` drag reads the y axis;
   * Shift holds it to whichever axis moved further.
   */
  function beginDrag(
    event: React.PointerEvent,
    apply: (step: DragStep) => string,
    end: (step: DragStep) => void,
    revert: () => void,
    vertical = false,
  ) {
    event.preventDefault()
    event.stopPropagation()
    // A drag released off its marker gets no click, so drop what it left.
    dragged.current = false
    const originX = event.clientX
    const originY = event.clientY
    let step: DragStep = { dx: 0, dy: 0 }
    let moved = false
    trackPointer((pointer) => {
      let dx = pointer.clientX - originX
      let dy = vertical ? pointer.clientY - originY : 0
      if (pointer.shiftKey && vertical) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0
        else dx = 0
      }
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true
      // A mostly vertical drag keeps its time until it leaves a small dead zone.
      step = { dx: vertical && Math.abs(dx) <= 3 ? 0 : dx, dy }
      if (moved) setReadout({ x: pointer.clientX, y: pointer.clientY, text: apply(step) })
    }, (completed) => {
      setReadout(null)
      if (!moved) return
      if (!completed) {
        revert()
        return
      }
      end(step)
    })
  }

  /** A sequence clip stands for its whole step: transition and values too. */
  function wholeSteps(indices: number[]): number[] {
    return kind === 'sequence' ? withStepEvents(ordered, indices) : indices
  }

  function deleteSelected() {
    commit(deleteEvents(ordered, wholeSteps(selected)), { select: [] })
  }

  function paste() {
    if (kind !== 'sequence') {
      const pasted = pasteEvents(ordered, clipboard.current, startMs, durationMs)
      commit(pasted.events, { select: pasted.indices })
      return
    }
    const at = freeStepTime(ordered, clipboard.current, startMs, snapAt, durationMs)
    const pasted = pasteEvents(ordered, clipboard.current, at, durationMs)
    const steps = pasted.indices.filter((index) => pasted.events[index].cmd === 'SET_PATTERN')
    commit(pasted.events, { select: steps.length > 0 ? steps : pasted.indices })
  }

  /** A sequence step moved onto another's start lands part way into it instead. */
  function settled(next: ShowEvent[], moving: number[]): ShowEvent[] {
    return kind === 'sequence' ? settleSteps(ordered, next, moving, snapAt, durationMs) : next
  }

  // A beat-counted sequence moves its clips a whole beat at a time: anything
  // finer would snap straight back.
  const beatNudgeMs = kind === 'sequence' && snap === 'beat' && beats.length > 1 ? beats[1] - beats[0] : 0

  function onKeyDown(event: React.KeyboardEvent) {
    // The dialog is portalled from inside a node, so React would pass arrows on
    // to the node wrapper, which moves the selected node.
    if (event.key.startsWith('Arrow')) event.stopPropagation()
    // Keys typed into a field belong to that field: Backspace in Ramp ms must
    // edit the number, and arrows on the scroll window must scroll, not delete
    // or nudge the selected events.
    const target = event.target as HTMLElement
    if (target.closest('input, select, textarea, [role="slider"]')) return
    const key = event.key.toLowerCase()
    if (event.key === ' ' && onTogglePlay) {
      event.preventDefault()
      onTogglePlay()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redoEdit()
      else undoEdit()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault()
      redoEdit()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'a') {
      event.preventDefault()
      setSelected(visible.filter((item) => isDrawn(item.event)).map((item) => item.index))
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'c') {
      clipboard.current = clipboardEvents(ordered, wholeSteps(selected))
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'v') {
      event.preventDefault()
      paste()
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selected.length === 0) return
      event.preventDefault()
      deleteSelected()
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (selected.length === 0) return
      event.preventDefault()
      const dt = (event.key === 'ArrowLeft' ? -1 : 1) * (beatNudgeMs || (event.shiftKey ? 100 : 10))
      const nudged = nudgeEvents(ordered, selected, dt, durationMs)
      // A nudge is finer than any snap mark, so a song keeps the exact time.
      if (kind === 'song') {
        commit(nudged)
        return
      }
      const snapped = nudged.map((item, index) => (
        selected.includes(index) ? { ...item, t: snapFor(item.cmd, item.t) } : item
      ))
      const stepStarts = new Map(selected.filter((index) => ordered[index].cmd === 'SET_PATTERN')
        .map((index) => [ordered[index].t, snapped[index].t]))
      commit(snapped.map((item, index) => {
        const start = item.cmd === 'SET_PATTERN' ? undefined : stepStarts.get(ordered[index].t)
        return start === undefined ? item : { ...item, t: start }
      }))
    }
  }

  function toggleSelect(index: number, shift: boolean) {
    if (dragged.current) {
      dragged.current = false
      return
    }
    setSelected((cur) => {
      if (!shift) return cur.length === 1 && cur[0] === index ? [] : [index]
      return cur.includes(index) ? cur.filter((item) => item !== index) : [...cur, index]
    })
  }

  /** Move events along time; a single unramped value point also moves up and down. */
  function dragEvents(indices: number[], event: React.PointerEvent, axis?: ValueAxis) {
    const originEvents = ordered
    const first = originEvents[indices[0]]
    const cmd = first?.cmd
    const valueAxis = axis && indices.length === 1 ? axis : undefined
    const originValue = Number(first?.params.value ?? 0)
    const moving = kind === 'sequence' ? withStepEvents(originEvents, indices) : indices
    const moved = ({ dx, dy }: DragStep) => {
      const next = settled(moveEvents(originEvents, moving, (dx / width) * windowMs, (t) => snapFor(cmd, t), durationMs), moving)
      if (!valueAxis || dy === 0) return next
      const value = valueFromDrag(originValue, dy, VALUE_SPAN, valueAxis.range, SHOW_VALUE_RANGES[valueAxis.cmd].step)
      return setEventValue(next, indices[0], value)
    }
    const before = events
    beginDrag(event, (step) => {
      const next = moved(step)
      setEvents(next)
      const lead = next[indices[0]]
      if (!lead) return ''
      return valueAxis ? `${formatValue(valueAxis.cmd, Number(lead.params.value))} · ${formatShowTime(lead.t)}` : formatShowTime(lead.t)
    }, (step) => {
      // The click that follows this drag must not toggle the marker. Only a
      // marker has such a click, so no other drag sets this.
      dragged.current = true
      commit(moved(step), { select: indices })
    }, () => setEvents(before), !!valueAxis)
  }

  /** The ramp end: along time sets the ramp length, up and down sets the value it ramps to. */
  function dragRamp(index: number, event: React.PointerEvent, axis: ValueAxis) {
    const originEvents = ordered
    const origin = Number(originEvents[index]?.params.rampMs ?? 0)
    const originValue = Number(originEvents[index]?.params.value ?? 0)
    const ramped = ({ dx, dy }: DragStep) => {
      const next = setEventRamp(originEvents, index, Math.max(0, origin + (dx / width) * windowMs))
      if (dy === 0) return next
      return setEventValue(next, index, valueFromDrag(originValue, dy, VALUE_SPAN, axis.range, SHOW_VALUE_RANGES[axis.cmd].step))
    }
    const before = events
    beginDrag(event, (step) => {
      const next = ramped(step)
      setEvents(next)
      const item = next[index]
      return `${formatValue(axis.cmd, Number(item?.params.value ?? 0))} over ${(Number(item?.params.rampMs ?? 0) / 1000).toFixed(1)} s`
    }, (step) => commit(ramped(step)), () => setEvents(before), true)
  }

  function dragTransition(index: number, event: React.PointerEvent) {
    const originEvents = ordered
    const origin = Math.max(0, Math.round(Number(originEvents[index]?.params.duration ?? 0) * 1000))
    const next = ({ dx }: DragStep) => setTransitionDuration(originEvents, index, Math.max(0, origin + (dx / width) * windowMs) / 1000)
    const before = events
    beginDrag(event, (step) => {
      const changed = next(step)
      setEvents(changed)
      return `${String(changed[index]?.params.type ?? 'crossfade')} · ${Number(changed[index]?.params.duration ?? 0).toFixed(1)} s`
    }, (step) => commit(next(step)), () => setEvents(before))
  }

  function dragSection(index: number, event: React.PointerEvent) {
    const section = sectionList[index]
    if (!section) return
    const span = section.endMs - section.startMs
    const originStart = section.startMs
    const placed = ({ dx }: DragStep) => {
      const start = snapAt(originStart + (dx / width) * windowMs)
      return moveSection(sectionList, index, start, Math.min(durationMs, start + span))
    }
    const before = sectionList
    beginDrag(event, (step) => {
      const next = placed(step)
      setSectionList(next)
      return `${section.type} · ${formatShowTime(next[index].startMs)}`
    }, (step) => commit(events, { sections: placed(step) }), () => setSectionList(before))
  }

  function boxSelect(cmd: ShowCommand | null, event: React.PointerEvent<HTMLDivElement>, paramIndex?: number) {
    if (event.target !== event.currentTarget) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const mark = tOf(event.clientX - bounds.left)
    const inLane = (item: ShowEvent) => (cmd === null || item.cmd === cmd) && (paramIndex === undefined || Number(item.params.index) === paramIndex)
    trackPointer((pointer) => {
      const at = tOf(pointer.clientX - bounds.left)
      const lo = Math.min(mark, at)
      const hi = Math.max(mark, at)
      setSelected(visible.filter((item) => inLane(item.event) && item.event.t >= lo && item.event.t <= hi).map((item) => item.index))
    })
  }

  function addEvent(cmd: ShowCommand, t: number, paramIndex?: number) {
    const at = kind === 'sequence' && cmd === 'SET_PATTERN'
      ? freeStepTime(ordered, [{ t: 0, cmd, params: {} }], t, snapAt, durationMs)
      : t
    const added = newLaneEvent(show, ordered, cmd, at, paramIndex)
    const next = [...ordered, added]
    commit(next, { select: [next.length - 1] })
  }

  /** Double-click on an empty stretch of a lane adds an event there. */
  function addAt(cmd: ShowCommand, event: React.MouseEvent<HTMLElement>, paramIndex?: number) {
    if (event.target !== event.currentTarget) return
    const bounds = event.currentTarget.getBoundingClientRect()
    addEvent(cmd, snapFor(cmd, tOf(event.clientX - bounds.left)), paramIndex)
  }

  /** The + on a lane adds at the playhead when it is in view, else mid-view. */
  function addHere(cmd: ShowCommand, paramIndex?: number) {
    const at = positionMs !== undefined && livePos >= startMs && livePos <= endMs ? livePos : startMs + windowMs / 2
    addEvent(cmd, snapFor(cmd, at), paramIndex)
  }

  function scrub(event: React.PointerEvent<HTMLDivElement>) {
    if (!onSeek) return
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    const seekTo = (clientX: number) => onSeek(Math.max(0, Math.min(durationMs, tOf(clientX - bounds.left))))
    seekTo(event.clientX)
    trackPointer((pointer) => seekTo(pointer.clientX))
  }

  /** Milliseconds per overview pixel, read when a gesture starts. */
  function overviewScale(): number {
    const w = overviewRef.current?.getBoundingClientRect().width ?? 0
    return durationMs / (w > 0 ? w : width)
  }

  /** Drag the overview's window box to scroll. */
  function dragWindow(event: React.PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    event.stopPropagation()
    const msPerPx = overviewScale()
    const origin = event.clientX
    const from = startMs
    trackPointer((pointer) => setScroll(Math.max(0, Math.min(maxScroll, from + (pointer.clientX - origin) * msPerPx))))
  }

  /** Drag one edge of the window box to zoom; the other edge stays put. */
  function resizeWindow(edge: 'start' | 'end', event: React.PointerEvent<HTMLSpanElement>) {
    event.preventDefault()
    event.stopPropagation()
    const msPerPx = overviewScale()
    const origin = event.clientX
    const fromStart = startMs
    const fromEnd = endMs
    trackPointer((pointer) => {
      const dt = (pointer.clientX - origin) * msPerPx
      if (edge === 'start') showSpan(Math.max(0, Math.min(fromEnd - minWindowMs, fromStart + dt)), fromEnd)
      else showSpan(fromStart, Math.max(fromStart + minWindowMs, Math.min(durationMs, fromEnd + dt)))
    })
  }

  /** A press on the overview outside the window box centres the view there, then drags it. */
  function jumpOverview(event: React.PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    const msPerPx = overviewScale()
    const centre = (clientX: number) => setScroll(Math.max(0, Math.min(maxScroll, (clientX - bounds.left) * msPerPx - windowMs / 2)))
    centre(event.clientX)
    trackPointer((pointer) => centre(pointer.clientX))
  }

  function windowKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    const page = windowMs * 0.1
    const to = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? startMs - page
      : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? startMs + page
        : event.key === 'PageUp' ? startMs - windowMs
          : event.key === 'PageDown' ? startMs + windowMs
            : event.key === 'Home' ? 0
              : event.key === 'End' ? maxScroll
                : null
    if (to === null) return
    event.preventDefault()
    setScroll(Math.max(0, Math.min(maxScroll, to)))
  }

  function toggleLock(section: SongSection) {
    const next = toggleSectionLock(spanLocks, section, durationMs)
    setSpanLocks(next)
    setLockNotice(null)
    onCommit(fileOf(events, sectionList), next)
  }

  function unlockAll() {
    setSpanLocks([])
    setLockNotice(null)
    onCommit(fileOf(events, sectionList), [])
  }

  const single = selected.length === 1 ? ordered[selected[0]] : undefined
  const markerProps = { selected, xOf, onToggle: toggleSelect, onDrag: dragEvents, patternLabels, paramNames: paramSlots }
  const playheadInView = positionMs !== undefined && livePos >= startMs && livePos <= endMs
  const status = lockNotice?.text ?? (saved ? 'Saved' : 'Edits save as you go')
  const lockedSections = sectionList.filter((section) => sectionLocked(spanLocks, section)).length
  const lockSummary = kind !== 'song' || spanLocks.length === 0 ? null
    : lockedSections > 0 ? `${lockedSections} section${lockedSections === 1 ? '' : 's'} locked` : 'Show locked'
  const foldProps = (lane: string) => ({ folded: folded.has(lane), onFold: () => toggleFold(lane) })

  return createPortal(
    // Portalled from inside a node, so React passes keys on to the node wrapper.
    // `nokey` is React Flow's opt-out: Enter, Space and Escape leave the node's
    // selection alone. Escape still reaches `useEscapeLayer` on the document.
    <div className={`nokey ${styles.backdrop}`}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="show-lane-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className={styles.bar}>
          <h2 id="show-lane-title">{title} lanes</h2>
          {onTogglePlay && (
            <button type="button" className={styles.play} onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)">
              {playing ? '❚❚' : '▶'}
            </button>
          )}
          {positionMs !== undefined && (
            <span className={styles.clock}>{formatShowTime(livePos)} / {formatShowTime(durationMs)}</span>
          )}
          <span className={styles.group}>
            <button type="button" onClick={undoEdit} disabled={undo.length === 0} title="Undo (Ctrl+Z)">Undo</button>
            <button type="button" onClick={redoEdit} disabled={redo.length === 0} title="Redo (Ctrl+Shift+Z)">Redo</button>
          </span>
          {modes.length > 1 && (
            <label className={styles.snap}>
              Snap
              <select aria-label="Snap" value={snap} onChange={(event) => setSnap(event.target.value as SnapMode)}>
                {modes.map((mode) => <option key={mode} value={mode}>{mode === 'beat' ? 'Beat' : mode === 'section' ? 'Section' : 'None'}</option>)}
              </select>
            </label>
          )}
          <span className={styles.group}>
            <button type="button" onClick={() => zoomBy(1 / 1.5)} disabled={zoom <= 1} aria-label="Zoom out" title="Zoom out (Ctrl+wheel)">−</button>
            <button type="button" onClick={() => showSpan(0, durationMs)} disabled={zoom <= 1} aria-label="Fit whole song" title="Show the whole song">Fit</button>
            <button type="button" onClick={() => zoomBy(1.5)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (Ctrl+wheel)">+</button>
          </span>
          <span className={styles.shortcutsWrap}>
            <button
              type="button"
              aria-label="Keyboard and mouse shortcuts"
              aria-expanded={shortcutsOpen}
              title="Shortcuts"
              onClick={() => setShortcutsOpen((open) => !open)}
            >
              ?
            </button>
            {shortcutsOpen && <Shortcuts canPlay={!!onTogglePlay} byBeat={beatNudgeMs > 0} />}
          </span>
          <span className={lockNotice ? `${styles.status} ${styles.statusLock}` : styles.status} role="status">{status}</span>
          {lockSummary && (
            <span className={styles.lockSummary} title={LOCK_TIP}>
              <LockIcon locked />
              {lockSummary}
              <button type="button" onClick={unlockAll} title="Unlock every section, so the next regenerate rebuilds them">Unlock all</button>
            </span>
          )}
          <button type="button" className={styles.done} onClick={onClose}>Done</button>
        </header>
        <div className={styles.lane}>
          <span className={styles.laneName}>Overview</span>
          <div ref={overviewRef} className={styles.overview} onPointerDown={jumpOverview}>
            {clips.map((clip) => (
              <span
                key={clip.eventIndex}
                className={styles.overviewClip}
                style={{
                  left: pct(clip.start),
                  width: pct(clip.end - clip.start),
                  background: patternColor(clip.patternIndex >= 0 ? clip.patternIndex : showPatternLabel(ordered[clip.eventIndex], patternLabels)),
                }}
              />
            ))}
            {positionMs !== undefined && <span className={styles.overviewPlayhead} style={{ left: pct(livePos) }} />}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Timeline scroll"
              aria-valuemin={0}
              aria-valuemax={Math.round(maxScroll)}
              aria-valuenow={Math.round(startMs)}
              aria-valuetext={`${formatShowTime(startMs)} to ${formatShowTime(endMs)}`}
              className={zoom > 1 ? `${styles.window} ${styles.windowZoomed}` : styles.window}
              style={{ left: pct(startMs), width: pct(windowMs) }}
              title="Drag to scroll · drag an edge to zoom"
              onPointerDown={dragWindow}
              onKeyDown={windowKeys}
            >
              <span className={`${styles.windowEdge} ${styles.windowStart}`} onPointerDown={(event) => resizeWindow('start', event)} />
              <span className={`${styles.windowEdge} ${styles.windowEnd}`} onPointerDown={(event) => resizeWindow('end', event)} />
            </div>
          </div>
        </div>
        <div ref={lanesRef} className={styles.lanesWrap}>
          <div className={styles.lane}>
            <span className={styles.laneName}>Time</span>
            <div className={onSeek ? `${styles.ruler} ${styles.seekable}` : styles.ruler} onPointerDown={scrub} aria-hidden="true">
              {kind === 'song' && spanLocks.map((lock) => (lock.endMs >= startMs && lock.startMs <= endMs) && (
                <span key={`lock-${lock.startMs}`} className={styles.rulerLock} style={{ left: xOf(lock.startMs), width: xOf(lock.endMs) - xOf(lock.startMs) }} title={LOCK_TIP} />
              ))}
              {rulerTicks(startMs, endMs, width).map((t) => (
                <span key={t} className={styles.tick} style={{ left: xOf(t) }}>{formatShowTime(t).replace(/\.0$/, '')}</span>
              ))}
            </div>
          </div>
          <div className={styles.lanes}>
            {sectionList.length > 0 && (
              <div className={styles.lane}>
                <span className={styles.laneName}>Sections</span>
                <div className={styles.track}>
                  {sectionList.map((section, index) => {
                    if (section.endMs < startMs || section.startMs > endMs) return null
                    const locked = sectionLocked(spanLocks, section)
                    const flash = lockNotice?.starts.includes(section.startMs)
                    return (
                      <span
                        key={`${section.startMs}-${section.type}-${index}`}
                        className={[styles.section, locked && styles.sectionLocked, flash && styles.sectionFlash].filter(Boolean).join(' ')}
                        style={{ left: xOf(section.startMs), width: Math.max(28, xOf(section.endMs) - xOf(section.startMs)) }}
                        onPointerDown={(event) => { if (event.target === event.currentTarget) dragSection(index, event) }}
                        onDoubleClick={(event) => { if (event.target === event.currentTarget) showSpan(section.startMs, section.endMs) }}
                        title={`${locked ? 'Locked: regenerating keeps this section · ' : ''}Drag to move the section · double-click to zoom to it`}
                      >
                        <button
                          type="button"
                          className={styles.lockButton}
                          aria-pressed={locked}
                          aria-label={`${locked ? 'Unlock' : 'Lock'} ${section.type}`}
                          title={locked ? 'Locked: regenerating keeps this section. Click to unlock.' : 'Lock this section so regenerating keeps it'}
                          onClick={() => toggleLock(section)}
                        >
                          <LockIcon locked={locked} />
                        </button>
                        <select
                          aria-label={`${section.type} section type`}
                          value={section.type}
                          onChange={(event) => commit(events, { sections: retypeSection(sectionList, index, event.target.value as SongSection['type']) })}
                        >
                          {SECTION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                        </select>
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
            {beats.length > 0 && (
              <div className={styles.lane}>
                <LaneName name="Beats" {...foldProps('beats')} />
                {folded.has('beats') ? <div className={styles.foldedTrack} /> : (
                  <div className={styles.beatTrack} aria-hidden="true">
                    {beats.map((beat, index) => (beat >= startMs && beat <= endMs) && (
                      <span key={beat} className={index % 4 === 0 ? styles.barTick : styles.beatTick} style={{ left: xOf(beat) }} />
                    ))}
                  </div>
                )}
              </div>
            )}
            {energy.length > 0 && (
              <div className={styles.lane}>
                <LaneName name="Song energy" {...foldProps('energy')} />
                {folded.has('energy') ? <div className={styles.foldedTrack} /> : (
                  <EnergyEnvelope energy={energy} startMs={startMs} endMs={endMs} width={width} xOf={xOf} />
                )}
              </div>
            )}
            <div className={styles.lane}>
              <LaneName name="Pattern" color={SHOW_EVENT_META.SET_PATTERN.color} onAdd={() => addHere('SET_PATTERN')} />
              <div
                ref={trackRef}
                className={`${styles.track} ${styles.patternTrack}`}
                onPointerDown={(event) => boxSelect('SET_PATTERN', event)}
                onDoubleClick={(event) => addAt('SET_PATTERN', event)}
              >
                {clips.map((clip, order) => {
                  if (clip.end < startMs || clip.start > endMs) return null
                  const event = ordered[clip.eventIndex]
                  const name = showPatternLabel(event, patternLabels)
                  const label = kind === 'sequence' ? `${order + 1} · ${name}` : name
                  const on = selected.includes(clip.eventIndex)
                  const transition = clip.transitionIndex !== null ? ordered[clip.transitionIndex] : undefined
                  const overlapW = (clip.transitionMs / windowMs) * width
                  return (
                    <span key={clip.eventIndex}>
                      <button
                        type="button"
                        className={on ? `${styles.clip} ${styles.on}` : styles.clip}
                        style={{
                          left: xOf(clip.start),
                          width: Math.max(8, xOf(clip.end) - xOf(clip.start)),
                          background: patternColor(clip.patternIndex >= 0 ? clip.patternIndex : name),
                        }}
                        aria-pressed={on}
                        aria-label={`Pattern ${clip.patternName || name || clip.patternIndex} at ${clip.start} ms`}
                        title={`${label} · ${formatShowTime(clip.start)}–${formatShowTime(clip.end)}`}
                        onPointerDown={(pointer) => dragEvents(on ? selected : [clip.eventIndex], pointer)}
                        onClick={(click) => toggleSelect(clip.eventIndex, click.shiftKey)}
                      >
                        <span className={styles.clipLabel} style={{ paddingLeft: stickyInset(xOf(clip.start)) }}>{label}</span>
                      </button>
                      {clip.transitionIndex !== null && clip.transitionMs > 0 && (
                        <button
                          type="button"
                          className={styles.overlap}
                          style={{ left: xOf(clip.start), width: Math.max(10, overlapW) }}
                          aria-label={`Transition length ${clip.transitionMs} ms`}
                          title={`${String(transition?.params.type ?? 'crossfade')} · ${(clip.transitionMs / 1000).toFixed(1)} s · drag to change the length`}
                          onPointerDown={(pointer) => dragTransition(clip.transitionIndex!, pointer)}
                        >
                          {overlapW > 56 && <span>{String(transition?.params.type ?? 'crossfade')}</span>}
                        </button>
                      )}
                    </span>
                  )
                })}
              </div>
            </div>
            {lanes.map((cmd) => {
              const name = SHOW_EVENT_META[cmd].label
              const color = SHOW_EVENT_META[cmd].color
              if (cmd === 'SET_PALETTE') {
                return (
                  <div key={cmd} className={styles.lane}>
                    <LaneName name={name} color={color} {...foldProps(cmd)} onAdd={() => addHere(cmd)} />
                    {folded.has(cmd) ? <div className={styles.foldedTrack} /> : (
                      <div className={styles.track} onPointerDown={(event) => boxSelect(cmd, event)} onDoubleClick={(event) => addAt(cmd, event)}>
                        {palettes.map((clip) => {
                          if (clip.end < startMs || clip.start > endMs) return null
                          const on = selected.includes(clip.eventIndex)
                          return (
                            <button
                              key={clip.eventIndex}
                              type="button"
                              className={on ? `${styles.palette} ${styles.on}` : styles.palette}
                              style={{
                                left: xOf(clip.start),
                                width: Math.max(8, xOf(clip.end) - xOf(clip.start)),
                                background: paletteCssGradient(clip.name) ?? SHOW_EVENT_META.SET_PALETTE.color,
                              }}
                              aria-pressed={on}
                              aria-label={`Palette ${clip.name} at ${clip.start} ms`}
                              title={`${clip.name} · ${formatShowTime(clip.start)}`}
                              onPointerDown={(pointer) => dragEvents(on ? selected : [clip.eventIndex], pointer)}
                              onClick={(click) => toggleSelect(clip.eventIndex, click.shiftKey)}
                            >
                              <span className={styles.paletteLabel} style={{ marginLeft: stickyInset(xOf(clip.start)) - 4 }}>{clip.name}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              }
              if (isValueCommand(cmd)) {
                return (
                  <ValueLane
                    key={cmd}
                    name={name}
                    color={color}
                    cmd={cmd}
                    events={ordered}
                    matches={(event) => event.cmd === cmd}
                    initial={cmd === 'SET_SPEED' ? SHOW_DEFAULTS.speed : cmd === 'SET_BRIGHTNESS' ? SHOW_DEFAULTS.brightness : SHOW_DEFAULTS.energy}
                    durationMs={durationMs}
                    startMs={startMs}
                    endMs={endMs}
                    width={width}
                    onBox={(event) => boxSelect(cmd, event)}
                    onAdd={(event) => addAt(cmd, event)}
                    onAddHere={() => addHere(cmd)}
                    {...foldProps(cmd)}
                    onRamp={dragRamp}
                    {...markerProps}
                  />
                )
              }
              return (
                <MarkerLane
                  key={cmd}
                  name={name}
                  color={color}
                  items={visible.filter((item) => item.event.cmd === cmd)}
                  onBox={(event) => boxSelect(cmd, event)}
                  onAdd={(event) => addAt(cmd, event)}
                  onAddHere={() => addHere(cmd)}
                  {...foldProps(cmd)}
                  {...markerProps}
                />
              )
            })}
            {paramSlots.map((name, paramIndex) => {
              if (!paramNames.includes(name)) return null
              const lane = `param:${name}`
              return (
                <ValueLane
                  key={lane}
                  name={name}
                  color={SHOW_EVENT_META.SET_PARAM.color}
                  cmd="SET_PARAM"
                  events={ordered}
                  matches={(event) => event.cmd === 'SET_PARAM' && Number(event.params.index) === paramIndex}
                  initial={0}
                  durationMs={durationMs}
                  startMs={startMs}
                  endMs={endMs}
                  width={width}
                  onBox={(event) => boxSelect('SET_PARAM', event, paramIndex)}
                  onAdd={(event) => addAt('SET_PARAM', event, paramIndex)}
                  onAddHere={() => addHere('SET_PARAM', paramIndex)}
                  {...foldProps(lane)}
                  onRamp={dragRamp}
                  {...markerProps}
                />
              )
            })}
            <div className={styles.overlay} aria-hidden="true">
              {spanLocks.map((lock) => (lock.endMs >= startMs && lock.startMs <= endMs) && (
                <span key={`${lock.startMs}-${lock.endMs}`} className={styles.lockSpan} style={{ left: xOf(lock.startMs), width: xOf(lock.endMs) - xOf(lock.startMs) }} />
              ))}
            </div>
          </div>
          {playheadInView && (
            <div className={styles.overlay} aria-hidden="true">
              <span className={styles.playhead} style={{ left: xOf(livePos) }} />
            </div>
          )}
        </div>
        <section className={styles.inspector} aria-label="Selected event">
          {single ? (
            <>
              <div className={styles.inspectorHead}>
                <span className={styles.dot} style={{ background: SHOW_EVENT_META[single.cmd].color }} aria-hidden="true" />
                <strong>{single.cmd === 'SET_PARAM' ? paramSlots[Number(single.params.index)] ?? 'Param' : SHOW_EVENT_META[single.cmd].label}</strong>
                <label>
                  At (s)
                  <ClampedNumberInput
                    ariaLabel="Event time in seconds"
                    min={0}
                    max={durationMs / 1000}
                    step={0.01}
                    value={single.t / 1000}
                    commitWhenDone
                    onCommit={(seconds) => {
                      const moving = wholeSteps(selected)
                      commit(settled(moveEvents(ordered, moving, Math.round(seconds * 1000) - single.t, (t) => t, durationMs), moving))
                    }}
                  />
                </label>
                {rampCommands().has(single.cmd) && (
                  <label>
                    Ramp ms
                    <ClampedNumberInput
                      ariaLabel="Ramp milliseconds"
                      min={0}
                      max={durationMs}
                      value={Number(single.params.rampMs ?? 0)}
                      onCommit={(value) => commit(setEventRamp(ordered, selected[0], value))}
                    />
                  </label>
                )}
                <button type="button" className={styles.danger} onClick={deleteSelected}>Delete</button>
              </div>
              <div className={styles.fields}>
                <ShowEventFields
                  event={single}
                  patternLabels={patternLabels}
                  paramNames={paramSlots}
                  onChange={(params) => commit(
                    // A sequence step keeps what it carries when its pattern changes.
                    ordered.map((item, index) => (index === selected[0]
                      ? { ...item, params: kind === 'sequence' ? { ...item.params, ...params } : params }
                      : item)),
                    { merge: `params:${selected[0]}` },
                  )}
                />
              </div>
            </>
          ) : selected.length > 1 ? (
            <div className={styles.inspectorHead}>
              <strong>{selected.length} events selected</strong>
              <span className={styles.hint}>Drag one to move them all, or use the arrow keys. Esc clears the selection.</span>
              <button type="button" className={styles.danger} onClick={deleteSelected}>Delete</button>
            </div>
          ) : (
            <p className={styles.hint}>
              Click an event to edit it. Drag a value dot up or down to change it. Press + on a lane, or double-click an empty stretch, to add one.
            </p>
          )}
        </section>
        {readout && (
          <div className={styles.readout} style={{ left: readout.x + 14, top: readout.y - 30 }} aria-hidden="true">{readout.text}</div>
        )}
      </div>
    </div>,
    document.body,
  )
}

const SHORTCUTS: { keys: string; does: string; play?: boolean }[] = [
  { keys: 'Click · Shift-click', does: 'Select · add to the selection' },
  { keys: 'Drag across a lane', does: 'Select several' },
  { keys: 'Ctrl+A', does: 'Select everything in view' },
  { keys: 'Drag', does: 'Move in time' },
  { keys: 'Drag a value dot up or down', does: 'Change its value' },
  { keys: 'Shift-drag', does: 'Move along one direction only' },
  { keys: '+ · double-click a lane', does: 'Add an event' },
  { keys: '← / →', does: 'Nudge 10 ms (Shift: 100 ms)' },
  { keys: 'Delete', does: 'Remove the selection' },
  { keys: 'Ctrl+C / Ctrl+V', does: 'Copy · paste at the start of the view' },
  { keys: 'Ctrl+Z / Ctrl+Shift+Z', does: 'Undo · redo' },
  { keys: 'Wheel · Ctrl+wheel', does: 'Scroll · zoom' },
  { keys: 'Double-click a section', does: 'Zoom to it' },
  { keys: 'Click a lane name', does: 'Fold or open the lane' },
  { keys: 'Space', does: 'Play or pause', play: true },
  { keys: 'Esc', does: 'Clear the selection, then close' },
]

function Shortcuts({ canPlay, byBeat }: { canPlay: boolean; byBeat: boolean }) {
  return (
    <div className={styles.shortcuts} role="group" aria-label="Shortcuts">
      <dl>
        {SHORTCUTS.filter((item) => canPlay || !item.play).map((item) => (
          <div key={item.keys}>
            <dt>{item.keys}</dt>
            <dd>{byBeat && item.keys === '← / →' ? 'Move one beat' : item.does}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * A lane's name. With `onFold` the name is a button that folds the lane; with
 * `onAdd` a + adds an event to it.
 */
function LaneName({ name, color, folded = false, onFold, onAdd, children }: {
  name: string
  color?: string
  folded?: boolean
  onFold?: () => void
  onAdd?: () => void
  children?: React.ReactNode
}) {
  const label = (
    <>
      {color && <span className={styles.dot} style={{ background: color }} aria-hidden="true" />}
      <span className={styles.laneLabel}>{name}</span>
    </>
  )
  return (
    <span className={styles.laneName}>
      {onFold ? (
        <button type="button" className={styles.foldButton} aria-expanded={!folded} title={folded ? `Show the ${name} lane` : `Fold the ${name} lane`} onClick={onFold}>
          <span className={folded ? `${styles.chevron} ${styles.chevronFolded}` : styles.chevron} aria-hidden="true">▾</span>
          {label}
        </button>
      ) : label}
      {!folded && children}
      {onAdd && (
        <button type="button" className={styles.addButton} aria-label={`Add ${name}`} title={`Add ${name} at the playhead`} onClick={onAdd}>+</button>
      )}
    </span>
  )
}

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor" />
      <path d={locked ? 'M4 5.5V4a2 2 0 0 1 4 0v1.5' : 'M6.4 5.5V3.2a2 2 0 0 1 4 0'} fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

function EnergyEnvelope({ energy, startMs, endMs, width, xOf }: {
  energy: readonly { t: number; overall: number }[]
  startMs: number
  endMs: number
  width: number
  xOf: (t: number) => number
}) {
  const h = 30
  const inView = energy.filter((point) => point.t >= startMs - 200 && point.t <= endMs + 200)
  if (inView.length === 0) return <div className={styles.envelope} />
  const line = inView.map((point) => `${xOf(point.t)},${h - 2 - point.overall * (h - 4)}`).join(' ')
  const first = xOf(inView[0].t)
  const last = xOf(inView[inView.length - 1].t)
  return (
    <svg className={styles.envelope} viewBox={`0 0 ${width} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`${first},${h} ${line} ${last},${h}`} />
      <polyline points={line} />
    </svg>
  )
}

interface MarkerProps {
  selected: number[]
  xOf: (t: number) => number
  onToggle: (index: number, shift: boolean) => void
  onDrag: (indices: number[], event: React.PointerEvent, axis?: ValueAxis) => void
  patternLabels?: readonly string[]
  paramNames: readonly string[]
}

interface LaneActions {
  folded: boolean
  onBox: (event: React.PointerEvent<HTMLDivElement>) => void
  onAdd: (event: React.MouseEvent<HTMLDivElement>) => void
  onAddHere: () => void
  onFold: () => void
}

function MarkerLane({
  name, color, items, selected, xOf, folded, onBox, onAdd, onAddHere, onFold, onToggle, onDrag, patternLabels, paramNames,
}: MarkerProps & LaneActions & {
  name: string
  color: string
  items: { event: ShowEvent; index: number }[]
}) {
  return (
    <div className={styles.lane}>
      <LaneName name={name} color={color} folded={folded} onFold={onFold} onAdd={onAddHere} />
      {folded ? <div className={styles.foldedTrack} /> : (
        <div className={styles.track} onPointerDown={onBox} onDoubleClick={onAdd}>
          {items.map(({ event, index }) => {
            const on = selected.includes(index)
            const summary = showEventSummary(event, patternLabels, paramNames)
            return (
              <button
                key={index}
                type="button"
                className={on ? `${styles.marker} ${styles.on}` : styles.marker}
                style={{ left: xOf(event.t) - 6, background: color }}
                aria-pressed={on}
                aria-label={`${name} at ${event.t} ms`}
                title={`${name} · ${summary} · ${formatShowTime(event.t)}`}
                onPointerDown={(pointer) => onDrag(on ? selected : [index], pointer)}
                onClick={(click) => onToggle(index, click.shiftKey)}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}

function ValueLane({
  name, color, cmd, events, matches, initial, durationMs, startMs, endMs, width,
  selected, xOf, folded, onBox, onAdd, onAddHere, onFold, onToggle, onDrag, onRamp,
}: MarkerProps & LaneActions & {
  name: string
  color: string
  cmd: ValueCommand
  events: readonly ShowEvent[]
  matches: (event: ShowEvent) => boolean
  initial: number
  durationMs: number
  startMs: number
  endMs: number
  width: number
  onRamp: (index: number, event: React.PointerEvent, axis: ValueAxis) => void
}) {
  if (folded) {
    return (
      <div className={styles.lane}>
        <LaneName name={name} color={color} folded onFold={onFold} onAdd={onAddHere} />
        <div className={styles.foldedTrack} />
      </div>
    )
  }
  const path = channelPath(events, matches, initial, durationMs)
  const marks = channelMarks(events, matches, initial)
  const range = channelRange(path, SHOW_VALUE_RANGES[cmd].min, SHOW_VALUE_RANGES[cmd].max)
  const axis: ValueAxis = { cmd, range }
  const yOf = (v: number) => VALUE_H - VALUE_PAD - ((v - range.min) / (range.max - range.min)) * VALUE_SPAN
  const line = path.map((point) => `${xOf(point.t)},${yOf(point.v)}`).join(' ')
  return (
    <div className={styles.lane}>
      <LaneName name={name} color={color} onFold={onFold} onAdd={onAddHere}>
        <span className={styles.range}>{Number(range.min.toFixed(2))}–{Number(range.max.toFixed(2))}</span>
      </LaneName>
      <div className={`${styles.track} ${styles.valueTrack}`} style={{ color }} onPointerDown={onBox} onDoubleClick={onAdd}>
        <svg className={styles.valueLine} viewBox={`0 0 ${width} ${VALUE_H}`} preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${xOf(0)},${VALUE_H} ${line} ${xOf(durationMs)},${VALUE_H}`} />
          <polyline points={line} />
        </svg>
        {marks.map((mark) => {
          if (mark.t + mark.rampMs < startMs || mark.t > endMs) return null
          const on = selected.includes(mark.index)
          const ramped = mark.rampMs > 0
          return (
            <span key={mark.index}>
              <button
                type="button"
                className={on ? `${styles.point} ${styles.on}` : styles.point}
                style={{ left: xOf(mark.t) - 7, top: yOf(ramped ? mark.from : mark.to) - 7, cursor: ramped ? 'ew-resize' : 'move' }}
                aria-pressed={on}
                aria-label={`${name} at ${mark.t} ms`}
                title={`${name} ${formatValue(cmd, mark.to)}${ramped ? ` over ${(mark.rampMs / 1000).toFixed(1)} s` : ''} · ${formatShowTime(mark.t)}${ramped ? '' : ' · drag up or down to change'}`}
                onPointerDown={(pointer) => onDrag(on ? selected : [mark.index], pointer, ramped ? undefined : axis)}
                onClick={(click) => onToggle(mark.index, click.shiftKey)}
              />
              {ramped && (
                <button
                  type="button"
                  className={styles.handle}
                  style={{ left: xOf(mark.t + mark.rampMs) - 7, top: yOf(mark.to) - 7 }}
                  aria-label={`Ramp ends at ${Math.round(mark.t + mark.rampMs)} ms`}
                  title="Drag sideways to change how long the ramp takes, up or down to change where it ends"
                  onPointerDown={(pointer) => onRamp(mark.index, pointer, axis)}
                />
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}
