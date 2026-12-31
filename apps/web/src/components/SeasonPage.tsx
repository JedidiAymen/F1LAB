import type { CSSProperties } from 'react'
import { ArrowRight, Eye, Play } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { SiteHeader } from './SiteNav'
import { Reveal } from './Move'
import { TitleRace } from './TitleRace'
import { tint } from '@/lib/lab'
import { useData } from '@/lib/use-data'
import { properName, short, standings, systems, type Season, type SeasonIndex, type System } from '@/lib/season'
import './RacePage.css'
import './Season.css'

export function SpoilerGate({ onShow }: { onShow: () => void }) {
  return <div className="spoiler-gate"><h2>Results are hidden</h2><p>You chose to hide spoilers.</p>
    <button type="button" className="sim-run" onClick={onShow}><Eye size={18} aria-hidden /> Show results</button></div>
}

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export function SeasonPage({ hideSpoilers, onShow }: { hideSpoilers: boolean; onShow: () => void }) {
  const { year } = useParams()
  const [params, setParams] = useSearchParams()
  const by = params.get('by') === 'teams' ? 'teams' as const : 'drivers' as const
  const system: System = Object.hasOwn(systems, params.get('points') ?? '') ? params.get('points') as System : 'real'
  const index = useData<SeasonIndex>('/api/v1/seasons')
  const shown = year ?? index?.data?.[0]?.year
  const loaded = useData<Season>(shown ? `/api/v1/seasons/${shown}` : undefined)
  const season = loaded?.data, error = index?.error ?? loaded?.error
  const set = (name: string, value: string, usual: string) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    if (value === usual) next.delete(name); else next.set(name, value)
    return next
  }, { replace: true })
  const table = season ? standings(season, season.races.length, system, by) : []
  const real = season ? standings(season, season.races.length, 'real', by) : []
  const label = (id: string) => by === 'teams' ? id : properName(season?.drivers.find((d) => String(d.number) === id)?.name ?? id)
  const color = (id: string) => tint({ team_color: season?.drivers.find((d) => by === 'teams' ? d.team === id : String(d.number) === id)?.color ?? '' })
  return <div className="simulator"><SiteHeader /><main>
    <div className="sim-title season-title"><h1 key={shown}>{shown ? `${shown} season` : 'Season'}</h1>
      <nav className="season-years" aria-label="Seasons">{index?.data?.map((entry) => <Link key={entry.year} to={`/season/${entry.year}`} aria-current={String(entry.year) === String(shown) ? 'page' : undefined}>{entry.year}</Link>)}</nav></div>
    {hideSpoilers ? <SpoilerGate onShow={onShow} /> : !season ? <p className="sim-message" role={error ? 'alert' : 'status'}>{error ?? 'Loading the season…'}</p> : <>
      <section aria-labelledby="title-race">
        <div className="season-controls"><h2 id="title-race">How the title was won</h2>
          <div className="sim-toggle" role="group" aria-label="Championship"><button type="button" aria-pressed={by === 'drivers'} onClick={() => set('by', 'drivers', 'drivers')}>Drivers</button>
            <button type="button" aria-pressed={by === 'teams'} onClick={() => set('by', 'teams', 'drivers')}>Teams</button></div>
          <label>What if points were<select aria-label="Points system" value={system} onChange={(event) => set('points', event.target.value, 'real')}>
            {Object.entries(systems).map(([key, { name }]) => <option key={key} value={key}>{name}</option>)}</select></label></div>
        <TitleRace key={`${season.year}${by}${system}`} season={season} by={by} system={system} />
        {system !== 'real' && table[0] && <p className="season-verdict" role="status">{table[0].id === real[0].id ? `${label(table[0].id)} still wins the title.` : `${label(table[0].id)} wins the title instead of ${label(real[0].id)}.`}</p>}
      </section>
      <section aria-labelledby="season-races"><h2 id="season-races">Races</h2>
        <ul className="season-races">{season.races.map((race, i) => {
          const podium = race.results.filter((row) => row.status === 'finished').slice(0, 3)
          const winner = season.drivers.find((d) => d.number === podium[0]?.number)
          return <li key={race.key}><Reveal delay={i % 4 * .06}><Link to={`/results/${race.key}`} style={{ '--team': tint({ team_color: winner?.color ?? '' }) } as CSSProperties}>
            <span>Round {race.round} · {day(race.date)}{race.sprint && ' · Sprint'}</span><h3>{short(race.name)}</h3>
            <ol aria-label="Podium">{podium.map((row) => { const driver = season.drivers.find((d) => d.number === row.number); return <li key={row.number}>{driver?.acronym}</li> })}</ol>
            {race.replay && <em><Play size={12} fill="currentColor" aria-hidden /> Full replay</em>}<ArrowRight size={18} aria-hidden /></Link></Reveal></li>
        })}</ul></section>
      <section aria-labelledby="season-table"><h2 id="season-table">Final table</h2>
        <div className="sim-table"><table><thead><tr><th scope="col">{by === 'teams' ? 'Team' : 'Driver'}</th><th scope="col">Points</th><th scope="col">Wins</th><th scope="col">Podiums</th><th scope="col">Average rating</th></tr></thead>
          <tbody>{table.map((row, i) => <tr key={row.id}><th scope="row"><span className="wall-option season-name" style={{ '--team': color(row.id) } as CSSProperties}><small>{i + 1}</small>{label(row.id)}</span></th>
            <td>{row.points}</td><td>{row.places[1] ?? 0}</td><td>{[1, 2, 3].reduce((sum, place) => sum + (row.places[place] ?? 0), 0)}</td>
            <td>{row.ratings.length ? (row.ratings.reduce((a, b) => a + b, 0) / row.ratings.length).toFixed(1) : '—'}</td></tr>)}</tbody></table></div>
        <p>Results from OpenF1.{season.races.some((race) => race.points_filled) && ` It has no points for some finishers in ${season.races.filter((race) => race.points_filled).map((race) => short(race.name)).join(' and ')}, so those come from their finishing places.`} Ratings are F1LAB&apos;s own score, explained in each race report.{season.missing.length > 0 && ` No stored results for: ${season.missing.join(', ')}, so totals here are lower than the official ones.`}</p></section>
    </>}
  </main></div>
}
