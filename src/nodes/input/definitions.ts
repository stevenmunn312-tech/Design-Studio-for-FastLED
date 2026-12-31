// Input node definitions: ports, default properties, sidebar
// placement and Help descriptions. src/state/nodeLibrary.ts merges every
// category's definitions into NODE_LIBRARY in sidebar order.
import type { NodeDefinition } from '../../types'
import { MIC_DEFAULTS } from '../../audio/micAnalysis'
import { NO_PIN } from '../../build/boards/boardGpio'
import { requireDefaultSpec } from '../../state/peripherals/partSpec'
import { HCSR04_PART_ID, VL53L0X_PART_ID, VL53_BOOT_ADDRESS, distanceSensorSpec, formatDistanceSensorAddress } from '../../state/peripherals/distanceSensor'
import { BME280_DEFAULT_ADDRESS, BME280_PART_ID, formatEnvironmentAddress } from '../../state/peripherals/environmentSensor'
import { HOME_ASSISTANT_DEFAULT_NAME } from '../../state/peripherals/homeAssistant'
import { IR_REMOTE_LEARN_HANDLE } from '../../state/peripherals/irRemote'
import { BUTTON_BANK_ADD_HANDLE, BUTTON_BANK_ADD_LABEL, firstButtonBankRow } from '../../state/player/buttonBank'
import { TOUCH_CONTROL_ADD_DATA_TYPE, TOUCH_CONTROL_ADD_HANDLE, TOUCH_CONTROL_ADD_LABEL } from '../../state/displays/displayRegistry'
import { JOYSTICK_DEFAULT_DEADZONE, KY023_PART_ID } from '../../state/peripherals/joystick'
import { KEYPAD_PART_ID, keypadOutputs } from '../../state/peripherals/keypad'
import { ENCODER_LEVEL_DEFAULTS } from '../../state/peripherals/encoder'
import { BH1750_DEFAULT_ADDRESS, DEFAULT_LIGHT_SENSOR_PART_ID, LIGHT_SENSOR_DEFAULT_MAX_LUX, formatLightSensorAddress } from '../../state/peripherals/lightSensor'
import { MPU6050_PART_ID, formatMotionVectorAddress, motionVectorSpec } from '../../state/peripherals/motionVector'
import { DEFAULT_POWER_MONITOR_PART_ID, POWER_MONITOR_DEFAULT_LIMIT_AMPS, formatI2cAddress, powerMonitorSpec } from '../../state/peripherals/powerMonitor'
import { DEFAULT_PRESENCE_PART_ID, PRESENCE_RX_PIN_KEY } from '../../state/peripherals/presenceSensor'
import { DS18B20_PART_ID } from '../../state/peripherals/temperatureSensor'
import { DEFAULT_TOUCH_BUTTON_PART_ID } from '../../state/peripherals/touchButton'
import { MPR121_PART_ID, TOUCH_PAD_PAD_COUNT, formatTouchPadAddress, touchPadPadPort, touchPadSpec } from '../../state/peripherals/touchPad'

export const INPUT_DEFINITIONS: NodeDefinition[] = [
  {
    type: 'Audio',
    label: 'Audio',
    category: 'input',
    // Source switches the source while the board runs, among the sources on
    // the bench (state/audio/audioSourceSwitch.ts): a press steps on, a number
    // picks by position. Hidden until wired or exposed; the body's Source row
    // is its drop target, so the node looks as it did.
    inputs: [{ id: 'select', label: 'Source', dataType: 'float' }],
    actionInputs: ['select'],
    outputs: [{ id: 'audio', label: 'Audio', dataType: 'audio' }],
    // The source kind is selectable before Hardware exists. Microphone is the
    // discoverable default and resolves as soon as its provider is added.
    // With Source wired to a press, it is also where the switch starts.
    defaultProperties: { sourceId: 'kind:microphone' },
  },
  // ── Inputs ─────────────────────────────────────────────────────────────
  {
    type: 'MicInput',
    label: 'Microphone',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'audio', label: 'Audio', dataType: 'audio' }],
    // Gain maps to FastLED Processor::setGain and noiseGate to its
    // SignalConditioner open threshold in preview and firmware; i2s*
    // pins + channel configure FastLED's microphone input (ESP32). The pins below
    // are common ESP32-S3 wiring and are the fallback only — a node created
    // while another ESP32 variant is selected takes that board's pins from
    // `micPinDefaults.ts`, since GPIO40/41 don't exist on the classic ESP32,
    // C3, C6 or H2 at all.
    defaultProperties: {
      ...MIC_DEFAULTS,
      i2sWs: 39,
      i2sSck: 40,
      i2sSd: 41,
      channel: 'Left',
      // Firmware-only: print FastLED processor levels and conditioner stats to
      // the serial monitor ~10×/sec, for checking the mic wiring on-device.
      serialDebug: false,
    },
  },
  {
    type: 'LineInput',
    label: 'Line In',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'audio', label: 'Audio', dataType: 'audio' }],
    // PCM1802 is a stereo line-level ADC rather than a microphone. It needs
    // the controller to supply MCLK, BCLK and LRCLK while it returns PCM on
    // DOUT. Hardware creation replaces these fallbacks with four free pins on
    // the selected ESP32-S3 board.
    defaultProperties: {
      partId: 'pcm1802-line-in-adc',
      i2sMclk: 14,
      i2sBclk: 27,
      i2sLrclk: 26,
      i2sDout: 25,
      channel: 'Both',
      ...MIC_DEFAULTS,
      serialDebug: false,
    },
  },

  // ── Inputs ─────────────────────────────────────────────────────────────
  {
    /*
     * Push buttons, one row each: a name, a GPIO and a pull-up, and an output
     * per row. A single button is a one-row Button, so one node covers both
     * and a button grows a second without rewiring the first. The outputs are
     * derived from `buttons`; this trailing port is the invitation, and
     * completing a connection turns it into a named button wired to that
     * input and grows another empty socket beneath it. The type id is the one
     * it had while a separate one-button node existed beside it.
     */
    type: 'ButtonBank',
    label: 'Button',
    category: 'input',
    inputs: [],
    outputs: [{ id: BUTTON_BANK_ADD_HANDLE, label: BUTTON_BANK_ADD_LABEL, dataType: 'bool' }],
    defaultProperties: { buttons: firstButtonBankRow(undefined) },
  },
  {
    // A TTP223 module actively drives its output HIGH on touch. It therefore
    // uses plain INPUT and cannot share Button's pulled-up, active-low
    // contact contract.
    type: 'TouchButtonInput',
    label: 'Touch Button',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'touched', label: 'Touched', dataType: 'bool' }],
    defaultProperties: { partId: DEFAULT_TOUCH_BUTTON_PART_ID, pin: 4 },
  },
  {
    /*
     * The digitiser on a touch panel, as its own node.
     *
     * A touch screen is two chips: the display controller and an XPT2046
     * digitiser with its own chip select. Modelling them as one node made the
     * display both an output and an input, which is why controls used to leave
     * a screen — a thing that shows you something, somehow also being where a
     * finger's intent came out. The display is an output now, end of the line
     * like an LED output, and this is where touch goes in.
     *
     * `panelId` is the module this glass belongs to, set when the pair is added
     * together and never typed: the two nodes are one physical part, and a
     * press cannot be resolved into "the Play button you drew" without the
     * panel's design, size and rotation. It is internal for the same reason a
     * catalogue id is, and the node body states the panel in words instead.
     */
    type: 'TouchInput',
    label: 'Touch Screen',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'controls', label: 'Controls', dataType: 'playercontrols' }],
    // No pins of its own: the digitiser's five lines are wiring on the same
    // module as the screen, so they stay with the part on the panel where the
    // Build Diagram and the pin checker already look for them. What lives here
    // is what belongs to the touch surface itself — where the glass reads from,
    // which is measured by calibrating rather than typed.
    defaultProperties: {
      panelId: '',
      touchXMin: 200,
      touchXMax: 3900,
      touchYMin: 200,
      touchYMax: 3900,
      // Which way the digitiser counts, which a range cannot say. Measured by
      // Calibrate touch, never typed: it is a fact about the glass.
      touchFlipX: false,
      touchFlipY: false,
    },
  },
  {
    /*
     * A three-pin demodulating IR receiver, one per bench.
     *
     * Its outputs are the buttons someone has learned off a handheld remote,
     * derived from `buttons` the way a Button derives its own — an IR key
     * is an identity in a saved mapping, not a pin, so the node grows a port
     * per learned key and claims exactly one GPIO however many keys it has.
     * The trailing socket invites the next one.
     *
     * A key is an *event*, so what it can drive directly is an action or a
     * Trigger. Reaching a numeric property goes through Step Value, which is
     * what turns two keys into a bounded value; nothing here writes into
     * another node's saved properties.
     */
    type: 'IRRemoteInput',
    label: 'IR Remote',
    category: 'input',
    inputs: [],
    outputs: [{ id: IR_REMOTE_LEARN_HANDLE, label: 'Map IR remote buttons', dataType: 'bool' }],
    defaultProperties: { pin: 13, buttons: [], debug: false },
  },
  {
    /*
     * A phone control page the board serves over Wi-Fi.
     *
     * Its outputs are its controls, derived from `controls` the way a Button
     * Bank derives its own, with the trailing socket inviting the next. Each
     * control is a custom-screen control widget (Button, Toggle, Slider, Dial,
     * Step Control, Choice Strip, Colour Picker, Text Entry) and keeps that
     * widget's meaning,
     * so dragging the socket onto a property row mints the same control a
     * Touch node would. It is a network user like Art-Net, so it joins the
     * Board's network and shares the one connection.
     * See docs/design/networking.md#web-remote.
     */
    type: 'WebRemoteInput',
    label: 'Web Remote',
    category: 'input',
    inputs: [],
    outputs: [{ id: TOUCH_CONTROL_ADD_HANDLE, label: TOUCH_CONTROL_ADD_LABEL, dataType: TOUCH_CONTROL_ADD_DATA_TYPE }],
    defaultProperties: {
      controls: [],
      title: 'LED Remote',
    },
  },
  {
    // HC-SR501 PIR module. One digital line that goes high while it sees
    // movement and stays high for the module's own hold time — the sensitivity
    // and hold are trimmer pots on the board, not properties here, because
    // nothing in the firmware can read or set them.
    type: 'MotionInput',
    label: 'Motion Sensor',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'motion', label: 'Motion', dataType: 'bool' }],
    // No pull-up: the module drives the line both ways, unlike a bare button.
    defaultProperties: { partId: 'hc-sr501-pir-sensor', pin: 5 },
  },
  {
    // Any part that is one switch or one plain high/low line: reed, Hall, tilt,
    // vibration, float and limit switches, IR break-beam, door contacts. The
    // behaviour is fixed here; the active level, pull-up, debounce and copy come
    // from the part's `digitalSensor` block (see digitalSensor.ts). There is no
    // default part: the node is only added from a catalogued part, and one with
    // no catalogue entry reads inactive and blocks the upload.
    type: 'DigitalSensorInput',
    label: 'Digital Sensor',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'active', label: 'Active', dataType: 'bool' }],
    defaultProperties: { partId: '', pin: 5 },
  },
  {
    // Any part that is one voltage to be read: soil moisture, force-sensitive
    // resistor, flex, slide pot, gas, water level. The reading leaves in the
    // part's own unit through the calibration curve in its `analogSensor` block
    // (see analogSensor.ts). The pin default is a fallback only, as PotInput's
    // is: adding the part asks the board's plan for an ADC-capable pin.
    type: 'AnalogSensorInput',
    label: 'Analog Sensor',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'value', label: 'Value', dataType: 'float' }],
    defaultProperties: { partId: '', pin: 4 },
  },
  {
    // LD2410-family 24 GHz radar. It sees someone sitting still, which a PIR
    // cannot, and reports how far away they are, over a UART it streams on
    // unprompted — so one GPIO (the board's RX from the sensor's TX) is all it
    // needs. See presenceSensor.ts.
    type: 'PresenceInput',
    label: 'Presence Sensor',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'presence', label: 'Presence', dataType: 'bool' },
      { id: 'moving', label: 'Moving', dataType: 'bool' },
      { id: 'still', label: 'Still', dataType: 'bool' },
      { id: 'distance', label: 'Distance (mm)', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
    ],
    defaultProperties: { partId: DEFAULT_PRESENCE_PART_ID, [PRESENCE_RX_PIN_KEY]: 18 },
  },
  {
    // One graph contract for relative analog light and calibrated digital lux.
    // Level stays normalised for existing graphs; Lux is zero on an LDR because
    // a bare divider has no calibration from voltage to illuminance.
    type: 'LightInput',
    label: 'Light Sensor',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'level', label: 'Level', dataType: 'float' },
      { id: 'lux', label: 'Lux', dataType: 'float' },
    ],
    // A fallback only: adding the part plans an analog pin for the selected
    // board (see PotInput below).
    defaultProperties: {
      partId: DEFAULT_LIGHT_SENSOR_PART_ID,
      pin: 4,
      sdaPin: 21,
      sclPin: 22,
      i2cAddress: formatLightSensorAddress(BH1750_DEFAULT_ADDRESS),
      maxLux: LIGHT_SENSOR_DEFAULT_MAX_LUX,
    },
  },
  {
    // One calibrated I2C weather sensor, kept separate from LightInput because
    // all three outputs are physical quantities rather than a normalized level.
    type: 'EnvironmentInput',
    label: 'Environment Sensor',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'temperature', label: 'Temperature (°C)', dataType: 'float' },
      { id: 'humidity', label: 'Humidity (%)', dataType: 'float' },
      { id: 'pressure', label: 'Pressure (hPa)', dataType: 'float' },
    ],
    defaultProperties: {
      partId: BME280_PART_ID,
      // A sensor on a data pin of its own (a DHT22) only; an I2C part never reads it.
      pin: 4,
      sdaPin: 21,
      sclPin: 22,
      i2cAddress: formatEnvironmentAddress(BME280_DEFAULT_ADDRESS),
    },
  },
  {
    // A 1-Wire thermometer probe. One GPIO carries the bus, pulled up to the
    // logic rail by an external 4.7 kohm resistor. `connected` is separate from
    // the reading because an unplugged probe has no meaningful temperature.
    type: 'TemperatureInput',
    label: 'Temperature Probe',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'temperature', label: 'Temperature (°C)', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
    ],
    defaultProperties: { partId: DS18B20_PART_ID, pin: 4 },
  },
  {
    // A six-axis inertial sensor. Acceleration is in g and rotation rate in
    // degrees per second, so the values keep their physical units and Map Range
    // is the explicit bridge to a control, like the environment sensor. Shake
    // is the acceleration's distance from 1 g (motionVectorShake). The gyro
    // axes fold until asked for.
    type: 'MotionVectorInput',
    label: 'Accel & Gyro',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'accelX', label: 'Accel X (g)', dataType: 'float' },
      { id: 'accelY', label: 'Accel Y (g)', dataType: 'float' },
      { id: 'accelZ', label: 'Accel Z (g)', dataType: 'float' },
      { id: 'gyroX', label: 'Gyro X (°/s)', dataType: 'float' },
      { id: 'gyroY', label: 'Gyro Y (°/s)', dataType: 'float' },
      { id: 'gyroZ', label: 'Gyro Z (°/s)', dataType: 'float' },
      { id: 'shake', label: 'Shake (g)', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
    ],
    defaultExposedOutputs: ['accelX', 'accelY', 'accelZ', 'shake', 'connected'],
    defaultProperties: {
      partId: MPU6050_PART_ID,
      sdaPin: 21,
      sclPin: 22,
      i2cAddress: formatMotionVectorAddress(requireDefaultSpec(motionVectorSpec(MPU6050_PART_ID), 'motion sensor').defaultI2cAddress),
    },
  },
  {
    // A twelve-electrode capacitive-touch controller. It publishes the lowest
    // electrode touched as an index (0 to 11, held after release), how many are
    // down and whether any is; Compare or Map Range turns the index into a scene,
    // a preset or a level. A Pad output per electrode is folded until asked for,
    // so "pad 3 pressed" is one wire rather than Compare and And.
    type: 'TouchPadInput',
    label: 'Touch Pad',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'electrode', label: 'Electrode (0-11)', dataType: 'float' },
      { id: 'touched', label: 'Touched', dataType: 'bool' },
      { id: 'count', label: 'Count', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
      ...Array.from({ length: TOUCH_PAD_PAD_COUNT }, (_, electrode) => (
        { id: touchPadPadPort(electrode), label: `Pad ${electrode}`, dataType: 'bool' })),
    ],
    defaultExposedOutputs: ['electrode', 'touched', 'count', 'connected'],
    defaultProperties: {
      partId: MPR121_PART_ID,
      sdaPin: 21,
      sclPin: 22,
      i2cAddress: formatTouchPadAddress(requireDefaultSpec(touchPadSpec(MPR121_PART_ID), 'touch pad').defaultI2cAddress),
      touchThreshold: requireDefaultSpec(touchPadSpec(MPR121_PART_ID), 'touch pad').touchThreshold,
      releaseThreshold: requireDefaultSpec(touchPadSpec(MPR121_PART_ID), 'touch pad').releaseThreshold,
      sensitivity: '1x',
    },
  },
  {
    // A matrix keypad (up to 4x4) on one GPIO per row and column. It publishes the
    // last key pressed as an index (row by row from 0), whether any key is down, and the last number
    // key pressed as a Digit, which is what a preset picker wants. A Key output
    // per key is folded until asked for, so "key A pressed" is one wire.
    type: 'KeypadInput',
    label: 'Keypad',
    category: 'input',
    inputs: [],
    // The default part's outputs; a node derives its own from its part (`keypadOutputs`).
    outputs: keypadOutputs(KEYPAD_PART_ID),
    defaultExposedOutputs: ['key', 'pressed', 'digit'],
    defaultProperties: {
      partId: KEYPAD_PART_ID,
      row1Pin: 13, row2Pin: 14, row3Pin: 27, row4Pin: 26,
      col1Pin: 25, col2Pin: 33, col3Pin: 32, col4Pin: 4,
    },
  },
  {
    // A thumb joystick: two analog axes and a push switch. The axes are signed
    // (-1 to 1, 0 at rest) rather than 0-1 like PotInput, because a stick has a
    // centre that means something, and the dead zone is a property because a
    // real stick never rests at exactly half scale.
    type: 'JoystickInput',
    label: 'Joystick',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'x', label: 'X (-1 to 1)', dataType: 'float' },
      { id: 'y', label: 'Y (-1 to 1)', dataType: 'float' },
      { id: 'pressed', label: 'Pressed', dataType: 'bool' },
    ],
    defaultProperties: { partId: KY023_PART_ID, xPin: 32, yPin: 33, swPin: 25, deadzone: JOYSTICK_DEFAULT_DEADZONE },
  },
  {
    // An ultrasonic ranger. Two GPIOs carry it: Trig out, Echo in. `connected`
    // is separate from the reading because a sensor that hears no echo has no
    // meaningful distance, and nothing in range is not the same as unplugged.
    type: 'DistanceInput',
    label: 'Distance Sensor',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'distance', label: 'Distance (mm)', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
    ],
    defaultProperties: {
      partId: HCSR04_PART_ID,
      trigPin: 27,
      echoPin: 26,
      sdaPin: 21,
      sclPin: 22,
      i2cAddress: formatDistanceSensorAddress(requireDefaultSpec(distanceSensorSpec(VL53L0X_PART_ID), 'distance sensor').defaultI2cAddress ?? VL53_BOOT_ADDRESS),
      xshutPin: NO_PIN,
    },
  },
  {
    type: 'PotInput',
    label: 'Potentiometer',
    category: 'input',
    inputs: [],
    outputs: [{ id: 'value', label: 'Value', dataType: 'float' }],
    // A fallback only: adding the part asks the board's pin plan for an
    // analog-capable pin (pinRetarget.ts), so the value here rarely survives.
    // GPIO4 is ADC1 on the ESP32-S3 (ADC1 = GPIO1-10); the old default of 34
    // had no ADC at all on the S3. On the classic ESP32, the app's default
    // board (`DEFAULT_BOARD_PROFILE_ID`), GPIO4 is an ADC2 pin, which Wi-Fi
    // blocks, so this fallback is not a recommendation there.
    defaultProperties: { pin: 4 },
  },
  {
    // Rotary encoder (e.g. KY-040) — polling quadrature decode (no interrupts,
    // matching Button's and PotInput's plain digitalRead/analogRead approach).
    // `position` is an unbounded running count of clicks; wire through
    // MapRange/Mod to wrap it. `level` is the same turning held to 0-1 as it is counted
    // (state/peripherals/encoder.ts), for a volume or a brightness.
    type: 'EncoderInput',
    label: 'Encoder',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'position', label: 'Position', dataType: 'float' },
      { id: 'level', label: 'Level', dataType: 'float' },
      { id: 'pressed', label: 'Pressed', dataType: 'bool' },
    ],
    defaultProperties: { pinA: 6, pinB: 7, pinSW: 8, pullup: true, resetOnPress: false, ...ENCODER_LEVEL_DEFAULTS, debug: false },
  },
  {
    // Scene-wide DMX source. Browser preview reads helper-backed Art-Net;
    // generated firmware uses the selected input mode: Art-Net or sACN over
    // the Board's network, or DMX512 through the DMX transceiver on the bench,
    // which is the provider and carries the wiring (state/peripherals/dmxTransceiver.ts).
    type: 'DMXInput',
    label: 'DMX / Art-Net',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'dmx', label: 'DMX', dataType: 'dmx' },
      { id: 'live', label: 'Live', dataType: 'bool' },
    ],
    defaultProperties: {
      inputMode: 'Art-Net',
      universe: 0,
      udpPort: 6454,
    },
  },
  {
    // An I2C current/voltage monitor. It carries a signal (three measured
    // floats), so it is a canvas node, but it is a physical part owned by the
    // bench like the RTC it shares the bus with.
    type: 'PowerMonitorInput',
    label: 'Power Monitor',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'volts', label: 'Volts', dataType: 'float' },
      { id: 'amps', label: 'Amps', dataType: 'float' },
      { id: 'watts', label: 'Watts', dataType: 'float' },
      { id: 'overcurrent', label: 'Overcurrent', dataType: 'bool' },
      { id: 'display', label: 'Display', dataType: 'display' },
    ],
    defaultProperties: {
      partId: DEFAULT_POWER_MONITOR_PART_ID,
      i2cAddress: formatI2cAddress(requireDefaultSpec(powerMonitorSpec(DEFAULT_POWER_MONITOR_PART_ID), 'power monitor').defaultI2cAddress),
      overcurrentAmps: POWER_MONITOR_DEFAULT_LIMIT_AMPS,
      debug: false,
      sdaPin: 21,
      sclPin: 22,
    },
  },
  {
    // The time of day, as a library node with a time-source choice, like
    // Audio: generated firmware keeps a software clock seeded from compile
    // time, a manual start date/time, or NTP over the Board's network; with
    // DS3231 it reads the battery-backed module on the bench, which is the
    // provider and carries no outputs of its own (state/peripherals/rtcModule.ts).
    // Preview uses the browser clock. The type id predates the rename.
    type: 'RTCInput',
    label: 'Clock',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'display', label: 'Display', dataType: 'display' },
      { id: 'dateTime', label: 'DateTime', dataType: 'datetime' },
      { id: 'valid', label: 'Valid', dataType: 'bool' },
      { id: 'synced', label: 'Synced', dataType: 'bool' },
      { id: 'stale', label: 'Stale', dataType: 'bool' },
      { id: 'hour', label: 'Hour', dataType: 'float' },
      { id: 'minute', label: 'Minute', dataType: 'float' },
      { id: 'second', label: 'Second', dataType: 'float' },
      { id: 'weekday', label: 'Weekday', dataType: 'float' },
      { id: 'day', label: 'Day', dataType: 'float' },
      { id: 'month', label: 'Month', dataType: 'float' },
      { id: 'year', label: 'Year', dataType: 'float' },
      { id: 'secondsOfDay', label: 'Seconds Today', dataType: 'float' },
      { id: 'weekend', label: 'Weekend', dataType: 'bool' },
    ],
    // Fourteen outputs would make the clock the tallest node on the canvas;
    // the rest are a click away, and a wired one is always drawn.
    defaultExposedOutputs: ['display', 'dateTime', 'valid', 'hour', 'minute'],
    defaultProperties: {
      timeSource: 'Compile Time',
      ntpServer: 'pool.ntp.org',
      // NTP time's zone (state/peripherals/timeZones.ts): a curated zone
      // with its daylight-saving rule, or a fixed UTC offset.
      timeZone: 'UTC',
      startYear: 2026,
      startMonth: 1,
      startDay: 1,
      startHour: 12,
      startMinute: 0,
      startSecond: 0,
    },
  },
  {
    // MIDI input: Web MIDI in the preview, and a DIN jack on a UART in
    // firmware. `note`/`cc` are the MIDI numbers this node listens for and
    // `channel` the one it hears (0 = all), on both sides; `note` output is
    // note-on velocity (0 once released), `gate` is held state, `cc` is the
    // last CC value.
    type: 'MidiInput',
    label: 'MIDI',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'note', label: 'Velocity', dataType: 'float' },
      { id: 'gate', label: 'Gate', dataType: 'bool' },
      { id: 'cc', label: 'CC', dataType: 'float' },
    ],
    // `midiSource` picks the firmware side: Web MIDI deploys as the idle
    // default (preview-only), while DIN reads the MIDI interface on the bench
    // (31250 baud through the MIDI FeatherWing's H11L1MS opto-isolator), which
    // carries the wiring (state/peripherals/midiSource.ts). The preview
    // follows the browser's Web MIDI either way.
    defaultProperties: { note: 60, cc: 1, channel: 0, midiSource: 'Web MIDI' },
  },
  {
    // Pixels from the network: DDP (Distributed Display Protocol, UDP 4048),
    // the frame feed xLights, LedFx and WLED speak. The preview reads the
    // local helper's listener; firmware listens on the board. A network
    // user like Art-Net, so it joins the Board's network and is held until
    // the workspace is trusted.
    type: 'DdpInput',
    label: 'DDP Input',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'frame', label: 'Frame', dataType: 'frame' },
      { id: 'live', label: 'Live', dataType: 'bool' },
    ],
    defaultProperties: {
      udpPort: 4048,
    },
  },
  {
    // One number from a sketch the user wrote, over ESP-NOW with no Wi-Fi
    // network (state/peripherals/espNowInput.ts). Receive only. The browser has
    // no such radio, so the preview is a slider on the node.
    type: 'EspNowInput',
    label: 'ESP-NOW Input',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'value', label: 'Value', dataType: 'float' },
      { id: 'connected', label: 'Connected', dataType: 'bool' },
    ],
    defaultProperties: {
      channel: 1, valueNumber: 1, timeoutSeconds: 5, whenLost: 'Hold last value', fallback: 0.5,
    },
  },
  {
    // The board as an MQTT light that Home Assistant adds by itself
    // (state/peripherals/homeAssistant.ts): power, brightness and an effect
    // chosen from the node's own list of names. Controls, wired into a show,
    // makes that show's patterns the effects instead: choosing one plays the
    // pattern, and Effect follows the show. The browser has no MQTT client,
    // so the preview is controls on the node. The broker's address and login
    // are kept on this machine, never in these properties.
    type: 'HomeAssistantInput',
    label: 'Home Assistant',
    category: 'input',
    inputs: [],
    outputs: [
      { id: 'on', label: 'On', dataType: 'bool' },
      { id: 'brightness', label: 'Brightness', dataType: 'float' },
      { id: 'effect', label: 'Effect', dataType: 'float' },
      { id: 'controls', label: 'Controls', dataType: 'playercontrols' },
    ],
    defaultProperties: {
      name: HOME_ASSISTANT_DEFAULT_NAME, effects: [], startOn: true, startBrightness: 1,
    },
  },
]

export const INPUT_DESCRIPTIONS: Record<string, string> = {
  DdpInput: 'A frame streamed over the network by DDP (xLights, LedFx, WLED).',
  EspNowInput: 'A 0–1 number another ESP board sends over ESP-NOW from your own sketch.',
  HomeAssistantInput: 'A Home Assistant light over MQTT: power, brightness, effects or show patterns.',
  Audio: 'Picks Microphone, Line input or Audio decoder; Source switches them live.',
  MicInput: 'I2S MEMS microphone Hardware provider selected through the Audio node.',
  LineInput: 'PCM1802 Hardware provider selected through the Audio node.',
  // hardware
  ButtonBank: 'Reads push buttons as booleans, one named output each; Add button grows another.',
  TouchButtonInput: 'Reads a capacitive touch button as a boolean.',
  TouchInput: 'The touch surface of a TFT Display, as controls.',
  IRRemoteInput: 'Reads learned handheld-remote keys as boolean events.',
  WebRemoteInput: 'A phone control page served over Wi-Fi: buttons, sliders, colours and text.',
  MotionInput: 'Reads a PIR motion sensor as a boolean.',
  DigitalSensorInput: 'Reads a switch or one-pin high/low sensor as a boolean.',
  AnalogSensorInput: 'Reads a one-pin analog sensor in its own unit.',
  PresenceInput: 'Reads a radar presence sensor: someone there, moving or still, and how far away.',
  LightInput: 'Reads relative brightness from an LDR or calibrated lux from a BH1750.',
  EnvironmentInput: 'Reads temperature, humidity and pressure from a BME280 or similar sensor.',
  TemperatureInput: 'Reads a waterproof DS18B20 probe in degrees Celsius, with a connected flag.',
  MotionVectorInput: 'Reads acceleration and rotation on three axes from an MPU-6050.',
  TouchPadInput: 'Reads twelve capacitive-touch electrodes from an MPR121.',
  KeypadInput: 'Reads a matrix keypad (up to 4x4) as the last key pressed and a pressed flag.',
  JoystickInput: 'Reads a thumb joystick: two signed axes and a push switch.',
  DistanceInput: 'Measures distance in mm with an HC-SR04 or a VL53 laser sensor.',
  PotInput: 'Reads a potentiometer as a 0–1 value.',
  EncoderInput: 'Reads a rotary encoder — running position plus its push-button.',
  DMXInput: 'DMX from Art-Net or sACN over the network, or wired DMX512 on an ESP32.',
  PowerMonitorInput: 'Measures volts, amps and watts over I2C and reports them to displays.',
  RTCInput: 'Time of day from the build stamp, a typed start, NTP, or a clock module.',
  MidiInput: 'Note velocity, gate and a CC from Web MIDI, or the bench\'s DIN jack in firmware.',
}
