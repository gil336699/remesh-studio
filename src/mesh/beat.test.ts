import { describe, expect, it } from 'vitest'
import { alignedRemesh, bandsLaid, beatRows, type Profile, roundProfile } from './aligned'
import { beatHeights, beatIn, beatOf, MOST_BEAT } from './beat'
import { edgeProblems } from './meshCheck'
import { checkSurface } from './quality'
import { makeRecipe, parseRecipe, stepName } from './recipe'
import { type RemeshSettings, shapeNote } from './remesh'
import { cadCup, cadRevolve, sampleVase } from './samples'
import type { Mesh } from './types'

const ROWS: RemeshSettings = { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true, stretch: { axis: 'z', angle: 0, ratio: 1.5 }, aligned: true, rule: { angle: 45, span: 7.5 } }
const profile = (m: Mesh) => roundProfile(m) as Profile
// Whether the mesh has a whole ring of points at each of these heights.
const ringAt = (m: Mesh, r: number, z: number) => { let n = 0; for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i + 2] - z) < 0.06 && Math.abs(Math.hypot(m.positions[i], m.positions[i + 1]) - r) < 0.5) n++; return n }

describe('a rhythm in the rows (1.16)', () => {
  it('reads taps as waits over the shortest: near ones the same, a bounce dropped, long ones cut', () => {
    expect(beatOf([0, 400, 600, 800])!.beat).toEqual([2, 1, 1])
    // Hands waver: an even rhythm comes out even, and its two lengths come out as two.
    expect(beatOf([0, 210, 400, 615, 800])!.beat).toEqual([1, 1, 1, 1])
    expect(new Set(beatOf([0, 390, 600, 790, 1200, 1390, 1600])!.beat).size).toBe(2)
    expect(beatOf([0, 400, 430, 600, 800])!.beat.length).toBe(3)
    expect(beatOf([0, 2000, 2200])).toEqual({ beat: [MOST_BEAT, 1], cut: true, unit: 200 })
    expect(beatOf([0, 400])).toBeNull()
    expect(beatOf([0, 50, 100, 150])).toBeNull()
    expect(beatOf(Array.from({ length: 60 }, (_, i) => i * 200))!.beat.length).toBe(32)
  })

  it('fills a wall with bands of two rows, and under the printable rule no row is shorter than it asks', () => {
    const h = beatHeights([2, 1, 1], 9.5, true)
    expect(h.length).toBe(6)
    expect(h[0]).toBe(h[1])
    expect(h.reduce((a, b) => a + b, 0)).toBeCloseTo(9.5, 9)
    expect(Math.min(...h)).toBeGreaterThanOrEqual(1)
    expect(h[0] / h[2]).toBeCloseTo(2, 9)
    for (const total of [0.5, 1.5, 2.5, 7.3]) { const x = beatHeights([2, 1], total, true); expect(x.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 9); if (total >= 2) expect(Math.min(...x)).toBeGreaterThanOrEqual(1) }
  })

  it('lays the bands it showed, up the wall in the rhythm, whichever way the profile runs, and a cell row of its own in each', () => {
    for (const m of [sampleVase(), cadRevolve([[20, 0], [24, 80]], 96)]) {
      const s = { ...ROWS, size: 3, beat: [2, 1, 1] }, { rows, share } = beatRows(profile(m), s, false), out = alignedRemesh(m, s).mesh
      expect(share).toBe(1)
      for (const q of rows) expect(ringAt(out, q.r, q.z), `a ring at ${q.z}`).toBeGreaterThan(10)
      expect(bandsLaid(out, profile(m), rows)).toBe(true)
      expect(bandsLaid(alignedRemesh(m, { ...s, size: 4.3, beat: [1, 1.7] }).mesh, profile(m), rows)).toBe(false)
      const waits = rows.slice(1).map((q, i) => Math.abs(q.u - rows[i].u))
      waits.forEach((g, i) => expect(g / waits[1]).toBeCloseTo([2, 1, 1][i % 3], 6))
      // The ring in the middle of a band.
      rows.slice(1).forEach((q, i) => { if (Math.abs(q.r - rows[i].r) < 0.8) expect(ringAt(out, (q.r + rows[i].r) / 2, (q.z + rows[i].z) / 2)).toBeGreaterThan(10) })
    }
  })

  it('stays on a curved wall by making the differences smaller (fails if the rhythm is taken as tapped)', () => {
    const m = cadRevolve(Array.from({ length: 41 }, (_, i) => [30 + 15 * Math.sin((i / 40) * Math.PI * 1.6), i * 2.5] as [number, number]), 128)
    for (const size of [4, 8]) {
      const s = { ...ROWS, size, beat: [2, 2, 1, 1, 1] }
      expect(beatRows(profile(m), s, false).share).toBeLessThan(1)
      expect(checkSurface(m, alignedRemesh(m, s).mesh, size, undefined).check.flagged.length).toBe(0)
    }
  })

  it('begins again up each side of a rounded rim, and above a rounded foot (fails if a span between corners is one wall)', () => {
    const arc = (cr: number, cz: number, r: number, a: number, b: number) => Array.from({ length: 11 }, (_, i) => { const t = ((a + ((b - a) * i) / 10) * Math.PI) / 180; return [cr + r * Math.cos(t), cz + r * Math.sin(t)] as [number, number] })
    const rim = beatRows(profile(cadRevolve([[0, 0], [30, 0], [30, 77], ...arc(27, 77, 3, 0, 180), [24, 3], [0, 3]], 96)), { ...ROWS, beat: [2, 1, 1] }, false).rows
    expect(new Set(rim.map(r => r.wall)).size).toBe(2)
    for (let i = 1; i < rim.length; i++) if (rim[i].wall === rim[i - 1].wall) expect(rim[i].z).toBeGreaterThan(rim[i - 1].z)
    const foot = beatRows(profile(cadRevolve([[0, 0], ...arc(25, 5, 5, -90, 0), [30, 80]], 96)), { ...ROWS, beat: [2, 1, 1] }, false).rows
    expect(foot.length).toBeGreaterThan(3)
    expect(foot[0].z).toBeLessThan(6)
  })

  it('keeps a small closed ring closed (1.16’s first rows left it open)', () => {
    // A ring with a lens for a section, turned round Z as one closed surface.
    const n = 96, P: number[] = [], I: number[] = [], lens = [[30, 0], [34, 4.5], [30, 9], [26, 4.5]]
    lens.forEach(([r, z]) => { for (let i = 0; i < n; i++) P.push(r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n), z) })
    lens.forEach((_, k) => { for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n, c = ((k + 1) % 4) * n + i, d = ((k + 1) % 4) * n + (i + 1) % n; I.push(a, b, d, a, d, c) } })
    const ring = { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
    expect(edgeProblems(ring.indices)).toBe(0)
    expect(typeof roundProfile(ring)).not.toBe('string')
    for (const size of [2, 4, 6]) for (const beat of [[2, 2], [2, 1, 1]]) for (const rule of [null, ROWS.rule]) expect(edgeProblems(alignedRemesh(ring, { ...ROWS, size, rule, beat }).mesh.indices)).toBe(0)
  })

  it('closes a cup with two walls', () => {
    const out = alignedRemesh(cadCup({ radius: 30, height: 60, wall: 3 }), { ...ROWS, beat: [1.5, 1, 1, 2] }).mesh
    expect(edgeProblems(out.indices)).toBe(0)
  })

  it('leaves Aligned rows without a rhythm, and with a spiral, as they were', () => {
    const m = cadCup({ radius: 30, height: 60 }), even = alignedRemesh(m, ROWS).mesh
    expect(alignedRemesh(m, { ...ROWS, beat: null }).mesh.positions).toEqual(even.positions)
    expect(alignedRemesh(m, { ...ROWS, spiral: 20, beat: [2, 1] }).mesh.positions).toEqual(alignedRemesh(m, { ...ROWS, spiral: 20 }).mesh.positions)
    expect(beatIn({ aligned: true, spiral: 20, beat: [2, 1] })).toBeNull()
  })

  it('is saved in a recipe and read back, and a broken one is refused', () => {
    const recipe = (beat: unknown) => JSON.stringify(makeRecipe('test', null, 0.05, [{ type: 'remesh', settings: { ...ROWS, beat: beat as number[] } }]))
    const back = parseRecipe(recipe([2, 1, 1])).steps[0]
    expect(back.type === 'remesh' && back.settings.beat).toEqual([2, 1, 1])
    expect(stepName(back)).toMatch(/rows in a rhythm/)
    expect(back.type === 'remesh' && shapeNote(back.settings)).toMatch(/rhythm’s waits/)
    for (const beat of [[2], [0.5, 1], [1, 'x'], [9, 1], 'x']) expect(() => parseRecipe(recipe(beat))).toThrow(/rhythm/)
  })
})
