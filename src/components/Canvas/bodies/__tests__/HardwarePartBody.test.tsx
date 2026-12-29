import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import HardwarePartBody from '../HardwarePartBody'
import { CHANNEL_PICKER_FIELDS, PART_FIELDS } from '../../../../build/parts/partFields'
import { useGraphStore } from '../../../../state/graphStore'
import { NODE_LIBRARY } from '../../../../state/nodeLibrary'
import { isHardwareOnlyNodeType } from '../../../../build/hardware'
import { partOptionProperty } from '../../../../build/parts/partOptions'
import { PART_CATALOGUE, registerParts, resetRegisteredPartsForTests } from '../../../../build/parts/partCatalogue'
import { PART_MANIFEST_VERSION } from '../../../../build/parts/manifest/vocabulary'
import { useUploadStore } from '../../../../state/upload/uploadStore'

function setPart(nodeType: string) {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  useGraphStore.setState({
    nodes: [{
      id: 'part', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        label: definition.label, nodeType, category: definition.category,
        properties: { ...definition.defaultProperties }, inputs: [], outputs: [],
      },
    }] as never[],
    edges: [] as never[],
  })
}

describe('Powered by across boards', () => {
  const bench = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  })
  const load = (...nodes: ReturnType<typeof bench>[]) => useGraphStore.setState({
    nodes: [bench('board-root', 'Board'), bench('board-2', 'Board'), ...nodes], edges: [], graphData: {},
    graphs: { root: { id: 'root', name: 'Main', nodeCount: 0 } }, activeGraphId: 'root',
  } as never)
  const picker = () => render(<HardwarePartBody nodeId="out" nodeType="MatrixOutput" />)
    .queryByRole('combobox', { name: 'Powered by' }) as HTMLSelectElement | null

  it('asks for the only supply when it is on another board', () => {
    load(bench('psu', 'PowerSupply'), bench('out', 'MatrixOutput', { boardId: 'board-2' }))
    expect(picker()?.value).toBe('')
  })

  it('shows the board\'s own supply for an output that names none', () => {
    load(bench('far', 'PowerSupply'), bench('near', 'PowerSupply', { boardId: 'board-2' }),
      bench('out', 'MatrixOutput', { boardId: 'board-2' }))
    expect(picker()?.value).toBe('near')
  })
})

describe('HardwarePartBody', () => {
  beforeEach(() => { localStorage.clear() })

  it('reaches every setting a hardware-only part carries', () => {
    /*
     * These parts have no node body, so the generic property editor never runs
     * for them: a property missing from PART_FIELDS is not merely hidden, it is
     * unreachable. The SD card's output mode and volume were exactly that for
     * one commit — one of them board-validated — until it was noticed.
     */
    for (const definition of NODE_LIBRARY) {
      if (!isHardwareOnlyNodeType(definition.type)) continue
      // Board picks its profile through its own bespoke body.
      if (definition.type === 'Board') continue

      const chosenByDropdown = partOptionProperty(definition.type)
      const covered = new Set([
        ...(PART_FIELDS[definition.type] ?? []).map((field) => field.key),
        ...(CHANNEL_PICKER_FIELDS[definition.type] ?? []),
        ...(chosenByDropdown ? [chosenByDropdown] : []),
      ])
      for (const key of Object.keys(definition.defaultProperties ?? {})) {
        expect(covered.has(key), `${definition.type}.${key} has nowhere to be edited`).toBe(true)
      }
    }
  })

  /*
   * Volume is the decoder's, applied at the stage the board drives: the DAC.
   * A power amplifier has no field of its own (its one feed without a DAC,
   * the internal DAC, is refused), and the panel says where the setting lives.
   */
  it('never shows a power amplifier a volume, and names the DAC that has it', () => {
    setPart('PowerAmplifier')
    const alone = render(<HardwarePartBody nodeId="part" nodeType="PowerAmplifier" />)
    expect(alone.queryByLabelText('Max volume (0–21)')).toBeNull()
    alone.unmount()

    const dac = NODE_LIBRARY.find((entry) => entry.type === 'Amplifier')!
    useGraphStore.setState((state) => ({
      nodes: [...state.nodes, {
        id: 'dac', type: 'studioNode', position: { x: 0, y: 0 },
        data: {
          label: dac.label, nodeType: 'Amplifier', category: dac.category,
          properties: { ...dac.defaultProperties, model: 'pcm5102a-i2s-dac' }, inputs: [], outputs: [],
        },
      }] as never[],
    }))
    const fed = render(<HardwarePartBody nodeId="part" nodeType="PowerAmplifier" />)
    expect(fed.queryByLabelText('Max volume (0–21)')).toBeNull()
    expect(fed.getByText(/Max volume is set on the PCM5102A/)).toBeTruthy()
  })

  it('takes converter source voltage from the battery pack when one is present', () => {
    setPart('PowerConverter')
    const pack = NODE_LIBRARY.find((entry) => entry.type === 'BatteryPack')!
    useGraphStore.setState((state) => ({
      nodes: [...state.nodes, {
        id: 'pack', type: 'studioNode', position: { x: 0, y: 0 }, hidden: true,
        data: {
          label: pack.label, nodeType: pack.type, category: pack.category,
          properties: { ...pack.defaultProperties }, inputs: [], outputs: [],
        },
      }] as never[],
    }))

    const view = render(<HardwarePartBody nodeId="part" nodeType="PowerConverter" />)
    expect(view.queryByLabelText('Source V')).toBeNull()
    expect(view.getByText('Source: battery pack')).toBeTruthy()
  })

  it('lets a converter rated for either job choose what it feeds', () => {
    setPart('PowerConverter')
    // The LM2596 only powers the controller, so there is nothing to choose.
    const buck = render(<HardwarePartBody nodeId="part" nodeType="PowerConverter" />)
    expect(buck.queryByLabelText('Feeds')).toBeNull()
    buck.unmount()

    useGraphStore.getState().updateNodeProperty('part', 'partId', 'tps61023-1s-5v-boost-module')
    const boost = render(<HardwarePartBody nodeId="part" nodeType="PowerConverter" />)
    const feeds = boost.getByLabelText('Feeds') as HTMLSelectElement
    expect(feeds.value).toBe('LED rail')
    fireEvent.change(feeds, { target: { value: 'Controller' } })
    expect(useGraphStore.getState().nodes[0].data.properties.feeds).toBe('Controller')
  })

  it('lets a board that protects and charges be wired as a charger only', () => {
    setPart('BatteryModule')
    // A BMS has no charger to fall back to, so it offers no choice.
    const bms = render(<HardwarePartBody nodeId="part" nodeType="BatteryModule" />)
    expect(bms.queryByLabelText('Use')).toBeNull()
    bms.unmount()

    useGraphStore.getState().updateNodeProperty('part', 'partId', 'tp4056-usbc-charge-protect-module')
    const combined = render(<HardwarePartBody nodeId="part" nodeType="BatteryModule" />)
    const use = combined.getByLabelText('Use') as HTMLSelectElement
    expect(use.value).toBe('Protection and charging')
    fireEvent.change(use, { target: { value: 'Charging only' } })
    expect(useGraphStore.getState().nodes[0].data.properties.use).toBe('Charging only')
  })

  it('renders all four SD SPI assignments and no audio settings', () => {
    // Audio output is derived from the parts present, and volume belongs with
    // the output — so the card is left with the one thing it owns.
    setPart('SDCard')
    const { getByLabelText, queryByLabelText } = render(
      <HardwarePartBody nodeId="part" nodeType="SDCard" />,
    )
    const cs = getByLabelText('CS') as HTMLInputElement
    expect(cs).toBeTruthy()
    expect(getByLabelText('SCK')).toBeTruthy()
    expect(getByLabelText('MISO')).toBeTruthy()
    expect(getByLabelText('MOSI')).toBeTruthy()
    fireEvent.change(cs, { target: { value: '5' } })
    expect(useGraphStore.getState().nodes[0].data.properties.sdCsPin).toBe(5)
    expect(queryByLabelText('Audio out')).toBeNull()
    expect(queryByLabelText('Max volume (0–21)')).toBeNull()
  })

  it('renders the amplifier I2S pins and its volume', () => {
    setPart('Amplifier')
    const { getByLabelText, queryByText } = render(<HardwarePartBody nodeId="part" nodeType="Amplifier" />)
    expect(getByLabelText('BCLK')).toBeTruthy()
    expect(getByLabelText('LRC / WS')).toBeTruthy()
    expect(getByLabelText('DIN')).toBeTruthy()
    expect(getByLabelText('Max volume (0–21)')).toBeTruthy()
    expect(queryByText('Size')).toBeNull()
  })

  it('uses the square ST7789 module silkscreen names for its pin assignments', () => {
    setPart('TransportDisplay')
    const { getByLabelText, queryByLabelText } = render(
      <HardwarePartBody nodeId="part" nodeType="TransportDisplay" />,
    )

    expect(getByLabelText('SCL')).toBeTruthy()
    expect(getByLabelText('SDA')).toBeTruthy()
    expect(getByLabelText('RST')).toBeTruthy()
    expect(getByLabelText('BL')).toBeTruthy()
    expect(queryByLabelText('SCK')).toBeNull()
    expect(queryByLabelText('MOSI')).toBeNull()
    expect(queryByLabelText('RESET')).toBeNull()
    expect(queryByLabelText('BACKLIGHT')).toBeNull()
  })

  it('does not show an analog-only ADC2 caveat for a digital I2S pin', () => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    setPart('Amplifier')
    useGraphStore.setState({
      nodes: useGraphStore.getState().nodes.map((entry) => ({
        ...entry,
        data: {
          ...entry.data,
          properties: { ...entry.data.properties, i2sBclk: 17 },
        },
      })) as never[],
    })

    const { getByLabelText, queryByText } = render(
      <HardwarePartBody nodeId="part" nodeType="Amplifier" />,
    )
    const picker = getByLabelText('BCLK') as HTMLSelectElement
    expect(picker.selectedOptions[0].textContent).not.toContain('ADC2 shares hardware with Wi-Fi')
    expect(queryByText((text, element) =>
      element?.tagName === 'SPAN' && text.includes('ADC2 shares hardware with Wi-Fi'))).toBeNull()
  })

  it('does not repeat a selected pin note below its dropdown', () => {
    useUploadStore.setState({ selectedFqbn: 'esp32:esp32:esp32s3' })
    setPart('MicInput')

    const { getByLabelText, queryByText } = render(
      <HardwarePartBody nodeId="part" nodeType="MicInput" />,
    )
    const picker = getByLabelText('I2s Ws') as HTMLSelectElement
    expect(picker.selectedOptions[0].textContent).toContain('Common I2S WS default')
    expect(queryByText((text, element) =>
      element?.tagName === 'SPAN' && text.includes('Common I2S WS default'))).toBeNull()

    const channel = getByLabelText('Channel') as HTMLSelectElement
    expect(channel.value).toBe('Left')
    fireEvent.change(channel, { target: { value: 'Right' } })
    expect(useGraphStore.getState().nodes[0].data.properties.channel).toBe('Right')
  })

  it('reports a shared pin without exposing another part\'s internal property key', () => {
    setPart('Amplifier')
    const matrix = NODE_LIBRARY.find((entry) => entry.type === 'MatrixOutput')!
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        {
          id: 'matrix', type: 'studioNode', position: { x: 0, y: 0 },
          data: {
            label: 'LED Matrix', nodeType: 'MatrixOutput', category: matrix.category,
            properties: { ...matrix.defaultProperties, form: 'hub75', chipset: 'HUB75', hub75LatPin: 26 },
            inputs: matrix.inputs, outputs: matrix.outputs,
          },
        } as never,
      ],
    })

    const { getAllByText, queryByText } = render(<HardwarePartBody nodeId="part" nodeType="Amplifier" />)
    expect(getAllByText('Also assigned to LED Matrix.').length).toBeGreaterThan(0)
    expect(queryByText(/hub75LatPin/)).toBeNull()
  })

  it('ignores inactive pin defaults when reporting assignments', () => {
    setPart('Amplifier')
    useGraphStore.setState({
      nodes: useGraphStore.getState().nodes.map((node) => ({
        ...node,
        data: {
          ...node.data,
          properties: { ...node.data.properties, i2sBclk: 17, i2sLrc: 18, i2sDout: 16 },
        },
      })) as never[],
    })
    const matrix = NODE_LIBRARY.find((entry) => entry.type === 'MatrixOutput')!
    useGraphStore.setState({
      nodes: [
        ...useGraphStore.getState().nodes,
        {
          id: 'matrix', type: 'studioNode', position: { x: 0, y: 0 },
          data: {
            label: 'LED Matrix', nodeType: 'MatrixOutput', category: matrix.category,
            properties: { ...matrix.defaultProperties, form: 'matrix', chipset: 'WS2812B', dataPin: 4 },
            inputs: matrix.inputs, outputs: matrix.outputs,
          },
        } as never,
      ],
    })

    const { queryByText } = render(<HardwarePartBody nodeId="part" nodeType="Amplifier" />)
    expect(queryByText('Also assigned to LED Matrix.')).toBeNull()
  })

  it("sets an encoder's pull-up here, beside its pin, as each Button row does", () => {
    setPart('EncoderInput')
    const { getByLabelText, unmount } = render(<HardwarePartBody nodeId="part" nodeType="EncoderInput" />)
    const pullup = getByLabelText('Internal pull-up') as HTMLInputElement
    expect(pullup.checked).toBe(true)
    expect(pullup.closest('label')?.getAttribute('title')).toMatch(/INPUT_PULLUP/)
    fireEvent.click(pullup)
    expect(useGraphStore.getState().nodes[0].data.properties.pullup).toBe(false)
    unmount()
  })

  it('starts a Button with one row whose name, pin and pull-up are edited here', () => {
    setPart('ButtonBank')
    const { getByLabelText } = render(<HardwarePartBody nodeId="part" nodeType="ButtonBank" />)
    expect(getByLabelText('Button 1 name')).toBeTruthy()
    const pullup = getByLabelText('Internal pull-up') as HTMLInputElement
    expect(pullup.checked).toBe(true)
    fireEvent.click(pullup)
    const buttons = useGraphStore.getState().nodes[0].data.properties.buttons as Array<{ id: string; pullup: boolean }>
    expect(buttons).toEqual([expect.objectContaining({ id: '1', pullup: false })])
  })

  it("holds a typed volume to the decoder's 0-21 steps", () => {
    setPart('Amplifier')
    const { getByLabelText } = render(<HardwarePartBody nodeId="part" nodeType="Amplifier" />)
    const volume = getByLabelText('Max volume (0–21)') as HTMLInputElement
    fireEvent.change(volume, { target: { value: '99' } })
    fireEvent.blur(volume)
    expect(useGraphStore.getState().nodes[0].data.properties.maxVolume).toBe(21)
  })

  it('names the LED part an LED output is, or Custom', () => {
    setPart('MatrixOutput')
    const custom = render(<HardwarePartBody nodeId="part" nodeType="MatrixOutput" />)
    expect(custom.getByTestId('led-part-row').textContent).toBe('Custom')
    custom.unmount()

    useGraphStore.getState().setLedOutputPart('part', 'ws2812b-ring-24')
    const named = render(<HardwarePartBody nodeId="part" nodeType="MatrixOutput" />)
    expect(named.getByTestId('led-part-row').textContent).toContain(PART_CATALOGUE['ws2812b-ring-24'].label)
    named.unmount()
  })

  it('asks which supply powers an LED output only when there is more than one', () => {
    const studio = (id: string, nodeType: string, properties: Record<string, unknown>, label: string) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label, nodeType, category: 'output', properties, inputs: [], outputs: [] },
    })
    const output = studio('out', 'MatrixOutput', { width: 8, height: 8, chipset: 'WS2812B' }, 'LED output')
    useGraphStore.setState({
      nodes: [output, studio('p1', 'PowerSupply', { voltage: 5, ratedCurrentA: 10 }, 'Desk PSU')] as never[],
      edges: [] as never[],
    })
    const single = render(<HardwarePartBody nodeId="out" nodeType="MatrixOutput" />)
    expect(single.queryByLabelText('Powered by')).toBeNull()
    single.unmount()

    useGraphStore.setState({
      nodes: [
        output,
        studio('p1', 'PowerSupply', { voltage: 5, ratedCurrentA: 10 }, 'Desk PSU'),
        studio('p2', 'PowerSupply', { voltage: 5, ratedCurrentA: 20 }, 'Shelf PSU'),
      ] as never[],
    })
    const view = render(<HardwarePartBody nodeId="out" nodeType="MatrixOutput" />)
    const picker = view.getByLabelText('Powered by') as HTMLSelectElement
    expect(picker.value).toBe('p1')
    expect(view.getByText('Shelf PSU · 5 V 20 A (100 W)')).toBeTruthy()
    fireEvent.change(picker, { target: { value: 'p2' } })
    expect(useGraphStore.getState().nodes[0].data.properties.poweredBy).toBe('p2')
  })

  it('edits a switch or driver\'s strips as a list, with the supplies they run from', () => {
    registerParts([{
      manifestVersion: PART_MANIFEST_VERSION, revision: 1, partId: 'test-white-12v', label: 'Test white', partTypes: ['PowerSwitchOutput'],
      categories: [], verification: 'reviewed', sources: [{ facts: ['dimensionsMm'], ref: 'https://example.test/datasheet' }],
      dimensionsMm: { width: 100, height: 10 }, supplyRail: 'none', pwmLedLoad: { channels: ['w'], supplyVolts: 12, wattsPerMeter: 9.6 },
    } as never], 'downloaded')
    const studio = (id: string, nodeType: string, properties: Record<string, unknown>, label: string) => ({
      id, type: 'studioNode', position: { x: 0, y: 0 },
      data: { label, nodeType, category: 'output', properties, inputs: [], outputs: [] },
    })
    const psu = studio('p1', 'PowerSupply', { voltage: 12, ratedCurrentA: 10 }, 'Desk PSU')
    const props = () => useGraphStore.getState().nodes[0].data.properties
    try {
      useGraphStore.setState({ nodes: [studio('sw', 'PowerSwitchOutput', {}, 'Power Switch'), psu] as never[], edges: [] as never[] })
      const view = render(<HardwarePartBody nodeId="sw" nodeType="PowerSwitchOutput" />)
      expect(view.getByText('No strip is stated.')).toBeTruthy()
      // The board's one supply is asked once there is a strip.
      expect(view.queryByLabelText('Strips powered by')).toBeNull()
      fireEvent.click(view.getByText('Add strip'))
      expect(props().strips).toEqual([{ partId: 'test-white-12v', lengthM: 1 }])
      expect(view.getByText('On channel 1.')).toBeTruthy()
      const picker = view.getByLabelText('Strips powered by') as HTMLSelectElement
      expect(picker.value).toBe('')
      fireEvent.change(picker, { target: { value: 'p1' } })
      expect(props().poweredBy).toBe('p1')
      fireEvent.click(view.getByLabelText('Remove Strip 1'))
      expect(props().strips).toEqual([])
      view.unmount()

      // A driver's strips each name their first channel and supply; a new one starts after the last.
      useGraphStore.setState({ nodes: [studio('drv', 'PwmDriverOutput', {}, 'PWM Driver'), psu] as never[] })
      const driver = render(<HardwarePartBody nodeId="drv" nodeType="PwmDriverOutput" />)
      fireEvent.click(driver.getByText('Add strip'))
      fireEvent.click(driver.getByText('Add strip'))
      expect(props().strips).toEqual([
        { partId: 'test-white-12v', lengthM: 1, firstChannel: 0, poweredBy: '' },
        { partId: 'test-white-12v', lengthM: 1, firstChannel: 1, poweredBy: '' },
      ])
      expect(driver.getByText('On channel 1.')).toBeTruthy()
      fireEvent.change(driver.getByLabelText('Strip 2 powered by'), { target: { value: 'p1' } })
      expect((props().strips as Array<Record<string, unknown>>)[1].poweredBy).toBe('p1')
      expect(driver.queryByLabelText('Strips powered by')).toBeNull()
    } finally {
      resetRegisteredPartsForTests()
    }
  })

  it('states the wattage of a supply beside its typed rating', () => {
    setPart('PowerSupply')
    const view = render(<HardwarePartBody nodeId="part" nodeType="PowerSupply" />)
    expect(view.getByText(/Supplies 50 W/)).toBeTruthy()
    expect(view.getByLabelText('Volts')).toBeTruthy()
    expect(view.getByLabelText('Rated amps')).toBeTruthy()
  })
})

describe('Button names', () => {
  it('keeps a typed space, and can be emptied before retyping', () => {
    useGraphStore.setState({
      nodes: [{
        id: 'bank', type: 'studioNode', position: { x: 0, y: 0 },
        data: { label: 'Buttons', nodeType: 'ButtonBank', category: 'input', properties: { buttons: [{ id: '1', label: 'Next', pin: 4, pullup: true }] }, inputs: [], outputs: [] },
      }] as never[],
      edges: [] as never[], graphData: {}, activeGraphId: 'root',
    } as never)
    const { container } = render(<HardwarePartBody nodeId="bank" nodeType="ButtonBank" />)
    const field = () => container.querySelector('input[aria-label$=" name"]') as HTMLInputElement
    for (const ch of ' show') fireEvent.change(field(), { target: { value: field().value + ch } })
    expect(field().value).toBe('Next show')
    fireEvent.change(field(), { target: { value: '' } })
    expect(field().value).toBe('')
    fireEvent.blur(field())
    expect(field().value).toBe('Button 1')
  })
})

describe('Converter source across boards', () => {
  const bench = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
    id, type: 'studioNode', position: { x: 0, y: 0 },
    data: { label: id, nodeType, category: 'output', properties, inputs: [], outputs: [] },
  })

  it('keeps Source V on a board that does not hold the battery pack', () => {
    useGraphStore.setState({
      nodes: [
        bench('board-root', 'Board'), bench('board-2', 'Board'), bench('bat', 'BatteryPack'),
        bench('far', 'PowerConverter', { boardId: 'board-2' }), bench('near', 'PowerConverter'),
      ],
      edges: [], graphData: {}, graphs: { root: { id: 'root', name: 'Main', nodeCount: 0 } }, activeGraphId: 'root',
    } as never)
    const far = render(<HardwarePartBody nodeId="far" nodeType="PowerConverter" />)
    expect(far.queryByText('Source V')).not.toBeNull()
    far.unmount()
    const near = render(<HardwarePartBody nodeId="near" nodeType="PowerConverter" />)
    expect(near.queryByText('Source V')).toBeNull()
  })
})
