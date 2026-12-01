import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { CircuitLandscape } from './overdrive/CircuitLandscape'
import { landscapeTheme, makeCarModel, roadHeight } from './overdrive/sceneGeometry'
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
  requestedCamera?: CircuitCameraMode
  battlePair?: readonly [string, string]
  onCameraChange?: (mode: CircuitCameraMode) => void
  onSelectDriver?: (id: string) => void
  onUnavailable: () => void
}

const query = '(prefers-reduced-motion: reduce)'
const prefersReducedMotion = () => matchMedia(query).matches
function subscribe(callback: () => void) {
  const media = matchMedia(query)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

export type CircuitCameraMode = 'overview' | 'top' | 'follow' | 'chase' | 'battle' | 'orbit'
type CarTarget = { position: THREE.Vector3; heading: number }
type CarModel = ReturnType<typeof makeCarModel>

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
    position.y = roadHeight + .003
    return { position, heading: onTrack(x, y).heading }
  }
  const origin = geometry.start_line?.xy
  return { samples, closed, locate, origin: origin?.length === 2 && origin.every(Number.isFinite) ? onTrack(origin[0], origin[1]) : null }
}

function Car({ target, model, focusRef, selected, color, radioActive, smooth, seconds, seekRevision, onSelect }: {
  target: CarTarget; model: CarModel
  focusRef?: RefObject<THREE.Group | null>
  color: string; radioActive: boolean; selected: boolean
  smooth: boolean; seconds: number; seekRevision: number
  onSelect?: () => void
}) {
  const mesh = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    if (!focusRef) return
    const car = mesh.current
    focusRef.current = car
    return () => {
      if (focusRef.current === car) focusRef.current = null
    }
  }, [focusRef])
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
  return <group ref={mesh} onClick={onSelect ? event => {
    if (event.delta > 4) return
    event.stopPropagation()
    onSelect()
  } : undefined}>
    {selected && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .003, 0]}>
      <ringGeometry args={[.255, .263, 36]} /><meshBasicMaterial color="#dfff45" />
    </mesh>}
    {radioActive && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .004, 0]}>
      <ringGeometry args={[.281, .292, 30]} /><meshBasicMaterial color="#ebb55d" />
    </mesh>}
    <mesh geometry={model.rubber} castShadow={selected}><meshStandardMaterial color="#1e2123" roughness={.88} /></mesh>
    <mesh geometry={model.carbon}><meshStandardMaterial color="#18212a" roughness={.47} metalness={.32} /></mesh>
    <mesh geometry={model.shell} castShadow={selected}><meshStandardMaterial color={color} roughness={.34} metalness={.22} /></mesh>
    {model.rims && <mesh geometry={model.rims}><meshStandardMaterial color="#757a80" roughness={.43} metalness={.60} /></mesh>}
  </group>
}

function Camera({ view, reduce, model, focusRef, battleRef, seekRevision }: {
  view: CircuitCameraMode; reduce: boolean; model: NonNullable<ReturnType<typeof circuitModel>>
  focusRef: RefObject<THREE.Group | null>; battleRef: RefObject<THREE.Group | null>; seekRevision: number
}) {
  const { camera, size, invalidate } = useThree()
  const points = useRef({
    eye: new THREE.Vector3(),
    look: new THREE.Vector3(),
    aim: new THREE.Vector3(),
    previousView: null as CircuitCameraMode | null,
    previousSeek: seekRevision,
    heading: new THREE.Vector3(),
    side: new THREE.Vector3(),
  })
  const overview = useMemo(() => {
    const normal = new THREE.Vector3(5.2, 10.5, 9.5).normalize()
    const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize()
    const up = normal.clone().cross(right)
    const spanX = Math.max(...model.samples.map((point) => Math.abs(point.dot(right))))
    const spanY = Math.max(...model.samples.map((point) => Math.abs(point.dot(up))))
    const aspect = size.width / Math.max(1, size.height)
    const distance = Math.max(spanY + 1, (spanX + .7) / aspect) / Math.tan(THREE.MathUtils.degToRad(40 / 2))
    return normal.multiplyScalar(distance + 3)
  }, [model, size.height, size.width])
  useLayoutEffect(() => {
    if (view === 'orbit') {
      camera.position.copy(overview)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
    }
    invalidate()
  }, [camera, invalidate, overview, reduce, seekRevision, view])
  useFrame((_, dt) => {
    const { eye, look, aim, heading, side } = points.current
    const initial = !points.current.previousView
    const moved = seekRevision !== points.current.previousSeek
    points.current.previousView = view
    points.current.previousSeek = seekRevision
    if (view === 'orbit') return
    eye.copy(overview)
    look.set(0, 0, 0)
    const car = focusRef.current
    if (view === 'top') {
      const aspect = size.width / Math.max(1, size.height)
      eye.set(0, Math.max(15, 15.8 / aspect), .01)
    } else if (car) {
      const { x, y, z } = car.position
      if (view === 'follow') {
        look.set(x, y + .08, z)
        eye.set(x + .77, y + 1.35, z + 1.02)
      } else if (view === 'chase') {
        heading.set(Math.sin(car.rotation.y), 0, Math.cos(car.rotation.y))
        side.set(heading.z, 0, -heading.x)
        eye.copy(car.position).addScaledVector(heading, -1.03).addScaledVector(side, .14).setY(y + .50)
        look.copy(car.position).addScaledVector(heading, .09).setY(y + .08)
      } else if (view === 'battle' && battleRef.current) {
        const opponent = battleRef.current.position
        const distance = THREE.MathUtils.clamp(car.position.distanceTo(opponent), .1, 6)
        look.copy(car.position).lerp(opponent, .5).setY(y + .08)
        eye.copy(look).addScaledVector(new THREE.Vector3(.52, .94, .79), 1.28 + distance * .95)
      }
    }
    const weight = initial || moved || reduce ? 1 : 1 - Math.exp(-Math.min(dt, .1) * 8)
    camera.position.lerp(eye, weight)
    aim.lerp(look, weight)
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    if (camera.position.distanceToSquared(eye) + aim.distanceToSquared(look) > .000004) invalidate()
  }, -1)
  return view === 'orbit' ? <OrbitControls enablePan={false} enableDamping={!reduce} maxPolarAngle={Math.PI * .46} minDistance={2} maxDistance={Math.max(35, overview.length() + 5)} /> : null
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

function SceneCars({ model, drivers, driverStates, selectedId, focusId, secondId, focusRef, battleRef, radioDriverId, smooth, seconds, seekRevision, onSelectDriver }: {
  model: NonNullable<ReturnType<typeof circuitModel>>; drivers: Driver[]; driverStates: Record<string, DriverState>
  selectedId: string | null; focusId: string | null; secondId?: string
  focusRef: RefObject<THREE.Group | null>; battleRef: RefObject<THREE.Group | null>; radioDriverId?: string | null
  smooth: boolean; seconds: number; seekRevision: number
  onSelectDriver?: (id: string) => void
}) {
  const [detail, simple] = useMemo(() => [makeCarModel(true), makeCarModel(false)], [])
  useEffect(() => () => {
    for (const model of [detail, simple]) Object.values(model).forEach((geometry) => geometry?.dispose())
  }, [detail, simple])
  return drivers.map((driver) => {
    const id = driver.driver_id
    const state = driverStates[id]
    if (!hasPosition(state)) return null
    return <Car key={id} target={model.locate(state.track_x, state.track_y)}
      model={id === focusId || id === secondId ? detail : simple}
      color={teamColor(driver.team_color)} selected={selectedId === id}
      focusRef={focusId === id ? focusRef : secondId === id ? battleRef : undefined}
      radioActive={radioDriverId === id} seconds={seconds} seekRevision={seekRevision} smooth={smooth}
      onSelect={onSelectDriver ? () => onSelectDriver(id) : undefined} />
  })
}

const modes: Array<[CircuitCameraMode, string]> = [
  ['overview', 'Overview'], ['top', 'Top'], ['follow', 'Follow'], ['chase', 'Chase'], ['battle', 'Battle'], ['orbit', 'Orbit'],
]

export function Circuit3D({
  geometry, drivers, driverStates, selectedId, radioDriverId, playing, seconds, seekRevision = 0,
  requestedCamera, battlePair, onCameraChange, onSelectDriver, onUnavailable,
}: Circuit3DProps) {
  const [choice, setChoice] = useState<{ request: CircuitCameraMode | undefined; mode: CircuitCameraMode }>(
    { request: requestedCamera, mode: requestedCamera ?? 'orbit' },
  )
  if (choice.request !== requestedCamera) setChoice({ request: requestedCamera, mode: requestedCamera ?? 'overview' })
  const focusRef = useRef<THREE.Group>(null)
  const battleRef = useRef<THREE.Group>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const reduce = useSyncExternalStore(subscribe, prefersReducedMotion)
  const model = useMemo(() => circuitModel(geometry), [geometry])
  const layout = (geometry as CircuitGeometry & { layout_id?: string }).layout_id
  const theme = useMemo(() => landscapeTheme(layout), [layout])
  if (!model) return <CanvasUnavailable onUnavailable={onUnavailable} />
  const effectivePair = battlePair ?? undefined
  const selection = selectedId ? driverStates[selectedId] : undefined
  const canFollow = hasPosition(selection)
  const canBattle = effectivePair && effectivePair[0] !== effectivePair[1]
    && effectivePair.every((id) => hasPosition(driverStates[id]))
  const unavailable = (mode: CircuitCameraMode) => (mode === 'battle' && !canBattle)
    || ((mode === 'follow' || mode === 'chase') && !canFollow)
  const view = unavailable(choice.mode) ? 'overview' : choice.mode
  const focusId = view === 'battle' && effectivePair ? effectivePair[0] : selectedId
  const secondId = view === 'battle' ? effectivePair?.[1] : undefined
  const selected = drivers.find(({ driver_id }) => driver_id === focusId)
  const focusedLocation = focusId ? driverStates[focusId] : undefined
  const hasFocus = hasPosition(focusedLocation)
  return <div className="circuit3d" aria-label="3D circuit view" data-camera={view}>
    <div className="circuit3d-toolbar" role="group" aria-label="Camera">
      {modes.map(([mode, label]) => <button key={mode} type="button" className="circuit3d-btn"
        title={mode === 'battle' ? 'Frame the two drivers selected in Battle mode' : undefined}
        aria-pressed={view === mode} disabled={unavailable(mode)} onClick={() => {
          setChoice({ request: requestedCamera, mode })
          onCameraChange?.(mode)
        }}>{label}</button>)}
    </div>
    <Canvas className="circuit3d-canvas" frameloop={playing ? 'always' : 'demand'} dpr={[1, 1.3]} shadows="percentage"
      camera={{ position: [7, 11, 11], fov: 40, near: .04, far: 120 }}
      fallback={<p className="circuit3d-loading">3D requires canvas support.</p>}>
      <color attach="background" args={[theme.sky]} />
      <fog attach="fog" args={[theme.sky, 15, 42]} />
      <hemisphereLight args={['#e8f1f7', '#596948', 1.55]} />
      <directionalLight color="#fff1c2" position={[-7, 6, 5]} intensity={2.35} castShadow
        shadow-mapSize-width={1024} shadow-mapSize-height={1024}
        shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8} shadow-normalBias={.013} />
      <directionalLight color="#aac4ff" position={[3, 3, -6]} intensity={.53} />
      <Camera view={view} reduce={reduce} model={model} focusRef={focusRef} battleRef={battleRef} seekRevision={seekRevision} />
      <SelectedLabel carRef={focusRef} labelRef={labelRef} />
      <ContextMonitor onUnavailable={onUnavailable} />
      <CircuitLandscape track={model} theme={theme} />
      <SceneCars model={model} drivers={drivers} driverStates={driverStates} selectedId={selectedId} focusId={focusId}
        secondId={secondId} focusRef={focusRef} battleRef={battleRef} radioDriverId={radioDriverId} smooth={playing && !reduce}
        seconds={seconds} seekRevision={seekRevision} onSelectDriver={onSelectDriver} />
    </Canvas>
    {hasFocus && selected && <span ref={labelRef} className="circuit3d-car-label"
      style={{ borderColor: teamColor(selected.team_color) }} aria-hidden="true">{selected.acronym}</span>}
    <div className="circuit3d-hud">
      <p className="circuit3d-caption" title={geometry.source}>Schematic width and elevation</p>
      <p className="circuit3d-disclosure">Stylized reconstruction</p>
      {selected && <p className="circuit3d-focus"><span className="circuit3d-driver-label">{selected.acronym}</span>
        <span>{!hasFocus ? 'Location unavailable'
          : focusedLocation.location_quality === 'measured' ? 'Measured XY'
          : focusedLocation.location_quality === 'estimated' ? 'Estimated XY' : 'Source XY'}</span>
      </p>}
    </div>
  </div>
}
