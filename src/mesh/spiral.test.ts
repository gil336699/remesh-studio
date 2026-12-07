import { describe, expect, it } from 'vitest'
import { climbFaces } from '../components/climb'
import { ALIGNED_SHARE, alignedRemesh, RULE_MARGIN, ruleNeed, spiralClimb, spiralLattice, spiralMost, spiralReach, spiralReachFrom, spiralStretchFor } from './aligned'
import { meshHash } from './hash'
import { parseRecipe, stepName } from './recipe'
import type { RemeshSettings } from './remesh'
import { cadCup } from './samples'
import { readStep, readStepRaw } from './stepFixtures'
import { buildScaffold, SCAFFOLD_DEFAULTS } from '../scaffold/build'
import { Session } from '../worker/session'

// Spiral rows (1.11): Aligned rows whose cells lean a set angle from upright, so they stack in lines winding round the
// model while the rows stay level.
const D = Math.PI / 180
const RULE45 = { angle: 45, span: 7.5 }
const SCAFFOLD3: RemeshSettings = { size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 }, aligned: true }
const cup = () => cadCup({ radius: 55, height: 120, segments: 96 })

// The leaning lattice, worked out apart from aligned.ts (as the plan's spiral.mjs did): the metric squeezes the lean's
// direction e = (sin β, cos β), round and up, by 1/K; the lattice is equilateral in it with a level edge. Its level step
// is L (in aims), the next row's points sit d round and H up.
function reference(K: number, lean: number) {
  const e = [Math.sin(lean * D), Math.cos(lean * D)], t = 1 - 1 / K
  const S = (v: number[]) => { const d = v[0] * e[0] + v[1] * e[1]; return [v[0] - t * d * e[0], v[1] - t * d * e[1]] }
  const Si = (v: number[]) => { const d = v[0] * e[0] + v[1] * e[1]; return [v[0] + (K - 1) * d * e[0], v[1] + (K - 1) * d * e[1]] }
  const hp = S([1, 0]), L = 1 / Math.hypot(hp[0], hp[1]), h = [hp[0] * L, hp[1] * L]
  const v = Si([h[0] * 0.5 - h[1] * (Math.sqrt(3) / 2), h[0] * (Math.sqrt(3) / 2) + h[1] * 0.5])
  return { L, d: v[0], H: v[1], S }
}

// A cup's upright wall, remeshed in spiral rows: its rings' spacing round and step up, the shift from one ring to the
// next as a share of the spacing, and the commonest rising edges, round and up, in aims.
function wallLattice(k: number, lean: number) {
  const s: RemeshSettings = { ...SCAFFOLD3, size: 6, stretch: { axis: 'z', angle: 0, ratio: k }, spiral: lean }
  const m = alignedRemesh(cup(), s).mesh, P = m.positions, F = m.indices, a = 6 * ALIGNED_SHARE
  const pts: { t: number; z: number }[] = []
  for (let i = 0; i < P.length; i += 3) if (Math.hypot(P[i], P[i + 1]) > 54 && P[i + 2] > 2 && P[i + 2] < 118) pts.push({ t: Math.atan2(P[i + 1], P[i]), z: P[i + 2] })
  const all = pts.map(p => p.z).sort((x, y) => x - y), zs: number[] = []
  for (let i = 0; i < all.length; i++) if (!i || all[i] - all[i - 1] > 0.05) zs.push(all[i])
  const rings = zs.map(z => pts.filter(p => p.z >= z - 1e-9 && p.z < z + 0.05).map(p => p.t).sort((x, y) => x - y))
  const mid = Math.floor(rings.length / 2), n = rings[mid].length
  let shift = (rings[mid + 1][0] - rings[mid][0]) / ((2 * Math.PI) / n)
  shift -= Math.floor(shift)
  const counts = new Map<string, { n: number; ds: number; dz: number }>()
  for (let f = 0; f < F.length; f += 3) for (let e = 0; e < 3; e++) {
    const u = F[f + e], w = F[f + ((e + 1) % 3)]
    if (Math.hypot(P[3 * u], P[3 * u + 1]) < 54 || Math.hypot(P[3 * w], P[3 * w + 1]) < 54 || Math.min(P[3 * u + 2], P[3 * w + 2]) < 20 || Math.max(P[3 * u + 2], P[3 * w + 2]) > 100) continue
    const [lo, hi] = P[3 * u + 2] <= P[3 * w + 2] ? [u, w] : [w, u], dz = (P[3 * hi + 2] - P[3 * lo + 2]) / a
    if (dz < 0.1) continue
    let dt = Math.atan2(P[3 * hi + 1], P[3 * hi]) - Math.atan2(P[3 * lo + 1], P[3 * lo])
    dt = ((dt + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    const ds = (dt * 55) / a, key = `${ds.toFixed(2)},${dz.toFixed(2)}`, c = counts.get(key) ?? { n: 0, ds, dz }
    c.n++; counts.set(key, c)
  }
  const rising = [...counts.values()].sort((x, y) => y.n - x.n).slice(0, 2).map(c => c.ds).sort((x, y) => x - y)
  return { spacing: (2 * Math.PI * 55) / n / a, row: (zs[mid + 1] - zs[mid]) / a, shift, rising, rings: rings.length }
}

describe('Spiral rows (1.11)', () => {
  it('with a lean of 0, or none, lays rows bit for bit as 1.10 did', async () => {
    // Fingerprints of 1.10's meshes (45e2ed9's aligned.ts, local/spiral/golden.ts): a cup at scaffold-3's settings, and
    // under the A1 mini's rule, and Gil's Vpenholder_2 under it. Each processor's own: V8's sines and cosines can differ
    // in the last bit between arm64 (Apple silicon) and x64 (CI's Linux), so even the cup's points do. 1.10 and 1.11 were
    // fingerprinted on both, each as above (1.12's local/hashall.ts).
    const golden: Record<string, string[]> = { arm64: ['1c7ee847', '5419b961', '06e51b94'], x64: ['cfa213a5', '3e02c697', '8ee7aa63'] }
    const v2 = await readStep('Vpenholder_2')
    const cases: [ReturnType<typeof cup>, RemeshSettings][] = [[cup(), SCAFFOLD3], [cup(), { ...SCAFFOLD3, rule: RULE45 }], [v2, { ...SCAFFOLD3, rule: RULE45 }]]
    cases.forEach(([m, s], i) => {
      const none = meshHash(alignedRemesh(m, s).mesh)
      if (golden[process.arch]) expect(none).toBe(golden[process.arch][i])
      expect(meshHash(alignedRemesh(m, { ...s, spiral: 0 }).mesh)).toBe(none)
    })
  })

  it('works out the leaning lattice as an equilateral one in the leaning metric, with a level edge', () => {
    for (const K of [1.5, 2.5, 4, 6.5]) for (const lean of [-30, -10, 5, 20, 45]) {
      const g = spiralLattice(K, lean), r = reference(K, lean)
      expect(g.L).toBeCloseTo(r.L, 12)
      expect(g.shift * g.L).toBeCloseTo(r.d, 12)
      expect(g.H).toBeCloseTo(r.H, 12)
      // Its three edges, level h and rising v and v − h, are all one aim long in the metric.
      for (const [x, y] of [[g.L, 0], [g.shift * g.L, g.H], [(g.shift - 1) * g.L, g.H]]) expect(Math.hypot(...r.S([x, y]))).toBeCloseTo(1, 12)
    }
    // No lean: bricks, each row shifted half a spacing and K·√3/2 up.
    expect(spiralLattice(2.5, 0)).toEqual({ L: 1, shift: 0.5, H: (2.5 * Math.sqrt(3)) / 2 })
  })

  it('lays a cup’s wall as that lattice: each ring shifted round as it says, and its own edges, not the other diagonal', () => {
    // A positive lean rises counterclockwise seen from above: each ring's points sit further round, by the lattice's
    // shift (more than a whole spacing at 2.5× and 20°: 1.085). The zip takes that whole spacing back, so the rising
    // edges are the lattice's v and v − h; zipping by angle alone gave the other diagonal of each cell.
    for (const [k, lean] of [[2.5, 20], [2.5, -20], [4, 30], [1.5, 10]]) {
      const g = spiralLattice(k, lean), w = wallLattice(k, lean)
      expect(w.shift).toBeCloseTo(g.shift - Math.floor(g.shift), 2)
      // Round, as a share of the spacing the count rule gives (within 0.85–1 of the lattice's): the shift and the shift
      // less one spacing.
      const sp = w.spacing
      expect(w.rising[0] / sp).toBeCloseTo(g.shift - 1, 1)
      expect(w.rising[1] / sp).toBeCloseTo(g.shift, 1)
      expect(sp / g.L).toBeGreaterThan(0.75)
      expect(sp / g.L).toBeLessThanOrEqual(1 + 1e-9)
      // Up, the lattice's H, fitted to the cup's height in whole rows.
      expect(Math.abs(w.row / g.H - 1)).toBeLessThan(0.06)
    }
  })

  it('needs more stretch for leaning cells, found from the lattice’s own walls, capped where joints grow too narrow', () => {
    // No lean in the limit: the closed form 1.10 uses, up to STEEPEST_WALL (the cap is the same, walls 30° apart).
    for (const deg of [90, 70, 50]) {
      const c = Math.sin(deg * D), s = Math.cos(deg * D)
      const near = ruleNeed(s, c, 1.5, RULE45, 1e-7), flat = ruleNeed(s, c, 1.5, RULE45)
      expect(near.reach).toBe(flat.reach)
      expect(near.need).toBeCloseTo(flat.need, 4)
    }
    expect(spiralMost(1e-7)).toBeCloseTo(Math.tan(75 * D) / Math.tan(30 * D), 4)
    // At 20°, an upright wall needs 2.81× for 45°, not 1.73×: the flatter upper wall climbs at 45° there, and short of it
    // at 1 % less.
    const K = spiralStretchFor(1, 20, 45, Infinity)!
    expect(K).toBeCloseTo(2.81, 2)
    expect(spiralClimb(K, 20, 1)).toBeCloseTo(45, 6)
    expect(spiralClimb(K * 0.99, 20, 1)).toBeLessThan(45)
    // The rule's need is the stretch for the angle plus its margin, over what the squeeze gives (k = 1.5 upright).
    const need = ruleNeed(0, 1, 1.5, RULE45, 20)
    expect(need.reach).toBe(true)
    expect(need.need).toBeCloseTo(spiralStretchFor(1, 20, 45 + RULE_MARGIN, Infinity)! / 1.5, 9)
    // Walls stretched without end run along the lean, so faces flatter than asin(sin 45° / cos 20°) = 48.8° from level
    // can't reach 45° at any stretch; within the joints' cap they reach it from a little steeper.
    expect(spiralReach(45, 20)).toBeCloseTo(Math.asin(Math.sin(45 * D) / Math.cos(20 * D)) / D, 9)
    expect(spiralStretchFor(Math.sin(48.5 * D), 20, 45, Infinity)).toBeNull()
    expect(spiralReachFrom(45, 20)).toBeGreaterThan(spiralReach(45, 20))
    expect(spiralReachFrom(45, 20)).toBeLessThan(60)
    // Past 45° of lean nothing reaches 45°.
    expect(spiralReach(45, 46)).toBe(90)
  })

  it('shows faces too flat for the lean red in the Overhang view, and upright ones as the rule lays them', () => {
    // One triangle facing out, leaning lean° from level.
    const face = (deg: number) => {
      const l = deg * D
      return { P: new Float64Array([0, 0, 10, 10, 0, 10, 0, -Math.cos(l) * 10, 10 + Math.sin(l) * 10]), F: new Uint32Array([0, 1, 2]) }
    }
    const stretch = { axis: 'z' as const, angle: 0, ratio: 1.5 }
    const view = (deg: number, spiral: number) => { const f = face(deg); return climbFaces(f.P, f.F, { angle: 45, stretch, aligned: true, rule: RULE45, spiral }) }
    // 48° from level: steeper than 45°, so without a lean it is amber or green; at a 20° lean no stretch is enough.
    expect(view(48, 0).kind[0]).not.toBe(3)
    expect(view(48, 20).kind[0]).toBe(3)
    expect(view(48, 20).need[0]).toBe(Infinity)
    // An upright wall at 20°: it needs 2.81×, and the rule's rows give what 46° needs.
    const up = view(90, 20)
    expect(up.kind[0]).toBe(1)
    expect(up.need[0]).toBeCloseTo(2.81, 2)
    expect(up.have[0]).toBeCloseTo(spiralStretchFor(1, 20, 46, Infinity)!, 4)
  })

  // The remesh in spiral rows under the rule, the Cells scaffold checked only (the cells are the triangles' exact dual).
  const laid = async (raw: Parameters<Session['open']>[0], spiral: number, size = 17.5, pipe = 1.5) => {
    const s = new Session()
    s.open(raw, { name: 'm', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const r = await s.remesh({ ...SCAFFOLD3, size, rule: RULE45, spiral })
    const b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: pipe, strut: pipe, end: pipe } }, r.out.mesh, s.model!, 60)
    return { rule: b.stats.steep!.rule!, flagged: r.check.flagged.length, pieces: b.stats.pieces }
  }

  it('keeps the rule at a 20° lean: on a cup and Gil’s Vpenholder_2, at its size and at 120 mm, every wall climbs or bridges', async () => {
    // Where the wall needs closer points than the floor's spacing at the bed edge, the corner ring takes the wall's
    // count: before, the walls across it climbed too much to bridge (13 struts on Vpenholder_2, 18 at 120 mm, where the
    // count stepped from 31 to 48 across the bed edge).
    const v2 = await readStepRaw('Vpenholder_2')
    for (const raw of [cup(), v2, { ...v2, positions: v2.positions.map(x => x * 1.6) }]) {
      const r = await laid(raw, 20)
      expect(r.rule).toMatchObject({ flat: 0, flatEdge: 0, unheld: 0 })
      expect(r.flagged).toBe(0)
      expect(r.pieces).toEqual([1])
    }
  })

  it('gives a floor’s last row the corner’s count, so walls across a widening corner bridge', async () => {
    // A 6 mm cone widening at 57° off its floor, at a 10° lean: before, where the line from the floor's last row to the
    // wall's first climbed already, the floor's row kept its own count, and the zip ran the walls across the corner round
    // the wall: 69 struts too flat and 77 unheld. Now the floor's row takes the corner's count.
    const lean = 33 * D, cone = cadCup({ radius: 60, height: 50, segments: 192, taper: 50 * Math.tan(lean) })
    const r = (await laid(cone, 10, 6)).rule
    expect(r.flat + r.flatEdge).toBe(0)
    expect(r.unheld).toBe(0)
    expect(r.bridge).toBeGreaterThan(300)
  })

  it('is kept in recipes; a lean of 0 isn’t stored, and older recipes lay level rows', () => {
    const step = (settings: Record<string, unknown>) => parseRecipe(JSON.stringify({ schema: 'remesh-studio.recipe', version: 1, app: '1.11.0', source: null, up: 'z', clean: { gap: 0.05 }, steps: [{ type: 'remesh', settings }] })).steps[0]
    const on = step({ ...SCAFFOLD3, spiral: -20 }), off = step({ ...SCAFFOLD3, spiral: 0 }), old = step({ ...SCAFFOLD3 })
    expect(on.type === 'remesh' && on.settings.spiral).toBe(-20)
    expect(off.type === 'remesh' && 'spiral' in off.settings).toBe(false)
    expect(old.type === 'remesh' && 'spiral' in old.settings).toBe(false)
    expect(stepName(on)).toBe('Remesh stretched 1.5× along Z, 17.5 mm across, spiral rows 20° left')
    expect(stepName(old)).toBe('Remesh stretched 1.5× along Z, 17.5 mm across, aligned rows')
    expect(() => step({ ...SCAFFOLD3, spiral: 75 })).toThrow(/spiral lean outside -60–60°/)
    expect(() => step({ ...SCAFFOLD3, spiral: 'left' })).toThrow(/spiral lean/)
  })
})
