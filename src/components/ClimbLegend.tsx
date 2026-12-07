// The Overhang view's legend: what each colour means, the share of the surface in each, and the face under the pointer:
// how far it leans, the stretch upright cells need there to climb at the Least angle, and the stretch they have. With
// Aligned rows, the cells do point up and their rows are taller where the wall leans, and under the printable rule
// (1.10) their points come closer where taller rows aren't enough; if Aligned rows can't be used on this model, it says
// why (alignedWhyNot) and shows the remesh without them. In spiral rows (1.11) the cells lean from upright, and faces
// too flat for that lean show red too. With Twist (1.14, look only) they lean as the twist makes them, read in level rows.
import { ruleReachFrom, spiralReach, spiralReachFrom } from '../mesh/aligned'
import type { ViewMesh } from '../worker/messages'
import { type Climb, CLIMB_COLOURS, type ClimbFaces } from './climb'
import { useHoverFace } from './hover'

const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`
const deg = (x: number) => `${(Math.round(x * 10) / 10).toLocaleString('en-US')}°`
const times = (x: number) => `${x.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: x < 10 ? 2 : 0 })}×`

export function ClimbLegend({ view, climb, faces: c, alignedWhyNot = null }: { view: ViewMesh | null; climb: Climb; faces: ClimbFaces | null; alignedWhyNot?: string | null }) {
  const hover = useHoverFace()
  if (!view || !c) return <figure className="gap-legend glass"><p className="hint">Open a model first.</p></figure>
  const total = c.area.reduce((a, b) => a + b, 0) || 1
  const spiral = climb.aligned && climb.spiral ? Math.abs(climb.spiral) : 0
  const twist = !climb.aligned && climb.twist?.lean && climb.stretch && climb.stretch.ratio > 1 ? Math.abs(climb.twist.lean) : 0
  const stretch = climb.stretch && climb.stretch.ratio > 1 ? `the ${climb.stretch.ratio}× stretch along ${climb.stretch.axis.toUpperCase()}${climb.stretch.angle ? ` turned ${climb.stretch.angle}°` : ''}` : 'no stretch'
  const rows: [string, string, number][] = [
    [CLIMB_COLOURS.covered, climb.aligned ? `Enough in Aligned rows, at best, with ${stretch}` : twist ? `Enough in level rows, with ${stretch} and the ${twist}° twist` : `Enough if cells point up, with ${stretch}`, c.area[1]],
    [CLIMB_COLOURS.little, `Needs more stretch${c.most > 0 && Number.isFinite(c.most) ? `, up to ${times(c.most)}` : ''}`, c.area[2]],
    [CLIMB_COLOURS.flat, `Flatter than ${climb.angle}°${spiral ? `, or than a ${spiral}° lean lets cells climb at it` : twist ? ', or than the twisted cells’ lean lets them climb at it' : ''}: struts bridge or need supports`, c.area[3]],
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
    if (k === 3) return spiral && lean(hover) > climb.angle ? `Here: ${l}, too flat for cells leaning ${spiral}° to climb at ${climb.angle}°.` : twist && lean(hover) > climb.angle ? `Here: ${l}, too flat for the twisted cells’ lean to climb at ${climb.angle}°.` : `Here: ${l}, flatter than ${climb.angle}°.`
    if (twist) return `Here: ${l}; twisted cells in level rows need ${times(c.need[hover])}, have ${times(c.have[hover])}.`
    if (c.rows) return `Here: ${l}; cells need ${times(c.need[hover])}, Aligned rows give ${times(c.have[hover])}${c.rows[hover] > 1.005 ? `, rows ${times(c.rows[hover])} taller` : ''}${c.closer && c.closer[hover] > 1.005 ? `, points ${times(c.closer[hover])} closer` : ''}.`
    return `Here: ${l}; upright cells need ${times(c.need[hover])}, have ${times(c.have[hover])}.`
  })() : 'Point at or tap the model to read a face.'
  const leaning = spiral ? ` In spiral rows the cells lean ${spiral}° from upright, so they stack in lines winding round the wall, and one of each cell’s upper walls is flatter for it: they need more stretch than upright cells, and on faces leaning less than ${deg(spiralReach(climb.angle, spiral))} from level none is enough.` : ''
  const cells = (climb.aligned && climb.rule
    ? `Aligned rows lay the cells pointing up and follow Self-supporting’s rule: rows are made taller where the wall leans, up to 3 times, and where that isn’t enough their points come closer, so their walls climb at ${climb.rule.angle}° on faces leaning more than ${deg(spiral ? spiralReachFrom(climb.rule.angle, spiral) : ruleReachFrom(climb.rule.angle))} from level. Nearer ${climb.rule.angle}°, walls would have to run almost straight up the surface, too close together to pipe, so those faces need more. Where the profile curves tightly, rows are made less tall to stay near it and points come closer instead. Where neighbouring rings differ in count a few walls lie level, bridges if short and held at both ends, and some slanted walls fall a degree or two short, so some struts show red even on green faces.`
    : climb.aligned
    ? 'Aligned rows lay the cells pointing up, and make rows taller where the wall leans, up to twice, so their walls climb as on an upright wall until the wall leans too far. Where the profile curves tightly, rows are made less tall to stay near it, where neighbouring rings differ in count a few walls lie level, and on steeply narrowing walls some fall a degree or two short, so some struts stay flatter even on green faces.'
    : twist
    ? `Twist is a look, not a printing aid. The remesh is even on the model twisted; if its cells pointed up there, they would come back in level rows, leaning ${twist}° on the widest wall, less on narrower ones and more toward a flat wall’s ends, with one of each cell’s upper walls the flatter for it. They don’t point up: the remesh turns its cells every way, so many walls stay flatter than ${climb.angle}° even on green faces. For spirals that print, on round models, use Aligned rows with Spiral (under Stretched in the Remesh tab).`
    : 'Pointing up is the best case, and the remesh turns its cells every way, so some walls stay flatter even on green faces. On round models, Aligned rows (under Stretched in the Remesh tab) point them up.') + leaning
  return <figure className="gap-legend glass" aria-label="Overhang key" data-tip={`Where a scaffold’s cells can climb at the Least angle, ${climb.angle}°, so they print without supports. A strut can’t climb more steeply than the surface it lies on, so on red faces nothing can: struts there print as bridges or need supports. Elsewhere, cells pointing up (a corner at the top, walls straight up and at 30° to level) need stretching up the surface, more as it gets flatter: at 45°, 1.73× on an upright wall, 2.45× on a face at 60° to level. ${cells} Self-supporting checks the struts: short flat ones print as bridges, and the rest show red; Arches and easing can steepen them, but not on red faces.`}>
    {alignedWhyNot && <p className="hint climb-note">Shown without Aligned rows. {alignedWhyNot.replace(/ Turn Aligned rows off for this model\.$/, '')}</p>}
    <ul className="climb-key">
      {rows.map(([colour, text, a]) => <li key={text}><span className="climb-swatch" style={{ background: colour }} aria-hidden="true" />{text}<b>{pct(a / total)}</b></li>)}
    </ul>
    <figcaption><span className="gap-here" aria-live="polite">{here}</span></figcaption>
  </figure>
}
