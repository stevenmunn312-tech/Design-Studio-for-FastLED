import { useMemo, useRef, useState } from 'react'
import { useGraphStore } from '../../../state/graphStore'
import { useUiStore } from '../../../state/uiStore'
import { asCustomFont, CUSTOM_FONT_LIMITS, CUSTOM_FONT_PROPERTY } from '../../../nodes/shared/customFont'
import {
  FONT_IMPORT_MAX_BYTES, glyphSheetText, missingClockGlyphs, parseBdfFont, parseGlyphSheet, type FontImportResult,
} from '../../../nodes/shared/fontImport'
import { TEXT_FONTS } from '../../../nodes/shared/font'
import imageStyles from './ImageNodeBody.module.css'
import styles from './TextFontNodeBody.module.css'
import { dropZoneButtonProps } from './dropZoneKeys'

// Shown on Text and Clock Display while Font is set to the imported font
// (StudioNode gates it). The glyphs live in `properties.customFont`: read
// here, in the preview and in the generator only through `asCustomFont`, and
// left out of the generic property rows. A font comes in as a BDF file, or
// as a glyph sheet typed or pasted into the box, which also opens on the
// current font so a glyph can be redrawn.

/** What the sheet box opens with when the node has no font yet. */
const STARTER_SHEET = glyphSheetText(TEXT_FONTS['5x8'], ['A', 'b', '1'])

export default function TextFontNodeBody({ nodeId }: { nodeId: string }) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [sheet, setSheet] = useState<string | null>(null)
  const [sheetError, setSheetError] = useState('')
  const updateNodeProperty = useGraphStore((s) => s.updateNodeProperty)
  const setStatus = useUiStore((s) => s.setStatus)
  const rawFont = useGraphStore((s) => {
    const node = s.nodes.find((n) => n.id === nodeId)
    const props = node?.data.properties as Record<string, unknown> | undefined
    return props?.[CUSTOM_FONT_PROPERTY]
  })
  const font = useMemo(() => asCustomFont(rawFont), [rawFont])
  const isClock = useGraphStore((s) => s.nodes.find((n) => n.id === nodeId)?.data.nodeType === 'ClockDisplay')

  function store(result: FontImportResult) {
    updateNodeProperty(nodeId, CUSTOM_FONT_PROPERTY, result.font)
    const { name, w, h, glyphs } = result.font
    const summary = `Imported ${name}: ${w}×${h}, ${Object.keys(glyphs).length} glyphs`
    const missing = isClock ? missingClockGlyphs(result.font) : []
    const notes = [...result.warnings, ...(missing.length > 0 ? [`no glyph for ${missing.join(' ')}, so the clock leaves gaps`] : [])]
    setStatus(notes.length > 0 ? `${summary}. Note: ${notes.join('; ')}` : summary, 'success')
  }

  async function handleFile(file: File) {
    if (!/\.bdf$/i.test(file.name)) {
      setStatus('Font must be a .bdf file. Other bitmap fonts convert to BDF with a font editor such as FontForge', 'error')
      return
    }
    if (file.size > FONT_IMPORT_MAX_BYTES) {
      setStatus('That font file is too large to import', 'error')
      return
    }
    setLoading(true)
    try {
      store(parseBdfFont(await file.text(), file.name.replace(/\.bdf$/i, '')))
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not read the font', 'error')
    } finally {
      setLoading(false)
    }
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault(); event.stopPropagation()
    const file = event.dataTransfer.files[0]
    if (file) void handleFile(file)
  }

  function importSheet() {
    if (sheet === null) return
    try {
      store(parseGlyphSheet(sheet, font?.name ?? 'Glyph sheet'))
      setSheet(null)
      setSheetError('')
    } catch (error) {
      setSheetError(error instanceof Error ? error.message : 'Could not read the glyph sheet')
    }
  }

  const openSheet = () => { setSheet(font ? glyphSheetText(font) : STARTER_SHEET); setSheetError('') }

  return (
    <div className={`nodrag ${imageStyles.wrap}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".bdf"
        style={{ display: 'none' }}
        onChange={(event) => {
          if (event.target.files?.[0]) void handleFile(event.target.files[0])
          event.target.value = ''
        }}
      />
      {font ? (
        <div className={imageStyles.meta}>
          <span className={imageStyles.dims} title={font.name}>{font.name} · {font.w}×{font.h}</span>
          <button className={`nodrag ${imageStyles.replaceBtn}`} onClick={() => fileInputRef.current?.click()} title="Replace with another BDF file">Replace</button>
          <button className={`nodrag ${imageStyles.clearBtn}`} onClick={() => updateNodeProperty(nodeId, CUSTOM_FONT_PROPERTY, undefined)} title="Remove" aria-label="Remove the imported font">✕</button>
        </div>
      ) : (
        <div
          className={`nodrag ${imageStyles.dropZone}`}
          onDrop={handleDrop}
          onDragOver={(event) => event.preventDefault()}
          onClick={() => !loading && fileInputRef.current?.click()}
          {...dropZoneButtonProps}
        >
          <span className={imageStyles.dropIcon}>[ {loading ? '...' : 'Aa'} ]</span>
          <span>{loading ? 'Reading…' : 'Drop a .bdf bitmap font'}</span>
        </div>
      )}
      {sheet === null ? (
        <button className={`nodrag ${imageStyles.replaceBtn}`} onClick={openSheet}>
          {font ? 'Edit glyphs' : 'Type or paste glyphs'}
        </button>
      ) : (
        <>
          <textarea
            className={`nodrag nowheel ${styles.sheet}`}
            value={sheet}
            spellCheck={false}
            aria-label="Glyph sheet"
            aria-invalid={sheetError !== ''}
            onChange={(event) => setSheet(event.target.value)}
          />
          <p className={styles.hint}>
            One glyph per block, a blank line between blocks. First line: the character (or <code>space</code>).
            Then its rows, <code>#</code> lit and <code>.</code> dark. Up to {CUSTOM_FONT_LIMITS.maxW}×{CUSTOM_FONT_LIMITS.maxH}.
          </p>
          {sheetError && <p className={styles.error} role="alert">{sheetError}</p>}
          <div className={imageStyles.meta}>
            <button className={`nodrag ${imageStyles.replaceBtn}`} onClick={importSheet}>Use these glyphs</button>
            <button className={`nodrag ${imageStyles.replaceBtn}`} onClick={() => { setSheet(null); setSheetError('') }}>Cancel</button>
          </div>
        </>
      )}
    </div>
  )
}
