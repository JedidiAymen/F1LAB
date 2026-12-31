/**
 * Original procedural ground-effect Formula 1 car, in metres.
 * Overall proportions follow the public 2022–2025 technical regulations: 2.0 m wide, 3.6 m wheelbase,
 * 720 mm tyres. Forward is +Z, up is +Y and the car's left is +X. Bodywork is our own shape.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Livery } from '@/lib/liveries'

export const FRONT_AXLE = 1.72
export const REAR_AXLE = -1.88
export const TYRE_RADIUS = .36

type Section = [z: number, bottom: number, top: number, halfWidth: number, taper: number]

function paint(geometry: THREE.BufferGeometry, color: string) {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry
  if (shape !== geometry) geometry.dispose()
  const { r, g, b } = new THREE.Color(color)
  const count = shape.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3)
  shape.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  shape.deleteAttribute('uv')
  return shape
}

function join(parts: THREE.BufferGeometry[]) {
  const result = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  return result
}

/** Skin smooth superellipse sections. u runs nose to tail and v runs around from the belly. */
function loft(sections: Section[], offset: (z: number) => [number, number] = () => [0, 0], rings = 56, slices = 28, exponent = 2.7) {
  const curves = [0, 1, 2, 3, 4].map((k) => sections.map((section) => section[k]))
  const sample = (values: number[], t: number) => {
    const f = t * (values.length - 1), i = Math.min(Math.floor(f), values.length - 2), u = f - i
    const p1 = values[i], p2 = values[i + 1], p0 = values[i - 1] ?? 2 * p1 - p2, p3 = values[i + 2] ?? 2 * p2 - p1
    const smooth = .5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u)
    return Math.min(Math.max(smooth, Math.min(p1, p2) - .015), Math.max(p1, p2) + .015)
  }
  const position: number[] = [], uv: number[] = [], index: number[] = []
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings
    const [z, bottom, top, half, taper] = curves.map((curve) => sample(curve, t))
    const [ox, oy] = offset(z)
    for (let slice = 0; slice <= slices; slice++) {
      const angle = -Math.PI / 2 + slice / slices * Math.PI * 2
      const c = Math.cos(angle), n = Math.sin(angle)
      const x = Math.sign(c) * Math.abs(c) ** (2 / exponent), y = Math.sign(n) * Math.abs(n) ** (2 / exponent)
      const height = (y + 1) / 2
      position.push(ox + x * half * (1 - taper * height), oy + bottom + height * (top - bottom), z)
      uv.push(t, slice / slices)
      if (ring && slice) {
        const a = ring * (slices + 1) + slice, b = a - slices - 1
        index.push(a - 1, b - 1, a, a, b - 1, b)
      }
    }
  }
  for (const [ring, flip] of [[0, false], [rings, true]] as const) {
    const start = ring * (slices + 1)
    for (let i = 1; i < slices - 1; i++) index.push(...(flip ? [start, start + i + 1, start + i] : [start, start + i, start + i + 1]))
  }
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  shape.setIndex(index)
  shape.computeVertexNormals()
  // Loft winding depends on section order; make every normal face outwards.
  const normals = shape.getAttribute('normal'), points = shape.getAttribute('position')
  const middle = Math.floor(rings / 2) * (slices + 1) + Math.floor(slices / 4)
  const [mx] = offset(points.getZ(middle))
  if ((points.getX(middle) - mx) * normals.getX(middle) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]
    shape.setIndex(index)
    shape.computeVertexNormals()
  }
  return shape
}

/** An aerofoil swept across the car. Each station returns height, z, chord and pitch. */
function aerofoil(half: number, station: (x: number) => [y: number, z: number, chord: number, pitch: number], thickness = .09, steps = 28) {
  const profile: [number, number][] = [[.5, 0], [.3, .55], [0, .8], [-.3, .5], [-.5, .06], [-.5, -.06], [-.3, -.1], [0, -.18], [.3, -.2]]
  const position: number[] = [], index: number[] = [], size = profile.length
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps * 2 - 1) * half
    const [y, z, chord, pitch] = station(x)
    const c = Math.cos(pitch), s = Math.sin(pitch)
    for (const [along, up] of profile) {
      const pz = along * chord, py = up * chord * thickness
      position.push(x, y + py * c - pz * s, z + pz * c + py * s)
    }
    if (!i) continue
    for (let j = 0; j < size; j++) {
      const a = i * size + j, b = i * size + (j + 1) % size
      index.push(a, b, a - size, b, b - size, a - size)
    }
  }
  for (const start of [0, steps * size]) for (let j = 1; j < size - 1; j++) index.push(...(start ? [start, start + j + 1, start + j] : [start, start + j, start + j + 1]))
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  shape.setIndex(index)
  const flat = shape.toNonIndexed()
  flat.computeVertexNormals()
  shape.dispose()
  return flat
}

/** Thin vertical plate drawn in the side view (z, y) and placed at x. */
function plate(outline: [z: number, y: number][], x: number, thickness = .018, lean = 0) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)))
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
    .rotateY(Math.PI / 2).rotateZ(lean).translate(x - thickness / 2, 0, 0)
}

function tube(points: [number, number, number][], radius: number, segments = 14, sides = 8) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, sides, false)
}

/** Flat suspension arm with an aerodynamic section. */
function arm(from: [number, number, number], to: [number, number, number], width = .05) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to)
  return new THREE.CylinderGeometry(.012, .012, a.distanceTo(b), 6).scale(1, 1, width / .024)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
    .translate(...a.add(b).multiplyScalar(.5).toArray())
}

const chassis: Section[] = [
  [2.62, .17, .235, .07, .1], [2.42, .165, .29, .125, .15], [2.1, .16, .375, .155, .2], [1.72, .15, .47, .18, .24],
  [1.25, .12, .565, .225, .26], [.8, .09, .625, .285, .26], [.42, .07, .655, .345, .2], [.05, .06, .655, .365, .18],
  [-.22, .06, .70, .36, .32], [-.42, .06, .90, .35, .62], [-.72, .06, .935, .345, .68], [-1.1, .07, .86, .31, .7],
  [-1.5, .09, .72, .25, .66], [-1.95, .14, .53, .17, .5], [-2.32, .21, .39, .10, .2],
]

const sidepod: Section[] = [
  [.62, .34, .56, .19, .05], [.45, .28, .585, .235, .06], [.1, .2, .585, .255, .1], [-.35, .14, .56, .25, .16],
  [-.85, .1, .49, .215, .24], [-1.3, .09, .39, .155, .3], [-1.65, .1, .29, .09, .3], [-1.85, .12, .22, .05, .2],
]
const podOffset = (z: number): [number, number] => [THREE.MathUtils.lerp(.50, .2, THREE.MathUtils.smoothstep(-z, .1, 1.85)), 0]

export type CarParts = {
  body: THREE.BufferGeometry
  panels: THREE.BufferGeometry
  carbon: THREE.BufferGeometry
  light: THREE.BufferGeometry
}

export function makeCarParts(livery: Livery, camera: 'black' | 'yellow'): CarParts {
  const panels: THREE.BufferGeometry[] = []
  const carbon: THREE.BufferGeometry[] = []
  const black = '#0d0e10', satin = '#1b1d21'

  for (const side of [-1, 1]) {
    const pod = loft(sidepod, podOffset, 36, 24, 3)
    panels.push(paint(side < 0 ? pod : pod.applyMatrix4(new THREE.Matrix4()), livery.base))
    if (side < 0) {
      const mirrored = panels[panels.length - 1]
      mirrored.scale(-1, 1, 1)
      const p = mirrored.getAttribute('position').array, n = mirrored.getAttribute('normal').array
      for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) {
        [p[i + k], p[i + 3 + k]] = [p[i + 3 + k], p[i + k]];
        [n[i + k], n[i + 3 + k]] = [n[i + 3 + k], n[i + k]]
      }
    }
    // Radiator inlet and the accent blade above it.
    carbon.push(paint(new THREE.CylinderGeometry(1, 1, .02, 20).rotateX(Math.PI / 2).scale(.165, .085, 1).translate(side * .5, .455, .622), '#020203'))
    panels.push(paint(new THREE.BoxGeometry(.4, .022, .16).translate(side * .5, .585, .55), livery.accent))
    // Front wing endplate, rear wing endplate and rear brake winglets.
    panels.push(paint(plate([[2.62, .07], [2.66, .15], [2.42, .32], [2.12, .33], [2.06, .07]], side * .985, .016), livery.accent))
    panels.push(paint(plate([[-2.18, .30], [-2.12, .62], [-2.16, .93], [-2.66, .93], [-2.68, .62], [-2.5, .30]], side * .5, .02), livery.wing))
    carbon.push(paint(plate([[-1.72, .5], [-1.72, .72], [-2.08, .74], [-2.08, .5]], side * .63, .012), satin))
    // Front wheel wake deflector.
    carbon.push(paint(new THREE.TorusGeometry(.385, .012, 4, 14, 1.15).rotateY(Math.PI / 2).rotateX(.05).scale(8, 1, 1).translate(side * .76, .37, FRONT_AXLE), satin))
    // Floor edge fence and turning vanes.
    carbon.push(paint(plate([[1.02, .05], [.98, .26], [.5, .2], [.4, .05]], side * .72, .012), satin))
    carbon.push(paint(plate([[1.06, .05], [1.02, .3], [.62, .24], [.5, .05]], side * .52, .012), satin))
    // Suspension: two wishbones, a push rod and the track rod for each front and rear corner.
    const hub = side * .72
    carbon.push(...[
      arm([side * .17, .44, 1.98], [hub, .48, FRONT_AXLE]), arm([side * .2, .47, 1.42], [hub, .48, FRONT_AXLE]),
      arm([side * .16, .22, 2.0], [hub, .23, FRONT_AXLE]), arm([side * .2, .2, 1.38], [hub, .23, FRONT_AXLE]),
      arm([side * .19, .5, 1.6], [hub, .26, FRONT_AXLE], .03), arm([side * .17, .34, 1.9], [hub, .37, FRONT_AXLE + .1], .04),
      arm([side * .16, .44, -1.45], [hub, .5, REAR_AXLE]), arm([side * .1, .4, -2.12], [hub, .5, REAR_AXLE]),
      arm([side * .2, .2, -1.42], [hub, .22, REAR_AXLE]), arm([side * .1, .22, -2.12], [hub, .22, REAR_AXLE]),
      arm([side * .1, .33, REAR_AXLE], [hub, .36, REAR_AXLE], .05),
    ].map((part) => paint(part, black)))
    // Mirrors.
    panels.push(paint(new THREE.SphereGeometry(1, 12, 8).scale(.1, .045, .045).translate(side * .56, .72, .5), livery.base))
    carbon.push(paint(new THREE.BoxGeometry(.17, .065, .006).translate(side * .56, .72, .455), '#5b6670'))
    carbon.push(paint(tube([[side * .33, .62, .46], [side * .44, .68, .49], [side * .52, .705, .5]], .009), black))
    // Rear wing supports and exhaust-side bodywork.
    carbon.push(paint(plate([[-2.12, .36], [-2.3, .84], [-2.42, .84], [-2.26, .36]], side * .06, .014), black))
    // Halo side hoops.
    carbon.push(paint(tube([[0, .905, .38], [side * .13, .925, .3], [side * .25, .925, .06], [side * .27, .9, -.2], [side * .24, .82, -.42]], .03, 22, 10), satin))
  }

  // Four-element front wing: a low central plane that rises and sweeps back to the endplates.
  for (let element = 0; element < 4; element++) {
    const inner = element ? .14 : 0
    const geometry = aerofoil(.98, (x) => {
      const out = Math.abs(x) / .98
      const rise = .012 * Math.sin(out * Math.PI) + element * .047 * (.55 + .45 * Math.min(1, out / .4))
      return [.085 + rise, 2.52 - element * .115 - out * out * .1, .155 - element * .008, .1 + element * .12 * (.5 + .5 * out)]
    })
    if (inner) { /* Upper flaps meet the nose, matching the regulation layout. */ }
    panels.push(paint(geometry, element === 0 ? '#15161a' : element === 3 ? livery.accent : livery.wing))
  }
  // Rear wing: mainplane, DRS flap and beam wings.
  panels.push(paint(aerofoil(.49, (x) => [.80 + .035 * (Math.abs(x) / .49) ** 3, -2.3, .30, .16], .1, 14), livery.wing))
  panels.push(paint(aerofoil(.49, () => [.905, -2.53, .2, .62], .08, 8), livery.base))
  carbon.push(paint(aerofoil(.47, () => [.42, -2.3, .19, .25], .1, 8), satin))
  carbon.push(paint(aerofoil(.47, () => [.49, -2.42, .15, .5], .1, 8), satin))
  // Engine cover fin.
  panels.push(paint(plate([[-.95, .85], [-1.35, .93], [-1.95, .84], [-2.1, .62], [-1.95, .5], [-1.45, .7]], 0, .012), livery.base))
  // Floor, plank and diffuser.
  const floor = new THREE.Shape([[.3, 1.12], [.62, .95], [.79, .55], [.8, -1.2], [.6, -1.5], [.5, -2.05], [-.5, -2.05], [-.6, -1.5], [-.8, -1.2], [-.79, .55], [-.62, .95], [-.3, 1.12]]
    .map(([x, z]) => new THREE.Vector2(x, z)))
  carbon.push(paint(new THREE.ExtrudeGeometry(floor, { depth: .03, bevelEnabled: false }).rotateX(Math.PI / 2).scale(1, 1, 1).translate(0, .075, 0), '#141519'))
  carbon.push(paint(new THREE.BoxGeometry(.98, .012, .52).rotateX(.38).translate(0, .19, -2.2), '#141519'))
  for (const x of [-.48, -.24, .24, .48]) carbon.push(paint(plate([[-1.96, .06], [-1.96, .11], [-2.44, .31], [-2.44, .13]], x, .01), black))
  // Cockpit, seat surround, halo pillar, air intake and roll hoop camera.
  carbon.push(paint(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(.235, .05, .46).translate(0, .638, .06), '#050506'))
  carbon.push(paint(tube([[0, .60, .74], [0, .77, .57], [0, .905, .38]], .022, 12, 8), satin))
  carbon.push(paint(new THREE.CylinderGeometry(1, 1, .02, 20).rotateX(Math.PI / 2 - .25).scale(.1, .085, 1).translate(0, .85, -.335), '#020203'))
  carbon.push(paint(new THREE.BoxGeometry(.2, .05, .09).translate(0, 1.0, -.55), camera === 'yellow' ? '#ffe600' : '#0b0b0c'))
  carbon.push(paint(new THREE.CylinderGeometry(.012, .02, .06, 8).translate(0, .955, -.55), black))
  // Steering wheel and driver.
  carbon.push(paint(new THREE.BoxGeometry(.25, .11, .03).rotateX(-.35).translate(0, .66, .4), '#26282d'))
  panels.push(paint(new THREE.SphereGeometry(.145, 20, 14).scale(.92, 1, 1.1).translate(0, .775, -.05), livery.accent))
  carbon.push(paint(new THREE.SphereGeometry(.149, 18, 8, Math.PI * .08, Math.PI * .84, Math.PI * .38, Math.PI * .2).scale(.92, 1, 1.1).translate(0, .775, -.05), '#08090b'))

  return {
    body: loft(chassis), panels: join(panels), carbon: join(carbon),
    light: new THREE.BoxGeometry(.1, .1, .02).translate(0, .33, -2.42),
  }
}

/** Wheel with slick shoulders and a covered rim. Rotates about X. */
export function makeWheel(width: number, detail = 32) {
  const half = width / 2
  const tyre = new THREE.LatheGeometry([
    [.235, -half + .02], [.27, -half + .005], [.325, -half + .008], [.35, -half + .035], [TYRE_RADIUS, -half + .08],
    [TYRE_RADIUS, half - .08], [.35, half - .035], [.325, half - .008], [.27, half - .005], [.235, half - .02],
  ].map(([r, y]) => new THREE.Vector2(r, y)), detail).rotateZ(Math.PI / 2)
  const parts = [paint(tyre, '#17181a')]
  for (const side of [-1, 1]) {
    parts.push(paint(new THREE.CylinderGeometry(.236, .236, .012, detail).rotateZ(Math.PI / 2).translate(side * (half - .022), 0, 0), '#26282c'))
    parts.push(paint(new THREE.CylinderGeometry(.045, .045, .03, 12).rotateZ(Math.PI / 2).translate(side * (half - .012), 0, 0), '#8c9298'))
    for (let i = 0; i < 5; i++) {
      parts.push(paint(new THREE.BoxGeometry(.006, .15, .022).translate(side * (half - .013), .13, 0).rotateX(i / 5 * Math.PI * 2), '#5c6168'))
    }
  }
  return join(parts)
}

/** Sidewall band that carries the live tyre compound colour. */
export function makeCompoundBand(width: number) {
  const bands = [-1, 1].flatMap((side) => [0, 1].map((half) =>
    new THREE.RingGeometry(.287, .312, 18, 1, half * Math.PI + .25, Math.PI - .5).rotateY(side * Math.PI / 2).translate(side * (width / 2 - .002), 0, 0)))
  return join(bands)
}

/** Paint the chassis in its own UV space: u runs nose to tail, v around from the belly. */
export function makeLiveryTexture(livery: Livery, number: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const g = canvas.getContext('2d')!
  g.fillStyle = livery.base
  g.fillRect(0, 0, 1024, 512)
  // v=0 and v=1 are the belly, v=.5 is the spine.
  const mirrored = (draw: () => void) => {
    draw()
    g.save(); g.translate(0, 512); g.scale(1, -1); draw(); g.restore()
  }
  mirrored(() => {
    g.fillStyle = livery.second
    g.beginPath(); g.moveTo(0, 0); g.lineTo(1024, 0); g.lineTo(1024, 190); g.lineTo(760, 128); g.lineTo(420, 116); g.lineTo(150, 88); g.lineTo(0, 100); g.fill()
    g.fillStyle = livery.accent
    g.beginPath(); g.moveTo(560, 122); g.lineTo(760, 128); g.lineTo(1024, 190); g.lineTo(1024, 212); g.lineTo(750, 142); g.lineTo(560, 130); g.fill()
  })
  g.fillStyle = livery.second
  g.beginPath(); g.moveTo(700, 256); g.lineTo(1024, 205); g.lineTo(1024, 307); g.fill()
  g.fillStyle = livery.accent
  g.fillRect(0, 150, 34, 212)
  g.fillStyle = livery.number
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'italic 900 74px "Titillium Web", "Barlow Condensed", sans-serif'
  g.save(); g.translate(196, 256); g.rotate(Math.PI / 2); g.scale(1.15, 1); g.fillText(String(number), 0, 4); g.restore()
  g.save(); g.translate(715, 186); g.scale(1, -1); g.fillText(String(number), 0, 0); g.restore()
  g.save(); g.translate(715, 326); g.fillText(String(number), 0, 0); g.restore()
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
