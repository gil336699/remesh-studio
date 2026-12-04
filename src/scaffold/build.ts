// A scaffold from the settings: its curves (scaffold/nets), then MultiPipe's pipes round them (scaffold/tubes).
import { makeCells } from '../mesh/cells'
import type { Mesh } from '../mesh/types'
import type { Stretch } from '../mesh/stretch'
import { Inside, scatterSeeds } from './inside'
import { cellsNet, graphNet, wovenNet, type Net } from './nets'
import { netsTouch, pipeNets, type PipeSizes } from './tubes'
import { voronoiGraph } from './voronoi'
import { limitPositions, type QuadNet } from '../../vendor/vessel-studio-3d/src/lib/subd'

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
export const SCAFFOLD_DEFAULTS: Omit<ScaffoldSettings, 'sizes'> = { kind: 'cells', depth: 0.4, seed: 1, cells: 150, clearance: 1, even: true, cellsFrom: 'remesh', own: { size: 6, stretch: null } }

// touching: Woven, places where the two nets' pipes run into each other; closest: the closest the two nets' pipes come,
// mm (below 0 where they touch); thin: crossings woven shallower as a thin wall, narrow rim or inside corner was near;
// wall: of those, the ones held back by a wall's other face; capped: crossings woven shallower only so their peaks
// don't fold too sharply. outside: Inside, points of the pipes' net that
// lie outside the model's skin. reach: how far MultiPipe's net strays from the curves, in radii (about 1.5 when sound).
export type ScaffoldStats = { nodes: number; struts: number; ends: number; crossings: number; dropped: number; touching?: number; closest?: number; thin?: number; capped?: number; wall?: number; outside?: number; reach?: number }

// MultiPipe's quads for each curve segment, measured: about 22 on cells, 23 on weaves, 45 on Inside's 4- to 8-way nodes.
const QUADS_PER_SEGMENT = { cells: 22, woven: 23, inside: 45 }
// The most quads a scaffold may have: 6 million triangles subdivided once, about 300 MB of STL.
export const MAX_QUADS = 750_000
/** About how many quads a scaffold of this kind makes round this many curve segments. */
export const estimateQuads = (kind: ScaffoldKind, segments: number) => Math.round(QUADS_PER_SEGMENT[kind] * segments)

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
    const { net, stats } = wovenNet(surface, s.depth, s.seed, sharpAngle, Math.max(s.sizes.node, s.sizes.strut, s.sizes.end))
    return { net, stats: { ...netCounts(net), crossings: stats.crossings, thin: stats.thin, capped: stats.capped, wall: stats.wall, dropped: 0 } }
  }
  const inside = new Inside(solid)
  const seeds = scatterSeeds(inside, s.cells, s.clearance, s.even, s.seed)
  const span = Math.max(inside.hi[0] - inside.lo[0], inside.hi[1] - inside.lo[1], inside.hi[2] - inside.lo[2])
  // Struts are cut a pipe's radius further in than the clearance, so the pipes themselves, round ends and all, stay the
  // clearance inside the skin.
  const cut = s.clearance + Math.max(s.sizes.node, s.sizes.strut, s.sizes.end)
  const { graph, dropped } = voronoiGraph(seeds, { lo: inside.lo, hi: inside.hi, keeps: (x, y, z) => inside.keeps(x, y, z, cut), step: span / 300 })
  const net = graphNet(graph)
  return { net, stats: { ...netCounts(net), crossings: 0, dropped } }
}

export type Built = { nets: { name: string; net: QuadNet }[]; stats: ScaffoldStats; ms: number }

/** The scaffold: its curves and MultiPipe's nets round them. */
export function buildScaffold(s: ScaffoldSettings, surface: Mesh, solid: Mesh, sharpAngle: number | null): Built {
  const t0 = performance.now()
  // Cells and Woven, from the mesh's edges alone, before the curves are made: a weave has four segments an edge (two
  // strands, each in two pieces), cells' walls about one. Far over, say so now, not after seconds of work.
  if (s.kind !== 'inside') {
    const edgesOf = (surface.indices.length / 3) * 1.5, early = estimateQuads(s.kind, edgesOf * (s.kind === 'woven' ? 4 : 1))
    if (early > 1.2 * MAX_QUADS) throw new Error(tooBig(s, early, surface))
  }
  const { net, stats } = scaffoldNet(s, surface, solid, sharpAngle)
  if (!net.edges.length) throw new Error(s.kind === 'inside' ? 'No struts fit inside the model, clear of its skin. Use fewer cells or a smaller edge clearance.' : 'The mesh has no edges to build pipes round.')
  const guess = estimateQuads(s.kind, net.edges.length / 2)
  if (guess > MAX_QUADS) throw new Error(tooBig(s, guess, surface))
  const nets = pipeNets(net, s.sizes)
  const quads = nets.reduce((n, p) => n + p.net.quads.length / 4, 0)
  if (quads > MAX_QUADS) throw new Error(tooBig(s, quads, surface))
  stats.reach = nets.reach
  // The counts of the curves as piped, once tidied.
  if (nets.curves) Object.assign(stats, netCounts(nets.curves))
  if (s.kind === 'woven') { const t = netsTouch(net, s.sizes); stats.touching = t.places; stats.closest = t.closest }
  if (s.kind === 'inside') {
    const inside = new Inside(solid)
    let out = 0
    // The smooth surface's own points (the net's limit positions), not the net's, which sits 1.5 radii out.
    for (const p of nets) { const L = limitPositions(p.net); for (let i = 0; i < L.length; i += 3) if (!inside.contains(L[i], L[i + 1], L[i + 2])) out++ }
    stats.outside = out
  }
  return { nets, stats, ms: performance.now() - t0 }
}

// The remesh's Triangle size, from its mean edge: the engine makes edges about 0.7 of the size asked for (measured on the
// cup and vase at 5 to 10 mm: 0.67 to 0.71).
const sizeOf = (m: Mesh) => {
  const P = m.positions, F = m.indices
  let total = 0
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) { const a = F[f + k] * 3, b = F[f + (k + 1) % 3] * 3; total += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) }
  return F.length ? total / F.length / 0.7 : 0
}
/** The refusal, with the size that would fit: quads go as one over the cells' size squared, so the size grows as the
 * square root of how far over the limit it is, with 10 % to spare, rounded up to the half mm. */
const tooBig = (s: ScaffoldSettings, quads: number, surface: Mesh) => {
  const head = `This scaffold would be about ${(quads * 8 / 1e6).toFixed(0)} million triangles, more than the browser can hold.`
  if (s.kind === 'inside') return `${head} Use fewer cells: about ${Math.max(1, Math.floor(s.cells * MAX_QUADS / quads * 0.9))} or fewer.`
  const now = s.cellsFrom === 'own' ? s.own.size : sizeOf(surface)
  const fits = Math.ceil(now * Math.sqrt(quads / MAX_QUADS) * 1.1 * 2) / 2
  return s.cellsFrom === 'own' ? `${head} Use a Size across of ${fits} mm or more.` : `${head} Remesh at a Triangle size of ${fits} mm or more, or give the cells their own shape at that size.`
}

/** Fit to the cells: pipe radii for cells L mm across. A strut a tenth of the cells' size in radius (a weave's 0.06, as
 * each edge makes two strands that pass close; Inside's 0.07), but at least 0.4 mm (0.8 mm thick, two lines of a 0.4 mm
 * nozzle) where the cells are big enough for it, up to 0.15 of their size; joints 1.2 times the strut. */
export function fitSizes(kind: ScaffoldKind, L: number): PipeSizes {
  const r = (v: number) => Math.max(0.05, Math.round(v * 20) / 20)
  const k = kind === 'inside' ? 0.07 : kind === 'woven' ? 0.06 : 0.1
  const strut = Math.max(k * L, Math.min(0.4, 0.15 * L))
  return { node: r(1.2 * strut), strut: r(strut), end: r(strut) }
}
