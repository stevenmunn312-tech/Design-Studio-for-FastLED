import { useMemo } from 'react'
import { rootGraphEdges, rootGraphNodes, useGraphStore } from '../../state/graphStore'
import { boardIdOf, boardPartition, primaryBoardId } from '../../build/boardPartition'
import { partById } from '../../build/parts/partCatalogue'
import { I2C_BUS_PROPERTY, usesOffBoardI2cBus } from '../../build/parts/partReferences'
import { i2cMultiplexerChip, i2cMultiplexers, mayUseI2cMultiplexer, muxChannelRef } from '../../state/peripherals/i2cMultiplexer'
import styles from './BoardPinPicker.module.css'

interface Props {
  nodeId: string
  nodeType: string
  properties: Record<string, unknown>
  /** The label of the row this sits in, for the control's accessible name. */
  ariaLabel: string
}

/**
 * Which I2C bus a part is on: the controller's own, or one channel of an I2C
 * multiplexer on the same board (state/peripherals/i2cMultiplexer.ts).
 *
 * One list, a channel per row, because two parts may share a channel as long
 * as their addresses differ. A bus this version cannot open (one a later
 * version wrote) is shown and kept until the user picks another.
 */
export default function I2cBusPicker({ nodeId, nodeType, properties, ariaLabel }: Props) {
  const rootNodes = useGraphStore(rootGraphNodes)
  const rootEdges = useGraphStore(rootGraphEdges)
  const updateNodeProperty = useGraphStore((state) => state.updateNodeProperty)
  const multiplexers = useMemo(() => {
    const owner = rootNodes.find((node) => node.id === nodeId)
    const boardId = owner ? boardIdOf(owner, primaryBoardId(rootNodes)) : primaryBoardId(rootNodes)
    return i2cMultiplexers(boardPartition(rootNodes, rootEdges, boardId).nodes).flatMap((node) => {
      const nodeProperties = node.data.properties as Record<string, unknown>
      const chip = i2cMultiplexerChip(nodeProperties)
      return chip ? [{ id: node.id, label: partById(String(nodeProperties.partId ?? ''))?.label ?? chip.device, channels: chip.channels }] : []
    })
  }, [rootNodes, rootEdges, nodeId])

  const saved = muxChannelRef(properties)
  const known = saved && mayUseI2cMultiplexer(nodeType, properties)
    && multiplexers.some((mux) => mux.id === saved.part && saved.channel >= 0 && saved.channel < mux.channels)
  const value = !usesOffBoardI2cBus(properties) ? '' : known && saved ? `${saved.part}#${saved.channel}` : 'unknown'
  return (
    <div className={styles.field}>
      <select
        className={styles.select}
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => {
          const [part, channel] = event.target.value.split('#')
          updateNodeProperty(nodeId, I2C_BUS_PROPERTY, part ? { part, channel: Number(channel) } : undefined)
        }}
      >
        <option value="">Controller bus</option>
        {value === 'unknown' && <option value="unknown" disabled>A bus this version can’t open</option>}
        {mayUseI2cMultiplexer(nodeType, properties) && multiplexers.flatMap((mux) =>
          Array.from({ length: mux.channels }, (_, channel) => (
            <option key={`${mux.id}#${channel}`} value={`${mux.id}#${channel}`}>{mux.label}, channel {channel}</option>
          )))}
      </select>
    </div>
  )
}
