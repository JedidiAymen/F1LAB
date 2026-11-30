import { useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Flag, Play } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { ApexBrand } from '@/components/ApexBrand'
import { apexMotion } from '@/lib/apex-motion'
import { readBookmark } from '@/lib/apex-replay'
import { Link } from 'react-router-dom'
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
type StoryManifest = Parameters<typeof raceMoments>[1] & { geometry: CircuitGeometry; scheduled_laps: number }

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

export function RaceLibrary({ sessions, failed }: { sessions: RaceCatalogEntry[]; failed: boolean }) {
  const featured = sessions.find((race) => race.slug === 'monza-2025' && race.available) ?? sessions.find((race) => race.available)
  const story = useStoryManifest(featured?.slug)
  const bookmark = readBookmark()
  const resume = sessions.find((race) => race.slug === bookmark?.slug && race.available)
  const reduceMotion = useReducedMotion()
  return <main className="fan-paper race-library apex-discovery">
    <header className="paper-header"><ApexBrand /><Link to="/race-control?analysis=research">Analysis <ArrowUpRight size={15} /></Link></header>
    {featured ? <>
      <div className="paper-hero">
        <img className="apex-cover-photo" src="/apex-cover.webp" alt="" fetchPriority="high" />
        <motion.div className="paper-hero-copy" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={apexMotion.entrance}>
          <p className="edition-line"><span /> Grand Prix archive</p>
          <h1>Race<br />Replay</h1>
          <p className="paper-intro">Follow the battles, pit stops and turning points of a Grand Prix, lap by lap.</p>
          <div className="apex-library-actions">
            <Link className="paper-primary" to={`/race/${featured.slug}`}>Explore {featured.display_name} {featured.season} <ArrowUpRight size={19} /></Link>
            {resume && <Link className="apex-resume" to={`/race/${resume.slug}/watch?resume=1`}><Play size={13} /> Resume {resume.display_name}</Link>}
          </div>
        </motion.div>
        <CircuitCover geometry={story?.manifest?.geometry} name={featured.circuit} round={featured.round} laps={story?.manifest?.scheduled_laps} />
      </div>
      <section className="paper-section apex-library-index" aria-labelledby="available-races">
        <h2 id="available-races">Grand Prix archive</h2>
        <div className="apex-race-cards">
          {sessions.map((race) => {
            const content = <><small>{race.season} · Round {race.round}</small><strong>{race.title.replace(`${race.season} `, '')}</strong><span>{race.circuit}</span><span className="apex-availability">{race.available ? 'Race replay available' : 'Replay pack unavailable'}</span></>
            return race.available
              ? <Link to={`/race/${race.slug}`} className="apex-race-card" key={race.slug}>{content}</Link>
              : <article className="apex-race-card" key={race.slug} aria-disabled="true">{content}</article>
          })}
        </div>
      </section>
    </> : <section className="paper-section"><h1>Race library</h1><p role={failed ? 'alert' : 'status'}>{failed ? 'The replay service is unavailable.' : sessions.length ? 'No local replay packs are available.' : 'Finding races…'}</p></section>}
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
      <Link to="/"><ArrowLeft size={17} aria-hidden="true" /> All races</Link>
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
  </main>
}
