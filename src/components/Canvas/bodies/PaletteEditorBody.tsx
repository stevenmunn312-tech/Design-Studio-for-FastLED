import { useRef, type CSSProperties } from 'react'
import { useGraphStore, useNodeProperties } from '../../../state/graphStore'
import { usePreviewStore } from '../../../state/previewStore'
import {
  customPaletteStops16,
  hexToRgb,
  isHexColor,
  normalizeCustomPalette,
  rgbToHex,
  sampleCustomPalette,
  type RGB,
} from '../../../state/palettes/customPalette'
import { polineStops16 } from '../../../state/palettes/polinePalette'
import { useUiStore } from '../../../state/uiStore'
import { buildLibraryBundle, sharedPaletteFromNode } from '../../../state/library/libraryBundle'
import { copyLibraryLink, downloadLibraryFile, libraryFileName } from '../../../utils/libraryShare'
import styles from './PaletteEditorBody.module.css'

const CUSTOM_PRESETS = [
  { name: 'volt', colors: ['#1c39ff', '#30ffd0', '#fff36a', '#ff3b8a'], positions: [0, 0.36, 0.68, 1] },
  { name: 'ember', colors: ['#12040a', '#ff304f', '#ff9f1c', '#fff2a8'], positions: [0, 0.42, 0.72, 1] },
  { name: 'pool', colors: ['#031b3a', '#0077ff', '#31ffd5', '#f7ffb8'], positions: [0, 0.35, 0.7, 1] },
]

const POLINE_PRESETS = [
  { name: 'arc', colors: ['#1020ff', '#ff20a0', '#20ffd0'] },
  { name: 'solar', colors: ['#3d0752', '#ff6b35', '#ffe66d'] },
  { name: 'mineral', colors: ['#1b998b', '#2d3047', '#fffd82'] },
  // Two bright hues either side of a deep tinted trough: a radial or
  // full-frame pattern always holds a dark band and both hues, so it keeps
  // its contrast instead of washing out. Tinted, not black, so the dim
  // phase still reads as colour.
  { name: 'trough', colors: ['#ff3d7f', '#14063c', '#33e0ff'] },
]

const INPUT_PORTS = ['color0', 'color1', 'color2', 'color3']
const ANCHORS = [
  ['anchorA', 'colorA', 'A'],
  ['anchorB', 'colorB', 'B'],
  ['anchorC', 'colorC', 'C'],
] as const
const ANCHOR_PORTS = ANCHORS.map(([, port]) => port)
type IncomingColor = { wired: boolean; color: RGB | null }

function gradient(stops: RGB[]) {
  return `linear-gradient(to right, ${stops
    .map((c, i) => `rgb(${c.r},${c.g},${c.b}) ${((i / (stops.length - 1)) * 100).toFixed(1)}%`)
    .join(', ')})`
}

function rgbValue(value: unknown): RGB | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Partial<RGB>
  return typeof v.r === 'number' && typeof v.g === 'number' && typeof v.b === 'number'
    ? { r: v.r, g: v.g, b: v.b }
    : null
}

function useIncomingColors(nodeId: string, portIds: readonly string[]): IncomingColor[] {
  const sourceKey = useGraphStore((s) => {
    const edges = s.edges
    return portIds.map((portId) => {
      const edge = edges.find((e) => e.target === nodeId && e.targetHandle === portId)
      return edge?.source && edge.sourceHandle ? `${edge.source}:${edge.sourceHandle}` : ''
    }).join('|')
  })
  const liveKey = usePreviewStore((s) => {
    return sourceKey.split('|').map((source) => {
      if (!source) return ''
      const [id, port] = source.split(':')
      const color = rgbValue(s.outputs.get(id)?.[port])
      return color ? `${color.r},${color.g},${color.b}` : ''
    }).join('|')
  })
  const sources = sourceKey.split('|')
  const liveParts = liveKey.split('|')
  return sources.map((source, i) => {
    const part = liveParts[i] ?? ''
    if (!part) return { wired: Boolean(source), color: null }
    const [r, g, b] = part.split(',').map(Number)
    return {
      wired: Boolean(source),
      color: Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) ? { r, g, b } : null,
    }
  })
}

function StopHandle({
  index,
  color,
  position,
  wired,
  port,
  onGrab,
  onMove,
  onColor,
  onRemove,
  onNudge,
}: {
  index: number
  color: string
  position: number
  wired: boolean
  /** The Color input (1–4) that drives this stop, counted from the left, if any. */
  port?: number
  onGrab: () => void
  onMove: (position: number) => void
  onColor: (color: string) => void
  onRemove: () => void
  onNudge: (direction: -1 | 1) => void
}) {
  const portTitle = port === undefined
    ? undefined
    : wired ? `The Color ${port} input drives this stop` : `Wire the Color ${port} input to drive this stop`
  const railRef = useRef<HTMLDivElement | null>(null)
  const swatchRef = useRef<HTMLInputElement | null>(null)
  // The swatch fills the stop, so it is both the handle and the colour picker:
  // a press that moves drags the stop, one that does not opens the picker.
  const press = useRef({ x: 0, position: 0, moved: false, onSwatch: false })
  return (
    <div
      ref={railRef}
      className={styles.stop}
      style={{ left: `${position * 100}%`, '--stop-color': color } as CSSProperties}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        press.current = { x: e.clientX, position, moved: false, onSwatch: e.target instanceof HTMLInputElement }
        onGrab()
      }}
      onPointerMove={(e) => {
        const start = press.current
        const rect = railRef.current?.parentElement?.getBoundingClientRect()
        if (!rect || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const dx = e.clientX - start.x
        if (!start.moved && Math.abs(dx) < 3) return
        start.moved = true
        onMove(start.position + dx / rect.width)
      }}
      onClick={(e) => {
        // The captured pointer sends its click here rather than to the swatch.
        const { moved, onSwatch } = press.current
        press.current = { ...press.current, moved: false, onSwatch: false }
        if (moved) e.preventDefault()
        else if (onSwatch && e.target === e.currentTarget) swatchRef.current?.click()
      }}
    >
      <input
        ref={swatchRef}
        className={styles.stopColor}
        type="color"
        aria-label={`Stop ${index + 1} color`}
        title={portTitle}
        disabled={wired}
        value={color}
        onChange={(e) => onColor(e.target.value)}
      />
      {/* Which input drives the stop: a wire follows the stop's place from the
          left, so the number moves when a stop is dragged past a neighbour. */}
      {port !== undefined && (
        <span className={`${styles.stopPort}${wired ? ` ${styles.stopPortWired}` : ''}`} data-testid={`stop-port-${index}`} aria-hidden="true">{port}</span>
      )}
      {/* Kept off the stop's drag, which would otherwise move it to the click. */}
      <div className={styles.stopTools} onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={(e) => { e.stopPropagation(); onNudge(-1) }} title="Move left">‹</button>
        <button type="button" onClick={(e) => { e.stopPropagation(); onNudge(1) }} title="Move right">›</button>
        <button type="button" disabled={wired} onClick={(e) => { e.stopPropagation(); onRemove() }} title="Remove" aria-label="Remove">×</button>
      </div>
    </div>
  )
}

export function CustomPaletteEditorBody({ nodeId, topPlacement }: { nodeId: string; topPlacement?: boolean }) {
  const props = useNodeProperties(nodeId)
  const updateNodeProperties = useGraphStore((s) => s.updateNodeProperties)
  const local = normalizeCustomPalette(props.colors, props.positions)
  const wired = useIncomingColors(nodeId, INPUT_PORTS)
  const displayColors = local.colors.map((color, i) => wired[i]?.color ? rgbToHex(wired[i].color) : color)
  const stops = customPaletteStops16(displayColors.map(hexToRgb), local.positions)
  const gradientCss = gradient(stops)

  const save = (colors: string[], positions: number[]) => {
    const next = normalizeCustomPalette(colors, positions)
    updateNodeProperties(nodeId, { colors: next.colors, positions: next.positions })
  }
  const setColor = (index: number, color: string) => save(local.colors.map((c, i) => i === index ? color : c), local.positions)
  // The stop under the pointer, by its place from the left. A drag past a
  // neighbour changes that place, and the drag stays with its stop.
  const dragged = useRef(0)
  const dragTo = (position: number) => {
    // Read live: two pointer moves can arrive before the next render.
    const live = useGraphStore.getState().nodes.find((n) => n.id === nodeId)?.data.properties
    const { colors, positions } = normalizeCustomPalette(live?.colors, live?.positions)
    const moved = positions.map((p, i) => i === dragged.current ? Math.min(1, Math.max(0, position)) : p)
    const order = moved.map((_, i) => i).sort((a, b) => moved[a] - moved[b])
    dragged.current = order.indexOf(dragged.current)
    save(colors, moved)
  }
  const remove = (index: number) => {
    if (local.colors.length <= 2) return
    save(local.colors.filter((_, i) => i !== index), local.positions.filter((_, i) => i !== index))
  }
  // Moves a colour to its neighbour's stop; the positions stay where they are.
  // Swapping positions too was undone by the re-sort by position on save.
  const nudge = (index: number, direction: -1 | 1) => {
    const other = index + direction
    if (other < 0 || other >= local.colors.length) return
    const colors = [...local.colors]
    ;[colors[index], colors[other]] = [colors[other], colors[index]]
    save(colors, local.positions)
  }
  // The palette as a library bundle entry, so it can travel as a file or a
  // link and come back as a Custom Palette node (docs/design/library-sharing.md).
  const sharedPalette = () => {
    const node = useGraphStore.getState().nodes.find((n) => n.id === nodeId)
    return node ? sharedPaletteFromNode(node) : null
  }
  const exportPalette = () => {
    const palette = sharedPalette()
    if (!palette) return
    downloadLibraryFile({ palettes: [palette] }, libraryFileName(palette.name, 'palette'))
    useUiStore.getState().setStatus(`Exported palette “${palette.name}”`, 'success')
  }
  const copyPaletteLink = async () => {
    const palette = sharedPalette()
    if (!palette) return
    const result = await copyLibraryLink(buildLibraryBundle({ palettes: [palette] }))
    const ui = useUiStore.getState()
    if (!result.copied) {
      await ui.requestPrompt({
        title: 'Palette link',
        message: 'Copy this link:',
        inputLabel: 'Share URL',
        initialValue: result.url,
        readOnly: true,
        selectText: true,
        monospace: true,
        confirmLabel: 'Close',
        cancelLabel: null,
      })
      return
    }
    ui.setStatus('Palette link copied to clipboard', 'success')
  }
  const add = () => {
    if (local.colors.length >= 8) return
    const position = 0.5
    const color = rgbToHex(sampleCustomPalette(displayColors.map(hexToRgb), local.positions, position))
    save([...local.colors, color], [...local.positions, position])
  }

  return (
    <div className={`nodrag ${topPlacement ? styles.wrapTop : styles.wrap}`}>
      <div className={styles.header}>
        <span>Palette stops</span>
        <span className={styles.headerTools}>
          <button type="button" className={styles.miniBtn} title="Export this palette as a file" aria-label="Export palette" onClick={exportPalette}>export</button>
          <button type="button" className={styles.miniBtn} title="Copy a link that adds this palette to another Studio" aria-label="Copy palette link" onClick={() => void copyPaletteLink()}>link</button>
          <button type="button" className={styles.miniBtn} onClick={add} disabled={local.colors.length >= 8}>add</button>
        </span>
      </div>
      <div className={styles.rail} style={{ background: gradientCss }} data-testid="palette-preview-strip">
        {local.colors.map((_, i) => (
          <StopHandle
            key={i}
            index={i}
            color={displayColors[i]}
            position={local.positions[i]}
            wired={Boolean(wired[i]?.wired)}
            port={i < INPUT_PORTS.length ? i + 1 : undefined}
            onGrab={() => { dragged.current = i }}
            onMove={dragTo}
            onColor={(next) => setColor(i, next)}
            onRemove={() => remove(i)}
            onNudge={(direction) => nudge(i, direction)}
          />
        ))}
      </div>
      <div className={styles.presetRow}>
        {CUSTOM_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            className={styles.preset}
            title={preset.name}
            style={{ background: gradient(customPaletteStops16(preset.colors.map(hexToRgb), preset.positions)) }}
            onClick={() => updateNodeProperties(nodeId, { colors: preset.colors, positions: preset.positions })}
          />
        ))}
      </div>
    </div>
  )
}

export function PolineEditorBody({ nodeId, topPlacement }: { nodeId: string; topPlacement?: boolean }) {
  const props = useNodeProperties(nodeId)
  const updateNodeProperties = useGraphStore((s) => s.updateNodeProperties)
  const wired = useIncomingColors(nodeId, ANCHOR_PORTS)
  const anchors = ANCHORS.map(([key], i) => {
    const live = wired[i]?.color
    const prop = props[key]
    return live ? rgbToHex(live) : isHexColor(prop) ? prop : POLINE_PRESETS[0].colors[i]
  })
  const stops = polineStops16(anchors.map(hexToRgb), Number(props.points ?? 4), String(props.position ?? 'sinusoidal'))
  const gradientCss = gradient(stops.length ? stops : anchors.map(hexToRgb))

  return (
    <div className={`nodrag ${topPlacement ? styles.wrapTop : styles.wrap}`}>
      <div className={styles.header}>
        <span>Poline anchors</span>
      </div>
      <div className={styles.anchorRail} style={{ background: gradientCss }}>
        {ANCHORS.map(([key,, label], i) => (
          <label key={key} className={styles.anchor} style={{ left: `${(i / 2) * 100}%`, '--stop-color': anchors[i] } as CSSProperties}>
            <span>{label}</span>
            <input
              type="color"
              disabled={Boolean(wired[i]?.wired)}
              value={anchors[i]}
              onChange={(e) => updateNodeProperties(nodeId, { [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className={styles.presetRow}>
        {POLINE_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            className={styles.preset}
            title={preset.name}
            style={{ background: gradient(polineStops16(preset.colors.map(hexToRgb), Number(props.points ?? 4), String(props.position ?? 'sinusoidal'))) }}
            onClick={() => updateNodeProperties(nodeId, {
              anchorA: preset.colors[0],
              anchorB: preset.colors[1],
              anchorC: preset.colors[2],
            })}
          />
        ))}
      </div>
    </div>
  )
}
