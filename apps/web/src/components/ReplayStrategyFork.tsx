import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { formatSessionTime } from '@/lib/session-context'
import '../ApexAnalysis.css'

export type ForkAnchor = { driverId: string; driverName: string; seconds: number }
type Compound = 'SOFT' | 'MEDIUM' | 'HARD'
type Context = {
  lap: number
  seconds: number
  event_id: string
  event_quality: 'measured' | 'estimated'
  compound: Compound
  tyre_age_laps: number
  first_pit_lap: number
  last_pit_lap: number
  available_compounds: Compound[]
}
type Comparison = {
  fork: Context
  model: string
  source: string
  assumptions: string[]
  laps: {
    lap: number
    recorded: { lap_time_s: number | null; pit_event_id: string | null }
    simulated_lap_time_s: number
    simulated_compound: Compound
    simulated_pit: boolean
    cumulative_delta_s: number | null
  }[]
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json()
  if (!response.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : 'The strategy fork is unavailable.')
  }
  return data
}

const compoundName = (compound: Compound) => compound.charAt(0) + compound.slice(1).toLowerCase()
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(3)} s`

export function ReplayStrategyFork({ slug, anchor }: { slug: string; anchor: ForkAnchor }) {
  return <ForkComparison key={`${slug}:${anchor.driverId}:${anchor.seconds}`} slug={slug} anchor={anchor} />
}

function ForkComparison({ slug, anchor }: { slug: string; anchor: ForkAnchor }) {
  const path = `/api/v1/replay/${slug}/strategy-fork`
  const [context, setContext] = useState<Context | null>(null)
  const [pitLap, setPitLap] = useState(0)
  const [compound, setCompound] = useState<Compound>('HARD')
  const [result, setResult] = useState<Comparison | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    const query = new URLSearchParams({ driver_id: anchor.driverId, seconds: String(anchor.seconds) })
    fetch(`${path}?${query}`, { signal: controller.signal })
      .then(readResponse<Context>)
      .then((value) => {
        if (controller.signal.aborted) return
        setContext(value)
        setPitLap(Math.min(value.first_pit_lap + 1, value.last_pit_lap))
        setCompound(value.available_compounds.includes('HARD') ? 'HARD' : value.available_compounds[0] ?? 'HARD')
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message)
      })
    return () => controller.abort()
  }, [anchor.driverId, anchor.seconds, path])

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const signal = controllerRef.current?.signal
    if (signal?.aborted || pending) return
    setPending(true)
    setError(null)
    setResult(null)
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driver_id: anchor.driverId, seconds: anchor.seconds, pit_lap: pitLap, compound }),
        signal,
      })
      const value = await readResponse<Comparison>(response)
      if (!signal?.aborted) setResult(value)
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : 'Simulation unavailable.')
    } finally {
      if (!signal?.aborted) setPending(false)
    }
  }

  const last = result?.laps.at(-1)
  const chart = result?.laps.map((lap) => ({
    lap: lap.lap, recorded: lap.recorded.lap_time_s, simulated: lap.simulated_lap_time_s,
  }))

  return <div className="fork-inspector apex-replay-fork">
    {error && <p role="alert" className="fork-message">{error}</p>}
    {!context && !error && <p role="status" className="fork-message">Reading the replay at {formatSessionTime(anchor.seconds)}…</p>}
    {context && <>
      <p className="fork-context"><b>{anchor.driverName}</b> after lap {context.lap}<br />
        {compoundName(context.compound)} · {context.tyre_age_laps} laps used · {formatSessionTime(context.seconds)} · {context.event_quality} boundary
      </p>
      <form className="fork-form" onSubmit={run}>
        <label>Pit lap<select value={pitLap} disabled={pending} onChange={(event) => { setPitLap(Number(event.target.value)); setResult(null) }}>
          {Array.from({ length: context.last_pit_lap - context.first_pit_lap + 1 }, (_, index) => {
            const lap = index + context.first_pit_lap
            return <option key={lap} value={lap}>Lap {lap}</option>
          })}
        </select></label>
        <label>Fit compound<select value={compound} disabled={pending} onChange={(event) => { setCompound(event.target.value as Compound); setResult(null) }}>
          {context.available_compounds.map((option) => <option key={option} value={option}>{compoundName(option)}</option>)}
        </select></label>
        <Button type="submit" disabled={pending || context.available_compounds.length === 0}>{pending ? 'Simulating…' : 'Simulate stop'}</Button>
      </form>
    </>}
    {result && <>
      <div className="fork-result" role="status">
        <h3>Retrospective simulation</h3>
        <p>{last?.cumulative_delta_s == null ? 'Recorded timing is incomplete.'
          : `${signed(last.cumulative_delta_s)} vs recorded through lap ${last.lap}`}</p>
      </div>
      <div className="fork-legend"><span>Recorded</span><span>Simulated</span></div>
      <div className="fork-chart" aria-hidden="true">
        <ResponsiveContainer width="100%" height={132}>
          <LineChart data={chart} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--desk-rule)" />
            <XAxis dataKey="lap" tickLine={false} stroke="var(--desk-muted)" fontSize={11} />
            <YAxis width={43} unit=" s" domain={[(min: number) => Math.floor((min - 1) / 5) * 5, (max: number) => Math.ceil((max + 1) / 5) * 5]} tickFormatter={(value: number) => value.toFixed(0)} tickLine={false} stroke="var(--desk-muted)" fontSize={10} />
            <Line type="linear" dataKey="recorded" stroke="var(--desk-text)" dot={{ r: 2 }} strokeWidth={2} isAnimationActive={false} />
            <Line type="linear" dataKey="simulated" stroke="var(--desk-focus)" dot={{ r: 2 }} strokeDasharray="5 4" strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <table className="fork-laps" aria-label="Recorded and simulated lap times">
        <thead><tr><th scope="col">Lap</th><th scope="col">Recorded (s)</th><th scope="col">Simulated (s)</th><th scope="col">Δ total</th></tr></thead>
        <tbody>{result.laps.map((lap) => <tr key={lap.lap}>
          <th scope="row">{lap.lap}</th>
          <td>{lap.recorded.lap_time_s?.toFixed(3) ?? '—'}{lap.recorded.pit_event_id && <small>Recorded stop</small>}</td>
          <td>{lap.simulated_lap_time_s.toFixed(3)}{lap.simulated_pit && <small>Simulated stop</small>}</td>
          <td>{lap.cumulative_delta_s == null ? '—' : signed(lap.cumulative_delta_s)}</td>
        </tr>)}</tbody>
      </table>
      <details className="fork-assumptions">
        <summary>Model and source</summary>
        <p>{result.model} · {result.source}</p>
        <ul>{result.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
        <p>Fork event {result.fork.event_id} · {result.fork.event_quality} boundary</p>
      </details>
    </>}
  </div>
}
