// Messages between the page and the mesh worker. Every request carries an id; the worker answers with the same id.
import type { CleanReport } from '../mesh/clean'
import type { Measure } from '../mesh/quality'
import type { Recipe, Source, Step, Unit } from '../mesh/recipe'
import type { RemeshSettings } from '../mesh/remesh'
import type { Mesh } from '../mesh/types'
import type { ScaffoldSettings, ScaffoldStats } from '../scaffold/build'
import type { EditOp, SelectOp } from './session'

export type { EditOp, SelectOp }

// What the 3D view needs to draw one mesh: positions in mm, triangles, sharp edges and rims as line segments
// (pairs of points), and one flag per triangle (1 thin, 2 flagged by the check).
export type ViewMesh = {
  positions: Float32Array; indices: Uint32Array; sharp: Float32Array; rims: Float32Array; flags: Uint8Array
  // A remesh only: how far each triangle sits from the model as opened, in mm, for the Gap view.
  gaps?: Float32Array
}

// A STEP file as read by the STEP worker: triangles with a CAD face number each.
export type StepRead = { mesh: Mesh; cadFaces: number; bodies: number; ms: number; source: Source }

export type Request =
  | { id: number; type: 'open'; name: string; buffer: ArrayBuffer; gap: number; sharpAngle: number }
  | { id: number; type: 'openStep'; name: string; read: StepRead; gap: number; sharpAngle: number }
  | { id: number; type: 'sample'; gap: number; sharpAngle: number }
  | { id: number; type: 'restore'; unit: Unit; opened: Mesh; original: Mesh; result: Mesh | null; flagged: number[]; keep: Uint8Array; sizes: Int8Array; solid: Uint8Array; resultSettings?: RemeshSettings | null; steps: Step[]; source: Source | null; gap: number; sharpAngle: number; size: number }
  | { id: number; type: 'select'; op: SelectOp; point?: [number, number, number]; radius?: number; add?: boolean; face?: number }
  | { id: number; type: 'edit'; op: EditOp }
  | { id: number; type: 'undo' | 'redo' }
  | { id: number; type: 'stop' }
  | { id: number; type: 'units'; unit: Unit }
  | { id: number; type: 'section'; offset: number }
  | { id: number; type: 'remesh'; settings: RemeshSettings; look?: number }
  | { id: number; type: 'run'; recipe: Recipe; from: number }
  // cellRemesh: the remesh the cells are made from, for Cells and Woven's own cells (the result stays as it is).
  | { id: number; type: 'scaffold'; settings: ScaffoldSettings; of: 'model' | 'result'; sharpAngle: number | null; cellRemesh?: RemeshSettings | null }
  | { id: number; type: 'export'; format: 'stl' | 'obj' | 'cells' | 'scaffold-stl' | 'scaffold-obj' | 'scaffold-step'; levels?: number; name: string; version: string; of?: 'model' | 'result'; sharpAngle?: number | null }
  | { id: number; type: 'cells'; of: 'model' | 'result'; sharpAngle: number | null }

// A request without its id, kept as a union, so each type keeps its own fields.
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never
export type RequestBody = WithoutId<Request>

export type Wall = { thickness: number; at: [number, number, number] } | null
export type Opened = {
  type: 'opened'; id: number; name: string; report: CleanReport; measure: Measure; view: ViewMesh; original: Mesh; wall: Wall
  source: Source; cadFaces: number; bodies: number; readMs: number | null
}
export type Selection = { type: 'selection'; id: number; selection: Uint8Array; count: number; area: number }
// After an edit, undo or redo: the edited model, which replaces the remesh result (that no longer matches it).
export type Edited = {
  type: 'edited'; id: number; measure: Measure; view: ViewMesh; original: Mesh; keep: Uint8Array; selection: Uint8Array
  // Whether the last remesh still stands: after Make solid and Stop solid (1.12), and undo or redo across only them.
  resultKept: boolean
  // Each face's painted size level (0 none; each step below halves its size in a Graded remesh, above doubles it).
  sizes: Int8Array
  // Solid faces (1.12): 1 where the scaffold makes a plate instead of cells.
  solid: Uint8Array
  message: string; canUndo: boolean; canRedo: boolean; wall: Wall; steps: Step[]; unit: Unit
  // Clean's report and the model as opened, which a change of units makes anew.
  report?: CleanReport; opened: Mesh
  // Undo or redo crossed a remesh made by looking (1.15): its number, and which side of it this is.
  look?: { id: number; side: 'before' | 'after' }
}
export type Section = { type: 'section'; id: number; original: Float32Array; result: Float32Array | null }
export type Remeshed = {
  type: 'remeshed'; id: number; measure: Measure; view: ViewMesh; result: Mesh; ms: number
  check: { flagged: number; crossings: number; facingAway: number; far: number; maxGap: number; limit: number; back: number }
  size: number; steps: Step[]
  // The remesh ran away on long CAD triangles, so it split them first and ran again, with these settings.
  retried: boolean; settings: RemeshSettings
}
// After running a recipe: the model as edited, the remesh if the recipe made one, and how far it got.
export type Ran = {
  type: 'ran'; id: number; edited: Edited; remeshed: Remeshed | null
  ran: number; total: number; stoppedAt: number | null; message: string
}
// fusing (1.12): the scaffold's solid faces are being fused with its pipes, the longest part of such a build.
export type Progress = { type: 'progress'; id: number; pass: number; passes: number; step?: number; steps?: number; retrying?: boolean; fusing?: boolean }
// The cells of the mesh shown (the remesh, or the model as edited): their walls as line segments, for the Cells view.
export type CellsView = { type: 'cells'; id: number; walls: Float32Array; count: number }
// A scaffold's pipes, as the view draws them (subdivided once, within a budget), and what its curves are made of.
export type ScaffoldPart = { name: string; positions: Float32Array; indices: Uint32Array }
export type Scaffolded = { type: 'scaffolded'; id: number; parts: ScaffoldPart[]; stats: ScaffoldStats; quads: number; ms: number; source: 'model' | 'result' | 'own'; cellTriangles: number }
export type Exported = { type: 'exported'; id: number; data: ArrayBuffer | string | string[] | Blob; filename: string; cells?: number
  // A scaffold: what the file holds, for the status.
  note?: string }
export type Failed = { type: 'error'; id: number; message: string }
export type Done = { type: 'done'; id: number }
export type Reply = Scaffolded | Opened | Remeshed | Progress | Exported | Failed | Done | Selection | Edited | Section | Ran | CellsView
