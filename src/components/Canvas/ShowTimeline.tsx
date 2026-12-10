import { useMemo, useRef } from 'react'
import type { ShowFile } from '../../types/showFile'
import { SHOW_EVENT_META, formatShowTime } from '../../state/player/showEventMeta'
import styles from './ShowTimeline.module.css'

// The show at a glance on the Performance Generator: one mark per event and
// the playhead. Clicking seeks. Editing happens in the lane editor, so this
// strip has no controls of its own.

const MAX_MARKERS = 240
/** How far one arrow key moves the playhead; Shift moves six times as far. */
const SEEK_STEP_MS = 5000

export interface ShowTimelineProps {
  show: ShowFile
  posMs: number
  onSeek: (ms: number) => void
}

export default function ShowTimeline({ show, posMs, onSeek }: ShowTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dur = Math.max(1, show.durationMs)

  // Marks are deduped per (rounded-%, command) so a dense beat track stays
  // readable, then sampled so a long show does not mount a node per beat.
  const markers = useMemo(() => {
    const seen = new Set<string>()
    const deduped = show.events.flatMap((ev, i) => {
      const left = (ev.t / dur) * 100
      const key = `${left.toFixed(1)}:${ev.cmd}`
      if (seen.has(key)) return []
      seen.add(key)
      return [{ i, left, cmd: ev.cmd, t: ev.t }]
    })
    if (deduped.length <= MAX_MARKERS) return deduped
    return Array.from({ length: MAX_MARKERS }, (_, i) =>
      deduped[Math.round((i * (deduped.length - 1)) / (MAX_MARKERS - 1))])
  }, [show.events, dur])

  function seekAt(clientX: number) {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    onSeek(Math.max(0, Math.min(dur, ((clientX - rect.left) / rect.width) * dur)))
  }

  return (
    <div
      ref={trackRef}
      className={`nodrag ${styles.track}`}
      onClick={(event) => seekAt(event.clientX)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? SEEK_STEP_MS * 6 : SEEK_STEP_MS
        const to = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? posMs + step
          : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? posMs - step
          : event.key === 'Home' ? 0
          : event.key === 'End' ? dur
          : null
        if (to === null) return
        event.preventDefault()
        onSeek(Math.max(0, Math.min(dur, to)))
      }}
      role="slider"
      tabIndex={0}
      aria-label="Show position"
      aria-valuemin={0}
      aria-valuemax={Math.round(dur / 1000)}
      aria-valuenow={Math.round(Math.min(posMs, dur) / 1000)}
      aria-valuetext={`${formatShowTime(Math.min(posMs, dur))} of ${formatShowTime(dur)}`}
      title={`${show.events.length} events · click to jump there, or use the arrow keys`}
    >
      {markers.map(({ i, left, cmd, t }) => (
        <span
          key={i}
          className={styles.marker}
          style={{ left: `${left}%`, background: SHOW_EVENT_META[cmd].color }}
          // The colour alone names the kind of event; the tooltip says it.
          title={`${SHOW_EVENT_META[cmd].label} · ${formatShowTime(t)}`}
          aria-hidden="true"
        />
      ))}
      <div className={styles.playhead} style={{ left: `${(Math.min(posMs, dur) / dur) * 100}%` }} />
      <span className={styles.time}>{formatShowTime(Math.min(posMs, dur))} / {formatShowTime(dur)}</span>
    </div>
  )
}
