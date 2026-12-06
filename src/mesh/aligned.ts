// Aligned rows (1.9): a remesh whose triangles stand in level rows round Z, staggered like bricks, so its cells are
// pointy-top hexagons lined up with Z. The cells are the dual through the triangles' centres (mesh/cells.ts). In a
// staggered row lattice the two triangles across a level edge mirror each other, so its wall is upright; across a
// slanted edge the wall rises 2h/(3s) for rows h apart and points s apart, which is tan 30° (walls at 30° from level)
// when the triangles are equilateral, h = s·√3/2. A Z stretch k makes those
// climb at atan(k·tan 30°): 35° at 1.21×, 41° at 1.5×, so in an unbroken lattice no wall is level and none needs an arch. Plain relaxation
// (pmp's tangential smoothing, Lloyd) makes cells regular but leaves which way they point to chance, so some come out
// flat-topped, with level walls that must be bridged.
//
// For round models first: the surface must be turned about a vertical axis (a cup, vase or penholder).
// - Its profile is cut from the model as a half-plane through the axis.
// - The profile is divided into rows between its ends, rims and sharp corners, so rims and sharp edges are rows of
//   their own: rims stay rims, with their points evenly spaced (as 1.7's rim slide does), and the bed edge stays a line
//   of edges.
// - Rows are laid out on the model squeezed by the stretch along Z, as a Stretched remesh is, so they come back k times
//   taller than they are wide; where the wall leans, in or out, they are taller still (taller()), so their slanted walls
//   climb as on an upright wall, as far as keeps the triangles near a curved profile.
// - Each row is a ring of evenly spaced points, half a step round from the row before; neighbouring rings are zipped
//   into triangles; every point is put on the model's surface, or on its rim or sharp edge.
// Where neighbouring rings differ in count, two triangles side by side face the same way and their centres stand
// level: one level wall for each point lost or gained, and a few walls near it off the two families. COUNT_RULE keeps
// those seams few.
//
// A general model, not turned about Z, needs a 6-fold direction and position field lined up with Z over the whole
// surface and a mesh built to it, as Instant Meshes can build (Jakob, Tarini, Panozzo and Sorkine-Hornung, 2015): later.
// On a closed profile (a ring-shaped solid) the last and first rows meet with whatever stagger they have.
import { rimLoops } from './clean'
import { closestOnTriangle, FaceGrid, faceNormal, farLimit } from './quality'
import { sharpEdgePairs } from './stretch'
import type { RemeshResult, RemeshSettings } from './remesh'
import type { Mesh } from './types'

type V3 = [number, number, number]

// The edge length the rows aim at, a share of the Triangle size: pmp's measured mean edge (mesh/remesh.ts aims it at
// 3/4 of the size; its edges come out about 0.7). At scaffold-3's settings it gives about as many cells' joints as pmp
// does: 747 against 708 on a 120 mm cup, 270 against 269 on Vpenholder_2, 611 against 659 on the 120 mm penholder.
export const ALIGNED_SHARE = 0.7
// Taller rows are kept to triangles whose centres sit within this share of the distance at which a remesh's triangle is
// flagged as far from the model (quality.ts, farLimit).
const TALL_FAR = 0.9
// A ring keeps the count of points of the ring before while their spacing stays between low and high times the aim;
// otherwise it gets as many as fit at mid times the aim. So cells never come out wider than the aim, where their
// slanted walls would be flatter (but round a pole, on a level floor, where rings of 6, 12, 18… points may be up to 1.15
// times it), and narrow by up to a quarter before a ring loses points: fewer seams, each costing
// a level wall or two (two triangles side by side the same way up, whose centres stand level). On the 120 mm penholder
// at scaffold-3's settings: 77 flat struts with the count kept within 6 % of the aim, 34 with 0.8 to 1 (new rings at
// 0.9), 13 with 0.75 to 1 (new rings at 0.85), against 214 without Aligned rows.
export const COUNT_RULE = { low: 0.75, high: 1, mid: 0.85 } as const
// How far the model's surface area may be from its profile turned round, as a share. A faceted model that passes the
// roundness check is within 0.5 % of it; a cup with slots or windows covering more than this is refused.
const COVERAGE_TOLERANCE = 0.03
// The slice through the axis, radians from X: away from the angles CAD tessellations put points at.
const SLICE = 0.3137

// A profile: the model cut by a half-plane through the axis (cx, cy), as polylines in (r, z), r the distance from the
// axis. cad: each segment's CAD face, or −1. closed: a loop, as for a ring-shaped solid. deviation: how far, mm, the
// model's points stray from the profile turned round the axis; radius: the largest r.
export type ProfileLine = { r: number[]; z: number[]; cad: number[]; closed: boolean }
export type Profile = { cx: number; cy: number; lines: ProfileLine[]; deviation: number; radius: number; coverage: number }

/** The model's profile, if it has one: the cut through its axis, a vertical line through its surface's centre. */
export function revolutionProfile(m: Mesh): Profile | string {
  const P = m.positions, F = m.indices, nv = P.length / 3
  // The surface's centre, weighted by area: on the axis of a model turned about one.
  let ax = 0, ay = 0, at = 0
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
    ax += area * (P[a] + P[b] + P[c]) / 3; ay += area * (P[a + 1] + P[b + 1] + P[c + 1]) / 3; at += area
  }
  if (!(at > 0)) return 'The model has no surface to remesh.'
  const cx = ax / at, cy = ay / at, dx = Math.cos(SLICE), dy = Math.sin(SLICE)
  // Each point's side of the plane through the axis; points on it count as in front, so a fan's centre on the axis
  // cuts once.
  const side = new Float64Array(nv), front = new Uint8Array(nv)
  for (let v = 0; v < nv; v++) { side[v] = -(P[3 * v] - cx) * dy + (P[3 * v + 1] - cy) * dx; front[v] = side[v] >= 0 ? 1 : 0 }
  // Where the plane cuts each edge, keyed by the edge, as (r, z).
  const cut = new Map<number, [number, number]>()
  const cutOf = (u: number, w: number) => {
    const key = u < w ? u * nv + w : w * nv + u
    if (!cut.has(key)) {
      const t = side[u] / (side[u] - side[w]), x = P[3 * u] + t * (P[3 * w] - P[3 * u]), y = P[3 * u + 1] + t * (P[3 * w + 1] - P[3 * u + 1])
      cut.set(key, [(x - cx) * dx + (y - cy) * dy, P[3 * u + 2] + t * (P[3 * w + 2] - P[3 * u + 2])])
    }
    return key
  }
  // Segments on the half-plane's side (r > 0), and which segments meet at each cut.
  const segs: { a: number; b: number; cad: number }[] = [], meets = new Map<number, number[]>()
  for (let f = 0; f < F.length; f += 3) {
    const v = [F[f], F[f + 1], F[f + 2]]
    if (front[v[0]] === front[v[1]] && front[v[1]] === front[v[2]]) continue
    const keys: number[] = []
    for (let k = 0; k < 3; k++) { const u = v[k], w = v[(k + 1) % 3]; if (front[u] !== front[w]) keys.push(cutOf(u, w)) }
    if (keys.length !== 2) continue
    const p = cut.get(keys[0])!, q = cut.get(keys[1])!
    if (Math.max(p[0], q[0]) <= 0) continue
    // A segment across the axis stops on it, at an end of its own.
    if (Math.min(p[0], q[0]) < 0) {
      const t = p[0] / (p[0] - q[0]), end = -1 - cut.size
      cut.set(end, [0, p[1] + t * (q[1] - p[1])])
      keys[p[0] < 0 ? 0 : 1] = end
    }
    const s = segs.length
    segs.push({ a: keys[0], b: keys[1], cad: m.cad?.[f / 3] ?? -1 })
    for (const key of keys) { const list = meets.get(key); if (list) list.push(s); else meets.set(key, [s]) }
  }
  if (!segs.length) return 'The model has no surface on its axis’s side to cut a profile from.'
  for (const list of meets.values()) if (list.length > 2) return 'The model’s surface branches where it is cut through its axis, so it has no single profile.'
  // Chained into polylines, open ones from an end, then loops. cads[i]: the segment from point i to the next.
  const used = new Uint8Array(segs.length), lines: ProfileLine[] = []
  const walk = (start: number) => {
    const keys = [start], cads: number[] = []
    let key = start, closed = false
    for (;;) {
      const s = meets.get(key)!.find(i => !used[i])
      if (s === undefined) break
      used[s] = 1; cads.push(segs[s].cad)
      key = segs[s].a === key ? segs[s].b : segs[s].a
      if (key === start) { closed = true; break }
      keys.push(key)
    }
    // Points closer than a micron are one: a cut through a mesh point makes two. A kept point's segment is the one
    // that reaches it.
    const R = [cut.get(keys[0])![0]], Z = [cut.get(keys[0])![1]], C: number[] = []
    for (let i = 1; i < keys.length; i++) {
      const [r, z] = cut.get(keys[i])!
      if (Math.hypot(r - R[R.length - 1], z - Z[Z.length - 1]) < 1e-3) continue
      R.push(r); Z.push(z); C.push(cads[i - 1])
    }
    if (closed) {
      if (R.length > 1 && Math.hypot(R[R.length - 1] - R[0], Z[Z.length - 1] - Z[0]) < 1e-3) { R.pop(); Z.pop(); C.pop() }
      C.push(cads[cads.length - 1])
    }
    if (R.length >= 2) lines.push({ r: R, z: Z, cad: C, closed })
  }
  for (const [key, list] of meets) if (list.length === 1 && !used[list[0]]) walk(key)
  for (let s = 0; s < segs.length; s++) if (!used[s]) walk(segs[s].a)
  // How far the model strays from round: each point's distance, in (r, z), to the nearest profile segment. A sample of
  // at most 4,000 points is enough to tell a round model from one that isn't.
  let radius = 0
  for (const l of lines) for (const r of l.r) radius = Math.max(radius, r)
  let deviation = 0
  const step = Math.max(1, Math.floor(nv / 4000))
  for (let v = 0; v < nv; v += step) {
    const r = Math.hypot(P[3 * v] - cx, P[3 * v + 1] - cy), z = P[3 * v + 2]
    let best = Infinity
    for (const l of lines) {
      const n = l.r.length, segsN = l.closed ? n : n - 1
      for (let i = 0; i < segsN; i++) best = Math.min(best, segDist(r, z, l.r[i], l.z[i], l.r[(i + 1) % n], l.z[(i + 1) % n]))
    }
    deviation = Math.max(deviation, best)
  }
  // How much of the profile turned round the model covers, by surface area (Pappus: a segment turned round sweeps 2π
  // times its mean radius times its length): under 1 where the model has openings or is part of a turn, over 1 where
  // something on it isn't round.
  let turned = 0
  for (const l of lines) {
    const n = l.r.length, segsN = l.closed ? n : n - 1
    for (let i = 0; i < segsN; i++) { const j = (i + 1) % n; turned += Math.PI * (l.r[i] + l.r[j]) * Math.hypot(l.r[j] - l.r[i], l.z[j] - l.z[i]) }
  }
  return { cx, cy, lines, deviation, radius, coverage: turned > 0 ? at / turned : 0 }
}

const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const ux = bx - ax, uy = by - ay, l = ux * ux + uy * uy
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / l)) : 0
  return Math.hypot(x - ax - t * ux, y - ay - t * uy)
}

/** How far a model may stray from round for Aligned rows, mm: CAD tessellations put their points on the true surface
 * and cut it between them, by up to a few tenths of a mm on Gil's 120 mm penholder. */
export const roundTolerance = (radius: number) => Math.max(0.3, 0.006 * radius)

// A row: where it sits on the profile, and what it is. pole: a single point on the axis; rim: the model's rim; edge: a
// sharp edge or CAD face border, kept as one; bend: a corner of the profile too soft to keep as a sharp edge but too
// sharp for rows to cross, such as the floor of a bowl meeting its wall; plain: between them. fromPole: in the span next
// to a pole, how many rows from it.
type Row = { r: number; z: number; u: number; kind: 'pole' | 'rim' | 'edge' | 'bend' | 'plain'; fromPole?: number }
type Break = 'edge' | 'bend' | null

// A corner of the profile turning more than this, degrees, gets a ring of its own, as a sharp edge does but not kept
// as one. Rows crossing it would cut it, leaving triangles off the model: a cone widening at 37° from upright meets its
// floor turning 53°, under a Sharp edges angle of 60°, and rows across that corner left 198 triangles more than the
// remesh allows off it (up to 0.57 mm at Triangle size 6 mm). It matters only with Sharp edges above it or off: at the
// default, 30°, such corners are sharp edges. Above a STEP import's facets, which turn at most its angular deflection
// (14.3°), and those of the models tested (Gil's penholders and the sample vase at most 4.3°); a coarsely exported
// STL's smooth round can turn more a facet, and each such corner would get a ring.
export const BEND = 30
const COS_BEND = Math.cos((BEND * Math.PI) / 180)

// A profile line with each segment longer than most split evenly, each piece on the segment's CAD face.
export function finer(l: ProfileLine, most: number): ProfileLine {
  const n = l.r.length, segs = l.closed ? n : n - 1, r: number[] = [], z: number[] = [], cad: number[] = []
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n, m = Math.max(1, Math.ceil(Math.hypot(l.r[j] - l.r[i], l.z[j] - l.z[i]) / most))
    for (let t = 0; t < m; t++) { r.push(l.r[i] + ((l.r[j] - l.r[i]) * t) / m); z.push(l.z[i] + ((l.z[j] - l.z[i]) * t) / m); cad.push(l.cad[i] ?? -1) }
  }
  if (!l.closed) { r.push(l.r[n - 1]); z.push(l.z[n - 1]) }
  return { r, z, cad, closed: l.closed }
}

// How much taller rows are made where the wall leans, in or out. On an upright wall the rows' slanted walls climb at
// atan(k·tan 30°); where the wall leans by β from upright (on the model as squeezed), a wall crossing the rows at the
// same angle on the surface climbs less, as the surface itself climbs less. Rows taller by 1/√(cos²β − sin²β/3) keep it
// climbing just as steeply (the stretch k drops out). That is 1.22 at 30° of lean, 1.73 at 45°, and has no answer past
// 60°, where no wall on the surface climbs so steeply: rows are at most twice as tall, which leaves their triangles'
// smallest angle 32°, and on surfaces flatter than that, such as a floor or a dome's top, they fade back to even.
export const MOST_TALLER = 2
export function taller(cosLean: number): number {
  const c2 = cosLean * cosLean, s2 = 1 - c2, d = c2 - s2 / 3
  const lean = Math.acos(Math.min(1, Math.abs(cosLean))) * 180 / Math.PI
  if (lean >= 75) return 1
  if (lean >= 60 || d <= 0) return MOST_TALLER - ((MOST_TALLER - 1) * (lean - 60)) / 15
  return Math.min(MOST_TALLER, 1 / Math.sqrt(d))
}

// The rows along one profile line: its ends, rims, sharp corners and bends are rows, and between them rows as close to
// the height h apart as fit (taller where the wall leans, up to cap[i] times on segment i), measured along the profile
// squeezed by k. Each row's u: how many rows from the line's start; q: each segment's height factor as used.
function rowsOf(l: ProfileLine, k: number, h: number, cap: Float64Array, breakAt: (i: number) => Break, poleR: number) {
  const n = l.r.length, segs = l.closed ? n : n - 1
  // Arc length along the squeezed profile, at each point (and back to the start, for a loop), and U, the count of rows
  // that fit up to it.
  const S = [0], U = [0], q = new Float64Array(segs)
  for (let i = 0; i < segs; i++) {
    const dr = l.r[(i + 1) % n] - l.r[i], dz = (l.z[(i + 1) % n] - l.z[i]) / k, len = Math.hypot(dr, dz)
    q[i] = len > 0 ? Math.max(1, Math.min(taller(dz / len), cap[i])) : 1
    S.push(S[i] + len)
    U.push(U[i] + len / (h * q[i]))
  }
  // The profile point u rows along.
  const at = (u: number): [number, number] => {
    if (l.closed) u = ((u % U[segs]) + U[segs]) % U[segs]
    let lo = 0, hi = segs
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (U[mid] <= u) lo = mid; else hi = mid }
    const t = U[hi] > U[lo] ? (u - U[lo]) / (U[hi] - U[lo]) : 0, j = hi % n
    return [l.r[lo] + t * (l.r[j] - l.r[lo]), l.z[lo] + t * (l.z[j] - l.z[lo])]
  }
  const kinds: Break[] = l.r.map((_, i) => breakAt(i)), total = U[segs]
  // How many rows apart two points of the line are (either way round a loop).
  const apart = (i: number, j: number) => { const d = Math.abs(U[i] - U[j]); return l.closed ? Math.min(d, total - d) : d }
  // The ends and sharp edges are rows; a bend is one only if it is a quarter of a row or more from every row kept so
  // far, the lowest bends first (then the sharpest), so a chamfered bed edge keeps its bed edge. Two rings closer than
  // that make sliver triangles (a 0.3 mm chamfer at a bed edge, a tenth of a row, gave triangles down to 10.5°), and
  // rows crossing so small a corner stay near it anyway; at a quarter the smallest angle is about 23°.
  const breaks: number[] = []
  for (let i = 0; i < n; i++) if ((!l.closed && (i === 0 || i === n - 1)) || kinds[i] === 'edge') breaks.push(i)
  const turnOf = (i: number) => {
    const p = (i + n - 1) % n, q = (i + 1) % n, u = [l.r[i] - l.r[p], l.z[i] - l.z[p]], w = [l.r[q] - l.r[i], l.z[q] - l.z[i]]
    return (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(w[0], w[1]) || 1)
  }
  const bends = [...kinds.keys()].filter(i => kinds[i] === 'bend').sort((x, y) => l.z[x] - l.z[y] || turnOf(x) - turnOf(y))
  for (const i of bends) { if (breaks.every(j => apart(i, j) >= 0.25)) breaks.push(i); else kinds[i] = null }
  breaks.sort((x, y) => x - y)
  const kindAt = (i: number): Row['kind'] => !l.closed && (i === 0 || i === n - 1) ? (l.r[i] <= poleR ? 'pole' : 'rim') : kinds[i] ?? 'edge'
  const rows: Row[] = []
  // pole: the span starts (1) or ends (−1) at a pole, or both (2). least: the fewest rows it may have.
  const span = (u0: number, u1: number, first: Row['kind'] | null, pole = 0, least = 1) => {
    const m = Math.max(least, Math.round(u1 - u0))
    for (let j = 0; j < m; j++) {
      const u = u0 + (j * (u1 - u0)) / m, [r, z] = at(u)
      const fromPole = pole === 2 ? Math.min(j, m - j) : pole > 0 ? j : m - j
      rows.push({ r, z, u, kind: j === 0 && first ? first : 'plain', ...(pole && j > 0 ? { fromPole } : {}) })
    }
  }
  if (!l.closed) {
    for (let b = 0; b + 1 < breaks.length; b++) {
      const k0 = kindAt(breaks[b]), k1 = breaks[b + 1] === n - 1 ? kindAt(n - 1) : 'edge'
      span(U[breaks[b]], U[breaks[b + 1]], k0, k0 === 'pole' ? (k1 === 'pole' ? 2 : 1) : k1 === 'pole' ? -1 : 0)
    }
    rows.push({ r: l.r[n - 1], z: l.z[n - 1], u: U[segs], kind: kindAt(n - 1) })
    for (const row of rows) if (row.kind === 'pole') row.r = 0
  } else if (!breaks.length) span(0, U[segs], null, 0, 3)
  // A loop: from its first break round to it again, or all the way round from its start; at least three rows, so it
  // closes into a solid however short it is.
  else for (let b = 0; b < breaks.length; b++) span(U[breaks[b]], b + 1 < breaks.length ? U[breaks[b + 1]] : U[segs] + U[breaks[0]], kindAt(breaks[b]), 0, Math.ceil(3 / breaks.length))
  return { rows, closed: l.closed, U, q }
}

export const KEEP_REFUSAL = 'Aligned rows can’t keep faces as they are yet. Choose Stop keeping on them in the Edit tab, or turn Aligned rows off.'
const rimRefusal = (rims: number, rows: number) => `Aligned rows need a model turned about Z without openings. This one has ${rims} ${rims === 1 ? 'rim' : 'rims'} where its profile turned round has ${rows}, so the rings would cover an opening over. Turn Aligned rows off for this model.`
// How near the axis a profile's end is a pole, a single point, rather than a rim, mm.
const poleOf = (prof: Profile) => Math.max(1e-3, 1e-4 * prof.radius)

/** The model's profile if Aligned rows can lay it in rings: turned about Z, round within roundTolerance, covering its
 * profile turned round, and with as many rims as the profile has rim ends (no openings, not part of a turn). Otherwise
 * why not, as the remesh says it. The Overhang view asks too, so it shows Aligned rows' climb only where the remesh
 * will use them. The remesh counts the rim rows it builds again, as a check. */
export function roundProfile(mesh: Mesh): Profile | string {
  const prof = revolutionProfile(mesh)
  if (typeof prof === 'string') return `Aligned rows need a model turned about Z, such as a cup or vase. ${prof} Turn Aligned rows off for this model.`
  const tol = roundTolerance(prof.radius)
  if (prof.deviation > tol) return `Aligned rows need a model turned about Z, such as a cup or vase. This one strays up to ${prof.deviation.toFixed(1)} mm from round (more than ${tol.toFixed(1)} mm), so it can’t be laid out in rings yet. Turn Aligned rows off for this model.`
  if (Math.abs(prof.coverage - 1) > COVERAGE_TOLERANCE) return prof.coverage < 1
    ? `Aligned rows need a model turned all the way round Z. This one covers ${Math.round(prof.coverage * 100)} % of its profile turned round: it has openings, or is part of a turn, and the rings would cover them over. Turn Aligned rows off for this model.`
    : `Aligned rows need a model turned about Z. This one has ${Math.round((prof.coverage - 1) * 100)} % more surface than its profile turned round, so something on it isn’t round. Turn Aligned rows off for this model.`
  // Each open line's ends off the axis are rims, as rowsOf lays them.
  const poleR = poleOf(prof), rimEnds = prof.lines.reduce((n, l) => n + (l.closed ? 0 : +(l.r[0] > poleR) + +(l.r[l.r.length - 1] > poleR)), 0)
  const rims = rimLoops(mesh).length
  if (rims !== rimEnds) return rimRefusal(rims, rimEnds)
  return prof
}

/** The remesh in level rows. Even, or stretched along Z only; nothing kept as it is. */
export function alignedRemesh(mesh: Mesh, s: RemeshSettings, keep: Uint8Array | null = null): RemeshResult {
  const t0 = performance.now()
  if (s.graded) throw new Error('Aligned rows are for an Even or Stretched remesh, not a Graded one.')
  const st = s.stretch && s.stretch.ratio > 1 ? s.stretch : null
  if (st && (st.axis !== 'z' || ((st.angle % 180) + 180) % 180 !== 0)) throw new Error('Aligned rows run level round Z, so they need the stretch along Z, not turned. Turn Aligned rows off for this direction.')
  if (keep?.some(x => x)) throw new Error(KEEP_REFUSAL)
  const prof = roundProfile(mesh)
  if (typeof prof === 'string') throw new Error(prof)
  const tol = roundTolerance(prof.radius), k = st?.ratio ?? 1, a = s.size * ALIGNED_SHARE, h = (a * Math.sqrt(3)) / 2
  const cosSharp = Math.cos((s.sharpAngle * Math.PI) / 180), cadOn = !!mesh.cad && s.cadBorders === true
  const poleR = poleOf(prof), far = TALL_FAR * farLimit(s.size)
  const grid = new FaceGrid(mesh)
  // The model's rims and its sharp edges (or CAD face borders), as segments, for the rows on them.
  const segsOf = (pairs: number[][]) => pairs.map(([u, w]) => [0, 1, 2].map(c => mesh.positions[3 * u + c]).concat([0, 1, 2].map(c => mesh.positions[3 * w + c])))
  const rims = rimLoops(mesh), rimSegs = segsOf(rims.flatMap(loop => loop.map((v, i) => [v, loop[(i + 1) % loop.length]])))
  const sharp = sharpEdgePairs(mesh, s.keepSharp ? s.sharpAngle : null, cadOn ? mesh.cad! : null), sharpPairs: number[][] = []
  for (let i = 0; i < sharp.length; i += 2) sharpPairs.push([sharp[i], sharp[i + 1]])
  const edgeSegs = segsOf(sharpPairs)
  const onto = (p: V3, list: number[][]): V3 | null => {
    let best = Infinity, out: V3 | null = null
    for (const g of list) {
      const ux = g[3] - g[0], uy = g[4] - g[1], uz = g[5] - g[2], l = ux * ux + uy * uy + uz * uz
      const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - g[0]) * ux + (p[1] - g[1]) * uy + (p[2] - g[2]) * uz) / l)) : 0
      const q: V3 = [g[0] + t * ux, g[1] + t * uy, g[2] + t * uz], d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      if (d < best) { best = d; out = q }
    }
    return best <= 4 * tol ? out : null
  }
  // The segments a row at height z can be put on: level ones (a round model's rims and sharp edges are level circles,
  // its CAD seams up the wall are not) within reach of it.
  const near = (list: number[][], z: number) => list.filter(g => {
    const lo = Math.min(g[2], g[5]), hi = Math.max(g[2], g[5])
    return hi - lo <= 0.5 * Math.hypot(g[3] - g[0], g[4] - g[1], g[5] - g[2]) && lo - 4 * tol <= z && z <= hi + 4 * tol
  })
  const project = (p: V3): V3 => { const hit = grid.nearest(p); return hit.face >= 0 ? closestOnTriangle(p, mesh, hit.face) : p }

  // One line's rings and triangles, numbered from base; strip: each triangle's strip (the row it starts from); gap:
  // each triangle's centre's distance from the model.
  const build = (rows: Row[], closed: boolean, base: number) => {
    const positions: number[] = [], indices: number[] = [], features: number[] = [], strip: number[] = []
    // How many points each ring has.
    const counts: number[] = []
    for (const row of rows) {
      const prev = counts[counts.length - 1]
      if (row.kind === 'pole') { counts.push(1); continue }
      const around = 2 * Math.PI * row.r
      // Round a pole, rings of 6, 12, 18… points, as a flat hexagonal lattice has round a point, while they stay near
      // the aim apart (a dome's rings are shorter than a disc's); elsewhere as many as fit at the aim.
      const six = row.fromPole ? 6 * row.fromPole : 0
      counts.push(six && around / six >= 0.8 * a && around / six <= 1.15 * a ? six
        : prev > 1 && around / prev >= COUNT_RULE.low * a && around / prev <= COUNT_RULE.high * a ? prev : Math.max(3, Math.round(around / (COUNT_RULE.mid * a))))
    }
    const angles = ringAngles(counts)
    const rings: { start: number; angles: number[] }[] = []
    let border = 0, rimRows = 0
    rows.forEach((row, j) => {
      const start = base + positions.length / 3
      const cands = row.kind === 'rim' ? near(rimSegs, row.z) : row.kind === 'edge' ? near(edgeSegs, row.z) : null
      for (const t of angles[j]) {
        const p: V3 = counts[j] === 1 ? [prof.cx, prof.cy, row.z] : [prof.cx + row.r * Math.cos(t), prof.cy + row.r * Math.sin(t), row.z]
        const q = cands ? onto(p, cands) : null
        positions.push(...(q ?? project(p)))
      }
      const count = counts[j]
      if (row.kind === 'edge' && count > 2) for (let i = 0; i < count; i++) features.push(start + i, start + (i + 1) % count)
      if (row.kind === 'rim') { border += count; rimRows++ }
      rings.push({ start, angles: angles[j] })
    })
    for (let j = 0; j + 1 < rings.length; j++) { const f0 = indices.length; zip(rings[j], rings[j + 1], indices); for (let f = f0; f < indices.length; f += 3) strip.push(j) }
    if (closed && rings.length > 2) { const f0 = indices.length; zip(rings[rings.length - 1], rings[0], indices); for (let f = f0; f < indices.length; f += 3) strip.push(rings.length - 1) }
    const P = (v: number, c: number) => positions[3 * (v - base) + c]
    const gap: number[] = []
    let agree = 0
    for (let f = 0; f < indices.length; f += 3) {
      const [A, B, C] = [indices[f], indices[f + 1], indices[f + 2]]
      const u = [0, 1, 2].map(c => P(B, c) - P(A, c)), w = [0, 1, 2].map(c => P(C, c) - P(A, c))
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
      const hit = grid.nearest([0, 1, 2].map(c => (P(A, c) + P(B, c) + P(C, c)) / 3) as V3)
      gap.push(hit.distance)
      if (hit.face < 0) continue
      const mn = faceNormal(mesh, hit.face)
      agree += Math.sign(nn[0] * mn[0] + nn[1] * mn[1] + nn[2] * mn[2])
    }
    // Turned the way the model faces: most triangles against their nearest model face.
    if (agree < 0) for (let f = 0; f < indices.length; f += 3) { const t = indices[f + 1]; indices[f + 1] = indices[f + 2]; indices[f + 2] = t }
    return { positions, indices, features, strip, gap, border, rimRows }
  }

  const positions: number[] = [], indices: number[] = [], features: number[] = []
  // Appended one by one: spreading a fine mesh's hundreds of thousands of numbers into push overflows the call stack.
  const append = (to: number[], from: number[]) => { for (const x of from) to.push(x) }
  let borderEdges = 0, rimRows = 0
  for (const whole of prof.lines) {
    // Segments split to a triangle's edge at most, so the gap loop below makes rows less tall only near the curve that
    // needs it: a straight wall is one segment, and a rounded bed edge would otherwise cost the whole wall its taller
    // rows. Where nothing is made less tall, the rows are the same.
    const line = finer(whole, a)
    const n = line.r.length, segs = line.closed ? n : n - 1
    // An edge where the profile turns more than the sharp-edge angle (the turn is the angle between the faces there),
    // or, with CAD face borders on, where it passes from one CAD face to another; a bend where it turns more than BEND.
    const breakAt = (i: number): Break => {
      if (!line.closed && (i === 0 || i === n - 1)) return null
      const p = (i + n - 1) % n, q = (i + 1) % n
      const u = [line.r[i] - line.r[p], line.z[i] - line.z[p]], w = [line.r[q] - line.r[i], line.z[q] - line.z[i]]
      const lu = Math.hypot(u[0], u[1]), lw = Math.hypot(w[0], w[1])
      const turn = lu > 0 && lw > 0 ? (u[0] * w[0] + u[1] * w[1]) / (lu * lw) : 1
      if (s.keepSharp && turn < cosSharp) return 'edge'
      const before = line.cad[(i + line.cad.length - 1) % line.cad.length], after = line.cad[i % line.cad.length]
      if (cadOn && before >= 0 && after >= 0 && before !== after) return 'edge'
      return turn < COS_BEND ? 'bend' : null
    }
    // Taller rows cut more off a curved profile. Built, then measured: where a strip's triangles sit farther than far
    // from the model, its rows are made less tall (never less than even) and the line is built again.
    const cap = new Float64Array(segs).fill(MOST_TALLER)
    let out: ReturnType<typeof build> | null = null
    for (let pass = 0; pass < 12; pass++) {
      const laid = rowsOf(line, k, h, cap, breakAt, poleR)
      out = build(laid.rows, laid.closed, positions.length / 3)
      const total = laid.U[segs], bad: [number, number][] = []
      out.gap.forEach((g, f) => {
        if (!(g > far)) return
        const j = out!.strip[f], u0 = laid.rows[j].u, u1 = j + 1 < laid.rows.length ? laid.rows[j + 1].u : laid.rows[0].u + total
        if (!bad.some(b => b[0] === u0)) bad.push([u0, u1])
      })
      let lowered = false
      for (let i = 0; i < segs; i++) {
        const near = bad.some(([u0, u1]) => [0, total].some(lap => laid.U[i] + lap < u1 && laid.U[i + 1] + lap > u0))
        if (near && laid.q[i] > 1) { cap[i] = Math.max(1, 0.85 * laid.q[i]); lowered = true }
      }
      if (!lowered) break
    }
    append(positions, out!.positions); append(indices, out!.indices); append(features, out!.features)
    borderEdges += out!.border; rimRows += out!.rimRows
  }
  // Each rim of the model is a rim ring of its profile; more rims are openings the rings would cover over.
  if (rims.length !== rimRows) throw new Error(rimRefusal(rims.length, rimRows))
  const nv = positions.length / 3
  return {
    mesh: { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) }, sources: new Int32Array(nv).fill(-1),
    sharpEdges: features.length / 2, borderEdges, ms: performance.now() - t0, features: Uint32Array.from(features),
  }
}

// Each ring's angles round the axis, radians, increasing, within a turn of its first: evenly spaced, each ring half a
// step round from the one before, so the rows stagger like bricks.
//
// Tried and dropped: making each point halfway between two of the ring it comes from, dropping points to lose them.
// That keeps every edge off upright, but the gaps a dropped point leaves spread too slowly, so near the 120 mm
// penholder's rim, where the rings lose a few points each, triangles grew wide (up to 1.65 mm off the model, 23
// flagged, the smallest angle 18°), and there were more flat struts, not fewer (93 against 77).
export function ringAngles(counts: number[]): number[][] {
  const out: number[][] = []
  let phase = 0
  counts.forEach((n, j) => {
    if (j > 0) phase += Math.PI / counts[j - 1]
    out.push(Array.from({ length: n }, (_, i) => phase + (2 * Math.PI * i) / n))
  })
  return out
}

// Triangles between two rings, A then B along the profile, zipped in order round the axis: each step goes on along
// whichever ring's next point comes first, so staggered rows alternate up and down triangles. A ring of one point (a
// pole) makes a fan.
function zip(A: { start: number; angles: number[] }, B: { start: number; angles: number[] }, out: number[]) {
  const nA = A.angles.length, nB = B.angles.length, TAU = 2 * Math.PI
  // A's angle i steps on, and B's, unwrapped round from A's first.
  const a = (i: number) => A.angles[i % nA] + TAU * Math.floor(i / nA)
  let kk = 0, best = Infinity
  B.angles.forEach((t, k) => { const d = Math.abs(((t - A.angles[0] + Math.PI) % TAU + TAU) % TAU - Math.PI); if (d < best) { best = d; kk = k } })
  const lift = A.angles[0] + ((((B.angles[kk] - A.angles[0] + Math.PI) % TAU) + TAU) % TAU - Math.PI) - B.angles[kk]
  const b = (j: number) => B.angles[(kk + j) % nB] + lift + TAU * Math.floor((kk + j) / nB)
  const bAt = (j: number) => B.start + ((kk + j) % nB)
  for (let i = 0, j = 0; i < nA || j < nB;) {
    const canA = nA > 1 && i < nA, canB = nB > 1 && j < nB
    if (!canA && !canB) break
    if (canA && (!canB || a(i + 1) <= b(j + 1))) { out.push(A.start + (i % nA), A.start + ((i + 1) % nA), bAt(j)); i++ }
    else { out.push(A.start + (nA === 1 ? 0 : i % nA), bAt(j + 1), bAt(j)); j++ }
  }
}
