import { describe, expect, it } from 'vitest'
import { faceNormal } from '../mesh/quality'
import { cadCup } from '../mesh/samples'
import { readStepRaw } from '../mesh/stepFixtures'
import type { Mesh } from '../mesh/types'
import { Session } from '../worker/session'
import { buildScaffold, SCAFFOLD_DEFAULTS } from './build'
import { fuseScaffold } from './fuse'
import { patchPieces } from './plate'
import { solidOn } from './solid'
import { tubeMeshes } from './tubes'

type Part = { positions: Float32Array; indices: Uint32Array }
const SIZES = { node: 1.6, strut: 1.4, end: 1.4 }
// A 60 mm cup, its floor painted Solid on the model, remeshed at 6 mm; which: the remesh's floor triangles to keep.
async function cup(which: (c: number[]) => boolean = () => true) {
  const s = new Session()
  s.open(cadCup({ radius: 30, height: 60, wall: 0 }), { name: 'cup', kind: 'stl', bytes: 0, hash: 'cup', units: 'mm' }, 0.05)
  const m = s.model!, floor = [...Array(m.indices.length / 3).keys()].find(f => faceNormal(m, f)[2] < -0.99)!
  s.select('flat', { face: floor }); s.edit('solid')
  await s.remesh({ size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })
  const R = s.result!, at = (f: number) => [0, 1, 2].map(k => (R.positions[3 * R.indices[3 * f] + k] + R.positions[3 * R.indices[3 * f + 1] + k] + R.positions[3 * R.indices[3 * f + 2] + k]) / 3)
  return { s, solidFaces: solidOn(m, s.solid, R).map((x, f) => (x && which(at(f)) ? 1 : 0)), at }
}
const pieces = (p: Part) => {
  const par = Int32Array.from({ length: p.positions.length / 3 }, (_, i) => i)
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x] } return x }
  for (let t = 0; t < p.indices.length; t += 3) { const a = find(p.indices[t]); par[find(p.indices[t + 1])] = a; par[find(p.indices[t + 2])] = a }
  return new Set(Array.from(p.indices, v => find(v))).size
}
// The heights of the shell's points from `lo` to `hi` mm off the Z axis, to 4 decimals.
const heights = (p: Part, lo: number, hi: number) => {
  const z = new Set<string>()
  for (let i = 0; i < p.positions.length; i += 3) { const r = Math.hypot(p.positions[i], p.positions[i + 1]); if (r > lo && r < hi) z.add(p.positions[i + 2].toFixed(4)) }
  return [...z].sort()
}
// A patch from 2D triangles, each point at height z(x).
const patch = (P: number[][], T: number[][], z = (x: number) => 0 * x): Mesh => ({ positions: Float64Array.from(P.flatMap(([x, y]) => [x, y, z(x)])), indices: Uint32Array.from(T.flat()) })

describe('Solid faces built into the pipes’ SubD (1.13)', () => {
  it('reads a flat patch’s outline: outer loop first, holes after, inward normals into the patch', () => {
    // A 10 mm square with a 4 mm square hole: 8 points, 8 triangles.
    const P = [[0, 0], [10, 0], [10, 10], [0, 10], [3, 3], [7, 3], [7, 7], [3, 7]]
    const T = [[0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
    const got = patchPieces(patch(P, T))
    if (typeof got === 'string') throw new Error(got)
    expect(got).toHaveLength(1)
    const [outer, hole] = got[0].loops
    expect(got[0].loops).toHaveLength(2)
    expect(Math.abs(outer.area)).toBeCloseTo(100, 9)
    expect(Math.abs(hole.area)).toBeCloseTo(16, 9)
    expect(outer.length).toBeCloseTo(40, 9)
    // Inward is into the patch: toward the middle from the outer loop's corners, away from it from the hole's (the
    // loops are in the piece's own plane, so its middle is measured there).
    const { o, e1, e2 } = got[0], d = [5 - o[0], 5 - o[1], -o[2]], mid = [e1, e2].map(e => d[0] * e[0] + d[1] * e[1] + d[2] * e[2])
    const off = (L: typeof outer, i: number, s: number) => Math.hypot(L.P[i][0] + s * L.inward[i][0] - mid[0], L.P[i][1] + s * L.inward[i][1] - mid[1])
    for (let i = 0; i < 4; i++) {
      expect(off(outer, i, 0.1)).toBeLessThan(off(outer, i, 0) - 0.09)
      expect(off(hole, i, 0.1)).toBeGreaterThan(off(hole, i, 0) + 0.09)
    }
    // Tilted as a whole it is still flat; folded 10° down the middle, it can't be built in.
    expect(typeof patchPieces(patch(P, T, x => 0.3 * x))).not.toBe('string')
    expect(patchPieces(patch(P, T, x => Math.tan(Math.PI / 18) * Math.abs(x - 5)))).toBe('they aren’t flat')
    // Nor can a 3 mm square of 1 mm squares without its middle and a corner, whose hole meets the outside at a point.
    const G = [...Array(16).keys()].map(i => [i % 4, Math.floor(i / 4)]), sq: number[][] = []
    for (const [i, j] of [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2]]) { const a = 4 * j + i; sq.push([a, a + 1, a + 5], [a, a + 5, a + 4]) }
    expect(patchPieces(patch(G, sq))).toBe('their outline touches itself at a point')
  })

  it('builds a cup’s floor into the pipes: one closed piece, flat on the bed and flat on top, at any thickness', async () => {
    const { s, solidFaces } = await cup()
    for (const [solidThickness, top] of [[null, 1.4], [1.2, 0.29], [4, 3.09]] as const) {
      const built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES, solidThickness }, s.result!, s.model!, 30, solidFaces)
      // Matching the pipes, 1.65 strut radii from the bed up: its top level with the ring's.
      expect(built.stats.solid).toMatchObject({ onBed: true, subd: true })
      expect(built.stats.solid!.thickness).toBeCloseTo(solidThickness ?? 2.31, 9)
      expect(built.plate!.pieces).toHaveLength(0)
      expect(built.nets.plate).toMatchObject({ dropped: expect.any(Number) })
      expect(built.nets.filter(n => n.ahead === 1)).toHaveLength(1)
      const f = await fuseScaffold(tubeMeshes(built.nets, 2).parts, built.plate!.pieces, built.plate!.bed, built.plate!.crumb)
      expect(pieces(f.part)).toBe(1)
      expect(f.pieces).toBe(1)
      expect(f.floating).toBe(0)
      // The bed is cut 0.35 strut radii above the pipes' undersides (1.12: at them, -1.4).
      expect(built.plate!.bed).toBeCloseTo(-0.91, 9)
      let lo = Infinity
      for (let i = 2; i < f.part.positions.length; i += 3) lo = Math.min(lo, f.part.positions[i])
      expect(lo).toBeCloseTo(-0.91, 5)
      // Its middle is flat at its top (the bed's cut face has no points there).
      expect(heights(f.part, 0, 20)).toEqual([top.toFixed(4)])
      // The bed's edge: the ring's foot, 0.7 to 1 mm past the floor's outline, every 5° round.
      const most = new Array(72).fill(0)
      for (let i = 0; i < f.part.positions.length; i += 3) {
        const [x, y, z] = [f.part.positions[i], f.part.positions[i + 1], f.part.positions[i + 2]]
        if (z < lo + 1e-3) { const k = Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 72) % 72; most[k] = Math.max(most[k], Math.hypot(x, y)) }
      }
      expect(Math.min(...most)).toBeGreaterThan(30.6)
      expect(Math.max(...most)).toBeLessThan(31.1)
    }
  }, 120_000)

  it('builds a ring-shaped floor in, its hole’s pipes joined to it: one piece, flat between the two rings', async () => {
    const { s, solidFaces } = await cup(c => Math.hypot(c[0], c[1]) > 12)
    const built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES }, s.result!, s.model!, 30, solidFaces)
    expect(built.stats.solid).toMatchObject({ subd: true })
    const c = built.nets.curves!
    expect(c.x.filter((x, i) => Math.hypot(x, c.y[i]) < 10).length).toBeGreaterThan(10)
    const f = await fuseScaffold(tubeMeshes(built.nets, 2).parts, built.plate!.pieces, built.plate!.bed, built.plate!.crumb)
    expect(pieces(f.part)).toBe(1)
    expect(f.pieces).toBe(1)
    expect(heights(f.part, 19, 23)).toEqual(['1.4000'])
  }, 120_000)

  it('fuses faces it can’t build in as 1.12 did, and says why', async () => {
    const { s, at } = await cup()
    const wall = new Uint8Array(s.result!.indices.length / 3).map((_, f) => { const c = at(f); return c[2] > 20 && c[2] < 35 && c[0] > 0 ? 1 : 0 })
    const built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: SIZES }, s.result!, s.model!, 30, wall)
    expect(built.stats.solid).toMatchObject({ onBed: false, subd: false, why: 'they aren’t flat', thickness: 2.8 })
    expect(built.nets.plate).toEqual({ fail: 'they aren’t flat' })
    expect(built.plate!.pieces.length).toBeGreaterThan(0)
    const f = await fuseScaffold(tubeMeshes(built.nets, 2).parts, built.plate!.pieces, built.plate!.bed, built.plate!.crumb)
    expect(f.pieces).toBe(1)
  }, 120_000)

  it('unites a net’s overlapping pieces: one mesh of two boxes that overlap fuses to one solid', async () => {
    // Manifold's union of one mesh keeps its pieces apart where they overlap, so each net is split into its pieces
    // first (a short pipe of its own over a plate built into the SubD stayed a piece of its own).
    const box = (o: number) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => [o + 2 * (i & 1), o + (i & 2), o + (i & 4) / 2])
    const T = [[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]]
    const part = { name: 'Scaffold', positions: Float32Array.from([...box(0), ...box(1)]), indices: Uint32Array.from([...T.flat(), ...T.flat().map(v => v + 8)]) }
    const f = await fuseScaffold([part], [], null, 0)
    expect(f.pieces).toBe(1)
    expect(pieces(f.part)).toBe(1)
  })

  it('on Gil’s Vpenholder_2, the floor rolls into the ring with no crease and no triangle folded over', async () => {
    // As Gil built it on 7 December 2026: 1.12 joined the plate with creases of up to 78° (236 edges past 60°), where
    // he saw lens shapes and hard edges.
    const s = new Session()
    s.open(await readStepRaw('Vpenholder_2'), { name: 'Vpenholder_2.step', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const m = s.model!, floor = [...Array(m.indices.length / 3).keys()].find(f => faceNormal(m, f)[2] < -0.99)!
    s.select('flat', { face: floor }); s.edit('solid')
    await s.remesh({ size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 }, aligned: true, rule: { angle: 45, span: 7.5 } })
    const R = s.result!
    let z0 = Infinity
    for (let i = 2; i < R.positions.length; i += 3) z0 = Math.min(z0, R.positions[i])
    const r = 1.5, built = buildScaffold({ ...SCAFFOLD_DEFAULTS, sizes: { node: r, strut: r, end: r } }, R, m, 60, solidOn(m, s.solid, R))
    expect(built.stats.solid).toMatchObject({ subd: true, onBed: true })
    const f = await fuseScaffold(tubeMeshes(built.nets, 2).parts, built.plate!.pieces, built.plate!.bed, built.plate!.crumb)
    expect(f.pieces).toBe(1)
    const P = f.part.positions, I = f.part.indices, bed = built.plate!.bed!
    const normal = (t: number) => {
      const [a, b, c] = [I[3 * t], I[3 * t + 1], I[3 * t + 2]], u = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]), v = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k])
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n)
      return n.map(x => x / l)
    }
    // Where the plate meets the ring: just above the bed (its edge is meant sharp) to two pipe radii over the floor,
    // 26 mm out (the plate's flat middle) to 32.3 mm (the ring's middle, round the 33 mm floor).
    const edges = new Map<number, number[]>(), n = P.length / 3
    for (let t = 0; t < I.length / 3; t++) for (let k = 0; k < 3; k++) {
      const a = I[3 * t + k], b = I[3 * t + (k + 1) % 3], q = a < b ? a * n + b : b * n + a, l = edges.get(q)
      if (l) l.push(t); else edges.set(q, [t])
    }
    let sharpest = 0, band = 0
    for (const [q, ts] of edges) {
      const a = Math.floor(q / n), b = q % n, mid = [0, 1, 2].map(k => (P[3 * a + k] + P[3 * b + k]) / 2), out = Math.hypot(mid[0], mid[1])
      if (ts.length !== 2 || mid[2] < bed + 0.1 || mid[2] > z0 + 2 * r || out < 26 || out > 32.3) continue
      const u = normal(ts[0]), v = normal(ts[1])
      sharpest = Math.max(sharpest, (Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) * 180) / Math.PI)
      band++
    }
    expect(band).toBeGreaterThan(10_000)
    expect(sharpest).toBeLessThan(40)
    // Nor a pinch: the most the surface turns between triangles there 0.3 mm apart or less. Where the opening stepped
    // from one line of the ring's points to the next at a joint, its strip to the first ring narrowed to a sliver, and
    // the surface turned 51° within 0.3 mm at each strut's foot (37° with the step cut on a slant).
    const D = 0.3, near = new Map<string, number[]>(), mids: number[][] = [], dirs: number[][] = []
    for (let t = 0; t < I.length / 3; t++) {
      const c = [0, 1, 2].map(k => (P[3 * I[3 * t] + k] + P[3 * I[3 * t + 1] + k] + P[3 * I[3 * t + 2] + k]) / 3), out = Math.hypot(c[0], c[1])
      if (c[2] < bed + 0.1 || c[2] > z0 + 2 * r || out < 26 || out > 32.3) continue
      const q = c.map(x => Math.floor(x / D)).join(','), l = near.get(q)
      if (l) l.push(mids.length); else near.set(q, [mids.length])
      mids.push(c); dirs.push(normal(t))
    }
    let turn = 0
    for (let i = 0; i < mids.length; i++) {
      const g = mids[i].map(x => Math.floor(x / D))
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const j of near.get(`${g[0] + dx},${g[1] + dy},${g[2] + dz}`) ?? []) {
        if (j <= i || Math.hypot(mids[i][0] - mids[j][0], mids[i][1] - mids[j][1], mids[i][2] - mids[j][2]) > D) continue
        turn = Math.max(turn, (Math.acos(Math.min(1, dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] + dirs[i][2] * dirs[j][2])) * 180) / Math.PI)
      }
    }
    expect(turn).toBeLessThan(45)
    // The plate's top, flat at the ring's top, faces up everywhere: ear-clipped, its middle's slivers folded over in the
    // plane once subdivided (35 triangles facing down after the union, 98 before it).
    let up = 0, down = 0
    for (let t = 0; t < I.length / 3; t++) {
      const z = [I[3 * t], I[3 * t + 1], I[3 * t + 2]].map(v => P[3 * v + 2])
      if (z.every(h => Math.abs(h - (z0 + r)) < 1e-3)) { if (normal(t)[2] > 0) up++; else down++ }
    }
    expect(up).toBeGreaterThan(1000)
    expect(down).toBe(0)
  }, 180_000)
})
