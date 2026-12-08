/** Generate current-model, compile-only display fixtures. See docs/reports/compile/displays.md. */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { requiredSymbols, sketches } from '../../src/test-utils/displayCompileSketches'

const outputDirectory = resolve(process.argv[2] ?? 'artifacts/display-compile')
mkdirSync(outputDirectory, { recursive: true })
const manifest = {
  generatedUtc: new Date().toISOString(),
  fixtures: Object.entries(sketches).map(([name, source]) => ({
    name,
    file: `${name}.ino`,
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    bytes: Buffer.byteLength(source),
    requiredSymbols: requiredSymbols[name],
  })),
}
for (const [name, source] of Object.entries(sketches)) {
  writeFileSync(resolve(outputDirectory, `${name}.ino`), source)
}
writeFileSync(resolve(outputDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Generated ${Object.keys(sketches).join(', ')} in ${outputDirectory}`)
