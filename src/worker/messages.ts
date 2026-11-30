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
  | { id: number; type: 'restore'; original: Mesh; result: Mesh | null; sharpAngle: number }
  | { id: number; type: 'remesh'; settings: RemeshSettings }
  | { id: number; type: 'export'; format: 'stl' | 'obj'; name: string; version: string }

// A request without its id, kept as a union, so each type keeps its own fields.
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never
export type RequestBody = WithoutId<Request>

export type Opened = { type: 'opened'; id: number; name: string; report: CleanReport; measure: Measure; view: ViewMesh; original: Mesh }
export type Remeshed = {
  type: 'remeshed'; id: number; measure: Measure; view: ViewMesh; result: Mesh; ms: number
  check: { facingAway: number; far: number; maxGap: number; limit: number; back: number }
  size: number
}
export type Progress = { type: 'progress'; id: number; pass: number; passes: number }
export type Exported = { type: 'exported'; id: number; data: ArrayBuffer | string; filename: string }
export type Failed = { type: 'error'; id: number; message: string }
export type Done = { type: 'done'; id: number }
export type Reply = Opened | Remeshed | Progress | Exported | Failed | Done
