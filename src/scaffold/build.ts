// A scaffold from the settings: its curves (scaffold/nets), then MultiPipe's pipes round them (scaffold/tubes).
import { makeCells } from '../mesh/cells'
import type { Mesh } from '../mesh/types'
import type { Stretch } from '../mesh/stretch'
import { Inside, scatterSeeds } from './inside'
import { alongHardEdges, hardEdgeGap, offsetRings, traceEdges } from './edges'
import { cellsNet, graphNet, wovenNet, type Net } from './nets'
import { netsTouch, pipeNets, type PipeSizes } from './tubes'
import { voronoiGraph } from './voronoi'
import { leastSlope, steepen, type SteepStats } from './steep'
import { closestOnTriangle, FaceGrid, faceNormal } from '../mesh/quality'
import { limitPositions, type QuadNet } from '../../vendor/hippo-pipe/src'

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
  // Woven: rim rings (1.6), the triangles' outside and the Voronoi net's inside, and the least gap between a ring and the
  // other net's pipes beside it, mm.
  rings: boolean; ringGap: number
  // Cells: Self-supporting (1.7), no strut flatter than leastAngle degrees from level (the recipe's up, Z), for FDM
  // prints without supports. Flat struts become pointed arches, or are eased steeper when only a little flat
  // (scaffold/steep). Not yet for Woven, whose crossings' two strands would have to move together, nor Inside, whose
  // foam has low points that start in mid-air whatever its struts' angles.
  selfSupport: boolean; leastAngle: number
}
export type OwnCells = { size: number; stretch: Stretch | null }
export const SCAFFOLD_DEFAULTS: Omit<ScaffoldSettings, 'sizes'> = { kind: 'cells', depth: 0.4, seed: 1, cells: 150, clearance: 1, even: true, cellsFrom: 'remesh', own: { size: 6, stretch: null }, rings: true, ringGap: 0.4, selfSupport: true, leastAngle: 35 }
// The least angle's range, degrees. Low enough for a printer's own measured limit (the flattest rung between two joints
// that prints clean, plus 5°: short rungs bridge, so it can be well under the 45° rule); above 60 most cells become arches.
export const LEAST_ANGLE_RANGE: [number, number] = [10, 60]

// touching: Woven, places where the two nets' pipes run into each other; closest: the closest the two nets' pipes come,
// mm (below 0 where they touch); thin: crossings woven shallower as a thin wall, narrow rim or inside corner was near;
// pieces: each net's separate pieces, as piped (1.6); floating: of those, how many don't reach the bed (their lowest
// point over 0.5 mm above the scaffold's). wall: of those, the ones held back by a wall's other face; capped: crossings woven shallower only so their peaks
// don't fold too sharply. outside: Inside, points of the pipes' net that
// lie outside the model's skin. reach: how far MultiPipe's net strays from the curves, in radii (about 1.5 when sound).
// steep: Self-supporting's work (scaffold/steep), and least: the flattest counted strut as piped, degrees.
export type ScaffoldStats = { nodes: number; struts: number; ends: number; crossings: number; dropped: number; touching?: number; closest?: number; thin?: number; capped?: number; wall?: number; pieces?: number[]; floating?: number; outside?: number; reach?: number; steep?: SteepStats }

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
  // Rims and sharp edges follow the model's own edges, spaced half a mean edge apart (about a third of a cell).
  const trueEdges = (net: Net) => traceEdges(net, surface, solid, sharpAngle, 0.5 * meanEdge(surface), 2 * Math.max(s.sizes.node, s.sizes.strut, s.sizes.end)).net
  const radius = Math.max(s.sizes.node, s.sizes.strut, s.sizes.end)
  if (s.kind === 'cells') {
    let net = trueEdges(trimStubs(cellsNet(makeCells(surface, sharpAngle)))), steep: SteepStats | undefined
    if (s.selfSupport) {
      const gap = hardEdgeGap([surface, solid], sharpAngle)
      ;({ net, stats: steep } = steepen(net, { angle: s.leastAngle, ...surfaceOf(surface), edgeGap: p => gap(p, 2 * radius), edgeMin: Math.min(s.sizes.node, s.sizes.strut, s.sizes.end) * 1.1, kept: alongHardEdges([surface, solid], sharpAngle), minPiece: radius }))
    }
    return { net, stats: { ...netCounts(net), crossings: 0, dropped: 0, ...(steep ? { steep } : {}) } }
  }
  if (s.kind === 'woven') {
    const woven = wovenNet(surface, s.depth, s.seed, sharpAngle, Math.max(s.sizes.node, s.sizes.strut, s.sizes.end), true, s.rings), stats = woven.stats
    const net = offsetRings(trueEdges(woven.net), solid, s.ringGap, s.sizes.ring ?? s.sizes.node, s.sizes.strut, sharpAngle)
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

// nets: each system's MultiPipe net, and the curves they were built round, once tidied.
export type Built = { nets: { name: string; net: QuadNet }[] & { curves?: Net }; stats: ScaffoldStats; ms: number }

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
  if (nets.curves) { Object.assign(stats, netCounts(nets.curves)); Object.assign(stats, piecesOf(nets.curves)) }
  if (s.kind === 'woven') { const t = netsTouch(net, s.sizes); stats.touching = t.places; stats.closest = t.closest }
  // The flattest strut as MultiPipe is given it, once tidied.
  if (stats.steep && nets.curves) stats.steep.least = leastSlope(nets.curves, alongHardEdges([surface, solid], sharpAngle))
  if (s.kind === 'inside') {
    const inside = new Inside(solid)
    let out = 0
    // The smooth surface's own points (the net's limit positions), not the net's, which sits 1.5 radii out.
    for (const p of nets) { const L = limitPositions(p.net); for (let i = 0; i < L.length; i += 3) if (!inside.contains(L[i], L[i + 1], L[i + 2])) out++ }
    stats.outside = out
  }
  return { nets, stats, ms: performance.now() - t0 }
}

/** The surface near a point: its nearest triangle's normal, and how far the point lies from it. */
export function surfaceOf(m: Mesh): { normal: (p: number[]) => number[] | null; distance: (p: number[]) => number; project: (p: number[]) => number[] } {
  const grid = new FaceGrid(m)
  return {
    normal: p => { const h = grid.nearest([p[0], p[1], p[2]]); return h.face >= 0 ? faceNormal(m, h.face) : null },
    distance: p => grid.nearest([p[0], p[1], p[2]]).distance,
    project: p => { const h = grid.nearest([p[0], p[1], p[2]]); return h.face >= 0 ? closestOnTriangle([p[0], p[1], p[2]], m, h.face) : p },
  }
}

// The remesh's Triangle size, from its mean edge: the engine makes edges about 0.7 of the size asked for (measured on the
// cup and vase at 5 to 10 mm: 0.67 to 0.71).
const meanEdge = (m: Mesh) => {
  const P = m.positions, F = m.indices
  let total = 0
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) { const a = F[f + k] * 3, b = F[f + (k + 1) % 3] * 3; total += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) }
  return F.length ? total / F.length : 0
}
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

/** Each system's separate pieces, and how many pieces don't reach the bed (the scaffold's lowest point, within 0.5 mm). */
export function piecesOf(net: Net): { pieces: number[]; floating: number } {
  const up = Int32Array.from({ length: net.x.length }, (_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]]; return a }
  for (let e = 0; e < net.edges.length; e += 2) up[find(net.edges[e])] = find(net.edges[e + 1])
  const low = new Map<number, { z: number; sys: number }>()
  let z0 = Infinity
  for (const v of net.edges) {
    const r = find(v), o = low.get(r)
    if (!o) low.set(r, { z: net.z[v], sys: net.sys[v] }); else o.z = Math.min(o.z, net.z[v])
    z0 = Math.min(z0, net.z[v])
  }
  const pieces = [0, 0]
  let floating = 0
  for (const o of low.values()) { pieces[o.sys ? 1 : 0]++; if (o.z > z0 + 0.5) floating++ }
  return { pieces: pieces[1] ? pieces : [pieces[0]], floating }
}

/** The net without hanging walls: a run of segments from an open end back to the joint it hangs from goes. On a very
 * coarse remesh, whose folds become sharp edges, some cells' walls stop at such an edge with nothing to meet (9 on the
 * sample vase at 31.8 mm); their round ends hold nothing up and push into the pipe beside them. */
export function trimStubs(net: Net): Net {
  const deg = new Int32Array(net.x.length), at: number[][] = net.x.map(() => [])
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; deg[a]++; deg[b]++; at[a].push(e); at[b].push(e) }
  const gone = new Uint8Array(net.edges.length / 2), todo: number[] = []
  for (let v = 0; v < deg.length; v++) if (deg[v] === 1) todo.push(v)
  while (todo.length) {
    const v = todo.pop()!
    if (deg[v] !== 1) continue
    const e = at[v].find(k => !gone[k / 2])
    if (e === undefined) continue
    gone[e / 2] = 1
    const w = net.edges[e] === v ? net.edges[e + 1] : net.edges[e]
    deg[v]--; deg[w]--
    if (deg[w] === 1) todo.push(w)
  }
  if (!gone.some(g => g)) return net
  const edges: number[] = []
  for (let e = 0; e < net.edges.length; e += 2) if (!gone[e / 2]) edges.push(net.edges[e], net.edges[e + 1])
  return { ...net, edges }
}

