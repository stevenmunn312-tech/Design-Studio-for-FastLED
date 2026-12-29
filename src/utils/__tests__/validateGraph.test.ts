import { afterEach, describe, it, expect } from 'vitest'
import { validateGraph, buildGraphDiagnostics, findPinConflicts, findPinRangeWarnings, findMatrixLayoutErrors, findPreviewOnlyWarnings, findScalarExpressionErrors, findBoardCompatibilityErrors, findBoardPinCompatibility, findExactBoardPinIssues, findHub75ConfigErrors, findHub75TopologyDiagnosticErrors, findFormulaErrors, findShowRequirementErrors, findDeployBlockingErrors, findPatternCountErrors, MAX_FIRMWARE_PATTERNS, estimatePowerLoad, estimateFirmwareRam, estimatePatternFirmwareRam, findFirmwareRamBudgetIssue, findMirroredOutputMismatches, findAudioCapabilityErrors, findPlayerControlMappingWarnings, findSharedControlSourceWarnings, findSignalRangeWarnings, findPanelEnableRecoveryIssues, DISPLAY_NODE_TYPES, DISPLAY_RAM_BYTES_BY_NODE_TYPE } from '../validateGraph'
import { BOARD_PROFILES } from '../../build/boards/boardProfiles'
import { rtcI2cPinsForProfile } from '../../build/pins/rtcPins'
import { OLED_PANEL_RAM_BYTES } from '../../codegen/displays/infoDisplayCpp'
import { SEGMENT_DISPLAY_RAM_BYTES } from '../../codegen/displays/segmentDisplayCpp'
import { TFT_PANEL_RAM_BYTES } from '../../codegen/displays/tftDisplayCpp'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { createDisplayDocument } from '../../state/displays/displayEditor'
import { applyDisplayTemplate } from '../../state/displays/displayTemplates'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { useNetworkCredentialsStore } from '../../state/peripherals/networkCredentials'
import type { GroupRegistry } from '../../state/evaluator/types'
import { FIRST_BUTTON_HANDLE, singleButtonRow } from '../../state/player/buttonBank'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: nodeType, nodeType, category: 'pattern', properties, inputs: [], outputs: [] },
  } as unknown as StudioNode
}

function edge(id: string, source: string, target: string, th: string): StudioEdge {
  return { id, source, target, sourceHandle: 'frame', targetHandle: th } as unknown as StudioEdge
}

/** A node carrying its real library ports, for checks that read port labels. */
function libraryNode(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const def = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: {
      label: def.label, nodeType, category: def.category,
      properties, inputs: def.inputs, outputs: def.outputs,
    },
  } as unknown as StudioNode
}

describe('validateGraph', () => {
  it('warns when an absolute player setting and step buttons share a controls chain', () => {
    const first = node('controls-a', 'ControlMap')
    const second = node('controls-b', 'ControlMap')
    const pot = node('volume-pot', 'Potentiometer')
    const button = node('volume-up', 'Button')
    const wires = [
      edge('pot-volume', pot.id, first.id, 'volume'),
      edge('chain', first.id, second.id, 'controlsIn'),
      edge('button-volume', button.id, second.id, 'volumeUp'),
    ]

    expect(findPlayerControlMappingWarnings([first, second, pot, button], wires)).toEqual([
      expect.stringMatching(/Volume has both an absolute control and up\/down buttons.*absolute control will override/),
    ])
    expect(buildGraphDiagnostics([first, second, pot, button], wires)).toContainEqual(expect.objectContaining({
      severity: 'warning',
      title: 'Volume controls conflict',
      nodeIds: expect.arrayContaining([first.id, second.id]),
    }))
  })

  it('catches one control given two jobs, however the graph got there', () => {
    // The picker declines to mint a second port from a source that already
    // has one, so this is for the ways a graph arrives at it anyway: a load, a
    // paste, or a wire dragged onto a port another control had already minted.
    const button = libraryNode('btn', 'ButtonBank', { buttons: singleButtonRow(0) })
    const controls = libraryNode('controls', 'ControlMap', {
      controls: ['brightnessUp', 'brightnessDown'],
    })
    const wires = [
      { id: 'up', source: 'btn', sourceHandle: FIRST_BUTTON_HANDLE, target: 'controls', targetHandle: 'brightnessUp' },
      { id: 'down', source: 'btn', sourceHandle: FIRST_BUTTON_HANDLE, target: 'controls', targetHandle: 'brightnessDown' },
    ] as unknown as StudioEdge[]

    const warnings = findSharedControlSourceWarnings([button, controls], wires)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Brightness Up, Brightness Down')
    expect(warnings[0]).toContain('One press cannot mean two things')
    expect(buildGraphDiagnostics([button, controls], wires)).toContainEqual(expect.objectContaining({
      id: 'shared-control-source-0', severity: 'warning', title: 'One control has two jobs',
    }))
  })

  it('leaves two controls each doing one job alone', () => {
    const one = libraryNode('one', 'ButtonBank', { buttons: singleButtonRow(0) })
    const two = libraryNode('two', 'ButtonBank', { buttons: singleButtonRow(0) })
    const controls = libraryNode('controls', 'ControlMap', {
      controls: ['brightnessUp', 'brightnessDown'],
    })
    const wires = [
      { id: 'up', source: 'one', sourceHandle: FIRST_BUTTON_HANDLE, target: 'controls', targetHandle: 'brightnessUp' },
      { id: 'down', source: 'two', sourceHandle: FIRST_BUTTON_HANDLE, target: 'controls', targetHandle: 'brightnessDown' },
    ] as unknown as StudioEdge[]
    expect(findSharedControlSourceWarnings([one, two, controls], wires)).toEqual([])
  })

  it('rejects one action source routed both directly and through Player Controls', () => {
    const solid = libraryNode('solid', 'SolidColor')
    const button = libraryNode('btn', 'ButtonBank', { buttons: singleButtonRow(0) })
    const controls = libraryNode('controls', 'ControlMap', { controls: ['ledToggle'] })
    const output = libraryNode('out', 'MatrixOutput')
    const wires = [
      { id: 'frame', source: solid.id, sourceHandle: 'frame', target: output.id, targetHandle: 'frame' },
      { id: 'bundle-action', source: button.id, sourceHandle: FIRST_BUTTON_HANDLE, target: controls.id, targetHandle: 'ledToggle' },
      { id: 'bundle', source: controls.id, sourceHandle: 'controls', target: output.id, targetHandle: 'controls' },
      { id: 'direct-action', source: button.id, sourceHandle: FIRST_BUTTON_HANDLE, target: output.id, targetHandle: 'ledToggle' },
    ] as unknown as StudioEdge[]

    expect(validateGraph([solid, button, controls, output], wires).errors).toContain(
      'LED On / Off reaches LED Matrix twice. Keep either the direct action wire or the Player Controls route for that source, not both.',
    )
    expect(buildGraphDiagnostics([solid, button, controls, output], wires)).toContainEqual(expect.objectContaining({
      id: 'direct-control-collision-out-ledToggle-btn-button-1',
      severity: 'error',
      title: 'LED On / Off reaches LED Matrix twice',
      nodeIds: ['btn', 'controls', 'out'],
    }))
  })

  it('allows separate controls to invoke the same action directly and through a bundle', () => {
    const solid = libraryNode('solid', 'SolidColor')
    const bundledButton = libraryNode('bundled', 'ButtonBank', { buttons: singleButtonRow(0) })
    const directButton = libraryNode('direct', 'ButtonBank', { buttons: singleButtonRow(0) })
    const controls = libraryNode('controls', 'ControlMap', { controls: ['ledToggle'] })
    const output = libraryNode('out', 'MatrixOutput')
    const wires = [
      { id: 'frame', source: solid.id, sourceHandle: 'frame', target: output.id, targetHandle: 'frame' },
      { id: 'bundle-action', source: bundledButton.id, sourceHandle: FIRST_BUTTON_HANDLE, target: controls.id, targetHandle: 'ledToggle' },
      { id: 'bundle', source: controls.id, sourceHandle: 'controls', target: output.id, targetHandle: 'controls' },
      { id: 'direct-action', source: directButton.id, sourceHandle: FIRST_BUTTON_HANDLE, target: output.id, targetHandle: 'ledToggle' },
    ] as unknown as StudioEdge[]

    expect(validateGraph([solid, bundledButton, directButton, controls, output], wires).errors)
      .not.toContainEqual(expect.stringContaining('reaches LED Matrix twice'))
    expect(buildGraphDiagnostics([solid, bundledButton, directButton, controls, output], wires))
      .not.toContainEqual(expect.objectContaining({ id: expect.stringContaining('direct-control-collision') }))
  })

  it('names a 0-1 signal wired into an input that reads some other domain', () => {
    // The graph looks right, nothing errors, and the fire never lights: the
    // band sets Sparking to about 1 out of 255. Only this check can say so.
    const fft = libraryNode('fft', 'FFTAnalyzer')
    const fire = libraryNode('fire', 'Fire', { fireStyle: 'fire2012' })
    const wires = [
      { id: 'w', source: 'fft', sourceHandle: 'bass', target: 'fire', targetHandle: 'sparking' } as unknown as StudioEdge,
    ]

    expect(findSignalRangeWarnings([fft, fire], wires)).toEqual([
      expect.stringContaining('Insert a Map Range between them with In 0–1 and Out 0–255.'),
    ])
    expect(findSignalRangeWarnings([fft, fire], wires)[0])
      .toContain('FFT Analyzer Bass carries 0–1')
    expect(buildGraphDiagnostics([fft, fire], wires)).toContainEqual(expect.objectContaining({
      id: 'signal-range-w',
      severity: 'warning',
      title: 'Fire Sparking reads 0–255, not 0–1',
      nodeIds: ['fire', 'fft'],
      // The repair is named *and* carried, so the drawer can perform it
      // rather than open the node library and leave the rest to the user.
      action: 'insert-map-range',
      repair: { kind: 'signal-range', edgeId: 'w', outMin: 0, outMax: 255 },
    }))
  })

  it('leaves alone the wires that need no scaling', () => {
    const fft = libraryNode('fft', 'FFTAnalyzer')
    // Plasma's Speed is one of the inputs the evaluator denormalises for you,
    // and Fire's Intensity is genuinely 0-1.
    const plasma = libraryNode('plasma', 'Plasma')
    const fire = libraryNode('fire', 'Fire')
    const map = libraryNode('map', 'MapRange')
    const wires = [
      { id: 'a', source: 'fft', sourceHandle: 'bass', target: 'plasma', targetHandle: 'speed' },
      { id: 'b', source: 'fft', sourceHandle: 'mids', target: 'fire', targetHandle: 'intensity' },
      { id: 'c', source: 'fft', sourceHandle: 'treble', target: 'map', targetHandle: 'value' },
      // An already-scaled signal is not a normalised source, so it says nothing.
      { id: 'd', source: 'map', sourceHandle: 'result', target: 'fire', targetHandle: 'sparking' },
    ] as unknown as StudioEdge[]

    expect(findSignalRangeWarnings([fft, plasma, fire, map], wires)).toEqual([])
  })

  it('allows absolute and step player settings in separate controls domains', () => {
    const volume = node('volume-controls', 'ControlMap')
    const brightness = node('brightness-controls', 'ControlMap')
    const pot = node('pot', 'Potentiometer')
    const button = node('button', 'Button')
    const wires = [
      edge('pot-volume', pot.id, volume.id, 'volume'),
      edge('button-volume', button.id, brightness.id, 'volumeDown'),
    ]

    expect(findPlayerControlMappingWarnings([volume, brightness, pot, button], wires)).toEqual([])
  })

  it('requires a used Audio capability to resolve to hardware', () => {
    const audio = node('audio', 'Audio')
    const wires = [edge('audio-edge', 'audio', 'fft', 'audio')]

    expect(findAudioCapabilityErrors([audio], wires)).toEqual([
      'Audio has no attached source — add a microphone, line-in ADC, or SD music player, or choose an available source',
    ])
    expect(buildGraphDiagnostics([audio], wires)).toContainEqual(expect.objectContaining({
      id: 'audio-source',
      severity: 'error',
      propertyKey: 'sourceId',
      nodeIds: ['audio'],
    }))

    const microphone = node('mic', 'MicInput', { partId: 'inmp441' })
    expect(findAudioCapabilityErrors([audio, microphone], wires)).toEqual([])
  })

  it('accepts an enabled standalone Stereo VU Meter as the physical LED output', () => {
    const meter = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: 5, rightDataPin: 6,
    })
    const audioWire = edge('audio-vu', 'audio-source', meter.id, 'audio')

    expect(validateGraph([meter], [audioWire]).errors).not.toContain('LED output is missing')
    expect(buildGraphDiagnostics([meter], [audioWire])).not.toContainEqual(expect.objectContaining({
      id: 'missing-MatrixOutput',
    }))
  })

  it('accepts an RTC wired to a display without requiring an LED output', () => {
    const rtc = libraryNode('rtc', 'RTCInput')
    const panel = libraryNode('panel', 'TransportDisplay', { enabled: true })
    const displayWire = {
      id: 'rtc-panel', source: rtc.id, sourceHandle: 'display',
      target: panel.id, targetHandle: 'display',
    } as StudioEdge

    expect(validateGraph([rtc, panel], [displayWire]).errors).not.toContain('LED output is missing')
    expect(buildGraphDiagnostics([rtc, panel], [displayWire])).not.toContainEqual(expect.objectContaining({
      id: 'missing-MatrixOutput',
    }))
  })

  it('accepts a lit RGB strip load, or a Frame Stream with a frame, as the output', () => {
    const strip = [node('hue', 'HueCycle'), node('strip', 'PowerSwitchOutput', { partId: 'yynmos-4-lr7843-mosfet-module', loadType: 'rgb' })]
    expect(validateGraph(strip, [edge('hue-strip', 'hue', 'strip', 'color')]).errors).not.toContain('LED output is missing')
    expect(validateGraph(strip, []).errors).toContain('LED output is missing')

    const stream = [node('fire', 'Fire'), node('send', 'StreamOutput')]
    expect(validateGraph(stream, [edge('fire-send', 'fire', 'send', 'frame')]).errors).not.toContain('LED output is missing')
    expect(validateGraph(stream, []).errors).toContain('LED output is missing')
  })

  it('does not count a disabled standalone Stereo VU Meter as an active output', () => {
    const meter = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: false, leftDataPin: 5, rightDataPin: 6,
    })

    expect(validateGraph([meter], []).errors).toContain('LED output is missing')
    expect(buildGraphDiagnostics([meter], [])).toContainEqual(expect.objectContaining({
      id: 'missing-MatrixOutput',
    }))
  })

  it('rejects missing or malformed Stereo VU Meter GPIOs before generation', () => {
    const meter = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: undefined, rightDataPin: 5.5,
    })
    const errors = validateGraph([meter], [edge('audio-vu', 'audio-source', meter.id, 'audio')]).errors

    expect(errors).toContainEqual(expect.stringMatching(/left data pin is missing or invalid/))
    expect(errors).toContainEqual(expect.stringMatching(/right data pin is missing or invalid/))
  })

  it('accepts a clocked chipset on a Stereo VU Meter once both clock pins are usable', () => {
    const wire = (meter: StudioNode) => [edge('audio-vu', 'audio-source', meter.id, 'audio')]
    const clocked = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: 5, rightDataPin: 6, leftClockPin: 18, rightClockPin: 19, chipset: 'APA102',
    })
    expect(validateGraph([clocked], wire(clocked)).errors).toEqual([])

    const missingClock = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: 5, rightDataPin: 6, leftClockPin: 5.5, chipset: 'APA102',
    })
    const errors = validateGraph([missingClock], wire(missingClock)).errors
    expect(errors).toContainEqual(expect.stringMatching(/left clock pin is missing or invalid — APA102 needs a clock line/))
    expect(errors).toContainEqual(expect.stringMatching(/right clock pin is missing or invalid/))

    // A clockless rail never reads the clock pins, so garbage there is not an error.
    const clockless = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: 5, rightDataPin: 6, leftClockPin: 5.5, chipset: 'WS2812B',
    })
    expect(validateGraph([clockless], wire(clockless)).errors).toEqual([])

    const hub75 = node('vu', 'StereoVuMeter', {
      targetOutputId: '', enabled: true, leftDataPin: 5, rightDataPin: 6, chipset: 'HUB75',
    })
    expect(validateGraph([hub75], wire(hub75)).errors)
      .toContain('StereoVuMeter uses unsupported chipset HUB75 — choose an addressable chipset for both rails')
  })

  it('limits PCM1802 line-in firmware to ESP32-S3', () => {
    const lineIn = node('line', 'LineInput')
    expect(findBoardCompatibilityErrors([lineIn], 'esp32:esp32:esp32s3')).toEqual([])
    expect(findBoardCompatibilityErrors([lineIn], 'esp32:esp32:esp32')).toContain(
      'PCM1802 line-in firmware currently requires an ESP32-S3 board so Studio can generate its synchronized MCLK/BCLK/LRCLK receive path',
    )
  })

  it('returns node-attributed diagnostics with a concrete fix', () => {
    const nodes = [
      node('random', 'Random', { min: 0, max: 'not_valid(' }),
      node('out', 'MatrixOutput', { width: 8, height: 8 }),
    ]
    const diagnostics = buildGraphDiagnostics(nodes, [edge('e1', 'random', 'out', 'frame')], {
      selectedFqbn: 'esp32:esp32:esp32s3',
    })

    expect(diagnostics).toContainEqual(expect.objectContaining({
      id: 'random-expression-max',
      severity: 'error',
      category: 'expression',
      nodeIds: ['random'],
      propertyKey: 'max',
      fix: expect.stringMatching(/valid expression/),
    }))
  })

  // SD Card is portless and the LED output has no SD Card input, so a card on
  // the bench must not turn the fix into wiring an input that does not exist.
  it('asks for a Frame on an unwired LED output, card on the bench or not', () => {
    const nodes = [node('sd', 'SDCard'), node('out', 'MatrixOutput', { width: 8, height: 8 })]
    const issue = buildGraphDiagnostics(nodes, [], { selectedFqbn: 'esp32:esp32:esp32s3' })
      .find((entry) => entry.id === 'out-input')
    expect(issue).toMatchObject({
      severity: 'error',
      message: 'No Frame signal reaches the output.',
      fix: 'Connect a pattern’s Frame output to the LED output.',
    })
  })

  it('targets Group Output while editing a group subgraph', () => {
    const nodes = [node('pattern', 'SolidColor'), node('group-out', 'GroupOutput')]
    const diagnostics = buildGraphDiagnostics(nodes, [edge('e1', 'pattern', 'group-out', 'frame')], { target: 'group' })

    expect(diagnostics.some((issue) => issue.id === 'missing-MatrixOutput')).toBe(false)
    expect(diagnostics.some((issue) => issue.id === 'group-out-input')).toBe(false)
  })

  it('attributes pin and board conflicts to every affected node', () => {
    const nodes = [
      node('mic', 'MicInput', { i2sWs: 5, i2sSck: 40, i2sSd: 41 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    const diagnostics = buildGraphDiagnostics(nodes, [edge('e1', 'mic', 'out', 'frame')], {
      selectedFqbn: 'arduino:avr:uno',
    })

    expect(diagnostics).toContainEqual(expect.objectContaining({ id: 'pin-5', nodeIds: ['mic', 'out'] }))
    expect(diagnostics).toContainEqual(expect.objectContaining({
      id: 'mic-board', nodeIds: ['mic'], action: 'choose-board',
    }))
  })

  it('reports two I2C devices at one address rather than blaming their shared pins', () => {
    const nodes = [
      node('rtc-a', 'RtcModule', { sdaPin: 21, sclPin: 22 }),
      node('rtc-b', 'RtcModule', { sdaPin: 21, sclPin: 22 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    const conflicts = findPinConflicts(nodes, [])
    // The shared bus lines themselves are correct wiring and must not be named.
    expect(conflicts.some((text) => text.includes('GPIO 21'))).toBe(false)
    expect(conflicts).toContainEqual(expect.stringContaining('I2C address 0x68'))
    expect(buildGraphDiagnostics(nodes, [])).toContainEqual(expect.objectContaining({
      id: 'i2c-address-104', severity: 'error', category: 'pins',
    }))
  })

  it('reports a chip select claimed twice as a select fault, not a generic duplicate', () => {
    const nodes = [
      node('sd', 'SDCard', { sdCsPin: 5, sdSckPin: 18, sdMosiPin: 23, sdMisoPin: 19 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    // An LED data pin is exclusive, so meeting a chip select on GPIO 5 is a
    // real fault — and one whose repair is not "give them unique numbers".
    expect(findPinConflicts(nodes, [])).toContainEqual(expect.stringContaining('GPIO 5'))
  })

  it('reports each disconnected node separately', () => {
    const nodes = [node('a', 'Plasma'), node('b', 'Blur2D'), node('out', 'MatrixOutput')]
    const diagnostics = buildGraphDiagnostics(nodes, [], { selectedFqbn: 'esp32:esp32:esp32s3' })

    expect(diagnostics.filter((issue) => issue.id.endsWith('-disconnected')).map((issue) => issue.nodeIds[0]))
      .toEqual(['a', 'b'])
  })

  /*
   * The one module refused on boards that take the others: its capture fix is
   * documented only for the classic ESP32's I2S block. The refusal says why,
   * in both views, rather than the generic "does not work".
   */
  it('refuses the SPH0645LM4H off classic ESP32, and says why', () => {
    const sph = [node('mic', 'MicInput', { partId: 'sph0645lm4h-i2s-microphone' })]
    for (const fqbn of ['esp32:esp32:esp32', 'esp32:esp32:esp32doit-devkit-v1']) {
      expect(findBoardCompatibilityErrors(sph, fqbn), fqbn).toEqual([])
    }
    for (const fqbn of ['esp32:esp32:esp32s3', 'teensy:avr:teensy40', 'rp2040:rp2040:rpipico']) {
      expect(findBoardCompatibilityErrors(sph, fqbn), fqbn).toEqual([
        'The SPH0645LM4H microphone needs a classic ESP32: its timing fix is documented only for that chip',
      ])
    }
    const diagnostic = buildGraphDiagnostics(sph, [], { selectedFqbn: 'esp32:esp32:esp32s3' })
      .find((entry) => entry.id === 'mic-board')
    expect(diagnostic?.message).toMatch(/needs a classic ESP32/)
    // Another module on the same board is unaffected.
    expect(findBoardCompatibilityErrors([node('mic', 'MicInput')], 'esp32:esp32:esp32s3')).toEqual([])
  })

  it('allows I2S-capable boards and blocks incompatible boards', () => {
    const nodes = [node('mic', 'MicInput')]
    expect(findBoardCompatibilityErrors(nodes, 'arduino:avr:uno')).toEqual([
      'The INMP441 microphone does not work with this board',
    ])
    // The refusal names the module on the graph, since the board refuses each
    // of the three the same way and a wrong name sends the reader to their
    // wiring rather than to Board & Port.
    const ics = [node('mic', 'MicInput', { partId: 'ics-43434-i2s-microphone' })]
    expect(findBoardCompatibilityErrors(ics, 'arduino:avr:uno')).toEqual([
      'The ICS-43434 microphone does not work with this board',
    ])
    for (const fqbn of [
      'esp32:esp32:esp32s3',
      'teensy:avr:teensy40',
      'rp2040:rp2040:rpipico',
      'adafruit:samd:adafruit_feather_m4',
      'STMicroelectronics:stm32:blackpill_f411ce',
    ]) {
      expect(findBoardCompatibilityErrors(nodes, fqbn)).toEqual([])
    }
    expect(findBoardCompatibilityErrors([], 'arduino:avr:uno')).toEqual([])
  })

  it('leaves the show’s audio hardware to findShowRequirementErrors', () => {
    /*
     * Two rules used to live here and both have moved.
     *
     * "Internal DAC on a board without one" can no longer be expressed: the
     * output mode is derived from the parts, and `internalDac` is only ever
     * chosen on a board that has one.
     *
     * "A card full of music and nothing to play it through" is now asked of
     * every show, not only of boards with no DAC to fall back on — the player
     * emits code for a specific module, so the module has to be on the bench.
     * It belongs with the show's other missing-part errors, and having it in
     * two places let one bench report it twice.
     */
    const cardOnly = [node('sd', 'SDCard')]
    expect(findBoardCompatibilityErrors(cardOnly, 'esp32:esp32:esp32s3')).toEqual([])
    expect(findBoardCompatibilityErrors(cardOnly, 'esp32:esp32:esp32')).toEqual([])
    expect(findBoardCompatibilityErrors([], 'esp32:esp32:esp32s3')).toEqual([])
  })

  it('refuses a show with nothing to turn the song into sound', () => {
    // The board's own pins are not an answer: an I2S amplifier, an I2S DAC and
    // an analog amp are three parts wired three ways, and the player generates
    // code for whichever one is actually there. Inferring it from what the
    // board could theoretically do produced a confident sketch for hardware
    // nobody had described — and, on a classic ESP32, silently assumed a DAC
    // path with nothing plugged into it.
    const show = [
      node('pg', 'PerformanceGenerator'),
      node('sd', 'SDCard'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    expect(validateGraph(show, edges, 'esp32:esp32:esp32').errors
      .some((e) => e.includes('nothing to play the song through'))).toBe(true)

    // With a module on the bench there is something to generate for.
    expect(validateGraph([...show, node('amp', 'Amplifier')], edges, 'esp32:esp32:esp32').errors)
      .toHaveLength(0)
  })

  it('refuses a power amplifier with no DAC to feed it, on every board', () => {
    // The part is present and still cannot make a sound: it takes line level,
    // and the board's own DAC is silent under the pinned audio library, the
    // classic ESP32's included.
    const show = [
      node('pg', 'PerformanceGenerator'),
      node('sd', 'SDCard'),
      node('out', 'MatrixOutput'),
      node('amp', 'PowerAmplifier', { partId: 'pam8403-3w-stereo-amplifier' }),
    ]
    const edges = [
      { id: 'e', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    for (const fqbn of ['esp32:esp32:esp32s3', 'esp32:esp32:esp32', '']) {
      expect(validateGraph(show, edges, fqbn).errors
        .some((e) => e.includes('This power amplifier needs a DAC')), fqbn).toBe(true)
    }
    // A DAC in the chain is the fix the message names, and it works on the S3.
    const chained = [...show, node('dac', 'Amplifier', { model: 'pcm5102a-i2s-dac' })]
    expect(validateGraph(chained, edges, 'esp32:esp32:esp32s3').errors).toHaveLength(0)
  })

  it('refuses a speaker amplifier feeding a power amplifier, in both views', () => {
    const nodes = [
      node('out', 'MatrixOutput'),
      node('amp', 'Amplifier', { model: 'max98357a-i2s-amplifier' }),
      node('power', 'PowerAmplifier', { partId: 'dx-0809-stereo-amplifier' }),
    ]
    const errors = validateGraph(nodes, [], 'esp32:esp32:esp32s3').errors
    expect(errors.some((e) => e.includes('A speaker amplifier cannot feed a power amplifier'))).toBe(true)
    const diagnostic = buildGraphDiagnostics(nodes, [], { selectedFqbn: 'esp32:esp32:esp32s3' })
      .find((entry) => entry.id === 'power-speaker-feed')
    expect(diagnostic?.severity).toBe('error')
    expect(diagnostic?.nodeIds).toEqual(['power', 'amp'])
    expect(diagnostic?.fix).toMatch(/PCM5102A or UDA1334A/)
  })

  it('blocks HUB75 on boards without the LCD-mode DMA peripheral', () => {
    const nodes = [node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' })]
    for (const fqbn of ['esp32:esp32:esp32', 'esp32:esp32:esp32doit-devkit-v1', 'esp32:esp32:esp32s2', 'esp32:esp32:esp32s3']) {
      // The 30-pin DevKit v1 still reports a separate pin error — HUB75's
      // default clock pin is GPIO0, which that board doesn't bring to a header
      // pad — so assert on the support message rather than an empty list.
      expect(findBoardCompatibilityErrors(nodes, fqbn)).not.toEqual(expect.arrayContaining([
        expect.stringMatching(/HUB75 output requires/),
      ]))
    }
    for (const fqbn of ['esp32:esp32:esp32c3', 'esp32:esp32:esp32c6', 'esp32:esp32:esp32h2', 'esp8266:esp8266:nodemcuv2', 'arduino:avr:uno']) {
      // The default HUB75 pins may also collide with that specific
      // (already-rejected) board's own GPIO table — harmless noise on top of
      // the one message that actually matters, so just require it's present.
      expect(findBoardCompatibilityErrors(nodes, fqbn)).toEqual(expect.arrayContaining([
        expect.stringMatching(/HUB75 output requires a classic ESP32, ESP32-S2, or ESP32-S3/),
      ]))
    }
    // No board selected yet, or an addressable chipset: no HUB75-specific error.
    expect(findBoardCompatibilityErrors(nodes, '')).toEqual([])
    expect(findBoardCompatibilityErrors([node('out', 'MatrixOutput', { chipset: 'WS2812B' })], 'esp32:esp32:esp32c3')).toEqual([])
  })

  it('allows a single HUB75 Matrix Output route with default layout', () => {
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { chipset: 'WS2812B' })])).toEqual([])
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' })])).toEqual([])
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'matrix', supersample: false })])).toEqual([])

    const nodes = [
      node('sc', 'SolidColor'),
      node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' }),
    ]
    const edges = [edge('e1', 'sc', 'out', 'frame')]
    const { errors } = validateGraph(nodes, edges)
    expect(errors.some((e) => e.toLowerCase().includes('hub75'))).toBe(false)

    const diagnostics = buildGraphDiagnostics(nodes, edges)
    expect(diagnostics.some((d) => d.id === 'out-hub75-config')).toBe(false)
  })

  it('allows an unrotated single-row HUB75 panel chain', () => {
    // The DMA library's base class already addresses a horizontal chain
    // directly (PIXELS_PER_ROW = mx_width * chain_length) — no
    // VirtualMatrixPanel_T wrapper needed for tilesY === 1.
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'panels', tilesX: 3, tilesY: 1 })])).toEqual([])
    // tilesY defaults to 1 when unset.
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'panels', tilesX: 2 })])).toEqual([])
  })

  it('allows an unrotated folded 2D HUB75 panel grid', () => {
    // VirtualMatrixPanel_T wraps the base DMA display to address a folded
    // multi-row chain of panels — confirmed against the real vendored
    // header/example at the pinned tag, so tilesY > 1 is no longer blocked.
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2 })])).toEqual([])

    const diagnostics = buildGraphDiagnostics(
      [node('sc', 'SolidColor'), node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2 })],
      [edge('e1', 'sc', 'out', 'frame')],
    )
    expect(diagnostics.some((d) => d.id === 'out-hub75-config')).toBe(false)
  })

  it('allows per-panel rotation within a square-tile HUB75 chain', () => {
    expect(findHub75ConfigErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 16, height: 8, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 1, tileRotations: '0,90' }),
    ])).toEqual([])
  })

  it('allows per-panel rotation within a square-tile 2D HUB75 panel grid', () => {
    expect(findHub75ConfigErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 16, height: 16, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2, tileRotations: '0,0,0,90' }),
    ])).toEqual([])
  })

  it('allows the dedicated topology diagnostic for a valid folded serpentine HUB75 grid', () => {
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', {
        form: 'hub75', width: 64, height: 64, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2,
        tileSerpentine: true, tileRotations: '0,90,180,270',
      }),
    ], 'out')).toEqual([])
  })

  it('explains when the dedicated topology diagnostic does not apply', () => {
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', { width: 64, height: 64, chipset: 'WS2812B', layout: 'panels', tilesX: 2, tilesY: 2 }),
    ])).toEqual([expect.stringMatching(/form to HUB75 Panel/)])
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 64, chipset: 'HUB75', layout: 'matrix' }),
    ])).toEqual([expect.stringMatching(/layout to Panels/)])
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 32, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 1 }),
    ])).toEqual([expect.stringMatching(/Panels Y to at least 2/)])
  })

  it('reuses layout and HUB75 shape validation for the topology diagnostic', () => {
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 63, height: 64, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2 }),
    ])).toEqual([expect.stringMatching(/can't be divided into 2×2 equal tiles/)])
    expect(findHub75TopologyDiagnosticErrors([
      node('out', 'MatrixOutput', {
        form: 'hub75', width: 128, height: 64, chipset: 'HUB75', layout: 'panels', tilesX: 2, tilesY: 2,
        tileRotations: '0,90,0,0',
      }),
    ])).toEqual([expect.stringMatching(/supports 90°\/270° per-panel rotation only when each panel tile is square/)])
  })

  it('blocks HUB75 quarter-turn panel rotation on non-square tiles', () => {
    const errors = findHub75ConfigErrors([
      node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 32, chipset: 'HUB75', layout: 'panels', tilesX: 1, tilesY: 1, tileRotations: '90' }),
    ])
    expect(errors).toEqual([expect.stringMatching(/supports 90°\/270° per-panel rotation only when each panel tile is square/)])
  })

  it('blocks HUB75 strip/custom layouts', () => {
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'strip' })])).toEqual([
      expect.stringMatching(/supports only the Matrix layout or a Panels chain/),
    ])
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', layout: 'custom' })])).toEqual([
      expect.stringMatching(/supports only the Matrix layout or a Panels chain/),
    ])
  })

  it('blocks HUB75 supersampling', () => {
    expect(findHub75ConfigErrors([node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', renderResolution: '2x smooth' })])).toEqual([
      expect.stringMatching(/doesn't support supersampling/),
    ])
  })

  it('blocks HUB75 combined with a second Matrix Output route', () => {
    const nodes = [
      node('out-a', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' }),
      node('out-b', 'MatrixOutput', { chipset: 'WS2812B' }),
    ]
    const errors = findHub75ConfigErrors(nodes)
    expect(errors).toEqual([expect.stringMatching(/supports only one LED output route .* replace the panel with an addressable LED matrix on the Hardware tab\.$/)])
  })

  it('allows HUB75 wired into the generative Pattern Show pipeline', () => {
    // showGenerator.ts has real HUB75 support (drives the DMA library instead
    // of FastLED addLeds/show), so this shape is no longer blocked. Runs the
    // full validateGraph() (which does inspect edges, unlike
    // findHub75ConfigErrors now) to prove the whole pipeline, not just the
    // isolated check, no longer flags this as unsupported.
    const out = node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' })
    const nodes = [node('coll', 'PatternCollection'), node('master', 'PatternMaster'), out]
    const edges = [
      edge('e1', 'coll', 'master', 'patternset'),
      edge('e2', 'master', 'out', 'frame'),
    ]
    const { errors } = validateGraph(nodes, edges)
    expect(errors.some((e) => e.toLowerCase().includes('hub75'))).toBe(false)
  })

  it('allows HUB75 with an SD Card wired for the music-sync show pipeline', () => {
    // playerSketchGenerator.ts has real HUB75 support too, so this shape is
    // no longer blocked either.
    const out = node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75' })
    const nodes = [node('sd', 'SDCard'), out]
    expect(findHub75ConfigErrors(nodes)).toEqual([])
  })

  it('errors on empty graph', () => {
    const { errors } = validateGraph([], [])
    expect(errors).toContain('No nodes in graph')
  })

  it('errors when MatrixOutput is missing', () => {
    const { errors } = validateGraph([node('sc', 'SolidColor')], [])
    expect(errors).toContain('LED output is missing')
  })

  it('errors when an LED output has no frame connected', () => {
    const { errors } = validateGraph([node('out', 'MatrixOutput')], [])
    expect(errors).toContain('LED output has no Frame input connected')
  })

  it('does not mistake standalone SD hardware for an offline show', () => {
    const { errors } = validateGraph([
      node('sd', 'SDCard'),
      node('out', 'MatrixOutput'),
    ], [])
    expect(errors).toContain('LED output has no Frame input connected')
  })

  it('accepts an SD show that says which output it plays on', () => {
    // The player reads the card and drives the LEDs itself, so no pixels travel
    // down the generator's frame edge — but the edge is what names the hardware
    // it drives, and every part it needs has to be on the bench.
    const nodes = [
      node('lib', 'MusicLibrary'),
      node('pg', 'PerformanceGenerator'),
      node('sd', 'SDCard'),
      node('amp', 'Amplifier'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e2', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    const { errors } = validateGraph(nodes, edges)
    expect(errors).toHaveLength(0)
  })

  it('refuses a show that is not sending itself anywhere', () => {
    // The case that motivated the frame port. Without it the player took its
    // LED configuration from whichever MatrixOutput came first in the node
    // array — or invented a 16x16 WS2812B on GPIO18 when there was none — and
    // flashed a board that lit nothing, with the canvas showing a chain that
    // simply stopped after the generator.
    const nodes = [
      node('lib', 'MusicLibrary'),
      node('coll', 'PatternCollection'),
      node('pg', 'PerformanceGenerator'),
      node('sd', 'SDCard'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e1', source: 'coll', target: 'pg', sourceHandle: 'patternset', targetHandle: 'patternset' } as unknown as StudioEdge,
    ]
    const { errors } = validateGraph(nodes, edges)
    expect(errors.some((e) => e.includes('not sending its show anywhere'))).toBe(true)
  })

  it('does not apply show requirements to a wholly disconnected Performance Generator', () => {
    expect(findShowRequirementErrors([
      node('pg', 'PerformanceGenerator'),
      node('out', 'MatrixOutput'),
    ], [])).toEqual([])
  })

  it('does not apply a stray Performance Generator to the selected Music Player build', () => {
    const nodes = [
      node('pg', 'PerformanceGenerator'),
      node('player', 'PatternMaster'),
      node('sd', 'SDCard'),
      node('amp', 'Amplifier'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'player-out', source: 'player', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    expect(findShowRequirementErrors(nodes, edges)).toEqual([])
  })

  it('refuses a show with nothing to play it from', () => {
    // The player streams the song and the .show file off the card at runtime.
    const nodes = [
      node('lib', 'MusicLibrary'),
      node('pg', 'PerformanceGenerator'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e2', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    const { errors } = validateGraph(nodes, edges)
    expect(errors.some((e) => e.includes('no SD Card'))).toBe(true)
  })

  it('refuses a show pointed at two LED outputs instead of choosing one for the user', () => {
    const nodes = [
      node('pg', 'PerformanceGenerator'),
      node('sd', 'SDCard'),
      node('out', 'MatrixOutput'),
      node('out2', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e2', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
      { id: 'e3', source: 'pg', target: 'out2', sourceHandle: 'frame', targetHandle: 'frame' } as unknown as StudioEdge,
    ]
    const { errors } = validateGraph(nodes, edges)
    expect(errors.some((e) => e.includes('drives 2 LED outputs'))).toBe(true)
  })

  it('passes a valid minimal graph', () => {
    const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput')]
    const edges = [edge('e1', 'sc', 'out', 'frame')]
    const { errors, warnings } = validateGraph(nodes, edges)
    expect(errors).toHaveLength(0)
    expect(warnings).toHaveLength(0)
  })

  it('accepts multiple routed outputs and validates every route', () => {
    const nodes = [
      node('a', 'SolidColor'), node('b', 'Plasma'),
      node('out-a', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      node('out-b', 'MatrixOutput', { width: 16, height: 4, dataPin: 12 }),
    ]
    const edges = [edge('e1', 'a', 'out-a', 'frame'), edge('e2', 'b', 'out-b', 'frame')]
    expect(validateGraph(nodes, edges).errors).toEqual([])
    expect(estimatePowerLoad(nodes)?.ledCount).toBe(128)
  })

  it('reports an unconnected secondary output and cross-output GPIO conflicts', () => {
    const nodes = [
      node('a', 'SolidColor'),
      node('out-a', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
      node('out-b', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]
    const { errors } = validateGraph(nodes, [edge('e1', 'a', 'out-a', 'frame')])
    expect(errors).toContain('LED output 2 has no Frame input connected')
    expect(errors.some((message) => message.includes('GPIO 5'))).toBe(true)
  })

  it('accepts valid numeric expressions and reports invalid ones', () => {
    const out = node('out', 'MatrixOutput', { width: 12, height: 8 })
    expect(findScalarExpressionErrors([node('r', 'Random', { min: 0, max: 'w / 2' }), out])).toEqual([])
    expect(findScalarExpressionErrors([node('r', 'Random', { min: 0, max: 'unknown + 1' }), out]))
      .toEqual(['Random max has an invalid numeric expression: unknown + 1'])
  })

  describe('findFormulaErrors', () => {
    it('accepts a formula the sandbox parser compiles', () => {
      expect(findFormulaErrors([node('cf', 'FormulaPattern', { formula: 'sin(x*6+t)*0.5+0.5' })])).toEqual([])
      expect(findFormulaErrors([node('ff', 'FieldFormula', { formula: 'sin8(r*200 + t*60)/255' })])).toEqual([])
    })

    it('reports formula source that would otherwise reach the C++ generator raw', () => {
      const nodes = [node('cf', 'FormulaPattern', { formula: '0.0f; digitalWrite(2, HIGH); float _x = 0' })]
      expect(findFormulaErrors(nodes)).toEqual([
        expect.stringMatching(/FormulaPattern has an invalid formula/),
      ])
    })

    it('blocks export/upload by folding into validateGraph errors', () => {
      const nodes = [
        node('cf', 'FormulaPattern', { formula: 'globalThis' }),
        node('out', 'MatrixOutput'),
      ]
      const { errors } = validateGraph(nodes, [edge('e', 'cf', 'out', 'frame')])
      expect(errors.some((e) => e.includes('invalid formula'))).toBe(true)
    })

    it('raises a repairable Graph Health diagnostic', () => {
      const nodes = [
        node('cf', 'FormulaPattern', { formula: 'fetch("x")' }),
        node('out', 'MatrixOutput'),
      ]
      const diagnostics = buildGraphDiagnostics(nodes, [edge('e', 'cf', 'out', 'frame')])
      const formula = diagnostics.find((d) => d.id === 'cf-formula')
      expect(formula?.severity).toBe('error')
      expect(formula?.nodeIds).toEqual(['cf'])
      expect(formula?.fix).toMatch(/render this node blank/)
    })
  })

  it('warns about isolated nodes', () => {
    const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput'), node('iso', 'Plasma')]
    const edges = [edge('e1', 'sc', 'out', 'frame')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('not connected'))).toBe(true)
  })

  it('warns when PatternMaster has no pattern inputs', () => {
    const nodes = [node('pm', 'PatternMaster'), node('out', 'MatrixOutput')]
    const edges = [edge('e1', 'pm', 'out', 'frame')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('Music Player'))).toBe(true)
  })

  it('does not warn about PatternMaster when a collection is wired', () => {
    const nodes = [node('pc', 'PatternCollection'), node('pm', 'PatternMaster'), node('out', 'MatrixOutput')]
    const edges = [
      edge('e1', 'pc', 'pm', 'patternset'),
      edge('e2', 'pm', 'out', 'frame'),
    ]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('Music Player'))).toBe(false)
  })

  function collection(id: string, patternIds: string[]): StudioNode {
    const n = node(id, 'PatternCollection')
    ;(n.data as unknown as { properties: Record<string, unknown> }).properties = { patternIds }
    return n
  }

  // The Music Library is portless: the generator reads the songs from the
  // store, so there is no wire to be missing.
  it('does not ask for a music wire on a Performance Generator', () => {
    const nodes = [collection('pc', ['g1']), node('pg', 'PerformanceGenerator'), node('out', 'MatrixOutput')]
    const edges = [edge('e1', 'pc', 'pg', 'patternset')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('music source'))).toBe(false)
    expect(buildGraphDiagnostics(nodes, edges).some((issue) => issue.id === 'pg-music')).toBe(false)
  })

  it('warns when the wired Pattern Collection is empty', () => {
    const nodes = [collection('pc', []), node('lib', 'MusicLibrary'), node('pg', 'PerformanceGenerator'), node('out', 'MatrixOutput')]
    const edges = [edge('e1', 'pc', 'pg', 'patternset')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('is empty'))).toBe(true)
  })

  it('does not warn when a non-empty collection is wired', () => {
    const nodes = [collection('pc', ['g1']), node('lib', 'MusicLibrary'), node('pg', 'PerformanceGenerator'), node('out', 'MatrixOutput')]
    const edges = [edge('e1', 'pc', 'pg', 'patternset')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('no music source') || w.includes('is empty'))).toBe(false)
  })

  it('counts multiple isolated nodes correctly', () => {
    const nodes = [node('out', 'MatrixOutput'), node('a', 'Plasma'), node('b', 'Fire')]
    const edges: StudioEdge[] = []
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('2 nodes'))).toBe(true)
  })

  it('does not warn about an unconnected Comment node', () => {
    const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput'), node('note', 'Comment')]
    const edges = [edge('e1', 'sc', 'out', 'frame')]
    const { warnings } = validateGraph(nodes, edges)
    expect(warnings.some(w => w.includes('not connected'))).toBe(false)
  })

  describe('findPinConflicts', () => {
    it('finds no conflicts with distinct pins', () => {
      const nodes = [
        node('out', 'MatrixOutput', { dataPin: 5, chipset: 'WS2812B' }),
        node('sd', 'SDCard', { sdCsPin: 10, i2sBclk: 26, i2sLrc: 25, i2sDout: 22 }),
      ]
      expect(findPinConflicts(nodes)).toHaveLength(0)
    })

    it('flags MatrixOutput data pin colliding with SDCard CS pin', () => {
      const nodes = [
        node('out', 'MatrixOutput', { dataPin: 5 }),
        node('sd', 'SDCard', { sdCsPin: 5 }),
      ]
      const conflicts = findPinConflicts(nodes)
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('GPIO 5')
    })

    it('checks the fixed GPIO25/26 internal-DAC pins instead of the I2S pins', () => {
      // The classic ESP32 is the board whose player falls back to its DAC.
      const clean = [
        node('out', 'MatrixOutput', { dataPin: 5, chipset: 'WS2812B' }),
        node('sd', 'SDCard', { sdCsPin: 10 }),
      ]
      expect(findPinConflicts(clean, [], 'esp32:esp32:esp32')).toHaveLength(0)

      const conflicting = [
        node('out', 'MatrixOutput', { dataPin: 25, chipset: 'WS2812B' }),
        node('sd', 'SDCard', { sdCsPin: 10 }),
      ]
      const conflicts = findPinConflicts(conflicting, [], 'esp32:esp32:esp32')
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('GPIO 25')
      expect(conflicts[0]).toContain('data pin')
      // Named per channel since the pair became two distinct pin uses — see
      // hardwareManifest, where one shared key collapsed them in the diagram.
      expect(conflicts[0]).toContain('internal DAC L (GPIO25)')
    })

    it('flags a node reusing the same pin for two of its own roles', () => {
      const nodes = [node('enc', 'EncoderInput', { pinA: 32, pinB: 32, pinSW: 25 })]
      const conflicts = findPinConflicts(nodes)
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('GPIO 32')
    })

    it('ignores MatrixOutput clock pin for clockless chipsets', () => {
      const nodes = [
        node('out', 'MatrixOutput', { dataPin: 5, clockPin: 34, chipset: 'WS2812B' }),
        node('pot', 'PotInput', { pin: 34 }),
      ]
      expect(findPinConflicts(nodes)).toHaveLength(0)
    })

    it('flags MatrixOutput clock pin colliding for SPI chipsets', () => {
      const nodes = [
        node('out', 'MatrixOutput', { dataPin: 5, clockPin: 34, chipset: 'APA102' }),
        node('pot', 'PotInput', { pin: 34 }),
      ]
      const conflicts = findPinConflicts(nodes)
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('GPIO 34')
    })

    it('checks HUB75 ribbon pins instead of dataPin/clockPin, ignoring dataPin\'s leftover default', () => {
      const nodes = [
        node('out', 'MatrixOutput', {
          form: 'hub75', chipset: 'HUB75', dataPin: 5, clockPin: 6,
          hub75R1Pin: 25, hub75G1Pin: 26, hub75B1Pin: 27,
          hub75R2Pin: 14, hub75G2Pin: 12, hub75B2Pin: 13,
          hub75APin: 23, hub75BPin: 19, hub75CPin: 5, hub75DPin: 17,
          hub75ClkPin: 16, hub75LatPin: 4, hub75OePin: 15,
        }),
        node('pot', 'PotInput', { pin: 5 }),
      ]
      // dataPin (also 5) is unused for HUB75, so only hub75CPin (also 5) conflicts.
      const conflicts = findPinConflicts(nodes)
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('GPIO 5')
      expect(conflicts[0]).toContain('row-select C')
    })

    it('only checks HUB75 row-select E when hub75WideScan is on', () => {
      const withoutE = [
        node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', hub75EPin: 8, hub75WideScan: false }),
        node('pot', 'PotInput', { pin: 8 }),
      ]
      expect(findPinConflicts(withoutE)).toHaveLength(0)

      const withE = [
        node('out', 'MatrixOutput', { form: 'hub75', chipset: 'HUB75', hub75EPin: 8, hub75WideScan: true }),
        node('pot', 'PotInput', { pin: 8 }),
      ]
      const conflicts = findPinConflicts(withE)
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]).toContain('row-select E')
    })

    it('surfaces pin conflicts as errors from validateGraph', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { dataPin: 5 }),
        node('btn', 'ButtonBank', { buttons: singleButtonRow(5) }),
      ]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const { errors } = validateGraph(nodes, edges)
      expect(errors.some(e => e.includes('GPIO 5'))).toBe(true)
    })
  })

  describe('findExactBoardPinIssues', () => {
    // The bug this whole board-profile effort exists to close. A Seeed XIAO and
    // an ESP32-S3-DevKitC-1 are the same FQBN, so every chip-level check passes
    // them identically — but the XIAO reaches GPIO39-42 only through underside
    // pads, and the library's stock mic pins land squarely on them.
    const micOnPads = [
      node('board', 'Board', { profileId: 'seeed-xiao-esp32s3' }),
      node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41 }),
      node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 5 }),
    ]

    it('catches pins the chosen board cannot reach', () => {
      const { errors } = findExactBoardPinIssues(micOnPads)
      expect(errors).toHaveLength(3)
      for (const pin of [39, 40, 41]) {
        expect(errors.join(' ')).toContain(`pin ${pin}`)
      }
      expect(errors.join(' ')).toMatch(/XIAO/)
      expect(errors.join(' ')).toMatch(/bottomExpansion/)
    })

    it('passes the same pins once the board is one that exposes them', () => {
      const onDevKit = micOnPads.map((n) => n.id === 'board'
        ? node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' })
        : n)
      expect(findExactBoardPinIssues(onDevKit).errors).toEqual([])
    })

    it('stays silent with no Board node, so existing graphs are unaffected', () => {
      expect(findExactBoardPinIssues(micOnPads.slice(1))).toEqual({ errors: [], warnings: [] })
      expect(findExactBoardPinIssues([node('board', 'Board', { profileId: '' })]))
        .toEqual({ errors: [], warnings: [] })
    })

    it('does not flag a pin merely because the allowlist omits it', () => {
      // An allowlist is not exhaustive, so absence is not evidence against a
      // pin. The DevKitC-1 brings GPIO48 out to a header pin its review does
      // not list, and the Build Diagram draws it there.
      const { errors } = findExactBoardPinIssues([
        node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' }),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 48 }),
      ])
      expect(errors).toEqual([])
    })

    it('warns about a chip pin the board pin map shows no pad for, as the Build Diagram does', () => {
      // GPIO21 is the XIAO ESP32S3's own user LED: neither its pin review nor
      // its pin map has a pad for it, so the diagram says NOT ON BOARD. Only a
      // warning: several boards' maps still miss real pins, so the map may be
      // what is wrong. The saved pin is reported, not moved.
      const nodes = [
        node('board', 'Board', { profileId: 'seeed-xiao-esp32s3' }),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 21 }),
      ]
      const { errors, warnings } = findExactBoardPinIssues(nodes)
      expect(errors).toEqual([])
      expect(warnings).toEqual([expect.stringMatching(/pin 21, which the Seeed Studio XIAO ESP32S3 pin map does not show as a header pin or pad/)])
      expect((nodes[1].data.properties as { dataPin: number }).dataPin).toBe(21)
      // The chip-level check leaves it to the board's own words: no error there.
      expect(findBoardCompatibilityErrors(nodes, 'esp32:esp32:esp32s3')
        .filter((e) => e.includes('pin 21'))).toHaveLength(0)
      const diagnostic = buildGraphDiagnostics(nodes, [], { selectedFqbn: 'esp32:esp32:esp32s3' })
        .find((d) => d.id.startsWith('board-exact-warning') && d.message.includes('pin 21'))
      expect(diagnostic).toMatchObject({ category: 'pins', nodeIds: ['out'], propertyKey: 'dataPin' })
    })

    it('still refuses a pin the chip cannot use when the board has no pad for it either', () => {
      // GPIO6 is a classic ESP32's flash clock. The 38-pin DevKit's map has no
      // usable pad for it, but the no-pad warning must not be all it gets:
      // FastLED refuses the pin and the build fails (formula-beat-esp32, 2026-12-09).
      const nodes = [
        node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
        node('out', 'MatrixOutput', { width: 8, height: 8, dataPin: 6 }),
      ]
      expect(findBoardCompatibilityErrors(nodes, 'esp32:esp32:esp32')
        .filter((e) => e.includes('pin 6'))).toHaveLength(1)
    })

    it('surfaces in the live diagnostics and in deploy validation alike', () => {
      const diagnostics = buildGraphDiagnostics(micOnPads, [], { selectedFqbn: 'esp32:esp32:esp32s3' })
      const exact = diagnostics.filter((d) => d.id.startsWith('board-exact-error'))
      expect(exact.length).toBe(3)
      expect(exact[0].category).toBe('pins')
      expect(exact[0].fix).toMatch(/free pin/)
      expect(exact[0]).toMatchObject({ action: 'move-pin', repair: { kind: 'move-pin', nodeId: 'mic' } })
      // Deploy validation must reach the same verdict or the two drift apart.
      expect(findBoardCompatibilityErrors(micOnPads, 'esp32:esp32:esp32s3')
        .filter((e) => e.includes('XIAO')).length).toBe(3)
    })
  })

  describe('findPinRangeWarnings', () => {
    it('finds no warnings for pins in range', () => {
      const nodes = [
        node('mic', 'MicInput', { i2sWs: 39, i2sSck: 40, i2sSd: 41 }),
        node('btn', 'ButtonBank', { buttons: singleButtonRow(0) }),
      ]
      expect(findPinRangeWarnings(nodes)).toHaveLength(0)
    })

    it('flags a negative pin', () => {
      const nodes = [node('btn', 'ButtonBank', { buttons: singleButtonRow(-5) })]
      const warnings = findPinRangeWarnings(nodes)
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('-5')
    })

    it('names a Button Bank button with no GPIO yet as unassigned, not invalid', () => {
      const warnings = findPinRangeWarnings([node('bank', 'ButtonBank', { buttons: [{ id: 'next', label: 'Next' }] })])
      expect(warnings).toEqual(['Next pin has no GPIO assigned yet, so it does nothing on the board. Pick one in its hardware panel.'])
    })

    it('flags a pin above the highest supported GPIO', () => {
      const nodes = [node('pot', 'PotInput', { pin: 9999 })]
      const warnings = findPinRangeWarnings(nodes)
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('9999')
    })

    it('flags a fractional pin', () => {
      const nodes = [node('enc', 'EncoderInput', { pinA: 32.7, pinB: 33, pinSW: 25 })]
      const warnings = findPinRangeWarnings(nodes)
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('pin A')
    })

    it('checks SD Card CS and the Amplifier I2S pins', () => {
      // The I2S pins live on their own node now, but they still have to be
      // range-checked — an amplifier is a part you can wire wrong exactly like
      // the card is.
      const nodes = [
        node('sd', 'SDCard', { sdCsPin: -1, audioOutput: 'i2s' }),
        node('amp', 'Amplifier', { i2sBclk: 26, i2sLrc: 25.5, i2sDout: 9999 }),
      ]
      const warnings = findPinRangeWarnings(nodes)
      expect(warnings).toHaveLength(3)
      expect(warnings.some((warning) => warning.includes('CS pin'))).toBe(true)
      expect(warnings.some((warning) => warning.includes('I2S LRC'))).toBe(true)
      expect(warnings.some((warning) => warning.includes('I2S DOUT'))).toBe(true)
    })

    it('still claims the internal DAC pins, which have no Amplifier node', () => {
      // internalDac *is* the output stage, on two pins the library fixes, so
      // SDCard keeps claiming them for conflict detection — on the classic
      // ESP32, the one board whose player falls back to that DAC. A Pico W
      // has no DAC: holding 25/26 there kept a pot off GPIO26 for nothing.
      const nodes = [
        node('sd', 'SDCard', { sdCsPin: 5 }),
        node('out', 'MatrixOutput', { dataPin: 25 }),
      ]
      expect(findPinConflicts(nodes, [], 'esp32:esp32:esp32').some((c) => c.includes('25'))).toBe(true)
      expect(findPinConflicts(nodes, [], 'rp2040:rp2040:rpipicow')).toEqual([])
      expect(findPinConflicts([...nodes, node('pot', 'PotInput', { pin: 26 })], [], 'rp2040:rp2040:rpipicow')).toEqual([])
    })

    it('surfaces out-of-range pins as warnings (not errors) from validateGraph', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { dataPin: 5 }),
        node('btn', 'ButtonBank', { buttons: singleButtonRow(300) }),
      ]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const { errors, warnings } = validateGraph(nodes, edges)
      expect(errors.some(e => e.includes('300'))).toBe(false)
      expect(warnings.some(w => w.includes('300'))).toBe(true)
    })
  })

  describe('findBoardPinCompatibility', () => {
    it('rejects a digital-only pin for a potentiometer', () => {
      const result = findBoardPinCompatibility(
        [node('pot', 'PotInput', { pin: 5 })],
        'arduino:avr:uno',
      )
      expect(result.errors).toEqual([expect.stringMatching(/doesn't support analog input/)])
    })

    it('models input-only pins and their missing pull resistors', () => {
      expect(findBoardPinCompatibility(
        [node('btn', 'ButtonBank', { buttons: singleButtonRow(34, { pullup: true }) })],
        'esp32:esp32:esp32',
      ).errors).toEqual([expect.stringMatching(/no internal pull-up/)])
      expect(findBoardPinCompatibility(
        [node('btn', 'ButtonBank', { buttons: singleButtonRow(34, { pullup: false }) })],
        'esp32:esp32:esp32',
      ).errors).toEqual([])
      expect(findBoardPinCompatibility(
        [node('out', 'MatrixOutput', { dataPin: 34 })],
        'esp32:esp32:esp32',
      ).errors).toEqual([expect.stringMatching(/doesn't support digital output/)])
    })

    it('warns when an ESP32 ADC2 pin is used for analog input with Wi-Fi', () => {
      const result = findBoardPinCompatibility(
        [node('pot', 'PotInput', { pin: 25 }), node('web', 'WebRemoteInput', {})],
        'esp32:esp32:esp32',
      )
      expect(result.errors).toEqual([])
      expect(result.warnings).toEqual([expect.stringMatching(/ADC2 shares hardware with Wi-Fi/)])
    })

    it('keeps the ADC2 caveat quiet when nothing in the project turns the radio on', () => {
      expect(findBoardPinCompatibility(
        [node('pot', 'PotInput', { pin: 25 })],
        'esp32:esp32:esp32',
      )).toEqual({ errors: [], warnings: [] })
    })

    it('does not apply the ESP32 analogRead caveat to digital buses', () => {
      const result = findBoardPinCompatibility([
        node('amp', 'Amplifier', { i2sBclk: 27, i2sLrc: 14, i2sDout: 22 }),
        node('sd', 'SDCard', { sdCsPin: 5, sdSckPin: 18, sdMisoPin: 19, sdMosiPin: 23 }),
      ], 'esp32:esp32:esp32')
      expect(result).toEqual({ errors: [], warnings: [] })
    })

    it('accepts GPIO9 on a Sparkle Motion, where the MINI-1 breaks that pad out', () => {
      const onBoard = findBoardPinCompatibility([
        node('board', 'Board', { profileId: 'adafruit-sparkle-motion' }),
        node('out', 'MatrixOutput', { dataPin: 9 }),
      ], 'esp32:esp32:esp32')
      expect(onBoard.errors).toEqual([])
      const generic = findBoardPinCompatibility([
        node('out', 'MatrixOutput', { dataPin: 9 }),
      ], 'esp32:esp32:esp32')
      expect(generic.errors).toEqual([expect.stringMatching(/integrated SPI flash/)])
      const flashPad = findBoardPinCompatibility([
        node('board', 'Board', { profileId: 'adafruit-sparkle-motion' }),
        node('out', 'MatrixOutput', { dataPin: 6 }),
      ], 'esp32:esp32:esp32')
      expect(flashPad.errors).toEqual([expect.stringMatching(/integrated SPI flash/)])
    })

    it('retains non-analog caveats for digital uses of a dual-caveat pin', () => {
      const result = findBoardPinCompatibility(
        [node('out', 'MatrixOutput', { dataPin: 2 })],
        'esp32:esp32:esp32',
      )
      expect(result.warnings).toEqual([expect.stringMatching(/Strapping pin/)])
      expect(result.warnings[0]).not.toContain('ADC2 shares hardware')
    })
  })

  describe('findMatrixLayoutErrors', () => {
    it('finds no errors for a valid panel layout', () => {
      const nodes = [node('out', 'MatrixOutput', { width: 8, height: 8, layout: 'panels', tilesX: 2, tilesY: 2, tileRotations: '0,90,180,270' })]
      expect(findMatrixLayoutErrors(nodes)).toEqual([])
    })

    it('flags invalid panel divisibility with the MatrixOutput label', () => {
      const nodes = [node('out', 'MatrixOutput', { width: 5, height: 5, layout: 'panels', tilesX: 2, tilesY: 2 })]
      expect(findMatrixLayoutErrors(nodes)).toEqual([
        "MatrixOutput: Panel layout 5×5 can't be divided into 2×2 equal tiles",
      ])
    })

    it('surfaces layout problems as validateGraph errors', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 2, height: 2, layout: 'custom', customXYMap: '[0,0,1,2]' }),
      ]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const { errors } = validateGraph(nodes, edges)
      expect(errors).toContain('MatrixOutput: Custom XY map repeats LED index 0')
    })

    it('warns, not errors, when a custom positions list puts two LEDs closer than the tape pitch', () => {
      const positioned = (positions: string, positionsMmPerUnit = 10) => node('out', 'MatrixOutput', {
        form: 'strip', stripLayout: 'positions', positionsPreset: 'custom', ledCount: 3,
        positionsWidth: 8, positionsHeight: 4, positionsMmPerUnit, positions,
      })
      const overlap = buildGraphDiagnostics([node('sc', 'SolidColor'), positioned('1,1 1.5,1 4,1')], [edge('e1', 'sc', 'out', 'frame')])
      expect(overlap).toContainEqual(expect.objectContaining({
        id: 'out-positions-spacing', severity: 'warning', category: 'layout', propertyKey: 'positions',
      }))
      // Spread by the scale, the same list is fine: 0.5 units at 30 mm each is 15 mm.
      const spread = buildGraphDiagnostics([node('sc', 'SolidColor'), positioned('1,1 1.5,1 4,1', 30)], [edge('e1', 'sc', 'out', 'frame')])
      expect(spread.some((d) => d.id === 'out-positions-spacing')).toBe(false)
      // The catenary preset is spaced by the tape itself, so it never warns.
      const hung = buildGraphDiagnostics([node('sc', 'SolidColor'), node('out', 'MatrixOutput', {
        form: 'strip', stripLayout: 'positions', positionsPreset: 'catenary', ledCount: 60, positionsWidth: 4, positionsHeight: 2,
      })], [edge('e1', 'sc', 'out', 'frame')])
      expect(hung.some((d) => d.id === 'out-positions-spacing')).toBe(false)
    })
  })

  describe('estimatePowerLoad', () => {
    it('returns null with no MatrixOutput', () => {
      expect(estimatePowerLoad([node('sc', 'SolidColor')])).toBeNull()
    })

    it('computes worst-case draw from grid dimensions', () => {
      const nodes = [node('out', 'MatrixOutput', { width: 16, height: 16 })]
      const power = estimatePowerLoad(nodes)!
      expect(power.ledCount).toBe(256)
      expect(power.worstCaseMa).toBe(256 * 60)
      expect(power.configuredMa).toBeNull()
      expect(power.requiredSupplyMa).toBe(20000)
      expect(power.requiredSupplyWattage).toBe(100)
      expect(power.exceedsConfigured).toBe(false)
    })

    it('counts both rails of a standalone Stereo VU Meter', () => {
      const power = estimatePowerLoad([node('vu', 'StereoVuMeter', {
        leftLedCount: 16, rightLedCount: 16, enabled: true, targetOutputId: '',
      })])!

      expect(power.ledCount).toBe(32)
      expect(power.worstCaseMa).toBe(32 * 60)
      expect(power.requiredSupplyMa).toBe(3000)
      expect(power.requiredSupplyWattage).toBe(15)
    })

    it('sums VU rails with a primary LED output', () => {
      const power = estimatePowerLoad([
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
        node('vu', 'StereoVuMeter', { leftLedCount: 20, rightLedCount: 20, enabled: true, targetOutputId: 'out' }),
      ])!

      expect(power.ledCount).toBe(64 + 40)
      expect(power.worstCaseMa).toBe((64 + 40) * 60)
    })

    it('sizes a 12 V WS2811 pixel at 60 mA, not 60 mA scaled down to 12 V', () => {
      const power = estimatePowerLoad([node('out', 'MatrixOutput', { form: 'strip', ledCount: 100, chipset: 'WS2811' })])!

      expect(power.supplyVolts).toBe(12)
      expect(power.worstCaseMa).toBe(6000)
    })

    it('sizes a HUB75 panel at its own draw whatever chipset the save carries', () => {
      const power = estimatePowerLoad([node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 64, chipset: 'WS2812B' })])!

      expect(power.worstCaseMa).toBe(4096)
    })

    it('counts an RGBW LED at four channels', () => {
      const power = estimatePowerLoad([node('out', 'MatrixOutput', { form: 'strip', ledCount: 10, chipset: 'SK6812-RGBW' })])!

      expect(power.worstCaseMa).toBe(800)
    })

    it('flags when worst-case draw exceeds the configured power cap', () => {
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 2000 }),
        node('out', 'MatrixOutput', { width: 16, height: 16 }),
      ]
      const power = estimatePowerLoad(nodes)!
      expect(power.configuredMa).toBe(2000)
      expect(power.worstCaseMa).toBe(15360)
      // The cap is information only: the supply is sized for full white.
      expect(power.requiredSupplyMa).toBe(20000)
      expect(power.requiredSupplyWattage).toBe(100)
      expect(power.exceedsConfigured).toBe(true)
    })

    it('sizes the supply from full white, never from the firmware cap', () => {
      // 300 LEDs draw 18 A at full white. A 3 A cap once shrank the
      // recommendation to a 3 A supply — a cap that is raised, cleared or
      // never flashed would then overload it. docs/architecture/build-diagram.md
      // states the rule the electrical plan already follows.
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 3000 }),
        node('out', 'MatrixOutput', { form: 'strip', ledCount: 300 }),
      ]
      const capped = estimatePowerLoad(nodes)!
      expect(capped.worstCaseMa).toBe(18000)
      expect(capped.configuredMa).toBe(3000)
      const uncapped = estimatePowerLoad([node('out', 'MatrixOutput', { form: 'strip', ledCount: 300 })])!
      expect(capped.requiredSupplyMa).toBe(uncapped.requiredSupplyMa)
      expect(capped.requiredSupplyMa).toBeGreaterThanOrEqual(18000)
    })

    it('does not flag when the configured cap covers worst-case draw', () => {
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 5000 }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ]
      const power = estimatePowerLoad(nodes)!
      expect(power.exceedsConfigured).toBe(false)
    })

    it('does not flag a cap that covers at least 2/3 of worst-case draw as a safety margin', () => {
      // 16x16 = 256 LEDs -> worst case 15360 mA; 2/3 of that is 10240 mA.
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 10240 }),
        node('out', 'MatrixOutput', { width: 16, height: 16 }),
      ]
      const power = estimatePowerLoad(nodes)!
      expect(power.worstCaseMa).toBe(15360)
      expect(power.configuredMa).toBe(10240)
      expect(power.exceedsConfigured).toBe(false)
    })

    it('still flags a cap just below the 2/3 safety margin', () => {
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 10000 }),
        node('out', 'MatrixOutput', { width: 16, height: 16 }),
      ]
      const power = estimatePowerLoad(nodes)!
      expect(power.exceedsConfigured).toBe(true)
    })

    it('treats a power cap below the worst case as the cap working, not a problem', () => {
      // FastLED dims only the brightest scenes to stay inside the cap, which
      // is exactly why someone sets one. Reporting it sent people to lower
      // brightness, which changes nothing in the estimate.
      const nodes = [
        node('board', 'Board', { powerLimit: true, milliamps: 2000 }),
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 16, height: 16 }),
      ]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      expect(validateGraph(nodes, edges).warnings.some((w) => /power cap/i.test(w))).toBe(false)
      expect(buildGraphDiagnostics(nodes, edges, { supplyPromptDismissed: true }).some((d) => d.category === 'power')).toBe(false)
    })

    describe('supply checks', () => {
      const ESP32 = 'esp32:esp32:esp32'
      const sc = node('sc', 'SolidColor')
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const supply = (id: string, ratedCurrentA: number) => node(id, 'PowerSupply', { voltage: 5, ratedCurrentA })
      const power = (nodes: StudioNode[], options = {}) =>
        buildGraphDiagnostics([sc, ...nodes], edges, { selectedFqbn: ESP32, ...options }).filter((d) => d.category === 'power')

      it('asks once which supply a large fixture runs from, with Add and Not now', () => {
        const nodes = [node('board', 'Board'), node('out', 'MatrixOutput', { width: 16, height: 16 })]
        const [prompt] = power(nodes)
        expect(prompt).toEqual(expect.objectContaining({
          id: 'supply-prompt',
          severity: 'warning',
          title: 'Tell the app which supply you have',
          action: 'add-power-supply',
          repair: { kind: 'add-power-supply', boardId: 'board' },
          moreFixes: [{ action: 'dismiss-supply-prompt', repair: { kind: 'dismiss-supply-prompt' } }],
        }))
        expect(power(nodes, { supplyPromptDismissed: true })).toEqual([])
        // A USB-sized load is not asked about.
        expect(power([node('board', 'Board'), node('out', 'MatrixOutput', { width: 8, height: 8 })])).toEqual([])
      })

      it('offers the 85% cap when the supply cannot reach full white and no cap is set', () => {
        const [card] = power([node('board', 'Board'), supply('psu', 5), node('out', 'MatrixOutput', { width: 16, height: 16 })])
        expect(card).toEqual(expect.objectContaining({
          id: 'board-supply-uncapped',
          severity: 'warning',
          action: 'set-power-cap',
          // 0.85 x 5 A less a classic ESP32's 250 mA.
          repair: { kind: 'set-power-cap', milliamps: 4000, boardId: 'board' },
        }))
      })

      it('offers to lower a cap above what the supply allows, and leaves one inside it alone', () => {
        const high = power([node('board', 'Board', { powerLimit: true, milliamps: 10000 }), supply('psu', 5), node('out', 'MatrixOutput', { width: 16, height: 16 })])
        expect(high).toEqual([expect.objectContaining({
          id: 'board-supply-cap-high',
          repair: { kind: 'set-power-cap', milliamps: 4000, boardId: 'board' },
        })])
        expect(power([node('board', 'Board', { powerLimit: true, milliamps: 3000 }), supply('psu', 5), node('out', 'MatrixOutput', { width: 16, height: 16 })])).toEqual([])
      })

      // 32 x 32 LEDs draw 5 mW each with every LED off: 1.02 A at 5 V.
      it('says a cap under the idle draw of the LEDs keeps them dark, and raises it', () => {
        const wall = (milliamps: number) => power([
          node('board', 'Board', { powerLimit: true, milliamps }), supply('psu', 10), node('out', 'MatrixOutput', { width: 32, height: 32 }),
        ])
        expect(wall(1000)).toEqual([expect.objectContaining({
          id: 'board-cap-under-idle', severity: 'warning', action: 'set-power-cap',
          repair: { kind: 'set-power-cap', milliamps: 8250, boardId: 'board' },
        })])
        expect(wall(3000)).toEqual([])
      })

      it('says nothing when the supply covers full white', () => {
        expect(power([node('board', 'Board'), supply('psu', 30), node('out', 'MatrixOutput', { width: 16, height: 16 })])).toEqual([])
      })

      it('names the one of several supplies below its own segment', () => {
        const cards = power([
          node('board', 'Board', { powerLimit: true, milliamps: 3000 }),
          supply('small', 5),
          supply('large', 30),
          node('out', 'MatrixOutput', { width: 16, height: 16, poweredBy: 'small' }),
          node('out2', 'MatrixOutput', { width: 4, height: 4, poweredBy: 'large', dataPin: 15 }),
        ])
        expect(cards.map((card) => card.id)).toEqual(['small-segment-undersized'])
        expect(cards[0].severity).toBe('warning')
        expect(cards[0].fix).toContain('Use a 5 V 20 A supply')
      })

      it('advises a BMS when nothing limits the current from a battery', () => {
        const cards = power([
          node('board', 'Board'),
          node('pack', 'BatteryPack', {}),
          node('out', 'MatrixOutput', { width: 16, height: 16 }),
        ])
        expect(cards).toEqual([expect.objectContaining({ id: 'pack-battery-unlimited', severity: 'warning' })])
      })
    })

    it('uses a HUB75-specific per-pixel rate instead of the addressable-strip figure', () => {
      // 64x64 P4 panel: 4096 px * 1 mA/px (derived from real hardware — see
      // MA_PER_HUB75_PIXEL_WORST_CASE) vs. the same grid at the 60 mA/LED
      // addressable-strip rate, which would wildly overstate HUB75 draw.
      const hub75 = estimatePowerLoad([node('out', 'MatrixOutput', { form: 'hub75', width: 64, height: 64, chipset: 'HUB75' })])!
      const addressable = estimatePowerLoad([node('out', 'MatrixOutput', { width: 64, height: 64, chipset: 'WS2812B' })])!
      expect(hub75.ledCount).toBe(4096)
      expect(hub75.worstCaseMa).toBe(4096)
      expect(addressable.worstCaseMa).toBe(4096 * 60)
    })

    it('sums per-route rates across mixed HUB75 and addressable outputs', () => {
      const nodes = [
        node('a', 'MatrixOutput', { form: 'hub75', width: 16, height: 16, chipset: 'HUB75' }),
        node('b', 'MatrixOutput', { width: 8, height: 8, chipset: 'WS2812B' }),
      ]
      const power = estimatePowerLoad(nodes)!
      expect(power.ledCount).toBe(256 + 64)
      expect(power.worstCaseMa).toBe(256 * 1 + 64 * 60)
    })
  })

  describe('estimateFirmwareRam', () => {
    it('returns null with no MatrixOutput', () => {
      expect(estimateFirmwareRam([node('sc', 'SolidColor')], [])).toBeNull()
    })

    // Strings may run to 4096 LEDs now; whether a board holds one is this
    // estimate's call. Spectrum Visualizer keeps 16 bytes a column, and a
    // string's columns are its LEDs.
    it('refuses a string too long for the board and passes a long one that fits', () => {
      const graph = (ledCount: number) => ({
        nodes: [
          node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' }),
          node('a', 'SpectrumVisualizer'), node('b', 'SpectrumVisualizer'), node('mix', 'Blend'),
          node('out', 'MatrixOutput', { form: 'strip', ledCount, dataPin: 5 }),
        ],
        edges: [edge('ea', 'a', 'mix', 'a'), edge('eb', 'b', 'mix', 'b'), edge('eo', 'mix', 'out', 'frame')],
      })
      const long = graph(4096)
      const ram = estimateFirmwareRam(long.nodes, long.edges)!
      expect(ram.ledCount).toBe(4096)
      expect(ram.statefulBytes).toBe(2 * 4096 * 16)
      expect(findFirmwareRamBudgetIssue(long.nodes, long.edges)?.message).toContain('simulation state')
      const reel = graph(720)
      expect(estimateFirmwareRam(reel.nodes, reel.edges)!.ledCount).toBe(720)
      expect(findFirmwareRamBudgetIssue(reel.nodes, reel.edges)).toBeNull()
    })

    it('budgets both Stereo VU rails and their history state without a MatrixOutput', () => {
      const meter = node('vu', 'StereoVuMeter', {
        enabled: true, leftLedCount: 16, rightLedCount: 16, leftDataPin: 5, rightDataPin: 6, palette: 'rainbow',
      })
      const ram = estimateFirmwareRam([meter], [edge('audio-vu', 'audio', meter.id, 'audio')])!

      expect(ram.ledCount).toBe(32)
      expect(ram.ledsArrayBytes).toBe(96)
      expect(ram.statefulBytes).toBe(48 + 16 * 8)
      expect(ram.paletteBytes).toBe(48)
      expect(ram.internalBytes).toBe(320)
    })

    it('does not budget an unwired Stereo VU Meter that codegen will omit', () => {
      const meter = node('vu', 'StereoVuMeter', { enabled: true, leftLedCount: 16, rightLedCount: 16 })
      expect(estimateFirmwareRam([meter], [])).toBeNull()
    })

    // The node feeding a plain single output renders into `leds` itself, so a
    // one-node chain needs no frame buffer at all beyond the leds array.
    it('counts only the leds array when the one node feeding it renders in place', () => {
      const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.ledCount).toBe(16)
      expect(ram.ledsArrayBytes).toBe(48)      // 16 * 3
      expect(ram.frameBufferBytes).toBe(0)     // the terminal node aliases `leds`
      expect(ram.fieldBufferBytes).toBe(0)
      expect(ram.statefulBytes).toBe(0)
      expect(ram.internalBytes).toBe(48)
      expect(ram.psramBytes).toBe(0)
    })

    it('counts one frame buffer per upstream node in a chain', () => {
      const nodes = [node('sc', 'SolidColor'), node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'sc', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.frameBufferBytes).toBe(48)    // SolidColor's; Fade aliases `leds`
      expect(ram.internalBytes).toBe(96)
    })

    it('prices a wired Slice Tiling Cell output as a field buffer of its own', () => {
      const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
        ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
      const nodes = [
        node('slice', 'SliceTiling'), node('mix', 'FieldMath', { fieldOp: 'multiply' }),
        node('paint', 'FieldToFrame'), node('out', 'MatrixOutput', { width: 4, height: 4 }),
      ]
      const chain = [
        wire('a', 'slice', 'field', 'mix', 'a'),
        wire('m', 'mix', 'field', 'paint', 'field'),
        wire('o', 'paint', 'frame', 'out', 'frame'),
      ]
      // Slice Tiling's and Field Math's own buffers: 16 LEDs × 4 bytes each.
      expect(estimateFirmwareRam(nodes, chain)!.fieldBufferBytes).toBe(128)
      // The Cell output is written only while a wire reads it.
      expect(estimateFirmwareRam(nodes, [...chain, wire('b', 'slice', 'cell', 'mix', 'b')])!.fieldBufferBytes).toBe(192)
    })

    it('counts the terminal buffer when the terminal node can persist', () => {
      // Codegen never aliases a buffer that carries pixels between frames.
      const nodes = [node('cf', 'Confetti'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'cf', 'out', 'frame')]
      expect(estimateFirmwareRam(nodes, edges)!.frameBufferBytes).toBe(48)
    })

    it('counts the terminal buffer when the output remaps pixels on the way out', () => {
      // A serpentine XY table means the render buffer and `leds` differ, so the
      // terminal node cannot render straight into the output.
      const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput', { width: 4, height: 4, serpentine: true })]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      expect(estimateFirmwareRam(nodes, edges)!.frameBufferBytes).toBe(48)
    })

    it('ignores nodes not reachable from MatrixOutput', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('fd', 'Fade'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
        node('fire', 'Fire', { fireStyle: 'fire2012' }), // isolated — never wired in
      ]
      const edges = [edge('e1', 'sc', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.statefulBytes).toBe(0)
      expect(ram.frameBufferBytes).toBe(48) // only SolidColor's buffer, not Fire's
    })

    it('adds a stateful node\'s known per-LED overhead when reachable', () => {
      const nodes = [node('fire', 'Fire', { fireStyle: 'fire2012' }), node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'fire', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.frameBufferBytes).toBe(48)  // Fire's own frame buffer
      expect(ram.statefulBytes).toBe(16)     // 16 LEDs * 1 byte/LED heat map, every style
    })

    it('adds a fixed particle-pool size regardless of matrix dimensions', () => {
      const nodes = [node('p', 'Particles', { particleType: 'fountain' }), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'p', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.statefulBytes).toBe(120 * 24)   // six floats a slot, no colour
    })

    it('counts FrameFeedback history as internal state even with a normal frame buffer', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('fb', 'FrameFeedback', { delayFrames: 3 }),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
      ]
      const edges = [
        edge('e1', 'sc', 'fb', 'frame'),
        edge('e2', 'fb', 'out', 'frame'),
      ]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.frameBufferBytes).toBe(48) // SolidColor's; FrameFeedback aliases `leds`
      expect(ram.statefulBytes).toBe(16 * 3 * 4) // (delay + current slot) * CRGB pixels
    })

    it('prices a 64×64 five-scale Turing Field by its state and summed-area table', () => {
      const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
        ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
      const nodes = [
        node('turing', 'TuringField', { scales: 5, baseRadius: 8 }), node('paint', 'FieldToFrame'),
        node('out', 'MatrixOutput', { width: 64, height: 64 }),
      ]
      const ram = estimateFirmwareRam(nodes, [
        wire('f', 'turing', 'field', 'paint', 'field'), wire('o', 'paint', 'frame', 'out', 'frame'),
      ])!
      expect(ram.fieldBufferBytes).toBe(4096 * 4)
      // One float of state per LED plus a (65 × 65)-float table.
      expect(ram.statefulBytes).toBe(4096 * 4 + 65 * 65 * 4)
    })

    it('prices Fluid at six floats per LED, plus a buffer for each velocity output that is wired', () => {
      const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
        ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
      const nodes = [node('fluid', 'FluidSim'), node('paint', 'FieldToFrame'), node('out', 'MatrixOutput', { width: 16, height: 16 })]
      const dye = [wire('f', 'fluid', 'field', 'paint', 'field'), wire('o', 'paint', 'frame', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, dye)!
      expect(ram.fieldBufferBytes).toBe(256 * 4)
      expect(ram.statefulBytes).toBe(256 * 24)
      const flow = estimateFirmwareRam([...nodes, node('warp', 'FieldToFrame')], [...dye, wire('v', 'fluid', 'velocityX', 'warp', 'field')])!
      expect(flow.fieldBufferBytes).toBe(256 * 4 * 2)
    })

    it('prices Fourier Epicycles\' trail as one CRGB per LED beside its frame', () => {
      const nodes = [node('fe', 'FourierEpicycles'), node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'fe', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.frameBufferBytes).toBe(48)
      expect(ram.statefulBytes).toBe(16 * 3)
    })

    it('prices a blending Palette Bank\'s working palette, and not a cutting one', () => {
      const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string) =>
        ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge
      const graph = (blend: number) => [
        node('bank', 'PaletteBank', { palettes: ['ocean', 'lava'], blend }), node('noise', 'Noise'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
      ]
      const edges = [wire('p', 'bank', 'palette', 'noise', 'paletteIn'), wire('o', 'noise', 'frame', 'out', 'frame')]
      expect(estimateFirmwareRam(graph(24), edges)!.statefulBytes - estimateFirmwareRam(graph(0), edges)!.statefulBytes).toBe(48)
    })

    it('keeps Reaction Diffusion at four floats per LED with V in its field buffer', () => {
      const nodes = [node('rd', 'ReactionDiffusion'), node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'rd', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.fieldBufferBytes + ram.statefulBytes).toBe(16 * 16)
    })

    it('counts ColorTrails output plus its intermediate advection buffer', () => {
      const nodes = [node('ct', 'ColorTrails'), node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'ct', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.frameBufferBytes).toBe(96) // persistent output + one CRGB intermediate
      expect(ram.statefulBytes).toBe(0)
      expect(ram.paletteBytes).toBe(48)   // ColorTrails samples a palette
      expect(ram.internalBytes).toBe(192) // two buffers + physical leds + palette
    })

    it('counts one palette table per distinct named palette', () => {
      // Two nodes on the same palette share a single `paldef_` table; a third on
      // a different one adds a second.
      const nodes = [
        node('a', 'Plasma', { palette: 'ocean' }),
        node('b', 'Plasma', { palette: 'ocean' }),
        node('c', 'Plasma', { palette: 'lava' }),
        node('blend', 'Blend'),
        node('blend2', 'Blend'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
      ]
      const edges = [
        edge('e1', 'a', 'blend', 'a'), edge('e2', 'b', 'blend', 'b'),
        edge('e3', 'blend', 'blend2', 'a'), edge('e4', 'c', 'blend2', 'b'),
        edge('e5', 'blend2', 'out', 'frame'),
      ]
      expect(estimateFirmwareRam(nodes, edges)!.paletteBytes).toBe(96) // ocean + lava
    })

    it('counts a per-node table for a palette builder instead of a named one', () => {
      const nodes = [
        node('cp', 'CustomPalette'),
        node('p', 'Plasma'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
      ]
      const edges = [edge('e1', 'cp', 'p', 'paletteIn'), edge('e2', 'p', 'out', 'frame')]
      // One `pal_<id>` for the builder — the consumer resolves to it rather
      // than pulling in a shared `paldef_` table as well.
      expect(estimateFirmwareRam(nodes, edges)!.paletteBytes).toBe(48)
    })

    it('ignores palettes on nodes unreachable from MatrixOutput', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
        node('orphan', 'Plasma', { palette: 'lava' }),
      ]
      expect(estimateFirmwareRam(nodes, [edge('e1', 'sc', 'out', 'frame')])!.paletteBytes).toBe(0)
    })

    it('counts an Info Display panel buffer, wired or not', () => {
      // A display is a sink, so it is never in the walk back from MatrixOutput
      // — and it is emitted whether or not anything feeds it, because the part
      // is on the bench. Two page-major frames each is the bulk of it.
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
        node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64' }),
      ]
      const ram = estimateFirmwareRam(nodes, [edge('e1', 'sc', 'out', 'frame')])!
      expect(ram.displayBytes).toBe(OLED_PANEL_RAM_BYTES)
      expect(OLED_PANEL_RAM_BYTES).toBeGreaterThan(2 * 128 * 8)
      expect(ram.internalBytes).toBe(48 + OLED_PANEL_RAM_BYTES)
    })

    it('counts every display on the bench, segment modules included', () => {
      const nodes = [
        node('sc', 'SolidColor'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
        node('oledA', 'InfoDisplay', { partId: 'sh1106-oled-128x64' }),
        node('oledB', 'InfoDisplay', { partId: 'ssd1306-oled-128x64' }),
        node('seg', 'SegmentDisplay', { partId: 'tm1637-4digit-display' }),
      ]
      const ram = estimateFirmwareRam(nodes, [edge('e1', 'sc', 'out', 'frame')])!
      expect(ram.displayBytes).toBe(2 * OLED_PANEL_RAM_BYTES + SEGMENT_DISPLAY_RAM_BYTES)
    })

    it('budgets a Transport Display at what the driver actually costs', () => {
      // The provisional figure here was a full 240x320 RGB565 frame — 153,600
      // bytes — chosen to fail safe before the driver existed. The driver
      // keeps no framebuffer at all: neither 115 KB nor 153 KB fits beside
      // FastLED and audio, so each field caches the text or the integer it
      // last drew. Hundreds of bytes, on fifty times the OLED's pixels.
      expect(DISPLAY_RAM_BYTES_BY_NODE_TYPE.TransportDisplay).toBe(TFT_PANEL_RAM_BYTES)
      expect(DISPLAY_RAM_BYTES_BY_NODE_TYPE.TransportDisplay).toBeLessThan(OLED_PANEL_RAM_BYTES)
      expect(DISPLAY_RAM_BYTES_BY_NODE_TYPE.TransportDisplay).toBeGreaterThan(0)
    })

    it('leaves the display cost in internal RAM when buffers move to PSRAM', () => {
      const nodes = [
        node('board', 'Board', { psramPolicy: 'on' }),
        node('sc', 'SolidColor'), node('fd', 'Fade'),
        node('out', 'MatrixOutput', { width: 4, height: 4 }),
        node('oled', 'InfoDisplay', { partId: 'sh1106-oled-128x64' }),
      ]
      const edges = [edge('e1', 'sc', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.psramBytes).toBe(48)
      expect(ram.internalBytes).toBe(48 + OLED_PANEL_RAM_BYTES)
    })

    it('has a RAM figure for every physical display in the library', () => {
      // The node-type -> struct map is the one part of this that cannot be
      // derived. A third panel with no entry would be measured as free.
      // `Display` is deliberately absent: a screen document is not hardware,
      // so it has no fixed cost — what it costs is its panel's draw buffer and
      // its own widget caches, priced through the mounted-panel plan, and
      // nothing at all when no panel shows it.
      for (const nodeType of DISPLAY_NODE_TYPES) {
        if (nodeType === 'Display') continue
        expect(DISPLAY_RAM_BYTES_BY_NODE_TYPE[nodeType]).toBeGreaterThan(0)
      }
      expect(DISPLAY_RAM_BYTES_BY_NODE_TYPE.Display).toBeUndefined()
      expect([...DISPLAY_NODE_TYPES].sort()).toEqual(['Display', 'InfoDisplay', 'SegmentDisplay', 'TransportDisplay'])
    })


    it('offloads frame/field buffers to PSRAM when Board policy is on', () => {
      const nodes = [node('board', 'Board', { psramPolicy: 'on' }), node('sc', 'SolidColor'),
        node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'sc', 'fd', 'frame'), edge('e2', 'fd', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.usesPsram).toBe(true)
      expect(ram.psramBytes).toBe(48)    // SolidColor's; Fade aliases the internal leds array
      expect(ram.internalBytes).toBe(48) // just the leds array
    })

    describe('collected patterns', () => {
      const show = (patternIds: string[], extra: StudioNode[] = [], size = 4) => ({
        nodes: [
          ...extra,
          node('pc', 'PatternCollection', { patternIds }), node('pm', 'PatternSlideshow'),
          node('out', 'MatrixOutput', { width: size, height: size }),
        ],
        edges: [
          { id: 'set', source: 'pc', sourceHandle: 'patternset', target: 'pm', targetHandle: 'patternset' } as unknown as StudioEdge,
          edge('o', 'pm', 'out', 'frame'),
        ],
      })
      const pattern = (chain: StudioNode[]) => ({
        nodes: [...chain, node('go', 'GroupOutput')],
        edges: chain.map((n, i) => edge(`e${i}`, n.id, chain[i + 1]?.id ?? 'go', 'frame')),
      })
      const groups = {
        trails: pattern([node('sc', 'SolidColor'), node('tr', 'Trails')]),
        feedback: pattern([node('sc', 'SolidColor'), node('fb', 'FrameFeedback', { delayFrames: 3 })]),
      } as GroupRegistry

      it('pools scratch, keeps persistent buffers and rings per pattern, and adds the transition pair', () => {
        const { nodes, edges } = show(['trails', 'feedback'])
        const bare = estimateFirmwareRam(nodes, edges)!
        const priced = estimateFirmwareRam(nodes, edges, undefined, groups)!
        // Trails' own frame, the larger scratch set (one frame: Frame Feedback
        // draws into leds), showA and showB.
        expect(priced.frameBufferBytes - bare.frameBufferBytes).toBe(48 + 48 + 2 * 48)
        // The ring stays internal without PSRAM: (delay + current slot) frames.
        expect(priced.statefulBytes - bare.statefulBytes).toBe(4 * 48)
      })

      it('prices one pattern for Pattern Insights exactly as a show of that pattern is priced', () => {
        // The picker and the Insights card read estimatePatternFirmwareRam; the
        // deploy gate reads estimateFirmwareRam. A pattern alone in a show
        // costs what it keeps, its scratch, and the show's transition pair.
        for (const id of ['trails', 'feedback']) {
          const { nodes, edges } = show([id])
          const bare = estimateFirmwareRam(nodes, edges)!
          const priced = estimateFirmwareRam(nodes, edges, undefined, groups)!
          const alone = estimatePatternFirmwareRam(groups[id], { w: 4, h: 4 })
          expect(alone.totalBytes).toBe(alone.keptBytes + alone.scratchBytes)
          expect(priced.internalBytes - bare.internalBytes).toBe(alone.totalBytes + 2 * 48)
        }
        // Trails keeps its own frame and borrows one; the ring is all kept.
        expect(estimatePatternFirmwareRam(groups.trails, { w: 4, h: 4 })).toMatchObject({ keptBytes: 48, scratchBytes: 48, totalBytes: 96 })
        expect(estimatePatternFirmwareRam(groups.feedback, { w: 4, h: 4 })).toMatchObject({ keptBytes: 4 * 48, scratchBytes: 48, totalBytes: 5 * 48 })
      })

      it('counts the buffers of nodes inside a group nested in a pattern', () => {
        const nested = {
          inner: pattern([node('sc', 'SolidColor'), node('fb', 'FrameFeedback', { delayFrames: 3 })]),
          outer: {
            nodes: [{ ...node('g', 'Group', { groupId: 'inner' }), data: { ...node('g', 'Group', { groupId: 'inner' }).data, outputs: [{ id: 'frame' }] } }, node('go', 'GroupOutput')],
            edges: [edge('e', 'g', 'go', 'frame')],
          },
        } as unknown as GroupRegistry
        const price = (id: string, registry: GroupRegistry) => {
          const { nodes, edges } = show([id])
          return estimateFirmwareRam(nodes, edges, undefined, registry)!
        }
        expect(price('outer', nested).statefulBytes).toBe(price('inner', nested).statefulBytes)
        expect(price('outer', nested).internalBytes).toBeGreaterThanOrEqual(price('inner', nested).internalBytes)
      })

      it('keeps a Field Formula that reads prev per pattern and pools the fields that do not', () => {
        const fieldPattern = (formula: string) => ({
          nodes: [node('ff', 'FieldFormula', { formula }), node('paint', 'FieldToFrame'), node('go', 'GroupOutput')],
          edges: [
            { id: 'f', source: 'ff', sourceHandle: 'field', target: 'paint', targetHandle: 'field' } as unknown as StudioEdge,
            edge('o', 'paint', 'go', 'frame'),
          ],
        })
        const fields = {
          kept: fieldPattern('max(prev * 0.9, r)'),
          keptToo: fieldPattern('prev + 0.01'),
          scratch: fieldPattern('sin8(r*200 + t*60)/255'),
        } as GroupRegistry
        const { nodes, edges } = show(['kept', 'keptToo', 'scratch'])
        const bare = estimateFirmwareRam(nodes, edges)!
        const priced = estimateFirmwareRam(nodes, edges, undefined, fields)!
        // Two persistent 16-float fields of their own plus one pooled scratch field.
        expect(priced.fieldBufferBytes - bare.fieldBufferBytes).toBe(2 * 64 + 64)
      })

      it('moves the patterns\' buffers and rings to PSRAM with the board', () => {
        const { nodes, edges } = show(['trails', 'feedback'], [node('board', 'Board', { psramPolicy: 'on' })])
        const bare = estimateFirmwareRam(nodes, edges)!
        const priced = estimateFirmwareRam(nodes, edges, undefined, groups)!
        expect(priced.internalBytes).toBe(bare.internalBytes)
        expect(priced.psramBytes - bare.psramBytes).toBe(48 + 48 + 2 * 48 + 4 * 48)
      })

      it('refuses a show whose patterns overflow the board before the toolchain runs', () => {
        // The case that reached the linker: an ESP32-S3 show with a Frame
        // Feedback in many of its patterns, at 32x32.
        const ids = Array.from({ length: 20 }, (_, i) => `p${i}`)
        const many = Object.fromEntries(ids.map((id) => [id, groups.feedback])) as GroupRegistry
        const { nodes, edges } = show(ids, [node('board', 'Board', { profileId: 'espressif-esp32-s3-devkitc-1' })], 32)
        expect(findFirmwareRamBudgetIssue(nodes, edges)).toBeNull()
        const issue = findFirmwareRamBudgetIssue(nodes, edges, undefined, many)
        expect(issue?.largestContributor.label).toBe('simulation state')
        expect(validateGraph(nodes, edges, '', undefined, many).errors).toContain(issue!.message)
      })
    })

    it('offloads FrameFeedback history to PSRAM with the render buffers', () => {
      const nodes = [node('board', 'Board', { psramPolicy: 'on' }), node('sc', 'SolidColor'),
        node('fb', 'FrameFeedback', { delayFrames: 3 }), node('out', 'MatrixOutput', { width: 4, height: 4 })]
      const edges = [edge('e1', 'sc', 'fb', 'frame'), edge('e2', 'fb', 'out', 'frame')]
      const ram = estimateFirmwareRam(nodes, edges)!
      expect(ram.statefulBytes).toBe(0)
      expect(ram.psramBytes).toBe(48 + 16 * 3 * 4)
      expect(ram.internalBytes).toBe(48)
    })

    it('surfaces a large internal-RAM estimate as a validateGraph warning', () => {
      // 64x64 is the largest panel the app will actually build, and four CRGB
      // buffers of it (the leds array plus a four-node chain whose last node
      // renders straight into leds) is 48 KB.
      const nodes = [
        node('sc', 'SolidColor'), node('blur', 'Blur2D'), node('trails', 'Trails'),
        node('fd', 'Fade'), node('out', 'MatrixOutput', { width: 64, height: 64 }),
      ]
      const edges = [
        edge('e1', 'sc', 'blur', 'frame'),
        edge('e2', 'blur', 'trails', 'frame'),
        edge('e3', 'trails', 'fd', 'frame'),
        edge('e4', 'fd', 'out', 'frame'),
      ]
      const { warnings } = validateGraph(nodes, edges)
      expect(warnings.some(w => w.includes('internal RAM'))).toBe(true)
    })

    it('does not warn about internal RAM for a small graph', () => {
      const nodes = [node('sc', 'SolidColor'), node('out', 'MatrixOutput', { width: 8, height: 8 })]
      const edges = [edge('e1', 'sc', 'out', 'frame')]
      const { warnings } = validateGraph(nodes, edges)
      expect(warnings.some(w => w.includes('internal RAM'))).toBe(false)
    })
  })

  describe('findPreviewOnlyWarnings', () => {
    it('warns when a MidiInput node is wired to something', () => {
      const nodes = [node('midi', 'MidiInput'), node('math', 'Math')]
      const edges = [edge('e1', 'midi', 'math', 'a')]
      const warnings = findPreviewOnlyWarnings(nodes, edges)
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('preview-only')
    })

    it('does not warn about an unwired MidiInput node (already flagged as isolated)', () => {
      const nodes = [node('midi', 'MidiInput')]
      expect(findPreviewOnlyWarnings(nodes, [])).toHaveLength(0)
    })

    it('does not warn about other input nodes with real firmware equivalents', () => {
      const nodes = [node('btn', 'ButtonBank', { buttons: singleButtonRow(0) }), node('math', 'Math')]
      const edges = [edge('e1', 'btn', 'math', 'a')]
      expect(findPreviewOnlyWarnings(nodes, edges)).toHaveLength(0)
    })

    it('does not warn about an RTCInput node now that firmware clock support exists', () => {
      const nodes = [node('rtc', 'RTCInput'), node('math', 'Math')]
      const edges = [edge('e1', 'rtc', 'math', 'a')]
      expect(findPreviewOnlyWarnings(nodes, edges)).toHaveLength(0)
    })

    it('surfaces the preview-only warning from validateGraph', () => {
      const nodes = [node('midi', 'MidiInput'), node('math', 'Math'), node('out', 'MatrixOutput')]
      const edges = [edge('e1', 'midi', 'math', 'a'), edge('e2', 'math', 'out', 'frame')]
      const { warnings } = validateGraph(nodes, edges)
      expect(warnings.some(w => w.includes('preview-only'))).toBe(true)
    })

    it('warns when an RTCInput manual start time is not a real date', () => {
      const nodes = [
        node('rtc', 'RTCInput', { timeSource: 'Manual', startYear: 2026, startMonth: 2, startDay: 31, startHour: 12, startMinute: 0, startSecond: 0 }),
        node('math', 'Math'),
      ]
      const { warnings } = validateGraph(nodes, [edge('e1', 'rtc', 'math', 'a')])
      expect(warnings.some(w => w.includes('invalid manual RTC start date/time'))).toBe(true)
    })

    // Schedule problems used to come back with an empty nodeIds, so clicking
    // one in Graph Health could not select or fit the offending node.
    it('attributes schedule warnings to the node that owns them', () => {
      const nodes = [
        node('sched', 'ScheduleTrigger', { scheduleMode: 'Window', start: '18:00', end: '20:00' }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ]
      const diagnostics = buildGraphDiagnostics(nodes, [edge('e1', 'sched', 'out', 'frame')], {})
      const schedule = diagnostics.filter((issue) => issue.id.startsWith('schedule-'))
      expect(schedule.length).toBeGreaterThan(0)
      expect(schedule.every((issue) => issue.nodeIds.includes('sched'))).toBe(true)
    })

    it('warns when a schedule window starts and ends at the same time', () => {
      const nodes = [
        node('sched', 'ScheduleTrigger', { scheduleMode: 'Window', start: '18:30', end: '18:30:00' }),
        node('rtc', 'RTCInput'),
      ]
      const { warnings } = validateGraph(nodes, [edge('e1', 'rtc', 'sched', 'dateTime')])
      expect(warnings.some((w) => w.includes('starts and ends at the same time'))).toBe(true)
      expect(warnings.some((w) => w.includes('should be wired'))).toBe(false)
    })

    it('warns about a schedule with no clock or an unreadable time', () => {
      const nodes = [node('sched', 'ScheduleTrigger', { scheduleMode: 'Window', start: '18:00', end: '25:00' })]
      const { warnings } = validateGraph(nodes, [])
      expect(warnings.some((w) => w.includes("should be wired to a Clock's DateTime"))).toBe(true)
      expect(warnings.some((w) => w.includes('invalid schedule time'))).toBe(true)
      // Trigger mode has no end, so an unreadable one is not reported.
      const trigger = validateGraph([node('sched', 'ScheduleTrigger', { scheduleMode: 'Trigger', start: '7:15', end: '' })], [])
      expect(trigger.warnings.some((w) => w.includes('invalid schedule time'))).toBe(false)
    })

    // Preview falls back to the browser clock, so a missing RTC wire is
    // invisible until the sketch is flashed and shows dashes forever.
    it('flags a clock-mode ClockDisplay with no time source wired', () => {
      const nodes = [
        node('clk', 'ClockDisplay', { displayMode: 'Digital HH:MM' }),
        node('out', 'MatrixOutput', { width: 8, height: 8 }),
      ]
      const diagnostics = buildGraphDiagnostics(nodes, [edge('e1', 'clk', 'out', 'frame')], {})
      expect(diagnostics).toContainEqual(expect.objectContaining({
        id: 'clk-clock-no-time',
        severity: 'warning',
        nodeIds: ['clk'],
      }))
    })

    it('does not flag a wired clock, or a stopwatch that needs no clock', () => {
      const out = node('out', 'MatrixOutput', { width: 8, height: 8 })
      const wired = buildGraphDiagnostics(
        [node('rtc', 'RTCInput'), node('clk', 'ClockDisplay', { displayMode: 'Analog' }), out],
        [edge('e1', 'rtc', 'clk', 'dateTime'), edge('e2', 'clk', 'out', 'frame')],
        {},
      )
      expect(wired.some((issue) => issue.id === 'clk-clock-no-time')).toBe(false)

      const stopwatch = buildGraphDiagnostics(
        [node('clk', 'ClockDisplay', { displayMode: 'Stopwatch' }), out],
        [edge('e1', 'clk', 'out', 'frame')],
        {},
      )
      expect(stopwatch.some((issue) => issue.id === 'clk-clock-no-time')).toBe(false)
    })

    it('flags a Stopwatch/Timer face with no Seconds wired, and not one with a Timer', () => {
      const out = node('out', 'MatrixOutput', { width: 8, height: 8 })
      const bare = buildGraphDiagnostics(
        [node('clk', 'ClockDisplay', { displayMode: 'Timer' }), out],
        [edge('e1', 'clk', 'out', 'frame')],
        {},
      )
      expect(bare).toContainEqual(expect.objectContaining({ id: 'clk-clock-no-seconds', severity: 'warning', nodeIds: ['clk'] }))
      expect(bare.some((issue) => issue.id === 'clk-clock-no-time')).toBe(false)

      const wired = buildGraphDiagnostics(
        [node('t', 'Timer'), node('clk', 'ClockDisplay', { displayMode: 'Timer' }), out],
        [edge('e0', 't', 'clk', 'seconds'), edge('e1', 'clk', 'out', 'frame')],
        {},
      )
      expect(wired.some((issue) => issue.id === 'clk-clock-no-seconds')).toBe(false)
    })
  })
})

describe('runs wired in parallel off one pin', () => {
  function out(id: string, props: Record<string, unknown>): StudioNode {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: `Output ${id}`, nodeType: 'MatrixOutput', category: 'output',
        properties: props, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
  }
  const feed = (id: string, target: string) => (
    { id, source: 'sc', sourceHandle: 'frame', target, targetHandle: 'frame' } as unknown as StudioEdge
  )

  it('counts every physical run in the power estimate', () => {
    // Two panels on one wire are still two panels on the PSU. Counting the
    // shared array once here would under-read the draw by half, in exactly the
    // situation where a brownout happens.
    const nodes = [
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    expect(estimatePowerLoad(nodes)!.ledCount).toBe(512)
  })

  it('counts the shared leds array once in the RAM estimate', () => {
    const nodes = [
      node('sc', 'SolidColor'),
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    expect(estimateFirmwareRam(nodes, edges)!.ledsArrayBytes).toBe(256 * 3)
  })

  it('does not call a deliberately shared pin a conflict', () => {
    const nodes = [
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    expect(findPinConflicts(nodes, edges)).toEqual([])
    // Without the shared frame they are two independent runs colliding.
    expect(findPinConflicts(nodes, [feed('e1', 'a')])).toEqual([expect.stringContaining('GPIO 18')])
  })

  it('does not call a deliberately shared pin an error in Graph Health either', () => {
    // Graph Health keeps its own pin-collision walk, separate from
    // findPinConflicts. Exempting only the latter left the drawer still
    // reporting "GPIO 18 is assigned twice" on a pair the app had just wired
    // in parallel on purpose — reported from the bench.
    const nodes = [
      node('sc', 'SolidColor'),
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    const pinErrors = buildGraphDiagnostics(nodes, edges).filter((d) => d.category === 'pins')
    expect(pinErrors).toEqual([])
  })

  it('still reports a genuine collision in Graph Health', () => {
    const nodes = [
      node('sc', 'SolidColor'),
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    // Only one is wired, so they are two independent runs sharing a GPIO.
    const collisions = buildGraphDiagnostics(nodes, [feed('e1', 'a')])
      .filter((d) => d.category === 'pins')
    expect(collisions).toHaveLength(1)
    expect(collisions[0].title).toContain('GPIO 18')
  })

  it('reports uneven parallel runs as a warning, never an error', () => {
    // Eight strips forming a star with four of them half length is a real
    // build, and taking a prefix is what the designer wants there. Worth
    // saying, never worth blocking an upload over.
    const nodes = [
      node('sc', 'SolidColor'),
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'strip', ledCount: 60, dataPin: 18 }),
    ]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    const found = buildGraphDiagnostics(nodes, edges)
      .filter((d) => d.title === 'Parallel runs are different lengths')
    expect(found).toHaveLength(1)
    expect(found[0].severity).toBe('warning')

    const { errors, warnings } = validateGraph(nodes, edges)
    expect(warnings.some((w) => w.includes('lights only the first 60 pixels'))).toBe(true)
    expect(errors.some((e) => e.includes('wired in parallel'))).toBe(false)
  })

  it('flags a mirror of a different length, which cannot show the same data', () => {
    const nodes = [
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'strip', ledCount: 60, dataPin: 18 }),
    ]
    const issues = findMirroredOutputMismatches(nodes, [feed('e1', 'a'), feed('e2', 'b')])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toContain('first 60 pixels')
  })

  it('says nothing when the parallel runs match', () => {
    const nodes = [
      out('a', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
      out('b', { form: 'matrix', width: 16, height: 16, dataPin: 18 }),
    ]
    expect(findMirroredOutputMismatches(nodes, [feed('e1', 'a'), feed('e2', 'b')])).toEqual([])
  })
})

describe('LED strings count toward the hardware estimates', () => {
  // A strip-only build used to report a 0 mA draw and a 0-byte buffer, because
  // only a width x height grid was understood. Silently confident, and wrong in
  // exactly the case where the draw matters — 300 LEDs is a real power budget.
  function ledString(id: string, ledCount: number): StudioNode {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'LED String', nodeType: 'MatrixOutput', category: 'output',
        properties: { form: 'strip', ledCount, chipset: 'WS2812B', colorOrder: 'GRB', dataPin: 18 },
        inputs: [], outputs: [],
      },
    } as unknown as StudioNode
  }

  it('counts a strip LED run in the power estimate', () => {
    const estimate = estimatePowerLoad([ledString('s', 300)])
    expect(estimate).not.toBeNull()
    expect(estimate!.ledCount).toBe(300)
    expect(estimate!.worstCaseMa).toBeGreaterThan(0)
  })

  it('counts a strip in the firmware RAM estimate', () => {
    const estimate = estimateFirmwareRam([ledString('s', 300)], [])
    expect(estimate).not.toBeNull()
  })

  it('adds a strip and a panel together', () => {
    const panel = {
      id: 'm', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: 'LED Matrix', nodeType: 'MatrixOutput', category: 'output',
        properties: { form: 'matrix', width: 16, height: 16, chipset: 'WS2812B' },
        inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    expect(estimatePowerLoad([panel, ledString('s', 60)])!.ledCount).toBe((16 * 16) + 60)
  })
})

/*
 * A panel switched off by its own glass has nothing left to switch it on.
 *
 * The firmware is behaving as specified here — off means dark, no touch read,
 * outputs at rest — so nothing downstream will report it. It is a shape only
 * the graph can see, and only before the board is flashed.
 */
describe('findPanelEnableRecoveryIssues', () => {
  const panel = (id = 'tft') => node(id, 'TransportDisplay', {
    partId: 'st7789v-xpt2046-touch-240x320', tftLayout: 'Custom design', displayId: 'screen',
  })
  const touchFor = (panelId = 'tft') => node(`${panelId}-touch`, 'TouchInput', { panelId })
  const wire = (id: string, source: string, sourceHandle: string, target: string, targetHandle: string): StudioEdge =>
    ({ id, source, sourceHandle, target, targetHandle }) as unknown as StudioEdge

  it('warns when the panel’s own Touch node is the only source of Enabled', () => {
    const issues = findPanelEnableRecoveryIssues(
      [panel(), touchFor()],
      [wire('e', 'tft-touch', 'widget:toggle:out', 'tft', 'enabled')],
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ panelId: 'tft', touchNodeId: 'tft-touch' })
    expect(issues[0].message).toContain('cannot turn it back on')

    const diagnostics = buildGraphDiagnostics(
      [panel(), touchFor()],
      [wire('e', 'tft-touch', 'widget:toggle:out', 'tft', 'enabled')],
    ).filter((entry) => entry.id.startsWith('panel-enable-recovery-'))
    expect(diagnostics).toHaveLength(1)
    // A warning, not an error: the graph builds and does exactly what it says.
    expect(diagnostics[0].severity).toBe('warning')
    expect(diagnostics[0].nodeIds).toEqual(['tft', 'tft-touch'])
  })

  it('sees through a latch and any other logic in between', () => {
    const issues = findPanelEnableRecoveryIssues(
      [panel(), touchFor(), node('latch', 'Trigger', { triggerOp: 'toggle' }), node('invert', 'Not')],
      [
        wire('a', 'tft-touch', 'widget:toggle:out', 'latch', 'trigger'),
        wire('b', 'latch', 'out', 'invert', 'x'),
        wire('c', 'invert', 'result', 'tft', 'enabled'),
      ],
    )
    expect(issues).toHaveLength(1)
  })

  it('stays quiet when an independent source can bring it back', () => {
    // Max over the two booleans is an OR: either source can raise Enabled.
    const nodes = [panel(), touchFor(), node('btn', 'ButtonBank', { buttons: singleButtonRow(12) }), node('any', 'Math', { mathOp: 'max' })]
    expect(findPanelEnableRecoveryIssues(nodes, [
      wire('a', 'tft-touch', 'widget:toggle:out', 'any', 'a'),
      wire('b', 'btn', FIRST_BUTTON_HANDLE, 'any', 'b'),
      wire('c', 'any', 'result', 'tft', 'enabled'),
    ])).toEqual([])

    // The button alone.
    expect(findPanelEnableRecoveryIssues(nodes, [
      wire('a', 'btn', FIRST_BUTTON_HANDLE, 'tft', 'enabled'),
    ])).toEqual([])
  })

  it('treats another panel’s glass as an independent route', () => {
    const issues = findPanelEnableRecoveryIssues(
      [panel(), touchFor(), panel('deck'), touchFor('deck')],
      [wire('a', 'deck-touch', 'widget:toggle:out', 'tft', 'enabled')],
    )
    expect(issues).toEqual([])
  })

  it('says nothing about an unwired Enabled or a panel with no glass', () => {
    // The property is the gate; no touch can move it.
    expect(findPanelEnableRecoveryIssues([panel(), touchFor()], [])).toEqual([])
    // No paired Touch node at all — nothing to disable it from.
    expect(findPanelEnableRecoveryIssues(
      [panel(), node('btn', 'ButtonBank', { buttons: singleButtonRow(12) })],
      [wire('a', 'btn', FIRST_BUTTON_HANDLE, 'tft', 'enabled')],
    )).toEqual([])
  })
})

/*
 * Both halves of a touch control that is doing nothing. Neither is repaired by
 * removing anything: a control drawn before its wire, or wired before it is
 * composed onto the screen, is an ordinary half-finished state.
 */
describe('inert touch controls', () => {
  const panel = libraryNode('tft', 'TransportDisplay', { tftLayout: 'Custom design', displayId: 'panel' })
  const touch = libraryNode('touch', 'TouchInput', { panelId: 'tft' })
  const juggle = libraryNode('juggle', 'Juggle', { count: 4 })
  const slider = (bounds?: { x: number; y: number; width: number; height: number }) => ({
    id: 'slider', type: 'Slider' as const, label: 'Count',
    ...(bounds ? { bounds } : {}),
    properties: { min: 1, max: 8, step: 1, orientation: 'horizontal' },
  })
  const documents = (widget: ReturnType<typeof slider>) => ({
    panel: { ...createDisplayDocument('panel', 240, 320), widgets: [widget] },
  })
  const wire = [{
    id: 'w', source: 'touch', sourceHandle: 'widget:slider:out',
    target: 'juggle', targetHandle: 'count',
  }] as unknown as StudioEdge[]

  it('reports a wired control nobody placed, and carries the repair', () => {
    // Nothing on the canvas shows this: the widget lives in a screen design one
    // workspace away, and the firmware can read a control no finger can reach.
    const found = buildGraphDiagnostics([panel, touch, juggle], wire, {
      displayDocuments: documents(slider()),
    }).filter((issue) => issue.id.startsWith('inert-control'))

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      severity: 'warning',
      title: 'This control has nowhere to be touched',
      action: 'place-touch-control',
      repair: { kind: 'place-touch-control', displayId: 'panel', widgetId: 'slider' },
    })
    expect(found[0].nodeIds).toContain('touch')
  })

  it('reports a placed control nothing drives, and names the gesture rather than guessing', () => {
    // No performing repair: the wire has to be aimed at one property, and only
    // the author can choose which.
    const found = buildGraphDiagnostics([panel, touch, juggle], [], {
      displayDocuments: documents(slider({ x: 0, y: 0, width: 96, height: 48 })),
    }).filter((issue) => issue.id.startsWith('inert-control'))

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'warning', title: 'This control sets nothing' })
    expect(found[0].action).toBeUndefined()
    expect(found[0].fix).toMatch(/Add control/)
  })

  describe('a template’s controls', () => {
    const player = libraryNode('player', 'PatternMaster', {})
    const display = { id: 'd', source: 'player', sourceHandle: 'display', target: 'tft', targetHandle: 'display' } as unknown as StudioEdge
    const controls = { id: 'c', source: 'touch', sourceHandle: 'controls', target: 'player', targetHandle: 'controls' } as unknown as StudioEdge
    const templated = () => ({ panel: applyDisplayTemplate(createDisplayDocument('panel', 320, 240), 'minimal-transport') })
    const touchIssues = (edges: StudioEdge[]) => buildGraphDiagnostics([panel, touch, player], edges, {
      displayDocuments: templated(),
    }).filter((issue) => issue.id.startsWith('inert-control') || issue.id.startsWith('template-controls'))

    it('are said once per screen, with a button that connects them', () => {
      const found = touchIssues([display])
      expect(found).toHaveLength(1)
      expect(found[0]).toMatchObject({
        title: 'Screen controls aren’t connected yet',
        action: 'connect-template-controls',
        repair: { kind: 'connect-template-controls', panelId: 'tft' },
      })
      expect(found[0].fix).toMatch(/one Controls wire/)
    })

    it('are carried by the Touch node’s Controls wire, so nothing is reported', () => {
      expect(touchIssues([display, controls])).toEqual([])
    })

    it('still report a second control the Controls wire does not carry', () => {
      const documents = templated()
      const first = documents.panel.widgets.find((widget) => widget.properties.controlRole !== undefined && widget.bounds)!
      documents.panel.widgets.push({ ...first, id: 'spare', label: 'Spare' })
      const found = buildGraphDiagnostics([panel, touch, player], [display, controls], {
        displayDocuments: documents,
      }).filter((issue) => issue.id.startsWith('inert-control') || issue.id.startsWith('template-controls'))

      expect(found).toHaveLength(1)
      expect(found[0]).toMatchObject({ id: 'inert-control-unconnected-tft-spare-unconnected', title: 'This control sets nothing' })
    })

    it('explain what is missing, without a button, when the screen has no source yet', () => {
      const found = touchIssues([])
      expect(found).toHaveLength(1)
      expect(found[0].action).toBeUndefined()
      expect(found[0].fix).toMatch(/Display input/)
    })
  })

  it('says nothing about a control that is both placed and driving something', () => {
    expect(buildGraphDiagnostics([panel, touch, juggle], wire, {
      displayDocuments: documents(slider({ x: 0, y: 0, width: 96, height: 48 })),
    }).filter((issue) => issue.id.startsWith('inert-control'))).toEqual([])
  })

  it('judges a design two panels share by each panel’s own wires', () => {
    const second = libraryNode('tft2', 'TransportDisplay', { tftLayout: 'Custom design', displayId: 'panel' })
    const secondTouch = libraryNode('touch2', 'TouchInput', { panelId: 'tft2' })
    const found = buildGraphDiagnostics([panel, second, touch, secondTouch, juggle], wire, {
      displayDocuments: documents(slider({ x: 0, y: 0, width: 96, height: 48 })),
    }).filter((issue) => issue.id.startsWith('inert-control'))

    expect(found.map((issue) => issue.id)).toEqual(['inert-control-unconnected-tft2-slider-unconnected'])
  })

  it('stays quiet about a wire into a property the node is currently ignoring', () => {
    /*
     * The third inert cause is deliberately left to the wire, which already
     * draws it dark. A Geometry Field knob belonging to another variant is a
     * correct graph, and a warning that fires on one of those teaches people to
     * stop reading the drawer.
     */
    const formula = libraryNode('ff', 'GeometryField', {
      ...libraryDefaults('GeometryField'), formulaType: 'goldenTiling',
    })
    const turns = [{
      id: 'w', source: 'touch', sourceHandle: 'widget:slider:out',
      target: 'ff', targetHandle: 'turns',
    }] as unknown as StudioEdge[]

    expect(buildGraphDiagnostics([panel, touch, formula], turns, {
      displayDocuments: documents(slider({ x: 0, y: 0, width: 96, height: 48 })),
    }).filter((issue) => issue.id.startsWith('inert-control'))).toEqual([])
  })

  it('says nothing about a widget that is not a control', () => {
    const text = {
      id: 'title', type: 'Text' as const, label: 'Title',
      properties: { text: 'x', align: 'left', fontSize: 16, wrap: false, maxLines: 1 },
    }
    expect(buildGraphDiagnostics([panel, touch], [], {
      displayDocuments: { panel: { ...createDisplayDocument('panel', 240, 320), widgets: [text] } },
    }).filter((issue) => issue.id.startsWith('inert-control'))).toEqual([])
  })
})

describe('diagnostic wording', () => {
  it('leads with the remedy a message already carries, rather than pointing back at it', () => {
    const player = libraryNode('master', 'PatternMaster', {})
    const out = libraryNode('out', 'MatrixOutput', { form: 'strip', ledCount: 30, dataPin: 27 })
    const button = libraryNode('btn', 'ButtonBank', { buttons: singleButtonRow(12) })
    const nodes = [player, out, button, libraryNode('sd', 'SDCard', {}), libraryNode('amp', 'Amplifier', {})]
    const edges = [
      { id: 'f', source: 'master', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { id: 'b', source: 'btn', sourceHandle: FIRST_BUTTON_HANDLE, target: 'out', targetHandle: 'ledToggle' },
    ] as unknown as StudioEdge[]
    const found = buildGraphDiagnostics(nodes, edges).find((d) => d.title === 'Output firmware cannot honour these controls')
    expect(found).toBeTruthy()
    expect(found!.fix).not.toMatch(/Follow the/)
    expect(found!.fix.length).toBeGreaterThan(0)
    expect(found!.message).not.toContain(found!.fix)
  })
})

describe('disconnected-node diagnostic and capability providers', () => {
  const disconnected = (nodes: StudioNode[]) =>
    buildGraphDiagnostics(nodes, []).filter((d) => d.id.endsWith('-disconnected')).map((d) => d.nodeIds[0])

  it('does not flag a microphone that an Audio node uses as its source', () => {
    const mic = node('mic', 'MicInput')
    // With no Audio node the mic is "not used yet" rather than "disconnected":
    // there is nothing to locate, and the fix is to add an Audio node.
    expect(disconnected([mic])).toEqual([])
    const unused = buildGraphDiagnostics([mic], []).find((d) => d.id === 'mic-unused')
    expect(unused?.action).toBe('add-audio-node')
    expect(unused?.nodeIds).toEqual([])
    expect(disconnected([mic, node('audio', 'Audio', { sourceId: 'kind:microphone' })])).not.toContain('mic')
    expect(disconnected([mic, node('audio', 'Audio', { sourceId: 'mic' })])).not.toContain('mic')
  })
})

describe('I2C pins go through the board pin check', () => {
  const rtc = (props: Record<string, unknown> = {}) => node('rtc', 'RtcModule', props)

  it('refuses SDA or SCL on an input-only pin', () => {
    // The pair carried no requirement, so the chip-table walk skipped it and
    // a DS3231 on the classic ESP32's input-only GPIO34/35 passed.
    const result = findBoardPinCompatibility([rtc({ sdaPin: 34, sclPin: 35 })], 'esp32:esp32:esp32')
    expect(result.errors).toEqual([
      expect.stringMatching(/RtcModule SCL uses pin 35, which doesn't support digital output/),
      expect.stringMatching(/RtcModule SDA uses pin 34, which doesn't support digital output/),
    ])
    expect(findBoardPinCompatibility([rtc({ sdaPin: 21, sclPin: 22 })], 'esp32:esp32:esp32').errors).toEqual([])
  })

  it('accepts every board\'s own default SDA/SCL pair', () => {
    // The requirement must not turn a reviewed default bus into an error on
    // any shipped board: an RTC left on the board's own pair is the common case.
    for (const profile of BOARD_PROFILES) {
      const fqbn = profile.compatibleFqbns[0]
      if (!fqbn || !rtcI2cPinsForProfile(profile)) continue
      const result = findBoardPinCompatibility([node('board', 'Board', { profileId: profile.id }), rtc()], fqbn)
      expect(result.errors, profile.id).toEqual([])
    }
  })
})

describe('mirrored clocked outputs share the clock pin on purpose', () => {
  function out(id: string, props: Record<string, unknown>): StudioNode {
    return {
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: `Output ${id}`, nodeType: 'MatrixOutput', category: 'output',
        properties: props, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
  }
  const feed = (id: string, target: string) => (
    { id, source: 'sc', sourceHandle: 'frame', target, targetHandle: 'frame' } as unknown as StudioEdge
  )
  const apa = (id: string, clockPin: number) => out(id, { form: 'matrix', width: 16, height: 16, chipset: 'APA102', dataPin: 18, clockPin })

  it('does not call the shared clock a collision', () => {
    // An APA102 mirror is soldered to the leader's data *and* clock lines.
    // Only the data pin was exempt, so every mirrored clocked chipset was
    // refused over the clock the pair shares by design.
    const nodes = [node('sc', 'SolidColor'), apa('a', 5), apa('b', 5)]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    expect(findPinConflicts(nodes, edges)).toEqual([])
    expect(buildGraphDiagnostics(nodes, edges).filter((d) => d.category === 'pins')).toEqual([])
    // Unwired from the shared frame they are two controllers on one clock.
    expect(findPinConflicts(nodes, [feed('e1', 'a')])).toEqual([
      expect.stringContaining('GPIO 18'), expect.stringContaining('GPIO 5'),
    ])
  })

  it('keeps a mirror\'s own clock pin as a real claim', () => {
    // A mirror naming a different clock pin is not sharing the leader's, so
    // that pin still collides with the button on it.
    const nodes = [node('sc', 'SolidColor'), apa('a', 5), apa('b', 19), node('btn', 'ButtonBank', { buttons: singleButtonRow(19) })]
    const edges = [feed('e1', 'a'), feed('e2', 'b')]
    expect(findPinConflicts(nodes, edges)).toEqual([expect.stringContaining('GPIO 19')])
  })
})

describe('a wired network stands in for the radio', () => {
  it('reads the board\'s own Ethernet port, not only a module on the bench', () => {
    // No shipped board is wired-only yet, so the profile and FQBN disagree on
    // purpose: the WT32-ETH01 profile puts the port on the board, the UNO FQBN
    // has no radio. Both the gate and Graph Health must ask `wiredNetworkIn`,
    // which knows the board's port, rather than `ethernetModuleIn`.
    const nodes = [
      node('board', 'Board', { profileId: 'wt32-eth01' }),
      node('rtc', 'RTCInput', { timeSource: 'NTP', ntpServer: 'pool.ntp.org' }),
    ]
    const radioError = (errors: string[]) => errors.some((error) => error.includes('require a Wi-Fi-capable'))
    expect(radioError(findBoardCompatibilityErrors(nodes, 'arduino:avr:uno'))).toBe(false)
    expect(radioError(findBoardCompatibilityErrors(nodes.slice(1), 'arduino:avr:uno'))).toBe(true)
    const card = (graph: StudioNode[]) => buildGraphDiagnostics(graph, [], { selectedFqbn: 'arduino:avr:uno' })
      .some((d) => d.id === 'rtc-board-network')
    expect(card(nodes)).toBe(false)
    expect(card(nodes.slice(1))).toBe(true)
  })
})

describe('an NTP Clock\'s time zone', () => {
  const clock = (id: string, timeZone: string) => node(id, 'RTCInput', { timeSource: 'NTP', ntpServer: 'pool.ntp.org', timeZone })
  const shared = (warnings: string[]) => warnings.some((warning) => warning.includes('share one time zone'))

  it('warns about a zone this version cannot read', () => {
    const { warnings } = validateGraph([clock('rtc', 'Mars/Olympus_Mons')], [])
    expect(warnings.some((warning) => warning.includes('time zone this version does not know'))).toBe(true)
    expect(validateGraph([clock('rtc', 'UTC+05:45')], []).warnings.join('\n')).not.toContain('time zone')
  })

  it('warns when an ESP board\'s clocks name different zones, which its one TZ cannot hold', () => {
    const esp = node('board', 'Board', { profileId: 'esp32-generic-devkit-38pin' })
    expect(shared(validateGraph([esp, clock('a', 'Europe/London'), clock('b', 'Europe/Paris')], []).warnings)).toBe(true)
    expect(shared(validateGraph([esp, clock('a', 'Europe/London'), clock('b', 'Europe/London')], []).warnings)).toBe(false)
    // The UNO R4 WiFi applies each clock's rule itself.
    const r4 = node('board', 'Board', { profileId: 'arduino-uno-r4-wifi' })
    expect(shared(validateGraph([r4, clock('a', 'Europe/London'), clock('b', 'Europe/Paris')], []).warnings)).toBe(false)
  })
})

describe('a sketch holds at most 255 patterns', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `p${index}`)
  const show = (count: number) => {
    const nodes = [
      node('lib', 'MusicLibrary'),
      node('pg', 'PerformanceGenerator'),
      node('coll', 'PatternCollection', { patternIds: ids(count) }),
      node('sd', 'SDCard'),
      node('amp', 'Amplifier'),
      node('out', 'MatrixOutput'),
    ]
    const edges = [
      { id: 'e2', source: 'coll', target: 'pg', sourceHandle: 'patternset', targetHandle: 'patternset' },
      { id: 'e3', source: 'pg', target: 'out', sourceHandle: 'frame', targetHandle: 'frame' },
    ] as unknown as StudioEdge[]
    return { nodes, edges }
  }

  it('refuses a wired collection the byte-wide pattern cursor cannot count', () => {
    // The show and SD-player sketches keep `cur` in a uint8_t and draw with
    // random8(PATTERN_COUNT), so a 256th pattern wraps the cursor and the rest
    // of the collection never plays.
    const fits = show(MAX_FIRMWARE_PATTERNS)
    expect(findDeployBlockingErrors(fits.nodes, fits.edges, 'esp32:esp32:esp32')).toEqual([])

    const over = show(MAX_FIRMWARE_PATTERNS + 1)
    const errors = findDeployBlockingErrors(over.nodes, over.edges, 'esp32:esp32:esp32')
    expect(errors).toEqual([expect.stringMatching(/PatternCollection holds 256 patterns, but a sketch can play at most 255/)])
    expect(validateGraph(over.nodes, over.edges, 'esp32:esp32:esp32').errors).toEqual(errors)
    const card = buildGraphDiagnostics(over.nodes, over.edges, { selectedFqbn: 'esp32:esp32:esp32' })
      .find((d) => d.id === 'coll-too-many-patterns')
    expect(card).toMatchObject({ severity: 'error', category: 'show', nodeIds: ['coll'] })
    expect(card?.fix).toContain('Remove 1 pattern')
  })

  it('leaves an unwired collection alone, since nothing compiles it', () => {
    const idle = show(MAX_FIRMWARE_PATTERNS + 1)
    const edges = idle.edges.filter((edge) => edge.id !== 'e2')
    expect(findPatternCountErrors(idle.nodes, edges)).toEqual([])
  })
})

describe('Bluetooth Music Player', () => {
  const graph = (playerProps: Record<string, unknown>, extra: StudioNode[] = []) => ({
    nodes: [
      node('out', 'MatrixOutput'), node('amp', 'Amplifier'),
      node('player', 'PatternMaster', { musicSource: 'Bluetooth', bluetoothName: 'Party Lights', ...playerProps }),
      ...extra,
    ],
    edges: [edge('e1', 'player', 'out', 'frame')],
  })
  const ids = (nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn }).map((issue) => issue.id)

  it('builds on a classic ESP32 without an SD card', () => {
    const { nodes, edges } = graph({})
    expect(ids(nodes, edges, 'esp32:esp32:esp32').filter((id) => /bluetooth|hardware/.test(id))).toEqual([])
    expect(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32').join('\n')).not.toMatch(/Bluetooth|SD card/)
  })

  // The S3 has Bluetooth Low Energy only, which cannot carry A2DP music.
  it('refuses a board without Bluetooth Classic', () => {
    const { nodes, edges } = graph({})
    expect(ids(nodes, edges, 'esp32:esp32:esp32s3')).toContain('player-bluetooth-board')
    expect(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3').join('\n')).toMatch(/needs a classic ESP32/)
  })

  it('refuses a power amplifier with no I2S stage', () => {
    const nodes = [node('out', 'MatrixOutput'), node('power', 'PowerAmplifier'),
      node('player', 'PatternMaster', { musicSource: 'Bluetooth', bluetoothName: 'Party Lights' })]
    expect(ids(nodes, [edge('e1', 'player', 'out', 'frame')], 'esp32:esp32:esp32')).toContain('player-bluetooth-i2s')
  })

  it('refuses a name that cannot be advertised', () => {
    for (const bluetoothName of ['', 'x'.repeat(33), 'Lights"; evil();']) {
      const { nodes, edges } = graph({ bluetoothName })
      expect(ids(nodes, edges, 'esp32:esp32:esp32')).toContain('player-bluetooth-name')
    }
  })

  it('says the music is missing when an SD Card source has no card', () => {
    const { nodes, edges } = graph({ musicSource: 'SD Card' })
    const issue = buildGraphDiagnostics(nodes, edges, {}).find((entry) => entry.id === 'player-player-hardware')
    expect(issue?.fix).toMatch(/Music Source to Bluetooth/)
  })
})

describe('Internet Radio Music Player', () => {
  const jazz = [{ name: 'Jazz', url: 'http://jazz.example.com/live' }]
  const graph = (playerProps: Record<string, unknown>, extra: StudioNode[] = []) => ({
    nodes: [
      node('out', 'MatrixOutput'), node('amp', 'Amplifier'),
      node('player', 'PatternMaster', { musicSource: 'Internet Radio', stations: jazz, ...playerProps }),
      ...extra,
    ],
    edges: [edge('e1', 'player', 'out', 'frame')],
  })
  const ids = (nodes: StudioNode[], edges: StudioEdge[], selectedFqbn: string) =>
    buildGraphDiagnostics(nodes, edges, { selectedFqbn }).map((issue) => issue.id)
  afterEach(() => useNetworkCredentialsStore.getState().removeCredentials('player'))

  it('builds on an ESP32-S3 with stations and no card', () => {
    const { nodes, edges } = graph({})
    expect(ids(nodes, edges, 'esp32:esp32:esp32s3').filter((id) => /radio|hardware|board-network/.test(id))).toEqual([])
    expect(findDeployBlockingErrors(nodes, edges, 'esp32:esp32:esp32s3').join('\n')).not.toMatch(/radio|SD card|Art-Net/)
  })

  // It names its own board problem, not the Art-Net and NTP one.
  it('refuses a board that cannot stream', () => {
    const { nodes, edges } = graph({})
    expect(ids(nodes, edges, 'arduino:avr:uno')).toContain('player-radio-board')
    expect(ids(nodes, edges, 'arduino:avr:uno')).not.toContain('player-board-network')
    expect(findDeployBlockingErrors(nodes, edges, 'arduino:avr:uno').join('\n')).toMatch(/ESP32 with Wi-Fi/)
    expect(findDeployBlockingErrors(nodes, edges, 'arduino:avr:uno').join('\n')).not.toMatch(/Art-Net/)
  })

  it('refuses a power amplifier with no I2S stage', () => {
    const nodes = [node('out', 'MatrixOutput'), node('power', 'PowerAmplifier'),
      node('player', 'PatternMaster', { musicSource: 'Internet Radio', stations: jazz })]
    expect(ids(nodes, [edge('e1', 'player', 'out', 'frame')], 'esp32:esp32:esp32s3')).toContain('player-radio-i2s')
  })

  it('needs somewhere for its stations to come from', () => {
    const empty = graph({ stations: [] })
    const blocking = findDeployBlockingErrors(empty.nodes, empty.edges, 'esp32:esp32:esp32s3').join('\n')
    expect(blocking).toMatch(/no stations/)
    // A card playlist can supply them, so an empty list is only a warning.
    const carded = graph({ stations: [] }, [node('card', 'SDCard')])
    const issue = buildGraphDiagnostics(carded.nodes, carded.edges, {}).find((entry) => entry.id === 'player-radio-stations')
    expect(issue).toMatchObject({ severity: 'warning', message: expect.stringContaining('/stations.m3u') })
  })

  it('names stations a hand-edited save would lose, and a bad access code', () => {
    const { nodes, edges } = graph({ stationPage: true, stations: [...jazz, { name: 'Bad', url: 'http://x.example.com/a b' }] })
    useNetworkCredentialsStore.getState().setCredentials('player', { accessCode: 'abc' })
    const found = ids(nodes, edges, 'esp32:esp32:esp32s3')
    expect(found).toContain('player-radio-invalid')
    expect(found).toContain('player-radio-access-code')
  })

  it('warns when the Wi-Fi name is missing, as for every network user', () => {
    const { nodes, edges } = graph({})
    expect(buildGraphDiagnostics(nodes, edges, {}).map((issue) => issue.message)).toContainEqual(expect.stringMatching(/missing its Wi-Fi SSID/))
  })
})
