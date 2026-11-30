// STEP files, read by occt-import-js (LGPL-2.1, OpenCascade), which runs in its own worker and is loaded only when a
// STEP file is opened. It gives each body's triangles, and for each CAD face the range of triangles it became. Each
// CAD face arrives with its own copies of its border points, so they are welded here; every triangle keeps its CAD
// face number.
import { ReadError, weldCorners } from './read'
import type { Mesh } from './types'

// Millimetres; facets no farther than 0.1 % of the model's size from the true surface, and turning at most 0.25 rad
// (14°) each. occt's default of 0.5 rad (28.6°) is close to the 30° sharp-edge angle, so the facets of a curved CAD
// face could read as sharp edges; OpenCascade's guide suggests 12–20°.
export const STEP_PARAMS = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.25 }

export type OcctMesh = {
  attributes: { position: { array: ArrayLike<number> } }
  index: { array: ArrayLike<number> }
  brep_faces: { first: number; last: number }[]
}
export type OcctResult = { success: boolean; meshes: OcctMesh[] }
export type StepMesh = Mesh & { cad: Int32Array; cadFaces: number; bodies: number }

export function stepToMesh(r: OcctResult): StepMesh {
  if (!r.success) throw new ReadError('This STEP file could not be read. Export it again from your CAD tool as STEP AP214 or AP242.')
  const corners: number[] = [], tags: number[] = []
  let cadFaces = 0
  for (const m of r.meshes) {
    const P = m.attributes.position.array, I = m.index.array
    const faceOf = new Int32Array(I.length / 3).fill(-1)
    for (const face of m.brep_faces) {
      for (let t = face.first; t <= face.last; t++) faceOf[t] = cadFaces
      cadFaces++
    }
    for (let t = 0; t < I.length / 3; t++) {
      for (let c = 0; c < 3; c++) { const v = I[3 * t + c]; corners.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]) }
      tags.push(faceOf[t])
    }
  }
  if (!corners.length) throw new ReadError('This STEP file has no solids or surfaces to mesh.')
  const mesh = weldCorners(corners, tags)
  return { ...mesh, cad: mesh.cad!, cadFaces, bodies: r.meshes.length }
}
