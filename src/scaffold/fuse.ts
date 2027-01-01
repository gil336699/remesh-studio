// Solid faces' plate and the pipes fused into one closed shell (1.12), by Manifold (Apache-2.0,
// github.com/elalish/manifold), loaded only in the worker that builds the scaffold. See scaffold/solid.
import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d'
import { NOT_LOADED } from '../lib/load'
import type { Piece } from './solid'
import type { TubePart } from './tubes'

let wasm: Promise<ManifoldToplevel> | null = null

// A mesh's pieces, by the points their triangles share, each with its own points.
function piecesOf(p: { positions: Float32Array; indices: Uint32Array }): { positions: Float32Array; indices: Uint32Array }[] {
  const n = p.positions.length / 3, up = Int32Array.from({ length: n }, (_, i) => i)
  const find = (a: number): number => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a] } return a }
  for (let t = 0; t < p.indices.length; t += 3) { const a = find(p.indices[t]); up[find(p.indices[t + 1])] = a; up[find(p.indices[t + 2])] = a }
  const of = new Map<number, number[]>()
  for (let t = 0; t < p.indices.length; t += 3) { const r = find(p.indices[t]), l = of.get(r); if (l) l.push(t); else of.set(r, [t]) }
  if (of.size < 2) return [p]
  return [...of.values()].map(tris => {
    const id = new Map<number, number>(), P: number[] = [], T: number[] = []
    for (const t of tris) for (let c = 0; c < 3; c++) {
      const v = p.indices[t + c]
      let w = id.get(v)
      if (w === undefined) { w = P.length / 3; id.set(v, w); P.push(p.positions[3 * v], p.positions[3 * v + 1], p.positions[3 * v + 2]) }
      T.push(w)
    }
    return { positions: Float32Array.from(P), indices: Uint32Array.from(T) }
  })
}
const load = () => (wasm ??= Module().then(m => { m.setup(); return m }, () => { wasm = null; throw new Error(NOT_LOADED) }))

/** The pipes and the plate as one closed shell: Manifold's union, cut flat at the bed (when the plate lies on it), and
 * without crumbs smaller than `crumb` mm³. MultiPipe's surface crosses itself a little at some joints (where a cup's
 * wall struts meet its bed ring, the pipe there holds 1.59 mm³ in a 1.31 mm³ slab), which Manifold doesn't expect:
 * where the plate's top meets such a fold (a plate as thick as the struts, level with the ring's top) the union leaves
 * crumbs of 0.002 to 0.04 mm³ (8 on a cup's floor). A strut radius cubed is far less than any real piece (3 mm of a
 * 2.8 mm strut holds 18 mm³). */
export async function fuseScaffold(parts: TubePart[], plate: Piece[], bed: number | null, crumb: number): Promise<{ part: TubePart; pieces: number; floating: number; crumbs: number; ms: number }> {
  const t0 = performance.now(), m = await load()
  // Each stage is freed as soon as the next is made. Kept to the end, the inputs, union, cut and pieces of a large
  // scaffold (Woven on Vpenholder_2 as opened, 4.4 million triangles) were five copies at once, past the 4 GB Manifold
  // can hold, and it failed with "memory access out of bounds"; freed as they go, it fuses in about 20 s.
  const live = new Set<Manifold>()
  const keep = <T extends Manifold>(x: T) => { live.add(x); return x }
  const free = (...xs: Manifold[]) => { for (const x of xs) { x.delete(); live.delete(x) } }
  const solid = (p: { positions: Float32Array; indices: Uint32Array }) => {
    const mesh = new m.Mesh({ numProp: 3, vertProperties: p.positions, triVerts: p.indices })
    mesh.merge()
    return keep(new m.Manifold(mesh))
  }
  try {
    // Each net's separate pieces united as solids of their own: a short pipe of its own over a plate built into the
    // SubD (1.13; on a cup's ring-shaped floor) is one with it only so. One solid with two pieces stays two.
    const all = [...parts.flatMap(piecesOf).map(solid), ...plate.map(solid)]
    const bad = all.find(s => s.status() !== 'NoError')
    if (bad) throw new Error(`The pipes or the plate aren't a closed solid (${bad.status()}), so they can't be fused.`)
    let fused = keep(m.Manifold.union(all))
    free(...all)
    if (bed !== null) { const cut = keep(fused.trimByPlane([0, 0, 1], bed)); free(fused); fused = cut }
    const pieces = fused.decompose().map(keep)
    free(fused)
    const kept = pieces.filter(p => p.volume() > crumb)
    // Pieces whose lowest point is over half a millimetre above the lowest of all don't reach the bed (as piecesOf counts).
    const lows = kept.map(p => p.boundingBox().min[2]), low = Math.min(...lows), floating = lows.filter(z => z > low + 0.5).length
    const whole = keep(m.Manifold.compose(kept))
    free(...pieces)
    const mesh = whole.getMesh()
    free(whole)
    const positions = new Float32Array(mesh.numVert * 3)
    for (let v = 0; v < mesh.numVert; v++) for (let k = 0; k < 3; k++) positions[3 * v + k] = mesh.vertProperties[v * mesh.numProp + k]
    return { part: { name: 'Scaffold', positions, indices: Uint32Array.from(mesh.triVerts) }, pieces: kept.length, floating, crumbs: pieces.length - kept.length, ms: performance.now() - t0 }
  } catch (e) {
    // A WebAssembly fault leaves Manifold unusable, so the next fuse loads it again.
    if (e instanceof WebAssembly.RuntimeError) {
      wasm = null
      const tris = parts.reduce((n, p) => n + p.indices.length / 3, 0)
      throw new Error(`Joining the solid faces’ plate and ${tris.toLocaleString('en-US')} triangles of pipes into one shell ran out of memory in the browser. Larger cells or fewer pipes make it smaller.`)
    }
    throw e
  } finally {
    // Manifold's objects live in its own memory, which only delete() frees.
    if (wasm) for (const s of live) s.delete()
  }
}
