// Types for the Emscripten module built by engine/build.sh.
export type RemeshModule = {
  HEAPF64: Float64Array; HEAPU32: Uint32Array; HEAP32: Int32Array; HEAPU8: Uint8Array
  _malloc(bytes: number): number
  _free(ptr: number): void
  _rs_remesh(pos: number, nv: number, idx: number, nf: number, lock: number, sharpDeg: number, aim: number, iterations: number, guard: number, maxVertices: number, cad: number): number
  _rs_graded(minAim: number, maxAim: number, error: number, factor: number): void
  _rs_features(pairs: number, n: number): void
  _rs_rims(slide: number): void
  _rs_vertex_count(): number
  _rs_face_count(): number
  _rs_positions(): number
  _rs_indices(): number
  _rs_sources(): number
  _rs_feature_count(): number
  _rs_result_feature_count(): number
  _rs_result_features(): number
  _rs_border_count(): number
  _rs_error(): number
  UTF8ToString(ptr: number): string
  onProgress?: (pass: number, passes: number, points: number) => void
}
declare const createRemeshEngine: (options?: Record<string, unknown>) => Promise<RemeshModule>
export default createRemeshEngine
