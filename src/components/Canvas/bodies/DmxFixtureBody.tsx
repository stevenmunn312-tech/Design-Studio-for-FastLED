import { useGraphStore } from '../../../state/graphStore'
import {
  dmxFixtureChannelsLabel, dmxFixtureLineLabel, dmxFixtureTargetLabel, dmxFixtureUsesNetwork,
} from '../../../state/peripherals/dmxFixture'
import styles from './DmxInputBody.module.css'
import BoardNetworkNote from './BoardNetworkNote'

/**
 * Where a DMX Fixture is sent, on the node: the channels it takes and the line
 * or network universe they are on (state/peripherals/dmxFixture.ts), so the
 * address to set on the fixture is read off the canvas. An Art-Net fixture
 * says whether it is broadcast or sent to one node, and a fixture sent over
 * the network says whose network carries it.
 */
export default function DmxFixtureBody({ nodeId }: { nodeId: string }) {
  const span = useGraphStore((s) => {
    const node = s.nodes.find((entry) => entry.id === nodeId)
    if (!node) return ''
    const properties = node.data.properties as Record<string, unknown>
    const target = dmxFixtureTargetLabel(properties)
    return `${dmxFixtureChannelsLabel(node)} on ${dmxFixtureLineLabel(properties)}${target ? `, ${target}` : ''}`
  })
  const network = useGraphStore((s) => {
    const node = s.nodes.find((entry) => entry.id === nodeId)
    return node ? dmxFixtureUsesNetwork(node) : false
  })
  if (!span) return null
  return (
    <div className={styles.body}>
      <div className={styles.note}>{span}</div>
      {network && <BoardNetworkNote nodeId={nodeId} />}
    </div>
  )
}
