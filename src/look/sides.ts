// Undo and Redo across a remesh made by looking (1.15): the worker brings its mesh back, and the page its own copy of
// the remesh and the settings, kept here on each side of the look.
export type Side = 'before' | 'after'
export type Sides<T> = Map<number, Record<Side, T>>

/** Crossing look id to a side: what is on the page now is kept on the side it leaves (as the worker does, since a remesh
 * may have been made since), and what was kept on the other comes back. */
export function crossLook<T>(sides: Sides<T>, id: number, to: Side, now: T): T | null {
  const s = sides.get(id)
  if (!s) return null
  sides.set(id, to === 'before' ? { ...s, after: now } : { ...s, before: now })
  return s[to]
}

/** Graded settings with no look in them. The look had turned Follow curves off, so it is on again: with neither, a
 * Graded remesh would have nothing to grade by. */
export function withoutLook<G extends { curves?: boolean; looked?: unknown }>(g: G): G {
  return g.looked ? { ...g, looked: null, curves: undefined } : g
}
