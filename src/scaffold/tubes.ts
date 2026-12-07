// Pipes round a scaffold's curves, with MultiPipe's sizes: a radius at the nodes (three segments or more meet), another
// along the struts between them and another at open ends, eased from each end's size to the strut's within twice the
// larger of the two, or a third of the strut, if shorter. Each system is built as its own SubD net, the way Rhino's
// MultiPipe builds one: an all-quad net round the curves, smoothed by Catmull–Clark into a closed mesh for STL and OBJ,
// or written as NURBS solids for STEP. No voxel tubes.
// MultiPipe itself is hippo-pipe's (worked out by running Rhino's, not Rhino's code), the engine Vessel Studio 3D uses
// too, from its repository as a git submodule (vendor/hippo-pipe) pinned to a release; an update there comes here when
// the pin is moved: `git -C vendor/hippo-pipe checkout <tag>`, then the tests, then commit the new pin.
import { multiPipeCage, polySubdivide, rhinoCurves, rhinoOptions, rhinoPipe, RHINO_PIPE, skinNet, stepFile, type CapType, type PolyNet, type QuadNet, type RhinoPipe, type StepStats } from '../../vendor/hippo-pipe/src'
import type { Net } from './nets'
import { plateCage, type PlateCage, type PlateSpec } from './plate'

// ring: the rim rings' radius (Woven, 1.6), or the joints' when absent.
export type PipeSizes = { node: number; strut: number; end: number; ring?: number }
// How the pipes are built: Forks: Rhino (MultiPipe) with its settings and cap.
export type PipeOptions = { cap: CapType; forks: 'rhino'; rhino: RhinoPipe }
export type TubePart = { name: string; positions: Float32Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> }
// Forks: Rhino: the whole net built as Rhino's MultiPipe (the Grasshopper component) builds it, with its own settings,
// each point's size its own radius (Node, Strut and End size) and the curves as they are, not splined: cell walls and
// struts stay straight. Round caps at open ends.
// The fields the scaffold relies on are set here, so a change to the engine's own defaults doesn't change scaffolds.
export const PIPE: PipeOptions = { cap: 'round', forks: 'rhino', rhino: { ...RHINO_PIPE, sizes: 'veins', curves: 'grown', endOffset: 1, kink: 0.6, segment: 0, strutSize: 1, cubeFit: 0 } }
// Smooth meshes stay under this many triangles: each subdivision makes four quads of one, and a quad is two triangles.
export const MOST_TRIANGLES = 6_000_000
export const PART_NAMES = ['Triangles', 'Cells']

/** Each point's radius, mm. */
export function netRadii(net: Net, s: PipeSizes): Float64Array {
  const n = net.x.length
  const next: number[][] = Array.from({ length: n }, () => [])
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; if (a !== b) { next[a].push(b); next[b].push(a) } }
  const r = new Float64Array(n).fill(s.strut)
  const anchor = (v: number) => next[v].length !== 2
  for (let v = 0; v < n; v++) if (next[v].length >= 3) r[v] = s.node; else if (next[v].length === 1) r[v] = s.end
  const dist = (a: number, b: number) => Math.hypot(net.x[a] - net.x[b], net.y[a] - net.y[b], net.z[a] - net.z[b])
  const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }
  const seen = new Set<number>()
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a)
  for (let a = 0; a < n; a++) {
    if (!anchor(a)) continue
    for (const first of next[a]) {
      if (seen.has(key(a, first))) continue
      const run = [a], at = [0]
      for (let p = a, q = first; ;) {
        seen.add(key(p, q)); run.push(q); at.push(at[at.length - 1] + dist(p, q))
        if (anchor(q)) break
        const o = next[q][0] === p ? next[q][1] : next[q][0]
        if (seen.has(key(q, o))) break
        p = q; q = o
      }
      const L = at[at.length - 1], ra = r[a], rb = r[run[run.length - 1]]
      const ta = Math.min(2 * Math.max(ra, s.strut), L / 3), tb = Math.min(2 * Math.max(rb, s.strut), L / 3)
      for (let i = 1; i + 1 < run.length; i++) r[run[i]] = s.strut + (ra - s.strut) * (1 - ease(at[i] / ta)) + (rb - s.strut) * (1 - ease((L - at[i]) / tb))
    }
  }
  // A rim ring is one thickness all round.
  if (net.ring) for (let v = 0; v < n; v++) if (net.ring[v]) r[v] = s.ring ?? s.node
  return r
}

/** The network with points closer than their pipes are wide joined into one, at their middle, within each system, and
 * the segments they shared or left empty dropped. Two struts that leave a node side by side end a fraction of a mm
 * apart where the edge clearance cuts them, and MultiPipe builds a long spike out of such a pair. */
export function tidyNet(net: Net, s: PipeSizes): { net: Net; joined: number } {
  const n = net.x.length, gap = Math.min(s.node, s.strut, s.end)
  const up = Int32Array.from({ length: n }, (_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  const cell = Math.max(1e-9, gap), grid = new Map<string, number[]>()
  const key = (i: number, j: number, k: number) => `${i},${j},${k}`
  let joined = 0
  for (let v = 0; v < n; v++) {
    const i = Math.floor(net.x[v] / cell), j = Math.floor(net.y[v] / cell), k = Math.floor(net.z[v] / cell)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const w of grid.get(key(i + a, j + b, k + c)) ?? []) {
      if (net.sys[w] !== net.sys[v] || Math.hypot(net.x[v] - net.x[w], net.y[v] - net.y[w], net.z[v] - net.z[w]) >= gap) continue
      const rv = find(v), rw = find(w)
      if (rv !== rw) { up[Math.max(rv, rw)] = Math.min(rv, rw); joined++ }
    }
    const kk = key(i, j, k), list = grid.get(kk)
    if (list) list.push(v); else grid.set(kk, [v])
  }
  // An open end closer to another point than two pipes are wide joins it: the two pipes would run into each other, and
  // MultiPipe's net bulges out round them. (Not to its own neighbour: that is its strut.)
  const deg = new Int32Array(n), nb = new Int32Array(n).fill(-1), dropped = new Set<number>()
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; deg[a]++; deg[b]++; nb[a] = b; nb[b] = a }
  const reach = 2 * Math.max(s.node, s.strut, s.end), wide = Math.max(1, Math.ceil(reach / cell))
  for (let v = 0; v < n; v++) {
    if (deg[v] !== 1) continue
    const i = Math.floor(net.x[v] / cell), j = Math.floor(net.y[v] / cell), k = Math.floor(net.z[v] / cell)
    let best = reach, to = -1
    for (let a = -wide; a <= wide; a++) for (let b = -wide; b <= wide; b++) for (let c = -wide; c <= wide; c++) for (const w of grid.get(key(i + a, j + b, k + c)) ?? []) {
      if (w === v || w === nb[v] || net.sys[w] !== net.sys[v] || find(w) === find(v) || find(w) === find(nb[v])) continue
      const d = Math.hypot(net.x[v] - net.x[w], net.y[v] - net.y[w], net.z[v] - net.z[w])
      if (d < best) { best = d; to = w }
    }
    if (to < 0) continue
    // Two ends that meet folded back, sharper than HAIRPIN, would make a hairpin MultiPipe can't bend round: the
    // shorter stub goes instead.
    if (deg[to] === 1 && nb[to] >= 0) {
      const ux = net.x[nb[v]] - net.x[v], uy = net.y[nb[v]] - net.y[v], uz = net.z[nb[v]] - net.z[v]
      const wx = net.x[nb[to]] - net.x[to], wy = net.y[nb[to]] - net.y[to], wz = net.z[nb[to]] - net.z[to]
      const lu = Math.hypot(ux, uy, uz), lw = Math.hypot(wx, wy, wz)
      if (Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy + uz * wz) / (lu * lw || 1)))) < HAIRPIN) {
        dropped.add(lu <= lw ? v : to); joined++
        continue
      }
    }
    const rv = find(v), rw = find(to); up[Math.max(rv, rw)] = Math.min(rv, rw); joined++
  }
  if (!joined) return { net, joined }
  const sx = new Float64Array(n), sy = new Float64Array(n), sz = new Float64Array(n), cnt = new Int32Array(n)
  for (let v = 0; v < n; v++) { const r = find(v); sx[r] += net.x[v]; sy[r] += net.y[v]; sz[r] += net.z[v]; cnt[r]++ }
  const ringOf = new Uint8Array(n)
  if (net.ring) for (let v = 0; v < n; v++) if (net.ring[v]) ringOf[find(v)] = 1
  const id = new Int32Array(n).fill(-1), out: Net = { x: [], y: [], z: [], edges: [], sys: [], ...(net.ring ? { ring: [] } : {}) }
  const node = (v: number) => { const r = find(v); if (id[r] < 0) { id[r] = out.x.length; out.x.push(sx[r] / cnt[r]); out.y.push(sy[r] / cnt[r]); out.z.push(sz[r] / cnt[r]); out.sys.push(net.sys[r]); out.ring?.push(ringOf[r]) } return id[r] }
  const seen = new Set<number>()
  for (let e = 0; e < net.edges.length; e += 2) {
    // A dropped stub's segment, from its end.
    if (dropped.has(net.edges[e]) || dropped.has(net.edges[e + 1])) continue
    const a = node(net.edges[e]), b = node(net.edges[e + 1])
    if (a === b) continue
    const k = a < b ? a * n + b : b * n + a
    if (seen.has(k)) continue
    seen.add(k); out.edges.push(a, b)
  }
  return { net: out, joined }
}

// Two open ends that meet at a bend sharper than this aren't joined: the shorter stub is dropped.
const HAIRPIN = (100 * Math.PI) / 180
// A point two segments fold back at more sharply than this is a hairpin, and goes.
const FOLD = (45 * Math.PI) / 180
// Two struts leaving a node closer than this are split into a Y, or the shorter dropped when it is a stub.
export const NARROW = (25 * Math.PI) / 180

/** No two segments leaving a point closer than NARROW: where two do, an open-ended stub of the two is dropped, or
 * else the pair is split into a Y, a fork a little way out along their middle, so each leaves at a wider angle.
 * MultiPipe builds a cage reaching several radii out round a pair that leave side by side. With a least angle (1.10,
 * Self-supporting), a Y's three new segments must climb at it, or as steeply as the pair did if that was flatter: the
 * fork is tried along their middle, then along the flatter of the two, then nearer the point; where no fork keeps the
 * angle, the pair is left as it is (two steep struts side by side print; a flat branch curls). */
export function widenForks(net: Net, angle?: number): { net: Net; fixed: number } {
  const out: Net = { x: net.x.slice(), y: net.y.slice(), z: net.z.slice(), edges: net.edges.slice(), sys: net.sys.slice(), ...(net.ring ? { ring: net.ring.slice() } : {}) }
  let fixed = 0
  for (let pass = 0; pass < 6; pass++) {
    const adj: number[][] = out.x.map(() => [])
    for (let e = 0; e < out.edges.length; e += 2) { adj[out.edges[e]].push(e); adj[out.edges[e + 1]].push(e) }
    const gone = new Uint8Array(out.edges.length / 2)
    const busy = new Uint8Array(out.x.length * 2 + 8)
    let changed = 0
    for (let v = 0, n = adj.length; v < n; v++) {
      // A hairpin: a point two segments fold back at, sharper than FOLD; MultiPipe can't bend round it. The point is
      // left out and its two neighbours joined straight, so the curve stays whole (dropping both segments left the
      // pieces on either side hanging as stubs). A later pass checks the new bends.
      if (adj[v].length === 2 && !busy[v]) {
        const [e1, e2] = adj[v], w1 = out.edges[e1] === v ? out.edges[e1 + 1] : out.edges[e1], w2 = out.edges[e2] === v ? out.edges[e2 + 1] : out.edges[e2]
        if (busy[w1] || busy[w2]) continue
        const ax = out.x[w1] - out.x[v], ay = out.y[w1] - out.y[v], az = out.z[w1] - out.z[v], bx = out.x[w2] - out.x[v], by = out.y[w2] - out.y[v], bz = out.z[w2] - out.z[v]
        const c = (ax * bx + ay * by + az * bz) / (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) || 1)
        if (Math.acos(Math.max(-1, Math.min(1, c))) < FOLD) {
          gone[e1 / 2] = 1; gone[e2 / 2] = 1; busy[v] = busy[w1] = busy[w2] = 1; changed++
          const joined = w1 === w2 || adj[w1].some(e => !gone[e / 2] && (out.edges[e] === w2 || out.edges[e + 1] === w2))
          if (!joined) out.edges.push(w1, w2)
        }
        continue
      }
      if (adj[v].length < 3 || busy[v]) continue
      const far = (e: number) => (out.edges[e] === v ? out.edges[e + 1] : out.edges[e])
      const dir = (e: number) => { const w = far(e), x = out.x[w] - out.x[v], y = out.y[w] - out.y[v], z = out.z[w] - out.z[v], l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l, l] }
      let best = NARROW, pi = -1, pj = -1
      const es = adj[v].filter(e => !gone[e / 2])
      for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
        const a = dir(es[i]), b = dir(es[j]), ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
        if (ang < best) { best = ang; pi = es[i]; pj = es[j] }
      }
      if (pi < 0) continue
      const a = dir(pi), b = dir(pj), wa = far(pi), wb = far(pj)
      if (busy[wa] || busy[wb]) continue
      // A stub: the shorter of the two ends there. Drop it.
      const [short, sl] = a[3] <= b[3] ? [pi, wa] : [pj, wb]
      if (adj[sl].length === 1) { gone[short / 2] = 1; busy[v] = 1; changed++; continue }
      // Otherwise a Y: the fork a third of the shorter one out, along their middle.
      const mx = a[0] + b[0], my = a[1] + b[1], mz = a[2] + b[2], ml = Math.hypot(mx, my, mz) || 1, d = Math.min(a[3], b[3]) / 3
      let fork = [out.x[v] + (mx / ml) * d, out.y[v] + (my / ml) * d, out.z[v] + (mz / ml) * d]
      if (angle !== undefined) {
        const slope = (p: number[], q: number[]) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); return l > 0 ? (Math.asin(Math.min(1, Math.abs(q[2] - p[2]) / l)) * 180) / Math.PI : 90 }
        const V = [out.x[v], out.y[v], out.z[v]], A = [out.x[wa], out.y[wa], out.z[wa]], B = [out.x[wb], out.y[wb], out.z[wb]]
        const need = Math.min(angle, slope(V, A), slope(V, B)) - 1e-9
        const flatter = Math.abs(a[2]) <= Math.abs(b[2]) ? a : b
        const ways = [[mx / ml, my / ml, mz / ml], [flatter[0], flatter[1], flatter[2]]]
        const tries = ways.flatMap(w => [1, 0.75, 0.5, 0.3].map(f => [V[0] + w[0] * d * f, V[1] + w[1] * d * f, V[2] + w[2] * d * f]))
        const good = tries.find(F => Math.min(slope(V, F), slope(F, A), slope(F, B)) >= need)
        if (!good) continue
        fork = good
      }
      const m = out.x.length
      out.x.push(fork[0]); out.y.push(fork[1]); out.z.push(fork[2]); out.sys.push(out.sys[v]); out.ring?.push(0)
      gone[pi / 2] = 1; gone[pj / 2] = 1
      out.edges.push(v, m, m, wa, m, wb)
      busy[v] = busy[wa] = busy[wb] = 1
      changed++
    }
    if (!changed) break
    fixed += changed
    const kept: number[] = []
    for (let e = 0; e < out.edges.length; e += 2) if (!(e / 2 < gone.length && gone[e / 2])) kept.push(out.edges[e], out.edges[e + 1])
    out.edges = kept
  }
  // Points no segment reaches any more (dropped stubs' ends) are left out.
  const used = new Int32Array(out.x.length).fill(-1), net2: Net = { x: [], y: [], z: [], edges: [], sys: [], ...(out.ring ? { ring: [] } : {}) }
  for (const v of out.edges) if (used[v] < 0) { used[v] = net2.x.length; net2.x.push(out.x[v]); net2.y.push(out.y[v]); net2.z.push(out.z[v]); net2.sys.push(out.sys[v]); net2.ring?.push(out.ring![v]) }
  net2.edges = out.edges.map(v => used[v])
  return { net: net2, fixed }
}

/** How far the farthest point of a net's control cage lies from the curves it was built round, over the largest
 * radius: about 1.5 for a sound net (a SubD's control ring sits 1.5 radii out). Far above, MultiPipe made a spike. */
export function cageReach(cage: QuadNet, net: Net, r: Float64Array): number {
  const n = net.x.length
  let most = 0
  for (let i = 0; i < n; i++) most = Math.max(most, r[i])
  if (!(most > 0)) return 0
  const cell = 4 * most, grid = new Map<number, number[]>()
  // Cells packed into one number, exact below 2^53: 2^16 along each axis about the origin, as PointGrid packs its own.
  const key = (i: number, j: number, k: number) => ((i + 32768) * 65536 + (j + 32768)) * 65536 + (k + 32768)
  for (let e = 0; e < net.edges.length; e += 2) {
    const a = net.edges[e], b = net.edges[e + 1]
    const steps = Math.max(1, Math.ceil(Math.hypot(net.x[a] - net.x[b], net.y[a] - net.y[b], net.z[a] - net.z[b]) / cell))
    const cells = new Set<number>()
    for (let t = 0; t <= steps; t++) { const f = t / steps; cells.add(key(Math.floor((net.x[a] + (net.x[b] - net.x[a]) * f) / cell), Math.floor((net.y[a] + (net.y[b] - net.y[a]) * f) / cell), Math.floor((net.z[a] + (net.z[b] - net.z[a]) * f) / cell))) }
    for (const c of cells) { const l = grid.get(c); if (l) l.push(e); else grid.set(c, [e]) }
  }
  const P = cage.positions
  let worst = 0
  // Every fourth point is enough: a spike's cage is many points wide.
  for (let q = 0; q < P.length; q += 12) {
    const px = P[q], py = P[q + 1], pz = P[q + 2]
    const i = Math.floor(px / cell), j = Math.floor(py / cell), k = Math.floor(pz / cell)
    let best = Infinity
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const e of grid.get(key(i + a, j + b, k + c)) ?? []) {
      const u = net.edges[e], v = net.edges[e + 1]
      const dx = net.x[v] - net.x[u], dy = net.y[v] - net.y[u], dz = net.z[v] - net.z[u], L2 = dx * dx + dy * dy + dz * dz
      const t = L2 > 0 ? Math.min(1, Math.max(0, ((px - net.x[u]) * dx + (py - net.y[u]) * dy + (pz - net.z[u]) * dz) / L2)) : 0
      best = Math.min(best, Math.hypot(px - net.x[u] - dx * t, py - net.y[u] - dy * t, pz - net.z[u] - dz * t) / Math.max(r[u], r[v], 1e-9))
    }
    // Nothing within the search: farther than 1.5 cells, so at least 6 of the largest radii.
    worst = Math.max(worst, Number.isFinite(best) ? best : 6)
  }
  return worst
}

// The shortest distance between segments [p0, p1] and [q0, q1], and where along each (Ericson, Real-Time Collision
// Detection, 5.1.9).
function segmentGap(p0: number[], p1: number[], q0: number[], q1: number[]): { d: number; s: number; t: number } {
  const d1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], d2 = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]], r = [p0[0] - q0[0], p0[1] - q0[1], p0[2] - q0[2]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r)
  let s = 0, t = 0
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0 }
  else if (a <= 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)) }
  else {
    const c = dot(d1, r)
    if (e <= 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)) }
    else {
      const b = dot(d1, d2), den = a * e - b * b
      s = den !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0
      t = (b * s + f) / e
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)) } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)) }
    }
  }
  const x = [p0[0] + d1[0] * s - q0[0] - d2[0] * t, p0[1] + d1[1] * s - q0[1] - d2[1] * t, p0[2] + d1[2] * s - q0[2] - d2[2] * t]
  return { d: Math.hypot(x[0], x[1], x[2]), s, t }
}

/** Where the two systems' pipes run into each other: places (each within a pipe's width of another counted once)
 * where a segment of one comes nearer a segment of the other than their two radii, and the closest such gap, mm
 * (below 0 when they overlap). */
export function netsTouch(given: Net, s: PipeSizes): { places: number; closest: number; at: number[][] } {
  // The curves as MultiPipe is given them: tidied, and their forks widened and hairpins bridged.
  const net = widenForks(tidyNet(given, s).net).net, r = netRadii(net, s)
  const most = Math.max(s.node, s.strut, s.end), cell = Math.max(1e-6, 4 * most)
  const grid = new Map<string, number[]>()
  const key = (i: number, j: number, k: number) => `${i},${j},${k}`
  const P = (v: number) => [net.x[v], net.y[v], net.z[v]]
  // Each segment of the second net in every cell it passes through, so a search looks at the cells round a point only.
  const cellsOf = (a: number, b: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(net.x[a] - net.x[b], net.y[a] - net.y[b], net.z[a] - net.z[b]) / cell)), out = new Set<string>()
    for (let t = 0; t <= steps; t++) { const f = t / steps; out.add(key(Math.floor((net.x[a] + (net.x[b] - net.x[a]) * f) / cell), Math.floor((net.y[a] + (net.y[b] - net.y[a]) * f) / cell), Math.floor((net.z[a] + (net.z[b] - net.z[a]) * f) / cell))) }
    return out
  }
  for (let e = 0; e < net.edges.length; e += 2) {
    if (net.sys[net.edges[e]] !== 1) continue
    for (const k of cellsOf(net.edges[e], net.edges[e + 1])) { const l = grid.get(k); if (l) l.push(e); else grid.set(k, [e]) }
  }
  const hits: number[][] = []
  let closest = Infinity
  for (let e = 0; e < net.edges.length; e += 2) {
    if (net.sys[net.edges[e]] !== 0) continue
    const a = net.edges[e], b = net.edges[e + 1], pa = P(a), pb = P(b)
    // The segments in the cells this one passes through and their neighbours: any within two radii of it.
    const near = new Set<number>()
    for (const c of cellsOf(a, b)) {
      const [i0, j0, k0] = c.split(',').map(Number)
      for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (let k = k0 - 1; k <= k0 + 1; k++) for (const f of grid.get(key(i, j, k)) ?? []) near.add(f)
    }
    for (const f of near) {
      const c = net.edges[f], d = net.edges[f + 1], g = segmentGap(pa, pb, P(c), P(d))
      const gap = g.d - (r[a] + (r[b] - r[a]) * g.s) - (r[c] + (r[d] - r[c]) * g.t)
      closest = Math.min(closest, gap)
      if (gap < 0) {
        const at = [pa[0] + (pb[0] - pa[0]) * g.s, pa[1] + (pb[1] - pa[1]) * g.s, pa[2] + (pb[2] - pa[2]) * g.s]
        if (!hits.some(h => Math.hypot(h[0] - at[0], h[1] - at[1], h[2] - at[2]) < 2 * most)) hits.push(at)
      }
    }
  }
  return { places: hits.length, closest: Number.isFinite(closest) ? closest : Infinity, at: hits }
}

// The pipes' SubD nets, one for each system, named as PART_NAMES. ahead (1.13): subdivided this many times more than
// the others (a net with a plate built in: once more), so skinned as many fewer. reach: the largest cageReach of them.
// plate (1.13): how the solid faces' plate went into the cage, or why it couldn't (then the pipes are as without it).
export type PipeNet = { name: string; net: QuadNet; ahead?: number }
export type Nets = PipeNet[] & { reach?: number; joined?: number; curves?: Net; plate?: { dropped: number } | { fail: string } }

/** The nets' quads, counted at the others' level. */
export function netQuads(nets: PipeNet[]): number {
  return nets.reduce((n, p) => n + p.net.quads.length / 4 / 4 ** (p.ahead ?? 0), 0)
}

// The system whose pipes run round the patch's outline: the one nearest most of its points that have a curve close by.
function systemRound(net: Net, patch: PlateSpec['patch'], reach: number): number {
  const votes = [0, 0], P = patch.positions
  for (let v = 0; v < P.length; v += 3) {
    let best = reach, sys = -1
    for (let i = 0; i < net.x.length; i++) { const d = Math.hypot(net.x[i] - P[v], net.y[i] - P[v + 1], net.z[i] - P[v + 2]); if (d < best) { best = d; sys = net.sys[i] ? 1 : 0 } }
    if (sys >= 0) votes[sys]++
  }
  return votes[1] > votes[0] ? 1 : 0
}

/** Each system's MultiPipe net round the curves, tidied. plate (1.13): solid faces to build into the cage of the pipes round
 * their outline (scaffold/plate), so pipes and plate are one SubD. */
export function pipeNets(given: Net, s: PipeSizes, options: PipeOptions = PIPE, angle?: number, plate?: PlateSpec): Nets {
  const tidy = tidyNet(given, s), wide = widenForks(tidy.net, angle), net = wide.net, joined = tidy.joined + wide.fixed
  const r = netRadii(net, s)
  const lists: number[][] = [[], []]
  for (let e = 0; e < net.edges.length; e += 2) {
    const a = net.edges[e], b = net.edges[e + 1]
    lists[net.sys[a] ? 1 : 0].push(net.x[a], net.y[a], net.z[a], net.x[b], net.y[b], net.z[b], r[a], r[b])
  }
  const single = !lists[1].length || !lists[0].length
  const round = !plate ? -1 : single ? (lists[0].length ? 0 : 1) : systemRound(net, plate.patch, 2 * plate.band)
  let plated: Nets['plate'], own: Uint32Array | null = null
  const nets: Nets = lists.flatMap((l, t) => {
    if (!l.length) return []
    const name = single ? 'Scaffold' : PART_NAMES[t]
    if (t !== round) return [{ name, net: rhinoPipe(Float64Array.from(l), options.rhino, options.cap).net }]
    // rhinoPipe's own steps, with the plate built into the net once subdivided, then subdivided again. The cage's pipes
    // are four points round, and its rings turn from one strut to the next (as the joints set them), so an opening
    // through its points steps between corners, up and down by most of a pipe radius (jagged teeth along the cup's
    // floor); subdivided once, eight points round, it steps a quarter as far.
    const curves = rhinoCurves(Float64Array.from(l), options.rhino), cage = multiPipeCage(curves, rhinoOptions(curves, options.rhino, options.cap)).net
    const once = polySubdivide(cage), faces: number[][] = []
    for (let q = 0; q < once.quads.length; q += 4) faces.push([once.quads[q], once.quads[q + 1], once.quads[q + 2], once.quads[q + 3]])
    const poly: PolyNet = { positions: once.positions, faces }
    let built: PlateCage | { fail: string }
    try { built = plateCage(poly, plate!) } catch (e) { built = { fail: `building it failed (${e instanceof Error ? e.message : String(e)})` } }
    plated = 'fail' in built ? { fail: built.fail } : { dropped: built.dropped }
    if ('fail' in built) return [{ name, net: once }]
    own = built.own
    return [{ name, net: polySubdivide(built.net), ahead: 1 }]
  })
  // How far the pipes reach from their curves, on their own points: a plate's lie far from every curve.
  const pipesOnly = (q: QuadNet) => { const P = new Float64Array(3 * own!.length); own!.forEach((v, i) => { for (let k = 0; k < 3; k++) P[3 * i + k] = q.positions[3 * v + k] }); return { ...q, positions: P } }
  nets.reach = Math.max(0, ...nets.map((p, i) => cageReach(own && i === (single ? 0 : round) ? pipesOnly(p.net) : p.net, net, r)))
  nets.joined = joined
  nets.curves = net
  if (plated) nets.plate = plated
  return nets
}

/** The smooth surface of each net, subdivided `levels` times, or fewer if that would pass `most` triangles, but always
 * at least once: the bare net's limit points look lumpy at the joints. */
export function tubeMeshes(nets: PipeNet[], levels: number, most = MOST_TRIANGLES): { parts: TubePart[]; levels: number } {
  const quads = netQuads(nets)
  let used = levels
  while (used > 1 && quads * 4 ** used * 2 > most) used--
  return { parts: nets.map(p => { const m = skinNet(p.net, Math.max(0, used - (p.ahead ?? 0))); return { name: p.name, positions: m.positions, indices: m.indices } }), levels: used }
}

// A STEP face is about 1.55 kB (measured: 92.2 MB for 61,612 faces); past this many faces CAD apps take minutes and
// the file is hundreds of MB.
export const STEP_FACE_BYTES = 1550
export const MAX_STEP_FACES = 200_000
/** The pipes' file sizes, bytes, before they are written: STL at the subdivisions its triangle budget allows, STEP. */
export function tubeSizes(quads: number): { stl: number; stlLevels: number; step: number } {
  let levels = 2
  while (levels > 1 && quads * 4 ** levels * 2 > MOST_TRIANGLES) levels--
  return { stl: 84 + 50 * quads * 4 ** levels * 2, stlLevels: levels, step: quads * STEP_FACE_BYTES }
}

/** The pipes as a STEP file: each net's quads as bicubic NURBS faces, each closed piece a solid. */
export function tubeStep(nets: { name: string; net: QuadNet }[], product: string): { chunks: string[]; length: number; stats: StepStats } {
  return stepFile(nets.map(p => ({ name: p.name, ...p.net })), product)
}
