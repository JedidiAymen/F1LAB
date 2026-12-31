import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { CircuitWorld } from './overdrive/CircuitWorld'
import { FRONT_AXLE, makeCarParts, makeCompoundBand, makeLiveryTexture, makeWheel, REAR_AXLE, TYRE_RADIUS, type CarParts } from './overdrive/carModel'
import { buildLayout, placeCameras, toScene, type Layout } from './overdrive/trackScene'
import { compoundColors, liveryFor } from '@/lib/liveries'
import { TrackPath, type CarSample, type RaceMotion, type TrackPose } from '@/lib/motion'
import './Circuit3D.css'

type Driver = { driver_id: string; number: number; acronym: string; team: string; team_color: string }
type DriverState = { position: number | null; tyre_compound: string | null; retired: boolean }
export type CircuitCameraMode = 'tv' | 'overview' | 'top' | 'follow' | 'chase' | 'onboard' | 'battle' | 'orbit'
export type Circuit3DProps = {
  motion: RaceMotion
  drivers: Driver[]
  season?: number
  driverStates: Record<string, DriverState | undefined>
  selectedId: string | null
  radioDriverId?: string | null
  playing: boolean
  /** Reads the one replay clock at render time. */
  getSeconds: () => number
  /** Committed clock time; a change redraws a paused scene. */
  seconds: number
  seekRevision?: number
  trackStatus?: string
  wet?: boolean
  simulated?: boolean
  requestedCamera?: CircuitCameraMode
  battlePair?: readonly [string, string]
  onCameraChange?: (mode: CircuitCameraMode) => void
  onSelectDriver?: (id: string) => void
  onUnavailable: () => void
}

const query = '(prefers-reduced-motion: reduce)'
function subscribe(callback: () => void) {
  const media = matchMedia(query)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}
const reducedMotion = () => matchMedia(query).matches

type LiveCar = CarSample & { visible: boolean; position: THREE.Vector3; heading: number; pitch: number; scale: number; wheel: number; steer: number }
type Live = Record<string, LiveCar>
const newCar = (): LiveCar => ({ s: 0, d: 0, speedMps: 0, accel: 0, visible: false, position: new THREE.Vector3(), heading: 0, pitch: 0, scale: 1, wheel: 0, steer: 0 })
const wide = (view: CircuitCameraMode) => view === 'overview' || view === 'top' || view === 'orbit'

/** Samples every car once per frame before cameras and labels read the result. */
function Director({ motion, layout, drivers, live, getSeconds, view, focusId }: {
  focusId: string | null; motion: RaceMotion; layout: Layout; drivers: Driver[]; live: Live; getSeconds: () => number; view: CircuitCameraMode
}) {
  const pose = useMemo<TrackPose>(() => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }), [])
  useFrame(({ camera }) => {
    const seconds = getSeconds()
    const { path, count, step, left, right, pit } = layout
    const shown: LiveCar[] = []
    for (const driver of drivers) {
      const car = live[driver.driver_id]
      car.visible = motion.sample(driver.driver_id, seconds, car)
      if (!car.visible) continue
      const i = Math.round(((car.s % path.length) + path.length) % path.length / step) % count
      // Position noise can exceed the road, so keep cars on asphalt unless they are in the pit lane.
      const lane = pit ? ((i - pit.start) % count + count) % count : Infinity
      const inLane = pit !== null && lane < pit.offsets.length && car.d * pit.side > 6 && car.speedMps < 26
      car.d = inLane ? pit!.offsets[lane] : THREE.MathUtils.clamp(car.d, right[i] + 1.15, left[i] - 1.15)
      shown.push(car)
    }
    // Cars closer than a length are drawn side by side instead of overlapping.
    shown.sort((a, b) => a.s % path.length - b.s % path.length)
    for (let k = 1; k < shown.length; k++) {
      const a = shown[k - 1], b = shown[k]
      const gap = b.s % path.length - a.s % path.length
      if (gap < 6.4 && Math.abs(a.d - b.d) < 2.2) {
        const push = (2.2 - Math.abs(a.d - b.d)) / 2 * THREE.MathUtils.smoothstep(6.4 - gap, 0, 1.4)
        const direction = a.d >= b.d ? 1 : -1
        a.d += push * direction
        b.d -= push * direction
      }
    }
    for (const [driverId, car] of Object.entries(live)) {
      if (!car.visible) continue
      path.at(car.s, car.d, pose)
      toScene(pose, car.position)
      car.heading = Math.atan2(pose.tx, -pose.ty)
      car.pitch = -Math.atan(pose.slope)
      car.wheel = car.s / TYRE_RADIUS
      car.steer = THREE.MathUtils.clamp(path.curvature(car.s + 3, 6) * 3.6 * 1.3, -.34, .34)
      // Wide views enlarge cars so they stay readable. Close views are always 1:1.
      const distance = camera.position.distanceTo(car.position)
      if (wide(view)) car.position.y += 3
      // A following car must not fill the lens of the chase camera.
      if (view === 'chase' && driverId !== focusId && distance < 4.6) car.visible = false
      car.scale = wide(view) ? Math.max(1, distance * (view === 'top' ? .0052 : .0058)) : 1
    }
  }, -3)
  return null
}

type Shared = { frontWheel: THREE.BufferGeometry; rearWheel: THREE.BufferGeometry; frontBand: THREE.BufferGeometry; rearBand: THREE.BufferGeometry; shadow: THREE.Texture }
const corners = [[.82, FRONT_AXLE, true], [-.82, FRONT_AXLE, true], [.785, REAR_AXLE, false], [-.785, REAR_AXLE, false]] as const

function Car({ live, driver, parts, texture, shared, compound, selected, radioActive, hidden, onSelect }: {
  live: LiveCar; driver: Driver; parts: CarParts; texture: THREE.Texture; shared: Shared
  compound: string | null; selected: boolean; radioActive: boolean; hidden: boolean; onSelect?: () => void
}) {
  const root = useRef<THREE.Group>(null)
  const chassis = useRef<THREE.Group>(null)
  const wheels = useRef<(THREE.Group | null)[]>([])
  const light = useRef<THREE.MeshStandardMaterial>(null)
  useFrame(() => {
    const group = root.current
    if (!group) return
    group.visible = live.visible && !hidden
    if (!group.visible) return
    group.position.copy(live.position)
    group.rotation.set(live.pitch, live.heading, 0, 'YXZ')
    group.scale.setScalar(live.scale)
    if (chassis.current) chassis.current.rotation.x = THREE.MathUtils.clamp(-live.accel * .00035, -.012, .018)
    wheels.current.forEach((wheel, i) => {
      if (!wheel) return
      wheel.rotation.set(live.wheel % (Math.PI * 2), corners[i][2] ? live.steer : 0, 0, 'YXZ')
    })
    if (light.current) light.current.emissiveIntensity = live.accel < -8 ? 4 : .6
  }, -2)
  return <group ref={root} visible={false} name={driver.acronym} onClick={onSelect ? (event) => {
    if (event.delta > 4) return
    event.stopPropagation()
    onSelect()
  } : undefined}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .03, 0]} renderOrder={1}>
      <planeGeometry args={[2.9, 6.5]} />
      <meshBasicMaterial map={shared.shadow} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
    <group ref={chassis}>
      <mesh geometry={parts.body} castShadow><meshPhysicalMaterial map={texture} roughness={.32} metalness={.15} clearcoat={.8} clearcoatRoughness={.12} /></mesh>
      <mesh geometry={parts.panels} castShadow><meshPhysicalMaterial vertexColors roughness={.34} metalness={.15} clearcoat={.7} clearcoatRoughness={.15} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={parts.carbon} castShadow><meshStandardMaterial vertexColors roughness={.5} metalness={.35} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={parts.light}><meshStandardMaterial ref={light} color="#400" emissive="#ff1010" /></mesh>
    </group>
    {corners.map(([x, z, front], i) => <group key={i} ref={(node) => { wheels.current[i] = node }} position={[x, TYRE_RADIUS, z]}>
      <mesh geometry={front ? shared.frontWheel : shared.rearWheel} castShadow><meshStandardMaterial vertexColors roughness={.82} /></mesh>
      <mesh geometry={front ? shared.frontBand : shared.rearBand}><meshStandardMaterial color={compoundColors[compound ?? ''] ?? '#6b7077'} roughness={.7} side={THREE.DoubleSide} /></mesh>
    </group>)}
    {(selected || radioActive) && <SelectionRing live={live} color={radioActive ? '#ffb020' : '#ff1e1e'} />}
  </group>
}

/** Marks the followed car in wide views only, so it never covers the car up close. */
function SelectionRing({ live, color }: { live: LiveCar; color: string }) {
  const ring = useRef<THREE.Mesh>(null)
  useFrame(() => { if (ring.current) ring.current.visible = live.scale > 1.5 }, -1)
  return <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, .12, 0]}>
    <ringGeometry args={[3.5, 4, 48]} /><meshBasicMaterial color={color} toneMapped={false} />
  </mesh>
}

function shadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 64; canvas.height = 128
  const g = canvas.getContext('2d')!
  g.filter = 'blur(7px)'
  g.fillStyle = 'rgba(0,0,0,.8)'
  g.fillRect(12, 12, 40, 104)
  return new THREE.CanvasTexture(canvas)
}

function Cars({ drivers, season, driverStates, live, selectedId, radioDriverId, hiddenId, onSelectDriver }: {
  drivers: Driver[]; season?: number; driverStates: Circuit3DProps['driverStates']; live: Live
  selectedId: string | null; radioDriverId?: string | null; hiddenId: string | null; onSelectDriver?: (id: string) => void
}) {
  const shared = useMemo<Shared>(() => ({
    frontWheel: makeWheel(.32), rearWheel: makeWheel(.42), frontBand: makeCompoundBand(.32), rearBand: makeCompoundBand(.42), shadow: shadowTexture(),
  }), [])
  const models = useMemo(() => {
    const seen = new Set<string>()
    return drivers.map((driver) => {
      const livery = liveryFor(driver.team, driver.team_color, season)
      const second = seen.has(driver.team)
      seen.add(driver.team)
      return { driver, parts: makeCarParts(livery, second ? 'yellow' : 'black'), texture: makeLiveryTexture(livery, driver.number) }
    })
  }, [drivers, season])
  useEffect(() => () => Object.values(shared).forEach((item) => item.dispose()), [shared])
  useEffect(() => () => models.forEach(({ parts, texture }) => {
    texture.dispose()
    Object.values(parts).forEach((shape) => shape.dispose())
  }), [models])
  return models.map(({ driver, parts, texture }) => {
    const id = driver.driver_id
    return <Car key={id} live={live[id]} driver={driver} parts={parts} texture={texture} shared={shared}
      compound={driverStates[id]?.tyre_compound ?? null} selected={selectedId === id} radioActive={radioDriverId === id}
      hidden={hiddenId === id} onSelect={onSelectDriver ? () => onSelectDriver(id) : undefined} />
  })
}

function CameraRig({ view, reduce, layout, live, focusId, secondId, seekRevision, sun }: {
  view: CircuitCameraMode; reduce: boolean; layout: Layout; live: Live
  focusId: string | null; secondId?: string; seekRevision: number; sun: RefObject<THREE.DirectionalLight | null>
}) {
  const { camera, size, invalidate } = useThree()
  const lens = camera as THREE.PerspectiveCamera
  const cameras = useMemo(() => placeCameras(layout), [layout])
  const bounds = useMemo(() => {
    const pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }
    const points = Array.from({ length: 160 }, (_, i) => toScene(layout.path.at(i / 160 * layout.path.length, 0, pose), new THREE.Vector3()))
    const box = new THREE.Box3().setFromPoints(points)
    return { points, centre: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) }
  }, [layout])
  /** Closest viewpoint along a direction that fits the whole circuit. */
  const fit = useMemo(() => (direction: THREE.Vector3, up: THREE.Vector3, fov: number) => {
    const forward = direction.clone().normalize(), side = up.clone().cross(forward).normalize(), top = forward.clone().cross(side)
    const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2)), aspect = size.width / Math.max(1, size.height)
    let distance = 0
    for (const point of bounds.points) {
      const p = point.clone().sub(bounds.centre)
      distance = Math.max(distance, p.dot(forward) + Math.max(Math.abs(p.dot(top)) / tan, Math.abs(p.dot(side)) / (tan * aspect)))
    }
    return bounds.centre.clone().addScaledVector(forward, distance * 1.3)
  }, [bounds, size.height, size.width])
  // Turn the wide view so the longest side of the circuit fills the screen.
  const wideDirection = useMemo(() => bounds.size.x >= bounds.size.z ? new THREE.Vector3(.12, .82, 1) : new THREE.Vector3(1, .82, .12), [bounds])
  const state = useRef({ view: null as CircuitCameraMode | null, focus: null as string | null, seek: seekRevision, tv: -1,
    eye: new THREE.Vector3(), aim: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 40 })
  const orbitStart = useMemo(() => fit(wideDirection, new THREE.Vector3(0, 1, 0), 38), [fit, wideDirection])
  useLayoutEffect(() => {
    if (view !== 'orbit') return
    lens.up.set(0, 1, 0)
    lens.position.copy(orbitStart)
    lens.fov = 38
    lens.near = 5
    lens.updateProjectionMatrix()
    lens.lookAt(bounds.centre)
    state.current.view = 'orbit'
    invalidate()
  }, [bounds, invalidate, lens, orbitStart, view])
  useFrame((_, delta) => {
    const rig = state.current
    const car = focusId ? live[focusId] : undefined
    const lamp = sun.current
    if (lamp) {
      const centre = car?.visible && !wide(view) ? car.position : bounds.centre
      lamp.position.copy(centre).add(new THREE.Vector3(-46, 78, 40))
      lamp.target.position.copy(centre)
      lamp.target.updateMatrixWorld()
      lamp.castShadow = !wide(view)
    }
    if (view === 'orbit') return
    const { eye, look } = rig
    let fov: number, cut = rig.view !== view || rig.focus !== focusId || rig.seek !== seekRevision || reduce, ease = 9
    rig.up.set(0, 1, 0)
    const forward = car ? new THREE.Vector3(Math.sin(car.heading), Math.tan(-car.pitch), Math.cos(car.heading)) : new THREE.Vector3(0, 0, 1)
    if (view === 'top') {
      const flat = bounds.size.z > bounds.size.x
      rig.up.set(flat ? -1 : 0, 0, flat ? 0 : -1)
      eye.copy(fit(new THREE.Vector3(0, 1, 0), rig.up, 34)); look.copy(bounds.centre); fov = 34
    } else if (!car?.visible || view === 'overview') {
      eye.copy(fit(wideDirection, rig.up, 34)); look.copy(bounds.centre); fov = 34
    } else if (view === 'chase') {
      eye.copy(car.position).addScaledVector(forward, -7.4 - car.speedMps * .018); eye.y += 2.15
      look.copy(car.position).addScaledVector(forward, 7); look.y += .75
      fov = 50 + car.speedMps * .16; ease = 11
    } else if (view === 'onboard') {
      eye.copy(car.position).addScaledVector(forward, -.95); eye.y += 1.42
      look.copy(car.position).addScaledVector(forward, 13); look.y += .1
      fov = 66 + car.speedMps * .08; cut = true
    } else if (view === 'follow') {
      look.copy(car.position); look.y += .6
      eye.copy(car.position).addScaledVector(forward, -17); eye.y += 11.5
      eye.x += forward.z * 7; eye.z -= forward.x * 7
      fov = 34; ease = 5
    } else if (view === 'battle' && secondId && live[secondId]?.visible) {
      const other = live[secondId].position
      const between = Math.min(car.position.distanceTo(other), 260)
      look.copy(car.position).lerp(other, between < 240 ? .5 : 0); look.y += .5
      eye.copy(look).addScaledVector(forward, -(9 + between * .75)); eye.y += 4.5 + between * .38
      eye.x += forward.z * (6 + between * .3); eye.z -= forward.x * (6 + between * .3)
      fov = 42; ease = 5
    } else {
      // Trackside: keep a camera until the car has clearly passed, then cut to the next.
      const lap = ((car.s % layout.path.length) + layout.path.length) % layout.path.length
      const ahead = (index: number) => (cameras[index].s - lap + layout.path.length * 1.5) % layout.path.length - layout.path.length / 2
      if (rig.tv < 0 || cut || ahead(rig.tv) < -95 || ahead(rig.tv) > 420) {
        let best = 0, score = Infinity
        cameras.forEach((_, index) => {
          const value = ahead(index)
          const rank = value < -30 ? 1e4 - value : value
          if (rank < score) { score = rank; best = index }
        })
        if (best !== rig.tv) cut = true
        rig.tv = best
      }
      eye.copy(cameras[rig.tv].position)
      look.copy(car.position).addScaledVector(forward, 1.5); look.y += .5
      const distance = eye.distanceTo(car.position)
      fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(9.5 / Math.max(distance, 1))), 4.5, 62)
      ease = 14
    }
    rig.view = view; rig.focus = focusId; rig.seek = seekRevision
    const weight = cut ? 1 : 1 - Math.exp(-Math.min(delta, .1) * ease)
    // Moving cameras ride with the car, so only the change in framing is smoothed.
    lens.position.lerp(eye, weight)
    rig.aim.lerp(look, view === 'tv' ? 1 : weight)
    rig.fov += (fov - rig.fov) * weight
    lens.up.copy(rig.up)
    lens.fov = rig.fov
    const distance = lens.position.distanceTo(rig.aim)
    lens.near = view === 'onboard' ? .12 : THREE.MathUtils.clamp(distance * .02, .3, 20)
    lens.lookAt(rig.aim)
    lens.updateProjectionMatrix()
    lens.updateMatrixWorld()
    if (weight < 1 && lens.position.distanceToSquared(eye) > .0004) invalidate()
  }, -1.5)
  return view === 'orbit' ? <OrbitControls target={bounds.centre} enableDamping={!reduce} maxPolarAngle={Math.PI * .47} minDistance={60} maxDistance={orbitStart.length() * 2 + 2000} /> : null
}

/** Moves driver tags and the live readout in the DOM without re-rendering React. */
function Overlay({ live, drivers, tags, focusId, readout, layout }: {
  live: Live; drivers: Driver[]; tags: MutableRefObject<Record<string, HTMLSpanElement | null>>; focusId: string | null
  readout: RefObject<HTMLDivElement | null>; layout: Layout
}) {
  const point = useMemo(() => new THREE.Vector3(), [])
  const frame = useRef(0)
  useFrame(({ camera, size }) => {
    for (const driver of drivers) {
      const tag = tags.current[driver.driver_id], car = live[driver.driver_id]
      if (!tag) continue
      const distance = camera.position.distanceTo(car.position)
      point.copy(car.position)
      point.y += 1.5 * car.scale
      point.project(camera)
      const show = car.visible && point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.05
        && (car.scale > 1 || distance < 420 || driver.driver_id === focusId)
      tag.style.visibility = show ? 'visible' : 'hidden'
      if (show) tag.style.transform = `translate3d(${((point.x + 1) * size.width / 2).toFixed(1)}px, ${((1 - point.y) * size.height / 2).toFixed(1)}px, 0) translate(-50%, -100%)`
    }
    const panel = readout.current, car = focusId ? live[focusId] : undefined
    if (!panel || frame.current++ % 5) return
    panel.dataset.available = String(Boolean(car?.visible))
    if (!car?.visible) return
    const lap = ((car.s % layout.path.length) + layout.path.length) % layout.path.length
    const lateral = car.speedMps ** 2 * layout.path.curvature(car.s, 14) / 9.81
    const set = (name: string, value: string) => { const node = panel.querySelector(`[data-value="${name}"]`); if (node) node.textContent = value }
    set('speed', String(Math.round(car.speedMps * 3.6)))
    set('lap', `${Math.round(lap)} m`)
    set('long', `${(car.accel / 9.81).toFixed(1)} g`)
    set('lat', `${Math.abs(lateral).toFixed(1)} g`)
    panel.style.setProperty('--speed', String(Math.min(1, car.speedMps * 3.6 / 350)))
  })
  return null
}

function ContextMonitor({ onUnavailable, seconds }: { onUnavailable: () => void; seconds: number }) {
  const { gl, invalidate } = useThree()
  useEffect(() => { invalidate() })
  useEffect(() => { invalidate() }, [invalidate, seconds])
  useEffect(() => {
    const canvas = gl.domElement
    canvas.addEventListener('webglcontextlost', onUnavailable)
    return () => canvas.removeEventListener('webglcontextlost', onUnavailable)
  }, [gl, onUnavailable])
  return null
}

const modes: [CircuitCameraMode, string][] = [
  ['tv', 'TV'], ['overview', 'Overview'], ['top', 'Top'], ['follow', 'Follow'], ['chase', 'Chase'], ['onboard', 'Onboard'], ['battle', 'Battle'], ['orbit', 'Orbit'],
]

export function Circuit3D({
  motion, drivers, season, driverStates, selectedId, radioDriverId, playing, getSeconds, seconds, seekRevision = 0, trackStatus,
  wet = false, simulated = false, requestedCamera, battlePair, onCameraChange, onSelectDriver, onUnavailable,
}: Circuit3DProps) {
  const [choice, setChoice] = useState<{ request: CircuitCameraMode | undefined; mode: CircuitCameraMode }>(
    { request: requestedCamera, mode: requestedCamera ?? 'overview' },
  )
  if (choice.request !== requestedCamera) setChoice({ request: requestedCamera, mode: requestedCamera ?? 'overview' })
  const reduce = useSyncExternalStore(subscribe, reducedMotion)
  const layout = useMemo(() => buildLayout(motion.track, new TrackPath(motion.track), motion.slug), [motion])
  const live = useMemo<Live>(() => Object.fromEntries(drivers.map(({ driver_id }) => [driver_id, newCar()])), [drivers])
  const tags = useRef<Record<string, HTMLSpanElement | null>>({})
  const readout = useRef<HTMLDivElement>(null)
  const sun = useRef<THREE.DirectionalLight>(null)

  const probe = { s: 0, d: 0, speedMps: 0, accel: 0 }
  const located = (id: string | null | undefined) => Boolean(id && motion.sample(id, seconds, probe))
  const canBattle = Boolean(battlePair && battlePair[0] !== battlePair[1] && battlePair.every(located))
  const canFollow = located(selectedId)
  const unavailable = (mode: CircuitCameraMode) => mode === 'battle' ? !canBattle
    : !canFollow && (mode === 'follow' || mode === 'chase' || mode === 'onboard' || mode === 'tv')
  const view = unavailable(choice.mode) ? 'overview' : choice.mode
  const focusId = view === 'battle' && battlePair ? battlePair[0] : selectedId
  const secondId = view === 'battle' ? battlePair?.[1] : undefined
  const selected = drivers.find(({ driver_id }) => driver_id === focusId)
  return <div className="circuit3d" aria-label="3D circuit view" data-camera={view} data-wide={wide(view)}>
    <div className="circuit3d-toolbar" role="group" aria-label="Camera">
      {modes.map(([mode, label]) => <button key={mode} type="button" className="circuit3d-btn"
        title={mode === 'battle' ? 'Frame the two drivers selected in Battle mode' : undefined}
        aria-pressed={view === mode} disabled={unavailable(mode)} onClick={() => {
          setChoice({ request: requestedCamera, mode })
          onCameraChange?.(mode)
        }}>{label}</button>)}
    </div>
    <Canvas className="circuit3d-canvas" frameloop={playing ? 'always' : 'demand'} dpr={[1, 1.5]} shadows="percentage"
      camera={{ position: [0, 900, 1200], fov: 40, near: 1, far: 9000 }}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: wet ? .9 : 1 }}
      fallback={<p className="circuit3d-loading">3D requires canvas support.</p>}>
      <Director motion={motion} layout={layout} drivers={drivers} live={live} getSeconds={getSeconds} view={view} focusId={focusId} />
      <CameraRig view={view} reduce={reduce} layout={layout} live={live} focusId={focusId} secondId={secondId} seekRevision={seekRevision} sun={sun} />
      <Overlay live={live} drivers={drivers} tags={tags} focusId={focusId} readout={readout} layout={layout} />
      <ContextMonitor onUnavailable={onUnavailable} seconds={seconds} />
      <hemisphereLight args={wet ? ['#c4ccd3', '#4d5148', 1.5] : ['#d5e6f7', '#6a6b50', 1.15]} />
      <directionalLight ref={sun} color={wet ? '#dfe6ec' : '#fff0d6'} intensity={wet ? .9 : 2.5} shadow-mapSize-width={2048} shadow-mapSize-height={2048}
        shadow-camera-left={-55} shadow-camera-right={55} shadow-camera-top={55} shadow-camera-bottom={-55} shadow-camera-near={1} shadow-camera-far={260}
        shadow-normalBias={.04} shadow-bias={-.0004} />
      <CircuitWorld layout={layout} wet={wet} trackStatus={trackStatus} raining={wet && playing && !reduce && !wide(view)} wideView={wide(view)} />
      <Cars drivers={drivers} season={season} driverStates={driverStates} live={live} selectedId={selectedId} radioDriverId={radioDriverId}
        hiddenId={null} onSelectDriver={onSelectDriver} />
    </Canvas>
    <div className="circuit3d-tags" aria-hidden="true">{drivers.map((driver) => {
      const focused = driver.driver_id === focusId
      const position = driverStates[driver.driver_id]?.position
      return <span key={driver.driver_id} ref={(node) => { tags.current[driver.driver_id] = node }}
        className={focused ? 'circuit3d-car-label' : 'circuit3d-tag'} data-second={driver.driver_id === secondId}
        style={{ borderColor: /^[a-f\d]{6}$/i.test(driver.team_color) ? `#${driver.team_color}` : '#b1c4cb' }}>
        {!focused && position ? <i>{position}</i> : null}{driver.acronym}
      </span>
    })}</div>
    <div className="circuit3d-readout" ref={readout} data-available="false" aria-hidden="true">
      <p><strong data-value="speed">0</strong><span>km/h</span></p>
      <dl><div><dt>Long.</dt><dd data-value="long">—</dd></div><div><dt>Lat.</dt><dd data-value="lat">—</dd></div><div><dt>Lap pos.</dt><dd data-value="lap">—</dd></div></dl>
    </div>
    <div className="circuit3d-hud">
      <p className="circuit3d-disclosure">{simulated ? 'Simulated race' : 'Reconstruction'}</p>
      <p className="circuit3d-caption" title="Circuit path and elevation from OpenF1 position data. Road width, kerbs and scenery are illustrative.">Real path and elevation · illustrative scenery</p>
      {selected && <p className="circuit3d-focus"><span className="circuit3d-driver-label">{selected.acronym}</span>
        <span>{!located(focusId) ? 'Location unavailable' : simulated ? 'Simulated position' : 'Estimated position'}</span></p>}
    </div>
  </div>
}
