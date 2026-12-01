import { useEffect, useId, useRef, useState } from 'react'
import { formatSessionTime } from '@/lib/session-context'
import './ReplayEventMarkers.css'

export type ReplayMarker = { id: string; seconds: number; label: string; detail: string; kind: 'flag' | 'message' | 'pit' }

export function ReplayEventMarkers({ markers, duration, onSeek }: {
  markers: ReplayMarker[]
  duration: number
  onSeek: (seconds: number) => void
}) {
  const lane = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(320)
  const [open, setOpen] = useState<string | null>(null)
  const id = useId()
  useEffect(() => {
    const element = lane.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const clusters: ReplayMarker[][] = []
  for (const marker of [...markers].sort((a, b) => a.seconds - b.seconds)) {
    if (!Number.isFinite(marker.seconds) || marker.seconds < 0 || marker.seconds > duration || duration <= 0) continue
    const previous = clusters.at(-1)
    if (previous && (marker.seconds - previous[0].seconds) / duration * Math.max(1, width - 30) < 30) previous.push(marker)
    else clusters.push([marker])
  }
  return <div className="desk-markers replay-event-markers" ref={lane} role="group" aria-label="Replay event markers">
    {clusters.map(cluster => {
      const first = cluster[0]
      const fraction = first.seconds / duration
      const trigger = `${id}-${first.id}`
      const multiple = cluster.length > 1
      const opened = multiple && open === first.id
      const label = multiple ? `${cluster.length} race events near ${formatSessionTime(first.seconds)}` : first.label
      return <div key={first.id} className="replay-event-position" data-open={opened}
        data-edge={fraction < .32 ? 'left' : fraction > .68 ? 'right' : 'middle'}
        style={{ left: `calc(${fraction * 100}% + ${15 - 30 * fraction}px)` }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(null) }}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !opened) return
          event.stopPropagation()
          setOpen(null)
          document.getElementById(trigger)?.focus()
        }}>
        <button type="button" id={trigger} className="replay-event-dot" data-kind={first.kind}
          aria-label={label} title={multiple ? label : first.detail} aria-expanded={multiple ? opened : undefined}
          aria-controls={opened ? `${trigger}-choices` : undefined}
          onClick={() => { if (multiple) setOpen(opened ? null : first.id); else onSeek(first.seconds) }}>
          {multiple ? <span>{cluster.length}</span> : <i aria-hidden />}
        </button>
        {opened && <ul id={`${trigger}-choices`} className="replay-event-choices" aria-label="Choose a race event">
          {cluster.map(event => <li key={event.id}><button type="button" onClick={() => {
            onSeek(event.seconds)
            setOpen(null)
            document.getElementById(trigger)?.focus()
          }}><strong>{event.label}</strong><span>{event.detail}</span></button></li>)}
        </ul>}
      </div>
    })}
  </div>
}
