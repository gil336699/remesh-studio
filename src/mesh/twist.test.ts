// Twist (1.14, look only): a twist plus Stretched's squeeze reaches any lean and ratio on the widest wall, narrower
// walls lean less, the remesh lands on the model exactly, kept faces stay as they are, the Overhang view still flags,
// and recipes keep the setting while older ones read as before.
import { describe, expect, it } from 'vitest'
import { climbFaces } from '../components/climb'
import { keptPoints, splitKeptEdges } from './edit'
import { meshHash } from './hash'
import { FaceGrid, smallestAngles, THIN_DEG } from './quality'
import { makeRecipe, parseRecipe, stepName } from './recipe'
import { remesh, remeshAngles, twistOf, type RemeshSettings } from './remesh'
import { cadBox, cadCup, openSquareSheet, sampleVase } from './samples'
import { scaleAlong, stretchDirection } from './stretch'
import { backOnModel, cellShape, ontoModel, shapeAxes, twistBack, twistFactors, twistForward, twistLeanAt, twistMap, twistRadii, twistStats, type TwistMap } from './twist'
import type { Mesh } from './types'

const D = Math.PI / 180
// The long axis of a 2×2 shape [[a, b], [b, c]] in (round, up), worked out apart from twist.ts: degrees from upright
// toward round, and long over short.
const axes = (a: number, b: number, c: number) => {
  const th = Math.atan2(2 * b, a - c) / 2, mid = (a + c) / 2, half = Math.hypot((a - c) / 2, b)
  let lean = Math.atan2(Math.cos(th), Math.sin(th)) / D
  if (lean > 90) lean -= 180
  return { lean, ratio: Math.sqrt((mid + half) / (mid - half)) }
}
const farthest = (m: Mesh, from: Mesh) => {
  const grid = new FaceGrid(from)
  let far = 0
  for (let i = 0; i < m.positions.length; i += 3) far = Math.max(far, grid.nearest([m.positions[i], m.positions[i + 1], m.positions[i + 2]]).distance)
  return far
}
// An even lattice of level rows on a cylinder of radius r about Z, rows high, n round: the remesh's best case on it.
const lattice = (r: number, n: number, rows: number, rowStep: number) => {
  const P: number[] = [], F: number[] = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) { const t = (2 * Math.PI * (i + (j % 2) / 2)) / n; P.push(r * Math.cos(t), r * Math.sin(t), j * rowStep) }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, q = j * n + (i + 1) % n, c = (j + 1) * n + i, d = (j + 1) * n + (i + 1) % n
    if (j % 2 === 0) F.push(a, q, c, q, d, c); else F.push(a, q, d, a, d, c)
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}
// A square tube 2a across and h high about Z, cols triangles' columns a wall and rows rows, faces outward: flat walls
// for the off-plane term.
const tube = (a: number, h: number, cols: number, rows: number): Mesh => {
  const P: number[] = [], F: number[] = [], n = 4 * cols
  const corner = [[a, -a], [a, a], [-a, a], [-a, -a]]
  for (let j = 0; j <= rows; j++) for (let w = 0; w < 4; w++) for (let i = 0; i < cols; i++) {
    const [x0, y0] = corner[w], [x1, y1] = corner[(w + 1) % 4], t = i / cols
    P.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, (h * j) / rows)
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const p = j * n + i, q = j * n + (i + 1) % n
    F.push(p, q, q + n, p, q + n, p + n)
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
}
// The cell shape the twist itself gives at (a, y) on the wall x = a, by finite differences of twistForward: the
// remesh's round cells there, pulled back through the map's differential.
const cellByTwist = (k: number, lean: number, a: number, y: number, widest: number) => {
  const f = twistFactors(k, lean), t: TwistMap = { cx: 0, cy: 0, z0: 0, rate: f.shear / widest, squeeze: f.squeeze, radius: widest, across: f.across }
  const e = 1e-5, at = (p: number[]) => Array.from(twistForward(Float64Array.from(p), t))
  const d = (v: number[]) => { const p = at([a + e * v[0], y + e * v[1], 30 + e * v[2]]), q = at([a - e * v[0], y - e * v[1], 30 - e * v[2]]); return p.map((x, i) => (x - q[i]) / (2 * e)) }
  const l = d([0, 1, 0]), u = d([0, 0, 1]), dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  return axes(dot(u, u), -dot(l, u), dot(l, l))
}
const base: RemeshSettings = { size: 8, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: false, splitLong: false, graded: null }

describe('Twist (1.14, look only)', () => {
  it('reaches any lean and ratio with a twist and a squeeze: the cell shape W⁻¹W⁻ᵀ is G up to scale', () => {
    for (const K of [1.2, 1.5, 2.5, 4]) for (const b of [-40, -20, 0, 10, 20, 30, 45]) {
      const { squeeze: k, shear: g, across } = twistFactors(K, b)
      // W = [[1, g], [0, 1/k]] maps the model to the remesh; a cell is an even one mapped back, W⁻¹ = [[1, −g·k], [0, k]].
      const m12 = -g * k, a = 1 + m12 * m12, c = k * k, bb = m12 * k, got = axes(a, bb, c)
      expect(got.lean).toBeCloseTo(b, 9)
      expect(got.ratio).toBeCloseTo(K, 9)
      expect(shapeAxes(a, bb, c).lean).toBeCloseTo(got.lean, 9)
      // across: the shorter axis of W⁻¹, against Stretched's 1.
      expect(across).toBeCloseTo(Math.sqrt(k / K), 12)
    }
    expect(twistFactors(1.5, 0)).toEqual({ squeeze: 1.5, shear: -0, across: 1 })
  })

  it('leans the set amount on the widest wall and less on narrower ones, as an even lattice there comes back', () => {
    // What the hint says, at 1.5×: 20° on the widest wall is 10.8° at half its distance, 27.2° at one and a half.
    const at = (K: number, b: number, share: number) => twistLeanAt(K, b, share * 40, 40)
    expect(at(1.5, 20, 1).lean).toBeCloseTo(20, 9)
    expect(at(1.5, 20, 1).ratio).toBeCloseTo(1.5, 9)
    expect(at(1.5, 20, 0.5).lean).toBeCloseTo(10.8, 1)
    expect(at(1.5, 20, 1.5).lean).toBeCloseTo(27.2, 1)
    expect(at(1.5, 30, 0.5).lean).toBeCloseTo(18.1, 1)
    expect(at(2.81, 20, 0.5).lean).toBeCloseTo(10.5, 1)
    expect(at(2.5, -25, 0.75).lean).toBeCloseTo(-at(2.5, 25, 0.75).lean, 12)
    // On the line itself nothing turns: upright cells, only squeezed.
    const none = at(2.5, 20, 0)
    expect(none.lean).toBeCloseTo(0, 9)
    expect(none.ratio).toBeCloseTo(twistFactors(2.5, 20).squeeze, 9)
    // The twist set for a wall 40 from the line, on a lattice 20 and 60 from it, measured on the cells.
    const cup = cadCup({ radius: 40, height: 100, segments: 96 })
    for (const r of [20, 60]) {
      const tm = { ...twistMap(cup, 2, 25, 40), z0: 0 }, n = Math.round((2 * Math.PI * r) / 3), h = (2 * Math.PI * r) / n
      const work = lattice(r, n, 40, (h * Math.sqrt(3)) / 2), got = cellShape({ ...work, positions: twistBack(work.positions, tm) }, 0, 0, (_f, t) => t > 80)
      const want = twistLeanAt(2, 25, r * Math.cos(Math.PI / n), 40)
      expect(Math.abs(got.lean - want.lean)).toBeLessThan(0.05)
      expect(Math.abs(got.ratio - want.ratio)).toBeLessThan(0.005)
    }
  })

  it('finds the widest and narrowest walls by their planes’ distance from the line through the middle', () => {
    const box = twistRadii(cadBox(60, 70))!
    expect([box.cx, box.cy, box.z0]).toEqual([0, 0, 0])
    // A flat wall counts by its distance in, not its corners' distance out.
    expect(box.widest).toBeCloseTo(30, 12)
    expect(box.narrowest).toBeCloseTo(30, 12)
    const cup = twistRadii(cadCup({ radius: 40, height: 100, wall: 4, segments: 96 }))!
    expect(cup.widest).toBeCloseTo(40 * Math.cos(Math.PI / 96), 9)
    expect(cup.narrowest).toBeCloseTo(36 * Math.cos(Math.PI / 96), 9)
    expect(twistRadii(openSquareSheet())).toBeNull()
  })

  it('maps an even lattice on the twisted cylinder back to cells leaning the lean at the ratio', () => {
    const R = 40, H = 100, cup = cadCup({ radius: R, height: H, segments: 96 })
    for (const [K, b] of [[1.5, 20], [2.5, 30], [2, -20]]) {
      const tm = { ...twistMap(cup, K, b), z0: 0 }
      // The widest wall: the 96-sided wall's flat faces sit a little inside R.
      expect(tm.radius).toBeCloseTo(R * Math.cos(Math.PI / 96), 9)
      const n = 64, h = (2 * Math.PI * tm.radius) / n, work = lattice(tm.radius, n, Math.floor(H / tm.squeeze / (h * Math.sqrt(3) / 2)), h * Math.sqrt(3) / 2)
      const phys = twistBack(work.positions, tm), again = twistForward(phys, tm)
      for (let i = 0; i < phys.length; i++) expect(Math.abs(again[i] - work.positions[i])).toBeLessThan(1e-9)
      const got = cellShape({ ...work, positions: phys }, 0, 0, (_f, t) => t > 80)
      expect(Math.abs(got.lean - b)).toBeLessThan(0.05)
      expect(Math.abs(got.ratio - K)).toBeLessThan(0.005)
    }
  })

  it('leans more and is shorter toward a flat wall’s ends, where the twist turns the wall out of its plane', () => {
    for (const [k, lean, a, y] of [[2.5, 30, 40, 40], [1.5, 20, 40, 40], [2.5, -20, 40, 25], [2.5, 20, 30, -20], [2.5, 30, 40, 0]]) {
      const got = twistLeanAt(k, lean, a, 40, y), want = cellByTwist(k, lean, a, y, 40)
      expect(got.lean).toBeCloseTo(want.lean, 5)
      expect(got.ratio).toBeCloseTo(want.ratio, 5)
    }
    // An 80 mm box at 2.5× and 30°: about 35° and 1.9× at its corners, 30° and 2.5× mid-wall; at 1.5× and 20°, 21°.
    expect(twistLeanAt(2.5, 30, 40, 40, 40).lean).toBeCloseTo(35.43, 2)
    expect(twistLeanAt(2.5, 30, 40, 40, 40).ratio).toBeCloseTo(1.94, 2)
    expect(twistLeanAt(1.5, 20, 40, 40, 40).lean).toBeCloseTo(21.19, 2)
    // How far the widest walls reach from their nearest points to the line: half the box's side, half a facet.
    expect(twistRadii(cadBox(80, 110))!.ends).toBeCloseTo(40, 9)
    expect(twistRadii(cadCup({ radius: 40, height: 100, segments: 96 }))!.ends).toBeCloseTo(40 * Math.sin(Math.PI / 96), 9)
  })

  it('puts points on the twisted model back at the same spot of their own triangle of the model, where untwisting misses', () => {
    // A CAD box: each 60 × 70 mm wall two triangles, which the twist bends; points on them twisted are on chords.
    const box = cadBox(60, 70), tm = twistMap(box, 2.5, 25), work: Mesh = { ...box, positions: twistForward(box.positions, tm) }
    const W = work.positions, F = box.indices, pts: number[] = [], want: number[] = []
    for (let f = 0; f < F.length / 3; f++) for (const [l0, l1] of [[0.2, 0.3], [0.6, 0.1], [1 / 3, 1 / 3], [0.05, 0.9]]) {
      const l2 = 1 - l0 - l1, [a, b, c] = [F[3 * f], F[3 * f + 1], F[3 * f + 2]]
      for (let k = 0; k < 3; k++) { pts.push(l0 * W[3 * a + k] + l1 * W[3 * b + k] + l2 * W[3 * c + k]); want.push(l0 * box.positions[3 * a + k] + l1 * box.positions[3 * b + k] + l2 * box.positions[3 * c + k]) }
    }
    const { positions, far, faces } = backOnModel(Float64Array.from(pts), work, box), naive = twistBack(Float64Array.from(pts), tm)
    let off = 0, miss = 0
    for (let i = 0; i < want.length; i += 3) {
      off = Math.max(off, Math.hypot(positions[i] - want[i], positions[i + 1] - want[i + 1], positions[i + 2] - want[i + 2]))
      miss = Math.max(miss, Math.hypot(naive[i] - want[i], naive[i + 1] - want[i + 1], naive[i + 2] - want[i + 2]))
    }
    expect(far).toBeLessThan(1e-9)
    expect(off).toBeLessThan(1e-9)
    expect(miss).toBeGreaterThan(1)
    expect(Array.from(faces)).toEqual(Array.from({ length: F.length / 3 * 4 }, (_, i) => Math.floor(i / 4)))
  })

  it('moves a point to the model on a face turned its own way, so it can’t cross a thin wall', () => {
    // A 0.2 mm slab, its top facing up and its bottom down; the even remesh's top sagged to 0.09 mm, nearer the bottom.
    const slab: Mesh = { positions: Float64Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 0.2, 10, 0, 0.2, 0, 10, 0.2]), indices: Uint32Array.from([0, 2, 1, 3, 4, 5]) }
    const sag: Mesh = { positions: Float64Array.from([0, 0, 0.09, 10, 0, 0.09, 0, 10, 0.09]), indices: Uint32Array.from([0, 1, 2]) }
    const p = Float64Array.from([2, 2, 0.09])
    expect(ontoModel(p, slab, { mesh: sag, faces: Int32Array.from([0]) }, 5)[2]).toBeCloseTo(0.2, 12)
    // Without its face, the nearest is the bottom.
    expect(ontoModel(p, slab)[2]).toBeCloseTo(0, 12)
  })

  it('puts every remeshed point on the model, curved or two triangles a wall, keeping its corners', async () => {
    const cup = cadCup({ radius: 30, height: 50, segments: 64 }), box = cadBox(60, 70)
    for (const [m0, size] of [[cup, 6], [box, 8]] as [Mesh, number][]) {
      // Progress counts the even remesh first and the twisted one as one run.
      const seen: [number, number][] = []
      const out = (await remesh(m0, { ...base, size, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 25 } }, null, (p, ps) => seen.push([p, ps]))).mesh
      expect(new Set(seen.map(x => x[1])).size).toBe(1)
      expect(seen.every((x, i) => i === 0 || x[0] >= seen[i - 1][0])).toBe(true)
      expect(seen[seen.length - 1][0]).toBe(seen[0][1])
      expect(farthest(out, m0)).toBeLessThan(1e-9)
      // Only untwisting the remesh's points would leave them off the model, by the twisted chords' sag.
      expect(twistStats.naive).toBeGreaterThan(0.01)
    }
    const out = (await remesh(box, { ...base, size: 8, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 25 } })).mesh
    for (let v = 0; v < 8; v++) {
      let near = Infinity
      for (let i = 0; i < out.positions.length; i += 3) near = Math.min(near, Math.hypot(out.positions[i] - box.positions[3 * v], out.positions[i + 1] - box.positions[3 * v + 1], out.positions[i + 2] - box.positions[3 * v + 2]))
      expect(near).toBeLessThan(1e-9)
    }
  }, 60_000)

  it('leaves kept faces as they are, and names the given model’s points as the sources', async () => {
    // As the session hands it over: the cup's floor kept, its edges split, and its points locked. Its fan's triangles
    // are CAD needles, which keep their 30 mm edges, so the even remesh first must leave them unsplit too.
    const segments = 64, cup = cadCup({ radius: 30, height: 50, segments }), keep = new Uint8Array(cup.indices.length / 3)
    for (let f = 2 * segments; f < 3 * segments; f++) keep[f] = 1
    const prep = splitKeptEdges(cup, keep, 6), locked = keptPoints(prep.mesh, prep.keep)!, n = prep.mesh.positions.length / 3
    const out = await remesh(prep.mesh, { ...base, size: 6, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 25 } }, locked)
    const P = out.mesh.positions, I = out.mesh.indices, src = out.sources, G = prep.mesh.positions
    expect(farthest(out.mesh, cup)).toBeLessThan(1e-9)
    let lockedSeen = 0
    for (let v = 0; v < src.length; v++) {
      expect(src[v]).toBeLessThan(n)
      if (src[v] >= 0 && locked[src[v]]) { lockedSeen++; for (let k = 0; k < 3; k++) expect(P[3 * v + k]).toBe(G[3 * src[v] + k]) }
    }
    expect(lockedSeen).toBe(locked.reduce((a, b) => a + b, 0))
    // Each kept triangle is in the remesh, by its three points.
    const faces = new Set<string>()
    for (let f = 0; f < I.length / 3; f++) faces.add([src[I[3 * f]], src[I[3 * f + 1]], src[I[3 * f + 2]]].sort((a, b) => a - b).join(','))
    const F = prep.mesh.indices
    let keptFaces = 0
    for (let f = 0; f < F.length / 3; f++) if (prep.keep[f]) { keptFaces++; expect(faces.has([F[3 * f], F[3 * f + 1], F[3 * f + 2]].sort((a, b) => a - b).join(','))).toBe(true) }
    expect(keptFaces).toBe(segments)
  }, 60_000)

  it('keeps CAD borders and upright sharp edges under Twist exactly, as Stretched does, through the even pre-remesh', async () => {
    // Two CAD faces round a cup's wall, meeting on two upright lines at y = 0 where nothing is sharp; the floor a third.
    const cup = cadCup({ radius: 40, height: 100, segments: 96 }), nf = cup.indices.length / 3
    const cad = Int32Array.from({ length: nf }, (_, f) => (f < 2 * 96 ? (f >> 1 < 48 ? 0 : 1) : 2))
    const seam = async (twist?: number) => {
      const r = await remesh({ ...cup, cad }, { ...base, cadBorders: true, size: 8, stretch: { axis: 'z', angle: 0, ratio: 2.5, ...(twist ? { twist } : {}) } })
      const P = r.mesh.positions, on = (v: number) => Math.abs(P[3 * v + 1]) < 1e-9 && Math.abs(P[3 * v]) > 40 - 1e-9
      let length = 0
      for (let i = 0; i < r.features.length; i += 2) {
        const u = r.features[i], v = r.features[i + 1]
        if (on(u) && on(v)) length += Math.hypot(P[3 * u] - P[3 * v], P[3 * u + 1] - P[3 * v + 1], P[3 * u + 2] - P[3 * v + 2])
      }
      return length
    }
    // Both lines, bottom to top.
    expect(await seam()).toBeGreaterThan(199)
    expect(await seam(20)).toBeGreaterThan(199)
    // A box's upright edges twist into helices, which the remesh follows by chords: up to 0.06 mm off at 17.5 mm and
    // 30°, until its points go back onto the model's own lines.
    const box = await remesh(cadBox(80, 110), { ...base, size: 17.5, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 30 } })
    expect(twistStats.lines).toBeGreaterThan(0.01)
    let upright = 0
    for (const v of box.features) {
      const x = box.mesh.positions[3 * v], y = box.mesh.positions[3 * v + 1], z = box.mesh.positions[3 * v + 2]
      if (z <= 0 || z >= 110) continue
      upright++
      expect(Math.hypot(40 - Math.abs(x), 40 - Math.abs(y))).toBeLessThan(1e-9)
    }
    expect(upright).toBeGreaterThan(40)
  }, 60_000)

  it('judges a twisted remesh’s thin triangles as the engine made them, twisted, not only squeezed', async () => {
    const cup = cadCup({ radius: 40, height: 100, segments: 96 }), thin = (a: ArrayLike<number>) => Array.from(a).filter(x => x < THIN_DEG).length
    const twisted = { ...base, size: 8, stretch: { axis: 'z' as const, angle: 0, ratio: 3, twist: 30 } }, r = await remesh(cup, twisted)
    const squeezed = (m: Mesh, st: { axis: 'z'; angle: number; ratio: number }) => {
      const own = smallestAngles(m), sq = smallestAngles({ positions: scaleAlong(m.positions, stretchDirection(st), 1 / st.ratio), indices: m.indices })
      return own.map((a, f) => Math.max(a, sq[f]))
    }
    // Squeezed only, the twist's shear reads as thin: 43 of 974 here.
    expect(thin(squeezed(r.mesh, twisted.stretch))).toBeGreaterThan(20)
    expect(thin(remeshAngles(r, twisted))).toBe(0)
    // Stretched alone is judged as before.
    const plain = { ...twisted, stretch: { axis: 'z' as const, angle: 0, ratio: 3 } }, p = await remesh(cup, plain)
    expect(Array.from(remeshAngles(p, plain))).toEqual(Array.from(squeezed(p.mesh, plain.stretch)))
  }, 60_000)

  it('leans the remeshed cells on a cylinder near the lean asked, at 2.5×; no twist, or no walls, is Stretched as before', async () => {
    const cup = cadCup({ radius: 40, height: 100, segments: 96 })
    const run = async (m: Mesh, twist?: number) => (await remesh(m, { ...base, size: 8, stretch: { axis: 'z', angle: 0, ratio: 2.5, ...(twist === undefined ? {} : { twist }) } })).mesh
    const right = cellShape(await run(cup, 20), 0, 0, (_f, t) => t > 80), left = cellShape(await run(cup, -20), 0, 0, (_f, t) => t > 80), none = await run(cup)
    expect(right.lean).toBeGreaterThan(14); expect(right.lean).toBeLessThan(26)
    expect(left.lean).toBeLessThan(-14); expect(left.lean).toBeGreaterThan(-26)
    expect(Math.abs(cellShape(none, 0, 0, (_f, t) => t > 80).lean)).toBeLessThan(5)
    expect(meshHash(await run(cup, 0))).toBe(meshHash(none))
    // A flat sheet has no wall to lean on.
    const sheet = openSquareSheet(40, 8)
    expect(meshHash(await run(sheet, 20))).toBe(meshHash(await run(sheet)))
  }, 60_000)

  it('shows in the Overhang view as spiral cells on the widest wall, leaning less on narrower ones, never hiding red', () => {
    const cup = cadCup({ radius: 40, height: 100, wall: 10, segments: 96 }), r = twistRadii(cup)!, P = cup.positions, F = cup.indices
    const stretch = { axis: 'z' as const, angle: 0, ratio: 2.5 }, twist = { lean: 20, cx: r.cx, cy: r.cy, widest: r.widest }
    const tw = climbFaces(P, F, { angle: 45, stretch, twist }), sp = climbFaces(P, F, { angle: 45, stretch, aligned: true, spiral: 20 })
    // The outer wall's faces come first (cadCup's first band); the inner wall's after the floor. A facet is flat, so a
    // triangle's middle, off its foot point, turns a little out of its plane: 2.6e-5 of the ratio at 96 sides, a
    // quarter of that at twice as many.
    for (let f = 0; f < 2 * 96; f++) {
      expect(tw.need[f]).toBeCloseTo(sp.need[f], 6)
      expect(Math.abs(tw.have[f] / sp.have[f] - 1)).toBeLessThan(5e-5)
      expect(tw.kind[f]).toBe(sp.kind[f])
    }
    const inner = 3 * 96
    expect(tw.need[inner]).toBeLessThan(tw.need[0])
    expect(tw.have[inner]).toBeLessThan(tw.have[0])
    // Faces flatter than the angle stay red, and the lean can only add to them.
    const vase = sampleVase(), vr = twistRadii(vase)!
    for (const angle of [35, 45, 55]) {
      const plain = climbFaces(vase.positions, vase.indices, { angle, stretch }), twisted = climbFaces(vase.positions, vase.indices, { angle, stretch, twist: { lean: 30, cx: vr.cx, cy: vr.cy, widest: vr.widest } })
      for (let f = 0; f < plain.kind.length; f++) if (plain.kind[f] === 3) expect(twisted.kind[f]).toBe(3)
      expect(twisted.area[3]).toBeGreaterThanOrEqual(plain.area[3])
    }
  })

  it('shows a box’s cells in the Overhang view shorter and leaning more toward its corners, as they come', () => {
    const box = tube(40, 100, 8, 4), r = twistRadii(box)!, P = box.positions, F = box.indices
    const c = climbFaces(P, F, { angle: 45, stretch: { axis: 'z', angle: 0, ratio: 2.5 }, twist: { lean: 30, cx: r.cx, cy: r.cy, widest: r.widest } })
    let corner = Infinity, mid = 0
    for (let f = 0; f < F.length / 3; f++) {
      const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], e = 3 * F[3 * f + 2]
      const x = (P[a] + P[b] + P[e]) / 3, y = (P[a + 1] + P[b + 1] + P[e + 1]) / 3
      // Out along the wall from its middle: the wall x = 40 turned a quarter at a time.
      const along = Math.abs(x) > 39.99 ? y : x
      expect(c.have[f]).toBeCloseTo(twistLeanAt(2.5, 30, 40, 40, along).ratio, 5)
      if (Math.abs(along) > 35) corner = Math.min(corner, c.have[f]); else if (Math.abs(along) < 5) mid = Math.max(mid, c.have[f])
    }
    expect(corner).toBeLessThan(2.05)
    expect(mid).toBeGreaterThan(2.45)
  })

  it('treats a stretch turned 180° as along Z, in the remesh, the Overhang view and recipes alike', () => {
    const st = { axis: 'z' as const, angle: 180, ratio: 2.5, twist: 20 }
    expect(twistOf({ ...base, stretch: st })).toBe(20)
    expect(twistOf({ ...base, stretch: { ...st, angle: 90 } })).toBe(0)
    const cup = cadCup({ radius: 40, height: 100, segments: 96 }), r = twistRadii(cup)!, twist = { lean: 20, cx: r.cx, cy: r.cy, widest: r.widest }
    const turned = climbFaces(cup.positions, cup.indices, { angle: 45, stretch: st, twist }), up = climbFaces(cup.positions, cup.indices, { angle: 45, stretch: { ...st, angle: 0 }, twist })
    expect(Array.from(turned.have)).toEqual(Array.from(up.have))
    expect(Array.from(turned.kind)).toEqual(Array.from(up.kind))
    const recipe = parseRecipe(JSON.stringify({ schema: 'remesh-studio.recipe', version: 1, app: '1.14.0', source: null, up: 'z', clean: { gap: 0.05 }, steps: [{ type: 'remesh', settings: { size: 6, sharpAngle: 60, keepSharp: true, keepRims: true, graded: null, stretch: st } }] }))
    expect(recipe.steps[0].type === 'remesh' && recipe.steps[0].settings.stretch?.twist).toBe(20)
  })

  it('is kept in recipes, named as a look; 0 isn’t stored, and older recipes read as they did', () => {
    const step = (settings: Record<string, unknown>) => parseRecipe(JSON.stringify({ schema: 'remesh-studio.recipe', version: 1, app: '1.13.0', source: null, up: 'z', clean: { gap: 0.05 }, steps: [{ type: 'remesh', settings }] })).steps[0]
    const s0 = { size: 6, sharpAngle: 60, keepSharp: true, keepRims: true, graded: null }
    const on = step({ ...s0, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 20 } })
    expect(on.type === 'remesh' && on.settings.stretch?.twist).toBe(20)
    expect(stepName(on)).toBe('Remesh stretched 2.5× along Z, 6 mm across, twisted 20° right (look only)')
    const left = step({ ...s0, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: -15 } })
    expect(stepName(left)).toBe('Remesh stretched 2.5× along Z, 6 mm across, twisted 15° left (look only)')
    for (const st of [{ axis: 'z', angle: 0, ratio: 2.5 }, { axis: 'z', angle: 0, ratio: 2.5, twist: 0 }]) {
      const old = step({ ...s0, stretch: st })
      expect(old.type === 'remesh' && old.settings.stretch).toEqual({ axis: 'z', angle: 0, ratio: 2.5 })
      expect(stepName(old)).toBe('Remesh stretched 2.5× along Z, 6 mm across')
    }
    // Saved and read again, it is the same.
    const again = parseRecipe(JSON.stringify(makeRecipe('1.14.0', null, 0.05, [on]))).steps[0]
    expect(again).toEqual(on)
    // Where it can't be: out of range, turned, along X, with Aligned rows or Graded.
    expect(() => step({ ...s0, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 50 } })).toThrow(/Twist outside/)
    expect(() => step({ ...s0, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 'a lot' } })).toThrow(/Twist outside/)
    expect(() => step({ ...s0, stretch: { axis: 'z', angle: 30, ratio: 2.5, twist: 20 } })).toThrow(/Twist without/)
    expect(() => step({ ...s0, stretch: { axis: 'x', angle: 0, ratio: 2.5, twist: 20 } })).toThrow(/Twist without/)
    expect(() => step({ ...s0, aligned: true, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 20 } })).toThrow(/Twist without/)
    expect(() => step({ ...s0, graded: { minSize: 2, error: 0.05 }, stretch: { axis: 'z', angle: 0, ratio: 2.5, twist: 20 } })).toThrow(/Twist without/)
  })
})
