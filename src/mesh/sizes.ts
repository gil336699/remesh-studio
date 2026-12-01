// Painted sizes for a Graded remesh. Each face has a level: each step down halves its size, each step up doubles it.
// The engine takes a factor per point: 2 to the mean level of the point's faces, so a painted area's border steps
// halfway and the remesh grades across it.
import type { Mesh } from './types'

export function pointFactors(m: Mesh, levels: Int8Array): Float64Array | null {
  if (!levels.some(l => l)) return null
  const n = m.positions.length / 3, sum = new Float64Array(n), cnt = new Uint32Array(n)
  for (let f = 0; f < levels.length; f++) for (let k = 0; k < 3; k++) { const v = m.indices[3 * f + k]; sum[v] += levels[f]; cnt[v]++ }
  const out = new Float64Array(n)
  for (let v = 0; v < n; v++) out[v] = 2 ** (cnt[v] ? sum[v] / cnt[v] : 0)
  return out
}

// Points the model had keep their factor; points added after them (splits before the remesh put new points at the
// end, on edges) take the mean of their neighbours that have one, spreading inward until all do.
export function extendFactors(m: Mesh, factor: Float64Array): Float64Array {
  const n = m.positions.length / 3, n0 = factor.length
  if (n === n0) return factor
  const out = new Float64Array(n)
  out.set(factor)
  const known = new Uint8Array(n).fill(1, 0, n0)
  for (let pass = 0; pass < 64; pass++) {
    const sum = new Float64Array(n), cnt = new Uint32Array(n)
    for (let f = 0; f < m.indices.length; f += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const u = m.indices[f + a], v = m.indices[f + b]
      if (u !== v && !known[u] && known[v]) { sum[u] += out[v]; cnt[u]++ }
    }
    let left = 0
    for (let v = n0; v < n; v++) if (!known[v]) { if (cnt[v]) { out[v] = sum[v] / cnt[v]; known[v] = 1 } else left++ }
    if (!left) break
  }
  for (let v = n0; v < n; v++) if (!known[v]) out[v] = 1
  return out
}
