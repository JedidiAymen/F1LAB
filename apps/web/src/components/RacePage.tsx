import type { CSSProperties, ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SiteHeader } from './SiteNav'
import type { RaceCatalogEntry } from './RaceStory'
import { compoundColors } from '@/lib/liveries'
import { title as compoundTitle } from '@/lib/lab'
import type { Compound } from '@/lib/simulator'
import './RacePage.css'

export function Tyre({ compound }: { compound: Compound }) {
  return <i className="sim-tyre" style={{ '--tyre': compoundColors[compound] } as CSSProperties} title={compoundTitle(compound)}>{compound[0]}</i>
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
    <SiteHeader />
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
