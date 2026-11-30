// A short fingerprint of bytes or of a mesh (FNV-1a, 32 bits, as 8 hex digits). Recipes use it to tell whether a
// brush pick was made on this very file; it is not for security.
import type { Mesh } from './types'

export function fnv(...parts: ArrayBufferView[]): string {
  let h = 0x811c9dc5
  for (const part of parts) {
    const bytes = new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) }
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export const meshHash = (m: Mesh) => fnv(m.positions, m.indices)
