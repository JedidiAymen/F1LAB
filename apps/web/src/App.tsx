import { lazy, Suspense, useEffect, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { BrowserRouter, Link, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { RaceStory, SeasonArchive, type RaceCatalogEntry as CatalogEntry } from '@/components/RaceStory'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { motion, MotionConfig, useReducedMotion } from 'motion/react'
import { MenuButton, SiteChrome } from '@/components/SiteNav'
import { ApexBrand } from '@/components/ApexBrand'
import { apexMotion } from '@/lib/apex-motion'
import { readBookmark } from '@/lib/apex-replay'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource-variable/geist-mono'
import './App.css'
import './FanRace.css'
import './Apex.css'
import './components/OverdriveHome.css'

const OverdriveHome = lazy(() => import('@/components/OverdriveHome').then(module => ({ default: module.OverdriveHome })))
const OverdriveGrid = lazy(() => import('@/components/OverdriveGrid').then(module => ({ default: module.OverdriveGrid })))

const ReplayWorkspace = lazy(() => import('@/components/ReplayWorkspace').then((module) => ({ default: module.ReplayWorkspace })))

const PredictionLab = lazy(() => import('@/components/PredictionLab').then((module) => ({ default: module.PredictionLab })))

const OvertakeLab = lazy(() => import('@/components/OvertakeLab').then((module) => ({ default: module.OvertakeLab })))

const DriverDnaLab = lazy(() => import('@/components/DriverDnaLab').then((module) => ({ default: module.DriverDnaLab })))

const RacePaceLab = lazy(() => import('@/components/RacePaceLab').then((module) => ({ default: module.RacePaceLab })))

const RaceSimulator = lazy(() => import('@/components/RaceSimulator').then((module) => ({ default: module.RaceSimulator })))

const PitWall = lazy(() => import('@/components/PitWall').then((module) => ({ default: module.PitWall })))

const GhostCar = lazy(() => import('@/components/GhostCar').then((module) => ({ default: module.GhostCar })))

const ForecastPage = lazy(() => import('@/components/ForecastPage').then((module) => ({ default: module.ForecastPage })))

const SeasonPage = lazy(() => import('@/components/SeasonPage').then((module) => ({ default: module.SeasonPage })))

const RaceReport = lazy(() => import('@/components/RaceReport').then((module) => ({ default: module.RaceReport })))

const PlayHub = lazy(() => import('@/components/Games').then((module) => ({ default: module.PlayHub })))

const PredictGame = lazy(() => import('@/components/Games').then((module) => ({ default: module.PredictGame })))

const LightsOut = lazy(() => import('@/components/Games').then((module) => ({ default: module.LightsOut })))

const StrategyLab = lazy(() => import('@/components/StrategyLab'))

const WhatIfLab = lazy(() => import('@/components/WhatIfLab'))

const ResearchObservatory = lazy(() => import('@/components/ResearchObservatory').then((module) => ({ default: module.ResearchObservatory })))

const researchViews = {
  research: 'Overview',
  prediction: 'Prediction Lab',
  pace: 'Race Pace',
  dna: 'Driver DNA',
  overtake: 'Overtakes',
} as const
type ResearchView = keyof typeof researchViews
type Workspace = 'replay' | 'radio' | 'strategy' | 'research'

function AnalysisDesk({ spoilerFree, sessions }: { spoilerFree: boolean; sessions: CatalogEntry[] }) {
  const reduceMotion = useReducedMotion()
  const [params, setParams] = useSearchParams()
  const [resumeSlug] = useState(() => params.has('resume') ? readBookmark()?.slug : undefined)
  const slug = params.get('session') || resumeSlug || 'monza-2025'
  const analysis = params.get('analysis')
  const workspace: Workspace = analysis === 'strategy' || analysis === 'research' ? analysis : params.has('radio') ? 'radio' : 'replay'
  const requestedResearch = params.get('research')
  const research = requestedResearch && Object.hasOwn(researchViews, requestedResearch) ? requestedResearch as ResearchView : 'research'
  const strategy = params.get('strategy') === 'whatif' ? 'whatif' : 'compare'
  const requestedView = params.get('view')
  const raceView = requestedView === 'trace' || requestedView === 'telemetry' ? requestedView : 'track'
  const selectWorkspace = (next: Workspace) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.delete('analysis')
    updated.delete('radio')
    if (next === 'strategy' || next === 'research') updated.set('analysis', next)
    if (next === 'radio') updated.set('radio', '')
    return updated
  })
  const updateParam = (name: string, value: string) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set(name, value)
    return updated
  })
  const selectRaceView = (view: string) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.delete('radio')
    if (view === 'track') updated.delete('view')
    else updated.set('view', view)
    return updated
  })
  const back = () => selectWorkspace('replay')
  const session = sessions.find((entry) => entry.slug === slug)


  return <div className="workstation desk-shell">
    <header className="desk-header">
      <ApexBrand className="desk-brand" />
      <Select items={sessions.map((session) => ({ value: session.slug, label: session.title }))}
        value={slug} onValueChange={(value) => { if (value) updateParam('session', value) }}>
        <SelectTrigger aria-label="Historical session" className="desk-session-select"><SelectValue /></SelectTrigger>
        <SelectContent><SelectGroup>
          {sessions.map((session) => (
            <SelectItem key={session.slug} value={session.slug} disabled={!session.available}>
              {session.title}{session.available ? '' : ' · pack unavailable'}
            </SelectItem>
          ))}
        </SelectGroup></SelectContent>
      </Select>
      <nav className="desk-navigation" aria-label="Workspaces">
        <button type="button" aria-current={workspace === 'replay' ? 'page' : undefined} onClick={back}>Race Control</button>
        <button type="button" aria-current={workspace === 'radio' ? 'page' : undefined} onClick={() => selectWorkspace('radio')}>Radio Center</button>
        <button type="button" aria-current={workspace === 'strategy'  ? 'page' : undefined} onClick={() => selectWorkspace('strategy')}>Strategy</button>
        <button type="button" aria-current={workspace === 'research' ? 'page' : undefined} onClick={() => selectWorkspace('research')}>Research</button>
      </nav>
      <MenuButton />
    </header>
    <div hidden={workspace !== 'replay' && workspace !== 'radio'}>
      <Suspense fallback={<p className="apex-loading" role="status">Opening replay…</p>}>
      <ReplayWorkspace key={slug} slug={slug}
        title={session ? `${session.display_name} ${session.season}` : 'Race Control'}
        resume={params.has('resume')} deskView={raceView} onDeskViewChange={selectRaceView}
        spoilerFree={spoilerFree} radioOpen={workspace === 'radio'} onExitRadio={back} active={workspace === 'replay' || workspace === 'radio'} />
      </Suspense>
    </div>
    <Suspense fallback={<p className="apex-loading" role="status">Loading workspace…</p>}>
    {workspace === 'strategy' && <motion.section className="desk-secondary apex-analysis-route" aria-label="Strategy workspace"
      initial={reduceMotion ? false : { opacity: .65, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={apexMotion.workspace}>
      <nav className="desk-subnav" aria-label="Strategy views">
        <button type="button" aria-current={strategy === 'compare' ? 'page' : undefined} onClick={() => updateParam('strategy', 'compare')}>Strategy Lab</button>
        <button type="button" aria-current={strategy === 'whatif' ? 'page' : undefined} onClick={() => updateParam('strategy', 'whatif')}>What-If Lab</button>
      </nav>
      {strategy === 'compare'
        ? <StrategyLab key={slug} sessionSlug={slug} baseUrl={window.location.origin} />
        : <WhatIfLab key={slug} sessionSlug={slug} baseUrl={window.location.origin} />}
    </motion.section>}
    {workspace === 'research' && <motion.div className="desk-secondary apex-analysis-route"
      initial={reduceMotion ? false : { opacity: .65, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={apexMotion.workspace}>
      <nav className="desk-subnav" aria-label="Research views">
        {(Object.keys(researchViews) as ResearchView[]).map((key) => (
          <button type="button" key={key} aria-current={research === key ? 'page' : undefined}
            onClick={() => updateParam('research', key)}>{researchViews[key]}</button>
        ))}
      </nav>
      {research === 'research' && <Suspense fallback={<p role="status">Loading research workspace…</p>}>
        <ResearchObservatory />
      </Suspense>}
      {research === 'prediction' && <PredictionLab />}
      {research === 'pace' && <RacePaceLab />}
      {research === 'dna' && <DriverDnaLab />}
      {research === 'overtake' && <OvertakeLab />}
    </motion.div>}
    </Suspense>
  </div>
}

function FanRoutes() {
  const [sessions, setSessions] = useState<CatalogEntry[]>([])
  const [failed, setFailed] = useState(false)
  const [hideSpoilers, setHideSpoilers] = useState(() => {
    try { return localStorage.getItem('f1lab-hide-spoilers') === 'true' } catch { return false }
  })
  const location = useLocation()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v1/replays', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Races unavailable')
        return response.json()
      })
      .then(setSessions)
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  const toggleSpoilers = () => {
    const next = !hideSpoilers
    setHideSpoilers(next)
    try { localStorage.setItem('f1lab-hide-spoilers', String(next)) } catch { /* in-memory preference still applies */ }
  }
  return <Routes>
    <Route path="/" element={<Suspense fallback={<p className="apex-loading" role="status">Opening race library…</p>}>
      <OverdriveHome sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} onShow={toggleSpoilers} />
    </Suspense>} />
    <Route path="/grid/:slug?/:driver?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the grid…</p>}>
      <OverdriveGrid sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} />
    </Suspense>} />
    <Route path="/constructors/:slug?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening constructors…</p>}>
      <OverdriveGrid sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} constructors />
    </Suspense>} />
    <Route path="/archive" element={<SeasonArchive sessions={sessions} failed={failed} />} />
    <Route path="/race/:slug" element={<FanRaceRoute sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />} />
    <Route path="/race/:slug/watch" element={<FanRaceRoute watch sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />} />
    <Route path="/simulator/:slug?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the simulator…</p>}>
      <RaceSimulator sessions={sessions} failed={failed} />
    </Suspense>} />
    <Route path="/pitwall/:slug?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the pit wall…</p>}>
      <PitWall sessions={sessions} failed={failed} />
    </Suspense>} />
    <Route path="/ghost/:slug?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the ghost car…</p>}>
      <GhostCar sessions={sessions} failed={failed} />
    </Suspense>} />
    <Route path="/forecast" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the forecast…</p>}>
      <ForecastPage />
    </Suspense>} />
    <Route path="/season/:year?" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the season…</p>}><SeasonPage hideSpoilers={hideSpoilers} onShow={toggleSpoilers} /></Suspense>} />
    <Route path="/results/:key" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the race report…</p>}><RaceReport hideSpoilers={hideSpoilers} onShow={toggleSpoilers} /></Suspense>} />
    <Route path="/play" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the games…</p>}><PlayHub /></Suspense>} />
    <Route path="/predict" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the game…</p>}><PredictGame /></Suspense>} />
    <Route path="/lights" element={<Suspense fallback={<p className="apex-loading" role="status">Opening the game…</p>}><LightsOut /></Suspense>} />
    <Route path="/race-control" element={<AnalysisDesk spoilerFree={hideSpoilers} sessions={sessions} />} />
    <Route path="*" element={<main className="fan-paper paper-section"><h1>Page unavailable</h1><Link to="/">Go to the race library</Link></main>} />
  </Routes>
}

function FanRaceRoute({ sessions, failed, hideSpoilers, toggleSpoilers, watch }: {
  sessions: CatalogEntry[]; failed: boolean; hideSpoilers: boolean; toggleSpoilers: () => void; watch?: boolean
}) {
  const { slug } = useParams()
  const [params, setParams] = useSearchParams()
  const radioOpen = params.get('radio') === '1'
  const setRadioOpen = (open: boolean) => {
    const next = new URLSearchParams(params)
    if (open) next.set('radio', '1')
    else next.delete('radio')
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const race = sessions.find((entry) => entry.slug === slug)
  if (!race) return <main className="fan-paper paper-section">
    <h1>{sessions.length || failed ? 'Race unavailable' : 'Finding race…'}</h1><Link to="/">All races</Link>
  </main>
  const replayParams = new URLSearchParams(params)
  replayParams.delete('radio')
  if (!watch || !race.available) return <RaceStory race={race} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />
  return <div className="workstation desk-shell fan-player-shell">
    <header className="fan-watch-header">
      <Link to={`/race/${race.slug}`} aria-label="Back to race story"><ChevronLeft size={17} /> Race story</Link>
      <Link to="/" className="overdrive-wordmark fan-watch-brand" aria-label="F1LAB home">F1<span>LAB</span></Link>
      <div className="apex-watch-actions"><MenuButton /><Link to={`/grid/${race.slug}`}>The grid</Link><button type="button" aria-pressed={radioOpen} onClick={() => setRadioOpen(!radioOpen)}>{radioOpen ? 'Show circuit' : 'Radio Center'}</button>
        <button type="button" aria-pressed={hideSpoilers} onClick={toggleSpoilers}>Hide spoilers</button></div>
    </header>
    <Suspense fallback={<p className="apex-loading" role="status">Opening replay…</p>}>
    <ReplayWorkspace key={`${race.slug}?${replayParams}`} slug={race.slug} title={`${race.display_name} ${race.season}`} active radioOpen={radioOpen} onExitRadio={() => setRadioOpen(false)}
      resume={params.has('resume')} fan={{
        initialMoment: params.get('moment'), initialDriver: params.get('driver'), initialMode: params.get('mode'),
        initialView: params.get('view'), hideSpoilers,
      }} />
    </Suspense>
  </div>
}
export default function App() {
  return <MotionConfig reducedMotion="user"><BrowserRouter><FanRoutes /><SiteChrome /></BrowserRouter></MotionConfig>
}
