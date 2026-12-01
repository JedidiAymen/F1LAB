import { useEffect, useRef, useState } from 'react'
import './StrategyLab.css'
import MlPaceOverlay from './MlPaceOverlay'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import '../ApexAnalysis.css'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CompoundInfo {
  compound: string
  lap_time_offset_s: number
  linear_s_per_lap: number
}

interface StrategyInfo {
  session_slug: string
  scheduled_laps: number
  base_lap_time_s: number
  safety_car_laps: number[]
  available_compounds: CompoundInfo[]
  tyre_rules: { article: string; regulations_url: string; event_notes_url: string } | null
  simulation_limits: string[]
}

interface TyreAssessment {
  status: 'compliant' | 'invalid' | 'uncertain'
  reasons: string[]
  inventory_source: string | null
}

interface RankedStrategy {
  assessment: TyreAssessment
  rank?: number
  label: string
  stops: number
  total_race_time_s: number
  delta_vs_reference_s: number | null
  pit_laps: number[]
  compounds: string[]
  simulation_limits: string[]
}

interface MCRankedStrategy {
  assessment: TyreAssessment
  rank: number
  strategy_label: string
  driver_number: number
  mean_race_time_s: number
  std_race_time_s: number
  p5_race_time_s: number
  p50_race_time_s: number
  p95_race_time_s: number
  mean_delta_vs_fastest_s: number
  win_fraction: number
  simulation_limits: string[]
}

interface PitStopEntry {
  lap: number
  compound: string
}

interface CustomStrategy {
  start_compound: string
  pit_stops: PitStopEntry[]
}

type StrategyMode = 'best' | 'compare' | 'mc'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const COMPOUND_COLORS: Record<string, string> = {
  SOFT: '#e8002d',
  MEDIUM: '#ffd700',
  HARD: '#f0f0f0',
  INTERMEDIATE: '#39b54a',
  WET: '#0067ff',
}

function CompoundBadge({ compound }: { compound: string }) {
  const color = COMPOUND_COLORS[compound] ?? '#888'
  return (
    <span
      className="strategy-compound-badge"
      style={{ backgroundColor: color, color: compound === 'HARD' ? '#000' : undefined }}
      title={compound}
    >
      {compound[0]}
    </span>
  )
}

function fmtRaceTime(s: number): string {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = (s % 60).toFixed(3)
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec.padStart(6, '0')}` : `${m}:${sec.padStart(6, '0')}`
}

function fmtDelta(d: number | null): string {
  if (d === null) return '—'
  if (d === 0) return 'fastest'
  return `+${d.toFixed(3)}s`
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface StrategyLabProps {
  sessionSlug: string
  baseUrl: string
}

export default function StrategyLab({ sessionSlug, baseUrl }: StrategyLabProps) {
  const [info, setInfo] = useState<StrategyInfo | null>(null)
  const [infoError, setInfoError] = useState<string | null>(null)

  // Best-strategies mode
  const [bestResults, setBestResults] = useState<RankedStrategy[] | null>(null)
  const [bestLoading, setBestLoading] = useState(false)
  const [bestError, setBestError] = useState<string | null>(null)
  const [maxStops, setMaxStops] = useState(1)
  const [searchMode, setSearchMode] = useState<'regulated' | 'hypothetical'>('regulated')
  const [topN, setTopN] = useState(8)
  const [pitStep, setPitStep] = useState(3)
  const [selectedCompounds, setSelectedCompounds] = useState<string[]>(['MEDIUM', 'HARD'])

  // Custom comparison mode
  const [customA, setCustomA] = useState<CustomStrategy>({ start_compound: 'MEDIUM', pit_stops: [{ lap: 30, compound: 'HARD' }] })
  const [customB, setCustomB] = useState<CustomStrategy>({ start_compound: 'MEDIUM', pit_stops: [{ lap: 25, compound: 'HARD' }] })
  const [compareResults, setCompareResults] = useState<RankedStrategy[] | null>(null)
  const [compareLoading, setCompareLoading] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)

  // Monte Carlo mode
  const [mcResults, setMcResults] = useState<MCRankedStrategy[] | null>(null)
  const [mcLoading, setMcLoading] = useState(false)
  const [mcError, setMcError] = useState<string | null>(null)
  const [nWorlds, setNWorlds] = useState(200)

  const [activeTab, setActiveTab] = useState<StrategyMode>('best')
  const requests = useRef<Partial<Record<StrategyMode, AbortController>>>({})

  // Load info on session change
  useEffect(() => {
    // State resets on session change by remounting (parent passes key={slug}).
    const ctrl = new AbortController()
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/info`, { signal: ctrl.signal })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: StrategyInfo) => {
        setInfo(d)
        const avail = d.available_compounds.map(c => c.compound)
        setSelectedCompounds(avail.slice(0, 2))
        if (avail.includes('MEDIUM') && avail.includes('HARD')) {
          setSelectedCompounds(['MEDIUM', 'HARD'])
          setCustomA({ start_compound: 'MEDIUM', pit_stops: [{ lap: Math.round(d.scheduled_laps * 0.60), compound: 'HARD' }] })
          setCustomB({ start_compound: 'MEDIUM', pit_stops: [{ lap: Math.round(d.scheduled_laps * 0.45), compound: 'HARD' }] })
        }
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return
        setInfoError(String(e))
      })
    const requestsForSession = requests.current
    return () => {
      ctrl.abort()
      Object.values(requestsForSession).forEach((request) => request.abort())
    }
  }, [sessionSlug, baseUrl])

  function startRequest(mode: StrategyMode) {
    requests.current[mode]?.abort()
    const controller = new AbortController()
    requests.current[mode] = controller
    return controller.signal
  }

  function runBest() {
    if (!info) return
    setBestLoading(true)
    setBestError(null)
    setBestResults(null)
    const signal = startRequest('best')
    const params = new URLSearchParams({
      max_stops: String(maxStops),
      mode: searchMode,
      top_n: String(topN),
      pit_step: String(pitStep),
      compounds: selectedCompounds.join(','),
    })
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/best?${params}`, { signal })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: { ranked: RankedStrategy[] }) => { if (!signal.aborted) { setBestResults(d.ranked); setBestLoading(false) } })
      .catch((e: unknown) => {
        if (signal.aborted) return
        setBestError(String(e)); setBestLoading(false)
      })
  }

  function runCompare() {
    if (!info) return
    setCompareLoading(true)
    setCompareError(null)
    setCompareResults(null)
    const signal = startRequest('compare')
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategies: [{ ...customA, driver_number: 1 }, { ...customB, driver_number: 1 }] }),
      signal,
    })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: { ranked: RankedStrategy[] }) => { if (!signal.aborted) { setCompareResults(d.ranked); setCompareLoading(false) } })
      .catch((e: unknown) => {
        if (signal.aborted) return
        setCompareError(String(e)); setCompareLoading(false)
      })
  }

  function runMC() {
    if (!info) return
    setMcLoading(true)
    setMcError(null)
    setMcResults(null)
    const signal = startRequest('mc')
    fetch(`${baseUrl}/api/v1/strategy/${sessionSlug}/montecarlo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        strategies: [{ ...customA, driver_number: 1 }, { ...customB, driver_number: 1 }],
        n_worlds: nWorlds,
        seed: 42,
      }),
      signal,
    })
      .then(r => r.ok ? r.json() : r.json().then((e: { detail: string }) => Promise.reject(e.detail)))
      .then((d: { ranked: MCRankedStrategy[] }) => { if (!signal.aborted) { setMcResults(d.ranked); setMcLoading(false) } })
      .catch((e: unknown) => {
        if (signal.aborted) return
        setMcError(String(e)); setMcLoading(false)
      })
  }

  function toggleCompound(c: string) {
    setSelectedCompounds(prev =>
      prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]
    )
  }

  if (infoError) {
    return (
      <div className="strategy-lab strategy-lab--error apex-analysis">
        <p role="alert">Strategy Lab unavailable: {infoError}</p>
      </div>
    )
  }
  if (!info) {
    return <div className="strategy-lab strategy-lab--loading apex-analysis"><p role="status">Loading strategy model…</p></div>
  }

  const limits = info.simulation_limits

  return (
    <div className="strategy-lab apex-analysis" data-session={sessionSlug}>
      <header className="strategy-lab-header">
        <div>
          <h2 className="apex-analysis-title">Strategy Lab</h2>
          <p className="strategy-table-note">Dry-race timing model for car #1. Tyre checks use race-start inventory where verified.</p>
          {info.tyre_rules && <p className="strategy-table-note">
            <a href={info.tyre_rules.regulations_url}>FIA article {info.tyre_rules.article}</a> · <a href={info.tyre_rules.event_notes_url}>Event tyre notes</a>
          </p>}
        </div>
        <span className="strategy-lab-meta">
          {info.scheduled_laps} laps · Base pace {info.base_lap_time_s.toFixed(3)} s
          {info.safety_car_laps.length > 0 && ` · SC laps ${info.safety_car_laps.join(',')}`}
        </span>
      </header>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as StrategyMode)}>
      <TabsList className="strategy-lab-tabs" aria-label="Strategy analysis mode" variant="line">
        {(['best', 'compare', 'mc'] as const).map(t => (
          <TabsTrigger
            key={t}
            value={t}
            className={`strategy-lab-tab${activeTab === t ? ' strategy-lab-tab--active' : ''}`}
          >
            {t === 'best' ? 'Find strategies' : t === 'compare' ? 'Compare strategies' : 'Monte Carlo'}
          </TabsTrigger>
        ))}
      </TabsList>

      {/* ---- BEST STRATEGIES TAB ---- */}
      {activeTab === 'best' && (
        <TabsContent className="strategy-lab-panel" value="best" aria-busy={bestLoading}>
          <div className="strategy-lab-controls">
            <label>
              Search mode
              <select value={searchMode} onChange={e => {
                requests.current.best?.abort()
                setBestLoading(false)
                setBestResults(null)
                setBestError(null)
                setSearchMode(e.target.value === 'hypothetical' ? 'hypothetical' : 'regulated')
              }}>
                <option value="regulated">Verified tyre plans</option>
                <option value="hypothetical">Unrestricted simulation</option>
              </select>
            </label>
            <label>
              Max stops
              <select value={maxStops} onChange={e => setMaxStops(Number(e.target.value))}>
                {[0, 1, 2].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>
              Results
              <select value={topN} onChange={e => setTopN(Number(e.target.value))}>
                {[5, 8, 10, 15, 20].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>
              Pit-lap step
              <select value={pitStep} onChange={e => setPitStep(Number(e.target.value))}>
                {[1, 2, 3, 5].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <fieldset className="strategy-lab-compounds">
              <legend>Compounds</legend>
              {info.available_compounds.map(({ compound }) => (
                <label key={compound} className="strategy-lab-compound-check">
                  <input
                    type="checkbox"
                    checked={selectedCompounds.includes(compound)}
                    onChange={() => toggleCompound(compound)}
                  />
                  <CompoundBadge compound={compound} />
                  {compound}
                </label>
              ))}
            </fieldset>
            <button
              className="strategy-lab-run"
              onClick={runBest}
              disabled={bestLoading || selectedCompounds.length === 0}
            >
              {bestLoading ? 'Simulating…' : 'Find strategies'}
            </button>
          </div>
          {bestError && <p className="strategy-lab-error" role="alert">{bestError}</p>}
          {bestResults && (bestResults.length > 0
            ? <StrategyTable rows={bestResults} scheduledLaps={info.scheduled_laps} />
            : <p role="status">No verified tyre plans match. Check the compounds and stop limit, or explore unverified plans in Unrestricted simulation.</p>)}
        </TabsContent>
      )}

      {/* ---- CUSTOM COMPARE TAB ---- */}
      {activeTab === 'compare' && (
        <TabsContent className="strategy-lab-panel" value="compare" aria-busy={compareLoading}>
          <div className="strategy-lab-custom-grid">
            <StrategyEditor
              label="Strategy A"
              value={customA}
              onChange={setCustomA}
              compounds={info.available_compounds.map(c => c.compound)}
              scheduledLaps={info.scheduled_laps}
            />
            <StrategyEditor
              label="Strategy B"
              value={customB}
              onChange={setCustomB}
              compounds={info.available_compounds.map(c => c.compound)}
              scheduledLaps={info.scheduled_laps}
            />
          </div>
          <button
            className="strategy-lab-run"
            onClick={runCompare}
            disabled={compareLoading}
          >
            {compareLoading ? 'Simulating…' : 'Compare strategies'}
          </button>
          {compareError && <p className="strategy-lab-error" role="alert">{compareError}</p>}
          {compareResults && <StrategyTable rows={compareResults} scheduledLaps={info.scheduled_laps} />}
        </TabsContent>
      )}

      {/* ---- MONTE CARLO TAB ---- */}
      {activeTab === 'mc' && (
        <TabsContent className="strategy-lab-panel" value="mc" aria-busy={mcLoading}>
          <div className="strategy-lab-custom-grid">
            <StrategyEditor
              label="Strategy A"
              value={customA}
              onChange={setCustomA}
              compounds={info.available_compounds.map(c => c.compound)}
              scheduledLaps={info.scheduled_laps}
            />
            <StrategyEditor
              label="Strategy B"
              value={customB}
              onChange={setCustomB}
              compounds={info.available_compounds.map(c => c.compound)}
              scheduledLaps={info.scheduled_laps}
            />
          </div>
          <label className="strategy-lab-worlds">
            Worlds (noise draws)
            <select value={nWorlds} onChange={e => setNWorlds(Number(e.target.value))}>
              {[50, 100, 200, 500].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button
            className="strategy-lab-run"
            onClick={runMC}
            disabled={mcLoading}
          >
            {mcLoading ? `Running ${nWorlds} worlds…` : `Run Monte Carlo (${nWorlds} worlds)`}
          </button>
          {mcError && <p className="strategy-lab-error" role="alert">{mcError}</p>}
          {mcResults && <MCTable rows={mcResults} />}
        </TabsContent>
      )}
      </Tabs>

      <MlPaceOverlay sessionSlug={sessionSlug} baseUrl={baseUrl}
        compounds={info.available_compounds.map((c) => c.compound)} scheduledLaps={info.scheduled_laps} />

      <details className="strategy-lab-limits">
        <summary>Simulation limits</summary>
        <ul>
          {limits.map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      </details>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Strategy editor
// ---------------------------------------------------------------------------

interface StrategyEditorProps {
  label: string
  value: CustomStrategy
  onChange: (v: CustomStrategy) => void
  compounds: string[]
  scheduledLaps: number
}

function StrategyEditor({ label, value, onChange, compounds, scheduledLaps }: StrategyEditorProps) {
  function setStartCompound(c: string) {
    onChange({ ...value, start_compound: c })
  }
  function addPit() {
    const lastLap = value.pit_stops.at(-1)?.lap ?? Math.round(scheduledLaps / 2)
    onChange({ ...value, pit_stops: [...value.pit_stops, { lap: Math.min(scheduledLaps - 1, lastLap + 5), compound: compounds[0] }] })
  }
  function removePit(i: number) {
    onChange({ ...value, pit_stops: value.pit_stops.filter((_, j) => j !== i) })
  }
  function updatePit(i: number, field: 'lap' | 'compound', v: string | number) {
    const stops = value.pit_stops.map((s, j) => j === i ? { ...s, [field]: v } : s)
    onChange({ ...value, pit_stops: stops })
  }

  return (
    <div className="strategy-editor">
      <h4>{label}</h4>
      <label>
        Start compound
        <select value={value.start_compound} onChange={e => setStartCompound(e.target.value)}>
          {compounds.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      {value.pit_stops.map((stop, i) => (
        <div key={i} className="strategy-editor-pit">
          <label>
            Pit lap
            <input type="number" min={1} max={scheduledLaps - 1} value={stop.lap}
              onChange={e => updatePit(i, 'lap', Number(e.target.value))} />
          </label>
          <label>
            New compound
            <select value={stop.compound} onChange={e => updatePit(i, 'compound', e.target.value)}>
              {compounds.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button className="strategy-editor-remove" onClick={() => removePit(i)} aria-label={`Remove ${label} stop ${i + 1}`}>✕</button>
        </div>
      ))}
      {value.pit_stops.length < 3 && (
        <button className="strategy-editor-add" onClick={addPit}>+ Add pit stop</button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Results tables
// ---------------------------------------------------------------------------

function TyreStatus({ assessment }: { assessment: TyreAssessment }) {
  const label = {
    compliant: 'Tyre rules satisfied',
    invalid: 'Invalid tyre plan',
    uncertain: 'Legality unverified',
  }[assessment.status]
  return <div className={`strategy-tyre-status strategy-tyre-status--${assessment.status}`}>
    <strong>{label}</strong>
    {assessment.reasons.length > 0 && <small>{assessment.reasons.join(' ')}</small>}
    {assessment.inventory_source && <a href={assessment.inventory_source}>Inventory source</a>}
  </div>
}

function StrategyTable({ rows, scheduledLaps }: { rows: RankedStrategy[]; scheduledLaps: number }) {
  return (
    <div className="strategy-table-wrap">
      <p className="strategy-scroll-note">Scroll the results for timing and tyre assessments.</p>
      <div className="strategy-table-scroll" role="region" aria-label="Scrollable strategy results" tabIndex={0}>
      <table className="strategy-table" aria-label="Simulated strategy results">
        <thead>
          <tr>
            <th>#</th>
            <th>Label</th>
            <th>Stops</th>
            <th>Stints</th>
            <th>Race time</th>
            <th>Delta</th>
            <th>Pit laps</th>
            <th>Tyre assessment</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.label}-${i}`} className={i === 0 && r.assessment.status === 'compliant' ? 'strategy-table-best' : ''}>
              <td>{(r.rank ?? i + 1)}</td>
              <td className="strategy-table-label">{r.label}</td>
              <td>{r.stops}</td>
              <td className="strategy-table-stints">
                <div className="apex-stint-strip" role="img" aria-label={r.compounds.map((compound, index) =>
                  `${compound}, ${(r.pit_laps[index] ?? scheduledLaps) - (r.pit_laps[index - 1] ?? 0)} laps`).join('; ')}>
                  {r.compounds.map((compound, index) => {
                    const start = r.pit_laps[index - 1] ?? 0
                    const end = r.pit_laps[index] ?? scheduledLaps
                    return <span key={index} aria-hidden="true" title={`${compound}, laps ${start + 1}–${end}`}
                      style={{ flexGrow: end - start, flexBasis: 0, color: COMPOUND_COLORS[compound] ?? '#b0b8c5' }}>{compound[0]}</span>
                  })}
                </div>
              </td>
              <td className="strategy-table-time">{fmtRaceTime(r.total_race_time_s)}</td>
              <td className="strategy-table-delta">{fmtDelta(r.delta_vs_reference_s)}</td>
              <td>{r.pit_laps.join(', ') || '—'}</td>
              <td><TyreStatus assessment={r.assessment} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="strategy-table-note">Rank reflects modeled race time. Tyre assessment covers the documented checks.</p>
    </div>
  )
}

function MCTable({ rows }: { rows: MCRankedStrategy[] }) {
  return (
    <div className="strategy-table-wrap">
      <p className="strategy-scroll-note">Scroll the results for timing and tyre assessments.</p>
      <div className="strategy-table-scroll" role="region" aria-label="Scrollable Monte Carlo results" tabIndex={0}>
      <table className="strategy-table strategy-table--mc" aria-label="Simulated Monte Carlo results">
        <thead>
          <tr>
            <th>#</th>
            <th>Label</th>
            <th>Mean</th>
            <th>±σ</th>
            <th>P5</th>
            <th>P95</th>
            <th>Fastest draw %</th>
            <th>vs fastest</th>
            <th>Tyre assessment</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.driver_number}-${r.strategy_label}-${i}`} className={i === 0 && r.assessment.status === 'compliant' ? 'strategy-table-best' : ''}>
              <td>{r.rank}</td>
              <td className="strategy-table-label">{r.strategy_label}</td>
              <td className="strategy-table-time">{fmtRaceTime(r.mean_race_time_s)}</td>
              <td>{r.std_race_time_s.toFixed(2)}s</td>
              <td>{fmtRaceTime(r.p5_race_time_s)}</td>
              <td>{fmtRaceTime(r.p95_race_time_s)}</td>
              <td className="strategy-table-win">{(r.win_fraction * 100).toFixed(1)}%</td>
              <td className="strategy-table-delta">
                {r.mean_delta_vs_fastest_s === 0 ? 'fastest' : `+${r.mean_delta_vs_fastest_s.toFixed(3)}s`}
              </td>
              <td><TyreStatus assessment={r.assessment} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="strategy-table-note">Simulated estimates. Both strategies are scored in the same noise worlds using seed 42.</p>
    </div>
  )
}
