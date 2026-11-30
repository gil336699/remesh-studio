// The mesh worker owns the mesh: it reads and cleans files, runs the remesh engine and the checks, and writes exports,
// so the page never waits on them. It holds the cleaned original and the latest result. The page keeps copies of
// both, so when it stops a remesh by ending this worker, a new one is given them back.
import { clean } from '../mesh/clean'
import { exportObj, exportStl } from '../mesh/export'
import { backDistance, faceNormal, measure, smallestAngles, THIN_DEG, wallCheck } from '../mesh/quality'
import { readMeshFile } from '../mesh/read'
import { remesh } from '../mesh/remesh'
import { sampleVase } from '../mesh/samples'
import { edgeUse } from '../mesh/meshCheck'
import type { Mesh } from '../mesh/types'
import type { Reply, Request, ViewMesh } from './messages'

let original: Mesh | null = null
let result: Mesh | null = null
let resultSize = 0
let sharpAngle = 30

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer)

function view(m: Mesh, flagged: number[] = []): ViewMesh {
  const P = m.positions, n = P.length / 3
  const { faces } = edgeUse(m.indices, n)
  const cos = Math.cos(sharpAngle * Math.PI / 180)
  const sharp: number[] = [], rims: number[] = []
  for (const [key, list] of faces) {
    const a = Math.floor(key / n), b = key % n
    const seg = [P[3 * a], P[3 * a + 1], P[3 * a + 2], P[3 * b], P[3 * b + 1], P[3 * b + 2]]
    if (list.length === 1) rims.push(...seg)
    else if (list.length === 2) {
      const u = faceNormal(m, list[0]), w = faceNormal(m, list[1])
      if (u[0] * w[0] + u[1] * w[1] + u[2] * w[2] < cos) sharp.push(...seg)
    }
  }
  const flags = new Uint8Array(m.indices.length / 3)
  smallestAngles(m).forEach((a, f) => { if (a < THIN_DEG) flags[f] = 1 })
  for (const f of flagged) flags[f] = 2
  return { positions: Float32Array.from(P), indices: m.indices.slice(), sharp: Float32Array.from(sharp), rims: Float32Array.from(rims), flags }
}

const transferOf = (v: ViewMesh) => [v.positions.buffer, v.indices.buffer, v.sharp.buffer, v.rims.buffer, v.flags.buffer]

function opened(id: number, name: string, mesh: Mesh, gap: number) {
  const { mesh: cleaned, report } = clean(mesh, gap)
  original = cleaned
  result = null
  const v = view(cleaned)
  post({ type: 'opened', id, name, report, measure: measure(cleaned, sharpAngle), view: v, original: copy(cleaned) }, transferOf(v))
}

const copy = (m: Mesh): Mesh => ({ positions: m.positions.slice(), indices: m.indices.slice() })

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data
  try {
    if (req.type === 'open') { sharpAngle = req.sharpAngle; opened(req.id, req.name, readMeshFile(req.buffer, req.name), req.gap) }
    else if (req.type === 'sample') { sharpAngle = req.sharpAngle; opened(req.id, 'Sample vase.stl', sampleVase(), req.gap) }
    else if (req.type === 'restore') {
      original = req.original; result = req.result; sharpAngle = req.sharpAngle
      post({ type: 'done', id: req.id })
    } else if (req.type === 'remesh') {
      if (!original) throw new Error('Open a model first.')
      sharpAngle = req.settings.sharpAngle
      const out = await remesh(original, req.settings, null, (pass, passes) => post({ type: 'progress', id: req.id, pass, passes }))
      const check = wallCheck(original, out.mesh, req.settings.size)
      const back = backDistance(original, out.mesh)
      result = out.mesh
      resultSize = req.settings.size
      const v = view(out.mesh, check.flagged)
      post({
        type: 'remeshed', id: req.id, measure: measure(out.mesh, sharpAngle), view: v, result: copy(out.mesh), ms: out.ms,
        check: { facingAway: check.facingAway, far: check.far, maxGap: check.maxGap, limit: check.limit, back }, size: req.settings.size,
      }, transferOf(v))
    } else if (req.type === 'export') {
      const mesh = result ?? original
      if (!mesh) throw new Error('Open a model first.')
      const base = req.name.replace(/\.(stl|obj)$/i, '') + (result ? ' remeshed' : '')
      if (req.format === 'stl') {
        const data = exportStl(mesh, base)
        post({ type: 'exported', id: req.id, data, filename: `${base}.stl` }, [data])
      } else {
        post({ type: 'exported', id: req.id, data: exportObj(mesh, { version: req.version, splitLength: result ? resultSize : null }), filename: `${base}.obj` })
      }
    }
  } catch (error) {
    post({ type: 'error', id: req.id, message: error instanceof Error ? error.message : String(error) })
  }
}
