// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { starterDemoReelPatterns, starterPlayerPatterns, starterShowPatterns, starterSlideshowPatterns, STARTER_SLIDESHOW_SIZE } from '../../state/patterns/starterShowPatterns'
import { usePatternLibrary } from '../../state/patterns/patternLibrary'
import { useMusicStore } from '../../state/player/musicStore'
import { DEMO_TRACK_FILE } from '../../state/player/demoTrack'
import { DEMO_MUSIC_ENTRY_ID } from '../../state/player/musicLibraryPersistence'
import {
  landOnStartingWorkspace,
  EMBED_DEFAULT_STARTER,
  openBlankProject,
  openEmbedStarter,
  openExampleProject,
  openStarterProject,
  startBlankCanvas,
  startTemplateById,
} from '../startFlow'
import { liveExampleForNode } from '../../components/HelpModal/liveExamples'
import { NODE_LIBRARY } from '../../state/nodeLibrary'
import { useGraphStore, type StudioEdge, type StudioNode } from '../../state/graphStore'
import { displayWidgetGoTo } from '../../state/displays/displayDocument'
import { displayWidgetIsControl, TOUCH_CONTROL_ADD_HANDLE } from '../../state/displays/displayRegistry'
import { displayLayoutIssues } from '../../state/displays/displayEditor'
import { isPhoneDocument } from '../../state/displays/phoneDocument'
import { customDisplayResourceIssues } from '../../state/displays/customDisplayResources'
import { evaluateGraphFull } from '../../state/graphEvaluator'
import { useProjectStore } from '../../state/projectStore'
import { useUiStore } from '../../state/uiStore'
import { blankWorkspace, type PersistedWorkspace } from '../../state/workspacePersistence'
import { useUploadStore } from '../../state/upload/uploadStore'
import { DEFAULT_BOARD_PROFILE_ID, MUSIC_PLAYER_BOARD_PROFILE_ID } from '../../build/hardware'
import { estimateFirmwareRam, findFirmwareRamBudgetIssue, sdPlayerStaticRamBytes } from '../firmwareRamEstimate'
import { buildGraphDiagnostics, validateGraph } from '../validateGraph'

const defaultDecision = useUiStore.getState().requestNewProjectDecision
const defaultConfirm = useUiStore.getState().requestConfirm

describe('startFlow', () => {
  beforeEach(() => {
    useGraphStore.getState().loadGraph([], [])
    useUiStore.getState().setHardwareShelfCategory('displays')
  })

  /*
   * The shelf remembers which category you had open, because it unmounts on
   * every trip to another workspace. A blank sketch is the one moment that
   * memory means nothing: there is nothing on the bench, so no section of the
   * shelf is the one you were working in.
   */
  it('closes every hardware shelf category for a blank sketch', () => {
    startBlankCanvas()
    expect(useUiStore.getState().hardwareShelfCategory).toBe('led-outputs')
    // The Board survives a blank canvas; it describes the bench, not the patch.
    expect(useGraphStore.getState().nodes.filter((node) => node.data.nodeType !== 'Board')).toEqual([])
  })

  /*
   * Where a freshly installed workspace lands. Blank goes to Hardware because
   * naming a board is the only work available; a blank Graph canvas asks for
   * wiring against hardware nobody has chosen.
   */
  it('lands a blank sketch on Hardware, shelf open and every category shut', () => {
    useUiStore.setState({ workspaceMode: 'build', sidebarOpen: false })
    useUiStore.getState().setHardwareShelfCategory('displays')
    startBlankCanvas()
    expect(useUiStore.getState().workspaceMode).toBe('hardware')
    // The shelf is what the tab is for, so it is open; nothing is on the bench
    // yet, so no section of it is the one being worked in.
    expect(useUiStore.getState().sidebarOpen).toBe(true)
    expect(useUiStore.getState().hardwareShelfCategory).toBe('led-outputs')
  })

  it('owes the controller nudge again on a new blank project', () => {
    useUiStore.getState().dismissControllerHint()
    startBlankCanvas()
    expect(useUiStore.getState().controllerHintDismissed).toBe(false)
  })

  it('leaves a workspace with content where it is', () => {
    startTemplateById('juggle')
    useUiStore.setState({ workspaceMode: 'graph' })
    landOnStartingWorkspace()
    expect(useUiStore.getState().workspaceMode).toBe('graph')
  })

  it('counts emptiness without the Board node every root graph carries', () => {
    // A node count would never read zero, so the rule would never fire.
    useGraphStore.getState().loadGraph([], [])
    expect(useGraphStore.getState().nodes.some((node) => node.data.nodeType === 'Board')).toBe(true)
    useUiStore.setState({ workspaceMode: 'graph' })
    landOnStartingWorkspace()
    expect(useUiStore.getState().workspaceMode).toBe('hardware')
  })

  /*
   * A starter is work to look at, so it lands on Graph with the preview
   * running it. It used to stay on Hardware, where "Start with Juggle" showed
   * an empty bench and the only cue was the Graph tab's flash.
   */
  it('lands a starter on Graph with the preview open', () => {
    useUiStore.setState({ workspaceMode: 'hardware' })
    startTemplateById('juggle')
    expect(useUiStore.getState().workspaceMode).toBe('graph')
    expect(useUiStore.getState().previewPanelOpen).toBe(true)
  })

  it('reopens a preview the user had closed on Graph for a starter', () => {
    useUiStore.setState({ workspaceMode: 'graph' })
    if (useUiStore.getState().previewPanelOpen) useUiStore.getState().togglePreviewPanel()
    expect(useUiStore.getState().previewPanelOpen).toBe(false)
    startTemplateById('juggle')
    expect(useUiStore.getState().previewPanelOpen).toBe(true)
  })

  /*
   * The Music Player's full collection does not fit a classic ESP32's internal
   * RAM, so on the default board the starter opened on a blocked upload. It
   * opens on the ESP32-S3 it is built for; an S3 someone chose stays.
   */
  describe('a show starter\'s board', () => {
    const boardProfile = () =>
      useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'Board')?.data.properties.profileId
    const chooseBoard = (profileId: string) => {
      const board = useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'Board')!
      useGraphStore.getState().selectBoardProfile(board.id, profileId)
    }

    it.each([
      ['Music Player', 'generative-show'],
      ['Performance Generator', 'music-sync-sd-show'],
    ])('opens the %s on the ESP32-S3 N16R8, with pins that board has, from the default board', (_name, id) => {
      expect(boardProfile()).toBe(DEFAULT_BOARD_PROFILE_ID)
      startTemplateById(id)

      expect(boardProfile()).toBe(MUSIC_PLAYER_BOARD_PROFILE_ID)
      expect(useUploadStore.getState().selectedFqbn).toBe('esp32:esp32:esp32s3')
      const { nodes, edges } = useGraphStore.getState()
      const { errors } = validateGraph(nodes, edges, 'esp32:esp32:esp32s3')
      expect(errors.filter((error) => /pin|gpio|RAM/i.test(error))).toEqual([])
    })

    it('keeps an ESP32-S3 board that was already chosen', () => {
      chooseBoard('espressif-esp32-s3-devkitc-1')
      startTemplateById('generative-show')
      expect(boardProfile()).toBe('espressif-esp32-s3-devkitc-1')
    })

    it('leaves the board alone for a starter that names none', () => {
      startTemplateById('juggle')
      expect(boardProfile()).toBe(DEFAULT_BOARD_PROFILE_ID)
    })
  })

  /*
   * The show starters open with bundled audio-reactive patterns — the Music
   * Player with all of them, the Performance Generator with the Exceptional
   * head — as copies that remember their library pattern, so Update from
   * library works on a starter's collection as on one the user filled.
   */
  it.each([
    ['Music Player', 'generative-show', starterPlayerPatterns],
    ['Performance Generator', 'music-sync-sd-show', starterShowPatterns],
  ])('opens the %s starter with bundled audio-reactive patterns in its collection', (_, id, patterns) => {
    startTemplateById(id)
    const graph = useGraphStore.getState()
    const collection = graph.nodes.find((node) => node.data.nodeType === 'PatternCollection')!
    const patternIds = (collection.data.properties as { patternIds: string[] }).patternIds
    const show = patterns()
    expect(patternIds.map((groupId) => graph.graphs[groupId]?.name)).toEqual(show.map((pattern) => pattern.name))
    expect(patternIds.map((groupId) => graph.graphs[groupId]?.sourcePatternId)).toEqual(show.map((pattern) => pattern.id))
    for (const groupId of patternIds) expect(graph.graphData[groupId]?.nodes.length).toBeGreaterThan(0)
    // Bundled patterns ship with the app, so collecting them leaves the
    // starter trusted and its patterns running.
    expect(graph.trusted).toBe(true)
    const library = new Set(usePatternLibrary.getState().patterns.map((pattern) => pattern.id))
    for (const pattern of show) expect(library.has(pattern.id), pattern.name).toBe(true)
  })

  // The seeded list is regenerated from pattern ratings, so a new one could
  // outgrow the board these starters open on.
  it.each([
    ['Music Player', 'generative-show'],
    ['Music-synced SD Show', 'music-sync-sd-show'],
  ])('fits the seeded %s starter inside the firmware RAM gate on its own board', (_, id) => {
    startTemplateById(id)
    const { nodes, edges, graphData } = useGraphStore.getState()
    const estimate = estimateFirmwareRam(nodes, edges, undefined, graphData)!
    // The player figure exists, so the gate has something to judge.
    expect(sdPlayerStaticRamBytes(nodes, edges, estimate.internalBytes, graphData)).toBeGreaterThan(estimate.internalBytes)
    expect(findFirmwareRamBudgetIssue(nodes, edges, undefined, graphData)).toBeNull()
  })

  it.each(['slideshow-browse', 'pattern-slideshow'])('opens the %s starter with standard patterns to step through', (id) => {
    startTemplateById(id)
    const graph = useGraphStore.getState()
    const collection = graph.nodes.find((node) => node.data.nodeType === 'PatternCollection')!
    const patternIds = (collection.data.properties as { patternIds: string[] }).patternIds
    const seeded = starterSlideshowPatterns()
    expect(seeded).toHaveLength(STARTER_SLIDESHOW_SIZE)
    // Non-audio, so they move with no microphone.
    expect(seeded.every((pattern) => pattern.categoryId === 'standard')).toBe(true)
    expect(patternIds.map((groupId) => graph.graphs[groupId]?.name)).toEqual(seeded.map((pattern) => pattern.name))
    expect(graph.trusted).toBe(true)
  })

  // FastLED's own six, in the sketch's order, held ten seconds each with a
  // cut between them, as the sketch plays them. One is a Code node: shipped
  // content, so the starter stays trusted and it runs.
  it('opens the DemoReel100 starter with its six patterns, in order, on a strip', () => {
    startTemplateById('demoreel100')
    const graph = useGraphStore.getState()
    const collection = graph.nodes.find((node) => node.data.nodeType === 'PatternCollection')!
    const patternIds = (collection.data.properties as { patternIds: string[] }).patternIds
    expect(patternIds.map((groupId) => graph.graphs[groupId]?.name)).toEqual([
      'DemoReel Rainbow', 'DemoReel Rainbow Glitter', 'DemoReel Confetti',
      'DemoReel Sinelon', 'DemoReel Juggle', 'DemoReel BPM',
    ])
    expect(starterDemoReelPatterns().every((pattern) => pattern.categoryId === 'standard')).toBe(true)
    const bpm = graph.graphData[patternIds[5]]!.nodes.find((node) => node.data.nodeType === 'Code')
    expect(String(bpm?.data.properties.code)).toContain('PartyColors_p')
    expect(graph.trusted).toBe(true)
    const show = graph.nodes.find((node) => node.data.nodeType === 'PatternSlideshow')!
    expect(show.data.properties).toMatchObject({ order: 'Sequential', minTime: 10, maxTime: 10, transitionSec: 0 })
    const output = graph.nodes.find((node) => node.data.nodeType === 'MatrixOutput')!
    expect(output.data.properties.form).toBe('strip')
  })

  /*
   * The Performance Generator starter's Music Library opens holding the demo
   * track, queued for analysis exactly as a dropped file is. It fetches and
   * decodes a file, so it is held to a trusted workspace and to the start
   * choice that asked for it.
   */
  describe('the demo track in the Performance Generator starter', () => {
    const demoNames = () => useMusicStore.getState().entries.map((entry) => entry.file.name)
    let release: (response: Response) => void
    const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
    // A stand-in rather than `new Response(blob)`: the test's Blob is jsdom's,
    // and Node 22's Response (the CI runtime) rejects a Blob with no stream().
    const mp3 = () => ({
      ok: true, status: 200,
      blob: async () => new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x00])], { type: 'audio/mpeg' }),
    }) as Response

    beforeEach(() => {
      useMusicStore.setState({ entries: [] })
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { release = resolve })))
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      useMusicStore.setState({ entries: [] })
    })

    it('is added to the Music Library when the starter opens', async () => {
      startTemplateById('music-sync-sd-show')
      expect(demoNames()).toEqual([])
      release(mp3())
      await settle()
      expect(demoNames()).toEqual([DEMO_TRACK_FILE])
      // Under the one id every project shares, so its bytes are not stored
      // again for each starter opened.
      expect(useMusicStore.getState().entries[0].id).toBe(DEMO_MUSIC_ENTRY_ID)
    })

    it('is not fetched for a starter with no Music Library', async () => {
      startTemplateById('generative-show')
      await settle()
      expect(fetch).not.toHaveBeenCalled()
    })

    it('is dropped when the workspace stopped being trusted while it loaded', async () => {
      startTemplateById('music-sync-sd-show')
      // Code from elsewhere arrives the way a paste or a pattern drop brings
      // it: with the workspace marked untrusted in the same update.
      useGraphStore.setState((state) => ({
        trusted: false,
        nodes: [...state.nodes, {
          id: 'pasted-code',
          type: 'studioNode',
          position: { x: 0, y: 0 },
          data: {
            label: 'Code', nodeType: 'Code', category: 'pattern',
            properties: { code: 'leds[0] = CRGB(7, 7, 7); // never written on this machine' }, inputs: [], outputs: [],
          },
        } as unknown as StudioNode],
      }))
      expect(useGraphStore.getState().trusted).toBe(false)
      release(mp3())
      await settle()
      expect(demoNames()).toEqual([])
    })

    it('is dropped when another start choice replaced the starter while it loaded', async () => {
      startTemplateById('music-sync-sd-show')
      const first = release
      startTemplateById('juggle')
      first(mp3())
      await settle()
      expect(demoNames()).toEqual([])
    })

    it('leaves the library empty, and says so, when the track cannot be loaded', async () => {
      startTemplateById('music-sync-sd-show')
      release(new Response(null, { status: 404 }))
      await settle()
      expect(demoNames()).toEqual([])
      expect(useUiStore.getState().statusText).toBe('The demo track could not be loaded. Drop your own songs into the Music Library.')
    })
  })

  /*
   * The control starters open with their controls made and wired, as a
   * user's own would be.
   */
  describe('a control starter', () => {
    const loaded = (id: string) => {
      startTemplateById(id)
      const { nodes, edges, displayDocuments } = useGraphStore.getState()
      const byType = (type: string) => nodes.find((node) => node.data.nodeType === type)!
      const wires = (source: StudioNode) => edges.filter((edge) => edge.source === source.id)
        .map((edge) => `${nodes.find((node) => node.id === edge.target)!.data.nodeType}.${edge.targetHandle}`)
      return { nodes, edges, displayDocuments, byType, wires }
    }

    const ledStatus = (nodes: StudioNode[], edges: StudioEdge[]) => {
      const output = nodes.find((node) => node.data.nodeType === 'MatrixOutput')!
      return (evaluateGraphFull(nodes, edges, 1, 16, 16, {}, true).outputs.get(output.id)?.display as {
        status: { enabled: boolean; brightness: number }
      }).status
    }

    it('opens the touch screen starter on its three-screen design with every control wired', () => {
      const { nodes, edges, displayDocuments, byType, wires } = loaded('touch-screen-control')
      const panel = byType('TransportDisplay')
      const touch = byType('TouchInput')
      expect(touch.data.properties.panelId).toBe(panel.id)
      expect(wires(touch)).toEqual([
        'Blobs.speed', 'Blobs.size', 'Blobs.count', 'PaletteBank.previous', 'PaletteBank.next',
        'MatrixOutput.enabled', 'MatrixOutput.brightness',
      ])
      const design = displayDocuments[String(panel.data.properties.displayId)]
      expect(design.screens.map((screen) => screen.name)).toEqual(['Shape', 'Colour', 'Light'])
      // Every wire reaches a socket the design really has, and every control
      // is wired or moves between the screens.
      const outputs = new Set((touch.data.outputs as { id: string }[]).map((port) => port.id))
      const inputs = new Set((panel.data.inputs as { id: string }[]).map((port) => port.id))
      const leaving = edges.filter((edge) => edge.source === touch.id).map((edge) => String(edge.sourceHandle))
      expect(leaving.filter((handle) => !outputs.has(handle))).toEqual([])
      expect(edges.filter((edge) => edge.target === panel.id && !inputs.has(String(edge.targetHandle)))).toEqual([])
      expect(design.widgets.filter((widget) => displayWidgetIsControl(widget.type)
        && !leaving.includes(`widget:${widget.id}:out`) && displayWidgetGoTo(design, widget) === null)).toEqual([])
      // The app's own rules on overlap, reach, separation, legibility and characters.
      expect(displayLayoutIssues(design)).toEqual([])
      expect(customDisplayResourceIssues(design)).toEqual([])
      expect(validateGraph(nodes, edges).errors).toEqual([])
      expect(buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32', displayDocuments })
        .filter((diagnostic) => diagnostic.id !== 'supply-prompt')).toEqual([])
      // A control rests where its property is, so the LEDs open lit.
      expect(ledStatus(nodes, edges)).toMatchObject({ enabled: true, brightness: 1 })
    })

    it('opens the Web Remote starter on its designed page with everything wired', () => {
      const { nodes, edges, displayDocuments, byType, wires } = loaded('web-remote')
      const remote = byType('WebRemoteInput')
      expect(wires(remote)).toEqual([
        'MatrixOutput.enabled', 'MatrixOutput.brightness',
        'Fire.cooling', 'Fire.sparking', 'Fire.intensity', 'Fire.turbulence',
        'PaletteBank.previous', 'PaletteBank.next',
      ])
      const page = displayDocuments[String(remote.data.properties.displayId)]
      expect(isPhoneDocument(page)).toBe(true)
      expect(page.widgets.every((widget) => widget.bounds)).toBe(true)
      // Every socket the page gives the node is wired but the heading's, and no wire misses one.
      const sockets = (ports: unknown) => (ports as { id: string }[]).map((port) => port.id)
        .filter((id) => id !== TOUCH_CONTROL_ADD_HANDLE).sort()
      expect(edges.filter((edge) => edge.source === remote.id).map((edge) => edge.sourceHandle).sort())
        .toEqual(sockets(remote.data.outputs))
      expect(edges.filter((edge) => edge.target === remote.id).map((edge) => edge.targetHandle).sort())
        .toEqual(sockets(remote.data.inputs).filter((id) => id !== 'widget:title:value'))
      // Each control starts where its property is, on the node and on the page.
      const starts = (controls: readonly { id: string; properties: Record<string, unknown> }[]) => (
        Object.fromEntries(controls.map((control) => [control.id, control.properties.initial])))
      const expected = { power: true, brightness: 1, cooling: 55, sparking: 120, intensity: 0.7, turbulence: 1 }
      expect(starts(remote.data.properties.controls as never)).toMatchObject(expected)
      expect(starts(page.widgets)).toMatchObject(expected)
      expect(displayLayoutIssues(page)).toEqual([])
      expect(validateGraph(nodes, edges).errors).toEqual([])
      // Nothing to put right but the Wi-Fi name, which is the user's to enter.
      expect(buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32', displayDocuments })
        .map((diagnostic) => diagnostic.id).filter((id) => id !== 'supply-prompt'))
        .toEqual(['network-config-board-is-missing-its-wi-fi-ssid'])
      expect(ledStatus(nodes, edges)).toMatchObject({ enabled: true, brightness: 1 })
    })

    it('opens the Web Remote Show starter with Auto Change and the arrows running the show', () => {
      const { nodes, edges, displayDocuments, byType, wires } = loaded('web-remote-show')
      const remote = byType('WebRemoteInput')
      expect(wires(remote)).toEqual([
        'PatternSlideshow.autoChange', 'PatternSlideshow.patternPrevious', 'PatternSlideshow.patternNext',
        'MatrixOutput.enabled', 'MatrixOutput.brightness',
      ])
      const page = displayDocuments[String(remote.data.properties.displayId)]
      const sockets = (ports: unknown) => (ports as { id: string }[]).map((port) => port.id)
        .filter((id) => id !== TOUCH_CONTROL_ADD_HANDLE).sort()
      expect(edges.filter((edge) => edge.source === remote.id).map((edge) => edge.sourceHandle).sort())
        .toEqual(sockets(remote.data.outputs))
      // The pattern's name comes over Display; only the headings are left to wire.
      expect(edges.filter((edge) => edge.target === remote.id).map((edge) => edge.targetHandle)).toEqual(['display'])
      expect(sockets(remote.data.inputs)).toEqual(['display', 'widget:auto-label:value', 'widget:title:value'])
      // The show opens changing by itself, and the page says so.
      const starts = Object.fromEntries((remote.data.properties.controls as { id: string; properties: Record<string, unknown> }[])
        .map((control) => [control.id, control.properties.initial]))
      expect(starts).toMatchObject({ 'auto-change': true, power: true, brightness: 1 })
      expect(displayLayoutIssues(page)).toEqual([])
      expect(validateGraph(nodes, edges).errors).toEqual([])
      expect(buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32', displayDocuments })
        .map((diagnostic) => diagnostic.id).filter((id) => id !== 'supply-prompt'))
        .toEqual(['network-config-board-is-missing-its-wi-fi-ssid'])
      expect(ledStatus(nodes, edges)).toMatchObject({ enabled: true, brightness: 1 })
    })

    it('opens the IR Remote and ESP-NOW starters with every wire live', () => {
      for (const id of ['ir-remote', 'esp-now-dimmer']) {
        const { nodes, edges } = loaded(id)
        expect(validateGraph(nodes, edges).errors, id).toEqual([])
        expect(buildGraphDiagnostics(nodes, edges, { selectedFqbn: 'esp32:esp32:esp32' })
          .filter((diagnostic) => diagnostic.id !== 'supply-prompt'), id).toEqual([])
      }
    })
  })

  it('leaves the shelf as the user had it when a starter is loaded', () => {
    // A starter arrives with parts on the bench, so the section they were
    // last in is still a reasonable guess at where they are working.
    startTemplateById('juggle')
    expect(useUiStore.getState().hardwareShelfCategory).toBe('displays')
  })
})

/*
 * A start choice used to load into whatever project was open, so autosave
 * wrote the starter over that project and its file. It now opens as a project
 * of its own, after offering the open one a save.
 */
describe('opening a start choice as its own project', () => {
  const noise = {
    id: 'mine',
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { label: 'Noise', nodeType: 'Noise', category: 'pattern', properties: {}, inputs: [], outputs: [] },
  } as unknown as StudioNode
  const authoredIds = (workspace: PersistedWorkspace | undefined) =>
    (workspace?.nodes ?? []).filter((node) => node.data.nodeType !== 'Board').map((node) => node.id)
  const project = (name: string) => useProjectStore.getState().projects.find((entry) => entry.name === name)
  const currentName = () => {
    const { projects, currentProjectId } = useProjectStore.getState()
    return projects.find((entry) => entry.id === currentProjectId)?.name
  }

  beforeEach(() => {
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useProjectStore.getState().createProject('My Lamp', blankWorkspace())
    useGraphStore.getState().loadGraph([noise], [])
  })

  afterEach(() => {
    useUiStore.setState({ requestNewProjectDecision: defaultDecision, requestConfirm: defaultConfirm })
  })

  it('saves the open project when asked, then opens the starter under its own name', async () => {
    const decide = vi.fn().mockResolvedValue('yes')
    useUiStore.setState({ requestNewProjectDecision: decide })

    await expect(openStarterProject('juggle')).resolves.toBe(true)

    expect(decide).toHaveBeenCalledWith('My Lamp', 'starting a new project', 'new project "Juggle"')
    expect(authoredIds(project('My Lamp')?.workspace)).toEqual(['mine'])
    expect(currentName()).toBe('Juggle')
    expect(useGraphStore.getState().nodes.some((node) => node.id === 'mine')).toBe(false)
  })

  it('leaves the open project as it was when the save is declined', async () => {
    useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })

    await expect(openStarterProject('juggle')).resolves.toBe(true)

    // Not saved, and not overwritten by the starter either.
    expect(authoredIds(project('My Lamp')?.workspace)).toEqual([])
    expect(currentName()).toBe('Juggle')
  })

  it('changes nothing when cancelled', async () => {
    useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('cancel') })

    await expect(openStarterProject('juggle')).resolves.toBe(false)

    expect(currentName()).toBe('My Lamp')
    expect(useProjectStore.getState().projects).toHaveLength(1)
    expect(useGraphStore.getState().nodes.some((node) => node.id === 'mine')).toBe(true)
  })

  it('asks nothing when the open project has nothing in it', async () => {
    useGraphStore.getState().loadGraph([], [])
    const decide = vi.fn()
    useUiStore.setState({ requestNewProjectDecision: decide })

    await openStarterProject('juggle')

    expect(decide).not.toHaveBeenCalled()
    expect(currentName()).toBe('Juggle')
  })

  it('gives a second copy of a saved starter its own name', async () => {
    useGraphStore.getState().loadGraph([], [])
    await openStarterProject('juggle')
    useProjectStore.getState().saveCurrentWorkspace(blankWorkspace(), { userSave: true })
    useGraphStore.getState().loadGraph([], [])
    await openStarterProject('juggle')

    expect(currentName()).toBe('Juggle 2')
    expect(project('Juggle')).toBeTruthy()
  })

  /*
   * A starter opens as a project so autosave has somewhere to write, but
   * nobody chose to keep it. Trying starters one after another, declining
   * each save, used to leave "Juggle", "Juggle 2", "Juggle 3"… behind.
   */
  describe('a starter nobody saved', () => {
    const names = () => useProjectStore.getState().projects.map((entry) => entry.name).sort()

    it('is replaced, not kept, when the next start choice declines the save', async () => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      await openStarterProject('juggle')
      await openStarterProject('juggle')
      await openStarterProject('fire')
      await openStarterProject('juggle')

      expect(names()).toEqual(['Juggle', 'My Lamp'])
      expect(currentName()).toBe('Juggle')
    })

    it('is kept once saved, and stops being a draft', async () => {
      const decide = vi.fn().mockResolvedValue('no')
      useUiStore.setState({ requestNewProjectDecision: decide })
      await openStarterProject('juggle')
      decide.mockResolvedValue('yes')
      await openStarterProject('juggle')

      expect(names()).toEqual(['Juggle', 'Juggle 2', 'My Lamp'])
      expect(project('Juggle')?.draft).toBeUndefined()
      expect(project('Juggle 2')?.draft).toBe(true)
    })

    it('stays a draft through autosave', async () => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      await openStarterProject('juggle')
      useProjectStore.getState().saveCurrentWorkspace(blankWorkspace())

      expect(project('Juggle')?.draft).toBe(true)
    })

    it('includes a blank first-visit project the starter took over', async () => {
      useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
      useProjectStore.getState().createProject('New Project', blankWorkspace())
      useGraphStore.getState().loadGraph([], [])
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      await openStarterProject('juggle')
      await openStarterProject('juggle')

      expect(names()).toEqual(['Juggle'])
    })
  })

  /*
   * A first visit (and File > New Project) leaves a blank "New Project" open.
   * A start choice takes it over instead of opening a second project beside
   * it, which left an empty entry in Recent Projects every first run.
   */
  describe('a blank default-named project', () => {
    beforeEach(() => {
      useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
      useProjectStore.getState().createProject('New Project', blankWorkspace())
      useGraphStore.getState().loadGraph([], [])
    })

    it('becomes the starter instead of leaving an empty project behind', async () => {
      const decide = vi.fn()
      useUiStore.setState({ requestNewProjectDecision: decide })

      await expect(openStarterProject('juggle')).resolves.toBe(true)

      expect(decide).not.toHaveBeenCalled()
      expect(useProjectStore.getState().projects.map((entry) => entry.name)).toEqual(['Juggle'])
      expect(currentName()).toBe('Juggle')
    })

    it('takes a free name when the starter already exists', async () => {
      useProjectStore.getState().createProject('Juggle', blankWorkspace())
      useProjectStore.getState().createProject('New Project(1)', blankWorkspace())
      useGraphStore.getState().loadGraph([], [])

      await expect(openStarterProject('juggle')).resolves.toBe(true)

      expect(currentName()).toBe('Juggle 2')
      expect(useProjectStore.getState().projects).toHaveLength(3)
    })

    it('keeps its own name for a blank canvas', async () => {
      await expect(openBlankProject()).resolves.toBe(true)
      expect(useProjectStore.getState().projects.map((entry) => entry.name)).toEqual(['New Project'])
    })

    it('is left alone once it holds work, or carries a name of its own', async () => {
      useGraphStore.getState().loadGraph([noise], [])
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      await expect(openStarterProject('juggle')).resolves.toBe(true)
      expect(useProjectStore.getState().projects.map((entry) => entry.name).sort()).toEqual(['Juggle', 'New Project'])

      useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
      useProjectStore.getState().createProject('Lamp ideas', blankWorkspace())
      useGraphStore.getState().loadGraph([], [])
      await expect(openStarterProject('juggle')).resolves.toBe(true)
      expect(useProjectStore.getState().projects.map((entry) => entry.name).sort()).toEqual(['Juggle', 'Lamp ideas'])
    })
  })

  it('opens a blank canvas as a new default-named project', async () => {
    useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('yes') })

    await expect(openBlankProject()).resolves.toBe(true)

    expect(authoredIds(project('My Lamp')?.workspace)).toEqual(['mine'])
    expect(currentName()).toBe('New Project')
  })

  it('confirms before discarding a graph no project holds', async () => {
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    const confirm = vi.fn().mockResolvedValue(false)
    useUiStore.setState({ requestConfirm: confirm })

    await expect(openStarterProject('juggle')).resolves.toBe(false)

    expect(confirm).toHaveBeenCalledOnce()
    expect(useProjectStore.getState().projects).toEqual([])
  })

  /*
   * A help example used to drop beside whatever was open, tangling itself
   * into a finished project. It is a start choice now: the open project is
   * offered a save and the example opens alone, as its own project.
   */
  describe('a node-reference example', () => {
    const musicPlayer = NODE_LIBRARY.find((node) => node.type === 'PatternMaster')!
    const types = () => useGraphStore.getState().nodes.map((node) => node.data.nodeType)

    it('offers the open project a save, then opens alone under the node\'s name', async () => {
      const decide = vi.fn().mockResolvedValue('yes')
      useUiStore.setState({ requestNewProjectDecision: decide, lastStartChoice: 'juggle' })

      const result = await openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')

      expect(decide).toHaveBeenCalledWith('My Lamp', 'starting a new project', 'new project "Music Player example"')
      expect(authoredIds(project('My Lamp')?.workspace)).toEqual(['mine'])
      expect(currentName()).toBe('Music Player example')
      expect(result?.nodeIds.length).toBeGreaterThan(0)
      expect(types()).not.toContain('Noise')
      expect(types()).toContain('PatternMaster')
      // Lit from the first frame: the collection holds the starter show.
      const collection = useGraphStore.getState().nodes.find((node) => node.data.nodeType === 'PatternCollection')!
      expect((collection.data.properties as { patternIds: string[] }).patternIds).toHaveLength(starterShowPatterns().length)
      // The bench parts the player needs come with it, on the project's board,
      // hidden on the canvas as the hardware view's parts always are.
      expect(types()).toContain('SDCard')
      expect(types()).toContain('Amplifier')
      expect(types()).toContain('Board')
      const bench = useGraphStore.getState().nodes.filter((node) => ['SDCard', 'Amplifier'].includes(node.data.nodeType))
      expect(bench.map((node) => node.hidden)).toEqual([true, true])
      expect(result?.addedNodeIds).not.toContain(bench[0].id)
      // The LED output takes a board pin too, instead of keeping the library
      // default the SD card's chip select also lands on.
      const pin = (type: string, key: string) =>
        useGraphStore.getState().nodes.find((node) => node.data.nodeType === type)?.data.properties[key]
      expect(pin('MatrixOutput', 'dataPin')).not.toBe(pin('SDCard', 'sdCsPin'))
      // On the board the Music Player is built for, not the default one.
      expect(pin('Board', 'profileId')).toBe(MUSIC_PLAYER_BOARD_PROFILE_ID)
      // Not a Start Gallery pick, so "Last start" still names the starter.
      expect(useUiStore.getState().lastStartChoice).toBe('juggle')
      expect(useGraphStore.temporal.getState().pastStates).toEqual([])
    })

    it.each(['PerformanceGenerator', 'MusicLibrary'])('opens the %s example on the ESP32-S3 too', async (type) => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      const node = NODE_LIBRARY.find((entry) => entry.type === type)!
      await openExampleProject(liveExampleForNode(node), `${node.label} example`)
      const board = useGraphStore.getState().nodes.find((entry) => entry.data.nodeType === 'Board')
      expect(board?.data.properties.profileId).toBe(MUSIC_PLAYER_BOARD_PROFILE_ID)
    })

    it('changes nothing when cancelled', async () => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('cancel') })

      await expect(openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')).resolves.toBeNull()

      expect(currentName()).toBe('My Lamp')
      expect(types()).toContain('Noise')
    })

    it('numbers a second copy of an example that was saved', async () => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('yes') })
      await openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')
      await openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')

      expect(currentName()).toBe('Music Player example 2')
      expect(project('Music Player example')).toBeTruthy()
    })

    it('replaces an example left without saving', async () => {
      useUiStore.setState({ requestNewProjectDecision: vi.fn().mockResolvedValue('no') })
      await openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')
      await openExampleProject(liveExampleForNode(musicPlayer), 'Music Player example')

      expect(currentName()).toBe('Music Player example')
      expect(project('Music Player example 2')).toBeUndefined()
    })
  })
})

describe('embedded demo starter', () => {
  beforeEach(() => {
    useProjectStore.setState({ projects: [], currentProjectId: '', recentProjectIds: [] })
    useGraphStore.getState().loadGraph([], [])
  })

  const openName = () => {
    const { projects, currentProjectId } = useProjectStore.getState()
    return projects.find((entry) => entry.id === currentProjectId)?.name
  }

  it('opens the starter the link names', async () => {
    await expect(openEmbedStarter('juggle')).resolves.toBe(true)
    expect(openName()).toBe('Juggle')
  })

  // `?iframe=true` alone, or a starter that has since been renamed or removed.
  it.each(['', 'no-such-starter'])('opens the overview patch when the link names "%s"', async (requested) => {
    await expect(openEmbedStarter(requested)).resolves.toBe(true)
    expect(openName()).toBe('Field Transform Demo')
    expect(EMBED_DEFAULT_STARTER).toBe('field-warp')
  })
})
