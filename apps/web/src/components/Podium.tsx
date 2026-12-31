import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { tint } from '@/lib/lab'
import { driverPortraits } from '@/lib/overdrive-portraits'
import { properName } from '@/lib/season'

type Entry = { number: number; acronym: string; name: string; team: string; color: string }

/** Steps rise third, second, first. */
export function Podium({ people, label = 'Podium' }: { people: Entry[]; label?: string }) {
  const photos = people.some((person) => driverPortraits[person.acronym])
  return <div><ol className="podium" aria-label={label}>{people.map((person, i) => {
    const photo = driverPortraits[person.acronym]
    return <li key={person.number} data-step={i + 1} style={{ '--team': tint({ team_color: person.color }) } as CSSProperties}>
      <div className="podium-driver">{photo ? <img src={photo.src} alt="" loading="lazy" /> : <b aria-hidden>{person.number}</b>}</div>
      <div className="podium-step"><span>{i + 1}</span><strong>{properName(person.name)}</strong><small>{person.team}</small></div></li>
  })}</ol>{photos && <Link className="podium-credit" to="/grid/monza-2025#portrait-credits">Driver photo credits</Link>}</div>
}
