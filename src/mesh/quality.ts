// Measurements shown before and after a remesh, and the checks run after each one.
// - measure: triangle and point counts, edge lengths, thin triangles (smallest angle under 20°), the smallest-angle
//   histogram, sharp loops, rims, and the size Growth Studio scales the model by.
// - wallCheck: a new triangle is flagged when it faces away from the original face nearest its centre (it reaches
//   across a thin wall), or when its centre sits too far from the original. The far limit grows with the triangle size,
//   because a correct triangle's centre sits farther from a curve as triangles grow.
// - backDistance: the farthest a point of the original is from the new mesh, which catches cut corners and lost steps.
// All look up the nearest triangle, and selfCrossings the ones whose boxes touch, in nearest.ts.
import { edgeUse } from './meshCheck'
import { openLength, rimLoops } from './clean'
import { FaceGrid } from './nearest'
import type { Mesh } from './types'

export { closestOnTriangle, FaceGrid } from './nearest'
export const THIN_DEG = 20

type V3 = [number, number, number]
const sub = (P: ArrayLike<number>, a: number, b: number): V3 => [P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]]
const len = (u: V3) => Math.hypot(u[0], u[1], u[2])
const cross = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]

export function faceNormal(m: Mesh, f: number): V3 {
  const P = m.positions, F = m.indices
  const n = cross(sub(P, F[3 * f + 1], F[3 * f]), sub(P, F[3 * f + 2], F[3 * f]))
  const l = len(n) || 1
  return [n[0] / l, n[1] / l, n[2] / l]
}

export function smallestAngles(m: Mesh): Float64Array {
  const P = m.positions, F = m.indices, out = new Float64Array(F.length / 3)
  for (let f = 0; f < out.length; f++) {
    const [a, b, c] = [F[3 * f], F[3 * f + 1], F[3 * f + 2]]
    const ang = (o: number, p: number, q: number) => {
      const u = sub(P, p, o), v = sub(P, q, o)
      const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / ((len(u) * len(v)) || 1)
      return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI
    }
    out[f] = Math.min(ang(a, b, c), ang(b, c, a), ang(c, a, b))
  }
  return out
}

export type Measure = {
  triangles: number; points: number; edgeMin: number; edgeMedian: number; edgeMax: number
  thinShare: number; histogram: number[]; sharpLoops: number; sharpAngle: number; sharpEdges: number; sharpLength: number; area: number; rims: number; rimLength: number
  radius: number; size: [number, number, number]; closed: boolean
}

// sharp, if given: the sharp edges as pairs of points, instead of those bending more than the angle (a stretched remesh,
// whose long triangles meet at angles that would read as sharp).
export function measure(m: Mesh, sharpAngle: number, sharp?: Uint32Array): Measure {
  const P = m.positions, n = P.length / 3
  const { faces, open } = edgeUse(m.indices, n)
  const lengths: number[] = []
  const cos = Math.cos(sharpAngle * Math.PI / 180)
  const parent = new Map<number, number>()
  const find = (x: number): number => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x)!)!); x = parent.get(x)! } return x }
  let sharpEdges = 0, sharpLength = 0
  const given = sharp ? new Set<number>() : null
  if (sharp && given) for (let k = 0; k < sharp.length; k += 2) { const a = sharp[k], b = sharp[k + 1]; given.add(a < b ? a * n + b : b * n + a) }
  for (const [key, list] of faces) {
    const a = Math.floor(key / n), b = key % n
    const l = len(sub(P, a, b))
    lengths.push(l)
    if (list.length !== 2) continue
    const n1 = faceNormal(m, list[0]), n2 = faceNormal(m, list[1])
    // A face with no area has no direction, so it never makes a sharp edge.
    if (given ? given.has(key) : (n1[0] || n1[1] || n1[2]) && (n2[0] || n2[1] || n2[2]) && n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < cos) {
      sharpEdges++; sharpLength += l
      for (const v of [a, b]) if (!parent.has(v)) parent.set(v, v)
      parent.set(find(a), find(b))
    }
  }
  lengths.sort((x, y) => x - y)
  let area = 0
  for (let f = 0; f < m.indices.length / 3; f++) {
    const F = m.indices, a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2]
    const u = sub(P, b, a), w = sub(P, c, a)
    area += len([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]) / 2
  }
  const angles = smallestAngles(m)
  const histogram = new Array(12).fill(0)
  let thin = 0
  for (const a of angles) { histogram[Math.min(11, Math.floor(a / 5))]++; if (a < THIN_DEG) thin++ }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]) }
  const c = lo.map((l, i) => (l + hi[i]) / 2)
  let radius = 0
  for (let i = 0; i < n; i++) radius = Math.max(radius, Math.hypot(P[3 * i] - c[0], P[3 * i + 1] - c[1], P[3 * i + 2] - c[2]))
  return {
    triangles: angles.length, points: n, edgeMin: lengths[0] ?? 0, edgeMedian: lengths[Math.floor(lengths.length / 2)] ?? 0,
    edgeMax: lengths[lengths.length - 1] ?? 0, thinShare: angles.length ? thin / angles.length : 0,
    histogram: histogram.map(h => h / (angles.length || 1)), sharpLoops: new Set([...parent.keys()].map(find)).size, sharpAngle, sharpEdges, sharpLength, area,
    rims: open ? rimLoops(m).length : 0, rimLength: openLength(m), radius,
    size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], closed: open === 0,
  }
}

export type WallCheck = { flagged: number[]; facingAway: number; far: number; maxGap: number; limit: number }

export function farLimit(size: number) { return Math.max(0.3, 0.05 * size) }

// skip, if given, names triangles not to check: those kept as they are, which are the original surface.
export function wallCheck(original: Mesh, remeshed: Mesh, size: number, skip?: (face: number) => boolean): WallCheck {
  return checkSurface(original, remeshed, size, skip).check
}

// The Gap view: how far each new triangle sits from the original surface, in mm, the most of its centre, its edge
// midpoints and its corners (corners are usually on the original; the centre and midpoints show how far a flat
// triangle cuts across a curve). skip names triangles to report as 0: those kept as they are.
export function gapMap(original: Mesh, remeshed: Mesh, skip?: (face: number) => boolean): Float32Array {
  return checkSurface(original, remeshed, 0, skip).gaps
}

// Both at once, as after a remesh: they look up the same centres.
// A gap is the most of seven distances, so a point needs no search once it is known to be no farther than the most so
// far: its distance from any one triangle of the original shows that, and the centre's nearest one usually does.
export function checkSurface(original: Mesh, remeshed: Mesh, size: number, skip?: (face: number) => boolean): { check: WallCheck; gaps: Float32Array } {
  const grid = new FaceGrid(original)
  const P = remeshed.positions, F = remeshed.indices, nf = F.length / 3, limit = farLimit(size)
  const flagged: number[] = [], gaps = new Float32Array(nf)
  let facingAway = 0, far = 0, maxGap = 0
  for (let f = 0; f < nf; f++) {
    if (skip?.(f)) continue
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
    const distance = grid.distance((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)
    maxGap = Math.max(maxGap, distance)
    const u = faceNormal(remeshed, f), v = faceNormal(original, grid.found)
    const away = u[0] * v[0] + u[1] * v[1] + u[2] * v[2] < -0.5
    if (away) facingAway++
    if (distance > limit) far++
    if (away || distance > limit) flagged.push(f)
    let gap = distance
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c, q = k === 0 ? b : k === 1 ? c : a
      gap = Math.max(gap, grid.distance((P[p] + P[q]) / 2, (P[p + 1] + P[q + 1]) / 2, (P[p + 2] + P[q + 2]) / 2, gap))
      gap = Math.max(gap, grid.distance(P[p], P[p + 1], P[p + 2], gap))
    }
    gaps[f] = gap
  }
  return { check: { flagged, facingAway, far, maxGap, limit }, gaps }
}

// The farthest any point or face centre of the original sits from the new mesh. Only the farthest counts, so each
// search stops once its point is known to be no farther than one before.
export function backDistance(original: Mesh, remeshed: Mesh, grid = new FaceGrid(remeshed)): number {
  const P = original.positions, F = original.indices
  let worst = 0
  for (let v = 0; v < P.length; v += 3) worst = Math.max(worst, grid.distance(P[v], P[v + 1], P[v + 2], worst))
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    worst = Math.max(worst, grid.distance((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3, worst))
  }
  return worst
}

// The thinnest wall: from a sample of points, the distance to the nearest face turned the other way, within
// WALL_SEARCH mm. A single open sheet has no such face, and gives null.
export const WALL_SEARCH = 10
export function thinnestWall(m: Mesh, samples = 4000): { thickness: number; at: V3 } | null {
  const P = m.positions, F = m.indices, n = P.length / 3
  const normals = new Float64Array(n * 3)
  for (let f = 0; f < F.length / 3; f++) {
    const fn = cross(sub(P, F[3 * f + 1], F[3 * f]), sub(P, F[3 * f + 2], F[3 * f]))
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) normals[3 * F[3 * f + c] + k] += fn[k]
  }
  const grid = new FaceGrid(m, Math.max(1, WALL_SEARCH / 4))
  const step = Math.max(1, Math.floor(n / samples))
  let best: { thickness: number; at: V3 } | null = null
  for (let v = 0; v < n; v += step) {
    const nv: V3 = [normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]]
    const l = len(nv)
    if (!l) continue
    const p: V3 = [P[3 * v], P[3 * v + 1], P[3 * v + 2]]
    const hit = grid.nearestWhere(p, f => {
      const fn = faceNormal(m, f)
      return (fn[0] * nv[0] + fn[1] * nv[1] + fn[2] * nv[2]) / l < -0.5
    }, WALL_SEARCH)
    if (hit.face >= 0 && hit.distance > 1e-6 && (!best || hit.distance < best.thickness)) best = { thickness: hit.distance, at: p }
  }
  return best
}

// A vertical cut through the model at x = offset (mm): the segments where its faces cross that plane, as (y, z).
export function sectionX(m: Mesh, offset: number, flagged?: Set<number>): Float32Array {
  const P = m.positions, F = m.indices, out: number[] = []
  for (let f = 0; f < F.length / 3; f++) {
    const hits: number[] = []
    for (let k = 0; k < 3; k++) {
      const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3]
      const da = P[3 * a] - offset, db = P[3 * b] - offset
      if ((da < 0) !== (db < 0)) {
        const t = da / (da - db)
        hits.push(P[3 * a + 1] + t * (P[3 * b + 1] - P[3 * a + 1]), P[3 * a + 2] + t * (P[3 * b + 2] - P[3 * a + 2]))
      }
    }
    if (hits.length === 4) out.push(...hits, flagged?.has(f) ? 1 : 0)
  }
  return Float32Array.from(out)
}

// Triangles that pass through another triangle they share no point with: the surface crosses itself there, which
// Growth Studio refuses to grow. Two whose boxes touch are tested; they cross when an edge of one goes through the
// other (Möller–Trumbore). Triangles lying in one plane over each other aren't found.
export function selfCrossings(m: Mesh, grid = new FaceGrid(m)): number[] {
  const P = m.positions, F = m.indices, crossing = new Uint8Array(F.length / 3)
  // Does segment p–q pass through triangle t (not just touch it at an end)?
  const edgeThrough = (p: number, q: number, t: number) => {
    const o0 = P[3 * p], o1 = P[3 * p + 1], o2 = P[3 * p + 2], d0 = P[3 * q] - o0, d1 = P[3 * q + 1] - o1, d2 = P[3 * q + 2] - o2
    const v0 = 3 * F[3 * t], v1 = 3 * F[3 * t + 1], v2 = 3 * F[3 * t + 2]
    const a0 = P[v1] - P[v0], a1 = P[v1 + 1] - P[v0 + 1], a2 = P[v1 + 2] - P[v0 + 2], b0 = P[v2] - P[v0], b1 = P[v2 + 1] - P[v0 + 1], b2 = P[v2 + 2] - P[v0 + 2]
    const h0 = d1 * b2 - d2 * b1, h1 = d2 * b0 - d0 * b2, h2 = d0 * b1 - d1 * b0
    const det = a0 * h0 + a1 * h1 + a2 * h2
    if (Math.abs(det) < 1e-12) return false
    const s0 = o0 - P[v0], s1 = o1 - P[v0 + 1], s2 = o2 - P[v0 + 2]
    const u = (s0 * h0 + s1 * h1 + s2 * h2) / det
    // Strictly inside: an edge that only touches the triangle's border, as at a CAD T-junction, doesn't count.
    if (u < 1e-9 || u > 1 - 1e-9) return false
    const q0 = s1 * a2 - s2 * a1, q1 = s2 * a0 - s0 * a2, q2 = s0 * a1 - s1 * a0
    const v = (d0 * q0 + d1 * q1 + d2 * q2) / det
    if (v < 1e-9 || u + v > 1 - 1e-9) return false
    const along = (b0 * q0 + b1 * q1 + b2 * q2) / det
    return along > 1e-9 && along < 1 - 1e-9
  }
  grid.eachOverlap((a, b) => {
    if (crossing[a] && crossing[b]) return
    const a0 = F[3 * a], a1 = F[3 * a + 1], a2 = F[3 * a + 2], b0 = F[3 * b], b1 = F[3 * b + 1], b2 = F[3 * b + 2]
    if (a0 === b0 || a0 === b1 || a0 === b2 || a1 === b0 || a1 === b1 || a1 === b2 || a2 === b0 || a2 === b1 || a2 === b2) return
    if (edgeThrough(a0, a1, b) || edgeThrough(a1, a2, b) || edgeThrough(a2, a0, b) || edgeThrough(b0, b1, a) || edgeThrough(b1, b2, a) || edgeThrough(b2, b0, a)) crossing[a] = crossing[b] = 1
  })
  const out: number[] = []
  crossing.forEach((c, f) => { if (c) out.push(f) })
  return out
}
