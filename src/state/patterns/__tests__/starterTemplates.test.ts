import { describe, it, expect } from 'vitest'
import { STARTER_TEMPLATES, buildBoardAwareStarter } from '../starterTemplates'
import { useNodeDefaults } from '../../nodeDefaults'
import { outputForm } from '../../output/ledOutputForm'
import { NODE_LIBRARY, PROPERTY_META, portsCompatible } from '../../nodeLibrary'
import {
  buildGraphDiagnostics,
  findBoardPinCompatibility,
  findExactBoardPinIssues,
  findPinConflicts,
  validateGraph,
} from '../../../utils/validateGraph'
import type { StudioNode, StudioNodeData } from '../../graphStore'
import { DEFAULT_BOARD_PROFILE_ID } from '../../../build/hardware'

const LIBRARY_DEF = new Map(NODE_LIBRARY.map((d) => [d.type, d]))

describe('starterTemplates', () => {
  it('has unique ids', () => {
    const ids = STARTER_TEMPLATES.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  // The form is part of the lesson: Fire teaches matching flame direction to
  // how a matrix is mounted, Scrolling Text teaches how text fits it, and
  // Juggle is a run of tape, as is DemoReel100, FastLED's strip example. Saved
  // node defaults must not reshape any of them.
  it('pins each output form against a saved node default', () => {
    useNodeDefaults.setState({ overrides: { MatrixOutput: { form: 'strip', ledCount: 300 } } })
    try {
      const forms = new Map(STARTER_TEMPLATES.map((template) => {
        const output = template.build().nodes.find((node) => node.data.nodeType === 'MatrixOutput')
        return [template.id, output && outputForm(output.data.properties)]
      }))
      expect(forms.get('juggle')).toBe('strip')
      expect(forms.get('demoreel100')).toBe('strip')
      for (const [id, form] of forms) {
        if (id === 'juggle' || id === 'demoreel100') continue
        expect(form, `${id} output form`).toBe('matrix')
      }
    } finally {
      useNodeDefaults.setState({ overrides: {} })
    }
  })

  it('gives every starter a tutorial note and concrete next steps', () => {
    for (const template of STARTER_TEMPLATES) {
      expect(template.completionSteps?.length, `${template.name} completion steps`).toBeGreaterThanOrEqual(3)
      const { nodes } = template.build()
      const comments = nodes.filter((node) => node.data.nodeType === 'Comment')
      expect(comments, `${template.name} tutorial comments`).toHaveLength(1)
      expect(String(comments[0].data.properties.text)).toContain('\n')
      expect(template.preview.nodes.some((node) => node.category === 'note')).toBe(false)
    }
  })

  it('marks only the live-audio starter to request microphone access', () => {
    expect(STARTER_TEMPLATES.filter((template) => template.activateMicrophone).map((template) => template.id))
      .toEqual(['audio-spectrum'])
  })

  // The microphone reaches the graph through the Audio node's source choice,
  // not a wire, so it is not an unconnected node.
  it('opens the Audio Spectrum starter without an unconnected-node warning', () => {
    const { nodes, edges } = STARTER_TEMPLATES.find((entry) => entry.id === 'audio-spectrum')!.build()
    expect(validateGraph(nodes, edges).warnings.filter((warning) => /not connected/.test(warning))).toEqual([])
  })

  it('builds the Music Player starter shown in the start gallery', () => {
    const template = STARTER_TEMPLATES.find((entry) => entry.id === 'generative-show')!
    expect(template.name).toBe('Music Player')

    const { nodes, edges } = template.build()
    const nodeByType = new Map(nodes.map((node) => [(node.data as StudioNodeData).nodeType, node]))
    expect([...nodeByType.keys()]).toEqual(expect.arrayContaining([
      'Audio',
      'ControlMap',
      'PatternCollection',
      'PatternMaster',
      'MatrixOutput',
      'Comment',
    ]))

    const comment = nodeByType.get('Comment')!
    const audio = nodeByType.get('Audio')!
    expect(comment.position.x).toBeLessThan(audio.position.x)
    expect(comment.position.y).toBe(audio.position.y)
    expect((comment.data as StudioNodeData).properties.text).toBe(
      'BUILD A SHOW \nSpecify your board, audio source and music player hardware on the Hardware tab, then make the Pattern Collection your own.\nCheck that you have the correct GPIO\'s for your hardware then use the capacity checker to ensure the sketch will fit on your board and upload.',
    )

    const expectedEdges = [
      ['Audio', 'audio', 'PatternMaster', 'audio'],
      ['ControlMap', 'controls', 'PatternMaster', 'controls'],
      ['PatternCollection', 'patternset', 'PatternMaster', 'patternset'],
      ['TransitionPool', 'transitions', 'PatternMaster', 'transitions'],
      ['PlayerParticles', 'particleFx', 'PatternMaster', 'particleFx'],
      ['Audio', 'audio', 'BeatDetect', 'audio'],
      ['BeatDetect', 'beat', 'PatternMaster', 'beat'],
      ['PatternMaster', 'frame', 'MatrixOutput', 'frame'],
    ]
    expect(edges.map((edge) => {
      const source = nodes.find((node) => node.id === edge.source)!
      const target = nodes.find((node) => node.id === edge.target)!
      return [
        (source.data as StudioNodeData).nodeType,
        edge.sourceHandle,
        (target.data as StudioNodeData).nodeType,
        edge.targetHandle,
      ]
    })).toEqual(expectedEdges)

    expect(audio.data.properties.sourceId).toBe('kind:decoder')
    // The show its author settled on: every transition, beat-led changes in
    // library order, energy pacing with dwells and bursts, and particle
    // volleys of any style and colour once the music is loud.
    const transitionTypes = (PROPERTY_META.transitionType as { options: readonly string[] }).options
    expect(nodeByType.get('TransitionPool')!.data.properties.transitions).toEqual([...transitionTypes])
    expect(nodeByType.get('PatternMaster')!.data.properties).toMatchObject({
      order: 'Sequential', beatTransitions: true, minTime: 4, maxTime: 8, transitionSec: 1,
      energyPacing: true, dwellsAndBursts: true,
    })
    expect(nodeByType.get('PlayerParticles')!.data.properties).toMatchObject({
      enabled: true, randomColor: true, randomStyle: true, energyGate: 0.89,
    })
    expect(template.playerPatterns).toBe(true)
    expect(validateGraph(nodes, edges).errors).toEqual([])
  })

  /*
   * Every starter, on both reference boards, not just Music Player.
   *
   * A starter is the first thing a new user sees, so one that loads holding a
   * pin conflict teaches that the app ships broken. The control starters made
   * this worth checking across the gallery rather than for one patch: they add
   * buttons, knobs and screens, which is where a board runs out of pool and
   * where the allocator's own bugs surface.
   */
  it.each([
    ['Generic ESP32', 'esp32-generic-devkit-38pin', 'esp32:esp32:esp32'],
    ['Generic ESP32-S3', 'generic-esp32-s3-n16r8-44pin-dual-usbc', 'esp32:esp32:esp32s3'],
  ])('loads every starter without a pin conflict on %s', (_, profileId, fqbn) => {
    const board = {
      id: 'board-root', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        nodeType: 'Board', label: 'Board', category: 'output',
        properties: { profileId }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode

    for (const template of STARTER_TEMPLATES) {
      const { nodes, edges } = buildBoardAwareStarter(template, [board], fqbn)
      expect(findPinConflicts(nodes), `${template.id} pin conflicts`).toEqual([])
      expect(validateGraph(nodes, edges, fqbn).errors, `${template.id} errors`).toEqual([])
      expect(findExactBoardPinIssues(nodes).errors, `${template.id} exact-board`).toEqual([])
    }
  })

  /*
   * A project just created has no Board node, and the upload target's default
   * is an ESP32-S3 while the Board a new project opens on is the classic
   * 38-pin ESP32. Planned against the upload target, a starter's screen took
   * GPIO 6 to 11, which that Board wires to its flash, and opened blocked.
   */
  it('plans a new project\'s pins for the default board it opens on', () => {
    for (const template of STARTER_TEMPLATES) {
      if (template.boardProfile) continue
      const { nodes, edges } = buildBoardAwareStarter(template, [], 'esp32:esp32:esp32s3')
      const board = nodes.find((node) => node.data.nodeType === 'Board')!
      expect(board.data.properties.profileId, template.id).toBe(DEFAULT_BOARD_PROFILE_ID)
      expect(board.data.properties.powerLimit, `${template.id} power cap`).toBe(true)
      expect(findPinConflicts(nodes), `${template.id} pin conflicts`).toEqual([])
      expect(findBoardPinCompatibility(nodes, 'esp32:esp32:esp32').errors, `${template.id} board pins`).toEqual([])
      expect(findExactBoardPinIssues(nodes).errors, `${template.id} exact-board`).toEqual([])
      expect(validateGraph(nodes, edges, 'esp32:esp32:esp32').errors, `${template.id} errors`).toEqual([])
    }
  })

  it.each([
    ['Generic ESP32', 'esp32-generic-devkit-38pin', 'esp32:esp32:esp32'],
    ['Generic ESP32-S3', 'generic-esp32-s3-n16r8-44pin-dual-usbc', 'esp32:esp32:esp32s3'],
  ])('loads Music Player with compatible, unique defaults on %s', (_, profileId, fqbn) => {
    const template = STARTER_TEMPLATES.find((entry) => entry.id === 'generative-show')!
    const board = {
      id: 'board-root',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: {
        nodeType: 'Board',
        label: 'Board',
        category: 'output',
        properties: { profileId },
        inputs: [],
        outputs: [],
      },
    } as unknown as StudioNode
    const { nodes, edges } = buildBoardAwareStarter(template, [board], fqbn)

    const loadedBoard = nodes.find((node) => node.data.nodeType === 'Board')!
    expect(loadedBoard.id).toBe(board.id)
    expect(loadedBoard.data.properties).toMatchObject({
      powerLimit: true,
      milliamps: 15400,
    })
    expect(findPinConflicts(nodes)).toEqual([])
    expect(findBoardPinCompatibility(nodes, fqbn)).toEqual({ errors: [], warnings: [] })
    expect(findExactBoardPinIssues(nodes)).toEqual({ errors: [], warnings: [] })
    expect(validateGraph(nodes, edges, fqbn).errors).toEqual([])
    const diagnostics = buildGraphDiagnostics(nodes, edges, { selectedFqbn: fqbn })
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([])
    // The one card a starter leaves: which supply the user has.
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').map((diagnostic) => diagnostic.id)).toEqual(['supply-prompt'])
  })

  it("keeps the user's supply on the bench and caps the starter to it", () => {
    const template = STARTER_TEMPLATES.find((entry) => entry.id === 'generative-show')!
    const board = {
      id: 'board-root', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        nodeType: 'Board', label: 'Board', category: 'output',
        properties: { profileId: 'generic-esp32-s3-n16r8-44pin-dual-usbc' }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    const supply = {
      id: 'psu', type: 'studioNode', position: { x: 0, y: 0 },
      data: {
        nodeType: 'PowerSupply', label: 'Power Supply', category: 'hardware',
        properties: { voltage: 5, ratedCurrentA: 10 }, inputs: [], outputs: [],
      },
    } as unknown as StudioNode
    const { nodes } = buildBoardAwareStarter(template, [board, supply], 'esp32:esp32:esp32s3')

    expect(nodes.some((node) => node.id === 'psu')).toBe(true)
    // 0.85 x 10 A less an ESP32-S3's 350 mA.
    expect(nodes.find((node) => node.id === board.id)!.data.properties).toMatchObject({ powerLimit: true, milliamps: 8150 })
  })

  it('puts every part the SD player drives on the bench, and wires the show to one of them', () => {
    // The player is a whole firmware for a whole board: it reads the card,
    // turns the song into sound, and drives the LEDs. If a part is not on the
    // hardware view it does not exist in the generated output, so a starter
    // that omitted one produced a board that lit nothing, played nothing, or
    // both — and the generator filled the gap by scanning for whichever
    // MatrixOutput came first and assuming an audio path from the board.
    const { nodes, edges } = STARTER_TEMPLATES.find((t) => t.id === 'music-sync-sd-show')!.build()
    const types = nodes.map((n) => (n.data as StudioNodeData).nodeType)
    expect(types).toContain('SDCard')
    expect(types).toContain('Amplifier')
    expect(types).toContain('MatrixOutput')

    const generator = nodes.find((n) => (n.data as StudioNodeData).nodeType === 'PerformanceGenerator')!
    const output = nodes.find((n) => (n.data as StudioNodeData).nodeType === 'MatrixOutput')!
    expect(edges.some((e) => e.source === generator.id && e.target === output.id
      && e.sourceHandle === 'frame' && e.targetHandle === 'frame')).toBe(true)

    // The collection is the show's vocabulary: a .show schedules patterns by
    // position in it, so a starter without one analyses a song against the
    // built-in patterns rather than against anything the user made.
    const collection = nodes.find((n) => (n.data as StudioNodeData).nodeType === 'PatternCollection')!
    expect(collection).toBeTruthy()
    expect(edges.some((e) => e.source === collection.id && e.target === generator.id
      && e.sourceHandle === 'patternset' && e.targetHandle === 'patternset')).toBe(true)
  })

  for (const template of STARTER_TEMPLATES) {
    it(`"${template.name}" builds a well-formed, type-compatible graph`, () => {
      const { nodes, edges } = template.build()
      expect(nodes.length).toBeGreaterThan(0)

      const nodeIds = new Set(nodes.map((n) => n.id))
      expect(nodeIds.size).toBe(nodes.length)

      for (const node of nodes) {
        const data = node.data as StudioNodeData
        expect(LIBRARY_DEF.has(data.nodeType)).toBe(true)
      }

      for (const edge of edges) {
        const src = nodes.find((n) => n.id === edge.source)
        const tgt = nodes.find((n) => n.id === edge.target)
        expect(src, `source node ${edge.source} exists`).toBeTruthy()
        expect(tgt, `target node ${edge.target} exists`).toBeTruthy()
        const srcDef = LIBRARY_DEF.get((src!.data as StudioNodeData).nodeType)!
        const tgtDef = LIBRARY_DEF.get((tgt!.data as StudioNodeData).nodeType)!
        // The node's own ports, not the library's: Player Controls and Button
        // Bank mint theirs from their properties, so a starter that wires one
        // has to carry the port it wired.
        const srcPorts = ((src!.data as StudioNodeData).outputs ?? srcDef.outputs) as typeof srcDef.outputs
        const tgtPorts = ((tgt!.data as StudioNodeData).inputs ?? tgtDef.inputs) as typeof tgtDef.inputs
        const outPort = srcPorts.find((p) => p.id === edge.sourceHandle)
        const inPort = tgtPorts.find((p) => p.id === edge.targetHandle)
        expect(outPort, `${srcDef.type} has output "${edge.sourceHandle}"`).toBeTruthy()
        expect(inPort, `${tgtDef.type} has input "${edge.targetHandle}"`).toBeTruthy()
        expect(portsCompatible(outPort!.dataType, inPort!.dataType)).toBe(true)
      }

      // Loading a template shouldn't trip graph validation errors (missing
      // MatrixOutput, unconnected Frame input, unresolved audio source, etc).
      // Warnings are fine — e.g. a deliberately conservative power estimate.
      //
      // Against the board-aware build, because that is the only build the app
      // performs: `build()` hands back library-default pins that several parts
      // share, and the allocator is what resolves them. The per-board pass
      // above checks the same thing on both reference boards.
      const placed = buildBoardAwareStarter(template, [], 'esp32:esp32:esp32')
      const { errors } = validateGraph(placed.nodes, placed.edges)
      expect(errors).toEqual([])
    })
  }
})

describe('what a starter asks of you, before it loads', () => {
  const byId = (id: string) => STARTER_TEMPLATES.find((template) => template.id === id)!

  it('gives every starter a level, a browser note and a board list led by the board', () => {
    for (const template of STARTER_TEMPLATES) {
      expect(template.guide.level, template.id).toMatch(/^(First patch|Easy|Intermediate|Advanced)$/)
      expect(template.guide.preview.length, template.id).toBeGreaterThan(0)
      expect(template.guide.hardware[0], template.id).toBe('An ESP32 board')
    }
  })

  it('derives the board list from the parts the starter actually builds', () => {
    for (const template of STARTER_TEMPLATES) {
      const types = new Set(template.build().nodes.map((node) => node.data.nodeType))
      const hardware = template.guide.hardware.join(' | ')
      expect(hardware.includes('microphone'), template.id).toBe(types.has('MicInput'))
      expect(hardware.includes('microSD'), template.id).toBe(types.has('SDCard'))
      expect(hardware.includes('amplifier'), template.id).toBe(types.has('Amplifier'))
      expect(/LED (strip|matrix)|HUB75/.test(hardware), template.id).toBe(types.has('MatrixOutput'))
    }
  })

  it('says a strip starter needs a strip and a matrix starter a matrix', () => {
    expect(byId('juggle').guide.hardware).toContain('An LED strip (WS2812B)')
    expect(byId('fire').guide.hardware).toContain('An LED matrix (WS2812B)')
  })

  it('spells out the music starters’ prerequisites', () => {
    expect(byId('generative-show').guide.before?.join(' ')).toMatch(/MP3/)
    expect(byId('generative-show').guide.hardware).toContain('An I2S amplifier and a speaker')
    const sd = byId('music-sync-sd-show')
    expect(sd.guide.level).toBe('Advanced')
    expect(sd.guide.before?.join(' ')).toMatch(/songs to analyse/i)
    expect(sd.guide.before?.join(' ')).toMatch(/microSD card/)
  })

  it('makes the recommended first patch the gentlest one', () => {
    expect(STARTER_TEMPLATES.find((template) => template.recommended)?.guide.level).toBe('First patch')
  })
})
