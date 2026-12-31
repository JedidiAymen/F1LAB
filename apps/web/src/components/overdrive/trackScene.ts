/**
 * Circuit geometry in metres from the fused 3D line. Path and elevation come from position data.
 * Road width, kerbs, barriers and scenery are illustrative and never feed timing or position.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { MotionTrack, TrackPath, TrackPose } from '@/lib/motion'

export type Venue = {
  halfWidth: number
  barrier: number
  setting: 'parkland' | 'city' | 'hills'
  grass: string
  asphalt: string
  treeCount: number
  buildingCount: number
}
const venues: Record<string, Venue> = {
  'monza-2025': { halfWidth: 5.6, barrier: 20, setting: 'parkland', grass: '#56703a', asphalt: '#4a4b4f', treeCount: 9000, buildingCount: 0 },
  'monaco-2023': { halfWidth: 5, barrier: 1.3, setting: 'city', grass: '#8b8a84', asphalt: '#505155', treeCount: 420, buildingCount: 620 },
  'brazil-2024': { halfWidth: 6.4, barrier: 17, setting: 'hills', grass: '#587a3b', asphalt: '#47484c', treeCount: 3200, buildingCount: 260 },
}
export const venueFor = (slug: string): Venue => venues[slug] ?? venues['monza-2025']

const blankPose = (): TrackPose => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 })
/** Provider axes (x, y north, z up) to scene axes (x, y up, −z north). */
export const toScene = (pose: TrackPose, out: THREE.Vector3) => out.set(pose.x, pose.z, -pose.y)

export type Layout = {
  path: TrackPath
  venue: Venue
  count: number
  step: number
  curvature: Float32Array
  /** Left and right road edges as offsets from the driven line. */
  left: Float32Array
  right: Float32Array
  /** Distance available on each side before another part of the circuit is closer. */
  roomLeft: Float32Array
  roomRight: Float32Array
  pit: { start: number; side: 1 | -1; offsets: Float32Array } | null
}

function smoothLoop(values: Float32Array, reach: number) {
  const n = values.length, out = new Float32Array(n)
  let sum = 0
  for (let i = -reach; i <= reach; i++) sum += values[(i + n) % n]
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * reach + 1)
    sum += values[(i + reach + 1) % n] - values[(i - reach + n) % n]
  }
  return out
}

export function buildLayout(track: MotionTrack, path: TrackPath, slug: string): Layout {
  const venue = venueFor(slug)
  const count = Math.round(path.length / 2.5)
  const step = path.length / count
  const raw = new Float32Array(count)
  for (let i = 0; i < count; i++) raw[i] = path.curvature(i * step, 9)
  const curvature = smoothLoop(raw, 3)
  // The driven line clips the inside of each corner, so the road centre sits to the outside of it.
  const shift = smoothLoop(curvature.map((k) => -Math.tanh(k * 70) * (venue.halfWidth - 1.7)), 9)
  const left = shift.map((v) => v + venue.halfWidth), right = shift.map((v) => v - venue.halfWidth)

  const line = Array.from({ length: Math.ceil(count / 2) }, (_, i) => path.at(i * 2 * step, 0, blankPose()))
  const probe = blankPose()
  const room = (side: 1 | -1) => {
    const out = new Float32Array(count)
    for (let i = 0; i < count; i += 2) {
      let free = 2
      for (const reach of [6, 9, 13, 18, 25, 34, 46]) {
        path.at(i * step, side * reach, probe)
        let clear = true
        for (let j = 0; j < line.length; j++) {
          if ((line[j].x - probe.x) ** 2 + (line[j].y - probe.y) ** 2 < (reach - 1) ** 2) { clear = false; break }
        }
        if (!clear) break
        free = reach
      }
      out[i] = free
      if (i + 1 < count) out[i + 1] = free
    }
    const limited = out.map((_, i) => Math.min(...[-4, -2, 0, 2, 4].map((k) => out[(i + k + count) % count])))
    return smoothLoop(limited, 3)
  }

  let pit: Layout['pit'] = null
  if (track.pit_lane_sd.length > 10) {
    const rows = track.pit_lane_sd
    const span = Math.round((rows[rows.length - 1][0] - rows[0][0]) / step)
    if (span > 20 && span < count * .5) {
      const middle = rows[Math.floor(rows.length / 2)][1]
      const side = middle > 0 ? 1 as const : -1 as const
      const offsets = new Float32Array(span + 1)
      for (let i = 0, j = 0; i <= span; i++) {
        const s = rows[0][0] + i * step
        while (j < rows.length - 2 && rows[j + 1][0] < s) j++
        const u = THREE.MathUtils.clamp((s - rows[j][0]) / (rows[j + 1][0] - rows[j][0]), 0, 1)
        offsets[i] = rows[j][1] + (rows[j + 1][1] - rows[j][1]) * u
      }
      const minimum = venue.halfWidth * 1.6 + 5
      for (let i = 0; i <= span; i++) {
        const blend = THREE.MathUtils.smoothstep(Math.min(i, span - i), 0, 26)
        offsets[i] = side * THREE.MathUtils.lerp(venue.halfWidth, Math.max(Math.abs(offsets[i]), minimum), blend)
      }
      pit = { start: Math.round(((rows[0][0] % path.length) + path.length) % path.length / step) % count, side, offsets }
    }
  }
  return { path, venue, count, step, curvature, left, right, roomLeft: room(1), roomRight: room(-1), pit }
}

class Mesher {
  position: number[] = []
  color: number[] = []
  uv: number[] = []
  index: number[] = []
  private readonly point = new THREE.Vector3()
  private readonly pose = blankPose()
  private readonly layout: Layout
  constructor(layout: Layout) { this.layout = layout }

  vertex(i: number, offset: number, lift: number, color: THREE.Color, v = 0) {
    this.layout.path.at(i * this.layout.step, offset, this.pose)
    toScene(this.pose, this.point)
    this.position.push(this.point.x, this.point.y + lift, this.point.z)
    this.color.push(color.r, color.g, color.b)
    this.uv.push(v, i * this.layout.step / 6)
    return this.position.length / 3 - 1
  }
  /** Corners ordered so an upward or track-facing surface is front-facing. */
  quad(a: number, b: number, c: number, d: number) { this.index.push(a, b, c, c, b, d) }

  /** Shared-vertex strip across [offset, lift, colour] columns, repeated for every step in the range. */
  strip(from: number, to: number, columns: (i: number) => [offset: number, lift: number, color: THREE.Color][]) {
    let previous: number[] | null = null
    for (let i = from; i <= to; i++) {
      const row = columns(i).map(([offset, lift, color]) => this.vertex(i, offset, lift, color, offset / 6))
      if (previous) for (let k = 1; k < row.length; k++) this.quad(previous[k - 1], previous[k], row[k - 1], row[k])
      previous = row
    }
  }
  build() {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    shape.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3))
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    shape.setIndex(this.index)
    shape.computeVertexNormals()
    return shape
  }
}

const at = (values: Float32Array, i: number) => values[((i % values.length) + values.length) % values.length]
const tint = (hex: string, amount = 1) => new THREE.Color(hex).multiplyScalar(amount)

function inPit(layout: Layout, i: number) {
  if (!layout.pit) return -1
  const k = ((i - layout.pit.start) % layout.count + layout.count) % layout.count
  return k < layout.pit.offsets.length ? k : -1
}

export function buildRoad(layout: Layout) {
  const { count, venue, left, right } = layout
  const mesh = new Mesher(layout)
  const base = tint(venue.asphalt), rubber = tint(venue.asphalt, .56), dusty = tint(venue.asphalt, 1.13)
  mesh.strip(0, count, (i) => {
    const l = at(left, i), r = at(right, i)
    return [[l, 0, dusty], [Math.min(l - .5, 2.4), 0, base], [Math.min(l - .8, .95), 0, rubber],
      [Math.max(r + .8, -.95), 0, rubber], [Math.max(r + .5, -2.4), 0, base], [r, 0, dusty]]
  })
  if (layout.pit) {
    const { start, offsets } = layout.pit
    mesh.strip(start, start + offsets.length - 1, (i) => {
      const centre = offsets[i - start]
      return [[centre + 4.5, .012, dusty], [centre, .012, base], [centre - 4.5, .012, dusty]]
    })
  }
  return mesh.build()
}

/** Bold outline used only in wide views, where the true road would be a pixel wide. */
export function buildOverviewRibbon(layout: Layout) {
  const mesh = new Mesher(layout)
  const white = tint('#ffffff'), road = tint('#26272c')
  mesh.strip(0, layout.count, () => [[17, 2.5, white], [13.6, 2.5, white]])
  mesh.strip(0, layout.count, () => [[13.6, 2.6, road], [-13.6, 2.6, road]])
  mesh.strip(0, layout.count, () => [[-13.6, 2.5, white], [-17, 2.5, white]])
  return mesh.build()
}

export function buildMarkings(layout: Layout) {
  const { count, left, right, curvature, step } = layout
  const mesh = new Mesher(layout)
  const white = tint('#e9e9e6'), red = tint('#c9141d')
  mesh.strip(0, count, (i) => [[at(left, i) - .1, .012, white], [at(left, i) - .32, .012, white]])
  mesh.strip(0, count, (i) => [[at(right, i) + .32, .012, white], [at(right, i) + .1, .012, white]])
  // Kerbs line the inside of corners and the outside of their exits.
  const block = Math.max(1, Math.round(2 / step))
  for (let i = 0; i < count; i++) {
    const here = at(curvature, i), before = at(curvature, i - Math.round(26 / step))
    const color = Math.floor(i / block) % 2 ? white : red
    for (const side of [1, -1] as const) {
      if (!(here * side > .0042 || before * -side > .0062)) continue
      const edge = side > 0 ? left : right
      const e0 = at(edge, i), e1 = at(edge, i + 1), width = 1.25 * side
      const inner = [mesh.vertex(i, e0, .015, color), mesh.vertex(i + 1, e1, .015, color)]
      const crest = [mesh.vertex(i, e0 + width * .6, .075, color), mesh.vertex(i + 1, e1 + width * .6, .075, color)]
      const outer = [mesh.vertex(i, e0 + width, .02, color), mesh.vertex(i + 1, e1 + width, .02, color)]
      if (side > 0) { mesh.quad(crest[0], inner[0], crest[1], inner[1]); mesh.quad(outer[0], crest[0], outer[1], crest[1]) }
      else { mesh.quad(inner[0], crest[0], inner[1], crest[1]); mesh.quad(crest[0], outer[0], crest[1], outer[1]) }
    }
  }
  // Grid slots, 8 m apart and staggered, behind the timing line.
  const slot = (s: number, d: number) => {
    const i = s / step
    const bar = (from: number, to: number, a: number, b: number) => {
      const p = [mesh.vertex(i + from / step, d + a, .014, white), mesh.vertex(i + from / step, d + b, .014, white),
        mesh.vertex(i + to / step, d + a, .014, white), mesh.vertex(i + to / step, d + b, .014, white)]
      mesh.quad(p[0], p[1], p[2], p[3])
    }
    bar(-.15, .1, 1.25, -1.25); bar(-1.6, 0, 1.25, 1.1); bar(-1.6, 0, -1.1, -1.25)
  }
  for (let k = 0; k < 20; k++) slot(layout.path.length - 14 - k * 8, (at(left, 0) + at(right, 0)) / 2 + (k % 2 ? -2.3 : 2.3))
  // Chequered timing line.
  const black = tint('#101113')
  const l = at(left, 0), r = at(right, 0), cells = 18
  for (let row = 0; row < 3; row++) for (let k = 0; k < cells; k++) {
    const color = (row + k) % 2 ? white : black
    const a = l + (r - l) * k / cells, b = l + (r - l) * (k + 1) / cells
    const z0 = (row * .55 - .8) / step, z1 = ((row + 1) * .55 - .8) / step
    mesh.quad(mesh.vertex(z0, a, .02, color), mesh.vertex(z0, b, .02, color), mesh.vertex(z1, a, .02, color), mesh.vertex(z1, b, .02, color))
  }
  if (layout.pit) {
    const { start, offsets } = layout.pit
    for (const edge of [4.3, -4.3]) mesh.strip(start + 12, start + offsets.length - 13, (i) =>
      [[offsets[i - start] + edge + .08, .024, white], [offsets[i - start] + edge - .08, .024, white]])
  }
  return mesh.build()
}

const barrierOffset = (layout: Layout, i: number, side: 1 | -1) => {
  const edge = side > 0 ? at(layout.left, i) : -at(layout.right, i)
  const outside = Math.max(0, -at(layout.curvature, i - 8) * side)
  const wanted = edge + layout.venue.barrier * (1 + Math.min(1.1, outside * 90))
  const room = at(side > 0 ? layout.roomLeft : layout.roomRight, i)
  const k = inPit(layout, i)
  if (k >= 0 && layout.pit!.side === side) return edge + 2.2
  return Math.max(edge + 1.3, Math.min(wanted, room - 1))
}

/** Grass, gravel traps and paved run-off between the road and the surrounding land. */
export function buildVerge(layout: Layout) {
  const { count, venue, left, right, curvature } = layout
  const mesh = new Mesher(layout)
  const grass = tint(venue.grass), deep = tint(venue.grass, .82), gravel = tint('#c9b48a'), paved = tint('#77787b')
  for (const side of [1, -1] as const) {
    const amounts = smoothLoop(new Float32Array(count).map((_, i) =>
      THREE.MathUtils.clamp((-at(curvature, i - 12) * side - .0045) * 260, 0, 1)), 6)
    mesh.strip(0, count, (i) => {
      const edge = side > 0 ? at(left, i) : -at(right, i)
      const wall = barrierOffset(layout, i, side)
      const room = at(side > 0 ? layout.roomLeft : layout.roomRight, i)
      const far = Math.max(wall + .5, Math.min(wall + 34, room))
      const trap = grass.clone().lerp(gravel, venue.setting === 'city' ? 0 : at(amounts, i))
      const pitSide = inPit(layout, i) >= 0 && layout.pit!.side === side
      const surface = venue.setting === 'city' || pitSide ? paved : trap
      const columns: [number, number, THREE.Color][] = [
        [side * (edge - .05), -.02, venue.setting === 'city' ? paved : grass],
        [side * Math.min(edge + 2.4, wall), -.03, venue.setting === 'city' ? paved : grass],
        [side * Math.min(edge + 3, wall), -.04, surface], [side * wall, -.06, surface],
        [side * (wall + .3), -.08, pitSide || venue.setting === 'city' ? paved : grass],
        [side * far, pitSide ? -.1 : -1.4, pitSide ? paved : deep]]
      return side > 0 ? columns.reverse() : columns
    })
  }
  return mesh.build()
}

/** Guard rail with a cap, and tyre-wall colours outside slow corners. */
export function buildBarriers(layout: Layout) {
  const { count, curvature, step, venue } = layout
  const mesh = new Mesher(layout)
  const rail = tint(venue.setting === 'city' ? '#a9adb2' : '#b9bdc1'), low = tint('#6d7176'), blue = tint('#123a9c'), white = tint('#e8eaec'), red = tint('#c21a22')
  for (const side of [1, -1] as const) for (let i = 0; i < count; i++) {
    const a = side * barrierOffset(layout, i, side), b = side * barrierOffset(layout, i + 1, side)
    if (Math.abs(a - b) > 6) continue
    const corner = -at(curvature, i - 8) * side > .009
    const band = Math.floor(i * step / 5) % 2
    const lower = corner ? (band ? red : white) : low, upper = corner ? (band ? red : white) : rail
    const top = corner ? 1.15 : .95
    const wall = (y0: number, y1: number, color: THREE.Color) => {
      const p = [mesh.vertex(i, a, y0, color), mesh.vertex(i, a, y1, color), mesh.vertex(i + 1, b, y0, color), mesh.vertex(i + 1, b, y1, color)]
      mesh.quad(p[0], p[1], p[2], p[3])
    }
    wall(-.4, .35, lower)
    wall(.35, top, upper)
    if (!corner && Math.floor(i * step / 60) % 5 === 0) wall(.4, .88, blue)
  }
  return mesh.build()
}

/** Catch fencing behind the barriers on the main straight and through the streets. */
export function buildFence(layout: Layout) {
  const { count, step, venue } = layout
  const mesh = new Mesher(layout)
  const grey = tint('#ffffff')
  for (const side of [1, -1] as const) for (let i = 0; i < count; i++) {
    const distance = Math.min(i * step, layout.path.length - i * step)
    if (venue.setting !== 'city' && distance > 420) continue
    if (inPit(layout, i) >= 0 && layout.pit!.side === side) continue
    const a = side * (barrierOffset(layout, i, side) + .25), b = side * (barrierOffset(layout, i + 1, side) + .25)
    if (Math.abs(a - b) > 6) continue
    const start = mesh.position.length / 3
    for (const [k, offset] of [[i, a], [i + 1, b]] as const) for (const y of [.9, 3.6]) mesh.vertex(k, offset, y, grey)
    mesh.quad(start, start + 1, start + 2, start + 3)
    mesh.uv.splice(start * 2, 8, i * step, 0, i * step, 2.7, (i + 1) * step, 0, (i + 1) * step, 2.7)
  }
  return mesh.build()
}

export type Ground = { geometry: THREE.BufferGeometry; heightAt: (x: number, z: number) => number }

/** Land that follows circuit elevation and always stays below the paved corridor. */
export function buildGround(layout: Layout): Ground {
  const { path, venue } = layout
  const anchors = Array.from({ length: Math.ceil(path.length / 14) }, (_, i) => toScene(path.at(i * 14, 0, blankPose()), new THREE.Vector3()))
  const box = new THREE.Box3().setFromPoints(anchors)
  const centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
  const span = Math.max(size.x, size.z) + 3600, cells = 170
  const mean = anchors.reduce((sum, p) => sum + p.y, 0) / anchors.length
  const heightAt = (x: number, z: number) => {
    let weight = 0, total = 0, closest = Infinity, low = Infinity
    for (const p of anchors) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      const w = 1 / (d * d + 1e4)
      weight += w; total += w * p.y
      if (d < closest) closest = d
      if (d < 58 ** 2 && p.y < low) low = p.y
    }
    const blended = total / weight, away = Math.sqrt(closest)
    const fade = THREE.MathUtils.smoothstep(away, 200, 1500)
    const roll = venue.setting === 'parkland' ? 2 : venue.setting === 'city' ? 34 : 26
    const land = THREE.MathUtils.lerp(blended, mean, fade) + fade * roll * (Math.sin(x / 410 + 1) * Math.cos(z / 530) + .35)
    return (low < Infinity ? Math.min(low, land) : land) - 1.6
  }
  const geometry = new THREE.PlaneGeometry(span, span, cells, cells).rotateX(-Math.PI / 2).translate(centre.x, 0, centre.z)
  const points = geometry.getAttribute('position'), colors = new Float32Array(points.count * 3)
  const base = tint(venue.setting === 'city' ? '#7d8272' : venue.grass, .82)
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getZ(i)
    points.setY(i, heightAt(x, z))
    const patch = .9 + .12 * Math.sin(x / 73 + Math.sin(z / 91)) * Math.cos(z / 57)
    colors.set([base.r * patch, base.g * patch, base.b * patch], i * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return { geometry, heightAt }
}

export function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Spot = { x: number; y: number; z: number; heading: number; size: number; tone: number }

/** Scatter positions that keep clear of every part of the road, the pits and the stands. */
export function scatter(layout: Layout, ground: Ground, count: number, clearance: number, reach: number, seed: number, avoid: THREE.Vector3[] = []): Spot[] {
  const random = randomFrom(seed), spots: Spot[] = [], pose = blankPose()
  const line = Array.from({ length: Math.ceil(layout.path.length / 8) }, (_, i) => layout.path.at(i * 8, 0, blankPose()))
  for (let tries = 0; tries < count * 6 && spots.length < count; tries++) {
    const s = random() * layout.path.length, side = random() < .5 ? 1 : -1
    layout.path.at(s, side * (clearance + random() ** 1.7 * reach), pose)
    const need = clearance * clearance
    if (line.some((p) => (p.x - pose.x) ** 2 + (p.y - pose.y) ** 2 < need)) continue
    if (avoid.some((p) => (p.x - pose.x) ** 2 + (p.z + pose.y) ** 2 < 42 ** 2)) continue
    spots.push({ x: pose.x, z: -pose.y, y: ground.heightAt(pose.x, -pose.y), heading: Math.atan2(pose.tx, -pose.ty), size: random(), tone: random() })
  }
  return spots
}

export type Stand = { position: THREE.Vector3; heading: number; length: number }

export function placeStands(layout: Layout): Stand[] {
  const stands: Stand[] = [], pose = blankPose()
  const side = layout.pit ? -layout.pit.side as 1 | -1 : 1
  const add = (s: number, which: 1 | -1, length: number) => {
    const i = Math.round(s / layout.step), wall = barrierOffset(layout, i, which)
    if (at(which > 0 ? layout.roomLeft : layout.roomRight, i) < wall + 17) return
    layout.path.at(s, which * (wall + 5), pose)
    // Local +Z runs along the track and local +X rises away from it.
    stands.push({ position: toScene(pose, new THREE.Vector3()), heading: Math.atan2(pose.tx, -pose.ty) + (which > 0 ? 0 : Math.PI), length })
  }
  for (const s of [-260, -170, -80, 10, 100]) add((s + layout.path.length) % layout.path.length, side, 82)
  // One stand outside each major corner.
  let last = -500
  for (let i = 0; i < layout.count; i++) {
    const k = layout.curvature[i], s = i * layout.step
    if (Math.abs(k) > .012 && s - last > 420 && s > 300 && s < layout.path.length - 400) {
      add(s, k > 0 ? -1 : 1, 46)
      last = s
    }
  }
  return stands
}

export function makeStandGeometry(length: number) {
  const steps: THREE.BufferGeometry[] = []
  const color = (shape: THREE.BufferGeometry, hex: string) => {
    const flat = shape.toNonIndexed(), c = tint(hex), n = flat.getAttribute('position').count
    flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3))
    flat.deleteAttribute('uv')
    shape.dispose()
    return flat
  }
  for (let i = 0; i < 9; i++) steps.push(color(new THREE.BoxGeometry(1.3, .9 + i * .75 + 1.6, length).translate(i * 1.3 + .65, (.9 + i * .75) / 2 - .8, 0), '#8f949a'))
  steps.push(color(new THREE.BoxGeometry(12.6, .25, length + 2).rotateZ(.09).translate(6.4, 11.8, 0), '#e4e7ea'))
  steps.push(color(new THREE.BoxGeometry(.2, 1.1, length + 2).translate(.1, 11.1, 0), '#d0101c'))
  for (let z = -length / 2; z <= length / 2; z += length / 6) steps.push(color(new THREE.BoxGeometry(.3, 13.5, .3).translate(12, 5.4, z), '#5b6066'))
  const result = mergeGeometries(steps)
  steps.forEach((part) => part.dispose())
  return result
}

/** Rows of spectators as textured strips facing the circuit. */
export function makeCrowdGeometry(length: number) {
  const rows = Array.from({ length: 9 }, (_, i) => {
    const plane = new THREE.PlaneGeometry(length - 1, 1.05).rotateY(-Math.PI / 2).translate(i * 1.3 + .55, .9 + i * .75 + .5, 0)
    const uv = plane.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * length / 24 + i * .37, (uv.getY(k) + i % 4) / 4)
    return plane
  })
  const result = mergeGeometries(rows)
  rows.forEach((row) => row.dispose())
  return result
}

export function makeCrowdTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const g = canvas.getContext('2d')!, random = randomFrom(12)
  const shirts = ['#c8101e', '#e9e9e9', '#ff7a00', '#1c2c5e', '#0d7a63', '#23262b', '#ffd21f', '#4d7fd0', '#b8bcc0', '#7c1420']
  for (let row = 0; row < 4; row++) for (let x = 3; x < 512; x += 10) {
    if (random() < .1) continue
    const px = x + random() * 4, py = row * 32 + 8 + random() * 5
    g.fillStyle = shirts[Math.floor(random() * shirts.length)]
    g.fillRect(px - 4, py + 5, 8.5, 22)
    g.fillStyle = ['#e2b594', '#a8754f', '#6d4a33', '#f0cbb0'][Math.floor(random() * 4)]
    g.beginPath(); g.arc(px, py + 2, 3.3, 0, 7); g.fill()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function makeTreeTexture(setting: Venue['setting']) {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 256
  const g = canvas.getContext('2d')!, random = randomFrom(setting === 'city' ? 5 : 9)
  g.fillStyle = '#40352a'
  g.fillRect(122, 150, 12, 106)
  // Many small, softly varied leaf clusters read as foliage rather than drawn shapes.
  const [hue, spread] = setting === 'city' ? [96, 14] : [88, 18]
  for (let i = 0; i < 2600; i++) {
    const depth = i / 2600, angle = random() * Math.PI * 2, r = Math.sqrt(random())
    const lobe = .82 + .18 * Math.sin(angle * 5 + 1) + .08 * Math.sin(angle * 9)
    const px = Math.cos(angle) * r * 94 * lobe, py = Math.sin(angle) * r * 88 * lobe
    const lit = 14 + depth * 9 - py / 88 * 8 - px / 94 * 4 + random() * 7
    g.fillStyle = `hsl(${hue + random() * spread} ${24 + random() * 14}% ${lit}%)`
    g.beginPath(); g.ellipse(128 + px, 102 + py, 2.5 + random() * 5, 2 + random() * 4, random() * 3, 0, 7); g.fill()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function makeTreeGeometry() {
  const parts = [0, 1, 2, 3].map((k) => new THREE.PlaneGeometry(1, 1).translate(0, .5, 0).rotateY(k * Math.PI / 2))
  const result = mergeGeometries(parts)
  // Upward normals light the crossed cards evenly. Each card has its own reverse so normals never flip.
  const normal = result.getAttribute('normal')
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0)
  parts.forEach((part) => part.dispose())
  return result
}

export function makeFacadeTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const g = canvas.getContext('2d')!, random = randomFrom(3)
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 256, 256)
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = random() < .3 ? '#8f8a80' : '#4b5562'
    g.fillRect(x * 32 + 8, y * 32 + 7, 15, 19)
    g.fillStyle = '#d5d2ca'
    g.fillRect(x * 32 + 5, y * 32 + 26, 21, 3)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function makeFenceTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  g.strokeStyle = '#8b9096'
  g.lineWidth = 2.4
  for (let i = -64; i <= 64; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 64, 64); g.moveTo(i + 64, 0); g.lineTo(i, 64); g.stroke()
  }
  g.fillStyle = '#6a6f75'
  g.fillRect(0, 0, 4, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  return texture
}

export function makeGrain(kind: 'asphalt' | 'ground') {
  const size = 256, data = new Uint8Array(size * size * 4), random = randomFrom(kind === 'asphalt' ? 1 : 2)
  for (let i = 0; i < size * size; i++) {
    const value = kind === 'asphalt' ? 205 + random() * 50 : 180 + random() * 75
    data.set([value, value, value, 255], i * 4)
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/** Broadcast camera positions outside corners and along straights. */
export function placeCameras(layout: Layout) {
  const spots: { s: number; position: THREE.Vector3 }[] = [], pose = blankPose()
  const spacing = layout.path.length / Math.max(10, Math.round(layout.path.length / 300))
  for (let s = spacing / 2; s < layout.path.length; s += spacing) {
    let best = Math.round(s / layout.step), sharpest = 0
    for (let k = -30; k <= 30; k++) {
      const value = Math.abs(at(layout.curvature, Math.round(s / layout.step) + k))
      if (value > sharpest) { sharpest = value; best = Math.round(s / layout.step) + k }
    }
    const side = at(layout.curvature, best) > 0 ? -1 : 1
    const room = at(side > 0 ? layout.roomLeft : layout.roomRight, best)
    const reach = Math.max(layout.venue.halfWidth + 3, Math.min(barrierOffset(layout, best, side) - .4, room))
    layout.path.at(best * layout.step, side * reach, pose)
    spots.push({ s: ((best * layout.step) % layout.path.length + layout.path.length) % layout.path.length, position: toScene(pose, new THREE.Vector3()).add(new THREE.Vector3(0, 3.4, 0)) })
  }
  return spots
}
