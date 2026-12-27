/*
 * Two Code nodes declaring one file-scope name. Every Global section lands in
 * the same sketch file, so the second declaration does not compile, while the
 * preview gives each node a scope of its own and looks fine. User C++ is never
 * renamed for them, so the build is refused and the card says what to rename.
 */
import { cppCode, enumeratorNames } from '../codegen/cppReachability'
import { reachableFromOutputs } from '../codegen/emitOrder'
import { expandGroups } from '../state/expandGroups'
import type { GroupRegistry } from '../state/evaluator/types'
import type { StudioEdge, StudioNode } from '../state/graphStore'
import { nodeLabel, validationIssueMessage, type GraphDiagnostic } from './graphDiagnostics'

export interface FileScopeName {
  name: string
  /** Set for what C++ lets a file repeat when it is identical (an alias);
   *  null for a definition, which may appear only once. */
  repeatable: string | null
}

const TYPE_HEAD = /^(typedef\s+)?(?:template\s*<[^{}]*>\s*)?(struct|class|union|enum(?:\s+(?:class|struct))?)(?:\s+([A-Za-z_]\w*))?(?:\s+final)?\s*(?::(?!:)[^{}()]*)?$/
const PARAMETER_TYPE = /^(?:(?:const|volatile|struct|unsigned|signed)\s+)*(?:void|bool|char|int|long|short|float|double|unsigned|signed|size_t|byte|auto|u?int\d+_t|CRGB(?:Palette\d+)?|CHSV|TProgmem\w+|String)\b(?!\s*(?:::|\())/
const NAMED_PARAMETER = /^(?:const\s+)?[A-Za-z_][\w:]*(?:<[^<>]*>)?\s*(?:[*&]+\s*[A-Za-z_]\w*|\s+[A-Za-z_]\w*|[*&]+)$/

/** Blank preprocessor lines and whatever sits inside a conditional: an include
 *  guard or a per-board arm may legitimately repeat a definition. */
function withoutPreprocessor(code: string): string {
  let depth = 0
  let continued = false
  return code.split('\n').map((line) => {
    const directive = continued || /^\s*#/.test(line)
    if (!continued && /^\s*#\s*if/.test(line)) depth++
    if (!continued && /^\s*#\s*endif/.test(line)) depth--
    continued = directive && /\\\s*$/.test(line)
    return directive || depth > 0 ? '' : line
  }).join('\n')
}

function closingBrace(code: string, open: number): number {
  for (let depth = 0, i = open; i < code.length; i++) {
    if (code[i] === '{') depth++
    else if (code[i] === '}' && --depth === 0) return i
  }
  return code.length
}

/** The first `(` or `=` outside brackets. */
function firstAt(text: string, wanted: string): number {
  for (let depth = 0, i = 0; i < text.length; i++) {
    if (!depth && text[i] === wanted) return i
    if ('([{'.includes(text[i])) depth++
    else if (')]}'.includes(text[i])) depth--
  }
  return -1
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++
    else if (')]}'.includes(text[i])) depth--
    else if (!depth && text[i] === ',') { parts.push(text.slice(from, i)); from = i + 1 }
  }
  parts.push(text.slice(from))
  return parts
}

/** The names in `a = 1, *b, c[4]`; `typed` requires a type before the first. */
function declaratorNames(list: string, typed: boolean): string[] {
  let text = list
  for (let before = ''; before !== text;) { before = text; text = text.replace(/<[^<>;=()]*>/g, ' ') }
  return splitTopLevel(text).flatMap((part, index) => {
    const head = part.split(/[=[({]/)[0].trim()
    const name = head.match(/([A-Za-z_][\w:]*)$/)?.[1]
    return name && (!typed || index > 0 || head.length > name.length) ? [name] : []
  })
}

/** What one `;`-terminated file-scope statement defines. */
function statementNames(statement: string): FileScopeName[] {
  const text = statement.trim()
  const defines = (names: string[]) => names.map((name) => ({ name, repeatable: null }))
  // Declarations of something defined elsewhere, and forms that add no name.
  if (!text || /^(?:extern|static_assert|friend|template|using\s+(?!\w+\s*=))\b/.test(text)) return []
  if (/^(?:struct|class|union|enum(?:\s+(?:class|struct))?)\s+\w+(?:\s*:\s*[\w:]+)?$/.test(text)) return []
  const signature = text.replace(/\s+/g, ' ')
  const alias = text.match(/^using\s+(\w+)\s*=/)
  if (alias) return [{ name: alias[1], repeatable: signature }]
  const pointer = text.match(/\(\s*(?:\*\s*)+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?\)\s*\(/)?.[1]
  if (/^typedef\b/.test(text)) {
    const name = pointer ?? text.split('[')[0].match(/([A-Za-z_]\w*)\s*$/)?.[1]
    return name ? [{ name, repeatable: signature }] : []
  }
  const open = firstAt(text, '(')
  const assigned = firstAt(text, '=')
  if (open >= 0 && (assigned < 0 || open < assigned)) {
    if (pointer) return defines([pointer])
    // `void helper(uint8_t v);` is a prototype; `CEveryNMillis tick(20);` is a
    // variable.
    const args = text.slice(open + 1, text.lastIndexOf(')')).trim()
    const first = splitTopLevel(args)[0].trim()
    if (!args || PARAMETER_TYPE.test(first) || NAMED_PARAMETER.test(first)) return []
  }
  return defines(declaratorNames(text, true))
}

function scan(code: string, prefix: string, found: FileScopeName[]): void {
  const add = (name: string) => found.push({ name: prefix + name, repeatable: null })
  const statement = (text: string) => {
    for (const entry of statementNames(text)) found.push({ ...entry, name: prefix + entry.name })
  }
  let start = 0
  let depth = 0
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth) continue
    else if (ch === ';') { statement(code.slice(start, i)); start = i + 1 }
    else if (ch === '{') {
      const end = closingBrace(code, i)
      const head = code.slice(start, i).trim()
      const space = head.match(/^(?:inline\s+)?namespace(?:\s+([\w:]+))?$/)
      const type = head.match(TYPE_HEAD)
      // FastLED's palette macro reads as a function; what it defines is the
      // table named in its argument.
      const gradient = head.match(/\b(?:DEFINE|DECLARE)_GRADIENT_PALETTE\s*\(\s*(\w+)\s*\)$/)
      const signature = head.replace(/\s*(?:\b(?:const|noexcept|override)\b\s*)+$/, '')
      if (space || /^extern$/.test(head)) {
        scan(code.slice(i + 1, end), space?.[1] ? `${prefix}${space[1]}::` : prefix, found)
        start = end + 1
      } else if (type) {
        const [, typedef, kind, name] = type
        if (name) add(name)
        if (kind === 'enum') for (const value of enumeratorNames(code.slice(i, end + 1))) add(value)
        // Instances declared after the body, or a typedef's own name.
        let semi = code.indexOf(';', end + 1)
        if (semi < 0) semi = code.length
        for (const instance of declaratorNames(code.slice(end + 1, semi), false)) {
          if (!typedef || instance !== name) add(instance)
        }
        start = semi + 1
        i = semi
        continue
      } else if (gradient) {
        add(gradient[1])
        start = end + 1
      } else if (signature.endsWith(')') && firstAt(signature, '=') < 0) {
        const name = signature.slice(0, firstAt(signature, '(')).match(/[\w&*>\]]\s*[\s&*]\s*([A-Za-z_]\w*(?:::\w+)*)\s*$/)?.[1]
        if (name && name !== 'operator') add(name)
        start = end + 1
      }
      // Otherwise the braces initialise a variable and the statement goes on.
      i = end
    }
  }
  statement(code.slice(start))
}

/** The file-scope names a Global section defines. */
export function codeGlobalNames(globalCode: string): FileScopeName[] {
  const found: FileScopeName[] = []
  scan(withoutPreprocessor(cppCode(globalCode)), '', found)
  return found
}

interface Section {
  /** How the card names the node. */
  label: string
  /** The node on the root canvas the card selects. */
  nodeId: string
  names: FileScopeName[]
}

/** The Global sections one graph contributes to the sketch. */
function sections(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry, sink: string,
  describe: (node: StudioNode) => Pick<Section, 'label' | 'nodeId'>,
): Section[] {
  const flat = expandGroups(nodes, edges, groups)
  return reachableFromOutputs(flat.nodes, flat.edges, sink)
    .filter((node) => node.data.nodeType === 'Code')
    .map((node) => ({ ...describe(node), names: codeGlobalNames(String(node.data.properties.globalCode ?? '')) }))
}

function conflicts(sketch: Section[]): GraphDiagnostic[] {
  const uses = new Map<string, { section: Section; repeatable: string | null }[]>()
  for (const section of sketch) {
    const own = new Map(section.names.map((entry) => [entry.name, entry.repeatable]))
    for (const [name, repeatable] of own) uses.set(name, [...(uses.get(name) ?? []), { section, repeatable }])
  }
  return [...uses].flatMap(([name, list]): GraphDiagnostic[] => {
    if (list.length < 2) return []
    if (list[0].repeatable !== null && list.every((use) => use.repeatable === list[0].repeatable)) return []
    const labels = list.map((use) => use.section.label)
    return [{
      id: `code-global-${name}`, severity: 'error', category: 'expression',
      title: `Two Code nodes declare ${name}`,
      message: `${name} is declared in the Global section of ${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}. `
        + 'The sketch puts every Global section in one file, where a name can be declared only once. The preview keeps them apart, so it still looks right.',
      fix: `Rename ${name} in one of them, in its Global section and wherever its code uses it.`,
      nodeIds: [...new Set(list.map((use) => use.section.nodeId))], nodeLabel: labels[0],
    }]
  })
}

/** The root graph's Code nodes, plus those of each wired collection's patterns:
 *  one engine's sketch holds them all. */
export function codeGlobalValidationIssues(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): GraphDiagnostic[] {
  const root = sections(nodes, edges, groups, 'MatrixOutput', (node) => ({
    label: nodeLabel(node),
    // A node inside a group is found through the Group node that holds it.
    nodeId: nodes.find((entry) => node.id === entry.id || node.id.startsWith(`${entry.id}__`))?.id ?? node.id,
  }))
  const collections = nodes.filter((node) => node.data.nodeType === 'PatternCollection'
    && edges.some((edge) => edge.source === node.id))
  const sketches = collections.map((collection) => {
    const ids = collection.data.properties.patternIds
    const patterns = (Array.isArray(ids) ? ids : []).flatMap((id, index) => {
      const group = typeof id === 'string' ? groups[id] : undefined
      // A pattern with no Group Output is compiled as a blank frame.
      if (!group?.nodes.some((node) => node.data.nodeType === 'GroupOutput')) return []
      return sections(group.nodes, group.edges, groups, 'GroupOutput', (node) => ({
        label: `${nodeLabel(node)} (pattern ${index + 1} in ${nodeLabel(collection)})`,
        nodeId: collection.id,
      }))
    })
    return [...root, ...patterns]
  })
  const issues = (sketches.length ? sketches : [root]).flatMap(conflicts)
  return [...new Map(issues.map((issue) => [issue.id, issue])).values()]
}

export function findCodeGlobalErrors(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): string[] {
  return codeGlobalValidationIssues(nodes, edges, groups).map(validationIssueMessage)
}
