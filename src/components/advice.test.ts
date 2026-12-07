import { describe, expect, it } from 'vitest'
import { piecesLine, solidLine, wovenAdvice } from './advice'

describe('Woven advice', () => {
  it('suggests a smaller depth only where a wall held the weave back, and warns of pipes close enough to fuse', () => {
    // The sample vase at 5 mm touches at its sharp base edge, in no wall: there a smaller depth made it worse (105 → 359).
    expect(wovenAdvice({ touching: 105, wall: 0 })).not.toMatch(/Weave depth/)
    expect(wovenAdvice({ touching: 105, wall: 0 })).toMatch(/thinner struts or larger cells/)
    expect(wovenAdvice({ touching: 162, wall: 4202 })).toMatch(/smaller Weave depth/)
    expect(wovenAdvice({ touching: 0, closest: 0.21 })).toMatch(/0\.21 mm apart.*fuse/)
    expect(piecesLine({ pieces: [1, 1], floating: 0, touching: 22 }, true)).not.toMatch(/one piece/)
    expect(piecesLine({ pieces: [1, 1], floating: 0 }, true)).toMatch(/one piece each, and both stand on the bed/)
    expect(wovenAdvice({ touching: 0, closest: 0.5 })).toBe('')
  })
})

describe('Solid faces advice (1.12)', () => {
  it('says the plate by its area and how long the fuse took, not by a face count that differs from the Edit tab’s', () => {
    // The sample vase's floor: 72 faces painted on the model, 338 in the remesh the plate came from, 12.6 s to fuse.
    const line = solidLine({ solid: { area: 2810, thickness: 1.2, onBed: true, ms: 12600 } })
    expect(line).toBe(' Solid faces: a 1.2 mm plate of 28.1 cm², fused with the pipes into one shell in 12.6 s and cut flat on the bed.')
    expect(solidLine({ solid: { area: 640, thickness: 3, onBed: false } })).toBe(' Solid faces: a 3.0 mm plate of 6.4 cm², fused with the pipes into one shell.')
    expect(solidLine({})).toBe('')
    // 1.13: built into the pipes' SubD, or fused on with the reason it couldn't be and what builds in.
    expect(solidLine({ solid: { area: 3412, thickness: 2.475, onBed: true, ms: 1300, subd: true } })).toBe(' Solid faces: a 2.5 mm plate of 34.1 cm², built into the pipes’ smooth surface in 1.3 s and cut flat on the bed.')
    expect(solidLine({ solid: { area: 640, thickness: 3, onBed: false, subd: false, why: 'they aren’t flat' } })).toBe(' Solid faces: a 3.0 mm plate of 6.4 cm², fused with the pipes into one shell. It couldn’t be built into the pipes’ smooth surface (they aren’t flat), so it meets them at a crease: flat solid faces with a ring of pipe all round them build in smoothly.')
  })
})
