// Editing the model before it is remeshed: selecting faces and deleting them, or marking them to keep as they are.
// Selections are one byte per face. Every operation returns new arrays, so the worker can keep an undo history.
import { compact, splitNonManifoldPoints } from './clean'
import { edgeUse } from './meshCheck'
import { faceNormal } from './quality'
import { edgeKey, type Mesh } from './types'

export const FLAT_DEG = 1

// For each face, the faces it shares an edge with (only across edges shared by exactly two faces).
export function faceNeighbours(m: Mesh): number[][] {
  const n = m.positions.length / 3, nf = m.indices.length / 3
  const out: number[][] = Array.from({ length: nf }, () => [])
  for (const list of edgeUse(m.indices, n).faces.values()) if (list.length === 2) { out[list[0]].push(list[1]); out[list[1]].push(list[0]) }
  return out
}

export function faceArea(m: Mesh, f: number) {
  const P = m.positions, F = m.indices
  const a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2]
  const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
  const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
}

export function centroid(m: Mesh, f: number): [number, number, number] {
  const P = m.positions, F = m.indices
  return [0, 1, 2].map(k => (P[3 * F[3 * f] + k] + P[3 * F[3 * f + 1] + k] + P[3 * F[3 * f + 2] + k]) / 3) as [number, number, number]
}

// Brush: faces with a corner or centre within the radius of the point.
export function brush(m: Mesh, sel: Uint8Array, point: [number, number, number], radius: number, add: boolean): Uint8Array {
  const out = sel.slice(), P = m.positions, F = m.indices, r2 = radius * radius
  const near = (v: number) => (P[3 * v] - point[0]) ** 2 + (P[3 * v + 1] - point[1]) ** 2 + (P[3 * v + 2] - point[2]) ** 2 <= r2
  for (let f = 0; f < F.length / 3; f++) {
    const c = centroid(m, f)
    if (near(F[3 * f]) || near(F[3 * f + 1]) || near(F[3 * f + 2]) || (c[0] - point[0]) ** 2 + (c[1] - point[1]) ** 2 + (c[2] - point[2]) ** 2 <= r2) out[f] = add ? 1 : 0
  }
  return out
}

// Flat area: from a face, grow across edges to faces that bend less than the angle from it and from the first face.
export function flatArea(m: Mesh, seed: number, nb = faceNeighbours(m), angle = FLAT_DEG): number[] {
  const cos = Math.cos(angle * Math.PI / 180), n0 = faceNormal(m, seed)
  const seen = new Uint8Array(m.indices.length / 3), out = [seed], stack = [seed]
  seen[seed] = 1
  while (stack.length) {
    const f = stack.pop()!, nf = faceNormal(m, f)
    for (const g of nb[f]) {
      if (seen[g]) continue
      const ng = faceNormal(m, g)
      if (ng[0] * nf[0] + ng[1] * nf[1] + ng[2] * nf[2] < cos || ng[0] * n0[0] + ng[1] * n0[1] + ng[2] * n0[2] < cos) continue
      seen[g] = 1; out.push(g); stack.push(g)
    }
  }
  return out
}

export function grow(m: Mesh, sel: Uint8Array, nb = faceNeighbours(m)): Uint8Array {
  const out = sel.slice()
  sel.forEach((s, f) => { if (s) for (const g of nb[f]) out[g] = 1 })
  return out
}

export function shrink(m: Mesh, sel: Uint8Array, nb = faceNeighbours(m)): Uint8Array {
  const out = sel.slice()
  sel.forEach((s, f) => { if (s && (nb[f].length < 3 || nb[f].some(g => !sel[g]))) out[f] = 0 })
  return out
}

export const invert = (sel: Uint8Array) => sel.map(s => (s ? 0 : 1))

// Open the top: the highest flat area facing up (Z up), as Gil's flower pot's top ring.
export function topFlatArea(m: Mesh, nb = faceNeighbours(m)): number[] | null {
  const nf = m.indices.length / 3, done = new Uint8Array(nf)
  let best: number[] | null = null, bestZ = -Infinity
  for (let f = 0; f < nf; f++) {
    if (done[f]) continue
    const n = faceNormal(m, f)
    if (n[2] < 0.999) { done[f] = 1; continue }
    const region = flatArea(m, f, nb)
    let area = 0, z = 0
    for (const g of region) { done[g] = 1; const a = faceArea(m, g); area += a; z += a * centroid(m, g)[2] }
    if (area > 0 && z / area > bestZ) { bestZ = z / area; best = region }
  }
  return best
}

// Delete the selected faces. Points no longer used go, and points left pinched get their own copies. Kept marks
// and CAD face numbers follow their faces.
export function deleteFaces(m: Mesh, sel: Uint8Array, keep: Uint8Array): { mesh: Mesh; keep: Uint8Array; deleted: number } {
  const F: number[] = [], K: number[] = [], C: number[] = []
  let deleted = 0
  for (let f = 0; f < m.indices.length / 3; f++) {
    if (sel[f]) { deleted++; continue }
    F.push(m.indices[3 * f], m.indices[3 * f + 1], m.indices[3 * f + 2]); K.push(keep[f])
    if (m.cad) C.push(m.cad[f])
  }
  // Both steps keep the order of the faces, so the CAD face numbers still line up.
  const mesh = splitNonManifoldPoints(compact({ positions: m.positions, indices: Uint32Array.from(F) })).mesh
  if (m.cad) mesh.cad = Int32Array.from(C)
  return { mesh, keep: Uint8Array.from(K), deleted }
}

// The points of kept faces, as the remesh's lock mask.
export function keptPoints(m: Mesh, keep: Uint8Array): Uint8Array | null {
  if (!keep.some(k => k)) return null
  const out = new Uint8Array(m.positions.length / 3)
  keep.forEach((k, f) => { if (k) for (let c = 0; c < 3; c++) out[m.indices[3 * f + c]] = 1 })
  return out
}

export function selectionArea(m: Mesh, sel: Uint8Array) {
  let a = 0
  sel.forEach((s, f) => { if (s) a += faceArea(m, f) })
  return a
}

// Rims are the open edges; used by tests to count the rims a delete makes.
export function openEdgeCount(m: Mesh) {
  const n = m.positions.length / 3, count = new Map<number, number>()
  for (let f = 0; f < m.indices.length; f += 3) for (let k = 0; k < 3; k++) {
    const key = edgeKey(m.indices[f + k], m.indices[f + (k + 1) % 3], n)
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  let open = 0
  for (const c of count.values()) if (c === 1) open++
  return open
}

// Whether the two faces on edge a–b lie back to back on the same three points, a flat pair that encloses nothing. Split
// there, the new point would join their third point by two edges, which the engine refuses, so such edges stay whole
// here as in the engine (1.14.3).
function backToBack(F: number[], list: number[], a: number, b: number) {
  const third = (f: number) => F[3 * f] + F[3 * f + 1] + F[3 * f + 2] - a - b
  return list.length === 2 && third(list[0]) === third(list[1])
}

// Keep as it is, on CAD faces with long edges: before the remesh, every edge longer than the size that touches a kept
// face's point is split at its midpoint, the model's longest edges first (not a strict longest-edge bisection of each
// triangle), and so are the faces on both sides of it, until none is longer. (The engine locks every edge with a kept
// point, so a long one would stay long.) Edges of needles, with
// a corner under NEEDLE_DEG on either side, are left alone. The kept
// surface stays exactly where it was (each new point lies on the edge it splits), only its triangles get smaller, and
// the remesh then meets short kept edges beside it instead of long ones it can't follow. New faces inherit their
// parent's keep mark and CAD face. The splits stop at maxSplits.
// Faces with a corner sharper than this are left unsplit.
export const NEEDLE_DEG = 10

export function splitKeptEdges(m: Mesh, keep: Uint8Array, size: number, maxSplits = 1_000_000): { mesh: Mesh; keep: Uint8Array; splits: number } {
  if (!keep.some(k => k) || !(size > 0)) return { mesh: m, keep, splits: 0 }
  const P = Array.from(m.positions), F = Array.from(m.indices), K = Array.from(keep), C = m.cad ? Array.from(m.cad) : null
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`)
  const faces = new Map<string, number[]>()
  const link = (f: number) => { for (let k = 0; k < 3; k++) { const e = key(F[3 * f + k], F[3 * f + (k + 1) % 3]); const l = faces.get(e); if (l) l.push(f); else faces.set(e, [f]) } }
  const unlink = (f: number) => { for (let k = 0; k < 3; k++) { const e = key(F[3 * f + k], F[3 * f + (k + 1) % 3]); const l = faces.get(e)!; l.splice(l.indexOf(f), 1); if (!l.length) faces.delete(e) } }
  for (let f = 0; f < F.length / 3; f++) link(f)
  const length = (a: number, b: number) => Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
  const smallestAngle = (f: number) => {
    const [a, b, c] = [F[3 * f], F[3 * f + 1], F[3 * f + 2]], la = length(b, c), lb = length(c, a), lc = length(a, b)
    const cos = (x: number, y: number, z: number) => Math.max(-1, Math.min(1, (x * x + y * y - z * z) / (2 * x * y || 1)))
    return Math.min(Math.acos(cos(lb, lc, la)), Math.acos(cos(la, lc, lb)), Math.acos(cos(la, lb, lc))) * 180 / Math.PI
  }
  let splits = 0
  for (let pass = 0; pass < 64 && splits < maxSplits; pass++) {
    // Points of kept faces. The engine locks every edge that touches one, so those edges are split too.
    const kept = new Uint8Array(P.length / 3)
    for (let f = 0; f < F.length / 3; f++) if (K[f]) for (let k = 0; k < 3; k++) kept[F[3 * f + k]] = 1
    const long: [number, number, number][] = []
    for (const [e, list] of faces) {
      if (list.length > 2) continue
      const [x, y] = e.split(',').map(Number)
      if (!kept[x] && !kept[y]) continue
      // A CAD needle split along its length only makes more needles, so a needle's edges stay as they are, kept or not.
      if (list.some(f => smallestAngle(f) < NEEDLE_DEG)) continue
      if (backToBack(F, list, x, y)) continue
      const l = length(x, y)
      if (l > size) long.push([l, x, y])
    }
    if (!long.length) break
    long.sort((x, y) => y[0] - x[0])
    for (const [, a, b] of long) {
      const list = faces.get(key(a, b))
      if (!list || list.length > 2 || splits >= maxSplits) continue
      const mid = P.length / 3
      P.push((P[3 * a] + P[3 * b]) / 2, (P[3 * a + 1] + P[3 * b + 1]) / 2, (P[3 * a + 2] + P[3 * b + 2]) / 2)
      for (const f of [...list]) {
        // The face's corners in order, starting with the edge's first corner: u, v on the edge, w opposite.
        let k = 0
        while (!((F[3 * f + k] === a && F[3 * f + (k + 1) % 3] === b) || (F[3 * f + k] === b && F[3 * f + (k + 1) % 3] === a))) k++
        const u = F[3 * f + k], v = F[3 * f + (k + 1) % 3], w = F[3 * f + (k + 2) % 3]
        unlink(f)
        F[3 * f] = u; F[3 * f + 1] = mid; F[3 * f + 2] = w
        const g = F.length / 3
        F.push(mid, v, w); K.push(K[f]); if (C) C.push(C[f])
        link(f); link(g)
      }
      splits++
    }
  }
  const mesh: Mesh = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
  if (C) mesh.cad = Int32Array.from(C)
  return { mesh, keep: Uint8Array.from(K), splits }
}

// Split long triangles first: every edge longer than k times the size is split at its midpoint, the model's longest
// edges first, with the faces on both sides. The surface doesn't move (each new point lies on the edge it splits). A
// split is skipped where the midpoint would land within a fifth of the size of a face's far corner (a cap), which would
// make an edge too short to remesh, or where a face has almost no height across the edge; such edges stay long. CAD exports of revolved shapes come as long vertical
// slivers; below a few millimetres pmp's splitting runs away on them (Gil's flower pot, 105 mm slivers, below 4 mm),
// and these splits stop that. Off by default: on the compost box, with its many small CAD faces, it made more
// triangles cross. New faces inherit their parent's keep mark and CAD face.
export const LONG_SPLIT = 4
// Only near some lines (1.8, Finer at rims): each point's distance from them along the surface, mm (Infinity where none
// leads), and how far out to split. An edge is split only if a face beside it has a corner within that, plus the
// face's longest edge (a point anywhere on the face can be that much nearer than its corners), and neither face is
// kept. A new point is taken as near as it can be: as the farther end of its edge, less half the edge (a distance
// changes no faster than the way along), so the splits never stop short. The list grows with the points.
export type SplitNear = { dist: number[]; within: number }
export function splitLongEdges(m: Mesh, keep: Uint8Array, size: number, k = LONG_SPLIT, maxSplits = 1_000_000, near?: SplitNear): { mesh: Mesh; keep: Uint8Array; splits: number } {
  if (!(size > 0)) return { mesh: m, keep, splits: 0 }
  const P = Array.from(m.positions), F = Array.from(m.indices), K = Array.from(keep), C = m.cad ? Array.from(m.cad) : null
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`)
  const faces = new Map<string, number[]>()
  const link = (f: number) => { for (let q = 0; q < 3; q++) { const e = key(F[3 * f + q], F[3 * f + (q + 1) % 3]); const l = faces.get(e); if (l) l.push(f); else faces.set(e, [f]) } }
  const unlink = (f: number) => { for (let q = 0; q < 3; q++) { const e = key(F[3 * f + q], F[3 * f + (q + 1) % 3]); const l = faces.get(e)!; l.splice(l.indexOf(f), 1); if (!l.length) faces.delete(e) } }
  for (let f = 0; f < F.length / 3; f++) link(f)
  const dist = (a: number, x: number, y: number, z: number) => Math.hypot(P[3 * a] - x, P[3 * a + 1] - y, P[3 * a + 2] - z)
  const wanted = (list: number[]) => !near || (list.every(f => !K[f]) && list.some(f => {
    let corner = Infinity, longest = 0
    for (let q = 0; q < 3; q++) {
      const u = F[3 * f + q], v = F[3 * f + (q + 1) % 3]
      corner = Math.min(corner, near.dist[u]); longest = Math.max(longest, dist(u, P[3 * v], P[3 * v + 1], P[3 * v + 2]))
    }
    return corner <= near.within + longest
  }))
  let splits = 0
  for (let pass = 0; pass < 64 && splits < maxSplits; pass++) {
    const long: [number, number, number][] = []
    for (const [e, list] of faces) {
      if (list.length > 2) continue
      const [a, b] = e.split(',').map(Number), l = dist(a, P[3 * b], P[3 * b + 1], P[3 * b + 2])
      if (l > k * size && wanted(list)) long.push([l, a, b])
    }
    if (!long.length) break
    long.sort((x, y) => y[0] - x[0])
    let did = 0
    for (const [, a, b] of long) {
      const list = faces.get(key(a, b))
      if (!list || list.length > 2 || splits >= maxSplits) continue
      const mx = (P[3 * a] + P[3 * b]) / 2, my = (P[3 * a + 1] + P[3 * b + 1]) / 2, mz = (P[3 * a + 2] + P[3 * b + 2]) / 2
      const far = list.map(f => [0, 1, 2].map(q => F[3 * f + q]).find(v => v !== a && v !== b)!)
      if (backToBack(F, list, a, b)) continue
      if (far.some(v => dist(v, mx, my, mz) < 0.2 * size)) continue
      // Nor through a face with almost no height across this edge (a CAD face of zero area): each split would only
      // add more of them.
      const lab = dist(a, P[3 * b], P[3 * b + 1], P[3 * b + 2])
      const height = (v: number) => {
        const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2]
        const wx = P[3 * v] - P[3 * a], wy = P[3 * v + 1] - P[3 * a + 1], wz = P[3 * v + 2] - P[3 * a + 2]
        return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / (lab || 1)
      }
      if (far.some(v => height(v) < 0.05 * size)) continue
      const mid = P.length / 3
      P.push(mx, my, mz)
      if (near) near.dist[mid] = Math.max(0, Math.max(near.dist[a], near.dist[b]) - lab / 2)
      for (const f of [...list]) {
        let q = 0
        while (!((F[3 * f + q] === a && F[3 * f + (q + 1) % 3] === b) || (F[3 * f + q] === b && F[3 * f + (q + 1) % 3] === a))) q++
        const u = F[3 * f + q], v = F[3 * f + (q + 1) % 3], w = F[3 * f + (q + 2) % 3]
        unlink(f)
        F[3 * f] = u; F[3 * f + 1] = mid; F[3 * f + 2] = w
        const g = F.length / 3
        F.push(mid, v, w); K.push(K[f]); if (C) C.push(C[f])
        link(f); link(g)
      }
      splits++; did++
    }
    if (!did) break
  }
  const mesh: Mesh = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
  if (C) mesh.cad = Int32Array.from(C)
  return { mesh, keep: Uint8Array.from(K), splits }
}
