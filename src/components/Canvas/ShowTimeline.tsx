import { useMemo, useRef } from 'react'
import type { ShowFile } from '../../types/showFile'
import { SHOW_EVENT_META, formatShowTime } from '../../state/player/showEventMeta'
import styles from './ShowTimeline.module.css'

// The show at a glance on the Performance Generator: one mark per event and
// the playhead. Clicking seeks. Editing happens in the lane editor, so this
// strip has no controls of its own.

const MAX_MARKERS = 240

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
      return [{ i, left, cmd: ev.cmd }]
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
      role="presentation"
      title={`${show.events.length} events · click to jump there`}
    >
      {markers.map(({ i, left, cmd }) => (
        <span
          key={i}
          className={styles.marker}
          style={{ left: `${left}%`, background: SHOW_EVENT_META[cmd].color }}
          aria-hidden="true"
        />
      ))}
      <div className={styles.playhead} style={{ left: `${(Math.min(posMs, dur) / dur) * 100}%` }} />
      <span className={styles.time}>{formatShowTime(Math.min(posMs, dur))} / {formatShowTime(dur)}</span>
    </div>
  )
}
