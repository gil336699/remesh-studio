// The nearest triangle of a mesh to a point: the search behind the checks after a remesh, picks, Twist, Aligned rows and
// the scaffold.
//
// Until 1.14.3 this was a uniform grid, each cell's triangles found by a text key ("12,5,7"). 1.14.4 walks a tree of
// boxes instead, and gives the same triangle and the same distance to the last bit. What the grid did is the rule here:
// - It looked at the cells round the point's, 1 cell out, then 2, 4 and so on to 64, and stopped at the first of these
//   rounds whose nearest triangle was within half a cell less than the round. A triangle was met in the first round that
//   reaches its own box of cells (ring and firstRound below).
// - Of triangles just as near, the one met first won: the earlier round, then the first cell in x, y, z order, then the
//   lower number (before below). A point nearest to a corner or an edge ties all the triangles there, and the check for
//   triangles facing away depends on which one wins.
// So the answer is the least by (distance, round, cell, number), and can be found in any order. A branch of the tree is
// left out only when its box is farther than the best so far by a margin. That is safe for needle-thin triangles too,
// whose nearest point rounding can put elsewhere: it slides along the needle, not out of its box. In 36 million needles
// of eight kinds the most any measured nearer than its box was 4e-16 of the lengths at play.
import type { Mesh } from './types'

type V3 = [number, number, number]

const LEAF = 4        // triangles in a tip of the tree, at most
const BINS = 12       // slices each cut is chosen from
const SAMPLE = 1024   // triangles tried for the cut of a large node, about
const ROUNDS = 64     // the grid's last round, in cells
const NEAR = 1e-5     // margin on every distance compared with a box, as a share of it

export class FaceGrid {
  private P: Float64Array
  private F: Uint32Array
  private cell: number
  // The tree. Node n: its box (min x, y, z, max x, y, z), in single precision, and either its first child (the second is
  // next to it) and 0, or the place in face of its first triangle and how many it has.
  private box: Float32Array
  private kids: Int32Array
  private face: Uint32Array
  private stack: Int32Array
  private stackD: Float64Array
  private pad: number  // margin on distances, in mm: the boxes' rounding, and a millionth of a cell
  // The last search: the triangle found, −1 for none, and its distance.
  private hit = -1
  private best = Infinity

  constructor(m: Mesh, cell?: number) {
    const P = this.P = m.positions, F = this.F = m.indices, nf = F.length / 3
    let total = 0
    for (let f = 0; f < nf; f++) { const a = 3 * F[3 * f], b = 3 * F[3 * f + 1]; total += Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]) }
    // Cells never smaller than 1/256 of the model's span, so a model metres across (or a long CAD sliver) couldn't need
    // more cells than a Map holds. The grid is gone, but its cells still decide between triangles just as near.
    let span = 0, out = 0
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity
      for (let i = k; i < P.length; i += 3) { const x = P[i]; if (x < lo) lo = x; if (x > hi) hi = x }
      if (hi > lo) span = Math.max(span, hi - lo)
      if (hi >= lo) out = Math.max(out, Math.abs(lo), Math.abs(hi))
    }
    this.cell = Math.max(cell ?? Math.max(1e-6, 2 * total / Math.max(1, nf)), span / 256)
    this.pad = 1e-6 * this.cell + 2 ** -22 * out

    const boxes = new Float32Array(6 * nf), order = new Uint32Array(nf)
    let n = 0
    for (let f = 0; f < nf; f++) {
      const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
      let sound = true
      for (let k = 0; k < 3; k++) {
        const lo = Math.min(P[a + k], P[b + k], P[c + k]), hi = Math.max(P[a + k], P[b + k], P[c + k])
        boxes[6 * f + k] = lo; boxes[6 * f + 3 + k] = hi
        if (!(hi - lo < Infinity)) sound = false
      }
      if (sound) order[n++] = f  // the grid never held a triangle with a corner that isn't a number
    }
    this.face = n === nf ? order : order.slice(0, n)
    const tree = build(boxes, this.face)
    this.box = tree.box; this.kids = tree.kids
    this.stack = new Int32Array(tree.deep + 1); this.stackD = new Float64Array(tree.deep + 1)
  }

  nearest(p: V3): { face: number; distance: number } {
    this.walk(p[0], p[1], p[2], ROUNDS, true, -1, null, Infinity)
    return { face: this.hit, distance: this.best }
  }

  // The nearest face that passes a test, searching no farther than maxDistance. face is -1 when none is found.
  nearestWhere(p: V3, test: (face: number) => boolean, maxDistance: number): { face: number; distance: number } {
    this.walk(p[0], p[1], p[2], Math.max(1, Math.ceil(maxDistance / this.cell)), false, -1, test, maxDistance)
    return { face: this.hit, distance: this.best }
  }

  // The nearest face's distance. With enough given, any distance up to it will do, and the search stops at the first
  // triangle that near: for callers that keep only the largest of many.
  distance(x: number, y: number, z: number, enough = -1): number {
    this.walk(x, y, z, ROUNDS, true, enough, null, Infinity)
    return this.best
  }

  // The face the last search ended at, −1 for none.
  get found(): number { return this.hit }

  // One search of the tree, over triangles whose cells come within reach cells of the point's. rounds: they were met
  // round by round (nearest), else all in one (nearestWhere).
  private walk(x: number, y: number, z: number, reach: number, rounds: boolean, enough: number, test: ((face: number) => boolean) | null, most: number) {
    const { P, F, box, kids, face, cell, stack, stackD, pad } = this
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell)
    let best = Infinity, hit = -1, hitRound = 0, lim = ((most + pad) * (1 + NEAR)) ** 2
    // It starts with the last triangle found, which is often this one's too, or near it.
    let f = this.hit, from = 0, to = 0, sp = 0, node = 0
    search: for (;;) {
      if (f >= 0) {
        // The nearest point of the triangle (Ericson, Real-Time Collision Detection, 5.1.5), in the same steps as
        // closestOnTriangle below, so it rounds the same. e is the way from there to the point.
        const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
        const ax = P[a], ay = P[a + 1], az = P[a + 2], bx = P[b], by = P[b + 1], bz = P[b + 2], qx = P[c], qy = P[c + 1], qz = P[c + 2]
        const abx = bx - ax, aby = by - ay, abz = bz - az, acx = qx - ax, acy = qy - ay, acz = qz - az
        const apx = x - ax, apy = y - ay, apz = z - az
        const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz
        let ex: number, ey: number, ez: number
        if (d1 <= 0 && d2 <= 0) { ex = apx; ey = apy; ez = apz } else {
          const bpx = x - bx, bpy = y - by, bpz = z - bz
          const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz
          const vc = d1 * d4 - d3 * d2
          if (d3 >= 0 && d4 <= d3) { ex = bpx; ey = bpy; ez = bpz }
          else if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); ex = x - (ax + v * abx); ey = y - (ay + v * aby); ez = z - (az + v * abz) }
          else {
            const cpx = x - qx, cpy = y - qy, cpz = z - qz
            const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz
            const vb = d5 * d2 - d1 * d6
            if (d6 >= 0 && d5 <= d6) { ex = cpx; ey = cpy; ez = cpz }
            else if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); ex = x - (ax + w * acx); ey = y - (ay + w * acy); ez = z - (az + w * acz) }
            else {
              const va = d3 * d6 - d5 * d4
              if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); ex = x - (bx + w * (qx - bx)); ey = y - (by + w * (qy - by)); ez = z - (bz + w * (qz - bz)) }
              else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; ex = x - (ax + abx * v + acx * w); ey = y - (ay + aby * v + acy * w); ez = z - (az + abz * v + acz * w) }
            }
          }
        }
        if (f !== hit && ex * ex + ey * ey + ez * ez <= lim) {
          const d = Math.hypot(ex, ey, ez)
          if (d <= best && d <= most) {
            const ring = this.ring(f, cx, cy, cz), round = rounds ? firstRound(ring) : reach
            if (ring <= reach && (d < best || this.before(f, round, hit, hitRound, cx, cy, cz)) && (!test || test(f))) {
              best = d; hit = f; hitRound = round; lim = ((d + pad) * (1 + NEAR)) ** 2
              if (d <= enough) break
            }
          }
        }
      }
      // The next triangle: this tip's, or the next tip's, down to the nearer child first, the other one kept for later.
      while (from === to) {
        if (node < 0) {
          do { if (!sp) break search } while (stackD[--sp] > lim)
          node = stack[sp]
        }
        const first = kids[2 * node], count = kids[2 * node + 1]
        if (count || !first) { from = first; to = first + count; node = -1; continue }
        const i = 6 * first
        let u = Math.max(box[i] - x, 0, x - box[i + 3]), v = Math.max(box[i + 1] - y, 0, y - box[i + 4]), w = Math.max(box[i + 2] - z, 0, z - box[i + 5])
        const l = u * u + v * v + w * w
        u = Math.max(box[i + 6] - x, 0, x - box[i + 9]); v = Math.max(box[i + 7] - y, 0, y - box[i + 10]); w = Math.max(box[i + 8] - z, 0, z - box[i + 11])
        const r = u * u + v * v + w * w, near = l <= r ? first : first + 1
        if (Math.max(l, r) <= lim) { stack[sp] = 2 * first + 1 - near; stackD[sp++] = Math.max(l, r) }
        node = Math.min(l, r) <= lim ? near : -1
      }
      f = face[from++]
    }
    this.hit = hit; this.best = best
  }

  // How many cells away a triangle's own box of cells is from the cell (cx, cy, cz), the most of the three ways.
  private ring(f: number, cx: number, cy: number, cz: number): number {
    const { P, F, cell } = this, a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
    return Math.max(0,
      Math.floor(Math.min(P[a], P[b], P[c]) / cell) - cx, cx - Math.floor(Math.max(P[a], P[b], P[c]) / cell),
      Math.floor(Math.min(P[a + 1], P[b + 1], P[c + 1]) / cell) - cy, cy - Math.floor(Math.max(P[a + 1], P[b + 1], P[c + 1]) / cell),
      Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / cell) - cz, cz - Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / cell))
  }

  // Of two triangles just as near, whether the grid met f before g.
  private before(f: number, fRound: number, g: number, gRound: number, cx: number, cy: number, cz: number): boolean {
    if (fRound !== gRound) return fRound < gRound
    const { P, F, cell } = this
    for (let k = 0; k < 3; k++) {
      const start = (k === 0 ? cx : k === 1 ? cy : cz) - fRound  // the round's first cell
      const a = Math.max(start, Math.floor(Math.min(P[3 * F[3 * f] + k], P[3 * F[3 * f + 1] + k], P[3 * F[3 * f + 2] + k]) / cell))
      const b = Math.max(start, Math.floor(Math.min(P[3 * F[3 * g] + k], P[3 * F[3 * g + 1] + k], P[3 * F[3 * g + 2] + k]) / cell))
      if (a !== b) return a < b
    }
    return f < g
  }

  // Every two triangles whose boxes touch or overlap, once each, by number.
  eachOverlap(visit: (f: number, g: number) => void) {
    const { P, F, box, kids, face, pad } = this
    const apart = (i: number, j: number) => box[i] > box[j + 3] + pad || box[j] > box[i + 3] + pad || box[i + 1] > box[j + 4] + pad || box[j + 1] > box[i + 4] + pad || box[i + 2] > box[j + 5] + pad || box[j + 2] > box[i + 5] + pad
    const wide = (i: number) => Math.max(box[i + 3] - box[i], box[i + 4] - box[i + 1], box[i + 5] - box[i + 2])
    const touch = (f: number, g: number) => {
      const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2], u = 3 * F[3 * g], v = 3 * F[3 * g + 1], w = 3 * F[3 * g + 2]
      for (let k = 0; k < 3; k++) {
        if (Math.min(P[a + k], P[b + k], P[c + k]) > Math.max(P[u + k], P[v + k], P[w + k]) || Math.min(P[u + k], P[v + k], P[w + k]) > Math.max(P[a + k], P[b + k], P[c + k])) return false
      }
      return true
    }
    // Pairs of branches still to compare; a branch with itself stands for the pairs within it.
    const todo = [0, 0]
    while (todo.length) {
      const b = todo.pop()!, a = todo.pop()!, na = kids[2 * a + 1], nb = kids[2 * b + 1], fa = kids[2 * a], fb = kids[2 * b]
      if (a !== b && apart(6 * a, 6 * b)) continue
      if (a === b && !na) { if (fa) todo.push(fa, fa, fa + 1, fa + 1, fa, fa + 1) }
      else if (na && nb) {
        for (let s = fa; s < fa + na; s++) for (let t = a === b ? s + 1 : fb; t < fb + nb; t++) if (touch(face[s], face[t])) visit(face[s], face[t])
      } else if (nb || (!na && wide(6 * a) >= wide(6 * b))) todo.push(fa, b, fa + 1, b)
      else todo.push(a, fb, a, fb + 1)
    }
  }
}

// The round a triangle was met in: 1, 2, 4 and so on, the first that reaches its cells.
function firstRound(ring: number): number { let r = 1; while (r < ring) r *= 2; return r }

// The tree over the triangles in order, given each one's box; order is put in the tree's order. Each node is cut across
// the longest way its triangles' middles spread, at the place, of a few, that leaves the least box surface times
// triangles on both sides; a large node tries the places on a sample. deep: the most nodes one above another.
function build(boxes: Float32Array, order: Uint32Array): { box: Float32Array; kids: Int32Array; deep: number } {
  let kids = new Int32Array(Math.max(16, order.length)), nodes = 1, deep = 1
  const count = new Int32Array(BINS), bins = new Float64Array(6 * BINS), right = new Float64Array(BINS), todo = [0, 0, order.length, 1]
  const grown = new Float64Array(6), clear = () => { grown[0] = grown[1] = grown[2] = Infinity; grown[3] = grown[4] = grown[5] = -Infinity }
  const grow = (from: Float32Array | Float64Array, j: number) => { for (let k = 0; k < 3; k++) { if (from[j + k] < grown[k]) grown[k] = from[j + k]; if (from[j + 3 + k] > grown[3 + k]) grown[3 + k] = from[j + 3 + k] } }
  const surface = () => { const x = grown[3] - grown[0], y = grown[4] - grown[1], z = grown[5] - grown[2]; return x * y + y * z + z * x }
  while (todo.length) {
    const depth = todo.pop()!, end = todo.pop()!, start = todo.pop()!, node = todo.pop()!, n = end - start
    if (depth > deep) deep = depth
    if (n <= LEAF) { kids[2 * node] = start; kids[2 * node + 1] = n; continue }
    // The middles' spread. All middles here are twice the middle, which saves halving.
    const step = n > 4 * SAMPLE ? Math.floor(n / SAMPLE) : 1
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (let t = start; t < end; t += step) {
      const j = 6 * order[t], x = boxes[j] + boxes[j + 3], y = boxes[j + 1] + boxes[j + 4], z = boxes[j + 2] + boxes[j + 5]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (z < z0) z0 = z
      if (z > z1) z1 = z
    }
    const axis = x1 - x0 >= y1 - y0 && x1 - x0 >= z1 - z0 ? 0 : y1 - y0 >= z1 - z0 ? 1 : 2
    const lo = axis === 0 ? x0 : axis === 1 ? y0 : z0, wide = (axis === 0 ? x1 : axis === 1 ? y1 : z1) - lo, scale = BINS / wide
    let mid = start
    if (wide > 0) {
      count.fill(0)
      for (let i = 0; i < 6 * BINS; i += 6) { bins[i] = bins[i + 1] = bins[i + 2] = Infinity; bins[i + 3] = bins[i + 4] = bins[i + 5] = -Infinity }
      let tried = 0
      for (let t = start; t < end; t += step) {
        const j = 6 * order[t], b = Math.min(BINS - 1, Math.floor((boxes[j + axis] + boxes[j + 3 + axis] - lo) * scale)), i = 6 * b
        count[b]++; tried++
        if (boxes[j] < bins[i]) bins[i] = boxes[j]
        if (boxes[j + 1] < bins[i + 1]) bins[i + 1] = boxes[j + 1]
        if (boxes[j + 2] < bins[i + 2]) bins[i + 2] = boxes[j + 2]
        if (boxes[j + 3] > bins[i + 3]) bins[i + 3] = boxes[j + 3]
        if (boxes[j + 4] > bins[i + 4]) bins[i + 4] = boxes[j + 4]
        if (boxes[j + 5] > bins[i + 5]) bins[i + 5] = boxes[j + 5]
      }
      clear()
      for (let b = BINS - 1, m = 0; b > 0; b--) { m += count[b]; grow(bins, 6 * b); right[b] = m ? m * surface() : 0 }
      clear()
      let cut = 0, least = Infinity
      for (let b = 1, m = 0; b < BINS; b++) {
        m += count[b - 1]; grow(bins, 6 * (b - 1))
        const cost = m && m < tried ? m * surface() + right[b] : Infinity
        if (cost < least) { least = cost; cut = b }
      }
      if (cut) for (let t = start; t < end; t++) {
        const f = order[t]
        if ((boxes[6 * f + axis] + boxes[6 * f + 3 + axis] - lo) * scale < cut) { order[t] = order[mid]; order[mid++] = f }
      }
    }
    if (mid === start || mid === end) mid = (start + end) >> 1  // all their middles in one place
    if (2 * nodes + 4 > kids.length) { const more = new Int32Array(2 * kids.length); more.set(kids); kids = more }
    kids[2 * node] = nodes; kids[2 * node + 1] = 0
    todo.push(nodes + 1, mid, end, depth + 1, nodes, start, mid, depth + 1)
    nodes += 2
  }
  // Each node's box, from its triangles' or its two children's, which come after it.
  const box = new Float32Array(6 * nodes)
  for (let node = nodes - 1; node >= 0; node--) {
    const first = kids[2 * node], n = kids[2 * node + 1]
    clear()
    if (n) for (let t = first; t < first + n; t++) grow(boxes, 6 * order[t])
    else if (first) { grow(box, 6 * first); grow(box, 6 * first + 6) }
    for (let k = 0; k < 6; k++) box[6 * node + k] = grown[k]
  }
  return { box, kids: kids.slice(0, 2 * nodes), deep }
}

// The nearest point to p on triangle f (Ericson, Real-Time Collision Detection, 5.1.5).
export function closestOnTriangle(p: V3, m: Mesh, f: number): V3 {
  const P = m.positions, F = m.indices
  const A: V3 = [P[3 * F[3 * f]], P[3 * F[3 * f] + 1], P[3 * F[3 * f] + 2]]
  const B: V3 = [P[3 * F[3 * f + 1]], P[3 * F[3 * f + 1] + 1], P[3 * F[3 * f + 1] + 2]]
  const C: V3 = [P[3 * F[3 * f + 2]], P[3 * F[3 * f + 2] + 1], P[3 * F[3 * f + 2] + 2]]
  const d = (u: V3, v: V3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const s = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
  const ab = s(B, A), ac = s(C, A), ap = s(p, A)
  const d1 = d(ab, ap), d2 = d(ac, ap)
  if (d1 <= 0 && d2 <= 0) return A
  const bp = s(p, B), d3 = d(ab, bp), d4 = d(ac, bp)
  if (d3 >= 0 && d4 <= d3) return B
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [A[0] + v * ab[0], A[1] + v * ab[1], A[2] + v * ab[2]] }
  const cp = s(p, C), d5 = d(ab, cp), d6 = d(ac, cp)
  if (d6 >= 0 && d5 <= d6) return C
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [A[0] + w * ac[0], A[1] + w * ac[1], A[2] + w * ac[2]] }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [B[0] + w * (C[0] - B[0]), B[1] + w * (C[1] - B[1]), B[2] + w * (C[2] - B[2])] }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den
  return [A[0] + ab[0] * v + ac[0] * w, A[1] + ab[1] * v + ac[1] * w, A[2] + ab[2] * v + ac[2] * w]
}
