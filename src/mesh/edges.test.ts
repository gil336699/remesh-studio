// The table of edges is flat arrays since 1.14.4 (edges.ts), which must read as the Map of lists before it did: the
// same edges in the same order, each with the same faces in the same order. measure adds lengths up in that order, so
// another order would change its last bits. before() is 1.14.3's edgeUse, word for word.
// Checked with the table broken on purpose in 9 ways, one at a time: each fails here.
import { describe, expect, it } from 'vitest'
import { ball, needles, slab } from './bitShapes'
import { openEdges } from './clean'
import { edgeUse } from './meshCheck'

function before(indices: ArrayLike<number>, vertices: number) {
  const faces = new Map<number, number[]>()
  for (let f = 0; f < indices.length / 3; f++) for (let k = 0; k < 3; k++) {
    const a = indices[f * 3 + k], b = indices[f * 3 + (k + 1) % 3], key = a < b ? a * vertices + b : b * vertices + a
    const list = faces.get(key)
    if (list) list.push(f); else faces.set(key, [f])
  }
  let open = 0, crowded = 0
  for (const list of faces.values()) { if (list.length === 1) open++; else if (list.length > 2) crowded++ }
  return { faces, open, crowded }
}

const random = (faces: number, points: number, step = 1) => {
  let s = 12345
  return Uint32Array.from({ length: faces * 3 }, () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % points) * step })
}
const closed = ball(20, 4), n = closed.positions.length / 3
const SHAPES: Record<string, [ArrayLike<number>, number]> = {
  'a closed ball': [closed.indices, n],
  'a ball with every third triangle gone': [closed.indices.filter((_, i) => Math.floor(i / 3) % 3 !== 0), n],
  'a slab of needles': (m => [m.indices, m.positions.length / 3] as [Uint32Array, number])(needles(slab([-20, 0, 20], [-15, 0, 15], 5, 0), () => 1e-6)),
  'loose triangles, which need more room': [Uint32Array.from({ length: 3000 }, (_, i) => i), 3000],
  'a fan of 2,000 around one point': [Uint32Array.from({ length: 6000 }, (_, i) => (i % 3 ? Math.floor(i / 3) + i % 3 : 0)), 2002],
  'edges with many faces, and triangles using an edge twice': [random(500, 9), 9],
  'some of everything': [random(2000, 300), 300],
  'point numbers up to 60 million': [random(800, 40, 1_500_000), 60_000_000],
  'a single triangle': [[0, 1, 2], 3],
  'nothing': [[], 0],
}

describe('the table of edges reads as the Map before it', () => {
  it.each(Object.entries(SHAPES))('%s', (_, [indices, points]) => {
    const old = before(indices, points), now = edgeUse(indices, points)
    expect([now.open, now.crowded, now.faces.size]).toEqual([old.open, old.crowded, old.faces.size])
    expect([...now.faces]).toEqual([...old.faces])
    expect([...now.faces.values()]).toEqual([...old.faces.values()])
    let wrong = 0
    for (const [key, list] of old.faces) if (String(now.faces.get(key)) !== String(list) || now.faces.isOpen(key % points, Math.floor(key / points)) !== (list.length === 1)) wrong++
    // Pairs of points without an edge between them.
    for (let a = 0; a < Math.min(points, 60); a++) for (let b = a; b < Math.min(points, 60); b++) if (!old.faces.has(a * points + b) && (now.faces.get(a * points + b) || now.faces.isOpen(a, b))) wrong++
    expect(wrong).toBe(0)
  })

  it('open edges come in the order and direction their faces run them', () => {
    const [indices, points] = SHAPES['a ball with every third triangle gone'], old = before(indices, points).faces, want: number[][] = []
    for (let i = 0; i < indices.length; i++) { const a = indices[i], b = indices[i % 3 === 2 ? i - 2 : i + 1]; if (old.get(Math.min(a, b) * points + Math.max(a, b))!.length === 1) want.push([a, b]) }
    expect(want.length).toBeGreaterThan(100)
    expect(openEdges({ positions: closed.positions, indices: Uint32Array.from(indices) })).toEqual(want)
  })
})
