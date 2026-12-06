// Finer at rims (1.8): a Graded remesh's triangles at their Smallest size along the rims and sharp edges you pick,
// growing to the Largest size over the Reach, measured along the surface (inspired by the net-like
// veil of the bamboo fungus). The engine takes a size factor per point (as for painted sizes), and between points it
// follows the factor across each triangle, so long triangles are split first to carry the ramp.
import type { Mesh } from './types'

export type LineKind = 'rim' | 'sharp'
// A rim (a loop of open edges) or a line of sharp edges, as one piece: its point indices, its segments as pairs of
// point indices, and where it is, mm.
export type EdgeLine = { kind: LineKind; points: number[]; segments: number[]; centre: [number, number, number]; length: number; low: number; high: number }
// A pick, stored by where its line is (its kind, centre and length, mm), so a recipe finds it again on the same model,
// and an edit elsewhere doesn't lose it.
export type RimPick = { kind: LineKind; centre: [number, number, number]; length: number }
// reach: how far from the picked lines, along the surface, the triangles grow to the Largest size, mm.
export type RimGrading = { picks: RimPick[]; reach: number }

export const REACH_RANGE: [number, number] = [1, 500]

/** The model's rims and lines of sharp edges (faces meeting at more than sharpAngle, or none), each one piece:
 * rims first, then from the top down, then the longest first. A rim and a sharp edge that meet stay two lines. */
export function edgeLines(m: Mesh, sharpAngle: number | null): EdgeLine[] {
  const P = m.positions, F = m.indices, nv = P.length / 3
  const faces = new Map<number, number[]>()
  for (let f = 0; f < F.length / 3; f++) for (let k = 0; k < 3; k++) {
    const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3], key = a < b ? a * nv + b : b * nv + a, l = faces.get(key)
    if (l) l.push(f); else faces.set(key, [f])
  }
  const normal = (f: number) => {
    const i = 3 * F[3 * f], j = 3 * F[3 * f + 1], k = 3 * F[3 * f + 2]
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2], vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z)
    return l > 0 ? [x / l, y / l, z / l] : null
  }
  const cos = sharpAngle === null ? -Infinity : Math.cos((sharpAngle * Math.PI) / 180)
  const byKind: Record<LineKind, number[]> = { rim: [], sharp: [] }
  for (const [key, fs] of faces) {
    const a = Math.floor(key / nv), b = key % nv
    if (fs.length === 1) byKind.rim.push(a, b)
    // A face with no area has no direction, so it never makes a sharp edge (as in the view's sharp edges).
    else if (fs.length === 2) { const p = normal(fs[0]), q = normal(fs[1]); if (p && q && p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < cos) byKind.sharp.push(a, b) }
  }
  const out: EdgeLine[] = []
  for (const kind of ['rim', 'sharp'] as const) {
    const segs = byKind[kind], up = new Map<number, number>()
    const find = (a: number): number => { let r = a; while (up.get(r) !== r) r = up.get(r)!; while (up.get(a) !== r) { const n = up.get(a)!; up.set(a, r); a = n } return r }
    for (const v of segs) if (!up.has(v)) up.set(v, v)
    for (let i = 0; i < segs.length; i += 2) { const ra = find(segs[i]), rb = find(segs[i + 1]); if (ra !== rb) up.set(ra, rb) }
    const groups = new Map<number, number[]>()
    for (let i = 0; i < segs.length; i += 2) { const r = find(segs[i]), g = groups.get(r); if (g) g.push(segs[i], segs[i + 1]); else groups.set(r, [segs[i], segs[i + 1]]) }
    for (const s of groups.values()) {
      let length = 0, cx = 0, cy = 0, cz = 0, low = Infinity, high = -Infinity
      for (let i = 0; i < s.length; i += 2) {
        const a = 3 * s[i], b = 3 * s[i + 1], l = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2])
        length += l; cx += l * (P[a] + P[b]) / 2; cy += l * (P[a + 1] + P[b + 1]) / 2; cz += l * (P[a + 2] + P[b + 2]) / 2
        low = Math.min(low, P[a + 2], P[b + 2]); high = Math.max(high, P[a + 2], P[b + 2])
      }
      if (!(length > 0)) continue
      out.push({ kind, points: [...new Set(s)], segments: s, centre: [cx / length, cy / length, cz / length], length, low, high })
    }
  }
  const top = (l: EdgeLine) => (l.low + l.high) / 2
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'rim' ? -1 : 1) || top(b) - top(a) || b.length - a.length)
}

export const pickOf = (l: EdgeLine): RimPick => ({ kind: l.kind, centre: [l.centre[0], l.centre[1], l.centre[2]], length: l.length })

/** The line each pick stands for: of its kind, its length within a factor of 1.5, its centre within a twentieth of the
 * model's size (or 1 mm), and of those the nearest in centre and length together, so of two rims round the same
 * centre (a thick cup's inner and outer lip) the one as long as the pick wins; null for a pick the model no longer
 * has. span: the model's largest extent, mm. */
export function findPick(lines: EdgeLine[], p: RimPick, span: number): EdgeLine | null {
  let best: EdgeLine | null = null, bestScore = Infinity
  const near = Math.max(1, span / 20)
  for (const l of lines) {
    if (l.kind !== p.kind || l.length < p.length / 1.5 || l.length > p.length * 1.5) continue
    const d = Math.hypot(l.centre[0] - p.centre[0], l.centre[1] - p.centre[1], l.centre[2] - p.centre[2])
    const score = d + Math.abs(l.length - p.length)
    if (d <= near && score < bestScore) { best = l; bestScore = score }
  }
  return best
}

export function spanOf(m: Mesh): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < m.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.positions[i]); hi[i % 3] = Math.max(hi[i % 3], m.positions[i]) }
  return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0)
}

/** Each point's distance along the surface from the seeds (points at distance 0), mm; Infinity where no path leads.
 * Nearest first along the edges and across the triangles: a front crossing a triangle reaches its third corner from
 * anywhere along the opposite edge, not only from its two ends, so long thin triangles measure true. */
export function surfaceDistance(m: Mesh, seeds: Iterable<number>): Float64Array {
  const P = m.positions, F = m.indices, n = P.length / 3, nf = F.length / 3
  const d = new Float64Array(n).fill(Infinity)
  const start = new Int32Array(n + 1)
  for (let i = 0; i < F.length; i++) start[F[i] + 1]++
  for (let v = 0; v < n; v++) start[v + 1] += start[v]
  const fill = start.slice(0, n), around = new Int32Array(F.length)
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) around[fill[F[3 * f + k]]++] = f
  const len = (a: number, b: number) => Math.hypot(P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2])
  // A binary heap of (distance, point); stale entries are skipped.
  const heapD: number[] = [], heapV: number[] = []
  const push = (dist: number, v: number) => {
    let i = heapD.length; heapD.push(dist); heapV.push(v)
    while (i > 0) { const p = (i - 1) >> 1; if (heapD[p] <= heapD[i]) break; [heapD[p], heapD[i]] = [heapD[i], heapD[p]]; [heapV[p], heapV[i]] = [heapV[i], heapV[p]]; i = p }
  }
  const pop = () => {
    const dist = heapD[0], v = heapV[0], lastD = heapD.pop()!, lastV = heapV.pop()!
    if (heapD.length) {
      heapD[0] = lastD; heapV[0] = lastV
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1; let m2 = i
        if (l < heapD.length && heapD[l] < heapD[m2]) m2 = l
        if (r < heapD.length && heapD[r] < heapD[m2]) m2 = r
        if (m2 === i) break
        ;[heapD[m2], heapD[i]] = [heapD[i], heapD[m2]]; [heapV[m2], heapV[i]] = [heapV[i], heapV[m2]]; i = m2
      }
    }
    return [dist, v] as const
  }
  // The value at c through edge a-b: the least, over points along a-b, of the value there (linear between a and b)
  // plus the straight way to c. Exact for a straight front, a little long for one curving round a point.
  const through = (a: number, b: number, c: number) => {
    const ta = d[a], tb = d[b]
    if (!Number.isFinite(ta) || !Number.isFinite(tb)) return Infinity
    const ex = P[3 * b] - P[3 * a], ey = P[3 * b + 1] - P[3 * a + 1], ez = P[3 * b + 2] - P[3 * a + 2]
    const fx = P[3 * c] - P[3 * a], fy = P[3 * c + 1] - P[3 * a + 1], fz = P[3 * c + 2] - P[3 * a + 2]
    const L = Math.hypot(ex, ey, ez); if (!(L > 0)) return Infinity
    const cx = (ex * fx + ey * fy + ez * fz) / L, cy = Math.sqrt(Math.max(0, fx * fx + fy * fy + fz * fz - cx * cx))
    const g = (s: number) => ta + s * (tb - ta) + Math.hypot(cx - s * L, cy)
    let best = Math.min(g(0), g(1))
    const q = (tb - ta) / L
    if (Math.abs(q) < 1) { const s = (cx - (q * cy) / Math.sqrt(1 - q * q)) / L; if (s > 0 && s < 1) best = Math.min(best, g(s)) }
    return best
  }
  let eps = 0
  for (let i = 0; i < Math.min(n, 1000); i++) eps = Math.max(eps, Math.abs(P[3 * i]), Math.abs(P[3 * i + 1]), Math.abs(P[3 * i + 2]))
  eps = Math.max(1e-12, eps * 1e-9)
  const better = (w: number, nd: number) => { if (nd < d[w] - eps) { d[w] = nd; push(nd, w) } }
  for (const s of seeds) { if (d[s] !== 0) { d[s] = 0; push(0, s) } }
  // Nearest first, as in fast marching: each point taken from the heap improves the other two corners of its faces,
  // along the edge and through the edge to the third corner. A point improved after it was taken goes back on the
  // heap, so the values settle where no triangle improves any; values only fall, each fall more than eps, and the
  // count of points taken is capped all the same.
  for (let budget = 50 * n; heapD.length && budget > 0; budget--) {
    const [dist, v] = pop()
    if (dist > d[v]) continue
    for (let i = start[v]; i < start[v + 1]; i++) {
      const f = around[i], k = F[3 * f] === v ? 0 : F[3 * f + 1] === v ? 1 : 2
      const a = F[3 * f + (k + 1) % 3], b = F[3 * f + (k + 2) % 3]
      if (d[a] > 0) better(a, Math.min(dist + len(v, a), through(v, b, a)))
      if (d[b] > 0) better(b, Math.min(dist + len(v, b), through(v, a, b)))
    }
  }
  return d
}

/** The size factor per point for Finer at rims: the Smallest size on the picked lines, growing evenly with the distance
 * along the surface to the Largest size at the Reach and beyond, as a share of the Largest size. Points no path reaches
 * stay at the Largest. */
export function rimFactors(m: Mesh, lines: EdgeLine[], reach: number, smallest: number, largest: number): Float64Array {
  const seeds = new Set<number>()
  for (const l of lines) for (const v of l.points) seeds.add(v)
  const d = surfaceDistance(m, seeds), lo = Math.min(1, smallest / largest)
  return Float64Array.from(d, x => (Number.isFinite(x) ? lo + (1 - lo) * Math.min(1, x / Math.max(1e-9, reach)) : 1))
}
