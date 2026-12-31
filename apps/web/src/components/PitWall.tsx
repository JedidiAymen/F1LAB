import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { RacePage, Tyre } from './RacePage'
import type { RaceCatalogEntry } from './RaceStory'
import { request, tint, title, type Driver } from '@/lib/lab'
import { percent, type Compound } from '@/lib/simulator'

type Option = 'stay' | Compound
type Question = {
  id: string; driver_id: string; lap: number; laps: number; position: number; pit_loss_s: number; compound: Compound; tyre_age: number
  rejoin_position: number; options: Option[]
  around: { driver_id: string; position: number; gap_s: number; compound: Compound; tyre_age: number }[]
}
type Answer = {
  id: string; choice: Option; best: Option; team: Option; team_lap: number; team_compound: Compound; too_close_to_call: boolean
  score: number; team_score: number
  options: { option: Option; stops: { lap: number; compound: Compound }[]; expected_position: number; expected_points: number; podium: number }[]
}

const optionName = (option: Option) => option === 'stay' ? 'Stay out' : `Pit for ${title(option).toLowerCase()}s`
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const surname = (driver?: Driver) => {
  const last = driver?.name.split(' ').at(-1)
  return last ? last[0] + last.slice(1).toLowerCase() : 'your driver'
}

function Verdict({ answer, driver }: { answer: Answer; driver?: Driver }) {
  const best = answer.options.find((row) => row.option === answer.best)!
  const chosen = answer.options.find((row) => row.option === answer.choice)!
  const heading = answer.choice === answer.best ? 'Best call' : answer.too_close_to_call ? 'As good as the best call' : answer.score >= 70 ? 'Close, but not the best call' : 'Costly call'
  return <section className="wall-verdict" aria-live="polite" data-good={answer.score >= 95}>
    <h2>{heading} <b>{answer.score}<small> / 100</small></b></h2>
    <p>{answer.choice === answer.best || answer.too_close_to_call ? `${optionName(answer.choice)} averages P${chosen.expected_position.toFixed(1)}.`
      : `${optionName(answer.choice)} averages P${chosen.expected_position.toFixed(1)}. ${optionName(answer.best)} averages P${best.expected_position.toFixed(1)}.`}</p>
    <p>{answer.team === 'stay' ? `The real team stayed out and stopped ${surname(driver)} on lap ${answer.team_lap} for ${title(answer.team_compound).toLowerCase()}s.`
      : `The real team pitted ${surname(driver)} on this lap for ${title(answer.team_compound).toLowerCase()}s.`} That call scores {answer.team_score}.</p>
    <div className="sim-table"><table>
      <thead><tr><th scope="col">Option</th><th scope="col">Avg finish</th><th scope="col">Avg points</th><th scope="col">Podium</th></tr></thead>
      <tbody>{answer.options.map((row) => <tr key={row.option} data-active={row.option === answer.choice}>
        <th scope="row"><span className="wall-option">{row.option !== 'stay' && <Tyre compound={row.option} />}{optionName(row.option)}
          <small>{[row.option === answer.choice && 'you', row.option === answer.team && 'team', row.option === answer.best && 'best'].filter(Boolean).join(', ')}</small></span></th>
        <td>P{row.expected_position.toFixed(1)}</td><td>{row.expected_points.toFixed(1)}</td><td>{percent(row.podium)}</td></tr>)}</tbody>
    </table></div>
  </section>
}

function Game({ race }: { race: RaceCatalogEntry }) {
  const base = `/api/v1/pitwall/${encodeURIComponent(race.slug)}`
  const [questions, setQuestions] = useState<Question[]>()
  const [roster, setRoster] = useState<Driver[]>([])
  const [answers, setAnswers] = useState<Answer[]>([])
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([request<{ questions: Question[] }>(base, controller.signal),
      request<{ drivers: Driver[] }>(`/api/v1/replay/${encodeURIComponent(race.slug)}/manifest`, controller.signal)])
      .then(([game, manifest]) => { setQuestions(game.questions); setRoster(manifest.drivers) })
      .catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [base, race.slug])
  const drivers = useMemo(() => new Map(roster.map((driver) => [driver.driver_id, driver])), [roster])
  if (!questions) return error ? <p role="alert" className="sim-message">{error}</p> : <p role="status" className="sim-message">Setting up the pit wall…</p>
  if (!questions.length) return <p className="sim-message">No clear pit decisions were found in this race.</p>

  const restart = () => { setAnswers([]); setStep(0) }
  if (step >= questions.length) {
    const mine = Math.round(sum(answers.map((answer) => answer.score)) / answers.length)
    const team = Math.round(sum(answers.map((answer) => answer.team_score)) / answers.length)
    return <section className="wall-final">
      <h2>{mine > team ? 'You beat the pit wall' : mine === team ? 'You matched the pit wall' : 'The pit wall wins'}</h2>
      <dl><div><dt>You</dt><dd>{mine}</dd></div><div><dt>The real teams</dt><dd>{team}</dd></div></dl>
      <ol>{answers.map((answer, index) => <li key={answer.id}><strong>{drivers.get(questions[index].driver_id)?.name}, lap {questions[index].lap}</strong>
        <span>{optionName(answer.choice)}: {answer.score}</span><span>Team: {answer.team_score}</span></li>)}</ol>
      <p>Scores come from simulated races, using only what was known on that lap. Teams had more information, such as tyre data and radio.</p>
      <div className="wall-actions"><button type="button" className="sim-run" onClick={restart}>Play again</button>
        <Link className="sim-quiet" to={`/race/${race.slug}/watch`}>Watch the real race <ArrowUpRight size={15} aria-hidden /></Link></div>
    </section>
  }

  const question = questions[step], driver = drivers.get(question.driver_id)
  const answer = answers[step]
  const choose = (choice: Option) => {
    setBusy(true); setError(undefined)
    request<Answer>(`${base}/${question.id}`, undefined, { choice }).then((next) => setAnswers((list) => [...list.slice(0, step), next]))
      .catch((reason: Error) => setError(reason.message)).finally(() => setBusy(false))
  }
  return <div className="wall">
    <div className="wall-progress"><span>Decision {step + 1} of {questions.length}</span>
      <progress max={questions.length} value={step + (answer ? 1 : 0)} aria-label="Decisions made" />
      {answers.length > 0 && <span>You {sum(answers.map((row) => row.score))}, teams {sum(answers.map((row) => row.team_score))}</span>}</div>
    <div className="wall-board">
      <section className="wall-call" style={{ '--team': tint(driver) } as CSSProperties}>
        <p>Lap {question.lap} of {question.laps}. {driver?.team}</p>
        <h2>{driver?.name}, P{question.position}</h2>
        <p className="wall-tyres"><Tyre compound={question.compound} /> {title(question.compound)} tyres, {question.tyre_age} laps old</p>
        <p>A stop costs about {question.pit_loss_s.toFixed(0)} s. {surname(driver)} would rejoin around P{question.rejoin_position}.</p>
        <h3>What is your call for the end of the next lap?</h3>
        <div className="wall-options">{question.options.map((option) => <button type="button" key={option} aria-label={optionName(option)} disabled={busy || Boolean(answer)} aria-pressed={answer?.choice === option} onClick={() => choose(option)}>
          {option !== 'stay' && <Tyre compound={option} />}{optionName(option)}</button>)}</div>
        {busy && <p role="status">Simulating every option…</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="wall-gaps" aria-label="Cars around you">
        <h2>Around you</h2>
        <ol>{question.around.map((car) => <li key={car.driver_id} data-me={car.driver_id === question.driver_id} style={{ '--team': tint(drivers.get(car.driver_id)) } as CSSProperties}>
          <span>P{car.position}</span><strong>{drivers.get(car.driver_id)?.acronym}</strong><Tyre compound={car.compound} /><small>{car.tyre_age} laps</small>
          <b>{car.driver_id === question.driver_id ? 'You' : `${Math.abs(car.gap_s).toFixed(1)} s ${car.gap_s < 0 ? 'ahead' : 'behind'}`}</b></li>)}</ol>
      </section>
    </div>
    {answer && <><Verdict answer={answer} driver={driver} />
      <button type="button" className="sim-run wall-next" onClick={() => setStep(step + 1)}>{step + 1 < questions.length ? 'Next decision' : 'See the final score'}</button></>}
  </div>
}

export function PitWall({ sessions, failed }: { sessions: RaceCatalogEntry[]; failed: boolean }) {
  return <RacePage title="Beat the pit wall" path="pitwall" sessions={sessions} failed={failed}>{(race) => <Game key={race.slug} race={race} />}</RacePage>
}
