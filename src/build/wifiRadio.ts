import type { StudioNode } from '../state/graphStore'
import { usesNetwork } from '../codegen/peripherals/networkCpp'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import { isBoardLinkNodeType } from './boardLinks'

/**
 * Whether the sketch built from `nodes` brings the Wi-Fi radio up: a network
 * user not carried by a cable, or a board link (which starts the Wi-Fi driver
 * for ESP-NOW whatever else is wired). With the radio up, ESP32 ADC2 pads
 * cannot read analog, so validation and pin pickers both ask this.
 */
export function wifiRadioUsedIn(nodes: readonly StudioNode[]): boolean {
  return (nodes.some(usesNetwork) && !wiredNetworkIn(nodes))
    || nodes.some((node) => isBoardLinkNodeType(String(node.data.nodeType)))
}
