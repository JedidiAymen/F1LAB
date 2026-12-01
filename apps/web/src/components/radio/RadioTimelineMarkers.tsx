import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Pause, Play, Radio } from 'lucide-react'
import type { RadioClip } from './radio-api'
import { radioTime } from './radio-labels'
import { clusterRadio, isImportant, radioAudioUrl } from './radio-policy'
import type { RadioController } from './useRadio'
import './radio.css'

export function RadioTimelineMarkers({
  radio, duration, onSeek, startSeconds = 0, endSeconds = duration, testId = 'radio-timeline',
  clips = radio.filteredClips, keepEpisode = false,
}: {
  radio: RadioController
  duration: number
  onSeek: (seconds: number) => void
  startSeconds?: number
  endSeconds?: number
  testId?: string
  clips?: readonly RadioClip[]
  keepEpisode?: boolean
}) {
  const lane = useRef<HTMLDivElement>(null)
  const id = useId()
  const [width, setWidth] = useState(640)
  const [expanded, setExpanded] = useState<string | null>(null)
  const start = Math.max(0, startSeconds)
  const end = Math.min(duration, endSeconds)
  const clusters = useMemo(() => clusterRadio(
    clips, start, end, Math.max(1, width - 28),
  ), [clips, start, end, width])
  useEffect(() => {
    const element = lane.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="apex-radio-lane" ref={lane} hidden={clusters.length === 0}
      aria-label="Team radio timeline" data-testid={testId}>
      {clusters.map(({ clips, seconds }) => {
        const lead = clips[0]
        const count = clips.length
        const position = (seconds - start) / (end - start)
        const active = clips.some((clip) => clip.id === radio.activeClip?.id)
        const opensDetails = count > 1 || Boolean(radioAudioUrl(lead))
        const opened = opensDetails && expanded === lead.id
        const triggerId = `${id}-${lead.id}`
        const popupId = `${triggerId}-clips`
        const label = count > 1 ? `${count} radio exchanges near ${radioTime(seconds)}`
          : opensDetails ? `${lead.acronym} radio options at ${radioTime(seconds)}`
            : `Seek to ${lead.acronym} radio at ${radioTime(seconds)}`
        return (
          <div key={lead.id} className="apex-radio-marker"
            data-edge={position < 0.25 ? 'left' : position > 0.75 ? 'right' : 'center'}
            data-open={opened} data-active={active} data-important={clips.some((clip) => isImportant(clip, radio.filters.importanceThreshold))}
            style={{ left: `${position * 100}%` }}
            onBlur={(event) => {
              if (opened && !event.currentTarget.contains(event.relatedTarget)) setExpanded(null)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !opened) return
              event.stopPropagation()
              setExpanded(null)
              document.getElementById(triggerId)?.focus()
            }}>
            <button type="button" id={triggerId} aria-label={label} title={label}
              aria-expanded={opensDetails ? opened : undefined}
              aria-controls={opened ? popupId : undefined}
              onClick={() => {
                if (!opensDetails) {
                  setExpanded(null)
                  onSeek(seconds)
                } else {
                  setExpanded(opened ? null : lead.id)
                }
              }}>
              <Radio size={13} aria-hidden />
              {count > 1 ? <span>{count}</span> : null}
            </button>
            {opened ? (
              <ul id={popupId} className="apex-radio-cluster" aria-label={label}>
                {clips.map((clip) => {
                  const playing = radio.activeClip?.id === clip.id &&
                    (radio.playback.status === 'playing' || radio.playback.status === 'loading')
                  return (
                    <li key={clip.id}>
                      <button className="apex-radio-cluster-jump" type="button"
                        aria-label={`Seek to ${clip.acronym} radio at ${radioTime(clip.seconds)}`}
                        onClick={() => {
                          setExpanded(null)
                          onSeek(clip.seconds)
                          document.getElementById(triggerId)?.focus()
                        }}>
                        <strong>{clip.acronym}</strong><span>{clip.driver_name}</span><time>{radioTime(clip.seconds)}</time>
                      </button>
                      {radioAudioUrl(clip) ? (
                        <button className="apex-radio-cluster-play" type="button"
                          aria-label={`${playing ? 'Pause' : 'Play'} ${clip.acronym} radio at ${radioTime(clip.seconds)}`}
                          onClick={() => {
                            if (playing) radio.pauseClip()
                            else radio.playClip(clip.id, keepEpisode)
                            setExpanded(null)
                            document.getElementById(triggerId)?.focus()
                          }}>
                          {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                        </button>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
