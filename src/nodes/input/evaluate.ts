import { liveAudioSignal } from '../../state/audio/liveAudioSignal'
import { useDmxStore } from '../../state/peripherals/dmxStore'
import { useDdpStore } from '../../state/peripherals/ddpStore'
import { buildFrame as buildDdpFrame } from '../../state/evaluator/frames'
import { useHardwareInputStore } from '../../state/peripherals/hardwareInputStore'
import { encoderLevelCountStep, encoderLevelSpan, encoderLevelStartCount } from '../../state/peripherals/encoder'
import { ENCODER_COUNTS_PER_STEP } from '../../state/patterns/patternSelection'
import {
  powerMonitorLimitAmps,
  powerMonitorPreviewDefaults,
  powerMonitorPreviewReading,
  powerMonitorPreviewKey,
} from '../../state/peripherals/powerMonitor'
import { presencePreviewReading, presencePreviewKey, presencePreviewDefaultDistance } from '../../state/peripherals/presenceSensor'
import { lightSensorPreviewReading } from '../../state/peripherals/lightSensor'
import { ANALOG_SENSOR_PREVIEW_DEFAULT, analogSensorPreviewReading } from '../../state/peripherals/analogSensor'
import { digitalSensorPreviewReading } from '../../state/peripherals/digitalSensor'
import {
  environmentPreviewDefaults, environmentPreviewKey, environmentPreviewReading,
} from '../../state/peripherals/environmentSensor'
import {
  temperaturePreviewDefault, temperaturePreviewKey, temperaturePreviewReading,
} from '../../state/peripherals/temperatureSensor'
import { joystickAxis, joystickPreviewKey } from '../../state/peripherals/joystick'
import { keypadButtonKey, keypadDigit, keypadKeyCount, keypadKeyPort, keypadLastKey, keypadScanKey } from '../../state/peripherals/keypad'
import {
  MOTION_VECTOR_AXES, motionVectorPreviewDefault, motionVectorPreviewKey, motionVectorPreviewReading, motionVectorShake,
} from '../../state/peripherals/motionVector'
import {
  TOUCH_PAD_PAD_COUNT, touchPadButtonKey, touchPadElectrodeCount, touchPadLastElectrode, touchPadPadPort,
} from '../../state/peripherals/touchPad'
import { unpluggedPreviewKey } from '../../state/peripherals/sensorPreview'
import { ESP_NOW_PREVIEW_VALUE, espNowInputSettings } from '../../state/peripherals/espNowInput'
import {
  homeAssistantChoiceOf, homeAssistantOutputs, homeAssistantPreviewKey, homeAssistantSettings, homeAssistantShowEngine,
} from '../../state/peripherals/homeAssistant'
import { distancePreviewDefault, distancePreviewKey, distancePreviewReading } from '../../state/peripherals/distanceSensor'
import { useTransportDisplayTouchStore } from '../../state/displays/transportDisplayTouchStore'
import { useDisplayRuntimeStore } from '../../state/displays/displayRuntimeStore'
import { displayRuntimeId } from '../../state/displays/mountedDisplays'
import { designControlBundle } from '../../state/displays/designControlBundle'
import {
  parseDisplayWidgetPortId, displayControlOutput, displayControlHeldValue, displayControlRestValue,displayPickerStartHue, displayTextEntryStart,
} from '../../state/displays/displayRegistry'
import { displayControlInitialValues } from '../../state/player/wireFirstControls'
import { useMidiStore } from '../../state/midiStore'
import { midiReading } from '../../midi/midiEngine'
import { midiChannel } from '../../state/peripherals/midiSource'
import { blankDmxSnapshot } from '../../state/peripherals/dmx'
import { dmxListenUniverse } from '../../state/peripherals/dmxTransceiver'
import {
  type IrPreviewMemory,
  normalizeIrRemoteButtons,
  stepIrRemotePreview,
  blankIrRepeatState,
  irRemoteButtonHandle,
  IR_RECEIVING_KEY,
} from '../../state/peripherals/irRemote'
import { rtcPreviewSnapshot } from '../../state/peripherals/rtc'
import {
  type TransportDisplayLayout,
  shownDesignId,
  asTransportDisplayLayout,
  transportLayoutForKind,
} from '../../state/displays/transportDisplay'
import { type TftController, type TftRotation, asTftRotation } from '../../state/displays/tftSurface'
import {
  touchRegionAt,
  transportTouchRegions,
  type TransportTouchAction,
  TRANSPORT_TOUCH_ACTION_TYPES,
} from '../../state/displays/transportTouch'
import { displayHasTouch } from '../../build/parts/partCatalogue'
import { graphReadState } from '../../state/graphReader'
import { isDisplaySignal, type DisplaySignal } from '../../state/displays/displaySignal'
import { tftControllerForProps } from '../../state/nodeLibrary'
import { previewAudioCapabilityKind, type AudioCapabilityKind } from '../../state/audio/audioCapabilities'
import {
  AUDIO_SOURCE_INPUT,
  audioSourceDrive,
  audioSourceStartIndex,
  audioSwitchSources,
  blankAudioSourceSwitchState,
  stepAudioSourceSwitch,
  type AudioSourceSwitchState,
} from '../../state/audio/audioSourceSwitch'
import { normalizeButtonBankEntries, buttonBankHandle, buttonPressKey } from '../../state/player/buttonBank'
import { normalizeWebRemoteControls, webRemoteControlOutput, webRemotePortId, webRemoteStartState } from '../../state/peripherals/webRemote'
import { sampleWebRemoteControl } from '../../state/peripherals/webRemoteRuntime'
import { clamp01 } from '../../state/evaluator/frames'
import { markStateUsed, stateClock, instanceState } from '../../state/evaluator/memory'
import { blankPlayerControls, patternSelectionState } from '../../state/evaluator/signals'
import type { PlayerControls, PortValue, NodeEvaluators } from '../../state/evaluator/types'

// The Audio node's runtime source switch, per instance.
const audioSourceSwitchState = instanceState('audioSourceSwitchState', new Map<string, AudioSourceSwitchState & { lastMs: number; kind?: AudioCapabilityKind }>())

const irPreviewState = instanceState('irPreviewState', new Map<string, IrPreviewMemory>())

interface RtcManualPreviewState {
  signature: string
  anchorT: number
  lastT: number
}
// A Manual RTC seed starts when that seed becomes active. The global preview
// clock may already have been running for minutes when the user edits the
// fields, so feeding its absolute time straight into rtcPreviewSnapshot would
// make a newly-entered seed jump forward by the age of the whole preview.
const rtcManualPreviewState = instanceState('rtcManualPreviewState', new Map<string, RtcManualPreviewState>())

const transportDisplayTouchState = instanceState('transportDisplayTouchState', new Map<string, { pressed: boolean }>())
// An Encoder's Level is counted, not computed from Position: it stops at its
// ends (encoderLevelCountStep), so it remembers its count and the last Position.
const encoderLevelState = instanceState('encoderLevelState', new Map<string, { count: number; position: number; pressed: boolean; start: number }>())
// A keypad's Digit holds the last number key, as the sketch's `_kpDigit` does.
const keypadDigitState = instanceState('keypadDigitState', new Map<string, number>())
/** The count of choices a Home Assistant node last saw: a count that moved is a choice. */
const homeAssistantChoiceSeen = instanceState('homeAssistantChoiceSeen', new Map<string, number>())
/** Per Touch node: each bundled widget's last press value or gesture count. */
const designBundleState = instanceState('designBundleState', new Map<string, Map<string, number | boolean>>())

/**
 * What a finger on a panel's glass is doing, as a controls bundle.
 *
 * Shared because two nodes need the same answer from opposite sides: the Touch
 * node publishes it, and the panel's own Diagnostics screen draws it. The edge
 * rules are the firmware's — a momentary action fires once on the touch-down
 * edge, an absolute slider tracks for as long as the finger stays down — so a
 * held finger cannot fire a button every evaluator tick here and once on the
 * device.
 */
function panelTouchControls(
  touchKey: string,
  panelNodeId: string,
  controller: TftController,
  rotation: TftRotation,
  layout: TransportDisplayLayout,
  live: boolean,
): PlayerControls {
  const controls = blankPlayerControls()
  const touch = useTransportDisplayTouchStore.getState().touches.get(panelNodeId)
  const pressed = live && Boolean(touch?.pressed)
  const previousTouch = transportDisplayTouchState.get(touchKey) ?? { pressed: false }
  const hit = pressed && touch
    ? touchRegionAt(touch, transportTouchRegions(controller, rotation, layout))
    : null
  if (hit?.action === 'volume' && hit.value != null) controls.volume = hit.value
  if (hit?.action === 'brightness' && hit.value != null) controls.brightness = hit.value
  if (pressed && !previousTouch.pressed && hit) {
    if (hit.action === 'playPause') controls.playPause = true
    else if (hit.action === 'previous') controls.previous = true
    else if (hit.action === 'next') controls.next = true
    else if (hit.action === 'ledToggle') controls.ledToggle = true
  }
  previousTouch.pressed = pressed
  transportDisplayTouchState.set(touchKey, previousTouch)
  return controls
}

export const INPUT_EVALUATORS: NodeEvaluators = {
  Audio({ audioOverride, capabilityNodes, incoming, input, nodeMap, elapsedT, stateKey, inputSourceType }, id, props) {
    // One authored choice maps both environments: microphone/line-in use
    // browser capture in-app and their physical input on hardware; decoder
    // uses the in-app music player here and the hardware player there. A
    // microphone or line input not yet on the bench still previews with the
    // computer's input; deploy asks for the part.
    const wire = incoming.get(`${id}:${AUDIO_SOURCE_INPUT}`)
    const sources = wire ? audioSwitchSources(capabilityNodes) : []
    // An Audio node inside a pattern hears what the root graph's switch picked,
    // as the sketch's patterns read the one set of `_audio*` globals. The root
    // node's state is keyed by its bare id; a stale one (unwired a second ago)
    // no longer counts.
    const root = !wire ? capabilityNodes.find((entry) => entry.data.nodeType === 'Audio' && entry.id !== id) : undefined
    const rootState = root ? audioSourceSwitchState.get(root.id) : undefined
    if (rootState && rootState.kind && Math.abs(elapsedT * 1000 - rootState.lastMs) < 1000) {
      return { audio: audioOverride ?? liveAudioSignal(rootState.kind) }
    }
    if (!wire || sources.length === 0) {
      const kind = previewAudioCapabilityKind(capabilityNodes, props.sourceId)
      const out: Record<string, PortValue> = { audio: kind ? (audioOverride ?? liveAudioSignal(kind)) : null }
      return out
    }
    // Source wired: the switch picks among the sources on the bench, by the
    // rules the sketch runs (state/audio/audioSourceSwitch.ts), on the
    // unscaled clock a button's debounce uses. `activeSource` is not a port:
    // it tells the body which source is live.
    const key = stateKey(id)
    const nowMs = elapsedT * 1000
    let state = audioSourceSwitchState.get(key)
    if (!state || nowMs < state.lastMs) {
      state = { ...blankAudioSourceSwitchState(audioSourceStartIndex(sources, capabilityNodes, props.sourceId), nowMs), lastMs: nowMs }
      audioSourceSwitchState.set(key, state)
    }
    state.lastMs = nowMs
    const index = stepAudioSourceSwitch(
      state,
      audioSourceDrive(nodeMap.get(wire.srcId), wire.srcPort),
      input(id, AUDIO_SOURCE_INPUT, 0) as number | boolean,
      sources.length,
      nowMs,
      inputSourceType(id, AUDIO_SOURCE_INPUT),
    )
    const kind = sources[index].kind
    state.kind = kind
    return { audio: audioOverride ?? liveAudioSignal(kind), activeSource: kind }
  },
  /*
     * The glass in front of a Display Panel.
     *
     * Reads the panel it belongs to rather than a wire: the two nodes are one
     * physical module, and a press means nothing without the panel's size,
     * rotation and the screen it is currently drawing. A panel switched off
     * reads no touch at all, which is the same rule the firmware applies.
     */
  TouchInput({ input, stateKey, incoming, nodeMap, nodes, edges }, _id, props, node) {
    let out: Record<string, PortValue> = {}
    const panel = nodeMap.get(String(props.panelId ?? ''))
    if (!panel || panel.data.nodeType !== 'TransportDisplay') {
      return { controls: blankPlayerControls() }
    }
    const panelId = panel.id
    const panelProps = panel.data.properties as Record<string, unknown>
    const panelEnabled = incoming.has(`${panelId}:enabled`)
      ? Boolean(input(panelId, 'enabled', true))
      : panelProps.enabled !== false
    const touchCapable = displayHasTouch(String(panelProps.partId ?? ''))
    /*
     * A panel drawing a screen design has no fixed layout to sample.
     *
     * Its widgets own the touch and publish on their own outputs, so this
     * node reports nothing rather than the hit regions of a layout the
     * glass is not showing. The combination is not exotic: a design reads
     * the source wired into its panel, so a Now Playing design sits on a
     * panel with a Music Player on its Display input — exactly the shape
     * that would otherwise resolve to the fixed Now Playing layout and
     * hand back its play/pause and volume regions.
     */
    // Showing, not merely having: a design set aside for a fixed layout
    // leaves its widget outputs at rest and the fixed layout's touch live.
    const designId = shownDesignId(panelProps)
    if (designId) {
      const live = panelEnabled && touchCapable
      const runtime = useDisplayRuntimeStore.getState()
      // One glass. A shared drawing keeps a separate touch value on each panel.
      const runtimeId = displayRuntimeId(panelId, designId, nodes)
      const widgetOutputs = ((node.data.outputs as { id: string; dataType?: string }[] | undefined) ?? [])
        .filter((port) => parseDisplayWidgetPortId(port.id))
      const samples: Record<string, PortValue> = {}
      const shownDocument = graphReadState().displayDocuments[designId]
      // A wired control rests at the property it drives, as a build seeds it.
      const seeds = displayControlInitialValues(designId, nodes, edges, panelId)
      for (const port of widgetOutputs) {
        const parsed = parseDisplayWidgetPortId(port.id)!
        // A ranged control rests where it starts, the value the renderer
        // and the firmware also start it at, not at a bare zero.
        const restWidget = shownDocument?.widgets.find((entry) => entry.id === parsed.widgetId)
        if (port.dataType === 'color') {
          // A Colour Picker samples its hue and reports the colour. Like a
          // number control it rests where it starts, so wiring one to a
          // panel without touch keeps the colour it was seeded from.
          if (!restWidget) {
            samples[port.id] = { r: 0, g: 0, b: 0 }
            continue
          }
          const start = displayPickerStartHue(restWidget)
          const hue = live ? runtime.sampleDisplayWidgetOutput(runtimeId, parsed.widgetId, start) : start
          samples[port.id] = displayControlOutput(restWidget, typeof hue === 'string' ? start : hue) as PortValue
          continue
        }
        if (port.dataType === 'string') {
          // A Text Entry holds its starting text until something is
          // confirmed, and reads empty on a dark panel, as `_cdTextOutput`
          // and the firmware's rest value do.
          const start = restWidget ? displayTextEntryStart(restWidget) : ''
          samples[port.id] = live ? runtime.sampleDisplayWidgetOutput(runtimeId, parsed.widgetId, start) : ''
          continue
        }
        const seeded = seeds[parsed.widgetId]
        const rest = (restWidget ? displayControlRestValue(restWidget, seeded) : undefined)
          ?? (port.dataType === 'bool' ? false : 0)
        runtime.publishDisplayControlRest(runtimeId, parsed.widgetId, seeded === undefined ? undefined : rest)
        const held = live
          ? runtime.sampleDisplayWidgetOutput(runtimeId, parsed.widgetId, rest)
          : rest
        // A Set value is held to the control's range, as the board holds it.
        samples[port.id] = restWidget ? displayControlHeldValue(restWidget, held) : held
      }
      /*
       * The design's own transport, carried on Controls.
       *
       * Widgets whose template stamped a role (Previous, Play, Next,
       * Volume...) fold into the one bundle, so a Now Playing screen
       * drives a Music Player through a single wire. Which widget lands
       * on which field is `designControlBundle`'s answer, shared with the
       * generators so the device presses the same fields.
       */
      const controls = blankPlayerControls()
      const document = shownDocument
      const bundle = document ? designControlBundle(panel, document, nodes, edges, node.id) : []
      const edgeState = designBundleState.get(stateKey(node.id)) ?? new Map<string, number | boolean>()
      for (const control of bundle) {
        if (control.edge === 'level') {
          // A level commands nothing until a finger has moved it, or its
          // starting position would override the LED output's own level
          // or the player's volume the moment the screen is wired.
          const moved = (runtime.readDisplayWidget(runtimeId, control.widgetId)?.touchCount ?? 0) > 0
          const value = Number(samples[control.portId] ?? 0)
          if (live && moved && Number.isFinite(value)) controls[control.field as 'volume' | 'brightness'] = clamp01(value)
          continue
        }
        // A press is the rising edge of the sampled Button; a tap is the
        // Toggle's gesture count moving, never its value (see the helper).
        const now = control.edge === 'press'
          ? Boolean(samples[control.portId])
          : runtime.readDisplayWidget(runtimeId, control.widgetId)?.touchCount ?? 0
        const before = edgeState.get(control.widgetId)
        edgeState.set(control.widgetId, now)
        const fired = control.edge === 'press'
          ? now === true && before === false
          : before !== undefined && now !== before
        if (!live || !fired) continue
        if (control.field === 'patternPrevious') controls.patternSteps -= 1
        else if (control.field === 'patternNext') controls.patternSteps += 1
        else controls[control.field as 'playPause' | 'previous' | 'next' | 'ledToggle'] = true
      }
      designBundleState.set(stateKey(node.id), edgeState)
      return { controls, ...samples }
    }
    // A panel this version does not have reads no touch; it is held out of the build.
    const panelController = tftControllerForProps(panelProps)
    if (!panelController) return { controls: blankPlayerControls() }
    const panelRotation = asTftRotation(panelProps.tftRotation)
    const panelSignalValue = input(panelId, 'display', null)
    const panelSignal = isDisplaySignal(panelSignalValue) ? panelSignalValue : null
    const panelLayout: TransportDisplayLayout =
      asTransportDisplayLayout(panelProps.tftLayout) === 'Diagnostics'
        ? 'Diagnostics'
        : (panelSignal ? transportLayoutForKind(panelSignal.kind, panelProps.tftLayout) : null) ?? 'Waiting'
    /*
     * Individual fixed-layout control outputs, one per touch action in
     * the current layout.
     *
     * Momentary actions (playPause, previous, next, ledToggle) fire on the
     * press edge only.  Continuous actions (volume, brightness) publish the
     * current 0-1 value while held and zero at rest.
     *
     * These sit beside the `controls` bundle so a Touch→property wire
     * needs no Player Controls pass-through.
     */
    const touchKey = stateKey(panelId)
    const touch = useTransportDisplayTouchStore.getState().touches.get(panelId)
    const pressed = panelEnabled && touchCapable && Boolean(touch?.pressed)
    const wasPressed = Boolean(transportDisplayTouchState.get(touchKey)?.pressed)
    const hit = pressed && touch
      ? touchRegionAt(touch, transportTouchRegions(panelController, panelRotation, panelLayout))
      : null
    // Keyed on the panel, not on this node: the edge state belongs to the
    // glass, and it is the same glass however many nodes look at it.
    const controls = panelTouchControls(
      touchKey, panelId, panelController, panelRotation, panelLayout,
      panelEnabled && touchCapable,
    )
    out = { controls }
    const nodeOutputs = (node.data.outputs as { id: string; dataType?: string }[] | undefined) ?? []
    // A design set aside keeps its widget ports; they read at rest while
    // the fixed layout owns the glass.
    for (const port of nodeOutputs) {
      if (parseDisplayWidgetPortId(port.id)) out[port.id] = port.dataType === 'bool' ? false : 0
    }
    for (const port of nodeOutputs) {
      const action = port.id as TransportTouchAction
      if (!TRANSPORT_TOUCH_ACTION_TYPES[action]) continue
      if (port.dataType === 'bool') {
        out[action] = pressed && !wasPressed && hit?.action === action
      } else {
        out[action] = hit?.action === action && hit.value != null ? hit.value : 0
      }
    }
    return out
  },
  // Live values come from the on-node widget (ButtonBankBody/PotInputBody
  // /EncoderInputBody), written into hardwareInputStore on pointer
  // interaction — the same getState()-in-evalNode bridge useAudioStore
  // uses for MicInput. Falls back to the old inert defaults when the
  // widget hasn't been touched yet.
  TouchButtonInput(_c, id) {
    return { touched: useHardwareInputStore.getState().button.get(id) ?? false }
  },
  ButtonBank(_c, id, props) {
    const buttons = normalizeButtonBankEntries(props.buttons)
    const live = useHardwareInputStore.getState().button
    return Object.fromEntries(buttons.map((button) => [
      buttonBankHandle(button.id),
      live.get(buttonPressKey(id, button.id)) ?? false,
    ]))
  },
  // What the node's mini remote and the phone preview have set, read through
  // the same start values, ranges and colours as the screen widgets. A press
  // that went down and up between two passes still reads true once.
  WebRemoteInput(_c, id, props) {
    return Object.fromEntries(normalizeWebRemoteControls(props.controls).map((control) => [
      webRemotePortId(control.id),
      webRemoteControlOutput(control, sampleWebRemoteControl(id, control.id, webRemoteStartState(control))) as PortValue,
    ]))
  },
  IRRemoteInput({ stateKey }, id, props) {
    // Press/hold on the node is transient run-state. A rising press is one
    // decoded frame; staying down is a repeat, so `once` fires a single
    // pass and `held` keeps pulsing while the button is down.
    const buttons = normalizeIrRemoteButtons(props.buttons)
    const live = useHardwareInputStore.getState().button
    const key = markStateUsed(stateKey(id))
    const stepped = stepIrRemotePreview(
      irPreviewState.get(key) ?? { pressed: new Map(), repeat: blankIrRepeatState() },
      buttons,
      (buttonId) => live.get(`${id}:${buttonId}`) ?? false,
      stateClock(),
    )
    irPreviewState.set(key, stepped.memory)
    return {
      ...Object.fromEntries(buttons.map((button) => [
        irRemoteButtonHandle(button.id),
        stepped.active.has(button.id),
      ])),
      // A held key is a remote firing frames at the receiver, which is what
      // lights the module's indicator LED on the bench.
      [IR_RECEIVING_KEY]: buttons.some((button) => live.get(`${id}:${button.id}`) ?? false),
    }
  },
  PotInput(_c, id) {
    return { value: useHardwareInputStore.getState().pot.get(id) ?? 0.5 }
  },
  // The two sensor modules borrow the same two run-state maps: a PIR is a
  // boolean line like a button, an LDR an analog one like a knob. The maps
  // are keyed by node id, so sharing them cannot collide — and a second
  // pair holding exactly the same shapes would only be ceremony.
  MotionInput(_c, id) {
    return { motion: useHardwareInputStore.getState().button.get(id) ?? false }
  },
  // The part's block decides what the reading means; the node's toggle and
  // slider are the part itself. A part that is not in the catalogue rests
  // inactive and at zero, as its sketch does.
  DigitalSensorInput(_c, id, props) {
    return { active: digitalSensorPreviewReading(props.partId, useHardwareInputStore.getState().button.get(id) ?? false) }
  },
  AnalogSensorInput(_c, id, props) {
    return { value: analogSensorPreviewReading(props.partId, useHardwareInputStore.getState().pot.get(id) ?? ANALOG_SENSOR_PREVIEW_DEFAULT) }
  },
  LightInput(_c, id, props) {
    return { ...lightSensorPreviewReading(
      props.partId,
      useHardwareInputStore.getState().pot.get(id) ?? 0.5,
      props.maxLux,
    ) }
  },
  // No probe in the browser: the node body's slider stands in for the
  // measured temperature. Unplugged, the reading holds as the sketch's does.
  TemperatureInput(_c, id, props) {
    const { pot, button } = useHardwareInputStore.getState()
    const fraction = pot.get(temperaturePreviewKey(id)) ?? temperaturePreviewDefault(props.partId)
    return { temperature: temperaturePreviewReading(props.partId, fraction), connected: !button.get(unpluggedPreviewKey(id)) }
  },
  // No sensor in the browser: six sliders stand in for the axes, starting with
  // the board lying flat (1 g on Z, nothing turning). Unplugged, the readings
  // hold as the sketch's do.
  MotionVectorInput(_c, id, props) {
    const { pot, button } = useHardwareInputStore.getState()
    const readings = Object.fromEntries(MOTION_VECTOR_AXES.map((axis) => [
      axis,
      motionVectorPreviewReading(props.partId, axis,
        pot.get(motionVectorPreviewKey(id, axis)) ?? motionVectorPreviewDefault(props.partId, axis)),
    ])) as Record<typeof MOTION_VECTOR_AXES[number], number>
    return {
      ...readings,
      shake: motionVectorShake(readings.accelX, readings.accelY, readings.accelZ),
      connected: !button.get(unpluggedPreviewKey(id)),
    }
  },
  // No touch controller in the browser: the node body's twelve pads stand in for the
  // electrodes. The lowest pad held is the electrode, and it is kept after release the
  // way the firmware keeps it. Unplugged, nothing reads as touched, as on the board.
  TouchPadInput(_c, id, props) {
    const state = useHardwareInputStore.getState()
    const connected = !state.button.get(unpluggedPreviewKey(id))
    const electrodes = touchPadElectrodeCount(props.partId)
    const touched = (electrode: number) => connected && electrode < electrodes
      && Boolean(state.button.get(touchPadButtonKey(id, electrode)))
    let count = 0
    let lowest = -1
    for (let electrode = 0; electrode < electrodes; electrode += 1) {
      if (!touched(electrode)) continue
      count += 1
      if (lowest < 0) lowest = electrode
    }
    return {
      electrode: lowest >= 0 ? lowest : state.pot.get(touchPadLastElectrode(id)) ?? 0,
      touched: count > 0, count, connected,
      ...Object.fromEntries(Array.from({ length: TOUCH_PAD_PAD_COUNT }, (_, electrode) => [
        touchPadPadPort(electrode), touched(electrode),
      ])),
    }
  },
  // No keypad in the browser: the node body's sixteen buttons stand in for the
  // keys, and the last one pressed is held the way the firmware holds it. The
  // per-key outputs follow the sketch's scan, which reports one key at a time.
  KeypadInput({ stateKey }, id, props) {
    const state = useHardwareInputStore.getState()
    const keyCount = keypadKeyCount(props.partId)
    const held = keypadScanKey(props.partId, (key) => key < keyCount && Boolean(state.button.get(keypadButtonKey(id, key))))
    const pressedKey = state.pot.get(keypadLastKey(id))
    const last = pressedKey ?? 0
    const digitKey = markStateUsed(stateKey(id))
    // Before any press Key reads 0 but Digit must not read key 0's "1".
    const digit = (pressedKey === undefined ? null : keypadDigit(props.partId, pressedKey)) ?? keypadDigitState.get(digitKey) ?? 0
    keypadDigitState.set(digitKey, digit)
    return {
      key: last, pressed: held >= 0, digit,
      ...Object.fromEntries(Array.from({ length: keyCount }, (_, key) => [keypadKeyPort(key), held === key])),
    }
  },
  // No stick in the browser: two sliders stand in for the axes (centred at
  // half travel) and the node body's button for the switch.
  JoystickInput(_c, id, props) {
    const state = useHardwareInputStore.getState()
    return {
      x: joystickAxis(state.pot.get(joystickPreviewKey(id, 'x')) ?? 0.5, props.deadzone),
      y: joystickAxis(state.pot.get(joystickPreviewKey(id, 'y')) ?? 0.5, props.deadzone),
      pressed: state.button.get(id) ?? false,
    }
  },
  // No sensor in the browser: the node body's slider stands in for the
  // measured distance. Unplugged, the reading holds as the sketch's does.
  DistanceInput(_c, id, props) {
    const { pot, button } = useHardwareInputStore.getState()
    const fraction = pot.get(distancePreviewKey(id)) ?? distancePreviewDefault(props.partId)
    return { distance: distancePreviewReading(props.partId, fraction), connected: !button.get(unpluggedPreviewKey(id)) }
  },
  EnvironmentInput(_c, id, props) {
    const pot = useHardwareInputStore.getState().pot
    const start = environmentPreviewDefaults(props.partId)
    return { ...environmentPreviewReading(
      props.partId,
      pot.get(environmentPreviewKey(id, 'temperature')) ?? start.temperature,
      pot.get(environmentPreviewKey(id, 'humidity')) ?? start.humidity,
      pot.get(environmentPreviewKey(id, 'pressure')) ?? start.pressure,
    ) }
  },
  // No sensor in the browser: the node body's two sliders stand in for the
  // measured volts and amps, and watts follows from them the way the
  // firmware derives it.
  PowerMonitorInput(_c, id, props) {
    const pot = useHardwareInputStore.getState().pot
    const start = powerMonitorPreviewDefaults(props.partId)
    const reading = powerMonitorPreviewReading(
      props.partId,
      pot.get(powerMonitorPreviewKey(id, 'volts')) ?? start.volts,
      pot.get(powerMonitorPreviewKey(id, 'amps')) ?? start.amps,
    )
    return { ...reading, overcurrent: reading.amps > powerMonitorLimitAmps(props.overcurrentAmps), display: { kind: 'powerMonitor', reading } }
  },
  // The browser has no radar, so two latches model the module's moving and
  // stationary target bits and one slider supplies its detection distance.
  // Unplugged, no frame arrives: nobody there, as the sketch reports it.
  PresenceInput(_c, id, props) {
    const inputState = useHardwareInputStore.getState()
    const connected = !inputState.button.get(unpluggedPreviewKey(id))
    return { ...presencePreviewReading(
      props.partId,
      connected && (inputState.button.get(presencePreviewKey(id, 'moving')) ?? false),
      connected && (inputState.button.get(presencePreviewKey(id, 'still')) ?? false),
      inputState.pot.get(presencePreviewKey(id, 'distance'))
        ?? presencePreviewDefaultDistance(props.partId),
    ), connected }
  },
  EncoderInput({ stateKey }, id, props) {
    const enc = useHardwareInputStore.getState().encoder.get(id)
    const position = enc?.position ?? 0, pressed = enc?.pressed ?? false
    const key = markStateUsed(stateKey(id))
    const prev = encoderLevelState.get(key)
    const start = encoderLevelStartCount(props)
    // A new start in the inspector shows at once, as a fresh upload would.
    let count = prev && prev.start === start ? encoderLevelCountStep(prev.count, position - prev.position, props) : start
    if (props.resetOnPress === true && pressed && !prev?.pressed) count = start
    encoderLevelState.set(key, { count, position, pressed, start })
    // Position is counted in steps and published in clicks, as the sketch does.
    return { position: position / ENCODER_COUNTS_PER_STEP, level: count / encoderLevelSpan(props), pressed }
  },
  // The helper's latest DDP bytes as a frame, pixel i at row-major i: a
  // sender that addresses the matrix the same way (xLights' default) lands
  // where it expects. Bytes beyond what has arrived read black.
  DdpInput({ W, H }) {
    const { pixels, live } = useDdpStore.getState()
    return {
      frame: buildDdpFrame(W, H, (x, y) => {
        const i = (y * W + x) * 3
        return i + 2 < pixels.length ? { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] } : { r: 0, g: 0, b: 0 }
      }),
      live,
    }
  },
  // The browser has no ESP-NOW radio: the body's slider stands in for the
  // sender, and its No signal switch for losing it.
  EspNowInput(_c, id, props) {
    const { pot, button } = useHardwareInputStore.getState()
    const { holdsLast, fallback } = espNowInputSettings(props)
    const connected = !button.get(unpluggedPreviewKey(id))
    return { value: connected || holdsLast ? pot.get(id) ?? ESP_NOW_PREVIEW_VALUE : fallback, connected }
  },
  // The browser has no MQTT client: the body's switch, slider and effect
  // list stand in for Home Assistant, each at its start value until used.
  HomeAssistantInput({ stateKey, nodes, edges }, id, props) {
    const { pot, button } = useHardwareInputStore.getState()
    const { on, brightness, effect } = homeAssistantOutputs(homeAssistantSettings(props), {
      on: button.get(id),
      brightness: pot.get(homeAssistantPreviewKey(id, 'brightness')),
      effect: pot.get(homeAssistantPreviewKey(id, 'effect')),
    })
    // Wired into a show, the light's effects are that show's patterns. The
    // one chosen goes out on Controls once, when the count of choices moves;
    // the first count read is never a choice, since one found as the graph
    // loads is not something anyone just did. The sketch counts the same way.
    const show = homeAssistantShowEngine(nodes, edges, id)
    const controls = blankPlayerControls()
    const key = markStateUsed(stateKey(id))
    const packed = pot.get(homeAssistantPreviewKey(id, 'choice'))
    const choice = packed === undefined ? null : homeAssistantChoiceOf(packed)
    const seen = homeAssistantChoiceSeen.get(key)
    if (show && choice && seen !== undefined && choice.count !== seen) controls.patternChoice = choice.position
    homeAssistantChoiceSeen.set(key, choice?.count ?? 0)
    // Effect is then the pattern the show is on, as its last pass left it: the
    // show runs after this node, here and in the sketch.
    const shown = show ? Math.max(0, patternSelectionState.get(stateKey(show.id))?.active.index ?? 0) : effect
    return { on, brightness, effect: shown, controls }
  },
  // Live is the helper hearing this universe; it goes false 2 s after the
  // last packet, as the sketch's does.
  DMXInput(_c, _id, props) {
    const universe = dmxListenUniverse(props)
    const snapshot = useDmxStore.getState().snapshot
    const heard = snapshot.universe === universe
    return {
      dmx: heard ? snapshot : blankDmxSnapshot(universe),
      live: heard && snapshot.live,
    }
  },
  RTCInput({ elapsedT: t, stateKey }, id, props) {
    // Preview the clock the *configured* source will produce on-device, not
    // just the browser clock. A Manual seed starts when that particular
    // seed becomes active, then runs forward on wall time (`elapsedT`, which
    // Master Speed leaves alone) as the stand-in for millis(). Changing any Manual field therefore shows the
    // newly-entered instant immediately instead of adding all the time the
    // preview had already been open. NTP shows the time in the Clock's zone.
    const source = String(props.timeSource ?? 'Compile Time')
    let elapsed = t
    const rtcKey = stateKey(id)
    if (source === 'Manual') {
      const signature = [
        props.startYear, props.startMonth, props.startDay,
        props.startHour, props.startMinute, props.startSecond,
      ].map((value) => String(value ?? '')).join('|')
      const previous = rtcManualPreviewState.get(rtcKey)
      const reset = !previous || previous.signature !== signature || t < previous.lastT
      const state = reset
        ? { signature, anchorT: t, lastT: t }
        : { ...previous, lastT: t }
      rtcManualPreviewState.set(rtcKey, state)
      elapsed = Math.max(0, t - state.anchorT)
    } else {
      rtcManualPreviewState.delete(rtcKey)
    }
    const rtc = rtcPreviewSnapshot(props, elapsed)
    return {
      dateTime: rtc,
      // The same reading, addressed to a panel. One wire instead of the
      // handful a clock screen would otherwise need.
      display: { kind: 'clock', clock: rtc } satisfies DisplaySignal,
      valid: rtc.valid,
      synced: rtc.synced,
      stale: rtc.stale,
      hour: rtc.hour,
      minute: rtc.minute,
      second: rtc.second,
      weekday: rtc.weekday,
      day: rtc.day,
      month: rtc.month,
      year: rtc.year,
      secondsOfDay: rtc.secondsOfDay,
      weekend: rtc.weekend,
    }
  },
  // The Channel filter is the sketch's: 0 hears every channel, 1–16 one.
  MidiInput(_c, _id, props) {
    const reading = midiReading(
      useMidiStore.getState(),
      midiChannel(props.channel),
      Math.round(Number(props.note ?? 60)),
      Math.round(Number(props.cc ?? 1)),
    )
    return { note: reading.velocity, gate: reading.velocity > 0, cc: reading.cc }
  },
}
