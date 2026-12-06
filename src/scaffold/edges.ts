// True hard edges: a scaffold's curves along a rim or sharp edge follow the model's own edge, not the remesh's.
// The remesh keeps its points on the model's edges, but joins them with straight triangle edges, so at 6 to 8 mm a
// round rim became a polygon cornered at every triangle point. Here every curve point on a remesh hard edge moves to
// its place on the model's edge, and every curve segment running along one is replaced by the model's own edge path
// between its ends, spaced evenly, with corners kept where the model turns sharply.
import type { Mesh } from '../mesh/types'
import type { Net } from './nets'

// n: the face's normal, on a rim (an edge of one face); n2: the other face's, on a sharp edge; c: a rim face's centre.
type Seg = { a: number[]; b: number[]; n?: number[]; n2?: number[]; c?: number[] }

// How far a traced edge may stray from the model's own, mm: Growth Studio's print tolerance.
export const TOLERANCE = 0.05

/** The mesh's hard edges: rims (edges of one face) and, with sharpAngle, edges whose faces bend more than it. */
export function hardEdges(m: Mesh, sharpAngle: number | null): Seg[] {
  const P = m.positions, F = m.indices, nv = P.length / 3
  const faces = new Map<number, number[]>()
  for (let f = 0; f < F.length / 3; f++) for (let k = 0; k < 3; k++) {
    const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3], key = a < b ? a * nv + b : b * nv + a, l = faces.get(key)
    if (l) l.push(f); else faces.set(key, [f])
  }
  const fn = (f: number) => {
    const i = F[f * 3] * 3, j = F[f * 3 + 1] * 3, k = F[f * 3 + 2] * 3
    const u = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]], v = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]) || 1
    return [n[0] / l, n[1] / l, n[2] / l]
  }
  const centreOf = (f: number) => [0, 1, 2].map(k => (P[F[f * 3] * 3 + k] + P[F[f * 3 + 1] * 3 + k] + P[F[f * 3 + 2] * 3 + k]) / 3)
  const cos = sharpAngle === null ? -Infinity : Math.cos((sharpAngle * Math.PI) / 180)
  const out: Seg[] = []
  for (const [key, fs] of faces) {
    let hard = fs.length !== 2
    if (!hard) { const p = fn(fs[0]), q = fn(fs[1]); hard = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < cos }
    if (!hard) continue
    const a = Math.floor(key / nv), b = key % nv
    out.push({ a: [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], b: [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], ...(fs.length === 1 ? { n: fn(fs[0]), c: centreOf(fs[0]) } : { n: fn(fs[0]), n2: fn(fs[1]) }) })
  }
  return out
}

const sub = (p: number[], q: number[]) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]]
const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
const len = (p: number[]) => Math.hypot(p[0], p[1], p[2])
/** The nearest point of a segment to p: its parameter t along a to b, and the distance. */
function onSeg(p: number[], s: Seg): { t: number; d: number; at: number[] } {
  const u = sub(s.b, s.a), uu = dot(u, u), t = uu > 0 ? Math.max(0, Math.min(1, dot(sub(p, s.a), u) / uu)) : 0
  const at = [s.a[0] + u[0] * t, s.a[1] + u[1] * t, s.a[2] + u[2] * t]
  return { t, d: len(sub(p, at)), at }
}

/** Segments in a grid of cells, for the nearest segment to a point. */
class SegGrid {
  private cell: number
  private map = new Map<string, number[]>()
  constructor(readonly segs: Seg[], cell: number) {
    this.cell = Math.max(1e-9, cell)
    segs.forEach((s, i) => {
      const lo = [0, 1, 2].map(k => Math.floor(Math.min(s.a[k], s.b[k]) / this.cell)), hi = [0, 1, 2].map(k => Math.floor(Math.max(s.a[k], s.b[k]) / this.cell))
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        const key = `${x},${y},${z}`, l = this.map.get(key)
        if (l) l.push(i); else this.map.set(key, [i])
      }
    })
  }
  /** Every segment within `within` of p. */
  near(p: number[], within: number): number[] {
    const c = p.map(x => Math.floor(x / this.cell)), r = Math.max(1, Math.ceil(within / this.cell)), out = new Set<number>()
    for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++)
      for (const i of this.map.get(`${x},${y},${z}`) ?? []) if (onSeg(p, this.segs[i]).d <= within) out.add(i)
    return [...out]
  }
  nearest(p: number[], within: number): { seg: number; t: number; d: number; at: number[] } | null {
    const c = p.map(x => Math.floor(x / this.cell)), r = Math.max(1, Math.ceil(within / this.cell))
    let best: { seg: number; t: number; d: number; at: number[] } | null = null
    const seen = new Set<number>()
    for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++) {
      for (const i of this.map.get(`${x},${y},${z}`) ?? []) {
        if (seen.has(i)) continue
        seen.add(i)
        const o = onSeg(p, this.segs[i])
        if (o.d <= within && (!best || o.d < best.d)) best = { seg: i, ...o }
      }
    }
    return best
  }
}

/** Whether a segment runs along a rim or sharp edge of any of these meshes: both its ends on one, within a
 * hundred-thousandth of the meshes' size, and its middle near one too. A traced path cuts the edge's bends by up to its
 * TOLERANCE, or more where no piece may be shorter than a pipe's width (0.14 mm on a 4.5 mm piece of a 37 mm rim
 * circle), so the middle may lie a sixth of the segment's length off it: an arc of 80° at most. */
export function alongHardEdges(meshes: Mesh[], sharpAngle: number | null): (A: number[], B: number[]) => boolean {
  const segs = meshes.flatMap(m => hardEdges(m, sharpAngle))
  if (!segs.length) return () => false
  let span = 0, mean = 0
  for (const s of segs) { mean += len(sub(s.b, s.a)) / segs.length; for (const p of [s.a, s.b]) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])) }
  const tol = Math.max(1e-9, span * 1e-5), grid = new SegGrid(segs, mean)
  const near = (p: number[], d: number) => { const o = grid.nearest(p, d); return !!o && o.d <= d }
  return (A, B) => {
    return near(A, tol) && near(B, tol) && near([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], TOLERANCE + len(sub(B, A)) / 6)
  }
}

// How far a point lies from the nearest rim or sharp edge of the meshes, searched within `within` mm (Infinity past it).
export function hardEdgeGap(meshes: Mesh[], sharpAngle: number | null): (p: number[], within: number) => number {
  const segs = meshes.flatMap(m => hardEdges(m, sharpAngle))
  if (!segs.length) return () => Infinity
  let mean = 0
  for (const s of segs) mean += len(sub(s.b, s.a)) / segs.length
  const grid = new SegGrid(segs, mean)
  return (p, within) => grid.nearest(p, within)?.d ?? Infinity
}

export type Traced = { net: Net; moved: number; traced: number; farthest: number }

/**
 * The net with its hard-edge curves on the model's own edges. surface: the mesh the curves were made from; model: the
 * model as opened and edited; spacing: about the curves' spacing, mm (half a mean edge). A point is on a hard edge when
 * it lies on one of the surface's (within a millionth of the model's size); it moves to the nearest point of the
 * model's hard edges, if one lies within half the spacing. A traced path keeps the model's points it needs to stay within
 * TOLERANCE of the model's edge, and its corners, but none nearer the one before, or the end, than minSegment. A segment along a hard edge (both ends and its middle on one) is
 * replaced by the model's edge path between its ends, found by a shortest-path walk over the model's hard edges.
 * farthest: the largest distance a point moved, mm.
 */
export function traceEdges(net: Net, surface: Mesh, model: Mesh, sharpAngle: number | null, spacing: number, minSegment = 0): Traced {
  const mine = hardEdges(surface, sharpAngle), theirs = hardEdges(model, sharpAngle)
  if (!mine.length || !theirs.length || surface === model) return { net, moved: 0, traced: 0, farthest: 0 }
  let span = 0
  for (const s of theirs) for (const p of [s.a, s.b]) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]))
  const tol = Math.max(1e-9, span * 1e-6)
  const meanMine = mine.reduce((t, s) => t + len(sub(s.b, s.a)), 0) / mine.length
  const meanTheirs = theirs.reduce((t, s) => t + len(sub(s.b, s.a)), 0) / theirs.length
  const gMine = new SegGrid(mine, meanMine), gTheirs = new SegGrid(theirs, Math.max(meanTheirs, meanMine / 4))
  const snap = spacing / 2

  // The model's hard edges as a graph of points, joined within a millionth of its size.
  const key = (p: number[]) => p.map(x => Math.round(x / tol)).join(',')
  const ids = new Map<string, number>(), pts: number[][] = [], adj: { to: number; w: number }[][] = []
  const id = (p: number[]) => { const k = key(p); let i = ids.get(k); if (i === undefined) { i = pts.length; ids.set(k, i); pts.push(p); adj.push([]) } return i }
  const ends = theirs.map(s => [id(s.a), id(s.b)])
  ends.forEach(([i, j]) => { const w = len(sub(pts[i], pts[j])); adj[i].push({ to: j, w }); adj[j].push({ to: i, w }) })

  const on = (p: number[]) => { const o = gMine.nearest(p, tol * 10); return !!o && o.d <= tol * 10 }
  const out: Net = { x: net.x.slice(), y: net.y.slice(), z: net.z.slice(), edges: [], sys: net.sys.slice(), ...(net.ring ? { ring: net.ring.slice() } : {}) }
  const proj = new Map<number, { seg: number; t: number; at: number[] }>()
  let moved = 0, traced = 0, farthest = 0
  for (let v = 0; v < net.x.length; v++) {
    const p = [net.x[v], net.y[v], net.z[v]]
    if (!on(p)) continue
    const o = gTheirs.nearest(p, snap)
    if (!o) continue
    proj.set(v, o)
    farthest = Math.max(farthest, o.d)
    out.x[v] = o.at[0]; out.y[v] = o.at[1]; out.z[v] = o.at[2]
    if (o.d > tol) moved++
  }
  // The shortest walk over the model's hard edges from one projected point to another, no longer than `most`.
  const walk = (A: { seg: number; t: number; at: number[] }, B: { seg: number; t: number; at: number[] }, most: number): number[][] | null => {
    if (A.seg === B.seg) return [A.at, B.at]
    const [a0, a1] = ends[A.seg], [b0, b1] = ends[B.seg]
    const dist = new Map<number, number>(), prev = new Map<number, number>(), open: number[] = []
    const startW = [len(sub(A.at, pts[a0])), len(sub(A.at, pts[a1]))]
    dist.set(a0, startW[0]); dist.set(a1, Math.min(dist.get(a1) ?? Infinity, startW[1])); open.push(a0, a1)
    while (open.length) {
      open.sort((i, j) => dist.get(j)! - dist.get(i)!)
      const u = open.pop()!, du = dist.get(u)!
      if (du > most) break
      for (const { to, w } of adj[u]) if (du + w < (dist.get(to) ?? Infinity)) { dist.set(to, du + w); prev.set(to, u); open.push(to) }
    }
    const endW = [len(sub(B.at, pts[b0])), len(sub(B.at, pts[b1]))]
    const via = [b0, b1].map((b, k) => ({ b, total: (dist.get(b) ?? Infinity) + endW[k] })).sort((x, y) => x.total - y.total)[0]
    if (!Number.isFinite(via.total) || via.total > most) return null
    const chain: number[][] = [B.at]
    for (let u: number | undefined = via.b; u !== undefined; u = prev.get(u)) chain.push(pts[u])
    chain.push(A.at)
    return chain.reverse()
  }
  // The path's points that keep it within TOLERANCE of the model's edge (Douglas–Peucker), and its corners (turns
  // sharper than sharpAngle, or 30°): few points where the edge runs straight, more where it bends tightly.
  const corner = Math.cos(((sharpAngle ?? 30) * Math.PI) / 180)
  const simplify = (path: number[][]): number[][] => {
    const keep = new Uint8Array(path.length)
    keep[0] = keep[path.length - 1] = 1
    for (let i = 1; i < path.length - 1; i++) { const u = sub(path[i], path[i - 1]), w = sub(path[i + 1], path[i]); if (dot(u, w) < corner * len(u) * len(w)) keep[i] = 1 }
    const dp = (i: number, j: number) => {
      let far = -1, at = -1
      for (let k = i + 1; k < j; k++) { const d = onSeg(path[k], { a: path[i], b: path[j] }).d; if (d > far) { far = d; at = k } }
      if (far > TOLERANCE) { keep[at] = 1; dp(i, at); dp(at, j) }
    }
    let i = 0
    for (let j = 1; j < path.length; j++) if (keep[j]) { dp(i, j); i = j }
    const kept = path.filter((_, k) => keep[k])
    // No piece shorter than minSegment (a pipe's width): beside a joint MultiPipe creases such a piece into a pinch with
    // spikes, so a point that close to the one before or to the end goes, corner or not.
    const out = [kept[0]]
    for (let i = 1; i < kept.length - 1; i++) if (len(sub(kept[i], out[out.length - 1])) >= minSegment && len(sub(kept[i], kept[kept.length - 1])) >= minSegment) out.push(kept[i])
    out.push(kept[kept.length - 1])
    return out
  }
  for (let e = 0; e < net.edges.length; e += 2) {
    const a = net.edges[e], b = net.edges[e + 1], A = proj.get(a), B = proj.get(b)
    const mid = [(net.x[a] + net.x[b]) / 2, (net.y[a] + net.y[b]) / 2, (net.z[a] + net.z[b]) / 2]
    if (!A || !B || !on(mid)) { out.edges.push(a, b); continue }
    const straight = len(sub(A.at, B.at)), path = walk(A, B, 2.5 * straight + spacing)
    if (!path) { out.edges.push(a, b); continue }
    const chain = simplify(path)
    let from = a
    for (let i = 1; i < chain.length - 1; i++) {
      const p = chain[i], v = out.x.length
      out.x.push(p[0]); out.y.push(p[1]); out.z.push(p[2]); out.sys.push(net.sys[a]); out.ring?.push(net.ring![a] === net.ring![b] ? net.ring![a] : 0)
      out.edges.push(from, v)
      from = v
    }
    out.edges.push(from, b)
    if (chain.length > 2) traced++
  }
  return { net: out, moved, traced, farthest }
}

/**
 * Woven's rings set apart (1.6). Rim rings (ring 1): every point moves along the model's own face normal at the rim,
 * the triangles' ring (system 0) out by o and the Voronoi net's (system 1) in by o, o = ring radius + strut radius +
 * gap, so the other net's strands, running along the surface up to the rim, clear a ring by the gap; the two rings
 * print twice the gap and a strut's thickness apart. A rim on the bed (within 0.5 mm of the model's lowest point) moves flat, along
 * the bed, so both rings stand on it side by side. Base rings (ring 2): the triangles' pipe along a sharp edge on the
 * bed, which the green net crosses flat at the edge, moves out along the bed by both pipes' radii and the gap.
 */
export function offsetRings(net: Net, model: Mesh, gap: number, ringRadius: number, strutRadius: number, sharpAngle: number | null = 30): Net {
  if (!net.ring || !net.ring.some(r => r)) return net
  const hard = hardEdges(model, sharpAngle), rims = hard.filter(s => !s.n2), edges = hard.filter(s => s.n2)
  let z0 = Infinity
  for (let i = 2; i < model.positions.length; i += 3) z0 = Math.min(z0, model.positions[i])
  const meanOf = (segs: Seg[]) => segs.reduce((t, s) => t + len(sub(s.b, s.a)), 0) / Math.max(1, segs.length)
  const gRims = rims.length ? new SegGrid(rims, meanOf(rims)) : null, gEdges = edges.length ? new SegGrid(edges, meanOf(edges)) : null
  const mRims = meanOf(rims), mEdges = meanOf(edges)
  const norm = (n: number[]) => { const l = len(n) || 1; return [n[0] / l, n[1] / l, n[2] / l] }
  const flat = (n: number[]) => { const l = Math.hypot(n[0], n[1]); return l > 0.2 ? [n[0] / l, n[1] / l, 0] : null }
  // The segments at a point: those within a hair of it (two at a corner), looking only nearby, wider only if need be.
  const at = (g: SegGrid, mean: number, p: number[]) => {
    for (let d = Math.max(1e-6, mean * 1e-3); d <= 8 * mean; d *= 8) { const l = g.near(p, d); if (l.length) return l }
    return []
  }
  const out: Net = { ...net, x: net.x.slice(), y: net.y.slice(), z: net.z.slice() }
  for (let v = 0; v < net.x.length; v++) {
    const kind = net.ring[v]
    if (!kind) continue
    const p = [net.x[v], net.y[v], net.z[v]], onBed = p[2] < z0 + 0.5
    let n: number[] | null = null, k = 0
    if (kind === 1 && gRims) {
      const segs = at(gRims, mRims, p)
      if (!segs.length) continue
      // The mean of the rim's face normals here (both walls at a corner); on the bed, flat along it: the normal
      // flattened, or for a sheet lying on the bed, along the sheet, away from it (outward) or into it.
      const m = norm(segs.reduce((t, i) => [t[0] + rims[i].n![0], t[1] + rims[i].n![1], t[2] + rims[i].n![2]], [0, 0, 0]))
      n = onBed ? flat(m) : m
      if (onBed && !n) {
        const s = rims[segs[0]], d = sub(s.b, s.a), w = norm([d[1] * m[2] - d[2] * m[1], d[2] * m[0] - d[0] * m[2], d[0] * m[1] - d[1] * m[0]])
        n = dot(w, sub(s.c!, p)) < 0 ? w : [-w[0], -w[1], -w[2]]
      }
      // The other net's strands, running along the surface up to the rim, clear this ring by the gap.
      k = (net.sys[v] === 0 ? 1 : -1) * (ringRadius + strutRadius + gap)
    } else if (kind === 2 && gEdges) {
      const segs = at(gEdges, mEdges, p)
      if (!segs.length) continue
      // Out along the bed: the faces that stand up from it (the walls), their normals flattened and averaged.
      const up = segs.map(i => { const s = edges[i]; return Math.abs(s.n![2]) < Math.abs(s.n2![2]) ? s.n! : s.n2! })
      n = flat(up.reduce((t, u) => [t[0] + u[0], t[1] + u[1], t[2] + u[2]], [0, 0, 0]))
      // At least 1.5 strut radii clear: the strands beside a base edge come in steeply, from the wall or a chamfer.
      k = ringRadius + strutRadius + Math.max(gap, 1.5 * strutRadius)
    }
    if (!n) continue
    out.x[v] = p[0] + n[0] * k; out.y[v] = p[1] + n[1] * k; out.z[v] = p[2] + n[2] * k
  }
  return out
}
