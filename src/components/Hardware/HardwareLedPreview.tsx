import { useEffect, useId, useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import { usePreviewStore } from '../../state/previewStore'
import type { Frame } from '../../state/graphEvaluator'
import { LED_DISPLAY_GAMMA, ledDisplayValue } from '../../state/output/ledDisplay'
import {
  CORKSCREW_LED_RADIUS_X, CORKSCREW_LED_RADIUS_Y, EMITTER_GLOW, RING_LED_RADIUS,
  corkscrewUnitPoints, ringUnitPoints,
  type CorkscrewGeometry, type PositionsGeometry, type RingGeometry,
} from './ledPreviewGeometry'

import { RASTER_CELLS, canRasterThumbnails, thumbnailUrl } from './ledPreviewRaster'

export type { CorkscrewGeometry, PositionsGeometry, RingGeometry }

/*
 * A lit LED as two shapes: the package itself, and a softer, larger surround
 * for the light coming off it. Both sit inside a `<g>` and set no fill of
 * their own, so they inherit it and the paint loop still writes one
 * attribute per LED — the halo cannot fall out of step with the core, and a
 * frame still costs one `setAttribute` per emitter.
 *
 * A surround rather than a blur, for the same reason the rest of this file
 * avoids filters: this content changes every frame, and a filter over it
 * leaks renderer memory in Chromium.
 *
 * At module scope: declared inside the component it was a new component
 * type on every render, and React unmounted and remounted every LED's rects.
 */
const Lamp = ({ x, y, width, height }: {
  x: number
  y: number
  width: number
  height: number
}) => (
  <>
    {EMITTER_GLOW.map((layer, index) => (
      <rect
        key={index}
        x={x - (width * (layer.along - 1) / 2)}
        y={y - (height * (layer.across - 1) / 2)}
        width={width * layer.along}
        height={height * layer.across}
        rx={height * layer.across * 0.5}
        fillOpacity={layer.opacity}
      />
    ))}
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx={Math.min(width, height) * 0.22}
    />
  </>
)

/**
 * The live frame an output is showing, drawn over that part's render.
 *
 * A fixed SVG grid, not a canvas. A visible, per-frame-updated <canvas> becomes
 * its own compositor layer and Chromium leaks renderer raster memory for it
 * every compositor frame — unbounded, invisible to the JS heap, and badly
 * amplified on integrated GPUs. That cost this project a very long hunt and an
 * 8GB tab; `NodePreview` uses this same fixed-grid approach for the same reason.
 * See the dev guard in `src/dev/animationFilterGuard.ts`.
 *
 * One rect per LED, reused for the lifetime of the part, with only the `fill`
 * attribute mutated as frames arrive. Renderer memory stays bounded while the
 * colours stay live. For the same reason there is no CSS `filter` here: a filter
 * over content that changes every frame is the second leak shape.
 *
 * Painted imperatively from a `previewStore` subscription — this runs at the
 * evaluator's ~60fps and must never re-render React.
 *
 * A plain grid of more than `RASTER_CELLS` LEDs is drawn as one picture behind
 * a mask of LED shapes instead (ledPreviewRaster.ts): a thousand groups cost a
 * frame and a half to restyle each time their colours change.
 */
export default function HardwareLedPreview({
  nodeId,
  port = 'previewFrame',
  ledValues = true,
  cols,
  rows,
  cellFill = 1,
  ring,
  corkscrew,
  positions,
  run,
  style,
  className,
}: {
  nodeId: string
  /** Which published port to paint. Defaults to `previewFrame`, the routed
   *  physical frame an LED output receives. A source node's own thumbnail
   *  passes its output port instead, so the node that makes a frame and the
   *  node that lights it are drawn by one renderer rather than two that agree
   *  only by coincidence. */
  port?: string
  /** Whether the frame holds LED values, as an LED output's does: the numbers
   *  sent to the LEDs, after the output's Gamma. Those are drawn through the
   *  display curve, so the screen emits the light the LEDs would (see
   *  ledDisplay.ts). A source node's thumbnail passes false: its frame holds
   *  the pattern's own colours, which are already screen colours. With the
   *  output's Gamma at 2.2 the two draw the same picture. */
  ledValues?: boolean
  /** The emitter grid. May be coarser than the frame — a source thumbnail
   *  caps its cell count — in which case the frame is sampled down into it. */
  cols: number
  rows: number
  /** Fraction of each cell the emitter covers, centred in it. A 5050 package on
   *  a 10 mm grid covers about half its cell, and that gap is what makes a run
   *  read as discrete LEDs rather than as a bar. */
  cellFill?: number
  /** Draw the LEDs around a circle instead of on a grid, and read the frame
   *  through the ring's own XY mapping. A ring should look like a ring — a row
   *  of cells is a picture of a part the user did not buy. */
  ring?: RingGeometry | null
  /** Draw one physical chain as a front-on helix. Its colours still arrive in
   *  wire order; only the fixed emitter positions change. */
  corkscrew?: CorkscrewGeometry | null
  /** Draw each LED at its own (x, y) on a canvas of `canvasW` x `canvasH`, the
   *  positions a positioned string samples the graph at. Colours still arrive
   *  in wire order. */
  positions?: PositionsGeometry | null
  /** A run the bench drew broken: which real emitter each drawn cell shows and
   *  the slot it occupies, over `span` slots. The removed middle is a slot
   *  range nothing is drawn in, so both ends keep the pitch an unbroken run
   *  would have had and the colours stay the colours of the LEDs they name. */
  run?: { cells: Array<{ index: number; slot: number }>; span: number } | null
  style?: CSSProperties
  className?: string
}) {
  const wrapRef = useRef<SVGSVGElement | null>(null)
  const cellRefs = useRef<Array<SVGElement | null>>([])
  const previousRef = useRef<Uint32Array>(new Uint32Array(0))
  const onScreenRef = useRef(true)
  const imageRefs = useRef<Array<SVGImageElement | null>>([])
  // Ids for the mask and pattern, safe inside `url(#…)`.
  const maskId = `led-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const count = run ? run.cells.length : ring?.ledCount ?? corkscrew?.ledCount ?? positions?.points.length ?? cols * rows

  // A ring's LEDs on the unit-square viewBox, from the geometry the main LED
  // Output pane draws with too (ledPreviewGeometry.ts), so both show the ring
  // the frame was sampled for.
  const ringCells = useMemo(
    () => ring ? ringUnitPoints(ring, 0.5 - (RING_LED_RADIUS * 1.6)) : null,
    [ring],
  )

  // The same front-on corkscrew projection as the main pane. The wire-order
  // refs stay indexed by LED so live colour painting is unchanged.
  const corkscrewCells = useMemo(() => {
    if (!corkscrew) return null
    const points = corkscrewUnitPoints(corkscrew)
    return {
      points,
      // Back emitters first, front emitters last, like a real winding.
      painted: [...points].sort((a, b) => a.depth - b.depth),
    }
  }, [corkscrew])

  // One picture for a large plain grid; shaped outputs and broken runs place
  // each LED themselves and stay one group per LED.
  const raster = !ring && !corkscrew && !positions && !run && count > RASTER_CELLS && canRasterThumbnails()

  const cells = useMemo(
    () => Array.from({ length: raster ? 0 : count }, (_, index) => index),
    [count, raster],
  )

  /*
   * One emitter, as a box within its cell: the centred `cellFill` square every
   * part draws. It was once offset per part, to land on the package in a
   * photograph of real tape — nothing is drawn over a photograph now, so a cell
   * is bare board and centred is where the LED is.
   */
  const lamp = useMemo(() => ({
    x: 0.5 - (cellFill / 2),
    y: 0.5 - (cellFill / 2),
    width: cellFill,
    height: cellFill,
  }), [cellFill])

  useEffect(() => {
    previousRef.current = new Uint32Array(count)
    cellRefs.current.length = count
  }, [count])

  useEffect(() => {
    const svg = wrapRef.current
    if (!svg || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => { onScreenRef.current = entries[entries.length - 1]?.isIntersecting ?? true },
      { rootMargin: '150px' },
    )
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    // The picture of every LED's current colour, shown by each layer's image.
    const showPicture = () => {
      const url = thumbnailUrl(previousRef.current, cols, rows)
      if (url === null) return
      for (const image of imageRefs.current) image?.setAttribute('href', url)
    }
    const paint = (frame: Frame | undefined, scale: number) => {
      if (!onScreenRef.current) return
      // A missing route is a real blackout, not "keep the last good frame".
      // Reset the colour cache as well as the SVG so reconnecting an identical
      // frame is still painted rather than mistaken for an unchanged one.
      if (!frame) {
        previousRef.current.fill(0)
        if (raster) showPicture()
        else for (const cell of cellRefs.current) cell?.setAttribute('fill', 'rgb(0 0 0)')
        return
      }
      const srcH = frame.length
      const srcW = frame[0]?.length ?? 0
      if (!srcW || !srcH) return
      const previous = previousRef.current
      const colourScale = scale ** (1 / LED_DISPLAY_GAMMA)
      let changed = false
      // Proportional, so a grid coarser than the frame samples down instead of
      // showing a corner of it. An LED output's grid always equals its routed
      // frame exactly, which makes this the identity map for that caller.
      for (let index = 0; index < count; index++) {
        // A routed frame is already in the output's physical grid. Rings are a
        // one-row frame in wire order; their SVG positions below turn that row
        // into the configured circle without sampling it again.
        // A broken run names its emitters outright rather than deriving them
        // from a position: the cell after the break is LED 47, not the LED that
        // would sit there if the run had been drawn whole.
        const cell = run?.cells[index]
        const srcY = cell
          ? 0
          : Math.min(srcH - 1, Math.floor(Math.floor(index / cols) * srcH / rows))
        const srcX = cell
          ? Math.min(srcW - 1, cell.index)
          : Math.min(srcW - 1, Math.floor((index % cols) * srcW / cols))
        const pixel = frame[Math.min(srcH - 1, srcY)]?.[Math.min(srcW - 1, srcX)]
        if (!pixel) continue
        // The master brightness scales light. LED values are scaled and then
        // shown through the display curve; screen colours are scaled by the
        // curve's own share of that dimming, so both dim alike.
        const r = ledValues
          ? ledDisplayValue(pixel.r * scale)
          : Math.max(0, Math.min(255, Math.round(pixel.r * colourScale)))
        const g = ledValues
          ? ledDisplayValue(pixel.g * scale)
          : Math.max(0, Math.min(255, Math.round(pixel.g * colourScale)))
        const b = ledValues
          ? ledDisplayValue(pixel.b * scale)
          : Math.max(0, Math.min(255, Math.round(pixel.b * colourScale)))
        const packed = (r << 16) | (g << 8) | b
        if (previous[index] === packed) continue
        previous[index] = packed
        if (raster) changed = true
        else cellRefs.current[index]?.setAttribute('fill', `rgb(${r} ${g} ${b})`)
      }
      if (changed) showPicture()
    }

    // The Board's master brightness is applied here rather than baked into the
    // published frame: one place, so an LED output and the node feeding it are
    // dimmed identically and neither can be dimmed twice.
    const read = (state: ReturnType<typeof usePreviewStore.getState>) => {
      paint(
        state.outputs.get(nodeId)?.[port] as Frame | undefined,
        Math.max(0, Math.min(255, state.brightness)) / 255,
      )
    }
    // A picture is only remade when a colour changes, and unlit is where the
    // colours start: without this first one, an output whose first frame is all
    // black would show no LEDs at all, where a small grid shows them unlit.
    if (raster) showPicture()
    read(usePreviewStore.getState())
    return usePreviewStore.subscribe(read)
  }, [cols, corkscrew, count, ledValues, nodeId, port, positions, raster, ring, rows, run])

  if (raster) {
    // The same shapes `Lamp` draws for one LED, as the holes of a mask: the
    // surround at its own opacity, then the package. Each layer shows the one
    // picture through its own holes.
    const layers = [
      ...EMITTER_GLOW.map((layer) => ({
        x: lamp.x - (lamp.width * (layer.along - 1) / 2),
        y: lamp.y - (lamp.height * (layer.across - 1) / 2),
        width: lamp.width * layer.along,
        height: lamp.height * layer.across,
        rx: lamp.height * layer.across * 0.5,
        opacity: layer.opacity,
      })),
      { ...lamp, rx: Math.min(lamp.width, lamp.height) * 0.22, opacity: 1 },
    ]
    return (
      <svg
        ref={wrapRef}
        className={className}
        style={style}
        viewBox={`0 0 ${cols} ${rows}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          {layers.map((layer, index) => (
            <pattern key={`p${index}`} id={`${maskId}-p${index}`} width="1" height="1" patternUnits="userSpaceOnUse">
              <rect x={layer.x} y={layer.y} width={layer.width} height={layer.height} rx={layer.rx} fill="white" />
            </pattern>
          ))}
          {layers.map((_, index) => (
            <mask key={`m${index}`} id={`${maskId}-m${index}`} maskUnits="userSpaceOnUse" x="0" y="0" width={cols} height={rows}>
              <rect width={cols} height={rows} fill={`url(#${maskId}-p${index})`} />
            </mask>
          ))}
        </defs>
        {layers.map((layer, index) => (
          <image
            key={index}
            ref={(element) => { imageRefs.current[index] = element }}
            width={cols}
            height={rows}
            preserveAspectRatio="none"
            opacity={layer.opacity}
            mask={`url(#${maskId}-m${index})`}
            style={{ imageRendering: 'pixelated' }}
          />
        ))}
      </svg>
    )
  }

  if (positions) {
    // Canvas units are the viewBox, so the string sits over the picture it
    // samples: an LED at (x, y) is drawn at (x, y). The wire joins them in
    // order, behind the emitters.
    const radius = Math.max(0.28, Math.min(0.42, 6 / Math.max(positions.points.length, 1) + 0.2))
    return (
      <svg
        ref={wrapRef}
        className={className}
        style={style}
        viewBox={`0 0 ${positions.canvasW} ${positions.canvasH}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline
          points={positions.points.map(([x, y]) => `${x},${y}`).join(' ')}
          fill="none"
          stroke="#5b4824"
          strokeWidth="0.18"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.8"
        />
        {positions.points.map(([x, y], index) => (
          <g
            key={index}
            ref={(element) => { cellRefs.current[index] = element }}
            fill="rgb(0 0 0)"
          >
            <Lamp x={x - radius} y={y - radius} width={radius * 2} height={radius * 2} />
          </g>
        ))}
      </svg>
    )
  }

  if (ringCells) {
    return (
      <svg
        ref={wrapRef}
        className={className}
        style={style}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {ringCells.map((cell, index) => (
          <g
            key={index}
            ref={(element) => { cellRefs.current[index] = element }}
            fill="rgb(0 0 0)"
          >
            <Lamp
              x={cell.cx - RING_LED_RADIUS}
              y={cell.cy - RING_LED_RADIUS}
              width={RING_LED_RADIUS * 2}
              height={RING_LED_RADIUS * 2}
            />
          </g>
        ))}
      </svg>
    )
  }

  if (corkscrewCells) {
    return (
      <svg
        ref={wrapRef}
        className={className}
        style={style}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline
          points={corkscrewCells.points.map((cell) => `${cell.cx},${cell.cy}`).join(' ')}
          fill="none"
          stroke="#5b4824"
          strokeWidth="0.036"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.8"
        />
        {corkscrewCells.painted.map((cell) => (
          <g
            key={cell.index}
            ref={(element) => { cellRefs.current[cell.index] = element }}
            fill="rgb(0 0 0)"
            opacity={cell.opacity}
          >
            <Lamp
              x={cell.cx - (CORKSCREW_LED_RADIUS_X * cell.scale)}
              y={cell.cy - (CORKSCREW_LED_RADIUS_Y * cell.scale)}
              width={CORKSCREW_LED_RADIUS_X * 2 * cell.scale}
              height={CORKSCREW_LED_RADIUS_Y * 2 * cell.scale}
            />
          </g>
        ))}
      </svg>
    )
  }

  if (run) {
    return (
      <svg
        ref={wrapRef}
        className={className}
        style={style}
        viewBox={`0 0 ${run.span} 1`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {run.cells.map((cell, index) => (
          <g
            key={cell.index}
            ref={(element) => { cellRefs.current[index] = element }}
            fill="rgb(0 0 0)"
          >
            <Lamp x={lamp.x + cell.slot} y={lamp.y} width={lamp.width} height={lamp.height} />
          </g>
        ))}
      </svg>
    )
  }

  return (
    <svg
      ref={wrapRef}
      className={className}
      style={style}
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {cells.map((index) => (
        <g
          key={index}
          ref={(element) => { cellRefs.current[index] = element }}
          fill="rgb(0 0 0)"
        >
          <Lamp
            x={lamp.x + (index % cols)}
            y={lamp.y + Math.floor(index / cols)}
            width={lamp.width}
            height={lamp.height}
          />
        </g>
      ))}
    </svg>
  )
}
