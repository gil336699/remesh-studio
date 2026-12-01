// The remesh engine's own worker, started by the mesh worker. Stop ends this worker only, so the mesh worker keeps
// the model, its edits and its undo history.
import { remesh } from '../mesh/remesh'
import type { EngineIn as In } from './engineMessage'
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t)

self.onmessage = async (e: MessageEvent<In>) => {
  try {
    const r = await remesh(e.data.mesh, e.data.settings, e.data.keep, (pass, passes, points) => post({ type: 'progress', pass, passes, points }))
    post({ type: 'done', result: r }, [r.mesh.positions.buffer, r.mesh.indices.buffer, r.sources.buffer, r.features.buffer])
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
