import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'
import BuildDiagramWorkspace from '../BuildDiagramWorkspace'
import { ROOT_GRAPH_ID, useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { useUploadStore } from '../../../state/upload/uploadStore'
import { micPinDefaultsForBoard } from '../../../build/pins/micPinDefaults'
import { POWER_FEED_PAIR_GAP, peripheralPadRadius } from '../physicalDiagramLayout'
import { NODE_LIBRARY } from '../../../state/nodeLibrary'
import { TFT_TRANSPORT_PINS } from '../../../state/displays/tftSurface'
import { partById, partPinLabelForProperty } from '../../../build/parts/partCatalogue'
import { singleButtonRow } from '../../../state/player/buttonBank'

function matrixNode(dataPin = 14, width = 16, height = 16, id = 'out', extra: Record<string, unknown> = {}) {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'LED Matrix',
      nodeType: 'MatrixOutput',
      category: 'output',
      properties: { width, height, chipset: 'WS2812B', dataPin, ...extra },
      inputs: [],
      outputs: [],
    },
  }
}

function microphoneNode() {
  return {
    id: 'mic',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'Microphone',
      nodeType: 'MicInput',
      category: 'input',
      properties: { i2sWs: 39, i2sSck: 40, i2sSd: 41 },
      inputs: [],
      outputs: [],
    },
  }
}

function inputNode(id: string, nodeType: 'ButtonBank' | 'PotInput' | 'EncoderInput', properties: Record<string, unknown>) {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: nodeType === 'ButtonBank' ? 'Button' : nodeType.replace('Input', ''),
      nodeType,
      category: 'input',
      properties,
      inputs: [],
      outputs: [],
    },
  }
}

function stereoVuMeterNode(leftDataPin = 17, rightDataPin = 18) {
  return {
    id: 'vu',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'Stereo VU Meter',
      nodeType: 'StereoVuMeter',
      category: 'output',
      properties: {
        ledCount: 60,
        chipset: 'WS2812B',
        leftDataPin,
        rightDataPin,
        leftDirection: 'Bottom',
        rightDirection: 'Bottom',
      },
      inputs: [],
      outputs: [],
    },
  }
}

function sdCardNode() {
  return {
    id: 'sd',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'SD Card',
      nodeType: 'SDCard',
      category: 'input',
      properties: { partId: 'microsd-module-5v', sdCsPin: 5 },
      inputs: [],
      outputs: [],
    },
  }
}

function amplifierNode() {
  return {
    id: 'amp',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'MAX98357A I2S amplifier',
      nodeType: 'Amplifier',
      category: 'output',
      properties: {
        partId: 'max98357a-i2s-amplifier',
        model: 'MAX98357A',
        i2sBclk: 17,
        i2sLrc: 18,
        i2sDout: 16,
      },
      inputs: [],
      outputs: [],
    },
  }
}

function parallelTftNode(extra: Record<string, unknown> = {}) {
  const def = NODE_LIBRARY.find((entry) => entry.type === 'TransportDisplay')
  return {
    id: 'tft',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: def?.label ?? 'Display Panel',
      nodeType: 'TransportDisplay',
      category: 'output',
      properties: {
        ...def?.defaultProperties,
        partId: 'ili9341-xc4630-parallel-touch-320x240',
        ...extra,
      },
      inputs: def?.inputs ?? [],
      outputs: def?.outputs ?? [],
    },
  }
}

function spiDisplayNode(extra: Record<string, unknown> = {}) {
  return {
    id: 'display',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: 'Info Display',
      nodeType: 'InfoDisplay',
      category: 'output',
      properties: {
        partId: 'sh1106-oled-128x64',
        csPin: 15,
        dcPin: 16,
        resetPin: 17,
        sckPin: 18,
        mosiPin: 23,
        ...extra,
      },
      inputs: [],
      outputs: [],
    },
  }
}

// The exact board lives on the Board node — the bench's own record of which
// controller is in the build — so a test selects one by putting it there.
function boardNode(profileId = '', extra: Record<string, unknown> = {}) {
  return {
    id: 'board-root',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    hidden: true,
    data: {
      label: 'Board',
      nodeType: 'Board',
      category: 'output',
      properties: { profileId, ...extra },
      inputs: [],
      outputs: [],
    },
  }
}

function batteryNode(id: string, nodeType: 'BatteryPack' | 'BatteryModule' | 'PowerConverter', properties: Record<string, unknown>) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    hidden: true,
    data: {
      label: definition.label,
      nodeType,
      category: definition.category,
      properties: { ...definition.defaultProperties, ...properties },
      inputs: [],
      outputs: [],
    },
  }
}

function selectBoard(profileId: string, extra: Record<string, unknown> = {}) {
  useGraphStore.setState((state) => {
    const nodes = state.nodes as never[]
    const board = (nodes as unknown as Array<{ data: { nodeType: string } }>)
      .find((node) => node.data.nodeType === 'Board')
    if (!board) return { nodes: [...nodes, boardNode(profileId, extra)] as never[] }
    return {
      nodes: (nodes as unknown as Array<{ data: { nodeType: string; properties: Record<string, unknown> } }>).map((node) =>
        node.data.nodeType === 'Board'
          ? { ...node, data: { ...node.data, properties: { ...node.data.properties, profileId, ...extra } } }
          : node) as never[],
    }
  })
}

function selectDevKit(extra: Record<string, unknown> = {}) {
  selectBoard('espressif-esp32-s3-devkitc-1', extra)
}

function selectEsp32DevKitV1() {
  useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32doit-devkit-v1' })
  selectBoard('esp32-devkit-v1-30pin-esp32d')
}

describe('BuildDiagramWorkspace', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    useGraphStore.setState({
      // Every root graph carries a Board node; it starts with no exact profile
      // chosen, which is the state the empty diagram is describing.
      nodes: [boardNode(), matrixNode()] as never[],
      edges: [],
      buildProfile: undefined,
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })
  })

  it('starts with graph hardware, power summary, and idle details in the one panel', () => {
    const { getByText, queryByLabelText, queryByText, queryByRole } = render(<BuildDiagramWorkspace />)

    expect(getByText('Choose the specific board model')).toBeTruthy()
    // The board is chosen on the Hardware tab; this view only reports it.
    expect(queryByRole('button', { name: 'Choose your board' })).toBeNull()
    expect(getByText('Graph hardware')).toBeTruthy()
    expect(getByText('Power summary')).toBeTruthy()
    expect(getByText('Select the controller or graph hardware to see its build details.')).toBeTruthy()
    expect(queryByText('Selected item')).toBeNull()
    expect(queryByText('Readiness')).toBeNull()
    expect(queryByLabelText('Preferred path')).toBeNull()
    expect(queryByLabelText('Physical length (mm)')).toBeNull()
    expect(queryByLabelText('Assigned owned supply')).toBeNull()
    expect(queryByText('Owned supplies')).toBeNull()
    expect(queryByText('Power-planning blockers')).toBeNull()
  })

  it('generates a complete build reference immediately after board selection', () => {
    selectDevKit()
    const { getByText, queryByText } = render(<BuildDiagramWorkspace />)

    expect(getByText('Build reference: ready', { selector: 'li' })).toBeTruthy()
    expect(getByText('Board model: confirmed', { selector: 'li' })).toBeTruthy()
    expect(getByText((_, node) => node?.tagName === 'LI' && node.textContent?.startsWith('Wiring plan: generated from graph with build-rules-') === true)).toBeTruthy()
    expect(getByText('Power feeds: 3 individually fused feeds from the assigned PSU distribution zone')).toBeTruthy()
    expect(getByText((_, node) => node?.tagName === 'LI' && node.textContent === 'PSU 1: 5 V, at least 20 A / 100 W continuous for LED Matrix (20% headroom)')).toBeTruthy()
    expect(getByText('Build reference — Signal and Power ready')).toBeTruthy()
    expect(queryByText('Still unresolved')).toBeNull()
  })

  it('opens on the board the Board node already names, without asking again', () => {
    // The bench had already answered this question. Build Diagram used to keep
    // its own copy of the answer and so asked a second time.
    selectBoard('esp32-generic-devkit-38pin')
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    const { getByText, queryByText } = render(<BuildDiagramWorkspace />)

    expect(queryByText('Choose the specific board model')).toBeNull()
    expect(getByText('Board model: confirmed', { selector: 'li' })).toBeTruthy()
  })

  it('keeps describing the bench while a pattern group is open', () => {
    // Hardware is root-graph content, so stepping into a group must not empty
    // the bench or un-choose the board.
    selectBoard('esp32-generic-devkit-38pin')
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32' })
    const root = useGraphStore.getState().nodes
    useGraphStore.setState({
      nodes: [],
      edges: [],
      activeGraphId: 'g1',
      graphs: {
        [ROOT_GRAPH_ID]: { id: ROOT_GRAPH_ID, name: 'Main' },
        g1: { id: 'g1', name: 'Pattern' },
      },
      graphData: { [ROOT_GRAPH_ID]: { nodes: root, edges: [] } },
    })
    const { getAllByText, getByText, queryByText } = render(<BuildDiagramWorkspace />)

    expect(queryByText('Choose the specific board model')).toBeNull()
    expect(getByText('Board model: confirmed', { selector: 'li' })).toBeTruthy()
    // The graph's own hardware is still listed, not an empty bench.
    expect(getAllByText('LED Matrix').length).toBeGreaterThan(0)
  })

  it('stops using a saved exact board once the upload target no longer matches', () => {
    selectDevKit()
    const { getByText, queryByText, rerender } = render(<BuildDiagramWorkspace />)
    expect(getByText('Board model: confirmed', { selector: 'li' })).toBeTruthy()

    // Switching to a target the saved profile isn't for must not keep showing
    // that board's render and pin map as if it were the selected hardware.
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32doit-devkit-v1' })
    rerender(<BuildDiagramWorkspace />)
    expect(queryByText('Board model: confirmed', { selector: 'li' })).toBeNull()
    expect(getByText('Choose the specific board model')).toBeTruthy()

    // The id is kept, so switching the target back restores the board.
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    rerender(<BuildDiagramWorkspace />)
    expect(getByText('Board model: confirmed', { selector: 'li' })).toBeTruthy()
  })

  it('sizes boards against each other by their real dimensions', () => {
    const boardImage = () => {
      const { container, unmount } = render(<BuildDiagramWorkspace />)
      const image = container.querySelector('svg[data-build-export="current-view"] [data-controller-render] image')!
      const box = {
        width: Number(image.getAttribute('width')),
        height: Number(image.getAttribute('height')),
        bottom: Number(image.getAttribute('y')) + Number(image.getAttribute('height')),
      }
      unmount()
      return box
    }
    selectEsp32DevKitV1()
    const esp32d = boardImage()
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    selectDevKit()
    const devKitC = boardImage()

    // The ESP-32D's PCB is 28.0 mm across, the S3-DevKitC's 25.4 mm, so the
    // classic board must draw *wider* — it used to be the other way round,
    // because the profile carried a 28 mm width that matched no revision.
    expect(esp32d.width).toBeGreaterThan(devKitC.width)
    expect(esp32d.width / devKitC.width).toBeCloseTo(28.0 / 25.4, 2)
    // ...and shorter, since it is the physically shorter board.
    expect(esp32d.height).toBeLessThan(devKitC.height)
    // Both stay inside the controller column and share the baseline.
    for (const box of [esp32d, devKitC]) {
      expect(box.width).toBeLessThanOrEqual(184)
      expect(box.height).toBeLessThanOrEqual(426)
      expect(box.bottom).toBeCloseTo(530, 4)
    }
  })

  it('lands ESP-32D connections on that board render’s own header pads', () => {
    const mic = microphoneNode()
    // The pins a Microphone dropped on this board actually gets — the S3
    // defaults the shared helper carries don't exist on the classic ESP32.
    mic.data.properties = micPinDefaultsForBoard('esp32:esp32:esp32doit-devkit-v1')!
    useGraphStore.setState({ nodes: [matrixNode(), mic] as never[] })
    selectEsp32DevKitV1()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const board = diagram?.querySelector('[data-controller-render="esp32-devkit-v1-30pin-esp32d"]')
    expect(board?.querySelector('image')).toBeTruthy()

    // Each terminal has to sit on the pad its anchor names, not on the generic
    // fallback column — which is what an unmapped board silently falls back to.
    const image = board!.querySelector('image')!
    const top = Number(image.getAttribute('y'))
    const height = Number(image.getAttribute('height'))
    const terminals = [...board!.querySelectorAll('[data-terminal] circle')]
    expect(terminals.length).toBeGreaterThan(3)
    for (const terminal of terminals) {
      const cy = Number(terminal.getAttribute('cy'))
      expect(cy).toBeGreaterThanOrEqual(top)
      expect(cy).toBeLessThanOrEqual(top + height)
    }
    // The board's two 15-pin rails, so every pad dot is on one of two columns.
    const rails = new Set(terminals.map((terminal) => terminal.getAttribute('cx')))
    expect(rails.size).toBeLessThanOrEqual(3) // two rails plus the USB inlet

    // The box keeps the artwork's exact aspect: any mismatch letterboxes the
    // render inside it and walks every pad off its dot. Bottom edges share a
    // baseline so every render's USB end sits at the same height.
    const width = Number(image.getAttribute('width'))
    expect(height).toBeCloseTo(width * (1631 / 800), 4)
    expect(top + height).toBeCloseTo(530, 4)

    // Both supplied rails need a visible stub, and each has to point away from
    // the rail its pad is on. A stub aimed at the board is drawn under the
    // render and vanishes — which is what a hardcoded direction did to 3V3 on
    // a board whose 3V3 pad is on the opposite rail from the first board's.
    const boardMidX = Number(image.getAttribute('x')) + (Number(image.getAttribute('width')) / 2)
    for (const wireId of ['controller-3v3-rail', 'controller-common-ground']) {
      const stub = diagram?.querySelector(`[data-net-stub-for="${wireId}"]`)
      expect(stub, wireId).toBeTruthy()
      const away = Number(stub!.getAttribute('data-net-stub-x')) < boardMidX ? 'left' : 'right'
      expect(stub!.getAttribute('data-net-stub-direction'), wireId).toBe(away)
    }

    // Stronger than "somewhere on the board": every header terminal has to land
    // on one of the 15 pad rows. Restated here from the render package's own
    // measured geometry rather than read back from the spec, so an accidental
    // edit to those numbers fails instead of quietly moving every dot: the
    // rows run 231.571..1244.714 in the artwork's 1631-tall space.
    const rowAt = (index: number) => top + (((231.571 + (index * (1244.714 - 231.571) / 14)) / 1631) * height)
    const rows = Array.from({ length: 15 }, (_, index) => rowAt(index))
    for (const terminal of terminals) {
      const cy = Number(terminal.getAttribute('cy'))
      const nearest = rows.reduce((best, row) => Math.abs(row - cy) < Math.abs(best - cy) ? row : best, rows[0])
      // The USB inlet is deliberately off-grid; every header pad must be on it.
      if (terminal.closest('[data-terminal]')?.getAttribute('data-terminal') === 'controller-usb') continue
      expect(Math.abs(nearest - cy)).toBeLessThan(0.01)
    }
  })

  it('renders controller, microphone, matrix, and every required connection from the graph', () => {
    useGraphStore.setState({ nodes: [matrixNode(), microphoneNode()] as never[] })
    selectDevKit()
    const { container, getAllByText } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(diagram).toBeTruthy()
    expect(getAllByText('Microphone').length).toBeGreaterThan(0)
    expect(getAllByText('LED Matrix').length).toBeGreaterThan(0)
    expect(diagram?.querySelector('[data-controller-render="espressif-esp32-s3-devkitc-1"] image')).toBeTruthy()
    for (const wire of [
      'mic-input:mic-3v3',
      'mic-input:mic-ground',
      'mic-input:mic-channel-select',
      'mic-input:mic:i2sWs',
      'mic-input:mic:i2sSck',
      'mic-input:mic:i2sSd',
      'output:out-data-in',
      'output:out-level-shifter-input',
      'output:out-conditioned-data',
      'output:out-led-data',
      'output:out-led-ground-net',
      'output:out-led-5v-net',
      'level-shifter-1-vcc',
      'level-shifter-1-ground',
      'level-shifter-1-oe-1',
      'supply-1-positive-bus',
      'supply-1-ground-bus',
      'output:out:feed-1-positive',
      'output:out:feed-1-fused-positive',
      'output:out:feed-1-ground',
      'output:out:feed-2-positive',
      'output:out:feed-2-fused-positive',
      'output:out:feed-2-ground',
      'output:out:feed-3-positive',
      'output:out:feed-3-fused-positive',
      'output:out:feed-3-ground',
      'controller-usb-power',
    ]) {
      expect(diagram?.querySelector(`[data-wire="${wire}"]`), wire).toBeTruthy()
    }
    // Shared rails resolve to a net symbol at their own terminal rather than a
    // drawn run back to the bus. The bonding rule they rely on is stated by the
    // common-net callout, which must therefore render alongside them.
    const netStub = (wire: string) => diagram?.querySelector(`[data-net-stub-for="${wire}"]`)
    expect(netStub('level-shifter-1-vcc')?.getAttribute('data-net-stub')).toBe('v5')
    expect(netStub('level-shifter-1-vcc')?.getAttribute('data-net-stub-x')).toBe('577')
    expect(netStub('level-shifter-1-vcc')?.getAttribute('data-net-stub-y')).toBe('317')
    expect(netStub('level-shifter-1-ground')?.getAttribute('data-net-stub-x')).toBe('465')
    expect(netStub('level-shifter-1-ground')?.getAttribute('data-net-stub-y')).toBe('467')
    for (const groundWire of ['level-shifter-1-ground', 'level-shifter-1-oe-1', 'controller-common-ground', 'mic-input:mic-ground']) {
      expect(netStub(groundWire)?.getAttribute('data-net-stub'), groundWire).toBe('gnd')
    }
    expect(netStub('mic-input:mic-3v3')?.getAttribute('data-net-stub')).toBe('v3v3')
    expect(netStub('output:out-led-ground-net')?.getAttribute('data-net-stub')).toBe('gnd')
    expect(netStub('output:out-led-ground-net')?.getAttribute('data-net-stub-direction')).toBe('left')
    expect(netStub('output:out-led-ground-net')?.getAttribute('data-net-stub-y')).toBe('126')
    expect(netStub('output:out-led-5v-net')?.getAttribute('data-net-stub')).toBe('v5')
    expect(netStub('output:out-led-5v-net')?.getAttribute('data-net-stub-direction')).toBe('left')
    expect(netStub('output:out-led-5v-net')?.getAttribute('data-net-stub-y')).toBe('190')
    expect(diagram?.querySelector('[data-common-net-callout]')).toBeTruthy()
    const outputTerminal = diagram?.querySelector('[data-terminal="controller-output:out:dataPin"]')
    const outputTerminalCircle = outputTerminal?.querySelector('circle')
    const outputWirePath = diagram?.querySelector('[data-wire="output:out-data-in"]')?.getAttribute('d')
    expect(outputTerminal?.getAttribute('data-board-anchor')).toBe('j1-20')
    expect(outputWirePath?.startsWith(`M${outputTerminalCircle?.getAttribute('cx')} ${outputTerminalCircle?.getAttribute('cy')}`)).toBe(true)
    // Exits left of the board, drops, then rejoins the bus band (266..290) and
    // runs in to the level-shifter approach at x=390. The drop clears the board's own
    // bottom edge (104 + 426) plus its caption — it used to be a fixed 542,
    // which is mid-caption on this board and far too deep for a shorter one.
    expect(outputWirePath).toMatch(/H66V570H266V342H390$/)
    expect(diagram?.querySelector('[data-component-render="330ohm-blue-axial-resistor"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-component-render="inmp441-i2s-microphone"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-vcc"] circle')?.getAttribute('cx')).toBe('147')
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-vcc"] circle')?.getAttribute('cy')).toBe('41')
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-gnd"] circle')?.getAttribute('cx')).toBe('35')
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-gnd"] circle')?.getAttribute('cy')).toBe('191')
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-a1"]')?.textContent).toBe('2 A1')
    expect(diagram?.querySelector('[data-terminal="level-shifter-1-y1"]')?.textContent).toBe('3 Y1')
    expect(diagram?.querySelector('[data-wire="output:out-level-shifter-input"]')?.getAttribute('d')).toMatch(/H465$/)
    expect(diagram?.querySelector('[data-wire="output:out-conditioned-data"]')?.getAttribute('d')).toMatch(/^M465 367/)
    expect(diagram?.querySelector('[data-wire="output:out-conditioned-data"]')?.getAttribute('d')).toMatch(/H758$/)
    expect(diagram?.querySelector('[data-wire="output:out-led-data"]')?.getAttribute('d')).toBe('M810 158H820')
    expect(diagram?.querySelector('[data-data-resistor-for="output:out"]')?.getAttribute('transform')).toBe('translate(758 140)')
    // The component photograph is above the harness, so each route gets a
    // short foreground lead from its exact terminal centre to just beyond the
    // image edge. Without it, the photo hid the last 12 units and made the
    // correctly positioned wire appear detached from the DIP pin.
    const shifterImage = diagram?.querySelector('[data-component-render="sn74ahct125n-dip14"]')
    const inputLead = diagram?.querySelector('[data-level-shifter-pin-lead="level-shifter-1-a1"]')
    const outputLead = diagram?.querySelector('[data-level-shifter-pin-lead="level-shifter-1-y1"]')
    // Each lead runs from its terminal to 4 units outside the photograph.
    const imageLeft = Number(shifterImage?.getAttribute('x'))
    const imageRight = imageLeft + Number(shifterImage?.getAttribute('width'))
    expect(inputLead?.getAttribute('d')).toBe(`M35 66H${imageLeft - 4}`)
    expect(outputLead?.getAttribute('d')).toBe(`M35 91H${imageLeft - 4}`)
    expect((shifterImage?.compareDocumentPosition(inputLead!) ?? 0) & 4).toBe(4)
    expect(diagram?.querySelector('[data-level-shifter-pin-lead="level-shifter-1-vcc"]')?.getAttribute('d')).toBe(`M147 41H${imageRight + 4}`)
    expect(diagram?.querySelector('[data-level-shifter-pin-lead="level-shifter-1-gnd"]')?.getAttribute('d')).toBe(`M35 191H${imageLeft - 4}`)
    // The photograph's legs (first centred at 71.5 of 654 px, pitch 85 px)
    // land on the terminal rows: P1 at 41, P7 at 191.
    const imageTop = Number(shifterImage?.getAttribute('y'))
    const imageHeight = Number(shifterImage?.getAttribute('height'))
    expect(imageTop + ((71.5 / 654) * imageHeight)).toBeCloseTo(41, 5)
    expect(imageTop + (((71.5 + (6 * 85)) / 654) * imageHeight)).toBeCloseTo(191, 5)
    expect(diagram?.querySelector('[data-level-shifter-pin-lead="level-shifter-1-oe1"]')?.getAttribute('d')).toBe(`M35 41H${imageLeft - 4}`)
    expect(diagram?.querySelector('[data-terminal="controller-mic-input:mic:i2sSck"]')?.getAttribute('data-board-anchor')).toBe('j3-8')
    expect(diagram?.querySelector('[data-terminal="controller-mic-input:mic:i2sWs"]')?.getAttribute('data-board-anchor')).toBe('j3-9')
    expect(diagram?.querySelector('[data-terminal="controller-mic-input:mic:i2sSd"]')?.getAttribute('data-board-anchor')).toBe('j3-7')
    const microphoneRoutes = [
      ['mic-input:mic:i2sSck', 'bclk'],
      ['mic-input:mic:i2sWs', 'ws'],
      ['mic-input:mic:i2sSd', 'dout'],
    ] as const
    // One colour per I2S line, so three wires leaving the same rail stay
    // traceable. They come from the shared signal-role table now, not from a
    // microphone-only set of CSS classes holding the same three hex values.
    const microphoneWireColours = microphoneRoutes.map(([wire, role]) => {
      const route = diagram?.querySelector(`[data-wire="${wire}"]`)
      expect(route?.getAttribute('data-signal-role'), wire).toBe(role)
      return route?.getAttribute('style')
    })
    expect(new Set(microphoneWireColours).size).toBe(3)
    // L/R selects the channel by being tied to ground, so it carries the same
    // ground symbol as the GND pad — not a drawn strap between the two, which
    // hooked over the breakout and ended up hidden beneath the board artwork.
    expect(diagram?.querySelector('[data-terminal="mic-input:mic-channel-select"]')?.getAttribute('data-channel-select-pad')).toBe('L/R')
    expect(diagram?.querySelector('[data-terminal="mic-input:mic-channel-select"] title')?.textContent).toContain('L/R · GND')
    for (const wireId of ['mic-input:mic-channel-select', 'mic-input:mic-ground']) {
      expect(diagram?.querySelector(`[data-net-stub-for="${wireId}"]`)?.getAttribute('data-net-stub'), wireId).toBe('gnd')
    }

    /*
     * Every pad dot has to land on the pad it names, and these are the pads
     * that were furthest from doing so: the diagram drew a six-pad *column*
     * down the left margin, and no microphone render has one. All three
     * catalogued modules are six-pad rows along the bottom edge, so the row is
     * the shape to hold — read off the terminals rather than restated as
     * coordinates, which is what let the old column drift unnoticed.
     */
    const num = (element: Element | null | undefined, attribute: string) =>
      Number(element?.getAttribute(attribute))
    const micRender = diagram?.querySelector('[data-component-render="inmp441-i2s-microphone"]')
    const micBox = {
      left: num(micRender, 'x'),
      top: num(micRender, 'y'),
      right: num(micRender, 'x') + num(micRender, 'width'),
      bottom: num(micRender, 'y') + num(micRender, 'height'),
    }
    const micPad = (terminal: string) => {
      const circle = diagram?.querySelector(`[data-terminal="${terminal}"] circle`)
      return { x: num(circle, 'cx'), y: num(circle, 'cy') }
    }
    // Silkscreen order across the INMP441's bottom edge: L/R, GND, WS, SCK,
    // SD, VDD. A signal terminal is named for the connection it carries, the
    // three fixed ones for their role.
    const micPads = [
      micPad('mic-input:mic-channel-select'),
      micPad('mic-input:mic-gnd'),
      micPad('mic-input:mic-mic-input:mic:i2sWs'),
      micPad('mic-input:mic-mic-input:mic:i2sSck'),
      micPad('mic-input:mic-mic-input:mic:i2sSd'),
      micPad('mic-input:mic-3v3'),
    ]
    for (const pad of micPads) {
      expect(pad.x).toBeGreaterThan(micBox.left)
      expect(pad.x).toBeLessThan(micBox.right)
      expect(pad.y).toBeGreaterThan(micBox.top)
      expect(pad.y).toBeLessThan(micBox.bottom)
    }
    // A row: one shared y, and x strictly increasing in silkscreen order.
    expect(new Set(micPads.map((pad) => pad.y.toFixed(4))).size).toBe(1)
    for (let index = 1; index < micPads.length; index++) {
      expect(micPads[index].x, `pad ${index}`).toBeGreaterThan(micPads[index - 1].x)
    }
    // ...along the bottom edge, not through the middle of the board.
    expect(micPads[0].y).toBeGreaterThan(micBox.top + ((micBox.bottom - micBox.top) * 0.7))

    for (const terminal of [
      'supply-1-positive',
      'supply-1-ground',
      'output:out:feed-1-fuse',
      'output:out:feed-1-capacitor',
      'output:out:feed-1-capacitor-positive',
      'output:out:feed-1-capacitor-negative',
      'output:out:feed-1-ground-screw',
      'output:out:feed-1-led-positive',
      'output:out:feed-1-led-ground',
    ]) {
      expect(diagram?.querySelector(`[data-terminal="${terminal}"]`), terminal).toBeTruthy()
    }
    const psuRender = diagram?.querySelector('[data-component-render="5v-psu"]')
    // The diagram draws the supply's terminal side, so the dots land on screws.
    expect(psuRender?.getAttribute('href')).toContain('5v-psu-terminals')
    expect(psuRender?.getAttribute('width')).toBe('123')
    expect(psuRender?.getAttribute('height')).toBe('220')
    expect(psuRender?.getAttribute('y')).toBe('112')
    expect(diagram?.querySelector('[data-terminal="supply-1-positive"]')?.getAttribute('cy')).toBe('176')
    expect(diagram?.querySelector('[data-terminal="supply-1-ground"]')?.getAttribute('cy')).toBe('199')
    const fuseBlockRender = diagram?.querySelector('[data-component-render="fuse-block-4-circuit"]')
    // The block is drawn turned half a turn, + stud on top, so its trunk lane
    // runs level with the PSU terminal just above it.
    expect(fuseBlockRender?.getAttribute('y')).toBe('188')
    expect(fuseBlockRender?.getAttribute('transform')).toBe('rotate(180 362 279)')
    // Each cap is redrawn unturned so its printed number reads upright.
    expect(Array.from(diagram?.querySelectorAll('[data-upright-fuse-cap]') ?? []).map((cap) => cap.getAttribute('data-upright-fuse-cap')))
      .toEqual(['1', '2', '3', '4'])
    const mainPositive = diagram?.querySelector('[data-wire="supply-1-positive-bus"]')
    const mainGround = diagram?.querySelector('[data-wire="supply-1-ground-bus"]')
    expect(mainPositive?.getAttribute('data-wire-role')).toBe('main-psu-positive')
    expect(mainGround?.getAttribute('data-wire-role')).toBe('main-psu-ground')
    // +5 V runs straight out level with the PSU and drops onto the top stud;
    // ground crosses the block under that stud and drops the gutter to the
    // bottom one, so neither trunk crosses another wire.
    expect(mainPositive?.getAttribute('d')).toMatch(/^M153 176H212V176H362V210\.\d+$/)
    expect(mainGround?.getAttribute('d')).toMatch(/^M153 199H196V221H362V349\.\d+$/)
    expect(mainPositive?.getAttribute('class')).not.toBe(diagram?.querySelector('[data-wire="output:out:feed-1-fused-positive"]')?.getAttribute('class'))
    expect(diagram?.querySelectorAll('[data-component-render="panasonic-eeufr0j102b-1000uf"]')).toHaveLength(3)
    // The capacitor picks up from the panel terminals on its own leads, so it
    // reads as bridging the pair rather than sitting in series with it.
    const capacitorPositive = diagram?.querySelector('[data-terminal="output:out:feed-1-capacitor-positive"]')
    const capacitorNegative = diagram?.querySelector('[data-terminal="output:out:feed-1-capacitor-negative"]')
    const ledPositive = diagram?.querySelector('[data-terminal="output:out:feed-1-led-positive"]')
    expect(Number(capacitorPositive?.getAttribute('cy'))).toBe(Number(ledPositive?.getAttribute('cy')))
    expect(Number(capacitorPositive?.getAttribute('cx'))).toBeGreaterThan(Number(ledPositive?.getAttribute('cx')))
    expect(Number(capacitorNegative?.getAttribute('cy')) - Number(capacitorPositive?.getAttribute('cy'))).toBe(26)
    // Feed 1 is the shallowest row, so it owns the outermost lane pair, and its
    // ground runs immediately inside its positive.
    expect(diagram?.querySelector('[data-wire="output:out:feed-1-fused-positive"]')?.getAttribute('d')).toContain('H742V')
    expect(diagram?.querySelector('[data-wire="output:out:feed-1-ground"]')?.getAttribute('d')).toContain('H735V')
    expect(diagram?.querySelector('[data-wire="output:out:feed-3-fused-positive"]')?.getAttribute('d')).toContain('H694V')
    // + on the block's sides and ground along its bottom force two crossings
    // here: feed 2's +5 V drops past feed 1's ground, and feed 3's +5 V runs
    // under the block past its own. The ground run hops each one.
    const hops = (feed: number) => (diagram?.querySelector(`[data-wire="output:out:feed-${feed}-ground"]`)?.getAttribute('d')?.match(/A7 7 /g) ?? []).length
    expect([1, 2, 3].map(hops)).toEqual([1, 0, 1])
    expect(Array.from(diagram?.querySelectorAll('[data-wire$="-fused-positive"]') ?? []).some((wire) => wire.getAttribute('d')?.includes('A'))).toBe(false)
    // Half the feeds leave the right screw column straight out to their lane;
    // the deeper half wraps the left of the block into the comb below it.
    expect(diagram?.querySelectorAll('[data-feed-column="right"]')).toHaveLength(2)
    expect(diagram?.querySelectorAll('[data-feed-column="left"]')).toHaveLength(1)
    expect(diagram?.querySelector('[data-fuse-value-schedule="supply-1"]')?.textContent)
      .toContain('BLOCK 1 · 1: 15A  ·  2: 7.5A  ·  3: 7.5A  ·  4: SPARE')
    const ledPositives = Array.from(diagram?.querySelectorAll('[data-terminal$="-led-positive"]') ?? [])
      .map((terminal) => Number(terminal.getAttribute('cy')))
    expect(ledPositives).toEqual([422, 508, 594])
    // Rows start below the ground comb, since every return drops out of it
    // under the block.
    expect(ledPositives[0]).toBeGreaterThan(398)
    const groundScrews = Array.from(diagram?.querySelectorAll('[data-terminal$="-ground-screw"]') ?? [])
    const screwXs = groundScrews.map((terminal) => Number(terminal.getAttribute('cx')))
    // Returns take bus screws right to left in feed order.
    expect(screwXs).toEqual([...screwXs].sort((a, b) => b - a))
    expect(new Set(screwXs).size).toBe(3)
    expect(Array.from(diagram?.querySelectorAll('text') ?? []).some((text) => text.textContent === '7.5A FUSE')).toBe(false)
  })

  it('fans the power feeds out into ordered lanes that never cross a shallower run', () => {
    useGraphStore.setState({ nodes: [matrixNode(14, 16, 16, 'out-a'), matrixNode(27, 16, 16, 'out-b')] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    // Each branch ends `...<lane>[ y]V<row>H<panel>`: the lane it drops down
    // (after a hop, the lane is the x the hop lands on), then the row it runs
    // out on.
    const drop = (wire: string) => {
      const d = diagram?.querySelector(`[data-wire="${wire}"]`)?.getAttribute('d') ?? ''
      const match = /(-?[\d.]+)(?: -?[\d.]+)?V(-?[\d.]+)H\d+$/.exec(d)
      expect(match, `${wire}: ${d}`).toBeTruthy()
      return { lane: Number(match![1]), row: Number(match![2]) }
    }
    const feeds = ['out-a', 'out-b'].flatMap((output) => [1, 2, 3].map((feed) => ({
      positive: drop(`output:${output}:feed-${feed}-fused-positive`),
      ground: drop(`output:${output}:feed-${feed}-ground`),
    })))
    expect(feeds).toHaveLength(6)

    for (const [index, feed] of feeds.entries()) {
      // A pair's ground lands lower, so it has to drop outside the positive.
      expect(feed.ground.row - feed.positive.row).toBe(POWER_FEED_PAIR_GAP)
      expect(feed.ground.lane).toBeLessThan(feed.positive.lane)
      if (index === 0) continue
      const previous = feeds[index - 1]
      // Deeper rows drop further left, which is what keeps the fan planar: a
      // lane drop always happens left of every shallower row's run.
      expect(feed.positive.row).toBeGreaterThan(previous.positive.row)
      expect(feed.positive.lane).toBeLessThan(previous.ground.lane)
    }
  })

  it('pictures a positioned string in its shape with its millimetre span, and a plain string as a row', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(14, 3, 1, 'hung', {
          form: 'strip', stripLayout: 'positions', positionsPreset: 'custom', ledCount: 3,
          positionsWidth: 8, positionsHeight: 4, positionsMmPerUnit: 20, positions: '1,1 4,3 7,1',
        }),
        matrixNode(27, 3, 1, 'row', { form: 'strip', ledCount: 3 }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const hung = diagram?.querySelector('[data-output-card="output:hung"] [data-positioned-string]')
    expect(hung?.getAttribute('data-positioned-string')).toBe('3')
    expect(hung?.getAttribute('data-span-mm')).toBe('120x40')
    expect(hung?.querySelectorAll('circle').length).toBe(3)
    expect(hung?.textContent).toContain('120 × 40 mm')
    expect(diagram?.querySelector('[data-output-card="output:row"] [data-positioned-string]')).toBeNull()
  })

  // A positioned string keeps the full-size card, so its pads sit where a
  // matrix's do; the wire once used the short card's offset and landed on GND.
  it('runs a positioned string data wire to its DIN pad, not GND', () => {
    useGraphStore.setState({
      nodes: [matrixNode(14, 50, 1, 'hung', { form: 'strip', stripLayout: 'positions', ledCount: 50 })] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')!
    const d = diagram.querySelector('[data-wire="output:hung-led-data"]')!.getAttribute('d')!
    const din = diagram.querySelector('[data-terminal="output:hung-din"] circle')!
    expect(d).toMatch(new RegExp(`^M[-\\d.]+ ${din.getAttribute('cy')}H`))
  })

  it('shows two 5 A running limits and never sizes the wiring from them', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(14, 16, 16, 'out-a'),
        matrixNode(27, 16, 16, 'out-b'),
      ] as never[],
    })
    // The cap is project-wide on the Board and splits across the two equal
    // outputs, so 10 A total is 5 A each.
    selectDevKit({ powerLimit: true, milliamps: 10000 })
    const { container, getByText } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(diagram?.querySelector('[data-output-card="output:out-a"] [data-operating-current-cap="5000"]')?.textContent).toBe('CURRENT LIMIT 5A')
    expect(diagram?.querySelector('[data-output-card="output:out-b"] [data-operating-current-cap="5000"]')?.textContent).toBe('CURRENT LIMIT 5A')
    expect(diagram?.querySelector('[data-psu-recommendation="40000"]')?.textContent).toBe('5 V · 40A · 200 W')
    expect(getByText('LED Matrix 1: 5 A running limit · LED Matrix 2: 5 A running limit · the limit never sizes the wiring')).toBeTruthy()
    expect(getByText('Suggested supply 40 A / 200 W')).toBeTruthy()
  })

  it("says what the user's supply allows and what the wiring was sized for", () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(14, 16, 16, 'out-a'),
        { id: 'psu', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Power Supply', nodeType: 'PowerSupply', category: 'hardware', properties: { voltage: 5, ratedCurrentA: 5 }, inputs: [], outputs: [] } },
      ] as never[],
    })
    selectDevKit({})
    const { container } = render(<BuildDiagramWorkspace />)

    // 0.85 x 5 A less an ESP32-S3's 350 mA is 3.9 A of 15.36 A: about 25%.
    expect(container.querySelector('[data-supply-summary]')?.textContent)
      .toBe('Full white needs 15.4 A. Your 5 A supply allows about 25% brightness. Wired for a 5 V 5 A supply.')
  })

  it('draws a buck converter in the controller power slot and joins it to the board by symbol', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        { id: 'buck', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Buck', nodeType: 'PowerConverter', category: 'input', properties: { partId: 'lm2596-buck-module', sourceVoltage: 24 }, inputs: [], outputs: [] } },
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const converter = diagram?.querySelector('[data-controller-converter="lm2596-buck-module"]')
    expect(converter?.getAttribute('data-source-voltage')).toBe('24')
    expect(diagram?.querySelector('[data-wire="controller-usb-power"]')).toBeNull()
    expect(converter?.textContent).toContain('24 V → 5 V BUCK')
    expect(converter?.querySelector('[data-converter-set-output]')?.textContent).toBe('SET 5.0 V BEFORE CONNECTING')
    // The converter's output and the board's 5 V pin carry the same net label.
    const ctrl = Array.from(diagram?.querySelectorAll('[data-net-stub="v5"]') ?? []).filter((stub) => stub.textContent === 'CTRL 5V')
    expect(ctrl.map((stub) => stub.getAttribute('data-net-stub-for')).sort()).toEqual(['controller-converter-output', 'controller-power-in'])
    // It is not also drawn as a peripheral row.
    expect(diagram?.querySelectorAll('[data-component-render="lm2596-buck-module"]')).toHaveLength(1)
  })

  it('draws a 1S boost set to feed the controller in the controller power slot', () => {
    useGraphStore.setState({
      nodes: [
        batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 1, parallel: 1 }),
        batteryNode('charger', 'BatteryModule', { partId: 'tp4056-usbc-charge-protect-module' }),
        batteryNode('boost', 'PowerConverter', { partId: 'tps61023-1s-5v-boost-module', feeds: 'Controller' }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const converter = diagram?.querySelector('[data-controller-converter="tps61023-1s-5v-boost-module"]')
    expect(converter?.textContent).toContain('BATT → 5 V BOOST')
    // Fixed output: nothing to set with a meter.
    expect(converter?.querySelector('[data-converter-set-output]')).toBeNull()
    expect(diagram?.querySelector('[data-wire="controller-usb-power"]')).toBeNull()
    // Its pads are one row along the bottom edge, so every stub leaves downward.
    const stubs = Array.from(converter?.querySelectorAll('[data-net-stub-for^="controller-converter-"]') ?? [])
    expect(stubs.map((stub) => stub.getAttribute('data-net-stub'))).toEqual(['vbat', 'gnd', 'v5', 'gnd'])
    expect(stubs.every((stub) => stub.getAttribute('data-net-stub-direction') === 'down')).toBe(true)
    const xs = stubs.map((stub) => Number(stub.getAttribute('data-net-stub-x')))
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    expect(diagram?.querySelectorAll('[data-component-render="tps61023-1s-5v-boost-module"]')).toHaveLength(1)
  })

  it('powers a board with no USB through its 5V pad on the 5 V net', () => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:wt32-eth01' })
    selectBoard('wt32-eth01')
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(diagram?.querySelector('[data-controller-render="wt32-eth01"] image')).toBeTruthy()
    expect(diagram?.querySelector('[data-terminal="controller-usb"]')).toBeNull()
    expect(diagram?.querySelector('[data-wire="controller-usb-power"]')).toBeNull()
    const note = diagram?.querySelector('[data-controller-power="power-pin"]')
    expect(note?.textContent).toContain('into 5V · no USB')
    expect(note?.querySelector('[data-terminal="controller-power-in"] [data-net-stub="v5"]')?.textContent).toBe('+5V')
  })

  it('draws one isolated SD-100 rail converter and source-side fuse per power zone', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        { id: 'rail', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Rail converter', nodeType: 'PowerConverter', category: 'input', properties: { partId: 'mean-well-sd-100a-5', sourceVoltage: 12 }, inputs: [], outputs: [] } },
      ] as never[],
    })
    selectDevKit()
    const { container, getByText } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const zones = Array.from(diagram?.querySelectorAll('[data-power-zone]') ?? [])

    expect(zones).toHaveLength(2)
    expect(diagram?.querySelector('[data-component-render="5v-psu"]')).toBeNull()
    expect(diagram?.querySelectorAll('[data-component-render="mean-well-sd-100a-5"]')).toHaveLength(2)
    expect(diagram?.querySelectorAll('[data-rail-converter-input]')).toHaveLength(2)
    expect(diagram?.querySelectorAll('[data-converter-input-fuse]')).toHaveLength(2)
    expect(diagram?.querySelector('[data-wire="supply-1-converter-input-positive"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-wire="supply-1-converter-input-negative"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-wire="supply-1-converter-frame-ground"]')).toBeTruthy()
    expect(getByText((_, node) => node?.tagName === 'LI' && (node.textContent?.startsWith('Upstream source: 12 V') ?? false))).toBeTruthy()
  })

  it('lists a power-plan problem where it is always visible, and names it in readiness', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        { id: 'rail', type: 'studioNode', position: { x: 0, y: 0 }, data: { label: 'Rail converter', nodeType: 'PowerConverter', category: 'input', properties: { partId: 'mean-well-sd-100b-5', sourceVoltage: 12 }, inputs: [], outputs: [] } },
      ] as never[],
    })
    selectDevKit()
    const { container, getByText, queryByText } = render(<BuildDiagramWorkspace />)

    expect(getByText('Fix before building')).toBeTruthy()
    expect(container.querySelector('[data-power-problems="1"]')?.textContent).toContain('12 V is too low')
    expect(queryByText('Power-planning blockers')).toBeNull()
    expect(getByText('Power plan: blocked by 1 power-plan problem listed under Fix before building', { selector: 'li' })).toBeTruthy()
    expect(getByText('Build reference: blocked by power-plan problems', { selector: 'li' })).toBeTruthy()
    expect(queryByText((_, node) => node?.tagName === 'LI' && (node.textContent?.includes('waiting for exact-board') ?? false))).toBeNull()
  })

  it('generates complete recommended wiring for supported controls from the graph', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        inputNode('button', 'ButtonBank', { buttons: singleButtonRow(4) }),
        inputNode('pot', 'PotInput', { pin: 5 }),
        inputNode('encoder', 'EncoderInput', { pinA: 6, pinB: 7, pinSW: 8 }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    for (const wire of [
      'button-input:button:buttons.1.pin',
      'button-input:button-ground',
      'pot-input:pot:pin',
      'pot-input:pot-3v3',
      'pot-input:pot-ground',
      'encoder-input:encoder:pinA',
      'encoder-input:encoder:pinB',
      'encoder-input:encoder:pinSW',
      'encoder-input:encoder-ground',
    ]) {
      expect(diagram?.querySelector(`[data-wire="${wire}"]`), wire).toBeTruthy()
    }
  })

  it('names the pin and its use when the pointer is over a signal wire', () => {
    useGraphStore.setState({ nodes: [matrixNode(), inputNode('button', 'ButtonBank', { buttons: singleButtonRow(4) })] as never[] })
    selectDevKit()
    const { container, queryByRole } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')!
    const wire = diagram.querySelector('[data-wire="button-input:button:buttons.1.pin"]')!
    const group = wire.closest('[data-wire-tip]')!
    const tip = group.getAttribute('data-wire-tip')!
    // The wire names the pad it lands on, as printed on the part.
    expect(tip).toMatch(/^GPIO\s?4 · Button SIG$/)

    // The wide transparent twin is what the pointer actually lands on.
    const hitArea = group.querySelector('path[aria-hidden="true"]')!
    expect(hitArea.getAttribute('d')).toBe(wire.getAttribute('d'))
    fireEvent.pointerOver(hitArea, { clientX: 40, clientY: 50 })
    const tooltip = queryByRole('tooltip')
    expect(tooltip?.textContent).toBe(tip)
    expect(tooltip?.style.left).toBe('54px')
    expect(tooltip?.style.top).toBe('66px')

    fireEvent.pointerLeave(diagram)
    expect(queryByRole('tooltip')).toBeNull()
  })

  it('anchors long wire tooltips inside the lower-right viewport', () => {
    useGraphStore.setState({ nodes: [matrixNode()] as never[] })
    selectDevKit()
    const { container, queryByRole } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')!
    const hitArea = diagram.querySelector('[data-wire-role="main-psu-positive"]')
      ?.closest('[data-wire-tip]')?.querySelector('path[aria-hidden="true"]')
    expect(hitArea).toBeTruthy()

    fireEvent.pointerOver(hitArea!, { clientX: window.innerWidth - 8, clientY: window.innerHeight - 8 })
    const tooltip = queryByRole('tooltip')
    expect(tooltip?.style.left).toBe('')
    expect(tooltip?.style.top).toBe('')
    expect(tooltip?.style.right).toBe('22px')
    expect(tooltip?.style.bottom).toBe('24px')
  })

  // The controller drives I2S data *out*; the amplifier takes it on a pad
  // printed DIN. Naming the controller's side put "DOUT" over a DIN pad.
  it('names a wire by the pad it lands on, not by the controller role', () => {
    useGraphStore.setState({ nodes: [matrixNode(), amplifierNode()] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')!
    const tips = [...diagram.querySelectorAll('[data-wire-tip]')].map((group) => group.getAttribute('data-wire-tip'))
    const listing = tips.join(' | ')
    expect(tips.some((tip) => /· MAX98357A I2S amplifier DIN$/.test(tip ?? '')), listing).toBe(true)
    expect(tips.some((tip) => /DOUT/.test(tip ?? '')), listing).toBe(false)
  })

  it('uses icon controls with accessible names for hardware visibility, isolation, and completion', () => {
    const { getByRole } = render(<BuildDiagramWorkspace />)

    expect(getByRole('button', { name: 'Hide LED Matrix' }).querySelector('svg')).toBeTruthy()
    expect(getByRole('button', { name: 'Isolate LED Matrix' }).querySelector('svg')).toBeTruthy()
    expect(getByRole('button', { name: 'Mark LED Matrix done' }).querySelector('svg')).toBeTruthy()

    fireEvent.click(getByRole('button', { name: 'Mark LED Matrix done' }))
    expect(getByRole('button', { name: 'Mark LED Matrix unfinished' })).toBeTruthy()
  })

  it('draws each control module from its own render with pads on the board edge', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        inputNode('button', 'ButtonBank', { buttons: singleButtonRow(4) }),
        inputNode('pot', 'PotInput', { pin: 5 }),
        inputNode('encoder', 'EncoderInput', { pinA: 6, pinB: 7, pinSW: 8 }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    for (const render of ['button-module', 'potentiometer-module', 'encoder-module']) {
      expect(diagram?.querySelector(`[data-component-render="${render}"]`), render).toBeTruthy()
    }

    // Every module render carries a VCC pad, so all three take a 3V3 stub -
    // not just the potentiometer as the old drawn-box graphic assumed.
    for (const item of ['button-input:button', 'pot-input:pot', 'encoder-input:encoder']) {
      expect(diagram?.querySelector(`[data-net-stub-for="${item}-3v3"]`), item).toBeTruthy()
      expect(diagram?.querySelector(`[data-net-stub-for="${item}-ground"]`), item).toBeTruthy()
    }

    // Pads sit on the bottom edge of the artwork, so their stubs point down.
    expect(diagram?.querySelector('[data-net-stub-for="button-input:button-ground"]')?.getAttribute('data-net-stub-direction')).toBe('down')

    // Terminals must land on the holes in the render, not near them. The
    // square 1024 px render is fitted to the box's height, and its pad row's
    // see-through holes sit at y = 742.7 px. The ratios this replaced were
    // measured on an earlier 828 x 598 crop and left every pad below its hole.
    const artwork = diagram?.querySelector('[data-component-render="button-module"]')
    const boardTop = Number(artwork?.getAttribute('y'))
    const boardHeight = Number(artwork?.getAttribute('height'))
    const sigY = Number(diagram?.querySelector('[data-terminal="button-input:button-button-input:button:buttons.1.pin"] circle')?.getAttribute('cy'))
    expect((sigY - boardTop) / boardHeight).toBeCloseTo(742.7 / 1024, 3)

    // The stub symbol has to clear the board edge instead of drawing over it.
    const stubLead = Number(/V([\d.]+)$/.exec(
      diagram?.querySelector('[data-wire="button-input:button-ground"]')?.getAttribute('d') ?? '',
    )?.[1])
    const stubAnchorY = Number(diagram?.querySelector('[data-net-stub-for="button-input:button-ground"]')?.getAttribute('data-net-stub-y'))
    // The PCB's own bottom edge, at 811 of the render's 1024 px.
    expect(stubAnchorY + stubLead).toBeGreaterThan(boardTop + (boardHeight * 811 / 1024))

    // Encoder exposes VCC + A/B/SW + GND; its three signals land on pads 1..3,
    // strictly between the VCC pad and the GND pad.
    const padX = (terminal: string) => Number(diagram?.querySelector(`[data-terminal="${terminal}"] circle`)?.getAttribute('cx'))
    const vccX = Number(diagram?.querySelector('[data-net-stub-for="encoder-input:encoder-3v3"]')?.getAttribute('data-net-stub-x'))
    const gndX = Number(diagram?.querySelector('[data-net-stub-for="encoder-input:encoder-ground"]')?.getAttribute('data-net-stub-x'))
    const signalXs = ['pinA', 'pinB', 'pinSW'].map((key) => padX(`encoder-input:encoder-encoder-input:encoder:${key}`))
    expect(signalXs.every((value) => Number.isFinite(value))).toBe(true)
    expect(signalXs).toEqual([...signalXs].sort((a, b) => a - b))
    expect(Math.min(...signalXs)).toBeGreaterThan(vccX)
    expect(Math.max(...signalXs)).toBeLessThan(gndX)
  })

  it('draws the XC4630 parallel shield with wires on both header rows', () => {
    // The first 8-bit parallel panel, and the first whose pads sit on two
    // edges. A filtered-out part would leave the LED output on the sheet; a
    // thrown render would empty the whole diagram. This names which it is.
    const partId = 'ili9341-xc4630-parallel-touch-320x240'
    useGraphStore.setState({
      nodes: [boardNode(), parallelTftNode()] as never[],
    })
    selectDevKit()
    const { container, queryByText } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(queryByText('Choose the specific board model')).toBeNull()
    expect(diagram, 'the sheet itself must still render').toBeTruthy()
    expect(diagram?.querySelector('[data-output-card]'), 'a thrown sheet would also drop the controller').toBeFalsy()
    expect(
      diagram?.querySelector(`[data-component-render="${partId}"]`),
      'XC4630 render missing — the panel was filtered, not a thrown sheet',
    ).toBeTruthy()

    const keys = [...TFT_TRANSPORT_PINS.parallel]
    const padYs = keys.map((key) => {
      const wire = `transport-display:tft:${key}`
      expect(diagram?.querySelector(`[data-wire="${wire}"]`), wire).toBeTruthy()
      const cy = Number(
        diagram?.querySelector(`[data-terminal="transport-display:tft-${wire}"] circle`)
          ?.getAttribute('cy'),
      )
      expect(Number.isFinite(cy), `${key} pad y`).toBe(true)
      return cy
    })
    // Two header rows, not one: J2/J1 along the top, J3/J4 along the bottom.
    expect(new Set(padYs.map((y) => y.toFixed(1))).size).toBe(2)

    const artwork = diagram?.querySelector(`[data-component-render="${partId}"]`)
    const boardTop = Number(artwork?.getAttribute('y'))
    const boardHeight = Number(artwork?.getAttribute('height'))
    const topY = Math.min(...padYs)
    const bottomY = Math.max(...padYs)
    expect((topY - boardTop) / boardHeight).toBeLessThan(0.25)
    expect((bottomY - boardTop) / boardHeight).toBeGreaterThan(0.75)

    for (const key of keys) {
      const label = partPinLabelForProperty(partId, key)
      const title = diagram
        ?.querySelector(`[data-terminal="transport-display:tft-transport-display:tft:${key}"] title`)
        ?.textContent ?? ''
      expect(title, key).toContain(label)
    }
  })

  it('keeps the XC4630 on screen after the opening fit', () => {
    // jsdom reports a 0-size viewport, so the opening fit used to no-op in
    // tests and leave identity transform — which is why the pad test above
    // passed while a real pane hid the shield. A 13-wire row plus the PSU
    // stack is taller than the pane at the 55% zoom floor, and centering on
    // that whole sheet parked the panel above the clip. Reset (identity)
    // brought it back. Mock a real pane so the fit actually runs.
    const viewW = 720
    const viewH = 480
    const widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(viewW)
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(viewH)
    try {
      useGraphStore.setState({
        // A 64×64 output makes a tall PSU stack. Centering the opening fit on
        // that whole sheet at the 55% zoom floor parked the shield above the
        // clip — Reset (identity) brought it back on a tall pane.
        nodes: [boardNode(), matrixNode(14, 64, 64), parallelTftNode()] as never[],
      })
      selectDevKit()
      const { container } = render(<BuildDiagramWorkspace />)
      const canvas = container.querySelector('[data-pan-surface="true"]')
      const artwork = container.querySelector(
        '[data-component-render="ili9341-xc4630-parallel-touch-320x240"]',
      )
      expect(artwork, 'the shield must still be in the SVG').toBeTruthy()
      const partY = Number(artwork?.getAttribute('y'))
      const partH = Number(artwork?.getAttribute('height'))
      const style = canvas?.getAttribute('style') ?? ''
      const translate = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(style)
      const scale = /scale\(([-\d.]+)\)/.exec(style)
      const panY = Number(translate?.[2] ?? 0)
      const zoom = Number(scale?.[1] ?? 1)
      const mid = panY + (partY + partH / 2) * zoom
      expect(style, 'opening fit must actually run against the mocked pane').not.toBe('')
      expect(mid, `opening fit hid the shield (zoom ${zoom}, panY ${panY}, part y ${partY}, style ${style})`)
        .toBeGreaterThan(0)
      expect(mid, `opening fit hid the shield (zoom ${zoom}, panY ${panY}, part y ${partY}, style ${style})`)
        .toBeLessThan(viewH)
    } finally {
      widthSpy.mockRestore()
      heightSpy.mockRestore()
    }
  })

  it('draws the SD card module with the ESP-32D SPI bus in the build diagram', () => {
    useGraphStore.setState({ nodes: [boardNode(), matrixNode(), sdCardNode(), spiDisplayNode()] as never[] })
    selectEsp32DevKitV1()
    const { container, getByText } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(getByText('Storage')).toBeTruthy()
    expect(diagram?.querySelector('[data-component-render="microsd-module-5v"]')).toBeTruthy()
    for (const wire of [
      'sd-card:sd:sdCsPin',
      'sd-card:sd:sdSckPin',
      'sd-card:sd:sdMosiPin',
      'sd-card:sd:sdMisoPin',
    ]) {
      expect(diagram?.querySelector(`[data-wire="${wire}"]`), wire).toBeTruthy()
    }

    const spiRoles = {
      'sd-card:sd:sdCsPin': 'cs',
      'sd-card:sd:sdSckPin': 'sck',
      'sd-card:sd:sdMosiPin': 'mosi',
      'sd-card:sd:sdMisoPin': 'miso',
    }
    const spiColours = Object.entries(spiRoles).map(([wire, role]) => {
      const route = diagram?.querySelector<SVGPathElement>(`[data-wire="${wire}"]`)
      expect(route?.getAttribute('data-signal-role')).toBe(role)
      return route?.style.stroke
    })
    expect(new Set(spiColours).size).toBe(4)

    // Shared bus roles keep one colour even when they terminate on different
    // modules. The terminal centre uses that same colour as the complete run.
    const sdMosi = diagram?.querySelector<SVGPathElement>('[data-wire="sd-card:sd:sdMosiPin"]')
    const displayMosi = diagram?.querySelector<SVGPathElement>('[data-wire="info-display:display:mosiPin"]')
    const displayMosiTerminal = diagram?.querySelector<SVGCircleElement>('[data-terminal="info-display:display-info-display:display:mosiPin"] circle')
    const controllerMosiTerminal = diagram?.querySelector<SVGCircleElement>('[data-terminal="controller-info-display:display:mosiPin"] circle')
    expect(displayMosi?.getAttribute('data-signal-role')).toBe('mosi')
    expect(displayMosi?.style.stroke).toBe(sdMosi?.style.stroke)
    expect(displayMosiTerminal?.style.fill).toBe(displayMosi?.style.stroke)
    expect(controllerMosiTerminal?.style.fill).toBe(displayMosi?.style.stroke)

    // Module overlays colour only the drilled hole, at the part's own measured
    // hole size, so the photographed plated ring stays visible around it.
    // Controller artwork has its own measured hole and likewise stays inside
    // its metal ring.
    const displayPartId = diagram?.querySelector('[data-component-render][href*="oled"], [data-component-render][href*="tft"]')?.getAttribute('data-component-render') ?? ''
    expect(partById(displayPartId)?.padHoleRadiusPx, displayPartId).toBeDefined()
    expect(Number(displayMosiTerminal?.getAttribute('r')))
      .toBeCloseTo(peripheralPadRadius({ facts: { partId: displayPartId } } as never), 6)
    expect(Number(controllerMosiTerminal?.getAttribute('r')))
      .toBeLessThan(Number(diagram?.querySelector('[data-terminal="controller-usb"] circle')?.getAttribute('r')))
    expect(diagram?.querySelector('[data-net-stub-for="sd-card:sd-power"]')?.getAttribute('data-net-stub')).toBe('v5')
    expect(diagram?.querySelector('[data-net-stub-for="sd-card:sd-ground"]')).toBeTruthy()
  })

  it('keeps every amplifier and SD-card wire in a separate controller corridor', () => {
    useGraphStore.setState({ nodes: [boardNode(), amplifierNode(), sdCardNode()] as never[] })
    selectBoard('generic-esp32-s3-n16r8-44pin-dual-usbc')
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const routes = Array.from(diagram?.querySelectorAll<SVGPathElement>('path[data-control-corridor]') ?? [])
    const corridorXs = routes.map((route) => Number(/H(-?[\d.]+)V/.exec(route.getAttribute('d') ?? '')?.[1]))

    expect(routes).toHaveLength(7)
    expect(corridorXs.every(Number.isFinite)).toBe(true)
    expect(new Set(corridorXs).size).toBe(routes.length)
  })

  it('stacks the DAC above its power amplifier and wires all three line terminals', () => {
    useGraphStore.setState({ nodes: [boardNode(), microphoneNode(),
      { ...amplifierNode(), id: 'power', data: { ...amplifierNode().data, nodeType: 'PowerAmplifier', properties: { partId: 'dx-0809-stereo-amplifier' } } },
      { ...amplifierNode(), id: 'dac', data: { ...amplifierNode().data, properties: { model: 'uda1334a-i2s-dac', i2sBclk: 17, i2sLrc: 18, i2sDout: 16 } } },
    ] as never[] })
    selectBoard('generic-esp32-s3-n16r8-44pin-dual-usbc')
    const { container } = render(<BuildDiagramWorkspace />)
    for (const diagram of container.querySelectorAll('svg[data-build-export]')) {
      const dac = diagram.querySelector('image[data-component-render="uda1334a-i2s-dac"]')!
      const power = diagram.querySelector('image[data-component-render="dx-0809-stereo-amplifier"]')!
      expect(Number(power.getAttribute('x'))).toBe(Number(dac.getAttribute('x')))
      expect(Number(power.getAttribute('y'))).toBeGreaterThan(Number(dac.getAttribute('y')))
      expect(diagram.querySelectorAll('[data-audio-chain] path[data-wire]')).toHaveLength(3)
      const tips = Array.from(diagram.querySelectorAll('[data-audio-chain] [data-wire-tip]'), (wire) => wire.getAttribute('data-wire-tip'))
      expect(tips.some((tip) => tip?.includes('Lout') && tip.endsWith('AUX-L'))).toBe(true)
      expect(tips.some((tip) => tip?.includes('Rout') && tip.endsWith('AUX-R'))).toBe(true)
      expect(tips.some((tip) => tip?.includes('AGND') && tip.endsWith('AUX-GND'))).toBe(true)
    }
  })

  it('keeps complete-build signal wires out of each other\'s channels', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(14),
        stereoVuMeterNode(6, 7),
        amplifierNode(),
        sdCardNode(),
        spiDisplayNode({ csPin: 4, dcPin: 8, resetPin: 9, sckPin: 15, mosiPin: 3 }),
        microphoneNode(),
        inputNode('button', 'ButtonBank', { buttons: singleButtonRow(2) }),
        inputNode('pot', 'PotInput', { pin: 1 }),
        inputNode('encoder', 'EncoderInput', { pinA: 43, pinB: 44, pinSW: 47 }),
      ] as never[],
    })
    selectBoard('generic-esp32-s3-n16r8-44pin-dual-usbc')
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const paths = Array.from(diagram?.querySelectorAll<SVGPathElement>([
      'path[data-signal-role]',
      'path[data-wire-role="bclk"]',
      'path[data-wire-role="ws"]',
      'path[data-wire-role="dout"]',
    ].join(',')) ?? [])

    const viewLeft = Number(diagram?.getAttribute('viewBox')?.split(' ')[0])
    for (const path of paths) {
      const horizontalPositions = [...(path.getAttribute('d') ?? '').matchAll(/[MH](-?[\d.]+)/g)].map((match) => Number(match[1]))
      expect(Math.min(...horizontalPositions)).toBeGreaterThan(viewLeft)
    }

    const segments = paths.flatMap((path) => {
      const wire = path.getAttribute('data-wire') ?? ''
      let x = 0
      let y = 0
      const own: Array<{ wire: string; axis: 'h' | 'v'; fixed: number; start: number; end: number }> = []
      for (const match of (path.getAttribute('d') ?? '').matchAll(/([MHV])(-?[\d.]+)(?:[ ,](-?[\d.]+))?/g)) {
        const command = match[1]
        const first = Number(match[2])
        if (command === 'M') {
          x = first
          y = Number(match[3])
        } else if (command === 'H') {
          own.push({ wire, axis: 'h', fixed: y, start: Math.min(x, first), end: Math.max(x, first) })
          x = first
        } else {
          own.push({ wire, axis: 'v', fixed: x, start: Math.min(y, first), end: Math.max(y, first) })
          y = first
        }
      }
      return own
    })
    const overlaps = segments.flatMap((segment, index) => segments.slice(index + 1)
      .filter((other) => segment.wire !== other.wire
        && segment.axis === other.axis
        && Math.abs(segment.fixed - other.fixed) < 6
        && Math.min(segment.end, other.end) > Math.max(segment.start, other.start))
      .map((other) => [segment, other]))

    expect(overlaps).toEqual([])

    // Every left-rail connection must leave through a vertical corridor to
    // the left of the board image. These corridors previously began at x=90
    // while this board begins at x=74, so its artwork hid the first lanes.
    const controller = diagram?.querySelector('[data-controller-render]')
    const controllerImage = controller?.querySelector('image')
    const boardLeft = Number(controllerImage?.getAttribute('x'))
    const boardMid = boardLeft + (Number(controllerImage?.getAttribute('width')) / 2)
    const leftTerminals = Array.from(controller?.querySelectorAll<SVGGElement>('g[data-terminal][data-signal-role]') ?? [])
      .filter((terminal) => Number(terminal.querySelector('circle')?.getAttribute('cx')) < boardMid)
    const leftCorridors = leftTerminals.map((terminal) => {
      const circle = terminal.querySelector('circle')
      const terminalX = Number(circle?.getAttribute('cx'))
      const terminalY = Number(circle?.getAttribute('cy'))
      const route = paths.find((path) => {
        const start = /^M(-?[\d.]+) (-?[\d.]+)H/.exec(path.getAttribute('d') ?? '')
        return Math.abs(Number(start?.[1]) - terminalX) < 0.01
          && Math.abs(Number(start?.[2]) - terminalY) < 0.01
      })
      return Number(/H(-?[\d.]+)/.exec(route?.getAttribute('d') ?? '')?.[1])
    })
    expect(leftCorridors.length).toBeGreaterThan(0)
    expect(leftCorridors.every((x) => Number.isFinite(x) && x < boardLeft)).toBe(true)
  })

  it('gives every control signal its own lane, ordered so no climb crosses another run', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        microphoneNode(),
        inputNode('pot', 'PotInput', { pin: 5 }),
        inputNode('button', 'ButtonBank', { buttons: singleButtonRow(4) }),
        inputNode('encoder', 'EncoderInput', { pinA: 6, pinB: 7, pinSW: 8 }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    /*
     * Where a wire descends on the controller's right.
     *
     * A bus wire stops above y~520 and may hug the board; a control wire
     * carries on down to the module lanes, past the USB block that ends at
     * x=291, so it has to descend at 296 or beyond. Reading the corridor off
     * each route rather than asserting two fixed bands is what makes this
     * survive a build with enough outputs to push the bus family past 296
     * itself — the bands were never fixed, only ordered.
     */
    const corridorOf = (node: Element) => Number(/H(-?[\d.]+)/.exec(node.getAttribute('d') ?? '')?.[1])
    const controlPaths = Array.from(diagram?.querySelectorAll('path[data-control-lane]') ?? [])
    const busPaths = ['output:out-data-in']
      .map((wire) => diagram?.querySelector(`path[data-wire="${wire}"]`))
      .filter((node): node is Element => !!node)
    expect(busPaths.length).toBeGreaterThan(0)
    const rightOf = (nodes: Element[]) => nodes.map(corridorOf).filter((x) => x >= 266)
    for (const x of rightOf(controlPaths)) expect(x).toBeGreaterThanOrEqual(296)
    // And no two descents share a vertical, whichever family they belong to.
    const descents = [...rightOf(controlPaths), ...rightOf(busPaths)]
    expect(new Set(descents).size).toBe(descents.length)

    // The microphone is an ordinary control module now, so its three I2S lines
    // are in that family rather than routed by a scheme of their own.
    for (const wire of ['mic-input:mic:i2sSck', 'mic-input:mic:i2sWs', 'mic-input:mic:i2sSd']) {
      expect(diagram?.querySelector(`path[data-wire="${wire}"][data-control-lane]`), wire).toBeTruthy()
    }

    // Route shape is M px py H corridor V laneY H padX V padY.
    const routes = Array.from(diagram?.querySelectorAll('path[data-control-lane]') ?? []).map((node) => {
      const d = node.getAttribute('d') ?? ''
      const m = /V(-?[\d.]+)H(-?[\d.]+)V(-?[\d.]+)$/.exec(d)
      return { laneY: Number(m?.[1]), padX: Number(m?.[2]), padY: Number(m?.[3]) }
    })
    expect(routes).toHaveLength(8)
    expect(routes.every((r) => Number.isFinite(r.laneY) && Number.isFinite(r.padX))).toBe(true)

    // No two signals share a lane - an encoder's A/B/SW previously overlapped.
    expect(new Set(routes.map((r) => r.laneY)).size).toBe(8)

    /*
     * Lanes deepen left to right, so each wire climbs to its pad without
     * crossing a shallower lane that continues further right.
     *
     * Per module row, since lanes restart under each one. Four modules wrap to
     * two rows here, which they did not before the microphone joined the row —
     * comparing the two rows' lanes as one list asks for an ordering the
     * layout never promised.
     */
    const laneRows: Array<typeof routes> = []
    for (const route of [...routes].sort((a, b) => a.laneY - b.laneY)) {
      const current = laneRows[laneRows.length - 1]
      // Lanes within a row are one spacing apart; rows are a module deep.
      if (current && route.laneY - current[current.length - 1].laneY < 60) current.push(route)
      else laneRows.push([route])
    }
    expect(laneRows.length).toBe(2)
    for (const row of laneRows) {
      const byPad = [...row].sort((a, b) => a.padX - b.padX)
      expect(byPad.map((r) => r.laneY)).toEqual([...byPad.map((r) => r.laneY)].sort((a, b) => a - b))
    }

    // Every lane sits below its pad, so the final segment climbs.
    expect(routes.every((r) => r.laneY > r.padY)).toBe(true)
  })

  it('wraps control modules to a second row instead of running off the sheet', () => {
    useGraphStore.setState({
      nodes: [
        matrixNode(),
        inputNode('b1', 'ButtonBank', { buttons: singleButtonRow(4) }),
        inputNode('b2', 'ButtonBank', { buttons: singleButtonRow(9) }),
        inputNode('pot', 'PotInput', { pin: 5 }),
        inputNode('encoder', 'EncoderInput', { pinA: 6, pinB: 7, pinSW: 8 }),
      ] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const canvasWidth = Number(diagram?.getAttribute('viewBox')?.split(' ')[2])

    const renders = Array.from(diagram?.querySelectorAll('[data-component-render$="-module"]') ?? [])
    expect(renders).toHaveLength(4)
    for (const node of renders) {
      const right = Number(node.getAttribute('x')) + Number(node.getAttribute('width'))
      expect(right, node.getAttribute('data-component-render') ?? '').toBeLessThanOrEqual(canvasWidth)
    }
    // The fourth module starts a new row rather than extending the first.
    const rows = new Set(renders.map((node) => node.getAttribute('y')))
    expect(rows.size).toBe(2)
  })

  it('offers only the section sheets the build actually has hardware for', () => {
    useGraphStore.setState({ nodes: [matrixNode(), microphoneNode()] as never[] })
    selectDevKit()
    const { getAllByRole } = render(<BuildDiagramWorkspace />)

    const tabs = getAllByRole('tab').map((tab) => tab.textContent)
    expect(tabs).toEqual(['All', 'Data', 'Audio', 'Power'])
    // No button/pot/encoder in the graph, so Controls has nothing to draw.
    expect(tabs).not.toContain('Controls')
  })

  it('drops the layers and hardware a section does not cover', () => {
    useGraphStore.setState({
      nodes: [matrixNode(), microphoneNode(), inputNode('pot', 'PotInput', { pin: 5 })] as never[],
    })
    selectDevKit()
    const { container, getByRole } = render(<BuildDiagramWorkspace />)
    const diagram = () => container.querySelector('svg[data-build-export="current-view"]')

    // All: every layer present.
    expect(diagram()?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-common-net-callout]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-component-render="inmp441-i2s-microphone"]')).toBeTruthy()

    fireEvent.click(getByRole('tab', { name: 'Audio' }))
    // The mic sheet keeps its own device and I2S runs but sheds the LED chain,
    // the level shifter, and the whole PSU plan.
    expect(diagram()?.querySelector('[data-component-render="inmp441-i2s-microphone"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-wire="mic-input:mic:i2sSck"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeNull()
    expect(diagram()?.querySelector('[data-output-card="output:out"]')).toBeNull()
    expect(diagram()?.querySelector('[data-wire="pot-input:pot:pin"]')).toBeNull()
    // The sheet still draws net stubs, so it must still carry their legend.
    expect(diagram()?.querySelector('[data-net-stub-for="mic-input:mic-ground"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-common-net-callout]')).toBeTruthy()

    fireEvent.click(getByRole('tab', { name: 'Power' }))
    // The power sheet keeps the outputs as loads and the PSU plan, but carries
    // no signal runs at all.
    expect(diagram()?.querySelector('[data-common-net-callout]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-output-card="output:out"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-wire="output:out-data-in"]')).toBeNull()
    expect(diagram()?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeNull()
    expect(diagram()?.querySelector('[data-component-render="inmp441-i2s-microphone"]')).toBeNull()
    // No signal runs means no signal pins on the controller either, but its
    // ground stub stays because the common net spans every sheet.
    expect(diagram()?.querySelector('[data-terminal="controller-output:out:dataPin"]')).toBeNull()
    expect(diagram()?.querySelector('[data-net-stub-for="controller-common-ground"]')).toBeTruthy()

    // The output card must not point down the sheet for a PSU plan that the
    // Data section does not draw.
    fireEvent.click(getByRole('tab', { name: 'Data' }))
    expect(diagram()?.querySelector('[data-output-card="output:out"]')?.textContent).toContain('SEE POWER SECTION')

    fireEvent.click(getByRole('tab', { name: 'All' }))
    expect(diagram()?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-output-card="output:out"]')?.textContent).toContain('PSU PLAN BELOW')
  })

  it('shrinks the sheet when a section drops the PSU zones', () => {
    useGraphStore.setState({ nodes: [matrixNode(), microphoneNode()] as never[] })
    selectDevKit()
    const { container, getByRole } = render(<BuildDiagramWorkspace />)
    const height = () => Number(container.querySelector('svg[data-build-export="current-view"]')?.getAttribute('height'))

    const fullHeight = height()
    fireEvent.click(getByRole('tab', { name: 'Audio' }))
    expect(height()).toBeLessThan(fullHeight)
  })

  it('keeps the complete-build export whole regardless of the active section', () => {
    useGraphStore.setState({ nodes: [matrixNode(), microphoneNode()] as never[] })
    selectDevKit()
    const { container, getByRole } = render(<BuildDiagramWorkspace />)

    fireEvent.click(getByRole('tab', { name: 'Audio' }))
    const exportDiagram = container.querySelector('svg[data-build-export="complete-build"]')
    expect(exportDiagram?.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeTruthy()
    expect(exportDiagram?.querySelector('[data-output-card="output:out"]')).toBeTruthy()
    expect(exportDiagram?.querySelector('[data-common-net-callout]')).toBeTruthy()
  })

  it('keeps invalid GPIO mappings blocking even when that hardware is hidden', () => {
    useGraphStore.setState({ nodes: [matrixNode(25)] as never[] })
    selectBoard('generic-esp32-s3-n16r8-44pin-dual-usbc')
    const { container, getByRole, getByText } = render(<BuildDiagramWorkspace />)

    expect(getByText('Signal plan: needs review: 1 controller pin mapping unresolved', { selector: 'li' })).toBeTruthy()
    const currentDiagram = container.querySelector('svg[data-build-export="current-view"]')
    const unresolvedTerminal = currentDiagram?.querySelector('[data-terminal="controller-output:out:dataPin"]')
    expect(unresolvedTerminal?.querySelector('circle')?.getAttribute('class')).toContain('controllerUnmappedTerminal')
    expect(unresolvedTerminal?.textContent).toContain('GPIO 25 · NOT ON BOARD')
    fireEvent.click(getByRole('button', { name: 'Hide LED Matrix' }))
    expect(getByText('Signal plan: needs review: 1 controller pin mapping unresolved', { selector: 'li' })).toBeTruthy()
  })

  it('sizes a 64x64 graph without pretending a small supply is enough', () => {
    useGraphStore.setState({ nodes: [matrixNode(14, 64, 64)] as never[] })
    selectDevKit()
    const { getByText, getAllByText } = render(<BuildDiagramWorkspace />)

    expect(getByText('Power feeds: 26 individually fused feeds from the assigned PSU distribution zone')).toBeTruthy()
    expect(getByText((_, node) => node?.tagName === 'LI' && (node.textContent?.startsWith('PSU 4: 5 V, at least') ?? false))).toBeTruthy()
    expect(getAllByText((_, node) => node?.textContent?.includes('PSU ZONE 4') ?? false).length).toBeGreaterThan(0)
    expect(getByText('Keep the positive rails of separate PSU zones isolated; join grounds for the shared controller data reference.')).toBeTruthy()
  })

  it('uses additional fixed fuse blocks and one electrolytic per feed when a PSU zone exceeds twelve circuits', () => {
    // Five 16x16 matrices: 76.8 A at full white, fifteen feeds, one 100 A zone.
    useGraphStore.setState({
      nodes: [4, 5, 6, 7, 8].map((pin, index) => matrixNode(pin, 16, 16, `out-${index + 1}`)) as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(diagram?.querySelectorAll('[data-power-zone]')).toHaveLength(1)
    expect(Array.from(diagram?.querySelectorAll('[data-fuse-block-circuits]') ?? [])
      .map((node) => Number(node.getAttribute('data-fuse-block-circuits'))))
      .toEqual([12, 4])
    expect(diagram?.querySelectorAll('[data-component-render="panasonic-eeufr0j102b-1000uf"]')).toHaveLength(15)
    // One main fuse per supply zone, each with a rating and a trunk gauge.
    const mainFuses = Array.from(diagram?.querySelectorAll('[data-main-fuse]') ?? [])
    expect(mainFuses).toHaveLength(diagram?.querySelectorAll('[data-power-zone]').length ?? -1)
    expect(mainFuses.every((fuse) => Number(fuse.getAttribute('data-main-fuse')) > 0
      && Number(fuse.getAttribute('data-trunk-awg')) > 0)).toBe(true)
    const laneCoordinates = (polarity: 'fused-positive' | 'ground') => Array.from(
      diagram?.querySelectorAll(`[data-wire$="-${polarity}"]`) ?? [],
      (wire) => wire.getAttribute('d')?.match(/(\d+)(?: [\d.]+)?V\d+(?:\.\d+)?H\d+$/)?.[1],
    ).filter((coordinate): coordinate is string => coordinate != null)
    const positiveLanes = laneCoordinates('fused-positive')
    const groundLanes = laneCoordinates('ground')
    expect(new Set(positiveLanes).size).toBe(15)
    expect(new Set(groundLanes).size).toBe(15)
    expect(positiveLanes.some((lane) => groundLanes.includes(lane))).toBe(false)
    const finalGround = Number(diagram?.querySelector('[data-terminal="output:out-5:feed-3-led-ground"]')?.getAttribute('cy'))
    expect(finalGround).toBeLessThan(Number(diagram?.getAttribute('height')))
  })

  it('allocates four real level-shifter channels before adding a second chip', () => {
    useGraphStore.setState({
      nodes: [4, 5, 6, 7, 8].map((pin, index) => matrixNode(pin, 4, 4, `out-${index + 1}`)) as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    for (const terminal of [
      'level-shifter-1-a1', 'level-shifter-1-y1', 'level-shifter-1-oe1',
      'level-shifter-1-a4', 'level-shifter-1-y4', 'level-shifter-1-oe4',
      'level-shifter-2-a1', 'level-shifter-2-y1', 'level-shifter-2-oe1',
    ]) {
      expect(diagram?.querySelector(`[data-terminal="${terminal}"]`), terminal).toBeTruthy()
    }
    expect(diagram?.querySelector('[data-wire="level-shifter-1-oe-4"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-wire="level-shifter-2-oe-1"]')).toBeTruthy()
    expect(diagram?.querySelectorAll('[data-component-render="sn74ahct125n-dip14"]')).toHaveLength(2)

    const expectedChannels = [
      { a: [465, 342], y: [465, 367], oe: [465, 317] },
      { a: [465, 417], y: [465, 442], oe: [465, 392] },
      { a: [577, 442], y: [577, 467], oe: [577, 417] },
      { a: [577, 367], y: [577, 392], oe: [577, 342] },
    ] as const
    expectedChannels.forEach((points, channelIndex) => {
      const outputId = `output:out-${channelIndex + 1}`
      expect(diagram?.querySelector(`[data-wire="${outputId}-level-shifter-input"]`)?.getAttribute('d')).toMatch(new RegExp(`H${points.a[0]}$`))
      expect(diagram?.querySelector(`[data-wire="${outputId}-conditioned-data"]`)?.getAttribute('d')).toMatch(new RegExp(`^M${points.y[0]} ${points.y[1]}`))
      // Each /OE tie is a stub on its own pin's side, not a run to the ground bus.
      const oeStub = diagram?.querySelector(`[data-net-stub-for="level-shifter-1-oe-${channelIndex + 1}"]`)
      expect(oeStub?.getAttribute('data-net-stub-x')).toBe(String(points.oe[0]))
      expect(oeStub?.getAttribute('data-net-stub-y')).toBe(String(points.oe[1]))
      expect(oeStub?.getAttribute('data-net-stub-direction')).toBe(points.oe[0] === 465 ? 'left' : 'right')
    })
  })

  it('draws one 0.1 µF bypass capacitor per shifter chip, under the chip and across +5V and GND', () => {
    useGraphStore.setState({
      nodes: [4, 5, 6, 7, 8].map((pin, index) => matrixNode(pin, 4, 4, `out-${index + 1}`)) as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const bypasses = Array.from(diagram?.querySelectorAll('[data-level-shifter-bypass]') ?? [])
    expect(bypasses.map((bypass) => bypass.getAttribute('data-level-shifter-bypass'))).toEqual(['1', '2'])
    bypasses.forEach((bypass, chipIndex) => {
      const chip = chipIndex + 1
      expect(bypass.querySelectorAll('[data-bypass-plate]')).toHaveLength(2)
      expect(bypass.querySelector(`[data-net-stub-for="level-shifter-${chip}-bypass-vcc"]`)?.getAttribute('data-net-stub')).toBe('v5')
      expect(bypass.querySelector(`[data-net-stub-for="level-shifter-${chip}-bypass-ground"]`)?.getAttribute('data-net-stub')).toBe('gnd')
      expect(bypass.textContent).toContain('0.1 µF')
      expect(bypass.querySelector('title')?.textContent).toContain('pins 14 VCC and 7 GND')
      // Between the chip's two pin columns (465 and 577) and below its last
      // pin row, above the first detour lane that wraps under the chip.
      const plate = bypass.querySelector('[data-bypass-plate]')!
      const y = Number(plate.getAttribute('y1'))
      const ground = Number(diagram?.querySelector(`[data-net-stub-for="level-shifter-${chip}-ground"]`)?.getAttribute('data-net-stub-y'))
      expect(Number(plate.getAttribute('x1'))).toBeGreaterThan(465)
      expect(Number(plate.getAttribute('x1'))).toBeLessThan(577)
      expect(y).toBeGreaterThan(ground + 20)
    })

    // A print copies the same sheet, so every chip's bypass prints too.
    fireEvent(window, new Event('beforeprint'))
    const printed = Array.from(document.body.querySelectorAll('[data-build-print-document] [data-level-shifter-bypass]'))
    expect(new Set(printed.map((bypass) => bypass.getAttribute('data-level-shifter-bypass')))).toEqual(new Set(['1', '2']))
    fireEvent(window, new Event('afterprint'))
  })

  it('gives each lane of a split LED output its own resistor and shifter channel on the sheet', () => {
    useGraphStore.setState({
      nodes: [matrixNode(4, 16, 20, 'out', { form: 'matrix', dataLanes: 5, lanePins: [5, 6, 7, 15] })] as never[],
    })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    expect(diagram?.querySelectorAll('[data-data-resistor-for]')).toHaveLength(5)
    expect(diagram?.querySelectorAll('[data-component-render="sn74ahct125n-dip14"]')).toHaveLength(2)
    expect(diagram?.querySelector('[data-wire="output:out:lane5-level-shifter-input"]')?.getAttribute('d')).toMatch(/H465$/)
    expect(diagram?.querySelectorAll('[data-level-shifter-bypass]')).toHaveLength(2)
  })

  it('supports zoom and isolation without changing generated wiring data', () => {
    selectDevKit()
    const { container, getByRole, getByText, queryByText } = render(<BuildDiagramWorkspace />)
    const viewport = container.querySelector('[data-pan-surface="true"]')?.parentElement?.parentElement
    const canvas = container.querySelector('[data-pan-surface="true"]')
    expect(viewport).toBeTruthy()
    expect(canvas).toBeTruthy()
    const viewportElement = viewport as HTMLElement
    expect(getByRole('heading', { name: 'Wiring Diagram' })).toBeTruthy()
    expect(queryByText('Back to Graph')).toBeNull()
    expect(queryByText('Visible')).toBeNull()
    expect(queryByText('Graph hardware in, complete recommended wiring out.')).toBeNull()

    Object.defineProperties(viewport, {
      clientLeft: { configurable: true, value: 2 },
      clientTop: { configurable: true, value: 2 },
    })
    Object.defineProperties(canvas, {
      offsetLeft: { configurable: true, value: 18 },
      offsetTop: { configurable: true, value: 18 },
    })
    vi.spyOn(viewport as Element, 'getBoundingClientRect').mockReturnValue({
      bottom: 600,
      height: 600,
      left: 0,
      right: 800,
      top: 0,
      width: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    viewportElement.setPointerCapture = vi.fn()
    viewportElement.hasPointerCapture = vi.fn(() => true)
    viewportElement.releasePointerCapture = vi.fn()
    const passiveSheetLabel = container.querySelector('svg[data-build-export="current-view"] text')
    expect(passiveSheetLabel).toBeTruthy()
    // SVG labels and other passive artwork are part of the draggable sheet;
    // the old exact-target marker check silently rejected this gesture.
    fireEvent.pointerDown(passiveSheetLabel as Element, { button: 0, pointerId: 7, clientX: 120, clientY: 130 })
    fireEvent.pointerMove(viewportElement, { pointerId: 7, clientX: 150, clientY: 170 })
    expect(canvas?.getAttribute('style')).toContain('translate(30px, 40px)')
    fireEvent.pointerUp(viewportElement, { pointerId: 7 })
    fireEvent.click(getByText('Reset view'))
    expect(canvas?.getAttribute('style')).toContain('translate(0px, 0px)')

    // A selectable hardware group keeps its click gesture rather than
    // unexpectedly beginning a viewport pan.
    fireEvent.pointerDown(getByRole('button', { name: /Select .*DevKit/i }), { button: 0, pointerId: 8, clientX: 120, clientY: 130 })
    fireEvent.pointerMove(viewportElement, { pointerId: 8, clientX: 150, clientY: 170 })
    expect(canvas?.getAttribute('style')).toContain('translate(0px, 0px)')

    fireEvent.wheel(viewport as Element, { deltaY: -100, clientX: 102, clientY: 102 })
    expect(getByText('Zoom 115%')).toBeTruthy()
    expect(canvas?.getAttribute('style')).toContain('translate(-12.3px, -12.3px) scale(1.15)')
    fireEvent.wheel(viewport as Element, { deltaY: 100, clientX: 102, clientY: 102 })
    expect(getByText('Zoom 100%')).toBeTruthy()
    expect(canvas?.getAttribute('style')).toContain('translate(0px, 0px) scale(1)')

    fireEvent.click(getByText('Zoom in'))
    expect(getByText('Zoom 115%')).toBeTruthy()
    fireEvent.click(getByText('Reset view'))
    expect(getByText('Zoom 100%')).toBeTruthy()

    fireEvent.click(getByRole('button', { name: 'Isolate LED Matrix' }))
    expect(getByRole('button', { name: 'Show all hardware around LED Matrix' })).toBeTruthy()
  })

  it('uses a four-by-four LED preview and labels the recommended PSU power', () => {
    const second = matrixNode(12, 16, 16, 'out-2')
    useGraphStore.setState({ nodes: [matrixNode(), second] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const previews = diagram?.querySelectorAll('[data-led-preview="4x4"]') ?? []
    expect(previews).toHaveLength(2)
    expect(previews[0]?.querySelectorAll('rect')).toHaveLength(16)
    expect(diagram?.querySelector('[data-output-card="output:out"] > rect')?.getAttribute('width')).toBe('184')
    expect(diagram?.textContent).toContain('RECOMMENDED POWER SUPPLY5 V · 40A · 200 W')
  })

  it('rings LED 0 in the matrix start corner and draws the first run from it', () => {
    const plain = matrixNode(14, 16, 16, 'out')
    const chosen = matrixNode(12, 16, 8, 'out-2', { serpentine: true, startCorner: 'bottom-left', firstRun: 'vertical' })
    useGraphStore.setState({ nodes: [plain, chosen] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const first = diagram?.querySelector('[data-output-card="output:out"] [data-matrix-data-in]')
    expect(first?.getAttribute('data-matrix-data-in')).toBe('top-left')
    expect(first?.getAttribute('data-matrix-first-run')).toBe('horizontal')
    // Every run the same way: four separate strokes, not one zig-zag.
    expect(first?.querySelectorAll('[data-matrix-run]')).toHaveLength(4)

    const second = diagram?.querySelector('[data-output-card="output:out-2"] [data-matrix-data-in]')
    expect(second?.getAttribute('data-matrix-data-in')).toBe('bottom-left')
    expect(second?.getAttribute('data-matrix-first-run')).toBe('vertical')
    expect(second?.querySelector('title')?.textContent).toBe('LED 0 · data in at the bottom-left corner, first run going up')
    expect(second?.querySelectorAll('[data-matrix-run]')).toHaveLength(1)
    // The ring sits on the sample grid's bottom-left LED and the arrow rises
    // from it, in the picture's own coordinates.
    const ring = second?.querySelector('circle')
    const arrow = second?.querySelector('line')
    const pixels = second?.parentElement?.querySelector('[data-led-preview="4x4"]')
    const cells = Array.from(pixels?.querySelectorAll(':scope > g') ?? [])
      .map((cell) => /translate\(([^ ]+) ([^)]+)\)/.exec(cell.getAttribute('transform') ?? '')!.slice(1).map(Number))
    const left = Math.min(...cells.map(([cx]) => cx))
    const bottom = Math.max(...cells.map(([, cy]) => cy))
    expect(Number(ring?.getAttribute('cx'))).toBeGreaterThan(left)
    expect(Number(ring?.getAttribute('cx'))).toBeLessThan(left + 32)
    expect(Number(ring?.getAttribute('cy'))).toBeGreaterThan(bottom)
    expect(arrow?.getAttribute('x1')).toBe(arrow?.getAttribute('x2'))
    expect(Number(arrow?.getAttribute('y2'))).toBeLessThan(Number(arrow?.getAttribute('y1')))
  })

  it('leaves the data-in marker off strings and HUB75 panels', () => {
    const strip = matrixNode(14, 1, 16, 'strip', { form: 'strip', ledCount: 16, startCorner: 'bottom-right' })
    useGraphStore.setState({ nodes: [strip] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    expect(container.querySelector('[data-matrix-data-in]')).toBeNull()
  })

  it('draws LED strings and both VU rails as single four-LED rows', () => {
    const strip = matrixNode(14, 1, 16, 'strip', { form: 'strip', ledCount: 16 })
    useGraphStore.setState({ nodes: [strip, stereoVuMeterNode()] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')
    const rows = diagram?.querySelectorAll('[data-led-preview="single-row"]') ?? []

    expect(rows).toHaveLength(3)
    for (const row of rows) {
      expect(row.querySelectorAll(':scope > g')).toHaveLength(4)
      expect(new Set(Array.from(row.querySelectorAll(':scope > g')).map((led) => /translate\([^ ]+ ([^)]+)\)/.exec(led.getAttribute('transform') ?? '')?.[1])).size).toBe(1)
      const backgrounds = row.closest('[data-output-card]')?.querySelectorAll(':scope > rect') ?? []
      expect(backgrounds[0]?.getAttribute('height')).toBe('96')
      expect(backgrounds[1]?.getAttribute('height')).toBe('48')
    }
    expect(diagram?.querySelector('[data-led-preview="4x4"]')).toBeNull()
  })

  it('keeps long power labels, the shared-net callout, and the legend inside the sheet', () => {
    useGraphStore.setState({ nodes: [stereoVuMeterNode()] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)
    const diagram = container.querySelector('svg[data-build-export="current-view"]')

    const feedLabels = Array.from(diagram?.querySelectorAll('[data-power-feed-label]') ?? [])
    expect(feedLabels.length).toBeGreaterThanOrEqual(2)
    for (const label of feedLabels) {
      expect(Number(label.getAttribute('x')) + Number(label.getAttribute('textLength'))).toBeLessThanOrEqual(1092)
      expect(label.getAttribute('lengthAdjust')).toBe('spacingAndGlyphs')
    }

    const calloutLines = Array.from(diagram?.querySelectorAll('[data-common-net-callout] tspan') ?? [])
    expect(calloutLines).toHaveLength(3)
    expect(calloutLines.every((line) => (line.textContent?.length ?? 0) <= 92)).toBe(true)
    expect(diagram?.querySelector('g[transform^="translate(620 "]')?.textContent).toContain('SHARED NET — SEE CALLOUT')
  })

  it('preserves explicit complete-build and current-view export scope', () => {
    selectDevKit()
    const { getByText } = render(<BuildDiagramWorkspace />)

    expect(getByText('Complete build is selected. Exports will include every configured hardware item by default.')).toBeTruthy()
    fireEvent.click(getByText('Current view'))
    expect(useGraphStore.getState().buildProfile?.exportMode).toBe('current-view')
    expect(getByText('Current view is selected. Exports will follow the hardware currently visible under the eye/filter/isolation state and the All section.')).toBeTruthy()
  })

  it('shows battery window, energy, fuse and converter zones in the sidebar', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 4, parallel: 5 }),
      batteryNode('bms', 'BatteryModule', { partId: 'hx-4s-f30a-bms-balance' }),
      batteryNode('charger', 'BatteryModule', { partId: 'ip2368-100w-bidirectional-charger' }),
      batteryNode('buck', 'PowerConverter', { partId: 'dgxby-20a-5v-buck-converter' }),
      matrixNode(14, 16, 16),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)

    expect(view.getByText(/20 × Samsung INR18650-35E Li-ion cell/)).toBeTruthy()
    expect(view.getByText(/Source window: 10.2 V minimum, 16.8 V full, 17 V ceiling/)).toBeTruthy()
    expect(view.getByText(/Rated pack: 14.4 V · 16.75 Ah · 241.2 Wh/)).toBeTruthy()
    expect(view.getByText(/Main fuse:/)).toBeTruthy()
    expect(view.getByText(/Converter 1: DGXBY/)).toBeTruthy()
    const diagram = view.container.querySelector('svg[data-build-export="current-view"]')
    expect(diagram?.querySelector('[data-battery-assembly="true"]')).toBeTruthy()
    // Board names are longer than a box, so each wraps rather than run into its neighbour.
    const titles = Array.from(diagram?.querySelectorAll('[data-battery-module-title]') ?? [])
      .map((title) => Array.from(title.querySelectorAll('tspan')).map((line) => line.textContent))
    expect(titles).toEqual([
      ['HX-4S-F30A 4S 30 A', 'BMS with balancing'],
      ['IP2368 100 W', 'bidirectional 4S charger'],
    ])
    expect(diagram?.querySelectorAll('[data-battery-tap]')).toHaveLength(5)
    expect(diagram?.querySelector('[data-battery-main-fuse]')).toBeTruthy()
    expect(diagram?.querySelector('[data-battery-terminal="hx-4s-f30a-bms-balance:B-"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-battery-terminal="hx-4s-f30a-bms-balance:P-"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-net-stub="vbat"]')).toBeTruthy()
    const cells = Array.from(diagram?.querySelectorAll('[data-battery-cell]') ?? [])
    expect(cells).toHaveLength(20)
    expect(cells.every((cell) => cell.getAttribute('data-battery-cell-polarity') === 'negative-left-positive-right')).toBe(true)
    expect(cells.every((cell) => cell.getAttribute('transform')?.includes('scale(-1 1)'))).toBe(true)
  })

  it('draws battery-only power and keeps it off the Controls sheet', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      inputNode('button', 'ButtonBank', { buttons: singleButtonRow(4) }),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 4, parallel: 2 }),
      batteryNode('bms', 'BatteryModule', { partId: 'hx-4s-f30a-bms-balance' }),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)
    const diagram = () => view.container.querySelector('svg[data-build-export="current-view"]')
    expect(diagram()?.querySelector('[data-battery-assembly="true"]')).toBeTruthy()
    expect(diagram()?.querySelector('[data-net-stub="vbat"]')).toBeTruthy()

    fireEvent.click(view.getByRole('tab', { name: 'Controls' }))
    expect(diagram()?.querySelector('[data-battery-assembly="true"]')).toBeNull()
    fireEvent.click(view.getByRole('tab', { name: 'Power' }))
    expect(diagram()?.querySelector('[data-battery-assembly="true"]')).toBeTruthy()
  })

  it('draws reference battery board terminals and a battery print page', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 1, parallel: 1 }),
      batteryNode('power-bank', 'BatteryModule', { partId: 'ip5305t-1s-power-module' }),
      matrixNode(14, 10, 1),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)
    const diagram = view.container.querySelector('svg[data-build-export="current-view"]')
    expect(diagram?.querySelectorAll('[data-battery-tap]')).toHaveLength(2)
    expect(diagram?.querySelector('[data-battery-terminal="ip5305t-1s-power-module:+BAT"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-net-stub-for^="battery-output-positive"]')).toBeTruthy()
    expect(diagram?.querySelectorAll('[data-component-render="ip5305t-1s-power-module"]')).toHaveLength(1)
    expect(diagram?.querySelector('[data-integrated-pack-output="ip5305t-1s-power-module"] [data-net-stub="v5"]')?.textContent).toBe('5V+')
    expect(diagram?.querySelector('[data-battery-wire^="charger-positive"]')).toBeNull()

    fireEvent(window, new Event('beforeprint'))
    const printDocument = document.body.querySelector('[data-build-print-document]')
    expect(Array.from(printDocument?.querySelectorAll('header strong') ?? []).map((node) => node.textContent)).toContain('Power — battery')
    expect(printDocument?.querySelector('[data-battery-assembly="true"]')).toBeTruthy()
    fireEvent(window, new Event('afterprint'))
  })

  it('draws the 32x32 active-balance BMS and two converter zones', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 4, parallel: 10 }),
      batteryNode('bms', 'BatteryModule', { partId: 'bm3451-4s-60a-active-balance-bms' }),
      batteryNode('charger', 'BatteryModule', { partId: 'ip2368-100w-bidirectional-charger' }),
      batteryNode('buck', 'PowerConverter', { partId: 'rcnun-60a-5v-buck-converter' }),
      matrixNode(14, 32, 32),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)
    const diagram = view.container.querySelector('svg[data-build-export="current-view"]')
    expect(diagram?.querySelectorAll('[data-battery-tap]')).toHaveLength(5)
    expect(diagram?.querySelectorAll('[data-battery-junction]')).toHaveLength(5)
    expect(diagram?.querySelector('[data-battery-terminal="bm3451-4s-60a-active-balance-bms:P-"]')).toBeTruthy()
    const bPlus = diagram?.querySelector('[data-battery-terminal="bm3451-4s-60a-active-balance-bms:B+"] circle')
    const pPlus = diagram?.querySelector('[data-battery-terminal="bm3451-4s-60a-active-balance-bms:P+"] circle')
    expect(diagram?.querySelector('[data-battery-wire="cell-positive"]')?.getAttribute('d'))
      .toContain(`H${bPlus?.getAttribute('cx')}V${bPlus?.getAttribute('cy')}`)
    expect(diagram?.querySelector('[data-battery-wire="main-positive"]')?.getAttribute('d'))
      .toMatch(new RegExp(`^M${pPlus?.getAttribute('cx')} `))
    expect(diagram?.querySelector('[data-battery-sense="B+"]')).toBeNull()
    expect(diagram?.querySelector('[data-battery-sense="B-"]')).toBeNull()
    expect(diagram?.querySelector('[data-battery-charger-fuse="ip2368-100w-bidirectional-charger"] text')?.textContent).toBe('10A')
    const zones = Array.from(diagram?.querySelectorAll('[data-power-zone]') ?? [])
    expect(zones).toHaveLength(2)
    for (const zone of zones) {
      const positiveX = Number(zone.querySelector('[data-terminal$="-positive"]')?.getAttribute('cx'))
      const groundX = Number(zone.querySelector('[data-terminal$="-ground"]')?.getAttribute('cx'))
      expect(positiveX).toBeLessThan(groundX)
      expect(positiveX).toBeCloseTo(111.249, 3)
      expect(groundX).toBeCloseTo(125.517, 3)
      const positiveY = Number(zone.querySelector('[data-terminal$="-positive"]')?.getAttribute('cy'))
      expect(positiveY)
        .toBeCloseTo(Number(zone.querySelector('image[data-component-render="rcnun-60a-5v-buck-converter"]')?.getAttribute('y')) + 157.923, 3)
      expect(zone.querySelector('[data-wire-role="main-psu-positive"]')?.getAttribute('d'))
        .toContain(`M${positiveX} ${positiveY}V${positiveY + 24}H212`)
      expect(Number(zone.querySelector('[data-main-fuse-label]')?.getAttribute('y'))).toBe(82)
      expect(zone.querySelector('[data-converter-terminal-labels]')?.textContent).toBe('IN+IN-OUT+OUT-')
      const batteryPositive = zone.querySelector('[data-net-stub-for$="-battery-input"]')
      const batteryNegative = zone.querySelector('[data-net-stub-for$="-battery-negative-input"]')
      expect(batteryPositive?.textContent).toBe('+BATT')
      expect(batteryNegative?.textContent).toBe('P− / GND')
      expect(Number(batteryPositive?.querySelector('text')?.getAttribute('x'))).toBeGreaterThanOrEqual(24)
      expect(Number(batteryNegative?.querySelector('text')?.getAttribute('x'))).toBeGreaterThanOrEqual(24)
    }
  })

  it('draws a separate balancer end taps and keeps a third board inside the assembly frame', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 4, parallel: 5 }),
      batteryNode('bms', 'BatteryModule', { partId: '4s-15a-enhanced-bms' }),
      batteryNode('balance', 'BatteryModule', { partId: '4s-5a-active-balancer' }),
      batteryNode('charger', 'BatteryModule', { partId: 'ip2368-100w-bidirectional-charger' }),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)
    const diagram = view.container.querySelector('svg[data-build-export="current-view"]')
    const balancer = diagram?.querySelector('[data-battery-module="4s-5a-active-balancer"]')
    expect(balancer?.querySelector('[data-battery-sense="B-"]')).toBeTruthy()
    expect(balancer?.querySelector('[data-battery-sense="B+"]')).toBeTruthy()
    expect(diagram?.querySelector('[data-battery-module="4s-15a-enhanced-bms"] [data-battery-sense="B-"]')).toBeNull()
    expect(diagram?.querySelector('[data-battery-module="4s-15a-enhanced-bms"] [data-battery-sense="B+"]')).toBeNull()
    const frame = diagram?.querySelector('[data-battery-assembly="true"] > rect')
    const frameBottom = Number(frame?.getAttribute('y')) + Number(frame?.getAttribute('height'))
    const captions = Array.from(diagram?.querySelectorAll('[data-battery-terminal] text') ?? [])
    expect(captions.length).toBeGreaterThan(0)
    for (const caption of captions) {
      expect(Number(caption.getAttribute('y'))).toBeLessThanOrEqual(frameBottom)
    }
  })

  it('lands the TP4056 fuse on OUT+ and leaves the cell pads off the charge bus', () => {
    useGraphStore.setState({ nodes: [
      boardNode('espressif-esp32-s3-devkitc-1'),
      batteryNode('pack', 'BatteryPack', { partId: 'samsung-inr18650-35e', series: 1, parallel: 1 }),
      batteryNode('protect', 'BatteryModule', { partId: 'tp4056-usbc-charge-protect-module' }),
    ] as never[] })
    selectDevKit()
    const view = render(<BuildDiagramWorkspace />)
    const diagram = view.container.querySelector('svg[data-build-export="current-view"]')
    const outPlus = diagram?.querySelector('[data-battery-terminal="tp4056-usbc-charge-protect-module:OUT+"] circle')
    const outMinus = diagram?.querySelector('[data-battery-terminal="tp4056-usbc-charge-protect-module:OUT-"] circle')
    expect(diagram?.querySelector('[data-battery-wire="main-positive"]')?.getAttribute('d'))
      .toMatch(new RegExp(`^M${outPlus?.getAttribute('cx')} `))
    expect(diagram?.querySelector('[data-net-stub-for="battery-protected-negative"]')?.getAttribute('data-net-stub-x'))
      .toBe(outMinus?.getAttribute('cx'))
    expect(diagram?.querySelector('[data-battery-wire^="charger-positive"]')).toBeNull()
  })

  it('builds a paginated print document only while printing, with power on its own pages', () => {
    useGraphStore.setState({ nodes: [matrixNode(14, 64, 64), microphoneNode()] as never[] })
    selectDevKit()
    const { container } = render(<BuildDiagramWorkspace />)

    // Several full copies of the sheet: built for the print, not kept mounted,
    // and portalled onto the body so the clipped workspace cannot crop them.
    expect(document.body.querySelector('[data-build-print-document]')).toBeNull()
    fireEvent(window, new Event('beforeprint'))

    const printDocument = document.body.querySelector('[data-build-print-document]')
    expect(printDocument?.parentElement).toBe(document.body)
    expect(printDocument).toBeTruthy()
    const pageTitles = Array.from(printDocument?.querySelectorAll('header strong') ?? [])
      .map((heading) => heading.textContent)
    const supplyCount = container.querySelectorAll('svg[data-build-export="current-view"] [data-power-zone]').length
    expect(supplyCount).toBeGreaterThan(1)
    expect(pageTitles).toEqual([
      'Build reference',
      'Signal wiring',
      ...Array.from({ length: supplyCount }, (_, index) => `Power — PSU zone ${index + 1} of ${supplyCount}`),
      'Connection schedule',
      'Parts list',
    ])
    // Printed pages get separated, so every one carries the safety line and
    // the cover carries the full notice.
    const footers = Array.from(printDocument?.querySelectorAll('footer') ?? [])
    expect(footers).toHaveLength(pageTitles.length)
    for (const footer of footers) expect(footer.textContent).toContain('Mains wiring can kill')
    expect(printDocument?.querySelector('section[aria-label="Safety"]')?.textContent).toContain('qualified person')

    // Each power page crops to exactly the band its own zone is drawn in, and
    // the bands tile: a printed zone is whole and no band prints twice.
    const printSheets = Array.from(printDocument?.querySelectorAll('svg[data-build-export]') ?? [])
    const wiring = printSheets[0]
    expect(wiring.querySelector('[data-power-zone]')).toBeNull()
    expect(wiring.querySelector('[data-component-render="sn74ahct125n-dip14"]')).toBeTruthy()
    const crops = printSheets.slice(1).map((sheet, index) => {
      const [x, y, width, height] = (sheet.getAttribute('viewBox') ?? '').split(' ').map(Number)
      expect([x, width]).toEqual([0, 1120])
      expect(sheet.querySelectorAll('[data-power-zone]')).toHaveLength(supplyCount)
      const zone = sheet.querySelectorAll('[data-power-zone]')[index]
      expect(Number(zone.getAttribute('data-power-zone-y'))).toBe(y)
      return { y, height }
    })
    expect(crops).toHaveLength(supplyCount)
    expect(crops[1].y).toBe(crops[0].y + crops[0].height)

    // The page letterboxes a cropped sheet and an SVG clips only at its
    // viewport, so each crop clips its own drawing to the band: otherwise the
    // shared-net callout above the first zone printed at the top of its page.
    for (const sheet of printSheets.slice(1)) {
      const [x, y, width, height] = (sheet.getAttribute('viewBox') ?? '').split(' ')
      const clipRef = sheet.querySelector(':scope > g[clip-path]')?.getAttribute('clip-path')
      const clip = sheet.querySelector(`clipPath#${clipRef?.match(/^url\(#(.+)\)$/)?.[1]} rect`)
      expect([clip?.getAttribute('x'), clip?.getAttribute('y'), clip?.getAttribute('width'), clip?.getAttribute('height')])
        .toEqual([x, y, width, height])
      expect(sheet.querySelector('[data-common-net-callout]')?.closest('g[clip-path]')).toBeTruthy()
    }
    expect(wiring.querySelector('clipPath')).toBeNull()

    // Every filter a sheet uses is that sheet's own. With one shared id the
    // print copies resolved it to the on-screen sheet, which print hides, and
    // the level shifter, resistor, USB badge and PSU vanished from paper.
    const screenSheet = container.querySelector('svg[data-build-export="current-view"]')
    const allSheets = [screenSheet, ...printSheets].filter((sheet): sheet is Element => !!sheet)
    const ids = allSheets.flatMap((sheet) => Array.from(sheet.querySelectorAll('[id]')).map((node) => node.id))
    expect(new Set(ids).size).toBe(ids.length)
    for (const sheet of allSheets) {
      const filtered = Array.from(sheet.querySelectorAll('[filter]'))
      expect(filtered.length).toBeGreaterThan(0)
      for (const node of filtered) {
        const id = node.getAttribute('filter')?.match(/^url\(#(.+)\)$/)?.[1]
        expect(id && sheet.querySelector(`filter[id="${id}"]`)).toBeTruthy()
      }
    }

    // The schedules a builder ticks off print too; before this they were CSV-only.
    const tables = printDocument?.querySelectorAll('table') ?? []
    expect(tables).toHaveLength(2)
    expect(tables[0].querySelectorAll('tbody tr').length).toBeGreaterThan(0)
    expect(tables[1].textContent).toContain('74AHCT125 level shifter')

    fireEvent(window, new Event('afterprint'))
    expect(document.body.querySelector('[data-build-print-document]')).toBeNull()
  })
})

/*
 * Several boards: one diagram per board, drawn from the active board's
 * partition and chosen with the same selector strip as the Hardware pane.
 * See docs/design/multi-board.md.
 */
describe('BuildDiagramWorkspace with several boards', () => {
  const DEVKIT = 'espressif-esp32-s3-devkitc-1'

  beforeEach(() => {
    useGraphStore.setState({
      nodes: [
        boardNode(DEVKIT),
        { ...boardNode(DEVKIT), id: 'board-2' },
        matrixNode(14, 16, 16, 'out'),
        matrixNode(15, 30, 1, 'out-2', { form: 'strip', boardId: 'board-2' }),
      ] as never[],
      edges: [],
      buildProfile: undefined,
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build', activeBoardId: 'board-root' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })
  })

  afterEach(() => {
    useUiStore.setState({ activeBoardId: 'board-root' })
  })

  it('draws no selector with one board', () => {
    useGraphStore.setState({ nodes: [boardNode(DEVKIT), matrixNode()] as never[] })
    const { queryByRole } = render(<BuildDiagramWorkspace />)
    expect(queryByRole('tablist', { name: 'Boards' })).toBeNull()
  })

  it("draws the active board's hardware and switches with the selector", () => {
    const { getByRole, getAllByText, queryByText } = render(<BuildDiagramWorkspace />)

    expect(getByRole('tab', { name: /^Board 1/ }).getAttribute('aria-selected')).toBe('true')
    expect(getAllByText('LED Matrix').length).toBeGreaterThan(0)
    expect(queryByText('LED String')).toBeNull()

    fireEvent.click(getByRole('tab', { name: /^Board 2/ }))

    expect(useUiStore.getState().activeBoardId).toBe('board-2')
    expect(getByRole('tab', { name: /^Board 2/ }).getAttribute('aria-selected')).toBe('true')
    expect(getAllByText('LED String').length).toBeGreaterThan(0)
    expect(queryByText('LED Matrix')).toBeNull()
  })

  it('names the board on the printed sheets', () => {
    useUiStore.setState({ activeBoardId: 'board-2' })
    render(<BuildDiagramWorkspace />)

    fireEvent(window, new Event('beforeprint'))
    const sheet = document.body.querySelector('[data-build-print-document]')
    expect(sheet?.textContent).toContain('Board 2')
    fireEvent(window, new Event('afterprint'))
  })
})

describe('BuildDiagramWorkspace — safety notice', () => {
  beforeEach(() => {
    localStorage.clear()
    useGraphStore.setState({
      nodes: [boardNode(), matrixNode()] as never[],
      edges: [],
      buildProfile: undefined,
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build', appDialog: null })
  })

  it('asks once per machine, and a yes keeps the diagram open', async () => {
    const first = render(<BuildDiagramWorkspace />)
    expect(useUiStore.getState().appDialog?.title).toBe('Before you build')
    expect(useUiStore.getState().appDialog?.message).toContain('qualified person')
    await act(async () => useUiStore.getState().resolveAppDialog(true))
    expect(useUiStore.getState().workspaceMode).toBe('build')
    first.unmount()

    render(<BuildDiagramWorkspace />)
    expect(useUiStore.getState().appDialog).toBeNull()
  })

  it('leaves Build Diagram when the notice is declined, and asks again next time', async () => {
    const first = render(<BuildDiagramWorkspace />)
    await act(async () => useUiStore.getState().resolveAppDialog(false))
    expect(useUiStore.getState().workspaceMode).toBe('graph')
    first.unmount()

    useUiStore.setState({ workspaceMode: 'build' })
    render(<BuildDiagramWorkspace />)
    expect(useUiStore.getState().appDialog?.title).toBe('Before you build')
  })

  it('keeps a safety reminder in the panel after the notice is accepted', async () => {
    const { getByRole } = render(<BuildDiagramWorkspace />)
    await act(async () => useUiStore.getState().resolveAppDialog(true))
    expect(getByRole('note', { name: 'Safety' }).textContent).toContain('qualified person')
  })
})

describe('BuildDiagramWorkspace focus and power figures', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const open = (nodes: unknown[]) => {
    useGraphStore.setState({
      nodes: nodes as never[],
      edges: [],
      buildProfile: undefined,
      graphData: {},
      graphs: { root: { id: 'root', name: 'Main' } },
      activeGraphId: 'root',
    })
    useUiStore.setState({ workspaceMode: 'build' })
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3', selectedPort: 'COM7' })
    return render(<BuildDiagramWorkspace />)
  }

  it('Focus selected centres the card the sheet draws', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
    const view = open([boardNode('espressif-esp32-s3-devkitc-1'), matrixNode()])
    const root = view.container.querySelector('[data-build-export-root="current-view"]') as HTMLElement
    fireEvent.click(root.querySelector('[data-output-card="output:out"]')!.closest('[role="button"]')!)
    for (let i = 0; i < 4; i++) fireEvent.click(view.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(view.getByRole('button', { name: /Focus selected/ }))

    const [, panX, panY, zoom] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(root.style.transform)!.map(Number)
    const frameX = Number(root.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[0])
    const card = root.querySelector('[data-output-card="output:out"] rect')!
    const centre = (start: string, size: string) => Number(card.getAttribute(start)) + Number(card.getAttribute(size)) / 2
    expect((centre('x', 'width') - frameX) * zoom + panX).toBeCloseTo(450, 0)
    expect(centre('y', 'height') * zoom + panY).toBeCloseTo(350, 0)
  })

  it('gives a build on two LED rails its load rail by rail', () => {
    const view = open([
      boardNode('espressif-esp32-s3-devkitc-1'),
      matrixNode(14, 16, 16, 'five'),
      matrixNode(15, 60, 1, 'twelve', { form: 'strip', ledCount: 60, chipset: 'WS2815' }),
    ])
    const text = view.container.textContent!
    expect(text).toMatch(/15\.4 A @ 5 V \+ [\d.]+ (m?A) @ 12 V/)
    // Never the two rails' amps added up under one voltage.
    expect(text).not.toMatch(/full-white design load @/)
  })
})
