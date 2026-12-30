import { describe, expect, it } from 'vitest'
import { sampleVase } from '../mesh/samples'
import { parseRecipe, makeRecipe, stepName, type Step } from '../mesh/recipe'
import { Session } from '../worker/session'
import { crossLook, type Sides, withoutLook } from './sides'
import { addLook, castRay, LOOK_RANGE, lookFactors, MOST_SPOTS, sameBudget, type Spot } from './field'

const vase = () => { const s = new Session(); s.open(sampleVase(), { name: 'v', kind: 'sample', bytes: 0, hash: 'x', units: 'mm' }, 0.05); return s }
const even = { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true }
const tris = (m: { indices: { length: number } }) => m.indices.length / 3
// A place on the vase's outside, as a look from the front finds it.
const placeOn = (s: Session, z = 60): Spot => { const h = castRay(s.model!, [300, 0, z], [-1, 0, 0])!; return { x: h.point[0], y: h.point[1], z: h.point[2], r: 9, s: 4 } }
const looked = (s: Session, spots: Spot[]) => { const size = sameBudget(s.model!, spots, 4); return { ...even, size, graded: { minSize: size / LOOK_RANGE, error: 0.05, curves: false, looked: spots } } }

describe('where a look falls', () => {
  const two = { positions: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 5, 10, 0, 5, 0, 10, 5], indices: [0, 1, 2, 3, 4, 5] }
  it('finds the nearest face, from either side, and nothing beside or behind', () => {
    expect(castRay(two, [2, 2, 20], [0, 0, -1])).toEqual({ point: [2, 2, 5], t: 15 })
    expect(castRay(two, [2, 2, -7], [0, 0, 1])!.point[2]).toBeCloseTo(0, 12)
    expect(castRay(two, [9, 9, 20], [0, 0, -1])).toBeNull()
    expect(castRay(two, [2, 2, 20], [0, 0, 1])).toBeNull()
  })
  it('adds time to a place already looked at, and never keeps more than the limit', () => {
    const spots: Spot[] = []
    for (let i = 0; i < 8; i++) addLook(spots, { x: 0.1 * i, y: 0, z: 0, r: 5, s: 0.125 })
    expect(spots.length).toBe(1)
    expect(spots[0].s).toBeCloseTo(1, 9)
    for (let i = 0; i < 2 * MOST_SPOTS; i++) addLook(spots, { x: 100 * i, y: 50, z: 0, r: 5, s: 1 })
    expect(spots.length).toBe(MOST_SPOTS)
    expect(spots.reduce((a, p) => a + p.s, 0)).toBeCloseTo(1 + 2 * MOST_SPOTS, 6)
  })
})

describe('sizes from looking', () => {
  it('are smallest where the look stayed longest, and largest far from it', () => {
    const m = { positions: Float64Array.from([0, 0, 0, 20, 0, 0, 200, 0, 0]), indices: Uint32Array.from([0, 1, 2]) }
    const f = lookFactors(m, [{ x: 0, y: 0, z: 0, r: 5, s: 6 }, { x: 20, y: 0, z: 0, r: 5, s: 1 }], 1, 4)
    expect(f[0]).toBeCloseTo(0.25, 9)
    expect(f[1]).toBeGreaterThan(0.25); expect(f[1]).toBeLessThan(0.9)
    expect(f[2]).toBe(1)
  })
  it('spend about as many triangles as the even remesh, finer where it was looked at', async () => {
    const s = vase(), n = tris((await s.remesh(even)).out.mesh), at = placeOn(s), m = (await s.remesh(looked(s, [at]))).out.mesh
    expect(tris(m) / n).toBeGreaterThan(0.8); expect(tris(m) / n).toBeLessThan(1.25)
    const near: number[] = [], far: number[] = []
    for (let f = 0; f < m.indices.length; f += 3) {
      const p = [0, 1, 2].map(k => 3 * m.indices[f + k]), d = Math.hypot(m.positions[p[0]] - at.x, m.positions[p[0] + 1] - at.y, m.positions[p[0] + 2] - at.z)
      const e = Math.hypot(m.positions[p[0]] - m.positions[p[1]], m.positions[p[0] + 1] - m.positions[p[1] + 1], m.positions[p[0] + 2] - m.positions[p[1] + 2])
      if (d < 4) near.push(e); else if (d > 40) far.push(e)
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
    expect(mean(near)).toBeLessThan(0.4 * mean(far))
  })
})

describe('Undo and the recipe', () => {
  it('takes a remesh by looking back in one step, to the remesh there was, and Redo brings it again', async () => {
    const s = vase(); await s.remesh(even)
    const before = s.result, steps = s.steps
    await s.remesh(looked(s, [placeOn(s)]), undefined, 7)
    const after = s.result
    expect(after).not.toBe(before)
    s.undo()
    expect([s.result === before, s.steps, s.lookBack, s.resultSize]).toEqual([true, steps, 7, 4])
    s.undo(true)
    expect([s.result === after, s.lookBack]).toEqual([true, 7])
    expect(s.resultSettings!.graded!.looked!.length).toBe(1)
  })
  it('leaves the undo of an ordinary remesh as it was: there is none', async () => {
    const s = vase(); await s.remesh(even)
    expect(s.history.length).toBe(0)
  })
  it('is saved in the recipe, which makes the same mesh', async () => {
    const s = vase(), settings = looked(s, [placeOn(s)]); await s.remesh(settings)
    const r = parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, s.steps))), again = vase()
    expect(stepName(r.steps[0])).toMatch(/by looking$/)
    await again.run(r)
    expect([...again.result!.positions]).toEqual([...s.result!.positions])
  })
  it('refuses places it can’t read, and older recipes carry none', () => {
    const recipe = (graded: object) => JSON.stringify({ ...makeRecipe('x', null, 0.05, []), steps: [{ type: 'remesh', settings: { ...even, graded } }] })
    expect(() => parseRecipe(recipe({ minSize: 1, error: 0.05, looked: [{ x: 0, y: 'a', z: 0, r: 1, s: 1 }] }))).toThrow(/places looked at/)
    const step = parseRecipe(recipe({ minSize: 1, error: 0.05 })).steps[0] as Extract<Step, { type: 'remesh' }>
    expect('looked' in step.settings.graded!).toBe(false)
  })
})

// The page and the worker, kept side by side as App.tsx does: what the page shows must be what the worker exports.
describe('the page shows the mesh the worker holds', () => {
  type Now = { result: unknown; size: number }
  const both = async () => {
    const s = vase(), sides: Sides<Now> = new Map()
    let page: Now = { result: null, size: 4 }
    const now = () => ({ result: s.result, size: s.resultSize })
    const remesh = async (settings: Parameters<Session['remesh']>[0], id?: number) => {
      const before = page
      await s.remesh(settings, undefined, id); page = now()
      if (id !== undefined) sides.set(id, { before, after: page })
    }
    const step = (redo: boolean) => { s.undo(redo); const side = crossLook(sides, s.lookBack!, redo ? 'after' : 'before', page); page = side! }
    const same = () => { expect(page.result).toBe(s.result); expect(page.size).toBe(s.resultSize) }
    return { s, remesh, step, same }
  }
  it('with an ordinary remesh after the look, then Undo and Redo', async () => {
    const t = await both(); await t.remesh(even); await t.remesh(looked(t.s, [placeOn(t.s)]), 1); await t.remesh({ ...even, size: 5 })
    t.step(false); t.same(); t.step(true); t.same()
    expect(t.s.resultSize).toBe(5)
  })
  it('with an ordinary remesh between Undo and Redo', async () => {
    const t = await both(); await t.remesh(even); await t.remesh(looked(t.s, [placeOn(t.s)]), 1)
    t.step(false); await t.remesh({ ...even, size: 6 }); t.step(true); t.same(); t.step(false); t.same()
    expect(t.s.resultSize).toBe(6)
  })
  it('leaves nothing of the look behind: Follow curves is on again', () => {
    expect(withoutLook({ curves: false, looked: [1] })).toEqual({ curves: undefined, looked: null })
    expect(withoutLook({ curves: false, looked: null })).toEqual({ curves: false, looked: null })
  })
})
