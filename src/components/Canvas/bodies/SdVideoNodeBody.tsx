import { useEffect, useMemo, useRef, useState } from 'react'
import { useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { compositionDims } from '../../../state/output/outputRouting'
import {
  asSdVideoClip, sdvBandwidth, sdvPath, SDV_BANDWIDTH_WARN, SDV_MAX_FPS,
  uniqueSdvName,
} from '../../../state/evaluator/sdVideo'
import { deleteSdVideo, getSdVideoBytes, loadSdVideo, onSdVideoChange, saveSdVideo } from '../../../state/sdVideoStore'
import { decodeVideoToClip } from '../../../utils/sdVideoImport'
import { copyToSdCard, helperErrorText, listRemovableDrives, type RemovableDrive } from '../../../utils/backendClient'
import styles from './ImageNodeBody.module.css'
import { dropZoneButtonProps } from './dropZoneKeys'

const FPS_CHOICES = [10, 15, 24, 30, SDV_MAX_FPS]

/** Whether another node, on any graph, shows this stored clip. A duplicated or
 *  pasted node carries the same clip id, so one stored clip can have several
 *  users, and it is only deleted with the last of them. */
function clipUsedElsewhere(clipId: string, nodeId: string): boolean {
  const state = useGraphStore.getState()
  const graphs = [state.nodes, ...Object.values(state.graphData ?? {}).map((graph) => graph?.nodes ?? [])]
  return graphs.some((nodes) => nodes.some((node) =>
    node.id !== nodeId && asSdVideoClip((node.data.properties as Record<string, unknown>).clip)?.id === clipId))
}

/** The card files the other SD Video clips use. A clip this node shares with a
 *  copy of itself counts too: the new one must not overwrite it. */
function cardPathsOfOtherClips(nodeId: string): string[] {
  const state = useGraphStore.getState()
  const stored = Object.entries(state.graphData ?? {}).filter(([id]) => id !== state.activeGraphId)
  return [state.nodes, ...stored.map(([, graph]) => graph?.nodes ?? [])].flat().flatMap((node) => {
    const other = node.id !== nodeId && asSdVideoClip((node.data.properties as Record<string, unknown>).clip)
    return other ? [sdvPath(other.name)] : []
  })
}

// The SD Video node's controls. The frame preview above it is the generic one
// StudioNode already draws, so this is controls only: bring a clip in, and put
// it on the card.
export default function SdVideoNodeBody({ nodeId }: { nodeId: string }) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [fps, setFps] = useState(30)
  const [drives, setDrives] = useState<RemovableDrive[]>([])
  const [drive, setDrive] = useState('')
  const [, bump] = useState(0)
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const setStatus = useUiStore((s) => s.setStatus)
  const rawClip = useGraphStore((s) => {
    const node = s.nodes.find((n) => n.id === nodeId)
    return (node?.data.properties as Record<string, unknown> | undefined)?.clip
  })
  const clip = useMemo(() => asSdVideoClip(rawClip), [rawClip])

  // A project reopened cold has the clip's record but not its bytes in memory.
  useEffect(() => { if (clip) void loadSdVideo(clip.id) }, [clip])
  useEffect(() => onSdVideoChange(() => bump((n) => n + 1)), [])

  async function importFile(file: File) {
    if (!file.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|ogv|mkv|avi)$/i.test(file.name)) {
      setStatus('That is not a video file', 'error')
      return
    }
    const { nodes, edges } = useGraphStore.getState()
    const canvas = compositionDims(nodes, edges)
    setBusy('Decoding 0%')
    try {
      const imported = await decodeVideoToClip(file, { w: canvas.w, h: canvas.h }, fps, (done, total) => {
        setBusy(`Decoding ${Math.round((done / total) * 100)}%`)
      })
      // A new clip, never the old id again: a copy of this node may still show
      // the old one, and undo brings the old record back.
      const id = crypto.randomUUID()
      await saveSdVideo(id, imported.bytes)
      updateNodeProperty(nodeId, 'clip', {
        id, name: uniqueSdvName(file.name, cardPathsOfOtherClips(nodeId)), w: imported.w, h: imported.h, fps: imported.fps, frames: imported.frames,
      })
      if (clip && !clipUsedElsewhere(clip.id, nodeId)) void deleteSdVideo(clip.id)
      const cut = imported.truncated ? ' (cut to the length limit)' : ''
      setStatus(`Imported ${imported.frames} frames at ${imported.w}×${imported.h}${cut}`, 'success')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not import that video', 'error')
    } finally {
      setBusy(null)
    }
  }

  function remove() {
    if (clip && !clipUsedElsewhere(clip.id, nodeId)) void deleteSdVideo(clip.id)
    updateNodeProperty(nodeId, 'clip', undefined)
  }

  async function refreshDrives() {
    const found = await listRemovableDrives()
    setDrives(found)
    setDrive((current) => (found.some((d) => d.path === current) ? current : found[0]?.path ?? ''))
    if (found.length === 0) setStatus('No removable drive found. Put the SD card in a reader.', 'info')
  }

  async function writeToCard() {
    const bytes = clip ? getSdVideoBytes(clip.id) : null
    if (!clip || !bytes || !drive) return
    setBusy('Writing…')
    try {
      let log = ''
      await copyToSdCard(
        { drive, files: [{ path: sdvPath(clip.name), data: new Blob([bytes as BlobPart]) }] },
        (chunk) => { log += chunk },
      )
      // The helper's closing line counts what it wrote and what it left alone.
      const summary = /Card written \D+(\d+) file\(s\) copied/.exec(log)
      if (!summary) {
        setStatus(/\[error\].*/.exec(log)?.[0] ?? 'Could not write the card', 'error')
      } else {
        setStatus(Number(summary[1]) > 0
          ? `Wrote ${sdvPath(clip.name)} to ${drive}`
          : `${sdvPath(clip.name)} is already on ${drive}, so nothing was written`, 'success')
      }
    } catch (error) {
      // `fetch` rejects with a TypeError only when nothing answers; a refusal
      // (the card was taken out) carries the helper's own reason.
      setStatus(error instanceof TypeError
        ? 'The build tools are not running, so the card could not be written'
        : `The card could not be written: ${helperErrorText(error)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  const bandwidth = clip ? sdvBandwidth(clip.w, clip.h, clip.fps) : 0
  const ready = !!clip && !!getSdVideoBytes(clip.id)

  return (
    <div className={`nodrag ${styles.wrap}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.m4v,.mov,.webm,.ogv,.mkv"
        style={{ display: 'none' }}
        onChange={(event) => {
          if (event.target.files?.[0]) void importFile(event.target.files[0])
          event.target.value = ''
        }}
      />
      {clip ? (
        <>
          <div className={styles.meta}>
            <span className={styles.dims} title={clip.name}>
              {clip.w}×{clip.h} · {clip.fps} fps · {clip.frames}f
            </span>
            <button className={`nodrag ${styles.replaceBtn}`} disabled={!!busy} onClick={() => fileInputRef.current?.click()} title="Import another video">Replace</button>
            <button className={`nodrag ${styles.clearBtn}`} disabled={!!busy} onClick={remove} title="Remove the clip" aria-label="Remove the clip">✕</button>
          </div>
          <div className={styles.meta}>
            <span className={styles.dims}>{sdvPath(clip.name)} · {Math.round(bandwidth / 1000)} KB/s</span>
          </div>
          {bandwidth > SDV_BANDWIDTH_WARN && (
            <div className={styles.dims}>Above what an ESP32 reliably reads. Lower the frame rate.</div>
          )}
          <div className={styles.meta}>
            <select
              className="nodrag"
              value={drive}
              onFocus={() => { void refreshDrives() }}
              onChange={(event) => setDrive(event.target.value)}
              aria-label="SD card drive"
            >
              {drives.length === 0 && <option value="">Choose a card…</option>}
              {drives.map((d) => <option key={d.path} value={d.path}>{d.path} {d.label}</option>)}
            </select>
            <button
              className={`nodrag ${styles.replaceBtn}`}
              disabled={!!busy || !drive || !ready}
              onClick={() => { void writeToCard() }}
              title="Copy this clip onto the SD card"
            >
              Write to card
            </button>
          </div>
        </>
      ) : (
        <>
          <div className={styles.meta}>
            <span className={styles.dims}>Frame rate</span>
            <select className="nodrag" value={fps} onChange={(event) => setFps(Number(event.target.value))} aria-label="Frame rate">
              {FPS_CHOICES.map((rate) => <option key={rate} value={rate}>{rate} fps</option>)}
            </select>
          </div>
          <div
            className={`nodrag ${styles.dropZone}`}
            onDrop={(event) => {
              event.preventDefault(); event.stopPropagation()
              const file = event.dataTransfer.files[0]
              if (file) void importFile(file)
            }}
            onDragOver={(event) => event.preventDefault()}
            onClick={() => !busy && fileInputRef.current?.click()}
            {...dropZoneButtonProps}
          >
            <span className={styles.dropIcon}>[ {busy ? '...' : 'vid'} ]</span>
            <span>{busy ?? 'Drop a video'}</span>
          </div>
        </>
      )}
      {busy && clip && <div className={styles.dims}>{busy}</div>}
    </div>
  )
}
