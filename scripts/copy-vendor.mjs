// Copies occt-import-js (LGPL-2.1) unmodified into public/vendor/occt-import-js/, with both license texts, so the
// site serves it as separate files loaded only when a STEP file is opened. Runs before dev and build.
import { copyFileSync, mkdirSync } from 'node:fs'
const from = 'node_modules/occt-import-js/dist/', to = 'public/vendor/occt-import-js/'
mkdirSync(to, { recursive: true })
for (const f of ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt-import-js.txt', 'license.occt.txt']) copyFileSync(from + f, to + f)
