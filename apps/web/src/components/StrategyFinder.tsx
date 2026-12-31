import { useEffect, useRef, useState } from 'react'
import { StintBar } from './RaceSimulator'
import { request } from '@/lib/lab'
import { percent, type Scenario, type SimulatorInfo, type StrategyResult, type TyrePlan } from '@/lib/simulator'

/** Ranks many tyre plans for one driver against the whole simulated grid. */
export function StrategyFinder({ base, scenario, info, driverId, name, onUse }: {
  base: string; scenario: Scenario; info: SimulatorInfo; driverId: string; name: string; onUse: (plan: TyrePlan) => void
}) {
  const [found, setFound] = useState<StrategyResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef<AbortController>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const search = () => {
    pending.current?.abort()
    const controller = pending.current = new AbortController()
    setBusy(true); setError(undefined)
    // Changes to grid and pace only make sense for the driver they were made for.
    const own = scenario.driver_id === driverId ? scenario : { ...scenario, grid: null, pace_delta_s: 0 }
    request<StrategyResult>(`${base}/strategies`, controller.signal, { ...own, driver_id: driverId, plan: null })
      .then(setFound)
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
  }
  const shown = found?.driver_id === driverId ? found : undefined
  return <section className="sim-finder" aria-labelledby="sim-finder-title">
    <div className="sim-finder-head">
      <div><h2 id="sim-finder-title">Best strategy for {name}</h2>
        <p>{shown ? `${shown.searched} tyre plans raced against the full grid, ranked by average points.` : 'Race dozens of tyre plans against the full grid and rank them.'}</p></div>
      <button type="button" className="sim-run" disabled={busy} onClick={search}>{busy ? 'Searching…' : shown ? 'Search again' : 'Find best strategy'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {shown && <div className="sim-table"><table>
      <thead><tr><th scope="col">Plan</th><th scope="col">Avg points</th><th scope="col">Podium</th><th scope="col">Good day</th><th scope="col">Bad day</th><th scope="col"><span className="sr-only">Use</span></th></tr></thead>
      <tbody>{shown.plans.map((row, index) => <tr key={index} data-active={row.recorded}>
        <th scope="row"><StintBar plan={row.plan} laps={info.laps} />
          <small>{row.plan.stops.length ? `Stop on lap ${row.plan.stops.map((stop) => stop.lap).join(' and ')}` : 'No stops'}{row.recorded && ' (the real plan)'}</small></th>
        <td>{row.expected_points.toFixed(1)}</td><td>{percent(row.podium)}</td><td>P{row.good_day}</td><td>P{row.bad_day}</td>
        <td><button type="button" className="sim-quiet" onClick={() => onUse(row.plan)} aria-label={`Use plan ${index + 1}`}>Use</button></td>
      </tr>)}</tbody>
    </table></div>}
    {shown && <p>Good and bad day are the best and worst one in ten results. Plans within a few tenths of a point are effectively equal.</p>}
  </section>
}
