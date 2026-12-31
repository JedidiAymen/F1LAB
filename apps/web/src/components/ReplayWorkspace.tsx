import { ReplayEventMarkers } from './ReplayEventMarkers'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clapperboard,
  Crosshair,
  FlagTriangleRight,
  ListOrdered,
  Pause,
  Radio as RadioIcon,
  Play,
  RotateCcw,
  Star,
  Swords,
  X,
} from 'lucide-react'
import { BattleChart, BattleTyres } from '@/components/BattleChart'
import { highlights, isKnown, leadIn, raceMoments } from '@/lib/race-story'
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
import { changeTelemetryDriver, initialTelemetrySelection, telemetrySelectionError, telemetrySelectionQuery, type TelemetryLapLibrary, type TelemetrySelection as TelemetrySelectionValue } from '@/lib/telemetry-selection'
import { TrackMap } from '@/components/TrackMap'
import { PositionChart } from '@/components/PositionChart'
import { WinOdds } from '@/components/WinOdds'
import { Circuit3DLoader as Circuit3D } from '@/components/Circuit3DLoader'
import type { CircuitGeometry, LocationContext } from '@/lib/circuit-geometry'
import { loadMotion, type RaceMotion } from '@/lib/motion'
import type { LapComparison } from '@/lib/telemetry-comparison'
import {
  formatSessionTime as secondsLabel,
  trackStatusLabels,
  type TrackStatusObservation,
  type WeatherObservation,
  type WeatherChange,
  type TyreStint,
} from '@/lib/session-context'
import { motion } from 'motion/react'
import { apexMotion } from '@/lib/apex-motion'
import { closestBattle, positionChanges, readBookmark, readFavorite, readSavedMoment, saveBookmark, saveFavorite, saveMoment } from '@/lib/apex-replay'
import { useRadio } from '@/components/radio/useRadio'
import { radioAudioUrl } from '@/components/radio/radio-policy'
import { RadioCenter } from '@/components/radio/RadioCenter'
import { RadioOverlay } from '@/components/radio/RadioOverlay'
import { RadioTimelineMarkers } from '@/components/radio/RadioTimelineMarkers'
import './OverdriveTheater.css'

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
  in_pit: boolean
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

const lapLabel = (value: number | null) =>
  value == null
    ? '—'
    : `${Math.floor(value / 60)}:${(value % 60).toFixed(3).padStart(6, '0')}`
const gapLabel = (seconds?: number | null, text?: string | null) =>
  text ?? (seconds == null ? '—' : `+${seconds.toFixed(3)}`)
const safeColor = (value: string) =>
  /^#[\da-fA-F]{6}$/.test(`#${value}`) ? `#${value}` : '#97a0a9'

const ReplayStrategyFork = lazy(() => import('@/components/ReplayStrategyFork').then((module) => ({ default: module.ReplayStrategyFork })))

const smallScreen = '(max-width: 800px)'
function subscribeToSmallScreen(callback: () => void) {
  const query = window.matchMedia(smallScreen)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
const isSmallScreen = () => window.matchMedia(smallScreen).matches

type FanPlayer = {
  initialMoment: string | null
  hideSpoilers: boolean
  initialDriver?: string | null
  initialMode?: string | null
  initialView?: string | null
}

const theaterModes = [
  { key: 'broadcast', name: 'Broadcast', icon: Clapperboard, camera: 'tv' },
  { key: 'focus', name: 'Driver focus', icon: Crosshair, camera: 'chase' },
  { key: 'battle', name: 'Battle', icon: Swords, camera: 'battle' },
] as const
type TheaterMode = (typeof theaterModes)[number]['key']

function recordedBattleGap(a?: DriverState, b?: DriverState) {
  if (!a || !b || a.lap == null || a.lap !== b.lap || a.retired || b.retired || a.in_pit || b.in_pit) return null
  if (a.gap_to_leader_text || b.gap_to_leader_text) return null
  const aGap = a.position === 1 ? 0 : a.gap_to_leader_seconds
  const bGap = b.position === 1 ? 0 : b.gap_to_leader_seconds
  return aGap != null && bGap != null ? bGap - aGap : null
}

export function ReplayWorkspace({ slug, title, active, fan, resume = false, radioOpen = false, spoilerFree = false, deskView, onDeskViewChange, onExitRadio }: { slug: string; title: string; active: boolean; fan?: FanPlayer; resume?: boolean; radioOpen?: boolean; spoilerFree?: boolean; deskView?: string; onDeskViewChange?: (view: string) => void; onExitRadio?: () => void }) {
  const base = `/api/v1/replay/${slug}`
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [frame, setFrame] = useState<{ state: RaceState; revision: number } | null>(null)
  const state = frame?.state ?? null
  const committedTime = state?.session_time_seconds ?? 0
  const [error, setError] = useState<string | null>(null)
  const [fork, setFork] = useState<ForkAnchor | null>(null)
  const [pair, setPair] = useState<[string, string]>(['4', '81'])
  const [fanDetails, setFanDetails] = useState(false)
  const spectator = Boolean(fan && !fanDetails)
  const [theaterMode, setTheaterMode] = useState<TheaterMode>(() => theaterModes.find(({ key }) => key === fan?.initialMode)?.key ?? 'broadcast')
  const [timingOpen, setTimingOpen] = useState(false)
  const [analysisOpen, setAnalysisOpen] = useState(() => fan?.initialMode === 'battle')
  const [savedMoment, setSavedMoment] = useState(() => fan ? readSavedMoment(slug) : null)
  const [fanView, setFanView] = useState('track')
  const raceView = deskView ?? fanView
  const setRaceView = onDeskViewChange ?? setFanView
  const [threeDFailure, setThreeDFailure] = useState(false)
  const hideSpoilers = fan?.hideSpoilers ?? spoilerFree
  const fanEnabled = !!fan
  const fanStart = useRef({ moment: fan?.initialMoment, hideSpoilers: fan?.hideSpoilers, driver: fan?.initialDriver })
  const [threeDimensional, setThreeDimensional] = useState(() => Boolean(fan && fan.initialView !== '2d'))
  const fallback3D = useCallback(() => {
    setThreeDimensional(false)
    setThreeDFailure(true)
  }, [])
  const [mobileDetail, setMobileDetail] = useState<'timing' | 'control'>('timing')
  const stageRef = useRef<HTMLDivElement>(null)
  const seekCut = useRef<Animation | null>(null)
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
  const getSeconds = useCallback(() => clock.current.sample(performance.now()).seconds, [])
  const [motionTrack, setMotionTrack] = useState<{ data: RaceMotion | null; ready: boolean }>({ data: null, ready: false })
  useEffect(() => {
    let current = true
    loadMotion(`${base}/motion`).then((data) => { if (current) setMotionTrack({ data, ready: true }) })
      .catch(() => { if (current) setMotionTrack({ data: null, ready: true }) })
    return () => { current = false }
  }, [base])
  const requestId = useRef(0)
  const resumeOnLoad = useRef(resume)
  const replaySnapshot = useRef({ seconds: 0, driverId: null as string | null })
  const bookmarkBucket = useRef(-1)
  const [favoriteId, setFavoriteId] = useState(() => readFavorite(slug))
  const [timingMetric, setTimingMetric] = useState<'gap' | 'interval'>('gap')
  const [eventFilter, setEventFilter] = useState<'all' | 'flags' | 'other'>('all')
  const [seekRevision, setSeekRevision] = useState(0)
  const [markerFilter, setMarkerFilter] = useState<'all' | 'radio' | 'flags' | 'pits' | 'control'>('all')
  const radio = useRadio({ slug: manifest ? slug : null, seconds: committedTime, playing: playing && active, speed, selectedId, favoriteId, hideSpoilers, seekRevision: frame?.revision ?? 0 })
  const closeRadio = radio.closeClip
  useEffect(() => {
    if (!active) closeRadio()
  }, [active, closeRadio])
  const [rankChanges, setRankChanges] = useState<Record<string, number>>({})
  const rankFrame = useRef<{ state: RaceState; revision: number } | null>(null)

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
        const bookmark = resumeOnLoad.current ? readBookmark() : null
        const saved = bookmark?.slug === slug ? bookmark : null
        const initialPair = requested?.drivers ?? defaultPair
        const initialDriver = data.drivers.find((driver) => driver.driver_id === fanStart.current.driver)
          ?? data.drivers.find((driver) => driver.driver_id === saved?.driverId)
        if (fanEnabled || saved) {
          const now = performance.now()
          clock.current.seek(saved?.seconds ?? (requested ? leadIn(requested, start) : start), now)
          if (fanEnabled && !saved && !requested && !fanStart.current.moment) clock.current.play(now)
          const snapshot = clock.current.sample(now)
          furthestSeen.current = snapshot.seconds
          setTime(snapshot.seconds)
          setPlaying(snapshot.playing)
          setPair(initialDriver && initialPair[0] !== initialDriver.driver_id
            ? [initialDriver.driver_id, initialPair.find((id) => id !== initialDriver.driver_id) ?? '']
            : initialPair)
        }
        setManifest(data)
        setSelectedId((initialDriver?.driver_id ?? (fanEnabled ? initialPair[0] : data.drivers[0]?.driver_id)) || null)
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
    setSeekRevision((revision) => revision + 1)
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
        if (!controller.signal.aborted && id === requestId.current) {
          const previous = rankFrame.current
          setRankChanges(positionChanges(previous?.state ?? null, data, playing && previous?.revision === seekRevision))
          rankFrame.current = { state: data, revision: seekRevision }
          setFrame({ state: data, revision: seekRevision })
          furthestSeen.current = Math.max(furthestSeen.current, data.session_time_seconds)
          setError(null)
        }
      })
      .catch((e) => {
        if (e.name !== 'AbortError' && id === requestId.current)
          setError(String(e))
      })
    return () => controller.abort()
  }, [manifest, requestTime, base, selectedId, playing, seekRevision])

  useEffect(() => {
    if (!active || !manifest || committedTime <= 0) return
    const previousDriver = replaySnapshot.current.driverId
    replaySnapshot.current = { seconds: committedTime, driverId: selectedId }
    const bucket = Math.floor(committedTime / 4)
    if (playing && bucket === bookmarkBucket.current && selectedId === previousDriver) return
    bookmarkBucket.current = bucket
    saveBookmark({ slug, seconds: committedTime, driverId: selectedId })
  }, [active, manifest, playing, selectedId, slug, committedTime])

  useEffect(() => () => {
    saveBookmark({ slug, ...replaySnapshot.current })
  }, [slug])

  const togglePlayback = useCallback(() => {
    if (!manifest || fork) return
    const now = performance.now()
    if (playing) clock.current.pause(now)
    else clock.current.play(now)
    const snapshot = clock.current.sample(now)
    setTime(snapshot.seconds)
    setPlaying(snapshot.playing)
  }, [fork, manifest, playing])
  useEffect(() => {
    if (!active || !manifest || fork) return
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey
        || (event.target instanceof Element && event.target.closest('input, textarea, select, button, a, [contenteditable], [role="dialog"], [role="slider"]'))) return
      const key = event.key.toLowerCase()
      if (key === 'k' || key === ' ') {
        event.preventDefault()
        togglePlayback()
      } else if (key === 'j' || key === 'l') {
        event.preventDefault()
        seek(clock.current.sample(performance.now()).seconds + (key === 'j' ? -10 : 10))
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [active, fork, manifest, seek, togglePlayback])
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
  const animateRanks = Object.keys(rankChanges).length > 0
  const current = selectedId ? state?.drivers[selectedId] : null
  const selected = manifest?.drivers.find((d) => d.driver_id === selectedId)
  const forkPanel = fork && <Suspense fallback={
    <p className="fork-inspector" role="status">Opening strategy fork…</p>
  }><ReplayStrategyFork slug={slug} anchor={fork} /></Suspense>
  const messages =
    manifest?.race_control
      .filter(
        (e) => e.session_time_seconds <= (state?.session_time_seconds ?? 0)
          && (eventFilter === 'all' || Boolean(e.payload.flag) === (eventFilter === 'flags')),
      )
      .reverse() ?? []
  const raceStart = manifest?.race_control.find(
    (event) => event.payload.message === 'SESSION STARTED',
  )?.session_time_seconds
  // No lap is recorded until a car first crosses the line, but a started race is on lap 1.
  const currentLap = Math.max(
    raceStart != null && requestTime >= raceStart ? 1 : 0,
    ...Object.values(state?.drivers ?? {}).map((d) => d.lap ?? 0),
  )

  const moments = useMemo(() => manifest ? raceMoments(slug, manifest) : [], [manifest, slug])
  const shownMoments = fan?.hideSpoilers ? moments.filter((moment) => isKnown(moment, committedTime)) : moments
  const keyMoments = highlights(shownMoments)
  const previousMoment = keyMoments.findLast((moment) => leadIn(moment, raceStart ?? 0) < committedTime - 0.5)
  const nextMoment = keyMoments.find((moment) => leadIn(moment, raceStart ?? 0) > committedTime + 0.5)
  const playMoment = (moment: (typeof moments)[number]) => {
    if (fork) return
    seek(leadIn(moment, raceStart ?? 0), true)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      seekCut.current?.cancel()
      seekCut.current = stageRef.current?.animate([
        { transform: 'translateX(0) scaleX(0)', opacity: 0 },
        { transform: 'translateX(0) scaleX(1)', opacity: 1, offset: .42 },
        { transform: 'translateX(100%) scaleX(0)', opacity: 0 },
      ], { duration: 440, easing: 'cubic-bezier(.22,.77,.24,1)' }) ?? null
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

  const canReturnToMoment = savedMoment && (!hideSpoilers || savedMoment.seconds <= committedTime)
  const saveCurrentMoment = () => {
    if (!state) return
    const moment = { seconds: committedTime, driverId: selectedId }
    saveMoment({ slug, ...moment })
    setSavedMoment(moment)
  }
  const returnToMoment = () => {
    if (!canReturnToMoment || !savedMoment) return
    seek(savedMoment.seconds, true)
    if (savedMoment.driverId && manifest?.drivers.some(({ driver_id }) => driver_id === savedMoment.driverId)) {
      selectFanDriver(savedMoment.driverId)
    }
  }

  const inspectTelemetry = (driverId: string) => {
    selectFanDriver(driverId)
    if (telemetryLibrary && telemetryInitialSelection) {
      const selection = changeTelemetryDriver(telemetryLibrary, telemetryInitialSelection, 'a', Number(driverId))
      if (!telemetrySelectionError(telemetryLibrary, selection)) applyTelemetrySelection(selection)
    }
    setRaceView('telemetry')
    if (!onDeskViewChange) onExitRadio?.()
  }
  const canInspectTelemetry = (driverId: string) => !hideSpoilers && telemetryAvailable
    && !!telemetryLibrary?.drivers.some((driver) => driver.driver_number === Number(driverId) && driver.available && driver.laps.length)
  const recentSelectedRadio = (playing ? speed <= 2 : spectator) && !radio.activeClip ? radio.visibleClips.findLast((clip) =>
    clip.driver_id === selectedId && clip.seconds >= 0 && clip.seconds <= committedTime && committedTime - clip.seconds <= 3) : undefined
  const radioDriverId = radio.activeDriverId ?? recentSelectedRadio?.driver_id

  const openFork = useCallback(() => {
    if (!selected || !state) return
    seek(committedTime, true)
    setFork({ driverId: selected.driver_id, driverName: selected.name, seconds: committedTime })
  }, [committedTime, seek, selected, state])
  const battlePanel = fan && manifest && <BattleChart slug={slug} drivers={manifest.drivers} pair={pair}
    setPair={(next) => { setPair(next); setSelectedId(next[0]) }} seconds={committedTime}
    raceStart={raceStart ?? 0} moments={shownMoments} onSeek={(target) => seek(target, true)} hideSpoilers={fan.hideSpoilers} />
  const shownStatus = state?.track_status
    ? trackStatusLabels[state.track_status.signal.status] : 'Unconfirmed'
  const battleStatus = state?.track_status?.signal.status
  const suggestedBattle = fanEnabled && state ? closestBattle(state.drivers, battleStatus) : null
  const suggestedDrivers = suggestedBattle?.pair.map((id) => manifest?.drivers.find((entry) => entry.driver_id === id)?.acronym ?? id)
  const pairDrivers = pair.map((id) => manifest?.drivers.find((entry) => entry.driver_id === id))
  const battleGap = state ? recordedBattleGap(state.drivers[pair[0]], state.drivers[pair[1]]) : null
  const camera = theaterModes.find(({ key }) => key === theaterMode)?.camera
  const raceNotice = spectator && state ? manifest?.race_control.findLast((event) =>
    event.session_time_seconds <= committedTime && committedTime - event.session_time_seconds <= 7
    && (event.payload.flag || event.payload.category === 'SessionStatus' || event.payload.category === 'SafetyCar')) : null

  function changeTheaterMode(mode: TheaterMode) {
    setTheaterMode(mode)
    if (mode === 'battle') setAnalysisOpen(true)
    setRaceView('track')
  }

  const sessionSummary = (className: string) => <div className={className} role="region" aria-label="Session summary"
    data-session-time={state?.session_time_seconds}
    data-synced={state != null && state.session_time_seconds.toFixed(3) === requestTime.toFixed(3)}>
    <span>Lap <strong>{currentLap || '—'} / {manifest?.scheduled_laps ?? '—'}</strong></span>
    <span className="desk-flag" data-testid="track-status"
      data-status={state?.track_status?.signal.status ?? 'unconfirmed'} title={state?.track_status?.signal.message}>
      {shownStatus}
    </span>
    <span className="desk-replay-mode">{playing ? 'Playing' : 'Paused'}</span>
  </div>

  return (
    <main className={fan ? "race-desk fan-player overdrive-theater" : "race-desk"} data-radio-open={radioOpen}
      data-replay-session={slug} data-fan-details={fanDetails} data-spectator={spectator} data-theater-mode={fan ? theaterMode : undefined}>
      <div className="desk-session">
        <div className="desk-session-title">
          <h1>{title}</h1>
          <span>{fan ? 'Race Theater' : 'Race replay'}</span>
          {fan && <Button variant="link" size="xs" onClick={() => {
            if (fork) return
            const now = performance.now()
            setSeekRevision((revision) => revision + 1)
            clock.current.seek(raceStart ?? 0, now)
            clock.current.play(now)
            setTime(raceStart ?? 0)
            setPlaying(true)
          }}>Play from start</Button>}
          {!fan && raceStart != null && time < raceStart && (
            <Button variant="link" size="xs" onClick={() => seek(raceStart, true)}>Jump to race start</Button>
          )}
        </div>
        {(!spectator || raceView !== 'track' || radioOpen) && sessionSummary('desk-session-status')}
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
            {fan && !radioOpen && <div className="fan-player-nav">
              {spectator && <div className="overdrive-modes" role="group" aria-label="Theater viewing mode">
                {theaterModes.map(({ key, name, icon: Icon }) => <button type="button" key={key}
                  aria-pressed={theaterMode === key && raceView === 'track'} onClick={() => changeTheaterMode(key)}>
                  <Icon size={15} aria-hidden="true" /> {name}
                </button>)}
              </div>}
              <div className="overdrive-theater-actions">
                {spectator && <Button variant="outline" size="sm" aria-controls="overdrive-timing" aria-expanded={timingOpen}
                  onClick={() => setTimingOpen((value) => !value)}><ListOrdered aria-hidden="true" /> Timing</Button>}
                {radio.canListen && <label className="theater-live-radio"><RadioIcon size={14} aria-hidden="true" /> Live radio
                  <select aria-label="Live radio" value={radio.autoplay.everyone ? 'everyone' : radio.autoplay.selected ? 'driver' : 'off'}
                    onChange={(event) => { const mode = event.target.value
                      radio.setAutoplay({ favorite: false, important: false, selected: mode === 'driver', everyone: mode === 'everyone' }) }}>
                    <option value="off">Off</option><option value="driver">My driver</option><option value="everyone">Everyone</option>
                  </select></label>}
                <Button variant="outline" size="sm" disabled={Boolean(fork)} aria-pressed={fanDetails}
                  onClick={() => { setFanDetails((value) => !value); setRaceView('track') }}>
                  {fanDetails ? 'Back to Theater' : 'Engineer mode'}
                </Button>
              </div>
            </div>}
            {radioOpen && <div className="apex-radio-workspace"><RadioCenter radio={radio} sessionSlug={slug} duration={manifest.duration_seconds} onSeek={(seconds) => seek(seconds, true)}
              onInspectDriver={inspectTelemetry} canInspectDriver={canInspectTelemetry} /></div>}
            <div className="desk-grid" data-mobile-detail={mobileDetail} data-timing-open={timingOpen} hidden={radioOpen}>
              <div className="desk-mobile-detail" role="group" aria-label="Race details">
                <button type="button" aria-pressed={mobileDetail === 'timing'} onClick={() => setMobileDetail('timing')}>Timing</button>
                <button type="button" aria-pressed={mobileDetail === 'control'} onClick={() => setMobileDetail('control')}>Race control</button>
              </div>
              <section
                className="timing-panel panel"
                aria-label="Timing tower"
                id={fan ? 'overdrive-timing' : undefined}
                data-session-time={state?.session_time_seconds}
              >
                <div className="panel-heading">
                  <h2>Timing tower</h2>
                  <span className="desk-muted">{ranked.length} drivers</span>
                </div>
                <div className="timing-head">
                  <span>Pos</span>
                  <span>Driver</span>
                  <select aria-label="Timing gap metric" className="apex-timing-metric" value={timingMetric} onChange={(event) => setTimingMetric(event.target.value === 'interval' ? 'interval' : 'gap')}>
                    <option value="gap">Gap</option><option value="interval">Interval</option>
                  </select>
                  <span>Tyre</span>
                </div>
                <div className="timing-list">
                  {ranked.map((driver) => {
                    const s = state?.drivers[driver.driver_id]
                    const active = selectedId === driver.driver_id
                    return (
                      <motion.button
                        layout={playing && animateRanks ? "position" : false}
                        layoutDependency={s?.position}
                        transition={{ layout: apexMotion.position }}
                        key={driver.driver_id}
                        type="button"
                        onClick={() => selectFanDriver(driver.driver_id)}
                        aria-pressed={active}
                        aria-label={`${driver.acronym} ${driver.name}, position ${s?.position ?? 'unavailable'}, ${s?.tyre_compound?.toLowerCase() ?? 'unknown'} tyres`}
                        className={`timing-row${active ? ' active' : ''}${radioDriverId === driver.driver_id ? ' apex-transmitting' : ''}`}
                        style={
                          {
                            '--driver-color': safeColor(driver.team_color),
                          } as React.CSSProperties
                        }
                      >
                        <span className="pos">{s?.position ?? '—'}{rankChanges[driver.driver_id] && (
                          <span className="timing-pos-change" data-direction={rankChanges[driver.driver_id] > 0 ? 'up' : 'down'}
                            title={`Position change ${rankChanges[driver.driver_id]}`}>{rankChanges[driver.driver_id] > 0 ? '▲' : '▼'}</span>
                        )}</span>
                        <span className="driver-cell">
                          <b>{driver.acronym}</b>{favoriteId === driver.driver_id && <Star size={10} aria-label="Favorite driver" />}{radioDriverId === driver.driver_id && <RadioIcon size={11} aria-label={radio.activeDriverId ? "On team radio" : "Published radio marker"} />}
                          <small title={driver.team}>{driver.team}</small>
                        </span>
                        <span className="gap">
                          {s?.position === 1
                            ? 'LEADER'
                            : gapLabel(
                                timingMetric === 'interval' ? s?.interval_ahead_seconds : s?.gap_to_leader_seconds,
                                timingMetric === 'interval' ? s?.interval_ahead_text : s?.gap_to_leader_text,
                              )}
                        </span>
                        <span
                          className={`tyre ${s?.tyre_compound?.toLowerCase() ?? ''}`}
                        >
                          {s?.tyre_compound?.[0] ?? '—'}
                        </span>
                      </motion.button>
                    )
                  })}
                </div>
                <div className="panel-note">
                  Position: latest provider observation · gaps may expire
                </div>
              </section>
              <Tabs key={fan?.hideSpoilers ? 'hidden-outcomes' : fan ? 'fan' : 'desk'} value={fan?.hideSpoilers ? "track" : raceView} onValueChange={setRaceView} className="desk-display">
                <TabsList variant="line" aria-label="Race view">
                  <TabsTrigger value="track">{fan ? 'Circuit' : 'Track'}</TabsTrigger>
                  {(!fan || (fanDetails && !fan.hideSpoilers)) && <TabsTrigger value="trace">Race trace</TabsTrigger>}
                  {(!fan || !fan.hideSpoilers) && <TabsTrigger value="telemetry">Compare laps</TabsTrigger>}
                </TabsList>
                <TabsContent value="track" className="desk-display-body desk-track-view" data-theater-stage={spectator}
                  data-stage-view={threeDimensional ? '3d' : '2d'}>
                  <Button variant="outline" size="sm" className="desk-map-toggle"
                    aria-pressed={threeDimensional} onClick={() => { setThreeDFailure(false); setThreeDimensional((value) => !value) }}>
                    {threeDimensional ? 'Show 2D map' : 'Open 3D view'}
                  </Button>
                  {(threeDFailure || (threeDimensional && motionTrack.ready && !motionTrack.data)) && <p role="status" className="fan-3d-notice">3D is unavailable on this device. The replay is showing the 2D circuit.</p>}
                  {threeDimensional && !motionTrack.ready ? <p className="circuit3d-loading" role="status">Loading race motion…</p>
                    : threeDimensional && motionTrack.data ? <Circuit3D motion={motionTrack.data} drivers={manifest.drivers} season={manifest.session.season}
                      driverStates={state?.drivers ?? {}} selectedId={selectedId} radioDriverId={radioDriverId} playing={playing && active}
                      getSeconds={getSeconds} seconds={time} seekRevision={seekRevision} onUnavailable={fallback3D}
                      trackStatus={state?.track_status?.signal.status} wet={state?.weather?.values.rainfall ?? false}
                      requestedCamera={spectator ? camera : undefined} battlePair={spectator ? pair : undefined} onSelectDriver={selectFanDriver} />
                    : <TrackMap manifest={manifest} state={state} motion={motionTrack.data} getSeconds={getSeconds} seekRevision={frame?.revision ?? 0}
                      playing={playing && active} selectedId={selectedId} onSelect={selectFanDriver} radioDriverId={radioDriverId} />}
                  {spectator && <>
                    <div className="overdrive-stage-cut" ref={stageRef} aria-hidden="true" />
                    {sessionSummary('desk-session-status overdrive-scorebug')}
                    <div className="overdrive-race-notice" aria-live="polite">
                      {raceNotice && <div key={raceNotice.event_id} className="overdrive-race-message">
                        <FlagTriangleRight size={15} aria-hidden="true" />
                        <p><small>Race control</small><strong>{raceNotice.payload.message}</strong></p>
                      </div>}
                    </div>
                    <div className="overdrive-driver-overlay" style={{ '--driver-accent': safeColor(selected?.team_color ?? '') } as CSSProperties}>
                      {theaterMode === 'battle' ? <div className="overdrive-duel" data-session-time={state?.session_time_seconds}>
                        <span>{pairDrivers[0]?.acronym ?? '—'} <small>vs</small> {pairDrivers[1]?.acronym ?? '—'}</span>
                        {battleGap === null ? <p>Waiting for comparable timing</p>
                          : Math.abs(battleGap) < .05 ? <p>Level on timing</p>
                          : <p><strong>{Math.abs(battleGap).toFixed(3)} s</strong> · {pairDrivers[battleGap > 0 ? 0 : 1]?.acronym} ahead</p>}
                      </div> : <div className="overdrive-driver-lower-third" key={selectedId}>
                        <span className="overdrive-race-number">{selected?.number ?? '—'}</span>
                        <div><span>{selected?.team ?? 'Driver unavailable'}</span><strong>{selected?.name ?? 'Select a driver'}</strong></div>
                        {current?.position && <strong className="overdrive-position">P{current.position}</strong>}
                      </div>}
                      <div className="overdrive-driver-actions">
                        <select aria-label="Follow driver" value={selectedId ?? ''} onChange={(event) => selectFanDriver(event.target.value)}>
                          {!selectedId && <option value="" disabled>Select a driver</option>}
                          {manifest.drivers.map((driver) => <option value={driver.driver_id} key={driver.driver_id}>{driver.name}</option>)}
                        </select>
                        {theaterMode === 'focus' && selectedId && canInspectTelemetry(selectedId) && <Button variant="outline" size="xs"
                          onClick={() => inspectTelemetry(selectedId)}>Driver telemetry</Button>}
                        {theaterMode === 'focus' && <span>{[current?.tyre_compound?.toLowerCase(), current?.last_lap_seconds && lapLabel(current.last_lap_seconds)].filter(Boolean).join(' · ')}</span>}
                      </div>
                    </div>
                  </>}
                  {active && !radioOpen && <RadioOverlay radio={radio} />}
                  {active && recentSelectedRadio && <div className="apex-radio-sighting">
                    <RadioIcon size={15} aria-hidden="true" />
                    <strong>{recentSelectedRadio.acronym}</strong>
                    <span>Team radio{recentSelectedRadio.lap ? ` · Lap ${recentSelectedRadio.lap}` : ''}</span>
                    {radioAudioUrl(recentSelectedRadio) && <button type="button" onClick={() => radio.playClip(recentSelectedRadio.id)}
                      aria-label={`Listen to ${recentSelectedRadio.acronym} radio`}>Listen</button>}
                    <time>{secondsLabel(recentSelectedRadio.seconds)}</time>
                  </div>}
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
                  {active && <WinOdds slug={slug} drivers={manifest.drivers} seconds={state?.session_time_seconds ?? 0}
                    hideFuture={hideSpoilers} moments={moments} onSeek={(target) => seek(target, true)} />}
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
                      key={telemetryRequest.revision}
                      library={telemetryLibrary}
                      initialSelection={telemetryRequest.selection ?? telemetryInitialSelection}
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
                    {selected && <Button className="apex-favorite" variant="outline" size="sm"
                      aria-pressed={favoriteId === selectedId} onClick={() => {
                        const next = favoriteId === selectedId ? null : selectedId
                        saveFavorite(slug, next)
                        setFavoriteId(next)
                      }}><Star size={14} fill={favoriteId === selectedId ? 'currentColor' : 'none'} />
                      {favoriteId === selectedId ? 'Favorite driver' : 'Set as favorite'}</Button>}
                    <div className="driver-metrics">
                      <div>
                        <span>Position</span>
                        <strong>{current?.position ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Gap to leader</span>
                        <strong>{current?.position === 1 ? 'Leader' : gapLabel(current?.gap_to_leader_seconds, current?.gap_to_leader_text)}</strong>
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
                      <Button ref={forkButton} size="sm" onClick={openFork} disabled={!selected || !state}>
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
                    <div className="apex-event-filters" role="group" aria-label="Race event categories">
                      {(['all', 'flags', 'other'] as const).map((filter) => <button key={filter} type="button"
                        aria-pressed={eventFilter === filter} onClick={() => setEventFilter(filter)}>
                        {{ all: 'All', flags: 'Flags', other: 'Messages' }[filter]}
                      </button>)}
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
                      changes={fan?.hideSpoilers ? manifest.weather_changes.filter((event) => event.session_time_seconds <= committedTime) : manifest.weather_changes}
                      onSeek={(seconds) => seek(seconds, true)}
                    />
                  </details>
                </>}
              </aside>
            </div>
            {active && !radioOpen && mobile && fork && <Sheet open onOpenChange={(open) => { if (!open) closeFork() }}>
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
                  <span className="apex-transport-label" title="Replay keyboard shortcuts">J · −10s / K · Play / L · +10s</span><label className="apex-marker-filter"><span className="sr-only">Timeline markers</span><select value={markerFilter} onChange={(event) => setMarkerFilter(event.target.value as typeof markerFilter)}>
                    <option value="all">All markers</option><option value="radio">Radio</option><option value="flags">Flags</option><option value="pits">Pit stops</option><option value="control">Race messages</option>
                  </select></label><span>{secondsLabel(manifest.duration_seconds)}</span>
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
                <ReplayEventMarkers duration={manifest.duration_seconds} onSeek={seconds => seek(seconds, true)} markers={[
                  ...manifest.race_control.filter(event =>
                    (markerFilter === 'all' || (markerFilter === 'flags' && event.payload.flag) || (markerFilter === 'control' && !event.payload.flag))
                    && (!hideSpoilers || event.session_time_seconds <= committedTime)).map(event => ({
                      id: event.event_id, seconds: event.session_time_seconds, kind: event.payload.flag ? 'flag' as const : 'message' as const,
                      label: `Seek to ${event.payload.flag ? 'flag' : 'race message'} at ${secondsLabel(event.session_time_seconds)}`, detail: event.payload.message,
                    })),
                  ...(manifest.pit_markers ?? []).filter(event =>
                    (markerFilter === 'all' || markerFilter === 'pits') && event.driver_id === selectedId
                    && (!hideSpoilers || event.seconds <= committedTime)).map(event => ({
                      id: event.event_id, seconds: event.seconds, kind: 'pit' as const,
                      label: `Selected driver pit stop on lap ${event.lap}`, detail: `Pit stop at ${secondsLabel(event.seconds)}`,
                    })),
                ]} />
                {(markerFilter === 'all' || markerFilter === 'radio') && <RadioTimelineMarkers radio={radio} duration={manifest.duration_seconds} onSeek={(seconds) => seek(seconds, true)} />}
              </div>
            </section>
            {fan && !radioOpen && <div className="overdrive-theater-shelf">
              <div className="overdrive-shelf-toolbar">
                <div className="fan-moment-step" role="group" aria-label="Change race moment">
                  <Button variant="outline" size="sm" disabled={!previousMoment} onClick={() => previousMoment && playMoment(previousMoment)}><ChevronLeft /> Previous moment</Button>
                  <Button variant="outline" size="sm" disabled={!nextMoment} onClick={() => nextMoment && playMoment(nextMoment)}>Next moment <ChevronRight /></Button>
                </div>
                <section className="fan-saved-moment" aria-label="Saved race moment">
                  <Button variant="outline" size="sm" disabled={!state || Boolean(fork)} onClick={saveCurrentMoment}>
                    <Bookmark aria-hidden="true" /> {canReturnToMoment ? 'Update saved moment' : 'Save moment'}
                  </Button>
                  {canReturnToMoment && <Button variant="outline" size="sm" disabled={Boolean(fork)} onClick={returnToMoment}>
                    Return to {secondsLabel(savedMoment.seconds)}
                  </Button>}
                </section>
              </div>
              <details className="overdrive-moments">
                <summary>Key moments</summary>
                <div className="fan-player-moments">
                  {keyMoments.map((moment) => <button type="button" key={moment.id} onClick={() => playMoment(moment)}>
                    <span>{moment.lap ? `Lap ${moment.lap}` : 'Finish'}</span><strong>{moment.title}</strong><Play size={14} aria-hidden="true" />
                  </button>)}
                  {!keyMoments.length && <p>Moments appear as the race unfolds.</p>}
                </div>
              </details>
              <section className="overdrive-analysis" aria-label="Race analysis">
                <Button variant="outline" size="sm" aria-controls="overdrive-race-analysis" aria-expanded={analysisOpen}
                  onClick={() => setAnalysisOpen((value) => !value)}>Battle and tyre details</Button>
                {analysisOpen && <div className="overdrive-analysis-body" id="overdrive-race-analysis">
                  <section className="fan-battle-suggestion" aria-label="Closest battle" data-session-time={state?.session_time_seconds}>
                    <h2>Closest battle</h2>
                    {suggestedBattle && suggestedDrivers ? <>
                      <Button variant="outline" size="sm" onClick={() => {
                        setPair(suggestedBattle.pair)
                        setSelectedId(suggestedBattle.pair[0])
                        changeTheaterMode('battle')
                      }}>Follow {suggestedDrivers.join(' vs ')}</Button>
                      <p><strong>{suggestedBattle.interval.toFixed(3)} s</strong> recorded interval{battleStatus === 'running_unknown' && '. Flag status unconfirmed.'}</p>
                    </> : <p>{battleStatus === 'green' || battleStatus === 'running_unknown'
                      ? 'No eligible pair within 1.5 seconds.' : 'Available during running race conditions.'}</p>}
                  </section>
                  {active && <WinOdds slug={slug} drivers={manifest.drivers} seconds={state?.session_time_seconds ?? 0}
                    hideFuture={hideSpoilers} moments={moments} onSeek={(target) => seek(target, true)} />}
                  {battlePanel}
                  <BattleTyres drivers={manifest.drivers} pair={pair} stints={state?.drivers ?? {}}
                    laps={manifest.scheduled_laps} moments={shownMoments} onSeek={(target) => seek(target, true)} />
                </div>}
              </section>
            </div>}
          </>
        )}
    </main>
  )
}
