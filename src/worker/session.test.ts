import { describe, expect, it } from 'vitest'
import { readStep } from '../mesh/stepFixtures'
import { cadShape } from '../mesh/cad'
import { meshHash } from '../mesh/hash'
import { makeRecipe, parseRecipe, stepName } from '../mesh/recipe'
import { rimLoops } from '../mesh/clean'
import type { Mesh } from '../mesh/types'
import { Session } from './session'
import { SCAFFOLD_DEFAULTS } from '../scaffold/build'
import { cadCup, openSquareSheet } from '../mesh/samples'
import { centroid, splitKeptEdges } from '../mesh/edit'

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

  it('a run that ends with Make solid still gives its remesh to the page (fails if an edit always drops it)', async () => {
    const s = await session('prism-a')
    await s.remesh(SETTINGS)
    s.select('cad', { face: topFace(s.model!) }); s.edit('solid')
    const again = await session('prism-a')
    const report = await again.run(parseRecipe(JSON.stringify(makeRecipe('test', s.source, s.gap, s.steps))))
    expect(again.result).not.toBeNull()
    expect(report.remeshed!.out.mesh).toBe(again.result)
    // An edit that changes the model still drops it.
    s.select('cad', { face: frontFace(s.model!) }); s.edit('keep')
    const third = await session('prism-a')
    expect((await third.run(makeRecipe('test', s.source, s.gap, s.steps))).remeshed).toBeNull()
    expect(third.result).toBeNull()
  })

  it('Undo after Run the rest takes its remesh back (fails if the run’s remesh counts as there before)', async () => {
    const { recipe } = await record()
    const s = await session('prism-a')
    s.select('cad', { face: topFace(s.model!) }); s.edit('delete')
    const model = s.model
    await s.run(recipe, 2)
    expect(s.result).not.toBeNull()
    s.undo()
    expect(s.result).toBeNull()
    expect(s.model).toBe(model)
    // A remesh made by hand after the run stands across its undo, and so does one that a run of only Make solid found.
    await s.run(recipe, 2); await s.remesh({ ...SETTINGS, size: 5 }); s.undo()
    expect(s.result).not.toBeNull()
    // A remesh made before, and not by a run, stands across the undo of Make solid, as before.
    await s.remesh(SETTINGS)
    s.select('cad', { face: frontFace(s.model!) }); s.edit('solid'); s.undo()
    expect(s.result).not.toBeNull()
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

  it('refuses steps with wrong types or missing picks before running anything (fails without the checks)', () => {
    const base = makeRecipe('x', null, 0.05, [])
    const bad = (steps: unknown[]) => () => parseRecipe(JSON.stringify({ ...base, steps }))
    expect(bad([{ type: 'remesh', settings: { size: '4' } }])).toThrow(/Step 1 .*Triangle size/)
    expect(bad([{ type: 'delete' }])).toThrow(/Step 1 .*no faces picked/)
    expect(bad([{ type: 'keep', picks: [{ op: 'flat', add: true }] }])).toThrow(/flat-area pick/)
    expect(bad([{ type: 'keep', picks: [{ op: 'brush', faces: ['a'], model: 'x' }] }])).toThrow(/brush pick/)
    // A hand-written remesh step gets the app's defaults, not undefined.
    const ok = parseRecipe(JSON.stringify({ ...base, steps: [{ type: 'remesh', settings: { size: 4 } }] }))
    expect(ok.steps[0]).toEqual({ type: 'remesh', settings: { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true, cadBorders: false, splitLong: false } })
  })

  it('makes a run one undo step, back to the model before the run (fails if each step adds one)', async () => {
    const { recipe } = await record()
    const s = await session('prism-a')
    const before = s.model
    await s.run(recipe)
    expect(s.history.length).toBe(1)
    s.undo()
    expect(s.model).toBe(before)
  })

  it('keeps the Scaffold settings, Self-supporting and its Least angle included, and checks a hand-edited block (1.7)', () => {
    const scaffold = { ...SCAFFOLD_DEFAULTS, sizes: { node: 1.5, strut: 1.5, end: 1.5 }, selfSupport: false, leastAngle: 22 }
    const back = parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, [], scaffold)))
    expect(back.scaffold).toEqual(scaffold)
    // Sizes left to fit the cells save as null; out-of-range or wrong-typed fields fall back to the defaults.
    const edited = parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), scaffold: { ...scaffold, sizes: null, leastAngle: 90, selfSupport: 'yes', kind: 'lattice' } }))
    expect(edited.scaffold).toMatchObject({ sizes: null, leastAngle: SCAFFOLD_DEFAULTS.leastAngle, selfSupport: SCAFFOLD_DEFAULTS.selfSupport, kind: 'cells' })
    // A recipe from before 1.7 has no Scaffold block, and opens without one.
    expect(parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, []))).scaffold).toBeUndefined()
  })

  it('refuses a file that isn’t a recipe, calmly', () => {
    expect(() => parseRecipe('{"schema":"other"}')).toThrow(/not a Remesh Studio recipe/)
    expect(() => parseRecipe('nope')).toThrow(/isn’t JSON/)
    expect(() => parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), version: 9 }))).toThrow(/newer Remesh Studio/)
  })
})

describe('edits', () => {
  it('brushes the large face under the pointer even when its corners and centre are out of reach (fails without the face)', async () => {
    const s = await session('prism-a')
    const front = frontFace(s.model!)
    s.select('brush', { point: [12, 0, 10], radius: 1, face: front })
    expect(s.selection[front]).toBe(1)
  })

  it('refuses to delete every face, and a failed edit leaves no undo step', async () => {
    const s = await session('prism-a')
    s.select('invert')
    expect(() => s.edit('delete')).toThrow(/every face/)
    expect(s.history.length).toBe(0)
  })

  it('remeshes Twist on a model with no wall as Stretched, and records it so; with Twist a runaway isn’t tried again, as Twist splits long slivers already (1.14)', async () => {
    const st = { axis: 'z' as const, angle: 0, ratio: 2.5, twist: 20 }
    const sheet = new Session()
    sheet.open(openSquareSheet(40, 20), source('sheet'), 0.05)
    const { settings } = await sheet.remesh({ ...SETTINGS, stretch: st })
    expect(settings.stretch).toEqual({ axis: 'z', angle: 0, ratio: 2.5 })
    expect(stepName(sheet.steps[sheet.steps.length - 1])).not.toMatch(/twist/)
    let calls = 0
    const runaway = (async () => { calls++; throw new Error('The remesh kept adding points and was stopped.') }) as unknown as ConstructorParameters<typeof Session>[0]
    for (const [twist, tries] of [[20, 1], [0, 2]]) {
      calls = 0
      const cup = new Session(runaway)
      cup.open(cadCup({ radius: 40, height: 100 }), { ...source('cup'), kind: 'stl' }, 0.05)
      await expect(cup.remesh({ ...SETTINGS, size: 8, stretch: { ...st, twist } })).rejects.toThrow(/kept adding points/)
      expect(calls).toBe(tries)
    }
  })

  it('refuses a Triangle size too small for the browser before the engine runs out of memory', async () => {
    const s = await session('prism-a')
    await expect(s.remesh({ ...SETTINGS, size: 0.02 })).rejects.toThrow(/more than the browser can hold/)
  })

  it('deletes faces that leave a pinched point, as two opposite corners of a sheet (fails if the fans are read from the faces being rewritten)', () => {
    const s = new Session()
    s.open(openSquareSheet(40, 20), source('sheet'), 0.05)
    const m = s.model!, nf = m.indices.length / 3, sel = new Uint8Array(nf)
    let cx = 0, cy = 0
    for (let i = 0; i < m.positions.length; i += 3) { cx += m.positions[i]; cy += m.positions[i + 1] }
    cx /= m.positions.length / 3; cy /= m.positions.length / 3
    for (let f = 0; f < nf; f++) { const c = centroid(m, f); if (Math.hypot(c[0] - cx, c[1] - cy) < 6 && (c[0] - cx) * (c[1] - cy) > 0) sel[f] = 1 }
    s.selection = sel
    expect(s.edit('delete')).toMatch(/^Deleted/)
    expect(s.model!.indices.length / 3).toBe(nf - sel.reduce((a, b) => a + b, 0))
  })
})

describe('keep as it is beside long CAD faces', () => {
  it('remeshes the walls beside a kept CAD bottom to the size, and keeps the bottom exactly flat (fails without splitting kept edges)', async () => {
    const s = await session('prism-a')
    const m = s.model!, nf = m.indices.length / 3
    const bottom = [...Array(nf).keys()].find(f => [0, 1, 2].every(c => Math.abs(m.positions[3 * m.indices[3 * f + c] + 2]) < 1e-9))!
    s.select('flat', { face: bottom }); s.edit('keep')
    const { out } = await s.remesh({ ...SETTINGS, size: 1.7 })
    const P = out.mesh.positions, I = out.mesh.indices
    let longest = 0
    for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) {
      const a = I[f + k], b = I[f + (k + 1) % 3]
      longest = Math.max(longest, Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]))
    }
    expect(longest).toBeLessThan(1.7 * 1.25)   // 0.4.2 left 44.7 mm wall edges
    for (let v = 0; v < P.length / 3; v++) if (Math.abs(P[3 * v + 2]) < 0.01) expect(P[3 * v + 2]).toBe(0)
  })

  it('leaves a kept CAD needle unsplit, since splitting it only makes more needles', () => {
    // A 40 mm needle 0.2 mm wide, kept, beside a well-shaped face.
    const m = { positions: Float64Array.from([0, 0, 0, 40, 0, 0, 20, 0.2, 0, 20, -20, 0]), indices: Uint32Array.from([0, 1, 2, 1, 0, 3]) }
    const out = splitKeptEdges(m, Uint8Array.from([1, 0]), 4)
    // The needle is still one triangle on its own three corners; only the other face's edges were split.
    const faces = [...Array(out.mesh.indices.length / 3).keys()].map(f => [...out.mesh.indices.slice(3 * f, 3 * f + 3)].sort().join(','))
    expect(faces).toContain('0,1,2')
    expect(out.keep.reduce((a, b) => a + b, 0)).toBe(1)
    expect(out.splits).toBeGreaterThan(0)
  })
})

describe('1.0 guards', () => {
  it('refuses to remesh with every face kept, which the engine would remesh freely (fails without the guard)', async () => {
    const s = await session('prism-a')
    s.select('invert'); s.edit('keep')
    await expect(s.remesh(SETTINGS)).rejects.toThrow(/Every face is kept/)
  })

  it('stops a recipe whose Triangle size is below the smallest for the model', async () => {
    const s = await session('prism-a')
    const report = await s.run(makeRecipe('x', null, 0.05, [{ type: 'remesh', settings: { ...SETTINGS, size: 0.1 } }]))
    expect(report.stoppedAt).toBe(0)
    expect(report.message).toMatch(/below the smallest Triangle size/)
  })
})

describe('units', () => {
  it('reads an STL’s numbers in cm: ten times the size, the same triangles, undoable, and recorded in the recipe', async () => {
    const s = new Session()
    s.open(openSquareSheet(4, 4), { ...source('sheet'), kind: 'stl' }, 0.05)
    const size = (m: Mesh) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < m.positions.length; i += 3) { lo = Math.min(lo, m.positions[i]); hi = Math.max(hi, m.positions[i]) } return hi - lo }
    const before = size(s.model!), tris = s.model!.indices.length
    s.setUnits('cm')
    expect(size(s.model!)).toBeCloseTo(10 * before, 9)
    expect(s.model!.indices.length).toBe(tris)
    expect(s.steps).toEqual([{ type: 'units', unit: 'cm' }])
    s.undo()
    expect(size(s.model!)).toBeCloseTo(before, 9)
    expect(s.unit).toBe('mm')
    // Run again from the file as opened, the recipe reads it in cm.
    const again = new Session()
    again.open(openSquareSheet(4, 4), { ...source('sheet'), kind: 'stl' }, 0.05)
    await again.run(parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, [{ type: 'units', unit: 'cm' }]))))
    expect(size(again.model!)).toBeCloseTo(10 * before, 9)
  })
})

describe('units after a restart', () => {
  it('keeps the unit when a restarted worker is given the session back (fails if restore drops it)', () => {
    const s = new Session()
    s.open(openSquareSheet(4, 4), { ...source('sheet'), kind: 'stl' }, 0.05)
    s.setUnits('cm')
    const again = new Session()
    again.restore({ unit: s.unit, opened: s.opened!, model: s.model!, result: null, flagged: [], keep: s.keep, sizes: s.sizes, solid: s.solid, steps: s.steps, size: 4, source: s.source, gap: s.gap })
    expect(again.unit).toBe('cm')
    again.setUnits('inch')
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < again.model!.positions.length; i += 3) { lo = Math.min(lo, again.model!.positions[i]); hi = Math.max(hi, again.model!.positions[i]) }
    expect(hi - lo).toBeCloseTo(4 * 25.4, 6)
  })

  it('keeps every mark on the faces: kept, sizes and solid', () => {
    const s = new Session()
    s.open(openSquareSheet(4, 4), { ...source('sheet'), kind: 'stl' }, 0.05)
    s.select('brush', { point: [0, 0, 0], radius: 0.1, face: 0 }); s.edit('solid'); s.edit('finer')
    const again = new Session()
    again.restore({ unit: s.unit, opened: s.opened!, model: s.model!, result: null, flagged: [], keep: s.keep, sizes: s.sizes, solid: s.solid, steps: s.steps, size: 4, source: s.source, gap: s.gap })
    expect(again.solid[0]).toBe(1)
    expect([...again.solid]).toEqual([...s.solid])
    expect([...again.sizes]).toEqual([...s.sizes])
  })

  it('refuses a unit for a STEP file, which carries its own', async () => {
    const s = await session('prism-a')
    expect(() => s.setUnits('cm')).toThrow(/STEP file carries its units/)
  })
})

describe('units before Clean', () => {
  it('reads a model exported 1,000 times too small in m as if opened at its real size (fails if Clean ran at the tiny size)', () => {
    const cup = cadCup({ radius: 30, height: 60 }), tiny = { positions: cup.positions.map(x => x / 1000), indices: cup.indices }
    const right = new Session(); right.open(cup, { ...source('cup'), kind: 'stl' }, 0.05)
    const s = new Session(); s.open(tiny, { ...source('cup'), kind: 'stl' }, 0.05)
    expect(s.model!.indices.length).toBeLessThan(right.model!.indices.length) // the 0.05 mm gap tolerance joined detail
    s.setUnits('m')
    expect(s.model!.indices.length).toBe(right.model!.indices.length)
    expect(s.report!.points).toBe(right.report!.points)
  })
})

describe('1.2: painted sizes, Graded and Stretched in recipes', () => {
  it('paints a CAD face finer, records it, and a saved recipe runs to the same mesh (fails if sizes are ignored)', async () => {
    const s = await session('prism-a')
    s.select('cad', { face: topFace(s.model!) }); expect(s.edit('finer')).toMatch(/: triangles 2 times smaller/)
    const graded = { ...SETTINGS, size: 3, graded: { minSize: 0.5, error: 0.05 } }
    const painted = await s.remesh(graded)
    const recipe = parseRecipe(JSON.stringify(makeRecipe('test', s.source, s.gap, s.steps)))
    expect(recipe.steps.map(x => x.type)).toEqual(['finer', 'remesh'])
    // The painted factor is the session's, not saved in the remesh step.
    expect(JSON.stringify(recipe.steps[1])).not.toMatch(/factor/)
    const b = await session('prism-a'), ran = await b.run(recipe)
    expect(ran.remeshed!.out.mesh.indices.length).toBe(painted.out.mesh.indices.length)
    // Unpainted, the same remesh makes fewer triangles.
    const c = await session('prism-a'), plain = await c.remesh(graded)
    expect(plain.out.mesh.indices.length).toBeLessThan(0.9 * painted.out.mesh.indices.length)
  }, 60_000)
  it('carries painted sizes through a delete and an undo', async () => {
    const s = await session('prism-a')
    s.select('cad', { face: frontFace(s.model!) }); s.edit('coarser')
    const before = s.sizes.filter(l => l > 0).length
    // The selection stays after a size edit, so clear it before picking what to delete.
    s.select('clear'); s.select('cad', { face: topFace(s.model!) }); s.edit('delete')
    expect(s.sizes.length).toBe(s.model!.indices.length / 3)
    expect(s.sizes.filter(l => l > 0).length).toBe(before)
    // One undo goes back to before the delete, with the painted faces as they were (fails if undo drops sizes).
    s.undo()
    expect(s.sizes.length).toBe(s.model!.indices.length / 3)
    expect(s.sizes.filter(l => l > 0).length).toBe(before)
    s.undo(true)
    expect(s.sizes.filter(l => l > 0).length).toBe(before)
    s.undo(); s.undo()
    expect(s.sizes.some(l => l)).toBe(false)
  })
  it('reads a 1.1 recipe as an even remesh, and a Stretched step back as it was', () => {
    const old = makeRecipe('test', null, 0.05, [{ type: 'remesh', settings: SETTINGS }])
    const r = parseRecipe(JSON.stringify(old)).steps[0]
    expect(r.type === 'remesh' && !r.settings.graded && !r.settings.stretch).toBe(true)
    const st = makeRecipe('test', null, 0.05, [{ type: 'remesh', settings: { ...SETTINGS, stretch: { axis: 'y', angle: 30, ratio: 2.5 } } }])
    const back = parseRecipe(JSON.stringify(st)).steps[0]
    expect(back.type === 'remesh' && back.settings.stretch).toEqual({ axis: 'y', angle: 30, ratio: 2.5 })
    const bad = makeRecipe('test', null, 0.05, [{ type: 'remesh', settings: { ...SETTINGS, stretch: { axis: 'w' as 'x', angle: 0, ratio: 3 } } }])
    expect(() => parseRecipe(JSON.stringify(bad))).toThrow(/Stretched remesh without its direction/)
  })
  it('drops the last remesh when sizes are painted, so Export can’t write a stale one (fails if the result stays)', async () => {
    const s = await session('prism-a')
    await s.remesh(SETTINGS)
    expect(s.result).not.toBeNull()
    s.select('cad', { face: topFace(s.model!) }); s.edit('finer')
    expect(s.result).toBeNull()
  })
  it('paints sizes beside kept faces: the points their split adds take a factor, and the remesh runs graded', async () => {
    const s = await session('prism-a')
    s.select('cad', { face: frontFace(s.model!) }); s.edit('keep')
    s.select('clear'); s.select('cad', { face: topFace(s.model!) }); s.edit('finer')
    const r = await s.remesh({ ...SETTINGS, size: 3, graded: { minSize: 0.6, error: 0.05 } })
    expect(r.out.mesh.indices.length).toBeGreaterThan(0)
    expect(r.check.flagged.length).toBe(0)
  }, 60_000)
  it('records nothing when Finer is pressed past the finest (fails if each press adds a step)', async () => {
    const s = await session('prism-a')
    s.select('cad', { face: topFace(s.model!) }); s.edit('finer'); s.edit('finer')
    const steps = s.steps.length, undos = s.history.length
    expect(() => s.edit('finer')).toThrow(/already at the finest/)
    expect(s.steps.length).toBe(steps)
    expect(s.history.length).toBe(undos)
  })
})

describe('cells of their own (Scaffold)', () => {
  it('remeshes the model for the cells, stretched, and leaves the remesh, its steps and its size as they were', async () => {
    const s = new Session()
    s.open(cadCup({ radius: 20, height: 40, wall: 0 }), { name: 'cup', kind: 'sample', bytes: 0, hash: 'cup', units: 'mm' }, 0.05)
    await s.remesh(SETTINGS)
    const before = meshHash(s.result!), steps = JSON.stringify(s.steps), size = s.resultSize
    const cells = await s.cellMesh({ ...SETTINGS, size: 4, stretch: { axis: 'z', angle: 0, ratio: 3 } })
    expect(meshHash(s.result!)).toBe(before)
    expect(JSON.stringify(s.steps)).toBe(steps)
    expect(s.resultSize).toBe(size)
    // Stretched 3 times along Z: its edges along Z are much longer than across it.
    let along = 0, across = 0, na = 0, nc = 0
    const P = cells.positions, F = cells.indices
    for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
      const a = F[f + k] * 3, b = F[f + (k + 1) % 3] * 3, dz = Math.abs(P[a + 2] - P[b + 2]), dxy = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1])
      if (dz > 2 * dxy) { along += dz; na++ } else if (dxy > 2 * dz) { across += dxy; nc++ }
    }
    expect(along / na).toBeGreaterThan(1.8 * (across / nc))
  })
})

