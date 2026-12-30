/**
 * Graph-allocation ceilings per chip family, and the measurements behind them.
 *
 * `findFirmwareRamBudgetIssue` compares a board's budget against
 * `estimateFirmwareRam().internalBytes` — what the *graph* allocates, not the
 * sketch's total static RAM — and refuses the build before a toolchain runs.
 * So the number has to admit every graph someone can reasonably build while
 * still failing one that would not fit.
 */

/**
 * Classic ESP32 (320 KiB DRAM).
 *
 * Raised from 48 KiB on 2026-09-22, from bench measurement rather than
 * argument. The old value refused a custom screen outright: a 14-widget design
 * estimates 77,556 bytes of graph allocations, so every custom-screen build on
 * every classic ESP32 was rejected before compiling. HW-25 existed to explain
 * that as a hardware limit. It is not one — on the ESP32-2432S028R rig that
 * design links at 32% of RAM and runs at 238,564 bytes of free heap, flat over
 * the capture, with the show controller adding only 948 bytes on top.
 *
 * Why 96 KiB and not higher: free heap falls almost exactly one-for-one with
 * graph allocations (77,480 measured against 77,556 estimated), so a 96 KiB
 * graph leaves roughly 219 KiB free — still clear of the 192 KiB floor the
 * bench sets, while extrapolating only ~27% beyond the heaviest build actually
 * measured. It can be raised again, but on evidence, not on the fact that it
 * cleared one more case.
 *
 * **What the measurements did not include: WiFi.** The 48 KiB value was
 * calibrated to leave room for an unmodelled network baseline, and every run
 * behind this number ran without it (the rig's clock is `Manual`, so no NTP).
 * A graph that both fills this budget and brings up WiFi is outside what has
 * been measured here.
 */
export const CLASSIC_ESP32_RAM_BUDGET_BYTES = 96 * 1024

/**
 * ESP32-S3 (512 KiB SRAM). Unchanged and unmeasured by the 2026-09-22 bench,
 * which had no S3 rig — left exactly as it was rather than scaled from a
 * classic-ESP32 result it shares no memory map with.
 */
export const ESP32_S3_RAM_BUDGET_BYTES = 192 * 1024

/**
 * Static RAM an SD player sketch may link with, by the chip family its graph
 * budget names. A player adds 37 to 40 KB of its own (the estimate charges
 * 34,000 bytes, so it errs low and the ceiling's margin absorbs it), and 28 KB
 * more once a pattern reads the playing track, so a graph inside its budget can
 * still overflow the linker's region.
 *
 * Classic ESP32: the region is 124,580 bytes, less 8,192, because the player
 * estimate can read up to about 6 KB low. The margin is the tolerance
 * playerStaticRam.test.ts holds the estimate to, so a show it admits links. The
 * cost: a show that really needs 116 to 124 KB is refused. On 2026-12-30 a
 * 22-pattern show linked at 101,732 and a 25-pattern one at 104,716.
 *
 * ESP32-S3: the region is 283,904 bytes by the link map (`dram0_0_seg` less the
 * part IRAM code takes; the 327,680 the size report prints is not the limit),
 * less 24,000, because what the sketch leaves there is most of the heap the
 * decoder, the SD card and the audio processor then allocate from. On 2026-12-30
 * the 133 patterns from 81 on linked at 232,652. All 213 linked too, at 261,748,
 * which leaves less than that heap.
 */
const PLAYER_STATIC_RAM_CEILINGS = new Map<number, number>([
  [CLASSIC_ESP32_RAM_BUDGET_BYTES, 124_580 - 8_192],
  [ESP32_S3_RAM_BUDGET_BYTES, 283_904 - 24_000],
])

/** Null for a budget of a family that was not measured. */
export function playerStaticRamCeiling(internalRamBudgetBytes: number): number | null {
  return PLAYER_STATIC_RAM_CEILINGS.get(internalRamBudgetBytes) ?? null
}

/**
 * The internal SRAM of the chip an FQBN builds for, where the board id names
 * it. Read from each chip's datasheet, matched on the FQBN board ids the
 * board profiles carry (`compatibleFqbns`) and the Board & Port list. Null
 * where the id does not say which chip it is.
 *
 * ESP families are absent on purpose: their usable figure is set by the
 * radio and the core, not the silicon, and is measured per board instead
 * (`internalRamBudgetBytes`).
 */
const CHIP_SRAM: readonly { match: RegExp; chip: string; bytes: number }[] = [
  { match: /^arduino:avr:(uno|nano|pro|mini|ethernet|fio|bt|lilypad|diecimila)\b/, chip: 'ATmega328P', bytes: 2048 },
  { match: /^arduino:avr:(mega|megaADK)\b/, chip: 'ATmega2560', bytes: 8192 },
  { match: /^(arduino:avr:(leonardo|leonardoeth|micro|esplora|yun|robot\w*|LilyPadUSB)|SparkFun:avr:promicro)\b/, chip: 'ATmega32U4', bytes: 2560 },
  { match: /^arduino:megaavr:(nona4809|uno2018)\b/, chip: 'ATmega4809', bytes: 6144 },
  { match: /^arduino:samd:(nano_33_iot|arduino_zero_\w+|mzero\w*|mkr\w*)\b|^adafruit:samd:(adafruit_qtpy_m0|adafruit_feather_m0\w*|adafruit_trinket_m0|adafruit_gemma_m0|adafruit_itsybitsy_m0)\b/, chip: 'SAMD21', bytes: 32768 },
  { match: /^adafruit:samd:(adafruit_feather_m4\w*|adafruit_itsybitsy_m4|adafruit_metro_m4\w*)\b/, chip: 'SAMD51J19', bytes: 196608 },
  { match: /^adafruit:samd:adafruit_grandcentral_m4\b/, chip: 'SAMD51P20', bytes: 262144 },
  { match: /^arduino:renesas_uno:/, chip: 'RA4M1', bytes: 32768 },
  { match: /^teensy:avr:teensyLC\b/, chip: 'MKL26Z64', bytes: 8192 },
  { match: /^teensy:avr:teensy3[12]\b/, chip: 'MK20DX256', bytes: 65536 },
  { match: /^teensy:avr:teensy35\b/, chip: 'MK64FX512', bytes: 262144 },
  { match: /^teensy:avr:teensy36\b/, chip: 'MK66FX1M0', bytes: 262144 },
  { match: /^teensy:avr:teensy4[01]\b/, chip: 'i.MX RT1062', bytes: 1048576 },
  { match: /nrf52:|nrf52840/i, chip: 'nRF52840', bytes: 262144 },
  { match: /^rp2040:rp2040:rpipico2w?\b/, chip: 'RP2350', bytes: 532480 },
  { match: /^rp2040:rp2040:/, chip: 'RP2040', bytes: 270336 },
  { match: /^STMicroelectronics:stm32:bluepill_f103c8\b/, chip: 'STM32F103C8', bytes: 20480 },
  { match: /^STMicroelectronics:stm32:blackpill_f411ce\b/, chip: 'STM32F411CE', bytes: 131072 },
  { match: /^STMicroelectronics:stm32:nucleo_f4[23]9zi\b/, chip: 'STM32F429/439ZI', bytes: 196608 },
]

export interface ChipSram {
  chip: string
  bytes: number
}

export function chipSramForFqbn(fqbn: string): ChipSram | null {
  const entry = CHIP_SRAM.find((candidate) => candidate.match.test(fqbn))
  return entry ? { chip: entry.chip, bytes: entry.bytes } : null
}

/**
 * Share of a small chip's SRAM the graph may take before the estimate earns a
 * heads-up. The rest is the core's: the stack, serial buffers, FastLED's own
 * state and the sketch's globals.
 */
export const ADVISORY_RAM_SHARE = 0.6

/**
 * The flat heads-up for a board with no measured budget whose chip is not
 * known, or is large. Advisory only: a figure the compiler measures outranks it.
 */
export const DEFAULT_ADVISORY_RAM_BYTES = 40_000

export interface AdvisoryRamBudget {
  bytes: number
  /** The chip the figure comes from, when it was known. */
  sram: ChipSram | null
}

/**
 * When an estimate is worth a "large for this board" warning, on a board with
 * no measured `internalRamBudgetBytes`. The flat 40,000 bytes exceeded the
 * whole RAM of an Uno, a SAMD21 and an STM32F103, so a graph that could never
 * link said nothing; a known chip is held to its share of its own SRAM, and
 * never to more than the flat figure.
 */
export function advisoryRamBudget(fqbns: readonly string[]): AdvisoryRamBudget {
  const sram = fqbns.map(chipSramForFqbn).find((entry): entry is ChipSram => entry !== null) ?? null
  return {
    bytes: sram ? Math.min(DEFAULT_ADVISORY_RAM_BYTES, Math.floor(sram.bytes * ADVISORY_RAM_SHARE)) : DEFAULT_ADVISORY_RAM_BYTES,
    sram,
  }
}
