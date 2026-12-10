import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { FollowControl, NO_BEACON, ThreatBeacon, beaconLook, followOptions, followReason, type BeaconLevel, type ThreatBeaconState } from './MapFollowAndBeacon'
import type { AircraftRow } from './missionControlModel'

afterEach(cleanup)

const vehicle = (over: Record<string, unknown> = {}) => ({ id: 'px4-1', status: 'connected', position: { valid: true, latitude: 34.1, longitude: 74.3, relative_altitude_m: 50 }, ...over })
const row = (id: string, role: string | null, veh: Record<string, unknown> | null): AircraftRow => ({
  id, systemId: Number(id.slice(-1)), gazeboModel: null, pose: null, stale: false, plan: role ? { uav_id: id, role } as unknown as AircraftRow['plan'] : null, vehicle: veh as unknown as AircraftRow['vehicle'],
})
const state = (level: BeaconLevel, over: Partial<ThreatBeaconState> = {}): ThreatBeaconState => ({ level, aircraftId: 'px4-2', detail: 'tier High', since: Date.now() - 75_000, acknowledged: false, ...over })

describe('follow options', () => {
  it('lists every aircraft; one without a position or with a lost link is disabled with its reason', () => {
    expect(followReason(vehicle() as never)).toBeNull()
    expect(followReason(null)).toBe('no position yet')
    expect(followReason(vehicle({ position: { valid: false } }) as never)).toBe('no position yet')
    expect(followReason(vehicle({ status: 'stale' }) as never)).toBe('link lost')
    const options = followOptions([row('px4-1', 'primary', vehicle()), row('px4-2', 'decoy', vehicle({ id: 'px4-2', status: 'disconnected' })), row('px4-3', 'standby', null)])
    expect(options.map(item => [item.id, item.role, item.reason])).toEqual([['px4-1', 'primary', null], ['px4-2', 'decoy', 'link lost'], ['px4-3', 'standby', 'no position yet']])
  })

  it('shows the target on the button, offers Selected aircraft and None, and reports the choice', () => {
    const onTarget = vi.fn(), onToggle = vi.fn()
    const options = followOptions([row('px4-1', 'primary', vehicle()), row('px4-2', 'decoy', vehicle({ id: 'px4-2' })), row('px4-3', 'decoy', null)])
    const { rerender } = render(<FollowControl options={options} target="px4-2" following effectiveId="px4-2" note="" onTarget={onTarget} onToggle={onToggle}/>)
    expect(screen.getByRole('button', { name: /Following px4-2/ }).textContent).toMatch(/FOLLOW px4-2/)
    const list = screen.getByRole('combobox', { name: 'Follow target' }) as HTMLSelectElement
    expect(Array.from(list.options).map(item => item.textContent)).toEqual(['Selected aircraft', 'px4-1 · primary', 'px4-2 · decoy', 'px4-3 · decoy (no position yet)', 'None'])
    expect(Array.from(list.options).find(item => item.value === 'px4-3')!.disabled).toBe(true)
    fireEvent.change(list, { target: { value: 'px4-1' } })
    expect(onTarget).toHaveBeenCalledWith('px4-1')
    fireEvent.click(screen.getByRole('button', { name: /Following px4-2/ }))
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<FollowControl options={options} target="px4-2" following={false} effectiveId="px4-2" note="Following stopped: you moved the map." onTarget={onTarget} onToggle={onToggle}/>)
    expect(screen.getByRole('button', { name: /Follow is off/ }).textContent).toMatch(/FOLLOW OFF/)
    expect(screen.getByRole('status').textContent).toMatch(/you moved the map/)
  })
})

describe('threat beacon', () => {
  it.each([['clear', 'hidden'], ['watch', 'watch'], ['suspected', 'flash'], ['confirmed', 'flash'], ['critical', 'flash']] as const)('level %s looks %s', (level, look) => {
    expect(beaconLook(state(level))).toBe(look)
  })

  it('an acknowledged threat keeps a steady red triangle, and a Watch is never flashing', () => {
    expect(beaconLook(state('confirmed', { acknowledged: true }))).toBe('steady-red')
    expect(beaconLook(state('watch', { acknowledged: true }))).toBe('watch')
  })

  it('Clear shows nothing but keeps its space reserved', () => {
    const { container } = render(<ThreatBeacon state={NO_BEACON} onActivate={vi.fn()}/>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('.mc-beacon-slot')).toBeTruthy()
  })

  it('shows the level and the aircraft, has an accessible name and a tooltip with the duration, and a click reports the affected aircraft', () => {
    const onActivate = vi.fn()
    render(<ThreatBeacon state={state('confirmed')} onActivate={onActivate}/>)
    const button = screen.getByRole('button', { name: /GPS threat Confirmed · px4-2 · tier High · active 1 min 1\d s/ })
    expect(button.className).toContain('flash')
    expect(button.textContent).toMatch(/CONFIRMED · px4-2/)
    expect(screen.getByRole('tooltip').textContent).toMatch(/Confirmed · px4-2 · tier High · active 1 min/)
    expect(button.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
    fireEvent.click(button)
    expect(onActivate).toHaveBeenCalledWith('px4-2')
  })

  it('announces a rise of the level once, not on every update and not when it falls', () => {
    const { rerender } = render(<ThreatBeacon state={NO_BEACON} onActivate={vi.fn()}/>)
    const said = () => screen.getAllByRole('status').map(item => item.textContent).join('')
    expect(said()).toBe('')
    rerender(<ThreatBeacon state={state('watch')} onActivate={vi.fn()}/>)
    expect(said()).toBe('GPS threat watch on px4-2.')
    rerender(<ThreatBeacon state={state('watch', { detail: 'tier Medium' })} onActivate={vi.fn()}/>)
    expect(said()).toBe('GPS threat watch on px4-2.')                     // the same sentence: nothing new is announced
    rerender(<ThreatBeacon state={state('confirmed')} onActivate={vi.fn()}/>)
    expect(said()).toBe('GPS threat confirmed on px4-2.')
    rerender(<ThreatBeacon state={state('watch')} onActivate={vi.fn()}/>)
    expect(said()).toBe('GPS threat confirmed on px4-2.')                 // a fall says nothing new
    rerender(<ThreatBeacon state={NO_BEACON} onActivate={vi.fn()}/>)
    expect(said()).toBe('')
  })
})

describe('beacon style', () => {
  const styles: Record<string, string> = {}
  beforeAll(async () => {
    const fs: { readFileSync: (path: string, encoding: string) => string } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'))
    styles.layout = fs.readFileSync('src/components/mission-control-layout.css', 'utf8')
  })

  it('flashes about once a second, respects reduced motion with a steady bold red outline, and hides the text on narrow screens without moving anything', () => {
    expect(styles.layout).toMatch(/\.mc-beacon\.flash \{[^}]*animation: mc-beacon-flash 1s steps\(1, end\) infinite/)
    expect(styles.layout).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.mc-map-toolbar \.mc-beacon\.flash \{ animation: none; border: 3px solid #ff5a62/)
    expect(styles.layout).toMatch(/@media \(max-width: 1099px\) \{ \.mc-beacon-text \{ display: none; \}/)
    expect(styles.layout).toMatch(/\.mc-beacon-slot \{[^}]*min-width: 34px; min-height: 28px;/)       // the slot is reserved
  })
})
