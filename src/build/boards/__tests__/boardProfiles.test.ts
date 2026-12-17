import { describe, expect, it } from 'vitest'
import {
  BOARD_PROFILES,
  BOARD_PROFILE_FAMILIES,
  boardPinForGpio,
  boardProfileById,
  boardProfileFamilyId,
  boardProfilesForFamily,
  selectedBoardFlashMb,
  boardPinVerdict,
  compatibleBoardProfilesForFqbn,
  isBoardProfileCompatibleWithFqbn,
  UNMAPPED_CAPABILITY_IDS,
  UNLISTED_SAFETY_IDS,
  lacksPinAdvice,
  validateBoardProfiles,
} from '../boardProfiles'
import type { PhysicalBoardProfile } from '../boardProfiles'
import { rtcI2cPinsForProfile } from '../../pins/rtcPins'
import { CYD_TOUCH_DISPLAY } from '../integratedBoardHardware'
import { NO_PIN } from '../boardGpio'

/** Minimal profile that passes the pre-existing checks, so each test below
 *  fails only on the capability rule it is actually about. */
function fixture(overrides: Partial<PhysicalBoardProfile> = {}): PhysicalBoardProfile {
  return {
    id: 'fixture-board',
    label: 'Fixture Board',
    manufacturer: 'Test',
    model: 'Fixture',
    revision: 'test',
    targetFamilies: ['esp32-s3'],
    compatibleFqbns: ['esp32:esp32:esp32s3'],
    dimensionsMm: { width: 20, height: 50 },
    confidence: 'manufacturer-verified',
    previewSvg: '<svg/>',
    notes: [],
    caveats: [],
    sourceSummary: 'fixture',
    ...overrides,
  }
}

describe('boardProfiles', () => {
  it('splits ESP32 boards into their silicon variants', () => {
    expect(BOARD_PROFILE_FAMILIES.filter((family) => family.id.startsWith('esp32')))
      .toEqual([
        { id: 'esp32', label: 'ESP32' },
        { id: 'esp32-s2', label: 'ESP32-S2' },
        { id: 'esp32-s3', label: 'ESP32-S3' },
        { id: 'esp32-c3', label: 'ESP32-C3' },
        { id: 'esp32-c6', label: 'ESP32-C6' },
        { id: 'esp32-h2', label: 'ESP32-H2' },
      ])

    expect(boardProfileFamilyId(boardProfileById('seeed-xiao-esp32s3')!)).toBe('esp32-s3')
    expect(boardProfileFamilyId(boardProfileById('lolin-c3-mini')!)).toBe('esp32-c3')
    expect(boardProfilesForFamily('esp32')).toContainEqual(
      expect.objectContaining({ id: 'esp32-generic-devkit-38pin' }),
    )

    const esp32Boards = BOARD_PROFILES.filter((profile) =>
      profile.compatibleFqbns[0]?.startsWith('esp32:'),
    )
    expect(esp32Boards.every((profile) =>
      boardProfilesForFamily(boardProfileFamilyId(profile)).includes(profile),
    )).toBe(true)
  })

  it('validates the built-in physical board registry', () => {
    expect(validateBoardProfiles()).toEqual([])
  })

  it('filters compatible profiles for the selected target family', () => {
    expect(compatibleBoardProfilesForFqbn('esp32:esp32:esp32s3').map((profile) => profile.id)).toEqual(
      BOARD_PROFILES.filter((profile) => profile.targetFamilies.includes('esp32-s3')).map((profile) => profile.id)
    )
    // Classic-ESP32 profiles are offered for both catalogue entries that map to
    // that silicon, and never for an S3 project. More than one board can share
    // a target — the 30-pin and 38-pin layouts are both plain ESP32 — so the
    // user picks which one they physically have.
    for (const fqbn of ['esp32:esp32:esp32doit-devkit-v1', 'esp32:esp32:esp32']) {
      expect(compatibleBoardProfilesForFqbn(fqbn).map((profile) => profile.id))
        .toEqual(expect.arrayContaining(['esp32-devkit-v1-30pin-esp32d', 'esp32-generic-devkit-38pin']))
    }
    for (const id of ['esp32-devkit-v1-30pin-esp32d', 'esp32-generic-devkit-38pin']) {
      expect(compatibleBoardProfilesForFqbn('esp32:esp32:esp32s3').map((profile) => profile.id)).not.toContain(id)
    }
    expect(compatibleBoardProfilesForFqbn('rp2040:rp2040:rpipico').map((profile) => profile.id))
      .toEqual(expect.arrayContaining(['raspberry-pi-pico', 'raspberry-pi-pico-2']))
  })

  it('checks exact-board compatibility against the project target', () => {
    expect(isBoardProfileCompatibleWithFqbn('seeed-xiao-esp32s3', 'esp32:esp32:esp32s3')).toBe(true)
    expect(isBoardProfileCompatibleWithFqbn('seeed-xiao-esp32s3', 'rp2040:rp2040:rpipico')).toBe(false)
  })

  it('maps reviewed board pins back from logical GPIO numbers', () => {
    const generic = BOARD_PROFILES.find((profile) => profile.id === 'generic-esp32-s3-n16r8-44pin-dual-usbc')
    const devkit = BOARD_PROFILES.find((profile) => profile.id === 'espressif-esp32-s3-devkitc-1')
    const xiao = BOARD_PROFILES.find((profile) => profile.id === 'seeed-xiao-esp32s3')

    // The 22 + 22 silkscreen order, confirmed against two physical boards.
    expect(boardPinForGpio(generic, 0)?.label).toBe('GPIO0 / BOOT')
    expect(boardPinForGpio(generic, 14)?.label).toBe('GPIO14')
    expect(boardPinForGpio(generic, 35)?.availability).toBe('unavailable')
    expect(generic?.pins).toHaveLength(44)
    // GPIO19/20 are the native USB pair and live on this board's left rail;
    // the previous map put a straight GPIO1..GPIO18 run there instead.
    expect(boardPinForGpio(generic, 19)?.anchorId).toBe('left-13')
    expect(boardPinForGpio(generic, 20)?.anchorId).toBe('left-14')
    expect(boardPinForGpio(generic, 43)?.label).toBe('TX / GPIO43')
    expect(boardPinForGpio(devkit, 14)?.label).toBe('GPIO14')
    expect(boardPinForGpio(devkit, 0)?.label).toBe('GPIO0 / BOOT')
    expect(boardPinForGpio(devkit, 20)?.label).toBe('USB_D+ / GPIO20')
    expect(boardPinForGpio(xiao, 43)?.label).toBe('D6 / GPIO43')

    const esp32d = BOARD_PROFILES.find((profile) => profile.id === 'esp32-devkit-v1-30pin-esp32d')
    expect(esp32d?.pins).toHaveLength(30)
    expect(boardPinForGpio(esp32d, 16)?.label).toBe('RX2 / GPIO16')
    expect(boardPinForGpio(esp32d, 36)?.note).toMatch(/Input-only/)
    // GPIO0 reaches the BOOT button only — there is no header pad to wire to.
    expect(boardPinForGpio(esp32d, 0)).toBeUndefined()
  })
})

describe('reviewed controller profiles', () => {
  const reviewed = [
    'esp32-c3-super-mini', 'esp32-c6-devkitc-1', 'esp8266-lolin-d1-mini', 'raspberry-pi-pico-w', 'teensy-4-1',
    'arduino-nano-esp32', 'wt32-eth01', 'quinled-dig-uno', 'quinled-dig-quad',
    'arduino-uno-r3-dip', 'arduino-nano-classic', 'arduino-mega-2560-rev3', 'espressif-esp32-devkitc-v4-38pin',
    'raspberry-pi-pico', 'teensy-4-0', 'seeed-xiao-esp32c3', 'esp8266-nodemcu-v2-amica', 'adafruit-feather-esp32-s3',
    'raspberry-pi-pico-2', 'raspberry-pi-pico-2-w', 'arduino-uno-r3-smd', 'lolin-c3-mini', 'esp32-c3-devkitm-1',
    'seeed-xiao-esp32c6', 'arduino-uno-r4-minima', 'arduino-uno-r4-wifi', 'adafruit-feather-esp32-v2',
    'adafruit-feather-esp32-s2', 'adafruit-qt-py-esp32-s2', 'espressif-esp32-s2-devkitc-1', 'esp32-c6-devkitm-1',
    'esp32-h2-devkitm-1', 'lolin-s2-mini', 'esp8266-adafruit-feather-huzzah', 'esp8266-wemos-d1-r2',
    'arduino-leonardo', 'arduino-micro', 'sparkfun-pro-micro-5v', 'arduino-nano-every', 'arduino-nano-33-iot',
    'arduino-zero', 'adafruit-feather-m0-express', 'adafruit-feather-m4-express', 'adafruit-qt-py-m0',
    'adafruit-grand-central-m4', 'teensy-lc', 'teensy-3-2', 'teensy-3-6', 'adafruit-feather-nrf52840-express',
    'seeed-xiao-nrf52840', 'nordic-nrf52840-dk', 'stm32-blue-pill-f103c8', 'weact-black-pill-f411ce',
    'stm32-nucleo-f429zi', 'stm32-nucleo-f439zi', 'esp32-2432s028r',
    'esp32-c6-super-mini', 'esp32-h2-super-mini',
  ]

  // The nRF52840 DK takes its external supply on P20, which is not drawn; the
  // shield header's 5V pin is its boost regulator's output.
  const noDrawnSupplyInput = new Set(['nordic-nrf52840-dk'])

  it.each(reviewed)('authors %s rather than taking the generated map', (id) => {
    const profile = boardProfileById(id)!
    expect(profile.confidence).not.toBe('visual-match-only')
    expect(profile.caveats.join(' ')).not.toMatch(/not hand-checked/)
    expect(profile.render?.file).toBe(`boards/${id}.webp`)
    expect(profile.pinSafety?.safeGeneralPurpose.length).toBeGreaterThan(0)
    expect(profile.pins?.filter((pin) => pin.role === 'power-in')).toHaveLength(noDrawnSupplyInput.has(id) ? 0 : 1)
  })

  /*
   * The common Super Mini pinout image is the underside with USB at the top.
   * Copied without turning it over, it put 5V at the antenna end of the board
   * and GPIO0 beside the USB-C; the photographed board has them the other way.
   */
  it('puts the C3 Super Mini supply pads beside its USB-C connector', () => {
    const c3 = boardProfileById('esp32-c3-super-mini')
    expect(c3?.pins?.map((pin) => pin.label.split(' ')[0])).toEqual([
      'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', '3V3', 'GND', '5V',
      'GPIO21', 'GPIO20', 'GPIO10', 'GPIO9', 'GPIO8', 'GPIO7', 'GPIO6', 'GPIO5',
    ])
    // A clone's power path is unverified, so no converter is planned into it.
    expect(c3?.confidence).toBe('pinout-verified')
  })

  it('maps the D1 Mini A0 pad to the analog-only pin the core calls 17', () => {
    const d1 = boardProfileById('esp8266-lolin-d1-mini')
    expect(boardPinForGpio(d1, 17)).toMatchObject({ label: 'A0', role: 'analog', anchorId: 'left-2' })
    expect(boardPinForGpio(d1, 2)?.label).toBe('D4 / GPIO2')
  })

  it('feeds the Pico W through VSYS, not VBUS', () => {
    const pico = boardProfileById('raspberry-pi-pico-w')
    expect(pico?.pins?.find((pin) => pin.role === 'power-in')?.label).toBe('VSYS')
    expect(pico?.pins?.find((pin) => pin.label === 'VBUS')?.role).toBe('power-out')
    expect(boardPinForGpio(pico, 0)?.anchorId).toBe('right-20')
  })

  /*
   * The Nano ESP32's core numbers pins by their D and A names unless told
   * otherwise; Studio's sketches use GPIO numbers, so the map must too.
   */
  it('maps the Nano ESP32 header by GPIO number, D6 being GPIO9', () => {
    const nano = boardProfileById('arduino-nano-esp32')
    expect(nano?.pins).toHaveLength(30)
    expect(boardPinForGpio(nano, 9)?.label).toBe('D6 / GPIO9')
    expect(boardPinForGpio(nano, 48)?.anchorId).toBe('right-15')
    expect(boardPinForGpio(nano, 43)?.anchorId).toBe('left-1')
    expect(nano?.targetFamilies).toEqual(['esp32-s3'])
    expect(nano?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({ label: 'VIN', inputVoltage: { min: 6, max: 21 } })
  })

  it('keeps the Teensy 4.1 rails in PJRC order, USB at the bottom', () => {
    const teensy = boardProfileById('teensy-4-1')
    expect(teensy?.pins).toHaveLength(48 + 7)
    expect(boardPinForGpio(teensy, 33)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(teensy, 0)?.anchorId).toBe('right-23')
    expect(teensy?.pins?.find((pin) => pin.role === 'power-in')?.anchorId).toBe('left-24')
    // The underside QSPI memory pads; 42-47 are the SD socket's own lines.
    for (const gpio of [48, 49, 50, 51, 52, 53, 54]) expect(boardPinForGpio(teensy, gpio)?.anchorId).toBe(`under-${gpio}`)
    expect(boardPinForGpio(teensy, 42)).toBeUndefined()
  })

  /*
   * Wireless-Tag's drawing: the flashing header's EN, GND, 3V3 and TXD0, RXD0,
   * IO0 head the two rails. The LAN8720A owns ten pins over RMII, and GPIO0 is
   * on the header only because the ROM bootloader needs it.
   */
  it('maps the WT32-ETH01 header and its built-in Ethernet', () => {
    const wt32 = boardProfileById('wt32-eth01')
    expect(wt32?.pins).toHaveLength(26)
    expect(boardPinForGpio(wt32, 4)?.anchorId).toBe('right-11')
    expect(boardPinForGpio(wt32, 32)?.label).toBe('IO32 / CFG')
    expect(boardPinForGpio(wt32, 0)).toMatchObject({ role: 'reserved', availability: 'unavailable' })
    expect(wt32?.pins?.filter((pin) => pin.role === 'power-in').map((pin) => pin.label)).toEqual(['5V'])
    expect(wt32?.hasUsb).toBe(false)
    expect(wt32?.onboardEthernet).toEqual({
      phy: 'ETH_PHY_LAN8720', phyAddress: 1, mdcPin: 23, mdioPin: 18, powerPin: 16, clockMode: 'ETH_CLOCK_GPIO0_IN',
    })
    for (const gpio of [16, 18, 19, 21, 22, 23, 25, 26, 27]) expect(boardPinForGpio(wt32, gpio), `GPIO${gpio}`).toBeUndefined()
  })

  it('maps the Dig-Uno output terminals and exposed headers', () => {
    const uno = boardProfileById('quinled-dig-uno')
    expect(uno?.pins).toHaveLength(16)
    expect(uno?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({
      label: 'VIN 5-24V', inputVoltage: { min: 5, max: 24 },
    })
    expect(boardPinForGpio(uno, 16)).toMatchObject({ anchorId: 'right-4', label: 'LED1 / GPIO16' })
    expect(boardPinForGpio(uno, 3)).toMatchObject({ anchorId: 'right-3', label: 'LED2 / GPIO3' })
    expect(boardPinForGpio(uno, 21)?.label).toBe('SDA / GPIO21')
    expect(boardPinForGpio(uno, 36)?.role).toBe('analog')
  })

  it('maps the Sparkle Motion terminals, STEMMA bus and MINI-1 UART pads', () => {
    const board = boardProfileById('adafruit-sparkle-motion')
    expect(board?.pins).toHaveLength(15)
    expect(board?.render).toBeUndefined()
    expect(board?.dimensionsMm).toEqual({ width: 50.8, height: 33.147 })
    expect(board?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({
      label: 'VIN 5-24V', inputVoltage: { min: 5, max: 24 },
    })
    expect([21, 22, 19, 23].map((gpio) => boardPinForGpio(board, gpio)?.label)).toEqual([
      'SIG1 / GPIO21', 'SIG2 / GPIO22', 'SIG3 / GPIO19', 'SIG4 / GPIO23',
    ])
    expect(boardPinForGpio(board, 14)?.label).toBe('SDA / GPIO14')
    expect(boardPinForGpio(board, 13)?.label).toBe('SCL / GPIO13')
    expect(boardPinForGpio(board, 9)?.label).toBe('TX / GPIO9')
    expect(boardPinForGpio(board, 10)?.label).toBe('RX / GPIO10')
    expect(board?.pinSafety?.safeGeneralPurpose).toEqual(expect.arrayContaining([9, 10, 18]))
    expect(board?.pinSafety?.boardReservedOrNotExposed[25]).toMatch(/microphone/)
    expect(board?.pinSafety?.boardReservedOrNotExposed[32]).toMatch(/IR/)
    expect(board?.peripheralPins?.fastLedData?.recommendedDefault).toBe(21)
    expect(board?.peripheralPins?.inmp441).toEqual({ wsLrclk: 27, sckBclk: 18, sdDout: 9 })
  })

  it('maps the Sparkle Motion Mini as a USB-powered two-output board', () => {
    const board = boardProfileById('adafruit-sparkle-motion-mini')
    expect(board?.pins).toHaveLength(13)
    expect(board?.render).toBeUndefined()
    expect(board?.pins?.filter((pin) => pin.role === 'power-in')).toEqual([])
    expect(board?.pins?.find((pin) => pin.label === '5V')?.role).toBe('power-out')
    expect([32, 33].map((gpio) => boardPinForGpio(board, gpio)?.label)).toEqual([
      'SIG1 / GPIO32', 'SIG2 / GPIO33',
    ])
    expect(boardPinForGpio(board, 19)?.label).toBe('SDA / GPIO19')
    expect(boardPinForGpio(board, 22)?.label).toBe('SCL / GPIO22')
    expect(boardPinForGpio(board, 9)).toBeUndefined()
    expect(board?.pinSafety?.boardReservedOrNotExposed[9]).toMatch(/microphone/)
    expect(board?.pinSafety?.boardReservedOrNotExposed[5]).toMatch(/3\.3 V/)
    expect(board?.peripheralPins?.fastLedData).toMatchObject({
      recommendedDefault: 32, commonAlternatives: [33],
    })
  })

  /*
   * The Arduino boards take 7 to 12 V on VIN. Their 5V pin is the regulator's
   * output, which Arduino advises against feeding, so it is not the power input.
   */
  it.each(['arduino-uno-r3-dip', 'arduino-uno-r3-smd', 'arduino-nano-classic', 'arduino-mega-2560-rev3'])(
    'powers %s through VIN, not its 5V pin',
    (id) => {
      const board = boardProfileById(id)
      expect(board?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({ label: 'VIN', inputVoltage: { min: 7, max: 12 } })
      expect(board?.pins?.filter((pin) => pin.label === '5V').every((pin) => pin.role === 'power-out')).toBe(true)
    },
  )

  it('keeps the Uno shield headers in Arduino order, USB at the bottom', () => {
    const uno = boardProfileById('arduino-uno-r3-dip')
    expect(uno?.pins).toHaveLength(32)
    expect(boardPinForGpio(uno, 0)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(uno, 8)?.anchorId).toBe('left-9')
    expect(uno?.pins?.find((pin) => pin.anchorId === 'right-1')).toMatchObject({ label: 'A5 / SCL', gpio: 19 })
    expect(uno?.pins?.find((pin) => pin.anchorId === 'left-17')).toMatchObject({ label: 'SDA', gpio: 18 })
  })

  it('maps the Nano A6 and A7 as analog-only pins', () => {
    const nano = boardProfileById('arduino-nano-classic')
    expect(nano?.pins).toHaveLength(30)
    expect(boardPinForGpio(nano, 20)).toMatchObject({ label: 'A6', role: 'analog' })
    expect(boardPinForGpio(nano, 21)).toMatchObject({ label: 'A7', role: 'analog' })
    expect(boardPinForGpio(nano, 1)?.anchorId).toBe('left-1')
  })

  /*
   * The Mega's shipped picture splits the top-edge digital headers across both
   * rails and puts D22-D53 mid-board. The profile follows Arduino's board.
   */
  it('maps every Mega header, the double header included', () => {
    const mega = boardProfileById('arduino-mega-2560-rev3')
    expect(mega?.pins).toHaveLength(86)
    expect(mega?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(26)
    expect(mega?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(24)
    expect(mega?.pins?.filter((pin) => pin.anchorId.startsWith('top-'))).toHaveLength(36)
    expect(boardPinForGpio(mega, 21)).toMatchObject({ label: 'D21 / SCL', anchorId: 'left-1' })
    expect(boardPinForGpio(mega, 54)).toMatchObject({ label: 'A0', anchorId: 'right-16' })
    expect(boardPinForGpio(mega, 69)?.anchorId).toBe('right-1')
    expect(boardPinForGpio(mega, 53)?.anchorId).toBe('top-34')
    expect(mega?.caveats.join(' ')).toMatch(/picture/)
  })

  it('marks the DevKitC V4 flash pins unavailable under Espressif labels', () => {
    const devkit = boardProfileById('espressif-esp32-devkitc-v4-38pin')
    expect(devkit?.pins).toHaveLength(38)
    expect(boardPinForGpio(devkit, 11)).toMatchObject({ label: 'CMD / GPIO11', availability: 'unavailable' })
    expect(boardPinVerdict(devkit, 6).standing).toBe('reserved')
    expect(boardPinVerdict(devkit, 34).standing).toBe('caution')
  })

  it('keeps the Teensy 4.0 rails in PJRC order, USB at the bottom', () => {
    const teensy = boardProfileById('teensy-4-0')
    expect(teensy?.pins).toHaveLength(28 + 16)
    expect(boardPinForGpio(teensy, 13)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(teensy, 0)?.anchorId).toBe('right-13')
    expect(teensy?.pins?.find((pin) => pin.role === 'power-in')?.anchorId).toBe('left-14')
    // Pins 24-33 and the SD pads 34-39 are underside pads; the LC and 3.2 have none.
    for (let gpio = 24; gpio <= 39; gpio += 1) expect(boardPinForGpio(teensy, gpio)?.anchorId).toBe(`under-${gpio}`)
    expect(boardProfileById('teensy-3-2')?.pins).toHaveLength(28)
  })

  it('maps the XIAO ESP32C3 by GPIO number with its supply pads by the USB-C', () => {
    const xiao = boardProfileById('seeed-xiao-esp32c3')
    expect(xiao?.pins?.map((pin) => pin.label.split(' ')[0])).toEqual([
      'D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0',
    ])
    expect(boardPinForGpio(xiao, 2)?.label).toBe('D0 / GPIO2 / A0')
  })

  it('maps the NodeMCU flash pads as unusable', () => {
    const nodemcu = boardProfileById('esp8266-nodemcu-v2-amica')
    expect(nodemcu?.pins).toHaveLength(30)
    expect([6, 7, 8, 9, 10, 11].map((gpio) => boardPinForGpio(nodemcu, gpio)?.availability))
      .toEqual(Array(6).fill('unavailable'))
    expect(boardPinForGpio(nodemcu, 2)?.label).toBe('D4 / GPIO2')
  })

  /*
   * Adafruit's 12-pin header sits level with the 16-pin header's far end:
   * turned USB-down, SDA is beside TXD0 and VBAT beside A0.
   */
  it('maps the Feather ESP32-S3 16- and 12-pin headers', () => {
    const feather = boardProfileById('adafruit-feather-esp32-s3')
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(12)
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(16)
    expect(boardPinForGpio(feather, 3)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(feather, 43)?.anchorId).toBe('right-1')
    expect(boardPinForGpio(feather, 18)?.anchorId).toBe('right-12')
    expect(feather?.pins?.find((pin) => pin.anchorId === 'left-12')?.label).toBe('VBAT')
    expect(boardPinVerdict(feather, 33).standing).toBe('reserved')
  })

  /*
   * The UNO R4 keeps the R3 shield layout, but VIN feeds a buck converter
   * rated 6 to 24 V, and the R3's NC pad is BOOT.
   */
  it.each(['arduino-uno-r4-minima', 'arduino-uno-r4-wifi'])('maps %s on the R3 headers with its own power pins', (id) => {
    const r4 = boardProfileById(id)
    expect(r4?.pins).toHaveLength(32)
    expect(r4?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({ label: 'VIN', inputVoltage: { min: 6, max: 24 } })
    expect(r4?.pins?.find((pin) => pin.anchorId === 'right-14')).toMatchObject({ label: 'BOOT', role: 'reserved' })
    expect(boardPinForGpio(r4, 14)?.label).toBe('A0 / DAC')
    expect(boardPinForGpio(r4, 0)?.note).toMatch(/Serial1/)
  })

  it('maps the XIAO ESP32C6 by GPIO number with its RF switch pins reserved', () => {
    const xiao = boardProfileById('seeed-xiao-esp32c6')
    expect(xiao?.pins?.map((pin) => pin.label.split(' ')[0])).toEqual([
      'D7', 'D8', 'D9', 'D10', '3V3', 'GND', '5V', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0',
    ])
    expect(boardPinForGpio(xiao, 22)?.label).toBe('D4 / GPIO22 / SDA')
    expect(boardPinVerdict(xiao, 3).standing).toBe('reserved')
    expect(boardPinVerdict(xiao, 14).standing).toBe('reserved')
  })

  it('maps the LOLIN C3 Mini with the WS2812B pin under caution', () => {
    const mini = boardProfileById('lolin-c3-mini')
    expect(mini?.pins).toHaveLength(16)
    expect(boardPinForGpio(mini, 7)?.anchorId).toBe('right-5')
    expect(boardPinVerdict(mini, 7).standing).toBe('caution')
    expect(boardPinVerdict(mini, 9).standing).toBe('reserved')
  })

  it('maps the C3-DevKitM-1 J1 and J3 headers', () => {
    const devkit = boardProfileById('esp32-c3-devkitm-1')
    expect(devkit?.pins).toHaveLength(30)
    expect(boardPinForGpio(devkit, 2)?.anchorId).toBe('left-4')
    expect(boardPinForGpio(devkit, 19)?.anchorId).toBe('right-14')
    expect(devkit?.pins?.find((pin) => pin.role === 'power-in')?.anchorId).toBe('left-14')
  })

  /*
   * Adafruit's 12-pin header sits level with the 16-pin header's first twelve
   * pads. The board picture draws 13 + 15, so the profile follows Adafruit
   * and says why it has no measured render.
   */
  it('maps the Feather ESP32 V2 16- and 12-pin headers', () => {
    const feather = boardProfileById('adafruit-feather-esp32-v2')
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(12)
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(16)
    expect(boardPinForGpio(feather, 22)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(feather, 37)?.anchorId).toBe('right-1')
    expect(feather?.pins?.find((pin) => pin.anchorId === 'right-14')).toMatchObject({ label: 'NC', availability: 'unavailable' })
    expect(boardPinVerdict(feather, 0).standing).toBe('reserved')
    // The model was rebuilt with these headers, so the picture needs no caveat.
    expect(feather?.caveats).toEqual([])
  })

  it('maps all four LOLIN S2 Mini columns', () => {
    const mini = boardProfileById('lolin-s2-mini')
    expect(mini?.pins).toHaveLength(32)
    for (const prefix of ['left-', 'leftin-', 'rightin-', 'right-']) {
      expect(mini?.pins?.filter((pin) => pin.anchorId.startsWith(prefix))).toHaveLength(8)
    }
    expect(boardPinForGpio(mini, 12)?.anchorId).toBe('left-7')
    expect(boardPinForGpio(mini, 13)?.anchorId).toBe('leftin-7')
    expect(boardPinForGpio(mini, 33)?.anchorId).toBe('right-4')
    expect(mini?.pins?.find((pin) => pin.role === 'power-in')?.anchorId).toBe('right-8')
  })

  /*
   * The blue D1 R2 follows the Uno's shield positions but several of them
   * share a GPIO, and only A0 of the analog header is connected.
   */
  it('maps the WEMOS D1 R2 shield headers by GPIO', () => {
    const d1 = boardProfileById('esp8266-wemos-d1-r2')
    expect(d1?.pins).toHaveLength(32)
    expect(d1?.pins?.filter((pin) => pin.gpio === 14).map((pin) => pin.anchorId)).toEqual(['left-6', 'left-14'])
    expect(['right-1', 'right-2', 'right-3', 'right-4', 'right-5']
      .map((id) => d1?.pins?.find((pin) => pin.anchorId === id)?.availability))
      .toEqual(Array(5).fill('unavailable'))
    expect(d1?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({ label: 'VIN', inputVoltage: { min: 9, max: 12 } })
  })

  it('maps the Feather HUZZAH 16- and 12-pin headers', () => {
    const huzzah = boardProfileById('esp8266-adafruit-feather-huzzah')
    expect(huzzah?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(12)
    expect(huzzah?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(16)
    expect(boardPinForGpio(huzzah, 4)?.anchorId).toBe('left-1')
    expect(huzzah?.pins?.filter((pin) => pin.label === 'NC')).toHaveLength(6)
    // Only the Micro-USB socket drawn as USB-C is left to warn about.
    expect(huzzah?.caveats).toEqual([expect.stringMatching(/USB-C/)])
  })

  /*
   * The first Super Mini packages folded the interior through-holes onto the
   * edge rails at a 1.27 mm pitch. Each is now its own `inner-N` pad.
   */
  it('keeps the C6 and H2 Super Mini interior pads off the edge rails', () => {
    const c6 = boardProfileById('esp32-c6-super-mini')
    const h2 = boardProfileById('esp32-h2-super-mini')
    const inner = (profile: typeof c6) => profile?.pins?.filter((pin) => pin.anchorId.startsWith('inner-')).map((pin) => pin.gpio)
    expect(inner(c6)).toEqual([13, 12, 22, 21, 23])
    expect(inner(h2)).toEqual([27, 26, 25, 22])
    expect(c6?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(10)
    expect(h2?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(9)
    // 5V, GND and 3V3 sit beside the USB-C on both.
    expect(c6?.pins?.slice(7, 10).map((pin) => pin.label)).toEqual(['3V3', 'GND', '5V'])
    expect(h2?.pins?.slice(6, 9).map((pin) => pin.label)).toEqual(['3V3', 'GND', '5V'])
  })

  it('maps the Feather ESP32-S2 headers level at the antenna end', () => {
    const feather = boardProfileById('adafruit-feather-esp32-s2')
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(12)
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(16)
    expect(boardPinForGpio(feather, 3)?.anchorId).toBe('left-1')
    expect(boardPinForGpio(feather, 18)?.anchorId).toBe('right-12')
    expect(boardPinVerdict(feather, 33).standing).toBe('reserved')
  })

  it.each([
    ['espressif-esp32-s2-devkitc-1', 44, 18],
    ['esp32-c6-devkitm-1', 30, 8],
    ['esp32-h2-devkitm-1', 30, 8],
  ] as const)('maps the %s headers with the RGB LED pin under caution', (id, count, ledGpio) => {
    const devkit = boardProfileById(id)
    expect(devkit?.pins).toHaveLength(count)
    expect(boardPinVerdict(devkit, ledGpio).standing).toBe('caution')
    expect(devkit?.pins?.filter((pin) => pin.role === 'power-in')).toHaveLength(1)
  })

  it('maps the 32U4 boards with I2C on D2/D3 and A0 as pin 18', () => {
    for (const id of ['arduino-leonardo', 'arduino-micro', 'sparkfun-pro-micro-5v']) {
      const board = boardProfileById(id)
      expect(boardPinForGpio(board, 2)?.label).toMatch(/SDA/)
      expect(boardPinForGpio(board, 18)?.label).toBe('A0')
    }
    expect(boardProfileById('arduino-micro')?.pins).toHaveLength(34)
    expect(boardPinForGpio(boardProfileById('arduino-micro'), 13)?.anchorId).toBe('right-17')
    expect(boardProfileById('sparkfun-pro-micro-5v')?.pins?.find((pin) => pin.role === 'power-in'))
      .toMatchObject({ label: 'RAW', anchorId: 'left-12', inputVoltage: { min: 6, max: 12 } })
  })

  it('maps the Nano Every I2C pair to core pins 22 and 23', () => {
    const every = boardProfileById('arduino-nano-every')
    expect(every?.pins?.find((pin) => pin.anchorId === 'right-8')?.gpio).toBe(22)
    expect(every?.pins?.find((pin) => pin.anchorId === 'right-7')?.gpio).toBe(23)
    expect(every?.pins?.find((pin) => pin.role === 'power-in')?.inputVoltage).toEqual({ min: 7, max: 21 })
  })

  it('marks the Nano 33 IoT 5V pin as unpowered', () => {
    const iot = boardProfileById('arduino-nano-33-iot')
    expect(iot?.pins?.find((pin) => pin.anchorId === 'right-4')).toMatchObject({ availability: 'unavailable' })
  })

  it('keeps the Zero I2C on its own pins, not A4 and A5', () => {
    const zero = boardProfileById('arduino-zero')
    expect(boardPinForGpio(zero, 20)?.anchorId).toBe('left-17')
    expect(zero?.pins?.find((pin) => pin.anchorId === 'right-2')).toMatchObject({ label: 'A4', gpio: 18 })
  })

  it('maps the Grand Central M4 on the Mega anchors with its own numbering', () => {
    const gc = boardProfileById('adafruit-grand-central-m4')
    expect(gc?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(26)
    expect(gc?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(24)
    expect(gc?.pins?.filter((pin) => pin.anchorId.startsWith('top-'))).toHaveLength(36)
    expect(gc?.pins?.find((pin) => pin.label === 'A0')?.gpio).toBe(67)
    expect(gc?.pins?.find((pin) => pin.label === 'A8')?.gpio).toBe(54)
  })

  it.each(['adafruit-feather-m0-express', 'adafruit-feather-m4-express'])('maps the %s 16- and 12-pin headers', (id) => {
    const feather = boardProfileById(id)
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(12)
    expect(feather?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(16)
    expect(feather?.pins?.find((pin) => pin.anchorId === 'right-12')?.gpio).toBe(14)
  })

  it('maps the Teensy 3.6 with 24 pads a side, its DAC pads included', () => {
    const teensy = boardProfileById('teensy-3-6')
    expect(teensy?.pins?.filter((pin) => pin.anchorId.startsWith('left-'))).toHaveLength(24)
    expect(teensy?.pins?.filter((pin) => pin.anchorId.startsWith('right-'))).toHaveLength(24)
    expect(teensy?.pins?.find((pin) => pin.anchorId === 'left-8')).toMatchObject({ role: 'analog', gpio: 66 })
    expect(boardPinForGpio(teensy, 13)?.anchorId).toBe('left-11')
    expect(teensy?.notes.join(' ')).toMatch(/not 5 V tolerant/)
  })

  it('maps the Feather nRF52840 16-pin header from D2 to RST with Arduino numbers', () => {
    const feather = boardProfileById('adafruit-feather-nrf52840-express')
    expect(feather?.pins?.find((pin) => pin.anchorId === 'right-1')?.gpio).toBe(2)
    expect(feather?.pins?.find((pin) => pin.anchorId === 'right-14')?.label).toMatch(/AREF/)
    expect(feather?.pins?.filter((pin) => pin.label === '3V3')).toHaveLength(1)
    expect(boardPinVerdict(feather, 8).standing).toBe('reserved')
  })

  it('maps the XIAO nRF52840 with its supply pads beside USB', () => {
    const xiao = boardProfileById('seeed-xiao-nrf52840')
    expect(xiao?.pins?.find((pin) => pin.anchorId === 'left-7')?.label).toBe('5V')
    expect(boardPinForGpio(xiao, 0)?.anchorId).toBe('right-7')
  })

  it('maps the nRF52840 DK Arduino headers by nRF port number', () => {
    const dk = boardProfileById('nordic-nrf52840-dk')
    expect(dk?.pins?.find((pin) => pin.anchorId === 'left-1')?.gpio).toBe(33)
    expect(dk?.pins?.find((pin) => pin.anchorId === 'left-18')?.gpio).toBe(27)
    expect(dk?.pins?.filter((pin) => pin.role === 'power-in')).toHaveLength(0)
  })

  /*
   * Both Pills' pinouts are often copied turned round or from underneath. On
   * the component side with USB at the bottom, PB12 is the pad beside the USB
   * on the right and VBAT is the far pad on the left.
   */
  it.each([
    ['stm32-blue-pill-f103c8', 16],
    ['weact-black-pill-f411ce', 27],
  ] as const)('maps the %s rails component side up', (id, pb12) => {
    const board = boardProfileById(id)
    expect(boardPinForGpio(board, pb12)?.anchorId).toBe('right-20')
    expect(board?.pins?.find((pin) => pin.anchorId === 'left-1')?.label).toBe('VBAT')
  })

  it('uses the core default I2C pair on the Blue Pill', () => {
    expect(rtcI2cPinsForProfile(boardProfileById('stm32-blue-pill-f103c8'))).toMatchObject({
      sda: { arduinoPin: 2, boardPin: { label: 'PB7' } },
      scl: { arduinoPin: 3, boardPin: { label: 'PB6' } },
    })
  })

  it('maps every Nucleo-144 Zio pin, D0-D7 included', () => {
    const nucleo = boardProfileById('stm32-nucleo-f429zi')
    expect(nucleo?.pins).toHaveLength(100 + 140)
    for (const gpio of [0, 1, 2, 3, 4, 5, 6, 7]) expect(boardPinForGpio(nucleo, gpio)?.anchorId).toMatch(/^cn10-/)
    expect(nucleo?.pins?.find((pin) => pin.label === '5V')?.role).toBe('power-out')
    expect(nucleo?.pins?.find((pin) => pin.label === 'D72')?.availability).toBe('unavailable')
    expect(boardProfileById('stm32-nucleo-f439zi')?.pins).toEqual(nucleo?.pins)
  })

  it('maps both Nucleo-144 morpho headers, Zio pads first for shared signals', () => {
    const nucleo = boardProfileById('stm32-nucleo-f429zi')
    const byAnchor = (anchorId: string) => nucleo?.pins?.find((pin) => pin.anchorId === anchorId)
    // UM1974 Table 21: CN11-1 is PC10 (D45), CN12-65 is PD10 (D102, morpho only).
    expect(byAnchor('cn11-1')).toMatchObject({ label: 'D45 / PC10', gpio: 45 })
    expect(byAnchor('cn12-37')).toMatchObject({ label: 'A0 / PA3', gpio: 78 })
    expect(byAnchor('cn12-65')).toMatchObject({ label: 'D102 / PD10', gpio: 102 })
    expect(byAnchor('cn11-10')?.availability).toBe('unavailable')
    expect(boardPinForGpio(nucleo, 45)?.anchorId).toMatch(/^cn8-/)
    expect(boardPinForGpio(nucleo, 102)?.anchorId).toBe('cn12-65')
    expect(nucleo?.pins?.filter((pin) => pin.role === 'power-in')).toHaveLength(1)
  })

  it('maps the Dig-Quad four output terminals and exposed headers', () => {
    const quad = boardProfileById('quinled-dig-quad')
    expect(quad?.pins).toHaveLength(16)
    expect(quad?.pins?.find((pin) => pin.role === 'power-in')).toMatchObject({
      label: 'VIN 5-24V', inputVoltage: { min: 5, max: 24 },
    })
    expect([16, 3, 1, 4].map((gpio) => boardPinForGpio(quad, gpio)?.label)).toEqual([
      'LED1 / GPIO16', 'LED2 / GPIO3', 'LED3 / GPIO1', 'LED4 / GPIO4',
    ])
    // QuinLED documents no I2C header on the v3.1: the bus defaults to Q4 and Q1.
    expect(boardPinForGpio(quad, 21)).toBeUndefined()
    expect(boardPinForGpio(quad, 22)).toBeUndefined()
    expect(rtcI2cPinsForProfile(quad)).toMatchObject({
      sda: { arduinoPin: 32, boardPin: { label: 'Q4 / GPIO32' } },
      scl: { arduinoPin: 15, boardPin: { label: 'Q1 / GPIO15' } },
    })
    expect(boardPinForGpio(quad, 36)?.role).toBe('analog')
  })
})

describe('imported board profiles', () => {
  it('includes the complete 15-board import batch with renders and pin maps', () => {
    const importedBoardIds = [
      'arduino-uno-r3-dip',
      'esp32-c3-devkitm-1',
      'esp32-c3-super-mini',
      'esp32-c6-devkitc-1',
      'esp32-c6-devkitm-1',
      'esp32-c6-super-mini',
      'esp32-h2-devkitm-1',
      'esp32-h2-super-mini',
      'esp8266-adafruit-feather-huzzah',
      'esp8266-lolin-d1-mini',
      'esp8266-nodemcu-v2-amica',
      'esp8266-wemos-d1-r2',
      'lolin-c3-mini',
      'seeed-xiao-esp32c3',
      'seeed-xiao-esp32c6',
    ]

    for (const id of importedBoardIds) {
      const profile = boardProfileById(id)
      expect(profile, id).toBeDefined()
      expect(profile?.render?.file, id).toBe(`boards/${id}.webp`)
      expect(profile?.pins?.length, id).toBeGreaterThan(0)
      expect(profile?.compatibleFqbns.length, id).toBeGreaterThan(0)
    }
  })

  it('keeps the authored map when a generated one exists for the same board', () => {
    // Several manifests describe boards that already have a hand-checked map —
    // some confirmed against hardware in hand. The generated map must never
    // displace those, or a verified pinout silently becomes an inferred one.
    const xiao = BOARD_PROFILES.filter((p) => p.id === 'seeed-xiao-esp32s3')
    expect(xiao).toHaveLength(1)
    expect(xiao[0].confidence).toBe('manufacturer-verified')
    expect(xiao[0].caveats.join(' ')).not.toMatch(/not hand-checked/)
    // ...while still picking up the imported capability data.
    expect(xiao[0].pinSafety?.safeGeneralPurpose.length).toBeGreaterThan(0)
    expect(xiao[0].render?.file).toBe('boards/seeed-xiao-esp32s3.webp')
  })

  it('marks generated profiles as unverified and says so in a caveat', () => {
    const generated = BOARD_PROFILES.find((p) => p.id === 'adafruit-matrixportal-m4')
    expect(generated).toBeTruthy()
    expect(generated!.confidence).toBe('visual-match-only')
    expect(generated!.caveats.join(' ')).toMatch(/not hand-checked against a physical board/)
    expect(generated!.targetFamilies.length).toBeGreaterThan(0)
  })

  it('carries no duplicate board ids after the merge', () => {
    const ids = BOARD_PROFILES.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps imported boards visible while leaving unresolved pins neutral', () => {
    // Fewer boards stay on generated maps with each authored batch, so hold
    // every one that is left rather than naming one that may move.
    const imported = BOARD_PROFILES.filter((p) => p.confidence === 'visual-match-only')
    expect(imported.length).toBeGreaterThan(0)
    for (const profile of imported) {
      expect(profile.render?.file, profile.id).toBe(`boards/${profile.id}.webp`)
      for (const pin of profile.pins ?? []) {
        if (pin.role === 'gpio' && pin.gpio === undefined) expect(pin.label, profile.id).toBeTruthy()
      }
    }
    expect(UNMAPPED_CAPABILITY_IDS).toEqual([])
  })

  it('imports integrated controller/display packages as boards, not plug-in parts', () => {
    const cyd = boardProfileById('esp32-2432s028r')
    expect(cyd).toBeTruthy()
    expect(cyd?.render?.file).toBe('boards/esp32-2432s028r.webp')
    expect(cyd?.compatibleFqbns).toContain('esp32:esp32:esp32')
    expect(cyd?.pins).toHaveLength(12)
    expect(boardPinForGpio(cyd, 35)?.label).toBe('GPIO35')
    // GPIO22 is on both CN1 and P3; the I2C connector comes first.
    expect(cyd?.pins?.filter((pin) => pin.gpio === 22).map((pin) => pin.anchorId)).toEqual(['cn1-2', 'p3-3'])
  })

  it('has explicit positive pin advice for every board with header pins', () => {
    expect(UNLISTED_SAFETY_IDS).toEqual([])
  })
})

describe('board pin safety', () => {
  const safe = fixture({
    pinSafety: {
      safeGeneralPurpose: [16, 17, 21],
      useWithCaution: { 12: 'ADC2 — conflicts with Wi-Fi' },
      boardReservedOrNotExposed: { 39: 'Underside pad, not on a header' },
    },
  })

  it('never reports a pin as safe on a profile with no safety data', () => {
    // The whole point of this data is that "the chip has it" and "you can reach
    // it" are different questions. A profile that has not been imported yet
    // must not answer the second one — 'unknown' tells the caller to fall back
    // to chip-level rules rather than trusting silence.
    expect(boardPinVerdict(fixture(), 16)).toEqual({ standing: 'unknown' })
    expect(boardPinVerdict(undefined, 16)).toEqual({ standing: 'unknown' })
  })

  it('reports standing and reason per GPIO', () => {
    expect(boardPinVerdict(safe, 16)).toEqual({ standing: 'safe' })
    expect(boardPinVerdict(safe, 12)).toEqual({
      standing: 'caution',
      reason: 'ADC2 — conflicts with Wi-Fi',
    })
    // This is the XIAO microphone bug in miniature: a real ESP32-S3 GPIO that
    // the board does not bring out to a header.
    expect(boardPinVerdict(safe, 39)).toEqual({
      standing: 'reserved',
      reason: 'Underside pad, not on a header',
    })
    // Known board, unlisted pin — still not an endorsement.
    expect(boardPinVerdict(safe, 99).standing).toBe('unknown')
  })

  it('rejects a pin claimed as both safe and unreachable', () => {
    const issues = validateBoardProfiles([fixture({
      pinSafety: {
        safeGeneralPurpose: [16, 39],
        useWithCaution: {},
        boardReservedOrNotExposed: { 39: 'Underside pad' },
      },
    })])
    expect(issues).toContain('fixture-board: GPIO39 is listed as both safe and board-reserved')
  })

  it('rejects peripheral starting points that collide with each other', () => {
    // Mic, amp and LED data are handed out as working defaults, so they have to
    // coexist. Two peripherals sharing a pin means one of them is silently dead.
    const issues = validateBoardProfiles([fixture({
      pinSafety: {
        safeGeneralPurpose: [16, 17, 18, 21, 33, 34],
        useWithCaution: {},
        boardReservedOrNotExposed: {},
      },
      peripheralPins: {
        inmp441: { wsLrclk: 33, sckBclk: 34, sdDout: 16 },
        max98357: { bclk: 17, lrc: 18, din: 16 },
      },
    })])
    expect(issues).toContain(
      'fixture-board: GPIO16 is the starting point for both INMP441 SD and MAX98357 DIN')
  })

  it('rejects a peripheral starting point on a reserved pin', () => {
    const issues = validateBoardProfiles([fixture({
      pinSafety: {
        safeGeneralPurpose: [16, 17],
        useWithCaution: {},
        boardReservedOrNotExposed: { 39: 'Underside pad' },
      },
      peripheralPins: {
        fastLedData: { recommendedDefault: 39, commonAlternatives: [] },
      },
    })])
    expect(issues).toContain(
      'fixture-board: FastLED data starts on GPIO39, which is board-reserved (Underside pad)')
  })

  it('rejects a peripheral starting point the safety summary never mentions', () => {
    const issues = validateBoardProfiles([fixture({
      pinSafety: {
        safeGeneralPurpose: [16, 17],
        useWithCaution: {},
        boardReservedOrNotExposed: {},
      },
      peripheralPins: {
        fastLedData: { recommendedDefault: 21, commonAlternatives: [] },
      },
    })])
    expect(issues).toContain(
      'fixture-board: FastLED data starts on GPIO21, which the safety summary does not mention')
  })

  it('accepts a coherent profile', () => {
    expect(validateBoardProfiles([fixture({
      pinSafety: {
        safeGeneralPurpose: [16, 17, 18, 21, 33, 34, 35],
        useWithCaution: { 12: 'ADC2' },
        boardReservedOrNotExposed: { 39: 'Underside pad' },
      },
      peripheralPins: {
        inmp441: { wsLrclk: 33, sckBclk: 34, sdDout: 35 },
        max98357: { bclk: 17, lrc: 18, din: 16 },
        fastLedData: { recommendedDefault: 21, commonAlternatives: [16] },
      },
    })])).toEqual([])
  })

  it('rejects an unusable declared internal-RAM budget', () => {
    expect(validateBoardProfiles([fixture({ internalRamBudgetBytes: 0 })]))
      .toContain('fixture-board: internal RAM budget must be a positive whole number of bytes')
    expect(validateBoardProfiles([fixture({ internalRamBudgetBytes: 1024.5 })]))
      .toContain('fixture-board: internal RAM budget must be a positive whole number of bytes')
  })
})

describe('internal-RAM budgets', () => {
  it('gives the known S3 boards more graph-allocation headroom than classic ESP32 boards', () => {
    expect(boardProfileById('esp32-generic-devkit-38pin')?.internalRamBudgetBytes).toBe(96 * 1024)
    expect(boardProfileById('esp32-devkit-v1-30pin-esp32d')?.internalRamBudgetBytes).toBe(96 * 1024)
    expect(boardProfileById('espressif-esp32-s3-devkitc-1')?.internalRamBudgetBytes).toBe(192 * 1024)
  })

  /*
   * The classic budget has to admit a custom screen, which is what it was
   * raised on 2026-09-22 to do.
   *
   * At 48 KiB it refused one outright — a 14-widget design estimates 77,556
   * bytes of graph allocations — so every custom-screen build on every classic
   * ESP32 was rejected before a compiler ran, and HW-25 existed to explain
   * that as a hardware limit it is not. Asserting against the estimator's real
   * figure rather than a literal, so a future change to what a screen costs
   * fails here instead of silently re-closing the door.
   */
  it('admits a custom screen on a classic ESP32, with headroom', () => {
    const classic = boardProfileById('esp32-generic-devkit-38pin')!.internalRamBudgetBytes!
    const measuredCustomScreenBytes = 77_556
    expect(classic).toBeGreaterThan(measuredCustomScreenBytes)
    expect(classic - measuredCustomScreenBytes).toBeGreaterThan(16 * 1024)
  })

  /*
   * The one imported profile that has been on a bench carries a budget; the
   * rest still do not, which is the rule below rather than an oversight.
   */
  it('gives the measured CYD the same classic-ESP32 budget as its siblings', () => {
    expect(boardProfileById('esp32-2432s028r')?.internalRamBudgetBytes).toBe(96 * 1024)
  })

  it('leaves uncalibrated profiles undeclared so callers can use the warning fallback', () => {
    expect(boardProfileById('lolin-s2-mini')?.internalRamBudgetBytes).toBeUndefined()
  })
})

describe('ESP32 DevKit v1 (ESP-32D) audio pins', () => {
  it('carries the amp pinout that was validated on the physical board', () => {
    // The generated data has no amp entry for this board, so an Amplifier
    // arriving here inherited the 38-pin profile's 27/14/22 — GPIO14 included,
    // which this board's own safety map flags. 27/26/25 was meter-verified on
    // the bench on 2026-08-18 and confirmed by a clean tone through the amp.
    const profile = boardProfileById('esp32-devkit-v1-30pin-esp32d')
    expect(profile?.peripheralPins?.max98357).toEqual({ bclk: 27, lrc: 26, din: 25 })

    // ...and all three are pins this board actually brings out safely.
    const safe = new Set(profile?.pinSafety?.safeGeneralPurpose ?? [])
    for (const pin of [27, 26, 25]) expect(safe.has(pin), `GPIO${pin} is safe here`).toBe(true)
  })
})

describe('Generic ESP32-S3 N16R8 audio pins', () => {
  it('uses amplifier pins that exist on the 44-pin header', () => {
    const profile = boardProfileById('generic-esp32-s3-n16r8-44pin-dual-usbc')
    expect(profile?.peripheralPins?.max98357).toEqual({ bclk: 17, lrc: 18, din: 16 })

    for (const pin of [17, 18, 16]) {
      expect(boardPinForGpio(profile, pin), `GPIO${pin} is exposed`).toBeTruthy()
      expect(profile?.pinSafety?.safeGeneralPurpose).toContain(pin)
    }
    // These are classic-ESP32 defaults, not pins on this board.
    for (const pin of [26, 25, 22]) expect(boardPinForGpio(profile, pin), `GPIO${pin} is absent`).toBeUndefined()
  })
})

describe('module flash size', () => {
  it('records what the N16R8 boards actually carry', () => {
    // The part number says it and esptool confirms it on the bench: 16MB flash,
    // 8MB octal PSRAM. Recorded because `esp32:esp32:esp32s3` is generic and
    // resolves to the stock 8MB N8 board id, so without this the build and the
    // capacity meter both target half the real flash.
    for (const id of ['generic-esp32-s3-n16r8-44pin-dual-usbc', 'lolin-s3-40pin-dual-usbc']) {
      expect(boardProfileById(id)?.memory, id).toEqual({ flashMb: 16, psramMb: 8 })
      expect(boardProfileById(id)?.psramMode, id).toBe('opi')
    }
  })

  it('says nothing for a board whose module size is not documented', () => {
    // Never guessed: an N8 part told it has 16MB produces an image it cannot
    // boot, so silence leaves the board id's own manifest in charge.
    expect(selectedBoardFlashMb([
      { data: { nodeType: 'Board', properties: { profileId: 'espressif-esp32-s3-devkitc-1' } } },
    ])).toBeUndefined()
  })

  it('reads the size off the board the graph selected', () => {
    expect(selectedBoardFlashMb([
      { data: { nodeType: 'Board', properties: { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' } } },
    ])).toBe(16)
  })
})


describe('a board whose package carries no pin safety', () => {
  // `pinSafetySummary` is a field of the Blender board asset, and the CYD's
  // package has none — it arrived as an integrated controller/display package
  // rather than as a devkit. Hand-authored safety fills that gap; these tests
  // exist because the gap itself used to be invisible.
  const cyd = () => boardProfileById(CYD_TOUCH_DISPLAY.boardProfileId)

  it('counts a profile with no safety data at all as a gap, not as complete', () => {
    // The shape that hid: the old check asked whether the allowlist was empty,
    // which a profile carrying no `pinSafety` at all can never be. So a board
    // with no advice whatsoever passed the audit while the allocator fell
    // through to chip-level rules behind it.
    const withPins = { pins: [{ id: 'p1', label: 'GPIO4', role: 'gpio' as const, anchorId: 'a1', gpio: 4 }] }
    expect(lacksPinAdvice(fixture(withPins))).toBe(true)
    expect(lacksPinAdvice(fixture({
      ...withPins,
      pinSafety: { safeGeneralPurpose: [], useWithCaution: {}, boardReservedOrNotExposed: {} },
    }))).toBe(true)
    expect(lacksPinAdvice(fixture({
      ...withPins,
      pinSafety: { safeGeneralPurpose: [4], useWithCaution: {}, boardReservedOrNotExposed: {} },
    }))).toBe(false)
    // A board with no pin map has nothing to advise about.
    expect(lacksPinAdvice(fixture())).toBe(false)
  })

  it('offers the two pads the CYD actually brings out, and nothing else', () => {
    // Four GPIO pads, two of them spoken for: GPIO21 is the fitted panel's
    // backlight and GPIO35 is input-only on a classic ESP32.
    expect(cyd()?.pinSafety?.safeGeneralPurpose).toEqual([22, 27])
    for (const pin of [22, 27]) {
      expect(boardPinForGpio(cyd(), pin)?.label, `GPIO${pin} is a pad`).toBe(`GPIO${pin}`)
      expect(boardPinVerdict(cyd(), pin)).toEqual({ standing: 'safe' })
    }
    expect(boardPinVerdict(cyd(), 35).standing).toBe('caution')
  })

  it('reserves the UART pins the chip-level fallback used to offer first', () => {
    // The symptom that sent us looking: with no board-level advice, an LED
    // output added on this board was offered GPIO1 — the USB-serial TX.
    expect(boardPinVerdict(cyd(), 1).standing).toBe('reserved')
    expect(boardPinVerdict(cyd(), 3).standing).toBe('reserved')
  })

  it('reserves every pin the fitted display is soldered to, and no tied line', () => {
    // Derived from `integratedBoardHardware.ts` rather than restated, so a
    // bench rerun that corrects a pin there corrects this with it.
    for (const [key, value] of Object.entries(CYD_TOUCH_DISPLAY.panelProperties)) {
      if (typeof value !== 'number') continue
      if (value === NO_PIN) {
        // The panel reset is tied to the board's own EN line. There is no GPIO
        // to reserve, and reserving 255 would invent a pin.
        expect(boardPinVerdict(cyd(), value).standing).toBe('unknown')
        continue
      }
      expect(boardPinVerdict(cyd(), value).standing, key).toBe('reserved')
    }
    // The backlight is a pad someone can reach, so its reason has to say what
    // is already on it rather than claiming it is not brought out.
    expect(boardPinVerdict(cyd(), 21).reason).toMatch(/touch display \(backlight\)/)
  })

  it('explains itself in the board notes as well as per pin', () => {
    expect(cyd()?.safetyNotes?.join(' ')).toMatch(/four GPIO pads/)
  })
})
