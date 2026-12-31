import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, CalendarDays, Car, Flag, Gamepad2, Gauge, Ghost, Home, Menu, Radio, Search, Timer, Trophy, Users, Wrench, type LucideIcon } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { request } from '@/lib/lab'
import { short, type SeasonIndex } from '@/lib/season'
import './SiteNav.css'

const links = [['/season', 'Season'], ['/archive', 'Replays'], ['/grid', 'Drivers'], ['/constructors', 'Teams'], ['/play', 'Games'], ['/forecast', 'Forecast'], ['/race-control', 'Race Control']] as const
/** Pages that belong under a menu entry although their address differs. */
const owners: Record<string, string> = { results: 'season', race: 'archive', predict: 'play', lights: 'play', pitwall: 'play', ghost: 'play', simulator: 'play' }
const section = (path: string) => { const first = path.split('/')[1]; return `/${owners[first] ?? first}` }

type Entry = { to: string; name: string; hint: string; icon: LucideIcon; group: string }
const pages: Entry[] = [
  { to: '/', name: 'Home', hint: 'Latest race and title fight', icon: Home, group: 'Watch' },
  { to: '/season', name: 'Season', hint: 'Standings, calendar and race reports', icon: Trophy, group: 'Watch' },
  { to: '/archive', name: 'Replays', hint: 'Watch full races in 3D', icon: CalendarDays, group: 'Watch' },
  { to: '/race/monza-2025/watch?radio=1', name: 'Team radio', hint: 'Messages from the Monza race', icon: Radio, group: 'Watch' },
  { to: '/grid', name: 'Drivers', hint: 'Profiles and race results', icon: Users, group: 'Watch' },
  { to: '/constructors', name: 'Teams', hint: 'Every constructor', icon: Car, group: 'Watch' },
  { to: '/predict', name: 'Beat the model', hint: 'Pick the podium of a past race', icon: Trophy, group: 'Play' },
  { to: '/lights', name: 'Lights out', hint: 'Test your start reaction', icon: Timer, group: 'Play' },
  { to: '/pitwall', name: 'Pit Wall', hint: 'Make the real pit-stop calls', icon: Flag, group: 'Play' },
  { to: '/ghost', name: 'Ghost Car', hint: 'Race two laps against each other', icon: Ghost, group: 'Play' },
  { to: '/simulator', name: 'Simulator', hint: 'Change a race and run it again', icon: Gauge, group: 'Play' },
  { to: '/forecast', name: 'Forecast', hint: 'Race odds and how good they are', icon: BarChart3, group: 'Analyse' },
  { to: '/race-control', name: 'Race Control', hint: 'Timing, map and race messages', icon: Wrench, group: 'Analyse' },
  { to: '/race-control?view=telemetry', name: 'Telemetry', hint: 'Compare laps corner by corner', icon: BarChart3, group: 'Analyse' },
  { to: '/race-control?analysis=strategy', name: 'Strategy Lab', hint: 'Compare tyre plans', icon: Wrench, group: 'Analyse' },
  { to: '/race-control?analysis=research', name: 'Research', hint: 'Models and experiments', icon: BarChart3, group: 'Analyse' },
]
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** All pages and races in one searchable list. */
function Palette({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [seasons, setSeasons] = useState<SeasonIndex>([])
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const controller = new AbortController()
    request<SeasonIndex>('/api/v1/seasons', controller.signal).then(setSeasons).catch(() => { /* Pages still work without races. */ })
    return () => { controller.abort(); element?.close() }
  }, [])
  const found = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean)
    if (!words.length) return pages
    const races = seasons.flatMap(({ year, races }) => races.flatMap((race): Entry[] => [
      { to: `/results/${race.key}`, name: `${short(race.name)} ${year}`, hint: `Race report · ${race.circuit}, ${race.country}`, icon: Flag, group: 'Races' },
      ...(race.replay ? [{ to: `/race/${race.replay}/watch`, name: `${short(race.name)} ${year} replay`, hint: `Full race in 3D · ${race.circuit}`, icon: CalendarDays, group: 'Races' }] : [])]))
    return [...pages, ...races].filter((entry) => { const text = plain(`${entry.name} ${entry.hint}`); return words.every((word) => text.includes(word)) }).slice(0, 24)
  }, [query, seasons])
  const index = Math.min(active, found.length - 1)
  useEffect(() => { document.getElementById(`palette-${index}`)?.scrollIntoView({ block: 'nearest' }) }, [index])
  const go = (entry?: Entry) => { if (entry) { onClose(); navigate(entry.to) } }
  return <dialog ref={dialog} className="palette" aria-label="Menu and search" onCancel={(event) => { event.preventDefault(); onClose() }}
    onClick={(event) => { if (event.target === dialog.current) onClose() }}>
    <div className="palette-box">
      <div className="palette-search"><Search size={19} aria-hidden />
        <input autoFocus role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={found.length ? `palette-${index}` : undefined}
          aria-label="Search pages and races" placeholder="Search a page or race, like Monaco 2024" value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0) }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index + 1) % Math.max(1, found.length)) }
            else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index - 1 + found.length) % Math.max(1, found.length)) }
            else if (event.key === 'Enter') go(found[index])
          }} />
        <button type="button" onClick={onClose}>Close</button></div>
      <ul id="palette-list" role="listbox" aria-label="Results">{found.map((entry, i) => <li key={`${entry.to}${entry.name}`} role="presentation">
        {entry.group !== found[i - 1]?.group && <h2>{entry.group}</h2>}
        <a id={`palette-${i}`} role="option" aria-selected={i === index} href={entry.to} tabIndex={-1} style={{ animationDelay: `${Math.min(i, 14) * 18}ms` }}
          onPointerMove={() => setActive(i)} onClick={(event) => { if (event.ctrlKey || event.metaKey) return; event.preventDefault(); go(entry) }}>
          <entry.icon size={18} aria-hidden /><strong>{entry.name}</strong><small>{entry.hint}</small></a>
      </li>)}</ul>
      {!found.length && <p role="status">Nothing matches. Try a country, a circuit or a year.</p>}
    </div>
  </dialog>
}

const openMenu = () => window.dispatchEvent(new Event('f1lab:menu'))

/** Mounted once for the whole app: the menu, its shortcut, the phone bar and the page wipe. */
export function SiteChrome() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const [visit, setVisit] = useState({ pathname, count: 0 })
  if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 })
  useEffect(() => {
    const show = () => setOpen(true)
    const key = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); show() } }
    window.addEventListener('f1lab:menu', show)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('f1lab:menu', show); window.removeEventListener('keydown', key) }
  }, [])
  const here = section(pathname)
  const working = pathname.startsWith('/race-control') || pathname.endsWith('/watch')
  return <>
    {visit.count > 0 && <div key={visit.count} className="page-wipe" aria-hidden><i /><i /><i /></div>}
    {!working && <nav className="phone-bar" aria-label="Main">
      {([['/', 'Home', Home], ['/season', 'Season', Trophy], ['/archive', 'Replays', CalendarDays], ['/play', 'Games', Gamepad2]] as const).map(([to, name, Icon]) =>
        <Link key={to} to={to} aria-current={here === to ? 'page' : undefined}><Icon size={20} aria-hidden />{name}</Link>)}
      <button type="button" onClick={openMenu}><Menu size={20} aria-hidden />More</button>
    </nav>}
    {open && <Palette onClose={() => setOpen(false)} />}
  </>
}

export function MenuButton() {
  return <button type="button" className="menu-button" onClick={openMenu} aria-label="Open menu and search"><Search size={16} aria-hidden /><span>Search</span><kbd>Ctrl K</kbd></button>
}

export function SiteHeader() {
  const here = section(useLocation().pathname)
  return <header className="site-header">
    <Link className="overdrive-wordmark" to="/" aria-label="F1LAB home">F1<span>LAB</span></Link>
    <nav aria-label="Explore F1LAB">{links.map(([to, name]) => <Link key={to} to={to} aria-current={here === to ? 'page' : undefined}>{name}</Link>)}</nav>
    <MenuButton />
  </header>
}
