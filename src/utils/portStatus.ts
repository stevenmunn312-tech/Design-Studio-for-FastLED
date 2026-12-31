// Pure display helper for the upload port, kept apart from the components the
// way capacityFormat.ts is, so every surface that names the port says the same
// thing and the wording is testable without mounting React.
//
// A port being *selected* and a board being *connected* on it are two facts.
// The selection is remembered per project and survives the board being
// unplugged; whether that address is present is only known from the helper's
// last port scan. Saying "COM6" alone for both let a remembered, absent port
// read as a ready one.
import type { BackendHealth, SerialPort } from './backendClient'

/**
 * - `checking` — the helper is still being probed, or no port scan has
 *   finished yet, so presence is not known.
 * - `offline` — the helper is unreachable; nothing can list ports.
 * - `none` — no port is selected.
 * - `disconnected` — a port is selected but the last scan did not find it.
 * - `connected` — the selected port was present in the last scan.
 */
export type PortState = 'checking' | 'offline' | 'none' | 'disconnected' | 'connected'

export interface PortStatus {
  state: PortState
  /** The selected address, or '' when none is. */
  address: string
  /** Short form for chips and headings: `COM6 · connected`,
   *  `COM6 selected · disconnected`, `No port selected`. */
  text: string
  /** One sentence for a readiness row or a tooltip. */
  detail: string
}

export interface PortStatusInput {
  helper: BackendHealth | null | undefined
  selectedPort: string
  ports: SerialPort[]
  /** False until the first port scan after the helper came up has returned;
   *  an empty list before then means "not asked yet", not "nothing there". */
  portsScanned: boolean
  /** Set when uploads go over the network: the board's address there, or null
   *  while its Network settings cannot be used. */
  networkHost?: string | null
}

/** The commonest reason a plugged-in board lists no port, and the one nothing
 *  on screen can show: a cable with no data wires. */
export const CHARGE_ONLY_CABLE_HINT = 'If it does not show up, try another cable: some USB cables only charge.'

/** Why a test, the Stream Receiver or Live Stream is off while uploads go over the network. */
export const USB_ONLY_NOTE = 'This works over USB only. Choose the board’s USB port in Board & Port first.'

function describeNetwork(helper: PortStatusInput['helper'], host: string | null): PortStatus {
  const text = 'Over the network'
  if (helper === null || helper?.ok === false) {
    return { state: 'offline', address: '', text: `${text} · build tools off`, detail: 'Start the build tools before Studio can upload over the network.' }
  }
  if (helper === undefined) return { state: 'checking', address: '', text: `${text} · checking`, detail: 'Looking for the build tools…' }
  if (!host) {
    return { state: 'none', address: '', text: `${text} · needs setup`, detail: 'Set a usable update password and address in the Board’s Network settings, or choose a USB port.' }
  }
  // Whether the board is there is asked when the upload starts.
  return {
    state: 'connected',
    address: host,
    text: `${text} · ${host}`,
    detail: `Uploads go over the network to ${host}. The board must already run a sketch uploaded over USB with Wireless updates on.`,
  }
}

export function describePort({ helper, selectedPort, ports, portsScanned, networkHost }: PortStatusInput): PortStatus {
  if (networkHost !== undefined) return describeNetwork(helper, networkHost)
  const address = selectedPort
  // A helper that answers but reports not-ok never scans ports either, so it is
  // as unable to answer as an absent one; treating it as "checking" would wait
  // on a scan that is never coming.
  if (helper === null || helper?.ok === false) {
    return address
      ? { state: 'offline', address, text: `${address} selected · build tools off`, detail: `${address} is selected, but the build tools are not running, so Studio cannot tell whether a board is connected to it.` }
      : { state: 'offline', address, text: 'No port · build tools off', detail: 'Start the build tools before Studio can list ports.' }
  }
  if (helper === undefined || !portsScanned) {
    return address
      ? { state: 'checking', address, text: `${address} selected · checking`, detail: `Scanning for serial ports to see whether ${address} is connected…` }
      : { state: 'checking', address, text: 'Checking ports', detail: 'Scanning for serial ports…' }
  }
  if (!address) {
    return ports.length
      ? { state: 'none', address, text: 'No port selected', detail: 'Pick the board’s USB/serial port.' }
      : { state: 'none', address, text: 'No port selected', detail: `No board is connected. Plug the board in over USB, then refresh ports. ${CHARGE_ONLY_CABLE_HINT}` }
  }
  const present = ports.find((port) => port.address === address)
  if (!present) {
    return {
      state: 'disconnected',
      address,
      text: `${address} selected · disconnected`,
      detail: `${address} is selected but no board is connected to it. Plug the board in, then refresh ports. ${CHARGE_ONLY_CABLE_HINT}`,
    }
  }
  const name = present.label || address
  return { state: 'connected', address, text: `${name} · connected`, detail: `${name} is connected.` }
}
