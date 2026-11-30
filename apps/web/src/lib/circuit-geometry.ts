/** Provider XY display geometry; no physical distance or surveyed width is implied. */
export type CircuitGeometry = {
  schema_version?: number
  geometry_id?: string
  centerline_xy: number[][]
  source: string
  quality: string
  closed?: boolean
  coordinate_unit?: string
  start_line?: { xy: number[]; quality: string; basis: string }
  provenance?: { driver_id: string; lap_number: number; closure: string; source_shape: string }
  diagnostics?: { retained_source_points: number; closure_ratio: number; max_sample_gap_seconds: number }
  pit_lane_xy?: null
}

export type TrailPoint = {
  session_time_seconds: number
  track_x: number
  track_y: number
  quality: 'measured' | 'estimated'
}

export type LocationContext = {
  schema_version: number
  driver_id: string
  session_time_seconds: number
  window_seconds: number
  coordinate_system: string
  segments: TrailPoint[][]
  heading_radians: number | null
  heading_quality: 'estimated' | null
  location_available: boolean
}

export type CircuitProjection = {
  path: string
  project: (x: number, y: number) => [number, number]
  lapOrigin: [number, number] | null
}

export function projectCircuit(geometry: CircuitGeometry, width = 900, height = 530, quarterTurn = false): CircuitProjection | null {
  const points = geometry.centerline_xy
  if (points.length < 2 || points.some((point) => point.length !== 2 || !point.every(Number.isFinite))) return null
  const xs = points.map(([x, y]) => quarterTurn ? -y : x)
  const ys = points.map(([x, y]) => quarterTurn ? x : y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  if (Math.max(...xs) === minX && Math.max(...ys) === minY) return null
  const spanX = Math.max(1, Math.max(...xs) - minX)
  const spanY = Math.max(1, Math.max(...ys) - minY)
  const padding = Math.min(80, width * 0.2, height * 0.2)
  const scale = Math.min((width - padding) / spanX, (height - padding) / spanY)
  const offsetX = (width - spanX * scale) / 2
  const offsetY = (height - spanY * scale) / 2
  const project = (x: number, y: number): [number, number] => [
    offsetX + ((quarterTurn ? -y : x) - minX) * scale,
    height - offsetY - ((quarterTurn ? x : y) - minY) * scale,
  ]
  const origin = geometry.start_line?.xy
  return {
    project,
    path: points.map((point, index) => `${index ? 'L' : 'M'}${project(point[0], point[1]).join(' ')}`).join(' '),
    lapOrigin: origin?.length === 2 && origin.every(Number.isFinite) ? project(origin[0], origin[1]) : null,
  }
}

/** The map flips provider Y into screen Y, so its direction angle is negated. */
export function headingScreenDegrees(radians: number | null, quarterTurn = false): number | null {
  return radians == null || !Number.isFinite(radians) ? null : -radians * 180 / Math.PI - (quarterTurn ? 90 : 0)
}

export function projectTrail(context: LocationContext, projection: CircuitProjection) {
  return context.segments.flatMap((segment) => segment.slice(1).map((point, index) => {
    const previous = segment[index]
    return {
      path: `M${projection.project(previous.track_x, previous.track_y).join(' ')} L${projection.project(point.track_x, point.track_y).join(' ')}`,
      estimated: previous.quality === 'estimated' || point.quality === 'estimated',
    }
  }))
}
