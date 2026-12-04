// Copies occt-import-js (LGPL-2.1) unmodified into public/vendor/occt-import-js/, with both license texts, so the
// site serves it as separate files loaded only when a STEP file is opened. Runs before dev and build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
// The scaffold's pipes come from hippo-pipe, a git submodule: without it the build fails with a bare
// "Cannot find module", so say what to do.
if (!existsSync('vendor/hippo-pipe/src/multipipe.ts')) {
  console.error('hippo-pipe (vendor/hippo-pipe) is a git submodule and is missing. Run: git submodule update --init')
  process.exit(1)
}
const from = 'node_modules/occt-import-js/dist/', to = 'public/vendor/occt-import-js/'
mkdirSync(to, { recursive: true })
for (const f of ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt-import-js.txt', 'license.occt.txt']) copyFileSync(from + f, to + f)
