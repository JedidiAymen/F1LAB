import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, Scan, Route } from 'lucide-react'
import {
  headingScreenDegrees,
  projectCircuit,
  projectTrail,
  type CircuitGeometry,
  type CircuitProjection,
  type LocationContext,
} from '@/lib/circuit-geometry'

type MapDriver = { driver_id: string; acronym: string; name: string; team_color: string }
type MapState = {
  session_time_seconds: number
  drivers: Record<string, {
    track_x: number | null
    track_y: number | null
    location_quality: 'measured' | 'estimated' | null
  }>
  location_context?: LocationContext | null
}

const safeColor = (value: string) =>
  /^#[\da-fA-F]{6}$/.test(`#${value}`) ? `#${value}` : '#97a0a9'

// Projection/path construction and these static nodes do not repeat at 5 Hz.
const CircuitTrace = memo(function CircuitTrace({ projection }: { projection: CircuitProjection }) {
  return <>
    <path d={projection.path} fill="none" stroke="#465365" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
    <path d={projection.path} fill="none" stroke="#d3dbe7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    {projection.lapOrigin && <g transform={`translate(${projection.lapOrigin.join(' ')})`} className="trace-origin">
      <title>Estimated source-lap trace origin; not the official timing line</title>
      <circle r="5" fill="#d1d8dd" stroke="#10161a" strokeWidth="2" />
      <circle r="11" fill="none" stroke="#d1d8dd" strokeWidth="1" strokeDasharray="2 3" />
    </g>}
  </>
})

export function TrackMap({ manifest, state, seekRevision, playing, selectedId, onSelect, radioDriverId }: {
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
    const points = manifest.geometry.centerline_xy
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    return Math.max(...ys) - Math.min(...ys) > 1.25 * (Math.max(...xs) - Math.min(...xs))
  }, [landscape, manifest.geometry])
  const projection = useMemo(
    () => projectCircuit(manifest.geometry, size.width, size.height, quarterTurn),
    [manifest.geometry, quarterTurn, size],
  )
  const sampleSeconds = state?.session_time_seconds ?? null
  const previousFrame = useRef({ seconds: sampleSeconds, revision: seekRevision })
  const mapSvgRef = useRef<SVGSVGElement | null>(null)
  useLayoutEffect(() => {
    const { seconds: previous, revision } = previousFrame.current
    const animate = playing && revision === seekRevision && previous !== null && sampleSeconds !== null
      && sampleSeconds > previous && sampleSeconds - previous <= 4
    mapSvgRef.current?.querySelectorAll<SVGGElement>('.map-car').forEach((car) => {
      if (animate) car.style.removeProperty('transition')
      else car.style.transition = 'none'
    })
    previousFrame.current = { seconds: sampleSeconds, revision: seekRevision }
  }, [playing, sampleSeconds, seekRevision])

  const visible = manifest.drivers.filter((driver) =>
    state?.drivers[driver.driver_id]?.track_x != null && state.drivers[driver.driver_id]?.track_y != null)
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
            <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#343d4a" strokeWidth=".6" />
          </pattern></defs>
          <rect width={size.width} height={size.height} fill="url(#map-grid)" />
          {projection && <CircuitTrace projection={projection} />}
          {projection && context && trailEnabled && <g data-testid="selected-trail" data-driver-id={context.driver_id}
            data-session-time={context.session_time_seconds} data-latest-sample-time={latestTrailTime}
            fill="none" stroke="var(--desk-focus)" strokeWidth="2.5" strokeLinecap="round" opacity=".8">
            <title>Last {context.window_seconds} seconds of source locations; gaps are disconnected and estimated endpoints dashed</title>
            {trail.map((line, index) => <path key={index} d={line.path} strokeDasharray={line.estimated ? '4 4' : undefined} />)}
          </g>}
          {projection && visible.map((driver) => {
            const current = state!.drivers[driver.driver_id]
            const [x, y] = projection.project(current.track_x!, current.track_y!)
            const active = selectedId === driver.driver_id
            return <g key={driver.driver_id} className="map-car" style={{ transform: `translate(${x}px, ${y}px)` }}
              onClick={() => onSelect(driver.driver_id)} role="button" tabIndex={0}
              aria-label={`Select ${driver.name}`}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(driver.driver_id) } }}>
              <circle r="10" fill="transparent" />
              {driver.driver_id === radioDriverId && <circle className="apex-radio-ring" r="13" fill="none" strokeWidth="2" pointerEvents="none" />}
              {active && <circle r="15" fill="none" stroke="var(--desk-focus)" strokeWidth="1.5" pointerEvents="none" />}
              <circle r={active ? 7 : 4.5} fill={safeColor(driver.team_color)}
                fillOpacity={current.location_quality === 'estimated' ? .7 : 1}
                stroke={current.location_quality === 'estimated' ? '#efc681' : '#10161a'}
                strokeWidth={current.location_quality === 'estimated' ? 1 : 2} />
              {active && heading !== null && <path data-testid="selected-heading" data-heading-radians={context?.heading_radians}
                d="M 11 -4 L 20 0 L 11 4 Z" fill={safeColor(driver.team_color)} transform={`rotate(${heading})`}>
                <title>Estimated direction of recent displacement, not measured chassis orientation</title>
              </path>}
              {active && <text x="19" y="4" fill="#f2f5f7" fontSize="13" fontWeight="700" pointerEvents="none">{driver.acronym}</text>}
            </g>
          })}
        </svg>
        <div className="desk-map-coverage" title={`${geometry.source}. Approximate driving line. Pit lane unavailable.`}>
          {visible.length} / {manifest.drivers.length} cars located
        </div>
      </div>
      <div className="track-footer">
        <div className="track-footer-quality">
          <div><span className="dot measured" /> OpenF1 point{' '}<span className="dot estimated" /> Interpolated position</div>
          <div>{selected ? `${selected.acronym} · ${selectedState?.location_quality ?? 'no location'}${trailEnabled ? ' · 12 s trail' : ''}` : 'Select a driver'}</div>
        </div>
        {projection && <div className="apex-map-tools" role="group" aria-label="Map controls">
          <button type="button" aria-label="Show driver trail" aria-pressed={trailEnabled} onClick={() => setTrailEnabled(!trailEnabled)}><Route size={15} /></button>
          <button type="button" aria-label="Zoom out map" disabled={zoom === 1} onClick={() => changeZoom(-.5)}><Minus size={15} /></button>
          <button type="button" aria-label="Zoom in map" disabled={zoom === 3} onClick={() => changeZoom(.5)}><Plus size={15} /></button>
          <button type="button" aria-label="Reset map view" disabled={zoom === 1} onClick={() => changeZoom(1 - zoom)}><Scan size={15} /></button>
        </div>}
      </div>
    </section>
  )
}
