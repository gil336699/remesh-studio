// CAD faces, for meshes read from STEP: carrying their numbers through Clean, picking a whole CAD face, finding the
// borders between them, and describing a CAD face by its shape so a recipe can find it again in a changed file.
import { clean } from './clean'
import { centroid, faceArea } from './edit'
import { FaceGrid, faceNormal } from './quality'
import type { Mesh } from './types'

type V3 = [number, number, number]

// Clean, then give each cleaned triangle the CAD face of the original triangle under its centre. Closing gaps
// splits and drops triangles, so their order changes, but every piece lies inside the triangle it came from.
export function cleanWithCad(input: Mesh, gap: number) {
  const out = clean(input, gap)
  if (input.cad) out.mesh.cad = carryCad(input, out.mesh)
  return out
}

export function carryCad(from: Mesh, to: Mesh): Int32Array {
  const grid = new FaceGrid(from), nf = to.indices.length / 3, cad = new Int32Array(nf)
  for (let f = 0; f < nf; f++) { const hit = grid.nearest(centroid(to, f)); cad[f] = hit.face >= 0 ? from.cad![hit.face] : -1 }
  return cad
}

export const cadFaceCount = (m: Mesh) => (m.cad ? new Set(m.cad).size - (m.cad.includes(-1) ? 1 : 0) : 0)

export function trianglesOf(m: Mesh, id: number): number[] {
  const out: number[] = []
  if (m.cad) m.cad.forEach((c, f) => { if (c === id) out.push(f) })
  return out
}

// A CAD face by its shape: the area-weighted centre and normal, its area, and whether it is flat (every triangle
// within 1° of the mean normal).
export type CadShape = { centre: V3; normal: V3; area: number; flat: boolean }

export function cadShape(m: Mesh, id: number): CadShape | null {
  const faces = trianglesOf(m, id)
  if (!faces.length) return null
  let area = 0
  const c: V3 = [0, 0, 0], n: V3 = [0, 0, 0]
  for (const f of faces) {
    const a = faceArea(m, f), p = centroid(m, f), q = faceNormal(m, f)
    area += a
    for (let k = 0; k < 3; k++) { c[k] += a * p[k]; n[k] += a * q[k] }
  }
  const len = Math.hypot(n[0], n[1], n[2]) || 1
  const normal: V3 = [n[0] / len, n[1] / len, n[2] / len]
  const cos = Math.cos(Math.PI / 180)
  const flat = faces.every(f => { const q = faceNormal(m, f); return q[0] * normal[0] + q[1] * normal[1] + q[2] * normal[2] >= cos })
  return { centre: [c[0] / area, c[1] / area, c[2] / area], normal, area, flat }
}

// The CAD face in this mesh that best matches a shape: its centre within 2 % of the model's size and its area within
// 5 %, and a flat face turned the same way (within 5°). CAD tools may number faces differently after an edit, so a
// face is found by its shape, not by its number. −1 when none matches.
export function findCadFace(m: Mesh, want: CadShape): number {
  if (!m.cad) return -1
  const P = m.positions
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]) }
  const size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  let best = -1, bestScore = Infinity
  for (const id of new Set(m.cad)) {
    if (id < 0) continue
    const s = cadShape(m, id)!
    const d = Math.hypot(s.centre[0] - want.centre[0], s.centre[1] - want.centre[1], s.centre[2] - want.centre[2])
    const da = Math.abs(s.area - want.area) / want.area
    if (d > 0.02 * size || da > 0.05 || s.flat !== want.flat) continue
    if (want.flat && s.normal[0] * want.normal[0] + s.normal[1] * want.normal[1] + s.normal[2] * want.normal[2] < Math.cos(5 * Math.PI / 180)) continue
    const score = d / size + da
    if (score < bestScore) { bestScore = score; best = id }
  }
  return best
}
