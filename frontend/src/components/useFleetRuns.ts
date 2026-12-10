import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type ExecutionView } from '../services/api'

/** The newest run of every aircraft that was started from the deployment, each with its own controls (GET /api/mission-control/executions/fleet). */
export type FleetRun = ExecutionView & { role: string | null }

export const FLEET_RUNS_POLL_MS = 4000

/**
 * One place that reads the runs of all aircraft, for the Deployed mission panel (it follows the selected aircraft), the controls of the selected aircraft and the cards.
 * Polls every few seconds while the tab is visible, asks for nothing while it is hidden and reads at once when it is shown again.
 * `runs` is null until the first answer (or when the backend cannot be asked), so a caller can fall back to the one run it already has.
 */
export function useFleetRuns(deploymentId: string | null, intervalMs = FLEET_RUNS_POLL_MS): { runs: FleetRun[] | null; reload: () => void } {
  const [runs, setRuns] = useState<FleetRun[] | null>(null)
  const idRef = useRef(deploymentId)
  idRef.current = deploymentId
  const load = useCallback(() => {
    const id = idRef.current
    if (!id) return Promise.resolve()
    return Promise.resolve().then(() => api.fleetExecutions(id)).then(value => { if (idRef.current === id) setRuns(value.executions) }).catch(() => undefined)
  }, [])

  useEffect(() => {
    setRuns(null)
    if (!deploymentId) return
    let stopped = false
    let timer: number | undefined
    const tick = async () => {
      if (!(typeof document !== 'undefined' && document.hidden)) await load()          // a hidden tab asks for nothing
      if (!stopped) timer = window.setTimeout(tick, intervalMs)
    }
    const onVisible = () => { if (!document.hidden && !stopped) { if (timer !== undefined) window.clearTimeout(timer); void tick() } }
    document.addEventListener('visibilitychange', onVisible)
    void tick()
    return () => { stopped = true; document.removeEventListener('visibilitychange', onVisible); if (timer !== undefined) window.clearTimeout(timer) }
  }, [deploymentId, intervalMs, load])

  const reload = useCallback(() => { void load() }, [load])
  return { runs, reload }
}
