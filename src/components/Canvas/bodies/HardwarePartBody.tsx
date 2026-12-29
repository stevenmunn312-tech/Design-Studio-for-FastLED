import { useState } from 'react'
import { boardPartitionOf, rootGraphNodes, useGraphStore, useNodeProperties } from '../../../state/graphStore'
import { boardIdOf, boardNodesIn, primaryBoardId } from '../../../build/boardPartition'
import { useShallow } from 'zustand/react/shallow'
import { useUiStore } from '../../../state/uiStore'
import { outputSizeLabel } from '../../../state/output/ledOutputForm'
import { ledProductOf, ledPartId } from '../../../state/output/ledProduct'
import { PART_FIELDS, partFieldOptions } from '../../../build/parts/partFields'
import {
  isGpioPinProperty,
  isPropertyEnabled,
  libraryDefaults,
  propertyDescription,
  propertyLabel,
  propertyMeta,
} from '../../../state/nodeLibrary'
import ClampedNumberInput from '../ClampedNumberInput'
import styles from './BoardNodeBody.module.css'
import PartIdentity from '../../Hardware/PartIdentity'
import BoardPinPicker from '../../Hardware/BoardPinPicker'
import I2cBusPicker from '../../Hardware/I2cBusPicker'
import KeypadWiringPicker from '../../Hardware/KeypadWiringPicker'
import { i2cMultiplexers, mayUseI2cMultiplexer } from '../../../state/peripherals/i2cMultiplexer'
import { usesOffBoardI2cBus } from '../../../build/parts/partReferences'
import DataLanesSection from './DataLanesSection'
import { buttonBoardPin, normalizeButtonBankEntries } from '../../../state/player/buttonBank'
import { buttonRowExpanderKey } from '../../../state/peripherals/gpioExpander'
import { ADC_NEGATIVE_PIN_KEY, adcPinUpdates } from '../../../state/peripherals/adcExpander'
import { ANALOG_SENSOR_NODE_TYPE, analogSensorIsDifferential } from '../../../state/peripherals/analogSensor'
import { buttonRead, buttonRowPullupApplies } from '../../../state/peripherals/button'
import { partPinLabelForProperty, partRenderSrc } from '../../../build/parts/partCatalogue'
import { i2sAudioStage } from '../../../state/audio/audioOutput'
import { resolvePartIdentity } from '../../../build/parts/partOptions'
import { usePartCatalogueVersion } from '../../../build/parts/usePartCatalogueVersion'
import { encoderIsBare } from '../../../state/peripherals/encoder'
import { converterSourceFor } from '../../../state/peripherals/pdTrigger'
import {
  POWER_SUPPLY_NODE_TYPE,
  SUPPLY_POWERED_NODE_TYPES,
  powerSupplies,
  powerSupplyName,
  powerSupplyPart,
  powerSupplyRating,
  powerSupplyRatingLabel,
  supplyForLoad,
} from '../../../state/peripherals/powerSupply'
import PwmStripsField from './PwmStripsField'
import { batteryModuleCanChargeOnly, batteryModuleSpec } from '../../../state/peripherals/battery'
import { CONTACTOR_NODE_TYPE, MAINS_CIRCUIT_KEYS, parseChannelRef } from '../../../state/peripherals/contactor'
import {
  MAINS_WIRING_STATEMENT,
  coilDriverChannels,
  mainsSwitchChannels,
  supplySwitchRef,
} from '../../../build/power/mainsBanks'
import {
  CONVERTER_FEED_LABELS,
  converterRoleFor,
  converterRoles,
  powerConverterModuleFor,
} from '../../../state/peripherals/powerConverter'

// A physical part's settings, shown in the hardware view rather than on its
// signal node. Hardware-only parts and graph-visible inputs/outputs share this
// body so every assignment has exactly one editing surface.
//
// `model` exists so the graph can name the exact part. The player generator has
// always assumed a MAX98357A and nothing in the UI ever said so, which is the
// class of silent assumption naming the part is meant to end.



interface Props { nodeId: string; nodeType?: string }

/**
 * Which supply feeds an LED load. Shown with more than one supply on the bench,
 * or when the only one is on another board and so has to be chosen: otherwise
 * there is nothing to choose, and the plan uses it. It shows what the load's
 * board partition resolves, so it never names a supply the plan does not use.
 */
function PoweredByField({ nodeId, properties }: { nodeId: string; properties: Record<string, unknown> }) {
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  // The store's own node objects, so the shallow compare holds between renders.
  const supplies = useGraphStore(useShallow((s) => powerSupplies(rootGraphNodes(s))))
  // Resolved inside the selector: the partition's own supply objects carry
  // what makes one no default, and only the id has to hold between renders.
  const chosen = useGraphStore((s) => {
    const nodes = rootGraphNodes(s)
    const boards = new Set(boardNodesIn(nodes).map((board) => board.id))
    const load = nodes.find((node) => node.id === nodeId)
    const boardId = load ? boardIdOf(load, primaryBoardId(nodes), boards) : primaryBoardId(nodes)
    return supplyForLoad(boardPartitionOf(s, boardId).nodes, properties)?.id ?? ''
  })
  if (supplies.length === 0 || (supplies.length < 2 && chosen !== '')) return null
  return (
    <label className={styles.row} title="The supply this output's power wires go to. Each supply is planned as its own zone.">
      <span className={styles.key}>Powered by</span>
      <select
        className={`nodrag ${styles.picker}`}
        value={chosen}
        onChange={(event) => updateNodeProperty(nodeId, 'poweredBy', event.target.value)}
      >
        {chosen === '' && <option value="">Not chosen</option>}
        {supplies.map((supply) => (
          <option key={supply.id} value={supply.id}>
            {powerSupplyName(supplies, supply)} · {powerSupplyRatingLabel(powerSupplyRating(supply.data.properties as Record<string, unknown>))}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * A channel picker for the AC plan: which relay channel or contactor switches
 * a supply's mains feed, or which relay or Power Switch channel switches a
 * contactor's coil. Its choices are the channels on the bench, so it is drawn
 * here rather than as a fixed select.
 */
function ChannelRefField({ nodeId, propertyKey, label, title, emptyLabel, choices, value }: {
  nodeId: string
  propertyKey: string
  label: string
  title: string
  emptyLabel: string
  choices: Array<{ ref: string; title: string }>
  value: string
}) {
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const known = value === '' || choices.some((choice) => choice.ref === value)
  return (
    <label className={styles.row} title={title}>
      <span className={styles.key}>{label}</span>
      <select
        className={`nodrag ${styles.picker}`}
        value={value}
        onChange={(event) => updateNodeProperty(nodeId, propertyKey, event.target.value)}
      >
        <option value="">{emptyLabel}</option>
        {choices.map((choice) => <option key={choice.ref} value={choice.ref}>{choice.title}</option>)}
        {!known && <option value={value}>Removed part</option>}
      </select>
    </label>
  )
}

function SwitchedByField({ nodeId, properties }: { nodeId: string; properties: Record<string, unknown> }) {
  const choices = useGraphStore(useShallow((s) => mainsSwitchChannels(rootGraphNodes(s)).map((channel) => `${channel.ref}\u0000${channel.title}`)))
  if (choices.length === 0) return null
  return (
    <ChannelRefField
      nodeId={nodeId}
      propertyKey="switchedBy"
      label="Switched by"
      title={propertyDescription(POWER_SUPPLY_NODE_TYPE, 'switchedBy') ?? ''}
      emptyLabel="Always on"
      choices={choices.map((entry) => { const [ref, title] = entry.split('\u0000'); return { ref, title } })}
      value={supplySwitchRef(properties)}
    />
  )
}

function CoilDriverField({ nodeId, properties }: { nodeId: string; properties: Record<string, unknown> }) {
  const choices = useGraphStore(useShallow((s) => coilDriverChannels(rootGraphNodes(s)).map((channel) => `${channel.ref}\u0000${channel.title}`)))
  return (
    <ChannelRefField
      nodeId={nodeId}
      propertyKey="coilDriver"
      label="Coil driven by"
      title={propertyDescription(CONTACTOR_NODE_TYPE, 'coilDriver') ?? ''}
      emptyLabel={choices.length === 0 ? 'Add a relay or Power Switch first' : 'Not wired'}
      choices={choices.map((entry) => { const [ref, title] = entry.split('\u0000'); return { ref, title } })}
      value={typeof properties.coilDriver === 'string' ? properties.coilDriver : ''}
    />
  )
}

function hardwareFieldLabel(
  nodeType: string,
  key: string,
  properties: Record<string, unknown>,
  declared?: string,
): string {
  const printed = partPinLabelForProperty(String(properties.partId ?? ''), key)
  if (printed) return printed
  if (declared) return declared
  const known = propertyLabel(nodeType, key, properties)
  if (known !== key) return known
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The step a part's number field shares with its slider metadata, else whole units. */
function sliderStep(nodeType: string, key: string): number {
  const meta = propertyMeta(nodeType, key)
  return meta?.control === 'slider' ? meta.step : 1
}

/** A button's name. The stored list trims it and names an empty one, so the
 *  field shows what was typed until it loses focus: otherwise a space between
 *  words, or an emptied field, is rewritten under the cursor. */
function ButtonNameField({ label, onChange }: { label: string; onChange: (label: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className={`nodrag ${styles.picker}`}
      value={draft ?? label}
      aria-label={`${label} name`}
      onChange={(event) => { setDraft(event.target.value); onChange(event.target.value) }}
      onBlur={() => setDraft(null)}
    />
  )
}

export default function HardwarePartBody({ nodeId, nodeType = 'Amplifier' }: Props) {
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const updateNodeProperties = useGraphStore((s) => s.updateNodeProperties)
  const removeButtonBankEntry = useGraphStore((s) => s.removeButtonBankEntry)
  const savedProps = useNodeProperties(nodeId, 'root')
  usePartCatalogueVersion()
  // A converter's source voltage is decided upstream when a Battery Pack or a
  // single PD trigger is on its board's bench; it is shown, not typed, then.
  const converterSource = useGraphStore((s) => {
    if (nodeType !== 'PowerConverter') return ''
    const root = rootGraphNodes(s)
    const self = root.find((n) => n.id === nodeId)
    const boards = new Set(boardNodesIn(root).map((board) => board.id))
    const boardId = self ? boardIdOf(self, primaryBoardId(root), boards) : primaryBoardId(root)
    const source = converterSourceFor(boardPartitionOf(s, boardId).nodes)
    return source.kind === 'battery' ? 'battery pack'
      : source.kind === 'pd-trigger' ? `${source.voltage} V from the USB-C PD trigger` : ''
  })
  const props: Record<string, unknown> = { ...libraryDefaults(nodeType), ...savedProps }
  // A converter that can do either job says which; the field shows the job the
  // plan reads, so a choice the selected module does not offer never shows.
  const converterSpec = nodeType === 'PowerConverter' ? powerConverterModuleFor(props.partId)?.spec : undefined
  const converterChoosesFeed = Boolean(converterSpec && converterRoles(converterSpec).length > 1)
  if (converterSpec) props.feeds = CONVERTER_FEED_LABELS[converterRoleFor(converterSpec, props.feeds)]
  const nodeLabel = useGraphStore((s) => rootGraphNodes(s).find((n) => n.id === nodeId)?.data.label ?? nodeType)
  // A relay module's breaker and mains voltage matter only once a supply names one of its channels.
  const relaySwitchesBank = useGraphStore((s) => nodeType === 'RelayOutput' && powerSupplies(rootGraphNodes(s))
    .some((supply) => parseChannelRef(supplySwitchRef(supply.data.properties as Record<string, unknown>))?.nodeId === nodeId))
  const declaredFields = PART_FIELDS[nodeType] ?? []
  const supplyPart = nodeType === POWER_SUPPLY_NODE_TYPE ? powerSupplyPart(props) : null
  const pinKeys = [...new Set([
    ...Object.keys(props).filter((key) => isGpioPinProperty(nodeType, key)),
    ...declaredFields.filter((field) => field.kind === 'pin').map((field) => field.key),
    // A differential sensor's S- is an ADC input, never a GPIO property.
    ...(nodeType === ANALOG_SENSOR_NODE_TYPE && analogSensorIsDifferential(props.partId) ? [ADC_NEGATIVE_PIN_KEY] : []),
  ])].filter((key) => isPropertyEnabled(nodeType, key, props))
  // A part's bus is a choice once it may sit on a multiplexer, or already names another bus.
  // A multiplexer counts the others only.
  const hasMultiplexer = useGraphStore((s) => i2cMultiplexers(rootGraphNodes(s)).some((mux) => mux.id !== nodeId))
  const choosesI2cBus = usesOffBoardI2cBus(props) || (hasMultiplexer && mayUseI2cMultiplexer(nodeType, props))
  // A power amplifier has no volume of its own: the decoder's is applied at
  // the DAC feeding it, the stage the board drives, and the panel says so.
  const volumeStageModel = useGraphStore((s) => nodeType === 'PowerAmplifier'
    ? i2sAudioStage(rootGraphNodes(s))?.data.properties.model
    : undefined)
  const volumeStageLabel = volumeStageModel === undefined
    ? null
    : resolvePartIdentity('Amplifier', { model: volumeStageModel })?.option.label ?? 'I2S stage'
  const otherFields = declaredFields
    .filter((field) => field.kind !== 'pin')
    .filter((field) => !(converterSource && field.key === 'sourceVoltage'))
    .filter((field) => !(nodeType === 'PowerConverter' && field.key === 'feeds' && !converterChoosesFeed))
    .filter((field) => !(nodeType === 'BatteryModule' && field.key === 'use' && !batteryModuleCanChargeOnly(batteryModuleSpec(props.partId))))
    // A catalogue supply's output and rating are the datasheet's, not typed.
    .filter((field) => !(supplyPart && (field.key === 'voltage' || field.key === 'ratedCurrentA')))
    // A bare encoder's contacts float without the pull-up, so it is not a choice.
    .filter((field) => !(nodeType === 'EncoderInput' && field.key === 'pullup' && encoderIsBare(props)))
    // A power switch's limit and load fields belong to a protected switch only.
    .filter((field) => nodeType !== 'PowerSwitchOutput' || isPropertyEnabled(nodeType, field.key, props))
    .filter((field) => !(nodeType === 'RelayOutput' && MAINS_CIRCUIT_KEYS.includes(field.key) && !relaySwitchesBank))
  const buttonEntries = nodeType === 'ButtonBank' ? normalizeButtonBankEntries(props.buttons) : []
  const updateButton = (entryId: string, patch: Record<string, unknown>) => {
    updateNodeProperty(nodeId, 'buttons', buttonEntries.map((entry) =>
      entry.id === entryId ? { ...entry, ...patch } : entry))
  }

  return (
    <div className={styles.body}>
      <PartIdentity nodeId={nodeId} nodeType={nodeType} />

      {nodeType === 'ButtonBank' && (
        <div className={styles.settingsSection} aria-label={`${nodeLabel} wiring`}>
          <div className={styles.settingsHeader}>
            <strong>Button wiring</strong>
            <span>Names come from connected graph inputs. Pins and pull-ups describe the physical controls.</span>
          </div>
          {buttonEntries.length === 0 && (
            <p className={styles.bankEmpty}>Connect Add button… on the graph to add the first button.</p>
          )}
          {buttonEntries.map((entry, index) => (
            <div className={styles.bankEntry} key={entry.id}>
              <div className={styles.bankEntryHeader}>
                <ButtonNameField
                  label={entry.label}
                  onChange={(label) => updateButton(entry.id, { label })}
                />
                <button
                  type="button"
                  className={styles.bankRemove}
                  aria-label={`Remove ${entry.label}`}
                  title={`Remove ${entry.label} and its connections`}
                  onClick={() => removeButtonBankEntry(nodeId, entry.id)}
                >
                  ×
                </button>
              </div>
              <label className={styles.settingField}>
                <span>GPIO</span>
                <BoardPinPicker
                  nodeId={nodeId}
                  nodeType={nodeType}
                  propertyKey="pin"
                  pinUseKey={`buttons.${entry.id}.pin`}
                  properties={{ pin: entry.pin, pullup: buttonRead(props, entry.pullup).pullup }}
                  expander={{ key: buttonRowExpanderKey(index), properties: props }}
                  value={buttonBoardPin(entry)}
                  ariaLabel={`${entry.label} GPIO`}
                  onChange={(pin) => updateButton(entry.id, { pin })}
                />
              </label>
              {/* A module with its own resistor drives the pin; there is no pull-up to choose. */}
              {buttonRowPullupApplies(props) && (
                <label className={styles.checkField}>
                  <input
                    type="checkbox"
                    checked={entry.pullup}
                    onChange={(event) => updateButton(entry.id, { pullup: event.target.checked })}
                  />
                  Internal pull-up
                </label>
              )}
            </div>
          ))}
        </div>
      )}

      {(pinKeys.length > 0 || choosesI2cBus) && (
        <div className={styles.settingsSection} aria-label={`${nodeLabel} pin assignments`}>
          <div className={styles.settingsHeader}>
            <strong>Pin assignments</strong>
            <span>Known-good GPIOs are filtered for this connection.</span>
          </div>
          {choosesI2cBus && (
            <label className={styles.settingField} title="The controller’s own SDA and SCL, or one channel of an I2C multiplexer.">
              <span>I2C bus</span>
              <I2cBusPicker nodeId={nodeId} nodeType={nodeType} properties={props} ariaLabel={`${nodeLabel} I2C bus`} />
            </label>
          )}
          {nodeType === 'KeypadInput' && (
            <KeypadWiringPicker
              nodeId={nodeId}
              properties={props}
              label="Keypad wired to"
              rowClassName={styles.settingField}
              ariaLabel={`${nodeLabel} all lines wired to`}
            />
          )}
          {pinKeys.map((key) => {
            const field = declaredFields.find((candidate) => candidate.key === key)
            const meta = propertyMeta(nodeType, key)
            const value = Number(props[key] ?? 0)
            const label = hardwareFieldLabel(nodeType, key, props, field?.label)
            return (
              <label key={key} className={styles.settingField} title={propertyDescription(nodeType, key)}>
                <span>{label}</span>
                <BoardPinPicker
                  nodeId={nodeId}
                  nodeType={nodeType}
                  propertyKey={key}
                  properties={props}
                  value={value}
                  min={meta?.control === 'slider' ? meta.min : 0}
                  max={meta?.control === 'slider' ? meta.max : 255}
                  ariaLabel={label}
                  onChange={(next) => {
                    // S+ moved onto an ADC takes its S- along (adcPinUpdates).
                    const nodes = rootGraphNodes(useGraphStore.getState())
                    const self = nodes.find((entry) => entry.id === nodeId)
                    if (self) updateNodeProperties(nodeId, adcPinUpdates(nodes, self, key, next))
                  }}
                />
              </label>
            )
          })}
        </div>
      )}

      {nodeType === 'MatrixOutput' && (
        <>
          <DataLanesSection nodeId={nodeId} nodeLabel={nodeLabel} properties={props} />
          {/* What the output *is* has one editor, the node on the Graph; this
              inspector owns how it is wired. A second set of fields here gave
              "where do I set my LED count?" two answers. */}
          <div className={styles.row} title="Which LED part this output is; chosen on the LED output node">
            <span className={styles.key}>LED part</span>
            <span className={styles.value} data-testid="led-part-row">
              {(() => {
                const product = ledProductOf(props)
                const src = product ? partRenderSrc(product.partId) : null
                const saved = ledPartId(props)
                return (
                  <>
                    {src && <img src={src} alt="" width={20} height={20} className={styles.partThumb} />}
                    {product ? product.label : saved ? `${saved} (not in this version)` : 'Custom'}
                  </>
                )
              })()}
            </span>
          </div>
          <div className={styles.row} title="LED count, chipset and colour order are set on the LED output node">
            <span className={styles.key}>LEDs</span>
            <span className={styles.value}>{outputSizeLabel(props)} · {String(props.chipset ?? '')} · {String(props.colorOrder ?? '')}</span>
          </div>
          <button
            type="button"
            className={`nodrag ${styles.eyeBtn}`}
            onClick={() => {
              useGraphStore.getState().focusNode(nodeId)
              useUiStore.getState().revealGraphNodes([nodeId])
            }}
          >
            Edit on the Graph
          </button>
        </>
      )}

      {SUPPLY_POWERED_NODE_TYPES.has(nodeType) && <PoweredByField nodeId={nodeId} properties={props} />}
      {(nodeType === 'PowerSwitchOutput' || nodeType === 'PwmDriverOutput') && <PwmStripsField nodeId={nodeId} nodeType={nodeType} properties={props} />}

      {nodeType === POWER_SUPPLY_NODE_TYPE && <SwitchedByField nodeId={nodeId} properties={props} />}
      {nodeType === CONTACTOR_NODE_TYPE && <CoilDriverField nodeId={nodeId} properties={props} />}
      {(nodeType === CONTACTOR_NODE_TYPE || relaySwitchesBank) && (
        <p className={styles.bankEmpty}>{MAINS_WIRING_STATEMENT}</p>
      )}

      {nodeType === POWER_SUPPLY_NODE_TYPE && (
        <p className={styles.bankEmpty}>
          {supplyPart
            ? `Supplies ${powerSupplyRatingLabel(powerSupplyRating(props))}, from its datasheet. It is wired to mains: read its notes before connecting it.`
            : <>Supplies {powerSupplyRating(props).wattage} W. Enter the rated figures from the supply&apos;s label.</>}
        </p>
      )}

      {volumeStageLabel && (
        <p className={styles.bankEmpty}>Max volume is set on the {volumeStageLabel}, the part the board drives.</p>
      )}
      {converterSource && (
        <p className={styles.bankEmpty}>Source: {converterSource}</p>
      )}
      {otherFields.length > 0 && (
        <div className={styles.detail}>
        {otherFields.map((field) => field.kind === 'toggle' ? (
          <label key={field.key} className={styles.checkField} title={propertyDescription(nodeType, field.key)}>
            <input
              type="checkbox"
              checked={props[field.key] !== false}
              onChange={(event) => updateNodeProperty(nodeId, field.key, event.target.checked)}
            />
            {field.label}
          </label>
        ) : (
          <label key={field.key} className={styles.row} title={propertyDescription(nodeType, field.key)}>
            <span className={styles.key}>{field.label}</span>
            {field.kind === 'select' ? (
              <select
                className={`nodrag ${styles.picker}`}
                value={String(props[field.key] ?? partFieldOptions(field, props)[0])}
                onChange={(event) => updateNodeProperty(nodeId, field.key, event.target.value)}
              >
                {partFieldOptions(field, props).map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            ) : field.kind === 'number' ? (
              <ClampedNumberInput
                className={`nodrag nowheel ${styles.picker}`}
                value={Number(props[field.key] ?? field.min)}
                min={field.min}
                max={field.max}
                step={sliderStep(nodeType, field.key)}
                ariaLabel={field.label}
                onCommit={(value) => updateNodeProperty(nodeId, field.key, value)}
              />
            ) : null}
          </label>
        ))}
        </div>
      )}
    </div>
  )
}
