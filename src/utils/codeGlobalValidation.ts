/*
 * Two Code nodes declaring one file-scope name. Every Global section lands in
 * the same sketch file, so the second declaration does not compile, while the
 * preview gives each node a scope of its own and looks fine. User C++ is never
 * renamed for them, so the build is refused and the card says what to rename.
 * Only what the sketch will hold counts: functions with different parameters
 * are overloads, and a name the cleanup passes remove is declared nowhere.
 */
import { collectionPatternIds, patternSetSources, unbuiltCollectionIds } from '../state/patterns/patternSets'
import { finishCpp } from '../codegen/cppCleanup'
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
  /** Set for a function definition: what tells its overloads apart. */
  parameters?: string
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

const QUALIFIER = /^(?:const|volatile|struct|class|union|enum)$/
const TYPE_WORD = /^(?:const|volatile|struct|class|union|enum|void|bool|char|int|long|short|float|double|unsigned|signed|auto)$/

/** A parameter list reduced to its types, so that names, spacing and defaults
 *  do not tell two apart. A list this cannot read stays as written, so only an
 *  identical one matches it: a missed clash is still reported by the compiler,
 *  where a false one blocks a sketch that builds. */
function parameterTypes(list: string): string {
  const text = list.replace(/\s+/g, ' ').trim()
  if (!text || text === 'void') return ''
  if (/[()<>{}]/.test(text)) return text
  return splitTopLevel(text).map((parameter) => {
    let declared = parameter.split('=')[0].trim()
    const array = declared.match(/\s*\[[^[\]]*\]$/)
    if (array) declared = declared.slice(0, -array[0].length)
    let tokens: string[] = declared.match(/[A-Za-z_][\w:]*|\S/g) ?? []
    const last = tokens[tokens.length - 1] ?? ''
    if (/^[A-Za-z_]/.test(last) && !TYPE_WORD.test(last) && tokens.slice(0, -1).some((token) => !QUALIFIER.test(token))) {
      tokens = tokens.slice(0, -1)
    }
    if (array) tokens.push('*')
    // A `const` on the value passed, not on what it points at, is not part of
    // the signature.
    const indirect = Math.max(tokens.lastIndexOf('*'), tokens.lastIndexOf('&'))
    return tokens.filter((token, i) => !(/^(?:const|volatile)$/.test(token) && (indirect < 0 || i > indirect))).join(' ')
  }).join(',')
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
        if (name && name !== 'operator') {
          const open = firstAt(signature, '(')
          const parameters = signature.startsWith('template')
            ? signature.replace(/\s+/g, ' ')
            : parameterTypes(signature.slice(open + 1, signature.lastIndexOf(')')))
          found.push({ name: prefix + name, repeatable: null, parameters: /\bconst$/.test(head) ? `${parameters} const` : parameters })
        }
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
  /** The Code node as authored: two sections sharing it are one node used twice. */
  origin: string
  /** The id the generator writes above this section. */
  id: string
  names: FileScopeName[]
  globalCode: string
  code: string
}

/** Which authored node an inlined id stands for, through any nesting of groups. */
function originOf(id: string, nodes: StudioNode[], groups: GroupRegistry, owner: string): string {
  for (const holder of nodes) {
    const groupId = holder.data.properties.groupId
    if (typeof groupId === 'string' && groups[groupId] && id.startsWith(`${holder.id}__`)) {
      return originOf(id.slice(holder.id.length + 2), groups[groupId].nodes, groups, groupId)
    }
  }
  return `${owner}/${id}`
}

/** The Global sections one graph contributes to the sketch. */
function sections(
  nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry, sink: string, owner: string,
  describe: (node: StudioNode) => Pick<Section, 'label' | 'nodeId'>,
): Section[] {
  const flat = expandGroups(nodes, edges, groups)
  return reachableFromOutputs(flat.nodes, flat.edges, sink)
    .filter((node) => node.data.nodeType === 'Code')
    .map((node) => {
      const globalCode = String(node.data.properties.globalCode ?? '')
      return {
        ...describe(node), id: node.id, origin: originOf(node.id, nodes, groups, owner), names: codeGlobalNames(globalCode),
        globalCode, code: String(node.data.properties.code ?? ''),
      }
    })
}

/** Whether C++ refuses these two definitions of one name. */
function clashes(a: FileScopeName, b: FileScopeName): boolean {
  if (a.parameters !== undefined && b.parameters !== undefined) return a.parameters === b.parameters
  return a.repeatable === null || a.repeatable !== b.repeatable
}

/** The names the Global sections still define once the sketch's own cleanup
 *  has run over them, with the loops that read them. */
function namesLeftInSketch(sketch: Section[]): string[] {
  const source = [
    ...sketch.map((section) => section.globalCode),
    'void setup() {}',
    'void loop() {',
    ...sketch.map((section) => `{\n${section.code}\n}`),
    '}',
  ].join('\n')
  return codeGlobalNames(finishCpp(source)).map((entry) => entry.name)
}

function conflicts(sketch: Section[]): GraphDiagnostic[] {
  const uses = new Map<string, { section: Section; entries: FileScopeName[] }[]>()
  for (const section of sketch) {
    const own = new Map<string, FileScopeName[]>()
    for (const entry of section.names) own.set(entry.name, [...(own.get(entry.name) ?? []), entry])
    for (const [name, entries] of own) uses.set(name, [...(uses.get(name) ?? []), { section, entries }])
  }
  const found = [...uses].flatMap(([name, list]) => {
    const clashing = list.filter((use) => list.some((other) => other !== use
      && use.entries.some((a) => other.entries.some((b) => clashes(a, b)))))
    return clashing.length ? [{ name, list: clashing }] : []
  })
  if (!found.length) return []
  const left = namesLeftInSketch(sketch)
  return found.filter(({ name }) => left.filter((entry) => entry === name).length > 1).map(({ name, list }): GraphDiagnostic => {
    const labels = list.map((use) => use.section.label)
    const named = `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
    const { origin } = list[0].section
    const card = {
      id: `code-global-${name}`, severity: 'error' as const, category: 'expression' as const,
      nodeIds: [...new Set(list.map((use) => use.section.nodeId))], nodeLabel: labels[0],
    }
    if (list.every((use) => use.section.origin === origin)) {
      const times = list.length === 2 ? 'twice' : `${list.length} times`
      const variable = list[0].entries[0].parameters === undefined
      return {
        ...card,
        title: `A group used ${times} declares ${name}`,
        message: `This group is used ${times} and declares ${name} in a Global section: ${named}. `
          + 'The sketch writes that section once for each use, and a name can be declared only once. The preview keeps them apart, so it still looks right.',
        fix: `Use the group only once${variable ? `, or move ${name} into the Loop section as a static variable` : ''}.`,
      }
    }
    return {
      ...card,
      title: `Two Code nodes declare ${name}`,
      message: `${name} is declared in the Global section of ${named}. `
        + 'The sketch puts every Global section in one file, where a name can be declared only once. The preview keeps them apart, so it still looks right.',
      fix: `Rename ${name} in one of them, in its Global section and wherever its code uses it.`,
    }
  })
}

/** The root graph's Code nodes, plus those of each wired collection's patterns:
 *  one engine's sketch holds them all. */
export function codeGlobalValidationIssues(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): GraphDiagnostic[] {
  const root = sections(nodes, edges, groups, 'MatrixOutput', 'root', (node) => ({
    label: nodeLabel(node),
    // A node inside a group is found through the Group node that holds it.
    nodeId: nodes.find((entry) => node.id === entry.id || node.id.startsWith(`${entry.id}__`))?.id ?? node.id,
  }))
  const unbuilt = unbuiltCollectionIds(nodes, edges)
  const collections = nodes.filter((node) => node.data.nodeType === 'PatternCollection' && !unbuilt.has(node.id)
    && edges.some((edge) => edge.source === node.id))
  // The two sets behind a live Pattern Set Switch are compiled into one sketch.
  const paired = nodes.map((node) => patternSetSources(nodes, edges, node.id))
    .filter((sources) => sources.sets).map((sources) => sources.collections)
  const builds = [...paired, ...collections.filter((entry) => !paired.some((pair) => pair.includes(entry))).map((entry) => [entry])]
  const sketches = builds.map((build) => {
    // Patterns whose Global sections come out as the same text are written
    // once, one pattern listed twice included.
    const written = new Set<string>()
    const patterns = build.flatMap((collection) => collectionPatternIds(collection).flatMap((id, index) => {
      const group = typeof id === 'string' ? groups[id] : undefined
      // A pattern with no Group Output is compiled as a blank frame.
      if (!group?.nodes.some((node) => node.data.nodeType === 'GroupOutput')) return []
      const own = sections(group.nodes, group.edges, groups, 'GroupOutput', id, (node) => ({
        label: `${nodeLabel(node)} (pattern ${index + 1} in ${nodeLabel(collection)})`,
        nodeId: collection.id,
      }))
      const text = JSON.stringify(own.filter((section) => section.globalCode.trim())
        .map((section) => [section.id, section.globalCode.trim()]))
      if (written.has(text)) return []
      written.add(text)
      return own
    }))
    return [...root, ...patterns]
  })
  const issues = (sketches.length ? sketches : [root]).flatMap(conflicts)
  return [...new Map(issues.map((issue) => [issue.id, issue])).values()]
}

export function findCodeGlobalErrors(nodes: StudioNode[], edges: StudioEdge[], groups: GroupRegistry = {}): string[] {
  return codeGlobalValidationIssues(nodes, edges, groups).map(validationIssueMessage)
}
