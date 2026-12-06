// The Overhang view (1.8): where a scaffold's cells can climb at the Least angle, and the stretch they need to.
//
// A strut on a surface leaning b from level, running at f from the surface's level line, climbs at asin(sin b sin f).
// To climb at the Least angle a, it must run at least asin(sin a / sin b) from level along the surface, so on a
// surface flatter than a nothing can. Cells pointing up (hexagons with a corner at the top: walls straight up the
// surface and at 30° from level) stretched r times up the surface have their slanted walls at atan(r tan 30°), so they
// need r = tan(asin(sin a / sin b)) / tan 30°: at 35°, 1.21 on an upright wall, 1.53 on a face at 60° to level, 2.4
// at 45°. Pointing up is the best case: turned any other way, some walls are flatter, and a level one stays level.
//
// A Stretched remesh is even on the model squeezed along its direction, so its triangles come out longer up a face by
// how much less the squeeze shortens a step across it than a step up it: the full stretch on a wall along the
// direction, less as the face gets flatter. Exact for a stretch straight along an axis; a turned one is approximated.
import { type Stretch, stretchDirection } from '../mesh/stretch'

export type Climb = { angle: number; stretch: Stretch | null }
// The stretch is enough green; needs more from light amber (a little) to deep orange (twice or more what it has);
// flatter than the angle dark red; on the bed clay. They differ in grayscale too.
export const CLIMB_COLOURS = { covered: '#4caf72', little: '#f2c14e', lot: '#c25e00', flat: '#a3221a', bed: '#e4e0da' }
// Each face: 0 on the bed (it holds struts up), 1 the stretch is enough, 2 it needs more, 3 flatter than the angle.
export type ClimbFaces = { kind: Uint8Array; need: Float32Array; have: Float32Array; area: [number, number, number, number]; most: number }

// Faces lower than this above the model's lowest point, and facing within about 8° of straight down or up, are on the
// bed, mm.
const BED = 0.5
const TAN30 = Math.tan(Math.PI / 6)

export function needFor(angle: number, lean: number): number {
  const s = Math.sin((angle * Math.PI) / 180) / Math.sin((lean * Math.PI) / 180)
  return s >= 1 ? Infinity : Math.tan(Math.asin(s)) / TAN30
}

export function climbFaces(P: ArrayLike<number>, F: ArrayLike<number>, c: Climb): ClimbFaces {
  const nf = F.length / 3, kind = new Uint8Array(nf), need = new Float32Array(nf), have = new Float32Array(nf)
  const area: [number, number, number, number] = [0, 0, 0, 0]
  let z0 = Infinity
  for (let i = 2; i < P.length; i += 3) z0 = Math.min(z0, P[i])
  const d = c.stretch && c.stretch.ratio > 1 ? stretchDirection(c.stretch) : null, shrink = d ? 1 - 1 / c.stretch!.ratio : 0
  // How long a unit step along x stays once squeezed.
  const squeezed = (x: number[]) => { const t = d ? (x[0] * d[0] + x[1] * d[1] + x[2] * d[2]) * shrink : 0; return d ? Math.hypot(x[0] - t * d[0], x[1] - t * d[1], x[2] - t * d[2]) : 1 }
  let most = 0
  for (let f = 0; f < nf; f++) {
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], e = 3 * F[3 * f + 2]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[e] - P[a], vy = P[e + 1] - P[a + 1], vz = P[e + 2] - P[a + 2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l2 = Math.hypot(nx, ny, nz)
    if (!(l2 > 0)) continue
    nx /= l2; ny /= l2; nz /= l2
    const ar = l2 / 2, lean = (Math.acos(Math.min(1, Math.abs(nz))) * 180) / Math.PI
    if (Math.abs(nz) > 0.99 && Math.max(P[a + 2], P[b + 2], P[e + 2]) <= z0 + BED) { kind[f] = 0; area[0] += ar; continue }
    const r = needFor(c.angle, lean)
    need[f] = r
    if (!Number.isFinite(r)) { kind[f] = 3; area[3] += ar; continue }
    // Up the face, and level across it.
    let up = [-nz * nx, -nz * ny, 1 - nz * nz]
    const lu = Math.hypot(up[0], up[1], up[2]) || 1
    up = [up[0] / lu, up[1] / lu, up[2] / lu]
    const level = [ny * up[2] - nz * up[1], nz * up[0] - nx * up[2], nx * up[1] - ny * up[0]]
    const h = squeezed(level) / squeezed(up)
    have[f] = h
    // The most any face still short of it needs.
    if (h >= r - 1e-9) { kind[f] = 1; area[1] += ar } else { kind[f] = 2; area[2] += ar; most = Math.max(most, r) }
  }
  return { kind, need, have, area, most }
}
