import type { PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import type { HardwareManifestItem } from '../../build/hardwareManifest'
import type { ElectricalPlanSummary } from '../../build/power/electricalPlan'
import { ledLines } from '../../build/ledLines'
import { splitButtonRows } from './buttonRows'
import { controllerBox } from './controllerGeometry'
import {
  CONTROLLER_POWER_SLOT_Y,
  OUTPUT_CARD_LABEL_HEIGHT,
  controllerConverterBottom,
  itemLayouts,
  levelShifterChipBottom,
  levelShifterChipCount,
  levelShifterChipY,
  levelShifterForItems,
  partLabelOverhang,
  physicalAssemblyDiagramHeight,
  type DiagramHeightLayers,
} from './physicalDiagramLayout'

/** LED outputs per printed signal page: one four-channel shifter's worth. */
export const OUTPUTS_PER_SIGNAL_PAGE = 4
/** Room kept above a cut for the label and wires of the part below it. */
const CUT_MARGIN = 28
/** The controller's USB or 5 V block below its power slot, which a cut must clear. */
const CONTROLLER_POWER_BLOCK = 110
/** A shifter chip's label sits above its frame. */
const SHIFTER_LABEL_ROOM = 30

export interface SignalPrintPage {
  /** Band of the one signal sheet this page shows. */
  crop: { y: number; height: number }
  /** First and last LED output on the page, counted from 1; absent when it has none. */
  outputs?: { first: number; last: number }
}

/**
 * How the signal-wiring sheet is split across printed pages.
 *
 * The outputs stack down one column, so sixteen of them made a sheet several
 * times taller than it is wide, and one landscape page printed it at about
 * 14%. The sheet is not re-laid out: every page is a band of the same drawing,
 * the way the PSU zones already print, so level-shifter numbers and channels
 * stay the ones the connection schedule names. Cuts fall just above an output
 * card where they can, never through the controller, a shifter chip or a
 * module, and a run that
 * crosses a cut is drawn on both pages, leaving one edge and entering the
 * other. A build with a page's worth of outputs or fewer prints as one page.
 */
export function signalPrintPages(
  boardProfile: PhysicalBoardProfile,
  manifestItems: HardwareManifestItem[],
  plan: ElectricalPlanSummary,
  layers: DiagramHeightLayers,
): SignalPrintPage[] {
  // Measured from the items the sheet draws: a Button of several rows is one
  // picture per row there, which makes the sheet taller.
  const { items } = splitButtonRows(manifestItems, [])
  const height = physicalAssemblyDiagramHeight(items, plan, layers)
  const layouts = itemLayouts(items)
  const outputs = layouts.filter((layout) => layout.item.kind === 'matrix-output')
  const whole: SignalPrintPage = {
    crop: { y: 0, height },
    ...(outputs.length > 0 ? { outputs: { first: 1, last: outputs.length } } : {}),
  }
  if (outputs.length <= OUTPUTS_PER_SIGNAL_PAGE) return [whole]

  const box = controllerBox(boardProfile)
  const controllerBottom = Math.max(
    box ? box.y + box.height : 0,
    CONTROLLER_POWER_SLOT_Y + CONTROLLER_POWER_BLOCK,
    controllerConverterBottom(items, plan),
  )
  const shifter = layers.levelShifter ? levelShifterForItems(items) : null
  // What a cut may not pass through: each shifter chip with its label and its
  // bypass capacitor, each output card with the title under it, and each module
  // with its title above and its pads and stubs below.
  const obstacles = [
    ...layouts.filter((layout) => layout.item.kind !== 'matrix-output').map((layout) => ({
      top: layout.y - partLabelOverhang(layout.item.title, true),
      bottom: layout.y + layout.height,
    })),
    ...(shifter
      ? Array.from({ length: levelShifterChipCount(ledLines(outputs.map((layout) => layout.item)).length, shifter) }, (_, chip) => {
        const top = levelShifterChipY(shifter, chip * shifter.channels)
        return { top: top - SHIFTER_LABEL_ROOM, bottom: levelShifterChipBottom(shifter, chip) }
      })
      : []),
    // A card's title runs on below it, as many lines as it needs, up to the
    // gap the layout leaves before the next card.
    ...outputs.map((layout, index) => ({
      top: layout.y - 6,
      bottom: (outputs[index + 1]?.y ?? (layout.y + layout.height + OUTPUT_CARD_LABEL_HEIGHT + 14)) - 8,
    })),
  ]
  const free = (y: number) => obstacles.every((obstacle) => y <= obstacle.top || y >= obstacle.bottom)

  const cuts: Array<{ y: number; firstOutput: number }> = []
  for (let first = OUTPUTS_PER_SIGNAL_PAGE; first < outputs.length; first += OUTPUTS_PER_SIGNAL_PAGE) {
    const target = outputs[first].y - CUT_MARGIN
    const floor = Math.max(controllerBottom, cuts[cuts.length - 1]?.y ?? 0) + CUT_MARGIN
    // The free line nearest the ideal cut; none below the controller or too
    // close to the cut above, in which case these outputs join the page above.
    const y = [target, ...obstacles.flatMap((obstacle) => [obstacle.top, obstacle.bottom])]
      .filter((candidate) => candidate > floor && candidate < height && free(candidate))
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0]
    if (y === undefined) continue
    const firstOutput = outputs.findIndex((layout) => layout.y >= y)
    // A cut past the last card, or one leaving a page with no output of its own.
    if (firstOutput < 0 || firstOutput <= (cuts[cuts.length - 1]?.firstOutput ?? 0)) continue
    cuts.push({ y, firstOutput })
  }
  if (cuts.length === 0) return [whole]

  const pages: SignalPrintPage[] = []
  let top = 0
  let firstOutput = 0
  for (const cut of [...cuts, { y: height, firstOutput: outputs.length }]) {
    pages.push({ crop: { y: top, height: cut.y - top }, outputs: { first: firstOutput + 1, last: cut.firstOutput } })
    top = cut.y
    firstOutput = cut.firstOutput
  }
  return pages
}
