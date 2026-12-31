/** Fused, true-scale car motion sampled on the replay clock. Metres and seconds. */
export type MotionTrack = {
  length_m: number
  official_length_m: number | null
  elevation_range_m: number
  origin_provider_m: [number, number, number]
  line_xyz: [number, number, number][]
  pit_lane_sd: [number, number][]
}
type MotionHeader = {
  schema_version: number
  slug: string
  rate_hz: number
  samples: number
  race_start_seconds: number
  track: MotionTrack
  drivers: { driver_id: string; start_m: number; active: [number, number] | null }[]
}
export type CarSample = {
  /** Unwrapped distance from the timing line, so lap = floor(s / length). */
  s: number
  /** Offset to the left of travel. */
  d: number
  speedMps: number
  /** Longitudinal acceleration in m/s². */
  accel: number
}
type Column = { active: [number, number] | null; distance: Float64Array; lateral: Float32Array }

export class RaceMotion {
  readonly track: MotionTrack
  readonly slug: string
  readonly raceStart: number
  readonly driverIds: string[]
  private readonly rate: number
  private readonly columns: Map<string, Column>

  constructor(header: MotionHeader, columns: Map<string, Column>) {
    this.track = header.track
    this.slug = header.slug
    this.rate = header.rate_hz
    this.raceStart = header.race_start_seconds
    this.columns = columns
    this.driverIds = [...columns.keys()]
  }

  /** Cubic Hermite between samples: continuous position and speed at any frame rate. */
  sample(driverId: string, seconds: number, out: CarSample): boolean {
    const column = this.columns.get(driverId)
    if (!column?.active || !Number.isFinite(seconds) || seconds < column.active[0] || seconds > column.active[1]) return false
    const { distance, lateral } = column
    const last = distance.length - 1
    const at = Math.min(Math.max(seconds * this.rate, 0), last)
    const i = Math.min(Math.floor(at), last - 1)
    const u = at - i
    const p0 = distance[Math.max(0, i - 1)], p1 = distance[i], p2 = distance[i + 1], p3 = distance[Math.min(last, i + 2)]
    // Slopes limited to three chords keep the curve monotone, so cars never roll backwards.
    const chord = p2 - p1
    const m1 = Math.min((p2 - p0) / 2, 3 * chord), m2 = Math.min((p3 - p1) / 2, 3 * chord)
    const a = 2 * p1 - 2 * p2 + m1 + m2
    const b = -3 * p1 + 3 * p2 - 2 * m1 - m2
    out.s = ((a * u + b) * u + m1) * u + p1
    out.speedMps = Math.max(0, ((3 * a * u + 2 * b) * u + m1) * this.rate)
    const before = distance[Math.max(0, i - 2)], after = distance[Math.min(last, i + 3)]
    out.accel = ((after - p2) / 2 - (p1 - before) / 2) / 3 * this.rate * this.rate
    const ease = u * u * (3 - 2 * u)
    out.d = lateral[i] + (lateral[i + 1] - lateral[i]) * ease
    return true
  }
}

export function decodeMotion(buffer: ArrayBuffer): RaceMotion {
  const view = new DataView(buffer)
  if (buffer.byteLength < 8 || view.getUint32(0, false) !== 0x46314d4f) throw new Error('Not a motion artifact')
  const size = view.getUint32(4, true)
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))) as MotionHeader
  if (header.schema_version !== 1) throw new Error('Unsupported motion schema version')
  const count = header.samples
  const values = new Int16Array(buffer, 8 + size)
  if (values.length !== count * 2 * header.drivers.length) throw new Error('Motion artifact is truncated')
  const columns = new Map<string, Column>()
  header.drivers.forEach((driver, index) => {
    const distance = new Float64Array(count), lateral = new Float32Array(count)
    const offset = index * 2 * count
    let centimetres = 0
    for (let i = 0; i < count; i++) {
      centimetres += values[offset + i]
      distance[i] = driver.start_m + centimetres / 100
      lateral[i] = values[offset + count + i] / 100
    }
    columns.set(driver.driver_id, { active: driver.active, distance, lateral })
  })
  return new RaceMotion(header, columns)
}

export type TrackPose = { x: number; y: number; z: number; tx: number; ty: number; slope: number }

/** Smooth lookups along the closed circuit line, in provider axes relative to the track origin. */
export class TrackPath {
  readonly length: number
  readonly count: number
  readonly step: number
  readonly line: [number, number, number][]

  constructor(track: MotionTrack) {
    this.line = track.line_xyz
    this.length = track.length_m
    this.count = this.line.length
    this.step = this.length / this.count
  }

  /** Catmull–Rom position and unit tangent at distance s, moved d metres to the left. */
  at(s: number, d: number, out: TrackPose): TrackPose {
    const n = this.count
    const f = (((s % this.length) + this.length) % this.length) / this.step
    const i = Math.floor(f) % n
    const u = f - Math.floor(f)
    const p0 = this.line[(i + n - 1) % n], p1 = this.line[i], p2 = this.line[(i + 1) % n], p3 = this.line[(i + 2) % n]
    const value = (k: 0 | 1 | 2) => .5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u
      + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u)
    const slope = (k: 0 | 1 | 2) => .5 * ((p2[k] - p0[k]) + 2 * (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u
      + 3 * (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u)
    const dx = slope(0), dy = slope(1), size = Math.hypot(dx, dy) || 1
    out.tx = dx / size
    out.ty = dy / size
    out.slope = slope(2) / size
    out.x = value(0) - out.ty * d
    out.y = value(1) + out.tx * d
    out.z = value(2)
    return out
  }

  /** Signed curvature (1/m), positive when turning left. */
  curvature(s: number, reach = 12) {
    const a = this.at(s - reach, 0, { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 })
    const b = this.at(s + reach, 0, { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 })
    return Math.asin(Math.max(-1, Math.min(1, a.tx * b.ty - a.ty * b.tx))) / (2 * reach)
  }
}

const cache = new Map<string, Promise<RaceMotion>>()
/** Keeps the latest two artifacts; a failed request is retried on the next call. */
export function loadMotion(url: string): Promise<RaceMotion> {
  const existing = cache.get(url)
  if (existing) return existing
  const request = fetch(url).then(async (response) => {
    if (!response.ok) throw new Error(`Motion unavailable (${response.status})`)
    return decodeMotion(await response.arrayBuffer())
  })
  request.catch(() => cache.delete(url))
  cache.set(url, request)
  while (cache.size > 2) cache.delete(cache.keys().next().value!)
  return request
}
