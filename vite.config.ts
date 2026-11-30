import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// Writes THIRD-PARTY-NOTICES.txt into the build: notices-header.txt (the engine and the STEP reader), then pmp-library's
// licence, then the name, version and full licence text of every npm package whose code is in the bundle, so the MIT
// and other notices ship with every copy of the site.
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
      const parts = [readFileSync('notices-header.txt', 'utf8'), '\n----- pmp-library -----\n\n' + readFileSync('src/engine/LICENSE-pmp-library.txt', 'utf8')]
      for (const dir of [...dirs].sort()) {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string }
        const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE'].map(f => join(dir, f)).find(f => existsSync(f))
        parts.push(`\n----- ${pkg.name} ${pkg.version} (${pkg.license ?? 'see its package'}) -----\n\n${file ? readFileSync(file, 'utf8') : `No licence file; see ${dirname(join(dir, 'package.json'))}.`}`)
      }
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: parts.join('\n') })
    },
  }
}

export default defineConfig({
  // Relative asset paths, so the built site works from any address: a GitHub Pages
  // subfolder such as /growth-studio/, another host, or a custom domain.
  base: './',
  plugins: [react(), notices()],
  test: {
    environment: 'node',
    // Only the app's tests; scratch scripts in local/ (gitignored) stay out.
    include: ['src/**/*.test.ts'],
    // Engine tests run real remeshes; CI machines take about twice as long as a laptop.
    testTimeout: 30_000,
  },
})
