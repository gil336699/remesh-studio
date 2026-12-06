import { describe, expect, it } from 'vitest'
import { cadRevolve } from '../mesh/samples'
import { climbFaces, needFor } from './climb'

describe('The Overhang view (1.8)', () => {
  it('needs the stretch that turns upright cells’ 30° walls to the angle, more as the surface leans, none possible under it', () => {
    expect(needFor(35, 90)).toBeCloseTo(Math.tan((35 * Math.PI) / 180) / Math.tan(Math.PI / 6), 9)
    expect(needFor(35, 90)).toBeCloseTo(1.213, 3)
    expect(needFor(35, 60)).toBeCloseTo(1.531, 3)
    expect(needFor(35, 45)).toBeCloseTo(2.402, 3)
    expect(needFor(30, 90)).toBeCloseTo(1, 9)
    expect(needFor(35, 35)).toBe(Infinity)
    expect(needFor(35, 20)).toBe(Infinity)
  })

  it('colours a stretched cylinder enough, a cone leaning 60° short of a 1.5× stretch, a flat lid too flat and the base on the bed', () => {
    // A closed cylinder 40 mm tall and a cone leaning 60° from level above it, capped flat.
    const lean = 60, h = 20, r0 = 20, r1 = r0 - h / Math.tan((lean * Math.PI) / 180)
    const m = cadRevolve([[r0, 0], [r0, 40], [r1, 40 + h]], 96)
    const stretch = { axis: 'z' as const, angle: 0, ratio: 1.5 }
    const c = climbFaces(m.positions, m.indices, { angle: 35, stretch })
    const F = m.indices, P = m.positions, zOf = (f: number) => (P[3 * F[3 * f] + 2] + P[3 * F[3 * f + 1] + 2] + P[3 * F[3 * f + 2] + 2]) / 3
    const kinds = (lo: number, hi: number) => new Set([...c.kind].filter((_, f) => zOf(f) > lo && zOf(f) < hi))
    // The wall: the full stretch, more than the 1.21× it needs.
    expect(kinds(1, 39)).toEqual(new Set([1]))
    // The cone: it needs 1.53×, and a 1.5× stretch along Z gives a face leaning 60° only 1/√(cos² + sin²/1.5²) = 1.31×.
    const cone = [...c.kind.keys()].filter(f => zOf(f) > 41 && zOf(f) < 40 + h - 1)
    expect(new Set(cone.map(f => c.kind[f]))).toEqual(new Set([2]))
    for (const f of cone) { expect(c.need[f]).toBeCloseTo(1.531, 2); expect(c.have[f]).toBeCloseTo(1 / Math.sqrt(0.25 + 0.75 / 2.25), 2) }
    // The flat lid is too flat; the base is on the bed.
    expect(kinds(40 + h - 1e-6, Infinity)).toEqual(new Set([3]))
    expect(kinds(-Infinity, 1e-6)).toEqual(new Set([0]))
    // The most still needed is the cone's; with a 3× stretch the cone has 1.73× and nothing is short (fails if green faces count).
    expect(c.most).toBeCloseTo(1.531, 2)
    const big = climbFaces(m.positions, m.indices, { angle: 35, stretch: { ...stretch, ratio: 3 } })
    expect(big.area[2]).toBe(0)
    expect(big.most).toBe(0)
    // Without a stretch, the wall needs more too.
    expect(new Set([...climbFaces(m.positions, m.indices, { angle: 35, stretch: null }).kind].filter((_, f) => zOf(f) > 1 && zOf(f) < 39))).toEqual(new Set([2]))
  })
})
