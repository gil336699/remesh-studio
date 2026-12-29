// The app opens with the browser's storage blocked, and nothing but lib/storage touches localStorage.
import { readdirSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App'
import { storage } from './storage'

const QUICK_START = 'id="quick-start-title"'
const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const put = (get: () => unknown) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, get })
// "Block all cookies": the localStorage getter itself throws, before any getItem.
const block = () => put(() => { throw new DOMException('The operation is insecure.', 'SecurityError') })
const allow = () => {
  const kept = new Map<string, string>()
  put(() => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } }))
}
afterEach(() => { if (real) Object.defineProperty(globalThis, 'localStorage', real); else Reflect.deleteProperty(globalThis, 'localStorage') })

describe('with storage blocked', () => {
  it('draws the page, quick start included', () => {
    block()
    expect(renderToString(createElement(App))).toContain(QUICK_START)
  })
  it('reads as empty, and writes are skipped', () => {
    block()
    expect(storage.get('k')).toBeNull()
    expect(() => { storage.set('k', '1'); storage.remove('k') }).not.toThrow()
  })
})

it('remembers a closed quick start with storage allowed', () => {
  allow()
  expect(renderToString(createElement(App))).toContain(QUICK_START)
  storage.set('remesh-studio:quick-start-dismissed', '1')
  expect(renderToString(createElement(App))).not.toContain(QUICK_START)
  storage.remove('remesh-studio:quick-start-dismissed')
  expect(renderToString(createElement(App))).toContain(QUICK_START)
})

it('is the only way to localStorage', () => {
  const src = new URL('../', import.meta.url)
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/^lib\/storage(\.test)?\.ts$/.test(f))
  expect(files).toContain('App.tsx')
  expect(files.filter((f) => /\blocalStorage\b/.test(readFileSync(new URL(f, src), 'utf8')))).toEqual([])
})
