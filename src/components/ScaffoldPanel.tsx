// The Scaffold tab: pipes built round curves taken from the mesh, as Rhino's MultiPipe builds them. Cells uses the
// remesh's Voronoi-like cells as the curves, Woven those cells and the triangles woven over and under, and Inside the
// edges of 3D Voronoi cells filling a closed model.
import type { OwnCells, ScaffoldKind, ScaffoldSettings } from '../scaffold/build'
import { STRETCH_RANGE, TURNS_TOWARD, type Axis, type Stretch } from '../mesh/stretch'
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

export function ScaffoldPanel({ s, set, scale, sizeRange, remeshSize, closed, remeshed, busy, built, stale, onBuild, onExport, onFit }: {
  s: ScaffoldSettings; set: (patch: Partial<ScaffoldSettings>) => void
  // The Triangle sizes the model allows, and the remesh's own size, if there is one.
  sizeRange: [number, number] | number[]; remeshSize: number | null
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
        : s.cellsFrom === 'own' ? `From a remesh of their own, made when you build: the remesh you export stays as it is.${s.kind === 'woven' ? ' A large size weaves best: each edge makes two strands.' : ''}`
          : remeshed ? `From the remesh: its Triangle size sets the cells’ size.${s.kind === 'woven' ? ' A large Triangle size weaves best: each edge makes two strands.' : ''}`
            : 'From the model as it is. Remesh it first for even cells, or give the cells their own shape.'}</p>
      {s.kind !== 'inside' && <CellShape s={s} set={set} sizeRange={sizeRange} remeshSize={remeshSize} busy={busy} />}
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

// Where Cells and Woven take their cells from: the remesh, or a remesh of their own, even or stretched, so the cells can
// stretch while the triangles you export stay even.
function CellShape({ s, set, sizeRange, remeshSize, busy }: { s: ScaffoldSettings; set: (patch: Partial<ScaffoldSettings>) => void; sizeRange: [number, number] | number[]; remeshSize: number | null; busy: boolean }) {
  const [lo, hi] = sizeRange, own = s.own
  const setOwn = (patch: Partial<OwnCells>) => set({ own: { ...own, ...patch } })
  const setStretch = (patch: Partial<Stretch>) => setOwn({ stretch: { ...(own.stretch ?? { axis: 'z', angle: 0, ratio: 3 }), ...patch } })
  // A log slider: each step the same share bigger, over the model's whole range.
  const STEPS = 200, toT = (x: number) => Math.round(STEPS * Math.log(Math.max(lo, Math.min(hi, x)) / lo) / Math.log(hi / lo || 2))
  const fromT = (t: number) => { const v = lo * (hi / lo) ** (t / STEPS); return v < 1 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10 }
  const st = own.stretch
  return <>
    <div className="button-row" role="group" aria-label="Cells from">
      <button type="button" aria-pressed={s.cellsFrom === 'remesh'} aria-disabled={busy} data-tip="The remesh’s own cells: as the Cells view shows them." onClick={() => { if (!busy) set({ cellsFrom: 'remesh' }) }}>Remesh’s cells</button>
      <button type="button" aria-pressed={s.cellsFrom === 'own'} aria-disabled={busy} data-tip="Cells of their own, even or stretched, from a remesh made only for them: stretch the cells and keep the triangles you export even."
        onClick={() => { if (!busy) set({ cellsFrom: 'own', own: s.cellsFrom === 'own' ? own : { ...own, size: remeshSize ?? own.size } }) }}>Own shape</button>
    </div>
    {s.cellsFrom === 'own' && <>
      <div className="button-row" role="group" aria-label="Cell shape">
        <button type="button" aria-pressed={!st} aria-disabled={busy} data-tip="Even cells, one size everywhere." onClick={() => { if (!busy) setOwn({ stretch: null }) }}>Even</button>
        <button type="button" aria-pressed={!!st} aria-disabled={busy} data-tip="Cells longer along one direction, shown below." onClick={() => { if (!busy) setStretch({}) }}>Stretched</button>
      </div>
      <label data-tip={st ? 'The cells’ size across the direction; along it they are Stretch times longer.' : 'The cells’ size: the length of the triangles they are made from.'}>
        <span>{st ? 'Size across' : 'Cell size'}<b>{fmt(own.size, own.size < 1 ? 2 : 1)}{'\u00a0'}mm</b></span>
        <input type="range" min={0} max={STEPS} step={1} value={toT(own.size)} disabled={busy} aria-valuetext={`${fmt(own.size, 1)} mm`}
          style={{ ['--fill' as string]: `${(toT(own.size) / STEPS) * 100}%` }} onChange={e => setOwn({ size: fromT(+e.target.value) })} />
      </label>
      {st && <>
        <div className="button-row three" role="group" aria-label="Stretch along">
          {(['x', 'y', 'z'] as Axis[]).map(a => <button key={a} type="button" aria-pressed={st.axis === a} aria-disabled={busy} data-tip={`Stretch the cells along ${a.toUpperCase()}${a === 'z' ? ', up' : ''}.`} onClick={() => { if (!busy) setStretch({ axis: a }) }}>{a.toUpperCase()}</button>)}
        </div>
        <Slider label={`Turned toward ${TURNS_TOWARD[st.axis].toUpperCase()}`} value={st.angle} min={0} max={175} step={5} digits={0} unit="°" disabled={busy}
          tip={`Turns the direction from ${st.axis.toUpperCase()} toward ${TURNS_TOWARD[st.axis].toUpperCase()}, for slanted cells.`} onChange={angle => setStretch({ angle })} />
        <Slider label="Stretch" value={st.ratio} min={1.5} max={STRETCH_RANGE[1]} step={0.1} digits={1} unit="×" disabled={busy}
          tip="How many times longer the cells are along the direction than across it." onChange={ratio => setStretch({ ratio })} />
      </>}
    </>}
  </>
}
