// The engine's speed-ups (1.14.1) must not change a single bit of a remesh. These fingerprints come from the engine
// before them (1.14.0's); the shapes are in bitShapes.ts, with why each is there. Checked with 14 engines broken on
// purpose (the search's guard for ties left out, part of its tree skipped, a needle's plane trusted, the thin-wall
// check skipped, edges near a change not visited again and so on): 13 fail here. The last, the guard's second rule for
// needles left out, gave the same result on every shape tried; the rule stays, as nothing proves it isn't needed.
//
// If a change is meant to alter remeshes (a new pmp, another number of passes), take new fingerprints: the test prints them.
import { describe, expect, it } from 'vitest'
import { bitCases, bitsOf } from './bitShapes'
import { remesh } from './remesh'
import { readStep } from './stepFixtures'

const BEFORE: Record<string, string> = {
  'a ball': '1940 28c6003c',
  'a ball, graded': '1800 aa67139a',
  'a ball, stretched': '952 2b0381ee',
  'a ball, its lower part kept': '1268 1c383dbd',
  'a box': '1428 10f906fd',
  'a box, sharp edges off': '1294 18681555',
  'a box on a grid, every face tied': '1454 18b3e9f0',
  'an open CAD box': '1406 f4e1069b',
  'a bowl with a jagged rim': '1108 a4add2cd',
  'a bowl, rim free': '1104 ffcda12d',
  'a bowl, rim still': '1108 641a31a9',
  'a thin wall': '1694 358366ae',
  'a thin wall, without its guard': '1694 9303ac4d',
  'a thin wall, graded': '1836 e46ab5cb',
  'a STEP prism': '1626 a9b97b21',
  'a STEP prism, its foot kept': '442 a0ac1aa9',
  'a STEP prism, CAD borders': '1634 d8eeb8a5',
  'a STEP penholder': '1492 a3d86fd2',
  'a STEP penholder, stretched': '508 7112af22',
  'ties, 206': '504 1f0240d3',
  'ties, 328': '142 7022f648',
  'ties, 402': '244 552b9c53',
  'ties, 942': '148 e5ecf156',
  'ties, 1006': '520 edf69020',
  'ties, 1423': '468 1fe032e6',
  'far sides, 81': '655 c9494912',
  'facing, 7': '189 29b9e266',
  'facing, 104': '189 fc9ee8d7',
  'facing, 118': '1826 efcc04b8',
  'facing, 242': '312 828dc85f',
  'facing, 265': '57 45daaadd',
  'needles, 70': '256 d6442820',
  'needles, 110': '728 cbf84e32',
  'needles, 168': '342 49a63d0a',
  'needles, 217': '269 3aa177cf',
  'flatter needles, 22': '552 46cff23f',
  'flatter needles, 27': '393 51b060ef',
  'flatter needles, 63': '271 b5e456fe',
  'flatter needles, 99': '646 3d53aef1',
}

describe('the same bits as before the speed-ups (1.14.1)', async () => {
  const cases = await bitCases(readStep)

  it('has a fingerprint for every case', () => {
    expect(cases.map(c => c[0]).sort()).toEqual(Object.keys(BEFORE).sort())
  })

  it.each(cases)('%s', async (name, c) => {
    expect(bitsOf(await remesh(c.mesh, c.settings, c.keep))).toBe(BEFORE[name])
  })

  it('gives the same bits run again, last to first: nothing is carried from one remesh to the next', async () => {
    for (const [name, c] of [...cases].reverse()) expect(`${name}: ${bitsOf(await remesh(c.mesh, c.settings, c.keep))}`).toBe(`${name}: ${BEFORE[name]}`)
  })
})
