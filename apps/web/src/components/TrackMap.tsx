import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, Scan, Route, Tags } from 'lucide-react'
import {
  headingScreenDegrees,
  projectCircuit,
  projectTrail,
  type CircuitGeometry,
  type CircuitProjection,
  type LocationContext,
} from '@/lib/circuit-geometry'
import { TrackPath, type RaceMotion, type TrackPose } from '@/lib/motion'
import { compoundColors } from '@/lib/liveries'

type MapDriver = { driver_id: string; acronym: string; name: string; team_color: string }
type MapState = {
  session_time_seconds: number
  drivers: Record<string, {
    track_x: number | null
    track_y: number | null
    location_quality: 'measured' | 'estimated' | null
    position?: number | null
    tyre_compound?: string | null
  }>
  location_context?: LocationContext | null
}

const safeColor = (value: string) =>
  /^#[\da-fA-F]{6}$/.test(`#${value}`) ? `#${value}` : '#97a0a9'

/** Provider coordinates are decimetres; the fused track is metres from its own origin. */
const UNITS = 10
const mapHalfWidth = 6

function useFusedTrack(motion: RaceMotion | null | undefined) {
  return useMemo(() => {
    if (!motion) return null
    const path = new TrackPath(motion.track)
    const [ox, oy] = motion.track.origin_provider_m
    const pose: TrackPose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }
    const provider = (s: number, d: number): [number, number] => {
      path.at(s, d, pose)
      return [(pose.x + ox) * UNITS, (pose.y + oy) * UNITS]
    }
    const line = motion.track.line_xyz.map(([x, y]) => [(x + ox) * UNITS, (y + oy) * UNITS])
    // Number the bends found in the geometry. These are guides, not official turn numbers.
    const corners: { s: number; k: number }[] = []
    for (let s = 0; s < path.length; s += 6) {
      const k = path.curvature(s, 12)
      const last = corners.at(-1)
      if (Math.abs(k) < .0065) continue
      if (last && s - last.s < 65 && Math.sign(last.k) === Math.sign(k)) { if (Math.abs(k) > Math.abs(last.k)) { last.k = k; last.s = s } }
      else corners.push({ s, k })
    }
    const pit = motion.track.pit_lane_sd.map(([s, d]) => provider(s, Math.sign(d) * Math.max(Math.abs(d), 14)))
    return { path, provider, line: [...line, line[0]], corners, pit, pose }
  }, [motion])
}
type FusedTrack = NonNullable<ReturnType<typeof useFusedTrack>>

// Projection/path construction and these static nodes do not repeat during playback.
const CircuitTrace = memo(function CircuitTrace({ projection, fused, scale }: {
  projection: CircuitProjection; fused: FusedTrack | null; scale: number
}) {
  const road = Math.max(11, mapHalfWidth * 2 * UNITS * scale)
  const line = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${projection.project(x, y).map((v) => v.toFixed(1)).join(' ')}`).join(' ')
  const cross = fused && (() => {
    const [a, b] = [projection.project(...fused.provider(0, 1)), projection.project(...fused.provider(0, -1))]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, angle }
  })()
  return <>
    {fused && fused.pit.length > 1 && <path className="map-pit" d={line(fused.pit)} fill="none" strokeWidth={road * .45} strokeLinecap="round" strokeLinejoin="round" />}
    <path className="map-road-edge" d={projection.path} fill="none" strokeWidth={road + 3} strokeLinecap="round" strokeLinejoin="round" />
    <path className="map-road" d={projection.path} fill="none" strokeWidth={road} strokeLinecap="round" strokeLinejoin="round" />
    {fused?.corners.map(({ s, k }) => {
      const [x, y] = projection.project(...fused.provider(s, 0)), [tx, ty] = projection.project(...fused.provider(s, k > 0 ? -1 : 1))
      const size = Math.hypot(tx - x, ty - y) || 1, away = road / 2 + 13
      return <g key={s} className="map-corner" transform={`translate(${(x + (tx - x) / size * away).toFixed(1)} ${(y + (ty - y) / size * away).toFixed(1)})`}>
        <text textAnchor="middle" dominantBaseline="central">{fused.corners.findIndex((corner) => corner.s === s) + 1}</text>
      </g>
    })}
    {cross ? <g transform={`translate(${cross.x} ${cross.y}) rotate(${cross.angle})`} className="trace-origin">
      <title>Timing line, located from official lap completions</title>
      <rect x={-road / 2 - 2} y="-2.5" width={road + 4} height="5" fill="#fff" />
      <path d={`M${-road / 2 - 2} -1.25H${road / 2 + 2}M${-road / 2} 1.25H${road / 2 + 2}`} stroke="#111" strokeWidth="2.5" strokeDasharray="2.5 2.5" />
    </g> : projection.lapOrigin && <g transform={`translate(${projection.lapOrigin.join(' ')})`} className="trace-origin">
      <title>Estimated source-lap trace origin; not the official timing line</title>
      <circle r="5" fill="#fff" stroke="#111" strokeWidth="2" />
    </g>}
  </>
})

export function TrackMap({ manifest, state, motion, getSeconds, seekRevision, playing, selectedId, onSelect, radioDriverId, simulated }: {
  simulated?: boolean
  /** Fused motion drives every frame; without it the map shows committed provider samples. */
  motion?: RaceMotion | null
  getSeconds?: () => number
  manifest: { circuit_name: string; drivers: MapDriver[]; geometry: CircuitGeometry }
  state: MapState | null
  seekRevision: number
  playing: boolean
  selectedId: string | null
  radioDriverId?: string | null
  onSelect: (id: string) => void
}) {
  const [size, setSize] = useState({ width: 900, height: 530 })
  const [trailEnabled, setTrailEnabled] = useState(true)
  const [labels, setLabels] = useState(true)
  const fused = useFusedTrack(motion)
  const mapGeometry = useMemo<CircuitGeometry>(() => fused ? { ...manifest.geometry, centerline_xy: fused.line } : manifest.geometry, [fused, manifest.geometry])
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; pan: typeof pan } | null>(null)
  const width = size.width / zoom
  const height = size.height / zoom
  const limitPan = (value: number, full: number, viewport: number) => {
    const limit = (full - viewport) / 2
    return Math.max(-limit, Math.min(limit, value))
  }
  const viewBox = `${(size.width - width) / 2 + limitPan(pan.x, size.width, width)} ${(size.height - height) / 2 + limitPan(pan.y, size.height, height)} ${width} ${height}`
  const changeZoom = (amount: number) => {
    const next = Math.max(1, Math.min(3, zoom + amount))
    setZoom(next)
    if (next === 1) setPan({ x: 0, y: 0 })
  }
  const mapFrame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const frame = mapFrame.current
    if (!frame) return
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width)
      const height = Math.round(entry.contentRect.height)
      if (width > 0 && height > 0) setSize({ width, height })
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])
  const landscape = size.width > size.height * 1.25
  const quarterTurn = useMemo(() => {
    if (!landscape) return false
    const points = mapGeometry.centerline_xy
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    return Math.max(...ys) - Math.min(...ys) > 1.25 * (Math.max(...xs) - Math.min(...xs))
  }, [landscape, mapGeometry])
  const projection = useMemo(
    () => projectCircuit(mapGeometry, size.width, size.height, quarterTurn),
    [mapGeometry, quarterTurn, size],
  )
  const scale = useMemo(() => {
    if (!projection) return 0
    const [ax, ay] = projection.project(0, 0), [bx, by] = projection.project(1000, 0)
    return Math.hypot(bx - ax, by - ay) / 1000
  }, [projection])
  const sampleSeconds = state?.session_time_seconds ?? null
  const mapSvgRef = useRef<SVGSVGElement | null>(null)
  const cars = useRef<Record<string, SVGGElement | null>>({})
  // Cars move in a draw loop on the replay clock. React only renders when state changes.
  useEffect(() => {
    if (!fused || !motion || !projection || !getSeconds) return
    const sample = { s: 0, d: 0, speedMps: 0, accel: 0 }
    let frame = 0
    const draw = () => {
      const seconds = getSeconds()
      for (const driver of manifest.drivers) {
        const node = cars.current[driver.driver_id]
        if (!node) continue
        if (!motion.sample(driver.driver_id, seconds, sample)) { node.style.visibility = 'hidden'; continue }
        // Exaggerate small lateral offsets so side-by-side cars separate at map scale.
        const d = Math.abs(sample.d) > 9 ? sample.d : Math.max(-mapHalfWidth, Math.min(mapHalfWidth, sample.d)) * .8
        const [x, y] = projection.project(...fused.provider(sample.s, d))
        const [nx, ny] = projection.project(...fused.provider(sample.s + 4, d))
        node.style.visibility = 'visible'
        node.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`
        const nose = node.querySelector<SVGGElement>('.map-car-body')
        if (nose) nose.setAttribute('transform', `rotate(${(Math.atan2(ny - y, nx - x) * 180 / Math.PI).toFixed(1)})`)
      }
      if (playing) frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [fused, getSeconds, manifest.drivers, motion, playing, projection, sampleSeconds, seekRevision])

  const probe = { s: 0, d: 0, speedMps: 0, accel: 0 }
  const visible = manifest.drivers.filter((driver) => fused && motion ? sampleSeconds !== null && motion.sample(driver.driver_id, sampleSeconds, probe)
    : state?.drivers[driver.driver_id]?.track_x != null && state.drivers[driver.driver_id]?.track_y != null)
  const selected = manifest.drivers.find((driver) => driver.driver_id === selectedId)
  const selectedState = selectedId ? state?.drivers[selectedId] : null
  const returnedContext = state?.location_context
  const context = returnedContext && returnedContext.driver_id === selectedId
    && returnedContext.session_time_seconds === sampleSeconds ? returnedContext : null
  const trail = useMemo(() => context && projection ? projectTrail(context, projection) : [], [context, projection])
  const heading = context?.location_available ? headingScreenDegrees(context.heading_radians, quarterTurn) : null
  const latestTrailTime = context?.segments.flat().at(-1)?.session_time_seconds
  const geometry = manifest.geometry

  return (
    <section className="track-panel panel" aria-label="Circuit position map" data-session-time={state?.session_time_seconds}
      data-geometry-id={geometry.geometry_id ?? 'legacy-trace'}>
      <div className="panel-heading">
        <h2>{manifest.circuit_name}</h2>
      </div>
      <div className="track-wrap" ref={mapFrame}>
        {!projection && <div className="map-unavailable">Circuit trace is unavailable or invalid.</div>}
        <svg ref={mapSvgRef} className="track-svg" viewBox={viewBox} role="group" data-zoomed={zoom > 1}
          onPointerDown={(event) => {
            if (zoom === 1 || event.button !== 0 || (event.target instanceof Element && event.target.closest('.map-car'))) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { x: event.clientX, y: event.clientY,
              pan: { x: limitPan(pan.x, size.width, width), y: limitPan(pan.y, size.height, height) } }
          }}
          onPointerMove={(event) => {
            if (!drag.current) return
            const origin = drag.current
            const bounds = event.currentTarget.getBoundingClientRect()
            setPan({
              x: limitPan(origin.pan.x + ((origin.x - event.clientX) * width / bounds.width), size.width, width),
              y: limitPan(origin.pan.y + ((origin.y - event.clientY) * height / bounds.height), size.height, height),
            })
          }}
          onLostPointerCapture={() => { drag.current = null }}
          aria-label={`Provider-derived circuit trace with ${visible.length} cars located at the current replay time`}>
          <defs><pattern id="map-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M 36 0 L 0 0 0 36" fill="none" className="map-grid-line" strokeWidth=".6" />
          </pattern></defs>
          <rect width={size.width} height={size.height} fill="url(#map-grid)" />
          {projection && <CircuitTrace projection={projection} fused={fused} scale={scale} />}
          {projection && context && trailEnabled && <g data-testid="selected-trail" data-driver-id={context.driver_id}
            data-session-time={context.session_time_seconds} data-latest-sample-time={latestTrailTime}
            fill="none" stroke="var(--desk-focus)" strokeWidth="2.5" strokeLinecap="round" opacity=".8">
            <title>Last {context.window_seconds} seconds of source locations; gaps are disconnected and estimated endpoints dashed</title>
            {trail.map((line, index) => <path key={index} d={line.path} strokeDasharray={line.estimated ? '4 4' : undefined} />)}
          </g>}
          {projection && [...visible].sort((a, b) => Number(a.driver_id === selectedId) - Number(b.driver_id === selectedId)).map((driver) => {
            const current = state!.drivers[driver.driver_id]
            const [x, y] = fused ? [0, 0] : projection.project(current.track_x!, current.track_y!)
            const active = selectedId === driver.driver_id
            const color = safeColor(driver.team_color)
            return <g key={driver.driver_id} className="map-car" data-active={active} ref={(node) => { cars.current[driver.driver_id] = node }}
              style={fused ? undefined : { transform: `translate(${x}px, ${y}px)` }}
              onClick={() => onSelect(driver.driver_id)} role="button" tabIndex={0}
              aria-label={`Select ${driver.name}`}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(driver.driver_id) } }}>
              <circle r="11" fill="transparent" />
              {driver.driver_id === radioDriverId && <circle className="apex-radio-ring" r="15" fill="none" strokeWidth="2" pointerEvents="none" />}
              {active && <circle r="13" className="map-car-focus" pointerEvents="none" />}
              <g className="map-car-body">
                {fused ? <path d={active ? 'M12 0 L4 -5.5 H-9 V5.5 H4 Z' : 'M9 0 L3 -4.2 H-7 V4.2 H3 Z'} fill={color} stroke="#fff" strokeWidth={active ? 1.4 : .8} strokeLinejoin="round" />
                  : <circle r={active ? 7 : 4.5} fill={color} stroke="#fff" />}
              </g>
              {(labels || active) && <g className="map-car-label" transform={`translate(0 ${active ? -21 : -15})`} pointerEvents="none">
                <rect x="-17" y="-7.5" width="34" height="14" rx="2" />
                <rect x="-17" y="-7.5" width="3" height="14" fill={color} />
                <text x="1" y="3.6" textAnchor="middle">{driver.acronym}</text>
                {current?.tyre_compound && <rect x="-17" y="6.5" width="34" height="2" fill={compoundColors[current.tyre_compound] ?? '#777'} />}
              </g>}
              {active && heading !== null && <title data-testid="selected-heading" data-heading-radians={context?.heading_radians}>Estimated direction of travel</title>}
            </g>
          })}
        </svg>
        <div className="desk-map-coverage" title={`${geometry.source}. Approximate driving line.`}>
          {visible.length} / {manifest.drivers.length} cars located
        </div>
      </div>
      <div className="track-footer">
        <div className="track-footer-quality">
          <div>{simulated ? 'Simulated race' : fused ? 'Position fused from OpenF1 location and speed' : 'OpenF1 position samples'}</div>
          <div>{selected ? `${selected.acronym} · ${simulated ? 'simulated' : fused ? 'estimated' : selectedState?.location_quality ?? 'no location'}${trailEnabled && !simulated ? ' · 12 s trail' : ''}` : 'Select a driver'}</div>
        </div>
        {projection && <div className="apex-map-tools" role="group" aria-label="Map controls">
          {!simulated && <button type="button" aria-label="Show driver trail" aria-pressed={trailEnabled} onClick={() => setTrailEnabled(!trailEnabled)}><Route size={15} /></button>}
          <button type="button" aria-label="Show driver labels" aria-pressed={labels} onClick={() => setLabels(!labels)}><Tags size={15} /></button>
          <button type="button" aria-label="Zoom out map" disabled={zoom === 1} onClick={() => changeZoom(-.5)}><Minus size={15} /></button>
          <button type="button" aria-label="Zoom in map" disabled={zoom === 3} onClick={() => changeZoom(.5)}><Plus size={15} /></button>
          <button type="button" aria-label="Reset map view" disabled={zoom === 1} onClick={() => changeZoom(1 - zoom)}><Scan size={15} /></button>
        </div>}
      </div>
    </section>
  )
}
