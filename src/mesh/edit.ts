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
