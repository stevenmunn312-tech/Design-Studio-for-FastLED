// The manifest format a part must be stamped with.
//
// Format 1 is what releases 1.0.0 to 1.0.5 read, format 2 what 1.1.0 and 1.2.0
// read, and format 3 came with 1.3.0. Earlier releases accept some
// facts and then ignore them: a part that depends on one would load there and
// be built wrongly, with no warning. Such a part is stamped with a later
// format, which every release refuses as "needs a newer app".
//
// Each rule below names one fact an earlier release drops. A new part type or
// chip needs no rule: the type registry already refuses it. The importer
// (scripts/assets/import-part-assets.py, `required_manifest_version`) stamps by
// the same rules, and `validatePartManifest` refuses a manifest stamped lower
// than these say, so a mis-stamped part cannot be published.

import { APA102_FAMILY } from '../../../state/output/chipsetOptions'
import type { PartBlockKey } from './blockSpecs'

/**
 * The address a node of each type starts on in format-1 releases, which keep it
 * when a part is chosen. A part that lists this address but ships on another
 * would be read at the wrong one there.
 */
const FORMAT_1_NODE_ADDRESS: Partial<Record<PartBlockKey, number>> = {
  environmentSensor: 0x77,
  lightSensor: 0x23,
  motionVectorSensor: 0x68,
  touchPad: 0x5a,
  powerMonitor: 0x40,
  pwmDriver: 0x40,
  distanceSensor: 0x29,
}

/** Format-1 releases divide every Echo line; one at or below this must not be divided. */
const ECHO_DIVIDER_ABOVE_V = 3.6

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface RequiredManifestVersion {
  version: number
  /** The first fact that needs `version`; null when format 1 is enough. */
  reason: string | null
}

/** The highest LED rail format-1 releases plan; they call a higher one a malformed part. */
const FORMAT_1_MAX_LED_VOLTS = 12

export function requiredManifestVersion(manifest: Record<string, unknown>): RequiredManifestVersion {
  const led = manifest.ledOutput
  // First, as the highest format: releases that read format 2 take the part and refuse its Build Diagram.
  if (isObject(led) && typeof led.chipset === 'string' && APA102_FAMILY.has(led.chipset)) {
    return { version: 3, reason: `ledOutput.chipset ${led.chipset}: earlier versions do not plan a clock line` }
  }
  if (isObject(led) && typeof led.supplyVolts === 'number' && led.supplyVolts > FORMAT_1_MAX_LED_VOLTS) {
    return { version: 2, reason: `ledOutput.supplyVolts ${led.supplyVolts}: earlier versions plan 5 V and 12 V rails only` }
  }
  // Format-1 releases require all three ranges and call a block without one malformed.
  const environment = manifest.environmentSensor
  if (isObject(environment) && environment.i2cAddresses === undefined) {
    return { version: 2, reason: 'environmentSensor: earlier versions read every environment sensor over I2C' }
  }
  if (isObject(environment) && (environment.humidityMinPercent === undefined || environment.pressureMinHpa === undefined)) {
    return { version: 2, reason: 'environmentSensor: earlier versions need a humidity and a pressure range' }
  }
  if (manifest.pwmLedLoad !== undefined) {
    return { version: 2, reason: 'pwmLedLoad: earlier versions read every Power Switch part as a switch board' }
  }
  // Format-1 releases require a gyroscope range and call a block without one malformed.
  const motion = manifest.motionVectorSensor
  if (isObject(motion) && motion.gyroRangeDps === undefined) {
    return { version: 2, reason: 'motionVectorSensor: earlier versions need a gyroscope range' }
  }
  // Format-1 releases draw every panel's layouts to its corners.
  const panel = manifest.tftPanel
  if (isObject(panel) && panel.round === true) {
    return { version: 2, reason: 'tftPanel.round: earlier versions lay every panel out as a rectangle' }
  }
  const analog = manifest.analogSensor
  if (isObject(analog) && analog.differential === true) {
    return { version: 2, reason: 'analogSensor.differential: earlier versions read every analog sensor against ground' }
  }
  if (manifest.i2cMultiplexer !== undefined) {
    return { version: 2, reason: 'i2cMultiplexer: earlier versions have no part type for it' }
  }
  if (manifest.adcExpander !== undefined) {
    return { version: 2, reason: 'adcExpander: earlier versions have no part type for it' }
  }
  if (manifest.gpioExpander !== undefined) {
    return { version: 2, reason: 'gpioExpander: earlier versions have no part type for it' }
  }
  if (manifest.dmxFixture !== undefined) {
    return { version: 2, reason: 'dmxFixture: earlier versions read every DMX part as a transceiver' }
  }
  if (manifest.touchElectrode !== undefined) {
    return { version: 2, reason: 'touchElectrode: earlier versions read every touch part as a module with a digital output' }
  }
  const distance = manifest.distanceSensor
  if (isObject(distance) && distance.interface !== 'I2C'
    && typeof distance.echoVolts === 'number' && distance.echoVolts <= ECHO_DIVIDER_ABOVE_V) {
    return { version: 2, reason: `distanceSensor.echoVolts ${distance.echoVolts}: earlier versions divide every Echo line` }
  }
  for (const [block, nodeAddress] of Object.entries(FORMAT_1_NODE_ADDRESS)) {
    const spec = manifest[block]
    if (!isObject(spec) || typeof spec.defaultI2cAddress !== 'number') continue
    if (spec.defaultI2cAddress === nodeAddress) continue
    if (Array.isArray(spec.i2cAddresses) && spec.i2cAddresses.includes(nodeAddress)) {
      return { version: 2, reason: `${block}.defaultI2cAddress: earlier versions keep the node's own address` }
    }
  }
  return { version: 1, reason: null }
}
