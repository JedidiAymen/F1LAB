import { useEffect, useState, type CSSProperties } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Play, Star } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { z } from 'zod'
import type { RaceCatalogEntry } from '@/components/RaceStory'
import { readFavorite, saveFavorite } from '@/lib/apex-replay'
import { driverPortraits, type DriverPortrait } from '@/lib/overdrive-portraits'
import './OverdriveGrid.css'

const helmet = '/overdrive/driver-helmet.webp'
const driverSchema = z.object({
  driver_id: z.string(),
  number: z.number().int(),
  name: z.string().min(1),
  acronym: z.string(),
  team: z.string(),
  team_color: z.string().nullable(),
})
const resultSchema = z.object({
  driver_number: z.number().int(),
  position: z.number().int().nullable(),
  number_of_laps: z.number().int().nullable(),
  points: z.number().nullable(),
  dnf: z.boolean(),
  dns: z.boolean(),
  dsq: z.boolean(),
})
const rosterSchema = z.object({ drivers: z.array(driverSchema) })
const classificationSchema = z.object({ slug: z.string(), source: z.string(), results: z.array(resultSchema) })

type Driver = z.infer<typeof driverSchema>
type Result = z.infer<typeof resultSchema>
type Classification = z.infer<typeof classificationSchema>

function useWeekend(slug: string | undefined, hideSpoilers: boolean) {
  const [roster, setRoster] = useState<{ slug: string; drivers: Driver[] | null }>()
  const [results, setResults] = useState<{ slug: string; data: Classification | null }>()
  useEffect(() => {
    if (!slug) return
    const controller = new AbortController()
    const base = `/api/v1/replay/${encodeURIComponent(slug)}`
    async function request(path: string): Promise<unknown> {
      const response = await fetch(`${base}/${path}`, { signal: controller.signal })
      if (!response.ok) throw new Error(`Race ${path} is unavailable`)
      return response.json()
    }
    request('manifest').then(value => setRoster({ slug, drivers: rosterSchema.parse(value).drivers })).catch(() => {
      if (!controller.signal.aborted) setRoster({ slug, drivers: null })
    })
    if (!hideSpoilers) {
      request('classification').then(value => {
        const data = classificationSchema.parse(value)
        setResults({ slug, data: data.slug === slug ? data : null })
      }).catch(() => {
        if (!controller.signal.aborted) setResults({ slug, data: null })
      })
    }
    return () => controller.abort()
  }, [hideSpoilers, slug])
  return {
    drivers: roster?.slug === slug ? roster?.drivers : undefined,
    classification: !hideSpoilers && results?.slug === slug ? results?.data : undefined,
  }
}

function teamTone(driver: Driver) {
  const color = driver.team_color && /^[0-9a-f]{6}$/i.test(driver.team_color) ? driver.team_color : '73848C'
  return { '--driver-color': `#${color}` } as CSSProperties
}

function finish(result: Result | undefined) {
  if (!result) return '—'
  if (result.dsq) return 'DSQ'
  if (result.dns) return 'DNS'
  if (result.dnf) return 'DNF'
  return result.position === null ? '—' : `P${result.position}`
}

function nameParts(name: string) {
  const names = name.split(' ')
  const index = names.findIndex(word => word.length > 1 && word === word.toUpperCase())
  return index < 1 ? ['', name] : [names.slice(0, index).join(' '), names.slice(index).join(' ')]
}

function DriverArtwork({ driver, profile = false }: { driver: Driver; profile?: boolean }) {
  const portrait = driverPortraits[driver.acronym]
  return <div className="overdrive-driver-art" data-photograph={Boolean(portrait)} aria-hidden="true">
    <span className="overdrive-driver-number" style={{ viewTransitionName: `driver-number-${driver.number}` }}>{driver.number}</span>
    <img src={portrait?.src ?? helmet} alt="" loading={profile ? 'eager' : 'lazy'} decoding="async" />
    <span className="overdrive-driver-acronym">{driver.acronym}</span>
  </div>
}

function PortraitCredit({ photo }: { photo: DriverPortrait }) {
  return <span>
    <a href={photo.source}>{photo.caption}</a> by {photo.author}. <a href={photo.licenseUrl}>{photo.license}</a>. {photo.modifications}
  </span>
}

function FavoriteButton({ driver, active, onClick }: { driver: Driver; active: boolean; onClick: () => void }) {
  return <button className="overdrive-driver-star" type="button" aria-label={`Favorite ${driver.name}`} aria-pressed={active} onClick={onClick}>
    <Star size={18} fill={active ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>
}

function DriverCard({ driver, slug, result, favorite, onFavorite }: {
  driver: Driver
  slug: string
  result?: Result
  favorite: boolean
  onFavorite: () => void
}) {
  const [first, surname] = nameParts(driver.name)
  return <li className="overdrive-driver-card" style={teamTone(driver)}>
    <Link className="overdrive-driver-link" to={`/grid/${slug}/${encodeURIComponent(driver.driver_id)}`} aria-label={`View ${driver.name}, number ${driver.number}`}>
      <DriverArtwork driver={driver} />
      <div className="overdrive-driver-caption">
        <span>{first || driver.team}</span>
        <h3>{surname}</h3>
        {first && <span>{driver.team || 'Team unavailable'}</span>}
        {result && <small>{finish(result)} <b>·</b> {result.points ?? '—'} pts</small>}
        <ArrowUpRight className="overdrive-driver-arrow" size={20} aria-hidden="true" />
      </div>
    </Link>
    <FavoriteButton driver={driver} active={favorite} onClick={onFavorite} />
  </li>
}

function DriverSpotlight({ drivers, race, classification, favorite }: {
  drivers: Driver[]
  race: RaceCatalogEntry
  classification: Classification | null | undefined
  favorite: string | null
}) {
  const [choice, setChoice] = useState<string>()
  const reduced = useReducedMotion()
  const shortlist = drivers.slice(0, 4)
  const followed = drivers.find(driver => driver.driver_id === favorite)
  if (followed && !shortlist.includes(followed)) shortlist.push(followed)
  const featured = shortlist.find(driver => driver.driver_id === choice) ?? followed ?? shortlist[0]
  const photo = driverPortraits[featured.acronym]
  const result = classification?.results.find(row => row.driver_number === featured.number)
  return <section className="overdrive-spotlight" aria-label="Featured drivers" style={teamTone(featured)}>
    <div className="overdrive-spotlight-stage">
      <AnimatePresence initial={false}>
        {photo && <motion.img key={photo.src} src={photo.src} alt="" decoding="async"
          initial={reduced ? false : { x: '7%', scale: 1.07, opacity: 0 }} animate={{ x: 0, scale: 1, opacity: 1 }}
          exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .48, ease: [.22, 1, .36, 1] }} />}
      </AnimatePresence>
      <motion.div key={featured.driver_id} className="overdrive-spotlight-copy"
        initial={reduced ? false : { y: 20, opacity: .25 }} animate={{ y: 0, opacity: 1 }}
        transition={{ duration: reduced ? 0 : .4, ease: [.22, 1, .36, 1] }}>
        <p>{featured.team}{result && ` · ${finish(result)}`}</p>
        <h2>{featured.name}</h2>
        <Link to={`/grid/${race.slug}/${featured.driver_id}`}>Driver profile <ArrowUpRight size={16} aria-hidden /></Link>
      </motion.div>
      <span className="overdrive-spotlight-number" aria-hidden>{featured.number}</span>
    </div>
    <div className="overdrive-spotlight-switch" role="group" aria-label="Choose featured driver">
      <LayoutGroup id="featured-driver">
        {shortlist.map(driver => <button type="button" key={driver.driver_id}
          aria-label={`Feature ${driver.name}`} aria-pressed={featured.driver_id === driver.driver_id}
          onClick={() => setChoice(driver.driver_id)}>
          {featured.driver_id === driver.driver_id && <motion.i layoutId="driver-selection" aria-hidden
            transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 410, damping: 29 }} />}
          <span>{driver.number}</span><strong>{driver.acronym}</strong>
        </button>)}
      </LayoutGroup>
    </div>
  </section>
}

function DriverProfile({ driver, drivers, race, classification, hideSpoilers, favorite, onFavorite }: {
  driver: Driver
  drivers: Driver[]
  race: RaceCatalogEntry
  classification: Classification | null | undefined
  hideSpoilers: boolean
  favorite: boolean
  onFavorite: () => void
}) {
  const [first, surname] = nameParts(driver.name)
  const reduced = useReducedMotion()
  const portrait = driverPortraits[driver.acronym]
  const result = classification?.results.find(row => row.driver_number === driver.number)
  const teammates = drivers.filter(row => !!driver.team && row.team === driver.team && row.driver_id !== driver.driver_id)
  const index = drivers.indexOf(driver)
  const adjacent = [drivers.at(index - 1), drivers[(index + 1) % drivers.length]]
  const watch = `/race/${race.slug}/watch?driver=${encodeURIComponent(driver.driver_id)}&mode=focus`
  return <>
    <section key={driver.driver_id} className="overdrive-driver-profile" style={teamTone(driver)} aria-labelledby="driver-profile-name">
      <DriverArtwork driver={driver} profile />
      <div className="overdrive-driver-profile-inner">
        <Link className="overdrive-profile-back" to={`/grid/${race.slug}`}><ArrowLeft size={17} aria-hidden="true" /> Back to grid</Link>
        <motion.div className="overdrive-driver-hero-copy"
          initial={reduced ? false : { x: -32, opacity: .35 }} animate={{ x: 0, opacity: 1 }}
          transition={{ duration: reduced ? 0 : .56, ease: [.22, 1, .36, 1] }}>
          <p>{driver.team || 'Team unavailable'} <span className="overdrive-profile-number">#{driver.number}</span></p>
          <h1 id="driver-profile-name">{first && <span>{first}</span>}{surname}</h1>
          <p className="overdrive-profile-race">{race.title}</p>
        </motion.div>
        <div className="overdrive-driver-actions">
          <Link className="overdrive-grid-action" to={watch} viewTransition><Play size={18} fill="currentColor" aria-hidden="true" /> Follow in Race Theater</Link>
          <FavoriteButton driver={driver} active={favorite} onClick={onFavorite} />
        </div>
      </div>
    </section>
    <div className="overdrive-profile-content">
      <nav className="overdrive-neighbours" aria-label="Other drivers">
        {adjacent.map((entry, offset) => entry && entry !== driver && <Link key={offset} to={`/grid/${race.slug}/${encodeURIComponent(entry.driver_id)}`}>
          {!offset && <ArrowLeft size={17} aria-hidden="true" />}<span><small>{offset ? 'Next driver' : 'Previous driver'}</small>{entry.name}</span>{!!offset && <ArrowRight size={17} aria-hidden="true" />}
        </Link>)}
      </nav>
      <div className="overdrive-profile-sections">
        <section aria-labelledby="recorded-result">
          <h2 id="recorded-result">Race record</h2>
          {hideSpoilers ? <p>Results are hidden by your spoiler preference.</p>
            : classification === undefined ? <p role="status">Loading classification…</p>
              : !result ? <p>Recorded result unavailable.</p>
                : <dl className="overdrive-driver-stats">
                  <div><dt>Finish</dt><dd>{finish(result)}</dd></div>
                  <div><dt>Laps</dt><dd>{result.number_of_laps ?? '—'}</dd></div>
                  <div><dt>Points</dt><dd>{result.points ?? '—'}</dd></div>
                </dl>}
          <div className="overdrive-profile-links">
            <Link to={`/race-control?session=${race.slug}&view=telemetry`}>Compare race telemetry <ArrowUpRight size={15} aria-hidden="true" /></Link>
            <Link to={`/race/${race.slug}`}>Explore Grand Prix <ArrowUpRight size={15} aria-hidden="true" /></Link>
            <Link to={`/constructors/${race.slug}?team=${encodeURIComponent(driver.team)}`}>View constructor <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>
        <section aria-labelledby="team-comparison">
          <h2 id="team-comparison">Teammate comparison</h2>
          {teammates.length === 0 ? <p>No teammate is listed for this entry.</p> : <ul className="overdrive-teammates">
            {teammates.map(teammate => {
              const other = classification?.results.find(row => row.driver_number === teammate.number)
              return <li key={teammate.driver_id}>
                <Link to={`/grid/${race.slug}/${encodeURIComponent(teammate.driver_id)}`} viewTransition>
                  <span><b>#{teammate.number}</b> {teammate.name}</span><ArrowUpRight size={18} aria-hidden="true" />
                </Link>
                {result && other && <p>{driver.acronym} {finish(result)} · {finish(other)} {teammate.acronym}</p>}
              </li>
            })}
          </ul>}
        </section>
      </div>
      <p className="overdrive-grid-source">
        {classification && <>Race results from {classification.source}. </>}
        {portrait ? <PortraitCredit photo={portrait} /> : 'Generic helmet illustration.'}
      </p>
    </div>
  </>
}

export function OverdriveGrid({ sessions, failed = false, hideSpoilers = false, constructors = false }: {
  sessions: RaceCatalogEntry[]
  failed?: boolean
  hideSpoilers?: boolean
  constructors?: boolean
}) {
  const { slug, driver: requestedDriver } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const defaultRace = sessions.find(row => row.available) ?? sessions[0]
  const race = slug ? sessions.find(row => row.slug === slug) : defaultRace
  const { drivers, classification } = useWeekend(race?.available ? race.slug : undefined, hideSpoilers)
  const { hash } = useLocation()
  useEffect(() => {
    if (!drivers || hash !== '#portrait-credits') return
    const frame = requestAnimationFrame(() => document.getElementById('portrait-credits')?.scrollIntoView())
    return () => cancelAnimationFrame(frame)
  }, [drivers, hash])
  const [favoriteChoice, setFavoriteChoice] = useState<{ slug: string; id: string | null }>()
  const favorite = race && favoriteChoice?.slug === race.slug ? favoriteChoice.id : race ? readFavorite(race.slug) : null
  const toggleFavorite = (driverId: string) => {
    if (!race) return
    const id = favorite === driverId ? null : driverId
    saveFavorite(race.slug, id)
    setFavoriteChoice({ slug: race.slug, id })
  }
  const selected = drivers?.find(driver => driver.driver_id === requestedDriver)
  const teams = new Map<string, Driver[]>()
  for (const driver of drivers ?? []) {
    const team = driver.team || 'Team unavailable'
    const members = teams.get(team)
    if (members) members.push(driver)
    else teams.set(team, [driver])
  }
  const teamView = params.get('view') === 'teams'
  const requestedTeam = params.get('team')
  const filteredTeam = requestedTeam && teams.has(requestedTeam) ? requestedTeam : null
  const route = constructors ? 'constructors' : 'grid'
  const cards = (rows: Driver[]) => rows.map(driver => <DriverCard key={driver.driver_id} driver={driver} slug={race!.slug}
    result={classification?.results.find(row => row.driver_number === driver.number)}
    favorite={favorite === driver.driver_id} onFavorite={() => toggleFavorite(driver.driver_id)} />)
  const problem = failed ? 'Race catalogue unavailable.' : sessions.length && !race ? 'This Grand Prix is not in the catalogue.'
    : race && !race.available ? 'Drivers are unavailable because this replay pack is missing.'
      : drivers === null ? 'The race roster could not be loaded.' : null
  return <main className="overdrive-grid" data-constructors={constructors}>
    <header className="overdrive-grid-nav">
      <Link className="overdrive-grid-brand" to="/" aria-label="F1LAB home">F1LAB<span>.</span></Link>
      <nav aria-label="Overdrive navigation">
        <Link to="/archive">Grands Prix</Link>
        <Link to={`/grid${race ? `/${race.slug}` : ''}`} aria-current={!constructors ? 'page' : undefined}>Drivers</Link>
        <Link to={`/constructors${race ? `/${race.slug}` : ''}`} aria-current={constructors ? 'page' : undefined}>Constructors</Link>
        <Link to={`/simulator${race ? `/${race.slug}` : ''}`}>Simulator</Link>
        <Link to={`/pitwall${race ? `/${race.slug}` : ''}`}>Pit Wall</Link>
        <Link to={`/ghost${race ? `/${race.slug}` : ''}`}>Ghost Car</Link>
        <Link to="/race-control">Engineer mode <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </nav>
    </header>
    {race && selected && drivers ? <DriverProfile driver={selected} drivers={drivers} race={race} classification={classification}
      hideSpoilers={hideSpoilers} favorite={favorite === selected.driver_id} onFavorite={() => toggleFavorite(selected.driver_id)} />
      : <div className="overdrive-grid-content">
        <section className="overdrive-grid-heading">
          <div>
            <p>Formula 1 · {race?.season ?? 'Historical roster'}</p>
            <h1>{constructors ? <em>Constructors.</em> : <>The <em>Grid.</em></>}</h1>
          </div>
          <div className="overdrive-grid-options">
            {race && <p>{race.title}</p>}
            {!!sessions.length && <label>Grand Prix <ArrowDown size={15} aria-hidden="true" />
              <select aria-label="Grand Prix" value={race?.slug ?? ''} onChange={event => navigate(`/${route}/${event.target.value}${teamView ? '?view=teams' : ''}`, { viewTransition: true })}>
                {!race && <option value="" disabled>Choose a race</option>}
                {sessions.map(row => <option key={row.slug} value={row.slug}>{row.title}{row.available ? '' : ' (unavailable)'}</option>)}
              </select>
            </label>}
            {!constructors && <div className="overdrive-grid-modes" role="group" aria-label="Grid grouping">
              <button type="button" aria-pressed={!teamView} onClick={() => setParams({})}>Drivers</button>
              <button type="button" aria-pressed={teamView} onClick={() => setParams({ view: 'teams' })}>Teams</button>
            </div>}
          </div>
        </section>
        {problem ? <p role="alert">{problem}</p> : !drivers ? <p role="status">Loading the race roster…</p> : drivers.length === 0 ?
          <p>No entries are available for this race.</p> : <>
            {requestedDriver && <p role="status">This driver was not found. Choose an entry from this race.</p>}
            {constructors && filteredTeam && <Link className="overdrive-all-constructors" to={`/constructors/${race!.slug}`} viewTransition>
              <ArrowLeft size={17} aria-hidden="true" /> All constructors
            </Link>}
            {!constructors && !teamView && race && <DriverSpotlight key={race.slug} drivers={drivers} race={race} classification={classification} favorite={favorite} />}
            {constructors ? <div className="overdrive-constructor-grid" data-filtered={Boolean(filteredTeam)}>
              {[...teams].filter(([team]) => !filteredTeam || team === filteredTeam).map(([team, members]) => {
                const scores = members.map(member => classification?.results.find(result => result.driver_number === member.number)?.points)
                const points = scores.every(score => score != null) ? scores.reduce<number>((total, score) => total + (score ?? 0), 0) : null
                return <section className="overdrive-constructor" key={team} style={teamTone(members[0])}>
                  <div className="overdrive-constructor-title">
                    <h2>{team}</h2>
                    {points !== null && <span><b>{points}</b> race points</span>}
                  </div>
                  <ul>{members.map(member => {
                    const portrait = driverPortraits[member.acronym]
                    const result = classification?.results.find(row => row.driver_number === member.number)
                    return <li key={member.driver_id}>
                      <Link to={`/grid/${race!.slug}/${member.driver_id}`}>
                        <img src={portrait?.src ?? helmet} alt="" loading="lazy" decoding="async" />
                        <span><b>#{member.number}</b> {member.name}{result && <small>{finish(result)}{result.points != null ? ` · ${result.points} pts` : ''}</small>}</span>
                        <ArrowUpRight size={17} aria-hidden="true" />
                      </Link>
                    </li>
                  })}</ul>
                </section>
              })}
            </div> : teamView ? <div className="overdrive-team-grid">
              {[...teams].map(([team, members]) => <section className="overdrive-team-row" key={team} style={teamTone(members[0])}>
                <h2>{team}</h2><ul className="overdrive-driver-cards">{cards(members)}</ul>
              </section>)}
            </div> : <ul className="overdrive-driver-cards">{cards(drivers)}</ul>}
            <p className="overdrive-grid-source">{drivers.length} recorded entrants across {teams.size} constructors. Portraits may come from other events.</p>
            <details className="overdrive-portrait-credits" id="portrait-credits" open={hash === '#portrait-credits' || undefined}>
              <summary>Photo credits and licenses</summary>
              <ul>{drivers.flatMap(driver => {
                const photo = driverPortraits[driver.acronym]
                return photo ? [<li key={driver.driver_id}><PortraitCredit photo={photo} /></li>] : []
              })}</ul>
            </details>
          </>}
      </div>}
  </main>
}
