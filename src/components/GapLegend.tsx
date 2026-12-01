// The Gap view's legend: the colour scale in mm, how far the remesh strays at most and how many triangles stray past the
// 0.05 mm print tolerance, and the gap under the pointer.
import { GAP_STOPS, GAP_TOLERANCE } from './gap'
import { useHoverFace } from './hover'

const TOP = GAP_STOPS[GAP_STOPS.length - 1][0]
const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 3, minimumFractionDigits: x < 0.1 ? 3 : 2 })

// why: why no gaps are shown: no remesh yet, the Edit tab (which shows the model), or Original on.
export function GapLegend({ gaps, why }: { gaps: Float32Array | null; why: 'none' | 'editing' | 'original' | null }) {
  const hover = useHoverFace()
  if (!gaps || why) return <figure className="gap-legend glass"><p className="hint">{why === 'editing' ? 'The Edit tab shows the model, which has no gaps. Leave it to see the remesh’s.' : why === 'original' ? 'Showing the model as opened. Turn Original off (G) to see the gaps.' : 'Remesh first: the Gap view colours each new triangle by how far it sits from the model before the remesh, edits included.'}</p></figure>
  let most = 0, over = 0
  for (const g of gaps) { if (g > most) most = g; if (g > GAP_TOLERANCE) over++ }
  const ramp = `linear-gradient(to right, ${GAP_STOPS.map(([g, c]) => `${c} ${(g / TOP) * 100}%`).join(', ')})`
  return <figure className="gap-legend glass" aria-label="Gap scale" data-tip="How far each new triangle sits from the model before the remesh, edits included, measured at its centre, edge midpoints and corners. Clay under 0.025 mm, light red at 0.05 mm, deep red from 0.2 mm.">
    <div className="gap-scale" aria-hidden="true">
      <div className="gap-ramp" style={{ background: ramp }} />
      <div className="gap-ticks">{[0, GAP_TOLERANCE, 0.1, TOP].map(t => <span key={t} style={{ left: `${(t / TOP) * 100}%` }}>{t === TOP ? `${t}+` : t}</span>)}</div>
    </div>
    <figcaption>
      <span>Gap in mm: farthest {fmt(most)} mm; {over ? `${over.toLocaleString('en-US')} triangle${over === 1 ? '' : 's'} over ${GAP_TOLERANCE} mm` : `none over ${GAP_TOLERANCE} mm`}.</span>
      <span className="gap-here" aria-live="polite">{hover != null && hover < gaps.length ? `Here ${fmt(gaps[hover])} mm` : 'Point at or tap the model to read a gap.'}</span>
    </figcaption>
  </figure>
}
