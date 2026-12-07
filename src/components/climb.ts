// The Overhang view (1.8): where a scaffold's cells can climb at the Least angle, and the stretch they need to.
//
// A strut on a surface leaning b from level, running at f from the surface's level line, climbs at asin(sin b sin f).
// To climb at the Least angle a, it must run at least asin(sin a / sin b) from level along the surface, so on a
// surface flatter than a nothing can. Cells pointing up (hexagons with a corner at the top: walls straight up the
// surface and at 30° from level) stretched r times up the surface have their slanted walls at atan(r tan 30°), so they
// need r = tan(asin(sin a / sin b)) / tan 30°: at 35°, 1.21 on an upright wall, 1.53 on a face at 60° to level, 2.4
// at 45°. Pointing up is the best case: turned any other way, some walls are flatter, and a level one stays level.
//
// A Stretched remesh is even on the model squeezed along its direction, so its triangles come out longer up a face by
// how much less the squeeze shortens a step across it than a step up it: the full stretch on a wall along the
// direction, less as the face gets flatter. Exact for a stretch straight along an axis; a turned one is approximated.
//
// With Aligned rows (1.9.1) the cells do point up, and where the wall leans the rows are made taller, by taller() in
// mesh/aligned.ts, so the stretch a face has is the remesh's times that: on a cone leaning 27° in at 1.5× along Z,
// 1.34 × 1.40 = 1.88×, where it needs 1.46×. On cones leaning 0 to 55° in and out, the flattest tenth of the slanted
// cell walls an Aligned remesh builds starts at most 1.1° below what this predicts. A best case still: rows are made
// less tall where the profile curves tightly, where neighbouring rings differ in count a few walls lie level, and on
// steeply narrowing walls some slanted walls fall a degree or two short.
//
// When the rows follow the printable rule (1.10, Self-supporting on for Cells from this remesh), they are as tall as
// the rule needs for the walls to climb at the Least angle (plus RULE_MARGIN), up to MOST_RULE, and where that isn't
// enough their points come closer, by ruleAim(): the same functions the remesh lays them with. So a face steeper than
// the angle is green unless it needs more than 9 times even (a few degrees above the angle), and the stretch it has is
// what the angle plus the margin needs.
//
// With a spiral (1.11) the cells lean that far from upright, and one of each cell's two upper walls is the flatter for
// it: the stretch a face needs is the least at which every wall of the leaning lattice climbs at the angle there
// (spiralStretchFor, as the rows are laid). A face steeper than the angle can still be too flat for the lean: where
// even walls running straight along it, at the lean from upright, climb less steeply than the angle, no stretch is
// enough, and it shows red with the flat faces.
//
// With Twist (1.14, look only) the remesh is even on the model twisted and squeezed (mesh/twist.ts). Taken as
// Stretched's is, its cells point up there, and come back in level rows, as long and leaning as the twist makes them on
// each face (twistCell): the lean set on the widest wall, less on narrower ones, more toward a flat wall's ends, and on
// a face leaning from upright, the squeeze and the shear up it both less. That is a spiral lattice, so a face's need is
// spiralStretchFor's at its own lean, and what it has is its cells' length. Level rows aren't quite the best case once
// cells lean (turned a few degrees, a lattice's flattest wall climbs a few degrees more), and the remesh's cells are
// irregular, turned every way, so this is further from what it builds than Aligned rows' is.
import { MOST_RULE, type RowRule, ruleAim, ruleNeed, spiralStretchFor, taller } from '../mesh/aligned'
import { type Stretch, stretchDirection } from '../mesh/stretch'
import { twistCell, twistFactors } from '../mesh/twist'

// aligned: the remesh lays the model in Aligned rows (a stretch along Z, a round model); rule: the printable rule they
// follow (mesh/aligned.ts rowRuleOf), or none; spiral: their lean from upright, degrees (1.11), or none.
// twist: the Twist the remesh makes (1.14), its lean on the widest wall, degrees, and the line it turns about, with the
// widest wall's distance from it (mesh/twist.ts twistRadii); only with a stretch along Z, not Aligned rows.
export type ClimbTwist = { lean: number; cx: number; cy: number; widest: number }
export type Climb = { angle: number; stretch: Stretch | null; aligned?: boolean; rule?: RowRule | null; spiral?: number; twist?: ClimbTwist | null }
// The stretch is enough green; needs more from light amber (a little) to deep orange (twice or more what it has);
// flatter than the angle dark red; on the bed clay. They differ in grayscale too.
export const CLIMB_COLOURS = { covered: '#4caf72', little: '#f2c14e', lot: '#c25e00', flat: '#a3221a', bed: '#e4e0da' }
// Each face: 0 on the bed (it holds struts up), 1 the stretch is enough, 2 it needs more, 3 flatter than the angle (or,
// in spiral rows, than their lean lets walls climb at it).
// need: the stretch up the face cells pointing up need there; have: what they get; rows: with Aligned rows, how much
// taller its rows are made (have includes it), else null; closer: under the rule, how many times closer the rows'
// points come (have includes it too), else null.
export type ClimbFaces = { kind: Uint8Array; need: Float32Array; have: Float32Array; rows: Float32Array | null; closer: Float32Array | null; area: [number, number, number, number]; most: number }

// Faces lower than this above the model's lowest point, and facing within about 8° of straight down or up, are on the
// bed, mm.
const BED = 0.5
const TAN30 = Math.tan(Math.PI / 6)

export function needFor(angle: number, lean: number): number {
  const s = Math.sin((angle * Math.PI) / 180) / Math.sin((lean * Math.PI) / 180)
  return s >= 1 ? Infinity : Math.tan(Math.asin(s)) / TAN30
}

export function climbFaces(P: ArrayLike<number>, F: ArrayLike<number>, c: Climb): ClimbFaces {
  const nf = F.length / 3, kind = new Uint8Array(nf), need = new Float32Array(nf), have = new Float32Array(nf)
  const rows = c.aligned ? new Float32Array(nf).fill(1) : null, rule = c.aligned ? c.rule ?? null : null
  const closer = rule ? new Float32Array(nf).fill(1) : null
  // A spiral's searches, once for each lean of face to a hundredth of a degree: they cost a few hundred lattices each.
  const lean0 = c.aligned ? c.spiral ?? 0 : 0, spiralNeeds = new Map<number, number>(), ruleNeeds = new Map<number, ReturnType<typeof ruleNeed>>()
  const twist = !c.aligned && c.twist?.lean && c.twist.widest > 0 && c.stretch && c.stretch.ratio > 1 && c.stretch.axis === 'z' && ((c.stretch.angle % 180) + 180) % 180 === 0 ? c.twist : null
  const tf = twist ? twistFactors(c.stretch!.ratio, twist.lean) : null, twistNeeds = new Map<number, number>()
  const area: [number, number, number, number] = [0, 0, 0, 0]
  let z0 = Infinity
  for (let i = 2; i < P.length; i += 3) z0 = Math.min(z0, P[i])
  const d = c.stretch && c.stretch.ratio > 1 ? stretchDirection(c.stretch) : null, shrink = d ? 1 - 1 / c.stretch!.ratio : 0
  const k = d ? c.stretch!.ratio : 1
  // How long a unit step along x stays once squeezed.
  const squeezed = (x: number[]) => { const t = d ? (x[0] * d[0] + x[1] * d[1] + x[2] * d[2]) * shrink : 0; return d ? Math.hypot(x[0] - t * d[0], x[1] - t * d[1], x[2] - t * d[2]) : 1 }
  let most = 0
  for (let f = 0; f < nf; f++) {
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], e = 3 * F[3 * f + 2]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[e] - P[a], vy = P[e + 1] - P[a + 1], vz = P[e + 2] - P[a + 2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l2 = Math.hypot(nx, ny, nz)
    if (!(l2 > 0)) continue
    nx /= l2; ny /= l2; nz /= l2
    const ar = l2 / 2, lean = (Math.acos(Math.min(1, Math.abs(nz))) * 180) / Math.PI
    if (Math.abs(nz) > 0.99 && Math.max(P[a + 2], P[b + 2], P[e + 2]) <= z0 + BED) { kind[f] = 0; area[0] += ar; continue }
    let r = needFor(c.angle, lean)
    if (!Number.isFinite(r)) { need[f] = r; kind[f] = 3; area[3] += ar; continue }
    if (twist && tf) {
      // The face's cells, at its centre; the searches once for each lean of face and of cell to a tenth of a degree.
      const cell = twistCell(tf, twist.widest, (P[a] + P[b] + P[e]) / 3 - twist.cx, (P[a + 1] + P[b + 1] + P[e + 1]) / 3 - twist.cy, [nx, ny, nz])
      const lk = Math.round(lean * 10), ck = Math.round(Math.abs(cell.lean) * 10), key = lk * 10_000 + ck
      let w = twistNeeds.get(key)
      if (w === undefined) { w = spiralStretchFor(Math.sin((lk / 10) * (Math.PI / 180)), ck / 10, c.angle, Infinity) ?? Infinity; twistNeeds.set(key, w) }
      need[f] = w
      if (!Number.isFinite(w)) { kind[f] = 3; area[3] += ar; continue }
      have[f] = cell.ratio
      if (cell.ratio >= w - 1e-9) { kind[f] = 1; area[1] += ar } else { kind[f] = 2; area[2] += ar; most = Math.max(most, w) }
      continue
    }
    if (lean0) {
      const key = Math.round(lean * 100)
      let w = spiralNeeds.get(key)
      if (w === undefined) { w = spiralStretchFor(Math.sin((key / 100) * (Math.PI / 180)), lean0, c.angle, Infinity) ?? Infinity; spiralNeeds.set(key, w) }
      r = w
      if (!Number.isFinite(r)) { need[f] = r; kind[f] = 3; area[3] += ar; continue }
    }
    need[f] = r
    // Up the face, and level across it.
    let up = [-nz * nx, -nz * ny, 1 - nz * nz]
    const lu = Math.hypot(up[0], up[1], up[2]) || 1
    up = [up[0] / lu, up[1] / lu, up[2] / lu]
    const level = [ny * up[2] - nz * up[1], nz * up[0] - nx * up[2], nx * up[1] - ny * up[0]]
    // With Aligned rows: taller by how far the face leans from upright on the model as squeezed, as the remesh lays it.
    const sz = d ? up[2] - (up[0] * d[0] + up[1] * d[1] + up[2] * d[2]) * shrink * d[2] : up[2]
    let t = rows ? taller(Math.abs(sz) / squeezed(up)) : 1
    if (rule) {
      // Under the rule, as rowsOf lays them: rows taller up to MOST_RULE, then points closer. The stretch is along Z.
      let w: ReturnType<typeof ruleNeed>
      if (lean0) {
        const key = Math.round(Math.abs(up[2]) * 1e5)
        const known = ruleNeeds.get(key)
        w = known ?? ruleNeed(Math.sqrt(Math.max(0, 1 - (key / 1e5) ** 2)), key / 1e5, k, rule, lean0)
        if (!known) ruleNeeds.set(key, w)
      } else w = ruleNeed(Math.hypot(up[0], up[1]), up[2], k, rule)
      const q = Math.max(1, Math.min(w.need, MOST_RULE)), aim = ruleAim(q, w.need, w.reach)
      closer![f] = 1 / aim
      t = q / aim
      rows![f] = q
    } else if (rows) rows[f] = t
    const h = (squeezed(level) / squeezed(up)) * t
    have[f] = h
    // The most any face still short of it needs.
    if (h >= r - 1e-9) { kind[f] = 1; area[1] += ar } else { kind[f] = 2; area[2] += ar; most = Math.max(most, r) }
  }
  return { kind, need, have, rows, closer, area, most }
}
