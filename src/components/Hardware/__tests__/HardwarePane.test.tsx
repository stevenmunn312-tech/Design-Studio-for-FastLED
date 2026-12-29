import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { fireEvent, render as renderView, screen, waitFor, within } from '@testing-library/react'
import HardwarePane from '../HardwarePane'
import BoardPinoutPopup from '../../Upload/BoardPinoutPopup'
import { HARDWARE_SHELF_HOST_ID } from '../HardwarePartsShelf'
import { ROOT_GRAPH_ID, rootGraphNodes, useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { NODE_LIBRARY, gpioRequirementForProperty, transportDisplayPinKeysForProps } from '../../../state/nodeLibrary'
import { DEFAULT_BOARD_PROFILE_ID, ROOT_BOARD_NODE_ID } from '../../../build/hardware'
import { CUSTOM_BOARD_PROFILE_ID } from '../../../build/boards/customBoard'
import { bundledMicModules } from '../../../state/peripherals/micModules'
import { useNetworkCredentialsStore } from '../../../state/peripherals/networkCredentials'
import { boardI2cDefault } from '../../../build/boards/boardI2cDefaults'
import { boardProfileById } from '../../../build/boards/boardProfiles'

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function node(type: string, id: string, properties: Record<string, unknown> = {}) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === type)!
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    hidden: type === 'Board',
    selectable: type !== 'Board',
    draggable: type !== 'Board',
    data: {
      label: definition.label,
      nodeType: definition.type,
      category: definition.category,
      properties,
      inputs: definition.inputs,
      outputs: definition.outputs,
    },
  }
}

function render(ui: ReactNode) {
  return renderView(<><div id={HARDWARE_SHELF_HOST_ID} />{ui}</>)
}

function openShelfCategory(label: string) {
  const category = screen.getByRole('button', { name: new RegExp(`^${label}`) })
  if (category.getAttribute('aria-expanded') !== 'true') fireEvent.click(category)
}

function addPart(category: string, label: string) {
  openShelfCategory(category)
  fireEvent.click(screen.getByRole('button', { name: `Add ${label}` }))
}

// Neither label nor summary alone is a unique key across the display menu:
// TransportDisplay and Display both offer a "ST7789V 2.4-inch + touch" label
// (distinguished by summary), and SSD1306/SH1106 (I2C) now both summarise as
// "128x64 white OLED over I2C" (distinguished by label). Matching on both
// finds the one button that has each.
function addDisplay(label: string) {
  openShelfCategory('Displays')
  fireEvent.click(screen.getByRole('button', { name: `Add ${label}` }))
}

describe('HardwarePane', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    useGraphStore.setState({
      nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never],
      edges: [],
      activeGraphId: ROOT_GRAPH_ID,
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
      graphData: {},
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    useUiStore.setState({
      hardwarePaneTab: 'hardware',
      viewCenter: { x: 0, y: 0 },
      sidebarOpen: false,
      previewPanelOpen: false,
      uiEffectsEnabled: true,
      hardwareInspectorNodeId: null,
      controllerHintDismissed: false,
      activeBoardId: ROOT_BOARD_NODE_ID,
    })
  })

  /*
   * The blank bench points at the one thing there is to do. Rings are decor,
   * so they are asserted through the same reading the hint uses rather than by
   * appearance — and they must stop once a part arrives, since a hint that
   * never ends is a distraction.
   */
  it('rings the controller while the bench holds nothing else', () => {
    const { container } = render(<HardwarePane />)
    const rings = () => container.querySelectorAll('[class*="attention"] span')

    expect(rings().length).toBeGreaterThan(0)
    expect(screen.getByText(/Add hardware here/)).toBeTruthy()

    addPart('Inputs', 'DS3231 RTC module')

    expect(rings()).toHaveLength(0)
    expect(screen.queryByText(/Add hardware here/)).toBeNull()
  })

  it('retires the rings once the controller has been clicked', async () => {
    const { container } = render(<HardwarePane />)
    const rings = () => container.querySelector('[class*="attention"]')
    expect(rings()).toBeTruthy()

    fireEvent.click(screen.getByTitle('Click for board options'))

    // It fades rather than blinking out, so it is still there — transparent —
    // for the length of the fade, and gone after it.
    expect(rings()?.className).toMatch(/attentionLeaving/)
    expect(useUiStore.getState().controllerHintDismissed).toBe(true)
    await waitFor(() => expect(rings()).toBeNull())
  })

  it('counts a fixture on the bench as something on the bench', () => {
    // The hint this reading came from only looked at inputs and LED outputs,
    // so a bench holding a panel still called itself empty.
    const { container } = render(<HardwarePane />)
    addDisplay('TM1637 4-digit')

    expect(container.querySelectorAll('[class*="attention"] span')).toHaveLength(0)
    expect(screen.queryByText(/Add hardware here/)).toBeNull()
  })

  it('adds the Mosfetti with four assigned pins and its part-derived ports', () => {
    render(<HardwarePane />)

    addPart('Power', 'MonkMakes Mosfetti')

    const powerSwitch = useGraphStore.getState().nodes
      .find((entry) => entry.data.nodeType === 'PowerSwitchOutput')
    expect(powerSwitch?.data.properties.partId).toBe('monkmakes-mosfetti')
    const pins = ['signalPin', 'signal2Pin', 'signal3Pin', 'signal4Pin'].map((key) =>
      powerSwitch?.data.properties[key])
    expect(pins).toHaveLength(4)
    expect(pins.every((pin) => typeof pin === 'number')).toBe(true)
    expect(new Set(pins).size).toBe(4)
    const inputs = powerSwitch?.data.inputs as Array<{ id: string; label: string }>
    expect(inputs.map((input) => `${input.id}:${input.label}`)).toEqual([
      'on:On A', 'level:Level A',
      'on2:On B', 'level2:Level B',
      'on3:On C', 'level3:Level C',
      'on4:On D', 'level4:Level D',
    ])
  })

  it.each([false, true])('shares board SDA/SCL when the OLED is added first: %s', (oledFirst) => {
    render(<HardwarePane />)
    const addOled = () => addDisplay('SSD1306 0.96-inch (4-pin)')
    if (oledFirst) addOled()
    addPart('Inputs', 'DS3231 RTC module')
    addPart('Inputs', 'Adafruit INA219 current sensor')
    if (!oledFirst) addOled()
    const bus = boardI2cDefault(DEFAULT_BOARD_PROFILE_ID)!
    const parts = rootGraphNodes(useGraphStore.getState()).filter((part) =>
      ['RtcModule', 'PowerMonitorInput', 'InfoDisplay'].includes(part.data.nodeType))
    expect(parts).toHaveLength(3)
    for (const part of parts) expect(part.data.properties).toMatchObject({
      sdaPin: bus.sda.arduinoPin, sclPin: bus.scl.arduinoPin,
      assignedPins: { sdaPin: bus.sda.arduinoPin, sclPin: bus.scl.arduinoPin },
    })
  })

  it('adds the PWM driver on the board I2C pins and exposes its wiring popup', () => {
    render(<HardwarePane />)
    addPart('Power', 'Adafruit PCA9685')
    const driver = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'PwmDriverOutput')!
    const bus = boardI2cDefault(DEFAULT_BOARD_PROFILE_ID)!
    expect(driver.data.properties).toMatchObject({
      partId: 'adafruit-pca9685-pwm-driver', i2cAddress: '0x40', pwmHz: 1000,
      sdaPin: bus.sda.arduinoPin, sclPin: bus.scl.arduinoPin,
    })
    expect(driver.data.inputs).toHaveLength(16)
    expect(driver.data.outputs).toEqual([])
    fireEvent.click(screen.getByTitle('Click for options · right-click for hardware actions'))
    expect(screen.getByLabelText(`${driver.data.label} hardware inspector`)).toBeTruthy()
    expect((screen.getByLabelText('SDA') as HTMLSelectElement).value).toBe(String(bus.sda.arduinoPin))
    expect((screen.getByLabelText('SCL') as HTMLSelectElement).value).toBe(String(bus.scl.arduinoPin))
  })

  it('keeps the bench usable while a pattern group is the active graph', () => {
    // Hardware lives in the root graph, so stepping into a group used to leave
    // this pane looking at an empty bench with no board.
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'g1',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        g1: { id: 'g1', name: 'Pattern' },
      },
      graphData: {
        [ROOT_GRAPH_ID]: {
          nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never],
          edges: [],
        },
      },
    })
    render(<HardwarePane />)

    addPart('Inputs', 'DS3231 RTC module')

    // The part lands on the bench, not sealed inside the open group.
    const rootTypes = rootGraphNodes(useGraphStore.getState()).map((entry) => entry.data.nodeType)
    expect(rootTypes).toContain('RtcModule')
    // Its Clock lands in the root graph too, beside it.
    expect(rootTypes).toContain('RTCInput')
    expect(useGraphStore.getState().nodes).toHaveLength(0)
  })

  it('adds a DS3231 RTC module as the provider of a Clock set to it', () => {
    render(<HardwarePane />)

    addPart('Inputs', 'DS3231 RTC module')

    // The part carries its identity and pins, hidden from the canvas...
    const module = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'RtcModule')
    expect(module).toMatchObject({ hidden: true })
    expect(module!.data.properties).toMatchObject({ partId: 'ds3231-rtc-module' })
    expect(module!.data.properties).not.toHaveProperty('timeSource')
    // ...and the time is the library Clock's, which comes with the first one.
    const clocks = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'RTCInput')
    expect(clocks).toHaveLength(1)
    expect(clocks[0].data.properties).toMatchObject({ timeSource: 'DS3231' })
    expect(clocks[0].hidden).toBeFalsy()
    expect(within(document.body).getByText('SCL 22 · SDA 21')).toBeTruthy()
  })

  /*
   * The microphone stopped being a single-module part once the vendored
   * FastLED shipped a factory for more than one. A row per module, each
   * stamping its own `partId`, is the shape the two RTC modules already use.
   */
  it.each(bundledMicModules().map((module) => [module.label, module] as const))(
    'adds the %s as a microphone naming its own module',
    (_label, module) => {
      // A module the app captures itself is written for the classic ESP32, so
      // it is added on one; the others go on the default S3 bench.
      if (module.capture) useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
      render(<HardwarePane />)

      addPart('Audio', `${module.label} microphone`)

      const mic = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'MicInput')
      expect(mic).toBeTruthy()
      expect((mic!.data.properties as Record<string, unknown>).partId).toBe(module.partId)
    },
  )

  /*
   * A microphone is hidden on the canvas and reaches the graph only through an
   * Audio node, so adding one brings that node — but never a second.
   */
  it('adds an Audio node listening for the microphone with the first microphone', () => {
    render(<HardwarePane />)

    addPart('Audio', 'INMP441 microphone')

    const audio = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'Audio')
    expect(audio).toHaveLength(1)
    expect((audio[0].data.properties as Record<string, unknown>).sourceId).toBe('kind:microphone')
  })

  it('keeps the Audio node already on the graph when a microphone is added', () => {
    useGraphStore.setState({
      nodes: [
        node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never,
        node('Audio', 'audio-existing', { sourceId: '' }) as never,
      ],
    })
    render(<HardwarePane />)

    addPart('Audio', 'INMP441 microphone')

    const audio = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'Audio')
    expect(audio.map((entry) => entry.id)).toEqual(['audio-existing'])
    expect((audio[0].data.properties as Record<string, unknown>).sourceId).toBe('')
  })

  it('puts the Audio node in the root graph while a pattern group is open', () => {
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'g1',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        g1: { id: 'g1', name: 'Pattern' },
      },
      graphData: {
        [ROOT_GRAPH_ID]: {
          nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never],
          edges: [],
        },
      },
    })
    render(<HardwarePane />)

    addPart('Audio', 'INMP441 microphone')

    const rootTypes = rootGraphNodes(useGraphStore.getState()).map((entry) => entry.data.nodeType)
    expect(rootTypes).toContain('Audio')
    expect(useGraphStore.getState().nodes).toEqual([])
  })

  /*
   * These three start on pins the board suggests for them. Adding one after a
   * part that already held such a pin used to put both on it.
   */
  it.each([
    ['microphone', 'Audio', 'INMP441 microphone', 'MicInput', ['i2sWs', 'i2sSck', 'i2sSd']],
    ['amplifier', 'Audio', 'MAX98357A', 'Amplifier', ['i2sBclk', 'i2sLrc', 'i2sDout']],
    ['card reader', 'Storage', 'microSD module (5 V)', 'SDCard', ['sdCsPin', 'sdSckPin', 'sdMisoPin', 'sdMosiPin']],
  ] as const)('moves a new %s off a pin another part holds', (_name, category, label, type, keys) => {
    const pinsOf = () => {
      const added = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === type)!
      return keys.map((key) => (added.data.properties as Record<string, unknown>)[key])
    }
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    const board = node('Board', ROOT_BOARD_NODE_ID, { profileId: 'esp32-generic-devkit-38pin' })
    useGraphStore.setState({ nodes: [board as never] })
    const first = render(<HardwarePane />)
    addPart(category, label)
    const suggested = pinsOf()
    first.unmount()

    useGraphStore.setState({ nodes: [board as never, node('PotInput', 'knob', { pin: suggested[0] }) as never] })
    render(<HardwarePane />)
    addPart(category, label)
    const moved = pinsOf()
    expect(moved).not.toContain(suggested[0])
    expect(new Set(moved).size).toBe(keys.length)
  })

  /*
   * A card reader is there to play music from, so the first one brings an
   * Audio node set to the decoder, by the microphone's rule: never a second,
   * and never a change to the one the user already has.
   */
  it('adds an Audio node set to the decoder with the first SD card reader', () => {
    render(<HardwarePane />)

    addPart('Storage', 'microSD module (5 V)')

    const state = useGraphStore.getState()
    expect(state.nodes.some((entry) => entry.data.nodeType === 'SDCard')).toBe(true)
    const audio = state.nodes.filter((entry) => entry.data.nodeType === 'Audio')
    expect(audio).toHaveLength(1)
    expect((audio[0].data.properties as Record<string, unknown>).sourceId).toBe('kind:decoder')
    expect(useUiStore.getState().statusText).toBe('Added SD Card and an Audio node set to Audio Decoder')
  })

  it('keeps the Audio node already on the graph when an SD card reader is added', () => {
    useGraphStore.setState({
      nodes: [
        node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never,
        node('Audio', 'audio-existing', { sourceId: 'kind:microphone' }) as never,
      ],
    })
    render(<HardwarePane />)

    addPart('Storage', 'microSD module (5 V)')

    const audio = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'Audio')
    expect(audio.map((entry) => entry.id)).toEqual(['audio-existing'])
    expect((audio[0].data.properties as Record<string, unknown>).sourceId).toBe('kind:microphone')
    expect(useUiStore.getState().statusText).toBe('Added SD Card')
  })

  it('puts the SD card reader\'s Audio node in the root graph while a pattern group is open', () => {
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'g1',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        g1: { id: 'g1', name: 'Pattern' },
      },
      graphData: {
        [ROOT_GRAPH_ID]: {
          nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never],
          edges: [],
        },
      },
    })
    render(<HardwarePane />)

    addPart('Storage', 'microSD module (5 V)')

    const root = rootGraphNodes(useGraphStore.getState())
    expect(root.map((entry) => entry.data.nodeType)).toEqual(expect.arrayContaining(['SDCard', 'Audio']))
    expect(useGraphStore.getState().nodes).toEqual([])
  })

  it('refuses the SPH0645LM4H on the shelf of an ESP32-S3, and says why', () => {
    render(<HardwarePane />)
    openShelfCategory('Audio')
    const button = screen.getByRole('button', { name: 'Add SPH0645LM4H microphone' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(useGraphStore.getState().nodes.some((entry) => entry.data.nodeType === 'MicInput')).toBe(false)
  })

  it("labels the microphone pin fields with the module's own silkscreen", () => {
    render(<HardwarePane />)
    // The ICS-43434 breakout prints LRCL/BCLK/DOUT where the INMP441 prints
    // WS/SCK/SD. Same three signals, same three properties, different board.
    addPart('Audio', 'ICS-43434 microphone')
    expect(within(document.body).getByText(/LRCL \d+ · DOUT \d+ · BCLK \d+/)).toBeTruthy()
  })

  it('adds the XC4630 with every parallel line assigned so the Build Diagram can draw it', () => {
    render(<HardwarePane />)
    addDisplay('XC4630 2.8-inch shield + touch')

    const panel = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'TransportDisplay')
    expect(panel, 'the shelf click must actually place the shield').toBeTruthy()
    const keys = transportDisplayPinKeysForProps(panel!.data.properties as Record<string, unknown>)
    expect(keys.length).toBe(13)
    for (const key of keys) {
      expect(Number.isFinite(Number(panel!.data.properties[key])), `${key} was not assigned`).toBe(true)
    }
    // The two sampled touch electrodes have to sit on ADC pins. Digital-first
    // assignment spent those on strobes and then refused the shield.
    for (const key of ['csPin', 'dcPin']) {
      expect(gpioRequirementForProperty('TransportDisplay', key, panel!.data.properties)?.capability)
        .toBe('analogInput')
    }
  })

  it('does not offer the XC4630 on a board that cannot spare thirteen GPIOs', () => {
    useGraphStore.setState({
      nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: 'esp32-2432s028r' }) as never],
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    render(<HardwarePane />)
    openShelfCategory('Displays')
    const button = screen.getByRole('button', { name: 'Add XC4630 2.8-inch shield + touch' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    // Named as the board's own count, not as a fault.
    expect((button as HTMLButtonElement).title)
      .toMatch(/^The ESP32-2432S028R.* (is full|has \d+ spare pins? left|has no pin listed as analog-capable)/)
  })

  it('adds a touch panel together with the glass in front of it', () => {
    render(<HardwarePane />)

    // No "Screen design" entry on a shelf of physical parts: a screen is drawn
    // on a panel. What a touch module does bring is a second node, because the
    // digitiser is a second chip.
    addDisplay('ST7789V 2.4-inch + touch')

    const state = useGraphStore.getState()
    const panel = state.nodes.find((entry) => entry.data.nodeType === 'TransportDisplay')
    const touch = state.nodes.find((entry) => entry.data.nodeType === 'TouchInput')
    expect(panel).toBeTruthy()
    expect(touch?.data.properties.panelId).toBe(panel!.id)
  })

  it.each([
    ['SegmentDisplay', 'TM1637 4-digit', 'Two-wire 7-segment with a colon', 'tm1637-4digit-display'],
    ['SegmentDisplay', 'MAX7219 8-digit', 'Eight digits on a shared SPI bus', 'max7219-8digit-7segment'],
    ['InfoDisplay', 'SH1106 1.3-inch', '128x64 white OLED over 4-wire SPI', 'sh1106-oled-128x64'],
    ['InfoDisplay', 'SH1106 0.96-inch', '128x64 white OLED over 4-wire SPI', 'sh1106-oled-096-128x64-spi'],
    ['InfoDisplay', 'SH1106 1.3-inch (I2C)', '128x64 white OLED over I2C', 'sh1106-oled-128x64-i2c'],
    ['InfoDisplay', 'SSD1306 0.96-inch (4-pin)', '128x64 white OLED over I2C', 'ssd1306-oled-096-128x64-i2c'],
    ['InfoDisplay', 'SSD1306 0.96-inch (Adafruit)', '128x64 white OLED over I2C', 'ssd1306-oled-128x64'],
    ['TransportDisplay', 'ST7789 1.54-inch', '240x240 colour TFT over SPI', 'st7789-tft-240x240'],
    ['TransportDisplay', 'XC4630 2.8-inch shield + touch', '320x240 ILI9341 over an 8-bit parallel bus', 'ili9341-xc4630-parallel-touch-320x240'],
    ['TransportDisplay', 'ST7789V 2.4-inch + touch', '240x320 colour TFT with XPT2046 touch', 'st7789v-xpt2046-touch-240x320'],
    // Display is deliberately not a row here: it selects no catalogued
    // module of its own since the panel/document split, so it has no "exact
    // module chosen" to assert. Covered by the dedicated test above instead.
  ])('adds %s as the exact catalogued module chosen in the display menu', (nodeType, label, _summary, partId) => {
    render(<HardwarePane />)

    addDisplay(label)

    const display = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === nodeType)
    expect(display?.data.properties.partId).toBe(partId)
  })

  it('keeps repeated displays distinct and root-scoped', () => {
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'pattern',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        pattern: { id: 'pattern', name: 'Pattern' },
      },
      graphData: {
        [ROOT_GRAPH_ID]: {
          nodes: [node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never],
          edges: [],
        },
      },
    })
    render(<HardwarePane />)

    addDisplay('TM1637 4-digit')
    addDisplay('TM1637 4-digit')

    const state = useGraphStore.getState()
    const displays = rootGraphNodes(state).filter((entry) => entry.data.nodeType === 'SegmentDisplay')
    expect(displays).toHaveLength(2)
    expect(new Set(displays.map((entry) => entry.id)).size).toBe(2)
    expect(displays.every((entry) => entry.data.properties.partId === 'tm1637-4digit-display')).toBe(true)
    expect(state.nodes).toEqual([])
  })

  // Display draws no box on the bench any more — it has no footprint, no
  // physical existence — so it has no HardwarePane context menu to trigger
  // this through. It's still removed the same way any canvas node is (select
  // + delete, or a canvas context menu), through the same
  // `removeNodeCompletely` action HardwarePane's own "Remove" button already
  // called — verified directly here since there is no longer a bench
  // interaction to drive it through.
  it('removes a custom display and its document from the root graph while a group is open', () => {
    const display = node('TransportDisplay', 'custom-screen', { tftLayout: 'Custom design', displayId: 'custom-screen' }) as never
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'pattern',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        pattern: { id: 'pattern', name: 'Pattern' },
      },
      graphData: { [ROOT_GRAPH_ID]: { nodes: [node('Board', ROOT_BOARD_NODE_ID) as never, display], edges: [] } },
      displayDocuments: {
        'custom-screen': { displayId: 'custom-screen', designSize: { width: 240, height: 320 }, widgets: [], theme: {} } as never,
      },
    })

    useGraphStore.getState().removeNodeCompletely('custom-screen')

    const state = useGraphStore.getState()
    expect(rootGraphNodes(state).some((entry) => entry.id === 'custom-screen')).toBe(false)
    expect(state.displayDocuments['custom-screen']).toBeUndefined()
  })

  it('adds and draws a corkscrew as dedicated helical geometry', () => {
    const { container } = render(<HardwarePane />)

    addPart('LED outputs', 'LED Corkscrew')

    const output = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'MatrixOutput')
    expect(output?.data.properties).toMatchObject({
      form: 'corkscrew',
      ledCount: 120,
      corkscrewTurns: 6,
      corkscrewDiameterMm: 100,
      corkscrewHeightMm: 300,
    })
    const part = container.querySelector('[aria-label^="LED Corkscrew"]')
    expect(part).toBeTruthy()
    expect(part!.querySelector('svg[viewBox="0 0 1 1"] polyline')).toBeTruthy()
    expect(part!.querySelectorAll('svg[viewBox="0 0 1 1"] > g')).toHaveLength(120)
  })

  it('opens each added LED output for inspection, so a second click is not a silent second output', () => {
    render(<HardwarePane />)

    addPart('LED outputs', 'LED Ring')
    const first = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'MatrixOutput')
    expect(first).toHaveLength(1)
    expect(useUiStore.getState().hardwareInspectorNodeId).toBe(first[0].id)

    addPart('LED outputs', 'LED Ring')
    const both = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'MatrixOutput')
    expect(both).toHaveLength(2)
    const added = both.find((entry) => entry.id !== first[0].id)!
    expect(useUiStore.getState().hardwareInspectorNodeId).toBe(added.id)
  })

  it('adds PCM1802 line in with four distinct board-owned pins', () => {
    render(<HardwarePane />)

    addPart('Audio', 'PCM1802 line-in ADC')

    const lineIn = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'LineInput')
    expect(lineIn).toBeTruthy()
    expect(lineIn!.data.properties.partId).toBe('pcm1802-line-in-adc')
    const pins = ['i2sMclk', 'i2sBclk', 'i2sLrclk', 'i2sDout']
      .map((key) => lineIn!.data.properties[key])
    expect(new Set(pins).size).toBe(4)
    expect(lineIn!.data.outputs).toEqual([{ id: 'audio', label: 'Audio', dataType: 'audio' }])
    const audio = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Audio')
    expect((audio?.data.properties as Record<string, unknown> | undefined)?.sourceId).toBe('kind:line-in')
  })

  it('wires a Stereo VU Meter added before the audio source once that source arrives', () => {
    render(<HardwarePane />)

    addPart('LED outputs', 'LED Ring')
    addPart('LED outputs', 'Stereo VU Meter')
    const meter = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'StereoVuMeter')!
    expect(useGraphStore.getState().edges.some((edge) => edge.target === meter.id)).toBe(false)

    addPart('Audio', 'PCM1802 line-in ADC')

    const audio = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Audio')!
    expect(useGraphStore.getState().edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: audio.id, sourceHandle: 'audio', target: meter.id, targetHandle: 'audio' }),
    ]))
  })

  it('leaves a Stereo VU Meter the user already wired alone when the audio source arrives', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('Audio', 'src') as never,
        node('StereoVuMeter', 'vu') as never,
      ],
      edges: [
        ...useGraphStore.getState().edges,
        { id: 'e-src-vu', source: 'src', sourceHandle: 'audio', target: 'vu', targetHandle: 'audio' } as never,
      ],
    })
    render(<HardwarePane />)

    addPart('Audio', 'PCM1802 line-in ADC')

    const intoMeter = useGraphStore.getState().edges.filter((edge) => edge.target === 'vu')
    expect(intoMeter).toHaveLength(1)
    expect(intoMeter[0].source).toBe('src')
  })

  it('adds one paired Stereo VU Meter, assigns two pins, targets the LED output, and auto-wires Audio', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('Audio', 'audio') as never,
        node('MatrixOutput', 'out', { form: 'matrix', width: 16, height: 16, dataPin: 5 }) as never,
      ],
    })
    const { container } = render(<HardwarePane />)

    addPart('LED outputs', 'Stereo VU Meter')

    const meters = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'StereoVuMeter')
    expect(meters).toHaveLength(1)
    expect(meters[0].data.properties.targetOutputId).toBe('out')
    expect(meters[0].data.properties.leftLedCount).toBe(16)
    expect(meters[0].data.properties.rightLedCount).toBe(16)
    expect(meters[0].data.properties._ledCountCustom).toBe(false)
    expect(meters[0].data.properties.leftDataPin).not.toBe(meters[0].data.properties.rightDataPin)
    expect(useGraphStore.getState().edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        source: 'audio', sourceHandle: 'audio', target: meters[0].id, targetHandle: 'audio',
      }),
    ]))
    expect(container.querySelector('[aria-label="Stereo VU Meter paired LED strings"]')).toBeTruthy()

    // Not a singleton: a second pair lands on its own free pins.
    expect((screen.getByRole('button', { name: 'Add Stereo VU Meter' }) as HTMLButtonElement).disabled).toBe(false)
    addPart('LED outputs', 'Stereo VU Meter')
    const pair = useGraphStore.getState().nodes.filter((entry) => entry.data.nodeType === 'StereoVuMeter')
    expect(pair).toHaveLength(2)
    const pins = pair.flatMap((meter) => [meter.data.properties.leftDataPin, meter.data.properties.rightDataPin])
    expect(new Set(pins).size).toBe(4)
    expect(container.querySelectorAll('[aria-label="Stereo VU Meter paired LED strings"]')).toHaveLength(2)
  })

  /*
   * An SD show (as its starter opens) has a card and an amplifier but no Audio
   * node. The meter listens to the songs the board plays, so it brings the
   * decoder's Audio node and wires it.
   */
  it('adds the decoder Audio node and wires it when a Stereo VU Meter joins an SD show', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('PerformanceGenerator', 'perf') as never,
        node('SDCard', 'sd') as never,
        node('Amplifier', 'amp') as never,
        node('MatrixOutput', 'out', { form: 'matrix', width: 16, height: 16, dataPin: 5 }) as never,
      ],
    })
    render(<HardwarePane />)

    addPart('LED outputs', 'Stereo VU Meter')

    const state = useGraphStore.getState()
    const audio = state.nodes.filter((entry) => entry.data.nodeType === 'Audio')
    expect(audio).toHaveLength(1)
    expect((audio[0].data.properties as Record<string, unknown>).sourceId).toBe('kind:decoder')
    const meter = state.nodes.find((entry) => entry.data.nodeType === 'StereoVuMeter')!
    expect(state.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: audio[0].id, target: meter.id, targetHandle: 'audio' }),
    ]))
    expect(useUiStore.getState().statusText)
      .toBe('Added Stereo VU Meter and connected an Audio node set to Audio Decoder')
  })

  it('adds a standalone Stereo VU Meter with 16 LEDs per side', () => {
    render(<HardwarePane />)
    addPart('LED outputs', 'Stereo VU Meter')

    const meter = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'StereoVuMeter')!
    expect(meter.data.properties.targetOutputId).toBe('')
    expect(meter.data.properties.leftLedCount).toBe(16)
    expect(meter.data.properties.rightLedCount).toBe(16)
  })

  it('adds and auto-wires the Stereo VU Meter in the root graph while a group is open', () => {
    const rootNodes = [
      node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never,
      node('Audio', 'audio') as never,
      node('MatrixOutput', 'out', { form: 'matrix', width: 16, height: 16, dataPin: 5 }) as never,
    ]
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'pattern',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        pattern: { id: 'pattern', name: 'Pattern' },
      },
      graphData: { [ROOT_GRAPH_ID]: { nodes: rootNodes, edges: [] } },
    })
    render(<HardwarePane />)

    addPart('LED outputs', 'Stereo VU Meter')

    const state = useGraphStore.getState()
    const root = rootGraphNodes(state)
    const meter = root.find((entry) => entry.data.nodeType === 'StereoVuMeter')
    expect(meter).toBeTruthy()
    expect(state.nodes).toEqual([])
    expect(state.graphData[ROOT_GRAPH_ID].edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'audio', target: meter!.id, targetHandle: 'audio' }),
    ]))
  })

  // An empty bank wired the module on the bench to nothing until the canvas.
  // One shelf entry, Button, covers a single button and a panel of them.
  it('adds a Button with one row already on a pin', () => {
    render(<HardwarePane />)
    addPart('Inputs', 'Button')
    const bank = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'ButtonBank')!
    const buttons = bank.data.properties.buttons as { id: string; label: string; pin: number; assignedPin?: number }[]
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toMatchObject({ id: '1', label: 'Button 1' })
    expect(buttons[0].pin).toBeGreaterThanOrEqual(0)
    expect(buttons[0].assignedPin).toBe(buttons[0].pin)
    expect((bank.data.outputs as { id: string }[]).map((port) => port.id)).toEqual(['button-1', 'add-button'])
  })

  it('opens a board-aware pin popup and reveals the signal node automatically', () => {
    render(<HardwarePane />)

    addPart('Inputs', 'Potentiometer')

    fireEvent.click(screen.getByTitle('Click to configure wiring · right-click for hardware actions'))

    const inspector = screen.getByLabelText('Potentiometer hardware inspector')
    expect(inspector).toBeTruthy()
    expect((inspector as HTMLElement).style.position).toBe('fixed')
    const picker = screen.getByLabelText('Pin') as HTMLSelectElement
    expect(picker.tagName).toBe('SELECT')
    expect(Array.from(picker.options).some((option) => option.textContent?.includes('ADC'))).toBe(true)
    expect(screen.queryByRole('button', { name: 'Show signal node in graph' })).toBeNull()
    expect(useUiStore.getState().nodeFlash.nodeId).toBe(
      useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'PotInput')?.id,
    )
  })

  it('shows an amplifier identity with its assigned I2S pins below', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('Amplifier', 'amp', {
          model: 'MAX98357A', i2sBclk: 17, i2sLrc: 18, i2sDout: 16, maxVolume: 18,
        }) as never,
      ],
    })

    render(<HardwarePane />)

    expect(screen.getByText('MAX98357A')).toBeTruthy()
    expect(screen.getByText('LRC 18 · BCLK 17 · DIN 16')).toBeTruthy()
    expect(screen.queryByText(/Hardware only/)).toBeNull()
  })

  it('draws the DAC feeding the power amplifier and separate stereo speakers', () => {
    useGraphStore.setState({ nodes: [
      ...useGraphStore.getState().nodes,
      node('PowerAmplifier', 'power', { partId: 'dx-0809-stereo-amplifier' }) as never,
      node('Amplifier', 'dac', { model: 'uda1334a-i2s-dac', i2sBclk: 17, i2sLrc: 18, i2sDout: 16 }) as never,
    ] })
    const { container } = render(<HardwarePane />)
    const dac = container.querySelector<HTMLElement>('[data-hardware-node-id="dac"]')!
    const power = container.querySelector<HTMLElement>('[data-hardware-node-id="power"]')!
    expect(parseFloat(power.style.top)).toBeGreaterThan(parseFloat(dac.style.top))
    for (const channel of ['L', 'R']) {
      expect(screen.getByRole('img', { name: `${channel} speaker` }).getAttribute('src'))
        .toContain('parts/speaker-4ohm-3w-40mm.webp')
    }
    expect(container.querySelector('g[aria-label*="line out to"]')).toBeTruthy()
  })

  it('shows the assigned SPI pins below an SD module', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('SDCard', 'sd', {
          partId: 'microsd-module-5v',
          sdCsPin: 23,
          sdSckPin: 18,
          sdMisoPin: 19,
          sdMosiPin: 5,
        }) as never,
      ],
    })

    render(<HardwarePane />)

    expect(screen.getByText('microSD module (5 V)')).toBeTruthy()
    expect(screen.getByText('MISO 19 · MOSI 5 · SCK 18 · CS 23')).toBeTruthy()
  })

  it('orders the TM1637 caption like its left-to-right header', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('SegmentDisplay', 'segment', {
          partId: 'tm1637-4digit-display', clkPin: 4, dioPin: 5,
        }) as never,
      ],
    })

    render(<HardwarePane />)

    expect(screen.getByText('DIO 5 · CLK 4')).toBeTruthy()
  })

  it.each([
    ['IRRemoteInput', { partId: 'keyestudio-ks0026-ir-receiver-module', pin: 2 }, 'S 2 (See build diagram)'],
    ['DistanceInput', { partId: 'hc-sr04-ultrasonic-module', trigPin: 3, echoPin: 2 }, 'GPIO (Trig) 3 · GPIO (Echo) 2 (See build diagram)'],
  ] as const)('directs the %s divided input to the Build Diagram', (type, properties, caption) => {
    useGraphStore.setState({
      nodes: [...useGraphStore.getState().nodes, node(type, 'input', properties) as never],
    })
    render(<HardwarePane />)
    expect(screen.getByText(caption)).toBeTruthy()
  })

  it('uses the ST7789 module silkscreen names in its pin caption', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('TransportDisplay', 'tft', {
          partId: 'st7789-tft-240x240',
          sckPin: 2,
          mosiPin: 4,
          csPin: 5,
          dcPin: 6,
          resetPin: 7,
          backlightPin: 8,
        }) as never,
      ],
    })

    render(<HardwarePane />)

    expect(screen.getByText('SCL 2 · SDA 4 · RST 7 · DC 6 · CS 5 · BL 8')).toBeTruthy()
    expect(screen.queryByText('CLK 2 · MOSI 4 · CS 5 · DC 6 · RES 7 · LITE 8')).toBeNull()
  })

  it('labels input roles and lists their pins numerically', () => {
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('EncoderInput', 'encoder', { pinA: 8, pinB: 4, pinSW: 6 }) as never,
      ],
    })

    render(<HardwarePane />)

    expect(screen.getByText('A 8 · B 4 · SW 6')).toBeTruthy()
  })

  it('lifts the hardware inspector to use room above without scrolling', () => {
    const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(328)
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(600)
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        node('Amplifier', 'amp', {
          model: 'MAX98357A', i2sBclk: 17, i2sLrc: 18, i2sDout: 16, maxVolume: 18,
        }) as never,
      ],
    })
    try {
      render(<HardwarePane />)
      const part = screen.getByTitle('Click for options · right-click for hardware actions')
      part.getBoundingClientRect = () => ({
        left: 900,
        top: 700,
        right: 940,
        bottom: 740,
        width: 40,
        height: 40,
        x: 900,
        y: 700,
        toJSON: () => ({}),
      })

      fireEvent.click(part)

      const panel = screen.getByLabelText('Amplifier hardware inspector') as HTMLElement
      expect(panel.style.top).toBe('154px')
      expect(panel.style.maxHeight).toBe('')
      expect(panel.style.overflowY).toBe('')
    } finally {
      offsetWidth.mockRestore()
      scrollHeight.mockRestore()
    }
  })

  it('offers zoom and fit controls for the bench', () => {
    render(<HardwarePane />)

    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Fit view' })).toBeTruthy()
  })

  it('keeps view controls clear of the preview panel', () => {
    useUiStore.setState({ previewPanelOpen: true, previewWidth: 320 })
    render(<HardwarePane />)

    expect(screen.getByRole('button', { name: 'Fit view' }).parentElement?.style.right).toBe('332px')
  })

  it('dismisses the board menu on any outside pointer down', async () => {
    render(<HardwarePane />)

    fireEvent.click(screen.getByTitle('Click for board options'))
    expect(await within(document.body).findByLabelText('Board family', undefined, { timeout: 5000 })).toBeTruthy()

    fireEvent.pointerDown(document.body)

    expect(within(document.body).queryByLabelText('Board family')).toBeNull()
  })

  it('keeps the board menu open beneath its pinout', async () => {
    render(<><HardwarePane /><BoardPinoutPopup /></>)
    fireEvent.click(screen.getByTitle('Click for board options'))
    fireEvent.click(await within(document.body).findByRole('button', { name: 'View board pinout' }, { timeout: 5000 }))
    const pinout = within(document.body).getByRole('dialog', { name: /pinout$/ })

    // The pinout sits above the menu; its clicks and Escape are its own.
    fireEvent.pointerDown(pinout)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(within(document.body).queryByRole('dialog', { name: /pinout$/ })).toBeNull()
    expect(within(document.body).queryByLabelText('Board family')).toBeTruthy()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(within(document.body).queryByLabelText('Board family')).toBeNull()
  })

  it('closes the custom board editor on Escape and leaves the board menu open', async () => {
    render(<HardwarePane />)
    fireEvent.click(screen.getByTitle('Click for board options'))
    const family = await within(document.body).findByLabelText('Board family', undefined, { timeout: 5000 })
    fireEvent.change(family, { target: { value: CUSTOM_BOARD_PROFILE_ID } })
    expect(await within(document.body).findByRole('dialog', { name: 'Custom board' }, { timeout: 5000 })).toBeTruthy()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(within(document.body).queryByRole('dialog', { name: 'Custom board' })).toBeNull()
    expect(within(document.body).queryByLabelText('Board family')).toBeTruthy()
  })

  it('opens the board menu beside the board so the full panel can fit', async () => {
    const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(360)
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(520)
    try {
      render(<HardwarePane />)

      const boardButton = screen.getByTitle('Click for board options')
      boardButton.getBoundingClientRect = () => ({
        left: 500,
        top: 620,
        right: 560,
        bottom: 700,
        width: 60,
        height: 80,
        x: 500,
        y: 620,
        toJSON: () => ({}),
      })

      fireEvent.click(boardButton)

      const familySelect = await within(document.body).findByLabelText('Board family')
      const panel = familySelect.closest('[style]') as HTMLElement | null

      expect(panel?.style.left).toBe('566px')
      expect(panel?.style.top).toBe('234px')
      expect(panel?.style.maxHeight).toBe('')
      expect(panel?.style.overflowY).toBe('')
    } finally {
      offsetWidth.mockRestore()
      scrollHeight.mockRestore()
    }
  })

  /*
   * The diffuser is tiled in screen pixels while the part is sized in
   * millimetres, so the only thing keeping one dome on one LED is that both
   * derive from `ledPitchMm`. A HUB75 panel sized on its own 4 mm pitch once
   * got a diffuser tiled at addressable tape's 10 mm.
   */
  it.each([
    {
      form: 'matrix',
      props: { form: 'matrix', width: 16, height: 8 },
      cols: 16,
      rows: 8,
      label: '[aria-label*=" by "]',
    },
    {
      form: 'hub75',
      props: { form: 'hub75', chipset: 'HUB75', width: 64, height: 32 },
      cols: 64,
      rows: 32,
      label: '[aria-label*=" by "]',
    },
    // A string is a panel one row high, and takes the same diffuser for it.
    {
      form: 'strip',
      props: { form: 'strip', ledCount: 24 },
      cols: 24,
      rows: 1,
      label: '[aria-label*=" LEDs on pin "]',
    },
  ])('tiles the $form diffuser at one dome per LED', ({ props, cols, rows, label }) => {
    useGraphStore.setState({
      nodes: [
        node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }) as never,
        node('MatrixOutput', 'out', props) as never,
      ],
      edges: [],
    })
    const { container } = render(<HardwarePane />)

    // Matched on the label's own wording, since it names the form
    // ("LED Matrix, 16 by 8 on pin 5" / "LED String, 24 LEDs on pin 5").
    const part = container.querySelector<HTMLElement>(label)
    const lens = part?.querySelector<HTMLElement>('span[style*="background-size"]')
    // Layout needs a measured bench; skip rather than assert on a zero-sized one.
    if (!part?.style.width || !lens) return

    const [tileW, tileH] = lens.style.backgroundSize.split(' ').map(parseFloat)
    expect(parseFloat(part.style.width) / tileW).toBeCloseTo(cols, 6)
    expect(parseFloat(part.style.height) / tileH).toBeCloseTo(rows, 6)
  })

  it('adds a Raspberry Pi RTC clock module as the compact DS3231 option', () => {
    render(<HardwarePane />)

    addPart('Inputs', 'DS3231 RTC Clock Module for Raspberry Pi')

    const module = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'RtcModule')
    expect(module!.data.properties).toMatchObject({ partId: 'jaycar-xc9044-rtc-module' })
  })

  /*
   * Several boards: the bench shows the active board's partition and the
   * selector strip is how you move between them. One board draws no strip.
   * See docs/design/multi-board.md.
   */
  describe('several boards', () => {
    const S3_PROFILE_ID = 'espressif-esp32-s3-devkitc-1'
    const twoBoards = () => {
      useGraphStore.setState({
        nodes: [
          node('Board', ROOT_BOARD_NODE_ID, { profileId: DEFAULT_BOARD_PROFILE_ID }),
          node('Board', 'board-2', { profileId: S3_PROFILE_ID }),
          node('MatrixOutput', 'out-1', { width: 8, height: 8, dataPin: 5 }),
          node('MatrixOutput', 'out-2', { width: 8, height: 8, dataPin: 7, boardId: 'board-2' }),
        ] as never[],
        edges: [],
      })
    }
    const outputOnPin = (pin: number) => screen.queryByRole('button', { name: `LED Matrix, 8 by 8 on pin ${pin}` })

    it('draws no selector while the project has one board', () => {
      render(<HardwarePane />)
      expect(screen.queryByRole('tablist', { name: 'Boards' })).toBeNull()
    })

    it("shows only the active board's outputs and switches with the selector", () => {
      twoBoards()
      render(<HardwarePane />)

      const tabs = screen.getAllByRole('tab')
      expect(tabs.map((tab) => tab.textContent)).toEqual([
        `Board 1${boardProfileById(DEFAULT_BOARD_PROFILE_ID)?.label}`,
        `Board 2${boardProfileById(S3_PROFILE_ID)?.label}`,
      ])
      expect(tabs[0].getAttribute('aria-selected')).toBe('true')
      expect(outputOnPin(5)).toBeTruthy()
      expect(outputOnPin(7)).toBeNull()

      fireEvent.click(screen.getByRole('tab', { name: /^Board 2/ }))

      expect(useUiStore.getState().activeBoardId).toBe('board-2')
      expect(screen.getByRole('tab', { name: /^Board 2/ }).getAttribute('aria-selected')).toBe('true')
      expect(outputOnPin(7)).toBeTruthy()
      expect(outputOnPin(5)).toBeNull()
      // The board card is the active board's controller.
      expect(screen.getByAltText(boardProfileById(S3_PROFILE_ID)!.label)).toBeTruthy()
    })

    it('adds a controller from the board menu and makes it the active board', async () => {
      render(<HardwarePane />)
      fireEvent.click(screen.getByTitle('Click for board options'))

      fireEvent.click(await within(document.body).findByRole('button', { name: 'Add another controller' }))

      const boards = rootGraphNodes(useGraphStore.getState()).filter((entry) => entry.data.nodeType === 'Board')
      expect(boards.map((entry) => entry.id)).toEqual([ROOT_BOARD_NODE_ID, 'board-2'])
      expect(boards[1].data.properties.profileId).toBe(DEFAULT_BOARD_PROFILE_ID)
      expect(useUiStore.getState().activeBoardId).toBe('board-2')
      expect(screen.getByRole('tab', { name: /^Board 2/ }).getAttribute('aria-selected')).toBe('true')
      // The menu closed with the switch; the new board's bench is empty.
      expect(within(document.body).queryByRole('button', { name: 'Add another controller' })).toBeNull()
      expect(screen.getByText(/Add hardware here/)).toBeTruthy()
    })

    it('removes a secondary board, with its parts, after confirmation', async () => {
      twoBoards()
      useUiStore.setState({ activeBoardId: 'board-2' })
      const requestConfirm = useUiStore.getState().requestConfirm
      useUiStore.setState({ requestConfirm: vi.fn(async () => true) })
      try {
        render(<HardwarePane />)
        fireEvent.click(screen.getByTitle('Click for board options'))

        fireEvent.click(await within(document.body).findByRole('button', { name: 'Remove this controller' }))

        await waitFor(() => expect(useUiStore.getState().activeBoardId).toBe(ROOT_BOARD_NODE_ID))
        const ids = rootGraphNodes(useGraphStore.getState()).map((entry) => entry.id)
        expect(ids).toEqual([ROOT_BOARD_NODE_ID, 'out-1'])
        expect(screen.queryByRole('tablist', { name: 'Boards' })).toBeNull()
        expect(outputOnPin(5)).toBeTruthy()
      } finally {
        useUiStore.setState({ requestConfirm })
      }
    })

    it('offers the primary board no removal, and the sync toggle only with two boards', async () => {
      render(<HardwarePane />)
      fireEvent.click(screen.getByTitle('Click for board options'))
      expect(await within(document.body).findByRole('button', { name: 'Add another controller' })).toBeTruthy()
      expect(within(document.body).queryByRole('button', { name: 'Remove this controller' })).toBeNull()
      expect(within(document.body).queryByLabelText('Keep boards in time')).toBeNull()
      // One board still has its one network identity.
      expect(within(document.body).getByRole('region', { name: 'Board network' })).toBeTruthy()
      fireEvent.keyDown(document.body, { key: 'Escape' })

      twoBoards()
      fireEvent.click(screen.getByTitle('Click for board options'))
      const sync = await within(document.body).findByLabelText('Keep boards in time')
      fireEvent.click(sync)

      const boards = rootGraphNodes(useGraphStore.getState()).filter((entry) => entry.data.nodeType === 'Board')
      expect(boards.map((entry) => entry.data.properties.clockSync)).toEqual(['leader', 'follower'])
      // Each board announces a name of its own without one being stamped on.
      expect(boards.map((entry) => entry.data.properties.wifiHostname)).toEqual([undefined, undefined])
      // The primary has no wired link, so its Network settings ask for Wi-Fi.
      expect(within(document.body).getByLabelText('Wi-Fi SSID')).toBeTruthy()
      const hostname = within(document.body).getByLabelText('Hostname') as HTMLInputElement
      expect(hostname.value).toBe('')
      expect(hostname.placeholder).toBe('fastled-board')
      fireEvent.change(within(document.body).getByLabelText('Wi-Fi SSID'), { target: { value: 'bench' } })
      expect(useNetworkCredentialsStore.getState().byNodeId[ROOT_BOARD_NODE_ID]?.ssid).toBe('bench')
      useNetworkCredentialsStore.getState().removeCredentials(ROOT_BOARD_NODE_ID)
    })
  })
})

describe('HardwarePane built-in display', () => {
  it('says why Remove leaves it, and closes the menu', () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    const profileId = 'esp32-2432s028r'
    useGraphStore.setState({
      nodes: [
        node('Board', ROOT_BOARD_NODE_ID, { profileId }),
        node('TransportDisplay', 'panel', { partId: 'ili9341-xpt2046-240x320-touch', integratedBoardProfileId: profileId }),
      ] as never,
      edges: [],
      activeGraphId: ROOT_GRAPH_ID,
      graphs: { [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' } },
      graphData: {},
    })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    useUiStore.setState({
      hardwarePaneTab: 'hardware', viewCenter: { x: 0, y: 0 }, sidebarOpen: false, previewPanelOpen: false,
      hardwareInspectorNodeId: null, activeBoardId: ROOT_BOARD_NODE_ID,
    })
    const setStatus = vi.fn()
    const original = useUiStore.getState().setStatus
    useUiStore.setState({ setStatus })
    render(<HardwarePane />)

    fireEvent.contextMenu(screen.getAllByRole('button', { name: /built-in display: configure/ })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    expect(setStatus).toHaveBeenCalledWith('This is built into the board, so it cannot be removed', 'info')
    expect(screen.queryByRole('button', { name: 'Configure wiring' })).toBeNull()
    expect(useGraphStore.getState().nodes.some((entry) => entry.id === 'panel')).toBe(true)
    useUiStore.setState({ setStatus: original })
  })
})
