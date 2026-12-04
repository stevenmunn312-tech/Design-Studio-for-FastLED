// Hardware node definitions: the portless power, network, clock and DMX/MIDI
// interface parts. They
// carry no signal, live only in the hardware view and never in the sidebar
// (see isHardwareLibraryHiddenNodeType), and are found by scanning the graph.
import type { NodeDefinition } from '../../types'
import { NO_PIN } from '../../build/boards/boardGpio'
import { requireDefaultSpec } from '../../state/peripherals/partSpec'
import { PD_TRIGGER_PART_ID, pdTriggerSpec } from '../../state/peripherals/pdTrigger'
import { DEFAULT_POWER_CONVERTER_PART_ID, DEFAULT_SOURCE_VOLTAGE } from '../../state/peripherals/powerConverter'
import { DEFAULT_BATTERY_CELL_PART_ID } from '../../state/peripherals/battery'
import { DEFAULT_RTC_MODULE_PART_ID, RTC_MODULE_NODE_TYPE } from '../../state/peripherals/rtcModule'
import { GPIO_EXPANDER_NODE_TYPE } from '../../state/peripherals/gpioExpander'
import { ADC_EXPANDER_NODE_TYPE } from '../../state/peripherals/adcExpander'
import { I2C_MULTIPLEXER_NODE_TYPE } from '../../state/peripherals/i2cMultiplexer'
import { DMX_TRANSCEIVER_NODE_TYPE, DMX_TRANSCEIVER_PART_ID } from '../../state/peripherals/dmxTransceiver'
import { MIDI_DIN_PART_ID, MIDI_INTERFACE_NODE_TYPE } from '../../state/peripherals/midiSource'
import { POWER_SUPPLY_CURRENT_A, POWER_SUPPLY_NODE_TYPE, POWER_SUPPLY_VOLTAGE } from '../../state/peripherals/powerSupply'
import { CONTACTOR_NODE_TYPE, DEFAULT_CONTACTOR_PART_ID, MAINS_CIRCUIT_DEFAULTS } from '../../state/peripherals/contactor'

export const HARDWARE_DEFINITIONS: NodeDefinition[] = [
  {
    // A battery-backed real-time clock module: the bundled DS3231, or another
    // chip from the parts library. It carries no signal: a Clock set to Clock
    // module (saved as `DS3231`) reads it, the way Audio reads a Microphone, so time is read
    // in one place. Its I2C pins join the board's one Wire bus and come from
    // the board's default pair. See state/peripherals/rtcModule.ts.
    //
    // Config only, like SD Card: no ports, no evaluation, found by scanning.
    type: RTC_MODULE_NODE_TYPE,
    label: 'Clock Module',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: DEFAULT_RTC_MODULE_PART_ID,
      // Classic-ESP32 Wire defaults; adding the part and every board change
      // move it to the selected board's own I2C pair.
      sdaPin: 21,
      sclPin: 22,
    },
  },
  {
    // The RS-485 transceiver a DMX512 line arrives through. It carries no
    // signal: a DMX / Art-Net node set to DMX512 reads it, the way a Clock set
    // to DS3231 reads its module, so the universe arrives in one place. Its
    // three GPIOs come from the board's free pins; its UART from the allocator
    // (build/pins/uartAssignment.ts). See state/peripherals/dmxTransceiver.ts.
    //
    // Config only, like SD Card: no ports, no evaluation, found by scanning.
    type: DMX_TRANSCEIVER_NODE_TYPE,
    label: 'DMX Transceiver',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: DMX_TRANSCEIVER_PART_ID,
      // Classic-ESP32 fallbacks; adding the part and every board change hand
      // out free pins through its pin plan.
      dmxTxPin: 17,
      dmxRxPin: 16,
      dmxEnablePin: 21,
    },
  },
  {
    // The DIN MIDI jack. It carries no signal: every MIDI node set to DIN on
    // the board reads it through one shared reader, so the jack's bytes are
    // parsed once. Its RX GPIO comes from the board's free pins; its UART from
    // the allocator. See state/peripherals/midiSource.ts.
    //
    // Config only, like SD Card: no ports, no evaluation, found by scanning.
    type: MIDI_INTERFACE_NODE_TYPE,
    label: 'MIDI Interface',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: MIDI_DIN_PART_ID,
      midiRxPin: 16,
    },
  },
  {
    // Wired Ethernet for the sketch's network. It carries no signal: every
    // network user reaches the network through this module instead of Wi-Fi
    // when it is on the bench, still as the Board (its hostname and address).
    // See state/peripherals/ethernetModule.ts.
    //
    // Config only, like SD Card: no ports, no evaluation, found by scanning.
    type: 'EthernetModule',
    label: 'Ethernet',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: 'wiz850io-ethernet-module',
      // Classic-ESP32 fallbacks; adding the part and every board change hand
      // out free pins through its pin plan. Not HSPI's customary 12-15: the
      // module has the host to itself through the GPIO matrix, and GPIO12 and
      // GPIO15 are strapping pins — MISO held high on GPIO12 at reset selects
      // the wrong flash voltage. MISO, which only reads, takes input-only 35.
      sckPin: 25,
      mosiPin: 26,
      misoPin: 35,
      csPin: 32,
      intPin: 33,
      resetPin: 27,
    },
  },
  {
    // A supply the user already owns, rated with the figures off its label.
    // No part catalogue: any supply on hand can be entered. Each LED output
    // names the one feeding it (`poweredBy`). See state/peripherals/powerSupply.ts.
    //
    // Config only, like the converter: no ports, no evaluation, found by scanning.
    type: POWER_SUPPLY_NODE_TYPE,
    label: 'Power Supply',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      voltage: POWER_SUPPLY_VOLTAGE.default,
      ratedCurrentA: POWER_SUPPLY_CURRENT_A.default,
      // The relay channel or contactor that switches its mains feed, as a
      // channel reference; empty is always on. See build/power/mainsBanks.ts.
      switchedBy: '',
    },
  },
  {
    // A contactor switching a bank of supplies' mains feed. It carries no
    // signal and emits no firmware: a relay or Power Switch channel switches
    // its coil (`coilDriver`), and that channel's firmware is the contactor's.
    // Its breaker and mains voltage are the circuit the AC plan checks.
    // See state/peripherals/contactor.ts and build/power/mainsBanks.ts.
    type: CONTACTOR_NODE_TYPE,
    label: 'Contactor',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: DEFAULT_CONTACTOR_PART_ID,
      coilDriver: '',
      ...MAINS_CIRCUIT_DEFAULTS,
    },
  },
  {
    // A DC-DC converter from a higher-voltage source to 5 V. It carries no
    // signal: the Build Diagram reads the selected part's role to power either
    // the controller or the LED rail. See state/peripherals/powerConverter.ts.
    //
    // Config only, like SD Card: no ports, no evaluation, found by scanning.
    type: 'PowerConverter',
    label: 'DC-DC Converter',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: DEFAULT_POWER_CONVERTER_PART_ID,
      sourceVoltage: DEFAULT_SOURCE_VOLTAGE,
    },
  },
  {
    // Physical DC source. Cell count and exact cell are the only authored
    // facts; voltage, capacity, energy and current are derived from catalogue data.
    type: 'BatteryPack',
    label: 'Battery Pack',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: DEFAULT_BATTERY_CELL_PART_ID,
      series: 4,
      parallel: 1,
    },
  },
  {
    // One real pack board. Its catalogue block declares every function it has.
    type: 'BatteryModule',
    label: 'Pack Electronics',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: 'hx-4s-f30a-bms-balance',
    },
  },
  {
    // A USB-C PD trigger: the upstream DC source. It carries no signal; the
    // electrical plan reads the voltage it requests and checks it against the
    // converter it feeds. Config only, like the converter. See state/peripherals/pdTrigger.ts.
    type: 'PdTriggerSource',
    label: 'USB-C PD Trigger',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: PD_TRIGGER_PART_ID,
      requestedVoltage: String(requireDefaultSpec(pdTriggerSpec(PD_TRIGGER_PART_ID), 'PD trigger').defaultVoltageV),
    },
  },
  {
    // A GPIO expander on the board's I2C bus. Other parts name its pins in
    // place of the controller's (state/peripherals/gpioExpander.ts). No part is
    // bundled, so `partId` is always a library part's.
    //
    // Config only, like the DS3231: no ports, no evaluation, found by scanning.
    type: GPIO_EXPANDER_NODE_TYPE,
    label: 'GPIO Expander',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: '',
      i2cAddress: '',
      // Classic-ESP32 Wire defaults; adding the part and every board change
      // move it to the selected board's own I2C pair.
      sdaPin: 21,
      sclPin: 22,
    },
  },
  {
    // An external ADC on the board's I2C bus. Analog parts name its inputs in
    // place of the controller's analog pins (state/peripherals/adcExpander.ts).
    // No part is bundled, so `partId` is always a library part's.
    //
    // Config only, like the GPIO expander: no ports, no evaluation, found by scanning.
    type: ADC_EXPANDER_NODE_TYPE,
    label: 'ADC Expander',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: '',
      i2cAddress: '',
      sdaPin: 21,
      sclPin: 22,
    },
  },
  {
    // An I2C multiplexer on the board's I2C bus. Other I2C parts name one of its
    // channels as their bus (state/peripherals/i2cMultiplexer.ts). No part is
    // bundled, so `partId` is always a library part's.
    //
    // Config only, like the GPIO expander: no ports, no evaluation, found by scanning.
    type: I2C_MULTIPLEXER_NODE_TYPE,
    label: 'I2C Multiplexer',
    category: 'hardware',
    inputs: [],
    outputs: [],
    defaultProperties: {
      partId: '',
      i2cAddress: '',
      sdaPin: 21,
      sclPin: 22,
      // RESET is optional: the boards pull it up, so most leave it unwired.
      resetPin: NO_PIN,
    },
  },
]

export const HARDWARE_DESCRIPTIONS: Record<string, string> = {
  I2cMultiplexer: 'TCA9548A board that gives same-address I2C parts a bus each; a bench part.',
  AdcExpander: 'ADS1115 I2C board whose inputs carry knobs and analog sensors; a bench part.',
  GpioExpander: 'I2C board whose extra pins carry buttons, sensors and relays; a bench part.',
  RtcModule: 'Battery-backed clock for a Clock set to Clock module; a bench part.',
  DmxTransceiver: 'MAX485 RS-485 transceiver for a DMX node set to DMX512; a bench part.',
  MidiInterface: 'DIN MIDI jack for every MIDI node set to DIN; a bench part.',
  EthernetModule: 'Wired Ethernet for the board\'s whole network in place of Wi-Fi; a bench part.',
  PowerSupply: 'Your LED supply, rated from its label or a catalogue part.',
  Contactor: 'Switches a bank of supplies\' mains; a relay or MOSFET channel drives its coil.',
  PowerConverter: 'Converts a DC source to 5 V for the controller or LED rail.',
  BatteryPack: 'Defines a lithium pack from an exact cell and its series-parallel count.',
  BatteryModule: 'Adds pack protection, balancing, charging, or an integrated 5 V output.',
  PdTriggerSource: 'Asks a USB-C charger for a fixed voltage to feed a converter or load.',
}
