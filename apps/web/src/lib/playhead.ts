import { useEffect, useRef, useState } from 'react'
import { useInView, useReducedMotion } from 'motion/react'

/** A playhead from 0 to `end` that starts when scrolled into view. With reduced motion it simply sits at the end. */
export function usePlayhead(end: number, perSecond: number) {
  const still = useReducedMotion()
  const stage = useRef<HTMLDivElement>(null)
  const seen = useInView(stage, { once: true, margin: '0px 0px -25% 0px' })
  const [at, setAt] = useState(0)
  const [wanted, setWanted] = useState<boolean | null>(null)
  const playing = (wanted ?? (seen && !still)) && at < end
  useEffect(() => {
    if (!playing) return
    let frame = 0, last = performance.now()
    const step = (now: number) => {
      // A hidden tab must not jump ahead when it comes back.
      const spent = Math.min(100, Math.max(0, now - last)) / 1000
      last = now
      setAt((value) => Math.min(end, value + spent * perSecond))
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [playing, end, perSecond])
  const value = still && wanted === null ? end : at
  return { stage, at: value, playing,
    seek: (to: number) => { setWanted(false); setAt(to) },
    toggle: () => { if (value >= end) setAt(0); setWanted(!playing) } }
}
