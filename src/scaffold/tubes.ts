// Pipes round a scaffold's curves, with MultiPipe's sizes: a radius at the nodes (three segments or more meet), another
// along the struts between them and another at open ends, eased from each end's size to the strut's within twice the
// larger of the two, as Vessel Studio 3D's Node and strut sizes are. Each system is built as its own SubD net
// (scaffold/subd), as Rhino's MultiPipe builds one: an all-quad net round the curves, smoothed by Catmull–Clark into a
// closed mesh for STL and OBJ, or written as NURBS solids for STEP (scaffold/step). No voxel tubes.
// MultiPipe itself is Vessel Studio 3D's, used straight from its repository (vendor/vessel-studio-3d, a git submodule),
// so Remesh Studio's pipes follow every update to it: `git submodule update --remote vendor/vessel-studio-3d`.
import { pipeNet, RHINO_PIPE, skinNet, type PipeOptions, type QuadNet } from '../../vendor/vessel-studio-3d/src/lib/subd'
import { stepFile, type StepStats } from '../../vendor/vessel-studio-3d/src/lib/step'
import type { Net } from './nets'

export type PipeSizes = { node: number; strut: number; end: number }
export type TubePart = { name: string; positions: Float32Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> }
// Forks: Rhino: the whole net built as Rhino's MultiPipe (the Grasshopper component) builds it, with its own settings,
// each point's size its own radius (Node, Strut and End size) and the curves as they are, not splined: cell walls and
// struts stay straight. Round caps at open ends.
export const PIPE: PipeOptions = { cap: 'round', forks: 'rhino', rhino: { ...RHINO_PIPE, sizes: 'veins', curves: 'grown' } }
// Smooth meshes stay under this many triangles: each subdivision makes four quads of one, and a quad is two triangles.
export const MOST_TRIANGLES = 6_000_000
export const PART_NAMES = ['Triangles', 'Cells']

/** Each point's radius, mm. */
export function netRadii(net: Net, s: PipeSizes): Float64Array {
  const n = net.x.length
  const next: number[][] = Array.from({ length: n }, () => [])
  for (let e = 0; e < net.edges.length; e += 2) { const a = net.edges[e], b = net.edges[e + 1]; if (a !== b) { next[a].push(b); next[b].push(a) } }
  const r = new Float64Array(n).fill(s.strut)
  const anchor = (v: number) => next[v].length !== 2
  for (let v = 0; v < n; v++) if (next[v].length >= 3) r[v] = s.node; else if (next[v].length === 1) r[v] = s.end
  const dist = (a: number, b: number) => Math.hypot(net.x[a] - net.x[b], net.y[a] - net.y[b], net.z[a] - net.z[b])
  const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }
  const seen = new Set<number>()
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a)
  for (let a = 0; a < n; a++) {
    if (!anchor(a)) continue
    for (const first of next[a]) {
      if (seen.has(key(a, first))) continue
      const run = [a], at = [0]
      for (let p = a, q = first; ;) {
        seen.add(key(p, q)); run.push(q); at.push(at[at.length - 1] + dist(p, q))
        if (anchor(q)) break
        const o = next[q][0] === p ? next[q][1] : next[q][0]
        if (seen.has(key(q, o))) break
        p = q; q = o
      }
      const L = at[at.length - 1], ra = r[a], rb = r[run[run.length - 1]]
      const ta = 2 * Math.max(ra, s.strut), tb = 2 * Math.max(rb, s.strut)
      for (let i = 1; i + 1 < run.length; i++) r[run[i]] = s.strut + (ra - s.strut) * (1 - ease(at[i] / ta)) + (rb - s.strut) * (1 - ease((L - at[i]) / tb))
    }
  }
  return r
}

/** The pipes' SubD nets, one for each system, named as PART_NAMES. */
export function pipeNets(net: Net, s: PipeSizes, options: PipeOptions = PIPE): { name: string; net: QuadNet }[] {
  const r = netRadii(net, s)
  const lists: number[][] = [[], []]
  for (let e = 0; e < net.edges.length; e += 2) {
    const a = net.edges[e], b = net.edges[e + 1]
    lists[net.sys[a] ? 1 : 0].push(net.x[a], net.y[a], net.z[a], net.x[b], net.y[b], net.z[b], r[a], r[b])
  }
  const single = !lists[1].length || !lists[0].length
  return lists.flatMap((l, t) => (l.length ? [{ name: single ? 'Scaffold' : PART_NAMES[t], net: pipeNet(Float64Array.from(l), undefined, options).net }] : []))
}

/** The smooth surface of each net, subdivided `levels` times, or fewer if that would pass `most` triangles. */
export function tubeMeshes(nets: { name: string; net: QuadNet }[], levels: number, most = MOST_TRIANGLES): { parts: TubePart[]; levels: number } {
  const quads = nets.reduce((n, p) => n + p.net.quads.length / 4, 0)
  let used = levels
  while (used > 1 && quads * 4 ** used * 2 > most) used--
  return { parts: nets.map(p => { const m = skinNet(p.net, used); return { name: p.name, positions: m.positions, indices: m.indices } }), levels: used }
}

/** The pipes as a STEP file: each net's quads as bicubic NURBS faces, each closed piece a solid. */
export function tubeStep(nets: { name: string; net: QuadNet }[], product: string): { chunks: string[]; length: number; stats: StepStats } {
  return stepFile(nets.map(p => ({ name: p.name, ...p.net })), product)
}
