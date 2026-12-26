/*
 * Rules for shared buses and the parts on them: I2C addresses and multiplexer
 * channels, SPI, ADC channels and rails, GPIO expander pins, parts that do not
 * resolve, and sensor outputs a part cannot measure. Split from
 * validateGraph.ts, which still exports all of it.
 */
import type { StudioNode, StudioEdge } from '../state/graphStore'
import { tftTransportForProps, touchBusPinKeysForProps } from '../state/nodeLibrary'
import { fixedSpiPins, spiPinsUnreachable, unreachableSpiReason } from '../build/boards/boardSpiPins'
import { profileI2cDefault } from '../build/boards/boardI2cDefaults'
import { micFirmwareBackendForBoard, micFqbnForBoardProfile, micPinDefaultsForBoard } from '../build/pins/micPinDefaults'
import { boardTakesWirePins } from '../codegen/peripherals/wireBeginCpp'
import { powerMonitorAddress, powerMonitorAddressOptions } from '../state/peripherals/powerMonitor'
import { pwmDriverAddress } from '../state/peripherals/pwmDriver'
import { distanceSensorAddress, distanceSensorAddressOptions, distanceSensorBusIssues, distanceSensorSpec, distanceSensorTransport } from '../state/peripherals/distanceSensor'
import { resolveBuildMode } from '../state/upload/buildMode'
import { busAssignmentFor, formatI2cAddress, i2cAddressFor } from '../build/pins/busTopology'
import { integratedPinsFor, integratedSdSlotForBoard } from '../build/boards/integratedBoardHardware'
import { boardFamily } from '../build/power/powerCap'
import { describeUnresolved, unknownPartId, unresolvedNodeLabel, unresolvedNodes } from '../build/parts/partResolution'
import { partById } from '../build/parts/partCatalogue'
import { shownDesignId } from '../state/displays/transportDisplay'
import { expanderPinIssues, expanderPinUses, gpioExpanderChip, type ExpanderPinIssueId } from '../state/peripherals/gpioExpander'
import {
  adcChannelIssues, adcChannelUses, adcExpanderChip, adcRailIssues, type AdcChannelIssueId, type AdcRailIssue,
} from '../state/peripherals/adcExpander'
import { isPartPinRef } from '../build/parts/partReferences'
import {
  SEGMENT_I2C_ADDRESSES, formatSegmentI2cAddress, segmentControllerFor, segmentControllerIsI2c, segmentI2cAddress,
} from '../state/displays/segmentDisplay'
import {
  asTransportDisplayLayout, transportLayoutFits, transportLayoutForKind, type TransportDisplayLayout,
} from '../state/displays/transportDisplay'
import { asTftRotation, tftRotatedSize } from '../state/displays/tftSurface'
import { DISPLAY_SOURCE_NODE_TYPES } from '../state/displays/displaySignal'
import { tftControllerForProps } from '../state/nodeLibrary'
import {
  i2cMultiplexerAddress, i2cMultiplexerChip, i2cMultiplexers, muxChannelIssues, muxChannelPath, muxChannelUses, type MuxChannelIssueId,
} from '../state/peripherals/i2cMultiplexer'
import {
  formatLightSensorAddress, lightSensorAddress, lightSensorAddressOptions, lightSensorDevice, lightSensorTransport,
} from '../state/peripherals/lightSensor'
import { ANALOG_SENSOR_NODE_TYPE, analogSensorSpec } from '../state/peripherals/analogSensor'
import type { AdcExpanderChip } from '../build/parts/manifest/adcExpanderBlock'
import { DIGITAL_SENSOR_NODE_TYPE, digitalSensorSpec } from '../state/peripherals/digitalSensor'
import {
  environmentAddress, environmentAddressOptions, environmentMeasures, environmentSensorSpec, environmentTransport, formatEnvironmentAddress,
} from '../state/peripherals/environmentSensor'
import { motionVectorAddress, motionVectorAddressOptions, motionVectorMeasuresGyro, motionVectorSpec } from '../state/peripherals/motionVector'
import { touchPadAddress, touchPadAddressOptions, touchPadSpec } from '../state/peripherals/touchPad'
import { type GraphDiagnostic, nodeLabel, validationIssueMessage } from './graphDiagnostics'
import { i2cDevices, isValidPinNumber, selectedBoardProfile } from './boardPinValidation'

/**
 * I2C parts that cannot share the one bus the generated sketch starts.
 *
 * Two SDA/SCL pairs is legal wiring — an ESP32 has a second I2C host — but
 * every generator emits a single `Wire.begin`, so the devices on the other pair
 * simply never answer. That failure looks exactly like a bad solder joint from
 * the outside, which is why it is an error here rather than something to
 * discover with a multimeter.
 *
 * Any two I2C parts can disagree: this once asked only when a display was on
 * the bus, which was right while the RTC was the only other I2C part, and
 * stopped being right when a power monitor could sit beside it.
 */
/**
 * A wire from an Environment Sensor output its chip does not measure (humidity
 * on a BMP280, pressure on an AHT20 or SHT31). That output reads 0 for ever,
 * which looks like a dead sensor, so the wire is named.
 */
/**
 * A wire from a gyroscope output of an Accel & Gyro whose chip has none (a
 * LIS3DH). That output reads 0 for ever, so the wire is named.
 */
export function unmeasuredGyroOutputIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === 'MotionVectorInput')) {
    const spec = motionVectorSpec((sensor.data.properties as Record<string, unknown>).partId)
    if (!spec || motionVectorMeasuresGyro(spec)) continue
    if (!edges.some((edge) => edge.source === sensor.id && /^gyro[XYZ]$/.test(String(edge.sourceHandle)))) continue
    issues.push({
      id: `${sensor.id}-unmeasured-gyro`, severity: 'warning', category: 'connection',
      title: 'This sensor has no gyroscope',
      message: `${nodeLabel(sensor)} is ${/^[AEIOU]/.test(spec.device) ? 'an' : 'a'} ${spec.device}, an accelerometer only, so its three Gyro outputs always read 0.`,
      fix: 'Remove the wires from the Gyro outputs, or use a part with a gyroscope (an MPU-6050 or an LSM6DS3).',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor),
    })
  }
  return issues
}

export function unmeasuredEnvironmentOutputIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === 'EnvironmentInput')) {
    const spec = environmentSensorSpec((sensor.data.properties as Record<string, unknown>).partId)
    if (!spec) continue
    const measured = environmentMeasures(spec)
    for (const what of ['humidity', 'pressure'] as const) {
      if (measured[what] || !edges.some((edge) => edge.source === sensor.id && edge.sourceHandle === what)) continue
      issues.push({
        id: `${sensor.id}-unmeasured-${what}`, severity: 'warning', category: 'connection',
        title: `This sensor does not measure ${what}`,
        message: `${nodeLabel(sensor)} is ${/^[AEIOU]/.test(spec.device) ? 'an' : 'a'} ${spec.device}, which has no ${what} sensor, so its ${what} output always reads 0.`,
        fix: `Remove the wire from ${what}, or use a part that measures it (a BME280 measures all three).`,
        nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor),
      })
    }
  }
  return issues
}

export function i2cBusValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []

  // A monitor strapped to an address its board cannot select is a part the
  // firmware talks to and nothing answers, which reads as a dead sensor.
  for (const monitor of nodes.filter((node) => node.data.nodeType === 'PowerMonitorInput')) {
    const props = monitor.data.properties as Record<string, unknown>
    if (powerMonitorAddress(props) !== null) continue
    issues.push({
      id: `${monitor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Power monitor address is not one its jumpers can select',
      message: `${nodeLabel(monitor)} is set to ${String(props.i2cAddress)}, but this board answers only on ${powerMonitorAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose the address matching the board\'s A0/A1 solder jumpers.',
      nodeIds: [monitor.id], nodeLabel: nodeLabel(monitor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'DistanceInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (distanceSensorTransport(props.partId) !== 'i2c' || distanceSensorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Distance sensor address is not one this sensor answers on',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${distanceSensorSpec(props.partId)?.device ?? 'sensor'} answers only on ${distanceSensorAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose 0x29 for one sensor. To put more than one on the bus, give each a different address from 0x30 to 0x33 and wire its SHDN or XSHUT pin.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const issue of distanceSensorBusIssues(nodes.map((node) => ({
    id: node.id,
    label: nodeLabel(node),
    properties: node.data.properties as Record<string, unknown>,
  })))) {
    issues.push({
      id: `distance-bus-${issue.propertyKey}-${issue.nodeIds.join('-')}`,
      severity: 'error',
      category: 'pins',
      title: issue.title,
      message: issue.message,
      fix: issue.fix,
      nodeIds: issue.nodeIds,
      nodeLabel: 'Distance Sensor',
      propertyKey: issue.propertyKey,
    })
  }

  // The generic sensors are their catalogue part and nothing else: an id the
  // catalogue lacks (or one whose block is not this kind of sensor) has no
  // level, pull-up or calibration to generate from, and is never read as
  // some other part.
  for (const sensor of nodes.filter((node) => node.data.nodeType === DIGITAL_SENSOR_NODE_TYPE
    || node.data.nodeType === ANALOG_SENSOR_NODE_TYPE)) {
    const props = sensor.data.properties as Record<string, unknown>
    const digital = sensor.data.nodeType === DIGITAL_SENSOR_NODE_TYPE
    const spec = digital ? digitalSensorSpec(props.partId) : analogSensorSpec(props.partId)
    // A differential sensor is read across two ADC inputs; a controller pin reads one against ground.
    if (spec && !digital && analogSensorSpec(props.partId)?.differential && !isPartPinRef(props.pin)) {
      issues.push({
        id: `${sensor.id}-differential-pin`, severity: 'error', category: 'pins',
        title: `${nodeLabel(sensor)} needs an external ADC`,
        message: `${nodeLabel(sensor)} puts out the voltage between its S+ and S- pads, which can go below zero. A controller's analog pin reads one pad against ground, so it cannot read this part.`,
        fix: 'Add an ADC board (an ADS1115) and wire S+ and S- to one of its input pairs in the Hardware tab.',
        nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'pin',
      })
    }
    if (spec !== null) continue
    // A named id this version lacks is reported once, by the unknown-part rule.
    if (unknownPartId(sensor.data.nodeType, props) !== null) continue
    issues.push({
      id: `${sensor.id}-sensor-part`, severity: 'error', category: 'pins',
      title: `${digital ? 'Digital' : 'Analog'} sensor part is not available`,
      message: `${nodeLabel(sensor)} names the part "${String(props.partId ?? '')}", which this version of Design Studio does not have as a ${digital ? 'digital' : 'analog'} sensor, so it cannot say how to read the pin.`,
      fix: 'Replace it with a part from the Hardware shelf, or update Design Studio if the part needs a newer version.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'partId',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'LightInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (lightSensorTransport(props.partId) !== 'i2c' || lightSensorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: lightSensorDevice(props.partId) === 'BH1750FVI'
        ? 'Light sensor address is not one its ADDR pin can select'
        : 'Light sensor address is not one the part answers on',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${lightSensorDevice(props.partId) === 'BH1750FVI' ? 'BH1750' : lightSensorDevice(props.partId) ?? 'sensor'} answers only on ${lightSensorAddressOptions(props.partId).join(', ')}.`,
      fix: lightSensorDevice(props.partId) === 'BH1750FVI'
        ? `Choose ${formatLightSensorAddress(0x23)} with ADDR low, or ${formatLightSensorAddress(0x5c)} with ADDR tied high.`
        : `Choose ${lightSensorAddressOptions(props.partId).join(' or ')}: this chip has one fixed address.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'EnvironmentInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    const environmentSpec = environmentSensorSpec(props.partId)
    if (environmentTransport(props.partId) === 'gpio' || environmentAddress(props) !== null) continue
    const selectable = environmentAddressOptions(props.partId)
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Environment sensor address is not one the part can be set to',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${environmentSpec?.device ?? 'sensor'} answers only on ${selectable.join(', ')}.`,
      fix: environmentSpec?.device === 'BME280'
        ? `Choose ${formatEnvironmentAddress(0x77)} with SDO high, or ${formatEnvironmentAddress(0x76)} with SDO tied low.`
        : `Choose ${selectable.join(' or ')}, whichever the board's address strap is set to.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'MotionVectorInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (motionVectorAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Accel & Gyro address is not one its address strap can select',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${motionVectorSpec(props.partId)?.device ?? 'sensor'} answers only on ${motionVectorAddressOptions(props.partId).join(', ')}.`,
      fix: `Choose ${motionVectorAddressOptions(props.partId).join(' or ')}, to match the board's address pad.`,
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  for (const driver of nodes.filter((node) => node.data.nodeType === 'PwmDriverOutput')) {
    const props = driver.data.properties as Record<string, unknown>
    if (pwmDriverAddress(props) !== null) continue
    issues.push({
      id: `${driver.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'PWM Driver address is not one its jumpers can select',
      message: `${nodeLabel(driver)} is set to ${String(props.i2cAddress)}, but this PCA9685 is offered only on 0x40 to 0x6F.`,
      fix: 'Choose 0x40 with no jumpers bridged, or the address its A0 to A5 pads select.',
      nodeIds: [driver.id], nodeLabel: nodeLabel(driver), propertyKey: 'i2cAddress',
    })
  }

  for (const sensor of nodes.filter((node) => node.data.nodeType === 'TouchPadInput')) {
    const props = sensor.data.properties as Record<string, unknown>
    if (touchPadAddress(props) !== null) continue
    issues.push({
      id: `${sensor.id}-i2c-address`, severity: 'error', category: 'pins',
      title: 'Touch Pad address is not one its ADDR strap can select',
      message: `${nodeLabel(sensor)} is set to ${String(props.i2cAddress)}, but this ${touchPadSpec(props.partId)?.device ?? 'touch controller'} answers only on ${touchPadAddressOptions(props.partId).join(', ')}.`,
      fix: 'Choose 0x5A with ADDR on GND, 0x5B on 3V, 0x5C on SDA or 0x5D on SCL.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'i2cAddress',
    })
  }

  const devices = i2cDevices(nodes)
  // Where `Wire.begin` takes no pins, one part alone on another pair is silent.
  const defaults = boardTakesWirePins(nodes) ? undefined : profileI2cDefault(selectedBoardProfile(nodes))
  if (defaults) {
    const pair = `${defaults.sda.arduinoPin}/${defaults.scl.arduinoPin}`
    const moved = devices.filter((device) => device.uses.some((use) => {
      const role = busAssignmentFor(use.nodeType, use.propertyKey).role
      return (role === 'sda' && use.pin !== defaults.sda.arduinoPin)
        || (role === 'scl' && use.pin !== defaults.scl.arduinoPin)
    }))
    if (moved.length > 0) {
      issues.push({
        id: 'i2c-fixed-pins', severity: 'error', category: 'pins',
        action: 'move-i2c-pins', repair: { kind: 'move-i2c-pins' },
        title: "I2C parts are not on the board's I2C pins",
        message: `This board's I2C bus is fixed to SDA and SCL on GPIO ${pair}, so a part on other pins is never heard.`,
        fix: `Move the I2C parts to SDA ${defaults.sda.arduinoPin} and SCL ${defaults.scl.arduinoPin}.`,
        nodeIds: moved.map((device) => device.nodeId), nodeLabel: 'I2C bus',
      })
      return issues
    }
  }
  if (devices.length < 2) return issues
  const buses = new Map<string, { names: string[]; ids: string[] }>()
  for (const device of devices) {
    const role = (use: { nodeType: string; propertyKey: string }) =>
      busAssignmentFor(use.nodeType, use.propertyKey).role
    const sda = device.uses.find((use) => role(use) === 'sda')
    const scl = device.uses.find((use) => role(use) === 'scl')
    if (!sda || !scl) continue
    const key = `${sda.pin}/${scl.pin}`
    const named = nodes.find((node) => node.id === device.nodeId)
    const bus = buses.get(key) ?? { names: [], ids: [] }
    bus.names.push(named ? nodeLabel(named) : device.nodeType)
    bus.ids.push(device.nodeId)
    buses.set(key, bus)
  }
  if (buses.size < 2) return issues

  const described = [...buses]
    .map(([pins, bus]) => `${bus.names.join(' and ')} on SDA ${pins.split('/')[0]} / SCL ${pins.split('/')[1]}`)
    .join('; ')
  issues.push({
    id: 'i2c-split-bus', severity: 'error', category: 'pins',
    action: 'move-i2c-pins', repair: { kind: 'move-i2c-pins' },
    title: 'I2C parts are on more than one bus',
    message: `The generated sketch starts one I2C bus, but this build has ${buses.size}: ${described}.`,
    fix: 'Put every I2C part on the same SDA and SCL pins — sharing them is correct, and only the addresses have to differ.',
    nodeIds: [...buses.values()].flatMap((bus) => bus.ids),
    nodeLabel: 'I2C bus',
  })
  return issues
}

/**
 * A 3.3 V controller's ADC reference. A sensor that can swing above it, such as
 * a 5 V module, would clip or stress the pin (an ESP32 reads cleanly only up to
 * about 3.1 V with attenuation, so even a full 3.3 V output is near the limit).
 */
const ADC_REFERENCE_VOLTS_3V3 = 3.3

/**
 * An analog sensor whose output can go above what a 3.3 V board's ADC accepts.
 * A warning, not a blocker: a divider or a 3.3 V supply fixes it, and the part
 * may already be wired that way. 5 V families (AVR, Uno R4) and an unknown
 * board are left alone, since the reference there is not known to be lower.
 * A sensor on an external ADC's input is judged against that ADC's rail
 * instead (`adcRailValidationIssues`).
 */
export function analogSensorRangeIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
  const family = boardFamily(nodes, fqbn)
  if (family === 'avr' || family === 'renesas' || family === 'unknown') return []
  const issues: GraphDiagnostic[] = []
  for (const sensor of nodes.filter((node) => node.data.nodeType === ANALOG_SENSOR_NODE_TYPE)) {
    const props = sensor.data.properties as Record<string, unknown>
    const spec = analogSensorSpec(props.partId)
    if (!spec || spec.differential || isPartPinRef(props.pin) || spec.adcRange.maxVolts <= ADC_REFERENCE_VOLTS_3V3) continue
    issues.push({
      id: `${sensor.id}-adc-range`, severity: 'warning', category: 'pins',
      title: 'Analog sensor can output more than the pin accepts',
      message: `${nodeLabel(sensor)} can output up to ${spec.adcRange.maxVolts} V, but this board's analog pins accept ${ADC_REFERENCE_VOLTS_3V3} V at most. A reading above that clips, and a higher voltage can damage the pin.`,
      fix: 'Power the module from 3.3 V if it allows it, or put a voltage divider (for example 10 kΩ and 20 kΩ) between its output and the pin.',
      nodeIds: [sensor.id], nodeLabel: nodeLabel(sensor), propertyKey: 'pin',
    })
  }
  return issues
}

/**
 * Where an external ADC's rail does not suit the controller or the parts on its
 * inputs (state/peripherals/adcExpander.ts). Warnings with a plain fix.
 */
export function adcRailValidationIssues(nodes: StudioNode[], fqbn: string): GraphDiagnostic[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return adcRailIssues(nodes, fqbn).map((issue): GraphDiagnostic => {
    const adc = name(issue.adcId)
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<AdcRailIssue['id'], { title: string; message: string; fix: string; propertyKey: string }> = {
      logic: {
        title: `${adc} runs from ${issue.railVolts} V but the controller's I2C lines are ${issue.logicVolts} V`,
        message: `${adc}'s part is powered from ${issue.railVolts} V, so its SDA and SCL work at ${issue.railVolts} V. ${issue.railVolts > issue.logicVolts
          ? `Its pull-ups lift the controller's ${issue.logicVolts} V bus pins past their supply.`
          : `It may not read the controller's ${issue.logicVolts} V highs reliably.`}`,
        fix: `Use an ADC board powered from ${issue.logicVolts} V, or fit an I2C level shifter on SDA and SCL.`,
        propertyKey: 'partId',
      },
      sensor: {
        title: `${part} can output more than ${adc} accepts`,
        message: `${part} can output up to ${issue.maxVolts} V, but ${adc} runs from ${issue.railVolts} V and reads ${issue.railVolts} V at most. A reading above that clips, and an input past the ADC's supply can damage it.`,
        fix: `Power the sensor from ${issue.railVolts} V if it allows it, or put a voltage divider between its output and the ADC input.`,
        propertyKey: 'pin',
      },
      axes: {
        title: `${part}'s axes are read against different rails`,
        message: `One axis is on ${adc}, which runs from ${issue.railVolts} V, and the other is read at ${issue.railVolts === issue.logicVolts ? 'another rail' : `the controller's ${issue.logicVolts} V`}. The stick has one supply, so one axis stops short of full travel or drives its input past its supply.`,
        fix: 'Put both axes on the same ADC, or both on controller pins.',
        propertyKey: 'xPin',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-adc-rail-${issue.id}`, severity: 'warning', category: 'power',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: issue.id === 'logic' ? adc : part,
    }
  })
}

export function findI2cBusErrors(nodes: StudioNode[]): string[] {
  return i2cBusValidationIssues(nodes).map(validationIssueMessage)
}

/**
 * Panels a board with a fixed `SPI` cannot drive: the sketch calls a plain
 * `SPI.begin()`, so any clock and data pins but the core's own stay silent.
 */
function fixedSpiPanelIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const profile = selectedBoardProfile(nodes)
  const spi = fixedSpiPins(profile)
  if (!profile || !spi) return []
  const unreachable = spiPinsUnreachable(profile, spi)
  return nodes.flatMap((panel): GraphDiagnostic[] => {
    if (panel.data.nodeType !== 'TransportDisplay') return []
    const props = panel.data.properties as Record<string, unknown>
    if (tftTransportForProps(props) !== 'spi') return []
    const lines: [string, number][] = [['sckPin', spi.sck], ['mosiPin', spi.mosi]]
    // The digitiser reads back on MISO only when it sits on the panel's bus.
    if (partById(String(props.partId ?? ''))?.display?.touchController
      && touchBusPinKeysForProps(props).miso === 'misoPin') lines.push(['misoPin', spi.miso])
    const moved = lines.find(([key, hardware]) => props[key] !== hardware)
    if (!unreachable && !moved) return []
    return [{
      id: `${panel.id}-spi-fixed-pins`, severity: 'error', category: 'pins',
      title: `${nodeLabel(panel)} is not on the board's SPI pins`,
      message: unreachable
        ? unreachableSpiReason(profile, spi)
        : `The ${profile.label} drives SPI only on GPIO ${spi.sck} (SCK), ${spi.mosi} (MOSI) and ${spi.miso} (MISO).`,
      fix: unreachable
        ? 'Choose another board, or use a display that is not on SPI.'
        : `Set ${moved![0].replace('Pin', '').toUpperCase()} to GPIO ${moved![1]} on the panel.`,
      nodeIds: [panel.id], nodeLabel: nodeLabel(panel), ...(moved ? { propertyKey: moved[0] } : {}),
    }]
  })
}

/**
 * Parts on the board's SPI host whose clock and data pins disagree.
 *
 * The sketch drives every SPI client through the one `SPI` object
 * (`codegen/helpers/spiBusCpp.ts`): the first to start it sets SCK and MOSI,
 * and a later client can add only a MISO. A colour panel and an SD card on
 * two pin sets both pass the pin checks and then one of them is deaf: the
 * card does not mount, or the panel stays dark. Its own chip select is each
 * part's; the clock and data lines have to be shared.
 *
 * The clients: every colour panel on SPI (a parallel panel and an XPT2046 on
 * lines of its own are bit-banged, not on the host), and the SD card when the
 * build mounts it (a player or show build, or SD Video). The Ethernet module
 * shares the host only on a one-host chip, and has its own rule there.
 */
export function spiBusValidationIssues(nodes: StudioNode[], edges: StudioEdge[]): GraphDiagnostic[] {
  const pin = (value: unknown) => (typeof value === 'number' && isValidPinNumber(value) ? value : null)
  const fixed = fixedSpiPanelIssues(nodes)
  if (fixed.length > 0) return fixed
  const clients: { node: StudioNode; sck: number; mosi: number }[] = []
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = panel.data.properties as Record<string, unknown>
    if (tftTransportForProps(props) !== 'spi') continue
    const sck = pin(props.sckPin)
    const mosi = pin(props.mosiPin)
    if (sck !== null && mosi !== null) clients.push({ node: panel, sck, mosi })
  }
  const cardMounted = resolveBuildMode(nodes, edges).mode !== 'sketch'
    || nodes.some((node) => node.data.nodeType === 'SDVideo')
  const card = cardMounted ? nodes.find((node) => node.data.nodeType === 'SDCard') : undefined
  if (card) {
    const props = card.data.properties as Record<string, unknown>
    const sck = pin(props.sdSckPin)
    const mosi = pin(props.sdMosiPin)
    if (sck !== null && mosi !== null) clients.push({ node: card, sck, mosi })
  }
  const buses = new Map<string, typeof clients>()
  for (const client of clients) {
    const key = `${client.sck}/${client.mosi}`
    buses.set(key, [...(buses.get(key) ?? []), client])
  }
  if (buses.size < 2) return []
  const nodeIds = clients.map((client) => client.node.id)
  const described = [...buses.values()]
    .map((bus) => `${bus.map((client) => nodeLabel(client.node)).join(' and ')} on SCK ${bus[0].sck} / MOSI ${bus[0].mosi}`)
    .join('; ')
  // A CYD's card slot and panel are soldered to the board's two buses: there
  // are no pins to move, so the only advice is which part to leave out.
  const profile = selectedBoardProfile(nodes)
  const slot = profile ? integratedSdSlotForBoard(profile.id) : null
  const cardInSlot = !!card && !!profile && integratedPinsFor('SDCard', card.data.properties as Record<string, unknown>, profile.id) !== null
  if (slot && cardInSlot && profile) {
    return [{
      id: 'spi-split-bus', severity: 'error', category: 'pins',
      title: `The ${profile.label}'s card slot and panel are on separate SPI buses`,
      message: `The board wires its microSD slot and its panel to different SPI pins (${described}), and the generated sketch drives one SPI bus, so it cannot read the card while it draws on the panel.`,
      fix: 'Leave out the SD Card or the TFT Display in this build. A sketch that drives the second bus is not available yet.',
      nodeIds, nodeLabel: 'SPI bus',
    }]
  }
  return [{
    id: 'spi-split-bus', severity: 'error', category: 'pins',
    title: 'SPI parts are on more than one bus',
    message: `The generated sketch drives one SPI bus, which keeps the clock and data pins it starts on, but this build has ${buses.size}: ${described}.`,
    fix: 'Put every SPI part on the same SCK and MOSI pins (and MISO, where it reads) — sharing them is correct; each part keeps its own chip select.',
    nodeIds, nodeLabel: 'SPI bus',
  }]
}

export function findSpiBusErrors(nodes: StudioNode[], edges: StudioEdge[]): string[] {
  return spiBusValidationIssues(nodes, edges).map(validationIssueMessage)
}

/**
 * Nodes this version cannot build: a part it does not have, or a pin or I2C bus
 * on another part. One error card per reason, naming the node and the id.
 *
 * A real blocker for Upload, said plainly with a way out, never a guess: the
 * node is kept as saved, left out of the generated code, and the project opens
 * fine in a version that knows the part. `build/parts/partResolution.ts` is the
 * one rule every kind goes through.
 */
export function unresolvedPartValidationIssues(nodes: StudioNode[], edges: StudioEdge[] = []): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = [
    ...expanderPinValidationIssues(nodes), ...adcChannelValidationIssues(nodes), ...muxChannelValidationIssues(nodes),
    ...i2cSegmentDisplayValidationIssues(nodes),
    ...tftLayoutFitValidationIssues(nodes, edges),
  ]
  // A pin on a GPIO expander or an external ADC is judged above, with what is wrong with it.
  const onExpander = new Set([...expanderPinUses(nodes), ...adcChannelUses(nodes)].map((use) => `${use.nodeId}:${use.key}`))
  // So is the bus of a part on an I2C multiplexer channel.
  const onMultiplexer = new Set(muxChannelUses(nodes).map((use) => use.nodeId))
  for (const { node, reasons } of unresolvedNodes(nodes)) {
    for (const reason of reasons) {
      if (reason.kind === 'pin' && onExpander.has(`${node.id}:${reason.key}`)) continue
      if (reason.kind === 'bus' && onMultiplexer.has(node.id)) continue
      const { title, detail, fix } = describeUnresolved(reason)
      const label = unresolvedNodeLabel(node)
      const id = reason.kind === 'part'
        ? `${node.id}-unknown-part${reason.property === 'dataLinkPartId' || reason.property === 'levelShifterPartId' ? `-${reason.property}` : ''}`
        : reason.kind === 'pin' ? `${node.id}-part-pin-${reason.key}` : `${node.id}-part-bus`
      issues.push({
        id, severity: 'error', category: reason.kind === 'part' ? 'connection' : 'pins',
        title, message: `${label}: ${detail}.`, fix,
        nodeIds: [node.id], nodeLabel: label,
        propertyKey: reason.kind === 'part' ? reason.property : reason.key,
      })
    }
  }
  return issues
}

export function findUnresolvedPartErrors(nodes: StudioNode[], edges: StudioEdge[] = []): string[] {
  return unresolvedPartValidationIssues(nodes, edges).map(validationIssueMessage)
}

/**
 * A colour panel whose glass is too small for the layout its source draws. The
 * fixed layouts were composed for 240-pixel panels; Now Playing and Show
 * Status do not fit a 128x160 or 80x160 glass, and drawing one anyway would
 * address rows the panel does not have. A panel showing a Screen Design draws
 * that instead and is not judged here.
 */
export function tftLayoutFitValidationIssues(nodes: readonly StudioNode[], edges: readonly StudioEdge[]): GraphDiagnostic[] {
  const issues: GraphDiagnostic[] = []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const panel of nodes.filter((node) => node.data.nodeType === 'TransportDisplay')) {
    const props = panel.data.properties as Record<string, unknown>
    const controller = tftControllerForProps(props)
    if (!controller || shownDesignId(props) !== '') continue
    const wire = edges.find((edge) => edge.target === panel.id && edge.targetHandle === 'display')
    const source = wire ? byId.get(wire.source) : undefined
    const kind = source ? DISPLAY_SOURCE_NODE_TYPES[source.data.nodeType] : undefined
    const layout: TransportDisplayLayout = asTransportDisplayLayout(props.tftLayout) === 'Diagnostics'
      ? 'Diagnostics'
      : (kind ? transportLayoutForKind(kind, props.tftLayout) : null) ?? 'Waiting'
    const size = tftRotatedSize(controller, asTftRotation(props.tftRotation))
    if (transportLayoutFits(layout, size.width, size.height, controller.round)) continue
    issues.push({
      id: `${panel.id}-tft-layout-fit`, severity: 'error', category: 'connection',
      title: `${nodeLabel(panel)} is too small for ${layout}`,
      message: `${layout} needs more room than this ${size.width}x${size.height} panel has, so part of it would be drawn off the glass.`,
      fix: 'Wire a Clock, a Power Monitor or an LED output to it, turn the panel the other way, or draw a Screen Design made for its size.',
      nodeIds: [panel.id], nodeLabel: nodeLabel(panel), propertyKey: 'tftLayout',
    })
  }
  return issues
}

/**
 * A segment module on the I2C bus (an HT16K33 backpack): an address its pads
 * cannot select.
 */
function i2cSegmentDisplayValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const modules = nodes.filter((node) => node.data.nodeType === 'SegmentDisplay'
    && segmentControllerIsI2c(segmentControllerFor(partById(String((node.data.properties as Record<string, unknown>).partId ?? ''))?.display?.controller)))
  if (modules.length === 0) return []
  const issues: GraphDiagnostic[] = []
  for (const module of modules) {
    const props = module.data.properties as Record<string, unknown>
    if (segmentI2cAddress(props) !== null) continue
    issues.push({
      id: `${module.id}-i2c-address`, severity: 'error', category: 'pins',
      title: '7-segment display address is not one its pads can select',
      message: `${nodeLabel(module)} is set to ${String(props.i2cAddress)}, but an HT16K33 answers only on ${SEGMENT_I2C_ADDRESSES.map(formatSegmentI2cAddress).join(', ')}.`,
      fix: 'Choose the address matching the board’s A0 to A2 solder pads; 0x70 with none bridged.',
      nodeIds: [module.id], nodeLabel: nodeLabel(module), propertyKey: 'i2cAddress',
    })
  }
  return issues
}

/**
 * The parts on an I2C multiplexer channel, judged as one walk for the deploy
 * gate and Graph Health (state/peripherals/i2cMultiplexer.ts).
 *
 * Beside a missing multiplexer, a channel the chip lacks, a multiplexer loop
 * and one that cannot be reached, three address faults: two parts on one
 * channel answering on one address; a part behind a multiplexer sharing an
 * address with one in front of it (on the controller bus or a channel on the
 * way), which is heard whichever channel is open; and two multiplexers on
 * separate branches sharing an address, which the sketch cannot tell apart.
 */
function muxChannelValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = muxChannelUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  const faulty = muxChannelIssues(nodes)
  const issues = faulty.map((issue): GraphDiagnostic => {
    const mux = byId.get(issue.muxId)
    const chip = mux ? i2cMultiplexerChip(mux.data.properties as Record<string, unknown>) : null
    const part = name(issue.nodeId)
    const text: Record<MuxChannelIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is on an I2C multiplexer that is not on this board`,
        message: mux
          ? `${name(issue.muxId)} names no multiplexer part this version drives, or an address its pads cannot select, so there is no channel to open.`
          : 'The multiplexer it was wired to has been removed, or is on another board.',
        fix: 'Choose the controller bus or a multiplexer on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is on a channel the multiplexer does not have`,
        message: `${name(issue.muxId)} has ${chip?.channels ?? 0} channels, numbered from 0, and this is channel ${issue.channel}.`,
        fix: 'Choose one of the multiplexer’s own channels for it in the Hardware tab.',
      },
      loop: {
        title: `${part} is on a multiplexer loop`,
        message: `${name(issue.muxId)} sits, through its own channels, behind ${part}, so no channel on the way can be opened first.`,
        fix: 'Put the outermost multiplexer on the controller bus in the Hardware tab.',
      },
      upstream: {
        title: `${part} is behind a multiplexer that cannot be reached`,
        message: `${name(issue.muxId)} is itself on a channel that cannot be opened, so nothing behind it is heard.`,
        fix: `Fix the I2C bus of ${name(issue.muxId)} first.`,
      },
    }
    return {
      id: `${issue.nodeId}-i2c-multiplexer-${issue.id}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: [issue.nodeId], nodeLabel: part, propertyKey: 'i2cBus',
    }
  })

  const sound = uses.filter((use) => !faulty.some((issue) => issue.nodeId === use.nodeId))
  const addressOf = (id: string) => {
    const node = byId.get(id)
    return node ? i2cAddressFor(node.data.nodeType, node.data.properties as Record<string, unknown>) : null
  }
  // Each sound part by the channels opened to reach it, outermost first:
  // '' is the controller's own bus, the multiplexers on it among its parts.
  const keyOf = (hops: readonly { muxId: string; channel: number }[]) => hops.map((hop) => `${hop.muxId}#${hop.channel}`).join('/')
  const paths = new Map(sound.map((use) => {
    const node = byId.get(use.nodeId)
    return [use.nodeId, node ? muxChannelPath(nodes, node) ?? [] : []] as const
  }))
  const heard = new Map<string, Map<number, string>>([['', new Map()]])
  const hear = (key: string, address: number, nodeId: string) => {
    const at = heard.get(key) ?? new Map<number, string>()
    heard.set(key, at)
    if (!at.has(address)) at.set(address, nodeId)
  }
  for (const device of i2cDevices(nodes)) {
    const address = i2cAddressFor(device.nodeType, device.props)
    if (address !== null) hear('', address, device.nodeId)
  }
  for (const use of sound) {
    const address = addressOf(use.nodeId)
    if (address !== null) hear(keyOf(paths.get(use.nodeId) ?? []), address, use.nodeId)
  }
  const onChannel = new Map<string, string>()
  for (const use of sound) {
    const address = addressOf(use.nodeId)
    if (address === null) continue
    const part = name(use.nodeId)
    const path = paths.get(use.nodeId) ?? []
    // In front: the controller's bus, then each channel on the way. A part
    // there answers whichever channel further in is open.
    for (let depth = 0; depth < path.length; depth++) {
      const front = heard.get(keyOf(path.slice(0, depth)))?.get(address)
      if (front === undefined || front === use.nodeId) continue
      const where = depth === 0
        ? 'is on the controller bus'
        : `is on channel ${path[depth - 1].channel} of ${name(path[depth - 1].muxId)}, on the way to this one,`
      issues.push({
        id: `${use.nodeId}-i2c-multiplexer-address-in-front`, severity: 'error', category: 'pins',
        title: `${part} shares ${formatI2cAddress(address)} with a part in front of the multiplexer`,
        message: `${name(front)} ${where} and answers on ${formatI2cAddress(address)} too. A part in front of a multiplexer is heard whichever channel is open, so the two would answer together.`,
        fix: `Move ${name(front)} onto a channel of its own, or change the address of one of them.`,
        nodeIds: [use.nodeId, front], nodeLabel: part, propertyKey: 'i2cBus',
      })
      break
    }
    const slot = `${keyOf(path)}#${address}`
    const first = onChannel.get(slot)
    if (first === undefined) { onChannel.set(slot, use.nodeId); continue }
    issues.push({
      id: `${first}-${use.nodeId}-i2c-multiplexer-address-shared`, severity: 'error', category: 'pins',
      title: `${name(first)} and ${part} share a channel and an address`,
      message: `Both are on channel ${use.channel} of ${name(use.muxId)} and answer on ${formatI2cAddress(address)}.`,
      fix: 'Move one of them to a free channel.',
      nodeIds: [first, use.nodeId], nodeLabel: part, propertyKey: 'i2cBus',
    })
  }

  // The sketch names each multiplexer by its address, so two on separate
  // branches may not share one either. Two on one way in are the findings
  // above, and two on the controller's bus the general address clash.
  const muxKeys = new Map<number, { id: string; key: string }>()
  for (const mux of i2cMultiplexers(nodes)) {
    if (faulty.some((issue) => issue.nodeId === mux.id)) continue
    const address = i2cMultiplexerAddress(mux.data.properties as Record<string, unknown>)
    if (address === null) continue
    const key = keyOf(paths.get(mux.id) ?? [])
    const first = muxKeys.get(address)
    if (!first) { muxKeys.set(address, { id: mux.id, key }); continue }
    const related = (outer: string, inner: string) => outer === '' || inner === outer || inner.startsWith(`${outer}/`)
    if (related(first.key, key) || related(key, first.key)) continue
    const part = nodeLabel(mux)
    issues.push({
      id: `${first.id}-${mux.id}-i2c-multiplexer-address-reused`, severity: 'error', category: 'pins',
      title: `${name(first.id)} and ${part} are multiplexers on one address`,
      message: `Both answer on ${formatI2cAddress(address)}. They sit on separate channels, but the sketch tells each multiplexer which channel to open by its address.`,
      fix: 'Bridge a different address on one of them.',
      nodeIds: [first.id, mux.id], nodeLabel: part, propertyKey: 'i2cAddress',
    })
  }
  return issues
}

/**
 * The channels parts name on an external ADC, judged as one walk for the
 * deploy gate and Graph Health (state/peripherals/adcExpander.ts), as the
 * pins on a GPIO expander are below.
 */
/** An ADC's input pairs for a message: "A0 and A1, A0 and A3, ..." (S+ first). */
function pairList(chip: AdcExpanderChip | null): string {
  if (!chip) return 'none this version knows'
  return chip.differentialPairs.map(([positive, negative]) => `${chip.channelLabels[positive]} and ${chip.channelLabels[negative]}`).join(', ')
}

function adcChannelValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = adcChannelUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return adcChannelIssues(nodes).map((issue): GraphDiagnostic => {
    const adc = byId.get(issue.adcId)
    const chip = adc ? adcExpanderChip(adc.data.properties as Record<string, unknown>) : null
    const input = chip?.channelLabels[issue.channel] ?? `channel ${issue.channel}`
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<AdcChannelIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is wired to an external ADC that is not on this board`,
        message: adc
          ? `${name(issue.adcId)} names no ADC part this version drives, so there is no chip to read.`
          : 'The ADC it was wired to has been removed, or is on another board.',
        fix: 'Choose a controller analog pin or an ADC on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is wired to an input the ADC does not have`,
        message: `${name(issue.adcId)} has ${chip?.channels ?? 0} inputs, numbered from 0, and this is input ${issue.channel}.`,
        fix: 'Choose one of the ADC’s own inputs for it in the Hardware tab.',
      },
      shared: {
        title: `${issue.nodeIds.map(name).join(' and ')} share ${input}`,
        message: `Both are wired to ${input} of ${name(issue.adcId)}. An input carries one part.`,
        fix: 'Move one of them to a free input.',
      },
      pair: {
        title: `${part}'s S+ and S- are not an input pair`,
        message: `${part} reads the voltage between its S+ and S- pads, which ${name(issue.adcId)} measures only across one of its input pairs: ${pairList(chip)}.`,
        fix: 'Choose S+ and S- from one of those pairs in the Hardware tab.',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-adc-expander-${issue.id}-${issue.key}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: part, propertyKey: issue.key,
    }
  })
}

/**
 * The pins parts name on a GPIO expander, judged as one walk for the deploy
 * gate and Graph Health (state/peripherals/gpioExpander.ts).
 *
 * Each is an error, because the part is left out of the sketch until it is
 * put right. Every build reads an expander: the ordinary sketch directly, a
 * show and a music player through their control graph.
 */
function expanderPinValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const uses = expanderPinUses(nodes)
  if (uses.length === 0) return []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const name = (id: string) => { const node = byId.get(id); return node ? nodeLabel(node) : id }
  return expanderPinIssues(nodes).map((issue): GraphDiagnostic => {
    const expander = byId.get(issue.expanderId)
    const chip = expander ? gpioExpanderChip(expander.data.properties as Record<string, unknown>) : null
    const pin = chip?.pinLabels[issue.pin] ?? `pin ${issue.pin}`
    const part = name(issue.nodeIds[issue.nodeIds.length - 1])
    const text: Record<ExpanderPinIssueId, { title: string; message: string; fix: string }> = {
      missing: {
        title: `${part} is wired to a GPIO expander that is not on this board`,
        message: expander
          ? `${name(issue.expanderId)} names no expander part this version drives, so there is no chip to read.`
          : 'The expander it was wired to has been removed, or is on another board.',
        fix: 'Choose a controller pin or an expander on this board for it in the Hardware tab.',
      },
      range: {
        title: `${part} is wired to a pin the expander does not have`,
        message: `${name(issue.expanderId)} has ${chip?.pins ?? 0} pins, numbered from 0, and this is pin ${issue.pin}.`,
        fix: 'Choose one of the expander’s own pins for it in the Hardware tab.',
      },
      'output-only': {
        title: `${part} cannot be read on ${pin}`,
        message: `${pin} of ${name(issue.expanderId)} is an output only on this chip, so an input wired to it always reads the same.`,
        fix: 'Move it to another pin of the expander.',
      },
      split: {
        title: `${part} has to be wholly on one GPIO expander`,
        message: 'A keypad is scanned a column at a time, so every row and column line has to be on the same expander, or every one on the controller.',
        fix: 'Move the rest of its row and column pins to the same expander in the Hardware tab, or all of them back to controller pins.',
      },
      'sink-only': {
        title: `${part} needs more current than ${name(issue.expanderId)} gives at high`,
        message: 'Its input is switched on by a high level, and this expander only pulls a pin low: high is a weak pull-up that cannot drive it.',
        fix: 'Wire it to a controller pin or an MCP23017, or use an active-low module.',
      },
      shared: {
        title: `${issue.nodeIds.map(name).join(' and ')} share ${pin}`,
        message: `Both are wired to ${pin} of ${name(issue.expanderId)}. A pin carries one part.`,
        fix: 'Move one of them to a free pin.',
      },
    }
    return {
      id: `${issue.nodeIds.join('-')}-gpio-expander-${issue.id}-${issue.key}`, severity: 'error', category: 'pins',
      ...text[issue.id], nodeIds: issue.nodeIds, nodeLabel: part, propertyKey: issue.key,
    }
  })
}

/**
 * A Teensy or STM32 microphone is captured on the I2S block's own pads, which
 * the sketch cannot move.
 */
export function fixedI2sPinValidationIssues(nodes: StudioNode[]): GraphDiagnostic[] {
  const fqbn = micFqbnForBoardProfile(selectedBoardProfile(nodes))
  const backend = fqbn ? micFirmwareBackendForBoard(fqbn) : undefined
  if (!fqbn || (backend !== 'fastled-teensy' && backend !== 'stm32-i2s')) return []
  const fixed = micPinDefaultsForBoard(fqbn)!
  return nodes.flatMap((mic): GraphDiagnostic[] => {
    if (mic.data.nodeType !== 'MicInput') return []
    const props = mic.data.properties as Record<string, unknown>
    if (Object.entries(fixed).every(([key, pin]) => props[key] === pin)) return []
    return [{
      id: `${mic.id}-i2s-fixed-pins`, severity: 'error', category: 'pins',
      action: 'set-pins', repair: { kind: 'set-pins', nodeId: mic.id, pins: { ...fixed } },
      title: `${nodeLabel(mic)} is not on the board's I2S pins`,
      message: `This board receives I2S only with WS on GPIO ${fixed.i2sWs}, SCK on GPIO ${fixed.i2sSck} and SD on GPIO ${fixed.i2sSd}.`,
      fix: 'Wire the microphone to those pins and set them on the part.',
      nodeIds: [mic.id], nodeLabel: nodeLabel(mic),
    }]
  })
}

export function findFixedI2sPinErrors(nodes: StudioNode[]): string[] {
  return fixedI2sPinValidationIssues(nodes).map(validationIssueMessage)
}
