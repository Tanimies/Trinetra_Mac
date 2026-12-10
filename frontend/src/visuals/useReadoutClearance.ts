import { useEffect, type RefObject } from 'react'

/** The parts of the Overview that carry text or cards. The elevation readout must never sit on top of any of them. */
export const READOUT_CLEARANCE_TARGETS = '.hero-content, .story-intro, .story-beat, .overview-cta > div:not(.cta-glow), .uav-copy'

/** The class that fades the readout out (see overview-descent.css). */
export const READOUT_CLEAR_CLASS = 'is-clear'

/**
 * Keeps the floating elevation readout (a scenic figure, not telemetry) from covering card text.
 *
 * The readout is fixed to the right edge at mid-height, so where it ends up on a card depends on the width of the window. Instead of guessing from the width, an
 * IntersectionObserver watches exactly the rectangle the readout occupies: while any card, panel or text block of the page overlaps that rectangle, the readout fades out,
 * and it fades back in the moment nothing is under it. On wide windows (the cards end well before the right edge) it simply stays.
 *
 * Nothing is measured while scrolling: the readout's rectangle is read on mount and on resize only, and the observer reports changes outside the scroll handler.
 * Without IntersectionObserver the readout stays as it is.
 */
export function useReadoutClearance(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const page = root.current
    const readout = page?.querySelector<HTMLElement>('.altitude-readout')
    if (!page || !readout || typeof IntersectionObserver === 'undefined') return
    let observer: IntersectionObserver | null = null
    let frame = 0
    const covered = new Set<Element>()

    const watch = () => {
      observer?.disconnect()
      covered.clear()
      readout.classList.remove(READOUT_CLEAR_CLASS)
      const box = readout.getBoundingClientRect()
      const width = document.documentElement.clientWidth || window.innerWidth
      const height = window.innerHeight
      // the observed area is the readout's own rectangle: every inset shrinks the viewport down to it
      const margin = `${-Math.max(0, Math.floor(box.top))}px ${-Math.max(0, Math.floor(width - box.right))}px ${-Math.max(0, Math.floor(height - box.bottom))}px ${-Math.max(0, Math.floor(box.left))}px`
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) covered.add(entry.target); else covered.delete(entry.target)
        }
        readout.classList.toggle(READOUT_CLEAR_CLASS, covered.size > 0)
      }, { rootMargin: margin, threshold: 0 })
      page.querySelectorAll(READOUT_CLEARANCE_TARGETS).forEach(target => observer!.observe(target))
    }
    const onResize = () => { if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; watch() }) }
    watch()
    window.addEventListener('resize', onResize, { passive: true })
    return () => {
      window.removeEventListener('resize', onResize)
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      readout.classList.remove(READOUT_CLEAR_CLASS)
    }
  }, [root])
}
