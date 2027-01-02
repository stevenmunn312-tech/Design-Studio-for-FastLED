import { espNowSenderSketch } from '../../../state/peripherals/espNowInput'
import { irRemoteButtonHandle } from '../../../state/peripherals/irRemote'
import { KEYPAD_PART_ID, keypadKeyPort, keypadLegends } from '../../../state/peripherals/keypad'
import { TOUCH_PAD_PAD_COUNT, touchPadPadPort } from '../../../state/peripherals/touchPad'
import { buttonBankHandle } from '../../../state/player/buttonBank'
import { webRemotePortId } from '../../../state/peripherals/webRemote'
import { example, RING, STRIP } from './example'
import type { NodeReferenceMap } from './types'

const PREVIEW_STAND_IN = 'The browser has no sensor attached, so the node body carries controls that stand in for the readings while you design. The uploaded sketch reads the real part instead.'

// For the sensors with a Connected output.
const UNPLUG_STAND_IN = 'Its Unplug toggle pulls the sensor out in the preview only: Connected goes false and the readings do what the board’s do with the module missing, so you can try the fallback your graph builds for it.'

// Many outputs, one sentence each, built rather than typed sixteen times.
const PAD_OUTPUTS = Object.fromEntries(Array.from({ length: TOUCH_PAD_PAD_COUNT }, (_, electrode) => [
  touchPadPadPort(electrode), `True while pad ${electrode} is touched.`,
]))
const KEY_OUTPUTS = Object.fromEntries(keypadLegends(KEYPAD_PART_ID).map((legend, key) => [
  keypadKeyPort(key), `True while the ${legend} key is held.`,
]))

export const INPUT_REFERENCE: NodeReferenceMap = {
  Audio: {
    overview: [
      'Audio is the one place a graph gets its sound. Choose the source in its body — a microphone, a line input, or the Music Player’s own decoder — and every analyser wired to it hears the same signal.',
      'The same choice holds in both worlds. In the browser, a microphone or line input is captured through your computer’s audio input; on the board, the Microphone or Line In part on the bench is read over I2S. Pick the source once and the preview and the firmware agree. Until the part is on the bench the preview still listens through the computer, so you can design first; uploading asks for the part.',
      'Fan a single Audio node out to as many analysers and audio patterns as you like. A graph has one Audio node, so every listener hears the same source.',
      'To change the source while the board runs, drop a control onto the body’s Source row. A press — a Button, an IR key, a Web Remote button or an Encoder’s Pressed — steps to the next source; a number — an Encoder’s Position or Level, or a Web Remote slider — picks one by position, counting from 0 and wrapping round. The switch cycles only through the sources on the bench, in the menu’s order, so a Microphone and a Music Player with its amplifier switch between music in the room and music from the board. The board opens every source at once, each on its own I2S port, and the analysers, beat and VU levels follow the switch without a reboot. The preview follows it too: the Microphone is your computer’s microphone, the Audio Decoder the in-app Music Player.',
    ],
    steps: [
      'Add a Microphone or Line In part from the Hardware tab if the board will listen to the room or a player. The Audio Decoder needs an amplifier, plus a Music Player with a music source or a Performance Generator with an SD card.',
      'Pick the source in the Audio node’s body.',
      'Wire Audio into FFT Analyzer, Beat Detect, or any audio pattern. Allow microphone access in the browser when Studio asks.',
      'To switch sources on the board, drag a Button’s or an Encoder’s output onto the Source row. The body lists the sources it switches between and which one is live.',
    ],
    inputs: {
      select: 'Switches the source while the board runs, among the sources on the bench. Each press steps to the next; a number picks one by position from 0, wrapping. Hidden until something is wired to it.',
    },
    outputs: {
      audio: 'The selected source’s audio. Every analyser or audio pattern wired here hears the same stream.',
    },
    example: example({
      featured: 'Audio',
      title: 'One source, two listeners',
      nodes: {
        mic: ['MicInput'],
        spectrum: ['SpectrumVisualizer', { style: 'Centre Mirror', palette: 'synthwave' }],
        beat: ['BeatDetect', { threshold: 0.45 }],
        flash: ['BeatFlash', { intensity: 0.7, decay: 0.8, colorSource: 'palette', palette: 'ultraviolet' }],
      },
      wires: [
        'mic.audio > spectrum.audio',
        'mic.audio > beat.audio',
        'spectrum.frame > flash.frame',
        'beat.beat > flash.beat',
      ],
      explanation: 'A single Audio node feeds two very different listeners. Spectrum Visualizer draws the whole spectrum as mirrored bars, while Beat Detect listens to the same stream for hits and flashes the picture through Beat Flash.',
      preview: 'Allow microphone access and play music nearby. The {output} shows bars rising from the centre line, and each detected beat washes the frame violet for a moment.',
    }),
  },

  MicInput: {
    overview: [
      'Microphone is the physical I2S MEMS microphone on the bench. It is a hardware part rather than a node you wire: an Audio node selects it, and the analysers read the Audio node.',
      'Module picks the breakout. Every module wires the same three signals; the choice changes the pin names, the Build Diagram picture, and the response correction FastLED applies on ESP32 and Teensy. On other boards the module changes only the drawing.',
      'Gain is FastLED’s own Processor::setGain, so the preview and the board scale the signal the same way. In the browser Studio listens through your computer’s microphone; on the board the sketch reads the module at 44.1 kHz.',
    ],
    steps: [
      'Add the microphone from the Hardware tab and pick its module.',
      'Wire VDD to 3.3 V, GND to ground, and the WS, SCK and SD pads to the pins shown. Tie L/R low for the Left channel, or high for Right.',
      'Select Microphone in an Audio node’s body, then wire the Audio node into an analyser.',
    ],
    outputs: {
      audio: 'The microphone’s sound, delivered through the Audio node that selects it.',
    },
    propertyNote: 'Gain and Noise gate shape both the preview and the board, and also appear on the Audio node that selects the microphone. Raise Noise gate if room hiss moves the LEDs. The pins and channel matter only to the uploaded sketch; turn on Serial debug to check a new microphone’s wiring from the serial monitor.',
    example: example({
      featured: 'MicInput',
      title: 'See your own voice as a waveform',
      nodes: {
        mic: ['MicInput', { gain: 1.4 }],
        scope: ['Waveform', { style: 'ring', gain: 3, thickness: 1.5, palette: 'aurora' }],
      },
      wires: ['mic.audio > scope.audio'],
      explanation: 'The Microphone part is selected by an Audio node, which feeds Waveform its raw samples. Ring style bends the trace into a circle, so the microphone becomes a living oscilloscope.',
      preview: 'Allow microphone access and speak or clap. The {output} shows a ring that wobbles with every sound, and stays a calm circle in silence.',
    }),
  },

  LineInput: {
    overview: [
      'Line In is a PCM1802 analogue-to-digital board that brings a line-level source — a phone, a mixer, a record player — onto the board over I2S. Like the microphone it is a hardware part, selected by an Audio node.',
      'The PCM1802 needs four clocks and data: a master clock (MCLK) the board supplies, the bit clock, the word clock, and the data line back. Channel picks the left side, the right side, or both averaged.',
      'Line level is much louder and cleaner than a microphone in a room, so Gain usually stays at 1. In the browser, play the same source into your computer’s audio input to preview it.',
    ],
    steps: [
      'Add Line In from the Hardware tab and wire MCLK, BCLK, LRCLK and DOUT to the pins shown, plus 5 V and ground.',
      'Connect the source to the RCA inputs.',
      'Select Line Input in an Audio node’s body and wire that node into an analyser or audio pattern.',
    ],
    outputs: {
      audio: 'The line-level source’s sound, delivered through the Audio node that selects it.',
    },
    propertyNote: 'Pins and Channel describe the PCM1802 wiring for the sketch. Gain scales the signal before every analyser, and Noise gate treats anything quieter as silence.',
    example: example({
      featured: 'LineInput',
      title: 'A scrolling spectrogram of the record player',
      nodes: {
        line: ['LineInput', { gain: 1 }],
        waterfall: ['SpectrumVisualizer', { style: 'Waterfall', waterfallSpeed: 8, palette: 'deepsea' }],
      },
      wires: ['line.audio > waterfall.audio'],
      explanation: 'Line In carries the RCA inputs into an Audio node. Spectrum Visualizer in Waterfall style draws each moment of the spectrum as a row and scrolls it up, so the track’s history slides across the matrix.',
      preview: 'Play music into the line input. The {output} shows bright bands rising from the bottom: bass on one side, cymbals on the other.',
    }),
  },

  TouchButtonInput: {
    overview: [
      'Touch Button reads a capacitive touch module, the Seeed Grove Touch Sensor. Touched is true while a finger is on, or very near, the pad.',
      'The module drives its SIG pin high itself, so the sketch reads the pin as a plain input with no pull-up — the opposite of a mechanical button, which is why this is its own node.',
      'A touch pad from the parts library that is only a wire, foil or painted patch has no module: an ESP32, ESP32-S2 or ESP32-S3 senses it on one of its own touch pins, and the Hardware tab offers only those pins. The sketch learns the pad\'s resting level at power-up, so keep your hand off it while the board starts. Other boards need a touch module.',
      'Capacitive pads can usually sense through a thin layer of plastic, wood or glass, which makes the module a good hidden switch for a lamp or a sculpture — test your material first. In the preview, press the Touch control on the node to stand in for a finger.',
    ],
    steps: [
      'Add the touch module from the Hardware tab.',
      'Wire VCC to 3.3 V, GND to ground, and SIG to the GPIO shown.',
    ],
    outputs: {
      touched: 'True while a finger is on the pad.',
    },
    example: example({
      featured: 'TouchButtonInput',
      title: 'A touch lamp you tap on and off',
      nodes: {
        candle: ['Candle', { mode: 'perPixel', flicker: 0.45, warmth: 0.35 }],
        touch: ['TouchButtonInput', { pin: 4 }],
        latch: ['Trigger', { triggerOp: 'toggle', initialState: true }],
        output: ['MatrixOutput', RING(16)],
      },
      wires: ['touch.touched > latch.trigger', 'latch.out > output.enabled', 'candle.frame > output.frame'],
      explanation: 'Touch Button stays true only while a finger is on the pad, so a Trigger set to Toggle turns each tap into a lasting on or off. That state drives the LED output’s Enabled input, and a per-pixel Candle gives the lamp its glow.',
      preview: 'The {output} starts lit with a gentle candle flicker. Tap the Touch control on the node to switch it off, and tap again to bring it back.',
    }),
  },

  TouchInput: {
    overview: [
      'Touch Screen is the glass in front of a TFT Display. A touch panel is two chips — the display and an XPT2046 digitiser — so the panel draws and this node listens.',
      'On the fixed transport screens its Controls output carries what a finger did: Fixed Transport has Previous, Play / Pause, Next and a volume strip; Now Playing has Play / Pause and volume. Wire Controls to a Music Player. The other fixed layouts only report, so they publish nothing here.',
      'When the panel shows your own screen design, every widget gets an output of its own on this node — a slider, a button, a colour picker — and design templates also fold their transport buttons into Controls. That is the way to put a brightness slider or a blackout button on the glass.',
      'The node arrives with its panel when you add a touch module from the Hardware tab, and it always belongs to that panel. Calibrate touch measures where the glass reads its edges; run it once on the real module rather than typing the numbers.',
    ],
    steps: [
      'Add a TFT Display module with touch from the Hardware tab. Its Touch Screen node comes with it.',
      'Wire a Music Player’s Display output into the panel and choose Fixed Transport or Now Playing, or draw a screen design for the panel.',
      'Wire Controls to the Music Player, or the design’s widget outputs to the inputs they should drive.',
      'After uploading, press Calibrate touch on the node and follow the prompts on the panel.',
    ],
    outputs: {
      controls: 'Presses on the panel’s transport controls as a controls bundle: play, pause, previous, next, and the volume while a finger holds the strip.',
    },
    propertyNote: 'The six calibration values are measured by Calibrate touch on the real module. They map raw digitiser readings onto the panel’s pixels.',
    outcome: 'Add patterns to the collection to see the show. Presses on the panel then play, pause and skip it.',
    example: example({
      featured: 'TouchInput',
      title: 'Play, pause and skip from the screen',
      nodes: {
        patterns: ['PatternCollection'],
        player: ['PatternMaster', { order: 'Sequential' }],
        panel: ['TransportDisplay', { tftLayout: 'Fixed Transport' }],
        touch: ['TouchInput'],
        card: ['SDCard'],
        amp: ['Amplifier'],
      },
      wires: ['patterns.patternset > player.patternset', 'player.display > panel.display', 'touch.controls > player.controls'],
      explanation: 'The Music Player reports its state to the TFT Display, which draws the Fixed Transport screen. Touch Screen turns presses on that glass into Controls, and the player obeys them: previous, play or pause, next, and a volume strip.',
      preview: 'Once the collection holds patterns the {output} plays them in order. Press the buttons on the panel preview to pause or skip.',
      workflow: true,
    }),
  },

  ButtonBank: {
    overview: [
      'Button reads momentary push-buttons as true/false signals. It starts with one button, Button 1, and each button has a name, a pin and an output of its own: true for as long as that button is held, and false otherwise.',
      'Drag from Add button… to a node’s input to add another button wired to it in one move, so one button grows into a control panel without rewiring the first. On the board each pin uses INPUT_PULLUP by default: wire the button between the pin and ground and a press reads LOW.',
      'An output is a level, not a single pulse. Feed it to Select inputs and switches directly, or through Trigger when you want a toggle, a one-shot, or a count of presses. In the preview, each button’s press control on the node stands in for it, so you can try a patch before anything is wired.',
    ],
    steps: [
      'Add a Button from the Hardware tab. It arrives with Button 1 already on a free pin.',
      'Wire one leg of each button to its GPIO and the other to ground. Keep Internal pull-up on unless your circuit already has its own resistor.',
      'For a second button, drag from Add button… to the input it should drive. To rename it after what it does, open the Button’s settings on the Hardware tab.',
    ],
    outputs: {
      'add-button': 'Drag from here to an input to add a new button already wired to it.',
    },
    propertyNote: 'Each button’s name, pin and pull-up are edited in the Button’s settings on the Hardware tab. Each button is an output port named after it. In the browser, the square control beside its name on the node presses it.',
    example: example({
      featured: 'ButtonBank',
      title: 'Two buttons that flick through palettes',
      nodes: {
        bank: ['ButtonBank', {
          buttons: [
            { id: 'back', label: 'Previous palette', pin: 12 },
            { id: 'forward', label: 'Next palette', pin: 14 },
          ],
        }],
        palettes: ['PaletteBank', { palettes: ['synthwave', 'emberglow', 'laguna', 'meadow'], blend: 24 }],
        plasma: ['Plasma', { speed: 0.4 }],
      },
      wires: [
        `bank.${buttonBankHandle('back')} > palettes.previous`,
        `bank.${buttonBankHandle('forward')} > palettes.next`,
        'palettes.palette > plasma.paletteIn',
      ],
      explanation: 'One Button node holds two named buttons. Next palette and Previous palette step Palette Bank through four palettes, wrapping at either end, and Plasma blends smoothly into each new one.',
      preview: 'The {output} shows a synthwave plasma. Press the control beside Next palette on the Button node and the colours melt into embers, then a lagoon, then a meadow.',
    }),
  },

  IRRemoteInput: {
    overview: [
      'IR Remote turns the keys of an ordinary handheld remote into graph signals. Add the receiver from the Hardware tab, then learn each key in the body by pointing your own remote at it; every learned key becomes a named output.',
      'A key output pulses true once per press, or keeps pulsing while the key is held when that key is set to repeat. That makes keys events rather than levels: wire them to Next and Previous style inputs, to Trigger, or to Step Value to turn presses into a number.',
      'No board yet? Add kit remote fills in the 17-key NEC remote most receiver kits ship with (0 to 9, * and #, the arrows and OK), so you can wire Up, Down and OK now and check them against your own remote later.',
      'In the preview, click a key square on the node to press it. Turn on Debug and the uploaded sketch prints every code it receives, which helps with an unfamiliar remote.',
    ],
    steps: [
      'Add an IR receiver module from the Hardware tab and wire OUT to the GPIO shown.',
      'Connect the board by USB, then press Map IR remote buttons on the node. Studio uploads a learning sketch to the board.',
      'Press a key on your remote, name it and press Save button. Repeat for each key, then press Done.',
      'Upload your project again afterwards, to replace the learning sketch.',
      'Wire the new key outputs to the inputs they should operate.',
    ],
    outputs: {
      'learn-button': 'Opens key learning. It is a doorway, not a signal: learned keys appear as their own outputs above it.',
    },
    propertyNote: 'One receiver pin serves every learned key. Debug adds code printouts to the upload for the serial monitor at 115200 baud.',
    example: example({
      featured: 'IRRemoteInput',
      title: 'Change a pattern’s speed from the sofa',
      nodes: {
        remote: ['IRRemoteInput', {
          pin: 13,
          buttons: [
            { id: 'up', label: 'Speed +', protocol: 'NEC', address: 0, command: 21, repeat: 'held' },
            { id: 'down', label: 'Speed −', protocol: 'NEC', address: 0, command: 7, repeat: 'held' },
          ],
        }],
        step: ['StepValue', { initial: 0.5, minimum: 0.05, maximum: 1, step: 0.05, wrap: false }],
        pattern: ['Juggle', { palette: 'rainbow', count: 6 }],
      },
      wires: [
        `remote.${irRemoteButtonHandle('up')} > step.increase`,
        `remote.${irRemoteButtonHandle('down')} > step.decrease`,
        'step.value > pattern.speed',
      ],
      explanation: 'IR Remote has two learned keys. Each press is a pulse, so Step Value turns the pulses into a held number that Speed + raises and Speed − lowers, and that number sets how fast Juggle’s dots swing.',
      preview: 'The {output} shows six dots juggling at middle speed. On the IR Remote node, click the square control beside Speed + to speed them up, and hold the one beside Speed − to slow them to a drift.',
    }),
  },

  WebRemoteInput: {
    overview: [
      'Web Remote turns a phone into a control panel. The board serves a small page over Wi-Fi with a button, switch, slider, dial, step keys, a row of choices, a colour strip or a text field for each control you add, up to 32, and each control is an output of this node.',
      'Drag from Add control… onto a property row and the right control is made for it, named and ranged after the property and starting at its current value, exactly as a touch screen control is. Or pick a control type from the Add menu and wire it yourself.',
      'The page is a plain list until you press Design page. That opens the screen designer on a phone-sized canvas: place the controls where you want them, on one or more screens, with a theme, a background, icons, text and containers. A Button set to Go to screen moves the phone to another screen. A Dial is a ring you drag up and down.',
      'In the preview, operate the controls on the node, or open Phone preview to use the very page the board will serve. Buttons are true while held; a text field sends its text only when confirmed with Enter or Send; the others keep their value until changed.',
      'A designed page can also show live items, readings from the graph: readouts, timecodes, bars, meters, gauges, charts, a Spectrum, status lights, colour swatches, a Pattern Browser, and a Text or Marquee that is wired or bound. Each takes a wire into its own input on this node, or reads a field of the source wired into Display. A page holds 16 live items, one of them a Spectrum. On an ESP32 a sketch with time to spare keeps its frame rate while phones read them; a sketch already too heavy for its frame rate can slow by up to a tenth with two phones on the page. On an ESP8266 live items are experimental.',
      'Wire a Pattern Slideshow into Display to show its pattern’s name, place and count, or a Music Player to show its song and pattern. Uploads built from either cannot send a Spectrum, or a reading from a node they do not run; the upload check names the item. They cannot show a song or clock from another board.',
      'With no reading, a readout or timecode shows ---, a Text or Marquee shows its own words, a bar, gauge or Spectrum is empty, a chart leaves a gap, a status light is off and a Pattern Browser says No patterns. The phone asks for readings a few times a second, so give a Status Indicator a held or toggled signal: a single flash such as a beat is mostly missed. A reading from a linked board blanks when that board stops answering.',
    ],
    steps: [
      'Add a control for each thing you want to change from the phone.',
      'With more than eight controls the node shows only the wired ones; press Show … unwired to see the rest.',
      'To show a reading, place its widget in the page design, then wire a value into the input it adds to this node, or wire a source into Display and pick the field in the widget’s settings.',
      'To lay the page out, press Design page and place each control from Connected. A control you have not placed is not on the page. A placed control shows its name above it, which unticking Show Label hides. A Button is different: its face shows its text or else its name, or only its icon if you chose an icon alone. Longer page adds room, and the designer shows the page size: at most 64 KB on an ESP32 and 32 KB on an ESP8266, images included.',
      'Enter the Wi-Fi network in the Board’s Network settings (Network settings in the body opens them) and upload to an ESP32 or ESP8266.',
      'On a phone on the same network, open the address shown at the top of the node. Copy beside it puts the address on the clipboard.',
      'If the phone cannot open the .local address, press Find address on the node and open the number instead. This is common on a phone that is running the hotspot the board uses. Your computer must be on the same network as the board to find it. Type http:// in front. The number can change when the board reconnects; press Find again, or set a fixed address in the Board’s Network settings.',
      'With several boards, choose the board that serves the page in Runs on; its controls reach the other boards over a link.',
    ],
    outputs: {
      'add-control': 'Drag from here onto a property row to make a control for that property, already wired to it.',
    },
    propertyNote: 'Press Edit on the node to rename a control, change its range or remove it; its type is fixed once added. Every control becomes an output port. Remove page design, also in Edit, brings back the plain list and keeps the controls and their wires. The page title is the node’s own. The page is at the board’s hostname, which is set with Wi-Fi and addressing in the Board’s Network settings.',
    example: example({
      featured: 'WebRemoteInput',
      title: 'A phone that sets colour and brightness',
      nodes: {
        remote: ['WebRemoteInput', {
          title: 'Shelf lights',
          controls: [
            { id: 'colour', type: 'Colour Picker', label: 'Colour', properties: { initial: 200, saturation: 1, brightness: 1 } },
            { id: 'level', type: 'Slider', label: 'Brightness', properties: { min: 0, max: 1, step: 0.01, initial: 0.6 } },
          ],
        }],
        fill: ['SolidColor', {}],
        dim: ['BrightnessMod', {}],
      },
      wires: [
        `remote.${webRemotePortId('colour')} > fill.color`,
        'fill.frame > dim.frame',
        `remote.${webRemotePortId('level')} > dim.brightness`,
      ],
      explanation: 'The Web Remote has a Colour Picker and a Slider. The colour fills the LEDs and the slider sets how bright they are, so the phone page reads as a colour strip above a brightness slider.',
      preview: 'The {output} glows sky blue at a little over half brightness. Drag the colour strip on the node, or in Phone preview, and the LEDs follow; slide Brightness down to dim them.',
    }),
  },

  MotionInput: {
    overview: [
      'Motion Sensor reads a motion module and reports Motion as true while it sees movement. Pick the module on the bench: an HC-SR501 PIR, which sees a warm body move, or an RCWL-0516 microwave sensor, which senses movement even through a plastic case.',
      'Both hold their output high for a moment after the last movement — the HC-SR501 for as long as its time trimmer is set, the RCWL-0516 for about two seconds. Neither sees a person sitting still; use Presence Sensor when stillness matters.',
      'In the preview, the Motion toggle on the node stands in for the sensor: click it once for movement and again when it has passed, the way the module’s line holds high.',
    ],
    steps: [
      'Add the motion module from the Hardware tab.',
      'Power it from 5 V and wire OUT to the GPIO shown in the part’s settings on the Hardware tab. OUT is 3.3 V logic on both modules.',
      'Give a PIR a minute after power-up before trusting it; it settles slowly.',
    ],
    outputs: {
      motion: 'True while the sensor sees movement.',
    },
    example: example({
      featured: 'MotionInput',
      title: 'A hallway light that wakes as you pass',
      nodes: {
        pir: ['MotionInput', { pin: 5 }],
        level: ['Switch', { a: 0.3, b: 1 }],
        ease: ['Smooth', { response: 0.8 }],
        glow: ['Sunrise', { mode: 'manual', progress: 0.8 }],
      },
      wires: ['pir.motion > level.select', 'level.result > ease.value', 'ease.result > output.brightness', 'glow.frame > output.frame'],
      explanation: 'Motion Sensor picks between a 30% glow and full light through Switch. Smooth eases every change over about a second, so the warm Sunrise colour swells as someone walks by and drifts down after they have gone.',
      preview: 'The {output} glows softly warm. Toggle Motion on the sensor node and it brightens smoothly to full; toggle it off and it fades back.',
    }),
  },

  PresenceInput: {
    overview: [
      'Presence Sensor reads an HLK-LD2410C millimetre-wave radar. Unlike a PIR it sees people who are sitting still, so Presence stays true while someone reads in a chair.',
      'Moving and Still report the two kinds of target separately, and Distance gives the detected range in millimetres, from 0 to 6000, the same unit as Distance Sensor. The sketch only listens to the radar’s serial stream, so one RX pin is the whole connection.',
      'Connected is false when no report has arrived for a second, which is what an unplugged radar looks like; Presence then reads false too, so use Connected to tell that from an empty room.',
      PREVIEW_STAND_IN,
      UNPLUG_STAND_IN,
    ],
    steps: [
      'Add the radar module from the Hardware tab.',
      'Wire 5 V and GND, and the module’s TX pad to the RX pin shown in the part’s settings on the Hardware tab. Its RX needs no wire.',
    ],
    outputs: {
      presence: 'True while anyone is detected, moving or still.',
      moving: 'True while a moving target is detected.',
      still: 'True while a stationary target is detected.',
      distance: 'Distance to the detected target in millimetres, 0 to 6000. It reads 0 with nobody there.',
      connected: 'True while the radar is sending reports. False when nothing has arrived for a second.',
    },
    propertyNote: 'The radar talks at its own fixed baud, so the receive pin is the only setting.',
    example: example({
      featured: 'PresenceInput',
      title: 'Breathe faster as someone comes closer',
      nodes: {
        radar: ['PresenceInput', { rxPin: 18 }],
        closeness: ['MapRange', { inMin: 0, inMax: 6000, outMin: 40, outMax: 8 }],
        breathe: ['Breathe', { palette: 'sunset', minLevel: 0.1, curve: 'natural' }],
      },
      wires: ['radar.distance > closeness.value', 'closeness.result > breathe.bpm'],
      explanation: 'Presence Sensor reports the target’s distance in millimetres. Map Range turns six metres into a slow 8 breaths a minute and arm’s length into a quick 40, so Breathe quickens as someone approaches.',
      preview: 'The {output} breathes in sunset colours. Toggle Moving on the radar node and drag its distance slider: far away the breathing is slow and calm, up close it races.',
    }),
  },

  DigitalSensorInput: {
    overview: [
      'Digital Sensor reads one wire that is either on or off, and reports Active as true while the sensor is actuated. One node covers every part of that kind: a reed switch with a magnet, a Hall sensor, a tilt or vibration switch, a float switch, a limit switch, an infrared break-beam or a door contact.',
      'What differs between parts is not in the node. Each part says which level its pin reads when actuated, whether the controller’s own pull-up holds the idle level, and how long a reading must hold before it counts (a mechanical contact bounces for a few milliseconds). Active already accounts for all three, so a normally-open and a normally-closed part both read true when they are actuated.',
      'Use Digital Sensor for a state, and wire Active into a Switch or Step Value to change a look when a door opens or a float rises. It carries no Connected output: a plain switch cannot tell an unplugged wire from an idle one.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add the part from the Hardware tab, under Inputs, in Switches and contacts.',
      'Wire the part’s signal pad to the GPIO shown in its settings on the Hardware tab, and wire its ground. Power it only if the part has a supply pad; the Build Diagram shows the rail.',
    ],
    outputs: {
      active: 'True while the sensor is actuated: the magnet is near, the beam is broken, the contact is closed. The level on the pin does not matter; the part’s settings are applied for you.',
    },
    propertyNote: 'The pin, set on the Hardware tab, is the only setting. Active level, pull-up and debounce come from the part, and the preview toggle uses the part’s own words for its two states.',
    example: example({
      featured: 'DigitalSensorInput',
      title: 'A cupboard light that wakes when the door opens',
      nodes: {
        door: ['DigitalSensorInput', { pin: 5, partId: 'omron-ss-01gl-microswitch' }],
        level: ['Switch', { a: 1, b: 0.15 }],
        ease: ['Smooth', { response: 0.8 }],
        glow: ['Sunrise', { mode: 'manual', progress: 0.7 }],
      },
      wires: ['door.active > level.select', 'level.result > ease.value', 'ease.result > output.brightness', 'glow.frame > output.frame'],
      explanation: 'The part is a lever microswitch that the closed door presses, so Digital Sensor’s Active is true while the door is shut. Switch picks full light while Active is false and a dim 15% glow while it is true, and Smooth eases every change over about a second, so the warm Sunrise colour swells as the door opens and settles back as it closes.',
      preview: 'The {output} glows warm at full brightness: the lever is released, as it is with the door open. Click the toggle on the sensor node to press the lever, as the closing door does, and the light fades smoothly to a dim glow. Click it again and it swells back.',
    }),
  },

  AnalogSensorInput: {
    overview: [
      'Analog Sensor reads one voltage and reports Value in the part’s own unit, such as percent soil moisture, newtons of force, or parts per million of a gas. One node covers every part of that kind: soil moisture, force-sensitive resistor, flex sensor, slide potentiometer, gas sensor and water level.',
      'Each part carries a calibration curve: a short list of points from pin voltage to reading, joined by straight lines, with the end values held outside them. The part also says which voltage reads 0 on the ADC and which reads full scale, and the window the reading is held inside. The preview and the uploaded sketch use the same curve, so the numbers match.',
      'The unit is real, so put a Map Range between Value and any 0–1 input; that is where you decide what “wet” or “squeezed” means for this build. Checks names the range for you when you wire Value straight into a 0–1 input.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add the part from the Hardware tab, under Inputs, in Analog sensors.',
      'Wire the part’s output to the analogue pin shown, power it from the supply its page names, and join the grounds. On a classic ESP32 with Wi-Fi on, use an ADC1 pin (32 to 39).',
    ],
    outputs: {
      value: 'The reading in the part’s unit, run through its calibration curve and held between its minimum and maximum.',
    },
    propertyNote: 'Pin must be analogue-capable. Everything else (supply, voltage range, curve, unit) comes from the part. The preview slider stands in for the pin voltage across the part’s range. A differential part (a load cell’s bridge, a current shunt) has two signal pads, S+ and S-, and its voltage can go below zero: it needs an ADC board such as an ADS1115, with S+ and S- on one of its input pairs (A0 and A1, A0 and A3, A1 and A3, or A2 and A3). The ADC picks the gain that suits the part.',
    example: example({
      featured: 'AnalogSensorInput',
      title: 'A glow that shows how wet the soil is',
      nodes: {
        sensor: ['AnalogSensorInput', { pin: 34, partId: 'dfrobot-sen0193-soil-moisture' }],
        level: ['MapRange', { inMin: 0, inMax: 100, outMin: 0.1, outMax: 1 }],
        glow: ['Plasma', { speed: 0.3 }],
      },
      wires: ['sensor.value > level.value', 'level.result > output.brightness', 'glow.frame > output.frame'],
      explanation: 'The part is a capacitive soil moisture probe, so Analog Sensor reports percent, from 0 in dry air to 100 in water. Map Range turns 0 to 100 into 0.1 to 1, keeping a faint glow at the bottom, and that sets the LED output’s Brightness. Plasma supplies the colour. For another part, change In min and In max to that part’s own range.',
      preview: 'The {output} shows a plasma whose brightness follows the reading. The slider on the sensor node stands in for the pin voltage, and this probe’s voltage falls as the soil gets wetter: drag it left and the percentage climbs and the display brightens; drag it right, toward dry, and it dims.',
    }),
  },

  LightInput: {
    overview: [
      'Light Sensor reads how bright the room is. With an LDR module it reports a relative Level from 0 to 1; with a BH1750 it also reports calibrated Lux.',
      'The module you pick on the bench decides the wiring: an LDR needs one analogue pin, a BH1750 shares the I2C bus. For a BH1750, Max lux sets which reading counts as a Level of 1, so the same graph suits a dim bedroom or a sunny window.',
      'Ambient light changes slowly, so it is ideal for automatic brightness: dim the LEDs at night, or let them glow brighter as the room darkens.',
      'Lux sensor parts from the parts library work the same way as the BH1750. A VEML7700 reads up to about 30,000 lux. A TSL2591 steps its own gain to the light, so one sensor reads from a dark room to direct sun, up to about 88,000 lux; a jump from dark to bright settles over a few readings.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add an LDR module or a BH1750 from the Hardware tab.',
      'Wire the pins the Build Diagram shows: one analogue pin for the LDR, or SDA and SCL for the BH1750.',
    ],
    outputs: {
      level: 'Room brightness from 0 (dark) to 1 (bright). For a BH1750 it is Lux divided by Max lux.',
      lux: 'Calibrated illuminance in lux from a BH1750. An LDR has no calibration, so use Level instead.',
    },
    propertyNote: 'Pin serves the LDR; SDA, SCL, address and Max lux serve the BH1750. Only the fields for the chosen module are used.',
    example: example({
      featured: 'LightInput',
      title: 'Stars that come out as the room darkens',
      nodes: {
        light: ['LightInput'],
        dusk: ['MapRange', { inMin: 0, inMax: 1, outMin: 1, outMax: 0.1 }],
        stars: ['TwinkleFox', { palette: 'arctic', density: 0.35, speed: 0.35 }],
      },
      wires: ['light.level > dusk.value', 'dusk.result > output.brightness', 'stars.frame > output.frame'],
      explanation: 'Light Sensor’s Level is reversed by Map Range — a bright room gives 0.1, a dark one 1 — and that sets the LED output’s Brightness. TwinkleFox supplies the stars.',
      preview: 'The {output} twinkles at half brightness. Drag the light slider on the sensor node down and the stars brighten; raise it and they fade into the daylight.',
    }),
  },

  EnvironmentInput: {
    overview: [
      'Environment Sensor reads a BME280: temperature in °C, relative humidity in percent, and barometric pressure in hectopascals, all calibrated by the chip.',
      'The readings keep their real units, so put a Map Range between them and any 0–1 input. That is where you decide what “hot” or “humid” means for this build.',
      'The BME280 shares the I2C bus with other parts. Its address is 0x77, or 0x76 with SDO tied low.',
      'A DHT22, AM2302 or DHT11 from the parts library works here as well. It is not on the I2C bus: it has one DATA wire to a GPIO of its own, it measures temperature and humidity, and it gives a new reading every 2.5 seconds. A DHT11 is the coarser of them: 0 to 50 °C and 20 to 90 % humidity.',
      'Other sensor parts from the parts library work here too, each measuring what its chip can: a BMP280 has no humidity sensor, and an AHT20, AHT21 or any SHT3x or SHT4x has no barometer. An output the part does not measure reads 0, the node shows no slider for it, and Checks names any wire taken from it.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add the BME280 from the Hardware tab.',
      'Wire VIN to 3.3 V, GND to ground, and SDA and SCL to the board’s I2C pins.',
    ],
    outputs: {
      temperature: 'Air temperature in degrees Celsius.',
      humidity: 'Relative humidity in percent, 0 to 100.',
      pressure: 'Barometric pressure in hectopascals; about 1013 at sea level.',
    },
    propertyNote: 'SDA and SCL are shared with every other I2C part. Change the address only when two sensors share the bus or the jumper is closed.',
    example: example({
      featured: 'EnvironmentInput',
      title: 'A barometer that forecasts in colour',
      nodes: {
        bme: ['EnvironmentInput', { i2cAddress: '0x77' }],
        weather: ['MapRange', { inMin: 990, inMax: 1030, outMin: 0, outMax: 1 }],
        sky: ['PaletteBlend', { paletteA: 'deepsea', paletteB: 'sunset' }],
        plasma: ['Plasma', { speed: 0.25 }],
      },
      wires: ['bme.pressure > weather.value', 'weather.result > sky.amount', 'sky.palette > plasma.paletteIn'],
      explanation: 'Falling air pressure usually means a storm is coming. Environment Sensor reads the pressure, Map Range turns 990–1030 hPa into 0–1, and Blend Palettes slides from a stormy deep-sea palette to a fair-weather sunset as the pressure rises. Plasma shows the result.',
      preview: 'The {output} shows a plasma halfway between storm and sunset at normal pressure. Drag the pressure slider on the sensor node down for stormy blues, or up for warm sunset colours.',
    }),
  },

  TemperatureInput: {
    overview: [
      'Temperature Probe reads a waterproof DS18B20 in degrees Celsius over a single data wire. It suits liquids and places a board cannot go: an aquarium, a hot tub, a fermenter, a cold frame.',
      'Connected is false while the probe does not answer, so a graph can hold a safe look instead of following a stale reading. The data line needs a 4.7 kΩ pull-up to 3.3 V, which the Build Diagram draws.',
      PREVIEW_STAND_IN,
      UNPLUG_STAND_IN,
    ],
    steps: [
      'Add the probe from the Hardware tab.',
      'Wire red to 3.3 V, black to ground, and yellow to the GPIO shown, with a 4.7 kΩ resistor from yellow to 3.3 V.',
    ],
    outputs: {
      temperature: 'The probe’s temperature in degrees Celsius.',
      connected: 'True while the probe answers. False when it is unplugged or its wire is broken.',
    },
    propertyNote: 'Use one probe per pin; the sketch reads the first probe it finds on the wire.',
    example: example({
      featured: 'TemperatureInput',
      title: 'An aquarium that blushes when it gets too warm',
      nodes: {
        probe: ['TemperatureInput', { pin: 4 }],
        warning: ['MapRange', { inMin: 24, inMax: 32, outMin: 0, outMax: 162, clampOutput: true }],
        water: ['Pacifica', { palette: 'ocean', speed: 0.3 }],
        tint: ['HueShift'],
      },
      wires: ['probe.temperature > warning.value', 'warning.result > tint.hueShift', 'water.frame > tint.frame'],
      explanation: 'Temperature Probe reads the tank in °C. Map Range turns 24–32 °C into a hue shift of up to 162°, which Hue Shift applies to Pacifica: cool water stays ocean-blue, warm water drifts toward red.',
      preview: 'The {output} shows calm blue waves at 22 °C. Drag the temperature slider on the probe node above 28 °C and the waves turn purple, then red.',
    }),
  },

  MotionVectorInput: {
    overview: [
      'Accel & Gyro reads an MPU-6050: acceleration on three axes in g, and rotation rate on three axes in degrees per second.',
      'Other motion parts from the parts library work here too: an LSM6DS3 reads all six axes, and a LIS3DH is an accelerometer only, so its three gyro outputs stay at 0 and the node shows no gyro sliders.',
      'Lying flat, gravity reads about +1 g on Z and 0 on X and Y, so tilting the board swings X and Y between −1 and +1. Rotation rates are 0 while the board is still and jump while it turns. The values keep their units, so a Map Range usually sits between this node and a control.',
      'Shake is how far the acceleration is from the 1 g of gravity at rest, so it reads 0 lying still in any position and rises as the board is shaken or knocked. Wired straight into a switch input such as Trigger it reads true from 0.5 g, a firm shake. The three gyro outputs are folded; choose more outputs on the node to wire them.',
      'The sensor shares the I2C bus. Its address is 0x68, the same as a DS3231 clock, so tie AD0 high and pick 0x69 when both are fitted. Connected goes false if the chip stops answering.',
      PREVIEW_STAND_IN,
      UNPLUG_STAND_IN,
    ],
    steps: [
      'Add the MPU-6050 board from the Hardware tab.',
      'Wire VCC to 3.3 V, GND to ground, and SDA and SCL to the board’s I2C pins.',
      'Mount it firmly; the axes are printed on the board.',
    ],
    outputs: {
      accelX: 'Acceleration along X in g. Reads between −1 and +1 as the board tilts left and right.',
      accelY: 'Acceleration along Y in g. Reads between −1 and +1 as the board tilts forward and back.',
      accelZ: 'Acceleration along Z in g. About +1 lying flat face up.',
      gyroX: 'Rotation rate about X in degrees per second.',
      gyroY: 'Rotation rate about Y in degrees per second.',
      gyroZ: 'Rotation rate about Z in degrees per second.',
      shake: 'How hard the board is being shaken, in g: the acceleration’s distance from 1 g. 0 at rest.',
      connected: 'True while the sensor answers on the bus.',
    },
    propertyNote: 'SDA and SCL are shared with every other I2C part. Use 0x69 when a DS3231 clock is on the same bus.',
    example: example({
      featured: 'MotionVectorInput',
      title: 'A spirit level made of light',
      nodes: {
        imu: ['MotionVectorInput', { i2cAddress: '0x68' }],
        sideways: ['MapRange', { inMin: -1, inMax: 1, outMin: 0.15, outMax: 0.85 }],
        forward: ['MapRange', { inMin: -1, inMax: 1, outMin: 0.15, outMax: 0.85 }],
        bubble: ['Shape', { shape: 'ellipse', size: 2.5, filled: true, fill: '#9dff5a', edge: '#ffffff', thickness: 0.8 }],
      },
      wires: ['imu.accelX > sideways.value', 'imu.accelY > forward.value', 'sideways.result > bubble.cx', 'forward.result > bubble.cy'],
      explanation: 'Accel & Gyro feels gravity pull on X and Y as the board tilts. Two Map Range nodes turn −1 to +1 g into a position across the matrix, and Shape draws a green bubble there, so the bubble slides toward the low side just like a spirit level.',
      preview: 'The {output} shows the bubble centred, because the board lies flat. Drag Accel X or Accel Y on the sensor node and the bubble rolls across the matrix.',
    }),
  },

  TouchPadInput: {
    overview: [
      'Touch Pad reads an MPR121: twelve capacitive electrodes on one I2C chip. Wire foil, copper tape or conductive paint to the electrodes and anything can become a touch key.',
      'A CAP1188 part from the parts library works here too. It has eight electrodes, so Pad 8 to Pad 11 stay false, its own LEDs light with each touch, and it has no Release threshold to set. Its Sensitivity, 1x to 8x, raises the chip’s gain for a light touch or a pad behind a thicker cover.',
      'Electrode is the lowest pad currently touched, numbered 0 to 11, and it holds that number after release. Touched is true while any pad is down, and Count says how many are. For one pad on its own, choose more outputs on the node: Pad 0 to Pad 11 are true while that pad is touched, one wire each.',
      'Touch threshold sets how far a pad’s reading must fall to count as a touch; Release threshold how far it must recover. Lower the touch threshold for thin pads behind glass, and raise it if a pad triggers by itself.',
      PREVIEW_STAND_IN,
      UNPLUG_STAND_IN,
    ],
    steps: [
      'Add the MPR121 from the Hardware tab.',
      'Wire VIN, GND, SDA and SCL. Tie ADDR to ground for 0x5A, and leave IRQ unconnected.',
      'Connect each electrode to its pad with a short wire.',
    ],
    outputs: {
      electrode: 'The lowest pad touched, 0 to 11. It keeps the last value after release.',
      touched: 'True while any pad is touched.',
      count: 'How many pads are touched at once.',
      connected: 'True while the chip answers on the bus.',
      ...PAD_OUTPUTS,
    },
    propertyNote: 'Address is set by the ADDR pin. The two thresholds are the chip’s own registers, written by the sketch at start-up.',
    example: example({
      featured: 'TouchPadInput',
      title: 'Twelve pads, twelve colours',
      nodes: {
        pads: ['TouchPadInput', { sdaPin: 21, sclPin: 22, i2cAddress: '0x5A', touchThreshold: 12, releaseThreshold: 6 }],
        hue: ['MapRange', { inMin: 0, inMax: 12, outMin: 0, outMax: 360 }],
        spiral: ['Spiral', { palette: 'rainbow', arms: 3, speed: 0.4 }],
        tint: ['HueShift'],
      },
      wires: ['pads.electrode > hue.value', 'hue.result > tint.hueShift', 'spiral.frame > tint.frame'],
      explanation: 'Touch Pad reports which of its twelve pads was touched last. Map Range spreads 0–12 across one full turn of the colour wheel, so each pad rotates the Spiral’s colours by a twelfth.',
      preview: 'The {output} shows a three-armed rainbow spiral. Click the pads on the Touch Pad node: each one turns the colours to a new place and they stay there after you let go.',
    }),
  },

  KeypadInput: {
    overview: [
      'Keypad reads a matrix keypad, with one GPIO per row and one per column. The keypad you pick sets how many: the largest is 4×4, which takes eight. Key is the last key pressed, numbered from 0 row by row from the top left, and Pressed is true while any key is down. The Parts list below shows each keypad layout and its legends.',
      'Key holds its value after release, so it works as a selector: pick a pattern, a palette or a level by number. Digit is the last number key pressed, read as the number printed on it, so the key marked 0 is 0 rather than 13 and the letter keys leave it alone. For one key on its own, choose more outputs on the node: each key has an output that is true while it is held.',
      'The keypad is passive — no power, no ground — and rows use the internal pull-up, so avoid input-only pins for them.',
      'Short of pins? Move every row and column to a GPIO Expander in the Hardware tab: a PCF8574 has exactly the eight a 4×4 keypad needs. All of them have to be on the same expander.',
      'In the preview, click the keys drawn on the node.',
    ],
    steps: [
      'Add the keypad from the Hardware tab.',
      'Wire its row pins (R1, R2 and so on) and column pins (C1, C2 and so on) to the GPIOs shown.',
    ],
    outputs: {
      key: 'The last key pressed, counted from 0 row by row from the top left. Held after release.',
      pressed: 'True while any key is held.',
      digit: 'The last number key pressed, 0 to 9, as printed on it. Held after release; the letter keys, * and # leave it alone.',
      ...KEY_OUTPUTS,
    },
    propertyNote: 'Rows need pull-up capable pins; columns must be able to drive an output.',
    example: example({
      featured: 'KeypadInput',
      title: 'Dial in a kaleidoscope by number',
      nodes: {
        keypad: ['KeypadInput'],
        mirrors: ['MapRange', { inMin: 0, inMax: 15, outMin: 2, outMax: 16 }],
        plasma: ['Plasma', { palette: 'peacock', speed: 0.35 }],
        scope: ['Mirror', { mirrorMode: 'radial' }],
      },
      wires: ['keypad.key > mirrors.value', 'mirrors.result > scope.segments', 'plasma.frame > scope.frame'],
      explanation: 'Keypad reports the last key pressed. On the default 4×4 keypad, Map Range turns keys 0 to 15 into 2 to 16 mirror wedges, and Mirror’s Radial fold folds a Plasma into that many segments.',
      preview: 'The {output} starts as a simple two-way mirror. Click keys on the Keypad node: further along the keypad, the more segments the kaleidoscope gets.',
    }),
  },

  JoystickInput: {
    overview: [
      'Joystick reads a two-axis thumb stick with a push switch, such as the KY-023. X and Y run from −1 to +1 with 0 at rest; Pressed is true while the stick is pushed down.',
      'Real sticks rarely rest exactly at the centre, so Dead zone holds an axis at 0 until it moves past that distance. Power the module from 3.3 V so both axes stay inside the controller’s analogue range, and use ADC1 pins on a classic ESP32 if Wi-Fi is on.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add the joystick module from the Hardware tab.',
      'Wire +5V (to 3.3 V), GND, VRx, VRy and SW to the pins shown.',
    ],
    outputs: {
      x: 'Along one axis, −1 to +1, 0 at rest.',
      y: 'Along the other axis, −1 to +1, 0 at rest. Which end is +1 depends on how the module is mounted.',
      pressed: 'True while the stick is pushed down.',
    },
    propertyNote: 'X and Y need analogue-capable pins; the switch pin uses the internal pull-up.',
    example: example({
      featured: 'JoystickInput',
      title: 'Turn a 3D cube with your thumb',
      nodes: {
        stick: ['JoystickInput'],
        yaw: ['MapRange', { inMin: -1, inMax: 1, outMin: -150, outMax: 150 }],
        pitch: ['MapRange', { inMin: -1, inMax: 1, outMin: -150, outMax: 150 }],
        cube: ['Wireframe3D', { model: 'cube', spinY: 0, projection: 'perspective', perspectiveStrength: 0.5, r: 255, g: 150, b: 40 }],
      },
      wires: ['stick.x > yaw.value', 'stick.y > pitch.value', 'yaw.result > cube.spinY', 'pitch.result > cube.spinX'],
      explanation: 'The Joystick’s X and Y each pass through Map Range, which turns −1 to +1 into a spin of −150 to +150 degrees a second. Push sideways and the cube turns about its vertical axis; push up or down and it tumbles. Let go and it stops where it is.',
      preview: 'The {output} shows an orange cube in perspective, standing still. Drag the X and Y sliders on the Joystick node to spin it.',
    }),
  },

  DistanceInput: {
    overview: [
      'Distance Sensor measures how far away something is, in millimetres. Pick the module on the bench: an HC-SR04 ultrasonic ranger, or a VL53L0X, VL53L1X or VL53L4CD laser time-of-flight sensor for tighter, quicker readings. The VL53L4CD is the short-range one, from 1 mm to about 1.3 m. The range of each module is listed under Parts for this node.',
      'The ultrasonic module uses Trig and Echo pins, and on a 3.3 V board such as an ESP32 its 5 V Echo needs the divider the Build Diagram draws; a 5 V board such as an Uno takes Echo directly. The laser sensors share the I2C bus; to fit two, give each its own SHDN pin and an address from 0x30 to 0x33.',
      'When nothing is in range, Distance holds the last thing it measured rather than jumping, so a mapped output does not flick on a missed reading. The two kinds of module report that moment differently. A laser sensor stays Connected, since it still answers on the bus. An HC-SR04 cannot tell an empty room from a missing module, because both return no echo, so Connected goes false in either case.',
      PREVIEW_STAND_IN,
      UNPLUG_STAND_IN,
    ],
    steps: [
      'Add the distance module from the Hardware tab.',
      'For the HC-SR04, wire VCC to 5 V, Trig directly, and Echo as the Build Diagram shows: through the 1 kΩ / 2 kΩ divider on a 3.3 V board, straight to the pin on a 5 V board. For a laser sensor, wire VIN, GND, SDA and SCL.',
    ],
    outputs: {
      distance: 'Distance to the nearest object in millimetres. It holds the last reading while nothing is in range.',
      connected: 'True while the sensor answers. A laser sensor is Connected whether or not anything is in range; an HC-SR04 is Connected only while an echo comes back.',
    },
    propertyNote: 'Trig and Echo serve the ultrasonic module; SDA, SCL, address and SHDN serve the laser modules. Only the fields for the chosen module are used.',
    example: example({
      featured: 'DistanceInput',
      title: 'Rings that race as you reach for them',
      nodes: {
        ranger: ['DistanceInput', { trigPin: 27, echoPin: 26 }],
        urgency: ['MapRange', { inMin: 100, inMax: 1500, outMin: 1, outMax: 0.1 }],
        burst: ['RadialBurst', { palette: 'ultraviolet', rings: 6 }],
      },
      wires: ['ranger.distance > urgency.value', 'urgency.result > burst.speed'],
      explanation: 'Distance Sensor reports millimetres. Map Range turns 1.5 m into a lazy speed of 0.1 and 10 cm into full speed, so Radial Burst’s rings ripple outward faster the closer a hand comes.',
      preview: 'The {output} shows violet rings drifting outward. Drag the distance slider on the sensor node toward near and the rings race from the centre.',
    }),
  },

  PotInput: {
    overview: [
      'Potentiometer reads a knob or slider as a value from 0 to 1. It is the simplest way to give a build a physical control.',
      'Most inputs that take a level expect 0 to 1 already, so a potentiometer can often be wired straight in. Use Map Range when the target wants degrees, a count or a speed.',
      'Wire the outer legs to 3.3 V and ground and the wiper to an analogue pin. On a classic ESP32 with Wi-Fi on, use an ADC1 pin (32 to 39). In the preview, drag the slider on the node.',
    ],
    steps: [
      'Add the potentiometer from the Hardware tab.',
      'Wire one outer leg to 3.3 V, the other to ground, and the middle leg to the GPIO shown.',
    ],
    outputs: {
      value: 'The knob’s position, 0 at one end to 1 at the other.',
    },
    propertyNote: 'Pin must be analogue-capable. The preview slider drives Value in the browser.',
    example: example({
      featured: 'PotInput',
      title: 'A brightness knob for the whole display',
      nodes: {
        knob: ['PotInput', { pin: 34 }],
        pride: ['Pride2015', { speed: 0.4 }],
        output: ['MatrixOutput', STRIP(60)],
      },
      wires: ['knob.value > output.brightness', 'pride.frame > output.frame'],
      explanation: 'Potentiometer already speaks 0 to 1, exactly what the LED output’s Brightness input expects, so the knob is wired straight in. Pride 2015 runs underneath at whatever level the knob sets.',
      preview: 'The {output} shows Pride 2015 at half brightness. Drag the Potentiometer slider to fade the whole string down to dark or up to full.',
    }),
  },

  EncoderInput: {
    overview: [
      'Encoder reads a rotary encoder: a knob with no end stops, plus the push switch most of them carry. Position counts clicks, up one way and down the other, as far as you keep turning; Pressed is true while the knob is pushed in.',
      'Because it never runs out of travel, Position suits values that should wrap or keep going — rotation, hue, a menu position. Turn on Reset on press to zero Position with each push.',
      'For a volume or a brightness, use Level instead: the same turning held between 0 and 1, starting at Level start, with Clicks 0 to 1 setting how far a turn goes. It stops at each end, so the first click back always moves it — wire it straight in with no Map Range.',
      'In the preview, drag the dial on the node up or down to turn it and click it to press. On the board the sketch polls the A and B lines and reads the switch like a button.',
    ],
    steps: [
      'Add it from the Hardware tab as the encoder module or the bare Jaycar SR1230.',
      'For the module, wire CLK (A), DT (B) and SW to the GPIOs shown, + to 3.3 V and GND to ground.',
      'For the bare SR1230, wire A, B and SW to the GPIOs shown, then C and the other switch leg each to ground. It has no supply pin, and its lines always use the board’s internal pull-ups.',
    ],
    outputs: {
      position: 'Clicks turned since start-up: up one way, down the other, without limit. It moves in quarters between detents and reads a whole number at each one.',
      level: 'The turning as a value from 0 to 1 that stops at each end, ready for a volume or a brightness.',
      pressed: 'True while the knob is pushed in.',
    },
    propertyNote: 'Pin A, Pin B and Pin SW describe the wiring for the sketch and are set on the Hardware tab, as is Internal pull-up, which applies to all three pins. Level start and Clicks 0 to 1 shape Level only; Reset on press returns Level to its start as well. Debug prints Level, Position and each press and release to the serial monitor.',
    example: example({
      featured: 'EncoderInput',
      title: 'Turn a star and flash it from one knob',
      nodes: {
        encoder: ['EncoderInput'],
        angle: ['MapRange', { inMin: -24, inMax: 24, outMin: -180, outMax: 180 }],
        star: ['Shape', { shape: 'polygon', sides: 5, size: 6.5, fill: '#ff3080', edge: '#00e0ff' }],
        trails: ['Trails', { decay: 0.45 }],
        flash: ['BeatFlash', { intensity: 0.85 }],
      },
      wires: [
        'encoder.position > angle.value',
        'angle.result > star.rotation',
        'star.frame > trails.frame',
        'trails.frame > flash.frame',
        'encoder.pressed > flash.beat',
      ],
      explanation: 'Encoder’s Position turns the star — Map Range makes 24 clicks one half turn either way — and Trails leaves a soft ghost of each turn. Pressing the knob fires Beat Flash, so one control both steers and punctuates.',
      preview: 'The {output} shows a pink star outlined in cyan. Drag the Encoder dial to turn it, and click the dial to flash the whole frame.',
    }),
  },

  DMXInput: {
    overview: [
      'DMX / Art-Net brings a lighting desk into the graph. It receives one universe of 512 channels over the network as Art-Net or sACN, or from a wired DMX512 line through an RS-485 transceiver.',
      'The node outputs the whole universe on one wire; DMX Channel picks out a single channel as a 0–1 value. Use several DMX Channel nodes to patch the build as a fixture with dimmer, colour and effect channels.',
      'In the preview, for Art-Net and sACN the local build tools listen on the same UDP port and forward what they hear; a DMX512 line cannot be read there. On the board, network modes join Wi-Fi (or wired Ethernet when that part is on the bench), and DMX512 reads the DMX Transceiver on the bench, on a UART Studio allocates.',
    ],
    steps: [
      'Choose Art-Net, sACN or DMX512 as the firmware source and set the universe your desk sends.',
      'For network modes, enter the Wi-Fi in the Board’s Network settings, where the hostname and DHCP or a fixed address are set too. For DMX512, add the MAX485 DMX transceiver from the Hardware tab (or press Add DMX transceiver on the node); its pins and UART are assigned for you.',
      'Add a DMX Channel node for each channel you want to use.',
    ],
    outputs: {
      dmx: 'The latest universe of 512 channel values. Feed it to DMX Channel nodes.',
      live: 'True while the desk is sending, and false once it has been quiet for a moment (one second on a DMX512 line, two on the network). Wire it to a Frame Switch to fall back to your own show when the desk goes quiet.',
    },
    propertyNote: 'Universe and port must match the sender. sACN numbers its universes from 1, so universe 0 listens to universe 1 in sACN mode. The UDP port applies to Art-Net and sACN; DMX512’s wiring belongs to the DMX Transceiver on the bench. In Art-Net mode on port 6454 the board answers a console’s ArtPoll, so it shows in the console’s node list under the Board’s hostname.',
    example: example({
      featured: 'DMXInput',
      title: 'Patch the matrix as a two-channel fixture',
      nodes: {
        dmx: ['DMXInput', { inputMode: 'Art-Net', universe: 0, udpPort: 6454 }],
        dimmer: ['DMXChannel', { channel: 1 }],
        colour: ['DMXChannel', { channel: 2 }],
        wheel: ['PaletteSampler', { palette: 'rainbow' }],
        fill: ['SolidColor'],
      },
      wires: [
        'dmx.dmx > dimmer.dmx',
        'dmx.dmx > colour.dmx',
        'dimmer.value > output.brightness',
        'colour.value > wheel.t',
        'wheel.color > fill.color',
      ],
      explanation: 'One DMX / Art-Net node receives universe 0. Two DMX Channel nodes patch it like a simple fixture: channel 1 is the dimmer, wired to the LED output’s Brightness, and channel 2 picks a colour from a rainbow palette for Solid Color.',
      preview: 'With nothing sending, both channels read 0 and the {output} is dark. Send universe 0 from a desk or app: raise channel 1 to bring the light up, and move channel 2 to sweep its colour.',
    }),
  },

  PowerMonitorInput: {
    overview: [
      'Power Monitor measures a supply rail with an INA219, INA226 or INA260 on the I2C bus: volts, amps, and the watts they make. Put it between the supply and a load — the supply on Vin+, the load on Vin−, and a shared ground.',
      'Overcurrent goes true while the current is above your limit, which is a quick way to warn, dim or shut down. Display carries the whole reading to a 7-Segment Display, OLED Display or TFT Display over one wire.',
      'Turn on Debug for a once-a-second printout of the raw readings on the serial monitor.',
      PREVIEW_STAND_IN,
    ],
    steps: [
      'Add the INA219, INA226 or INA260 board from the Hardware tab.',
      'Wire VCC, GND, SDA and SCL to the controller. Run the supply into Vin+ and the load out of Vin−, and join the load’s ground to the controller’s.',
      'Set the address to match the board’s A0/A1 jumpers.',
    ],
    outputs: {
      volts: 'Bus voltage on the load side, in volts.',
      amps: 'Current through the shunt, in amps.',
      watts: 'Volts times amps.',
      overcurrent: 'True while the current is above the Overcurrent limit.',
      display: 'The full reading for a display: volts, amps and watts on one wire.',
    },
    propertyNote: 'The limit only drives the Overcurrent output; it does not cut the power by itself.',
    example: example({
      featured: 'PowerMonitorInput',
      title: 'A power meter on a strip',
      nodes: {
        meter: ['PowerMonitorInput', { i2cAddress: '0x40', overcurrentAmps: 2.5 }],
        scale: ['MapRange', { inMin: 0, inMax: 3.2, outMin: 0, outMax: 1 }],
        bar: ['Gauge', { gaugeStyle: 'bar', direction: 'right', segments: 10, palette: 'heat', peakHold: 2 }],
        output: ['MatrixOutput', STRIP(30)],
      },
      wires: ['meter.amps > scale.value', 'scale.result > bar.value'],
      explanation: 'Power Monitor reads the load’s current. Map Range turns the INA219’s 0–3.2 A range into 0–1, and Gauge draws it as ten blocks along the strip, from cool red to white-hot, with a marker that holds the peak for two seconds.',
      preview: 'The {output} lights a few blocks for the resting current. Drag the amps slider on the Power Monitor node up and the bar fills toward white.',
    }),
  },

  RTCInput: {
    overview: [
      'Clock is the graph’s sense of time of day. It can seed itself from the moment the sketch was built, from the date and time you type, from an NTP server over the board’s network, or from a battery-backed clock module on the bench, such as a DS3231. Only the clock module needs a part; the other three work on any board.',
      'Its outputs cover every way a graph uses time: separate hour, minute and day fields, a seconds-of-day count, a weekend flag, one DateTime wire for clocks and formatters, and one Display wire for a panel. Valid, Synced and Stale say how far to trust the reading.',
      'The preview runs the clock the chosen source will produce on the board, so a Manual time starts ticking from the moment you enter it.',
    ],
    steps: [
      'Choose a time source. For NTP, choose the time zone here and set the Wi-Fi in the Board’s Network settings. A city zone changes its clocks on its daylight-saving dates; a fixed UTC offset never does. For Clock module, add a DS3231 or another clock module from the Hardware tab (under Inputs, in Clocks), or with Add clock module on the node, and wire it to the I2C pins the Build Diagram shows. The module keeps UTC, so choose the time zone here too, upload, and use Set from computer once.',
      'Wire DateTime to Clock Display, Format Date/Time or a Schedule Trigger, and Display to a panel.',
    ],
    outputs: {
      display: 'The time for a 7-Segment Display, OLED Display or TFT Display, which then shows a clock.',
      dateTime: 'The complete reading — date, time and health — on one wire for Clock Display, Format Date/Time and Schedule Trigger.',
      valid: 'True once the clock holds a real time.',
      synced: 'True when the time comes from an authority: NTP, or a healthy clock module.',
      stale: 'True when the time should not be trusted: a Compile Time or Manual seed, NTP that has not synced recently, or a clock module that has lost its time or stopped answering.',
      hour: 'Hour of the day, 0 to 23.',
      minute: 'Minute, 0 to 59.',
      second: 'Second, 0 to 59.',
      weekday: 'Day of the week, 0 (Sunday) to 6 (Saturday).',
      day: 'Day of the month, 1 to 31.',
      month: 'Month, 1 to 12.',
      year: 'Four-digit year.',
      secondsOfDay: 'Seconds since midnight, 0 to 86399. Handy for smooth daily cycles.',
      weekend: 'True on Saturday and Sunday.',
    },
    propertyNote: 'Only the fields for the chosen source are used: the server for NTP, the time zone for NTP and a clock module, and the start fields for Manual. A clock module’s pins are its own, on the Hardware tab. The node shows only a few outputs; press more outputs on it to reach the rest.',
    example: example({
      featured: 'RTCInput',
      title: 'White light that follows the sun',
      nodes: {
        rtc: ['RTCInput', { timeSource: 'Compile Time' }],
        daylight: ['Expression', { formula: '1800 + 4700*(0.5 - 0.5*cos(a/86400*2*PI))' }],
        white: ['ColorTemperature'],
        fill: ['SolidColor'],
      },
      wires: ['rtc.secondsOfDay > daylight.a', 'daylight.result > white.kelvin', 'white.color > fill.color'],
      explanation: 'Clock counts seconds since midnight. Expression turns the day into a smooth curve — 1800 K at midnight, 6500 K at noon — and Color Temperature makes that white, so the light is candle-warm at night and daylight-cool at midday.',
      preview: 'The {output} is filled with the white for the current time: warm in the evening, cool around noon. Set a Manual time on the clock to jump through the day.',
    }),
  },

  MidiInput: {
    overview: [
      'MIDI listens to one note and one controller. Velocity is how hard that note was struck, from 0 to 1, Gate is true while it is held, and CC is the controller’s last value, also 0 to 1.',
      'In the browser it reads any controller the Web MIDI API can see. Set Source to DIN (UART) and the uploaded sketch reads the MIDI Interface on the bench as well, so a keyboard can play the finished build.',
      'Channel 0 listens to every channel; 1 to 16 hears only that channel, in the preview as on the board. Use several MIDI nodes to map several keys or knobs.',
      'With no controller to hand, the node’s Play note pad and CC slider send the same messages a keyboard would, on the node’s channel.',
    ],
    steps: [
      'For the preview, plug a MIDI controller into your computer and allow MIDI access, or play the node’s own pad and slider.',
      'For the board, set Source to DIN (UART) and add the MIDI FeatherWing from the Hardware tab (or press Add MIDI interface on the node). Its RX pin and UART are assigned for you, and every MIDI node set to DIN reads the one jack.',
    ],
    outputs: {
      note: 'How hard the watched note was struck, 0 to 1. Returns to 0 on release.',
      gate: 'True while the watched note is held.',
      cc: 'The watched controller’s last value, 0 to 1.',
    },
    propertyNote: 'Note and CC choose what to listen for. Source chooses where the board hears them; the DIN wiring belongs to the MIDI Interface on the bench, which takes a UART no other part reads.',
    example: example({
      featured: 'MidiInput',
      title: 'Play a storm at sea from a keyboard',
      nodes: {
        keys: ['MidiInput', { note: 60, cc: 1 }],
        storm: ['MapRange', { inMin: 0, inMax: 1, outMin: 1, outMax: 40 }],
        bolt: ['Lightning', { color: '#dfe8ff' }],
        sea: ['Pacifica', { palette: 'deepsea', speed: 0.3 }],
        mix: ['Blend', { blendMode: 'screen', amount: 1 }],
      },
      wires: [
        'keys.gate > bolt.trigger',
        'keys.cc > storm.value',
        'storm.result > bolt.rate',
        'sea.frame > mix.a',
        'bolt.frame > mix.b',
      ],
      explanation: 'MIDI watches middle C: each press fires a lightning strike. The mod wheel, through Map Range, sets how often the storm strikes on its own, from once a minute to forty. Blend screens the flashes over a dark Pacifica sea.',
      preview: 'The {output} shows a deep blue sea. Play middle C to throw lightning across it, and push the mod wheel up to let the storm rage.',
    }),
  },

  DdpInput: {
    overview: [
      'DDP Input receives a whole frame over the network using DDP, the protocol xLights, LedFx and WLED send. The sender does the drawing; this node puts the pixels into the graph, where you can still process them.',
      'Pixels arrive in row order, the way xLights addresses a matrix by default. Bytes not yet received read black.',
      'In the preview, the local build tools listen on the same UDP port; point your sender at this computer. On the board, the sketch joins Wi-Fi and listens on that port.',
    ],
    steps: [
      'Set the network in the Board’s Network settings: Wi-Fi, hostname, and DHCP or a fixed address.',
      'In the sender, add a DDP output aimed at the board’s address on port 4048, sized to your matrix.',
    ],
    outputs: {
      frame: 'The most recent frame the sender delivered. It holds the last picture when the stream stops.',
      live: 'True while frames are arriving, and false two seconds after the last one. Use it to switch to your own pattern between songs.',
    },
    propertyNote: 'The port must match the sender’s; 4048 is DDP’s standard port.',
    example: example({
      featured: 'DdpInput',
      title: 'Your own pattern between songs',
      nodes: {
        ddp: ['DdpInput', { udpPort: 4048 }],
        idle: ['Pacifica'],
        choose: ['FrameSwitch'],
      },
      wires: ['idle.frame > choose.a', 'ddp.frame > choose.b', 'ddp.live > choose.select'],
      explanation: 'DDP Input brings in frames from xLights or LedFx. Its Live output goes true while frames arrive, so Frame Switch shows the stream then and Pacifica the rest of the time. When the sender stops between songs, the board goes back to its own pattern two seconds later instead of freezing on the last frame.',
      preview: 'With nothing streaming, the {output} shows Pacifica’s ocean. Start a DDP stream aimed at this computer and the sequence takes over; stop it and Pacifica returns.',
    }),
  },

  EspNowInput: {
    overview: [
      'ESP-NOW Input receives one number that another ESP board broadcasts, with no router and no password. Use it when a sketch you wrote already measures something, such as a room’s light level, and every Design Studio board in range should follow it.',
      'The node only listens, and only to numbers from 0 to 1. Divide your own reading before you send it: a level from 0 to 255 is sent as level / 255.',
      'Nothing checks who is sending, so anyone in radio range who knows the packet can send a value too. Do not use it for anything that must be safe or private.',
      'It needs an ESP32 with a radio (classic, S2, S3, C3 or C6) or an ESP8266, and it cannot share a board with a board link between two boards of one project.',
    ],
    steps: [
      'Add the node and pick a Channel from 1 to 13. Several values can share a channel: give each its own Value number.',
      'Click Copy sender code on the node. The code already holds that node’s channel and value number.',
      'Paste it into your other board’s sketch, put your own reading in studioSend(), and upload that sketch.',
      'If either board joins Wi-Fi, the router decides its channel. Set the router to a fixed channel and use the same number on the other board.',
    ],
    code: {
      title: 'Code for the sending board',
      intro: 'A complete ESP32 sketch, with channel 1 and value number 1. To add it to a sketch you have, copy everything above setup(), call studioBegin() once in your setup() and studioSend() in your loop().',
      text: espNowSenderSketch(),
    },
    outputs: {
      value: 'The number last received, from 0 to 1. Values outside that range are held to its ends.',
      connected: 'True while packets keep arriving, and false once the timeout passes without one.',
    },
    propertyNote: 'Send more often than the Timeout, even when the value has not changed. The code sends five times a second. When lost chooses what Value reads after the sender goes quiet: the last number received, or Fallback. Fallback is also read before the first packet arrives.',
    example: example({
      featured: 'EspNowInput',
      title: 'Lights that follow the room',
      nodes: {
        room: ['EspNowInput'],
        level: ['MapRange', { inMin: 0, inMax: 1, outMin: 0.1, outMax: 1 }],
        waves: ['Pacifica'],
        dim: ['BrightnessMod'],
      },
      wires: ['room.value > level.value', 'waves.frame > dim.frame', 'level.result > dim.brightness'],
      explanation: 'Another board measures the light in the room and sends it, and ESP-NOW Input reads it. Map Range keeps a dim room from turning the picture off altogether, and Brightness applies the result to Pacifica.',
      preview: 'Drag the slider on ESP-NOW Input to play the part of the other board. The {output} dims and brightens with it.',
    }),
  },
  HomeAssistantInput: {
    overview: [
      'Home Assistant makes the board a light in Home Assistant: a switch, a brightness slider and a list of effects. The effects are names you type, or the patterns of a show. It talks MQTT, and Home Assistant finds the light by itself through MQTT discovery, so there is no YAML to write.',
      'Wire Controls into the Controls of a Pattern Slideshow or a Music Player and the effect list becomes that show’s patterns. Choose one in Home Assistant and the show plays it with its own transition, then carries on from there. Home Assistant shows the pattern that is playing, also when the show moves on by itself or a button on the board steps it.',
      'You need an MQTT broker that Home Assistant already uses, such as its Mosquitto add-on, and an ESP32 on the same network. The browser cannot reach a broker, so in the preview the switch, the slider and the list on the node stand in for Home Assistant.',
      'The broker’s address, user name and password are stored in this browser only, never in the project file or a share link. The sketch holds them as plain text and sends them without encryption, and anyone who can publish to your broker can control the light. Give the board a broker account of its own, and keep the broker on your home network.',
      'The light has no colour control, and it does not remember its state through a restart: it comes back at Start on and Start brightness and tells Home Assistant so.',
    ],
    steps: [
      'Add the node and wire what Home Assistant should control: On into the LED output’s Enabled, Brightness into its Brightness, and Effect into a number input such as a Palette Bank’s Index.',
      'Type a Name, then the effect names on the node, one a line. The first name is effect 0, the next is 1.',
      'To choose a show’s patterns instead, wire Controls into the Controls of a Pattern Slideshow or a Music Player, straight or through Player Controls. The effects are then the show’s patterns, by name, and the names typed on the node are not used.',
      'Click Network settings on the node. Enter the Wi-Fi name and password, then the MQTT broker’s address, port, user name and password.',
      'Upload. Once the board joins the network, the light appears in Home Assistant under Settings, Devices & services, MQTT.',
    ],
    outputs: {
      on: 'True while the light is switched on in Home Assistant.',
      brightness: 'The brightness set in Home Assistant, from 0 to 1, and 0 while the light is off. Wired alone into an LED output’s Brightness, it both dims the light and switches it.',
      effect: 'The position of the effect chosen in Home Assistant, counted from 0 in the node’s list. With Controls wired into a show, it is the position of the pattern the show is on.',
      controls: 'Wire into the Controls of a Pattern Slideshow or a Music Player, straight or through Player Controls. The show’s patterns become the light’s effects, the show plays the one chosen, and the light reports the one playing.',
    },
    propertyNote: 'Home Assistant is offered only what is wired: brightness when Brightness is read, and the effect list when Effect is read and the node names at least one effect, or when Controls drive a show. A pattern chosen in Home Assistant is a step to that pattern: the show plays its transition, gives the pattern a whole hold, then moves on as usual. A show in Sequence order plays its own steps, so it plays no pattern chosen, and Home Assistant still shows the one playing. Behind a Pattern Set Switch, only a pattern of the set in play is played. Controls drive one show, and the light lists its first 255 patterns. Two patterns with the same name are listed as Name and Name (2). Start on and Start brightness apply until Home Assistant sends a command, and again after every restart. Each board identifies itself by its chip’s address, so two boards flashed from one project appear as two lights with the same name: rename one in Home Assistant. A light you stop using stays in Home Assistant, shown as unavailable, until you delete it there.',
    example: example({
      featured: 'HomeAssistantInput',
      title: 'A light Home Assistant can switch, dim and recolour',
      nodes: {
        home: ['HomeAssistantInput', { effects: ['Party', 'Ocean', 'Lava', 'Forest'] }],
        colours: ['PaletteBank'],
        plasma: ['Plasma'],
      },
      wires: [
        'home.on > output.enabled', 'home.brightness > output.brightness',
        'home.effect > colours.select', 'colours.palette > plasma.paletteIn',
      ],
      explanation: 'Home Assistant switches the light through Enabled and dims it through Brightness. Effect chooses one of the Palette Bank’s four palettes, which the node names in the same order, and Plasma draws with it.',
      preview: 'Use the switch, the slider and the effect list on the Home Assistant node to play the part of Home Assistant. The {output} turns off, dims and changes colour with them.',
    }),
  },
}
