// Two triangles back to back on the same three points enclose nothing. Clean leaves such a pair where it closes the
// gap between two faces a hair apart. Until 1.14.3 the engine split a pair's long edges, which joined the new point to
// the pair's third point by two edges; a collapse then left a point with no triangles, and the engine hung on it, read
// outside its memory, or finished with edges shared by four triangles.
import { describe, expect, it } from 'vitest'
import { remeshApart } from './apart'
import { ball, type BitCase, randomCase } from './bitShapes'
import { remesh, type RemeshResult, type RemeshSettings } from './remesh'
import type { Mesh } from './types'
import { Session } from '../worker/session'

const LIMIT = 15, WAIT = 120_000

// What is wrong with a mesh, and how many back-to-back pairs it has.
function look(m: Mesh) {
  const n = m.positions.length / 3, edges = new Map<number, number>(), faces = new Map<string, number>(), used = new Set<number>()
  let folded = 0
  for (let f = 0; f < m.indices.length; f += 3) {
    const t = Array.from(m.indices.subarray(f, f + 3)), key = [...t].sort((a, b) => a - b).join()
    if (new Set(t).size < 3) folded++
    faces.set(key, (faces.get(key) ?? 0) + 1)
    t.forEach((a, k) => { const b = t[(k + 1) % 3], e = Math.min(a, b) * n + Math.max(a, b); used.add(a); edges.set(e, (edges.get(e) ?? 0) + 1) })
  }
  return { pairs: [...faces.values()].filter(c => c > 1).length, crowdedEdges: [...edges.values()].filter(c => c > 2).length, folded, loosePoints: n - used.size, finite: m.positions.every(Number.isFinite) }
}
const SOUND = { crowdedEdges: 0, folded: 0, loosePoints: 0, finite: true }
const sound = (r: RemeshResult | string, why?: string) => expect(typeof r === 'string' ? r : look(r.mesh), why).toMatchObject(SOUND)

// A pair as large as so many Triangle sizes, alone or beside a ball.
function pair(sizes: number, keepSharp: boolean, beside: boolean): BitCase {
  const a = 5 * sizes, P = [100, 0, 0, 100 + a, 0, 0, 100 + 0.4 * a, 0.9 * a, 0], I = [0, 1, 2, 0, 2, 1]
  if (beside) { const b = ball(20, 3); P.push(...b.positions); I.push(...Array.from(b.indices, v => v + 3)) }
  return { mesh: { positions: Float64Array.from(P), indices: Uint32Array.from(I) }, settings: { size: 5, sharpAngle: 30, keepSharp, keepRims: true }, keep: null }
}

describe('two triangles back to back', () => {
  // The simplest first. 1.14.1 hung on the 1.2 one with sharp edges off, alone, and beside a ball ran out of its memory.
  for (const keepSharp of [true, false]) for (const sizes of [0.5, 1.2, 2, 6]) it(`stay one pair, ${sizes} Triangle sizes long, sharp edges ${keepSharp ? 'kept' : 'off'}`, async () => {
    const [alone, beside] = await remeshApart([pair(sizes, keepSharp, false), pair(sizes, keepSharp, true)], LIMIT)
    for (const [r, triangles] of [[alone, 2], [beside, 958]] as const) {
      sound(r)
      expect(typeof r === 'string' ? r : [look(r.mesh).pairs, r.mesh.indices.length / 3]).toEqual([1, triangles])
    }
  }, WAIT)
})

// Before some remeshes the app splits edges itself. Until 1.14.3 it split a pair too, and the engine refused the model.
describe('a pair the app would split before the remesh', () => {
  const ways: [string, Partial<RemeshSettings>, boolean][] = [
    ['Split long triangles first', { splitLong: true }, false],
    ['Twist', { stretch: { axis: 'z', angle: 0, ratio: 2, twist: 20 } }, false],
    ['Keep as it is, on the pair', {}, true],
  ]
  it.each(ways)('%s leaves it whole', async (_name, more, keep) => {
    const c = pair(6, true, true), s = new Session(remesh)
    s.open(c.mesh, { name: 'p', kind: 'stl', bytes: 0, hash: 'p', units: 'mm' }, 0.05)
    if (keep) s.keep = Uint8Array.from(s.keep, (_, f) => (f < 2 ? 1 : 0))
    await s.remesh({ ...c.settings, ...more })
    expect(look(s.result!)).toMatchObject({ ...SOUND, pairs: 1 })
    expect(s.result!.indices.length / 3).toBeGreaterThan(500)
  })
})

describe('random open shapes with such pairs', () => {
  const shapes: [string, BitCase][] = ([[467, 0], [744, 0], [150, 1e-9], [2221, 1e-6]] as const).map(([seed, thin]) => [`shape ${seed}${thin ? `, needles ${thin} high` : ''}`, randomCase(seed, thin)!])

  it.each(shapes)('%s ends, with a sound mesh', async (_name, c) => {
    expect(look(c.mesh)).toMatchObject(SOUND)
    expect(look(c.mesh).pairs).toBeGreaterThan(0)
    const [r] = await remeshApart([c], LIMIT)
    sound(r)
  }, WAIT)

  it('one after another in the same engine, twice over, end the same both times', async () => {
    const both = [...shapes, ...shapes], out = await remeshApart(both.map(s => s[1]), LIMIT)
    expect(out).toHaveLength(both.length)
    out.forEach((r, i) => sound(r, both[i][0]))
    for (let i = 0; i < shapes.length; i++) expect((out[i + shapes.length] as RemeshResult).mesh).toEqual((out[i] as RemeshResult).mesh)
  }, WAIT)
})
