import { useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Flag, Play } from 'lucide-react'
import { ApexBrand } from '@/components/ApexBrand'
import { RaceClassification } from '@/components/RaceClassification'
import { Link, useSearchParams } from 'react-router-dom'
import { projectCircuit, type CircuitGeometry } from '@/lib/circuit-geometry'
import { raceMoments, type RaceMoment } from '@/lib/race-story'

export type RaceCatalogEntry = {
  slug: string
  season: number
  round: number
  title: string
  display_name: string
  circuit: string
  available: boolean
}
type WeekendDriver = { driver_id: string; number: number; name: string; acronym: string; team: string; team_color: string }
type StoryManifest = Omit<Parameters<typeof raceMoments>[1], 'drivers'> & {
  geometry: CircuitGeometry
  scheduled_laps: number
  provider: string
  drivers: WeekendDriver[]
}

function WeekendField({ drivers, slug, provider }: { drivers: WeekendDriver[]; slug: string; provider: string }) {
  const teams = new Map<string, WeekendDriver[]>()
  for (const driver of drivers) {
    const team = driver.team || 'Team unavailable'
    const entries = teams.get(team)
    if (entries) entries.push(driver)
    else teams.set(team, [driver])
  }
  return <section className="paper-section apex-weekend-field" aria-labelledby="weekend-field">
    <div className="apex-library-section-head">
      <h2 id="weekend-field">Drivers and teams</h2>
      <Link to={`/grid/${slug}`}>Explore the grid <ArrowUpRight size={16} aria-hidden="true" /></Link>
      <Link to={`/race-control?session=${slug}`}>Open Race Control <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </div>
    <p className="apex-ledger-unavailable">{drivers.length} drivers · {teams.size} teams · {provider}</p>
    <ul className="apex-weekend-teams">
      {[...teams].sort(([a], [b]) => a.localeCompare(b)).map(([team, entries]) => {
        const color = entries[0]?.team_color
        return <li key={team} style={{ borderInlineStartColor: /^[0-9a-f]{6}$/i.test(color ?? '') ? `#${color}` : undefined }}>
          <h3>{team}</h3>
          <ul>
            {entries.map(driver => <li key={driver.driver_id}><span>#{driver.number}</span><strong>{driver.name}</strong></li>)}
          </ul>
        </li>
      })}
    </ul>
  </section>
}

function useStoryManifest(slug: string | undefined) {
  const [result, setResult] = useState<{ slug: string; manifest?: StoryManifest; failed?: boolean }>()
  useEffect(() => {
    if (!slug) return
    const controller = new AbortController()
    fetch(`/api/v1/replay/${slug}/manifest`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Replay unavailable')
        return response.json()
      })
      .then((manifest: StoryManifest) => setResult({ slug, manifest }))
      .catch(() => { if (!controller.signal.aborted) setResult({ slug, failed: true }) })
    return () => controller.abort()
  }, [slug])
  return result?.slug === slug ? result : null
}

function CircuitCover({ geometry, name, round, laps }: {
  geometry?: CircuitGeometry
  name: string
  round: number
  laps?: number
}) {
  const projection = useMemo(() => geometry ? projectCircuit(geometry, 400, 380) : null, [geometry])
  return <figure className="circuit-cover">
    <div className="circuit-cover-top"><span>Circuit study</span><span>Round {round}</span></div>
    {projection && <svg className="circuit-cover-art" viewBox="0 0 400 380" role="img" aria-label={`${name} circuit outline`}>
      <path className="cover-outline" d={projection.path} />
      <path className="cover-line" d={projection.path} />
      {projection.lapOrigin && <g transform={`translate(${projection.lapOrigin.join(' ')})`}>
        <circle r="13" className="cover-origin-ring" /><circle r="4" className="cover-origin" />
      </g>}
    </svg>}
    <figcaption><strong>{name}</strong>{laps && <span>{laps} laps</span>}</figcaption>
  </figure>
}

function MomentLink({ slug, moment }: { slug: string; moment: RaceMoment }) {
  return <Link className="story-moment-link" to={`/race/${slug}/watch?moment=${encodeURIComponent(moment.id)}`}>
    Replay this moment <ArrowUpRight size={15} aria-hidden="true" />
  </Link>
}

function LibraryHeader({ archive = false }: { archive?: boolean }) {
  return <header className="paper-header">
    <ApexBrand />
    <nav aria-label="Explore F1LAB" className="apex-library-nav">
      <Link to="/archive" aria-current={archive ? 'page' : undefined}>Archive</Link>
      <Link to="/race-control">Race Control</Link>
      <Link to="/race-control?view=telemetry">Telemetry</Link>
      <Link to="/race-control?analysis=research">Research</Link>
    </nav>
  </header>
}

function RaceLedger({ sessions }: { sessions: RaceCatalogEntry[] }) {
  return <ul className="apex-race-ledger">
    {sessions.map((race) => {
      const title = race.title.replace(`${race.season} `, '')
      return <li key={race.slug}>
        <span className="apex-ledger-date">{race.season}<small>Round {race.round}</small></span>
        <div className="apex-ledger-race">
          {race.available ? <Link to={`/race/${race.slug}`}>{title}</Link> : <strong>{title}</strong>}
          <span>{race.circuit}</span>
        </div>
        {race.available
          ? <Link className="apex-ledger-play" to={`/race/${race.slug}/watch`} aria-label={`Watch ${race.title}`}><Play size={15} aria-hidden="true" /> Watch</Link>
          : <span className="apex-ledger-unavailable">Replay unavailable</span>}
      </li>
    })}
  </ul>
}

export function SeasonArchive({ sessions, failed }: { sessions: RaceCatalogEntry[]; failed: boolean }) {
  const [params, setParams] = useSearchParams()
  const seasons = [...new Set(sessions.map(race => race.season))].sort((a, b) => b - a)
  const requestedSeason = Number(params.get('season'))
  const season = seasons.includes(requestedSeason) ? requestedSeason : null
  const races = [...sessions].filter(race => season === null || race.season === season)
    .sort((a, b) => b.season - a.season || a.round - b.round)

  return <main className="fan-paper apex-discovery apex-season-archive">
    <LibraryHeader archive />
    <section className="paper-section apex-programme">
      <h1>Grand Prix archive</h1>
      <p>Browse the race weekends indexed in F1LAB.</p>
      {failed && <p role="alert">The race catalogue is unavailable. Reload to try again.</p>}
      {!failed && !sessions.length && <p role="status">Finding races…</p>}
      {races.length > 0 && <>
        <label className="apex-season-filter">Season
          <select value={season ?? ''} onChange={event => setParams(event.target.value ? { season: event.target.value } : {})}>
            <option value="">All seasons</option>
            {seasons.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <p role="status">{races.filter(race => race.available).length} of {races.length} race replays available</p>
        <RaceLedger sessions={races} />
      </>}
    </section>
  </main>
}

export function RaceStory({ race, hideSpoilers, toggleSpoilers }: {
  race: RaceCatalogEntry
  hideSpoilers: boolean
  toggleSpoilers: () => void
}) {
  const data = useStoryManifest(race.available ? race.slug : undefined)
  const moments = data?.manifest ? raceMoments(race.slug, data.manifest) : []
  const isMonza = race.slug === 'monza-2025'
  return <main className="fan-paper apex-story">
    <header className="paper-header">
      <Link to="/archive"><ArrowLeft size={17} aria-hidden="true" /> All races</Link>
      <button type="button" aria-pressed={hideSpoilers} onClick={toggleSpoilers}>Hide spoilers</button>
    </header>
    <div className="paper-hero">
      <div className="paper-hero-copy">
        <p className="edition-line"><span /> {race.title}</p>
        <h1>{!hideSpoilers && isMonza ? <>One stop.<br />Three contenders.</> : <>{race.display_name}<br />{race.season}.</>}</h1>
        <p className="paper-intro">{!hideSpoilers && isMonza
          ? 'Verstappen stretched his first stint. McLaren left both drivers out even longer, and two late stops reshuffled the podium fight.'
          : `Replay the Grand Prix at ${race.circuit}.`}</p>
        {race.available && <Link className="paper-primary" to={`/race/${race.slug}/watch`}><Play size={17} fill="currentColor" aria-hidden="true" /> Play from start</Link>}
        {!hideSpoilers && race.available && <a className="paper-down" href="#race-moments">Key moments <ArrowDownRight size={16} /></a>}
      </div>
      <CircuitCover geometry={data?.manifest?.geometry} name={race.display_name} round={race.round} laps={data?.manifest?.scheduled_laps} />
    </div>
    {!hideSpoilers && <section id="race-moments" className="paper-section story-moments">
      <div className="story-section-title"><h2>Key moments</h2><Flag size={23} aria-hidden="true" /></div>
      {(data?.failed || !race.available) && <p role="alert">This replay pack is unavailable.</p>}
      {!data && race.available && <p role="status">Loading key moments…</p>}
      {data?.manifest && moments.length === 0 && <p>No timed moments are available for this race.</p>}
      {moments.map((moment) => <article className="story-moment" key={moment.id}>
        <div className="story-moment-lap">{moment.lap !== null ? `Lap ${moment.lap}` : 'Finish'}</div>
        <div><h3>{moment.title}</h3><p>{moment.summary}</p></div>
        <MomentLink slug={race.slug} moment={moment} />
      </article>)}
    </section>}
    {!hideSpoilers && race.available && <RaceClassification slug={race.slug}
      names={new Map(data?.manifest?.drivers.map(driver => [driver.number, driver.name]))} />}
    {!!data?.manifest?.drivers.length && <WeekendField drivers={data.manifest.drivers} slug={race.slug} provider={data.manifest.provider} />}
  </main>
}
