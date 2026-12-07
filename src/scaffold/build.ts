// A scaffold from the settings: its curves (scaffold/nets), then MultiPipe's pipes round them (scaffold/tubes).
import { makeCells } from '../mesh/cells'
import type { Mesh } from '../mesh/types'
import type { Stretch } from '../mesh/stretch'
import { Inside, scatterSeeds } from './inside'
import { alongHardEdges, hardEdgeGap, offsetRings, traceEdges } from './edges'
import { cellsNet, graphNet, wovenNet, type Net } from './nets'
import { netQuads, netsTouch, pipeNets, type Nets, type PipeSizes } from './tubes'
import { voronoiGraph } from './voronoi'
import { bedOf, checkOnly, printability, SEG, slopeOf, steepen, type SteepStats } from './steep'
import { closestOnTriangle, FaceGrid, faceNormal } from '../mesh/quality'
import { bedOfPlate, platePieces, subMesh, type Piece } from './solid'
import { BELOW, FOOT, type PlateSpec } from './plate'
import { selectionArea } from '../mesh/edit'
import { limitPositions } from '../../vendor/hippo-pipe/src'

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
  // prints without supports. Not yet for Woven, whose crossings' two strands would have to move together, nor Inside,
  // whose foam has low points that start in mid-air whatever its struts' angles. reshape (1.10, Arches and easing): flat
  // struts become pointed arches, or are eased steeper when only a little flat (scaffold/steep); the cells then stop
  // being the triangles' exact dual. Off (the default): the scaffold is checked only, and the triangles are to meet the
  // rule (Aligned rows lay them so, mesh/aligned.ts, rowTaller); what stays too flat is shown.
  selfSupport: boolean; leastAngle: number; reshape: boolean
  // Bridges (1.10): a flat strut is left as it is where it can print as a bridge: between two joints held from below,
  // at most bridgeSpan mm long (0: no bridges), its highest point at most bridgeRise of the strut's thickness above its lowest.
  bridgeSpan: number; bridgeRise: number
  // Solid faces (1.12), Cells and Woven: faces painted Solid in the Edit tab become a plate, built into the pipes' SubD
  // (1.13, scaffold/plate), this thick in mm from its outer face (a base's: the bed), or null to match the pipes: its
  // inner face level with the tops of the ring of pipe round it. See scaffold/plate and scaffold/solid.
  solidThickness: number | null
}
export type OwnCells = { size: number; stretch: Stretch | null }
export const SCAFFOLD_DEFAULTS: Omit<ScaffoldSettings, 'sizes'> = { kind: 'cells', depth: 0.4, seed: 1, cells: 150, clearance: 1, even: true, cellsFrom: 'remesh', own: { size: 6, stretch: null }, rings: true, ringGap: 0.4, selfSupport: true, leastAngle: 45, reshape: false, bridgeSpan: 7.5, bridgeRise: 0.65, solidThickness: null }
// The least angle's range, degrees: above 60 most cells become arches. The default, 45°, and the bridges' are from an
// overhang coupon printed on a Bambu A1 mini (0.4 mm nozzle, 0.12 mm layers, PLA Basic at 205 °C, fan full, 3 mm
// MultiPipe struts, 7.5 mm rungs between Y joints, two copies of each angle, 5 Dec 2026): rungs were clean at 0 to 20°
// (bridges), curled or failed at 25 to 35° (one of two clean at 25°; each layer hanging out past the last), as did
// short joint branches at 34 and 36°, and clean at 40°. Each limit keeps
// 5° in hand: 45° for struts, and for bridges 0.65 of the strut's thickness of rise, the 20° rung's (0.86) less 5°.
// Untested: bridges over 7.5 mm, shorter steeper ones, other struts, layers, filaments and nozzles; at 0.16 mm layers
// each one hangs out a third more, at 0.20 mm two thirds.
export const LEAST_ANGLE_RANGE: [number, number] = [10, 60]
export const BRIDGE_SPAN_RANGE: [number, number] = [0, 20]
export const BRIDGE_RISE_RANGE: [number, number] = [0, 1.5]

// touching: Woven, places where the two nets' pipes run into each other; closest: the closest the two nets' pipes come,
// mm (below 0 where they touch); thin: crossings woven shallower as a thin wall, narrow rim or inside corner was near;
// pieces: each net's separate pieces, as piped (1.6); floating: of those, how many don't reach the bed (their lowest
// point over 0.5 mm above the scaffold's). wall: of those, the ones held back by a wall's other face; capped: crossings woven shallower only so their peaks
// don't fold too sharply. outside: Inside, points of the pipes' net that
// lie outside the model's skin. reach: how far MultiPipe's net strays from the curves, in radii (about 1.5 when sound).
// steep: Self-supporting's work (scaffold/steep), and least: the flattest counted strut as piped, degrees. solid (1.12):
// the faces made solid, their area (mm²), the plate's thickness (mm) and whether it lies on the bed; subd (1.13): built
// into the pipes' SubD, or else fused with them as in 1.12, and why.
export type ScaffoldStats = { nodes: number; struts: number; ends: number; crossings: number; dropped: number; touching?: number; closest?: number; thin?: number; capped?: number; wall?: number; pieces?: number[]; floating?: number; outside?: number; reach?: number; steep?: SteepStats; solid?: { faces: number; area: number; thickness: number; onBed: boolean; ms?: number; subd?: boolean; why?: string } }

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

// The bridges Self-supporting allows, in mm, from the settings: the rise is a share of the strut's thickness (twice its
// radius).
export const bridgeOf = (s: Pick<ScaffoldSettings, 'bridgeSpan' | 'bridgeRise' | 'sizes'>) => (s.bridgeSpan > 0 ? { span: s.bridgeSpan, rise: s.bridgeRise * 2 * s.sizes.strut } : null)

/** The curves for a scaffold. surface: the mesh Cells and Woven are made from (the remesh, or the model as edited);
 * solid: the model, which Inside fills. sharpAngle: the cells' sharp edges, or null for none. */
export function scaffoldNet(s: ScaffoldSettings, surface: Mesh, solid: Mesh, sharpAngle: number | null): { net: Net; stats: ScaffoldStats } {
  // Rims and sharp edges follow the model's own edges, spaced half a mean edge apart (about a third of a cell).
  const trueEdges = (net: Net) => traceEdges(net, surface, solid, sharpAngle, 0.5 * meanEdge(surface), 2 * Math.max(s.sizes.node, s.sizes.strut, s.sizes.end)).net
  const radius = Math.max(s.sizes.node, s.sizes.strut, s.sizes.end)
  if (s.kind === 'cells') {
    let net = trueEdges(trimStubs(cellsNet(makeCells(surface, sharpAngle)))), steep: SteepStats | undefined
    if (s.selfSupport && s.reshape) {
      const gap = hardEdgeGap([surface, solid], sharpAngle)
      ;({ net, stats: steep } = steepen(net, { angle: s.leastAngle, ...surfaceOf(surface), edgeGap: p => gap(p, 2 * radius), edgeMin: Math.min(s.sizes.node, s.sizes.strut, s.sizes.end) * 1.1, kept: alongHardEdges([surface, solid], sharpAngle), minPiece: radius, bridge: bridgeOf(s) }))
    } else if (s.selfSupport) steep = checkOnly(net, s.leastAngle, alongHardEdges([surface, solid], sharpAngle))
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

// nets: each system's MultiPipe net, and the curves they were built round, once tidied (1.13: with the solid faces'
// plate built into one, when it could be).
// plate (1.12): the solid faces' plate, as closed pieces to fuse with the pipes (none when it is in the nets), the bed
// to cut them flat at, and the largest crumb the union may leave, mm³ (scaffold/fuse).
export type Built = { nets: Nets; stats: ScaffoldStats; ms: number; plate?: { pieces: Piece[]; bed: number | null; crumb: number } }

/** The scaffold: its curves and MultiPipe's nets round them. solidFaces (1.12): which of surface's faces are solid, so
 * Cells and Woven are made from the others and the solid ones become a plate (1.13: built into the pipes' SubD where it
 * can be, else fused with them afterwards). */
export function buildScaffold(s: ScaffoldSettings, whole: Mesh, solid: Mesh, sharpAngle: number | null, solidFaces: Uint8Array | null = null): Built {
  const t0 = performance.now()
  const solidCount = s.kind !== 'inside' && solidFaces ? solidFaces.reduce((a, b) => a + b, 0) : 0
  if (solidCount && solidCount === whole.indices.length / 3) throw new Error('Every face is painted Solid, so there are none left for the cells. Choose Stop solid on some faces in the Edit tab.')
  const surface = solidCount ? subMesh(whole, f => !solidFaces![f]) : whole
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
  // Solid faces (1.13): the plate's two faces in the pipes' cage. Its outer face is the bed under a base (cut FOOT pipe
  // radii above the pipes' undersides, its cage BELOW under the surface), else level with the pipes' outsides; its
  // inner face as thick inward from there, matching the pipes level with the ring's tops.
  const r = s.sizes.strut
  let spec: PlateSpec | undefined, patch: Mesh | undefined, onBed = false, face = r, thickness = 0
  if (solidCount) {
    patch = subMesh(whole, f => !!solidFaces![f])
    onBed = bedOfPlate(patch, whole, r) !== null
    face = onBed ? (1 - FOOT) * r : r
    thickness = s.solidThickness ?? face + r
    spec = { patch, r, band: Math.max(s.sizes.node, s.sizes.strut, s.sizes.ring ?? 0), inner: face - thickness, outer: onBed ? BELOW * r : r }
  }
  const nets = pipeNets(net, s.sizes, undefined, stats.steep ? s.leastAngle : undefined, spec)
  const quads = netQuads(nets)
  if (quads > MAX_QUADS) throw new Error(tooBig(s, quads, surface))
  stats.reach = nets.reach
  let plate: Built['plate']
  if (patch) {
    const area = selectionArea(whole, solidFaces!)
    if (nets.plate && !('fail' in nets.plate)) {
      // In the SubD: the pipes' one net, cut flat at the bed under a base (scaffold/fuse).
      plate = { pieces: [], bed: onBed ? bedOfPlate(patch, whole, face) : null, crumb: r ** 3 }
      stats.solid = { faces: solidCount, area, thickness, onBed, subd: true }
    } else {
      // Not in the SubD (scaffold/plate says why): 1.12's plate, fused with the pipes, its outer face where the pipes'
      // outsides are, a strut radius out; matching the pipes, a strut thick.
      const t = s.solidThickness ?? 2 * r, bed = bedOfPlate(patch, whole, r)
      plate = { pieces: platePieces(patch, r, t, r), bed, crumb: r ** 3 }
      stats.solid = { faces: solidCount, area, thickness: t, onBed: bed !== null, subd: false, why: nets.plate && 'fail' in nets.plate ? nets.plate.fail : 'no pipe runs round their outline' }
    }
  }
  // The counts of the curves as piped, once tidied.
  if (nets.curves) { Object.assign(stats, netCounts(nets.curves)); Object.assign(stats, piecesOf(nets.curves)) }
  if (s.kind === 'woven') { const t = netsTouch(net, s.sizes); stats.touching = t.places; stats.closest = t.closest }
  // The curves as MultiPipe is given them, once tidied and forks widened, under the printable rule: every segment, the
  // forks' short branches too. The flattest not a bridge, and where the too-flat ones are, to show and count.
  if (stats.steep && nets.curves) {
    const c = nets.curves, kept = alongHardEdges([surface, solid], sharpAngle), p = printability(c, { angle: s.leastAngle, bridge: bridgeOf(s) }, kept)
    const at: number[] = []
    let lowest = Infinity, least = 90
    // The bed as the rule takes it: the lowest point on a segment (the clean-up can leave points unused).
    const z0 = bedOf(c)
    for (let e = 0; e < c.edges.length; e += 2) {
      const a = c.edges[e], b = c.edges[e + 1], k = p.kind[e / 2]
      if (k === SEG.flat || k === SEG.flatEdge) { at.push(c.x[a], c.y[a], c.z[a], c.x[b], c.y[b], c.z[b]); lowest = Math.min(lowest, c.z[a] - z0, c.z[b] - z0) }
      if (k === SEG.steep || k === SEG.flat) least = Math.min(least, slopeOf(c, a, b))
    }
    stats.steep.least = least
    stats.steep.rule = { ...p.counts, lowest: Number.isFinite(lowest) ? lowest : 0, at, ...p.failed }
    // Checked only: the bridges and what stays too flat are the curves' own.
    if (!s.reshape) { stats.steep.bridges = p.counts.bridge; stats.steep.left = p.counts.flat }
  }
  if (s.kind === 'inside') {
    const inside = new Inside(solid)
    let out = 0
    // The smooth surface's own points (the net's limit positions), not the net's, which sits 1.5 radii out.
    for (const p of nets) { const L = limitPositions(p.net); for (let i = 0; i < L.length; i += 3) if (!inside.contains(L[i], L[i + 1], L[i + 2])) out++ }
    stats.outside = out
  }
  return { nets, stats, ms: performance.now() - t0, ...(plate ? { plate } : {}) }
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

