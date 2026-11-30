// How the view places a model: its centre and the scale that makes it unit-sized. Shared by the main view and the
// Compare view, so both draw the same model in the same place.
import type { ViewMesh } from '../worker/messages'

export type Frame = { center: number[]; scale: number }
export function frameOf(v: ViewMesh): Frame {
  const P = v.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]) }
  const c = lo.map((l, i) => (l + hi[i]) / 2)
  let r = 0
  for (let i = 0; i < P.length; i += 3) r = Math.max(r, Math.hypot(P[i] - c[0], P[i + 1] - c[1], P[i + 2] - c[2]))
  return { center: c, scale: 1 / (r || 1) }
}

