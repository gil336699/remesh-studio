// Messages between the page and the mesh worker. Every request carries an id; the worker answers with the same id.
import type { CleanReport } from '../mesh/clean'
import type { Measure } from '../mesh/quality'
import type { RemeshSettings } from '../mesh/remesh'
import type { Mesh } from '../mesh/types'

// What the 3D view needs to draw one mesh: positions in mm, triangles, sharp edges and rims as line segments
// (pairs of points), and one flag per triangle (1 thin, 2 flagged by the check).
export type ViewMesh = {
  positions: Float32Array; indices: Uint32Array; sharp: Float32Array; rims: Float32Array; flags: Uint8Array
}

export type Request =
  | { id: number; type: 'open'; name: string; buffer: ArrayBuffer; gap: number; sharpAngle: number }
  | { id: number; type: 'sample'; gap: number; sharpAngle: number }
  | { id: number; type: 'restore'; original: Mesh; result: Mesh | null; keep: Uint8Array; sharpAngle: number; size: number }
  | { id: number; type: 'select'; op: SelectOp; point?: [number, number, number]; radius?: number; add?: boolean; face?: number }
  | { id: number; type: 'edit'; op: 'delete' | 'keep' | 'unkeep' | 'openTop' }
  | { id: number; type: 'undo' | 'redo' }
  | { id: number; type: 'section'; offset: number }
  | { id: number; type: 'remesh'; settings: RemeshSettings }
  | { id: number; type: 'export'; format: 'stl' | 'obj'; name: string; version: string }

// A request without its id, kept as a union, so each type keeps its own fields.
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never
export type RequestBody = WithoutId<Request>

export type SelectOp = 'brush' | 'flat' | 'grow' | 'shrink' | 'invert' | 'clear' | 'flagged'
export type Wall = { thickness: number; at: [number, number, number] } | null
export type Opened = { type: 'opened'; id: number; name: string; report: CleanReport; measure: Measure; view: ViewMesh; original: Mesh; wall: Wall }
export type Selection = { type: 'selection'; id: number; selection: Uint8Array; count: number; area: number }
// After an edit, undo or redo: the edited model, which replaces the remesh result (that no longer matches it).
export type Edited = {
  type: 'edited'; id: number; measure: Measure; view: ViewMesh; original: Mesh; keep: Uint8Array; selection: Uint8Array
  message: string; canUndo: boolean; canRedo: boolean; wall: Wall
}
export type Section = { type: 'section'; id: number; original: Float32Array; result: Float32Array | null }
export type Remeshed = {
  type: 'remeshed'; id: number; measure: Measure; view: ViewMesh; result: Mesh; ms: number
  check: { facingAway: number; far: number; maxGap: number; limit: number; back: number }
  size: number
}
export type Progress = { type: 'progress'; id: number; pass: number; passes: number }
export type Exported = { type: 'exported'; id: number; data: ArrayBuffer | string; filename: string }
export type Failed = { type: 'error'; id: number; message: string }
export type Done = { type: 'done'; id: number }
export type Reply = Opened | Remeshed | Progress | Exported | Failed | Done | Selection | Edited | Section
