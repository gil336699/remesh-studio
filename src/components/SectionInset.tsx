// The Section view's drawing: the cut through the model at real scale, the model as opened in grey and the remesh in
// ink, flagged triangles heavier and red, with a 10 mm scale bar.
export function SectionInset({ original, result, label }: { original: Float32Array; result: Float32Array | null; label: string }) {
  const all = result ?? original
  let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const segs of [original, all]) for (let i = 0; i < segs.length; i += 5) {
    for (const [y, z] of [[segs[i], segs[i + 1]], [segs[i + 2], segs[i + 3]]]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  }
  const W = 260, H = 200, pad = 14
  if (!Number.isFinite(y0)) return <figure className="section-inset glass"><p className="hint">The cut misses the model. Move it with the slider.</p></figure>
  const k = Math.min((W - 2 * pad) / Math.max(1e-6, y1 - y0), (H - 2 * pad - 14) / Math.max(1e-6, z1 - z0))
  const X = (y: number) => pad + (y - y0) * k, Y = (z: number) => H - pad - 14 - (z - z0) * k
  const lines = (segs: Float32Array, stroke: string, width: number, onlyFlagged = false) => {
    const out = []
    for (let i = 0; i < segs.length; i += 5) {
      if (onlyFlagged && !segs[i + 4]) continue
      out.push(<line key={i} x1={X(segs[i])} y1={Y(segs[i + 1])} x2={X(segs[i + 2])} y2={Y(segs[i + 3])} stroke={stroke} strokeWidth={width} strokeLinecap="round" />)
    }
    return out
  }
  return <figure className="section-inset glass">
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Section through the model. ${label}`}>
      {result && lines(original, 'var(--label-3)', 1)}
      {lines(all, 'var(--label)', 1.4)}
      {result && lines(result, '#c4271d', 3.2, true)}
      <line x1={pad} y1={H - 8} x2={pad + 10 * k} y2={H - 8} stroke="var(--label)" strokeWidth={2} />
      <text x={pad + 10 * k + 6} y={H - 4} fontSize="14" fontWeight="600" fill="var(--label)">10 mm</text>
    </svg>
    <figcaption className="hint">{label}</figcaption>
  </figure>
}
