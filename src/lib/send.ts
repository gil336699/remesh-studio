// Sending a mesh to Growth Studio: the record, from the remesh (or the model, if it isn't remeshed), and whether a
// Growth Studio tab is open, learned from its hellos on the handoff channel.
import type { Mesh } from '../mesh/types'
import { HANDOFF_CHANNEL, HANDOFF_SCHEMA, HANDOFF_VERSION, newId, type ChannelMessage, type HandoffRecord } from './handoff'

export const GROWTH_URL = '../growth-studio/'
// A Growth Studio that said hello this recently is taken to be open.
export const SEEN_MS = 5000

export function makeRecord(mesh: Mesh, info: { name: string; appVersion: string; splitLength: number | null; sharpAngle: number; closed: boolean; rims: number }, now = Date.now()): HandoffRecord {
  return {
    schema: HANDOFF_SCHEMA, version: HANDOFF_VERSION, id: newId(), from: 'remesh-studio', appVersion: info.appVersion, sentAt: now,
    name: info.name.replace(/\.(stl|obj|step|stp)$/i, '') + (info.splitLength ? ' remeshed' : ''),
    units: 'mm', up: 'z', positions: Float32Array.from(mesh.positions), indices: mesh.indices.slice(),
    splitLength: info.splitLength, sharpAngle: info.sharpAngle, closed: info.closed, rims: info.rims, prepared: info.splitLength !== null,
  }
}

// Pings now and every 2 s; remembers the Growth Studio tab that answered last, and passes on its receipts. A send
// to an open tab that isn't acknowledged within 2 s (it was closed, say) is reported, so the user can send again,
// which then opens a new tab.
export function watchGrowth(onReceived: (m: Extract<ChannelMessage, { type: 'received' }>) => void) {
  if (typeof BroadcastChannel === 'undefined') return { open: () => null, send: () => Promise.resolve(false), close: () => {} }
  const channel = new BroadcastChannel(HANDOFF_CHANNEL)
  let last = 0, tab: string | null = null
  const waiting = new Map<string, (ok: boolean) => void>()
  channel.onmessage = (e: MessageEvent<ChannelMessage>) => {
    const m = e.data
    if (m?.type === 'hello') { last = Date.now(); tab = m.tab }
    else if (m?.type === 'bye' && m.tab === tab) { tab = null; last = 0 }
    else if (m?.type === 'got') { waiting.get(m.id)?.(true); waiting.delete(m.id) }
    else if (m?.type === 'received') onReceived(m)
  }
  const ping = () => channel.postMessage({ type: 'ping', from: 'remesh-studio' } satisfies ChannelMessage)
  ping()
  const timer = setInterval(ping, 2000)
  return {
    // The open Growth Studio tab, if one answered in the last few seconds.
    open: () => (tab && Date.now() - last < SEEN_MS ? tab : null),
    // Tells that tab a record is waiting; resolves whether it acknowledged.
    send: (id: string, to: string) => new Promise<boolean>(resolve => {
      waiting.set(id, resolve)
      channel.postMessage({ type: 'sent', id, to } satisfies ChannelMessage)
      setTimeout(() => { if (waiting.delete(id)) { tab = null; last = 0; resolve(false) } }, 2000)
    }),
    close: () => { clearInterval(timer); channel.close() },
  }
}
