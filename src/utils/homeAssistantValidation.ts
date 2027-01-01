/**
 * The Home Assistant node, judged once for the deploy gate and Graph Health:
 * what stops it working on the board it is built for (errors), and what
 * leaves it working less than it looks (warnings).
 *
 * The broker is this machine's, kept with the Board's Wi-Fi
 * (state/peripherals/mqttBroker.ts), so its cards belong to the Board and
 * open its settings. A missing address is a warning: the sketch is correct
 * without it, with no MQTT client and the light at its start values.
 */
import type { StudioEdge, StudioNode } from '../state/graphStore'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { networkBoardIn } from '../state/peripherals/boardNetwork'
import { wiredNetworkIn } from '../state/peripherals/ethernetModule'
import {
  HOME_ASSISTANT_CONTROLS_PORT, homeAssistantNodesIn, homeAssistantSettings, homeAssistantShowEngines,
} from '../state/peripherals/homeAssistant'
import { patternSetSources } from '../state/patterns/patternSets'
import { asSlideshowOrder } from '../state/patterns/patternSlideshow'
import { mqttBrokerIn, mqttHostProblem, mqttLoginProblem } from '../state/peripherals/mqttBroker'
import { fqbnHasMqttClient, fqbnHasWifi } from '../state/peripherals/networkCapability'
import { nodeLabel, type GraphDiagnostic } from './graphDiagnostics'

export function homeAssistantValidationIssues(
  nodes: StudioNode[], edges: readonly StudioEdge[], selectedFqbn = '',
): GraphDiagnostic[] {
  const lights = homeAssistantNodesIn(nodes)
  if (lights.length === 0) return []
  const issues: GraphDiagnostic[] = []

  if (lights.length > 1) {
    issues.push({
      id: 'home-assistant-count', severity: 'error', category: 'connection',
      title: 'Only one Home Assistant node can run on a board',
      message: `${lights.length} Home Assistant nodes are in the graph, but a board is one light in Home Assistant, named after its own address.`,
      fix: 'Keep one Home Assistant node and wire its outputs wherever they are needed.',
      nodeIds: lights.map((node) => node.id), nodeLabel: 'Home Assistant nodes',
    })
  }

  if (selectedFqbn) {
    const selected = selectedPhysicalBoardProfile(nodes)?.label ?? selectedFqbn
    const card = {
      severity: 'error' as const, category: 'board' as const, action: 'choose-board' as const,
      nodeIds: lights.map((node) => node.id), nodeLabel: nodeLabel(lights[0]),
    }
    if (!fqbnHasMqttClient(selectedFqbn)) {
      issues.push({
        ...card, id: 'home-assistant-board',
        title: 'Home Assistant needs an ESP32',
        message: `The node talks to the broker through the MQTT client built into the ESP32 core, which the selected board (${selected}) does not have.`,
        fix: 'Choose an ESP32, ESP32-S2, S3, C3 or C6 board in Board & Port.',
      })
    } else if (!fqbnHasWifi(selectedFqbn) && !wiredNetworkIn(nodes)) {
      issues.push({
        ...card, id: 'home-assistant-network',
        title: 'Home Assistant needs a network',
        message: `The selected board (${selected}) has no Wi-Fi radio, and the bench has no Ethernet link to reach the broker by.`,
        fix: 'Choose an ESP32 with Wi-Fi in Board & Port, or add an Ethernet module in Hardware.',
      })
    }
  }

  const board = networkBoardIn(nodes)
  const boardLabel = board ? nodeLabel(board) : 'Board'
  const broker = mqttBrokerIn(nodes)
  const brokerCard = {
    category: 'board' as const, action: 'open-board-settings' as const,
    // The Board: its network settings are where the broker is set.
    nodeIds: board ? [board.id] : [], nodeLabel: boardLabel,
  }
  if (!broker.host) {
    issues.push({
      ...brokerCard, id: 'home-assistant-broker-missing', severity: 'warning',
      title: 'Home Assistant has no MQTT broker yet',
      message: `${boardLabel} has no MQTT broker address on this computer, which is where it is kept, not in the project. Until it has one the sketch carries no MQTT client and the light stays at its start values.`,
      fix: 'Open the Board’s network settings and enter the address of the MQTT broker Home Assistant uses.',
    })
  }
  const fields: [id: string, what: string, problem: string | null][] = [
    ['host', 'MQTT broker address', mqttHostProblem(broker.host)],
    ['user', 'MQTT broker user name', mqttLoginProblem(broker.username)],
    ['password', 'MQTT broker password', mqttLoginProblem(broker.password)],
  ]
  for (const [id, what, problem] of fields) {
    if (!problem) continue
    issues.push({
      ...brokerCard, id: `home-assistant-broker-${id}`, severity: 'error',
      title: 'The MQTT broker settings need correcting',
      message: `${boardLabel}'s ${what} ${problem}.`,
      fix: 'Open the Board’s network settings and correct it.',
    })
  }

  for (const light of lights) {
    const read = new Set(edges.filter((edge) => edge.source === light.id).map((edge) => edge.sourceHandle ?? ''))
    // An unwired node is left out of the sketch, and says so as any other does.
    if (read.size === 0) continue
    const name = nodeLabel(light)
    const { effects } = homeAssistantSettings(light.data.properties as Record<string, unknown>)
    const card = { severity: 'warning' as const, category: 'connection' as const, nodeIds: [light.id], nodeLabel: name }
    if (!read.has('on') && !read.has('brightness')) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-power`,
        title: `${name} cannot turn the light off`,
        message: 'Neither On nor Brightness is wired, so the power switch in Home Assistant changes nothing on the board.',
        fix: 'Wire On into the LED output’s Enabled, or Brightness into its Brightness.',
      })
    }
    // Controls into a show makes the show's patterns the effects, and the
    // names typed on the node are then not the ones offered.
    const shows = read.has(HOME_ASSISTANT_CONTROLS_PORT) ? homeAssistantShowEngines(nodes, edges, light.id) : []
    const show = shows.at(0)
    if (read.has(HOME_ASSISTANT_CONTROLS_PORT) && !show) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-controls-idle`,
        title: `${name}’s Controls reach no show`,
        message: 'Controls carries the effect chosen in Home Assistant to a show, which plays that pattern. It is wired, but reaches no Pattern Slideshow or Music Player, so choosing an effect does nothing.',
        fix: 'Wire Controls into the Controls of a Pattern Slideshow or a Music Player, straight or through Player Controls.',
      })
    }
    if (shows.length > 1) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-shows`, nodeIds: [light.id, ...shows.map((entry) => entry.id)],
        title: `${name} drives more than one show`,
        message: `Controls reaches ${shows.map((entry) => nodeLabel(entry)).join(' and ')}. The light’s effects are the patterns of one show, so in the others an effect plays whatever sits at that position.`,
        fix: 'Wire Controls into one Pattern Slideshow or Music Player.',
      })
    }
    // A slideshow fed two sets plays Random in place of a Sequence, and plays the pattern chosen.
    if (show && asSlideshowOrder((show.data.properties as Record<string, unknown>).order) === 'Sequence'
      && !(show.data.nodeType === 'PatternSlideshow' && patternSetSources(nodes, edges, show.id).sets)) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-sequence`, nodeIds: [light.id, show.id],
        title: `${name} cannot choose a pattern in a Sequence`,
        message: `${nodeLabel(show)} is set to Sequence, which walks its own list of steps, so an effect chosen in Home Assistant is not played. The light still shows which pattern is on.`,
        fix: `Set Pattern Order on ${nodeLabel(show)} to Random, Sequential or Manual to choose its patterns from Home Assistant.`,
      })
    }
    if (show) continue
    if (read.has('effect') && effects.length === 0) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-no-effects`,
        title: `${name} has no effects to offer`,
        message: 'Effect is wired, but the node lists no effect names, so Home Assistant shows no effect list and Effect stays at 0.',
        fix: 'Type the effect names on the node, one a line, or wire Controls into a show to offer its patterns.',
      })
    }
    if (!read.has('effect') && effects.length > 0) {
      issues.push({
        ...card, id: `${light.id}-home-assistant-effects-unread`,
        title: `${name}’s effects are not wired`,
        message: 'The node lists effect names, but nothing reads Effect, so the sketch does not offer the list to Home Assistant.',
        fix: 'Wire Effect into a number input, such as a Palette Bank’s Index, or clear the list.',
      })
    }
  }
  return issues
}
