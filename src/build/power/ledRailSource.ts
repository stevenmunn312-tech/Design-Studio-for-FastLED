/**
 * Which source an LED output's rail comes from when the bench holds LED-rail
 * converters: the converter that makes the output's voltage, or the output's
 * own supply directly. One rule for the electrical plan and Graph Health, so a
 * 24 V strip straight on a 24 V supply can sit beside 5 V pixels behind a
 * 24 V to 5 V converter, and both places agree on it.
 *
 * An output goes behind the converter that makes its rail. It goes straight on
 * its own supply instead when no converter makes its rail, or when the supply
 * it names is already at its rail and is not that converter's source (a 5 V
 * strip on a 5 V supply beside a 24 V to 5 V converter). Two converter models
 * that make one voltage are refused by the plan, so the first match is the
 * only one that reaches a valid build.
 */
import { supplyFeedsRail } from './ledRail'

export interface LedRailConverterOption {
  /** The voltage the converter makes. */
  outputV: number
  /** The voltage of the DC source it is set to take. */
  sourceV: number
}

export function railConverterFor<T extends LedRailConverterOption>(
  railV: number,
  converters: readonly T[],
  namedSupplyV: number | undefined,
): T | undefined {
  const match = converters.find((converter) => converter.outputV === railV)
  if (!match) return undefined
  const directFits = namedSupplyV !== undefined && supplyFeedsRail(namedSupplyV, railV) && namedSupplyV !== match.sourceV
  return directFits ? undefined : match
}
