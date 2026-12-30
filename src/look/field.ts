// Looking (1.15, an experiment): where a person looked at the model, and the triangle sizes that follow from it. The
// app can't see eyes: a ring stands for the look, at the pointer or in the middle of the view. Each place it rests on
// becomes a spot, with how wide the ring was on the surface and for how long it stayed. Pure functions, no page.
import type { Mesh } from '../mesh/types'

// x, y, z and r in the model's mm; s in seconds.
export type Spot = { x: number; y: number; z: number; r: number; s: number }
export const MOST_SPOTS = 240
// Where nobody looked, triangles are this many times as large as where the look stayed longest.
export const LOOK_RANGE = 3

/** Where a ray meets the mesh first: the point and how far along the ray (its direction at length 1), or null. */
export function castRay(m: { positions: ArrayLike<number>; indices: ArrayLike<number> }, o: number[], d: number[]): { point: [number, number, number]; t: number } | null {
  const P = m.positions, F = m.indices
  let best = Infinity
  for (let i = 0; i < F.length; i += 3) {
    const a = 3 * F[i], b = 3 * F[i + 1], c = 3 * F[i + 2]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
    const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx, det = ux * px + uy * py + uz * pz
    if (det === 0) continue
    const tx = o[0] - P[a], ty = o[1] - P[a + 1], tz = o[2] - P[a + 2], u = (tx * px + ty * py + tz * pz) / det
    if (u < 0 || u > 1) continue
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < 0 || u + v > 1) continue
    const t = (vx * qx + vy * qy + vz * qz) / det
    if (t > 0 && t < best) best = t
  }
  return best < Infinity ? { point: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], t: best } : null
}

/** Adds a moment of looking: to a spot already there, of about the same width, or as a new one. */
export function addLook(spots: Spot[], at: Spot): void {
  let near: Spot | null = null, least = Infinity
  for (const p of spots) {
    const d = Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) / Math.min(p.r, at.r) + Math.abs(Math.log(p.r / at.r))
    if (d < least) { least = d; near = p }
  }
  if (near && (least < 0.5 || spots.length >= MOST_SPOTS)) near.s += at.s
  else spots.push({ ...at })
}

// How much each point was looked at, 0 to 1: every spot fades out with the distance from it (to 37 % at its radius),
// the longest-looked-at place is 1, and the rest rise quickly toward it, so a second glance counts too.
function looks(spots: Spot[]) {
  const sum = (x: number, y: number, z: number) => {
    let s = 0
    for (const p of spots) { const q = ((x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2) / (p.r * p.r); if (q < 16) s += p.s * Math.exp(-q) }
    return s
  }
  let most = 0
  for (const p of spots) most = Math.max(most, sum(p.x, p.y, p.z))
  const k = 3, full = 1 - Math.exp(-k)
  return (x: number, y: number, z: number) => (most > 0 ? Math.min(1, (1 - Math.exp((-k * sum(x, y, z)) / most)) / full) : 0)
}

/** The size factor per point for the engine: smallest / largest where the look stayed longest, 1 where it never was. */
export function lookFactors(m: Mesh, spots: Spot[], smallest: number, largest: number): Float64Array {
  const P = m.positions, n = P.length / 3, w = looks(spots), lo = Math.min(1, smallest / largest)
  return Float64Array.from({ length: n }, (_, i) => lo ** w(P[3 * i], P[3 * i + 1], P[3 * i + 2]))
}

/** Each point's distance to where the looking reaches (two radii from a spot), mm: long triangles are split within it. */
export const lookDistance = (m: Mesh, spots: Spot[]): number[] => Array.from({ length: m.positions.length / 3 }, (_, i) => {
  let d = Infinity
  for (const p of spots) d = Math.min(d, Math.hypot(m.positions[3 * i] - p.x, m.positions[3 * i + 1] - p.y, m.positions[3 * i + 2] - p.z) - 2 * p.r)
  return Math.max(0, d)
})

/** The even size a remesh by looking came from, worked back from its largest size. */
export const evenSizeOf = (m: Mesh, spots: Spot[], largest: number) => largest / sameBudget(m, spots, 1)

/** The largest size that spends as many triangles as an even remesh at size: a patch of surface takes 1/size² of them, so
 * the largest is size × √(mean of 1/factor²), the mean over the surface, from points spread evenly over it. */
export function sameBudget(m: { positions: ArrayLike<number>; indices: ArrayLike<number> }, spots: Spot[], size: number, samples = 12_000): number {
  const P = m.positions, F = m.indices, nf = F.length / 3, w = looks(spots), upTo = new Float64Array(nf)
  let area = 0
  for (let f = 0; f < nf; f++) {
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
    upTo[f] = area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  if (!(area > 0)) return size
  let total = 0, f = 0
  for (let i = 0; i < samples; i++) {
    const at = ((i + 0.5) / samples) * area
    while (f < nf - 1 && upTo[f] < at) f++
    // A sequence that fills the triangle evenly, the same every time.
    let u = (0.5 + 0.7548776662466927 * i) % 1, v = (0.5 + 0.5698402909980532 * i) % 1
    if (u + v > 1) { u = 1 - u; v = 1 - v }
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2], x = (k: number) => P[a + k] + u * (P[b + k] - P[a + k]) + v * (P[c + k] - P[a + k])
    total += LOOK_RANGE ** (2 * w(x(0), x(1), x(2)))
  }
  return size * Math.sqrt(total / samples)
}
