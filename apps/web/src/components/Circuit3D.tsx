import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { apexMotion } from '@/lib/apex-motion'
import type { CircuitGeometry } from '@/lib/circuit-geometry'
import './Circuit3D.css'

type Driver = { driver_id: string; acronym: string; team_color: string }
type DriverState = { track_x: number | null; track_y: number | null; location_quality?: 'measured' | 'estimated' | null }
export type Circuit3DProps = {
  geometry: CircuitGeometry
  drivers: Driver[]
  driverStates: Record<string, DriverState>
  selectedId: string | null
  radioDriverId?: string | null
  playing: boolean
  seconds: number
  seekRevision?: number
  onUnavailable: () => void
}

const query = '(prefers-reduced-motion: reduce)'
const prefersReducedMotion = () => matchMedia(query).matches
function subscribe(callback: () => void) {
  const media = matchMedia(query)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

type CameraMode = 'orbit' | 'top' | 'follow'
type CarTarget = { position: THREE.Vector3; heading: number }
const roadHeight = .085

function hasPosition(state: DriverState | undefined): state is DriverState & { track_x: number; track_y: number } {
  return state?.track_x != null && state.track_y != null
    && Number.isFinite(state.track_x) && Number.isFinite(state.track_y)
}

function teamColor(color: string) {
  return /^[a-f\d]{6}$/i.test(color) ? `#${color}` : '#b1c4cb'
}

function circuitModel(geometry: CircuitGeometry) {
  const points = geometry.centerline_xy
  if (points.length < 3 || points.some((point) => point.length !== 2 || !point.every(Number.isFinite))) return null
  const minX = Math.min(...points.map((p) => p[0])), maxX = Math.max(...points.map((p) => p[0]))
  const minY = Math.min(...points.map((p) => p[1])), maxY = Math.max(...points.map((p) => p[1]))
  const extent = Math.max(maxX - minX, maxY - minY)
  if (!extent) return null
  const project = (x: number, y: number) => new THREE.Vector3(
    (x - (minX + maxX) / 2) * 10 / extent, 0, ((minY + maxY) / 2 - y) * 10 / extent,
  )
  const closed = geometry.closed !== false
  const knots = points.map(([x, y]) => project(x, y)).filter((point, i, projected) => !i || !point.equals(projected[i - 1]))
  if (closed && knots[0].equals(knots[knots.length - 1])) knots.pop()
  if (knots.length < 3) return null
  const spline = new THREE.CatmullRomCurve3(knots, closed, 'centripetal')
  const samples = spline.getSpacedPoints(384)
  function onTrack(x: number, y: number) {
    const point = project(x, y)
    let bestX = samples[0].x
    let bestZ = samples[0].z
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
      bestX = px
      bestZ = pz
      heading = Math.atan2(dx, dz)
      distance = squared
    }
    return { position: new THREE.Vector3(bestX, .15, bestZ), heading }
  }
  function locate(x: number, y: number): CarTarget {
    const position = project(x, y)
    position.y = roadHeight + .09
    return { position, heading: onTrack(x, y).heading }
  }
  const origin = geometry.start_line?.xy
  return { samples, closed, locate, origin: origin?.length === 2 && origin.every(Number.isFinite) ? onTrack(origin[0], origin[1]) : null }
}

function roadGeometry(model: NonNullable<ReturnType<typeof circuitModel>>, offsets: [number, number], heights: [number, number]) {
  const points: number[] = [], triangles: number[] = []
  const { samples, closed } = model
  const last = samples.length - 1
  samples.forEach((point, i) => {
    const before = samples[i === 0 ? (closed ? last - 1 : 0) : i - 1]
    const after = samples[i === last ? (closed ? 1 : last) : i + 1]
    const normal = new THREE.Vector2(after.z - before.z, before.x - after.x).normalize()
    offsets.forEach((offset, side) => {
      points.push(point.x + offset * normal.x, heights[side], point.z + offset * normal.y)
    })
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
  const surfaces = useMemo(() => [
    { offsets: [-.205, .205], heights: [.005, .005], color: '#222e39' },
    { offsets: [-.205, -.17], heights: [.005, roadHeight], color: '#2a3641' },
    { offsets: [.17, .205], heights: [roadHeight, .005], color: '#344653' },
    { offsets: [-.17, .17], heights: [roadHeight, roadHeight], color: '#33414d' },
    { offsets: [-.17, -.158], heights: [roadHeight + .002, roadHeight + .002], color: '#778895' },
    { offsets: [.158, .17], heights: [roadHeight + .002, roadHeight + .002], color: '#778895' },
  ].map(({ offsets, heights, color }) => ({
    shape: roadGeometry(model, [offsets[0], offsets[1]], [heights[0], heights[1]]), color,
  })), [model])
  useEffect(() => () => surfaces.forEach(({ shape }) => shape.dispose()), [surfaces])
  return <>
    {surfaces.map(({ shape, color }, i) => <mesh key={i} geometry={shape}>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} />
    </mesh>)}
    {model.origin && <group position={[model.origin.position.x, roadHeight + .004, model.origin.position.z]} rotation={[0, model.origin.heading, 0]}>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(i % 6 - 2.5) * .051, 0, (Math.floor(i / 6) - .5) * .029]}>
          <planeGeometry args={[.051, .029]} />
          <meshBasicMaterial color={(i + Math.floor(i / 6)) % 2 ? '#e3e8ec' : '#15202a'} />
        </mesh>
      ))}
    </group>}
  </>
}

function carBody(parts: Array<[number, number, number, number, number, number]>) {
  const boxes = parts.map(([width, height, length, x, y, z]) =>
    new THREE.BoxGeometry(width, height, length).translate(x, y, z))
  const body = mergeGeometries(boxes)
  boxes.forEach((box) => box.dispose())
  return body
}

function Car({ target, body, chassis, selectedCarRef, color, radioActive, smooth, seconds, seekRevision }: {
  target: CarTarget; body: THREE.BufferGeometry; chassis: THREE.BufferGeometry
  selectedCarRef?: RefObject<THREE.Group | null>
  color: string; radioActive: boolean
  smooth: boolean; seconds: number; seekRevision: number
}) {
  const mesh = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    if (!selectedCarRef) return
    const car = mesh.current
    selectedCarRef.current = car
    return () => {
      if (selectedCarRef.current === car) selectedCarRef.current = null
    }
  }, [selectedCarRef])
  const invalidate = useThree((state) => state.invalidate)
  const previous = useRef<{ seconds: number; seekRevision: number } | undefined>(undefined)
  useLayoutEffect(() => {
    if (!mesh.current) return
    const prior = previous.current
    if (!smooth || !prior || seekRevision !== prior.seekRevision || seconds < prior.seconds || seconds - prior.seconds > 4) {
      mesh.current.position.copy(target.position)
      mesh.current.rotation.y = target.heading
      invalidate()
    }
    previous.current = { seconds, seekRevision }
  }, [invalidate, seconds, seekRevision, smooth, target])
  useFrame((_, delta) => {
    const car = mesh.current
    if (!car || !smooth) return
    const alpha = 1 - Math.exp(-delta * 20)
    car.position.lerp(target.position, alpha)
    const difference = Math.atan2(Math.sin(target.heading - car.rotation.y), Math.cos(target.heading - car.rotation.y))
    car.rotation.y += difference * alpha
  }, -2)
  return <group ref={mesh}>
    {selectedCarRef && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.048, 0]}>
      <ringGeometry args={[.235, .249, 28]} /><meshBasicMaterial color="#e7eef3" />
    </mesh>}
    {radioActive && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.045, 0]}>
      <ringGeometry args={[.27, .289, 28]} /><meshBasicMaterial color="#f4c430" />
    </mesh>}
    <mesh geometry={chassis}><meshBasicMaterial color="#111820" /></mesh>
    <mesh geometry={body}><meshStandardMaterial color={color} roughness={.7} /></mesh>
  </group>
}

function Camera({ view, reduce, samples, selectedCarRef, selectedId }: {
  view: CameraMode; reduce: boolean; samples: THREE.Vector3[]
  selectedCarRef: RefObject<THREE.Group | null>; selectedId: string | null
}) {
  const { camera, size, invalidate } = useThree()
  const target = useMemo(() => view === 'top' ? new THREE.Vector3(0, 17, .01) : new THREE.Vector3(7, 11, 11), [view])
  const lookAt = useMemo(() => new THREE.Vector3(), [])
  const targetZoom = useMemo(() => {
    if (view === 'follow') return Math.min(size.width / 4.4, size.height / 3.6)
    const normal = target.clone().normalize()
    const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize()
    const up = normal.clone().cross(right)
    const halfWidth = Math.max(...samples.map((point) => Math.abs(point.dot(right))))
    const halfHeight = Math.max(...samples.map((point) => Math.abs(point.dot(up))))
    return Math.min(size.width / (2 * halfWidth + 2), size.height / (2 * halfHeight + 2.4))
  }, [samples, size.height, size.width, target, view])
  const transition = useRef<{ from: THREE.Vector3; elapsed: number } | null>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    Object.assign(camera, { zoom: targetZoom })
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, invalidate, targetZoom])
  useLayoutEffect(() => {
    if (!opened.current || reduce || view === 'follow') {
      transition.current = null
      camera.position.copy(target)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      opened.current = true
    } else {
      transition.current = { from: camera.position.clone(), elapsed: 0 }
    }
    invalidate()
  }, [camera, invalidate, reduce, selectedId, target, view])
  useFrame((_, dt) => {
    const car = selectedCarRef.current
    if (view === 'follow' && car) {
      const { x, y, z } = car.position
      lookAt.set(x, y, z)
      camera.position.set(x + 3.6, y + 6.2, z + 5.8)
      camera.lookAt(lookAt)
      camera.updateMatrixWorld()
      return
    }
    const current = transition.current
    if (!current) return
    current.elapsed += dt
    const fraction = Math.min(1, current.elapsed / apexMotion.workspace.duration)
    camera.position.lerpVectors(current.from, target, 1 - (1 - fraction) ** 3)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    if (fraction === 1) transition.current = null
    else invalidate()
  }, -1)
  return view === 'orbit' ? <OrbitControls enablePan={false} enableDamping={!reduce} maxPolarAngle={Math.PI * .45} /> : null
}

function SelectedLabel({ carRef, labelRef }: {
  carRef: RefObject<THREE.Group | null>; labelRef: RefObject<HTMLSpanElement | null>
}) {
  const point = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const label = labelRef.current
    const car = carRef.current
    if (!label || !car) return
    camera.updateMatrixWorld()
    const { x: carX, y: carY, z: carZ } = car.position
    point.set(carX, carY + .18, carZ).project(camera)
    const x = (point.x + 1) * size.width / 2
    const y = (1 - point.y) * size.height / 2
    label.style.visibility = 'visible'
    label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`
  })
  return null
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

function SceneCars({ model, drivers, driverStates, selectedId, selectedCarRef, radioDriverId, smooth, seconds, seekRevision }: {
  model: NonNullable<ReturnType<typeof circuitModel>>; drivers: Driver[]; driverStates: Record<string, DriverState>
  selectedId: string | null; selectedCarRef: RefObject<THREE.Group | null>; radioDriverId?: string | null
  smooth: boolean; seconds: number; seekRevision: number
}) {
  const [body, chassis] = useMemo(() => [
    carBody([
      [.115, .082, .26, 0, 0, -.025], [.061, .051, .20, 0, -.009, .08],
      [.198, .028, .05, 0, -.020, .166], [.188, .03, .045, 0, .047, -.151],
    ]),
    carBody([
      [.063, .031, .084, 0, .048, .021],
      [.047, .078, .08, -.083, -.016, .108], [.047, .078, .08, .083, -.016, .108],
      [.047, .086, .095, -.086, -.016, -.102], [.047, .086, .095, .086, -.016, -.102],
    ]),
  ], [])
  useEffect(() => () => { body.dispose(); chassis.dispose() }, [body, chassis])
  return drivers.map((driver) => {
    const state = driverStates[driver.driver_id]
    if (!hasPosition(state)) return null
    return <Car key={driver.driver_id} target={model.locate(state.track_x, state.track_y)}
      body={body} chassis={chassis}
      color={teamColor(driver.team_color)}
      selectedCarRef={selectedId === driver.driver_id ? selectedCarRef : undefined}
      radioActive={radioDriverId === driver.driver_id} seconds={seconds} seekRevision={seekRevision} smooth={smooth} />
  })
}

export function Circuit3D({ geometry, drivers, driverStates, selectedId, radioDriverId, playing, seconds, seekRevision = 0, onUnavailable }: Circuit3DProps) {
  const [requestedView, setView] = useState<CameraMode>('orbit')
  const selectedCarRef = useRef<THREE.Group>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const reduce = useSyncExternalStore(subscribe, prefersReducedMotion)
  const model = useMemo(() => circuitModel(geometry), [geometry])
  if (!model) return <CanvasUnavailable onUnavailable={onUnavailable} />
  const selected = drivers.find(({ driver_id }) => driver_id === selectedId)
  const focusedLocation = selected ? driverStates[selected.driver_id] : undefined
  const canFollow = hasPosition(focusedLocation)
  const view = requestedView === 'follow' && !canFollow ? 'orbit' : requestedView
  const modes: Array<[CameraMode, string]> = [['orbit', 'Orbit'], ['top', 'Top'], ['follow', 'Follow']]
  return <div className="circuit3d" aria-label="3D circuit view">
    <div className="circuit3d-toolbar" role="group" aria-label="Camera">
      {modes.map(([mode, label]) => <button key={mode} type="button" className="circuit3d-btn"
        aria-pressed={view === mode} disabled={mode === 'follow' && !canFollow} onClick={() => setView(mode)}>{label}</button>)}
    </div>
    <Canvas className="circuit3d-canvas" frameloop={playing ? 'always' : 'demand'} orthographic dpr={[1, 1.5]} camera={{ position: [7, 11, 11] }}
      fallback={<p>3D requires canvas support.</p>}>
      <color attach="background" args={['#10151d']} />
      <fog attach="fog" args={['#10151d', 18, 34]} />
      <ambientLight intensity={1.65} />
      <directionalLight position={[3, 7, 6]} intensity={1.4} />
      <gridHelper args={[36, 36, '#26313e', '#1d2834']} position={[0, -.11, 0]} />
      <Camera view={view} reduce={reduce} samples={model.samples} selectedCarRef={selectedCarRef} selectedId={view === 'follow' ? selectedId : null} />
      <SelectedLabel carRef={selectedCarRef} labelRef={labelRef} />
      <ContextMonitor onUnavailable={onUnavailable} />
      <Track model={model} />
      <SceneCars model={model} drivers={drivers} driverStates={driverStates} selectedId={selectedId}
        selectedCarRef={selectedCarRef} radioDriverId={radioDriverId} smooth={playing && !reduce}
        seconds={seconds} seekRevision={seekRevision} />
    </Canvas>
    {canFollow && selected && <span ref={labelRef} className="circuit3d-car-label"
      style={{ borderColor: teamColor(selected.team_color) }} aria-hidden="true">{selected.acronym}</span>}
    <div className="circuit3d-hud">
      <p className="circuit3d-caption" title={geometry.source}>Schematic width and elevation</p>
      {selected && <p className="circuit3d-focus"><span className="circuit3d-driver-label">{selected.acronym}</span>
        <span>{!canFollow ? 'Location unavailable'
          : focusedLocation.location_quality === 'measured' ? 'Measured XY'
          : focusedLocation.location_quality === 'estimated' ? 'Estimated XY' : 'Source XY'}</span>
      </p>}
    </div>
  </div>
}
