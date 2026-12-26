/** What stops an ESP-NOW Input from working on the board it is built for. */
import type { StudioNode } from '../state/graphStore'
import { isBoardLinkNodeType } from '../build/boardLinks'
import { espNowInputSettings, espNowInputsIn } from '../state/peripherals/espNowInput'
import { fqbnHasEspNow } from '../state/peripherals/networkCapability'
import type { GraphDiagnostic } from './graphDiagnostics'

export function espNowInputValidationIssues(nodes: readonly StudioNode[], selectedFqbn = ''): GraphDiagnostic[] {
  const inputs = espNowInputsIn(nodes)
  if (inputs.length === 0) return []
  const common = {
    severity: 'error' as const, nodeIds: inputs.map((node) => node.id),
    nodeLabel: String(inputs[0].data.label || 'ESP-NOW Input'),
  }
  const issues: GraphDiagnostic[] = []
  if (selectedFqbn && !fqbnHasEspNow(selectedFqbn)) {
    issues.push({
      ...common, id: 'esp-now-input-board', category: 'board',
      title: 'ESP-NOW Input needs an Espressif radio',
      message: 'ESP-NOW is a radio protocol of the ESP32 and ESP8266, and the selected board cannot receive it.',
      fix: 'Choose an ESP32 with a radio (classic, S2, S3, C3 or C6) or an ESP8266 in Board & Port.',
      action: 'choose-board',
    })
  }
  const channels = [...new Set(inputs.map((node) => espNowInputSettings(node.data.properties as Record<string, unknown>).channel))]
  if (channels.length > 1) {
    issues.push({
      ...common, id: 'esp-now-input-channel', category: 'board',
      title: 'ESP-NOW Input nodes are on different channels',
      message: `One board listens on one channel at a time, and these nodes ask for ${channels.join(' and ')}.`,
      fix: 'Give every ESP-NOW Input the same Channel, and use Value number to tell the values apart.',
    })
  }
  if (nodes.some((node) => isBoardLinkNodeType(String(node.data.nodeType)))) {
    issues.push({
      ...common, id: 'esp-now-input-link', category: 'board',
      title: 'ESP-NOW Input cannot share a board with a board link',
      message: 'This board already trades values with another board of the project over ESP-NOW, and that link holds the radio.',
      fix: 'Use the ESP-NOW Input on a board with no link, or have your own sketch send to that board only.',
    })
  }
  return issues
}
