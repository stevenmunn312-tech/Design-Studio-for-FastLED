import { NODE_LIBRARY, PROPERTY_META, portColor } from '../nodeLibrary'
import { resolveDefaultProperties } from '../nodeDefaults'
import { LED_OUTPUT_FORM_LABELS, outputForm } from '../output/ledOutputForm'
import { MUSIC_PLAYER_BOARD_PROFILE_ID, isHardwareOnlyNodeType } from '../../build/hardware'
import { selectedPhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { retargetHardwarePins } from '../../build/pins/pinRetarget'
import { audioCapabilityIntent } from '../audio/audioCapabilities'
import { FIRST_BUTTON_HANDLE, buttonBankHandle, buttonBankOutputs, normalizeButtonBankEntries } from '../player/buttonBank'
import { WEB_REMOTE_NODE_TYPE, webRemoteOutputs, webRemotePortId } from '../peripherals/webRemote'
import { isPhoneDocument, phoneDocumentControls } from '../displays/phoneDocument'
import { IR_KIT_REMOTE_KEYS, irRemoteButtonHandle, irRemoteOutputs } from '../peripherals/irRemote'
import { estimatePowerLoad } from '../../utils/validateGraph'
import { powerSupplies } from '../peripherals/powerSupply'
import { createRootBoardNode } from '../boardNodes'
import { syncDisplayNodesInContent } from '../displayNodeSync'
import type { DisplayDocument, DisplayDocumentRegistry } from '../displays/displayDocument'
import { displayDocumentPorts } from '../displays/displayRegistry'
import { CUSTOM_DESIGN_LAYOUT } from '../displays/transportDisplay'
import { phoneShowStarterPage, phoneStarterPage, touchStarterScreen } from './starterScreens'
import type { StudioNode, StudioEdge } from '../graphStore'

export interface StarterTemplate {
  id: string
  name: string
  description: string
  completionSteps?: string[]
  /** The one starter a newcomer should begin with, featured first in the
   *  Start Gallery. Juggle, because it teaches the basic patch — pattern,
   *  wire, output — in two nodes and needs no hardware to see it work. */
  recommended?: boolean
  /** What to expect before loading: how involved it is, what works in the
   *  browser straight away, and what uploading it to a board takes. */
  guide: StarterGuide
  /** Whether loading this starter should request the live microphone. */
  activateMicrophone?: boolean
  /** Fill the starter's Pattern Collection on load with the starter show
   *  (`starterShowPatterns`: the Exceptional audio-reactive patterns), so a
   *  show starter opens with something lit rather than an empty collection
   *  and a black output. */
  showPatterns?: boolean
  /** Fill the starter's Pattern Collection on load with every bundled
   *  audio-reactive pattern (`starterPlayerPatterns`), in library order: the
   *  Music Player's full show, as its author plays it. */
  playerPatterns?: boolean
  /** Fill the starter's Pattern Collection on load with a few standard
   *  patterns (`starterSlideshowPatterns`), so a slideshow starter has
   *  something to step through before the user builds a pattern. */
  slideshowPatterns?: boolean
  /** Fill the starter's Pattern Collection on load with the six DemoReel100
   *  patterns (`starterDemoReelPatterns`), in the sketch's order. */
  demoReelPatterns?: boolean
  /** Add the bundled demo track to the starter's Music Library on load and
   *  analyse it, so its Performance Generator opens with a show to play. */
  demoTrack?: boolean
  /** The board profile this starter is built for. It opens on that board
   *  unless the open project's board is already of the same target family;
   *  any other board would open the starter on a list of blocked checks. */
  boardProfile?: string
  preview: {
    nodes: Array<{ id: string; label: string; category: string; col: number; row: number }>
    edges: Array<{ source: string; sourceHandle: string; target: string; targetHandle: string; color: string }>
  }
  build: () => BuiltStarter
}

export interface BuiltStarter {
  nodes: StudioNode[]
  edges: StudioEdge[]
  /** The screen designs its panels show, by document id. */
  displayDocuments: DisplayDocumentRegistry
}

/** A design per TFT Display or Web Remote, by the node's local id, made for the document id it is given. */
type StarterScreens = Record<string, (displayId: string) => DisplayDocument>

export type StarterLevel = 'First patch' | 'Easy' | 'Intermediate' | 'Advanced'

export interface StarterGuide {
  level: StarterLevel
  /** What you can do in the browser, with nothing plugged in. */
  preview: string
  /** The parts uploading it needs, derived from the starter's own hardware
   *  nodes (always led by the board), so the list cannot drift from the
   *  graph the starter actually builds. */
  hardware: string[]
  /** Anything else to have ready first — music files, songs to analyse. */
  before?: string[]
}

/** Every transition the Transition Pool offers. */
const ALL_TRANSITIONS = (PROPERTY_META.transitionType as { options: readonly string[] }).options

const LIBRARY_DEF = new Map(NODE_LIBRARY.map((d) => [d.type, d]))

/** A starter's parts in the words a shopping list would use. */
function starterHardware(specs: readonly NodeSpec[]): string[] {
  const parts = ['An ESP32 board']
  const count = (type: string) => specs.filter((spec) => spec.type === type).length
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)
  for (const spec of specs.filter((entry) => entry.type === 'MatrixOutput')) {
    const form = outputForm(spec.properties)
    parts.push(form === 'strip' ? 'An LED strip (WS2812B)' : form === 'hub75' ? 'A HUB75 panel' : 'An LED matrix (WS2812B)')
  }
  if (count('MicInput')) parts.push('An I2S microphone (INMP441)')
  if (count('PotInput')) parts.push(plural(count('PotInput'), 'A potentiometer', 'potentiometers'))
  // One Button node can hold several, so count its rows, not the nodes.
  const buttons = specs.filter((spec) => spec.type === 'ButtonBank')
    .reduce((sum, spec) => sum + Math.max(1, normalizeButtonBankEntries(spec.properties?.buttons).length), 0)
  if (buttons) parts.push(plural(buttons, 'A push button', 'push buttons'))
  if (count('EncoderInput')) parts.push('A rotary encoder')
  if (count('InfoDisplay')) parts.push('A small OLED screen')
  if (count('TransportDisplay')) parts.push('A touch screen (ILI9341 TFT with XPT2046 touch)')
  if (count('IRRemoteInput')) parts.push('An IR receiver module and its kit remote')
  if (count('EspNowInput')) parts.push('A second ESP board to send the value')
  if (count('SDCard')) parts.push('A microSD card module')
  if (count('Amplifier')) parts.push('An I2S amplifier and a speaker')
  return [...new Set(parts)]
}

// Horizontal chain layout — matches the spacing `spreadNodes` settles a fresh
// left-to-right graph into, so a template looks tidy without an explicit Tidy.
const COL_W = 260
const ROW_Y = 220

interface NodeSpec {
  /** Local id within the template — remapped to a fresh unique id on build(). */
  id: string
  type: string
  col: number
  row?: number
  properties?: Record<string, unknown>
}

interface EdgeSpec {
  source: string
  sourceHandle: string
  target: string
  targetHandle: string
}

/** An LED output's own blackout and dimmer, at the values an unwired output
 *  behaves as. A starter that wires a control to either states them, so the
 *  control opens lit and at full instead of dark. */
const LIT_OUTPUT = { enabled: true, outputBrightness: 1 }

const GUIDE_COLOR = '#74d7ff'
const TRY_COLOR = '#ffd166'

function tutorialNote(
  id: string,
  col: number,
  row: number,
  text: string,
  color = GUIDE_COLOR,
): NodeSpec {
  return { id, type: 'Comment', col, row, properties: { text, color } }
}

function template(
  options: Pick<StarterTemplate, 'id' | 'name' | 'description' | 'completionSteps' | 'recommended' | 'activateMicrophone' | 'showPatterns' | 'playerPatterns' | 'slideshowPatterns' | 'demoReelPatterns' | 'demoTrack' | 'boardProfile'> & {
    nodeSpecs: NodeSpec[]
    edgeSpecs: EdgeSpec[]
    screens?: StarterScreens
    level: StarterLevel
    preview: string
    before?: string[]
  },
): StarterTemplate {
  // A Touch Screen's outputs come from the design its panel shows, and a Web
  // Remote's from its page, not from the library.
  const screenPorts = Object.entries(options.screens ?? {}).flatMap(([id, design]) => {
    const document = design(id)
    return isPhoneDocument(document)
      ? webRemoteOutputs(phoneDocumentControls(document), false)
      : displayDocumentPorts(document).outputs
  })
  return {
    id: options.id,
    name: options.name,
    description: options.description,
    completionSteps: options.completionSteps,
    ...(options.recommended ? { recommended: true } : {}),
    ...(options.showPatterns ? { showPatterns: true } : {}),
    ...(options.playerPatterns ? { playerPatterns: true } : {}),
    ...(options.slideshowPatterns ? { slideshowPatterns: true } : {}),
    ...(options.demoReelPatterns ? { demoReelPatterns: true } : {}),
    ...(options.demoTrack ? { demoTrack: true } : {}),
    ...(options.boardProfile ? { boardProfile: options.boardProfile } : {}),
    guide: {
      level: options.level,
      preview: options.preview,
      hardware: starterHardware(options.nodeSpecs),
      ...(options.before?.length ? { before: options.before } : {}),
    },
    activateMicrophone: options.activateMicrophone,
    preview: {
      // Tutorial comments belong on the loaded canvas, but the gallery's tiny
      // graph map should stay focused on the actual signal path.
      nodes: options.nodeSpecs
        .filter((spec) => spec.type !== 'Comment'
          && !isHardwareOnlyNodeType(spec.type)
          && !['MicInput', 'LineInput'].includes(spec.type))
        .map((spec) => {
          const def = LIBRARY_DEF.get(spec.type)
          if (!def) throw new Error(`Unknown template node type: ${spec.type}`)
          return {
            id: spec.id,
            // The output's own title, so a starter built for a matrix says so —
            // Fire and Scrolling Text both teach the matrix specifically, and
            // Juggle is a run of tape.
            label: spec.type === 'MatrixOutput'
              ? LED_OUTPUT_FORM_LABELS[outputForm(spec.properties)]
              : def.label,
            category: def.category,
            col: spec.col,
            row: spec.row ?? 0,
          }
        }),
      edges: options.edgeSpecs.map((spec) => {
        const srcDef = LIBRARY_DEF.get(options.nodeSpecs.find((node) => node.id === spec.source)?.type ?? '')
        const srcPort = [...(srcDef?.outputs ?? []), ...screenPorts].find((port) => port.id === spec.sourceHandle)
        return {
          source: spec.source,
          sourceHandle: spec.sourceHandle,
          target: spec.target,
          targetHandle: spec.targetHandle,
          color: portColor(srcPort?.dataType ?? 'float'),
        }
      }),
    },
    build: () => buildGraph(options.nodeSpecs, options.edgeSpecs, options.screens),
  }
}

/*
 * Every starter pins its output `form` rather than taking the library default.
 *
 * `resolveDefaultProperties` layers the user's saved node defaults over the
 * library's, so once someone saves a MatrixOutput default for the strip on
 * their bench, every starter loads as a string — including Fire, which teaches
 * matching flame direction to how a matrix is mounted, and Scrolling Text,
 * which teaches how text fits the matrix. The form is part of the lesson, so
 * it is stated, not inherited. Dimensions are deliberately still inherited:
 * those are a fact about the user's hardware, not about the lesson.
 */
function buildGraph(nodeSpecs: NodeSpec[], edgeSpecs: EdgeSpec[], screens: StarterScreens = {}): BuiltStarter {
  const uid = Date.now()
  const idFor = (localId: string) => `${localId}-${uid}`

  // A design is a document of its own, under its node's id as
  // `createScreenDesignForPanel` and `createPhoneDesign` file one.
  const displayDocuments: DisplayDocumentRegistry = Object.fromEntries(
    Object.entries(screens).map(([id, design]) => [idFor(id), design(idFor(id))]))

  const bareNodes: StudioNode[] = nodeSpecs.map((spec) => {
    const def = LIBRARY_DEF.get(spec.type)
    if (!def) throw new Error(`Unknown template node type: ${spec.type}`)
    const properties = Object.fromEntries(Object.entries({
      ...resolveDefaultProperties(def.type, def.defaultProperties),
      ...(spec.properties ?? {}),
      ...(screens[spec.id] ? {
        displayId: idFor(spec.id),
        ...(def.type === WEB_REMOTE_NODE_TYPE ? {} : { tftLayout: CUSTOM_DESIGN_LAYOUT }),
      } : {}),
    }).map(([key, value]) => [
      key,
      typeof value === 'string' && value.startsWith('$') ? idFor(value.slice(1)) : value,
    ]))
    return {
      id: idFor(spec.id),
      type: 'studioNode',
      position: { x: spec.col * COL_W, y: ROW_Y + (spec.row ?? 0) * 180 },
      hidden: ['MicInput', 'LineInput'].includes(spec.type),
      selectable: !['MicInput', 'LineInput'].includes(spec.type),
      draggable: !['MicInput', 'LineInput'].includes(spec.type),
      data: {
        label: def.label,
        nodeType: def.type,
        category: def.category,
        properties,
        inputs: def.inputs,
        // A Button mints its outputs from its properties, the way
        // `loadGraph` derives them, or `build()` hands back a graph whose
        // edges leave sockets its own node does not declare.
        outputs: def.type === 'ButtonBank'
          ? buttonBankOutputs(properties.buttons)
          : def.type === 'IRRemoteInput'
            ? irRemoteOutputs(properties.buttons)
            : def.outputs,
      },
    }
  })

  // The panel, its Touch Screen and a Web Remote take their sockets from the
  // design, before the edges below look those sockets up.
  const { nodes } = syncDisplayNodesInContent({ nodes: bareNodes, edges: [] }, displayDocuments)

  const nodeById = new Map(nodeSpecs.map((spec) => [spec.id, nodes.find((n) => n.id === idFor(spec.id))!]))

  const edges: StudioEdge[] = edgeSpecs.map((spec) => {
    const srcNode = nodeById.get(spec.source)
    const srcDef = srcNode ? LIBRARY_DEF.get(String(srcNode.data.nodeType)) : undefined
    const srcPort = [...((srcNode?.data.outputs as { id: string; dataType: string }[] | undefined) ?? []), ...(srcDef?.outputs ?? [])]
      .find((p) => p.id === spec.sourceHandle)
    const stroke = portColor(srcPort?.dataType ?? 'float')
    return {
      id: `e-${idFor(spec.source)}-${idFor(spec.target)}-${spec.sourceHandle}-${spec.targetHandle}`,
      source: idFor(spec.source),
      sourceHandle: spec.sourceHandle,
      target: idFor(spec.target),
      targetHandle: spec.targetHandle,
      type: 'glowEdge',
      reconnectable: 'target',
      style: { stroke },
    } as StudioEdge
  })

  // Again with the wires, which decide what a phone page shows live.
  return { ...syncDisplayNodesInContent({ nodes, edges }, displayDocuments), displayDocuments }
}

function withFirstLedDataPin(nodes: StudioNode[], dataPin: number): StudioNode[] {
  const first = nodes.find((node) => node.data.nodeType === 'MatrixOutput')
  return nodes.map((node) => node === first
    ? { ...node, data: { ...node.data, properties: { ...node.data.properties, dataPin } } }
    : node)
}

/**
 * Build a starter against the board already selected for this project.
 *
 * Starters replace the signal graph, but the Board node describes the bench
 * the project is running on. Keeping it also gives every new hardware part to
 * one coordinated allocator, so fixed peripheral buses are claimed before a
 * general-purpose LED pin is selected around them. The user's Power Supplies
 * describe the bench too, and the starter's power cap follows them.
 */
export function buildBoardAwareStarter(
  starter: StarterTemplate,
  currentNodes: StudioNode[],
  selectedFqbn: string,
): BuiltStarter {
  const built = starter.build()
  // A project just created has no Board node yet; loading the graph adds the
  // default one. Plan for that board now. Planning for the upload target's
  // default instead gave a new project's parts another chip's pins, which the
  // Board it then opened on refused.
  if (!currentNodes.some((node) => node.data.nodeType === 'Board')) {
    currentNodes = [...currentNodes, createRootBoardNode()]
  }
  const board = currentNodes.find((node) => node.data.nodeType === 'Board')
  const profile = selectedPhysicalBoardProfile(currentNodes)
  const fqbn = profile?.compatibleFqbns[0] ?? selectedFqbn
  // The LED data lead is already soldered to a pin on this bench. The
  // starter's output takes that pin, and the allocator keeps it while the
  // board still offers it, rather than moving the lead with every starter.
  const benchDataPin = currentNodes.find((node) => node.data.nodeType === 'MatrixOutput')
    ?.data.properties?.dataPin
  const starterNodes = typeof benchDataPin === 'number'
    ? withFirstLedDataPin(built.nodes, benchDataPin)
    : built.nodes
  const bench = [...powerSupplies(currentNodes), ...(board ? [board] : [])]
  const nodes = [...starterNodes, ...bench]
  const retargeted = retargetHardwarePins(nodes, profile, fqbn).nodes
  const power = estimatePowerLoad(retargeted, fqbn)
  if (!board || !power) return { ...built, nodes: retargeted }

  // A guided starter should be electrically coherent on first load. Cap at
  // 85% of the user's supply less the controller, or at the full-white draw
  // when no supply is entered (the Board then presents the supply to buy).
  const powered = retargeted.map((node) => node.id === board.id
    ? {
        ...node,
        data: {
          ...node.data,
          properties: {
            ...node.data.properties,
            powerLimit: true,
            milliamps: power.defaultCapMa,
          },
        },
      }
    : node)
  return { ...built, nodes: powered }
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  template({
    id: 'juggle',
    level: 'First patch',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'Juggle',
    recommended: true,
    description: 'Learn the basic patch: a pattern makes pixels, and the LED output sends them to the preview or LEDs.',
    completionSteps: [
      'Follow the blue Frame wire from Juggle to the LED output and watch the preview.',
      'Set Count to 5 and raise Speed on Juggle to see how node controls alter the signal.',
      'From Effects, drag Trails onto the blue wire, then set its Decay to 0.3 so each dot leaves a short tail.',
      'Finally, drag Mirror onto the blue wire so the dots run out from the centre.',
    ],
    nodeSpecs: [
      { id: 'juggle', type: 'Juggle', col: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'strip' }, col: 1 },
      tutorialNote(
        'guide', 0, -1,
        'FIRST PATCH\nSet Juggle Count to 5 and raise Speed.\nSplice in Trails and set Decay to 0.3.\nThen splice in Mirror.',
      ),
    ],
    edgeSpecs: [
      { source: 'juggle', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'demoreel100',
    level: 'Easy',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'DemoReel100',
    description: 'FastLED’s classic example as a graph: its six patterns in a collection, changing every ten seconds on an LED strip.',
    demoReelPatterns: true,
    completionSteps: [
      'Watch the six patterns play in the sketch’s order: rainbow, rainbow with glitter, confetti, sinelon, juggle and bpm.',
      'On the Pattern Slideshow, raise Transition from 0 for a fade between patterns, or change the two hold times.',
      'Build a pattern of your own, select its nodes, create a Group, then add it to the Pattern Collection.',
      'Check the LED output pin and LED count, then upload the sketch.',
    ],
    nodeSpecs: [
      { id: 'collection', type: 'PatternCollection', col: 0, row: 0 },
      { id: 'show', type: 'PatternSlideshow', properties: { order: 'Sequential', minTime: 10, maxTime: 10, transitionSec: 0 }, col: 1, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'strip' }, col: 2, row: 0 },
      tutorialNote(
        'guide', 0, -1,
        'DEMOREEL100\nFastLED’s six patterns, built from nodes. Each plays for ten seconds, in the sketch’s order.\nFive use the node that does the job; bpm is the original lines in a Code node.',
      ),
    ],
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
      { source: 'show', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'fire',
    level: 'Easy',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'Fire',
    description: 'Shape the classic Fire2012 simulation, then match its direction to the way your matrix is mounted.',
    completionSteps: [
      'Raise Sparking for more embers; raise Cooling for shorter, faster-fading flames.',
      'Try Direction and Mirror so the effect fits your physical matrix orientation.',
      'Choose another built-in Palette, then compare the node and main previews.',
    ],
    nodeSpecs: [
      { id: 'fire', type: 'Fire', properties: { fireStyle: 'fire2012', palette: 'heat' }, col: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 1 },
      tutorialNote(
        'guide', 0, -1,
        'TRY THIS\nCooling shapes flame height; Sparking creates embers.\nSet Direction to match your LEDs.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'fire', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'scrolling-text',
    level: 'Easy',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'Scrolling Text',
    description: 'Build an editable marquee and learn how text layout relates to the output matrix size.',
    completionSteps: [
      'Replace HELLO with your own message and adjust Scroll to set its speed and direction.',
      'Try horizontal and vertical alignment, wrap, and letter spacing.',
      'Set the LED output width and height to match the display you are designing for.',
    ],
    nodeSpecs: [
      { id: 'text', type: 'Text', col: 0, properties: { text: 'HELLO', scroll: 0.3, wrap: true } },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 1 },
      tutorialNote(
        'guide', 0, -1,
        'MAKE IT YOURS\nEdit the message, then try Scroll and alignment.\nMatrix size controls how much text fits.',
      ),
    ],
    edgeSpecs: [
      { source: 'text', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'audio-spectrum',
    level: 'Easy',
    preview: 'Runs in the browser using your computer’s microphone.',
    name: 'Audio Spectrum',
    description: 'Turn live microphone frequencies into animated bars and learn the difference between Audio and Frame wires.',
    activateMicrophone: true,
    completionSteps: [
      'Allow microphone access, then speak or play music and watch the frequency bands respond.',
      'Try Bars, Waterfall, Spectrogram, Radial, and Mirror styles in Spectrum Visualizer.',
      'Tune Gain and Smoothing, then swap the Palette to change the finished frame.',
    ],
    nodeSpecs: [
      { id: 'mic', type: 'MicInput', col: 0 },
      { id: 'audio', type: 'Audio', properties: { sourceId: '$mic' }, col: 0 },
      { id: 'spectrum', type: 'SpectrumVisualizer', col: 1 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2 },
      tutorialNote(
        'guide', 0, -1,
        'LIVE AUDIO\nTeal carries sound; blue carries pixels.\nAllow the mic, then try Style, Gain and Palette.',
      ),
    ],
    edgeSpecs: [
      { source: 'audio', sourceHandle: 'audio', target: 'spectrum', targetHandle: 'audio' },
      { source: 'spectrum', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'field-warp',
    level: 'Intermediate',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'Field Transform Demo',
    description: 'Learn a field pipeline: one noise field becomes the image while two more bend its coordinates.',
    completionSteps: [
      'Follow the three Field wires: Base supplies brightness; Offset X and Offset Y supply distortion.',
      'Change Field Transform Strength first so the role of the displacement fields is obvious.',
      'Tune each Field Noise Scale and Speed, then use Field → Frame to colorize the result.',
    ],
    nodeSpecs: [
      { id: 'base', type: 'FieldNoise', col: 0, row: 0, properties: { speed: 0.15, scale: 0.4 } },
      { id: 'dx', type: 'FieldNoise', col: 0, row: 1, properties: { speed: 0.2, scale: 0.8 } },
      { id: 'dy', type: 'FieldNoise', col: 0, row: 2, properties: { speed: 0.22, scale: 0.8 } },
      { id: 'warp', type: 'FieldTransform', col: 1, row: 1, properties: { strength: 1.5 } },
      { id: 'tofr', type: 'FieldToFrame', col: 2, row: 1 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 3, row: 1 },
      tutorialNote(
        'guide', 0, -1,
        'FIELD PIPELINE\nFields are brightness maps. Base is the image; Offset X and Y bend it.\nTry Strength, then Noise Scale.',
      ),
    ],
    edgeSpecs: [
      { source: 'base', sourceHandle: 'field', target: 'warp', targetHandle: 'field' },
      { source: 'dx', sourceHandle: 'field', target: 'warp', targetHandle: 'dx' },
      { source: 'dy', sourceHandle: 'field', target: 'warp', targetHandle: 'dy' },
      { source: 'warp', sourceHandle: 'field', target: 'tofr', targetHandle: 'field' },
      { source: 'tofr', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'generative-show',
    level: 'Intermediate',
    preview: 'Opens with a demo track ready to play, or add music files from your computer.',
    before: ['MP3 files to play, copied to a microSD card for the board'],
    name: 'Music Player',
    description: 'Build a live, audio-reactive show from reusable pattern groups, then configure its controls and hardware.',
    // Every audio-reactive pattern, played in library order with all the
    // transitions, beat-led changes, energy pacing, dwells and bursts, and
    // particle volleys: the show this starter's author settled on, lit and
    // answering the music the moment it opens. The collection is the user's
    // to trim for a smaller board, grow or replace.
    playerPatterns: true,
    boardProfile: MUSIC_PLAYER_BOARD_PROFILE_ID,
    completionSteps: [
      'Specify your board, audio source, and music player hardware on the Hardware tab.',
      'Play the demo track under the preview and watch the collected patterns answer it.',
      'Add, remove or reorder patterns in Pattern Collection, then tune the Music Player timing and controls.',
      'Check the hardware GPIOs and capacity before uploading the sketch from the LED output.',
    ],
    nodeSpecs: [
      { id: 'audio', type: 'Audio', properties: { sourceId: audioCapabilityIntent('decoder') }, col: 0, row: 0 },
      { id: 'controls', type: 'ControlMap', col: 0, row: 1 },
      { id: 'collection', type: 'PatternCollection', col: 0, row: 2 },
      { id: 'transitions', type: 'TransitionPool', properties: { transitions: [...ALL_TRANSITIONS] }, col: 0, row: 3 },
      { id: 'particles', type: 'PlayerParticles', properties: { randomColor: true, randomStyle: true, energyGate: 0.89 }, col: 0, row: 4 },
      { id: 'beat', type: 'BeatDetect', col: 0, row: 5 },
      {
        id: 'master', type: 'PatternMaster', col: 1, row: 1,
        properties: { order: 'Sequential', beatTransitions: true, maxTime: 8, energyPacing: true, dwellsAndBursts: true },
      },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2, row: 1 },
      // Bench parts, hidden on the canvas, and what make this a *player*: the
      // card the music comes from and the module that turns it into sound.
      // Without both there is no decoder, and a Music Player with nothing to
      // play is the failure this starter used to ship with. Swap either for
      // your own module on the bench.
      { id: 'sd', type: 'SDCard', col: 3, row: 0 },
      { id: 'amp', type: 'Amplifier', col: 3, row: 1 },
      tutorialNote(
        'guide', -1, 0,
        'BUILD A SHOW \nSpecify your board, audio source and music player hardware on the Hardware tab, then make the Pattern Collection your own.\nCheck that you have the correct GPIO\'s for your hardware then use the capacity checker to ensure the sketch will fit on your board and upload.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'audio', sourceHandle: 'audio', target: 'master', targetHandle: 'audio' },
      { source: 'controls', sourceHandle: 'controls', target: 'master', targetHandle: 'controls' },
      { source: 'collection', sourceHandle: 'patternset', target: 'master', targetHandle: 'patternset' },
      { source: 'transitions', sourceHandle: 'transitions', target: 'master', targetHandle: 'transitions' },
      { source: 'particles', sourceHandle: 'particleFx', target: 'master', targetHandle: 'particleFx' },
      { source: 'audio', sourceHandle: 'audio', target: 'beat', targetHandle: 'audio' },
      { source: 'beat', sourceHandle: 'beat', target: 'master', targetHandle: 'beat' },
      { source: 'master', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'music-sync-sd-show',
    level: 'Advanced',
    preview: 'Opens with a demo track analysed into a show, ready to play in the browser.',
    before: ['MP3 songs to analyse', 'A microSD card, and a card reader or USB cable to copy the show onto it'],
    name: 'Music-synced SD Show',
    description: 'Analyze songs, preview a timed performance, and package the music and show files for SD-card playback.',
    // Opens ready to play: the Exceptional audio-reactive patterns in the
    // collection, and the demo track analysed into a show written against them.
    showPatterns: true,
    demoTrack: true,
    boardProfile: MUSIC_PLAYER_BOARD_PROFILE_ID,
    completionSteps: [
      'Press play under the LED preview to watch the show planned for the demo track.',
      'Drop your own songs into Music Library; each is analysed into a timed show as it lands.',
      'Add, remove or reorder patterns in Pattern Collection, then adjust the Performance Generator\'s energy, hold, palette, and transition settings.',
      'Check the SD Card and Amplifier pins on the Hardware tab — swap the MAX98357A for your own module if it differs — then upload the show from the Upload tab.',
    ],
    nodeSpecs: [
      { id: 'lib', type: 'MusicLibrary', col: 0, row: 0 },
      // The show's vocabulary, and no longer optional in the starter. A show
      // schedules patterns by *position* in this collection, so the collection
      // is what the generated .show file is written against — an analysed song
      // with nothing wired here produces a show of built-in patterns rather
      // than of the user's own. Filled on load (`showPatterns` above), as the
      // Music Player starter's is.
      { id: 'collection', type: 'PatternCollection', col: 0, row: 1 },
      { id: 'perf', type: 'PerformanceGenerator', col: 1, row: 0 },
      // The show plays on LEDs, and the edge into this output is what says so.
      // The player drives them from the card rather than through that edge, but
      // the destination has to be stated somewhere or the player is guessing.
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2, row: 0 },
      // A bench part: hidden on the canvas, and what makes this an SD show.
      { id: 'sd', type: 'SDCard', col: 3, row: 0 },
      // The other half of playing a song: something that turns it into sound.
      // A MAX98357A because it is the one that needs nothing else — I2S in, a
      // speaker out — and because a default you can see on the bench and swap
      // beats an audio path inferred from what the board could theoretically
      // do. The player emits code for whichever module is actually here.
      { id: 'amp', type: 'Amplifier', col: 3, row: 1 },

      tutorialNote(
        'guide', 0, -1,
        'OFFLINE SHOW\nPlay the demo show, then drop in your own music and make the collection yours.\nSD Card packages it; the LED output uploads it.',
        TRY_COLOR,
      ),
    ],
    // The card is a bench part, not a node, so no edge runs to it. The chain
    // does not stop at the generator though: it ends where every graph ends, at
    // the hardware the result is going to.
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'perf', targetHandle: 'patternset' },
      { source: 'perf', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'live-dimming',
    level: 'Easy',
    preview: 'The knob and button work on screen; on the board they are real parts.',
    name: 'Dimmer and Blackout',
    description: 'A knob and a button on the bench dimming and blacking out the LEDs — no player, no card, just wires.',
    completionSteps: [
      'Set the potentiometer and button GPIOs on the Hardware tab, and the LED output pin and size.',
      'Drag the slider on the Potentiometer node to watch the preview dim, and press the Button node to black it out.',
      'Swap Plasma for any pattern you like — the dimming wires do not care what is being rendered.',
      'Check capacity, then upload; the same two controls work on the board.',
    ],
    nodeSpecs: [
      { id: 'pattern', type: 'Plasma', col: 0, row: 0 },
      { id: 'pot', type: 'PotInput', col: 0, row: 1 },
      { id: 'button', type: 'ButtonBank', col: 0, row: 2 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2, row: 0 },
      tutorialNote(
        'guide', -1, 0,
        'DIM AND BLACK OUT \nBlackout and dimming are wires, not project settings: the knob sets the level and the button toggles the lamp.\nUnwired, an output stays lit and undimmed, so adding these ports to an existing project cannot darken it.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'pattern', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'pot', sourceHandle: 'value', target: 'out', targetHandle: 'brightness' },
      { source: 'button', sourceHandle: FIRST_BUTTON_HANDLE, target: 'out', targetHandle: 'ledToggle' },
    ],
  }),
  template({
    id: 'slideshow-browse',
    level: 'Intermediate',
    preview: 'Step through patterns on screen; the OLED view is previewed too.',
    name: 'Browse a Slideshow',
    description: 'A slideshow you can turn through, with an OLED showing what is playing.',
    slideshowPatterns: true,
    completionSteps: [
      'Spin the dial on the Encoder node to step through the five patterns already in the collection.',
      'Build a pattern of your own, select its nodes, create a Group, then add it to the Pattern Collection.',
      'Set the encoder and OLED GPIOs on the Hardware tab, then spin the dial on the Encoder node to step through the patterns.',
      'Check capacity — a browser bakes a thumbnail per pattern into flash — then upload.',
    ],
    nodeSpecs: [
      { id: 'collection', type: 'PatternCollection', col: 0, row: 0 },
      { id: 'show', type: 'PatternSlideshow', col: 1, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2, row: 0 },
      { id: 'encoder', type: 'EncoderInput', col: 0, row: 1 },
      { id: 'controls', type: 'ControlMap', col: 1, row: 1 },
      // An OLED fed by a pattern-rotating source is a Pattern Browser. The
      // four-pin I2C module rather than the library's SPI default: two shared
      // bus lines instead of five exclusive pins is the right first screen,
      // and it is the commonest module.
      { id: 'oled', type: 'InfoDisplay', col: 2, row: 1, properties: { partId: 'ssd1306-oled-096-128x64-i2c' } },
      tutorialNote(
        'guide', -1, 0,
        'STEP THROUGH PATTERNS \nEach detent of the encoder changes the pattern on the LEDs, forward or back.\nThe screen names and pictures the pattern that is playing.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
      { source: 'show', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'show', sourceHandle: 'display', target: 'oled', targetHandle: 'display' },
      { source: 'encoder', sourceHandle: 'position', target: 'controls', targetHandle: 'patternSelect' },
      { source: 'controls', sourceHandle: 'controls', target: 'show', targetHandle: 'controls' },
    ],
  }),
  template({
    id: 'player-transport',
    level: 'Intermediate',
    preview: 'Press the buttons on screen; the OLED view is previewed too.',
    before: ['MP3 files to play, copied to a microSD card for the board'],
    name: 'Player Buttons and Screen',
    description: 'Three buttons driving the music player, and an OLED reporting the track it is playing.',
    completionSteps: [
      'Specify your board, SD card and amplifier on the Hardware tab, and the three button GPIOs.',
      'Build a pattern, select its nodes, create a Group, then connect that Group frame to Pattern Collection.',
      'Set the OLED GPIOs; the panel reads the player’s one Display wire, not a port per field.',
      'Check the hardware GPIOs and capacity, then upload the player sketch from the LED output.',
    ],
    nodeSpecs: [
      { id: 'audio', type: 'Audio', properties: { sourceId: audioCapabilityIntent('decoder') }, col: 0, row: 0 },
      { id: 'collection', type: 'PatternCollection', col: 0, row: 1 },
      // One Button with a row per job; the template's retarget gives each
      // row a free pin on the chosen board.
      {
        id: 'buttons',
        type: 'ButtonBank',
        col: 0,
        row: 2,
        properties: {
          buttons: [
            { id: 'play', label: 'Play / Pause', pin: -1, pullup: true },
            { id: 'previous', label: 'Previous', pin: -1, pullup: true },
            { id: 'next', label: 'Next', pin: -1, pullup: true },
          ],
        },
      },
      { id: 'controls', type: 'ControlMap', col: 1, row: 2 },
      { id: 'master', type: 'PatternMaster', col: 2, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 3, row: 0 },
      // Readback: one Display wire carries the whole track report, and the
      // panel only shows it. Song Info opens that same envelope into a field
      // per cable, for a graph that genuinely wants one. Two I2C lines rather
      // than the library's five-pin SPI default, so a player build's SPI bus
      // stays with the card.
      { id: 'oled', type: 'InfoDisplay', col: 3, row: 1, properties: { partId: 'ssd1306-oled-096-128x64-i2c' } },
      { id: 'sd', type: 'SDCard', col: 4, row: 0 },
      { id: 'amp', type: 'Amplifier', col: 4, row: 1 },
      tutorialNote(
        'guide', -1, 0,
        'PRESS AND READ BACK \nEach button is given its job on the Player Controls node, and the bundle reaches the player on one cable.\nThe screen takes the player’s one Display wire: the player reports the track, the panel only draws it.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'audio', sourceHandle: 'audio', target: 'master', targetHandle: 'audio' },
      { source: 'collection', sourceHandle: 'patternset', target: 'master', targetHandle: 'patternset' },
      { source: 'buttons', sourceHandle: buttonBankHandle('play'), target: 'controls', targetHandle: 'playPause' },
      { source: 'buttons', sourceHandle: buttonBankHandle('previous'), target: 'controls', targetHandle: 'previous' },
      { source: 'buttons', sourceHandle: buttonBankHandle('next'), target: 'controls', targetHandle: 'next' },
      { source: 'controls', sourceHandle: 'controls', target: 'master', targetHandle: 'controls' },
      { source: 'master', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'master', sourceHandle: 'display', target: 'oled', targetHandle: 'display' },
    ],
  }),
  template({
    id: 'pattern-slideshow',
    level: 'Easy',
    preview: 'Runs in the browser — nothing to plug in to start.',
    name: 'Pattern Slideshow',
    description: 'Cycle a collection of patterns on a timer — no music, no card, nothing to plug in but the LEDs.',
    slideshowPatterns: true,
    completionSteps: [
      'Watch the five patterns already in the collection play in turn, then set the hold times and order on the Pattern Slideshow.',
      'Build a pattern of your own, select its nodes, create a Group, then add it to the Pattern Collection.',
      'Optionally add a Microphone or Line Input on the Hardware tab and turn on audio reactivity.',
      'Check the LED output pins and capacity, then upload the sketch.',
    ],
    nodeSpecs: [
      { id: 'collection', type: 'PatternCollection', col: 0, row: 0 },
      { id: 'show', type: 'PatternSlideshow', col: 1, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 2, row: 0 },
      tutorialNote(
        'guide', 0, -1,
        'SLIDESHOW \nThe patterns in the collection play in turn; add your own beside them.\nNo card, no amplifier, no music — set a hold time and go.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
      { source: 'show', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
    ],
  }),
  template({
    id: 'touch-screen-control',
    level: 'Intermediate',
    preview: 'Open the screen from the TFT Display node and work its controls with the mouse.',
    name: 'Touch Screen Control',
    description: 'A three-screen touch panel for a lava lamp: dials shape the blobs, buttons change the palette, and a slider dims the LEDs.',
    completionSteps: [
      'Open the screen from the TFT Display node, drag the Speed and Size dials up and down, and watch the blobs change.',
      'Use the tabs along the bottom: Colour steps through the palettes, and Light dims the LEDs or turns them off.',
      'Open the screen design to move, restyle or re-theme anything, or drag Add control on the Touch Screen node onto another property.',
      'Set the screen and LED pins on the Hardware tab, check capacity, then upload and calibrate touch.',
    ],
    screens: { panel: touchStarterScreen },
    nodeSpecs: [
      { id: 'bank', type: 'PaletteBank', col: 1, row: 1, properties: { palettes: ['sunset', 'synthwave', 'lava', 'aurora', 'ocean', 'party'], select: 0 } },
      { id: 'pattern', type: 'Blobs', col: 2, row: 0 },
      // One colour travelling through the palette, for the screen's swatch.
      { id: 'sweep', type: 'PaletteSweep', col: 2, row: 1, properties: { rate: 0.15 } },
      // Lit and undimmed, stated: a control starts where its property is, and
      // an output that has never been dialled holds no value to start from.
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix', ...LIT_OUTPUT }, col: 3, row: 0 },
      // The panel and its glass are one module and two nodes: the display is
      // where the design is drawn, the Touch Screen where a finger comes out.
      { id: 'panel', type: 'TransportDisplay', col: 4, row: 0, properties: { partId: 'ili9341-xpt2046-touch-320x240' } },
      { id: 'touch', type: 'TouchInput', col: 0, row: 0, properties: { panelId: '$panel' } },
      tutorialNote(
        'guide', 0, -1,
        'TOUCH SCREEN \nEvery control on the screen is an output of the Touch Screen node, wired to the property it changes.\nReadings go the other way: wired into the TFT Display, or read from the LED output it is wired to.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'pattern', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'out', sourceHandle: 'display', target: 'panel', targetHandle: 'display' },
      { source: 'touch', sourceHandle: 'widget:speed:out', target: 'pattern', targetHandle: 'speed' },
      { source: 'touch', sourceHandle: 'widget:size:out', target: 'pattern', targetHandle: 'size' },
      { source: 'touch', sourceHandle: 'widget:count:out', target: 'pattern', targetHandle: 'count' },
      { source: 'touch', sourceHandle: 'widget:palette-previous:out', target: 'bank', targetHandle: 'previous' },
      { source: 'touch', sourceHandle: 'widget:palette-next:out', target: 'bank', targetHandle: 'next' },
      { source: 'touch', sourceHandle: 'widget:power:out', target: 'out', targetHandle: 'enabled' },
      { source: 'touch', sourceHandle: 'widget:brightness:out', target: 'out', targetHandle: 'brightness' },
      { source: 'bank', sourceHandle: 'palette', target: 'pattern', targetHandle: 'paletteIn' },
      { source: 'bank', sourceHandle: 'palette', target: 'sweep', targetHandle: 'paletteIn' },
      { source: 'bank', sourceHandle: 'name', target: 'panel', targetHandle: 'widget:palette-name:value' },
      { source: 'sweep', sourceHandle: 'color', target: 'panel', targetHandle: 'widget:glow:value' },
    ],
  }),
  template({
    id: 'ir-remote',
    level: 'Intermediate',
    preview: 'Press the remote’s keys on the IR Remote node; on the board they are the real handset.',
    name: 'IR Remote',
    description: 'A handheld remote stepping through patterns, dimming the LEDs and blacking them out.',
    slideshowPatterns: true,
    completionSteps: [
      'Press Left and Right on the IR Remote node to step through the patterns, Up and Down to dim, and OK to black out.',
      'Set the receiver and LED pins on the Hardware tab.',
      'Using another remote? Learn its keys from the IR Remote node; the wires stay where they are.',
      'Check capacity, then upload and point the remote at the receiver.',
    ],
    nodeSpecs: [
      { id: 'collection', type: 'PatternCollection', col: 1, row: 0 },
      { id: 'show', type: 'PatternSlideshow', col: 2, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 3, row: 0 },
      // The five keys of the remote most receiver kits ship with, so the
      // starter works before anything is learned.
      {
        id: 'ir', type: 'IRRemoteInput', col: 0, row: 1,
        properties: {
          buttons: IR_KIT_REMOTE_KEYS
            .filter((key) => ['kit-up', 'kit-down', 'kit-left', 'kit-right', 'kit-ok'].includes(key.id))
            .map((key) => ({ id: key.id, label: key.label, protocol: 'NEC', address: 0, command: key.command, repeat: key.repeat })),
        },
      },
      tutorialNote(
        'guide', 0, -1,
        'IR REMOTE \nEach key is an output of the IR Remote node, wired to the action it performs.\nThese are the kit remote’s keys; learn your own remote’s from the node.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
      { source: 'show', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'ir', sourceHandle: irRemoteButtonHandle('kit-left'), target: 'show', targetHandle: 'patternPrevious' },
      { source: 'ir', sourceHandle: irRemoteButtonHandle('kit-right'), target: 'show', targetHandle: 'patternNext' },
      { source: 'ir', sourceHandle: irRemoteButtonHandle('kit-up'), target: 'out', targetHandle: 'brightnessUp' },
      { source: 'ir', sourceHandle: irRemoteButtonHandle('kit-down'), target: 'out', targetHandle: 'brightnessDown' },
      { source: 'ir', sourceHandle: irRemoteButtonHandle('kit-ok'), target: 'out', targetHandle: 'ledToggle' },
    ],
  }),
  template({
    id: 'web-remote',
    level: 'Easy',
    preview: 'Open Phone preview on the Web Remote node and work the page with the mouse.',
    before: ['A Wi-Fi network, and a phone on it'],
    name: 'Web Remote',
    description: 'A designed page on your phone for a campfire: dials and sliders shape the flames, buttons change the palette, and live readings come back.',
    completionSteps: [
      'Open Phone preview on the Web Remote node, turn the Cooling and Sparking dials, and watch the fire change.',
      'Press the arrows to step through the palettes; the page shows the name and colours now burning.',
      'Press Edit page to move, restyle or re-theme anything, or drag Add control onto another property.',
      'Enter your Wi-Fi network on the Board, check the LED pins and capacity, then upload.',
      'Open the board’s address on a phone on the same network to use the page.',
    ],
    screens: { remote: phoneStarterPage },
    nodeSpecs: [
      { id: 'remote', type: 'WebRemoteInput', col: 0, row: 0, properties: { title: 'Campfire' } },
      // Opens on the palette Fire has with nothing wired.
      { id: 'bank', type: 'PaletteBank', col: 1, row: 1, properties: { palettes: ['fire', 'lava', 'emberglow', 'sunset', 'ocean', 'aurora'], select: 0 } },
      // The classic style, the one Intensity shapes as well: Fire2012 has no
      // such control, and the page is here to move every one the fire has.
      { id: 'fire', type: 'Fire', properties: { fireStyle: 'classic' }, col: 2, row: 0 },
      // One colour travelling through the palette, for the page's swatch.
      { id: 'sweep', type: 'PaletteSweep', col: 2, row: 1, properties: { rate: 0.15 } },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix', ...LIT_OUTPUT }, col: 3, row: 0 },
      tutorialNote(
        'guide', 0, -1,
        'WEB REMOTE \nThe board serves this page over Wi-Fi. Every control on it is an output of the Web Remote node, wired to what it changes.\nReadings go the other way: wired into the Web Remote, or read from the LED output on its Display input.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'fire', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'remote', sourceHandle: webRemotePortId('power'), target: 'out', targetHandle: 'enabled' },
      { source: 'remote', sourceHandle: webRemotePortId('brightness'), target: 'out', targetHandle: 'brightness' },
      { source: 'remote', sourceHandle: webRemotePortId('cooling'), target: 'fire', targetHandle: 'cooling' },
      { source: 'remote', sourceHandle: webRemotePortId('sparking'), target: 'fire', targetHandle: 'sparking' },
      { source: 'remote', sourceHandle: webRemotePortId('intensity'), target: 'fire', targetHandle: 'intensity' },
      { source: 'remote', sourceHandle: webRemotePortId('turbulence'), target: 'fire', targetHandle: 'turbulence' },
      { source: 'remote', sourceHandle: webRemotePortId('palette-previous'), target: 'bank', targetHandle: 'previous' },
      { source: 'remote', sourceHandle: webRemotePortId('palette-next'), target: 'bank', targetHandle: 'next' },
      { source: 'bank', sourceHandle: 'palette', target: 'fire', targetHandle: 'paletteIn' },
      { source: 'bank', sourceHandle: 'palette', target: 'sweep', targetHandle: 'paletteIn' },
      { source: 'bank', sourceHandle: 'name', target: 'remote', targetHandle: 'widget:palette-name:value' },
      { source: 'sweep', sourceHandle: 'color', target: 'remote', targetHandle: 'widget:glow:value' },
      { source: 'out', sourceHandle: 'display', target: 'remote', targetHandle: 'display' },
    ],
  }),
  template({
    id: 'web-remote-show',
    level: 'Intermediate',
    preview: 'Open Phone preview on the Web Remote node and run the show with the mouse.',
    before: ['A Wi-Fi network, and a phone on it'],
    name: 'Web Remote Show',
    description: 'A pattern show run from your phone: see what is playing, step through the patterns, or let them change by themselves.',
    slideshowPatterns: true,
    completionSteps: [
      'Open Phone preview on the Web Remote node and press the arrows to step through the patterns; the page names the one playing.',
      'Switch Auto Change off: the show stays on that pattern until you press an arrow. Switch it on and it moves by itself again.',
      'Set how long each pattern plays with Min Time and Max Time on the Pattern Slideshow.',
      'Enter your Wi-Fi network on the Board, check the LED pins and capacity, then upload.',
      'Open the board’s address on a phone on the same network to use the page.',
    ],
    screens: { remote: phoneShowStarterPage },
    nodeSpecs: [
      { id: 'remote', type: 'WebRemoteInput', col: 0, row: 0, properties: { title: 'Light show' } },
      { id: 'collection', type: 'PatternCollection', col: 0, row: 1 },
      // Short holds, so Auto Change is seen to work soon after it is switched on.
      { id: 'show', type: 'PatternSlideshow', properties: { order: 'Sequential', minTime: 6, maxTime: 10 }, col: 1, row: 0 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix', ...LIT_OUTPUT }, col: 2, row: 0 },
      tutorialNote(
        'guide', 0, -1,
        'WEB REMOTE SHOW \nThe phone page runs the show. Auto Change on: patterns change by themselves. Off: only the arrows change them.\nThe slideshow’s Display output tells the page which pattern is playing.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'collection', sourceHandle: 'patternset', target: 'show', targetHandle: 'patternset' },
      { source: 'show', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'remote', sourceHandle: webRemotePortId('auto-change'), target: 'show', targetHandle: 'autoChange' },
      { source: 'remote', sourceHandle: webRemotePortId('pattern-previous'), target: 'show', targetHandle: 'patternPrevious' },
      { source: 'remote', sourceHandle: webRemotePortId('pattern-next'), target: 'show', targetHandle: 'patternNext' },
      { source: 'remote', sourceHandle: webRemotePortId('power'), target: 'out', targetHandle: 'enabled' },
      { source: 'remote', sourceHandle: webRemotePortId('brightness'), target: 'out', targetHandle: 'brightness' },
      { source: 'show', sourceHandle: 'display', target: 'remote', targetHandle: 'display' },
    ],
  }),
  template({
    id: 'esp-now-dimmer',
    level: 'Intermediate',
    preview: 'Drag the slider on the ESP-NOW Input node to stand in for the other board.',
    name: 'ESP-NOW Dimmer',
    description: 'Another ESP board dimming the LEDs by radio: one number sent over ESP-NOW, with no Wi-Fi network.',
    completionSteps: [
      'Drag the slider on the ESP-NOW Input node and watch the preview dim.',
      'Press Copy sender code on the node and build it into the sketch on your other board.',
      'Wire Value to a pattern property instead, or add a second ESP-NOW Input with another value number.',
      'Check the LED pins and capacity, then upload; both boards must use the same channel.',
    ],
    nodeSpecs: [
      { id: 'pattern', type: 'Plasma', col: 0, row: 0 },
      { id: 'espnow', type: 'EspNowInput', col: 0, row: 1 },
      { id: 'out', type: 'MatrixOutput', properties: { form: 'matrix' }, col: 1, row: 0 },
      tutorialNote(
        'guide', 0, -1,
        'ESP-NOW \nA sketch on another ESP board sends one number, 0 to 1, and it arrives on Value.\nCopy sender code on the node gives that board what to send.',
        TRY_COLOR,
      ),
    ],
    edgeSpecs: [
      { source: 'pattern', sourceHandle: 'frame', target: 'out', targetHandle: 'frame' },
      { source: 'espnow', sourceHandle: 'value', target: 'out', targetHandle: 'brightness' },
    ],
  }),
]
