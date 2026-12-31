import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  buildBarriers, buildFence, buildGround, buildMarkings, buildOverviewRibbon, buildRoad, buildVerge, makeCrowdGeometry, makeCrowdTexture, makeFacadeTexture,
  makeFenceTexture, makeGrain, makeStandGeometry, makeTreeGeometry, makeTreeTexture, placeStands, scatter, toScene, type Layout, type Spot,
} from './trackScene'

const flagColors: Record<string, string> = {
  yellow: '#ffd400', safety_car: '#ffb000', safety_car_ending: '#ffb000', vsc: '#ffb000', vsc_ending: '#ffb000',
  red: '#ff1010', suspended: '#ff1010', chequered: '#ffffff',
}

/** Gradient sky. The same colours light reflections on the bodywork. */
function Sky({ wet }: { wet: boolean }) {
  const { gl, scene } = useThree()
  const dome = useMemo(() => {
    const geometry = new THREE.SphereGeometry(1, 32, 24)
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false,
      uniforms: {
        zenith: { value: new THREE.Color(wet ? '#7b8792' : '#2f6fb8') }, horizon: { value: new THREE.Color(wet ? '#b9c1c7' : '#c9dcea') },
        sun: { value: new THREE.Vector3(-.46, .78, .4).normalize() }, glow: { value: wet ? 0 : 1 },
      },
      vertexShader: 'varying vec3 dir; void main(){ dir = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 dir; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sun; uniform float glow;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){ vec3 d = normalize(dir); float h = max(d.y, 0.); vec3 c = mix(horizon, zenith, pow(h, .55));
          vec2 q = d.xz / (h + .12) * 1.6; float cloud = noise(q) * .55 + noise(q * 2.3) * .28 + noise(q * 5.1) * .17;
          c = mix(c, vec3(1.), smoothstep(.52, .82, cloud) * smoothstep(.02, .22, h) * .6 * (glow * .7 + .3));
          float s = max(dot(d, sun), 0.); c += glow * vec3(1., .9, .7) * (pow(s, 900.) * 2. + pow(s, 12.) * .16);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = -10
    return mesh
  }, [wet])
  useEffect(() => {
    const room = new THREE.Scene()
    const copy = new THREE.Mesh(dome.geometry, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true }))
    const position = dome.geometry.getAttribute('position'), colors: number[] = []
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      const color = y < 0 ? new THREE.Color('#3d4038') : new THREE.Color(wet ? '#b9c1c7' : '#dce9f4').lerp(new THREE.Color(wet ? '#7b8792' : '#3f7cc0'), Math.sqrt(y))
      colors.push(color.r, color.g, color.b)
    }
    dome.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    copy.scale.setScalar(50)
    room.add(copy)
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(7), new THREE.MeshBasicMaterial({ color: new THREE.Color(wet ? 2 : 14, wet ? 2 : 13, wet ? 2 : 11) }))
    lamp.position.set(-18, 32, 16)
    room.add(lamp)
    const generator = new THREE.PMREMGenerator(gl)
    const target = generator.fromScene(room, .03)
    scene.environment = target.texture
    scene.environmentIntensity = .6
    return () => {
      scene.environment = null
      target.dispose(); generator.dispose()
      for (const mesh of [copy, lamp]) { mesh.geometry.dispose(); mesh.material.dispose() }
      dome.material.dispose()
    }
  }, [dome, gl, scene, wet])
  return <primitive object={dome} />
}

function Instances({ spots, geometry, material, place, shadow = false }: {
  spots: Spot[]; geometry: THREE.BufferGeometry; material: THREE.Material; shadow?: boolean
  place: (spot: Spot, object: THREE.Object3D, color: THREE.Color) => void
}) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!mesh.current) return
    const object = new THREE.Object3D(), color = new THREE.Color()
    spots.forEach((spot, i) => {
      place(spot, object, color)
      object.updateMatrix()
      mesh.current!.setMatrixAt(i, object.matrix)
      mesh.current!.setColorAt(i, color)
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
    mesh.current.computeBoundingSphere()
  }, [place, spots])
  return <instancedMesh ref={mesh} args={[geometry, material, spots.length]} castShadow={shadow} receiveShadow={shadow} />
}

const placeTree = (spot: Spot, object: THREE.Object3D, color: THREE.Color) => {
  const height = 11 + spot.size * 12
  object.position.set(spot.x, spot.y - .3, spot.z)
  object.rotation.set(0, spot.tone * 6, 0)
  object.scale.set(height * (.75 + spot.tone * .3), height, height * (.75 + spot.tone * .3))
  color.setHSL(.2 + spot.tone * .08, .22, .82 + spot.size * .18)
}
const facades = ['#e9d3b0', '#f0e2cb', '#e4b99a', '#d9dde0', '#f3ead9', '#cfa98a', '#e8c9a8']
const placeBuilding = (spot: Spot, object: THREE.Object3D, color: THREE.Color) => {
  const height = 9 + spot.size ** 2 * 44, width = 11 + spot.tone * 9
  object.position.set(spot.x, spot.y - 2, spot.z)
  object.rotation.set(0, spot.heading, 0)
  object.scale.set(width, height, width * 1.1)
  color.set(facades[Math.floor(spot.tone * facades.length)])
}

function Rain() {
  const { camera } = useThree()
  const lines = useRef<THREE.LineSegments>(null)
  const geometry = useMemo(() => {
    const points: number[] = []
    for (let i = 0; i < 1800; i++) {
      // A fixed low-discrepancy pattern keeps the effect deterministic.
      const x = ((i * .7548776662) % 1 - .5) * 44, z = ((i * .5698402910) % 1 - .5) * 44, y = (i * .3819660113) % 1 * 24 - 8
      points.push(x, y, z, x + .06, y + .75, z)
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useFrame(({ clock }) => {
    lines.current?.position.copy(camera.position)
    if (lines.current) lines.current.position.y += 8 - (clock.elapsedTime * 21) % 12
  })
  return <lineSegments ref={lines} geometry={geometry} frustumCulled={false}><lineBasicMaterial color="#dfe8ee" transparent opacity={.3} /></lineSegments>
}

export function CircuitWorld({ layout, wet, trackStatus, raining, wideView }: { layout: Layout; wideView: boolean; wet: boolean; trackStatus?: string; raining: boolean }) {
  const { venue } = layout
  const shapes = useMemo(() => ({
    road: buildRoad(layout), markings: buildMarkings(layout), verge: buildVerge(layout), barriers: buildBarriers(layout), fence: buildFence(layout), ribbon: buildOverviewRibbon(layout),
  }), [layout])
  const ground = useMemo(() => buildGround(layout), [layout])
  const stands = useMemo(() => placeStands(layout), [layout])
  const scenery = useMemo(() => {
    const avoid = stands.map(({ position }) => position)
    return {
      trees: scatter(layout, ground, venue.treeCount, venue.setting === 'city' ? 17 : 46, venue.setting === 'parkland' ? 520 : 640, 31, avoid),
      buildings: scatter(layout, ground, venue.buildingCount, venue.setting === 'city' ? 24 : 170, venue.setting === 'city' ? 420 : 900, 77, avoid),
    }
  }, [ground, layout, stands, venue])
  const assets = useMemo(() => {
    const asphalt = makeGrain('asphalt'), soil = makeGrain('ground')
    const facade = makeFacadeTexture(), tree = makeTreeTexture(venue.setting), fence = makeFenceTexture(), crowd = makeCrowdTexture()
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0)
    const uv = box.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .75, uv.getY(i) * 1.25)
    return { asphalt, soil, facade, tree, fence, crowd, box, treeShape: makeTreeGeometry(),
      treeMaterial: new THREE.MeshStandardMaterial({ map: tree, alphaTest: .32, roughness: 1, envMapIntensity: .4 }),
      buildingMaterial: new THREE.MeshStandardMaterial({ map: facade, roughness: .85 }) }
  }, [venue.setting])
  const standShapes = useMemo(() => new Map([...new Set(stands.map(({ length }) => length))]
    .map((length) => [length, { frame: makeStandGeometry(length), crowd: makeCrowdGeometry(length) }])), [stands])
  useEffect(() => () => Object.values(shapes).forEach((shape) => shape.dispose()), [shapes])
  useEffect(() => () => ground.geometry.dispose(), [ground])
  useEffect(() => () => Object.values(assets).forEach((asset) => asset.dispose()), [assets])
  useEffect(() => () => standShapes.forEach(({ frame, crowd }) => { frame.dispose(); crowd.dispose() }), [standShapes])

  const furniture = useMemo(() => {
    const pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }
    const place = (s: number, d: number) => {
      layout.path.at(s, d, pose)
      return { position: toScene(pose, new THREE.Vector3()), heading: Math.atan2(pose.tx, -pose.ty) }
    }
    const middle = (layout.left[0] + layout.right[0]) / 2
    const panels = Array.from({ length: Math.round(layout.path.length / 260) }, (_, k) => {
      const s = k * 260 + 130, i = Math.round(s / layout.step) % layout.count
      return place(s, layout.left[i] + Math.min(venue.barrier + 1, 5))
    })
    const pit = layout.pit ? Array.from({ length: Math.max(0, Math.floor((layout.pit.offsets.length * layout.step - 150) / 18)) }, (_, k) => {
      const index = Math.min(layout.pit!.offsets.length - 1, Math.round((75 + k * 18) / layout.step))
      return place((layout.pit!.start + index) * layout.step, layout.pit!.offsets[index] + layout.pit!.side * 13)
    }).slice(0, 12) : []
    return { gantry: place(4, middle), panels, pit }
  }, [layout, venue.barrier])
  const quiet = !flagColors[trackStatus ?? '']
  const signal = flagColors[trackStatus ?? ''] ?? '#16d45b'
  const wing = (layout.pit?.side ?? 1) as 1 | -1

  return <>
    <fog attach="fog" args={[wet ? '#aab3ba' : '#c4d5e2', wet ? 250 : 900, wet ? 3600 : 7500]} />
    <Sky wet={wet} />
    <mesh geometry={ground.geometry} receiveShadow><meshStandardMaterial vertexColors roughness={1} envMapIntensity={.35} /></mesh>
    <mesh geometry={shapes.verge} receiveShadow><meshStandardMaterial vertexColors map={assets.soil} roughness={1} envMapIntensity={.35} side={THREE.DoubleSide} /></mesh>
    <mesh geometry={shapes.road} receiveShadow><meshStandardMaterial vertexColors map={assets.asphalt} roughness={wet ? .22 : .92} metalness={wet ? .25 : 0}
      envMapIntensity={wet ? 1.1 : .5} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} /></mesh>
    {wideView && <mesh geometry={shapes.ribbon}><meshBasicMaterial vertexColors side={THREE.DoubleSide} /></mesh>}
    <mesh geometry={shapes.markings} receiveShadow><meshStandardMaterial vertexColors roughness={wet ? .35 : .8} envMapIntensity={.5} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} /></mesh>
    <mesh geometry={shapes.barriers} receiveShadow><meshStandardMaterial vertexColors roughness={.55} metalness={.3} side={THREE.DoubleSide} /></mesh>
    <mesh geometry={shapes.fence}><meshStandardMaterial map={assets.fence} transparent alphaTest={.25} side={THREE.DoubleSide} /></mesh>
    <Instances spots={scenery.trees} geometry={assets.treeShape} material={assets.treeMaterial} place={placeTree} />
    {scenery.buildings.length > 0 && <Instances spots={scenery.buildings} geometry={assets.box} material={assets.buildingMaterial} place={placeBuilding} shadow />}
    {stands.map((stand, i) => <group key={i} position={stand.position} rotation={[0, stand.heading, 0]}>
      <mesh geometry={standShapes.get(stand.length)!.frame} receiveShadow><meshStandardMaterial vertexColors roughness={.8} /></mesh>
      <mesh geometry={standShapes.get(stand.length)!.crowd}><meshStandardMaterial map={assets.crowd} alphaTest={.4} roughness={1} side={THREE.DoubleSide} /></mesh>
    </group>)}
    <group position={furniture.gantry.position} rotation={[0, furniture.gantry.heading, 0]}>
      {[-1, 1].map((side) => <mesh key={side} position={[side * (venue.halfWidth + 1.4), 3.4, 0]} castShadow><boxGeometry args={[.45, 7.4, .45]} /><meshStandardMaterial color="#2a2c31" metalness={.5} roughness={.5} /></mesh>)}
      <mesh position={[0, 6.7, 0]} castShadow><boxGeometry args={[venue.halfWidth * 2 + 3.2, 1.3, .6]} /><meshStandardMaterial color="#d20a14" roughness={.45} /></mesh>
      {[-2, -1, 0, 1, 2].map((k) => <mesh key={k} position={[k * 1.1, 5.65, -.1]}><boxGeometry args={[.6, .85, .25]} /><meshStandardMaterial color="#0c0d0f" /></mesh>)}
      {[-2, -1, 0, 1, 2].map((k) => <mesh key={k} position={[k * 1.1, 5.65, -.24]} rotation={[0, Math.PI, 0]}><circleGeometry args={[.2, 16]} /><meshBasicMaterial color={quiet ? '#0f5a2a' : signal} toneMapped={false} /></mesh>)}
    </group>
    {furniture.panels.map((panel, i) => <group key={i} position={panel.position} rotation={[0, panel.heading, 0]}>
      <mesh position={[0, 1.2, 0]}><boxGeometry args={[.1, 2.6, .1]} /><meshStandardMaterial color="#33363b" /></mesh>
      <mesh position={[0, 2.7, 0]}><boxGeometry args={[1.5, 1, .15]} /><meshStandardMaterial color="#0c0d0f" /></mesh>
      <mesh position={[0, 2.7, -.09]} rotation={[0, Math.PI, 0]}><planeGeometry args={[1.25, .78]} /><meshBasicMaterial color={quiet ? '#123d20' : signal} toneMapped={false} /></mesh>
    </group>)}
    {furniture.pit.map((garage, i) => <group key={i} position={garage.position} rotation={[0, garage.heading, 0]}>
      <mesh position={[wing * 2, 4, 0]} castShadow receiveShadow><boxGeometry args={[14, 9, 18.1]} /><meshStandardMaterial color="#d8dbdf" roughness={.6} /></mesh>
      <mesh position={[wing * -5.05, 2.1, 0]}><boxGeometry args={[.1, 3.9, 14]} /><meshStandardMaterial color="#1b1d21" roughness={.7} /></mesh>
      <mesh position={[wing * -5.06, 6.5, 0]}><boxGeometry args={[.1, 2.1, 17]} /><meshStandardMaterial color="#25313d" metalness={.7} roughness={.15} /></mesh>
      <mesh position={[wing * -5.6, 4.55, 0]}><boxGeometry args={[1.4, .4, 18.1]} /><meshStandardMaterial color="#d20a14" roughness={.5} /></mesh>
    </group>)}
    {raining && <Rain />}
  </>
}
