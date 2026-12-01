import { describe, expect, it } from 'vitest'
import { cadRevolve } from './samples'
import { gapMap } from './quality'

describe('gap map', () => {
  // A 16-sided cylinder against a 512-sided one: each side triangle's flat chord sits R(1 − cos(π/16)) inside the
  // curve at its middle, minus the fine cylinder's own R(1 − cos(π/512)).
  const R = 30, fine = cadRevolve([[R, 0], [R, 40]], 512), coarse = cadRevolve([[R, 0], [R, 40]], 16)
  const sagitta = R * (1 - Math.cos(Math.PI / 16)) - R * (1 - Math.cos(Math.PI / 512))
  it('measures how far flat triangles cut across a curve, within 5 % of the sagitta (fails if only corners are measured)', () => {
    const gaps = gapMap(fine, coarse)
    const sides = Array.from(gaps.slice(0, 32))
    for (const g of sides) expect(Math.abs(g - sagitta) / sagitta).toBeLessThan(0.05)
    // The flat caps lie on the fine cylinder's caps.
    expect(Math.max(...Array.from(gaps.slice(32)))).toBeLessThan(1e-9)
  })
  it('reports kept triangles as 0', () => {
    const gaps = gapMap(fine, coarse, f => f === 0)
    expect(gaps[0]).toBe(0)
    expect(gaps[1]).toBeGreaterThan(0.5)
  })
})
