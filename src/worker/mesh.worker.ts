// The mesh worker owns the mesh: it reads and cleans files, edits them, runs the remesh engine and the checks, and
// writes exports, so the page never waits on them. It holds the model (as opened, then as edited), which faces are
// selected and which are kept, an undo history of edits, and the latest remesh result. The page keeps copies of the
// model, the kept faces and the result, so when it stops a remesh by ending this worker, a new one is given them back
// (the undo history starts again then).
import { clean } from '../mesh/clean'
import { brush, centroid, deleteFaces, faceNeighbours, flatArea, grow, invert, keptPoints, selectionArea, shrink, topFlatArea } from '../mesh/edit'
import { exportObj, exportStl } from '../mesh/export'
import { backDistance, FaceGrid, faceNormal, measure, sectionX, smallestAngles, THIN_DEG, thinnestWall, wallCheck } from '../mesh/quality'
import { readMeshFile } from '../mesh/read'
import { remesh } from '../mesh/remesh'
import { sampleVase } from '../mesh/samples'
import { edgeUse } from '../mesh/meshCheck'
import type { Mesh } from '../mesh/types'
import type { Reply, Request, ViewMesh, Wall } from './messages'

type State = { model: Mesh; keep: Uint8Array }
let model: Mesh | null = null
let keep: Uint8Array = new Uint8Array(0)
let selection: Uint8Array = new Uint8Array(0)
let neighbours: number[][] | null = null
let history: State[] = []
let future: State[] = []
let result: Mesh | null = null
let resultFlagged = new Set<number>()
let resultSize = 0
let sharpAngle = 30

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer)
const copy = (m: Mesh): Mesh => ({ positions: m.positions.slice(), indices: m.indices.slice() })
const nb = () => (neighbours ??= faceNeighbours(model!))

function view(m: Mesh, flagged: Iterable<number> = []): ViewMesh {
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
const wallOf = (m: Mesh): Wall => thinnestWall(m)

function setModel(m: Mesh, k: Uint8Array) {
  model = m; keep = k; selection = new Uint8Array(m.indices.length / 3); neighbours = null
  result = null; resultFlagged = new Set()
}

function opened(id: number, name: string, mesh: Mesh, gap: number) {
  const { mesh: cleaned, report } = clean(mesh, gap)
  setModel(cleaned, new Uint8Array(cleaned.indices.length / 3))
  history = []; future = []
  const v = view(cleaned)
  post({ type: 'opened', id, name, report, measure: measure(cleaned, sharpAngle), view: v, original: copy(cleaned), wall: wallOf(cleaned) }, transferOf(v))
}

function edited(id: number, message: string) {
  const v = view(model!)
  post({
    type: 'edited', id, measure: measure(model!, sharpAngle), view: v, original: copy(model!), keep: keep.slice(), selection: selection.slice(),
    message, canUndo: history.length > 0, canRedo: future.length > 0, wall: wallOf(model!),
  }, transferOf(v))
}

const remember = () => { history.push({ model: model!, keep }); if (history.length > 50) history.shift(); future = [] }
const count = (s: Uint8Array) => s.reduce((a, b) => a + b, 0)
const area = (a: number) => `${(a / 100).toLocaleString('en-US', { maximumFractionDigits: a < 1000 ? 2 : 1 })} cm²`

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data
  try {
    if (req.type === 'open') { sharpAngle = req.sharpAngle; opened(req.id, req.name, readMeshFile(req.buffer, req.name), req.gap) }
    else if (req.type === 'sample') { sharpAngle = req.sharpAngle; opened(req.id, 'Sample vase.stl', sampleVase(), req.gap) }
    else if (req.type === 'restore') {
      setModel(req.original, req.keep); result = req.result; sharpAngle = req.sharpAngle; resultSize = req.size
      history = []; future = []
      post({ type: 'done', id: req.id })
    } else if (req.type === 'select') {
      if (!model) throw new Error('Open a model first.')
      const n = model.indices.length / 3
      if (req.op === 'brush') selection = brush(model, selection, req.point!, req.radius!, req.add !== false)
      else if (req.op === 'flat') {
        const next = req.add === false ? selection : selection.slice()
        for (const f of flatArea(model, req.face!, nb())) next[f] = req.add === false ? 0 : 1
        selection = next
      } else if (req.op === 'grow') selection = grow(model, selection, nb())
      else if (req.op === 'shrink') selection = shrink(model, selection, nb())
      else if (req.op === 'invert') selection = invert(selection)
      else if (req.op === 'clear') selection = new Uint8Array(n)
      else if (req.op === 'flagged') {
        // The model's faces under the flagged triangles of the last remesh, one ring wider.
        if (!result || !resultFlagged.size) throw new Error('Nothing is flagged.')
        const grid = new FaceGrid(model)
        const next = new Uint8Array(n)
        for (const f of resultFlagged) { const hit = grid.nearest(centroid(result, f)); if (hit.face >= 0) next[hit.face] = 1 }
        selection = grow(model, next, nb())
      }
      post({ type: 'selection', id: req.id, selection: selection.slice(), count: count(selection), area: selectionArea(model, selection) })
    } else if (req.type === 'edit') {
      if (!model) throw new Error('Open a model first.')
      if (req.op === 'openTop') {
        const top = topFlatArea(model, nb())
        if (!top) throw new Error('No flat top facing up was found. Use Brush or Flat area to pick the faces.')
        const sel = new Uint8Array(model.indices.length / 3)
        for (const f of top) sel[f] = 1
        const a = selectionArea(model, sel)
        remember()
        const out = deleteFaces(model, sel, keep)
        setModel(out.mesh, out.keep)
        edited(req.id, `Opened the top: ${out.deleted.toLocaleString('en-US')} faces removed, ${area(a)}. Remesh again to rebuild the triangles.`)
      } else if (req.op === 'delete') {
        const n = count(selection)
        if (!n) throw new Error('Select faces first.')
        const a = selectionArea(model, selection)
        remember()
        const out = deleteFaces(model, selection, keep)
        setModel(out.mesh, out.keep)
        edited(req.id, `Deleted ${n.toLocaleString('en-US')} faces, ${area(a)}. Remesh again to rebuild the triangles.`)
      } else {
        const n = count(selection)
        if (!n) throw new Error('Select faces first.')
        remember()
        const next = keep.slice()
        selection.forEach((s, f) => { if (s) next[f] = req.op === 'keep' ? 1 : 0 })
        const sel = selection
        setModel(model, next)
        selection = req.op === 'keep' ? new Uint8Array(sel.length) : sel
        edited(req.id, req.op === 'keep' ? `${n.toLocaleString('en-US')} faces will be kept as they are when you remesh.` : `${n.toLocaleString('en-US')} faces will be remeshed again.`)
      }
    } else if (req.type === 'undo' || req.type === 'redo') {
      const from = req.type === 'undo' ? history : future, to = req.type === 'undo' ? future : history
      const state = from.pop()
      if (!state) throw new Error(req.type === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.')
      to.push({ model: model!, keep })
      setModel(state.model, state.keep)
      edited(req.id, req.type === 'undo' ? 'Undone.' : 'Redone.')
    } else if (req.type === 'section') {
      if (!model) throw new Error('Open a model first.')
      const original = sectionX(model, req.offset)
      const cut = result ? sectionX(result, req.offset, resultFlagged) : null
      post({ type: 'section', id: req.id, original, result: cut }, cut ? [original.buffer, cut.buffer] : [original.buffer])
    } else if (req.type === 'remesh') {
      if (!model) throw new Error('Open a model first.')
      sharpAngle = req.settings.sharpAngle
      const out = await remesh(model, req.settings, keptPoints(model, keep), (pass, passes) => post({ type: 'progress', id: req.id, pass, passes }))
      const check = wallCheck(model, out.mesh, req.settings.size)
      const back = backDistance(model, out.mesh)
      result = out.mesh
      resultFlagged = new Set(check.flagged)
      resultSize = req.settings.size
      const v = view(out.mesh, check.flagged)
      post({
        type: 'remeshed', id: req.id, measure: measure(out.mesh, sharpAngle), view: v, result: copy(out.mesh), ms: out.ms,
        check: { facingAway: check.facingAway, far: check.far, maxGap: check.maxGap, limit: check.limit, back }, size: req.settings.size,
      }, transferOf(v))
    } else if (req.type === 'export') {
      const mesh = result ?? model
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
