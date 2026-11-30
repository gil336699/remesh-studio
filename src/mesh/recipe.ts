// Recipes: the steps used on a model, saved as <name>.remesh.json, so the same work can be run again when the file
// changes. Each pick is stored as a rule, not as triangle numbers, so it can be found again in a changed file:
// a flat area by a point on it and its normal; a CAD face by its shape; Open the top by the rule itself. A brush
// pick is stored as triangle numbers with a fingerprint of the model it was made on, and works only on that model.
import type { CadShape } from './cad'
import type { RemeshSettings } from './remesh'

export const RECIPE_SCHEMA = 'remesh-studio.recipe'
export const RECIPE_VERSION = 1

type V3 = [number, number, number]
export type Pick =
  | { op: 'brush'; add: boolean; faces: number[]; model: string }
  | { op: 'flat'; add: boolean; point: V3; normal: V3 }
  | { op: 'cad'; add: boolean; shape: CadShape }
  | { op: 'grow' | 'shrink' | 'invert' | 'flagged' }

export type Step =
  | { type: 'openTop' }
  | { type: 'delete' | 'keep' | 'unkeep'; picks: Pick[] }
  | { type: 'remesh'; settings: RemeshSettings }

export type Source = { name: string; kind: 'stl' | 'obj' | 'step' | 'sample'; bytes: number; hash: string; units: 'mm' }

export type Recipe = {
  schema: typeof RECIPE_SCHEMA; version: number; app: string
  source: Source | null; up: 'z'; clean: { gap: number }; steps: Step[]
}

export function makeRecipe(app: string, source: Source | null, gap: number, steps: Step[]): Recipe {
  return { schema: RECIPE_SCHEMA, version: RECIPE_VERSION, app, source, up: 'z', clean: { gap }, steps }
}

export class RecipeError extends Error {}

const STEP_TYPES = new Set(['openTop', 'delete', 'keep', 'unkeep', 'remesh'])
const PICK_OPS = new Set(['brush', 'flat', 'cad', 'grow', 'shrink', 'invert', 'flagged'])

// Reads a recipe file, refusing anything that isn't one, calmly. Later versions of the app read version 1 too.
export function parseRecipe(text: string): Recipe {
  let r: Partial<Recipe>
  try { r = JSON.parse(text) } catch { throw new RecipeError('This file is not a recipe: it isn’t JSON.') }
  if (!r || r.schema !== RECIPE_SCHEMA) throw new RecipeError('This file is not a Remesh Studio recipe.')
  if (typeof r.version !== 'number' || r.version > RECIPE_VERSION) throw new RecipeError(`This recipe is version ${r.version}, from a newer Remesh Studio. Update the app to run it.`)
  if (!Array.isArray(r.steps)) throw new RecipeError('This recipe has no steps.')
  for (const [i, s] of r.steps.entries()) {
    if (!s || !STEP_TYPES.has(s.type)) throw new RecipeError(`Step ${i + 1} of this recipe is not one Remesh Studio knows.`)
    if ('picks' in s && (!Array.isArray(s.picks) || s.picks.some(p => !p || !PICK_OPS.has(p.op)))) throw new RecipeError(`Step ${i + 1} of this recipe has a pick Remesh Studio doesn’t know.`)
    if (s.type === 'remesh' && !(s.settings && s.settings.size > 0)) throw new RecipeError(`Step ${i + 1} of this recipe has no Triangle size.`)
  }
  return { schema: RECIPE_SCHEMA, version: r.version, app: String(r.app ?? ''), source: r.source ?? null, up: 'z', clean: { gap: r.clean?.gap ?? 0.05 }, steps: r.steps }
}

export function stepName(s: Step): string {
  if (s.type === 'openTop') return 'Open the top'
  if (s.type === 'remesh') return `Remesh at ${s.settings.size.toLocaleString('en-US', { maximumFractionDigits: 1 })} mm`
  const what = s.type === 'delete' ? 'Delete' : s.type === 'keep' ? 'Keep as it is' : 'Remesh it'
  const how = [...new Set(s.picks.map(p => p.op === 'brush' ? 'brush' : p.op === 'flat' ? 'flat area' : p.op === 'cad' ? 'CAD face' : p.op === 'flagged' ? 'flagged' : null).filter(Boolean))]
  return how.length ? `${what} (${how.join(', ')})` : what
}
