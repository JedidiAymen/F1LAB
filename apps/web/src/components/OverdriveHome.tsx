import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, Gauge, Play, Radio } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { projectCircuit, type CircuitGeometry } from '@/lib/circuit-geometry'
import { readBookmark } from '@/lib/apex-replay'
import { driverPortraits } from '@/lib/overdrive-portraits'
import type { RaceCatalogEntry } from './RaceStory'
import { openingPhoto, racePhotos } from '@/lib/overdrive-race-photos'
import { RacePhotoCredit } from './RacePhotoCredit'
import { GameTiles } from './Games'
import { Count, Reveal } from './Move'
import { Podium } from './Podium'
import { SpoilerGate } from './SeasonPage'
import { useData } from '@/lib/use-data'
import { SiteHeader } from './SiteNav'
import { TitleRace } from './TitleRace'
import { tint } from '@/lib/lab'
import { properName, short, type Report, type Season as SeasonData, type SeasonIndex } from '@/lib/season'
import { useOverdriveOpening } from './useOverdriveOpening'

const art: Record<string, { country: string; line: string; color: string }> = {
  'monza-2025': { country: 'Italy', line: 'The long way down.', color: '#e10600' },
  'monaco-2023': { country: 'Monaco', line: 'Inches from the wall.', color: '#e10600' },
  'brazil-2024': { country: 'Brazil', line: 'On the edge of grip.', color: '#e10600' },
}
const fallbackArt = { country: '', line: 'Race weekend', color: '#e10600' }

type Driver = { driver_id: string; number: number; acronym: string; name: string; team: string; team_color: string }
type Manifest = { geometry: CircuitGeometry; drivers: Driver[]; scheduled_laps: number }
type RaceResult = { driver_number: number; position: number | null; points: number | null }

function useRaceResults(slug?: string) {
  const [results, setResults] = useState<{ slug: string; entries: RaceResult[] }>()
  useEffect(() => {
    if (!slug) return
    const controller = new AbortController()
    fetch(`/api/v1/replay/${encodeURIComponent(slug)}/classification`, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ slug: string; results: RaceResult[] }> : null)
      .then(data => {
        if (!controller.signal.aborted && data?.slug === slug && Array.isArray(data.results)) {
          setResults({ slug, entries: data.results })
        }
      })
      .catch(() => { /* The weekend roster can render without the classification. */ })
    return () => controller.abort()
  }, [slug])
  return slug && results?.slug === slug ? results.entries : []
}

function usePreview(slug?: string) {
  const [previews, setPreviews] = useState<Record<string, Manifest | null>>({})
  const cached = slug ? Object.hasOwn(previews, slug) : false
  useEffect(() => {
    if (!slug || cached) return
    const controller = new AbortController()
    fetch(`/api/v1/replay/${encodeURIComponent(slug)}/manifest`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Preview unavailable')
        return response.json() as Promise<Manifest>
      })
      .then(data => {
        if (!controller.signal.aborted) setPreviews(current => ({ ...current, [slug]: data }))
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreviews(current => ({ ...current, [slug]: null }))
      })
    return () => controller.abort()
  }, [slug, cached])
  return slug ? previews[slug] : undefined
}

function BookmarkTime({ seconds }: { seconds: number }) {
  const time = Math.floor(seconds)
  const parts = [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
  return <span>{parts.map(part => String(part).padStart(2, '0')).join(':')}</span>
}

/** Five lights come on, then go out as the page gets moving. */
function StartLights() {
  return <div className="od-lights" aria-hidden>{[0, 1, 2, 3, 4].map((n) => <i key={n} style={{ '--n': n } as CSSProperties} />)}</div>
}

/** Latest race, title fight and games: the part of the home page made of results. */
function Season({ hidden, onShow }: { hidden: boolean; onShow: () => void }) {
  const index = useData<SeasonIndex>(hidden ? undefined : '/api/v1/seasons')?.data
  const newest = index?.[0], last = newest?.races.at(-1)
  const report = useData<Report>(last ? `/api/v1/results/${last.key}` : undefined)?.data
  const season = useData<SeasonData>(newest ? `/api/v1/seasons/${newest.year}` : undefined)?.data
  const finished = report?.results.filter((row) => row.status === 'finished') ?? []
  return <>
    {hidden && <section className="od-results"><SpoilerGate onShow={onShow} /></section>}
    {report && finished.length > 2 && <>
      <div className="od-ticker" role="region" aria-label={`${report.name} ${report.year} result`}><div>{[0, 1].map((copy) => <ol key={copy} aria-hidden={copy === 1 || undefined}>
        <li><b>{short(report.name)} {report.year}</b></li>{finished.map((row) => <li key={row.number} style={{ '--team': tint({ team_color: row.color }) } as CSSProperties}><span>{row.position}</span><strong>{row.acronym}</strong>{row.points > 0 && <small>+{row.points}</small>}</li>)}</ol>)}</div></div>
      <section className="od-results" aria-labelledby="od-latest">
        <div className="od-section-head"><h2 id="od-latest">LATEST RACE</h2><Link to={`/results/${report.key}`}>Full report <ArrowUpRight aria-hidden size={17} /></Link></div>
        <div className="od-latest"><Podium people={finished.slice(0, 3)} />
          <Reveal className="od-latest-copy" from="left"><p>{report.circuit}, {report.country}</p><h3>{properName(finished[0].name)} wins the {report.name}</h3>
            <dl><div><dt>Lead changes</dt><dd><Count value={report.facts.lead_changes} /></dd></div><div><dt>Laps</dt><dd><Count value={report.laps} /></dd></div>
              {finished[0].rating !== null && <div><dt>Winner&apos;s rating</dt><dd><Count value={finished[0].rating} digits={1} /></dd></div>}</dl>
            <Link className="od-action" to={`/results/${report.key}`}>Watch it unfold <ArrowRight size={18} aria-hidden /></Link></Reveal></div>
      </section></>}
    {season && <section className="od-results" aria-labelledby="od-title-fight">
      <div className="od-section-head"><h2 id="od-title-fight">{season.year} TITLE FIGHT</h2><Link to={`/season/${season.year}`}>Full season <ArrowUpRight aria-hidden size={17} /></Link></div>
      <TitleRace season={season} rows={8} /></section>}
    <section className="od-results" aria-labelledby="od-games"><div className="od-section-head"><h2 id="od-games">YOUR TURN</h2></div><GameTiles /></section>
  </>
}

export function OverdriveHome({ sessions, failed, hideSpoilers, onShow }: { sessions: RaceCatalogEntry[]; failed: boolean; hideSpoilers: boolean; onShow: () => void }) {
  const scope = useRef<HTMLDivElement>(null)
  useOverdriveOpening(scope)
  const reduced = useReducedMotion()
  const [selection, setSelection] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const races = [...sessions].sort((a, b) => b.season - a.season || a.round - b.round)
  const feature = races.find(race => race.slug === 'monza-2025' && race.available) ?? races.find(race => race.available)
  const selected = races.find(race => race.slug === selection) ?? feature ?? races[0]
  const preview = races.find(race => race.slug === hovered) ?? selected
  const design = preview ? art[preview.slug] ?? fallbackArt : fallbackArt
  const previewPhoto = preview ? racePhotos[preview.slug] : undefined
  const manifest = usePreview(preview?.available ? preview.slug : undefined)
  const projection = manifest ? projectCircuit(manifest.geometry, 240, 135) : null
  const roster = manifest?.drivers.slice(0, 6)
  const results = useRaceResults(!hideSpoilers && preview?.available ? preview.slug : undefined)
  const bookmark = readBookmark()
  const resume = races.find(race => race.slug === bookmark?.slug && race.available)

  return <div ref={scope} className="overdrive-home">
    <SiteHeader />
    <main>
      <section className="od-opening" aria-labelledby="od-title">
        <div className="od-opening-image"><img src={openingPhoto.image} alt={openingPhoto.caption} fetchPriority="high" /></div>
        <div className="od-hero-stripe" aria-hidden="true" />
        <StartLights />
        <div className="od-opening-copy">
          <p className="od-kicker">F1LAB / Race replay</p>
          <h1 id="od-title"><span className="od-title-line"><b>OUT IN</b></span>{' '}<span className="od-title-line"><b>FRONT<span>.</span></b></span></h1>
          <p className="od-intro">Relive the Grand Prix through the field, the drivers and the battles that shaped it.</p>
          {feature && <div className="od-hero-actions"><Link className="od-action" to={`/race/${feature.slug}`} viewTransition>Explore {feature.display_name} {feature.season} <ArrowUpRight aria-hidden size={19} /></Link>
            <Link className="od-hero-radio" to={`/race/${feature.slug}/watch?radio=1`}><Radio size={18} aria-hidden /> Team radio</Link>
            <Link className="od-hero-radio" to={`/simulator/${feature.slug}`}><Gauge size={18} aria-hidden /> Simulate a race</Link>
          </div>}
        </div>
        <RacePhotoCredit className="od-image-credit" photo={openingPhoto} />
        <a className="od-down" href="#grand-prix" aria-label="Discover race weekends"><ArrowDown size={20} aria-hidden /></a>
      </section>
      {resume && bookmark && <aside className="od-resume" aria-label="Continue watching">
        <span>Continue watching</span><strong>{resume.title}</strong><BookmarkTime seconds={bookmark.seconds} />
        <Link to={`/race/${resume.slug}/watch?resume=1`} aria-label={`Resume ${resume.display_name}`}>Resume <Play size={14} fill="currentColor" aria-hidden /></Link>
      </aside>}
      <Season hidden={hideSpoilers} onShow={onShow} />
      <section className="od-discover" id="grand-prix" aria-labelledby="od-discover-title">
        <div className="od-section-head">
          <h2 id="od-discover-title">GRAND PRIX</h2>
          <Link to="/archive">Full archive <ArrowUpRight aria-hidden size={17} /></Link>
        </div>
        {failed && <p role="alert">The race catalogue is unavailable.</p>}
        {!failed && !preview && <p role="status">Loading race weekends…</p>}
        {preview && <div className="od-race-picker" style={{ '--race-accent': design.color } as CSSProperties}>
          <div className="od-race-list" aria-label="Race weekends">
            <LayoutGroup id="weekend-selector">{races.map(race => <button type="button" key={race.slug} aria-pressed={selected?.slug === race.slug}
              onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(race.slug) }}
              onPointerLeave={() => setHovered(null)}
              onClick={() => { setHovered(null); setSelection(race.slug) }}>
              {preview.slug === race.slug && <motion.i layoutId="weekend-selection" className="od-race-selection" aria-hidden
                transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 31 }} />}
              <span>{race.season}</span><strong>{race.display_name}</strong><small>{art[race.slug]?.country ?? race.circuit}</small><ArrowRight size={17} aria-hidden />
            </button>)}</LayoutGroup>
          </div>
          <article className="od-race-preview" aria-label={preview.title}>
            <AnimatePresence initial={false}>
              {previewPhoto && <motion.img key={previewPhoto.image} src={previewPhoto.image} alt="" loading="lazy"
                style={{ objectPosition: previewPhoto.position }}
                initial={reduced ? false : { x: '10%', scale: 1.11, opacity: .36 }}
                animate={{ x: 0, scale: 1, opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { x: '-6%', scale: 1.04, opacity: 0 }}
                transition={{ duration: reduced ? 0 : .5, ease: [.22, 1, .36, 1] }} />}
            </AnimatePresence>
            {projection && <svg key={`outline-${preview.slug}`} viewBox="0 0 240 135" role="img" aria-label={`${preview.display_name} circuit outline`}><path pathLength="1" d={projection.path} /></svg>}
            <motion.div key={preview.slug} className="od-race-copy"
              initial={reduced ? false : { y: 20, opacity: .45 }} animate={{ y: 0, opacity: 1 }}
              transition={{ duration: reduced ? 0 : .43, ease: [.22, 1, .36, 1] }}>
              <p>{preview.title} · Round {preview.round}{manifest ? ` · ${manifest.scheduled_laps} scheduled laps` : ''}</p>
              <h3>{design.line}</h3>
              <span>{preview.available ? 'Replay available' : 'Replay pack unavailable'}</span>
              {preview.available && <div className="od-race-actions">
                <Link className="od-action" to={`/race/${preview.slug}/watch`} aria-label={`Watch ${preview.title}`}>Watch replay <Play size={15} fill="currentColor" aria-hidden /></Link>
                <Link to={`/race/${preview.slug}`}>Race story <ArrowUpRight size={14} aria-hidden /></Link>
              </div>}
            </motion.div>
            {previewPhoto && <RacePhotoCredit className="od-picker-credit" photo={previewPhoto} />}
          </article>
        </div>}
      </section>
      {preview?.available && <section className="od-grid-teaser" aria-labelledby="od-grid-title">
        <div className="od-section-head"><div><p>{preview.title}</p><h2 id="od-grid-title">MEET THE GRID</h2></div><Link to={`/grid/${preview.slug}`} viewTransition>All drivers <ArrowUpRight size={17} aria-hidden /></Link></div>
        {roster && <ul>{roster.map((driver, index) => {
          const result = results.find(entry => entry.driver_number === driver.number)
          const photo = driverPortraits[driver.acronym]
          return <motion.li key={driver.driver_id} initial={reduced ? false : { y: 32, opacity: .45 }}
            whileInView={{ y: 0, opacity: 1 }} viewport={{ once: true, amount: .22 }}
            transition={{ duration: reduced ? 0 : .48, delay: reduced ? 0 : index * .065, ease: [.22, 1, .36, 1] }}
            style={{ '--driver-tint': /^[0-9a-f]{6}$/i.test(driver.team_color) ? `#${driver.team_color}` : '#bec4bc' } as CSSProperties}>
            <Link to={`/grid/${preview.slug}/${driver.driver_id}`} viewTransition>
              <b aria-hidden>{driver.number}</b>
              {photo && <img src={photo.src} alt="" loading="lazy" decoding="async" />}
              <span>{driver.name}<small>{driver.team}</small>
                {result?.position != null && <small className="od-roster-stat">P{result.position}{result.points != null ? ` · ${result.points} pts` : ''}</small>}
              </span>
            </Link>
          </motion.li>
        })}</ul>}
        {roster && <Link className="od-credit-link" to={`/grid/${preview.slug}#portrait-credits`}>Driver photo credits</Link>}
      </section>}
    </main>
    <footer className="od-footer"><Link to="/" className="overdrive-wordmark">F1<span>LAB</span></Link><Link to="/race-control">Open Engineer mode <ArrowUpRight size={17} aria-hidden /></Link></footer>
  </div>
}
