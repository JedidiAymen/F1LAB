import { useEffect, useMemo, useState } from 'react'
import { TraceChart } from './TraceChart'
import { request, tint, type Driver } from '@/lib/lab'
import type { RaceMoment } from '@/lib/race-story'
import { percent } from '@/lib/simulator'
import { contenders, swings, type WinOddsData } from '@/lib/win-odds'
import './RacePage.css'

/** Chance of winning after every lap, simulated from what was known at that point. */
export function WinOdds({ slug, drivers, seconds, hideFuture, moments, onSeek }: {
  slug: string; drivers: Driver[]; seconds: number; hideFuture: boolean; moments: RaceMoment[]; onSeek: (seconds: number) => void
}) {
  const [data, setData] = useState<WinOddsData>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    request<WinOddsData>(`/api/v1/replay/${encodeURIComponent(slug)}/win-odds`, controller.signal).then(setData)
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [slug])
  // The lap count is the only dependency on the clock, so playback does not rebuild the chart.
  const known = data ? data.laps.filter((row) => row.seconds <= seconds).length : 0
  const laps = useMemo(() => hideFuture ? data?.laps.slice(0, known) ?? [] : data?.laps ?? [], [data, hideFuture, known])
  const ids = useMemo(() => contenders(laps), [laps])
  const turns = useMemo(() => swings(laps), [laps])
  if (error) return <p className="win-odds-note" role="status">{error}</p>
  if (!data) return <p className="win-odds-note" role="status">Loading win odds…</p>
  const last = data.laps.at(-1)!.lap, first = data.laps[0].lap
  const now = known ? data.laps[known - 1].lap : undefined
  const byId = new Map(drivers.map((driver) => [driver.driver_id, driver]))
  const teams = new Set<string>()
  const traces = ids.map((id) => {
    const driver = byId.get(id), dashed = teams.has(driver?.team ?? '')
    teams.add(driver?.team ?? '')
    return { id, label: driver?.acronym ?? id, color: tint(driver), dashed, points: laps.map((row) => [row.lap, row.win[id] ?? 0] as [number, number]) }
  })
  const seekLap = (lap: number) => onSeek(data.laps.reduce((best, row) => Math.abs(row.lap - lap) < Math.abs(best.lap - lap) ? row : best).seconds)
  return <section className="win-odds" aria-labelledby="win-odds-title">
    <h2 id="win-odds-title">Win probability</h2>
    <p>Simulated after each lap from what was known then. {data.history_races ? `Learned from ${data.history_races} earlier races.` : 'Too few earlier races to learn from, so typical values are used.'}</p>
    {traces.length ? <TraceChart label="Chance of winning by lap" traces={traces} x={[first, last]} y={[0, 1]} height={250} now={now}
      formatX={(lap) => `Lap ${Math.round(lap)}`} formatY={(value) => percent(value)} yTicks={[0, .5, 1]}
      xTicks={Array.from({ length: Math.floor(last / 10) }, (_, i) => (i + 1) * 10)} marks={turns.map((turn) => ({ x: turn.lap, label: `L${turn.lap}` }))} onPick={seekLap} />
      : <p>The first estimate appears after lap {first}.</p>}
    {turns.length > 0 && <ul className="win-odds-turns">{turns.map((turn) => {
      const cause = moments.find((moment) => moment.lap !== null && Math.abs(moment.lap - turn.lap) <= 1 && moment.kind !== 'battle' && moment.kind !== 'climb'
        && (!hideFuture || (moment.knownAt ?? moment.seconds) <= seconds) && (moment.kind === 'caution' || moment.drivers?.includes(turn.driverId) || moment.driverId === turn.driverId))
      return <li key={turn.lap}><button type="button" onClick={() => onSeek(Math.max(0, turn.seconds - 60))}>
        <span>Lap {turn.lap}</span><strong>{byId.get(turn.driverId)?.name ?? turn.driverId}</strong> {percent(turn.from)} to {percent(turn.to)}{cause && <em>{cause.title}</em>}
      </button></li>
    })}</ul>}
  </section>
}
