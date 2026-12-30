// The browser's Back button (and the swipe on a phone) closes what is open over the model, instead of leaving
// the app. Each layer that opens adds one entry to the browser's history, whose state names the layers open
// there. Closing it on the page takes that entry away again, so one press of Back is always one step. No DOM
// here, so it is tested with a made-up history. The same way as in Color Studio.

/** The parts of window.history used here. */
export type HistoryLike = Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>

/** How long to wait for a step back that never arrives before carrying on without it. */
export const STEP_MS = 1000

/** The layers named in a history entry's state. An entry that is not ours names none. */
export function layersIn(state: unknown): string[] {
  const l = state && typeof state === 'object' ? (state as { layers?: unknown }).layers : null
  return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : []
}
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export class BackSteps {
  private readonly history: HistoryLike
  private readonly close: (left: readonly string[]) => void
  private open: readonly string[] = []
  /** A step back is on its way. Until it arrives, the history is not to be touched. */
  private waiting: ReturnType<typeof setTimeout> | null = null

  /** `close`: the person pressed Back; only these layers may stay open. */
  constructor(history: HistoryLike, close: (left: readonly string[]) => void) {
    this.history = history
    this.close = close
  }

  /** These layers are open now, from the bottom up, however they came to be. */
  now(layers: readonly string[]) {
    this.open = layers
    this.sync()
  }

  /** The browser moved in its history (popstate). */
  moved(state: unknown) {
    if (this.waiting !== null) {
      this.stop()
      this.sync()
      return
    }
    const to = layersIn(state)
    if (to.length < this.open.length) this.close(this.open.slice(0, to.length))
    // Forward does not open anything again, so the history steps back to what is on screen.
    else this.sync()
  }

  stop() {
    if (this.waiting !== null) clearTimeout(this.waiting)
    this.waiting = null
  }

  /** Make the history name the layers on screen: one entry for each. */
  private sync() {
    if (this.waiting !== null) return
    const at = layersIn(this.history.state)
    const want = this.open
    if (same(at, want)) return
    if (at.length > want.length) {
      this.waiting = setTimeout(() => {
        this.waiting = null
        this.write('replaceState', this.open)
      }, STEP_MS)
      this.history.go(want.length - at.length)
      return
    }
    if (!same(at, want.slice(0, at.length)) && !this.write('replaceState', want.slice(0, at.length))) return
    for (let k = at.length + 1; k <= want.length; k++) if (!this.write('pushState', want.slice(0, k))) return
  }

  /** False when the browser refuses (Safari allows 100 changes in 30 seconds). Back then works as it did before. */
  private write(how: 'pushState' | 'replaceState', layers: readonly string[]): boolean {
    try {
      this.history[how]({ layers }, '')
      return true
    } catch {
      return false
    }
  }
}
