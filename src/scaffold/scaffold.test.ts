import { describe, expect, it } from 'vitest'
import { makeCells } from '../mesh/cells'
import { edgeUse } from '../mesh/meshCheck'
import { remesh } from '../mesh/remesh'
import { cadCup, openSquareSheet, sampleVase } from '../mesh/samples'
import type { Mesh } from '../mesh/types'
import { buildScaffold, fitSizes, netCounts, scaffoldNet, SCAFFOLD_DEFAULTS, surfaceOf } from './build'
import { alongHardEdges, hardEdges, TOLERANCE } from './edges'
import { arch, bedOf, counted, islands, leastSlope, slopeOf, steepen } from './steep'
import { readStep } from '../mesh/stepFixtures'
import { steepLine } from '../components/advice'
import { Inside } from './inside'
import { cellsNet, wovenNet } from './nets'
import { netRadii, netsTouch, pipeNets, PIPE, tidyNet, tubeMeshes, tubeStep, widenForks } from './tubes'
import { Rng } from './random'
import { voronoiEdges, type Vec3 } from './voronoi'

const box = (w: number, d: number, h: number): Mesh => ({
  positions: Float64Array.from([0, 0, 0, w, 0, 0, w, d, 0, 0, d, 0, 0, 0, h, w, 0, h, w, d, h, 0, d, h]),
  indices: Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]),
})
const closed = (p: { positions: ArrayLike<number>; indices: Uint32Array }) => { let bad = 0; for (const [, f] of edgeUse(p.indices, p.positions.length / 3).faces) if (f.length !== 2) bad++; return bad }

describe('Scaffold curves', () => {
  it('Cells: one pipe curve along every wall of the remesh’s cells, shared walls once', async () => {
    const m = (await remesh(cadCup({ radius: 20, height: 30, wall: 0 }), { size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const c = makeCells(m, 30), net = cellsNet(c)
    const sides = c.cells.reduce((n, cell) => n + cell.length, 0)
    // Every inner wall is a side of two cells; rim walls of one.
    expect(net.edges.length / 2).toBeGreaterThan(sides / 2 - 1)
    expect(net.edges.length / 2).toBeLessThan(sides)
    const keys = new Set<string>()
    for (let e = 0; e < net.edges.length; e += 2) { const k = [net.edges[e], net.edges[e + 1]].sort((a, b) => a - b).join(); expect(keys.has(k)).toBe(false); keys.add(k) }
    // Cell corners where three walls meet: the triangle centres.
    expect(netCounts(net).nodes).toBeGreaterThan(m.indices.length / 3 * 0.9)
  })

  it('Woven: every inner edge crosses its dual once, one strand over and one under, twice the depth apart, but for corner stubs', () => {
    // A sheet standing on its bottom edge (in the x–z plane, normal along y): woven as any wall, the bed only below it.
    const flat = openSquareSheet(40, 8), P = flat.positions
    const sheet = { positions: Float64Array.from({ length: P.length }, (_, i) => (i % 3 === 0 ? P[i] : i % 3 === 1 ? 0 : P[i - 1])), indices: flat.indices }
    const nf = sheet.indices.length / 3
    const { net, stats } = wovenNet(sheet, 0.3, 4)
    const nv = sheet.positions.length / 3, uses = new Map<number, number>()
    for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) { const a = sheet.indices[f * 3 + k], b = sheet.indices[f * 3 + (k + 1) % 3], key = Math.min(a, b) * nv + Math.max(a, b); uses.set(key, (uses.get(key) ?? 0) + 1) }
    const inner = [...uses.values()].filter(u => u === 2).length
    // A corner triangle (two rim edges) has one crossing, and its Voronoi stub into the corner goes: that crossing goes
    // too, and the triangles' strand there lies flat along its edge.
    let corners = 0
    for (let f = 0; f < nf; f++) { let rim = 0; for (let k = 0; k < 3; k++) { const a = sheet.indices[f * 3 + k], b = sheet.indices[f * 3 + (k + 1) % 3]; if (uses.get(Math.min(a, b) * nv + Math.max(a, b)) === 1) rim++ } if (rim === 2) corners++ }
    expect(corners).toBeGreaterThan(0)
    expect(stats.crossings).toBe(inner - corners)
    // Each crossing's two peaks sit at ±depth × edge off the sheet, one over and one under.
    const h = 0.3 * stats.edge
    let over = 0, under = 0
    for (let i = 0; i < net.y.length; i++) { if (Math.abs(net.y[i] - h) < 1e-9) over++; else if (Math.abs(net.y[i] + h) < 1e-9) under++; else expect(Math.abs(net.y[i])).toBeLessThan(1e-9) }
    expect(over + under).toBe(2 * (inner - corners))
    expect(over).toBe(under)
    // Away from the rim (next to it the green always goes over), a fair coin: the triangles' strand goes over about
    // half the time.
    const inside = (i: number) => net.x[i] > 5.5 && net.x[i] < 34.5 && net.z[i] > 5.5 && net.z[i] < 34.5
    const pale = net.y.map((y, i) => (net.sys[i] === 0 && Math.abs(y) > 1e-9 && inside(i) ? y : 0)).filter(y => y !== 0)
    expect(pale.length).toBeGreaterThan(50)
    const aOver = pale.filter(y => y > 0).length / pale.length
    expect(aOver).toBeGreaterThan(0.35)
    expect(aOver).toBeLessThan(0.65)
  })

  it('weaves a flat sheet lying on the bed as one net, flat, framed by the other (1.6)', () => {
    // No room to weave two nets on the bed: the green lies flat across the sheet, the pale on its rim.
    const { net } = wovenNet(openSquareSheet(40, 8), 0.3, 4)
    expect(net.z.every(z => Math.abs(z) < 1e-9)).toBe(true)
  })

  it('Voronoi edges lie where three seeds are nearest at once, or on the box', () => {
    const lo: Vec3 = [0, 0, 0], hi: Vec3 = [30, 30, 30], r = new Rng(3), n = 50
    const p = Float64Array.from({ length: n * 3 }, () => r.next() * 30)
    const g = voronoiEdges(p, lo, hi)
    const onBox = (q: number[]) => q.some((v, a) => Math.abs(v - lo[a]) < 1e-6 || Math.abs(v - hi[a]) < 1e-6)
    for (let e = 0; e < g.edges.length; e += 2) {
      const a = g.edges[e], b = g.edges[e + 1], m = [(g.x[a] + g.x[b]) / 2, (g.y[a] + g.y[b]) / 2, (g.z[a] + g.z[b]) / 2]
      const d = Array.from({ length: n }, (_, i) => Math.hypot(p[i * 3] - m[0], p[i * 3 + 1] - m[1], p[i * 3 + 2] - m[2])).sort((u, v) => u - v)
      expect(d[2] - d[0] < 1e-5 || onBox(m)).toBe(true)
    }
  })

  it('Inside: tells inside from outside, and keeps the clearance', () => {
    const inside = new Inside(box(40, 30, 20))
    expect(inside.contains(20, 15, 10)).toBe(true)
    expect(inside.contains(41, 15, 10)).toBe(false)
    expect(inside.contains(20, 15, -1)).toBe(false)
    expect(inside.keeps(20, 15, 1.5, 2)).toBe(false)
    expect(inside.keeps(20, 15, 2.5, 2)).toBe(true)
  })
})

describe('Scaffold pipes', () => {
  it('Node, Strut and End sizes: nodes and open ends keep theirs, struts ease to theirs', () => {
    // A star of three long arms, points 1 mm apart.
    const net = { x: [0], y: [0], z: [0], edges: [] as number[], sys: [0] }
    for (const [dx, dy] of [[1, 0], [-0.5, 0.866], [-0.5, -0.866]]) {
      let last = 0
      for (let i = 1; i <= 20; i++) { net.x.push(dx * i); net.y.push(dy * i); net.z.push(0); net.sys.push(0); net.edges.push(last, net.x.length - 1); last = net.x.length - 1 }
    }
    const r = netRadii(net, { node: 1, strut: 0.5, end: 0.3 })
    expect(r[0]).toBe(1)
    expect(r[20]).toBe(0.3)
    expect(r[10]).toBeCloseTo(0.5, 6)
    expect(r[1]).toBeGreaterThan(0.5)
  })

  it('builds closed Rhino MultiPipe pipes round the cells, and a STEP of closed solids', async () => {
    expect(PIPE.forks).toBe('rhino')
    const m = (await remesh(cadCup({ radius: 15, height: 20, wall: 0 }), { size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 0.6, strut: 0.5, end: 0.5 } }, m, m, 30)
    const { parts } = tubeMeshes(b.nets, 1)
    for (const p of parts) expect(closed(p)).toBe(0)
    const step = tubeStep(b.nets, 'cup')
    expect(step.stats.solids).toBeGreaterThanOrEqual(1)
    expect(step.chunks.join('')).toMatch(/B_SPLINE_SURFACE/)
  })

  it('Woven builds two nets, each its own closed part', () => {
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes: { node: 0.4, strut: 0.3, end: 0.3 } }, openSquareSheet(40, 6), openSquareSheet(40, 6), null)
    expect(b.nets.map(n => n.name)).toEqual(['Triangles', 'Cells'])
    for (const p of tubeMeshes(b.nets, 1).parts) expect(closed(p)).toBe(0)
  })

  it('Inside fills a closed box with struts, cut the clearance inside its skin', () => {
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'inside', cells: 60, clearance: 1, sizes: { node: 0.8, strut: 0.6, end: 0.6 } }, box(40, 30, 20), box(40, 30, 20), null)
    expect(b.stats.struts).toBeGreaterThan(150)
    expect(b.stats.nodes).toBeGreaterThan(80)
  })
})

describe('Scaffold fixes after the 1.4 QA', () => {
  it('Inside keeps its pipes inside the skin, with no spike where two struts leave a joint side by side', () => {
    // The README's box: in 1.4.0 a 36 mm spike left it, from two struts cut at the clearance 0.2 mm apart.
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'inside', cells: 150, clearance: 1, sizes: { node: 0.85, strut: 0.7, end: 0.7 } }, box(50, 35, 25), box(50, 35, 25), null)
    expect(b.stats.outside).toBe(0)
    expect(b.stats.reach).toBeLessThan(3)
    const P = tubeMeshes(b.nets, 1).parts[0].positions
    for (let i = 0; i < P.length; i += 3) {
      expect(P[i]).toBeGreaterThan(-0.05); expect(P[i]).toBeLessThan(50.05)
      expect(P[i + 1]).toBeGreaterThan(-0.05); expect(P[i + 1]).toBeLessThan(35.05)
      expect(P[i + 2]).toBeGreaterThan(-0.05); expect(P[i + 2]).toBeLessThan(25.05)
    }
  })

  it('Woven crosses a sharp edge round its convex side, clear of the pale pipe along it (1.6)', async () => {
    // Before 1.6 nothing crossed a sharp edge; with the green net crossing every one, a solid cup still touches nowhere.
    const cup = (await remesh(cadCup({ radius: 25, height: 40, wall: 0 }), { size: 6, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const sizes = { node: 0.45, strut: 0.4, end: 0.4 }
    const woven = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'woven', depth: 0.4, sizes }, cup, cup, 30)
    expect(woven.stats.touching).toBe(0)
  })

  it('refuses a scaffold too big for the browser, before building it, and says what to change', () => {
    const fine = openSquareSheet(40, 130)
    expect(() => buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 0.05, strut: 0.05, end: 0.05 } }, fine, fine, null)).toThrow(/more than the browser can hold.*Triangle size of [0-9.]+ mm or more/)
  })

  it('always smooths the pipes at least once, even past the triangle budget', () => {
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 0.4, strut: 0.3, end: 0.3 } }, openSquareSheet(40, 8), openSquareSheet(40, 8), null)
    expect(tubeMeshes(b.nets, 2, 1).levels).toBe(1)
  })

  it('hippo-pipe’s MultiPipe builds as it did when the pin was set (v1.4.0): a change shows on a pin move', () => {
    // An uneven 5-way joint and a small Inside lattice, whose numbers moved from Vessel Studio 3D 1.20.2 (60,550.3 and 9,878) to
    // 1.20.3 (60,591.1 and 9,894), and to 1.21.1; hippo-pipe v1.0.0 (the engine moved out of Vessel Studio 3D) built the same, and 10,432 in the lattice from Remesh 1.5.5, whose clean-up bridges hairpins. hippo-pipe v1.1.0 joins a mouth to
    // its first ring at Rhino's turn and keeps close corners apart where a pipe would be left too few sides: 56,061.7 → 56,383.5 and 10,432 → 10,430.
    // hippo-pipe v1.2.0 joins bands at Rhino's turns: the same numbers (the joint has no tube between two nodes), though 1,133 of the lattice's quads join differently.
    // hippo-pipe v1.3.0 turns rings between two nodes along the pair nearest seen along the tube, and measures a straight tube's last band from Rhino's ring start: the same numbers, though 39 of the lattice's 10,224 points move (0.14 mm median, 0.58 mm at most) and 73 quads change.
    // hippo-pipe v1.4.0 joins a strut too short for a ring from its smaller mouth as Rhino does: the same numbers, though 78 of the lattice's 10,224 smoothed points move and 179 quads change.
    // When a pin move changes them, look at the scaffolds, then update these numbers with the new pin.
    const net = { x: [0], y: [0], z: [0], edges: [] as number[], sys: [0] }
    for (const a of [[10, 0, 0], [-2, 9, 1], [-3, -4, 8], [-4, -5, -7], [1, 3, -9]]) { net.x.push(a[0]); net.y.push(a[1]); net.z.push(a[2]); net.sys.push(0); net.edges.push(0, net.x.length - 1) }
    const star = pipeNets(net, { node: 1, strut: 0.8, end: 0.8 })
    expect(star.reduce((k, p) => k + p.net.quads.length / 4, 0)).toBe(360)
    const P = tubeMeshes(star, 2).parts[0].positions
    let sum = 0
    for (let i = 0; i < P.length; i++) sum += Math.abs(P[i])
    expect(sum).toBeCloseTo(56383.549, 1)
    const lattice = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'inside', cells: 60, clearance: 1, sizes: { node: 0.85, strut: 0.7, end: 0.7 } }, box(40, 30, 20), box(40, 30, 20), null)
    expect(lattice.nets.reduce((k, p) => k + p.net.quads.length / 4, 0)).toBe(10430)
  })
})


describe('Woven on thin walls', () => {
  it('keeps the strands woven into a thin wall from its two faces apart, and weaves a solid shallower only beside its sharp edges', async () => {
    // A cup with a 3 mm wall and floor at 7 mm triangles: each strand going in went 1.9 mm in, so those from the two faces
    // met inside the wall (1,340 touching places).
    const sizes = { node: 0.5, strut: 0.4, end: 0.4 }
    const walled = (await remesh(cadCup({ radius: 30, height: 60, wall: 3 }), { size: 7, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const w = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes }, walled, cadCup({ radius: 30, height: 60, wall: 3 }), 30)
    // Away from its 3 mm rim strip, narrower than the weave (two sharp edges 3 mm apart, see the README's limits).
    expect(netsTouch(w.net, sizes).at.filter(p => p[2] < 58).length).toBeLessThan(10)
    expect(w.stats.thin).toBeGreaterThan(0)
    // No strand so sharply peaked that the hairpin rule drops it: the weave keeps its struts, with few open ends.
    expect(netCounts(widenForks(tidyNet(w.net, sizes).net).net).ends).toBeLessThan(20)
    const solidModel = cadCup({ radius: 30, height: 60, wall: 0 })
    const solid = (await remesh(solidModel, { size: 7, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const s = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes }, solid, solidModel, 30)
    expect(netsTouch(s.net, sizes).places).toBe(0)
    // Only beside its sharp edges, where strands sunk from the two faces meet inside, and on the bed.
    expect(s.stats.thin).toBeLessThan(s.stats.crossings * 0.1)
  })
})

describe('Woven Voronoi net', () => {
  it('stays whole through the clean-up before MultiPipe: no strand dropped as a hairpin', async () => {
    // The sample vase at 7.1 mm: beside its rims and sharp base edge, Voronoi points with two strands folded sharper than
    // 45° were dropped as hairpins, with the strands on either side, leaving 14 open ends.
    const sizes = { node: 0.5, strut: 0.45, end: 0.45 }
    const m = (await remesh(sampleVase(), { size: 7.1, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const { net } = wovenNet(m, 0.4, 1, 30, sizes.node)
    const clean = widenForks(tidyNet(net, sizes).net).net
    const voronoi = (n: typeof net) => { const d = new Map<number, number>(); let segs = 0; for (let e = 0; e < n.edges.length; e += 2) if (n.sys[n.edges[e]] === 1) { segs++; for (const v of [n.edges[e], n.edges[e + 1]]) d.set(v, (d.get(v) ?? 0) + 1) } return { segs, ends: [...d.values()].filter(c => c === 1).length } }
    expect(voronoi(clean).ends).toBe(0)
    expect(voronoi(clean).segs).toBeGreaterThanOrEqual(voronoi(net).segs)
  })
})

describe('Clean-up keeps curves whole', () => {
  it('bridges a hairpin instead of cutting the curve there', () => {
    // A closed ring with one point folded back at 20°: dropping its two segments broke the ring into two open ends.
    const net = { x: [0, 10, 20, 30, 20, 10], y: [0, -5, -5, 0, 5, 5], z: [0, 0, 0, 0, 0, 0], edges: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0], sys: [0, 0, 0, 0, 0, 0] }
    net.x.push(0); net.y.push(25); net.z.push(0); net.sys.push(0)
    // Point 6 a spike off point 5's side: 5 → 6 → 0 folds sharply at 6.
    net.edges.splice(10, 2, 5, 6, 6, 0)
    net.x[6] = 2; net.y[6] = 40
    const out = widenForks(net).net
    const deg = new Map<number, number>()
    for (const v of out.edges) deg.set(v, (deg.get(v) ?? 0) + 1)
    expect([...deg.values()].filter(d => d === 1).length).toBe(0)
    expect(out.x.length).toBe(6)
  })

  it('leaves Woven with no open ends on stretched cells in a walled cup, either net', async () => {
    // At 12 mm, stretched 3× up Z and turned 45°: corner triangles' one-strand Voronoi points left 15 stubs.
    const sizes = { node: 0.85, strut: 0.7, end: 0.7 }
    const m = (await remesh(cadCup({ radius: 30, height: 60, wall: 3 }), { size: 12, sharpAngle: 30, keepSharp: true, keepRims: true, stretch: { axis: 'z', angle: 45, ratio: 3 } })).mesh
    const { net } = wovenNet(m, 0.4, 1, 30, sizes.node)
    const clean = widenForks(tidyNet(net, sizes).net).net
    const deg = new Map<number, number>()
    for (const v of clean.edges) deg.set(v, (deg.get(v) ?? 0) + 1)
    expect([...deg.values()].filter(d => d === 1).length).toBe(0)
  })
})

describe('Woven: walls thinner than the depth, and what the counts mean', () => {
  it('keeps the strands inside a wall thinner than the weave depth', async () => {
    // A 1.5 mm wall at 7 mm triangles: the depth is 1.9 mm, so from the strand's tip the wall's far face was already
    // behind, the wall was missed, and the strands went through it (1,565 touching places with 0.4 mm pipes).
    const sizes = { node: 0.2, strut: 0.2, end: 0.2 }
    const model = cadCup({ radius: 30, height: 60, wall: 1.5 })
    const m = (await remesh(model, { size: 7, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const { net, stats } = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes }, m, model, 30)
    // Away from its 1.5 mm rim strip, far narrower than the weave.
    expect(netsTouch(net, sizes).at.filter(p => p[2] < 58).length).toBeLessThan(20)
    expect(stats.thin).toBeGreaterThan(1000)
  })

  it('counts a weave held shallow by the peak cap apart from one held by a wall', () => {
    // A sheet standing up has no wall: nothing is thin, though some peaks are capped.
    const flat = openSquareSheet(40, 8), P = flat.positions
    const sheet = { positions: Float64Array.from({ length: P.length }, (_, i) => (i % 3 === 0 ? P[i] : i % 3 === 1 ? 0 : P[i - 1])), indices: flat.indices }
    const { stats } = wovenNet(sheet, 0.6, 4, 30, 0.4)
    expect(stats.thin).toBe(0)
    expect(stats.capped).toBeGreaterThan(0)
  })

  it('fits pipes at least 0.8 mm thick where the cells are big enough, and no thicker than they hold', () => {
    expect(2 * fitSizes('woven', 4).strut).toBeCloseTo(0.8, 6)
    expect(2 * fitSizes('woven', 20).strut).toBeCloseTo(2.4, 6)
    expect(2 * fitSizes('woven', 2).strut).toBeCloseTo(0.6, 6)
    expect(fitSizes('cells', 8).node).toBeGreaterThan(fitSizes('cells', 8).strut)
  })
})

describe('Woven across sharp edges (1.6)', () => {
  it('crosses every sharp edge with the green net, so each net is one piece and both reach the bed', async () => {
    // The sample vase at 8 mm: the green net stopped either side of the base edge, in 2 pieces, one off the bed.
    const sizes = { node: 0.5, strut: 0.4, end: 0.4 }
    const m = (await remesh(sampleVase(), { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const { net, stats } = wovenNet(m, 0.4, 1, 30, sizes.node)
    const clean = widenForks(tidyNet(net, sizes).net).net
    const pieces = (s: number) => {
      const up = Int32Array.from({ length: clean.x.length }, (_, i) => i), f = (a: number): number => { while (up[a] !== a) a = up[a] = up[up[a]]; return a }
      const used = new Set<number>()
      for (let e = 0; e < clean.edges.length; e += 2) if (clean.sys[clean.edges[e]] === s) { used.add(clean.edges[e]); used.add(clean.edges[e + 1]); up[f(clean.edges[e])] = f(clean.edges[e + 1]) }
      const low = new Map<number, number>()
      for (const v of used) low.set(f(v), Math.min(low.get(f(v)) ?? Infinity, clean.z[v]))
      return [...low.values()]
    }
    let z0 = Infinity
    for (let i = 2; i < m.positions.length; i += 3) z0 = Math.min(z0, m.positions[i])
    for (const s of [0, 1]) { const p = pieces(s); expect(p.length).toBe(1); expect(p[0]).toBeLessThan(z0 + 0.5) }
    // Every sharp inner edge (the base edge's) is crossed once.
    const F = m.indices, P = m.positions, nf = F.length / 3, faces = new Map<string, number[]>()
    const fn = (f: number) => { const a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3; const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]) || 1; return n.map(x => x / l) }
    for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) { const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3], key = `${Math.min(a, b)},${Math.max(a, b)}`; faces.set(key, [...(faces.get(key) ?? []), f]) }
    let sharpEdges = 0
    for (const fs of faces.values()) if (fs.length === 2) { const p = fn(fs[0]), q = fn(fs[1]); if (p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < Math.cos(Math.PI / 6)) sharpEdges++ }
    expect(sharpEdges).toBeGreaterThan(20)
    expect(stats.edgeCrossings).toBe(sharpEdges)
  })
})

describe('True hard edges (1.6)', () => {
  it('runs the curves along a rim or sharp edge on the model\'s own edge, not the remesh triangles\' edges', async () => {
    // The sample vase at 15 mm: the rim and base edge were the remesh's chords, up to 0.32 mm off the model's edges.
    const model = sampleVase()
    const m = (await remesh(model, { size: 15, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const { net } = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 0.5, strut: 0.4, end: 0.4 } }, m, model, 30)
    const segs = hardEdges(model, 30)
    const d = (p: number[]) => Math.min(...segs.map(s => { const u = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], w = [p[0] - s.a[0], p[1] - s.a[1], p[2] - s.a[2]], uu = u[0] ** 2 + u[1] ** 2 + u[2] ** 2, t = Math.max(0, Math.min(1, (w[0] * u[0] + w[1] * u[1] + w[2] * u[2]) / (uu || 1))); return Math.hypot(w[0] - u[0] * t, w[1] - u[1] * t, w[2] - u[2] * t) }))
    let along = 0, most = 0
    for (let e = 0; e < net.edges.length; e += 2) {
      const a = net.edges[e], b = net.edges[e + 1], A = [net.x[a], net.y[a], net.z[a]], B = [net.x[b], net.y[b], net.z[b]]
      if (d(A) > 1e-6 || d(B) > 1e-6) continue
      along++
      for (const f of [0.25, 0.5, 0.75]) most = Math.max(most, d(A.map((x, k) => x + (B[k] - x) * f)))
    }
    expect(along).toBeGreaterThan(100)
    // Within the tolerance, or a little more where a pipe is wider than the model's own points are apart (1.6.1: no
    // traced piece is shorter than a pipe's width, which made creases beside joints). From 1.7 rim points slide between
    // the model's own points, so the piece beside a joint skips one of them a little more often: 0.061 mm here.
    expect(most).toBeLessThan(TOLERANCE + 0.015)
  })
})

describe('Woven rings and the bed (1.6)', () => {
  it('stands both nets on the bed and keeps the rim rings the Ring gap apart', async () => {
    // The sample vase at 8 mm, standing on its base: the routes round the base edge went 6 mm below it, so only the
    // green net touched the bed and the pale one hung 3 mm above.
    const sizes = { node: 0.5, strut: 0.4, end: 0.4 }, model = sampleVase()
    const m = (await remesh(model, { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const gapOf = async (ringGap: number) => {
      const { net } = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes, ringGap }, m, model, 30)
      const low = [0, 1].map(s => Math.min(...net.z.filter((_, i) => net.sys[i] === s && net.edges.includes(i))))
      // The rim rings: the closest a ring point of one net comes to a ring point of the other, less both rings' radii.
      const ring = (s: number) => net.x.map((_, i) => i).filter(i => net.ring?.[i] === 1 && net.sys[i] === s)
      let closest = Infinity
      for (const i of ring(0)) for (const j of ring(1)) closest = Math.min(closest, Math.hypot(net.x[i] - net.x[j], net.y[i] - net.y[j], net.z[i] - net.z[j]))
      return { low, apart: closest - 2 * sizes.node, rings: ring(0).length }
    }
    const a = await gapOf(0.6), b = await gapOf(1)
    // The smooth pipes, as printed: both nets' lowest points level, on the bed (a woven base's green dips a radius below the
    // bed line where it passes under, so its rounded pipe reaches the bed).
    const { net: built } = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes }, m, model, 30)
    const parts = tubeMeshes(pipeNets(built, sizes), 1).parts.map(p => { let lo = Infinity; for (let i = 2; i < p.positions.length; i += 3) lo = Math.min(lo, p.positions[i]); return lo })
    expect(Math.abs(parts[0] - parts[1])).toBeLessThan(0.1)
    // Nothing below the model's lowest level, the bed, but the woven base's green dips, a radius.
    let z0 = Infinity
    for (let i = 2; i < model.positions.length; i += 3) z0 = Math.min(z0, model.positions[i])
    expect(Math.min(a.low[0], a.low[1])).toBeGreaterThan(z0 - sizes.node - 1e-6)
    expect(a.rings).toBeGreaterThan(20)
    expect(a.apart).toBeGreaterThan(0.6 - 0.05)
    expect(b.apart).toBeGreaterThan(a.apart + 0.3)
  })
})

describe('Woven on a sloping bottom (1.6)', () => {
  it('keeps every strand above the bed where a sloping face comes down to it', async () => {
    // A bowl narrowing to a 3 mm foot ring on the bed: strands sinking under its sloping bottom went 1.6 mm below the bed.
    const seg = 96, rows = [[3, 0], [20, 6], [30, 20], [32, 40]], P: number[] = [], F: number[] = []
    rows.forEach(([r, z]) => { for (let i = 0; i < seg; i++) { const t = (2 * Math.PI * i) / seg; P.push(r * Math.cos(t), r * Math.sin(t), z) } })
    for (let k = 0; k < rows.length - 1; k++) for (let i = 0; i < seg; i++) { const j = (i + 1) % seg, a = k * seg + i, b = k * seg + j, c = (k + 1) * seg + j, d = (k + 1) * seg + i; F.push(a, b, c, a, c, d) }
    const model = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
    const m = (await remesh(model, { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const { net } = scaffoldNet({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes: fitSizes('woven', 8) }, m, model, 30)
    expect(Math.min(...net.z)).toBeGreaterThan(-1e-6)
  })
})

describe('Cells on a very coarse remesh (1.6.1)', () => {
  it('leaves no wall hanging where the cells stop at a fold of the remesh', async () => {
    // The sample vase at 31.8 mm: its folds became sharp edges, and 9 cell walls stopped there, round ends pushing into
    // the pipes beside them.
    const model = sampleVase(), m = (await remesh(model, { size: 31.8, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: fitSizes('cells', 31.8) }, m, model, 30)
    expect(b.stats.ends).toBe(0)
    expect(b.stats.pieces).toEqual([1])
  })
})

describe('A woven base (1.6.1)', () => {
  it('weaves both nets into a base on the bed as on the walls, where there is room above it, and both stand on it', async () => {
    // The sample vase's base, one sheet: in 1.6.0 it carried the green net alone.
    const sizes = { node: 0.4, strut: 0.4, end: 0.4 }, model = sampleVase()
    const m = (await remesh(model, { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true })).mesh
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'woven', sizes }, m, model, 30)
    const c = (b.nets as { curves?: ReturnType<typeof scaffoldNet>['net'] }).curves!
    // The base weaves as the walls do (1.6.4): its pale points sit up off the bed, round the surface raised by the depth,
    // and each net comes down to the bed where it passes under. In 1.6.3 the pale points lay flat on the bed.
    const deg = new Map<number, number>()
    for (const v of c.edges) deg.set(v, (deg.get(v) ?? 0) + 1)
    const inBase = (v: number) => Math.hypot(c.x[v], c.y[v]) < 25 && c.z[v] < 8
    const nodes = [...deg].filter(([v, d]) => d >= 3 && c.sys[v] === 0 && inBase(v)).map(([v]) => c.z[v])
    expect(nodes.length).toBeGreaterThan(20)
    expect(nodes.filter(z => z > 1).length).toBeGreaterThan(nodes.length * 0.9)
    for (const s of [0, 1]) expect(c.z.filter((z, v) => c.sys[v] === s && inBase(v) && z < 0.3).length).toBeGreaterThan(20)
    expect(b.stats.pieces).toEqual([1, 1])
    expect(b.stats.floating).toBe(0)
    expect(b.stats.touching).toBe(0)
  })
})

describe('Self-supporting Cells (1.7)', () => {
  // 1.7's settings: 35°, no bridges, arches and easing (1.10 made 45°, bridges and checking only the default).
  const V17 = { leastAngle: 35, bridgeSpan: 0, reshape: true }
  // The flattest strut as MultiPipe is given it (tidied, forks widened), not counting the bed and kept edges, and the
  // points a print would start in mid-air.
  const check = (b: ReturnType<typeof buildScaffold>, surface: Mesh, model: Mesh, sharp: number) => {
    const curves = b.nets.curves!, kept = alongHardEdges([surface, model], sharp)
    let flat = 0
    const z0 = bedOf(curves)
    for (let e = 0; e < curves.edges.length; e += 2) if (counted(curves, curves.edges[e], curves.edges[e + 1], z0, kept) && slopeOf(curves, curves.edges[e], curves.edges[e + 1]) < 35) flat++
    return { least: leastSlope(curves, kept), flat, islands: islands(curves).length }
  }

  it('makes a flat strut a pointed arch whose halves climb at the angle, on a wall or a leaning surface', () => {
    const s = Math.sin((35 * Math.PI) / 180), slope = (a: number[], b: number[]) => (Math.asin(Math.abs(b[2] - a[2]) / Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])) * 180) / Math.PI
    // A level strut 10 mm long on a wall facing +Y: the top at its middle, 5·tan 35° up.
    const wall = arch([0, 0, 0], [10, 0, 0], [0, 1, 0], s, 1)!
    expect(wall.top[0]).toBeCloseTo(5, 6); expect(wall.top[2]).toBeCloseTo(5 * Math.tan((35 * Math.PI) / 180), 6)
    expect(slope([0, 0, 0], wall.top)).toBeCloseTo(35, 4); expect(slope(wall.top, [10, 0, 0])).toBeCloseTo(35, 4)
    // On a surface leaning back 40° from upright, a strut climbing 10°: both halves at 35°, the higher shorter.
    const n = [0, Math.cos((40 * Math.PI) / 180), Math.sin((40 * Math.PI) / 180)], d = [10, 0, 10 * Math.tan((10 * Math.PI) / 180) * Math.cos((40 * Math.PI) / 180)]
    d[1] = -d[2] * n[2] / n[1]
    const lean = arch([0, 0, 0], d, n, s, 0.1)!
    expect(slope([0, 0, 0], lean.top)).toBeGreaterThan(35 - 1e-6); expect(slope(lean.top, d)).toBeGreaterThan(35 - 1e-6)
    // A surface flatter than the angle has no way up steep enough.
    expect(arch([0, 0, 0], [10, 0, 0], [0, Math.sin(0.5), Math.cos(0.5)], s, 1)).toBeNull()
  })

  it('leaves no strut of a stretched cup flatter than 35°, starts nothing in mid-air, and stays one piece', async () => {
    // A Stretch can't do it: stretched 1.5× up, a level cell wall stays level (52 struts under 35° before).
    const model = cadCup({ radius: 25, height: 50, wall: 0 })
    const m = (await remesh(model, { size: 8, sharpAngle: 30, keepSharp: true, keepRims: true, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })).mesh
    const settings = { ...SCAFFOLD_DEFAULTS, ...V17, kind: 'cells' as const, sizes: fitSizes('cells', 8) }
    const before = check(buildScaffold({ ...settings, selfSupport: false }, m, model, 30), m, model, 30)
    const b = buildScaffold(settings, m, model, 30), after = check(b, m, model, 30)
    expect(before.flat).toBeGreaterThan(30)
    expect(after.least).toBeGreaterThanOrEqual(35)
    expect(after.islands).toBe(0)
    expect(b.stats.steep!.split).toBeGreaterThan(0)
    expect(b.stats.ends).toBe(0)
    expect(b.stats.pieces).toEqual([1])
    expect(b.stats.reach).toBeLessThan(2)
    // At 45° too.
    expect(check(buildScaffold({ ...settings, leastAngle: 45 }, m, model, 30), m, model, 30).least).toBeGreaterThanOrEqual(45)
  })

  it('leaves no strut of Gil’s Vpenholder_2 flatter than 35°, as remeshed by its recipe (size 15, stretched 1.5× up)', async () => {
    // Its 120 mm print failed at 25.8 mm, where flat cell tops curled and the nozzle knocked them off. The top rim stays
    // level, as the model has it.
    const model = await readStep('Vpenholder_2')
    const m = (await remesh(model, { size: 15, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })).mesh
    const settings = { ...SCAFFOLD_DEFAULTS, ...V17, kind: 'cells' as const, sizes: fitSizes('cells', 15) }
    const before = check(buildScaffold({ ...settings, selfSupport: false }, m, model, 60), m, model, 60)
    const b = buildScaffold(settings, m, model, 60), after = check(b, m, model, 60)
    expect(before.flat).toBeGreaterThan(100)
    expect(after.least).toBeGreaterThanOrEqual(35)
    expect(after.islands).toBe(0)
    expect(b.stats.steep!.kept).toBeGreaterThan(10)
    expect(b.stats.ends).toBe(0)
    expect(b.stats.pieces).toEqual([1])
    expect(b.stats.reach).toBeLessThan(2)
  })

  it('at the 120 mm size that failed: nothing in mid-air, nothing above the rim, the rim level, and says what stays flat', async () => {
    // 120Vpenholder.step is Vpenholder_2 at 1.6×. Its first builds left 2 joints in mid-air (an arch took a joint's only
    // way down), put an arch's top 1.1 mm above the rim (between two rim points), and moved joints so near the rim that
    // the clean-up joined them to it, pulling the rim 0.5 mm off level (2.6°).
    const m0 = await readStep('Vpenholder_2'), model = { ...m0, positions: m0.positions.map(x => x * 1.6) }
    const m = (await remesh(model, { size: 15, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })).mesh
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, ...V17, kind: 'cells', sizes: fitSizes('cells', 15) }, m, model, 60), c = b.nets.curves!
    let top = -Infinity
    for (let i = 2; i < model.positions.length; i += 3) top = Math.max(top, model.positions[i])
    expect(Math.max(...c.z)).toBeLessThan(top + 0.01)
    expect(islands(c).length).toBe(0)
    // The rim: the same points on it as without Self-supporting, none pulled off.
    const onRim = (n: typeof c) => n.z.filter(z => z > top - 0.01).length
    const plain = buildScaffold({ ...SCAFFOLD_DEFAULTS, ...V17, kind: 'cells', sizes: fitSizes('cells', 15), selfSupport: false }, m, model, 60).nets.curves!
    expect(onRim(plain)).toBeGreaterThan(20)
    expect(onRim(c)).toBe(onRim(plain))
    // A few struts just under the rim stay a little flat, crowded by it; the status says so. (7, the flattest 28.7°,
    // before 1.7's rim points slid to even spacing: the thin triangles under short rim edges crowded them more.)
    const st = b.stats.steep!
    expect(st.left).toBeLessThan(6)
    expect(st.least).toBeGreaterThan(30)
    // 1.10's status counts every segment MultiPipe gets, rims included, and says how high the lowest is.
    expect(steepLine(b.stats, 35)).toMatch(/\d+ segments stay too flat to print without supports \(red in the view\), the lowest \d+(\.\d)? mm up/)
    expect(b.stats.reach).toBeLessThan(2)
    // Steeper too, where arch tops climb higher and take more ways down: none above the rim, none in mid-air (50 at 55°
    // without the check that an arch leaves its higher end another way down), the rim as without, and no top within a
    // joint's radius of another point, which the clean-up before MultiPipe would join to it.
    const r = Math.max(...Object.values(fitSizes('cells', 15)).filter((x): x is number => typeof x === 'number'))
    for (const leastAngle of [45, 55]) {
      const steep = buildScaffold({ ...SCAFFOLD_DEFAULTS, ...V17, kind: 'cells', sizes: fitSizes('cells', 15), leastAngle }, m, model, 60), cs = steep.nets.curves!
      expect(steep.stats.steep!.split).toBeGreaterThan(150)
      expect(Math.max(...cs.z)).toBeLessThan(top + 0.01)
      expect(islands(cs).length).toBe(0)
      expect(onRim(cs)).toBe(onRim(plain))
      const used = new Set(cs.edges)
      let closest = Infinity
      for (let v = plain.x.length; v < cs.x.length; v++) for (const w of used) if (w !== v) closest = Math.min(closest, Math.hypot(cs.x[v] - cs.x[w], cs.y[v] - cs.y[w], cs.z[v] - cs.z[w]))
      expect(closest).toBeGreaterThanOrEqual(r)
    }
    // An arch's top is put on the surface, so it stays under the rim even with no rim guard (0.74 mm over it at 45°,
    // placed off the curved wall).
    const bare = steepen(plain, { angle: 45, ...surfaceOf(m), kept: alongHardEdges([m, model], 60), minPiece: r }).net
    expect(Math.max(...bare.z)).toBeLessThan(top + 0.01)
  })
})
