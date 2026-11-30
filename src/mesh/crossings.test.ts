import { describe, expect, it } from 'vitest'
import { selfCrossings } from './quality'

const mesh = (pts: number[], tris: number[]) => ({ positions: Float64Array.from(pts), indices: Uint32Array.from(tris) })

describe('self crossings', () => {
  it('finds two triangles that pass through each other', () => {
    // One flat in z = 0, one standing through its middle.
    const m = mesh([-1, -1, 0, 1, -1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0.2, 0.5, 0], [0, 1, 2, 3, 4, 5])
    expect(selfCrossings(m)).toEqual([0, 1])
  })

  it('doesn’t count a triangle that only touches another’s border, as at a CAD T-junction (fails if touching counts)', () => {
    // The second triangle's corner rests on the first one's edge.
    const m = mesh([0, 0, 0, 2, 0, 0, 1, 1, 0, 1, 0, 0, 1, -1, 1, 1, -1, -1], [0, 1, 2, 3, 4, 5])
    expect(selfCrossings(m)).toEqual([])
  })

  it('doesn’t count neighbours that share a point', () => {
    const m = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 2, 0, 1, 3])
    expect(selfCrossings(m)).toEqual([])
  })
})
