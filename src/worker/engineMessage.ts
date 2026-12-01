// What the mesh worker sends the engine's worker for one remesh. The CAD face numbers go too, which CAD face borders
// and a stretched remesh with them use; 1.0 and 1.1 sent only positions and triangles, so CAD face borders did nothing
// in the app.
import type { RemeshSettings } from '../mesh/remesh'
import type { Mesh } from '../mesh/types'

export type EngineIn = { mesh: Mesh; settings: RemeshSettings; keep: Uint8Array | null }

export const engineMessage = (mesh: Mesh, settings: RemeshSettings, keep: Uint8Array | null): EngineIn =>
  ({ mesh: { positions: mesh.positions, indices: mesh.indices, ...(mesh.cad ? { cad: mesh.cad } : {}) }, settings, keep })
