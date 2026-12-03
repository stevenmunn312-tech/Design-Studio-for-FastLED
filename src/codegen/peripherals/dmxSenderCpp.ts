import type { UartPort } from '../../build/pins/uartAssignment'
import { uartPortDeclarationCpp } from './uartPortCpp'

/*
 * DMX512 send on an ESP32 UART, with no library.
 *
 * A DMX packet is a break (the line held low for at least 92 µs), a mark of at
 * least 12 µs, a start code and the slots, at 250 kbaud 8N2. A UART cannot hold
 * its line low on request, so the break is a byte: one null sent at 90 kbaud is
 * low for its start bit and eight data bits, 100 µs, and its two stop bits are
 * a 22 µs mark. The port then returns to 250 kbaud for the start code and the
 * slots.
 *
 * The packet goes to the UART's transmit buffer and leaves in its interrupt, so
 * the sketch's loop waits only for the break, about 0.1 ms. A packet is sent at
 * most every 25 ms (40 a second, a full universe takes 22.7 ms), and the levels
 * are held in `_dmxTx` between packets, so a fixture keeps receiving what the
 * graph last set while a slow frame renders.
 *
 * One line per board (validation refuses a second transceiver), so the state
 * is plain statics and every DMX Fixture node writes its own slots of the one
 * packet. The transceiver's driver-enable pin is held high: the sketch only
 * sends. Only as many slots are sent as the fixtures use, and never fewer than
 * 24, the shortest packet DMX512 allows.
 */

/** The break byte's speed: nine low bits last 100 µs and two stop bits 22 µs. */
const BREAK_BAUD = 90000
const DMX_BAUD = 250000
/** The least time between two packets. */
const SEND_PERIOD_MS = 25

/** The transceiver on the bench as the sender drives it. */
export interface DmxSenderWiring {
  txPin: number
  enablePin: number
  ports: { twoUart: UartPort; oneUart: UartPort }
  /** How many slots the packet carries after its start code. */
  slots: number
}

export interface DmxSenderEmission {
  globals: string[]
  setup: string[]
  /** Called once a frame after the graph, so a packet carries every fixture's levels of one frame. */
  send: string[]
}

/** The slot of `_dmxTx` that DMX channel `channel` (from 1) is sent from; slot 0 is the start code. */
export function dmxSlotCpp(channel: number): string {
  return `_dmxTx[${channel}]`
}

/** The byte a float level from 0 to 1 is sent as (`dmxLevelByte` in the preview). */
export function dmxLevelCpp(expr: string): string {
  return `_dmxLevel(${expr})`
}

/**
 * `_dmxLevel`, shared by the line and the network senders: the generator emits
 * it once while either sends.
 */
export const DMX_LEVEL_CPP: readonly string[] = [
  'static inline uint8_t _dmxLevel(float level) {',
  '  return level > 0.0f ? (level < 1.0f ? (uint8_t)(level * 255.0f + 0.5f) : 255) : 0;',
  '}',
]

export function dmxSenderEmission(wiring: DmxSenderWiring | null): DmxSenderEmission {
  if (!wiring) return { globals: [], setup: [], send: [] }
  return {
    globals: [
      '// DMX512 sender: one universe on the DMX transceiver, sent from a UART (no library).',
      '#if defined(ESP32)',
      ...uartPortDeclarationCpp(wiring.ports, (port) => `static HardwareSerial _dmxOut(${port});`),
      '#endif',
      `static uint8_t _dmxTx[${wiring.slots + 1}] = {0};  // the start code, then ${wiring.slots} slots`,
      'static uint32_t _dmxTxLastMs = 0;',
      'static void _dmxSend() {',
      '#if defined(ESP32)',
      '  uint32_t now = millis();',
      `  if (now - _dmxTxLastMs < ${SEND_PERIOD_MS}u) return;`,
      '  _dmxTxLastMs = now;',
      '  _dmxOut.flush();                      // the packet before this one has left',
      `  _dmxOut.updateBaudRate(${BREAK_BAUD});`,
      '  _dmxOut.write((uint8_t)0);            // the break, and its stop bits the mark after it',
      '  _dmxOut.flush();',
      `  _dmxOut.updateBaudRate(${DMX_BAUD});`,
      '  _dmxOut.write(_dmxTx, sizeof(_dmxTx));',
      '#endif',
      '}',
    ],
    setup: [
      '#if defined(ESP32)',
      `  pinMode(${wiring.enablePin}, OUTPUT);`,
      `  digitalWrite(${wiring.enablePin}, HIGH);  // driver on: this board sends DMX`,
      '  _dmxOut.setTxBufferSize(1024);  // a whole packet, so sending it never holds the loop',
      `  _dmxOut.begin(${DMX_BAUD}, SERIAL_8N2, -1, ${wiring.txPin});  // RO is not read`,
      '#endif',
    ],
    send: ['  _dmxSend();'],
  }
}
