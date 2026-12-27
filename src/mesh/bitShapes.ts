// Small shapes and settings for samebits.test.ts, chosen to be hard on the engine's search for the nearest triangle:
// points as near to one triangle as to another (grids), needle-thin triangles, thin walls, holes and rims.
// Made with + − × ÷ and √ only, which every CPU rounds the same way (Math.sin and Math.cos differ between Apple and
// Intel chips), so one set of fingerprints holds everywhere.
import { clean } from './clean'
import { fnv } from './hash'
import type { RemeshResult, RemeshSettings } from './remesh'
import { cadBox } from './samples'
import type { Mesh } from './types'

export type BitCase = { mesh: Mesh; settings: RemeshSettings; keep: Uint8Array | null }

function rng(seed: number) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 } }

// A ball made from an octahedron, each face split into k² triangles.
export function ball(r = 30, k = 4): Mesh {
  const V = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], P: number[] = [], I: number[] = [], at = new Map<string, number>()
  const point = (x: number, y: number, z: number) => {
    const key = `${x},${y},${z}`, had = at.get(key)
    if (had !== undefined) return had
    const l = r / Math.sqrt(x * x + y * y + z * z), i = P.length / 3
    P.push(x * l, y * l, z * l); at.set(key, i)
    return i
  }
  for (const s of [1, -1]) for (let q = 0; q < 4; q++) {
    const a = V[q], b = V[(q + 1) % 4]
    const p = (i: number, j: number) => point(a[0] * i + b[0] * j, a[1] * i + b[1] * j, s * (k - i - j))
    const tri = (u: number, v: number, w: number) => { if (s > 0) I.push(u, v, w); else I.push(u, w, v) }
    for (let i = 0; i < k; i++) for (let j = 0; i + j < k; j++) {
      tri(p(i, j), p(i + 1, j), p(i, j + 1))
      if (i + j < k - 1) tri(p(i + 1, j), p(i + 1, j + 1), p(i, j + 1))
    }
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
}

// A closed slab over the grid lines xs by ys, t thick, bent into a saddle.
export function slab(xs: number[], ys: number[], t: number, bend = 0): Mesh {
  const n = xs.length, m = ys.length, P: number[] = [], I: number[] = [], at = (s: number, i: number, j: number) => s * n * m + j * n + i
  for (const s of [0, 1]) for (const y of ys) for (const x of xs) P.push(x, y, bend * (x * x - y * y) / 1000 + s * t)
  const quad = (a: number, b: number, c: number, d: number) => I.push(a, b, c, a, c, d)
  for (let j = 0; j + 1 < m; j++) for (let i = 0; i + 1 < n; i++) {
    quad(at(1, i, j), at(1, i + 1, j), at(1, i + 1, j + 1), at(1, i, j + 1))
    quad(at(0, i, j), at(0, i, j + 1), at(0, i + 1, j + 1), at(0, i + 1, j))
  }
  for (let i = 0; i + 1 < n; i++) { quad(at(0, i, 0), at(0, i + 1, 0), at(1, i + 1, 0), at(1, i, 0)); quad(at(0, i + 1, m - 1), at(0, i, m - 1), at(1, i, m - 1), at(1, i + 1, m - 1)) }
  for (let j = 0; j + 1 < m; j++) { quad(at(0, n - 1, j), at(0, n - 1, j + 1), at(1, n - 1, j + 1), at(1, n - 1, j)); quad(at(0, 0, j + 1), at(0, 0, j), at(1, 0, j), at(1, 0, j + 1)) }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
}

// The mesh with needles let in: the edges picked get a point near their middle, off the line by a share off of their
// length, so a triangle that flat lies along each. CAD exports have them where a point sits on another face's edge.
export function needles(m: Mesh, pick: (edge: number) => number): Mesh {
  const P = Array.from(m.positions), I: number[] = []
  for (let f = 0; f < m.indices.length; f += 3) {
    const [a, b, c] = m.indices.subarray(f, f + 3), off = pick(f / 3)
    if (!off) { I.push(a, b, c); continue }
    const v = P.length / 3
    for (let k = 0; k < 3; k++) { const mid = 0.47 * P[3 * a + k] + 0.53 * P[3 * b + k]; P.push(mid + off * (P[3 * c + k] - mid)) }
    I.push(a, v, c, v, b, c, a, b, v)
  }
  return { positions: Float64Array.from(P), indices: Uint32Array.from(I) }
}

// The mesh without the triangles whose middle is above a tilted plane, which leaves a jagged rim.
function below(m: Mesh, z: number): Mesh {
  const P = m.positions, I: number[] = []
  for (let f = 0; f < m.indices.length; f += 3) { const [a, b, c] = m.indices.subarray(f, f + 3); if (P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2] + 0.4 * (P[3 * a] + P[3 * b] + P[3 * c]) < 3 * z) I.push(a, b, c) }
  return clean({ positions: P, indices: Uint32Array.from(I) }).mesh
}

const steps = (n: number, w: number) => Array.from({ length: n + 1 }, (_, i) => (w * i) / n - w / 2)

// A random shape and random settings, the same for the same seed. null if the shape comes out unusable.
export function randomCase(seed: number, thin = 0): BitCase | null {
  const R = rng(seed * 7919 + 13), pick = <T>(l: T[]) => l[Math.floor(R() * l.length)]
  const uneven = (n: number, w: number) => { const x = [0]; for (let i = 0; i < n; i++) x.push(x[i] + (R() < 0.3 ? 1e-4 : 0.05 + R())); return x.map(v => (v * w) / x[n] - w / 2) }
  const m = pick<() => Mesh>([
    () => ball(20 + 15 * R(), 1 + Math.floor(R() * 5)),
    () => slab(steps(1 + Math.floor(R() * 8), 50), steps(1 + Math.floor(R() * 8), 40), 0.1 + 20 * R(), 10 * R()),
    () => slab(uneven(3 + Math.floor(R() * 6), 50), uneven(3 + Math.floor(R() * 6), 40), 0.3 + 10 * R(), 10 * R()),
  ])()
  let P = Float64Array.from(m.positions), I = Array.from(m.indices)
  const jitter = pick([0, 0, 1e-7, 1e-3, 0.3])
  if (jitter) P = P.map(x => x + jitter * (R() - 0.5))
  if (R() < 0.4) { const k = pick([5, 2, 1, 0.5]); P = P.map(x => Math.round(x / k) * k) }
  if (R() < 0.3) { const k = pick([0.01, 0.1, 3]), a = Math.floor(R() * 3); P = P.map((x, i) => (i % 3 === a ? x * k : x)) }
  if (R() < 0.3) P = P.map(Math.fround)
  if (thin) { const n = needles({ positions: P, indices: Uint32Array.from(I) }, () => (R() < 0.4 ? thin * (0.1 + R()) : 0)); P = Float64Array.from(n.positions); I = Array.from(n.indices) }
  if (R() < 0.3) { const drop = 0.05 + 0.2 * R(), J: number[] = []; for (let f = 0; f < I.length; f += 3) if (R() > drop) J.push(I[f], I[f + 1], I[f + 2]); I = J }
  let mesh: Mesh
  try { mesh = clean({ positions: P, indices: Uint32Array.from(I) }).mesh } catch { return null }
  if (mesh.indices.length < 12) return null
  let lo = Infinity, hi = -Infinity
  for (const x of mesh.positions) { lo = Math.min(lo, x); hi = Math.max(hi, x) }
  const size = (hi - lo) * (0.06 + 0.15 * R()), nv = mesh.positions.length / 3
  const settings: RemeshSettings = { size, sharpAngle: pick([10, 30, 30, 60]), keepSharp: R() < 0.7, keepRims: R() < 0.7 }
  if (R() < 0.25) settings.graded = { minSize: size * (0.3 + 0.6 * R()), error: size * 0.02 * R() + 1e-4 }
  if (R() < 0.25) settings.stretch = { axis: pick(['x', 'y', 'z']), angle: 0, ratio: 1.2 + 2 * R() }
  let keep: Uint8Array | null = null
  if (R() < 0.2) {
    const z = lo + (hi - lo) * R()
    keep = Uint8Array.from({ length: nv }, (_, i) => (mesh.positions[3 * i + 2] < z ? 1 : 0))
    if (keep.every(k => k) || !keep.some(k => k)) keep = null
  }
  return { mesh, settings, keep }
}

// The cases samebits.test.ts holds to the fingerprints of the engine before the speed-ups of 1.14.1, by name. Each
// random one is there because an engine broken on purpose, in the way its line says, gives another result on it.
export async function bitCases(step: (name: string) => Promise<Mesh>): Promise<[string, BitCase][]> {
  const base = { sharpAngle: 30, keepSharp: true, keepRims: true }
  const low = (mesh: Mesh, share: number) => {
    let lo = Infinity, hi = -Infinity
    for (let i = 2; i < mesh.positions.length; i += 3) { lo = Math.min(lo, mesh.positions[i]); hi = Math.max(hi, mesh.positions[i]) }
    return Uint8Array.from({ length: mesh.positions.length / 3 }, (_, i) => (mesh.positions[3 * i + 2] <= lo + share * (hi - lo) ? 1 : 0))
  }
  const out: [string, BitCase][] = [], add = (name: string, mesh: Mesh, settings: Partial<RemeshSettings> & { size: number }, keep: Uint8Array | null = null) => out.push([name, { mesh, settings: { ...base, ...settings }, keep }])
  const box = slab(steps(1, 60), steps(1, 40), 30), wall = slab(steps(12, 60), steps(8, 40), 0.3, 8), round = ball(30, 6), bowl = below(ball(30, 8), 6)
  add('a ball', round, { size: 5 })
  add('a ball, graded', ball(30, 8), { size: 9, graded: { minSize: 3, error: 0.1 } })
  add('a ball, stretched', round, { size: 6, stretch: { axis: 'z', angle: 0, ratio: 2 } })
  add('a ball, its lower part kept', round, { size: 5 }, low(round, 0.4))
  add('a box', box, { size: 6 })
  add('a box, sharp edges off', box, { size: 6, keepSharp: false })
  add('a box on a grid, every face tied', slab(steps(10, 60), steps(10, 40), 30), { size: 6, keepSharp: false })
  add('an open CAD box', cadBox(80, 110), { size: 12 })
  add('a bowl with a jagged rim', bowl, { size: 5 })
  add('a bowl, rim free', bowl, { size: 5, keepRims: false })
  add('a bowl, rim still', bowl, { size: 5, sharpAngle: 60, slideRims: false })
  add('a thin wall', wall, { size: 4 })
  add('a thin wall, without its guard', wall, { size: 4, guard: false })
  add('a thin wall, graded', wall, { size: 6, graded: { minSize: 2, error: 0.02 } })
  const prism = await step('prism-a'), pen = await step('Vpenholder_2')
  add('a STEP prism', prism, { size: 4 })
  add('a STEP prism, its foot kept', prism, { size: 4 }, low(prism, 0.05))
  add('a STEP prism, CAD borders', prism, { size: 4, cadBorders: true })
  add('a STEP penholder', pen, { size: 8 })
  add('a STEP penholder, stretched', pen, { size: 12, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })
  const seeds: [string, number, number[]][] = [
    ['ties', 0, [206, 328, 402, 942, 1006, 1423]],          // the quick search trusted where another triangle is as near
    ['far sides', 0, [81]],                                 // part of the search tree left out
    ['facing', 0, [7, 104, 118, 242, 265]],                 // the thin-wall guard left out, or taken as settled
    ['needles', 1e-9, [70, 110, 168, 217]],                 // a needle's plane trusted
    ['flatter needles', 1e-11, [22, 27, 63, 99]],
  ]
  for (const [name, thin, list] of seeds) for (const seed of list) {
    const c = randomCase(seed, thin)
    if (c) out.push([`${name}, ${seed}`, c])
  }
  return out
}

// A result as text: its triangles, and a fingerprint of every bit of its points, triangles, sources and sharp edges.
export const bitsOf = (r: RemeshResult) => `${r.mesh.indices.length / 3} ${fnv(r.mesh.positions, r.mesh.indices, r.sources, r.features)}`
