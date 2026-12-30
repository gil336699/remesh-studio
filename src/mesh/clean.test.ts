import { describe, expect, it } from 'vitest'
import { clean, openLength, rimLoops, unfoldCaps } from './clean'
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

describe('Folded caps (1.6.6)', () => {
  it('unfolds a sliver folded over at a base edge, so the remesh keeps no kink there (fails without unfoldCaps)', async () => {
    // As on PorousPot_body remeshed remeshed.stl: a base-edge point just outside the edge (0.38 mm off a 6 mm edge there, 0.2 mm off a 3 mm edge here), its cap triangle folded
    // up over the base. Remeshed at 32 mm, its two 180° folds were kept as sharp edges: a 3 mm kink among 18 mm edges.
    const cup = cadCup({ radius: 30, height: 40, wall: 0 })
    const P = Array.from(cup.positions), F = Array.from(cup.indices), nv = P.length / 3
    const at = (v: number) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]
    // A base face with an edge on the base's rim (both points at z 0 and radius 30), and the wall face across it.
    let f0 = -1, a = -1, b = -1, x = -1
    for (let f = 0; f < F.length / 3 && f0 < 0; f++) for (let k = 0; k < 3; k++) {
      const [p, q, r] = [F[f * 3 + k], F[f * 3 + (k + 1) % 3], F[f * 3 + (k + 2) % 3]]
      const on = (v: number) => Math.abs(at(v)[2]) < 1e-9 && Math.abs(Math.hypot(at(v)[0], at(v)[1]) - 30) < 1e-6
      if (on(p) && on(q) && Math.abs(at(r)[2]) < 1e-9) { f0 = f; a = p; b = q; x = r; break }
    }
    expect(f0).toBeGreaterThanOrEqual(0)
    const m = [(at(a)[0] + at(b)[0]) / 2, (at(a)[1] + at(b)[1]) / 2], l = Math.hypot(m[0], m[1])
    P.push((m[0] / l) * (l + 0.2), (m[1] / l) * (l + 0.2), 0)
    const c = nv
    F.splice(f0 * 3, 3, a, c, x)
    F.push(c, b, x, a, b, c)
    const broken = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
    const { mesh, report } = clean(broken)
    expect(report.capsUnfolded).toBe(1)
    const { remesh } = await import('./remesh')
    const r = await remesh(mesh, { size: 32, sharpAngle: 30, keepSharp: true, keepRims: true })
    const Q = r.mesh.positions, lens: number[] = []
    for (let i = 0; i < r.features.length; i += 2) {
      const u = r.features[i], w = r.features[i + 1]
      if (Q[u * 3 + 2] < 1 && Q[w * 3 + 2] < 1) lens.push(Math.hypot(Q[u * 3] - Q[w * 3], Q[u * 3 + 1] - Q[w * 3 + 1]))
    }
    lens.sort((p, q) => p - q)
    expect(lens[0]).toBeGreaterThan(0.6 * lens[lens.length >> 1])
  })

  it('the remesh makes no folded sliver along a sharp edge (fails on the 1.6.5 engine, without its flip guard)', async () => {
    // Gil's PorousPot_body, as Remesh Studio exported it at 12 mm (619 triangles): remeshed again at 6 mm, a valence flip
    // joined two neighbouring points on its sharp base edge and laid a wall triangle flat along it, folded over the base.
    const { readFileSync } = await import('node:fs')
    const b = readFileSync('test-fixtures/PorousPot_body remeshed.stl')
    const pot = clean(readStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).mesh
    const { remesh } = await import('./remesh')
    const r = await remesh(pot, { size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })
    expect(unfoldCaps(r.mesh).count).toBe(0)
  })

  it('leaves fair meshes alone', () => {
    for (const mesh of [cadCup({ radius: 30, height: 60, wall: 3 }), crackedBox()]) expect(clean(mesh).report.capsUnfolded).toBe(0)
  })
})

describe('what Clean says about the faces’ sides', () => {
  const tet = (order: number[][]) => ({ positions: Float64Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), indices: Uint32Array.from(order.flat()) })
  it('turns an inside-out solid outward, and says it could', () => {
    const { report } = clean(tet([[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]))
    expect([report.closed, report.turned, report.oriented]).toEqual([true, true, true])
  })
  it('says when a closed surface has no outside (the six-point projective plane)', () => {
    const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 1], [1, 2, 4], [2, 3, 5], [3, 4, 1], [4, 5, 2], [5, 1, 3]]
    const positions = Float64Array.from([0, 0, 5, 10, 0, 0, 3, 9, 1, -8, 6, 2, -8, -6, 3, 3, -9, 4])
    const { report } = clean({ positions, indices: Uint32Array.from(faces.flat()) })
    expect([report.closed, report.oriented]).toEqual([true, false])
  })
})
