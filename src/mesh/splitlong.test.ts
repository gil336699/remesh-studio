import { describe, expect, it } from 'vitest'
import { clean } from './clean'
import { splitLongEdges } from './edit'
import { FaceGrid } from './quality'
import { remesh } from './remesh'
import { cadCup } from './samples'
import { Session, type Remesher } from '../worker/session'
import { readStep } from './stepFixtures'

describe('split long triangles first', () => {
  it('splits a CAD cup’s long slivers without moving the surface', () => {
    const m = clean(cadCup({ radius: 30, height: 60 })).mesh
    const out = splitLongEdges(m, new Uint8Array(m.indices.length / 3), 2)
    expect(out.splits).toBeGreaterThan(0)
    const grid = new FaceGrid(m), P = out.mesh.positions
    let far = 0
    for (let v = 0; v < P.length / 3; v++) far = Math.max(far, grid.nearest([P[3 * v], P[3 * v + 1], P[3 * v + 2]]).distance)
    expect(far).toBeLessThan(1e-9)
  })

  it('never splits a cap through its far corner, which would leave a tiny edge (fails without the cap rule)', () => {
    // A 40 mm edge whose far corner sits 0.1 mm off its middle.
    const m = { positions: Float64Array.from([0, 0, 0, 40, 0, 0, 20, 0.1, 0]), indices: Uint32Array.from([0, 1, 2]) }
    const out = splitLongEdges(m, new Uint8Array(1), 2), P = out.mesh.positions, F = out.mesh.indices
    // No split joins a midpoint to the far corner 0.1 mm away: every edge stays longer than a fifth of the size.
    let shortest = Infinity
    for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
      const a = F[f + k], b = F[f + (k + 1) % 3]
      shortest = Math.min(shortest, Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]))
    }
    expect(out.splits).toBeGreaterThan(0)
    expect(shortest).toBeGreaterThan(0.4)
  })

  it('lets a CAD cup whose slivers run away at 0.9 mm finish (fails without the splits)', async () => {
    const m = clean(cadCup({ radius: 30, height: 60, wall: 1.2, taper: 5 })).mesh
    const out = await remesh(splitLongEdges(m, new Uint8Array(m.indices.length / 3), 0.9).mesh, { size: 0.9, sharpAngle: 30, keepSharp: true, keepRims: true })
    expect(out.mesh.indices.length / 3).toBeGreaterThan(100_000)
  }, 120_000)

  it('tries once more with long triangles split when a remesh runs away, and records it', async () => {
    const calls: boolean[] = []
    const fake: Remesher = async (mesh, settings) => {
      calls.push(!!settings.splitLong)
      if (calls.length === 1) throw new Error('The remesh kept adding points, far past the 500 this model should need, and was stopped.')
      return { mesh: { positions: mesh.positions, indices: mesh.indices }, sources: Int32Array.from({ length: mesh.positions.length / 3 }, (_, i) => i), sharpEdges: 0, borderEdges: 0, ms: 1, features: new Uint32Array(0) }
    }
    const s = new Session(fake)
    s.open(await readStep('prism-a'), { name: 'p', kind: 'step', bytes: 0, hash: 'p', units: 'mm' }, 0.05)
    const r = await s.remesh({ size: 4, sharpAngle: 30, keepSharp: true, keepRims: true })
    expect(calls).toEqual([false, true])
    expect(r.retried).toBe(true)
    expect(s.steps[s.steps.length - 1]).toMatchObject({ type: 'remesh', settings: { splitLong: true } })
  })
})
