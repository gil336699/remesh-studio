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

// ring: 1 for a point on a rim ring (Woven's rings, 1.6), whose pipe takes the ring's thickness; absent for none.
export type Net = { x: number[]; y: number[]; z: number[]; edges: number[]; sys: number[]; ring?: number[] }

// The sharpest a Woven strand may fold at its peak: well clear of the 45° under which the pipes' clean-up drops a point
// as a hairpin (tubes.ts, FOLD).
const PEAK = (60 * Math.PI) / 180
// How far below the bed line a woven base's green goes where it passes under, in pipe radii (see wovenNet).
const SAG = 1
// On a woven base, a green point beside the base's edge sits at least BASE_GREEN gaps up, clear of the pale strands
// coming down to the bed beside it, and the green crosses the edge EDGE_GREEN gaps up, so its strand from that point
// across the edge folds no sharper than the clean-up allows. Measured on the sample vase and solid cups at 6 to 8 mm.
const BASE_GREEN = 1.4, EDGE_GREEN = 0.5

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
// edgeCrossings: green strands across sharp edges.
export type WovenStats = { crossings: number; edge: number; thin: number; capped: number; wall: number; lowered: number; edgeCrossings: number }

/** The triangles' edges (system 0) and their dual, from each triangle's centre to its neighbours' (system 1), woven:
 * at each crossing a seeded coin sends one strand `depth` × the mean edge out along the surface's normal and the other
 * as far in, or less where the wall is thin (below). Each strand is two straight pieces, node to crossing to node, as the Blender study resamples them to
 * three points: MultiPipe's smooth surface rounds the bend at the crossing, as the study's fillet does. Rim edges, and
 * sharp edges (where the faces bend more than sharpAngle, null for none), lie on the surface and cross nothing: the cells
 * stop there, as the Cells view's do, since the surface's normal turns too sharply there to part two strands.
 * radius: the pipes' largest radius. Where the wall behind a crossing is thin, or another part of the surface is near,
 * a strand stops short of the middle between them by a little more than that, so it can't meet the strands coming from
 * there; its partner keeps the depth, going farther only if the two would pass closer than 2.5 radii. */
/** rings: give each rim two rings, the triangles' (system 0) on the rim itself and the Voronoi net's (system 1) beside
 * it, each rim triangle's green point joined to it; offsetRings (edges.ts) then sets them apart. */
export function wovenNet(m: Mesh, depth: number, seed: number, sharpAngle: number | null = null, radius = 0, crossSharp = true, rings = false): { net: Net; stats: WovenStats } {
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
  const net: Net = { x: [], y: [], z: [], edges: [], sys: [], ring: [] }
  const add = (x: number, y: number, z: number, s: number) => { net.x.push(x); net.y.push(y); net.z.push(z); net.sys.push(s); net.ring?.push(0); return net.x.length - 1 }
  const vert = new Int32Array(nv).fill(-1), mid = new Int32Array(nf).fill(-1)
  const centre = (f: number): number[] => [0, 1, 2].map(k => (P[F[f * 3] * 3 + k] + P[F[f * 3 + 1] * 3 + k] + P[F[f * 3 + 2] * 3 + k]) / 3)
  // baseLift[v]: 1 for a point inside a woven base (every face round it lying on the bed, none on a kept edge). A base
  // is woven as any face is, round the surface raised by the depth h, so its strands going down just reach the bed.
  const baseLift = new Uint8Array(nv)
  const A = (v: number) => (vert[v] >= 0 ? vert[v] : (vert[v] = add(P[v * 3], P[v * 3 + 1], P[v * 3 + 2] + baseLift[v] * h, 0)))
  // The bed: the mesh's lowest level. No curve goes below it, so the piece stands on it; edges within 0.5 mm of it lie
  // on it. below(p, d): how far from p along d before it, or no limit going up.
  let z0 = Infinity
  for (let i = 2; i < P.length; i += 3) z0 = Math.min(z0, P[i])
  const onBed = (v: number) => P[v * 3 + 2] <= z0 + 0.5
  const below = (p: number[], d: number[]) => (d[2] < -1e-9 ? Math.max(0, (p[2] - z0) / -d[2]) : Infinity)
  // A face lying on the bed: all its points on it, flat (facing down, as a base, or up, as a sheet laid on it).
  const bedFace = (f: number) => onBed(F[f * 3]) && onBed(F[f * 3 + 1]) && onBed(F[f * 3 + 2]) && Math.abs(fn(f)[2]) > 0.9
  // A rim point on the Voronoi net's ring.
  const gv = new Int32Array(nv).fill(-1)
  const G = (v: number) => { if (gv[v] < 0) { gv[v] = add(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], 1); net.ring![gv[v]] = 1 } return gv[v] }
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
    // On a woven base the green points sit on the raised surface, as the pale points do (baseLift). It comes down to the
    // bed at the base's edge, whose points stay on it: a green point beside the edge raised the whole depth folded its
    // strand across the edge sharper than 45°, and the clean-up cut it.
    if (bedFace(f) && !bedFlat(f)) c[2] += Math.max(BASE_GREEN * gap, (h * (baseLift[F[f * 3]] + baseLift[F[f * 3 + 1]] + baseLift[F[f * 3 + 2]])) / 3)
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
  let crossings = 0, thin = 0, capped = 0, wallBound = 0, edgeCrossings = 0
  // Each connected region of faces lying on the bed is woven with both nets, or, where most of it has a floor just above
  // (a face turned against it nearer than a weave needs, as a cup's 3 mm floor) or it reaches a rim, carries the green
  // net alone, flat. One
  // choice for the whole region: deciding face by face left pale islands under a floor.
  const flatOf = new Int8Array(nf).fill(-1)
  const bedFlat = (f0: number): boolean => {
    if (flatOf[f0] >= 0) return flatOf[f0] === 1
    const region: number[] = [], seen = new Set([f0]), todo = [f0]
    while (todo.length) {
      const f = todo.pop()!
      region.push(f)
      for (let k = 0; k < 3; k++) {
        const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3]
        for (const g of faces.get(key(a, b)) ?? []) if (!seen.has(g) && bedFace(g)) { seen.add(g); todo.push(g) }
      }
    }
    let under = 0
    for (const f of region) {
      const n = fn(f), c = centre(f), dir = n[2] > 0 ? 1 : -1
      const above = grid.nearestWhere([c[0], c[1], c[2]], g => facing(g, c, n, dir, -0.5), 4 * h + gap)
      if (above.face >= 0 && (above.distance - gap) / 2 < Math.max(gap, h)) under++
    }
    // A region reaching a rim (a sheet laid on the bed) stays green alone, flat: its rim rings would lie in its plane.
    const rimmed = region.some(f => [0, 1, 2].some(k => (faces.get(key(F[f * 3 + k], F[f * 3 + (k + 1) % 3]))?.length ?? 0) === 1))
    const flat = rimmed || under > region.length / 2 ? 1 : 0
    for (const f of region) flatOf[f] = flat
    return flat === 1
  }
  // Points on a kept edge (a rim or a sharp edge), where the pale pipe along the edge passes.
  const keptV = new Uint8Array(nv)
  for (const [e, fs] of faces) if (fs.length !== 2 || sharp(fs[0], fs[1])) { keptV[Math.floor(e / nv)] = 1; keptV[e % nv] = 1 }
  // Points on a sharp edge lying on the bed, where the pale pipe becomes the outer base ring.
  const bedV = new Uint8Array(nv)
  for (const [e, fs] of faces) { const a = Math.floor(e / nv), b = e % nv; if (fs.length === 2 && sharp(fs[0], fs[1]) && onBed(a) && onBed(b)) bedV[a] = bedV[b] = 1 }
  {
    const inBase = new Uint8Array(nv).fill(1), touched = new Uint8Array(nv)
    for (let f = 0; f < nf; f++) {
      const woven = bedFace(f) && !bedFlat(f)
      for (let k = 0; k < 3; k++) { const v = F[f * 3 + k]; touched[v] = 1; if (!woven) inBase[v] = 0 }
    }
    for (let v = 0; v < nv; v++) baseLift[v] = touched[v] && inBase[v] && !keptV[v] ? 1 : 0
  }
  const partner = new Map<number, number>()
  for (const e of [...faces.keys()].sort((p, q) => p - q)) {
    const a = Math.floor(e / nv), b = e % nv, fs = faces.get(e)!
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]
    const lerp = (u: number[], v: number[], t: number) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]
    // A rim: its edge alone, as a pipe on the surface. A sharp edge: its pipe stays on the edge, and the green strand
    // crosses it below.
    if (fs.length !== 2) {
      net.edges.push(A(a), A(b))
      if (rings) {
        // The Voronoi net's ring along the rim, and its rim triangle's green point joined to it, at the point's foot on
        // the rim (kept off the rim's ends), so the green net is held at the rim as the pale net is.
        const ga = G(a), gb = G(b), c = [net.x[B(fs[0])], net.y[B(fs[0])], net.z[B(fs[0])]]
        const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2] || 1
        // Clear of the rim's points, where the pale strands come in to their ring, by a joint's width and the gap.
        const off = Math.min(0.42, (gap + 2 * radius) / Math.sqrt(uu))
        const t = Math.min(1 - off, Math.max(off, ((c[0] - pa[0]) * u[0] + (c[1] - pa[1]) * u[1] + (c[2] - pa[2]) * u[2]) / uu))
        const fi = add(pa[0] + u[0] * t, pa[1] + u[1] * t, pa[2] + u[2] * t, 1)
        net.ring![A(a)] = net.ring![A(b)] = net.ring![fi] = 1
        net.edges.push(ga, fi, fi, gb, B(fs[0]), fi)
      }
      continue
    }
    // A face lying on the bed is woven as the walls are, round the surface raised by the depth (baseLift): the strand
    // going down reaches the bed, its partner rises twice the depth, where there is room above it. Where a floor sits just above, as in a cup with a 3 mm floor,
    // there isn't: the face carries the green net alone, flat, and the pale strand goes (its pale points too, unless
    // used elsewhere).
    if (bedFace(fs[0]) && bedFace(fs[1])) {
      if (bedFlat(fs[0])) { strand(B(fs[0]), B(fs[1]), lerp(pa, pb, 0.5), [0, 0, 0], 1); continue }
    }
    const atSharp = sharp(fs[0], fs[1])
    if (atSharp) net.edges.push(A(a), A(b))
    if (atSharp && !crossSharp) continue
    const c1 = centre(fs[0]), c2 = centre(fs[1])
    // Where the dual strand passes the edge: the point of a–b nearest the line between the two centres.
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [c2[0] - c1[0], c2[1] - c1[1], c2[2] - c1[2]], w = [pa[0] - c1[0], pa[1] - c1[1], pa[2] - c1[2]]
    const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
    const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), den = uu * vv - uv * uv
    // Kept clear of an end on a kept edge: there the pale pipe along the edge is a joint, and a crossing a fifth of the
    // way along put the green strand's peak against it.
    const len = Math.sqrt(uu) || 1, off = Math.min(0.5, (gap + 2 * radius) / len)
    const t0 = keptV[a] ? Math.max(0.2, off) : 0.2, t1 = keptV[b] ? Math.min(0.8, 1 - off) : 0.8
    const tc = Math.min(Math.max(t0, t1), Math.max(Math.min(t0, t1), den > 1e-12 * uu * vv ? (uv * dot(v, w) - vv * dot(u, w)) / den : 0.5))
    const pc = lerp(pa, pb, tc)
    pc[2] += h * (baseLift[a] + (baseLift[b] - baseLift[a]) * tc)
    const nAt = (t: number) => { const n = lerp([N[a * 3], N[a * 3 + 1], N[a * 3 + 2]], [N[b * 3], N[b * 3 + 1], N[b * 3 + 2]], t); const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l] }
    if (atSharp) {
      // The green strand across a sharp edge, centre to centre, round the outside of the corner. It wraps round the edge in
      // two bends, as a strand round a post: out from its own face to a point L off it, across to the point L off the
      // other face, then in to the other centre. One peak on the bisector folded as sharply as the edge's own angle
      // (27° at a right angle with narrow cells by it), and the 60° cap then pulled it onto the pale pipe. The pale pipe
      // stays on the edge, so the green alone is lifted, up to twice the depth, as far as a crossing's two strands pass
      // apart.
      // Always round the edge's convex side: outside the corner of a convex edge, behind the surface at a concave one.
      // Inside a corner there is no room: each face's offset lands on the other face, and the cells' centres sit only a
      // third of a triangle from the edge.
      const n1 = fn(fs[0]), n2 = fn(fs[1])
      if (onBed(a) && onBed(b)) {
        // An edge on the bed: nothing can pass outside it (that is under the bed) nor fold back. The green crosses just
        // above the edge (EDGE_GREEN), and the pale edge pipe becomes the outer base ring, moved out along the bed by the two
        // pipes and the gap (offsetRings, edges.ts), so both stand on the bed side by side.
        const ja = B(fs[0]), jb = B(fs[1])
        strand(ja, jb, pc, [0, 0, EDGE_GREEN * gap], 1)
        net.ring![A(a)] = net.ring![A(b)] = 2
        edgeCrossings++
        continue
      }
      const convex = n1[0] * (c2[0] - pc[0]) + n1[1] * (c2[1] - pc[1]) + n1[2] * (c2[2] - pc[2]) <= 0
      const ja = B(fs[0]), jb = B(fs[1])
      if (!convex) {
        // A concave edge (an inside corner): one bend in the open corner, on the bisector, lifted just far enough to clear
        // the pale pipe (2.5 radii from each face). Behind the surface there is the wall's own material, too thin.
        const m2 = [n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]], lm = Math.hypot(m2[0], m2[1], m2[2]) || 1, nb = [m2[0] / lm, m2[1] / lm, m2[2] / lm]
        const cosA = Math.max(0.2, nb[0] * n1[0] + nb[1] * n1[1] + nb[2] * n1[2])
        const need = Math.min(2 * h, Math.max(gap, 2 * radius) / cosA), lift = Math.min(need, peakLift(pc, nb, 1, ja, jb), room(pc, nb, 1, need), below(pc, nb))
        if (lift < need) capped++
        strand(ja, jb, pc, [nb[0] * lift, nb[1] * lift, nb[2] * lift], 1)
        edgeCrossings++
        continue
      }
      const side = 1
      // Out far enough to pass the pale pipe on the edge by the gap (the route's straight piece across the corner passes
      // it at L / √2), or the depth if more, and half the gap again for the strands beside it at a corner. Next to a kept edge the green is the outer layer (green over, pale under), so
      // nothing pale lies farther out; going twice the depth and the gap out, as at first, crowned a cup's rim with
      // loops 6 mm high.
      const far = Math.min(2 * h + gap, Math.max(Math.SQRT2 * gap, h) + gap / 2), want = Math.min(room(pc, n1, side, far), room(pc, n2, side, far), below(pc, n1), below(pc, n2))
      if (want < far) thin++
      const at = (n: number[], L: number) => [pc[0] + n[0] * side * L, pc[1] + n[1] * side * L, pc[2] + n[2] * side * L]
      const angle = (o: number[], p: number[], q: number[]) => {
        const x = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], y = [q[0] - o[0], q[1] - o[1], q[2] - o[2]]
        return Math.acos(Math.max(-1, Math.min(1, (x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / (Math.hypot(x[0], x[1], x[2]) * Math.hypot(y[0], y[1], y[2]) || 1))))
      }
      const ca = [net.x[ja], net.y[ja], net.z[ja]], cb = [net.x[jb], net.y[jb], net.z[jb]]
      const fits = (L: number) => { const q1 = at(n1, L), q2 = at(n2, L); return angle(q1, ca, q2) >= PEAK && angle(q2, q1, cb) >= PEAK }
      let L = want
      if (!fits(L)) { let lo = 0, hi = want; for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid } L = lo; if (L < want) capped++ }
      const q1 = at(n1, L), q2 = at(n2, L)
      const i1 = add(q1[0], q1[1], q1[2], 1), i2 = add(q2[0], q2[1], q2[2], 1)
      base.set(i1, { at: pc, lift: [n1[0] * side * L, n1[1] * side * L, n1[2] * side * L] })
      base.set(i2, { at: pc, lift: [n2[0] * side * L, n2[1] * side * L, n2[2] * side * L] })
      net.edges.push(ja, i1, i1, i2, i2, jb)
      edgeCrossings++
      continue
    }
    const nc = nAt(tc)
    // Next to a kept edge the green goes over and the pale under: the green route round the edge leaves the same cell
    // outward, so the green strands there are the outer layer together, and the pale stays low. The coin is drawn
    // anyway, so every other crossing weaves as before.
    // Beside an edge on the bed it is the other way: there the pale pipe is the outer base ring, so the pale goes over.
    const coin = rng.next() < 0.5 ? 1 : -1, over = !crossSharp ? coin : bedV[a] || bedV[b] ? 1 : keptV[a] || keptV[b] ? -1 : coin
    // The strand going in goes in no farther than the wall allows; the one going out takes the rest of twice the depth.
    // Neither is lifted so far that its peak folds sharper than PEAK: in a narrow triangle the cell centres sit close to
    // the crossing, and a peak folded under 45° was dropped as a hairpin before MultiPipe, cutting the Voronoi net.
    const ia = A(a), ib = A(b), ja = B(fs[0]), jb = B(fs[1])
    const cap0 = peakLift(pc, nc, over, ia, ib), cap1 = peakLift(pc, nc, -over, ja, jb)
    const capIn = over > 0 ? cap1 : cap0, capOut = over > 0 ? cap0 : cap1
    // On the bed's side a strand can't go below it: the one going down stops at the bed, and its partner goes the rest
    // of twice the depth up.
    const outBed = below(pc, nc), inBed = below(pc, [-nc[0], -nc[1], -nc[2]])
    const rin = room(pc, nc, -1, outBed < h ? 2 * h - outBed : h), inWall = walled, hin = Math.min(capIn, rin, inBed)
    const want = 2 * h - hin, rout = room(pc, nc, 1, want), hout = Math.min(capOut, rout, outBed)
    if (inWall || walled) wallBound++
    // Counted apart: a crossing the surface's other parts held shallower (a thin wall, a narrow rim, an inside corner),
    // and one held shallower only so its peaks don't fold too sharply.
    if (rin < h || rout < want) thin++
    else if (hin < h || hout < h) capped++
    const l0 = over > 0 ? hout : -hin
    // On a woven base each net comes down to the bed only where it passes under, at single points the smoothing rounds
    // off (0.3 mm short of the bed with 0.8 mm pipes); there it goes SAG radii below the bed line (1: 0.29 → 0), so its
    // pipe reaches the bed as the base ring lying on it does.
    const onBase = bedFace(fs[0]) && bedFace(fs[1])
    const sag = (l: number) => (onBase && pc[2] + nc[2] * l - z0 < 1e-6 ? l + Math.sign(l) * SAG * radius : l)
    const l1 = sag(over > 0 ? -hin : hout), l0s = sag(l0)
    const p0 = strand(ia, ib, pc, [nc[0] * l0s, nc[1] * l0s, nc[2] * l0s], 0)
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
      // The strand's whole route, through its lifted points (one peak, or two round a sharp edge), to the next centre.
      gone[e / 2] = 1; deg.set(v, deg.get(v)! - 1)
      let p = net.edges[e] === v ? net.edges[e + 1] : net.edges[e], from = v
      deg.set(p, deg.get(p)! - 1)
      // Its crossing is gone, so the triangles' strand there lies flat along its edge instead of a lone bump.
      const q = partner.get(p)
      if (q !== undefined) { const b = base.get(q)!; b.lift = [0, 0, 0]; net.x[q] = b.at[0]; net.y[q] = b.at[1]; net.z[q] = b.at[2]; crossings-- }
      while (base.has(p)) {
        const k = at.get(p)!.find(k2 => !gone[k2 / 2] && (net.edges[k2] === p ? net.edges[k2 + 1] : net.edges[k2]) !== from)
        if (k === undefined) break
        gone[k / 2] = 1
        const u = net.edges[k] === p ? net.edges[k + 1] : net.edges[k]
        deg.set(p, deg.get(p)! - 1); deg.set(u, deg.get(u)! - 1)
        from = p; p = u
      }
      if (end(p)) todo.push(p)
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
  if (net.ring) out.ring = []
  for (const v of net.edges) if (used[v] < 0) { used[v] = out.x.length; out.x.push(net.x[v]); out.y.push(net.y[v]); out.z.push(net.z[v]); out.sys.push(net.sys[v]); out.ring?.push(net.ring![v]) }
  out.edges = net.edges.map(v => used[v])
  return { net: out, stats: { crossings, edge, thin, capped, wall: wallBound, lowered, edgeCrossings } }
}
