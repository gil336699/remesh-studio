// The even remesh: copies a mesh into the WebAssembly engine (pmp-library with the thin-wall guard), runs it, and
// copies the result out. The engine aims at 3/4 of the Triangle size, because pmp splits any edge longer than 4/3 of
// its aim: then few edges come out longer than the Triangle size (which is also Growth Studio's split length), and
// those only a little, where points meet fixed lines.
import createRemeshEngine, { type RemeshModule } from '../engine/remesh.mjs'
import { alignedRemesh, type RowRule } from './aligned'
import { beatIn } from './beat'
import { rimLoops } from './clean'
import { kinkPoints, scaleAlong, sharpEdgePairs, type Stretch, stretchDirection } from './stretch'
import { edgeUse } from './meshCheck'
import { smallestAngles } from './quality'
import { backOnModel, ontoLines, ontoModel, TWIST_PRE, twistBack, twistForward, twistMap, type TwistMap, twistRadii, twistStats } from './twist'
import { splitLongEdges } from './edit'
import { NOT_LOADED } from '../lib/load'
import type { RimGrading } from './rimfield'
import type { Spot } from '../look/field'
import type { Mesh } from './types'

export const AIM_SHARE = 0.75
export const SHARP_DEFAULT = 30
export const SHARP_RANGE: [number, number] = [10, 60]
export const ITERATIONS = 10

// Graded: pmp's adaptive remesh. Triangles are sized from how much the surface bends, so they stay within error mm of
// the curve, between minSize and maxSize (size is then maxSize). factor: a size factor per point (1 for none), from
// painted sizes and Finer at rims, worked out by the session. curves: false sizes them from the factor alone (1.8).
// rims: Finer at rims (1.8), the Smallest size along the picked rims and sharp edges, growing to the largest over the
// reach. looked (1.15): where a person looked (look/field.ts), the Smallest size where they looked longest, the largest
// where they didn't. A Graded remesh may be stretched too (1.8): it is graded on the model squeezed along the direction.
export type Graded = { minSize: number; error: number; factor?: Float64Array | null; curves?: boolean; rims?: RimGrading | null; looked?: Spot[] | null }
// Stretched: triangles stretch times longer along one direction; size is then the size across it.
// slideRims: false keeps rim points where they are, as before 1.7, for comparisons; otherwise they slide along the rim.
// aligned: Aligned rows (1.9), triangles in level rows round Z, staggered, so the cells are pointy-top hexagons lined up
// with Z (mesh/aligned.ts); Even or Stretched along Z, on models turned about Z. rule (1.10): with Aligned rows, the
// printable rule the rows follow (the Scaffold tab's Least angle and Longest bridge); absent, rows as 1.9 laid them.
// spiral (1.11): with Aligned rows, the cells' lean from upright, degrees, so they stack in lines winding round the
// wall (positive rising counterclockwise seen from above); absent or 0, rows as 1.10 laid them.
// beat (1.16): with Aligned rows and no spiral, a tapped rhythm: how tall the bands of a wall are, in turn, in units
// of the shortest (mesh/beat.ts); absent, rows as 1.15 laid them.
export type RemeshSettings = { graded?: Graded | null; stretch?: Stretch | null; size: number; sharpAngle: number; keepSharp: boolean; keepRims: boolean; cadBorders?: boolean; splitLong?: boolean; guard?: boolean; maxPoints?: number; slideRims?: boolean; aligned?: boolean; rule?: RowRule | null; spiral?: number; beat?: number[] | null }
// features: the result's sharp edges as the engine kept them, pairs of points. twist: Twist's map (1.14), if twisted.
export type RemeshResult = { mesh: Mesh; sources: Int32Array; sharpEdges: number; borderEdges: number; ms: number; features: Uint32Array; twist?: TwistMap }

// The stretch a remesh makes, Graded or not, or null: a stretch of 1 or less is none.
export const stretchOf = (s: Pick<RemeshSettings, 'stretch'> | null | undefined): Stretch | null => (s?.stretch && s.stretch.ratio > 1 ? s.stretch : null)
// How a remesh sizes its triangles. A stretch of 1 or less is even.
export const shapeOf = (s: Pick<RemeshSettings, 'graded' | 'stretch'> | null | undefined): 'even' | 'graded' | 'stretched' =>
  s?.graded ? 'graded' : s?.stretch && s.stretch.ratio > 1 ? 'stretched' : 'even'

// About how many points an even mesh at this size has: one per a²·√3/2 of surface, a the aim.
export function evenPoints(mesh: Mesh, size: number): number {
  const P = mesh.positions, I = mesh.indices, aim = size * AIM_SHARE
  let area = 0
  for (let f = 0; f < I.length; f += 3) {
    const a = 3 * I[f], b = 3 * I[f + 1], c = 3 * I[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  }
  return area / (aim * aim * Math.sqrt(3) / 2)
}

// A safety net: the most points a remesh may reach before the engine stops it. An even mesh at the aim has about one
// point per a²·√3/2 of surface. Measured after each pass, healthy remeshes stay under 1.7 times that (the compost box,
// with its many small CAD faces; most stay near 1.2), while Gil's flower pot below 4 mm, whose long CAD slivers make
// pmp's splitting run away, jumped to 4.3 times at its third pass and would have gone on for minutes. The cap allows 3
// times that plus twice the starting points (and never less than 50,000), so only runaway splitting meets it, and it
// stops within a few passes.
export function maxPointsFor(mesh: Mesh, size: number): number {
  return Math.max(50_000, Math.ceil(3 * evenPoints(mesh, size)) + 2 * mesh.positions.length / 3)
}

// Refuses a Triangle size too small for the browser at once, before any work. Also used before kept edges are split.
export function checkSize(mesh: Mesh, size: number) {
  if (!(size > 0)) throw new Error('The Triangle size must be more than 0 mm.')
  const expected = evenPoints(mesh, size)
  if (expected > MOST_POINTS) {
    throw new Error(`A ${size} mm Triangle size would make about ${Math.round(expected * 2).toLocaleString('en-US')} triangles on this model, more than the browser can hold. Use a larger size.`)
  }
}

let engine: Promise<RemeshModule> | null = null
// One that couldn't load is asked for again at the next remesh.
export const loadEngine = () => (engine ??= createRemeshEngine().catch(() => { engine = null; throw new Error(NOT_LOADED) }))

// Rim points where the rim turns more than the angle: corners, locked so the remesh can't cut them off.
export function rimCorners(mesh: Mesh, angleDeg: number): number[] {
  const P = mesh.positions, out: number[] = []
  const cos = Math.cos(angleDeg * Math.PI / 180)
  for (const loop of rimLoops(mesh)) {
    const n = loop.length
    for (let i = 0; i < n; i++) {
      const a = loop[(i + n - 1) % n], v = loop[i], b = loop[(i + 1) % n]
      const u = [0, 1, 2].map(k => P[3 * v + k] - P[3 * a + k]), w = [0, 1, 2].map(k => P[3 * b + k] - P[3 * v + k])
      const lu = Math.hypot(u[0], u[1], u[2]), lw = Math.hypot(w[0], w[1], w[2])
      if (!lu || !lw) continue
      // A straight rim keeps its direction (cosine 1); a corner turns it.
      if ((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (lu * lw) < cos) out.push(v)
    }
  }
  return out
}

// An even mesh with more points than this would run the browser out of memory; such a size is refused at once.
export const MOST_POINTS = 1_500_000

// The cap for a remesh: for a Graded one, as if it were even at its smallest size (few are), but no more than the
// browser can hold, and never under the cap at its largest.
const capFor = (m: Mesh, s: RemeshSettings) => s.graded
  ? Math.max(maxPointsFor(m, s.size), Math.min(maxPointsFor(m, smallestSize(s)), MOST_POINTS))
  : maxPointsFor(m, s.size)

// How a remesh sized its triangles, for export headers: null for an even one.
export function shapeNote(s: RemeshSettings | null): string | null {
  const mm = (x: number) => `${+x.toFixed(2)} mm`
  const st = stretchOf(s), tw = twistOf(s)
  const stretched = st ? `stretched ${st.ratio} times along ${st.axis.toUpperCase()}${st.angle ? ` turned ${st.angle}°` : ''}${tw ? `, twisted so cells lean ${Math.abs(tw)} degrees ${tw > 0 ? 'right' : 'left'} round Z on the widest wall (look only)` : ''}` : ''
  if (s?.graded) {
    const g = s.graded, rims = g.rims?.picks.length ? `finer at ${g.rims.picks.length} ${g.rims.picks.length === 1 ? 'edge' : 'edges'} over ${mm(g.rims.reach)}` : ''
    return [`graded from ${mm(g.minSize)} to ${mm(s.size)}${st ? ' across' : ''}`, g.curves === false ? '' : `following curves within ${mm(g.error)}`, rims, g.looked?.length ? 'smallest where it was looked at longest' : '', stretched].filter(Boolean).join(', ')
  }
  const rows = s?.aligned ? ` in level rows round Z${s.spiral ? `, cells leaning ${Math.abs(s.spiral)} degrees ${s.spiral > 0 ? 'right' : 'left'}` : ''}${beatIn(s) ? ', in bands as tall as a tapped rhythm’s waits' : ''}` : ''
  if (s && st) return `${stretched}, ${mm(s.size)} across${rows}`
  return rows ? `even${rows}` : null
}

// The smallest triangle size a remesh can make: the size, or a graded remesh's smallest.
export const smallestSize = (s: RemeshSettings) => s.graded ? Math.min(s.size, s.graded.minSize) : s.size

// The Twist a remesh makes, degrees (0: none): only Stretched along Z, not turned, with Aligned rows and Graded off.
// The smallest angle of each triangle, judged as the remesh made it. Stretched triangles are long by design, so one
// counts as thin only if it is thin both as it is and as the engine saw it, squeezed (and twisted, with Twist), where
// it made them even: the larger of the two. Kept faces, split evenly as they are, would look thin as the engine saw them.
export function remeshAngles(r: Pick<RemeshResult, 'mesh' | 'twist'>, settings: RemeshSettings | null | undefined): Float64Array {
  const own = smallestAngles(r.mesh), st = stretchOf(settings)
  if (!st) return own
  const seen = smallestAngles({ positions: r.twist ? twistForward(r.mesh.positions, r.twist) : scaleAlong(r.mesh.positions, stretchDirection(st), 1 / st.ratio), indices: r.mesh.indices })
  return own.map((a, f) => Math.max(a, seen[f]))
}

export function twistOf(s: RemeshSettings | null | undefined): number {
  const st = stretchOf(s)
  return st?.twist && st.axis === 'z' && ((st.angle % 180) + 180) % 180 === 0 && !s?.aligned && !s?.graded ? st.twist : 0
}

export async function remesh(given: Mesh, asked: RemeshSettings, keepGiven: Uint8Array | null = null,
  onProgress?: (pass: number, passes: number, points: number) => void): Promise<RemeshResult> {
  const st = stretchOf(asked), dir = st ? stretchDirection(st) : null
  // Twist (mesh/twist.ts): the model gets an even remesh at TWIST_PRE of the size first, its long slivers split and its
  // kept faces left as they are; the remesh runs on that mesh twisted and squeezed, and its points go back onto the
  // model exactly. Progress counts the two runs as one.
  // A model with no walls within 45° of upright has nothing to lean the cells on: it is remeshed as Stretched.
  const twist = twistOf(asked) && twistRadii(given) ? twistOf(asked) : 0
  let mesh = given, keep = keepGiven, s = asked, back: Int32Array | null = null, progress = onProgress, kept: Uint32Array | null = null
  let tw: TwistMap | null = null
  // A twisted remesh's time is the whole job's: the even remesh first, the twisted one and the way back, once the engine
  // is loaded (as a remesh's time is the engine's).
  let started = 0
  if (twist && st) {
    await loadEngine()
    started = performance.now()
    const fine = asked.size * TWIST_PRE, nv0 = given.positions.length / 3
    if (evenPoints(given, fine) > MOST_POINTS) throw new Error(`Twist first remeshes the model evenly at ${TWIST_PRE === 0.5 ? 'half' : `${TWIST_PRE} times`} the size, and at ${+fine.toFixed(2)} mm that is more triangles than the browser can hold. Use a larger size.`)
    const keptFaces = new Uint8Array(given.indices.length / 3)
    if (keepGiven) for (let f = 0; f < keptFaces.length; f++) keptFaces[f] = keepGiven[given.indices[3 * f]] & keepGiven[given.indices[3 * f + 1]] & keepGiven[given.indices[3 * f + 2]]
    // An even remesh this fine runs away on long slivers, so they are split first, as Split long triangles first does.
    const long = splitLongEdges(given, keptFaces, fine, undefined, undefined, { dist: new Array(nv0).fill(0), within: Infinity })
    const longKeep = keepGiven ? new Uint8Array(long.mesh.positions.length / 3) : null
    if (longKeep && keepGiven) longKeep.set(keepGiven)
    // Split long triangles first is done above, so a runaway says to try a larger size.
    const pre = await remesh(long.mesh, { ...asked, stretch: null, graded: null, size: fine, maxPoints: undefined, splitLong: true }, longKeep,
      onProgress && ((p, ps, pts) => onProgress(p, 2 * ps, pts)))
    progress = onProgress && ((p, ps, pts) => onProgress(ps + p, 2 * ps, pts))
    mesh = pre.mesh
    // The lines it kept, sharp edges and CAD face borders, stay lines: the even mesh has no CAD faces to find them by.
    kept = pre.features
    // The pre-remesh's points, as the given model's (−1: a new point).
    back = pre.sources.map(v => (v < nv0 ? v : -1))
    if (longKeep) { const k = new Uint8Array(mesh.positions.length / 3); pre.sources.forEach((v, i) => { if (v >= 0 && longKeep[v]) k[i] = 1 }); keep = k }
    tw = twistMap(mesh, st.ratio, twist)
    // The twist's cells come out tw.across as wide as Stretched's; the size stays the width across a cell.
    s = { ...asked, size: asked.size / tw.across }
  }
  // A stretched remesh works on the model squeezed along the direction, then stretches the result back.
  const work: Mesh = tw ? { ...mesh, positions: twistForward(mesh.positions, tw) } : st && dir ? { ...mesh, positions: scaleAlong(mesh.positions, dir, 1 / st.ratio) } : mesh
  checkSize(work, s.size)
  // Aligned rows are laid out in TypeScript, from the model's profile, without the engine.
  if (s.aligned) {
    const out = alignedRemesh(mesh, s, keep)
    onProgress?.(ITERATIONS, ITERATIONS, out.mesh.positions.length / 3)
    return out
  }
  const nv = mesh.positions.length / 3, nf = mesh.indices.length / 3
  // pmp locks unselected points only when some point is selected, so with every point kept it would lock none and
  // remesh the kept surface freely.
  if (keep && keep.every(k => k)) throw new Error('Every face is kept as it is, so there is nothing to remesh. Choose Stop keeping on some faces first.')
  const m = await loadEngine()
  const lock = new Uint8Array(nv)
  if (keep) for (let i = 0; i < nv; i++) if (keep[i]) lock[i] |= 1
  // Rim points slide along the model's own rim to even spacing, never off it; with rims kept, their corners are locked
  // too. With rims free, nothing extra. Found on the model as it is, before any squeeze.
  if (s.keepRims) for (const v of rimCorners(mesh, s.sharpAngle)) lock[v] |= 2
  // CAD face borders, for STEP files, only when turned on: on Gil's STEP files they kept no designed edge the sharp-edge
  // angle missed, and added thin triangles where smooth CAD faces meet (490 on PonyBeads_5x, against 0 without).
  const cadAll = mesh.cad && s.cadBorders === true ? mesh.cad : null
  // Stretched: sharp edges, CAD borders and kinks are found before the squeeze and handed to the engine.
  const pairs = kept ?? (st ? sharpEdgePairs(mesh, s.keepSharp ? s.sharpAngle : null, cadAll) : null)
  if (pairs) for (const v of kinkPoints(mesh, pairs, s.keepSharp ? s.sharpAngle : 30)) lock[v] |= 2
  const cad = pairs ? null : cadAll
  const factor = s.graded?.factor ?? null
  const pPos = m._malloc(nv * 24), pIdx = m._malloc(nf * 12), pLock = m._malloc(nv), pCad = cad ? m._malloc(nf * 4) : 0
  const pFactor = factor ? m._malloc(nv * 8) : 0, pPairs = pairs?.length ? m._malloc(pairs.length * 4) : 0
  try {
    m.HEAPF64.set(work.positions, pPos / 8)
    m.HEAPU32.set(mesh.indices, pIdx / 4)
    m.HEAPU8.set(lock, pLock)
    if (cad) m.HEAP32.set(cad, pCad / 4)
    if (factor) m.HEAPF64.set(factor, pFactor / 8)
    if (pairs?.length) { m.HEAPU32.set(pairs, pPairs / 4); m._rs_features(pPairs, pairs.length / 2) }
    // With Follow curves off, a tolerance no curve reaches, so the factor alone sizes the triangles.
    if (s.graded) m._rs_graded(smallestSize(s) * AIM_SHARE, s.size * AIM_SHARE, s.graded.curves === false ? 1e9 : s.graded.error, pFactor)
    m.onProgress = progress
    const t0 = performance.now()
    const sharpDeg = pairs ? 0 : s.keepSharp ? s.sharpAngle : 0
    if (s.slideRims === false) m._rs_rims(0)
    const code = m._rs_remesh(pPos, nv, pIdx, nf, pLock, sharpDeg, s.size * AIM_SHARE, ITERATIONS, s.guard === false ? 0 : 1, s.maxPoints ?? capFor(work, s), pCad)
    const ms = performance.now() - t0
    if (code !== 0) {
      const why = m.UTF8ToString(m._rs_error())
      if (/bad_alloc/.test(why)) throw new Error('The remesh ran out of memory. Use a larger Triangle size.')
      if (code === 4) throw new Error(`The remesh kept adding points, far past the ${Math.round(+(/past the (\d+)/.exec(why)?.[1] ?? 0)).toLocaleString('en-US')} this model should need, and was stopped. Long, thin CAD triangles do this at fine sizes: ${s.splitLong ? 'try a larger Triangle size' : 'turn on Split long triangles first, or try a larger Triangle size'}.`)
      throw new Error(why)
    }
    const n2 = m._rs_vertex_count(), f2 = m._rs_face_count()
    // Copies, not views: the engine's memory is reused by the next call.
    let positions: Float64Array = m.HEAPF64.slice(m._rs_positions() / 8, m._rs_positions() / 8 + n2 * 3)
    const indices = m.HEAPU32.slice(m._rs_indices() / 4, m._rs_indices() / 4 + f2 * 3)
    const sources = m.HEAP32.slice(m._rs_sources() / 4, m._rs_sources() / 4 + n2)
    let from = sources
    if (tw && back) {
      const raw = twistBack(positions, tw), onMesh = backOnModel(positions, work, mesh)
      // On the even remesh's triangles, chords of the model's curves: each point goes to the model itself, on a face
      // turned the same way, so it can't cross a thin wall.
      positions = ontoModel(onMesh.positions, given, { mesh, faces: onMesh.faces }, asked.size)
      twistStats.naive = 0
      for (let i = 0; i < positions.length; i += 3) twistStats.naive = Math.max(twistStats.naive, Math.hypot(raw[i] - positions[i], raw[i + 1] - positions[i + 1], raw[i + 2] - positions[i + 2]))
      // Sources as the given model's points. Those it locked come back exactly where they were: the engine leaves them
      // as they were twisted, the same corner of the same triangle is the same point of the model, and the nearest
      // point of the model to one of its own corners is that corner.
      from = sources.map(v => (v >= 0 ? back![v] : -1))
    } else if (st && dir) {
      positions = scaleAlong(positions, dir, st.ratio)
      // Locked points come back exactly where they were, not within rounding of it.
      for (let i = 0; i < n2; i++) {
        const src = sources[i]
        if (src >= 0 && lock[src]) for (let k = 0; k < 3; k++) positions[3 * i + k] = mesh.positions[3 * src + k]
      }
    }
    const features = m.HEAPU32.slice(m._rs_result_features() / 4, m._rs_result_features() / 4 + 2 * m._rs_result_feature_count())
    if (tw) {
      // Points on the lines it kept, and on rims, onto the model's own lines, as Stretched keeps them.
      const lines: number[] = Array.from(sharpEdgePairs(given, asked.keepSharp ? asked.sharpAngle : null, given.cad && asked.cadBorders === true ? given.cad : null)), nv0 = given.positions.length / 3
      for (const [key, list] of edgeUse(given.indices, nv0).faces) if (list.length === 1) lines.push(Math.floor(key / nv0), key % nv0)
      const on = new Set<number>(features)
      for (const [key, list] of edgeUse(indices, n2).faces) if (list.length === 1) { on.add(Math.floor(key / n2)); on.add(key % n2) }
      twistStats.lines = ontoLines(positions, on, given, Uint32Array.from(lines), asked.size / 4)
    }
    // The engine counts the sharp edges it accepted, given or found.
    return { mesh: { positions, indices }, sources: from, sharpEdges: m._rs_feature_count(), borderEdges: m._rs_border_count(), ms: tw ? performance.now() - started : ms, features, ...(tw ? { twist: tw } : {}) }
  } finally {
    m.onProgress = undefined
    m._free(pPos); m._free(pIdx); m._free(pLock); if (pCad) m._free(pCad); if (pFactor) m._free(pFactor); if (pPairs) m._free(pPairs)
  }
}
