// Stretched triangles along one fixed direction. Squeeze the model along the direction d by the stretch k, remesh it
// evenly, and stretch the result back. The squeeze is linear, so this is exactly an even remesh in one constant metric:
// on faces d runs along, triangles come back k times longer along d than across; on faces facing d they stay even, and
// slanted faces get between. A direction that turns across the surface, such as a helix, can't be done this way.
//
// Squeezing changes the angles between faces, so sharp edges, their kinks and rim corners are found on the model before
// it is squeezed and handed to the engine.
import { edgeUse } from './meshCheck'
import { faceNormal } from './quality'
import type { Mesh } from './types'

export type Axis = 'x' | 'y' | 'z'
// The direction is an axis, or an angle in degrees: from X toward Y about Z, from Y toward Z about X, from Z toward X
// about Y, so each axis's angle turns it toward the next one.
// twist (1.14, look only): along Z only, not turned, with Aligned rows and Graded off; the cells lean that many degrees
// round Z on the model's widest wall, less on narrower ones (mesh/twist.ts). 0 or missing: none.
export type Stretch = { axis: Axis; angle: number; ratio: number; twist?: number }

export const STRETCH_RANGE: [number, number] = [1, 6]

export function stretchDirection(s: Pick<Stretch, 'axis' | 'angle'>): [number, number, number] {
  const a = s.angle * Math.PI / 180, c = Math.cos(a), n = Math.sin(a)
  if (s.axis === 'x') return [c, n, 0]
  if (s.axis === 'y') return [0, c, n]
  return [n, 0, c]
}

// Moves each point along d by (scale − 1) times its distance along d: scale 1/k squeezes, k stretches back.
export function scaleAlong(positions: Float64Array, d: [number, number, number], scale: number): Float64Array {
  const out = new Float64Array(positions.length), t = scale - 1
  for (let i = 0; i < positions.length; i += 3) {
    const along = positions[i] * d[0] + positions[i + 1] * d[1] + positions[i + 2] * d[2]
    out[i] = positions[i] + t * along * d[0]
    out[i + 1] = positions[i + 1] + t * along * d[1]
    out[i + 2] = positions[i + 2] + t * along * d[2]
  }
  return out
}

// Sharp edges as pairs of point indices: where two faces meet at more than the angle (null: none), or, with cad, where
// two different CAD faces meet. Faces with no area have no direction, so they make no sharp edge.
export function sharpEdgePairs(m: Mesh, angle: number | null, cad: Int32Array | null): Uint32Array {
  const n = m.positions.length / 3, cos = angle === null ? -Infinity : Math.cos(angle * Math.PI / 180), out: number[] = []
  const normals = Array.from({ length: m.indices.length / 3 }, (_, f) => faceNormal(m, f))
  for (const [key, list] of edgeUse(m.indices, n).faces) {
    if (list.length !== 2) continue
    const [f, g] = list, a = normals[f], b = normals[g]
    const flat = !(a[0] || a[1] || a[2]) || !(b[0] || b[1] || b[2])
    const sharp = !flat && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < cos
    const border = cad !== null && cad[f] >= 0 && cad[g] >= 0 && cad[f] !== cad[g]
    if (sharp || border) out.push(Math.floor(key / n), key % n)
  }
  return Uint32Array.from(out)
}

// Points inside a sharp line (two sharp edges) where it turns by more than the angle: kinks, locked by the engine as
// it locks those it finds itself. Points where one or three or more sharp edges meet the engine locks anyway.
export function kinkPoints(m: Mesh, pairs: Uint32Array, angle: number): number[] {
  const P = m.positions, n = P.length / 3, cos = Math.cos(angle * Math.PI / 180)
  const ends: number[][] = Array.from({ length: n }, () => [])
  for (let k = 0; k < pairs.length; k += 2) { ends[pairs[k]].push(pairs[k + 1]); ends[pairs[k + 1]].push(pairs[k]) }
  const out: number[] = []
  for (let v = 0; v < n; v++) {
    if (ends[v].length !== 2) continue
    const [a, b] = ends[v]
    const u = [0, 1, 2].map(i => P[3 * a + i] - P[3 * v + i]), w = [0, 1, 2].map(i => P[3 * b + i] - P[3 * v + i])
    const lu = Math.hypot(u[0], u[1], u[2]), lw = Math.hypot(w[0], w[1], w[2])
    if (!lu || !lw) continue
    // A straight line has its two directions opposite (−1); a kink turns it away from that.
    if (-(u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (lu * lw) < cos) out.push(v)
  }
  return out
}

// The surface area once squeezed, for the estimate: a stretched remesh is even on the squeezed model.
export function squeezedArea(m: Mesh, s: Stretch): number {
  const P = scaleAlong(m.positions, stretchDirection(s), 1 / s.ratio), F = m.indices
  let area = 0
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
  }
  return area
}

// The axis each axis's angle turns toward, for labels.
export const TURNS_TOWARD: Record<Axis, Axis> = { x: 'y', y: 'z', z: 'x' }
