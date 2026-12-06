// Self-supporting struts (1.7): no strut of a scaffold flatter than a set angle from level, so an FDM print of it needs
// no supports. A strut a printer lays near level has nothing under it: its first layers sag and curl, and the nozzle
// knocks them off (a Cells penholder failed so at 25.8 mm, its flat cell tops curled up). On a round strut the
// lowest face slopes as the strut does, so the strut's own angle is what counts.
//
// A Stretch can't fix it: stretching up multiplies a strut's slope, so a level wall stays level. Here, two moves:
// - A strut a little flatter than the angle has its ends eased apart, the lower one down the surface and the higher up,
//   until it climbs at the angle; its neighbours follow, by a fraction of a millimetre. The cells keep their look.
// - A strut much flatter becomes a pointed arch, as in a Gothic window: a point is added on it and raised up the surface
//   (or straight up, inside a model) until both halves climb at the angle. The cell above gets a pointed bottom, which
//   prints as its two halves do.
// Each arch's higher half is kept a joint's width long, so no piece is too short for its pipe.
//
// Left as they are: struts on the bed (it holds them up); struts along rims and sharp edges, which follow the model's
// own edges; and struts on a part of the surface flatter than the angle itself (a dome's top, a floor above the bed),
// where no direction on the surface climbs steeply enough.
import { PointGrid } from './grid'
import type { Net } from './nets'

export type SteepStats = {
  // flat: struts flatter than the angle before; eased: points moved to steepen the struts a little too flat; split:
  // struts made pointed arches; left: struts still flatter than the angle (on a surface flatter than it, or with no room
  // for an arch); kept: struts along rims and sharp edges flatter than the angle, kept as the model has them; least:
  // the flattest strut's angle after, degrees, not counting the bed, kept edges and bridges; angle: the least angle
  // asked for. bridges (1.10): struts left flat as bridges that pass the printable rule. rule (1.10): the curves as
  // MultiPipe is given them, sorted by the printable rule (see printability), and where the too-flat ones are: each
  // segment's two ends, x y z x y z, mm.
  flat: number; eased: number; split: number; left: number; kept: number; least: number; angle: number
  bridges?: number
  // checked (1.10): Self-supporting only checked the scaffold, no arches or easing (Arches and easing off).
  checked?: boolean
  rule?: { steep: number; bridge: number; bed: number; flat: number; flatEdge: number; lowest: number; at: number[]; unheld: number; long: number; climbs: number; longest: number }
}

export type SteepOptions = {
  // The least angle from level, degrees.
  angle: number
  // The surface's normal near a point, for struts that lie on a surface (Cells, Woven), or null for struts in space
  // (Inside), which rise straight up.
  normal: ((p: number[]) => number[] | null) | null
  // How far a point lies from the surface, mm. A moved point or an arch's top may stray from it no more than its strut
  // already does, and a tenth of how far it moved (the surface curving away from its tangent): so none passes a rim
  // between two of its points (one went 1.1 mm above a penholder's rim), or a sharp edge onto the next face.
  distance?: (p: number[]) => number
  // The nearest point on the surface. An arch's top is put there, so it is on the surface, never above a rim (a top
  // placed off a curved wall went up to 0.74 mm above a 120 mm penholder's rim at 45°).
  project?: (p: number[]) => number[]
  // How far a point lies from the nearest rim or sharp edge, and the least an arch's top may come to one, mm:
  // a top put on the surface could land on the rim's own line, between the rim's points, where the point grid doesn't
  // look, and the clean-up before MultiPipe would join it to the rim's traced points, pulling the rim off level. A top
  // nearer than minPiece but past edgeMin only touches the rim's pipe, which prints better than a flat strut.
  edgeGap?: (p: number[]) => number
  edgeMin?: number
  // Whether a segment runs along a rim or sharp edge, which stays as the model has it.
  kept: (A: number[], B: number[]) => boolean
  // The shortest piece an arch may leave, and the closest a moved point or an arch's top may come to another, mm: a
  // joint's radius, more than the gap within which points are joined before MultiPipe (tubes.ts, tidyNet).
  minPiece: number
  // Bridges (1.10): a strut flatter than the angle is left as it is if it can print as a bridge (see PrintRule): no
  // longer than span, its highest point no more than rise above its lowest, mm, between two points held from below. Null: none.
  bridge?: { span: number; rise: number } | null
}

// How far above the least angle the struts are made to climb, degrees, so they stay above it once smoothed.
const MARGIN = 0.5
// Two struts leaving a point closer than this are split into a Y before MultiPipe (tubes.ts, NARROW), which would
// undo an arch: an arch that leaves one so close to another strut is not made.
const FORK = (30 * Math.PI) / 180
// Struts on the bed: both ends within this of the scaffold's lowest point, mm.
const BED = 0.5
// Easing: the most a point moves, as a share of the struts' mean length, and how many rounds it takes.
const EASE_MOST = 0.3, EASE_ROUNDS = 80
// How far beyond its strut's own distance from the surface a point may stray, as a share of how far it moved, plus a
// hair, mm.
const STRAY = 0.1, STRAY_MM = 0.05

/** A strut's angle from level, degrees. */
// The slope from level of the segment between X and Y, degrees, and its length.
const rises = (X: number[], Y: number[]) => (Math.atan2(Math.abs(Y[2] - X[2]), Math.hypot(Y[0] - X[0], Y[1] - X[1])) * 180) / Math.PI
const dist = (X: number[], Y: number[]) => Math.hypot(Y[0] - X[0], Y[1] - X[1], Y[2] - X[2])

export const slopeOf = (net: Net, a: number, b: number) => {
  const dx = net.x[b] - net.x[a], dy = net.y[b] - net.y[a], dz = net.z[b] - net.z[a], l = Math.hypot(dx, dy, dz)
  return l > 0 ? (Math.asin(Math.min(1, Math.abs(dz) / l)) * 180) / Math.PI : 90
}

/** The scaffold's lowest level, where it stands on the bed. */
export const bedOf = (net: Net) => { let z = Infinity; for (const v of net.edges) z = Math.min(z, net.z[v]); return z }

/** Whether a segment is one the angle applies to: not on the bed, nor along a kept edge. */
export function counted(net: Net, a: number, b: number, z0: number, kept: (A: number[], B: number[]) => boolean) {
  return !(net.z[a] <= z0 + BED && net.z[b] <= z0 + BED) && !kept([net.x[a], net.y[a], net.z[a]], [net.x[b], net.y[b], net.z[b]])
}

/** The flattest strut the angle applies to, degrees (90 if none). */
export function leastSlope(net: Net, kept: (A: number[], B: number[]) => boolean): number {
  const z0 = bedOf(net)
  let least = 90
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; if (counted(net, a, b, z0, kept)) least = Math.min(least, slopeOf(net, a, b)) }
  return least
}

/** The points a print would start in mid-air: above the bed, with no path down to it that never climbs (a level run,
 * such as a rim, is held where a strut goes down from it). */
export function islands(net: Net): number[] {
  const z0 = bedOf(net), n = net.x.length, held = new Uint8Array(n), used = new Uint8Array(n), at: number[][] = Array.from({ length: n }, () => [])
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; used[a] = used[b] = 1; at[a].push(b); at[b].push(a) }
  const order = [...Array(n).keys()].filter(v => used[v]).sort((a, b) => net.z[a] - net.z[b])
  for (let changed = 1, pass = 0; changed && pass < 100; pass++) {
    changed = 0
    for (const v of order) if (!held[v] && (net.z[v] <= z0 + BED || at[v].some(w => held[w] && net.z[w] <= net.z[v] + 0.01))) { held[v] = 1; changed++ }
  }
  return order.filter(v => !held[v])
}

/** The way up a surface with normal n: straight up, less its part along n. Null where the surface lies level. */
export function upAlong(n: number[] | null): number[] | null {
  if (!n) return [0, 0, 1]
  const k = n[2], u = [-k * n[0], -k * n[1], 1 - k * n[2]], l = Math.hypot(u[0], u[1], u[2])
  return l < 1e-9 ? null : [u[0] / l, u[1] / l, u[2] / l]
}

/** The least t ≥ 0 for which A + t·u climbs with sine s or more; Infinity if it never does. */
function minRise(A: number[], u: number[], s: number): number {
  const az = A[2], aa = A[0] * A[0] + A[1] * A[1] + A[2] * A[2], au = A[0] * u[0] + A[1] * u[1] + A[2] * u[2]
  if (az >= 0 && az * az >= s * s * aa) return 0
  // (A_z + t·u_z)² = s²·|A + t·u|², taking the larger root, where the climb is upward.
  const qa = u[2] * u[2] - s * s, qb = 2 * (az * u[2] - s * s * au), qc = az * az - s * s * aa
  if (qa <= 0) return Infinity
  const disc = qb * qb - 4 * qa * qc
  return disc < 0 ? 0 : Math.max(0, (-qb + Math.sqrt(disc)) / (2 * qa))
}

/**
 * The top of the pointed arch over a strut from A, d long (d climbing, or level), on a surface with normal n (null: in
 * space, rising straight up), whose halves climb with sine s or more; null if the surface is flatter than that. The top
 * is A + x·d + t·u, u the way up the surface, where the two halves both just reach the angle, unless that leaves the
 * higher half shorter than minPiece: then the top moves back towards the middle and rises more (short: true).
 */
export function arch(A: number[], d: number[], n: number[] | null, s: number, minPiece: number): { top: number[]; short: boolean } | null {
  const u = upAlong(n)
  if (!u || !(u[2] > s + 1e-6)) return null
  const t1 = (x: number) => minRise([x * d[0], x * d[1], x * d[2]], u, s)
  const t2 = (x: number) => minRise([(x - 1) * d[0], (x - 1) * d[1], (x - 1) * d[2]], u, s)
  // The lower half's rise grows with x and the higher half's shrinks: they meet at the top.
  let lo = 0.5, hi = 1
  if (t1(lo) >= t2(lo)) hi = lo
  for (let k = 0; k < 40 && hi - lo > 1e-9; k++) { const m = (lo + hi) / 2; if (t1(m) < t2(m)) lo = m; else hi = m }
  let x = hi
  const higher = (x: number) => { const t = Math.max(t1(x), t2(x)); return Math.hypot((x - 1) * d[0] + t * u[0], (x - 1) * d[1] + t * u[1], (x - 1) * d[2] + t * u[2]) }
  const short = higher(x) < minPiece
  if (short) {
    // The higher half shortens as x grows: the largest x that leaves it minPiece, or the middle.
    let a = 0.5, b = x
    if (higher(a) < minPiece) b = a
    for (let k = 0; k < 40 && b - a > 1e-9; k++) { const m = (a + b) / 2; if (higher(m) >= minPiece) a = m; else b = m }
    x = a
  }
  const t = Math.max(t1(x), t2(x))
  return { top: [A[0] + x * d[0] + t * u[0], A[1] + x * d[1] + t * u[1], A[2] + x * d[2] + t * u[2]], short }
}

/** The net with every strut flatter than the angle steepened, where the surface allows: eased if a little too flat,
 * else made a pointed arch; with bridges (1.10), a strut that can print as a bridge is left as it is. The struts short
 * and low enough are left first; any of them whose ends the steepened net doesn't hold from below is steepened after
 * all, until none is (a few rounds: steepening one can take another's hold). */
/** Self-supporting checked only (1.10): the struts flatter than the angle counted, nothing changed. The build sorts the
 * curves MultiPipe gets under the printable rule after (build.ts), for bridges and what stays too flat. */
export function checkOnly(net: Net, angle: number, kept: (A: number[], B: number[]) => boolean): SteepStats {
  const z0 = bedOf(net), E = net.edges, P = (v: number) => [net.x[v], net.y[v], net.z[v]]
  const stats: SteepStats = { flat: 0, eased: 0, split: 0, left: 0, kept: 0, least: 90, angle }
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e], b = E[e + 1], s = slopeOf(net, a, b)
    if (net.z[a] <= z0 + BED && net.z[b] <= z0 + BED) continue
    if (kept(P(a), P(b))) { if (s < angle) stats.kept++; continue }
    if (s < angle) stats.flat++
    stats.least = Math.min(stats.least, s)
  }
  stats.left = stats.flat
  stats.checked = true
  return stats
}

export function steepen(net: Net, o: SteepOptions): { net: Net; stats: SteepStats } {
  if (!o.bridge) return steepenOnce(net, o, null)
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`), z0 = bedOf(net), E = net.edges
  const P = (n: Net, v: number) => [n.x[v], n.y[v], n.z[v]]
  const rule = { angle: o.angle, bridge: o.bridge }
  // Short and low enough: flat struts the angle applies to.
  const may = new Set<string>()
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e], b = E[e + 1]
    if (!counted(net, a, b, z0, o.kept) || slopeOf(net, a, b) >= o.angle) continue
    if (dist(P(net, a), P(net, b)) <= o.bridge.span + 1e-9 && Math.abs(net.z[b] - net.z[a]) <= o.bridge.rise + 1e-9) may.add(key(a, b))
  }
  const first = steepenOnce(net, o, may)
  let out = first.net, stats = first.stats
  // The points eased so far (arch tops a round adds included), so a later round neither moves them again nor counts them
  // twice.
  const eased = new Set<number>()
  const mark = (from: Net, to: Net) => { for (let v = 0; v < from.x.length; v++) if (from.x[v] !== to.x[v] || from.y[v] !== to.y[v] || from.z[v] !== to.z[v]) eased.add(v) }
  mark(net, out)
  for (let round = 0; round < 4 && may.size; round++) {
    const p = printability(out, rule, o.kept), failed: string[] = []
    for (let e = 0; e < out.edges.length; e += 2) { const k = key(out.edges[e], out.edges[e + 1]); if (p.kind[e / 2] === SEG.flat && may.has(k)) failed.push(k) }
    if (!failed.length) break
    for (const k of failed) may.delete(k)
    // Points keep their numbers from round to round (new ones are added at the end), so the keys still hold.
    const frozen = new Uint8Array(out.x.length)
    for (const v of eased) frozen[v] = 1
    const again = steepenOnce(out, o, may, frozen)
    mark(out, again.net)
    out = again.net
    stats = { ...again.stats, flat: first.stats.flat, kept: first.stats.kept, split: stats.split + again.stats.split, eased: eased.size }
  }
  const p = printability(out, rule, o.kept)
  let bridges = 0
  for (let e = 0; e < out.edges.length; e += 2) if (p.kind[e / 2] === SEG.bridge && counted(out, out.edges[e], out.edges[e + 1], z0, o.kept)) bridges++
  // The flattest strut not a bridge, and the struts still too flat: bridges that passed aren't either.
  let least = 90, left = 0
  for (let e = 0; e < out.edges.length; e += 2) {
    const a = out.edges[e], b = out.edges[e + 1]
    if (!counted(out, a, b, z0, o.kept) || p.kind[e / 2] === SEG.bridge) continue
    least = Math.min(least, slopeOf(out, a, b))
    if (slopeOf(out, a, b) < o.angle) left++
  }
  return { net: out, stats: { ...stats, least, left, bridges } }
}

// One round of steepen: skip holds the struts (by their points, "a,b" with a < b) left flat as bridges; eased, the
// points an earlier round eased, which stay where they are (each point moves at most EASE_MOST of a strut in all).
function steepenOnce(net: Net, o: SteepOptions, skip: Set<string> | null, eased: Uint8Array | null = null): { net: Net; stats: SteepStats } {
  const out: Net = { x: net.x.slice(), y: net.y.slice(), z: net.z.slice(), edges: [], sys: net.sys.slice(), ...(net.ring ? { ring: net.ring.slice() } : {}) }
  const z0 = bedOf(net), n = net.x.length, E = net.edges
  const target = ((o.angle + MARGIN) * Math.PI) / 180, s = Math.sin(target), tanT = Math.tan(target)
  const P = (v: number) => [out.x[v], out.y[v], out.z[v]]
  const stats: SteepStats = { flat: 0, eased: 0, split: 0, left: 0, kept: 0, least: 90, angle: o.angle }
  // Each segment: counted (the angle applies), and each point pinned: on the bed or on a kept edge, where the model
  // has it.
  const segs = E.length / 2, use = new Uint8Array(segs), pinned = new Uint8Array(n), bed = new Uint8Array(n)
  let mean = 0, nCounted = 0
  for (let e = 0; e < segs; e++) {
    const a = E[2 * e], b = E[2 * e + 1]
    const onBed = net.z[a] <= z0 + BED && net.z[b] <= z0 + BED, kept = !onBed && o.kept(P(a), P(b))
    if (net.z[a] <= z0 + BED) pinned[a] = bed[a] = 1
    if (net.z[b] <= z0 + BED) pinned[b] = bed[b] = 1
    if (kept) { pinned[a] = pinned[b] = 1; if (slopeOf(net, a, b) < o.angle) stats.kept++ }
    if (!onBed && !kept) {
      nCounted++; mean += Math.hypot(net.x[b] - net.x[a], net.y[b] - net.y[a], net.z[b] - net.z[a])
      if (slopeOf(net, a, b) < o.angle) stats.flat++
      // A bridge, left as it is: not eased, nor made an arch.
      use[e] = skip && skip.has(a < b ? `${a},${b}` : `${b},${a}`) ? 0 : 1
    }
  }
  mean /= Math.max(1, nCounted)
  if (eased) for (let v = 0; v < Math.min(n, eased.length); v++) if (eased[v]) pinned[v] = 1
  // Points used by the net, and a grid of them, for keeping moved points and arch tops clear of the rest: a point that
  // comes within minPiece of another is joined to it before MultiPipe (tubes.ts, tidyNet), which pulled a rim off the
  // model's edge, flat.
  const used = new Uint8Array(n), at: number[][] = Array.from({ length: n }, () => [])
  for (const v of E) used[v] = 1
  for (let e = 0; e < segs; e++) { at[E[2 * e]].push(E[2 * e + 1]); at[E[2 * e + 1]].push(E[2 * e]) }
  // Held: a point above the bed needs a strut going down from it, or the print starts it in mid-air. No move or arch
  // may take a point's last one, unless the point is on the bed. A point on a rim or sharp edge counts too: its own
  // edge stays, but if every strut down from a rim were made an arch, the rim would start in mid-air.
  const lower = (v: number, z = out.z[v], skip = -1) => { let k = 0; for (const w of at[v]) if (w !== skip && out.z[w] < z - 1e-6) k++; return k }
  const holds = (v: number, z: number) => {
    if (!bed[v] && lower(v) > 0 && lower(v, z) === 0) return false
    // Each neighbour above v that had v as its only way down keeps it: v stays below it.
    for (const w of at[v]) if (!bed[w] && out.z[v] < out.z[w] - 1e-6 && z >= out.z[w] - 1e-6 && lower(w) === 1) return false
    return true
  }
  const gridOf = () => { const g = new PointGrid(Math.max(1e-6, o.minPiece)); for (let v = 0; v < out.x.length; v++) if (v >= n || used[v]) g.add(v, out.x[v], out.y[v], out.z[v]); return g }
  // Whether a point v (or a new one, v = -1) at X comes within minPiece of another point, closer than it is now.
  const crowds = (g: PointGrid, v: number, X: number[], skip: (w: number) => boolean = () => false) => {
    let bad = false
    g.near(X[0], X[1], X[2], o.minPiece, out.x, out.y, out.z, (w, d2) => {
      if (w === v || skip(w)) return
      if (v < 0 || d2 < (out.x[v] - out.x[w]) ** 2 + (out.y[v] - out.y[w]) ** 2 + (out.z[v] - out.z[w]) ** 2) { bad = true; return true }
    })
    return bad
  }
  // Whether a new point at X (an arch's top) comes within edgeMin of a rim or sharp edge.
  const edgeMin = o.edgeMin ?? o.minPiece
  const nearsEdge = (X: number[]) => !!o.edgeGap && o.edgeGap(X) < edgeMin
  // Whether a point moved from `from` to X stays on the surface.
  const stays = (from: number[], X: number[]) => !o.distance || o.distance(X) <= o.distance(from) + STRAY * Math.hypot(X[0] - from[0], X[1] - from[1], X[2] - from[2]) + STRAY_MM
  const ordered = (e: number) => { const a = E[2 * e], b = E[2 * e + 1]; return out.z[a] <= out.z[b] ? [a, b] : [b, a] }
  const archOf = (e: number) => {
    const [p, q] = ordered(e), A = P(p), B = P(q)
    const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2]
    // Halves of at least 1.1 joint radii, so putting the top on the surface can't shorten one under the radius.
    return arch(A, [B[0] - A[0], B[1] - A[1], B[2] - A[2]], o.normal ? o.normal(mid) : null, s, 1.1 * o.minPiece)
  }
  // Easing, for the struts too little flat for a full arch (its higher half would be shorter than a joint): each
  // round, every such strut asks its ends to part along the way up the surface, the lower down and the higher up, by
  // what it lacks, shared between the ends that may move; each point moves by the mean of what it is asked, never
  // farther than EASE_MOST of a strut from where it began.
  const easy = new Uint8Array(segs), moved = new Uint8Array(n)
  for (let e = 0; e < segs; e++) {
    if (!use[e] || slopeOf(out, E[2 * e], E[2 * e + 1]) >= o.angle) continue
    const [p, q] = ordered(e), lack = tanT * Math.hypot(out.x[q] - out.x[p], out.y[q] - out.y[p]) - (out.z[q] - out.z[p]), a = archOf(e)
    easy[e] = lack <= EASE_MOST * mean || !a || a.short ? 1 : 0
  }
  if (easy.some(x => x)) {
    const up = new Array<number[] | null>(n).fill(null)
    for (let v = 0; v < n; v++) if (!pinned[v]) up[v] = upAlong(o.normal ? o.normal(P(v)) : null)
    const start = Float64Array.from({ length: 3 * n }, (_, i) => (i % 3 === 0 ? net.x[i / 3] : i % 3 === 1 ? net.y[(i - 1) / 3] : net.z[(i - 2) / 3]))
    // stuck: a point that couldn't move as asked last round (at its limit, or into another's room); its struts' other
    // ends take all of what they lack.
    const most = EASE_MOST * mean, stuck = new Uint8Array(n)
    const sum = new Float64Array(3 * n), cnt = new Int32Array(n)
    for (let round = 0; round < EASE_ROUNDS; round++) {
      sum.fill(0); cnt.fill(0)
      let asked = 0
      for (let e = 0; e < segs; e++) {
        // Every counted strut that isn't to be an arch: the eased ones, and any their points' moves leave too flat.
        if (!use[e]) continue
        const [p, q] = ordered(e)
        const dz = out.z[q] - out.z[p], h = Math.hypot(out.x[q] - out.x[p], out.y[q] - out.y[p]), lack = tanT * h - dz
        if (lack <= 1e-9 || (!easy[e] && dz < 0.5 * tanT * h)) continue
        const can = (v: number) => !!up[v] && up[v]![2] >= 0.2 && !stuck[v]
        const free = (can(p) ? 1 : 0) + (can(q) ? 1 : 0)
        if (!free) continue
        asked++
        for (const [v, sign] of [[q, 1], [p, -1]] as const) {
          const u = up[v]
          if (!u || !can(v)) continue
          const k = (sign * lack) / free / u[2]
          sum[3 * v] += k * u[0]; sum[3 * v + 1] += k * u[1]; sum[3 * v + 2] += k * u[2]; cnt[v]++
        }
      }
      if (!asked) break
      const g = gridOf()
      stuck.fill(0)
      for (let v = 0; v < n; v++) {
        if (!cnt[v]) continue
        let x = out.x[v] + sum[3 * v] / cnt[v], y = out.y[v] + sum[3 * v + 1] / cnt[v], z = out.z[v] + sum[3 * v + 2] / cnt[v]
        const dx = x - start[3 * v], dy = y - start[3 * v + 1], dz = z - start[3 * v + 2], l = Math.hypot(dx, dy, dz)
        if (l > most) { const f = most / l; x = start[3 * v] + dx * f; y = start[3 * v + 1] + dy * f; z = start[3 * v + 2] + dz * f; stuck[v] = 1 }
        // Not below the bed, nor into another point's room.
        if (z < z0 + BED + 1e-6) { z = z0 + BED + 1e-6; stuck[v] = 1 }
        if (crowds(g, v, [x, y, z]) || !holds(v, z) || !stays([start[3 * v], start[3 * v + 1], start[3 * v + 2]], [x, y, z])) { stuck[v] = 1; continue }
        out.x[v] = x; out.y[v] = y; out.z[v] = z; moved[v] = 1
        // Found from its new place by the points that move after it this round (the grid finds a point by the cell it
        // was entered in; its old entry still measures from where it is now).
        g.add(v, x, y, z)
      }
    }
  }
  // Arches, for every counted strut still flatter than the angle. The higher end's way down to the lower end becomes a
  // climb to the top, so it must have another (down counts each point's ways down as arches are made).
  const down = Int32Array.from({ length: n }, (_, v) => lower(v))
  const g = gridOf()
  // An arch's top put on the surface, then raised along it by what the flatter half lacks, and put on it again, until
  // both halves climb at the angle: the surface's normal leans, so putting the top on it can lower it (to 33° on
  // Vpenholder_2). A top that would have to rise past a rim stays at the rim, too flat, and the arch is left.
  const want = Math.tan(((o.angle + MARGIN) * Math.PI) / 180)
  const settle = (A: number[], B: number[], top0: number[]) => {
    if (!o.project) return top0
    let top = o.project(top0)
    for (let k = 0; k < 8; k++) {
      const lack = Math.max(...[A, B].map(X => want * Math.hypot(top[0] - X[0], top[1] - X[1]) - (top[2] - X[2])))
      const u = upAlong(o.normal ? o.normal(top) : null)
      if (lack <= 1e-9 || !u || u[2] < 0.2) break
      const f = lack / u[2]
      top = o.project([top[0] + u[0] * f, top[1] + u[1] * f, top[2] + u[2] * f])
    }
    return top
  }
  const leftOver: number[] = []
  for (let e = 0; e < segs; e++) {
    const a0 = E[2 * e], b0 = E[2 * e + 1]
    if (!use[e] || slopeOf(out, a0, b0) >= o.angle) { out.edges.push(a0, b0); continue }
    const [p, q] = ordered(e), a = archOf(e)
    const higher = out.z[q] > out.z[p] + 1e-6
    const A = P(p), B = P(q)
    // The top is put on the surface, then both halves are checked again: each must climb at the angle and be at least
    // a joint's radius long, or the clean-up before MultiPipe would join the top to the end, flat again.
    const raw = a && stays([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], a.top) ? a.top : null
    const top = raw && settle(A, B, raw)
    const ok = top && rises(A, top) >= o.angle && rises(B, top) >= o.angle && dist(A, top) >= o.minPiece && dist(B, top) >= o.minPiece
      && forkClear(top, p, q, at, P) && forkClear(top, q, p, at, P) && !crowds(g, -1, top, w => w === p || w === q) && !nearsEdge(top)
      && (bed[q] || !higher || down[q] >= 2)
    if (!ok) { leftOver.push(a0, b0); out.edges.push(a0, b0); continue }
    const m = out.x.length
    out.x.push(top[0]); out.y.push(top[1]); out.z.push(top[2]); out.sys.push(net.sys[p]); out.ring?.push(0)
    g.add(m, top[0], top[1], top[2])
    if (higher) down[q]--
    out.edges.push(p, m, m, q)
    // The ends now meet the top, so a later arch at either end is checked against it (forkClear).
    at.push([p, q]); at[p][at[p].indexOf(q)] = m; at[q][at[q].indexOf(p)] = m
    stats.split++
  }
  // A strut left a little flat, its arch refused (no room, or a top that would touch a rim's or sharp edge's pipe),
  // gets one more try: its higher end moved up the surface, or its lower end down, by all it lacks, if the move passes
  // easing's guards and leaves no other strut at that end flatter than the angle. (One strut of Vpenholder_2 was left
  // at 34.99°, its arch's top 0.4 mm from the waist crease.)
  for (let i = 0; i < leftOver.length; i += 2) {
    const a0 = leftOver[i], b0 = leftOver[i + 1]
    if (slopeOf(out, a0, b0) >= o.angle) continue
    const [p, q] = out.z[a0] <= out.z[b0] ? [a0, b0] : [b0, a0]
    const lack = tanT * Math.hypot(out.x[q] - out.x[p], out.y[q] - out.y[p]) - (out.z[q] - out.z[p])
    if (lack > EASE_MOST * mean) continue
    for (const [v, w, sign] of [[q, p, 1], [p, q, -1]] as const) {
      const u = pinned[v] ? null : upAlong(o.normal ? o.normal(P(v)) : null)
      if (!u || u[2] < 0.2) continue
      const k = (sign * lack) / u[2], X = [out.x[v] + k * u[0], out.y[v] + k * u[1], out.z[v] + k * u[2]]
      if (X[2] < z0 + BED + 1e-6 || rises(X, P(w)) < o.angle || crowds(g, v, X) || !holds(v, X[2]) || !stays(P(v), X)) continue
      if (at[v].some(j => j !== w && rises(X, P(j)) < Math.min(o.angle, rises(P(v), P(j))) - 1e-9)) continue
      out.x[v] = X[0]; out.y[v] = X[1]; out.z[v] = X[2]; moved[v] = 1
      g.add(v, X[0], X[1], X[2])
      break
    }
  }
  for (let i = 0; i < leftOver.length; i += 2) if (slopeOf(out, leftOver[i], leftOver[i + 1]) < o.angle) stats.left++
  stats.eased = moved.reduce((t, m) => t + m, 0)
  stats.least = leastSlope(out, o.kept)
  return { net: out, stats }
}

// The printable rule (1.10), measured on an A1 mini (0.12 mm layers, PLA, 3 mm struts, 7.5 mm rungs): a strut prints
// clean if it climbs at the angle or more (each layer overhangs the last a little), or as a bridge, flat enough that
// most layers span from one held joint to the other. Between the two, each layer hangs out past the last with nothing
// at its far end, and curls: the coupon's rungs curled or failed at 25 to 35° (one of two clean at 25°), and short
// joint branches at 34 and 36°; rungs were clean at 0 to 20° and at 40°. span: the longest bridge, mm; rise: the most a
// bridge's highest point may sit above its lowest, mm (0.65 of the strut's thickness; only 7.5 mm runs were tested).
export type PrintRule = { angle: number; bridge: { span: number; rise: number } | null }
// Each segment as the rule sees it: on the bed; climbing at the angle; part of a bridge; too flat (along a rim or sharp
// edge, kept as the model has it, or elsewhere).
export const SEG = { bed: 0, steep: 1, bridge: 2, flatEdge: 3, flat: 4 } as const
export type Printability = {
  kind: Uint8Array
  // Each point held from below: on the bed, or with a segment climbing at the angle down to a held point.
  held: Uint8Array
  counts: { bed: number; steep: number; bridge: number; flatEdge: number; flat: number }
  // The flattest segment the angle applies to that isn't a bridge, degrees (90 if none).
  least: number
  // The runs of too-flat segments that aren't bridges, and why: an end not held from below, too long (held at both ends
  // but longer than the span), or climbing too much (highest point over lowest); their lengths, mm.
  failed: { unheld: number; long: number; climbs: number; longest: number }
}

/** Each segment of a net under the printable rule. A bridge is a run of segments flatter than the angle, through points
 * no other segment meets (a rim's traced points), between two held points; its length (along the run) at most the
 * span, and its highest point at most the rise above its lowest. */
export function printability(net: Net, rule: PrintRule, kept: (A: number[], B: number[]) => boolean): Printability {
  const E = net.edges, segs = E.length / 2, n = net.x.length, z0 = bedOf(net)
  const kind = new Uint8Array(segs), held = new Uint8Array(n), at: number[][] = Array.from({ length: n }, () => [])
  for (let e = 0; e < segs; e++) { at[E[2 * e]].push(e); at[E[2 * e + 1]].push(e) }
  const other = (e: number, v: number) => (E[2 * e] === v ? E[2 * e + 1] : E[2 * e])
  const P = (v: number) => [net.x[v], net.y[v], net.z[v]]
  const steep = new Uint8Array(segs)
  for (let e = 0; e < segs; e++) {
    const a = E[2 * e], b = E[2 * e + 1]
    if (net.z[a] <= z0 + BED && net.z[b] <= z0 + BED) kind[e] = SEG.bed
    else if (slopeOf(net, a, b) >= rule.angle - 1e-9) { kind[e] = SEG.steep; steep[e] = 1 }
    else kind[e] = kept(P(a), P(b)) ? SEG.flatEdge : SEG.flat
  }
  // Held, from the bed up.
  const order = [...Array(n).keys()].filter(v => at[v].length).sort((a, b) => net.z[a] - net.z[b])
  for (let changed = 1, pass = 0; changed && pass < 100; pass++) {
    changed = 0
    for (const v of order) if (!held[v] && (net.z[v] <= z0 + BED || at[v].some(e => steep[e] && held[other(e, v)] && net.z[other(e, v)] < net.z[v]))) { held[v] = 1; changed++ }
  }
  // Bridges: each run of too-flat segments, followed through unheld points that only it passes.
  const failed = { unheld: 0, long: 0, climbs: 0, longest: 0 }
  if (rule.bridge) {
    const done = new Uint8Array(segs)
    const flat = (e: number) => kind[e] === SEG.flat || kind[e] === SEG.flatEdge
    const through = (v: number) => !held[v] && at[v].length === 2 && at[v].every(flat)
    for (let e0 = 0; e0 < segs; e0++) {
      if (done[e0] || !flat(e0)) continue
      const run = [e0], ends: number[] = []
      done[e0] = 1
      for (const start of [E[2 * e0], E[2 * e0 + 1]]) {
        let v = start, e = e0
        for (let guard = 0; through(v) && guard < segs; guard++) {
          const next = at[v][0] === e ? at[v][1] : at[v][0]
          if (done[next]) break
          done[next] = 1; run.push(next); e = next; v = other(next, v)
        }
        ends.push(v)
      }
      let length = 0, lo = Infinity, hi = -Infinity
      for (const r of run) { const a = E[2 * r], b = E[2 * r + 1]; length += dist(P(a), P(b)); lo = Math.min(lo, net.z[a], net.z[b]); hi = Math.max(hi, net.z[a], net.z[b]) }
      const both = ends.every(v => held[v]) && ends[0] !== ends[1]
      if (both && length <= rule.bridge.span + 1e-9 && hi - lo <= rule.bridge.rise + 1e-9) { for (const r of run) kind[r] = SEG.bridge; continue }
      if (!both) failed.unheld++
      else if (length > rule.bridge.span + 1e-9) { failed.long++; failed.longest = Math.max(failed.longest, length) }
      else failed.climbs++
    }
  }
  const counts = { bed: 0, steep: 0, bridge: 0, flatEdge: 0, flat: 0 }
  let least = 90
  for (let e = 0; e < segs; e++) {
    const k = kind[e]
    if (k === SEG.bed) counts.bed++; else if (k === SEG.steep) counts.steep++; else if (k === SEG.bridge) counts.bridge++; else if (k === SEG.flatEdge) counts.flatEdge++; else counts.flat++
    if (k !== SEG.bed && k !== SEG.bridge) least = Math.min(least, slopeOf(net, E[2 * e], E[2 * e + 1]))
  }
  return { kind, held, counts, least, failed }
}

// Whether the half from point v to the top leaves v at FORK or more from each of v's other segments (not the one to w,
// which the arch replaces).
function forkClear(top: number[], v: number, w: number, at: number[][], P: (v: number) => number[]) {
  const o = P(v), a = [top[0] - o[0], top[1] - o[1], top[2] - o[2]], la = Math.hypot(a[0], a[1], a[2]) || 1
  for (const j of at[v]) {
    if (j === w) continue
    const q = P(j), b = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], lb = Math.hypot(b[0], b[1], b[2]) || 1
    if (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb)))) < FORK) return false
  }
  return true
}
