// For tests: remeshes run in a thread of their own with a time limit, so an engine that hangs fails its test instead
// of stopping the whole run (nothing in the same thread can interrupt it). The thread loads the app's own remesh.ts
// through Vite, as Vitest does, with a new engine, and runs the cases in order.
import { Worker } from 'node:worker_threads'
import type { BitCase } from './bitShapes'
import type { RemeshResult } from './remesh'

const THREAD = `
const { parentPort, workerData } = require('node:worker_threads')
import('vite').then(async ({ createServer }) => {
  const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } })
  const { remesh, loadEngine } = await server.ssrLoadModule('/src/mesh/remesh.ts')
  await loadEngine()
  for (const c of workerData) {
    parentPort.postMessage({ started: true })
    try { parentPort.postMessage({ result: await remesh(c.mesh, c.settings, c.keep) }) } catch (e) { parentPort.postMessage({ error: e.message }) }
  }
  await server.close()
})`

// Each case's result, or what it was refused with; "hung" for one that ran past the limit, and the rest aren't run.
export function remeshApart(cases: BitCase[], seconds: number): Promise<(RemeshResult | string)[]> {
  return new Promise((resolve, reject) => {
    const out: (RemeshResult | string)[] = [], thread = new Worker(THREAD, { eval: true, workerData: cases })
    let limit: ReturnType<typeof setTimeout> | undefined
    const end = () => { clearTimeout(limit); void thread.terminate().then(() => resolve(out)) }
    thread.on('error', reject)
    thread.on('message', (m: { started?: true; result?: RemeshResult; error?: string }) => {
      clearTimeout(limit)
      if (m.started) { limit = setTimeout(() => { out.push('hung'); end() }, seconds * 1000); return }
      out.push(m.result ?? m.error ?? 'nothing')
      if (out.length === cases.length) end()
    })
  })
}
