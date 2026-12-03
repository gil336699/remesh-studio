// Inside a closed model: whether a point is inside (a ray straight up crosses the skin an odd number of times), and,
// with an edge clearance, at least that far from every triangle. Seeds for the Voronoi scaffold are scattered there.
import { FaceGrid } from '../mesh/quality'
import type { Mesh } from '../mesh/types'
import { Rng } from './random'
import type { Vec3 } from './voronoi'

// A nudge to every ray, off the grid of round numbers models are drawn on, so a ray seldom runs exactly along an edge.
const JX = 1.2345e-7, JY = 2.718e-7

export class Inside {
  readonly lo: Vec3
  readonly hi: Vec3
  private cell: number
  private nx: number
  private ny: number
  private bins: Int32Array[]
  private faces: FaceGrid

  constructor(private m: Mesh) {
    const P = m.positions, F = m.indices, nf = F.length / 3
    const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]) }
    this.lo = lo; this.hi = hi
    // About two triangles' widths a bin, at most 512 across.
    const w = hi[0] - lo[0] || 1, h = hi[1] - lo[1] || 1
    this.cell = Math.max(Math.max(w, h) / 512, Math.sqrt((w * h) / Math.max(1, nf)) * 2)
    this.nx = Math.max(1, Math.ceil(w / this.cell)); this.ny = Math.max(1, Math.ceil(h / this.cell))
    const lists: number[][] = Array.from({ length: this.nx * this.ny }, () => [])
    for (let f = 0; f < nf; f++) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      for (let k = 0; k < 3; k++) { const v = F[f * 3 + k]; x0 = Math.min(x0, P[v * 3]); x1 = Math.max(x1, P[v * 3]); y0 = Math.min(y0, P[v * 3 + 1]); y1 = Math.max(y1, P[v * 3 + 1]) }
      const i0 = this.bin(x0, 0), i1 = this.bin(x1, 0), j0 = this.bin(y0, 1), j1 = this.bin(y1, 1)
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) lists[i + this.nx * j].push(f)
    }
    this.bins = lists.map(l => Int32Array.from(l))
    this.faces = new FaceGrid(m)
  }

  private bin(v: number, axis: 0 | 1) {
    const n = axis === 0 ? this.nx : this.ny
    return Math.min(n - 1, Math.max(0, Math.floor((v - this.lo[axis]) / this.cell)))
  }

  /** Whether the point is inside the model: a ray from it straight up crosses its triangles an odd number of times. */
  contains(x: number, y: number, z: number): boolean {
    if (x < this.lo[0] || x > this.hi[0] || y < this.lo[1] || y > this.hi[1] || z < this.lo[2] || z > this.hi[2]) return false
    const P = this.m.positions, F = this.m.indices
    const qx = x + JX, qy = y + JY
    let crossings = 0
    for (const f of this.bins[this.bin(qx, 0) + this.nx * this.bin(qy, 1)]) {
      const a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3
      // Barycentric coordinates of q in the triangle seen from above.
      const d = (P[b + 1] - P[c + 1]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 1] - P[c + 1])
      if (d === 0) continue
      const u = ((P[b + 1] - P[c + 1]) * (qx - P[c]) + (P[c] - P[b]) * (qy - P[c + 1])) / d
      const v = ((P[c + 1] - P[a + 1]) * (qx - P[c]) + (P[a] - P[c]) * (qy - P[c + 1])) / d
      if (u < 0 || v < 0 || u + v > 1) continue
      const hz = u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[c + 2]
      if (hz > z) crossings++
    }
    return (crossings & 1) === 1
  }

  /** Inside, and at least `clear` from every triangle. */
  keeps(x: number, y: number, z: number, clear: number): boolean {
    if (!this.contains(x, y, z)) return false
    return clear <= 0 || this.faces.nearestWhere([x, y, z], () => true, clear).face < 0
  }
}

/** `count` seeds inside the model, `clear` from its skin. Even: each the best of eight tries, the one farthest from those
 * placed so far; random: the first try. Fewer when the model has no more room. */
export function scatterSeeds(inside: Inside, count: number, clear: number, even: boolean, seed: number): Float64Array {
  const rng = new Rng(seed)
  const [x0, y0, z0] = inside.lo, [x1, y1, z1] = inside.hi
  const w = x1 - x0, h = y1 - y0, d = z1 - z0
  const out: number[] = []
  const cell = Math.cbrt((w * h * d) / Math.max(1, count)) || 1
  const grid = new Map<number, number[]>()
  const key = (x: number, y: number, z: number) => (Math.floor((x - x0) / cell) * 4096 + Math.floor((y - y0) / cell)) * 4096 + Math.floor((z - z0) / cell)
  const nearest = (x: number, y: number, z: number) => {
    let best = Infinity
    const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell), k = Math.floor((z - z0) / cell)
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) {
      for (const p of grid.get(((i + a) * 4096 + (j + b)) * 4096 + (k + c)) ?? []) best = Math.min(best, Math.hypot(out[p] - x, out[p + 1] - y, out[p + 2] - z))
    }
    return best
  }
  const tries = even ? 8 : 1
  for (let misses = 0; out.length < count * 3 && misses < 2000;) {
    let best: Vec3 | null = null, score = -1
    for (let t = 0; t < tries; t++) {
      let q: Vec3 | null = null
      for (let g = 0; g < 200 && !q; g++) {
        const p: Vec3 = [x0 + rng.next() * w, y0 + rng.next() * h, z0 + rng.next() * d]
        if (inside.keeps(p[0], p[1], p[2], clear)) q = p
      }
      if (!q) continue
      const s = tries > 1 ? nearest(q[0], q[1], q[2]) : 0
      if (s > score) { score = s; best = q }
    }
    if (!best) { misses++; continue }
    const k = key(best[0], best[1], best[2]), list = grid.get(k)
    if (list) list.push(out.length); else grid.set(k, [out.length])
    out.push(best[0], best[1], best[2])
  }
  return Float64Array.from(out)
}
