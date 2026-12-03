// Voronoi scaffold: the edges of the Voronoi cells of seeds scattered inside the model, cut where they come nearer the
// wall than the edge clearance, as struts for MultiPipe to build round, like the Voronoi multipipe lattices made in
// Rhino or Blender. Ported from Vessel Studio 3D's Scaffold (src/veins/scaffold.ts).
//
// Each seed's cell is a convex polytope: a box round the model, cut by the plane halfway to each neighbour, nearest
// first, until no unused neighbour is near enough to cut it (twice the cell's farthest corner from its seed). Its edges
// are welded across cells, so each Voronoi edge is one strut, and edges shorter than a share of the typical one are
// collapsed into one node, so no strut is too short for its tubes. The network is then cut where it comes nearer the
// wall than the edge clearance, each strut that reaches the wall ending there in an open end, and pieces left loose,
// with fewer than three struts, are dropped: they would print as islands.
import { PointGrid } from './grid'

export type Vec3 = [number, number, number]

export type Graph = { x: number[]; y: number[]; z: number[]; edges: number[] }
// keeps: whether a point is inside the model, clear of its skin by the edge clearance. step: how finely struts are
// tested along their length, mm.
export type ScaffoldSpace = { lo: Vec3; hi: Vec3; keeps: (x: number, y: number, z: number) => boolean; step: number }

// An edge shorter than this share of the median edge is collapsed into one node.
const SHORT = 0.25
// Pieces with fewer struts than this, once cut to the model, are dropped.
const MIN_PIECE = 3

type Face = Vec3[]

// A convex polytope's faces cut by the plane n·p = d, keeping n·p <= d. The cut's own face closes it.
function clip(faces: Face[], n: Vec3, d: number, eps: number): Face[] {
  const out: Face[] = []
  const cut: Vec3[] = []
  const side = (p: Vec3) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - d
  let any = false
  for (const f of faces) {
    const s = f.map(side)
    if (s.every(v => v <= eps)) { out.push(f); continue }
    any = true
    if (s.every(v => v >= -eps)) continue
    const g: Vec3[] = []
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length], sa = s[i], sb = s[(i + 1) % f.length]
      if (sa <= eps) g.push(a)
      if ((sa < -eps && sb > eps) || (sa > eps && sb < -eps)) {
        const t = sa / (sa - sb)
        const p: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
        g.push(p); cut.push(p)
      } else if (Math.abs(sa) <= eps) cut.push(a)
    }
    if (g.length >= 3) out.push(g)
  }
  if (!any) return faces
  // The new face: the cut points, without repeats, in order round their middle.
  const pts: Vec3[] = []
  for (const p of cut) if (!pts.some(q => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 4 * eps)) pts.push(p)
  if (pts.length >= 3) {
    const c: Vec3 = [0, 0, 0]
    for (const p of pts) { c[0] += p[0] / pts.length; c[1] += p[1] / pts.length; c[2] += p[2] / pts.length }
    const u0: Vec3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u: Vec3 = [n[1] * u0[2] - n[2] * u0[1], n[2] * u0[0] - n[0] * u0[2], n[0] * u0[1] - n[1] * u0[0]]
    const w: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    const angle = (p: Vec3) => { const q = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return Math.atan2(q[0] * w[0] + q[1] * w[1] + q[2] * w[2], q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) }
    pts.sort((a, b) => angle(a) - angle(b))
    out.push(pts)
  }
  return out
}

function boxFaces(lo: Vec3, hi: Vec3): Face[] {
  const [a, b, c] = lo, [d, e, f] = hi
  return [
    [[a, b, c], [a, e, c], [d, e, c], [d, b, c]], [[a, b, f], [d, b, f], [d, e, f], [a, e, f]],
    [[a, b, c], [d, b, c], [d, b, f], [a, b, f]], [[a, e, c], [a, e, f], [d, e, f], [d, e, c]],
    [[a, b, c], [a, b, f], [a, e, f], [a, e, c]], [[d, b, c], [d, e, c], [d, e, f], [d, b, f]],
  ]
}

// Welds points closer than `tol` into one node. Cells of `tol` are packed into one number, 2^17 along each axis from
// `origin`, as PointGrid packs its own.
const WR = 131072
class Welder {
  x: number[] = []; y: number[] = []; z: number[] = []
  private map = new Map<number, number[]>()
  constructor(private tol: number, private origin: Vec3) {}
  id(p: Vec3): number {
    const t = this.tol, o = this.origin
    const i = Math.floor((p[0] - o[0]) / t), j = Math.floor((p[1] - o[1]) / t), k = Math.floor((p[2] - o[2]) / t)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const list = this.map.get(((i + a) * WR + (j + b)) * WR + (k + c))
      if (list) for (const q of list) if (Math.abs(this.x[q] - p[0]) <= t && Math.abs(this.y[q] - p[1]) <= t && Math.abs(this.z[q] - p[2]) <= t) return q
    }
    const q = this.x.length
    this.x.push(p[0]); this.y.push(p[1]); this.z.push(p[2])
    const key = (i * WR + j) * WR + k, list = this.map.get(key)
    if (list) list.push(q); else this.map.set(key, [q])
    return q
  }
}

/** The edges of the seeds' Voronoi cells within the box lo–hi, welded into one graph (pairs of node indices). */
export function voronoiEdges(seeds: ArrayLike<number>, lo: Vec3, hi: Vec3): Graph {
  const n = Math.floor(seeds.length / 3)
  const xs = new Float64Array(n), ys = new Float64Array(n), zs = new Float64Array(n)
  for (let i = 0; i < n; i++) { xs[i] = seeds[i * 3]; ys[i] = seeds[i * 3 + 1]; zs[i] = seeds[i * 3 + 2] }
  const span = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1
  const spacing = Math.cbrt(((hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])) / Math.max(1, n)) || span
  const grid = new PointGrid(spacing, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2])
  for (let i = 0; i < n; i++) grid.add(i, xs[i], ys[i], zs[i])
  const eps = 1e-9 * span
  // Welded within one 2^17th of the box's diagonal, about 8 millionths: far closer than any two Voronoi corners.
  const weld = new Welder(span / WR, lo)
  const seen = new Set<number>()
  const edges: number[] = []
  const box = boxFaces(lo, hi)
  for (let i = 0; i < n; i++) {
    const sx = xs[i], sy = ys[i], sz = zs[i]
    let faces = box, r = 2 * spacing
    const used = new Set<number>()
    // The farthest corner from the seed, squared, measured again only when a cut changes the cell.
    const farthest = () => { let m = 0; for (const f of faces) for (const p of f) m = Math.max(m, (p[0] - sx) ** 2 + (p[1] - sy) ** 2 + (p[2] - sz) ** 2); return m }
    let far = farthest()
    for (;;) {
      const near: [number, number][] = []
      grid.near(sx, sy, sz, r, xs, ys, zs, (id, d2) => { if (id !== i && !used.has(id)) near.push([d2, id]) })
      near.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      for (const [d2, j] of near) {
        // Past twice the farthest corner, no neighbour can cut the cell.
        if (d2 > 4 * far) break
        used.add(j)
        const d = Math.sqrt(d2)
        if (d < eps) continue
        const nrm: Vec3 = [(xs[j] - sx) / d, (ys[j] - sy) / d, (zs[j] - sz) / d]
        const cut = clip(faces, nrm, nrm[0] * (sx + xs[j]) / 2 + nrm[1] * (sy + ys[j]) / 2 + nrm[2] * (sz + zs[j]) / 2, eps)
        if (cut !== faces) { faces = cut; far = farthest() }
      }
      // Every seed within twice the farthest corner has had its say, or the search already covers the box.
      if (4 * far <= r * r || r > 2 * span) break
      r = Math.min(2 * Math.sqrt(far) + 1e-9, 2.5 * span)
    }
    for (const f of faces) {
      const ids = f.map(p => weld.id(p))
      for (let k = 0; k < ids.length; k++) {
        const a = ids[k], b = ids[(k + 1) % ids.length]
        if (a === b) continue
        const key = a < b ? a * 0x40000000 + b : b * 0x40000000 + a
        if (seen.has(key)) continue
        seen.add(key)
        edges.push(a, b)
      }
    }
  }
  return { x: weld.x, y: weld.y, z: weld.z, edges }
}

const edgeLength = (g: Graph, a: number, b: number) => Math.hypot(g.x[a] - g.x[b], g.y[a] - g.y[b], g.z[a] - g.z[b])

/** Edges shorter than `min` collapsed: their ends become one node, at their middle. Repeated and empty edges go. */
export function collapseShort(g: Graph, min: number): Graph {
  const n = g.x.length, up = Int32Array.from({ length: n }, (_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  for (let e = 0; e < g.edges.length; e += 2) {
    const a = g.edges[e], b = g.edges[e + 1]
    if (edgeLength(g, a, b) < min) { const ra = find(a), rb = find(b); if (ra !== rb) up[Math.max(ra, rb)] = Math.min(ra, rb) }
  }
  const sx = new Float64Array(n), sy = new Float64Array(n), sz = new Float64Array(n), k = new Int32Array(n)
  for (let i = 0; i < n; i++) { const r = find(i); sx[r] += g.x[i]; sy[r] += g.y[i]; sz[r] += g.z[i]; k[r]++ }
  const id = new Int32Array(n).fill(-1)
  const out: Graph = { x: [], y: [], z: [], edges: [] }
  const node = (i: number) => {
    const r = find(i)
    if (id[r] < 0) { id[r] = out.x.length; out.x.push(sx[r] / k[r]); out.y.push(sy[r] / k[r]); out.z.push(sz[r] / k[r]) }
    return id[r]
  }
  const seen = new Set<number>()
  for (let e = 0; e < g.edges.length; e += 2) {
    const a = node(g.edges[e]), b = node(g.edges[e + 1])
    if (a === b) continue
    const key = a < b ? a * 0x40000000 + b : b * 0x40000000 + a
    if (seen.has(key)) continue
    seen.add(key)
    out.edges.push(a, b)
  }
  return out
}

/** The graph's parts that `space` keeps. A strut that leaves them ends where it crosses. */
export function clipToInside(g: Graph, space: ScaffoldSpace): Graph {
  const out: Graph = { x: [], y: [], z: [], edges: [] }
  const id = new Map<number, number>()
  const add = (x: number, y: number, z: number) => { out.x.push(x); out.y.push(y); out.z.push(z); return out.x.length - 1 }
  const node = (i: number) => { let q = id.get(i); if (q === undefined) { q = add(g.x[i], g.y[i], g.z[i]); id.set(i, q) } return q }
  const inside = space.keeps
  for (let e = 0; e < g.edges.length; e += 2) {
    const a = g.edges[e], b = g.edges[e + 1]
    const ax = g.x[a], ay = g.y[a], az = g.z[a], dx = g.x[b] - ax, dy = g.y[b] - ay, dz = g.z[b] - az
    const at = (t: number): Vec3 => [ax + dx * t, ay + dy * t, az + dz * t]
    const ins = (t: number) => { const p = at(t); return inside(p[0], p[1], p[2]) }
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / space.step))
    // Where the strut crosses the wall between t0 (state s0) and t1, to a thousandth of a step.
    const cross = (t0: number, t1: number, s0: boolean) => {
      for (let k = 0; k < 14; k++) { const m = (t0 + t1) / 2; if (ins(m) === s0) t0 = m; else t1 = m }
      return s0 ? t0 : t1
    }
    let prev = ins(0), from = prev ? 0 : -1
    const close = (t: number) => {
      const p = from === 0 ? node(a) : add(...at(from)), q = t === 1 ? node(b) : add(...at(t))
      out.edges.push(p, q)
    }
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, now = ins(t)
      if (now !== prev) {
        const c = cross((s - 1) / steps, t, prev)
        if (prev) { if (c > from) close(c) } else from = c
      }
      prev = now
    }
    if (prev && from >= 0 && from < 1) close(1)
  }
  return out
}

/** Pieces of the graph with fewer than `min` edges dropped. Returns the graph and how many edges went. */
export function dropLoose(g: Graph, min = MIN_PIECE): { graph: Graph; dropped: number } {
  const n = g.x.length, up = Int32Array.from({ length: n }, (_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  for (let e = 0; e < g.edges.length; e += 2) { const ra = find(g.edges[e]), rb = find(g.edges[e + 1]); if (ra !== rb) up[ra] = rb }
  const size = new Map<number, number>()
  for (let e = 0; e < g.edges.length; e += 2) { const r = find(g.edges[e]); size.set(r, (size.get(r) ?? 0) + 1) }
  const id = new Int32Array(n).fill(-1)
  const out: Graph = { x: [], y: [], z: [], edges: [] }
  const node = (i: number) => { if (id[i] < 0) { id[i] = out.x.length; out.x.push(g.x[i]); out.y.push(g.y[i]); out.z.push(g.z[i]) } return id[i] }
  let dropped = 0
  for (let e = 0; e < g.edges.length; e += 2) {
    if ((size.get(find(g.edges[e])) ?? 0) < min) { dropped++; continue }
    out.edges.push(node(g.edges[e]), node(g.edges[e + 1]))
  }
  return { graph: out, dropped }
}


/** The scaffold's struts for these seeds: Voronoi edges within a box a little larger than the model, cut to what `space`
 * keeps, short edges collapsed into one node and loose pieces dropped. */
export function voronoiGraph(seeds: ArrayLike<number>, space: ScaffoldSpace): { graph: Graph; dropped: number } {
  const cells = Math.floor(seeds.length / 3)
  const pad = 2 * Math.cbrt(((space.hi[0] - space.lo[0]) * (space.hi[1] - space.lo[1]) * (space.hi[2] - space.lo[2])) / Math.max(1, cells))
  const lo: Vec3 = [space.lo[0] - pad, space.lo[1] - pad, space.lo[2] - pad], hi: Vec3 = [space.hi[0] + pad, space.hi[1] + pad, space.hi[2] + pad]
  let g = clipToInside(voronoiEdges(seeds, lo, hi), space)
  const lengths: number[] = []
  for (let e = 0; e < g.edges.length; e += 2) lengths.push(edgeLength(g, g.edges[e], g.edges[e + 1]))
  lengths.sort((a, b) => a - b)
  g = collapseShort(g, SHORT * (lengths.length ? lengths[lengths.length >> 1] : 0))
  return dropLoose(g)
}
