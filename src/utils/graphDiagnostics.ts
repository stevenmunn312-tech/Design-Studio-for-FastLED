/*
 * The shape of a graph diagnostic (severity, category, action, repair) and the
 * two helpers every rule uses to word one. Split from validateGraph.ts, which
 * still exports all of it.
 */
import type { GroupRegistry } from '../state/evaluator/types'
import type { StudioNode } from '../state/graphStore'
import type { DisplayDocumentRegistry } from '../state/displays/displayDocument'
import type { PhonePageArt } from '../state/peripherals/phonePage/phonePageHtml'
import type { LedDriverChoice } from '../build/ledDrivers'
import { nodeDisplayLabel } from '../state/nodeLibrary'

export type GraphDiagnosticSeverity = 'error' | 'warning'

export type GraphDiagnosticCategory =
  | 'connection'
  | 'expression'
  | 'pins'
  | 'layout'
  | 'preview'
  | 'power'
  | 'memory'
  | 'board'
  | 'show'

/** Said after a panel's name when its screen design gives the Touch node's
 *  Controls nothing to carry; Graph Health keys its disconnect repair on it. */
export const NO_CONTROLS_TO_CARRY = "'s screen design has no transport controls for its Touch node's Controls to carry."

export type GraphDiagnosticAction =
  | 'open-node-library'
  | 'open-led-outputs'
  | 'open-audio-outputs'
  | 'add-audio-node'
  | 'connect-audio'
  | 'choose-board'
  | 'insert-map-range'
  | 'place-touch-control'
  | 'connect-template-controls'
  | 'move-pin'
  | 'move-i2c-pins'
  | 'open-board-settings'
  | 'connect-show-output'
  | 'add-pattern-collection'
  | 'route-controls-to-engine'
  | 'disconnect-touch-controls'
  | 'open-start-gallery'
  | 'lower-frame-rate'
  | 'raise-data-rate'
  | 'split-across-pins'
  | 'set-led-driver'
  | 'renew-board-link-key'
  | 'set-panel-layout'
  | 'add-rtc-module'
  | 'add-bench-part'
  | 'set-power-cap'
  | 'add-power-supply'
  | 'dismiss-supply-prompt'
  | 'set-i2c-address'
  | 'set-pins'

/**
 * Everything a repairing action needs to perform what it names.
 *
 * A discriminated union rather than an optional field per repair, so the
 * drawer's one handler stays exhaustive: adding a repair that forgets its
 * branch fails to compile instead of rendering a button that does nothing.
 * Only actions that *perform* something carry one — most diagnostics name a
 * fix the author has to aim themselves.
 */
export type GraphRepair =
  /** The wire to splice a Map Range into, and the domain the target reads. */
  | { kind: 'signal-range'; edgeId: string; outMin: number; outMax: number }
  /** The connected control to put on its screen, and the screen to put it on. */
  | { kind: 'place-touch-control'; displayId: string; widgetId: string }
  /** The panel whose template controls should be wired to its own source. */
  | { kind: 'connect-template-controls'; panelId: string }
  /** A part's pin to move to a free, safe pin on the chosen board. */
  | { kind: 'move-pin'; nodeId: string; propertyKey: string }
  | { kind: 'move-i2c-pins'; boardId?: string }
  /** The show engine to wire into the only LED output there is. */
  | { kind: 'connect-show-output'; engineId: string; outputId: string }
  /** The Audio node on the canvas to wire into a node's empty Audio input, or
   *  null to add one set to the board's own decoder first (no Audio node yet). */
  | { kind: 'connect-audio'; audioId: string | null; targetId: string }
  /** The Music Player to give a new, wired Pattern Collection. */
  | { kind: 'add-pattern-collection'; playerId: string }
  /** A Controls wire into an LED output to move onto the player engine's own
   *  Controls input, which carries the same lamp commands the player obeys. */
  | { kind: 'route-controls-to-engine'; edgeId: string; engineId: string }
  /** A Touch node whose Controls wire carries nothing, because its screen
   *  design has no template-placed controls left to put on it. */
  | { kind: 'disconnect-touch-controls'; touchId: string }
  /** The Board frame rate the wire can keep up with. */
  | { kind: 'set-frame-rate'; frameRate: number; boardId?: string }
  /** A clocked LED output's faster supported clock (`dataRateMhz`). */
  | { kind: 'set-data-rate'; nodeId: string; dataRateMhz: number }
  /** An LED output's chain split into lanes, with free pins for lanes 2..N. */
  | { kind: 'split-across-pins'; nodeId: string; dataLanes: number; lanePins: number[] }
  /** The Board LED driver to choose: a parallel one, or 'auto' to give a peripheral back. */
  | { kind: 'set-led-driver'; ledDriver: LedDriverChoice; boardId?: string }
  /** A board link with no key on this machine: make the project a new link
   *  key (and a link id, when it has none), which every linked board must
   *  then be flashed with. */
  | { kind: 'renew-board-link-key' }
  /** A Display Panel's fixed layout to switch to. */
  | { kind: 'set-panel-layout'; panelId: string; layout: string }
  /** A DS3231 to put on the board's bench, for the Clocks that read one. */
  | { kind: 'add-rtc-module'; boardId?: string }
  /** A DMX transceiver or MIDI interface to put on the board's bench, for the
   *  DMX512 or DIN node that reads it. */
  | { kind: 'add-bench-part'; nodeType: 'DmxTransceiver' | 'MidiInterface'; boardId?: string }
  /** The Board power cap to turn on, or lower, to what the user's supply allows. */
  | { kind: 'set-power-cap'; milliamps: number; boardId?: string }
  /** A Power Supply to put on the board's bench, for the user to rate. */
  | { kind: 'add-power-supply'; boardId?: string }
  /** Hide the "which supply" prompt for this project. */
  | { kind: 'dismiss-supply-prompt' }
  /** A strap address the part offers that nothing else on its I2C bus answers to. */
  | { kind: 'set-i2c-address'; nodeId: string; address: string }
  /** The only pins the sketch can drive this part on. */
  | { kind: 'set-pins'; nodeId: string; pins: Record<string, number> }

/** One button on a card: what it names, and the repair it performs. */
export interface GraphDiagnosticFix {
  action: GraphDiagnosticAction
  repair?: GraphRepair
}

export interface GraphDiagnostic {
  id: string
  severity: GraphDiagnosticSeverity
  category: GraphDiagnosticCategory
  title: string
  message: string
  fix: string
  /** Every item involved in the issue. Pin diagnostics open their hardware
   *  inspectors; graph diagnostics frame the set and select the first node. */
  nodeIds: string[]
  /** The wires at fault, when the problem is a connection rather than a
   *  node. Locating a card with these frames and lights the wires themselves,
   *  so a problem on one cable is not hunted for across every node it
   *  touches. */
  edgeIds?: string[]
  /** The screen design a card is about, so it can open that screen in the
   *  designer rather than framing the nodes around it. */
  screenDesignId?: string
  nodeLabel?: string
  propertyKey?: string
  action?: GraphDiagnosticAction
  /** Present only on diagnostics whose action performs a repair. */
  repair?: GraphRepair
  /** Further fixes after `action`, each its own button, for advice that has
   *  more than one way out (the wire-time card, `wireTimeAdvice`). */
  moreFixes?: GraphDiagnosticFix[]
}

export interface GraphDiagnosticOptions {
  groups?: GroupRegistry
  displayDocuments?: DisplayDocumentRegistry
  /** The loaded art of the Web Remote page designs, by design id. A page's size is not judged without all of its art. */
  phonePageArt?: Readonly<Record<string, PhonePageArt>>
  selectedFqbn?: string
  /** Group subgraphs terminate at GroupOutput rather than MatrixOutput. */
  target?: 'matrix' | 'group'
  /** Root hardware catalogue used by Audio nodes inside a nested group. */
  capabilityNodes?: readonly StudioNode[]
  /** The project answered Not now to "Tell the app which supply you have". */
  supplyPromptDismissed?: boolean
}

/**
 * A node's name as its header shows it: a bundled node is named after its
 * variant, so an LED output reads as its form (LED String), never as the
 * label it was stored with.
 */
export function nodeLabel(node: StudioNode): string {
  const label = String(node.data.label ?? node.data.nodeType)
  return nodeDisplayLabel(node.data.nodeType, node.data.properties ?? {}, label)
}

export function validationIssueMessage(issue: GraphDiagnostic): string {
  return `${issue.title}: ${issue.message} — ${issue.fix}`
}
