import { describe, expect, it } from 'vitest'
import { NODE_LIBRARY, libraryDefaults } from '../../state/nodeLibrary'
import { normalizeDisplayDocument, type DisplayDocument, type DisplayWidget } from '../../state/displays/displayDocument'
import { createPhoneDocument, phoneDocumentControls } from '../../state/displays/phoneDocument'
import { webRemotePageLimit } from '../../state/peripherals/networkCapability'
import type { PhonePageArt } from '../../state/peripherals/phonePage/phonePageHtml'
import { webRemoteOutputs, type WebRemoteControl } from '../../state/peripherals/webRemote'
import { webRemotePageHtml } from '../../state/peripherals/webRemotePage'
import { webRemoteRamBytes } from '../../state/peripherals/webRemoteRam'
import type { StudioEdge, StudioNode } from '../../state/graphStore'
import { estimateFirmwareRam, firmwareRamContributors } from '../firmwareRamEstimate'
import { buildBoardDiagnostics, buildDiagnosticsForBoard, findDeployBlockingErrorsForBoard, validateBoards } from '../multiBoardValidation'
import { webRemoteValidationIssues } from '../partValidation'
import { buildGraphDiagnostics, findDeployBlockingErrors, validateGraph } from '../validateGraph'

/*
 * What Checks and the deploy gate say of a Web Remote with a page design: its
 * size on each board, and controls that are wired or placed without the other.
 */

const ESP32 = 'esp32:esp32:esp32s3'
const ESP8266 = 'esp8266:esp8266:nodemcuv2'
const ICON = 'icon:power'

function node(id: string, nodeType: string, properties: Record<string, unknown> = {}): StudioNode {
  const definition = NODE_LIBRARY.find((entry) => entry.type === nodeType)!
  const merged = { ...libraryDefaults(nodeType), ...properties }
  return { id, type: 'studioNode', position: { x: 0, y: 0 }, data: {
    label: definition.label, nodeType, category: definition.category, properties: merged, inputs: definition.inputs,
    outputs: nodeType === 'WebRemoteInput' ? webRemoteOutputs(merged.controls) : definition.outputs,
  } } as StudioNode
}
const wire = (controlId: string, target = 'dim', targetHandle = 'brightness'): StudioEdge =>
  ({ id: `e-${controlId}`, source: 'r', sourceHandle: `remote:${controlId}`, target, targetHandle }) as StudioEdge

type Placed = Partial<DisplayWidget> & Pick<DisplayWidget, 'id' | 'type'>
const bounds = { x: 0, y: 0, width: 96, height: 48 }

function design(widgets: Placed[]): DisplayDocument {
  return normalizeDisplayDocument({
    ...createPhoneDocument('page', []),
    screens: [{ id: 'main', name: 'Main' }, { id: 'two', name: 'Two' }],
    widgets: widgets.map((widget) => ({ label: widget.id, properties: {}, ...widget })),
  })!
}

const remoteFor = (document: DisplayDocument, properties: Record<string, unknown> = {}) =>
  node('r', 'WebRemoteInput', { title: 'Shelf', controls: phoneDocumentControls(document), displayId: 'page', ...properties })

const issuesOf = (document: DisplayDocument, edges: StudioEdge[] = [], properties: Record<string, unknown> = {}) =>
  webRemoteValidationIssues([remoteFor(document, properties)], ESP32, { edges, displayDocuments: { page: document } })
    .map(({ id, severity, message }) => ({ id, severity, message }))

describe('the page a board can serve', () => {
  it('is 64 KB on ESP32, 32 KB on ESP8266 and unlimited where none is served', () => {
    expect(webRemotePageLimit('esp32:esp32:esp32')).toBe(65536)
    expect(webRemotePageLimit('esp8266:esp8266:d1_mini')).toBe(32768)
    expect([webRemotePageLimit('arduino:avr:uno'), webRemotePageLimit('')]).toEqual([Infinity, Infinity])
  })
})

describe('the page size', () => {
  const document = design([
    { id: 'art', type: 'Image/Icon', bounds, properties: { assetId: ICON } },
    { id: 'go', type: 'Button', bounds: { ...bounds, y: 56 } },
  ])
  const remote = remoteFor(document)
  const nodes = [remote, node('board', 'Board')]
  const edges = [wire('go')]
  const bytes = (art: PhonePageArt) => new TextEncoder()
    .encode(webRemotePageHtml('Shelf', phoneDocumentControls(document), { document, art, live: [] })).length
  /** Art that makes the page exactly this many bytes. */
  const artFor = (size: number): Record<string, PhonePageArt> => {
    const page = { [ICON]: '<svg/>' }
    return { page: { [ICON]: `<svg/>${'a'.repeat(size - bytes(page))}` } }
  }
  const sizeErrors = (fqbn: string, phonePageArt?: Record<string, PhonePageArt>, own = nodes) =>
    findDeployBlockingErrors(own, edges, fqbn, { page: document }, {}, phonePageArt).filter((error) => error.includes('KB'))

  it('refuses a page over 32 KB on ESP8266 and allows it on ESP32', () => {
    const over = artFor(32769)
    expect(bytes(over.page)).toBe(32769)
    expect(sizeErrors(ESP8266, over)).toEqual([expect.stringMatching(/33 KB.*32 KB/)])
    expect(sizeErrors(ESP8266, artFor(32768))).toEqual([])
    expect(sizeErrors(ESP32, over)).toEqual([])
    expect(sizeErrors(ESP32, artFor(65536))).toEqual([])
    expect(sizeErrors(ESP32, artFor(65537))).toEqual([expect.stringMatching(/65 KB.*64 KB/)])
  })

  it('counts bytes, not characters', () => {
    // Over the limit in UTF-8, under it in characters.
    const words = design([
      { id: 'art', type: 'Image/Icon', bounds, properties: { assetId: ICON } },
      { id: 'go', type: 'Button', label: 'é'.repeat(40), bounds: { ...bounds, y: 56 } },
    ])
    const page = (svg: string) => webRemotePageHtml('Shelf', phoneDocumentControls(words), { document: words, art: { [ICON]: svg }, live: [] })
    const svg = `<svg/>${'a'.repeat(32769 - new TextEncoder().encode(page('<svg/>')).length)}`
    expect(page(svg).length).toBeLessThanOrEqual(32768)
    expect(findDeployBlockingErrors([remoteFor(words), nodes[1]], edges, ESP8266, { page: words }, {}, { page: { [ICON]: svg } })
      .filter((error) => error.includes('KB'))).toEqual([expect.stringMatching(/33 KB.*32 KB/)])
  })

  it('is the same answer in Checks, the Upload tab and the gate', () => {
    const phonePageArt = artFor(40000)
    const options = { displayDocuments: { page: document }, phonePageArt }
    const targets = { board: ESP8266 }
    const ids = [
      buildGraphDiagnostics(nodes, edges, { ...options, selectedFqbn: ESP8266 }),
      buildBoardDiagnostics(nodes, edges, { ...options, targets, defaultFqbn: ESP8266 }),
      buildDiagnosticsForBoard(nodes, edges, 'board', { ...options, targets, defaultFqbn: ESP8266 }),
    ].map((issues) => issues.filter((issue) => issue.id === 'r-web-remote-page-size').map((issue) => issue.severity))
    expect(ids).toEqual([['error'], ['error'], ['error']])
    expect(findDeployBlockingErrorsForBoard(nodes, edges, 'board', ESP8266, { page: document }, {}, phonePageArt)
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
    expect(validateGraph(nodes, edges, ESP8266, { page: document }, {}, phonePageArt).errors
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
    expect(validateBoards(nodes, edges, targets, { page: document }, {}, ESP8266, phonePageArt).errors
      .filter((error) => error.includes('32 KB'))).toHaveLength(1)
  })

  it('waits until the page has all its art', () => {
    expect(sizeErrors(ESP8266)).toEqual([])
    expect(sizeErrors(ESP8266, {})).toEqual([])
    expect(sizeErrors(ESP8266, { page: {} })).toEqual([])
  })

  it('needs no art for a page that draws none', () => {
    const wordy = design(Array.from({ length: 60 }, (_, index) => (
      { id: `t${index}`, type: 'Text' as const, bounds, properties: { text: '"'.repeat(120) } })))
    expect(findDeployBlockingErrors([remoteFor(wordy)], [], ESP8266, { page: wordy }).filter((error) => error.includes('KB')))
      .toHaveLength(1)
  })

  it('is asked of a page that is only a background', () => {
    const backdrop = design([])
    const page = { ...backdrop, theme: { ...backdrop.theme, background: { kind: 'image' as const, assetId: 'background:02-cyber-cyan:240x320' } } }
    const art = { page: { 'background:02-cyber-cyan:240x320': 'a'.repeat(40000) } }
    expect(webRemoteValidationIssues([remoteFor(page)], ESP8266, { displayDocuments: { page }, phonePageArt: art }).map((issue) => issue.id))
      .toEqual(['r-web-remote-page-size', 'r-web-remote-nothing-placed'])
  })

  it('is not asked of a list page', () => {
    expect(sizeErrors(ESP8266, artFor(40000), [remoteFor(document, { displayId: undefined })])).toEqual([])
  })
})

describe('controls and their places', () => {
  it('warns about wired but unplaced, placed but unused, and nothing placed', () => {
    const document = design([
      { id: 'level', type: 'Slider', label: 'Level' },
      { id: 'speed', type: 'Dial', label: 'Speed', bounds },
      { id: 'hue', type: 'Colour Picker', label: 'Hue', bounds: { ...bounds, y: 56 } },
      { id: 'spare', type: 'Toggle', label: 'Spare' },
    ])
    expect(issuesOf(document, [wire('level'), wire('hue')])).toEqual([
      { id: 'r-web-remote-unplaced', severity: 'warning', message: expect.stringContaining('Level') },
      { id: 'r-web-remote-unused', severity: 'warning', message: expect.stringContaining('Speed') },
    ])
    const messages = issuesOf(document, [wire('level'), wire('hue')]).map((issue) => issue.message).join()
    expect(messages).not.toMatch(/Spare|Hue/)
    const empty = design([{ id: 'level', type: 'Slider', label: 'Level' }])
    expect(issuesOf(empty, [wire('level')]).map((issue) => issue.id)).toEqual(['r-web-remote-nothing-placed'])
    expect(issuesOf(design([])).map((issue) => issue.id)).toEqual(['r-web-remote-nothing-placed'])
  })

  it('counts a Button with Go to screen as used', () => {
    const button = (goTo: string) => design([{ id: 'go', type: 'Button', bounds, properties: { goTo } }])
    expect(issuesOf(button('two'))).toEqual([])
    // Its own screen, or one that is gone, goes nowhere.
    expect(issuesOf(button('main')).map((issue) => issue.id)).toEqual(['r-web-remote-unused'])
    expect(issuesOf(button('gone')).map((issue) => issue.id)).toEqual(['r-web-remote-unused'])
  })

  it('says none of it for a remote without a design', () => {
    const document = design([{ id: 'level', type: 'Slider' }, { id: 'speed', type: 'Dial', bounds }])
    expect(issuesOf(document, [wire('level')], { displayId: undefined })).toEqual([])
    expect(issuesOf(document, [wire('level')], { displayId: 'gone' })).toEqual([])
  })

  it('reaches Checks and the warnings, and holds no upload', () => {
    const document = design([{ id: 'level', type: 'Slider', label: 'Level' }])
    const nodes = [remoteFor(document)]
    const cards = buildGraphDiagnostics(nodes, [], { selectedFqbn: ESP32, displayDocuments: { page: document } })
    expect(cards.find((issue) => issue.id === 'r-web-remote-nothing-placed')).toMatchObject({ severity: 'warning', screenDesignId: 'page' })
    const result = validateGraph(nodes, [], ESP32, { page: document })
    expect(result.warnings.some((warning) => warning.includes('nothing placed'))).toBe(true)
    expect(result.errors.some((error) => error.includes('placed'))).toBe(false)
  })
})

describe('the RAM a remote costs', () => {
  const many = (type: WebRemoteControl['type'], count: number) => ({
    controls: Array.from({ length: count }, (_, index) => ({ id: `c${index}`, type, label: `C${index}`, properties: {} })),
  })

  it('counts a remote in the RAM estimate', () => {
    // The server's started flag is a word beside the controls, and each Button has a hold timer.
    expect(webRemoteRamBytes(many('Slider', 32))).toBe(128 + 4)
    expect(webRemoteRamBytes(many('Text Entry', 3))).toBe(3 * (4 + 64) + 4)
    expect(webRemoteRamBytes(many('Button', 2))).toBe(2 * (4 + 4) + 4)
    const out = node('out', 'MatrixOutput', { width: 8, height: 8 })
    const bare = estimateFirmwareRam([out], [])!
    const held = estimateFirmwareRam([out, node('r', 'WebRemoteInput', many('Slider', 32))], [])!
    expect(held.internalBytes - bare.internalBytes).toBe(132)
    expect(firmwareRamContributors(held)).toContainEqual({ label: 'web remote', bytes: 132 })
    expect(firmwareRamContributors(bare).map(({ label }) => label)).not.toContain('web remote')
  })
})
