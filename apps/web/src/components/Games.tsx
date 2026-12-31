import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Flag, Gauge, Ghost, Timer, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { SiteHeader } from './SiteNav'
import { Podium } from './Podium'
import { Count, Reveal } from './Move'
import { useData } from '@/lib/use-data'
import { tint } from '@/lib/lab'
import { podiumScore, type Report } from '@/lib/season'
import { percent } from '@/lib/simulator'
import './RacePage.css'
import './Season.css'

const games = [
  { to: '/predict', name: 'Beat the model', text: 'See a real grid, pick the podium, and find out if you know more than the forecast.', icon: Trophy },
  { to: '/lights', name: 'Lights out', text: 'Five red lights. React when they go out, and do not jump the start.', icon: Timer },
  { to: '/pitwall', name: 'Pit Wall', text: 'Make the pit-stop calls the teams really faced and get scored on them.', icon: Flag },
  { to: '/ghost', name: 'Ghost Car', text: 'Put any two laps on track together and see where one wins.', icon: Ghost },
  { to: '/simulator', name: 'Simulator', text: 'Change the grid, the tyres or the safety car, then run the race 400 times.', icon: Gauge },
]

export function GameTiles() {
  return <ul className="game-tiles">{games.map((game, i) => <li key={game.to}><Reveal delay={i * .07}><Link to={game.to}><game.icon size={34} aria-hidden /><h3>{game.name}</h3><p>{game.text}</p><ArrowRight size={20} aria-hidden /></Link></Reveal></li>)}</ul>
}

export function PlayHub() {
  return <div className="simulator"><SiteHeader /><main><div className="sim-title season-title"><h1>Games</h1></div><GameTiles /></main></div>
}

function stored<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}
const keep = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* The score lasts for this visit only. */ } }

export function Lights({ on, out }: { on: number; out?: boolean }) {
  return <div className="lights" data-out={out} aria-hidden>{[1, 2, 3, 4, 5].map((n) => <i key={n} data-on={!out && n <= on}><b /><b /></i>)}</div>
}

export function LightsOut() {
  const [phase, setPhase] = useState<'ready' | 'lights' | 'go' | 'done' | 'early'>('ready')
  const [on, setOn] = useState(0)
  const [time, setTime] = useState(0)
  const [best, setBest] = useState<number | null>(() => stored('f1lab-reaction', null))
  const wentOut = useRef(0), timers = useRef<number[]>([])
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = [] }
  useEffect(() => clear, [])
  const act = (at: number) => {
    if (phase === 'lights') { clear(); setPhase('early'); return }
    if (phase === 'go') {
      const taken = Math.max(0, at - wentOut.current)
      setTime(taken); setPhase('done')
      if (best === null || taken < best) { setBest(taken); keep('f1lab-reaction', taken) }
      return
    }
    setOn(0); setPhase('lights')
    const later = (run: () => void, wait: number) => timers.current.push(window.setTimeout(run, wait))
    for (let n = 1; n <= 5; n++) later(() => setOn(n), n * 900)
    // The clock starts on the frame that shows the lights off, not when it was asked for.
    later(() => { setPhase('go'); requestAnimationFrame(() => { wentOut.current = performance.now() }) }, 5 * 900 + 600 + Math.random() * 2400)
  }
  const words = { ready: 'Press when the lights go out', lights: 'Wait for it…', go: 'GO!', done: `${Math.round(time)} ms`, early: 'Jump start!' }[phase]
  return <div className="simulator"><SiteHeader /><main>
    <div className="sim-title season-title"><h1>Lights out</h1>{best !== null && <p className="best">Your best: <strong>{Math.round(best)} ms</strong></p>}</div>
    <button type="button" className="reaction" data-phase={phase} onPointerDown={(event) => act(event.timeStamp)} onKeyDown={(event) => { if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) { event.preventDefault(); act(event.timeStamp) } }}>
      <Lights on={on} out={phase === 'go' || phase === 'done'} />
      <strong key={phase} role="status">{words}</strong>
      <span>{phase === 'ready' ? 'Click, tap or press space to start' : phase === 'done' || phase === 'early' ? 'Press to try again' : ' '}</span>
    </button>
    <p>Your screen and mouse add some delay, so compare with yourself, not with a real driver.</p>
  </main></div>
}

type Runner = { driver_id: string; name: string; team: string; grid: number; finish: number; win: number; podium: number }
type Past = { key: number; year: number; circuit: string; wet: boolean; drivers: Runner[] }
type Tally = { rounds: number; you: number; model: number }

function Round({ race, onDone, onNext }: { race: Past; onDone: (you: number, model: number) => void; onNext: () => void }) {
  const [picks, setPicks] = useState<string[]>([])
  const [locked, setLocked] = useState(false)
  const details = useData<Report>(`/api/v1/results/${race.key}`)?.data
  const grid = [...race.drivers].sort((a, b) => a.grid - b.grid)
  const color = (id: string) => details?.results.find((row) => String(row.number) === id)?.color ?? '8a8a99'
  const name = (id: string) => race.drivers.find((row) => row.driver_id === id)?.name ?? ''
  const podium = [...race.drivers].sort((a, b) => a.finish - b.finish).slice(0, 3).map((row) => row.driver_id)
  const model = [...race.drivers].sort((a, b) => b.podium - a.podium).slice(0, 3).map((row) => row.driver_id)
  const you = podiumScore(picks, podium), rival = podiumScore(model, podium)
  const pick = (id: string) => setPicks((now) => now.includes(id) ? now.filter((entry) => entry !== id) : now.length < 3 ? [...now, id] : now)
  const mark = (id: string, i: number) => podium[i] === id ? 'right' : podium.includes(id) ? 'near' : 'wrong'
  return <>
    <div className="predict-head"><h2>{race.circuit} {race.year}</h2><p>{race.wet ? 'It rained during this race.' : 'A dry race.'}</p></div>
    <div className="predict-board">
      <section aria-label="Your podium"><ol className="predict-steps">{[1, 0, 2].map((i) => <li key={i} data-step={i + 1} style={{ '--team': picks[i] ? tint({ team_color: color(picks[i]) }) : undefined } as CSSProperties} data-mark={locked && picks[i] ? mark(picks[i], i) : undefined}>
          {picks[i] ? <strong key={picks[i]}>{name(picks[i])}</strong> : <em>Pick P{i + 1}</em>}<span>{i + 1}</span></li>)}</ol>
        {!locked && <button type="button" className="sim-run" disabled={picks.length < 3} onClick={() => { setLocked(true); onDone(you, rival) }}>Lock it in</button>}
        {!locked && <p>10 points for the right step, 4 for a podium driver on the wrong one.</p>}</section>
      {!locked ? <section aria-label="Starting grid"><ol className="start-grid">{grid.map((row) => <li key={row.driver_id} style={{ animationDelay: `${row.grid * 30}ms` }}><button type="button" aria-pressed={picks.includes(row.driver_id)} aria-label={`${row.name}, starts P${row.grid}`} disabled={picks.length === 3 && !picks.includes(row.driver_id)} onClick={() => pick(row.driver_id)} style={{ '--team': tint({ team_color: color(row.driver_id) }) } as CSSProperties}><small>{row.grid}</small><strong>{row.name}</strong><span>{row.team}</span></button></li>)}</ol></section>
        : <section aria-label="What happened" className="predict-result">
          {details && <Podium label="Real podium" people={podium.map((id) => details.results.find((row) => String(row.number) === id)!).filter(Boolean)} />}
          <div className="predict-scores" role="status"><p data-win={you >= rival}><span>You</span><b><Count value={you} /></b></p><p data-win={rival >= you}><span>Model</span><b><Count value={rival} /></b></p></div>
          <p>The model picked {model.map((id) => `${name(id)} (${percent(race.drivers.find((row) => row.driver_id === id)!.podium)})`).join(', ')} using only earlier races.</p>
          <div className="wall-actions"><button type="button" className="sim-run" onClick={onNext}>Next race</button><Link className="sim-quiet" to={`/results/${race.key}`}>See the full race</Link></div></section>}
    </div></>
}

export function PredictGame() {
  const report = useData<{ races: Past[] }>('/api/v1/forecast')
  const [seed, setSeed] = useState(() => Math.random())
  const [tally, setTally] = useState<Tally>(() => stored('f1lab-podium', { rounds: 0, you: 0, model: 0 }))
  const races = report?.data?.races ?? [], race = races[Math.floor(seed * races.length)]
  const next = () => setSeed((now) => { let value = now; while (races.length > 1 && Math.floor(value * races.length) === Math.floor(now * races.length)) value = Math.random(); return value })
  return <div className="simulator"><SiteHeader /><main>
    <div className="sim-title season-title"><h1>Beat the model</h1>{tally.rounds > 0 && <p className="best">After {tally.rounds} {tally.rounds === 1 ? 'race' : 'races'}: you <strong>{tally.you}</strong>, model <strong>{tally.model}</strong></p>}</div>
    {race ? <Round key={race.key} race={race} onNext={next} onDone={(you, model) => { const now = { rounds: tally.rounds + 1, you: tally.you + you, model: tally.model + model }; setTally(now); keep('f1lab-podium', now) }} />
      : <p className="sim-message" role={report?.error ? 'alert' : 'status'}>{report?.error ?? 'Loading races…'}</p>}
  </main></div>
}
