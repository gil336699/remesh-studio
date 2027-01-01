// Remesh Studio's workspace: Growth Studio's layout (board 1 of the mood boards), with Compare and Section views
// (boards 2 and 3). The 3D view fills the window; the file and the steps sit on the left, the numbers on the right,
// and Remesh with its status in the dock.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Histogram } from './components/Histogram'
import { Modal } from './components/Modal'
import { SectionInset } from './components/SectionInset'
import { GapLegend } from './components/GapLegend'
import { ClimbLegend } from './components/ClimbLegend'
import { type Climb, climbFaces } from './components/climb'
import { setHoverFace } from './components/hover'
import { TabPanel, Tabs } from './components/Tabs'
import { StatusLine } from './components/StatusLine'
import { TooltipLayer } from './components/Tooltip'
import { frameOf } from './components/frame'
import { CompareLayer, type EyeRef, type Pick, Viewport, type ViewMode } from './components/Viewport'
import { ALL_SOLID, piecesLine, solidLine, steepLine, wovenAdvice } from './components/advice'
import { ScaffoldPanel } from './components/ScaffoldPanel'
import { fitSizes, SCAFFOLD_DEFAULTS, type ScaffoldSettings } from './scaffold/build'
import { MAX_STEP_FACES, tubeSizes } from './scaffold/tubes'
import { GAP_DEFAULT, type CleanReport } from './mesh/clean'
import { makeRecipe, parseRecipe, stepName, UNITS, type Recipe, type RecipeScaffold, type Source, type Step, type Unit } from './mesh/recipe'
import { growthRange, MOST_TRIANGLES_OFFERED, roundSize, sizeRange } from './mesh/export'
import { selectionArea, splitKeptEdges } from './mesh/edit'
import { estimateTriangles, sizeForTriangles } from './mesh/estimate'
import { type Axis, squeezedArea, STRETCH_RANGE, type Stretch, stretchDirection, TURNS_TOWARD } from './mesh/stretch'
import { type Graded, type RemeshSettings as Settings, shapeOf, stretchOf, twistOf } from './mesh/remesh'
import { TWIST_RANGE, TWIST_STEADY, twistLeanAt, twistRadii, type TwistRadii } from './mesh/twist'
import { edgeLines, type EdgeLine, findPick, pickOf, REACH_RANGE, type RimGrading, spanOf } from './mesh/rimfield'
import { bandsLaid, beatRows, KEEP_REFUSAL, type Profile, roundProfile } from './mesh/aligned'
import { beatIn } from './mesh/beat'
import type { Measure } from './mesh/quality'
import { SHARP_DEFAULT, SHARP_RANGE, type RemeshSettings } from './mesh/remesh'
import { MOST_RULE, rowRuleOf, rowTaller, ruleAim, ruleNeed, ruleReachFrom, SPIRAL_RANGE, spiralClimb, spiralReachFrom } from './mesh/aligned'
import type { Mesh } from './mesh/types'
import type { CellsView, Scaffolded, Edited, Opened, Ran, Remeshed, Reply, Request, RequestBody, Section, Selection, SelectOp, StepRead, ViewMesh, Wall } from './worker/messages'
import { version } from '../package.json'
import { deleteRecord, putRecord } from './lib/handoff'
import { GROWTH_URL, makeRecord, watchGrowth } from './lib/send'
import { storage } from './lib/storage'
import { NOT_LOADED } from './lib/load'
import { BackSteps } from './lib/back'
import type LookScreen from './look/LookView'
import type BeatScreen from './look/BeatView'
import type { Ring } from './look/BeatView'
import { evenSizeOf, LOOK_RANGE, sameBudget, type Spot } from './look/field'
import { crossLook, type Sides, withoutLook } from './look/sides'

// The Compare divider stays between the side panels, so it can always be grabbed again.
const SPLIT_MIN = 25, SPLIT_MAX = 75
const RIMS_GONE = 'None of the rims or sharp edges picked for Finer at rims is on the model now: pick them again, or turn Finer at rims off.'
const QUICK_START_KEY = 'remesh-studio:quick-start-dismissed'
const GROWTH_SLOW = 30_000
const SLIDER_STEPS = 400
// Solid faces (1.12) are fused into a triangle shell, which STEP's smooth NURBS pipes can't hold.
const STEP_PLATE_TIP = 'STEP can’t hold the solid faces’ plate yet: export STL or OBJ, which do.'
// A binary STL is 84 bytes plus 50 per triangle.
const stlBytes = (triangles: number) => 84 + 50 * triangles
const megabytes = (b: number) => (b < 1e5 ? `${fmt(b / 1e3, 0)}\u00a0KB` : `${fmt(b / 1e6, b < 1e7 ? 1 : 0)}\u00a0MB`)
type Tab = 'edit' | 'remesh' | 'scaffold' | 'send'
type Side = 'mesh' | 'growth'
type Tool = 'orbit' | 'brush' | 'flat' | 'cad'
type Busy = null | { kind: 'open' | 'remesh' | 'export' | 'edit' | 'run' | 'scaffold'; pass?: number; passes?: number; step?: number; steps?: number; retrying?: boolean; fusing?: boolean }
type Model = { name: string; report: CleanReport; measure: Measure; view: ViewMesh; original: Mesh; opened: Mesh; wall: Wall; source: Source; cadFaces: number; bodies: number; unit: Unit }
// shape: how the remesh sized its triangles, for the Export tab's Growth Studio notes.
type Result = { measure: Measure; view: ViewMesh; result: Mesh; ms: number; check: Remeshed['check']; size: number; shape: 'even' | 'graded' | 'stretched'; settings: Settings }
type Ask = null | { title: string; text: string; confirm: string; action: () => void }

// Three significant figures, for estimates: 21,914 becomes 21,900.
const roundTo3 = (n: number) => { if (!(n > 0)) return 0; const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 2); return Math.round(n / p) * p }
const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
// Units stay on the same line as their numbers.
const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`
const mm = (x: number) => `${fmt(x, x < 1 ? 2 : x < 10 ? 1 : 0)}\u00a0mm`
const cm2 = (a: number) => `${fmt(a / 100, a < 1000 ? 2 : 1)}\u00a0cm²`
// A starting size: about 1/16 of the model's radius, a fine but light mesh for most uses.
const startSize = (radius: number) => Math.max(0.5, Math.round(radius * 0.0625 * 10) / 10)
const isStep = (name: string) => /\.(step|stp)$/i.test(name)
const STEP_VENDOR = () => new URL('vendor/occt-import-js/', document.baseURI).href

// The STEP reader runs in its own worker, started for each STEP file and ended once it has read it.
function readStepFile(name: string, buffer: ArrayBuffer): Promise<StepRead> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker/step.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<{ ok: true; read: StepRead } | { ok: false; message: string }>) => {
      w.terminate()
      if (e.data.ok) resolve(e.data.read); else reject(new Error(e.data.message))
    }
    w.onerror = e => { w.terminate(); reject(new Error(e.message ? `The STEP reader couldn’t start: ${e.message}.` : NOT_LOADED)) }
    w.postMessage({ name, buffer, vendor: STEP_VENDOR() }, [buffer])
  })
}

// data: one part, or many (a large STEP comes in chunks, longer together than one string can be).
function download(data: BlobPart | BlobPart[], filename: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(Array.isArray(data) ? data : [data], { type })); a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function useMeshWorker() {
  const worker = useRef<Worker | null>(null)
  const pending = useRef(new Map<number, (r: Reply) => void>())
  const progress = useRef<((r: Reply) => void) | null>(null)
  const next = useRef(1)
  // A worker that couldn't load is started again at the next request, and first given back what the last restart gave it.
  const broken = useRef(false), first = useRef<RequestBody | null>(null)
  const start = useCallback(() => {
    broken.current = false
    const w = new Worker(new URL('./worker/mesh.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<Reply>) => {
      first.current = null
      if (e.data.type === 'progress') { progress.current?.(e.data); return }
      const done = pending.current.get(e.data.id)
      pending.current.delete(e.data.id)
      done?.(e.data)
    }
    // A worker that can't load never answers: what waits on it is told so, instead of waiting for ever.
    w.onerror = e => {
      if (!e.message) broken.current = true
      const waiting = [...pending.current.entries()]
      pending.current.clear()
      for (const [id, done] of waiting) done({ type: 'error', id, message: e.message || NOT_LOADED })
    }
    worker.current = w
  }, [])
  useEffect(() => { start(); return () => worker.current?.terminate() }, [start])
  const ask = useCallback(<T extends Reply>(req: RequestBody, transfer: Transferable[] = [], onProgress?: (r: Reply) => void) =>
    new Promise<T>((resolve, reject) => {
      if (broken.current) { start(); if (first.current) worker.current!.postMessage({ ...first.current, id: next.current++ } as Request) }
      const id = next.current++
      progress.current = onProgress ?? null
      pending.current.set(id, r => (r.type === 'error' ? reject(new Error(r.message)) : resolve(r as T)))
      worker.current!.postMessage({ ...req, id } as Request, transfer)
    }), [start])
  // Stop: end the worker mid-remesh and start a fresh one. Pending requests are dropped.
  const restart = useCallback((restore: RequestBody | null) => {
    first.current = restore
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
  const [keep, setKeep] = useState<Uint8Array>(new Uint8Array(0))
  // Each face's painted size level, for a Graded remesh (see Session.sizes).
  const [sizes, setSizes] = useState<Int8Array>(new Int8Array(0))
  // Solid faces (1.12): 1 where the scaffold makes a plate instead of cells.
  const [solid, setSolid] = useState<Uint8Array>(new Uint8Array(0))
  // The Graded and Stretched settings last used, so switching to Even and back keeps them. minSize 0: a third of the size.
  const [gradedDraft, setGradedDraft] = useState<Graded>({ minSize: 0, error: 0.05 })
  // Finer at rims as last set, so turning it off and on keeps the picks; the line pointed at in its list; and whether
  // the list shows every line or the first few.
  const [rimDraft, setRimDraft] = useState<RimGrading | null>(null)
  const [hoverLine, setHoverLine] = useState<number | null>(null)
  const [allLines, setAllLines] = useState(false)
  const [stretchDraft, setStretchDraft] = useState<Stretch>({ axis: 'z', angle: 0, ratio: 3 })
  // Aligned rows (1.9), as last set, so switching to Even and back keeps it.
  const [alignedDraft, setAlignedDraft] = useState(false)
  const [selection, setSelection] = useState<{ faces: Uint8Array; count: number; area: number }>({ faces: new Uint8Array(0), count: 0, area: 0 })
  const [history, setHistory] = useState({ undo: false, redo: false })
  const [settings, setSettings] = useState<RemeshSettings>({ size: 4, sharpAngle: SHARP_DEFAULT, keepSharp: true, keepRims: true, cadBorders: false })
  const [steps, setSteps] = useState<Step[]>([])
  const [exportMenu, setExportMenu] = useState(false)
  const menuRef = useRef<HTMLSpanElement>(null), exportButton = useRef<HTMLButtonElement>(null)
  // The Export menu closes on a click outside it, on Tab out, on Esc or on a choice; arrows move between its items.
  useEffect(() => {
    if (!exportMenu) return
    const outside = (e: PointerEvent) => { if (!menuRef.current?.contains(e.target as Node)) setExportMenu(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [exportMenu])
  const menuKeys = (e: React.KeyboardEvent) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])], at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExportMenu(false); exportButton.current?.focus() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus() }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1]?.focus() }
  }
  const [sizeBy, setSizeBy] = useState<'size' | 'count'>('size')
  const [fieldText, setFieldText] = useState('4.0')
  const [sizeNote, setSizeNote] = useState('')
  const fieldFocused = useRef(false)
  // Escape leaves the field as it was, without setting what was typed.
  const escaped = useRef(false)
  const [savedSteps, setSavedSteps] = useState('[]')
  const [carryOn, setCarryOn] = useState<{ recipe: Recipe; from: number } | null>(null)
  const [mode, setMode] = useState<ViewMode>('triangles')
  const [showOriginal, setShowOriginal] = useState(false)
  const [compare, setCompare] = useState(false)
  const [split, setSplit] = useState(50)
  const [section, setSection] = useState<{ on: boolean; at: number; cut: Section | null }>({ on: false, at: 0, cut: null })
  const [tool, setTool] = useState<Tool>('orbit')
  const [brushSize, setBrushSize] = useState(5)
  const [tab, setTab] = useState<Tab>('remesh')
  const [side, setSide] = useState<Side>('mesh')
  const [busy, setBusy] = useState<Busy>(null)
  const [scaffold, setScaffold] = useState<ScaffoldSettings>({ ...SCAFFOLD_DEFAULTS, sizes: { node: 0.6, strut: 0.5, end: 0.5 } })
  const [scaffoldBuilt, setScaffoldBuilt] = useState<Scaffolded | null>(null)
  const [builtFor, setBuiltFor] = useState<{ key: string; mesh: unknown } | null>(null)
  // Whether the pipe sizes are the user's own: until they move one, the sizes follow the cells.
  const [sizesOwn, setSizesOwn] = useState(false)
  // The Scaffold tab's settings as a recipe saves them: sizes only when set by hand.
  const recipeScaffold: RecipeScaffold = { ...scaffold, sizes: sizesOwn ? scaffold.sizes : null }
  // The cells' size a refused build named, for a one-click way out.
  const [scaffoldFits, setScaffoldFits] = useState<number | null>(null)
  const [status, setStatus] = useState('Opening the sample vase…')
  const [problem, setProblem] = useState<string | null>(null)
  // A file dropped while the app was busy, named beside the progress until it is done.
  const [turnedAway, setTurnedAway] = useState<string | null>(null)
  if (turnedAway && !busy) setTurnedAway(null)
  const [unsaved, setUnsaved] = useState(false)
  // Looking (1.15, an experiment): its screen, loaded when it is first opened; the places last looked at, so its switch
  // can go off and on; and, for Undo, the remesh and settings on each side of every remesh made by looking.
  const [Look, setLook] = useState<{ kind: 'look'; screen: typeof LookScreen; keys: boolean } | { kind: 'beat'; screen: typeof BeatScreen; keys: boolean; prof: Profile; settings: Settings } | null>(null)
  const [looked, setLooked] = useState<Spot[] | null>(null)
  // Tapping a rhythm (1.16, an experiment) shares looking's screen, Undo and Back: the rhythm last tapped, for its switch, and the rows drawn meanwhile.
  const [tapped, setTapped] = useState<number[] | null>(null)
  const [rings, setRings] = useState<{ all: Ring[]; now: Ring | null }>({ all: [], now: null })
  const onRings = useCallback((all: Ring[], now: Ring | null) => setRings({ all, now }), [])
  const eye = useRef<EyeRef['current']>(null)
  // The button looking or tapping was opened from.
  const lookButton = useRef<HTMLButtonElement | null>(null)
  const lookByKeys = useRef(false)
  const working = useRef(false)
  useEffect(() => { working.current = !!busy }, [busy])
  // The even size the last look was made from, with the largest size it gave: worked back only if that was changed since.
  const lookedFrom = useRef<{ even: number; largest: number } | null>(null)
  const evenBefore = (m: Mesh, spots: Spot[], largest: number) => (lookedFrom.current?.largest === largest ? lookedFrom.current.even : evenSizeOf(m, spots, largest))
  const lookSides = useRef<Sides<{ result: Result | null; settings: Settings }>>(new Map())
  const [frameKey, setFrameKey] = useState(0)
  const [help, setHelp] = useState(false)
  const [confirm, setConfirm] = useState<Ask>(null)
  const [quickStart, setQuickStart] = useState(() => storage.get(QUICK_START_KEY) !== '1')
  const fileInput = useRef<HTMLInputElement>(null)
  const recipeInput = useRef<HTMLInputElement>(null)
  const growth = useRef<ReturnType<typeof watchGrowth> | null>(null)
  useEffect(() => {
    growth.current = watchGrowth(m => setStatus(`Growth Studio opened ${m.name}: ${fmt(m.triangles)} triangles.`))
    return () => growth.current?.close()
  }, [])
  // Leaving or reloading the page asks first while there are changes not exported, as opening another model does.
  useEffect(() => {
    if (!unsaved) return
    const askFirst = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', askFirst)
    return () => window.removeEventListener('beforeunload', askFirst)
  }, [unsaved])
  // Back closes the menu or dialog that is open, and only then leaves.
  const closeLayers = useRef<(left: readonly string[]) => void>(() => {})
  const back = useRef<BackSteps | null>(null)
  useEffect(() => {
    closeLayers.current = left => {
      if (!left.includes('confirm')) setConfirm(null)
      if (!left.includes('help')) setHelp(false)
      if (!left.includes('menu')) setExportMenu(false)
      if (!left.includes('look')) setLook(null)
    }
  })
  useEffect(() => {
    const steps = new BackSteps(window.history, left => closeLayers.current(left)), moved = (e: PopStateEvent) => steps.moved(e.state)
    back.current = steps
    window.addEventListener('popstate', moved)
    return () => { steps.stop(); window.removeEventListener('popstate', moved) }
  }, [])
  useEffect(() => { back.current?.now([exportMenu && 'menu', help && 'help', confirm && 'confirm', Look && 'look'].filter(x => typeof x === 'string')) }, [exportMenu, help, confirm, Look])
  // However looking ends, focus goes back to where it began, for someone who opened it with keys.
  useEffect(() => {
    if (Look || !lookByKeys.current) return
    lookByKeys.current = false
    lookButton.current?.focus({ preventScroll: true })
  }, [Look])
  const brushing = useRef(false)
  const stage = useRef<HTMLDivElement>(null)

  const frame = useMemo(() => (model ? frameOf(model.view) : null), [model])
  const editing = tab === 'edit'
  const range = model ? growthRange(model.measure.radius) : null
  const brushMax = Math.max(10, Math.round((model?.measure.radius ?? 50) / 2))

  const onOpened = useCallback((r: Opened, note?: string) => {
    setModel({ name: r.name, report: r.report, measure: r.measure, view: r.view, original: r.original, opened: r.original, wall: r.wall, source: r.source, unit: 'mm', cadFaces: r.cadFaces, bodies: r.bodies })
    setSteps([]); setSavedSteps('[]'); setCarryOn(null)
    if (!r.cadFaces) setTool(t => (t === 'cad' ? 'orbit' : t))
    setResult(null)
    // A scaffold belongs to the model it was built on.
    setScaffoldBuilt(null); setBuiltFor(null); setSizesOwn(false); setScaffoldFits(null)
    if (!r.measure.closed) setScaffold(s => (s.kind === 'inside' ? { ...s, kind: 'cells' } : s))
    setKeep(new Uint8Array(r.measure.triangles))
    setSizes(new Int8Array(r.measure.triangles))
    setSolid(new Uint8Array(r.measure.triangles))
    // Finer at rims' picks belong to the model they were picked on.
    setGradedDraft(g => ({ ...withoutLook(g), minSize: 0, rims: null })); setRimDraft(null); setLooked(null); setTapped(null); lookSides.current.clear(); setHoverLine(null); setAllLines(false)
    setSelection({ faces: new Uint8Array(r.measure.triangles), count: 0, area: 0 })
    setHistory({ undo: false, redo: false })
    setUnsaved(false)
    setShowOriginal(false)
    setCompare(false)
    // The cut starts through the middle of the new model.
    setSection({ on: false, at: frameOf(r.view).center[0], cut: null })
    // A new model starts at its own size, with long-triangle splitting off again (it is per model) and no old note.
    // A rhythm was for the model it was tapped on, and so were its rows.
    setSettings(s => ({ ...s, ...(s.beat ? { beat: null, aligned: false, stretch: null } : {}), size: startSize(r.measure.radius), splitLong: false, graded: s.graded ? { ...withoutLook(s.graded), minSize: Math.round(startSize(r.measure.radius) / 3 * 10) / 10, rims: null } : s.graded }))
    setSizeNote('')
    setFrameKey(k => k + 1)
    setProblem(r.report.problem ?? null)
    setStatus(note ?? `Opened ${r.name}: ${r.cadFaces ? `${fmt(r.cadFaces)} CAD faces read in ${fmt((r.readMs ?? 0) / 1000, 1)} s as ` : ''}${fmt(r.measure.triangles)} triangles, ${pct(r.measure.thinShare)} thin. Press Remesh to rebuild them evenly.`)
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
    setConfirm({ title: 'Discard your changes?', text: scaffoldBuilt ? 'The edits, remesh or scaffold haven’t been exported. Opening another model replaces them.' : 'The edits or remesh haven’t been exported. Opening another model replaces them.', confirm: 'Discard and open', action })
  }

  const openFile = async (file: File) => {
    setBusy({ kind: 'open' })
    setStatus(`Opening ${file.name}…`)
    try {
      const buffer = await file.arrayBuffer()
      if (isStep(file.name)) {
        setStatus(`Reading ${file.name}: loading the STEP reader the first time takes a few seconds…`)
        const read = await readStepFile(file.name, buffer)
        onOpened(await ask<Opened>({ type: 'openStep', name: file.name, read, gap: GAP_DEFAULT, sharpAngle: settings.sharpAngle }, [read.mesh.positions.buffer, read.mesh.indices.buffer, read.mesh.cad!.buffer]))
      } else onOpened(await ask<Opened>({ type: 'open', name: file.name, buffer, gap: GAP_DEFAULT, sharpAngle: settings.sharpAngle }, [buffer]))
    } catch (e) {
      // Bad input keeps the current work and says why.
      setStatus(`Couldn’t open ${file.name}. ${(e as Error).message}`)
    } finally { setBusy(null) }
  }

  // The slider moves at once; only the latest cut asked for is drawn, so fast key presses aren't lost.
  const sectionAsk = useRef(0)
  const refreshSection = useCallback(async (at: number) => {
    const n = ++sectionAsk.current
    setSection(s => ({ ...s, at }))
    try { const cut = await ask<Section>({ type: 'section', offset: at }); if (n === sectionAsk.current) setSection(s => ({ ...s, cut })) } catch { /* no model yet */ }
  }, [ask])

  // by: a remesh made by looking or to a rhythm, with its own settings, which the controls take once it is done.
  const runRemesh = async (by?: { settings: Settings; spots?: Spot[] }) => {
    if (!model || busy) return
    const id = by ? lookSides.current.size + 1 : undefined, sent = by?.settings ?? settings
    setBusy({ kind: 'remesh', pass: 0, passes: 10 })
    setStatus('Remeshing…')
    try {
      const r = await ask<Remeshed>({ type: 'remesh', settings: withRule(sent, scaffold), look: id }, [], p => p.type === 'progress' && setBusy({ kind: 'remesh', pass: p.pass, passes: p.passes, retrying: p.retrying }))
      const made = onRemeshed(r)
      if (by) {
        setSettings({ ...sent, splitLong: r.settings.splitLong }); if (by.spots) setLooked(by.spots); setTapped(sent.beat ?? null); setSizeBy('size'); setSizeNote('')
        setHistory({ undo: true, redo: false }); setMode('triangles')
        lookSides.current.set(id!, { before: { result, settings }, after: { result: made, settings: { ...sent, splitLong: r.settings.splitLong } } })
        const round = r.settings.beat ? roundOf(model.original) : null, planned = round && typeof round !== 'string' ? beatRows(round, r.settings, !!model.cadFaces) : null
        const from = r.settings.graded?.minSize ?? 0, flagged = r.check.flagged
        setStatus(r.settings.beat ? `Remeshed to your rhythm: ${fmt(r.measure.triangles)} triangles, in bands that follow it.${planned && planned.share < 1 ? ' The walls curve, so its differences are made smaller.' : ''}${planned && !bandsLaid(r.result, round as Profile, planned.rows) ? ' On these curved walls some bands sit elsewhere than they were drawn.' : ''}${flagged ? ` ${fmt(flagged)} flagged: see Quality.` : ''} Undo takes it back.` : `Remeshed by looking: ${fmt(r.measure.triangles)} triangles, aiming at ${mm(from)} where you looked longest and ${mm(r.settings.size)} where you didn’t look.${flagged ? ` ${fmt(flagged)} flagged: see Quality.` : ''} Undo takes it back.`)
        // A phone held sideways can't show all of the view: show the end with the message and Undo.
        if (window.matchMedia('(max-width: 899px)').matches) stage.current?.scrollIntoView({ block: window.innerHeight < 500 ? 'end' : 'center', behavior: 'instant' })
        return
      }
      if (tab === 'edit') { setTab('remesh'); setTool('orbit') }
      setStatus(remeshLine(r))
    } catch (e) {
      const message = (e as Error).message
      setStatus(message === 'Stopped.' ? 'Stopped. The model, its edits and the last remesh are as they were.' : `The remesh didn’t finish. ${message}`)
    } finally { setBusy(null) }
  }

  const onRemeshed = (r: Remeshed) => {
    // A runaway retried with long triangles split: the switch shows that it is now on.
    if (r.retried) setSettings(s => ({ ...s, splitLong: true }))
    const made: Result = { measure: r.measure, view: r.view, result: r.result, ms: r.ms, check: r.check, size: r.size, shape: shapeOf(r.settings), settings: r.settings }
    setResult(made)
    setSteps(r.steps)
    setUnsaved(true)
    setShowOriginal(false)
    if (section.on) void refreshSection(section.at)
    return made
  }

  // Tapping a rhythm: rows as Aligned rows lays them, at the stretch set there or else a small one. Its settings replace
  // the ones set only once Done is pressed.
  const openBeat = async (from: HTMLButtonElement) => {
    if (!model || busy) return
    const byKeys = from.matches(':focus-visible'), why = (s: string) => setStatus(`Tap a rhythm needs ${s}`)
    if (keep.some(x => x)) { why('every face free to change: choose Stop keeping on the kept faces in the Edit tab first.'); return }
    const prof = roundOf(model.original)
    if (typeof prof === 'string') { why('a round model standing upright, without holes in its walls, such as a cup or vase.'); return }
    const was = settings.graded?.looked, size = was?.length ? Math.min(sizeMax, Math.max(sizeMin, roundSize(evenBefore(model.original, was, settings.size)))) : settings.size
    const s: Settings = { ...settings, size, graded: null, aligned: true, spiral: 0, beat: null, stretch: settings.aligned && settings.stretch ? settings.stretch : { axis: 'z', angle: 0, ratio: 1.5 } }
    if (beatRows(prof, { ...withRule(s, scaffold), beat: [1, 1] }, !!model.cadFaces).rows.length < 3) { why('an upright wall between two edges or rims, at least four rows high. This model has none at this Triangle size.'); return }
    try {
      const m = await import('./look/BeatView')
      if (working.current) { setStatus('The view is busy. Try again in a moment.'); return }
      setExportMenu(false); setTool('orbit'); lookButton.current = from; lookByKeys.current = byKeys; setRings({ all: [], now: null })
      setLook({ kind: 'beat', screen: m.default, keys: byKeys, prof, settings: withRule(s, scaffold) })
    } catch { setStatus(`Couldn’t open it. ${NOT_LOADED}`) }
  }
  const openLook = async (from: HTMLButtonElement) => {
    if (!model || busy) return
    lookButton.current = from
    const byKeys = from.matches(':focus-visible')
    try { const m = await import('./look/LookView')
      // The 3D view may still be starting.
      for (let i = 0; i < 100 && !eye.current; i++) await new Promise(r => setTimeout(r, 50))
      if (!eye.current || working.current) { setStatus('The view is busy. Try again in a moment.'); return }
      setExportMenu(false); setTool('orbit'); lookByKeys.current = byKeys; setLook({ kind: 'look', screen: m.default, keys: byKeys }) }
    catch { setStatus(`Couldn’t open it. ${NOT_LOADED}`) }
  }
  // The sizes of a remesh by looking that makes as many triangles as an even one.
  const lookSizes = (m: Mesh, spots: Spot[], even: number) => {
    const size = Math.min(sizeMax, Math.max(sizeMin, roundSize(sameBudget(m, spots, even))))
    lookedFrom.current = { even, largest: size }
    return { size, minSize: Math.min(size, Math.max(sizeMin, roundSize(size / LOOK_RANGE))) }
  }
  // Smaller where you looked, off and on: off, the size is the even one again, so switching never makes it creep.
  const switchLook = (on: boolean) => {
    const g = settings.graded
    if (!model || !g || !looked) return
    const { size, minSize } = on ? lookSizes(model.original, looked, settings.size)
      : { size: Math.min(sizeMax, Math.max(sizeMin, roundSize(evenBefore(model.original, looked, settings.size)))), minSize: g.minSize }
    setSettings(s => ({ ...s, size, graded: { ...g, minSize: Math.min(size, minSize), looked: on ? looked : null, curves: on ? false : undefined } }))
  }
  // As many triangles as an even remesh at the size set, moved to where the look stayed.
  const doneLooking = (spots: Spot[]) => {
    setLook(null)
    if (!model) return
    // After an earlier look the size shown is its largest: the even size it came from is worked back.
    const was = settings.graded?.looked, even = was?.length ? evenBefore(model.original, was, settings.size) : settings.size
    const { size, minSize } = lookSizes(model.original, spots, even)
    void runRemesh({ spots, settings: { ...settings, stretch: null, aligned: false, spiral: 0, beat: null, size, graded: { ...gradedDraft, minSize, curves: false, rims: null, looked: spots } } })
  }

  // Stop ends only the engine's worker: the model, its edits and its undo history stay. If the mesh worker itself
  // doesn't answer within a second, it is restarted with the mesh as the page last saw it.
  const stop = async () => {
    const answered = await Promise.race([ask({ type: 'stop' }).then(() => true), new Promise<boolean>(r => setTimeout(() => r(false), 1000))])
    if (answered) return
    setBusy(null)
    const flagged: number[] = []
    result?.view.flags.forEach((f, i) => { if (f === 2) flagged.push(i) })
    const restore: RequestBody | null = model && { type: 'restore', unit: model.unit, opened: model.opened, original: model.original, result: result?.result ?? null, flagged, keep, sizes, solid, resultSettings: result?.settings ?? null, steps, source: model.source, gap: GAP_DEFAULT, sharpAngle: settings.sharpAngle, size: result?.size ?? 0 }
    restart(restore)
    let failed = ''
    if (restore) try { await ask(restore) } catch (e) { failed = (e as Error).message }
    setHistory({ undo: false, redo: false })
    setSelection(s => ({ faces: new Uint8Array(s.faces.length), count: 0, area: 0 }))
    // The pipes went with the old worker, so they can't be exported any more.
    setScaffoldBuilt(null); setBuiltFor(null)
    setStatus(failed ? `Stopped. ${failed}` : `Stopped. The mesh is as it was; undo starts again from here.${scaffoldBuilt ? ' Build the scaffold again to export it.' : ''}`)
  }

  // Recipes: save the steps recorded so far; run a saved one on the open model; after a stop, run the rest.
  const saveRecipe = () => {
    if (!model || !steps.length) return
    const recipe = makeRecipe(version, model.source, GAP_DEFAULT, steps, recipeScaffold)
    const name = `${model.name.replace(/\.(stl|obj|step|stp)$/i, '')}.remesh.json`
    download(JSON.stringify(recipe, null, 2), name, 'application/json')
    setSavedSteps(JSON.stringify([steps, recipeScaffold]))
    setStatus(`Saved ${name}: ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}. Run it again on a changed file with Run recipe.`)
  }

  const runRecipe = async (recipe: Recipe, from: number) => {
    if (!model || busy) return
    setBusy({ kind: 'run', step: from + 1, steps: recipe.steps.length })
    setCarryOn(null)
    const same = recipe.source && recipe.source.hash === model.source.hash
    try {
      const r = await ask<Ran>({ type: 'run', recipe, from }, [], p => p.type === 'progress' && setBusy({ kind: 'run', pass: p.pass, passes: p.passes, step: p.step, steps: p.steps }))
      // Faces made solid by the rest of a recipe leave the remesh there was (Session.run).
      onEdited(r.edited, r.edited.resultKept && !r.remeshed)
      if (r.remeshed) onRemeshed(r.remeshed)
      // The controls show the settings of the recipe's last remesh, so the next Remesh repeats it.
      const last = [...r.edited.steps].reverse().find(x => x.type === 'remesh')
      // A recipe without Graded or Stretched (1.0, 1.1) remeshes evenly.
      if (last?.type === 'remesh') { setSettings(s => ({ ...s, graded: null, stretch: null, aligned: false, spiral: 0, beat: null, ...last.settings })); setTapped(last.settings.beat ?? null); if (last.settings.stretch && !last.settings.graded) setAlignedDraft(!!last.settings.aligned); setLooked(last.settings.graded?.looked ?? null) }
      // The Scaffold tab takes the recipe's settings (1.7), so Build scaffold makes the same scaffold.
      const sc = recipe.scaffold
      if (sc) { setScaffold(s => ({ ...sc, sizes: sc.sizes ?? s.sizes })); setSizesOwn(!!sc.sizes) }
      if (r.stoppedAt !== null) {
        setCarryOn({ recipe, from: r.stoppedAt + 1 })
        setTab('edit')
        setStatus(`${r.message} Do that step by hand, then choose Run the rest.`)
      } else {
        setStatus(`${from ? '' : same ? 'On the same file: ' : recipe.source ? `On a changed file (the recipe was made on ${recipe.source.name}): ` : ''}${r.message}${r.remeshed ? ` ${remeshLine(r.remeshed)}` : ''}${from ? ` Step ${from} was left for you to do by hand.` : ' Undo goes back to before the run.'}`)
      }
    } catch (e) { setStatus(`The recipe didn’t run. ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  const openRecipe = async (file: File) => {
    try { await runRecipe(parseRecipe(await file.text()), 0) }
    catch (e) { setStatus(`Couldn’t open ${file.name}. ${(e as Error).message}`) }
  }

  const select = async (op: SelectOp, extra: Partial<{ point: [number, number, number]; radius: number; add: boolean; face: number }> = {}) => {
    try {
      const r = await ask<Selection>({ type: 'select', op, ...extra })
      setSelection({ faces: r.selection, count: r.count, area: r.area })
      if (op === 'flagged') { setTab('edit'); setStatus(`Selected ${fmt(r.count)} faces under and around the flagged triangles. Choose Keep as it is, then Remesh again.`) }
    } catch (e) { setStatus((e as Error).message) }
  }

  // keepResult: an edit the remesh doesn't depend on (solid faces), so the remesh shown stays.
  const onEdited = (r: Edited, keepResult = r.resultKept) => {
    setModel(m => (m ? { ...m, measure: r.measure, view: r.view, original: r.original, wall: r.wall, unit: r.unit, opened: r.opened, report: r.report ?? m.report } : m))
    // After a change of scale (units, or undo and redo across one) a size outside the new range starts again.
    const [lo, hi] = sizeRange(r.measure)
    setSettings(s => (s.size < lo - 1e-9 || s.size > hi + 1e-9 ? { ...s, size: startSize(r.measure.radius) } : s))
    setSizeNote('')
    // Places looked at are in mm, so another unit leaves them behind.
    if (model && r.unit !== model.unit) { setLooked(null); setSettings(s => (s.graded ? { ...s, graded: withoutLook(s.graded) } : s)) }
    setSteps(r.steps)
    setKeep(r.keep)
    setSizes(r.sizes)
    setSolid(r.solid)
    setSelection({ faces: r.selection, count: r.selection.reduce((a, b) => a + b, 0), area: 0 })
    setHistory({ undo: r.canUndo, redo: r.canRedo })
    const side = r.look && crossLook(lookSides.current, r.look.id, r.look.side, { result, settings })
    if (side) { setResult(r.resultKept ? side.result : null); setSettings(side.settings); setTapped(side.settings.beat ?? null); if (!side.result) setCompare(false) }
    else if (!keepResult) { setResult(null); setCompare(false) }
    setUnsaved(true)
    setStatus(side ? (r.look!.side === 'before' ? 'Undone: the remesh and its settings are as they were before.' : beatIn(side.result?.settings) && r.resultKept ? 'Redone: the remesh to your rhythm is back.' : side.result?.settings.graded?.looked && r.resultKept ? 'Redone: the remesh by looking is back.' : 'Redone.') : r.message)
    if (section.on) void refreshSection(section.at)
  }

  // Reads an STL or OBJ's numbers in another unit; the Triangle size starts again for the new scale.
  const setUnits = async (unit: Unit) => {
    if (!model || busy) return
    setBusy({ kind: 'edit' })
    try {
      const r = await ask<Edited>({ type: 'units', unit })
      onEdited(r)
      setSettings(s => ({ ...s, size: startSize(r.measure.radius) }))
    } catch (e) { setStatus((e as Error).message) }
    finally { setBusy(null) }
  }

  const edit = async (op: 'delete' | 'keep' | 'unkeep' | 'openTop' | 'finer' | 'coarser' | 'resetSize' | 'solid' | 'unsolid' | 'undo' | 'redo') => {
    if (!model || busy) return
    setBusy({ kind: 'edit' })
    try { onEdited(await ask<Edited>(op === 'undo' || op === 'redo' ? { type: op } : { type: 'edit', op })) }
    catch (e) { setStatus((e as Error).message) }
    finally { setBusy(null) }
  }


  const exportAs = async (format: 'stl' | 'obj' | 'cells') => {
    if (!model) return
    setBusy({ kind: 'export' })
    try {
      const r = await ask<Extract<Reply, { type: 'exported' }>>({ type: 'export', format, name: model.name, version, of: showingModel ? 'model' : 'result', sharpAngle: cellAngle })
      download(r.data, r.filename, format === 'stl' ? 'model/stl' : 'model/obj')
      // Cells are a pattern made from the mesh, not the mesh itself, so they don't count as saving it.
      if (format !== 'cells') setUnsaved(false)
      setStatus(`Saved ${r.filename}, in millimetres${r.cells !== undefined ? `: ${fmt(r.cells)} cells, one polygon each` : ''}.`)
    } catch (e) { setStatus(`Couldn’t export. ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  // Send to Growth Studio, on the same origin. With a Growth Studio tab open, it gets the mesh and asks there before
  // replacing unsaved work; with none, a new tab opens at once (inside the click, as Safari requires) and reads it.
  const lastNewTab = useRef(0)
  const sendToGrowth = () => {
    if (!model) return
    const mesh = result?.result ?? model.original, m = result?.measure ?? model.measure
    const used = [...steps].reverse().find(x => x.type === 'remesh')
    const sharpAngle = result && used?.type === 'remesh' ? used.settings.sharpAngle : settings.sharpAngle
    const record = makeRecord(mesh, { name: model.name, appVersion: version, splitLength: result?.size ?? null, sharpAngle, closed: m.closed, rims: m.rims })
    const to = growth.current?.open() ?? null
    // A double click would open a second new tab before the first says hello.
    if (!to && Date.now() - lastNewTab.current < 1500) return
    if (!to) lastNewTab.current = Date.now()
    const tab = to ? null : window.open(`${GROWTH_URL}?from=remesh-studio&id=${record.id}`, '_blank')
    if (!to && !tab) { setStatus('The browser blocked the new tab. Allow pop-ups for this site, or use Export OBJ and open it in Growth Studio.'); return }
    const what = `${record.name}: ${fmt(record.indices.length / 3)} triangles${record.splitLength ? `, split length ${fmt(record.splitLength, 1)} mm` : ''}`
    putRecord(record).then(async () => {
      if (!to) { setStatus(`Sent ${what}, to Growth Studio in a new tab.`); return }
      setStatus(`Sending ${what}, to the Growth Studio tab already open…`)
      if (await growth.current!.send(record.id, to)) setStatus(`Sent ${what}, to the Growth Studio tab already open. It asks there before replacing unsaved work.`)
      else {
        void deleteRecord(record.id).catch(() => {})
        setStatus('The Growth Studio tab didn’t answer; it may have closed. Send again to open it in a new tab.')
      }
    }).catch((e: Error) => {
      void deleteRecord(record.id).catch(() => {})
      setStatus(`Couldn’t send it. ${e.message} Use Export OBJ instead.`)
    })
  }

  const onPick = (p: Pick) => {
    if (!editing || tool === 'orbit') return
    if (tool === 'flat' || tool === 'cad') { if (p.kind === 'down') void select(tool, { face: p.face, add: !p.alt }) }
    else if (p.kind === 'up') brushing.current = false
    else if (p.kind === 'down' || brushing.current) {
      brushing.current = true
      void select('brush', { point: p.point, radius: brushSize, add: !p.alt, face: p.face })
    }
  }

  const toggleSection = () => {
    setSection(s => ({ ...s, on: !s.on }))
    if (!section.on && model) void refreshSection(section.at)
  }


  const [sizeMin, sizeMax] = model ? sizeRange(model.measure) : [0.5, 16]
  // The slider is logarithmic, so each step is the same share bigger over the wide range: 0 to SLIDER_STEPS.
  const toSlider = (x: number) => Math.round(SLIDER_STEPS * Math.log(Math.max(sizeMin, Math.min(sizeMax, x)) / sizeMin) / Math.log(sizeMax / sizeMin || 2))
  const fromSlider = (t: number) => Math.min(sizeMax, Math.max(sizeMin, roundSize(sizeMin * (sizeMax / sizeMin) ** (t / SLIDER_STEPS))))
  const showingModel = editing || showOriginal || !result
  const shown = showingModel || Look ? model?.view ?? null : result!.view
  // The remesh is stretched (Stretched, or Graded with Stretched too), so Growth Studio splits its long edges at once.
  const sentStretched = result?.shape === 'stretched' || !!stretchOf(result?.settings)
  // The Cells view's walls, asked for when the view is on and the mesh shown changes.
  // Cells split at sharp edges at the Sharp edges angle, or only at rims with Sharp edges off.
  const cellAngle = settings.keepSharp ? settings.sharpAngle : null
  // Scaffold: its settings, the last build, and what it was built from, so a change marks it stale.
  // Cells and Woven come from the remesh when there is one (Original or Compare shown or not), else the model.
  const scaffoldSurface = result ? result.result : model?.original ?? null
  // The length the sliders and sizes follow: the remesh's Triangle size, or a tenth of the model's radius; for Inside,
  // the cells' size.
  const cellSize = (kind: ScaffoldSettings['kind'], cells = scaffold.cells) => {
    if (!model) return 1
    if (kind === 'inside') { const [x, y, z] = model.measure.size; return Math.cbrt((0.5 * x * y * z) / Math.max(1, cells)) }
    if (scaffold.cellsFrom === 'own') return scaffold.own.size
    // Cells from looking run from a quarter of the size to all of it: pipes for the middle, so the small ones stay open.
    const g = result?.settings.graded
    return result ? (g?.looked?.length ? Math.sqrt(g.minSize * result.size) : result.size) : model.measure.radius / 10
  }
  const scaffoldScale = cellSize(scaffold.kind)
  // The solid faces, as a key: painting them changes the scaffold to build.
  const solidCount = useMemo(() => solid.reduce((a, b) => a + b, 0), [solid])
  // Every face Solid leaves the cells nothing to be made from (1.12): Build scaffold says so instead of failing.
  const allSolid = !!model && scaffold.kind !== 'inside' && solidCount > 0 && solidCount === solid.length
  const solidKey = useMemo(() => { let h = 2166136261; solid.forEach((x, f) => { if (x) h = Math.imul(h ^ f, 16777619) }); return `${solidCount}:${h >>> 0}` }, [solid, solidCount])
  // Until the user sets a thickness, the pipes are fitted to the cells' size as it is now, so the sliders always show
  // what a build makes (they used to be fitted on the first build only, and drifted from what was shown).
  const fitted: ScaffoldSettings = sizesOwn ? scaffold : { ...scaffold, sizes: fitSizes(scaffold.kind, scaffoldScale) }
  const scaffoldKey = JSON.stringify(fitted) + (scaffold.kind !== 'inside' ? `|${cellAngle}|${solidKey}` : '')
    + (scaffold.kind !== 'inside' && scaffold.cellsFrom === 'own' ? `|${settings.sharpAngle}|${settings.keepSharp}|${settings.keepRims}|${settings.cadBorders}` : '')
  // Inside, and cells of their own, are made from the model as edited; the rest from the mesh shown.
  const ownCells = scaffold.kind !== 'inside' && scaffold.cellsFrom === 'own'
  const scaffoldFrom = scaffold.kind === 'inside' || ownCells ? model?.original : scaffoldSurface
  const scaffoldStale = !builtFor || builtFor.key !== scaffoldKey || builtFor.mesh !== scaffoldFrom
  const pipesShown = tab === 'scaffold' && !!scaffoldBuilt
  // Self-supporting's segments still too flat to print, drawn red over the pipes as built (not over faded ones).
  const flaggedAt = scaffoldBuilt?.stats.steep?.rule?.at
  const flagged = useMemo(() => (flaggedAt?.length ? Float32Array.from(flaggedAt) : null), [flaggedAt])
  // STEP has a size limit: past it, the export is offered greyed out, saying why.
  const stepTooBig = !!scaffoldBuilt && scaffoldBuilt.quads > MAX_STEP_FACES
  // Solid faces (1.12) are fused with the pipes as triangles, which STEP's NURBS export can't carry.
  const stepHasPlate = !!scaffoldBuilt?.stats.solid
  const stepTooBigTip = scaffoldBuilt ? `Too large for STEP: about ${fmt(Math.round(tubeSizes(scaffoldBuilt.quads).step / 1e6))} MB and ${fmt(scaffoldBuilt.quads)} faces, more than CAD apps open in reasonable time (${fmt(MAX_STEP_FACES)} at most). Export STL, or use larger cells.` : ''
  // Fit to the cells: the thicknesses follow the cells again, from here on, until the user sets one.
  const fitScaffold = () => {
    setSizesOwn(false)
    return fitSizes(scaffold.kind, scaffoldScale)
  }
  const setScaffoldPatch = (patch: Partial<ScaffoldSettings>) => {
    if (patch.sizes) setSizesOwn(true)
    // A thickness set by hand starts from what the sliders show, the fitted sizes.
    setScaffold(s => ({ ...s, ...(patch.sizes || sizesOwn ? {} : { sizes: fitted.sizes }), ...patch }))
    const resizes = (patch.kind && patch.kind !== scaffold.kind) || (patch.cells !== undefined && patch.cells !== scaffold.cells) || (patch.own && patch.own.size !== scaffold.own.size) || (patch.cellsFrom && patch.cellsFrom !== scaffold.cellsFrom)
    if (resizes && sizesOwn) setStatus('The pipe thicknesses stay as you set them. Fit to the cells sets them for these cells.')
  }
  const buildScaffold = async () => {
    if (!model || busy) return
    if (allSolid) { setStatus(ALL_SOLID); return }
    setBusy({ kind: 'scaffold' })
    setStatus('Building the scaffold…')
    const asked = fitted
    try {
      const cellRemesh = ownCells ? { sharpAngle: settings.sharpAngle, keepSharp: settings.keepSharp, keepRims: settings.keepRims, cadBorders: settings.cadBorders, graded: null, size: scaffold.own.size, stretch: scaffold.own.stretch } : null
      const r = await ask<Scaffolded>({ type: 'scaffold', settings: asked, of: result ? 'result' : 'model', sharpAngle: cellAngle, cellRemesh }, [],
        p => p.type === 'progress' && setBusy({ kind: 'scaffold', pass: p.pass, passes: p.passes, fusing: p.fusing }))
      setScaffoldBuilt(r)
      setScaffoldFits(null)
      // On a phone the panel sits below the view: bring the view, with the pipes, back into sight.
      if (window.matchMedia('(max-width: 899px)').matches) document.querySelector('main canvas')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
      setBuiltFor({ key: scaffoldKey, mesh: scaffoldFrom })
      const warn = r.stats.touching || (r.stats.closest !== undefined && r.stats.closest < 0.3) ? wovenAdvice(r.stats) : r.stats.outside ? ` ${fmt(r.stats.outside)} points of the pipes lie outside the skin: a larger Edge clearance keeps them in.` : ''
      setStatus(`Scaffold built: ${fmt(r.stats.struts)} struts round ${fmt(r.stats.nodes)} joints, in ${fmt(r.ms / 1000, 1)} s.${r.source === 'own' ? ` Its cells come from their own remesh of ${fmt(r.cellTriangles)} triangles; the remesh you export is as it was.` : ''}${warn}${steepLine(r.stats, asked.leastAngle, { aligned: !!result?.settings.aligned && !ownCells, twisted: !!twistOf(result?.settings) && !ownCells, reshape: asked.reshape })}${solidLine(r.stats)}${piecesLine(r.stats, asked.kind === 'woven')}`)
    } catch (e) {
      const m = (e as Error).message, fit = /(?:Triangle size|Size across) of ([0-9.]+) mm or more/.exec(m)
      setScaffoldFits(fit ? +fit[1] : null)
      setStatus(m === 'Stopped.' ? 'Stopped. The scaffold is as it was.' : `Couldn’t build the scaffold. ${m}${fit ? ' Use cells of that size in the Scaffold tab.' : ''}`)
    }
    finally { setBusy(null) }
  }
  const exportScaffold = async (format: 'scaffold-stl' | 'scaffold-obj' | 'scaffold-step') => {
    if (!model || busy) return
    setBusy({ kind: 'export' })
    try {
      const r = await ask<Extract<Reply, { type: 'exported' }>>({ type: 'export', format, name: model.name, version, levels: 2 })
      download(r.data, r.filename, format === 'scaffold-stl' ? 'model/stl' : format === 'scaffold-obj' ? 'model/obj' : 'model/step')
      setStatus(`Saved ${r.filename}, in millimetres${r.note ? `: ${r.note}` : ''}.`)
    } catch (e) { setStatus(`Couldn’t export. ${(e as Error).message}`) }
    finally { setBusy(null) }
  }

  // Keys: Space remesh or stop, O B F C tools, ⌘S save the recipe, T open the top, Delete, ⌘Z and ⇧⌘Z, [ ] brush size, V view, G original,
  // ? shortcuts, Esc back to orbit.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      // Space builds from a slider too (it does nothing there), not from a switch or a text field.
      if ((t.closest('input, select, textarea') && !(e.key === ' ' && (t as HTMLInputElement).type === 'range')) || help || confirm || Look) return
      const k = e.key.toLowerCase()
      if (e.key === ' ' && exportMenu) { e.preventDefault(); setExportMenu(false); return }
      if (e.key === ' ' && !t.closest('button')) { e.preventDefault(); if (busy?.kind === 'remesh' || busy?.kind === 'run' || (busy?.kind === 'scaffold' && busy.passes)) void stop(); else if (tab === 'scaffold') void buildScaffold(); else void runRemesh() }
      else if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); void edit(e.shiftKey ? 'redo' : 'undo') }
      else if ((e.metaKey || e.ctrlKey) && k === 's') { e.preventDefault(); saveRecipe() }
      else if (e.metaKey || e.ctrlKey || e.altKey) return
      else if (k === 'o') setTool('orbit')
      else if (k === 'b') { setTab('edit'); setTool('brush') }
      else if (k === 'f') { setTab('edit'); setTool('flat') }
      else if (k === 'c') { if (model?.cadFaces) { setTab('edit'); setTool('cad') } }
      // Edits clear the remesh, so their keys work only in the Edit tab, not by accident elsewhere.
      else if (k === 't') { if (tab === 'edit') void edit('openTop') }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (tab === 'edit' && selection.count) void edit('delete') }
      else if (e.key === '[') setBrushSize(s => Math.max(0.5, Math.round(s * 0.8 * 10) / 10))
      else if (e.key === ']') setBrushSize(s => Math.min(brushMax, Math.round(s * 1.25 * 10) / 10))
      else if (k === 'v') setMode(m => (m === 'shaded' ? 'triangles' : m === 'triangles' ? 'quality' : m === 'quality' ? 'cells' : m === 'cells' ? 'gap' : m === 'gap' ? 'climb' : 'shaded'))
      else if (k === 'g') { if (result && !editing) setShowOriginal(o => !o) }
      else if (e.key === 'Escape') setTool('orbit')
      else if (e.key === '?') setHelp(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const [cellsView, setCellsView] = useState<{ for: ViewMesh; angle: number | null; walls: Float32Array; count: number } | null>(null)
  const cellsReady = cellsView?.for === shown && cellsView?.angle === cellAngle
  useEffect(() => {
    if (mode !== 'cells' || !shown || cellsReady) return
    let live = true
    ask<CellsView>({ type: 'cells', of: showingModel ? 'model' : 'result', sharpAngle: cellAngle })
      .then(r => { if (live) setCellsView({ for: shown, angle: cellAngle, walls: r.walls, count: r.count }) })
      .catch((e: Error) => { if (live) setStatus(`Couldn’t make the cells. ${e.message}`) })
    return () => { live = false }
  }, [mode, shown, showingModel, cellsReady, cellAngle, ask])
  const cellsShown = mode === 'cells' && cellsReady ? cellsView!.walls : null
  const marks = useMemo(() => {
    if (!showingModel || !model) return null
    const out = new Uint8Array(selection.faces.length)
    for (let f = 0; f < out.length; f++) out[f] = (selection.faces[f] ? 1 : 0) | (keep[f] ? 2 : 0) | (sizes[f] < 0 ? 4 : sizes[f] > 0 ? 8 : 0) | (solid[f] ? 16 : 0)
    return out
  }, [showingModel, model, selection, keep, sizes, solid])
  const after = result?.measure
  const before = model?.measure
  const inRange = range ? settings.size >= range.min - 1e-9 && settings.size <= range.max + 1e-9 : true
  const kept = keep.reduce((a, b) => a + b, 0)
  // A triangle can both face away and sit too far off; it is flagged once.
  const flaggedCount = result ? result.check.flagged : 0
  const clipX = section.on && frame && model ? section.at : null
  const sizeX = model ? model.measure.size[0] : 100
  // A suggested unit when an STL or OBJ looks the wrong size for millimetres.
  const across = model ? Math.max(...model.measure.size) : 0
  // Every unit that would put it between 20 and 500 mm is offered.
  const unitHint: { text: string; units: Unit[] } | null = !model || model.source.kind === 'step' || model.unit !== 'mm' ? null
    : across < 5 ? (() => { const us = (['cm', 'inch', 'm'] as Unit[]).filter(x => across * UNITS[x] >= 20 && across * UNITS[x] <= 500); return { text: `This is ${fmt(across, across < 0.1 ? 3 : 2)} mm across.${us.length ? ` Is it in ${us.join(' or ')}?` : ''}`, units: us } })()
      : across > 2000 ? { text: `This is ${fmt(across / 1000, 1)} m across. If that’s wrong, check the units it was exported in.`, units: [] } : null
  // The estimate of the triangles a remesh will make: the free surface by its area, sharp lines (when kept) and rims;
  // kept faces counted exactly, after the remesh's own split of their long edges.
  const keptArea = useMemo(() => (model && kept ? selectionArea(model.original, keep) : 0), [model, keep, kept])
  const keptTriangles = useMemo(() => (model && kept ? splitKeptEdges(model.original, keep, settings.size).keep.reduce((a, b) => a + b, 0) : 0), [model, keep, kept, settings.size])
  const freeArea = model ? Math.max(0, model.measure.area - keptArea) : 0
  const freeShare = model && model.measure.area > 0 ? freeArea / model.measure.area : 1
  const lineLength = model ? ((settings.keepSharp ? model.measure.sharpLength : 0) + model.measure.rimLength) * freeShare : 0
  const shape = shapeOf(settings)
  // Stretched: even on the model squeezed along the direction, so the estimate uses the squeezed area.
  const stretchArea = useMemo(() => (model && settings.stretch ? squeezedArea(model.original, settings.stretch) : 0), [model, settings.stretch])
  const areaFor = stretchOf(settings) && model && model.measure.area > 0 ? freeArea * stretchArea / model.measure.area : freeArea
  // Rows in a rhythm are taller than even by its mean, so there are fewer.
  const rhythm = beatIn(settings), taller = rhythm ? rhythm.reduce((a, b) => a + b, 0) / rhythm.length : 1
  const estimate = model ? estimateTriangles(areaFor / taller, lineLength, settings.size, settings.keepSharp) + keptTriangles : 0
  // Graded: between all at the largest size and all at the smallest; where it lands depends on how the surface bends.
  const gradedMost = model && settings.graded ? estimateTriangles(areaFor, lineLength, settings.graded.minSize, settings.keepSharp) + keptTriangles : 0
  // Finer at rims (1.8): the model's rims and lines of sharp edges, the ones picked (null where a pick's line is gone)
  // and the one pointed at in the list, drawn in the view.
  // Only in Graded, where they are picked: on a big model they take a while.
  const current = model?.original ?? null, gradedOn = !!settings.graded
  const lines = useMemo(() => (current && gradedOn ? edgeLines(current, settings.sharpAngle) : []), [current, gradedOn, settings.sharpAngle])
  // The Overhang view: the Scaffold tab's Least angle and the remesh's stretch, and each face's colour, worked out once
  // for the view and its key. With Aligned rows on, their taller rows count, if the remesh can lay this model in them;
  // if not (not round, openings, kept faces), it says why and shows the remesh without them.
  const stretchSet = settings.stretch, alignedSet = !!settings.aligned && !settings.graded
  const alignedRound = useMemo(() => (mode === 'climb' && alignedSet && current ? roundOf(current) : null), [mode, alignedSet, current])
  const alignedWhyNot = !alignedSet ? null : kept > 0 ? KEEP_REFUSAL : typeof alignedRound === 'string' ? alignedRound : null
  // With Aligned rows, the printable rule they follow (1.10), from the Scaffold tab as the next remesh would take it.
  const climbRule = useMemo(() => (alignedSet && !alignedWhyNot ? rowRuleOf(scaffold) : null), [alignedSet, alignedWhyNot, scaffold])
  const spiralSet = alignedSet ? settings.spiral ?? 0 : 0
  // Twist (1.14, look only): where its walls are, for its hint and the Overhang view, once a model.
  const twistShown = !!stretchSet && alongZ(stretchSet) && !settings.aligned && !settings.graded
  const radii = useMemo(() => (twistShown && current ? twistRadiiOf(current) : null), [twistShown, current])
  const twistSet = radii ? twistOf(settings) : 0
  const climbTwist = useMemo(() => (twistSet && radii ? { lean: twistSet, cx: radii.cx, cy: radii.cy, widest: radii.widest } : null), [twistSet, radii])
  const climb = useMemo<Climb>(() => ({ angle: scaffold.leastAngle, stretch: stretchSet && stretchSet.ratio > 1 ? stretchSet : null, aligned: alignedSet && !alignedWhyNot, rule: climbRule, spiral: spiralSet, twist: climbTwist }), [scaffold.leastAngle, stretchSet, alignedSet, alignedWhyNot, climbRule, spiralSet, climbTwist])
  const climbView = useMemo(() => (mode === 'climb' && shown ? climbFaces(shown.positions, shown.indices, climb) : null), [mode, shown, climb])
  const span = useMemo(() => (model ? spanOf(model.original) : 0), [model])
  const rimGrading = settings.graded?.rims ?? null
  const picked = useMemo(() => (rimGrading ? rimGrading.picks.map(p => findPick(lines, p, span)) : []), [rimGrading, lines, span])
  const segmentsOf = useCallback((ls: (EdgeLine | null)[]) => {
    if (!model || !ls.some(Boolean)) return null
    const P = model.original.positions, out: number[] = []
    for (const l of ls) if (l) for (const v of l.segments) out.push(P[3 * v], P[3 * v + 1], P[3 * v + 2])
    return Float32Array.from(out)
  }, [model])
  // The rows drawn while a rhythm is tapped, and the one playing, as circles.
  const circles = useCallback((list: Ring[]) => {
    if (Look?.kind !== 'beat' || !list.length) return null
    const { cx, cy } = Look.prof, n = 96, out: number[] = []
    for (const { r, z } of list) for (let i = 0; i < n; i++) for (const t of [i, i + 1]) out.push(cx + r * Math.cos((2 * Math.PI * t) / n), cy + r * Math.sin((2 * Math.PI * t) / n), z)
    return Float32Array.from(out)
  }, [Look])
  const ringLines = useMemo(() => circles(rings.all), [circles, rings.all]), ringNow = useMemo(() => (rings.now ? circles([rings.now]) : null), [circles, rings.now])
  const pickedOn = picked.filter(Boolean).length, pickedGone = picked.length - pickedOn
  const rimsGone = !!rimGrading && rimGrading.picks.length > 0 && pickedOn === 0
  const pickedLines = useMemo(() => (tab === 'remesh' && rimGrading ? segmentsOf(picked) : null), [tab, rimGrading, picked, segmentsOf])
  const hoverLines = useMemo(() => (tab === 'remesh' && hoverLine !== null && lines[hoverLine] ? segmentsOf([lines[hoverLine]]) : null), [tab, hoverLine, lines, segmentsOf])
  // A line's name: where it is (at the top or bottom of the model, or its height), and how long.
  const zRange = useMemo(() => { let lo = Infinity, hi = -Infinity; if (model) for (let i = 2; i < model.original.positions.length; i += 3) { lo = Math.min(lo, model.original.positions[i]); hi = Math.max(hi, model.original.positions[i]) } return [lo, hi] }, [model])
  const lineName = (l: EdgeLine) => {
    const near = Math.max(0.05, (zRange[1] - zRange[0]) * 0.01), what = l.kind === 'rim' ? 'Rim' : 'Sharp edge'
    const where = l.high >= zRange[1] - near && l.low >= zRange[1] - 2 * near ? 'at the top' : l.low <= zRange[0] + near && l.high <= zRange[0] + 2 * near ? 'at the bottom'
      : Math.abs(l.high - l.low) < near ? `at Z ${fmt(l.low, 1)}` : `from Z ${fmt(l.low, 1)} to ${fmt(l.high, 1)}`
    return `${what} ${where}, ${mm(l.length)}`
  }
  const setRims = (on: boolean) => {
    if (!settings.graded) return
    if (!on) { setRimDraft(settings.graded.rims ?? rimDraft); setGraded({ rims: null }); return }
    // The highest rim at least half as long as the longest, so not a small hole in a scan.
    const rims = lines.filter(l => l.kind === 'rim'), longest = Math.max(0, ...rims.map(l => l.length))
    const first = rims.find(l => l.length >= longest / 2) ?? lines[0]
    const back = rimDraft && rimDraft.picks.some(p => findPick(lines, p, span)) ? rimDraft : null
    const reach = Math.min(REACH_RANGE[1], Math.max(REACH_RANGE[0], Math.round(span / 3)))
    setGraded({ rims: back ?? { picks: first ? [pickOf(first)] : [], reach } })
  }
  const toggleLine = (l: EdgeLine) => {
    if (!rimGrading) return
    // Off drops every pick standing for it; on adds it, and drops picks whose lines are gone.
    setGraded({ rims: { ...rimGrading, picks: picked.includes(l) ? rimGrading.picks.filter((_, i) => picked[i] !== l) : [...rimGrading.picks.filter((_, i) => picked[i]), pickOf(l)] } })
  }
  const painted = useMemo(() => { let finer = 0, coarser = 0; for (const l of sizes) { if (l < 0) finer++; else if (l > 0) coarser++ } return { finer, coarser } }, [sizes])
  const setShape = (to: 'even' | 'graded' | 'stretched') => {
    setSizeNote('')
    // Leaving a look for Even or Stretched: the size goes back to the one it was made from.
    const was = settings.graded?.looked
    if (to !== 'graded' && was?.length && model) { const size = Math.min(sizeMax, Math.max(sizeMin, roundSize(evenBefore(model.original, was, settings.size)))); setSettings(s => ({ ...s, size })) }
    if (to === 'graded') { if (sizeBy === 'count') setSizeBy('size'); setSettings(s => ({ ...s, stretch: null, aligned: false, graded: { ...gradedDraft, minSize: gradedDraft.minSize > 0 && gradedDraft.minSize < s.size ? gradedDraft.minSize : Math.max(0.1, Math.round(s.size / 3 * 10) / 10) } })) }
    else if (to === 'stretched') setSettings(s => ({ ...s, graded: null, stretch: stretchDraft, aligned: alignedDraft && alongZ(stretchDraft) }))
    else setSettings(s => ({ ...s, graded: null, stretch: null, aligned: false }))
  }
  const setGraded = (g: Partial<Graded>) => {
    if (!settings.graded) return
    const next = { ...settings.graded, ...g }
    setGradedDraft(withoutLook(next)); setSettings(s => ({ ...s, graded: next }))
  }
  const setStretch = (t: Partial<Stretch>) => {
    if (!settings.stretch) return
    const next = { ...settings.stretch, ...t }
    // Rows from a rhythm are on without the switch having been used.
    const rows = alignedDraft || !!settings.aligned
    setAlignedDraft(rows); setStretchDraft(next); setSettings(s => ({ ...s, stretch: next, aligned: !s.graded && rows && alongZ(next) }))
  }
  const setAligned = (on: boolean) => { setAlignedDraft(on); setSettings(s => ({ ...s, aligned: on && !s.graded && !!s.stretch && alongZ(s.stretch) })) }
  const stretchWallNote = model?.wall && settings.stretch && model.wall.thickness / settings.stretch.ratio < settings.size
    ? `Squeezed ${settings.stretch.ratio}×, the thinnest wall or gap, ${fmt(model.wall.thickness, 2)} mm, is ${fmt(model.wall.thickness / settings.stretch.ratio, 2)} mm across the triangles if it lies across the direction: the remesh may cross it there. Check Quality afterwards, or use a smaller stretch.` : ''
  // The size field shows the size, or the estimated count in Count mode; it is set while you aren't typing in it.
  const fieldShown = sizeBy === 'size' ? settings.size.toFixed(settings.size < 1 ? 2 : 1) : fmt(roundTo3(estimate))
  useEffect(() => { if (!fieldFocused.current) setFieldText(fieldShown) }, [fieldShown])
  const commitField = () => {
    // Leaving the field without changing it changes nothing (a rounded count would otherwise move the size).
    if (fieldText.trim() === fieldShown) return
    // A size takes a decimal comma (4,5 mm); a count takes commas between thousands (30,000).
    const value = Number(sizeBy === 'size' ? fieldText.trim().replace(',', '.') : fieldText.replace(/[,\s]/g, ''))
    if (!model || busy || !(value > 0) || !Number.isFinite(value)) { setFieldText(fieldShown); return }
    const wanted = sizeBy === 'size' ? value : sizeForTriangles(areaFor / taller, lineLength, Math.max(1, value - keptTriangles), settings.keepSharp)
    if (!Number.isFinite(wanted)) { setFieldText(fieldShown); return }
    const size = Math.min(sizeMax, Math.max(sizeMin, roundSize(wanted)))
    setSettings(s => ({ ...s, size }))
    const clipped = Math.abs(size - wanted) > 0.05
    setSizeNote(!clipped ? '' : sizeBy === 'size'
      ? `${fmt(value, value < 1 ? 2 : 1)} mm is outside this model’s range, so it is ${mm(size)}.`
      : `${fmt(value)} triangles needs about ${mm(wanted)}; the ${wanted < size ? 'smallest' : 'largest'} size here is ${mm(size)}, about ${fmt(roundTo3(estimateTriangles(areaFor / taller, lineLength, size, settings.keepSharp) + keptTriangles))} triangles.`)
    setFieldText(sizeBy === 'size' ? size.toFixed(size < 1 ? 2 : 1) : fmt(roundTo3(estimateTriangles(areaFor / taller, lineLength, size, settings.keepSharp) + keptTriangles)))
    // A Graded remesh's smallest size stays under its largest.
    if (settings.graded && settings.graded.minSize > size) setGraded({ minSize: size })
  }
  const cx = frame ? frame.center[0] : 0
  const recipeDirty = steps.length > 0 && JSON.stringify([steps, recipeScaffold]) !== savedSteps
  const stepCad = !!model?.cadFaces

  // A button clicked with the mouse lets go of focus, so Space keeps meaning Remesh (keyboard focus stays as it is).
  useEffect(() => {
    const up = (e: MouseEvent) => { if (e.detail > 0) (e.target as HTMLElement).closest<HTMLElement>('button, [role="tab"]')?.blur() }
    document.addEventListener('click', up)
    return () => document.removeEventListener('click', up)
  }, [])
  // Unavailable buttons stay reachable with Tab, so their tooltips can say why, but a click or key on one does nothing.
  const blockUnavailable = (e: React.SyntheticEvent) => {
    if ((e.target as HTMLElement).closest('button[aria-disabled="true"]')) { e.preventDefault(); e.stopPropagation() }
  }
  const busyName = busy ? { open: 'file opens', remesh: 'remesh', export: 'export', edit: 'edit', run: 'recipe run', scaffold: 'scaffold build' }[busy.kind] : undefined
  return <main className="studio" data-busy={busyName} data-looking={Look ? true : undefined} onClickCapture={blockUnavailable} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    // Not while a remesh, a build or a run is on its way: its answer would land on the new model, under the new name.
    if (file && busy) setTurnedAway(file.name)
    else if (file && !Look) guard(() => void openFile(file))
  }}>
    <TooltipLayer />
    <div className="stage" ref={stage}>
      <Viewport view={shown} frame={frame} mode={Look ? 'shaded' : editing && mode === 'quality' ? 'triangles' : mode} eye={eye} frameKey={frameKey} orbit={!editing || tool === 'orbit'} marks={Look ? null : marks} clipX={Look ? null : clipX} cells={cellsShown} picked={Look ? ringLines : pickedLines} thinPicked={!!Look} hovered={Look ? ringNow : hoverLines} flagged={pipesShown && !scaffoldStale ? flagged : null} onPick={onPick} onHover={mode === 'gap' || mode === 'climb' ? setHoverFace : undefined} climb={climbView} pipes={pipesShown && !Look ? scaffoldBuilt!.parts : null} pipesStale={scaffoldStale}
        arrow={Look ? null : tab === 'remesh' && settings.stretch ? stretchDirection(settings.stretch) : tab === 'scaffold' && ownCells && scaffold.own.stretch ? stretchDirection(scaffold.own.stretch) : null} />
      {compare && result && !showingModel && !Look && model && frame && <>
        <CompareLayer view={model.view} frame={frame} mode={mode} split={split} clipX={clipX} />
        <div className="compare-divider" data-section={section.on || undefined} style={{ left: `${split}%` }} role="slider" aria-label="Compare split" aria-valuemin={SPLIT_MIN} aria-valuemax={SPLIT_MAX} aria-valuenow={Math.round(split)} aria-valuetext={`${Math.round(split)} % as opened, the rest remeshed`}
          tabIndex={0} data-tip="Drag to move the split: as opened on the left, remeshed on the right."
          onKeyDown={e => { if (e.key === 'ArrowLeft') setSplit(s => Math.max(SPLIT_MIN, s - 5)); if (e.key === 'ArrowRight') setSplit(s => Math.min(SPLIT_MAX, s + 5)); if (e.key === 'Home') setSplit(SPLIT_MIN); if (e.key === 'End') setSplit(SPLIT_MAX) }}
          onPointerDown={e => {
            const box = stage.current!.getBoundingClientRect()
            const move = (ev: PointerEvent) => setSplit(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, ((ev.clientX - box.left) / box.width) * 100)))
            const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
            window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
            e.preventDefault()
          }}><span aria-hidden="true">‹ ›</span></div>
      </>}
    </div>

    <header className="brand glass" inert={!!Look}>
      <div><p className="app-kicker">Prepare meshes</p><h1>Remesh Studio</h1></div>
      <button type="button" className="icon-button" aria-label="Shortcuts and help" data-tip="Shortcuts, the quick start, and credits." data-key="?" onClick={() => setHelp(true)}>?</button>
    </header>

    <aside className="sidebar side-panel glass" aria-label="Model and steps" inert={!!Look}>
      <div className="model-card">
        <p className="eyebrow">Model{unsaved && <span className="unsaved-dot" role="img" aria-label="changes not exported yet" />}</p>
        <h2 title={model?.name}>{model?.name ?? 'No model'}</h2>
        {model && <>
          <div className="units-row">
            <span>{model.measure.size.map(v => fmt(v, v < 100 ? 1 : 0)).join(' × ')} mm</span>
            {model.source.kind === 'step'
              ? <span className="hint" data-tip="STEP files carry their units; they are converted to mm when opened.">from STEP, in mm</span>
              : <label className="unit-select" data-tip="STL and OBJ files don’t say their units. Choose what the numbers are in; the model is scaled to mm. Undo goes back.">
                <span>Units</span>
                <select value={model.unit} aria-disabled={!!busy} onChange={e => { if (!busy) void setUnits(e.target.value as Unit) }}>
                  {(Object.keys(UNITS) as Unit[]).map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>}
          </div>
          <p className="badges" tabIndex={0} data-tip={cleanLine(model.report)}>
            {badges(model.measure, model.report).map(b => <span key={b} className="badge">{b}</span>)}
          </p>
          {unitHint && <p className="hint">{unitHint.text}{unitHint.units.map(u => <span key={u}> <button type="button" className="link-button" data-tip={`Read the numbers in ${u}: the file is scaled to mm (${fmt(across * UNITS[u], 0)} mm across) and cleaned again.`} onClick={() => void setUnits(u)}>Read in {u}</button></span>)}</p>}
        </>}
        {problem && <p className="overlap-warning" role="alert">{problem}</p>}
        <input ref={fileInput} type="file" accept=".stl,.obj,.step,.stp,model/stl,model/obj,model/step" hidden aria-label="Choose an STL, OBJ or STEP file"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openFile(f) }} />
        <input ref={recipeInput} type="file" accept=".json,application/json" hidden aria-label="Choose a recipe"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openRecipe(f) }} />
        <div className="button-row">
          <button type="button" data-tip="Open an STL, OBJ or STEP file. STL and OBJ are read as millimetres. You can also drop a file on the window." aria-disabled={!!busy} onClick={() => guard(() => fileInput.current?.click())}>Open file</button>
          <button type="button" data-tip="The sample vase: a cup exported the way CAD tools do." aria-disabled={!!busy} onClick={() => guard(() => void openSample())}>Sample</button>
        </div>
        <p className="eyebrow recipe-head">Recipe{recipeDirty && <span className="unsaved-dot" role="img" aria-label="recipe not saved" />}</p>
        <p className="hint">{steps.length ? `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}: ${steps.map(stepName).join(', ')}.` : 'Your edits and remesh are recorded as steps, to run again on a changed file.'}</p>
        <div className="button-row">
          <button type="button" aria-disabled={!model || !!busy} data-tip={model ? 'Open a saved recipe and run its steps on this model, from the file as opened. Undo goes back.' : 'Open a model first.'} onClick={() => recipeInput.current?.click()}>Run recipe</button>
          <button type="button" aria-disabled={!steps.length || !!busy} data-key="⌘S" data-tip={steps.length ? 'Save the steps as a .remesh.json file.' : 'Edit or remesh first: there are no steps to save.'} onClick={saveRecipe}>Save recipe</button>
        </div>
        {carryOn && <button type="button" className="wide" aria-disabled={!!busy} data-tip="Run the recipe’s remaining steps, after doing the stopped step by hand."
          onClick={() => void runRecipe(carryOn.recipe, carryOn.from)}>{carryOn.from >= carryOn.recipe.steps.length ? 'Done: no steps left' : `Run the rest, from step ${carryOn.from + 1}: ${stepName(carryOn.recipe.steps[carryOn.from])}`}</button>}
      </div>
      <Tabs<Tab> label="Steps" idBase="steps" value={tab} onChange={t => { setTab(t); if (t !== 'edit') setTool('orbit') }} tabs={[
        { id: 'edit', label: 'Edit', title: 'Select faces, then delete them, keep them as they are, or paint sizes for a Graded remesh.' },
        { id: 'remesh', label: 'Remesh', title: 'Rebuild the triangles: evenly, graded or stretched.' },
        { id: 'scaffold', label: 'Scaffold', title: 'Smooth pipes round curves from the mesh, the way Rhino’s MultiPipe builds them: the remesh’s cells, a weave, or a foam filling the model.' },
        { id: 'send', label: 'Export', title: 'Export STL or OBJ for a slicer, CAD or another app, cells for patterns, or send to Growth Studio.' }]} />
      <TabPanel idBase="steps" id="edit" value={tab}>
        <section>
          <h2>Select</h2>
          <div className="button-row four" role="group" aria-label="Selection tool">
            <button type="button" aria-pressed={tool === 'orbit'} data-key="O" data-tip="Drag to turn the view. The selection stays as it is." onClick={() => setTool('orbit')}>Orbit</button>
            <button type="button" aria-pressed={tool === 'brush'} data-key="B" data-tip="Paint faces into the selection. Hold Option to paint them out." onClick={() => setTool('brush')}>Brush</button>
            <button type="button" aria-pressed={tool === 'flat'} data-key="F" data-tip="Click a face to select the whole flat area around it (bending under 1°). Option-click to remove it." onClick={() => setTool('flat')}>Flat area</button>
            <button type="button" aria-pressed={tool === 'cad'} aria-disabled={!stepCad} data-key="C" data-tip={stepCad ? 'Click a face to select its whole CAD face, as designed. Option-click to remove it.' : 'STEP files only: an STL or OBJ has no CAD faces.'} onClick={() => setTool('cad')}>CAD face</button>
          </div>
          {tool === 'brush' && <label data-tip="The brush's radius, in millimetres." data-key="[ ]">
            <span>Brush size<b>{fmt(brushSize, 1)} mm</b></span>
            <input type="range" min={0.5} max={brushMax} step={0.5} value={brushSize}
              style={{ ['--fill' as string]: `${(brushSize / brushMax) * 100}%` }} onChange={e => setBrushSize(+e.target.value)} />
          </label>}
          <p className="hint">{selection.count ? `${fmt(selection.count)} ${selection.count === 1 ? 'face' : 'faces'} selected${selection.area ? `, ${cm2(selection.area)}` : ''}.` : 'Nothing selected.'} {kept ? `${fmt(kept)} ${kept === 1 ? 'face' : 'faces'} kept as ${kept === 1 ? 'it is' : 'they are'}, in purple.` : ''}</p>
          <div className="button-row four" role="group" aria-label="Change the selection">
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'Add the faces around the selection.' : 'Select faces first.'} onClick={() => void select('grow')}>Grow</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'Take away the selection’s outer faces.' : 'Select faces first.'} onClick={() => void select('shrink')}>Shrink</button>
            <button type="button" aria-disabled={!model || !!busy} data-tip="Select everything that isn't selected, and nothing that is." onClick={() => void select('invert')}>Invert</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'Select nothing.' : 'Nothing is selected.'} onClick={() => void select('clear')}>Clear</button>
          </div>
        </section>
        <section>
          <h2>Change</h2>
          <div className="button-row">
            <button type="button" className="danger" aria-disabled={!selection.count || !!busy} data-key="Delete"
              data-tip={selection.count ? 'Delete the selected faces. Their border becomes a rim.' : 'Select faces first.'} onClick={() => void edit('delete')}>Delete</button>
            <button type="button" aria-disabled={!model || !!busy} data-key="T"
              data-tip="Delete the highest flat area that faces up, such as a closed pot's top, in one click." onClick={() => void edit('openTop')}>Open the top</button>
          </div>
          <div className="button-row">
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'The selected faces keep their surface exactly when you remesh. Edges longer than the Triangle size are split along themselves, so the triangles around them can be even.' : 'Select faces first.'} onClick={() => void edit('keep')}>Keep as it is</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'The selected faces are no longer kept: the next remesh rebuilds them too.' : 'Select faces first.'} onClick={() => void edit('unkeep')}>Stop keeping</button>
          </div>
          <div className="button-row">
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'The Scaffold tab makes the selected faces a solid plate instead of cells, built into the pipes’ smooth surface: a solid base, a flat top, a patch for a label. The remesh is unchanged.' : 'Select faces first.'} onClick={() => void edit('solid')}>Make solid</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'The selected faces get cells again in the scaffold.' : 'Select faces first.'} onClick={() => void edit('unsolid')}>Stop solid</button>
          </div>
          {solidCount > 0 && <p className="hint">{fmt(solidCount)} {solidCount === 1 ? 'face' : 'faces'} solid, in slate: the scaffold makes {solidCount === 1 ? 'it' : 'them'} a plate built into its pipes.</p>}
          <p className="hint">Sizes, for a Graded remesh:</p>
          <div className="button-row three" role="group" aria-label="Sizes, for a Graded remesh">
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'Half the triangle size on the selected faces in a Graded remesh, within its smallest size. Press again for a quarter.' : 'Select faces first.'} onClick={() => void edit('finer')}>Finer</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'Twice the triangle size on the selected faces in a Graded remesh, within its largest size, so it works only where the surface bends: flat areas are already at the largest. Press again for four times.' : 'Select faces first.'} onClick={() => void edit('coarser')}>Coarser</button>
            <button type="button" aria-disabled={!selection.count || !!busy} data-tip={selection.count ? 'The selected faces go back to the size the curvature sets.' : 'Select faces first.'} onClick={() => void edit('resetSize')}>Reset</button>
          </div>
          {(painted.finer > 0 || painted.coarser > 0) && <p className="hint">{[painted.finer ? `${fmt(painted.finer)} ${painted.finer === 1 ? 'face' : 'faces'} finer, in teal` : '', painted.coarser ? `${fmt(painted.coarser)} coarser, in gold` : ''].filter(Boolean).join('; ')}.{shape === 'graded' ? '' : ' Painted sizes count in a Graded remesh only.'}</p>}
          <div className="button-row">
            <button type="button" aria-disabled={!history.undo || !!busy} data-key="⌘Z" data-tip={history.undo ? 'Undo the last change.' : 'Nothing to undo.'} onClick={() => void edit('undo')}>Undo</button>
            <button type="button" aria-disabled={!history.redo || !!busy} data-key="⇧⌘Z" data-tip={history.redo ? 'Redo the change you undid.' : 'Nothing to redo.'} onClick={() => void edit('redo')}>Redo</button>
          </div>
          <p className="hint">Edits change the model as opened. Remesh again afterwards.</p>
        </section>
      </TabPanel>
      <TabPanel idBase="steps" id="remesh" value={tab}>
        <section>
          <h2>Triangles</h2>
          <div className="button-row three" role="group" aria-label="How triangles are sized">
            <button type="button" aria-pressed={shape === 'even'} aria-disabled={!!busy} data-tip="One size everywhere: the most even triangles, for printing, simulation, cells or growing." onClick={() => setShape('even')}>Even</button>
            <button type="button" aria-pressed={shape === 'graded'} aria-disabled={!!busy} data-tip="Smaller where the surface bends, so the triangles follow its curves, and where you paint Finer in the Edit tab; larger where it is flat." onClick={() => setShape('graded')}>Graded</button>
            <button type="button" aria-pressed={shape === 'stretched'} aria-disabled={!!busy} data-tip="Longer along one straight direction, for cells and patterns that run one way." onClick={() => setShape('stretched')}>Stretched</button>
          </div>
          <div className="button-row" role="group" aria-label="Set the Triangle size by">
            <button type="button" aria-pressed={sizeBy === 'size'} data-tip="Set the Triangle size in mm, with the slider or by typing it." onClick={() => { setSizeBy('size'); setSizeNote('') }}>Size</button>
            <button type="button" aria-pressed={sizeBy === 'count'} aria-disabled={shape === 'graded'} data-tip={shape === 'graded' ? 'A Graded remesh’s count depends on how the surface bends, so set its sizes instead.' : 'Type how many triangles you want; the Triangle size is worked out from the estimate.'} onClick={() => { setSizeBy('count'); setSizeNote('') }}>Count</button>
          </div>
          <div className="size-row" data-tip={sizeBy === 'size' ? (shape === 'graded' ? `${settings.graded?.looked ? 'The largest triangles, where you didn’t look.' : 'The largest triangles, where the surface is flat or bends gently.'} Drag, or type a size and press Enter.` : shape === 'stretched' ? 'The triangles’ size across the direction; along it they are Stretch times longer. Drag, or type a size and press Enter.' : 'The longest edge you want; most edges come out about a quarter shorter. Drag, or type a size and press Enter.') : 'Type a number of triangles and press Enter: the Triangle size is set to make about that many.'}>
            <label htmlFor="size-range">{shape === 'graded' ? (settings.stretch ? 'Largest size across' : 'Largest size') : shape === 'stretched' ? 'Size across' : 'Triangle size'}</label>
            <span className="unit-field">
              <input type="text" inputMode="decimal" aria-label={sizeBy === 'count' ? 'Number of triangles' : shape === 'graded' ? 'Largest size in mm' : shape === 'stretched' ? 'Size across in mm' : 'Triangle size in mm'} aria-disabled={!model || !!busy}
                value={fieldText} onFocus={() => { fieldFocused.current = true }} onChange={e => setFieldText(e.target.value)}
                onBlur={() => { fieldFocused.current = false; if (escaped.current) { escaped.current = false; setFieldText(fieldShown) } else commitField() }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { escaped.current = true; (e.target as HTMLInputElement).blur() } }} />
              {sizeBy === 'size' ? 'mm' : 'triangles'}
            </span>
          </div>
          <input id="size-range" type="range" min={0} max={SLIDER_STEPS} step={1} value={toSlider(settings.size)} disabled={!model || !!busy} aria-valuetext={mm(settings.size)}
            style={{ ['--fill' as string]: `${(toSlider(settings.size) / SLIDER_STEPS) * 100}%` }}
            onChange={e => { setSizeNote(''); const size = fromSlider(+e.target.value); setSettings(s => ({ ...s, size, graded: s.graded && s.graded.minSize > size ? { ...s.graded, minSize: size } : s.graded })) }} />
          {settings.graded && <>
            <label data-tip="The smallest triangles a Graded remesh makes, where the surface bends most or where you paint Finer.">
              <span>Smallest size<b>{mm(settings.graded.minSize)}</b></span>
              <input type="range" min={sizeMin} max={Math.max(sizeMin + 0.01, settings.size)} step={sizeMin < 1 ? 0.01 : 0.1} value={Math.min(settings.graded.minSize, settings.size)} disabled={!model || !!busy} aria-valuetext={mm(settings.graded.minSize)}
                style={{ ['--fill' as string]: `${((Math.min(settings.graded.minSize, settings.size) - sizeMin) / Math.max(0.01, settings.size - sizeMin)) * 100}%` }}
                onChange={e => setGraded({ minSize: +e.target.value })} />
            </label>
            <label className="switch-row" data-tip="Smaller triangles where the surface bends, so they follow its curves. Off, the sizes come from Finer at rims and painted sizes alone, so a rounded model can grade from its rims.">
              <span>Follow curves</span>
              <input type="checkbox" checked={settings.graded.curves !== false} disabled={!model || !!busy} onChange={e => setGraded({ curves: e.target.checked ? undefined : false })} />
            </label>
            <label data-tip="How far a triangle may sit from the curved surface: smaller makes more, smaller triangles where it bends. Most triangles stay within it while the Smallest size allows: pmp lets edges run a third longer than it asks, so a few, where a curve meets a flat, reach nearly twice it, and where the Smallest size holds the triangles back, more. Details finer than the triangles aren't followed. The Gap view shows where.">
              <span>Follow curves within<b>{fmt(settings.graded.error, 2)} mm</b></span>
              <input type="range" min={0.01} max={0.2} step={0.01} value={settings.graded.error} disabled={!model || !!busy || settings.graded.curves === false} aria-valuetext={`${fmt(settings.graded.error, 2)} mm`}
                style={{ ['--fill' as string]: `${((settings.graded.error - 0.01) / 0.19) * 100}%` }}
                onChange={e => setGraded({ error: +e.target.value })} />
            </label>
            <label className="switch-row" data-tip={lines.length ? 'The Smallest size along the rims and sharp edges you pick, growing evenly to the Largest size over the Reach, measured along the surface.' : 'This model has no rims or sharp edges to pick.'}>
              <span>Finer at rims</span>
              <input type="checkbox" checked={!!rimGrading} disabled={!model || !!busy || (!lines.length && !rimGrading)} onChange={e => setRims(e.target.checked)} />
            </label>
            {rimGrading && <>
              <div className="edge-choice" role="group" aria-label="Rims and sharp edges to grade from" onMouseLeave={() => setHoverLine(null)}>
                {(allLines ? lines : lines.slice(0, 6)).map((l, i) => <label key={i} className="switch-row" data-tip={`${l.kind === 'rim' ? 'A rim: a loop of open edges.' : 'A line of edges bending more than the Sharp edges angle.'} Point at it to see it in the view, blue; picked lines show teal.`}
                  onMouseEnter={() => setHoverLine(i)} onFocus={() => setHoverLine(i)} onBlur={() => setHoverLine(null)}>
                  <span>{lineName(l)}</span>
                  <input type="checkbox" checked={picked.includes(l)} disabled={!!busy} onChange={() => toggleLine(l)} />
                </label>)}
                {lines.length > 6 && <button type="button" onClick={() => setAllLines(a => !a)}>{allLines ? 'Fewer' : `${lines.length - 6} more`}</button>}
              </div>
              <p className="hint">{pickedOn ? `Finest along ${pickedOn} ${pickedOn === 1 ? 'line' : 'lines'}.` : 'Pick a rim or sharp edge above.'}{pickedGone ? ` ${pickedGone} picked ${pickedGone === 1 ? 'line is' : 'lines are'} no longer on the model and ${pickedGone === 1 ? 'is' : 'are'} left out.` : ''}</p>
              <label data-tip="How far from the picked lines, along the surface, the triangles grow from the Smallest to the Largest size. Beyond it they stay at the Largest.">
                <span>Reach<b>{mm(rimGrading.reach)}</b></span>
                <input type="range" min={REACH_RANGE[0]} max={Math.max(REACH_RANGE[0] + 1, Math.min(REACH_RANGE[1], Math.ceil(span)))} step={span > 50 ? 1 : 0.5} value={rimGrading.reach} disabled={!model || !!busy} aria-valuetext={mm(rimGrading.reach)}
                  style={{ ['--fill' as string]: `${((rimGrading.reach - REACH_RANGE[0]) / Math.max(1, Math.min(REACH_RANGE[1], Math.ceil(span)) - REACH_RANGE[0])) * 100}%` }}
                  onChange={e => setGraded({ rims: { ...rimGrading, reach: +e.target.value } })} />
              </label>
              {settings.graded.curves !== false && <p className="hint">Follow curves is on too, so where the surface bends the triangles stay small past the Reach. Turn it off to grade from the rims alone.</p>}
            </>}
            {looked && <label className="switch-row" data-tip="The Smallest size where you looked longest, growing to the Largest where you didn’t look. From Finer where you look, at the bottom of this tab.">
              <span>Smaller where you looked</span>
              <input type="checkbox" checked={!!settings.graded.looked} disabled={!model || !!busy} onChange={e => switchLook(e.target.checked)} />
            </label>}
            <label className="switch-row" data-tip="Longer triangles along one direction as well, as Stretched makes them: graded on the model squeezed along it, then stretched back. Sizes are then across the direction.">
              <span>Stretched too</span>
              <input type="checkbox" checked={!!settings.stretch} disabled={!model || !!busy} onChange={e => setSettings(s => ({ ...s, stretch: e.target.checked ? stretchDraft : null }))} />
            </label>
          </>}
          {settings.stretch && <>
            <div className="button-row three" role="group" aria-label="Stretch along">
              {(['x', 'y', 'z'] as Axis[]).map(a => <button key={a} type="button" aria-pressed={settings.stretch!.axis === a} aria-disabled={!!busy}
                data-tip={`Stretch along ${a.toUpperCase()}${a === 'z' ? ', up' : ''}, shown by the blue arrow.`} onClick={() => setStretch({ axis: a })}>{a.toUpperCase()}</button>)}
            </div>
            <label data-tip={`Turns the direction from ${settings.stretch.axis.toUpperCase()} toward ${TURNS_TOWARD[settings.stretch.axis].toUpperCase()}, for a slanted stretch.`}>
              <span>Turned toward {TURNS_TOWARD[settings.stretch.axis].toUpperCase()}<b>{settings.stretch.angle}°</b></span>
              <input type="range" min={0} max={175} step={5} value={((settings.stretch.angle % 180) + 180) % 180} disabled={!model || !!busy} aria-valuetext={`${settings.stretch.angle}°`}
                style={{ ['--fill' as string]: `${((((settings.stretch.angle % 180) + 180) % 180) / 175) * 100}%` }} onChange={e => setStretch({ angle: +e.target.value })} />
            </label>
            <label data-tip="How many times longer the triangles are along the direction than across it, on faces the direction runs along. Faces facing the direction stay even; slanted faces get less.">
              <span>Stretch<b>{settings.stretch.ratio}×</b></span>
              <input type="range" min={1.5} max={STRETCH_RANGE[1]} step={0.5} value={settings.stretch.ratio} disabled={!model || !!busy} aria-valuetext={`${settings.stretch.ratio} times`}
                style={{ ['--fill' as string]: `${((settings.stretch.ratio - 1.5) / (STRETCH_RANGE[1] - 1.5)) * 100}%` }} onChange={e => setStretch({ ratio: +e.target.value })} />
            </label>
            {!settings.graded && <label className="switch-row" data-tip={alongZ(settings.stretch)
              ? `Lines the triangles up in level rows round Z, staggered like bricks, so the cells are pointy-top hexagons: their walls stand upright or climb, and only a few lie level, where neighbouring rings differ in count, so Cells need few arches. For round models (turned about Z), such as cups, vases and penholders; rims and sharp edges stay as rows. ${rowRuleOf(scaffold) ? `With Self-supporting on for Cells (Scaffold tab), rows are laid so the cells’ walls climb at its Least angle, ${scaffold.leastAngle}°: taller rows, or narrower cells where taller rows would stray from a curved wall.` : `Rows grow taller where the wall leans, so its cell walls climb as on an upright wall, up to a lean of about ${fmt(Math.atan(3 / (Math.sqrt(7) * settings.stretch.ratio)) * 180 / Math.PI, 0)}° from upright at ${settings.stretch.ratio}×.`}`
              : 'Aligned rows run level round Z: stretch along Z, not turned, to use them.'}>
              <span>Aligned rows</span>
              <input type="checkbox" checked={!!settings.aligned} aria-disabled={!alongZ(settings.stretch)} disabled={!!busy}
                onChange={e => { if (alongZ(settings.stretch!)) setAligned(e.target.checked) }} />
            </label>}
            {settings.aligned && !settings.graded && tapped && <label className="switch-row" data-tip="Bands of two rows, taller for the longer waits you tapped, up to twice the shortest, repeating up each wall; the shortest rows are about as tall as without it. From Tap a rhythm, at the bottom of this tab. Spiral is off with it.">
              <span>Rows in your rhythm</span>
              <input type="checkbox" checked={!!settings.beat} disabled={!model || !!busy} onChange={e => { const on = e.target.checked; setSettings(s => ({ ...s, beat: on ? tapped : null, spiral: on ? 0 : s.spiral })) }} />
            </label>}
            {settings.aligned && !settings.graded && !settings.beat && <label data-tip={`Leans the cells this far from upright, the same everywhere, so they stack in lines that wind round the model like a thread: rising to the right on the side facing you (counterclockwise seen from above), or, below 0, to the left. The rows stay level, and where the model narrows the lines wind faster. A leaning cell’s upper walls are one steeper, one flatter, so it needs more stretch to climb at the Least angle: at ${scaffold.leastAngle}° on an upright wall, ${fmt(spiralStretchShown(scaffold.leastAngle, 0), 2)}× upright, ${fmt(spiralStretchShown(scaffold.leastAngle, 15), 2)}× at 15°, ${fmt(spiralStretchShown(scaffold.leastAngle, 25), 2)}× at 25°.${rowRuleOf(scaffold) ? ' Self-supporting’s rule makes the rows that much taller.' : ''} 0 lays level rows, as before.`}>
              <span>Spiral<b>{spiralText(settings.spiral ?? 0)}</b></span>
              <input type="range" min={SPIRAL_RANGE[0]} max={SPIRAL_RANGE[1]} step={1} value={settings.spiral ?? 0} disabled={!model || !!busy} aria-valuetext={spiralText(settings.spiral ?? 0)}
                style={{ ['--fill' as string]: `${(((settings.spiral ?? 0) - SPIRAL_RANGE[0]) / (SPIRAL_RANGE[1] - SPIRAL_RANGE[0])) * 100}%` }} onChange={e => setSettings(s => ({ ...s, spiral: +e.target.value }))} />
            </label>}
            {settings.aligned && !settings.graded && <p className="hint">{alignedNote(settings.stretch.ratio, scaffold, settings.spiral ?? 0)}</p>}
            {twistShown && <label data-tip={`A look, not a printing aid. Turns each level slice of the model about the upright line through its middle before the remesh, by the same amount for each mm of height, so the cells lean round the model: rising to the right on the side facing you (counterclockwise seen from above), or, below 0, to the left. The number is the lean on the widest wall; narrower walls lean less, and a flat wall more toward its ends. The cells stay irregular, turned every way, and their lean makes one upper wall of each flatter, so many of their walls lie flatter than Self-supporting’s Least angle at any stretch, often more than with Stretched alone; Self-supporting and the Overhang view still show them. For spirals that print, on round models, use Aligned rows with Spiral. Below ${TWIST_STEADY}× the lean can wander, by up to about 11° at 1.5×. Not with Aligned rows or Graded.`}>
              <span>Twist (look only)<b>{spiralText(settings.stretch.twist ?? 0)}</b></span>
              <input type="range" min={TWIST_RANGE[0]} max={TWIST_RANGE[1]} step={1} value={settings.stretch.twist ?? 0} disabled={!model || !!busy || !radii} aria-valuetext={spiralText(settings.stretch.twist ?? 0)}
                style={{ ['--fill' as string]: `${(((settings.stretch.twist ?? 0) - TWIST_RANGE[0]) / (TWIST_RANGE[1] - TWIST_RANGE[0])) * 100}%` }} onChange={e => setStretch({ twist: +e.target.value })} />
            </label>}
            {twistShown && model && (!radii || settings.stretch.twist) ? <p className="hint">{twistNote(settings.stretch.ratio, settings.stretch.twist ?? 0, radii)}</p> : null}
          </>}
          {estimate > 0 && <p className="hint">{sizeNote || (settings.graded
            ? `Between about ${fmt(roundTo3(estimate))} triangles (all at ${mm(settings.size)}) and ${fmt(roundTo3(gradedMost))} (all at ${mm(settings.graded.minSize)}, ${megabytes(stlBytes(gradedMost))} as STL); more ${settings.graded.looked ? 'where you looked' : 'where the surface bends'}${painted.finer ? ' or is painted finer' : ''}.${gradedMost > MOST_TRIANGLES_OFFERED ? ' If much of it bends, that is a very large mesh, and can take a minute or stop with a message; a larger Smallest size is safer.' : ''}`
            : `About ${fmt(roundTo3(estimate))} triangles at ${mm(settings.size)}${settings.stretch ? ` across, ${mm(settings.size * settings.stretch.ratio)} along ${settings.stretch.axis.toUpperCase()}${settings.stretch.angle ? ` turned ${settings.stretch.angle}°` : ''}` : ''}${settings.keepSharp ? '' : ' (rougher with Sharp edges off)'}, about ${megabytes(stlBytes(estimate))} as STL.`)}</p>}
          {stretchWallNote && <p className="hint">{stretchWallNote}</p>}
          {range && !model?.measure.closed && !inRange && <p className="hint">{`Outside the ${fmt(range.min, 1)}–${mm(range.max)} Growth Studio splits at on this model; sent there, it uses the nearest. Other uses aren’t limited.`}</p>}
        </section>
        <section>
          <h2>Keep</h2>
          <label className="switch-row" data-tip="Edges that bend more than the angle stay as lines of edges, such as a vase’s bottom edge.">
            <span>Sharp edges</span>
            <input type="checkbox" checked={settings.keepSharp} disabled={!!busy} onChange={e => setSettings(s => ({ ...s, keepSharp: e.target.checked }))} />
          </label>
          <label data-tip={settings.keepSharp ? 'How sharply an edge must bend to count as sharp. 30° by default.' : 'Turn on Sharp edges first.'}>
            <span>Bending more than<b>{settings.sharpAngle}°</b></span>
            <input type="range" min={SHARP_RANGE[0]} max={SHARP_RANGE[1]} step={1} value={settings.sharpAngle} disabled={!settings.keepSharp || !!busy}
              style={{ ['--fill' as string]: `${((settings.sharpAngle - SHARP_RANGE[0]) / (SHARP_RANGE[1] - SHARP_RANGE[0])) * 100}%` }}
              onChange={e => setSettings(s => ({ ...s, sharpAngle: +e.target.value }))} />
          </label>
          {before && <p className="hint">{before.sharpLoops ? `${before.sharpLoops} sharp ${before.sharpLoops === 1 ? 'loop' : 'loops'} on this model, counted at ${before.sharpAngle}°.` : `No sharp edges on this model at ${before.sharpAngle}°.`}</p>}
          <label className="switch-row" data-tip={before && !before.rims ? 'Closed: this model has no rims.' : 'Rim points always stay on the rim, sliding along it to even spacing. With this on, the rim’s corners stay fixed too, so the remesh can’t cut them off.'}>
            <span>Rim corners</span>
            <input type="checkbox" checked={settings.keepRims} disabled={!!busy || (!!before && !before.rims)} onChange={e => setSettings(s => ({ ...s, keepRims: e.target.checked }))} />
          </label>
          {before && <p className="hint">{before.rims ? `${before.rims} ${before.rims === 1 ? 'rim' : 'rims'}, ${mm(before.rimLength)}.` : 'Closed: no rims.'}{kept ? ` ${fmt(kept)} ${kept === 1 ? 'face' : 'faces'} kept as ${kept === 1 ? 'it is' : 'they are'}.` : ''}</p>}
          <label className="switch-row" data-tip="Splits triangles more than 4 times the Triangle size along their own edges before remeshing; the surface doesn’t move. It helps CAD exports of revolved shapes, whose long, thin triangles can make the remesh run away at fine sizes; it turns on by itself when that happens. Off by default, since on some models it makes more triangles cross.">
            <span>Split long triangles first</span>
            <input type="checkbox" checked={settings.splitLong === true} disabled={!!busy} onChange={e => setSettings(s => ({ ...s, splitLong: e.target.checked }))} />
          </label>
          <label className="switch-row" data-tip={stepCad ? 'Borders between CAD faces stay as lines of edges, even where they bend less than the sharp-edge angle. Off by default: where smooth faces meet, keeping their borders makes thin triangles.' : 'STEP files only: an STL or OBJ has no CAD faces.'}>
            <span>CAD face borders</span>
            <input type="checkbox" checked={stepCad && settings.cadBorders === true} disabled={!stepCad || !!busy} onChange={e => setSettings(s => ({ ...s, cadBorders: e.target.checked }))} />
          </label>
          {stepCad && model && <p className="hint">{fmt(model.cadFaces)} CAD faces{model.bodies > 1 ? ` in ${model.bodies} bodies` : ''}, read from STEP.</p>}
        </section>
        <section>
          <h2>Check</h2>
          {model && <p className="hint">{model.wall
            ? `Thinnest wall or gap ${fmt(model.wall.thickness, 2)} mm${model.wall.thickness < settings.size ? ', thinner than the triangles: the engine keeps points on their own side, and the check below shows anything left.' : '.'}`
            : model.measure.closed ? 'No wall or gap thinner than 10 mm.' : 'No two faces closer than 10 mm, as on a single sheet: no wall to cross.'}</p>}
          <p className="hint">{result ? (flaggedCount
            ? `${fmt(flaggedCount)} ${flaggedCount === 1 ? 'triangle' : 'triangles'} flagged, dark red in Quality: they reach across a thin wall, are bigger than a fine detail under them, or cross another triangle.${result.check.crossings ? ` ${fmt(result.check.crossings)} cross each other, where details are finer than the triangles, such as a saucer’s steps. A surface that crosses itself can break slicers’ and simulations’ inside tests, and Growth Studio grows it only with Grow anyway; keeping those faces as they are reduces the crossings but doesn’t always clear them.` : ''}`
            : `Nothing flagged: no triangle reaches across a wall, and every centre is within ${mm(result.check.limit)} of the original.`)
            : 'After each remesh, triangles that reach across a thin wall or miss a fine detail are flagged.'}</p>
          {flaggedCount > 0 && <button type="button" className="wide" aria-disabled={!!busy} data-tip="Select the model’s faces under and around the flagged triangles, to keep them as they are." onClick={() => void select('flagged')}>Select flagged</button>}
        </section>
        <section>
          <h2>Experiments</h2>
          <p className="hint">Look at the model for a while. The remesh then puts its smallest triangles where you looked longest, and makes about as many as an even remesh at this size.</p>
          <button type="button" className="wide" aria-disabled={!model || !!busy} data-tip={model ? 'A ring marks where the app takes you to be looking. When you are done it remeshes, Graded. Undo takes it back.' : 'Open a model first.'} onClick={e => void openLook(e.currentTarget)}>Finer where you look</button>
          <p className="hint">On a round model, tap a rhythm. Long waits make tall bands of triangles and of a scaffold’s cells, short waits short ones.</p>
          <button type="button" className="wide" aria-disabled={!model || !!busy} data-tip={model ? 'Tap with Space or your finger. The bands show on the model and are played back to you. Done remeshes, in Aligned rows; Undo takes it back.' : 'Open a model first.'} onClick={e => void openBeat(e.currentTarget)}>Tap a rhythm</button>
        </section>
      </TabPanel>
      <TabPanel idBase="steps" id="scaffold" value={tab}>
        <ScaffoldPanel s={fitted} set={setScaffoldPatch} scale={scaffoldScale} sizeRange={[sizeMin, sizeMax]} remeshSize={result?.size ?? null} smallest={result?.settings.graded?.looked ? result.settings.graded.minSize : null} closed={!!model?.measure.closed} rims={!!model?.measure.rims} fits={scaffoldFits} remeshed={!!result} busy={!!busy || !model}
          built={scaffoldBuilt} stale={scaffoldStale} solidFaces={model ? solidCount : 0} solidAll={allSolid} rows={result?.settings.aligned && settings.aligned ? { rule: result.settings.rule ?? null } : null} twisted={!!twistOf(result?.settings)} onBuild={() => void buildScaffold()} onFit={() => { const z = fitScaffold(); setStatus(`Fitted to the cells: struts ${fmt(2 * z.strut, 1)} mm thick, joints ${fmt(2 * z.node, 1)} mm.`) }} />
      </TabPanel>
      <TabPanel idBase="steps" id="send" value={tab}>
        <section>
          <h2>Export</h2>
          <p className="hint">{result ? 'The remeshed mesh, at real size in millimetres.' : 'The model as opened and edited; remesh it first to export even triangles.'}</p>
          <div className="button-row">
            <button type="button" aria-disabled={!model || !!busy} data-tip="Binary STL, at real size in mm: opens in slicers, CAD and most 3D apps." onClick={() => void exportAs('stl')}>Export STL</button>
            <button type="button" aria-disabled={!model || !!busy} data-tip="OBJ, at real size in mm, for 3D apps that read OBJ. After a remesh its first line names the Triangle size, which Growth Studio 0.19.0 and later read to keep its triangles." onClick={() => void exportAs('obj')}>Export OBJ</button>
          </div>
          <button type="button" className="wide" aria-disabled={!model || !!busy} data-tip={result && !showingModel ? 'The cells of the remesh as an OBJ, one polygon per cell, in millimetres, as the Cells view shows them: a pattern for later tools. Rims and sharp edges are kept.' : 'The cells of the model as it is now, edits included. Remesh it first for even cells.'} onClick={() => void exportAs('cells')}>Export cells (OBJ)</button>
        </section>
        <section>
          <h2>Scaffold</h2>
          <p className="hint">{scaffoldBuilt && !scaffoldStale ? 'The pipes built in the Scaffold tab, in millimetres.' : 'Build a scaffold in the Scaffold tab first: pipes round the cells, a weave, or a lattice inside the model.'}</p>
          <div className="button-row three">
            {(['scaffold-stl', 'scaffold-obj', 'scaffold-step'] as const).map(f => <button key={f} type="button" aria-disabled={!scaffoldBuilt || scaffoldStale || !!busy || (f === 'scaffold-step' && (stepTooBig || stepHasPlate))}
              data-tip={!scaffoldBuilt ? 'Build a scaffold in the Scaffold tab first.' : scaffoldStale ? 'The settings or the mesh changed: build the scaffold again first.' : f === 'scaffold-step' && stepHasPlate ? STEP_PLATE_TIP : f === 'scaffold-step' && stepTooBig ? stepTooBigTip : f === 'scaffold-stl' ? (stepHasPlate ? 'The pipes and the solid faces’ plate, fused into one shell, as one STL to print.' : 'The pipes as one STL, to print.') : f === 'scaffold-obj' ? (stepHasPlate ? 'The pipes and the solid faces’ plate, fused into one shell, as one OBJ object.' : 'The pipes as OBJ, each net its own object.') : 'The pipes as STEP for CAD apps: smooth NURBS surfaces, each closed piece a solid.'}
              onClick={() => { if (scaffoldBuilt && !scaffoldStale && !busy && !(f === 'scaffold-step' && (stepTooBig || stepHasPlate))) void exportScaffold(f) }}>{f === 'scaffold-stl' ? 'STL' : f === 'scaffold-obj' ? 'OBJ' : 'STEP'}</button>)}
          </div>
        </section>
        <section>
          <h2>Growth Studio</h2>
          <p className="hint">{result ? `Sends the remesh with its split length, ${fmt(result.size, 1)} mm${result.shape === 'graded' ? (sentStretched ? ' (its largest size across)' : ' (its largest size)') : result.shape === 'stretched' ? ' (its size across)' : ''}${sentStretched ? '.' : ', so Growth Studio leaves its triangles as they are.'}` : 'Sends the model as it is; remesh it first to send even triangles Growth Studio leaves as they are.'}</p>
          {result?.shape === 'graded' && <p className="hint">Graded: Growth Studio splits any edge that grows past the split length, here the largest size, so the small triangles split later, once they have grown.</p>}
          {sentStretched && <p className="hint">Stretched: Growth Studio splits the long edges along the stretch at once and grows evenly from there, so the stretch fades. Stretched is mainly for cells and patterns.</p>}
          <button type="button" className="wide primary" aria-disabled={!model || !!busy} data-tip={model ? 'Open the mesh in Growth Studio, in the tab already open or a new one. Growth Studio asks before replacing unsaved work.' : 'Open a model first.'} onClick={sendToGrowth}>Send to Growth Studio</button>
          <p className="hint">Needs Growth Studio 0.19.0 or later at the same address (gil336699.github.io). Export OBJ works anywhere.</p>
        </section>
      </TabPanel>
    </aside>

    <section className="center" aria-label="3D view">
      {Look?.kind === 'beat' && model ? <Look.screen eye={eye} prof={Look.prof} settings={Look.settings} cad={!!model.cadFaces} onRings={onRings} onDone={beat => { const s = Look.settings; setLook(null); void runRemesh({ settings: { ...s, beat } }) }} onCancel={() => setLook(null)} />
      : Look?.kind === 'look' && model && frame ? <Look.screen eye={eye} mesh={model.original} frame={frame} keys={Look.keys} onDone={doneLooking} onCancel={() => setLook(null)} /> : <>
      <div className="viewport-bars"><div className="viewport-bar-row">
        <div className="floating-bar glass" role="group" aria-label="View">
          {(['shaded', 'triangles', 'quality', 'cells', 'gap', 'climb'] as ViewMode[]).map(m => <button key={m} type="button" aria-pressed={mode === m && !pipesShown} aria-disabled={pipesShown} data-key="V"
            data-tip={pipesShown ? 'The view shows the scaffold’s pipes now. These views show the mesh: open another tab to see them.' : m === 'shaded' ? 'The surface alone.' : m === 'triangles' ? 'The surface with its triangles.' : m === 'quality' ? 'Thin triangles light orange, flagged ones dark red.' : m === 'climb' ? `Where a scaffold’s cells can climb at the Least angle, ${scaffold.leastAngle}°, and the stretch they need: green enough if cells point up, amber needs more, red flatter than the angle, so struts there bridge or need supports.` : m === 'gap' ? 'How far each new triangle sits from the model before the remesh, in mm: light red at 0.05 mm, deep red at 0.2 mm and more.' : `Each point's cell: the polygon through the centres of its triangles, as Export cells writes them.${cellsReady ? ` ${fmt(cellsView!.count)} cells.` : ''}`}
            onClick={() => { if (!pipesShown) setMode(m) }}>{m === 'climb' ? 'Overhang' : m[0].toUpperCase() + m.slice(1)}</button>)}
        </div>
        <div className="floating-bar glass" role="group" aria-label="Compare and cut">
          <button type="button" aria-pressed={showingModel && !!result && !editing} aria-disabled={!result || editing} data-key="G"
            data-tip={editing ? 'The Edit tab always shows the model as opened. Leave it to see the remesh.' : result ? 'Show the model as opened, before the remesh.' : 'Remesh first; then this shows the model as opened.'} onClick={() => setShowOriginal(o => !o)}>Original</button>
          <button type="button" aria-pressed={compare} aria-disabled={!result || editing}
            data-tip={editing ? 'The Edit tab shows the model as opened. Leave it to compare.' : result ? 'Split the view: as opened on the left, remeshed on the right.' : 'Remesh first; then this splits the view.'} onClick={() => { setCompare(c => !c); setShowOriginal(false) }}>Compare</button>
          <button type="button" aria-pressed={section.on} aria-disabled={!model} data-tip="Cut the model through the middle to see its walls, with a drawing of the cut in mm." onClick={toggleSection}>Section</button>
          <button type="button" data-tip="Turn the view back to the start." onClick={() => setFrameKey(k => k + 1)}>Frame</button>
        </div>
      </div>
        {section.on && model && <div className="viewport-bar-row"><div className="floating-bar glass" role="group" aria-label="Section">
          <label className="bar-slider" data-tip="Where the cut is, across the model from left to right.">
            <span>Cut at</span>
            <input type="range" min={cx - sizeX / 2} max={cx + sizeX / 2} step={sizeX / 200} value={section.at} aria-valuetext={`${fmt(section.at - cx, 1)} mm from the middle`}
              onChange={e => void refreshSection(+e.target.value)} />
            <b>{fmt(section.at - cx, 1)} mm</b>
          </label>
        </div></div>}
        {mode === 'climb' && !pipesShown && <div className="viewport-bar-row"><ClimbLegend view={shown} climb={climb} faces={climbView} alignedWhyNot={alignedWhyNot} /></div>}
        {mode === 'gap' && !pipesShown && <div className="viewport-bar-row"><GapLegend gaps={showingModel ? null : result?.view.gaps ?? null} why={!result ? 'none' : editing ? 'editing' : showingModel ? 'original' : null} /></div>}
      </div>
      {quickStart && <section className="quick-start glass" aria-labelledby="quick-start-title">
        <h2 id="quick-start-title">Quick start</h2>
        <ol><li><b>Open</b> an STL, OBJ or STEP, or use the sample.</li><li><b>Remesh</b> at a Triangle size in mm. Sharp edges and rims stay.</li><li><b>Scaffold</b>, if you like: pipes round the cells, a weave, or a lattice inside a closed model.</li><li><b>Export</b> STL, OBJ, cells or the scaffold, or send it to Growth Studio.</li></ol>
        <button type="button" className="primary" data-tip="Hide the quick start. It comes back from ? in the top left." onClick={() => { storage.set(QUICK_START_KEY, '1'); setQuickStart(false) }}>Got it</button>
      </section>}
      {section.on && section.cut && <SectionInset original={section.cut.original} result={showingModel ? null : section.cut.result}
        label={`Cut at ${fmt(section.at - cx, 1)} mm from the middle.${model?.wall ? ` Thinnest wall or gap ${fmt(model.wall.thickness, 2)} mm.` : ''}`} />}
      <div className="dock">
        <section className="timeline glass" aria-label="Remesh">
          <div className="timeline-head">
            <div className="transport">
              {busy?.kind === 'remesh' || busy?.kind === 'run' || (busy?.kind === 'scaffold' && busy.passes)
                ? <button type="button" className="primary" data-key="Space" data-tip={busy?.kind === 'scaffold' ? 'Stop making the cells’ own remesh. The scaffold and the mesh stay as they were.' : 'Stop the remesh or the recipe. The mesh stays as it was before.'} onClick={() => void stop()}>Stop</button>
                : tab === 'scaffold' ? <button type="button" className="primary" data-key="Space" aria-disabled={!model || !!busy || (scaffold.kind === 'inside' && !model.measure.closed) || allSolid}
                  data-tip={!model ? 'Open a model first.' : scaffold.kind === 'inside' && !model.measure.closed ? 'Inside fills a closed model; this one is open.' : allSolid ? ALL_SOLID : busy?.kind === 'scaffold' ? 'Building the pipes: this step can’t be stopped.' : 'Build the curves and the pipes round them, and show them.'}
                  onClick={() => void buildScaffold()}>{scaffoldBuilt && !scaffoldStale ? 'Build again' : 'Build scaffold'}</button>
                : <button type="button" className="primary" data-key="Space" aria-disabled={!model || !!busy || rimsGone}
                  data-tip={model ? rimsGone ? RIMS_GONE : (shape === 'graded' ? settings.graded?.looked ? 'Rebuild the triangles, smaller where you looked.' : 'Rebuild the triangles, smaller where the surface bends.' : shape === 'stretched' ? 'Rebuild the triangles, stretched along the direction.' : 'Rebuild the triangles evenly at the Triangle size.') : 'Open a model first.'} onClick={() => void runRemesh()}>Remesh</button>}
            </div>
            <StatusLine error={!busy && isError(status)} text={(busy?.kind === 'scaffold' ? (busy.passes && (busy.pass ?? 0) < busy.passes ? `Making the cells’ own remesh: pass ${busy.pass ?? 0} of ${busy.passes}…` : busy.fusing ? 'Joining the pipes and the plate into one shell…' : 'Building the pipes…') : tab === 'scaffold' && scaffoldBuilt && scaffoldStale && !busy && !isError(status) ? 'Settings changed: the faded pipes are the last build. Build again to update them.' : busy?.kind === 'remesh' && busy.passes ? (busy.retrying ? `It ran away on long CAD triangles; splitting them and running again${busy.pass ? `: pass ${busy.pass} of ${busy.passes}` : ''}…` : busy.pass ? `Remeshing: pass ${busy.pass} of ${busy.passes}…` : kept ? 'Preparing: splitting the long edges of kept faces, then the first pass…' : 'Remeshing: first pass…') : busy?.kind === 'run' ? `Running the recipe: step ${busy.step} of ${busy.steps}${busy.passes ? `, remesh pass ${busy.pass} of ${busy.passes}` : ''}…` : status)
              + (busy && turnedAway ? ` ${turnedAway} wasn’t opened: ${busy.kind === 'remesh' || busy.kind === 'run' ? 'stop first, or ' : ''}drop it again when this is done.` : '')} />
            {tab === 'scaffold' && scaffoldBuilt && !scaffoldStale && !busy && <div className="next-step" role="group" aria-label="Next step">
              <span className="menu-anchor" ref={menuRef} onBlur={e => { if (!menuRef.current?.contains(e.relatedTarget as Node)) setExportMenu(false) }}>
                <button type="button" ref={exportButton} aria-haspopup="menu" aria-expanded={exportMenu} data-tip="Save the scaffold’s pipes as STL or OBJ to print, or STEP for CAD." onClick={() => setExportMenu(o => !o)}>Export scaffold ▾</button>
                {exportMenu && <span className="menu glass" role="menu" onKeyDown={menuKeys}>
                  {(['scaffold-stl', 'scaffold-obj', 'scaffold-step'] as const).map(f => <button key={f} type="button" role="menuitem" autoFocus={f === 'scaffold-stl'} aria-disabled={f === 'scaffold-step' && (stepTooBig || stepHasPlate)} data-tip={f === 'scaffold-step' && stepHasPlate ? STEP_PLATE_TIP : f === 'scaffold-step' && stepTooBig ? stepTooBigTip : undefined} onClick={() => { if (f === 'scaffold-step' && (stepTooBig || stepHasPlate)) return; setExportMenu(false); exportButton.current?.focus(); void exportScaffold(f) }}>{f === 'scaffold-stl' ? 'STL' : f === 'scaffold-obj' ? 'OBJ' : 'STEP'}</button>)}
                </span>}
              </span>
            </div>}
            {result && !busy && tab !== 'scaffold' && <div className="next-step" role="group" aria-label="Next step">
              {(result.settings.graded?.looked || beatIn(result.settings)) && history.undo && <button type="button" data-key="⌘Z" data-tip="Take the last change back." onClick={() => void edit('undo')}>Undo</button>}
              {flaggedCount > 0 && <button type="button" data-tip="Select the model’s faces under and around the flagged triangles, to keep them as they are." onClick={() => void select('flagged')}>Select {fmt(flaggedCount)} flagged</button>}
              <span className="menu-anchor" ref={menuRef} onBlur={e => { if (!menuRef.current?.contains(e.relatedTarget as Node)) setExportMenu(false) }}>
                <button type="button" ref={exportButton} aria-haspopup="menu" aria-expanded={exportMenu} data-tip={showingModel ? 'Save the remesh as STL or OBJ, or, while Original is on, the cells of the model as OBJ.' : 'Save the remesh as STL or OBJ, or its cells as OBJ.'} onClick={() => setExportMenu(o => !o)}>Export ▾</button>
                {exportMenu && <span className="menu glass" role="menu" onKeyDown={menuKeys}>
                  {(['stl', 'obj', 'cells'] as const).map(f => <button key={f} type="button" role="menuitem" autoFocus={f === 'stl'} onClick={() => { setExportMenu(false); exportButton.current?.focus(); void exportAs(f) }}>{f === 'stl' ? 'STL' : f === 'obj' ? 'OBJ' : 'Cells (OBJ)'}</button>)}
                </span>}
              </span>
              <button type="button" data-tip="Open the remesh in Growth Studio, in the tab already open or a new one." onClick={sendToGrowth}>Send to Growth Studio</button>
            </div>}
          </div>
          {busy?.kind === 'run' && busy.steps && <progress className="remesh-progress" max={busy.steps} value={(busy.step ?? 1) - 1 + (busy.passes ? (busy.pass ?? 0) / busy.passes : 0)} aria-label="Recipe progress" />}
          {busy?.kind === 'remesh' && <progress className="remesh-progress" max={busy.passes} value={busy.pass} aria-label="Remesh progress" />}
          {busy?.kind === 'scaffold' && (busy.passes ? <progress className="remesh-progress" max={busy.passes} value={busy.pass ?? 0} aria-label="The cells’ own remesh" /> : <progress className="remesh-progress" aria-label={busy.fusing ? 'Joining the pipes and the plate' : 'Building the pipes'} />)}
        </section>
      </div>
      </>}
    </section>

    <aside className="inspector side-panel glass" aria-label="Numbers" inert={!!Look}>
      <Tabs<Side> label="Numbers" idBase="side" value={side} onChange={setSide} tabs={[{ id: 'mesh', label: 'Mesh', title: 'The numbers before and after, and a chart of triangle shapes.' }, { id: 'growth', label: 'Growth Studio', title: 'How the mesh suits Growth Studio: its split length and size.' }]} />
      <TabPanel idBase="side" id="mesh" value={side}>
        <section>
          <h2>{after ? 'Before and after' : 'As opened'}</h2>
          {before && <dl>
            <Row label="Triangles" a={fmt(before.triangles)} b={after && fmt(after.triangles)} />
            <Row label="Points" a={fmt(before.points)} b={after && fmt(after.points)} />
            <Row label="Edges" a={`${fmt(before.edgeMin, 1)}–${fmt(before.edgeMax, before.edgeMax < 10 ? 1 : 0)} mm`} b={after && `${fmt(after.edgeMin, 1)}–${fmt(after.edgeMax, 1)} mm`} />
            <Row label={<span className="term" tabIndex={0} data-tip="Triangles whose smallest angle is under 20°. They shade and simulate poorly, make cells uneven, and grow poorly in Growth Studio, which splits edges by length, so a thin triangle stays thin. A stretched remesh is judged squeezed back, where its triangles are even, and a twisted one untwisted too.">{result?.shape === 'stretched' && !showingModel ? (twistOf(result.settings) ? 'Thin, untwisted' : 'Thin, squeezed back') : 'Thin triangles'}</span>} a={pct(before.thinShare)} b={after && pct(after.thinShare)} />
            <Row label="Sharp loops" a={fmt(before.sharpLoops)} b={after && fmt(after.sharpLoops)} />
            <Row label="Rims" a={before.rims ? mm(before.rimLength) : 'none'} b={after && (after.rims ? mm(after.rimLength) : 'none')} />
            {result && <Row label={<span className="term" tabIndex={0} data-tip="The farthest a new triangle sits from the original (at its centre, edge midpoints or corners, as the Gap view shows), and the farthest the original sits from the new mesh.">Farthest apart</span>} a="" b={`${fmt(result.check.maxGap, 2)} / ${fmt(result.check.back, 2)} mm`} />}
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
            <Row label="Split length" a="" b={`${fmt(result ? result.size : settings.size, 1)} mm${result ? '' : ' (not remeshed yet)'}`} />
            <Row label="Growth Studio allows" a="" b={`${fmt(range.min, 1)}–${mm(range.max)}`} />
            <Row label="Triangles" a="" b={fmt((after ?? before).triangles)} />
          </dl>
          <p className="hint">{(after ?? before).triangles > GROWTH_SLOW ? `Over ${fmt(GROWTH_SLOW)} triangles, Growth Studio slows down: each step takes about a tenth of a second or more. A larger Triangle size helps.` : `Under the ${fmt(GROWTH_SLOW)} triangles where Growth Studio slows down.`}
            {before.closed && ' A closed shape grows with Fold size, which sets its own split length.'}</p>
        </section>}
      </TabPanel>
    </aside>

    {help && <Modal labelledBy="help-title" onClose={() => setHelp(false)}>
      <h2 id="help-title">Shortcuts</h2>
      <dl>
        <div><dt><kbd>Space</kbd></dt><dd>Remesh, or Build scaffold on the Scaffold tab; Stop while a remesh runs</dd></div>
        <div><dt><kbd>O</kbd> <kbd>B</kbd> <kbd>F</kbd> <kbd>C</kbd></dt><dd>Orbit, Brush, Flat area, CAD face</dd></div>
        <div><dt><kbd>T</kbd></dt><dd>Open the top</dd></div>
        <div><dt><kbd>Delete</kbd></dt><dd>Delete the selected faces</dd></div>
        <div><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Brush size</dd></div>
        <div><dt><kbd>⌘Z</kbd> <kbd>⇧⌘Z</kbd></dt><dd>Undo, redo an edit</dd></div>
        <div><dt><kbd>⌘S</kbd></dt><dd>Save the recipe</dd></div>
        <div><dt><kbd>V</kbd></dt><dd>Next view: Shaded, Triangles, Quality, Cells, Gap, Overhang</dd></div>
        <div><dt><kbd>G</kbd></dt><dd>Original on or off</dd></div>
        <div><dt><kbd>Esc</kbd></dt><dd>Back to Orbit, or close a dialog</dd></div>
        <div><dt><kbd>?</kbd></dt><dd>This list</dd></div>
      </dl>
      <h2>Even, Graded, Stretched</h2>
      <p className="hint"><b>Even</b> makes one size everywhere, the most even triangles, for printing, simulation, cells or growing. <b>Graded</b> makes triangles smaller where the surface bends, between its smallest and largest size, so most stay within the distance you set of its curves, as far as the Smallest size allows; paint Finer or Coarser on faces in the Edit tab to change it there. On CAD files with many small faces it can make more triangles cross. <b>Finer at rims</b> makes it finest along the rims and sharp edges you pick, growing to the largest size over the Reach; turn <b>Follow curves</b> off to grade from them alone, and <b>Stretched too</b> stretches it as well. <b>Stretched</b> makes triangles longer along one straight direction, for cells and patterns: the model is squeezed along it, remeshed evenly and stretched back. Faces the direction runs along get the full stretch; faces facing it stay even. A direction that turns across the surface, such as a helix, isn’t possible this way. A stretch across a curve makes facets that cut it, so check the Gap view. Anything stacked along the direction, such as a saucer’s steps, comes closer while squeezed, so check Quality afterwards. The Gap view shows how far each triangle sits from the model before the remesh. The Overhang view shows where a scaffold’s cells can climb at the Scaffold tab’s Least angle, and how much stretch up the surface they need if they point up.</p>
      <h2>Scaffold: Cells, Woven, Inside</h2>
      <p className="hint"><b>Cells</b> puts a pipe along every wall of the remesh’s cells, as the Cells view shows them: a honeycomb-like lattice over the surface. <b>Woven</b> weaves two nets over and under each other: the triangles’ edges (pale) and the cells’ walls (green). <b>Inside</b> fills a closed model with a 3D foam of cells, like spongy bone, its struts stopping the Edge clearance inside the skin. Cells and Woven can take cells of their own shape, even or stretched, while the remesh you export stays as it is. The pipes are built with hippo-pipe’s MultiPipe (the engine Vessel Studio 3D uses too), which builds them the way Rhino’s MultiPipe does: smooth, round pipes, joined softly where they meet.</p>
      <p className="hint">Remesh Studio {version}. Everything runs in your browser; files stay on your computer. The remesh engine is pmp-library (MIT), with Eigen (MPL-2.0); the view uses three.js (MIT). STEP files are read by occt-import-js and Open CASCADE (LGPL-2.1), loaded separately and only for STEP; their source is on each <a href="https://github.com/gil336699/remesh-studio/releases" data-tip="The releases on GitHub, with the STEP reader’s source attached.">release</a>. See the <a href="THIRD-PARTY-NOTICES.txt" target="_blank" rel="noreferrer" data-tip="Every licence the app includes, in a new tab.">third-party notices</a>.</p>
      <div className="confirm-actions">
        <button type="button" onClick={() => { storage.remove(QUICK_START_KEY); setQuickStart(true); setHelp(false) }}>Show the quick start</button>
        <button type="button" className="primary" data-autofocus data-tip="Close this dialog." data-key="Esc" onClick={() => setHelp(false)}>Done</button>
      </div>
    </Modal>}
    {confirm && <Modal role="alertdialog" labelledBy="confirm-title" describedBy="confirm-text" onClose={() => setConfirm(null)}>
      <h2 id="confirm-title">{confirm.title}</h2>
      <p id="confirm-text" className="hint">{confirm.text}</p>
      <div className="confirm-actions">
        <button type="button" data-autofocus data-tip="Keep your work as it is." data-key="Esc" onClick={() => setConfirm(null)}>Cancel</button>
        <button type="button" className="danger" data-tip="Go on; the changes not exported are lost." onClick={() => { const a = confirm.action; setConfirm(null); a() }}>{confirm.confirm}</button>
      </div>
    </Modal>}
  </main>
}

// After a Graded remesh, says when it made the same as Even or went to the smallest nearly everywhere: an even mesh's
// median edge is about 0.7 of its size, at the largest or smallest alike.
function gradedNote(r: Remeshed) {
  const g = r.settings.graded
  // With Follow curves off, the curves had no say in the sizes.
  if (!g || g.curves === false) return ''
  const median = r.measure.edgeMedian
  if (median >= 0.65 * r.settings.size) return ` Most triangles stayed near the largest size: the curves are gentle enough for ${fmt(g.error, 2)} mm. Lower Follow curves within, or paint Finer, for more.`
  if (median <= 0.8 * Math.min(g.minSize, r.settings.size)) return ` Most triangles are at the smallest size: the surface bends more than ${fmt(g.error, 2)} mm allows nearly everywhere. Raise Follow curves within or the Smallest size for fewer.`
  return ''
}

// Aligned rows run level round Z, so they need a stretch along Z, not turned.
// What Aligned rows give at a stretch, against the Least angle: the cells' slanted walls on an upright wall climb at
// atan(k · tan 30°), so they clear an angle θ from k = tan θ / tan 30° (1.21× for 35°, 1.73× for 45°).
// Whether Aligned rows can lay each model in rings, asked once a model: on a model of a few million faces it takes a few
// hundred milliseconds, and the Overhang view asks each time it is opened.
const roundChecks = new WeakMap<Mesh, ReturnType<typeof roundProfile>>()
const roundOf = (m: Mesh) => {
  let r = roundChecks.get(m)
  if (r === undefined) { r = roundProfile(m); roundChecks.set(m, r) }
  return r
}

// A spiral's lean, as the slider shows it: which way the rows rise on the side facing you.
const spiralText = (lean: number) => (lean ? `${Math.abs(lean)}° ${lean > 0 ? 'right' : 'left'}` : 'Off')
// The stretch cells leaning lean° need on an upright wall for their flattest wall to climb at angle (1.74× for 45°
// upright, 2.81× at a 20° lean).
const spiralStretchShown = (angle: number, lean: number) => {
  let a = 1, b = 1
  while (spiralClimb(b, lean, 1) < angle && b < 64) { a = b; b *= 2 }
  for (let it = 0; it < 40; it++) { const m = (a + b) / 2; if (spiralClimb(m, lean, 1) >= angle) b = m; else a = m }
  return b
}
const alignedNote = (k: number, sc: Parameters<typeof rowRuleOf>[0], lean = 0) => {
  const least = sc.leastAngle, rule = rowRuleOf(sc)
  // 1.11: a spiral's cells lean, and one of their upper walls is the flatter for it.
  const leaning = lean ? ` The cells lean ${Math.abs(lean)}°, so they stack in lines winding round the model, rising to the ${lean > 0 ? 'right' : 'left'} on the side facing you.` : ''
  // 1.10: with Self-supporting on for Cells from this remesh, the rows follow its rule (mesh/aligned.ts, rowTaller).
  if (rule) {
    const up = rowTaller(0, 1, k, rule, lean), reach = lean ? spiralReachFrom(least, Math.abs(lean)) : ruleReachFrom(least)
    // With a lean the rule often needs more than MOST_RULE: the rest comes from closer points (ruleAim), as rowsOf lays it.
    const w = ruleNeed(0, 1, k, rule, lean), q = Math.max(1, Math.min(w.need, MOST_RULE)), aim = ruleAim(q, w.need, w.reach)
    const short = reach >= 90 ? `At this lean no face reaches it: walls would have to run too close together to pipe, so lean less.` : `Faces leaning less than ${fmt(reach, 1)}° from level stay short of it: their walls would run too close together to pipe.`
    return `Rows are laid so the cells’ slanted walls climb at the Least angle, ${least}° (Scaffold tab)${lean ? `.${leaning} On an upright wall the cells are stretched ${fmt((k * q) / aim, 2)}× up it: rows ${fmt(q, 2)}× taller than even at ${k}×${aim < 0.995 ? ` and points ${fmt(1 / aim, 2)}× closer` : ''}` : `: on an upright wall ${up > 1.005 ? `${fmt(up, 2)}× taller than even at ${k}×` : `as even rows at ${k}× already do`}`}, more where the wall leans; where taller rows would stray from a curved wall, cells come narrower instead. ${short}${sc.bridgeSpan > 0 ? ` A rim’s points are at most ${fmt(sc.bridgeSpan, 1)} mm apart, the Longest bridge, so the rim’s pipe bridges between them.` : ''} Where neighbouring rings differ in count, pairs of five- and seven-sided cells form, with a short level wall: a bridge if both its ends are held from below and it is within the Longest bridge, red otherwise. Round models only.`
  }
  const wall = lean ? spiralClimb(k, Math.abs(lean), 1) : (Math.atan(k * Math.tan(Math.PI / 6)) * 180) / Math.PI
  const need = lean ? spiralStretchShown(least, Math.abs(lean)) : Math.tan((least * Math.PI) / 180) / Math.tan(Math.PI / 6)
  const walls = lean ? 'the cells’ flattest walls' : 'the cells’ slanted walls'
  const climb = wall >= least
    ? `On upright walls ${walls} climb at about ${fmt(wall, 0)}° at ${k}×, steeper where cells narrow: above the Least angle, ${least}°.`
    : `At ${k}× ${walls} climb at about ${fmt(wall, 0)}°, under the Least angle of ${least}°: stretch ${fmt(need, 2)}× or more${lean ? ', or lean less' : ''}${sc.kind === 'cells' && sc.cellsFrom === 'remesh' ? ', or turn on Self-supporting, whose rule the rows then follow' : ''}.`
  return `${climb}${leaning} Where neighbouring rings differ in count, pairs of five- and seven-sided cells form and a wall can lie level. Round models only.`
}
// The remesh as sent: with Aligned rows, and Self-supporting on for Cells from this remesh, the printable rule the rows
// follow (1.10).
function withRule(s: RemeshSettings, sc: Parameters<typeof rowRuleOf>[0]): RemeshSettings {
  const out = { ...s }, rule = s.aligned ? rowRuleOf(sc) : null
  delete out.rule
  if (rule) out.rule = rule
  // A spiral only lays Aligned rows; with none, or 0, the remesh and its recipe are as 1.10 made them.
  if (!s.aligned || !s.spiral) delete out.spiral
  // So for a rhythm (1.16).
  if (!beatIn(s)) delete out.beat
  // Twist only where it applies (1.14); otherwise the remesh and its recipe are as 1.13 made them.
  if (out.stretch && 'twist' in out.stretch && !twistOf(s)) { const st = { ...out.stretch }; delete st.twist; out.stretch = st }
  return out
}
// Twist's walls, found once a model (cheap, but the Remesh tab redraws often).
const radiiChecks = new WeakMap<Mesh, TwistRadii | null>()
const twistRadiiOf = (m: Mesh) => {
  let r = radiiChecks.get(m)
  if (r === undefined) { r = twistRadii(m); radiiChecks.set(m, r) }
  return r
}
// What Twist's number gives on this model: the lean on its widest wall, and on its narrowest; that it is a look; and,
// under TWIST_STEADY, that the lean wanders.
function twistNote(k: number, lean: number, r: TwistRadii | null) {
  if (!r) return 'Twist needs walls to lean the cells on, and this model has no face within 45° of upright.'
  const narrow = Math.abs(twistLeanAt(k, lean, r.narrowest, r.widest).lean), side = lean > 0 ? 'right' : 'left'
  // A flat wall turns out of its plane away from its nearest point to the line, so its cells lean more toward its ends.
  const end = twistLeanAt(k, lean, r.widest, r.widest, r.ends), most = Math.abs(end.lean)
  const shorter = +fmt(end.ratio, 1) < +fmt(k, 1) ? `, where they are ${fmt(end.ratio, 1)}× long, not ${fmt(k, 1)}×` : ''
  const ends = most >= Math.abs(lean) + 0.5 ? `, up to ${fmt(most, 0)}° toward ${r.narrowest > 0.97 * r.widest ? 'their' : 'its'} ends${shorter}` : ''
  const where = r.narrowest > 0.97 * r.widest ? `on every wall, all about ${mm(r.widest)} from the middle${ends}`
    : `on the widest wall, ${mm(r.widest)} from the middle${ends}, and ${r.narrowest < 0.05 * r.widest ? 'next to none on walls near the middle' : `${fmt(narrow, 0)}° on the narrowest, ${mm(r.narrowest)} from it`}`
  return `Look only: the cells lean ${Math.abs(lean)}° ${side} ${where}. They stay irregular and leaning, so many of their walls miss Self-supporting’s rule, and the Overhang view still shows them; for spirals that print, on round models, use Aligned rows with Spiral.${k < TWIST_STEADY ? ` At ${k}× the stretch is little more than the remesh’s own unevenness, so the lean can wander: on test cups and a box it came out up to 11° off at 1.5× and 4° at 2×, and within 4° at ${TWIST_STEADY}× and 3×.` : ''}`
}
const alongZ = (st: Stretch) => st.axis === 'z' && ((st.angle % 180) + 180) % 180 === 0

function remeshLine(r: Remeshed) {
  const flagged = r.check.flagged
  return `${r.retried ? 'It ran away on long CAD triangles, so they were split first and it ran again; Split long triangles first is now on for this model. ' : ''}Remeshed in ${fmt(r.ms / 1000, 1)} s: ${fmt(r.measure.triangles)} triangles${r.settings.aligned ? ` in level rows round Z${beatIn(r.settings) ? ' to your rhythm' : ''}${r.settings.spiral ? `, cells leaning ${spiralText(r.settings.spiral)}` : ''}` : ''}${twistOf(r.settings) ? `, twisted so cells lean ${spiralText(twistOf(r.settings))} on the widest wall (a look)` : ''}, edges ${fmt(r.measure.edgeMin, 1)}–${mm(r.measure.edgeMax)}, ${pct(r.measure.thinShare)} thin${shapeOf(r.settings) === 'stretched' ? `, judged before ${twistOf(r.settings) ? 'twisting and ' : ''}stretching (stretched triangles are long by design)` : ''}.${gradedNote(r)}`
    + (flagged ? ` ${fmt(flagged)} flagged${r.check.crossings ? `, ${fmt(r.check.crossings)} of them crossing each other` : ''}: see Quality.` : ` ${keptLine(r.measure, r.settings.keepSharp)}`)
}

// Messages that say something failed, shown as errors in the status line.
const isError = (s: string) => /^(Couldn’t|The remesh didn’t|The recipe didn’t|The browser blocked|Tap a rhythm needs|The Growth Studio tab didn’t)|^\d+ of \d+ steps? ran\. Step \d+/.test(s)

// Sharp loops are named only when they were kept: with Sharp edges off, the ones counted are the remesh's own bends.
function keptLine(m: Measure, sharp: boolean) {
  const loops = sharp && m.sharpLoops ? `${m.sharpLoops} sharp ${m.sharpLoops === 1 ? 'loop' : 'loops'}` : ''
  const rims = m.rims ? `${m.rims === 1 ? 'the rim' : `${m.rims} rims`}` : ''
  return loops || rims ? `Kept ${[loops, rims].filter(Boolean).join(' and ')}.` : m.thinShare ? '' : 'Nothing thin left.'
}

function Row({ label, a, b }: { label: ReactNode; a: string; b?: string | null }) {
  return <div><dt>{label}</dt><dd>{b ? (a && a !== b ? <>{a} → <b>{b}</b></> : <b>{b}</b>) : a}</dd></div>
}

// The model card's short form of what Clean found: a few words each; the full sentence is their tooltip.
function badges(m: Measure, r: CleanReport) {
  const out = [m.closed ? 'Closed' : m.rims === 1 ? 'Open, 1 rim' : `Open, ${m.rims} rims`, `${fmt(r.points)} points`, facesBadge(m, r)].filter(Boolean)
  if (r.gapsClosed) out.push(`${fmt(r.gapsClosed)} gap ${r.gapsClosed === 1 ? 'point' : 'points'} joined`)
  if (r.bodiesSplit) out.push(`${r.bodiesSplit} ${r.bodiesSplit === 1 ? 'body' : 'bodies'} separated`)
  if (r.pointsSplit) out.push(`${r.pointsSplit} pinched ${r.pointsSplit === 1 ? 'point' : 'points'} split`)
  if (r.capsUnfolded) out.push(`${r.capsUnfolded} folded ${r.capsUnfolded === 1 ? 'sliver' : 'slivers'} fixed`)
  return out
}

const facesBadge = (m: Measure, r: CleanReport) => (!r.oriented ? '' : r.turned ? (m.closed ? 'Faces turned outward' : 'Faces turned to agree') : 'Faces agree')

function cleanLine(r: CleanReport) {
  const parts = [`Cleaned when opened: ${fmt(r.points)} points`]
  if (r.gapsClosed) parts.push(`${fmt(r.gapsClosed)} hairline gap ${r.gapsClosed === 1 ? 'point' : 'points'} joined (${mm(r.openBefore - r.openAfter)} of open edges closed)`)
  if (r.bodiesSplit) parts.push(`${r.bodiesSplit} touching ${r.bodiesSplit === 1 ? 'body' : 'bodies'} separated`)
  if (r.pointsSplit) parts.push(`${r.pointsSplit} pinched ${r.pointsSplit === 1 ? 'point' : 'points'} split`)
  if (r.capsUnfolded) parts.push(`${r.capsUnfolded} folded sliver ${r.capsUnfolded === 1 ? 'triangle' : 'triangles'} unfolded, so the remesh doesn't take ${r.capsUnfolded === 1 ? 'its folds' : 'their folds'} for sharp edges`)
  parts.push(!r.oriented ? 'its faces can’t all face outward' : r.turned ? (r.closed ? 'faces turned to agree and face outward' : 'some faces turned to agree') : 'all faces turned the same way')
  return parts.join(', ') + '.'
}
