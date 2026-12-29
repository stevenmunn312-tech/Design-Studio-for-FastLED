import { useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useMusicStore } from '../../../state/player/musicStore'
import { useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { dropZoneButtonProps } from './dropZoneKeys'
import { performanceOptionsFromProperties } from '../../../codegen/performanceGenerator'
import { shouldConsumeWheel } from '../wheelBehavior'
import styles from './MusicLibraryNodeBody.module.css'

// The full Music Library UI, embedded directly in the MusicLibrary canvas node
// (drop MP3s → analyse → export). Interactive controls carry `nodrag` so React
// Flow doesn't pan/drag the node while you use them. The song list keeps wheel
// input for itself only while it can actually scroll; otherwise the canvas can
// still zoom under the pointer.

const STATUS_LABEL: Record<string, string> = {
  pending:   'Pending',
  analyzing: 'Analyzing…',
  done:      'Ready',
  error:     'Error',
}

const SECTIONS = ['intro', 'verse', 'buildup', 'drop', 'chorus', 'bridge', 'outro'] as const

export default function MusicLibraryNodeBody() {
  const { entries, addFiles, retryFailed, removeEntry, clearAll } = useMusicStore(useShallow((s) => ({
    entries: s.entries, addFiles: s.addFiles, retryFailed: s.retryFailed, removeEntry: s.removeEntry, clearAll: s.clearAll,
  })))

  // Clearing drops every song's analysis, which is minutes of work to redo.
  async function confirmClearAll() {
    const count = entries.length
    const ok = await useUiStore.getState().requestConfirm({
      title: 'Clear the music library?',
      message: `Remove ${count === 1 ? 'the song' : `all ${count} songs`} and ${count === 1 ? 'its' : 'their'} analysis from this library? The files on your computer are not touched, but adding them again analyses them from the start.`,
      confirmLabel: 'Clear',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (ok) clearAll()
  }
  const fileInputRef = useRef<HTMLInputElement>(null)
  // The library is portless: songs are analysed with the options of the
  // project's Performance Generator, the one show the store feeds.
  const performanceProperties = useGraphStore((s) =>
    s.nodes.find((node) => node.data.nodeType === 'PerformanceGenerator')?.data.properties)

  const doneCount    = entries.filter(e => e.status === 'done').length
  const analyzingAny = entries.some(e => e.status === 'analyzing')
  const failedCount  = entries.filter(e => e.status === 'error').length

  function handleFiles(files: FileList | null) {
    if (!files) return
    addFiles(Array.from(files), performanceOptionsFromProperties(performanceProperties ?? {}))
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    handleFiles(e.dataTransfer.files)
  }

  function handleSongListWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (shouldConsumeWheel(e.currentTarget, e.deltaY)) e.stopPropagation()
  }

  return (
    <div className={`nodrag ${styles.wrap}`}>
      {/* Drop zone */}
      <div
        className={`nodrag ${styles.dropZone}`}
        onDrop={handleDrop}
        onDragOver={e => e.preventDefault()}
        onClick={() => fileInputRef.current?.click()}
        {...dropZoneButtonProps}
      >
        <span className={styles.dropIcon}>♪</span>
        <span>Drop MP3s here or click to browse</span>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a"
          multiple
          style={{ display: 'none' }}
          // Emptied after each pick, so choosing the same file again is a change.
          onChange={e => { handleFiles(e.target.files); e.target.value = '' }}
        />
      </div>

      {/* Song list */}
      {entries.length > 0 && (
        <div className={styles.songList} onWheelCapture={handleSongListWheel}>
          {entries.map(entry => (
            <div key={entry.id} className={styles.songRow}>
              <div className={styles.songInfo}>
                <span className={styles.songTitle}>{entry.analysis?.title ?? entry.file.name}</span>
                {entry.analysis && (
                  <span className={styles.songMeta}>
                    {entry.analysis.beats.bpm} BPM · {entry.analysis.mood.key} ·{' '}
                    {(entry.analysis.durationMs / 60000).toFixed(1)} min ·{' '}
                    {entry.show?.events.length ?? 0} events
                  </span>
                )}
                {entry.error && <span className={styles.songError}>{entry.error}</span>}
              </div>
              <div className={styles.songActions}>
                <span className={`${styles.badge} ${styles[`badge_${entry.status}`]}`}>
                  {STATUS_LABEL[entry.status]}
                </span>
                <button
                  className={`nodrag ${styles.removeBtn}`}
                  onClick={() => removeEntry(entry.id)}
                  title="Remove"
                  aria-label={`Remove ${entry.analysis?.title ?? entry.file.name}`}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className={styles.footer}>
        <button
          className={`nodrag ${styles.secondaryBtn}`}
          onClick={() => { void confirmClearAll() }}
          disabled={entries.length === 0}
        >
          Clear
        </button>
        <div className={styles.footerRight}>
          {/* Analysis starts on its own when songs are added, so there is no
              button for the normal path. This appears only when a song failed
              — the one case the user has to decide about. */}
          {failedCount > 0 && (
            <button
              className={`nodrag ${styles.primaryBtn}`}
              onClick={() => retryFailed(performanceOptionsFromProperties(performanceProperties ?? {}))}
              disabled={analyzingAny}
            >
              {analyzingAny ? 'Analyzing…' : `Retry ${failedCount}`}
            </button>
          )}
        </div>
      </div>

      {/* Section colour legend (shown once at least one song is analysed) */}
      {doneCount > 0 && (
        <div className={styles.legend}>
          {SECTIONS.map(s => (
            <span key={s} className={`${styles.legendChip} ${styles[`section_${s}`]}`}>{s}</span>
          ))}
        </div>
      )}
    </div>
  )
}
