// The triangle under the pointer in the Gap view, kept outside React state so only the legend redraws as it moves.
import { useSyncExternalStore } from 'react'

let face: number | null = null
const listeners = new Set<() => void>()

export function setHoverFace(f: number | null) {
  if (f === face) return
  face = f
  for (const l of listeners) l()
}

export const useHoverFace = () => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l) }, () => face)
