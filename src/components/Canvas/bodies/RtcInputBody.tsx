import { RTC_CHIPS } from '../../../state/peripherals/rtcDevices'
import { useEffect, useMemo, useState } from 'react'
import {
  formatRtcDate, formatRtcTime, rtcPreviewSnapshot, rtcTimeSource,
  type RtcPreview,
} from '../../../state/peripherals/rtc'
import { boardPartitionOf, useGraphStore } from '../../../state/graphStore'
import { usePreviewStore } from '../../../state/previewStore'
import { useUiStore } from '../../../state/uiStore'
import { rtcModuleDevice, rtcModuleIn } from '../../../state/peripherals/rtcModule'
import { useNodeBoardId } from '../../Hardware/boardSelection'
import { addRtcModuleToBoard } from '../../Hardware/hardwarePartActions'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { useStreamStore } from '../../../state/output/streamStore'
import { setRtcDateTime } from '../../../utils/backendClient'
import styles from './RtcInputBody.module.css'
import BoardNetworkNote from './BoardNetworkNote'

const REFRESH_MS = 250

function localDateTimeCommandValue(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`
}

function sourceLabel(timeSource: string, device: string): string {
  switch (timeSource) {
    case 'Manual': return 'MANUAL SEED'
    case 'NTP': return 'NTP / TIME ZONE'
    case 'DS3231': return `${device} / I2C`
    default: return 'COMPILE TIME'
  }
}

/** The node's live evaluator outputs, when the preview loop has published them —
 *  so this readout shows exactly the values downstream nodes are seeing rather
 *  than a second, separately-ticking clock. */
function publishedSnapshot(ports: Record<string, unknown> | undefined): RtcPreview | null {
  if (!ports || typeof ports.secondsOfDay !== 'number') return null
  const n = (key: string) => Number(ports[key] ?? 0)
  return {
    hour: n('hour'), minute: n('minute'), second: n('second'),
    weekday: n('weekday'), day: n('day'), month: n('month'), year: n('year'),
    secondsOfDay: n('secondsOfDay'),
    weekend: Boolean(ports.weekend),
    valid: Boolean(ports.valid),
    synced: Boolean(ports.synced),
    stale: Boolean(ports.stale),
  }
}

export default function RtcInputBody({ nodeId }: { nodeId: string }) {
  const properties = useGraphStore((s) => s.nodes.find((node) => node.id === nodeId)?.data.properties)
  const timeSource = rtcTimeSource(properties)
  // Local fallback for when the render loop isn't publishing this node (preview
  // paused, or the node is outside the evaluated hot set).
  const [fallback, setFallback] = useState(() => rtcPreviewSnapshot(properties))
  const publishedPorts = usePreviewStore((s) => s.outputs.get(nodeId))
  const live = useMemo(() => publishedSnapshot(publishedPorts), [publishedPorts])
  const snapshot = live ?? fallback
  const selectedPort = useUploadStore((s) => s.selectedPort)
  const helperReady = useUploadStore((s) => s.helper?.ok === true)
  const uploadBusy = useUploadStore((s) => s.busy)
  const stopSerial = useUploadStore((s) => s.stopSerial)
  const [setStatus, setSetStatus] = useState<'idle' | 'setting' | 'done' | 'error'>('idle')
  const [setMessage, setSetMessage] = useState('')
  // The clock module this clock reads is the one on its own board's bench.
  const boardId = useNodeBoardId(nodeId)
  const device = useGraphStore((s) => rtcModuleDevice(boardPartitionOf(s, boardId).nodes))
  const hasModule = useGraphStore((s) => rtcModuleIn(boardPartitionOf(s, boardId).nodes) !== null)
  const addModule = () => {
    const result = addRtcModuleToBoard(boardId)
    useUiStore.getState().setStatus(result.ok ? `Added ${result.label} on the board's I2C pins` : result.reason, result.ok ? 'success' : 'info')
  }

  const setFromComputer = async () => {
    if (!selectedPort || !helperReady || uploadBusy || setStatus === 'setting') return
    setSetStatus('setting')
    setSetMessage('Writing…')
    stopSerial()
    await useStreamStore.getState().stop()
    const value = localDateTimeCommandValue(new Date())
    const result = await setRtcDateTime(selectedPort, value)
    const serialMessage = result.serialMessage
      ?? (result.ok ? 'RTC clock set successfully' : `RTC clock set failed: ${result.error ?? 'unknown error'}`)
    useUploadStore.setState((state) => ({
      serialLog: `${state.serialLog}${state.serialLog && !state.serialLog.endsWith('\n') ? '\n' : ''}${serialMessage}\n`.slice(-60000),
    }))
    if (result.ok) {
      setSetStatus('done')
      setSetMessage(`Set to ${value}`)
    } else {
      setSetStatus('error')
      setSetMessage(result.error ?? 'RTC write failed')
    }
  }

  useEffect(() => {
    setFallback(rtcPreviewSnapshot(properties))
    const timer = window.setInterval(() => setFallback(rtcPreviewSnapshot(properties)), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [properties])

  return (
    <div className={styles.body}>
      <div className={`${styles.status} ${snapshot.valid ? '' : styles.statusBad}`}>
        <span />
        {snapshot.valid ? 'PREVIEW CLOCK' : 'CLOCK INVALID'}
      </div>
      <div className={styles.readout}>
        <span>{snapshot.valid ? formatRtcTime(snapshot) : '--:--:--'}</span>
        <span>{snapshot.valid ? 'valid' : 'invalid'}</span>
      </div>
      <div className={styles.readout}>
        <span>{snapshot.valid ? formatRtcDate(snapshot) : '--'}</span>
        <span>{snapshot.weekend ? 'weekend' : 'weekday'}</span>
      </div>
      <div className={styles.readout}>
        <span>{sourceLabel(timeSource, device)}</span>
        <span>{timeSource}</span>
      </div>
      {timeSource === 'Manual' && !snapshot.valid && (
        <div className={styles.note}>
          The manual start date/time is not a real calendar instant, so the firmware clock
          never starts and every output stays at zero. Fix the Manual Start fields below.
        </div>
      )}
      {timeSource === 'DS3231' && !hasModule && (
        <div className={styles.rtcAction}>
          <button
            type="button"
            className={`nodrag ${styles.setButton}`}
            onClick={addModule}
            title="Put a DS3231 clock module on this board's bench, on its I2C pins"
          >
            Add clock module
          </button>
          <span>No clock module on the bench yet; the preview stands in for one.</span>
        </div>
      )}
      {timeSource === 'DS3231' && hasModule && (
        <>
          <div className={styles.rtcAction}>
            <button
              type="button"
              className={`nodrag ${styles.setButton}`}
              disabled={!selectedPort || !helperReady || uploadBusy || setStatus === 'setting'}
              onClick={setFromComputer}
              title={!helperReady ? 'Start the local upload helper first' : !selectedPort ? 'Select the board USB port first' : 'Write this computer’s local date and time to the clock module'}
            >
              {setStatus === 'setting' ? 'Setting…' : 'Set from computer'}
            </button>
            <span className={setStatus === 'error' ? styles.actionError : setStatus === 'done' ? styles.actionDone : ''}>
              {setMessage || (selectedPort ? selectedPort : 'Select a USB port')}
            </span>
          </div>
          <div className={styles.note}>
            Preview simulates a healthy module with the browser clock. Firmware reads the {device}
            on the bench at address 0x{(RTC_CHIPS[device]?.address ?? 0x68).toString(16).toUpperCase()} over its SDA/SCL pins. Set from computer writes the
            physical module through the selected USB port; it never runs automatically.
          </div>
        </>
      )}
      {timeSource === 'NTP' && <BoardNetworkNote nodeId={nodeId} />}
    </div>
  )
}
