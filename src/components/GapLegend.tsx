// The Gap view's legend: the colour scale in mm, how far the remesh strays at most and how many triangles stray past the
// 0.05 mm print tolerance, and the gap under the pointer.
import { GAP_STOPS, GAP_TOLERANCE } from './gap'
import { useHoverFace } from './hover'

const TOP = GAP_STOPS[GAP_STOPS.length - 1][0]
const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 3, minimumFractionDigits: x < 0.1 ? 3 : 2 })

export function GapLegend({ gaps }: { gaps: Float32Array | null }) {
  const hover = useHoverFace()
  if (!gaps) return <figure className="gap-legend glass"><p className="hint">Remesh first: the Gap view colours each new triangle by how far it sits from the model before the remesh, edits included.</p></figure>
  let most = 0, over = 0
  for (const g of gaps) { if (g > most) most = g; if (g > GAP_TOLERANCE) over++ }
  const ramp = `linear-gradient(to right, ${GAP_STOPS.map(([g, c]) => `${c} ${(g / TOP) * 100}%`).join(', ')})`
  return <figure className="gap-legend glass" aria-label="Gap scale">
    <div className="gap-ramp" style={{ background: ramp }} aria-hidden="true" />
    <div className="gap-ticks" aria-hidden="true">{[0, GAP_TOLERANCE, 0.1, TOP].map(t => <span key={t} style={{ left: `${(t / TOP) * 100}%` }}>{t === TOP ? `${t}+` : t}</span>)}</div>
    <figcaption>
      <span>Gap from the model before the remesh, in mm, measured at 7 points on each triangle. Farthest {fmt(most)} mm; {over ? `${over.toLocaleString('en-US')} triangle${over === 1 ? '' : 's'} over ${GAP_TOLERANCE} mm` : `none over ${GAP_TOLERANCE} mm`}.</span>
      <span className="gap-here" aria-live="polite">{hover != null && hover < gaps.length ? `Here ${fmt(gaps[hover])} mm` : 'Point at the model to read a gap.'}</span>
    </figcaption>
  </figure>
}
