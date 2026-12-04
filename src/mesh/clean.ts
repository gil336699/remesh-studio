// Clean runs when a file opens, in this order:
// 1. Close hairline gaps: rim points closer than the gap tolerance become one point, and where a rim point lies on
//    another rim's edge, that edge is split there and joined. CAD exports leave such cracks between faces.
// 2. Split closed bodies that touch along an edge (Growth Studio's splitTouching works only on closed meshes, which is
//    why gaps are closed first).
// 3. Turn faces so they agree, and outward on a closed shape (Growth Studio's orientOpen and orientClosed).
// 4. Unfold caps: a sliver whose largest angle is nearly straight, folded over so it faces against a neighbour, has
//    its long edge flipped. Left in, the remesh took its two 180° folds for sharp edges and kept a kink in the model's
//    edge (a 3 mm triangle on PorousPot's base edge at 32 mm, among 18 mm edges).
// Non-manifold points, where faces meet only at a point, are given separate copies so the remesh engine can use them.
import { edgeUse, orientClosed, orientOpen, splitTouching } from './meshCheck'
import { edgeKey, type Mesh } from './types'

export const GAP_DEFAULT = 0.05
export const GAP_RANGE: [number, number] = [0.001, 0.5]

export type CleanReport = {
  points: number
  triangles: number
  gapsClosed: number          // rim points joined or rim edges split
  openBefore: number          // mm of open edges before closing gaps
  openAfter: number           // mm of open edges after
  rims: number
  closed: boolean
  bodiesSplit: number         // bodies separated where they touched
  turned: boolean             // whether any face was turned over
  pointsSplit: number         // non-manifold points given their own copies
  capsUnfolded?: number       // folded sliver triangles unfolded
  problem?: string            // what could not be fixed, in plain words
}

export function clean(input: Mesh, gap = GAP_DEFAULT): { mesh: Mesh; report: CleanReport } {
  let mesh: Mesh = { positions: input.positions.slice(), indices: input.indices.slice() }
  const openBefore = openLength(mesh)
  let gapsClosed = 0
  if (openBefore > 0 && gap > 0) ({ mesh, closed: gapsClosed } = closeGaps(mesh, gap))
  let problem: string | undefined
  let bodiesSplit = 0
  const n = mesh.positions.length / 3
  let { open, crowded } = edgeUse(mesh.indices, n)
  if (!open && crowded) {
    const split = splitTouching(mesh.positions, mesh.indices)
    if (split) { mesh = { positions: split.positions, indices: split.indices }; bodiesSplit = split.pieces; crowded = 0 }
    else problem = `${crowded.toLocaleString('en-US')} edges are shared by more than two faces, where bodies meet along a closed loop. Combine the bodies in your CAD tool (Fusion: Modify › Combine) and export again.`
  }
  ;({ open } = edgeUse(mesh.indices, mesh.positions.length / 3))
  const before = mesh.indices
  let turnedIndices: Uint32Array
  if (open) turnedIndices = orientOpen(mesh.positions, mesh.indices)
  else {
    const turned = orientClosed(mesh.positions, mesh.indices)
    if (turned) turnedIndices = turned
    else { turnedIndices = mesh.indices; problem ??= 'It is closed, but its faces can’t all face outward, as on a one-sided surface.' }
  }
  const turned = turnedIndices.some((v, i) => v !== before[i])
  mesh = { positions: mesh.positions, indices: turnedIndices }
  const caps = unfoldCaps(mesh)
  mesh = caps.mesh
  const split = splitNonManifoldPoints(mesh)
  mesh = split.mesh
  const after = edgeUse(mesh.indices, mesh.positions.length / 3)
  return {
    mesh,
    report: {
      points: mesh.positions.length / 3, triangles: mesh.indices.length / 3, gapsClosed, openBefore,
      openAfter: openLength(mesh), rims: rimLoops(mesh).length, closed: after.open === 0, bodiesSplit, turned,
      pointsSplit: split.count, capsUnfolded: caps.count, problem,
    },
  }
}

export function openLength(mesh: Mesh) {
  const P = mesh.positions
  let total = 0
  for (const [a, b] of openEdges(mesh)) total += Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2])
  return total
}

// Open edges, each once, in the direction its face runs them.
export function openEdges(mesh: Mesh): [number, number][] {
  const n = mesh.positions.length / 3, F = mesh.indices
  const count = new Map<number, number>()
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
    const key = edgeKey(F[f + k], F[f + (k + 1) % 3], n)
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  const out: [number, number][] = []
  for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
    const a = F[f + k], b = F[f + (k + 1) % 3]
    if (count.get(edgeKey(a, b, n)) === 1) out.push([a, b])
  }
  return out
}

// Rims as loops (or chains, where a rim pinches) of point indices.
export function rimLoops(mesh: Mesh): number[][] {
  const next = new Map<number, number[]>()
  for (const [a, b] of openEdges(mesh)) {
    if (!next.has(a)) next.set(a, [])
    next.get(a)!.push(b)
  }
  const used = new Set<string>(), loops: number[][] = []
  for (const [start, outs] of next) for (const first of outs) {
    if (used.has(`${start}>${first}`)) continue
    const loop = [start]
    let a = start, b = first
    while (!used.has(`${a}>${b}`)) {
      used.add(`${a}>${b}`)
      loop.push(b)
      const nb = next.get(b)?.find(c => !used.has(`${b}>${c}`))
      if (nb === undefined) break
      a = b; b = nb
    }
    if (loop[loop.length - 1] === start) loop.pop()
    loops.push(loop)
  }
  return loops
}

// Hairline gaps. A uniform grid of cells as wide as the tolerance finds rim points and rim edges near each other.
function closeGaps(mesh: Mesh, tol: number): { mesh: Mesh; closed: number } {
  let closed = 0
  const P = Array.from(mesh.positions)
  let F = Array.from(mesh.indices)
  for (let pass = 0; pass < 8; pass++) {
    const m: Mesh = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
    const rim = openEdges(m)
    if (!rim.length) break
    const rimPoints = [...new Set(rim.flat())]
    // 1. Join rim points closer than the tolerance, except two ends of one rim edge.
    const cell = (x: number) => Math.floor(x / tol)
    const grid = new Map<string, number[]>()
    for (const v of rimPoints) {
      const k = `${cell(P[3 * v])},${cell(P[3 * v + 1])},${cell(P[3 * v + 2])}`
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k)!.push(v)
    }
    const rimNeighbours = new Map<number, Set<number>>()
    for (const [a, b] of rim) {
      if (!rimNeighbours.has(a)) rimNeighbours.set(a, new Set())
      if (!rimNeighbours.has(b)) rimNeighbours.set(b, new Set())
      rimNeighbours.get(a)!.add(b); rimNeighbours.get(b)!.add(a)
    }
    const target = new Map<number, number>()
    for (const v of rimPoints) {
      if (target.has(v)) continue
      const cx = cell(P[3 * v]), cy = cell(P[3 * v + 1]), cz = cell(P[3 * v + 2])
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        for (const w of grid.get(`${cx + i},${cy + j},${cz + k}`) ?? []) {
          if (w <= v || target.has(w) || rimNeighbours.get(v)?.has(w)) continue
          const d = Math.hypot(P[3 * v] - P[3 * w], P[3 * v + 1] - P[3 * w + 1], P[3 * v + 2] - P[3 * w + 2])
          if (d <= tol) target.set(w, v)
        }
      }
    }
    let changed = false
    if (target.size) {
      closed += target.size
      F = F.map(v => target.get(v) ?? v)
      changed = true
    } else {
      // 2. A rim point lying on another rim edge, inside it: split that edge's face there.
      const edgeGrid = new Map<string, number[]>()
      rim.forEach(([a, b], e) => {
        const lo = [0, 1, 2].map(ax => cell(Math.min(P[3 * a + ax], P[3 * b + ax]) - tol))
        const hi = [0, 1, 2].map(ax => cell(Math.max(P[3 * a + ax], P[3 * b + ax]) + tol))
        if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4096) return
        for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
          const key = `${i},${j},${k}`
          if (!edgeGrid.has(key)) edgeGrid.set(key, [])
          edgeGrid.get(key)!.push(e)
        }
      })
      const splitAt = new Map<number, number>()  // rim edge -> point to insert
      for (const v of rimPoints) {
        const key = `${cell(P[3 * v])},${cell(P[3 * v + 1])},${cell(P[3 * v + 2])}`
        for (const e of edgeGrid.get(key) ?? []) {
          const [a, b] = rim[e]
          if (a === v || b === v || splitAt.has(e)) continue
          const t = projectT(P, v, a, b)
          if (t <= 1e-6 || t >= 1 - 1e-6) continue
          const d = Math.hypot(...[0, 1, 2].map(ax => P[3 * a + ax] + t * (P[3 * b + ax] - P[3 * a + ax]) - P[3 * v + ax]) as [number, number, number])
          if (d <= tol) { splitAt.set(e, v); break }
        }
      }
      if (splitAt.size) {
        const byEdge = new Map<string, number>()
        for (const [e, v] of splitAt) byEdge.set(`${rim[e][0]}>${rim[e][1]}`, v)
        const out: number[] = []
        for (let f = 0; f < F.length; f += 3) {
          let done = false
          for (let k = 0; k < 3 && !done; k++) {
            const a = F[f + k], b = F[f + (k + 1) % 3], c = F[f + (k + 2) % 3]
            const v = byEdge.get(`${a}>${b}`)
            if (v !== undefined) { out.push(a, v, c, v, b, c); byEdge.delete(`${a}>${b}`); done = true }
          }
          if (!done) out.push(F[f], F[f + 1], F[f + 2])
        }
        closed += splitAt.size
        F = out
        changed = true
      }
    }
    // Drop faces that lost area by joining.
    const kept: number[] = []
    for (let f = 0; f < F.length; f += 3) if (F[f] !== F[f + 1] && F[f + 1] !== F[f + 2] && F[f] !== F[f + 2]) kept.push(F[f], F[f + 1], F[f + 2])
    F = kept
    if (!changed) break
  }
  return { mesh: compact({ positions: Float64Array.from(P), indices: Uint32Array.from(F) }), closed }
}

function projectT(P: number[], v: number, a: number, b: number) {
  let num = 0, den = 0
  for (let ax = 0; ax < 3; ax++) {
    const d = P[3 * b + ax] - P[3 * a + ax]
    num += (P[3 * v + ax] - P[3 * a + ax]) * d; den += d * d
  }
  return den > 0 ? num / den : -1
}

// Drops points no face uses, keeping the order of the rest.
export function compact(mesh: Mesh): Mesh {
  const n = mesh.positions.length / 3, map = new Int32Array(n).fill(-1)
  const P: number[] = []
  const F = Uint32Array.from(mesh.indices, v => {
    if (map[v] < 0) { map[v] = P.length / 3; P.push(mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]) }
    return map[v]
  })
  return { positions: Float64Array.from(P), indices: F }
}

// Where the faces around a point form more than one fan, each extra fan gets its own copy of the point.
export function splitNonManifoldPoints(mesh: Mesh): { mesh: Mesh; count: number } {
  // The fans are found on the faces as given (F0, with the edge map built from them); the copies are written into F.
  // Reading F while rewriting it lost edges once an earlier point had been split.
  const n = mesh.positions.length / 3, F0 = mesh.indices, F = Array.from(F0), nf = F0.length / 3
  const around: number[][] = Array.from({ length: n }, () => [])
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) around[F0[3 * f + k]].push(f)
  const { faces } = edgeUse(mesh.indices, n)
  const P = Array.from(mesh.positions)
  let count = 0
  for (let v = 0; v < n; v++) {
    const list = around[v]
    if (list.length < 2) continue
    const fan = new Map<number, number>()
    let fans = 0
    for (const start of list) {
      if (fan.has(start)) continue
      const id = fans++
      const stack = [start]
      fan.set(start, id)
      while (stack.length) {
        const f = stack.pop()!
        for (let k = 0; k < 3; k++) {
          const a = F0[3 * f + k], b = F0[3 * f + (k + 1) % 3]
          if (a !== v && b !== v) continue
          const other = faces.get(edgeKey(a, b, n))
          if (!other || other.length !== 2) continue
          const g = other[0] === f ? other[1] : other[0]
          if (!fan.has(g)) { fan.set(g, id); stack.push(g) }
        }
      }
    }
    if (fans < 2) continue
    const copies = [v]
    for (let i = 1; i < fans; i++) { copies.push(P.length / 3); P.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]) }
    for (const f of list) for (let k = 0; k < 3; k++) if (F0[3 * f + k] === v) F[3 * f + k] = copies[fan.get(f)!]
    count += fans - 1
  }
  return { mesh: { positions: Float64Array.from(P), indices: Uint32Array.from(F) }, count }
}

// A cap's angle, beyond which it is a cap (Botsch and others: a needle has a short edge, a cap a near-straight angle).
const CAP_ANGLE = 160
// A face folded against its neighbour: their normals more than 120° apart. A designed edge folds less; a fold beyond it
// is a sliver turned over.
const FOLD_COS = -0.5

/** Flips the long edge of each folded cap: a triangle with an angle over CAP_ANGLE whose normal is turned against a
 * neighbour's, with the face across its long edge. Taken only where the flip leaves both new faces turned within FOLD_COS
 * of the faces round them and the new edge doesn't already exist, so a fair cap is never touched. */
export function unfoldCaps(mesh: Mesh): { mesh: Mesh; count: number } {
  const P = mesh.positions, F = mesh.indices.slice(), nv = P.length / 3, nf = F.length / 3
  const edges = new Map<number, number[]>()
  const key = (a: number, b: number) => edgeKey(a, b, nv)
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) { const e = key(F[f * 3 + k], F[f * 3 + (k + 1) % 3]); const l = edges.get(e); if (l) l.push(f); else edges.set(e, [f]) }
  const normal = (a: number, b: number, c: number) => {
    const u = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], v = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2])
    return l > 0 ? [n[0] / l, n[1] / l, n[2] / l] : null
  }
  const fn = (f: number) => normal(F[f * 3], F[f * 3 + 1], F[f * 3 + 2])
  const dot = (p: number[] | null, q: number[] | null) => (p && q ? p[0] * q[0] + p[1] * q[1] + p[2] * q[2] : 1)
  const others = (e: number, f: number) => (edges.get(e) ?? []).filter(g => g !== f)
  let count = 0
  const cosCap = Math.cos((CAP_ANGLE * Math.PI) / 180)
  for (let f = 0; f < nf; f++) {
    for (let k = 0; k < 3; k++) {
      // The corner c opposite the long edge a–b.
      const c = F[f * 3 + k], a = F[f * 3 + (k + 1) % 3], b = F[f * 3 + (k + 2) % 3]
      const u = [P[a * 3] - P[c * 3], P[a * 3 + 1] - P[c * 3 + 1], P[a * 3 + 2] - P[c * 3 + 2]], v = [P[b * 3] - P[c * 3], P[b * 3 + 1] - P[c * 3 + 1], P[b * 3 + 2] - P[c * 3 + 2]]
      const lu = Math.hypot(u[0], u[1], u[2]), lv = Math.hypot(v[0], v[1], v[2])
      if (!lu || !lv || (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv) > cosCap) continue
      const n = fn(f)
      const folded = [key(c, a), key(b, c)].some(e => others(e, f).some(g => dot(n, fn(g)) < FOLD_COS))
      if (!folded) break
      const across = others(key(a, b), f)
      if (across.length !== 1) break
      const g = across[0]
      let d = -1
      for (let j = 0; j < 3; j++) { const x = F[g * 3 + j]; if (x !== a && x !== b) d = x }
      if (d < 0 || edges.has(key(c, d))) break
      // f is (c, a, b); g has b → a, so its corner d follows a. New faces (c, a, d) and (c, d, b) keep the winding.
      const n1 = normal(c, a, d), n2 = normal(c, d, b)
      if (!n1 || !n2) break
      // Each new face against the faces it now borders: across c–a, a–d, d–b and b–c.
      const fits = (nn: number[], e1: number[], e2: number[]) => [e1, e2].every(([x, y]) => others(key(x, y), -1).filter(h => h !== f && h !== g).every(h => dot(nn, fn(h)) >= FOLD_COS))
      if (!fits(n1, [c, a], [a, d]) || !fits(n2, [d, b], [b, c])) break
      // Flip: update the faces and the edge map.
      const drop = (e: number, h: number) => { const l = edges.get(e)!; l.splice(l.indexOf(h), 1); if (!l.length) edges.delete(e) }
      for (const [x, y] of [[c, a], [a, b], [b, c]]) drop(key(x, y), f)
      for (let j = 0; j < 3; j++) drop(key(F[g * 3 + j], F[g * 3 + (j + 1) % 3]), g)
      F[f * 3] = c; F[f * 3 + 1] = a; F[f * 3 + 2] = d
      F[g * 3] = c; F[g * 3 + 1] = d; F[g * 3 + 2] = b
      for (const h of [f, g]) for (let j = 0; j < 3; j++) { const e = key(F[h * 3 + j], F[h * 3 + (j + 1) % 3]); const l = edges.get(e); if (l) l.push(h); else edges.set(e, [h]) }
      count++
      break
    }
  }
  return { mesh: count ? { positions: mesh.positions, indices: F } : mesh, count }
}
