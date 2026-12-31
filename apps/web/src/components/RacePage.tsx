import type { CSSProperties, ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { RaceCatalogEntry } from './RaceStory'
import { compoundColors } from '@/lib/liveries'
import { title as compoundTitle } from '@/lib/lab'
import type { Compound } from '@/lib/simulator'
import './RacePage.css'

export function Tyre({ compound }: { compound: Compound }) {
  return <i className="sim-tyre" style={{ '--tyre': compoundColors[compound] } as CSSProperties} title={compoundTitle(compound)}>{compound[0]}</i>
}

const pages = [['simulator', 'Simulator'], ['pitwall', 'Pit Wall'], ['ghost', 'Ghost Car']] as const

export function LabHeader({ current, slug }: { current: string; slug?: string }) {
  return <header className="sim-header">
    <Link className="overdrive-wordmark" to="/" aria-label="F1LAB home">F1<span>LAB</span></Link>
    <nav aria-label="Explore F1LAB">
      <Link to="/archive">Archive</Link><Link to="/grid">Drivers</Link>
      {pages.map(([path, name]) => <Link key={path} to={`/${path}${slug ? `/${slug}` : ''}`} aria-current={current === path ? 'page' : undefined}>{name}</Link>)}
      <Link to="/forecast" aria-current={current === 'forecast' ? 'page' : undefined}>Forecast</Link>
      <Link to="/race-control">Race Control</Link>
    </nav>
  </header>
}

/** Shell for tools that work on one race. */
export function RacePage({ title, path, sessions, failed, children }: {
  title: string; path: string; sessions: RaceCatalogEntry[]; failed: boolean; children: (race: RaceCatalogEntry) => ReactNode
}) {
  const { slug } = useParams()
  const navigate = useNavigate()
  const races = sessions.filter((race) => race.available)
  const race = races.find((entry) => entry.slug === (slug ?? 'monza-2025')) ?? (slug ? undefined : races[0])
  return <div className="simulator">
    <LabHeader current={path} slug={race?.slug} />
    <main>
      <div className="sim-title">
        <h1>{title}</h1>
        {race && <div>
          <label>Race<select aria-label="Race" value={race.slug} onChange={(event) => navigate(`/${path}/${event.target.value}`)}>
            {races.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.title}</option>)}
          </select></label>
          <Link to={`/race/${race.slug}/watch`}>Real race replay <ArrowUpRight size={15} aria-hidden /></Link>
        </div>}
      </div>
      {race ? children(race)
        : <p className="sim-message" role={failed || sessions.length ? 'alert' : 'status'}>{failed || sessions.length ? 'This race is unavailable.' : 'Loading races…'}</p>}
    </main>
  </div>
}
