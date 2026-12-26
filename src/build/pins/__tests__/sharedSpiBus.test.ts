import { describe, expect, it } from 'vitest'
import { fixturePinRequests } from '../../../components/Hardware/hardwarePartCatalog'
import type { StudioNode } from '../../../state/graphStore'
import { libraryDefaults } from '../../../state/nodeLibrary'
import { spiBusValidationIssues } from '../../../utils/busValidation'
import { findPinConflicts } from '../../../utils/validateGraph'
import { BOARD_PROFILES, boardProfileById } from '../../boards/boardProfiles'
import { assignHardwarePartPins } from '../i2cPinAssignment'
import { retargetHardwarePins } from '../pinRetarget'
import { sdSpiPinsForBoard } from '../sdPinDefaults'
import { cardPinsOnBus, spiBusInUse } from '../sharedSpiBus'

const TOUCH_PANEL = 'st7789v-xpt2046-touch-240x320'
const S3 = boardProfileById('espressif-esp32-s3-devkitc-1')!
const FQBN = S3.compatibleFqbns[0]

const node = (id: string, nodeType: string, properties: Record<string, unknown> = {}) => ({
  id, type: 'studioNode', position: { x: 0, y: 0 },
  data: { nodeType, label: id, category: 'hardware', inputs: [], outputs: [], properties: { ...libraryDefaults(nodeType), ...properties } },
}) as unknown as StudioNode
/** SD Video mounts the card, so the bus check applies. */
const bench = (profileId: string) => [node('board', 'Board', { profileId }), node('video', 'SDVideo')]
const sdProperties = (pins: { cs: number; sck: number; miso: number; mosi: number }) =>
  ({ sdCsPin: pins.cs, sdSckPin: pins.sck, sdMisoPin: pins.miso, sdMosiPin: pins.mosi })
const addPanel = (profile: typeof S3, nodes: StudioNode[]) => assignHardwarePartPins(
  profile, profile.compatibleFqbns[0], nodes, fixturePinRequests('TransportDisplay', TOUCH_PANEL)!, 'TransportDisplay', { partId: TOUCH_PANEL })
const properties = (nodes: StudioNode[], id: string) => nodes.find((entry) => entry.id === id)!.data.properties

describe('an SD card and a colour panel share one SPI bus', () => {
  it('a new panel joins the card on every ESP32 board with room for it', () => {
    let placed = 0
    for (const profile of BOARD_PROFILES) {
      const usual = sdSpiPinsForBoard(profile)
      if (!usual || !profile.targetFamilies.some((family) => family.startsWith('esp32'))) continue
      const nodes = [...bench(profile.id), node('card', 'SDCard', sdProperties(usual))]
      const added = addPanel(profile, nodes)
      if (!added.ok) continue
      const after = [...nodes, node('panel', 'TransportDisplay', { partId: TOUCH_PANEL, ...added.pins })]
      expect(spiBusValidationIssues(after, []), profile.id).toEqual([])
      expect(findPinConflicts(after, []), profile.id).toEqual([])
      placed += 1
    }
    expect(placed).toBeGreaterThan(5)
  })

  it('a card added second takes the panel bus and its own select', () => {
    const empty = bench(S3.id)
    const added = addPanel(S3, empty)
    if (!added.ok) throw new Error(added.reason)
    const nodes = [...empty, node('panel', 'TransportDisplay', { partId: TOUCH_PANEL, ...added.pins })]
    const pins = cardPinsOnBus(spiBusInUse(nodes, S3)!, sdSpiPinsForBoard(S3)!, S3, FQBN, nodes)
    const after = [...nodes, node('card', 'SDCard', sdProperties(pins))]
    expect([pins.sck, pins.mosi, pins.miso]).toEqual([added.pins.sckPin, added.pins.mosiPin, added.pins.misoPin])
    expect(spiBusValidationIssues(after, [])).toEqual([])
    expect(findPinConflicts(after, [])).toEqual([])
  })

  it('finds the card another select when the panel holds the usual one', () => {
    const nodes = [...bench(S3.id), node('panel', 'TransportDisplay', {
      partId: 'st7789-tft-240x240', sckPin: 12, mosiPin: 11, csPin: 10, dcPin: 13, resetPin: 14, backlightPin: 21 })]
    const pins = cardPinsOnBus({ sck: 12, mosi: 11, miso: null }, sdSpiPinsForBoard(S3)!, S3, FQBN, nodes)
    expect(findPinConflicts([...nodes, node('card', 'SDCard', sdProperties(pins))], [])).toEqual([])
  })

  it('a board change moves both onto one bus', () => {
    const from = 'esp32-generic-devkit-38pin'
    const { nodes } = retargetHardwarePins(
      [...bench(S3.id), node('panel', 'TransportDisplay', { partId: TOUCH_PANEL }), node('card', 'SDCard')], S3, FQBN, from)
    expect(spiBusValidationIssues(nodes, [])).toEqual([])
    expect(findPinConflicts(nodes, [])).toEqual([])
    expect(properties(nodes, 'panel')).toMatchObject({ sckPin: 12, mosiPin: 11, misoPin: 13 })
  })

  it('a card follows a panel the user wired by hand on this board', () => {
    const wired = { partId: TOUCH_PANEL, sckPin: 4, mosiPin: 5, misoPin: 6 }
    const { nodes } = retargetHardwarePins([
      ...bench(S3.id),
      node('panel', 'TransportDisplay', { ...wired, assignedPinsBoard: S3.id, assignedPins: { sckPin: 1, mosiPin: 2, misoPin: 7 } }),
      node('card', 'SDCard'),
    ], S3, FQBN, S3.id)
    expect(properties(nodes, 'panel')).toMatchObject(wired)
    expect(properties(nodes, 'card')).toMatchObject({ sdSckPin: 4, sdMosiPin: 5, sdMisoPin: 6 })
    expect(findPinConflicts(nodes, [])).toEqual([])
  })
})
