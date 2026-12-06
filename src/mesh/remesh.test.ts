import { describe, expect, it } from 'vitest'
import { remesh, rimCorners } from './remesh'
import { clean, openLength, rimLoops } from './clean'
import { cadCup, openSquareSheet } from './samples'
import { measure, wallCheck } from './quality'

describe('even remesh', () => {
  it('keeps rims on the original rim and in place, and evens out CAD slivers', async () => {
    const { mesh } = clean(cadCup({ radius: 30, height: 60, wall: 0 }))
    const before = measure(mesh, 30)
    const out = await remesh(mesh, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true })
    const after = measure(out.mesh, 30)
    expect(before.thinShare).toBeGreaterThan(0.3)
    expect(after.thinShare).toBeLessThan(0.02)
    expect(after.edgeMax).toBeLessThan(4 * 1.25)
    expect(openLength(out.mesh)).toBeCloseTo(openLength(mesh), 0)
    // Every new rim point lies on the old rim (a circle of radius 30 at the top).
    const P = out.mesh.positions
    for (const loop of rimLoops(out.mesh)) for (const v of loop) {
      expect(Math.abs(Math.hypot(P[3 * v], P[3 * v + 1]) - 30)).toBeLessThan(0.05)
    }
    expect(after.sharpLoops).toBe(before.sharpLoops)
  })

  it('spaces a round rim evenly, on the rim, with no thin triangles beside it (1.7; fails with rims fixed)', async () => {
    // Gil's 120 mm penholder at a 17.5 mm size came out with rim edges of 3.65 and 14.5 mm and 18° triangles fanned in
    // under the short ones: pmp only splits and collapses rim edges, so the rim's spacing can't even out.
    const { mesh } = clean(cadCup({ radius: 30, height: 60, wall: 0, segments: 48 }))
    const top = Math.max(...mesh.positions.filter((_, i) => i % 3 === 2))
    const rim = (m: typeof mesh) => {
      const P = m.positions, loops = rimLoops(m), lens: number[] = [], on = new Set(loops.flat())
      for (const l of loops) l.forEach((a, i) => { const b = l[(i + 1) % l.length]; lens.push(Math.hypot(P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2])) })
      let least = 180
      const ang = (a: number, b: number, c: number) => {
        const u = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]), w = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k])
        return Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.hypot(...u) / Math.hypot(...w)) * 180 / Math.PI
      }
      const I = m.indices
      for (let f = 0; f < I.length; f += 3) {
        const [a, b, c] = [I[f], I[f + 1], I[f + 2]]
        if (on.has(a) || on.has(b) || on.has(c)) least = Math.min(least, ang(a, b, c), ang(b, c, a), ang(c, a, b))
      }
      return { spread: Math.max(...lens) / Math.min(...lens), least, loops }
    }
    const settings = { size: 15, sharpAngle: 60, keepSharp: true, keepRims: true }
    const fixed = rim((await remesh(mesh, { ...settings, slideRims: false })).mesh)
    expect(fixed.spread).toBeGreaterThan(2.5)
    const out = (await remesh(mesh, settings)).mesh, slid = rim(out)
    expect(slid.spread).toBeLessThan(1.1)
    expect(slid.least).toBeGreaterThan(35)
    expect(slid.least).toBeGreaterThan(fixed.least)
    // Still on the model's rim: on the 48-gon at the top, between its corners' circle and its sides' middles.
    const P = out.positions
    for (const v of slid.loops.flat()) {
      expect(P[3 * v + 2]).toBe(top)
      const r = Math.hypot(P[3 * v], P[3 * v + 1])
      expect(r).toBeLessThan(30 + 1e-9)
      expect(r).toBeGreaterThan(30 * Math.cos(Math.PI / 48) - 1e-9)
    }
  })

  it('keeps the four corners of a square rim (fails without the corner locks)', async () => {
    const sheet = openSquareSheet(40, 40)
    expect(rimCorners(sheet, 30).length).toBe(4)
    const out = await remesh(sheet, { size: 5, sharpAngle: 30, keepSharp: true, keepRims: true })
    const P = out.mesh.positions
    const corners = [[0, 0], [40, 0], [40, 40], [0, 40]]
    for (const [x, y] of corners) {
      let best = Infinity
      for (let i = 0; i < P.length; i += 3) best = Math.min(best, Math.hypot(P[i] - x, P[i + 1] - y))
      expect(best).toBeLessThan(1e-9)
    }
  })

  it('keeps a thin wall\'s two faces apart (fails without the guard)', async () => {
    // A tapered cup with a 1.2 mm wall, made of long thin CAD triangles like the spring pot. Without the guard,
    // pmp's nearest-point projection puts points on the wall's other face; the fixture proves that first.
    const { mesh } = clean(cadCup({ radius: 30, height: 110, wall: 1.2, taper: 5 }))
    const plain = await remesh(mesh, { size: 5.3, sharpAngle: 30, keepSharp: true, keepRims: true, guard: false })
    expect(wallCheck(mesh, plain.mesh, 5.3).facingAway).toBeGreaterThan(0)
    const guarded = await remesh(mesh, { size: 5.3, sharpAngle: 30, keepSharp: true, keepRims: true })
    const check = wallCheck(mesh, guarded.mesh, 5.3)
    expect(check.facingAway).toBe(0)
    expect(check.far).toBe(0)
  })

  it('gives the same mesh every time', async () => {
    const { mesh } = clean(cadCup({ radius: 20, height: 30, wall: 0 }))
    const a = await remesh(mesh, { size: 3, sharpAngle: 30, keepSharp: true, keepRims: true })
    const b = await remesh(mesh, { size: 3, sharpAngle: 30, keepSharp: true, keepRims: true })
    expect(Array.from(a.mesh.positions)).toEqual(Array.from(b.mesh.positions))
    expect(Array.from(a.mesh.indices)).toEqual(Array.from(b.mesh.indices))
  })

  it('leaves kept points exactly where they were', async () => {
    const { mesh } = clean(cadCup({ radius: 20, height: 30, wall: 0 }))
    const keep = new Uint8Array(mesh.positions.length / 3)
    for (let v = 0; v < keep.length; v++) if (mesh.positions[3 * v + 2] < 10) keep[v] = 1
    const out = await remesh(mesh, { size: 3, sharpAngle: 30, keepSharp: true, keepRims: true }, keep)
    let checked = 0
    out.sources.forEach((src, v) => {
      if (src >= 0 && keep[src]) {
        checked++
        for (let k = 0; k < 3; k++) expect(out.mesh.positions[3 * v + k]).toBe(mesh.positions[3 * src + k])
      }
    })
    expect(checked).toBeGreaterThan(10)
  })
})
