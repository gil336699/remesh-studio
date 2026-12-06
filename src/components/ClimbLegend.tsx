// The Overhang view's legend: what each colour means, the share of the surface in each, and the face under the pointer:
// how far it leans, the stretch upright cells need there to climb at the Least angle, and the stretch they have.
import type { ViewMesh } from '../worker/messages'
import { type Climb, CLIMB_COLOURS, type ClimbFaces } from './climb'
import { useHoverFace } from './hover'

const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`
const times = (x: number) => `${x.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: x < 10 ? 2 : 0 })}×`

export function ClimbLegend({ view, climb, faces: c }: { view: ViewMesh | null; climb: Climb; faces: ClimbFaces | null }) {
  const hover = useHoverFace()
  if (!view || !c) return <figure className="gap-legend glass"><p className="hint">Open a model first.</p></figure>
  const total = c.area.reduce((a, b) => a + b, 0) || 1
  const stretch = climb.stretch && climb.stretch.ratio > 1 ? `the ${climb.stretch.ratio}× stretch along ${climb.stretch.axis.toUpperCase()}${climb.stretch.angle ? ` turned ${climb.stretch.angle}°` : ''}` : 'no stretch'
  const rows: [string, string, number][] = [
    [CLIMB_COLOURS.covered, `Enough if cells point up, with ${stretch}`, c.area[1]],
    [CLIMB_COLOURS.little, `Needs more stretch${c.most > 0 && Number.isFinite(c.most) ? `, up to ${times(c.most)}` : ''}`, c.area[2]],
    [CLIMB_COLOURS.flat, `Flatter than ${climb.angle}°: struts bridge or need supports`, c.area[3]],
    [CLIMB_COLOURS.bed, 'On the bed', c.area[0]],
  ]
  const lean = (f: number) => {
    const P = view.positions, F = view.indices, a = 3 * F[3 * f], b = 3 * F[3 * f + 1], e = 3 * F[3 * f + 2]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[e] - P[a], vy = P[e + 1] - P[a + 1], vz = P[e + 2] - P[a + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    return (Math.acos(Math.min(1, Math.abs(nz) / (Math.hypot(nx, ny, nz) || 1))) * 180) / Math.PI
  }
  const here = hover != null && hover < c.kind.length ? (() => {
    const k = c.kind[hover], l = `leans ${Math.round(lean(hover))}° from level`
    if (k === 0) return `Here: on the bed.`
    if (k === 3) return `Here: ${l}, flatter than ${climb.angle}°.`
    return `Here: ${l}; upright cells need ${times(c.need[hover])}, have ${times(c.have[hover])}.`
  })() : 'Point at or tap the model to read a face.'
  return <figure className="gap-legend glass" aria-label="Overhang key" data-tip={`Where a scaffold’s cells can climb at the Least angle, ${climb.angle}°, so they print without supports. A strut can’t climb more steeply than the surface it lies on, so on red faces nothing can: struts there print as bridges or need supports. Elsewhere, cells pointing up (a corner at the top, walls straight up and at 30° to level) need stretching up the surface, more as it gets flatter: at 35°, 1.21× on an upright wall, 1.53× on a face at 60° to level. Pointing up is the best case, and the remesh turns its cells every way, so some walls stay flatter even on green faces. Self-supporting steepens struts still too flat with arches and eased joints, but not on red faces.`}>
    <ul className="climb-key">
      {rows.map(([colour, text, a]) => <li key={text}><span className="climb-swatch" style={{ background: colour }} aria-hidden="true" />{text}<b>{pct(a / total)}</b></li>)}
    </ul>
    <figcaption><span className="gap-here" aria-live="polite">{here}</span></figcaption>
  </figure>
}
