// Writes docs/reference/hardware-catalogue.md: every board, LED chipset and
// hardware part the app offers, by category, plus the parts published to the
// online parts library.
//
//   node scripts/run-ts.mjs scripts/docs/hardware-catalogue.ts [--offline]
//
// Bundled data comes from the app's own tables (BOARD_PROFILES,
// CHIPSET_OPTIONS, the generated part catalogue and its category tree), so the
// document cannot drift from the app. The library section is read from the
// live signed index; `--offline` skips that fetch and says so in the document.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BOARD_PROFILE_FAMILIES, boardProfilesForFamily } from '../../src/build/boards/boardProfiles'
import { PART_CATALOGUE_DATA } from '../../src/build/generated/partCatalogueData'
import { PART_CATEGORIES_DATA } from '../../src/build/generated/partCategoriesData'
import { PARTS_BASE_URL } from '../../src/build/parts/remote/trustedKeys'
import { CHIPSET_OPTIONS } from '../../src/state/output/chipsetOptions'

const args = process.argv.slice(2)

interface Listed {
  label: string
  manufacturer?: string
  partTypes: readonly string[]
  categories: readonly string[]
  summary?: string
  verification?: string
}

interface Category { id: string; label: string; order: number; parent?: string | null }

const cell = (text: string | undefined) => (text ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
const maker = (name: string | undefined) => (!name || name.toLowerCase() === 'generic' ? 'Generic' : name)

function categoryPath(categories: readonly Category[], id: string): string[] {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const path: string[] = []
  for (let at = byId.get(id); at; at = at.parent ? byId.get(at.parent) : undefined) path.unshift(at.label)
  return path
}

/** Categories in tree order: each root by `order`, then its descendants. */
function orderedCategories(categories: readonly Category[]): Category[] {
  const children = (parent: string | null) => categories
    .filter((category) => (category.parent ?? null) === parent)
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
  const walk = (parent: string | null): Category[] => children(parent).flatMap((category) => [category, ...walk(category.id)])
  return walk(null)
}

function partTables(parts: readonly Listed[], categories: readonly Category[]): string[] {
  const lines: string[] = []
  const placed = new Set<Listed>()
  for (const category of orderedCategories(categories)) {
    const here = parts.filter((part) => part.categories[0] === category.id)
      .sort((a, b) => a.label.localeCompare(b.label))
    if (!here.length) continue
    here.forEach((part) => placed.add(part))
    lines.push(`### ${categoryPath(categories, category.id).join(' › ')}`, '')
    lines.push('| Part | Maker | Node | Summary | Checked |', '| --- | --- | --- | --- | --- |')
    for (const part of here) {
      lines.push(`| ${cell(part.label)} | ${cell(maker(part.manufacturer))} | ${part.partTypes.map((type) => `\`${type}\``).join(', ')} | ${cell(part.summary)} | ${cell(part.verification)} |`)
    }
    lines.push('')
  }
  const loose = parts.filter((part) => !placed.has(part))
  if (loose.length) throw new Error(`parts in no known category: ${loose.map((part) => part.label).join(', ')}`)
  return lines
}

async function libraryParts(): Promise<{ parts: Listed[]; categories: Category[]; generatedAt: string } | null> {
  if (args.includes('--offline') || !PARTS_BASE_URL) return null
  const response = await fetch(new URL('index.json', PARTS_BASE_URL))
  if (!response.ok) throw new Error(`parts index: HTTP ${response.status}`)
  const payload = JSON.parse((await response.json()).payload)
  return {
    generatedAt: String(payload.generatedAt),
    categories: payload.categories,
    parts: payload.parts.map((part: Record<string, unknown>) => ({
      label: `${part.label} (revision ${part.revision})`,
      manufacturer: part.manufacturer as string | undefined,
      partTypes: part.partTypes as string[],
      categories: part.categories as string[],
      summary: `\`${part.partId}\``,
      verification: part.verification as string,
    })),
  }
}

const bundled: Listed[] = Object.values(PART_CATALOGUE_DATA).map((part) => ({
  label: part.label,
  manufacturer: part.manufacturer,
  partTypes: part.partTypes,
  categories: part.categories,
  summary: part.copy?.summary,
  verification: part.verification,
}))

const boardCount = BOARD_PROFILE_FAMILIES.reduce((sum, family) => sum + boardProfilesForFamily(family.id).length, 0)
const library = await libraryParts()

const out: string[] = [
  '# Hardware catalogue',
  '',
  '<!-- GENERATED FILE: node scripts/run-ts.mjs scripts/docs/hardware-catalogue.ts. Do not edit by hand. -->',
  '',
  'Every board, LED chipset and hardware part Design Studio offers, by category.',
  'Being listed here is not a support promise: the',
  '[support matrix](../release/beta-support-matrix.md) says what is supported and',
  'what is experimental, and the [bench backlog](../plans/bench-backlog.md) says',
  'what has run on real hardware.',
  '',
  `- **Boards:** ${boardCount} exact board profiles in ${BOARD_PROFILE_FAMILIES.length} families.`,
  `- **LED chipsets:** ${CHIPSET_OPTIONS.length}.`,
  `- **Parts bundled with the app:** ${bundled.length}.`,
  library
    ? `- **Parts in the online library:** ${library.parts.length} (index of ${library.generatedAt.slice(0, 10)}).`
    : '- **Parts in the online library:** not read (generated offline).',
  '',
  '"Checked" is the part\'s verification level: `reviewed` means a person checked',
  'the facts and the picture against their sources; `bench` means a recorded',
  'bench run.',
  '',
  '## Boards',
  '',
  '"Picture" says what the Build Diagram draws: the board\'s own render with',
  'wires on measured pads, or the generic schematic.',
  '',
]
for (const family of BOARD_PROFILE_FAMILIES) {
  const boards = boardProfilesForFamily(family.id).sort((a, b) => a.label.localeCompare(b.label))
  out.push(`### ${family.label}`, '', '| Board | Maker | Processor | Picture | Pin map |', '| --- | --- | --- | --- | --- |')
  for (const board of boards) {
    out.push(`| ${cell(board.label)} | ${cell(board.manufacturer)} | ${cell(board.processor)} | ${board.render ? 'Render' : 'Schematic'} | ${cell(board.confidence)} |`)
  }
  out.push('')
}
out.push('## LED chipsets', '', 'The chipsets an LED output can be set to. A bundled LED product (below) sets',
  'its own chipset; any other strip, ring or matrix of a listed chipset works as',
  'a plain LED output.', '', CHIPSET_OPTIONS.map((chipset) => `\`${chipset}\``).join(', '), '')
out.push('## Parts bundled with the app', '', ...partTables(bundled, PART_CATEGORIES_DATA as readonly Category[]))
out.push('## Parts in the online library', '',
  'Downloaded from the Hardware shelf search under **Online parts library**,',
  'in version 1.0.5 and later. See [parts publishing](../release/parts-publishing.md).', '')
if (!library) out.push('Not read: this file was generated offline.', '')
else if (!library.parts.length) out.push('None published yet.', '')
else out.push(...partTables(library.parts, library.categories))

const target = resolve('docs/reference/hardware-catalogue.md')
writeFileSync(target, `${out.join('\n').replace(/\n+$/, '')}\n`, 'utf8')
console.log(`Wrote ${target}: ${boardCount} boards, ${CHIPSET_OPTIONS.length} chipsets, ${bundled.length} bundled parts, ${library ? library.parts.length : 'no'} library parts`)
