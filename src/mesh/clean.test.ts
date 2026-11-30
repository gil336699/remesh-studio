import { describe, expect, it } from 'vitest'
import { clean, openLength, rimLoops } from './clean'
import { edgeProblems } from './meshCheck'
import { readObj, readStl, weldCorners, ReadError } from './read'
import { exportObj, exportStl, growthRange } from './export'
import { cadCup } from './samples'
import type { Mesh } from './types'

// A closed unit-ish box 20 mm wide, cut into two halves along x = 10 whose seam points are copies 0.01 mm apart.
function crackedBox(gap = 0.01): Mesh {
  const corners: number[] = []
  const quad = (a: number[], b: number[], c: number[], d: number[]) => corners.push(...a, ...b, ...c, ...a, ...c, ...d)
  const half = (x0: number, x1: number, isLeft: boolean) => {
    const L = [x0, 0, 0], R = [x1, 0, 0]
    const p = (x: number[], y: number, z: number) => [x[0], y, z]
    // bottom, top, front, back, and the outer end
    quad(p(L, 0, 0), p(L, 20, 0), p(R, 20, 0), p(R, 0, 0))
    quad(p(L, 0, 20), p(R, 0, 20), p(R, 20, 20), p(L, 20, 20))
    quad(p(L, 0, 0), p(R, 0, 0), p(R, 0, 20), p(L, 0, 20))
    quad(p(L, 20, 0), p(L, 20, 20), p(R, 20, 20), p(R, 20, 0))
    if (isLeft) quad(p(L, 0, 0), p(L, 0, 20), p(L, 20, 20), p(L, 20, 0))
    else quad(p(R, 0, 0), p(R, 20, 0), p(R, 20, 20), p(R, 0, 20))
  }
  half(0, 10, true)
  half(10 + gap, 20, false)
  return weldCorners(corners)
}

describe('reading', () => {
  it('reads binary STL and OBJ to the same welded mesh', () => {
    const cup = cadCup({ radius: 10, height: 10 })
    const stl = readStl(exportStl(cup, 'cup'))
    const obj = readObj(exportObj(cup, { version: '0.1.0', splitLength: 4 }))
    expect(stl.indices.length).toBe(cup.indices.length)
    expect(obj.indices.length).toBe(cup.indices.length)
    expect(stl.positions.length).toBe(cup.positions.length)
    expect(obj.positions.length).toBe(cup.positions.length)
  })
  it('writes the split length into the OBJ header', () => {
    expect(exportObj(cadCup({}), { version: '0.1.0', splitLength: 4 }).split('\n')[0]).toBe('# Remesh Studio 0.1.0, split length 4.00 mm')
  })
  it('refuses a file with no triangles, calmly', () => {
    expect(() => readObj('v 0 0 0\n')).toThrow(ReadError)
    expect(() => readStl(new TextEncoder().encode('solid x\nendsolid x\n').buffer)).toThrow(ReadError)
  })
})

describe('clean', () => {
  it('gives a pinched point a copy per fan, as where two squares touch at a corner (fails if the fans are read from the faces being rewritten)', () => {
    const obj = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv -1 0 0\nv -1 -1 0\nv 0 -1 0\nf 1 2 3\nf 1 3 4\nf 1 5 6\nf 1 6 7\n'
    const { mesh, report } = clean(readObj(obj))
    expect(report.pointsSplit).toBe(1)
    expect(mesh.positions.length / 3).toBe(8)
    expect(rimLoops(mesh).length).toBe(2)
  })

  it('closes a 0.01 mm crack into a watertight solid (fails with no gap tolerance)', () => {
    const box = crackedBox()
    expect(openLength(box)).toBeGreaterThan(0)
    expect(clean(box, 0).report.closed).toBe(false)
    const { mesh, report } = clean(box)
    expect(report.closed).toBe(true)
    expect(report.gapsClosed).toBeGreaterThan(0)
    expect(edgeProblems(mesh.indices)).toBe(0)
  })
  it('leaves a real opening open', () => {
    const { report } = clean(cadCup({ radius: 30, height: 60 }))
    expect(report.closed).toBe(false)
    expect(report.rims).toBe(1)
    expect(report.gapsClosed).toBe(0)
  })
  it('turns a face that faces the wrong way', () => {
    const cup = cadCup({ radius: 30, height: 60, wall: 1.2 })
    const F = cup.indices.slice(); const t = F[1]; F[1] = F[2]; F[2] = t
    const { mesh, report } = clean({ positions: cup.positions, indices: F })
    expect(report.turned).toBe(true)
    expect(edgeProblems(mesh.indices)).toBe(0)
  })
  it('finds the rim of an open cup as one loop', () => {
    const { mesh } = clean(cadCup({ radius: 30, height: 60, segments: 48 }))
    const loops = rimLoops(mesh)
    expect(loops.length).toBe(1)
    expect(loops[0].length).toBe(48)
  })
  it('gives Growth Studio’s range for a model', () => {
    const r = growthRange(63.648)
    expect(r.min).toBeCloseTo(3.18, 2)
    expect(r.max).toBeCloseTo(15.91, 2)
  })
})
