import { useGraphStore, useNodeProperties } from '../../../state/graphStore'
import { useDmxStore } from '../../../state/peripherals/dmxStore'
import { dmxListenPort, dmxListenUniverse, dmxNetworkProtocol } from '../../../state/peripherals/dmxTransceiver'
import styles from './DmxInputBody.module.css'
import BoardNetworkNote from './BoardNetworkNote'
import BenchPartAction from './BenchPartAction'

function statusLabel(helperOnline: boolean, listening: boolean, live: boolean, error: string, protocol: string): string {
  if (!helperOnline) return 'HELPER OFFLINE'
  if (error) return 'LISTENER ERROR'
  if (!listening) return 'NOT LISTENING'
  return live ? `${protocol.toUpperCase()} LIVE` : 'LISTENING'
}

export default function DmxInputBody({ nodeId }: { nodeId: string }) {
  const props = useNodeProperties(nodeId)
  const helperOnline = useDmxStore((s) => s.helperOnline)
  const listening = useDmxStore((s) => s.listening)
  const live = useDmxStore((s) => s.live)
  const packetRate = useDmxStore((s) => s.packetRate)
  const error = useDmxStore((s) => s.error)
  const snapshot = useDmxStore((s) => s.snapshot)
  const trusted = useGraphStore((s) => s.trusted)

  const universe = dmxListenUniverse(props)
  // Art-Net or sACN; null is the wired DMX512 receiver, which the preview
  // cannot hear. The listener itself belongs to NetworkInputListeners, which
  // holds it until the workspace is trusted.
  const protocol = dmxNetworkProtocol(props)
  const listenPort = dmxListenPort(props)
  const network = protocol !== null

  const label = !trusted ? 'LISTENER HELD — UNTRUSTED' : statusLabel(helperOnline, listening, live, error, protocol ?? 'Art-Net')
  const liveValues = snapshot.channels.slice(0, 4)

  return (
    <div className={styles.body}>
      <div className={styles.status} data-active={live}>
        <span />
        {network ? label : 'DMX512 FIRMWARE MODE'}
      </div>
      <div className={styles.readout}>
        <span>universe {universe} · udp {listenPort}</span>
        <span>{packetRate > 0 ? `${packetRate.toFixed(1)} fps` : 'idle'}</span>
      </div>
      <div className={styles.readout}>
        <span>ch 1-4</span>
        <span>{liveValues.map((value) => String(value).padStart(3, ' ')).join(' ')}</span>
      </div>
      {error && <div className={styles.note}>{error}</div>}
      {network && !trusted && (
        <div className={styles.note}>
          This listener came with a project made on another computer, so it stays closed until you say so. Choose <strong>Run it</strong> in the bar above the canvas to start receiving {protocol}.
        </div>
      )}
      {!network && (
        <div className={styles.note}>Preview listens for Art-Net or sACN only; firmware reads the DMX transceiver on the bench, on a UART Studio allocates.</div>
      )}
      {!network && <BenchPartAction nodeId={nodeId} nodeType="DmxTransceiver" />}
      {network && <BoardNetworkNote nodeId={nodeId} />}
    </div>
  )
}
