import { describe, expect, it } from 'vitest'
import { ALIGNED_SHARE, alignedRemesh, BEND, revolutionProfile, roundProfile, taller } from './aligned'
import { rimLoops } from './clean'
import { edgeProblems } from './meshCheck'
import { smallestAngles, wallCheck } from './quality'
import { parseRecipe, stepName } from './recipe'
import { remesh, type RemeshSettings } from './remesh'
import { cadCup, cadRevolve, STEPPED_POT } from './samples'
import { STEP_PARAMS } from './step'
import { scaleAlong } from './stretch'
import { readStepRaw } from './stepFixtures'
import { buildScaffold, SCAFFOLD_DEFAULTS } from '../scaffold/build'
import { alongHardEdges } from '../scaffold/edges'
import { bedOf, counted, slopeOf } from '../scaffold/steep'
import { Session } from '../worker/session'
import type { Mesh } from './types'

// scaffold-3's settings: cells 17.5 mm, stretched 1.5× along Z, Gil's recipe's Keep settings, all pipes 3 mm thick.
const SCAFFOLD3: RemeshSettings = { size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 } }
const PIPES = { node: 1.5, strut: 1.5, end: 1.5 }
const cup = () => cadCup({ radius: 55, height: 120, segments: 96 })
const D = Math.PI / 180

// The heights of a remesh's rings above the bed, lowest first: points off the axis, a ring's points within 0.05 mm of
// each other in height (projected onto a leaning model's facets, they spread by about 0.01 mm).
function ringHeights(m: Mesh) {
  const zs: number[] = []
  for (let i = 0; i < m.positions.length; i += 3) if (Math.hypot(m.positions[i], m.positions[i + 1]) > 1 && m.positions[i + 2] > 0.25) zs.push(m.positions[i + 2])
  zs.sort((a, b) => a - b)
  const rings: number[] = []
  for (let i = 0; i < zs.length; i++) if (!i || zs[i] - zs[i - 1] > 0.05) rings.push(zs[i])
  return rings
}

// The Cells scaffold's struts flatter than 35°, counted as Self-supporting counts them (not on the bed, rims or sharp
// edges), and what Self-supporting does with them.
function cellsOf(mesh: Mesh, model: Mesh, selfSupport: boolean) {
  // At 1.9's settings: 35°, no bridges, arches and easing (1.10 made 45°, bridges and checking only the default).
  const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: PIPES, selfSupport, leastAngle: 35, bridgeSpan: 0, reshape: true }, mesh, model, 60)
  const c = b.nets.curves!, kept = alongHardEdges([mesh, model], 60), z0 = bedOf(c)
  let flat = 0, flattest = 90
  for (let e = 0; e < c.edges.length; e += 2) {
    const a = c.edges[e], d = c.edges[e + 1]
    if (!counted(c, a, d, z0, kept)) continue
    const s = slopeOf(c, a, d)
    if (s < 35) flat++
    flattest = Math.min(flattest, s)
  }
  return { flat, flattest, stats: b.stats }
}

// Drop faces, then the points no face uses.
function without(m: Mesh, drop: (f: number) => boolean): Mesh {
  const map = new Map<number, number>(), P: number[] = [], I: number[] = []
  for (let f = 0; f < m.indices.length / 3; f++) {
    if (drop(f)) continue
    for (let k = 0; k < 3; k++) {
      const v = m.indices[3 * f + k]
      if (!map.has(v)) { map.set(v, P.length / 3); P.push(m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]) }
      I.push(map.get(v)!)
    }
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
}
// An open cup, 55 mm radius and 120 tall, in three wall bands of 96 segments; drop(band, segment) cuts faces out.
// cadRevolve's faces are its bands' (two per segment), then the bottom and top caps; the top cap goes.
const bandedCup = (drop: (band: number, seg: number) => boolean) => {
  const wall = 3 * 96 * 2
  return without(cadRevolve([[55, 0], [55, 40], [55, 80], [55, 120]]), f => f >= wall + 96 || (f < wall && drop(Math.floor(f / 192), Math.floor((f % 192) / 2))))
}
// A ring, R round the axis, its tube r thick, standing on the bed.
function torus(R: number, r: number, n = 96, m = 24): Mesh {
  const P: number[] = [], I: number[] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a = (2 * Math.PI * i) / n, b = (2 * Math.PI * j) / m
    P.push((R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r + r * Math.sin(b))
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a = i * m + j, b = ((i + 1) % n) * m + j, c = ((i + 1) % n) * m + (j + 1) % m, d = i * m + (j + 1) % m
    I.push(a, b, c, a, c, d)
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
}

describe('Aligned rows (1.9)', () => {
  it('lays a stretched cup’s wall in staggered level rows, so its cells are pointy-top and no strut is flatter than 35°', async () => {
    const model = cup()
    const out = (await remesh(model, { ...SCAFFOLD3, aligned: true })).mesh
    const P = out.positions, I = out.indices
    // Every triangle on the wall has one level edge and two slanted ones, none upright.
    let wall = 0
    for (let f = 0; f < I.length; f += 3) {
      const z = [0, 1, 2].map(k => P[3 * I[f + k] + 2])
      if (Math.max(...z) < 1e-6) continue
      wall++
      const dz = [0, 1, 2].map(k => Math.abs(z[k] - z[(k + 1) % 3]))
      expect(dz.filter(d => d < 1e-6).length).toBe(1)
    }
    expect(wall).toBeGreaterThan(300)
    // Pointy-top hexagons climbing at about atan(1.5·tan 30°) = 41° or steeper (their cells narrow a little, which
    // steepens them): none needs an arch. The plain stretched remesh leaves 29 flat struts here.
    const { flat, flattest } = cellsOf(out, model, false)
    expect(flat).toBe(0)
    expect(flattest).toBeGreaterThan(40)
  })

  it('keeps the rim on the model’s rim, evenly spaced, the bed edge as a line of edges, and faces the way the model does', async () => {
    const model = cup()
    const r = await remesh(model, { ...SCAFFOLD3, aligned: true })
    const P = r.mesh.positions
    const [rim] = rimLoops(r.mesh)
    expect(rimLoops(r.mesh)).toHaveLength(1)
    const lengths = rim.map((v, i) => { const w = rim[(i + 1) % rim.length]; return Math.hypot(P[3 * v] - P[3 * w], P[3 * v + 1] - P[3 * w + 1], P[3 * v + 2] - P[3 * w + 2]) })
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThan(1.01)
    // On the model's own rim: at its height, on its polygon's edges (no farther out than its corners, 55 mm).
    for (const v of rim) {
      expect(Math.abs(P[3 * v + 2] - 120)).toBeLessThan(1e-9)
      expect(Math.hypot(P[3 * v], P[3 * v + 1])).toBeLessThanOrEqual(55 + 1e-9)
      expect(Math.hypot(P[3 * v], P[3 * v + 1])).toBeGreaterThan(55 * Math.cos(Math.PI / 96) - 1e-9)
    }
    // The bed edge is a ring of the remesh, handed on as its sharp edges.
    expect(r.features.length / 2).toBeGreaterThan(20)
    for (let k = 0; k < r.features.length; k++) expect(Math.abs(P[3 * r.features[k] + 2])).toBeLessThan(1e-9)
    // One open surface, every edge used once each way but the rim's.
    expect(edgeProblems(r.mesh.indices)).toBe(rim.length)
    expect(r.borderEdges).toBe(rim.length)
    // Facing out, as the cup does: wall triangles' normals point away from the axis.
    const I = r.mesh.indices
    let out = 0, wall = 0
    for (let f = 0; f < I.length; f += 3) {
      const [a, b, c] = [3 * I[f], 3 * I[f + 1], 3 * I[f + 2]]
      if (Math.max(P[a + 2], P[b + 2], P[c + 2]) < 1e-6) continue
      const u = [P[b] - P[a], P[b + 1] - P[a + 1]], w = [P[c] - P[a], P[c + 1] - P[a + 1]], uz = P[b + 2] - P[a + 2], wz = P[c + 2] - P[a + 2]
      const n = [u[1] * wz - uz * w[1], uz * w[0] - u[0] * wz]
      wall++; if (n[0] * (P[a] + P[b] + P[c]) + n[1] * (P[a + 1] + P[b + 1] + P[c + 1]) > 0) out++
    }
    expect(out).toBe(wall)
  })

  it('on Vpenholder_2 at scaffold-3’s settings: far fewer flat struts and arches than the plain remesh, no cell wider than the aim, none flagged', async () => {
    const s = new Session()
    s.open(await readStepRaw('Vpenholder_2'), { name: 'Vpenholder_2.step', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const plain = await s.remesh(SCAFFOLD3)
    const aligned = await s.remesh({ ...SCAFFOLD3, aligned: true })
    // Rows are made less tall where they would cut a curve by more than a flagged triangle does: none is flagged
    // (rows twice as tall as the lean asks everywhere would leave 35 here, up to 1.5 mm off the model).
    expect(aligned.check.flagged).toHaveLength(0)
    const before = cellsOf(plain.out.mesh, s.model!, false), after = cellsOf(aligned.out.mesh, s.model!, false)
    expect(before.flat).toBeGreaterThan(70)
    expect(after.flat).toBeLessThanOrEqual(25)
    // Self-supporting then makes a handful of arches, not dozens.
    const fixedBefore = cellsOf(plain.out.mesh, s.model!, true).stats.steep!, fixedAfter = cellsOf(aligned.out.mesh, s.model!, true).stats.steep!
    expect(fixedBefore.split).toBeGreaterThan(35)
    expect(fixedAfter.split).toBeLessThanOrEqual(10)
    expect(fixedAfter.left).toBe(0)
    // Rings never spread their points wider than the aim, where the slanted walls would be flatter.
    // (The floor, on the bed, is rings of 6, 12, 18… points round its centre, a hexagonal lattice's.)
    const P = aligned.out.mesh.positions, I = aligned.out.mesh.indices, aim = SCAFFOLD3.size * ALIGNED_SHARE
    let bed = Infinity, level = 0
    for (let i = 2; i < P.length; i += 3) bed = Math.min(bed, P[i])
    for (let f = 0; f < I.length; f += 3) for (let k = 0; k < 3; k++) {
      const a = 3 * I[f + k], b = 3 * I[f + (k + 1) % 3]
      // Level within 0.05 mm: points are put on the model's facets, nearest, which can move them a little up or down.
      if (Math.abs(P[a + 2] - P[b + 2]) > 0.05 || P[a + 2] < bed + 0.01) continue
      level++
      expect(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2])).toBeLessThanOrEqual(aim * 1.0001)
    }
    expect(level).toBeGreaterThan(100)
  })

  it('on a leaning wall, makes rows taller so cells still climb, and keeps the rim exactly on the model’s rim', async () => {
    // A cone narrowing from 60 to 15 mm radius over 90 mm, its wall leaning 27° in (37° squeezed 1.5×): the plain
    // stretched remesh leaves 239 flat struts, even rows 82.
    const cone = cadCup({ radius: 60, height: 90, segments: 96, taper: -45 })
    const plain = cellsOf((await remesh(cone, SCAFFOLD3)).mesh, cone, false)
    const aligned = cellsOf((await remesh(cone, { ...SCAFFOLD3, aligned: true })).mesh, cone, false)
    expect(plain.flat).toBeGreaterThan(150)
    expect(aligned.flat).toBeLessThanOrEqual(35)
    // On a leaning wall, a point put on the nearest facet slides a few µm down it, off the rim: rim rows are put on the
    // rim's own edges instead.
    const vase = cadCup({ radius: 40, height: 100, segments: 96, taper: 30 })
    const r = (await remesh(vase, { ...SCAFFOLD3, aligned: true })).mesh
    const [rim] = rimLoops(r)
    expect(rim.length).toBeGreaterThan(10)
    for (const v of rim) expect(Math.abs(r.positions[3 * v + 2] - 100)).toBeLessThan(1e-9)
  })

  it('gives a soft corner of the profile a ring of its own, so rows don’t cut it, without keeping it as a sharp edge (1.9.1)', async () => {
    // A cone widening at 37° from upright meets its floor turning 53°, under the sharp-edge angle of 60°. Rows crossed
    // that corner and cut it: 198 triangles off the model, and the gap loop made the lower wall's rows even.
    const cone = cadCup({ radius: 60, height: 90, segments: 192, taper: 90 * Math.tan(37 * D) })
    const out = await remesh(cone, { ...SCAFFOLD3, size: 6, aligned: true })
    expect(wallCheck(cone, out.mesh, 6).flagged).toHaveLength(0)
    // Not kept as a sharp edge: it isn't one at this angle.
    expect(out.sharpEdges).toBe(0)
    // Rows about twice as tall as even all the way up (7 mm apart in height), not 18 rings with the lower ones 3.6 apart.
    const zs = ringHeights(out.mesh)
    expect(zs.length).toBeLessThanOrEqual(13)
    for (let i = 1; i < zs.length; i++) expect(zs[i] - zs[i - 1]).toBeGreaterThan(5.5)
    // A STEP import's facets turn at most its angular deflection, 14.3°, so a smooth curve read from STEP gets no bends.
    expect(BEND).toBeGreaterThan((STEP_PARAMS.angularDeflection * 180) / Math.PI)
  })

  it('leaves out a bend within a quarter of a row of another, so close corners don’t make sliver triangles (1.9.1)', async () => {
    // Open cylinders 40 mm across. A 0.3 mm 45° chamfer at the bed edge is two bends a tenth of a row apart, and two 35°
    // kinks 0.5 mm apart up a wall the same: a ring at each made triangles down to 10.5° and 6.8°. A 1 mm chamfer, a
    // third of a row, keeps both rings, so its rows don't cut it (66 triangles off the model in 1.9.0).
    const open = (prof: [number, number][]) => without(cadRevolve(prof, 192), f => f >= (prof.length - 1) * 384 + 192)
    const s35 = Math.sin(35 * D), c35 = Math.cos(35 * D)
    const models = [open([[39.7, 0], [40, 0.3], [40, 60]]), open([[40, 0], [40, 30], [40 + 0.5 * s35, 30 + 0.5 * c35], [40 + 0.5 * s35, 60]]), open([[39, 0], [40, 1], [40, 60]])]
    for (const model of models) {
      const out = await remesh(model, { ...SCAFFOLD3, size: 6, aligned: true })
      // Judged before stretching, as the app judges a stretched remesh.
      const own = smallestAngles(out.mesh), squeezed = smallestAngles({ positions: scaleAlong(out.mesh.positions, [0, 0, 1], 1 / 1.5), indices: out.mesh.indices })
      expect(Math.min(...Array.from(own, (a, f) => Math.max(a, squeezed[f])))).toBeGreaterThan(25)
      expect(wallCheck(model, out.mesh, 6).flagged).toHaveLength(0)
    }
    // Of the 0.3 mm chamfer's two bends, the lower is kept: the bed edge, 39.7 mm round on the bed, is a ring of points,
    // and the chamfer's top, 0.3 mm up, isn't.
    const P = (await remesh(models[0], { ...SCAFFOLD3, size: 6, aligned: true })).mesh.positions
    let onBedEdge = 0, atTop = 0
    for (let i = 0; i < P.length; i += 3) {
      const r = Math.hypot(P[i], P[i + 1])
      if (Math.abs(P[i + 2]) < 1e-6 && Math.abs(r - 39.7) < 0.01) onBedEdge++
      if (Math.abs(P[i + 2] - 0.3) < 0.02) atTop++
    }
    expect(onBedEdge).toBeGreaterThan(50)
    expect(atTop).toBe(0)
  })

  it('makes rows less tall only near a tight curve, so a rounded bed edge leaves a leaning wall its taller rows (1.9.1)', async () => {
    // The same cone with its bed edge rounded, 8 mm radius in five facets of under 11° each, so no bend. Rows across
    // the round cut it and are made less tall there. The straight wall above is two segments of the profile (the cut
    // crosses a facet's diagonal), and without splitting them every row on the lower one was made less tall too: 6.2 mm
    // apart in height up to 39 mm above the bed, against 7.2 above it.
    const prof: [number, number][] = []
    for (let i = 0; i <= 5; i++) { const t = (53 * D * i) / 5; prof.push([60 + 8 * Math.sin(t), 8 - 8 * Math.cos(t)]) }
    prof.push([prof[5][0] + (90 - prof[5][1]) * Math.tan(37 * D), 90])
    // Open at the top: a lid fanned from its centre makes every nearest-face search slow.
    const bands = (prof.length - 1) * 192 * 2, model = without(cadRevolve(prof, 192), f => f >= bands + 192)
    const out = await remesh(model, { ...SCAFFOLD3, size: 6, aligned: true })
    expect(wallCheck(model, out.mesh, 6).flagged).toHaveLength(0)
    // Their full height from 20 mm up: 1.99 × 3.64 mm apart on the model squeezed 1.5×, 9.02 mm up the wall, 7.20 in
    // height (7.11 as built, a whole number of rows between breaks).
    const zs = ringHeights(out.mesh).filter(z => z > 15)
    expect(zs.length).toBeGreaterThan(8)
    for (let i = 1; i < zs.length; i++) if (zs[i - 1] > 20) expect(zs[i] - zs[i - 1]).toBeGreaterThan(6.9)
  })

  it('makes rows taller where the wall leans, so their slanted walls climb as on an upright wall', () => {
    // A wall crossing the rows at 30° on the surface, on a wall leaning by β (on the model as squeezed by k), rows q
    // times taller: its slope on the model, from level.
    const slope = (k: number, lean: number, q: number) => {
      const c = Math.cos(lean), s = Math.sin(lean), x = q * Math.tan(Math.PI / 6)
      return Math.atan((k * c * x) / Math.sqrt(1 + x * x * s * s))
    }
    for (const k of [1, 1.5, 2]) for (const deg of [0, 15, 30, 45]) {
      const lean = (deg * Math.PI) / 180
      expect(slope(k, lean, taller(Math.cos(lean)))).toBeCloseTo(Math.atan(k * Math.tan(Math.PI / 6)), 9)
    }
    // At most twice as tall, and back to even on surfaces nearly flat, such as a floor.
    expect(taller(Math.cos((55 * Math.PI) / 180))).toBe(2)
    expect(taller(Math.cos((80 * Math.PI) / 180))).toBe(1)
  })

  it('cuts the profile of a round model through its axis, and tells a model that isn’t round', () => {
    const p = revolutionProfile(cup())
    if (typeof p === 'string') throw new Error(p)
    expect(p.lines).toHaveLength(1)
    const l = p.lines[0], ends = [[l.r[0], l.z[0]], [l.r[l.r.length - 1], l.z[l.z.length - 1]]].sort((a, b) => a[0] - b[0])
    expect(ends[0][0]).toBeCloseTo(0, 6)
    expect(ends[1][1]).toBeCloseTo(120, 6)
    expect(p.deviation).toBeLessThan(0.1)
    // A closed pot turned about Z: one line from the axis round to the axis.
    const pot = revolutionProfile(cadRevolve(STEPPED_POT))
    if (typeof pot === 'string') throw new Error(pot)
    expect(pot.lines).toHaveLength(1)
    expect(Math.min(pot.lines[0].r[0], pot.lines[0].r[pot.lines[0].r.length - 1])).toBeCloseTo(0, 6)
    // A six-sided cup strays from round by its corners.
    const hex = revolutionProfile(cadCup({ radius: 40, height: 60, segments: 6 }))
    if (typeof hex === 'string') throw new Error(hex)
    expect(hex.deviation).toBeGreaterThan(3)
  })

  it('refuses what it can’t do yet and says why: a model not round, a stretch not along Z, kept faces, Graded', async () => {
    await expect(remesh(cadCup({ radius: 40, height: 60, segments: 6 }), { ...SCAFFOLD3, size: 8, aligned: true })).rejects.toThrow(/turned about Z.*strays up to/)
    // The Overhang view asks the same question, without remeshing, and gets the same answer.
    const hexagon = cadCup({ radius: 40, height: 60, segments: 6 }), why = roundProfile(hexagon)
    expect(why).toMatch(/strays up to/)
    expect(() => alignedRemesh(hexagon, { ...SCAFFOLD3, size: 8, aligned: true })).toThrow(why as string)
    expect(typeof roundProfile(cup())).toBe('object')
    await expect(remesh(cup(), { ...SCAFFOLD3, stretch: { axis: 'z', angle: 30, ratio: 1.5 }, aligned: true })).rejects.toThrow(/along Z, not turned/)
    await expect(remesh(cup(), { ...SCAFFOLD3, stretch: { axis: 'x', angle: 0, ratio: 1.5 }, aligned: true })).rejects.toThrow(/along Z, not turned/)
    const m = cup(), keep = new Uint8Array(m.positions.length / 3); keep[0] = 1
    await expect(remesh(m, { ...SCAFFOLD3, aligned: true }, keep)).rejects.toThrow(/keep faces/)
    await expect(remesh(cup(), { ...SCAFFOLD3, stretch: null, graded: { minSize: 5, error: 0.1 }, aligned: true })).rejects.toThrow(/not a Graded/)
  })

  it('refuses a model it would cover over: slots or windows in its wall', async () => {
    // Six slots from bottom to rim: still round, one rim, but 15 % of the turn missing.
    await expect(remesh(bandedCup((_b, i) => [10, 26, 42, 58, 74, 90].some(s => i >= s && i < s + 3)), { ...SCAFFOLD3, aligned: true })).rejects.toThrow(/covers 85 % of its profile turned round/)
    // Two small windows: under 1 % of the surface, but two more rims than its profile has. The Overhang view's check
    // finds them too, without building the rings.
    const windows = bandedCup((b, i) => b === 1 && (i === 20 || i === 60))
    await expect(remesh(windows, { ...SCAFFOLD3, aligned: true })).rejects.toThrow(/3 rims where its profile turned round has 1/)
    expect(roundProfile(windows)).toMatch(/3 rims where its profile turned round has 1/)
    // The same cup whole is laid out.
    expect((await remesh(bandedCup(() => false), { ...SCAFFOLD3, aligned: true })).borderEdges).toBeGreaterThan(20)
  })

  it('closes a short loop into a solid, lays both poles of a ball in rings of 6, and takes fine sizes', async () => {
    // A ring whose tube is shorter round than three rows: still closed, every edge used twice.
    for (const r of [3, 5]) {
      const m = (await remesh(torus(40, r), { ...SCAFFOLD3, aligned: true })).mesh
      expect(m.indices.length).toBeGreaterThan(0)
      expect(edgeProblems(m.indices)).toBe(0)
    }
    // A ball, its profile one curve from pole to pole: rings of 6, 12, 18… round both poles, so its rings read the same
    // from either end (with one pole only, the top ends 27, 19, 12, 6).
    const ball = cadRevolve(Array.from({ length: 47 }, (_, i) => { const t = -Math.PI / 2 + (Math.PI * (i + 1)) / 48; return [30 * Math.cos(t), 30 + 30 * Math.sin(t)] as [number, number] }))
    const P = (await remesh(ball, { ...SCAFFOLD3, size: 8, aligned: true })).mesh.positions
    const zs: number[] = []
    for (let i = 2; i < P.length; i += 3) zs.push(P[i])
    zs.sort((a, b) => a - b)
    const rings: number[] = []
    zs.forEach((z, i) => { if (i === 0 || z - zs[i - 1] > 0.1) rings.push(1); else rings[rings.length - 1]++ })
    expect(rings.slice(0, 4)).toEqual([1, 6, 12, 18])
    expect(rings).toEqual([...rings].reverse())
    // A fine size: tens of thousands of triangles, put together without overflowing the call stack.
    const fine = (await remesh(cup(), { ...SCAFFOLD3, size: 2, aligned: true })).mesh
    expect(fine.indices.length / 3).toBeGreaterThan(40000)
  })

  it('is kept in recipes, and older recipes read as before', () => {
    const step = (settings: Record<string, unknown>) => parseRecipe(JSON.stringify({ schema: 'remesh-studio.recipe', version: 1, app: '1.9.0', source: null, up: 'z', clean: { gap: 0.05 }, steps: [{ type: 'remesh', settings }] })).steps[0]
    const on = step({ ...SCAFFOLD3, aligned: true }), old = step({ ...SCAFFOLD3 })
    expect(on.type === 'remesh' && on.settings.aligned).toBe(true)
    expect(old.type === 'remesh' && 'aligned' in old.settings).toBe(false)
    expect(stepName(on)).toBe('Remesh stretched 1.5× along Z, 17.5 mm across, aligned rows')
    expect(() => step({ ...SCAFFOLD3, stretch: null, graded: { minSize: 5, error: 0.1 }, aligned: true })).toThrow(/Graded and in Aligned rows/)
    // Aligned rows only with a stretch along Z, not turned, as the Remesh tab offers them.
    expect(() => step({ ...SCAFFOLD3, stretch: null, aligned: true })).toThrow(/Aligned rows without a stretch along Z/)
    expect(() => step({ ...SCAFFOLD3, stretch: { axis: 'x', angle: 0, ratio: 1.5 }, aligned: true })).toThrow(/Aligned rows without a stretch along Z/)
  })
})
