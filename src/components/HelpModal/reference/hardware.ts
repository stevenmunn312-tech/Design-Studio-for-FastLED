import { example } from './example'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import type { NodeReferenceMap } from './types'

const NO_PIXELS = 'The LED preview is unchanged: this part changes the wiring plan, power checks or firmware rather than the picture.'

export const HARDWARE_REFERENCE: NodeReferenceMap = {
  I2cMultiplexer: {
    overview: [
      'I2C Multiplexer is a TCA9548A board that splits the I2C bus into eight separate channels. It is for parts that answer on one fixed address: two OLEDs, two laser distance sensors, or more sensors of one kind than their address pads allow. Each goes on a channel of its own.',
      'It has no ports of its own. A part is put on a channel in the Hardware tab: open the part, and under Pin assignments set I2C bus to the multiplexer and a channel in place of Controller bus. Its SDA and SCL then go to that channel’s pads on the multiplexer. An OLED, Environment Sensor, lux Light Sensor, laser Distance Sensor, Accel & Gyro, Touch Pad, Power Monitor, Clock Module, PWM Driver, GPIO Expander, ADC Expander and a protected Power Switch can sit on one, and so can another I2C Multiplexer.',
      'The sketch opens a part’s channel just before it talks to that part, and only one channel is open at a time. Two parts may share a channel when their addresses differ.',
      'A part on the controller bus is heard whichever channel is open. So no part behind the multiplexer may share an address with one in front of it; Checks names the pair, and the fix is to move both behind the multiplexer.',
      'For more channels, a second multiplexer can sit on a channel of the first: set its own I2C bus to that channel and strap it to another address. The sketch opens the outer channel before the inner one. Every multiplexer needs an address of its own.',
      'It runs in every build: an ordinary sketch, a show and a music player.',
    ],
    steps: [
      'Add the multiplexer from the Hardware tab, under I/O expansion. It appears there once a multiplexer part is installed from the parts library.',
      'Wire its power, GND, SDA and SCL as the Build Diagram shows; it shares SDA and SCL with any other I2C part on the controller bus.',
      'Set Address to match the board’s A0 to A2 pads, different for each multiplexer.',
      'Optionally wire its RESET pad to a spare GPIO and set RESET pin. The sketch then resets the chip before it first opens a channel, and again if the chip stops answering, so a part that holds its channel’s lines low cannot hang the bus.',
      'Open each part that should use it and set I2C bus to one of its channels. Wire that part’s SDA and SCL to the channel’s SD and SC pads.',
    ],
    outcome: 'The parts behind the multiplexer read and draw as they would on the controller bus. In the preview nothing changes.',
    example: example({
      featured: 'I2cMultiplexer',
      title: 'Two parts on one address',
      nodes: {
        mux: ['I2cMultiplexer'],
        glow: ['Plasma'],
      },
      wires: ['glow.frame > output.frame'],
      explanation: 'The I2C Multiplexer carries no wires on the canvas. A part is put on one of its channels in the Hardware tab, and its node is wired exactly as before.',
      preview: 'The {output} shows Plasma. The multiplexer changes only which bus a part is wired to.',
    }),
  },

  AdcExpander: {
    overview: [
      'ADC Expander is an ADS1115 or ADS1015 board on the I2C bus that gives the controller four more analog inputs. It is for boards short of them: an ESP8266 has one, and some of an ESP32’s stop working while Wi-Fi is on.',
      'It has no ports of its own. A part is wired to it in the Hardware tab: open the part, and under Pin assignments choose the ADC in place of Controller pin, then the input, A0 to A3. Potentiometer, Analog Sensor, an analog Light Sensor and each axis of a Joystick can sit on one. A joystick’s push switch is digital: it stays on a controller pin or goes to a GPIO Expander.',
      'The chip measures one input at a time, so the sketch reads one input each frame and never waits for it. With four inputs in use, each is read every fourth frame, which suits a knob or a slow sensor.',
      'The ADC runs from the controller’s logic rail, 3.3 V on most boards and 5 V on an Uno, unless its part says otherwise, and a potentiometer on it takes the same rail. A reading is a level of that rail, the same 0 to 1 the controller’s own analog pin would give, so a sensor’s calibration still holds.',
      'Checks warns when a sensor on the ADC can output more than its rail, when the ADC board runs from another rail than the controller’s I2C lines, and when a joystick’s two axes are read against different rails.',
      'It runs in every build: an ordinary sketch, a show and a music player.',
    ],
    steps: [
      'Add the ADC from the Hardware tab, under I/O expansion. It appears there once an ADC part is installed from the parts library.',
      'Wire VDD to the rail the Build Diagram shows, then GND, SDA and SCL; it shares SDA and SCL with any other I2C part.',
      'Set Address to match the board’s ADDR pad, different for each ADC.',
      'Open each part that should use it and move its pin from Controller pin to the ADC.',
    ],
    outcome: 'The parts on the ADC read as they would on controller pins. In the preview they are the same sliders as ever.',
    example: example({
      featured: 'AdcExpander',
      title: 'More analog inputs for knobs',
      nodes: {
        adc: ['AdcExpander'],
        glow: ['Plasma'],
      },
      wires: ['glow.frame > output.frame'],
      explanation: 'The ADC Expander carries no wires on the canvas. A knob or an analog sensor is moved onto one of its inputs in the Hardware tab, and its node is wired exactly as before.',
      preview: 'The {output} shows Plasma. The ADC changes only which pin a part is wired to.',
    }),
  },

  GpioExpander: {
    overview: [
      'GPIO Expander is an MCP23017 or PCF8574 board on the I2C bus that gives the controller more digital pins: sixteen or eight for two wires, and more again with a second board on another address.',
      'It has no ports of its own. A part is wired to it in the Hardware tab: open the part, and under Pin assignments choose the expander in place of Controller pin, then the pin. Button, Digital Sensor, Motion Sensor, a Touch Button module and Relay Module can sit on one; each button row chooses its own pin. So can the push switch of a Rotary Encoder or a Joystick. Anything timed stays on the controller: LED data, PWM, an encoder’s two turn lines, an ultrasonic echo, an IR receiver. So does a bare touch pad. A Keypad can sit on one as well, with every row and column on the same expander; on an MCP23017 keep them off GPA7 and GPB7.',
      'The sketch reads every expander input once a frame and writes its outputs once a frame, so a part on an expander reacts a frame later than one on a controller pin. That suits switches, sensors and relays.',
      'The two chips differ. An MCP23017 has a pull-up the sketch turns on for each input that asks for one, and drives its outputs both ways; its GPA7 and GPB7 are outputs only. A PCF8574 holds every pin high through a weak pull-up and only pulls a pin low, so it suits active-low relay modules and switches to ground, and cannot drive an input that needs a firm high.',
      'It runs in every build. A show and a music player read its inputs; only an ordinary sketch drives a relay through it.',
    ],
    steps: [
      'Add the expander from the Hardware tab, under I/O expansion. It appears there once an expander part is installed from the parts library.',
      'Wire VCC, GND, SDA and SCL as the Build Diagram shows; it shares SDA and SCL with any other I2C part.',
      'Set Address to match the board’s address pads, different for each expander.',
      'Open each part that should use it and move its pin from Controller pin to the expander.',
    ],
    outcome: 'The parts on the expander work as they would on controller pins. In the preview they are the same toggles and switches as ever.',
    example: example({
      featured: 'GpioExpander',
      title: 'More pins for a sensor and a relay',
      nodes: {
        expander: ['GpioExpander'],
        glow: ['Breathe'],
      },
      wires: ['glow.frame > output.frame'],
      explanation: 'The GPIO Expander carries no wires on the canvas. A sensor or a relay is moved onto one of its pins in the Hardware tab, and its node is wired exactly as before.',
      preview: 'The {output} shows Breathe. The expander changes only which pin a part is wired to.',
    }),
  },

  RtcModule: {
    overview: [
      'Clock Module is a battery-backed real-time clock on the board’s I2C bus. The bundled one is a DS3231. It keeps the date and time through a power cut, so a schedule or a clock face is right the moment the board starts, with no network.',
      'It has no outputs of its own: a Clock node set to the Clock module time source reads it, the way the Audio node reads a microphone, so the time of day is read in one place. Every Clock on the board set to Clock module shares the one module.',
      'Other clock modules from the parts library work in place of the DS3231: a DS1307, a PCF8523 or a PCF8563. The sketch reads whichever chip the module carries, and a PCF8523 left in 12-hour mode by other software still reads the right time. A DS1307 needs 5 V: on a 3.3 V board such as an ESP32, Checks warns that the module’s pull-ups lift SDA and SCL to 5 V.',
    ],
    steps: [
      'Add a DS3231 from the Hardware tab, under Inputs, in Clocks. If the graph has no Clock yet, one set to Clock module comes with it.',
      'Wire 3V3, GND, SDA and SCL to the pins the Build Diagram shows; it shares SDA and SCL with any other I2C part.',
      'Choose the Clock’s time zone, upload, then use Set from computer on the Clock to write the date and time to the module once. The module keeps UTC, and the Clock shows it in its zone, daylight saving included.',
    ],
    outcome: 'The clock keeps time through a power cut. In the preview the browser clock stands in for the module.',
    example: example({
      featured: 'RtcModule',
      title: 'A clock that survives a power cut',
      nodes: {
        ds3231: ['RtcModule'],
        clock: ['RTCInput', { timeSource: 'DS3231' }],
        daylight: ['Expression', { formula: '1800 + 4700*(0.5 - 0.5*cos(a/86400*2*PI))' }],
        white: ['ColorTemperature'],
        fill: ['SolidColor'],
      },
      wires: ['clock.secondsOfDay > daylight.a', 'daylight.result > white.kelvin', 'white.color > fill.color'],
      explanation: 'The Clock Module carries no wires: the Clock set to Clock module reads it. Expression turns the seconds since midnight into a colour temperature, warm at night and daylight-cool at noon, and the time is still right after the power has been off.',
      preview: 'The {output} is filled with the white for the current time. The preview reads the browser clock in place of the module.',
    }),
  },

  DmxTransceiver: {
    overview: [
      'DMX Transceiver is the MAX485 RS-485 board a wired DMX512 line arrives through, from the XLR cable of a lighting desk.',
      'The same board sends DMX512 instead when the graph has DMX Fixture nodes: it then drives the line to your lights and cannot read a desk as well.',
      'It has no outputs of its own: a DMX / Art-Net node set to DMX512 reads it, the way a Clock reads its DS3231, so the universe arrives in one place. Studio gives it three free pins and a UART no other part on the board reads, so there is no port to pick.',
      'The board runs on 5 V, so on a 3.3 V controller such as an ESP32 its RO pad reaches the controller through a 1 kΩ / 2 kΩ divider; a 5 V controller such as an Uno takes RO directly. RE is bridged to DE so one pin holds it listening.',
    ],
    steps: [
      'Add the MAX485 DMX transceiver from the Hardware tab, under Inputs, in DMX and MIDI. If the graph has no DMX node yet, one set to DMX512 comes with it.',
      'Wire RO, DI and DE as the Build Diagram shows, with the divider on RO where it shows one and the RE–DE jumper, and the XLR cable to A, B and GND.',
      'Keep the fitted 120 Ω terminator only if this is the last device on the DMX line.',
    ],
    outcome: 'The board reads the desk’s universe over the cable. The preview cannot read the wire, so a DMX512 node opens no listener there.',
    example: example({
      featured: 'DmxTransceiver',
      title: 'A desk fader on a cable',
      nodes: {
        max485: ['DmxTransceiver'],
        dmx: ['DMXInput', { inputMode: 'DMX512', universe: 1 }],
        fader: ['DMXChannel', { channel: 5 }],
        fire: ['Fire'],
        level: ['BrightnessMod'],
      },
      wires: ['dmx.dmx > fader.dmx', 'fire.frame > level.frame', 'fader.value > level.brightness'],
      explanation: 'The DMX Transceiver carries no wires: the DMX / Art-Net node set to DMX512 reads it. Channel 5 of the desk’s universe, picked out by DMX Channel, fades a fire up and down through Brightness.',
      preview: 'The preview cannot read a DMX512 line, so channel 5 reads 0 and the {output} is dark. To try the graph here, set the DMX node to Art-Net and send universe 1 from an app, then set it back to DMX512 before uploading. The board reads the same channel off the cable.',
    }),
  },

  MidiInterface: {
    overview: [
      'MIDI Interface is Adafruit’s MIDI FeatherWing: two DIN-5 sockets and an H11L1MS optocoupler that keeps a keyboard’s cable isolated from the board.',
      'It has no outputs of its own: every MIDI node set to DIN reads it, through one shared reader, so several nodes can watch different keys on the one jack. Studio gives it a free RX pin and a UART no other part on the board reads.',
      'Only 3.3V, GND and MIDI_RX are wired. The optocoupler pulls MIDI_RX up to the wing’s own 3.3 V, so it needs no divider.',
    ],
    steps: [
      'Add the MIDI FeatherWing from the Hardware tab, under Inputs, in DMX and MIDI. If the graph has no MIDI node yet, one set to DIN comes with it.',
      'Wire 3.3V, GND and MIDI_RX as the Build Diagram shows.',
      'Plug the keyboard’s MIDI OUT into the left socket, MIDI IN.',
    ],
    outcome: 'A keyboard plays the finished build with no computer. In the preview the MIDI nodes still read Web MIDI and their own pads.',
    example: example({
      featured: 'MidiInterface',
      title: 'Strike sparks from a keyboard',
      nodes: {
        wing: ['MidiInterface'],
        keys: ['MidiInput', { midiSource: 'DIN (UART)', note: 48, cc: 74 }],
        sparks: ['Lightning', { color: '#ffd27a' }],
      },
      wires: ['keys.gate > sparks.trigger', 'keys.note > sparks.intensity'],
      explanation: 'The MIDI Interface carries no wires: the MIDI node set to DIN reads the jack through it. Each press of the C below middle C strikes a warm spark, and how hard it is played sets how bright the spark flashes.',
      preview: 'The {output} is dark until a key is played. Press the MIDI node’s Play note pad, or a key on a Web MIDI controller, to strike a spark.',
    }),
  },

  EthernetModule: {
    overview: [
      'Ethernet adds a W5500 wired network module, so the board reaches the network over an RJ45 cable instead of Wi-Fi. Every network node uses it when it is on the bench: Art-Net and sACN, DDP, the Web Remote, Home Assistant, NTP clock sync, Frame Stream, internet radio and wireless updates.',
      'A cable is steadier than Wi-Fi for a lighting rig. The module talks to the board over SPI, using its own chip-select, interrupt and reset lines.',
    ],
    steps: [
      'Add Ethernet from the Hardware tab.',
      'Wire SCLK, MOSI, MISO, SCNn, INTn and RSTn to the pins shown, plus power and ground as the Build Diagram shows.',
      'Plug in a network cable. Network nodes such as DMX / Art-Net use it automatically.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'EthernetModule',
      title: 'Receive Art-Net over a cable',
      nodes: {
        ethernet: ['EthernetModule'],
        dmx: ['DMXInput', { inputMode: 'Art-Net', universe: 0, udpPort: 6454 }],
        channel: ['DMXChannel', { channel: 1 }],
        base: ['Pacifica', { palette: 'ocean' }],
        level: ['BrightnessMod'],
      },
      wires: ['dmx.dmx > channel.dmx', 'base.frame > level.frame', 'channel.value > level.brightness'],
      explanation: 'Ethernet carries no wires: with the W5500 on the bench, the flashed sketch reaches the lighting network over its cable instead of Wi-Fi. The DMX / Art-Net node is unchanged, and channel 1 still fades Pacifica through Brightness.',
      preview: 'The {output} is the same as with Wi-Fi: send universe 0, channel 1 to fade Pacifica up from black.',
    }),
  },

  PowerSupply: {
    overview: [
      'Power Supply is the supply you already have. Enter the voltage and rated current printed on its label; the wattage follows, and any supply can be entered this way.',
      'Or pick an exact supply from the shelf, such as the Mean Well LRS-350-5 or LRS-350-12. Its voltage and rated current then come from the datasheet, and the Build Diagram draws its own terminal block with the mains wiring and what to set before it is first plugged in.',
      'Add one for each physical supply. With more than one, each LED output has a Powered by setting that names the supply its power wires go to, and the Build Diagram plans each supply as its own zone. With several boards, a supply on one board can feed LED outputs on another.',
      'The voltage must match the LEDs it feeds: a 12 V supply on a 5 V strip is a blocker in the Build Diagram.',
      'The wiring and fuses are sized to the supply: no more current than its rating can flow, so a 5 A supply on LEDs that want 15 A at full white is wired for 5 A. Tick Enable global power cap on the Board node so bright scenes stay inside it; it starts at 85% of the supply less the controller, or at the full-white draw if the supply covers that.',
    ],
    steps: [
      'Add the supply from the Hardware tab, under Power.',
      'Type the volts and rated amps from its label, or take an exact supply from the shelf instead.',
      'With several supplies, choose each LED output’s supply under Powered by.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'PowerSupply',
      title: 'Plan the LEDs on the supply you own',
      nodes: {
        supply: ['PowerSupply', { voltage: 5, ratedCurrentA: 10 }],
        pattern: ['Juggle'],
      },
      explanation: 'Power Supply carries no wires and adds no firmware. It records a 5 V 10 A supply, and the Build Diagram draws the LED power zone on it and sizes the wiring to it.',
      preview: 'The {output} is unchanged. Open the Build Diagram to see the zone named for your supply.',
      workflow: true,
    }),
  },

  PowerConverter: {
    overview: [
      'DC-DC Converter steps a DC supply down: to 5 V for the controller, through its 5 V pin in place of USB, or to the voltage an LED power zone needs, 5 V or 12 V. The input range, output and current of each module are listed under Parts for this node.',
      'A converter that can do either job, such as the single-cell boost, has a Feeds setting that chooses the LED rail or the controller.',
      'Source V must sit inside the module’s input range and above its output by the dropout. The Build Diagram draws the converter with its input and output protection and checks it against the load.',
      'When the bench already says what feeds it, the converter takes that instead of a typed value: a Battery Pack is its source, and so is a single USB-C PD trigger, at the voltage the trigger requests. Its settings then show the source rather than asking for it.',
    ],
    steps: [
      'Add the converter from the Hardware tab and choose the module.',
      'Set Source V to the voltage of the supply feeding it, unless a Battery Pack or a PD trigger on the bench already supplies it.',
      'Wire it as the Build Diagram shows, with the fuse and wire sizes it gives.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'PowerConverter',
      title: 'Power the controller from 12 V',
      nodes: {
        converter: ['PowerConverter', { partId: 'lm2596-buck-module', sourceVoltage: 12 }],
        pattern: ['Juggle'],
      },
      explanation: 'DC-DC Converter carries no wires. The LM2596 option powers the controller through its 5 V pin in place of USB; the pattern and the LED output are unchanged.',
      preview: 'The {output} is unchanged. Open the Build Diagram to see the converter under the board.',
      workflow: true,
    }),
  },

  BatteryPack: {
    overview: [
      'Battery Pack defines a lithium pack from an exact cell and how many are wired in series and in parallel. Series sets the voltage; parallel strings add capacity and current.',
      'The Build Diagram uses it to work out the pack’s voltage window, current, fuse and runtime, and sizes every converter at the pack’s lowest protected voltage. Protection, balancing and charging come from Pack Electronics boards, which must match the series count.',
    ],
    steps: [
      'Add the pack from the Hardware tab, choose the cell, and set series and parallel counts.',
      'Add Pack Electronics for protection, balancing and charging, and a converter for the 5 V rail.',
      'Check the Build Diagram’s battery rules before building.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'BatteryPack',
      title: 'Plan a protected 4S LED supply',
      nodes: {
        pack: ['BatteryPack', { partId: 'samsung-inr18650-35e', series: 4, parallel: 2 }],
        bms: ['BatteryModule', { partId: 'hx-4s-f30a-bms-balance' }],
        charger: ['BatteryModule', { partId: 'ip2368-100w-bidirectional-charger' }],
        converter: ['PowerConverter', { partId: 'dgxby-20a-5v-buck-converter' }],
        pattern: ['Juggle'],
      },
      explanation: 'Battery Pack combines eight 18650 cells as 4S2P. Two Pack Electronics boards add protection with balancing and charging, and a converter makes the 5 V LED rail. Battery parts add no firmware.',
      preview: 'The {output} is unchanged. Open the Build Diagram to see the voltage window, pack current, fuse and runtime.',
      workflow: true,
    }),
  },

  BatteryModule: {
    overview: [
      'Pack Electronics is one physical board that does one or more jobs for a battery pack: protection, cell balancing, charging, or an integrated 5 V output.',
      'Choose the exact board on the bench; its functions and terminals come with it. A board that already does a job means you must not add a second board for it.',
      'A board that both protects and charges has a Use setting. Charging only wires it as the charger beside a protection board with a higher rating, and leaves its own output pads unconnected.',
    ],
    steps: [
      'Add the board from the Hardware tab and choose the exact module.',
      'Make sure its series count matches the Battery Pack.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'BatteryModule',
      title: 'One board for several pack jobs',
      nodes: {
        pack: ['BatteryPack', { partId: 'samsung-inr18650-35e', series: 1, parallel: 1 }],
        module: ['BatteryModule', { partId: 'ip5305t-1s-power-module' }],
        pattern: ['Juggle'],
      },
      explanation: 'This Pack Electronics board, an IP5305T module, protects and charges a single-cell pack and makes the 5 V rail, so those jobs must not be repeated by other boards.',
      preview: 'The {output} is unchanged. The Build Diagram reads every function and terminal from the chosen board.',
      workflow: true,
    }),
  },

  Contactor: {
    overview: [
      'Contactor switches the mains feed of a bank of power supplies, so a large installation can turn its supplies off when the show is off. It carries no signal: a relay channel or a Power Switch channel switches its 24 V coil, and that channel\'s graph signal is what turns the bank on.',
      'Each supply names the contactor under Switched by. The Build Diagram then adds up the bank\'s input current and switch-on surge from the supplies\' datasheets, checks them against the contactor and the breaker you declare, and lists the coil supply. It labels the mains terminals but draws no mains wiring: that is for a licensed electrician.',
      'A Relay Module channel can switch a bank the same way. The Carlo Gavazzi RAM1A23D25 solid-state relay is the panel-mount option, driven straight from a GPIO.',
    ],
    steps: [
      'Add the contactor from the Hardware tab, then choose the relay or Power Switch channel that drives it under Coil driven by.',
      'On each supply it feeds, choose the contactor under Switched by.',
      'Enter the mains voltage and the breaker that feeds the contactor, then read the bank\'s figures in the Build Diagram.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'Contactor',
      title: 'A button switches a bank of supplies',
      nodes: {
        button: ['ButtonBank', { buttons: singleButtonRow(4) }],
        power: ['Trigger', { triggerOp: 'toggle', initialState: true }],
        relay: ['RelayOutput', { in1Pin: 5 }],
        contactor: ['Contactor', { partId: 'finder-22-44-0-024-4310' }],
        glow: ['Pride2015', { speed: 0.35 }],
      },
      wires: [`button.${FIRST_BUTTON_HANDLE} > power.trigger`, 'power.out > relay.channel1', 'power.out > output.enabled', 'glow.frame > output.frame'],
      explanation: 'The button toggles relay channel 1, which switches the Contactor\'s coil. Choose that channel under Coil driven by on the Contactor, and the Contactor under Switched by on each supply it feeds. The Contactor adds no firmware: the relay channel is its switch.',
      preview: 'The {output} shows Pride 2015 while the bank is on. Press the Button node to switch the LEDs and the relay off together.',
      workflow: true,
    }),
  },

  PdTriggerSource: {
    overview: [
      'USB-C PD Trigger asks a USB-C Power Delivery charger for a fixed voltage — 5, 9, 12, 15 or 20 V — so an ordinary laptop or phone charger can power a converter or a 12 V load.',
      'The voltage is set on the board itself with its button or solder pads. Set the same value here; the converter it feeds takes it as its source voltage, so it is entered once.',
    ],
    steps: [
      'Add the trigger from the Hardware tab and set the requested voltage to match the board.',
    ],
    outcome: NO_PIXELS,
    example: example({
      featured: 'PdTriggerSource',
      title: 'Feed a converter from a USB-C charger',
      nodes: {
        trigger: ['PdTriggerSource', { partId: 'zy12pdn-usb-c-pd-trigger', requestedVoltage: '12' }],
        converter: ['PowerConverter', { partId: 'lm2596-buck-module', sourceVoltage: 12 }],
        pattern: ['Juggle'],
      },
      explanation: 'USB-C PD Trigger records the 12 V the ZY12PDN asks the charger for, and the converter takes that as its source voltage. The Build Diagram plans both from the one figure. It adds no firmware.',
      preview: 'The {output} is unchanged. On the Hardware tab, the converter shows its source as 12 V from the USB-C PD trigger. Change the trigger’s Requested V and the converter follows.',
      workflow: true,
    }),
  },
}
