import { lazy, Suspense, useEffect, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { BrowserRouter, Link, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { RaceLibrary, RaceStory, type RaceCatalogEntry as CatalogEntry } from '@/components/RaceStory'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { motion, MotionConfig, useReducedMotion } from 'motion/react'
import { ApexBrand } from '@/components/ApexBrand'
import { apexMotion } from '@/lib/apex-motion'
import { readBookmark } from '@/lib/apex-replay'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource-variable/geist-mono'
import './App.css'
import './FanRace.css'
import './Apex.css'

const ReplayWorkspace = lazy(() => import('@/components/ReplayWorkspace').then((module) => ({ default: module.ReplayWorkspace })))

const PredictionLab = lazy(() => import('@/components/PredictionLab').then((module) => ({ default: module.PredictionLab })))

const OvertakeLab = lazy(() => import('@/components/OvertakeLab').then((module) => ({ default: module.OvertakeLab })))

const DriverDnaLab = lazy(() => import('@/components/DriverDnaLab').then((module) => ({ default: module.DriverDnaLab })))

const RacePaceLab = lazy(() => import('@/components/RacePaceLab').then((module) => ({ default: module.RacePaceLab })))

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
  const location = useLocation()
  const reduceMotion = useReducedMotion()
  const [initial] = useState(() => new URLSearchParams(location.search))
  const [slug, setSlug] = useState(() => initial.has('resume') ? readBookmark()?.slug ?? 'monza-2025' : 'monza-2025')
  const [workspace, setWorkspace] = useState<Workspace>(() => initial.get('analysis') === 'research' ? 'research' : initial.has('radio') ? 'radio' : 'replay')
  const [research, setResearch] = useState<ResearchView>('research')
  const [strategy, setStrategy] = useState<'compare' | 'whatif'>('compare')
  const back = () => setWorkspace('replay')
  const session = sessions.find((entry) => entry.slug === slug)


  return <div className="workstation desk-shell">
    <header className="desk-header">
      <ApexBrand className="desk-brand" />
      <Select items={sessions.map((session) => ({ value: session.slug, label: session.title }))}
        value={slug} onValueChange={(value) => { if (value) setSlug(value) }}>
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
        <button type="button" aria-current={workspace === 'radio' ? 'page' : undefined} onClick={() => setWorkspace('radio')}>Radio Center</button>
        <button type="button" aria-current={workspace === 'strategy'  ? 'page' : undefined} onClick={() => setWorkspace('strategy')}>Strategy</button>
        <button type="button" aria-current={workspace === 'research' ? 'page' : undefined} onClick={() => setWorkspace('research')}>Research</button>
      </nav>
    </header>
    <div hidden={workspace !== 'replay' && workspace !== 'radio'}>
      <Suspense fallback={<p className="apex-loading" role="status">Opening replay…</p>}>
      <ReplayWorkspace key={slug} slug={slug}
        title={session ? `${session.display_name} ${session.season}` : 'Race Control'}
        resume={initial.has('resume')}
        spoilerFree={spoilerFree} radioOpen={workspace === 'radio'} onExitRadio={back} active={workspace === 'replay' || workspace === 'radio'} />
      </Suspense>
    </div>
    <Suspense fallback={<p className="apex-loading" role="status">Loading workspace…</p>}>
    {workspace === 'strategy' && <motion.section className="desk-secondary apex-analysis-route" aria-label="Strategy workspace"
      initial={reduceMotion ? false : { opacity: .65, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={apexMotion.workspace}>
      <nav className="desk-subnav" aria-label="Strategy views">
        <button type="button" aria-current={strategy === 'compare' ? 'page' : undefined} onClick={() => setStrategy('compare')}>Strategy Lab</button>
        <button type="button" aria-current={strategy === 'whatif' ? 'page' : undefined} onClick={() => setStrategy('whatif')}>What-If Lab</button>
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
            onClick={() => setResearch(key)}>{researchViews[key]}</button>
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
    <Route path="/" element={<RaceLibrary sessions={sessions} failed={failed} />} />
    <Route path="/race/:slug" element={<FanRaceRoute sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />} />
    <Route path="/race/:slug/watch" element={<FanRaceRoute watch sessions={sessions} failed={failed} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />} />
    <Route path="/race-control" element={<AnalysisDesk spoilerFree={hideSpoilers} sessions={sessions} />} />
    <Route path="*" element={<main className="fan-paper paper-section"><h1>Page unavailable</h1><Link to="/">Go to the race library</Link></main>} />
  </Routes>
}

function FanRaceRoute({ sessions, failed, hideSpoilers, toggleSpoilers, watch }: {
  sessions: CatalogEntry[]; failed: boolean; hideSpoilers: boolean; toggleSpoilers: () => void; watch?: boolean
}) {
  const { slug } = useParams()
  const location = useLocation()
  const [radioOpen, setRadioOpen] = useState(false)
  const race = sessions.find((entry) => entry.slug === slug)
  if (!race) return <main className="fan-paper paper-section">
    <h1>{sessions.length || failed ? 'Race unavailable' : 'Finding race…'}</h1><Link to="/">All races</Link>
  </main>
  if (!watch || !race.available) return <RaceStory race={race} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />
  return <div className="workstation desk-shell fan-player-shell">
    <header className="fan-watch-header">
      <Link to={`/race/${race.slug}`} aria-label="Back to race story"><ChevronLeft size={17} /> Race story</Link>
      <ApexBrand className="fan-watch-brand" />
      <div className="apex-watch-actions"><button type="button" aria-pressed={radioOpen} onClick={() => setRadioOpen(!radioOpen)}>{radioOpen ? 'Show circuit' : 'Radio Center'}</button>
        <button type="button" aria-pressed={hideSpoilers} onClick={toggleSpoilers}>Hide spoilers</button></div>
    </header>
    <Suspense fallback={<p className="apex-loading" role="status">Opening replay…</p>}>
    <ReplayWorkspace key={`${race.slug}${location.search}`} slug={race.slug} title={`${race.display_name} ${race.season}`} active radioOpen={radioOpen} onExitRadio={() => setRadioOpen(false)}
      resume={new URLSearchParams(location.search).has('resume')} fan={{ initialMoment: new URLSearchParams(location.search).get('moment'), hideSpoilers }} />
    </Suspense>
  </div>
}
export default function App() {
  return <MotionConfig reducedMotion="user"><BrowserRouter><FanRoutes /></BrowserRouter></MotionConfig>
}
