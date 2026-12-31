import { useShallow } from 'zustand/react/shallow'
import { describePort, type PortStatus } from '../../utils/portStatus'
import { boardPartitionOf, useGraphStore } from '../graphStore'
import { useNetworkCredentialsStore } from '../peripherals/networkCredentials'
import { wirelessTargetIn, wirelessUpdatesIn } from '../peripherals/wirelessUpdates'
import { useUiStore } from '../uiStore'
import { useUploadStore } from './uploadStore'

export interface UploadPort {
  /** Where Upload sends the project, in the words every surface shares. */
  port: PortStatus
  /** Uploads go to the board over the network, not through the USB port. */
  overNetwork: boolean
}

/** The active board's upload destination: its USB port, or the network. */
export function useUploadPort(): UploadPort {
  const { helper, selectedPort, ports, portsScanned, overNetwork } = useUploadStore(useShallow((s) => ({
    helper: s.helper, selectedPort: s.selectedPort, ports: s.ports, portsScanned: s.portsScanned,
    overNetwork: s.overNetwork,
  })))
  const activeBoardId = useUiStore((s) => s.activeBoardId)
  // `wirelessTargetIn` reads the credentials store, so a change to it re-renders.
  useNetworkCredentialsStore((s) => (overNetwork ? s.byNodeId : null))
  const networkHost = useGraphStore((s) => {
    if (!overNetwork) return undefined
    const { nodes } = boardPartitionOf(s, activeBoardId)
    return wirelessUpdatesIn(nodes) ? wirelessTargetIn(nodes)?.host ?? null : undefined
  })
  return {
    port: describePort({ helper, selectedPort, ports, portsScanned, networkHost }),
    overNetwork: networkHost !== undefined,
  }
}
