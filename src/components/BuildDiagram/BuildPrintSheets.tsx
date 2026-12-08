import type { ReactNode } from 'react'
import { boardDataProvenance, type PhysicalBoardProfile } from '../../build/boards/boardProfiles'
import type { BuildBomRow, BuildConnectionRow } from '../../build/buildExports'
import type { ElectricalPlanSummary } from '../../build/power/electricalPlan'
import { POWER_PATH_KINDS, type HardwareManifestItem } from '../../build/hardwareManifest'
import PhysicalAssemblyDiagram from './PhysicalAssemblyDiagram'
import { SIGNAL_ROLE_COLORS, type PhysicalDiagramConnection } from './signalPresentation'
import { batteryBand, powerZoneBands } from './physicalDiagramLayout'
import type { BuildSectionLayers } from './diagramSections'
import { BUILD_SAFETY_MESSAGE, BUILD_SAFETY_PRINT_LINE, BUILD_SAFETY_TITLE } from './buildSafety'
import { signalPrintPages } from './signalPrintPages'
import styles from './BuildDiagramWorkspace.module.css'

/**
 * Print / PDF document.
 *
 * The screen sheet is one tall scrolling canvas — printing it directly gave a
 * portrait page clipped at 1120px wide with the PSU zones sliced across page
 * breaks. The printed reference is instead composed as fixed landscape pages,
 * each holding one thing that has to be read as a whole: the signal wiring, one
 * PSU zone, then the tables a builder ticks off. Every page scales its drawing
 * to the page box, so nothing is ever cut in half. A build with more LED
 * outputs than one page reads at splits its signal wiring over several pages
 * (`signalPrintPages`), cut between output cards.
 */

const WIRING_LAYERS: BuildSectionLayers = { signalWires: true, levelShifter: true, powerDistribution: false }
const POWER_LAYERS: BuildSectionLayers = { signalWires: false, levelShifter: false, powerDistribution: true }

export interface BuildPrintSheetsProps {
  boardProfile: PhysicalBoardProfile
  /** Hardware in the chosen export scope. */
  items: HardwareManifestItem[]
  /** Electrical plan for exactly those items. */
  plan: ElectricalPlanSummary
  connections: PhysicalDiagramConnection[]
  connectionRows: BuildConnectionRow[]
  bomRows: BuildBomRow[]
  projectName?: string
  targetLabel: string
  exportScope: 'current-view' | 'complete-build'
  exportScopeLabel: string
  status: string
  readiness: Array<{ label: string; value: string }>
  powerSummary: Array<{ label: string; value: string }>
  printedAt?: Date
}

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10)
}

function WireSwatch({ className, color }: { className?: string; color?: string }) {
  return (
    <svg className={styles.printSwatch} viewBox="0 0 28 8" aria-hidden="true">
      <line x1="1" y1="4" x2="27" y2="4" className={className ?? styles.signalWire} style={color ? { stroke: color } : undefined} />
    </svg>
  )
}

/**
 * The on-sheet legend only names +5V / GND / SIGNAL, but the drawing also uses a
 * distinct colour per microphone signal and per control module, and those are
 * hover-only on screen. On paper there is nothing to hover, so each page names
 * every colour it can actually draw.
 */
function PrintLegend({ entries, note }: { entries: Array<{ className?: string; color?: string; label: string }>; note: string }) {
  return (
    <div className={styles.printLegend}>
      {entries.map((entry) => (
        <span key={entry.label}><WireSwatch className={entry.className} color={entry.color} /> {entry.label}</span>
      ))}
      <span className={styles.printLegendNote}>{note}</span>
    </div>
  )
}

function PrintPage({
  title,
  subtitle,
  footer,
  flow = false,
  children,
}: {
  title: string
  subtitle?: string
  footer: string
  /** Table pages run over as many pages as they need; drawing pages are one page each. */
  flow?: boolean
  children: ReactNode
}) {
  return (
    <section className={`${styles.printPage} ${flow ? styles.printPageFlow : ''}`}>
      <header className={styles.printPageHeader}>
        <strong>{title}</strong>
        {subtitle && <span>{subtitle}</span>}
      </header>
      <div className={styles.printPageBody}>{children}</div>
      {/* Pages get separated, so each carries the warning, not just the cover. */}
      <footer className={styles.printPageFooter}>
        <span className={styles.printSafetyLine}>{BUILD_SAFETY_PRINT_LINE}</span>
        <span>{footer}</span>
      </footer>
    </section>
  )
}

export default function BuildPrintSheets({
  boardProfile,
  items,
  plan,
  connections,
  connectionRows,
  bomRows,
  projectName,
  targetLabel,
  exportScope,
  exportScopeLabel,
  status,
  readiness,
  powerSummary,
  printedAt,
}: BuildPrintSheetsProps) {
  const outputs = items.filter((item) => item.kind === 'matrix-output')
  const powerItems = items.filter((item) => item.kind === 'matrix-output' || POWER_PATH_KINDS.has(item.kind))
  const hasMicrophone = items.some((item) => item.kind === 'mic-input')
  const hasControls = items.some((item) => item.kind === 'line-input' || item.kind === 'rtc-input' || item.kind === 'sd-card' || item.kind === 'button-input' || item.kind === 'touch-button-input' || item.kind === 'pot-input' || item.kind === 'encoder-input')
  const battery = batteryBand(powerItems, plan, POWER_LAYERS)
  const bands = outputs.length > 0 ? powerZoneBands(powerItems, plan, POWER_LAYERS) : []
  const signalPages = signalPrintPages(boardProfile, items, plan, WIRING_LAYERS)
  const signalPageLabel = (index: number) => signalPages.length > 1 ? ` (${index + 1} of ${signalPages.length})` : ''
  const signalPageOutputs = (index: number) => {
    const range = signalPages[index].outputs
    return signalPages.length > 1 && range
      ? ` · LED outputs ${range.first === range.last ? range.first : `${range.first}-${range.last}`}`
      : ''
  }
  const footer = [
    projectName ? `Project ${projectName}` : 'Design Studio for FastLED',
    boardProfile.label,
    status,
    plan.ruleSetVersion,
    formatDate(printedAt ?? new Date()),
  ].join(' · ')

  return (
    <div className={styles.printDocument} data-build-print-document="true">
      <PrintPage title="Build reference" subtitle={exportScopeLabel} footer={footer}>
        <div className={styles.printSummary}>
          <div>
            <h1 className={styles.printTitle}>{projectName ?? 'Design Studio for FastLED build'}</h1>
            <dl className={styles.printFacts}>
              <div><dt>Controller</dt><dd>{boardProfile.label}</dd></div>
              <div><dt>Upload target</dt><dd>{targetLabel}</dd></div>
              <div><dt>Board data</dt><dd>{boardDataProvenance(boardProfile)}</dd></div>
              <div><dt>Status</dt><dd>{status}</dd></div>
              <div><dt>Rule set</dt><dd>{plan.ruleSetVersion}</dd></div>
              <div><dt>Scope</dt><dd>{exportScopeLabel}</dd></div>
            </dl>
            <h2 className={styles.printHeading}>Readiness</h2>
            <dl className={styles.printFacts}>
              {readiness.map((entry) => (
                <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className={styles.printHeading}>Power</h2>
            {powerSummary.length === 0
              ? <p className={styles.printNote}>No supported 5 V LED output needs an external supply.</p>
              : <dl className={styles.printFacts}>
                {powerSummary.map((entry) => (
                  <div key={entry.label}><dt>{entry.label}</dt><dd>{entry.value}</dd></div>
                ))}
              </dl>}
            <h2 className={styles.printHeading}>Sheets</h2>
            <ol className={styles.printContents}>
              {signalPages.map((_, index) => (
                <li key={`signal-${index}`}>Signal wiring{signalPageLabel(index)} — {index === 0 ? 'controller, level shifting and every data / control run' : `continued${signalPageOutputs(index)}`}</li>
              ))}
              {battery && <li>Power — battery pack, protection, balancing, charging and fused +BATT bus</li>}
              {bands.map((band, index) => (
                <li key={band.supplyId}>Power — PSU zone {index + 1} of {bands.length}, {band.feedCount} fused feed{band.feedCount === 1 ? '' : 's'}</li>
              ))}
              <li>Connection schedule — {connectionRows.length} runs</li>
              <li>Parts list — {bomRows.length} lines</li>
            </ol>
            <p className={styles.printNote}>
              Check every rating against the parts you actually buy before applying power. Grounds are one common net;
              keep separate PSU +5 V zones isolated from each other.
            </p>
          </div>
        </div>
        <section className={styles.printSafety} aria-label="Safety">
          <h2 className={styles.printHeading}>{BUILD_SAFETY_TITLE}</h2>
          {BUILD_SAFETY_MESSAGE.split('\n\n').map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </section>
      </PrintPage>

      {signalPages.map((page, pageIndex) => (
        <PrintPage
          key={`signal-${pageIndex}`}
          title={`Signal wiring${signalPageLabel(pageIndex)}`}
          subtitle={`${boardProfile.label} · ${connections.length} GPIO route${connections.length === 1 ? '' : 's'}${signalPageOutputs(pageIndex)}`}
          footer={footer}
        >
          <div className={styles.printDiagram}>
            <PhysicalAssemblyDiagram
              boardProfile={boardProfile}
              items={items}
              plan={plan}
              connections={connections}
              layers={WIRING_LAYERS}
              crop={signalPages.length > 1 ? page.crop : undefined}
              exportScope={exportScope}
              selectedItemId="controller"
              onSelectItem={() => undefined}
            />
          </div>
          <PrintLegend
            entries={[
              { className: styles.signalWire, label: 'LED data' },
              { className: styles.logicPowerWire, label: 'USB controller power' },
              /*
                Straight from the table the diagram strokes these wires with,
                rather than from a second set of CSS classes holding the same
                three hex values. The microphone draws as an ordinary control
                module now, so the copy would have gone stale silently — the
                legend would still print, in colours nothing on the sheet used.
              */
              ...(hasMicrophone ? [
                { color: SIGNAL_ROLE_COLORS.bclk, label: 'Mic BCLK' },
                { color: SIGNAL_ROLE_COLORS.ws, label: 'Mic WS' },
                { color: SIGNAL_ROLE_COLORS.dout, label: 'Mic DOUT' },
              ] : []),
              ...(hasControls ? [
                { className: styles.controlWireA, label: 'Control module 1' },
                { className: styles.controlWireB, label: 'Control module 2' },
                { className: styles.controlWireC, label: 'Control module 3' },
              ] : []),
            ]}
            note={`GND / +5V / 3V3 are shared nets drawn as symbols — bond every GND together. Power feeds are on the power sheet.${signalPages.length > 1 ? ' A run leaving the top or bottom edge continues on the neighbouring signal page.' : ''}`}
          />
        </PrintPage>
      ))}

      {battery && (
        <PrintPage
          title="Power — battery"
          subtitle={`${plan.battery?.pack.series}S${plan.battery?.pack.parallel}P · ${plan.battery?.window.minV}-${plan.battery?.window.ceilingV} V source window`}
          footer={footer}
        >
          <div className={styles.printDiagram}>
            <PhysicalAssemblyDiagram
              boardProfile={boardProfile}
              items={powerItems}
              plan={plan}
              connections={[]}
              layers={POWER_LAYERS}
              crop={battery}
              exportScope={exportScope}
              selectedItemId=""
              onSelectItem={() => undefined}
            />
          </div>
          <PrintLegend
            entries={[
              { className: styles.mainPowerWire, label: 'Battery positive / +BATT' },
              { className: styles.mainGroundWire, label: 'B− or protected P−' },
              { className: styles.batterySenseWire, label: 'Cell sense / balance lead' },
            ]}
            note="Nothing except the protection board and B0 sense lead connects to B−. P− is the one system 0 V net."
          />
        </PrintPage>
      )}

      {bands.map((band, index) => (
        <PrintPage
          key={band.supplyId}
          title={`Power — PSU zone ${index + 1} of ${bands.length}`}
          subtitle={`${band.feedCount} fused feed${band.feedCount === 1 ? '' : 's'} · capacitor at every injection point`}
          footer={footer}
        >
          <div className={styles.printDiagram}>
            <PhysicalAssemblyDiagram
              boardProfile={boardProfile}
              items={powerItems}
              plan={plan}
              connections={[]}
              layers={POWER_LAYERS}
              crop={band}
              exportScope={exportScope}
              selectedItemId=""
              onSelectItem={() => undefined}
            />
          </div>
          <PrintLegend
            entries={[
              { className: styles.powerWire, label: 'Fused +5 V feed' },
              { className: styles.groundWire, label: 'Ground return' },
            ]}
            note={bands.length > 1
              ? 'Keep the +5 V of each PSU zone isolated; every zone ground is bonded to the common ground, which is the wire leaving the top or bottom of this sheet.'
              : 'Every ground on this sheet is the one common net shared with the controller and level shifter.'}
          />
        </PrintPage>
      ))}

      <PrintPage title="Connection schedule" subtitle={`${connectionRows.length} runs`} footer={footer} flow>
        <table className={styles.printTable}>
          <thead>
            <tr><th>From</th><th>Terminal</th><th>To</th><th>Terminal</th><th>Purpose</th><th aria-label="Done" /></tr>
          </thead>
          <tbody>
            {connectionRows.map((row, index) => (
              <tr key={`${row.from}-${row.fromTerminal}-${row.to}-${row.toTerminal}-${index}`}>
                <td>{row.from}</td>
                <td>{row.fromTerminal}</td>
                <td>{row.to}</td>
                <td>{row.toTerminal}</td>
                <td>{row.purpose}</td>
                <td className={styles.printTick} />
              </tr>
            ))}
          </tbody>
        </table>
      </PrintPage>

      <PrintPage title="Parts list" subtitle={`${bomRows.length} lines`} footer={footer} flow>
        <table className={styles.printTable}>
          <thead>
            <tr><th>Qty</th><th>Item</th><th>Specification</th><th>Source</th><th aria-label="Have" /></tr>
          </thead>
          <tbody>
            {bomRows.map((row, index) => (
              <tr key={`${row.item}-${index}`}>
                <td>{row.quantity}</td>
                <td>{row.item}</td>
                <td>{row.specification}</td>
                <td>{row.status}</td>
                <td className={styles.printTick} />
              </tr>
            ))}
          </tbody>
        </table>
      </PrintPage>
    </div>
  )
}
