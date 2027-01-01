// Tapping a rhythm (1.16, an experiment): the screen while a person taps. Each wait between two taps becomes a band of
// the remesh, tall for a long wait. The bands are drawn on the model as they are tapped, and when the taps stop they are
// played once, from the bottom to the top, a click for each. Loaded only when it is opened. It takes taps; it doesn't listen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PerspectiveCamera } from 'three'
import { type BeatRow, beatRows, type Profile } from '../mesh/aligned'
import { beatOf, BEATS, BOUNCE } from '../mesh/beat'
import type { RemeshSettings } from '../mesh/remesh'
import type { Eye } from './LookView'

export type Ring = { r: number; z: number }
// The rhythm is played after this long without a tap (or 1.6 times its longest wait), and a tap much later begins a new one.
const PAUSE = 1100, NEW = 3000
const waits = (taps: number[]) => taps.slice(1).map((t, i) => t - taps[i])
const pauseAfter = (taps: number[]) => Math.max(PAUSE, 1.6 * Math.max(0, ...waits(taps)))

// A short, dry click, a little higher where the rhythm begins again.
function click(audio: AudioContext, out: AudioNode, at: number, first: boolean) {
  const tone = audio.createOscillator(), level = audio.createGain()
  tone.frequency.value = first ? 1320 : 880
  level.gain.setValueAtTime(0.0001, at); level.gain.exponentialRampToValueAtTime(0.3, at + 0.002); level.gain.exponentialRampToValueAtTime(0.0001, at + 0.06)
  tone.connect(level).connect(out)
  tone.start(at); tone.stop(at + 0.07)
}

// The walls played: the one with the most bands, and those above and below it, but not a cup's inside over its outside.
function wallsOf(rows: BeatRow[]): BeatRow[][] {
  const walls = new Map<number, BeatRow[]>(), out: BeatRow[][] = []
  for (const row of rows) { const w = walls.get(row.wall); if (w) w.push(row); else walls.set(row.wall, [row]) }
  for (const w of [...walls.values()].filter(x => x.length > 1).sort((a, b) => b.length - a.length))
    if (out.every(o => w[w.length - 1].z <= o[0].z + 0.01 || w[0].z >= o[o.length - 1].z - 0.01)) out.push(w)
  return out.sort((a, b) => a[0].z - b[0].z)
}

export default function BeatView({ eye, prof, settings, cad, onRings, onDone, onCancel }: {
  // settings: the remesh's, as it will run, without its rhythm.
  eye: { current: Eye | null }; prof: Profile; settings: RemeshSettings; cad: boolean
  onRings: (all: Ring[], now: Ring | null) => void; onDone: (beat: number[]) => void; onCancel: () => void
}) {
  // taps: the ones being tapped now; good: the last that made a rhythm, which stays until they make another.
  const [taps, setTaps] = useState<number[]>([])
  const [good, setGood] = useState<number[]>([])
  const [playing, setPlaying] = useState(false)
  const pad = useRef<HTMLButtonElement>(null)
  const heard = useMemo(() => beatOf(good), [good])
  const laid = useMemo(() => (heard ? beatRows(prof, { ...settings, beat: heard.beat }, cad) : null), [heard, prof, settings, cad])
  const walls = useMemo(() => wallsOf(laid?.rows ?? []), [laid])
  const ready = !!laid && laid.share > 0 && walls.length > 0

  const sound = useRef<{ audio: AudioContext; run: GainNode | null } | null>(null)
  const timers = useRef<number[]>([])
  const lastTap = useRef(-Infinity)
  const quiet = useCallback(() => {
    timers.current.forEach(clearTimeout); timers.current = []
    sound.current?.run?.disconnect()
    if (sound.current) sound.current.run = null
    setPlaying(false)
  }, [])
  const latest = useRef({ onRings, onDone, onCancel, laid, walls, heard, taps, ready })
  useEffect(() => { latest.current = { onRings, onDone, onCancel, laid, walls, heard, taps, ready } })
  useEffect(() => { onRings(laid?.rows ?? [], null) }, [laid, onRings])

  const play = useCallback(() => {
    quiet()
    const { walls: ws, laid: l, heard: h, ready: ok } = latest.current
    if (!ok || !l || !h) return
    const s = sound.current, calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (s) { s.run = s.audio.createGain(); s.run.connect(s.audio.destination) }
    setPlaying(true)
    let at = 0
    // A band is two rows, so the shortest is two even rows high and takes the shortest wait. Each wall begins the rhythm again.
    for (const w of ws) w.forEach((row, i) => {
      if (i) at += (Math.abs(row.u - w[i - 1].u) / 2) * h.unit
      else if (at) at += h.unit
      if (s?.run) click(s.audio, s.run, s.audio.currentTime + 0.03 + at / 1000, i % h.beat.length === 0)
      if (!calm) timers.current.push(window.setTimeout(() => latest.current.onRings(l.rows, row), 30 + at))
    })
    timers.current.push(window.setTimeout(() => { latest.current.onRings(l.rows, null); setPlaying(false) }, at + 500))
  }, [quiet])

  const tap = useCallback((time: number) => {
    // Since the last tap of all, also one past the limit.
    const before = latest.current.taps, idle = time - lastTap.current
    lastTap.current = time
    const again = !before.length || idle > Math.max(NEW, 2.5 * Math.max(0, ...waits(before)))
    // As many as a rhythm holds: more wait for a new one.
    if (!again && before.length > BEATS[1]) return
    quiet()
    try {
      sound.current ??= { audio: new AudioContext(), run: null }
      void sound.current.audio.resume()
      click(sound.current.audio, sound.current.audio.destination, sound.current.audio.currentTime, again)
    } catch { /* No sound here: the bands still show. */ }
    const now = again ? [time] : [...before, time]
    latest.current.taps = now
    setTaps(now)
    if (beatOf(now)) setGood(now)
    timers.current.push(window.setTimeout(play, pauseAfter(now)))
  }, [play, quiet])

  useEffect(() => {
    pad.current?.focus({ preventScroll: true })
    const canvas = eye.current?.canvas, camera = eye.current?.camera as PerspectiveCamera | undefined, dock = pad.current?.closest('.dock')
    // The model sits in what the dock leaves free, so its bottom, where the rhythm begins, shows.
    const place = () => {
      canvas?.closest('.stage')?.scrollIntoView({ block: 'center', behavior: 'instant' })
      if (!canvas || !camera?.isPerspectiveCamera || !dock) return
      const b = canvas.getBoundingClientRect(), under = Math.max(0, b.bottom - dock.getBoundingClientRect().top)
      const free = b.height - under, zoom = Math.min(1, (1.25 * free) / b.height), w = b.width / zoom, h = b.height / zoom
      camera.setViewOffset(b.width, b.height, (b.width - w) / 2, b.height / 2 - free / (2 * zoom), w, h)
    }
    place()
    const box = new ResizeObserver(place)
    if (dock) box.observe(dock)
    if (canvas) box.observe(canvas)
    return () => { box.disconnect(); camera?.clearViewOffset?.() }
  }, [eye])

  useEffect(() => {
    const finish = () => { if (latest.current.ready) latest.current.onDone(latest.current.heard!.beat) }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') { e.preventDefault(); latest.current.onCancel() }
      // Space taps wherever the focus is, and never presses the button it is on.
      else if (e.key === ' ') { e.preventDefault(); if (!e.repeat) tap(e.timeStamp) }
      else if (e.key === 'Enter' && !(e.target as HTMLElement).closest?.('[data-other]')) { e.preventDefault(); finish() }
    }
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault() }
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onUp)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp) }
  }, [tap])
  useEffect(() => () => { timers.current.forEach(clearTimeout); void sound.current?.audio.close().catch(() => {}); latest.current.onRings([], null) }, [])

  const bands = walls.reduce((n, w) => n + w.length - 1, 0), n = heard?.beat.length ?? 0, made = beatOf(taps) !== null
  const tooFast = taps.length > 2 && !made && waits(taps).some(w => w < BOUNCE)
  const said = !taps.length ? 'Waiting for your first tap'
    : tooFast ? 'Too fast to tell apart: tap a little slower.'
      : !made ? `${taps.length === 1 ? '1 tap: at least 2 more' : '2 taps: 1 more'}${heard ? '. The last rhythm stays until then' : ''}.`
        : !ready ? 'These walls curve too much for bands this tall. Cancel, choose a smaller Triangle size, and try again.'
          : [taps.length > BEATS[1] ? `That is the most, ${BEATS[1]} waits.` : '', `${n} waits make ${bands} ${bands === 1 ? 'band' : 'bands'}.`, bands < n ? 'The rest don’t fit: a smaller Triangle size fits more.' : '',
            heard!.cut ? 'A long wait counts as twice the shortest at most.' : '', laid!.share < 1 ? 'The walls curve, so the differences are made smaller.' : ''].filter(Boolean).join(' ')
  return <>
    <div className="look-gap" />
    <div className="dock"><section className="timeline glass look-dock" aria-label="Tap a rhythm">
      <p id="beat-how"><b>Tap a rhythm, then stop.</b> A longer wait between two taps makes a taller band, up to twice the shortest. It repeats up each wall.</p>
      <div className="look-row">
        <button type="button" className="beat-pad" ref={pad} aria-describedby="beat-how" data-key="Space"
          onPointerDown={e => { if (e.button === 0) tap(e.timeStamp) }} onClick={e => { if (e.detail === 0) tap(e.timeStamp) }}>
          <span>Tap here</span>
          <span className="beat-marks" aria-hidden="true">{heard?.beat.map((b, i) => <i key={i} style={{ flexGrow: b }} />)}</span>
        </button>
        <button type="button" className="primary" aria-disabled={!ready} data-key="Enter" data-tip={ready ? 'Remesh in bands that follow your rhythm.' : laid ? 'Choose a smaller Triangle size first.' : 'Tap at least three times first.'} onClick={() => { if (ready) onDone(heard!.beat) }}>Done</button>
        <button type="button" data-other aria-disabled={!ready} data-tip="Play the bands once more, from the bottom to the top." onClick={() => { if (!ready) return; if (playing) { quiet(); onRings(laid!.rows, null) } else play() }}>{playing ? 'Stop' : 'Play'}</button>
        <button type="button" data-other data-key="Esc" data-tip="Go back; nothing changes." onClick={onCancel}>Cancel</button>
        <span className="look-count beat-said" role="status">{said}</span>
      </div>
    </section></div>
  </>
}
