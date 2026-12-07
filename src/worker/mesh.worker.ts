// The mesh worker owns the mesh: it reads and cleans files, edits them, runs the remesh engine, the checks and
// recipes, and writes exports, so the page never waits on them. The state lives in a Session (session.ts). The page
// keeps copies of what it needs, so when it stops a remesh by ending this worker, a new one is given them back.
import { shapeNote, stretchOf } from '../mesh/remesh'
import { engineMessage } from './engineMessage'
import { scaleAlong, stretchDirection } from '../mesh/stretch'
import { cellWalls, exportCellsObj, makeCells, type Cells } from '../mesh/cells'
import { exportObj, exportStl } from '../mesh/export'
import { fnv, meshHash } from '../mesh/hash'
import { edgeUse } from '../mesh/meshCheck'
import { faceNormal, measure, sectionX, smallestAngles, THIN_DEG, thinnestWall } from '../mesh/quality'
import { readMeshFile } from '../mesh/read'
import type { Source } from '../mesh/recipe'
import { sampleVase } from '../mesh/samples'
import type { Mesh } from '../mesh/types'
import type { Edited, Remeshed, Reply, Request, ViewMesh } from './messages'
import { Session, type RemeshOutcome, type Remesher } from './session'
import type { RemeshResult } from '../mesh/remesh'
import { buildScaffold, type Built } from '../scaffold/build'
import { MAX_STEP_FACES, STEP_FACE_BYTES, tubeMeshes, tubeStep, type TubePart } from '../scaffold/tubes'
import { solidOn } from '../scaffold/solid'
import { fuseScaffold } from '../scaffold/fuse'

// The engine runs in a worker of its own. Stop ends it, and the remesh waiting on it fails with "Stopped.", while this
// worker keeps the model and its undo history.
let engine: Worker | null = null
let failPending: ((e: Error) => void) | null = null
const engineRemesh: Remesher = (mesh, settings, keep, onProgress) => new Promise((resolve, reject) => {
  engine ??= new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
  failPending = reject
  engine.onmessage = (e: MessageEvent<{ type: 'progress'; pass: number; passes: number; points: number } | { type: 'done'; result: RemeshResult } | { type: 'error'; message: string }>) => {
    const m = e.data
    if (m.type === 'progress') onProgress?.(m.pass, m.passes, m.points)
    else { failPending = null; if (m.type === 'done') resolve(m.result); else reject(new Error(m.message)) }
  }
  engine.onerror = ev => { failPending = null; engine?.terminate(); engine = null; reject(new Error(`The remesh engine stopped: ${ev.message || 'it could not start'}.`)) }
  engine.postMessage(engineMessage(mesh, settings, keep ?? null))
})
const session = new Session(engineRemesh)
let sharpAngle = 30
// The cells of the mesh shown (the model as edited, or the remesh), made once per mesh and sharp-edge angle (null:
// Sharp edges off).
let cached: { mesh: Mesh; angle: number | null; cells: Cells } | null = null
function currentCells(of: 'model' | 'result', angle: number | null): Cells {
  const mesh = of === 'model' ? session.model : session.result ?? session.model
  if (!mesh) throw new Error('Open a model first.')
  if (!cached || cached.mesh !== mesh || cached.angle !== angle) cached = { mesh, angle, cells: makeCells(mesh, angle) }
  return cached.cells
}

// The last scaffold built: its pipes' nets, which the exports subdivide (or write as NURBS) at their own detail.
let scaffold: (Built & { base: string }) | null = null
// The view subdivides a scaffold's net twice, or once, to stay within this many triangles (once is enough for smooth
// joints; the bare net's limit points look lumpy, so that is only the last resort, for nets too big for once).
const VIEW_TRIANGLES = 6_000_000

// Parts as one mesh, for STL.
function joined(parts: TubePart[]): Mesh {
  const nv = parts.reduce((n, p) => n + p.positions.length / 3, 0), nf = parts.reduce((n, p) => n + p.indices.length / 3, 0)
  const positions = new Float64Array(nv * 3), indices = new Uint32Array(nf * 3)
  let v = 0, f = 0
  for (const p of parts) { positions.set(p.positions, v * 3); for (let i = 0; i < p.indices.length; i++) indices[f * 3 + i] = p.indices[i] + v; v += p.positions.length / 3; f += p.indices.length / 3 }
  return { positions, indices }
}
// Parts as an OBJ, each its own object, in mm.
function partsObj(parts: TubePart[], version: string): string {
  const out = [`# Remesh Studio ${version}, scaffold pipes (MultiPipe)`, '# units mm, Z up']
  let base = 1
  for (const p of parts) {
    out.push(`o ${p.name}`)
    for (let i = 0; i < p.positions.length; i += 3) out.push(`v ${+p.positions[i].toPrecision(8)} ${+p.positions[i + 1].toPrecision(8)} ${+p.positions[i + 2].toPrecision(8)}`)
    for (let i = 0; i < p.indices.length; i += 3) out.push(`f ${p.indices[i] + base} ${p.indices[i + 1] + base} ${p.indices[i + 2] + base}`)
    base += p.positions.length / 3
  }
  return out.join('\n') + '\n'
}

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer)
const copy = (m: Mesh): Mesh => ({ positions: m.positions.slice(), indices: m.indices.slice(), ...(m.cad ? { cad: m.cad.slice() } : {}) })

// angles: each triangle's smallest angle, when not m's own (a stretched remesh, see remeshedReply).
// sharpPairs: the sharp edges to draw, instead of those bending more than the angle (a stretched remesh).
function view(m: Mesh, flagged: Iterable<number> = [], angles: Float64Array = smallestAngles(m), sharpPairs?: Uint32Array): ViewMesh {
  const P = m.positions, n = P.length / 3
  const { faces } = edgeUse(m.indices, n)
  const cos = Math.cos(sharpAngle * Math.PI / 180)
  const sharp: number[] = [], rims: number[] = []
  const given = sharpPairs ? new Set<number>() : null
  if (sharpPairs && given) for (let k = 0; k < sharpPairs.length; k += 2) { const a = sharpPairs[k], b = sharpPairs[k + 1]; given.add(a < b ? a * n + b : b * n + a) }
  for (const [key, list] of faces) {
    const a = Math.floor(key / n), b = key % n
    const seg = [P[3 * a], P[3 * a + 1], P[3 * a + 2], P[3 * b], P[3 * b + 1], P[3 * b + 2]]
    if (list.length === 1) rims.push(...seg)
    else if (list.length === 2) {
      const u = faceNormal(m, list[0]), w = faceNormal(m, list[1])
      // A face with no area has no direction, so it never makes a sharp edge.
      if (given ? given.has(key) : (u[0] || u[1] || u[2]) && (w[0] || w[1] || w[2]) && u[0] * w[0] + u[1] * w[1] + u[2] * w[2] < cos) sharp.push(...seg)
    }
  }
  const flags = new Uint8Array(m.indices.length / 3)
  angles.forEach((a, f) => { if (a < THIN_DEG) flags[f] = 1 })
  for (const f of flagged) flags[f] = 2
  return { positions: Float32Array.from(P), indices: m.indices.slice(), sharp: Float32Array.from(sharp), rims: Float32Array.from(rims), flags }
}
const transferOf = (v: ViewMesh) => [v.positions.buffer, v.indices.buffer, v.sharp.buffer, v.rims.buffer, v.flags.buffer, ...(v.gaps ? [v.gaps.buffer] : [])]

function opened(id: number, name: string, mesh: Mesh, source: Source, gap: number, extra: { cadFaces: number; bodies: number; readMs: number | null }) {
  scaffold = null
  const report = session.open(mesh, source, gap)
  const m = session.model!, v = view(m)
  post({ type: 'opened', id, name, report, measure: measure(m, sharpAngle), view: v, original: copy(m), wall: thinnestWall(m), source, ...extra }, transferOf(v))
}

// The pipes, fused with the solid faces' plate when there is one (1.12): one closed shell, as the view shows and the
// file holds.
async function withPlate(built: { plate?: Built['plate'] }, parts: TubePart[]): Promise<{ parts: TubePart[]; ms: number; pieces?: number; floating?: number }> {
  if (!built.plate) return { parts, ms: 0 }
  const f = await fuseScaffold(parts, built.plate.pieces, built.plate.bed, built.plate.crumb)
  return { parts: [f.part], ms: f.ms, pieces: f.pieces, floating: f.floating }
}

function editedReply(id: number, message: string): [Edited, Transferable[]] {
  const m = session.model!, v = view(m)
  return [{
    type: 'edited', id, measure: measure(m, sharpAngle), view: v, original: copy(m), keep: session.keep.slice(), sizes: session.sizes.slice(), solid: session.solid.slice(), selection: session.selection.slice(),
    message, resultKept: !!session.result, canUndo: session.history.length > 0, canRedo: session.future.length > 0, wall: thinnestWall(m), steps: structuredClone(session.steps), unit: session.unit, report: session.report ?? undefined, opened: copy(session.opened!),
  }, transferOf(v)]
}

function remeshedReply(id: number, r: RemeshOutcome, size: number): [Remeshed, Transferable[]] {
  // Stretched triangles are long by design, so a triangle counts as thin only if it is thin both as it is and squeezed
  // back, where the remesh made it even: its smallest angle is the larger of the two. Kept faces, split evenly as they
  // are, would look thin squeezed back.
  const st = stretchOf(r.settings)
  const own = smallestAngles(r.out.mesh)
  const angles = st ? (() => {
    const sq = smallestAngles({ positions: scaleAlong(r.out.mesh.positions, stretchDirection(st), 1 / st.ratio), indices: r.out.mesh.indices })
    return own.map((a, f) => Math.max(a, sq[f]))
  })() : own
  // Its sharp lines are the engine's: stretched back, long triangles on a round wall meet at angles that read as sharp.
  const v = { ...view(r.out.mesh, r.check.flagged, angles, st ? r.out.features : undefined), gaps: r.gaps.slice() }
  const m = measure(r.out.mesh, sharpAngle, st ? r.out.features : undefined)
  if (st) {
    const histogram = new Array(12).fill(0)
    let thin = 0
    for (const a of angles) { histogram[Math.min(11, Math.floor(a / 5))]++; if (a < THIN_DEG) thin++ }
    m.thinShare = angles.length ? thin / angles.length : 0; m.histogram = histogram.map(h => h / (angles.length || 1))
  }
  return [{
    type: 'remeshed', id, measure: m, view: v, result: copy(r.out.mesh), ms: r.out.ms,
    check: { flagged: r.check.flagged.length, crossings: r.crossings, facingAway: r.check.facingAway, far: r.check.far, maxGap: r.gaps.reduce((a, g) => Math.max(a, g), 0), limit: r.check.limit, back: r.back }, size, steps: structuredClone(session.steps), retried: r.retried, settings: r.settings,
  }, transferOf(v)]
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data
  try {
    if (req.type === 'open') {
      sharpAngle = req.sharpAngle
      const kind = req.name.toLowerCase().endsWith('.obj') ? 'obj' : 'stl'
      const source: Source = { name: req.name, kind, bytes: req.buffer.byteLength, hash: fnv(new Uint8Array(req.buffer)), units: 'mm' }
      opened(req.id, req.name, readMeshFile(req.buffer, req.name), source, req.gap, { cadFaces: 0, bodies: 0, readMs: null })
    } else if (req.type === 'openStep') {
      sharpAngle = req.sharpAngle
      opened(req.id, req.name, req.read.mesh, req.read.source, req.gap, { cadFaces: req.read.cadFaces, bodies: req.read.bodies, readMs: req.read.ms })
    } else if (req.type === 'sample') {
      sharpAngle = req.sharpAngle
      const mesh = sampleVase()
      opened(req.id, 'Sample vase.stl', mesh, { name: 'Sample vase.stl', kind: 'sample', bytes: 0, hash: meshHash(mesh), units: 'mm' }, req.gap, { cadFaces: 0, bodies: 0, readMs: null })
    } else if (req.type === 'restore') {
      sharpAngle = req.sharpAngle
      session.restore({ unit: req.unit, opened: req.opened, model: req.original, result: req.result, flagged: req.flagged, keep: req.keep, sizes: req.sizes, resultSettings: req.resultSettings, steps: req.steps, size: req.size, source: req.source, gap: req.gap })
      post({ type: 'done', id: req.id })
    } else if (req.type === 'select') {
      const s = session.select(req.op, req)
      post({ type: 'selection', id: req.id, selection: s.selection.slice(), count: s.count, area: s.area })
    } else if (req.type === 'edit' || req.type === 'undo' || req.type === 'redo' || req.type === 'units') {
      const message = req.type === 'edit' ? session.edit(req.op) : req.type === 'units' ? session.setUnits(req.unit) : session.undo(req.type === 'redo')
      post(...editedReply(req.id, message))
    } else if (req.type === 'section') {
      if (!session.model) throw new Error('Open a model first.')
      const original = sectionX(session.model, req.offset)
      const cut = session.result ? sectionX(session.result, req.offset, session.resultFlagged) : null
      post({ type: 'section', id: req.id, original, result: cut }, cut ? [original.buffer, cut.buffer] : [original.buffer])
    } else if (req.type === 'remesh') {
      sharpAngle = req.settings.sharpAngle
      const r = await session.remesh(req.settings, (pass, passes, retrying) => post({ type: 'progress', id: req.id, pass, passes, retrying }))
      post(...remeshedReply(req.id, r, req.settings.size))
    } else if (req.type === 'run') {
      const report = await session.run(req.recipe, req.from, (step, steps, pass, passes) => post({ type: 'progress', id: req.id, pass, passes, step, steps }))
      const [edited, t1] = editedReply(req.id, report.message)
      const last = report.remeshed && session.result ? remeshedReply(req.id, report.remeshed, session.resultSize) : null
      post({ type: 'ran', id: req.id, edited, remeshed: last ? last[0] : null, ran: report.ran, total: report.total, stoppedAt: report.stoppedAt, message: report.message }, [...t1, ...(last ? last[1] : [])])
    } else if (req.type === 'stop') {
      engine?.terminate(); engine = null
      failPending?.(new Error('Stopped.')); failPending = null
      post({ type: 'done', id: req.id })
    } else if (req.type === 'cells') {
      const c = currentCells(req.of, req.sharpAngle), walls = cellWalls(c)
      post({ type: 'cells', id: req.id, walls, count: c.cells.length }, [walls.buffer])
    } else if (req.type === 'scaffold') {
      if (!session.model) throw new Error('Open a model first.')
      const own = req.cellRemesh && req.settings.kind !== 'inside'
      const source = own ? 'own' : req.of === 'result' && session.result ? 'result' : 'model'
      if (own) post({ type: 'progress', id: req.id, pass: 0, passes: 10 })
      const surface = own ? await session.cellMesh(req.cellRemesh!, (pass, passes) => post({ type: 'progress', id: req.id, pass, passes })) : source === 'result' ? session.result! : session.model
      // Solid faces (1.12), painted on the model: on the surface the cells come from, the model face nearest each.
      const solidFaces = req.settings.kind !== 'inside' && session.solid.some(x => x) ? solidOn(session.model, session.solid, surface) : null
      const built = buildScaffold(req.settings, surface, session.model, req.sharpAngle, solidFaces)
      const quads = built.nets.reduce((n, p) => n + p.net.quads.length / 4, 0)
      // The fuse is part of the wait, so the time said includes it (a cup's floor: 0.2 s of curves, 12 s of fusing).
      const tubes = tubeMeshes(built.nets, 2, VIEW_TRIANGLES).parts
      if (built.plate) post({ type: 'progress', id: req.id, pass: 0, passes: 0, fusing: true })
      const fused = await withPlate(built, tubes), parts = fused.parts
      // Fused, the nets are one shell: its pieces replace theirs (Woven's two nets said "both stand on the bed").
      if (built.stats.solid) { built.stats.solid.ms = fused.ms; built.stats.pieces = [fused.pieces ?? 1]; built.stats.floating = fused.floating ?? 0 }
      scaffold = { ...built, base: '' }
      post({ type: 'scaffolded', id: req.id, parts, stats: built.stats, quads, ms: built.ms + fused.ms, source, cellTriangles: surface.indices.length / 3 }, parts.flatMap(p => [p.positions.buffer, p.indices.buffer]))
    } else if (req.type === 'export' && req.format.startsWith('scaffold')) {
      if (!scaffold) throw new Error('Build the scaffold first.')
      const name = `${req.name.replace(/\.(stl|obj|step|stp)$/i, '')} scaffold`
      if (req.format === 'scaffold-step') {
        if (scaffold.plate) throw new Error('STEP can’t hold solid faces fused with the pipes yet: export STL or OBJ, which do.')
        const faces = scaffold.nets.reduce((n, p) => n + p.net.quads.length / 4, 0)
        if (faces > MAX_STEP_FACES) throw new Error(`The STEP would be ${faces.toLocaleString('en-US')} NURBS faces, about ${Math.round(faces * STEP_FACE_BYTES / 1e6)} MB, more than CAD apps open in reasonable time (${MAX_STEP_FACES.toLocaleString('en-US')} at most). Use larger cells, or export STL.`)
        const { chunks, stats } = tubeStep(scaffold.nets, name)
        post({ type: 'exported', id: req.id, data: new Blob(chunks, { type: 'model/step' }), filename: `${name}.step`, note: `${stats.faces.toLocaleString('en-US')} NURBS faces in ${stats.solids} closed ${stats.solids === 1 ? 'solid' : 'solids'}` })
      } else {
        const tubes = tubeMeshes(scaffold.nets, req.levels ?? 2), levels = tubes.levels, parts = (await withPlate(scaffold, tubes.parts)).parts
        const triangles = parts.reduce((n, p) => n + p.indices.length / 3, 0)
        const note = `${triangles.toLocaleString('en-US')} triangles, subdivided ${levels === 1 ? 'once' : `${levels} times`}${scaffold.plate ? ', fused with the solid faces into one shell' : ''}`
        if (req.format === 'scaffold-stl') { const data = exportStl(joined(parts), name); post({ type: 'exported', id: req.id, data, filename: `${name}.stl`, note }, [data]) }
        else post({ type: 'exported', id: req.id, data: partsObj(parts, req.version), filename: `${name}.obj`, note })
      }
    } else if (req.type === 'export') {
      const mesh = session.result ?? session.model
      if (!mesh) throw new Error('Open a model first.')
      const base = req.name.replace(/\.(stl|obj|step|stp)$/i, '') + (session.result ? ' remeshed' : '')
      if (req.format === 'cells') {
        const of = req.of ?? 'result', c = currentCells(of, req.sharpAngle ?? sharpAngle)
        const remeshed = of === 'result' && session.result
        const name = req.name.replace(/\.(stl|obj|step|stp)$/i, '') + (remeshed ? ' remeshed' : '')
        post({ type: 'exported', id: req.id, data: exportCellsObj(c, { version: req.version, size: remeshed ? session.resultSize : null, shape: remeshed ? shapeNote(session.resultSettings) : null }), filename: `${name} cells.obj`, cells: c.cells.length })
      } else if (req.format === 'stl') {
        const data = exportStl(mesh, base)
        post({ type: 'exported', id: req.id, data, filename: `${base}.stl` }, [data])
      } else {
        post({ type: 'exported', id: req.id, data: exportObj(mesh, { version: req.version, splitLength: session.result ? session.resultSize : null, shape: session.result ? shapeNote(session.resultSettings) : null }), filename: `${base}.obj` })
      }
    }
  } catch (error) {
    post({ type: 'error', id: req.id, message: error instanceof Error ? error.message : String(error) })
  }
}
