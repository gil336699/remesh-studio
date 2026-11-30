import { describe, expect, it } from 'vitest'
import { cellWalls, exportCellsObj, makeCells } from './cells'
import { clean, openLength } from './clean'
import { remesh } from './remesh'
import { cadCup } from './samples'

// An open cup with a sharp bottom edge, remeshed evenly, as cells are made from.
async function cup() {
  const m = clean(cadCup({ radius: 30, height: 60 })).mesh
  return (await remesh(m, { size: 4, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
}

// Each wall of each cell, with how many cells use it in each direction.
function walls(c: ReturnType<typeof makeCells>) {
  const use = new Map<string, number>()
  for (const cell of c.cells) for (let k = 0; k < cell.length; k++) {
    const key = `${cell[k]}>${cell[(k + 1) % cell.length]}`
    use.set(key, (use.get(key) ?? 0) + 1)
  }
  return use
}

describe('cells', () => {
  it('tile the surface: every wall inside is shared by two cells, turned opposite ways', async () => {
    const c = makeCells(await cup(), 30)
    const use = walls(c)
    let inner = 0, outer = 0
    for (const [key, n] of use) {
      expect(n).toBe(1)
      const [a, b] = key.split('>')
      if (use.has(`${b}>${a}`)) inner++; else outer++
    }
    expect(inner).toBeGreaterThan(outer)
  })

  it('keep the rim: the walls used by only one cell run along the rim and add up to its length (fails without rim handling)', async () => {
    const m = await cup(), c = makeCells(m, 30), use = walls(c)
    let length = 0
    for (const key of use.keys()) {
      const [a, b] = key.split('>').map(Number)
      if (use.has(`${b}>${a}`)) continue
      length += Math.hypot(c.points[3 * a] - c.points[3 * b], c.points[3 * a + 1] - c.points[3 * b + 1], c.points[3 * a + 2] - c.points[3 * b + 2])
    }
    expect(length).toBeCloseTo(openLength(m), 6)
  })

  it('stop at a sharp edge: a point on the cup’s bottom edge gets one cell on each side', async () => {
    const m = await cup(), c = makeCells(m, 30)
    const onEdge = [...Array(m.positions.length / 3).keys()].find(v => Math.abs(m.positions[3 * v + 2]) < 1e-9 && Math.hypot(m.positions[3 * v], m.positions[3 * v + 1]) > 29.9)!
    expect([...c.cellOf].filter(v => v === onEdge).length).toBe(2)
    // A point inside the wall gets one cell, through the centres of its triangles only.
    const inside = [...Array(m.positions.length / 3).keys()].find(v => m.positions[3 * v + 2] > 20 && m.positions[3 * v + 2] < 40)!
    expect([...c.cellOf].filter(v => v === inside).length).toBe(1)
  })

  it('split only at rims with Sharp edges off', async () => {
    const m = await cup(), c = makeCells(m, null)
    const onEdge = [...Array(m.positions.length / 3).keys()].find(v => Math.abs(m.positions[3 * v + 2]) < 1e-9 && Math.hypot(m.positions[3 * v], m.positions[3 * v + 1]) > 29.9)!
    expect([...c.cellOf].filter(v => v === onEdge).length).toBe(1)
  })

  it('don’t split at a face with no area, which has no direction (fails if it counts as sharp)', () => {
    // A flat fan of four triangles around point 0, one of them with no area.
    const m = { positions: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, -1, 0, 0, -1, 0, 0, 0, -1, 0]), indices: Uint32Array.from([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 1]) }
    const c = makeCells(m, 30)
    expect([...c.cellOf].filter(v => v === 0).length).toBe(1)
  })

  it('export as one OBJ polygon per cell, and draw each wall once', async () => {
    const c = makeCells(await cup(), 30)
    const obj = exportCellsObj(c, { version: 'test', size: 4 })
    expect(obj.split('\n').filter(l => l.startsWith('f ')).length).toBe(c.cells.length)
    expect(obj.split('\n')[0]).toMatch(/cells from a 4\.00 mm remesh/)
    const w = cellWalls(c)
    expect(w.length / 6).toBe(new Set([...walls(c).keys()].map(k => k.split('>').map(Number).sort((x, y) => x - y).join(','))).size)
  })
})
