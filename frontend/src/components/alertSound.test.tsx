import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ActiveAttackBanner } from './ActiveAttack'
import { QUIET_RESET_MS, TONES, nextSound, playLevel, type SoundMemory } from './alertSound'

const thresholds = { watch: 0.3, act: 0.6, confirmed: 0.85 }
const read = (probability: number, tier = 'Low') => ({ probability, tier })
afterEach(cleanup)

describe('when the alert sounds', () => {
  it('is silent while there is no threat', () => {
    const memory: SoundMemory = {}
    expect(nextSound(memory, 'px4-1', read(0.05), thresholds, 0)).toBeNull()
    expect(nextSound(memory, 'px4-1', read(0.29), thresholds, 1000)).toBeNull()
  })

  it('sounds once at Watch and again only when the level rises higher, never on every update', () => {
    const memory: SoundMemory = {}
    expect(nextSound(memory, 'px4-1', read(0.35), thresholds, 0)).toBe('watch')
    expect(nextSound(memory, 'px4-1', read(0.4), thresholds, 1000)).toBeNull()
    expect(nextSound(memory, 'px4-1', read(0.7), thresholds, 2000)).toBe('suspected')
    expect(nextSound(memory, 'px4-1', read(0.9), thresholds, 3000)).toBe('confirmed')
    expect(nextSound(memory, 'px4-1', read(0.99, 'Critical'), thresholds, 4000)).toBe('critical')
    expect(nextSound(memory, 'px4-1', read(0.99, 'Critical'), thresholds, 5000)).toBeNull()
    expect(nextSound(memory, 'px4-2', read(0.9), thresholds, 5000)).toBe('confirmed')          // each aircraft has its own
  })

  it('does not repeat for a score that flickers, and sounds again after a real quiet spell', () => {
    const memory: SoundMemory = {}
    expect(nextSound(memory, 'px4-1', read(0.7), thresholds, 0)).toBe('suspected')
    expect(nextSound(memory, 'px4-1', read(0.1), thresholds, 1000)).toBeNull()
    expect(nextSound(memory, 'px4-1', read(0.7), thresholds, 4000)).toBeNull()                  // back within seconds: the same alert
    nextSound(memory, 'px4-1', read(0.1), thresholds, 5000)
    nextSound(memory, 'px4-1', read(0.1), thresholds, 5000 + QUIET_RESET_MS)
    expect(nextSound(memory, 'px4-1', read(0.7), thresholds, 6000 + QUIET_RESET_MS)).toBe('suspected')
  })

  it('has a stronger tone for each higher level and records every tone asked for', () => {
    expect(TONES.watch.beeps).toBeLessThan(TONES.suspected.beeps)
    expect(TONES.confirmed.gain).toBeGreaterThan(TONES.watch.gain)
    expect(TONES.critical.frequency).toBeGreaterThan(TONES.confirmed.frequency)
    expect(playLevel('watch', 'px4-9')).toBe(false)          // no audio in the test browser: recorded as not heard
    const log = (window as unknown as { __trinetraSound: { aircraft: string; level: string; heard: boolean }[] }).__trinetraSound
    expect(log[log.length - 1]).toMatchObject({ aircraft: 'px4-9', level: 'watch', heard: false })
  })
})

describe('attack notice on the mission screen', () => {
  it('shows nothing without an attack', () => {
    const { container } = render(<ActiveAttackBanner attacks={[]}/>)
    expect(container.firstChild).toBeNull()
  })

  it('names the aircraft, the type, the time left and how far off the reported position is', () => {
    render(<ActiveAttackBanner attacks={[{ aircraft_id: 'px4-1', type: 'drift', label: 'Gradual drift', experiment_id: 'e', offset_east_m: 40, offset_north_m: 30, offset_m: 50, remaining_s: 45, flight_time_s: 66 }]}/>)
    const panel = screen.getByRole('region', { name: 'Attack in progress' })
    expect(panel.textContent).toMatch(/px4-1 · Gradual drift · 45 s left · reported position 50 m from the true one/)
    expect(panel.textContent).toMatch(/SIMULATED GPS ATTACK IN PROGRESS/)
  })
})
