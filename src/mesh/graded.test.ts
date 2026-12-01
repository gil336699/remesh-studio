import { describe, expect, it } from 'vitest'
import { clean } from './clean'
import { gapMap } from './quality'
import { remesh } from './remesh'
import { cadRevolve } from './samples'
import type { Mesh } from './types'

// A 60 mm tube of radius 30 whose top turns in through a 4 mm round (a quarter circle) to a flat lid.
function roundedTube(): Mesh {
  const profile: [number, number][] = [[30, 0]]
  for (let z = 4; z <= 56; z += 4) profile.push([30, z])
  for (let i = 1; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; profile.push([26 + 4 * Math.cos(a), 56 + 4 * Math.sin(a)]) }
  return clean(cadRevolve(profile, 192)).mesh
}
const edgeLengths = (m: Mesh, where: (z: number) => boolean) => {
  const P = m.positions, F = m.indices, out: number[] = []
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
    const a = F[f + k], b = F[f + (k + 1) % 3]
    if (a < b && where((P[3 * a + 2] + P[3 * b + 2]) / 2)) out.push(Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]))
  }
  return out.sort((x, y) => x - y)
}
const median = (a: number[]) => a[Math.floor(a.length / 2)]

describe('graded remesh', () => {
  const s = { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true }
  it('makes smaller triangles on the round than on the straight wall (fails without Graded)', async () => {
    const m = roundedTube(), out = await remesh(m, { ...s, graded: { minSize: 1, error: 0.05 } })
    const round = median(edgeLengths(out.mesh, z => z > 57)), wall = median(edgeLengths(out.mesh, z => z > 10 && z < 45))
    expect(round / wall).toBeLessThan(0.6)
    // Every edge stays near the smallest and largest sizes (pmp splits past 4/3 and collapses under 4/5 of its aim).
    const all = edgeLengths(out.mesh, () => true)
    expect(all[Math.floor(0.02 * all.length)]).toBeGreaterThan(0.75 * 1 * 0.8 * 0.9)
    expect(all[Math.floor(0.98 * all.length)]).toBeLessThan(4 * 1.1)
    // The error is a target pmp aims for, not a hard limit: 95 % of triangles are within about it, and the worst, where
    // the round meets the flat lid, about twice it (measured: 0.054 and 0.113 mm at 0.05 mm).
    const gaps = Array.from(gapMap(m, out.mesh)).sort((a, b) => a - b)
    expect(gaps[Math.floor(0.95 * gaps.length)]).toBeLessThan(1.25 * 0.05)
    expect(gaps[gaps.length - 1]).toBeLessThan(2.5 * 0.05)
  })
  it('makes painted points finer, about a quarter the triangle area at half the size', async () => {
    const m = roundedTube(), n = m.positions.length / 3
    const factor = new Float64Array(n).fill(1)
    // Paint the lower half of the straight wall half the size.
    for (let v = 0; v < n; v++) if (m.positions[3 * v + 2] < 28) factor[v] = 0.5
    const out = await remesh(m, { ...s, graded: { minSize: 1, error: 0.05, factor } })
    const lo = median(edgeLengths(out.mesh, z => z > 6 && z < 22)), hi = median(edgeLengths(out.mesh, z => z > 34 && z < 50))
    expect(lo / hi).toBeGreaterThan(0.4)
    expect(lo / hi).toBeLessThan(0.62)
  })
})
