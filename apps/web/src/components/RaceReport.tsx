import { memo, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { SiteHeader } from './SiteNav'
import { Count, Reveal } from './Move'
import { Podium } from './Podium'
import { SpoilerGate } from './SeasonPage'
import { usePlayhead } from '@/lib/playhead'
import { useData } from '@/lib/use-data'
import { lapTime } from '@/lib/duel'
import { tint } from '@/lib/lab'
import { compoundColors } from '@/lib/liveries'
import { placeAt, properName, short, type Report, type ReportRow, type SeasonIndex } from '@/lib/season'
import type { Compound } from '@/lib/simulator'
import './RacePage.css'
import './Season.css'

const width = 1000, left = 62, right = 66, top = 14, step = 27
const tyreColor = (name: string) => compoundColors[name as Compound] ?? '#8a8a99'
const team = (row: { color: string }) => tint({ team_color: row.color })

const Lines = memo(function Lines({ report, rows, dashed, focus }: { report: Report; rows: ReportRow[]; dashed: Set<number>; focus: number | null }) {
  const x = (lap: number) => left + lap / report.laps * (width - left - right), y = (place: number) => top + (place - .5) * step
  return <>{rows.map((row) => {
    const places = report.order[row.number] ?? []
    const points = [[0, row.grid ?? places[0]], ...places.map((place, i) => [i + 1, place])].filter((point): point is [number, number] => point[1] != null)
    return <polyline key={row.number} points={points.map(([lap, place]) => `${x(lap).toFixed(1)},${y(place)}`).join(' ')} fill="none" stroke={team(row)}
      strokeWidth={focus === row.number ? 5 : 2.5} strokeLinejoin="round" strokeDasharray={dashed.has(row.number) ? '7 4' : undefined} opacity={focus !== null && focus !== row.number ? .16 : 1} />
  })}</>
})

/** Lap chart and tyre bars on one playhead. */
function RacePlayer({ report }: { report: Report }) {
  const { stage, at, playing, seek, toggle } = usePlayhead(report.laps, report.laps / 28)
  const [focus, setFocus] = useState<number | null>(null)
  const rows = report.results.filter((row) => report.order[row.number]?.some((place) => place !== null))
  const seen = new Set<string>(), dashed = new Set<number>()
  for (const row of rows) { if (seen.has(row.team)) dashed.add(row.number); seen.add(row.team) }
  const count = Math.max(...rows.map((row) => row.grid ?? 0), rows.length)
  const height = top * 2 + count * step + 22
  const x = (lap: number) => left + lap / report.laps * (width - left - right), y = (place: number) => top + (place - .5) * step
  const lap = Math.floor(at), picked = rows.find((row) => row.number === focus)
  const gap = picked ? report.gap[picked.number]?.[lap - 1] : null, place = picked ? report.order[picked.number]?.[lap - 1] : null
  return <div className="race-player" ref={stage}>
    <div className="race-player-bar">
      <button type="button" className="sim-play" onClick={toggle} aria-label={playing ? 'Pause the race' : 'Play the race'}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
      <output>Lap <b>{lap}</b> / {report.laps}</output>
      <input type="range" aria-label="Lap" min={0} max={report.laps} step={1} value={lap} onChange={(event) => seek(Number(event.target.value))} />
      <label>Follow<select aria-label="Follow a driver" value={focus ?? ''} onChange={(event) => setFocus(event.target.value ? Number(event.target.value) : null)}>
        <option value="">Everyone</option>{rows.map((row) => <option key={row.number} value={row.number}>{properName(row.name)}</option>)}</select></label>
    </div>
    <p className="race-player-note" role="status">{picked ? place ? `${properName(picked.name)} is P${place}${gap ? `, ${gap.toFixed(1)} s behind the leader` : place === 1 ? ', leading' : ''}` : lap === 0 ? `${properName(picked.name)} starts P${picked.grid ?? '—'}` : `${properName(picked.name)} did not complete this lap` : 'Pick a driver to follow their race. Dashed lines are the second car of a team.'}</p>
    <div className="lap-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Position of every car after each lap">
      <defs><clipPath id="so-far"><rect x="0" y="0" width={x(at)} height={height} /></clipPath></defs>
      {Array.from({ length: count }, (_, i) => <g key={i}><line x1={left} x2={width - right} y1={y(i + 1)} y2={y(i + 1)} className="trace-rule" /><text x={left - 34} y={y(i + 1) + 5} textAnchor="end">{i + 1}</text></g>)}
      {Array.from({ length: Math.floor(report.laps / 10) }, (_, i) => (i + 1) * 10).map((mark) => <text key={mark} x={x(mark)} y={height - 6} textAnchor="middle">{mark}</text>)}
      <g clipPath="url(#so-far)"><Lines report={report} rows={rows} dashed={dashed} focus={focus} /></g>
      {rows.map((row) => {
        const places = report.order[row.number], now = placeAt(places, row.grid, at)
        const last = places.findLastIndex((value) => value !== null) + 1
        // A car that has stopped keeps its label where its race ended.
        const spot = now ?? (at > last ? places[last - 1] : null)
        if (spot === null) return null
        return <g key={row.number} className="lap-car" data-out={now === null && last < report.laps - 4} opacity={focus !== null && focus !== row.number ? .3 : undefined}
          transform={`translate(${x(now === null ? last : at).toFixed(1)} ${y(spot).toFixed(1)})`} onClick={() => setFocus(focus === row.number ? null : row.number)}>
          <title>{properName(row.name)}</title><rect x="2" y="-11" width="48" height="22" rx="4" fill="#101016" stroke={team(row)} strokeWidth="2" /><rect x="2" y="-11" width="7" height="22" rx="3" fill={team(row)} /><text x="30" y="5" textAnchor="middle">{row.acronym}</text></g>
      })}
    </svg></div>
    <h2>Tyres</h2>
    <ul className="tyre-key">{[...new Set(rows.flatMap((row) => (report.stints[row.number] ?? []).map((stint) => stint.compound)))].map((name) => <li key={name}><i style={{ background: tyreColor(name) }} />{name[0] + name.slice(1).toLowerCase()}</li>)}</ul>
    <ol className="tyre-bars">{rows.map((row) => <li key={row.number} data-focus={focus === row.number}><strong>{row.acronym}</strong><span style={{ clipPath: `inset(0 ${(1 - at / report.laps) * 100}% 0 0)` }}>
      {(report.stints[row.number] ?? []).map((stint) => <i key={stint.from} style={{ left: `${(stint.from - 1) / report.laps * 100}%`, width: `${(stint.to - stint.from + 1) / report.laps * 100}%`, background: tyreColor(stint.compound) }}
        title={`${stint.compound.toLowerCase()}, laps ${stint.from} to ${stint.to}${stint.age ? `, ${stint.age} laps old at the start` : ''}`}><b>{stint.to - stint.from >= report.laps * .08 ? stint.to - stint.from + 1 : ''}</b></i>)}</span></li>)}</ol>
    <p>Numbers are laps on each set.</p>
  </div>
}

function Ratings({ report }: { report: Report }) {
  const rated = report.results.filter((row) => row.rating !== null).sort((a, b) => b.rating! - a.rating!)
  const [open, setOpen] = useState<number | null>(null)
  if (!rated.length) return null
  const names = Object.keys(report.rating_parts)
  return <section aria-labelledby="ratings"><h2 id="ratings">Driver ratings</h2>
    <p>F1LAB&apos;s own score out of 10, worked out from this race only. Everyone starts at 6. Select a driver to see why.</p>
    <ul className="ratings">{rated.map((row, i) => <li key={row.number}><Reveal delay={Math.min(i, 9) * .04}>
      <button type="button" aria-expanded={open === row.number} onClick={() => setOpen(open === row.number ? null : row.number)} style={{ '--team': team(row), '--score': row.rating! / 10 } as CSSProperties}>
        <b><Count value={row.rating!} digits={1} /></b><span><strong>{properName(row.name)}</strong><small>{row.status === 'finished' ? row.grid === row.position ? `Started and finished P${row.position}` : `P${row.position}${row.grid ? ` from P${row.grid}` : ''}` : 'Retired, rated on pace only'}</small></span><i /></button>
      {open === row.number && <dl>{names.map((name) => <div key={name}><dt>{name[0].toUpperCase() + name.slice(1)}</dt><dd>{(row.parts[name] ?? 0) > 0 ? '+' : ''}{(row.parts[name] ?? 0).toFixed(2)}</dd></div>)}</dl>}</Reveal></li>)}</ul>
    <details className="rating-help"><summary>How the score works</summary><ul>{names.map((name) => <li key={name}><strong>{name[0].toUpperCase() + name.slice(1)}:</strong> {report.rating_parts[name]}</li>)}</ul></details>
  </section>
}

export function RaceReport({ hideSpoilers, onShow }: { hideSpoilers: boolean; onShow: () => void }) {
  const { key } = useParams()
  const loaded = useData<Report>(`/api/v1/results/${key}`), index = useData<SeasonIndex>('/api/v1/seasons')
  const report = loaded?.data
  const races = index?.data?.find((entry) => entry.year === report?.year)?.races ?? []
  const at = races.findIndex((race) => race.key === report?.key), before = races[at - 1], after = at >= 0 ? races[at + 1] : undefined
  const person = (number: number | null) => { const row = report?.results.find((entry) => entry.number === number); return row ? properName(row.name) : '—' }
  const fast = report?.results.find((row) => row.number === report.facts.fastest_lap), climber = report?.results.find((row) => row.number === report.facts.climber)
  const stops = [report?.facts.safety_car && `${report.facts.safety_car} safety car`, report?.facts.virtual_safety_car && `${report.facts.virtual_safety_car} virtual`, report?.facts.red_flag && `${report.facts.red_flag} red flag`].filter(Boolean)
  return <div className="simulator"><SiteHeader /><main>
    {!report ? <p className="sim-message" role={loaded?.error ? 'alert' : 'status'}>{loaded?.error ?? 'Loading the race…'}</p> : <>
      <div className="sim-title season-title"><div className="report-name"><p><Link to={`/season/${report.year}`}>{report.year} season</Link> {report.circuit}, {report.country}</p><h1 key={report.key}>{short(report.name)}</h1></div>
        <nav aria-label="Other races">{before && <Link to={`/results/${before.key}`}><ArrowLeft size={16} aria-hidden /> {short(before.name)}</Link>}{after && <Link to={`/results/${after.key}`}>{short(after.name)} <ArrowRight size={16} aria-hidden /></Link>}
          {report.replay && <Link className="sim-run report-replay" to={`/race/${report.replay}/watch`}><Play size={15} fill="currentColor" aria-hidden /> Watch in 3D</Link>}</nav></div>
      {hideSpoilers ? <SpoilerGate onShow={onShow} /> : <div className="report" key={report.key}>
        <div className="report-top"><Podium people={report.results.filter((row) => row.status === 'finished').slice(0, 3)} />
          <dl className="report-facts">
            <div><dt>Lead changes at the line</dt><dd><Count value={report.facts.lead_changes} /></dd></div>
            <div><dt>Most laps led</dt><dd>{report.facts.laps_led[0] ? <>{person(report.facts.laps_led[0][0])}<small>{report.facts.laps_led[0][1]} of {report.laps}</small></> : '—'}</dd></div>
            <div><dt>Fastest lap</dt><dd>{fast ? <>{properName(fast.name)}<small>{lapTime(fast.best_lap!)} on lap {fast.best_lap_number}</small></> : '—'}</dd></div>
            <div><dt>Biggest climb</dt><dd>{climber && climber.grid! > climber.position ? <>{properName(climber.name)}<small>P{climber.grid} to P{climber.position}</small></> : '—'}</dd></div>
            <div><dt>Interruptions</dt><dd>{stops.length ? stops.join(', ') : 'None'}</dd></div></dl></div>
        <section aria-labelledby="race-player"><h2 id="race-player">The race, lap by lap</h2><RacePlayer report={report} /></section>
        <Ratings report={report} />
        <section aria-labelledby="full-result"><h2 id="full-result">Full result</h2>
          <div className="sim-table"><table><thead><tr><th scope="col">Driver</th><th scope="col">Grid</th><th scope="col">Stops</th><th scope="col">Best lap</th><th scope="col">Pace vs field</th><th scope="col">Points</th></tr></thead>
            <tbody>{report.results.map((row) => <tr key={row.number}><th scope="row"><span className="wall-option season-name" style={{ '--team': team(row) } as CSSProperties}><small>{row.status === 'finished' ? row.position : row.status.toUpperCase()}</small>{properName(row.name)}</span></th>
              <td>{row.grid ?? '—'}</td><td>{row.stops}</td><td>{row.best_lap ? lapTime(row.best_lap) : '—'}</td><td>{row.pace_pct === null ? '—' : `${row.pace_pct > 0 ? '+' : ''}${row.pace_pct.toFixed(2)}%`}</td><td>{row.points}</td></tr>)}</tbody></table></div>
          <p>Data from OpenF1. Order is taken at the timing line, and grid places are the qualifying grid it publishes. Negative pace is faster than the field.</p></section>
      </div>}
    </>}
  </main></div>
}
