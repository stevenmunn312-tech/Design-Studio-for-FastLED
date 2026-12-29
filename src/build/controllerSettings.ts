import type { StudioNode } from '../state/graphStore'
import { selectedPhysicalBoardProfile } from './boards/boardProfiles'
import { resolveLedProduct } from '../state/output/ledProduct'
import { FRAME_RATE } from './frameRate'
import { customLedRailVolts } from './power/ledRail'

export type PsramPolicy = 'auto' | 'on' | 'off'
export type SerialRoute = 'auto' | 'native' | 'uart'

/** Project-wide firmware/output policy owned by the singleton Board node. */

/**
 * The master level as the percentage the Board and the Control Deck show, so
 * it reads like every fixture's own dimmer. The node still stores FastLED's
 * native 0-255, which is what `setBrightness` takes.
 */
export function masterBrightnessPercent(level: number): number {
  return Math.round(Math.max(0, Math.min(255, level)) * 100 / 255)
}

/** The stored 0-255 level for a percentage typed or dragged in the UI. */
export function masterBrightnessLevel(percent: number): number {
  return Math.round(Math.max(0, Math.min(100, percent)) * 255 / 100)
}

export interface ControllerSettings {
  brightness: number
  overclock: number
  frameRate: number
  powerLimit: boolean
  volts: number
  milliamps: number
  usePsram: boolean
  psramPolicy: PsramPolicy
  psramMode: string
  /** Resolved boolean for consumers that cannot evaluate a serial route. */
  usbCdcOnBoot: boolean
  serialRoute: SerialRoute
  i2cSpeed: I2cSpeed
}

/**
 * The I2C bus clock. `400k` is fast mode, which every catalogued I2C part
 * supports and which cuts each read and each OLED flush to about a quarter of
 * the time. `100k` is standard mode, the Arduino cores' own default, for long
 * or unshielded wiring.
 */
export type I2cSpeed = '400k' | '100k'

/** The clock in hertz, or null at the cores' default, where nothing is emitted. */
export function i2cClockHz(speed: I2cSpeed): number | null {
  return speed === '400k' ? 400000 : null
}

export type BoardControllerProperties = Omit<ControllerSettings, 'usePsram' | 'usbCdcOnBoot'>

/** Properties persisted on the singleton Board node in the v1 graph format. */
export const DEFAULT_BOARD_CONTROLLER_PROPERTIES: BoardControllerProperties = {
  brightness: 128,
  overclock: 1,
  frameRate: FRAME_RATE.default,
  powerLimit: false,
  volts: 5,
  milliamps: 2000,
  psramPolicy: 'auto',
  psramMode: 'opi',
  serialRoute: 'auto',
  i2cSpeed: '400k',
}

/** Fully resolved defaults used by generators and Board-absent callers. */
export const DEFAULT_CONTROLLER_SETTINGS: ControllerSettings = {
  ...DEFAULT_BOARD_CONTROLLER_PROPERTIES,
  usePsram: false,
  // `auto` has no port to inspect at this layer, so its resolved value is false
  // until the upload/capacity path resolves the current connection.
  usbCdcOnBoot: false,
}

function psramPolicy(props: Record<string, unknown>): PsramPolicy {
  if (props.psramPolicy === 'auto' || props.psramPolicy === 'on' || props.psramPolicy === 'off') {
    return props.psramPolicy
  }
  return DEFAULT_BOARD_CONTROLLER_PROPERTIES.psramPolicy
}

function i2cSpeed(props: Record<string, unknown>): I2cSpeed {
  return props.i2cSpeed === '100k' || props.i2cSpeed === '400k' ? props.i2cSpeed : DEFAULT_BOARD_CONTROLLER_PROPERTIES.i2cSpeed
}

function serialRoute(props: Record<string, unknown>): SerialRoute {
  if (props.serialRoute === 'auto' || props.serialRoute === 'native' || props.serialRoute === 'uart') {
    return props.serialRoute
  }
  return DEFAULT_BOARD_CONTROLLER_PROPERTIES.serialRoute
}

/**
 * The supply voltage an LED output runs from: a named product's own, else the
 * Custom output's `supplyVolts` where its chipset is sold at that voltage, else
 * the chipset's usual rail (`customLedRailVolts`). FastLED sizes its power cap
 * as volts x milliamps, so the cap uses the strip's own voltage.
 */
export function ledSupplyVolts(chipset: unknown, partId?: unknown, supplyVolts?: unknown): number {
  const product = resolveLedProduct(partId)
  if (product) return product.spec.supplyVolts
  return customLedRailVolts(chipset, supplyVolts)
}

/** An output's rail, from its properties. */
export function ledOutputSupplyVolts(props: Record<string, unknown>): number {
  return ledSupplyVolts(props.chipset ?? 'WS2812B', props.partId, props.supplyVolts)
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback
}

/** Loaded v1 graphs always contain a Board. Board-absent callers receive the
 * safe defaults; LED outputs are fixtures and never own controller policy. */
export function controllerSettings(nodes: readonly StudioNode[]): ControllerSettings {
  const board = nodes.find((node) => node.data.nodeType === 'Board')
  const props = (board?.data.properties ?? {}) as Record<string, unknown>
  // Through the resolver, so a custom board's inherited PSRAM facts apply.
  const profile = selectedPhysicalBoardProfile(nodes)
  const selectedPsramPolicy = psramPolicy(props)
  const selectedSerialRoute = serialRoute(props)
  // One global cap serves every LED load: each output, and a Stereo VU Meter's
  // rails (the loads `ledLoads` counts). Mixed voltages take the lowest, which
  // dims earliest and so errs toward protecting the supply.
  const outputVolts = nodes
    .filter((node) => node.data.nodeType === 'MatrixOutput' || node.data.nodeType === 'StereoVuMeter')
    .map((node) => ledOutputSupplyVolts(node.data.properties as Record<string, unknown>))
  const automaticPsram = !!profile?.memory?.psramMb && !!profile.psramMode
  return {
    brightness: Math.round(number(props.brightness, DEFAULT_CONTROLLER_SETTINGS.brightness, 0, 255)),
    overclock: number(props.overclock, DEFAULT_CONTROLLER_SETTINGS.overclock, 1, 2),
    frameRate: Math.round(number(props.frameRate, DEFAULT_CONTROLLER_SETTINGS.frameRate, FRAME_RATE.min, FRAME_RATE.max)),
    powerLimit: props.powerLimit === true,
    volts: outputVolts.length ? Math.min(...outputVolts) : DEFAULT_CONTROLLER_SETTINGS.volts,
    milliamps: Math.round(number(props.milliamps, DEFAULT_CONTROLLER_SETTINGS.milliamps, 100, 100000)),
    usePsram: selectedPsramPolicy === 'on' || (selectedPsramPolicy === 'auto' && automaticPsram),
    psramPolicy: selectedPsramPolicy,
    psramMode: selectedPsramPolicy === 'auto' && profile?.psramMode
      ? profile.psramMode
      : typeof props.psramMode === 'string' && props.psramMode
        ? props.psramMode
        : DEFAULT_CONTROLLER_SETTINGS.psramMode,
    // Auto is resolved against the selected, currently-connected port by the
    // upload path. Keep this derived field deterministic for consumers that do
    // not have port identity available.
    usbCdcOnBoot: selectedSerialRoute === 'native',
    serialRoute: selectedSerialRoute,
    i2cSpeed: i2cSpeed(props),
  }
}

export function controllerNode(nodes: readonly StudioNode[]): StudioNode | undefined {
  return nodes.find((node) => node.data.nodeType === 'Board')
}

export function ledPropsWithController(
  outputProps: Record<string, unknown>,
  nodes: readonly StudioNode[],
): Record<string, unknown> {
  const settings = controllerSettings(nodes)
  return { ...outputProps, brightness: settings.brightness, overclock: settings.overclock }
}
