// Solid faces (1.12): faces painted Solid in the Edit tab become a plate instead of cells, fused with the pipes into one
// closed shell. Gil asked for it on 6 Dec 2026: a solid base, or any faces picked, its thickness typed or matching the
// pipes, fused rather than overlapping.
//
// The cells are made from the other faces only, so the solid patch's outline is a rim they close along, with a ring
// pipe on it. The plate's outer face lies where the pipes' outsides do (a strut radius out from the surface, along the
// faces' outward normals), and it reaches a strut radius past the outline, so a base's bed edge stays sharp and flush
// with the pipes rather than rounded by the ring. Matching the pipes, it is a strut thick, centred on the surface as
// the pipes are.
//
// Rhino joins a plate to MultiPipe's pipes the same way, a BooleanUnion of two solids, which its users find fragile on
// many pipes. Manifold (Apache-2.0, github.com/elalish/manifold) does the union here, exactly, in scaffold/fuse, which
// only the worker loads.
import { FaceGrid, faceNormal } from '../mesh/quality'
import type { Mesh } from '../mesh/types'

// Typed thicknesses, mm: a few layers at least, and far less than a scaffold is tall.
export const SOLID_THICKNESS_RANGE: [number, number] = [0.4, 20]
// A point within this of the lowest point counts as on the bed, mm (as the printable rule takes it).
const BED = 0.5

type V3 = [number, number, number]
export type Piece = { positions: Float32Array; indices: Uint32Array }

/** Which faces of surface lie on the model's solid faces: for each, the model face nearest its centre. */
export function solidOn(model: Mesh, solid: Uint8Array, surface: Mesh): Uint8Array {
  const nf = surface.indices.length / 3, out = new Uint8Array(nf)
  if (!solid.some(s => s)) return out
  if (surface === model) return solid.slice()
  const grid = new FaceGrid(model), P = surface.positions, F = surface.indices
  for (let f = 0; f < nf; f++) {
    const c = [0, 1, 2].map(k => (P[3 * F[3 * f] + k] + P[3 * F[3 * f + 1] + k] + P[3 * F[3 * f + 2] + k]) / 3) as V3
    const hit = grid.nearest(c)
    if (hit.face >= 0 && solid[hit.face]) out[f] = 1
  }
  return out
}

/** The faces kept, as a mesh of their own: points renumbered, CAD faces carried along. */
export function subMesh(m: Mesh, keep: (f: number) => boolean): Mesh {
  const map = new Int32Array(m.positions.length / 3).fill(-1), P: number[] = [], F: number[] = [], cad: number[] = []
  for (let f = 0; f < m.indices.length / 3; f++) {
    if (!keep(f)) continue
    for (let c = 0; c < 3; c++) {
      const v = m.indices[3 * f + c]
      if (map[v] < 0) { map[v] = P.length / 3; P.push(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]) }
      F.push(map[v])
    }
    if (m.cad) cad.push(m.cad[f])
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F), ...(m.cad ? { cad: Int32Array.from(cad) } : {}) }
}

// Each point's normal, the mean of its faces' (the faces turned outward, as a remesh leaves them).
function pointNormals(m: Mesh): Float64Array {
  const N = new Float64Array(m.positions.length)
  for (let f = 0; f < m.indices.length / 3; f++) {
    const n = faceNormal(m, f)
    for (let c = 0; c < 3; c++) { const v = m.indices[3 * f + c]; for (let k = 0; k < 3; k++) N[3 * v + k] += n[k] }
  }
  for (let v = 0; v < N.length / 3; v++) {
    const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1
    for (let k = 0; k < 3; k++) N[3 * v + k] /= l
  }
  return N
}

// A closed piece from points and triangles, turned outward: its signed volume made positive.
function closed(points: number[][], tris: number[]): Piece {
  let vol = 0
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [points[tris[t]], points[tris[t + 1]], points[tris[t + 2]]]
    vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  const out = vol < 0 ? tris.map((_, i) => tris[i - (i % 3) + [0, 2, 1][i % 3]]) : tris
  return { positions: Float32Array.from(points.flat()), indices: Uint32Array.from(out) }
}

// The triangles of a prism over a polygon of k points: bottom 0..k−1, top k..2k−1 (same order).
function prism(k: number): number[] {
  const t: number[] = []
  for (let i = 1; i + 1 < k; i++) t.push(0, i + 1, i, k, k + i, k + i + 1)
  for (let i = 0; i < k; i++) { const j = (i + 1) % k; t.push(i, j, k + j, i, k + j, k + i) }
  return t
}

/** The plate, as closed pieces to unite: the patch thickened from `out` to `out − thick` along each point's normal,
 * strips reaching `extend` past its outline, and wedges filling the outline's outer corners between strips. */
export function platePieces(patch: Mesh, out: number, thick: number, extend: number): Piece[] {
  const P = patch.positions, F = patch.indices, n = P.length / 3, nf = F.length / 3, N = pointNormals(patch)
  const at = (v: number, d: number): V3 => [P[3 * v] + d * N[3 * v], P[3 * v + 1] + d * N[3 * v + 1], P[3 * v + 2] + d * N[3 * v + 2]]
  const outer = (v: number) => at(v, out), inner = (v: number) => at(v, out - thick)
  // The thickened patch: outer faces as the patch's, inner ones reversed, and a side along each open edge.
  const pts: number[][] = [], tris: number[] = []
  for (let v = 0; v < n; v++) pts.push(outer(v))
  for (let v = 0; v < n; v++) pts.push(inner(v))
  const uses = new Map<number, number>(), key = (a: number, b: number) => (a < b ? a * n + b : b * n + a)
  for (let f = 0; f < nf; f++) for (let c = 0; c < 3; c++) { const k = key(F[3 * f + c], F[3 * f + (c + 1) % 3]); uses.set(k, (uses.get(k) ?? 0) + 1) }
  const open: { a: number; b: number; f: number }[] = []
  for (let f = 0; f < nf; f++) {
    const [a, b, c] = [F[3 * f], F[3 * f + 1], F[3 * f + 2]]
    tris.push(a, b, c, n + a, n + c, n + b)
    for (let k = 0; k < 3; k++) {
      const p = F[3 * f + k], q = F[3 * f + (k + 1) % 3]
      if (uses.get(key(p, q)) === 1) { tris.push(q, p, n + p, q, n + p, n + q); open.push({ a: p, b: q, f }) }
    }
  }
  const pieces = [closed(pts, tris)]
  if (!(extend > 0) || !open.length) return pieces
  // Strips: each open edge's side pushed out across the outline (from a little inside it, so they overlap the patch).
  const outward = new Map<number, V3[]>()
  for (const { a, b, f } of open) {
    const fn = faceNormal(patch, f), e = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
    // The patch lies to the left of a→b seen from outside, so outward, away from it, is along e × n.
    const d: V3 = [e[1] * fn[2] - e[2] * fn[1], e[2] * fn[0] - e[0] * fn[2], e[0] * fn[1] - e[1] * fn[0]], l = Math.hypot(...d)
    if (!l) continue
    const u: V3 = [d[0] / l, d[1] / l, d[2] / l]
    for (const v of [a, b]) outward.set(v, [...(outward.get(v) ?? []), u])
    const shift = (p: V3, s: number) => [p[0] + s * u[0], p[1] + s * u[1], p[2] + s * u[2]]
    const s0 = -0.3 * extend, s1 = extend
    const bottom = [shift(inner(a), s0), shift(inner(b), s0), shift(inner(b), s1), shift(inner(a), s1)]
    const top = [shift(outer(a), s0), shift(outer(b), s0), shift(outer(b), s1), shift(outer(a), s1)]
    pieces.push(closed([...bottom, ...top], prism(4)))
  }
  // Wedges at outer corners, where two strips' ends leave a gap.
  for (const [v, us] of outward) {
    if (us.length !== 2) continue
    const [u1, u2] = us, c = [u1[1] * u2[2] - u1[2] * u2[1], u1[2] * u2[0] - u1[0] * u2[2], u1[0] * u2[1] - u1[1] * u2[0]]
    const m = [u1[0] + u2[0], u1[1] + u2[1], u1[2] + u2[2]], ml = Math.hypot(...m)
    if (Math.hypot(...c) < 1e-3 || ml < 1e-3) continue
    const tip = (p: V3, u: V3) => [p[0] + extend * u[0], p[1] + extend * u[1], p[2] + extend * u[2]]
    // Its apex a little inside the outline, so it overlaps the patch and both strips: a wedge that only touched them
    // along their faces stayed a sliver of its own (33 of 66 on a cup's floor, 9 pieces).
    const apex = (p: V3) => [p[0] - (0.3 * extend * m[0]) / ml, p[1] - (0.3 * extend * m[1]) / ml, p[2] - (0.3 * extend * m[2]) / ml]
    const bottom = [apex(inner(v)), tip(inner(v), u1), tip(inner(v), u2)], top = [apex(outer(v)), tip(outer(v), u1), tip(outer(v), u2)]
    pieces.push(closed([...bottom, ...top], prism(3)))
  }
  return pieces
}

/** The plane a base lies on, or null: the plate's lowest outer point when the patch has faces facing down at the
 * surface's lowest point, the bed. Below it everything is cut away, so the scaffold stands flat on the plate. */
export function bedOfPlate(patch: Mesh, surface: Mesh, out: number): number | null {
  let low = Infinity
  for (let v = 2; v < surface.positions.length; v += 3) low = Math.min(low, surface.positions[v])
  const P = patch.positions, F = patch.indices
  let on = false
  for (let f = 0; f < F.length / 3 && !on; f++) {
    const z = (P[3 * F[3 * f] + 2] + P[3 * F[3 * f + 1] + 2] + P[3 * F[3 * f + 2] + 2]) / 3
    if (faceNormal(patch, f)[2] < -0.99 && z <= low + BED) on = true
  }
  if (!on) return null
  const N = pointNormals(patch)
  let bed = Infinity
  for (let v = 0; v < P.length / 3; v++) bed = Math.min(bed, P[3 * v + 2] + out * N[3 * v + 2])
  return bed
}
