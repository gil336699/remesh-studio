// What the mesh worker holds while a model is open, as plain TypeScript so it can be tested without a worker: the
// model as opened and as edited, which faces are selected and kept, an undo history of edits, the latest remesh, and
// the recipe being recorded. Every edit and remesh adds a step to the recipe; selections are recorded as picks, rules
// that can find the same faces again in a changed file (see mesh/recipe.ts).
import { cadShape, cleanWithCad, findCadFace, trianglesOf } from '../mesh/cad'
import type { CleanReport } from '../mesh/clean'
import { brush, centroid, deleteFaces, faceNeighbours, flatArea, grow, invert, keptPoints, selectionArea, shrink, splitKeptEdges, topFlatArea } from '../mesh/edit'
import { meshHash } from '../mesh/hash'
import { sizeRange } from '../mesh/export'
import { backDistance, FaceGrid, faceNormal, measure, selfCrossings, wallCheck } from '../mesh/quality'
import type { Pick, Recipe, Source, Step } from '../mesh/recipe'
import { stepName } from '../mesh/recipe'
import { checkSize, remesh, type RemeshResult, type RemeshSettings } from '../mesh/remesh'
import type { Mesh } from '../mesh/types'

type V3 = [number, number, number]
type State = { model: Mesh; keep: Uint8Array; steps: Step[] }
export type SelectArgs = { point?: V3; radius?: number; add?: boolean; face?: number }
export type SelectOp = 'brush' | 'flat' | 'cad' | 'grow' | 'shrink' | 'invert' | 'clear' | 'flagged'
export type EditOp = 'delete' | 'keep' | 'unkeep' | 'openTop'
export type RemeshOutcome = { out: RemeshResult; check: ReturnType<typeof wallCheck>; back: number; crossings: number }
export type RunReport = { ran: number; total: number; stoppedAt: number | null; reason: string | null; message: string; remeshed: RemeshOutcome | null }

const fmtN = (n: number) => n.toLocaleString('en-US')
const faces = (n: number) => `${fmtN(n)} ${n === 1 ? 'face' : 'faces'}`
const cm2 = (a: number) => `${(a / 100).toLocaleString('en-US', { maximumFractionDigits: a < 1000 ? 2 : 1 })} cm²`
const count = (s: Uint8Array) => s.reduce((a, b) => a + b, 0)
const FLAT_FIND = 0.02  // a flat-area pick is looked for within 2 % of the model's size

// What runs the remesh engine: in tests the engine itself, in the app its own worker, so Stop can end it alone.
export type Remesher = typeof remesh

export class Session {
  constructor(private remesher: Remesher = remesh) {}

  model: Mesh | null = null
  opened: Mesh | null = null
  keep: Uint8Array = new Uint8Array(0)
  selection: Uint8Array = new Uint8Array(0)
  picks: Pick[] = []
  steps: Step[] = []
  history: State[] = []
  future: State[] = []
  result: Mesh | null = null
  resultFlagged = new Set<number>()
  resultSize = 0
  source: Source | null = null
  gap = 0.05
  private neighbours: number[][] | null = null
  // While a recipe runs, its edits make no undo steps of their own: one undo goes back to before the run.
  private running = false

  private nb() { return (this.neighbours ??= faceNeighbours(this.model!)) }
  private need() { if (!this.model) throw new Error('Open a model first.'); return this.model }

  setModel(m: Mesh, keep: Uint8Array) {
    this.model = m; this.keep = keep; this.selection = new Uint8Array(m.indices.length / 3); this.picks = []
    this.neighbours = null; this.result = null; this.resultFlagged = new Set()
  }

  open(mesh: Mesh, source: Source, gap: number): CleanReport {
    const { mesh: cleaned, report } = cleanWithCad(mesh, gap)
    this.setModel(cleaned, new Uint8Array(cleaned.indices.length / 3))
    this.opened = cleaned; this.source = source; this.gap = gap
    this.history = []; this.future = []; this.steps = []
    return report
  }

  // After Stop: the page gives back what it holds. The undo history starts again.
  restore(s: { opened: Mesh; model: Mesh; result: Mesh | null; flagged: number[]; keep: Uint8Array; steps: Step[]; size: number; source: Source | null; gap: number }) {
    this.setModel(s.model, s.keep)
    this.opened = s.opened; this.result = s.result; this.resultFlagged = new Set(s.flagged); this.resultSize = s.size; this.steps = s.steps; this.source = s.source; this.gap = s.gap
    this.history = []; this.future = []
  }

  private remember() {
    if (this.running) return
    this.history.push({ model: this.model!, keep: this.keep, steps: this.steps })
    if (this.history.length > 50) this.history.shift()
    this.future = []
  }

  select(op: SelectOp, a: SelectArgs = {}) {
    const m = this.need(), n = m.indices.length / 3, add = a.add !== false
    if (op === 'brush') {
      const next = brush(m, this.selection, a.point!, a.radius!, add)
      // The face under the pointer always counts, even a large CAD face whose corners and centre are out of reach.
      if (a.face !== undefined && a.face >= 0 && a.face < n) next[a.face] = add ? 1 : 0
      const changed: number[] = []
      next.forEach((s, f) => { if (s !== this.selection[f]) changed.push(f) })
      this.selection = next
      if (changed.length) {
        // One stroke sends many brush calls; they become one pick.
        const last = this.picks[this.picks.length - 1]
        if (last?.op === 'brush' && last.add === add) last.faces.push(...changed)
        else this.picks.push({ op: 'brush', add, faces: changed, model: meshHash(m) })
      }
    } else if (op === 'flat') {
      this.setFaces(flatArea(m, a.face!, this.nb()), add)
      this.picks.push({ op: 'flat', add, point: centroid(m, a.face!), normal: faceNormal(m, a.face!) })
    } else if (op === 'cad') {
      if (!m.cad) throw new Error('STEP files only: an STL or OBJ has no CAD faces. Use Flat area or Brush.')
      const id = m.cad[a.face!]
      if (id < 0) throw new Error('This face isn’t part of a CAD face.')
      this.setFaces(trianglesOf(m, id), add)
      this.picks.push({ op: 'cad', add, shape: cadShape(m, id)! })
    } else if (op === 'grow' || op === 'shrink' || op === 'invert') {
      this.selection = op === 'grow' ? grow(m, this.selection, this.nb()) : op === 'shrink' ? shrink(m, this.selection, this.nb()) : invert(this.selection)
      this.picks.push({ op })
    } else if (op === 'clear') { this.selection = new Uint8Array(n); this.picks = [] }
    else if (op === 'flagged') { this.selection = this.flaggedFaces(); this.picks = [{ op: 'flagged' }] }
    return { selection: this.selection, count: count(this.selection), area: selectionArea(m, this.selection) }
  }

  private setFaces(faces: number[], add: boolean) {
    const next = this.selection.slice()
    for (const f of faces) next[f] = add ? 1 : 0
    this.selection = next
  }

  // The model's faces under the flagged triangles of the last remesh, one ring wider.
  private flaggedFaces() {
    const m = this.need()
    if (!this.result || !this.resultFlagged.size) throw new Error('Nothing is flagged.')
    const grid = new FaceGrid(m), next = new Uint8Array(m.indices.length / 3)
    for (const f of this.resultFlagged) { const hit = grid.nearest(centroid(this.result, f)); if (hit.face >= 0) next[hit.face] = 1 }
    return grow(m, next, this.nb())
  }

  edit(op: EditOp): string {
    const m = this.need()
    if (op === 'openTop') {
      const top = topFlatArea(m, this.nb())
      if (!top) throw new Error('No flat top facing up was found. Use Brush or Flat area to pick the faces.')
      const sel = new Uint8Array(m.indices.length / 3)
      for (const f of top) sel[f] = 1
      const a = selectionArea(m, sel)
      const out = deleteFaces(m, sel, this.keep)
      this.remember()
      this.setModel(out.mesh, out.keep)
      this.steps = [...this.steps, { type: 'openTop' }]
      return `Opened the top: ${faces(out.deleted)} removed, ${cm2(a)}. Remesh again to rebuild the triangles.`
    }
    const n = count(this.selection)
    if (!n) throw new Error('Select faces first.')
    const step: Step = { type: op, picks: structuredClone(this.picks) }
    if (op === 'delete') {
      if (n === this.selection.length) throw new Error('That would delete every face. Leave some, or open another file.')
      const a = selectionArea(m, this.selection)
      const out = deleteFaces(m, this.selection, this.keep)
      this.remember()
      this.setModel(out.mesh, out.keep)
      this.steps = [...this.steps, step]
      return `Deleted ${faces(n)}, ${cm2(a)}. Remesh again to rebuild the triangles.`
    }
    this.remember()
    const next = this.keep.slice()
    this.selection.forEach((s, f) => { if (s) next[f] = op === 'keep' ? 1 : 0 })
    const sel = this.selection, picks = this.picks
    this.setModel(m, next)
    if (op === 'unkeep') { this.selection = sel; this.picks = picks }
    this.steps = [...this.steps, step]
    return op === 'keep' ? `${faces(n)} will be kept as ${n === 1 ? 'it is' : 'they are'} when you remesh.` : `${faces(n)} will be remeshed again.`
  }

  undo(redo = false): string {
    const from = redo ? this.future : this.history, to = redo ? this.history : this.future
    const state = from.pop()
    if (!state) throw new Error(redo ? 'Nothing to redo.' : 'Nothing to undo.')
    to.push({ model: this.model!, keep: this.keep, steps: this.steps })
    this.setModel(state.model, state.keep)
    this.steps = state.steps
    return redo ? 'Redone.' : 'Undone.'
  }

  async remesh(settings: RemeshSettings, onProgress?: (pass: number, passes: number) => void): Promise<RemeshOutcome> {
    const m = this.need()
    // Kept faces keep their surface exactly; their edges longer than the size are split first (see splitKeptEdges).
    checkSize(m, settings.size)
    const prep = splitKeptEdges(m, this.keep, settings.size)
    const locked = keptPoints(prep.mesh, prep.keep)
    const out = await this.remesher(prep.mesh, settings, locked, onProgress)
    // A triangle whose three corners are all kept points is the original surface, not something the remesh made, so
    // the check leaves it out (CAD needles' noisy normals would flag it as facing away).
    const I = out.mesh.indices, src = out.sources
    const keptCorner = (v: number) => !!locked && src[v] >= 0 && locked[src[v]] === 1
    const check = wallCheck(m, out.mesh, settings.size, locked ? f => keptCorner(I[3 * f]) && keptCorner(I[3 * f + 1]) && keptCorner(I[3 * f + 2]) : undefined)
    const back = backDistance(m, out.mesh)
    // Triangles that pass through each other are flagged too: Growth Studio won't grow a surface that crosses itself.
    const crossing = selfCrossings(out.mesh)
    const flagged = [...new Set([...check.flagged, ...crossing])].sort((a, b) => a - b)
    check.flagged = flagged
    this.result = out.mesh
    this.resultFlagged = new Set(flagged)
    this.resultSize = settings.size
    // Remeshing again with other settings replaces the last remesh step, so trying sizes doesn't pile up steps.
    const step: Step = { type: 'remesh', settings: { ...settings } }
    this.steps = this.steps[this.steps.length - 1]?.type === 'remesh' ? [...this.steps.slice(0, -1), step] : [...this.steps, step]
    return { out, check, back, crossings: crossing.length }
  }

  // Finds a step's faces in the model as it is now. Returns why not, in plain words, when a pick can't be found.
  applyPicks(picks: Pick[]): Uint8Array | string {
    const m = this.need(), n = m.indices.length / 3
    let sel: Uint8Array = new Uint8Array(n)
    const set = (faces: Iterable<number>, add: boolean) => { for (const f of faces) sel[f] = add ? 1 : 0 }
    let size = 0
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity
      for (let i = k; i < m.positions.length; i += 3) { lo = Math.min(lo, m.positions[i]); hi = Math.max(hi, m.positions[i]) }
      size += (hi - lo) ** 2
    }
    size = Math.sqrt(size)
    let grid: FaceGrid | null = null
    for (const p of picks) {
      if (p.op === 'brush') {
        if (p.model !== meshHash(m)) return 'The brush selection was made on another version of the file: pick again.'
        set(p.faces.filter(f => f < n), p.add)
      } else if (p.op === 'flat') {
        grid ??= new FaceGrid(m)
        const cos = Math.cos(Math.PI / 180)
        const hit = grid.nearestWhere(p.point, f => { const q = faceNormal(m, f); return q[0] * p.normal[0] + q[1] * p.normal[1] + q[2] * p.normal[2] >= cos }, FLAT_FIND * size)
        if (hit.face < 0) return 'The flat area isn’t there any more: pick again.'
        set(flatArea(m, hit.face, this.nb()), p.add)
      } else if (p.op === 'cad') {
        if (!m.cad) return 'The CAD face pick needs a STEP file.'
        const id = findCadFace(m, p.shape)
        if (id < 0) return 'No CAD face matches the one picked: pick again.'
        set(trianglesOf(m, id), p.add)
      } else if (p.op === 'grow') sel = grow(m, sel, this.nb())
      else if (p.op === 'shrink') sel = shrink(m, sel, this.nb())
      else if (p.op === 'invert') sel = invert(sel)
      else if (p.op === 'flagged') {
        try { sel = this.flaggedFaces() } catch { return 'Nothing was flagged before this step, so there is nothing to select.' }
      }
    }
    return sel
  }

  // Runs a recipe's steps on the open model, from the model as opened (from = 0) or carrying on from a step after
  // one was done by hand. It stops at the first step whose faces can't be found, and says which and why.
  async run(recipe: Recipe, from = 0, onProgress?: (step: number, steps: number, pass: number, passes: number) => void): Promise<RunReport> {
    this.need()
    const total = recipe.steps.length
    this.remember()
    if (from === 0) {
      this.setModel(this.opened!, new Uint8Array(this.opened!.indices.length / 3))
      this.steps = []
    }
    this.running = true
    let ran = 0, remeshed: RemeshOutcome | null = null
    const stop = (i: number, reason: string): RunReport => ({
      ran, total, stoppedAt: i, reason, remeshed,
      message: `${ran} of ${total - from} ${total - from === 1 ? 'step' : 'steps'} ran. Step ${i + 1}, ${stepName(recipe.steps[i])}: ${reason}`,
    })
    try {
      for (let i = from; i < total; i++) {
        const step = recipe.steps[i]
        onProgress?.(i + 1, total, 0, 0)
        try {
          if (step.type === 'openTop') this.edit('openTop')
          else if (step.type === 'remesh') {
            const [lo, hi] = sizeRange(measure(this.model!, step.settings.sharpAngle).radius)
            if (step.settings.size < lo - 1e-9) return stop(i, `${step.settings.size} mm is below the smallest Triangle size for this model, ${lo} mm.`)
            if (step.settings.size > hi + 1e-9) return stop(i, `${step.settings.size} mm is above the largest Triangle size for this model, ${hi} mm.`)
            remeshed = await this.remesh(step.settings, (p, ps) => onProgress?.(i + 1, total, p, ps))
          }
          else {
            const sel = this.applyPicks(step.picks)
            if (typeof sel === 'string') return stop(i, sel)
            if (!sel.some(x => x)) return stop(i, 'its picks found no faces: pick again.')
            this.selection = sel
            this.picks = structuredClone(step.picks)
            this.edit(step.type)
            // An edit replaces the model, so an earlier remesh in the run no longer matches it.
            remeshed = null
          }
        } catch (e) { return stop(i, e instanceof Error ? e.message : String(e)) }
        ran++
      }
    } finally { this.running = false }
    const gapNote = Math.abs(recipe.clean.gap - this.gap) > 1e-12 ? ` The recipe closed gaps up to ${recipe.clean.gap} mm; this file was opened with ${this.gap} mm.` : ''
    const steps = `${ran === 1 ? 'step' : 'steps'}`
    return { ran, total, stoppedAt: null, reason: null, remeshed, message: `${from ? `The other ${ran} ${steps} ran.` : ran === 1 ? 'The 1 step ran.' : `All ${ran} steps ran.`}${gapNote}` }
  }
}
