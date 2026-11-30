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

// Pings now and every 2 s; remembers when Growth Studio last answered, and passes on its receipts.
export function watchGrowth(onReceived: (m: Extract<ChannelMessage, { type: 'received' }>) => void) {
  if (typeof BroadcastChannel === 'undefined') return { seen: () => false, post: () => {}, close: () => {} }
  const channel = new BroadcastChannel(HANDOFF_CHANNEL)
  let last = 0
  channel.onmessage = (e: MessageEvent<ChannelMessage>) => {
    if (e.data?.type === 'hello') last = Date.now()
    else if (e.data?.type === 'received') onReceived(e.data)
  }
  const ping = () => channel.postMessage({ type: 'ping', from: 'remesh-studio' } satisfies ChannelMessage)
  ping()
  const timer = setInterval(ping, 2000)
  return {
    seen: () => Date.now() - last < SEEN_MS,
    post: (m: ChannelMessage) => channel.postMessage(m),
    close: () => { clearInterval(timer); channel.close() },
  }
}
