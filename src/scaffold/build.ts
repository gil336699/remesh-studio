// A scaffold from the settings: its curves (scaffold/nets), then MultiPipe's pipes round them (scaffold/tubes).
import { makeCells } from '../mesh/cells'
import type { Mesh } from '../mesh/types'
import type { Stretch } from '../mesh/stretch'
import { Inside, scatterSeeds } from './inside'
import { cellsNet, graphNet, wovenNet, type Net } from './nets'
import { pipeNets, type PipeSizes } from './tubes'
import { voronoiGraph } from './voronoi'
import type { QuadNet } from '../../vendor/vessel-studio-3d/src/lib/subd'

export type ScaffoldKind = 'cells' | 'woven' | 'inside'
export type ScaffoldSettings = {
  kind: ScaffoldKind; sizes: PipeSizes
  // Woven: how far each strand leaves the surface at a crossing, a share of the mean edge; and which goes over.
  depth: number; seed: number
  // Inside: how many cells, how far inside the skin the struts are cut (mm), and seeds even or random.
  cells: number; clearance: number; even: boolean
  // Cells and Woven: their cells from the remesh, or from a remesh of their own (its Triangle size, and a stretch or
  // none), so the cells can be stretched while the triangles you export stay even.
  cellsFrom: 'remesh' | 'own'; own: OwnCells
}
export type OwnCells = { size: number; stretch: Stretch | null }
export const SCAFFOLD_DEFAULTS: Omit<ScaffoldSettings, 'sizes'> = { kind: 'cells', depth: 0.5, seed: 1, cells: 150, clearance: 1, even: true, cellsFrom: 'remesh', own: { size: 6, stretch: null } }

export type ScaffoldStats = { nodes: number; struts: number; ends: number; crossings: number; dropped: number }

/** A network's nodes (three segments or more), open ends and struts (runs between those). */
export function netCounts(net: Net): { nodes: number; ends: number; struts: number } {
  const deg = new Int32Array(net.x.length)
  for (const v of net.edges) deg[v]++
  let nodes = 0, ends = 0, sum = 0
  for (const d of deg) { if (d >= 3) { nodes++; sum += d } else if (d === 1) { ends++; sum += 1 } }
  return { nodes, ends, struts: Math.round(sum / 2) }
}

/** The curves for a scaffold. surface: the mesh Cells and Woven are made from (the remesh, or the model as edited);
 * solid: the model, which Inside fills. sharpAngle: the cells' sharp edges, or null for none. */
export function scaffoldNet(s: ScaffoldSettings, surface: Mesh, solid: Mesh, sharpAngle: number | null): { net: Net; stats: ScaffoldStats } {
  if (s.kind === 'cells') {
    const net = cellsNet(makeCells(surface, sharpAngle))
    return { net, stats: { ...netCounts(net), crossings: 0, dropped: 0 } }
  }
  if (s.kind === 'woven') {
    const { net, stats } = wovenNet(surface, s.depth, s.seed)
    return { net, stats: { ...netCounts(net), crossings: stats.crossings, dropped: 0 } }
  }
  const inside = new Inside(solid)
  const seeds = scatterSeeds(inside, s.cells, s.clearance, s.even, s.seed)
  const span = Math.max(inside.hi[0] - inside.lo[0], inside.hi[1] - inside.lo[1], inside.hi[2] - inside.lo[2])
  const { graph, dropped } = voronoiGraph(seeds, { lo: inside.lo, hi: inside.hi, keeps: (x, y, z) => inside.keeps(x, y, z, s.clearance), step: span / 300 })
  const net = graphNet(graph)
  return { net, stats: { ...netCounts(net), crossings: 0, dropped } }
}

export type Built = { nets: { name: string; net: QuadNet }[]; stats: ScaffoldStats; ms: number }

/** The scaffold: its curves and MultiPipe's nets round them. */
export function buildScaffold(s: ScaffoldSettings, surface: Mesh, solid: Mesh, sharpAngle: number | null): Built {
  const t0 = performance.now()
  const { net, stats } = scaffoldNet(s, surface, solid, sharpAngle)
  if (!net.edges.length) throw new Error(s.kind === 'inside' ? 'No struts fit inside the model, clear of its skin. Use fewer cells or a smaller edge clearance.' : 'The mesh has no edges to build pipes round.')
  return { nets: pipeNets(net, s.sizes), stats, ms: performance.now() - t0 }
}
