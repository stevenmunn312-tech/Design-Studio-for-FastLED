/**
 * The parts of a canvas node that are pure data: header badges, preview
 * notes, which properties get an inline editor, and which node types carry a
 * hardware-input widget. Shared by StudioNode.tsx (the live node) and
 * scripts/assets/node-cards.ts (the reference card), so the card always says
 * what the canvas says.
 */
import { ASSIGNED_BOARD_KEY, ASSIGNED_PINS_KEY, PIN_HISTORY_KEY, USER_PINS_KEY } from '../../build/pins/pinRetarget'
import { isHardwareNodeType } from '../../build/hardware'
import { isHardwarePartField } from '../../build/parts/partFields'
import { isGpioPinProperty, isInternalProperty, isPropertyEnabled, NODE_LIBRARY, RADIO_GROUP_KEYS, showsDisabledProperties } from '../../state/nodeLibrary'
import { ledPropertyLocked } from '../../state/output/ledProduct'

export const CATEGORY_TAG: Record<string, string> = {
  input: 'IN',
  audio: 'AUD',
  signal: 'SIG',
  math: 'MTH',
  color: 'CLR',
  pattern: 'PAT',
  field: 'FLD',
  composite: 'CMP',
  show: 'SHW',
  output: 'OUT',
  hardware: 'HW',
  note: 'TOOL',
}

/**
 * Nodes wider than the 240 px frame. The property row grid gives a label the
 * width left beside its 112 px control and 16 px pin slot, so at 240 px a
 * label gets 84 px (about eleven characters): the nodes below either embed a
 * wider body (a code editor, the remote's key rows) or carry labels that
 * cannot be shortened to fit.
 */
export const NODE_WIDTH_OVERRIDES: Record<string, number> = {
  MusicLibrary: 300,
  Debug: 320,
  Code: 320,
  FormulaPattern: 320,
  FieldFormula: 320,
  Expression: 320,
  PerformanceGenerator: 300,
  IRRemoteInput: 300,
  WebRemoteInput: 300,
  HomeAssistantInput: 300,
  Comment: 260,
  ColorTrails: 280,
  PatternMaster: 280,
  MatrixOutput: 280,
  SpectrumVisualizer: 260,
  KickShock: 260,
  RainRipples: 260,
  PercussionBlobs: 260,
  AudioHue: 260,
}

/** Node types whose body carries a live HardwareInputBody widget. */
export const HARDWARE_INPUT_WIDGET_TYPES: ReadonlySet<string> = new Set([
  'TouchButtonInput', 'PotInput', 'EncoderInput',
  'MotionInput', 'LightInput', 'PowerMonitorInput', 'EnvironmentInput', 'TemperatureInput',
  'DistanceInput', 'JoystickInput', 'MotionVectorInput', 'KeypadInput', 'TouchPadInput',
  'PresenceInput', 'DigitalSensorInput', 'AnalogSensorInput', 'EspNowInput', 'HomeAssistantInput',
])

// Nodes whose canvas preview intentionally diverges from firmware behaviour
// (export-only outputs). Rendered as a muted note at the bottom of the body
// so the fallback reads as deliberate, not broken. The audio nodes surface
// their own state (FFTAnalyzerBody's MIC LIVE / TEST SIGNAL / SILENT pill,
// BeatDetectBody's LIVE / PREVIEW badge); PotInput/EncoderInput get a live
// widget (HardwareInputBody), and each Button row its own press control
// (ButtonBankBody), instead of a note.
export const PREVIEW_NOTES: Record<string, { text: string; title: string }> = {
  DMXInput: {
    text: 'preview listens for Art-Net through the build tools; firmware uses the selected DMX source',
    title: 'The browser preview reads Art-Net packets through the local helper. Generated firmware uses this node’s selected DMX source instead: Art-Net over Wi-Fi or DMX512 over an ESP32 transceiver.',
  },
  EspNowInput: {
    text: 'the slider stands in for the sender; firmware listens over ESP-NOW',
    title: 'The browser has no ESP-NOW radio, so the slider stands in for the number your other board sends. Generated firmware receives it over ESP-NOW. Copy sender code gives you what that board runs.',
  },
  HomeAssistantInput: {
    text: 'the controls stand in for Home Assistant; firmware takes them over MQTT',
    title: 'The browser has no MQTT client, so the switch, the slider and the effect list on the node stand in for Home Assistant. Generated firmware connects to your MQTT broker, announces the light, and takes power, brightness and effect from Home Assistant. With Controls wired into a show, the list is that show\'s patterns: choosing one plays it, here and on the board.',
  },
  PowerMonitorInput: {
    text: 'preview readings come from the sliders; firmware reads the INA219 or INA226',
    title: 'The browser has no sensor to read, so the two sliders stand in for the measured volts and amps and watts is their product, as it is on the device. Generated firmware reads bus and shunt voltage from the monitor over I2C and derives amps from the fitted shunt.',
  },
  MotionVectorInput: {
    text: 'preview axes come from the sliders; firmware reads the sensor',
    title: 'The browser has no motion sensor, so six sliders stand in for acceleration (g) and rotation rate (degrees per second), starting with the board lying flat, and Connected is always true. Generated firmware reads all six from the MPU-6050 over I2C in one burst; Connected goes false when it stops answering.',
  },
  TouchPadInput: {
    text: 'preview electrodes are the pads on the node; firmware reads the touch chip',
    title: 'The browser has no touch controller, so the twelve pads stand in for the electrodes and Connected is always true. Electrode holds the lowest one touched, as an index from 0 to 11, and keeps it after release; Touched is true while any pad is down and Count is how many. Generated firmware reads the touch status from the MPR121 over I2C; Connected goes false when it stops answering.',
  },
  KeypadInput: {
    text: 'preview keys are the buttons on the node; firmware scans the matrix',
    title: 'The browser has no keypad, so the buttons on the node stand in for the keys. Key holds the last one pressed, as an index counted row by row from 0 across however many keys the keypad has, and Pressed is true while any key is down. Generated firmware drives each column low in turn and reads the rows through their pull-ups.',
  },
  JoystickInput: {
    text: 'preview axes come from the sliders; firmware reads the two ADC pins',
    title: 'The browser has no joystick, so the two sliders stand in for the X and Y axes, centred at half travel, and the push button for the switch. Generated firmware reads each axis as a 12-bit ADC count, centres it on half scale, removes the dead zone and rescales to -1 to 1.',
  },
  DistanceInput: {
    text: 'preview reading comes from the slider; firmware times the HC-SR04 echo or reads the VL53 laser sensor',
    title: 'The browser has no ultrasonic sensor, so the slider stands in for the distance and Connected is always true. Generated firmware pulses Trig, times the Echo, and reports Connected false when no echo returns. Readings are taken every 60 ms and held between.',
  },
  DigitalSensorInput: {
    text: 'preview state comes from the toggle; firmware reads the pin',
    title: 'The browser has no sensor to read, so the toggle stands in for the part being actuated (magnet near, beam broken, switch closed). Active follows it. Generated firmware reads the pin at the level and pull-up the part declares, and holds a new level for the part\'s debounce time before Active follows. The preview toggle is already clean, so debounce is not simulated.',
  },
  AnalogSensorInput: {
    text: 'preview reading comes from the slider; firmware reads the ADC pin',
    title: 'The browser has no sensor to read, so the slider stands in for the pin voltage across the part\'s ADC range. Value is that voltage run through the part\'s calibration curve, in the part\'s own unit, held to its output window. Generated firmware reads the ADC pin and applies the same curve.',
  },
  TemperatureInput: {
    text: 'preview reading comes from the slider; firmware reads the DS18B20',
    title: 'The browser has no probe to read, so the slider stands in for the temperature and Connected is always true. Generated firmware starts a conversion, reads the probe 800 ms later and checks its CRC; Connected goes false when a read fails.',
  },
  EnvironmentInput: {
    text: 'preview readings come from the sliders; firmware reads the BME280',
    title: 'The browser has no environment sensor to read, so the sliders stand in for temperature, humidity and pressure. Generated firmware reads and compensates all three measurements from the BME280 over I2C.',
  },
  RTCInput: {
    text: 'preview follows the configured source; only sync state is simulated',
    title: 'The preview clock matches the configured source: a Manual seed runs forward from when the preview started, NTP shows the time in the chosen zone, daylight saving included, and Compile Time stands in for the build stamp using the browser clock. Preview cannot know real network state, so it always reports synced.',
  },
  MidiInput: {
    text: 'preview-only — no embedded MIDI equivalent',
    title: 'Reads a connected MIDI controller via the Web MIDI API for live preview control. There is no hardware analogue, so the generated firmware always sees the idle default (velocity 0, gate off, cc 0).',
  },
}

/** Whether a node's `r`/`g`/`b` are numbers, so it gets one colour swatch
 *  instead of three number fields. */
export function hasRgbProperties(props: Record<string, unknown>): boolean {
  return ['r', 'g', 'b'].every((k) => typeof props[k] === 'number')
}

/** One colour swatch standing in for a red, green and blue property triple. */
export interface RgbSwatch {
  /** The red, green and blue properties the swatch shows and writes. */
  keys: readonly [string, string, string]
  /** The colour port that replaces the triple while wired. */
  port: string
  label: string
}

const RGB_TRIPLES = [
  { keys: ['r', 'g', 'b'], suffix: '' },
  { keys: ['rA', 'gA', 'bA'], suffix: 'A' },
  { keys: ['rB', 'gB', 'bB'], suffix: 'B' },
] as const

/**
 * The colour swatches a node draws: one for every complete numeric r/g/b,
 * rA/gA/bA or rB/gB/bB triple in its properties, so a gradient's two colours
 * are two swatches rather than six sliders. Each names the colour port that
 * overrides it (`color`, `colorA`/`a`, `colorB`/`b`), matched the way
 * `propertyInputs.ts`'s `colorChannels` matches a port to its channels.
 */
export function rgbSwatches(nodeType: string, props: Record<string, unknown>): RgbSwatch[] {
  const colorPorts = (NODE_LIBRARY.find((definition) => definition.type === nodeType)?.inputs ?? [])
    .filter((port) => port.dataType === 'color')
  return RGB_TRIPLES.flatMap(({ keys, suffix }): RgbSwatch[] => {
    if (!keys.every((key) => typeof props[key] === 'number')) return []
    const port = colorPorts.find((candidate) => suffix
      ? new RegExp(`^(?:colou?r)?${suffix}$`, 'i').test(candidate.id)
      : candidate.id === 'color')?.id ?? `color${suffix}`
    return [{ keys, port, label: suffix ? `color ${suffix}` : 'color' }]
  })
}

const NO_KEYS: ReadonlySet<string> = new Set()

/**
 * The properties a node draws an inline editor for, in property order.
 *
 * Everything the app keeps for itself, edits through a dedicated body, or
 * owns from the hardware workbench is left out; the comments on each clause
 * say which. `props` is the node's saved properties layered over its library
 * defaults, as StudioNode builds them. `exposedKeys` names the properties
 * whose input socket is exposed or wired: their rows stay even where the
 * node's current mode does not use them, so the socket keeps its wire.
 */
export function editableProperties(
  nodeType: string, props: Record<string, unknown>, exposedKeys: ReadonlySet<string> = NO_KEYS,
): Array<[string, unknown]> {
  const hasRGB = hasRgbProperties(props)
  // A gradient's A and B colours are swatches too (`rgbSwatches`); a channel
  // whose own socket is exposed or wired keeps its row, so the wire keeps a handle.
  const pairChannels = new Set(rgbSwatches(nodeType, props).flatMap((swatch) => (swatch.keys[0] === 'r' ? [] : swatch.keys)))
  const isGroupInput = nodeType === 'GroupInput'
  const isComment = nodeType === 'Comment'
  return Object.entries(props).filter(
    // Bookkeeping the app keeps for itself, declared in one place rather than
    // added to the chain below each time somebody notices one on their canvas.
    ([k]) => !isInternalProperty(k)
      && !(nodeType === 'IRRemoteInput' && k === 'debug')
      && k !== 'customFont' && k !== 'image' && k !== 'animation' && k !== 'clip' && k !== 'mesh' && k !== 'code' && k !== 'globalCode' && k !== 'clampInputs' && k !== 'patternIds' && k !== 'patternSections' && k !== 'patternWeights' && k !== 'patternEnergy' && k !== 'patternEntry' && k !== 'sequence' && k !== 'transitions' && k !== 'previewHidden' && k !== 'bypassed' && k !== 'profileId' && k !== 'sourceId' && k !== 'buttons' && k !== 'controls' && k !== '_ledCountCustom'
    // Pin provenance is bookkeeping, not a setting: which pins the app
    // assigned, which board for, the user's own choices per board, and every
    // pin the part last held on each board.
    // It was rendering as `[object Object]` rows on every hardware node.
    && k !== ASSIGNED_PINS_KEY && k !== ASSIGNED_BOARD_KEY && k !== USER_PINS_KEY && k !== PIN_HISTORY_KEY
      && !(nodeType === 'CustomPalette' && (k === 'colors' || k === 'positions'))
      && !(nodeType === 'Poline' && (k === 'anchorA' || k === 'anchorB' || k === 'anchorC'))
      // The Palette Bank body edits its palette list; as a text row the array
      // read `ocean,lava`, and typing into it emptied the bank.
      && !(nodeType === 'PaletteBank' && k === 'palettes')
      // The Home Assistant body edits its effect names, one a line.
      && !(nodeType === 'HomeAssistantInput' && k === 'effects')
      // The Music Player's Internet Radio group is drawn by its body.
      && !(nodeType === 'PatternMaster' && RADIO_GROUP_KEYS.has(k))
      // The Transition body's picker cards are its type control.
      && !(nodeType === 'Transition' && k === 'transitionType')
      // Comment's `text` gets its own multi-line editor in the body, not the
      // generic single-line field list.
      && !(isComment && k === 'text')
      // Formula Pattern's and Expression's `formula` get the Code node's editor
      // in the body, with its parse error beneath it.
      && !((nodeType === 'FormulaPattern' || nodeType === 'Expression') && k === 'formula')
      // PSRAM controls render in the upload tab — their visibility depends
      // on whether the *selected board* supports PSRAM, which only it knows.
      && k !== 'usePsram' && k !== 'psramPolicy' && k !== 'psramMode' && k !== 'serialRoute' && k !== 'i2cSpeed'
      // MatrixOutput's width/height are edited via the dedicated size dropdown
      // (16/32/64/Custom) below, not the generic number-field editor.
      && k !== 'width' && k !== 'height'
      // What the output physically *is* belongs to the hardware view: you get
      // a ring by putting a ring on the bench, not by retyping a matrix. A
      // dropdown here let the graph claim a part the bench did not have, which
      // is the one thing the two-view model exists to prevent.
      && k !== 'form'
      // Data lanes are wiring: the hardware panel owns them with the data pin.
      && !(nodeType === 'MatrixOutput' && (k === 'dataLanes' || k === 'lanePins'))
      // The LED driver's options depend on the selected board, so the Board
      // body draws its own select, offered only where the board has a choice.
      && !(nodeType === 'Board' && k === 'ledDriver')
      && !(nodeType === 'StereoVuMeter' && k === 'targetOutputId')
      // Physical wiring and hardware-specific selectors have one owner: the
      // part's popup on the workbench, not a second editor on the graph node.
      && !(isHardwareNodeType(nodeType)
        && (isGpioPinProperty(nodeType, k) || isHardwarePartField(nodeType, k)))
      && !(isGroupInput && k === 'paramId')
      // A Group node's `groupId` names the subgraph it opens; it is minted by
      // the store and never typed. As a text row it read `group-17…`, and
      // editing it orphaned the group's contents.
      && !(nodeType === 'Group' && k === 'groupId')
      && !(hasRGB && (k === 'r' || k === 'g' || k === 'b'))
      && !(pairChannels.has(k) && !exposedKeys.has(k))
      // A property the current mode does not use is hidden, not shown
      // disabled. Disabled rows read as context on a five-property node like
      // Transition, but the LED output has forty-six, so a string was showing
      // thirty-three dead rows against thirteen live ones. At that ratio the
      // greyed rows stop being context and start being the thing you have to
      // read past, so every node hides them and its groups drop out when
      // emptied. A row whose socket is exposed or wired stays, disabled, so
      // the wire keeps its handle. A node with a few gated rows can opt to
      // keep them all, disabled (showsDisabledProperties).
      // A field a named LED part owns stays, locked: hiding it would make "Set by the part" invisible.
      && (exposedKeys.has(k) || showsDisabledProperties(nodeType, k) || isPropertyEnabled(nodeType, k, props)
        || (nodeType === 'MatrixOutput' && ledPropertyLocked(props, k)))
  )
}
