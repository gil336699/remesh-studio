// The Scaffold tab: pipes built round curves taken from the mesh, as Rhino's MultiPipe builds them. Cells uses the
// remesh's Voronoi-like cells as the curves, Woven those cells and the triangles woven over and under, and Inside the
// edges of 3D Voronoi cells filling a closed model.
import type { ScaffoldKind, ScaffoldSettings } from '../scaffold/build'
import type { PipeSizes } from '../scaffold/tubes'
import type { Scaffolded } from '../worker/messages'

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

function Slider({ label, value, min, max, step, digits, unit = '', tip, disabled, onChange }: {
  label: string; value: number; min: number; max: number; step: number; digits: number; unit?: string; tip: string; disabled: boolean; onChange: (v: number) => void
}) {
  const shown = `${fmt(value, digits)}${unit ? `\u00a0${unit}` : ''}`
  return <label data-tip={tip}>
    <span>{label}<b>{shown}</b></span>
    <input type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} disabled={disabled} aria-valuetext={shown}
      style={{ ['--fill' as string]: `${((Math.min(max, Math.max(min, value)) - min) / Math.max(1e-9, max - min)) * 100}%` }} onChange={e => onChange(+e.target.value)} />
  </label>
}

export function ScaffoldPanel({ s, set, scale, closed, remeshed, busy, built, stale, onBuild, onExport, onFit }: {
  s: ScaffoldSettings; set: (patch: Partial<ScaffoldSettings>) => void
  // mm: the remesh's Triangle size, or the model's size, which the sliders' ranges follow.
  scale: number; closed: boolean; remeshed: boolean; busy: boolean
  built: Scaffolded | null; stale: boolean
  onBuild: () => void; onExport: (format: 'scaffold-stl' | 'scaffold-obj' | 'scaffold-step') => void; onFit: () => void
}) {
  const setSize = (k: keyof PipeSizes, v: number) => set({ sizes: { ...s.sizes, [k]: v } })
  const kinds: { id: ScaffoldKind; label: string; tip: string }[] = [
    { id: 'cells', label: 'Cells', tip: 'The remesh’s Voronoi-like cells as the curves: a pipe along every cell wall, the outline kept at rims and sharp edges, as the Cells view shows them.' },
    { id: 'woven', label: 'Woven', tip: 'Two nets woven over and under: the triangles’ edges and the cells’ walls. Each edge crosses one wall, and one passes over, one under.' },
    { id: 'inside', label: 'Inside', tip: closed ? 'The edges of 3D Voronoi cells filling the model, cut inside its skin: a lattice of struts, like a bone scaffold.' : 'Inside fills a closed model; this one is open. Close it in your CAD app first.' },
  ]
  const top = Math.max(0.2, scale * (s.kind === 'inside' ? 0.6 : 0.4))
  const cantBuild = busy ? 'Wait for the current step to finish.' : s.kind === 'inside' && !closed ? 'Inside fills a closed model; this one is open.' : ''
  const cantExport = !built ? 'Build the scaffold first.' : stale ? 'The settings or the mesh changed: build the scaffold again first.' : busy ? 'Wait for the current step to finish.' : ''
  return <>
    <section>
      <h2>Curves</h2>
      <div className="button-row three" role="group" aria-label="Curves the pipes follow">
        {kinds.map(k => <button key={k.id} type="button" aria-pressed={s.kind === k.id} aria-disabled={busy || (k.id === 'inside' && !closed)} data-tip={k.tip}
          onClick={() => { if (!busy && !(k.id === 'inside' && !closed)) set({ kind: k.id }) }}>{k.label}</button>)}
      </div>
      <p className="hint">{s.kind === 'inside' ? 'Seeds scattered through the model; each one’s cell is the space nearer it than any other seed, and the struts are the cells’ edges.'
        : remeshed ? `From the remesh: its Triangle size sets the cells’ size.${s.kind === 'woven' ? ' A large Triangle size weaves best: each edge makes two strands.' : ''}`
          : 'From the model as it is. Remesh it first for even cells.'}</p>
      {s.kind === 'woven' && <>
        <Slider label="Weave depth" value={s.depth} min={0.05} max={1} step={0.05} digits={2} disabled={busy}
          tip="How far each strand leaves the surface where it crosses another, over or under, as a share of the mean edge. The two pass twice this apart: keep that wider than two Strut sizes, or their pipes touch." onChange={depth => set({ depth })} />
      </>}
      {s.kind === 'inside' && <>
        <Slider label="Cells" value={s.cells} min={10} max={2000} step={10} digits={0} disabled={busy}
          tip="How many cells fill the model. More makes a finer lattice of shorter struts." onChange={cells => set({ cells })} />
        <div className="button-row" role="group" aria-label="Seeds">
          <button type="button" aria-pressed={s.even} data-tip="Seeds evenly spread, so the cells are all about one size." onClick={() => set({ even: true })}>Even</button>
          <button type="button" aria-pressed={!s.even} data-tip="Seeds at random, so cells range from small to large." onClick={() => set({ even: false })}>Random</button>
        </div>
        <Slider label="Edge clearance" value={s.clearance} min={0} max={Math.max(1, scale * 0.3)} step={0.1} digits={1} unit="mm" disabled={busy}
          tip="How far inside the skin the struts are cut. A strut that reaches it ends there, open." onChange={clearance => set({ clearance })} />
      </>}
      {s.kind !== 'cells' && <div className="seed-row" data-tip={s.kind === 'woven' ? 'Which strand goes over at each crossing.' : 'Where the seeds go.'}>
        <span>Pattern <b>{s.seed}</b></span>
        <button type="button" aria-disabled={busy} data-tip="A new pattern." onClick={() => { if (!busy) set({ seed: 1 + Math.floor(Math.random() * 99_999) }) }}>New pattern</button>
      </div>}
    </section>
    <section>
      <h2>MultiPipe</h2>
      <p className="hint">Smooth SubD pipes, as Rhino’s MultiPipe builds them: an all-quad net round the curves, smoothed, with soft forks.</p>
      <Slider label="Node size" value={s.sizes.node} min={0.05} max={top} step={0.05} digits={2} unit="mm" disabled={busy}
        tip="The pipes’ radius where three curves or more meet." onChange={v => setSize('node', v)} />
      <Slider label="Strut size" value={s.sizes.strut} min={0.05} max={top} step={0.05} digits={2} unit="mm" disabled={busy}
        tip="The pipes’ radius along the struts between nodes. It eases from the node’s size within twice the larger of the two." onChange={v => setSize('strut', v)} />
      <Slider label="End size" value={s.sizes.end} min={0.05} max={top} step={0.05} digits={2} unit="mm" disabled={busy}
        tip="The pipes’ radius at open ends, where a curve stops." onChange={v => setSize('end', v)} />
      <button type="button" className="wide" aria-disabled={busy} data-tip="Set the sizes to suit the curves: struts about a tenth of the cells’ size in radius, nodes a little wider." onClick={() => { if (!busy) onFit() }}>Fit sizes to the cells</button>
      <button type="button" className="wide primary" aria-disabled={!!cantBuild} data-tip={cantBuild || 'Build the curves and the pipes round them, and show them.'} onClick={() => { if (!cantBuild) onBuild() }}>{built && !stale ? 'Build again' : 'Build scaffold'}</button>
      {built && <p className="hint" role="status">{stale ? 'Changed since it was built: build again to see it. ' : ''}{fmt(built.stats.nodes)} nodes, {fmt(built.stats.struts)} struts{built.stats.ends ? `, ${fmt(built.stats.ends)} open ends` : ''}{built.stats.crossings ? `, ${fmt(built.stats.crossings)} crossings` : ''}; {fmt(built.quads)} quads in the MultiPipe net, built in {fmt(built.ms / 1000, 1)} s.</p>}
    </section>
    <section>
      <h2>Export the scaffold</h2>
      <div className="button-row three">
        <button type="button" aria-disabled={!!cantExport} data-tip={cantExport || 'Binary STL in mm: the smooth pipes, subdivided twice, closed. Both nets of a weave in one file.'} onClick={() => { if (!cantExport) onExport('scaffold-stl') }}>STL</button>
        <button type="button" aria-disabled={!!cantExport} data-tip={cantExport || 'OBJ in mm, each net its own object, for multi-colour prints or other apps.'} onClick={() => { if (!cantExport) onExport('scaffold-obj') }}>OBJ</button>
        <button type="button" aria-disabled={!!cantExport} data-tip={cantExport || 'STEP for CAD: each quad of the MultiPipe net as a NURBS face, each closed piece a solid. A woven scaffold makes two interlocked solids. Large for fine scaffolds.'} onClick={() => { if (!cantExport) onExport('scaffold-step') }}>STEP</button>
      </div>
    </section>
  </>
}
