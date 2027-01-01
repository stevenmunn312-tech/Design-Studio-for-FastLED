import { useTransportDisplayTouchStore } from '../../state/displays/transportDisplayTouchStore'
import { useDisplayRuntimeStore, type DisplayRuntimeValue } from '../../state/displays/displayRuntimeStore'
import { displayRuntimeId } from '../../state/displays/mountedDisplays'
import {
  DISPLAY_SCREEN_INPUT_ID, displayChartIntervalMs, displayChartPoints, displayControlSetState, parseDisplayWidgetPortId,
  type DisplayWidgetPortRoleId,
} from '../../state/displays/displayRegistry'
import { displayScreenAt, displayScreenIndex, displayScreens } from '../../state/displays/displayDocument'
import { readDisplaySourceField } from '../../state/displays/displaySourceFields'
import { graphReadState } from '../../state/graphReader'
import { normalizeButtonEdgeSettings, blankButtonEdgeState, buttonEdge } from '../../state/player/transportBridge'
import { pressEdgeSettings } from '../../state/player/pressSource'
import { DMX_FIXTURE_COLOUR_PORT, dmxColourByte, dmxFixtureChannels, dmxLevelByte } from '../../state/peripherals/dmxFixture'
import {
  segmentControllerFor,
  blankSegmentFrame,
  type SegmentFrame,
  segmentDashes,
  renderSegmentClock,
  renderSegmentElapsed,
  renderSegmentPower,
  smoothSegmentPower,
  type SegmentPowerSmoothingState,
  renderSegmentLevel,
  renderSegmentIndex,
  segmentFrameText,
  clampSegmentBrightness,
} from '../../state/displays/segmentDisplay'
import {
  type LedOutputLatch,
  ledOutputManualRuntime,
  resolveLedOutputRuntime,
  blankLedOutputLatch,
  applyLedControls,
  composeLedOutputRuntime,
  ledOutputStatus,
  applyLedOutputRuntime,
  ledOutputGamma,
  rgbwWhiteOnly,
  whiteOnlyFrame,
} from '../../state/output/ledOutputRuntime'
import { clampMasterSpeed, MASTER_SPEED_DEFAULT } from '../../state/player/masterSpeed'
import { infoLayoutForKind, type InfoDisplayData, blankInfoData, renderInfoDisplay } from '../../state/displays/infoDisplay'
import { OLED_CONTROLLERS, oledLine } from '../../state/displays/oledSurface'
import {
  type PatternThumbnail,
  THUMBNAIL_TICK_SEC,
  THUMBNAIL_W,
  THUMBNAIL_SUPERSAMPLE,
  THUMBNAIL_H,
  thumbnailFromFrame,
} from '../../state/patterns/patternThumbnail'
import {
  asTransportDisplayLayout,
  type TransportDisplayLayout,
  transportLayoutForKind,
  shownDesignId,
  type TransportDisplayData,
  blankTransportData,
  type TransportClockData,
  type TransportNameAges,
  type TransportNameClock,
  transportNameAges,
  renderTransportDisplay,
} from '../../state/displays/transportDisplay'
import { asTftRotation, tftLine } from '../../state/displays/tftSurface'
import { patternNameText } from '../../state/patterns/patternSelection'
import { displayHasTouch, partById } from '../../build/parts/partCatalogue'
import {
  POWER_SWITCH_RGB_SIGNAL_PORTS, powerSwitchChannels, powerSwitchDims, powerSwitchGate, powerSwitchLoad, powerSwitchRgb,
  powerSwitchRgbColor, powerSwitchRgbGate, powerSwitchRgbLevels, powerSwitchRgbShown, powerSwitchSeparateChannels,
  protectedSwitchPreview, protectedSwitchSpec,
} from '../../state/peripherals/powerSwitch'
import { relayEnergisedKey, relayInputs } from '../../state/peripherals/relayModule'
import type { StudioNode, StudioEdge } from '../../state/graphStore'
import { isDisplaySignal, type DisplaySignal } from '../../state/displays/displaySignal'
import { oledControllerForProps, tftControllerForProps, nodeDisplayLabel } from '../../state/nodeLibrary'
import type { Frame, RGB } from '../../state/palettes/ledColor'
import { resolveStereoLevels } from '../../audio/stereoLevels'
import { type StereoVuState, stereoVuSettings, renderStereoVu } from '../../state/audio/stereoVuMeter'
import type { NodeEvaluators, NodeEvaluator, PortValue } from '../../state/evaluator/types'
import { clamp01 } from '../../state/evaluator/frames'
import { isAudioSignal, isPlayerControls, playerControlsState, toggleTapPress } from '../../state/evaluator/signals'
import { instanceState } from '../../state/evaluator/memory'
import { codeSandboxesAwaitingFirstFrame } from '../../state/codeSandboxRuntime'
import { coolingFanPreviewRpm } from '../../state/peripherals/coolingFan'
import { dfPlayerPreviewPlaying } from '../../state/peripherals/dfPlayer'

/**
 * Whether a finger is on the glass, without touching the edge state.
 *
 * A level, not an event. The panel's own Diagnostics screen draws this, and it
 * must not consume the press: the edge belongs to the Touch node, and when both
 * ran the edge logic whichever evaluated first swallowed the press and the
 * other saw a finger that had always been there.
 */
function panelTouchPressed(panelNodeId: string, live: boolean): {
  pressed: boolean
  touch: { x: number; y: number } | null
} {
  const touch = useTransportDisplayTouchStore.getState().touches.get(panelNodeId)
  return {
    pressed: live && Boolean(touch?.pressed),
    touch: touch ? { x: touch.x, y: touch.y } : null,
  }
}

const patternThumbnailCache = instanceState('patternThumbnailCache', new Map<string, {
  nodes: StudioNode[]
  edges: StudioEdge[]
  trusted: boolean
  thumbnail: PatternThumbnail
}>())

/**
 * What each LED output remembers between presses on its `controls` wire.
 *
 * Per output instance, like every other stateful node here, because two
 * fixtures wired to one Player Controls are two fixtures: pressing blackout
 * darkens both, and each then remembers its own state from there.
 */
const ledOutputLatchState = instanceState('ledOutputLatchState', new Map<string, LedOutputLatch>())
const stereoVuState = instanceState('stereoVuState', new Map<string, StereoVuState>())
/**
 * When each name on a colour panel last changed, so a name too long for its
 * row travels from its start as the device's does. Keyed by panel, then field.
 */
const tftNameClocks = instanceState('tftNameClocks', new Map<string, TransportNameClock>())

const segmentPowerState = instanceState('segmentPowerState', new Map<string, {
  sourceId: string
  amps: SegmentPowerSmoothingState
  watts: SegmentPowerSmoothingState
}>())

const physicalSink: NodeEvaluator = () => {
  // Physical sink. Browser preview has no simulated load; the connected
  // inputs are still evaluated because this node is hot.
  return {}
}

export const OUTPUT_EVALUATORS: NodeEvaluators = {
  // The ballistics run on millis() on the board, so Master Speed leaves them be.
  StereoVuMeter({ input, num, pal, elapsedT, stateKey, incoming }, id, props) {
    const audioValue = input(id, 'audio', null)
    const audio = isAudioSignal(audioValue) ? audioValue : null
    const levels = resolveStereoLevels(audio ?? {})
    const key = stateKey(id)
    const provider = incoming.get(`${id}:audio`)
    const settings = {
      // The shuffle is seeded as the firmware seeds it, from the fixture's own
      // C identifier (`stereoVuEmitsFromGraph`), not from the audio source.
      ...stereoVuSettings(props, `${key}:${provider?.srcId ?? 'unwired'}`, id.replace(/[^a-zA-Z0-9_]/g, '_')),
      palette: pal(id, 'paletteIn', props, 'palette', 'party'),
      enabled: incoming.has(`${id}:enabled`) ? Boolean(input(id, 'enabled', true)) : props.enabled !== false,
      // The renderer clamps it, as the firmware's does.
      brightness: num(id, 'brightness', props, 'brightness', 0.65),
    }
    const rendered = renderStereoVu({
      active: Boolean(audio && (audio.active || audio.micActive)),
      left: levels.left,
      right: levels.right,
      beat: Boolean(audio?.beat),
      timeSec: elapsedT,
    }, settings, stereoVuState.get(key))
    stereoVuState.set(key, rendered.state)
    // A sink has no cable outputs, but evaluated presentation data is
    // still published for its compact node body and later combined view.
    return { vu: rendered.frame }
  },
  InfoDisplay({ input, incoming, groups, groupStack, instancePrefix, trusted, capabilityNodes, evaluateGraph }, id, props) {
    const out: Record<string, PortValue> = {}
    // A terminal like the segment display: it updates whether or not
    // anything downstream reads it. The pixels come from state/displays/infoDisplay.ts
    // so the node body, the workbench and the firmware all draw the same
    // 128x64 picture.
    //
    // One content input. What is plugged in picks the layout, so there is
    // no property to disagree with the wire and no port that only one
    // layout reads. See docs/design/displays.md#content-the-wire-chooses.
    const enabled = incoming.has(`${id}:enabled`)
      ? Boolean(input(id, 'enabled', true))
      : props.enabled !== false
    const controller = oledControllerForProps(props)
      ?? OLED_CONTROLLERS.SH1106
    const signalValue = input(id, 'display', null)
    const signal = isDisplaySignal(signalValue) ? signalValue : null
    const layout = signal ? infoLayoutForKind(signal.kind) : 'Waiting'

    if (!enabled) {
      Object.assign(out, { lit: false, layout, surface: null })
      return out
    }

    let payload: InfoDisplayData
    if (!signal) {
      // Unwired says so. A blank panel and a dead panel look identical.
      payload = { layout: 'Waiting' }
    } else if (signal.kind === 'slideshow') {
      const selection = signal.selection
      const chosen = selection.activeIndex
      const pattern = chosen >= 0 ? selection.ids[chosen] : ''
      let thumbnail: PatternThumbnail | null = null
      const definition = pattern ? groups[pattern] : undefined
      if (definition && !groupStack.has(pattern)) {
        const cached = patternThumbnailCache.get(pattern)
        if (cached && cached.nodes === definition.nodes && cached.edges === definition.edges
          && cached.trusted === trusted) {
          thumbnail = cached.thumbnail
        } else {
          const thumbPrefix = `${instancePrefix}oled-thumb/${pattern}/`
          const frame = evaluateGraph(
            definition.nodes, definition.edges, THUMBNAIL_TICK_SEC,
            THUMBNAIL_W * THUMBNAIL_SUPERSAMPLE,
            THUMBNAIL_H * THUMBNAIL_SUPERSAMPLE,
            groups, thumbPrefix,
            new Set([...groupStack, pattern]), {}, null, trusted, capabilityNodes,
          )
          // A Code node's first answer is still on its way: ask again next pass
          // rather than keep the blank placeholder as this pattern's picture.
          if (frame && !codeSandboxesAwaitingFirstFrame(thumbPrefix)) {
            thumbnail = thumbnailFromFrame(frame)
            patternThumbnailCache.set(pattern, {
              nodes: definition.nodes, edges: definition.edges, trusted, thumbnail,
            })
          }
        }
      }
      payload = {
        layout: 'Pattern Browser',
        data: {
          name: patternNameText(selection.names[chosen] ?? ''),
          ordinal: chosen >= 0 ? chosen + 1 : 0,
          count: selection.count,
          thumbnail,
        },
      }
    } else if (signal.kind === 'clock') {
      const clock = signal.clock
      payload = {
        layout: 'Clock',
        data: clock.valid
          ? {
            timeText: `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`,
            dateText: `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`,
            valid: true,
            synced: clock.synced === true && clock.stale !== true,
          }
          : (blankInfoData('Clock') as { layout: 'Clock'; data: { timeText: string; dateText: string; valid: boolean; synced: boolean } }).data,
      }
    } else if (signal.kind === 'powerMonitor') {
      payload = { layout: 'Power Monitor', data: signal.reading }
    } else if (signal.kind === 'ledOutput') {
      const status = signal.status
      payload = {
        layout: 'LED Status',
        data: {
          name: oledLine(status.name),
          formLabel: status.formLabel,
          ledCount: status.ledCount,
          enabled: status.enabled,
          brightness: clamp01(status.brightness),
        },
      }
    } else {
      // One envelope carrying a whole SongInfo, so there is no per-field
      // port to forget — which is what left the panel unable to show a
      // track length in preview while the device could.
      const song = signal.song
      payload = {
        layout: 'Now Playing',
        data: {
          title: oledLine(song.title),
          elapsedSec: song.elapsedSec,
          durationSec: song.durationSec,
          progress: clamp01(song.progress),
          playing: song.playing,
          volume: clamp01(song.volume),
        },
      }
    }

    return { lit: true, layout, surface: renderInfoDisplay(controller, payload) }
  },
  TransportDisplay({ input, incoming, nodes, elapsedT, stateKey }, id, props, node) {
    const out: Record<string, PortValue> = {}
    // A terminal like the OLED beside it, and it draws through
    // state/displays/transportDisplay.ts for the same reason: the node body, the
    // workbench and the firmware all resolve one geometry, so the colour
    // panel matches the picture the editor showed.
    //
    // Rotation is read here rather than baked into the part, because it is
    // a fact about how the module was bolted down. A 240x320 panel mounted
    // on its side is a 320x240 surface, and the layout has to be told.
    const enabled = incoming.has(`${id}:enabled`)
      ? Boolean(input(id, 'enabled', true))
      : props.enabled !== false
    // A panel this version does not have draws nothing; it is held out of the build.
    const controller = tftControllerForProps(props)
    if (!controller) return out
    const rotation = asTftRotation(props.tftRotation)
    // One content input, exactly as the OLED beside it. What is plugged in
    // picks the screen; `tftLayout` only chooses between the treatments
    // that source already offers, so it can never make a player panel show
    // a slideshow. Diagnostics is not a source — it is device lifecycle,
    // reached from the property rather than from a wire.
    const signalValue = input(id, 'display', null)
    const signal = isDisplaySignal(signalValue) ? signalValue : null
    const diagnostics = asTransportDisplayLayout(props.tftLayout) === 'Diagnostics'
    const layout: TransportDisplayLayout = diagnostics
      ? 'Diagnostics'
      : (signal ? transportLayoutForKind(signal.kind, props.tftLayout) : null) ?? 'Waiting'
    // The glass is read by the Touch node beside this one, not here: a
    // display is an output. What the panel still needs is whether a finger
    // is down, because its own Diagnostics screen draws that.
    const touchCapable = displayHasTouch(String(props.partId ?? ''))
    const { pressed, touch } = panelTouchPressed(id, enabled && touchCapable)

    /*
     * The screen drawn on this panel, if it has one.
     *
     * Widget inputs are the panel's ports: graph-driven values publish
     * into the runtime store for the panel to draw. Widget outputs are
     * sampled by the paired Touch node above, so the panel remains an
     * output-category terminal even when it hosts interactive controls.
     */
    const designId = shownDesignId(props)
    const widgetInputs = ((node.data.inputs as { id: string; dataType?: string }[] | undefined) ?? [])
      .filter((port) => parseDisplayWidgetPortId(port.id))
    if (designId && enabled) {
      const runtime = useDisplayRuntimeStore.getState()
      const runtimeId = displayRuntimeId(id, designId, nodes)
      const shownDocument = graphReadState().displayDocuments[designId]
      const shownWidgets = shownDocument?.widgets ?? []
      // The Screen input moves the glass when its selection changes, as
      // `screenInputLines` does on the device.
      if (shownDocument && displayScreens(shownDocument).length > 1 && incoming.has(`${id}:${DISPLAY_SCREEN_INPUT_ID}`)) {
        const target = displayScreenAt(shownDocument, input(id, DISPLAY_SCREEN_INPUT_ID, null))
        if (target) runtime.selectDisplayScreenInput(runtimeId, displayScreenIndex(shownDocument, target), target)
      }
      for (const port of widgetInputs) {
        const parsed = parseDisplayWidgetPortId(port.id)!
        if (!incoming.has(`${id}:${port.id}`)) continue
        const value = input(id, port.id, null)
        if (value === null || Array.isArray(value)) continue
        // A Set is published as the state it stands for — a Colour Picker's
        // colour as its hue — so the control compares like with like.
        const widget = parsed.role === 'set' ? shownWidgets.find((entry) => entry.id === parsed.widgetId) : undefined
        const published = widget ? displayControlSetState(widget, value) : value
        runtime.publishDisplayRoleValue(runtimeId, parsed.widgetId, parsed.role, published as DisplayRuntimeValue)
      }
      /*
       * Charts read whatever their value role now holds, wired or bound, at
       * their own interval: the reading is taken by the clock, not when the
       * value changes, so a steady value draws a flat line.
       */
      const sampleCharts = () => {
        const now = Date.now()
        for (const widget of shownWidgets) {
          if (widget.type !== 'Chart' || !widget.bounds) continue
          const value = runtime.readDisplayWidget(runtimeId, widget.id)?.roleValues.get('value')
          runtime.sampleDisplayChart(
            runtimeId, widget.id, typeof value === 'number' && Number.isFinite(value) ? value : null,
            now, displayChartIntervalMs(widget), displayChartPoints(widget),
          )
        }
      }
      /*
       * Widgets reading the panel's own source rather than a cable.
       *
       * The values were already here — the source is wired to this very
       * node for the fixed layouts to draw — so a Now Playing screen needs
       * no wires at all. A field this source does not carry publishes
       * nothing rather than a zero, so a screen wired to a slideshow shows
       * its blank where a track title would be instead of claiming one.
       */
      const bindings = props.widgetSources
      if (bindings && typeof bindings === 'object') {
        for (const [widgetId, binding] of Object.entries(bindings as Record<string, unknown>)) {
          const entry = binding as { field?: unknown; roles?: unknown }
          const value = readDisplaySourceField(signal, String(entry?.field ?? ''))
          if (value === null) continue
          const roles = Array.isArray(entry?.roles) ? entry.roles : ['value']
          for (const role of roles) {
            runtime.publishDisplayRoleValue(
              runtimeId, widgetId, role as DisplayWidgetPortRoleId, value as DisplayRuntimeValue,
            )
          }
        }
      }
      sampleCharts()
    }

    // Assigned onto the same object rather than replacing it: the widget
    // values above are already published on `out`, and a dark panel still
    // reports its controls at rest rather than not at all.
    if (!enabled) {
      Object.assign(out, { lit: false, layout, surface: null })
      return out
    }

    // The wall clock, as the sketch's millis(): Master Speed scales `t`, not this.
    const ages = (names: Partial<Record<keyof TransportNameAges, string>>) => {
      const key = stateKey(id)
      let clock = tftNameClocks.get(key)
      if (!clock) { clock = new Map(); tftNameClocks.set(key, clock) }
      return transportNameAges(clock, names, elapsedT * 1000)
    }
    let payload: TransportDisplayData
    if (layout === 'Diagnostics') {
      payload = {
        layout: 'Diagnostics',
        data: {
          touchAvailable: touchCapable,
          pressed,
          x: touch?.x ?? 0,
          y: touch?.y ?? 0,
        },
      }
    } else if (layout === 'Waiting' || !signal) {
      // Unwired, or wired to a source with no colour layout at all. The
      // panel says so rather than sitting blank.
      payload = { layout: 'Waiting' }
    } else if (layout === 'Clock') {
      const clock = signal.kind === 'clock' ? signal.clock : null
      payload = {
        layout: 'Clock',
        data: clock && clock.valid
          ? {
            timeText: `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}:${String(clock.second).padStart(2, '0')}`,
            dateText: `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`,
            valid: true,
            synced: clock.synced === true,
            stale: clock.stale === true,
          }
          : (blankTransportData('Clock') as { layout: 'Clock'; data: TransportClockData }).data,
      }
    } else if (layout === 'Show Status') {
      const selection = signal.kind === 'slideshow' ? signal.selection : null
      const patternName = patternNameText(selection?.names[selection.activeIndex] ?? '')
      payload = {
        layout: 'Show Status',
        data: {
          patternName,
          nameAges: ages({ patternName }),
          patternIndex: selection?.activeIndex ?? 0,
          patternCount: selection?.count ?? 0,
          // The LEDs as the slideshow composed them, as the device streams
          // its canvas: a collection of any size is pictured.
          picture: signal.kind === 'slideshow' ? signal.picture ?? null : null,
        },
      }
    } else if (layout === 'Power Monitor' && signal.kind === 'powerMonitor') {
      payload = { layout, data: signal.reading }
    } else if (layout === 'LED Status') {
      // Blank rather than a plausible zero when the wire is not an output:
      // the layout is only reachable from an `ledOutput` source, so the
      // null branch is a panel mid-rewire rather than a state to invent a
      // reading for.
      const status = signal.kind === 'ledOutput' ? signal.status : null
      const name = tftLine(status?.name ?? '')
      payload = {
        layout: 'LED Status',
        data: {
          name,
          nameAges: ages({ name }),
          formLabel: status?.formLabel ?? '',
          ledCount: status?.ledCount ?? 0,
          enabled: status?.enabled === true,
          brightness: clamp01(status?.brightness ?? 0),
        },
      }
    } else if (layout === 'Fixed Transport') {
      const song = signal.kind === 'player' ? signal.song : null
      const selection = signal.kind === 'player' ? signal.selection : null
      const title = tftLine(song?.title ?? '')
      const patternName = patternNameText(selection?.names[selection.activeIndex] ?? '')
      payload = {
        layout: 'Fixed Transport',
        data: {
          title,
          patternName,
          nameAges: ages({ title, patternName }),
          playing: song?.playing === true,
          volume: clamp01(song?.volume ?? 0),
        },
      }
    } else {
      // The picture rides the same envelope as the track. The player owns
      // both and publishes them together, so a panel cannot be told about a
      // song from one wire and see the LEDs of another.
      const song = signal.kind === 'player' ? signal.song : null
      const selection = signal.kind === 'player' ? signal.selection : null
      const title = tftLine(song?.title ?? '')
      const artist = tftLine(song?.artist ?? '')
      const patternName = patternNameText(selection?.names[selection.activeIndex] ?? '')
      payload = {
        layout: 'Now Playing',
        data: {
          title,
          artist,
          nameAges: ages({ title, artist, patternName }),
          elapsedSec: song?.elapsedSec ?? 0,
          durationSec: song?.durationSec ?? 0,
          progress: clamp01(song?.progress ?? 0),
          playing: song?.playing === true,
          volume: clamp01(song?.volume ?? 0),
          patternName,
          picture: signal.kind === 'player' ? signal.picture ?? null : null,
        },
      }
    }

    Object.assign(out, { lit: true, layout, surface: renderTransportDisplay(controller, rotation, payload) })
    return out
  },
  SegmentDisplay({ input, elapsedT, stateKey, incoming }, id, props): Record<string, PortValue> {
    // A display is a terminal: it updates whether or not anything downstream
    // reads it. The rendered characters come from state/displays/segmentDisplay.ts,
    // which the C++ generator also uses, so the module shows the same four
    // digits on the bench as the node body shows here.
    //
    // One content input, like the OLED. A segment module cannot spell
    // "waiting for a signal", so dashes are its form of the same statement
    // — which is already what it shows for a reading it does not trust.
    const enabled = incoming.has(`${id}:enabled`)
      ? Boolean(input(id, 'enabled', true))
      : props.enabled !== false
    const segCtl = segmentControllerFor(partById(String(props.partId ?? ''))?.display?.controller)
    const key = stateKey(id)
    if (!enabled) {
      segmentPowerState.delete(key)
      return { frame: null, segment: blankSegmentFrame(segCtl.digits), text: '' }
    }

    const signalValue = input(id, 'display', null)
    const signal = isDisplaySignal(signalValue) ? signalValue : null
    if (signal?.kind !== 'powerMonitor') segmentPowerState.delete(key)
    const colon = Boolean(input(id, 'showColon', props.showColon !== false))
    let segment: SegmentFrame
    if (!signal) {
      segment = segmentDashes(segCtl.digits)
    } else if (signal.kind === 'clock') {
      const clock = signal.clock
      if (clock.valid) {
        // The colon blinks once a real second, as the sketch's millis()
        // does: Master Speed scales `t`, not the clock on the wall.
        const blink = colon && Math.floor(elapsedT) % 2 === 0
        segment = renderSegmentClock(
          clock.hour, clock.minute,
          blink && segCtl.hasColon, segCtl.digits, clock.second,
        )
      } else {
        // No trustworthy reading is dashes, never a plausible midnight.
        segment = segmentDashes(segCtl.digits)
      }
    } else if (signal.kind === 'player') {
      segment = renderSegmentElapsed(signal.song.elapsedSec, colon && segCtl.hasColon, segCtl.digits)
    } else if (signal.kind === 'powerMonitor') {
      const sourceId = incoming.get(`${id}:display`)?.srcId ?? ''
      const previous = segmentPowerState.get(key)
      const sameSource = previous?.sourceId === sourceId ? previous : undefined
      const nowMs = elapsedT * 1000
      const amps = smoothSegmentPower(sameSource?.amps, signal.reading.amps, nowMs)
      const watts = smoothSegmentPower(sameSource?.watts, signal.reading.watts, nowMs)
      segmentPowerState.set(key, { sourceId, amps, watts })
      segment = renderSegmentPower({ ...signal.reading, amps: amps.shown, watts: watts.shown }, segCtl.digits)
    } else if (signal.kind === 'ledOutput') {
      // Effective output as whole percent — see renderSegmentLevel on why
      // a blacked-out fixture reads 0 rather than its dimmer position.
      segment = renderSegmentLevel(signal.status.brightness, signal.status.enabled, segCtl.digits)
    } else {
      const selection = signal.selection
      segment = selection.count > 0
        ? renderSegmentIndex(selection.activeIndex + 1, segCtl.digits)
        : segmentDashes(segCtl.digits)
    }

    return {
      frame: null,
      segment,
      text: segmentFrameText(segment),
      brightness: clampSegmentBrightness(props.brightness, segCtl),
    }
  },
  PowerSwitchOutput({ input, num, incoming }, id, props) {
    // No simulated load, but the share of power firmware will drive is known
    // exactly, so it is published for the node body to show: `load` for the
    // first channel, `load2` and on for the rest. These are not ports; they
    // are read back the way the display sinks' surfaces are.
    const loads: Record<string, PortValue> = Object.fromEntries(powerSwitchSeparateChannels(props).map((channel) => {
      const levelWired = incoming.has(`${id}:${channel.level}`)
      const level = num(id, channel.level, props, channel.level, 1)
      const dims = powerSwitchDims(props.partId, level, levelWired)
      const on = { wired: incoming.has(`${id}:${channel.on}`), value: input(id, channel.on, false) === true }
      return [channel.load, powerSwitchLoad(powerSwitchGate(on, levelWired, dims), dims, level)]
    }))
    // A protected switch's one channel cannot be dimmed, so its load is its
    // gate: Fault and Power Good follow from it (`protectedSwitchPreview`).
    if (protectedSwitchSpec(props.partId)) return { ...loads, ...protectedSwitchPreview(loads.load === 1) }
    if (!powerSwitchRgb(props)) return loads
    // An RGB strip on the first three channels: each channel's load is its
    // colour component's level, and `stripColor` is the colour those duties
    // light, for the node body's swatch. A wired Color replaces the field.
    const colorIn = input(id, 'color', null) as RGB | null
    const brightness = num(id, 'brightness', props, 'brightness', 1)
    const on = { wired: incoming.has(`${id}:on`), value: input(id, 'on', false) === true }
    const signalWired = POWER_SWITCH_RGB_SIGNAL_PORTS.some((port) => incoming.has(`${id}:${port}`))
    const levels = powerSwitchRgbLevels(colorIn ?? powerSwitchRgbColor(props.color), brightness, powerSwitchRgbGate(on, signalWired))
    const strip = powerSwitchChannels(props.partId).slice(0, levels.length)
    return {
      ...loads,
      ...Object.fromEntries(strip.map((channel, index) => [channel.load, levels[index]])),
      stripColor: powerSwitchRgbShown(levels),
    }
  },
  // No line to drive in the browser, but the byte each channel would send is
  // known exactly: the wired level, else the wired Colour's part for a red,
  // green or blue channel, else the fixture part's default. Published by
  // channel for the tests that hold the preview to the sketch; not ports.
  DmxFixture({ num, input, incoming }, id, props) {
    const channels = dmxFixtureChannels(props) ?? []
    const colour = incoming.has(`${id}:${DMX_FIXTURE_COLOUR_PORT}`) ? input(id, DMX_FIXTURE_COLOUR_PORT, null) as RGB | null : null
    return Object.fromEntries(channels.map((channel) => [
      `${channel.id}Byte`,
      incoming.has(`${id}:${channel.id}`) ? dmxLevelByte(num(id, channel.id, props, channel.id, 0))
        : colour && channel.colour ? dmxColourByte(colour[channel.colour])
          : channel.defaultByte,
    ]))
  },
  RelayOutput({ input }, id, props) {
    // No contact load to simulate, but whether each coil is energised is
    // known exactly, and it is what lights that channel's status LED. It is
    // published for the bench the way the Power Switch's `load` is: read
    // back, not a port. Unwired is off, as the firmware's `boolExpr` is.
    return Object.fromEntries(relayInputs(props.partId).map((port, index) => [
      relayEnergisedKey(index + 1),
      input(id, port.id, false) === true,
    ]))
  },
  // A physical sink like the relay: the browser has no sound, but the boolean is still evaluated.
  BuzzerOutput: physicalSink,
  CoolingFanOutput({ num }, id, props) {
    const rpm = coolingFanPreviewRpm(props.partId, num(id, 'speed', props, 'speed', 1))
    return { rpm, running: rpm > 0 }
  },
  DFPlayerOutput({ input }, id, props) {
    // The browser cannot hear the module or read BUSY. Playing follows the
    // requested Play level; uploaded firmware replaces it with the pin.
    return { playing: dfPlayerPreviewPlaying(input(id, 'play', props.play === true)) }
  },
  // A physical sink too: the browser has no PWM output, but wired levels are still evaluated.
  PwmDriverOutput: physicalSink,
  // A physical sink too: the browser switches no load, but the booleans are still evaluated.
  DarlingtonDriverOutput: physicalSink,
  MatrixOutput({ inputSourceType, input, elapsedT, stateKey, incoming, nodeMap }, id, props, node, type) {
    // Blackout and dimming, applied here rather than at the preview so the
    // main matrix, every per-output preview, an offline recording and the
    // live stream all see one answer. `applyLedOutputRuntime` copies rather
    // than scaling in place: this frame is the upstream node's pooled
    // buffer, shared with a second output and with node previews.
    const frame = input(id, 'frame', null) as Frame | null
    // A wired port speaks for the field beside it; an unwired one leaves
    // the field to speak, so unplugging a dimmer restores what the slider
    // says rather than jumping to full.
    const manual = ledOutputManualRuntime(props)
    const resolved = resolveLedOutputRuntime(
      incoming.has(`${id}:enabled`) ? input(id, 'enabled', true) : manual.enabled,
      incoming.has(`${id}:brightness`) ? input(id, 'brightness', 1) : manual.brightness,
    )
    // A bundle carries a toggle and a delta, so it needs somewhere to
    // toggle and to nudge. Folded once per pass: node outputs are memoised
    // above, so a second output reading the same Player Controls sees the
    // same single-frame press rather than a second one.
    const key = stateKey(id)
    let latch = ledOutputLatchState.get(key)
    if (!latch) {
      latch = blankLedOutputLatch()
      ledOutputLatchState.set(key, latch)
    }
    const controlsValue = input(id, 'controls', null)
    if (isPlayerControls(controlsValue)) applyLedControls(latch, controlsValue)
    const directPorts = ['ledToggle', 'brightnessUp', 'brightnessDown'] as const
    if (directPorts.some((port) => incoming.has(`${id}:${port}`))) {
      const directKey = stateKey(`${id}/direct-actions`)
      // Button timing is millis() on the board: at Master Speed 0 the animation
      // clock stops and a press would never register.
      const nowMs = elapsedT * 1000
      let state = playerControlsState.get(directKey)
      if (!state || elapsedT < state.lastT) state = { lastT: elapsedT, buttons: {} }
      state.lastT = elapsedT
      const edgeSettings = normalizeButtonEdgeSettings({})
      const directButton = (port: typeof directPorts[number], repeat: boolean): boolean => {
        const wire = incoming.get(`${id}:${port}`)
        if (!wire) return false
        const tap = toggleTapPress(`${directKey}:${port}`, wire, nodeMap)
        if (tap !== null) return tap
        const raw = Boolean(input(id, port, false))
        const source = nodeMap.get(wire.srcId)
        if (source?.data.nodeType === 'TouchInput' && wire.srcPort === port) return raw
        let bs = state!.buttons[port]
        if (!bs) {
          bs = blankButtonEdgeState(nowMs)
          state!.buttons[port] = bs
        }
        return buttonEdge(bs, raw, nowMs, repeat, pressEdgeSettings(edgeSettings, inputSourceType(id, port)))
      }
      applyLedControls(latch, {
        ledToggle: directButton('ledToggle', false),
        brightnessDelta:
          (directButton('brightnessUp', true) ? 0.05 : 0)
          - (directButton('brightnessDown', true) ? 0.05 : 0),
      })
      playerControlsState.set(directKey, state)
    }
    const runtime = composeLedOutputRuntime(resolved, latch)
    // The fixture's own reading, published beside the frame it just
    // scaled. Resolved rather than wired: a status panel must say what the
    // fixture is doing, not what one of the three factors asked for.
    const status: DisplaySignal = {
      kind: 'ledOutput',
      // Titled the way the canvas titles it. `data.label` is not persisted
      // — `normalizeLoadedGraph` replaces it with the library default on
      // every load — so reading it directly made a reloaded LED String
      // report itself as "LED Matrix".
      status: ledOutputStatus(
        nodeDisplayLabel(type, props, String(node.data.label ?? 'LED output')), props, runtime,
      ),
    }
    const shown = frame ? applyLedOutputRuntime(frame, runtime, ledOutputGamma(props)) : null
    return { frame: shown && rgbwWhiteOnly(props) ? whiteOnlyFrame(shown) : shown, display: status }
  },
  // Published rather than applied here: the clock this would scale is the
  // one this pass is already running on, so the value is read by whatever
  // owns the clock — the preview loop, a recording — and takes effect on
  // the next frame. See state/player/masterSpeed.ts on why that lag is the point.
  MasterSpeed({ num }, id, props) {
    return { speed: clampMasterSpeed(num(id, 'speed', props, 'speed', MASTER_SPEED_DEFAULT)) }
  },
}
