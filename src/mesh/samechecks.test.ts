// The checks after a remesh got a faster search in 1.14.4 (nearest.ts), which must not change any of their answers.
// - The fingerprints are what 1.14.1's checks answered on the remeshes of samebits.test.ts: triangles flagged, facing
//   away, too far and crossing, then every bit of the lists, the gaps, the farthest gap and the distance back.
// - Grid is 1.14.1's search, word for word but shorter. Every lookup here must find the same triangle at the same
//   distance, which triangle of several just as near included: the check for triangles facing away depends on it.
// Checked with the search and the checks broken on purpose in 29 ways, one at a time (another rule for ties, a branch or
// a triangle left out, no margin, stopping too soon, corners or middles not measured, a pair skipped and so on): each
// fails here.
//
// If a change is meant to alter a check, take new fingerprints: the test prints them.
import { describe, expect, it } from 'vitest'
import { ball, bitCases, needles, randomCase, slab } from './bitShapes'
import { fnv } from './hash'
import { backDistance, checkSurface, closestOnTriangle, FaceGrid, gapMap, selfCrossings, wallCheck } from './quality'
import { remesh } from './remesh'
import { readStep } from './stepFixtures'
import type { Mesh } from './types'

type V3 = [number, number, number]
type Hit = { face: number; distance: number }

const BEFORE: Record<string, string> = {
  'a ball': '11 0 11 0 0b6f7a02',
  'a ball, graded': '0 0 0 0 0de28f7f',
  'a ball, stretched': '122 0 122 0 0e70d471',
  'a ball, its lower part kept': '8 0 8 0 ba770ea2',
  'a box': '0 0 0 0 36742577',
  'a box, sharp edges off': '198 0 198 0 69724920',
  'a box on a grid, every face tied': '185 0 185 0 5e8d231c',
  'an open CAD box': '0 0 0 0 b82f3882',
  'a bowl with a jagged rim': '0 0 0 0 2d11b914',
  'a bowl, rim free': '0 0 0 0 6aaa2645',
  'a bowl, rim still': '0 0 0 0 21710e33',
  'a thin wall': '0 0 0 0 1ea8bf9c',
  'a thin wall, without its guard': '0 0 0 0 79dfd4c5',
  'a thin wall, graded': '0 0 0 0 204384d0',
  'a STEP prism': '0 0 0 0 33a8c372',
  'a STEP prism, its foot kept': '0 0 0 0 67b460c5',
  'a STEP prism, CAD borders': '0 0 0 0 c59fe10e',
  'a STEP penholder': '0 0 0 0 fda5bd27',
  'a STEP penholder, stretched': '0 0 0 0 39f878b5',
  'ties, 206': '0 0 0 0 c89f3700',
  'ties, 328': '0 0 0 0 721e96bf',
  'ties, 402': '0 0 0 0 e5a4a10c',
  'ties, 942': '12 3 9 0 3fdfb3a2',
  'ties, 1006': '0 0 0 0 3260e96d',
  'ties, 1423': '0 0 0 0 408437f3',
  'far sides, 81': '87 4 83 2 d27af981',
  'facing, 7': '0 0 0 0 228ec77c',
  'facing, 104': '51 1 50 3 c09f77e8',
  'facing, 118': '0 0 0 68 58bd3656',
  'facing, 242': '0 0 0 0 d7856e9a',
  'facing, 265': '0 0 0 0 27752c05',
  'needles, 70': '4 4 0 16 992f958e',
  'needles, 110': '149 0 149 0 522c758c',
  'needles, 168': '31 11 30 0 9c96b9c4',
  'needles, 217': '37 0 37 0 3ada14de',
  'flatter needles, 22': '136 0 136 0 48a1b673',
  'flatter needles, 27': '0 0 0 0 73cd066b',
  'flatter needles, 63': '210 59 184 13 322d8455',
  'flatter needles, 99': '0 0 0 0 ebc3628b',
}

class Grid {
  cell: number
  private map = new Map<string, number[]>()
  private lo = [Infinity, Infinity, Infinity]
  private hi = [-Infinity, -Infinity, -Infinity]
  constructor(private m: Mesh, cell?: number) {
    const P = m.positions, F = m.indices, nf = F.length / 3
    let total = 0, span = 0
    for (let f = 0; f < nf; f++) { const [a, b] = [3 * F[3 * f], 3 * F[3 * f + 1]]; total += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) }
    for (let k = 0; k < 3; k++) { const x = P.filter((_, i) => i % 3 === k); span = Math.max(span, Math.max(...x) - Math.min(...x)) }
    this.cell = Math.max(cell ?? Math.max(1e-6, 2 * total / Math.max(1, nf)), span / 256)
    for (let f = 0; f < nf; f++) {
      const at = (pick: (...x: number[]) => number) => [0, 1, 2].map(k => Math.floor(pick(P[3 * F[3 * f] + k], P[3 * F[3 * f + 1] + k], P[3 * F[3 * f + 2] + k]) / this.cell)), lo = at(Math.min), hi = at(Math.max)
      this.lo = this.lo.map((x, k) => Math.min(x, lo[k])); this.hi = this.hi.map((x, k) => Math.max(x, hi[k]))
      for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const key = `${i},${j},${k}`, list = this.map.get(key); if (list) list.push(f); else this.map.set(key, [f]) }
    }
  }
  private round(p: V3, r: number, best: Hit, test: (f: number) => boolean, most: number) {
    // Cells past the model's are empty, so they are left out: the only change, for time.
    const c = p.map(x => Math.floor(x / this.cell)), lo = c.map((x, k) => Math.max(x - r, this.lo[k])), hi = c.map((x, k) => Math.min(x + r, this.hi[k])), seen = new Set<number>()
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) for (const f of this.map.get(`${i},${j},${k}`) ?? []) {
      if (seen.has(f) || !test(f)) continue
      seen.add(f)
      const q = closestOnTriangle(p, this.m, f), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
      if (d < best.distance && d <= most) { best.distance = d; best.face = f }
    }
  }
  nearest(p: V3): Hit {
    const best = { face: -1, distance: Infinity }
    for (let r = 1; r <= 64; r *= 2) { this.round(p, r, best, () => true, Infinity); if (best.face >= 0 && best.distance <= (r - 0.5) * this.cell) break }
    return best
  }
  nearestWhere(p: V3, test: (f: number) => boolean, most: number): Hit {
    const best = { face: -1, distance: Infinity }
    this.round(p, Math.max(1, Math.ceil(most / this.cell)), best, test, most)
    return best
  }
}

const steps = (n: number, w: number) => Array.from({ length: n + 1 }, (_, i) => (w * i) / n - w / 2)
// The same shape with its triangles in another order, so the lowest number isn't also the first met.
const shuffled = (m: Mesh): Mesh => { const n = m.indices.length / 3, by = 7919 % n; return { positions: m.positions, indices: Uint32Array.from(m.indices, (_, i) => m.indices[3 * ((Math.floor(i / 3) * (by % 2 && n % by ? by : 1) + 3) % n) + i % 3]) } }
const shapes: [string, Mesh, number?][] = [
  ['a ball', shuffled(ball(30, 6))],
  ['a box on a grid', shuffled(slab(steps(10, 60), steps(10, 40), 30))],
  ['a thin wall', shuffled(slab(steps(12, 60), steps(8, 40), 0.3, 8))],
  ['a ball in small cells', ball(30, 4), 2.5],
  ['a ball in one cell', shuffled(ball(30, 3)), 90],
  ['a ball far from 0', { ...ball(3, 4), positions: ball(3, 4).positions.map(x => x + 1e6) }],
  ['needles', shuffled(needles(slab(steps(6, 50), steps(5, 40), 12), f => (f % 3 ? 1e-9 : 0)))],
  ['needles as flat as can be', needles(ball(20, 4), f => (f % 2 ? 1e-16 : 0))],
  // Its cells are held to 1/256 of its length, over twice what its edges ask for.
  ['two far apart', { positions: Float64Array.from([...ball(1, 2).positions, ...ball(1, 2).positions.map((x, i) => (i % 3 ? x : x + 900))]), indices: Uint32Array.from([...ball(1, 2).indices, ...ball(1, 2).indices.map(v => v + ball(1, 2).positions.length / 3)]) }],
  ['one triangle', { positions: Float64Array.from([0, 0, 0, 9, 0, 0, 0, 9, 0]), indices: Uint32Array.from([0, 1, 2]) }],
  ...[206, 942, 1423, 81, 7, 118].map((s): [string, Mesh] => [`random ${s}`, shuffled(randomCase(s)!.mesh)]),
  ...[70, 168, 217].map((s): [string, Mesh] => [`random needles ${s}`, shuffled(randomCase(s, 1e-9)!.mesh)]),
]

// Points on the shape's corners, edges and faces, a little off them, on the cells' own corners, and far away.
function points(m: Mesh, cell: number): V3[] {
  const P = m.positions, F = m.indices, nf = F.length / 3, out: V3[] = [], step = Math.max(1, Math.floor(nf / 60))
  const lo = [0, 1, 2].map(k => P.reduce((a, x, i) => (i % 3 === k ? Math.min(a, x) : a), Infinity)), hi = [0, 1, 2].map(k => P.reduce((a, x, i) => (i % 3 === k ? Math.max(a, x) : a), -Infinity))
  for (let f = 0; f < nf; f += step) for (const w of [[1, 0, 0], [0.5, 0.5, 0], [1 / 3, 1 / 3, 1 / 3]]) for (const off of [0, 1e-9, 0.2, -1.5]) {
    out.push([0, 1, 2].map(k => w[0] * P[3 * F[3 * f] + k] + w[1] * P[3 * F[3 * f + 1] + k] + w[2] * P[3 * F[3 * f + 2] + k] + off * cell * [0.3, -0.5, 0.8][k]) as V3)
  }
  for (let i = 0; i < 27; i++) {
    const s = [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)]
    out.push(s.map((x, k) => lo[k] + (hi[k] - lo[k]) * (x - 0.5) / 1) as V3, s.map((x, k) => cell * Math.round((lo[k] + (hi[k] - lo[k]) * x / 2) / cell)) as V3)
  }
  for (const far of [9, 40, 63, 66, 90]) out.push([hi[0] + far * cell, lo[1], (lo[2] + hi[2]) / 2], [(lo[0] + hi[0]) / 2, hi[1] + far * cell, hi[2] + far * cell / 3])
  return out
}

describe('the checks answer as they did before their faster search (1.14.4)', async () => {
  const cases = await bitCases(readStep)

  it('has a fingerprint for every case', () => {
    expect(cases.map(c => c[0]).sort()).toEqual(Object.keys(BEFORE).sort())
  })

  it.each(cases)('%s', async (name, c) => {
    const r = await remesh(c.mesh, c.settings, c.keep), made = new FaceGrid(r.mesh)
    const { check: w, gaps } = checkSurface(c.mesh, r.mesh, c.settings.size), back = backDistance(c.mesh, r.mesh, made), crossing = selfCrossings(r.mesh, made)
    expect(`${w.flagged.length} ${w.facingAway} ${w.far} ${crossing.length} ${fnv(Uint32Array.from(w.flagged), Uint32Array.from(crossing), gaps, Float64Array.of(w.maxGap, w.limit, back))}`).toBe(BEFORE[name])
  })

  it('gives the same from one pass as from each check alone, kept triangles left out', async () => {
    const [, c] = cases.find(([name]) => name === 'needles, 168')!, r = await remesh(c.mesh, c.settings, c.keep), size = c.settings.size
    for (const skip of [undefined, (f: number) => f % 3 === 0]) {
      const both = checkSurface(c.mesh, r.mesh, size, skip)
      expect(wallCheck(c.mesh, r.mesh, size, skip)).toEqual(both.check)
      expect(gapMap(c.mesh, r.mesh, skip)).toEqual(both.gaps)
      expect(both.check.flagged.some(f => skip?.(f))).toBe(false)
      if (skip) expect(both.gaps.every((g, f) => !skip(f) || g === 0)).toBe(true)
    }
    expect(backDistance(c.mesh, r.mesh)).toBe(backDistance(c.mesh, r.mesh, new FaceGrid(r.mesh)))
    expect(selfCrossings(r.mesh)).toEqual(selfCrossings(r.mesh, new FaceGrid(r.mesh)))
  })
})

describe('every lookup finds the triangle the old grid found, at the same distance', () => {
  it.each(shapes)('%s', (_, m, cell) => {
    const was = new Grid(m, cell), now = new FaceGrid(m, cell), size = was.cell, wrong: unknown[] = []
    let ties = 0
    points(m, size).forEach((p, i) => {
      const a = was.nearest(p), b = now.nearest(p)
      if (a.face !== b.face || !Object.is(a.distance, b.distance)) wrong.push({ p, a, b })
      for (let f = 0, n = 0; f < m.indices.length / 3 && n < 2; f++) { const q = closestOnTriangle(p, m, f); if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) === a.distance && ++n === 2) ties++ }
      // Near enough: any distance up to it will do, and only then.
      for (const enough of [0, a.distance * 0.99, a.distance, a.distance * 1.5]) { const d = now.distance(...p, enough); if (d < a.distance || (d > enough && d !== a.distance)) wrong.push({ p, enough, d, a }) }
      const test = (f: number) => (f * 7 + i) % 3 > 0
      for (const most of [0.4, 1, 2.3]) { const c = was.nearestWhere(p, test, most * size), d = now.nearestWhere(p, test, most * size); if (c.face !== d.face || !Object.is(c.distance, d.distance)) wrong.push({ p, most, c, d }) }
    })
    expect(wrong).toEqual([])
    // Many points here are as near to two triangles or more, or the test says little about which one wins.
    if (m.indices.length > 3) expect(ties).toBeGreaterThan(20)
  })

  it('finds nothing in a mesh with no triangles', () => {
    const none = new FaceGrid({ positions: new Float64Array(0), indices: new Uint32Array(0) })
    expect(none.nearest([1, 2, 3])).toEqual({ face: -1, distance: Infinity })
    expect(selfCrossings({ positions: new Float64Array(0), indices: new Uint32Array(0) })).toEqual([])
  })
})
