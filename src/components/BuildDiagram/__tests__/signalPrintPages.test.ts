import { describe, expect, it } from 'vitest'
import { boardProfileById } from '../../../build/boards/boardProfiles'
import { ensureBuildProfile } from '../../../build/buildProfile'
import { buildHardwareManifest } from '../../../build/hardwareManifest'
import { calculateElectricalPlan } from '../../../build/power/electricalPlan'
import type { StudioNode } from '../../../state/graphStore'
import { singleButtonRow } from '../../../state/player/buttonBank'
import { splitButtonRows } from '../buttonRows'
import { itemLayouts, levelShifterChipBottom, levelShifterChipY,levelShifterForItems, physicalAssemblyDiagramHeight } from '../physicalDiagramLayout'
import { OUTPUTS_PER_SIGNAL_PAGE, signalPrintPages } from '../signalPrintPages'

const WIRING = { levelShifter: true, powerDistribution: false }
const PINS = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]

function output(index: number): StudioNode {
  return {
    id: `out-${index}`,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: {
      label: `Strip ${index + 1}`,
      nodeType: 'MatrixOutput',
      category: 'output',
      properties: { form: 'strip', width: 60, height: 1, chipset: 'WS2812B', dataPin: PINS[index] },
      inputs: [],
      outputs: [],
    },
  } as unknown as StudioNode
}

function sheet(count: number) {
  const board = boardProfileById('espressif-esp32-s3-devkitc-1')!
  const manifest = buildHardwareManifest(Array.from({ length: count }, (_, index) => output(index)), [], 'esp32:esp32:esp32s3')
  const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} }), board)
  return { board, items: manifest.primaryItems, plan }
}

describe('signalPrintPages', () => {
  it('prints a small build as one uncut page', () => {
    const { board, items, plan } = sheet(OUTPUTS_PER_SIGNAL_PAGE)
    const pages = signalPrintPages(board, items, plan, WIRING)
    expect(pages).toEqual([{ crop: { y: 0, height: physicalAssemblyDiagramHeight(items, plan, WIRING) }, outputs: { first: 1, last: OUTPUTS_PER_SIGNAL_PAGE } }])
  })

  it('reaches the bottom of a sheet made taller by a Button of several rows', () => {
    const rows = [18, 21, 38, 39, 40, 41, 42, 47].map((pin, index) => ({ ...singleButtonRow(pin)[0], id: `b${index}`, label: `Button ${index + 1}` }))
    const buttons = { ...output(0), id: 'btn', data: { ...output(0).data, nodeType: 'ButtonBank', category: 'input', properties: { buttons: rows } } } as StudioNode
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')!
    const manifest = buildHardwareManifest([...Array.from({ length: 5 }, (_, index) => output(index)), buttons], [], 'esp32:esp32:esp32s3')
    const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} }), board)
    const drawn = splitButtonRows(manifest.primaryItems, []).items
    const sheetHeight = physicalAssemblyDiagramHeight(drawn, plan, WIRING)
    expect(sheetHeight).toBeGreaterThan(physicalAssemblyDiagramHeight(manifest.primaryItems, plan, WIRING))

    const last = signalPrintPages(board, manifest.primaryItems, plan, WIRING).at(-1)!
    expect(last.crop.y + last.crop.height).toBeCloseTo(sheetHeight)
  })

  it('never cuts through a module beside the outputs', () => {
    const kinds: Array<[string, Record<string, unknown>]> = [
      ['MotionInput', { pin: 18 }], ['EncoderInput', { pinA: 38, pinB: 39, pinSw: 40 }], ['PotInput', { pin: 3 }],
    ]
    const modules = Array.from({ length: 9 }, (_, i) => ({
      ...output(0), id: `p-${i}`,
      data: { ...output(0).data, label: kinds[i % 3][0], nodeType: kinds[i % 3][0], category: 'input', properties: kinds[i % 3][1] },
    }) as StudioNode)
    const board = boardProfileById('espressif-esp32-s3-devkitc-1')!
    for (const count of [5, 6, 8]) {
      const manifest = buildHardwareManifest([...Array.from({ length: count }, (_, index) => output(index)), ...modules], [], 'esp32:esp32:esp32s3')
      const plan = calculateElectricalPlan(manifest, ensureBuildProfile({ version: 1, controllerPower: { preferredPath: 'usb' }, outputs: {} }), board)
      const layouts = itemLayouts(manifest.primaryItems).filter((layout) => layout.item.kind !== 'matrix-output')
      expect(layouts).toHaveLength(9)
      for (const page of signalPrintPages(board, manifest.primaryItems, plan, WIRING).slice(1)) {
        for (const layout of layouts) {
          expect(page.crop.y <= layout.y || page.crop.y >= layout.y + layout.height).toBe(true)
        }
      }
    }
  })

  it('splits sixteen outputs over several pages without cutting a card or a chip', () => {
    const { board, items, plan } = sheet(16)
    const height = physicalAssemblyDiagramHeight(items, plan, WIRING)
    const pages = signalPrintPages(board, items, plan, WIRING)
    expect(pages.length).toBeGreaterThan(2)

    // Contiguous bands covering the whole sheet, each far shorter than it.
    expect(pages[0].crop.y).toBe(0)
    pages.forEach((page, index) => {
      if (index > 0) expect(page.crop.y).toBeCloseTo(pages[index - 1].crop.y + pages[index - 1].crop.height)
      expect(page.crop.height).toBeLessThan(height / 2)
    })
    const last = pages[pages.length - 1]
    expect(last.crop.y + last.crop.height).toBeCloseTo(height)

    // Every output named on exactly one page, in order.
    const named = pages.flatMap((page) => Array.from(
      { length: page.outputs!.last - page.outputs!.first + 1 },
      (_, offset) => page.outputs!.first + offset,
    ))
    expect(named).toEqual(Array.from({ length: 16 }, (_, index) => index + 1))

    // No cut passes through an output card or a shifter chip.
    const outputs = itemLayouts(items).filter((layout) => layout.item.kind === 'matrix-output')
    const shifter = levelShifterForItems(items)!
    const chips = Array.from({ length: 4 }, (_, chip) => levelShifterChipY(shifter, chip * shifter.channels))
    for (const page of pages.slice(1)) {
      const cut = page.crop.y
      for (const layout of outputs) expect(cut <= layout.y || cut >= layout.y + layout.height).toBe(true)
      for (const top of chips) expect(cut <= top || cut >= top + shifter.frameHeight).toBe(true)
      // Nor through a chip's bypass capacitor, which hangs below its frame.
      chips.forEach((top, chip) => expect(cut <= top || cut >= levelShifterChipBottom(shifter, chip)).toBe(true))
      // Each page's own outputs start below its top edge.
      expect(outputs[page.outputs!.first - 1].y).toBeGreaterThanOrEqual(cut)
    }
  })
})
