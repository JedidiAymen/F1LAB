import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FlagTriangleRight,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react'
import { BrowserRouter, Link, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { BattleChart, BattleTyres } from '@/components/BattleChart'
import { RaceLibrary, RaceStory, type RaceCatalogEntry } from '@/components/RaceStory'
import { leadIn, raceMoments } from '@/lib/race-story'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ForkAnchor } from '@/components/ReplayStrategyFork'
import { Slider } from '@/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PlaybackClock } from '@/lib/playback-clock'
import { WeatherPanel } from '@/components/WeatherPanel'
import { StintPanel } from '@/components/StintPanel'
import { TelemetryPanel } from '@/components/TelemetryPanel'
import { TelemetrySelection } from '@/components/TelemetrySelection'
import { initialTelemetrySelection, telemetrySelectionQuery, type TelemetryLapLibrary, type TelemetrySelection as TelemetrySelectionValue } from '@/lib/telemetry-selection'
import { PredictionLab } from '@/components/PredictionLab'
import { OvertakeLab } from '@/components/OvertakeLab'
import { DriverDnaLab } from '@/components/DriverDnaLab'
import { RacePaceLab } from '@/components/RacePaceLab'
import StrategyLab from '@/components/StrategyLab'
import WhatIfLab from '@/components/WhatIfLab'
import { TrackMap } from '@/components/TrackMap'
import { PositionChart } from '@/components/PositionChart'
import { Circuit3DLoader as Circuit3D } from '@/components/Circuit3DLoader'
import type { CircuitGeometry, LocationContext } from '@/lib/circuit-geometry'
import type { LapComparison } from '@/lib/telemetry-comparison'
import {
  formatSessionTime as secondsLabel,
  trackStatusLabels,
  type TrackStatusObservation,
  type WeatherObservation,
  type WeatherChange,
  type TyreStint,
} from '@/lib/session-context'
import './App.css'
import './FanRace.css'

type Driver = {
  driver_id: string
  number: number
  acronym: string
  name: string
  team: string
  team_color: string
}
type DriverState = {
  position: number | null
  lap: number | null
  last_lap_seconds: number | null
  gap_to_leader_text: string | null
  gap_to_leader_seconds: number | null
  interval_ahead_seconds: number | null
  interval_ahead_text: string | null
  tyre_compound: string | null
  tyre_age_laps: number | null
  tyre_stints: TyreStint[]
  pit_count: number
  track_x: number | null
  track_y: number | null
  location_quality: 'measured' | 'estimated' | null
  retired: boolean
}
type RaceState = {
  session_time_seconds: number
  flag: string | null
  track_status: TrackStatusObservation | null
  weather: WeatherObservation | null
  drivers: Record<string, DriverState>
  location_context?: LocationContext | null
}
type ControlEvent = {
  event_id: string
  session_time_seconds: number
  payload: {
    category: string
    message: string
    flag: string | null
    scope: string | null
  }
}
type Manifest = {
  slug: string
  session: { season: number; round: number; provider_key: string }
  session_name: string
  duration_seconds: number
  clock_origin_utc: string
  provider: string
  circuit_name: string
  scheduled_laps: number
  capabilities: string[]
  drivers: Driver[]
  geometry: CircuitGeometry
  race_control: ControlEvent[]
  weather_changes: WeatherChange[]
  strategy_fork_available: boolean
  pit_markers: { event_id: string; seconds: number; driver_id: string; lap: number }[]
  telemetry_comparisons: {
    id: string
    label: string
    available: boolean
    quality: 'estimated'
  }[]
  coverage: Record<string, unknown>
}

type CatalogEntry = RaceCatalogEntry
const lapLabel = (value: number | null) =>
  value == null
    ? '—'
    : `${Math.floor(value / 60)}:${(value % 60).toFixed(3).padStart(6, '0')}`
const gapLabel = (seconds?: number | null, text?: string | null) =>
  text ?? (seconds == null ? '—' : `+${seconds.toFixed(3)}`)
const safeColor = (value: string) =>
  /^#[\da-fA-F]{6}$/.test(`#${value}`) ? `#${value}` : '#97a0a9'

const ReplayStrategyFork = lazy(() => import('@/components/ReplayStrategyFork').then((module) => ({ default: module.ReplayStrategyFork })))

const smallScreen = '(max-width: 760px)'
function subscribeToSmallScreen(callback: () => void) {
  const query = window.matchMedia(smallScreen)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
const isSmallScreen = () => window.matchMedia(smallScreen).matches

type FanPlayer = { initialMoment: string | null; hideSpoilers: boolean }

function ReplayWorkspace({ slug, title, active, fan }: { slug: string; title: string; active: boolean; fan?: FanPlayer }) {
  const base = `/api/v1/replay/${slug}`
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [state, setState] = useState<RaceState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fork, setFork] = useState<ForkAnchor | null>(null)
  const [pair, setPair] = useState<[string, string]>(['4', '81'])
  const [fanDetails, setFanDetails] = useState(false)
  const [threeDFailure, setThreeDFailure] = useState(false)
  const fanEnabled = !!fan
  const fanStart = useRef({ moment: fan?.initialMoment, hideSpoilers: fan?.hideSpoilers })
  const [threeDimensional, setThreeDimensional] = useState(false)
  const fallback3D = useCallback(() => {
    setThreeDimensional(false)
    setThreeDFailure(true)
  }, [])
  const [mobileDetail, setMobileDetail] = useState<'timing' | 'control'>('timing')
  const fanContext = useRef<HTMLElement>(null)
  const seekFade = useRef<Animation | null>(null)
  const forkButton = useRef<HTMLButtonElement>(null)
  const forkHeading = useRef<HTMLHeadingElement>(null)
  const mobile = useSyncExternalStore(subscribeToSmallScreen, isSmallScreen)
  const [time, setTime] = useState(0)
  const furthestSeen = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [telemetryComparison, setTelemetryComparison] = useState<LapComparison | null>(null)
  const [telemetryError, setTelemetryError] = useState<string | null>(null)
  const [telemetryLibrary, setTelemetryLibrary] = useState<TelemetryLapLibrary | null>(null)
  const [telemetryLibraryError, setTelemetryLibraryError] = useState<string | null>(null)
  const [telemetryRequest, setTelemetryRequest] = useState<{ selection: TelemetrySelectionValue | null; revision: number }>({ selection: null, revision: 0 })
  const telemetryController = useRef<AbortController | null>(null)
  const clock = useRef(new PlaybackClock(0))
  const requestId = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${base}/manifest`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            (await response.json()).detail ?? 'Manifest unavailable',
          )
        return response.json()
      })
      .then((data: Manifest) => {
        if (controller.signal.aborted) return
        clock.current = new PlaybackClock(data.duration_seconds)
        const start = data.race_control.find((event) => event.payload.message === 'SESSION STARTED')?.session_time_seconds ?? 0
        const requested = !fanStart.current.hideSpoilers && fanEnabled
          ? raceMoments(slug, data).find((moment) => moment.id === fanStart.current.moment) : undefined
        const defaultPair: [string, string] = slug === 'monza-2025' ? ['4', '81']
          : [data.drivers[0]?.driver_id ?? '', data.drivers[1]?.driver_id ?? '']
        if (fanEnabled) {
          const now = performance.now()
          clock.current.seek(requested ? leadIn(requested, start) : start, now)
          if (!requested && !fanStart.current.moment) clock.current.play(now)
          const snapshot = clock.current.sample(now)
          furthestSeen.current = snapshot.seconds
          setTime(snapshot.seconds)
          setPlaying(snapshot.playing)
          setPair(requested?.drivers ?? defaultPair)
        }
        setManifest(data)
        setSelectedId((fanEnabled ? requested?.drivers?.[0] ?? defaultPair[0] : data.drivers[0]?.driver_id) || null)
      })
      .catch((e) => {
        if (e.name !== 'AbortError') setError(String(e))
      })
    return () => controller.abort()
  }, [base, fanEnabled, slug])

  const referenceTelemetryAvailable =
    manifest?.telemetry_comparisons.some((comparison) => comparison.available) ?? false
  const telemetryInitialSelection = telemetryLibrary ? initialTelemetrySelection(telemetryLibrary) : null
  const telemetryAvailable = referenceTelemetryAvailable || !!telemetryInitialSelection
  const telemetryLoading = telemetryAvailable && !telemetryComparison && !telemetryError

  useEffect(() => {
    if (!manifest) return
    const controller = new AbortController()
    fetch(`${base}/telemetry/laps`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json()).detail ?? 'Lap library unavailable')
        return response.json()
      })
      .then((data: TelemetryLapLibrary) => {
        if (controller.signal.aborted) return
        if (data.session_slug !== slug || data.session_key !== Number(manifest.session.provider_key.replace(/^openf1:/, ''))) throw new Error('Lap library session does not match this replay')
        setTelemetryLibrary(data)
        const selection = initialTelemetrySelection(data)
        if (!referenceTelemetryAvailable && selection) {
          setTelemetryRequest({ selection, revision: 0 })
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setTelemetryLibraryError(String(e))
      })
    return () => controller.abort()
  }, [base, manifest, referenceTelemetryAvailable, slug])

  useEffect(() => {
    if (!manifest || (!referenceTelemetryAvailable && !telemetryRequest.selection)) return
    const controller = new AbortController()
    telemetryController.current = controller
    const query = telemetryRequest.selection ? `?${telemetrySelectionQuery(telemetryRequest.selection)}` : ''
    fetch(`${base}/telemetry/lap-comparison${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json()
          throw new Error(body.detail ?? 'Telemetry comparison unavailable')
        }
        return response.json()
      })
      .then((data: LapComparison) => {
        if (controller.signal.aborted) return
        const selection = telemetryRequest.selection
        if (data.session_key !== Number(manifest.session.provider_key.replace(/^openf1:/, ''))
          || (selection && (data.lap_a.driver_number !== selection.driver_a || data.lap_a.lap_number !== selection.lap_a
            || data.lap_b.driver_number !== selection.driver_b || data.lap_b.lap_number !== selection.lap_b))) {
          throw new Error('Comparison response does not match the requested laps')
        }
        setTelemetryComparison(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setTelemetryError(String(e))
      })
    return () => controller.abort()
  }, [base, manifest, referenceTelemetryAvailable, telemetryRequest])

  const applyTelemetrySelection = (selection: TelemetrySelectionValue) => {
    telemetryController.current?.abort()
    setTelemetryComparison(null)
    setTelemetryError(null)
    setTelemetryRequest((current) => ({ selection, revision: current.revision + 1 }))
  }

  const seek = useCallback((seconds: number, pause = false) => {
    if (fork) return
    const now = performance.now()
    if (pause) clock.current.pause(now)
    clock.current.seek(fan?.hideSpoilers ? Math.min(seconds, furthestSeen.current) : seconds, now)
    const snapshot = clock.current.sample(now)
    setTime(snapshot.seconds)
    setPlaying(snapshot.playing)
  }, [fork, fan?.hideSpoilers])

  useEffect(() => {
    if (!manifest) return
    const tick = () => {
      const snapshot = clock.current.sample(performance.now())
      furthestSeen.current = Math.max(furthestSeen.current, snapshot.seconds)
      setTime(snapshot.seconds)
      setPlaying(snapshot.playing)
    }
    if (!active) {
      clock.current.pause(performance.now())
      const frame = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(frame)
    }
    const timer = window.setInterval(tick, 200)
    const visibility = () => {
      if (document.hidden) {
        clock.current.pause(performance.now())
        tick()
      }
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, manifest])

  const closeFork = useCallback(() => {
    setFork(null)
    requestAnimationFrame(() => forkButton.current?.focus())
  }, [])

  useEffect(() => {
    if (!fork || mobile || !active) return
    forkHeading.current?.focus()
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) closeFork()
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [active, closeFork, fork, mobile])

  const requestTime = time
  useEffect(() => {
    if (!manifest) return
    const controller = new AbortController()
    const id = ++requestId.current
    const focus = selectedId ? `&focus_driver=${encodeURIComponent(selectedId)}` : ''
    fetch(`${base}/state?seconds=${requestTime.toFixed(3)}${focus}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error((await response.json()).detail ?? 'State unavailable')
        return response.json()
      })
      .then((data: RaceState) => {
        if (id === requestId.current) {
          setState(data)
          setError(null)
        }
      })
      .catch((e) => {
        if (e.name !== 'AbortError' && id === requestId.current)
          setError(String(e))
      })
    return () => controller.abort()
  }, [manifest, requestTime, base, selectedId])

  const togglePlayback = () => {
    const now = performance.now()
    if (playing) clock.current.pause(now)
    else clock.current.play(now)
    const snapshot = clock.current.sample(now)
    setTime(snapshot.seconds)
    setPlaying(snapshot.playing)
  }
  const changeSpeed = (value: number) => {
    clock.current.setSpeed(value, performance.now())
    setSpeed(value)
  }

  const ranked = useMemo(
    () =>
      manifest?.drivers.slice().sort((a, b) => {
        const left = state?.drivers[a.driver_id]?.position ?? 999
        const right = state?.drivers[b.driver_id]?.position ?? 999
        return left - right || a.number - b.number
      }) ?? [],
    [manifest, state],
  )
  const current = selectedId ? state?.drivers[selectedId] : null
  const selected = manifest?.drivers.find((d) => d.driver_id === selectedId)
  const forkPanel = fork && <Suspense fallback={
    <p className="fork-inspector" role="status">Opening strategy fork…</p>
  }><ReplayStrategyFork slug={slug} anchor={fork} /></Suspense>
  const messages =
    manifest?.race_control
      .filter(
        (e) => e.session_time_seconds <= (state?.session_time_seconds ?? 0),
      )
      .reverse() ?? []
  const currentLap = Math.max(
    0,
    ...Object.values(state?.drivers ?? {}).map((d) => d.lap ?? 0),
  )
  const raceStart = manifest?.race_control.find(
    (event) => event.payload.message === 'SESSION STARTED',
  )?.session_time_seconds

  const moments = useMemo(() => fanEnabled && manifest ? raceMoments(slug, manifest) : [], [fanEnabled, manifest, slug])
  const shownMoments = fan?.hideSpoilers ? moments.filter((moment) => moment.seconds <= time) : moments
  const previousMoment = shownMoments.findLast((moment) => leadIn(moment, raceStart ?? 0) < time - 0.5)
  const nextMoment = shownMoments.find((moment) => leadIn(moment, raceStart ?? 0) > time + 0.5)
  const playMoment = (moment: (typeof moments)[number]) => {
    if (fork) return
    seek(leadIn(moment, raceStart ?? 0), true)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      seekFade.current?.cancel()
      seekFade.current = fanContext.current?.animate([{ opacity: .65 }, { opacity: 1 }],
        { duration: 180, easing: 'ease-out' }) ?? null
    }
    if (moment.drivers) {
      setSelectedId(moment.drivers[0])
      setPair(moment.drivers)
    } else if (moment.driverId) {
      setSelectedId(moment.driverId)
      setPair((old) => [moment.driverId!, old.find((id) => id !== moment.driverId) ?? ''])
    }
  }
  const selectFanDriver = (id: string) => {
    setSelectedId(id)
    if (fanEnabled) setPair((old) => {
      if (old[0] === id) return old
      if (old[1] === id) return [id, old[0]]
      return [id, old[1]]
    })
  }

  const openFork = useCallback(() => {
    if (!selected) return
    const now = performance.now()
    clock.current.pause(now)
    const snapshot = clock.current.sample(now)
    setTime(snapshot.seconds)
    setPlaying(false)
    setFork({ driverId: selected.driver_id, driverName: selected.name, seconds: snapshot.seconds })
  }, [selected])
  const battlePanel = fan && manifest && <BattleChart slug={slug} drivers={manifest.drivers} pair={pair}
    setPair={(next) => { setPair(next); setSelectedId(next[0]) }} seconds={time}
    raceStart={raceStart ?? 0} moments={shownMoments} onSeek={(target) => seek(target, true)} hideSpoilers={fan.hideSpoilers} />
  const shownStatus = state?.track_status
    ? trackStatusLabels[state.track_status.signal.status] : 'Unconfirmed'

  return (
    <main className={fan ? "race-desk fan-player" : "race-desk"} data-replay-session={slug} data-fan-details={fanDetails}>
      <div className="desk-session">
        <div className="desk-session-title">
          <h1>{title}</h1>
          <span>Race replay</span>
          {fan && <Button variant="link" size="xs" onClick={() => {
            if (fork) return
            const now = performance.now()
            clock.current.seek(raceStart ?? 0, now)
            clock.current.play(now)
            setTime(raceStart ?? 0)
            setPlaying(true)
          }}>Play from start</Button>}
          {!fan && raceStart != null && time < raceStart && (
            <Button variant="link" size="xs" onClick={() => seek(raceStart, true)}>Jump to race start</Button>
          )}
        </div>
        <div className="desk-session-status" role="region" aria-label="Session summary"
          data-session-time={state?.session_time_seconds}
          data-synced={state != null && Math.abs(state.session_time_seconds - requestTime) < 0.21}>
          <span>Lap <strong>{currentLap || '—'} / {manifest?.scheduled_laps ?? '—'}</strong></span>
          <span className="desk-flag" data-testid="track-status"
            data-status={state?.track_status?.signal.status ?? 'unconfirmed'} title={state?.track_status?.signal.message}>
            {shownStatus}
          </span>
          <span className="desk-replay-mode">{playing ? 'Playing' : 'Paused'}</span>
        </div>
      </div>
        {error && (
          <div className="error-banner" role="alert">
            <CircleAlert size={17} />
            <span>
              {error}. Start the local replay service and build this session
              pack; see the setup guide.
            </span>
          </div>
        )}
        {manifest && !manifest.capabilities.includes('pit_stops') && (
          <div className="coverage-note" role="status">
            Pit-stop records are unavailable for this session. Tyre stints
            remain available.
          </div>
        )}
        {!manifest ? (
          <div className="loading">
            {error ? 'Replay unavailable' : 'Loading local replay…'}
          </div>
        ) : (
          <>
            {fan && <div className="fan-player-nav">
              <div className="fan-moment-step">
                <Button variant="ghost" size="sm" disabled={!previousMoment} onClick={() => previousMoment && playMoment(previousMoment)}><ChevronLeft /> Previous moment</Button>
                <Button variant="ghost" size="sm" disabled={!nextMoment} onClick={() => nextMoment && playMoment(nextMoment)}>Next moment <ChevronRight /></Button>
              </div>
              <Button variant="outline" size="sm" aria-pressed={fanDetails} onClick={() => setFanDetails((value) => !value)}>{fanDetails ? 'Hide timing details' : 'Show timing details'}</Button>
            </div>}
            <div className="desk-grid" data-mobile-detail={mobileDetail}>
              <div className="desk-mobile-detail" role="group" aria-label="Race details">
                <button type="button" aria-pressed={mobileDetail === 'timing'} onClick={() => setMobileDetail('timing')}>Timing</button>
                <button type="button" aria-pressed={mobileDetail === 'control'} onClick={() => setMobileDetail('control')}>Race control</button>
              </div>
              <section
                className="timing-panel panel"
                aria-label="Timing tower"
                data-session-time={state?.session_time_seconds}
              >
                <div className="panel-heading">
                  <h2>Timing tower</h2>
                  <span className="desk-muted">{ranked.length} drivers</span>
                </div>
                <div className="timing-head">
                  <span>Pos</span>
                  <span>Driver</span>
                  <span>Gap</span>
                  <span>Tyre</span>
                </div>
                <div className="timing-list">
                  {ranked.map((driver) => {
                    const s = state?.drivers[driver.driver_id]
                    const active = selectedId === driver.driver_id
                    return (
                      <button
                        key={driver.driver_id}
                        type="button"
                        onClick={() => selectFanDriver(driver.driver_id)}
                        aria-pressed={active}
                        aria-label={`${driver.acronym} ${driver.name}, position ${s?.position ?? 'unavailable'}, ${s?.tyre_compound?.toLowerCase() ?? 'unknown'} tyres`}
                        className={`timing-row${active ? ' active' : ''}`}
                        style={
                          {
                            '--driver-color': safeColor(driver.team_color),
                          } as React.CSSProperties
                        }
                      >
                        <span className="pos">{s?.position ?? '—'}</span>
                        <span className="driver-cell">
                          <b>{driver.acronym}</b>
                          <small title={driver.team}>{driver.team}</small>
                        </span>
                        <span className="gap">
                          {s?.position === 1
                            ? 'LEADER'
                            : gapLabel(
                                s?.gap_to_leader_seconds,
                                s?.gap_to_leader_text,
                              )}
                        </span>
                        <span
                          className={`tyre ${s?.tyre_compound?.toLowerCase() ?? ''}`}
                        >
                          {s?.tyre_compound?.[0] ?? '—'}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div className="panel-note">
                  Position: latest provider observation · gaps may expire
                </div>
              </section>
              <Tabs key={fan?.hideSpoilers ? 'hidden-outcomes' : fan ? 'fan' : 'desk'} defaultValue="track" className="desk-display">
                <TabsList variant="line" aria-label="Race view">
                  <TabsTrigger value="track">{fan ? 'Circuit' : 'Track'}</TabsTrigger>
                  {(!fan || (fanDetails && !fan.hideSpoilers)) && <TabsTrigger value="trace">Race trace</TabsTrigger>}
                  {(!fan || !fan.hideSpoilers) && <TabsTrigger value="telemetry">Compare laps</TabsTrigger>}
                </TabsList>
                <TabsContent value="track" className="desk-display-body desk-track-view">
                  <Button variant="outline" size="sm" className="desk-map-toggle"
                    aria-pressed={threeDimensional} onClick={() => { setThreeDFailure(false); setThreeDimensional((value) => !value) }}>
                    {threeDimensional ? 'Show 2D map' : 'Open 3D view'}
                  </Button>
                  {threeDFailure && <p role="status" className="fan-3d-notice">3D is unavailable on this device. The replay is showing the 2D circuit.</p>}
                  {threeDimensional ? <Circuit3D geometry={manifest.geometry} drivers={manifest.drivers}
                    driverStates={state?.drivers ?? {}} selectedId={selectedId} playing={playing}
                    seconds={state?.session_time_seconds ?? 0} onUnavailable={fallback3D} />
                    : <TrackMap manifest={manifest} state={state} playing={playing} selectedId={selectedId} onSelect={selectFanDriver} />}
                </TabsContent>
                {(!fan || (fanDetails && !fan.hideSpoilers)) && <TabsContent value="trace" className="desk-display-body">
                  <PositionChart
                    slug={slug}
                    drivers={manifest.drivers ?? []}
                    seconds={state?.session_time_seconds ?? 0}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onSeek={(target) => seek(target, true)}
                  />
                </TabsContent>}
                {(!fan || !fan.hideSpoilers) && <TabsContent value="telemetry" className="desk-display-body">
                  <TelemetryPanel
                    seconds={state?.session_time_seconds ?? 0}
                    clockOriginUtc={manifest.clock_origin_utc}
                    comparison={telemetryComparison}
                    available={telemetryAvailable}
                    loading={telemetryLoading}
                    error={telemetryError}
                    simplified={fanEnabled}
                    controls={telemetryLibrary && telemetryInitialSelection ? <TelemetrySelection
                      library={telemetryLibrary}
                      initialSelection={telemetryInitialSelection}
                      onApply={applyTelemetrySelection}
                    /> : <p className="telemetry-selection-note" role="status">{telemetryLibraryError
                      ? `Selectable lap library unavailable: ${telemetryLibraryError}. The saved reference comparison remains available when cached.`
                      : telemetryLibrary ? 'No eligible pairs in this session’s cached lap library.' : 'Loading selectable lap library…'}</p>}
                    onSeek={(seconds) => {
                      if (telemetryComparison) setSelectedId(String(telemetryComparison.lap_a.driver_number))
                      seek(seconds, true)
                    }}
                  />
                </TabsContent>}
              </Tabs>
              {fan && !fanDetails && <aside ref={fanContext} className="fan-race-context" aria-label="Race context">
                <div className="fan-follow">
                  <p>Following</p>
                  <select aria-label="Follow driver" value={selectedId ?? ''} onChange={(event) => selectFanDriver(event.target.value)}>
                    {manifest.drivers.map((driver) => <option value={driver.driver_id} key={driver.driver_id}>{driver.name}</option>)}
                  </select>
                  <div><span>{current?.position ? `P${current.position}` : 'Position pending'}</span><span>{current?.tyre_compound ? `${current.tyre_compound.toLowerCase()} tyres` : 'Tyres unavailable'}</span></div>
                </div>
                {battlePanel}
                <div className="fan-player-moments">
                  <h2>Key moments</h2>
                  {shownMoments.map((moment) => <button type="button" key={moment.id} onClick={() => playMoment(moment)}>
                    <span>{moment.lap ? `Lap ${moment.lap}` : 'Finish'}</span><strong>{moment.title}</strong><Play size={14} />
                  </button>)}
                  {!shownMoments.length && <p>Moments appear as the race unfolds.</p>}
                </div>
              </aside>}
              <aside className="right-column">
                {fork && !mobile ? <section className="desk-fork panel" aria-label="Pit strategy fork">
                  <div className="panel-heading"><h2 ref={forkHeading} tabIndex={-1}>Pit strategy fork</h2>
                    <Button variant="ghost" size="icon-sm" onClick={closeFork} aria-label="Close strategy fork"><X /></Button>
                  </div>
                  {forkPanel}
                </section> : <>
                  <section
                    className="driver-panel panel"
                    aria-label="Driver focus"
                    data-session-time={state?.session_time_seconds}
                  >
                    <div className="panel-heading">
                      <div>
                        <h2>{selected?.name ?? 'Select a driver'}</h2>
                      </div>
                      <span className="car-number">
                        {selected?.number ?? '—'}
                      </span>
                    </div>
                    <div
                      className="driver-team"
                      style={{
                        borderColor: safeColor(selected?.team_color ?? ''),
                      }}
                    >
                      {selected?.team ?? '—'}
                    </div>
                    <div className="driver-metrics">
                      <div>
                        <span>Position</span>
                        <strong>{current?.position ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Completed laps</span>
                        <strong>{current?.lap ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Last lap</span>
                        <strong>
                          {lapLabel(current?.last_lap_seconds ?? null)}
                        </strong>
                      </div>
                      <div>
                        <span>Pit stops</span>
                        <strong>
                          {manifest.capabilities.includes('pit_stops')
                            ? (current?.pit_count ?? '—')
                            : 'Unavailable'}
                        </strong>
                      </div>
                    </div>
                    <div className="driver-foot">
                      Location{' '}
                      <b>
                        {current?.location_quality ?? 'unavailable'}
                      </b>{' '}
                      <span>·</span> Interval{' '}
                      <b>
                        {gapLabel(
                          current?.interval_ahead_seconds,
                          current?.interval_ahead_text,
                        )}
                      </b>
                    </div>
                    {manifest.strategy_fork_available && !fan?.hideSpoilers && <div className="desk-fork-action">
                      <Button ref={forkButton} size="sm" onClick={() => openFork()} disabled={!selected}>
                        Fork strategy here
                      </Button>
                    </div>}
                  </section>
                  <StintPanel
                    seconds={state?.session_time_seconds ?? 0}
                    driverName={selected?.name ?? null}
                    stints={current?.tyre_stints ?? []}
                    tyreAge={current?.tyre_age_laps ?? null}
                    scheduledLaps={manifest.scheduled_laps}
                    available={manifest.capabilities.includes('stints')}
                  />
                  <section
                    className="control-panel panel"
                    aria-label="Race control feed"
                    data-session-time={state?.session_time_seconds}
                  >
                    <div className="panel-heading">
                      <div>
                        <h2>Race control</h2>
                      </div>
                      <FlagTriangleRight size={16} />
                    </div>
                    <div className="control-list">
                      {messages.length ? (
                        messages.map((e) => (
                          <button
                            type="button"
                            key={e.event_id}
                            className="control-row"
                            data-session-time={e.session_time_seconds}
                            onClick={() => seek(e.session_time_seconds, true)}
                          >
                            <time>{secondsLabel(e.session_time_seconds)}</time>
                            <div>
                              <span>
                                {e.payload.category || 'MESSAGE'}
                                {e.payload.flag ? ` · ${e.payload.flag}` : ''}
                              </span>
                              <p>{e.payload.message}</p>
                            </div>
                          </button>
                        ))
                      ) : (
                        <p className="no-messages">
                          No control messages at this session time.
                        </p>
                      )}
                    </div>
                    <div className="panel-note">
                      Click a message to seek to its provider time
                    </div>
                  </section>
                  <details className="desk-weather">
                    <summary>Weather</summary>
                    <WeatherPanel
                      seconds={state?.session_time_seconds ?? 0}
                      observation={state?.weather ?? null}
                      available={manifest.capabilities.includes('weather')}
                      changes={fan?.hideSpoilers ? manifest.weather_changes.filter((event) => event.session_time_seconds <= time) : manifest.weather_changes}
                      onSeek={(seconds) => seek(seconds, true)}
                    />
                  </details>
                </>}
              </aside>
            </div>
            {active && mobile && fork && <Sheet open onOpenChange={(open) => { if (!open) closeFork() }}>
              <SheetContent side="bottom" className="desk-fork-sheet" finalFocus={forkButton}>
                <SheetTitle>Pit strategy fork</SheetTitle>
                {forkPanel}
              </SheetContent>
            </Sheet>}
            <section className="transport desk-transport" aria-label="Replay transport" inert={!!fork}>
              <div className="transport-main">
                <div className="transport-controls">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Back 10 seconds"
                    onClick={() => seek(time - 10)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    className="play-button"
                    size="icon-lg"
                    aria-label={playing ? 'Pause replay' : 'Play replay'}
                    onClick={togglePlayback}
                  >
                    {playing ? (
                      <Pause fill="currentColor" />
                    ) : (
                      <Play fill="currentColor" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Forward 10 seconds"
                    onClick={() => seek(time + 10)}
                  >
                    <ChevronRight />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Restart replay"
                    onClick={() => seek(0, true)}
                  >
                    <RotateCcw />
                  </Button>
                </div>
                <Select
                  items={[0.25, 0.5, 1, 2, 4, 8, 16].map((value) => ({
                    value,
                    label: `${value}×`,
                  }))}
                  value={speed}
                  onValueChange={(value) => {
                    if (value) changeSpeed(value)
                  }}
                >
                  <SelectTrigger
                    aria-label="Playback speed"
                    className="speed-controls"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {[0.25, 0.5, 1, 2, 4, 8, 16].map((value) => (
                        <SelectItem key={value} value={value}>
                          {value}×
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="scrubber">
                <div className="desk-clock-labels">
                  <span>Replay time <strong data-testid="state-clock" data-seconds={state?.session_time_seconds ?? 0}>
                    {secondsLabel(state?.session_time_seconds ?? time)}
                  </strong></span>
                  <span>{secondsLabel(manifest.duration_seconds)}</span>
                </div>
                <Slider
                  aria-label="Session time"
                  min={0}
                  max={manifest.duration_seconds}
                  step={0.1}
                  value={[time]}
                  onValueChange={(value) =>
                    seek(Array.isArray(value) ? value[0] : value)
                  }
                />
                <div className="desk-markers" aria-label="Replay event markers">
                  {manifest.race_control.filter((event) => event.payload.flag && (!fan?.hideSpoilers || event.session_time_seconds <= time)).map((event) => (
                    <button type="button" key={event.event_id} className="desk-marker"
                      style={{ left: `${100 * event.session_time_seconds / manifest.duration_seconds}%` }}
                      aria-label={`Seek to flag at ${secondsLabel(event.session_time_seconds)}`}
                      title={event.payload.message} onClick={() => seek(event.session_time_seconds, true)} />
                  ))}
                  {(manifest.pit_markers ?? []).filter((event) => event.driver_id === selectedId && (!fan?.hideSpoilers || event.seconds <= time)).map((event) => (
                    <button type="button" key={event.event_id} className="desk-marker desk-pit-marker"
                      style={{ left: `${100 * event.seconds / manifest.duration_seconds}%` }}
                      aria-label={`Selected driver pit stop on lap ${event.lap}`}
                      title={`Pit stop · lap ${event.lap}`} onClick={() => seek(event.seconds, true)} />
                  ))}
                </div>
              </div>
            </section>
            {fan && <div className="fan-data-panels">
              {fanDetails && battlePanel}
              <BattleTyres drivers={manifest.drivers} pair={pair} stints={state?.drivers ?? {}}
                laps={manifest.scheduled_laps} moments={shownMoments} onSeek={(target) => seek(target, true)} />
            </div>}
          </>
        )}
    </main>
  )
}

const ResearchObservatory = lazy(() => import('@/components/ResearchObservatory').then((module) => ({ default: module.ResearchObservatory })))

const researchViews = {
  research: 'Overview',
  prediction: 'Prediction Lab',
  pace: 'Race Pace',
  dna: 'Driver DNA',
  overtake: 'Overtakes',
} as const
type ResearchView = keyof typeof researchViews
type Workspace = 'replay' | 'strategy' | 'research'

function AnalysisDesk() {
  const location = useLocation()
  const [sessions, setSessions] = useState<CatalogEntry[]>([])
  const [slug, setSlug] = useState('monza-2025')
  const [workspace, setWorkspace] = useState<Workspace>(() => new URLSearchParams(location.search).get('analysis') === 'research' ? 'research' : 'replay')
  const [research, setResearch] = useState<ResearchView>('research')
  const [strategy, setStrategy] = useState<'compare' | 'whatif'>('compare')
  const back = () => setWorkspace('replay')
  const session = sessions.find((entry) => entry.slug === slug)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/v1/replays', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Catalog unavailable')
        return response.json()
      })
      .then(setSessions)
      .catch(() => {})
    return () => controller.abort()
  }, [])

  return <div className="workstation desk-shell">
    <header className="desk-header">
      <Link className="desk-brand" to="/">F1LAB</Link>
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
        <button type="button" aria-current={workspace === 'strategy' ? 'page' : undefined} onClick={() => setWorkspace('strategy')}>Strategy</button>
        <button type="button" aria-current={workspace === 'research' ? 'page' : undefined} onClick={() => setWorkspace('research')}>Research</button>
      </nav>
    </header>
    <div hidden={workspace !== 'replay'}>
      <ReplayWorkspace key={slug} slug={slug}
        title={session ? `${session.display_name} ${session.season}` : 'Monza 2025'}
        active={workspace === 'replay'} />
    </div>
    {workspace === 'strategy' && <section className="desk-secondary" aria-label="Strategy workspace">
      <nav className="desk-subnav" aria-label="Strategy views">
        <button type="button" aria-current={strategy === 'compare' ? 'page' : undefined} onClick={() => setStrategy('compare')}>Strategy Lab</button>
        <button type="button" aria-current={strategy === 'whatif' ? 'page' : undefined} onClick={() => setStrategy('whatif')}>What-If Lab</button>
      </nav>
      {strategy === 'compare'
        ? <StrategyLab key={slug} sessionSlug={slug} baseUrl={window.location.origin} />
        : <WhatIfLab key={slug} sessionSlug={slug} baseUrl={window.location.origin} />}
    </section>}
    {workspace === 'research' && <div className="desk-secondary">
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
    </div>}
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
    <Route path="/race-control" element={<AnalysisDesk />} />
    <Route path="*" element={<main className="fan-paper paper-section"><h1>Page unavailable</h1><Link to="/">Go to the race library</Link></main>} />
  </Routes>
}

function FanRaceRoute({ sessions, failed, hideSpoilers, toggleSpoilers, watch }: {
  sessions: CatalogEntry[]; failed: boolean; hideSpoilers: boolean; toggleSpoilers: () => void; watch?: boolean
}) {
  const { slug } = useParams()
  const location = useLocation()
  const race = sessions.find((entry) => entry.slug === slug)
  if (!race) return <main className="fan-paper paper-section">
    <h1>{sessions.length || failed ? 'Race unavailable' : 'Finding race…'}</h1><Link to="/">All races</Link>
  </main>
  if (!watch || !race.available) return <RaceStory race={race} hideSpoilers={hideSpoilers} toggleSpoilers={toggleSpoilers} />
  return <div className="workstation desk-shell fan-player-shell">
    <header className="fan-watch-header">
      <Link to={`/race/${race.slug}`} aria-label="Back to race story"><ChevronLeft size={17} /> Race story</Link>
      <Link className="fan-watch-brand" to="/">F1LAB</Link>
      <button type="button" aria-pressed={hideSpoilers} onClick={toggleSpoilers}>Hide spoilers</button>
    </header>
    <ReplayWorkspace key={`${race.slug}${location.search}`} slug={race.slug} title={`${race.display_name} ${race.season}`} active
      fan={{ initialMoment: new URLSearchParams(location.search).get('moment'), hideSpoilers }} />
  </div>
}
export default function App() {
  return <BrowserRouter><FanRoutes /></BrowserRouter>
}
