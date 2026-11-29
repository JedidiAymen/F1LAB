import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { CircuitGeometry } from '@/lib/circuit-geometry'
import './Circuit3D.css'

type Driver = { driver_id: string; acronym: string; team_color: string }
type DriverState = { track_x: number | null; track_y: number | null }
export type Circuit3DProps = {
  geometry: CircuitGeometry
  drivers: Driver[]
  driverStates: Record<string, DriverState>
  selectedId: string | null
  playing: boolean
  seconds: number
  onUnavailable: () => void
}

const query = '(prefers-reduced-motion: reduce)'
const prefersReducedMotion = () => matchMedia(query).matches
function subscribe(callback: () => void) {
  const media = matchMedia(query)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

function circuitModel(geometry: CircuitGeometry) {
  const points = geometry.centerline_xy
  if (points.length < 3 || points.some((point) => point.length !== 2 || !point.every(Number.isFinite))) return null
  const minX = Math.min(...points.map((p) => p[0])), maxX = Math.max(...points.map((p) => p[0]))
  const minY = Math.min(...points.map((p) => p[1])), maxY = Math.max(...points.map((p) => p[1]))
  const extent = Math.max(maxX - minX, maxY - minY)
  if (!extent) return null
  const project = (x: number, y: number) => new THREE.Vector3(
    (x - (minX + maxX) / 2) * 10 / extent, 0, (y - (minY + maxY) / 2) * 10 / extent,
  )
  const spline = new THREE.CatmullRomCurve3(points.map(([x, y]) => project(x, y)), geometry.closed !== false, 'centripetal')
  const samples = spline.getSpacedPoints(384)
  function onTrack(x: number, y: number) {
    const point = project(x, y)
    let nearest = samples[0]
    let heading = 0
    let distance = Infinity
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i], dx = b.x - a.x, dz = b.z - a.z
      const length = dx * dx + dz * dz
      if (length === 0) continue
      const t = THREE.MathUtils.clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / length, 0, 1)
      const px = a.x + t * dx, pz = a.z + t * dz
      const squared = (point.x - px) ** 2 + (point.z - pz) ** 2
      if (squared >= distance) continue
      nearest = new THREE.Vector3(px, 0.15, pz)
      heading = Math.atan2(dx, dz)
      distance = squared
    }
    return { position: nearest, heading }
  }
  const origin = geometry.start_line?.xy
  return { samples, onTrack, origin: origin?.length === 2 ? onTrack(origin[0], origin[1]) : null }
}

function roadGeometry(samples: THREE.Vector3[], left: number, right: number, height: number) {
  const points: number[] = [], triangles: number[] = []
  samples.forEach((point, i) => {
    const before = samples[Math.max(0, i - 1)], after = samples[Math.min(samples.length - 1, i + 1)]
    const normal = new THREE.Vector2(after.z - before.z, before.x - after.x).normalize()
    for (const offset of [left, right]) points.push(point.x + offset * normal.x, height, point.z + offset * normal.y)
    const j = i * 2
    if (i) triangles.push(j - 2, j, j - 1, j - 1, j, j + 1)
  })
  const result = new THREE.BufferGeometry()
  result.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  result.setIndex(triangles)
  result.computeVertexNormals()
  return result
}

function Track({ model }: { model: NonNullable<ReturnType<typeof circuitModel>> }) {
  const shapes = useMemo(() => [
    roadGeometry(model.samples, -.23, .23, .01),
    roadGeometry(model.samples, -.18, .18, .025),
    roadGeometry(model.samples, -.012, .012, .035),
  ], [model])
  useEffect(() => () => shapes.forEach((shape) => shape.dispose()), [shapes])
  return <>
    {shapes.map((shape, i) => <mesh key={i} geometry={shape}>
      <meshBasicMaterial color={['#aaa5ad', '#44434b', '#a6a1a8'][i]} side={THREE.DoubleSide} />
    </mesh>)}
    {model.origin && <mesh position={[model.origin.position.x, .045, model.origin.position.z]} rotation={[0, model.origin.heading, 0]}>
      <boxGeometry args={[.34, .02, .06]} /><meshBasicMaterial color="#ff9f8f" />
    </mesh>}
  </>
}

function Car({ target, color, selected, smooth, seconds }: {
  target: { position: THREE.Vector3; heading: number }; color: string
  selected: boolean; smooth: boolean; seconds: number
}) {
  const mesh = useRef<THREE.Group>(null)
  const previous = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (!mesh.current) return
    if (!smooth || previous.current === undefined || seconds < previous.current || seconds - previous.current > 4) {
      mesh.current.position.copy(target.position)
      mesh.current.rotation.y = target.heading
    }
    previous.current = seconds
  }, [seconds, smooth, target])
  useFrame((_, delta) => {
    const car = mesh.current
    if (!car) return
    const alpha = 1 - Math.exp(-delta * 20)
    car.position.lerp(target.position, alpha)
    const difference = Math.atan2(Math.sin(target.heading - car.rotation.y), Math.cos(target.heading - car.rotation.y))
    car.rotation.y += difference * alpha
  })
  return <group ref={mesh} scale={selected ? 1.18 : 1}>
    <mesh><boxGeometry args={[.15, .10, .37]} /><meshStandardMaterial color={color} /></mesh>
    <mesh position={[0, -.02, .16]}><boxGeometry args={[.26, .065, .072]} /><meshBasicMaterial color={selected ? '#fff0e4' : color} /></mesh>
    <mesh position={[0, -.015, -.15]}><boxGeometry args={[.25, .086, .09]} /><meshStandardMaterial color={color} /></mesh>
    <mesh position={[0, .043, .012]}><boxGeometry args={[.075, .06, .14]} /><meshBasicMaterial color="#13202b" /></mesh>
  </group>
}

function Camera({ view, reduce }: { view: 'top' | 'orbit'; reduce: boolean }) {
  const { camera, size } = useThree()
  const target = useMemo(() => view === 'top' ? new THREE.Vector3(0, 17, .01) : new THREE.Vector3(7, 11, 11), [view])
  const transition = useRef<{ from: THREE.Vector3; elapsed: number } | null>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    Object.assign(camera, { zoom: Math.min(size.width, size.height) / 12.3 })
    camera.updateProjectionMatrix()
  }, [camera, size.height, size.width])
  useLayoutEffect(() => {
    if (!opened.current || reduce) {
      camera.position.copy(target)
      camera.lookAt(0, 0, 0)
      opened.current = true
    } else {
      transition.current = { from: camera.position.clone(), elapsed: 0 }
    }
  }, [camera, reduce, target])
  useFrame((_, dt) => {
    const current = transition.current
    if (!current) return
    current.elapsed += dt
    const fraction = Math.min(1, current.elapsed / .4)
    camera.position.lerpVectors(current.from, target, 1 - (1 - fraction) ** 3)
    camera.lookAt(0, 0, 0)
    if (fraction === 1) transition.current = null
  })
  return view === 'orbit' && !reduce ? <OrbitControls enablePan={false} maxPolarAngle={Math.PI * .45} /> : null
}

function ContextMonitor({ onUnavailable }: { onUnavailable: () => void }) {
  const { gl } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    canvas.addEventListener('webglcontextlost', onUnavailable)
    return () => canvas.removeEventListener('webglcontextlost', onUnavailable)
  }, [gl, onUnavailable])
  return null
}

function CanvasUnavailable({ onUnavailable }: { onUnavailable: () => void }) {
  useEffect(() => { onUnavailable() }, [onUnavailable])
  return null
}

export function Circuit3D({ geometry, drivers, driverStates, selectedId, playing, seconds, onUnavailable }: Circuit3DProps) {
  const [view, setView] = useState<'top' | 'orbit'>('orbit')
  const reduce = useSyncExternalStore(subscribe, prefersReducedMotion)
  const model = useMemo(() => circuitModel(geometry), [geometry])
  if (!model) return <CanvasUnavailable onUnavailable={onUnavailable} />
  const selected = drivers.find(({ driver_id }) => driver_id === selectedId)
  const focusedLocation = selected ? driverStates[selected.driver_id] : undefined
  return <div className="circuit3d" aria-label="3D circuit view">
    <div className="circuit3d-toolbar" role="group" aria-label="Camera">
      <button type="button" className="circuit3d-btn" aria-pressed={view === 'orbit'} onClick={() => setView('orbit')}>Orbit</button>
      <button type="button" className="circuit3d-btn" aria-pressed={view === 'top'} onClick={() => setView('top')}>Top</button>
    </div>
    <Canvas className="circuit3d-canvas" orthographic dpr={[1, 1.5]} camera={{ position: [7, 11, 11] }}
      fallback={<p>3D requires canvas support.</p>}>
      <color attach="background" args={['#1b1c22']} />
      <fog attach="fog" args={['#1b1c22', 25, 52]} />
      <ambientLight intensity={1.65} />
      <directionalLight position={[3, 7, 6]} intensity={1.4} />
      <gridHelper args={[36, 36, '#474750', '#34343d']} position={[0, -.11, 0]} />
      <Camera view={view} reduce={reduce} />
      <ContextMonitor onUnavailable={onUnavailable} />
      <Track model={model} />
      {drivers.map((driver) => {
        const state = driverStates[driver.driver_id]
        if (state?.track_x == null || state.track_y == null) return null
        return <Car key={driver.driver_id} target={model.onTrack(state.track_x, state.track_y)}
          color={/^[a-f\d]{6}$/i.test(driver.team_color) ? `#${driver.team_color}` : '#b1c4cb'}
          selected={selectedId === driver.driver_id} seconds={seconds} smooth={playing && !reduce} />
      })}
    </Canvas>
    <p className="circuit3d-caption">Estimated circuit and car positions</p>
    {selected && <p className="circuit3d-focus"><span className="circuit3d-driver-label">{selected.acronym}</span>
      {focusedLocation?.track_x == null || focusedLocation.track_y == null ? ' Location unavailable' : ' Highlighted on track'}
    </p>}
  </div>
}
