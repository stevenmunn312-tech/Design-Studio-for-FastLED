// Fixed displays shared by the two intentionally small sketches: wiring
// diagnostics and the serial frame receiver.  Neither has a graph runtime,
// but that is not a reason to drop configured hardware on the floor.  These
// emit the same drivers, declarations, setup and conditional refresh paths as
// the normal/show/player generators, with the fixed layouts' honest waiting
// state when no runtime source exists.

import type { StudioNode } from '../../state/graphStore'
import { i2cDisplayBusPins, playerDisplaysFromGraph } from '../player/playerDisplays'
import { wireBeginCpp, withI2cClock } from '../peripherals/wireBeginCpp'
import { controllerSettings, i2cClockHz } from '../../build/controllerSettings'
import {
  INFO_DISPLAY_CPP_FORWARD, infoDisplayGlobalCpp, infoDisplayHelpersCpp, infoDisplayHelperProfile,
  infoDisplayLoopCpp, infoDisplaySetupCpp, type InfoDisplayEmit,
} from './infoDisplayCpp'
import {
  SEGMENT_DISPLAY_CPP_FORWARD, segmentDisplayHelpersCpp, segmentDisplayHelperProfile,
  segmentDisplayGlobalCpp, segmentDisplayLoopCpp, segmentDisplaySetupCpp,
  type SegmentDisplayEmit,
} from './segmentDisplayCpp'
import {
  TFT_DISPLAY_CPP_FORWARD, TFT_DISPLAY_CPP_INCLUDES,
  tftDisplayGlobalCpp, tftDisplayHelperProfile, tftDisplayHelpersCpp,
  tftDisplayLoopCpp, tftDisplaySetupCpp,
  type TftDisplayEmit,
} from './tftDisplayCpp'
import {
  RESISTIVE_TOUCH_CPP_HELPERS, TFT_TOUCH_CPP_HELPERS, tftTouchGlobalCpp, tftTouchServiceCpp, tftTouchSetupCpp,
  type TftTouchEmit,
} from './tftTouchCpp'

import { i2cMultiplexerGlobalsCpp } from '../peripherals/i2cMultiplexerCpp'
import { i2cMultiplexerLinks } from '../../state/peripherals/i2cMultiplexer'

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_]/g, '_')

/** Display fragments for sketches that own hardware but no display signal graph. */
export interface StandaloneDisplayEmission {
  includes: string[]
  forwards: string[]
  helpers: string[]
  setup: string[]
  /** Touch sampling comes before paint so the Diagnostics layout shows this pass's point. */
  loop: string[]
}

/**
 * Emit every configured fixed display for a standalone sketch.
 *
 * `playerDisplaysFromGraph` remains the one place that resolves part identity,
 * transports, controller geometry and disabled state. With no edges, OLEDs
 * and segment modules deliberately render their waiting state; a configured
 * TFT keeps its chosen fixed layout, including the self-contained Diagnostics
 * touch test.
 */
export function standaloneDisplaysCpp(nodes: StudioNode[]): StandaloneDisplayEmission {
  const displays = playerDisplaysFromGraph(nodes as never, [] as never)
  const hasInfo = displays.info.length > 0
  const hasSegment = displays.segment.length > 0
  const hasTft = displays.tft.length > 0

  const info: InfoDisplayEmit[] = displays.info.map((display) => ({
    id: safeId(display.id), controller: display.controller, transport: display.transport,
    // The multiplexer channel the panel is behind, if any.
    ...(display.i2cBus ? { busSelect: display.i2cBus.select } : {}),
    csPin: display.csPin, dcPin: display.dcPin, resetPin: display.resetPin,
    sckPin: display.sckPin, mosiPin: display.mosiPin, address: display.address,
    columnOffset: display.columnOffset, segmentRemap: display.segmentRemap,
    comScan: display.comScan, layout: display.layout, width: display.width, height: display.height,
    enabledExpr: display.enabledExpr,
    titleExpr: null, line2Expr: null, valueExpr: '0.0f', progressExpr: '0.0f',
    playingExpr: 'false', volumeExpr: '0.0f', durationExpr: '0.0f', dateTimeExpr: null,
  }))
  const segment: SegmentDisplayEmit[] = displays.segment.map((display) => ({
    id: safeId(display.id), controller: display.controller, digits: display.digits,
    clkPin: display.clkPin, dataPin: display.dataPin, csPin: display.csPin,
    brightness: display.brightness, mode: display.mode, showColon: display.showColon,
    valueExpr: null, dateTimeExpr: null, enabledExpr: display.enabledExpr,
  }))
  const tft: TftDisplayEmit[] = displays.tft.map((display) => ({
    id: safeId(display.id), controller: display.controller, rotation: display.rotation,
    layout: display.layout, csPin: display.csPin, dcPin: display.dcPin,
    resetPin: display.resetPin, sckPin: display.sckPin, mosiPin: display.mosiPin,
    backlightPin: display.backlightPin, enabledExpr: display.enabledExpr,
    ...(display.parallel ? { parallel: display.parallel } : {}),
    dateTimeExpr: null,
    titleExpr: null, artistExpr: null, patternNameExpr: null,
    elapsedExpr: '0.0f', durationExpr: '0.0f', progressExpr: '0.0f',
    playingExpr: 'false', volumeExpr: '0.0f', patternIndexExpr: '0', patternCountExpr: '0',
    diagnosticTouch: display.layout === 'Diagnostics' && display.touch !== null,
  }))
  const touch: TftTouchEmit[] = displays.tft
    .filter((display) => display.touch !== null)
    .map((display) => ({
      id: safeId(display.id), controller: display.controller, rotation: display.rotation,
      layout: display.layout, enabledExpr: `_tftOn_${safeId(display.id)}`, touch: display.touch!,
      ...(display.resistive ? { resistive: display.resistive } : {}),
    }))
  const i2c = i2cDisplayBusPins(displays)
  const i2cBuses = displays.info.flatMap((display) => display.i2cBus ? [display.i2cBus.address] : [])

  return {
    // The OLED helper contains a compiled Wire branch even for SPI panels.
    includes: [
      ...(i2c.length > 0 ? ['#include <Wire.h>'] : []),
      ...(hasTft ? [TFT_DISPLAY_CPP_INCLUDES] : []),
    ],
    forwards: [
      ...(hasInfo ? [INFO_DISPLAY_CPP_FORWARD] : []),
      ...(hasSegment ? [SEGMENT_DISPLAY_CPP_FORWARD] : []),
      ...(hasTft ? [TFT_DISPLAY_CPP_FORWARD] : []),
    ],
    helpers: [
      ...(i2cBuses.length > 0 ? [i2cMultiplexerGlobalsCpp(i2cBuses, i2cMultiplexerLinks(nodes)).join('\n')] : []),
      ...(hasInfo ? [infoDisplayHelpersCpp(infoDisplayHelperProfile(info)), info.map(infoDisplayGlobalCpp).join('\n')] : []),
      ...(hasSegment ? [segmentDisplayHelpersCpp(segmentDisplayHelperProfile(segment)), segment.map(segmentDisplayGlobalCpp).join('\n')] : []),
      ...(hasTft
        ? [tftDisplayHelpersCpp(tftDisplayHelperProfile(tft)), tft.map(tftDisplayGlobalCpp).join('\n')]
        : []),
      // `_resPoint` uses `_touchMap` from the block before it.
      ...(touch.length > 0 ? [TFT_TOUCH_CPP_HELPERS] : []),
      ...(touch.some((entry) => entry.resistive) ? [RESISTIVE_TOUCH_CPP_HELPERS] : []),
      ...(touch.length > 0 ? [touch.map(tftTouchGlobalCpp).join('\n')] : []),
    ],
    setup: [
      ...(i2c.length > 0 ? withI2cClock(wireBeginCpp(nodes, i2c[0].sdaPin, i2c[0].sclPin, 'I2C displays'), i2cClockHz(controllerSettings(nodes).i2cSpeed)).split('\n') : []),
      ...info.flatMap(infoDisplaySetupCpp),
      ...segment.flatMap(segmentDisplaySetupCpp),
      ...tft.flatMap(tftDisplaySetupCpp),
      ...touch.flatMap(tftTouchSetupCpp),
    ],
    loop: [
      ...touch.flatMap((display) => tftTouchServiceCpp(display)),
      ...info.flatMap((display) => [...(display.busSelect ? [`  ${display.busSelect}`] : []), ...infoDisplayLoopCpp(display)]),
      ...segment.flatMap(segmentDisplayLoopCpp),
      ...tft.flatMap(tftDisplayLoopCpp),
    ],
  }
}
