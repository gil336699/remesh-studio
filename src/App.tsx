// Remesh Studio's workspace: Growth Studio's layout (board 1 of the mood boards). The 3D view fills the window; the
// file and the steps sit on the left, the numbers on the right, and Remesh with its status in the dock.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Modal } from './components/Modal'
import { TabPanel, Tabs } from './components/Tabs'
import { TooltipLayer } from './components/Tooltip'
import { Viewport, type ViewMode } from './components/Viewport'
import { Histogram } from './components/Histogram'
import { GAP_DEFAULT, type CleanReport } from './mesh/clean'
import { growthRange } from './mesh/export'
import type { Measure } from './mesh/quality'
import { SHARP_DEFAULT, SHARP_RANGE, type RemeshSettings } from './mesh/remesh'
import type { Mesh } from './mesh/types'
import type { Opened, Remeshed, Reply, Request, RequestBody, ViewMesh } from './worker/messages'
import { version } from '../package.json'

const QUICK_START_KEY = 'remesh-studio:quick-start-dismissed'
const GROWTH_SLOW = 30_000
type Tab = 'edit' | 'remesh' | 'send'
type Side = 'mesh' | 'growth'
type Busy = null | { kind: 'open' | 'remesh' | 'export'; pass?: number; passes?: number }
type Model = { name: string; report: CleanReport; measure: Measure; view: ViewMesh; original: Mesh }
type Result = { measure: Measure; view: ViewMesh; result: Mesh; ms: number; check: Remeshed['check']; size: number }
type Ask = null | { title: string; text: string; confirm: string; action: () => void }

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const pct = (x: number) => `${Math.round(x * 100)} %`
const mm = (x: number) => `${fmt(x, x < 10 ? 1 : 0)} mm`
// A starting size: about 1/16 of the model's radius, a little above Growth Studio's smallest split length.
const startSize = (radius: number) => Math.max(0.5, Math.round(radius * 0.0625 * 10) / 10)

function useMeshWorker() {
  const worker = useRef<Worker | null>(null)
  const pending = useRef(new Map<number, (r: Reply) => void>())
  const progress = useRef<((r: Reply) => void) | null>(null)
  const next = useRef(1)
  const start = useCallback(() => {
    const w = new Worker(new URL('./worker/mesh.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (e.data.type === 'progress') { progress.current?.(e.data); return }
      const done = pending.current.get(e.data.id)
      pending.current.delete(e.data.id)
      done?.(e.data)
    }
    worker.current = w
  }, [])
  useEffect(() => { start(); return () => worker.current?.terminate() }, [start])
  const ask = useCallback(<T extends Reply>(req: RequestBody, transfer: Transferable[] = [], onProgress?: (r: Reply) => void) =>
    new Promise<T>((resolve, reject) => {
      const id = next.current++
      progress.current = onProgress ?? null
      pending.current.set(id, r => (r.type === 'error' ? reject(new Error(r.message)) : resolve(r as T)))
      worker.current!.postMessage({ ...req, id } as Request, transfer)
    }), [])
  // Stop: end the worker mid-remesh and start a fresh one. Pending requests are dropped.
  const restart = useCallback(() => {
    worker.current?.terminate()
    pending.current.clear()
    progress.current = null
    start()
  }, [start])
  return { ask, restart }
}

export default function App() {
  const { ask, restart } = useMeshWorker()
  const [model, setModel] = useState<Model | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [settings, setSettings] = useState<RemeshSettings>({ size: 4, sharpAngle: SHARP_DEFAULT, keepSharp: true, keepRims: true })
  const [mode, setMode] = useState<ViewMode>('triangles')
  const [showOriginal, setShowOriginal] = useState(false)
  const [tab, setTab] = useState<Tab>('remesh')
  const [side, setSide] = useState<Side>('mesh')
  const [busy, setBusy] = useState<Busy>(null)
  const [status, setStatus] = useState('Opening the sample vase…')
  const [problem, setProblem] = useState<string | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const [frameKey, setFrameKey] = useState(0)
  const [help, setHelp] = useState(false)
  const [confirm, setConfirm] = useState<Ask>(null)
  const [quickStart, setQuickStart] = useState(() => localStorage.getItem(QUICK_START_KEY) !== '1')
  const fileInput = useRef<HTMLInputElement>(null)

  const onOpened = useCallback((r: Opened, note?: string) => {
    setModel({ name: r.name, report: r.report, measure: r.measure, view: r.view, original: r.original })
    setResult(null)
    setUnsaved(false)
    setShowOriginal(false)
    setSettings(s => ({ ...s, size: startSize(r.measure.radius) }))
    setFrameKey(k => k + 1)
    setProblem(r.report.problem ?? null)
    setStatus(note ?? `Opened ${r.name}: ${fmt(r.measure.triangles)} triangles, ${pct(r.measure.thinShare)} thin. Press Remesh to rebuild them evenly.`)
  }, [])

  const openSample = useCallback(async () => {
    setBusy({ kind: 'open' })
    try { onOpened(await ask<Opened>({ type: 'sample', gap: GAP_DEFAULT, sharpAngle: SHARP_DEFAULT }), 'The sample vase is open: a cup exported the way CAD tools do, with long thin triangles. Press Remesh.') }
    catch (e) { setProblem((e as Error).message) }
    finally { setBusy(null) }
  }, [ask, onOpened])
  // The sample opens on the first visit, once the worker has started.
  useEffect(() => { const t = setTimeout(() => void openSample(), 0); return () => clearTimeout(t) }, [openSample])

  const guard = (action: () => void) => {
    if (!unsaved) { action(); return }
    setConfirm({ title: 'Discard the remeshed mesh?', text: 'It hasn’t been exported. Opening another model replaces it.', confirm: 'Discard and open', action })
  }

  const openFile = async (file: File) => {
    setBusy({ kind: 'open' })
    setStatus(`Opening ${file.name}…`)
    try {
      const buffer = await file.arrayBuffer()
      onOpened(await ask<Opened>({ type: 'open', name: file.name, buffer, gap: GAP_DEFAULT, sharpAngle: settings.sharpAngle }, [buffer]))
    } catch (e) {
      // Bad input keeps the current work and says why.
      setStatus(`Couldn’t open ${file.name}. ${(e as Error).message}`)
    } finally { setBusy(null) }
  }

  const runRemesh = async () => {
    if (!model || busy) return
    setBusy({ kind: 'remesh', pass: 0, passes: 10 })
    setStatus('Remeshing…')
    try {
      const r = await ask<Remeshed>({ type: 'remesh', settings }, [], p => p.type === 'progress' && setBusy({ kind: 'remesh', pass: p.pass, passes: p.passes }))
      setResult({ measure: r.measure, view: r.view, result: r.result, ms: r.ms, check: r.check, size: r.size })
      setUnsaved(true)
      setShowOriginal(false)
      const flagged = r.check.facingAway + r.check.far
      setStatus(`Remeshed in ${fmt(r.ms / 1000, 1)} s: ${fmt(r.measure.triangles)} triangles, edges ${fmt(r.measure.edgeMin, 1)}–${mm(r.measure.edgeMax)}, ${pct(r.measure.thinShare)} thin.`
        + (flagged ? ` ${fmt(flagged)} flagged: see Quality.` : ` ${keptLine(r.measure)}`))
    } catch (e) {
      setStatus(`The remesh didn’t finish. ${(e as Error).message}`)
    } finally { setBusy(null) }
  }

  const stop = async () => {
    restart()
    setBusy(null)
    if (model) await ask({ type: 'restore', original: model.original, result: result?.result ?? null, sharpAngle: settings.sharpAngle })
    setStatus('Stopped. The mesh is as it was.')
  }

  const exportAs = async (format: 'stl' | 'obj') => {
    if (!model) return
    setBusy({ kind: 'export' })
    try {
      const r = await ask<Extract<Reply, { type: 'exported' }>>({ type: 'export', format, name: model.name, version })
      const blob = new Blob([r.data], { type: format === 'stl' ? 'model/stl' : 'model/obj' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = r.filename; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      setUnsaved(false)
      setStatus(`Saved ${r.filename}, in millimetres.`)
    } catch (e) { setStatus(`Couldn’t export. ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  // Keys: Space remesh, G original, V next view, ? shortcuts, Esc closes dialogs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, select, textarea') || help || confirm) return
      if (e.key === ' ' && !t.closest('button')) { e.preventDefault(); if (busy?.kind === 'remesh') void stop(); else void runRemesh() }
      else if (e.key === 'g' || e.key === 'G') { if (result) setShowOriginal(o => !o) }
      else if (e.key === 'v' || e.key === 'V') setMode(m => (m === 'shaded' ? 'triangles' : m === 'triangles' ? 'quality' : 'shaded'))
      else if (e.key === '?') setHelp(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const range = model ? growthRange(model.measure.radius) : null
  const sizeMin = range ? Math.max(0.5, Math.round(range.min * 5) / 10) : 0.5
  const sizeMax = range ? Math.round(range.max * 10) / 10 : 16
  const shown = showOriginal || !result ? model?.view ?? null : result.view
  const after = result?.measure
  const before = model?.measure
  const inRange = range ? settings.size >= range.min - 1e-9 && settings.size <= range.max + 1e-9 : true

  return <main className="studio" onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) guard(() => void openFile(file))
  }}>
    <TooltipLayer />
    <div className="stage"><Viewport view={shown} mode={mode} showLines frameKey={frameKey} /></div>

    <header className="brand glass">
      <div><p className="app-kicker">Prepare meshes</p><h1>Remesh Studio</h1></div>
      <button type="button" className="icon-button" aria-label="Shortcuts and help" data-tip="Shortcuts, the quick start, and credits." data-key="?" onClick={() => setHelp(true)}>?</button>
    </header>

    <aside className="sidebar side-panel glass" aria-label="Model and steps">
      <div className="model-card">
        <p className="eyebrow">Model{unsaved && <span className="unsaved-dot" aria-label="the remesh isn’t exported yet" />}</p>
        <h2 title={model?.name}>{model?.name ?? 'No model'}</h2>
        {model && <p className="hint">{model.measure.size.map(v => fmt(v, v < 100 ? 1 : 0)).join(' × ')} mm, {model.measure.closed ? 'closed' : model.measure.rims === 1 ? 'open, one rim' : `open, ${model.measure.rims} rims`}. {cleanLine(model.report)}</p>}
        {problem && <p className="overlap-warning" role="alert">{problem}</p>}
        <input ref={fileInput} type="file" accept=".stl,.obj,model/stl,model/obj" hidden aria-label="Choose an STL or OBJ file"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) guard(() => void openFile(f)) }} />
        <div className="button-row">
          <button type="button" data-tip="Open an STL or OBJ in millimetres. You can also drop a file on the window." disabled={!!busy} onClick={() => guard(() => fileInput.current?.click())}>Open STL or OBJ</button>
          <button type="button" data-tip="The sample vase: a cup exported the way CAD tools do." disabled={!!busy} onClick={() => guard(() => void openSample())}>Sample</button>
        </div>
      </div>
      <Tabs<Tab> label="Steps" idBase="steps" value={tab} onChange={setTab} tabs={[
        { id: 'edit', label: 'Edit', title: 'Delete faces with Brush, Flat area, CAD face or Open the top. Coming in 0.2.0.' },
        { id: 'remesh', label: 'Remesh', title: 'Rebuild the triangles evenly.' },
        { id: 'send', label: 'Send', title: 'Export STL or OBJ for Growth Studio, a slicer or CAD.' }]} />
      <TabPanel idBase="steps" id="edit" value={tab}>
        <p className="hint">Deleting faces comes in version 0.2.0: Brush, Flat area, CAD face, and Open the top, which removes a closed shape’s top in one click.</p>
      </TabPanel>
      <TabPanel idBase="steps" id="remesh" value={tab}>
        <section>
          <h2>Triangles</h2>
          <div className="button-row three" role="group" aria-label="How triangles are sized">
            <button type="button" aria-pressed="true" data-tip="One size everywhere: what Growth Studio grows best from.">Even</button>
            <button type="button" disabled data-tip="Smaller where the surface bends or where you paint. Coming in a later version.">Graded</button>
            <button type="button" disabled data-tip="Longer along one direction, for patterns. Coming in a later version.">Stretched</button>
          </div>
          <label data-tip="The longest edge you want, which is also the length at which Growth Studio splits an edge as it grows. Most edges come out a little shorter.">
            <span>Triangle size<b>{fmt(settings.size, 1)} mm</b></span>
            <input type="range" min={sizeMin} max={sizeMax} step={0.1} value={settings.size} disabled={!model || !!busy}
              style={{ ['--fill' as string]: `${((settings.size - sizeMin) / (sizeMax - sizeMin)) * 100}%` }}
              onChange={e => setSettings(s => ({ ...s, size: +e.target.value }))} />
          </label>
          {range && <p className="hint">{inRange ? `Growth Studio can split at this size on this model (${mm(range.min)}–${mm(range.max)}).` : `Growth Studio splits only from ${mm(range.min)} to ${mm(range.max)} on this model, so it will use the nearest of those.`}</p>}
        </section>
        <section>
          <h2>Keep</h2>
          <label className="switch-row" data-tip="Edges that bend more than the angle stay as lines of edges, such as a vase’s bottom edge.">
            <span>Sharp edges</span>
            <input type="checkbox" checked={settings.keepSharp} disabled={!!busy} onChange={e => setSettings(s => ({ ...s, keepSharp: e.target.checked }))} />
          </label>
          <label data-tip="How sharply an edge must bend to count as sharp. 30° is Growth Studio’s default.">
            <span>Bending more than<b>{settings.sharpAngle}°</b></span>
            <input type="range" min={SHARP_RANGE[0]} max={SHARP_RANGE[1]} step={1} value={settings.sharpAngle} disabled={!settings.keepSharp || !!busy}
              style={{ ['--fill' as string]: `${((settings.sharpAngle - SHARP_RANGE[0]) / (SHARP_RANGE[1] - SHARP_RANGE[0])) * 100}%` }}
              onChange={e => setSettings(s => ({ ...s, sharpAngle: +e.target.value }))} />
          </label>
          {before && <p className="hint">{before.sharpLoops ? `${before.sharpLoops} sharp ${before.sharpLoops === 1 ? 'loop' : 'loops'} on this model at ${settings.sharpAngle}° when opened.` : 'No sharp edges on this model when opened.'}</p>}
          <label className="switch-row" data-tip="Rim points never move, and rim corners stay. Points are only added or removed along the rim.">
            <span>Rims in place</span>
            <input type="checkbox" checked={settings.keepRims} disabled={!!busy} onChange={e => setSettings(s => ({ ...s, keepRims: e.target.checked }))} />
          </label>
          {before && <p className="hint">{before.rims ? `${before.rims} ${before.rims === 1 ? 'rim' : 'rims'}, ${mm(before.rimLength)}.` : 'Closed: no rims.'}</p>}
        </section>
        <section>
          <h2>Check</h2>
          <p className="hint">{result ? (result.check.facingAway + result.check.far
            ? `${fmt(result.check.facingAway + result.check.far)} triangles flagged, in dark red in Quality: they reach across a thin wall, or are bigger than a fine detail under them. In 0.2.0, Keep as it is will leave such parts as they were.`
            : `Nothing flagged: no triangle reaches across a wall, and every centre is within ${mm(result.check.limit)} of the original.`)
            : 'After each remesh, triangles that reach across a thin wall or miss a fine detail are flagged.'}</p>
        </section>
      </TabPanel>
      <TabPanel idBase="steps" id="send" value={tab}>
        <section>
          <h2>Export</h2>
          <p className="hint">{result ? 'The remeshed mesh, at real size in millimetres.' : 'The cleaned model as opened; remesh it first to export the even triangles.'}</p>
          <div className="button-row">
            <button type="button" disabled={!model || !!busy} data-tip="Binary STL: opens in Growth Studio, slicers and CAD." onClick={() => void exportAs('stl')}>Export STL</button>
            <button type="button" disabled={!model || !!busy} data-tip="OBJ with a first line naming its split length, which Growth Studio will read from 0.19.0." onClick={() => void exportAs('obj')}>Export OBJ</button>
          </div>
          <p className="hint">Sending straight to Growth Studio comes in version 0.4.0. Until then, export STL and use Upload STL there.</p>
        </section>
      </TabPanel>
    </aside>

    <section className="center" aria-label="3D view">
      <div className="viewport-bars"><div className="viewport-bar-row">
        <div className="floating-bar glass" role="group" aria-label="View">
          {(['shaded', 'triangles', 'quality'] as ViewMode[]).map(m => <button key={m} type="button" aria-pressed={mode === m} data-key="V"
            data-tip={m === 'shaded' ? 'The surface alone.' : m === 'triangles' ? 'The surface with its triangles.' : 'Thin triangles light orange, flagged ones dark red.'}
            onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}
        </div>
        <div className="floating-bar glass" role="group" aria-label="Compare">
          <button type="button" aria-pressed={showOriginal || !result} disabled={!result} data-key="G"
            data-tip={result ? 'Show the model as opened, before the remesh.' : 'Remesh first; then this shows the model as opened.'} onClick={() => setShowOriginal(o => !o)}>Original</button>
          <button type="button" data-tip="Turn the view back to the start." onClick={() => setFrameKey(k => k + 1)}>Frame</button>
        </div>
      </div></div>
      {quickStart && <section className="quick-start glass" aria-labelledby="quick-start-title">
        <h2 id="quick-start-title">Quick start</h2>
        <ol><li><b>Open</b> an STL or OBJ, or use the sample.</li><li><b>Remesh</b> at a Triangle size in mm. Sharp edges and rims stay.</li><li><b>Export</b> STL or OBJ, and open it in Growth Studio.</li></ol>
        <button type="button" className="primary" onClick={() => { localStorage.setItem(QUICK_START_KEY, '1'); setQuickStart(false) }}>Got it</button>
      </section>}
      <div className="dock">
        <section className="timeline glass" aria-label="Remesh">
          <div className="timeline-head">
            <div className="transport">
              {busy?.kind === 'remesh'
                ? <button type="button" className="primary" data-key="Space" data-tip="Stop the remesh. The mesh stays as it was." onClick={() => void stop()}>Stop</button>
                : <button type="button" className="primary" data-key="Space" disabled={!model || !!busy}
                  data-tip={model ? 'Rebuild the triangles evenly at the Triangle size.' : 'Open a model first.'} onClick={() => void runRemesh()}>Remesh</button>}
            </div>
            <div className="timeline-status" role="status">{busy?.kind === 'remesh' && busy.passes ? `Remeshing: pass ${busy.pass} of ${busy.passes}…` : status}</div>
          </div>
          {busy?.kind === 'remesh' && <progress className="remesh-progress" max={busy.passes} value={busy.pass} aria-label="Remesh progress" />}
        </section>
      </div>
    </section>

    <aside className="inspector side-panel glass" aria-label="Numbers">
      <Tabs<Side> label="Numbers" idBase="side" value={side} onChange={setSide} tabs={[{ id: 'mesh', label: 'Mesh' }, { id: 'growth', label: 'Growth Studio' }]} />
      <TabPanel idBase="side" id="mesh" value={side}>
        <section>
          <h2>{after ? 'Before and after' : 'As opened'}</h2>
          {before && <dl>
            <Row label="Triangles" a={fmt(before.triangles)} b={after && fmt(after.triangles)} />
            <Row label="Points" a={fmt(before.points)} b={after && fmt(after.points)} />
            <Row label="Edges" a={`${fmt(before.edgeMin, 1)}–${fmt(before.edgeMax, before.edgeMax < 10 ? 1 : 0)} mm`} b={after && `${fmt(after.edgeMin, 1)}–${fmt(after.edgeMax, 1)} mm`} />
            <Row label={<span className="term" data-tip="Triangles whose smallest angle is under 20°. Growth Studio keeps them as they are.">Thin triangles</span>} a={pct(before.thinShare)} b={after && pct(after.thinShare)} />
            <Row label="Sharp loops" a={fmt(before.sharpLoops)} b={after && fmt(after.sharpLoops)} />
            <Row label="Rims" a={before.rims ? mm(before.rimLength) : 'none'} b={after && (after.rims ? mm(after.rimLength) : 'none')} />
            {result && <Row label={<span className="term" data-tip="The farthest a new triangle's centre sits from the original, and the farthest the original sits from the new mesh.">Farthest apart</span>} a="" b={`${fmt(result.check.maxGap, 2)} / ${fmt(result.check.back, 2)} mm`} />}
          </dl>}
        </section>
        {before && <section>
          <h2>Smallest angle in each triangle</h2>
          <Histogram before={before.histogram} after={after?.histogram ?? null} />
        </section>}
      </TabPanel>
      <TabPanel idBase="side" id="growth" value={side}>
        {range && before && <section>
          <h2>Ready for Growth Studio</h2>
          <dl>
            <Row label="Surface" a="" b={before.closed ? 'closed: grows with Brain folds' : 'open: grows from its rims'} />
            <Row label="Split length" a="" b={`${fmt(settings.size, 1)} mm`} />
            <Row label="Its range here" a="" b={`${mm(range.min)}–${mm(range.max)}`} />
            <Row label="Triangles" a="" b={fmt((after ?? before).triangles)} />
          </dl>
          <p className="hint">{(after ?? before).triangles > GROWTH_SLOW ? `Over ${fmt(GROWTH_SLOW)} triangles, Growth Studio steps take seconds. A larger Triangle size helps.` : `Under the ${fmt(GROWTH_SLOW)} triangles where Growth Studio slows down.`}
            {before.closed && ' A closed shape grows with Fold size, which sets its own split length.'}</p>
        </section>}
      </TabPanel>
    </aside>

    {help && <Modal labelledBy="help-title" onClose={() => setHelp(false)}>
      <h2 id="help-title">Shortcuts</h2>
      <dl>
        <div><dt><kbd>Space</kbd></dt><dd>Remesh, or Stop while it runs</dd></div>
        <div><dt><kbd>V</kbd></dt><dd>Next view: Shaded, Triangles, Quality</dd></div>
        <div><dt><kbd>G</kbd></dt><dd>Original on or off</dd></div>
        <div><dt><kbd>?</kbd></dt><dd>These shortcuts</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>Close a dialog</dd></div>
      </dl>
      <p className="hint">Remesh Studio {version}. Everything runs in your browser; files stay on your computer. The remesh engine is pmp-library (MIT), with Eigen (MPL-2.0); the view uses three.js (MIT). See THIRD-PARTY-NOTICES.txt beside the app.</p>
      <div className="confirm-actions">
        <button type="button" onClick={() => { localStorage.removeItem(QUICK_START_KEY); setQuickStart(true); setHelp(false) }}>Show the quick start</button>
        <button type="button" className="primary" data-autofocus onClick={() => setHelp(false)}>Done</button>
      </div>
    </Modal>}
    {confirm && <Modal role="alertdialog" labelledBy="confirm-title" describedBy="confirm-text" onClose={() => setConfirm(null)}>
      <h2 id="confirm-title">{confirm.title}</h2>
      <p id="confirm-text" className="hint">{confirm.text}</p>
      <div className="confirm-actions">
        <button type="button" data-autofocus onClick={() => setConfirm(null)}>Cancel</button>
        <button type="button" className="danger" onClick={() => { const a = confirm.action; setConfirm(null); a() }}>{confirm.confirm}</button>
      </div>
    </Modal>}
  </main>
}

function keptLine(m: Measure) {
  const loops = m.sharpLoops ? `${m.sharpLoops} sharp ${m.sharpLoops === 1 ? 'loop' : 'loops'}` : ''
  const rims = m.rims ? `${m.rims === 1 ? 'the rim' : `${m.rims} rims`}` : ''
  return loops || rims ? `Kept ${[loops, rims].filter(Boolean).join(' and ')}.` : 'Nothing thin left.'
}

function Row({ label, a, b }: { label: ReactNode; a: string; b?: string | null }) {
  return <div><dt>{label}</dt><dd>{b ? (a && a !== b ? <>{a} → <b>{b}</b></> : <b>{b}</b>) : a}</dd></div>
}

function cleanLine(r: CleanReport) {
  const parts = [`Checked when opened: ${fmt(r.points)} points`]
  if (r.gapsClosed) parts.push(`${fmt(r.gapsClosed)} hairline gap ${r.gapsClosed === 1 ? 'point' : 'points'} joined (${mm(r.openBefore - r.openAfter)} of open edges closed)`)
  if (r.bodiesSplit) parts.push(`${r.bodiesSplit} touching bodies separated`)
  if (r.pointsSplit) parts.push(`${r.pointsSplit} pinched points split`)
  parts.push(r.turned ? 'some faces turned to agree' : 'all faces turned the same way')
  return parts.join(', ') + '.'
}
