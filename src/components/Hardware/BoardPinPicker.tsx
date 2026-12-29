import { useMemo, useState } from 'react'
import { rootGraphEdges, rootGraphNodes, useGraphStore } from '../../state/graphStore'
import {
  gpioRequirementForProperty,
  pinPropertyMayBeUnwired,
  propertyLabel,
} from '../../state/nodeLibrary'
import { NO_PIN, pinDisplayLabel, pinSupports, pinWarningForCapability } from '../../build/boards/boardGpio'
import { boardGpioInfo, useUploadStore } from '../../state/upload/uploadStore'
import { boardPinTable } from '../../build/boards/boardPinPolicy'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { lanePinIndex } from '../../state/output/dataLanes'
import { boardIdOf, boardPartition, primaryBoardId } from '../../build/boardPartition'
import { pinAssignmentBlockers } from '../../build/pins/pinAvailability'
import { assignPartPins } from '../../build/parts/partPinAssignment'
import { wifiRadioUsedIn } from '../../build/wifiRadio'
import { isPartPinRef, type PartPinRef } from '../../build/parts/partReferences'
import {
  expanderPinRequests, expanderPinUses, gpioExpanderChip, gpioExpanders,
} from '../../state/peripherals/gpioExpander'
import { partById } from '../../build/parts/partCatalogue'
import {
  adcChannelRequests, adcChannelUses, adcControllerPinRefusal, adcExpanderChip, adcExpanders, adcInputRefusal,
} from '../../state/peripherals/adcExpander'
import styles from './BoardPinPicker.module.css'

interface Props {
  nodeId: string
  nodeType: string
  propertyKey: string
  /** Nested assignments retain their full collector key (for example buttons.id.pin). */
  pinUseKey?: string
  properties: Record<string, unknown>
  value: number
  min?: number
  max?: number
  disabled?: boolean
  ariaLabel?: string
  /**
   * For a pin that is not a property of its own (a Button row's): the key the
   * expander rules know it by, and the node's whole properties to read them from.
   */
  expander?: { key: string; properties: Record<string, unknown> }
  /** A GPIO number, or a pin on a GPIO expander where the part may sit on one. */
  onChange: (value: number | PartPinRef) => void
}

/**
 * The one GPIO editor used by the hardware workbench.
 *
 * A physical assignment is useful only in the context of the selected board,
 * so the control names known-good pins, explains cautions, and still leaves an
 * escape hatch for custom boards and deliberate advanced wiring.
 */
/** A part whose pins a line may be wired to in place of the controller's. */
interface PinProvider {
  id: string
  label: string
  /** Why this part cannot take the line at all, or null. */
  refused: string | null
  pins: { label: string; held: boolean; blocked: string | null }[]
}

export default function BoardPinPicker(props: Props) {
  const saved = props.properties[props.propertyKey]
  const rootNodes = useGraphStore(rootGraphNodes)
  const rootEdges = useGraphStore(rootGraphEdges)
  const selectedFqbn = useUploadStore((state) => state.selectedFqbn)
  const nodes = useMemo(() => {
    const owner = rootNodes.find((node) => node.id === props.nodeId)
    const boardId = owner ? boardIdOf(owner, primaryBoardId(rootNodes)) : primaryBoardId(rootNodes)
    return boardPartition(rootNodes, rootEdges, boardId).nodes
  }, [rootNodes, rootEdges, props.nodeId])
  const providerKey = props.expander?.key ?? props.propertyKey
  const consumerProperties = props.expander?.properties ?? props.properties
  // A digital line may sit on a GPIO expander and an analog one on an external
  // ADC; no line is both. Each list is the parts on this part's own board.
  const digital = expanderPinRequests(props.nodeType, consumerProperties).find((entry) => entry.key === providerKey)
  const analog = adcChannelRequests(props.nodeType, consumerProperties).find((entry) => entry.key === providerKey)
  const providers = useMemo((): PinProvider[] => {
    const mine = (use: { nodeId: string; key: string }) => use.nodeId === props.nodeId && use.key === providerKey
    const labelOf = (node: { data: { properties: Record<string, unknown> } }, fallback: string) =>
      partById(String(node.data.properties.partId ?? ''))?.label ?? fallback
    if (digital) {
      const taken = new Set(expanderPinUses(nodes).filter((use) => !mine(use)).map((use) => `${use.expanderId}:${use.pin}`))
      return gpioExpanders(nodes).flatMap((node) => {
        const chip = gpioExpanderChip(node.data.properties as Record<string, unknown>)
        return chip ? [{
          id: node.id, label: labelOf(node, chip.device),
          refused: digital.needsHighDrive && !chip.drivesHigh ? 'cannot drive this input high' : null,
          pins: chip.pinLabels.map((label, pin) => ({
            label, held: taken.has(`${node.id}:${pin}`),
            blocked: digital.mode === 'input' && chip.outputOnly.includes(pin) ? 'output only' : null,
          })),
        }] : []
      })
    }
    if (analog) {
      // A differential sensor's own other side is not "in use" to it: S+ and S- move together.
      const taken = new Set(adcChannelUses(nodes).filter((use) => use.nodeId !== props.nodeId || (!mine(use) && !analog.pair))
        .map((use) => `${use.adcId}:${use.channel}`))
      return adcExpanders(nodes).flatMap((node) => {
        const chip = adcExpanderChip(node.data.properties as Record<string, unknown>)
        return chip ? [{
          id: node.id, label: labelOf(node, chip.device), refused: null,
          pins: chip.channelLabels.map((label, channel) => ({
            label, held: taken.has(`${node.id}:${channel}`),
            blocked: adcInputRefusal(props.nodeType, consumerProperties, providerKey, node.id, chip, channel, taken),
          })),
        }] : []
      })
    }
    return []
  }, [nodes, digital, analog, props.nodeId, props.nodeType, consumerProperties, providerKey])
  // A line only an ADC pair reads (a differential sensor's S+ and S-) has no controller pin to fall back to.
  const controllerRefused = adcControllerPinRefusal(props.nodeType, consumerProperties, providerKey)

  const onProvider = isPartPinRef(saved) ? providers.find((provider) => provider.id === saved.part) : undefined
  // A pin on another part that is not one this line can sit on (a reference a
  // later version wrote) is shown and left exactly as saved: editing it would
  // replace it with a number.
  if (isPartPinRef(saved) && !onProvider) {
    return (
      <div className={styles.field}>
        <span className={styles.warning}>On another part ({saved.part}, pin {saved.pin}); this version can’t wire it yet.</span>
      </div>
    )
  }
  if (providers.length === 0) {
    return controllerRefused
      ? <div className={styles.field}><span className={styles.warning}>Reads across two inputs of an ADC board: add one (an ADS1115) to this board.</span></div>
      : <BoardGpioPicker {...props} />
  }

  const firstFree = (provider: PinProvider) => provider.pins.findIndex((pin) => !pin.held && !pin.blocked)
  // Back on the controller: a pin chosen the way a new part's are, from the
  // board's own safe pool, that can do what this line does and nothing holds.
  // Null when the board has none left, and then the line stays where it is.
  const freeBoardPin = (): number | null => {
    const requirement = gpioRequirementForProperty(props.nodeType, props.propertyKey, props.properties)
    const capability = requirement?.pullup ? 'pullup' : requirement?.capability
    const assigned = assignPartPins(selectedPhysicalBoardProfile(nodes), selectedFqbn, nodes, [{ key: 'pin', capability }], {
      wifiRadio: wifiRadioUsedIn(nodes),
    })
    return assigned.ok ? assigned.pins.pin : null
  }
  const boardFull = !!onProvider && !controllerRefused && freeBoardPin() === null
  const toBoard = () => {
    const pin = freeBoardPin()
    if (pin !== null) props.onChange(pin)
  }
  const name = props.ariaLabel ?? propertyLabel(props.nodeType, props.propertyKey, props.properties)
  return (
    <div className={styles.field}>
      <select
        className={styles.select}
        disabled={props.disabled}
        value={onProvider?.id ?? ''}
        aria-label={`${name} wired to`}
        onChange={(event) => {
          const provider = providers.find((entry) => entry.id === event.target.value)
          if (!provider) { toBoard(); return }
          const pin = firstFree(provider)
          if (pin >= 0) props.onChange({ part: provider.id, pin })
        }}
      >
        <option value="" disabled={!!controllerRefused || boardFull}>Controller pin{controllerRefused ? ` (${controllerRefused})` : boardFull ? ' (no free pin)' : ''}</option>
        {providers.map((provider) => {
          const full = firstFree(provider) < 0
          return (
            <option key={provider.id} value={provider.id} disabled={!!provider.refused || (full && provider.id !== onProvider?.id)}>
              {provider.label}{provider.refused ? ` (${provider.refused})` : full ? ' (no free pin)' : ''}
            </option>
          )
        })}
      </select>
      {onProvider && isPartPinRef(saved) ? (
        <select
          className={styles.select}
          disabled={props.disabled}
          value={String(saved.pin)}
          aria-label={name}
          onChange={(event) => props.onChange({ part: onProvider.id, pin: Number(event.target.value) })}
        >
          {onProvider.pins.map((pin, index) => (
            <option key={pin.label} value={index} disabled={pin.held || !!pin.blocked}>
              {pin.label}{pin.held ? ' (in use)' : pin.blocked ? ` (${pin.blocked})` : ''}
            </option>
          ))}
        </select>
      ) : controllerRefused ? null : <BoardGpioPicker {...props} />}
    </div>
  )
}

function BoardGpioPicker({
  nodeId,
  nodeType,
  propertyKey,
  pinUseKey = propertyKey,
  properties,
  value,
  min = 0,
  max = 255,
  disabled = false,
  ariaLabel,
  onChange,
}: Props) {
  const selectedFqbn = useUploadStore((state) => state.selectedFqbn)
  const rootNodes = useGraphStore(rootGraphNodes)
  const rootEdges = useGraphStore(rootGraphEdges)
  const { nodes, edges } = useMemo(() => {
    const owner = rootNodes.find((node) => node.id === nodeId)
    const boardId = owner ? boardIdOf(owner, primaryBoardId(rootNodes)) : primaryBoardId(rootNodes)
    return boardPartition(rootNodes, rootEdges, boardId)
  }, [rootNodes, rootEdges, nodeId])
  const blockers = useMemo(() =>
    pinAssignmentBlockers(nodes, edges, nodeId, nodeType, pinUseKey, selectedFqbn),
  [nodes, edges, nodeId, nodeType, pinUseKey, selectedFqbn])
  // A custom board's own exposed pins replace the chip table outright.
  const board = useMemo(() => selectedPhysicalBoardProfile(nodes), [nodes])
  const gpio = board ? boardPinTable(board, selectedFqbn) : boardGpioInfo(selectedFqbn)
  const [customOpen, setCustomOpen] = useState(false)
  const label = propertyLabel(nodeType, propertyKey, properties)
  // A lane pin carries the same signal as the output's data pin.
  const requirement = gpioRequirementForProperty(nodeType, lanePinIndex(propertyKey) !== null ? 'dataPin' : propertyKey, properties)

  const compatible = useMemo(() => {
    if (!gpio) return []
    if (!requirement) return gpio.recommended
    return gpio.recommended.filter((pin) =>
      pinSupports(pin, requirement.capability)
      && (!requirement.pullup || pinSupports(pin, 'pullup')),
    )
  }, [gpio, requirement])

  const mayUnwire = pinPropertyMayBeUnwired(nodeType, propertyKey)
  const unwired = mayUnwire && value === NO_PIN
  const selected = gpio?.recommended.find((pin) => pin.pin === value)
    ?? gpio?.caution.find((pin) => pin.pin === value)
  const isRecommended = unwired || compatible.some((pin) => pin.pin === value)
  const knownPins = [...(gpio?.recommended ?? []), ...(gpio?.caution ?? [])]
  const boardMax = Math.min(max, Math.max(min, gpio?.maxPin ?? 0, ...knownPins.map((pin) => pin.pin)))

  const conflicts = unwired ? [] : blockers.get(value) ?? []

  const note = mayUnwire && value === NO_PIN
    ? (gpio ? 'This line is not driven.' : 'This line is not driven until a pin number is entered.')
    : !gpio
      ? 'Custom board: enter the GPIO number from its pinout.'
      : !selected
        ? `GPIO ${value} is not listed for this board.`
        : pinWarningForCapability(selected, requirement?.capability) ?? selected.note

  if (!gpio || customOpen || (!unwired && (compatible.length === 0 || !isRecommended))) {
    return (
      <div className={styles.field}>
        <div className={styles.customRow}>
          <input
            className={styles.input}
            type="number"
            min={min}
            max={boardMax || max}
            step={1}
            disabled={disabled}
            value={value}
            aria-label={ariaLabel ?? label}
            onChange={(event) => {
              const next = Math.round(Number(event.target.value))
              if (Number.isFinite(next)) onChange(Math.max(min, Math.min(boardMax || max, next)))
            }}
          />
          {gpio && compatible.length > 0 && (
            <button
              type="button"
              className={styles.knownButton}
              disabled={disabled}
              onClick={() => setCustomOpen(false)}
            >
              Known pins
            </button>
          )}
          {/* A pin outside the known list (a CYD's own touch IRQ on input-only
              GPIO 36) shows this box, which has no No GPIO entry of its own. */}
          {mayUnwire && !unwired && (
            <button
              type="button"
              className={styles.knownButton}
              disabled={disabled}
              onClick={() => onChange(NO_PIN)}
            >
              No GPIO
            </button>
          )}
        </div>
        {(note || conflicts.length > 0) && (
          <span className={conflicts.length > 0 ? styles.warning : styles.note}>
            {conflicts.length > 0 ? `Also assigned to ${conflicts.join(', ')}.` : note}
          </span>
        )}
      </div>
    )
  }

  return (
    <div className={styles.field}>
      <select
        className={styles.select}
        disabled={disabled}
        value={String(value)}
        aria-label={ariaLabel ?? label}
        onChange={(event) => {
          if (event.target.value === '__custom__') {
            setCustomOpen(true)
            return
          }
          const next = Number(event.target.value)
          if (!blockers.has(next)) onChange(next)
        }}
      >
        {mayUnwire && <option value={NO_PIN}>No GPIO</option>}
        {compatible.map((pin) => {
          const occupiedBy = blockers.get(pin.pin)
          const detail = occupiedBy
            ? `Pin used by ${occupiedBy.join(', ')}`
            : pinWarningForCapability(pin, requirement?.capability) ?? pin.note
          return (
            <option key={pin.pin} value={pin.pin} disabled={!!occupiedBy}>
              {`${pinDisplayLabel(pin)}${detail ? ` — ${detail}` : ''}`}
            </option>
          )
        })}
        <option value="__custom__">Other GPIO…</option>
      </select>
      {unwired && conflicts.length === 0 && (
        <span className={styles.note}>This line is not driven.</span>
      )}
      {conflicts.length > 0 && (
        <span className={styles.warning}>
          {`Also assigned to ${conflicts.join(', ')}.`}
        </span>
      )}
    </div>
  )
}
