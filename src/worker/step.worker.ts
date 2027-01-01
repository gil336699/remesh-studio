// The STEP reader's worker, started only when a STEP file is opened and ended once it has read it, so OpenCascade's
// memory goes with it. It loads occt-import-js (LGPL-2.1) unmodified from the site's vendor folder at run time.
import { fnv } from '../mesh/hash'
import { STEP_PARAMS, stepToMesh, type OcctResult } from '../mesh/step'
import { NOT_LOADED } from '../lib/load'
import type { StepRead } from './messages'

type Occt = { ReadStepFile(bytes: Uint8Array, params: typeof STEP_PARAMS): OcctResult }
type In = { name: string; buffer: ArrayBuffer; vendor: string }
type Out = { ok: true; read: StepRead } | { ok: false; message: string }

let occt: Promise<Occt> | null = null
async function load(vendor: string): Promise<Occt> {
  // occt-import-js is a classic script that defines occtimportjs; it is run here as written and its factory taken.
  try {
    const answer = await fetch(vendor + 'occt-import-js.js')
    if (!answer.ok) throw new Error(NOT_LOADED)
    const factory = new Function(`${await answer.text()}\nreturn occtimportjs;`)() as (o: object) => Promise<Occt>
    return await factory({ locateFile: (path: string) => vendor + path })
  } catch { throw new Error(NOT_LOADED) }
}

self.onmessage = async (event: MessageEvent<In>) => {
  const { name, buffer, vendor } = event.data
  const post = (m: Out, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t)
  try {
    occt ??= load(vendor)
    const reader = await occt
    const bytes = new Uint8Array(buffer)
    const t0 = performance.now()
    const mesh = stepToMesh(reader.ReadStepFile(bytes, STEP_PARAMS))
    const ms = performance.now() - t0
    const read: StepRead = {
      mesh: { positions: mesh.positions, indices: mesh.indices, cad: mesh.cad }, cadFaces: mesh.cadFaces, bodies: mesh.bodies, ms,
      source: { name, kind: 'step', bytes: buffer.byteLength, hash: fnv(bytes), units: 'mm' },
    }
    post({ ok: true, read }, [mesh.positions.buffer, mesh.indices.buffer, mesh.cad.buffer])
  } catch (e) {
    post({ ok: false, message: e instanceof Error ? e.message : String(e) })
  }
}
