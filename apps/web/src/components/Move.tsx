import { useEffect, useRef, type ReactNode } from 'react'
import { motion, useInView, useReducedMotion } from 'motion/react'

const ease = [.16, 1, .3, 1] as const

/** Slides content in the first time it is scrolled to. */
export function Reveal({ children, delay = 0, className, from = 'up' }: { children: ReactNode; delay?: number; className?: string; from?: 'up' | 'left' }) {
  const still = useReducedMotion()
  return <motion.div className={className} initial={still ? false : from === 'up' ? { opacity: 0, y: 34 } : { opacity: 0, x: -46 }}
    whileInView={{ opacity: 1, x: 0, y: 0 }} viewport={{ once: true, amount: .15 }} transition={{ duration: still ? 0 : .7, delay: still ? 0 : delay, ease }}>{children}</motion.div>
}

/** Runs from the last value shown to the new one. */
export function Count({ value, digits = 0, seconds = .7 }: { value: number; digits?: number; seconds?: number }) {
  const still = useReducedMotion()
  const node = useRef<HTMLSpanElement>(null), shown = useRef(0)
  const seen = useInView(node, { once: true })
  useEffect(() => {
    const element = node.current
    if (!element || !seen) return
    const from = still ? value : shown.current, began = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / (seconds * 1000)))
      shown.current = from + (value - from) * (1 - (1 - t) ** 3)
      element.textContent = shown.current.toFixed(digits)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    step(still ? began + seconds * 1000 : began)
    if (still) element.textContent = value.toFixed(digits)
    return () => cancelAnimationFrame(frame)
  }, [value, digits, seconds, seen, still])
  return <><span ref={node} aria-hidden>0</span><span className="sr-only">{value.toFixed(digits)}</span></>
}
