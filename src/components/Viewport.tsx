import { Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BufferAttribute, BufferGeometry, type Camera, Color, type DirectionalLight, NeutralToneMapping, Plane, Quaternion, Vector3 } from 'three'
import type { ScaffoldPart, ViewMesh } from '../worker/messages'
import type { Frame } from './frame'
import { GAP_STOPS } from './gap'
import { type ClimbFaces, CLIMB_COLOURS } from './climb'

export type ViewMode = 'shaded' | 'triangles' | 'quality' | 'cells' | 'gap' | 'climb'
export type Pick = { face: number; point: [number, number, number]; kind: 'down' | 'move' | 'up'; alt: boolean }

// Colours inside the 3D view. Rims are drawn thicker than sharp edges, and flags darker than thin triangles, so each
// pair also differs without colour (found in the drawing set's grayscale check). Selected faces are blue, kept purple.
const CLAY = new Color('#e4e0da'), THIN = new Color('#ff9500'), FLAG = new Color('#c4271d')
const SELECTED = new Color('#3d8bff'), KEPT = new Color('#9b7be0')
// Painted sizes: finer dark teal (3.9:1 on clay), coarser gold, between clay and teal in lightness so the three differ
// in grayscale too.
const FINER = new Color('#237a6e'), COARSER = new Color('#c08a1e')
// Solid faces (1.12): slate, darker than every other mark, so it differs in grayscale too.
const SOLID = new Color('#45505e')
const ARROW = '#0a6cf0'
const SHARP = '#0055c4', RIM = '#137038'
// Finer at rims: picked lines in the painted-finer teal, the one pointed at in the list in the stretch arrow's blue.
const PICKED = '#237a6e', TOO_FLAT = '#d0342c'
const climbCols = { covered: new Color(CLIMB_COLOURS.covered), little: new Color(CLIMB_COLOURS.little), lot: new Color(CLIMB_COLOURS.lot), flat: new Color(CLIMB_COLOURS.flat) }
const gapStops = GAP_STOPS.map(([g, c]) => [g, new Color(c)] as const)
function gapColour(g: number, out: Color) {
  if (g <= 0) return out.copy(gapStops[0][1])
  for (let i = 1; i < gapStops.length; i++) {
    const [g1, c1] = gapStops[i], [g0, c0] = gapStops[i - 1]
    if (g <= g1) return out.copy(c0).lerp(c1, (g - g0) / (g1 - g0))
  }
  return out.copy(gapStops[gapStops.length - 1][1])
}
const RENDERER = { toneMapping: NeutralToneMapping, antialias: true }
// Section cuts use per-material clipping planes, which the renderer has to allow.
const allowClipping = ({ gl }: { gl: { localClippingEnabled: boolean } }) => { gl.localClippingEnabled = true }

// The camera of the main view, copied each frame by the Compare view behind the split, so both show the same angle.
const shared = { position: new Vector3(1.55, 1.15, 2.3), quaternion: new Quaternion() }

// marks: bit 1 selected, 2 kept, 4 painted finer, 8 painted coarser. arrow: a stretch direction to draw through the model.
type ModelProps = { view: ViewMesh; frame: Frame; mode: ViewMode; climb?: ClimbFaces | null; picked?: Float32Array | null; thinPicked?: boolean; hovered?: Float32Array | null; flagged?: Float32Array | null; marks?: Uint8Array | null; clipX?: number | null; cells?: Float32Array | null; onPick?: (p: Pick) => void; onHover?: (face: number | null) => void; arrow?: [number, number, number] | null; pipes?: ScaffoldPart[] | null; pipesStale?: boolean }

// The model drawn at unit size about its centre, Z up turned to the view's Y up, as Growth Studio does.
function Model({ view, frame, mode, climb, picked, thinPicked, hovered, flagged, marks, clipX, cells, onPick, onHover, arrow, pipes, pipesStale }: ModelProps) {
  const { center, scale } = frame
  // Each triangle gets its own corners, so it can be shaded flat and coloured on its own.
  const geometry = useMemo(() => {
    const { positions: P, indices: F } = view
    const pos = new Float32Array(F.length * 3)
    for (let i = 0; i < F.length; i++) { pos[3 * i] = P[3 * F[i]]; pos[3 * i + 1] = P[3 * F[i] + 1]; pos[3 * i + 2] = P[3 * F[i] + 2] }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('color', new BufferAttribute(new Float32Array(F.length * 3), 3))
    g.computeVertexNormals()
    return g
  }, [view])
  useLayoutEffect(() => {
    const col = geometry.getAttribute('color') as BufferAttribute, flags = view.flags, gaps = mode === 'gap' ? view.gaps : undefined
    const g = new Color()
    // The Overhang view's faces, worked out once for the view and its key.
    const cl = mode === 'climb' && climb && climb.kind.length === flags.length ? climb : null
    const climbColour = (f: number) => {
      const k = cl!.kind[f]
      if (k === 0) return CLAY
      if (k === 1) return climbCols.covered
      if (k === 3) return climbCols.flat
      return g.copy(climbCols.little).lerp(climbCols.lot, Math.min(1, Math.max(0, cl!.need[f] / Math.max(1e-9, cl!.have[f]) - 1)))
    }
    for (let f = 0; f < flags.length; f++) {
      const m = marks?.[f] ?? 0
      const c = m & 1 ? SELECTED : m & 16 ? SOLID : m & 2 ? KEPT : m & 4 ? FINER : m & 8 ? COARSER : gaps ? gapColour(gaps[f], g) : cl ? climbColour(f) : mode === 'quality' && flags[f] === 2 ? FLAG : mode === 'quality' && flags[f] === 1 ? THIN : CLAY
      for (let k = 0; k < 3; k++) col.setXYZ(3 * f + k, c.r, c.g, c.b)
    }
    col.needsUpdate = true
  }, [geometry, view, mode, marks, climb])
  useEffect(() => () => geometry.dispose(), [geometry])
  // The Cells view's walls, drawn as plain line segments (tens of thousands of them).
  const walls = useMemo(() => {
    if (!cells) return null
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(cells, 3))
    return g
  }, [cells])
  useEffect(() => () => walls?.dispose(), [walls])
  const pairs = (a: Float32Array) => {
    const out: [number, number, number][] = []
    for (let i = 0; i < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]])
    return out
  }
  const sharp = useMemo(() => pairs(view.sharp), [view])
  const rims = useMemo(() => pairs(view.rims), [view])
  const pickedPts = useMemo(() => (picked ? pairs(picked) : []), [picked])
  const hoveredPts = useMemo(() => (hovered ? pairs(hovered) : []), [hovered])
  const flaggedPts = useMemo(() => (flagged ? pairs(flagged) : []), [flagged])
  // A section cuts away everything with x greater than the cut, in the model's own millimetres.
  const planes = useMemo(() => (clipX == null ? [] : [new Plane(new Vector3(-1, 0, 0), (clipX - center[0]) * scale)]), [clipX, center, scale])
  const pick = (kind: Pick['kind']) => (e: ThreeEvent<PointerEvent>) => {
    if (!onPick || e.faceIndex == null) return
    e.stopPropagation()
    const p = e.eventObject.worldToLocal(e.point.clone())
    onPick({ face: e.faceIndex, point: [p.x, p.y, p.z], kind, alt: e.altKey })
  }
  return <group rotation={[-Math.PI / 2, 0, 0]} scale={scale}>
    <group position={[-center[0], -center[1], -center[2]]}>
      <mesh geometry={geometry} onPointerDown={e => { if (onHover && e.faceIndex != null) onHover(e.faceIndex); pick('down')(e) }} onPointerUp={pick('up')} onPointerOut={() => onHover?.(null)}
        onPointerMove={e => { if (e.buttons) pick('move')(e); else if (onHover && e.faceIndex != null) onHover(e.faceIndex) }}>
        <meshStandardMaterial key={`${mode}-${planes.length}-${pipes ? 'ghost' : 'solid'}`} vertexColors flatShading roughness={0.72} metalness={0} side={2}
          clippingPlanes={planes} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} transparent={!!pipes} opacity={pipes ? 0.16 : 1} depthWrite={!pipes} />
      </mesh>
      {pipes && <Pipes parts={pipes} planes={planes} stale={!!pipesStale} />}
      {/* Self-supporting (1.10): the segments still too flat to print, drawn through the pipes. */}
      {flaggedPts.length > 0 && pipes && clipX == null && <Line points={flaggedPts} segments color={TOO_FLAT} lineWidth={4} depthTest={false} renderOrder={10} raycast={() => null} />}
      {mode === 'cells' && walls && <lineSegments geometry={walls} raycast={() => null}>
        <lineBasicMaterial color="#1d2633" transparent opacity={0.75} clippingPlanes={planes} />
      </lineSegments>}
      {(mode === 'triangles' || mode === 'quality') && !pipes && <mesh geometry={geometry} raycast={() => null}>
        <meshBasicMaterial key={planes.length} color="#1d2633" wireframe transparent opacity={0.32} clippingPlanes={planes} />
      </mesh>}
      {sharp.length > 0 && clipX == null && !pipes && <Line points={sharp} segments color={SHARP} lineWidth={1.6} raycast={() => null} />}
      {rims.length > 0 && clipX == null && !pipes && <Line points={rims} segments color={RIM} lineWidth={3.6} raycast={() => null} />}
      {pickedPts.length > 0 && clipX == null && !pipes && <Line points={pickedPts} segments color={PICKED} lineWidth={thinPicked ? 2.4 : 6} raycast={() => null} />}
      {hoveredPts.length > 0 && clipX == null && !pipes && <Line points={hoveredPts} segments color={ARROW} lineWidth={6} raycast={() => null} />}
      {arrow && <StretchArrow d={arrow} center={center} radius={0.62 / scale} scale={scale} positions={view.positions} />}
    </group>
  </group>
}

// A scaffold's pipes, smooth-shaded: one net in clay, or a weave's two nets pale and deep green. Faded when the settings
// or the mesh changed since they were built.
const PIPE_COLOURS = { one: '#c9a27e', two: ['#eef1ec', '#24533f'] }
function Pipes({ parts, planes, stale }: { parts: ScaffoldPart[]; planes: Plane[]; stale: boolean }) {
  const geometries = useMemo(() => parts.map(p => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(p.positions, 3))
    g.setIndex(new BufferAttribute(p.indices, 1))
    g.computeVertexNormals()
    return g
  }), [parts])
  useEffect(() => () => geometries.forEach(g => g.dispose()), [geometries])
  return <>{geometries.map((g, i) => <mesh key={i} geometry={g} raycast={() => null}>
    <meshStandardMaterial key={`${planes.length}-${stale}`} color={parts.length > 1 ? PIPE_COLOURS.two[i] ?? PIPE_COLOURS.one : PIPE_COLOURS.one} roughness={0.5} metalness={0} clippingPlanes={planes} transparent={stale} opacity={stale ? 0.35 : 1} depthWrite={!stale} />
  </mesh>)}</>
}

// The stretch direction: a line beside the model, on the side square to both the direction and the view, so it is
// seen whichever way the camera looks. A head at each end, since a stretch has no sign. It follows the camera as it
// orbits, moving only when the view has turned by more than about 15°.
function StretchArrow({ d, center, radius, scale, positions }: { d: [number, number, number]; center: number[]; radius: number; scale: number; positions: Float32Array }) {
  const camera = useThree(s => s.camera)
  const sideOf = (): [number, number, number] => {
    // The camera seen from the model's centre, in its millimetres: the model group turns Z up to Y up, (x, y, z) to
    // (x, z, −y), scales, and sits with its centre at the origin the camera orbits.
    const c = camera.position, v = [c.x / scale, -c.z / scale, c.y / scale]
    let s = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]]
    if (Math.hypot(s[0], s[1], s[2]) < 1e-6) s = Math.abs(d[2]) < 0.9 ? [d[1], -d[0], 0] : [0, d[2], -d[1]]
    const l = Math.hypot(s[0], s[1], s[2]) || 1
    return [s[0] / l, s[1] / l, s[2] / l]
  }
  const [side, setSide] = useState(sideOf)
  useFrame(() => {
    const n = sideOf()
    if (n[0] * side[0] + n[1] * side[1] + n[2] * side[2] < Math.cos(Math.PI / 12)) setSide(n)
  })
  // Just past the model's outline on that side, so it stays near the model rather than under a panel.
  const reach = useMemo(() => {
    let most = 0
    for (let i = 0; i < positions.length; i += 3) most = Math.max(most, (positions[i] - center[0]) * side[0] + (positions[i + 1] - center[1]) * side[1] + (positions[i + 2] - center[2]) * side[2])
    return most
  }, [positions, center, side])
  const at = (t: number, w = 0): [number, number, number] => [0, 1, 2].map(k => center[k] + d[k] * t + side[k] * (w + reach + 0.12 * radius)) as [number, number, number]
  const head = (t: number) => { const back = t - Math.sign(t) * 0.12 * radius; return [at(t), at(back, 0.07 * radius), at(t), at(back, -0.07 * radius)] }
  return <Line points={[at(-radius), at(radius), ...head(radius), ...head(-radius)]} segments color={ARROW} lineWidth={2.4} raycast={() => null} />
}

// A lamp that follows the camera, a little above and to its right, so the side facing you is always lit.
function Lamp() {
  const lamp = useRef<DirectionalLight>(null)
  useFrame(({ camera }) => {
    if (!lamp.current) return
    lamp.current.position.set(0.6, 0.9, 1).applyQuaternion(camera.quaternion).multiplyScalar(5)
  })
  return <directionalLight ref={lamp} intensity={2.1} />
}

function Framer({ frameKey }: { frameKey: number }) {
  const { camera, size } = useThree()
  const controls = useThree(s => s.controls) as ComponentRef<typeof OrbitControls> | null
  // A tall window shows less width, so the camera backs off until the unit-sized model fits across it too. On wide
  // windows the side panels and the dock cover the view's edges, so it backs off a little more.
  const back = Math.max(1, 1.15 / (size.width / Math.max(1, size.height))) * (size.width >= 900 ? 1.25 : 1)
  useLayoutEffect(() => {
    camera.position.set(1.55 * back, 1.15 * back, 2.3 * back)
    camera.lookAt(0, 0, 0)
    controls?.target.set(0, 0, 0)
    controls?.update()
  }, [frameKey, camera, controls, back])
  useFrame(({ camera: c }) => { shared.position.copy(c.position); shared.quaternion.copy(c.quaternion) })
  return null
}

// Hands the camera, its controls and the canvas to what needs them (looking, 1.15), while it is open.
export type EyeRef = { current: { camera: Camera; controls: ComponentRef<typeof OrbitControls> | null; canvas: HTMLCanvasElement } | null }
function EyeProbe({ eye }: { eye: EyeRef }) {
  const camera = useThree(s => s.camera), controls = useThree(s => s.controls) as ComponentRef<typeof OrbitControls> | null, canvas = useThree(s => s.gl.domElement)
  useLayoutEffect(() => { Object.assign(eye, { current: { camera, controls, canvas } }); return () => { Object.assign(eye, { current: null }) } }, [eye, camera, controls, canvas])
  return null
}

function Follower() {
  useFrame(({ camera }) => { camera.position.copy(shared.position); camera.quaternion.copy(shared.quaternion) })
  return null
}

export function Viewport(props: {
  view: ViewMesh | null; frame: Frame | null; mode: ViewMode; frameKey: number; orbit: boolean
  marks?: Uint8Array | null; clipX?: number | null; cells?: Float32Array | null; onPick?: (p: Pick) => void
  climb?: ClimbFaces | null; picked?: Float32Array | null; thinPicked?: boolean; hovered?: Float32Array | null; flagged?: Float32Array | null
  onHover?: (face: number | null) => void; arrow?: [number, number, number] | null; pipes?: ScaffoldPart[] | null; pipesStale?: boolean; eye?: EyeRef
}) {
  return <Canvas className="stage-canvas" camera={{ position: [1.55, 1.15, 2.3], fov: 40 }} gl={RENDERER} dpr={[1, 2]} onCreated={allowClipping}
    role="img" aria-label="3D view of the model. Drag to orbit, scroll to zoom.">
    <hemisphereLight args={['#ffffff', '#8b95a3', 1.25]} />
    <Lamp />
    {props.view && props.frame && <Model view={props.view} frame={props.frame} mode={props.mode} climb={props.climb} picked={props.picked} thinPicked={props.thinPicked} hovered={props.hovered} flagged={props.flagged} marks={props.marks} clipX={props.clipX} cells={props.cells} onPick={props.onPick} onHover={props.onHover} arrow={props.arrow} pipes={props.pipes} pipesStale={props.pipesStale} />}
    <OrbitControls makeDefault enableDamping={false} enabled={props.orbit} />
    <Framer frameKey={props.frameKey} />
    {props.eye && <EyeProbe eye={props.eye} />}
  </Canvas>
}

// Compare: the model as opened, drawn behind the split with the main view's camera. It takes no input.
export function CompareLayer({ view, frame, mode, split, clipX }: { view: ViewMesh; frame: Frame; mode: ViewMode; split: number; clipX?: number | null }) {
  return <div className="compare-layer" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} aria-hidden="true">
    <Canvas camera={{ position: [1.55, 1.15, 2.3], fov: 40 }} gl={RENDERER} dpr={[1, 2]} onCreated={allowClipping}>
      <hemisphereLight args={['#ffffff', '#8b95a3', 1.25]} />
      <Lamp />
      <Model view={view} frame={frame} mode={mode === 'cells' ? 'shaded' : mode} clipX={clipX} />
      <Follower />
    </Canvas>
  </div>
}
