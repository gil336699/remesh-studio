import { describe, expect, it } from 'vitest'
import { engineMessage } from './engineMessage'

describe('the message to the engine worker', () => {
  it('carries the CAD face numbers, so CAD face borders work in the app (fails if only positions and triangles go)', () => {
    const mesh = { positions: new Float64Array(9), indices: Uint32Array.from([0, 1, 2]), cad: Int32Array.from([7]) }
    const m = engineMessage(mesh, { size: 1, sharpAngle: 30, keepSharp: true, keepRims: true, cadBorders: true }, null)
    expect(m.mesh.cad).toEqual(Int32Array.from([7]))
    expect(structuredClone(m).mesh.cad).toEqual(Int32Array.from([7]))
  })
})
