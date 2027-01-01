// Recipes: the steps used on a model, saved as <name>.remesh.json, so the same work can be run again when the file
// changes. Each pick is stored as a rule, not as triangle numbers, so it can be found again in a changed file:
// a flat area by a point on it and its normal; a CAD face by its shape; Open the top by the rule itself. A brush
// pick is stored as triangle numbers with a fingerprint of the model it was made on, and works only on that model.
import { SPIRAL_RANGE } from './aligned'
import { beatIn, BEATS, MOST_BEAT } from './beat'
import type { CadShape } from './cad'
import type { RemeshSettings } from './remesh'
import { REACH_RANGE, type RimPick } from './rimfield'
import { STRETCH_RANGE, type Stretch } from './stretch'
import { TWIST_RANGE } from './twist'
import { BRIDGE_RISE_RANGE, BRIDGE_SPAN_RANGE, LEAST_ANGLE_RANGE, SCAFFOLD_DEFAULTS, type ScaffoldKind, type ScaffoldSettings } from '../scaffold/build'
import type { PipeSizes } from '../scaffold/tubes'
import { MOST_SPOTS } from '../look/field'
import { SOLID_THICKNESS_RANGE } from '../scaffold/solid'

export const RECIPE_SCHEMA = 'remesh-studio.recipe'
export const RECIPE_VERSION = 1

type V3 = [number, number, number]
export type Pick =
  | { op: 'brush'; add: boolean; faces: number[]; model: string }
  | { op: 'flat'; add: boolean; point: V3; normal: V3 }
  | { op: 'cad'; add: boolean; shape: CadShape }
  | { op: 'grow' | 'shrink' | 'invert' | 'flagged' }

// The units an STL or OBJ's numbers are in (neither format says), as millimetres per unit.
export const UNITS = { mm: 1, cm: 10, m: 1000, inch: 25.4 } as const
export type Unit = keyof typeof UNITS

export type Step =
  | { type: 'units'; unit: Unit }
  | { type: 'openTop' }
  | { type: 'delete' | 'keep' | 'unkeep' | 'finer' | 'coarser' | 'resetSize' | 'solid' | 'unsolid'; picks: Pick[] }
  | { type: 'remesh'; settings: RemeshSettings }

export type Source = { name: string; kind: 'stl' | 'obj' | 'step' | 'sample'; bytes: number; hash: string; units: 'mm' }

// The Scaffold tab's settings (1.7), so a recipe builds the same scaffold again; sizes null while the pipes follow the
// cells' size (Fit to the cells). Recipes from before 1.7 have none, and leave the Scaffold tab as it is.
export type RecipeScaffold = Omit<ScaffoldSettings, 'sizes'> & { sizes: PipeSizes | null }

export type Recipe = {
  schema: typeof RECIPE_SCHEMA; version: number; app: string
  source: Source | null; up: 'z'; clean: { gap: number }; steps: Step[]; scaffold?: RecipeScaffold
}

export function makeRecipe(app: string, source: Source | null, gap: number, steps: Step[], scaffold?: RecipeScaffold): Recipe {
  return { schema: RECIPE_SCHEMA, version: RECIPE_VERSION, app, source, up: 'z', clean: { gap }, steps, ...(scaffold ? { scaffold } : {}) }
}

export class RecipeError extends Error {}

// Reads a recipe file, refusing anything that isn't one, calmly. Every step and pick is checked and rebuilt with only
// the fields it should have, so a hand-edited file can't carry a string where a number goes into the run or the
// exports. Later versions of the app read version 1 too.
export function parseRecipe(text: string): Recipe {
  let r: Record<string, unknown>
  try { r = JSON.parse(text) } catch { throw new RecipeError('This file is not a recipe: it isn’t JSON.') }
  if (!r || typeof r !== 'object' || r.schema !== RECIPE_SCHEMA) throw new RecipeError('This file is not a Remesh Studio recipe.')
  if (!Number.isInteger(r.version) || (r.version as number) < 1) throw new RecipeError('This recipe has no version Remesh Studio knows.')
  if ((r.version as number) > RECIPE_VERSION) throw new RecipeError(`This recipe is version ${r.version}, from a newer Remesh Studio. Update the app to run it.`)
  if (!Array.isArray(r.steps)) throw new RecipeError('This recipe has no steps.')
  const steps = r.steps.map((s, i) => readStep(s, i + 1))
  const cleanGap = (r.clean as { gap?: unknown } | undefined)?.gap
  const src = r.source as Source | null | undefined
  const source = src && typeof src === 'object' && typeof src.name === 'string' && typeof src.hash === 'string' ? src : null
  const scaffold = r.scaffold && typeof r.scaffold === 'object' ? readScaffold(r.scaffold as Record<string, unknown>) : undefined
  return { schema: RECIPE_SCHEMA, version: r.version as number, app: String(r.app ?? ''), source, up: 'z', clean: { gap: isNum(cleanGap) && cleanGap > 0 ? cleanGap : 0.05 }, steps, ...(scaffold ? { scaffold } : {}) }
}

// The Scaffold settings, each field checked and, where missing or out of range, the default: a hand-edited block can't
// carry a string into the build.
function readScaffold(t: Record<string, unknown>): RecipeScaffold {
  const d = SCAFFOLD_DEFAULTS
  const num = (x: unknown, lo: number, hi: number, fallback: number) => (isNum(x) && x >= lo && x <= hi ? x : fallback)
  const kind: ScaffoldKind = t.kind === 'woven' || t.kind === 'inside' || t.kind === 'cells' ? t.kind : d.kind
  const z = t.sizes as Record<string, unknown> | null | undefined
  const r = (x: unknown) => num(x, 0.01, 100, NaN)
  const sizes: PipeSizes | null = z && typeof z === 'object' && [z.node, z.strut, z.end].every(x => Number.isFinite(r(x)))
    ? { node: r(z.node), strut: r(z.strut), end: r(z.end), ...(Number.isFinite(r(z.ring)) ? { ring: r(z.ring) } : {}) } : null
  const o = t.own as Record<string, unknown> | undefined, st = o?.stretch as Record<string, unknown> | null | undefined
  const stretch = st && typeof st === 'object' && (st.axis === 'x' || st.axis === 'y' || st.axis === 'z') && isNum(st.ratio) && st.ratio >= STRETCH_RANGE[0] && st.ratio <= STRETCH_RANGE[1]
    ? { axis: st.axis as Stretch['axis'], angle: isNum(st.angle) ? st.angle : 0, ratio: st.ratio } : null
  return {
    kind, sizes, depth: num(t.depth, 0.05, 0.6, d.depth), seed: Number.isInteger(t.seed) ? (t.seed as number) : d.seed,
    cells: Math.round(num(t.cells, 10, 2000, d.cells)), clearance: num(t.clearance, 0, 1000, d.clearance), even: bool(t.even, d.even),
    cellsFrom: t.cellsFrom === 'own' ? 'own' : 'remesh', own: { size: num(o?.size, 1e-3, 1e4, d.own.size), stretch },
    rings: bool(t.rings, d.rings), ringGap: num(t.ringGap, 0, 100, d.ringGap),
    selfSupport: bool(t.selfSupport, d.selfSupport), leastAngle: num(t.leastAngle, LEAST_ANGLE_RANGE[0], LEAST_ANGLE_RANGE[1], d.leastAngle),
    // Arches and easing (1.10): a recipe from before made them whenever Self-supporting was on, so it still does.
    reshape: bool(t.reshape, 'selfSupport' in t && !('reshape' in t) ? true : d.reshape),
    // Bridges (1.10): a recipe from before with Self-supporting saved arched every flat strut, so it gets none, and builds
    // as it did (but for the Y forks, now placed for the angle); its own Least angle as saved.
    bridgeSpan: num(t.bridgeSpan, BRIDGE_SPAN_RANGE[0], BRIDGE_SPAN_RANGE[1], 'selfSupport' in t && !('bridgeSpan' in t) ? 0 : d.bridgeSpan), bridgeRise: num(t.bridgeRise, BRIDGE_RISE_RANGE[0], BRIDGE_RISE_RANGE[1], d.bridgeRise),
    // Solid faces (1.12): a thickness in range, or matching the pipes (null), as recipes from before have no solid faces.
    solidThickness: isNum(t.solidThickness) && t.solidThickness >= SOLID_THICKNESS_RANGE[0] && t.solidThickness <= SOLID_THICKNESS_RANGE[1] ? t.solidThickness : null,
  }
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isV3 = (x: unknown): x is V3 => Array.isArray(x) && x.length === 3 && x.every(isNum)
const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback)

function readStep(x: unknown, n: number): Step {
  const s = x as Record<string, unknown> | null
  const bad = (what: string) => new RecipeError(`Step ${n} of this recipe ${what}.`)
  if (!s || typeof s !== 'object') throw bad('is not one Remesh Studio knows')
  if (s.type === 'openTop') return { type: 'openTop' }
  if (s.type === 'units') {
    if (typeof s.unit !== 'string' || !(s.unit in UNITS)) throw bad('has units Remesh Studio doesn’t know')
    return { type: 'units', unit: s.unit as Unit }
  }
  if (s.type === 'remesh') {
    const t = s.settings as Record<string, unknown> | undefined
    if (!t || !isNum(t.size) || !(t.size > 0)) throw bad('has no Triangle size in mm')
    const angle = isNum(t.sharpAngle) && t.sharpAngle > 0 && t.sharpAngle < 180 ? t.sharpAngle : 30
    const settings: RemeshSettings = { size: t.size, sharpAngle: angle, keepSharp: bool(t.keepSharp, true), keepRims: bool(t.keepRims, true), cadBorders: bool(t.cadBorders, false), splitLong: bool(t.splitLong, false) }
    // Graded and Stretched (1.2); recipes from 1.0 and 1.1 have neither, so they remesh evenly as before.
    const g = t.graded as Record<string, unknown> | null | undefined
    if (g && typeof g === 'object') {
      if (!isNum(g.minSize) || !(g.minSize > 0) || !isNum(g.error) || !(g.error > 0)) throw bad('has a Graded remesh without its smallest size and curve error in mm')
      settings.graded = { minSize: g.minSize, error: g.error }
      // Follow curves off and Finer at rims (1.8).
      if (g.curves === false) settings.graded.curves = false
      const r = g.rims as Record<string, unknown> | null | undefined
      if (r && typeof r === 'object') {
        if (!isNum(r.reach) || !(r.reach >= REACH_RANGE[0] && r.reach <= REACH_RANGE[1]) || !Array.isArray(r.picks)) throw bad(`has Finer at rims without its picks and a Reach from ${REACH_RANGE[0]} to ${REACH_RANGE[1]} mm`)
        const picks = r.picks.map(x => {
          const q = x as Record<string, unknown> | null
          if (!q || (q.kind !== 'rim' && q.kind !== 'sharp') || !isV3(q.centre) || !isNum(q.length) || !(q.length > 0)) throw bad('has a Finer at rims pick without its kind, centre and length')
          return { kind: q.kind, centre: q.centre, length: q.length } as RimPick
        })
        settings.graded.rims = { picks, reach: r.reach }
      }
      // Where a person looked (1.15); only when there is any, so older recipes read as they did.
      if (g.looked !== undefined && g.looked !== null) {
        const ok = (q: unknown) => { const p = q as Record<string, unknown> | null; return !!p && isNum(p.x) && isNum(p.y) && isNum(p.z) && isNum(p.r) && p.r > 0 && isNum(p.s) && p.s > 0 }
        if (!Array.isArray(g.looked) || g.looked.length > MOST_SPOTS || !g.looked.every(ok)) throw bad(`has places looked at without their point, width and time, or more than ${MOST_SPOTS}`)
        if (g.looked.length) settings.graded.looked = g.looked.map(({ x, y, z, r, s }) => ({ x, y, z, r, s }))
      }
    }
    const st = t.stretch as Record<string, unknown> | null | undefined
    if (st && typeof st === 'object') {
      if ((st.axis !== 'x' && st.axis !== 'y' && st.axis !== 'z') || !isNum(st.ratio) || !(st.ratio >= STRETCH_RANGE[0] && st.ratio <= STRETCH_RANGE[1])) throw bad(`has a Stretched remesh without its direction and a stretch from ${STRETCH_RANGE[0]} to ${STRETCH_RANGE[1]}`)
      settings.stretch = { axis: st.axis, angle: isNum(st.angle) ? st.angle : 0, ratio: st.ratio }
    }
    // Aligned rows (1.9); only when on, so older recipes read as they did.
    if (t.aligned === true) {
      if (settings.graded) throw bad('is both Graded and in Aligned rows, which can’t be combined')
      const st = settings.stretch
      if (!st || st.ratio <= 1 || st.axis !== 'z' || ((st.angle % 180) + 180) % 180 !== 0) throw bad('has Aligned rows without a stretch along Z, not turned')
      settings.aligned = true
      // The printable rule the rows follow (1.10); without it, rows as 1.9 laid them.
      const ru = t.rule as Record<string, unknown> | null | undefined
      if (ru && typeof ru === 'object') {
        if (!isNum(ru.angle) || !(ru.angle >= LEAST_ANGLE_RANGE[0] && ru.angle <= LEAST_ANGLE_RANGE[1]) || !isNum(ru.span) || !(ru.span >= BRIDGE_SPAN_RANGE[0] && ru.span <= BRIDGE_SPAN_RANGE[1])) throw bad(`has Aligned rows with a rule outside ${LEAST_ANGLE_RANGE[0]}–${LEAST_ANGLE_RANGE[1]}° or a bridge outside ${BRIDGE_SPAN_RANGE[0]}–${BRIDGE_SPAN_RANGE[1]} mm`)
        settings.rule = { angle: ru.angle, span: ru.span }
      }
      // Spiral rows (1.11): the cells' lean from upright; older recipes have none, and lay level rows.
      if (t.spiral !== undefined && t.spiral !== 0) {
        if (!isNum(t.spiral) || !(t.spiral >= SPIRAL_RANGE[0] && t.spiral <= SPIRAL_RANGE[1])) throw bad(`has Aligned rows with a spiral lean outside ${SPIRAL_RANGE[0]}–${SPIRAL_RANGE[1]}°`)
        settings.spiral = t.spiral
      }
      // A tapped rhythm (1.16): only when there is one, so older recipes read as they did.
      if (t.beat !== undefined && t.beat !== null && !settings.spiral) {
        if (!Array.isArray(t.beat) || t.beat.length < BEATS[0] || t.beat.length > BEATS[1] || !t.beat.every(x => isNum(x) && x >= 1 && x <= MOST_BEAT)) throw bad(`has a rhythm that isn’t ${BEATS[0]} to ${BEATS[1]} waits from 1 to ${MOST_BEAT}`)
        settings.beat = [...t.beat]
      }
    }
    // Twist (1.14, look only): only when set, so older recipes read as they did.
    const tw = st && typeof st === 'object' ? st.twist : undefined
    if (tw !== undefined && tw !== 0) {
      if (!isNum(tw) || !(tw >= TWIST_RANGE[0] && tw <= TWIST_RANGE[1])) throw bad(`has a Twist outside ${TWIST_RANGE[0]}–${TWIST_RANGE[1]}°`)
      const s2 = settings.stretch!
      if (s2.ratio <= 1 || s2.axis !== 'z' || ((s2.angle % 180) + 180) % 180 !== 0 || settings.aligned || settings.graded) throw bad('has a Twist without a stretch along Z, not turned, or with Aligned rows or Graded, which it can’t be combined with')
      settings.stretch = { ...s2, twist: tw }
    }
    return { type: 'remesh', settings }
  }
  if (s.type === 'delete' || s.type === 'keep' || s.type === 'unkeep' || s.type === 'finer' || s.type === 'coarser' || s.type === 'resetSize' || s.type === 'solid' || s.type === 'unsolid') {
    if (!Array.isArray(s.picks) || !s.picks.length) throw bad('has no faces picked')
    return { type: s.type, picks: s.picks.map(p => readPick(p, bad)) }
  }
  throw bad('is not one Remesh Studio knows')
}

function readPick(x: unknown, bad: (what: string) => RecipeError): Pick {
  const p = x as Record<string, unknown> | null
  if (!p || typeof p !== 'object') throw bad('has a pick Remesh Studio doesn’t know')
  const add = bool(p.add, true)
  if (p.op === 'grow' || p.op === 'shrink' || p.op === 'invert' || p.op === 'flagged') return { op: p.op }
  if (p.op === 'brush') {
    if (!Array.isArray(p.faces) || !p.faces.every(f => Number.isInteger(f) && f >= 0) || typeof p.model !== 'string') throw bad('has a brush pick without its faces')
    return { op: 'brush', add, faces: p.faces as number[], model: p.model }
  }
  if (p.op === 'flat') {
    if (!isV3(p.point) || !isV3(p.normal)) throw bad('has a flat-area pick without its point and direction')
    return { op: 'flat', add, point: p.point, normal: p.normal }
  }
  if (p.op === 'cad') {
    const c = p.shape as Record<string, unknown> | undefined
    if (!c || !isV3(c.centre) || !isV3(c.normal) || !isNum(c.area) || !(c.area > 0) || typeof c.flat !== 'boolean') throw bad('has a CAD face pick without its shape')
    return { op: 'cad', add, shape: { centre: c.centre, normal: c.normal, area: c.area, flat: c.flat } }
  }
  throw bad('has a pick Remesh Studio doesn’t know')
}

export function stepName(s: Step): string {
  if (s.type === 'openTop') return 'Open the top'
  if (s.type === 'units') return `Units: ${s.unit}`
  if (s.type === 'remesh') {
    const mm = (x: number) => `${x.toLocaleString('en-US', { maximumSignificantDigits: 3 })} mm`
    const g = s.settings.graded, st = s.settings.stretch
    if (g) return `Remesh graded, ${mm(g.minSize)} to ${mm(s.settings.size)}${g.rims?.picks.length ? ', finer at rims' : ''}${g.looked?.length ? ', by looking' : ''}${st && st.ratio > 1 ? `, stretched ${st.ratio}× along ${st.axis.toUpperCase()}` : ''}`
    const sp = s.settings.spiral, rows = s.settings.aligned ? (sp ? `, spiral rows ${Math.abs(sp)}° ${sp > 0 ? 'right' : 'left'}` : beatIn(s.settings) ? ', rows in a rhythm' : ', aligned rows') : ''
    const tw = st?.twist && !s.settings.aligned ? `, twisted ${Math.abs(st.twist)}° ${st.twist > 0 ? 'right' : 'left'} (look only)` : ''
    if (st) return `Remesh stretched ${st.ratio}× along ${st.axis.toUpperCase()}${st.angle ? ` turned ${st.angle}°` : ''}, ${mm(s.settings.size)} across${rows}${tw}`
    return `Remesh at ${mm(s.settings.size)}${rows}`
  }
  const what = s.type === 'delete' ? 'Delete' : s.type === 'keep' ? 'Keep as it is' : s.type === 'unkeep' ? 'Stop keeping' : s.type === 'finer' ? 'Finer' : s.type === 'coarser' ? 'Coarser' : s.type === 'resetSize' ? 'Reset size' : s.type === 'solid' ? 'Make solid' : 'Stop solid'
  const how = [...new Set(s.picks.map(p => p.op === 'brush' ? 'brush' : p.op === 'flat' ? 'flat area' : p.op === 'cad' ? 'CAD face' : p.op === 'flagged' ? 'flagged' : null).filter(Boolean))]
  return how.length ? `${what} (${how.join(', ')})` : what
}
