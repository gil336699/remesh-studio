import { describe, expect, it } from 'vitest'
import { Session } from '../worker/session'
import { splitLongEdges } from './edit'
import { makeRecipe, parseRecipe } from './recipe'
import type { RemeshSettings } from './remesh'
import { edgeLines, findPick, pickOf, rimFactors, spanOf, surfaceDistance } from './rimfield'
import { cadCup, openSquareSheet } from './samples'
import type { Mesh } from './types'

const source = (name: string) => ({ name, kind: 'stl' as const, bytes: 0, hash: name, units: 'mm' as const })
// Each edge's length and how far it runs up (|dz| / length), with its middle's height.
function edges(m: Mesh) {
  const P = m.positions, F = m.indices, seen = new Set<string>(), out: { len: number; up: number; z: number }[] = []
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
    const a = F[f + k], b = F[f + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`
    if (seen.has(key)) continue
    seen.add(key)
    const len = Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
    out.push({ len, up: Math.abs(P[3 * a + 2] - P[3 * b + 2]) / len, z: (P[3 * a + 2] + P[3 * b + 2]) / 2 })
  }
  return out
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }

describe('Finer at rims (1.8)', () => {
  it('finds a cup’s rim and its sharp bottom edge as lines, the rim first, and finds a pick again', () => {
    const cup = cadCup({ radius: 25, height: 60, wall: 0 }), lines = edgeLines(cup, 30)
    expect(lines.map(l => l.kind)).toEqual(['rim', 'sharp'])
    expect(lines[0].low).toBeCloseTo(60, 6); expect(lines[0].high).toBeCloseTo(60, 6)
    expect(lines[0].length).toBeGreaterThan(2 * Math.PI * 25 * 0.99); expect(lines[0].length).toBeLessThan(2 * Math.PI * 25)
    expect(lines[1].high).toBeCloseTo(0, 6)
    // A pick finds its line again, and only its own kind.
    expect(findPick(lines, pickOf(lines[0]), spanOf(cup))).toBe(lines[0])
    expect(findPick(lines, { ...pickOf(lines[0]), kind: 'sharp' }, spanOf(cup))).toBeNull()
  })

  it('measures distance along the surface: within 1 % on a sheet, and down a CAD cup’s long triangles once split', () => {
    // A 40 mm sheet from its left side: the distance is x.
    const sheet = openSquareSheet(40, 20), P = sheet.positions, left: number[] = []
    let x0 = Infinity
    for (let v = 0; v < P.length / 3; v++) x0 = Math.min(x0, P[3 * v])
    for (let v = 0; v < P.length / 3; v++) if (P[3 * v] < x0 + 1e-9) left.push(v)
    const d = surfaceDistance(sheet, left)
    let worst = 0
    for (let v = 0; v < P.length / 3; v++) worst = Math.max(worst, Math.abs(d[v] - (P[3 * v] - x0)))
    expect(worst).toBeLessThan(0.4)
    // From one corner, where a walk along the edges zigzags (8 % long between the grid's directions): within 3.5 %, the
    // triangle updates running a little long round a point (2.7 %; a rim's straight front comes out exact).
    let corner = 0, y0 = Infinity
    for (let v = 0; v < P.length / 3; v++) y0 = Math.min(y0, P[3 * v + 1])
    for (let v = 0; v < P.length / 3; v++) if (P[3 * v] < x0 + 1e-9 && P[3 * v + 1] < y0 + 1e-9) corner = v
    const dk = surfaceDistance(sheet, [corner])
    let rel = 0
    for (let v = 0; v < P.length / 3; v++) { const t = Math.hypot(P[3 * v] - x0, P[3 * v + 1] - y0); if (t > 10) rel = Math.max(rel, Math.abs(dk[v] - t) / t) }
    expect(rel).toBeLessThan(0.035)
    // A CAD cup's wall is long triangles from the bed to the rim; split to 5 mm as the remesh does, the distance from the
    // rim is the height below it, within 3 %.
    const cup = splitLongEdges(cadCup({ radius: 25, height: 60, wall: 0 }), new Uint8Array(0), 5, 1).mesh
    const rim = edgeLines(cup, 30)[0], dc = surfaceDistance(cup, rim.points), C = cup.positions
    let off = 0
    for (let v = 0; v < C.length / 3; v++) if (C[3 * v + 2] > 1) off = Math.max(off, Math.abs(dc[v] - (60 - C[3 * v + 2])) / 60)
    expect(off).toBeLessThan(0.03)
    // The factor: the Smallest size's share on the rim, 1 from the Reach on.
    const f = rimFactors(cup, [rim], 30, 2, 8)
    for (const v of rim.points) expect(f[v]).toBeCloseTo(0.25, 9)
    for (let v = 0; v < C.length / 3; v++) if (C[3 * v + 2] < 25) expect(f[v]).toBe(1)
  })

  const cup = () => { const s = new Session(); s.open(cadCup({ radius: 25, height: 60, wall: 0 }), source('cup'), 0.05); return s }
  const rimPick = (s: Session) => pickOf(edgeLines(s.model!, 30)[0])
  const graded = (s: Session, rims: boolean, stretch = false): RemeshSettings => ({
    size: 8, sharpAngle: 30, keepSharp: true, keepRims: true,
    graded: { minSize: 2, error: 0.05, curves: false, rims: rims ? { picks: [rimPick(s)], reach: 40 } : null },
    stretch: stretch ? { axis: 'z', angle: 0, ratio: 1.5 } : null,
  })

  it('makes the triangles small at the picked rim and large past the Reach (fails without Finer at rims)', async () => {
    const plain = cup(), even = edges((await plain.remesh(graded(plain, false))).out.mesh)
    const s = cup(), e = edges((await s.remesh(graded(s, true))).out.mesh)
    const near = median(e.filter(x => x.z > 56).map(x => x.len)), far = median(e.filter(x => x.z > 3 && x.z < 15).map(x => x.len))
    expect(near / far).toBeLessThan(0.45)
    expect(far).toBeGreaterThan(0.55 * 8)
    // Without it (Follow curves off, nothing painted) the cup is even.
    expect(median(even.filter(x => x.z > 56).map(x => x.len)) / median(even.filter(x => x.z > 3 && x.z < 15).map(x => x.len))).toBeGreaterThan(0.8)
  })

  it('grades and stretches at once: longer up the wall, and still small at the rim (fails with the two kept apart)', async () => {
    // How far the wall's edges run up against how far round: about 1 for even triangles, about the stretch for stretched.
    const lean = (e: ReturnType<typeof edges>) => { let up = 0, round = 0; for (const x of e) { up += x.up * x.len; round += Math.sqrt(1 - x.up * x.up) * x.len } return up / round }
    const a = cup(), flat = edges((await a.remesh(graded(a, true))).out.mesh)
    const s = cup(), e = edges((await s.remesh(graded(s, true, true))).out.mesh)
    const band = (x: { z: number }) => x.z > 3 && x.z < 15
    expect(lean(e.filter(band)) / lean(flat.filter(band))).toBeGreaterThan(1.3)
    const near = median(e.filter(x => x.z > 56 && x.up < 0.2).map(x => x.len)), round = median(e.filter(x => band(x) && x.up < 0.2).map(x => x.len))
    expect(near / round).toBeLessThan(0.5)
  })

  it('keeps Finer at rims, Follow curves off and a stretch in a recipe, and checks a hand-edited one', () => {
    const settings: RemeshSettings = { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true, graded: { minSize: 2, error: 0.05, curves: false, rims: { picks: [{ kind: 'rim', centre: [0, 0, 60], length: 157 }], reach: 40 } }, stretch: { axis: 'z', angle: 0, ratio: 1.5 } }
    const text = JSON.stringify(makeRecipe('test', null, 0.05, [{ type: 'remesh', settings }]))
    const back = parseRecipe(text).steps[0]
    expect(back.type === 'remesh' && { graded: back.settings.graded, stretch: back.settings.stretch }).toEqual({ graded: settings.graded, stretch: settings.stretch })
    expect(() => parseRecipe(text.replace('"reach":40', '"reach":0'))).toThrow(/Reach from 1 to 500 mm/)
    expect(() => parseRecipe(text.replace('"kind":"rim"', '"kind":"seam"'))).toThrow(/kind, centre and length/)
  })
})

describe('Finer at rims, review fixes (1.8)', () => {
  // A flat ring between two radii, its rims round the same centre.
  function annulus(r1: number, r2: number, nr: number, ns: number, c: [number, number, number]): Mesh {
    const P: number[] = [], F: number[] = []
    for (let i = 0; i <= nr; i++) { const r = r1 + (r2 - r1) * i / nr; for (let j = 0; j < ns; j++) { const t = 2 * Math.PI * j / ns; P.push(c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), c[2]) } }
    for (let i = 0; i < nr; i++) for (let j = 0; j < ns; j++) { const a = i * ns + j, b = i * ns + (j + 1) % ns; F.push(a, b, b + ns, a, b + ns, a + ns) }
    return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
  }

  it('finds each of two rims round one centre again after the split, by its length (fails on centre alone)', () => {
    let wrong = 0
    for (const c of [[0, 0, 0], [13.7, -4.2, 8.1], [100.3, 55.5, 20], [3, 3, 3]] as [number, number, number][]) for (const reach of [1, 1.2, 1.5, 2]) {
      const m = annulus(10, 12, 4, 96, c), lines = edgeLines(m, 30)
      const split = splitLongEdges(m, new Uint8Array(m.indices.length / 3), reach / 3, 1).mesh, again = edgeLines(split, 30)
      for (const l of lines) { const f = findPick(again, pickOf(l), spanOf(split)); if (!f || Math.abs(f.length - l.length) > 1e-6) wrong++ }
    }
    expect(wrong).toBe(0)
  })

  it('splits only within the Reach of the picked lines, and never a kept face (fails splitting everywhere)', () => {
    const cup = cadCup({ radius: 25, height: 60, wall: 0 }), nf = cup.indices.length / 3, rim = edgeLines(cup, 30)[0]
    const keep = new Uint8Array(nf)
    // Keep one wall face beside the rim.
    let wallFace = -1
    for (let f = 0; f < nf && wallFace < 0; f++) if ([0, 1, 2].some(k => rim.points.includes(cup.indices[3 * f + k]))) wallFace = f
    keep[wallFace] = 1
    const d0 = surfaceDistance(cup, rim.points)
    const near = splitLongEdges(cup, keep, 3, 1, undefined, { dist: Array.from(d0), within: 11 }), all = splitLongEdges(cup, keep, 3, 1)
    // Far from the rim (below Z 20, 40 mm away), few new points; everywhere, many.
    const low = (r: { mesh: Mesh }) => { let c = 0; for (let v = cup.positions.length / 3; v < r.mesh.positions.length / 3; v++) if (r.mesh.positions[3 * v + 2] < 20) c++; return c }
    expect(low(near)).toBeLessThan(0.1 * low(all))
    expect(near.splits).toBeLessThan(all.splits / 2)
    // Near the rim, as fine as splitting everywhere (with nothing kept).
    const none = new Uint8Array(nf), top = (m: Mesh) => Math.max(...edges(m).filter(e => e.z > 52).map(e => e.len))
    expect(top(splitLongEdges(cup, none, 3, 1, undefined, { dist: Array.from(d0), within: 11 }).mesh)).toBeLessThanOrEqual(top(splitLongEdges(cup, none, 3, 1).mesh) + 1e-9)
    // The kept face is as it was, one face; split everywhere, it is split too.
    expect(near.keep.reduce((s, x) => s + x, 0)).toBe(1)
    expect(all.keep.reduce((s, x) => s + x, 0)).toBeGreaterThan(1)
  })

  it('draws no sharp edge at a face with no area (fails if its zero normal counts as sharp)', () => {
    // A flat fan of four triangles round point 0, one of them with no area (point 4 on top of point 1).
    const m: Mesh = { positions: Float64Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, -10, 0, 0, 10, 0, 0, 0, -10, 0]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3, 0, 3, 5, 0, 5, 4, 0, 4, 1]) }
    expect(edgeLines(m, 30).filter(l => l.kind === 'sharp')).toEqual([])
  })

  it('settles the distance across an irregular sheet of 720,000 triangles within 1.2 mm in 600 (fails with a capped first-in, first-out queue: 2.6 mm)', () => {
    const n = 600, P: number[] = [], F: number[] = []
    let s = 12345
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const inside = i > 0 && i < n && j > 0 && j < n; P.push(j + (inside ? (rnd() - 0.5) * 0.9 : 0), i + (inside ? (rnd() - 0.5) * 0.9 : 0), 0) }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) % 2) F.push(a, b, d, a, d, c); else F.push(a, b, c, b, d, c) }
    const m: Mesh = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }, nv = P.length / 3
    const d = surfaceDistance(m, Array.from({ length: nv }, (_, i) => i).filter(i => P[3 * i] === 0))
    let lo = 0, hi = 0
    for (let i = 0; i < nv; i++) { lo = Math.min(lo, d[i] - P[3 * i]); hi = Math.max(hi, d[i] - P[3 * i]) }
    expect(lo).toBeGreaterThan(-1e-6)
    expect(hi).toBeLessThan(1.2)
  }, 30000)
})
