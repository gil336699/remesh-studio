import { describe, expect, it } from 'vitest'
import { cadShape, cleanWithCad, findCadFace } from './cad'
import { remesh } from './remesh'
import { readStep, readStepRaw } from './stepFixtures'
import type { Mesh } from './types'

const topOf = (m: Mesh) => [...new Set(m.cad!)].find(id => cadShape(m, id)!.normal[2] > 0.99)!

describe('STEP', () => {
  it('reads a STEP prism as one closed body, keeping a CAD face number for every triangle', async () => {
    const raw = await readStepRaw('prism-a')
    expect(raw.cadFaces).toBe(7)
    const { mesh, report } = cleanWithCad(raw, 0.05)
    expect(report.closed).toBe(true)
    expect(mesh.cad!.length).toBe(mesh.indices.length / 3)
    expect(new Set(mesh.cad).size).toBe(7)
    expect(cadShape(mesh, topOf(mesh))!.area).toBeCloseTo(1200, 6)
  })

  it('finds a CAD face again by its shape after the file changes and its faces are numbered anew (fails if matched by number)', async () => {
    const a = await readStep('prism-a'), b = await readStep('prism-b')
    const want = cadShape(a, topOf(a))!
    const found = findCadFace(b, want)
    expect(found).toBe(topOf(b))
    expect(found).not.toBe(topOf(a)) // prism-b lists its faces in the other order
  })

  it('keeps a CAD face border that meets flat as a line of edges (fails without CAD face borders)', async () => {
    const m = await readStep('prism-a')
    const onBorder = async (cadBorders: boolean) => {
      const out = await remesh(m, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true, cadBorders })
      const P = out.mesh.positions
      let n = 0
      for (let v = 0; v < P.length / 3; v++) if (Math.abs(P[3 * v] - 20) < 1e-6 && Math.abs(P[3 * v + 1]) < 1e-6) n++
      return n
    }
    // The front wall's border at x = 20 runs 20 mm up: with borders kept, points line it at most 4 mm apart.
    expect(await onBorder(true)).toBeGreaterThanOrEqual(6)
    expect(await onBorder(false)).toBeLessThan(6)
  })

  it('splits the edges beside a locked corner (fails if new edges to corners are locked)', async () => {
    // The prism's bottom front edge is a sharp line between corners (0, 20 and 40 mm along x); its edges must come out
    // no longer than the Triangle size.
    const m = await readStep('prism-a')
    const out = await remesh(m, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true })
    const P = out.mesh.positions, I = out.mesh.indices
    const onLine = (v: number) => Math.abs(P[3 * v + 1]) < 1e-6 && Math.abs(P[3 * v + 2]) < 1e-6
    let longest = 0
    for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) {
      const a = I[f + k], b = I[f + (k + 1) % 3]
      if (onLine(a) && onLine(b)) longest = Math.max(longest, Math.abs(P[3 * a] - P[3 * b]))
    }
    expect(longest).toBeGreaterThan(0)
    expect(longest).toBeLessThanOrEqual(4)
  })
})
