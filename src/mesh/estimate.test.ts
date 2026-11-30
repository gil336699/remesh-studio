import { describe, expect, it } from 'vitest'
import { clean } from './clean'
import { AIM_SHARE as AIM_HERE, estimateTriangles, sizeForTriangles } from './estimate'
import { measure } from './quality'
import { AIM_SHARE, remesh } from './remesh'
import { cadCup, sampleVase } from './samples'
import { readStep } from './stepFixtures'

describe('triangle estimate', () => {
  it('uses the engine’s aim', () => expect(AIM_HERE).toBe(AIM_SHARE))

  it('lands within 15 % of the remesh on the test models', async () => {
    const cases = [[clean(sampleVase()).mesh, 4], [clean(cadCup({ radius: 30, height: 60 })).mesh, 3], [await readStep('prism-a'), 1.7]] as const
    for (const [m, size] of cases) {
      const q = measure(m, 30)
      const est = estimateTriangles(q.area, q.sharpLength + q.rimLength, size)
      const real = (await remesh(m, { size, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh.indices.length / 3
      expect(Math.abs(est / real - 1)).toBeLessThan(0.15)
    }
  })

  it('works out the size for a count, and gives the count back', () => {
    for (const n of [1_000, 30_000, 250_000]) {
      const s = sizeForTriangles(12_000, 900, n)
      expect(estimateTriangles(12_000, 900, s) / n).toBeCloseTo(1, 2)
    }
  })
})
