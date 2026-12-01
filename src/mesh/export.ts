// Exports at real size in millimetres, in the file's own axes. The OBJ starts with a comment naming the app, its
// version and the split length, which Growth Studio 0.19.0 reads to open it like a mesh sent from Remesh Studio.
import { faceNormal } from './quality'
import type { Mesh } from './types'

export function exportStl(m: Mesh, name: string): ArrayBuffer {
  const nf = m.indices.length / 3
  const buffer = new ArrayBuffer(84 + nf * 50), view = new DataView(buffer)
  const header = `Remesh Studio ${name}`.slice(0, 80)
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f)
  view.setUint32(80, nf, true)
  const P = m.positions, F = m.indices
  for (let f = 0; f < nf; f++) {
    const o = 84 + f * 50, n = faceNormal(m, f)
    for (let k = 0; k < 3; k++) view.setFloat32(o + k * 4, n[k], true)
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) view.setFloat32(o + 12 + c * 12 + k * 4, P[3 * F[3 * f + c] + k], true)
  }
  return buffer
}

export function exportObj(m: Mesh, info: { version: string; splitLength: number | null; shape?: string | null }): string {
  const P = m.positions, F = m.indices, out: string[] = []
  out.push(`# Remesh Studio ${info.version}${info.splitLength ? `, split length ${info.splitLength.toFixed(2)} mm` : ''}`)
  if (info.shape) out.push(`# triangles ${info.shape}`)
  out.push('# units mm, Z up')
  for (let i = 0; i < P.length; i += 3) out.push(`v ${fmt(P[i])} ${fmt(P[i + 1])} ${fmt(P[i + 2])}`)
  for (let f = 0; f < F.length; f += 3) out.push(`f ${F[f] + 1} ${F[f + 1] + 1} ${F[f + 2] + 1}`)
  return out.join('\n') + '\n'
}

// Enough digits for a micrometre on a metre-wide part, without trailing zeros.
const fmt = (x: number) => (Math.abs(x) < 1e-12 ? '0' : String(+x.toPrecision(10)))

// Growth Studio scales an upload to radius 1 (its bounding sphere about the box centre) and allows a split length
// from 0.05 to 0.25 of that radius (diskProject.ts); its default is 0.145.
// The Triangle size slider's range on a model: from half Growth Studio's smallest split length (but at least 0.5 mm)
// to its largest. Recipes keep to it too: much finer, CAD slivers make the remesh run away.
// The Triangle sizes offered for a model, set by what the browser can hold, not by any one app: from the size that
// makes about a million even triangles (no smaller than 0.05 mm) to half the model's radius. Growth Studio's own range
// is growthRange, shown as a hint only.
export const MOST_TRIANGLES_OFFERED = 1_000_000
export function sizeRange(m: { radius: number; area: number }): [number, number] {
  // An even mesh at size s has about 1.13 × area / ((¾ s)² · √3/4) triangles (see estimate.ts).
  const smallest = Math.sqrt(1.13 * m.area / (MOST_TRIANGLES_OFFERED * 0.5625 * Math.sqrt(3) / 4))
  const lo = Math.max(0.05, roundSize(smallest, 'up'))
  return [lo, Math.max(lo, roundSize(0.5 * m.radius))]
}

// Sizes are kept to 0.1 mm, or 0.01 mm under 1 mm.
export function roundSize(x: number, how: 'near' | 'up' = 'near'): number {
  const step = x < 1 ? 100 : 10, f = how === 'up' ? Math.ceil : Math.round
  return f(x * step - 1e-9) / step
}

export function growthRange(radius: number) {
  return { min: 0.05 * radius, max: 0.25 * radius, standard: 0.145 * radius }
}
