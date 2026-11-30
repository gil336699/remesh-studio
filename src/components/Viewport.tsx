import { Line, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, Color, type DirectionalLight, NeutralToneMapping } from 'three'
import type { ViewMesh } from '../worker/messages'

export type ViewMode = 'shaded' | 'triangles' | 'quality'

// Colours inside the 3D view. Rims are drawn thicker than sharp edges, and flags darker than thin triangles, so each
// pair also differs without colour (found in the drawing set's grayscale check).
const CLAY = new Color('#e4e0da'), THIN = new Color('#ff9500'), FLAG = new Color('#c4271d')
const SHARP = '#0055c4', RIM = '#137038'
const RENDERER = { toneMapping: NeutralToneMapping, antialias: true }

// The model drawn at unit size about its centre, Z up turned to the view's Y up, as Growth Studio does.
function Model({ view, mode, showLines }: { view: ViewMesh; mode: ViewMode; showLines: boolean }) {
  const { center, scale } = useMemo(() => {
    const P = view.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]) }
    const c = lo.map((l, i) => (l + hi[i]) / 2)
    let r = 0
    for (let i = 0; i < P.length; i += 3) r = Math.max(r, Math.hypot(P[i] - c[0], P[i + 1] - c[1], P[i + 2] - c[2]))
    return { center: c, scale: 1 / (r || 1) }
  }, [view])
  // Each triangle gets its own corners, so it can be shaded flat and coloured on its own in Quality.
  const geometry = useMemo(() => {
    const { positions: P, indices: F, flags } = view
    const pos = new Float32Array(F.length * 3), col = new Float32Array(F.length * 3)
    for (let f = 0; f < F.length / 3; f++) {
      const c = mode === 'quality' && flags[f] === 2 ? FLAG : mode === 'quality' && flags[f] === 1 ? THIN : CLAY
      for (let k = 0; k < 3; k++) {
        const v = F[3 * f + k], o = (3 * f + k) * 3
        pos[o] = P[3 * v]; pos[o + 1] = P[3 * v + 1]; pos[o + 2] = P[3 * v + 2]
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('color', new BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }, [view, mode])
  useEffect(() => () => geometry.dispose(), [geometry])
  const pairs = (a: Float32Array) => {
    const out: [number, number, number][] = []
    for (let i = 0; i < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]])
    return out
  }
  const sharp = useMemo(() => pairs(view.sharp), [view])
  const rims = useMemo(() => pairs(view.rims), [view])
  return <group rotation={[-Math.PI / 2, 0, 0]} scale={scale}>
    <group position={[-center[0], -center[1], -center[2]]}>
      <mesh geometry={geometry}>
        <meshStandardMaterial key={mode} vertexColors flatShading roughness={0.72} metalness={0} side={2}
          polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      {mode !== 'shaded' && <mesh geometry={geometry}>
        <meshBasicMaterial color="#1d2633" wireframe transparent opacity={0.32} />
      </mesh>}
      {showLines && sharp.length > 0 && <Line points={sharp} segments color={SHARP} lineWidth={1.6} />}
      {showLines && rims.length > 0 && <Line points={rims} segments color={RIM} lineWidth={3.6} />}
    </group>
  </group>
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
  // A tall window shows less width, so the camera backs off until the unit-sized model fits across it too.
  const back = Math.max(1, 1.15 / (size.width / Math.max(1, size.height)))
  useLayoutEffect(() => {
    camera.position.set(1.55 * back, 1.15 * back, 2.3 * back)
    camera.lookAt(0, 0, 0)
    controls?.target.set(0, 0, 0)
    controls?.update()
  }, [frameKey, camera, controls, back])
  return null
}

export function Viewport({ view, mode, showLines, frameKey }: { view: ViewMesh | null; mode: ViewMode; showLines: boolean; frameKey: number }) {
  return <Canvas className="stage-canvas" camera={{ position: [1.55, 1.15, 2.3], fov: 40 }} gl={RENDERER} dpr={[1, 2]}
    role="img" aria-label="3D view of the model. Drag to orbit, scroll to zoom.">
    <hemisphereLight args={['#ffffff', '#8b95a3', 1.25]} />
    <Lamp />
    {view && <Model view={view} mode={mode} showLines={showLines} />}
    <OrbitControls makeDefault enableDamping={false} />
    <Framer frameKey={frameKey} />
  </Canvas>
}
