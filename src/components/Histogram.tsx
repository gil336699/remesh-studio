// The smallest angle in each triangle, in 5° bins, before (orange) and after (blue). Under 20° is thin.
export function Histogram({ before, after }: { before: number[]; after: number[] | null }) {
  const w = 236, h = 96, left = 6, bottom = h - 20, top = 20, bw = (w - 2 * left) / 12
  const max = Math.max(...before, ...(after ?? [0]), 1e-9)
  const y = (v: number) => bottom - (bottom - top) * v / max
  const x20 = left + 4 * bw
  const label = `Smallest angle in each triangle. Before: ${Math.round(before.slice(0, 4).reduce((a, b) => a + b, 0) * 100)} % under 20°.`
    + (after ? ` After: ${Math.round(after.slice(0, 4).reduce((a, b) => a + b, 0) * 100)} %.` : '')
  return <figure className="histogram">
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
      <line x1={left} y1={bottom} x2={w - left} y2={bottom} stroke="var(--separator)" />
      <line x1={x20} y1={4} x2={x20} y2={bottom} stroke="var(--label-2)" strokeDasharray="2 3" />
      <text x={x20 - 4} y={13} textAnchor="end" fontSize="10.5" fill="var(--label-2)">thin</text>
      {before.map((v, i) => <rect key={`b${i}`} x={left + i * bw + 1} y={y(v)} width={(after ? bw / 2 : bw) - 2} height={bottom - y(v)} rx={1.5} fill="#ff9500" />)}
      {after?.map((v, i) => <rect key={`a${i}`} x={left + i * bw + bw / 2} y={y(v)} width={bw / 2 - 1.5} height={bottom - y(v)} rx={1.5} fill="var(--tint)" />)}
      {[[0, '0°', 'start'], [4, '20°', 'middle'], [8, '40°', 'middle'], [12, '60°', 'end']].map(([i, t, a]) =>
        <text key={t as string} x={left + (i as number) * bw} y={h - 5} textAnchor={a as 'start'} fontSize="10.5" fill="var(--label-2)">{t}</text>)}
    </svg>
    <figcaption className="hint"><i className="swatch" style={{ background: '#ff9500' }} />As opened{after && <><i className="swatch" style={{ background: 'var(--tint)' }} />Remeshed</>}</figcaption>
  </figure>
}
