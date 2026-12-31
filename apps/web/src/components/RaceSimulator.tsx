import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Pause, Play, Plus, RotateCcw, X } from 'lucide-react'
import { Circuit3DLoader } from './Circuit3DLoader'
import { TrackMap } from './TrackMap'
import type { RaceCatalogEntry } from './RaceStory'
import type { CircuitGeometry } from '@/lib/circuit-geometry'
import { compoundColors } from '@/lib/liveries'
import { decodeMotion, type RaceMotion } from '@/lib/motion'
import { PlaybackClock } from '@/lib/playback-clock'
import {
  cautionAt, cautionNames, lapPositions, percent, planError, standingsAt, toScenario,
  type Compound, type SimulationResult, type SimulatorForm, type SimulatorInfo, type TyrePlan,
} from '@/lib/simulator'
import { request, tint, title } from '@/lib/lab'
import { RacePage, Tyre } from './RacePage'
import { StrategyFinder } from './StrategyFinder'

type Driver = { driver_id: string; number: number; acronym: string; name: string; team: string; team_color: string }
type Manifest = { circuit_name: string; drivers: Driver[]; geometry: CircuitGeometry }
type Run = { result: SimulationResult; motion: RaceMotion | null; id: number }


export function StintBar({ plan, laps }: { plan: TyrePlan; laps: number }) {
  const stops = [...plan.stops].sort((a, b) => a.lap - b.lap)
  const stints = [{ from: 0, compound: plan.start }, ...stops.map((stop) => ({ from: stop.lap, compound: stop.compound }))]
  return <div className="sim-stints" aria-hidden>
    {stints.map((stint, i) => {
      const size = Math.max(0, (stints[i + 1]?.from ?? laps) - stint.from)
      return <span key={i} style={{ flexGrow: size, background: compoundColors[stint.compound] }}>{size > 3 ? size : ''}</span>
    })}
  </div>
}

function PlanEditor({ plan, info, onChange }: { plan: TyrePlan; info: SimulatorInfo; onChange: (plan: TyrePlan) => void }) {
  const options = info.available_compounds.map((compound) => <option key={compound} value={compound}>{title(compound)}</option>)
  const edit = (index: number, change: Partial<TyrePlan['stops'][number]>) =>
    onChange({ ...plan, stops: plan.stops.map((stop, i) => i === index ? { ...stop, ...change } : stop) })
  const add = () => {
    const last = Math.max(0, ...plan.stops.map((stop) => stop.lap))
    onChange({ ...plan, stops: [...plan.stops, { lap: Math.min(info.laps - 1, Math.round((last + info.laps) / 2)), compound: info.available_compounds.at(-1)! }] })
  }
  return <fieldset className="sim-plan">
    <legend>Tyre plan</legend>
    <StintBar plan={plan} laps={info.laps} />
    <div className="sim-stop"><span>Start</span>
      <Tyre compound={plan.start} />
      <select aria-label="Starting tyre" value={plan.start} onChange={(event) => onChange({ ...plan, start: event.target.value as Compound })}>{options}</select>
    </div>
    {plan.stops.map((stop, index) => <div className="sim-stop" key={index}>
      <label>Lap <input type="number" aria-label={`Stop ${index + 1} lap`} min={1} max={info.laps - 1} value={stop.lap || ''} onChange={(event) => edit(index, { lap: Number(event.target.value) })} /></label>
      <Tyre compound={stop.compound} />
      <select aria-label={`Stop ${index + 1} tyre`} value={stop.compound} onChange={(event) => edit(index, { compound: event.target.value as Compound })}>{options}</select>
      <button type="button" aria-label={`Remove stop ${index + 1}`} onClick={() => onChange({ ...plan, stops: plan.stops.filter((_, i) => i !== index) })}><X size={15} /></button>
    </div>)}
    {plan.stops.length < 5 && <button type="button" className="sim-quiet" onClick={add}><Plus size={15} /> Add stop</button>}
  </fieldset>
}

const speeds = [1, 2, 4, 8, 16]

function SimulatedRace({ run, manifest, season, focus, onFocus }: {
  run: Run & { motion: RaceMotion }; manifest: Manifest; season: number; focus: string; onFocus: (id: string) => void
}) {
  const { motion, result } = run
  const { race } = result.featured
  const [clock] = useState(() => new PlaybackClock(Math.max(...race.flatMap((car) => car.line_seconds.at(-1) ?? 0)) + 20))
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [revision, setRevision] = useState(0)
  const [flat, setFlat] = useState(false)
  const getSeconds = useCallback(() => clock.sample(performance.now()).seconds, [clock])
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      const now = clock.sample(performance.now())
      setTime(now.seconds)
      if (!now.playing) setPlaying(false)
    }, 250)
    return () => clearInterval(timer)
  }, [clock, playing])
  const seek = (seconds: number) => {
    clock.seek(seconds, performance.now())
    setTime(getSeconds())
    setRevision((value) => value + 1)
  }
  const toggle = () => {
    const now = performance.now()
    if (playing) clock.pause(now)
    else clock.play(now)
    setPlaying(!playing)
    setTime(getSeconds())
  }
  const drivers = useMemo(() => manifest.drivers.filter((driver) => race.some((car) => car.driver_id === driver.driver_id)), [manifest, race])
  const byId = useMemo(() => new Map(drivers.map((driver) => [driver.driver_id, driver])), [drivers])
  const standings = standingsAt(race, motion, result.laps, time)
  const lap = standings[0]?.lap ?? 1
  const caution = cautionAt(result, lap)
  const states = Object.fromEntries(standings.map((row) => [row.driverId, {
    position: row.position, tyre_compound: row.compound, retired: row.out, track_x: null, track_y: null, location_quality: 'estimated' as const,
  }]))
  const lapStart = (number: number) => number <= 1 ? 0 : Math.min(...race.map((car) => car.line_seconds[number - 2] ?? Infinity))

  return <section className="sim-race" aria-label="Simulated race">
    <div className="sim-race-head">
      <h2>Watch a simulated race</h2>
      <p>The run closest to the average result. Simulated, not real footage.</p>
      <div className="sim-toggle" role="group" aria-label="Circuit view">
        <button type="button" aria-pressed={!flat} onClick={() => setFlat(false)}>3D</button>
        <button type="button" aria-pressed={flat} onClick={() => setFlat(true)}>2D</button>
      </div>
    </div>
    <div className="sim-stage">
      <ol className="sim-tower" aria-label="Simulated running order">
        <li className="sim-tower-lap" data-caution={caution !== null}><strong>LAP {lap}</strong> / {result.laps}{caution && <b data-kind={caution}>{cautionNames[caution]}</b>}</li>
        {standings.map((row) => {
          const driver = byId.get(row.driverId)
          return <li key={row.driverId}><button type="button" aria-pressed={row.driverId === focus} onClick={() => onFocus(row.driverId)} style={{ '--team': tint(driver) } as CSSProperties}>
            <span>{row.position}</span><strong>{driver?.acronym}</strong>
            <em>{row.out ? 'OUT' : row.inPit ? 'PIT' : row.gap === null ? (row.position === 1 ? 'Leader' : '') : `+${row.gap.toFixed(1)}`}</em>
            {row.compound && <Tyre compound={row.compound} />}
          </button></li>
        })}
      </ol>
      <div className="sim-view">
        {flat
          ? <TrackMap simulated manifest={manifest} motion={motion} getSeconds={getSeconds} seekRevision={revision} playing={playing}
              state={{ session_time_seconds: time, drivers: states }} selectedId={focus} onSelect={onFocus} />
          : <Circuit3DLoader simulated motion={motion} drivers={drivers} season={season} driverStates={states} selectedId={focus} playing={playing}
              getSeconds={getSeconds} seconds={time} seekRevision={revision} requestedCamera="tv" trackStatus={caution ?? 'green'}
              onSelectDriver={onFocus} onUnavailable={() => setFlat(true)} />}
      </div>
    </div>
    <div className="sim-transport">
      <button type="button" className="sim-play" onClick={toggle} aria-label={playing ? 'Pause simulated race' : 'Play simulated race'}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
      <button type="button" className="sim-quiet" onClick={() => seek(0)} aria-label="Back to the start"><RotateCcw size={16} /></button>
      <input type="range" aria-label="Simulated race time" min={0} max={clock.duration} step={1} value={time} onChange={(event) => seek(Number(event.target.value))} />
      <label>Lap <select value={lap} aria-label="Go to lap" onChange={(event) => seek(lapStart(Number(event.target.value)))}>
        {Array.from({ length: result.laps }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
      </select></label>
      <label>Speed <select value={speed} aria-label="Playback speed" onChange={(event) => { const next = Number(event.target.value); clock.setSpeed(next, performance.now()); setSpeed(next) }}>
        {speeds.map((value) => <option key={value} value={value}>{value}×</option>)}
      </select></label>
    </div>
  </section>
}

function LapChart({ result, info, drivers, focus }: { result: SimulationResult; info: SimulatorInfo; drivers: Map<string, Driver>; focus: string }) {
  const count = info.drivers.length, width = 900, height = 420, left = 28, right = 46, top = 10, bottom = 24
  const cautions = Array.from({ length: result.laps }, (_, i) => ({ lap: i + 1, kind: cautionAt(result, i + 1) })).filter((entry) => entry.kind !== null)
  const chart = lapPositions(result.featured.race, result.laps)
  const x = (lap: number) => left + lap / result.laps * (width - left - right)
  const y = (position: number) => top + (position - 1) / (count - 1) * (height - top - bottom)
  const cars = [...result.featured.race].sort((a, b) => Number(a.driver_id === focus) - Number(b.driver_id === focus))
  return <figure className="sim-chart">
    <figcaption><h2>Position by lap</h2><p>The race shown above. Dots mark pit stops{cautions.length ? '. Shading marks safety cars in yellow and red flags in red' : ''}.</p></figcaption>
    <div className="sim-chart-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Position of each car by lap in the simulated race">
      {cautions.map(({ lap, kind }) => <rect key={lap} x={x(lap - 1)} width={x(1) - x(0)} y={top} height={height - top - bottom} fill={kind === 'red' ? '#e1060055' : kind === 'vsc' ? '#ffd21f1f' : '#ffd21f3d'} />)}
      {[1, 5, 10, 15, 20].filter((p) => p <= count).map((p) => <g key={p}><line x1={left} x2={width - right} y1={y(p)} y2={y(p)} className="sim-rule" /><text x={left - 8} y={y(p) + 4} textAnchor="end">{p}</text></g>)}
      {Array.from({ length: Math.floor(result.laps / 10) + 1 }, (_, i) => i * 10).map((lap) => <text key={lap} x={x(lap)} y={height - 6} textAnchor="middle">{lap}</text>)}
      {cars.map((car) => {
        const points = chart[car.driver_id], active = car.driver_id === focus, driver = drivers.get(car.driver_id)
        const last = points.length - 1
        return <g key={car.driver_id} stroke={tint(driver)} opacity={active ? 1 : .5}>
          <polyline points={points.map((position, lap) => `${x(lap)},${y(position)}`).join(' ')} fill="none" strokeWidth={active ? 4 : 1.6} strokeLinejoin="round" />
          {car.pit_laps.filter((lap) => lap <= last).map((lap) => <circle key={lap} cx={x(lap)} cy={y(points[lap])} r={active ? 5 : 2.6} fill="#fff" strokeWidth={active ? 2.5 : 1.4} />)}
          <text x={x(last) + 7} y={y(points[last]) + 4} stroke="none" className={active ? 'sim-chart-focus' : undefined}>{driver?.acronym}</text>
        </g>
      })}
    </svg></div>
  </figure>
}

function Results({ run, info, drivers, focus, onFocus }: {
  run: Run; info: SimulatorInfo; drivers: Map<string, Driver>; focus: string; onFocus: (id: string) => void
}) {
  const { result } = run
  const own = result.drivers.find((row) => row.driver_id === focus)
  const peak = Math.max(...own?.position_odds ?? [1])
  const change = result.comparison
  const name = (id: string) => drivers.get(id)?.name ?? id
  return <>
    {change && <section className="sim-verdict" aria-label="Effect of your changes">
      <h2>{name(change.driver_id)}, your race against the recorded plan</h2>
      <dl>
        <div><dt>Average finish</dt><dd>P{change.scenario.expected_position.toFixed(1)} <small>was P{change.recorded_plan.expected_position.toFixed(1)}</small></dd></div>
        <div><dt>Win</dt><dd>{percent(change.scenario.win)} <small>was {percent(change.recorded_plan.win)}</small></dd></div>
        <div><dt>Podium</dt><dd>{percent(change.scenario.podium)} <small>was {percent(change.recorded_plan.podium)}</small></dd></div>
        <div><dt>Points</dt><dd>{change.points_change > 0 ? '+' : ''}{change.points_change.toFixed(1)} <small>± {change.points_change_ci95.toFixed(1)} per race</small></dd></div>
      </dl>
      {Math.abs(change.points_change) <= change.points_change_ci95 && <p>The points difference is within simulation noise.</p>}
    </section>}
    <div className="sim-results">
      <section aria-labelledby="sim-odds">
        <h2 id="sim-odds">Finishing odds</h2>
        <p>From {result.scenario.worlds} simulated races.</p>
        <div className="sim-table"><table>
          <thead><tr><th scope="col">Driver</th><th scope="col">Avg finish</th><th scope="col">Win</th><th scope="col">Podium</th><th scope="col">Top 10</th></tr></thead>
          <tbody>{result.drivers.map((row) => {
            const driver = drivers.get(row.driver_id)
            return <tr key={row.driver_id} data-active={row.driver_id === focus}>
              <th scope="row"><button type="button" aria-pressed={row.driver_id === focus} onClick={() => onFocus(row.driver_id)} style={{ '--team': tint(driver) } as CSSProperties}>{driver?.acronym ?? row.driver_id}<small>{driver?.team}</small></button></th>
              <td>{row.expected_position.toFixed(1)}</td>
              {[row.win, row.podium, row.points_finish].map((value, i) => <td key={i} className="sim-odds" style={{ '--odds': value } as CSSProperties}>{percent(value)}</td>)}
            </tr>
          })}</tbody>
        </table></div>
      </section>
      {own && <section aria-labelledby="sim-spread">
        <h2 id="sim-spread">Where {name(focus)} finishes</h2>
        <p>Share of simulated races ending in each position.</p>
        <ol className="sim-spread">{own.position_odds.map((value, i) => <li key={i} style={{ '--share': value / peak } as CSSProperties}>
          <span>P{i + 1}</span><i /><b>{value ? percent(value) : ''}</b>
        </li>)}</ol>
      </section>}
    </div>
    <LapChart result={result} info={info} drivers={drivers} focus={focus} />
  </>
}

function Rules({ info }: { info: SimulatorInfo }) {
  const rules = info.assumptions
  return <>
    <p>{rules.source === 'learned' ? `Learned from earlier races, weighted towards this circuit:` : 'Assumed, because earlier races have not been processed:'}</p>
    <ul>
      <li>A car needs to be about {rules.pass_advantage_s.toFixed(1)} s a lap quicker for an even chance to pass.</li>
      <li>Chance of a safety car {percent(rules.safety_car_per_race)}, virtual safety car {percent(rules.virtual_safety_car_per_race)}, red flag {percent(rules.red_flag_per_race)}.</li>
      <li>Each car retires in {percent(rules.retirement_per_race)} of races and gets a time penalty in {percent(rules.penalty_per_car)}.</li>
    </ul>
    {info.tyre_evidence && <table className="sim-wear"><caption>Tyre wear per lap in earlier races</caption>
      <thead><tr><th scope="col">Tyre</th><th scope="col">Expected</th><th scope="col">Usual range</th></tr></thead>
      <tbody>{Object.entries(info.tyre_evidence).map(([compound, row]) => <tr key={compound}>
        <th scope="row">{title(compound as Compound)}</th><td>{row.wear_s_per_lap.toFixed(3)} s</td><td>{row.wear_low.toFixed(3)} to {row.wear_high.toFixed(3)} s</td></tr>)}</tbody></table>}
  </>
}

function Simulator({ race }: { race: RaceCatalogEntry }) {
  const base = `/api/v1/simulator/${encodeURIComponent(race.slug)}`
  const [info, setInfo] = useState<SimulatorInfo>()
  const [manifest, setManifest] = useState<Manifest>()
  const [form, setForm] = useState<SimulatorForm>()
  const [job, setJob] = useState<{ form: SimulatorForm; id: number }>()
  const [run, setRun] = useState<Run>()
  const [error, setError] = useState<string>()
  const [focus, setFocus] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      request<SimulatorInfo>(base, controller.signal),
      request<Manifest>(`/api/v1/replay/${encodeURIComponent(race.slug)}/manifest`, controller.signal),
    ]).then(([nextInfo, nextManifest]) => {
      const first = nextInfo.drivers[0]
      const initial: SimulatorForm = {
        driverId: first.driver_id, plan: first.plan, grid: first.grid, pace: 0,
        safetyCar: 'random', safetyCarLap: Math.round(nextInfo.laps / 2), retirements: true, redFlags: true, penalties: true, seed: 7,
      }
      setInfo(nextInfo); setManifest(nextManifest); setForm(initial); setFocus(first.driver_id); setJob({ form: initial, id: 0 })
    }).catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [base, race.slug])

  useEffect(() => {
    if (!job || !info) return
    const controller = new AbortController()
    const scenario = toScenario(job.form, info)
    Promise.all([
      request<SimulationResult>(`${base}/run`, controller.signal, scenario),
      fetch(`${base}/motion`, { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scenario) })
        .then(async (response) => response.ok ? decodeMotion(await response.arrayBuffer()) : null)
        .catch((reason) => { if (controller.signal.aborted) throw reason; return null }),
    ]).then(([result, motion]) => { setRun({ result, motion, id: job.id }); setError(undefined) })
      .catch((reason: Error) => { if (!controller.signal.aborted) { setError(reason.message); setJob(undefined) } })
    return () => controller.abort()
  }, [base, info, job])

  const drivers = useMemo(() => new Map(manifest?.drivers.map((driver) => [driver.driver_id, driver])), [manifest])
  if (!info || !manifest || !form) return error ? <p role="alert" className="sim-message">{error}</p> : <p role="status" className="sim-message">Calibrating the race…</p>

  const busy = job !== undefined && job.id !== run?.id
  const problem = planError(form.plan, info.laps)
    ?? (form.safetyCar === 'fixed' && !(form.safetyCarLap >= 1 && form.safetyCarLap < info.laps) ? `Safety car lap must be between 1 and ${info.laps - 1}.` : null)
  const pick = (id: string) => {
    const driver = info.drivers.find((entry) => entry.driver_id === id)!
    setForm({ ...form, driverId: id, plan: driver.plan, grid: driver.grid, pace: 0 })
    setFocus(id)
  }
  const launch = (next: SimulatorForm) => { setForm(next); setJob((current) => ({ form: next, id: Math.max(current?.id ?? 0, run?.id ?? 0) + 1 })) }
  const guessed = info.compounds.filter((entry) => entry.source === 'assumed').map((entry) => title(entry.compound).toLowerCase())

  return <div className="sim-layout">
    <form className="sim-form" aria-label="Race setup" onSubmit={(event) => { event.preventDefault(); if (!problem) launch(form) }}>
      <h2>Race setup</h2>
      <label>Driver<select aria-label="Driver" value={form.driverId} onChange={(event) => pick(event.target.value)}>
        {info.drivers.map((entry) => <option key={entry.driver_id} value={entry.driver_id}>{drivers.get(entry.driver_id)?.name ?? entry.driver_id}</option>)}
      </select></label>
      <label>Grid position<select aria-label="Grid position" value={form.grid} onChange={(event) => setForm({ ...form, grid: Number(event.target.value) })}>
        {info.drivers.map((_, i) => <option key={i} value={i + 1}>P{i + 1}</option>)}
      </select></label>
      <label className="sim-pace">Pace <output>{form.pace === 0 ? 'as recorded' : `${Math.abs(form.pace).toFixed(1)} s a lap ${form.pace < 0 ? 'faster' : 'slower'}`}</output>
        <input type="range" aria-label="Pace change in seconds per lap" min={-1} max={1} step={.1} value={form.pace} onChange={(event) => setForm({ ...form, pace: Number(event.target.value) })} /></label>
      <PlanEditor plan={form.plan} info={info} onChange={(plan) => setForm({ ...form, plan })} />
      <label>Safety car<select aria-label="Safety car" value={form.safetyCar} onChange={(event) => setForm({ ...form, safetyCar: event.target.value as SimulatorForm['safetyCar'] })}>
        <option value="random">Random, real or virtual</option><option value="none">None</option><option value="fixed">On a chosen lap</option>
      </select></label>
      {form.safetyCar === 'fixed' && <label>Safety car lap<input type="number" min={1} max={info.laps - 1} value={form.safetyCarLap || ''} onChange={(event) => setForm({ ...form, safetyCarLap: Number(event.target.value) })} /></label>}
      <label className="sim-check"><input type="checkbox" checked={form.retirements} onChange={(event) => setForm({ ...form, retirements: event.target.checked })} /> Random retirements</label>
      <label className="sim-check"><input type="checkbox" checked={form.redFlags} onChange={(event) => setForm({ ...form, redFlags: event.target.checked })} /> Red flags</label>
      <label className="sim-check"><input type="checkbox" checked={form.penalties} onChange={(event) => setForm({ ...form, penalties: event.target.checked })} /> Time penalties</label>
      {problem && <p role="alert">{problem}</p>}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="sim-run" disabled={busy || !!problem}>{busy ? 'Simulating…' : 'Run simulation'}</button>
      <button type="button" className="sim-quiet" disabled={busy || !!problem} onClick={() => launch({ ...form, seed: form.seed + 1 })}>Run again with new luck</button>
      <details><summary>How this works</summary>
        <p>Driver pace, tyre wear and traffic loss are fitted to {info.diagnostics.green_laps} clean laps of this race. A pit stop costs {info.pit_loss_s.toFixed(1)} s ({info.pit_loss_source}).{guessed.length > 0 && ` Pace on ${guessed.join(' and ')} tyres is an assumption because few laps were run on them.`}</p>
        <Rules info={info} />
        <ul>{info.limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
      </details>
    </form>
    <div className="sim-output" aria-busy={busy}>
      {!run && <p role="status" className="sim-message">{job ? 'Simulating…' : 'Run the simulation to see results.'}</p>}
      {run && <>
        {run.motion ? <SimulatedRace key={run.id} run={{ ...run, motion: run.motion }} manifest={manifest} season={race.season} focus={focus} onFocus={setFocus} />
          : <p role="status" className="sim-message">The race view is unavailable for this circuit. The odds below still apply.</p>}
        <StrategyFinder key={`finder-${run.id}`} base={base} scenario={run.result.scenario} info={info} name={drivers.get(form.driverId)?.name ?? form.driverId}
          driverId={form.driverId} onUse={(plan) => launch({ ...form, plan })} />
        <Results run={run} info={info} drivers={drivers} focus={focus} onFocus={setFocus} />
      </>}
    </div>
  </div>
}

export function RaceSimulator({ sessions, failed }: { sessions: RaceCatalogEntry[]; failed: boolean }) {
  return <RacePage title="Race simulator" path="simulator" sessions={sessions} failed={failed}>{(race) => <Simulator key={race.slug} race={race} />}</RacePage>
}
