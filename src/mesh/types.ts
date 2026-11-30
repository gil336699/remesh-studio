// A triangle mesh in millimetres, in the file's own axes (Z up, as in Growth Studio). Positions are doubles so
// sub-micron welds and gap checks stay exact; triangles index into them.
export type Mesh = { positions: Float64Array; indices: Uint32Array }

export const vertexCount = (m: Mesh) => m.positions.length / 3
export const faceCount = (m: Mesh) => m.indices.length / 3

// One undirected edge as a single number, smaller index first. n is the point count.
export const edgeKey = (a: number, b: number, n: number) => (a < b ? a * n + b : b * n + a)
