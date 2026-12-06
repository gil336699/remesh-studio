// The Scaffold tab: pipes built round curves taken from the mesh, as Rhino's MultiPipe builds them. Cells uses the
// remesh's Voronoi-like cells as the curves, Woven those cells and the triangles woven over and under, and Inside the
// edges of 3D Voronoi cells filling a closed model.
import { LEAST_ANGLE_RANGE, type OwnCells, type ScaffoldKind, type ScaffoldSettings } from '../scaffold/build'
import { STRETCH_RANGE, TURNS_TOWARD, type Axis, type Stretch } from '../mesh/stretch'
import { MAX_STEP_FACES, tubeSizes, type PipeSizes } from '../scaffold/tubes'
import type { Scaffolded } from '../worker/messages'
import { piecesLine, steepLine, wovenAdvice } from './advice'

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })


function Slider({ label, value, min, max, step, digits, unit = '', tip, disabled, onChange }: {
  label: string; value: number; min: number; max: number; step: number; digits: number; unit?: string; tip: string; disabled: boolean; onChange: (v: number) => void
}) {
  // A degree sign sits on its number (35°), other units after a space (3.0 mm).
  const shown = `${fmt(value, digits)}${unit ? `${unit.startsWith('°') ? '' : '\u00a0'}${unit}` : ''}`
  return <label data-tip={tip}>
    <span>{label}<b>{shown}</b></span>
    <input type="range" min={min} max={max} step={step} value={Math.min(max, Math.max(min, value))} disabled={disabled} aria-valuetext={shown}
      style={{ ['--fill' as string]: `${((Math.min(max, Math.max(min, value)) - min) / Math.max(1e-9, max - min)) * 100}%` }} onChange={e => onChange(+e.target.value)} />
  </label>
}

export function ScaffoldPanel({ s, set, scale, sizeRange, remeshSize, closed, rims, remeshed, busy, built, stale, fits, onBuild, onFit }: {
  s: ScaffoldSettings; set: (patch: Partial<ScaffoldSettings>) => void
  // The Triangle sizes the model allows, and the remesh's own size, if there is one.
  sizeRange: [number, number] | number[]; remeshSize: number | null
  // mm: the cells' size, which the sliders' ranges follow.
  // rims: whether the model has rims, for Woven's rim rings; fits: the cells' size the last refusal named, if any.
  scale: number; closed: boolean; rims: boolean; remeshed: boolean; busy: boolean; fits?: number | null
  built: Scaffolded | null; stale: boolean
  onBuild: () => void; onExport?: (format: 'scaffold-stl' | 'scaffold-obj' | 'scaffold-step') => void; onFit: () => void
}) {
  // The sliders show thickness, as makers measure a strut; the pipes are built from radii, half of it.
  const setThick = (k: keyof PipeSizes, d: number) => set({ sizes: { ...s.sizes, [k]: Math.round((d / 2) * 1000) / 1000 } })
  const kinds: { id: ScaffoldKind; label: string; tip: string }[] = [
    { id: 'cells', label: 'Cells', tip: 'A pipe along every wall of the remesh’s cells, as the Cells view shows them: a honeycomb-like lattice over the surface, its outline kept at rims and sharp edges.' },
    { id: 'woven', label: 'Woven', tip: 'Two nets woven over and under each other: the triangles’ edges (pale) and the cells’ walls (green). Each edge crosses one wall; one passes over, the other under.' },
    { id: 'inside', label: 'Inside', tip: closed ? 'A 3D foam of cells filling the model, like spongy bone: struts along the cells’ edges, stopping inside the skin.' : 'Inside fills a closed model; this one is open. Close it in your CAD app first.' },
  ]
  const top = Math.max(0.4, scale * (s.kind === 'inside' ? 1.2 : 0.8))
  const cantBuild = busy ? 'Wait for the current step to finish.' : s.kind === 'inside' && !closed ? 'Inside fills a closed model; this one is open.' : ''
  const thinnest = 2 * Math.min(s.sizes.node, s.sizes.strut, s.sizes.end)
  const sizes = built ? tubeSizes(built.quads) : null
  const mb = (bytes: number) => (bytes >= 1e9 ? `${fmt(bytes / 1e9, 1)} GB` : `${fmt(Math.max(0.1, bytes / 1e6), bytes < 1e7 ? 1 : 0)} MB`)
  return <>
    <section>
      <h2>Scaffold type</h2>
      <div className="button-row three" role="group" aria-label="Scaffold type">
        {kinds.map(k => <button key={k.id} type="button" aria-label={`${k.label} scaffold`} aria-pressed={s.kind === k.id} aria-disabled={busy || (k.id === 'inside' && !closed)} data-tip={k.tip}
          onClick={() => { if (!busy && !(k.id === 'inside' && !closed)) set({ kind: k.id }) }}>{k.label}</button>)}
      </div>
      <p className="hint">{s.kind === 'inside' ? (closed ? 'A 3D foam of cells filling the model, like spongy bone. More cells make finer struts.' : 'Inside fills a closed model; this one is open.')
        : s.cellsFrom === 'own' ? `From cells of their own shape, made when you build: the remesh you export stays as it is.${s.kind === 'woven' ? ' Large cells weave best: each edge makes two strands.' : ''}`
          : remeshed ? `From the remesh: its Triangle size sets the cells’ size.${s.kind === 'woven' ? ' A large Triangle size weaves best: each edge makes two strands.' : ''}`
            : 'From the model as it is. Remesh it first for even cells, or give the cells their own shape.'}</p>
      {s.kind === 'woven' && <p className="hint legend"><span className="swatch pale" aria-hidden="true" /> Pale: the triangles’ edges. <span className="swatch green" aria-hidden="true" /> Green: the cells’ walls. At each crossing one goes over, the other under.</p>}
      {s.kind !== 'inside' && <CellShape s={s} set={set} sizeRange={sizeRange} remeshSize={remeshSize} busy={busy} />}
      {s.kind === 'woven' && <Slider label="Weave depth" value={s.depth * 100} min={5} max={60} step={5} digits={0} unit="% of an edge" disabled={busy}
        tip="How far each strand rises over, or dips under, the other where they cross, as a share of the mean triangle edge. The two pass twice this apart. On a thin wall a smaller depth keeps the strands inside it; past 60 % the strands would fold too sharply to build." onChange={v => set({ depth: v / 100 })} />}
      {s.kind === 'inside' && <>
        <Slider label="Cells" value={s.cells} min={10} max={2000} step={10} digits={0} disabled={busy}
          tip="How many cells fill the model. More makes a finer foam of shorter struts." onChange={cells => set({ cells })} />
        <div className="button-row" role="group" aria-label="Cell sizes">
          <button type="button" aria-pressed={s.even} aria-disabled={busy} data-tip="Cells all about one size." onClick={() => { if (!busy) set({ even: true }) }}>Even</button>
          <button type="button" aria-pressed={!s.even} aria-disabled={busy} data-tip="Cells from small to large, at random." onClick={() => { if (!busy) set({ even: false }) }}>Random</button>
        </div>
        <Slider label="Edge clearance" value={s.clearance} min={0} max={Math.max(1, scale * 0.3)} step={0.1} digits={1} unit="mm" disabled={busy}
          tip="How far inside the skin the pipes stay, round ends and all. Struts that reach it end there, with a round end." onChange={clearance => set({ clearance })} />
      </>}
      {s.kind !== 'cells' && <div className="seed-row" data-tip={s.kind === 'woven' ? 'The pattern number: which strand goes over at each crossing. The same number always weaves the same way.' : 'The pattern number: where the cells’ seeds go. The same number always makes the same foam.'}>
        <span>Pattern <b>{s.seed}</b></span>
        <button type="button" aria-disabled={busy} data-tip={s.kind === 'woven' ? 'Another random pattern of overs and unders.' : 'Another random foam of cells.'} onClick={() => { if (!busy) set({ seed: 1 + Math.floor(Math.random() * 999_999) }) }}>New pattern</button>
      </div>}
      {s.kind === 'woven' && rims && <>
        <label className="switch-row" data-tip="Along every rim, two rings side by side: the triangles’ net ends on the outer one, the cells’ net on the inner one, so each net is held at the rim in one piece. Off: the cells’ net stops short of the rim.">
          <span>Rim rings</span>
          <input type="checkbox" checked={s.rings} disabled={busy} onChange={e => set({ rings: e.target.checked })} />
        </label>
        {s.rings && <>
          <Slider label="Ring thickness" value={2 * (s.sizes.ring ?? s.sizes.node)} min={0.1} max={Math.max(0.4, scale * 0.8)} step={0.1} digits={1} unit="mm" disabled={busy}
            tip="How thick the rim rings are. It starts at the Joint thickness." onChange={v => setThick('ring', v)} />
          <Slider label="Ring gap" value={s.ringGap} min={0.2} max={1.5} step={0.1} digits={1} unit="mm" disabled={busy}
            tip="The least gap between a rim ring and the other colour’s pipes beside it, so the two stay separate pieces. The two rings print about twice this, plus a strut’s thickness, apart. 0.4 mm suits a 0.4 mm nozzle." onChange={ringGap => set({ ringGap })} />
        </>}
      </>}
    </section>
    <section>
      <h2>Printing</h2>
      <label className="switch-row" data-tip={s.kind === 'cells' ? 'For FDM printers: no strut flatter than the Least angle, so the lattice can print without supports once the angle suits your printer. Flat cell tops become pointed, gable-shaped tops (two straight halves), and struts a little too flat have their joints eased steeper. Struts on the bed, and along rims and sharp edges, keep the model’s line. Off: the cells just as the remesh makes them, as for powder printers (SLS, MJF) or when your slicer adds supports.'
        : s.kind === 'woven' ? 'Self-supporting works on Cells for now: in a weave, the two strands at each crossing would have to move together to stay woven and apart.' : 'Self-supporting works on Cells for now: Inside’s foam has low points that start in mid-air, whatever its struts’ angles, so it needs supports.'}>
        <span>Self-supporting</span>
        <input type="checkbox" checked={s.kind === 'cells' && s.selfSupport} disabled={busy || s.kind !== 'cells'} onChange={e => set({ selfSupport: e.target.checked })} />
      </label>
      {s.kind === 'cells' && s.selfSupport && <Slider label="Least angle" value={s.leastAngle} min={LEAST_ANGLE_RANGE[0]} max={LEAST_ANGLE_RANGE[1]} step={1} digits={0} unit="° from level" disabled={busy}
        tip="The flattest a strut may lean, measured from level (up is Z): 35° from level is 55° from vertical, as some slicers count. An even pipe’s underside slopes as its strut does, a few degrees flatter where it thickens into a joint above. 45° is the usual safe rule; 35° suits PLA on a well-cooled printer. Short struts print flatter than long ones, so measure yours: print struts at a few angles at your layer height, nozzle and pipe size, then use the flattest that comes out clean (no curl, droop or nozzle strikes), 5° steeper. A lower angle makes fewer arches." onChange={leastAngle => set({ leastAngle })} />}
    </section>
    <section>
      <h2>Pipes</h2>
      <p className="hint" data-tip="Built by hippo-pipe’s MultiPipe (shared with Vessel Studio 3D), which makes them the way Rhino’s MultiPipe does.">Smooth, round pipes along every line, blended where they meet.</p>
      <Slider label="Joint thickness" value={2 * s.sizes.node} min={0.1} max={top} step={0.1} digits={1} unit="mm" disabled={busy}
        tip="How thick the pipes are where three or more meet." onChange={v => setThick('node', v)} />
      <Slider label="Strut thickness" value={2 * s.sizes.strut} min={0.1} max={top} step={0.1} digits={1} unit="mm" disabled={busy}
        tip="How thick the pipes are along the struts between joints. It eases from the joint’s thickness near each end." onChange={v => setThick('strut', v)} />
      <Slider label="End thickness" value={2 * s.sizes.end} min={0.1} max={top} step={0.1} digits={1} unit="mm" disabled={busy}
        tip="How thick the pipes are at open ends, where a curve stops." onChange={v => setThick('end', v)} />
      {thinnest < 0.8 && <p className="hint">Thinner than 0.8 mm in places: too fine for a 0.4 mm nozzle, which needs about two lines. Fine for resin printers.</p>}
      {fits && s.kind !== 'inside' && <div className="button-row">
        <button type="button" aria-disabled={busy} data-tip={`Cells of their own at ${fmt(fits, 1)} mm, small enough a scaffold for the browser; the remesh you export stays as it is.`}
          onClick={() => { if (!busy) set({ cellsFrom: 'own', own: { ...s.own, size: fits } }) }}>Use cells of {fmt(fits, 1)}{'\u00a0'}mm</button>
      </div>}
      <div className="button-row">
        <button type="button" aria-disabled={busy} data-tip={`Set the thicknesses to suit the cells: struts about ${s.kind === 'woven' ? 'an eighth' : s.kind === 'inside' ? 'a seventh' : 'a fifth'} of the cells’ size thick, joints a little thicker, and at least 0.8 mm where the cells allow. They follow the cells until you set one yourself.`} onClick={() => { if (!busy) onFit() }}>Fit to the cells</button>
        <button type="button" aria-disabled={!!cantBuild} data-key="Space" data-tip={cantBuild || 'Build the curves and the pipes round them, and show them. The button at the bottom does the same.'} onClick={() => { if (!cantBuild) onBuild() }}>{built && !stale ? 'Build again' : 'Build scaffold'}</button>
      </div>
      {built && <p className="hint" role="status" data-tip={`The pipes’ control net: ${fmt(built.quads)} four-sided faces, smoothed into the pipes. The file sizes follow from it.`}>{stale ? 'Settings changed: the faded pipes are the last build. Build scaffold to update them. ' : ''}
        {fmt(built.stats.nodes)} joints, {fmt(built.stats.struts)} struts{built.stats.ends ? `, ${fmt(built.stats.ends)} open ends` : ''}{built.stats.crossings ? `, ${fmt(built.stats.crossings)} crossings` : ''}, built in {fmt(built.ms / 1000, 1)} s.
        {wovenAdvice(built.stats)}{steepLine(built.stats, s.leastAngle)}{piecesLine(built.stats, s.kind === 'woven')}
        {built.stats.outside ? ` ${fmt(built.stats.outside)} points of the pipes lie outside the skin: a larger Edge clearance keeps them in.` : ''}
        {sizes && !stale ? ` Files: STL about ${mb(sizes.stl)}${sizes.stlLevels === 1 ? ' (smoothed once)' : ''}${sizes.stl > 50e6 ? ', large: slicers can be slow to open it, and larger cells make a smaller file' : ''}; ${built.quads > MAX_STEP_FACES ? `no STEP: it would be about ${mb(sizes.step)}, too large for CAD apps` : `STEP about ${mb(sizes.step)}`}. Export from the bottom bar or the Export tab.` : ''}</p>}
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
      <button type="button" aria-pressed={s.cellsFrom === 'own'} aria-disabled={busy} data-tip="Cells of their own, even or stretched, from a remesh made only for them (kept faces stay as they are in it too): stretch the cells and keep the triangles you export even."
        onClick={() => { if (!busy) set({ cellsFrom: 'own', own: s.cellsFrom === 'own' ? own : { ...own, size: remeshSize ?? own.size } }) }}>Own shape</button>
    </div>
    {s.cellsFrom === 'own' && <>
      <div className="button-row" role="group" aria-label="Cell shape">
        <button type="button" aria-pressed={!st} aria-disabled={busy} data-tip="Even cells, one size everywhere." onClick={() => { if (!busy) setOwn({ stretch: null }) }}>Even</button>
        <button type="button" aria-pressed={!!st} aria-disabled={busy} data-tip="Cells longer along one direction, shown by the blue arrow." onClick={() => { if (!busy) setStretch({}) }}>Stretched</button>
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
