import type { CSSProperties } from 'react'
import { Pause, Play } from 'lucide-react'
import { Count } from './Move'
import { usePlayhead } from '@/lib/playhead'
import { tint } from '@/lib/lab'
import { properName, short, standings, type Season, type System } from '@/lib/season'

const rowHeight = 46

/** The championship played round by round: bars grow and drivers swap places. */
export function TitleRace({ season, by = 'drivers', system = 'real', rows = 10 }: { season: Season; by?: 'drivers' | 'teams'; system?: System; rows?: number }) {
  const { stage, at, playing, seek, toggle } = usePlayhead(season.races.length, 1.5)
  const round = Math.floor(at), race = season.races[round - 1]
  const table = standings(season, round, system, by)
  const top = Math.max(1, table[0]?.points ?? 1)
  // A fixed order in the page keeps every bar the same element while it moves.
  const placed = table.map((row, place) => ({ row, place })).sort((a, b) => a.row.id.localeCompare(b.row.id))
  const who = (id: string) => by === 'teams' ? { name: id, code: id, color: season.drivers.find((d) => d.team === id)?.color } : (() => {
    const driver = season.drivers.find((d) => String(d.number) === id)
    return { name: properName(driver?.name ?? id), code: driver?.acronym ?? id, color: driver?.color }
  })()
  return <div className="title-race" ref={stage}>
    <p className="title-race-round" aria-live={playing ? 'off' : 'polite'}>{race ? <><b key={round}>{short(race.name)}</b> round {round} of {season.races.length}</> : 'Before the first race'}</p>
    <ol style={{ height: Math.min(rows, table.length) * rowHeight }}>{placed.map(({ row, place }) => {
      const { name, code, color } = who(row.id), shown = place < rows
      return <li key={row.id} aria-hidden={!shown} data-lead={place === 0 && row.points > 0} style={{ '--team': tint({ team_color: color ?? '' }), '--share': row.points / top, transform: `translateY(${place * rowHeight}px)`, opacity: shown ? 1 : 0, order: place } as CSSProperties}>
        <span>{place + 1}</span><strong><span className="long">{name}</span><span className="code" aria-hidden>{code}</span></strong><i /><b><Count value={row.points} seconds={.5} /></b></li>
    })}</ol>
    <div className="title-race-bar">
      <button type="button" className="sim-play" onClick={toggle} aria-label={playing ? 'Pause the season' : 'Play the season'}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
      <input type="range" aria-label="Round" min={0} max={season.races.length} step={1} value={round} onChange={(event) => seek(Number(event.target.value))} />
    </div>
  </div>
}
