import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { makeNoiseTexture, makeTreeCrown, roadHalfWidth, roadHeight, type LandscapeTheme } from './sceneGeometry'

type Track = {
  samples: THREE.Vector3[]
  closed: boolean
  origin: { position: THREE.Vector3; heading: number } | null
}

function randomGenerator(seed: number) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    return (seed >>> 0) / 4294967296
  }
}

function ribbon(track: Track, widths: number[], edges: [number, number], y: number, drawSegment: (index: number) => boolean = () => true) {
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const { samples, closed } = track
  const last = samples.length - 1
  for (const [index, point] of samples.entries()) {
    const before = samples[index === 0 ? (closed ? last - 1 : 0) : index - 1]
    const after = samples[index === last ? (closed ? 1 : last) : index + 1]
    const normal = new THREE.Vector2(after.z - before.z, before.x - after.x).normalize()
    for (const offset of edges) {
      const x = point.x + offset * widths[index] * normal.x
      const z = point.z + offset * widths[index] * normal.y
      positions.push(x, y, z)
      uv.push(x * 4, z * 4)
    }
    const i = index * 2
    if (index && drawSegment(index)) indices.push(i - 2, i, i - 1, i - 1, i, i + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function ribbonWidths({ samples, closed }: Track) {
  const last = samples.length - 1
  const indexAt = (index: number) => closed && last > 0
    ? (index + last) % last
    : THREE.MathUtils.clamp(index, 0, last)
  const limits = samples.map((point, index) => {
    const before = samples[indexAt(index - 1)]
    const after = samples[indexAt(index + 1)]
    const ax = point.x - before.x
    const az = point.z - before.z
    const bx = after.x - point.x
    const bz = after.z - point.z
    const cross = Math.abs(ax * bz - az * bx)
    if (cross < 1e-6) return 1
    const radius = Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(ax + bx, az + bz) / (2 * cross)
    return THREE.MathUtils.clamp(radius * .8 / (roadHalfWidth + .08), .22, 1)
  })
  // Keep the illustrated edges inside tight bends while preserving the source centerline.
  return samples.map((_, index) => Math.min(
    limits[indexAt(index)],
    (1 + limits[indexAt(index - 1)]) / 2,
    (1 + limits[indexAt(index + 1)]) / 2,
  ))
}

function curvedSections({ samples }: Track) {
  return new Set(samples.flatMap((point, index) => {
    if (index < 2 || index >= samples.length - 2) return []
    const a = samples[index - 2], b = samples[index + 2]
    const incoming = Math.atan2(point.x - a.x, point.z - a.z)
    const outgoing = Math.atan2(b.x - point.x, b.z - point.z)
    const change = Math.atan2(Math.sin(outgoing - incoming), Math.cos(outgoing - incoming))
    return Math.abs(change) > .095 ? [index] : []
  }))
}

function Road({ track, theme }: { track: Track; theme: LandscapeTheme }) {
  const asphaltMap = useMemo(() => makeNoiseTexture('asphalt'), [])
  const surfaces = useMemo(() => {
    const width = roadHalfWidth
    const widths = ribbonWidths(track)
    const turns = curvedSections(track)
    const insideTurnArea = (index: number) => turns.has(index) || turns.has(index - 1) || turns.has(index + 1)
    const curbs = [0, 1].flatMap((stripe) => [
      ribbon(track, widths, [-width - .055, -width - .004], roadHeight + .006,
        (index) => insideTurnArea(index) && Math.floor(index / 2) % 2 === stripe),
      ribbon(track, widths, [width + .004, width + .055], roadHeight + .006,
        (index) => insideTurnArea(index) && Math.floor(index / 2) % 2 === stripe),
    ])
    return [
      ribbon(track, widths, [-width - .08, width + .08], .009),
      ribbon(track, widths, [-width, width], roadHeight),
      ribbon(track, widths, [-width + .008, -width + .017], roadHeight + .002),
      ribbon(track, widths, [width - .017, width - .008], roadHeight + .002),
      ...curbs,
    ]
  }, [track])
  useEffect(() => () => surfaces.forEach((shape) => shape.dispose()), [surfaces])
  useEffect(() => () => asphaltMap.dispose(), [asphaltMap])
  const colors = [theme.shoulder, theme.asphalt, '#d8daca', '#d8daca', '#b9493d', '#b9493d', '#e0dbca', '#e0dbca']
  return <>
    {surfaces.map((geometry, index) => <mesh key={index} geometry={geometry} receiveShadow>
      <meshStandardMaterial color={colors[index]} map={index < 2 ? asphaltMap : null} side={THREE.DoubleSide} roughness={index === 1 ? .94 : .79} />
    </mesh>)}
    {track.origin && <group position={[track.origin.position.x, roadHeight + .009, track.origin.position.z]} rotation={[0, track.origin.heading, 0]}>
      {Array.from({ length: 16 }, (_, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[(i % 8 - 3.5) * .049, 0, (Math.floor(i / 8) - .5) * .029]}>
          <planeGeometry args={[.049, .029]} />
          <meshBasicMaterial color={(i + Math.floor(i / 8)) % 2 ? '#e9e4d4' : '#323437'} />
        </mesh>
      ))}
    </group>}
  </>
}

function landscapeInstances(track: Track, theme: LandscapeTheme) {
  const city = theme.foliage === 'city'
  const count = city ? 165 : 290
  const shape = city ? new THREE.BoxGeometry(1, 1, 1) : makeTreeCrown(theme.foliage === 'forest')
  const material = new THREE.MeshStandardMaterial({ roughness: .96 })
  const instances = new THREE.InstancedMesh(shape, material, count)
  const random = randomGenerator(7090)
  const transform = new THREE.Object3D()
  let planted = 0
  for (let attempt = 0; attempt < count * 15 && planted < count; attempt++) {
    const x = (random() - .5) * 25
    const z = (random() - .5) * 26
    const size = .10 + random() * (city ? .30 : .22)
    const routeClearance = track.samples.reduce((closest, point) =>
      Math.min(closest, (point.x - x) ** 2 + (point.z - z) ** 2), Infinity)
    if (routeClearance < (.49 + size) ** 2) continue
    if (theme.foliage === 'meadow' && random() > .4 && routeClearance < 8) continue
    if (theme.foliage === 'forest' && Math.sin(x * 1.4) + Math.sin(z * 1.1) > .45 && random() > .17) continue
    const height = size * (city ? .9 + random() * 3.6 : 1.4 + random() * .8)
    transform.position.set(x, height * (city ? .50 : .96), z)
    transform.scale.set(size, height, size * (.72 + random() * .5))
    transform.rotation.y = city ? random() * .16 : random() * Math.PI
    transform.updateMatrix()
    instances.setMatrixAt(planted, transform.matrix)
    instances.setColorAt(planted, new THREE.Color(theme.trees[planted % theme.trees.length]))
    planted++
  }
  instances.count = planted
  instances.castShadow = !city
  instances.receiveShadow = true
  return instances
}

function terrainGeometry() {
  const plane = new THREE.PlaneGeometry(130, 130, 104, 104)
  const points = plane.getAttribute('position')
  const colors: number[] = []
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getY(i)
    const variation = .77 + .08 * Math.sin(x * 1.07 + z * .29) + .07 * Math.sin(x * .31 - z * 1.14)
      + .07 * Math.sin(x * .48 + z * .92)
    colors.push(variation, variation * 1.02, variation * .98)
  }
  plane.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return plane
}

export function CircuitLandscape({ track, theme }: { track: Track; theme: LandscapeTheme }) {
  const ground = useMemo(() => terrainGeometry(), [])
  const vegetation = useMemo(() => landscapeInstances(track, theme), [track, theme])
  const terrain = useMemo(() => {
    const texture = makeNoiseTexture('ground')
    texture.repeat.set(143, 143)
    return texture
  }, [])
  useEffect(() => () => {
    vegetation.dispose()
    vegetation.geometry.dispose()
    const material = vegetation.material as THREE.Material
    material.dispose()
  }, [vegetation])
  useEffect(() => () => terrain.dispose(), [terrain])
  useEffect(() => () => ground.dispose(), [ground])
  return <>
    <mesh geometry={ground} position={[0, -.003, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <meshStandardMaterial color={theme.turf} map={terrain} roughness={.98} vertexColors />
    </mesh>
    <primitive object={vegetation} />
    <Road track={track} theme={theme} />
  </>
}
