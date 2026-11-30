import { describe, expect, it } from 'vitest'
import { clean, rimLoops } from './clean'
import { brush, deleteFaces, faceNeighbours, flatArea, grow, invert, keptPoints, selectionArea, shrink, topFlatArea } from './edit'
import { edgeProblems } from './meshCheck'
import { maxPointsFor, remesh } from './remesh'
import { sectionX, thinnestWall } from './quality'
import { cadCup } from './samples'

const cup = () => clean(cadCup({ radius: 30, height: 60, wall: 1.2 })).mesh

describe('editing', () => {
  it('Open the top removes the top ring of a closed cup and leaves two rims', () => {
    const m = cup()
    const top = topFlatArea(m)!
    expect(top).not.toBeNull()
    const sel = new Uint8Array(m.indices.length / 3)
    for (const f of top) sel[f] = 1
    // The top ring is a 1.2 mm annulus at radius 30: its area is about π(30² − 28.8²).
    expect(selectionArea(m, sel)).toBeCloseTo(Math.PI * (30 ** 2 - 28.8 ** 2), -1)
    const { mesh, deleted } = deleteFaces(m, sel, new Uint8Array(sel.length))
    expect(deleted).toBe(top.length)
    expect(rimLoops(mesh).length).toBe(2)
  })

  it('Flat area picks the whole flat bottom and nothing else', () => {
    const m = clean(cadCup({ radius: 30, height: 60 })).mesh
    const bottomFace = [...Array(m.indices.length / 3).keys()].find(f => [0, 1, 2].every(c => m.positions[3 * m.indices[3 * f + c] + 2] === 0))!
    const area = flatArea(m, bottomFace)
    expect(area.length).toBe(64)
  })

  it('grows, shrinks and inverts a selection', () => {
    const m = cup(), nb = faceNeighbours(m)
    const sel = new Uint8Array(m.indices.length / 3); sel[0] = 1
    const g = grow(m, sel, nb)
    expect(g.reduce((a, b) => a + b, 0)).toBe(1 + nb[0].length)
    expect(shrink(m, g, nb)[0]).toBe(1)
    expect(invert(sel).reduce((a, b) => a + b, 0)).toBe(sel.length - 1)
  })

  it('brushes faces near a point', () => {
    const m = clean(cadCup({ radius: 30, height: 60 })).mesh
    const sel = brush(m, new Uint8Array(m.indices.length / 3), [0, 0, 0], 5, true)
    expect(sel.reduce((a, b) => a + b, 0)).toBe(64) // every bottom fan triangle touches the centre
  })

  it('a delete leaves a clean surface', () => {
    const m = cup(), sel = new Uint8Array(m.indices.length / 3)
    for (let f = 0; f < 40; f++) sel[f] = 1
    const { mesh } = deleteFaces(m, sel, new Uint8Array(sel.length))
    expect(edgeProblems(mesh.indices)).toBeGreaterThan(0) // now open, so edges are used once
    expect(mesh.indices.length / 3).toBe(m.indices.length / 3 - 40)
  })

  it('kept faces survive the remesh exactly (fails if the keep mask is ignored)', async () => {
    const m = clean(cadCup({ radius: 30, height: 60 })).mesh
    const keep = new Uint8Array(m.indices.length / 3)
    for (const f of flatArea(m, [...Array(m.indices.length / 3).keys()].find(f => [0, 1, 2].every(c => m.positions[3 * m.indices[3 * f + c] + 2] === 0))!)) keep[f] = 1
    const out = await remesh(m, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true }, keptPoints(m, keep))
    // The bottom fan's centre point and its 64 triangles are still there, untouched.
    const centre = [...out.sources].indexOf([...Array(m.positions.length / 3).keys()].find(v => m.positions[3 * v] === 0 && m.positions[3 * v + 1] === 0)!)
    expect(centre).toBeGreaterThanOrEqual(0)
    let fan = 0
    for (let f = 0; f < out.mesh.indices.length; f += 3) if ([0, 1, 2].some(c => out.mesh.indices[f + c] === centre)) fan++
    expect(fan).toBe(64)
  })
})

describe('runaway safety net', () => {
  // The real runaway (kept faces beside long CAD edges, fixed in the engine patch by locking edges from a new point
  // to a locked one) was found and checked on a real spring pot; no small fixture reproduces it. This checks the net
  // that stops any such runaway with a clear message instead of a hang.
  it('stops a remesh that grows past its point cap, and says why (fails without the cap)', async () => {
    const m = cup()
    await expect(remesh(m, { size: 2, sharpAngle: 30, keepSharp: true, keepRims: true, maxPoints: 500 })).rejects.toThrow(/kept adding points, far past the 500 /)
  })
  it('counts points after each pass, not at the peak while splitting long CAD slivers (fails if checked while splitting)', async () => {
    // A tapered CAD cup whose walls are 110 mm slivers: splitting them first makes many more points than the end.
    const m = clean(cadCup({ radius: 30, height: 110, wall: 1.2, taper: 5 })).mesh
    const s = { size: 3, sharpAngle: 30, keepSharp: true, keepRims: true }
    const free = await remesh(m, { ...s, maxPoints: 10_000_000 })
    const out = await remesh(m, { ...s, maxPoints: Math.ceil(1.5 * free.mesh.positions.length / 3) })
    expect(out.mesh.positions.length).toBe(free.mesh.positions.length)
  }, 30_000)
  it('leaves the cap far above a normal remesh', async () => {
    const m = cup(), out = await remesh(m, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true })
    expect(out.mesh.positions.length / 3).toBeLessThan(maxPointsFor(m, 4) / 4)
  })
})

describe('checks', () => {
  it('measures a 1.2 mm wall, and finds none on a single sheet', () => {
    expect(thinnestWall(cup())!.thickness).toBeCloseTo(1.2, 1)
    expect(thinnestWall(clean(cadCup({ radius: 30, height: 60 })).mesh)).toBeNull()
  })
  it('cuts a section through the middle', () => {
    const segs = sectionX(cup(), 0)
    expect(segs.length % 5).toBe(0)
    expect(segs.length / 5).toBeGreaterThan(4)
  })
})
