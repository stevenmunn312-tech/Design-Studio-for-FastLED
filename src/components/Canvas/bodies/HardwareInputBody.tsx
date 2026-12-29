import { useCallback, useRef } from 'react'
import { useHardwareInputStore } from '../../../state/peripherals/hardwareInputStore'
import { powerMonitorPreviewDefaults, powerMonitorPreviewKey, powerMonitorPreviewReading } from '../../../state/peripherals/powerMonitor'
import {
  presencePreviewDefaultDistance, presencePreviewKey, presencePreviewReading,
} from '../../../state/peripherals/presenceSensor'
import { lightSensorPreviewReading, lightSensorTransport } from '../../../state/peripherals/lightSensor'
import {
  ANALOG_SENSOR_NODE_TYPE, ANALOG_SENSOR_PREVIEW_DEFAULT, analogSensorReading, analogSensorSpec, formatAnalogSensorReading,
} from '../../../state/peripherals/analogSensor'
import { DIGITAL_SENSOR_NODE_TYPE, digitalSensorSpec } from '../../../state/peripherals/digitalSensor'
import {
  environmentMeasures, environmentPreviewDefaults, environmentPreviewKey, environmentPreviewReading, environmentSensorSpec,
  type EnvironmentReading,
} from '../../../state/peripherals/environmentSensor'
import {
  temperaturePreviewDefault, temperaturePreviewKey, temperaturePreviewReading,
} from '../../../state/peripherals/temperatureSensor'
import { joystickAxis, joystickPreviewKey } from '../../../state/peripherals/joystick'
import { keypadButtonKey, keypadColumnCount, keypadLastKey, keypadLegends } from '../../../state/peripherals/keypad'
import { touchPadButtonKey, touchPadElectrodeCount, touchPadLastElectrode } from '../../../state/peripherals/touchPad'
import {
  MOTION_VECTOR_AXES, motionVectorMeasuresGyro, motionVectorPreviewDefault, motionVectorPreviewKey, motionVectorPreviewReading, motionVectorSpec,
} from '../../../state/peripherals/motionVector'
import { distancePreviewDefault, distancePreviewKey, distancePreviewReading } from '../../../state/peripherals/distanceSensor'
import { unpluggedPreviewKey } from '../../../state/peripherals/sensorPreview'
import { ESP_NOW_INPUT_NODE_TYPE, ESP_NOW_PREVIEW_VALUE, espNowSenderSketch } from '../../../state/peripherals/espNowInput'
import {
  HOME_ASSISTANT_LEVEL_MAX, HOME_ASSISTANT_NODE_TYPE, homeAssistantChoiceValue, homeAssistantPreviewKey, homeAssistantSettings,
  homeAssistantShowEffects, homeAssistantShowEngine,
} from '../../../state/peripherals/homeAssistant'
import { useShallow } from 'zustand/react/shallow'
import { useGraphStore, useNodeProperties } from '../../../state/graphStore'
import { usePreviewStore } from '../../../state/previewStore'
import { isDisplaySignal } from '../../../state/displays/displaySignal'
import { isPatternSelect } from '../../../state/patterns/patternSelection'
import { enginePatternNames } from '../../../utils/patternNames'
import CopyTextButton from '../../CopyTextButton/CopyTextButton'
import { ENCODER_COUNTS_PER_STEP } from '../../../state/patterns/patternSelection'
import styles from './HardwareInputBody.module.css'

// Live preview widgets for the Touch Button/PotInput/EncoderInput stub nodes —
// a pressable button, a draggable slider, and a spin-to-turn dial — so a
// design can be played with in the browser the same way MicInput reads a
// real microphone. Writes go straight into hardwareInputStore (transient
// run-state, not a saved node property) and graphEvaluator reads them back
// via getState() on the next frame.

/**
 * Space and Enter on a focused momentary button: held while the key is down.
 * A key press raises no pointer events. The key stops here, so the canvas does
 * not also read it as selecting the node.
 */
function holdKeys(press: () => void, release: () => void) {
  const isHoldKey = (key: string) => key === ' ' || key === 'Enter'
  return {
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!isHoldKey(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) press()
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (!isHoldKey(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      release()
    },
    // Focus leaving mid-hold takes the key-up elsewhere.
    onBlur: release,
  }
}

function PressInputWidget({ nodeId, idleLabel = 'press', activeLabel = 'PRESSED' }: {
  nodeId: string
  idleLabel?: string
  activeLabel?: string
}) {
  const pressed = useHardwareInputStore((s) => s.button.get(nodeId) ?? false)
  const setButton = useHardwareInputStore((s) => s.setButton)

  return (
    <button
      type="button"
      className={`nodrag ${styles.button} ${pressed ? styles.buttonPressed : ''}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setButton(nodeId, true) }}
      onPointerUp={() => setButton(nodeId, false)}
      onPointerCancel={() => setButton(nodeId, false)}
      onPointerLeave={() => setButton(nodeId, false)}
      {...holdKeys(() => setButton(nodeId, true), () => setButton(nodeId, false))}
    >
      {pressed ? activeLabel : idleLabel}
    </button>
  )
}

/**
 * A latching toggle, for a sensor whose line holds its state for seconds: a
 * PIR stays high well past the movement, so a press-and-hold button was the
 * wrong stand-in. Click once for motion, again for none.
 */
function ToggleInputWidget({ nodeId, label, pressedLabel = label.toUpperCase() }: {
  nodeId: string
  label: string
  pressedLabel?: string
}) {
  const on = useHardwareInputStore((s) => s.button.get(nodeId) ?? false)
  const setButton = useHardwareInputStore((s) => s.setButton)
  return (
    <button
      type="button"
      className={`nodrag ${styles.button} ${on ? styles.buttonPressed : ''}`}
      aria-pressed={on}
      onClick={() => setButton(nodeId, !on)}
    >
      {on ? pressedLabel : label}
    </button>
  )
}

/**
 * Pulls the sensor out, in the preview only: Connected goes false and the
 * readings do what the sketch's do with the module missing, so the fallback a
 * graph builds for it can be tried while designing.
 */
function UnplugToggle({ nodeId, label = 'unplug', pressedLabel = 'UNPLUGGED' }: { nodeId: string; label?: string; pressedLabel?: string }) {
  return <ToggleInputWidget nodeId={unpluggedPreviewKey(nodeId)} label={label} pressedLabel={pressedLabel} />
}

function PotInputWidget({ nodeId, storeKey = nodeId, initial = 0.5, readout }: {
  nodeId: string
  /** Run-state key; a node with several sliders gives each its own. */
  storeKey?: string
  initial?: number
  /** Formats the readout in the quantity's own units. */
  readout?: (value: number) => string
}) {
  const value = useHardwareInputStore((s) => s.pot.get(storeKey) ?? initial)
  const setPot = useHardwareInputStore((s) => s.setPot)
  const trackRef = useRef<HTMLDivElement>(null)

  const setFromClientX = useCallback((clientX: number) => {
    const track = trackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    const t = rect.width > 0 ? (clientX - rect.left) / rect.width : 0
    setPot(storeKey, Math.max(0, Math.min(1, t)))
  }, [storeKey, setPot])

  return (
    <div className={styles.potRow}>
      <div
        ref={trackRef}
        className={`nodrag ${styles.potTrack}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setFromClientX(e.clientX)
        }}
        onPointerMove={(e) => { if (e.buttons & 1) setFromClientX(e.clientX) }}
      >
        <div className={styles.potFill} style={{ width: `${value * 100}%` }} />
        <div className={styles.potThumb} style={{ left: `${value * 100}%` }} />
      </div>
      <span className={styles.potReadout}>{readout ? readout(value) : value.toFixed(2)}</span>
    </div>
  )
}

/**
 * A power monitor has no sensor in the browser, so the preview takes the two
 * things it measures from sliders across the part's own range. Watts is not a
 * third slider: the firmware derives it from these two, and so does preview.
 */
function PowerMonitorWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const start = powerMonitorPreviewDefaults(partId)
  const units = (fraction: number, quantity: 'volts' | 'amps') => {
    const reading = powerMonitorPreviewReading(partId, quantity === 'volts' ? fraction : 0, quantity === 'amps' ? fraction : 0)
    return quantity === 'volts' ? `${reading.volts.toFixed(1)} V` : `${reading.amps.toFixed(2)} A`
  }
  return (
    <>
      <PotInputWidget nodeId={nodeId} storeKey={powerMonitorPreviewKey(nodeId, 'volts')} initial={start.volts}
        readout={(v) => units(v, 'volts')} />
      <PotInputWidget nodeId={nodeId} storeKey={powerMonitorPreviewKey(nodeId, 'amps')} initial={start.amps}
        readout={(v) => units(v, 'amps')} />
    </>
  )
}

function PresenceInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const movingKey = presencePreviewKey(nodeId, 'moving')
  const stillKey = presencePreviewKey(nodeId, 'still')
  const moving = useHardwareInputStore((s) => s.button.get(movingKey) ?? false)
  const still = useHardwareInputStore((s) => s.button.get(stillKey) ?? false)
  const setButton = useHardwareInputStore((s) => s.setButton)
  const distance = presencePreviewDefaultDistance(partId)
  return (
    <>
      <div className={styles.encoderRow}>
        <button type="button" className={`nodrag ${styles.button} ${moving ? styles.buttonPressed : ''}`}
          aria-pressed={moving} onClick={() => setButton(movingKey, !moving)}>moving</button>
        <button type="button" className={`nodrag ${styles.button} ${still ? styles.buttonPressed : ''}`}
          aria-pressed={still} onClick={() => setButton(stillKey, !still)}>still</button>
      </div>
      <PotInputWidget nodeId={nodeId} storeKey={presencePreviewKey(nodeId, 'distance')} initial={distance}
        readout={(fraction) => `${presencePreviewReading(partId, true, false, fraction).distance} mm`} />
      <UnplugToggle nodeId={nodeId} />
    </>
  )
}

function LightInputWidget({ nodeId, partId, maxLux }: { nodeId: string; partId: unknown; maxLux: unknown }) {
  const digital = lightSensorTransport(partId) === 'i2c'
  return <PotInputWidget nodeId={nodeId} readout={(fraction) => {
    const reading = lightSensorPreviewReading(partId, fraction, maxLux)
    return digital ? `${reading.lux.toFixed(0)} lx` : reading.level.toFixed(2)
  }} />
}

/** The part's own words for the two states; a part with no usable block gets a plain pair. */
function DigitalSensorInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const spec = digitalSensorSpec(partId)
  return <ToggleInputWidget nodeId={nodeId} label={spec?.idleLabel ?? 'unavailable'} pressedLabel={spec?.activeLabel.toUpperCase()} />
}

/** The slider is the pin voltage across the part's ADC range; the readout is the calibrated value in its unit. */
function AnalogSensorInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const spec = analogSensorSpec(partId)
  return <PotInputWidget nodeId={nodeId} initial={ANALOG_SENSOR_PREVIEW_DEFAULT} readout={(fraction) =>
    spec ? formatAnalogSensorReading(spec, analogSensorReading(spec, fraction)) : 'unavailable'} />
}

function EnvironmentInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const start = environmentPreviewDefaults(partId)
  const row = (field: keyof EnvironmentReading, digits: number, unit: string) => (
    <PotInputWidget
      nodeId={nodeId}
      storeKey={environmentPreviewKey(nodeId, field)}
      initial={start[field]}
      readout={(fraction) => {
        const values = { ...start, [field]: fraction }
        return `${environmentPreviewReading(partId, values.temperature, values.humidity, values.pressure)[field].toFixed(digits)} ${unit}`
      }}
    />
  )
  // A slider only for what the part measures; the other output reads 0, as in the sketch.
  const measures = environmentMeasures(environmentSensorSpec(partId))
  return <>{row('temperature', 1, '°C')}{measures.humidity && row('humidity', 0, '%')}{measures.pressure && row('pressure', 0, 'hPa')}</>
}

function MotionVectorInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  // A slider only for what the part measures; a chip with no gyroscope reads 0 there, as in the sketch.
  const axes = motionVectorMeasuresGyro(motionVectorSpec(partId)) ? MOTION_VECTOR_AXES : MOTION_VECTOR_AXES.filter((axis) => axis.startsWith('accel'))
  return <>{axes.map((axis) => (
    <PotInputWidget
      key={axis}
      nodeId={nodeId}
      storeKey={motionVectorPreviewKey(nodeId, axis)}
      initial={motionVectorPreviewDefault(partId, axis)}
      readout={(fraction) => {
        const value = motionVectorPreviewReading(partId, axis, fraction)
        return axis.startsWith('accel') ? `${axis.slice(5)} ${value.toFixed(2)} g` : `${axis.slice(4)} ${Math.round(value)}°/s`
      }}
    />
  ))}<UnplugToggle nodeId={nodeId} /></>
}

function KeypadInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const buttons = useHardwareInputStore((s) => s.button)
  const setButton = useHardwareInputStore((s) => s.setButton)
  const setPot = useHardwareInputStore((s) => s.setPot)
  const release = (key: number) => setButton(keypadButtonKey(nodeId, key), false)
  const press = (key: number) => {
    setPot(keypadLastKey(nodeId), key)
    setButton(keypadButtonKey(nodeId, key), true)
  }
  return (
    <div className={`nodrag ${styles.keypad}`} style={{ gridTemplateColumns: `repeat(${keypadColumnCount(partId)}, 1fr)` }}>
      {keypadLegends(partId).map((legend, key) => {
        const down = buttons.get(keypadButtonKey(nodeId, key)) ?? false
        return (
          <button
            key={legend}
            type="button"
            aria-label={`Key ${legend}`}
            aria-pressed={down}
            className={`${styles.keypadKey} ${down ? styles.buttonPressed : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              press(key)
            }}
            onPointerUp={() => release(key)}
            onPointerCancel={() => release(key)}
            onPointerLeave={() => release(key)}
            {...holdKeys(() => press(key), () => release(key))}
          >
            {legend}
          </button>
        )
      })}
    </div>
  )
}

function TouchPadInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  const buttons = useHardwareInputStore((s) => s.button)
  const setButton = useHardwareInputStore((s) => s.setButton)
  const setPot = useHardwareInputStore((s) => s.setPot)
  const count = touchPadElectrodeCount(partId)
  const release = (electrode: number) => setButton(touchPadButtonKey(nodeId, electrode), false)
  const press = (electrode: number) => {
    // The firmware reports the lowest electrode held, so a higher pad never takes over from a lower one.
    let lowest = electrode
    for (let other = 0; other < electrode; other += 1) {
      if (useHardwareInputStore.getState().button.get(touchPadButtonKey(nodeId, other))) { lowest = other; break }
    }
    setPot(touchPadLastElectrode(nodeId), lowest)
    setButton(touchPadButtonKey(nodeId, electrode), true)
  }
  return (
    <div className={`nodrag ${styles.keypad}`}>
      {Array.from({ length: count }, (_, electrode) => {
        const down = buttons.get(touchPadButtonKey(nodeId, electrode)) ?? false
        return (
          <button
            key={electrode}
            type="button"
            aria-label={`Electrode ${electrode}`}
            aria-pressed={down}
            className={`${styles.keypadKey} ${down ? styles.buttonPressed : ''}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              press(electrode)
            }}
            onPointerUp={() => release(electrode)}
            onPointerCancel={() => release(electrode)}
            onPointerLeave={() => release(electrode)}
            {...holdKeys(() => press(electrode), () => release(electrode))}
          >
            {electrode}
          </button>
        )
      })}
      <div className={styles.keypadWide}><UnplugToggle nodeId={nodeId} /></div>
    </div>
  )
}

function JoystickInputWidget({ nodeId, deadzone }: { nodeId: string; deadzone: unknown }) {
  const axis = (which: 'x' | 'y') => (
    <PotInputWidget
      nodeId={nodeId}
      storeKey={joystickPreviewKey(nodeId, which)}
      initial={0.5}
      readout={(fraction) => `${which.toUpperCase()} ${joystickAxis(fraction, deadzone).toFixed(2)}`}
    />
  )
  return <>{axis('x')}{axis('y')}<PressInputWidget nodeId={nodeId} idleLabel="push" /></>
}

function DistanceInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  return <>
    <PotInputWidget
      nodeId={nodeId}
      storeKey={distancePreviewKey(nodeId)}
      initial={distancePreviewDefault(partId)}
      readout={(fraction) => `${Math.round(distancePreviewReading(partId, fraction))} mm`}
    />
    <UnplugToggle nodeId={nodeId} />
  </>
}

function TemperatureInputWidget({ nodeId, partId }: { nodeId: string; partId: unknown }) {
  return <>
    <PotInputWidget
      nodeId={nodeId}
      storeKey={temperaturePreviewKey(nodeId)}
      initial={temperaturePreviewDefault(partId)}
      readout={(fraction) => `${temperaturePreviewReading(partId, fraction).toFixed(1)} °C`}
    />
    <UnplugToggle nodeId={nodeId} />
  </>
}

// Dragging vertically spins the dial (up = increase, matching a mouse-look
// feel); a click without much movement is treated as a tap of the encoder's
// integrated push-button (pinSW), pulsed briefly like a real momentary switch.
const ENCODER_DRAG_SENSITIVITY = 0.5
const ENCODER_CLICK_THRESHOLD_PX = 4
const ENCODER_TAP_MS = 120

function EncoderInputWidget({ nodeId, resetOnPress }: { nodeId: string; resetOnPress: boolean }) {
  const position = useHardwareInputStore((s) => s.encoder.get(nodeId)?.position ?? 0)
  const pressed = useHardwareInputStore((s) => s.encoder.get(nodeId)?.pressed ?? false)
  const setEncoder = useHardwareInputStore((s) => s.setEncoder)
  const dragRef = useRef<{ lastY: number; moved: number } | null>(null)

  const angle = ((position % 12) / 12) * 360

  return (
    <div className={styles.encoderRow}>
      <div
        className={`nodrag ${styles.encoderDial} ${pressed ? styles.encoderDialPressed : ''}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { lastY: e.clientY, moved: 0 }
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current
          if (!drag || !(e.buttons & 1)) return
          const dy = drag.lastY - e.clientY
          drag.lastY = e.clientY
          drag.moved += Math.abs(dy)
          if (dy !== 0) setEncoder(nodeId, { position: position + dy * ENCODER_DRAG_SENSITIVITY })
        }}
        onPointerUp={() => {
          const drag = dragRef.current
          dragRef.current = null
          if (drag && drag.moved < ENCODER_CLICK_THRESHOLD_PX) {
            setEncoder(nodeId, resetOnPress ? { pressed: true, position: 0 } : { pressed: true })
            setTimeout(() => setEncoder(nodeId, { pressed: false }), ENCODER_TAP_MS)
          }
        }}
        onPointerCancel={() => { dragRef.current = null }}
        title="Drag to turn, click to press"
      >
        <div className={styles.encoderNotch} style={{ transform: `rotate(${angle}deg)` }} />
      </div>
      <span className={styles.potReadout}>{Math.round(position / ENCODER_COUNTS_PER_STEP)}</span>
    </div>
  )
}

/** Stands in for the sending sketch, and hands over the code that sketch needs. */
function EspNowInputWidget({ nodeId }: { nodeId: string }) {
  const props = useNodeProperties(nodeId)
  return (
    <>
      <PotInputWidget nodeId={nodeId} initial={ESP_NOW_PREVIEW_VALUE} />
      <UnplugToggle nodeId={nodeId} label="lose signal" pressedLabel="NO SIGNAL" />
      <CopyTextButton className={`nodrag ${styles.button}`} text={espNowSenderSketch(props)} label="Copy sender code" />
    </>
  )
}

/** The position a show's published selection is on, or 0 before it has run. */
function showPatternPosition(outputs: Map<string, Record<string, unknown>>, engineId: string): number {
  const display = outputs.get(engineId)?.display
  const selection = isDisplaySignal(display) && 'selection' in display ? display.selection : null
  return isPatternSelect(selection) ? Math.max(0, selection.activeIndex) : 0
}

/**
 * Stands in for Home Assistant: the power switch, the brightness slider and
 * the effect list, each at the node's start value until it is used. The list
 * shows every name's position, which is what Effect reads.
 *
 * With Controls wired into a show the list is that show's patterns, as it is
 * in Home Assistant. It shows the pattern the show is on, and the show plays
 * the one chosen.
 */
function HomeAssistantInputWidget({ nodeId }: { nodeId: string }) {
  const settings = homeAssistantSettings(useNodeProperties(nodeId))
  const effectKey = homeAssistantPreviewKey(nodeId, 'effect')
  const choiceKey = homeAssistantPreviewKey(nodeId, 'choice')
  const on = useHardwareInputStore((s) => s.button.get(nodeId) ?? settings.startOn)
  const effect = useHardwareInputStore((s) => s.pot.get(effectKey) ?? 0)
  const setButton = useHardwareInputStore((s) => s.setButton)
  const setPot = useHardwareInputStore((s) => s.setPot)
  const showId = useGraphStore((s) => homeAssistantShowEngine(s.nodes, s.edges, nodeId)?.id ?? '')
  const showEffects = useGraphStore(useShallow((s) => (
    showId ? homeAssistantShowEffects(enginePatternNames(s.nodes, s.edges, s.graphs, showId)) : []
  )))
  const showing = usePreviewStore((s) => (showId ? showPatternPosition(s.outputs, showId) : 0))
  const effects = showId ? showEffects : settings.effects
  return (
    <>
      <button
        type="button"
        className={`nodrag ${styles.button} ${on ? styles.buttonPressed : ''}`}
        aria-pressed={on}
        aria-label="Light power"
        onClick={() => setButton(nodeId, !on)}
      >
        {on ? 'ON' : 'off'}
      </button>
      <PotInputWidget
        nodeId={nodeId}
        storeKey={homeAssistantPreviewKey(nodeId, 'brightness')}
        initial={settings.startLevel / HOME_ASSISTANT_LEVEL_MAX}
        readout={(value) => `${Math.round(value * 100)}%`}
      />
      {effects.length > 0 && (
        <select
          className={`nodrag ${styles.select}`}
          aria-label="Effect"
          value={Math.min(showId ? showing : effect, effects.length - 1)}
          onChange={(event) => {
            const position = Number(event.target.value)
            if (showId) setPot(choiceKey, homeAssistantChoiceValue(useHardwareInputStore.getState().pot.get(choiceKey), position))
            else setPot(effectKey, position)
          }}
        >
          {effects.map((name, index) => <option key={name} value={index}>{index}: {name}</option>)}
        </select>
      )}
    </>
  )
}

export default function HardwareInputBody({ nodeId, nodeType, resetOnPress = false, partId, maxLux, deadzone }: { nodeId: string; nodeType: string; resetOnPress?: boolean; partId?: unknown; maxLux?: unknown; deadzone?: unknown }) {
  if (nodeType === 'PowerMonitorInput') return <PowerMonitorWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'MotionVectorInput') return <MotionVectorInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'KeypadInput') return <KeypadInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'TouchPadInput') return <TouchPadInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'JoystickInput') return <JoystickInputWidget nodeId={nodeId} deadzone={deadzone} />
  if (nodeType === 'DistanceInput') return <DistanceInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'TemperatureInput') return <TemperatureInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'EnvironmentInput') return <EnvironmentInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'PresenceInput') return <PresenceInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === ESP_NOW_INPUT_NODE_TYPE) return <EspNowInputWidget nodeId={nodeId} />
  if (nodeType === HOME_ASSISTANT_NODE_TYPE) return <HomeAssistantInputWidget nodeId={nodeId} />
  if (nodeType === 'TouchButtonInput') return <PressInputWidget nodeId={nodeId} idleLabel="touch" activeLabel="TOUCHED" />
  if (nodeType === 'PotInput') return <PotInputWidget nodeId={nodeId} />
  // Same two widgets, same two run-state maps — see the evaluator's note.
  if (nodeType === 'MotionInput') return <ToggleInputWidget nodeId={nodeId} label="motion" />
  if (nodeType === DIGITAL_SENSOR_NODE_TYPE) return <DigitalSensorInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === ANALOG_SENSOR_NODE_TYPE) return <AnalogSensorInputWidget nodeId={nodeId} partId={partId} />
  if (nodeType === 'LightInput') return <LightInputWidget nodeId={nodeId} partId={partId} maxLux={maxLux} />
  if (nodeType === 'EncoderInput') return <EncoderInputWidget nodeId={nodeId} resetOnPress={resetOnPress} />
  return null
}
