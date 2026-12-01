import { describe, expect, it } from 'vitest'
import { clean } from './clean'
import { estimateTriangles } from './estimate'
import { growthRange, roundSize, sizeRange } from './export'
import { measure } from './quality'
import { sampleVase } from './samples'

describe('Triangle sizes offered', () => {
  it('reach well past Growth Studio’s range, from about a million triangles to half the radius (fails if capped to Growth’s)', () => {
    const q = measure(clean(sampleVase()).mesh, 30), [lo, hi] = sizeRange(q), g = growthRange(q.radius)
    expect(lo).toBeLessThan(g.min / 3)
    expect(hi).toBeGreaterThan(g.max * 1.5)
    const most = estimateTriangles(q.area, 0, lo)
    expect(most).toBeGreaterThan(0.8e6)
    expect(most).toBeLessThan(1.05e6)
  })
  it('keeps sizes to 0.1 mm, or 0.01 mm under 1 mm', () => {
    expect(roundSize(4.04)).toBe(4)
    expect(roundSize(0.337)).toBe(0.34)
    expect(roundSize(0.331, 'up')).toBe(0.34)
  })
})
