// Looking (1.15, an experiment): the screen while a person looks the model over. A ring stands for the look: at the
// mouse, or in the middle of the view for touch and keys. Where it rests on the model, and for how long, is kept as
// spots (field.ts). Nothing counts before the first move on the model, so reading the panel doesn't. Loaded only when it is opened.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type Camera, Vector3 } from 'three'
import type { Frame } from '../components/frame'
import type { Mesh } from '../mesh/types'
import { addLook, castRay, type Spot } from './field'

type Controls = { target: Vector3; update(): void; getAzimuthalAngle(): number; getPolarAngle(): number; setAzimuthalAngle(a: number): void; setPolarAngle(a: number): void }
export type Eye = { camera: Camera; controls: Controls | null; canvas: HTMLCanvasElement }

const RING = 46, LEAST_SECONDS = 3
// A look that nothing moves for this long is taken for a person who has gone away.
const AWAY = 5000
const FOV = 40

export default function LookView({ eye, mesh, frame, keys, onDone, onCancel }: { eye: { current: Eye | null }; mesh: Mesh; frame: Frame; keys: boolean; onDone: (spots: Spot[]) => void; onCancel: () => void }) {
  const ring = useRef<HTMLDivElement>(null), arc = useRef<SVGCircleElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const spots = useRef<Spot[]>([])
  const [seen, setSeen] = useState({ seconds: 0, wait: 'start' as 'start' | 'away' | null })
  const [touch, setTouch] = useState(() => window.matchMedia('(pointer: coarse)').matches)
  const [byKeys, setByKeys] = useState(keys)
  const ready = seen.seconds >= LEAST_SECONDS
  const handlers = useRef({ onDone, onCancel })
  useEffect(() => { handlers.current = { onDone, onCancel } })

  useEffect(() => {
    const canvas = eye.current?.canvas
    if (!canvas) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // On a phone the page scrolls: bring the whole view on screen, and keep it there when Done takes the focus.
    done.current?.focus({ preventScroll: true })
    canvas.closest('.stage')?.scrollIntoView({ block: 'center', behavior: 'instant' })
    // Where the look is: nowhere yet (or a mouse off the model's view), at the mouse, or in the middle.
    let look: 'none' | 'mouse' | 'middle' = 'none', mouse: [number, number] = [0, 0], begun = false, moved = performance.now(), frameId = 0, last = moved, asked = 0, every = 125, total = 0, here = 0, pose = ''
    let glide: { from: Vector3; by: Vector3; start: number } | null = null
    const middle = (): [number, number] => { const b = canvas.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] }
    // The model's point under a place on the page, in its millimetres, and how wide the ring is there.
    const under = (x: number, y: number) => {
      const e = eye.current
      if (!e) return null
      const b = canvas.getBoundingClientRect(), far = new Vector3(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2, 0.5)
      e.camera.updateMatrixWorld()
      const d = far.unproject(e.camera).sub(e.camera.position).normalize(), o = e.camera.position, { center: c, scale: k } = frame
      const hit = castRay(mesh, [c[0] + o.x / k, c[1] - o.z / k, c[2] + o.y / k], [d.x, -d.z, d.y])
      return hit && { ...hit, r: (RING * 2 * hit.t * Math.tan((FOV * Math.PI) / 360)) / b.height }
    }
    const tick = (now: number) => {
      frameId = requestAnimationFrame(tick)
      const e = eye.current
      if (!e) return
      if (glide) {
        const t = calm ? 1 : Math.min(1, (now - glide.start) / 350), to = glide.from.clone().addScaledVector(glide.by, t * t * (3 - 2 * t)), step = to.clone().sub(e.controls!.target)
        e.controls!.target.copy(to); e.camera.position.add(step); e.controls!.update()
        if (t === 1) glide = null
      }
      const at = look === 'mouse' ? mouse : middle(), p = e.camera.position, q = [p.x, p.y, p.z].map(v => v.toFixed(4)).join()
      if (q !== pose) { pose = q; moved = now }
      ring.current!.style.transform = `translate(${at[0] - RING}px, ${at[1] - RING}px)`
      if (now - asked < every) return
      const dt = Math.min(0.5, (now - last) / 1000), away = now - moved > AWAY
      last = asked = now
      if (document.hidden) return
      const began = performance.now(), hit = away || look === 'none' ? null : under(at[0], at[1])
      // A big model takes longer to search: then it is asked less often, so turning it stays smooth.
      every = Math.max(125, 12 * (performance.now() - began))
      if (hit && dt > 0) {
        const [x, y, z] = hit.point
        addLook(spots.current, { x, y, z, r: hit.r, s: dt })
        total += dt
        here = spots.current.reduce((s, o) => (Math.hypot(o.x - x, o.y - y, o.z - z) < o.r / 2 ? Math.max(s, o.s) : s), 0)
      } else here = 0
      ring.current!.dataset.on = String(!!hit)
      arc.current!.style.strokeDashoffset = String(1 - Math.min(1, here / 5))
      setSeen(s => { const n = { seconds: Math.floor(total), wait: !begun ? 'start' as const : away ? 'away' as const : null }; return n.seconds === s.seconds && n.wait === s.wait ? s : n })
    }
    frameId = requestAnimationFrame(tick)

    const inside = (e: PointerEvent) => e.target === canvas
    let down: { x: number; y: number; at: number; id: number } | null = null
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') { if (inside(e)) moved = performance.now(); return }
      setTouch(false)
      if (inside(e)) { look = 'mouse'; mouse = [e.clientX, e.clientY]; begun = true; moved = performance.now() }
      else if (look === 'mouse' && !e.buttons) look = 'none'
    }
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !inside(e)) return
      setTouch(true); look = 'middle'; begun = true; moved = performance.now()
      down = down ? null : { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId }
    }
    // A tap brings what was tapped to the middle, under the ring.
    const onUp = (e: PointerEvent) => {
      const d = down
      down = null
      if (!d || d.id !== e.pointerId || performance.now() - d.at > 400 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return
      const hit = under(e.clientX, e.clientY), controls = eye.current?.controls
      if (!hit || !controls) return
      const [x, y, z] = hit.point, { center: c, scale: k } = frame
      glide = { from: controls.target.clone(), by: new Vector3((x - c[0]) * k, (z - c[2]) * k, -(y - c[1]) * k).sub(controls.target), start: performance.now() }
    }
    const onKey = (e: KeyboardEvent) => {
      const v = eye.current, controls = v?.controls
      if (e.key === 'Escape') { e.preventDefault(); handlers.current.onCancel(); return }
      // Enter finishes from anywhere: a drag on the model takes the focus off the button.
      if (e.key === 'Enter' && !(e.target as HTMLElement).closest?.('button')) { e.preventDefault(); done.current?.click(); return }
      if (!v || !controls || e.metaKey || e.ctrlKey || e.altKey) return
      const x = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, y = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
      const zoom = e.key === '+' || e.key === '=' ? 0.88 : e.key === '-' ? 1 / 0.88 : 0
      if (!x && !y && !zoom) return
      e.preventDefault(); setByKeys(true); look = 'middle'; begun = true; moved = performance.now()
      if (zoom) { v.camera.position.sub(controls.target).multiplyScalar(zoom).add(controls.target); controls.update() }
      else if (e.shiftKey) {
        const by = new Vector3(x, y, 0).applyQuaternion(v.camera.quaternion).multiplyScalar(0.05 * v.camera.position.distanceTo(controls.target))
        controls.target.add(by); v.camera.position.add(by); controls.update()
      } else if (x) controls.setAzimuthalAngle(controls.getAzimuthalAngle() + 0.12 * x)
      else controls.setPolarAngle(Math.min(Math.PI - 0.05, Math.max(0.05, controls.getPolarAngle() - 0.12 * y)))
    }
    const onWheel = () => { moved = performance.now() }
    // A window made smaller can leave the buttons below its edge.
    const onResize = () => canvas.closest('.stage')?.scrollIntoView({ block: 'center', behavior: 'instant' })
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerdown', onDown); window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey); window.addEventListener('wheel', onWheel, { passive: true }); window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(frameId)
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerdown', onDown); window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey); window.removeEventListener('wheel', onWheel); window.removeEventListener('resize', onResize)
    }
  }, [eye, mesh, frame])

  return <>
    {createPortal(<div className="look-ring" ref={ring} aria-hidden="true"><svg viewBox="0 0 92 92" width="92" height="92"><circle className="look-edge" cx="46" cy="46" r="43" /><circle className="look-arc" ref={arc} cx="46" cy="46" r="43" pathLength="1" /></svg></div>, document.body)}
    <div className="look-gap" />
    <div className="dock"><section className="timeline glass look-dock" aria-label="Looking">
      <p id="look-how"><b>Look at the parts that matter.</b> The triangles will be smallest where the ring stays longest. {byKeys && !touch ? 'Arrow keys turn, Shift and arrows move, + and − zoom.' : touch ? 'Drag to turn, pinch to zoom, tap a part to bring it into the ring.' : 'Drag to turn, scroll to zoom.'} No camera is used.</p>
      <div className="look-row">
        <button type="button" className="primary" ref={done} aria-describedby="look-how" aria-disabled={!ready} data-key="Enter" data-tip={ready ? 'Remesh, with the triangles smallest where you looked longest.' : `Look for ${LEAST_SECONDS} seconds first.`} onClick={() => { if (ready) onDone(spots.current) }}>Done looking</button>
        <button type="button" data-key="Esc" data-tip="Go back; nothing changes." onClick={onCancel}>Cancel</button>
        <span className="look-count">{seen.wait === 'start' ? (touch ? 'Touch the model to begin' : byKeys ? 'Press an arrow key to begin' : 'Move over the model to begin') : seen.wait === 'away' ? 'Waiting: move to go on' : ready ? `${seen.seconds} s` : `${seen.seconds} of ${LEAST_SECONDS} s`}</span>
      </div>
    </section></div>
  </>
}
