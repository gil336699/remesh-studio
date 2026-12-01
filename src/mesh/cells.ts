// Voronoi-like cells: the dual through the triangles' centres, as pmp's dual() builds it, with rims and sharp edges
// kept. Each point gets the polygon through the centres of its triangles, in order around it. Because the remeshed
// triangles are even, the cells look like an even Voronoi pattern; they are not exact Voronoi cells (their walls are
// not equidistant between points, and each wall runs straight from one triangle's centre to the next, cutting slightly
// off the surface where it bends).
// - A point on a rim closes its cell along the rim, through the midpoints of its two rim edges and the point itself, so
//   the outline is kept.
// - A point on a sharp edge gets one cell on each side (one per side where sharp lines meet), closed the same way, so
//   cells stop at the edge.
// Neighbouring cells share their walls, so the cells tile the surface. Our own code, since pmp's dual() threw on the
// open vase base and has no rim handling.
import { faceNormal } from './quality'
import type { Mesh } from './types'

// points: the cells' corners, in mm. cells: each cell's corners in order, as indices into points, turned the same way
// as the triangles. cellOf: the mesh point each cell belongs to.
export type Cells = { points: Float64Array; cells: number[][]; cellOf: Int32Array }

// sharpAngle null: Sharp edges off, so cells split only at rims.
export function makeCells(m: Mesh, sharpAngle: number | null): Cells {
  const P = m.positions, F = m.indices, nv = P.length / 3, nf = F.length / 3
  const cos = sharpAngle === null ? -Infinity : Math.cos(sharpAngle * Math.PI / 180)
  const normals = Array.from({ length: nf }, (_, f) => faceNormal(m, f))
  // Corners: the points themselves, then the triangle centres, then edge midpoints as they are needed.
  const out: number[] = Array.from(P)
  const centre = (f: number) => nv + f
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) out.push((P[3 * F[3 * f] + k] + P[3 * F[3 * f + 1] + k] + P[3 * F[3 * f + 2] + k]) / 3)
  const mids = new Map<number, number>()
  const mid = (a: number, b: number) => {
    const key = a < b ? a * nv + b : b * nv + a
    let i = mids.get(key)
    if (i === undefined) { i = out.length / 3; for (let k = 0; k < 3; k++) out.push((P[3 * a + k] + P[3 * b + k]) / 2); mids.set(key, i) }
    return i
  }

  // For each point, its triangles keyed by the corner that follows it (after) and the one before it (before).
  const around: { f: number; after: number; before: number }[][] = Array.from({ length: nv }, () => [])
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    around[F[3 * f + k]].push({ f, after: F[3 * f + (k + 1) % 3], before: F[3 * f + (k + 2) % 3] })
  }
  const cells: number[][] = [], cellOf: number[] = []
  for (let v = 0; v < nv; v++) {
    const fan = around[v]
    if (!fan.length) continue
    const byAfter = new Map<number, number>(), byBefore = new Map<number, number>()
    fan.forEach((t, i) => { byAfter.set(t.after, i); byBefore.set(t.before, i) })
    // Going round v the way the triangles turn, the triangle after t is the one across t's edge to its before
    // corner, and the one before t is across its edge to its after corner.
    const next = (i: number) => byAfter.get(fan[i].before)
    const prev = (i: number) => byBefore.get(fan[i].after)
    // The fan breaks after t at a rim, at a sharp edge, or where the edge isn't shared by two triangles.
    const breaksAfter = (i: number) => {
      const j = next(i)
      if (j === undefined) return true
      const a = normals[fan[i].f], b = normals[fan[j].f]
      // A face with no area has no direction, so it never makes a sharp edge.
      if (!(a[0] || a[1] || a[2]) || !(b[0] || b[1] || b[2])) return false
      return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < cos
    }
    const starts = fan.map((_, i) => i).filter(i => { const p = prev(i); return p === undefined || breaksAfter(p) })
    if (!starts.length) {
      // No break: one cell through the centres all the way round.
      const ring: number[] = []
      for (let i: number | undefined = 0, steps = 0; i !== undefined && steps < fan.length; steps++) {
        ring.push(centre(fan[i].f))
        i = next(i)
        if (i === 0) break
      }
      cells.push(ring); cellOf.push(v)
      continue
    }
    // One cell per sector between breaks, closed through the two edge midpoints and the point itself.
    for (const first of starts) {
      const sector = [first]
      for (let i = first, steps = 0; !breaksAfter(i) && steps < fan.length; steps++) { i = next(i)!; sector.push(i) }
      const last = sector[sector.length - 1]
      cells.push([v, mid(v, fan[first].after), ...sector.map(s => centre(fan[s].f)), mid(v, fan[last].before)])
      cellOf.push(v)
    }
  }
  return { points: Float64Array.from(out), cells, cellOf: Int32Array.from(cellOf) }
}

// The cells as an OBJ: one polygon per cell, at real size in mm, only the corners the cells use.
export function exportCellsObj(c: Cells, info: { version: string; size: number | null; shape?: string | null }): string {
  const used = new Int32Array(c.points.length / 3).fill(-1), lines: string[] = []
  lines.push(`# Remesh Studio ${info.version} cells${info.size ? ` from a ${info.size.toFixed(2)} mm remesh` : ''}: ${c.cells.length} cells, the dual through the triangles' centres`)
  if (info.shape) lines.push(`# from triangles ${info.shape}`)
  lines.push('# units mm, Z up')
  const verts: string[] = [], faces: string[] = []
  let n = 0
  const fmt = (x: number) => (Math.abs(x) < 1e-12 ? '0' : String(+x.toPrecision(10)))
  for (const cell of c.cells) {
    faces.push('f ' + cell.map(i => {
      if (used[i] < 0) { used[i] = ++n; verts.push(`v ${fmt(c.points[3 * i])} ${fmt(c.points[3 * i + 1])} ${fmt(c.points[3 * i + 2])}`) }
      return used[i]
    }).join(' '))
  }
  return [...lines, ...verts, ...faces].join('\n') + '\n'
}

// The cells' walls as line segments (pairs of points), each wall once, for drawing.
export function cellWalls(c: Cells): Float32Array {
  const seen = new Set<string>(), out: number[] = []
  for (const cell of c.cells) for (let k = 0; k < cell.length; k++) {
    const a = cell[k], b = cell[(k + 1) % cell.length], key = a < b ? `${a},${b}` : `${b},${a}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(c.points[3 * a], c.points[3 * a + 1], c.points[3 * a + 2], c.points[3 * b], c.points[3 * b + 1], c.points[3 * b + 2])
  }
  return Float32Array.from(out)
}
