import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import App from './App'
import { api } from './services/api'
import { BUILD_LABEL, OVERVIEW } from './overviewText'
import type { UserSession } from './services/auth'

vi.mock('./services/api', () => ({
  api: {
    health: vi.fn(), session: vi.fn(), commandDecisions: vi.fn(),
    px4Telemetry: vi.fn(), researchLive: vi.fn(),
  },
}))
vi.mock('gsap', () => ({ default: { registerPlugin: vi.fn() } }))
vi.mock('gsap/ScrollTrigger', () => ({ ScrollTrigger: {} }))
vi.mock('./components/AccessPortal', () => ({ AccessPortal: () => null }))
vi.mock('./components/CommandDecisionPanel', () => ({ CommandDecisionPanel: () => null }))
vi.mock('./components/Map2D', () => ({ Map2D: () => null }))
vi.mock('./components/ScenarioWorkspace', () => ({ ScenarioWorkspace: () => null }))
vi.mock('./components/Px4MissionControl', () => ({ Px4MissionControl: () => null }))

const session: UserSession = {
  expires_at: '2026-10-27T00:00:00Z', csrf_token: 'test-csrf', permissions: ['mission.read_all', 'mission.create', 'simulation.control', 'command.approve'],
  user: { id: 'general-user', username: 'trinetra-general', full_name: 'TRINETRA General', email: null, role: 'GENERAL', account_status: 'APPROVED' },
}
const apiMock = vi.mocked(api)

describe('Overview page', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })))
    window.history.replaceState({}, '', '/')
    apiMock.health.mockResolvedValue({ status: 'ready', active_simulations: 0, database: 'sqlite' })
    apiMock.session.mockResolvedValue(session)
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })

  const overview = async () => { render(<App />); return (await screen.findByRole('heading', { level: 1, name: /See the signal/ })).closest('.overview-page') as HTMLElement }

  it('no longer has the "FLEET NOW" card and asks the backend for no fleet data', async () => {
    const page = await overview()
    expect(page.textContent).not.toMatch(/FLEET NOW|LIVE FROM THE BACKEND|no assessment/)
    expect(page.querySelector('.overview-fleet, .fleet-strip, .fleet-tile')).toBeNull()
    expect(page.querySelector('[aria-label="Fleet summary"]')).toBeNull()
    expect(apiMock.px4Telemetry).not.toHaveBeenCalled()
    expect(apiMock.researchLive).not.toHaveBeenCalled()
  })

  it('keeps one footage-only gap between consecutive blocks: the gap that followed the fleet card went with it', async () => {
    const page = await overview()
    // hero, gap, resilience loop, gap, the three cards, gap, call to action, gap, UAV section
    expect(Array.from(page.children).filter(child => child.classList.contains('descent-gap'))).toHaveLength(4)
    const order = Array.from(page.children).map(child => (child.classList.contains('descent-gap') ? 'gap' : child.classList.contains('hero') ? 'hero' : child.classList.contains('story-intro') ? 'intro'
      : child.classList.contains('story-grid') ? 'cards' : child.classList.contains('overview-cta') ? 'cta' : child.classList.contains('uav-bay') ? 'uav' : ''))
    expect(order.filter(Boolean).join(' ')).toBe('hero gap intro gap cards gap cta gap uav')
  })

  it('draws 02 DETECT and 03 ADAPT as illustrations of what the product does, with their own captions; 01 DEPLOY is unchanged', async () => {
    const page = await overview()
    const cards = Array.from(page.querySelectorAll('.story-beat'))
    expect(cards).toHaveLength(3)
    const [deploy, detect, adapt] = cards as HTMLElement[]
    expect(deploy.querySelector('img.story-photo')).toBeTruthy()                                // the photograph card stays as it was
    expect(deploy.textContent).toContain('FLEET INITIALISED')
    expect(deploy.querySelector('svg.story-illustration')).toBeNull()

    const detectPicture = within(detect).getByRole('img', { name: /Illustration: the reported GPS drifts away/ })
    expect(detectPicture.tagName.toLowerCase()).toBe('svg')
    expect(detect.querySelector('.story-graphic > b')?.textContent).toBe('POSITION DIVERGENCE')
    expect(detect.querySelector('.story-graphic > small')?.textContent).toBe('PROBABILITY ROSE ABOVE THRESHOLD')
    expect(detect.querySelector('.expected-path, .reported-path, .spoof-pulse')).toBeNull()      // the old decoration is gone

    const adaptPicture = within(adapt).getByRole('img', { name: /Illustration: px4-1, the primary/ })
    expect(adaptPicture.tagName.toLowerCase()).toBe('svg')
    expect(adapt.querySelector('.story-graphic > b')?.textContent).toBe('OPERATOR-CONTROLLED RESPONSE')
    expect(adapt.querySelector('.story-graphic > small')?.textContent).toBe('SUGGEST · YOU DECIDE')
    expect(adapt.textContent).not.toMatch(/CAPACITY-AWARE|ISOLATE|ASSESS · SUGGEST · OPERATOR DECIDES/)
    expect(adapt.querySelector('.fleet-node, .handoff-line')).toBeNull()

    // card headings and body text are the ones that were there before
    expect(detect.querySelector('h3')?.textContent).toBe('Deception, shownas evidence.')
    expect(detect.querySelector('p')?.textContent).toBe(OVERVIEW.detect.copy)
    expect(adapt.querySelector('h3')?.textContent).toBe('Responses youconfirm.')
    expect(adapt.querySelector('p')?.textContent).toBe(OVERVIEW.adapt.copy)
  })

  it('shows the owner\'s UAV-section wording, with the one word change that keeps it true', async () => {
    const page = await overview()
    const bay = page.querySelector('.uav-bay') as HTMLElement
    expect(bay.querySelector('.uav-copy p')?.textContent).toBe('Touchdown. Every run in this simulator ends on the ground, and every number on the working pages comes from the backend.')
    const footer = bay.querySelector('.uav-footer') as HTMLElement
    expect(footer.textContent).toContain('TRINETRA · SOFTWARE-ONLY RESEARCH DEMONSTRATOR')
    expect(footer.textContent).toContain('MISSION CONTINUITY. ENGINEERED.')
    expect(footer.textContent).toContain('Footage: “Mountain Landscape With Snow”, Free HD videos · docs/MEDIA_CREDITS.md')
    expect(footer.textContent).toContain(BUILD_LABEL)
    expect(bay.querySelector('img.uav-scene')?.getAttribute('alt')).toBe('A survey UAV standing on snow beneath a cloudy mountain sky')
  })

  it('keeps the elevation readout as it was: same text, caption and bar, only smaller and clear of the cards', async () => {
    const page = await overview()
    const readout = page.querySelector('.altitude-readout') as HTMLElement
    expect(readout.textContent).toContain('ELEVATION')
    expect(readout.textContent).toContain('5,400 m')
    expect(readout.textContent).toContain('scenic elevation, not live telemetry')
    expect(readout.querySelector('.elevation-bar i')).toBeTruthy()
  })
})
