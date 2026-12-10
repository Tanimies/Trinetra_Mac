import { useRef } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADAPT_LABELS, AdaptIllustration, DETECT_LABELS, DetectIllustration } from './StoryIllustrations'
import { READOUT_CLEAR_CLASS, READOUT_CLEARANCE_TARGETS, useReadoutClearance } from './useReadoutClearance'

type Observer = { callback: IntersectionObserverCallback; options: IntersectionObserverInit; observed: Element[]; disconnected: boolean }
let observers: Observer[] = []

beforeEach(() => {
  observers = []
  vi.stubGlobal('IntersectionObserver', class {
    record: Observer
    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) { this.record = { callback, options, observed: [], disconnected: false }; observers.push(this.record) }
    observe(element: Element) { this.record.observed.push(element) }
    unobserve() { /* not used */ }
    disconnect() { this.record.disconnected = true }
    takeRecords() { return [] }
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const entry = (target: Element, isIntersecting: boolean) => ({ target, isIntersecting } as unknown as IntersectionObserverEntry)
const texts = (svg: Element) => Array.from(svg.querySelectorAll('text')).map(node => node.textContent)

describe('02 DETECT picture', () => {
  it('labels the three tracks, the injection, both thresholds and the crossing, and says it is an illustration', () => {
    const { container } = render(<DetectIllustration/>)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('viewBox')).toBe('0 0 340 170')                         // vector: sharp at 1x and 2x
    const labels = texts(svg)
    for (const track of DETECT_LABELS.tracks) expect(labels).toContain(track)
    expect(DETECT_LABELS.tracks).toEqual(['SIMULATOR TRUTH', 'PX4 ESTIMATE', 'REPORTED GPS'])
    for (const text of [DETECT_LABELS.injection, DETECT_LABELS.watch, DETECT_LABELS.act, DETECT_LABELS.crossed, DETECT_LABELS.divergence, DETECT_LABELS.probability, 'ILLUSTRATION']) expect(labels).toContain(text)
    expect(svg.querySelector('.illu-injection')).toBeTruthy()                       // the "injection starts" point is marked on the tracks
    expect(svg.querySelector('circle.illu-cross')).toBeTruthy()                     // and the probability crossing is marked
    expect(svg.querySelectorAll('.illu-threshold')).toHaveLength(2)                 // WATCH and ACT, two dashed horizontal lines
  })

  it('puts WATCH below ACT on the probability axis (0.30 and 0.60) and the crossing on the ACT line', () => {
    const { container } = render(<DetectIllustration/>)
    const line = (selector: string) => Number(/M30 (\d+(?:\.\d+)?) H/.exec(container.querySelector(selector)!.getAttribute('d')!)![1])
    const watch = line('.illu-watch'), act = line('.illu-act')
    const axisTop = 112, axisBottom = 152                                           // the probability frame, 0 at the bottom and 1 at the top
    expect((axisBottom - watch) / (axisBottom - axisTop)).toBeCloseTo(0.30, 2)
    expect((axisBottom - act) / (axisBottom - axisTop)).toBeCloseTo(0.60, 2)
    expect(Number(container.querySelector('circle.illu-cross')!.getAttribute('cy'))).toBe(act)
  })

  it('shows the complete drawing when nothing animates; the draw-in starts only once the card has been seen', () => {
    const { container } = render(<DetectIllustration/>)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.classList.contains('illu-live')).toBe(false)                         // not seen: the base style is the finished drawing
    expect(svg.querySelectorAll('path.illu-draw').length).toBe(2)                   // the drift line and the rising probability
    svg.querySelectorAll('path.illu-draw').forEach(path => expect(path.getAttribute('pathLength')).toBe('1'))
    const observer = observers[0]
    expect(observer.observed).toContain(svg)
    act(() => observer.callback([entry(svg, false)], {} as IntersectionObserver))
    expect(svg.classList.contains('illu-live')).toBe(false)
    act(() => observer.callback([entry(svg, true)], {} as IntersectionObserver))
    expect(svg.classList.contains('illu-live')).toBe(true)
    expect(observer.disconnected).toBe(true)                                        // once: nothing loops and nothing keeps watching
  })

  it('is complete without IntersectionObserver too', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<DetectIllustration/>)
    expect(container.querySelector('svg')!.classList.contains('illu-live')).toBe(false)
    expect(container.querySelectorAll('path').length).toBeGreaterThan(8)
  })
})

describe('03 ADAPT picture', () => {
  it('shows three aircraft with their roles, the hand-over to px4-3 and the button a person presses', () => {
    const { container } = render(<AdaptIllustration/>)
    const svg = container.querySelector('svg') as SVGSVGElement
    expect(svg.getAttribute('role')).toBe('img')
    const labels = texts(svg)
    expect(ADAPT_LABELS.aircraft).toEqual([{ id: 'px4-1', role: 'PRIMARY' }, { id: 'px4-2', role: 'DECOY' }, { id: 'px4-3', role: 'STANDBY' }])
    for (const { id, role } of ADAPT_LABELS.aircraft) { expect(labels).toContain(id); expect(labels).toContain(role) }
    expect(labels).toContain('REASSIGN TO px4-3')
    expect(labels.join(' ')).toContain('YOU DECIDE')
    expect(labels).toContain('ILLUSTRATION')
    expect(svg.querySelector('.illu-handover')?.getAttribute('marker-end')).toBe('url(#illu-head)')       // an arrow from px4-1's route to px4-3
    expect(svg.querySelector('.illu-button rect')).toBeTruthy()                                           // button-like
  })

  it('uses the TRINETRA arrow of the mark for every aircraft, not stock art', () => {
    const { container } = render(<AdaptIllustration/>)
    const symbol = container.querySelector('symbol#illu-trinetra-arrow path') as SVGPathElement
    expect(symbol.getAttribute('d')).toBe('M100 10 L186 184 L100 146 L14 184 Z')                       // the body of public/brand/trinetra-mark-dark.svg
    expect(container.querySelectorAll('use[href="#illu-trinetra-arrow"]')).toHaveLength(3)
    expect(container.querySelector('image, foreignObject')).toBeNull()
  })

  it('uses the role colours of Mission Control', () => {
    const { container } = render(<AdaptIllustration/>)
    const roleFill = (role: string) => Array.from(container.querySelectorAll('text.illu-role')).find(node => node.textContent === role)?.getAttribute('fill')
    expect(roleFill('PRIMARY')).toBe('#55d9ff')
    expect(roleFill('DECOY')).toBe('#f5b94c')
    expect(roleFill('STANDBY')).toBe('#d28cff')
  })
})

describe('illustration styles', () => {
  let css = ''
  beforeAll(async () => {
    const fs: { readFileSync: (path: string, encoding: string) => string } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'))
    css = fs.readFileSync('src/visuals/overview-descent.css', 'utf8')         // tests run from the frontend directory
  })

  it('draws in only after the card was seen, from an empty line to the normal style, and never loops', () => {
    expect(css).toMatch(/\.illu-live \.illu-draw \{ animation: illu-draw [\d.]+s ease-out [\d.]+s backwards; \}/)
    expect(css.split(/\r?\n/).filter(line => /illu/.test(line)).join(' ')).not.toMatch(/infinite/)      // nothing in the pictures loops (the snow in the UAV section is a separate thing)
    expect(css).toMatch(/@keyframes illu-draw \{ from \{ stroke-dasharray: 1; stroke-dashoffset: 1; \} to \{ stroke-dasharray: 1; stroke-dashoffset: 0; \} \}/)
  })

  it('switches every illustration animation off under reduced motion and when the visuals are static', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.illu-live \.illu-draw, \.illu-live \.illu-fade \{ animation: none; \}/)
    expect(css).toMatch(/\.visuals-static \.illu-live \.illu-draw, \.visuals-static \.illu-live \.illu-fade \{ animation: none; \}/)
  })

  it('has no styles left for the old fleet card', () => {
    expect(css).not.toMatch(/fleet-strip|fleet-tile|overview-fleet/)
  })
})

describe('elevation readout clearance', () => {
  function Page({ readoutBox }: { readoutBox: { top: number; right: number; bottom: number; left: number } }) {
    const root = useRef<HTMLDivElement>(null)
    useReadoutClearance(root)
    return <div ref={root} className="overview-page">
      <div className="altitude-readout" data-box={JSON.stringify(readoutBox)}/>
      <section className="story-intro"/>
      <section className="story-grid"><article className="story-beat" id="a"/><article className="story-beat" id="b"/><article className="story-beat" id="c"/></section>
      <section className="overview-cta"><div id="cta-left"/><div className="cta-glow"/></section>
    </div>
  }
  const box = { top: 360, right: 1432, bottom: 470, left: 1324 }
  beforeEach(() => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1440 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 826 })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const data = this.getAttribute('data-box')
      const b = data ? JSON.parse(data) : { top: 0, right: 0, bottom: 0, left: 0 }
      return { ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b } as DOMRect
    })
  })

  it('watches exactly the rectangle the readout occupies, and every card and text block of the page', () => {
    const { container } = render(<Page readoutBox={box}/>)
    const observer = observers[0]
    // top, right, bottom, left insets that shrink the viewport (1440 x 826) down to the readout rectangle
    expect(observer.options.rootMargin).toBe('-360px -8px -356px -1324px')
    const observed = observer.observed.map(element => (element as HTMLElement).className || element.id)
    expect(observed).toContain('story-intro')
    expect(observed.filter(name => name === 'story-beat')).toHaveLength(3)
    expect(observed).toContain('cta-left')
    expect(observer.observed.some(element => element.classList.contains('cta-glow'))).toBe(false)
    expect(READOUT_CLEARANCE_TARGETS).toContain('.story-beat')
    expect(container.querySelector('.altitude-readout')!.classList.contains(READOUT_CLEAR_CLASS)).toBe(false)
  })

  it('fades the readout out while a card is under it and back in when nothing is', () => {
    const { container } = render(<Page readoutBox={box}/>)
    const observer = observers[0]
    const readout = container.querySelector('.altitude-readout') as HTMLElement
    const third = container.querySelector('#c') as Element
    const second = container.querySelector('#b') as Element
    act(() => observer.callback([entry(third, true)], {} as IntersectionObserver))
    expect(readout.classList.contains(READOUT_CLEAR_CLASS)).toBe(true)
    act(() => observer.callback([entry(second, true)], {} as IntersectionObserver))
    act(() => observer.callback([entry(third, false)], {} as IntersectionObserver))
    expect(readout.classList.contains(READOUT_CLEAR_CLASS)).toBe(true)                 // another card is still under it
    act(() => observer.callback([entry(second, false)], {} as IntersectionObserver))
    expect(readout.classList.contains(READOUT_CLEAR_CLASS)).toBe(false)
  })

  it('measures again on resize (never while scrolling) and stops watching when the page goes away', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    const { unmount } = render(<Page readoutBox={box}/>)
    expect(observers).toHaveLength(1)
    window.dispatchEvent(new Event('scroll'))
    expect(frames).toHaveLength(0)                                                       // scrolling asks for no measurement
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('resize'))
    expect(frames).toHaveLength(1)                                                       // resize is coalesced into one frame
    act(() => frames[0](0))
    expect(observers).toHaveLength(2)
    expect(observers[0].disconnected).toBe(true)
    unmount()
    expect(observers[1].disconnected).toBe(true)
  })
})
