import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { ExternalLink, Headphones, Pause, Play, Radio, Search, SkipBack, SkipForward, TimerReset } from 'lucide-react'
import type { RadioClip } from './radio-api'
import { radioCategory, radioColor, radioTime } from './radio-labels'
import { isImportant, MAX_RADIO_AUTOPLAY_SPEED, radioAudioUrl, radioChronological, type RadioFilters } from './radio-policy'
import type { RadioController } from './useRadio'
import { RadioOverlay } from './RadioOverlay'
import { RadioTimelineMarkers } from './RadioTimelineMarkers'
import './radio.css'

const sourceUrl = 'https://openf1.org/docs/#team-radio'
const postRacePodcasts: Partial<Record<string, string>> = {
  'monza-2025': 'https://www.formula1.com/en/latest/article/f1-nation-verstappens-dominance-mclaren-team-orders-and-the-tifosi-on-fine.1ca678ALEZ6EZSogRU70vh',
  'brazil-2024': 'https://www.formula1.com/en/latest/article/f1-nation-how-max-verstappen-drove-like-senna-and-schumacher-in-hall-of-fame.7bAOrxtsbp8zdBNbtWPNPv',
  'monaco-2023': 'https://www.formula1.com/en/latest/article/f1-nation-magic-max-awesome-alonso-and-outstanding-ocon-its-our-monaco-gp.1vCvRf35vLakEF5RV9386D.1vCvRf35vLakEF5RV9386D',
}

function RadioRow({
  clip, radio, duration, onSeek,
}: {
  clip: RadioClip
  radio: RadioController
  duration: number
  onSeek: (seconds: number) => void
}) {
  const loaded = radio.activeClip?.id === clip.id
  const playing = loaded && ['playing', 'loading'].includes(radio.playback.status)
  const seekable = clip.seconds >= 0 && clip.seconds <= duration
  const related = clip.related_seconds
  const relatedSeekable = related != null && related >= 0 && related <= duration
  return (
    <li className="apex-radio-row" data-radio-id={clip.id} data-radio-active={playing} data-radio-loaded={loaded}
      style={{ '--radio-team': radioColor(clip.team_color) } as CSSProperties}>
      <div className="apex-radio-row-driver">
        <strong>{clip.acronym}</strong>
        <div><span>{clip.driver_name}</span>{clip.team ? <small>{clip.team}</small> : null}</div>
      </div>
      <div className="apex-radio-row-context">
        <p><strong>{radioCategory(clip.category)}</strong>{isImportant(clip, radio.filters.importanceThreshold) ? <span className="apex-radio-important">Important</span> : null}</p>
        {clip.lap ? <small>Lap {clip.lap}{clip.position ? ` · P${clip.position}` : ''}</small> : null}
        {clip.category !== 'unclassified' && clip.reason ? <small>{clip.reason}</small> : null}
        {relatedSeekable ? (
          <button className="apex-radio-context-jump" type="button" onClick={() => onSeek(related)}>
            Race context at {radioTime(related)}
          </button>
        ) : null}
      </div>
      <div className="apex-radio-row-actions">
        {seekable ? (
          <button type="button" onClick={() => onSeek(clip.seconds)}
            aria-label={`Seek to ${clip.acronym} radio at ${radioTime(clip.seconds)}`} title="Seek replay">
            <TimerReset size={13} aria-hidden /><time>{radioTime(clip.seconds)}</time>
          </button>
        ) : <span title="Outside the replay window">{radioTime(clip.seconds)} <small>{clip.seconds < 0 ? 'Before replay' : 'After replay'}</small></span>}
        {radioAudioUrl(clip) ? (
          <button type="button" onClick={() => playing ? radio.pauseClip() : radio.playClip(clip.id, true)}
            aria-label={`${playing ? 'Pause' : 'Play'} ${clip.acronym} radio at ${radioTime(clip.seconds)}`}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          </button>
        ) : <small className="apex-radio-metadata">{clip.availability === 'missing_reference' ? 'Audio unavailable' : 'Metadata only'}</small>}
      </div>
    </li>
  )
}

export function RadioCenter({ radio, sessionSlug, duration, onSeek, onInspectDriver, canInspectDriver }: {
  radio: RadioController
  sessionSlug: string
  duration: number
  onSeek: (seconds: number) => void
  onInspectDriver?: (id: string) => void
  canInspectDriver?: (id: string) => boolean
}) {
  const [zoomMinutes, setZoomMinutes] = useState(2)
  const [playableOnly, setPlayableOnly] = useState(false)
  const { filters, setFilters, visibleClips, filteredClips, followedId, feed } = radio
  const queue = useMemo(() => filteredClips.filter((clip) => radioAudioUrl(clip) !== null), [filteredClips])
  const { activeClip } = radio
  const previous = activeClip ? queue.findLast((clip) => radioChronological(clip, activeClip) < 0) : undefined
  const next = activeClip ? queue.find((clip) => radioChronological(clip, activeClip) > 0) : queue.find((clip) => clip.seconds >= radio.seconds) ?? queue[0]
  const shownClips = playableOnly ? queue : filteredClips
  const nearby = radio.hideSpoilers
    ? shownClips.findLast((clip) => clip.seconds >= 0 && clip.seconds <= Math.min(radio.seconds, duration))
    : shownClips.find((clip) => clip.seconds >= Math.max(0, radio.seconds) && clip.seconds <= duration)
  const { drivers, teams, categories, importantCount, followedCount, playableCount } = useMemo(() => {
    const drivers = new Map<string, string>()
    const teamNames = new Set<string>()
    const categoryNames = new Set<string>()
    let importantCount = 0
    let followedCount = 0
    let playableCount = 0
    for (const clip of visibleClips) {
      drivers.set(clip.driver_id, clip.acronym)
      if (clip.team) teamNames.add(clip.team)
      if (clip.category) categoryNames.add(clip.category)
      if (isImportant(clip, filters.importanceThreshold)) importantCount += 1
      if (clip.driver_id === followedId) followedCount += 1
      if (radioAudioUrl(clip)) playableCount += 1
    }
    return {
      drivers: [...drivers.entries()].sort((a, b) => a[1].localeCompare(b[1])),
      teams: [...teamNames].sort(),
      categories: [...categoryNames].sort(),
      importantCount, followedCount, playableCount,
    }
  }, [visibleClips, followedId, filters.importanceThreshold])
  const modes: { value: RadioFilters['mode']; label: string; count: number }[] = [
    { value: 'all', label: 'All radio', count: visibleClips.length },
    { value: 'important', label: 'Important', count: importantCount },
    { value: 'driver', label: 'My driver', count: followedCount },
  ]
  const updateFilter = <Key extends keyof RadioFilters>(key: Key, value: RadioFilters[Key]) =>
    setFilters((filter) => ({ ...filter, [key]: value }))
  const zoomSpan = zoomMinutes * 60
  const zoomStart = Math.min(Math.floor(radio.seconds / zoomSpan) * zoomSpan, Math.max(0, duration - zoomSpan))
  const zoomEnd = Math.min(zoomStart + zoomSpan, duration)
  const hasZoomMarkers = shownClips.some((clip) => clip.seconds >= zoomStart && clip.seconds <= zoomEnd)
  const emptyFilters = !filters.search && !filters.driver && !filters.team && !filters.category && !filters.importance
  const podcast = !radio.hideSpoilers ? postRacePodcasts[sessionSlug] : undefined

  return (
    <section className="apex-radio-center" aria-label="Radio center" data-testid="radio-center">
      <header className="apex-radio-head">
        <div className="radio-head-copy">
          <h2>Team radio</h2>
          <a href={sourceUrl} target="_blank" rel="noreferrer">
            {feed?.source ?? 'OpenF1'} source <ExternalLink size={12} aria-hidden />
          </a>
        </div>
        {feed?.status === 'available' && <p className="apex-radio-coverage">
          <strong>{radio.hideSpoilers ? `${visibleClips.length} revealed` : `${visibleClips.length} published`}</strong>
          <span>{playableCount} playable</span>
          {!radio.hideSpoilers && feed.coverage.rejected > 0 && <span>{feed.coverage.rejected} unusable</span>}
        </p>}
      </header>
      {radio.loading ? <p className="apex-radio-notice" role="status">Loading team radio…</p> : null}
      {radio.error ? <div className="apex-radio-notice" role="status">
        {radio.error} <button type="button" onClick={radio.retry}>Retry</button>
      </div> : null}
      {feed && feed.status !== 'available' ? (
        <div className="apex-radio-notice">
          <strong>{feed.status === 'empty' ? 'No published radio' : 'Radio feed unavailable'}</strong>
          {feed.coverage.reason ? <p>{feed.coverage.reason}</p> : null}
        </div>
      ) : null}
      {feed?.status === 'available' ? (
        <div className="radio-listening-layout">
          <section className="radio-listening-deck" aria-labelledby="radio-listening-title">
            <div className="radio-cover-art" aria-hidden="true"
              style={{ '--radio-team': activeClip ? radioColor(activeClip.team_color) : '#ff5a50' } as CSSProperties}>
              <Radio size={76} strokeWidth={1.35} />
            </div>
            <div className="radio-listening-content">
              <h3 id="radio-listening-title">{activeClip ? 'Now listening' : playableCount ? 'Listen to team radio' : 'Race radio log'}</h3>
              {activeClip ? <RadioOverlay radio={radio} keepEpisode /> : <p className="radio-listening-context">
                {playableCount ? (queue.length ? 'Play an exchange or listen in race order.' : 'No recordings match these filters.')
                  : radio.hideSpoilers && visibleClips.length === 0 ? 'Exchanges appear as the replay reaches them.'
                    : 'Message times are available, but the recordings are not switched on.'}
              </p>}
              {playableCount > 0 && <div className="radio-listening-navigation" role="group" aria-label="Radio queue controls">
                {activeClip ? <>
                  <button type="button" disabled={!previous} onClick={() => previous && radio.playClip(previous.id, true)}>
                    <SkipBack size={16} aria-hidden />Previous clip
                  </button>
                  <button type="button" disabled={!next} onClick={() => next && radio.playClip(next.id, true)}>
                    Next clip<SkipForward size={16} aria-hidden />
                  </button>
                </> : <button type="button" disabled={!next} onClick={() => next && radio.playClip(next.id, true)}>
                  <Play size={15} aria-hidden />Start listening
                </button>}
                <span>{queue.length} in listening queue</span>
              </div>}
              {activeClip && canInspectDriver?.(activeClip.driver_id) && onInspectDriver &&
                <button type="button" className="radio-inspect-driver" onClick={() => onInspectDriver(activeClip.driver_id)}>Compare driver telemetry</button>}
              {!activeClip && playableCount === 0 && nearby &&
                <button className="radio-nearby-chapter" type="button" onClick={() => onSeek(nearby.seconds)}
                  aria-label={`Jump to ${nearby.driver_name} radio at ${radioTime(nearby.seconds)}`}>
                  <TimerReset size={17} aria-hidden />
                  <span>{radio.hideSpoilers ? 'Latest revealed exchange' : 'Next exchange on the replay'}<strong>{nearby.driver_name}</strong></span>
                  <time>{radioTime(nearby.seconds)}</time>
                </button>}
              {!radio.hideSpoilers && playableCount === 0 && feed.coverage.reason &&
                <details className="radio-coverage-note"><summary>Recording coverage</summary><p>{feed.coverage.reason}</p></details>}
              {podcast && <a className="radio-post-race" href={podcast} target="_blank" rel="noreferrer">
                <Headphones size={19} aria-hidden />
                <span><strong>Post-race podcast</strong><small>F1 Nation on Formula1.com · contains spoilers</small></span>
                <ExternalLink size={15} aria-hidden />
              </a>}
            </div>
          </section>
          <section className="radio-listening-queue" aria-labelledby="radio-queue-title">
            <div className="radio-queue-heading">
              <h3 id="radio-queue-title">Exchanges</h3>
              <label><input type="checkbox" checked={playableOnly} onChange={(event) => setPlayableOnly(event.target.checked)} />Playable only</label>
            </div>
            <div className="apex-radio-modes" role="group" aria-label="Radio feed">
              {modes.map(({ value, label, count }) => (
                <button type="button" key={value} aria-pressed={filters.mode === value}
                  onClick={() => updateFilter('mode', value)}>
                  {label}<span>{count}</span>
                </button>
              ))}
            </div>
            <div className="apex-radio-filters">
              <label className="apex-radio-search">
                <Search size={14} aria-hidden />
                <input type="search" aria-label="Search radio metadata" placeholder="Search drivers or race context"
                  value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} />
              </label>
              <div className="apex-radio-selects">
                <select aria-label="Filter radio by driver" value={filters.driver}
                  onChange={(event) => updateFilter('driver', event.target.value)}>
                  <option value="">Any driver</option>
                  {filters.driver && !drivers.some(([id]) => id === filters.driver) ? <option value={filters.driver}>Filtered driver</option> : null}
                  {drivers.map(([id, acronym]) => <option key={id} value={id}>{acronym}</option>)}
                </select>
                <select aria-label="Filter radio by team" value={filters.team}
                  onChange={(event) => updateFilter('team', event.target.value)}>
                  <option value="">Any team</option>
                  {filters.team && !teams.includes(filters.team) ? <option value={filters.team}>Filtered team</option> : null}
                  {teams.map((team) => <option key={team} value={team}>{team}</option>)}
                </select>
                <select aria-label="Filter radio by importance" value={filters.importance}
                  onChange={(event) => updateFilter('importance', event.target.value as RadioFilters['importance'])}>
                  <option value="">Any importance</option>
                  <option value="important">Important</option>
                  <option value="routine">Routine</option>
                </select>
                <select aria-label="Filter radio by category" value={filters.category}
                  onChange={(event) => updateFilter('category', event.target.value)}>
                  <option value="">Any category</option>
                  {filters.category && !categories.includes(filters.category) ? <option value={filters.category}>Filtered category</option> : null}
                  {categories.map((category) => <option key={category} value={category}>{radioCategory(category)}</option>)}
                </select>
              </div>
            </div>
            <details className="apex-radio-zoom">
              <summary>Zoom radio timeline</summary>
              <div className="apex-radio-zoom-range">
                <select aria-label="Radio timeline zoom" value={zoomMinutes}
                  onChange={(event) => setZoomMinutes(Number(event.target.value))}>
                  <option value={2}>2 minutes</option><option value={10}>10 minutes</option>
                </select>
                <span>{radioTime(zoomStart)} to {radioTime(zoomEnd)}</span>
              </div>
              <RadioTimelineMarkers radio={radio} duration={duration} startSeconds={zoomStart} clips={shownClips}
                endSeconds={zoomEnd} onSeek={onSeek} testId="radio-timeline-zoom" keepEpisode />
              {!hasZoomMarkers ? <p className="apex-radio-notice">No matching radio in this part of the replay.</p> : null}
            </details>
            <div className="apex-radio-list-header">
              <span>{shownClips.length} shown</span>
              <span title="Categories and scores use nearby timing and race-control events.">Estimated context</span>
              {!emptyFilters ? <button type="button" onClick={() => setFilters({
                ...filters, driver: '', team: '', importance: '', category: '', search: '',
              })}>Clear filters</button> : null}
            </div>
            {shownClips.length > 0 ? (
              <ul className="apex-radio-list" aria-label="Radio exchanges">
                {shownClips.map((clip) => <RadioRow key={clip.id} clip={clip} radio={radio} duration={duration} onSeek={onSeek} />)}
              </ul>
            ) : (
              <p className="apex-radio-notice">
                {radio.hideSpoilers && visibleClips.length === 0 ? 'Radio appears as the replay reaches it.'
                  : filters.mode === 'driver' && !followedId ? 'Select a driver to follow their radio.'
                    : playableOnly ? 'No playable recordings match this view.' : 'No radio matches this view.'}
              </p>
            )}
          </section>
        </div>
      ) : null}
      <details className="apex-radio-settings">
        <summary><Headphones size={14} aria-hidden /> Radio audio settings</summary>
        <label className="apex-radio-threshold">Importance threshold
          <select value={filters.importanceThreshold} onChange={(event) => updateFilter('importanceThreshold', Number(event.target.value))}>
            <option value="60">60+ · Standard</option>
            <option value="75">75+ · Strict</option>
            <option value="90">90+ · Strongest</option>
          </select>
        </label>
        <fieldset className="apex-radio-autoplay">
          <legend>Play messages as the replay reaches them</legend>
          <label><input type="checkbox" checked={radio.autoplay.everyone ?? false}
            onChange={(event) => radio.setAutoplay((current) => ({ ...current, everyone: event.target.checked }))} /> Everyone</label>
          <label><input type="checkbox" checked={radio.autoplay.selected}
            onChange={(event) => radio.setAutoplay((current) => ({ ...current, selected: event.target.checked }))} /> Selected driver</label>
          <label><input type="checkbox" checked={radio.autoplay.favorite}
            onChange={(event) => radio.setAutoplay((current) => ({ ...current, favorite: event.target.checked }))} /> Favorite driver</label>
          <label><input type="checkbox" checked={radio.autoplay.important}
            onChange={(event) => radio.setAutoplay((current) => ({ ...current, important: event.target.checked }))} /> Important</label>
        </fieldset>
        {radio.speed > MAX_RADIO_AUTOPLAY_SPEED ? <p>Autoplay is paused above {MAX_RADIO_AUTOPLAY_SPEED}× replay speed.</p> : null}
        <label className="apex-radio-volume">Volume
          <input type="range" min={0} max={1} step={0.05} value={radio.playback.volume}
            onChange={(event) => radio.setVolume(event.target.valueAsNumber)} />
        </label>
        <label><input type="checkbox" checked={radio.playback.muted} onChange={radio.toggleMute} /> Mute radio</label>
      </details>
    </section>
  )
}
