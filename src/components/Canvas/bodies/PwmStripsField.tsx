import { useShallow } from 'zustand/react/shallow'
import { rootGraphNodes, useGraphStore } from '../../../state/graphStore'
import { partById } from '../../../build/parts/partCatalogue'
import {
  powerSupplies,
  powerSupplyName,
  powerSupplyRating,
  powerSupplyRatingLabel,
  stripSupplyFor,
} from '../../../state/peripherals/powerSupply'
import {
  PWM_LOAD_LENGTH_DEFAULT_M,
  PWM_LOAD_LENGTH_M,
  PWM_LOAD_SUPPLY_PROPERTY,
  PWM_STRIPS_PROPERTY,
  pwmStripBoardChannels,
  pwmStripOptions,
  pwmStrips,
  pwmStripSettings,
  type PwmStrip,
  type PwmStripSetting,
} from '../../../state/peripherals/pwmLedLoad'
import ClampedNumberInput from '../ClampedNumberInput'
import styles from './BoardNodeBody.module.css'

type Supply = ReturnType<typeof powerSupplies>[number]

function SupplyPicker({ supplies, value, label, title, onChange }: {
  supplies: readonly Supply[]
  value: string
  label: string
  title: string
  onChange: (id: string) => void
}) {
  return (
    <label className={styles.settingField} title={title}>
      <span>{label}</span>
      <select className={`nodrag ${styles.picker}`} value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}>
        <option value="">Its own supply</option>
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
 * The plain LED strips a Power Switch or PWM Driver carries, edited as a list
 * (state/peripherals/pwmLedLoad.ts). A switch's strips fill its channels in
 * order and share one supply, picked once; a driver's each name their first
 * channel and their own supply. A saved strip this version lacks, or the board
 * cannot carry, stays in its picker so the row shows it.
 */
export default function PwmStripsField({ nodeId, nodeType, properties }: {
  nodeId: string
  nodeType: string
  properties: Record<string, unknown>
}) {
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const supplies = useGraphStore(useShallow((s) => powerSupplies(rootGraphNodes(s))))
  const driver = nodeType === 'PwmDriverOutput'
  const settings = pwmStripSettings(properties)
  const strips = pwmStrips(nodeType, properties)
  const offered = pwmStripOptions(nodeType, properties.partId)
  const channels = pwmStripBoardChannels(nodeType, properties.partId)
  const used = strips.reduce((sum, strip) => Math.max(sum, ...strip.leads.map(({ channel }) => channel + 1)), 0)
  // A protected switch states its load in amps and carries no strip.
  if (channels === 0) return null

  const write = (next: PwmStripSetting[]) => updateNodeProperty(nodeId, PWM_STRIPS_PROPERTY, next.map((setting) => (driver
    ? { ...setting }
    : { partId: setting.partId, lengthM: setting.lengthM })))
  const edit = (index: number, patch: Partial<PwmStripSetting>) => write(settings.map((setting, at) => (at === index ? { ...setting, ...patch } : setting)))
  const add = () => {
    const partId = offered[0]
    if (!partId) return
    write([...settings, { partId, lengthM: PWM_LOAD_LENGTH_DEFAULT_M, firstChannel: driver ? used : 0, poweredBy: '' }])
  }
  const span = (strip: PwmStrip) => {
    if (strip.leads.length === 0) return 'channels unknown'
    // A Power Switch prints its channels from 1; a PCA9685 from 0.
    const first = strip.leads[0].channel + (driver ? 0 : 1)
    const last = strip.leads[strip.leads.length - 1].channel + (driver ? 0 : 1)
    return first === last ? `channel ${first}` : `channels ${first}–${last}`
  }
  const sharedSupply = stripSupplyFor(supplies, properties)?.id ?? ''

  return (
    <div className={styles.settingsSection} aria-label="LED strips">
      <div className={styles.settingsHeader}>
        <strong>LED strips</strong>
        <span>
          {driver
            ? 'Plain strips the channels dim, a MOSFET a lead. The Build Diagram sizes the MOSFETs, supply, fuse and wire. The sketch is unchanged.'
            : 'Plain strips on the channels, filling them in order; a colour strip comes first. The Build Diagram checks them and sizes their supply, fuse and wire.'}
        </span>
      </div>
      {strips.length === 0 && <p className={styles.bankEmpty}>No strip is stated.</p>}
      {strips.map((strip, index) => {
        const choices = offered.includes(strip.setting.partId) ? offered : [...offered, strip.setting.partId]
        const name = `Strip ${strip.number}`
        return (
          <div className={styles.bankEntry} key={index}>
            <div className={styles.bankEntryHeader}>
              <select
                className={`nodrag ${styles.picker}`}
                value={strip.setting.partId}
                aria-label={`${name} part`}
                onChange={(event) => edit(index, { partId: event.target.value })}
              >
                {choices.map((partId) => <option key={partId} value={partId}>{partById(partId)?.label ?? partId}</option>)}
              </select>
              <button
                type="button"
                className={styles.bankRemove}
                aria-label={`Remove ${name}`}
                title={`Remove ${name}`}
                onClick={() => write(settings.filter((_, at) => at !== index))}
              >
                ×
              </button>
            </div>
            <label className={styles.settingField} title="How many metres of the strip are fitted. Its watts a metre times this is the load the plan sizes for.">
              <span>Length (m)</span>
              <ClampedNumberInput
                className={`nodrag nowheel ${styles.picker}`}
                value={strip.setting.lengthM}
                min={PWM_LOAD_LENGTH_M.min}
                max={PWM_LOAD_LENGTH_M.max}
                step={PWM_LOAD_LENGTH_M.step}
                ariaLabel={`${name} length (m)`}
                onCommit={(lengthM) => edit(index, { lengthM })}
              />
            </label>
            {driver ? (
              <label className={styles.settingField} title="The channel that dims the strip's first lead; its other leads take the channels after it, in the strip's lead order.">
                <span>First channel</span>
                <ClampedNumberInput
                  className={`nodrag nowheel ${styles.picker}`}
                  value={strip.setting.firstChannel}
                  min={0}
                  max={channels - 1}
                  step={1}
                  ariaLabel={`${name} first channel`}
                  onCommit={(firstChannel) => edit(index, { firstChannel })}
                />
              </label>
            ) : null}
            <p className={styles.bankEmpty}>On {span(strip)}.</p>
            {driver && supplies.length > 0 && (
              <SupplyPicker
                supplies={supplies}
                value={stripSupplyFor(supplies, { poweredBy: strip.setting.poweredBy })?.id ?? ''}
                label={`${name} powered by`}
                title="The supply this strip's + lead goes to. Its own supply is not on the bench; a bench supply carries the strip beside the LEDs, and their power cap leaves room for it."
                onChange={(poweredBy) => edit(index, { poweredBy })}
              />
            )}
          </div>
        )
      })}
      {!driver && strips.length > 0 && supplies.length > 0 && (
        <SupplyPicker
          supplies={supplies}
          value={sharedSupply}
          label="Strips powered by"
          title="The supply the strips' + leads go to: one for the board. Its own supply is not on the bench; a bench supply carries the strips beside the LEDs, and their power cap leaves room for them."
          onChange={(poweredBy) => updateNodeProperty(nodeId, PWM_LOAD_SUPPLY_PROPERTY, poweredBy)}
        />
      )}
      {offered.length > 0 && used < channels && (
        <button type="button" className={`nodrag ${styles.eyeBtn}`} onClick={add}>Add strip</button>
      )}
    </div>
  )
}
