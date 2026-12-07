// Shapes made in code, for the built-in sample and the tests. cadCup is tessellated the way CAD tools export: the
// bottom a fan from its centre, and each wall one band of long thin triangles from bottom to top, so most triangles are
// thin, as in Gil's vase base export (49 % thin).
import type { Mesh } from './types'

// taper: how much wider the top is than the bottom, in mm of radius, as on a flower pot.
export function cadCup({ radius = 30, height = 60, wall = 0, segments = 64, taper = 0 }: { radius?: number; height?: number; wall?: number; segments?: number; taper?: number }): Mesh {
  const P: number[] = [], F: number[] = []
  const ring = (r: number, z: number) => {
    const start = P.length / 3
    for (let i = 0; i < segments; i++) {
      const t = (2 * Math.PI * i) / segments
      P.push(r * Math.cos(t), r * Math.sin(t), z)
    }
    return start
  }
  const point = (x: number, y: number, z: number) => { P.push(x, y, z); return P.length / 3 - 1 }
  // A band between two rings; flip turns its faces the other way.
  const band = (lo: number, hi: number, flip: boolean) => {
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments, a = lo + i, b = lo + j, c = hi + j, d = hi + i
      if (flip) F.push(a, c, b, a, d, c); else F.push(a, b, c, a, c, d)
    }
  }
  const fan = (centre: number, r: number, flip: boolean) => {
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      if (flip) F.push(centre, r + i, r + j); else F.push(centre, r + j, r + i)
    }
  }
  const outBottom = ring(radius, 0), outTop = ring(radius + taper, height)
  band(outBottom, outTop, false)
  fan(point(0, 0, 0), outBottom, false)
  if (wall > 0) {
    const r2 = radius - wall
    const inBottom = ring(r2 + taper * wall / height, wall), inTop = ring(r2 + taper, height)
    band(inBottom, inTop, true)
    fan(point(0, 0, wall), inBottom, true)
    band(inTop, outTop, true)  // the top ring joins the two walls, so the cup is a closed solid
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}

// A flat open square sheet on a grid, w mm across with cells mm-wide cells: its rim has four 90° corners.
export function openSquareSheet(w = 40, cells = 20): Mesh {
  const P: number[] = [], F: number[] = []
  for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) P.push((w * i) / cells, (w * j) / cells, 0)
  const id = (i: number, j: number) => j * (cells + 1) + i
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) F.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1))
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}

// The built-in sample: an open cup 90 mm wide, flaring toward the rim like Gil's vase base, exported CAD-style.
export function sampleVase(): Mesh {
  const segments = 72, P: number[] = [], F: number[] = []
  const profile: [number, number][] = []
  for (let k = 0; k <= 8; k++) {
    const z = 40 + (50 * k) / 8, t = k / 8
    profile.push([30 + 15 * t * t, z])
  }
  const rings = [[30, 0] as [number, number], ...profile].map(([r, z]) => {
    const start = P.length / 3
    for (let i = 0; i < segments; i++) { const a = (2 * Math.PI * i) / segments; P.push(r * Math.cos(a), r * Math.sin(a), z) }
    return start
  })
  for (let b = 0; b + 1 < rings.length; b++) for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments, lo = rings[b], hi = rings[b + 1]
    F.push(lo + i, lo + j, hi + j, lo + i, hi + j, hi + i)
  }
  P.push(0, 0, 0)
  const c = P.length / 3 - 1
  for (let i = 0; i < segments; i++) F.push(c, rings[0] + (i + 1) % segments, rings[0] + i)
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}

// A closed solid of revolution exported CAD-style: each segment of the (radius, height) profile becomes one band of
// long thin triangles, and the profile's ends close with fans. Used for a pot with a stepped saucer under it.
export function cadRevolve(profile: [number, number][], segments = 96): Mesh {
  const P: number[] = [], F: number[] = []
  const rings = profile.map(([r, z]) => {
    const start = P.length / 3
    for (let i = 0; i < segments; i++) { const a = (2 * Math.PI * i) / segments; P.push(r * Math.cos(a), r * Math.sin(a), z) }
    return start
  })
  for (let b = 0; b + 1 < rings.length; b++) for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments, lo = rings[b], hi = rings[b + 1]
    F.push(lo + i, lo + j, hi + j, lo + i, hi + j, hi + i)
  }
  const cap = (ring: number, z: number, flip: boolean) => {
    P.push(0, 0, z); const c = P.length / 3 - 1
    for (let i = 0; i < segments; i++) { const j = (i + 1) % segments; if (flip) F.push(c, ring + i, ring + j); else F.push(c, ring + j, ring + i) }
  }
  cap(rings[0], profile[0][1], false)
  cap(rings[rings.length - 1], profile[profile.length - 1][1], true)
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}

// A pot like Gil's 2026SpringPot: a 1.2 mm wall rising from a saucer with 1-2 mm steps, open at the top.
export const STEPPED_POT: [number, number][] = [
  [17.5, 1.2], [40, 1.2], [42, 0], [57.5, 0], [57.5, 8.4], [56.3, 8.4], [56.3, 2.2], [52.5, 2.2], [52.5, 3.4], [50, 3.4], [55, 110],
  [53.8, 110], [48.8, 4.6], [17.5, 4.6]]

// An open square box, w mm across and h tall, exported CAD-style: each flat face two triangles (so its walls are two
// long triangles each), with CAD face numbers: the floor 0, the walls 1 to 4.
export function cadBox(w = 80, h = 110): Mesh {
  const a = w / 2
  const P = [-a, -a, 0, a, -a, 0, a, a, 0, -a, a, 0, -a, -a, h, a, -a, h, a, a, h, -a, a, h]
  const F = [0, 2, 1, 0, 3, 2]
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; F.push(i, j, j + 4, i, j + 4, i + 4) }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F), cad: Int32Array.from([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]) }
}
