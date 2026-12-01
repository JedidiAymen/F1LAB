import { useLayoutEffect, type RefObject } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

export function useOverdriveOpening(scope: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!scope.current) return
    const queries = gsap.matchMedia()
    queries.add('(prefers-reduced-motion: no-preference)', () => {
      const opening = scope.current
      if (!opening) return
      const intro = gsap.timeline({ defaults: { ease: 'power3.out' } })
      intro
        .fromTo('.od-opening-image', { clipPath: 'polygon(0 0, 100% 0, 100% 22%, 0 47%)' },
          { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', duration: .83, clearProps: 'clipPath' }, 0)
        .fromTo('.od-opening-image img', { scale: 1.18, xPercent: -4 },
          { scale: 1, xPercent: 0, duration: 1.24 }, 0)
        .from('.od-hero-stripe', { scaleY: 0, duration: .68, ease: 'power2.inOut' }, .16)
        .from('.od-title-line b', { yPercent: 113, skewX: -9, duration: .64, stagger: .13 }, .2)
        .from('.od-kicker, .od-intro', { y: 15, opacity: 0, duration: .52, stagger: .12 }, .28)

      gsap.to('.od-opening-image', {
        yPercent: 13,
        ease: 'none',
        scrollTrigger: { trigger: opening, start: 'top top', end: 'bottom top', scrub: .45 },
      })
      gsap.from('.od-discover .od-section-head h2', {
        x: -42, opacity: .35, duration: .72, ease: 'power3.out',
        scrollTrigger: { trigger: '.od-discover', start: 'top 84%', once: true },
      })
    }, scope)
    return () => queries.revert()
  }, [scope])
}
