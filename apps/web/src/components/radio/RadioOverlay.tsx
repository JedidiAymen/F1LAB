import type { CSSProperties } from 'react'
import { Pause, Play, Radio, Volume2, VolumeX, X } from 'lucide-react'
import { radioCategory, radioColor, radioTime } from './radio-labels'
import type { RadioController } from './useRadio'
import './radio.css'

export function RadioOverlay({ radio, keepEpisode = false }: { radio: RadioController; keepEpisode?: boolean }) {
  const clip = radio.activeClip
  if (!clip) return null
  const { status, position, duration, muted } = radio.playback
  const playing = status === 'playing' || status === 'loading'
  const waveform = clip.waveform
  const fraction = duration ? Math.min(1, position / duration) : 0
  return (
    <aside className="apex-radio-overlay" aria-label="Radio player" data-testid="radio-overlay"
      style={{ '--radio-team': radioColor(clip.team_color) } as CSSProperties}>
      <div className="apex-radio-overlay-driver">
        <strong><span>#{clip.driver_id}</span>{clip.acronym}</strong>
        <div>
          <span><Radio size={12} aria-hidden /> Team radio <time>{radioTime(clip.seconds)}</time></span>
          <b>{clip.driver_name}</b>
          {clip.team ? <small>{clip.team}</small> : null}
        </div>
      </div>
      {clip.importance > 0 && <p className="apex-radio-clip-context">{radioCategory(clip.category)} · estimated relevance</p>}
      {waveform ? (
        <div className="apex-radio-wave" aria-hidden>
          {waveform.map((peak, index) => (
            <i key={index} data-played={index / waveform.length <= fraction}
              style={{ height: `${peak * 100}%` }} />
          ))}
        </div>
      ) : null}
      <div className="apex-radio-overlay-transport">
        <button type="button" aria-label={playing ? 'Pause radio' : status === 'ended' ? 'Replay radio' : 'Play radio'}
          onClick={playing ? radio.pauseClip : () => radio.playClip(clip.id, keepEpisode)}>
          {playing ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
        </button>
        <input type="range" aria-label="Seek within radio clip" min={0} max={duration ?? 1} step={0.1}
          value={Math.min(position, duration ?? 1)} disabled={!duration || status === 'loading'}
          onChange={(event) => radio.seekClip(event.target.valueAsNumber)} />
        <time>{radioTime(position)}{duration ? ` / ${radioTime(duration)}` : ''}</time>
        <button type="button" aria-label={muted ? 'Unmute radio' : 'Mute radio'} onClick={radio.toggleMute}>
          {muted ? <VolumeX size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}
        </button>
        <button type="button" aria-label="Close radio player" onClick={radio.closeClip}><X size={15} aria-hidden /></button>
      </div>
      {status === 'loading' ? <p role="status">Loading clip…</p> : null}
      {status === 'ended' ? <p role="status">Clip finished.</p> : null}
      {status === 'blocked' ? <p role="status">Your browser paused autoplay. Select Play radio to listen.</p> : null}
      {status === 'error' ? <p role="status">This recording could not play. Select Play radio to retry.</p> : null}
    </aside>
  )
}
