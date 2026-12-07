// Twist (1.14): a look, not a printing aid. Cells of a Stretched remesh along Z lean round Z, on any model, round or
// not, with Aligned rows off.
//
// Stretched squeezes the model along Z by k and remeshes it evenly. Twist first turns each level slice of the model about
// Z by τ·(z − z0), z0 the bed. On a round wall of radius ρ, unrolled to (s round it, z up), that is the shear
// s' = s + τρ·z; the squeeze is z' = z/k. So the remesh is even under W = [[1, τρ], [0, 1/k]], and a cell is the image
// of an even one under W⁻¹: its shape is W⁻¹W⁻ᵀ = [[1 + τ²ρ²k², −τρk²], [−τρk², k²]]. A cell K times longer than wide,
// leaning β from upright, is G = I + (K² − 1)·e·eᵀ, e = (sin β, cos β), up to scale; matching the two (G = UUᵀ, U
// upper-triangular: a Cholesky factor with the axes reversed) gives τρ = −G₁₂/G₂₂ and k = G₂₂/K: a twist and a squeeze
// reach any lean and ratio, on one wall. A flat wall's plane ρ from the axis gets the same shear, but away from its
// nearest point to the axis, y along it, the turn also moves it out of its plane, by τy for each mm up, so there the
// squeeze is less and the cells lean more and are shorter (twistCell works it out on any face).
//
// τ turns the same per mm of height everywhere (a fixed pitch), so the lean is set for the widest wall, and narrower
// walls lean less (twistLeanAt). The cells are irregular, turned every way, and their lean makes one upper wall of each
// flatter, so many of their walls stay flatter than Self-supporting's angle at any stretch; Aligned rows with Spiral lay
// leaning cells that print. And the remesh's own unevenness (an even remesh's cells on walls come out about 1.2 times
// longer one way than the other) is close to a weak stretch: below TWIST_STEADY the lean wanders (up to 11° off at
// 1.5× on test cups and a box).
//
// The engine keeps much of its input's layout, and a CAD model's long slivers, turned by the twist, lean the cells their
// own way, so the model gets an even remesh at TWIST_PRE of the size first (its long slivers split, as Split long
// triangles first does). The remesh's points lie on that even mesh twisted; each goes back to the same barycentric spot
// on its own triangle, then to the nearest point of the model on a face turned the same way, so no point crosses a
// thin wall.
import { closestOnTriangle, FaceGrid } from './quality'
import type { Mesh } from './types'

const D = Math.PI / 180

// The lean's range, degrees: positive leans to the right on the side facing you (counterclockwise seen from above), as
// Spiral rows' Spiral does.
export const TWIST_RANGE: [number, number] = [-45, 45]
// The stretch from which the lean held within 4° (cylinders 50 and 80 mm across, a cup 110 mm across and a box; 10°, 20°
// and 30° set, at 2.5× and 3×).
export const TWIST_STEADY = 2.5
// The even remesh the model gets first, as a share of the triangle size.
export const TWIST_PRE = 0.5
// After the last twisted remesh (for tests): naive, how far its points would have been from where they went had they
// only been untwisted; lines, the farthest a point on a line moved onto the model's own (ontoLines).
export const twistStats = { naive: 0, lines: 0 }

// The squeeze k along Z and the shear τρ that make cells ratio times longer than wide, leaning lean degrees from upright
// (positive: toward counterclockwise round Z). across: how wide a cell comes out, against Stretched's at the same
// triangle size (the map's shorter axis).
export function twistFactors(ratio: number, lean: number): { squeeze: number; shear: number; across: number } {
  const K2 = ratio * ratio, b = lean * D
  const g12 = (K2 - 1) * Math.sin(b) * Math.cos(b), g22 = 1 + (K2 - 1) * Math.cos(b) ** 2
  const squeeze = g22 / ratio
  return { squeeze, shear: -g12 / g22, across: Math.sqrt(squeeze / ratio) }
}

// The long axis of a cell shape [[a, b], [b, c]] in (along, up): degrees from upright toward along, and long over short.
export function shapeAxes(a: number, b: number, c: number): { lean: number; ratio: number } {
  const th = Math.atan2(2 * b, a - c) / 2, mid = (a + c) / 2, half = Math.hypot((a - c) / 2, b)
  let lean = Math.atan2(Math.cos(th), Math.sin(th)) / D
  if (lean > 90) lean -= 180
  if (lean <= -90) lean += 180
  return { lean, ratio: Math.sqrt((mid + half) / Math.max(1e-12, mid - half)) }
}

// The lean and ratio of cells on a face through (x, y), level offsets from the line, with unit normal n, when the twist
// is t on a wall widest from the line; as if they pointed up before the twist, so their rows are level (the Overhang
// view's reading: exact on round walls, and not the best case once cells lean, so it is the stricter). The
// remesh is even in the metric M the twist's differential gives on the face, so a cell's shape is M⁻¹, in (along the
// face's level line, counterclockwise round the line; up the face). The lean is from upright, positive counterclockwise.
export function twistCell(t: { shear: number; squeeze: number }, widest: number, x: number, y: number, n: [number, number, number]): { lean: number; ratio: number } {
  const rate = widest > 0 ? t.shear / widest : 0, lh = Math.hypot(n[0], n[1])
  // Level along the face (counterclockwise round the line), and up it.
  let l = lh > 1e-12 ? [-n[1] / lh, n[0] / lh, 0] : [1, 0, 0]
  if (l[0] * -y + l[1] * x < 0) l = [-l[0], -l[1], 0]
  const u = [-n[2] * n[0], -n[2] * n[1], 1 - n[2] * n[2]], lu = Math.hypot(u[0], u[1], u[2]) || 1
  for (let k = 0; k < 3; k++) u[k] /= lu
  // The forward map's differential, its turn left out (lengths and angles don't change with it).
  const J = (v: number[]) => [v[0] - v[2] * rate * y, v[1] + v[2] * rate * x, v[2] / t.squeeze]
  const a = J(l), b = J(u), dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const m11 = dot(a, a), m12 = dot(a, b), m22 = dot(b, b)
  return shapeAxes(m22, -m12, m11)
}

// The lean and ratio of cells on an upright wall rho from the line, along mm from its nearest point to it, when the twist
// is set to lean on the widest wall, widest from it: the shear grows with the distance, the squeeze is the same
// everywhere on a round wall, and less toward a flat wall's ends.
export function twistLeanAt(ratio: number, lean: number, rho: number, widest: number, along = 0): { lean: number; ratio: number } {
  return twistCell(twistFactors(ratio, lean), widest, rho, along, [1, 0, 0])
}

// Where the twist turns about and how far its walls are from that line: the vertical line through the middle of the
// model's box, from its lowest point; each wall face within 45° of upright, its plane's distance from the line,
// measured level (a round wall's radius, a flat wall's distance in). ends: how far the widest walls' points reach along
// them from their nearest point to the line (a box's half side; next to none on a round wall). null when the model has
// no such face.
export type TwistRadii = { cx: number; cy: number; z0: number; widest: number; narrowest: number; ends: number }
export function twistRadii(m: Mesh): TwistRadii | null {
  const P = m.positions, F = m.indices
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]) }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  let widest = 0, narrowest = Infinity
  const walls: [number, number][] = []
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0], ln = Math.hypot(nx, ny, nz), lh = Math.hypot(nx, ny)
    if (!ln || lh / ln < Math.SQRT1_2) continue
    const rho = Math.abs(((P[a] + P[b] + P[c]) / 3 - cx) * nx / lh + ((P[a + 1] + P[b + 1] + P[c + 1]) / 3 - cy) * ny / lh)
    widest = Math.max(widest, rho); narrowest = Math.min(narrowest, rho)
    walls.push([f, rho])
  }
  let ends = 0
  for (const [f, rho] of walls) if (rho >= 0.98 * widest) for (let q = 0; q < 3; q++) {
    const v = 3 * F[f + q], r2 = (P[v] - cx) ** 2 + (P[v + 1] - cy) ** 2
    ends = Math.max(ends, Math.sqrt(Math.max(0, r2 - rho * rho)))
  }
  return widest > 0 ? { cx, cy, z0, widest, narrowest, ends } : null
}

export type TwistMap = { cx: number; cy: number; z0: number; rate: number; squeeze: number; radius: number; across: number }

// The twist that makes cells ratio long leaning lean on the model's widest wall (or one radius from the axis).
export function twistMap(m: Mesh, ratio: number, lean: number, radius?: number): TwistMap {
  const r = twistRadii(m), t = twistFactors(ratio, lean)
  let cx = r?.cx ?? 0, cy = r?.cy ?? 0, z0 = r?.z0 ?? 0
  if (!r) { const P = m.positions; let lo = Infinity; for (let i = 2; i < P.length; i += 3) lo = Math.min(lo, P[i]); z0 = Number.isFinite(lo) ? lo : 0; cx = 0; cy = 0 }
  const R = radius ?? r?.widest ?? 0
  return { cx, cy, z0, rate: R ? t.shear / R : 0, squeeze: t.squeeze, radius: R, across: t.across }
}

// The model as the remesh sees it: each level slice turned by rate·(z − z0), then squeezed along Z.
export function twistForward(positions: Float64Array, t: TwistMap): Float64Array {
  const out = new Float64Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] - t.cx, y = positions[i + 1] - t.cy, h = positions[i + 2] - t.z0, a = t.rate * h, c = Math.cos(a), s = Math.sin(a)
    out[i] = t.cx + c * x - s * y; out[i + 1] = t.cy + s * x + c * y; out[i + 2] = t.z0 + h / t.squeeze
  }
  return out
}

// The exact inverse of twistForward, for a point anywhere (not only on the model).
export function twistBack(positions: Float64Array, t: TwistMap): Float64Array {
  const out = new Float64Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] - t.cx, y = positions[i + 1] - t.cy, h = (positions[i + 2] - t.z0) * t.squeeze, a = -t.rate * h, c = Math.cos(a), s = Math.sin(a)
    out[i] = t.cx + c * x - s * y; out[i + 1] = t.cy + s * x + c * y; out[i + 2] = t.z0 + h
  }
  return out
}

// Points remeshed on work (the model twisted, same triangles as model) put back on model: the nearest triangle of work,
// the same barycentric spot on model's triangle. faces: the triangle each went to; far: the farthest a point was from
// work (the engine projects onto it, so this is rounding unless it strayed).
export function backOnModel(points: Float64Array, work: Mesh, model: Mesh): { positions: Float64Array; faces: Int32Array; far: number } {
  const grid = new FaceGrid(work), W = work.positions, M = model.positions, F = work.indices
  const out = new Float64Array(points.length), faces = new Int32Array(points.length / 3)
  let far = 0
  for (let i = 0; i < points.length; i += 3) {
    const p: [number, number, number] = [points[i], points[i + 1], points[i + 2]]
    const { face, distance } = grid.nearest(p)
    far = Math.max(far, distance)
    faces[i / 3] = face
    const q = closestOnTriangle(p, work, face), [a, b, c] = [F[3 * face], F[3 * face + 1], F[3 * face + 2]]
    const [l0, l1, l2] = barycentric(q, W, a, b, c)
    for (let k = 0; k < 3; k++) out[i + k] = l0 * M[3 * a + k] + l1 * M[3 * b + k] + l2 * M[3 * c + k]
  }
  return { positions: out, faces, far }
}

// Each point moved to the nearest point of model on a face turned within 90° of the way its own face of from turns,
// within reach (it is already on from, a close copy of model); with none, the nearest point of any face.
export function ontoModel(points: Float64Array, model: Mesh, from?: { mesh: Mesh; faces: Int32Array }, reach = Infinity): Float64Array {
  const grid = new FaceGrid(model), out = new Float64Array(points.length), N = from ? faceNormals(from.mesh) : null, NM = from ? faceNormals(model) : null
  for (let i = 0; i < points.length; i += 3) {
    const p: [number, number, number] = [points[i], points[i + 1], points[i + 2]]
    let face = -1
    if (from && N && NM) {
      const g = from.faces[i / 3], n = [N[3 * g], N[3 * g + 1], N[3 * g + 2]]
      face = grid.nearestWhere(p, f => NM[3 * f] * n[0] + NM[3 * f + 1] * n[1] + NM[3 * f + 2] * n[2] > 0, reach).face
    }
    if (face < 0) face = grid.nearest(p).face
    const q = closestOnTriangle(p, model, face)
    out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]
  }
  return out
}

// Points on the remesh's lines back onto the model's own: sharp edges, CAD borders and rims that aren't level are
// curves in the twisted model, which the remesh follows by chords, so its points there come back up to 0.06 mm off
// (an 80 mm box's upright edges at 17.5 mm and 30°). lines: pairs of the model's points; each point goes to the
// nearest point of the nearest line within reach, and stays as it is with none.
export function ontoLines(positions: Float64Array, points: Iterable<number>, model: Mesh, lines: Uint32Array, reach: number): number {
  const P = model.positions, cell = Math.max(reach, 1e-9), grid = new Map<string, number[]>()
  const key = (i: number, j: number, k: number) => `${i},${j},${k}`
  for (let s = 0; s < lines.length; s += 2) {
    const a = 3 * lines[s], b = 3 * lines[s + 1], lo = [0, 1, 2].map(k => Math.floor((Math.min(P[a + k], P[b + k]) - reach) / cell)), hi = [0, 1, 2].map(k => Math.floor((Math.max(P[a + k], P[b + k]) + reach) / cell))
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
      const list = grid.get(key(i, j, k))
      if (list) list.push(s); else grid.set(key(i, j, k), [s])
    }
  }
  let moved = 0
  for (const v of points) {
    const p = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]], list = grid.get(key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)))
    if (!list) continue
    let best = reach, q: number[] | null = null
    for (const s of list) {
      const a = 3 * lines[s], b = 3 * lines[s + 1], d = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      const t = dd > 0 ? Math.min(1, Math.max(0, ((p[0] - P[a]) * d[0] + (p[1] - P[a + 1]) * d[1] + (p[2] - P[a + 2]) * d[2]) / dd)) : 0
      const c = [P[a] + t * d[0], P[a + 1] + t * d[1], P[a + 2] + t * d[2]], far = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])
      if (far <= best) { best = far; q = c }
    }
    if (q) { moved = Math.max(moved, best); positions[3 * v] = q[0]; positions[3 * v + 1] = q[1]; positions[3 * v + 2] = q[2] }
  }
  return moved
}

function faceNormals(m: Mesh): Float64Array {
  const P = m.positions, F = m.indices, out = new Float64Array(F.length)
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]) || 1
    out[f] = n[0] / l; out[f + 1] = n[1] / l; out[f + 2] = n[2] / l
  }
  return out
}

function barycentric(q: [number, number, number], P: Float64Array, a: number, b: number, c: number): [number, number, number] {
  const u = [P[3 * b] - P[3 * a], P[3 * b + 1] - P[3 * a + 1], P[3 * b + 2] - P[3 * a + 2]]
  const v = [P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]]
  const w = [q[0] - P[3 * a], q[1] - P[3 * a + 1], q[2] - P[3 * a + 2]]
  const d = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
  const uu = d(u, u), uv = d(u, v), vv = d(v, v), wu = d(w, u), wv = d(w, v), den = uu * vv - uv * uv
  if (!den) return [1, 0, 0]
  const l1 = (vv * wu - uv * wv) / den, l2 = (uu * wv - uv * wu) / den
  return [1 - l1 - l2, l1, l2]
}

// The cells' mean shape on some faces: lean, degrees from upright toward counterclockwise round the line (cx, cy), and
// ratio, long over short. Each triangle's shape is T·Tᵀ, T its affine map from an equilateral triangle (the same for
// any corner order), scaled to unit determinant and weighted by area; the dual cells have the same shape. Faces within
// 10° of level have no up direction and are left out; keep(face, degrees from level) picks the rest.
export function cellShape(m: Mesh, cx: number, cy: number, keep: (f: number, tilt: number) => boolean): { lean: number; ratio: number; faces: number } {
  const P = m.positions, F = m.indices, r3 = Math.sqrt(3)
  let sa = 0, sb = 0, sc = 0, faces = 0
  for (let f = 0; f < F.length / 3; f++) {
    const a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], ln = Math.hypot(n[0], n[1], n[2])
    if (!ln) continue
    for (let k = 0; k < 3; k++) n[k] /= ln
    const tilt = Math.acos(Math.min(1, Math.abs(n[2]))) / D
    if (tilt < 10 || !keep(f, tilt)) continue
    const u = [-n[2] * n[0], -n[2] * n[1], 1 - n[2] * n[2]], lu = Math.hypot(u[0], u[1], u[2])
    for (let k = 0; k < 3; k++) u[k] /= lu
    const t = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    const rx = (P[a] + P[b] + P[c]) / 3 - cx, ry = (P[a + 1] + P[b + 1] + P[c + 1]) / 3 - cy
    if (t[0] * -ry + t[1] * rx < 0) for (let k = 0; k < 3; k++) t[k] = -t[k]
    const dt = (e: number[]) => e[0] * t[0] + e[1] * t[1] + e[2] * t[2], du = (e: number[]) => e[0] * u[0] + e[1] * u[1] + e[2] * u[2]
    // T = E·R⁻¹, R the equilateral triangle's edges (1, 0) and (½, √3/2).
    const E = [[dt(e1), dt(e2)], [du(e1), du(e2)]]
    const T = [[E[0][0], (2 * E[0][1] - E[0][0]) / r3], [E[1][0], (2 * E[1][1] - E[1][0]) / r3]]
    const det = Math.abs(T[0][0] * T[1][1] - T[0][1] * T[1][0])
    if (!det) continue
    const area = ln / 2
    sa += area * (T[0][0] ** 2 + T[0][1] ** 2) / det
    sb += area * (T[0][0] * T[1][0] + T[0][1] * T[1][1]) / det
    sc += area * (T[1][0] ** 2 + T[1][1] ** 2) / det
    faces++
  }
  return { ...shapeAxes(sa, sb, sc), faces }
}
