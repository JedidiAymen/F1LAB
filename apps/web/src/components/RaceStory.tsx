import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Flag, Headphones, Play } from 'lucide-react'
import { RaceClassification } from '@/components/RaceClassification'
import { Link, useSearchParams } from 'react-router-dom'
import { projectCircuit, type CircuitGeometry } from '@/lib/circuit-geometry'
import { highlights, raceMoments, type RaceMoment } from '@/lib/race-story'
import { racePhotos } from '@/lib/overdrive-race-photos'
import { RacePhotoCredit } from './RacePhotoCredit'
import './OverdriveRace.css'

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

const raceArt: Record<string, { theme: string; country: string }> = {
  'monza-2025': { theme: 'monza', country: 'Italy' },
  'monaco-2023': { theme: 'monaco', country: 'Monaco' },
  'brazil-2024': { theme: 'brazil', country: 'Brazil' },
}

function WeekendField({ drivers, slug, provider }: { drivers: WeekendDriver[]; slug: string; provider: string }) {
  const teams = new Map<string, WeekendDriver[]>()
  for (const driver of drivers) {
    const team = driver.team || 'Team unavailable'
    const entries = teams.get(team)
    if (entries) entries.push(driver)
    else teams.set(team, [driver])
  }
  return <section id="race-field" className="paper-section apex-weekend-field" aria-labelledby="weekend-field">
    <div className="apex-library-section-head">
      <h2 id="weekend-field">Drivers and teams</h2>
      <div className="od-race-field-actions">
        <Link to={`/grid/${slug}`} viewTransition>Explore the grid <ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link to={`/constructors/${slug}`} viewTransition>Constructors <ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link to={`/race-control?session=${slug}`}>Open Race Control <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </div>
    </div>
    <p className="apex-ledger-unavailable">{drivers.length} drivers · {teams.size} teams · {provider}</p>
    <ul className="apex-weekend-teams">
      {[...teams].sort(([a], [b]) => a.localeCompare(b)).map(([team, entries]) => {
        const color = entries[0]?.team_color
        return <li key={team} style={{ '--od-team-color': /^[0-9a-f]{6}$/i.test(color ?? '') ? `#${color}` : undefined } as CSSProperties}>
          <h3>{team}</h3>
          <ul>
            {entries.map(driver => <li key={driver.driver_id}><Link to={`/grid/${slug}/${driver.driver_id}`} viewTransition>
              <span>#{driver.number}</span><strong>{driver.name}</strong>
            </Link></li>)}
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
    fetch(`/api/v1/replay/${encodeURIComponent(slug)}/manifest`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Replay unavailable')
        return response.json()
      })
      .then((manifest: StoryManifest) => { if (!controller.signal.aborted) setResult({ slug, manifest }) })
      .catch(() => { if (!controller.signal.aborted) setResult({ slug, failed: true }) })
    return () => controller.abort()
  }, [slug])
  return result?.slug === slug ? result : null
}

function CircuitCover({ geometry, name, circuit, round, laps }: {
  geometry?: CircuitGeometry
  name: string
  circuit: string
  round: number
  laps?: number
}) {
  const projection = useMemo(() => geometry ? projectCircuit(geometry, 290, 220) : null, [geometry])
  return <figure className="od-race-circuit">
    <div className="od-race-circuit-label"><Flag size={15} aria-hidden="true" />Circuit guide</div>
    {projection && <svg viewBox="0 0 290 220" role="img" aria-label={`${name} circuit outline`}>
      <path d={projection.path} />
      {projection.lapOrigin && <circle cx={projection.lapOrigin[0]} cy={projection.lapOrigin[1]} r="4" />}
    </svg>}
    <figcaption>
      <strong>{circuit}</strong>
      <span>Round {round}{laps && ` · ${laps} scheduled laps`}</span>
    </figcaption>
  </figure>
}

function MomentLink({ slug, moment }: { slug: string; moment: RaceMoment }) {
  return <Link className="story-moment-link" to={`/race/${slug}/watch?moment=${encodeURIComponent(moment.id)}`}>
    Replay this moment <ArrowUpRight size={15} aria-hidden="true" />
  </Link>
}

function LibraryHeader({ archive = false }: { archive?: boolean }) {
  return <header className="od-race-header">
    <Link className="overdrive-wordmark" to="/" aria-label="F1LAB home">F1<span>LAB</span></Link>
    <nav aria-label="Explore F1LAB">
      <Link to="/archive" aria-current={archive ? 'page' : undefined}>Archive</Link>
      <Link to="/grid">Drivers</Link>
      <Link to="/constructors">Constructors</Link>
      <Link to="/simulator">Simulator</Link>
      <Link to="/pitwall">Pit Wall</Link>
      <Link to="/ghost">Ghost Car</Link>
      <Link to="/race-control">Race Control</Link>
    </nav>
  </header>
}

function RaceLedger({ sessions }: { sessions: RaceCatalogEntry[] }) {
  return <ul className="od-archive-races">
    {sessions.map((race) => {
      const art = raceArt[race.slug]
      const photo = racePhotos[race.slug]
      const title = race.title.replace(`${race.season} `, '')
      return <li key={race.slug} data-theme={art?.theme} className="od-archive-race">
        <div className="od-archive-race-media">
          {photo && <img src={photo.image} alt="" loading="lazy" style={{ objectPosition: photo.position }} />}
          <span>Round {race.round} <b>{race.season}</b></span>
        </div>
        <div className="od-archive-race-copy">
          <p>{art?.country ?? race.circuit}</p>
          <h2>{race.available ? <Link to={`/race/${race.slug}`} viewTransition>{title}</Link> : title}</h2>
          {race.available
            ? <Link className="od-race-quiet-link" to={`/race/${race.slug}/watch`} aria-label={`Watch ${race.title}`}><Play size={14} fill="currentColor" aria-hidden="true" /> Watch replay</Link>
            : <span>Replay unavailable</span>}
          {photo && <RacePhotoCredit className="od-archive-photo-credit" photo={photo} />}
        </div>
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

  return <main className="od-race-page od-archive">
    <LibraryHeader archive />
    <section className="od-archive-content">
      <div className="od-archive-heading">
        <h1>Grand Prix archive</h1>
        {races.length > 0 && <label className="od-archive-filter">Season
          <select value={season ?? ''} onChange={event => setParams(event.target.value ? { season: event.target.value } : {})}>
            <option value="">All seasons</option>
            {seasons.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>}
      </div>
      {failed && <p role="alert">The race catalogue is unavailable. Reload to try again.</p>}
      {!failed && !sessions.length && <p role="status">Finding races…</p>}
      {races.length > 0 && <>
        <p role="status">{races.filter(race => race.available).length} of {races.length} race replays available</p>
        <RaceLedger key={season} sessions={races} />
      </>}
      <nav className="od-archive-tools" aria-label="Engineering tools">
        <Link to="/race-control?view=telemetry">Telemetry <ArrowUpRight size={15} aria-hidden="true" /></Link>
        <Link to="/race-control?analysis=research">Research <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </nav>
    </section>
  </main>
}

export function RaceStory({ race, hideSpoilers, toggleSpoilers }: {
  race: RaceCatalogEntry
  hideSpoilers: boolean
  toggleSpoilers: () => void
}) {
  const data = useStoryManifest(race.available ? race.slug : undefined)
  const moments = data?.manifest ? highlights(raceMoments(race.slug, data.manifest)) : []
  const art = raceArt[race.slug]
  const photo = racePhotos[race.slug]
  const showMonzaStory = !hideSpoilers && race.slug === 'monza-2025'
  const watchPath = `/race/${race.slug}/watch`
  return <main className="od-race-page od-race-story" data-theme={art?.theme}>
    <header className="od-race-header">
      <Link to="/archive"><ArrowLeft size={17} aria-hidden="true" /> All races</Link>
      <Link className="overdrive-wordmark" to="/" aria-label="F1LAB home">F1<span>LAB</span></Link>
      <button type="button" aria-pressed={hideSpoilers} onClick={toggleSpoilers}>Hide spoilers</button>
    </header>
    <div className="od-race-opening">
      <div className="od-race-cover">
        {photo && <img className="od-race-hero-art" src={photo.image} alt={photo.caption} style={{ objectPosition: photo.position }} fetchPriority="high" />}
        <div className="od-race-cover-copy">
          <p>{race.title}</p>
          <h1>{showMonzaStory ? <>One stop. <br />Three contenders.</> : <>{race.display_name} <br />{race.season}</>}</h1>
          {showMonzaStory && <p className="od-race-summary">Verstappen stretched his first stint. McLaren left both drivers out even longer, and two late stops reshuffled the podium fight.</p>}
          {race.available && <Link className="od-race-watch" to={watchPath}><Play size={17} fill="currentColor" aria-hidden="true" /> Play from start</Link>}
          {!race.available && <p>Replay unavailable</p>}
        </div>
        {photo && <RacePhotoCredit className="od-race-image-credit" photo={photo} />}
      </div>
      <CircuitCover geometry={data?.manifest?.geometry} name={race.display_name} circuit={race.circuit} round={race.round} laps={data?.manifest?.scheduled_laps} />
    </div>
    {race.available && <nav className="od-race-chapters" aria-label="Race chapters">
      {!hideSpoilers && <><a href="#race-moments">Key moments <ArrowDownRight size={15} aria-hidden="true" /></a><a href="#race-classification-title">Results <ArrowDownRight size={15} aria-hidden="true" /></a></>}
      {data?.manifest?.drivers.length ? <a href="#race-field">Race grid <ArrowDownRight size={15} aria-hidden="true" /></a> : null}
      <Link to={`/constructors/${race.slug}`} viewTransition>Constructors <ArrowUpRight size={15} aria-hidden="true" /></Link>
      <Link to={`/simulator/${race.slug}`}>Simulate this race <ArrowUpRight size={15} aria-hidden="true" /></Link>
      <Link to={`/pitwall/${race.slug}`}>Beat the pit wall <ArrowUpRight size={15} aria-hidden="true" /></Link>
      <Link to={`/ghost/${race.slug}`}>Ghost car <ArrowUpRight size={15} aria-hidden="true" /></Link>
      <Link to={`${watchPath}?radio=1`}><Headphones size={16} aria-hidden="true" /> Radio Center</Link>
    </nav>}
    <div className="od-race-article">
      {!hideSpoilers && <section id="race-moments" className="paper-section od-race-moments" aria-labelledby="race-moments-title">
        <h2 id="race-moments-title">Key moments</h2>
        {(data?.failed || !race.available) && <p role="alert">This replay pack is unavailable.</p>}
        {!data && race.available && <p role="status">Loading key moments…</p>}
        {data?.manifest && moments.length === 0 && <p>No timed moments are available for this race.</p>}
        <div className="od-race-moment-list">
          {moments.map((moment) => <article className="od-race-moment" key={moment.id}>
            <div className="od-race-moment-lap">{moment.lap !== null ? `Lap ${moment.lap}` : 'Finish'}</div>
            <div><h3>{moment.title}</h3><p>{moment.summary}</p></div>
            <MomentLink slug={race.slug} moment={moment} />
          </article>)}
        </div>
      </section>}
      {!hideSpoilers && race.available && <RaceClassification slug={race.slug}
        names={new Map(data?.manifest?.drivers.map(driver => [driver.number, driver.name]))} />}
      {!!data?.manifest?.drivers.length && <WeekendField drivers={data.manifest.drivers} slug={race.slug} provider={data.manifest.provider} />}
    </div>
  </main>
}
