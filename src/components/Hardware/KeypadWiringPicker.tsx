import { useMemo } from 'react'
import { rootGraphEdges, rootGraphNodes, useGraphStore } from '../../state/graphStore'
import { boardIdOf, boardPartition, primaryBoardId } from '../../build/boardPartition'
import { partById } from '../../build/parts/partCatalogue'
import { isPartPinRef } from '../../build/parts/partReferences'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { keypadPinsOnBoard, keypadPinsOnExpander } from '../../build/pins/keypadWiring'
import { gpioExpanderChip, gpioExpanders, keypadExpanderId } from '../../state/peripherals/gpioExpander'
import { keypadColKeys, keypadRowKeys } from '../../state/peripherals/keypad'
import { useUploadStore } from '../../state/upload/uploadStore'
import styles from './BoardPinPicker.module.css'

interface Props {
  nodeId: string
  properties: Record<string, unknown>
  /** The row's own label, and the class of the panel row it is drawn in. */
  label: string
  rowClassName: string
  ariaLabel: string
}

/**
 * Where a keypad's rows and columns all go: the controller's pins, or one GPIO
 * expander on the same board. The sketch scans one carrier or the other, so
 * this moves every line in one edit (build/pins/keypadWiring.ts) instead of
 * leaving the user to step through a split keypad one picker at a time. The
 * per-line pickers below still choose each line's pin.
 */
export default function KeypadWiringPicker({ nodeId, properties, label, rowClassName, ariaLabel }: Props) {
  const rootNodes = useGraphStore(rootGraphNodes)
  const rootEdges = useGraphStore(rootGraphEdges)
  const updateNodeProperties = useGraphStore((state) => state.updateNodeProperties)
  const selectedFqbn = useUploadStore((state) => state.selectedFqbn)
  const nodes = useMemo(() => {
    const owner = rootNodes.find((node) => node.id === nodeId)
    const boardId = owner ? boardIdOf(owner, primaryBoardId(rootNodes)) : primaryBoardId(rootNodes)
    return boardPartition(rootNodes, rootEdges, boardId).nodes
  }, [rootNodes, rootEdges, nodeId])

  const carriers = useMemo(() => gpioExpanders(nodes).flatMap((node) => {
    const nodeProperties = node.data.properties as Record<string, unknown>
    const chip = gpioExpanderChip(nodeProperties)
    return chip ? [{
      id: node.id,
      label: partById(String(nodeProperties.partId ?? ''))?.label ?? chip.device,
      pins: keypadPinsOnExpander(nodes, nodeId, node.id),
    }] : []
  }), [nodes, nodeId])
  const boardPins = useMemo(
    () => keypadPinsOnBoard(nodes, nodeId, selectedPhysicalBoardProfile(nodes), selectedFqbn),
    [nodes, nodeId, selectedFqbn],
  )
  if (carriers.length === 0) return null

  const lines = [...keypadRowKeys(properties.partId), ...keypadColKeys(properties.partId)].map((key) => properties[key])
  const onExpander = keypadExpanderId(properties)
  const value = onExpander ?? (lines.some(isPartPinRef) ? 'split' : '')
  return (
    <label className={rowClassName} title="Moves every row and column line together: a keypad is scanned on one carrier.">
      <span>{label}</span>
      <div className={styles.field}>
        <select
          className={styles.select}
          value={value}
          aria-label={ariaLabel}
          onChange={(event) => {
            const pins = event.target.value === ''
              ? boardPins
              : carriers.find((carrier) => carrier.id === event.target.value)?.pins
            if (pins) updateNodeProperties(nodeId, pins)
          }}
        >
          <option value="" disabled={!boardPins && value !== ''}>Controller pins{boardPins || value === '' ? '' : ' (not enough free pins)'}</option>
          {value === 'split' && <option value="split" disabled>Split: choose one carrier</option>}
          {onExpander && !carriers.some((carrier) => carrier.id === onExpander) && (
            <option value={onExpander} disabled>A part this version can’t wire ({onExpander})</option>
          )}
          {carriers.map((carrier) => (
            <option key={carrier.id} value={carrier.id} disabled={!carrier.pins}>
              {carrier.label}{carrier.pins ? '' : ' (not enough free pins)'}
            </option>
          ))}
        </select>
      </div>
    </label>
  )
}
