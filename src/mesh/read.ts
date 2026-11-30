// Reading STL (binary or ASCII) and OBJ into a Mesh. Both formats repeat corners, so exactly equal corners are welded
// into one point, and faces that lose a corner or repeat another face are dropped. Neither format has units, so the
// numbers are read as millimetres, as Growth Studio does.
import type { Mesh } from './types'

export class ReadError extends Error {}

// A file larger than this is refused before parsing: about 4 million triangles of binary STL.
export const MAX_FILE_BYTES = 200_000_000

export function readMeshFile(buffer: ArrayBuffer, name: string): Mesh {
  if (buffer.byteLength > MAX_FILE_BYTES) throw new ReadError(`This file is ${Math.round(buffer.byteLength / 1e6)} MB. Remesh Studio opens files up to ${MAX_FILE_BYTES / 1e6} MB.`)
  const lower = name.toLowerCase()
  if (lower.endsWith('.obj')) return readObj(new TextDecoder().decode(buffer))
  if (lower.endsWith('.stl')) return readStl(buffer)
  throw new ReadError('Open an STL, OBJ or STEP file.')
}

export function readStl(buffer: ArrayBuffer): Mesh {
  const view = new DataView(buffer)
  const count = buffer.byteLength >= 84 ? view.getUint32(80, true) : -1
  const corners: number[] = []
  if (count >= 0 && 84 + count * 50 === buffer.byteLength) {
    for (let i = 0; i < count; i++) {
      const o = 84 + i * 50 + 12
      for (let k = 0; k < 9; k++) corners.push(view.getFloat32(o + k * 4, true))
    }
  } else {
    const text = new TextDecoder().decode(buffer)
    if (!/^\s*solid/i.test(text) && !/facet/i.test(text)) throw new ReadError('This file is not an STL Remesh Studio can read.')
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) corners.push(+m[1], +m[2], +m[3])
    corners.length -= corners.length % 9
  }
  return weldCorners(corners)
}

export function readObj(text: string): Mesh {
  const points: number[] = [], faces: number[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    // Points and faces; a tab may separate the fields as well as a space.
    if (/^v\s/.test(line)) {
      const p = line.split(/\s+/)
      points.push(+p[1], +p[2], +p[3])
    } else if (/^f\s/.test(line)) {
      const ids = line.split(/\s+/).slice(1).map(t => {
        const i = parseInt(t.split('/')[0], 10)
        return i < 0 ? points.length / 3 + i : i - 1
      })
      // Polygons become fans of triangles.
      for (let k = 1; k + 1 < ids.length; k++) faces.push(ids[0], ids[k], ids[k + 1])
    }
  }
  const n = points.length / 3
  if (!faces.length || faces.some(i => !(i >= 0 && i < n))) throw new ReadError('This OBJ has no faces Remesh Studio can read.')
  const corners: number[] = []
  for (const i of faces) corners.push(points[3 * i], points[3 * i + 1], points[3 * i + 2])
  return weldCorners(corners)
}

// Equal corners become one point; faces with a repeated corner, or the same three points as another face, go.
// tags, if given, has one number per triangle (a STEP file's CAD faces); it follows the triangles that stay.
export function weldCorners(corners: ArrayLike<number>, tags?: ArrayLike<number>): Mesh {
  if (!corners.length) throw new ReadError('No triangles were found in this file.')
  for (let i = 0; i < corners.length; i++) if (!Number.isFinite(corners[i])) throw new ReadError('This file has points with invalid coordinates.')
  const ids = new Map<string, number>(), P: number[] = [], F: number[] = [], T: number[] = []
  const seen = new Set<string>()
  const id = (o: number) => {
    const key = `${corners[o]},${corners[o + 1]},${corners[o + 2]}`
    let v = ids.get(key)
    if (v === undefined) { v = P.length / 3; P.push(corners[o], corners[o + 1], corners[o + 2]); ids.set(key, v) }
    return v
  }
  for (let o = 0; o + 8 < corners.length; o += 9) {
    const a = id(o), b = id(o + 3), c = id(o + 6)
    if (a === b || b === c || a === c) continue
    const key = [a, b, c].sort((x, y) => x - y).join(':')
    if (seen.has(key)) continue
    seen.add(key)
    F.push(a, b, c)
    if (tags) T.push(tags[o / 9])
  }
  if (!F.length) throw new ReadError('No triangles with area were found in this file.')
  const mesh: Mesh = { positions: Float64Array.from(P), indices: Uint32Array.from(F) }
  if (tags) mesh.cad = Int32Array.from(T)
  return mesh
}
