// Solid faces built into MultiPipe's own SubD (1.13): the plate is part of the pipes' control cage, so one Catmull–Clark
// surface rolls from the pipes into it, as it does at a joint, with no crease. Gil saw 1.12's plate, a slab united with
// the pipes, on 7 Dec 2026: "it should look just like part of the pipe system", "don't want hard crease", "the topo
// need follow multipipe rule".
//
// The cage of the ring of pipe round the patch's outline loses its faces on the patch's side (those facing into the
// patch, within a few pipe radii of the outline). The opening that leaves has two rims, one on each side of the
// patch's surface. Each rim is filled toward the middle on its face of the plate: two rings, one and three pipe radii
// in, then the rest triangulated. Subdivided, a flat cage gives a flat surface, so beyond the blend the plate's faces
// are flat. A base is cut flat on the bed afterwards (scaffold/fuse), a little above the pipes' undersides, so its edge
// stays sharp.
//
// Only flat patches are built so (a floor, a lid, a flat side): the fill is triangulated in the patch's plane. Others,
// or a ring whose cage doesn't open cleanly, are fused as in 1.12 (scaffold/solid), and the reason is given.
import { ShapeUtils, Vector2 } from 'three'
import type { PolyNet } from '../../vendor/hippo-pipe/src'
import { faceNormal } from '../mesh/quality'
import type { Mesh } from '../mesh/types'

// The rings' distances in from the rim's own place, in pipe radii: the blend from the pipe into the plate.
const RINGS = [1, 3]
// The bed cut, this many pipe radii above the pipes' undersides; the outer face's cage under a base, this many below
// the surface. Cut where the plate's underside still curves round into the ring, the bed edge would be a feather;
// 0.35 up, it is a steep, sharp edge. (Measured on Gil's Vpenholder_2, 7 Dec 2026.)
export const FOOT = 0.35
export const BELOW = 1.2
// The opening: the ring's faces within this many pipe radii of the patch's surface, either side. (0.8 left a crack
// at each joint of the cup's floor, where the rim dipped under the strut's foot; 0.5 didn't open the ring all round.)
const SLAB = 1
// Flat: every face's normal within 2° of the patch's.
const FLAT = Math.cos((2 * Math.PI) / 180)

type V3 = [number, number, number]
type P2 = [number, number]
// A loop of the patch's outline, in its plane: points, each point's inward direction (into the patch, the mean of its
// two edges'), the patch on the loop's left; and how far along the loop each point is, and its length.
type Loop = { P: P2[]; inward: P2[]; area: number; at: number[]; length: number }
// A connected, flat piece of the patch: its plane (origin, axes, outward normal) and its outline's loops, the outer
// one first.
type Piece = { o: V3; e1: V3; e2: V3; N: V3; loops: Loop[] }

/** The plate to build into the cage. r: the strut radius, the rings' unit. band: the ring pipe's largest radius, how
 * far from the outline its faces are looked for. inner, outer: where the plate's two faces' cages lie, mm along the
 * patch's outward normal from its surface (inner below zero is inward, toward the inside of the model). */
export type PlateSpec = { patch: Mesh; r: number; band: number; inner: number; outer: number }
// own: the pipes' own points, in the new cage: the old cage's that aren't on the opening's rims.
export type PlateCage = { net: PolyNet; dropped: number; rims: number; own: Uint32Array }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const unit2 = (a: P2): P2 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l] }
const area2 = (p: P2[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1] } return a / 2 }

/** The patch's flat pieces and their outlines, or why it can't be built into the cage. */
export function patchPieces(patch: Mesh): Piece[] | string {
  const P = patch.positions, F = patch.indices, nf = F.length / 3, nv = P.length / 3
  const pt = (v: number): V3 => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]
  // Faces joined across shared edges.
  const up = Int32Array.from({ length: nf }, (_, i) => i), find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  const edgeFace = new Map<number, number>()
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3], key = a < b ? a * nv + b : b * nv + a, g = edgeFace.get(key)
    if (g === undefined) edgeFace.set(key, f); else up[find(f)] = find(g)
  }
  const groups = new Map<number, number[]>()
  for (let f = 0; f < nf; f++) { const g = find(f); const l = groups.get(g); if (l) l.push(f); else groups.set(g, [f]) }
  const pieces: Piece[] = []
  for (const faces of groups.values()) {
    let N: V3 = [0, 0, 0]
    for (const f of faces) { const [a, b, c] = [pt(F[3 * f]), pt(F[3 * f + 1]), pt(F[3 * f + 2])], n = cross(sub(b, a), sub(c, a)); N = [N[0] + n[0], N[1] + n[1], N[2] + n[2]] }
    N = unit(N)
    if (faces.some(f => dot(faceNormal(patch, f), N) < FLAT)) return 'they aren’t flat'
    const o = pt(F[3 * faces[0]]), e1 = unit(Math.abs(N[0]) < 0.9 ? cross(N, [1, 0, 0]) : cross(N, [0, 1, 0])), e2 = cross(N, e1)
    const to2 = (v: number): P2 => { const d = sub(pt(v), o); return [dot(d, e1), dot(d, e2)] }
    // The outline: edges used once, in their faces' direction, the patch on their left (seen from outside).
    const used = new Set<number>(), next = new Map<number, number>()
    for (const f of faces) for (let k = 0; k < 3; k++) used.add(F[3 * f + k] * nv + F[3 * f + (k + 1) % 3])
    for (const f of faces) for (let k = 0; k < 3; k++) {
      const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3]
      if (used.has(b * nv + a)) continue
      if (next.has(a)) return 'their outline touches itself at a point'
      next.set(a, b)
    }
    const seen = new Set<number>(), loops: Loop[] = []
    for (const a of next.keys()) {
      if (seen.has(a)) continue
      const vs: number[] = []
      for (let v = a; !seen.has(v); v = next.get(v)!) { seen.add(v); vs.push(v) }
      const Q = vs.map(to2), n = Q.length
      const edgeIn = Q.map((q, i) => { const r = Q[(i + 1) % n]; return unit2([-(r[1] - q[1]), r[0] - q[0]]) })
      const at = [0]
      for (let i = 0; i < n; i++) at.push(at[i] + Math.hypot(Q[(i + 1) % n][0] - Q[i][0], Q[(i + 1) % n][1] - Q[i][1]))
      loops.push({ P: Q, inward: Q.map((_, i) => unit2([edgeIn[(i + n - 1) % n][0] + edgeIn[i][0], edgeIn[(i + n - 1) % n][1] + edgeIn[i][1]])), area: area2(Q), at, length: at.pop()! })
    }
    if (!loops.length) return 'they have no outline'
    loops.sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    pieces.push({ o, e1, e2, N, loops })
  }
  return pieces
}

// The nearest point on a loop to p, in the plane: how far, where, how far along the loop, and the inward direction
// there (eased from one point's to the next along the edge, so it turns smoothly round the outline's corners).
function nearest(L: Loop, p: P2): { d: number; q: P2; u: P2; t: number } {
  let best = { d: Infinity, q: [0, 0] as P2, u: [0, 0] as P2, t: 0 }
  const n = L.P.length
  for (let i = 0; i < n; i++) {
    const a = L.P[i], b = L.P[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
    const q: P2 = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1])
    if (d < best.d) { const s = L.at[i] + t * Math.sqrt(l2); best = { d, q, u: along(L, s).u, t: s } }
  }
  return best
}

// The point a distance t along a loop, and the inward direction there.
function along(L: Loop, t: number): { q: P2; u: P2 } {
  const n = L.P.length, T = ((t % L.length) + L.length) % L.length
  let i = 0, lo = 0, hi = n - 1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (L.at[m] <= T) { i = m; lo = m + 1 } else hi = m - 1 }
  const a = L.P[i], b = L.P[(i + 1) % n], len = (i + 1 < n ? L.at[i + 1] : L.length) - L.at[i], f = len > 0 ? (T - L.at[i]) / len : 0
  const u0 = L.inward[i], u1 = L.inward[(i + 1) % n]
  return { q: [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])], u: unit2([u0[0] + f * (u1[0] - u0[0]), u0[1] + f * (u1[1] - u0[1])]) }
}

// Inside the patch's piece: inside its outer loop and outside its holes (crossings over all its loops, even–odd).
function inPiece(piece: Piece, p: P2): boolean {
  let inside = false
  for (const L of piece.loops) for (let i = 0, j = L.P.length - 1; i < L.P.length; j = i++) {
    const a = L.P[i], b = L.P[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}

// Whether a closed polygon crosses itself: any two edges not side by side that cross.
function crossesItself(p: P2[]): boolean {
  const n = p.length
  const orient = (a: P2, b: P2, c: P2) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], lx = Math.min(a[0], b[0]), hx = Math.max(a[0], b[0]), ly = Math.min(a[1], b[1]), hy = Math.max(a[1], b[1])
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = p[j], d = p[(j + 1) % n]
      if (Math.max(c[0], d[0]) < lx || Math.min(c[0], d[0]) > hx || Math.max(c[1], d[1]) < ly || Math.min(c[1], d[1]) > hy) continue
      if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return true
    }
  }
  return false
}

// A few faces on their own: an island in the opening, or taken out apart from it. (The pipes inside a ring-shaped
// patch's hole are a piece of their own too, joined to the rest only through the plate, but hundreds of faces.)
const FEW = 4

// Faces joined across edges, among those `inside` says: each group's faces, and how many edges it shares with the rest.
function groups(faces: number[][], inside: (i: number) => boolean): { faces: number[]; open: number }[] {
  const owner = new Map<string, number>(), up = faces.map((_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  faces.forEach((f, i) => {
    if (!inside(i)) return
    for (let k = 0; k < f.length; k++) {
      const a = f[k], b = f[(k + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`, g = owner.get(key)
      if (g === undefined) owner.set(key, i); else up[find(i)] = find(g)
    }
  })
  const out = new Map<number, { faces: number[]; open: number }>()
  faces.forEach((_, i) => { if (!inside(i)) return; const g = find(i); if (!out.has(g)) out.set(g, { faces: [], open: 0 }); out.get(g)!.faces.push(i) })
  // An edge seen once among the group's faces borders the others.
  const seen = new Map<string, number>()
  faces.forEach((f, i) => { if (!inside(i)) return; for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`; seen.set(key, (seen.get(key) ?? 0) + 1) } })
  faces.forEach((f, i) => { if (!inside(i)) return; for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`; if (seen.get(key) === 1) out.get(find(i))!.open++ } })
  return [...out.values()]
}

// The faces taken out made one strip round each loop of the outline. Tidied so: a few faces taken out on their own go
// back, and a few left on their own inside the opening come out (each would be a rim of its own, 5 points on the
// cup's floor ring); and where the strip met itself only at a point (two faces of a joint's six), the rim would pass the
// point twice, so the gaps between its faces there come out too, all but the widest.
function tidyOpening(faces: number[][], drop: Set<number>): void {
  // Each face's neighbours across its edges.
  const owner = new Map<string, number>(), next: number[][] = faces.map(() => [])
  faces.forEach((f, i) => { for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`, g = owner.get(key); if (g === undefined) owner.set(key, i); else { next[i].push(g); next[g].push(i) } } })
  // The edge made straighter: a face left with all but one of its neighbours out comes out (a notch), and one out with
  // at most one of its neighbours out goes back (a spur). Notches and spurs sent the rim back along the ring, and the
  // faces filling it folded over (at the cup's joints).
  for (let round = 0; round < 8; round++) {
    let moved = 0
    for (let i = 0; i < faces.length; i++) {
      const out = next[i].filter(j => drop.has(j)).length
      if (!drop.has(i) && next[i].length > 2 && out >= next[i].length - 1) { drop.add(i); moved++ }
      else if (drop.has(i) && out <= 1) { drop.delete(i); moved++ }
    }
    if (!moved) break
  }
  for (let round = 0; round < 8; round++) {
    for (const g of groups(faces, i => drop.has(i))) if (g.faces.length <= FEW) for (const i of g.faces) drop.delete(i)
    for (const g of groups(faces, i => !drop.has(i))) if (g.open && g.faces.length <= FEW) for (const i of g.faces) drop.add(i)
    const at = new Map<number, number[]>()
    for (const i of drop) for (const v of faces[i]) at.set(v, [])
    faces.forEach((f, i) => { for (const v of f) at.get(v)?.push(i) })
    let added = 0
    for (const [v, fan] of at) {
      // The faces round v in order: from each, across its edge v→next, to the face whose edge into v comes from there.
      const after = new Map<number, number>(), from = new Map<number, number>()
      for (const i of fan) { const f = faces[i], k = f.indexOf(v); after.set(i, f[(k + 1) % f.length]); from.set(f[(k + f.length - 1) % f.length], i) }
      const ring: number[] = []
      for (let i = fan[0]; ring.length <= fan.length; ) { ring.push(i); const j = from.get(after.get(i)!); if (j === undefined || j === fan[0]) break; i = j }
      if (ring.length !== fan.length) continue
      const out = ring.map(i => drop.has(i)), runs: number[][] = []
      const s0 = out.findIndex((x, k) => x && !out[(k + out.length - 1) % out.length])
      if (s0 < 0) continue
      for (let k = 0; k < ring.length; k++) {
        const j = (s0 + k) % ring.length
        if (!out[j]) { if (out[(j + ring.length - 1) % ring.length]) runs.push([]); runs[runs.length - 1].push(ring[j]) }
      }
      if (runs.length < 2) continue
      runs.sort((a, b) => b.length - a.length)
      for (const gap of runs.slice(1)) for (const i of gap) { drop.add(i); added++ }
    }
    if (!added) return
  }
}

/** MultiPipe's cage with the plate built in: the ring's faces on the patch's side taken out, and both rims of the
 * opening filled on the plate's faces. Or why it can't be (then the cage is left as it is). */
// Where a rim steps from one line of points round the ring to the next, it turns a right angle in one kept face (the
// ring's points turn from strut to strut, so a rim led by height steps at joints): its strip to the first ring then
// narrows to a sliver, a pinch in the surface at each strut's foot on the pen holder's floor. The face is cut on its
// diagonal and the corner's half taken out with the opening, so the rim crosses the step on a slant.
function cutCorners(faces: number[][], V0: number): number[][] {
  const key = (a: number, b: number) => (a < b ? a * V0 + b : b * V0 + a)
  const uses = new Map<number, number>(), at = new Map<number, number>()
  for (const f of faces) for (let k = 0; k < f.length; k++) {
    const q = key(f[k], f[(k + 1) % f.length]); uses.set(q, (uses.get(q) ?? 0) + 1); at.set(f[k], (at.get(f[k]) ?? 0) + 1)
  }
  const rim = (a: number, b: number) => uses.get(key(a, b)) === 1, touched = new Set<number>()
  return faces.map(f => {
    if (f.length !== 4) return f
    for (let k = 0; k < 4; k++) {
      const x = f[k], a = f[(k + 1) % 4], b = f[(k + 2) % 4], y = f[(k + 3) % 4]
      if (!rim(x, a) || !rim(a, b) || rim(b, y) || rim(y, x) || at.get(a) !== 1 || [x, b, y].some(v => touched.has(v))) continue
      for (const v of f) touched.add(v)
      return [x, b, y]
    }
    return f
  })
}

// A flat face's middle, inside its outer ring and outside its holes' rings: triangles over the rings' points and a
// lattice of points between them, made Delaunay. (The rings alone, ear-clipped, made long slivers across the plate,
// and subdivided they folded over in the plane: 98 of the pen holder's plate top's 4,776 triangles faced down.)
// LATTICE: the lattice's spacing, in the rings' mean edge lengths; points keep 0.7 of it from the rings.
const LATTICE = 2
function fillFace(outer: P2[], holes: P2[][]): { extra: P2[]; tris: [number, number, number][] } {
  const rings = [outer, ...holes]
  let len = 0, m = 0
  for (const R of rings) for (let i = 0; i < R.length; i++) { const q = R[(i + 1) % R.length]; len += Math.hypot(q[0] - R[i][0], q[1] - R[i][1]); m++ }
  const H = (LATTICE * len) / m, extra: P2[] = []
  const xs = outer.map(q => q[0]), ys = outer.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys)
  const winds = (R: P2[], p: P2) => { let w = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > p[1]) !== (R[j][1] > p[1]) && p[0] < R[j][0] + ((p[1] - R[j][1]) * (R[i][0] - R[j][0])) / (R[i][1] - R[j][1])) w = !w; return w }
  const gap = (p: P2, a: P2, b: P2) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
  }
  for (let row = 0, y = Math.min(...ys) + H / 2; y < y1; y += (H * Math.sqrt(3)) / 2, row++) for (let x = x0 + (row % 2 ? H : H / 2); x < x1; x += H) {
    const p: P2 = [x, y]
    if (rings.filter(R => winds(R, p)).length % 2 === 1 && rings.every(R => R.every((a, i) => gap(p, a, R[(i + 1) % R.length]) >= 0.7 * H))) extra.push(p)
  }
  // The rings ear-clipped, then the lattice's points put in one at a time, each into the triangle it lies in, with the
  // edges round it turned as they need after each. (Ear clipping with the points given as one-point holes left edges
  // used one way only: 101 triangles where a disc with 49 points needs 136.)
  const v = ([x, y]: P2) => new Vector2(x, y), Q: P2[] = rings.flat(), N = Q.length + extra.length
  const ccw = (a: number, b: number, c: P2) => (Q[b][0] - Q[a][0]) * (c[1] - Q[a][1]) - (Q[b][1] - Q[a][1]) * (c[0] - Q[a][0])
  const tris = ShapeUtils.triangulateShape(outer.map(v), holes.map(h => h.map(v)))
    .map(([a, b, c]) => (ccw(a, b, Q[c]) >= 0 ? [a, b, c] : [a, c, b]) as [number, number, number])
  const key = (a: number, b: number) => (a < b ? a * N + b : b * N + a), at = new Map<number, number[]>()
  const link = (t: number) => { for (let k = 0; k < 3; k++) { const q = key(tris[t][k], tris[t][(k + 1) % 3]), l = at.get(q); if (l) l.push(t); else at.set(q, [t]) } }
  const unlink = (t: number) => { for (let k = 0; k < 3; k++) { const q = key(tris[t][k], tris[t][(k + 1) % 3]), l = at.get(q)!; l.splice(l.indexOf(t), 1) } }
  tris.forEach((_, t) => link(t))
  // Lawson's flips: an edge between two triangles is turned when the far point of one lies inside the other's circle.
  // The rings' edges have one triangle each, so they stay.
  const inCircle = (a: number, b: number, c: number, d: number) => {
    const [ax, ay] = [Q[a][0] - Q[d][0], Q[a][1] - Q[d][1]], [bx, by] = [Q[b][0] - Q[d][0], Q[b][1] - Q[d][1]], [cx, cy] = [Q[c][0] - Q[d][0], Q[c][1] - Q[d][1]]
    return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay) > 1e-12
  }
  const settle = (stack: number[]) => {
    for (let n = 0; stack.length && n < 50 * tris.length; n++) {
      const e = stack.pop()!, l = at.get(e)
      if (!l || l.length !== 2) continue
      const [t1, t2] = l, k1 = [0, 1, 2].find(k => key(tris[t1][k], tris[t1][(k + 1) % 3]) === e)!
      const a = tris[t1][k1], b = tris[t1][(k1 + 1) % 3], c = tris[t1][(k1 + 2) % 3], d = tris[t2].find(x => x !== a && x !== b)!
      if (!inCircle(a, b, c, d) || ccw(a, d, Q[c]) <= 0 || ccw(d, b, Q[c]) <= 0) continue
      unlink(t1); unlink(t2)
      tris[t1] = [a, d, c]; tris[t2] = [d, b, c]
      link(t1); link(t2)
      stack.push(key(a, d), key(d, b), key(b, c), key(c, a))
    }
  }
  settle([...at.keys()])
  const inside = (t: number, p: P2) => { const [a, b, c] = tris[t]; return ccw(a, b, p) > 0 && ccw(b, c, p) > 0 && ccw(c, a, p) > 0 }
  let last = 0
  const kept: P2[] = []
  for (const p of extra) {
    // Walked to from the last triangle, across the edge the point lies beyond, or else looked for among them all.
    let t = last, found = -1
    for (let steps = 0; steps < tris.length && found < 0; steps++) {
      const [a, b, c] = tris[t], beyond = [[a, b], [b, c], [c, a]].find(([x, y]) => ccw(x, y, p) <= 0)
      if (!beyond) { found = t; break }
      const l = at.get(key(beyond[0], beyond[1]))!, nb = l.find(x => x !== t)
      if (nb === undefined) break
      t = nb
    }
    if (found < 0) found = tris.findIndex((_, i) => inside(i, p))
    if (found < 0) continue
    const i = Q.length, [a, b, c] = tris[found]
    Q.push(p); kept.push(p)
    unlink(found)
    tris[found] = [a, b, i]; link(found)
    tris.push([b, c, i]); link(tris.length - 1)
    tris.push([c, a, i]); link(tris.length - 1)
    last = found
    settle([key(a, b), key(b, c), key(c, a)])
  }
  return { extra: kept, tris }
}

export function plateCage(cage: PolyNet, spec: PlateSpec): PlateCage | { fail: string } {
  const pieces = patchPieces(spec.patch)
  if (typeof pieces === 'string') return { fail: pieces }
  const P = cage.positions, X: number[] = Array.from(P), V0 = P.length / 3
  const pt = (v: number): V3 => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]
  const { r, band } = spec
  // Each piece's outline box, a few pipes wide, to pass over the faces far from it quickly.
  const boxes = pieces.map(pc => {
    const b = [Infinity, Infinity, -Infinity, -Infinity]
    for (const L of pc.loops) for (const q of L.P) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]) }
    return [b[0] - 3 * band, b[1] - 3 * band, b[2] + 3 * band, b[3] + 3 * band]
  })
  // The faces of the ring on the patch's side, by where they are: centred over the patch, within a few pipes of its
  // outline, and within SLAB pipe radii of its surface, so both rims of the opening run level along the ring, through
  // its joints as between them. (Taken by the way they face, the opening climbed up the feet of struts rising up a
  // wall, which face into the patch too; taken as the ring's alone, it dipped under them: either way the rims went up
  // and down at each joint, and the plate's blend with them, in teeth along the cup's floor, 6 mm cells.)
  const drop = new Set<number>()
  cage.faces.forEach((f, i) => {
    const c: V3 = [0, 0, 0]
    for (const v of f) for (let k = 0; k < 3; k++) c[k] += P[3 * v + k] / f.length
    pieces.forEach((pc, k) => {
      const d = sub(c, pc.o), h = dot(d, pc.N)
      if (Math.abs(h) > SLAB * r) return
      const p: P2 = [dot(d, pc.e1), dot(d, pc.e2)], bx = boxes[k]
      if (p[0] < bx[0] || p[1] < bx[1] || p[0] > bx[2] || p[1] > bx[3] || !inPiece(pc, p)) return
      let best = Infinity
      for (const L of pc.loops) best = Math.min(best, nearest(L, p).d)
      if (best <= 2.5 * band) drop.add(i)
    })
  })
  if (!drop.size) return { fail: 'no pipe runs round their outline' }
  tidyOpening(cage.faces, drop)
  const faces = cutCorners(cage.faces.filter((_, i) => !drop.has(i)), V0)
  // The opening's rims: edges now used once, walked in their faces' direction.
  const uses = new Map<number, number>(), dirOf = new Map<number, number>()
  const key = (a: number, b: number) => (a < b ? a * V0 + b : b * V0 + a)
  for (const f of faces) for (let k = 0; k < f.length; k++) { const q = key(f[k], f[(k + 1) % f.length]); uses.set(q, (uses.get(q) ?? 0) + 1) }
  for (const f of faces) for (let k = 0; k < f.length; k++) {
    const a = f[k], b = f[(k + 1) % f.length]
    if (uses.get(key(a, b)) !== 1) continue
    if (dirOf.has(a)) return { fail: 'the ring’s cage opens unevenly (a rim passes a point twice)' }
    dirOf.set(a, b)
  }
  const seen = new Set<number>(), rims: number[][] = []
  for (const a of dirOf.keys()) {
    if (seen.has(a)) continue
    const loop: number[] = []
    for (let v = a; !seen.has(v); v = dirOf.get(v)!) { seen.add(v); loop.push(v) }
    rims.push(loop)
  }
  // A tiny hole left in the cage, where a joint's points nearly meet (5 points on the cup's floor ring, two 0.1 mm
  // apart), is closed with a face of its own.
  const longest = Math.max(...rims.map(l => l.length)), tiny = (l: number[]) => l.length < Math.max(8, 0.1 * longest)
  for (const rim of rims) if (tiny(rim)) faces.push(rim.slice().reverse())
  // Each rim to the outline loop it follows and the side of the surface it is on: one rim on each side of each loop.
  const of = new Map<string, number[]>()
  for (const rim of rims.filter(l => !tiny(l))) {
    let best = { score: Infinity, k: -1, l: -1, side: 0 }
    pieces.forEach((pc, k) => pc.loops.forEach((L, l) => {
      let s = 0, h = 0
      for (const v of rim) { const d = sub(pt(v), pc.o); s += nearest(L, [dot(d, pc.e1), dot(d, pc.e2)]).d + Math.max(0, Math.abs(dot(d, pc.N)) - 2 * band); h += dot(d, pc.N) }
      if (s / rim.length < best.score) best = { score: s / rim.length, k, l, side: h < 0 ? -1 : 1 }
    }))
    const id = `${best.k},${best.l},${best.side}`
    if (of.has(id) || best.score > 2.5 * band) return { fail: 'the ring’s cage opens unevenly (its rims don’t follow the outline)' }
    of.set(id, rim)
  }
  if (of.size !== 2 * pieces.reduce((n, pc) => n + pc.loops.length, 0)) return { fail: 'the ring of pipe doesn’t run all round their outline' }
  const add = (p: V3) => { X.push(...p); return X.length / 3 - 1 }
  // Each piece's two faces: from each of its loops' rims, rings in toward the middle on the face, then the rest of the
  // face triangulated, its holes kept.
  for (const [k, pc] of pieces.entries()) for (const side of [-1, 1]) {
    const h = side < 0 ? spec.inner : spec.outer
    const lifted = (q: P2): V3 => [0, 1, 2].map(i => pc.o[i] + q[0] * pc.e1[i] + q[1] * pc.e2[i] + h * pc.N[i]) as V3
    const lasts: { ids: number[]; at: P2[] }[] = []
    for (const [l, L] of pc.loops.entries()) {
      const rim = of.get(`${k},${l},${side}`)!
      const n = rim.length, near = rim.map(v => { const d = sub(pt(v), pc.o), p: P2 = [dot(d, pc.e1), dot(d, pc.e2)], q = nearest(L, p); return { t: q.t, a: (p[0] - q.q[0]) * q.u[0] + (p[1] - q.q[1]) * q.u[1] } })
      // Where along the outline each rim point is, made never to go back: round a joint the rim winds about its pipes,
      // and their nearest points on the outline go back and forth.
      const per = L.length, wrap = (d: number) => d - per * Math.round(d / per)
      let turn = 0
      for (let i = 0; i < n; i++) turn += wrap(near[(i + 1) % n].t - near[i].t)
      // Unwrapped first, then the mean of the most so far and the least from there on, both never going back. (Clamped
      // as it went, each step back would shift all after it on; the most so far alone piles the last points up on the
      // first, where the rim starts ahead of itself, in a fan that folds.)
      const dirn = turn >= 0 ? 1 : -1, raw = [near[0].t * dirn]
      for (let i = 1; i < n; i++) raw.push(raw[i - 1] + wrap(dirn * (near[i].t - near[i - 1].t)))
      const upTo = raw.map((_, i) => Math.max(...raw.slice(0, i + 1))), onFrom = raw.map((_, i) => Math.min(raw[0] + per, ...raw.slice(i)))
      const tau = raw.map((_, i) => Math.min(raw[0] + per, (upTo[i] + onFrom[i]) / 2))
      // How far in the rim is, along the outline (round a joint its points on the joint's pipes lie farther in): the most
      // within a pipe and a half each way, then that eased over as far. A function of the place alone, so points at one
      // place land together and the ring can't fold back on itself. The first ring lies that far plus a pipe radius in,
      // the next a parallel curve beyond them all.
      const span = 1.5 * band, close = (i: number, j: number) => Math.abs(wrap(tau[i] - tau[j])) <= span
      const most0 = tau.map((_, i) => Math.max(...near.filter((_, j) => close(i, j)).map(x => x.a)))
      const reach = tau.map((_, i) => { const w = most0.filter((_, j) => close(i, j)); return w.reduce((a, b) => a + b, 0) / w.length }), most = Math.max(...reach)
      let prev = rim, at: P2[] = []
      for (const [k, s] of RINGS.entries()) {
        const spot = tau.map((t, i) => { const { q, u } = along(L, dirn * t), w = (k === 0 ? reach[i] : most) + s * r; return [q[0] + w * u[0], q[1] + w * u[1]] as P2 })
        // Points that land together are one: the faces there are triangles.
        const group: number[] = [0]
        for (let i = 1; i < n; i++) group.push(Math.hypot(spot[i][0] - spot[group[i - 1]][0], spot[i][1] - spot[group[i - 1]][1]) < 0.05 * r ? group[i - 1] : i)
        for (let i = n - 1; i > 0 && group[i] !== 0 && Math.hypot(spot[group[i]][0] - spot[0][0], spot[group[i]][1] - spot[0][1]) < 0.05 * r; i--) group[i] = 0
        at = [...new Set(group)].map(i => spot[i])
        if (at.length < 3 || crossesItself(at)) return { fail: 'their outline turns too tightly for the pipe’s blend' }
        const id = new Map([...new Set(group)].map(i => [i, add(lifted(spot[i]))])), next = group.map(g => id.get(g)!)
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, f = [prev[j], prev[i], next[i], next[j]].filter((v, c, a) => v !== a[(c + a.length - 1) % a.length])
          if (f.length >= 3) faces.push(f)
        }
        prev = next
      }
      lasts.push({ ids: [...new Set(prev)], at })
    }
    // The rest: the outer loop's last ring with the holes' as holes, filled (fillFace), triangles turned as the rings'
    // last edges need (each the reverse of the ring's direction).
    const fill = fillFace(lasts[0].at, lasts.slice(1).map(x => x.at))
    const all = [...lasts.flatMap(x => x.ids), ...fill.extra.map(q => add(lifted(q)))], want = -Math.sign(area2(lasts[0].at))
    for (const [a, b, c] of fill.tris) faces.push(want > 0 ? [all[a], all[b], all[c]] : [all[a], all[c], all[b]])
  }
  // Closed: every edge in two faces, once each way.
  const nv = X.length / 3, dir = new Map<number, number>()
  for (const f of faces) for (let k = 0; k < f.length; k++) { const q = f[k] * nv + f[(k + 1) % f.length]; dir.set(q, (dir.get(q) ?? 0) + 1) }
  for (const [q, n] of dir) { const a = Math.floor(q / nv), b = q - a * nv; if (n !== 1 || dir.get(b * nv + a) !== 1) return { fail: 'the plate’s cage doesn’t close' } }
  // Points only the faces taken out used are left out, the rest renumbered.
  const id = new Int32Array(nv).fill(-1), Y: number[] = [], onRim = new Set(rims.flat())
  for (const f of faces) for (const v of f) if (id[v] < 0) { id[v] = Y.length / 3; Y.push(X[3 * v], X[3 * v + 1], X[3 * v + 2]) }
  const own: number[] = []
  for (let v = 0; v < V0; v++) if (id[v] >= 0 && !onRim.has(v)) own.push(id[v])
  return { net: { positions: Float64Array.from(Y), faces: faces.map(f => f.map(v => id[v])) }, dropped: drop.size, rims: rims.length, own: Uint32Array.from(own) }
}
