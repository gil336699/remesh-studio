import { describe, expect, it } from 'vitest'
import { steepLine } from '../components/advice'
import { makeRecipe, parseRecipe } from '../mesh/recipe'
import { alignedRemesh, MOST_RULE, RIM_SHARE, RULE_MARGIN, ruleNeed, rowRuleOf, rowsOf, rowTaller, STEEPEST_WALL, taller } from '../mesh/aligned'
import { rimLoops } from '../mesh/clean'
import { remesh } from '../mesh/remesh'
import { cadCup } from '../mesh/samples'
import { readStep, readStepRaw } from '../mesh/stepFixtures'
import type { Mesh } from '../mesh/types'
import { Session } from '../worker/session'
import { bridgeOf, buildScaffold, SCAFFOLD_DEFAULTS, surfaceOf } from './build'
import { alongHardEdges } from './edges'
import type { Net } from './nets'
import { printability, SEG, slopeOf, steepen } from './steep'
import { NARROW, widenForks } from './tubes'

// A net from points and segments between them (by index).
const netOf = (pts: number[][], edges: number[]): Net => ({ x: pts.map(p => p[0]), y: pts.map(p => p[1]), z: pts.map(p => p[2]), edges, sys: pts.map(() => 0) })
const none = () => false
// The A1 mini coupon: 45°, bridges up to 7.5 mm rising up to 0.65 × a 3 mm strut.
const RULE = { angle: 45, bridge: { span: 7.5, rise: 0.65 * 3 } }

describe('The printable rule (1.10)', () => {
  it('passes a flat strut between two legs as a bridge, and fails one too long, one that climbs too much and one with an end in mid-air', () => {
    // Two upright legs 10 mm tall, 7 mm apart, and a flat top between them.
    const table = (gap: number, rise = 0) => netOf([[0, 0, 0], [0, 0, 10], [gap, 0, 0], [gap, 0, 10 + rise]], [0, 1, 2, 3, 1, 3])
    const ok = printability(table(7), RULE, none)
    expect([...ok.kind]).toEqual([SEG.steep, SEG.steep, SEG.bridge])
    expect(ok.counts).toMatchObject({ steep: 2, bridge: 1, flat: 0 })
    expect([...ok.held]).toEqual([1, 1, 1, 1])
    // The flattest that counts leaves the bridge out (upright legs: 90°).
    expect(ok.least).toBe(90)
    // Longer than the longest bridge tested.
    const long = printability(table(9), RULE, none)
    expect(long.kind[2]).toBe(SEG.flat)
    expect(long.failed).toMatchObject({ long: 1, unheld: 0, climbs: 0 })
    expect(long.failed.longest).toBeCloseTo(9, 6)
    // Rising 3 mm over 6: 27°, too flat to climb, too steep to bridge a 3 mm strut.
    const climbs = printability(table(6, 3), RULE, none)
    expect(climbs.kind[2]).toBe(SEG.flat)
    expect(climbs.failed).toMatchObject({ climbs: 1, long: 0, unheld: 0 })
    // One leg only: the top's far end has nothing under it.
    const one = printability(netOf([[0, 0, 0], [0, 0, 10], [7, 0, 10]], [0, 1, 1, 2]), RULE, none)
    expect(one.kind[1]).toBe(SEG.flat)
    expect(one.held[2]).toBe(0)
    expect(one.failed).toMatchObject({ unheld: 1, long: 0, climbs: 0 })
    // No bridges at all: the good table's top is too flat too.
    expect(printability(table(7), { angle: 45, bridge: null }, none).kind[2]).toBe(SEG.flat)
  })

  it('follows a run through points nothing holds up (a rim’s traced points), and splits it where a leg holds one', () => {
    // A top of three pieces through two points in between, 7 mm in all.
    const pts = [[0, 0, 0], [0, 0, 10], [7, 0, 0], [7, 0, 10], [2.5, 0, 10], [5, 0, 10]]
    const run = printability(netOf(pts, [0, 1, 2, 3, 1, 4, 4, 5, 5, 3]), RULE, none)
    expect([...run.kind].slice(2)).toEqual([SEG.bridge, SEG.bridge, SEG.bridge])
    // The same pieces along a rim: still a bridge (kept edges are printed too).
    const rim = printability(netOf(pts, [0, 1, 2, 3, 1, 4, 4, 5, 5, 3]), RULE, () => true)
    expect([...rim.kind].slice(2)).toEqual([SEG.bridge, SEG.bridge, SEG.bridge])
    // 9 mm in all, through the same kind of points: one run too long, its pieces too flat along the rim.
    const far = [[0, 0, 0], [0, 0, 10], [9, 0, 0], [9, 0, 10], [3, 0, 10], [6, 0, 10]]
    const long = printability(netOf(far, [0, 1, 2, 3, 1, 4, 4, 5, 5, 3]), RULE, () => true)
    expect([...long.kind].slice(2)).toEqual([SEG.flatEdge, SEG.flatEdge, SEG.flatEdge])
    expect(long.failed).toMatchObject({ long: 1 })
    expect(long.failed.longest).toBeCloseTo(9, 6)
    // A third leg under the middle: two runs of 4.5 mm, each a bridge (fails if a run goes on through a joint).
    const held = printability(netOf([...far, [4.5, 0, 0], [4.5, 0, 10]], [0, 1, 2, 3, 6, 7, 1, 7, 7, 3]), RULE, none)
    expect(held.counts).toMatchObject({ bridge: 2, flat: 0 })
  })

  it('holds a point only from the bed up: a steep strut down to a point in mid-air holds nothing', () => {
    // A leg from the bed, a flat top with nothing under its far end, and a steep strut up from that end.
    const net = netOf([[0, 0, 0], [0, 0, 10], [7, 0, 10], [8, 0, 20], [8, 0, 30]], [0, 1, 1, 2, 2, 3, 3, 4])
    const p = printability(net, RULE, none)
    expect([...p.held]).toEqual([1, 1, 0, 0, 0])
    // The steep struts climb, so they are steep, but the run below them fails: its end is unheld.
    expect([...p.kind]).toEqual([SEG.steep, SEG.flat, SEG.steep, SEG.steep])
    // On the bed: both ends within half a millimetre of the lowest point.
    const bed = printability(netOf([[0, 0, 0], [20, 0, 0.4]], [0, 1]), RULE, none)
    expect(bed.kind[0]).toBe(SEG.bed)
    expect(bed.least).toBe(90)
  })
})

describe('Self-supporting with bridges (1.10)', () => {
  // The table again, from steepen's side: struts in space (Inside), rising straight up to make an arch.
  const table = (gap: number, legs = 2) => netOf([[0, 0, 0], [0, 0, 10], [gap, 0, 0], [gap, 0, 10]], legs === 2 ? [0, 1, 2, 3, 1, 3] : [0, 1, 1, 3])
  const opts = { angle: 45, normal: null, kept: none, minPiece: 0.5 }

  it('leaves a strut that passes as a bridge flat, and makes an arch of one too long or with an end in mid-air', () => {
    const plain = steepen(table(7), opts)
    expect(plain.stats.split).toBe(1)
    const bridged = steepen(table(7), { ...opts, bridge: RULE.bridge })
    expect(bridged.stats).toMatchObject({ split: 0, bridges: 1, left: 0, flat: 1 })
    expect(bridged.net.edges).toEqual(table(7).edges)
    // Too long to bridge: an arch, as without bridges.
    const long = steepen(table(9), { ...opts, bridge: RULE.bridge })
    expect(long.stats).toMatchObject({ split: 1, bridges: 0 })
    // One leg: the first round leaves the top as a bridge, the check finds its end unheld, and the next makes it what it
    // would be without bridges (fails if the first round's choice stands).
    const one = steepen(table(7, 1), { ...opts, bridge: RULE.bridge }), alone = steepen(table(7, 1), opts)
    expect(one.stats.bridges).toBe(0)
    expect(one.net.edges.length).toBe(alone.net.edges.length)
    expect(one.stats.split).toBe(alone.stats.split)
  })

  it('takes the bridge from the settings: span in mm, rise as a share of the strut’s thickness (twice its radius), none at 0', () => {
    const s = { ...SCAFFOLD_DEFAULTS, sizes: { node: 2, strut: 1.5, end: 1.5 } }
    expect(SCAFFOLD_DEFAULTS).toMatchObject({ leastAngle: 45, bridgeSpan: 7.5, bridgeRise: 0.65, selfSupport: true })
    expect(bridgeOf(s)).toEqual({ span: 7.5, rise: 0.65 * 3 })
    expect(bridgeOf({ ...s, bridgeSpan: 0 })).toBeNull()
  })

  it('keeps the bridge settings in a recipe, and gives an older one no bridges, as it was built, with its own Least angle', () => {
    const scaffold = { ...SCAFFOLD_DEFAULTS, sizes: { node: 1.5, strut: 1.5, end: 1.5 }, bridgeSpan: 5, bridgeRise: 0.4 }
    expect(parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, [], scaffold))).scaffold).toEqual(scaffold)
    const old: Record<string, unknown> = { ...scaffold, leastAngle: 35 }
    delete old.bridgeSpan
    delete old.bridgeRise
    delete old.reshape
    const back = parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), app: '1.9.0', scaffold: old })).scaffold!
    // 1.9 arched every flat strut, and Arches and easing stay on for it: no bridges, so Build scaffold makes what it made.
    expect(back).toMatchObject({ leastAngle: 35, bridgeSpan: 0, reshape: true })
    // From before Self-supporting (1.7): today's defaults, checked only.
    const older: Record<string, unknown> = { ...old }
    delete older.selfSupport
    delete older.reshape
    expect(parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), app: '1.6.0', scaffold: older })).scaffold).toMatchObject({ bridgeSpan: 7.5, bridgeRise: 0.65, reshape: false })
    // Out of range: back to the defaults.
    expect(parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), scaffold: { ...scaffold, bridgeSpan: 99, bridgeRise: -1 } })).scaffold).toMatchObject({ bridgeSpan: 7.5, bridgeRise: 0.65 })
  })
})

describe('Forks with a least angle (1.10)', () => {
  // Two struts leaving a point 12° apart, both climbing about 45°, each going on, and one strut down to the bed.
  const fork = (b: number[]) => netOf([[0, 0, 0], [10, 0, 10], b, [20, 0, 20], [2 * b[0], 2 * b[1], 2 * b[2]], [0, 0, -10]], [0, 1, 0, 2, 1, 3, 2, 4, 0, 5])
  const newSlopes = (n: Net, before: Net) => {
    const out: number[] = []
    for (let e = 0; e < n.edges.length; e += 2) {
      const a = n.edges[e], b = n.edges[e + 1], P = (v: number) => `${n.x[v]},${n.y[v]},${n.z[v]}`
      const old = (q: string) => before.x.some((_, v) => `${before.x[v]},${before.y[v]},${before.z[v]}` === q)
      if (!old(P(a)) || !old(P(b))) out.push(slopeOf(n, a, b))
    }
    return out
  }

  it('puts the Y’s fork where its three pieces climb as steeply as the pair did (along the middle, one came out flatter)', () => {
    const net = fork([10, 3, 10]), least = Math.min(45, slopeOf(net, 0, 2))
    expect(least).toBeCloseTo(43.8, 1)
    const plain = widenForks(net), steep = widenForks(net, 45)
    // A fork may leave a pair still narrow, split again in the next pass.
    expect(plain.fixed).toBeGreaterThanOrEqual(1)
    expect(steep.fixed).toBeGreaterThanOrEqual(1)
    const p = newSlopes(plain.net, net), s = newSlopes(steep.net, net)
    expect(p.length).toBeGreaterThanOrEqual(3)
    expect(s.length).toBeGreaterThanOrEqual(3)
    expect(Math.min(...p)).toBeLessThan(least - 0.5)
    expect(Math.min(...s)).toBeGreaterThanOrEqual(least - 1e-6)
  })

  it('leaves a pair as it is where no fork keeps the angle: two struts at 45° turned 30° apart', () => {
    const t = (30 * Math.PI) / 180, net = fork([10 * Math.cos(t), 10 * Math.sin(t), 10])
    expect(widenForks(net).fixed).toBe(1)
    const steep = widenForks(net, 45)
    expect(steep.fixed).toBe(0)
    expect(steep.net.edges.length).toBe(net.edges.length)
  })
})

describe('The status line for the printable rule (1.10)', () => {
  const base = { split: 3, eased: 2, left: 0, kept: 0, least: 45, angle: 45, bridges: 4 }
  const rule = { steep: 10, bridge: 4, bed: 2, flat: 0, flatEdge: 0, lowest: 0, at: [], unheld: 0, long: 0, climbs: 0, longest: 0 }

  it('says all is printable, or how many segments stay too flat, how high, why, and what helps', () => {
    expect(steepLine({ steep: { ...base, rule } }, 45)).toBe(' Self-supporting: 3 flat struts turned into pointed arches, 2 joints eased, 4 short flat struts left as bridges; every segment climbs at 45° or more, or bridges between two joints held from below.')
    const bad = steepLine({ steep: { ...base, rule: { ...rule, flat: 5, flatEdge: 2, lowest: 100.7, unheld: 2, long: 1, climbs: 1, longest: 10.3 } } }, 45)
    expect(bad).toMatch(/7 segments stay too flat to print without supports \(red in the view\), the lowest 100\.7 mm up: 2 runs have an end no steep strut holds up; 1 is held at both ends but longer than the longest bridge \(up to 10\.3 mm\); 1 climbs too much to bridge\./)
    expect(bad).toMatch(/2 of them run along rims and sharp edges/)
    expect(bad).toMatch(/Aligned rows or more stretch/)
    // Only rims too flat: no advice about cells.
    expect(steepLine({ steep: { ...base, rule: { ...rule, flatEdge: 2, long: 1, longest: 9 } } }, 45)).not.toMatch(/Aligned rows/)
  })
})

describe('The printable rule on Gil’s Vpenholder_2 (1.10)', () => {
  it('at scaffold-3’s settings with Arches and easing: bridges where they pass, the rest arched or eased, and the few left flagged high up, ends and all', async () => {
    const s = new Session()
    s.open(await readStepRaw('Vpenholder_2'), { name: 'Vpenholder_2.step', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const r = await s.remesh({ size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })
    const sizes = { node: 1.5, strut: 1.5, end: 1.5 }, mesh = r.out.mesh, model = s.model!
    const off = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes, selfSupport: false }, mesh, model, 60)
    const on = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes, reshape: true }, mesh, model, 60), st = on.stats.steep!, rule = st.rule!
    // Off: about a hundred segments too flat (98 when measured). On: some bridges, the rest steep but a few.
    expect(off.stats.steep).toBeUndefined()
    const plain = printability(off.nets.curves!, { angle: 45, bridge: bridgeOf({ ...SCAFFOLD_DEFAULTS, sizes }) }, alongHardEdges([mesh, model], 60))
    expect(plain.counts.flat).toBeGreaterThan(80)
    expect(st.angle).toBe(45)
    expect(rule.bridge).toBeGreaterThan(5)
    expect(rule.flat).toBeLessThanOrEqual(20)
    // The stats are the curves MultiPipe is given, sorted again: the same counts.
    const c = on.nets.curves!, again = printability(c, { angle: 45, bridge: { span: 7.5, rise: 0.65 * 3 } }, alongHardEdges([mesh, model], 60))
    expect(again.counts).toMatchObject({ flat: rule.flat, flatEdge: rule.flatEdge, bridge: rule.bridge, steep: rule.steep, bed: rule.bed })
    // Each one flagged: its two ends, for the view, all too flat, all in the top quarter (under the rim).
    let z0 = Infinity, top = -Infinity
    for (const z of c.z) { z0 = Math.min(z0, z); top = Math.max(top, z) }
    expect(rule.at.length).toBe(6 * (rule.flat + rule.flatEdge))
    for (let i = 0; i < rule.at.length; i += 6) {
      const [ax, ay, az, bx, by, bz] = rule.at.slice(i, i + 6)
      expect((Math.atan2(Math.abs(bz - az), Math.hypot(bx - ax, by - ay)) * 180) / Math.PI).toBeLessThan(45)
      expect(Math.min(az, bz)).toBeGreaterThan(z0 + 0.75 * (top - z0))
    }
    expect(rule.lowest).toBeGreaterThan(0.75 * (top - z0))
    // The flattest that counts is a flagged one, not a bridge.
    expect(st.least).toBeLessThan(45)
  })
})

describe('Arches and easing over rounds (1.10 QA)', () => {
  it('moves each point at most once, by at most 0.3 of a strut, and counts it once', async () => {
    // The 120 mm penholder's plain remesh: after the first round, bridges whose end turned out unheld are arched or eased
    // in a second; before the QA a point eased in the first moved again (up to 0.65 of a strut) and counted twice.
    const v2 = await readStepRaw('Vpenholder_2'), s = new Session()
    s.open({ ...v2, positions: v2.positions.map(x => x * 1.6) }, { name: 'm', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const mesh = (await s.remesh({ size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 } })).out.mesh
    const plain = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 1.5, strut: 1.5, end: 1.5 }, selfSupport: false }, mesh, s.model!, 60).nets.curves!
    const r = steepen(plain, { angle: 45, ...surfaceOf(mesh), kept: alongHardEdges([mesh, s.model!], 60), minPiece: 1.5, bridge: RULE.bridge })
    let mean = 0, most = 0, moved = 0
    for (let e = 0; e < plain.edges.length; e += 2) { const a = plain.edges[e], b = plain.edges[e + 1]; mean += Math.hypot(plain.x[b] - plain.x[a], plain.y[b] - plain.y[a], plain.z[b] - plain.z[a]) }
    mean /= plain.edges.length / 2
    for (let v = 0; v < plain.x.length; v++) { const d = Math.hypot(r.net.x[v] - plain.x[v], r.net.y[v] - plain.y[v], r.net.z[v] - plain.z[v]); if (d > 0) moved++; most = Math.max(most, d) }
    expect(moved).toBeGreaterThan(100)
    // 0.3 of the counted struts' mean, a little more than of all of them (rims and the bed included).
    expect(most / mean).toBeLessThan(0.4)
    // Each point once; arch tops a round adds can be eased in a later one, and are counted then.
    expect(r.stats.eased).toBeGreaterThanOrEqual(moved)
    expect(r.stats.eased - moved).toBeLessThanOrEqual(r.stats.split)
  })
})

describe('Aligned rows that follow the printable rule (1.10)', () => {
  const RULE45 = { angle: 45, span: 7.5 }
  // A slanted wall of rows q times taller than even, under a Z stretch k, on a wall leaning β from upright: its slope,
  // degrees. Rows are h·q apart along the profile squeezed by k (h = s·√3/2, s the points' spacing), so 2H/(3s) is
  // q·tan 30° / √(sin²β + cos²β/k²); the wall rises H/3 up the slope while it runs s/2 across.
  const wall = (k: number, lean: number, q: number) => {
    const c = Math.cos(lean), sn = Math.sin(lean), x = (q * Math.tan(Math.PI / 6)) / Math.sqrt(sn * sn + (c * c) / (k * k))
    return (Math.atan((x * c) / Math.sqrt(1 + x * x * sn * sn)) * 180) / Math.PI
  }

  it('makes rows as tall as walls need to climb at the angle, the lean and stretch counted, never shorter than even', () => {
    for (const k of [1, 1.5, 2]) for (const deg of [0, 15, 25, 35]) {
      const lean = (deg * Math.PI) / 180, q = rowTaller(Math.sin(lean), Math.cos(lean), k, RULE45)
      if (q > 1 && q < MOST_RULE) expect(wall(k, lean, q)).toBeCloseTo(45 + RULE_MARGIN, 9)
      // Even rows already steep enough; or as tall as allowed, short of it (narrower cells make up the rest).
      else if (q === 1) expect(wall(k, lean, q)).toBeGreaterThanOrEqual(45 + RULE_MARGIN - 1e-9)
      else expect(wall(k, lean, q)).toBeLessThan(45 + RULE_MARGIN)
    }
    // Upright at 1.5×: tan 46° / (1.5 tan 30°) = 1.196 taller; at 2× even rows already climb at 49°.
    expect(rowTaller(0, 1, 1.5, RULE45)).toBeCloseTo(Math.tan((46 * Math.PI) / 180) / (1.5 * Math.tan(Math.PI / 6)), 9)
    expect(rowTaller(0, 1, 2, RULE45)).toBe(1)
    // Leaning so far a wall can't reach it within MOST_RULE: as tall as allowed; flatter than the angle, back to even
    // over 15° (a floor).
    expect(rowTaller(Math.sin((43 * Math.PI) / 180), Math.cos((43 * Math.PI) / 180), 1.5, RULE45)).toBe(MOST_RULE)
    expect(rowTaller(1, 0.2, 1.5, RULE45)).toBe(1)
    // What the walls need, uncapped by MOST_RULE, so narrower cells make up what rows MOST_RULE tall can't: past 3 at
    // 40° of lean; and on a surface flatter than the angle, nothing reaches it, so no narrowing helps.
    const far = ruleNeed(Math.sin((40 * Math.PI) / 180), Math.cos((40 * Math.PI) / 180), 1.5, RULE45)
    expect(far.reach).toBe(true)
    expect(far.need).toBeGreaterThan(MOST_RULE)
    expect(wall(1.5, (40 * Math.PI) / 180, far.need)).toBeCloseTo(45 + RULE_MARGIN, 9)
    expect(ruleNeed(1, 0.2, 1.5, RULE45).reach).toBe(false)
    // Walls run up the surface at most STEEPEST_WALL, so a cell's two upper walls stay wider apart than the tubes'
    // NARROW. At 42.5° of lean (47.5° from level) the angle plus its margin needs 77°: the walls are made 75° steep and
    // climb at asin(sin 47.5° sin 75°) = 45.4°, past the angle. At 43° even 75° falls short of it (44.98°): rows as tall
    // as allowed, no closer points (before the cap, points 2.6 times closer took a 6 mm cone's cells apart).
    expect(2 * (90 - STEEPEST_WALL)).toBeGreaterThan((NARROW * 180) / Math.PI)
    const at = (deg: number) => ruleNeed(Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 1.5, RULE45)
    const steepest = at(42.5), climb = Math.asin(Math.cos((42.5 * Math.PI) / 180) * Math.sin((STEEPEST_WALL * Math.PI) / 180)) * 180 / Math.PI
    expect(steepest.reach).toBe(true)
    expect(climb).toBeGreaterThan(45)
    expect(wall(1.5, (42.5 * Math.PI) / 180, steepest.need)).toBeCloseTo(climb, 9)
    expect(at(43)).toEqual({ need: MOST_RULE, reach: false })
    // Without a rule, 1.9's rows.
    for (const deg of [0, 20, 40]) { const l = (deg * Math.PI) / 180, z = Math.cos(l) / 1.5; expect(rowTaller(Math.sin(l), Math.cos(l), 1.5, null)).toBe(taller(z / Math.hypot(Math.sin(l), z))) }
  })

  it('brings a floor’s last row up to a corner where a wall widens off it, so the walls across the corner climb at the angle (1.10 QA)', async () => {
    // A profile from a floor's centre out along it and up a wall widening at 57° from level, its corner a bend. Across
    // the corner a Cells wall is (C − D)/3, C on the wall's first row and D on the floor's last: before, the floor's ring
    // 3.8 mm in and the wall's 10 mm up made it 44°, a whole ring under 45° holding nothing above it. Now the floor's
    // last row comes in to where that line climbs at 46°, and takes the corner's count, so C and D sit mid-edge.
    const lean = (33 * Math.PI) / 180, h = 0.7 * 6 * (Math.sqrt(3) / 2), deg = (x: number) => (x * 180) / Math.PI
    const corner = (dir: 1 | -1) => {
      const line = { r: [0, 60, 60 + dir * 50 * Math.tan(lean)], z: [0, 0, 50], cad: [-1, -1], closed: false }
      const laid = rowsOf(line, 1.5, h, Float64Array.from([Infinity, Infinity]), i => (i === 1 ? 'bend' : null), 1e-3, RULE45)
      const j = laid.rows.findIndex(r => r.kind === 'bend')
      return { rows: laid.rows, j, D: laid.rows[j - 1], C: laid.rows[j + 1] }
    }
    const out = corner(1)
    expect(deg(Math.atan2(out.C.z - out.D.z, Math.abs(out.C.r - out.D.r)))).toBeCloseTo(45 + RULE_MARGIN, 3)
    expect(out.D.match).toBe(out.rows[out.j])
    expect(out.D.z).toBe(0)
    // A wall narrowing off its floor already makes the line steep: nothing moves.
    const inward = corner(-1)
    expect(inward.rows.some(r => r.match)).toBe(false)
    expect(deg(Math.atan2(inward.C.z - inward.D.z, Math.abs(inward.C.r - inward.D.r)))).toBeGreaterThan(46)
    // In the remesh, a 6 mm cone widening at 57° off its floor at the A1 mini's rule: before, 163 segments too flat and
    // the rim's 326 unheld, no bridges at all; now none too flat and 372 bridges, every point held.
    const cone = cadCup({ radius: 60, height: 50, segments: 192, taper: 50 * Math.tan(lean) })
    const s = { size: 6, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z' as const, angle: 0, ratio: 1.5 }, aligned: true, rule: RULE45 }
    const sc = { ...SCAFFOLD_DEFAULTS, kind: 'cells' as const, sizes: { node: 1.5, strut: 1.5, end: 1.5 } }
    const st = buildScaffold(sc, (await remesh(cone, s)).mesh, cone, 60).stats.steep!.rule!
    expect(st.flat + st.flatEdge).toBe(0)
    expect(st.unheld).toBe(0)
    expect(st.bridge).toBeGreaterThan(300)
  })

  it('lays no needles near the angle: a cone within 2° of it stays one net of cells, with no closer points (1.10 QA)', async () => {
    // A cone narrowing at 47° from level, 6 mm triangles, 1.5× along Z. Its walls would have to run up the surface at
    // 79.6°, leaving each cell's top corner 21° apart: before STEEPEST_WALL its points came 2.6 times closer, and the
    // tubes' Y forks took the net apart (4 struts steep of 774, runs up to 114 mm long). Now its rows are 3 times taller
    // with no closer points: 404 steep and 620 too flat, against 1.9.1's rows' 996 too flat.
    const lean = (43 * Math.PI) / 180, H = 45 / Math.tan(lean)
    const cone = cadCup({ radius: 60, height: H, segments: 192, taper: -H * Math.tan(lean) })
    const s = { size: 6, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z' as const, angle: 0, ratio: 1.5 }, aligned: true }
    const sc = { ...SCAFFOLD_DEFAULTS, kind: 'cells' as const, sizes: { node: 1.5, strut: 1.5, end: 1.5 } }
    const ruled = buildScaffold(sc, (await remesh(cone, { ...s, rule: RULE45 })).mesh, cone, 60).stats.steep!.rule!
    const plain = buildScaffold(sc, (await remesh(cone, s)).mesh, cone, 60).stats.steep!.rule!
    expect(ruled.steep).toBeGreaterThan(300)
    expect(ruled.long).toBe(0)
    expect(ruled.flat).toBeLessThan(plain.flat)
  })

  // The remesh in rows following the rule, the Cells scaffold checked only (no arches, no easing: the cells are the
  // triangles' exact dual), and the rim edges' lengths.
  const laid = async (raw: Parameters<Session['open']>[0], rule: typeof RULE45 | null, sharpAngle = 60) => {
    const s = new Session()
    s.open(raw, { name: 'm', kind: 'step', bytes: 0, hash: 'x', units: 'mm' }, 0.05)
    const r = await s.remesh({ size: 17.5, sharpAngle, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z', angle: 0, ratio: 1.5 }, aligned: true, ...(rule ? { rule } : {}) })
    const mesh = r.out.mesh, b = buildScaffold({ ...SCAFFOLD_DEFAULTS, kind: 'cells', sizes: { node: 1.5, strut: 1.5, end: 1.5 } }, mesh, s.model!, sharpAngle)
    const P = mesh.positions
    let z0 = Infinity, rimMost = 0, top = -Infinity, topRing = 0
    for (let i = 2; i < P.length; i += 3) { z0 = Math.min(z0, P[i]); top = Math.max(top, P[i]) }
    for (let i = 2; i < P.length; i += 3) if (P[i] > top - 0.05) topRing++
    for (const loop of rimLoops(mesh)) if (P[3 * loop[0] + 2] > z0 + 1) for (let i = 0; i < loop.length; i++) {
      const a = loop[i], c = loop[(i + 1) % loop.length]
      rimMost = Math.max(rimMost, Math.hypot(P[3 * c] - P[3 * a], P[3 * c + 1] - P[3 * a + 1], P[3 * c + 2] - P[3 * a + 2]))
    }
    return { st: b.stats.steep!, rule: b.stats.steep!.rule!, flagged: r.check.flagged.length, rimMost, topRing, pieces: b.stats.pieces }
  }

  it('on a cup: every wall climbs or bridges, the rim included, with no arch or eased joint, where 1.9’s rows leave hundreds flat', async () => {
    const cup = cadCup({ radius: 55, height: 120, segments: 96 })
    const before = await laid(cup, null), after = await laid(cup, RULE45)
    expect(before.rule.flat).toBeGreaterThan(400)
    expect(before.rule.flatEdge).toBeGreaterThan(30)
    expect(after.st).toMatchObject({ split: 0, eased: 0 })
    expect(after.rule).toMatchObject({ flat: 0, flatEdge: 0 })
    expect(after.rule.bridge).toBeGreaterThan(50)
    expect(after.rimMost).toBeLessThanOrEqual(RIM_SHARE * 7.5 + 1e-9)
    expect(before.rimMost).toBeGreaterThan(7.5)
    expect(after.flagged).toBe(0)
    expect(after.pieces).toEqual([1])
  })

  it('on Gil’s Vpenholder_2, at its size and at 120 mm: every wall climbs or bridges, the rim included, none flagged', async () => {
    const v2 = await readStepRaw('Vpenholder_2')
    const small = await laid(v2, RULE45), big = await laid({ ...v2, positions: v2.positions.map(x => x * 1.6) }, RULE45)
    // 1.9's rows: 171 flat and 22 on the rim, and 318 and 36. Before the 1.10 QA, 20 and 2 stayed flat (where the floor
    // turns into the wall, and under the rim): the need was capped at MOST_RULE, so cells there didn't narrow, and the
    // ring under the rim narrowed while the rim didn't when the profile ran the other way.
    for (const r of [small, big]) {
      expect(r.st).toMatchObject({ split: 0, eased: 0 })
      expect(r.rule).toMatchObject({ flat: 0, flatEdge: 0 })
      expect(r.flagged).toBe(0)
      expect(r.pieces).toEqual([1])
    }
  })

  it('never lays a line farther from the model than 1.9’s rows, and where a corner has its own row, narrows past MOST_RULE', async () => {
    // A flared cup, its wall leaning 40° out (only 5° steeper than the angle: rows need 3.9 times even). Its wall meets
    // the floor at a 50° turn, under the sharp-edge angle of 60°. Before 1.9.1 that turn had no row of its own, the
    // rule's tall rows cut across it (58 triangles flagged before the QA) and the line kept 1.9's rows; since 1.9.1 a
    // turn over 30° is a row (a bend), so the rule's rows are laid there too, none flagged, and fewer stay too flat:
    // 60 + 84 along edges, against 198 + 96, with 60 bridges. What's left starts round its first wall row, where 18
    // points step up to 42 in one row 30 mm tall (before the floor's last ring came up to the corner: 82 + 140, nothing
    // above the bed edge held).
    const flare = cadCup({ radius: 30, height: 60, taper: 50, segments: 96 })
    const plain = await laid(flare, null), ruled = await laid(flare, RULE45)
    expect(plain.flagged).toBe(0)
    expect(ruled.flagged).toBeLessThanOrEqual(plain.flagged)
    expect(ruled.rule.flat + ruled.rule.flatEdge).toBeLessThan(plain.rule.flat + plain.rule.flatEdge)
    expect(ruled.rule.flat).toBeLessThan(plain.rule.flat / 2)
    // At 30° the corner is a row, and the rule wins: 144 too flat against 1.9's 276 (172 with the need capped at 3).
    const plain30 = await laid(flare, null, 30), ruled30 = await laid(flare, RULE45, 30)
    expect(ruled30.flagged).toBe(0)
    expect(ruled30.rule.flat + ruled30.rule.flatEdge).toBeLessThan(160)
    expect(plain30.rule.flat + plain30.rule.flatEdge).toBeGreaterThan(250)
  })

  it('keeps a rim’s points at most twice as many as the aim gives, however short the Longest bridge', async () => {
    const cup = cadCup({ radius: 55, height: 120, segments: 96 })
    const none = await laid(cup, { angle: 45, span: 0 }), short = await laid(cup, { angle: 45, span: 0.5 })
    // 713 points at 0.5 mm before (a fan of slivers under the rim); the rim pipe's runs are then too long, shown red.
    expect(short.topRing).toBeLessThanOrEqual(2 * none.topRing)
    expect(short.flagged).toBe(0)
  })

  it('narrows a rim’s ring whichever way the profile runs, and never where the surface is flatter than the angle', () => {
    const h = 0.7 * 17.5 * (Math.sqrt(3) / 2), line = (r: number[], z: number[]) => ({ r, z, cad: r.slice(1).map(() => -1), closed: false })
    const aims = (l: ReturnType<typeof line>, cap: number) => rowsOf(l, 1.5, h, Float64Array.from({ length: l.r.length - 1 }, () => cap), () => null, 1e-3, RULE45).rows.map(r => ({ kind: r.kind, aim: r.aim ?? 1 }))
    // An open lampshade, its wall leaning 40° out: rows MOST_RULE tall, points closer by 3/3.9. Both rims narrow alike,
    // up the profile or down it (before the QA the last row didn't, so a rim's count hung on the profile's direction).
    const up = aims(line([30, 80], [0, 60]), MOST_RULE), down = aims(line([80, 30], [60, 0]), MOST_RULE)
    for (const rows of [up, down]) {
      expect(rows[0].kind).toBe('rim')
      expect(rows[rows.length - 1].kind).toBe('rim')
      expect(rows[0].aim).toBeLessThan(0.8)
      expect(rows[rows.length - 1].aim).toBeCloseTo(rows[0].aim, 9)
    }
    // A cone at 40° from level, flatter than the angle, its rows kept even near a curve: no wall reaches 45° there, so
    // closer points would only add triangles (0.45 of the aim before the QA).
    const flat = aims(line([0, 50], [0, 50 * Math.tan((40 * Math.PI) / 180)]), 1)
    expect(flat.every(r => r.aim === 1)).toBe(true)
  })

  it('takes the rule only for Cells built from this remesh with Self-supporting on', () => {
    const sc = { ...SCAFFOLD_DEFAULTS }
    expect(rowRuleOf(sc)).toEqual({ angle: 45, span: 7.5 })
    expect(rowRuleOf({ ...sc, selfSupport: false })).toBeNull()
    // Woven and Inside keep selfSupport as saved, though the switch is off for them; Cells of their own shape don't use
    // these triangles' walls.
    expect(rowRuleOf({ ...sc, kind: 'woven' })).toBeNull()
    expect(rowRuleOf({ ...sc, kind: 'inside' })).toBeNull()
    expect(rowRuleOf({ ...sc, cellsFrom: 'own' })).toBeNull()
  })

  it('without a rule, lays exactly 1.9’s rows (fingerprints of 1.9.0’s meshes)', async () => {
    const print = (m: Mesh) => { let h = 2166136261; const mix = (x: number) => { h = Math.imul(h ^ x, 16777619) >>> 0 }; for (const x of m.positions) mix(Math.round(x * 1e6) | 0); for (const i of m.indices) mix(i); return h }
    const s = { size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z' as const, angle: 0, ratio: 1.5 }, aligned: true }
    expect(print(alignedRemesh(cadCup({ radius: 55, height: 120, segments: 96 }), s).mesh)).toBe(853999929)
    expect(print(alignedRemesh(await readStep('Vpenholder_2'), s).mesh)).toBe(3948155697)
  })

  it('keeps the rule in a recipe’s Aligned remesh, refuses one out of range, and has older recipes keep their arches', () => {
    const settings = { size: 17.5, sharpAngle: 60, keepSharp: true, keepRims: true, cadBorders: true, splitLong: false, graded: null, stretch: { axis: 'z' as const, angle: 0, ratio: 1.5 }, aligned: true, rule: RULE45 }
    const text = JSON.stringify(makeRecipe('x', null, 0.05, [{ type: 'remesh', settings }]))
    const step = parseRecipe(text).steps[0]
    expect(step.type === 'remesh' && step.settings.rule).toEqual(RULE45)
    expect(() => parseRecipe(text.replace('"angle":45,"span"', '"angle":90,"span"'))).toThrow(/rule outside/)
    const plain = parseRecipe(text.replace(',"rule":{"angle":45,"span":7.5}', '')).steps[0]
    expect(plain.type === 'remesh' && plain.settings.rule).toBeUndefined()
    // Arches and easing: off for new scaffolds; a recipe from before 1.10 (Self-supporting saved, no reshape) keeps them.
    expect(SCAFFOLD_DEFAULTS.reshape).toBe(false)
    const sc = { ...SCAFFOLD_DEFAULTS, sizes: { node: 1.5, strut: 1.5, end: 1.5 } }
    expect(parseRecipe(JSON.stringify(makeRecipe('x', null, 0.05, [], sc))).scaffold!.reshape).toBe(false)
    const old: Record<string, unknown> = { ...sc }
    delete old.reshape
    expect(parseRecipe(JSON.stringify({ ...makeRecipe('x', null, 0.05, []), scaffold: old })).scaffold!.reshape).toBe(true)
  })

  it('says, checked only, what prints as bridges, what stays flat and what helps, by whether the rows are aligned', () => {
    const st = { split: 0, eased: 0, left: 3, kept: 0, least: 40, angle: 45, bridges: 9, rule: { flat: 3, flatEdge: 0, lowest: 5, unheld: 1, long: 1, climbs: 1, longest: 8.1 } }
    const plain = steepLine({ steep: st }, 45, { aligned: false, reshape: false }), rows = steepLine({ steep: st }, 45, { aligned: true, reshape: false })
    expect(plain).toMatch(/^ Self-supporting: 9 short flat segments print as bridges, but 3 segments stay too flat/)
    expect(plain).toMatch(/Aligned rows \(Remesh tab\) lay the triangles so the cells climb/)
    expect(rows).not.toMatch(/Aligned rows \(Remesh tab\)/)
    expect(rows).toMatch(/Arches and easing can steepen these/)
  })
})
