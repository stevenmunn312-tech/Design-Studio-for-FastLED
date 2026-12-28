import { ANALOG_FULL_SCALE, ANALOG_FULL_SCALE_CPP } from './helpers/analogReadCpp'
import { withoutUnreadAudioDetectors } from './audio/audioDetectorPruneCpp'
import { cppCode, cppUnits, pruneCpp, recordBodies, withAttachedComments, withoutBlankRuns } from './cppReachability'
import { foldConstants, PURE_CALL, withoutEmptyIfs } from './cppSpecialize'

const STATIC = /\bstatic\b/
const CONTROL_WORD = /^(?:if|for|while|switch|return|sizeof)$/
const LOCAL_TYPE = '(?:float|bool|int|uint(?:8|16|32)_t|int(?:8|16|32)_t|CRGB|CHSV|const char\\s*\\*)'
// Every word that can stand in front of a declared name is part of the match,
// so a removal takes the whole declaration and never strands an `unsigned`.
const SPECIFIER = '(?:static|volatile|constexpr|const|inline|register|unsigned|signed|long|short)'
const DECLARATION = new RegExp(`(?<![\\w.>])((?:${SPECIFIER}\\s+)*(?:${LOCAL_TYPE}|unsigned|signed|long|short)\\s+)([A-Za-z_]\\w*\\s*=[^;{}]+);`, 'g')

// A match that does not start its statement follows a word the pattern does
// not know (a user's attribute macro). Cutting from there would strand it, so
// that declaration is left alone.
function startsStatement(code: string, at: number): boolean {
  const before = code.slice(code.lastIndexOf('\n', at - 1) + 1, at).trimEnd()
  return before === '' || /(?:[;{}()]|(?<!:):|\b(?:else|do))$/.test(before)
}

interface Declarator { name: string; text: string; init: string }

const callsIn = (code: string) => [...code.matchAll(/\b([\w:]+)\s*\(/g)].map((call) => call[1])
  .filter((name) => !CONTROL_WORD.test(name))

/**
 * Sketch functions whose only effect is their return value: no `static`
 * state, writes only to plain locals and local arrays, and calls only pure
 * functions. Anything it cannot see through (pointers, references, members,
 * methods) counts as an effect.
 */
function pureFunctions(source: string): Set<string> {
  const code = cppCode(source)
  const bodies = new Map<string, string | null>()
  for (const unit of cppUnits(source)) {
    if (unit.kind !== 'function' || !code.slice(unit.start, unit.end).includes('{')) continue
    // An overload set is judged as one name, so it is judged as impure.
    bodies.set(unit.names[0], bodies.has(unit.names[0]) ? null : code.slice(unit.start, unit.end))
  }
  // A body's own effects never change; only whether its callees stay pure
  // does. Judge each body once, then settle the calls to a fixed point.
  const effectFree = (text: string): boolean => {
    const open = text.indexOf('{')
    const head = text.slice(0, open)
    const body = text.slice(open)
    if (/\bstatic\b/.test(body)) return false
    const scalars = new Set<string>()
    const arrays = new Set<string>()
    const params = head.slice(head.indexOf('(') + 1, head.lastIndexOf(')'))
    for (const param of params.split(',')) {
      const name = param.match(/(\w+)\s*$/)?.[1]
      if (name && !/[*&[]/.test(param)) scalars.add(name)
    }
    for (const declared of body.matchAll(/\b(?:float|bool|int|unsigned|long|double|char|size_t|uint(?:8|16|32)_t|int(?:8|16|32)_t|CRGB|CHSV)\s+([*&]?)\s*(\w+)\s*(\[)?/g)) {
      if (declared[1]) continue
      ;(declared[3] ? arrays : scalars).add(declared[2])
    }
    for (const step of body.matchAll(/(\+\+|--)\s*(\w+)|(\w+)\s*(\+\+|--)/g)) {
      if (!scalars.has(step[2] ?? step[3])) return false
    }
    for (const assignment of body.matchAll(/(?<![=!<>])(?:[-+*/%&|^]|<<|>>)?=(?!=)/g)) {
      const target = body.slice(0, assignment.index).trimEnd()
      const indexed = target.match(/(\w+)\s*\[[^[\]]*\]$/)
      if (indexed) { if (!arrays.has(indexed[1])) return false; continue }
      const plain = target.match(/(?<![.>*\w])(\w+)$/)
      if (!plain || !scalars.has(plain[1])) return false
    }
    return true
  }
  const callees = new Map<string, string[]>()
  for (const [name, text] of bodies) {
    if (text === null || !effectFree(text)) continue
    callees.set(name, [...new Set(callsIn(text.slice(text.indexOf('{'))))].filter((callee) => !PURE_CALL.test(callee)))
  }
  const pure = new Set(callees.keys())
  for (let changed = true; changed;) {
    changed = false
    for (const name of [...pure]) {
      if (!callees.get(name)!.every((callee) => pure.has(callee))) { pure.delete(name); changed = true }
    }
  }
  return pure
}

/** Drop variables nothing reads: port locals with no edge, and the scratch
 * values that only fed them. A name counted once in the whole sketch is read
 * nowhere, whatever its scope. Calls with unknown effects still execute; only
 * expressions built from pure calls disappear. */
export function withoutUnreadLocals(source: string): string {
  for (;;) {
    const code = cppCode(source)
    // `(void)name;` only silences the unused warning: it reads nothing.
    const voids = [...code.matchAll(VOID_STATEMENT)]
    const voidAt = new Set(voids.map((v) => v.index! + v[0].indexOf(v[1], '(void)'.length)))
    const mentions = new Map<string, number[]>()
    for (const name of code.matchAll(/\b[A-Za-z_]\w*\b/g)) {
      if (voidAt.has(name.index!)) continue
      const list = mentions.get(name[0])
      if (list) list.push(name.index!)
      else mentions.set(name[0], [name.index!])
    }
    const counts = new Map([...mentions].map(([name, at]) => [name, at.length]))
    const declarations = [...code.matchAll(DECLARATION)].filter((match) => startsStatement(code, match.index!))
    // Split once per pass: the passes below all read the same lists, and
    // edits run back to front, so an earlier list's offsets stay valid.
    const lists = new Map(declarations.map((match) => {
      const listStart = match.index! + match[1].length
      return [match.index!, splitDeclarators(source.slice(listStart, listStart + match[2].length))]
    }))
    const blockEnds = enclosingBlockEnds(code, declarations.map((match) => match.index!))
    const preprocessed = new Set([...code.matchAll(/^[ \t]*#.*$/gm)].flatMap((line) => line[0].match(/\b[A-Za-z_]\w*\b/g) ?? []))
    // Read nowhere in the sketch, or nowhere in its own block after it: two
    // nodes' blocks may each declare the same scratch name.
    const unreadAt = (d: Declarator, at: number) => {
      const seen = mentions.get(d.name) ?? []
      if (seen.length === 1) return true
      const end = blockEnds.get(at)
      if (end === undefined || preprocessed.has(d.name)) return false
      return lowerBound(seen, end) - lowerBound(seen, at) === 1
    }
    // A member is layout, not a local: positional initialisers depend on it.
    const members = recordBodies(code)
    // Judging every sketch function is the costly part; most initializers
    // call nothing that needs it.
    let sketchPure: Set<string> | undefined
    const isPure = (init: string) => {
      const masked = cppCode(init)
      return !/\+\+|--|(?<![=!<>])=(?!=)/.test(masked)
        && callsIn(masked).every((name) => PURE_CALL.test(name) || (sketchPure ??= pureFunctions(source)).has(name))
    }
    const emptied = withoutEmptyIfs(source, isPure)
    if (emptied !== source) {
      source = emptied
      continue
    }
    const writeOnly = writeOnlyNames(declarations, lists, code, counts, members, isPure)
    if (writeOnly.size) {
      source = withoutStores(source, code, writeOnly, isPure)
      continue
    }
    // A declaration about to go takes its warning silencers first, so the
    // next pass sees the declaration as the only mention.
    const silencers: [number, number][] = []
    for (const match of declarations) {
      if (members.some(([open, close]) => match.index! > open && match.index! < close)) continue
      const declarators = lists.get(match.index!)
      for (const d of declarators ?? []) {
        const dropped = unreadAt(d, match.index!)
          && (isPure(d.init) || (declarators!.length === 1 && !STATIC.test(match[1])))
        if (!dropped) continue
        const end = blockEnds.get(match.index!) ?? code.length
        for (const v of voids) {
          if (v[1] === d.name && v.index! > match.index! && v.index! < end) silencers.push([v.index!, v.index! + v[0].length])
        }
      }
    }
    if (silencers.length) {
      for (const [from, to] of silencers.sort((x, y) => y[0] - x[0])) {
        // A guarded silencer (`if (c) (void)x;`) keeps a statement there.
        const guarded = /(?:[):]|\belse)\s*$/.test(code.slice(Math.max(0, from - 40), from))
        const [start, end] = guarded ? [from, to] : withAttachedComments(source, from, to)
        source = source.slice(0, start) + (guarded ? '{}' : '') + source.slice(end)
      }
      continue
    }
    let changed = false
    for (const match of [...declarations].reverse()) {
      if (members.some(([open, close]) => match.index! > open && match.index! < close)) continue
      const listStart = match.index! + match[1].length
      const declarators = lists.get(match.index!)
      if (!declarators) continue
      const unread = (d: Declarator) => unreadAt(d, match.index!)
      const kept = declarators.filter((d) => !unread(d) || !isPure(d.init))
      let replacement: string
      if (kept.length === 0) replacement = ''
      else if (kept.length < declarators.length) replacement = `${source.slice(match.index!, listStart)}${kept.map((d) => d.text).join(', ')};`
      // A lone unread declaration with effects keeps only its effects.
      else if (declarators.length === 1 && unread(declarators[0]) && !STATIC.test(match[1])) replacement = `(void)(${declarators[0].init});`
      else continue
      let start = match.index!
      let end = start + match[0].length
      // A declaration alone on its line takes the line, and its comment, with it.
      if (!replacement) [start, end] = withAttachedComments(source, start, end)
      source = source.slice(0, start) + replacement + source.slice(end)
      changed = true
    }
    if (!changed) return source
  }
}

const AGGREGATE_HEAD = /(?<![\w.>])((?:(?:static|const|constexpr)\s+)*)([A-Za-z_]\w*)((?:\s*\*(?:\s*const\b)?)*)\s+([A-Za-z_]\w*)\s*((?:\[[^\]]*\])*)\s*(=|;)/g
const PLAIN_TYPE = /^(?:float|double|bool|char|int|long|short|unsigned|signed|size_t|u?int(?:8|16|32|64)_t|CRGB|CHSV)$/
const NOT_A_TYPE = /^(?:return|else|goto|delete|new|case|typedef|using|struct|class|union|enum|extern|throw|do|operator|template|typename|namespace|static|const|constexpr)$/

/**
 * Drop arrays and struct values nothing reads: a string table whose only
 * reader went with its unwired port, a bundle built for a wire that is not
 * there. The scalar pass cannot see them (`name[] = {...}`, a struct type).
 * Only a name the whole sketch mentions once goes, with an initializer that
 * has no effect, of a built-in type or a sketch struct with no constructor.
 */
export function withoutUnreadAggregates(source: string): string {
  const code = cppCode(source)
  const counts = new Map<string, number>()
  for (const name of code.matchAll(/\b[A-Za-z_]\w*\b/g)) counts.set(name[0], (counts.get(name[0]) ?? 0) + 1)
  const members = recordBodies(code)
  const edits: [number, number][] = []
  for (const head of code.matchAll(AGGREGATE_HEAD)) {
    const [, , type, , name, array, tail] = head
    if (counts.get(name) !== 1 || NOT_A_TYPE.test(type) || !startsStatement(code, head.index!)) continue
    if (members.some(([open, close]) => head.index! > open && head.index! < close)) continue
    let end = head.index! + head[0].length
    let init = ''
    if (tail === '=') {
      const from = end
      for (let depth = 0; end < code.length; end++) {
        if ('([{'.includes(code[end])) depth++
        else if (')]}'.includes(code[end])) { if (--depth < 0) break } else if (code[end] === ';' && depth === 0) break
      }
      if (code[end] !== ';') continue
      init = source.slice(from, end++).trim()
      // A scalar with a plain initializer is the scalar pass's own.
      if (!array && !init.startsWith('{')) continue
    } else if (!array && PLAIN_TYPE.test(type)) continue
    if (/\+\+|--|(?<![=!<>])=(?!=)/.test(cppCode(init)) || callsIn(cppCode(init)).some((call) => !PURE_CALL.test(call))) continue
    if (!PLAIN_TYPE.test(type) && !isPlainStruct(code, type)) continue
    edits.push(withAttachedComments(source, head.index!, end))
  }
  for (const [from, to] of edits.reverse()) source = source.slice(0, from) + source.slice(to)
  return source
}

/** A struct the sketch defines with no constructor or destructor of its own. */
function isPlainStruct(code: string, type: string): boolean {
  const body = new RegExp(`\\bstruct\\s+${type}\\s*\\{`).exec(code)
  if (!body) return false
  const open = body.index + body[0].length - 1
  let close = open + 1
  for (let depth = 0; close < code.length; close++) {
    if (code[close] === '{') depth++
    else if (code[close] === '}' && --depth < 0) break
  }
  return !new RegExp(`(?<![\\w.>])~?${type}\\s*\\(`).test(code.slice(open, close))
}

// A bare `(void)name;` statement, after the same boundaries as a store.
const VOID_STATEMENT = /(?<=(?:^|[;{}):]|\belse)\s*)\(void\)\s*([A-Za-z_]\w*)\s*;/gm

/** The closing brace of the innermost block around each position; positions
 * at file scope have none. */
function enclosingBlockEnds(code: string, positions: number[]): Map<number, number> {
  const wanted = [...positions].sort((a, b) => a - b)
  const owner = new Map<number, number>()
  const open: number[] = []
  const closes = new Map<number, number>()
  let next = 0
  for (let i = 0; i <= code.length; i++) {
    while (next < wanted.length && wanted[next] === i) {
      if (open.length) owner.set(wanted[next], open[open.length - 1])
      next++
    }
    if (code[i] === '{') open.push(i)
    else if (code[i] === '}') {
      const at = open.pop()
      if (at !== undefined) closes.set(at, i)
    }
  }
  const ends = new Map<number, number>()
  for (const [at, block] of owner) ends.set(at, closes.get(block) ?? code.length)
  return ends
}

// A plain store as a whole statement: after a statement boundary, a label,
// an `if (...)`/`else`, or at the start of a line.
const STORE = /(?:^|[;{}):]|\belse)\s*([A-Za-z_]\w*)\s*=(?!=)/gm

/**
 * Variables declared once with a pure initializer whose every other mention
 * is a plain store: written, never read. Their declarations go on the next
 * pass, once `withoutStores` has removed the stores.
 */
function writeOnlyNames(declarations: RegExpExecArray[], lists: Map<number, Declarator[] | null>, code: string,
  counts: Map<string, number>, members: [number, number][], isPure: (init: string) => boolean): Set<string> {
  const stores = new Map<string, number>()
  for (const store of code.matchAll(STORE)) stores.set(store[1], (stores.get(store[1]) ?? 0) + 1)
  const declared = new Map<string, number>()
  const removable = new Set<string>()
  for (const match of declarations) {
    for (const d of lists.get(match.index!) ?? []) {
      declared.set(d.name, (declared.get(d.name) ?? 0) + 1)
      // Purity is the costly test, and only a stored name can be write-only.
      if (stores.has(d.name) && isPure(d.init)
        && !members.some(([open, close]) => match.index! > open && match.index! < close)) removable.add(d.name)
    }
  }
  return new Set([...stores].filter(([name, n]) =>
    declared.get(name) === 1 && removable.has(name) && counts.get(name) === n + 1).map(([name]) => name))
}

/** Remove the stores to write-only variables, keeping any effects. */
function withoutStores(source: string, code: string, names: Set<string>, isPure: (init: string) => boolean): string {
  const edits: [number, number, string][] = []
  for (const store of code.matchAll(STORE)) {
    if (!names.has(store[1])) continue
    const target = store.index! + store[0].lastIndexOf(store[1])
    const valueStart = store.index! + store[0].length
    let end = valueStart
    for (let depth = 0; end < code.length; end++) {
      if ('([{'.includes(code[end])) depth++
      else if (')]}'.includes(code[end])) depth--
      else if (code[end] === ';' && depth === 0) break
    }
    const value = source.slice(valueStart, end).trim()
    // The store is an `if`/`else` body: keep a statement there.
    const guarded = /(?:\)|\belse)\s*$/.test(code.slice(Math.max(0, target - 40), target))
    // A chained store (`a = b = 0;`) keeps the rest of its chain as it is.
    const replacement = isPure(value) ? (guarded ? '{}' : '')
      : /^[A-Za-z_]\w*\s*=(?!=)/.test(value) ? `${value};` : `(void)(${value});`
    const [from, to] = replacement ? [target, end + 1] : withAttachedComments(source, target, end + 1)
    edits.push([from, to, replacement])
  }
  for (const [from, to, replacement] of edits.reverse()) source = source.slice(0, from) + replacement + source.slice(to)
  return source
}

/** How many of the ascending `values` fall below `limit`. */
function lowerBound(values: number[], limit: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] < limit) low = middle + 1
    else high = middle
  }
  return low
}

/** `a = x, b = y` into its declarators; null when one has no initializer. */
function splitDeclarators(list: string): Declarator[] | null {
  const masked = cppCode(list)
  const parts: Declarator[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i <= masked.length; i++) {
    const ch = masked[i]
    if (ch !== undefined && '([{'.includes(ch)) depth++
    else if (ch !== undefined && ')]}'.includes(ch)) depth--
    else if (i === masked.length || (ch === ',' && depth === 0)) {
      const text = list.slice(from, i).trim()
      const declarator = text.match(/^([A-Za-z_]\w*)\s*=([^]*)$/)
      if (!declarator) return null
      parts.push({ name: declarator[1], text, init: declarator[2].trim() })
      from = i + 1
    }
  }
  return parts
}

/**
 * `if (!seen) { seen = true; }` with nothing else reading `seen`: a first-pass
 * latch whose first-pass work folded away (a Trigger whose input is constant).
 * The statement goes, with the bare block it leaves empty; the flag then has
 * no reader and the scalar pass takes its declaration.
 */
function withoutSpentOnceFlags(source: string): string {
  const code = cppCode(source)
  const edits: [number, number][] = []
  for (const latch of code.matchAll(/\bif\s*\(\s*!\s*([A-Za-z_]\w*)\s*\)\s*\{\s*\1\s*=\s*true\s*;\s*\}/g)) {
    // Declaration, test and store: any fourth mention is a reader.
    if ((code.match(new RegExp(`\\b${latch[1]}\\b`, 'g')) ?? []).length !== 3) continue
    if (/\belse\s*$/.test(code.slice(0, latch.index!)) || /^\s*else\b/.test(code.slice(latch.index! + latch[0].length))) continue
    let from = latch.index!
    let to = from + latch[0].length
    const before = code.slice(0, from).trimEnd()
    const after = code.slice(to).trimStart()
    if (before.endsWith('{') && after.startsWith('}') && /[;{}]\s*\{$/.test(before)) {
      from = before.length - 1
      to = code.length - after.length + 1
    }
    edits.push([from, to])
  }
  for (const [from, to] of edits.reverse()) source = source.slice(0, from) + source.slice(to)
  return source
}

/** Scalars and aggregates in turn: an array's last reader is often a scalar,
 * and a struct value's fields are scalars nothing else reads. */
function withoutUnread(source: string): string {
  for (;;) {
    const next = withoutUnreadAggregates(withoutUnreadLocals(withoutSpentOnceFlags(source)))
    if (next === source) return source
    source = next
  }
}

export function finishCpp(source: string): string {
  // Prune first, so folding reads only what is reached. Folding then removes
  // branches, and removing a caller can leave every remaining call passing
  // one literal, so the two alternate until neither changes anything.
  source = pruneCpp(withoutUnread(source))
  for (let folded = foldConstants(source); folded !== source; folded = foldConstants(source)) {
    source = pruneCpp(withoutUnread(folded))
  }
  // This header belongs to the NTP path, not to every network consumer.
  if (!/\b(?:configTime|configTzTime|time_t|tm|gmtime|localtime|mktime|time)\b/.test(cppCode(source.replace(/#include <time.h>/g, '')))) {
    source = source.replace(/^#include <time.h>\r?\n/gm, '')
  }
  // So does this one: only a sketch that opens a UDP socket names the class.
  if (!/\b(?:WiFiUDP|NetworkUDP)\b/.test(cppCode(source))) source = source.replace(/^#include <WiFiUdp.h>\r?\n/gm, '')
  // An `#else` whose branch was pruned away.
  source = source.replace(/^[ \t]*#else\b[^\n]*\n(?:[ \t]*\r?\n)*(?=[ \t]*#endif\b)/gm, '')
  // After pruning: a detector whose value went unread is by now a bare call.
  return withoutBlankRuns(withAnalogScaleHoisted(withoutUnreadInputPins(withoutUnreadAudioDetectors(source))))
}

const ANALOG_SCALE_BLOCK = ANALOG_FULL_SCALE_CPP.join('\n') + '\n'

/**
 * Each analog read emits the full-scale block beside itself, which puts it
 * inside `loop()` and repeats it per read. One copy goes after the includes.
 * Left as written when something before that point already uses the scale.
 */
function withAnalogScaleHoisted(source: string): string {
  if (!source.includes(ANALOG_SCALE_BLOCK)) return source
  const rest = source.split(ANALOG_SCALE_BLOCK).join('')
  const lines = rest.split('\n')
  let lastInclude = lines.length - 1
  while (lastInclude >= 0 && !/^\s*#\s*include\b/.test(lines[lastInclude])) lastInclude--
  let at = lastInclude + 1
  // Past the conditional the include sits in.
  let depth = 0
  for (let i = 0; i <= lastInclude; i++) {
    if (/^\s*#\s*if/.test(lines[i])) depth++
    else if (/^\s*#\s*endif\b/.test(lines[i])) depth--
  }
  for (; depth > 0 && at < lines.length; at++) {
    if (/^\s*#\s*if/.test(lines[at])) depth++
    else if (/^\s*#\s*endif\b/.test(lines[at])) depth--
  }
  if (lines.slice(0, at).some((line) => line.includes(ANALOG_FULL_SCALE))) return source
  lines.splice(at, 0, ...ANALOG_FULL_SCALE_CPP)
  return lines.join('\n')
}

/**
 * An input's `pinMode` outlives the read that pruning removed. Drop it only
 * when its pin number is written nowhere else in the code, so a pin read
 * through a table, a helper's argument or an interrupt keeps its mode. Data
 * tables in PROGMEM (the wiring map, fonts) are numbers, not pins.
 */
function withoutUnreadInputPins(source: string): string {
  const code = cppCode(source).replace(/PROGMEM[^;]*;/g, (table) => ' '.repeat(table.length))
  const edits: [number, number][] = []
  for (const mode of code.matchAll(/pinMode\(\s*(\d+)\s*,\s*INPUT(?:_PULLUP|_PULLDOWN)?\s*\)\s*;/g)) {
    const others = [...code.matchAll(new RegExp(`(?<![\\w.])${mode[1]}(?![\\w.])`, 'g'))]
      .filter((use) => use.index! < mode.index! || use.index! >= mode.index! + mode[0].length)
    if (!others.length) edits.push(withAttachedComments(source, mode.index!, mode.index! + mode[0].length))
  }
  for (const [from, to] of edits.reverse()) source = source.slice(0, from) + source.slice(to)
  return source
}
