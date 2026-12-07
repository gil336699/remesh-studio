import Module from 'manifold-3d'
import { describe, expect, it } from 'vitest'
import { makeRecipe, parseRecipe } from '../mesh/recipe'
import { faceNormal } from '../mesh/quality'
import { cadCup } from '../mesh/samples'
import type { Mesh } from '../mesh/types'
import { Session } from '../worker/session'
import { buildScaffold, SCAFFOLD_DEFAULTS } from './build'
import { fuseScaffold } from './fuse'
import { bedOfPlate, platePieces, solidOn, subMesh } from './solid'
import { tubeMeshes } from './tubes'

const SIZES = { node: 1.6, strut: 1.4, end: 1.4 }
const source = { name: 'cup', kind: 'stl' as const, bytes: 0, hash: 'cup', units: 'mm' as const }
// A 60 mm cup, its floor painted Solid on the model, remeshed at 6 mm.
async function cupWithSolidFloor() {
  const s = new Session()
  s.open(cadCup({ radius: 30, height: 60, wall: 0 }), source, 0.05)
  const m = s.model!, floor = [...Array(m.indices.length / 3).keys()].find(f => faceNormal(m, f)[2] < -0.99)!
  s.select('flat', { face: floor })
  const said = s.edit('solid')
  await s.remesh({ size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })
  return { s, said, solidFaces: solidOn(m, s.solid, s.result!) }
}
// Connected pieces of a triangle mesh, by shared points.
function pieces(p: { positions: Float32Array; indices: Uint32Array }) {
  const par = Int32Array.from({ length: p.positions.length / 3 }, (_, i) => i)
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x] } return x }
  for (let t = 0; t < p.indices.length; t += 3) { const a = find(p.indices[t]); par[find(p.indices[t + 1])] = a; par[find(p.indices[t + 2])] = a }
  return new Set(Array.from(p.indices, v => find(v))).size
}
const lowest = (P: Float32Array) => { let z = Infinity; for (let i = 2; i < P.length; i += 3) z = Math.min(z, P[i]); return z }

describe('Solid faces (1.12)', () => {
  it('paints faces Solid on the model, keeps the remesh, undoes, and replays them from a recipe', async () => {
    const { s, said, solidFaces } = await cupWithSolidFloor()
    expect(said).toMatch(/64 faces will be a solid plate/)
    // The floor's 64 model faces, then the remesh's floor triangles nearest them.
    expect(s.solid.reduce((a, b) => a + b, 0)).toBe(64)
    const floorTris = [...Array(s.result!.indices.length / 3).keys()].filter(f => faceNormal(s.result!, f)[2] < -0.99)
    expect(solidFaces.reduce((a, b) => a + b, 0)).toBe(floorTris.length)
    expect(floorTris.every(f => solidFaces[f])).toBe(true)
    // Painting Solid leaves the remesh as it is (it only changes the scaffold); Stop solid takes them back.
    const m = s.model!, floor = [...Array(m.indices.length / 3).keys()].find(f => faceNormal(m, f)[2] < -0.99)!
    s.select('flat', { face: floor }); expect(s.edit('unsolid')).toMatch(/cells again/)
    expect(s.result).not.toBeNull()
    expect(s.solid.some(x => x)).toBe(false)
    s.undo()
    expect(s.solid.reduce((a, b) => a + b, 0)).toBe(64)
    // Undone, the remesh still stands: it dropped, and the scaffold was built from the model as opened, slivers and all.
    expect(s.result).not.toBeNull()
    // Undone, Stop solid leaves the recipe too. Saved and run on a fresh copy, the step paints the same faces.
    const recipe = parseRecipe(JSON.stringify(makeRecipe('test', s.source, s.gap, s.steps)))
    expect(recipe.steps.map(x => x.type)).toEqual(['solid', 'remesh'])
    const b = new Session()
    b.open(cadCup({ radius: 30, height: 60, wall: 0 }), source, 0.05)
    await b.run(recipe)
    expect([...b.solid]).toEqual([...s.solid])
    // Undoing Make solid itself keeps the remesh and its step; redoing it paints the floor again.
    s.undo()
    expect(s.solid.some(x => x)).toBe(false)
    expect(s.result).not.toBeNull()
    expect(s.steps.map(x => x.type)).toEqual(['remesh'])
    s.undo(true)
    expect(s.solid.reduce((a, b) => a + b, 0)).toBe(64)
    expect(s.result).not.toBeNull()
    expect(s.steps.map(x => x.type)).toEqual(['solid', 'remesh'])
    // An edit to the model's own faces still drops the remesh when undone: it was made with them.
    s.select('flat', { face: floor }); s.edit('keep')
    await s.remesh({ size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })
    s.undo()
    expect(s.result).toBeNull()
  }, 60_000)

  it('makes cells only from the other faces, and a plate from the solid ones', async () => {
    const { s, solidFaces } = await cupWithSolidFloor()
    const built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES }, s.result!, s.model!, 30, solidFaces)
    // No curve crosses the floor's middle: its cells are gone (with the floor in, hundreds of points lie there).
    const c = built.nets.curves!, inside = c.x.filter((x, i) => Math.hypot(x, c.y[i]) < 27).length
    expect(inside).toBe(0)
    const whole = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES }, s.result!, s.model!, 30)
    expect(whole.nets.curves!.x.filter((x, i) => Math.hypot(x, whole.nets.curves!.y[i]) < 27).length).toBeGreaterThan(100)
    // 1.13: built into the pipes' SubD, 1.65 strut radii thick, on the bed 0.65 strut radii below the floor (scaffold/
    // plate.test).
    expect(built.stats.solid).toMatchObject({ onBed: true, subd: true })
    expect(built.stats.solid!.thickness).toBeCloseTo(2.31, 9)
    expect(built.stats.solid!.area).toBeCloseTo(Math.PI * 30 * 30, -2)
    expect(built.plate!.bed).toBeCloseTo(-0.91, 6)
    // Every face Solid leaves nothing for the cells.
    expect(() => buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES }, s.result!, s.model!, 30, new Uint8Array(s.result!.indices.length / 3).fill(1))).toThrow(/Every face is painted Solid/)
  }, 60_000)

  it('builds the plate as pieces that unite into one: its corner wedges reach inside the outline', async () => {
    const { s, solidFaces } = await cupWithSolidFloor()
    const patch = subMesh(s.result!, f => !!solidFaces[f]), w = await Module()
    w.setup()
    const solids = platePieces(patch, 1.4, 2.8, 1.4).map(p => { const m = new w.Mesh({ numProp: 3, vertProperties: p.positions, triVerts: p.indices }); m.merge(); return new w.Manifold(m) })
    expect(solids.every(x => x.status() === 'NoError' && x.volume() > 0)).toBe(true)
    // Wedges that only touched the strips along their faces stayed slivers of their own: 9 pieces.
    const plate = w.Manifold.union(solids)
    expect(plate.decompose().length).toBe(1)
    // The floor's area, 2.8 mm thick, and a 1.4 mm rim strip round its 188 mm edge.
    expect(plate.volume()).toBeGreaterThan(2806 * 2.8)
    expect(plate.volume()).toBeLessThan(2806 * 2.8 + 2 * Math.PI * 31.4 * 1.4 * 2.8 * 1.05)
    for (const x of [...solids, plate]) x.delete()
  }, 60_000)

  it('fuses pipes and a plate it can’t build in into one closed shell standing flat on the bed, at any thickness, crumbs left out', async () => {
    // 1.13: a whole floor is built into the pipes' SubD (scaffold/plate.test); the middle of one, 8 mm round, is too
    // small for the pipe's blend, so it is fused on as 1.12 did.
    const { s, solidFaces } = await cupWithSolidFloor()
    const R = s.result!, middle = solidFaces.map((x, f) => {
      const c = [0, 1].map(k => (R.positions[3 * R.indices[3 * f] + k] + R.positions[3 * R.indices[3 * f + 1] + k] + R.positions[3 * R.indices[3 * f + 2] + k]) / 3)
      return x && Math.hypot(c[0], c[1]) < 8 ? 1 : 0
    })
    for (const solidThickness of [null, 1.2, 4]) {
      const built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES, solidThickness }, R, s.model!, 30, middle)
      expect(built.stats.solid).toMatchObject({ onBed: true, subd: false, why: 'their outline turns too tightly for the pipe’s blend', thickness: solidThickness ?? 2.8 })
      const f = await fuseScaffold(tubeMeshes(built.nets, 2).parts, built.plate!.pieces, built.plate!.bed, built.plate!.crumb)
      // One piece: the pipes' folds left crumbs over a thousandth of a mm³ as pieces of their own.
      expect(pieces(f.part)).toBe(1)
      expect(f.pieces).toBe(1)
      expect(f.floating).toBe(0)
      // Flat on the bed at the plate's underside, where the pipes' undersides are.
      expect(lowest(f.part.positions)).toBeCloseTo(-1.4, 4)
    }
  }, 120_000)

  it('finds the bed under a base, but none under a plate that faces up', () => {
    const cup = cadCup({ radius: 30, height: 60, wall: 0 }) as Mesh
    const floor = subMesh(cup, f => faceNormal(cup, f)[2] < -0.99), wall = subMesh(cup, f => Math.abs(faceNormal(cup, f)[2]) < 0.5)
    expect(bedOfPlate(floor, cup, 1.5)).toBeCloseTo(-1.5, 9)
    expect(bedOfPlate(wall, cup, 1.5)).toBeNull()
  })

  it('reads a recipe’s plate thickness, or matches the pipes when it is missing or out of range', () => {
    const read = (solidThickness: unknown) => parseRecipe(JSON.stringify({ ...makeRecipe('t', null, 0.05, []), scaffold: { ...SCAFFOLD_DEFAULTS, solidThickness } })).scaffold?.solidThickness
    expect(read(2.5)).toBe(2.5)
    expect(read(50)).toBeNull()
    expect(read('thick')).toBeNull()
    expect(read(undefined)).toBeNull()
  })
})
