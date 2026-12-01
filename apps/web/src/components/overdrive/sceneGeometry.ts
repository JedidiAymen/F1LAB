import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const roadHeight = .016
export const roadHalfWidth = .22
const slices = 18

type BodySection = [z: number, y: number, width: number, height: number]
type Part = [THREE.BufferGeometry, x?: number, y?: number, z?: number]

function merge(parts: Part[]) {
  const geometries = parts.map(([geometry, x = 0, y = 0, z = 0]) => {
    const shape = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    geometry.dispose()
    shape.deleteAttribute('uv')
    return shape.translate(x, y, z)
  })
  const result = mergeGeometries(geometries)
  geometries.forEach((geometry) => geometry.dispose())
  return result
}

function body(sections: BodySection[]) {
  const position: number[] = []
  const index: number[] = []
  sections.forEach(([z, y, width, height], section) => {
    for (let slice = 0; slice < slices; slice++) {
      const angle = slice / slices * Math.PI * 2
      position.push(Math.cos(angle) * width, y + Math.sin(angle) * height, z)
      if (!section) continue
      const current = section * slices + slice
      const next = section * slices + (slice + 1) % slices
      index.push(current - slices, next - slices, current, current, next - slices, next)
    }
  })
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  shape.setIndex(index)
  shape.computeVertexNormals()
  return shape
}

function wing(width: number, depth: number, pitch: number) {
  // The closed airfoil profile is extruded across the width of the car.
  const profile = new THREE.Shape()
  profile.moveTo(-depth / 2, 0)
  profile.quadraticCurveTo(0, depth * .45, depth / 2, 0)
  profile.quadraticCurveTo(0, -depth * .06, -depth / 2, 0)
  const shape = new THREE.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false, curveSegments: 8 })
  shape.translate(0, 0, -width / 2)
  return shape.rotateY(Math.PI / 2).rotateX(pitch)
}

function ellipsoid(x: number, y: number, z: number, detail = 1) {
  return new THREE.IcosahedronGeometry(1, detail).scale(x, y, z)
}

function tire(radius: number, width: number, segments: number) {
  return new THREE.LatheGeometry([
    new THREE.Vector2(0, -width / 2),
    new THREE.Vector2(radius * .86, -width / 2),
    new THREE.Vector2(radius * .98, -width * .36),
    new THREE.Vector2(radius, -width * .20),
    new THREE.Vector2(radius, width * .20),
    new THREE.Vector2(radius * .98, width * .36),
    new THREE.Vector2(radius * .86, width / 2),
    new THREE.Vector2(0, width / 2),
  ], segments).rotateZ(Math.PI / 2)
}

function tube(points: [number, number, number][], r: number, segments = 12) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, r, 6, false)
}

export function makeCarModel(detail: boolean) {
  const shell: Part[] = [
    [body([[-.183,.050,.009,.011],[-.142,.053,.039,.025],[-.083,.064,.051,.040],[-.005,.056,.055,.024],
      [.048,.050,.043,.022],[.107,.049,.029,.021],[.167,.044,.022,.014],[.217,.037,.008,.007]])],
    [wing(.219, .047, -.07), 0, .027, .179],
    [wing(.202, .038, .14), 0, .124, -.170],
  ]
  const rubber: Part[] = []
  const carbon: Part[] = [
    [ellipsoid(.079, .009, .15), 0, .017, -.019],
    [ellipsoid(.030, .008, .053, 2), 0, .078, .006],
    [ellipsoid(.018, .020, .019, 2), 0, .092, -.015],
  ]
  const rims: Part[] = []
  for (const side of [-1, 1]) {
    shell.push([ellipsoid(.037, .023, .078, detail ? 2 : 1), side * .048, .038, -.041])
    shell.push([ellipsoid(.010, .022, .030), side * .103, .035, .180])
    shell.push([ellipsoid(.008, .035, .034), side * .093, .102, -.164])
    for (const [z, radius, width] of [[.111, .036, .030], [-.105, .041, .039]]) {
      rubber.push([tire(radius, width, detail ? 20 : 10), side * .096, radius, z])
      if (detail) {
        const hub = new THREE.CylinderGeometry(radius * .58, radius * .58, .005, 16).rotateZ(Math.PI / 2)
        rims.push([hub, side * (.097 + width / 2), radius, z])
        carbon.push([tube([[side * .035, radius + .013, z - .025], [side * .081, radius, z]], .003, 3)])
        carbon.push([tube([[side * .034, radius - .010, z + .021], [side * .082, radius, z]], .003, 3)])
      }
    }
  }
  carbon.push([tube([[0,.085,.057],[0,.108,.045],[-.025,.106,.023],[-.030,.099,-.020],[-.018,.095,-.037]], .004)])
  carbon.push([tube([[0,.108,.045],[.025,.106,.023],[.030,.099,-.020],[.018,.095,-.037]], .004)])
  if (detail) {
    shell.push([wing(.152, .032, -.08), 0, .100, -.169])
    carbon.push([tube([[0,.052,-.173],[0,.107,-.179]], .008, 4)])
  }
  return {
    shell: merge(shell),
    rubber: merge(rubber),
    carbon: merge(carbon),
    rims: rims.length ? merge(rims) : null,
  }
}

export function makeTreeCrown(pine: boolean) {
  if (pine) return merge([
    [new THREE.ConeGeometry(.70, 1.12, 7).translate(0, -.35, 0)],
    [new THREE.ConeGeometry(.56, 1.02, 7).rotateY(.4).translate(0, .14, 0)],
    [new THREE.ConeGeometry(.34, .70, 7).rotateY(.2).translate(0, .57, 0)],
  ])
  return merge([
    [ellipsoid(.78, .63, .75, 0), -.35, -.08, -.04],
    [ellipsoid(.72, .63, .73, 0), .40, -.04, -.07],
    [ellipsoid(.71, .74, .69, 1), -.04, .31, .16],
  ])
}

export function makeNoiseTexture(kind: 'asphalt' | 'ground') {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  let seed = kind === 'asphalt' ? 138 : 571
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      seed = Math.imul(1664525, seed) + 1013904223 | 0
      const noise = (seed >>> 24) / 255
      const value = kind === 'asphalt' ? 185 + 36 * noise : 174 + 55 * noise
      const offset = (y * size + x) * 4
      data[offset] = value
      data[offset + 1] = value
      data[offset + 2] = value
      data[offset + 3] = 255
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 2
  texture.needsUpdate = true
  return texture
}

export type LandscapeTheme = {
  sky: string
  turf: string
  asphalt: string
  shoulder: string
  trees: string[]
  foliage: 'forest' | 'city' | 'meadow'
}

export function landscapeTheme(layout: string | undefined): LandscapeTheme {
  if (layout?.includes(':9094:')) return {
    sky: '#8eaeb8', turf: '#64786e', asphalt: '#353c45', shoulder: '#949386',
    trees: ['#b4a590', '#8e8d84', '#a39e89', '#bdad96'], foliage: 'city',
  }
  if (layout?.includes(':9636:')) return {
    sky: '#9eaaac', turf: '#638050', asphalt: '#343941', shoulder: '#847b5d',
    trees: ['#4b6941', '#5b7347', '#6b804d', '#3c543f'], foliage: 'meadow',
  }
  return {
    sky: '#92aaa3', turf: '#547050', asphalt: '#373c43', shoulder: '#8f8968',
    trees: ['#405b45', '#58714c', '#789160', '#6b7c4b'], foliage: 'forest',
  }
}
