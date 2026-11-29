import { useEffect, useMemo, useState, type PointerEvent } from 'react'
import { formatSessionTime } from '@/lib/session-context'
import type { RaceMoment } from '@/lib/race-story'
import type { TyreStint } from '@/lib/session-context'

type BattleDriver = { driver_id: string; acronym: string; name: string }
type Timeline = {
  times: number[]
  duration_seconds: number
  drivers: { driver_id: string; battle_gaps: (number | null)[]; laps: (number | null)[] }[]
}
const WIDTH = 620
const HEIGHT = 215
const LEFT = 44
const RIGHT = 588
const TOP = 25
const BOTTOM = 168

function atOrBefore(times: number[], seconds: number) {
  let start = 0, end = times.length
  while (start < end) {
    const middle = (start + end) >>> 1
    if (times[middle] <= seconds) start = middle + 1
    else end = middle
  }
  return start - 1
}

export function BattleChart({ slug, drivers, pair, setPair, seconds, raceStart, moments, onSeek, hideSpoilers }: {
  slug: string; drivers: BattleDriver[]; pair: [string, string]; setPair: (pair: [string, string]) => void
  seconds: number; raceStart: number; moments: RaceMoment[]; onSeek: (seconds: number) => void; hideSpoilers: boolean
}) {
  const [timeline, setTimeline] = useState<Timeline>()
  const [error, setError] = useState(false)
  const [inspection, setInspection] = useState<number>()
  const [fullRace, setFullRace] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/v1/replay/${slug}/timeline?step=5`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Timing unavailable')
        return response.json()
      })
      .then((data: Timeline) => setTimeline(data))
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [slug])

  const [a, b] = pair.map((id) => drivers.find((driver) => driver.driver_id === id))
  const samples = useMemo(() => {
    if (!timeline) return []
    const first = timeline.drivers.find((driver) => driver.driver_id === pair[0])
    const second = timeline.drivers.find((driver) => driver.driver_id === pair[1])
    return timeline.times.map((time, index) => {
      const left = first?.battle_gaps?.[index], right = second?.battle_gaps?.[index]
      return { time, gap: left == null || right == null ? null : right - left,
        lap: Math.max(...timeline.drivers.map((driver) => driver.laps[index] ?? 0)) }
    })
  }, [timeline, pair])
  const duration = Math.max(timeline?.duration_seconds ?? raceStart + 1, raceStart + 1)
  const windowLength = Math.min(720, duration - raceStart)
  const windowStart = fullRace ? raceStart : Math.max(raceStart, Math.min(Math.floor((seconds - 240) / 60) * 60, duration - windowLength))
  const windowEnd = fullRace ? duration : windowStart + windowLength
  const visible = samples.filter(({ time }) => time >= windowStart && time <= windowEnd && (!hideSpoilers || time <= seconds))
  const times = visible.map(({ time }) => time)
  const inspected = visible[atOrBefore(times, inspection ?? seconds)]
  const stopMarkers = moments.filter((moment) => moment.kind === 'pit' && moment.driverId != null && pair.includes(moment.driverId) && moment.seconds >= windowStart && moment.seconds <= windowEnd && (!hideSpoilers || moment.seconds <= seconds))
  const axisExtent = Math.max(2, Math.ceil(visible.reduce((max, sample) => Math.max(max, Math.abs(sample.gap ?? 0)), 0) / 2) * 2)
  const x = (time: number) => LEFT + Math.min(1, Math.max(0, (time - windowStart) / (windowEnd - windowStart))) * (RIGHT - LEFT)
  const y = (gap: number) => TOP + (axisExtent - gap) / (2 * axisExtent) * (BOTTOM - TOP)
  const path = visible.map(({ time, gap }, index) => {
    if (gap == null) return ''
    const command = visible[index - 1]?.gap == null ? 'M' : 'L'
    return `${command}${x(time).toFixed(1)},${y(gap).toFixed(1)}`
  }).join(' ')
  const seekLimit = hideSpoilers ? Math.max(windowStart, Math.min(windowEnd, seconds)) : windowEnd
  const fromPointer = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = (((event.clientX - box.left) / box.width) * WIDTH - LEFT) / (RIGHT - LEFT)
    return Math.min(seekLimit, windowStart + Math.min(1, Math.max(0, fraction)) * (windowEnd - windowStart))
  }
  const plotName = `${a?.acronym ?? 'Driver A'} vs ${b?.acronym ?? 'Driver B'}`
  return <section className="fan-battle" aria-label="Driver battle">
    <div className="fan-section-head"><div><p>Driver battle</p><h2>{plotName}</h2></div>
      <div className="battle-picks">
        <button type="button" className="battle-range-toggle" aria-pressed={fullRace} onClick={() => { setInspection(undefined); setFullRace((value) => !value) }}>{fullRace ? 'Full race' : 'Near playhead'}</button>
        {pair.map((id, index) => <label key={index}><span className="sr-only">Battle driver {index + 1}</span>
          <select value={id} onChange={(event) => setPair(index === 0 ? [event.target.value, pair[1]] : [pair[0], event.target.value])}>
            {drivers.map((driver) => <option value={driver.driver_id} key={driver.driver_id} disabled={pair[1 - index] === driver.driver_id}>{driver.acronym}</option>)}
          </select></label>)}
      </div>
    </div>
    {error ? <p role="status">Battle timing is unavailable for this race.</p> : !timeline ? <div className="battle-placeholder" role="status">Loading battle timing…</div> : <>
      <div className="battle-reading" data-testid="battle-reading">
        {inspected ? <><span>{inspected.lap ? `Lap ${inspected.lap}` : formatSessionTime(inspected.time)}</span><strong>
          {inspected.gap == null ? 'No comparable timing' : Math.abs(inspected.gap) < .05 ? 'Level on timing' :
            `${inspected.gap > 0 ? a?.acronym : b?.acronym} ahead by ${Math.abs(inspected.gap).toFixed(1)} s`}
        </strong></> : <span>Seek into the race to read the gap.</span>}
      </div>
      <svg className="battle-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none"
        role="img" aria-label="Gap in seconds. Above zero means the first driver leads."
        onPointerMove={(event) => { if (event.pointerType === 'mouse') setInspection(fromPointer(event)) }}
        onPointerLeave={() => setInspection(undefined)} onPointerUp={(event) => onSeek(fromPointer(event))}>
        {[-axisExtent, -axisExtent / 2, 0, axisExtent / 2, axisExtent].map((gap) => <g key={gap}>
          <line x1={LEFT} x2={RIGHT} y1={y(gap)} y2={y(gap)} className={gap === 0 ? 'battle-zero' : 'battle-rule'} />
          <text x={LEFT - 8} y={y(gap) + 4} textAnchor="end">{gap > 0 ? '+' : ''}{gap}s</text>
        </g>)}
        <text x={LEFT} y={HEIGHT - 14}>{windowStart === raceStart ? 'Start' : formatSessionTime(windowStart)}</text>
        <text x={RIGHT} y={HEIGHT - 14} textAnchor="end">{windowEnd === duration ? 'Finish' : formatSessionTime(windowEnd)}</text>
        {stopMarkers.map((moment, index) => <g key={moment.id}>
          <line x1={x(moment.seconds)} x2={x(moment.seconds)} y1={TOP} y2={BOTTOM} className="battle-stop" />
          <circle cx={x(moment.seconds)} cy={BOTTOM} r="4" className="battle-stop-dot"><title>{moment.title}</title></circle>
          <text x={x(moment.seconds) + (index % 2 ? 5 : -5)} textAnchor={index % 2 ? 'start' : 'end'} y={BOTTOM + 16}>L{moment.lap}</text>
        </g>)}
        <path d={path} className="battle-trace" />
        <line x1={x(seconds)} x2={x(seconds)} y1={TOP} y2={BOTTOM} className="battle-playhead" />
        {inspection != null && inspected?.gap != null && <circle cx={x(inspected.time)} cy={y(inspected.gap)} r="4" className="battle-stop-dot" />}
      </svg>
      <label className="sr-only">Inspect battle gap<input type="range" min={windowStart} max={seekLimit} step="5"
        value={Math.max(windowStart, Math.min(inspection ?? seconds, seekLimit))}
        onChange={(event) => { const target = Number(event.target.value); setInspection(target); onSeek(target) }}
        onBlur={() => setInspection(undefined)} /></label>
      {stopMarkers.length > 0 && <div className="battle-pits" aria-label="Battle pit stops">
        {stopMarkers.map((moment) => <button key={moment.id} type="button" onClick={() => onSeek(moment.seconds)}>
          L{moment.lap} <span>{moment.title}</span>
        </button>)}
      </div>}
    </>}
    <p className="battle-note">Gaps are sampled every 5 seconds. Breaks mark unavailable or incomparable timing.</p>
  </section>
}

export function BattleTyres({ drivers, pair, stints, laps, moments, onSeek }: {
  drivers: BattleDriver[]; pair: [string, string]; stints: Record<string, { tyre_stints: TyreStint[] }>
  laps: number; moments: RaceMoment[]; onSeek: (seconds: number) => void
}) {
  return <section className="fan-battle fan-tyres" aria-label="Tyre strategy">
    <div className="fan-section-head"><div><p>Tyre strategy</p><h2>Stints by lap</h2></div><span>At the replay position</span></div>
    {pair.map((id) => <div className="fan-stint-row" key={id}>
      <strong>{drivers.find((driver) => driver.driver_id === id)?.acronym}</strong>
      <div className="fan-stint-track">
        {!stints[id]?.tyre_stints?.length && <span className="fan-stint-empty">No stint timing yet</span>}
        {stints[id]?.tyre_stints?.map((stint) => {
          const stop = moments.find((moment) => moment.kind === 'pit' && moment.driverId === id && moment.lap === stint.lap_start - 1)
          const style = { left: `${100 * (stint.lap_start - 1) / laps}%`, width: `${100 * ((stint.lap_end ?? stint.lap_start) - stint.lap_start + 1) / laps}%` }
          const label = `${stint.compound.toLowerCase()}, laps ${stint.lap_start}–${stint.lap_end ?? stint.lap_start}`
          return stop ? <button className={`fan-stint ${stint.compound.toLowerCase()}`} type="button" key={stint.source_event_id}
            style={style} title={label} aria-label={`Replay pit stop before ${label}`} onClick={() => onSeek(stop.seconds)}>{stint.compound[0]}</button>
            : <span className={`fan-stint ${stint.compound.toLowerCase()}`} key={stint.source_event_id} style={style} title={label}>{stint.compound[0]}</span>
        })}
      </div>
    </div>)}
    <div className="fan-stint-axis"><span>Lap 1</span><span>Lap {Math.ceil(laps / 2)}</span><span>Lap {laps}</span></div>
  </section>
}
