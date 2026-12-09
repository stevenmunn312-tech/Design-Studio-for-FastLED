// @vitest-environment node
// The startup bundle draws the app; the firmware generator is a chunk of its
// own, fetched by the lazy parts that build sketches (the capacity check,
// Upload, a Debug run). Keep it out of the entry: it is half a megabyte, the
// entry is precached as one file, and workbox refuses a build whose file is
// over maximumFileSizeToCacheInBytes (vite.config.ts).
import { build, type Metafile } from 'esbuild'
import { describe, expect, it } from 'vitest'

/** Every file `entry` reaches through static imports alone. */
async function staticallyReached(entry: string): Promise<Set<string>> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    metafile: true,
    outdir: 'startup-probe',
    splitting: true,
    loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty', '.webp': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.md': 'text' },
    // Vite's own compile-time names; their values do not change the graph.
    define: { __APP_VERSION__: '"test"' },
    // Vite's `?worker&url` (the audio hop worklet) is a bundle of its own;
    // the importer gets only its URL.
    external: ['virtual:*', '*?worker&url'],
    logLevel: 'silent',
  })
  const inputs = (result.metafile as Metafile).inputs
  const reached = new Set<string>([entry])
  const queue = [entry]
  while (queue.length > 0) {
    for (const edge of inputs[queue.shift()!]?.imports ?? []) {
      if (edge.kind === 'dynamic-import' || reached.has(edge.path)) continue
      reached.add(edge.path)
      queue.push(edge.path)
    }
  }
  return reached
}

describe('the startup bundle', () => {
  it('leaves the firmware generator to be loaded on demand', async () => {
    const reached = await staticallyReached('src/main.tsx')
    expect(reached.has('src/App.tsx')).toBe(true)
    expect([...reached].filter((file) =>
      file === 'src/codegen/cppGenerator.ts'
      || file === 'src/codegen/sketches/wiringDiagnosticGenerator.ts'
      || /^src\/nodes\/[^/]+\/codegen\.ts$/.test(file))).toEqual([])
  }, 120_000)

  // Lazy, but mounted as soon as the app is idle, so what it imports
  // statically still arrives on every launch.
  it('keeps the generators out of the capacity watcher too', async () => {
    const reached = await staticallyReached('src/components/Upload/CapacityWatcher.tsx')
    expect([...reached].filter((file) =>
      file === 'src/codegen/cppGenerator.ts'
      || file === 'src/codegen/showGenerator.ts'
      || file === 'src/codegen/playerSketchGenerator.ts'
      || file === 'src/utils/showUpload.ts'
      || /^src\/nodes\/[^/]+\/codegen\.ts$/.test(file))).toEqual([])
  }, 120_000)
})
