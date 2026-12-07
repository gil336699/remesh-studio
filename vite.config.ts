import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Writes THIRD-PARTY-NOTICES.txt into the build: notices-header.txt (the engine and the STEP reader), then pmp-library's
// licence, then the name, version and full licence text of every npm package whose code is in the bundle, so the MIT
// and other notices ship with every copy of the site.
const mitText = (holder: string) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`

const WORKER_ONLY = ['manifold-3d']

function notices(): Plugin {
  return {
    name: 'third-party-notices',
    apply: 'build',
    generateBundle(_, bundle) {
      const dirs = new Set<string>()
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        for (const raw of Object.keys(chunk.modules)) {
          // Rollup's helper modules start with a zero byte; some ids carry a query.
          const id = raw.replace(/^\0/, '').split('?')[0]
          const at = id.lastIndexOf('/node_modules/')
          if (at < 0) continue
          const rest = id.slice(at + 14).split('/')
          dirs.add(id.slice(0, at + 14) + (rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]))
        }
      }
      // Workers are bundled on their own; their packages are among these, since the page imports the same ones.
      const parts = [readFileSync('notices-header.txt', 'utf8'), '\n----- pmp-library -----\n\n' + readFileSync('src/engine/LICENSE-pmp-library.txt', 'utf8'),
        '\n----- hippo-pipe (vendor/hippo-pipe) -----\n\n' + readFileSync('vendor/hippo-pipe/LICENSE', 'utf8')]
      // Packages only a worker loads, which this bundle doesn't see: Manifold, in the mesh worker (1.12).
      for (const name of WORKER_ONLY) dirs.add(join(process.cwd(), 'node_modules', name))
      for (const dir of [...dirs].sort()) {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string; author?: string | { name: string } }
        const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE'].map(f => join(dir, f)).find(f => existsSync(f))
        // A package without a licence file (such as @react-three/fiber) gets the text its package names, with its author.
        const author = typeof pkg.author === 'string' ? pkg.author.replace(/\s*[(<].*$/, '') : pkg.author?.name
        if (!file && pkg.license !== 'MIT') this.error(`${pkg.name} has no licence file and isn't MIT: add its notice to notices-header.txt.`)
        const text = file ? readFileSync(file, 'utf8') : mitText(`${author ?? pkg.name} and the ${pkg.name} contributors`)
        parts.push(`\n----- ${pkg.name} ${pkg.version} (${pkg.license ?? 'see its package'}) -----\n\n${text}`)
      }
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: parts.join('\n') })
    },
  }
}

// The engine's and Manifold's scripts (Emscripten's) import node:module only when they run in Node, never in a browser.
// The workers' bundles get a stub for it, before Vite's own resolver would leave it out with a warning (one per script
// and worker, since 1.0); tests run in Node and keep the real one.
function nodeModuleStub(): Plugin {
  const stub = '\0node-module-stub'
  return {
    name: 'node-module-stub',
    apply: 'build',
    enforce: 'pre',
    resolveId: source => (source === 'node:module' ? stub : null),
    load: id => (id === stub ? 'export function createRequire() { throw new Error("node:module isn’t in the browser.") }' : null),
  }
}

export default defineConfig({
  // Relative asset paths, so the built site works from any address: a GitHub Pages
  // subfolder such as /growth-studio/, another host, or a custom domain.
  base: './',
  plugins: [react(), notices()],
  // Manifold (1.12) finds its wasm next to its own script; pre-bundling would move the script away from it.
  optimizeDeps: { exclude: ['manifold-3d'] },
  worker: { plugins: () => [nodeModuleStub()], rollupOptions: { output: { inlineDynamicImports: true } } },
  test: {
    environment: 'node',
    // Only the app's tests; scratch scripts in local/ (gitignored) stay out.
    include: ['src/**/*.test.ts'],
    // Engine tests run real remeshes; CI machines take about twice as long as a laptop.
    testTimeout: 30_000,
  },
})
