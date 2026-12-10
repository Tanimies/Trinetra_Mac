import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RestartDialog } from './RestartDialog'

const apiMock = vi.hoisted(() => ({ startRestart: vi.fn(), restartJob: vi.fn(), latestRestart: vi.fn(), fleetCapacity: vi.fn() }))
vi.mock('../services/api', () => ({ api: apiMock }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

const open = (count = 5) => render(<RestartDialog deploymentId="d" missionLabel="M v1" purpose="restart" onClose={() => undefined} onSucceeded={() => undefined} missionAircraft={count} runningAircraft={count}/>)
const assessment = (over: object) => ({ level: 'ok', requested: 5, running: 0, safe_maximum: 6, host_free_mb: 3200, host_total_mb: 15800, estimated_needed_mb: 2150, reasons: [], advice: '', ...over })

describe('the capacity guard in the start dialog', () => {
  it('shows what the guard says before anything is started: aircraft, measured maximum and free memory', async () => {
    apiMock.fleetCapacity.mockResolvedValue(assessment({}))
    open(5)
    const note = await screen.findByLabelText('Capacity check')
    expect(apiMock.fleetCapacity).toHaveBeenCalledWith(5)
    expect(note.textContent).toMatch(/fine/)
    expect(note.textContent).toMatch(/5 aircraft to start/)
    expect(note.textContent).toMatch(/measured safe maximum on this computer: 6/)
    expect(note.textContent).toMatch(/Windows has 3\.1 GB free of 15\.4 GB/)
    expect(apiMock.startRestart).not.toHaveBeenCalled()
  })

  it('warns in an alert with the reasons and the advice, and still lets the user start', async () => {
    apiMock.fleetCapacity.mockResolvedValue(assessment({ level: 'warn', host_free_mb: 1800, reasons: ['Windows has 1800 MiB free; the simulation needs about 2150 MiB.'], advice: 'Close other programs or start fewer aircraft.' }))
    open(5)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/caution/)
    expect(alert.textContent).toMatch(/Windows has 1800 MiB free/)
    expect(alert.textContent).toMatch(/Close other programs/)
    expect((screen.getByRole('button', { name: 'RESTART NOW' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('says plainly when the memory could not be read', async () => {
    apiMock.fleetCapacity.mockRejectedValue(new Error('down'))
    open(3)
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/could not say how much memory is free/))
  })

  it('names an aircraft count over the measured maximum as over the safe limit', async () => {
    apiMock.fleetCapacity.mockResolvedValue(assessment({ level: 'overload', requested: 8, reasons: ['8 simulated aircraft were requested; this computer was measured to run 6 reliably.'] }))
    open(8)
    expect((await screen.findByRole('alert')).textContent).toMatch(/over the safe limit.*8 aircraft were requested|over the safe limit/)
  })
})
