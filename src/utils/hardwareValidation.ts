import { collectionPatternIds, patternSetSources } from '../state/patterns/patternSets'
import type { StudioEdge, StudioNode } from '../state/graphStore'
import { engineVersionNumber, type BackendHealth, type CompileCheckResult } from './backendClient'
import { boardByFqbn } from '../state/upload/uploadStore'
import { MIC_SAMPLE_RATE } from '../audio/micAnalysis'
import { controllerSettings, ledOutputSupplyVolts } from '../build/controllerSettings'
import { selectedPhysicalBoardProfile } from '../build/boards/boardProfiles'
import { sdSpiPinsForBoard } from '../build/pins/sdPinDefaults'
import { micModuleFor, micModules } from '../state/peripherals/micModules'
import { isLinearForm, LED_OUTPUT_FORM_LABELS, outputForm, outputGridDims, type LedOutputForm } from '../state/output/ledOutputForm'
import { renderScaleHalf, wantsSupersample } from '../state/output/renderScale'
import { CLOCKED_CHIPSETS, DEFAULT_RGBW_MODE, RGBW_CHIPSET, RGBW_MODE_LABELS, type RgbwMode } from '../state/output/chipsetOptions'
import { partById, partOrigin } from '../build/parts/partCatalogue'
import { collectSavedParts } from '../build/parts/signedParts'
import { PWM_STRIPS_PROPERTY } from '../state/peripherals/pwmLedLoad'
import { matrixWiringApplies, matrixWiringFromProps, type MatrixFirstRun, type MatrixStartCorner } from '../state/output/xyLayout'
import { engineFrameOutputs } from '../state/upload/buildMode'

export type HardwareValidationAction =
  | 'normal-upload'
  | 'wiring-test'
  | 'live-stream'
  | 'generative-show'
  | 'microphone'
  | 'line-input'
  | 'sd-show'

export type ValidationResult = 'pass' | 'fail' | 'not-tested'

export interface ValidationRuntime {
  hostOs: string
  browser: string
  userAgent: string
}

export interface ValidationGap {
  id: string
  label: string
  reason: string
}

export interface ValidationCheck {
  id: string
  label: string
  detail: string
}

export interface HardwareValidationProfile {
  schemaVersion: 1
  appVersion: string
  action: HardwareValidationAction
  configurationKey: string
  environment: ValidationRuntime
  controller: {
    board: string
    fqbn: string
    engine: string
    engineVersion: string
  }
  matrix: {
    /** Kept under the schema-v1 `matrix` key for report compatibility; form
     *  records what the LED target actually is. */
    form: LedOutputForm
    chipset: string
    colorOrder: string
    width: number
    height: number
    layout: string
    serpentine: boolean
    /** Present only when not the top-left / horizontal default, so the
     *  configuration key of every output saved before they existed holds. */
    startCorner?: MatrixStartCorner
    firstRun?: MatrixFirstRun
    dataPin: number
    clockPin: number | null
    brightness: number
    correction: string
    whitePoint?: string
    /** Present only for an RGBW strip off its default mode, so unset configuration keys hold. */
    rgbwMode?: string
    /** Present only for a half-resolution render, so unset configuration keys hold. */
    renderScale?: string
    /** Retired setting (FastLED turns dithering off at the first show), kept
     *  so every existing configuration key holds. */
    dither: boolean
    overclock: number
    powerLimit: boolean
    volts: number | null
    milliamps: number | null
    tilesX: number | null
    tilesY: number | null
    tileSerpentine: boolean | null
    tileRotations: string | null
    customMap: string | null
    psram: string | null
    supersample: boolean
  }
  peripherals: {
    microphone: string | null
    lineInput: string | null
    sdCard: string | null
  }
  show: {
    patternCount: number
    transitions: string[]
    beatTrigger: boolean
    particleOverlay: boolean
    groupInputModulation: boolean
  }
  features: string[]
  capacity: {
    flash: string
    ram: string
  }
  gaps: ValidationGap[]
  checks: ValidationCheck[]
}

export interface HardwareValidationSubmission {
  profile: HardwareValidationProfile
  recordedAt: string
  hostOs: string
  browser: string
  results: Record<string, ValidationResult>
  notes: string
}

const ACTION_LABELS: Record<HardwareValidationAction, string> = {
  'normal-upload': 'Normal USB upload',
  'wiring-test': 'Wiring diagnostic',
  'live-stream': 'Serial live stream',
  'generative-show': 'Generative show',
  microphone: 'On-device microphone',
  'line-input': 'PCM1802 line input',
  'sd-show': 'Music-synced SD show',
}


// User-Agent Client Hints: not yet in TS's bundled DOM lib, so declared locally.
interface UAHighEntropyValues {
  platformVersion?: string
  fullVersionList?: Array<{ brand: string; version: string }>
}

interface UADataLike {
  platform: string
  getHighEntropyValues(hints: string[]): Promise<UAHighEntropyValues>
}

function userAgentData(): UADataLike | undefined {
  if (typeof navigator === 'undefined') return undefined
  return (navigator as Navigator & { userAgentData?: UADataLike }).userAgentData
}

const KNOWN_BROWSER_BRANDS = ['Microsoft Edge', 'Google Chrome', 'Opera', 'Brave', 'Chromium']

function bestBrandEntry(list: Array<{ brand: string; version: string }>): { brand: string; version: string } | undefined {
  for (const name of KNOWN_BROWSER_BRANDS) {
    const match = list.find((entry) => entry.brand === name)
    if (match) return match
  }
  return list.find((entry) => !/Not.?[A-Z]?Brand/i.test(entry.brand))
}

// Windows' Client Hints platformVersion is a coded release marker, not the
// real OS version: major 0 => Windows 7/8/8.1, 1-10 => Windows 10, 13+ => Windows 11.
// It never carries the literal build number (e.g. 26200) — no web API exposes that.
function windowsReleaseFromPlatformVersion(platformVersion: string): string {
  const major = Number(platformVersion.split('.')[0])
  if (!Number.isFinite(major)) return 'Windows'
  if (major >= 13) return 'Windows 11'
  if (major >= 1) return 'Windows 10'
  return 'Windows (7/8/8.1)'
}

/**
 * Refines a fallback ValidationRuntime using the User-Agent Client Hints API
 * (Chromium-based browsers only). Gives an exact browser version and the
 * correct Windows 10 vs. 11 release; the literal OS build number still isn't
 * obtainable from any browser API, so that always needs a manual entry.
 */
export async function detectValidationRuntimeHighEntropy(fallback: ValidationRuntime): Promise<ValidationRuntime> {
  const data = userAgentData()
  if (!data) return fallback
  try {
    const hints = await data.getHighEntropyValues(['platformVersion', 'fullVersionList'])
    const result: ValidationRuntime = { ...fallback }

    const brandEntry = hints.fullVersionList?.length ? bestBrandEntry(hints.fullVersionList) : undefined
    if (brandEntry) result.browser = `${brandEntry.brand} ${brandEntry.version}`

    if (hints.platformVersion) {
      if (data.platform === 'Windows') {
        result.hostOs = `${windowsReleaseFromPlatformVersion(hints.platformVersion)} — exact build not exposed by the browser, please add it`
      } else if (data.platform === 'macOS') {
        result.hostOs = `macOS ${hints.platformVersion}`
      }
    }
    return result
  } catch {
    return fallback
  }
}

function nodeType(node: StudioNode): string {
  return String(node.data.nodeType ?? '')
}

function props(node: StudioNode | undefined): Record<string, unknown> {
  return (node?.data.properties ?? {}) as Record<string, unknown>
}

function activePlayerParticles(nodes: StudioNode[], edges: StudioEdge[], master: StudioNode | undefined): StudioNode | undefined {
  if (!master) return undefined
  const particleEdge = edges.find((edge) => edge.target === master.id && edge.targetHandle === 'particleFx')
  const particles = particleEdge && nodes.find((node) => node.id === particleEdge.source && nodeType(node) === 'PlayerParticles')
  if (!particles) return undefined
  const enabledIsWired = edges.some((edge) => edge.target === particles.id && edge.targetHandle === 'enabled')
  return props(particles).enabled === true || enabledIsWired ? particles : undefined
}

function n(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function hashString(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function percent(result: CompileCheckResult | null | undefined, key: 'flash' | 'ram'): string {
  const size = result?.[key]
  return size ? `${size.percent}% (${size.usedBytes}/${size.limitBytes} bytes)` : 'not measured'
}

function customMapSummary(value: unknown): string {
  const source = String(value ?? '').trim()
  if (!source) return 'empty'
  try {
    const parsed = JSON.parse(source) as unknown
    if (!Array.isArray(parsed)) return `non-array · map-${hashString(source)}`
    return `${parsed.length} entries · map-${hashString(JSON.stringify(parsed))}`
  } catch {
    return `invalid JSON · map-${hashString(source)}`
  }
}

export function validationActionLabel(action: HardwareValidationAction): string {
  return ACTION_LABELS[action]
}

export function detectValidationRuntime(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): ValidationRuntime {
  const browserMatch = userAgent.match(/Edg\/([\d.]+)/)
    ?? userAgent.match(/Chrome\/([\d.]+)/)
    ?? userAgent.match(/Firefox\/([\d.]+)/)
    ?? userAgent.match(/Version\/([\d.]+).*Safari\//)
  const browser = !browserMatch
    ? 'Unknown — please enter browser and version'
    : userAgent.includes('Edg/') ? `Microsoft Edge ${browserMatch[1]}`
    : userAgent.includes('Chrome/') ? `Google Chrome ${browserMatch[1]}`
    : userAgent.includes('Firefox/') ? `Mozilla Firefox ${browserMatch[1]}`
    : `Safari ${browserMatch[1]}`

  const macMatch = userAgent.match(/Mac OS X ([\d_]+)/)
  const hostOs = /Windows NT/.test(userAgent)
    ? 'Windows — please add edition and build'
    : macMatch
      ? `macOS ${macMatch[1].replace(/_/g, '.')}`
      : /Linux/.test(userAgent)
        ? 'Linux — please add distribution and version'
        : 'Unknown — please enter OS and version'

  return { hostOs, browser, userAgent: userAgent || 'Unavailable' }
}

/** A Performance Generator show the SD player runs on this output: the
 *  generator reaches it and the card is on the bench. SD Card is portless, so
 *  nothing is wired between the card and the output. */
function sdShowDrives(nodes: StudioNode[], edges: StudioEdge[], output: StudioNode | undefined): boolean {
  if (!output || !nodes.some((node) => nodeType(node) === 'SDCard')) return false
  return nodes.some((node) => nodeType(node) === 'PerformanceGenerator'
    && engineFrameOutputs(node, nodes, edges).some((reached) => reached.id === output.id))
}

function defaultAction(nodes: StudioNode[], edges: StudioEdge[]): HardwareValidationAction {
  const output = nodes.find((node) => nodeType(node) === 'MatrixOutput')
  if (sdShowDrives(nodes, edges, output)) return 'sd-show'
  // Either node driving the output runs a collection on the device, which is
  // what this action exercises.
  const engine = nodes.find((node) =>
    nodeType(node) === 'PatternSlideshow' || nodeType(node) === 'PatternMaster')
  if (engine && output && engineFrameOutputs(engine, nodes, edges).some((reached) => reached.id === output.id)) {
    return 'generative-show'
  }
  if (nodes.some((node) => nodeType(node) === 'MicInput')) return 'microphone'
  if (nodes.some((node) => nodeType(node) === 'LineInput')) return 'line-input'
  return 'normal-upload'
}

export function suggestedValidationAction(nodes: StudioNode[], edges: StudioEdge[]): HardwareValidationAction {
  return defaultAction(nodes, edges)
}

function featureList(nodes: StudioNode[], edges: StudioEdge[], matrixProps: Record<string, unknown>): string[] {
  const features: string[] = []
  const output = nodes.find((node) => nodeType(node) === 'MatrixOutput')
  const master = nodes.find((node) => nodeType(node) === 'PatternMaster')
    ?? nodes.find((node) => nodeType(node) === 'PatternSlideshow')
  const performance = nodes.find((node) => nodeType(node) === 'PerformanceGenerator')
  const layout = String(matrixProps.layout ?? 'matrix')
  const form = outputForm(matrixProps)

  if (form === 'strip') features.push('LED String geometry')
  if (form === 'ring') features.push('LED Ring geometry')
  if (form === 'corkscrew') features.push('LED Corkscrew geometry')
  if (!isLinearForm(form) && layout === 'panels') features.push('Tiled panel layout')
  if (!isLinearForm(form) && layout === 'custom') features.push('Custom XY map')
  if (matrixProps.usePsram === true) features.push(`PSRAM (${String(matrixProps.psramMode ?? 'default')})`)
  if (!isLinearForm(form) && wantsSupersample(matrixProps)) features.push('2× supersampling')
  if (renderScaleHalf(matrixProps)) features.push('Half-resolution render')
  const micNode = nodes.find((node) => nodeType(node) === 'MicInput')
  if (micNode) features.push(micFeatureLabel((micNode.data.properties as Record<string, unknown>).partId))
  if (nodes.some((node) => nodeType(node) === 'LineInput')) features.push('PCM1802/on-device line input')

  if (master) {
    const transitionEdge = edges.find((edge) => edge.target === master.id && edge.targetHandle === 'transitions')
    const transitionNode = transitionEdge && nodes.find((node) => node.id === transitionEdge.source)
    const transitions = (props(transitionNode).transitions as string[] | undefined) ?? []
    if (transitions.some((transition) => transition !== 'crossfade')) features.push('Non-crossfade show transitions')
    if (edges.some((edge) => edge.target === master.id && edge.targetHandle === 'beat')) features.push('Beat-triggered show advance')
    if (activePlayerParticles(nodes, edges, master)) features.push('Beat particle overlay')
  }

  if (performance) {
    features.push('Baked song envelopes')
    if (props(performance).useGroupInputs === true) features.push('Group-input modulation')
  }
  if (sdShowDrives(nodes, edges, output)) features.push('SD show provisioning/player')
  features.push(...untestedHardwareFeatures(nodes))
  return features
}

/** Library parts are named in reports as `Library part: <label>`. */
const LIBRARY_PART_FEATURE_PREFIX = 'Library part: '

/**
 * Node types that came with 1.1.0 and have no bench run yet, by the feature
 * label a report names them with. The support matrix lists each under
 * "Experimental until validated"; a recorded row naming the label retires it.
 */
const UNTESTED_NODE_FEATURES: Readonly<Record<string, string>> = {
  GpioExpander: 'GPIO expander',
  AdcExpander: 'ADC expander',
  I2cMultiplexer: 'I2C multiplexer',
  DmxFixture: 'DMX Fixture output',
}

/**
 * Hardware the bench has not run: the 1.1.0 nodes, LED rails above 5 V, plain
 * LED strips on a switch or driver, an RGBW output's White LED modes, and every
 * part from the online library that has no bench record. Library parts are
 * derived from the catalogue, like the microphones, so a newly published part
 * is untested on its own and a part published as `bench` is not.
 */
function untestedHardwareFeatures(nodes: StudioNode[]): string[] {
  const features: string[] = []
  for (const [type, label] of Object.entries(UNTESTED_NODE_FEATURES)) {
    if (nodes.some((node) => nodeType(node) === type)) features.push(label)
  }
  const outputs = nodes.filter((node) => nodeType(node) === 'MatrixOutput')
  const railVolts = [...new Set(outputs.map((node) => ledOutputSupplyVolts(props(node))).filter((volts) => volts > 5))]
  for (const volts of railVolts.sort((a, b) => a - b)) features.push(`${volts} V LED rail`)
  const rgbwModes = new Set(outputs
    .filter((node) => props(node).chipset === RGBW_CHIPSET)
    .map((node) => String(props(node).rgbwMode ?? DEFAULT_RGBW_MODE))
    .filter((mode) => mode !== DEFAULT_RGBW_MODE))
  for (const mode of [...rgbwModes].sort()) {
    features.push(`RGBW White LED: ${RGBW_MODE_LABELS[mode as RgbwMode] ?? mode}`)
  }
  const carriesStrips = nodes.some((node) => (nodeType(node) === 'PowerSwitchOutput' || nodeType(node) === 'PwmDriverOutput')
    && Array.isArray(props(node)[PWM_STRIPS_PROPERTY]) && (props(node)[PWM_STRIPS_PROPERTY] as unknown[]).length > 0)
  if (carriesStrips) features.push('Plain LED strips')
  const libraryParts = Object.keys(collectSavedParts(nodes))
    .filter((partId) => partOrigin(partId) === 'downloaded')
    .map((partId) => partById(partId) as { label?: string; verification?: string } | undefined)
    .filter((part) => part && part.verification !== 'bench')
    .map((part) => `${LIBRARY_PART_FEATURE_PREFIX}${part!.label}`)
  features.push(...[...new Set(libraryParts)].sort())
  return features
}

function untestedHardwareReason(feature: string): string | undefined {
  if (feature.startsWith(LIBRARY_PART_FEATURE_PREFIX)) {
    return 'This part comes from the online parts library and has no dated hardware record.'
  }
  if (Object.values(UNTESTED_NODE_FEATURES).includes(feature)) {
    return 'This node is experimental: built from the makers\' documents, with no dated hardware record.'
  }
  if (/^\d+(\.\d+)? V LED rail$/.test(feature)) {
    return 'No LED output above 5 V has run on a bench through the planned wiring.'
  }
  if (feature.startsWith('RGBW White LED: ')) {
    return 'The RGBW White LED modes other than Exact colours have not run on a strip.'
  }
  if (feature === 'Plain LED strips') {
    return 'Plain LED strips on a Power Switch or PWM Driver have no dated hardware record.'
  }
  return undefined
}

interface RecordedHardwareTarget {
  /** Human-readable evidence anchor; kept beside the executable matcher so a
   *  coverage claim cannot lose the report that justifies it. */
  evidence: string
  fqbn: string
  engine: string
  chipset: string
  form: LedOutputForm
  width: number
  height: number
  layout: string
  serpentine: boolean
  psram: string | null
  actions: HardwareValidationAction[]
  features?: string[]
}

/**
 * Reviewed end-to-end rows from docs/release/beta-support-matrix.md.
 *
 * Actions belong to the exact target that was exercised. Keeping them on each
 * record prevents one normal-upload report from silently graduating wiring,
 * streaming, or show paths on the same board and LEDs.
 */
const RECORDED_HARDWARE_TARGETS: RecordedHardwareTarget[] = [
  {
    evidence: 'Original ESP32-S3 16x16 records (2026-06-26) plus hw-59a1bb36, hw-f31a7f82, and hw-e791188d',
    fqbn: 'esp32:esp32:esp32s3', engine: 'fbuild', chipset: 'WS2812B',
    form: 'matrix', width: 16, height: 16, layout: 'matrix', serpentine: true, psram: null,
    actions: ['normal-upload', 'wiring-test', 'live-stream', 'generative-show', 'microphone'],
  },
  {
    evidence: 'Classic ESP32 bring-up (2026-08-16)',
    fqbn: 'esp32:esp32:esp32', engine: 'fbuild', chipset: 'WS2812B',
    form: 'matrix', width: 16, height: 16, layout: 'matrix', serpentine: true, psram: null,
    actions: ['normal-upload'],
  },
  {
    evidence: 'Classic ESP-32D DS3231 record (2026-08-21)',
    fqbn: 'esp32:esp32:esp32doit-devkit-v1', engine: 'fbuild', chipset: 'WS2812B',
    form: 'matrix', width: 16, height: 16, layout: 'matrix', serpentine: true, psram: null,
    actions: ['normal-upload'],
  },
  {
    evidence: 'hw-f57928b9, hw-7adaec6f, and hw-b0b34ed3 (2026-07-25)',
    fqbn: 'esp8266:esp8266:nodemcuv2', engine: 'arduino-cli', chipset: 'WS2812B',
    form: 'strip', width: 10, height: 1, layout: 'matrix', serpentine: false, psram: null,
    actions: ['normal-upload', 'wiring-test', 'live-stream'],
    features: ['LED String geometry'],
  },
  {
    evidence: 'GitHub issues #200 and #202, hw-14e7d6c0 and hw-86de9ad2 (2026-08-24)',
    fqbn: 'esp32:esp32:esp32s3', engine: 'fbuild', chipset: 'WS2812B',
    form: 'strip', width: 60, height: 1, layout: 'matrix', serpentine: false, psram: 'opi',
    actions: ['normal-upload', 'live-stream'],
    features: ['LED String geometry', 'PSRAM (opi)'],
  },
  {
    evidence: 'GitHub issues #203 and #204, hw-b1bb1cf3 and hw-0e6da4b4 (2026-08-24)',
    fqbn: 'esp32:esp32:esp32s3', engine: 'fbuild', chipset: 'WS2812B',
    form: 'strip', width: 65, height: 1, layout: 'matrix', serpentine: false, psram: 'opi',
    actions: ['microphone', 'live-stream'],
    features: ['LED String geometry', 'PSRAM (opi)', 'INMP441/on-device microphone'],
  },
  {
    evidence: 'GitHub issue #194, hw-5cd82ee2 (2026-08-24)',
    fqbn: 'esp32:esp32:esp32s3', engine: 'fbuild', chipset: 'WS2812B',
    form: 'matrix', width: 16, height: 16, layout: 'matrix', serpentine: true, psram: 'opi',
    actions: ['sd-show'],
    features: ['PSRAM (opi)', 'Baked song envelopes', 'Group-input modulation', 'SD show provisioning/player'],
  },
]

/**
 * The bench feature one microphone module stands for.
 *
 * Keyed by module rather than by "a microphone is present", because the
 * recorded rows are per module: an INMP441 run is evidence about an INMP441.
 * Matching an ICS-43434 graph against it would claim a validation nobody made,
 * which is the one thing this file exists to refuse.
 */
export function micFeatureLabel(partId: unknown): string {
  return `${micModuleFor(partId)?.label ?? 'Unknown'}/on-device microphone`
}

function matchingRecordedTargets(profile: Omit<HardwareValidationProfile, 'gaps' | 'checks'>): RecordedHardwareTarget[] {
  const m = profile.matrix
  return RECORDED_HARDWARE_TARGETS.filter((record) =>
    profile.controller.fqbn === record.fqbn
    && profile.controller.engine === record.engine
    && m.chipset === record.chipset
    && m.form === record.form
    && m.width === record.width
    && m.height === record.height
    && m.layout === record.layout
    && m.serpentine === record.serpentine
    // Every recorded bench target was wired top-left by rows.
    && m.startCorner === undefined
    && m.firstRun === undefined
    && m.psram === record.psram
  )
}

function findGaps(profile: Omit<HardwareValidationProfile, 'gaps' | 'checks'>): ValidationGap[] {
  const gaps: ValidationGap[] = []
  const recordedTargets = matchingRecordedTargets(profile)
  if (recordedTargets.length === 0) {
    gaps.push({
      id: 'exact-target',
      label: 'Exact controller + LED configuration',
      reason: 'No supported row matches this board, engine, chipset, dimensions, layout, and PSRAM combination.',
    })
  }

  const actionRecorded = recordedTargets.some((record) => record.actions.includes(profile.action))
  if (!actionRecorded) {
    gaps.push({
      id: `action-${profile.action}`,
      label: ACTION_LABELS[profile.action],
      reason: `This exact target does not have a recorded ${ACTION_LABELS[profile.action].toLowerCase()} validation.`,
    })
  }

  const advanced = new Map<string, string>([
    ['Tiled panel layout', 'Panel tiling and rotation are still experimental.'],
    ['Custom XY map', 'Custom physical-index mappings are still experimental.'],
    ['LED String geometry', 'This non-matrix physical form is still experimental.'],
    ['LED Ring geometry', 'This non-matrix physical form is still experimental.'],
    ['LED Corkscrew geometry', 'This non-matrix physical form is still experimental.'],
    ['2× supersampling', 'Supersampled firmware output has not been recorded on hardware.'],
    ['Baked song envelopes', 'Baked song-envelope playback is awaiting hardware evidence.'],
    ['Group-input modulation', 'Collection-driven group-input modulation is awaiting hardware evidence.'],
    ['SD show provisioning/player', 'SD provisioning, file transfer, player flashing, playback, and sync are awaiting a full hardware record.'],
    ['PCM1802/on-device line input', 'PCM1802 capture compiles for ESP32-S3 but still needs a dated end-to-end hardware record.'],
  ])
  /*
   * Any microphone module with no recorded row anywhere is a gap.
   *
   * Derived from the catalogue rather than named here, so adding a microphone part files it as
   * experimental on its own and recording a bench
   * row for it retires that gap — neither needs this map edited. A module the
   * recorded rows *do* cover is left out, so the ordinary recorded-feature
   * check below decides it per target as before.
   */
  const recordedAnywhere = new Set(RECORDED_HARDWARE_TARGETS.flatMap((record) => record.features ?? []))
  for (const module of micModules()) {
    const feature = micFeatureLabel(module.partId)
    if (recordedAnywhere.has(feature)) continue
    advanced.set(feature, `${module.label} capture is offered but has no dated hardware record on any target.`)
  }
  const recordedFeatures = new Set(recordedTargets.flatMap((record) => record.features ?? []))
  for (const feature of profile.features) {
    if (recordedFeatures.has(feature)) continue
    if (feature.startsWith('PSRAM')) {
      gaps.push({ id: 'feature-psram', label: feature, reason: 'PSRAM modes are still experimental and need a dated hardware record.' })
      continue
    }
    const reason = advanced.get(feature) ?? untestedHardwareReason(feature)
    if (reason) gaps.push({ id: `feature-${feature.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, label: feature, reason })
  }
  return gaps.filter((gap, index, all) => all.findIndex((candidate) => candidate.id === gap.id) === index)
}

function makeChecks(profile: Omit<HardwareValidationProfile, 'gaps' | 'checks'>): ValidationCheck[] {
  const checks: ValidationCheck[] = [
    { id: 'compile', label: 'Compile', detail: 'The generated sketch compiled for the selected board and engine.' },
    { id: 'upload', label: 'Upload', detail: 'The helper flashed the target without an error.' },
    { id: 'led-output', label: 'LED output', detail: 'The LEDs illuminated and a representative animated pattern ran.' },
    { id: 'color-order', label: 'Color order', detail: 'Red, green, and blue appeared on the intended channels.' },
    { id: 'orientation', label: 'Orientation/layout', detail: 'Corners, rows, serpentine direction, panels, and mapping matched the physical build.' },
    { id: 'brightness', label: 'Brightness', detail: 'Master brightness behaved as configured.' },
    { id: 'reconnect', label: 'Reconnect/re-upload', detail: 'The board could be disconnected/reconnected and flashed again.' },
  ]
  if (profile.matrix.powerLimit) checks.push({ id: 'power-cap', label: 'Power cap', detail: 'The configured voltage/current cap visibly limited output as expected.' })
  if (profile.features.some((feature) => feature.endsWith('/on-device microphone'))) checks.push({ id: 'microphone', label: 'Microphone input', detail: 'Live audio drove the expected FFT/beat behavior on-device.' })
  if (profile.features.includes('PCM1802/on-device line input')) checks.push({ id: 'line-input', label: 'PCM1802 line input', detail: 'Left, right, and stereo source material drove the expected FFT/beat behavior on-device without clipping or channel inversion.' })
  if (profile.action === 'wiring-test') {
    const foldedHub75 = profile.matrix.form === 'hub75'
      && profile.matrix.layout === 'panels'
      && (profile.matrix.tilesY ?? 1) > 1
    checks.push({
      id: 'wiring-diagnostic',
      label: foldedHub75 ? 'Diagnostic + panel topology' : 'Diagnostic sequence',
      detail: foldedHub75
        ? 'Solids and chases rendered correctly; every panel showed the expected X/Y coordinate, fixed-color corners, rotation, chain ordinal, and serpentine direction.'
        : 'Solids, gradients, corner marks, indices, and chases all rendered correctly.',
    })
  }
  if (profile.action === 'live-stream') checks.push({ id: 'live-stream', label: 'Live stream', detail: 'The receiver accepted frames, stayed responsive, and released the port cleanly.' })
  if (profile.action === 'generative-show') checks.push({ id: 'show-runtime', label: 'Show runtime', detail: 'Pattern dwell, transitions, beat advance, and overlays behaved as configured.' })
  if (profile.action === 'sd-show') {
    checks.push(
      { id: 'sd-transfer', label: 'SD provisioning', detail: 'Provisioner flash and music/show transfer to the SD card completed.' },
      { id: 'player-flash', label: 'Player flash', detail: 'The final music-show player compiled and flashed.' },
      { id: 'audio-playback', label: 'Audio playback', detail: 'Audio played cleanly through the configured I2S output.' },
      { id: 'av-sync', label: 'Audio/visual sync', detail: 'Lighting events remained acceptably synchronized with the song.' },
    )
  }
  return checks
}

export function buildHardwareValidationProfile(options: {
  nodes: StudioNode[]
  edges: StudioEdge[]
  selectedFqbn: string
  helper: BackendHealth | null | undefined
  capacityResult?: CompileCheckResult | null
  action?: HardwareValidationAction
  runtime?: ValidationRuntime
}): HardwareValidationProfile {
  const { nodes, edges, selectedFqbn, helper, capacityResult } = options
  const matrixNode = nodes.find((node) => nodeType(node) === 'MatrixOutput')
  const p = props(matrixNode)
  const controllerSettingsValue = controllerSettings(nodes)
  const chipset = String(p.chipset ?? 'WS2812B')
  const layout = String(p.layout ?? 'matrix')
  const form = outputForm(p)
  const grid = outputGridDims(p)
  const wiring = matrixWiringFromProps(p)
  const wiringChosen = matrixWiringApplies(p)
  const engine = helper?.engine ?? 'unknown'
  const engineVersion = engine === 'fbuild' ? helper?.fbuildVersion : helper?.version
  const action = options.action ?? defaultAction(nodes, edges)
  const runtime = options.runtime ?? detectValidationRuntime()
  const features = featureList(nodes, edges, {
    ...p,
    usePsram: controllerSettingsValue.usePsram,
    psramMode: controllerSettingsValue.psramMode,
  })
  const mic = nodes.find((node) => nodeType(node) === 'MicInput')
  const micProps = props(mic)
  const lineInput = nodes.find((node) => nodeType(node) === 'LineInput')
  const lineInputProps = props(lineInput)
  const sd = nodes.find((node) => nodeType(node) === 'SDCard')
  const sdProps = props(sd)
  const sdDefaults = sdSpiPinsForBoard(selectedPhysicalBoardProfile(nodes), selectedFqbn)
  const master = nodes.find((node) => nodeType(node) === 'PatternMaster')
    ?? nodes.find((node) => nodeType(node) === 'PatternSlideshow')
  const playerParticles = activePlayerParticles(nodes, edges, master)
  const performance = nodes.find((node) => nodeType(node) === 'PerformanceGenerator')
  const collection = nodes.find((node) => nodeType(node) === 'PatternCollection')
  const played = master ? patternSetSources(nodes, edges, master.id).collections : []
  const transitionEdge = master && edges.find((edge) => edge.target === master.id && edge.targetHandle === 'transitions')
  const transitionNode = transitionEdge && nodes.find((node) => node.id === transitionEdge.source)
  const transitions = ((props(transitionNode).transitions as string[] | undefined) ?? []).map(String)
  const capacityForTarget = capacityResult?.target === selectedFqbn || capacityResult?.target.startsWith(`${selectedFqbn}:`)
    ? capacityResult
    : null
  const base = {
    schemaVersion: 1 as const,
    appVersion: __APP_VERSION__,
    action,
    configurationKey: '',
    environment: runtime,
    controller: {
      board: boardByFqbn(selectedFqbn)?.label ?? 'Unknown board',
      fqbn: selectedFqbn || 'not selected',
      engine,
      engineVersion: engineVersion || 'unknown',
    },
    matrix: {
      form,
      chipset,
      colorOrder: String(p.colorOrder ?? 'GRB'),
      width: grid.width,
      height: grid.height,
      layout,
      serpentine: !isLinearForm(form) && p.serpentine === true,
      ...(wiringChosen && wiring.startCorner !== 'top-left' ? { startCorner: wiring.startCorner } : {}),
      ...(wiringChosen && wiring.firstRun !== 'horizontal' ? { firstRun: wiring.firstRun } : {}),
      dataPin: Math.round(n(p.dataPin, 5)),
      clockPin: CLOCKED_CHIPSETS.has(chipset) ? Math.round(n(p.clockPin, 6)) : null,
      brightness: controllerSettingsValue.brightness,
      correction: String(p.correction ?? 'none'),
      // Omitted when unset so existing configuration keys stay valid.
      ...(renderScaleHalf(p) ? { renderScale: '1/2' } : {}),
      ...(p.whitePoint && p.whitePoint !== 'none' ? { whitePoint: String(p.whitePoint) } : {}),
      ...(chipset === RGBW_CHIPSET && p.rgbwMode && p.rgbwMode !== DEFAULT_RGBW_MODE ? { rgbwMode: String(p.rgbwMode) } : {}),
      dither: p.dither !== false,
      overclock: controllerSettingsValue.overclock,
      powerLimit: controllerSettingsValue.powerLimit,
      volts: controllerSettingsValue.powerLimit ? controllerSettingsValue.volts : null,
      milliamps: controllerSettingsValue.powerLimit ? controllerSettingsValue.milliamps : null,
      tilesX: !isLinearForm(form) && layout === 'panels' ? Math.round(n(p.tilesX, 1)) : null,
      tilesY: !isLinearForm(form) && layout === 'panels' ? Math.round(n(p.tilesY, 1)) : null,
      tileSerpentine: !isLinearForm(form) && layout === 'panels' ? p.tileSerpentine === true : null,
      tileRotations: !isLinearForm(form) && layout === 'panels' ? String(p.tileRotations ?? '') : null,
      customMap: !isLinearForm(form) && layout === 'custom' ? customMapSummary(p.customXYMap) : null,
      psram: controllerSettingsValue.usePsram ? controllerSettingsValue.psramMode : null,
      supersample: !isLinearForm(form) && wantsSupersample(p),
    },
    peripherals: {
      microphone: mic
        ? `WS ${Math.round(n(micProps.i2sWs, 39))} · SCK ${Math.round(n(micProps.i2sSck, 40))} · SD ${Math.round(n(micProps.i2sSd, 41))} · ${MIC_SAMPLE_RATE} Hz · ${String(micProps.channel ?? 'Left')} channel`
        : null,
      lineInput: lineInput
        ? `MCLK ${Math.round(n(lineInputProps.i2sMclk, 15))} · BCLK ${Math.round(n(lineInputProps.i2sBclk, 16))} · LRCLK ${Math.round(n(lineInputProps.i2sLrclk, 17))} · DOUT ${Math.round(n(lineInputProps.i2sDout, 18))} · ${MIC_SAMPLE_RATE} Hz · ${String(lineInputProps.channel ?? 'Both')} channel`
        : null,
      sdCard: sd
        ? `CS ${Math.round(n(sdProps.sdCsPin, sdDefaults?.cs ?? 10))} · SCK ${Math.round(n(sdProps.sdSckPin, sdDefaults?.sck ?? 12))} · MOSI ${Math.round(n(sdProps.sdMosiPin, sdDefaults?.mosi ?? 11))} · MISO ${Math.round(n(sdProps.sdMisoPin, sdDefaults?.miso ?? 13))}`
        : null,
    },
    show: {
      patternCount: played.length > 1
        ? new Set(played.flatMap(collectionPatternIds)).size
        : collectionPatternIds(played[0] ?? collection).length,
      transitions,
      beatTrigger: !!master && edges.some((edge) => edge.target === master.id && edge.targetHandle === 'beat'),
      particleOverlay: !!playerParticles,
      groupInputModulation: props(performance).useGroupInputs === true,
    },
    features,
    capacity: {
      flash: percent(capacityForTarget, 'flash'),
      ram: percent(capacityForTarget, 'ram'),
    },
  }
  const fingerprintSource = JSON.stringify({
    controller: base.controller,
    matrix: base.matrix,
    peripherals: base.peripherals,
    show: base.show,
    action,
    features,
  })
  base.configurationKey = `hw-${hashString(fingerprintSource)}`
  return { ...base, gaps: findGaps(base), checks: makeChecks(base) }
}

function md(value: unknown): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

function resultLabel(result: ValidationResult | undefined): string {
  return result === 'pass' ? 'PASS' : result === 'fail' ? 'FAIL' : 'NOT TESTED'
}

export function formatHardwareValidationReport(submission: HardwareValidationSubmission): string {
  const { profile } = submission
  const m = profile.matrix
  const rows: Array<[string, unknown]> = [
    ['Schema', profile.schemaVersion],
    ['Design Studio for FastLED', profile.appVersion],
    ['Recorded at', submission.recordedAt],
    ['Configuration key', profile.configurationKey],
    ['Test path', ACTION_LABELS[profile.action]],
    ['Host OS', submission.hostOs],
    ['Browser', submission.browser],
    ['User agent', profile.environment.userAgent],
    ['Board', `${profile.controller.board} (${profile.controller.fqbn})`],
    // The raw banner stays in the profile (configuration keys hash it); the
    // row shows only its version, since the banner already names the engine.
    ['Build engine', `${profile.controller.engine} ${engineVersionNumber(profile.controller.engineVersion) ?? 'unknown'}`],
    ['LED target', `${LED_OUTPUT_FORM_LABELS[m.form]} · ${m.chipset} · ${m.colorOrder} · ${m.width}×${m.height}`],
    ['Layout', `${m.layout} · pixel serpentine: ${m.serpentine ? 'yes' : 'no'}${m.startCorner === undefined && m.firstRun === undefined ? '' : ` · LED 0 ${m.startCorner ?? 'top-left'} · first run ${m.firstRun ?? 'horizontal'}`}`],
    ['Pins', `data ${m.dataPin}${m.clockPin == null ? '' : ` · clock ${m.clockPin}`}`],
    ['Output settings', `brightness ${m.brightness} · correction ${m.correction}${m.whitePoint === undefined ? '' : ` · white point ${m.whitePoint}`}${m.rgbwMode === undefined ? '' : ` · RGBW ${m.rgbwMode}`} · overclock ${m.overclock}×`],
    ['Power cap', m.powerLimit ? `${m.volts} V / ${m.milliamps} mA` : 'disabled'],
    ['Panels', m.tilesX == null ? 'n/a' : `${m.tilesX}×${m.tilesY} · chain serpentine ${m.tileSerpentine ? 'yes' : 'no'} · rotations ${m.tileRotations || 'all 0'}`],
    ['Custom XY map', m.customMap ?? 'n/a'],
    ['PSRAM', m.psram ?? 'disabled'],
    ['Supersampling', m.supersample ? 'enabled' : 'disabled'],
    ['Microphone wiring', profile.peripherals.microphone ?? 'not present'],
    ['Line-input wiring', profile.peripherals.lineInput ?? 'not present'],
    ['SD/audio wiring', profile.peripherals.sdCard ?? 'not present'],
    ['Show details', `${profile.show.patternCount} patterns · transitions ${profile.show.transitions.join(', ') || 'crossfade only'} · beat ${profile.show.beatTrigger ? 'wired' : 'unwired'} · particles ${profile.show.particleOverlay ? 'on' : 'off'} · group modulation ${profile.show.groupInputModulation ? 'on' : 'off'}`],
    ['Measured flash', profile.capacity.flash],
    ['Measured RAM', profile.capacity.ram],
    ['Features', profile.features.join(', ') || 'standard graph'],
  ]
  const gapText = profile.gaps.length
    ? profile.gaps.map((gap) => `- **${gap.label}:** ${gap.reason}`).join('\n')
    : '- No known coverage gaps for the recorded target/path.'
  const checkRows = profile.checks
    .map((check) => `| ${md(check.label)} | ${resultLabel(submission.results[check.id])} | ${md(check.detail)} |`)
    .join('\n')

  return [
    '# Design Studio for FastLED hardware validation',
    '',
    '## Exact environment and configuration',
    '',
    '| Field | Value |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${md(label)} | ${md(value)} |`),
    '',
    '## Coverage gaps this run can help close',
    '',
    gapText,
    '',
    '## Observed results',
    '',
    '| Check | Result | What was checked |',
    '| --- | --- | --- |',
    checkRows,
    '',
    '## Notes',
    '',
    submission.notes.trim() || 'None.',
    '',
    '> Submitted explicitly by the tester after reviewing this report. No project content, serial-port name, Wi-Fi details, or device identifier is included.',
  ].join('\n')
}

export function hardwareValidationIssueUrl(report: string, profile: HardwareValidationProfile): string {
  const title = `[Hardware report] ${profile.controller.board} · ${ACTION_LABELS[profile.action]} · ${profile.configurationKey}`
  const query = new URLSearchParams({ title, body: report })
  return `https://github.com/stevenmunn312-tech/Design-Studio-for-FastLED/issues/new?${query}`
}
