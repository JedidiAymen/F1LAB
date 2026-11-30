import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { ExternalLink, Headphones, Pause, Play, Radio, Search, TimerReset } from 'lucide-react'
import type { RadioClip } from './radio-api'
import { radioCategory, radioColor, radioTime } from './radio-labels'
import { isImportant, MAX_RADIO_AUTOPLAY_SPEED, radioAudioUrl, type RadioFilters } from './radio-policy'
import type { RadioController } from './useRadio'
import { RadioTimelineMarkers } from './RadioTimelineMarkers'
import './radio.css'

const sourceUrl = 'https://openf1.org/docs/#team-radio'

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
    <li className="apex-radio-row" data-radio-id={clip.id} data-radio-active={playing}
      style={{ '--radio-team': radioColor(clip.team_color) } as CSSProperties}>
      <div className="apex-radio-row-driver">
        <strong>{clip.acronym}</strong>
        <div><span>{clip.driver_name}</span>{clip.team ? <small>{clip.team}</small> : null}</div>
      </div>
      <div className="apex-radio-row-context">
        <p><strong>{radioCategory(clip.category)}</strong>{isImportant(clip, radio.filters.importanceThreshold) ? <span className="apex-radio-important">Important</span> : null}</p>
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
          <button type="button" onClick={() => playing ? radio.pauseClip() : radio.playClip(clip.id)}
            aria-label={`${playing ? 'Pause' : 'Play'} ${clip.acronym} radio at ${radioTime(clip.seconds)}`}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          </button>
        ) : <small className="apex-radio-metadata">{clip.availability === 'missing_reference' ? 'Audio unavailable' : 'Metadata only'}</small>}
      </div>
    </li>
  )
}

export function RadioCenter({ radio, duration, onSeek }: {
  radio: RadioController
  duration: number
  onSeek: (seconds: number) => void
}) {
  const [zoomMinutes, setZoomMinutes] = useState(2)
  const { filters, setFilters, visibleClips, filteredClips, followedId, feed } = radio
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
  const hasZoomMarkers = filteredClips.some((clip) => clip.seconds >= zoomStart && clip.seconds <= zoomEnd)
  const emptyFilters = !filters.search && !filters.driver && !filters.team && !filters.category && !filters.importance

  return (
    <section className="apex-radio-center" aria-label="Radio center" data-testid="radio-center">
      <header className="apex-radio-head">
        <h2><Radio size={17} aria-hidden /> Team radio</h2>
        <a href={sourceUrl} target="_blank" rel="noreferrer">
          {feed?.source ?? 'OpenF1'} <ExternalLink size={12} aria-hidden />
        </a>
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
        <>
          <p className="apex-radio-coverage">
            {radio.hideSpoilers ? `${visibleClips.length} revealed` : `${visibleClips.length} published`}
            <span aria-hidden> / </span>{playableCount} playable
            {!radio.hideSpoilers && feed.coverage.rejected > 0 ? ` / ${feed.coverage.rejected} unusable` : ''}
          </p>
          {visibleClips.length > 0 && playableCount === 0 ? (
            <p className="apex-radio-coverage">
              {!radio.hideSpoilers && feed.coverage.reason
                ? feed.coverage.reason : 'Audio playback is unavailable for the exchanges shown.'}
            </p>
          ) : null}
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
            <RadioTimelineMarkers radio={radio} duration={duration} startSeconds={zoomStart}
              endSeconds={zoomEnd} onSeek={onSeek} testId="radio-timeline-zoom" />
            {!hasZoomMarkers ? <p className="apex-radio-notice">No matching radio in this part of the replay.</p> : null}
          </details>
          <div className="apex-radio-list-header">
            <span>{filteredClips.length} shown</span>
            <span title="Categories and scores use nearby timing and race-control events.">Estimated context</span>
            {!emptyFilters ? <button type="button" onClick={() => setFilters({
              ...filters, driver: '', team: '', importance: '', category: '', search: '',
            })}>Clear filters</button> : null}
          </div>
          {filteredClips.length > 0 ? (
            <ul className="apex-radio-list" aria-label="Radio exchanges">
              {filteredClips.map((clip) => <RadioRow key={clip.id} clip={clip} radio={radio} duration={duration} onSeek={onSeek} />)}
            </ul>
          ) : (
            <p className="apex-radio-notice">
              {radio.hideSpoilers && visibleClips.length === 0 ? 'Radio appears as the replay reaches it.'
                : filters.mode === 'driver' && !followedId ? 'Select a driver to follow their radio.'
                  : 'No radio matches this view.'}
            </p>
          )}
        </>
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
          <legend>Autoplay authorized clips</legend>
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
