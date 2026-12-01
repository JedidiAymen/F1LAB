import { useMemo, useState, type PointerEvent, type ReactNode } from 'react'
import {
  channelValue, comparisonCursorAtSessionTime, referenceLapStartSessionSeconds,
  TELEMETRY_CHANNELS, telemetryChannelPath,
  type LapComparison, type TelemetryChannelId, type TelemetryComparisonSample,
} from '@/lib/telemetry-comparison'
import { distanceSegments } from '@/lib/telemetry-segments'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import '../ApexAnalysis.css'

const STACK_CHANNELS = TELEMETRY_CHANNELS.filter(channel => ['throttle', 'brake', 'gear'].includes(channel.id))
const PLOT = { left: 74, right: 980, top: 40, bottom: 166, deltaTop: 218, deltaBottom: 294 }
const formatSeconds = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(3)} s`
const formatValue = (value: number | null) => value === null ? 'Unavailable' : Number.isInteger(value) ? String(value) : value.toFixed(1)

function closestSample(samples: TelemetryComparisonSample[], distance: number) {
  let left = 0
  let right = samples.length - 1
  while (right - left > 1) {
    const middle = Math.floor((left + right) / 2)
    if (samples[middle].distance_m < distance) left = middle
    else right = middle
  }
  return right >= 0 && distance - samples[left].distance_m > samples[right].distance_m - distance ? right : left
}

export function TelemetryPanel({ seconds, clockOriginUtc, comparison, available, loading, error, controls, onSeek, simplified = false }: {
  seconds: number
  clockOriginUtc: string
  comparison: LapComparison | null
  available: boolean
  loading: boolean
  error: string | null
  simplified?: boolean
  controls?: ReactNode
  onSeek: (seconds: number) => void
}) {
  const [selection, setSelection] = useState<{ key: string; index: number; zoom: boolean } | null>(null)
  const [preview, setPreview] = useState<{ sample: TelemetryComparisonSample; persistent: boolean } | null>(null)
  const comparisonKey = comparison ? `${comparison.session_key}/${comparison.lap_a.driver_number}/${comparison.lap_a.lap_number}/${comparison.lap_b.driver_number}/${comparison.lap_b.lap_number}` : ''
  const currentSelection = selection?.key === comparisonKey ? selection : null
  const segmentIndex = currentSelection?.index ?? null
  const segments = useMemo(() => distanceSegments(comparison?.samples ?? []), [comparison])
  const segment = segmentIndex == null ? undefined : segments[segmentIndex]
  const zoomed = currentSelection?.zoom ? segment : undefined
  const [expandedChannels, setExpandedChannels] = useState(false)
  const [showStack, setShowStack] = useState(false)
  const [channelId, setChannelId] = useState<TelemetryChannelId>('speed')
  const channel = TELEMETRY_CHANNELS.find((entry) => entry.id === channelId)!
  const cursor = comparison ? comparisonCursorAtSessionTime(comparison, clockOriginUtc, seconds) : null
  const lapStart = comparison ? referenceLapStartSessionSeconds(comparison, clockOriginUtc) : null
  // Build the traces only when the artifact, channel or viewport changes.
  const plot = useMemo(() => {
    const distanceStart = zoomed?.start.distance_m ?? comparison?.samples[0]?.distance_m ?? 0
    const distanceEnd = zoomed?.end.distance_m ?? comparison?.common_distance_end_m ?? 1
    const samples = zoomed
      ? comparison?.samples.filter((sample) => sample.distance_m >= distanceStart && sample.distance_m <= distanceEnd) ?? []
      : comparison?.samples ?? []
    const values = samples.flatMap((sample) => [channelValue(sample, channel, 'a'), channelValue(sample, channel, 'b')]).filter((value): value is number => value !== null)
    const max = Math.max(channel.defaultMax, ...values)
    const y = (value: number) => PLOT.bottom - value / max * (PLOT.bottom - PLOT.top)
    const x = (distance: number) => PLOT.left + (distance - distanceStart) / (distanceEnd - distanceStart || 1) * (PLOT.right - PLOT.left)
    const deltas = samples.map((sample) => sample.delta_time_b_minus_a_seconds)
    const minDelta = Math.min(0, ...deltas)
    const maxDelta = Math.max(0, ...deltas)
    const padding = Math.max(0.03, (maxDelta - minDelta) * 0.08)
    const deltaMin = minDelta - padding
    const deltaMax = maxDelta + padding
    const deltaY = (value: number) => PLOT.deltaBottom - (value - deltaMin) / (deltaMax - deltaMin) * (PLOT.deltaBottom - PLOT.deltaTop)
    return {
      samples, distanceStart, distanceEnd, max, x, y, deltaMin, deltaMax, deltaY,
      availableA: samples.some((sample) => channelValue(sample, channel, 'a') !== null),
      availableB: samples.some((sample) => channelValue(sample, channel, 'b') !== null),
      pathA: telemetryChannelPath(samples, channel, 'a', (distance, value) => [x(distance), y(value)]),
      pathB: telemetryChannelPath(samples, channel, 'b', (distance, value) => [x(distance), y(value)]),
      deltaPath: samples.map((sample, index) => `${index === 0 ? 'M' : 'L'}${x(sample.distance_m).toFixed(2)} ${deltaY(sample.delta_time_b_minus_a_seconds).toFixed(2)}`).join(' '),
    }
  }, [comparison, channel, zoomed])
  const cursorX = cursor && cursor.distance_m >= plot.distanceStart && cursor.distance_m <= plot.distanceEnd ? plot.x(cursor.distance_m) : null
  const stack = useMemo(() => {
    if (!showStack) return []
    return STACK_CHANNELS.map((entry, index) => {
      const top = index * 78 + 18
      const bottom = top + 48
      const max = Math.max(entry.defaultMax, ...plot.samples.flatMap(sample =>
        [channelValue(sample, entry, 'a') ?? 0, channelValue(sample, entry, 'b') ?? 0]))
      const coordinate = (distance: number, value: number): [number, number] =>
        [plot.x(distance), bottom - value / max * (bottom - top)]
      return {
        entry, top, bottom, max,
        pathA: telemetryChannelPath(plot.samples, entry, 'a', coordinate),
        pathB: telemetryChannelPath(plot.samples, entry, 'b', coordinate),
      }
    })
  }, [showStack, plot])
  // Sample identity drops stale inspections when the selected lap pair or zoom changes.
  const previewIndex = preview ? closestSample(plot.samples, preview.sample.distance_m) : -1
  const inspected = plot.samples[previewIndex] === preview?.sample ? preview?.sample : undefined
  const activeIndex = inspected ? previewIndex : closestSample(plot.samples, cursor?.distance_m ?? plot.distanceStart)

  function sampleAtPointer(event: PointerEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    const distance = plot.distanceStart + fraction * (plot.distanceEnd - plot.distanceStart)
    return plot.samples[closestSample(plot.samples, distance)]
  }

  function seekSample(sample: TelemetryComparisonSample) {
    if (lapStart !== null) onSeek(lapStart + sample.elapsed_a_seconds)
  }

  return (
    <section className="telemetry-panel panel apex-telemetry" aria-label="Telemetry comparison" data-testid="telemetry-panel"
      data-session-time={seconds} data-cursor-distance={cursor?.distance_m.toFixed(3) ?? ''}
      data-cursor-visible={cursor ? 'true' : 'false'} data-channel={channelId}
      data-reference-driver={comparison?.lap_a.driver_number ?? ''} data-reference-lap={comparison?.lap_a.lap_number ?? ''}
      data-comparison-driver={comparison?.lap_b.driver_number ?? ''} data-comparison-lap={comparison?.lap_b.lap_number ?? ''}
      aria-busy={loading}>
      <div className="panel-heading telemetry-heading">
        <div>
          <h2>{comparison ? `#${comparison.lap_a.driver_number} L${comparison.lap_a.lap_number} vs #${comparison.lap_b.driver_number} L${comparison.lap_b.lap_number}` : 'Distance-aligned comparison'}</h2>
        </div>
        <span className="panel-tag">Estimated distance</span>
      </div>
      {controls}
      {loading ? <p className="telemetry-empty">Loading cached telemetry comparison…</p>
        : error ? <p className="telemetry-empty" role="status">Telemetry comparison unavailable: {error}</p>
        : !available ? <p className="telemetry-empty">Build this session’s local comparison with the documented telemetry command.</p>
        : !comparison ? <p className="telemetry-empty">The comparison artifact is not available from the replay service.</p>
        : <>
          <Tabs value={channelId} onValueChange={(value) => setChannelId(value as TelemetryChannelId)} className="telemetry-channel-tabs">
            <div className="telemetry-channel-controls">
              <TabsList aria-label="Telemetry channel" variant="line">
                {TELEMETRY_CHANNELS.filter((entry) => !simplified || expandedChannels || entry.id === 'speed').map((entry) => <TabsTrigger key={entry.id} value={entry.id}>{entry.label}</TabsTrigger>)}
              </TabsList>
              {simplified && <Button size="xs" variant="ghost" aria-pressed={expandedChannels} onClick={() => {
                if (expandedChannels) setChannelId('speed')
                setExpandedChannels((value) => !value)
              }}>{expandedChannels ? 'Show speed only' : 'More telemetry'}</Button>}
              <span>{channel.discrete ? 'PREVIOUS SOURCE VALUE · STEP TRACE' : 'LINEAR INTERPOLATION'} · {channel.unit}</span>
              {!simplified && <Button size="xs" variant="outline" aria-pressed={showStack}
                onClick={() => setShowStack((value) => !value)}>Stack driving inputs</Button>}
            </div>
            <TabsContent value={channelId} className="telemetry-chart-wrap">
              {(!plot.availableA || !plot.availableB) && <p className="telemetry-channel-unavailable" role="status">
                {channel.label} unavailable for {!plot.availableA ? `#${comparison.lap_a.driver_number}` : ''}{!plot.availableA && !plot.availableB ? ' and ' : ''}{!plot.availableB ? `#${comparison.lap_b.driver_number}` : ''}. Missing readings are gaps.
              </p>}
              {!simplified && <p className="apex-telemetry-scroll-note">Scroll the charts to inspect the full distance window.</p>}
              <div className="apex-telemetry-plot" role="region" aria-label="Scrollable telemetry traces" tabIndex={0}
                data-distance-start={plot.distanceStart} data-distance-end={plot.distanceEnd}>
              <svg className="telemetry-chart" viewBox="0 0 1020 354" role="img"
                aria-label={`${channel.label} and B minus A time across estimated distance. ${comparison.lap_a.lap_duration_seconds.toFixed(3)} second reference lap.`}>
                <rect x="0" y="0" width="1020" height="354" className="apex-telemetry-canvas" />
                {segment && <rect x={plot.x(segment.start.distance_m)} y={PLOT.top}
                  width={plot.x(segment.end.distance_m) - plot.x(segment.start.distance_m)}
                  height={PLOT.deltaBottom - PLOT.top} fill="var(--desk-focus)" opacity=".14" />}
                {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                  const value = plot.max * fraction
                  const y = plot.y(value)
                  return <g key={`channel-${fraction}`}>
                    <line x1={PLOT.left} x2={PLOT.right} y1={y} y2={y} className="telemetry-grid-line" />
                    <text x={PLOT.left - 12} y={y + 4} textAnchor="end" className="telemetry-axis-label">{Number.isInteger(value) ? value : value.toFixed(1)}</text>
                  </g>
                })}
                {[plot.deltaMin, 0, plot.deltaMax].map((delta) => {
                  const y = plot.deltaY(delta)
                  const crowdedWithZero = delta !== 0 && Math.abs(y - plot.deltaY(0)) < 14
                  return <g key={`delta-${delta}`}>
                    <line x1={PLOT.left} x2={PLOT.right} y1={y} y2={y} className="telemetry-grid-line" />
                    {!crowdedWithZero && <text x={PLOT.left - 12} y={y + 4} textAnchor="end" className="telemetry-axis-label">{delta.toFixed(2)}</text>}
                  </g>
                })}
                {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                  const distance = plot.distanceStart + (plot.distanceEnd - plot.distanceStart) * fraction
                  return <g key={fraction}>
                    <line x1={plot.x(distance)} x2={plot.x(distance)} y1={PLOT.top} y2={PLOT.deltaBottom} className="telemetry-grid-line telemetry-grid-vertical" />
                    <text x={plot.x(distance)} y="316" textAnchor="middle" className="telemetry-axis-label">{Math.round(distance)}</text>
                  </g>
                })}
                <text x="10" y="25" className="telemetry-axis-title">{channel.axis}</text>
                <text x="10" y="204" className="telemetry-axis-title">B − A (S)</text>
                <text x={(PLOT.left + PLOT.right) / 2} y="346" textAnchor="middle" className="telemetry-axis-title">ESTIMATED DISTANCE FROM LAP START (M)</text>
                <path d={plot.pathA} className="telemetry-line telemetry-line-a" data-testid="telemetry-trace-a" />
                <path d={plot.pathB} className="telemetry-line telemetry-line-b" data-testid="telemetry-trace-b" />
                <path d={plot.deltaPath} className="telemetry-line telemetry-line-delta" />
                {cursorX !== null && <line x1={cursorX} x2={cursorX} y1={PLOT.top} y2={PLOT.deltaBottom} className="telemetry-cursor" data-testid="telemetry-cursor" />}
                {inspected && <line x1={plot.x(inspected.distance_m)} x2={plot.x(inspected.distance_m)} y1={PLOT.top} y2={PLOT.deltaBottom} className="telemetry-cursor apex-inspection-cursor" />}
                <rect className="apex-telemetry-hit" x={PLOT.left} y={PLOT.top} width={PLOT.right - PLOT.left} height={PLOT.deltaBottom - PLOT.top}
                  onPointerMove={(event) => {
                    if (event.pointerType === 'touch' || (inspected && preview?.persistent)) return
                    const sample = sampleAtPointer(event)
                    if (sample && sample !== inspected) setPreview({ sample, persistent: false })
                  }}
                  onPointerLeave={() => setPreview((current) => current?.persistent ? current : null)}
                  onPointerDown={(event) => {
                    if (event.pointerType === 'touch' || event.button !== 0) return
                    const sample = sampleAtPointer(event)
                    if (sample) {
                      setPreview(null)
                      seekSample(sample)
                    }
                  }} />
              </svg>
              {!simplified && showStack && <svg className="telemetry-chart" viewBox="0 0 1020 250" role="img"
                aria-label="Throttle, brake and gear traces aligned to the same distance window"
                data-testid="telemetry-input-stack">
                <rect width="1020" height="250" className="apex-telemetry-canvas" />
                {stack.map(({ entry, top, bottom, max, pathA, pathB }) => <g key={entry.id}>
                  <text x={PLOT.left} y={top - 5} className="telemetry-axis-title">{entry.axis}</text>
                  <text x={PLOT.left - 12} y={top + 4} textAnchor="end" className="telemetry-axis-label">{max}</text>
                  <text x={PLOT.left - 12} y={bottom + 4} textAnchor="end" className="telemetry-axis-label">0</text>
                  {[top, bottom].map(y => <line key={y} x1={PLOT.left} x2={PLOT.right} y1={y} y2={y} className="telemetry-grid-line" />)}
                  <path d={pathA} className="telemetry-line telemetry-line-a" />
                  <path d={pathB} className="telemetry-line telemetry-line-b" />
                  {(!pathA || !pathB) && <text x={PLOT.left + 12} y={top + 18} className="telemetry-axis-label">
                    {!pathA && !pathB ? 'Both laps unavailable' : `${!pathA ? 'Lap A' : 'Lap B'} unavailable`}
                  </text>}
                </g>)}
                {cursorX !== null && <line x1={cursorX} x2={cursorX} y1="18" y2="222" className="telemetry-cursor" data-testid="telemetry-stack-cursor" />}
                {inspected && <line x1={plot.x(inspected.distance_m)} x2={plot.x(inspected.distance_m)} y1="18" y2="222"
                  className="telemetry-cursor apex-inspection-cursor" />}
              </svg>}
              </div>
              <div className="telemetry-legend">
                <span><i className="telemetry-key key-a" />A · #{comparison.lap_a.driver_number} L{comparison.lap_a.lap_number}</span>
                <span><i className="telemetry-key key-b" />B · #{comparison.lap_b.driver_number} L{comparison.lap_b.lap_number}</span>
                <span><i className="telemetry-key key-delta" />B − A cumulative time</span>
              </div>
              {plot.samples.length > 1 && <div className="apex-telemetry-inspect">
                <label>
                  <span>Inspect distance <output>{Math.round(plot.samples[activeIndex].distance_m)} m</output></span>
                  <input type="range" aria-label="Inspect distance" min="0" max={plot.samples.length - 1} value={activeIndex}
                    aria-valuetext={`${Math.round(plot.samples[activeIndex].distance_m)} metres`}
                    onChange={(event) => setPreview({ sample: plot.samples[Number(event.target.value)], persistent: true })} />
                </label>
                <Button variant="outline" size="sm" disabled={lapStart === null} onClick={() => {
                  seekSample(plot.samples[activeIndex])
                  setPreview(null)
                }}>Seek replay here</Button>
                {inspected && <div className="apex-telemetry-reading" aria-label="Inspected telemetry sample">
                  <span>Lap A <strong>{formatValue(channelValue(inspected, channel, 'a'))}</strong> {channel.unit}</span>
                  <span>Lap B <strong>{formatValue(channelValue(inspected, channel, 'b'))}</strong> {channel.unit}</span>
                  <span>B − A <strong>{formatSeconds(inspected.delta_time_b_minus_a_seconds)}</strong></span>
                  <Button variant="ghost" size="xs" onClick={() => setPreview(null)}>Follow replay</Button>
                </div>}
              </div>}
            </TabsContent>
          </Tabs>
          <div className="telemetry-readout" aria-live="polite">
            {cursor ? <>
              <div><span>CANONICAL REPLAY CURSOR</span><strong>{cursor.distance_m.toFixed(0)} m</strong></div>
              <div><span>B − A AT THIS DISTANCE</span><strong>{formatSeconds(cursor.delta_time_b_minus_a_seconds)}</strong></div>
            </> : <div className="telemetry-outside">
              <span>CANONICAL SESSION TIME IS OUTSIDE THE SHARED TELEMETRY RANGE</span>
              <strong>{lapStart !== null ? `Lap #${comparison.lap_a.driver_number} L${comparison.lap_a.lap_number} starts at ${lapStart.toFixed(3)} s` : 'Reference lap start time is unavailable'}</strong>
            </div>}
            {!cursor && lapStart !== null && <Button variant="outline" size="sm" onClick={() => onSeek(lapStart)}>Jump to reference lap</Button>}
          </div>
          <details className="desk-segments">
            <summary>Distance segments</summary>
            <div className="apex-telemetry-window">
            <label>Estimated distance window
              <select value={segmentIndex ?? ''} onChange={(event) => {
                const index = event.target.value === '' ? null : Number(event.target.value)
                setSelection(index === null ? null : { key: comparisonKey, index, zoom: currentSelection?.zoom ?? false })
                setPreview(null)
                if (index !== null) seekSample(segments[index].start)
              }}>
                <option value="">Choose a window</option>
                {segments.map((item, index) => <option key={item.index} value={index}>
                  {item.start.distance_m.toFixed(0)}–{item.end.distance_m.toFixed(0)} m
                </option>)}
              </select>
            </label>
            {currentSelection && segment && <Button variant="outline" size="sm" onClick={() => {
              setSelection({ ...currentSelection, zoom: !zoomed })
              setPreview(null)
            }}>{zoomed ? 'Show full lap' : 'Zoom to window'}</Button>}
            </div>
            {segment && <div className="fork-inspector">
              <p role="status">B − A change {formatSeconds(segment.deltaSeconds)}</p>
              <table className="fork-laps" aria-label="Selected segment comparison">
                <thead><tr><th>Measure</th><th>Lap A</th><th>Lap B</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Entry / low / exit (km/h)</th>{([segment.a, segment.b]).map((side, index) =>
                    <td key={index}>{[side.entrySpeed, side.minimumSpeed, side.exitSpeed].map((speed) => speed.toFixed(1)).join(' / ')}</td>)}</tr>
                  <tr><th scope="row">Brake transitions (m)</th>{([segment.a, segment.b]).map((side, index) =>
                    <td key={index}>{side.missingBrake === side.sampleCount ? 'Unavailable' : side.brakeCrossings.join(', ') || 'None observed'}{side.missingBrake > 0 && side.missingBrake < side.sampleCount && <small>Incomplete readings</small>}</td>)}</tr>
                  <tr><th scope="row">Throttle crossings above 50% (m)</th>{([segment.a, segment.b]).map((side, index) =>
                    <td key={index}>{side.missingThrottle === side.sampleCount ? 'Unavailable' : side.throttleCrossings.join(', ') || 'None observed'}{side.missingThrottle > 0 && side.missingThrottle < side.sampleCount && <small>Incomplete readings</small>}</td>)}</tr>
                  <tr><th scope="row">Gear changes (m)</th>{([segment.a, segment.b]).map((side, index) =>
                    <td key={index}>{side.missingGear === side.sampleCount ? 'Unavailable' : side.gearShifts.join(', ') || 'None observed'}{side.missingGear > 0 && side.missingGear < side.sampleCount && <small>Incomplete readings</small>}</td>)}</tr>
                </tbody>
              </table>
            </div>}
            <p className="panel-note">Equal windows over estimated lap distance. Transitions use adjacent source readings.</p>
          </details>
          {cursor && (!simplified || expandedChannels) && <div className="telemetry-channel-readouts">
            <table aria-label="Canonical telemetry cursor readings">
              <thead><tr><th scope="col">CHANNEL</th><th scope="col">#{comparison.lap_a.driver_number}</th><th scope="col">#{comparison.lap_b.driver_number}</th><th scope="col">SOURCE UNITS</th></tr></thead>
              <tbody>{TELEMETRY_CHANNELS.map((entry) => <tr key={entry.id} data-channel={entry.id}>
                <th scope="row">{entry.label}{entry.id === 'brake' || entry.id === 'drs' ? ' · raw' : ''}</th>
                <td>{formatValue(channelValue(cursor, entry, 'a'))}</td><td>{formatValue(channelValue(cursor, entry, 'b'))}</td><td>{entry.unit}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          <div className="panel-note">
            Cursor follows the canonical replay clock over the shared distance grid. Distance and lap boundaries are estimated from sampled speed and timing.
            {' '}Brake values and DRS codes retain provider meaning; no on/off inference. Throttle source values can exceed 100%. Missing channels remain unavailable.
            {comparison.lap_a.maximum_sample_gap_seconds !== undefined && comparison.lap_b.maximum_sample_gap_seconds !== undefined
              ? ` Maximum source gaps A/B: ${comparison.lap_a.maximum_sample_gap_seconds.toFixed(3)} / ${comparison.lap_b.maximum_sample_gap_seconds.toFixed(3)} s.` : ''}
          </div>
        </>}
    </section>
  )
}
