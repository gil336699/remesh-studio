import { describe, expect, it } from 'vitest'
import { BackSteps, layersIn } from './back'

// A made-up history: go() arrives only when told to, as in a browser.
function made(before = 1) {
  const entries: unknown[] = Array(before).fill(null)
  let at = before - 1, pending = 0
  const h = {
    get state() { return entries[at] },
    pushState(s: unknown) { entries.splice(at + 1); entries.push(s); at++ },
    replaceState(s: unknown) { entries[at] = s },
    go(n?: number) { pending += n ?? 0 },
  }
  return { h, at: () => at, arrive(steps: BackSteps) { at += pending; pending = 0; steps.moved(entries[at]) }, back(steps: BackSteps) { at--; if (at >= 0) steps.moved(entries[at]) } }
}

describe('Back closes what is open', () => {
  it('closes the dialog on Back, and stays on the page', () => {
    const m = made(), left: string[][] = [], steps = new BackSteps(m.h, l => left.push([...l]))
    steps.now(['help'])
    expect(m.at()).toBe(1)
    m.back(steps)
    expect(left).toEqual([[]])
    expect(m.at()).toBe(0)
    steps.now([])
    expect(m.at()).toBe(0)
  })
  it('takes its entry away again when the dialog is closed on the page', () => {
    const m = made(), steps = new BackSteps(m.h, () => { throw new Error('nothing to close') })
    steps.now(['help']); steps.now([])
    m.arrive(steps)
    expect(m.at()).toBe(0)
    expect(layersIn(m.h.state)).toEqual([])
  })
  it('closes one thing at a time', () => {
    const m = made(), left: string[][] = [], steps = new BackSteps(m.h, l => left.push([...l]))
    steps.now(['menu', 'confirm'])
    m.back(steps)
    expect(left).toEqual([['menu']])
  })
})
