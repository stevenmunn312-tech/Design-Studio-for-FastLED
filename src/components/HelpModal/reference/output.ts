import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../../state/player/buttonBank'
import { example, MATRIX, RING, STRIP } from './example'
import type { NodeReferenceMap } from './types'

const DISPLAY_IN = 'One Display wire from the source the screen reports on. The source decides what it shows.'

export const OUTPUT_REFERENCE: NodeReferenceMap = {
  Board: {
    overview: [
      'Board names the exact controller the build is for — not just the chip, but the board in your hand, with its header layout, its pins and what it supports. Choose it from the Hardware shelf.',
      'Pin advice, the Build Diagram, upload settings and feature checks all read it. Its settings are build-wide: the master brightness every output is scaled by, the frame rate the sketch runs at, a power cap, PSRAM and serial options, and telemetry for bench testing.',
      'Wireless updates, in its Network settings, lets an ESP32 or ESP8266 take later uploads over your own network. Turn it on, upload once over USB, then choose “Over the network” as the port. The program is sent unencrypted with the Wi-Fi password inside it, so use it only on a network you trust.',
      'Board carries no wires. There is one per build.',
    ],
    steps: [
      'Open the Hardware tab and choose your exact board from the shelf.',
      'Set the master brightness and frame rate. Add the Power Supply you have from the Hardware tab; the Board then says how bright it lets the LEDs run. With no supply entered, it shows the supply to buy for every LED at full white.',
      'Turn on the power cap when your supply is smaller than full white needs. It starts at 85% of the supply, less what the controller draws, and FastLED dims only the brightest scenes to stay inside it. If the cap is so low that every LED would stay off, Checks says so and offers a cap that lights them.',
    ],
    propertyNote: 'The power cap dims the LEDs on the board itself; the live preview is not dimmed. PSRAM and serial options are usually best left on Auto.',
    outcome: 'Board changes pin checks, the Build Diagram and the upload, not the pixels.',
    example: example({
      featured: 'Board',
      title: 'Name the controller the patch is built for',
      nodes: {
        board: ['Board'],
        pattern: ['Pride2015', { speed: 0.4 }],
      },
      explanation: 'Board sits on the bench with no wires: it says which controller the rest of the graph is built for. Choosing it is what makes pin advice match the header in your hand and what the Build Diagram draws.',
      preview: 'The {output} shows Pride 2015 unchanged; Board affects the build rather than the picture.',
      workflow: true,
    }),
  },

  MatrixOutput: {
    overview: [
      'The LED output is where a graph becomes light. Its form — a string, a matrix, a ring, a corkscrew, or a HUB75 panel — is chosen on the bench, and the node retitles itself to match: LED String, LED Matrix, LED Ring.',
      'It holds everything about the physical LEDs: chipset, colour order, strip voltage (a WS2811, WS2814, WS2818 or UCS strip is sold for more than one), data pin (and clock pin and data rate for APA102, SK9822, HD107, HD108 and WS2801), size and layout (serpentine rows, the corner the first LED sits in and which way the first run goes, tiled panels, custom maps, positioned strings), colour correction, white point and an RGBW strip’s white LED. Its frame is what the preview shows and what the sketch sends.',
      'It also takes live controls: Enabled for a blackout, Brightness as its own dimmer on top of the Board’s master level, and a Controls bundle or step buttons from a panel or remote. Its Display output reports its state to a screen.',
      'Gamma, under Rendering, corrects everything the output sends so mid-tones look right on the LEDs: 1 is off and 2.2 to 2.8 suits most strips. It replaces a Gamma node at the end of the graph, so use one or the other. It runs before the dimmers, as that node did, and a HUB75 panel has none because its driver applies its own curve.',
      'An SK6812 RGBW strip has a fourth, white LED in each pixel (warm, neutral or cool, as sold). Graphs stay in red, green and blue; the strip lights white from the grey part of each colour, so a white or pastel colour uses the white LED and a saturated one does not. White LED, under Rendering, chooses how: Exact colours keeps every colour true and lights pure white on the white LED alone, Boosted white and Brightest trade colour for more light, and RGB only leaves it dark. For a warm-white glow and nothing else, choose White only: just the white LED lights, at each pixel’s brightness, whatever the colour, so any pattern or a Solid Color node drives it and the preview shows it in black and white.',
    ],
    steps: [
      'Add the LED output from the Hardware tab and choose its form, chipset and size.',
      'Wire the data pin, the clock pin on a clocked strip, power and ground as the Build Diagram shows. It does not plan WS2801 or HD108 wiring. Enter the supply you have as a Power Supply, so the wiring and the Board’s power cap follow it.',
      'Wire the frame you want to see into Frame.',
    ],
    inputs: {
      frame: 'The picture to show.',
      controls: 'A Controls bundle: blackout toggle and brightness from Player Controls or a touch screen. For one or two buttons, wire them straight to the output’s Toggle blackout and Brightness Up/Down inputs; for a whole panel, use Player Controls.',
    },
    outputs: {
      display: 'This output’s name, on/blackout state and level, for a 7-Segment Display, OLED Display or TFT Display.',
    },
    propertyNote: 'Only the fields for the chosen form and layout are used. An LED matrix is described by three settings: Start corner is the corner the first LED sits in, seen from the front; First run is Horizontal when the LEDs fill a row before moving on and Vertical when they fill a column; Serpentine is on when each run comes back the other way. A panel wired back and forth from the bottom-left in rows is Serpentine on, Bottom-left, Horizontal. With tiled panels the three describe each panel before it is turned, and a custom map ignores them. The Build Diagram rings LED 0 on the matrix and draws the first run from it; run the Wiring Test to confirm on the real panel. Correction, white point and the RGBW white LED (apart from White only) change the LEDs, not the preview. A HUB75 chain of two or more panels is assumed to start top-left and run down each column (zig-zag when Serpentine is on); that order comes from the driver library’s documentation and has not been checked on real multi-panel hardware, so confirm it against the first frame.',
    example: example({
      featured: 'MatrixOutput',
      title: 'A finished build with a dimmer and a blackout button',
      nodes: {
        sea: ['Pacifica', { palette: 'ocean' }],
        dimmer: ['PotInput'],
        blackout: ['ButtonBank', { buttons: singleButtonRow(4) }],
        output: ['MatrixOutput', MATRIX(16, 16)],
      },
      wires: ['sea.frame > output.frame', 'dimmer.value > output.brightness', `blackout.${FIRST_BUTTON_HANDLE} > output.ledToggle`],
      explanation: 'The LED Matrix takes Pacifica on its Frame input and two controls of its own: a Potentiometer as its dimmer and a Button that toggles blackout with each press. No extra nodes are needed for either.',
      preview: 'The {output} shows Pacifica at half brightness. Turn the knob to dim it, and press the Button node to black it out and back.',
    }),
  },

  StereoVuMeter: {
    overview: [
      'Stereo VU Meter drives two separate addressable strings as left and right level rails — the classic hi-fi meter — from one Audio wire. It is its own fixture, beside the main LED output rather than part of its frame.',
      'Twelve looks are built in, from the classic ladder and peak caps to comets, centre bursts and beat sparks. It can hold one, cycle on a timer or on beats, or shuffle. Gain, noise gate, response curve, attack, release and peak hold shape how the bars move.',
      'Mono sources move both rails together; a stereo source such as Line In or the decoder moves them independently. The rails share the Board’s power cap with the LED outputs, and the Build Diagram sizes their supply for full white.',
      'Each rail has its own length, so a 40-LED left and a 32-LED right each fill at their own resolution. Clocked chipsets (APA102, SK9822, HD107, HD108, WS2801) take a clock pin per rail beside its data pin. A board can carry several fixtures, each showing the same music on its own pair of rails.',
      'The meter also works in a Music-synced SD Show. With an amplifier on the Hardware tab, an Audio node set to Audio Decoder meters the show’s songs from the card. Adding a meter to a show with no Audio node adds that node and wires it for you.',
    ],
    steps: [
      'Add the Stereo VU Meter from the Hardware tab and wire each rail’s data pin — and its clock pin on a clocked chipset.',
      'Choose which LED output it flanks, if any, so the preview draws the rails beside it.',
      'Wire an Audio node into it.',
    ],
    inputs: {
      audio: 'The sound to meter, from an Audio node.',
      paletteIn: 'Optional. A palette for the rails, used in place of the Palette setting.',
      enabled: 'Optional. True lights the rails and false blacks them out, in place of the Enabled setting. Wire a Toggle here to switch the meter from a button.',
      brightness: 'Optional. The level of both rails, 0 to 1, in place of the Brightness setting.',
    },
    example: example({
      featured: 'StereoVuMeter',
      title: 'Level rails flanking a spectrum display',
      nodes: {
        line: ['LineInput'],
        rails: ['StereoVuMeter', { visualizationMode: 'Peak Cap', visualizationPolicy: 'Manual', palette: 'synthwave' }],
        bars: ['SpectrumVisualizer', { style: 'Bars', palette: 'synthwave' }],
      },
      wires: ['line.audio > rails.audio', 'line.audio > bars.audio'],
      explanation: 'One line-input Audio node drives both the main LED Matrix, through Spectrum Visualizer, and the Stereo VU Meter, whose left and right rails show each channel with a falling peak cap.',
      preview: 'Play a stereo track into the line input. The {output} shows spectrum bars, and the separate VU Meter node shows its two rails bouncing with each channel.',
    }),
  },

  RelayOutput: {
    overview: [
      'Relay Module switches mains or other separate loads — a lamp, a pump, a motor — through one to eight relays, each driven by a true/false signal.',
      'Common relay boards are active-low; the sketch handles that and holds every relay off from power-up until its pin is set up, so nothing clicks on during boot. Choose the exact board on the bench.',
      'Mains wiring is dangerous. Use an enclosed, rated relay module and keep mains away from the low-voltage side.',
    ],
    steps: [
      'Add the relay board from the Hardware tab and choose how many channels it has.',
      'Wire VCC, GND and each IN pin to the GPIOs shown.',
      'Wire a true/false signal into each channel you use.',
    ],
    inputs: {
      channel1: 'True energises relay 1.',
    },
    example: example({
      featured: 'RelayOutput',
      title: 'One button for the LEDs and the lamp',
      nodes: {
        button: ['ButtonBank', { buttons: singleButtonRow(4) }],
        power: ['Trigger', { triggerOp: 'toggle', initialState: true }],
        relay: ['RelayOutput', { in1Pin: 5 }],
        glow: ['Pride2015', { speed: 0.35 }],
      },
      wires: [`button.${FIRST_BUTTON_HANDLE} > power.trigger`, 'power.out > relay.channel1', 'power.out > output.enabled', 'glow.frame > output.frame'],
      explanation: 'A Trigger set to Toggle turns each press of the Button into on or off. The same state switches channel 1 of the Relay Module — and the lamp plugged into it — and the LED output’s Enabled input, so one button turns the whole display on and off together.',
      preview: 'The {output} shows Pride 2015 with the relay on. Press the Button node to switch both off, and again to switch both on.',
    }),
  },

  PowerSwitchOutput: {
    overview: [
      'Power Switch turns DC loads on and off, or dims them, through MOSFET channels: 12 V lamps, plain LED tape, fans, valves. On switches a channel and Level dims it with PWM.',
      'Choose the board on the bench: its channel count, load supply range and current rating come with it, and are listed under Parts for this node. Motors and coils need a flyback diode where the board has none.',
      'On a four-channel board, set Load to RGB strip to drive an ordinary non-addressable RGB strip from one colour. Channels 1 to 3 (A to C on the Mosfetti) become its red, green and blue, and the node trades their ports for On, Color and Brightness; channel 4 stays a load of its own, such as a white strip. The strip runs at the board’s own PWM rate, and its colour is the same bytes the LED output shows, so one colour wired to both matches. Use a strip with a shared + lead (common anode), which is nearly all of them.',
      'Under LED strips in the Hardware inspector, add each strip from the parts library and enter its length, and the Build Diagram checks the strips\' voltage and current against the board and tells you the supply, fuse and wire they need. The strips fill the channels in order: a colour strip comes first and sets Load to RGB strip for you, and a white strip takes the next channel. The sketch is the same either way.',
      'The strips on one board share its load supply, so they need one voltage. They have their own supply unless you choose a supply on the bench under Strips powered by. Then the Build Diagram checks them against that supply, and the LEDs’ power cap leaves room for them on it.',
      'The sketch holds every channel off until setup has configured its pin, so nothing pulses on at boot.',
      'The MikroE eFuse 5 Click is a protected switch instead: one high-side channel for a 4.5–58 V DC rail, with a soft start and a current limit you set in amps, which the sketch writes to the board before the output can turn on. It cannot dim, so it has no Level. It adds two outputs, Fault (true while the eFuse reports an overload, overheating or low input) and Power Good (true while its output is fully on). The browser cannot overload anything, so in the preview Fault stays false and Power Good follows On; on the board both come from its FLT and PGD lines. Its limit is a range rather than an exact figure, because its rheostat is only accurate to about 30%; the Build Diagram and Checks compare the load you enter with that range. It needs a 3.3 V board.',
    ],
    steps: [
      'Add the MOSFET board from the Hardware tab.',
      'Wire each signal pin to the GPIO shown. Wire the load between its supply and the board’s output, and follow the Build Diagram for grounds.',
      'For the eFuse 5 Click, wire EN, FLT and PGD to their GPIOs, SDA and SCL to the board’s I2C pins, and 3V3 and GND to the controller. Put the supply on VIN and its ground, and the load across VOUT and the GND beside it. Set the load rail, the load current and the current limit on the part.',
      'For an RGB strip, set Load to RGB strip. Wire the strip’s + lead to the load supply’s + and its R, G and B leads to channels 1 to 3; the Build Diagram names the terminals. Then wire a colour into Color, or pick one and wire On.',
    ],
    inputs: {
      on: 'True turns channel 1 on, or the whole strip when Load is RGB strip.',
    },
    propertyNote: 'Nothing wired keeps a load off. With On unwired, a wire into Level runs a channel by itself, and a wire into Color or Brightness runs the strip. A field alone never turns a load on.',
    example: example({
      featured: 'PowerSwitchOutput',
      title: 'A 12 V RGB cove light that follows the matrix',
      nodes: {
        hue: ['HueCycle', { rate: 0.05 }],
        knob: ['PotInput'],
        cove: ['PowerSwitchOutput', {
          partId: 'yynmos-4-lr7843-mosfet-module', loadType: 'rgb',
          signalPin: 32, signal2Pin: 33, signal3Pin: 27, signal4Pin: 13,
        }],
        fill: ['SolidColor'],
      },
      wires: ['hue.color > cove.color', 'knob.value > cove.level4', 'hue.color > fill.color'],
      explanation: 'Power Switch on a YYNMOS-4 with Load set to RGB strip drives a plain 12 V RGB cove light on channels 1 to 3 from the same Hue Cycle colour that fills the LED matrix through Solid Color, so the room and the panel cycle in step. Channel 4 stays its own: the Potentiometer dims a white strip on it.',
      preview: 'The {output} slowly cycles through the rainbow. The Power Switch node’s Strip swatch shows the colour the cove light gets, and its 4 bar follows the knob.',
    }),
  },

  PwmDriverOutput: {
    overview: [
      'PWM Driver sets sixteen PWM levels from one PCA9685 chip over I2C — for single-colour LEDs, dimmable lamps through MOSFETs, or hobby servos.',
      'Wire a 0–1 level into any channel: 0 is off, 1 fully on. Only wired channels are written, and the chip keeps each waveform running between updates. Every channel shares one frequency: about 1000 Hz for LEDs, about 50 Hz for servos.',
      'Give each PCA9685 on the bus its own address with the A0–A5 jumpers.',
      'To dim plain LED strips, add each under LED strips in the Hardware inspector with its length and the channel its first lead takes; its other leads take the channels after it, and no two strips may share a channel. The chip’s outputs are logic level, so the Build Diagram names a MOSFET for each lead, checks the leads fit the channels, and sizes each strip’s supply, fuse and wire. Each strip’s Powered by puts it on a bench supply instead of its own. The sketch is unchanged: wire a level into each lead’s channel.',
    ],
    steps: [
      'Add the PCA9685 board from the Hardware tab.',
      'Wire VCC, GND, SDA and SCL to the controller, and V+ to the supply for the loads.',
      'For a strip, wire each lead through the MOSFET the Build Diagram names, gate to its channel’s output.',
    ],
    example: example({
      featured: 'PwmDriverOutput',
      title: 'Two lamps breathing out of step',
      nodes: {
        first: ['Wave', { frequency: 0.2, amplitude: 1, unipolar: true }],
        second: ['Wave', { frequency: 0.2, amplitude: 1, unipolar: true, phase: 0.5 }],
        driver: ['PwmDriverOutput', { i2cAddress: '0x40', pwmHz: 1000 }],
        glow: ['Breathe', { bpm: 12, palette: 'amethyst', minLevel: 0.3 }],
      },
      wires: ['first.result > driver.channel0', 'second.result > driver.channel1'],
      explanation: 'Two Waves half a cycle apart drive PWM Driver channels 0 and 1, so two lamps on the PCA9685 breathe in turn — one brightening as the other fades. The matrix breathes along with them.',
      preview: 'The {output} breathes in violet. The browser makes no PWM; on the board, channels 0 and 1 swell alternately.',
    }),
  },

  DarlingtonDriverOutput: {
    overview: [
      'Darlington Driver switches up to eight loads to ground through a ULN2803A — relays, solenoids, small lamps, buzzers — each from a true/false signal.',
      'A true channel pulls its output to ground, so wire each load between its own supply and the output, and join the load supply’s ground to the controller’s. The array only sinks current and has built-in flyback diodes for inductive loads.',
      'The sketch holds every input low through reset and setup so no load pulses on at boot.',
    ],
    steps: [
      'Add the ULN2803A from the Hardware tab.',
      'Wire each input pin to the GPIO shown and GND to ground. Connect COM to the load supply for inductive loads.',
    ],
    example: example({
      featured: 'DarlingtonDriverOutput',
      title: 'Blink a 12 V warning beacon',
      nodes: {
        tick: ['Interval', { interval: 0.5 }],
        blink: ['Trigger', { triggerOp: 'toggle' }],
        driver: ['DarlingtonDriverOutput', { drive1Pin: 4 }],
        warning: ['Scanner', { palette: 'citrus', width: 3, speed: 0.6 }],
      },
      wires: ['tick.pulse > blink.trigger', 'blink.out > driver.channel1'],
      output: STRIP(30),
      explanation: 'Interval ticks twice a second and a Trigger set to Toggle flips on each tick, so Darlington Driver channel 1 switches a 12 V beacon on and off. The LED string sweeps amber alongside it.',
      preview: 'The {output} shows an amber beam sweeping; on the board the beacon on channel 1 blinks once a second.',
    }),
  },

  BuzzerOutput: {
    overview: [
      'Buzzer sounds a buzzer while Sound is true. Pick the module on the bench: the KY-012 active buzzer beeps at its own fixed pitch; the KY-006 passive buzzer plays the Pitch you set, in hertz.',
      'Short pulses make clicks and beeps; hold Sound for a tone. A One Shot Trigger in front turns any pulse into a beep of set length.',
    ],
    steps: [
      'Add the buzzer module from the Hardware tab.',
      'Wire SIG (or S) to the GPIO shown, and power and ground.',
    ],
    inputs: {
      on: 'True sounds the buzzer.',
    },
    example: example({
      featured: 'BuzzerOutput',
      title: 'A metronome you can see and hear',
      nodes: {
        clock: ['TempoClock', { bpm: 90 }],
        click: ['Trigger', { triggerOp: 'oneShot', holdTime: 0.05 }],
        buzzer: ['BuzzerOutput', { sigPin: 26 }],
        tempo: ['BeatFlash', { decay: 0.7, r: 255, g: 230, b: 120 }],
        base: ['RadialBurst', { palette: 'deepsea', speed: 0.3 }],
      },
      wires: ['clock.beat > click.trigger', 'click.out > buzzer.on', 'clock.beat > tempo.beat', 'base.frame > tempo.frame'],
      explanation: 'Tempo Clock beats at 90 BPM. A One Shot Trigger stretches each beat to a 50 ms pulse, which clicks the Buzzer, and the same beat flashes the LED matrix — a metronome you can both hear and see.',
      preview: 'The {output} flashes warm white on each beat over dark blue rings. The browser is silent; the board clicks in time.',
    }),
  },

  CoolingFanOutput: {
    overview: [
      'Cooling Fan drives a four-wire PWM fan and reads back its speed. Speed sends 25 kHz PWM to the blue wire; RPM counts the green tachometer wire at two pulses a revolution, and Running says the fan is turning.',
      'Use it to cool a sealed enclosure, ideally from a temperature reading, and to raise the alarm if a fan stops.',
    ],
    steps: [
      'Add the fan from the Hardware tab.',
      'Power it from 5 V. Wire the blue PWM wire and the green tachometer wire to the GPIOs shown.',
    ],
    outputs: {
      rpm: 'Measured fan speed in revolutions per minute. Estimated in the browser.',
      running: 'True while the fan is turning.',
    },
    example: example({
      featured: 'CoolingFanOutput',
      title: 'Cool an enclosure and watch its RPM',
      nodes: {
        pot: ['PotInput'],
        fan: ['CoolingFanOutput', { pwmPin: 25, tachPin: 26 }],
        normalize: ['MapRange', { inMin: 0, inMax: 5000, outMin: 0, outMax: 1 }],
        gauge: ['Gauge', { gaugeStyle: 'bar', direction: 'right', palette: 'arctic' }],
      },
      wires: ['pot.value > fan.speed', 'fan.rpm > normalize.value', 'normalize.result > gauge.value'],
      output: STRIP(30),
      explanation: 'The Potentiometer sets Cooling Fan’s speed. Its RPM, scaled by Map Range from 0–5000 to 0–1, fills a Gauge along the string, so you can see the fan respond.',
      preview: 'The {output} shows a bar about half full. Turn the knob and the bar follows the fan’s speed; on the board it shows the measured RPM.',
    }),
  },

  DFPlayerOutput: {
    overview: [
      'DFPlayer Mini plays numbered MP3 files from its own microSD card: 0001.mp3 upward in the /mp3 folder. Play, Next, Previous, Track and Volume control it, and Playing follows the module’s BUSY pin.',
      'Play is a level, not a press: the file plays while Play is true and pauses when it falls. To play a short sound from a button, put a One Shot Trigger in front so Play stays true for the length of the sound.',
      'It is a simple way to add sound effects and announcements without an I2S amplifier: Speaker mode drives a small speaker directly, Line Out feeds a power amplifier.',
      'Power it from 5 V and put a 1 kΩ resistor between the controller’s TX and the module’s RX.',
    ],
    steps: [
      'Copy the files to the card’s /mp3 folder as 0001.mp3, 0002.mp3 and so on.',
      'Add the DFPlayer from the Hardware tab. Wire 5 V, GND, the UART pins (with the 1 kΩ resistor) and BUSY.',
      'Wire a speaker to SPK1 and SPK2, or DAC_L and DAC_R to an amplifier.',
    ],
    inputs: {
      next: 'Each rising edge plays the next file.',
      previous: 'Each rising edge plays the previous file.',
    },
    outputs: {
      playing: 'True while the module is playing.',
    },
    example: example({
      featured: 'DFPlayerOutput',
      title: 'A doorbell that chimes and flashes',
      nodes: {
        bell: ['ButtonBank', { buttons: singleButtonRow(4) }],
        ring: ['Trigger', { triggerOp: 'oneShot', holdTime: 3 }],
        chime: ['DFPlayerOutput', { uartRxPin: 16, uartTxPin: 17, busyPin: 27, track: 1, volume: 0.8, audioOutput: 'Speaker' }],
        flash: ['BeatFlash', { decay: 0.9, intensity: 1, colorSource: 'palette', palette: 'sunset' }],
        hall: ['Breathe', { palette: 'amethyst', bpm: 8 }],
      },
      wires: [`bell.${FIRST_BUTTON_HANDLE} > ring.trigger`, 'ring.out > chime.play', `bell.${FIRST_BUTTON_HANDLE} > flash.beat`, 'hall.frame > flash.frame'],
      explanation: 'A One Shot Trigger turns each press of the Button into three seconds of Play, so file 0001 plays through on the DFPlayer Mini after the button is let go; wired straight to Play, the chime would stop on release. The same press fires Beat Flash on the LEDs, so the doorbell is seen as well as heard.',
      preview: 'The {output} breathes softly in violet. Press the Button node to flash it gold. The browser is silent; on the board the chime plays.',
    }),
  },

  InfoDisplay: {
    overview: [
      'OLED Display is a small monochrome screen, 128×64 or 128×32 by module, that reports on one source. Wire a Display output in and the source picks the screen: Clock gives a clock, Music Player a now-playing screen, Pattern Slideshow a pattern browser, Power Monitor a meter, and an LED output its status.',
      'There is no layout to choose. With nothing wired it says it is unwired rather than sitting blank.',
      'Choose the exact module in Hardware; its controller and bus (SPI or I2C) come with it.',
    ],
    steps: [
      'Add the OLED from Displays on the Hardware shelf and choose its exact module. Set its pins, and its address for I2C.',
      'Wire the source’s Display output into OLED Display.',
      'Choose the rotation to match how it is mounted.',
    ],
    inputs: {
      display: DISPLAY_IN,
      enabled: 'Optional. False blanks the screen. Unwired, the Enabled setting decides.',
    },
    propertyNote: 'Module and pins come from the Hardware tab. Every I2C part in one sketch shares the same SDA and SCL pins.',
    example: example({
      featured: 'InfoDisplay',
      title: 'A bench power meter on an OLED',
      nodes: {
        meter: ['PowerMonitorInput', { i2cAddress: '0x40' }],
        screen: ['InfoDisplay', { i2cAddress: '0x3C' }],
        strip: ['Rainbow', { speed: 0.3 }],
      },
      wires: ['meter.display > screen.display'],
      output: STRIP(60),
      explanation: 'Power Monitor measures the LED supply, and its Display output gives OLED Display everything it needs on one wire: volts, amps and watts. The LED string runs a rainbow as the load being measured.',
      preview: 'The {output} shows a rainbow, while the OLED Display node shows the measured volts, amps and watts.',
    }),
  },

  TransportDisplay: {
    overview: [
      'TFT Display is a colour screen. Wire one Display output in and the source decides the content — a clock, a now-playing screen, show status, LED status or a power meter — while the Layout setting picks how it is drawn.',
      'For your own screen, choose Create screen design on the panel and draw it with widgets. The design belongs to this panel; it keeps its Display wire for widgets to read, and its controls appear as outputs on the companion Touch Screen node.',
      'Show Status names the pattern a Pattern Slideshow is running and its place in the show, and, like Now Playing, pictures what the LEDs are showing, live and for a collection of any size.',
      'Choose the module on the Hardware shelf: its resolution and whether it has touch come with it, and are listed under Parts for this node. Diagnostics shows a self-test and the touch coordinates.',
      'A round panel is laid out as a circle: the same rows, centred, with nothing behind the bezel. A screen design of your own is still a square: the editor and Checks say when a widget’s text, ring or box reaches behind the bezel.',
    ],
    steps: [
      'Add TFT Display from Displays on the Hardware shelf. Choose its exact module and wire it, including the touch header if it has one.',
      'Wire a source’s Display output into the panel and choose a layout, or press Create screen design.',
      'For touch, wire the Touch Screen node’s outputs to what they should control, and run Calibrate touch after uploading.',
    ],
    inputs: {
      display: DISPLAY_IN,
      enabled: 'Optional. False blanks the screen. Unwired, the Enabled setting decides.',
    },
    propertyNote: 'Hardware owns the module and its pins; the graph node owns the layout, rotation and Enabled. Choosing a fixed layout sets a screen design aside; Custom design brings it back.',
    outcome: 'Add patterns to the collection and the panel shows the track, the time and the pattern playing.',
    example: example({
      featured: 'TransportDisplay',
      title: 'A now-playing screen for the music player',
      nodes: {
        patterns: ['PatternCollection'],
        player: ['PatternMaster'],
        panel: ['TransportDisplay', { tftLayout: 'Now Playing' }],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: ['patterns.patternset > player.patternset', 'player.display > panel.display'],
      explanation: 'The Music Player’s Display output carries its whole report — title, artist, elapsed time, the pattern playing — and the TFT Display draws it as the Now Playing screen.',
      preview: 'Once the collection holds patterns, the {output} plays them while the panel shows what is playing.',
      workflow: true,
    }),
  },

  MasterSpeed: {
    overview: [
      'Master Speed scales the graph’s animation time: 1 is normal, 2 twice as fast, 0 frozen. Every animated pattern keeps its own speed, and they all stay in proportion.',
      'Timing nodes keep real time and ignore it: Interval, Envelope, Tempo Clock, Beat Phase, Timer, Smooth, Trigger and Noise LFO. Beats from the music are not changed either.',
      'It is a terminal like the LED output: nothing reads it. Wire a knob in for one speed control on the finished build. A Pattern Slideshow honours it too. A music-player build (a Music Player or a Performance Generator show) refuses to upload with it, because the track’s position is its clock and scaling it would slide the LEDs off the music: remove Master Speed first.',
    ],
    example: example({
      featured: 'MasterSpeed',
      title: 'One knob for the speed of everything',
      nodes: {
        rate: ['PotInput'],
        master: ['MasterSpeed'],
        plasma: ['Plasma', { speed: 0.4, palette: 'party' }],
        sparkle: ['Glitter', { density: 0.2 }],
      },
      wires: ['rate.value > master.speed', 'plasma.frame > sparkle.frame'],
      explanation: 'Master Speed scales the animation clock. With the Potentiometer at half, the Plasma runs at half speed; at full, at normal speed. The plasma’s own Speed of 0.4 is never changed.',
      preview: 'The {output} shows a party plasma moving at half speed. Drag the Potentiometer to slow everything down or bring it back up.',
    }),
  },

  SegmentDisplay: {
    overview: [
      '7-Segment Display is a separate numeric readout: a TM1637 with four digits and a colon, or a MAX7219 with eight digits. Wire a Display output in and the source decides the digits.',
      'An HT16K33 backpack from the parts library works here too: four digits and a colon on the I2C bus, with SDA, SCL and an address in place of its own two pins.',
      'Clock shows the time, Music Player the elapsed time, Pattern Slideshow the pattern number, an LED output its brightness in percent, and Power Monitor the amps (or amps and watts on eight digits). Unwired, it shows dashes.',
    ],
    steps: [
      'Add the module from Displays on the Hardware shelf and choose the TM1637 or the MAX7219.',
      'Wire its pins as shown. The TM1637 is not I2C and cannot share its two pins.',
      'Wire the source’s Display output into 7-Segment Display.',
    ],
    inputs: {
      display: DISPLAY_IN,
      enabled: 'Optional. False blanks the screen. Unwired, the Enabled setting decides.',
    },
    propertyNote: 'The MAX7219 has no colon. Brightness uses the controller’s own steps: 0–7 on a TM1637, 0–15 on a MAX7219 or an HT16K33.',
    example: example({
      featured: 'SegmentDisplay',
      title: 'A desk clock with a light show',
      nodes: {
        ds3231: ['RtcModule'],
        rtc: ['RTCInput', { timeSource: 'DS3231' }],
        digits: ['SegmentDisplay', { showColon: true, brightness: 5 }],
        lamp: ['Plasma', { palette: 'sunset', speed: 0.25 }],
      },
      wires: ['rtc.display > digits.display'],
      output: RING(24),
      explanation: 'Clock reads a DS3231, and its Display output gives the 7-Segment Display the time over one wire, colon blinking each second. The LED ring glows with a slow sunset plasma beside it.',
      preview: 'The {output} shows a warm sunset plasma; the 7-Segment Display node shows the time, such as 10:04.',
    }),
  },

  Amplifier: {
    overview: [
      'Amplifier names the I2S amplifier or DAC that the music player feeds, and owns its three I2S pins: BCLK, LRC and DIN. The MAX98357A drives a speaker directly; DACs such as the PCM5102A give line level for a separate power amplifier.',
      'It carries no wires. A Music Player or a music show needs one: without an audio stage on the bench the build is refused rather than guessed. Max volume (0–21) is the level at full player volume: the player starts there, and volume controls move below it.',
    ],
    steps: [
      'Add the amplifier from the Hardware tab and choose its exact board.',
      'Wire BCLK, LRC and DIN to the pins shown, plus power and ground.',
    ],
    outcome: 'Amplifier changes the player’s firmware and pin checks, not the LED preview.',
    example: example({
      featured: 'Amplifier',
      title: 'Name the amplifier the show player drives',
      nodes: {
        music: ['MusicLibrary'],
        performance: ['PerformanceGenerator'],
        sd: ['SDCard'],
        amp: ['Amplifier'],
      },
      explanation: 'The Amplifier sits on the bench beside the SD Card. The songs come off the card, and the player sends them to whichever amplifier this node names, on the pins it owns.',
      preview: 'The {output} is unchanged; the Amplifier affects how the board plays the songs.',
      workflow: true,
    }),
  },

  PowerAmplifier: {
    overview: [
      'Power Amplifier is the analogue amplifier at the end of the audio chain, driving the speakers. It takes line level from a DAC such as the PCM5102A or UDA1334A, or from a DFPlayer Mini set to Line Out, and needs no GPIO of its own. Add the DAC too: the board cannot feed it on its own.',
      'A 12 V amplifier is drawn on its own supply, never on the controller’s 5 V rail.',
    ],
    steps: [
      'Add the power amplifier from the Hardware tab.',
      'Wire its line input from the DAC, its supply, and the speakers, as the Build Diagram shows.',
    ],
    outcome: 'Power Amplifier changes the wiring plan, not the LED preview.',
    example: example({
      featured: 'PowerAmplifier',
      title: 'Put a power amplifier after the DAC',
      nodes: {
        music: ['MusicLibrary'],
        performance: ['PerformanceGenerator'],
        sd: ['SDCard'],
        dac: ['Amplifier', { model: 'pcm5102a-i2s-dac' }],
        amp: ['PowerAmplifier', { partId: 'dx-0809-stereo-amplifier' }],
      },
      explanation: 'The PCM5102A Amplifier turns the player’s I2S into line level, and the Power Amplifier takes that line level and drives the speakers. Neither carries wires on the canvas; the Build Diagram draws how they connect.',
      preview: 'The {output} is unchanged; the amplifiers affect the sound and the wiring plan.',
      workflow: true,
    }),
  },

  StreamOutput: {
    overview: [
      'Frame Stream sends a frame on to another device. DDP sends packets over the network to a WLED controller, xLights or anything else that listens on port 4048. Adalight writes the frames to the USB serial for Prismatik or Hyperion.',
      'It is a second destination beside the LED output: the same frame can light local LEDs and a remote display at once. The stream runs only on the board.',
    ],
    steps: [
      'Choose DDP or Adalight. For DDP, set the receiver’s address and port, and the board’s network settings.',
      'Wire the frame to send into Frame.',
    ],
    inputs: {
      frame: 'The frame to send.',
    },
    example: example({
      featured: 'StreamOutput',
      title: 'Mirror the matrix to a WLED controller',
      nodes: {
        wave: ['Pacifica'],
        stream: ['StreamOutput', { streamProtocol: 'ddp', host: '192.168.1.50', port: 4048 }],
      },
      wires: ['wave.frame > stream.frame'],
      show: 'wave',
      explanation: 'Frame Stream is a second terminal beside the LED output: the same Pacifica frame lights the local matrix and leaves the board as DDP packets for a WLED controller at 192.168.1.50. Switch the protocol to Adalight to send it over USB serial instead.',
      preview: 'The {output} shows Pacifica as usual; the stream is invisible in the preview and only runs on the board.',
    }),
  },

  DmxFixture: {
    overview: [
      'DMX Fixture sends levels to one DMX light: a par can, a bar, a dimmer pack, a fog machine. Each input is one DMX channel, 0 for off to 1 for full, starting at the fixture’s DMX address. The node says which channels it takes, and on which line or universe.',
      'Sent over DMX line, the board sends through the DMX transceiver on the bench, which then drives the cable. One transceiver either sends or reads, so a fixture on the line cannot sit beside a DMX / Art-Net node set to DMX512. Art-Net and sACN input still work beside it.',
      'Sent over Art-Net or sACN, the board sends the fixture’s universe over its Wi-Fi or Ethernet instead, to a network node or a fixture that takes it; no transceiver is needed. Set the same universe here and on the receiver. sACN is multicast, so it has no address to set. Art-Net is broadcast on the local network unless Send to names the node’s IPv4 address, when the universe goes to that node alone. Fixtures on one universe share its packet: it goes to each node they name, and is broadcast if any of them is left empty. The board joins the network set in its own Network settings.',
      'A fixture with red, green and blue channels also has a Colour input that fills them all. A channel wired on its own overrides its part of the colour; white, amber and the rest are untouched.',
      'Set Fixture to a fixture from the parts library and the node has one input for each channel of that mode, named for what it controls. A channel nothing is wired into rests at the value the part gives it, such as a shutter held open. Plain channels is a run of numbered channels for a fixture the library does not have: set how many from its manual.',
      'Add a DMX Fixture node for each light, each at its own address. Checks refuses two fixtures on the same channel of one universe and a fixture that runs past channel 512. The board sends about 40 packets a second. The line needs an ESP32-family board; Art-Net and sACN need a board with Wi-Fi or Ethernet. A fixture inside a pattern collected by a show is refused: only the main canvas can send.',
      'A fixture is powered from its own mains lead, so it is not part of the Build Diagram’s power plan.',
    ],
    steps: [
      'For the cable, add the MAX485 DMX transceiver from the Hardware shelf’s Inputs tab, under DMX and MIDI, and wire DI and DE as the Build Diagram shows; its details list each fixture on the line and its channels.',
      'Wire the XLR cable to A, B and GND, and fit a 120 Ω terminator at the last fixture on the line.',
      'For the network, set Sent over to Art-Net or sACN and choose the universe, and give the Board its network in its Network settings. For Art-Net to one node, type its address in Send to.',
      'Set the same DMX address here and on the fixture, and choose the fixture or its channel count.',
      'Wire a value into each channel you want to control.',
    ],
    inputs: {
      ch1: 'The level sent on the fixture’s first channel, 0 to 1.',
    },
    outcome: 'The fixture follows the wired values on the board. The preview has no DMX line, so it shows nothing for this node.',
    example: example({
      featured: 'DmxFixture',
      title: 'A stage light that breathes with the LEDs',
      nodes: {
        max485: ['DmxTransceiver'],
        breath: ['Wave', { frequency: 0.2 }],
        dimmer: ['DmxFixture', { address: 1, channelCount: 1 }],
        glow: ['Breathe'],
      },
      wires: ['breath.result > dimmer.ch1', 'glow.frame > output.frame'],
      explanation: 'A slow Wave is sent as DMX channel 1, the dimmer of a one-channel fixture set to address 1. The DMX Transceiver carries no wires: the DMX Fixture node sends through it.',
      preview: 'The {output} shows Breathe. The fixture only runs on the board.',
    }),
  },
}
