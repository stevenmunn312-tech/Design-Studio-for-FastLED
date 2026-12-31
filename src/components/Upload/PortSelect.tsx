import { useBoardPartition } from '../../state/graphStore'
import { wirelessUpdatesIn } from '../../state/peripherals/wirelessUpdates'
import { useUiStore } from '../../state/uiStore'
import { useUploadFields } from '../../state/upload/useUploadFields'
import styles from './Upload.module.css'

/** The option value for the network, which no serial port is named. */
const NETWORK = 'network'

/**
 * Where uploads to the active board go: one of the computer's serial ports,
 * or, for a board with Wireless updates on, the network. The serial port
 * stays chosen behind the network, for the tools that talk over USB.
 */
export default function PortSelect({ disabled }: { disabled: boolean }) {
  const { ports, selectedPort, overNetwork, setSelectedPort, setOverNetwork } = useUploadFields(
    'ports', 'selectedPort', 'overNetwork', 'setSelectedPort', 'setOverNetwork')
  const { nodes } = useBoardPartition(useUiStore((s) => s.activeBoardId))
  const wireless = wirelessUpdatesIn(nodes)
  const present = ports.some((port) => port.address === selectedPort)
  return (
    <select
      className={styles.select}
      value={wireless && overNetwork ? NETWORK : present ? selectedPort : ''}
      onChange={(event) => {
        const network = event.target.value === NETWORK
        if (!network) setSelectedPort(event.target.value)
        setOverNetwork(network)
      }}
      disabled={disabled}
    >
      {ports.length === 0 && <option value="" disabled={wireless}>No boards detected</option>}
      {/* Without this the first port reads as chosen, and picking it changes nothing. */}
      {ports.length > 0 && !present && <option value="" disabled>Choose a port…</option>}
      {ports.map((port) => (
        <option key={port.address} value={port.address}>
          {port.label}{port.boards[0]?.name ? ` · ${port.boards[0].name}` : ''}
        </option>
      ))}
      {wireless && <option value={NETWORK}>Over the network</option>}
    </select>
  )
}
