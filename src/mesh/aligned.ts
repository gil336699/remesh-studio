// Aligned rows (1.9): a remesh whose triangles stand in level rows round Z, staggered like bricks, so its cells are
// pointy-top hexagons lined up with Z. The cells are the dual through the triangles' centres (mesh/cells.ts). In a
// staggered row lattice the two triangles across a level edge mirror each other, so its wall is upright; across a
// slanted edge the wall rises 2h/(3s) for rows h apart and points s apart, which is tan 30° (walls at 30° from level)
// when the triangles are equilateral, h = s·√3/2. A Z stretch k makes those
// climb at atan(k·tan 30°): 35° at 1.21×, 41° at 1.5×, so in an unbroken lattice no wall is level and none needs an arch. Plain relaxation
// (pmp's tangential smoothing, Lloyd) makes cells regular but leaves which way they point to chance, so some come out
// flat-topped, with level walls that must be bridged.
//
// For round models first: the surface must be turned about a vertical axis (a cup, vase or penholder).
// - Its profile is cut from the model as a half-plane through the axis.
// - The profile is divided into rows between its ends, rims and sharp corners, so rims and sharp edges are rows of
//   their own: rims stay rims, with their points evenly spaced (as 1.7's rim slide does), and the bed edge stays a line
//   of edges.
// - Rows are laid out on the model squeezed by the stretch along Z, as a Stretched remesh is, so they come back k times
//   taller than they are wide; where the wall leans, in or out, they are taller still (taller()), so their slanted walls
//   climb as on an upright wall, as far as keeps the triangles near a curved profile.
// - Each row is a ring of evenly spaced points, half a step round from the row before; neighbouring rings are zipped
//   into triangles; every point is put on the model's surface, or on its rim or sharp edge.
// Where neighbouring rings differ in count, two triangles side by side face the same way and their centres stand
// level: one level wall for each point lost or gained, and a few walls near it off the two families. COUNT_RULE keeps
// those seams few.
//
// A general model, not turned about Z, needs a 6-fold direction and position field lined up with Z over the whole
// surface and a mesh built to it, as Instant Meshes can build (Jakob, Tarini, Panozzo and Sorkine-Hornung, 2015): later.
// On a closed profile (a ring-shaped solid) the last and first rows meet with whatever stagger they have.
import { rimLoops } from './clean'
import { closestOnTriangle, FaceGrid, faceNormal, farLimit } from './quality'
import { sharpEdgePairs } from './stretch'
import type { RemeshResult, RemeshSettings } from './remesh'
import { beatHeights, softer } from './beat'
import type { Mesh } from './types'

type V3 = [number, number, number]

// The edge length the rows aim at, a share of the Triangle size: pmp's measured mean edge (mesh/remesh.ts aims it at
// 3/4 of the size; its edges come out about 0.7). At scaffold-3's settings it gives about as many cells' joints as pmp
// does: 747 against 708 on a 120 mm cup, 270 against 269 on Vpenholder_2, 611 against 659 on the 120 mm penholder.
export const ALIGNED_SHARE = 0.7
// Taller rows are kept to triangles whose centres sit within this share of the distance at which a remesh's triangle is
// flagged as far from the model (quality.ts, farLimit).
const TALL_FAR = 0.9
// A ring keeps the count of points of the ring before while their spacing stays between low and high times the aim;
// otherwise it gets as many as fit at mid times the aim. So cells never come out wider than the aim, where their
// slanted walls would be flatter (but round a pole, on a level floor, where rings of 6, 12, 18… points may be up to 1.15
// times it), and narrow by up to a quarter before a ring loses points: fewer seams, each costing
// a level wall or two (two triangles side by side the same way up, whose centres stand level). On the 120 mm penholder
// at scaffold-3's settings: 77 flat struts with the count kept within 6 % of the aim, 34 with 0.8 to 1 (new rings at
// 0.9), 13 with 0.75 to 1 (new rings at 0.85), against 214 without Aligned rows.
export const COUNT_RULE = { low: 0.75, high: 1, mid: 0.85 } as const
// How far the model's surface area may be from its profile turned round, as a share. A faceted model that passes the
// roundness check is within 0.5 % of it; a cup with slots or windows covering more than this is refused.
const COVERAGE_TOLERANCE = 0.03
// The slice through the axis, radians from X: away from the angles CAD tessellations put points at.
const SLICE = 0.3137

// A profile: the model cut by a half-plane through the axis (cx, cy), as polylines in (r, z), r the distance from the
// axis. cad: each segment's CAD face, or −1. closed: a loop, as for a ring-shaped solid. deviation: how far, mm, the
// model's points stray from the profile turned round the axis; radius: the largest r.
export type ProfileLine = { r: number[]; z: number[]; cad: number[]; closed: boolean }
export type Profile = { cx: number; cy: number; lines: ProfileLine[]; deviation: number; radius: number; coverage: number }

/** The model's profile, if it has one: the cut through its axis, a vertical line through its surface's centre. */
export function revolutionProfile(m: Mesh): Profile | string {
  const P = m.positions, F = m.indices, nv = P.length / 3
  // The surface's centre, weighted by area: on the axis of a model turned about one.
  let ax = 0, ay = 0, at = 0
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
    ax += area * (P[a] + P[b] + P[c]) / 3; ay += area * (P[a + 1] + P[b + 1] + P[c + 1]) / 3; at += area
  }
  if (!(at > 0)) return 'The model has no surface to remesh.'
  const cx = ax / at, cy = ay / at, dx = Math.cos(SLICE), dy = Math.sin(SLICE)
  // Each point's side of the plane through the axis; points on it count as in front, so a fan's centre on the axis
  // cuts once.
  const side = new Float64Array(nv), front = new Uint8Array(nv)
  for (let v = 0; v < nv; v++) { side[v] = -(P[3 * v] - cx) * dy + (P[3 * v + 1] - cy) * dx; front[v] = side[v] >= 0 ? 1 : 0 }
  // Where the plane cuts each edge, keyed by the edge, as (r, z).
  const cut = new Map<number, [number, number]>()
  const cutOf = (u: number, w: number) => {
    const key = u < w ? u * nv + w : w * nv + u
    if (!cut.has(key)) {
      const t = side[u] / (side[u] - side[w]), x = P[3 * u] + t * (P[3 * w] - P[3 * u]), y = P[3 * u + 1] + t * (P[3 * w + 1] - P[3 * u + 1])
      cut.set(key, [(x - cx) * dx + (y - cy) * dy, P[3 * u + 2] + t * (P[3 * w + 2] - P[3 * u + 2])])
    }
    return key
  }
  // Segments on the half-plane's side (r > 0), and which segments meet at each cut.
  const segs: { a: number; b: number; cad: number }[] = [], meets = new Map<number, number[]>()
  for (let f = 0; f < F.length; f += 3) {
    const v = [F[f], F[f + 1], F[f + 2]]
    if (front[v[0]] === front[v[1]] && front[v[1]] === front[v[2]]) continue
    const keys: number[] = []
    for (let k = 0; k < 3; k++) { const u = v[k], w = v[(k + 1) % 3]; if (front[u] !== front[w]) keys.push(cutOf(u, w)) }
    if (keys.length !== 2) continue
    const p = cut.get(keys[0])!, q = cut.get(keys[1])!
    if (Math.max(p[0], q[0]) <= 0) continue
    // A segment across the axis stops on it, at an end of its own.
    if (Math.min(p[0], q[0]) < 0) {
      const t = p[0] / (p[0] - q[0]), end = -1 - cut.size
      cut.set(end, [0, p[1] + t * (q[1] - p[1])])
      keys[p[0] < 0 ? 0 : 1] = end
    }
    const s = segs.length
    segs.push({ a: keys[0], b: keys[1], cad: m.cad?.[f / 3] ?? -1 })
    for (const key of keys) { const list = meets.get(key); if (list) list.push(s); else meets.set(key, [s]) }
  }
  if (!segs.length) return 'The model has no surface on its axis’s side to cut a profile from.'
  for (const list of meets.values()) if (list.length > 2) return 'The model’s surface branches where it is cut through its axis, so it has no single profile.'
  // Chained into polylines, open ones from an end, then loops. cads[i]: the segment from point i to the next.
  const used = new Uint8Array(segs.length), lines: ProfileLine[] = []
  const walk = (start: number) => {
    const keys = [start], cads: number[] = []
    let key = start, closed = false
    for (;;) {
      const s = meets.get(key)!.find(i => !used[i])
      if (s === undefined) break
      used[s] = 1; cads.push(segs[s].cad)
      key = segs[s].a === key ? segs[s].b : segs[s].a
      if (key === start) { closed = true; break }
      keys.push(key)
    }
    // Points closer than a micron are one: a cut through a mesh point makes two. A kept point's segment is the one
    // that reaches it.
    const R = [cut.get(keys[0])![0]], Z = [cut.get(keys[0])![1]], C: number[] = []
    for (let i = 1; i < keys.length; i++) {
      const [r, z] = cut.get(keys[i])!
      if (Math.hypot(r - R[R.length - 1], z - Z[Z.length - 1]) < 1e-3) continue
      R.push(r); Z.push(z); C.push(cads[i - 1])
    }
    if (closed) {
      if (R.length > 1 && Math.hypot(R[R.length - 1] - R[0], Z[Z.length - 1] - Z[0]) < 1e-3) { R.pop(); Z.pop(); C.pop() }
      C.push(cads[cads.length - 1])
    }
    if (R.length >= 2) lines.push({ r: R, z: Z, cad: C, closed })
  }
  for (const [key, list] of meets) if (list.length === 1 && !used[list[0]]) walk(key)
  for (let s = 0; s < segs.length; s++) if (!used[s]) walk(segs[s].a)
  // How far the model strays from round: each point's distance, in (r, z), to the nearest profile segment. A sample of
  // at most 4,000 points is enough to tell a round model from one that isn't.
  let radius = 0
  for (const l of lines) for (const r of l.r) radius = Math.max(radius, r)
  let deviation = 0
  const step = Math.max(1, Math.floor(nv / 4000))
  for (let v = 0; v < nv; v += step) {
    const r = Math.hypot(P[3 * v] - cx, P[3 * v + 1] - cy), z = P[3 * v + 2]
    let best = Infinity
    for (const l of lines) {
      const n = l.r.length, segsN = l.closed ? n : n - 1
      for (let i = 0; i < segsN; i++) best = Math.min(best, segDist(r, z, l.r[i], l.z[i], l.r[(i + 1) % n], l.z[(i + 1) % n]))
    }
    deviation = Math.max(deviation, best)
  }
  // How much of the profile turned round the model covers, by surface area (Pappus: a segment turned round sweeps 2π
  // times its mean radius times its length): under 1 where the model has openings or is part of a turn, over 1 where
  // something on it isn't round.
  let turned = 0
  for (const l of lines) {
    const n = l.r.length, segsN = l.closed ? n : n - 1
    for (let i = 0; i < segsN; i++) { const j = (i + 1) % n; turned += Math.PI * (l.r[i] + l.r[j]) * Math.hypot(l.r[j] - l.r[i], l.z[j] - l.z[i]) }
  }
  return { cx, cy, lines, deviation, radius, coverage: turned > 0 ? at / turned : 0 }
}

const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const ux = bx - ax, uy = by - ay, l = ux * ux + uy * uy
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / l)) : 0
  return Math.hypot(x - ax - t * ux, y - ay - t * uy)
}

/** How far a model may stray from round for Aligned rows, mm: CAD tessellations put their points on the true surface
 * and cut it between them, by up to a few tenths of a mm on Gil's 120 mm penholder. */
export const roundTolerance = (radius: number) => Math.max(0.3, 0.006 * radius)

// A row: where it sits on the profile, and what it is. pole: a single point on the axis; rim: the model's rim; edge: a
// sharp edge or CAD face border, kept as one; bend: a corner of the profile too soft to keep as a sharp edge but too
// sharp for rows to cross, such as the floor of a bowl meeting its wall; plain: between them. fromPole: in the span next
// to a pole, how many rows from it. aim (1.10, the printable rule): the share of the aim its points are spaced at, where
// taller rows alone fall short.
// match (1.10): the corner row whose count this row takes, so the two stagger by exactly half a spacing (rowsOf).
// beat (1.16): which wall laid to a rhythm this row is on, from 1; band: it is where a band of two begins or ends.
// lat (1.11, spiral rows): the lattice of the rows from this one to the next, its spacing and shift (spiralLattice).
type Row = { r: number; z: number; u: number; kind: 'pole' | 'rim' | 'edge' | 'bend' | 'plain'; fromPole?: number; aim?: number; match?: Row; lat?: SpiralLattice; beat?: number; band?: boolean }
type Break = 'edge' | 'bend' | null

// A corner of the profile turning more than this, degrees, gets a ring of its own, as a sharp edge does but not kept
// as one. Rows crossing it would cut it, leaving triangles off the model: a cone widening at 37° from upright meets its
// floor turning 53°, under a Sharp edges angle of 60°, and rows across that corner left 198 triangles more than the
// remesh allows off it (up to 0.57 mm at Triangle size 6 mm). It matters only with Sharp edges above it or off: at the
// default, 30°, such corners are sharp edges. Above a STEP import's facets, which turn at most its angular deflection
// (14.3°), and those of the models tested (Gil's penholders and the sample vase at most 4.3°); a coarsely exported
// STL's smooth round can turn more a facet, and each such corner would get a ring.
export const BEND = 30
const COS_BEND = Math.cos((BEND * Math.PI) / 180)

// A profile line with each segment longer than most split evenly, each piece on the segment's CAD face.
export function finer(l: ProfileLine, most: number): ProfileLine {
  const n = l.r.length, segs = l.closed ? n : n - 1, r: number[] = [], z: number[] = [], cad: number[] = []
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n, m = Math.max(1, Math.ceil(Math.hypot(l.r[j] - l.r[i], l.z[j] - l.z[i]) / most))
    for (let t = 0; t < m; t++) { r.push(l.r[i] + ((l.r[j] - l.r[i]) * t) / m); z.push(l.z[i] + ((l.z[j] - l.z[i]) * t) / m); cad.push(l.cad[i] ?? -1) }
  }
  if (!l.closed) { r.push(l.r[n - 1]); z.push(l.z[n - 1]) }
  return { r, z, cad, closed: l.closed }
}

// How much taller rows are made where the wall leans, in or out. On an upright wall the rows' slanted walls climb at
// atan(k·tan 30°); where the wall leans by β from upright (on the model as squeezed), a wall crossing the rows at the
// same angle on the surface climbs less, as the surface itself climbs less. Rows taller by 1/√(cos²β − sin²β/3) keep it
// climbing just as steeply (the stretch k drops out). That is 1.22 at 30° of lean, 1.73 at 45°, and has no answer past
// 60°, where no wall on the surface climbs so steeply: rows are at most twice as tall, which leaves their triangles'
// smallest angle 32°, and on surfaces flatter than that, such as a floor or a dome's top, they fade back to even.
export const MOST_TALLER = 2
export function taller(cosLean: number): number {
  const c2 = cosLean * cosLean, s2 = 1 - c2, d = c2 - s2 / 3
  const lean = Math.acos(Math.min(1, Math.abs(cosLean))) * 180 / Math.PI
  if (lean >= 75) return 1
  if (lean >= 60 || d <= 0) return MOST_TALLER - ((MOST_TALLER - 1) * (lean - 60)) / 15
  return Math.min(MOST_TALLER, 1 / Math.sqrt(d))
}

// Rows that follow the printable rule (1.10): the Least angle from level, degrees, and the Longest bridge, mm (0: none),
// from the Scaffold tab. A Cells wall runs from one triangle's centre to the next, (A+B+C)/3 to (A+B+D)/3, so it is
// (C − D)/3: the line between the two corners across their shared edge, a third as long. In the rows, a slanted wall
// rises a third of the row height H while it runs half the points' spacing s, so it climbs at atan(2H/(3s)) on an
// upright wall: tan 30° for even rows. On a wall leaning β from upright (the model as it is, not squeezed) it climbs
// as the surface lets it, and reaches the angle θ when 2H/(3s) ≥ sin θ / √(cos²β − sin²θ): tan θ upright, more as the
// wall leans, none where the surface is flatter than θ. Rows are made that much taller than even, taking the points
// as far apart as the count rule allows them (s = the aim), up to MOST_RULE times; the stretch is a floor, not a must.
export type RowRule = { angle: number; span: number }
/** The rule Aligned rows follow, from the Scaffold tab's settings: only for Cells built from this remesh with
 * Self-supporting on. Woven and Inside, and Cells of their own shape, don't take their walls from these triangles. */
export function rowRuleOf(sc: { kind: string; cellsFrom: string; selfSupport: boolean; leastAngle: number; bridgeSpan: number }): RowRule | null {
  return sc.kind === 'cells' && sc.cellsFrom === 'remesh' && sc.selfSupport ? { angle: sc.leastAngle, span: sc.bridgeSpan } : null
}
export const MOST_RULE = 3
// How far above the Least angle the rows aim, degrees: points are put on a faceted model's surface, which moves them a
// little, and the walls at a seam between rings of different counts are off the two families.
export const RULE_MARGIN = 1
// A rim's points no farther apart than this share of the Longest bridge: the rim's pipe runs from the middle of one
// rim edge, through the point, to the middle of the next, about one spacing, a level bridge between the walls that
// reach those middles.
export const RIM_SHARE = 0.97

/** How many times taller than even the rows are laid on a stretch of profile running dr out and dz up (the model as it
 * is, mm), stretched k along Z: by the lean alone (1.9, taller()), or by the printable rule. */
export function rowTaller(dr: number, dz: number, k: number, rule: RowRule | null, lean = 0): number {
  if (!rule) { const z = dz / k, len = Math.hypot(dr, z); return len > 0 ? taller(z / len) : 1 }
  return Math.min(MOST_RULE, ruleNeed(dr, dz, k, rule, lean).need)
}
// The steepest a slanted wall is made to run up the surface, degrees from the surface's level line. A cell's two upper
// walls leave its top corner 2(90° − ψ) apart, and the tubes split two struts closer than NARROW (25°, scaffold/tubes.ts)
// into a Y or drop one: on a face within about 2° of the Least angle, where walls would have to run up at 78° or more,
// a whole wall of cells came apart into Ys and stubs (a 6 mm cone at 47° from level: 4 struts steep of 774). 75° keeps
// them 30° apart, so walls reach the angle on faces leaning at least asin(sin angle / sin 75°) from level: 47.1° for 45°.
export const STEEPEST_WALL = 75
/** The least lean from level, degrees, of a face whose walls reach the rule's angle: with the margin, or running up
 * the surface at STEEPEST_WALL, whichever leans more (47.1° for 45°). Flatter faces stay short of it. */
export function ruleReachFrom(angle: number): number {
  const steepest = (Math.asin(Math.min(1, Math.sin((angle * Math.PI) / 180) / Math.sin((STEEPEST_WALL * Math.PI) / 180))) * 180) / Math.PI
  return Math.max(angle + RULE_MARGIN, steepest)
}
/** Under the printable rule: how many times taller than even the walls need the rows (or, as much, their points closer
 * together), not capped by MOST_RULE; reach: whether a wall can climb at the angle on this surface at all. Where it
 * can't (flatter than the angle), need fades back to even over 15° (a floor, a dome's top), and closer points wouldn't
 * help. Walls run up the surface at most STEEPEST_WALL: where that reaches the angle but not its margin, they are made
 * that steep; where it doesn't reach the angle, rows are MOST_RULE tall, with no closer points. */
export function ruleNeed(dr: number, dz: number, k: number, rule: RowRule, lean = 0): { need: number; reach: boolean } {
  const L = Math.hypot(dr, dz)
  if (!(L > 0)) return { need: 1, reach: false }
  const c = Math.abs(dz) / L, s = Math.abs(dr) / L, sin = Math.sin(((rule.angle + RULE_MARGIN) * Math.PI) / 180)
  const d = c * c - sin * sin
  const level = (Math.asin(Math.min(1, c)) * 180) / Math.PI, short = rule.angle + RULE_MARGIN - level
  if (d <= 0 || short >= 0) return { need: short >= 15 ? 1 : MOST_RULE - ((MOST_RULE - 1) * Math.max(0, short)) / 15, reach: false }
  // Spiral rows (1.11): the stretch up the wall the lattice needs, found by search, as far as its joints allow; where
  // that reaches the angle but not its margin, as far as they allow (as walls are made STEEPEST_WALL steep without a
  // lean). Over the stretch the wall already has: the squeezed profile is √(s² + c²/k²) as long.
  if (lean) {
    const most = spiralMost(lean), K = spiralStretchFor(c, lean, rule.angle + RULE_MARGIN, most) ?? (spiralStretchFor(c, lean, rule.angle, most) !== null ? most : null)
    if (K === null) return { need: MOST_RULE, reach: false }
    return { need: Math.max(1, K * Math.sqrt(s * s + (c * c) / (k * k))), reach: true }
  }
  const steepest = (STEEPEST_WALL * Math.PI) / 180
  if (Math.sin((rule.angle * Math.PI) / 180) > c * Math.sin(steepest)) return { need: MOST_RULE, reach: false }
  const q = ((Math.min(sin / Math.sqrt(d), Math.tan(steepest))) * Math.sqrt(s * s + (c * c) / (k * k))) / Math.tan(Math.PI / 6)
  return { need: Math.max(1, q), reach: true }
}
// The closest a ring's points come under the rule, as a share of the aim, where rows MOST_RULE tall aren't enough: 3
// times closer, so walls climb as rows up to 9 times taller would.
export const LEAST_AIM = 1 / 3
/** Under the rule, how close a ring's points come, as a share of the aim, where its rows are q times taller than even and
 * the rule needs need: by as much as the rows fall short, to LEAST_AIM. 1 where a wall can't reach the angle (reach
 * false): on a surface flatter than it, no spacing helps. The Overhang view counts it too. */
export function ruleAim(q: number, need: number, reach: boolean): number {
  return reach ? Math.max(LEAST_AIM, Math.min(1, q / need)) : 1
}

// Spiral rows (1.11): the cells lean a set angle from upright, the same everywhere, so they stack in lines that wind round the wall while the rows stay level.
// On the surface, Aligned rows' lattice is stretched K times up the wall: the stretch as the wall feels it, times how
// much taller the rows are made, over how much closer their points come. It is equilateral in the metric that squeezes
// the up-the-wall direction by 1/K. A spiral turns that direction by the lean, round the surface's normal, and the
// lattice is laid equilateral in the metric squeezing the turned direction instead. Its rings stay level (rims and
// sharp edges stay rows); in units of the aim, each has its points L apart and sits shift·L round from the ring before,
// rows H apart up the wall. With no lean, L = 1 and shift = 1/2 (bricks), H = K·√3/2. The cells keep their size (each
// point has the same area), and where K is 1 (a floor, round a pole) the lattice is even and stays as it was.
// A lean is positive rising counterclockwise seen from above (to the right on the side facing you): a right-hand helix.
export const SPIRAL_RANGE: [number, number] = [-60, 60]
export type SpiralLattice = { L: number; shift: number; H: number }
/** The rows' lattice stretched K times along a direction leaning lean degrees from up the wall (s round the wall, m
 * along the profile the way the rows go; see SpiralLattice). */
export function spiralLattice(K: number, lean: number): SpiralLattice {
  if (!lean || K === 1) return { L: 1, shift: 0.5, H: (K * Math.sqrt(3)) / 2 }
  const b = (lean * Math.PI) / 180, es = Math.sin(b), em = Math.cos(b), t = 1 - 1 / K
  // The level edge, squeezed along e, set to the aim; the next edge is it turned 60° there, and stretched back.
  const ds = es, hs = 1 - t * ds * es, hm = -t * ds * em, len = Math.hypot(hs, hm), L = 1 / len
  const us = hs / len, um = hm / len, c = 0.5, sn = Math.sqrt(3) / 2
  const vs = us * c - um * sn, vm = us * sn + um * c, along = (vs * es + vm * em) * (K - 1)
  return { L, shift: (vs + along * es) / L, H: vm + along * em }
}
// The narrowest two of a joint's three walls may come on the surface, degrees: 2(90° − STEEPEST_WALL), as the walls'
// own cap keeps the two upper walls of a cell with no lean.
const NARROWEST = 2 * (90 - STEEPEST_WALL)
// The three walls at a joint of a spiral lattice, as (s, m) on the surface: a Cells wall is (C − D)/3 (rowRuleOf).
function spiralWalls(K: number, lean: number): [number, number][] {
  const g = spiralLattice(K, lean), P = (i: number, j: number) => [i * g.L + j * g.shift * g.L, j * g.H]
  const mid = (a: number[], b: number[], c: number[]) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3]
  // A down triangle's centre, and the three up triangles' centres across its edges: left, right and above.
  const joint = mid(P(1, 0), P(1, 1), P(0, 1)), others = [mid(P(0, 0), P(1, 0), P(0, 1)), mid(P(1, 0), P(2, 0), P(1, 1)), mid(P(0, 1), P(1, 1), P(0, 2))]
  return others.map(o => [o[0] - joint[0], o[1] - joint[1]] as [number, number])
}
// How steeply a wall (s, m) on the surface climbs, degrees from level, where the profile climbs at asin(c).
const wallClimb = (w: [number, number], c: number) => (Math.atan2(Math.abs(w[1]) * c, Math.hypot(w[0], w[1] * Math.sqrt(Math.max(0, 1 - c * c)))) * 180) / Math.PI
const flattestWall = (K: number, lean: number, c: number) => Math.min(...spiralWalls(K, lean).map(w => wallClimb(w, c)))
const narrowestJoint = (K: number, lean: number) => {
  const w = spiralWalls(K, lean), ang = (u: number[], v: number[]) => (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]))))) * 180) / Math.PI
  return Math.min(ang(w[0], w[1]), ang(w[1], w[2]), ang(w[0], w[2]))
}
const mostByLean = new Map<number, number>()
/** The most a spiral lattice leaning lean may be stretched before its joints' walls come closer than NARROWEST: they
 * close up as K grows, about 6.5 whatever the lean (tan 75° / tan 30° with none). */
export function spiralMost(lean: number): number {
  const known = mostByLean.get(lean)
  if (known !== undefined) return known
  let lo = 1, hi = 64
  for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (narrowestJoint(mid, lean) >= NARROWEST) lo = mid; else hi = mid }
  mostByLean.set(lean, lo)
  return lo
}
/** The least stretch K, up to most, at which every Cells wall of a spiral lattice leaning lean climbs at target on a
 * surface whose profile climbs at asin(c); null if none does. Walls climb more as K grows (past a dip just above 1 at
 * large leans, far under any Least angle), so a scan finds where, and a bisection how far. */
export function spiralStretchFor(c: number, lean: number, target: number, most: number): number | null {
  const reaches = (K: number) => flattestWall(K, lean, c) >= target - 1e-9
  if (reaches(1)) return 1
  const top = Number.isFinite(most) ? most : 1000, steps = 48
  let a = 1, b = NaN
  for (let i = 1; i <= steps; i++) { const K = 1 + ((top - 1) * i) / steps; if (reaches(K)) { b = K; break } a = K }
  if (Number.isNaN(b)) return null
  for (let it = 0; it < 50; it++) { const mid = (a + b) / 2; if (reaches(mid)) b = mid; else a = mid }
  return b
}
/** Spiral rows: the least lean from level, degrees, of a face where some stretch lets every wall climb at angle: walls
 * stretched far enough run along the lean, at lean° from upright, and climb asin(cos lean · sin b) on a face leaning b.
 * 90 where no face is steep enough (a lean of 90 − angle or more). */
export function spiralReach(angle: number, lean: number): number {
  const s = Math.sin((angle * Math.PI) / 180) / Math.cos((lean * Math.PI) / 180)
  return s >= 1 ? 90 : (Math.asin(s) * 180) / Math.PI
}
/** Spiral rows under the printable rule: the least lean from level, degrees, of a face whose walls reach the angle
 * within spiralMost (the joints' limit, as STEEPEST_WALL is for upright cells), so that ruleNeed lays it; 90 where none
 * does. Flatter faces stay short of it. */
export function spiralReachFrom(angle: number, lean: number): number {
  const most = spiralMost(lean), reaches = (b: number) => flattestWall(most, lean, Math.sin((b * Math.PI) / 180)) >= angle - 1e-9
  if (!reaches(90)) return 90
  let a = angle, b = 90
  for (let it = 0; it < 40; it++) { const mid = (a + b) / 2; if (reaches(mid)) b = mid; else a = mid }
  return b
}
/** Spiral rows: how steeply, degrees, the flattest wall of cells leaning lean° from upright climbs, stretched K times up
 * a face whose lean from level has sine c. */
export const spiralClimb = (K: number, lean: number, c: number) => flattestWall(K, lean, c)
// How much a ring's spacing may narrow from the next one's, under the rule: as the count rule keeps a ring's count
// while its spacing stays within 75 % of the aim, a ring narrows no faster, so counts step up over a few rings, not
// all at once (a jump makes long thin triangles that cut across the wall).
const AIM_STEP = COUNT_RULE.low

// The rows along one profile line: its ends, rims, sharp corners and bends are rows, and between them rows as close to
// the height h apart as fit (taller where the wall leans, up to cap[i] times on segment i, or as the rule asks),
// measured along the profile squeezed by k. Each row's u: how many rows from the line's start; q: each segment's height
// factor as used. lean (1.11): the spiral's lean, degrees; rows are then as tall as its lattice (spiralLattice) and
// each row carries it. Exported for its tests.
export function rowsOf(l: ProfileLine, k: number, h: number, cap: Float64Array, breakAt: (i: number) => Break, poleR: number, rule: RowRule | null, lean = 0, beat: number[] | null = null) {
  const n = l.r.length, segs = l.closed ? n : n - 1
  // Arc length along the squeezed profile, at each point (and back to the start, for a loop), and U, the count of rows
  // that fit up to it.
  // need: how much taller the rule asks for; q: as far as the cap lets them, which keeps them near a curved profile.
  const S = [0], U = [0], q = new Float64Array(segs), need = new Float64Array(segs).fill(1), reach = new Uint8Array(segs)
  // With a spiral, each segment's lattice: stretched K times up the wall (the stretch it feels, times q, over the aim),
  // leaning the spiral's way as the rows go (up the profile, or down it).
  const lats: SpiralLattice[] = []
  for (let i = 0; i < segs; i++) {
    const dr = l.r[(i + 1) % n] - l.r[i], dz = (l.z[(i + 1) % n] - l.z[i]) / k, len = Math.hypot(dr, dz)
    if (rule && len > 0) { const w = ruleNeed(dr, dz * k, k, rule, lean); need[i] = w.need; reach[i] = w.reach ? 1 : 0 }
    q[i] = len > 0 ? Math.max(1, Math.min(rule ? Math.min(need[i], MOST_RULE) : taller(dz / len), cap[i])) : 1
    S.push(S[i] + len)
    if (!lean || !(len > 0)) { U.push(U[i] + len / (h * q[i])); lats.push(spiralLattice(1, 0)); continue }
    const K = (q[i] * (Math.hypot(dr, dz * k) / len)) / (rule ? ruleAim(q[i], need[i], reach[i] === 1) : 1), lat = spiralLattice(K, dz >= 0 ? lean : -lean)
    lats.push(lat)
    U.push(U[i] + len / ((h * q[i] * lat.H) / ((K * Math.sqrt(3)) / 2)))
  }
  // The profile point u rows along.
  // The profile point u rows along, and the segment it is on.
  const at = (u: number): [number, number, number] => {
    if (l.closed) u = ((u % U[segs]) + U[segs]) % U[segs]
    let lo = 0, hi = segs
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (U[mid] <= u) lo = mid; else hi = mid }
    const t = U[hi] > U[lo] ? (u - U[lo]) / (U[hi] - U[lo]) : 0, j = hi % n
    return [l.r[lo] + t * (l.r[j] - l.r[lo]), l.z[lo] + t * (l.z[j] - l.z[lo]), lo]
  }
  // Where the rows are less tall than the rule asks (capped at MOST_RULE, or kept near a curved wall), their points come
  // closer together instead, by as much, to a third of the aim: the walls climb as steeply, and narrower cells stay
  // nearer a curved wall, not farther. Only where a wall can reach the angle: on a surface flatter than it, no spacing
  // helps.
  const aimAt = (i: number) => (rule ? ruleAim(q[i], need[i], reach[i] === 1) : 1)
  const kinds: Break[] = l.r.map((_, i) => breakAt(i)), total = U[segs]
  // How many rows apart two points of the line are (either way round a loop).
  const apart = (i: number, j: number) => { const d = Math.abs(U[i] - U[j]); return l.closed ? Math.min(d, total - d) : d }
  // The ends and sharp edges are rows; a bend is one only if it is a quarter of a row or more from every row kept so
  // far, the lowest bends first (then the sharpest), so a chamfered bed edge keeps its bed edge. Two rings closer than
  // that make sliver triangles (a 0.3 mm chamfer at a bed edge, a tenth of a row, gave triangles down to 10.5°), and
  // rows crossing so small a corner stay near it anyway; at a quarter the smallest angle is about 23°.
  const breaks: number[] = []
  for (let i = 0; i < n; i++) if ((!l.closed && (i === 0 || i === n - 1)) || kinds[i] === 'edge') breaks.push(i)
  const turnOf = (i: number) => {
    const p = (i + n - 1) % n, q = (i + 1) % n, u = [l.r[i] - l.r[p], l.z[i] - l.z[p]], w = [l.r[q] - l.r[i], l.z[q] - l.z[i]]
    return (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(w[0], w[1]) || 1)
  }
  const bends = [...kinds.keys()].filter(i => kinds[i] === 'bend').sort((x, y) => l.z[x] - l.z[y] || turnOf(x) - turnOf(y))
  for (const i of bends) { if (breaks.every(j => apart(i, j) >= 0.25)) breaks.push(i); else kinds[i] = null }
  breaks.sort((x, y) => x - y)
  const kindAt = (i: number): Row['kind'] => !l.closed && (i === 0 || i === n - 1) ? (l.r[i] <= poleR ? 'pole' : 'rim') : kinds[i] ?? 'edge'
  const rows: Row[] = []
  // A rhythm (1.16, beat.ts): each upright stretch of wall, up the outside or down the inside, has bands as tall as its
  // waits, in turn, from its bottom; what is flatter between them (a floor, a rounded rim or foot) keeps even rows. The
  // rows from u0 to u1, each as how far along it starts, and, on a wall, which wall and whether a band begins there.
  let wallsLaid = 0
  const beaten = (u0: number, u1: number): { u: number; beat?: number; band?: boolean }[] | null => {
    if (!beat) return null
    // Runs of segments going one way: 1 up, −1 down, 0 flatter than 45°.
    const runs: { to: number; way: number }[] = [], cuts = [...U.slice(0, segs), ...(l.closed ? U.map(u => u + total) : [total])]
    const join = () => { for (let i = 1; i < runs.length;) if (runs[i].way === runs[i - 1].way) { runs[i - 1].to = runs[i].to; runs.splice(i, 1) } else i++ }
    for (let c = 0; c + 1 < cuts.length; c++) {
      const from = Math.max(u0, cuts[c]), to = Math.min(u1, cuts[c + 1]), i = c % segs, dr = l.r[(i + 1) % n] - l.r[i], dz = l.z[(i + 1) % n] - l.z[i]
      if (to - from > 1e-9) runs.push({ to, way: Math.abs(dz) > Math.abs(dr) ? Math.sign(dz) : 0 })
    }
    join()
    // A wall needs room for two bands, and a flat between walls for a row; shorter ones go with what is beside them.
    const long = (i: number) => runs[i].to - (i ? runs[i - 1].to : u0)
    for (let i = 0; i < runs.length; i++) if (runs[i].way && long(i) < 4) runs[i].way = 0
    join()
    for (let i = 0; i < runs.length; i++) if (!runs[i].way && long(i) < 1.5 && runs.length > 1) runs[i].way = i ? runs[i - 1].way : runs[1].way
    join()
    if (!runs.some(r => r.way)) return null
    const out: { u: number; beat?: number; band?: boolean }[] = []
    let at = u0
    for (const { to, way } of runs) {
      const len = to - at, m = Math.max(1, rule ? Math.floor(len + 1e-9) : Math.round(len))
      const heights = way ? beatHeights(beat, len, !!rule) : new Array<number>(m).fill(len / m), id = way ? ++wallsLaid : undefined
      if (way < 0) heights.reverse()
      let u = at
      heights.forEach((h, i) => { out.push({ u, ...(id ? { beat: id, band: (way > 0 ? i : heights.length - i) % 2 === 0 } : {}) }); u += h })
      at = to
    }
    return out
  }
  // pole: the span starts (1) or ends (−1) at a pole, or both (2). least: the fewest rows it may have.
  const span = (u0: number, u1: number, first: Row['kind'] | null, pole = 0, least = 1) => {
    // Under the printable rule, never more rows than fit at full height: rounding up would make them shorter than the
    // rule asks (a short span next to a rim lost up to 15 %).
    const even = Math.max(least, rule ? Math.floor(u1 - u0 + 1e-9) : Math.round(u1 - u0)), laid = beaten(u0, u1), tall = laid && laid.length >= least ? laid : null
    const m = tall ? tall.length : even
    for (let j = 0; j < m; j++) {
      const u = tall ? tall[j].u : u0 + (j * (u1 - u0)) / m, next = tall ? tall[j + 1]?.u ?? u1 : u + (u1 - u0) / m, [r, z, seg] = at(u), on = tall?.[j]
      const fromPole = pole === 2 ? Math.min(j, m - j) : pole > 0 ? j : m - j
      // The rows above and below this one are as far apart as it, so its points take the closer spacing of the two
      // segments it sits between (the next row's too, so a ring isn't left wide under a narrow one).
      const kind = j === 0 && first ? first : 'plain'
      const aim = kind === 'pole' ? 1 : Math.min(aimAt(seg), aimAt(at(next)[2]))
      rows.push({ r, z, u, kind, ...(pole && j > 0 && !on?.beat ? { fromPole } : {}), ...(aim < 1 ? { aim } : {}), ...(on?.beat ? { beat: on.beat, band: on.band } : {}) })
    }
  }
  if (!l.closed) {
    for (let b = 0; b + 1 < breaks.length; b++) {
      const k0 = kindAt(breaks[b]), k1 = breaks[b + 1] === n - 1 ? kindAt(n - 1) : 'edge'
      span(U[breaks[b]], U[breaks[b + 1]], k0, k0 === 'pole' ? (k1 === 'pole' ? 2 : 1) : k1 === 'pole' ? -1 : 0)
    }
    // The line's last row narrows with its last segment, as its first does with its first, so a rim's count doesn't
    // depend on which way the profile runs (a rim also has its own, alignedRemesh).
    const last = kindAt(n - 1), lastAim = last === 'pole' ? 1 : aimAt(segs - 1)
    rows.push({ r: l.r[n - 1], z: l.z[n - 1], u: U[segs], kind: last, ...(lastAim < 1 ? { aim: lastAim } : {}) })
    for (const row of rows) if (row.kind === 'pole') row.r = 0
  } else if (!breaks.length) span(0, U[segs], null, 0, 3)
  // A loop: from its first break round to it again, or all the way round from its start; at least three rows, so it
  // closes into a solid however short it is.
  else for (let b = 0; b < breaks.length; b++) span(U[breaks[b]], b + 1 < breaks.length ? U[breaks[b + 1]] : U[segs] + U[breaks[0]], kindAt(breaks[b]), 0, Math.ceil(3 / breaks.length))
  // Under the rule, across a corner row (an edge or a bend) a Cells wall runs from a triangle on one side to one on the
  // other, so it is (C − D)/3 with C and D on the rows either side: where one side is a floor flatter than the angle and
  // the other a wall, the line between those rows runs out over the floor too. On a cone widening at 57° from level off
  // its floor, the floor's last ring 3.8 mm in and the wall's first row 10 mm up made a whole ring of walls at 44°,
  // under 45°, so nothing above them was held. So the floor's last row comes close enough to the corner for that line
  // to climb at the angle plus RULE_MARGIN (moved if it is more than halfway, else a new row), no closer than a quarter
  // of a row (as bends), and takes the corner's count, so C and D both sit across the middle of the corner's edges. Its
  // triangles are thinner, but lie on the floor.
  if (rule) {
    const tanA = Math.tan(((rule.angle + RULE_MARGIN) * Math.PI) / 180), tanLeast = Math.tan((rule.angle * Math.PI) / 180)
    const climbs = (a: { r: number; z: number }, b: { r: number; z: number }, tan: number) => Math.abs(b.z - a.z) >= tan * Math.abs(b.r - a.r) - 1e-9
    for (let j = 0; j < rows.length; j++) {
      const corner = rows[j]
      if (corner.kind !== 'edge' && corner.kind !== 'bend') continue
      const nr = rows.length, before = l.closed ? (j + nr - 1) % nr : j - 1, after = l.closed ? (j + 1) % nr : j + 1
      if (before < 0 || after >= nr || before === after) continue
      for (const [f, w] of [[before, after], [after, before]]) {
        const flat = rows[f], wall = rows[w]
        if (climbs(corner, flat, tanLeast) || !climbs(corner, wall, tanLeast)) continue
        // Spiral rows (1.11): where counts differ across the corner, the zip leaves those walls running round the wall
        // as well, flatter, so the floor's row takes the corner's count even where the line climbs already (and the
        // corner the wall's, in build()). Across matched rings they still run round (σ − ½)/3 of a spacing, σ the wall
        // band's shift, which RULE_MARGIN covered on every model measured. Shifting the floor's band to cancel it
        // sheared the floor's cells, and the pipes' clean-up joined their joints to the corner's, flattening more.
        if (climbs(flat, wall, tanA)) { if (lean && flat.kind === 'plain') { flat.match = corner; break } continue }
        // How many rows from the corner to the flat side's row (round a loop, the short way), and the point du of them
        // along: the farthest at which the line to the wall's row climbs at the angle.
        let gap = flat.u - corner.u
        if (l.closed) { const T = U[segs]; gap = ((gap % T) + T) % T; if (gap > T / 2) gap -= T }
        const point = (du: number) => { const [r, z] = at(corner.u + Math.sign(gap) * du); return { r, z } }
        let lo = 0, hi = Math.abs(gap)
        for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (climbs(point(mid), wall, tanA)) lo = mid; else hi = mid }
        const du = Math.max(0.25, lo)
        if (du >= Math.abs(gap)) continue
        const [r, z, seg] = at(corner.u + Math.sign(gap) * du), u = corner.u + Math.sign(gap) * du
        // (A ring counted from a pole moves too: the corner's count replaces its own.)
        if (flat.kind === 'plain' && du >= Math.abs(gap) / 2) Object.assign(flat, { r, z, u, match: corner })
        else if (Math.abs(gap) - du >= 0.25) {
          // Between the corner and the flat side's row: just before the corner, just after it, or past the end of a loop.
          const aim = aimAt(seg), row: Row = { r, z, u, kind: 'plain', match: corner, ...(aim < 1 ? { aim } : {}) }
          const index = f === before ? (before === j - 1 ? j : nr) : after === j + 1 ? j + 1 : nr
          rows.splice(index, 0, row)
          if (index === j) j++
        }
        break
      }
    }
  }
  // Under the rule, a narrow ring's neighbours narrow too, by AIM_STEP a ring, so the count steps up gradually (poles
  // keep their one point, and the rings round them their own counts).
  if (rule && rows.some(row => row.aim !== undefined)) {
    const nr = rows.length, free = (row: Row) => row.kind !== 'pole' && !row.fromPole
    const relax = (j: number, from: number) => {
      const row = rows[j], limit = (rows[from].aim ?? 1) / AIM_STEP
      if (free(row) && free(rows[from]) && limit < (row.aim ?? 1)) row.aim = limit
    }
    // Up the line and back down (round a loop, twice, so the step carries past the seam).
    for (let pass = 0; pass < (l.closed ? 2 : 1); pass++) {
      for (let j = 1; j < nr + (l.closed ? 1 : 0); j++) relax(j % nr, j - 1)
      for (let j = nr - 2; j >= (l.closed ? -1 : 0); j--) relax((j + nr) % nr, (j + 1) % nr)
    }
  }
  // Each row's lattice, for its ring's spacing and the shift to the next ring.
  if (lean) for (const row of rows) row.lat = lats[at(row.u)[2]]
  return { rows, closed: l.closed, U, q }
}

export const KEEP_REFUSAL = 'Aligned rows can’t keep faces as they are yet. Choose Stop keeping on them in the Edit tab, or turn Aligned rows off.'
const rimRefusal = (rims: number, rows: number) => `Aligned rows need a model turned about Z without openings. This one has ${rims} ${rims === 1 ? 'rim' : 'rims'} where its profile turned round has ${rows}, so the rings would cover an opening over. Turn Aligned rows off for this model.`
// How near the axis a profile's end is a pole, a single point, rather than a rim, mm.
const poleOf = (prof: Profile) => Math.max(1e-3, 1e-4 * prof.radius)

/** The model's profile if Aligned rows can lay it in rings: turned about Z, round within roundTolerance, covering its
 * profile turned round, and with as many rims as the profile has rim ends (no openings, not part of a turn). Otherwise
 * why not, as the remesh says it. The Overhang view asks too, so it shows Aligned rows' climb only where the remesh
 * will use them. The remesh counts the rim rows it builds again, as a check. */
export function roundProfile(mesh: Mesh): Profile | string {
  const prof = revolutionProfile(mesh)
  if (typeof prof === 'string') return `Aligned rows need a model turned about Z, such as a cup or vase. ${prof} Turn Aligned rows off for this model.`
  const tol = roundTolerance(prof.radius)
  if (prof.deviation > tol) return `Aligned rows need a model turned about Z, such as a cup or vase. This one strays up to ${prof.deviation.toFixed(1)} mm from round (more than ${tol.toFixed(1)} mm), so it can’t be laid out in rings yet. Turn Aligned rows off for this model.`
  if (Math.abs(prof.coverage - 1) > COVERAGE_TOLERANCE) return prof.coverage < 1
    ? `Aligned rows need a model turned all the way round Z. This one covers ${Math.round(prof.coverage * 100)} % of its profile turned round: it has openings, or is part of a turn, and the rings would cover them over. Turn Aligned rows off for this model.`
    : `Aligned rows need a model turned about Z. This one has ${Math.round((prof.coverage - 1) * 100)} % more surface than its profile turned round, so something on it isn’t round. Turn Aligned rows off for this model.`
  // Each open line's ends off the axis are rims, as rowsOf lays them.
  const poleR = poleOf(prof), rimEnds = prof.lines.reduce((n, l) => n + (l.closed ? 0 : +(l.r[0] > poleR) + +(l.r[l.r.length - 1] > poleR)), 0)
  const rims = rimLoops(mesh).length
  if (rims !== rimEnds) return rimRefusal(rims, rimEnds)
  return prof
}

// Where a profile line has a row of its own: an edge where it turns more than the sharp-edge angle (the turn is the angle
// between the faces there), or, with CAD face borders on, where it passes from one CAD face to another; a bend where it
// turns more than BEND.
function breaksOf(line: ProfileLine, s: Pick<RemeshSettings, 'sharpAngle' | 'keepSharp'>, cadOn: boolean) {
  const n = line.r.length, cosSharp = Math.cos((s.sharpAngle * Math.PI) / 180)
  return (i: number): Break => {
    if (!line.closed && (i === 0 || i === n - 1)) return null
    const p = (i + n - 1) % n, q = (i + 1) % n
    const u = [line.r[i] - line.r[p], line.z[i] - line.z[p]], w = [line.r[q] - line.r[i], line.z[q] - line.z[i]]
    const lu = Math.hypot(u[0], u[1]), lw = Math.hypot(w[0], w[1])
    const turn = lu > 0 && lw > 0 ? (u[0] * w[0] + u[1] * w[1]) / (lu * lw) : 1
    if (s.keepSharp && turn < cosSharp) return 'edge'
    const before = line.cad[(i + line.cad.length - 1) % line.cad.length], after = line.cad[i % line.cad.length]
    if (cadOn && before >= 0 && after >= 0 && before !== after) return 'edge'
    return turn < COS_BEND ? 'bend' : null
  }
}

// How much of a rhythm (1.16) the walls take: tall rows cut across a curved wall, so its differences are made smaller, for
// every line alike, until no row's triangles sit farther off than taller rows may (TALL_FAR), or than even rows do.
const SOFTER = [1, 0.85, 0.7, 0.55, 0.4, 0.25]
type BeatPlan = { lines: { line: ProfileLine; cap: Float64Array; rows: Row[] }[]; beat: number[]; share: number }
// A rhythm's rows on every line of the profile, from the profile alone, so that the page can draw and play them before
// the remesh: the remesh starts from these caps and this share, and keeps them unless its triangles still sit too far off.
function planBeat(prof: Profile, s: RemeshSettings, cadOn: boolean): BeatPlan {
  const k = s.stretch && s.stretch.ratio > 1 ? s.stretch.ratio : 1, a = s.size * ALIGNED_SHARE, rule = s.rule ?? null, far = TALL_FAR * farLimit(s.size), poleR = poleOf(prof)
  const even = softer(s.beat!, 0)
  const all = prof.lines.map(whole => {
    const line = finer(whole, a), n = line.r.length, segs = line.closed ? n : n - 1, breakAt = breaksOf(line, s, cadOn)
    const lay = (cap: Float64Array, beat: number[]) => rowsOf(line, k, (a * Math.sqrt(3)) / 2, cap, breakAt, poleR, rule, 0, beat)
    // Each row's farthest: what it cuts off the profile between its two rings, and what its points cut off the ring.
    const off = (rows: Row[]) => rows.map((p, j) => {
      const q = rows[j + 1]
      if (!p.beat || !q) return 0
      let most = 0
      for (const t of [1 / 3, 2 / 3]) {
        const r = p.r + t * (q.r - p.r), z = p.z + t * (q.z - p.z)
        let best = Infinity
        for (let i = 0; i < segs; i++) best = Math.min(best, segDist(r, z, line.r[i], line.z[i], line.r[(i + 1) % n], line.z[(i + 1) % n]))
        most = Math.max(most, best + (a * a) / (12 * Math.max(a, r)))
      }
      return most
    })
    // Where even rows already cut too much off a curve, rows are made less tall there first, as the remesh does.
    const cap = new Float64Array(segs).fill(rule ? MOST_RULE : MOST_TALLER)
    let least = 0
    for (let pass = 0; pass < 12; pass++) {
      const laid = lay(cap, even), gaps = off(laid.rows)
      least = Math.max(0, ...gaps)
      let lowered = false
      for (let i = 0; i < segs; i++) if (laid.q[i] > 1 && gaps.some((g, j) => g > far && laid.rows[j].u < laid.U[i + 1] && laid.rows[j + 1].u > laid.U[i])) { cap[i] = Math.max(1, 0.85 * laid.q[i]); lowered = true }
      if (!lowered) break
    }
    return { line, cap, lay, worst: (beat: number[]) => Math.max(0, ...off(lay(cap, beat).rows)), most: Math.max(far, least) }
  })
  const share = SOFTER.find(x => { const b = softer(s.beat!, x); return all.every(l => l.worst(b) <= l.most + 1e-9) }) ?? 0, beat = softer(s.beat!, share)
  return { lines: all.map(({ line, cap, lay }) => ({ line, cap, rows: lay(cap, beat).rows })), beat, share }
}

// Where a wall's band begins or ends: mm, how far along, in even rows, and which wall (a cup has two, inside and outside).
export type BeatRow = { r: number; z: number; u: number; wall: number }
/** Where the bands of a remesh to a rhythm begin and end, wall by wall, each from its bottom up: what its screen draws
 * and plays while the rhythm is tapped; and the share of the rhythm's differences a curved wall lets it keep. */
export function beatRows(prof: Profile, s: RemeshSettings, cad: boolean): { rows: BeatRow[]; share: number } {
  if (!s.beat?.length) return { rows: [], share: 1 }
  const plan = planBeat(prof, s, cad && s.cadBorders === true), walls: BeatRow[][] = []
  for (const { rows } of plan.lines) {
    let wall: BeatRow[] | null = null, id = 0
    const add = (row: Row) => wall!.push({ r: row.r, z: row.z, u: row.u, wall: walls.length })
    rows.forEach((row, j) => {
      if (!row.beat) return
      if (row.beat !== id) { wall = []; id = row.beat }
      if (row.band) add(row)
      // The row a wall ends at: an edge, a rim, or where it turns flat.
      const next = rows[j + 1]
      if (next?.beat === id) return
      if (next) add(next)
      if (wall!.length > 1) walls.push(wall![0].z <= wall![wall!.length - 1].z ? wall! : wall!.reverse())
    })
  }
  return { rows: walls.flat(), share: plan.share }
}

/** Whether a remesh to a rhythm has a ring at every band drawn: on some curved walls its rows had to be laid otherwise. */
export function bandsLaid(m: Mesh, prof: Profile, rows: BeatRow[]): boolean {
  const P = m.positions, left = new Map(rows.map(q => [q, 0]))
  for (let i = 0; i < P.length; i += 3) for (const q of rows) if (Math.abs(P[i + 2] - q.z) < 0.25 && Math.abs(Math.hypot(P[i] - prof.cx, P[i + 1] - prof.cy) - q.r) < 0.6) left.set(q, left.get(q)! + 1)
  return [...left.values()].every(n => n >= 5)
}

/** The remesh in level rows. Even, or stretched along Z only; nothing kept as it is. */
export function alignedRemesh(mesh: Mesh, s: RemeshSettings, keep: Uint8Array | null = null): RemeshResult {
  const t0 = performance.now()
  if (s.graded) throw new Error('Aligned rows are for an Even or Stretched remesh, not a Graded one.')
  const st = s.stretch && s.stretch.ratio > 1 ? s.stretch : null
  if (st && (st.axis !== 'z' || ((st.angle % 180) + 180) % 180 !== 0)) throw new Error('Aligned rows run level round Z, so they need the stretch along Z, not turned. Turn Aligned rows off for this direction.')
  if (keep?.some(x => x)) throw new Error(KEEP_REFUSAL)
  const prof = roundProfile(mesh)
  if (typeof prof === 'string') throw new Error(prof)
  const tol = roundTolerance(prof.radius), k = st?.ratio ?? 1, a = s.size * ALIGNED_SHARE, h = (a * Math.sqrt(3)) / 2, rule = s.rule ?? null
  // Spiral rows (1.11): the lean, degrees, within SPIRAL_RANGE; none is 1.10's rows.
  const lean = Math.max(SPIRAL_RANGE[0], Math.min(SPIRAL_RANGE[1], s.spiral ?? 0))
  // A rhythm (1.16) is for rows with no lean.
  const plan = !lean && s.beat?.length ? planBeat(prof, s, !!mesh.cad && s.cadBorders === true) : null, beat = plan?.beat ?? null
  const cadOn = !!mesh.cad && s.cadBorders === true
  const poleR = poleOf(prof), flagAt = farLimit(s.size), far = TALL_FAR * flagAt
  let lowest = Infinity
  for (const l of prof.lines) for (const z of l.z) lowest = Math.min(lowest, z)
  const grid = new FaceGrid(mesh)
  // The model's rims and its sharp edges (or CAD face borders), as segments, for the rows on them.
  const segsOf = (pairs: number[][]) => pairs.map(([u, w]) => [0, 1, 2].map(c => mesh.positions[3 * u + c]).concat([0, 1, 2].map(c => mesh.positions[3 * w + c])))
  const rims = rimLoops(mesh), rimSegs = segsOf(rims.flatMap(loop => loop.map((v, i) => [v, loop[(i + 1) % loop.length]])))
  const sharp = sharpEdgePairs(mesh, s.keepSharp ? s.sharpAngle : null, cadOn ? mesh.cad! : null), sharpPairs: number[][] = []
  for (let i = 0; i < sharp.length; i += 2) sharpPairs.push([sharp[i], sharp[i + 1]])
  const edgeSegs = segsOf(sharpPairs)
  const onto = (p: V3, list: number[][]): V3 | null => {
    let best = Infinity, out: V3 | null = null
    for (const g of list) {
      const ux = g[3] - g[0], uy = g[4] - g[1], uz = g[5] - g[2], l = ux * ux + uy * uy + uz * uz
      const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - g[0]) * ux + (p[1] - g[1]) * uy + (p[2] - g[2]) * uz) / l)) : 0
      const q: V3 = [g[0] + t * ux, g[1] + t * uy, g[2] + t * uz], d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      if (d < best) { best = d; out = q }
    }
    return best <= 4 * tol ? out : null
  }
  // The segments a row at height z can be put on: level ones (a round model's rims and sharp edges are level circles,
  // its CAD seams up the wall are not) within reach of it.
  const near = (list: number[][], z: number) => list.filter(g => {
    const lo = Math.min(g[2], g[5]), hi = Math.max(g[2], g[5])
    return hi - lo <= 0.5 * Math.hypot(g[3] - g[0], g[4] - g[1], g[5] - g[2]) && lo - 4 * tol <= z && z <= hi + 4 * tol
  })
  const project = (p: V3): V3 => { const hit = grid.nearest(p); return hit.face >= 0 ? closestOnTriangle(p, mesh, hit.face) : p }

  // One line's rings and triangles, numbered from base; strip: each triangle's strip (the row it starts from); gap:
  // each triangle's centre's distance from the model.
  const build = (rows: Row[], closed: boolean, base: number, rule: RowRule | null) => {
    const positions: number[] = [], indices: number[] = [], features: number[] = [], strip: number[] = []
    // How many points each ring has.
    const counts: number[] = []
    for (const row of rows) {
      const prev = counts[counts.length - 1]
      if (row.kind === 'pole') { counts.push(1); continue }
      const around = 2 * Math.PI * row.r
      // Round a pole, rings of 6, 12, 18… points, as a flat hexagonal lattice has round a point, while they stay near
      // the aim apart (a dome's rings are shorter than a disc's); elsewhere as many as fit at the aim.
      const six = row.fromPole ? 6 * row.fromPole : 0
      const ar = a * (row.aim ?? 1) * (row.lat ? row.lat.L : 1)
      const count = six && around / six >= 0.8 * ar && around / six <= 1.15 * ar ? six
        : prev > 1 && around / prev >= COUNT_RULE.low * ar && around / prev <= COUNT_RULE.high * ar ? prev : Math.max(3, Math.round(around / (COUNT_RULE.mid * ar)))
      // A rim above the bed, under the printable rule: points no farther apart than a bridge.
      // At most twice as many as the aim gives: a rim's points much closer than its rows are tall make slivers, and a
      // Longest bridge that short is shown red instead.
      counts.push(rule && rule.span > 0 && row.kind === 'rim' && row.z > lowest + 0.5 ? Math.max(count, Math.min(2 * count, Math.ceil(around / (RIM_SHARE * rule.span)))) : count)
    }
    // A floor's row brought up to a corner takes the corner's count (rowsOf). With a spiral the corner takes the wall's
    // first ring's count first: where the wall needs closer points its ring has more than the corner, and across rings
    // that differ the zip runs the walls over the corner round the wall, too flat to bridge (13 struts on Vpenholder_2
    // at a 20° lean, 18 at 120 mm).
    rows.forEach((row, j) => {
      const c = row.match ? rows.indexOf(row.match) : -1
      if (c < 0) return
      const wall = c === j + 1 ? c + 1 : c - 1
      if (rows.some(r => r.lat) && wall >= 0 && wall < rows.length && counts[wall] > 1) counts[c] = counts[wall]
      counts[j] = counts[c]
    })
    // With a spiral, each ring sits its lattice's shift round from the one before, not half a spacing.
    const shifts = rows.some(row => row.lat) ? rows.map(row => row.lat?.shift ?? 0.5) : null
    const angles = ringAngles(counts, shifts)
    const rings: { start: number; angles: number[] }[] = []
    let border = 0, rimRows = 0
    rows.forEach((row, j) => {
      const start = base + positions.length / 3
      const cands = row.kind === 'rim' ? near(rimSegs, row.z) : row.kind === 'edge' ? near(edgeSegs, row.z) : null
      for (const t of angles[j]) {
        const p: V3 = counts[j] === 1 ? [prof.cx, prof.cy, row.z] : [prof.cx + row.r * Math.cos(t), prof.cy + row.r * Math.sin(t), row.z]
        const q = cands ? onto(p, cands) : null
        positions.push(...(q ?? project(p)))
      }
      const count = counts[j]
      if (row.kind === 'edge' && count > 2) for (let i = 0; i < count; i++) features.push(start + i, start + (i + 1) % count)
      if (row.kind === 'rim') { border += count; rimRows++ }
      rings.push({ start, angles: angles[j] })
    })
    // A shift of more than a spacing would leave the zip pairing each point with the wrong ones below: it is zipped
    // against the next ring turned back by the whole spacings, so the triangles are the lattice's own.
    for (let j = 0; j + 1 < rings.length; j++) {
      const back = shifts && counts[j] > 1 ? (Math.floor(shifts[j]) * 2 * Math.PI) / counts[j] : 0, next = back ? { start: rings[j + 1].start, angles: rings[j + 1].angles.map(t => t - back) } : rings[j + 1]
      const f0 = indices.length; zip(rings[j], next, indices); for (let f = f0; f < indices.length; f += 3) strip.push(j)
    }
    if (closed && rings.length > 2) { const f0 = indices.length; zip(rings[rings.length - 1], rings[0], indices); for (let f = f0; f < indices.length; f += 3) strip.push(rings.length - 1) }
    const P = (v: number, c: number) => positions[3 * (v - base) + c]
    const gap: number[] = []
    let agree = 0
    for (let f = 0; f < indices.length; f += 3) {
      const [A, B, C] = [indices[f], indices[f + 1], indices[f + 2]]
      const u = [0, 1, 2].map(c => P(B, c) - P(A, c)), w = [0, 1, 2].map(c => P(C, c) - P(A, c))
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
      const hit = grid.nearest([0, 1, 2].map(c => (P(A, c) + P(B, c) + P(C, c)) / 3) as V3)
      gap.push(hit.distance)
      if (hit.face < 0) continue
      const mn = faceNormal(mesh, hit.face)
      agree += Math.sign(nn[0] * mn[0] + nn[1] * mn[1] + nn[2] * mn[2])
    }
    // Turned the way the model faces: most triangles against their nearest model face.
    if (agree < 0) for (let f = 0; f < indices.length; f += 3) { const t = indices[f + 1]; indices[f + 1] = indices[f + 2]; indices[f + 2] = t }
    return { positions, indices, features, strip, gap, border, rimRows }
  }

  const positions: number[] = [], indices: number[] = [], features: number[] = []
  // Appended one by one: spreading a fine mesh's hundreds of thousands of numbers into push overflows the call stack.
  const append = (to: number[], from: number[]) => { for (const x of from) to.push(x) }
  let borderEdges = 0, rimRows = 0
  for (const whole of prof.lines) {
    // Segments split to a triangle's edge at most, so the gap loop below makes rows less tall only near the curve that
    // needs it: a straight wall is one segment, and a rounded bed edge would otherwise cost the whole wall its taller
    // rows. Where nothing is made less tall, the rows are the same.
    const line = finer(whole, a)
    const n = line.r.length, segs = line.closed ? n : n - 1
    const breakAt = breaksOf(line, s, cadOn)
    // Taller rows cut more off a curved profile. Built, then measured: where a strip's triangles sit farther than far
    // from the model, its rows are made less tall (never less than even) and the line is built again.
    const lay = (rule: RowRule | null, beat: number[] | null) => {
      const cap = beat && plan && rule === (s.rule ?? null) ? plan.lines[prof.lines.indexOf(whole)].cap.slice() : new Float64Array(segs).fill(rule ? MOST_RULE : MOST_TALLER)
      let out: ReturnType<typeof build> | null = null, best: ReturnType<typeof build> | null = null, bestScore = Infinity, flagged = 0
      for (let pass = 0; pass < 12; pass++) {
        const laid = rowsOf(line, k, h, cap, breakAt, poleR, rule, lean, beat)
        out = build(laid.rows, laid.closed, positions.length / 3, rule)
        // Under the rule, the pass with the fewest triangles the check would flag as far from the model is kept, then
        // the fewest past far (a lower cap narrows the cells, which can make it worse); 1.9's rows keep the last, as
        // they always have.
        flagged = out.gap.reduce((t, g) => t + (g > flagAt ? 1 : 0), 0)
        const score = flagged * out.gap.length + out.gap.reduce((t, g) => t + (g > far ? 1 : 0), 0)
        if (score < bestScore) { best = out; bestScore = score }
        const total = laid.U[segs], bad: [number, number][] = []
        out.gap.forEach((g, f) => {
          if (!(g > far)) return
          const j = out!.strip[f], u0 = laid.rows[j].u, u1 = j + 1 < laid.rows.length ? laid.rows[j + 1].u : laid.rows[0].u + total
          if (!bad.some(b => b[0] === u0)) bad.push([u0, u1])
        })
        let lowered = false
        for (let i = 0; i < segs; i++) {
          const near = bad.some(([u0, u1]) => [0, total].some(lap => laid.U[i] + lap < u1 && laid.U[i + 1] + lap > u0))
          if (near && laid.q[i] > 1) { cap[i] = Math.max(1, 0.85 * laid.q[i]); lowered = true }
        }
        if (!lowered) break
      }
      return rule ? { out: best!, flagged: Math.floor(bestScore / Math.max(1, best!.gap.length)) } : { out: out!, flagged }
    }
    // Under the rule, never farther from the model than 1.9's rows: where its rows can't be laid without cutting across
    // the model (a profile that turns softly but far, as where a flared wall meets its floor under the sharp-edge angle,
    // or a tube's round section), the line keeps 1.9's rows, and the scaffold's check shows what stays too flat.
    const best = (beat: number[] | null) => {
      const laidOut = lay(rule, beat)
      if (!rule || !(laidOut.flagged > 0)) return laidOut
      const plain = lay(null, beat)
      return plain.flagged < laidOut.flagged ? plain : laidOut
    }
    const laidOut = best(beat)
    // A rhythm never costs triangles off the model that even rows wouldn't have.
    if (beat && laidOut.flagged > 0 && best(null).flagged < laidOut.flagged) throw new Error('These walls curve too much for a rhythm at this Triangle size. Choose a smaller one, or turn Rows in your rhythm off.')
    const out = laidOut.out
    append(positions, out.positions); append(indices, out.indices); append(features, out.features)
    borderEdges += out.border; rimRows += out.rimRows
  }
  // Each rim of the model is a rim ring of its profile; more rims are openings the rings would cover over.
  if (rims.length !== rimRows) throw new Error(rimRefusal(rims.length, rimRows))
  const nv = positions.length / 3
  return {
    mesh: { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) }, sources: new Int32Array(nv).fill(-1),
    sharpEdges: features.length / 2, borderEdges, ms: performance.now() - t0, features: Uint32Array.from(features),
  }
}

// Each ring's angles round the axis, radians, increasing, within a turn of its first: evenly spaced, each ring half a
// step round from the one before, so the rows stagger like bricks (or, in spiral rows, its lattice's shift round).
//
// Tried and dropped: making each point halfway between two of the ring it comes from, dropping points to lose them.
// That keeps every edge off upright, but the gaps a dropped point leaves spread too slowly, so near the 120 mm
// penholder's rim, where the rings lose a few points each, triangles grew wide (up to 1.65 mm off the model, 23
// flagged, the smallest angle 18°), and there were more flat struts, not fewer (93 against 77).
export function ringAngles(counts: number[], shifts: number[] | null = null): number[][] {
  const out: number[][] = []
  let phase = 0
  counts.forEach((n, j) => {
    // shifts (1.11, spiral rows): each ring's shift to the next, as a share of its spacing; none, half (bricks).
    if (j > 0) phase += shifts ? (2 * Math.PI * shifts[j - 1]) / counts[j - 1] : Math.PI / counts[j - 1]
    out.push(Array.from({ length: n }, (_, i) => phase + (2 * Math.PI * i) / n))
  })
  return out
}

// Triangles between two rings, A then B along the profile, zipped in order round the axis: each step goes on along
// whichever ring's next point comes first, so staggered rows alternate up and down triangles. A ring of one point (a
// pole) makes a fan.
function zip(A: { start: number; angles: number[] }, B: { start: number; angles: number[] }, out: number[]) {
  const nA = A.angles.length, nB = B.angles.length, TAU = 2 * Math.PI
  // A's angle i steps on, and B's, unwrapped round from A's first.
  const a = (i: number) => A.angles[i % nA] + TAU * Math.floor(i / nA)
  let kk = 0, best = Infinity
  B.angles.forEach((t, k) => { const d = Math.abs(((t - A.angles[0] + Math.PI) % TAU + TAU) % TAU - Math.PI); if (d < best) { best = d; kk = k } })
  const lift = A.angles[0] + ((((B.angles[kk] - A.angles[0] + Math.PI) % TAU) + TAU) % TAU - Math.PI) - B.angles[kk]
  const b = (j: number) => B.angles[(kk + j) % nB] + lift + TAU * Math.floor((kk + j) / nB)
  const bAt = (j: number) => B.start + ((kk + j) % nB)
  for (let i = 0, j = 0; i < nA || j < nB;) {
    const canA = nA > 1 && i < nA, canB = nB > 1 && j < nB
    if (!canA && !canB) break
    if (canA && (!canB || a(i + 1) <= b(j + 1))) { out.push(A.start + (i % nA), A.start + ((i + 1) % nA), bAt(j)); i++ }
    else { out.push(A.start + (nA === 1 ? 0 : i % nA), bAt(j + 1), bAt(j)); j++ }
  }
}
