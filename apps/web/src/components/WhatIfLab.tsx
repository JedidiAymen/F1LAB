import { useEffect, useRef, useState } from 'react'
import './WhatIfLab.css'
import '../ApexAnalysis.css'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface BranchLap {
  lap: number
  compound: string
  stint_lap: number
  lap_time_s: number
  cumulative_race_time_s: number
  pitted_this_lap: boolean
  pit_loss_s: number
  estimation: 'historical' | 'estimated' | 'simulated'
  is_fork_lap: boolean
}

interface BranchResult {
  session_slug: string
  driver_number: number
  fork_lap: number
  actual_strategy_label: string
  counterfactual_strategy_label: string
  actual_total_race_time_s: number
  counterfactual_total_race_time_s: number
  delta_counterfactual_vs_actual_s: number
  counterfactual_is_faster: boolean
  actual_laps: BranchLap[]
  counterfactual_laps: BranchLap[]
  simulation_limits: string[]
}

interface StrategyInfo {
  scheduled_laps: number
  available_compounds: { compound: string }[]
}

interface PitStopEntry {
  lap: number
  compound: string
}

interface StrategyDef {
  start_compound: string
  pit_stops: PitStopEntry[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtTime(s: number): string {
  const m = Math.floor(s / 60)
  const sec = (s % 60).toFixed(3)
  return `${m}:${sec.padStart(6, '0')}`
}

// ---------------------------------------------------------------------------
// Lap timeline chart (SVG bar chart)
// ---------------------------------------------------------------------------

function LapTimeline({ actual, counterfactual, forkLap, selectedLap }: {
  actual: BranchLap[]
  counterfactual: BranchLap[]
  forkLap: number
  selectedLap: number
}) {
  if (!actual.length) return null
  const maxTime = Math.max(...actual.map(l => l.lap_time_s), ...counterfactual.map(l => l.lap_time_s))
  const minTime = Math.min(...actual.map(l => l.lap_time_s), ...counterfactual.map(l => l.lap_time_s))
  const range = maxTime - minTime || 1
  const W = 800
  const H = 120
  const barW = Math.max(2, (W - 20) / actual.length - 1)

  return (
    <div className="whatif-timeline">
      <h4 className="whatif-section-title">Lap-time comparison</h4>
      <div className="whatif-plot" role="region" aria-label="Scrollable lap-time chart" tabIndex={0}>
      <svg viewBox={`0 0 ${W} ${H}`} className="whatif-svg" role="img" aria-label="Lap time comparison chart">
        {actual.map((lap, i) => {
          const x = 10 + i * (barW + 1)
          const hA = ((lap.lap_time_s - minTime) / range) * (H - 20) + 4
          const cfLap = counterfactual[i]
          const hCF = cfLap ? ((cfLap.lap_time_s - minTime) / range) * (H - 20) + 4 : 0
          const prefixEstimate = lap.estimation === 'estimated'
          return (
            <g key={lap.lap}>
              {lap.lap === selectedLap && <rect x={x - 1} y={0} width={barW + 2} height={H} fill="var(--apex-text)" opacity=".22" />}
              {/* Actual bar */}
              <rect
                x={x}
                y={H - hA}
                width={barW * 0.48}
                height={hA}
                fill={prefixEstimate ? '#e8bd72' : lap.estimation === 'historical' ? '#a7b4be' : '#669eb3'}
                opacity={0.85}
              />
              {/* Counterfactual bar */}
              {cfLap && (
                <rect
                  x={x + barW * 0.52}
                  y={H - hCF}
                  width={barW * 0.48}
                  height={hCF}
                  fill={prefixEstimate ? '#e8bd72' : cfLap.estimation === 'historical' ? '#a7b4be' : '#88dde5'}
                  opacity={0.85}
                />
              )}
              {/* Fork marker */}
              {lap.is_fork_lap && (
                <line
                  x1={x + barW / 2} y1={0}
                  x2={x + barW / 2} y2={H}
                  stroke="#fff" strokeWidth={1} strokeDasharray="3,2" opacity={0.5}
                />
              )}
            </g>
          )
        })}
      </svg>
      </div>
      <div className="whatif-timeline-legend">
        <span><span className="whatif-legend-swatch" style={{ background: '#a7b4be' }} /> Recorded prefix</span>
        {actual.some((lap) => lap.estimation === 'estimated') && <span><span className="whatif-legend-swatch" style={{ background: '#e8bd72' }} /> Estimated prefix</span>}
        <span><span className="whatif-legend-swatch" style={{ background: '#669eb3' }} /> Baseline simulation</span>
        <span><span className="whatif-legend-swatch" style={{ background: '#88dde5' }} /> Alternate simulation</span>
        <span style={{ color: '#aaa' }}>| Fork at lap {forkLap}</span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Delta chart (cumulative time gap)
// ---------------------------------------------------------------------------

function DeltaChart({ actual, counterfactual, selectedLap }: {
  actual: BranchLap[]
  counterfactual: BranchLap[]
  selectedLap: number
}) {
  if (!actual.length || !counterfactual.length) return null
  const deltas = actual.map((l, i) => {
    const cf = counterfactual[i]
    return cf ? cf.cumulative_race_time_s - l.cumulative_race_time_s : 0
  })
  const maxAbs = Math.max(...deltas.map(Math.abs), 1)
  const W = 800
  const H = 80
  const barW = Math.max(2, (W - 20) / deltas.length - 1)
  const midY = H / 2

  return (
    <div className="whatif-delta">
      <h4 className="whatif-section-title">Cumulative gap: alternate − baseline (s)</h4>
      <div className="whatif-plot" role="region" aria-label="Scrollable cumulative gap chart" tabIndex={0}>
      <svg viewBox={`0 0 ${W} ${H}`} className="whatif-svg" role="img" aria-label="Cumulative gap chart">
        <line x1={10} y1={midY} x2={W - 10} y2={midY} stroke="#444" strokeWidth={1} />
        {deltas.map((d, i) => {
          const x = 10 + i * (barW + 1)
          const h = Math.abs(d) / maxAbs * (midY - 4)
          const y = d >= 0 ? midY - h : midY
          const isFork = actual[i]?.is_fork_lap
          return (
            <g key={i}>
              {actual[i].lap === selectedLap && <rect x={x - 1} y={0} width={barW + 2} height={H} fill="var(--apex-text)" opacity=".22" />}
              <rect x={x} y={y} width={barW} height={Math.max(h, 1)}
                fill={d < 0 ? '#6f6' : '#f66'} opacity={0.8} />
              {isFork && (
                <line x1={x} y1={0} x2={x} y2={H}
                  stroke="#fff" strokeWidth={1} strokeDasharray="3,2" opacity={0.4} />
              )}
            </g>
          )
        })}
      </svg>
      </div>
      <div className="whatif-timeline-legend">
        <span><span className="whatif-legend-swatch" style={{ background: '#6f6' }} /> What-if faster</span>
        <span><span className="whatif-legend-swatch" style={{ background: '#f66' }} /> What-if slower</span>
      </div>
    </div>
  )
}

const timeSource = { historical: 'Recorded', estimated: 'Estimated', simulated: 'Simulated' }

function BranchLapInspector({ result }: { result: BranchResult }) {
  const [selectedLap, setSelectedLap] = useState(result.fork_lap + 1)
  const baseline = result.actual_laps.find((lap) => lap.lap === selectedLap)
  const alternate = result.counterfactual_laps.find((lap) => lap.lap === selectedLap)
  const delta = baseline && alternate ? alternate.cumulative_race_time_s - baseline.cumulative_race_time_s : null
  return <>
    <div className="apex-whatif-inspector">
      <label>Inspect lap
        <select value={selectedLap} onChange={(event) => setSelectedLap(Number(event.target.value))}>
          {result.actual_laps.map((lap) => <option key={lap.lap} value={lap.lap}>Lap {lap.lap} · {timeSource[lap.estimation]}</option>)}
        </select>
      </label>
      {baseline && alternate && <table aria-label={`Lap ${selectedLap} strategy comparison`}>
        <thead><tr><th scope="col">Scenario</th><th scope="col">Timing</th><th scope="col">Time (s)</th><th scope="col">Tyre</th></tr></thead>
        <tbody>{([['Baseline', baseline], ['Alternate', alternate]] as const).map(([label, lap]) => <tr key={label}>
          <th scope="row">{label}</th><td>{timeSource[lap.estimation]}</td><td>{lap.lap_time_s.toFixed(3)}</td>
          <td>{lap.compound}{lap.pitted_this_lap && ' · Pit stop'}</td>
        </tr>)}</tbody>
      </table>}
      {delta !== null && <p>Alternate − baseline through lap {selectedLap} <strong>{delta > 0 ? '+' : ''}{delta.toFixed(3)} s</strong></p>}
    </div>
    <LapTimeline actual={result.actual_laps} counterfactual={result.counterfactual_laps} forkLap={result.fork_lap} selectedLap={selectedLap} />
    <DeltaChart actual={result.actual_laps} counterfactual={result.counterfactual_laps} selectedLap={selectedLap} />
  </>
}

// ---------------------------------------------------------------------------
// Strategy editor (simplified, reusing StrategyLab pattern)
// ---------------------------------------------------------------------------

function StrategyEditorInline({ label, value, onChange, compounds, scheduledLaps }: {
  label: string
  value: StrategyDef
  onChange: (v: StrategyDef) => void
  compounds: string[]
  scheduledLaps: number
}) {
  return (
    <div className="whatif-strategy-editor">
      <h4>{label}</h4>
      <label>
        Start compound
        <select value={value.start_compound}
          onChange={e => onChange({ ...value, start_compound: e.target.value })}>
          {compounds.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      {value.pit_stops.map((s, i) => (
        <div key={i} className="whatif-pit-row">
          <label>
            Pit lap
            <input type="number" min={1} max={scheduledLaps - 1} value={s.lap}
              onChange={e => {
                const stops = value.pit_stops.map((p, j) =>
                  j === i ? { ...p, lap: Number(e.target.value) } : p)
                onChange({ ...value, pit_stops: stops })
              }} />
          </label>
          <label>
            Compound
            <select value={s.compound}
              onChange={e => {
                const stops = value.pit_stops.map((p, j) =>
                  j === i ? { ...p, compound: e.target.value } : p)
                onChange({ ...value, pit_stops: stops })
              }}>
              {compounds.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button className="whatif-remove" aria-label={`Remove ${label.toLowerCase()} stop ${i + 1}`}
            onClick={() => onChange({ ...value, pit_stops: value.pit_stops.filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      {value.pit_stops.length < 3 && (
        <button className="whatif-add-pit"
          onClick={() => onChange({
            ...value,
            pit_stops: [...value.pit_stops, {
              lap: Math.round(scheduledLaps / 2),
              compound: compounds[0]
            }]
          })}>
          + pit stop
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface WhatIfLabProps {
  sessionSlug: string
  baseUrl: string
}

export default function WhatIfLab({ sessionSlug, baseUrl }: WhatIfLabProps) {
  const [info, setInfo] = useState<StrategyInfo | null>(null)
  const [infoError, setInfoError] = useState<string | null>(null)
  const [forkLap, setForkLap] = useState(30)
  const [driverNumber, setDriverNumber] = useState(1)
  const [actual, setActual] = useState<StrategyDef>({
    start_compound: 'MEDIUM', pit_stops: [{ lap: 37, compound: 'HARD' }]
  })
  const [counterfactual, setCounterfactual] = useState<StrategyDef>({
    start_compound: 'MEDIUM', pit_stops: [{ lap: 25, compound: 'HARD' }]
  })
  const [run, setRun] = useState<{ inputs: string; result: BranchResult } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const branchRequest = useRef<AbortController | null>(null)
  const inputs = JSON.stringify({ driver_number: driverNumber, fork_lap: forkLap, actual_strategy: actual, counterfactual_strategy: counterfactual })
  const result = run?.inputs === inputs ? run.result : null

  useEffect(() => {
    // State resets on session change by remounting (parent passes key={slug}).
    const ctrl = new AbortController()
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/info`, { signal: ctrl.signal })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: StrategyInfo) => {
        setInfo(d)
        setForkLap(Math.round(d.scheduled_laps * 0.55))
        const avail = d.available_compounds.map(c => c.compound)
        const med = avail.includes('MEDIUM') ? 'MEDIUM' : avail[0]
        const hard = avail.includes('HARD') ? 'HARD' : avail[avail.length - 1]
        setActual({ start_compound: med, pit_stops: [{ lap: Math.round(d.scheduled_laps * 0.70), compound: hard }] })
        setCounterfactual({ start_compound: med, pit_stops: [{ lap: Math.round(d.scheduled_laps * 0.47), compound: hard }] })
      })
      .catch((e: unknown) => { if (!ctrl.signal.aborted) setInfoError(String(e)) })
    return () => {
      ctrl.abort()
      branchRequest.current?.abort()
    }
  }, [sessionSlug, baseUrl])

  function runBranch() {
    if (!info) return
    setLoading(true)
    setError(null)
    setRun(null)
    const controller = new AbortController()
    branchRequest.current = controller
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/whatif`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: inputs,
      signal: controller.signal,
    })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: BranchResult) => { if (!controller.signal.aborted) setRun({ inputs, result: d }) })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(String(e)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
  }

  if (infoError) return (
    <div className="whatif-lab whatif-lab--error apex-analysis">
      <p role="alert">What-If Lab unavailable: {infoError}</p>
    </div>
  )
  if (!info) return <div className="whatif-lab whatif-lab--loading apex-analysis"><p role="status">Loading strategy inputs…</p></div>

  const compounds = info.available_compounds.map(c => c.compound)

  return (
    <div className="whatif-lab apex-analysis" data-session={sessionSlug}>
      <header className="whatif-header">
        <h2 className="apex-analysis-title">What-If Lab</h2>
        <span className="whatif-meta">Retrospective simulation · {info.scheduled_laps} laps</span>
      </header>

      <p className="whatif-explainer">
        Compare two strategies after a chosen lap. Both use the same recorded or estimated timing through the fork.
        Each strategy’s earlier pit choices determine its tyre state in the simulated portion.
      </p>

      <div className="whatif-controls">
        <label>
          Fork lap
          <input type="number" min={1} max={info.scheduled_laps - 1} value={forkLap}
            onChange={e => setForkLap(Number(e.target.value))} />
          <span className="whatif-fork-note">Shared prefix: 1–{forkLap} · Simulated: {forkLap + 1}–{info.scheduled_laps}</span>
        </label>
        <label>
          Driver #
          <input type="number" min={1} max={99} value={driverNumber}
            onChange={e => setDriverNumber(Number(e.target.value))} />
        </label>
      </div>

      <div className="whatif-strategy-grid">
        <StrategyEditorInline
          label="Baseline strategy"
          value={actual}
          onChange={setActual}
          compounds={compounds}
          scheduledLaps={info.scheduled_laps}
        />
        <StrategyEditorInline
          label="Alternate strategy"
          value={counterfactual}
          onChange={setCounterfactual}
          compounds={compounds}
          scheduledLaps={info.scheduled_laps}
        />
      </div>

      <button className="whatif-run" onClick={runBranch} disabled={loading}>
        {loading ? 'Branching…' : 'Run what-if'}
      </button>

      {error && <p className="whatif-error" role="alert">{error}</p>}

      {result && (
        <div className="whatif-result">
          <div className="whatif-summary">
            <div className="whatif-summary-card">
              <span className="whatif-summary-label">Baseline</span>
              <span className="whatif-summary-label-sub">{result.actual_strategy_label}</span>
              <span className="whatif-summary-time">{fmtTime(result.actual_total_race_time_s)}</span>
            </div>
            <div className={`whatif-summary-delta ${result.counterfactual_is_faster ? 'whatif-delta--faster' : result.delta_counterfactual_vs_actual_s ? 'whatif-delta--slower' : ''}`} role="status">
              {result.delta_counterfactual_vs_actual_s > 0 ? '+' : ''}
              {result.delta_counterfactual_vs_actual_s.toFixed(3)}s
              <span className="whatif-delta-label">
                {result.counterfactual_is_faster ? 'Alternate faster' : result.delta_counterfactual_vs_actual_s ? 'Alternate slower' : 'Equal simulated time'}
              </span>
            </div>
            <div className="whatif-summary-card">
              <span className="whatif-summary-label">Alternate</span>
              <span className="whatif-summary-label-sub">{result.counterfactual_strategy_label}</span>
              <span className="whatif-summary-time">{fmtTime(result.counterfactual_total_race_time_s)}</span>
            </div>
          </div>

          <BranchLapInspector result={result} />

          <details className="whatif-limits">
            <summary>Simulation limits</summary>
            <ul>{result.simulation_limits.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </details>

          <p className="whatif-note">
            Both scenarios share laps 1–{result.fork_lap}. Gaps in that prefix use the circuit baseline.
            From lap {result.fork_lap + 1}, both scenarios use simulated timing.
          </p>
        </div>
      )}
    </div>
  )
}
