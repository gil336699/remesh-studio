import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { readStl } from '../mesh/read'
import { checkRecord, getRecord, pruneRecords, putRecord, recordToStl, waitForRecord, deleteRecord } from './handoff'
import { makeRecord } from './send'
import { cadCup } from '../mesh/samples'
import { clean } from '../mesh/clean'

const cup = () => clean(cadCup({ radius: 30, height: 60 })).mesh
const info = { name: 'Cup.step', appVersion: 'test', splitLength: 4, sharpAngle: 30, closed: false, rims: 1 }

describe('handoff', () => {
  it('writes a record Growth Studio can read back, then deletes it', async () => {
    const db = new IDBFactory(), r = makeRecord(cup(), info)
    await putRecord(r, db)
    const back = checkRecord(await waitForRecord(r.id, 1000, db))
    expect(back.name).toBe('Cup remeshed')
    expect(back.prepared).toBe(true)
    expect(back.positions).toBeInstanceOf(Float32Array)
    expect([...back.indices]).toEqual([...r.indices])
    await deleteRecord(r.id, db)
    expect(await getRecord(r.id, db)).toBeUndefined()
  })

  it('stores copies, not views into a larger buffer such as WebAssembly memory', () => {
    const m = cup(), big = new Uint32Array(m.indices.length + 1000)
    big.set(m.indices)
    const r = makeRecord({ positions: m.positions, indices: big.subarray(0, m.indices.length) }, info)
    expect(r.indices.buffer.byteLength).toBe(m.indices.length * 4)
  })

  it('removes records older than a day', async () => {
    const db = new IDBFactory(), now = Date.now()
    await putRecord(makeRecord(cup(), info, now - 2 * 86_400_000), db)
    await putRecord(makeRecord(cup(), info, now), db)
    expect(await pruneRecords(now, db)).toBe(1)
  })

  it('turns a record into an STL with the same triangles in mm', () => {
    const m = cup(), stl = readStl(recordToStl(makeRecord(m, info)))
    expect(stl.indices.length).toBe(m.indices.length)
  })

  it('refuses a broken record before it reaches the reader (fails without the checks)', () => {
    const r = makeRecord(cup(), info)
    expect(() => checkRecord({ ...r, indices: r.indices.slice(0, 4) })).toThrow(/cut short/)
    expect(() => checkRecord({ ...r, indices: Uint32Array.from([0, 1, 1e6]) })).toThrow(/missing points/)
    expect(() => checkRecord({ ...r, positions: Float32Array.from([NaN, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2]) })).toThrow(/invalid coordinates/)
    expect(() => checkRecord({ ...r, splitLength: -4 })).toThrow(/split length/)
    expect(() => checkRecord({ ...r, version: 0 })).toThrow(/no version/)
    expect(() => checkRecord({ ...r, sentAt: undefined })).toThrow(/no time/)
  })

  it('refuses something that isn’t a handoff, calmly', () => {
    expect(() => checkRecord({ schema: 'other' })).toThrow(/isn’t a mesh sent from Remesh Studio/)
    expect(() => checkRecord({ ...makeRecord(cup(), info), version: 9 })).toThrow(/newer Remesh Studio/)
  })
})
