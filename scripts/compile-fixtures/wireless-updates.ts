/**
 * Generate the wireless-update compile fixtures: every place the listener has
 * to fit, with the switch on and, for the size it adds, off.
 * See docs/design/wireless-updates.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { wirelessUpdateSketches } from '../../src/test-utils/wirelessUpdateSketches'

const outDir = resolve(process.argv[2] ?? 'artifacts/wireless-updates-compile')
mkdirSync(outDir, { recursive: true })
const manifest: Record<string, { bytes: number }> = {}
const write = (name: string, source: string) => {
  writeFileSync(resolve(outDir, `${name}.ino`), source, 'utf8')
  manifest[name] = { bytes: Buffer.byteLength(source) }
}
for (const [name, source] of Object.entries(wirelessUpdateSketches(true))) write(name, source)
for (const [name, source] of Object.entries(wirelessUpdateSketches(false))) write(`${name}-off`, source)
writeFileSync(resolve(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`wrote ${Object.keys(manifest).length} wireless-update compile fixtures to ${outDir}`)
