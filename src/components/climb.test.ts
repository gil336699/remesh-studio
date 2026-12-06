import { describe, expect, it } from 'vitest'
import { taller } from '../mesh/aligned'
import { remesh } from '../mesh/remesh'
import { cadCup, cadRevolve } from '../mesh/samples'
import { buildScaffold, SCAFFOLD_DEFAULTS } from '../scaffold/build'
import { alongHardEdges } from '../scaffold/edges'
import { bedOf, counted, slopeOf } from '../scaffold/steep'
import { climbFaces, needFor } from './climb'

const D = Math.PI / 180
// How steeply cells' slanted walls climb on a face leaning lean° from level, given the stretch up the face they have.
const climbOf = (lean: number, have: number) => Math.asin(Math.sin(lean * D) * Math.sin(Math.atan(have * Math.tan(30 * D)))) / D

describe('The Overhang view (1.8)', () => {
  it('needs the stretch that turns upright cells’ 30° walls to the angle, more as the surface leans, none possible under it', () => {
    expect(needFor(35, 90)).toBeCloseTo(Math.tan((35 * Math.PI) / 180) / Math.tan(Math.PI / 6), 9)
    expect(needFor(35, 90)).toBeCloseTo(1.213, 3)
    expect(needFor(35, 60)).toBeCloseTo(1.531, 3)
    expect(needFor(35, 45)).toBeCloseTo(2.402, 3)
    expect(needFor(30, 90)).toBeCloseTo(1, 9)
    expect(needFor(35, 35)).toBe(Infinity)
    expect(needFor(35, 20)).toBe(Infinity)
  })

  it('colours a stretched cylinder enough, a cone leaning 60° short of a 1.5× stretch, a flat lid too flat and the base on the bed', () => {
    // A closed cylinder 40 mm tall and a cone leaning 60° from level above it, capped flat.
    const lean = 60, h = 20, r0 = 20, r1 = r0 - h / Math.tan((lean * Math.PI) / 180)
    const m = cadRevolve([[r0, 0], [r0, 40], [r1, 40 + h]], 96)
    const stretch = { axis: 'z' as const, angle: 0, ratio: 1.5 }
    const c = climbFaces(m.positions, m.indices, { angle: 35, stretch })
    const F = m.indices, P = m.positions, zOf = (f: number) => (P[3 * F[3 * f] + 2] + P[3 * F[3 * f + 1] + 2] + P[3 * F[3 * f + 2] + 2]) / 3
    const kinds = (lo: number, hi: number) => new Set([...c.kind].filter((_, f) => zOf(f) > lo && zOf(f) < hi))
    // The wall: the full stretch, more than the 1.21× it needs.
    expect(kinds(1, 39)).toEqual(new Set([1]))
    // The cone: it needs 1.53×, and a 1.5× stretch along Z gives a face leaning 60° only 1/√(cos² + sin²/1.5²) = 1.31×.
    const cone = [...c.kind.keys()].filter(f => zOf(f) > 41 && zOf(f) < 40 + h - 1)
    expect(new Set(cone.map(f => c.kind[f]))).toEqual(new Set([2]))
    for (const f of cone) { expect(c.need[f]).toBeCloseTo(1.531, 2); expect(c.have[f]).toBeCloseTo(1 / Math.sqrt(0.25 + 0.75 / 2.25), 2) }
    // The flat lid is too flat; the base is on the bed.
    expect(kinds(40 + h - 1e-6, Infinity)).toEqual(new Set([3]))
    expect(kinds(-Infinity, 1e-6)).toEqual(new Set([0]))
    // The most still needed is the cone's; with a 3× stretch the cone has 1.73× and nothing is short (fails if green faces count).
    expect(c.most).toBeCloseTo(1.531, 2)
    const big = climbFaces(m.positions, m.indices, { angle: 35, stretch: { ...stretch, ratio: 3 } })
    expect(big.area[2]).toBe(0)
    expect(big.most).toBe(0)
    // Without a stretch, the wall needs more too.
    expect(new Set([...climbFaces(m.positions, m.indices, { angle: 35, stretch: null }).kind].filter((_, f) => zOf(f) > 1 && zOf(f) < 39))).toEqual(new Set([2]))
  })

  it('with Aligned rows, counts their taller rows on leaning walls, as the remesh lays them, up to twice (1.9.1)', () => {
    // The same cylinder and cone leaning 60° from level, 1.5× along Z. Squeezed, the cone leans atan(1.5 tan 30°) = 40.9°
    // from upright, so its rows are 1/√(cos² − sin²/3) = 1.53 times taller: 1.31 × 1.53 = 2.00×, more than the 1.53× it
    // needs. The upright wall's rows are even, so it has what it had.
    const lean = 60, h = 20, r0 = 20, r1 = r0 - h / Math.tan(lean * D)
    const m = cadRevolve([[r0, 0], [r0, 40], [r1, 40 + h]], 96)
    const F = m.indices, P = m.positions, zOf = (f: number) => (P[3 * F[3 * f] + 2] + P[3 * F[3 * f + 1] + 2] + P[3 * F[3 * f + 2] + 2]) / 3
    const stretch = { axis: 'z' as const, angle: 0, ratio: 1.5 }
    const plain = climbFaces(P, F, { angle: 35, stretch }), rows = climbFaces(P, F, { angle: 35, stretch, aligned: true })
    expect(plain.rows).toBeNull()
    const cone = [...rows.kind.keys()].filter(f => zOf(f) > 41 && zOf(f) < 40 + h - 1), wall = [...rows.kind.keys()].filter(f => zOf(f) > 1 && zOf(f) < 39)
    const m60 = 1 / Math.sqrt(0.25 + 0.75 / 2.25), q60 = taller(Math.cos(Math.atan(1.5 * Math.tan(30 * D))))
    expect(q60).toBeCloseTo(1.528, 3)
    // Facets are chords, so each leans a little steeper than the cone: to 2 places, as above.
    for (const f of cone) { expect(rows.kind[f]).toBe(1); expect(rows.rows![f]).toBeCloseTo(q60, 2); expect(rows.have[f]).toBeCloseTo(m60 * q60, 2) }
    for (const f of wall) { expect(rows.kind[f]).toBe(1); expect(rows.rows![f]).toBeCloseTo(1, 6); expect(rows.have[f]).toBeCloseTo(plain.have[f], 6) }
    expect(rows.area[2]).toBe(0)
    // A face leaning 45° from level needs 2.40×. Squeezed it leans 56° from upright, past where rows can be made tall
    // enough: twice, the most, gives 1.18 × 2 = 2.35×, still short.
    const steep = cadRevolve([[40, 0], [40, 10], [20, 30]], 96)
    const sF = steep.indices, sP = steep.positions, sz = (f: number) => (sP[3 * sF[3 * f] + 2] + sP[3 * sF[3 * f + 1] + 2] + sP[3 * sF[3 * f + 2] + 2]) / 3
    const s45 = climbFaces(sP, sF, { angle: 35, stretch, aligned: true })
    const leaning = [...s45.kind.keys()].filter(f => sz(f) > 11 && sz(f) < 29)
    for (const f of leaning) { expect(s45.kind[f]).toBe(2); expect(s45.rows![f]).toBe(2); expect(s45.have[f]).toBeCloseTo(2 / Math.sqrt(0.5 + 0.5 / 2.25), 2); expect(s45.need[f]).toBeCloseTo(2.402, 2) }
  })

  it('with Aligned rows, agrees with the cell walls the remesh builds, widening and narrowing (1.9.1)', async () => {
    // Two cones at 1.5× along Z, Triangle size 6 mm, where the view used to say the stretch falls short: one widening at
    // 33° from upright (1.28× had, 1.62× needed), one narrowing at 42°, the worst of the cones measured. In Aligned rows
    // nine tenths of the slanted cell walls climb at least as steeply as the view now predicts, less 1.5° (1.1° at
    // worst). The rest flat: level walls where neighbouring rings differ in count, and on the narrowing cone some
    // slanted walls a degree or two short.
    const stretch = { axis: 'z' as const, angle: 0, ratio: 1.5 }
    for (const { lean, out: widens, H, predicted: expected, flatShare } of [
      { lean: 33, out: true, H: 90, predicted: 40.9, flatShare: 0.05 },
      { lean: 42, out: false, H: 45 / Math.tan(42 * D), predicted: 37.1, flatShare: 0.1 },
    ]) {
      const cone = cadCup({ radius: 60, height: H, segments: 192, taper: (widens ? 1 : -1) * H * Math.tan(lean * D) })
      const F = cone.indices, P = cone.positions, zOf = (f: number) => (P[3 * F[3 * f] + 2] + P[3 * F[3 * f + 1] + 2] + P[3 * F[3 * f + 2] + 2]) / 3
      const wallFaces = [...Array(F.length / 3).keys()].filter(f => zOf(f) > 1)
      const plain = climbFaces(P, F, { angle: 35, stretch }), rows = climbFaces(P, F, { angle: 35, stretch, aligned: true })
      for (const f of wallFaces) { expect(plain.kind[f]).toBe(2); expect(rows.kind[f]).toBe(1) }
      const predicted = climbOf(90 - lean, rows.have[wallFaces[0]])
      expect(predicted).toBeCloseTo(expected, 1)
      const built = await remesh(cone, { size: 6, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch, aligned: true })
      const net = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 1, strut: 1, end: 1 }, selfSupport: false, leastAngle: 35 }, built.mesh, cone, 60).nets.curves!
      const kept = alongHardEdges([built.mesh, cone], 60), z0 = bedOf(net), slanted: number[] = []
      let flat = 0, n = 0
      for (let e = 0; e < net.edges.length; e += 2) {
        const a = net.edges[e], b = net.edges[e + 1], zm = (net.z[a] + net.z[b]) / 2
        if (!counted(net, a, b, z0, kept) || zm < z0 + 0.2 * H || zm > z0 + 0.8 * H) continue
        const dx = net.x[b] - net.x[a], dy = net.y[b] - net.y[a], dz = net.z[b] - net.z[a], mx = (net.x[a] + net.x[b]) / 2, my = (net.y[a] + net.y[b]) / 2
        // How far the strut runs from level across the surface.
        const phi = Math.acos(Math.min(1, Math.abs(-my * dx + mx * dy) / Math.hypot(mx, my) / Math.hypot(dx, dy, dz))) / D
        const sl = slopeOf(net, a, b)
        n++; if (sl < 35) flat++
        if (phi > 15 && phi < 75) slanted.push(sl)
      }
      slanted.sort((x, y) => x - y)
      expect(slanted.length).toBeGreaterThan(400)
      expect(slanted[Math.floor(0.1 * slanted.length)]).toBeGreaterThan(predicted - 1.5)
      // Widening: 2 %, against 18 % before 1.9.1; narrowing: 8.6 %.
      expect(flat / n).toBeLessThan(flatShare)
    }
  })
})
