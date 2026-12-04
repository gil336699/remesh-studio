// The curves a scaffold's pipes are built round, as one network: points, segments between them (pairs), and the system
// each point belongs to (0, or 1 for Woven's second net). Three kinds:
// - Cells: the walls of the remesh's Voronoi-like cells (mesh/cells), so the even triangles' cells become a lattice of
//   pipes over the surface, its rims and sharp edges kept as the cells keep them.
// - Woven: those cells' walls (system 1) and the triangles' edges (system 0), woven over and under each other, after a
//   Delaunay–Voronoi interweave made in Blender's Geometry Nodes (VDInterweave).
// - Inside: the edges of 3D Voronoi cells filling a closed model (scaffold/voronoi).
import type { Cells } from '../mesh/cells'
import { FaceGrid } from '../mesh/quality'
import type { Mesh } from '../mesh/types'
import { Rng } from './random'
import type { Graph } from './voronoi'

export type Net = { x: number[]; y: number[]; z: number[]; edges: number[]; sys: number[] }

// The sharpest a Woven strand may fold at its peak: well clear of the 45° under which the pipes' clean-up drops a point
// as a hairpin (tubes.ts, FOLD).
const PEAK = (60 * Math.PI) / 180

/** The cells' walls: every side of every cell, once, each shared wall one segment. */
export function cellsNet(c: Cells): Net {
  const n = c.points.length / 3
  const net: Net = { x: [], y: [], z: [], edges: [], sys: [] }
  const id = new Int32Array(n).fill(-1)
  const node = (i: number) => {
    if (id[i] < 0) { id[i] = net.x.length; net.x.push(c.points[i * 3]); net.y.push(c.points[i * 3 + 1]); net.z.push(c.points[i * 3 + 2]); net.sys.push(0) }
    return id[i]
  }
  const seen = new Set<number>()
  for (const cell of c.cells) for (let k = 0; k < cell.length; k++) {
    const a = cell[k], b = cell[(k + 1) % cell.length]
    if (a === b) continue
    const key = a < b ? a * n + b : b * n + a
    if (seen.has(key)) continue
    seen.add(key)
    net.edges.push(node(a), node(b))
  }
  return net
}

/** A graph (Inside's struts) as a network of one system. */
export const graphNet = (g: Graph): Net => ({ ...g, sys: g.x.map(() => 0) })

// Each point's normal: the mean of its triangles' normals, each counted once whatever its size, so a thin triangle
// along a sharp edge turns it as much as a broad one (area weights left more strands touching near sharp edges).
function pointNormals(m: Mesh): Float64Array {
  const P = m.positions, F = m.indices, N = new Float64Array(P.length)
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f] * 3, b = F[f + 1] * 3, c = F[f + 2] * 3
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    for (const v of [a, b, c]) { N[v] += nx / l; N[v + 1] += ny / l; N[v + 2] += nz / l }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l }
  return N
}

// thin: crossings woven shallower as another part of the surface was near (a thin wall, a narrow rim, an inside corner);
// wall: of the thin ones, those held back by a wall's other face, where a smaller depth helps (elsewhere it doesn't);
// capped: crossings woven shallower only so their peaks don't fold sharper than PEAK; lowered: Voronoi points with two
// strands whose peaks came down for it.
export type WovenStats = { crossings: number; edge: number; thin: number; capped: number; wall: number; lowered: number }

/** The triangles' edges (system 0) and their dual, from each triangle's centre to its neighbours' (system 1), woven:
 * at each crossing a seeded coin sends one strand `depth` × the mean edge out along the surface's normal and the other
 * as far in, or less where the wall is thin (below). Each strand is two straight pieces, node to crossing to node, as the Blender study resamples them to
 * three points: MultiPipe's smooth surface rounds the bend at the crossing, as the study's fillet does. Rim edges, and
 * sharp edges (where the faces bend more than sharpAngle, null for none), lie on the surface and cross nothing: the cells
 * stop there, as the Cells view's do, since the surface's normal turns too sharply there to part two strands.
 * radius: the pipes' largest radius. Where the wall behind a crossing is thin, or another part of the surface is near,
 * a strand stops short of the middle between them by a little more than that, so it can't meet the strands coming from
 * there; its partner keeps the depth, going farther only if the two would pass closer than 2.5 radii. */
export function wovenNet(m: Mesh, depth: number, seed: number, sharpAngle: number | null = null, radius = 0): { net: Net; stats: WovenStats } {
  const P = m.positions, F = m.indices, nv = P.length / 3, nf = F.length / 3
  const N = pointNormals(m)
  const faces = new Map<number, number[]>()
  const key = (a: number, b: number) => (a < b ? a * nv + b : b * nv + a)
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    const e = key(F[f * 3 + k], F[f * 3 + (k + 1) % 3]), list = faces.get(e)
    if (list) list.push(f); else faces.set(e, [f])
  }
  let total = 0
  for (const e of faces.keys()) { const a = Math.floor(e / nv), b = e % nv; total += Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]) }
  const edge = faces.size ? total / faces.size : 0, h = depth * edge
  const net: Net = { x: [], y: [], z: [], edges: [], sys: [] }
  const add = (x: number, y: number, z: number, s: number) => { net.x.push(x); net.y.push(y); net.z.push(z); net.sys.push(s); return net.x.length - 1 }
  const vert = new Int32Array(nv).fill(-1), mid = new Int32Array(nf).fill(-1)
  const centre = (f: number): number[] => [0, 1, 2].map(k => (P[F[f * 3] * 3 + k] + P[F[f * 3 + 1] * 3 + k] + P[F[f * 3 + 2] * 3 + k]) / 3)
  const A = (v: number) => (vert[v] >= 0 ? vert[v] : (vert[v] = add(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], 0)))
  // A strand from node `from` to node `to` through the point `at`, lifted by `lift` off the surface.
  const base = new Map<number, { at: number[]; lift: number[] }>()
  const strand = (from: number, to: number, at: number[], lift: number[], s: number) => {
    const peak = add(at[0] + lift[0], at[1] + lift[1], at[2] + lift[2], s)
    base.set(peak, { at, lift })
    net.edges.push(from, peak, peak, to)
    return peak
  }
  const fn = (f: number) => {
    const i = F[f * 3] * 3, j = F[f * 3 + 1] * 3, k = F[f * 3 + 2] * 3
    const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2], vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1
    return [x / l, y / l, z / l]
  }
  const cos = sharpAngle === null ? -Infinity : Math.cos((sharpAngle * Math.PI) / 180)
  const sharp = (f: number, g: number) => { const p = fn(f), q = fn(g); return p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < cos }
  // The second net's point in a face: its centre, moved off any kept edge (a sharp edge or rim, whose pipe lies on the
  // surface) towards the far corner until it is 2.5 radii from it, at most halfway, so its pipes don't meet that one.
  const kept = (a: number, b: number) => { const fs = faces.get(key(a, b))!; return fs.length !== 2 || sharp(fs[0], fs[1]) }
  const B = (f: number) => {
    if (mid[f] >= 0) return mid[f]
    const c = centre(f)
    for (let k = 0; k < 3; k++) {
      const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3], o = F[f * 3 + (k + 2) % 3]
      if (!kept(a, b)) continue
      const u = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], lu = Math.hypot(u[0], u[1], u[2]) || 1
      const off = (p: number[]) => { const w = [p[0] - P[a * 3], p[1] - P[a * 3 + 1], p[2] - P[a * 3 + 2]], t = (w[0] * u[0] + w[1] * u[1] + w[2] * u[2]) / lu; return Math.sqrt(Math.max(0, w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - t * t)) }
      const po = [P[o * 3], P[o * 3 + 1], P[o * 3 + 2]], dc = off(c), H = off(po)
      if (dc >= 2.5 * radius || H <= dc) continue
      const t = Math.min(0.5, (2.5 * radius - dc) / (H - dc))
      for (let j = 0; j < 3; j++) c[j] += (po[j] - c[j]) * t
    }
    return (mid[f] = add(c[0], c[1], c[2], 1))
  }
  const rng = new Rng(seed)
  // How far a strand can go from a crossing along dir (the normal, out or in) before it comes too near the strands of
  // another part of the surface: a face turned more than 60° from this one, ahead of the point p along dir, with p
  // squarely over it (its foot on the face). That is a wall's other face, a side wall beside a narrow rim, the wall at
  // an inside corner; never a face at a convex edge, whose strands lean away. Two looks, the nearer wins:
  // - from the strand's tip, stepping in, which finds corners and narrow rims;
  // - from the crossing itself, for a wall's other face only (turned more than 120°): from the tip, a wall thinner than
  //   the depth had its far face already behind, and was missed.
  // A wall D thick leaves each face (D − 2.5 radii) / 2, so two pipes meeting in its middle stay half a radius apart.
  // Searched only as far as could matter, so open space and solids cost little.
  const grid = new FaceGrid(m), gap = 2.5 * radius
  const facing = (f: number, p: number[], n: number[], dir: number, turned: number) => {
    const g = fn(f)
    if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] >= turned) return false
    const i = F[f * 3] * 3, j = F[f * 3 + 1] * 3, k = F[f * 3 + 2] * 3
    // Ahead: going out, p is in front of that face (its strands come out towards p); going in, behind it.
    const s0 = (p[0] - P[i]) * g[0] + (p[1] - P[i + 1]) * g[1] + (p[2] - P[i + 2]) * g[2]
    if (s0 * dir <= 0) return false
    // The foot of p on the face's plane, in the face's barycentric coordinates, with a little slack at its edges.
    const x = [p[0] - s0 * g[0] - P[i], p[1] - s0 * g[1] - P[i + 1], p[2] - s0 * g[2] - P[i + 2]]
    const u = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]], v = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]]
    const d = (q: number[], r: number[]) => q[0] * r[0] + q[1] * r[1] + q[2] * r[2]
    const uu = d(u, u), uv = d(u, v), vv = d(v, v), xu = d(x, u), xv = d(x, v), den = uu * vv - uv * uv
    if (den <= 0) return false
    const bu = (vv * xu - uv * xv) / den, bv = (uu * xv - uv * xu) / den
    return bu > -0.05 && bv > -0.05 && bu + bv < 1.05
  }
  const room = (pc: number[], n: number[], dir: number, want: number) => {
    let t = want
    for (let k = 0; k < 3 && t > 0; k++) {
      const q = [pc[0] + n[0] * dir * t, pc[1] + n[1] * dir * t, pc[2] + n[2] * dir * t]
      const other = grid.nearestWhere([q[0], q[1], q[2]], f => facing(f, q, n, dir, 0.5), t + gap)
      if (other.face < 0) break
      t = Math.max(0, Math.min(t, (t + other.distance - gap) / 2))
    }
    const wall = grid.nearestWhere([pc[0], pc[1], pc[2]], f => facing(f, pc, n, dir, -0.5), 2 * want + gap)
    const w = wall.face < 0 ? want : Math.max(0, (wall.distance - gap) / 2)
    walled = w < t
    return Math.min(t, w)
  }
  // Whether the last room() was held back by a wall's other face, not a corner or rim.
  let walled = false
  // The most a strand from point u to point w through pc may be lifted along dir × n, up to twice the depth, so the angle
  // at its peak stays at least PEAK. The angle only narrows as the lift grows, so a bisection finds it.
  const peakAngle = (pc: number[], n: number[], H: number, u: number, w: number) => {
    const q = [pc[0] + n[0] * H, pc[1] + n[1] * H, pc[2] + n[2] * H]
    const x = [net.x[u] - q[0], net.y[u] - q[1], net.z[u] - q[2]], y = [net.x[w] - q[0], net.y[w] - q[1], net.z[w] - q[2]]
    const c = (x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / (Math.hypot(x[0], x[1], x[2]) * Math.hypot(y[0], y[1], y[2]) || 1)
    return Math.acos(Math.max(-1, Math.min(1, c)))
  }
  const peakLift = (pc: number[], n: number[], dir: number, u: number, w: number) => {
    const most = 2 * h, m = [n[0] * dir, n[1] * dir, n[2] * dir]
    if (peakAngle(pc, m, most, u, w) >= PEAK) return most
    let lo = 0, hi = most
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (peakAngle(pc, m, mid, u, w) >= PEAK) lo = mid; else hi = mid }
    return lo
  }
  let crossings = 0, thin = 0, capped = 0, wallBound = 0
  const partner = new Map<number, number>()
  for (const e of [...faces.keys()].sort((p, q) => p - q)) {
    const a = Math.floor(e / nv), b = e % nv, fs = faces.get(e)!
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]
    const lerp = (u: number[], v: number[], t: number) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]
    if (fs.length !== 2 || sharp(fs[0], fs[1])) { net.edges.push(A(a), A(b)); continue }
    const c1 = centre(fs[0]), c2 = centre(fs[1])
    // Where the dual strand passes the edge: the point of a–b nearest the line between the two centres.
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2]], w = [pa[0] - c1[0], pa[1] - c1[1], pa[2] - c1[2]]
    const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
    const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), den = uu * vv - uv * uv
    const tc = Math.min(0.8, Math.max(0.2, den > 1e-12 * uu * vv ? (uv * dot(v, w) - vv * dot(u, w)) / den : 0.5))
    const pc = lerp(pa, pb, tc)
    const nAt = (t: number) => { const n = lerp([N[a * 3], N[a * 3 + 1], N[a * 3 + 2]], [N[b * 3], N[b * 3 + 1], N[b * 3 + 2]], t); const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l] }
    const nc = nAt(tc)
    const over = rng.next() < 0.5 ? 1 : -1
    // The strand going in goes in no farther than the wall allows; the one going out takes the rest of twice the depth.
    // Neither is lifted so far that its peak folds sharper than PEAK: in a narrow triangle the cell centres sit close to
    // the crossing, and a peak folded under 45° was dropped as a hairpin before MultiPipe, cutting the Voronoi net.
    const ia = A(a), ib = A(b), ja = B(fs[0]), jb = B(fs[1])
    const cap0 = peakLift(pc, nc, over, ia, ib), cap1 = peakLift(pc, nc, -over, ja, jb)
    const capIn = over > 0 ? cap1 : cap0, capOut = over > 0 ? cap0 : cap1
    const rin = room(pc, nc, -1, h), inWall = walled, hin = Math.min(capIn, rin)
    const want = 2 * h - hin, rout = room(pc, nc, 1, want), hout = Math.min(capOut, rout)
    if (inWall || walled) wallBound++
    // Counted apart: a crossing the surface's other parts held shallower (a thin wall, a narrow rim, an inside corner),
    // and one held shallower only so its peaks don't fold too sharply.
    if (rin < h || rout < want) thin++
    else if (hin < h || hout < h) capped++
    const l0 = over > 0 ? hout : -hin, l1 = over > 0 ? -hin : hout
    const p0 = strand(ia, ib, pc, [nc[0] * l0, nc[1] * l0, nc[2] * l0], 0)
    // The dual strand: centre, crossing, centre, passing the other way at the same point.
    const p1 = strand(ja, jb, pc, [nc[0] * l1, nc[1] * l1, nc[2] * l1], 1)
    partner.set(p1, p0)
    crossings++
  }
  // A triangle with two kept edges (a corner of a rim or sharp edge) has one crossing, so its Voronoi point has one
  // strand: a stub into the corner, its round end hanging. Such strands go, and again while that leaves another.
  {
    const deg = new Map<number, number>()
    for (const v of net.edges) deg.set(v, (deg.get(v) ?? 0) + 1)
    const gone = new Uint8Array(net.edges.length / 2), at = new Map<number, number[]>()
    for (let e = 0; e < net.edges.length; e += 2) for (const v of [net.edges[e], net.edges[e + 1]]) { const l = at.get(v); if (l) l.push(e); else at.set(v, [e]) }
    const end = (v: number) => net.sys[v] === 1 && !base.has(v) && deg.get(v) === 1
    const todo = [...deg.keys()].filter(end)
    while (todo.length) {
      const v = todo.pop()!
      if (!end(v)) continue
      const e = at.get(v)!.find(k => !gone[k / 2])
      if (e === undefined) continue
      const p = net.edges[e] === v ? net.edges[e + 1] : net.edges[e]
      // Its crossing is gone, so the triangles' strand there lies flat along its edge instead of a lone bump.
      const q = partner.get(p)
      if (q !== undefined) { const b = base.get(q)!; b.lift = [0, 0, 0]; net.x[q] = b.at[0]; net.y[q] = b.at[1]; net.z[q] = b.at[2] }
      crossings--
      for (const k of at.get(p)!) if (!gone[k / 2]) { gone[k / 2] = 1; for (const w of [net.edges[k], net.edges[k + 1]]) deg.set(w, deg.get(w)! - 1) }
      for (const k of at.get(p)!) { const u = net.edges[k] === p ? net.edges[k + 1] : net.edges[k]; if (end(u)) todo.push(u) }
    }
    if (gone.some(g => g)) {
      const kept: number[] = []
      for (let e = 0; e < net.edges.length; e += 2) if (!gone[e / 2]) kept.push(net.edges[e], net.edges[e + 1])
      net.edges = kept
    }
  }
  // A Voronoi point beside a sharp edge or rim has two strands only. Where both rise steeply to their peaks, they leave
  // it folded sharper than PEAK, and the clean-up dropped both as a hairpin, leaving the net open there. Lower the two
  // peaks together, as little as gives PEAK.
  const adj = new Map<number, number[]>()
  for (let e = 0; e < net.edges.length; e += 2) for (const [u, w] of [[net.edges[e], net.edges[e + 1]], [net.edges[e + 1], net.edges[e]]]) { const l = adj.get(u); if (l) l.push(w); else adj.set(u, [w]) }
  const angleAt = (v: number, p: number, q: number) => {
    const x = [net.x[p] - net.x[v], net.y[p] - net.y[v], net.z[p] - net.z[v]], y = [net.x[q] - net.x[v], net.y[q] - net.y[v], net.z[q] - net.z[v]]
    const c = (x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / (Math.hypot(x[0], x[1], x[2]) * Math.hypot(y[0], y[1], y[2]) || 1)
    return Math.acos(Math.max(-1, Math.min(1, c)))
  }
  const place = (p: number, f: number) => { const b = base.get(p)!; net.x[p] = b.at[0] + b.lift[0] * f; net.y[p] = b.at[1] + b.lift[1] * f; net.z[p] = b.at[2] + b.lift[2] * f }
  let lowered = 0
  for (const [v, ns] of adj) {
    if (net.sys[v] !== 1 || base.has(v) || ns.length !== 2 || !base.has(ns[0]) || !base.has(ns[1]) || angleAt(v, ns[0], ns[1]) >= PEAK) continue
    const [p, q] = ns
    // Each peak's present lift, as a share of the lift it was given (it may have been lowered for a neighbour already).
    const share = (r: number) => { const b = base.get(r)!, l = Math.hypot(...b.lift); return l ? Math.hypot(net.x[r] - b.at[0], net.y[r] - b.at[1], net.z[r] - b.at[2]) / l : 0 }
    const sp = share(p), sq = share(q)
    let lo = 0, hi = 1
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; place(p, sp * mid); place(q, sq * mid); if (angleAt(v, p, q) >= PEAK) lo = mid; else hi = mid }
    place(p, sp * lo); place(q, sq * lo)
    lowered++
  }
  // Points no strand reaches any more (the stubs' own) are left out, so the clean-up can't join them to the rest.
  const used = new Int32Array(net.x.length).fill(-1), out: Net = { x: [], y: [], z: [], edges: [], sys: [] }
  for (const v of net.edges) if (used[v] < 0) { used[v] = out.x.length; out.x.push(net.x[v]); out.y.push(net.y[v]); out.z.push(net.z[v]); out.sys.push(net.sys[v]) }
  out.edges = net.edges.map(v => used[v])
  return { net: out, stats: { crossings, edge, thin, capped, wall: wallBound, lowered } }
}
