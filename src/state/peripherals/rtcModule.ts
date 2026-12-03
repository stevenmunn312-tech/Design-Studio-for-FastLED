import { boardLogicVolts, selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { partById } from '../../build/parts/partCatalogue'
import type { PartRtcSpec } from '../../build/parts/partCatalogue'
import type { StudioNode } from '../graphStore'
import { partIdOrDefault } from './partSpec'
import { rtcTimeSource } from './rtc'
import { DEFAULT_RTC_DEVICE } from './rtcDevices'

/**
 * The clock module: the bench part a Clock reads when its time source is the
 * module, the way the library Audio node reads a Microphone on the bench
 * (state/audio/audioCapabilities.ts). The source is saved as `DS3231`, the
 * only chip there was when the save format was fixed, and shown as "Clock
 * module"; which chip is read comes from the module's part (`rtcDevices.ts`).
 *
 * Time is read in one place, the Clock (`RTCInput`): it is a library node
 * with a time-source choice, and Compile Time, Manual and NTP need no part.
 * The module carries no signal of its own, only its I2C pins and which
 * breakout it is, so it is a hardware-only part like the SD card. One module
 * per board answers every Clock on that board set to it; each board of a
 * multi-board project reads the one in its own partition.
 */
export const RTC_MODULE_NODE_TYPE = 'RtcModule'
export const DEFAULT_RTC_MODULE_PART_ID = 'ds3231-rtc-module'

/** The part's rtc block; `null` for an unknown part (a missing id is the default part). */
export function rtcSpec(partId: unknown): PartRtcSpec | null {
  return partById(partIdOrDefault(partId, DEFAULT_RTC_MODULE_PART_ID))?.rtc ?? null
}

/** The Build Diagram subtitle: the chip the part carries, named from its block. */
export function rtcSubtitle(spec: PartRtcSpec): string {
  return `${spec.device} battery-backed I²C clock`
}

/** The clock module on the bench, the provider for every Clock set to it. */
export function rtcModuleIn<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T | null {
  return nodes.find((node) => node.data.nodeType === RTC_MODULE_NODE_TYPE) ?? null
}

/** The chip the bench's clock module carries; the DS3231 when there is no module or no known chip. */
export function rtcModuleDevice(nodes: readonly Pick<StudioNode, 'data'>[]): string {
  const module = rtcModuleIn(nodes)
  return (module ? rtcSpec((module.data.properties as Record<string, unknown>).partId)?.device : undefined) ?? DEFAULT_RTC_DEVICE
}

/**
 * The clock module when it runs from 5 V on a controller with 3.3 V I2C
 * lines: a DS1307, which keeps time only on 4.5 to 5.5 V, or any module whose
 * part names the 5 V rail. Its pull-ups then sit at 5 V on the controller's
 * bus pins. A 3.3 V module on a 5 V controller is not reported: its highs
 * clear a 5 V controller's input threshold, and the DS3231 parts say so.
 */
export function rtcModuleOverVoltage(nodes: readonly Pick<StudioNode, 'id' | 'data'>[], fqbn = ''): { moduleId: string; device: string } | null {
  const module = rtcModuleIn(nodes)
  if (!module) return null
  const partId = partIdOrDefault((module.data.properties as Record<string, unknown>).partId, DEFAULT_RTC_MODULE_PART_ID)
  if (partById(partId)?.supplyRail !== 'v5') return null
  if (boardLogicVolts(selectedPhysicalBoardProfile(nodes), fqbn) !== 3.3) return null
  return { moduleId: module.id, device: rtcModuleDevice(nodes) }
}

/** Whether a Clock reads the clock module. */
export function clockReadsModule(properties: Record<string, unknown> | undefined): boolean {
  return rtcTimeSource(properties) === 'DS3231'
}

/** The Clocks in `nodes` that read the clock module. */
export function moduleClocks<T extends Pick<StudioNode, 'data'>>(nodes: readonly T[]): T[] {
  return nodes.filter((node) => node.data.nodeType === 'RTCInput'
    && clockReadsModule(node.data.properties as Record<string, unknown>))
}
