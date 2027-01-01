// What the mesh worker holds while a model is open, as plain TypeScript so it can be tested without a worker: the
// model as opened and as edited, which faces are selected and kept, an undo history of edits, the latest remesh, and
// the recipe being recorded. Every edit and remesh adds a step to the recipe; selections are recorded as picks, rules
// that can find the same faces again in a changed file (see mesh/recipe.ts).
import { cadShape, cleanWithCad, findCadFace, trianglesOf } from '../mesh/cad'
import type { CleanReport } from '../mesh/clean'
import { brush, centroid, deleteFaces, faceNeighbours, flatArea, grow, invert, keptPoints, selectionArea, shrink, splitKeptEdges, splitLongEdges, topFlatArea } from '../mesh/edit'
import { meshHash } from '../mesh/hash'
import { sizeRange } from '../mesh/export'
import { backDistance, checkSurface, FaceGrid, faceNormal, measure, selfCrossings, type WallCheck } from '../mesh/quality'
import { UNITS, type Pick, type Recipe, type Source, type Step, type Unit } from '../mesh/recipe'
import { stepName } from '../mesh/recipe'
import { checkSize, remesh, type RemeshResult, type RemeshSettings, smallestSize, stretchOf, twistOf } from '../mesh/remesh'
import { twistRadii } from '../mesh/twist'
import { edgeLines, findPick, rimFactors, spanOf, surfaceDistance } from '../mesh/rimfield'
import { scaleAlong, stretchDirection } from '../mesh/stretch'
import { extendFactors, pointFactors } from '../mesh/sizes'
import type { Mesh } from '../mesh/types'
import { lookDistance, lookFactors } from '../look/field'

type V3 = [number, number, number]
type State = { model: Mesh; keep: Uint8Array; sizes: Int8Array; solid: Uint8Array; steps: Step[]; unit: Unit; opened: Mesh; report: CleanReport | null
  // Before (or, to redo, after) a remesh by looking (1.15), the one remesh Undo takes back: its number, and the remesh there was.
  look?: { id: number; last: LastRemesh | null }
  // Before a recipe's run: the remesh the run made, if any, which Undo takes back with it.
  made?: Mesh
}
type LastRemesh = { result: Mesh; flagged: Set<number>; size: number; settings: RemeshSettings | null }
export type SelectArgs = { point?: V3; radius?: number; add?: boolean; face?: number }
export type SelectOp = 'brush' | 'flat' | 'cad' | 'grow' | 'shrink' | 'invert' | 'clear' | 'flagged'
export type EditOp = 'delete' | 'keep' | 'unkeep' | 'openTop' | 'finer' | 'coarser' | 'resetSize' | 'solid' | 'unsolid'
// Painted sizes: each face's level, each step halving (finer, below 0) or doubling (coarser) its size in a Graded remesh.
export const SIZE_LEVELS = 2
// retried: the remesh ran away on long CAD triangles, so it split them first and ran again.
export type RemeshOutcome = { out: RemeshResult; check: WallCheck; back: number; crossings: number; retried: boolean; settings: RemeshSettings; gaps: Float32Array }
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
  sizes: Int8Array = new Int8Array(0)
  // Solid faces (1.12): faces the scaffold makes a plate of instead of cells. The remesh doesn't use them.
  solid: Uint8Array = new Uint8Array(0)
  selection: Uint8Array = new Uint8Array(0)
  picks: Pick[] = []
  steps: Step[] = []
  history: State[] = []
  future: State[] = []
  result: Mesh | null = null
  resultFlagged = new Set<number>()
  resultSize = 0
  // The settings of the latest remesh, for export headers.
  resultSettings: RemeshSettings | null = null
  source: Source | null = null
  gap = 0.05
  // The units the file's numbers are taken in; mm unless changed with setUnits.
  unit: Unit = 'mm'
  // The file as read, before Clean, so a change of units cleans it again at its real size; and Clean's report.
  raw: Mesh | null = null
  report: CleanReport | null = null
  private neighbours: number[][] | null = null
  // While a recipe runs, its edits make no undo steps of their own: one undo goes back to before the run.
  private running = false

  private nb() { return (this.neighbours ??= faceNeighbours(this.model!)) }
  private need() { if (!this.model) throw new Error('Open a model first.'); return this.model }

  setModel(m: Mesh, keep: Uint8Array, sizes: Int8Array = new Int8Array(m.indices.length / 3), solid: Uint8Array = new Uint8Array(m.indices.length / 3)) {
    this.model = m; this.keep = keep; this.sizes = sizes; this.solid = solid; this.selection = new Uint8Array(m.indices.length / 3); this.picks = []
    this.neighbours = null; this.result = null; this.resultFlagged = new Set()
  }

  open(mesh: Mesh, source: Source, gap: number): CleanReport {
    const { mesh: cleaned, report } = cleanWithCad(mesh, gap)
    this.setModel(cleaned, new Uint8Array(cleaned.indices.length / 3))
    this.raw = mesh; this.opened = cleaned; this.report = report; this.source = source; this.gap = gap; this.unit = 'mm'
    this.history = []; this.future = []; this.steps = []
    return report
  }

  // After Stop: the page gives back what it holds. The undo history starts again.
  // Every mark is required, so a caller that forgets one doesn't compile (1.14 lost the solid faces here).
  restore(s: { unit: Unit; opened: Mesh; model: Mesh; result: Mesh | null; flagged: number[]; keep: Uint8Array; sizes: Int8Array; solid: Uint8Array; steps: Step[]; size: number; source: Source | null; gap: number; resultSettings?: RemeshSettings | null }) {
    this.setModel(s.model, s.keep, s.sizes, s.solid)
    this.opened = s.opened; this.result = s.result; this.resultFlagged = new Set(s.flagged); this.resultSize = s.size; this.steps = s.steps; this.source = s.source; this.gap = s.gap; this.unit = s.unit
    this.resultSettings = s.result ? s.resultSettings ?? null : null
    // The file as read isn't given back; the opened model stands in for it, scaled back to mm.
    this.raw = s.unit === 'mm' ? s.opened : { ...s.opened, positions: s.opened.positions.map(x => x / UNITS[s.unit]) }
    this.history = []; this.future = []
  }

  private last(): LastRemesh | null { return this.result ? { result: this.result, flagged: this.resultFlagged, size: this.resultSize, settings: this.resultSettings } : null }

  private remember(look?: number) {
    if (this.running) return
    this.history.push({ ...(look === undefined ? {} : { look: { id: look, last: this.last() } }), model: this.model!, keep: this.keep, sizes: this.sizes, solid: this.solid, steps: this.steps, unit: this.unit, opened: this.opened!, report: this.report })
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
      // deleteFaces keeps the other faces in order, so their painted sizes follow by the same filter.
      this.setModel(out.mesh, out.keep, this.sizes.filter((_, f) => !sel[f]), this.solid.filter((_, f) => !sel[f]))
      this.steps = [...this.steps, { type: 'openTop' }]
      return `Opened the top: ${faces(out.deleted)} removed, ${cm2(a)}. Remesh again to rebuild the triangles.`
    }
    const n = count(this.selection)
    if (!n) throw new Error('Select faces first.')
    const step: Step = { type: op, picks: structuredClone(this.picks) }
    if (op === 'delete') {
      if (n === this.selection.length) throw new Error('That would delete every face. Leave some, or open another file.')
      const a = selectionArea(m, this.selection)
      const out = deleteFaces(m, this.selection, this.keep), sel = this.selection
      this.remember()
      this.setModel(out.mesh, out.keep, this.sizes.filter((_, f) => !sel[f]), this.solid.filter((_, f) => !sel[f]))
      this.steps = [...this.steps, step]
      return `Deleted ${faces(n)}, ${cm2(a)}. Remesh again to rebuild the triangles.`
    }
    const sel = this.selection, picks = this.picks
    if (op === 'finer' || op === 'coarser' || op === 'resetSize') {
      const sizes = this.sizes.slice(), d = op === 'finer' ? -1 : 1
      sel.forEach((s, f) => { if (s) sizes[f] = op === 'resetSize' ? 0 : Math.max(-SIZE_LEVELS, Math.min(SIZE_LEVELS, sizes[f] + d)) })
      // Nothing changes past the limit: no undo step, no recipe step.
      if (sizes.every((l, f) => l === this.sizes[f])) {
        throw new Error(op === 'resetSize' ? 'These faces have no painted size.' : `These faces are already ${op === 'finer' ? 'at the finest, a quarter of the size' : 'at the coarsest, four times the size'}.`)
      }
      this.remember()
      this.sizes = sizes
      // The last remesh no longer matches the sizes asked for, as after any edit (the page drops it too).
      this.result = null; this.resultFlagged = new Set(); this.resultSettings = null
      // The selection stays, so a second press goes another step.
      this.steps = [...this.steps, step]
      if (op === 'resetSize') return `${faces(n)} back to the size from the curvature.`
      const level = Math.round(sel.reduce((a, s, f) => a + (s ? sizes[f] : 0), 0) / n)
      return level === 0 ? `${faces(n)} back to the size from the curvature.` : `${faces(n)}: triangles ${level < 0 ? `${2 ** -level} times smaller` : `${2 ** level} times larger`} in a Graded remesh, within its smallest and largest size.`
    }
    if (op === 'solid' || op === 'unsolid') {
      const solid = this.solid.slice()
      sel.forEach((s, f) => { if (s) solid[f] = op === 'solid' ? 1 : 0 })
      if (solid.every((x, f) => x === this.solid[f])) throw new Error(op === 'solid' ? 'These faces are already solid.' : 'None of these faces is solid.')
      // The remesh stays: solid faces change only the scaffold. The selection stays too.
      this.remember()
      this.solid = solid
      this.steps = [...this.steps, step]
      return op === 'solid' ? `${faces(n)} will be a solid plate in the scaffold, built into its pipes, instead of cells.` : `${faces(n)} will have cells again.`
    }
    this.remember()
    const next = this.keep.slice()
    sel.forEach((s, f) => { if (s) next[f] = op === 'keep' ? 1 : 0 })
    this.setModel(m, next, this.sizes, this.solid)
    if (op === 'unkeep') { this.selection = sel; this.picks = picks }
    this.steps = [...this.steps, step]
    return op === 'keep' ? `${faces(n)} will be kept as ${n === 1 ? 'it is' : 'they are'} when you remesh.` : `${faces(n)} will be remeshed again.`
  }

  // Reads the file's numbers in another unit: the model is scaled to millimetres (an edit, so it can be undone).
  // Reads the file's numbers in another unit. The file as read is scaled to millimetres and cleaned again, as if it had
  // been opened that way, since Clean's gap tolerance is in mm: on a model read too small it would join real detail.
  // Edits made since opening start again (Undo brings them back), and the recipe starts with this step.
  setUnits(unit: Unit): string {
    this.need()
    if (!(unit in UNITS)) throw new Error('Choose mm, cm, m or inch.')
    if (this.source?.kind === 'step') throw new Error('A STEP file carries its units and is already in mm.')
    if (unit === this.unit) return `The model is already read in ${unit}.`
    const k = UNITS[unit], raw = this.raw!
    const { mesh: cleaned, report } = cleanWithCad({ ...raw, positions: raw.positions.map(x => x * k) }, this.gap)
    const edits = this.steps.filter(s => s.type !== 'units' && s.type !== 'remesh').length
    this.remember()
    this.setModel(cleaned, new Uint8Array(cleaned.indices.length / 3))
    this.opened = cleaned; this.report = report; this.unit = unit
    this.steps = [{ type: 'units', unit }]
    return `Read in ${unit}${k !== 1 ? `: every number times ${+k.toFixed(4)}` : ''}, and cleaned again.${edits ? ` ${edits} ${edits === 1 ? 'edit' : 'edits'} since opening started again; Undo brings ${edits === 1 ? 'it' : 'them'} back.` : ''} Remesh at a size for this scale.`
  }

  // The remesh by looking that the latest undo or redo crossed, so the page brings its own copy back; null for others.
  lookBack: number | null = null

  undo(redo = false): string {
    const from = redo ? this.future : this.history, to = redo ? this.history : this.future
    const state = from.pop()
    if (!state) throw new Error(redo ? 'Nothing to redo.' : 'Nothing to undo.')
    to.push({ ...(state.look ? { look: { id: state.look.id, last: this.last() } } : {}), model: this.model!, keep: this.keep, sizes: this.sizes, solid: this.solid, steps: this.steps, unit: this.unit, opened: this.opened!, report: this.report })
    // Solid faces change only the scaffold (1.12): across an undo or redo of nothing else, the remesh stands, and so does
    // its step in the recipe. Undoing a Make solid dropped it, and the scaffold was then built from the model as opened.
    const same = state.model === this.model && state.keep === this.keep && state.sizes === this.sizes && state.unit === this.unit && state.opened === this.opened
      // A run's own remesh goes back with the run (Undo after Run the rest said Undone and left it).
      && (!state.made || state.made !== this.result)
    const kept = same && this.result ? { result: this.result, flagged: this.resultFlagged, settings: this.resultSettings, remesh: [...this.steps].reverse().find(s => s.type === 'remesh') } : null
    this.setModel(state.model, state.keep, state.sizes, state.solid)
    this.steps = kept?.remesh && !state.steps.includes(kept.remesh) ? [...state.steps.filter(s => s.type !== 'remesh'), kept.remesh] : state.steps
    if (kept) { this.result = kept.result; this.resultFlagged = kept.flagged; this.resultSettings = kept.settings }
    this.lookBack = state.look?.id ?? null
    if (state.look) {
      const l = state.look.last
      this.result = l?.result ?? null; this.resultFlagged = l?.flagged ?? new Set(); this.resultSettings = l?.settings ?? null
      if (l) this.resultSize = l.size
      this.steps = state.steps
    }
    this.unit = state.unit; this.opened = state.opened; this.report = state.report
    return redo ? 'Redone.' : 'Undone.'
  }

  /** look: this remesh came from looking (1.15), and Undo takes it back; the page's number for it. */
  async remesh(asked: RemeshSettings, onProgress?: (pass: number, passes: number, retrying?: boolean) => void, look?: number): Promise<RemeshOutcome> {
    const m = this.need()
    const { out, locked, settings, retried } = await this.remeshRun(asked, onProgress)
    // A triangle whose three corners are all kept points is the original surface, not something the remesh made, so
    // the check leaves it out (CAD needles' noisy normals would flag it as facing away).
    const I = out.mesh.indices, src = out.sources
    const keptCorner = (v: number) => !!locked && src[v] >= 0 && locked[src[v]] === 1
    const keptFace = locked ? (f: number) => keptCorner(I[3 * f]) && keptCorner(I[3 * f + 1]) && keptCorner(I[3 * f + 2]) : undefined
    const { check, gaps } = checkSurface(m, out.mesh, settings.size, keptFace), made = new FaceGrid(out.mesh)
    const back = backDistance(m, out.mesh, made)
    // Triangles that pass through each other are flagged too: Growth Studio won't grow a surface that crosses itself.
    const crossing = selfCrossings(out.mesh, made)
    const flagged = [...new Set([...check.flagged, ...crossing])].sort((a, b) => a - b)
    check.flagged = flagged
    if (look !== undefined) this.remember(look)
    this.result = out.mesh
    this.resultFlagged = new Set(flagged)
    this.resultSize = settings.size
    this.resultSettings = settings
    // Remeshing again with other settings replaces the last remesh step, so trying sizes doesn't pile up steps.
    const step: Step = { type: 'remesh', settings: { ...settings } }
    this.steps = this.steps[this.steps.length - 1]?.type === 'remesh' ? [...this.steps.slice(0, -1), step] : [...this.steps, step]
    return { out, check, back, crossings: crossing.length, retried, settings, gaps }
  }

  /** A remesh of the model for the Scaffold tab's cells, at its own settings: the result stays as it is. */
  async cellMesh(asked: RemeshSettings, onProgress?: (pass: number, passes: number, retrying?: boolean) => void): Promise<Mesh> {
    return (await this.remeshRun(asked, onProgress)).out.mesh
  }

  // A remesh of the model as it is, kept faces and painted sizes included, without making it the result: the shared
  // part of remesh, and the Scaffold tab's own cells (cellMesh).
  private async remeshRun(asked: RemeshSettings, onProgress?: (pass: number, passes: number, retrying?: boolean) => void) {
    const m = this.need()
    // A stretched remesh is even on the model squeezed along its direction, so its sizes are measured squeezed. A
    // midpoint squeezes to the squeezed midpoint, so splits made squeezed are the same splits; the points the model
    // already had are put back exactly, and the splits only add points at the end.
    const st = stretchOf(asked), dir = st ? stretchDirection(st) : null
    const squeeze = (x: Mesh): Mesh => (st && dir ? { ...x, positions: scaleAlong(x.positions, dir, 1 / st.ratio) } : x)
    const unsqueeze = (x: Mesh, from: Mesh): Mesh => {
      if (!st || !dir) return x
      const positions = scaleAlong(x.positions, dir, st.ratio)
      positions.set(from.positions)
      return { ...x, positions }
    }
    checkSize(squeeze(m), asked.size)
    const attempt = async (settings: RemeshSettings) => {
      // Long CAD triangles split first, if asked; then kept faces' long edges (see splitKeptEdges). Neither moves
      // the surface.
      const longSq = settings.splitLong ? splitLongEdges(squeeze(m), this.keep, settings.size) : null
      const long = longSq ? { mesh: unsqueeze(longSq.mesh, m), keep: longSq.keep } : { mesh: m, keep: this.keep }
      const prepSq = splitKeptEdges(squeeze(long.mesh), long.keep, settings.size)
      const kept = { mesh: unsqueeze(prepSq.mesh, long.mesh), keep: prepSq.keep }
      // Finer at rims: long edges split first, so the engine has points to carry the ramp (it follows the factor
      // linearly across a triangle): none longer than a third of the Reach, nor split below the Smallest size. Only
      // within the Reach (and a tenth more, as the distance runs a little long), and not in kept faces.
      const rims = settings.graded?.rims?.picks.length ? settings.graded.rims : null
      const span = rims ? spanOf(kept.mesh) : 0
      const findAll = (x: Mesh) => { const lines = edgeLines(x, settings.sharpAngle); return rims!.picks.map(p => findPick(lines, p, span)).filter(l => l !== null) }
      let prep = kept
      if (rims && settings.graded) {
        const before = findAll(kept.mesh)
        if (!before.length) throw new Error('None of the rims or sharp edges picked for Finer at rims is on the model now: pick them again.')
        const dist = Array.from(surfaceDistance(kept.mesh, before.flatMap(l => l.points)))
        prep = splitLongEdges(kept.mesh, kept.keep, Math.max(rims.reach / 3, smallestSize(settings)), 1, undefined, { dist, within: 1.1 * rims.reach })
      }
      // Where a person looked (1.15): the same splits, none longer than half the narrowest look.
      const looked = settings.graded?.looked?.length ? settings.graded.looked : null
      if (looked) {
        const narrow = looked.reduce((r, p) => Math.min(r, p.r), Infinity)
        prep = splitLongEdges(prep.mesh, prep.keep, Math.max(narrow / 2, smallestSize(settings)), 1, undefined, { dist: lookDistance(prep.mesh, looked), within: 0 })
      }
      const locked = keptPoints(prep.mesh, prep.keep)
      // Painted sizes count only in a Graded remesh; the splits above add points, which take their neighbours' factor.
      const painted = settings.graded ? pointFactors(m, this.sizes) : null
      let factor = painted ? extendFactors(prep.mesh, painted) : null
      if (rims && settings.graded) {
        const found = findAll(prep.mesh)
        const f = rimFactors(prep.mesh, found, rims.reach, smallestSize(settings), settings.size)
        if (factor) for (let i = 0; i < f.length; i++) f[i] *= factor[i]
        factor = f
      }
      if (looked) {
        const f = lookFactors(prep.mesh, looked, smallestSize(settings), settings.size)
        if (factor) for (let i = 0; i < f.length; i++) f[i] *= factor[i]
        factor = f
      }
      const run = settings.graded ? { ...settings, graded: { ...settings.graded, factor } } : settings
      return { out: await this.remesher(prep.mesh, run, locked, (p, ps) => onProgress?.(p, ps, retried)), locked }
    }
    let settings = { ...asked }, retried = false, run
    // Twist (1.14) on a model with no wall to lean the cells on is remeshed as Stretched, and recorded so: the recipe, the
    // step's name and the export's header say what was made.
    const twisted = !!twistOf(settings) && !!twistRadii(m)
    if (twistOf(settings) && !twisted) { const st = { ...settings.stretch! }; delete st.twist; settings = { ...settings, stretch: st } }
    const started = performance.now()
    try { run = await attempt(settings) } catch (e) {
      // A runaway on long CAD slivers: split them and try once more, and say so. Twist splits them already, finer.
      if (settings.splitLong || twisted || !(e instanceof Error) || !/kept adding points/.test(e.message)) throw e
      settings = { ...settings, splitLong: true }; retried = true
      onProgress?.(0, 10, true)
      run = await attempt(settings)
    }
    const { out, locked } = run
    // With a retry, the time reported is the whole job's, the run that ran away included.
    if (retried) out.ms = performance.now() - started
    return { out, locked, settings, retried }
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
    const before = this.history[this.history.length - 1]
    if (from === 0) {
      // From the file as opened, in mm; a units step in the recipe reads it again.
      if (this.unit !== 'mm' && this.raw) { const c = cleanWithCad(this.raw, this.gap); this.opened = c.mesh; this.report = c.report }
      this.setModel(this.opened!, new Uint8Array(this.opened!.indices.length / 3))
      this.steps = []
      this.unit = 'mm'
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
          else if (step.type === 'units') this.setUnits(step.unit)
          else if (step.type === 'remesh') {
            const [lo, hi] = sizeRange(measure(this.model!, step.settings.sharpAngle))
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
            // An edit replaces the model, so an earlier remesh in the run no longer matches it; not Make solid or Stop
            // solid, which keep it (1.16: the page dropped it, and then showed one mesh and exported the other).
            if (!this.result) remeshed = null
          }
        } catch (e) { return stop(i, e instanceof Error ? e.message : String(e)) }
        ran++
      }
    } finally { this.running = false; if (remeshed && this.result) before.made = this.result }
    const gapNote = Math.abs(recipe.clean.gap - this.gap) > 1e-12 ? ` The recipe closed gaps up to ${recipe.clean.gap} mm; this file was opened with ${this.gap} mm.` : ''
    const steps = `${ran === 1 ? 'step' : 'steps'}`
    return { ran, total, stoppedAt: null, reason: null, remeshed, message: `${from ? `The other ${ran} ${steps} ran.` : ran === 1 ? 'The 1 step ran.' : `All ${ran} steps ran.`}${gapNote}` }
  }
}
