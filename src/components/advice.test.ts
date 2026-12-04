import { describe, expect, it } from 'vitest'
import { piecesLine, wovenAdvice } from './advice'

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
