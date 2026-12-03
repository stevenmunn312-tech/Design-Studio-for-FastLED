// What is on the Hardware workspace's bench, read from the root graph: each
// input part, fixture and LED output paired with its catalogue entry and the
// geometry the bench draws it with.
import { useMemo } from 'react'
import { nextFreeLedDataPin } from '../../build/pins/ledPinAssignment'
import { ringDiameterMm, partPinLabelForProperty, partRenderSrc } from '../../build/parts/partCatalogue'
import { normalizeButtonBankEntries, buttonBankHandle } from '../../state/player/buttonBank'
import { resolvePartIdentity } from '../../build/parts/partOptions'
import { usePartCatalogueVersion } from '../../build/parts/usePartCatalogueVersion'
import { INTEGRATED_BOARD_PROFILE_KEY } from '../../build/boards/integratedBoardHardware'
import { boardScreensFor } from './benchScreenGeometry'
import { boardLogicVolts, boardProfileById, type PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import { UNRESOLVED_CUSTOM_BOARD_PROFILE } from '../../build/boards/customBoardProfile'
import { ledPitchMm, DEFAULT_BOARD_PROFILE_ID, WS2812B_PITCH_MM } from '../../build/hardware'
import {
  outputForm, outputGridDims, LED_OUTPUT_FORM_LABELS, ringStartAngle, ringDirection, corkscrewTurns,
  corkscrewStartAngle, corkscrewDirection, corkscrewDiameterMm, corkscrewHeightMm,
} from '../../state/output/ledOutputForm'
import {
  inputPartEntries, LED_OUTPUT_NODE_TYPE, FIXTURE_PARTS, modulePinKeys, MODULE_PIN_LABELS, numericPinSummary,
  VU_PAIR_WIDTH_MM, CATALOGUE_SENSOR_NODE_TYPES,
} from './hardwarePartCatalog'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { stereoVuPinKeys } from '../../state/nodeLibrary'
import { stereoVuRailCounts } from '../../state/audio/stereoVuSizing'
import { batteryPackFootprint } from '../../state/peripherals/battery'
import { dataLanePlan } from '../../state/output/dataLanes'

export interface BenchPartsInputs {
  nodes: StudioNode[]
  edges: StudioEdge[]
  selectedBoard: PhysicalBoardProfile | undefined
  /** The project's custom board is selected but does not resolve. */
  boardUnresolved?: boolean
}

/** Whether a node's `partId` property chooses a module (an empty or missing one does not). */
function namesAPart(partId: unknown): boolean {
  return typeof partId === 'string' && partId !== ''
}

/** The parts on the bench, recomputed only when the root graph changes. */
export function useBenchParts({ nodes, edges, selectedBoard, boardUnresolved = false }: BenchPartsInputs) {
  // A part registered after load changes what a node's module resolves to.
  const catalogue = usePartCatalogueVersion()
  /*
   * Every input part on the canvas, paired with its catalogue entry. Several
   * buttons are ordinary, so a part id has to distinguish them — the entry's
   * own id for the first, then the node id, which is stable across re-renders.
   */
  const inputParts = useMemo(() => {
    const seen = new Map<string, number>()
    return nodes
      .flatMap((node) => {
        const props = node.data.properties as Record<string, unknown>
        const entry = inputPartEntries().find((candidate) =>
          candidate.nodeType === node.data.nodeType
          && candidate.properties?.partId === props.partId,
        ) ?? (namesAPart(props.partId) || CATALOGUE_SENSOR_NODE_TYPES.has(node.data.nodeType)
          // A part that names a module is that module's footprint or nothing.
          // Another part's would draw a different module in its place (a
          // downloaded or unknown part must not pass as the first bundled one
          // of its type); the validator names the missing part. Only a node
          // that names no part at all is its type's default.
          ? undefined
          : inputPartEntries().find((candidate) => candidate.nodeType === node.data.nodeType))
        if (!entry) return []
        const index = seen.get(entry.nodeType) ?? 0
        seen.set(entry.nodeType, index + 1)
        const bankFirst = entry.nodeType === 'ButtonBank'
          ? normalizeButtonBankEntries(props.buttons)[0]
          : undefined
        return [{
          entry,
          node,
          partId: index === 0 ? entry.partId : `${entry.partId}-${node.id}`,
          /** The catalogued module this node is, when it names one. */
          modulePartId: resolvePartIdentity(node.data.nodeType, props)?.entry?.partId
            ?? (typeof props.partId === 'string' ? props.partId : null),
          signalKey: `${node.id}:${bankFirst ? buttonBankHandle(bankFirst.id) : entry.signalPort}`,
        }]
      })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `catalogue` is the registry version: the memo reads the registry, not a prop
  }, [nodes, catalogue])
  /*
   * Every LED output, in graph order. Not one strip and one panel: a board can
   * drive several, each on its own pin, and the view has to show what is
   * actually on the bench rather than the first of each kind.
  */
  const ledOutputs = useMemo(() => {
    return nodes
      .filter((node) => node.data.nodeType === LED_OUTPUT_NODE_TYPE)
      .map((node) => {
        const props = node.data.properties as Record<string, unknown>
        const form = outputForm(props)
        const isStrip = form === 'strip'
        const isRing = form === 'ring'
        const isCorkscrew = form === 'corkscrew'
        const grid = outputGridDims(props)
        const ledCount = grid.width
        const cols = grid.width
        const rows = grid.height
        // Every part at true scale through the view's one mm-to-pixel factor: a
        // ring's diameter follows from its own circumference, and a HUB75 panel
        // is much denser than addressable tape, which is exactly the difference
        // worth seeing on the bench.
        // Measured where the ring exists, interpolated where it does not — real
        // rings are not linear in LED count, because a small one needs a hub
        // whatever sits on it. See partCatalogue.ringDiameterMm.
        const ringMm = ringDiameterMm(ledCount, props.partId)
        const pitch = ledPitchMm(form, props.partId)
        const feed = edges.find((edge) => edge.target === node.id)
        return {
          node,
          partId: `led-${node.id}`,
          form,
          isStrip,
          isRing,
          isCorkscrew,
          pitchMm: pitch,
          /** Emitters on a grid, at `pitchMm` — a panel or a string, not a ring. */
          gridded: !isRing && !isCorkscrew,
          label: LED_OUTPUT_FORM_LABELS[form],
          cols,
          rows,
          ring: isRing
            ? {
              ledCount,
              startAngle: ringStartAngle(props),
              direction: ringDirection(props),
            }
            : null,
          corkscrew: isCorkscrew
            ? {
              ledCount,
              turns: corkscrewTurns(props),
              startAngle: corkscrewStartAngle(props),
              direction: corkscrewDirection(props),
            }
            : null,
          // A string is a line of emitters, so the bench may draw it broken
          // rather than let a 60-LED run leave the stage. A corkscrew is the
          // same run but wound: its length is already bounded by the cylinder.
          run: isStrip
            ? { axis: 'x' as const, units: cols, unitMm: pitch }
            : null,
          // A string asks for nothing of its own here: its grid is already
          // `N x 1`, so the plain `cols x rows` of square cells every panel is
          // sized by draws it as the one-row panel it is.
          widthMm: isRing
            ? ringMm
            : isCorkscrew
              ? corkscrewDiameterMm(props)
              : cols * pitch,
          heightMm: isRing
            ? ringMm
            : isCorkscrew
              ? corkscrewHeightMm(props)
              : rows * pitch,
          dataPin: Number(props.dataPin ?? 0),
          // "pin 5", or "pins 5, 18, 19" for a chain split across data lanes.
          dataPinsLabel: (() => {
            const pins = [Number(props.dataPin ?? 0), ...dataLanePlan(props).lanePins]
            return pins.length > 1 ? `pins ${pins.join(', ')}` : `pin ${pins[0]}`
          })(),
          signalKey: feed ? `${feed.source}:${feed.sourceHandle ?? 'frame'}` : null,
        }
      })
  }, [edges, nodes])
  // An unresolved custom board never borrows the default stock board's pins.
  const boardProfile = selectedBoard
    ?? (boardUnresolved ? UNRESOLVED_CUSTOM_BOARD_PROFILE : boardProfileById(DEFAULT_BOARD_PROFILE_ID))
  /*
   * LED outputs are limited by the board, not by a count. Multi-output routing
   * is a real feature — several strips and panels on their own pins — so the
   * only true ceiling is a free GPIO. `null` means this board is full, and the
   * action says so rather than adding a colliding pin.
   */
  const nextLedPin = useMemo(
    () => nextFreeLedDataPin(boardProfile, nodes),
    [boardProfile, nodes],
  )
  /*
   * Every fixture on the bench, pictured as the module it actually is.
   *
   * FIXTURE_PARTS can only name a default — its render and footprint are
   * resolved once at module load — so an Amplifier was drawn as a MAX98357A
   * and an SD Card as the 5 V module whatever you had chosen. That is the
   * hardware view telling a quiet lie about the bench, and the SD pair is the
   * case where it bites: the 5 V module and the bare 3.3 V breakout are
   * visibly different boards, and confusing them destroys cards.
   *
   * The catalogue already carries a render and a datasheet-checked size per
   * module, so the part looks itself up rather than inheriting the default's
   * picture.
   */
  /*
   * A panel soldered to the controller (the CYD's) is part of the board, not a
   * module beside it. When the board's render shows that glass, the panel is
   * drawn there and is left out of the fixtures, which would otherwise picture
   * a second, separate display that is not on the bench.
   */
  const boardPanels = useMemo(() => {
    if (!boardProfile || !boardScreensFor(boardProfile.render)) return []
    return nodes
      .filter((node) => (node.data.properties as Record<string, unknown>)[INTEGRATED_BOARD_PROFILE_KEY] === boardProfile.id)
      .map((node) => ({
        node,
        modulePartId: resolvePartIdentity(node.data.nodeType, node.data.properties as Record<string, unknown>)
          ?.entry?.partId ?? null,
      }))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `catalogue` is the registry version: the memo reads the registry, not a prop
  }, [boardProfile, nodes, catalogue])
  const fixtureParts = useMemo(() => {
    const onBoard = new Set(boardPanels.map((panel) => panel.node.id))
    // Layout ids must be unique per part, not per type: SD Card and Amplifier
    // are singletons, but a bench can carry several displays and they would
    // otherwise stack on one another's coordinates.
    const seen = new Map<string, number>()
    return nodes.flatMap((node) => {
    const entry = FIXTURE_PARTS.find((candidate) => candidate.nodeType === node.data.nodeType)
    if (!entry || onBoard.has(node.id)) return []
    const ordinal = seen.get(entry.nodeType) ?? 0
    seen.set(entry.nodeType, ordinal + 1)
    const identity = resolvePartIdentity(node.data.nodeType, node.data.properties as Record<string, unknown>)
    const chosen = identity?.entry
    const moduleKeys = modulePinKeys(entry.nodeType, identity?.option.id)
    const pinFields = moduleKeys
      ? moduleKeys.map((key) => ({
        key,
        label: partPinLabelForProperty(identity?.option.id ?? '', key) ?? MODULE_PIN_LABELS[key] ?? key,
      }))
      // Silkscreen first here too: the KY-012 prints SIG, the KY-006 only S.
      // A VU fixture shows its clock pads only on a clocked chipset.
      : (entry.pinFields ?? []).filter((field) => entry.nodeType !== 'StereoVuMeter'
        || stereoVuPinKeys(node.data.properties as Record<string, unknown>).includes(field.key)).map((field) => ({
        ...field,
        label: partPinLabelForProperty(identity?.option.id ?? '', field.key) ?? field.label,
      }))
    const props = node.data.properties as Record<string, unknown>
    const pinSummary = numericPinSummary(props, pinFields, boardLogicVolts(boardProfile), entry.nodeType, chosen?.partId)
    // The pair's box is as tall as its longer rail; a shorter rail is drawn
    // short inside it (`HardwarePane`), so unequal rails read as unequal.
    const vuLedCount = entry.nodeType === 'StereoVuMeter'
      ? Math.max(stereoVuRailCounts(props).left, stereoVuRailCounts(props).right)
      : null
    const batteryFootprint = entry.nodeType === 'BatteryPack'
      ? batteryPackFootprint(chosen?.partId, props.series, props.parallel)
      : undefined
    const footprint = vuLedCount
      ? { width: VU_PAIR_WIDTH_MM, height: vuLedCount * WS2812B_PITCH_MM }
      : batteryFootprint ?? chosen?.dimensionsMm ?? entry.footprint
    return [{
      entry: {
        ...entry,
        label: identity?.option.label ?? entry.label,
        footprint,
        render: (chosen && partRenderSrc(chosen.partId)) ?? entry.render,
      },
      node,
      partId: ordinal === 0 ? entry.partId : `${entry.partId}-${node.id}`,
      /** The catalogued module this node is, which the bench reads its screen from. */
      modulePartId: chosen?.partId ?? null,
      pinSummary,
      // A rail stands on end, so an unbroken one sets the height every other
      // part is scaled against — the case the break was written for.
      run: vuLedCount
        ? { axis: 'y' as const, units: vuLedCount, unitMm: WS2812B_PITCH_MM }
        : null,
    }]
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `catalogue` is the registry version: the memo reads the registry, not a prop
  }, [boardPanels, boardProfile, nodes, catalogue])

  return { inputParts, ledOutputs, boardProfile, nextLedPin, fixtureParts, boardPanels }
}

/** The bench as useBenchParts reads it; handlers that act on parts take its lists. */
export type BenchParts = ReturnType<typeof useBenchParts>
