import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { Circuit3DLoader } from './Circuit3DLoader'
import { RacePage } from './RacePage'
import type { RaceCatalogEntry } from './RaceStory'
import './Season.css'
import { TraceChart } from './TraceChart'
import { TrackMap } from './TrackMap'
import type { CircuitGeometry } from '@/lib/circuit-geometry'
import { cornerTable, duelTrace, sections, type DuelRow, fastestLap, lapTime, lapWindows, type LapChoice, type LapWindow, type OfficialLap } from '@/lib/duel'
import { request, type Driver } from '@/lib/lab'
import { TrackPath, loadMotion, type RaceMotion } from '@/lib/motion'
import { PlaybackClock } from '@/lib/playback-clock'

type Manifest = { circuit_name: string; drivers: Driver[]; geometry: CircuitGeometry }
/** Fixed colours, because teammates share a team colour. Checked for colour-blind separation. */
const colors = ['#e8433b', '#3d8fe0'] as const
const signed = (value: number, digits = 2) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}`

/** The circuit in short sections, each in the colour of the lap that was quicker there. */
function Dominance({ motion, rows, labels }: { motion: RaceMotion; rows: DuelRow[]; labels: [string, string] }) {
  const { parts, box, width } = useMemo(() => {
    const path = new TrackPath(motion.track), pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, slope: 0 }, spots = 14
    const line = motion.track.line_xyz, span = (axis: 0 | 1) => Math.max(...line.map((point) => point[axis])) - Math.min(...line.map((point) => point[axis]))
    // A tall circuit is turned a quarter so it fills the wide panel.
    const turned = span(1) > span(0)
    const onPage = (x: number, y: number) => turned ? [y, x] : [x, -y]
    const parts = sections(rows, 25).map((section) => ({ ...section, d: Array.from({ length: spots + 1 }, (_, i) => {
      path.at(section.from + (section.to - section.from) * i / spots, 0, pose)
      return `${i ? 'L' : 'M'}${onPage(pose.x, pose.y).map((value) => value.toFixed(1)).join(' ')}`
    }).join('') }))
    const spots2d = line.map((point) => onPage(point[0], point[1])), xs = spots2d.map((point) => point[0]), ys = spots2d.map((point) => point[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], pad = Math.max(x1 - x0, y1 - y0) * .06
    return { parts, box: `${x0 - pad} ${y0 - pad} ${x1 - x0 + pad * 2} ${y1 - y0 + pad * 2}`, width: Math.max(x1 - x0, y1 - y0) / 55 }
  }, [motion, rows])
  return <section aria-labelledby="ghost-dominance"><h2 id="ghost-dominance">Who was quicker where</h2>
    <p>The lap in 25 equal sections. The thinner line marks sections won by {labels[1]}. Hover for the margin.</p>
    <div className="dominance"><svg viewBox={box} role="img" aria-label={`${labels[0]} was quicker in ${parts.filter((part) => part.winner === 0).length} of 25 sections, ${labels[1]} in ${parts.filter((part) => part.winner === 1).length}`}>
      {parts.map((part, i) => <path key={part.from} d={part.d} pathLength={1} stroke={part.winner === null ? '#8a8a99' : colors[part.winner]} strokeWidth={part.winner === 1 ? width * .6 : width} style={{ animationDelay: `${i * 70}ms` }}>
        <title>{part.winner === null ? 'Level' : `${labels[part.winner]} quicker by ${Math.abs(part.gained).toFixed(3)} s`}</title></path>)}</svg>
      <ul>{labels.map((label, i) => <li key={label}><strong><i style={{ background: colors[i], height: i ? 5 : 9 }} />{label}</strong><br /><b>{parts.filter((part) => part.winner === i).length}</b> sections won</li>)}</ul></div></section>
}

function Duel({ race, manifest, motion, pair, windows, labels }: {
  race: RaceCatalogEntry; manifest: Manifest; motion: RaceMotion; pair: [LapChoice, LapChoice]; windows: [LapWindow, LapWindow]; labels: [string, string]
}) {
  const duel = useMemo(() => motion.together(pair.map((choice, i) => ({ id: 'ab'[i], driverId: choice.driverId, turn: windows[i].turn, start: windows[i].start, seconds: windows[i].seconds }))), [motion, pair, windows])
  const rows = useMemo(() => duelTrace(motion, pair, windows), [motion, pair, windows])
  const corners = useMemo(() => cornerTable(motion, rows), [motion, rows])
  const drivers = useMemo(() => pair.map((choice, i) => ({ ...manifest.drivers.find((driver) => driver.driver_id === choice.driverId)!, driver_id: 'ab'[i], acronym: labels[i] })), [labels, manifest, pair])
  const [clock] = useState(() => new PlaybackClock(Math.max(...windows.map((lap) => lap.seconds))))
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [revision, setRevision] = useState(0)
  const [flat, setFlat] = useState(false)
  const [focus, setFocus] = useState('b')
  const getSeconds = useCallback(() => clock.sample(performance.now()).seconds, [clock])
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      const now = clock.sample(performance.now())
      setTime(now.seconds)
      if (!now.playing) setPlaying(false)
    }, 100)
    return () => clearInterval(timer)
  }, [clock, playing])
  const seek = (seconds: number) => { clock.seek(seconds, performance.now()); setTime(getSeconds()); setRevision((value) => value + 1) }
  const toggle = () => {
    const now = performance.now()
    if (playing) clock.pause(now)
    else { if (time >= clock.duration - .05) clock.seek(0, now); clock.play(now) }
    setPlaying(!playing)
  }
  const place = { s: 0, d: 0, speedMps: 0, accel: 0 }
  const distance = ['a', 'b'].map((id, i) => duel.sample(id, Math.min(time, windows[i].seconds), place) ? Math.max(0, place.s) : 0)
  const reached = Math.min(...distance)
  const nearest = (s: number) => rows.reduce((best, row) => Math.abs(row.s - s) < Math.abs(best.s - s) ? row : best)
  const gap = nearest(reached).gap
  const states = Object.fromEntries(['a', 'b'].map((id, i) => [id, { position: distance[i] >= distance[1 - i] ? 1 : 2, tyre_compound: null, retired: false, track_x: null, track_y: null, location_quality: 'estimated' as const }]))
  const largest = Math.max(.1, ...rows.map((row) => Math.abs(row.gap)))
  const tick = [.05, .1, .2, .5, 1, 2, 5, 10, 20].find((step) => largest / step <= 3) ?? 30
  const gapTop = Math.ceil(largest / tick) * tick, fast = Math.ceil(Math.max(...rows.flatMap((row) => row.speeds)) / 50) * 50
  const km = (metres: number) => `${(metres / 1000).toFixed(1)} km`
  const xTicks = Array.from({ length: Math.floor(motion.track.length_m / 1000) }, (_, i) => (i + 1) * 1000)
  const pick = (s: number) => {
    let low = 0, high = windows[0].seconds
    while (high - low > .05) { const middle = (low + high) / 2; duel.sample('a', middle, place); if (place.s < s) low = middle; else high = middle }
    seek(low)
  }
  return <>
    <section className="ghost-stage" aria-label="Ghost car duel">
      <div className="sim-race-head">
        <p className="ghost-gap" data-testid="ghost-gap"><strong>{Math.abs(gap) < .005 ? 'Level' : `${labels[gap < 0 ? 1 : 0]} ahead by ${Math.abs(gap).toFixed(2)} s`}</strong> at {km(reached)}</p>
        <div className="sim-toggle" role="group" aria-label="Circuit view">
          <button type="button" aria-pressed={!flat} onClick={() => setFlat(false)}>3D</button><button type="button" aria-pressed={flat} onClick={() => setFlat(true)}>2D</button>
        </div>
      </div>
      <div className="sim-view ghost-view">{flat
        ? <TrackMap manifest={{ ...manifest, drivers }} motion={duel} getSeconds={getSeconds} seekRevision={revision} playing={playing}
            state={{ session_time_seconds: time, drivers: states }} selectedId={focus} onSelect={setFocus} />
        : <Circuit3DLoader motion={duel} drivers={drivers} season={race.season} driverStates={states} selectedId={focus} playing={playing} battlePair={['b', 'a']}
            getSeconds={getSeconds} seconds={time} seekRevision={revision} requestedCamera="chase" trackStatus="green" onSelectDriver={setFocus} onUnavailable={() => setFlat(true)} />}</div>
      <div className="sim-transport">
        <button type="button" className="sim-play" onClick={toggle} aria-label={playing ? 'Pause duel' : 'Play duel'}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
        <button type="button" className="sim-quiet" onClick={() => seek(0)} aria-label="Back to the line"><RotateCcw size={16} /></button>
        <input type="range" aria-label="Lap time so far" min={0} max={clock.duration} step={.1} value={time} onChange={(event) => seek(Number(event.target.value))} />
        <output>{lapTime(time, 1)}</output>
        <label>Speed <select aria-label="Playback speed" value={speed} onChange={(event) => { const next = Number(event.target.value); clock.setSpeed(next, performance.now()); setSpeed(next) }}>
          {[.25, .5, 1, 2, 4].map((value) => <option key={value} value={value}>{value}×</option>)}</select></label>
      </div>
    </section>
    <Dominance motion={motion} rows={rows} labels={labels} />
    <section aria-labelledby="ghost-gap-title"><h2 id="ghost-gap-title">Gap around the lap</h2>
      <p>Above zero, {labels[1]} is behind {labels[0]}. Click to jump there.</p>
      <TraceChart label={`Time gap from ${labels[0]} to ${labels[1]} around the lap`} traces={[{ id: 'gap', label: labels[1], color: colors[1], points: rows.map((row) => [row.s, row.gap]) }]}
        x={[0, motion.track.length_m]} y={[-gapTop, gapTop]} height={230} now={reached} marks={corners.map((corner) => ({ x: corner.s, label: String(corner.number) }))}
        formatX={km} formatY={(value) => `${signed(value)} s`} xTicks={xTicks} yTicks={[-gapTop, -gapTop / 2, 0, gapTop / 2, gapTop]} onPick={pick} /></section>
    <section aria-labelledby="ghost-speed-title"><h2 id="ghost-speed-title">Speed</h2>
      <TraceChart label="Speed of both laps around the circuit" traces={[0, 1].map((i) => ({ id: 'ab'[i], label: labels[i], color: colors[i], points: rows.map((row) => [row.s, row.speeds[i]] as [number, number]) }))}
        x={[0, motion.track.length_m]} y={[0, fast]} height={230} now={reached} formatX={km} formatY={(value) => `${Math.round(value)} km/h`} xTicks={xTicks} yTicks={[0, 100, 200, 300].filter((value) => value <= fast)} onPick={pick} /></section>
    <section aria-labelledby="ghost-corners"><h2 id="ghost-corners">Corner by corner</h2>
      <p>Bends are numbered from the circuit shape and may differ from official turn numbers. Those taken flat out are left out.</p>
      <div className="sim-table"><table><thead><tr><th scope="col">Bend</th><th scope="col">{labels[0]} slowest</th><th scope="col">{labels[1]} slowest</th><th scope="col">{labels[1]} loses</th><th scope="col">Gap after</th></tr></thead>
        <tbody>{corners.map((corner) => <tr key={corner.number}><th scope="row"><button type="button" onClick={() => pick(Math.max(0, corner.s - 150))}>{corner.number}</button></th>
          {corner.speeds.map((value, i) => <td key={i}>{Math.round(value)} km/h</td>)}<td>{signed(corner.gained)} s</td><td>{signed(corner.gap)} s</td></tr>)}</tbody></table></div>
      <p>Lap times are official. The car positions between are built from recorded position and speed, sampled about four times a second. Read gaps under a tenth of a second as level.</p></section>
  </>
}

function Setup({ race }: { race: RaceCatalogEntry }) {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState<{ manifest: Manifest; motion: RaceMotion; official: Record<string, OfficialLap[]> }>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController(), base = `/api/v1/replay/${encodeURIComponent(race.slug)}`
    Promise.all([request<Manifest>(`${base}/manifest`, controller.signal), loadMotion(`${base}/motion`),
      request<{ laps: Record<string, OfficialLap[]> }>(`${base}/laps`, controller.signal)])
      .then(([manifest, motion, { laps }]) => { if (!controller.signal.aborted) setData({ manifest, motion, official: laps }) })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [race.slug])
  const laps = useMemo(() => new Map(data?.motion.driverIds.map((id) => [id, lapWindows(data.motion, id, data.official[id] ?? [])]).filter(([, rows]) => rows!.length) as [string, LapWindow[]][]), [data])
  const key = params.toString()
  const chosen = useMemo(() => {
    if (!laps.size) return null
    const search = new URLSearchParams(key)
    const quickest = [...laps].sort((a, b) => fastestLap(a[1])!.seconds - fastestLap(b[1])!.seconds).map(([id]) => id)
    const pick = (name: string, fallback: string): LapChoice => {
      const [driver, lap] = (search.get(name) ?? '').split('-')
      const driverId = laps.has(driver) ? driver : fallback, own = laps.get(driverId)!
      return { driverId, lap: own.find((row) => row.lap === Number(lap))?.lap ?? fastestLap(own)!.lap }
    }
    const first = pick('a', quickest[0])
    const pair: [LapChoice, LapChoice] = [first, pick('b', quickest.find((id) => id !== first.driverId) ?? first.driverId)]
    return { pair, windows: pair.map((choice) => laps.get(choice.driverId)!.find((row) => row.lap === choice.lap)!) as [LapWindow, LapWindow] }
  }, [key, laps])
  const labels = useMemo(() => {
    const names = (chosen?.pair ?? []).map((choice) => data?.manifest.drivers.find((driver) => driver.driver_id === choice.driverId)?.acronym ?? '')
    return (names[0] === names[1] ? names.map((name, i) => `${name} L${chosen?.pair[i].lap}`) : names) as [string, string]
  }, [chosen, data])
  if (!data || !chosen) return error ? <p role="alert" className="sim-message">{error}</p> : <p role="status" className="sim-message">Loading laps…</p>
  const set = (name: 'a' | 'b', value: string) => setParams((previous) => { const next = new URLSearchParams(previous); next.set(name, value); return next }, { replace: true })
  return <div className="ghost">
    <div className="ghost-pick">{(['a', 'b'] as const).map((name, i) => {
      const choice = chosen.pair[i], own = laps.get(choice.driverId)!, best = fastestLap(own)!.lap
      return <fieldset key={name} style={{ '--team': colors[i] } as CSSProperties}><legend>Lap {i + 1}</legend>
        <label>Driver<select aria-label={`Lap ${i + 1} driver`} value={choice.driverId} onChange={(event) => set(name, `${event.target.value}-${fastestLap(laps.get(event.target.value)!)!.lap}`)}>
          {data.manifest.drivers.filter((driver) => laps.has(driver.driver_id)).map((driver) => <option key={driver.driver_id} value={driver.driver_id}>{driver.name}</option>)}</select></label>
        <label>Lap<select aria-label={`Lap ${i + 1} number`} value={choice.lap} onChange={(event) => set(name, `${choice.driverId}-${event.target.value}`)}>
          {own.map((row) => <option key={row.lap} value={row.lap}>{row.lap} · {lapTime(row.seconds)}{row.lap === best ? ' (fastest)' : ''}</option>)}</select></label>
      </fieldset>
    })}</div>
    <Duel key={chosen.pair.map((choice) => `${choice.driverId}-${choice.lap}`).join()} race={race} manifest={data.manifest} motion={data.motion} pair={chosen.pair} windows={chosen.windows} labels={labels} />
  </div>
}

export function GhostCar({ sessions, failed }: { sessions: RaceCatalogEntry[]; failed: boolean }) {
  return <RacePage title="Ghost car" path="ghost" sessions={sessions} failed={failed}>{(race) => <Setup key={race.slug} race={race} />}</RacePage>
}
