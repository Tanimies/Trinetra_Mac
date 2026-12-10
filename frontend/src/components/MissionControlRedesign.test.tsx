import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AircraftGrid, OperatorActions, mergeReasons } from './MissionControlRedesign'
import { AlertsPanel } from './MissionControlPanels'
import { useFleetRuns } from './useFleetRuns'
import type { AircraftSummary, ExecutionView } from '../services/api'
import type { Alert, AircraftRow } from './missionControlModel'

const apiMock = vi.hoisted(() => ({
  pauseExecution: vi.fn(), resumeExecution: vi.fn(), abortExecution: vi.fn(), landHere: vi.fn(), continueMonitoring: vi.fn(), fleetExecutions: vi.fn(),
}))
vi.mock('../services/api', () => ({ api: apiMock }))
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers() })

// ---------------------------------------------------------------------------------------------------- builders
const vehicle = (over: Record<string, unknown> = {}) => ({
  id: 'px4-1', system_id: 1, status: 'connected', armed: true, heartbeat: { flight_mode: 'MISSION' }, battery: { remaining_percent: 97, voltage_v: 16.1 },
  position: { relative_altitude_m: 50, altitude_m: 970, latitude: 12.97, longitude: 77.59, heading_deg: 90 }, velocity: { ground_speed_m_s: 8 }, ...over,
})
const row = (id = 'px4-1', veh: Record<string, unknown> | null = vehicle({ id }), role: 'primary' | 'decoy' | 'standby' = 'primary'): AircraftRow => ({
  id, systemId: Number(id.slice(-1)), gazeboModel: `x500_${Number(id.slice(-1)) - 1}`, pose: null, stale: false, plan: { uav_id: id, role, priority: 1, reassignable: true, task_type: 'coverage_survey', route: null } as unknown as AircraftRow['plan'],
  vehicle: veh as unknown as AircraftRow['vehicle'],
})
const run = (over: Partial<ExecutionView> = {}): ExecutionView => ({
  id: 'a'.repeat(32), deployment_id: 'dep-1', scenario_id: 's', scenario_version_id: 'v', aircraft_id: 'px4-1', state: 'executing', stage: 'executing', reason: '', active: true,
  started_by_name: 'Test General', started_by_role: 'GENERAL', created_at: 't', updated_at: 't', finished_at: null, uploaded: true, armed: true, px4_mode: 'Mission',
  route_total: 43, route_reached: 10, route_current: 11, percent: 23, elapsed_s: 100, estimated_s: 400, px4_heartbeat_age_s: 0.3, px4_messages: [], simulation_only: true,
  controls: { pause: { allowed: true, reason: null }, resume: { allowed: false, reason: 'Resume is possible while paused; the run is executing.' }, abort: { allowed: true, reason: null } }, ...over,
})
const summary = (rows: Array<Partial<AircraftSummary['aircraft'][number]> & { aircraft_id: string }>): AircraftSummary => ({
  deployment_id: 'dep-1', safe_maximum: 6, counts: { with_mission: rows.length, verified: rows.filter(item => item.verified !== false).length, not_verified: [] },
  aircraft: rows.map(item => ({ role: 'decoy', plan_role: null, link: 'connected', gazebo: null, armed: true, mode: 'MISSION', landed_state: null, battery_percent: 97, altitude_m: 50, latitude: 1, longitude: 1, gps_valid: true, pose_m: null,
    execution_state: 'executing', route_reached: 10, route_total: 43, verified: true, not_verified_reason: null, telemetry_age_s: 0.5, ...item })),
})

// ---------------------------------------------------------------------------------------------------- Keep control
describe('Keep control (the controls of the selected aircraft)', () => {
  const baseProps = () => ({ deploymentId: 'dep-1', selected: row(), summary: summary([{ aircraft_id: 'px4-1', role: 'primary' }, { aircraft_id: 'px4-2', role: 'decoy' }]), run: run() as ExecutionView | null | undefined, dialog: null, onDialog: vi.fn(), onChanged: vi.fn(), onRestart: vi.fn() })
  const open = (over: Partial<ReturnType<typeof baseProps>> & { restartBlocked?: string } = {}) => { const props = { ...baseProps(), ...over }; return { props, ...render(<OperatorActions {...props}/>) } }
  const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement

  it('asks for an aircraft first', () => {
    render(<OperatorActions deploymentId="dep-1" selected={null} summary={null} run={null} dialog={null} onDialog={vi.fn()} onChanged={vi.fn()}/>)
    expect(screen.getByText('Select an aircraft to see its actions.')).toBeTruthy()
  })

  it('has six controls, and sets apart in a red group the three that end the flight or reset the simulation, with a note that each asks first', () => {
    open()
    const main = screen.getByRole('group', { name: 'Controls of px4-1' })
    expect(within(main).getAllByRole('button').map(item => item.textContent?.trim())).toEqual(['PAUSE', 'RESUME', 'RESUME ON TRACK…', 'REASSIGN…', 'SWITCH PRIMARY…', 'KEEP MONITORING'])
    const danger = screen.getByRole('group', { name: 'Ends the flight or resets the simulation: px4-1' })
    expect(within(danger).getAllByRole('button').map(item => item.textContent?.trim())).toEqual(['RETURN…', 'LAND HERE…', 'RESTART AT MISSION START…'])
    expect(danger.classList.contains('mc-danger-zone')).toBe(true)
    expect(Array.from(danger.querySelectorAll('button')).map(item => item.className.replace('button-secondary ', ''))).toEqual(['mc-exec-abort', 'mc-exec-land', 'mc-exec-restart'])
    expect(danger.textContent).toMatch(/These end the flight or reset the simulation\. Each one asks you to confirm\./)
    expect(screen.getByText('Keep control')).toBeTruthy()
    expect(screen.getByText(/MORE ACTIONS · px4-1/)).toBeTruthy()
  })

  it('Pause acts on the selected aircraft\'s own run and tells the page to read again; Resume is off while the run is not paused, and says why', async () => {
    apiMock.pauseExecution.mockResolvedValue(run({ state: 'paused' }))
    const { props } = open({ run: run({ id: 'b'.repeat(32), aircraft_id: 'px4-1' }) })
    expect(button('Resume px4-1').disabled).toBe(true)
    fireEvent.click(button('Pause px4-1'))
    await waitFor(() => expect(apiMock.pauseExecution).toHaveBeenCalledWith('b'.repeat(32)))
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled())
    expect(await screen.findByText('px4-1 is holding its position (Hold).')).toBeTruthy()
    expect(screen.getByLabelText(/Why some controls of px4-1 are unavailable/).textContent).toMatch(/Resume.*Resume is possible while paused/)
  })

  it('Resume sends the resume of that run', async () => {
    apiMock.resumeExecution.mockResolvedValue(run())
    open({ run: run({ state: 'paused', controls: { pause: { allowed: false, reason: 'paused' }, resume: { allowed: true, reason: null }, abort: { allowed: true, reason: null } } }) })
    fireEvent.click(button('Resume px4-1'))
    await waitFor(() => expect(apiMock.resumeExecution).toHaveBeenCalledWith('a'.repeat(32)))
  })

  it('Return asks first: nothing is sent before CONFIRM RETURN TO LAUNCH, Cancel sends nothing, the confirmation ends the run', async () => {
    apiMock.abortExecution.mockResolvedValue(run({ state: 'returning' }))
    const { props } = open()
    fireEvent.click(button('Return px4-1 to launch'))
    const dialog = await screen.findByRole('dialog', { name: 'Return px4-1 to launch' })
    expect(dialog.textContent).toMatch(/The mission is aborted and the aircraft flies back to launch \(simulation only\)\. This ends the run\./)
    expect(apiMock.abortExecution).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'CANCEL' }))
    expect(apiMock.abortExecution).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(button('Return px4-1 to launch'))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Return px4-1 to launch' })).getByRole('button', { name: 'CONFIRM RETURN TO LAUNCH' }))
    await waitFor(() => expect(apiMock.abortExecution).toHaveBeenCalledWith('a'.repeat(32)))
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Land here asks first, says what it does (lands where it is, disarms, no return to launch), then lands that aircraft', async () => {
    apiMock.landHere.mockResolvedValue({ aircraft_id: 'px4-1', already_landing: false, mode: 'air', state: 'landing', simulation_only: true })
    open()
    expect(button('Land here px4-1').disabled).toBe(false)
    fireEvent.click(button('Land here px4-1'))
    const dialog = await screen.findByRole('dialog', { name: 'Confirm land px4-1 here' })
    expect(dialog.textContent).toMatch(/lands the aircraft where it is now and disarms it\. It does not return to launch and it is not a motor kill/)
    expect(apiMock.landHere).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'CONFIRM LAND HERE' }))
    await waitFor(() => expect(apiMock.landHere).toHaveBeenCalledWith('px4-1'))
    expect(await screen.findByText('px4-1 is landing at its current position.')).toBeTruthy()
  })

  it('Land here on an aircraft that is armed on the ground says "normal disarm" and a refusal from PX4 is shown with its reason', async () => {
    apiMock.landHere.mockRejectedValue(Object.assign(new Error('PX4 answered Land with MAV_RESULT_DENIED'), { status: 409 }))
    open({ selected: row('px4-1', vehicle({ position: { relative_altitude_m: 0.1 }, velocity: { ground_speed_m_s: 0 } })) })
    fireEvent.click(button('Land here px4-1'))
    const dialog = await screen.findByRole('dialog', { name: 'Confirm land px4-1 here' })
    expect(dialog.textContent).toMatch(/armed on the ground: this sends a normal disarm \(not forced\)/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'CONFIRM LAND HERE' }))
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(/MAV_RESULT_DENIED/)
  })

  it('Restart at mission start is available in every state (no run, finished, flying) and opens the page\'s confirmation; it is off, with the reason, only when there is no mission start', () => {
    for (const run_ of [null, run({ state: 'completed', active: false }), run()]) {
      const { props, unmount } = open({ run: run_ })
      const restart = button('Restart at mission start')
      expect(restart.disabled).toBe(false)
      expect(restart.title).toMatch(/restarts PX4 and Gazebo.*a flight in progress ends/)
      fireEvent.click(restart)
      expect(props.onRestart).toHaveBeenCalledTimes(1)                                   // the page's own dialog states the effect and asks
      unmount()
    }
    open({ restartBlocked: 'This legacy deployment has no mission start.' })
    expect(button('Restart at mission start').disabled).toBe(true)
    expect(screen.getByLabelText(/Why some controls of px4-1 are unavailable/).textContent).toMatch(/Restart.*This legacy deployment has no mission start\./)
  })

  it('a standby without a run: Pause, Resume and Return are off and share ONE reason line', () => {
    open({ selected: row('px4-4', vehicle({ id: 'px4-4', armed: false, position: { relative_altitude_m: 0.1 } }), 'standby'), run: null, summary: summary([{ aircraft_id: 'px4-4', role: 'standby' }]) })
    for (const name of ['Pause px4-4', 'Resume px4-4', 'Return px4-4 to launch']) expect(button(name).disabled).toBe(true)
    const why = Array.from(screen.getByLabelText(/Why some controls of px4-4 are unavailable/).querySelectorAll('li')).map(item => item.textContent)
    expect(why[0]).toBe('Pause · Resume · ReturnNo mission run is active on px4-4.')
    expect(why).toHaveLength(2)                                                           // the second line is Land here: already disarmed
    expect(why[1]).toMatch(/Land here.*Already disarmed/)
  })

  it('while the runs are still being read the reason says so, not that nothing is running', () => {
    open({ run: undefined })
    expect(screen.getByLabelText(/Why some controls of px4-1 are unavailable/).textContent).toMatch(/Pause · Resume · ReturnReading the runs of this mission…/)
  })

  it('the guidance controls open the page\'s dialogs; Switch primary is only for the primary; Keep monitoring acknowledges', async () => {
    apiMock.continueMonitoring.mockResolvedValue({ message: 'Walk General chose to keep flying and keep monitoring px4-1.' })
    const { props, unmount } = open()
    fireEvent.click(button('RESUME ON TRACK…'))
    fireEvent.click(button('REASSIGN…'))
    fireEvent.click(button('SWITCH PRIMARY…'))
    expect(props.onDialog.mock.calls.map(call => call[0])).toEqual([{ kind: 'resume', aircraftId: 'px4-1' }, { kind: 'reassign', aircraftId: 'px4-1' }, { kind: 'switch', aircraftId: 'px4-1' }])
    fireEvent.click(button('KEEP MONITORING'))
    await waitFor(() => expect(apiMock.continueMonitoring).toHaveBeenCalledWith('px4-1', 'dep-1'))
    expect(await screen.findByText(/chose to keep flying and keep monitoring px4-1/)).toBeTruthy()
    unmount()
    open({ selected: row('px4-2', vehicle({ id: 'px4-2' }), 'decoy'), summary: summary([{ aircraft_id: 'px4-2', role: 'decoy' }]) })
    expect(button('SWITCH PRIMARY…').disabled).toBe(true)
    expect(button('SWITCH PRIMARY…').title).toBe('px4-2 is not the primary')
  })

  it('mergeReasons puts controls that are off for the same reason on one line', () => {
    expect(mergeReasons([['Pause', 'x'], ['Resume', 'x'], ['Return', 'x'], ['Land here', 'y']])).toEqual([['Pause · Resume · Return', 'x'], ['Land here', 'y']])
    expect(mergeReasons([])).toEqual([])
  })
})

// ---------------------------------------------------------------------------------------------------- aircraft cards
describe('Aircraft cards and the details of the selected aircraft', () => {
  const rows = [row('px4-1'), row('px4-2', vehicle({ id: 'px4-2', battery: { remaining_percent: 12 }, position: { relative_altitude_m: 31.6, altitude_m: 951, latitude: 12.97, longitude: 77.59, heading_deg: 45 } }), 'decoy'), row('px4-3', null, 'standby')]
  const sum = summary([{ aircraft_id: 'px4-1', role: 'primary', route_reached: 12, route_total: 43 }, { aircraft_id: 'px4-2', role: 'decoy', execution_state: 'paused' },
    { aircraft_id: 'px4-3', role: 'standby', execution_state: null, verified: false, not_verified_reason: 'Not part of the running simulation (no PX4 instance has been started for it).', route_total: null, route_reached: null }])
  const grid = (selectedId: string | null = null, onSelect = vi.fn()) => render(<AircraftGrid rows={rows} selectedId={selectedId} onSelect={onSelect} threatTiers={{ 'px4-2': 'High' }} summary={sum}/>)

  it('shows one compact card per aircraft: name, role, link, state, battery, altitude and route progress', () => {
    grid()
    const cards = screen.getAllByRole('listitem')
    expect(cards).toHaveLength(3)
    const first = within(screen.getByRole('button', { name: 'Select aircraft px4-1' }))
    for (const text of ['px4-1', 'primary', 'LINKED', 'executing', '97 %', '50 m', 'wp 12/43']) expect(first.getByText(text)).toBeTruthy()
    const second = within(screen.getByRole('button', { name: 'Select aircraft px4-2' }))
    for (const text of ['decoy', 'paused', '12 %', '32 m', 'THREAT HIGH']) expect(second.getByText(text)).toBeTruthy()
    expect(within(screen.getByRole('button', { name: 'Select aircraft px4-3' })).getAllByText('no data').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole('button', { name: /Show details|Hide details/ })).toBeNull()             // no toggles: nothing opens on top of a neighbour
  })

  it('selecting a card calls onSelect; the details below the cards are those of the selected aircraft only (the first by default)', () => {
    const onSelect = vi.fn()
    const view = grid(null, onSelect)
    expect(screen.getByRole('region', { name: 'Details for px4-1' })).toBeTruthy()
    expect(screen.getAllByRole('region').filter(region => /^Details for/.test(region.getAttribute('aria-label') ?? ''))).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Select aircraft px4-2' }))
    expect(onSelect).toHaveBeenCalledWith('px4-2')
    view.rerender(<AircraftGrid rows={rows} selectedId="px4-2" onSelect={onSelect} threatTiers={{}} summary={sum}/>)
    expect(screen.queryByRole('region', { name: 'Details for px4-1' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Details for px4-2' })).getByText(/PX4 system 2 · Gazebo x500_1/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Select aircraft px4-2' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Select aircraft px4-1' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('a not verified aircraft says why on its card (long text is kept short with the full text in the tooltip)', () => {
    grid()
    const reason = screen.getByText(/Not verified: Not part of the running simulation/)
    expect(reason.getAttribute('title')).toBe('Not verified: Not part of the running simulation (no PX4 instance has been started for it).')
    expect(reason.classList.contains('mc-acard-reason')).toBe(true)
  })

  it('without aircraft it says so in one short line', () => {
    render(<AircraftGrid rows={[]} selectedId={null} onSelect={vi.fn()} threatTiers={{}} summary={null}/>)
    expect(screen.getByText('No aircraft reported or deployed.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: /Details for/ })).toBeNull()
  })
})

// ---------------------------------------------------------------------------------------------------- alerts summary
describe('Alerts summary', () => {
  const alert = (id: string, severity: Alert['severity'], message: string): Alert => ({ id, severity, source: 'test source', message })
  const alerts = [alert('a', 'info', 'Just so you know.'), alert('b', 'critical', 'PX4 receiver is unavailable.'), alert('c', 'warning', 'Battery is low.')]

  it('with no alerts it is one short line and has no button', () => {
    render(<AlertsPanel alerts={[]} acknowledged={new Set()} onAcknowledge={vi.fn()}/>)
    expect(screen.getByText('No alerts from backend-reported state.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows the count and the most severe open alert in full, and opens the whole list on request (never a squeezed scroll box)', () => {
    const onAcknowledge = vi.fn()
    const { container } = render(<AlertsPanel alerts={alerts} acknowledged={new Set()} onAcknowledge={onAcknowledge}/>)
    const panel = container.firstElementChild as HTMLElement                    // the summary and, when asked for, the whole list
    expect(within(panel).getByRole('region', { name: 'Alerts' })).toBeTruthy()
    expect(within(panel).getByText('3', { selector: '.count-tag' })).toBeTruthy()
    expect(within(panel).getByText(/PX4 receiver is unavailable\./).closest('p')!.className).toContain('critical')    // critical before warning before info
    expect(within(panel).queryByText(/Battery is low\./)).toBeNull()
    expect(within(panel).queryByRole('list')).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'SHOW ALL 3' }))
    expect(within(panel).getAllByRole('listitem')).toHaveLength(3)
    expect(within(panel).getByRole('button', { name: 'HIDE LIST' }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(within(panel).getAllByRole('button', { name: /ACKNOWLEDGE/ })[0])
    expect(onAcknowledge).toHaveBeenCalledTimes(1)
    fireEvent.click(within(panel).getByRole('button', { name: 'HIDE LIST' }))
    expect(within(panel).queryByRole('list')).toBeNull()
  })

  it('once every alert is acknowledged the count is 0 and the summary says so', () => {
    render(<AlertsPanel alerts={alerts} acknowledged={new Set(['a', 'b', 'c'])} onAcknowledge={vi.fn()}/>)
    expect(screen.getByText('0', { selector: '.count-tag' })).toBeTruthy()
    expect(screen.getByText('All 3 acknowledged in this browser.')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------------------------------- runs of all aircraft
describe('useFleetRuns', () => {
  const answer = (...ids: string[]) => ({ deployment_id: 'dep-1', simulation_only: true, on_the_ground: [], executions: ids.map(id => ({ ...run({ aircraft_id: id }), role: 'primary' })) })
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })

  it('is null until the first answer, then holds the runs; it asks again every few seconds', async () => {
    apiMock.fleetExecutions.mockResolvedValue(answer('px4-1', 'px4-2'))
    const { result } = renderHook(() => useFleetRuns('dep-1', 1000))
    expect(result.current.runs).toBeNull()
    await waitFor(() => expect(result.current.runs?.map(item => item.aircraft_id)).toEqual(['px4-1', 'px4-2']))
    expect(apiMock.fleetExecutions).toHaveBeenCalledWith('dep-1')
    const before = apiMock.fleetExecutions.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(2500) })
    expect(apiMock.fleetExecutions.mock.calls.length).toBeGreaterThanOrEqual(before + 2)
  })

  it('asks for nothing while the tab is hidden and reads at once when it is shown again', async () => {
    apiMock.fleetExecutions.mockResolvedValue(answer('px4-1'))
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    renderHook(() => useFleetRuns('dep-1', 1000))
    await act(async () => { await vi.advanceTimersByTimeAsync(3500) })
    expect(apiMock.fleetExecutions).not.toHaveBeenCalled()
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(10) })
    expect(apiMock.fleetExecutions).toHaveBeenCalledTimes(1)
    delete (document as unknown as { hidden?: boolean }).hidden
  })

  it('is null without a deployment, forgets the old runs when the deployment changes, and survives a failing backend (the caller falls back)', async () => {
    apiMock.fleetExecutions.mockResolvedValue(answer('px4-1'))
    const { result, rerender } = renderHook(({ id }: { id: string | null }) => useFleetRuns(id, 1000), { initialProps: { id: 'dep-1' as string | null } })
    await waitFor(() => expect(result.current.runs).toHaveLength(1))
    apiMock.fleetExecutions.mockRejectedValue(new Error('down'))
    rerender({ id: 'dep-2' })
    expect(result.current.runs).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
    expect(result.current.runs).toBeNull()                                                // a failure leaves it unknown, never an empty "no runs"
    rerender({ id: null })
    expect(result.current.runs).toBeNull()
  })
})
