/**
 * Every `n_<node>_<port>` local the loop reads, paired with where it is set.
 *
 * Derived from the emitted text rather than from a list of variables, so a
 * node added later is covered without being named here. A declaration is any
 * line that introduces the identifier with a type in front of it or assigns it
 * at the top level of the loop; a use is any other mention.
 */
export function firstUseBeforeDeclaration(source: string): string[] {
  const loop = source.slice(source.indexOf('void loop() {'))
  const lines = loop.split('\n')
  const declaredAt = new Map<string, number>()
  const usedAt = new Map<string, number>()
  const declaration = /^\s*(?:static\s+)?[A-Za-z_][A-Za-z0-9_:<>,\s*&]*?\b(n_[A-Za-z0-9_]+)\s*(?:=|\[|;)/
  lines.forEach((line, index) => {
    const declared = declaration.exec(line)
    if (declared && !declaredAt.has(declared[1])) declaredAt.set(declared[1], index)
    for (const match of line.matchAll(/\bn_[A-Za-z0-9_]+\b/g)) {
      const name = match[0]
      if (declared && declared[1] === name) continue
      if (!usedAt.has(name)) usedAt.set(name, index)
    }
  })
  const faults: string[] = []
  for (const [name, used] of usedAt) {
    const declared = declaredAt.get(name)
    // A name with no declaration at all is `emittedSymbols`' business, not this
    // test's; this one is only about order.
    if (declared !== undefined && declared > used) {
      faults.push(`${name}: used on loop line ${used + 1}, declared on ${declared + 1}`)
    }
  }
  return faults
}

/**
 * The player's own names a sketch mentions and does not declare first: its
 * song fields, cursor, volume and source globals, and the calls on its `audio`
 * object that a class declared in the sketch does not have. The card and radio
 * players take that class from the audio library, which is not read here.
 */
export function undeclaredPlayerNames(source: string): string[] {
  const code = source.replace(/"(?:\\.|[^"\\\n])*"/g, '""').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const names = new Set([...code.matchAll(/\b(?:_?song[A-Z]|_(?:bt|radio|sel_|patName|text)|player[A-Z]|PLAYER_)\w*/g)].map(([name]) => name))
  const missing = [...names].filter((name) => {
    const declared = new RegExp(`^ *(?:#define|static|volatile|extern|const|void|bool|char|float|int|u?int\\d+_t|size_t|struct|class|enum|[\\w:]+ (?=${name}\\b))[^;{}=()]*\\b${name}\\b`, 'm').exec(code)
    return !declared || code.search(new RegExp(`\\b${name}\\b`)) < declared.index
  })
  const audio = /^class (\w+) \{[\s\S]*?^\};\n\1 audio;/m.exec(code)?.[0]
  const members = audio ? [...new Set([...code.matchAll(/\baudio\.(\w+)\(/g)].map(([, name]) => name))] : []
  return [...missing, ...members.filter((name) => !new RegExp(`^ +[\\w ]+ ${name}\\(.*\\{`, 'm').test(audio!)).map((name) => `audio.${name}()`)]
}
