import { useCallback, useMemo, useState } from 'react'
import { useGraphStore, useBoardPartition } from '../../../state/graphStore'
import { boardHasUsbCdc, boardByFqbn, useUploadStore } from '../../../state/upload/uploadStore'
import { controllerSettings, masterBrightnessLevel, masterBrightnessPercent } from '../../../build/controllerSettings'
import { FRAME_RATE } from '../../../build/frameRate'
import { nextFreeLedDataPin } from '../../../build/pins/ledPinAssignment'
import { ledDriverOptionsForBoard } from '../../../build/ledDriverSelection'
import { LED_DRIVER_AUTO } from '../../../build/ledDrivers'
import { propertyDescription } from '../../../state/nodeLibrary'
import { boardSupportsTelemetry } from '../../../codegen/deviceTelemetryCpp'
import { serialRouteSummary } from '../../../state/upload/serialRouting'
import { estimatePowerLoad } from '../../../utils/validateGraph'
import { POWER_CAP_MA, supplyCoverageSentences } from '../../../build/power/powerCap'
import BoardPinoutPicker from '../BoardPinoutPicker'
import ClampedNumberInput from '../ClampedNumberInput'
import CustomBoardEditor from '../../Hardware/CustomBoardEditor'
import {
  BOARD_PROFILE_FAMILIES,
  boardProfileById,
  boardProfileFamilyId,
  boardProfilesForFamily,
  resolveBoardSelection,
} from '../../../build/boards/boardProfiles'
import { CUSTOM_BOARD_PROFILE_ID } from '../../../build/boards/customBoard'
import styles from './BoardNodeBody.module.css'
import { Icon } from '../../icons/Icon'
import EditableRange from '../../EditableRange/EditableRange'

// The Board node picks a *profile*, not an FQBN. `esp32:esp32:esp32` names the
// silicon and leaves the header layout ambiguous — two different DevKit
// profiles claim that exact target — so selecting by chip is what produced the
// class of bug where a pin exists on the die but not on any header.
//
// Non-breaking slice: the profile lives on the node, and its first compatible
// FQBN is mirrored into uploadStore so upload keeps working unchanged. Pin
// ownership has not moved off the peripheral nodes yet.
// See docs/architecture/board-capabilities.md.

interface Props { nodeId: string }

export default function BoardNodeBody({ nodeId }: Props) {
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const updateNodeProperties = useGraphStore((s) => s.updateNodeProperties)
  const selectBoardProfile = useGraphStore((s) => s.selectBoardProfile)
  const pinProperty = useGraphStore((s) => s.pinProperty)
  const unpinProperty = useGraphStore((s) => s.unpinProperty)
  const brightnessPin = useGraphStore((s) => s.performanceDeck.pins.find(
    (pin) => pin.nodeId === nodeId && pin.propertyKey === 'brightness'))
  const setSelectedFqbn = useUploadStore((s) => s.setSelectedFqbn)
  const openPinout = useUploadStore((s) => s.openPinout)
  const selectedFqbn = useUploadStore((s) => s.selectedFqbn)
  const selectedPort = useUploadStore((s) => s.selectedPort)
  const ports = useUploadStore((s) => s.ports)
  // This Board's own partition: with several boards, `controllerSettings` and
  // the power estimate must describe the board this menu is open for, not
  // whichever Board node comes first in the root graph.
  const graphNodes = useBoardPartition(nodeId).nodes
  const [pinoutPickerOpen, setPinoutPickerOpen] = useState(false)
  const [customEditorOpen, setCustomEditorOpen] = useState(false)
  const closeCustomEditor = useCallback(() => setCustomEditorOpen(false), [])

  const boardProps = useMemo(() => {
    const node = graphNodes.find((n) => n.id === nodeId)
    return (node?.data.properties ?? {}) as Record<string, unknown>
  }, [graphNodes, nodeId])
  const profileId = typeof boardProps.profileId === 'string' ? boardProps.profileId : ''
  const savedCustomBoard = boardProps.customBoard
  // The project's custom board, resolved the way every other view resolves
  // it; a stock choice is still the catalogue entry.
  const selection = useMemo(() => resolveBoardSelection(boardProps), [boardProps])
  const isCustom = selection.kind === 'custom'

  /*
   * Read straight off the node rather than through `controllerSettings`.
   *
   * That type is durable controller *policy* — settings the firmware can only
   * apply once, which travel with the project. Telemetry is the opposite: an
   * instrument switched on for one measuring session and off again, which is
   * what the property's own description already says.
   */
  const reportTelemetry = useMemo(() => {
    const node = graphNodes.find((n) => n.id === nodeId)
    const props = node?.data.properties as Record<string, unknown> | undefined
    return props?.reportTelemetry === true
  }, [graphNodes, nodeId])

  const profile = selection.profile
  const boardTarget = boardByFqbn(selectedFqbn)
  const psramOptions = boardTarget?.psram
  const psramSupported = !!psramOptions || !!profile?.psramMode
  const hasUsbCdc = boardHasUsbCdc(selectedFqbn)
  // The same question the generator asks before emitting any of it, so the
  // switch below cannot offer output the build would not produce.
  const telemetrySupported = boardSupportsTelemetry(profile?.targetFamilies)
  const settings = useMemo(() => controllerSettings(graphNodes), [graphNodes])
  const power = useMemo(() => estimatePowerLoad(graphNodes, selectedFqbn), [graphNodes, selectedFqbn])
  const psramChoice = psramOptions?.find((option) => option.id === settings.psramMode) ?? psramOptions?.[0]
  const serialPort = ports.find((port) => port.address === selectedPort)
  const familyId = isCustom ? CUSTOM_BOARD_PROFILE_ID : profile ? boardProfileFamilyId(profile) : ''
  const familyBoards = useMemo(() => boardProfilesForFamily(familyId), [familyId])

  function chooseBoard(nextId: string) {
    selectBoardProfile(nodeId, nextId)
    const next = boardProfileById(nextId)
    // Profiles list the specific FQBN first and the family fallback after, so
    // the first entry is the closest match for this exact board.
    const fqbn = next?.compatibleFqbns[0]
    if (fqbn) setSelectedFqbn(fqbn)
  }

  function chooseFamily(nextFamilyId: string) {
    if (nextFamilyId === CUSTOM_BOARD_PROFILE_ID) {
      // A retained definition is selected straight back; otherwise the editor
      // opens on a draft, and nothing changes until Apply.
      const retained = resolveBoardSelection({ profileId: CUSTOM_BOARD_PROFILE_ID, customBoard: savedCustomBoard }).profile
      if (retained) {
        selectBoardProfile(nodeId, CUSTOM_BOARD_PROFILE_ID)
        const fqbn = retained.compatibleFqbns[0]
        if (fqbn) setSelectedFqbn(fqbn)
      } else {
        setCustomEditorOpen(true)
      }
      return
    }
    const firstBoard = boardProfilesForFamily(nextFamilyId)[0]
    chooseBoard(firstBoard?.id ?? '')
  }

  const ledDriverOptions = useMemo(() => ledDriverOptionsForBoard(boardProps), [boardProps])
  const ledDriver = ledDriverOptions.some((driver) => driver.bus === boardProps.ledDriver)
    ? String(boardProps.ledDriver)
    : LED_DRIVER_AUTO

  const peripherals = profile?.peripheralPins
  // The pin the shelf gives the next LED output, from the same helper. The
  // board's `recommendedDefault` alone was printed here, and on an ESP32 that
  // is the SPI clock the helper keeps free, so the menu named a pin a new
  // output never landed on.
  const nextLedPin = useMemo(() => nextFreeLedDataPin(profile, graphNodes), [profile, graphNodes])
  const psramSummary = settings.psramPolicy === 'auto'
    ? settings.usePsram
      ? `Auto detected ${profile?.memory?.psramMb ?? ''} MB ${settings.psramMode.toUpperCase()} PSRAM from this board profile.`
      : 'This profile does not identify a safe PSRAM interface, so Auto leaves it off.'
    : settings.usePsram
      ? `Render buffers use ${psramChoice?.label ?? settings.psramMode.toUpperCase()} PSRAM.`
      : 'Render buffers stay in internal RAM.'
  const serialSummary = `${serialRouteSummary(settings.serialRoute, serialPort)}. This decides where the serial monitor, RTC set, SD-show transfer and live streaming talk. Use a manual choice only when the USB device does not expose enough identity for Auto.`

  return (
    <div className={`${styles.body} nodrag`}>
      <label className={styles.pickerField}>
        <span className={styles.pickerLabel}>Family</span>
        <select
          className={styles.picker}
          value={familyId}
          onChange={(e) => chooseFamily(e.target.value)}
          aria-label="Board family"
        >
          <option value="">Choose a family…</option>
          {BOARD_PROFILE_FAMILIES.map((family) => (
            <option key={family.id} value={family.id}>{family.label}</option>
          ))}
          <option value={CUSTOM_BOARD_PROFILE_ID}>Custom board</option>
        </select>
      </label>

      {isCustom ? (
        <div className={styles.pickerRow}>
          <div className={styles.pickerField}>
            <span className={styles.pickerLabel}>Board</span>
            <span className={styles.customName}>{profile?.label ?? 'Custom board — needs repair'}</span>
          </div>
          <button
            type="button"
            className={styles.eyeBtn}
            onClick={() => setCustomEditorOpen(true)}
            title="Edit the custom board's headers and build template"
            aria-label="Edit custom board"
          >
            Edit
          </button>
          <button
            type="button"
            className={styles.eyeBtn}
            onClick={() => profile && openPinout(profile.id)}
            disabled={!profile}
            title={profile ? `View the ${profile.label} pinout` : 'Repair the custom board first'}
            aria-label="View board pinout"
          >
            <Icon name="eye" />
          </button>
        </div>
      ) : (
      <div className={styles.pickerRow}>
        <label className={styles.pickerField}>
          <span className={styles.pickerLabel}>Board</span>
          <select
            className={styles.picker}
            value={profileId}
            onChange={(e) => chooseBoard(e.target.value)}
            aria-label="Controller board"
            disabled={!familyId}
          >
            <option value="">Choose your board…</option>
            {familyBoards.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.eyeBtn}
          onClick={() => setPinoutPickerOpen(true)}
          disabled={familyBoards.length === 0}
          title={familyBoards.length > 0
            ? 'Compare the pinouts in this family and pick one'
            : 'Choose a family first'}
          aria-label="Compare board pinouts"
        >
          ⊞
        </button>
        <button
          type="button"
          className={styles.eyeBtn}
          onClick={() => profile && openPinout(profile.id)}
          disabled={!profile}
          title={profile ? `View the ${profile.label} pinout` : 'Choose a board first'}
          aria-label="View board pinout"
        >
          <Icon name="eye" />
        </button>
      </div>
      )}

      {customEditorOpen && (
        <CustomBoardEditor boardNodeId={nodeId} saved={savedCustomBoard} onClose={closeCustomEditor} />
      )}

      {pinoutPickerOpen && (
        <BoardPinoutPicker
          profiles={familyBoards}
          selectedId={profileId}
          onPick={(id) => {
            chooseBoard(id)
            setPinoutPickerOpen(false)
          }}
          onClose={() => setPinoutPickerOpen(false)}
        />
      )}

      {!profile && !isCustom && (
        <p className={styles.empty}>
          Pin advice stays chip-level until an exact board is chosen.
        </p>
      )}

      {isCustom && !profile && (
        <p className={styles.warning}>
          This custom board’s definition needs repair before firmware can be built. Choose Edit to fix it.
        </p>
      )}

      {profile?.custom && (
        <p className={styles.empty}>
          User-defined pinout — schematic. Build settings from {profile.custom.referenceLabel}.
        </p>
      )}

      {profile && (
        <div className={styles.detail}>
          {profile.processor && (
            <div className={styles.row}>
              <span className={styles.key}>Chip</span>
              <span className={styles.value}>{profile.processor}</span>
            </div>
          )}

          {peripherals?.fastLedData && (
            <ul className={styles.peripherals}>
              <li>{nextLedPin === null ? 'No free pin for another LED output' : `Next LED output → GPIO${nextLedPin}`}</li>
            </ul>
          )}
        </div>
      )}

      <div className={styles.settingsSection}>
        <div className={styles.settingsHeader}>
          <strong>Controller Settings</strong>
        </div>

        <label className={styles.settingField}>
          <span>
            Master brightness
            <span className={styles.settingValue}>
              <b>{masterBrightnessPercent(settings.brightness)}%</b>
              <button type="button" className={styles.pinButton} tabIndex={-1}
                aria-label={brightnessPin ? 'Unpin master brightness from Control Deck' : 'Pin master brightness to Control Deck'}
                title={brightnessPin ? 'Unpin from Control Deck' : 'Pin to Control Deck'}
                onClick={() => brightnessPin ? unpinProperty(brightnessPin.id) : pinProperty(nodeId, 'brightness')}>
                <Icon name="pin" />
              </button>
            </span>
          </span>
          {/* A percentage, like every fixture's own dimmer; the node keeps FastLED's 0-255. */}
          <EditableRange min={0} max={100} step={1} value={masterBrightnessPercent(settings.brightness)}
            ariaLabel="Master brightness"
            onChange={(value) => updateNodeProperty(nodeId, 'brightness', masterBrightnessLevel(value))} />
        </label>

        {/*
          * The loop's pacing, which the Board help tells the user to set. The
          * Graph Health repair can only lower it, so without this row nothing
          * could raise it again.
          */}
        <label className={styles.settingField} title={propertyDescription('Board', 'frameRate')}>
          <span>Frame rate <b>{settings.frameRate} fps</b></span>
          <EditableRange min={FRAME_RATE.min} max={FRAME_RATE.max} step={1} value={settings.frameRate}
            ariaLabel="Frame rate"
            onChange={(value) => updateNodeProperty(nodeId, 'frameRate', value)} />
        </label>

        <label className={styles.settingField} title="Global FastLED clockless-chipset timing multiplier">
          <span>LED overclock <b>{settings.overclock.toFixed(2)}×</b></span>
          <EditableRange min={1} max={2} step={0.05} value={settings.overclock}
            ariaLabel="LED overclock"
            onChange={(value) => updateNodeProperty(nodeId, 'overclock', value)} />
        </label>

        <label className={styles.checkField}>
          <input type="checkbox" checked={settings.powerLimit} aria-label="Enable global power cap"
            onChange={(event) => {
              // Turned on, the cap starts where a starter sets it: 85% of the
              // user's supply less the controller, or the full-white draw
              // when no supply is entered or the supply covers full white.
              if (event.target.checked && power) {
                updateNodeProperties(nodeId, { powerLimit: true, milliamps: power.defaultCapMa })
              } else {
                updateNodeProperty(nodeId, 'powerLimit', event.target.checked)
              }
            }} />
          <span>Enable global power cap</span>
        </label>

        {settings.powerLimit && (
          <div className={styles.numberRow}>
            <label title="The cap voltage follows the LED chipset (12 V for WS2811 and WS2815, otherwise 5 V) and is not adjustable.">
              <span>Milliamps at {settings.volts} V</span>
              <ClampedNumberInput
                value={settings.milliamps} min={POWER_CAP_MA.min} max={POWER_CAP_MA.max} step={100}
                ariaLabel="Power cap milliamps"
                onCommit={(next) => updateNodeProperty(nodeId, 'milliamps', next)} />
            </label>
          </div>
        )}

        {power?.supply && (() => {
          const said = supplyCoverageSentences(power.supply)
          return (
            <div className={styles.powerRequirement} aria-label="Your power supply">
              <span>Your power supply</span>
              <strong>{said.needs} {said.allows}</strong>
              <small>{said.wired} The power cap never sizes the wiring.</small>
            </div>
          )
        })()}

        {power && !power.supply && (
          <div className={styles.powerRequirement} aria-label="Required power supply">
            <span>Required power supply</span>
            <strong>
              {power.supplyVolts} V · at least {Number((power.requiredSupplyMa / 1000).toFixed(1))} A ·{' '}
              {power.requiredSupplyWattage} W continuous
            </strong>
            <small>
              Includes 20% operating headroom, sized for the
              {' '}{Number((power.worstCaseMa / 1000).toFixed(2))} A full-white draw. Add your own Power Supply
              on the bench and the wiring and cap follow it.
            </small>
          </div>
        )}

        {psramSupported ? (
          <div className={styles.psramBlock}>
            <label className={styles.pickerField}>
              <span className={styles.pickerLabel}>Render-buffer memory</span>
              <select className={styles.picker} value={settings.psramPolicy} aria-label="PSRAM policy"
                title={psramSummary}
                onChange={(event) => updateNodeProperty(nodeId, 'psramPolicy', event.target.value)}>
                <option value="auto">Auto (recommended)</option>
                <option value="on">PSRAM on</option>
                <option value="off">PSRAM off</option>
              </select>
            </label>
            {settings.psramPolicy === 'on' && psramOptions && psramOptions.length > 1 && (
              <select className={styles.picker} value={psramChoice?.id} aria-label="PSRAM type"
                onChange={(event) => updateNodeProperty(nodeId, 'psramMode', event.target.value)}>
                {psramOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            )}
          </div>
        ) : (
          <p className={styles.pending}>PSRAM is not available for this board target.</p>
        )}

        {hasUsbCdc && (
          <div className={styles.psramBlock}>
            <label className={styles.pickerField}>
              <span className={styles.pickerLabel}>Serial connection</span>
              <select className={styles.picker} value={settings.serialRoute} aria-label="Serial route"
                title={serialSummary}
                onChange={(event) => updateNodeProperty(nodeId, 'serialRoute', event.target.value)}>
                <option value="auto">Auto (recommended)</option>
                <option value="native">Native USB</option>
                <option value="uart">UART bridge</option>
              </select>
            </label>
          </div>
        )}

        <div className={styles.psramBlock}>
          <label className={styles.pickerField}>
            <span className={styles.pickerLabel}>I2C speed</span>
            <select className={styles.picker} value={settings.i2cSpeed} aria-label="I2C speed"
              title="The clock of the I2C bus the board's sensors, real-time clock and OLEDs share. Choose 100 kHz for long or unshielded wires, or when a correctly wired part is not found."
              onChange={(event) => updateNodeProperty(nodeId, 'i2cSpeed', event.target.value)}>
              <option value="400k">400 kHz (recommended)</option>
              <option value="100k">100 kHz, for long wires</option>
            </select>
          </label>
        </div>

        {/*
          * Only the drivers this board offers, and nothing at all where Auto is
          * the only one. A stored choice the board does not offer reads as
          * Auto, the same answer code generation gives it.
          */}
        {ledDriverOptions.length > 0 && (
          <div className={styles.psramBlock}>
            <label className={styles.pickerField}>
              <span className={styles.pickerLabel}>LED driver (experimental)</span>
              <select className={styles.picker} value={ledDriver} aria-label="LED driver"
                title={propertyDescription('Board', 'ledDriver')}
                onChange={(event) => updateNodeProperty(nodeId, 'ledDriver', event.target.value)}>
                <option value={LED_DRIVER_AUTO}>Auto (FastLED’s choice)</option>
                {ledDriverOptions.map((driver) => (
                  <option key={driver.bus} value={driver.bus} title={driver.summary}>{driver.label}</option>
                ))}
              </select>
            </label>
            {ledDriver !== LED_DRIVER_AUTO && (
              <small className={styles.benchNote}>
                {ledDriverOptions.find((driver) => driver.bus === ledDriver)?.summary}
              </small>
            )}
          </div>
        )}

        {/*
          * The Bench group `PROPERTY_GROUPS.Board` has always declared, finally
          * given somewhere to draw. Grouped property controls render on the
          * canvas node, and Board is hidden there, so the one switch three
          * generators read has no control anywhere unless it is hand-added
          * here — while the Upload tab's telemetry card tells you to turn it
          * on.
          *
          * Restored for HW-11. It was removed once, correctly, when touch
          * calibration stopped needing it: the wizard flashes its own
          * measuring sketch now, so nothing a *user* does requires knowing the
          * word. But the display-budget bench does — four runs and an hour's
          * soak read this switch and nothing else — and an instrument that
          * cannot be switched on is not an instrument. It stays a bench
          * control: off by default, and its tooltip says to leave it off.
          */}
        <div className={styles.psramBlock}>
          {telemetrySupported ? (
            <label className={styles.checkField} title={propertyDescription('Board', 'reportTelemetry')}>
              <input type="checkbox" checked={reportTelemetry} aria-label="Report telemetry"
                onChange={(event) => updateNodeProperty(nodeId, 'reportTelemetry', event.target.checked)} />
              <span>Report telemetry</span>
            </label>
          ) : (
            <p className={styles.pending}>Telemetry needs an ESP32 or ESP8266 target.</p>
          )}
        </div>
      </div>
    </div>
  )
}
