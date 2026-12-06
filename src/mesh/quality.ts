// Measurements shown before and after a remesh, and the checks run after each one.
// - measure: triangle and point counts, edge lengths, thin triangles (smallest angle under 20°), the smallest-angle
//   histogram, sharp loops, rims, and the size Growth Studio scales the model by.
// - wallCheck: a new triangle is flagged when it faces away from the original face nearest its centre (it reaches
//   across a thin wall), or when its centre sits too far from the original. The far limit grows with the triangle size,
//   because a correct triangle's centre sits farther from a curve as triangles grow.
// - backDistance: the farthest a point of the original is from the new mesh, which catches cut corners and lost steps.
import { edgeUse } from './meshCheck'
import { openLength, rimLoops } from './clean'
import type { Mesh } from './types'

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

// Nearest-face search over a uniform grid of triangle boxes.
export class FaceGrid {
  private cell: number
  private map = new Map<string, number[]>()
  constructor(private m: Mesh, cell?: number) {
    const P = m.positions, F = m.indices
    let total = 0
    for (let f = 0; f < F.length / 3; f++) total += len(sub(P, F[3 * f], F[3 * f + 1]))
    // Cells never smaller than 1/256 of the model's span, so a model metres across (or a long CAD sliver) can't need
    // more cells than a Map holds.
    let span = 0
    for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < P.length; i += 3) { lo = Math.min(lo, P[i]); hi = Math.max(hi, P[i]) } if (hi > lo) span = Math.max(span, hi - lo) }
    this.cell = Math.max(cell ?? Math.max(1e-6, 2 * total / Math.max(1, F.length / 3)), span / 256)
    for (let f = 0; f < F.length / 3; f++) {
      const lo = [0, 1, 2].map(k => Math.floor(Math.min(P[3 * F[3 * f] + k], P[3 * F[3 * f + 1] + k], P[3 * F[3 * f + 2] + k]) / this.cell))
      const hi = [0, 1, 2].map(k => Math.floor(Math.max(P[3 * F[3 * f] + k], P[3 * F[3 * f + 1] + k], P[3 * F[3 * f + 2] + k]) / this.cell))
      for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
        const key = `${i},${j},${k}`
        let list = this.map.get(key)
        if (!list) this.map.set(key, (list = []))
        list.push(f)
      }
    }
  }
  // The nearest face that passes a test, searching no farther than maxDistance. face is -1 when none is found.
  nearestWhere(p: V3, test: (face: number) => boolean, maxDistance: number): { face: number; distance: number } {
    const c = p.map(x => Math.floor(x / this.cell))
    const reach = Math.max(1, Math.ceil(maxDistance / this.cell))
    let best = Infinity, face = -1
    const seen = new Set<number>()
    for (let i = c[0] - reach; i <= c[0] + reach; i++) for (let j = c[1] - reach; j <= c[1] + reach; j++) for (let k = c[2] - reach; k <= c[2] + reach; k++) {
      for (const f of this.map.get(`${i},${j},${k}`) ?? []) {
        if (seen.has(f)) continue
        seen.add(f)
        if (!test(f)) continue
        const d = pointTriangle(p, this.m, f)
        if (d < best && d <= maxDistance) { best = d; face = f }
      }
    }
    return { face, distance: best }
  }

  nearest(p: V3): { face: number; distance: number } {
    const c = p.map(x => Math.floor(x / this.cell))
    let best = Infinity, face = -1
    for (let r = 1; r <= 64; r *= 2) {
      const seen = new Set<number>()
      for (let i = c[0] - r; i <= c[0] + r; i++) for (let j = c[1] - r; j <= c[1] + r; j++) for (let k = c[2] - r; k <= c[2] + r; k++) {
        for (const f of this.map.get(`${i},${j},${k}`) ?? []) {
          if (seen.has(f)) continue
          seen.add(f)
          const d = pointTriangle(p, this.m, f)
          if (d < best) { best = d; face = f }
        }
      }
      // Anything nearer than the searched box is found; stop once the best is inside it.
      if (face >= 0 && best <= (r - 0.5) * this.cell) break
    }
    return { face, distance: best }
  }
}

export type WallCheck = { flagged: number[]; facingAway: number; far: number; maxGap: number; limit: number }

export function farLimit(size: number) { return Math.max(0.3, 0.05 * size) }

// skip, if given, names triangles not to check: those kept as they are, which are the original surface.
export function wallCheck(original: Mesh, remeshed: Mesh, size: number, skip?: (face: number) => boolean): WallCheck {
  const grid = new FaceGrid(original)
  const P = remeshed.positions, F = remeshed.indices, limit = farLimit(size)
  const flagged: number[] = []
  let facingAway = 0, far = 0, maxGap = 0
  for (let f = 0; f < F.length / 3; f++) {
    if (skip?.(f)) continue
    const c: V3 = [0, 1, 2].map(k => (P[3 * F[3 * f] + k] + P[3 * F[3 * f + 1] + k] + P[3 * F[3 * f + 2] + k]) / 3) as V3
    const { face, distance } = grid.nearest(c)
    maxGap = Math.max(maxGap, distance)
    const a = faceNormal(remeshed, f), b = faceNormal(original, face)
    const away = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < -0.5
    if (away) facingAway++
    if (distance > limit) far++
    if (away || distance > limit) flagged.push(f)
  }
  return { flagged, facingAway, far, maxGap, limit }
}

// The Gap view: how far each new triangle sits from the original surface, in mm, the most of its centre, its edge
// midpoints and its corners (corners are usually on the original; the centre and midpoints show how far a flat
// triangle cuts across a curve). skip names triangles to report as 0: those kept as they are.
export function gapMap(original: Mesh, remeshed: Mesh, skip?: (face: number) => boolean): Float32Array {
  const grid = new FaceGrid(original)
  const P = remeshed.positions, F = remeshed.indices, nf = F.length / 3
  const atPoint = new Float64Array(P.length / 3).fill(-1)
  const point = (v: number) => atPoint[v] >= 0 ? atPoint[v] : (atPoint[v] = grid.nearest([P[3 * v], P[3 * v + 1], P[3 * v + 2]]).distance)
  const mids = new Map<number, number>(), nv = P.length / 3
  const mid = (a: number, b: number) => {
    const key = a < b ? a * nv + b : b * nv + a
    let d = mids.get(key)
    if (d === undefined) mids.set(key, d = grid.nearest([0, 1, 2].map(k => (P[3 * a + k] + P[3 * b + k]) / 2) as V3).distance)
    return d
  }
  const out = new Float32Array(nf)
  for (let f = 0; f < nf; f++) {
    if (skip?.(f)) continue
    const a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2]
    const centre = grid.nearest([0, 1, 2].map(k => (P[3 * a + k] + P[3 * b + k] + P[3 * c + k]) / 3) as V3).distance
    out[f] = Math.max(centre, mid(a, b), mid(b, c), mid(c, a), point(a), point(b), point(c))
  }
  return out
}

// The farthest any point or face centre of the original sits from the new mesh.
export function backDistance(original: Mesh, remeshed: Mesh): number {
  const grid = new FaceGrid(remeshed)
  const P = original.positions, F = original.indices
  let worst = 0
  for (let v = 0; v < P.length / 3; v++) worst = Math.max(worst, grid.nearest([P[3 * v], P[3 * v + 1], P[3 * v + 2]]).distance)
  for (let f = 0; f < F.length / 3; f++) {
    const c: V3 = [0, 1, 2].map(k => (P[3 * F[3 * f] + k] + P[3 * F[3 * f + 1] + k] + P[3 * F[3 * f + 2] + k]) / 3) as V3
    worst = Math.max(worst, grid.nearest(c).distance)
  }
  return worst
}

// Distance from a point to a triangle (Ericson, Real-Time Collision Detection, 5.1.5).
function pointTriangle(p: V3, m: Mesh, f: number): number {
  const q = closestOnTriangle(p, m, f)
  return len([p[0] - q[0], p[1] - q[1], p[2] - q[2]])
}

// The nearest point to p on triangle f (Ericson, Real-Time Collision Detection, 5.1.5).
export function closestOnTriangle(p: V3, m: Mesh, f: number): V3 {
  const P = m.positions, F = m.indices
  const A: V3 = [P[3 * F[3 * f]], P[3 * F[3 * f] + 1], P[3 * F[3 * f] + 2]]
  const B: V3 = [P[3 * F[3 * f + 1]], P[3 * F[3 * f + 1] + 1], P[3 * F[3 * f + 1] + 2]]
  const C: V3 = [P[3 * F[3 * f + 2]], P[3 * F[3 * f + 2] + 1], P[3 * F[3 * f + 2] + 2]]
  const d = (u: V3, v: V3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const s = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
  const ab = s(B, A), ac = s(C, A), ap = s(p, A)
  const d1 = d(ab, ap), d2 = d(ac, ap)
  if (d1 <= 0 && d2 <= 0) return A
  const bp = s(p, B), d3 = d(ab, bp), d4 = d(ac, bp)
  if (d3 >= 0 && d4 <= d3) return B
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [A[0] + v * ab[0], A[1] + v * ab[1], A[2] + v * ab[2]] }
  const cp = s(p, C), d5 = d(ab, cp), d6 = d(ac, cp)
  if (d6 >= 0 && d5 <= d6) return C
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [A[0] + w * ac[0], A[1] + w * ac[1], A[2] + w * ac[2]] }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [B[0] + w * (C[0] - B[0]), B[1] + w * (C[1] - B[1]), B[2] + w * (C[2] - B[2])] }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den
  return [A[0] + ab[0] * v + ac[0] * w, A[1] + ab[1] * v + ac[1] * w, A[2] + ab[2] * v + ac[2] * w]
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
// Growth Studio refuses to grow. A grid of cells as wide as the mean edge finds the pairs to test; a pair crosses when
// an edge of one goes through the other (Möller–Trumbore). Triangles lying in one plane over each other aren't found.
export function selfCrossings(m: Mesh): number[] {
  const P = m.positions, F = m.indices, nf = F.length / 3
  if (!nf) return []
  let total = 0
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3]
    total += Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
  }
  // Cells as wide as the mean edge, but at most 4,096 a side, so a long CAD sliver isn't listed in millions.
  let span = 0
  for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (let i = k; i < P.length; i += 3) { a = Math.min(a, P[i]); b = Math.max(b, P[i]) } span = Math.max(span, b - a) }
  const cell = Math.max(total / (3 * nf), span / 4096) || 1
  const grid = new Map<string, number[]>()
  const lo = new Float64Array(3 * nf), hi = new Float64Array(3 * nf)
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 3; k++) {
      const xs = [P[3 * F[3 * f] + k], P[3 * F[3 * f + 1] + k], P[3 * F[3 * f + 2] + k]]
      lo[3 * f + k] = Math.min(...xs); hi[3 * f + k] = Math.max(...xs)
    }
    const c0 = [0, 1, 2].map(k => Math.floor(lo[3 * f + k] / cell)), c1 = [0, 1, 2].map(k => Math.floor(hi[3 * f + k] / cell))
    for (let i = c0[0]; i <= c1[0]; i++) for (let j = c0[1]; j <= c1[1]; j++) for (let l = c0[2]; l <= c1[2]; l++) {
      const key = `${i},${j},${l}`
      const list = grid.get(key)
      if (list) list.push(f); else grid.set(key, [f])
    }
  }
  const crossing = new Uint8Array(nf), tested = new Set<number>()
  const edgeThrough = (p: number, q: number, t: number) => {
    // Does segment p–q pass through triangle t (not just touch it at an end)?
    const o = [P[3 * p], P[3 * p + 1], P[3 * p + 2]], d = [P[3 * q] - o[0], P[3 * q + 1] - o[1], P[3 * q + 2] - o[2]]
    const v0 = 3 * F[3 * t], v1 = 3 * F[3 * t + 1], v2 = 3 * F[3 * t + 2]
    const e1 = [P[v1] - P[v0], P[v1 + 1] - P[v0 + 1], P[v1 + 2] - P[v0 + 2]], e2 = [P[v2] - P[v0], P[v2 + 1] - P[v0 + 1], P[v2 + 2] - P[v0 + 2]]
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]]
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]
    if (Math.abs(det) < 1e-12) return false
    const s = [o[0] - P[v0], o[1] - P[v0 + 1], o[2] - P[v0 + 2]]
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det
    // Strictly inside: an edge that only touches the triangle's border, as at a CAD T-junction, doesn't count.
    if (u < 1e-9 || u > 1 - 1e-9) return false
    const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]]
    const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) / det
    if (v < 1e-9 || u + v > 1 - 1e-9) return false
    const along = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) / det
    return along > 1e-9 && along < 1 - 1e-9
  }
  for (const list of grid.values()) {
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const a = list[x], b = list[y], key = a < b ? a * nf + b : b * nf + a
      if (tested.has(key)) continue
      tested.add(key)
      if ([0, 1, 2].some(k => hi[3 * a + k] < lo[3 * b + k] || hi[3 * b + k] < lo[3 * a + k])) continue
      const A = [F[3 * a], F[3 * a + 1], F[3 * a + 2]], B = [F[3 * b], F[3 * b + 1], F[3 * b + 2]]
      if (A.some(v => B.includes(v))) continue
      const hit = [0, 1, 2].some(k => edgeThrough(A[k], A[(k + 1) % 3], b) || edgeThrough(B[k], B[(k + 1) % 3], a))
      if (hit) { crossing[a] = 1; crossing[b] = 1 }
    }
  }
  const out: number[] = []
  crossing.forEach((c, f) => { if (c) out.push(f) })
  return out
}
