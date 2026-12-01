import { describe, expect, it } from 'vitest'
import { clean } from './clean'
import { keptPoints } from './edit'
import { faceNormal, measure } from './quality'
import { remesh } from './remesh'
import { cadCup, cadRevolve } from './samples'
import { scaleAlong, stretchDirection } from './stretch'
import type { Mesh } from './types'

// On faces the direction lies in, an even mesh has as much edge length along it as across it; a stretched one has
// ratio times more (root mean square of each part).
function ratioAlong(m: Mesh, d: [number, number, number]) {
  const P = m.positions, F = m.indices
  let along = 0, across = 0
  for (let f = 0; f < F.length / 3; f++) {
    const n = faceNormal(m, f)
    if (Math.abs(n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) > 0.1) continue
    for (let k = 0; k < 3; k++) {
      const a = F[3 * f + k], b = F[3 * f + (k + 1) % 3], e = [0, 1, 2].map(i => P[3 * b + i] - P[3 * a + i])
      const t = e[0] * d[0] + e[1] * d[1] + e[2] * d[2]
      along += t * t; across += e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - t * t
    }
  }
  return Math.sqrt(along / across)
}

describe('stretched remesh', () => {
  // 180 mm tall, so squeezed 3 times it is a 60 mm tube, tall enough for even rows between its rims.
  const tube = () => clean(cadRevolve([[20, 0], [20, 180]], 64)).mesh
  const s = { size: 3, sharpAngle: 30, keepSharp: true, keepRims: true }
  it('makes triangles 3 times longer along Z on a cylinder (fails without the stretch)', async () => {
    const even = await remesh(tube(), s), out = await remesh(tube(), { ...s, stretch: { axis: 'z', angle: 0, ratio: 3 } })
    expect(ratioAlong(even.mesh, [0, 0, 1])).toBeGreaterThan(0.8)
    expect(ratioAlong(even.mesh, [0, 0, 1])).toBeLessThan(1.3)
    const r = ratioAlong(out.mesh, [0, 0, 1])
    expect(r).toBeGreaterThan(2.5)
    expect(r).toBeLessThan(3.5)
    // Squeezed back, the stretched mesh is as even as an even one.
    const sq = measure({ positions: scaleAlong(out.mesh.positions, [0, 0, 1], 1 / 3), indices: out.mesh.indices }, 30)
    expect(sq.edgeMedian).toBeCloseTo(measure(even.mesh, 30).edgeMedian, 0)
  })
  it('turns an axis toward the next one by the angle', () => {
    const d = stretchDirection({ axis: 'x', angle: 90 })
    expect(d[0]).toBeCloseTo(0); expect(d[1]).toBeCloseTo(1)
    expect(stretchDirection({ axis: 'z', angle: 0 })).toEqual([0, 0, 1])
  })
  it('keeps the sharp edges found before the squeeze, and adds none (fails if found after it)', async () => {
    // A cup's rim and bottom edge. Its 32-sided wall turns 11° from facet to facet; squeezed 6 times along X, it would
    // bend by over 30° at its sides and look sharp there.
    const cup = clean(cadCup({ radius: 30, height: 60, segments: 32 })).mesh, before = measure(cup, 30)
    const out = await remesh(cup, { ...s, size: 4, stretch: { axis: 'x', angle: 0, ratio: 6 } })
    // The engine is given the cup's own sharp edges, not the squeezed wall's sides (38 when found after the squeeze).
    expect(out.sharpEdges).toBe(before.sharpEdges)
    // Stretched back, long triangles on the round wall meet at more than 30°, so the result is measured with the sharp
    // edges the engine kept: the same loops as the cup's (fails if counted by angle: 11 loops).
    const after = measure(out.mesh, 30, out.features)
    expect(after.sharpLoops).toBe(before.sharpLoops)
    expect(measure(out.mesh, 30).sharpLoops).toBeGreaterThan(before.sharpLoops)
    expect(after.rims).toBe(before.rims)
  })
  it('puts kept faces back exactly', async () => {
    const cup = clean(cadCup({ radius: 30, height: 60 })).mesh, nf = cup.indices.length / 3
    const keep = new Uint8Array(nf)
    for (let f = 0; f < nf; f++) if ([0, 1, 2].every(c => cup.positions[3 * cup.indices[3 * f + c] + 2] === 0)) keep[f] = 1
    const kept = keptPoints(cup, keep)!
    const out = await remesh(cup, { ...s, size: 4, stretch: { axis: 'z', angle: 30, ratio: 3 } }, kept)
    let checked = 0
    out.sources.forEach((src, i) => {
      if (src < 0 || !kept[src]) return
      for (let k = 0; k < 3; k++) expect(out.mesh.positions[3 * i + k]).toBe(cup.positions[3 * src + k])
      checked++
    })
    expect(checked).toBeGreaterThan(60)
  })
})
