import { useEffect, useState } from 'react'
import { SiteHeader } from './SiteNav'
import './RacePage.css'
import { request } from '@/lib/lab'
import { percent } from '@/lib/simulator'

type EventName = 'win' | 'podium' | 'points'
type Score = { brier: number; brier_grid: number; brier_change_ci95: [number, number]; calibration: { predicted: number; happened: number; count: number }[] }
type Summary = Record<EventName, Score> & { races: number; order_mae: number; order_mae_grid: number }
type Row = { driver_id: string; name: string; team: string; grid: number; finish: number; expected: number; win: number; podium: number; points: number }
type Race = { key: number; year: number; circuit: string; wet: boolean; winner_odds: number; drivers: Row[] }
type LiveScore = { brier: number; brier_position: number; change_ci95: [number, number] }
type Learned = { races: number; pass_brier: number; pass_brier_constant: number; wear_range_coverage: number }
type Report = { learned: Learned; live: Record<string, LiveScore | number>; development: Summary; final_test?: Summary; final_keys?: number[]; races: Race[] }
const names: Record<EventName, string> = { win: 'Win', podium: 'Podium', points: 'Top 10' }

const better = (ours: number, base: number) => percent(1 - ours / base)

function Scores({ summary, title, note }: { summary: Summary; title: string; note: string }) {
  return <section><h2>{title}</h2><p>{note}</p>
    <div className="sim-table"><table><thead><tr><th scope="col">Prediction</th><th scope="col">Forecast error</th><th scope="col">Grid-only error</th><th scope="col">Better by</th><th scope="col">Clear difference?</th></tr></thead>
      <tbody>{(Object.keys(names) as EventName[]).map((name) => {
        const row = summary[name], [low, high] = row.brier_change_ci95
        return <tr key={name}><th scope="row">{names[name]}</th><td>{row.brier.toFixed(3)}</td><td>{row.brier_grid.toFixed(3)}</td>
          <td>{((1 - row.brier / row.brier_grid) * 100).toFixed(0)}%</td><td>{high < 0 ? 'Yes' : low > 0 ? 'No, worse' : 'Not yet'}</td></tr>
      })}
      <tr><th scope="row">Finishing place</th><td>{summary.order_mae.toFixed(2)} places</td><td>{summary.order_mae_grid.toFixed(2)} places</td><td>{((1 - summary.order_mae / summary.order_mae_grid) * 100).toFixed(0)}%</td><td></td></tr></tbody></table></div>
  </section>
}

function Calibration({ score }: { score: Score }) {
  const size = 320, pad = 40, at = (value: number) => pad + value * (size - pad - 24), up = (value: number) => size - at(value)
  return <figure className="forecast-calibration"><svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Predicted chance against how often it happened">
    {[0, .5, 1].map((tick) => <g key={tick}><line x1={at(0)} x2={at(1)} y1={up(tick)} y2={up(tick)} className="trace-rule" />
      <text x={pad - 6} y={up(tick) + 4} textAnchor="end">{percent(tick)}</text><text x={at(tick)} y={size - 16} textAnchor="middle">{percent(tick)}</text></g>)}
    <line x1={at(0)} y1={up(0)} x2={at(1)} y2={up(1)} className="trace-mark" />
    {score.calibration.map((bin) => <circle key={bin.predicted} cx={at(bin.predicted)} cy={up(bin.happened)} r="6" fill="#e8433b" stroke="#101016" strokeWidth="2">
      <title>{`Predicted ${percent(bin.predicted)}, happened ${percent(bin.happened)} (${bin.count} drivers)`}</title></circle>)}
    <text x={at(.5)} y={size - 2} textAnchor="middle">Predicted chance</text></svg>
    <figcaption>How often each prediction came true. Dots on the line are perfect.</figcaption></figure>
}

export function ForecastPage() {
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState<string>()
  const [key, setKey] = useState<number>()
  useEffect(() => {
    const controller = new AbortController()
    request<Report>('/api/v1/forecast', controller.signal).then(setReport).catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [])
  const race = report?.races.find((entry) => entry.key === key) ?? report?.races.at(-1)
  const live = report?.live.win_50 as LiveScore
  return <div className="simulator"><SiteHeader /><main>
    <div className="sim-title"><h1>Race forecast</h1>
      {race && <div><label>Race<select aria-label="Race" value={race.key} onChange={(event) => setKey(Number(event.target.value))}>
        {[...report!.races].reverse().map((entry) => <option key={entry.key} value={entry.key}>{entry.circuit} {entry.year}</option>)}</select></label></div>}</div>
    {!race && <p className="sim-message" role={error ? 'alert' : 'status'}>{error ?? 'Loading forecasts…'}</p>}
    {race && report && <div className="forecast">
      <section><h2>{race.circuit} {race.year}</h2>
        <p>Made after qualifying, using only earlier races. The last column shows what really happened.{race.wet && ' This race had rain, which the forecast does not know about.'}</p>
        <div className="sim-table"><table><thead><tr><th scope="col">Driver</th><th scope="col">Grid</th><th scope="col">Win</th><th scope="col">Podium</th><th scope="col">Top 10</th><th scope="col">Avg finish</th><th scope="col">Real finish</th></tr></thead>
          <tbody>{[...race.drivers].sort((a, b) => a.expected - b.expected).map((row) => <tr key={row.driver_id} data-active={row.finish === 1}>
            <th scope="row"><span className="wall-option">{row.name}<small>{row.team}</small></span></th><td>{row.grid}</td>
            {[row.win, row.podium, row.points].map((value, i) => <td key={i} className="sim-odds" style={{ '--odds': value } as React.CSSProperties}>{percent(value)}</td>)}
            <td>{row.expected.toFixed(1)}</td><td>P{row.finish}</td></tr>)}</tbody></table></div></section>
      <div className="forecast-proof">
        {report.final_test && <Scores title="Final test" summary={report.final_test} note={`The last ${report.final_test.races} races, kept aside until every choice was made. Too few to prove much on their own.`} />}
        <Scores title="Track record" summary={report.development} note={`${report.development.races} races, each forecast from the ones before it. Error is the Brier score, where lower is better and 0 is perfect.`} />
        <section><h2>The parts underneath</h2>
          <ul className="forecast-parts">
            <li><strong>Win odds during a race.</strong> At half distance the error is {better(live.brier, live.brier_position)} lower than using the running order alone.</li>
            <li><strong>Overtaking.</strong> Predicting which close cars get past is {better(report.learned.pass_brier, report.learned.pass_brier_constant)} more accurate than one fixed rate.</li>
            <li><strong>Tyre wear.</strong> Real wear fell inside the stated range {percent(report.learned.wear_range_coverage)} of the time. The target is 80%, so the ranges are slightly too narrow.</li>
          </ul></section>
        <section><h2>Can you trust the percentages?</h2><Calibration score={report.development.podium} /></section>
      </div>
    </div>}
  </main></div>
}
