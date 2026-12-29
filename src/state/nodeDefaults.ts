// Per-node-type default property overrides, persisted to localStorage. Some
// nodes (MicInput, MatrixOutput — see their "Set Default" checkbox in
// StudioNode.tsx) let the user pin their current settings as the starting
// point for future nodes of that type, since those properties are almost
// always hardware-specific (pins, chipset, board wiring) and rarely change
// once dialled in for a given rig.

import { create } from 'zustand'
import { micPinDefaultsForSelectedBoard } from '../build/pins/micPinDefaults'
import { useUploadStore } from './upload/uploadStore'
import { profileI2cDefault } from '../build/boards/boardI2cDefaults'
import { boardOffersPins } from '../build/boards/boardPinPolicy'
import { sdSpiPinsForBoard } from '../build/pins/sdPinDefaults'
import type { PhysicalBoardProfile } from '../build/boards/boardProfiles'

const KEY = 'design-studio-for-fastled.node-defaults.v1'
const MIC_KEY = 'design-studio-for-fastled.mic-defaults-by-board.v1'

function sanitizeProperties(nodeType: string, properties: Record<string, unknown>): Record<string, unknown> {
  const sanitized = { ...properties }
  // Master brightness is the Board's, on FastLED's 0-255. The LED output
  // briefly offered its own slider, which resolved through the shared 0-1
  // `brightness` meta. Removing the control is not enough on its own: a saved
  // default outlives the project that created it and must not recreate a stale
  // controller property on every new fixture.
  // The output's own blackout and dimmer go the same way, for a different
  // reason: they are runtime state rather than rig wiring. "Set Default" pins
  // the pins, chipset and geometry a bench keeps, and a fixture left dark or
  // dimmed for one show must not start every future output that way.
  if (nodeType === 'MatrixOutput') {
    delete sanitized.brightness
    delete sanitized.enabled
    delete sanitized.outputBrightness
  }
  return sanitized
}

function load(key = KEY, fixedNodeType?: string): Record<string, Record<string, unknown>> {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.entries(parsed).map(([nodeType, properties]) => [
        nodeType,
        properties && typeof properties === 'object'
          ? sanitizeProperties(fixedNodeType ?? nodeType, properties as Record<string, unknown>)
          : {},
      ])
    )
  } catch {
    return {}
  }
}

function persist(overrides: Record<string, Record<string, unknown>>, key = KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(overrides))
  } catch {
    // Quota exceeded or private-mode storage disabled — keep the in-memory copy.
  }
}

interface NodeDefaultsState {
  overrides: Record<string, Record<string, unknown>>
  /** MicInput is hardware wiring, so its remembered settings are isolated by
   * upload target rather than sharing the global per-node-type bucket. */
  micOverridesByFqbn: Record<string, Record<string, unknown>>
  /** The one node whose later edits each saved default follows. A type can be
   *  placed many times (LED outputs), and only that node may rewrite it. */
  ownerByType: Record<string, string>
  setDefault: (nodeType: string, properties: Record<string, unknown>, fqbn?: string, nodeId?: string) => void
  clearDefault: (nodeType: string, fqbn?: string) => void
}

const OWNER_KEY = 'design-studio-for-fastled.node-default-owners.v1'

function loadOwners(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(OWNER_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed as Record<string, string> : {}
  } catch {
    return {}
  }
}

function persistOwners(owners: Record<string, string>) {
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify(owners))
  } catch {
    // As persist(): keep the in-memory copy.
  }
}

const loadedOverrides = load()
const loadedMicOverrides = load(MIC_KEY, 'MicInput')

function targetFqbn(fqbn?: string): string {
  return fqbn ?? useUploadStore.getState().selectedFqbn
}

export const useNodeDefaults = create<NodeDefaultsState>((set) => ({
  overrides: loadedOverrides,
  micOverridesByFqbn: loadedMicOverrides,
  ownerByType: loadOwners(),

  setDefault: (nodeType, properties, fqbn, nodeId) =>
    set((s) => {
      if (nodeType === 'MicInput') {
        const board = targetFqbn(fqbn)
        const micOverridesByFqbn = {
          ...s.micOverridesByFqbn,
          [board]: sanitizeProperties(nodeType, properties),
        }
        persist(micOverridesByFqbn, MIC_KEY)
        return { micOverridesByFqbn }
      }
      const overrides = { ...s.overrides, [nodeType]: sanitizeProperties(nodeType, properties) }
      persist(overrides)
      if (!nodeId || s.ownerByType[nodeType] === nodeId) return { overrides }
      const ownerByType = { ...s.ownerByType, [nodeType]: nodeId }
      persistOwners(ownerByType)
      return { overrides, ownerByType }
    }),

  clearDefault: (nodeType, fqbn) =>
    set((s) => {
      if (nodeType === 'MicInput') {
        const board = targetFqbn(fqbn)
        if (!(board in s.micOverridesByFqbn)) return s
        const micOverridesByFqbn = { ...s.micOverridesByFqbn }
        delete micOverridesByFqbn[board]
        persist(micOverridesByFqbn, MIC_KEY)
        return { micOverridesByFqbn }
      }
      if (!(nodeType in s.overrides)) return s
      const overrides = { ...s.overrides }
      delete overrides[nodeType]
      persist(overrides)
      const ownerByType = { ...s.ownerByType }
      delete ownerByType[nodeType]
      persistOwners(ownerByType)
      return { overrides, ownerByType }
    }),
}))

/** Resolve the properties a newly created node of `nodeType` should start
 *  with, layered lowest to highest:
 *
 *  1. the library's hardcoded default;
 *  2. defaults that depend on the selected board (MicInput's I2S pins — the
 *     library's are ESP32-S3 pads that don't exist on half the ESP32 family);
 *  3. the custom default pinned via "Set Default", which always wins because
 *     the user chose it for their own rig.
 *
 *  Layering rather than replacing means properties added to the library after
 *  a pin was saved still reach new nodes. */
/**
 * Properties the hardware view owns, stripped out of a saved default.
 *
 * `form` says what the output physically is, and only placing a part decides
 * that. A default carrying one would hand every new output the shape of
 * whichever part happened to be on the bench when the user pressed save —
 * which is exactly how the starters came to load as LED Strings.
 *
 * Filtered on read rather than on save, so a default that already carries one
 * stops applying immediately instead of waiting to be re-saved.
 */
const HARDWARE_OWNED_KEYS = new Set([
  'form', 'sdaPin', 'sclPin', 'sdCsPin', 'sdSckPin', 'sdMisoPin', 'sdMosiPin',
])

function withoutHardwareOwned(override: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!override) return {}
  return Object.fromEntries(Object.entries(override).filter(([key]) => !HARDWARE_OWNED_KEYS.has(key)))
}

export function resolveDefaultProperties(
  nodeType: string,
  libraryDefault: Record<string, unknown> | undefined,
  // The board a part is being added to, when the caller knows it. Lets a
  // microphone start on the pins this exact board exposes rather than the
  // chip-level FQBN guess.
  boardProfile?: PhysicalBoardProfile,
): Record<string, unknown> {
  const state = useNodeDefaults.getState()
  const fqbn = useUploadStore.getState().selectedFqbn
  const override = nodeType === 'MicInput'
    ? state.micOverridesByFqbn[fqbn]
    : state.overrides[nodeType]
  const rtcPins = nodeType === 'RtcModule' || nodeType === 'PowerMonitorInput' || nodeType === 'EnvironmentInput'
    || nodeType === 'MotionVectorInput' || nodeType === 'TouchPadInput' || nodeType === 'PwmDriverOutput' || nodeType === 'GpioExpander' || nodeType === 'AdcExpander' || nodeType === 'I2cMultiplexer'
    // A protected switch's rheostat joins the bus; a bare MOSFET board never reads the pair.
    || nodeType === 'PowerSwitchOutput'
    ? profileI2cDefault(boardProfile)
    : undefined
  const sdSpiPins = nodeType === 'SDCard' ? sdSpiPinsForBoard(boardProfile, fqbn) : null
  const preferred = nodeType === 'MicInput'
    ? micPinDefaultsForSelectedBoard(boardProfile)
    : rtcPins
      ? { sdaPin: rtcPins.sda.arduinoPin, sclPin: rtcPins.scl.arduinoPin }
      : sdSpiPins
        ? {
            sdCsPin: sdSpiPins.cs,
            sdSckPin: sdSpiPins.sck,
            sdMisoPin: sdSpiPins.miso,
            sdMosiPin: sdSpiPins.mosi,
          }
        : undefined
  // A custom board offers only the pins it defines; a chip default it does
  // not bring out is left to the library default and reported, not adopted.
  const boardDefault = preferred && boardOffersPins(boardProfile, preferred) ? preferred : undefined
  return sanitizeProperties(nodeType, {
    ...(libraryDefault ?? {}),
    ...(boardDefault ?? {}),
    ...withoutHardwareOwned(override),
  })
}

/** Whether a node's "set default" box is ticked: it is the node the saved
 *  default follows, or it holds every value that default hands a new node. */
export function isNodeSavedDefault(
  state: Pick<NodeDefaultsState, 'overrides' | 'ownerByType'>,
  nodeType: string,
  nodeId: string,
  properties: Record<string, unknown>,
): boolean {
  const override = state.overrides[nodeType]
  if (!override) return false
  if (state.ownerByType[nodeType] === nodeId) return true
  return Object.entries(withoutHardwareOwned(override))
    .every(([key, value]) => JSON.stringify(properties[key]) === JSON.stringify(value))
}

export function hasCustomNodeDefault(nodeType: string, fqbn?: string): boolean {
  const state = useNodeDefaults.getState()
  return nodeType === 'MicInput'
    ? targetFqbn(fqbn) in state.micOverridesByFqbn
    : nodeType in state.overrides
}
