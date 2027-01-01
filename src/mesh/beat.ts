// A rhythm in the rows (1.16, an experiment): a person taps, and the waits between the taps, in turn, are how tall the
// bands of Aligned rows are, from a wall's bottom to its top. Pure functions, no page.
//
// A band is two rows of triangles of one height. A scaffold's cell sits on the ring between two rows and reaches into
// both, so with one row a wait every cell would mix two waits, and long-short-short come out nearly even; with two, the
// ring in the middle of each band carries cells of that height alone.

// A band is at most this many times as tall as the shortest: taller rows would be thin triangles and long upright struts.
export const MOST_BEAT = 2
// A rhythm is 2 to 32 waits.
export const BEATS: [number, number] = [2, 32]
// Two taps closer than this are one tap that bounced, in ms.
export const BOUNCE = 80
// Waits within this much of each other were meant to be the same: hands waver.
const SAME = 1.22

/** Taps, in ms, as waits over the shortest: those meant to be the same made the same, and none over MOST_BEAT. cut:
 * whether one was longer than that. unit: the shortest, ms. Null for fewer than three taps. */
export function beatOf(taps: number[]): { beat: number[]; cut: boolean; unit: number } | null {
  const kept: number[] = []
  for (const t of taps) if (!kept.length || t - kept[kept.length - 1] >= BOUNCE) kept.push(t)
  const waits = kept.slice(1, BEATS[1] + 1).map((t, i) => t - kept[i])
  if (waits.length < BEATS[0]) return null
  // From the shortest up, each group takes what is within SAME of its first, and its mean.
  const order = [...waits.keys()].sort((a, b) => waits[a] - waits[b]), even = new Array<number>(waits.length)
  for (let i = 0; i < order.length;) {
    let j = i, sum = 0
    while (j < order.length && waits[order[j]] <= SAME * waits[order[i]]) sum += waits[order[j++]]
    for (let k = i; k < j; k++) even[order[k]] = sum / (j - i)
    i = j
  }
  const unit = Math.min(...even)
  return { beat: even.map(w => Math.round(100 * Math.min(MOST_BEAT, w / unit)) / 100), cut: even.some(w => w / unit > 1.2 * MOST_BEAT), unit }
}

/** A rhythm with its differences made smaller: share 1 as tapped, 0 even. */
export const softer = (beat: number[], share: number) => beat.map(x => 1 + (x - 1) * share)

/** The rows' heights that fill a wall total even rows high, two rows a band: the rhythm over and over from the bottom, as
 * many bands as fit. What is left over makes them all a little taller, or, where that would be over a quarter, is a last, lower band.
 * neverLess: no row under 1, the least the printable rule allows (on a wall of 2 or more). */
export function beatHeights(beat: number[], total: number, neverLess: boolean): number[] {
  const out: number[] = []
  let sum = 0
  for (let i = 0; ; i++) {
    const next = 2 * beat[i % beat.length], left = total - sum
    if (neverLess ? next > left + 1e-9 : next / 2 > left) {
      if (left >= 2 && left > sum / 4) { out.push(left / 2, left / 2); sum = total }
      break
    }
    out.push(next / 2, next / 2); sum += next
  }
  const tallest = out.length ? (Math.max(...out) * total) / sum : Infinity
  // Too low a wall for the rhythm: even rows.
  if (tallest > 1.3 * MOST_BEAT) { const m = Math.max(1, 2 * Math.floor(total / 2)); return new Array<number>(m).fill(total / m) }
  return out.map(x => (x * total) / sum)
}

/** A remesh's rhythm, or null: only Aligned rows that don't lean have one. */
export const beatIn = (s: { aligned?: boolean; spiral?: number; beat?: number[] | null } | null | undefined): number[] | null => (s?.aligned && !s.spiral && s.beat?.length ? s.beat : null)
