import type { BakedCustomDisplayAsset } from '../../state/displays/customDisplayResources'
import { customDisplaySampleCpp, type customDisplayControlPlan } from './customDisplayControlGraph'
import {
  CUSTOM_DISPLAY_LVGL_INCLUDE, CUSTOM_DISPLAY_LVGL_FORWARD, CUSTOM_DISPLAY_LVGL_HELPERS,
  CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP, CUSTOM_DISPLAY_LVGL_NAVIGATION_CPP, customDisplayNeedsNavigation,
  CUSTOM_DISPLAY_LVGL_TEXT_ENTRY_CPP, customDisplayNeedsKeyboard,
  CUSTOM_DISPLAY_LVGL_CHART_CPP, CUSTOM_DISPLAY_LVGL_SPECTRUM_CPP, CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP,
  CUSTOM_DISPLAY_LVGL_TIMING_CPP, customDisplayLvglInitCpp, customDisplayLvglTimingSetupCpp,
  customDisplayLvglGlobalCpp, customDisplayLvglSetupCpp, customDisplayLvglLoopCpp,
} from './customDisplayLvglCpp'
import { RANGE_SCALE_LOG_CPP } from '../../state/rangeScale'
import {
  CUSTOM_DISPLAY_PANEL_CPP_INCLUDES, customDisplayPanelGlobalCpp,
  customDisplayPanelEnableCpp, customDisplayPanelHelpersCpp, customDisplayPanelSetupCpp,
} from './customDisplayPanelCpp'
import { customDisplayAssetsCpp } from './customDisplayAssetsCpp'
import { displayTextCppHelperBlocks } from './displayTextCpp'
import { displayWidgetFormatsNumber } from '../../state/displays/displayRegistry'
import { RESISTIVE_TOUCH_CPP_HELPERS, TFT_TOUCH_CPP_HELPERS } from './tftTouchCpp'

export type CustomDisplayAssets = Record<string, readonly BakedCustomDisplayAsset[]>

export function customDisplayShowCpp(
  plan: ReturnType<typeof customDisplayControlPlan>,
  assets: CustomDisplayAssets = {},
  telemetry = false,
) {
  if (plan.errors.length) throw new Error(plan.errors.join('\n'))
  // Every mounted panel is built, disabled or not: it is fitted hardware
  // either way, and dropping it from the sketch made Enabled a build switch
  // here and a runtime one in a normal sketch. Off now means the same thing in
  // both — dark, no touch, outputs at rest — through the panel's own latch.
  const displays = plan.displays
  const includes: string[] = [], forwards: string[] = [], helpers: string[] = [], shared: string[] = []
  const setup: string[] = [], sample: string[] = [], enable: string[] = [], loop: string[] = []
  const snapshots: string[] = []
  const emittedAssets = new Set<string>()
  if (displays.length) {
    includes.push(CUSTOM_DISPLAY_LVGL_INCLUDE, CUSTOM_DISPLAY_PANEL_CPP_INCLUDES)
    forwards.push(CUSTOM_DISPLAY_LVGL_FORWARD)
    if (displays.some((display) => display.emit.document.widgets.some((widget) => displayWidgetFormatsNumber(widget.type)))) {
      shared.push(...displayTextCppHelperBlocks({ number: true, dateTime: false, copy: false }))
    }
    helpers.push(CUSTOM_DISPLAY_LVGL_HELPERS, CUSTOM_DISPLAY_LVGL_TIMING_CPP)
    if (displays.some((display) => customDisplayNeedsNavigation(display.emit.document))) helpers.push(CUSTOM_DISPLAY_LVGL_NAVIGATION_CPP)
    if (displays.some((display) => customDisplayNeedsKeyboard(display.emit.document))) helpers.push(CUSTOM_DISPLAY_LVGL_TEXT_ENTRY_CPP)
    if (displays.some((display) => display.panel.touch)) helpers.push(TFT_TOUCH_CPP_HELPERS)
    // A bare sheet's `_resPoint` uses `_touchMap` from the block above.
    if (displays.some((display) => display.panel.touch && display.panel.resistive)) {
      helpers.push(RESISTIVE_TOUCH_CPP_HELPERS)
    }
    setup.push(...customDisplayLvglInitCpp(), customDisplayLvglTimingSetupCpp())
  }
  for (const display of displays) {
    const emit = { ...display.emit, assets: assets[display.documentId] ?? [] }
    const panel = { ...display.panel, telemetry }
    // One PROGMEM table per drawing. A second glass references it and does
    // not emit the bytes again.
    const assetStem = emit.assetId ?? emit.id
    if (!emittedAssets.has(assetStem)) {
      emittedAssets.add(assetStem)
      helpers.push(customDisplayAssetsCpp(assetStem, emit.document, emit.assets))
    }
    helpers.push(customDisplayLvglGlobalCpp(emit),
      customDisplayPanelGlobalCpp(panel), customDisplayPanelHelpersCpp(panel))
    setup.push(...customDisplayPanelSetupCpp(panel), ...customDisplayLvglSetupCpp(emit))
    const gate = `_cdPanelOn_${panel.id}`
    const always = panel.enabledExpr === 'true'
    if (panel.touch) {
      const read = `lv_indev_read(_cdIndev_${panel.id});`
      sample.push(always ? `  ${read}` : `  if (${gate}) ${read}`)
    }
    enable.push(...customDisplayPanelEnableCpp(panel))
    const publish = customDisplayLvglLoopCpp(emit)
    loop.push(...(always ? publish : [`  if (${gate}) {`, ...publish.map((line) => `  ${line}`), `  }`]))
    snapshots.push(...display.samples.map((entry) => customDisplaySampleCpp(entry, always ? null : gate)))
  }
  // Complete all touch reads before snapshotting any outputs. Every binding,
  // including feedback through another screen, observes this same snapshot.
  // A set-aside design's outputs join it at rest, so wires from them resolve.
  sample.push(...snapshots, ...plan.resting.map((entry) => customDisplaySampleCpp(entry, null)))
  // A placed Colour Picker calls it only where its output is read.
  if (sample.some((line) => line.includes('_cdHueColor('))) helpers.push(CUSTOM_DISPLAY_LVGL_HUE_COLOR_CPP)
  // Only a log-scale Slider or Dial travels its range logarithmically.
  if ([...sample, ...loop].some((line) => line.includes('_rsLog'))) helpers.push(RANGE_SCALE_LOG_CPP)
  // Called only from a reading's update, so only where one is bound.
  if (loop.some((line) => line.includes('_cdFitText('))) helpers.push(CUSTOM_DISPLAY_LVGL_TEXT_FIT_CPP)
  if (loop.some((line) => line.includes('_cdChartSample('))) helpers.push(CUSTOM_DISPLAY_LVGL_CHART_CPP)
  if (loop.some((line) => line.includes('_cdSpectrumSample('))) helpers.push(CUSTOM_DISPLAY_LVGL_SPECTRUM_CPP)
  if (displays.length) loop.push('  _cdServiceLvgl();')
  return { includes, forwards, helpers, shared, setup, sample, enable, loop }
}
