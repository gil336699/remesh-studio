import { describe, expect, it } from 'vitest'
import { readStep } from '../mesh/stepFixtures'
import { cadShape } from '../mesh/cad'
import { meshHash } from '../mesh/hash'
import { makeRecipe, parseRecipe } from '../mesh/recipe'
import { rimLoops } from '../mesh/clean'
import type { Mesh } from '../mesh/types'
import { Session } from './session'

const SETTINGS = { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true }
const source = (name: string) => ({ name, kind: 'step' as const, bytes: 0, hash: name, units: 'mm' as const })
const topFace = (m: Mesh) => m.cad!.findIndex(id => cadShape(m, id)!.normal[2] > 0.99)
const frontFace = (m: Mesh) => m.cad!.findIndex(id => { const s = cadShape(m, id)!; return s.normal[1] < -0.99 && s.centre[0] < 15 })

async function session(name: string) {
  const s = new Session()
  s.open(await readStep(name), source(name), 0.05)
  return s
}

async function record() {
  // On prism-a: pick the top CAD face and delete it, keep part of the front wall, remesh.
  const s = await session('prism-a')
  s.select('cad', { face: topFace(s.model!) }); s.edit('delete')
  s.select('cad', { face: frontFace(s.model!) }); s.edit('keep')
  await s.remesh(SETTINGS)
  return { s, recipe: parseRecipe(JSON.stringify(makeRecipe('test', s.source, s.gap, s.steps))) }
}

describe('recipes', () => {
  it('records the steps, saves and reads them back', async () => {
    const { recipe } = await record()
    expect(recipe.steps.map(x => x.type)).toEqual(['delete', 'keep', 'remesh'])
  })

  it('runs again on the same file and gives the same mesh', async () => {
    const { s, recipe } = await record()
    const first = meshHash(s.result!)
    const again = await session('prism-a')
    const report = await again.run(recipe)
    expect(report.stoppedAt).toBeNull()
    expect(meshHash(again.result!)).toBe(first)
  })

  it('runs again on a changed STEP file, finding the CAD faces by shape', async () => {
    const { recipe } = await record()
    const b = await session('prism-b')
    const report = await b.run(recipe)
    expect(report.message).toBe('All 3 steps ran.')
    expect(rimLoops(b.model!).length).toBe(1)    // the top is open
    expect(b.keep.some(k => k)).toBe(true)
    expect(b.result).not.toBeNull()
  })

  it('stops at a brush pick on a changed file, says to pick again, and carries on after', async () => {
    const a = await session('prism-a')
    a.select('brush', { point: [0, 0, 0], radius: 3 }); a.edit('keep')
    a.select('cad', { face: topFace(a.model!) }); a.edit('delete')
    const recipe = makeRecipe('test', a.source, a.gap, a.steps)
    const b = await session('prism-b')
    const report = await b.run(recipe)
    expect(report.stoppedAt).toBe(0)
    expect(report.message).toMatch(/Step 1, Keep as it is \(brush\): .*pick again/)
    // Pick by hand, then run the rest.
    b.select('brush', { point: [0, 0, 0], radius: 3 }); b.edit('keep')
    const rest = await b.run(recipe, 1)
    expect(rest.stoppedAt).toBeNull()
    expect(rimLoops(b.model!).length).toBe(1)
  })

  it('refuses a file that isn’t a recipe, calmly', () => {
    expect(() => parseRecipe('{"schema":"other"}')).toThrow(/not a Remesh Studio recipe/)
    expect(() => parseRecipe('nope')).toThrow(/isn’t JSON/)
    expect(() => parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), version: 9 }))).toThrow(/newer Remesh Studio/)
  })
})
