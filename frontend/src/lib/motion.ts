/* Shared GSAP setup. One ease and one duration scale for the whole site, so
   motion reads as a single system: things arrive, settle, and stay put. */
import gsap from 'gsap'
import { Flip } from 'gsap/Flip'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'
import type { RefObject } from 'react'

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText, Flip)
gsap.defaults({ ease: 'expo.out', duration: 0.9 })

// Async content (devnet reads, lazy sections) grows the page after triggers are
// measured; re-measure whenever the document height changes so nothing stays hidden.
if (typeof window !== 'undefined' && 'ResizeObserver' in window) {
  let h = 0
  let t = 0
  new ResizeObserver(([e]) => {
    const nh = Math.round(e.contentRect.height)
    if (nh === h) return
    h = nh
    window.clearTimeout(t)
    t = window.setTimeout(() => ScrollTrigger.refresh(), 150)
  }).observe(document.body)
}

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Headline lines rise out of their own masks. The split is reverted when done,
 *  so React gets its original text nodes back. Use on static headings only. */
export function riseLines(el: HTMLElement, delay = 0) {
  const split = SplitText.create(el, { type: 'lines', mask: 'lines' })
  return gsap.from(split.lines, {
    yPercent: 105,
    duration: 1.05,
    stagger: 0.1,
    delay,
    onComplete: () => split.revert(),
  })
}

/** Cells in a grid (reserve units, cover meters) fill in order as the grid scrolls into view. */
export function useCellsIn(scope: RefObject<HTMLElement | null>, selector: string) {
  useGSAP(
    () => {
      if (reducedMotion()) return
      const cells = gsap.utils.toArray<HTMLElement>(selector, scope.current)
      if (!cells.length) return
      gsap.from(cells, {
        scale: 0,
        autoAlpha: 0,
        duration: 0.5,
        ease: 'back.out(2)',
        stagger: { amount: 0.9, grid: 'auto', from: 'start' },
        clearProps: 'transform,opacity,visibility',
        scrollTrigger: { trigger: cells[0].parentElement, start: 'top 88%', once: true },
      })
    },
    { scope },
  )
}

export { gsap, Flip, ScrollTrigger, SplitText, useGSAP }
