import { defineConfig } from 'vitest/config'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { uploadHelper } from './vite-plugin-upload-helper'

const crossOriginIsolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}
const namedLocalHosts = ['design-studio-for-fastled.localhost', 'design-studio-for-fastled.localtest.me']
const APP_CHUNK_WARNING_KIB = 750
// Forward-slashed, as chokidar matches its ignore globs against posix paths.
const repoRoot = normalizePath(fileURLToPath(new URL('.', import.meta.url))).replace(/\/$/, '')

// Files in the `node` project share one module graph per worker. A test needs
// its own when it could leave something behind for the next file: replaced
// modules, globals or timers, a jsdom window, store contents, or evaluator state
// (kept by node id, and ids such as `btn` repeat across files).
const NEEDS_ISOLATION = new RegExp([
  String.raw`\bvi\s*\.\s*(?:mock|doMock|resetModules|stubGlobal|stubEnv|spyOn|useFakeTimers)\b`,
  '@vitest-environment jsdom',
  String.raw`\.(?:getState|setState)\(`,
  String.raw`\bevaluateGraph|EvaluatorState\b`,
].join('|'))

/** The `.ts` tests that need isolation, found by reading them, so a new one is never missed. */
function isolatedNodeTests(): string[] {
  return readdirSync(`${repoRoot}/src`, { recursive: true, encoding: 'utf8' })
    .map((file) => `src/${normalizePath(file)}`)
    .filter((file) => /\.(?:test|spec)\.ts$/.test(file)
      && NEEDS_ISOLATION.test(readFileSync(`${repoRoot}/${file}`, 'utf8')))
}

export default defineConfig(() => {
  const isTest = process.env.VITEST === 'true'
  const isolatedTests = isTest ? isolatedNodeTests() : []

  return {
    define: {
      // Keep beta validation reports tied to the exact package release that
      // generated them. npm exposes this from package.json for every script;
      // the fallback keeps direct Vite/Vitest invocations deterministic.
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0'),
    },
    // Chromium's page-wide memory estimate requires a cross-origin-isolated
    // context. These headers cover both the local authoring server and preview.
    server: {
      headers: crossOriginIsolationHeaders,
      allowedHosts: namedLocalHosts,
      // A build writing here is not a source change, and watching it is worse
      // than useless: chokidar throws EBUSY on a compiler's open output file
      // and the error kills the dev server mid-session. Every toolchain output
      // directory under backend/ belongs in this list. The gitignored scratch,
      // capture and build folders at the root go too: they hold thousands of
      // directories, and watching them kept each idle dev server rescanning on
      // one to two cores, enough to stall the desktop.
      watch: {
        ignored: [
          '**/backend/.fbuild-project/**',
          '**/backend/sketches/**',
          '**/backend/exports/**',
          '**/backend/__pycache__/**',
          '**/backend/.pytest_cache/**',
          '**/backend/.venv/**',
          '**/backend/.arduino-libraries/**',
          ...['tmp', 'artifacts', 'release', 'dist', '.desktop-build', '.claude/worktrees']
            .map((dir) => `${repoRoot}/${dir}/**`),
        ],
      },
    },
    preview: { headers: crossOriginIsolationHeaders, allowedHosts: namedLocalHosts },
    // Workers are created with `{ type: 'module' }`, so they build as ES modules.
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: APP_CHUNK_WARNING_KIB,
      rollupOptions: {
        onwarn(warning, warn) {
          // Chunks that import each other evaluate in an order where one reads
          // the other's exports before they exist: a TDZ crash that blanks the
          // production app while dev and tests stay green. Fix the chunk rules.
          if (warning.code === 'CIRCULAR_CHUNK') throw new Error(warning.message)
          warn(warning)
        },
        output: {
          manualChunks(id) {
            const moduleId = id.replaceAll('\\', '/')
            // Large, stable application domains benefit from independent
            // caching and keep the startup entry from becoming one monolith.
            // These are eager core dependencies, not pretend lazy routes: the
            // browser can fetch them in parallel while retaining them across
            // UI-only releases.
            if (moduleId.includes('/src/build/generated/')) return 'hardware-catalog'
            // The shipped pattern library is data that changes on its own
            // cadence, so a code release does not re-download it. Only the JSON
            // goes here: the bundledPatterns/audio builder modules read
            // NODE_LIBRARY while loading, and graph-runtime imports them, so
            // in a chunk of their own they would form a cycle and run first.
            if (moduleId.includes('/src/assets/bundled-patterns/')) return 'pattern-library'
            // The evaluator, every node's preview (src/nodes/*/evaluate.ts), and
            // the node registry with each category's definitions. They stay in
            // one chunk because they import each other: split apart, the two
            // chunks form an import cycle and whichever loads second reads the
            // other's bindings before they exist (a production-only TDZ crash).
            // Each node's firmware (codegen.ts beside it) stays with the lazy
            // generator.
            if (moduleId.includes('/src/state/graphEvaluator.ts')
              || moduleId.includes('/src/state/evaluator/')
              || /\/src\/nodes\/[^/]+\/evaluate\.ts$/.test(moduleId)
              || moduleId.includes('/src/state/nodeLibrary.ts')
              || /\/src\/nodes\/[^/]+\/definitions\.ts$/.test(moduleId)) return 'graph-runtime'
            if (!id.includes('node_modules')) return
            if (id.includes('@xyflow/react')) return 'xyflow'
            if (id.includes('react') || id.includes('zustand') || id.includes('zundo')) return 'react-vendor'
          },
        },
      },
    },
    plugins: [
      react(),
      // Vitest doesn't need the helper auto-spawner or PWA service-worker plugin,
      // and skipping them avoids stray open handles during test shutdown.
      !isTest && uploadHelper(),
      !isTest && VitePWA({
        registerType: 'autoUpdate',
        // Registered by src/main.tsx, which skips embedded demos.
        injectRegister: false,
        manifest: {
          name: 'Design Studio for FastLED',
          short_name: 'Design Studio',
          description: 'Node-graph LED effects designer for FastLED microcontrollers',
          theme_color: '#0d0f12',
          background_color: '#0d0f12',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // A new build takes over as soon as it is installed. The plugin sets
          // these two for `autoUpdate` only while it injects the registration;
          // with `injectRegister: false` it leaves them off, and the new worker
          // then waits until every tab of the app has closed. src/main.tsx
          // reloads onto the new build when the worker takes over.
          skipWaiting: true,
          clientsClaim: true,
          // Self-hosted fonts stay in the precache: the UI paints with them,
          // including offline. woff2 is Inter and JetBrains Mono; ttf is Audiowide.
          globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,ttf}'],
          // The generated node-card images (~140 SVGs) load only when a Help
          // node-reference page is opened,
          // the board renders (~590 KB of WebP) only when the Board node's
          // pinout view is shown, the part pictures (~2.8 MB of WebP) only when
          // that part is on the Hardware workbench, and the display design pack (~390 vector
          // assets) only inside a custom display's editor — keep them all out
          // of the precache so the base install stays small; runtime-cache them
          // after first use. The preview worker (about 1.4 MB, the evaluator)
          // stays in: nearly every project's preview runs in it, so it is
          // installed up front and works offline from the first visit. Keep it
          // under the 2 MiB precache limit; evaluatorStores.test.ts holds the
          // graph store and React Flow out of it.
          globIgnores: [
            'node-cards/**', 'boards/**', 'parts/**', 'display-assets/**',
            // Answered by the desktop helper itself; it must come from the
            // server that serves the page, never from the precache.
            'helper-origin.js',
          ],
          // The startup entry passed workbox's 2 MiB default, and the build
          // fails on a file it would leave out of the precache: without the
          // entry the installed app does not open offline. The entry has to be
          // precached whatever it weighs, so the limit follows it; the way to
          // a smaller install is a smaller entry, not a lower limit. The
          // firmware generator is a chunk of its own, imported only by lazy
          // code; src/__tests__/startupBundle.test.ts keeps it out of the entry.
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/helper-origin\.js$/,
              handler: 'NetworkFirst',
              options: { cacheName: 'helper-origin', networkTimeoutSeconds: 3 },
            },
            {
              urlPattern: /\/node-cards\/.+\.svg$/,
              // Generated help images keep stable URLs across releases.
              // Refresh online; retain cached illustrations for offline help.
              handler: 'NetworkFirst',
              options: { cacheName: 'node-cards', networkTimeoutSeconds: 3, expiration: { maxEntries: 200 } },
            },
            {
              urlPattern: /\/boards\/.+\.webp$/,
              handler: 'CacheFirst',
              options: { cacheName: 'board-renders', expiration: { maxEntries: 40 } },
            },
            {
              // Part pictures keep their names when the importer re-renders
              // them, so show the cached copy and refresh it behind.
              urlPattern: /\/parts\/.+\.webp$/,
              handler: 'StaleWhileRevalidate',
              options: { cacheName: 'part-pictures', expiration: { maxEntries: 200 } },
            },
            {
              urlPattern: /\/display-assets\/.+\.(?:svg|json)$/,
              handler: 'CacheFirst',
              options: { cacheName: 'display-assets', expiration: { maxEntries: 400 } },
            },
          ],
        },
      }),
    ],
    test: {
      globals: true,
      setupFiles: ['src/test-utils/setup.ts'],
      exclude: ['.claude/**', 'dist/**', 'node_modules/**'],
      // A full run keeps every core busy, and the heavier sketch-generation
      // tests then pass the default 5 s without anything being wrong.
      testTimeout: 15_000,
      // jsdom costs several seconds to start in every file and most tests never
      // touch a DOM, so component tests are a project of their own. A `.ts` test runs in plain
      // Node; one that needs `window`, `localStorage` or `document` says so on
      // its first line with `// @vitest-environment jsdom`. Component tests
      // (`.tsx`) always get jsdom. See docs/development/patterns/testing.md.
      projects: [
        {
          extends: true,
          // Worker threads start faster than child processes and share the
          // transform cache; nothing in these tests needs its own process.
          // Files share one module graph per worker: importing the app again
          // for every file cost more than the tests themselves.
          test: {
            name: 'node',
            environment: 'node',
            pool: 'threads',
            isolate: false,
            include: ['src/**/*.{test,spec}.ts'],
            exclude: isolatedTests,
          },
        },
        {
          extends: true,
          test: { name: 'node-isolated', environment: 'node', pool: 'threads', include: isolatedTests },
        },
        {
          extends: true,
          test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.{test,spec}.tsx'] },
        },
      ],
    },
  }
})
